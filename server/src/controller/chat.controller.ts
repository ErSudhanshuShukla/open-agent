import type { RequestHandler, Response } from 'express';
import { matchedData } from 'express-validator';
import { chatDAO } from '../DAO/chat.dao.js';
import type { ChatDAO } from '../DAO/chat.dao.js';
import { messageDAO } from '../DAO/message.dao.js';
import type { MessageDAO } from '../DAO/message.dao.js';
import { streamAgentReply } from '../agent/streamAgentReply.js';
import type { buildAgent } from '../agent/agent.js';
import {
  checkpointOf,
  fitHistoryToTokenBudget,
  MAX_CONCURRENT_SUMMARIES,
  PROMPT_MESSAGE_LIMIT,
  PROMPT_TOKEN_BUDGET,
  refreshChatSummary,
  withSummaryContext,
} from '../agent/summaryAgent.js';
import type { SummaryAgent } from '../agent/summaryAgent.js';
import { fallbackTitle, generateTitle } from '../agent/titleAgent.js';
import type { TitleAgent } from '../agent/titleAgent.js';
import { DEFAULT_CHAT_TITLE } from '../models/chat.model.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { startSsePing, writeSseEvent } from '../utils/sse.js';

type Agent = ReturnType<typeof buildAgent>;
type AgentGetter = (disabledTools: readonly string[]) => Agent;
type TitleAgentGetter = () => TitleAgent;
type SummaryAgentGetter = () => SummaryAgent;

const TITLE_TIMEOUT_MS = 10_000;

function isOpen(res: Response): boolean {
  return !res.destroyed && !res.writableEnded;
}

/** Handles owner-scoped conversations and their server-sent assistant replies. */
export class ChatController {
  constructor(
    private readonly getAgent: AgentGetter,
    private readonly getTitleAgent: TitleAgentGetter,
    private readonly getSummaryAgent: SummaryAgentGetter,
    private readonly chats: ChatDAO = chatDAO,
    private readonly messages: MessageDAO = messageDAO,
    private readonly maxConcurrentSummaries = MAX_CONCURRENT_SUMMARIES,
  ) {}

  /** Global count of summary jobs currently running on this server instance. */
  private activeSummaries = 0;

  /** Lists the signed-in user's recent conversations. */
  list: RequestHandler = async (req, res) => {
    const conversations = await this.chats.listByUser(req.userId!);
    sendSuccess(res, 200, 'Conversations retrieved', { conversations });
  };

  /** Returns a conversation only when it belongs to the signed-in user. */
  get: RequestHandler = async (req, res) => {
    const { conversationId } = matchedData<{ conversationId: string }>(req);
    const conversation = await this.findOwned(conversationId, req.userId!);
    sendSuccess(res, 200, 'Conversation retrieved', { conversation });
  };

  /** Renames a conversation owned by the signed-in user. */
  rename: RequestHandler = async (req, res) => {
    const { conversationId, title } = matchedData<{ conversationId: string; title: string }>(req);
    const conversation = await this.chats.updateTitleForUser(conversationId, req.userId!, title);
    if (!conversation) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    sendSuccess(res, 200, 'Conversation renamed', { conversation });
  };

  /** Replaces the tool settings for a conversation owned by the caller. */
  updateTools: RequestHandler = async (req, res) => {
    const { conversationId, disabledTools } = matchedData<{ conversationId: string; disabledTools: string[] }>(req);
    const conversation = await this.chats.updateToolsForUser(conversationId, req.userId!, disabledTools);
    if (!conversation) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    sendSuccess(res, 200, 'Conversation tools updated', { conversation });
  };

  /** Lists chronological messages after checking conversation ownership. */
  listMessages: RequestHandler = async (req, res) => {
    const { conversationId } = matchedData<{ conversationId: string }>(req);
    await this.findOwned(conversationId, req.userId!);
    const messages = await this.messages.listByChat(conversationId);
    sendSuccess(res, 200, 'Messages retrieved', { messages });
  };

  /** Continues the given conversation, or starts one when no id is sent, and streams the reply as SSE. */
  sendMessage: RequestHandler = async (req, res) => {
    const { content, conversationId, disabledTools: initialTools } = matchedData<{
      content: string;
      conversationId?: string;
      disabledTools?: string[];
    }>(req);
    const userId = req.userId!;
    if (conversationId && initialTools !== undefined) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Update existing chat tools using the tools endpoint');
    }
    const existing = conversationId ? await this.findOwned(conversationId, userId) : undefined;
    const disabledTools = existing?.disabledTools ?? initialTools ?? [];
    // Build the agent before creating a chat so configuration errors leave no empty conversation.
    const agent = this.getAgent(disabledTools);
    const chat = existing ?? await this.chats.create(userId, disabledTools);
    const chatId = chat._id.toString();

