import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../theme/ThemeProvider.tsx';
import { ChatPage, isNearBottom } from './ChatPage.tsx';

vi.mock('../auth/AuthContext.tsx', () => ({
  useAuth: () => ({ user: { name: 'Student' }, logout: vi.fn() }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it('scrolls to loaded messages without treating the scroll promise as effect cleanup', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: [] } });
    if (url === '/api/conversation/chat-1/messages') {
      return Response.json({
        success: true,
        data: { messages: [{ id: 'message-1', role: 'assistant', content: 'Loaded message' }] },
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  }));
  const scrollIntoView = vi.fn().mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });

  try {
    const { unmount } = render(
      <StrictMode>
        <MemoryRouter initialEntries={['/chats/chat-1']}>
          <ThemeProvider>
            <Routes>
              <Route path="/chats/:chatId" element={<ChatPage />} />
            </Routes>
          </ThemeProvider>
        </MemoryRouter>
      </StrictMode>,
    );
    expect(await screen.findByText('Loaded message')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: 'auto' });
    unmount();
  } finally {
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  }
});

describe('chat workspace', () => {
  const chats = [{ id: 'chat-1', title: 'Trip to Kyoto' }, { id: 'chat-2', title: 'Team time zones' }];

  function renderChat(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider>
          <Routes>
            <Route path="/chats" element={<ChatPage />} />
            <Route path="/chats/:chatId" element={<ChatPage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({
          success: true,
          data: { messages: [{ id: 'message-1', role: 'assistant', content: 'Kyoto is mild this weekend.' }] },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('filters the sidebar chats by title', async () => {
    const user = userEvent.setup();
    renderChat('/chats');
    expect(await screen.findByRole('link', { name: 'Team time zones' })).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: 'Search chats' }), 'kyoto');
    expect(screen.getByRole('link', { name: 'Trip to Kyoto' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Team time zones' })).not.toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: 'Search chats' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search chats' }), 'recipes');
    expect(screen.getByText('No matching chats')).toBeInTheDocument();
  });

  it('renames a chat and updates its sidebar title without reloading', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation/chat-1' && init?.method === 'PATCH') {
        expect(JSON.parse(String(init.body))).toEqual({ title: 'Spring in Kyoto' });
        return Response.json({
          success: true,
          data: { conversation: { id: 'chat-1', title: 'Spring in Kyoto' } },
        });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({ success: true, data: { messages: [] } });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderChat('/chats');
    await screen.findByRole('link', { name: 'Trip to Kyoto' });

    await user.click(screen.getByRole('button', { name: 'Rename Trip to Kyoto' }));
    const titleInput = screen.getByRole('textbox', { name: 'Chat title' });
    await user.clear(titleInput);
    await user.type(titleInput, 'Spring in Kyoto');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('link', { name: 'Spring in Kyoto' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/conversation/chat-1',
      expect.objectContaining({ method: 'PATCH' }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('validates a blank title and displays rename request errors accessibly', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation/chat-1' && init?.method === 'PATCH') {
        return Response.json({
          success: false,
          message: 'Unable to rename this chat',
          error: { code: 'RENAME_FAILED', details: [] },
        }, { status: 500 });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({ success: true, data: { messages: [] } });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderChat('/chats');
    await screen.findByRole('link', { name: 'Trip to Kyoto' });

    await user.click(screen.getByRole('button', { name: 'Rename Trip to Kyoto' }));
    const titleInput = screen.getByRole('textbox', { name: 'Chat title' });
    await user.clear(titleInput);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Title must be 1–80 characters.');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.type(titleInput, 'New title');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to rename this chat');
    expect(screen.getByRole('textbox', { name: 'Chat title' })).toHaveValue('New title');
  });

  it('puts a suggestion into the composer without sending it', async () => {
    const user = userEvent.setup();
    renderChat('/chats');
    await user.click(screen.getByRole('button', { name: 'What is 18% of 2,450?' }));
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('What is 18% of 2,450?');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
    expect(fetch).not.toHaveBeenCalledWith('/api/conversation', expect.objectContaining({ method: 'POST' }));
  });

  function stubConversation(stream: string) {
    const requests: string[] = [];
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      requests.push(`${init?.method ?? 'GET'} ${url}`);
      if (url === '/api/conversation' && init?.method === 'POST') {
        sent.push(JSON.parse(String(init.body)));
        return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({
          success: true,
          data: { messages: [{ id: 'message-1', role: 'assistant', content: 'Kyoto is mild this weekend.' }] },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    return { requests, sent };
  }

  it('starts a conversation with the first message and shows its AI-generated title', async () => {
    const { requests, sent } = stubConversation(
      'event: conversation\ndata: {"conversationId":"chat-new","title":"New chat"}\n\n'
      + 'event: done\ndata: {"messageId":"reply-1","text":"Hello back","toolsUsed":[]}\n\n'
      + 'event: title\ndata: {"conversationId":"chat-new","title":"Friendly Greeting"}\n\n',
    );
    const user = userEvent.setup();
    renderChat('/chats');
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello{Enter}');

    expect(await screen.findByRole('link', { name: 'Friendly Greeting' })).toHaveAttribute('href', '/chats/chat-new');
    expect(screen.getAllByRole('article').map((message) => message.textContent)).toEqual(['Hello', 'Hello back']);
    expect(sent).toEqual([{ content: 'Hello' }]);
    expect(requests).not.toContain('GET /api/conversation/chat-new/messages');
  });

  it('stays on the selected chat when the first conversation event arrives late', async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation' && init?.method === 'POST') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller;
          },
        }), { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({
          success: true,
          data: { messages: [{ id: 'message-1', role: 'assistant', content: 'Selected chat message.' }] },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderChat('/chats');

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello{Enter}');
    await waitFor(() => expect(streamController).toBeDefined());
    await user.click(await screen.findByRole('link', { name: 'Trip to Kyoto' }));
    expect(await screen.findByText('Selected chat message.')).toBeInTheDocument();

    await act(async () => {
      const encoder = new TextEncoder();
      streamController?.enqueue(encoder.encode(
        'event: conversation\ndata: {"conversationId":"chat-new","title":"New chat"}\n\n',
      ));
      streamController?.enqueue(encoder.encode(
        'event: done\ndata: {"messageId":"reply-1","text":"Hello back","toolsUsed":[]}\n\n',
      ));
      streamController?.enqueue(encoder.encode(
        'event: title\ndata: {"conversationId":"chat-new","title":"Friendly Greeting"}\n\n',
      ));
      streamController?.close();
    });

    expect(await screen.findByRole('link', { name: 'Friendly Greeting' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Trip to Kyoto' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Selected chat message.')).toBeInTheDocument();
    expect(screen.queryByText('Hello back')).not.toBeInTheDocument();
  });

  it('shows the final reply when returning to a chat before its stream finishes', async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation' && init?.method === 'POST') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller;
          },
        }), { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({
          success: true,
          data: { messages: [{ id: 'message-1', role: 'assistant', content: 'Selected chat message.' }] },
        });
      }
      if (url === '/api/conversation/chat-new/messages') {
        return Response.json({
          success: true,
          data: { messages: [{ id: 'user-new', role: 'user', content: 'Hello' }] },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderChat('/chats');

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello{Enter}');
    await waitFor(() => expect(streamController).toBeDefined());
    const encoder = new TextEncoder();
    await act(async () => {
      streamController?.enqueue(encoder.encode(
        'event: conversation\ndata: {"conversationId":"chat-new","title":"New chat"}\n\n',
      ));
    });
    await screen.findByRole('link', { name: 'New chat' });
    await act(async () => {
      streamController?.enqueue(encoder.encode('event: token\ndata: {"text":"Partial"}\n\n'));
    });
    expect(screen.getByText('Partial')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Trip to Kyoto' }));
    expect(await screen.findByText('Selected chat message.')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'New chat' }));
    expect(await screen.findByText('Hello')).toBeInTheDocument();

    await act(async () => {
      streamController?.enqueue(encoder.encode(
        'event: done\ndata: {"messageId":"reply-1","text":"Hello back","toolsUsed":[]}\n\n',
      ));
      streamController?.close();
    });

    expect(await screen.findByText('Hello back')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New chat' })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps a fresh composer empty when an earlier new-chat reply finishes late', async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation' && init?.method === 'POST') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller;
          },
        }), { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      throw new Error(`Unexpected request: ${url}`);
    }));
    const user = userEvent.setup();
    renderChat('/chats');

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'First prompt{Enter}');
    await waitFor(() => expect(streamController).toBeDefined());
    await act(async () => {
      streamController?.enqueue(new TextEncoder().encode(
        'event: conversation\ndata: {"conversationId":"chat-new","title":"New chat"}\n\n',
      ));
    });
    expect(await screen.findByRole('link', { name: 'New chat' })).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('button', { name: 'New chat' }));
    const composer = screen.getByRole('textbox', { name: 'Message' });
    expect(composer).toHaveValue('');

    await act(async () => {
      streamController?.enqueue(new TextEncoder().encode(
        'event: done\ndata: {"messageId":"reply-1","text":"Old reply","toolsUsed":[]}\n\n',
      ));
      streamController?.close();
    });

    expect(composer).toHaveValue('');
    expect(screen.queryByText('Old reply')).not.toBeInTheDocument();
  });

  it('continues the open conversation by sending its id', async () => {
    const { sent } = stubConversation(
      'event: conversation\ndata: {"conversationId":"chat-1","title":"Trip to Kyoto"}\n\n'
      + 'event: done\ndata: {"messageId":"reply-2","text":"Pack a light jacket.","toolsUsed":[]}\n\n',
    );
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await screen.findByText('Kyoto is mild this weekend.');
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'What should I pack?{Enter}');

    expect(await screen.findByText('Pack a light jacket.')).toBeInTheDocument();
    expect(sent).toEqual([{ content: 'What should I pack?', conversationId: 'chat-1' }]);
    expect(screen.getAllByRole('link', { name: 'Trip to Kyoto' })).toHaveLength(1);
  });

  it('moves a chat to the top of the sidebar after its reply finishes', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation' && init?.method === 'POST') {
        return new Response(
          'event: conversation\ndata: {"conversationId":"chat-2","title":"Team time zones"}\n\n'
          + 'event: done\ndata: {"messageId":"reply-3","text":"It is 9 am in Tokyo.","toolsUsed":[]}\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-2/messages') return Response.json({ success: true, data: { messages: [] } });
      throw new Error(`Unexpected request: ${url}`);
    }));
    const user = userEvent.setup();
    renderChat('/chats/chat-2');
    const sidebar = screen.getByRole('navigation', { name: 'Chats' });
    await within(sidebar).findByRole('link', { name: 'Team time zones' });
    const sidebarTitles = () => within(sidebar).getAllByRole('link').map((link) => link.textContent);
    expect(sidebarTitles()).toEqual(['Trip to Kyoto', 'Team time zones']);

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'What time is it in Tokyo?{Enter}');

    expect(await screen.findByText('It is 9 am in Tokyo.')).toBeInTheDocument();
    expect(sidebarTitles()).toEqual(['Team time zones', 'Trip to Kyoto']);
  });

  it('moves a chat to the top while its reply is pending and keeps it there if the reply fails', async () => {
    const encoder = new TextEncoder();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation' && init?.method === 'POST') {
        return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-2/messages') return Response.json({ success: true, data: { messages: [] } });
      throw new Error(`Unexpected request: ${url}`);
    }));
    const user = userEvent.setup();
    renderChat('/chats/chat-2');
    const sidebar = screen.getByRole('navigation', { name: 'Chats' });
    await within(sidebar).findByRole('link', { name: 'Team time zones' });
    const sidebarTitles = () => within(sidebar).getAllByRole('link').map((link) => link.textContent);

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'What time is it in Tokyo?{Enter}');
    await act(async () => {
      stream.enqueue(encoder.encode('event: conversation\ndata: {"conversationId":"chat-2","title":"Team time zones"}\n\n'));
    });

    // The reply is still pending, but the chat has already moved up.
    await waitFor(() => expect(sidebarTitles()).toEqual(['Team time zones', 'Trip to Kyoto']));
    expect(screen.getByText('Thinking…')).toBeInTheDocument();

    await act(async () => {
      stream.enqueue(encoder.encode('event: error\ndata: {"message":"The assistant could not reply. Please try again."}\n\n'));
      stream.close();
    });

    // The reply failed, and the chat stays at the top.
    expect(await screen.findByRole('alert')).toHaveTextContent('The assistant could not reply.');
    expect(sidebarTitles()).toEqual(['Team time zones', 'Trip to Kyoto']);
  });

  it('removes the unfinished reply when the stream reports an error', async () => {
    stubConversation(
      'event: conversation\ndata: {"conversationId":"chat-1","title":"Trip to Kyoto"}\n\n'
      + 'event: token\ndata: {"text":"Partial reply"}\n\n'
      + 'event: error\ndata: {"message":"The assistant could not reply. Please try again."}\n\n',
    );
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await screen.findByText('Kyoto is mild this weekend.');
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent('The assistant could not reply.');
    expect(screen.queryByText('Partial reply')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  });

  it('clears displayed messages while the newly selected chat is loading', async () => {
    let resolveChatB!: (response: Response) => void;
    const chatBResponse = new Promise<Response>((resolve) => { resolveChatB = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({
          success: true,
          data: { messages: [{ id: 'message-a', role: 'assistant', content: 'Kyoto is mild this weekend.' }] },
        });
      }
      if (url === '/api/conversation/chat-2/messages') return chatBResponse;
      throw new Error(`Unexpected request: ${url}`);
    }));

    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    expect(await screen.findByText('Kyoto is mild this weekend.')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Team time zones' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      '/api/conversation/chat-2/messages', expect.objectContaining({ credentials: 'include' }),
    ));
    expect(screen.queryByText('Kyoto is mild this weekend.')).not.toBeInTheDocument();

    await act(async () => {
      resolveChatB(Response.json({
        success: true,
        data: { messages: [{ id: 'message-b', role: 'assistant', content: 'Team time zones message' }] },
      }));
    });
    expect(await screen.findByText('Team time zones message')).toBeInTheDocument();
  });

  it('keeps the active chat messages when an older chat request resolves later', async () => {
    let resolveChatA!: (response: Response) => void;
    let resolveChatB!: (response: Response) => void;
    const chatAResponse = new Promise<Response>((resolve) => { resolveChatA = resolve; });
    const chatBResponse = new Promise<Response>((resolve) => { resolveChatB = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') return chatAResponse;
      if (url === '/api/conversation/chat-2/messages') return chatBResponse;
      throw new Error(`Unexpected request: ${url}`);
    }));

    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await user.click(await screen.findByRole('link', { name: 'Team time zones' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      '/api/conversation/chat-2/messages', expect.objectContaining({ credentials: 'include' }),
    ));

    await act(async () => {
      resolveChatB(Response.json({
        success: true,
        data: { messages: [{ id: 'message-b', role: 'assistant', content: 'Chat B message' }] },
      }));
    });
    expect(await screen.findByText('Chat B message')).toBeInTheDocument();

    await act(async () => {
      resolveChatA(Response.json({
        success: true,
        data: { messages: [{ id: 'message-a', role: 'assistant', content: 'Late Chat A message' }] },
      }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByText('Late Chat A message')).not.toBeInTheDocument();
    expect(screen.getByText('Chat B message')).toBeInTheDocument();
  });

  it('does not show an error from a chat that is no longer active', async () => {
    let rejectChatA!: (reason: Error) => void;
    let resolveChatB!: (response: Response) => void;
    const chatAResponse = new Promise<Response>((_resolve, reject) => { rejectChatA = reject; });
    const chatBResponse = new Promise<Response>((resolve) => { resolveChatB = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') return chatAResponse;
      if (url === '/api/conversation/chat-2/messages') return chatBResponse;
      throw new Error(`Unexpected request: ${url}`);
    }));

    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await user.click(await screen.findByRole('link', { name: 'Team time zones' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      '/api/conversation/chat-2/messages', expect.objectContaining({ credentials: 'include' }),
    ));
    await act(async () => {
      resolveChatB(Response.json({ success: true, data: { messages: [] } }));
    });

    await act(async () => {
      rejectChatA(new Error('Chat A failed to load'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('copies an assistant reply and confirms it', async () => {
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await screen.findByText('Kyoto is mild this weekend.');
    await user.click(screen.getByRole('button', { name: 'Copy message' }));
    await expect(navigator.clipboard.readText()).resolves.toBe('Kyoto is mild this weekend.');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  function setScrollMetrics(
    element: HTMLElement,
    metrics: { scrollHeight: number; clientHeight: number; scrollTop: number },
  ) {
    Object.defineProperty(element, 'scrollHeight', { configurable: true, value: metrics.scrollHeight });
    Object.defineProperty(element, 'clientHeight', { configurable: true, value: metrics.clientHeight });
    Object.defineProperty(element, 'scrollTop', { configurable: true, value: metrics.scrollTop });
  }

  function createControlledStream() {
    const encoder = new TextEncoder();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        controller = ctrl;
      },
    });
    return {
      stream,
      push: (chunk: string) => controller.enqueue(encoder.encode(chunk)),
      close: () => controller.close(),
    };
  }

  function stubControlledConversation() {
    const controlled = createControlledStream();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation' && init?.method === 'POST') {
        return new Response(controlled.stream, { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({
          success: true,
          data: { messages: [{ id: 'message-1', role: 'assistant', content: 'Kyoto is mild this weekend.' }] },
        });
      }
      if (url === '/api/conversation/chat-2/messages') {
        return Response.json({
          success: true,
          data: { messages: [{ id: 'message-2', role: 'assistant', content: 'Tokyo is 3 hours ahead.' }] },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    return controlled;
  }

  it('auto-scrolls when a streaming chunk arrives while near the bottom', async () => {
    const controlled = stubControlledConversation();
    const scrollIntoView = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();

    renderChat('/chats/chat-1');
    const firstMessage = await screen.findByText('Kyoto is mild this weekend.');
    const scrollContainer = firstMessage.closest('section')!;
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 480 });
    fireEvent.scroll(scrollContainer);

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Tell me more{Enter}');
    scrollIntoView.mockClear();

    await act(async () => {
      controlled.push('event: token\ndata: {"text":"Chunk one."}\n\n');
    });
    expect(await screen.findByText('Chunk one.')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto' });

    await act(async () => {
      controlled.push('event: done\ndata: {"messageId":"reply-1","text":"Chunk one.","toolsUsed":[]}\n\n');
      controlled.close();
    });
  });

  it('does not auto-scroll when a streaming chunk arrives after the user scrolls up', async () => {
    const controlled = stubControlledConversation();
    const scrollIntoView = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();

    renderChat('/chats/chat-1');
    const firstMessage = await screen.findByText('Kyoto is mild this weekend.');
    const scrollContainer = firstMessage.closest('section')!;

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Tell me more{Enter}');
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 500 });
    fireEvent.scroll(scrollContainer);
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 100 });
    fireEvent.scroll(scrollContainer);
    scrollIntoView.mockClear();

    await act(async () => {
      controlled.push('event: token\ndata: {"text":"Streaming chunk."}\n\n');
    });
    expect(await screen.findByText('Streaming chunk.')).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();

    await act(async () => {
      controlled.push('event: done\ndata: {"messageId":"reply-1","text":"Streaming chunk.","toolsUsed":[]}\n\n');
      controlled.close();
    });
  });

  it('stops auto-scrolling when the user scrolls up by a small amount within 80 px of the bottom', async () => {
    const controlled = stubControlledConversation();
    const scrollIntoView = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();

    renderChat('/chats/chat-1');
    const firstMessage = await screen.findByText('Kyoto is mild this weekend.');
    const scrollContainer = firstMessage.closest('section')!;

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Tell me more{Enter}');
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 500 });
    fireEvent.scroll(scrollContainer);
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 490 });
    fireEvent.scroll(scrollContainer);
    scrollIntoView.mockClear();

    await act(async () => {
      controlled.push('event: token\ndata: {"text":"Small scroll up."}\n\n');
    });
    expect(await screen.findByText('Small scroll up.')).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();

    await act(async () => {
      controlled.push('event: done\ndata: {"messageId":"reply-1","text":"Small scroll up.","toolsUsed":[]}\n\n');
      controlled.close();
    });
  });

  it('resumes auto-scrolling when the user scrolls down to within 24 px of the bottom', async () => {
    const controlled = stubControlledConversation();
    const scrollIntoView = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();

    renderChat('/chats/chat-1');
    const firstMessage = await screen.findByText('Kyoto is mild this weekend.');
    const scrollContainer = firstMessage.closest('section')!;

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Tell me more{Enter}');
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 500 });
    fireEvent.scroll(scrollContainer);
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 100 });
    fireEvent.scroll(scrollContainer);
    scrollIntoView.mockClear();

    await act(async () => {
      controlled.push('event: token\ndata: {"text":"First "}\n\n');
    });
    expect(await screen.findByText('First')).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();

    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 476 });
    fireEvent.scroll(scrollContainer);

    await act(async () => {
      controlled.push('event: token\ndata: {"text":"second."}\n\n');
    });
    expect(await screen.findByText('First second.')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto' });

    await act(async () => {
      controlled.push('event: done\ndata: {"messageId":"reply-1","text":"First second.","toolsUsed":[]}\n\n');
      controlled.close();
    });
  });

  it('does not resume auto-scrolling when scrolling down while staying more than 24 px from the bottom', async () => {
    const controlled = stubControlledConversation();
    const scrollIntoView = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();

    renderChat('/chats/chat-1');
    const firstMessage = await screen.findByText('Kyoto is mild this weekend.');
    const scrollContainer = firstMessage.closest('section')!;

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Tell me more{Enter}');
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 500 });
    fireEvent.scroll(scrollContainer);
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 100 });
    fireEvent.scroll(scrollContainer);
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 475 });
    fireEvent.scroll(scrollContainer);
    scrollIntoView.mockClear();

    await act(async () => {
      controlled.push('event: token\ndata: {"text":"Still paused."}\n\n');
    });
    expect(await screen.findByText('Still paused.')).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();

    await act(async () => {
      controlled.push('event: done\ndata: {"messageId":"reply-1","text":"Still paused.","toolsUsed":[]}\n\n');
      controlled.close();
    });
  });

  it('keeps auto-scrolling when scrollTop decreases but distance stays within 4 px', async () => {
    const controlled = stubControlledConversation();
    const scrollIntoView = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();

    renderChat('/chats/chat-1');
    const firstMessage = await screen.findByText('Kyoto is mild this weekend.');
    const scrollContainer = firstMessage.closest('section')!;

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Tell me more{Enter}');
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 500 });
    fireEvent.scroll(scrollContainer);
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 496 });
    fireEvent.scroll(scrollContainer);
    scrollIntoView.mockClear();

    await act(async () => {
      controlled.push('event: token\ndata: {"text":"Keep scrolling."}\n\n');
    });
    expect(await screen.findByText('Keep scrolling.')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto' });

    await act(async () => {
      controlled.push('event: done\ndata: {"messageId":"reply-1","text":"Keep scrolling.","toolsUsed":[]}\n\n');
      controlled.close();
    });
  });

  it('scrolls to the bottom when sending a message while scrolled up', async () => {
    const controlled = stubControlledConversation();
    const scrollIntoView = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();

    renderChat('/chats/chat-1');
    const firstMessage = await screen.findByText('Kyoto is mild this weekend.');
    const scrollContainer = firstMessage.closest('section')!;
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 0 });
    fireEvent.scroll(scrollContainer);
    scrollIntoView.mockClear();

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Jump to bottom{Enter}');
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto' }));

    await act(async () => {
      controlled.push('event: done\ndata: {"messageId":"reply-1","text":"Done.","toolsUsed":[]}\n\n');
      controlled.close();
    });
  });

  it('scrolls to the bottom when switching chats even if scrolled up', async () => {
    stubControlledConversation();
    const scrollIntoView = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();

    renderChat('/chats/chat-1');
    const firstMessage = await screen.findByText('Kyoto is mild this weekend.');
    const scrollContainer = firstMessage.closest('section')!;
    setScrollMetrics(scrollContainer, { scrollHeight: 1000, clientHeight: 500, scrollTop: 0 });
    fireEvent.scroll(scrollContainer);
    scrollIntoView.mockClear();

    await user.click(screen.getByRole('link', { name: 'Team time zones' }));
    expect(await screen.findByText('Tokyo is 3 hours ahead.')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto' });
  });
});

describe('isNearBottom', () => {
  it('returns true when at the bottom', () => {
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 500, scrollTop: 500 })).toBe(true);
  });

  it('returns true when within the threshold', () => {
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 500, scrollTop: 476 })).toBe(true);
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 500, scrollTop: 485 })).toBe(true);
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 500, scrollTop: 420 }, 80)).toBe(true);
  });

  it('returns false when beyond the threshold', () => {
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 500, scrollTop: 475 })).toBe(false);
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 500, scrollTop: 0 })).toBe(false);
  });

  it('returns true when the distance is negative', () => {
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 500, scrollTop: 520 })).toBe(true);
  });
});
