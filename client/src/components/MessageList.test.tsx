import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageList } from './MessageList.tsx';
import type { Message } from '../api/chats.ts';

const assistantMessage = (content: string): Message => ({
  id: '507f1f77bcf86cd799439011',
  role: 'assistant',
  content,
});

const userMessage = (content: string): Message => ({
  id: '507f1f77bcf86cd799439012',
  role: 'user',
  content,
});

function renderMessages(
  messages: Message[],
  onBranch = vi.fn(),
  busy = false,
  onRegenerate = vi.fn(),
) {
  return render(
    <MessageList
      messages={messages}
      busy={busy}
      activeTools={[]}
      onSuggestion={vi.fn()}
      onBranch={onBranch}
      onRegenerate={onRegenerate}
    />,
  );
}

describe('MessageList Markdown rendering', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('copies the complete raw assistant message', async () => {
    const content = 'Here is **some code**:\n\n```js\nconst x = 10;\n```';

    renderMessages([assistantMessage(content)]);

    fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));

    expect(
      await screen.findByRole('button', {
        name: 'Copied',
      }),
    ).toBeInTheDocument();

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(content);
  });

  it('resets the copied confirmation after two seconds', async () => {
    vi.useFakeTimers();

    try {
      renderMessages([assistantMessage('Hello world')]);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));
      });

      expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1999);
      });

      expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1);
      });

      expect(screen.getByRole('button', { name: 'Copy message' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows an error when clipboard access fails', async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('Clipboard access denied'));

    renderMessages([assistantMessage('Hello world')]);

    fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not copy. Please try again.');

    expect(screen.getByRole('button', { name: 'Copy message' })).toBeInTheDocument();
  });

  it('does not show a copy button for a streaming assistant message', () => {
    renderMessages(
      [
        {
          id: 'assistant-pending',
          role: 'assistant',
          content: 'This answer is still streaming...',
        },
      ],
      vi.fn(),
      true,
    );

    expect(screen.queryByRole('button', { name: 'Copy message' })).not.toBeInTheDocument();
  });

  it('does not show a copy button for user messages', () => {
    renderMessages([userMessage('What is React?')]);

    expect(screen.queryByRole('button', { name: 'Copy message' })).not.toBeInTheDocument();
  });

  it('renders assistant Markdown headings and bold text', () => {
    renderMessages([assistantMessage('# Hello\n\nThis is **important**.')]);

    expect(screen.getByRole('heading', { name: 'Hello' })).toBeInTheDocument();

    expect(screen.getByText('important').tagName).toBe('STRONG');
  });

  it('keeps user messages as plain text', () => {
    renderMessages([userMessage('# Hello **world**')]);

    expect(screen.getByText('# Hello **world**')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Hello world' }),
    ).not.toBeInTheDocument();
  });

  it('renders fenced code with syntax highlighting', () => {
    renderMessages([assistantMessage('```js\nconst answer = 42;\n```')]);

    const code = document.querySelector('pre code');

    expect(code).toBeInTheDocument();
    expect(code?.textContent).toContain('const answer = 42;');
    expect(code?.querySelector('.hljs-keyword')).toBeInTheDocument();
  });

  it('copies only the code from an individual code block', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderMessages([
      assistantMessage('Example:\n\n```js\nconst answer = 42;\n```'),
    ]);

    await user.click(screen.getByRole('button', { name: 'Copy code' }));

    expect(writeText).toHaveBeenCalledWith('const answer = 42;\n');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('allows copying code with the keyboard', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderMessages([
      assistantMessage('```js\nconst answer = 42;\n```'),
    ]);

    const copyButton = screen.getByRole('button', { name: 'Copy code' });

    copyButton.focus();
    await user.keyboard('{Enter}');

    expect(writeText).toHaveBeenCalledWith('const answer = 42;\n');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });
  it('provides a separate copy button for each code block', async () => {
    const user = userEvent.setup();

    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderMessages([
      assistantMessage(
        '```js\nconst first = 1;\n```\n\n```js\nconst second = 2;\n```',
      ),
    ]);

    const copyButtons = screen.getAllByRole('button', {
      name: 'Copy code',
    });

    expect(copyButtons).toHaveLength(2);

    await user.click(copyButtons[1]);

    expect(writeText).toHaveBeenCalledWith('const second = 2;\n');
  });

  it('does not render remote Markdown images', () => {
    const { container } = renderMessages([
      assistantMessage('Here is an image: ![Remote image](https://example.com/tracking-image.png)'),
    ]);

    expect(container.querySelector('img')).not.toBeInTheDocument();
  });

  it('does not render untrusted raw HTML', () => {
    renderMessages([assistantMessage('<img src=x onerror=alert(1)>')]);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Copy code' }),
    ).not.toBeInTheDocument();
  });
});

describe('MessageList branching', () => {
  it('branches from a user message', async () => {
    const user = userEvent.setup();
    const onBranch = vi.fn();

    renderMessages([userMessage('Hello')], onBranch);

    await user.click(
      screen.getByRole('button', { name: 'Branch from this message' }),
    );

    expect(onBranch).toHaveBeenCalledWith('507f1f77bcf86cd799439012');
  });

  it('branches from an assistant message', async () => {
    const user = userEvent.setup();
    const onBranch = vi.fn();

    renderMessages([assistantMessage('Hello')], onBranch);

    await user.click(
      screen.getByRole('button', { name: 'Branch from this message' }),
    );

    expect(onBranch).toHaveBeenCalledWith('507f1f77bcf86cd799439011');
  });

  it('hides branch buttons while a response is generating', () => {
    renderMessages(
      [
        userMessage('Hello'),
        assistantMessage('Response'),
      ],
      vi.fn(),
      true,
    );

    expect(
      screen.queryByRole('button', { name: 'Branch from this message' }),
    ).not.toBeInTheDocument();
  });
});

describe('MessageList regeneration', () => {
  it('shows regenerate for the latest assistant response', () => {
    renderMessages([
      userMessage('Hello'),
      assistantMessage('Response'),
    ]);

    expect(
      screen.getByRole('button', { name: 'Regenerate answer' }),
    ).toBeInTheDocument();
  });

  it('calls onRegenerate with the latest assistant message ID', async () => {
    const user = userEvent.setup();
    const onRegenerate = vi.fn();

    renderMessages(
      [
        userMessage('Hello'),
        assistantMessage('Response'),
      ],
      vi.fn(),
      false,
      onRegenerate,
    );

    await user.click(
      screen.getByRole('button', { name: 'Regenerate answer' }),
    );

    expect(onRegenerate).toHaveBeenCalledWith('507f1f77bcf86cd799439011');
  });

  it('does not show regenerate while a response is generating', () => {
    renderMessages(
      [
        userMessage('Hello'),
        assistantMessage('Response'),
      ],
      vi.fn(),
      true,
    );

    expect(
      screen.queryByRole('button', { name: 'Regenerate answer' }),
    ).not.toBeInTheDocument();
  });
});
