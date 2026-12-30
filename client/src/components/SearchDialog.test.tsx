
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { searchMessages, type MessageSearchResult } from '../api/chats.ts';
import { SearchDialog } from './SearchDialog.tsx';

vi.mock('../api/chats.ts', () => ({
  searchMessages: vi.fn(),
}));

const results: MessageSearchResult[] = [
  {
    chatId: 'chat-1',
    chatTitle: 'React Discussion',
    messageId: 'message-1',
    snippet: 'React hooks and component lifecycle.',
  },
];

describe('SearchDialog', () => {
  const onClose = vi.fn();
  const onSelect = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not render when closed', () => {
    render(<SearchDialog open={false} onClose={onClose} onSelect={onSelect} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('focuses the search input when opened', () => {
    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('keeps focus inside the dialog when Tab is pressed on the last element', () => {
    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    const searchInput = screen.getByRole('searchbox');
    const closeButton = screen.getByRole('button', { name: 'Esc' });

    closeButton.focus();
    fireEvent.keyDown(closeButton, { key: 'Tab' });

    expect(searchInput).toHaveFocus();
  });

  it('keeps focus inside the dialog when Shift+Tab is pressed on the first element', () => {
    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    const searchInput = screen.getByRole('searchbox');
    const closeButton = screen.getByRole('button', { name: 'Esc' });

    searchInput.focus();
    fireEvent.keyDown(searchInput, { key: 'Tab', shiftKey: true });

    expect(closeButton).toHaveFocus();
  });

  it('shows the minimum query length instruction', () => {
    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    expect(screen.getByText('Enter at least 2 characters to search messages.'))
      .toBeInTheDocument();
    expect(searchMessages).not.toHaveBeenCalled();
  });



  it('debounces the search request', async () => {
    vi.useFakeTimers();
    vi.mocked(searchMessages).mockResolvedValue(results);

    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'react' },
    });

    expect(searchMessages).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(299);
    });

    expect(searchMessages).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(searchMessages).toHaveBeenCalledWith('react');
    expect(screen.getByText('React Discussion')).toBeInTheDocument();
    expect(screen.getByText(results[0].snippet)).toBeInTheDocument();
  });



  it('displays an empty state when no results match', async () => {
    vi.mocked(searchMessages).mockResolvedValue([]);

    const user = userEvent.setup();
    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    await user.type(screen.getByRole('searchbox'), 'unknown');

    expect(await screen.findByText('No matching messages found.'))
      .toBeInTheDocument();
  });

  it('displays an error when search fails', async () => {
    vi.mocked(searchMessages).mockRejectedValue(new Error('Request failed'));

    const user = userEvent.setup();
    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    await user.type(screen.getByRole('searchbox'), 'react');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to search messages.',
    );
  });

  it('calls onSelect when a result is clicked', async () => {
    vi.mocked(searchMessages).mockResolvedValue(results);

    const user = userEvent.setup();
    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    await user.type(screen.getByRole('searchbox'), 'react');
    await user.click(await screen.findByText('React Discussion'));

    expect(onSelect).toHaveBeenCalledWith(results[0]);
  });

  it('closes when Escape is pressed', () => {
    render(<SearchDialog open onClose={onClose} onSelect={onSelect} />);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('restores focus to the previously focused element when closed', () => {
    const { rerender } = render(
      <>
        <button type="button">Open search</button>
        <SearchDialog open={false} onClose={onClose} onSelect={onSelect} />
      </>,
    );

    const trigger = screen.getByRole('button', { name: 'Open search' });
    trigger.focus();

    rerender(
      <>
        <button type="button">Open search</button>
        <SearchDialog open onClose={onClose} onSelect={onSelect} />
      </>,
    );

    expect(screen.getByRole('searchbox')).toHaveFocus();

    rerender(
      <>
        <button type="button">Open search</button>
        <SearchDialog open={false} onClose={onClose} onSelect={onSelect} />
      </>,
    );

    expect(trigger).toHaveFocus();
  });

});
