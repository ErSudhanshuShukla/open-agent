import { createAgent, createMiddleware, toolCallLimitMiddleware } from 'langchain';
import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { llmService } from '../services/llm.service.js';
import { DEFAULT_RESPONSE_STYLE, RESPONSE_STYLES, type ResponseStyle } from './responseStyles.js';
import { tools } from './toolRegistry.js';

/** Maximum tool calls the assistant may make while answering one reply. */
export const MAX_TOOL_CALLS_PER_REPLY = 6;

const MAX_LIMIT_ERRORS_BEFORE_STOP = 3;

const BASE_PROMPT = 'Use a tool whenever it can provide a more accurate answer than guessing.';

const answerAfterToolLimitMiddleware = createMiddleware({
  name: 'AnswerAfterToolLimit',
  afterModel: {
    canJumpTo: ['model', 'end'],
    hook: (state) => {
      const lastAIMessage = [...state.messages].reverse().find(AIMessage.isInstance);
      if (!lastAIMessage?.tool_calls?.length) return;

      const lastHumanMessageIndex = state.messages.reduce(
        (lastIndex, message, index) => (HumanMessage.isInstance(message) ? index : lastIndex),
        -1,
      );
      const limitErrors = state.messages
        .slice(lastHumanMessageIndex + 1)
        .filter(
          (message) =>
            ToolMessage.isInstance(message) &&
            String(message.content).includes('Tool call limit exceeded'),
        );

      if (limitErrors.length > MAX_LIMIT_ERRORS_BEFORE_STOP) {
        return {
          jumpTo: 'end',
          messages: [
            new AIMessage(
              'I reached the tool call limit, so I cannot use more tools. Here is what I have so far.',
            ),
          ],
        };
      }

      const everyToolCallWasBlocked = lastAIMessage.tool_calls.every((toolCall) =>
        state.messages.some(
          (message) =>
            ToolMessage.isInstance(message) &&
            message.tool_call_id === toolCall.id &&
            String(message.content).includes('Tool call limit exceeded'),
        ),
      );

      if (everyToolCallWasBlocked) return { jumpTo: 'model' };
    },
  },
});

/** Builds the tool-using assistant, optionally with a test or alternate model. */
export function buildAgent(
  model?: BaseChatModel,
  disabledTools: readonly string[] = [],
  style: ResponseStyle = DEFAULT_RESPONSE_STYLE,
) {
  const disabled = new Set(disabledTools);
  const agent = createAgent({
    model: model ?? llmService.getChatModel(),
    tools: tools.filter((tool) => !disabled.has(tool.name)),
    systemPrompt: [BASE_PROMPT, RESPONSE_STYLES[style]].filter(Boolean).join('\n'),
    middleware: [
      // afterModel hooks run in reverse middleware-array order.
      answerAfterToolLimitMiddleware,
      toolCallLimitMiddleware({
        runLimit: MAX_TOOL_CALLS_PER_REPLY,
        exitBehavior: 'continue',
      }),
    ],
  });
  // The default recursion limit was reached before the final answer in tests that hit the tool limit.
  return agent.withConfig({ recursionLimit: 50 });
}
