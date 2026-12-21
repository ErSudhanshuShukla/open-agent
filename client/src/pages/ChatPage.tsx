import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client.ts';
import { listChats, listMessages, renameChat, streamMessage, type Chat, type Message } from '../api/chats.ts';
import { readSseStream, type StreamEvent } from '../api/sse.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AppHeader } from '../components/AppHeader.tsx';
import { ChatSidebar } from '../components/ChatSidebar.tsx';
import { MessageInput } from '../components/MessageInput.tsx';
import { MessageList } from '../components/MessageList.tsx';

type ActiveTool = { name: string; status: 'started' | 'finished' };

const SCROLL_UP_TOLERANCE = 4;
const RESUME_AUTOSCROLL_THRESHOLD = 24;

export function isNearBottom(
  element: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>,
  threshold = RESUME_AUTOSCROLL_THRESHOLD,
): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= threshold;
}

export function ChatPage() {
  const { chatId } = useParams();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [chats, setChats] = useState<Chat[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeTools, setActiveTools] = useState<ActiveTool[]>([]);
  const bottom = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const startedChatId = useRef<string | null>(null);
  const currentChatId = useRef(chatId);
  const isNearBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const title = chats.find((chat) => chat.id === chatId)?.title || 'New chat';

  function resetAutoScroll() {
    isNearBottomRef.current = true;
    lastScrollTopRef.current = scrollContainerRef.current?.scrollTop ?? 0;
  }

  useEffect(() => {
    currentChatId.current = chatId;
  }, [chatId]);

  useEffect(() => {
    listChats().then(setChats)
      .catch((reason: unknown) => setError(reason instanceof ApiError ? reason.message : 'Unable to load chats.'));
  }, []);

  useEffect(() => {
    let ignore = false;
    setError('');

    if (!chatId) {
      resetAutoScroll();
      setMessages([]);
    } else if (startedChatId.current === chatId) {
      // A chat created by the first message already shows that message and its streaming reply.
      startedChatId.current = null;
    } else {
      resetAutoScroll();
      setMessages([]);
      listMessages(chatId)
        .then((loadedMessages) => {
          if (!ignore) {
            resetAutoScroll();
            setMessages((current) => {
              const streamedAssistantById = new Map(
                current
                  .filter((message) => message.role === 'assistant' && message.id !== 'assistant-pending')
                  .map((message) => [message.id, message]),
              );
              const loadedIds = new Set(loadedMessages.map((message) => message.id));
              const latestLoadedMessages = loadedMessages.map((message) =>
                streamedAssistantById.get(message.id) ?? message);
              const streamedAssistantMessages = [...streamedAssistantById.values()]
                .filter((message) => !loadedIds.has(message.id));
              const pendingMessages = current.filter((message) => message.id === 'assistant-pending');
              return [...latestLoadedMessages, ...streamedAssistantMessages, ...pendingMessages];
            });
          }
        })
        .catch((reason: unknown) => {
          if (!ignore) setError(reason instanceof ApiError ? reason.message : 'Unable to load messages.');
        });
    }

    return () => {
      ignore = true;
    };
  }, [chatId]);

  useEffect(() => {
    if (isNearBottomRef.current) {
      bottom.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [messages]);

  // The server creates a conversation with the first message, so a new chat is just the empty composer.
  function newChat() {
    setError('');
    setSidebarOpen(false);
    navigate('/chats');
  }

  async function handleRenameChat(id: string, newTitle: string) {
    const updatedChat = await renameChat(id, newTitle);
    setChats((current) => current.map((chat) => chat.id === id ? updatedChat : chat));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = prompt.trim();
    if (!content || busy) return;
    const submittedChatId = chatId;
    let responseChatId = chatId;
    setPrompt('');
    setError('');
    setActiveTools([]);
    setBusy(true);
    resetAutoScroll();
    setMessages((current) => [...current,
      { id: crypto.randomUUID(), role: 'user', content },
      { id: 'assistant-pending', role: 'assistant', content: '' },
    ]);
    try {
      const response = await streamMessage(content, chatId);
      if (!response.body) throw new Error('The server did not start a response stream.');
      for await (const streamEvent of readSseStream(response.body)) {
        applyEvent(streamEvent, submittedChatId, responseChatId);
        if (streamEvent.type === 'conversation') responseChatId = streamEvent.conversationId;
      }
    } catch (reason) {
      const responseIsVisible = currentChatId.current === (responseChatId ?? submittedChatId)
        || (responseChatId !== undefined && startedChatId.current === responseChatId);
      if (responseIsVisible) {
        setError(reason instanceof ApiError ? reason.message : 'The assistant could not reply. Please try again.');
        setMessages((current) => current.filter((message) => message.id !== 'assistant-pending'));
      }
    } finally {
      setBusy(false);
    }
  }

  function openSidebar() {
    setSidebarOpen(true);
    setSidebarCollapsed(false);
  }

  function collapseSidebar() {
    setSidebarOpen(false);
    setSidebarCollapsed(true);
  }

  function applySuggestion(text: string) {
    setPrompt(text);
    input.current?.focus();
  }

  function applyEvent(event: StreamEvent, submittedChatId?: string, responseChatId?: string) {
    const responseIsVisible = currentChatId.current === (responseChatId ?? submittedChatId)
      || (responseChatId !== undefined && startedChatId.current === responseChatId);

    if (event.type === 'conversation') {
      if (event.conversationId === submittedChatId) {
        // The server has saved the message, so move this chat to the top now instead of waiting
        // for the reply, which can be slow or fail. Use the id the server sent back, and do this
        // even when another chat is selected, so the sidebar always matches the server's order.
        const sentChatId = event.conversationId;
        setChats((current) => {
          const sentChat = current.find((chat) => chat.id === sentChatId);
          return sentChat ? [sentChat, ...current.filter((chat) => chat.id !== sentChatId)] : current;
        });
        return;
      }
      setChats((current) => [{ id: event.conversationId, title: event.title }, ...current]);
      if (!responseIsVisible) return;
      // A new conversation already shows its first message and streaming reply, so don't reload them.
      startedChatId.current = event.conversationId;
      navigate(`/chats/${event.conversationId}`, { replace: true });
    } else if (event.type === 'token') {
      if (!responseIsVisible) return;
      setMessages((current) => current.map((message) =>
        message.id === 'assistant-pending' ? { ...message, content: message.content + event.text } : message));
    } else if (event.type === 'tool') {
      if (!responseIsVisible) return;
      setActiveTools((current) => {
        const existing = current.filter((tool) => tool.name !== event.name);
        return [...existing, { name: event.name, status: event.status }];
      });
    } else if (event.type === 'done') {
      if (!responseIsVisible) return;
      setMessages((current) => {
        const reply: Message = {
          id: event.messageId,
          role: 'assistant',
          content: event.text,
          toolsUsed: event.toolsUsed,
        };
        if (current.some((message) => message.id === event.messageId)) {
          return current
            .filter((message) => message.id !== 'assistant-pending')
            .map((message) => message.id === event.messageId ? reply : message);
        }
        if (current.some((message) => message.id === 'assistant-pending')) {
          return current.map((message) => message.id === 'assistant-pending' ? reply : message);
        }
        return [...current, reply];
      });
    } else if (event.type === 'title') {
      setChats((current) => current.map((chat) =>
        chat.id === event.conversationId ? { ...chat, title: event.title } : chat));
    } else if (event.type === 'error') {
      if (!responseIsVisible) return;
      setError(event.message);
      setMessages((current) => current.filter((message) => message.id !== 'assistant-pending'));
      setActiveTools([]);
    }
  }

  return (
    <div className="flex h-dvh min-h-120 bg-background">
      <ChatSidebar chats={chats} chatId={chatId} userName={user?.name} open={sidebarOpen} collapsed={sidebarCollapsed}
        onNewChat={newChat} onRenameChat={handleRenameChat} onSignOut={() => void logout()} onClose={() => setSidebarOpen(false)}
        onCollapse={collapseSidebar} />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AppHeader title={title} sidebarCollapsed={sidebarCollapsed} onMenuClick={openSidebar} messages={messages} busy={busy} />
        <section
          ref={scrollContainerRef}
          className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-4 sm:px-10"
          onScroll={(event) => {
            const container = event.currentTarget;
            const { scrollHeight, scrollTop, clientHeight } = container;
            const distance = scrollHeight - scrollTop - clientHeight;
            if (scrollTop < lastScrollTopRef.current && distance > SCROLL_UP_TOLERANCE) {
              isNearBottomRef.current = false;
            } else if (isNearBottom(container, RESUME_AUTOSCROLL_THRESHOLD)) {
              isNearBottomRef.current = true;
            }
            lastScrollTopRef.current = scrollTop;
          }}
        >
          <MessageList messages={messages} busy={busy} activeTools={activeTools} onSuggestion={applySuggestion} />
          <div ref={bottom} />
        </section>
        <div className="w-full px-4 pb-4 sm:px-10 sm:pb-6">
          {error && <p role="alert" className="mx-auto mb-3 max-w-3xl px-2 text-sm text-danger">{error}</p>}
          <MessageInput value={prompt} busy={busy} inputRef={input} onChange={setPrompt} onSubmit={submit} />
          <p className="mt-3 text-center text-xs text-muted">AI can make mistakes. Check important information.</p>
        </div>
      </main>
    </div>
  );
}