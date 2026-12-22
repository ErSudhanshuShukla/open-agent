import { request, requestStream } from './client.ts';

export type Chat = { id: string; title: string; updatedAt?: string; disabledTools?: string[] };
export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  isEstimated?: boolean;
};
export type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolsUsed?: string[];
  usage?: TokenUsage;
};

export async function listChats(): Promise<Chat[]> {
  return (await request<{ conversations: Chat[] }>('/conversation')).conversations;
}

export async function getChat(chatId: string): Promise<Chat> {
  return (await request<{ conversation: Chat }>(`/conversation/${chatId}`)).conversation;
}

export async function listMessages(chatId: string): Promise<Message[]> {
  return (await request<{ messages: Message[] }>(`/conversation/${chatId}/messages`)).messages;
}

export async function updateChatTools(chatId: string, disabledTools: string[]): Promise<Chat> {
  return (await request<{ conversation: Chat }>(`/conversation/${chatId}/tools`, {
    method: 'PATCH',
    body: JSON.stringify({ disabledTools }),
  })).conversation;
}

export async function renameChat(chatId: string, title: string): Promise<Chat> {
  return (await request<{ conversation: Chat }>(`/conversation/${chatId}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  })).conversation;
}

/** Streams a reply, continuing `conversationId` when given or starting a new conversation otherwise. */
export function streamMessage(content: string, conversationId?: string, disabledTools?: string[]): Promise<Response> {
  return requestStream('/conversation', {
    method: 'POST',
    body: JSON.stringify({
      content,
      conversationId,
      disabledTools: conversationId || !disabledTools?.length ? undefined : disabledTools,
    }),
  });
}
