import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client.ts';
import {
  branchChat,
  getChat,
  listChats,
  listMessages,
  pinChat,
  renameChat,
  streamMessage,
  streamRegenerate,
  updateChatStyle,
  updateChatTools,
  type Chat,
  type ChatAttachment,
  type Message,
  type ResponseStyle,
} from '../api/chats.ts';
import { readSseStream, type StreamEvent } from '../api/sse.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AppHeader } from '../components/AppHeader.tsx';
import { ChatSidebar } from '../components/ChatSidebar.tsx';
import { ChatToolsMenu } from '../components/ChatToolsMenu.tsx';
import { MessageInput } from '../components/MessageInput.tsx';
import { MessageList } from '../components/MessageList.tsx';
import { SearchDialog } from '../components/SearchDialog.tsx';
import { ResponseStylePicker } from '../components/ResponseStylePicker.tsx';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition.ts';
import { ShortcutsDialog } from "../components/ShortcutsDialog.tsx";
import { useShortcuts } from '../hooks/useShortcuts.ts';
import useBackgroundDoneTitle from '../hooks/useBackgroundDoneTitle.ts';

type ActiveTool = { name: string; status: 'started' | 'finished' };

const SCROLL_UP_TOLERANCE = 4;
const RESUME_AUTOSCROLL_THRESHOLD = 24;
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'quietchat:sidebar-collapsed';
const DESKTOP_MEDIA_QUERY = '(min-width: 768px)';

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveSidebarCollapsed(value: boolean) {
  if (!window.matchMedia(DESKTOP_MEDIA_QUERY).matches) return;

  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(value));
  } catch {
    // Storage may be unavailable, but collapsing the sidebar should still work.
  }
}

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
  const [chatsStatus, setChatsStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [settledChatId, setSettledChatId] = useState<string>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = chatId ?? 'new';
  const prompt = drafts[draftKey] ?? '';
  const [attachment, setAttachment] = useState<ChatAttachment>();
  const [attachmentResetKey, setAttachmentResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [activeTools, setActiveTools] = useState<ActiveTool[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [newChatDisabledTools, setNewChatDisabledTools] = useState<string[]>([]);
  const [savingTools, setSavingTools] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [newChatStyle, setNewChatStyle] = useState<ResponseStyle>('default');
  // Styles that are still being saved, by chat id, so a slow save only holds up its own chat.
  const [pendingStyles, setPendingStyles] = useState<Partial<Record<string, ResponseStyle>>>({});
  const voice = useSpeechRecognition({ value: prompt, onChange: setPrompt, onError: setError });
  const abortVoice = voice.abort;
  const bottom = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const startedChatId = useRef<string | null>(null);
  const savedStyleCount = useRef(0);
  const currentChatId = useRef(chatId);
  const streamControllerRef = useRef<AbortController | null>(null);
  const regenerationId = useRef(0);
  const regenerationInProgress = useRef(false);
  const isNearBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const currentChat = chats.find((chat) => chat.id === chatId);
  const activeTitle = currentChat?.title;
  const title = activeTitle || 'New chat';
  const messagesLoading = chatId !== undefined && settledChatId !== chatId;
  const disabledTools = chatId ? (currentChat?.disabledTools ?? []) : newChatDisabledTools;
  const savedStyle = chatId ? (currentChat?.style ?? 'default') : newChatStyle;
  const pendingStyle = chatId ? pendingStyles[chatId] : undefined;
  // Show a picked style right away, even though it is still being saved.
  const style = pendingStyle ?? savedStyle;
  const chatIsMissing = Boolean(chatId) && !currentChat;

  function setPrompt(value: string) {
    setDrafts((current) => ({ ...current, [draftKey]: value }));
  }

  function resetAutoScroll() {
    isNearBottomRef.current = true;
    lastScrollTopRef.current = scrollContainerRef.current?.scrollTop ?? 0;
  }

  useEffect(() => {
    currentChatId.current = chatId;
    if (chatId) {
      setNewChatDisabledTools([]);
      setNewChatStyle('default');
    }
  }, [chatId]);

  useEffect(() => {
    listChats()
      .then((loadedChats) => {
        setChats(loadedChats);
        setChatsStatus('loaded');
      })
      .catch((reason: unknown) => {
        setChatsStatus('failed');
        setError(reason instanceof ApiError ? reason.message : 'Unable to load chats.');
      });
  }, []);

  // The list only holds recent chats, so an older chat opened by its link is loaded here with its style.
  useEffect(() => {
    if (!chatId || chatsStatus === 'loading' || !chatIsMissing) return;
    getChat(chatId)
      .then((chat) => setChats((current) => current.some((item) => item.id === chat.id) ? current : [...current, chat]))
      .catch(() => {}); // Loading this chat's messages already reports the error.
  }, [chatId, chatIsMissing, chatsStatus]);

  useEffect(() => {
    let ignore = false;
    regenerationId.current += 1;

    if (regenerationInProgress.current) {
      regenerationInProgress.current = false;
      setBusy(false);
    }

    setActiveTools([]);
    abortVoice();
    setError('');
    setAttachment(undefined);

    if (!chatId) {
      resetAutoScroll();
      setSettledChatId(undefined);
      setMessages([]);
    } else if (startedChatId.current === chatId) {
      // A chat created by the first message already shows that message and its streaming reply.
      startedChatId.current = null;
    } else {
      resetAutoScroll();
      setSettledChatId(undefined);
      setMessages([]);
      listMessages(chatId)
        .then((loadedMessages) => {
          if (!ignore) {
            resetAutoScroll();
            setSettledChatId(chatId);
            setMessages((current) => {
              const streamedAssistantById = new Map(
                current
                  .filter((message) => message.role === 'assistant' && message.id !== 'assistant-pending')
                  .map((message) => [message.id, message]),
              );
              const loadedIds = new Set(loadedMessages.map((message) => message.id));
              const latestLoadedMessages = loadedMessages.map(
                (message) => streamedAssistantById.get(message.id) ?? message,
              );
              const streamedAssistantMessages = [...streamedAssistantById.values()].filter(
                (message) => !loadedIds.has(message.id),
              );
              const pendingMessages = current.filter((message) => message.id === 'assistant-pending');
              return [...latestLoadedMessages, ...streamedAssistantMessages, ...pendingMessages];
            });
          }
        })
        .catch((reason: unknown) => {
          if (ignore) return;
          setSettledChatId(chatId);
          setError(reason instanceof ApiError ? reason.message : 'Unable to load messages.');
        });
    }

    return () => {
      ignore = true;
    };
  }, [abortVoice, chatId]);

  useEffect(() => {
    if (isNearBottomRef.current) {
      bottom.current?.scrollIntoView?.({ behavior: 'auto' });
    }
  }, [messages]);

  // Show the open chat's title in the browser tab. The cleanup restores the default
  // when the title changes and when this page unmounts, for example after sign-out.
  useEffect(() => {
    document.title = activeTitle ? `${activeTitle} · QuietChat` : 'QuietChat';
    return () => {
      document.title = 'QuietChat';
    };
  }, [activeTitle]);

  const markResponseDone = useBackgroundDoneTitle(activeTitle);

  // The server creates a conversation with the first message, so a new chat is just the empty composer.
  function newChat() {
    abortVoice();
    setDrafts((current) => ({ ...current, new: '' }));
    setError('');
    setAttachment(undefined);
    setAttachmentResetKey((current) => current + 1);
    setSidebarOpen(false);
    setNewChatDisabledTools([]);
    setNewChatStyle('default');
    navigate('/chats');
  }

  useShortcuts({
    onNewChat() {
      newChat();
      input.current?.focus();
    },
    onFocusInput: () => input.current?.focus(),
    onOpenHelp: () => setShortcutsOpen(true),
    },
    input,
    !shortcutsOpen,
  );

  function storeChatTools(chat: Chat) {
    setChats((current) => {
      const existing = current.find((item) => item.id === chat.id);
      return existing
        ? current.map((item) => (item.id === chat.id ? { ...item, disabledTools: chat.disabledTools } : item))
        : [chat, ...current];
    });
  }

  async function loadChatTools() {
    if (chatId) storeChatTools(await getChat(chatId));
  }

  async function changeChatTools(next: string[]) {
    if (!chatId) {
      setNewChatDisabledTools(next);
      return;
    }
    setSavingTools(true);
    try {
      storeChatTools(await updateChatTools(chatId, next));
    } finally {
      setSavingTools(false);
    }
  }

  async function changeStyle(next: ResponseStyle) {
    if (!chatId) {
      setNewChatStyle(next);
      return;
    }
    setError('');
    setPendingStyles((current) => ({ ...current, [chatId]: next }));
    try {
      const updatedChat = await updateChatStyle(chatId, next);
      savedStyleCount.current += 1;
      setChats((current) =>
        current.map((chat) => (chat.id === chatId ? { ...chat, style: updatedChat.style } : chat)));
    } catch (reason) {
      if (currentChatId.current === chatId) {
        setError(reason instanceof ApiError ? reason.message : 'Unable to save the response style.');
      }
    } finally {
      setPendingStyles((current) => ({ ...current, [chatId]: undefined }));
    }
  }

  async function handleRenameChat(id: string, newTitle: string) {
    const updatedChat = await renameChat(id, newTitle);
    // A rename never changes the style, so keep the one shown here: it may be newer than this response.
    setChats((current) => current.map((chat) => (chat.id === id ? { ...updatedChat, style: chat.style } : chat)));
  }

  async function handleBranch(messageId: string) {
    if (!chatId || busy) return;

    setError('');

    try {
      const newChat = await branchChat(chatId, messageId);

      setChats((current) => [
        newChat,
        ...current.filter((chat) => chat.id !== newChat.id),
      ]);

      setSidebarOpen(false);
      navigate(`/chats/${newChat.id}`);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : 'Unable to branch this conversation.',
      );
    }
  }
  async function handlePinChat(id: string, pinned: boolean) {
    const updatedChat = await pinChat(id, pinned);

    setChats((current) =>
      current.map((chat) => (chat.id === id ? { ...chat, pinnedAt: updatedChat.pinnedAt } : chat)),
    );
  }

  function stopGeneration() {
    streamControllerRef.current?.abort();
  }

  function finishAbortedResponse(submittedChatId?: string, responseChatId?: string, receivedConversation = false) {
    setActiveTools([]);
    const responseIsVisible = currentChatId.current === (responseChatId ?? submittedChatId)
      || (responseChatId !== undefined && startedChatId.current === responseChatId);
    if (responseIsVisible) {
      setMessages((current) => current.flatMap((message) => {
        if (message.id !== 'assistant-pending') return [message];
        return message.content ? [{ ...message, id: crypto.randomUUID(), stopped: true }] : [];
      }));
    }
    if (!receivedConversation) {
      listChats().then(setChats).catch(() => {});
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = prompt.trim();
    if (!content || busy || savingTools || pendingStyle) return;
    const submittedChatId = chatId;
    const submittedDisabledTools = disabledTools;
    const submittedStyle = style;
    let responseChatId = chatId;
    let receivedConversation = false;
    const controller = new AbortController();
    streamControllerRef.current = controller;
    abortVoice();
    setPrompt('');
    setAttachment(undefined);
    setAttachmentResetKey((current) => current + 1);
    setError('');
    setActiveTools([]);
    setBusy(true);
    setStreaming(true);
    resetAutoScroll();
    setMessages((current) => [
      ...current,
      { id: crypto.randomUUID(), role: 'user', content },
      { id: 'assistant-pending', role: 'assistant', content: '' },
    ]);
    try {
      const response = await streamMessage(
        content,
        chatId,
        attachment,
        chatId ? undefined : submittedDisabledTools,
        submittedStyle,
        controller.signal,
      );
      if (!response.body) throw new Error('The server did not start a response stream.');
      for await (const streamEvent of readSseStream(response.body)) {
        if (controller.signal.aborted) break;
        if (streamEvent.type === 'conversation') receivedConversation = true;
        applyEvent(streamEvent, submittedChatId, responseChatId, submittedDisabledTools, submittedStyle, controller);
        if (streamEvent.type === 'conversation') responseChatId = streamEvent.conversationId;
      }
      if (controller.signal.aborted) {
        finishAbortedResponse(submittedChatId, responseChatId, receivedConversation);
      }
    } catch (reason) {
      if (controller.signal.aborted) {
        finishAbortedResponse(submittedChatId, responseChatId, receivedConversation);
        return;
      }
      const responseIsVisible =
        currentChatId.current === (responseChatId ?? submittedChatId) ||
        (responseChatId !== undefined && startedChatId.current === responseChatId);
      if (responseIsVisible) {
        setError(
          reason instanceof ApiError ? reason.message : 'The assistant could not reply. Please try again.',
        );
        setMessages((current) => current.filter((message) => message.id !== 'assistant-pending'));
      }
    } finally {
      if (streamControllerRef.current === controller) {
        streamControllerRef.current = null;
        setBusy(false);
        setStreaming(false);
      }
    }
  }

  async function regenerate(messageId: string) {
    if (!chatId || busy) return;

    const messageIndex = messages.findIndex((message) => message.id === messageId);
    const targetMessage = messages[messageIndex];

    if (
      !targetMessage ||
      targetMessage.role !== 'assistant' ||
      targetMessage.stopped ||
      messageIndex !== messages.length - 1 ||
      messages[messageIndex - 1]?.role !== 'user'
    ) {
      return;
    }

    const temporaryId = 'assistant-regenerating';
    const requestId = ++regenerationId.current;
    regenerationInProgress.current = true;

    setError('');
    setActiveTools([]);
    setBusy(true);
    setMessages((current) => [...current, { id: temporaryId, role: 'assistant', content: '' }]);

    let completed = false;

    try {
      const response = await streamRegenerate(chatId);

      if (requestId !== regenerationId.current) return;

      if (!response.body) {
        throw new Error('The server did not start a response stream.');
      }

      for await (const event of readSseStream(response.body)) {
        if (requestId !== regenerationId.current) break;
        if (event.type === 'token') {
          setMessages((current) =>
            current.map((message) =>
              message.id === temporaryId ? { ...message, content: message.content + event.text } : message,
            ),
          );
        } else if (event.type === 'tool') {
          setActiveTools((current) => {
            const existing = current.filter((tool) => tool.name !== event.name);
            return [...existing, { name: event.name, status: event.status }];
          });
        } else if (event.type === 'done') {
          completed = true;

          setMessages((current) =>
            current
              .filter((message) => message.id !== temporaryId)
              .map((message) =>
                message.id === messageId
                  ? {
                      ...message,
                      id: event.messageId,
                      content: event.text,
                      toolsUsed: event.toolsUsed,
                      usage: event.usage,
                    }
                  : message,
              ),
          );

          setActiveTools([]);
          break;
        } else if (event.type === 'error') {
          completed = true;
          setError(event.message);
          setMessages((current) => current.filter((message) => message.id !== temporaryId));
          setActiveTools([]);
          break;
        }
      }

      if (!completed) {
        throw new Error('The response stream ended before regeneration completed.');
      }
    } catch (reason) {
      if (requestId === regenerationId.current) {
        setError(
          reason instanceof ApiError
            ? reason.message
            : 'The assistant could not regenerate its answer. Please try again.',
        );

        setMessages((current) => current.filter((message) => message.id !== temporaryId));

        setActiveTools([]);
      }
    } finally {
      if (requestId === regenerationId.current) {
        regenerationInProgress.current = false;
        setBusy(false);
      }
    }
  }

  function openSidebar() {
    setSidebarOpen(true);
    setSidebarCollapsed(false);
    saveSidebarCollapsed(false);
  }

  function collapseSidebar() {
    setSidebarOpen(false);
    setSidebarCollapsed(true);
    saveSidebarCollapsed(true);
  }

  function applySuggestion(text: string) {
    setPrompt(text);
    input.current?.focus();
  }

  function refreshChat(chatId: string) {
    const countBefore = savedStyleCount.current;
    getChat(chatId)
      .then((updatedChat) => {
        // A style saved while this request was loading is newer than the one in its response.
        const keepStyle = savedStyleCount.current !== countBefore;
        setChats((current) => current.map((chat) => {
          if (chat.id !== chatId) return chat;
          return keepStyle ? { ...updatedChat, style: chat.style } : updatedChat;
        }));
      })
      .catch(() => {});
  }

  function applyEvent(
    event: StreamEvent,
    submittedChatId?: string,
    responseChatId?: string,
    initialTools: string[] = [],
    initialStyle: ResponseStyle = 'default',
    controller?: AbortController,
  ) {
    const responseIsVisible =
      currentChatId.current === (responseChatId ?? submittedChatId) ||
      (responseChatId !== undefined && startedChatId.current === responseChatId);

    if (event.type === 'conversation') {
      if (event.conversationId === submittedChatId) {
        // The server has saved the message, so move this chat to the top instead of waiting
        // for the reply, which can be slow or fail. Use the id the server sent back, and do this
        // even when another chat is selected, so the sidebar always matches the server's order.
        const sentChatId = event.conversationId;
        setChats((current) => {
          const sentChat = current.find((chat) => chat.id === sentChatId);
          return sentChat
            ? [
                { ...sentChat, updatedAt: new Date().toISOString() },
                ...current.filter((chat) => chat.id !== sentChatId),
              ]
            : current;
        });
        refreshChat(sentChatId);
        return;
      }
      setChats((current) => [
        {
          id: event.conversationId,
          title: event.title,
          updatedAt: new Date().toISOString(),
          disabledTools: initialTools,
          style: initialStyle,
        },
        ...current,
      ]);
      refreshChat(event.conversationId);
      if (!responseIsVisible) return;

      // A new conversation already shows its first message and streaming reply, so don't reload them.
      startedChatId.current = event.conversationId;
      setSettledChatId(event.conversationId);
      navigate(`/chats/${event.conversationId}`, { replace: true });
    } else if (event.type === 'token') {
      if (!responseIsVisible) return;

      setMessages((current) =>
        current.map((message) =>
          message.id === 'assistant-pending'
            ? { ...message, content: message.content + event.text }
            : message,
        ),
      );
    } else if (event.type === 'tool') {
      if (!responseIsVisible) return;

      setActiveTools((current) => {
        const existing = current.filter((tool) => tool.name !== event.name);
        return [...existing, { name: event.name, status: event.status }];
      });
    } else if (event.type === 'done') {
      if (controller && streamControllerRef.current === controller) setStreaming(false);
      markResponseDone();
      if (!responseIsVisible) return;

      setMessages((current) => {
        const reply: Message = {
          id: event.messageId,
          role: 'assistant',
          content: event.text,
          toolsUsed: event.toolsUsed,
          ...(event.usage ? { usage: event.usage } : {}),
        };

        if (current.some((message) => message.id === event.messageId)) {
          return current
            .filter((message) => message.id !== 'assistant-pending')
            .map((message) => (message.id === event.messageId ? reply : message));
        }

        if (current.some((message) => message.id === 'assistant-pending')) {
          return current.map((message) => (message.id === 'assistant-pending' ? reply : message));
        }

        return [...current, reply];
      });
    } else if (event.type === 'title') {
      setChats((current) =>
        current.map((chat) => (chat.id === event.conversationId ? { ...chat, title: event.title } : chat)),
      );
    } else if (event.type === 'error') {
      if (controller && streamControllerRef.current === controller) setStreaming(false);
      if (!responseIsVisible) return;

      setError(event.message);
      setMessages((current) => current.filter((message) => message.id !== 'assistant-pending'));
      setActiveTools([]);
    }
  }

  return (
    <div className="flex h-dvh min-h-120 bg-background">
      <ChatSidebar
        chats={chats}
        status={chatsStatus}
        chatId={chatId}
        userName={user?.name}
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        onNewChat={newChat}
        onRenameChat={handleRenameChat}
        onPinChat={handlePinChat}
        onSignOut={() => void logout()}
        onClose={() => setSidebarOpen(false)}
        onCollapse={collapseSidebar}
      />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AppHeader
          title={title}
          sidebarCollapsed={sidebarCollapsed}
          onMenuClick={openSidebar}
          onSearchClick={() => setSearchOpen(true)}
          messages={messages}
          busy={busy}
          onShortcutsClick={() => setShortcutsOpen(true)}
        />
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
          {messagesLoading && chatsStatus !== 'loading' && (
            <p role="status" className="sr-only">
              Loading…
            </p>
          )}
          <MessageList
            messages={messages}
            loading={messagesLoading}
            busy={busy || Boolean(pendingStyle)}
            activeTools={activeTools}
            onSuggestion={applySuggestion}
            onRegenerate={regenerate}
            onBranch={handleBranch}
          />
          <div ref={bottom} />
        </section>
        <div className="w-full px-4 pb-4 sm:px-10 sm:pb-6">
          {error && (
            <p role="alert" className="mx-auto mb-3 max-w-3xl px-2 text-sm text-danger">
              {error}
            </p>
          )}
          <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center gap-2">
            <ChatToolsMenu
              key={chatId ?? 'new'}
              disabledTools={disabledTools}
              busy={busy}
              onLoad={loadChatTools}
              onChange={changeChatTools}
            />
            <ResponseStylePicker
              style={style}
              disabled={busy || chatIsMissing}
              saving={Boolean(pendingStyle)}
              onChange={(next) => void changeStyle(next)}
            />
          </div>
          <MessageInput
            value={prompt}
            busy={busy || savingTools || Boolean(pendingStyle)}
            streaming={streaming}
            attachment={attachment}
            attachmentResetKey={`${chatId ?? 'new'}:${attachmentResetKey}`}
            inputRef={input}
            voice={voice}
            onChange={setPrompt}
            onAttachmentChange={setAttachment}
            onSubmit={submit}
            onStop={stopGeneration}
          />
          <p className="mt-3 text-center text-xs text-muted">
            AI can make mistakes. Check important information.
          </p>
        </div>
      </main>
      <SearchDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelect={(result) => {
          setSearchOpen(false);
          navigate(`/chats/${result.chatId}`);
        }}
      />
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}
