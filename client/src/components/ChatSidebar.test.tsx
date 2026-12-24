import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ChatSidebar } from './ChatSidebar.tsx';

describe('ChatSidebar search', () => {
  const chats = [
    { id: 'chat-1', title: 'Trip to Kyoto', updatedAt: new Date(2026, 11, 21, 10, 0).toISOString() },
    { id: 'chat-2', title: 'Team time zones', updatedAt: new Date(2026, 11, 21, 9, 0).toISOString() },
  ];

  function renderSidebar() {
    return render(
      <MemoryRouter>
        <ChatSidebar
          chats={chats}
          open={false}
          collapsed={false}
          onNewChat={vi.fn()}
          onRenameChat={vi.fn().mockResolvedValue(undefined)}
          onSignOut={vi.fn()}
          onClose={vi.fn()}
          onCollapse={vi.fn()}
        />
      </MemoryRouter>,
    );
  }

  it('filters chat titles case-insensitively', async () => {
    const user = userEvent.setup();
    renderSidebar();

    await user.type(screen.getByRole('searchbox', { name: 'Search chats' }), 'KYOTO');

    expect(screen.getByRole('link', { name: 'Trip to Kyoto' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Team time zones' })).not.toBeInTheDocument();
  });

  it('restores all chats when the search is cleared', async () => {
    const user = userEvent.setup();
    renderSidebar();
    const search = screen.getByRole('searchbox', { name: 'Search chats' });

    await user.type(search, 'kyoto');
    expect(screen.queryByRole('link', { name: 'Team time zones' })).not.toBeInTheDocument();

    await user.clear(search);

    expect(screen.getByRole('link', { name: 'Trip to Kyoto' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Team time zones' })).toBeInTheDocument();
  });

  it('shows a no-results message when no chat title matches', async () => {
    const user = userEvent.setup();
    renderSidebar();

    await user.type(screen.getByRole('searchbox', { name: 'Search chats' }), 'recipes');

    expect(screen.getByText('No matching chats')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Trip to Kyoto' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Team time zones' })).not.toBeInTheDocument();
  });
});

describe('ChatSidebar date groups', () => {
  it('groups chats under date headings and keeps the active chat reachable by keyboard', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 21, 12, 0));
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <ChatSidebar
            chats={[
              { id: 'today', title: 'Today chat', updatedAt: new Date(2026, 11, 21, 9, 0).toISOString() },
              {
                id: 'yesterday',
                title: 'Yesterday chat',
                updatedAt: new Date(2026, 11, 20, 9, 0).toISOString(),
              },
              { id: 'older', title: 'Older chat', updatedAt: new Date(2025, 10, 15, 9, 0).toISOString() },
              { id: 'legacy', title: 'Legacy chat' },
            ]}
            chatId="today"
            open={false}
            collapsed={false}
            onNewChat={vi.fn()}
            onRenameChat={vi.fn().mockResolvedValue(undefined)}
            onSignOut={vi.fn()}
            onClose={vi.fn()}
            onCollapse={vi.fn()}
          />
        </MemoryRouter>,
      );

      expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'November 2025' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Unknown date' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Previous 7 days' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Legacy chat' })).toBeInTheDocument();
      const activeChat = screen.getByRole('link', { name: 'Today chat' });
      expect(activeChat).toHaveAttribute('aria-current', 'page');
      for (let index = 0; index < 10 && document.activeElement !== activeChat; index += 1) {
        await user.tab();
      }
      expect(activeChat).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ChatSidebar loading states', () => {
  function renderWithStatus(
    status: 'loading' | 'loaded' | 'failed',
    chats: { id: string; title: string }[] = [],
  ) {
    return render(
      <MemoryRouter>
        <ChatSidebar
          chats={chats}
          status={status}
          open={false}
          collapsed={false}
          onNewChat={vi.fn()}
          onRenameChat={vi.fn().mockResolvedValue(undefined)}
          onSignOut={vi.fn()}
          onClose={vi.fn()}
          onCollapse={vi.fn()}
        />
      </MemoryRouter>,
    );
  }

  it('shows a loading status instead of the empty message while loading', () => {
    renderWithStatus('loading');

    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.queryByText('No chats yet')).not.toBeInTheDocument();
  });

  it('shows the chats once loaded', () => {
    renderWithStatus('loaded', [{ id: 'chat-1', title: 'Trip to Kyoto' }]);

    expect(screen.getByRole('link', { name: 'Trip to Kyoto' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says there are no chats only when the loaded list is empty', () => {
    renderWithStatus('loaded');

    expect(screen.getByText('No chats yet')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('removes the placeholders without claiming the list is empty when loading fails', () => {
    renderWithStatus('failed');

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText('No chats yet')).not.toBeInTheDocument();
  });
});