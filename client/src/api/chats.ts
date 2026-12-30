import { request, requestStream } from './client.ts';

export type ResponseStyle = 'default' | 'concise' | 'detailed' | 'friendly';

export type Chat = {
  id: string;
  title: string;
  updatedAt?: string;
  pinnedAt?: string | null;
  disabledTools?: string[];
  style?: ResponseStyle;
};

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
  stopped?: boolean;
};
export type ChatAttachment = { name: string; text: string };

export type MessageSearchResult = {
  chatId: string;
  chatTitle: string;
  messageId: string;
  snippet: string;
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

export async function searchMessages(q: string): Promise<MessageSearchResult[]> {
  return (
    await request<{ results: MessageSearchResult[] }>(`/conversation/search?q=${encodeURIComponent(q)}`)
  ).results;
}

export async function updateChatTools(chatId: string, disabledTools: string[]): Promise<Chat> {
  return (
    await request<{ conversation: Chat }>(`/conversation/${chatId}/tools`, {
      method: 'PATCH',
      body: JSON.stringify({ disabledTools }),
    })
  ).conversation;
}

export async function updateChatStyle(chatId: string, style: ResponseStyle): Promise<Chat> {
  return (
    await request<{ conversation: Chat }>(`/conversation/${chatId}/style`, {
      method: 'PATCH',
      body: JSON.stringify({ style }),
    })
  ).conversation;
}

export async function renameChat(chatId: string, title: string): Promise<Chat> {
  return (
    await request<{ conversation: Chat }>(`/conversation/${chatId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    })
  ).conversation;
}

export async function pinChat(chatId: string, pinned: boolean): Promise<Chat> {
  return (
    await request<{ conversation: Chat }>(`/conversation/${chatId}/pin`, {
      method: 'PATCH',
      body: JSON.stringify({ pinned }),
    })
  ).conversation;
}

export async function branchChat(chatId: string, messageId: string): Promise<Chat> {
  return (
    await request<{ conversation: Chat }>(`/conversation/${chatId}/messages/${messageId}/branch`, {
      method: 'POST',
    })
  ).conversation;
}

/** Streams a reply, continuing `conversationId` when given or starting a new conversation otherwise. */
export function streamMessage(
  content: string,
  conversationId?: string,
  attachment?: ChatAttachment,
  disabledTools?: string[],
  style?: ResponseStyle,
  signal?: AbortSignal,
): Promise<Response> {
  return requestStream('/conversation', {
    method: 'POST',
    body: JSON.stringify({
      content,
      conversationId,
      ...(attachment ? { attachment } : {}),
      disabledTools: conversationId || !disabledTools?.length ? undefined : disabledTools,
      style: conversationId || style === 'default' ? undefined : style,
    }),
    signal,
  });
}

/** Streams a replacement for the latest assistant answer in a conversation. */
export function streamRegenerate(chatId: string): Promise<Response> {
  return requestStream(`/conversation/${chatId}/regenerate`, { method: 'POST' });
}
