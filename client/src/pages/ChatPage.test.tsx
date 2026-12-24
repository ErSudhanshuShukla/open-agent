import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FakeSpeechRecognition,
  installFakeSpeechRecognition,
  removeSpeechRecognition,
} from '../test/fakeSpeechRecognition.ts';
import { ThemeProvider } from '../theme/ThemeProvider.tsx';
import { ChatPage, isNearBottom } from './ChatPage.tsx';

vi.mock('../auth/AuthContext.tsx', () => ({
  useAuth: () => ({ user: { name: 'Student' }, logout: vi.fn() }),
}));

afterEach(() => {
  vi.useRealTimers();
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
  const chats = [
    { id: 'chat-1', title: 'Trip to Kyoto', updatedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString() },
    { id: 'chat-2', title: 'Team time zones', updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() },
  ];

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

  it('shows the open chat title in the browser tab', async () => {
    renderChat('/chats/chat-1');

    await waitFor(() => expect(document.title).toBe('Trip to Kyoto · QuietChat'));
  });

  it('shows only the app name in the browser tab for a new chat', async () => {
    document.title = 'Stale title';
    renderChat('/chats');

    await screen.findByRole('link', { name: 'Trip to Kyoto' });
    expect(document.title).toBe('QuietChat');
  });

  it('updates the browser tab title when switching to another chat', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages' || url === '/api/conversation/chat-2/messages') {
        return Response.json({ success: true, data: { messages: [] } });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await waitFor(() => expect(document.title).toBe('Trip to Kyoto · QuietChat'));

    await user.click(await screen.findByRole('link', { name: 'Team time zones' }));

    await waitFor(() => expect(document.title).toBe('Team time zones · QuietChat'));
  });

  it('updates the browser tab title after renaming the open chat', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation/chat-1' && init?.method === 'PATCH') {
        return Response.json({
          success: true,
          data: { conversation: { id: 'chat-1', title: 'Spring in Kyoto', updatedAt: new Date().toISOString() } },
        });
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({ success: true, data: { messages: [] } });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await waitFor(() => expect(document.title).toBe('Trip to Kyoto · QuietChat'));

    await user.click(screen.getByRole('button', { name: 'Rename Trip to Kyoto' }));
    const titleInput = screen.getByRole('textbox', { name: 'Chat title' });
    await user.clear(titleInput);
    await user.type(titleInput, 'Spring in Kyoto');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(document.title).toBe('Spring in Kyoto · QuietChat'));
  });

  it('restores the default browser tab title when the chat page unmounts', async () => {
    const { unmount } = renderChat('/chats/chat-1');
    await waitFor(() => expect(document.title).toBe('Trip to Kyoto · QuietChat'));

    unmount();

    expect(document.title).toBe('QuietChat');
  });

  it('sends selected tools with the first message of a new chat', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/tools') return Response.json({
        success: true, data: { tools: [{ name: 'calculator', description: 'Calculate numbers' }] },
      });
      if (url === '/api/conversation' && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ content: 'Hello', disabledTools: ['calculator'] });
        return new Response(
          'event: conversation\ndata: {"conversationId":"chat-new","title":"New chat"}\n\n'
          + 'event: done\ndata: {"messageId":"reply-1","text":"Hi","toolsUsed":[]}\n\n',
        );
      }
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderChat('/chats');
    await user.click(screen.getByRole('button', { name: 'Chat tools' }));
    const calculator = await screen.findByRole('checkbox', { name: /calculator/ });
    expect(calculator).toBeChecked();
    await user.click(calculator);
    expect(calculator).not.toBeChecked();
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello{Enter}');
    expect(await screen.findByText('Hi')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/conversation', expect.objectContaining({ method: 'POST' }));
  });

  it('saves tool changes for the selected chat and reports failed saves', async () => {
    let failSave = false;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/tools') return Response.json({
        success: true, data: { tools: [{ name: 'calculator', description: 'Calculate numbers' }] },
      });
      if (url === '/api/conversation/chat-1/tools' && init?.method === 'PATCH') {
        if (failSave) return Response.json({
          success: false, message: 'Unable to save tools', error: { code: 'FAILED', details: [] },
        }, { status: 500 });
        expect(JSON.parse(String(init.body))).toEqual({ disabledTools: ['calculator'] });
        return Response.json({
          success: true, data: { conversation: { ...chats[0], disabledTools: ['calculator'] } },
        });
      }
      if (url === '/api/conversation/chat-1') return Response.json({
        success: true, data: { conversation: { ...chats[0], disabledTools: [] } },
      });
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') return Response.json({
        success: true, data: { messages: [] },
      });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await user.click(screen.getByRole('button', { name: 'Chat tools' }));
    const calculator = await screen.findByRole('checkbox', { name: /calculator/ });
    await user.click(calculator);
    await waitFor(() => expect(calculator).not.toBeChecked());
    failSave = true;
    await user.click(calculator);
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to save tools');
    expect(calculator).not.toBeChecked();
  });

  it('waits for tool settings to save before sending a message', async () => {
    let finishSave!: (response: Response) => void;
    const saveResponse = new Promise<Response>((resolve) => { finishSave = resolve; });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/tools') return Response.json({
        success: true, data: { tools: [{ name: 'calculator', description: 'Calculate numbers' }] },
      });
      if (url === '/api/conversation/chat-1/tools' && init?.method === 'PATCH') return saveResponse;
      if (url === '/api/conversation/chat-1') return Response.json({
        success: true, data: { conversation: { ...chats[0], disabledTools: [] } },
      });
      if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
      if (url === '/api/conversation/chat-1/messages') return Response.json({
        success: true, data: { messages: [] },
      });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await user.click(screen.getByRole('button', { name: 'Chat tools' }));
    await user.click(await screen.findByRole('checkbox', { name: /calculator/ }));
    expect(await screen.findByText('Saving tools…')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello{Enter}');
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/conversation', expect.objectContaining({ method: 'POST' }));

    await act(async () => {
      finishSave(Response.json({
        success: true, data: { conversation: { ...chats[0], disabledTools: ['calculator'] } },
      }));
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled());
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
          data: { conversation: { id: 'chat-1', title: 'Spring in Kyoto', updatedAt: new Date().toISOString() } },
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

  it('uses the server updatedAt when sending across a local day boundary', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 22, 0, 5));
    const beforeMidnight = new Date(2026, 11, 21, 23, 55).toISOString();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation' && init?.method === 'POST') {
        return new Response(
          'event: conversation\ndata: {"conversationId":"chat-1","title":"Trip to Kyoto"}\n\n'
          + 'event: done\ndata: {"messageId":"reply-1","text":"Still yesterday.","toolsUsed":[]}\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      if (url === '/api/conversation') {
        return Response.json({
          success: true,
          data: {
            conversations: [
              { id: 'chat-1', title: 'Trip to Kyoto', updatedAt: beforeMidnight },
              { id: 'chat-2', title: 'Team time zones', updatedAt: beforeMidnight },
            ],
          },
        });
      }
      if (url === '/api/conversation/chat-1/messages') {
        return Response.json({ success: true, data: { messages: [] } });
      }
      if (url === '/api/conversation/chat-1') {
        return Response.json({
          success: true,
          data: { conversation: { id: 'chat-1', title: 'Trip to Kyoto', updatedAt: beforeMidnight } },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await screen.findByRole('link', { name: 'Trip to Kyoto' });
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'What time is it?{Enter}');

    await screen.findByText('Still yesterday.');
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Today' })).not.toBeInTheDocument();
      const yesterdaySection = screen.getByRole('heading', { name: 'Yesterday' }).closest('section');
      expect(within(yesterdaySection as HTMLElement).getByRole('link', { name: 'Trip to Kyoto' })).toBeInTheDocument();
    });
  });

  it('uses the server updatedAt when creating a chat across a local day boundary', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 22, 0, 5));
    const beforeMidnight = new Date(2026, 11, 21, 23, 55).toISOString();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/conversation' && init?.method === 'POST') {
        return new Response(
          'event: conversation\ndata: {"conversationId":"chat-new","title":"New chat"}\n\n'
          + 'event: done\ndata: {"messageId":"reply-1","text":"Started yesterday.","toolsUsed":[]}\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      if (url === '/api/conversation') {
        return Response.json({
          success: true,
          data: {
            conversations: [{ id: 'chat-1', title: 'Trip to Kyoto', updatedAt: beforeMidnight }],
          },
        });
      }
      if (url === '/api/conversation/chat-new') {
        return Response.json({
          success: true,
          data: { conversation: { id: 'chat-new', title: 'New chat', updatedAt: beforeMidnight } },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    const user = userEvent.setup();
    renderChat('/chats');
    await screen.findByRole('link', { name: 'Trip to Kyoto' });
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello{Enter}');

    await screen.findByText('Started yesterday.');
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Today' })).not.toBeInTheDocument();
      const yesterdaySection = screen.getByRole('heading', { name: 'Yesterday' }).closest('section');
      expect(within(yesterdaySection as HTMLElement).getByRole('link', { name: 'New chat' })).toBeInTheDocument();
    });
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

  it('shows exact and estimated token usage for loaded messages', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/conversation')
          return Response.json({ success: true, data: { conversations: chats } });
        if (url === '/api/conversation/chat-1/messages') {
          return Response.json({
            success: true,
            data: {
              messages: [
                { id: 'u1', role: 'user', content: 'Hi' },
                {
                  id: 'a1',
                  role: 'assistant',
                  content: 'Exact usage reply',
                  usage: { inputTokens: 10, outputTokens: 5 },
                },
                {
                  id: 'a2',
                  role: 'assistant',
                  content: 'Estimated usage reply',
                  usage: { inputTokens: 8, outputTokens: 4, isEstimated: true },
                },
              ],
            },
          });
        }
        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    renderChat('/chats/chat-1');
    expect(await screen.findByText('Exact usage reply')).toBeInTheDocument();
    expect(await screen.findByText(/10 in.*5 out/)).toBeInTheDocument();
   expect(await screen.findByText(/8 in.*4 out/)).toBeInTheDocument();
  });

  it('shows token usage received from the done SSE event', async () => {
    stubConversation(
      'event: conversation\ndata: {"conversationId":"chat-1","title":"Trip to Kyoto"}\n\n' +
        'event: done\ndata: {"messageId":"reply-3","text":"Streamed reply","toolsUsed":[],"usage":{"inputTokens":12,"outputTokens":6,"isEstimated":true}}\n\n',
    );
    const user = userEvent.setup();
    renderChat('/chats/chat-1');
    await screen.findByText('Kyoto is mild this weekend.');
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello{Enter}');

    expect(await screen.findByText('Streamed reply')).toBeInTheDocument();
    expect(await screen.findByText(/12 in.*6 out/)).toBeInTheDocument();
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

  describe('voice input', () => {
    afterEach(() => {
      removeSpeechRecognition();
      Reflect.deleteProperty(navigator, 'brave');
    });

    it('hides the mic button when SpeechRecognition is missing', async () => {
      removeSpeechRecognition();
      renderChat('/chats');
      await screen.findByRole('textbox', { name: 'Message' });
      expect(screen.queryByRole('button', { name: /voice input/i })).not.toBeInTheDocument();
    });

    it.each(['SpeechRecognition', 'webkitSpeechRecognition'] as const)(
      'hides the mic button in Brave when %s is present',
      async (apiName) => {
        installFakeSpeechRecognition(apiName);
        Object.defineProperty(navigator, 'brave', { configurable: true, value: {} });
        renderChat('/chats');
        await screen.findByRole('textbox', { name: 'Message' });
        expect(screen.queryByRole('button', { name: /voice input/i })).not.toBeInTheDocument();
      },
    );

    it('renders with webkitSpeechRecognition, appends dictation without auto-sending, and stops gracefully', async () => {
      installFakeSpeechRecognition('webkitSpeechRecognition');
      const user = userEvent.setup();
      renderChat('/chats');

      const input = await screen.findByRole('textbox', { name: 'Message' });
      await user.type(input, 'Hello');

      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const rec = FakeSpeechRecognition.latest();
      expect(input).toHaveAttribute('readonly');
      expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();

      await user.click(screen.getByRole('button', { name: 'Stop voice input' }));
      expect(screen.getByRole('status')).toHaveTextContent('Processing…');
      expect(rec.stop).toHaveBeenCalledOnce();
      expect(rec.abort).not.toHaveBeenCalled();

      act(() => {
        rec.emitResult([{ isFinal: true, transcript: 'from my mic' }], 0);
        rec.emitEnd();
      });

      expect(input).toHaveValue('Hello from my mic');
      expect(input).not.toHaveAttribute('readonly');
      expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
      expect(fetch).not.toHaveBeenCalledWith('/api/conversation', expect.objectContaining({ method: 'POST' }));
    });

    it('shows voice errors in the alert banner and keeps them after end', async () => {
      installFakeSpeechRecognition();
      const user = userEvent.setup();
      renderChat('/chats');

      await user.click(await screen.findByRole('button', { name: 'Start voice input' }));
      const rec = FakeSpeechRecognition.latest();

      act(() => {
        rec.emitError('network');
        rec.emitEnd();
      });

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Speech recognition lost its connection. Check your network and try again.',
      );
      expect(screen.getByRole('button', { name: 'Start voice input' })).toBeEnabled();
    });

    it('aborts active dictation on chat switch, on unmount, and on form submit', async () => {
      installFakeSpeechRecognition();
      const user = userEvent.setup();
      const { unmount } = renderChat('/chats/chat-1');
      await screen.findByText('Kyoto is mild this weekend.');

      // Abort on chat switch
      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const switchRec = FakeSpeechRecognition.latest();
      await user.click(screen.getByRole('link', { name: 'Team time zones' }));
      expect(switchRec.abort).toHaveBeenCalledOnce();

      // Abort on form submit (e.g. programmatic submit)
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/conversation' && init?.method === 'POST') {
          return new Response(
            'event: done\ndata: {"messageId":"reply-3","text":"Done","toolsUsed":[]}\n\n',
            { headers: { 'Content-Type': 'text/event-stream' } },
          );
        }
        return Response.json({ success: true, data: { messages: [] } });
      });
      vi.stubGlobal('fetch', fetchMock);
      const input = screen.getByRole('textbox', { name: 'Message' });
      await user.type(input, 'Draft');
      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const submitRec = FakeSpeechRecognition.latest();
      act(() => {
        input.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(submitRec.abort).toHaveBeenCalledOnce();
      expect(await screen.findByText('Done')).toBeInTheDocument();

      // Abort on unmount
      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const unmountRec = FakeSpeechRecognition.latest();
      unmount();
      expect(unmountRec.abort).toHaveBeenCalledOnce();
      expect(document.activeElement).toBe(document.body);
    });

    it('supports clicking mic, stopping with Enter, restoring focus with caret at end, and submitting with Enter', async () => {
      installFakeSpeechRecognition();
      const { sent } = stubConversation(
        'event: conversation\ndata: {"conversationId":"chat-1","title":"Trip to Kyoto"}\n\n'
        + 'event: done\ndata: {"messageId":"reply-4","text":"Got it.","toolsUsed":[]}\n\n',
      );
      const user = userEvent.setup();
      renderChat('/chats/chat-1');
      await screen.findByText('Kyoto is mild this weekend.');

      const input = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const rec = FakeSpeechRecognition.latest();
      expect(input).toHaveFocus();

      // First Enter stops gracefully without submitting.
      await user.keyboard('{Enter}');
      expect(screen.getByRole('status')).toHaveTextContent('Processing…');
      expect(rec.stop).toHaveBeenCalledOnce();
      expect(rec.abort).not.toHaveBeenCalled();
      expect(sent).toHaveLength(0);

      // Second Enter while processing does nothing.
      await user.keyboard('{Enter}');
      expect(rec.stop).toHaveBeenCalledOnce();
      expect(sent).toHaveLength(0);

      // Recognizer finishes and appends text -> focus is in textarea with caret at end.
      act(() => {
        rec.emitResult([{ isFinal: true, transcript: 'Hello by voice' }], 0);
        rec.emitEnd();
      });
      expect(input).toHaveValue('Hello by voice');
      expect(input).toHaveFocus();
      expect(input.selectionStart).toBe('Hello by voice'.length);
      expect(input.selectionEnd).toBe('Hello by voice'.length);

      // Next Enter submits the message.
      await user.keyboard('{Enter}');
      expect(await screen.findByText('Got it.')).toBeInTheDocument();
      expect(sent).toEqual([{ content: 'Hello by voice', conversationId: 'chat-1' }]);
    });

    it('does not pull focus back from the sidebar when a chat switch aborts dictation', async () => {
      installFakeSpeechRecognition();
      const user = userEvent.setup();
      renderChat('/chats/chat-1');
      await screen.findByText('Kyoto is mild this weekend.');

      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const rec = FakeSpeechRecognition.latest();

      const otherChatLink = screen.getByRole('link', { name: 'Team time zones' });
      await user.click(otherChatLink);

      expect(rec.abort).toHaveBeenCalledOnce();
      expect(otherChatLink).toHaveFocus();
      expect(screen.getByRole('textbox', { name: 'Message' })).not.toHaveFocus();
    });

    it('discards pending interim on send and chat switch', async () => {
      installFakeSpeechRecognition();
      const sent: unknown[] = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/conversation' && init?.method === 'POST') {
          sent.push(JSON.parse(String(init.body)));
          return new Response(
            'event: conversation\ndata: {"conversationId":"chat-1","title":"Trip to Kyoto"}\n\n'
            + 'event: done\ndata: {"messageId":"reply-5","text":"Okay","toolsUsed":[]}\n\n',
            { headers: { 'Content-Type': 'text/event-stream' } },
          );
        }
        if (url === '/api/conversation') return Response.json({ success: true, data: { conversations: chats } });
        if (url === '/api/conversation/chat-1') {
          return Response.json({ success: true, data: { conversation: chats[0] } });
        }
        if (url === '/api/conversation/chat-1/messages') {
          return Response.json({
            success: true,
            data: { messages: [{ id: 'message-1', role: 'assistant', content: 'Kyoto is mild this weekend.' }] },
          });
        }
        return Response.json({ success: true, data: { messages: [] } });
      }));
      const user = userEvent.setup();
      renderChat('/chats/chat-1');
      await screen.findByText('Kyoto is mild this weekend.');

      const input = screen.getByRole('textbox', { name: 'Message' });
      await user.type(input, 'Keep');
      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const rec1 = FakeSpeechRecognition.latest();
      act(() => {
        rec1.emitResult([{ isFinal: false, transcript: 'discard on send' }], 0);
        input.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(rec1.abort).toHaveBeenCalledOnce();
      expect(await screen.findByText('Okay')).toBeInTheDocument();
      expect(sent).toEqual([{ content: 'Keep', conversationId: 'chat-1' }]);
      expect(input).toHaveValue('');

      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const rec2 = FakeSpeechRecognition.latest();
      act(() => {
        rec2.emitResult([{ isFinal: false, transcript: 'discard on switch' }], 0);
      });
      await user.click(screen.getByRole('link', { name: 'Team time zones' }));
      expect(rec2.abort).toHaveBeenCalledOnce();
      expect(input).toHaveValue('');
    });

    it('aborts active dictation when clicking New chat while already on /chats without losing the draft', async () => {
      installFakeSpeechRecognition();
      const user = userEvent.setup();
      renderChat('/chats');

      const input = await screen.findByRole('textbox', { name: 'Message' });
      await user.type(input, 'Keep draft');
      await user.click(screen.getByRole('button', { name: 'Start voice input' }));
      const rec = FakeSpeechRecognition.latest();
      act(() => {
        rec.emitResult([{ isFinal: false, transcript: 'discard on new chat' }], 0);
      });

      const newChatButton = screen.getByRole('button', { name: 'New chat' });
      await user.click(newChatButton);

      expect(rec.abort).toHaveBeenCalledOnce();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Start voice input' })).toBeInTheDocument();
      expect(input).toHaveValue('Keep draft');
      expect(input).not.toHaveAttribute('readonly');
      expect(newChatButton).toHaveFocus();
    });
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