    await this.messages.create({ chatId, userId, role: 'user', content });

    // Update chat activity as soon as the user's message is saved.
    await this.chats.touch(chatId);

    // Load up to PROMPT_MESSAGE_LIMIT newest unsummarized messages and enforce PROMPT_TOKEN_BUDGET.
    // If the backlog exceeds either bound, disclose the omitted count explicitly in the prompt.
    const checkpoint = checkpointOf(chat);
    const recentMessages = await this.messages.findRecentForChat(
      chatId,
      PROMPT_MESSAGE_LIMIT,
      checkpoint,
    );
    const omittedByLimit =
      recentMessages.length === PROMPT_MESSAGE_LIMIT
        ? Math.max(0, (await this.messages.countAfter(chatId, checkpoint)) - recentMessages.length)
        : 0;
    const budgeted = fitHistoryToTokenBudget(
      recentMessages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
      PROMPT_TOKEN_BUDGET,
    );

    const history = withSummaryContext(budgeted.messages, chat.summary, {
      omittedCount: omittedByLimit + budgeted.omittedCount,
    });

    // Generate the conversation title after the first successful assistant reply.
    let titleTask: Promise<string | undefined> | undefined;

    res.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);
    const stopPing = startSsePing(res);
    writeSseEvent(res, { type: 'conversation', conversationId: chatId, title: chat.title });

    try {
      for await (const event of streamAgentReply(agent, history, abortController.signal)) {
        if (event.type === 'done') {
          const assistantMessage = await this.messages.create({
            chatId,
            userId,
            role: 'assistant',
            content: event.text,
            toolsUsed: event.toolsUsed,
            ...(event.usage ? { usage: event.usage } : {}),
          });
          if (chat.title === DEFAULT_CHAT_TITLE) {
            titleTask = this.nameConversation(chatId, event.text);
          }
          writeSseEvent(res, {
            type: 'done',
            messageId: assistantMessage._id.toString(),
            text: event.text,
            toolsUsed: event.toolsUsed,
            ...(event.usage ? { usage: event.usage } : {}),
          });
          this.startSummaryUpdate(chatId, userId);
          break;
        }
        writeSseEvent(res, event);
      }
    } catch (error) {
      if (!abortController.signal.aborted && isOpen(res)) {
        console.error(error);
        writeSseEvent(res, {
          type: 'error',
          message: "The assistant couldn't reply. Please try again.",
        });
      }
    } finally {
      const title = await titleTask;
      if (title && isOpen(res)) writeSseEvent(res, { type: 'title', conversationId: chatId, title });
      stopPing();
      res.off('close', onClose);
      if (isOpen(res)) res.end();
    }
  };

  /**
   * Starts a summary update in the background after the reply is saved; the reply never waits for it.
   * Global concurrency is bounded per process, and cross-instance deduplication uses a durable MongoDB lease.
   */
  private startSummaryUpdate(chatId: string, userId: string): void {
    if (this.activeSummaries >= this.maxConcurrentSummaries) return;
    this.activeSummaries += 1;
    void (async () => {
      try {
        await refreshChatSummary({
          chats: this.chats,
          messages: this.messages,
          agent: this.getSummaryAgent(),
          chatId,
          userId,
        });
      } catch {
        // Building the agent can fail (for example without an API key); the previous summary stays.
        console.error('Chat summary update failed; keeping the previous summary.');
      } finally {
        this.activeSummaries -= 1;
      }
    })();
  }

  /** Finds the user's conversation; other users' conversations are reported as not found. */
  private async findOwned(conversationId: string, userId: string) {
    const chat = await this.chats.findByIdForUser(conversationId, userId);
    if (!chat) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    return chat;
  }

  /** Saves a title from the title agent, or from the first message if the agent fails; never rejects. */
  private async nameConversation(chatId: string, assistantReply: string): Promise<string | undefined> {
    let title: string;
    let firstMessage: string;

    try {
      const message = await this.messages.findFirstUserMessage(chatId);

      if (!message) {
        return undefined;
      }

      firstMessage = message.content;
    } catch (error) {
      console.error('Failed to retrieve the first user message.', error);
      return undefined;
    }
    const context = `User: ${firstMessage}\nAssistant: ${assistantReply}`;
    try {
      title = await generateTitle(this.getTitleAgent(), context, AbortSignal.timeout(TITLE_TIMEOUT_MS));
    } catch (error) {
      console.error('Title generation failed; using the first message instead.', error);
      title = fallbackTitle(firstMessage);
    }
    try {
      const updatedChat = await this.chats.updateTitleIfCurrent(chatId, DEFAULT_CHAT_TITLE, title);
      return updatedChat?.title;
    } catch (error) {
      console.error(error);
      return undefined;
    }
  }
}
