import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ChatSidebar } from './ChatSidebar.tsx';

describe('ChatSidebar search', () => {
  const chats = [
    { id: 'chat-1', title: 'Trip to Kyoto' },
    { id: 'chat-2', title: 'Team time zones' },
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
