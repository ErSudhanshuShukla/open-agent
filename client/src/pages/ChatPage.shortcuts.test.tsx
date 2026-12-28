import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../theme/ThemeProvider.tsx';
import { ChatPage } from './ChatPage.tsx';

// Fake logged-in user
vi.mock('../auth/AuthContext.tsx', () => ({
  useAuth: () => ({ user: { name: 'Student' }, logout: vi.fn() }),
}));

// Shows the current URL so tests can read it
function Path() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

function renderChat() {
  render(
    <MemoryRouter initialEntries={['/chats/chat-1']}>
      <ThemeProvider>
        <Routes>
          <Route path="/chats" element={<ChatPage />} />
          <Route path="/chats/:chatId" element={<ChatPage />} />
        </Routes>
        <Path />
      </ThemeProvider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const messageBox = () => screen.getByRole('textbox', { name: 'Message' });
const path = () => screen.getByTestId('path').textContent;

describe('keyboard shortcuts', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));

    // Fake server: no real network calls
    const chat = { id: 'chat-1', title: 'Old chat', updatedAt: new Date().toISOString(), disabledTools: [] };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let data: object = { conversations: [chat] };
      if (url.endsWith('/messages')) data = { messages: [] };
      else if (url.endsWith('/chat-1')) data = { conversation: chat };
      return Response.json({ success: true, data });
    }));
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  // Ctrl/Cmd+Shift+O opens a new chat and focuses the message box
  it.each(['{Control>}{Shift>}O{/Shift}{/Control}', '{Meta>}{Shift>}O{/Shift}{/Meta}'])(
    'starts a new chat with %s', async (keys) => {
      const user = renderChat();
      await user.keyboard(keys);
      expect(path()).toBe('/chats');
      expect(messageBox()).toHaveFocus();
    });

  // Shift+Esc focuses the message box, even from the search input
  it('focuses the message box with Shift+Esc, even from another input', async () => {
    const user = renderChat();
    await user.click(screen.getByRole('searchbox'));
    await user.keyboard('{Shift>}{Escape}{/Shift}');
    expect(messageBox()).toHaveFocus();
  });

  // Ctrl+/ opens the dialog; Tab stays inside; Esc closes and restores focus
  it('opens with Ctrl+/, traps focus, closes on Esc and restores focus', async () => {
    const user = renderChat();
    await user.click(messageBox());
    await user.keyboard('{Control>}/{/Control}');
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(messageBox()).toHaveFocus();
  });

  // The header button opens the dialog and gets focus back on close
  it('opens from the header button and returns focus to it', async () => {
    const user = renderChat();
    const opener = screen.getByRole('button', { name: 'Keyboard shortcuts' });
    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });

  // Ctrl shortcuts do nothing while typing in another input
  it('ignores shortcuts while typing in another input', async () => {
    const user = renderChat();
    await user.click(screen.getByRole('searchbox'));
    await user.keyboard('{Control>}/{Shift>}O{/Shift}{/Control}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(path()).toBe('/chats/chat-1');
  });

  // The dialog shows Cmd on macOS and Ctrl elsewhere
  it.each([['MacIntel', 'Cmd'], ['Win32', 'Ctrl']])('shows the right key on %s', async (platform, key) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
    const user = renderChat();
    await user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(screen.getAllByText(key)).toHaveLength(2);
    vi.restoreAllMocks();
  });

  // Held-down keys and IME typing do not trigger shortcuts
  it('ignores repeated and IME keydown events', () => {
    renderChat();
    fireEvent.keyDown(window, { key: '/', ctrlKey: true, repeat: true });
    fireEvent.keyDown(window, { key: '/', ctrlKey: true, isComposing: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  // Inside a nested editor only Shift+Esc works
  it('ignores ordinary shortcuts inside a nested contenteditable, but not Shift+Esc', () => {
    renderChat();
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    const child = document.createElement('span');
    editor.append(child);
    document.body.append(editor);

    // fireEvent returns true when nothing called preventDefault
    expect(fireEvent.keyDown(child, { key: '/', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(child, { key: 'O', ctrlKey: true, shiftKey: true })).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(path()).toBe('/chats/chat-1');

    fireEvent.keyDown(child, { key: 'Escape', shiftKey: true });
    expect(messageBox()).toHaveFocus();
    editor.remove();
  });

  // Ctrl+Shift+O must not lose the unsent draft of the chat you leave
  it('keeps the draft of a chat when Ctrl+Shift+O switches away', async () => {
    const user = renderChat();
    await user.type(messageBox(), 'unsent draft');
    await user.keyboard('{Control>}{Shift>}O{/Shift}{/Control}');
    expect(messageBox()).toHaveValue('');

    await user.click(await screen.findByRole('link', { name: 'Old chat' }));
    expect(messageBox()).toHaveValue('unsent draft');
  });
  
});