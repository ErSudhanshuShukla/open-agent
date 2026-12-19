import { request, requestStream } from './client.ts';

export type Chat = { id: string; title: string };
export type Message = { id: string; role: 'user' | 'assistant'; content: string; toolsUsed?: string[] };

export async function listChats(): Promise<Chat[]> {
  return (await request<{ conversations: Chat[] }>('/conversation')).conversations;
}

export async function listMessages(chatId: string): Promise<Message[]> {
  return (await request<{ messages: Message[] }>(`/conversation/${chatId}/messages`)).messages;
}

export async function renameChat(chatId: string, title: string): Promise<Chat> {
  return (await request<{ conversation: Chat }>(`/conversation/${chatId}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  })).conversation;
}

/** Streams a reply, continuing `conversationId` when given or starting a new conversation otherwise. */
export function streamMessage(content: string, conversationId?: string): Promise<Response> {
  return requestStream('/conversation', { method: 'POST', body: JSON.stringify({ content, conversationId }) });
}