describe('chat loading placeholders', () => {
  const chats = [
    { id: 'chat-1', title: 'First', updatedAt: new Date().toISOString() },
    { id: 'chat-2', title: 'Second', updatedAt: new Date().toISOString() },
  ];
  const chatList = () => Response.json({ success: true, data: { conversations: chats } });
  const messageList = (content: string) => Response.json({
    success: true, data: { messages: [{ id: content, role: 'assistant', content }] },
  });
  const never = () => new Promise<Response>(() => {});

  function renderPage(path: string, respond: (url: string) => Response | Promise<Response>) {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url)));
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    render(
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

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('shows placeholders and one status while an existing chat loads', () => {
    renderPage('/chats/chat-1', never);

    expect(screen.getByTestId('message-placeholders')).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.queryByText('What would you like to explore?')).not.toBeInTheDocument();
  });

  it('shows the welcome screen at once for a new chat', () => {
    renderPage('/chats', never);

    expect(screen.getByText('What would you like to explore?')).toBeInTheDocument();
    expect(screen.queryByTestId('message-placeholders')).not.toBeInTheDocument();
  });

  it('replaces placeholders with the loaded messages', async () => {
    renderPage('/chats/chat-1', (url) => (url === '/api/conversation' ? chatList() : messageList('Hello there')));

    expect(await screen.findByText('Hello there')).toBeInTheDocument();
    expect(screen.queryByTestId('message-placeholders')).not.toBeInTheDocument();
  });

  it('removes placeholders and shows the error when loading fails', async () => {
    renderPage('/chats/chat-1', (url) => {
      if (url === '/api/conversation') return chatList();
      throw new Error('offline');
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load messages.');
    expect(screen.queryByTestId('message-placeholders')).not.toBeInTheDocument();
  });

  it('keeps the second chat when the first chat responds late', async () => {
    let finishFirst: (response: Response) => void = () => {};
    let finishSecond: (response: Response) => void = () => {};
    renderPage('/chats/chat-1', (url) => {
      if (url === '/api/conversation') return chatList();
      if (url.includes('chat-1')) return new Promise<Response>((resolve) => { finishFirst = resolve; });
      return new Promise<Response>((resolve) => { finishSecond = resolve; });
    });
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Second' }));
    await act(async () => finishSecond(messageList('From the second chat')));
    await act(async () => finishFirst(messageList('From the first chat')));

    expect(screen.getByText('From the second chat')).toBeInTheDocument();
    expect(screen.queryByText('From the first chat')).not.toBeInTheDocument();
    expect(screen.queryByTestId('message-placeholders')).not.toBeInTheDocument();
  });

  it('removes the sidebar placeholders and shows the error when the chat list fails', async () => {
    renderPage('/chats', () => {
      throw new Error('offline');
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load chats.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText('No chats yet')).not.toBeInTheDocument();
  });
});