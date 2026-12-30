import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FormEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ChatAttachment } from '../api/chats.ts';
import { MessageInput } from './MessageInput.tsx';

describe('MessageInput', () => {
  function renderInput() {
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    render(<MessageInput value="Hello" busy={false} onChange={() => undefined}
      onAttachmentChange={() => undefined} onSubmit={onSubmit} />);
    return { input: screen.getByRole('textbox', { name: 'Message' }), onSubmit };
  }

  it('shows the formatted counter from 3,500 trimmed characters', () => {
    const props = { busy: false, onChange: vi.fn(), onSubmit: vi.fn() };
    const { rerender } = render(<MessageInput {...props} value={`  ${'a'.repeat(3499)}  `} />);
    const input = screen.getByRole('textbox');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText(/\/ 4,000/)).not.toBeInTheDocument();

    rerender(<MessageInput {...props} value={'a'.repeat(3500)} />);
    expect(input).toHaveAccessibleDescription('3,500 / 4,000');
    rerender(<MessageInput {...props} value={`  ${'a'.repeat(3620)}  `} />);
    expect(input).toHaveAccessibleDescription('3,620 / 4,000');
  });

  it('keeps an oversized paste, blocks sending and recovers at the limit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    function Composer() {
      const [value, setValue] = useState('');
      return <MessageInput value={value} busy={false} onChange={setValue} onSubmit={onSubmit} />;
    }

    const { container } = render(<Composer />);
    const input = screen.getByRole('textbox');
    const send = screen.getByRole('button', { name: 'Send message' });
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).toBeEmptyDOMElement();
    const pasted = 'a'.repeat(3999) + '😀bc';
    await user.click(input);
    await user.paste(pasted);
    expect(input).toHaveValue(pasted);
    expect(input).toHaveAccessibleDescription('4,002 / 4,000 · Remove 2 characters.');
    expect(screen.getByText(/Remove 2 characters/)).toHaveClass('text-danger');
    expect(live).toHaveTextContent('Message exceeds the character limit.');
    expect(send).toBeDisabled();
    await user.click(send);
    await user.click(input);
    await user.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();

    await user.keyboard('{Backspace}');
    expect(input).toHaveAccessibleDescription('4,001 / 4,000 · Remove 1 character.');
    expect(live).toHaveTextContent('Message exceeds the character limit.');
    await user.keyboard('{Backspace}');
    expect(input).toHaveAccessibleDescription('4,000 / 4,000');
    expect(live).toHaveTextContent('Message is back within the character limit.');
    expect(send).toBeEnabled();
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: 'a'.repeat(3999) } });
    expect(input).toHaveAccessibleDescription('3,999 / 4,000');
    await user.click(send);
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('does not submit Enter while text composition is active', () => {
    const { input, onSubmit } = renderInput();
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does not submit an IME boundary key reported as 229', () => {
    const { input, onSubmit } = renderInput();
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: false });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits on Enter after composition ends', () => {
    const { input, onSubmit } = renderInput();
    fireEvent.keyDown(input, { key: 'Enter', isComposing: false });
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('does not submit on Shift+Enter', () => {
    const { input, onSubmit } = renderInput();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('hides the mic button when voice input is unsupported', () => {
    render(
      <MessageInput
        value="Hello"
        busy={false}
        voice={{ supported: false, status: 'idle', start: vi.fn(), stop: vi.fn() }}
        onChange={() => undefined}
        onSubmit={(event) => event.preventDefault()}
      />,
    );
    expect(screen.queryByRole('button', { name: /voice input/i })).not.toBeInTheDocument();
  });

  it('starts and stops voice input with accessible labels and disables Send while listening', () => {
    const start = vi.fn();
    const stop = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const { rerender } = render(
      <MessageInput
        value="Hello"
        busy={false}
        voice={{ supported: true, status: 'idle', start, stop }}
        onChange={() => undefined}
        onSubmit={onSubmit}
      />,
    );

    const startButton = screen.getByRole('button', { name: 'Start voice input' });
    expect(startButton).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByTestId('listening-bars')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Message' })).not.toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();

    fireEvent.click(startButton);
    expect(start).toHaveBeenCalledOnce();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();

    rerender(
      <MessageInput
        value="Hello"
        busy={false}
        voice={{ supported: true, status: 'listening', start, stop }}
        onChange={() => undefined}
        onSubmit={onSubmit}
      />,
    );

    const stopButton = screen.getByRole('button', { name: 'Stop voice input' });
    expect(stopButton).toHaveAttribute('aria-pressed', 'true');
    const bars = screen.getByTestId('listening-bars');
    expect(bars).toHaveAttribute('aria-hidden', 'true');
    const barElements = Array.from(bars.children);
    expect(barElements).toHaveLength(5);
    for (const bar of barElements) {
      expect(bar).toHaveClass('listening-bar', 'motion-reduce:animate-none');
    }
    const delays = barElements.map((bar) => (bar as HTMLElement).style.animationDelay);
    expect(new Set(delays).size).toBe(5);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Listening…');
    expect(status).toHaveAttribute('aria-live', 'polite');
    const textarea = screen.getByRole('textbox', { name: 'Message' });
    expect(textarea).toHaveAttribute('readonly');
    expect(textarea).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();

    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(stop).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();

    stop.mockClear();
    fireEvent.click(stopButton);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('shows processing state with readOnly textarea and disabled controls', () => {
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const stop = vi.fn();
    render(
      <MessageInput
        value="Hello"
        busy={false}
        voice={{ supported: true, status: 'processing', start: vi.fn(), stop }}
        onChange={() => undefined}
        onSubmit={onSubmit}
      />,
    );

    const micButton = screen.getByRole('button', { name: 'Processing voice input' });
    expect(micButton).toBeDisabled();
    expect(micButton).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('listening-bars')).not.toBeInTheDocument();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Processing…');
    expect(status).toHaveAttribute('aria-live', 'polite');
    const textarea = screen.getByRole('textbox', { name: 'Message' });
    expect(textarea).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();

    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(stop).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('restores focus to textarea with caret at end when returning to idle from body or mic button', () => {
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const { rerender } = render(
      <MessageInput
        value="Hello"
        busy={false}
        voice={{ supported: true, status: 'processing', start: vi.fn(), stop: vi.fn() }}
        onChange={() => undefined}
        onSubmit={onSubmit}
      />,
    );

    // Simulate focus lost when the mic button was disabled during processing.
    document.body.focus();
    expect(document.activeElement).toBe(document.body);

    rerender(
      <MessageInput
        value="Hello world"
        busy={false}
        voice={{ supported: true, status: 'idle', start: vi.fn(), stop: vi.fn() }}
        onChange={() => undefined}
        onSubmit={onSubmit}
      />,
    );

    const textarea = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
    expect(textarea).toHaveFocus();
    expect(textarea.selectionStart).toBe('Hello world'.length);
    expect(textarea.selectionEnd).toBe('Hello world'.length);

    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('does not steal focus from another control or when aborted by caller', () => {
    const external = document.createElement('button');
    external.textContent = 'Sidebar item';
    document.body.appendChild(external);
    try {
      const { rerender } = render(
        <MessageInput
          value="Hello"
          busy={false}
          voice={{
            supported: true,
            status: 'listening',
            start: vi.fn(),
            stop: vi.fn(),
            abortedByCallerRef: { current: false },
          }}
          onChange={() => undefined}
          onSubmit={(event) => event.preventDefault()}
        />,
      );

      external.focus();
      rerender(
        <MessageInput
          value="Hello world"
          busy={false}
          voice={{
            supported: true,
            status: 'idle',
            start: vi.fn(),
            stop: vi.fn(),
            abortedByCallerRef: { current: false },
          }}
          onChange={() => undefined}
          onSubmit={(event) => event.preventDefault()}
        />,
      );
      expect(external).toHaveFocus();

      // Caller-initiated abort (e.g. chat switch) must not refocus even from body.
      document.body.focus();
      rerender(
        <MessageInput
          value="Hello"
          busy={false}
          voice={{
            supported: true,
            status: 'listening',
            start: vi.fn(),
            stop: vi.fn(),
            abortedByCallerRef: { current: false },
          }}
          onChange={() => undefined}
          onSubmit={(event) => event.preventDefault()}
        />,
      );
      rerender(
        <MessageInput
          value="Hello"
          busy={false}
          voice={{
            supported: true,
            status: 'idle',
            start: vi.fn(),
            stop: vi.fn(),
            abortedByCallerRef: { current: true },
          }}
          onChange={() => undefined}
          onSubmit={(event) => event.preventDefault()}
        />,
      );
      expect(screen.getByRole('textbox', { name: 'Message' })).not.toHaveFocus();
    } finally {
      external.remove();
    }
  });

  it('replaces Send with Stop generating while streaming, does not submit, and returns focus to textarea', () => {
    const onStop = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const { rerender } = render(
      <MessageInput
        value="Draft"
        busy={true}
        streaming={true}
        onChange={() => undefined}
        onSubmit={onSubmit}
        onStop={onStop}
      />,
    );

    const stopButton = screen.getByRole('button', { name: 'Stop generating' });
    expect(stopButton).toHaveAttribute('type', 'button');
    expect(screen.queryByRole('button', { name: 'Send message' })).not.toBeInTheDocument();

    fireEvent.click(stopButton);
    expect(onStop).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();

    rerender(
      <MessageInput
        value="Draft"
        busy={false}
        streaming={false}
        onChange={() => undefined}
        onSubmit={onSubmit}
        onStop={onStop}
      />,
    );

    const sendButton = screen.getByRole('button', { name: 'Send message' });
    expect(sendButton).toHaveAttribute('type', 'submit');
    expect(sendButton).not.toBe(stopButton);
    expect(screen.queryByRole('button', { name: 'Stop generating' })).not.toBeInTheDocument();
  });

  it('stops cleanly with an attachment present without submitting, resending, or getting stuck', () => {
    const onStop = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const onAttachmentChange = vi.fn();
    const attachment: ChatAttachment = { name: 'notes.txt', text: 'Attached notes' };

    const { rerender } = render(
      <MessageInput
        value="Summarize"
        busy={true}
        streaming={true}
        attachment={attachment}
        onChange={() => undefined}
        onAttachmentChange={onAttachmentChange}
        onSubmit={onSubmit}
        onStop={onStop}
      />,
    );

    const stopButton = screen.getByRole('button', { name: 'Stop generating' });
    expect(stopButton).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: 'Attach file' })).toBeDisabled();

    fireEvent.click(stopButton);
    expect(onStop).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onAttachmentChange).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();

    rerender(
      <MessageInput
        value="Summarize"
        busy={false}
        streaming={false}
        attachment={attachment}
        onChange={() => undefined}
        onAttachmentChange={onAttachmentChange}
        onSubmit={onSubmit}
        onStop={onStop}
      />,
    );

    expect(screen.getByRole('button', { name: 'Attach file' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
  });

  it('cancels an in-flight attachment read when Stop is clicked', async () => {
    const onStop = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const onAttachmentChange = vi.fn();
    let resolveText!: (value: string) => void;
    const file = new File(['notes'], 'slow.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', {
      value: () => new Promise<string>((resolve) => {
        resolveText = resolve;
      }),
    });

    const { rerender } = render(
      <MessageInput
        value="Draft"
        busy={false}
        streaming={false}
        onChange={() => undefined}
        onAttachmentChange={onAttachmentChange}
        onSubmit={onSubmit}
        onStop={onStop}
      />,
    );

    const fileInput = screen.getByLabelText('Choose text file');
    fireEvent.change(fileInput, { target: { files: [file] } });

    rerender(
      <MessageInput
        value="Draft"
        busy={true}
        streaming={true}
        onChange={() => undefined}
        onAttachmentChange={onAttachmentChange}
        onSubmit={onSubmit}
        onStop={onStop}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }));
    expect(onStop).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(fileInput).toHaveValue('');

    resolveText('notes from slow file');
    await Promise.resolve();
    expect(onAttachmentChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows an error for a non-text filename', async () => {
    renderInput();
    const file = new File(['image'], 'photo.png', { type: 'image/png' });

    fireEvent.change(screen.getByLabelText('Choose text file'), { target: { files: [file] } });

    expect(await screen.findByRole('alert')).toHaveTextContent('Only plain text (.txt) files are supported');
  });

  it.each([
    ['Hindi', 'न'.repeat(21_845)],
    ['emoji', '😀'.repeat(16_384)],
    ['escaped characters', '\n'.repeat(32_768)],
  ])('shows a clear error for oversized JSON-encoded %s text', async (_description, text) => {
    const user = userEvent.setup();
    renderInput();
    const file = new File(['text'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', {
      value: vi.fn().mockResolvedValue(text),
    });

    await user.upload(screen.getByLabelText('Choose text file'), file);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Attachment text must be no larger than 64 KB when JSON-encoded',
    );
  });

  it('rejects an oversized text file before reading it', async () => {
    const user = userEvent.setup();
    renderInput();
    const file = new File(['x'.repeat(64 * 1024 + 1)], 'notes.txt', { type: 'text/plain' });
    const readText = vi.fn().mockResolvedValue('notes');
    Object.defineProperty(file, 'text', { value: readText });

    await user.upload(screen.getByLabelText('Choose text file'), file);

    expect(readText).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Attachment text must be no larger than 64 KB when JSON-encoded',
    );
    expect(screen.getByLabelText('Choose text file')).toHaveValue('');
  });

  it('shows the chosen filename, explains transient availability, and removes it', async () => {
    const user = userEvent.setup();
    function ControlledInput() {
      const [attachment, setAttachment] = useState<ChatAttachment>();
      return (
        <MessageInput value="Hello" busy={false} attachment={attachment}
          onChange={() => undefined} onAttachmentChange={setAttachment}
          onSubmit={(event) => event.preventDefault()} />
      );
    }
    render(<ControlledInput />);
    const file = new File(['notes'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: vi.fn().mockResolvedValue('notes') });

    await user.upload(screen.getByLabelText('Choose text file'), file);
    expect(screen.getByText('notes.txt')).toBeInTheDocument();
    expect(screen.getByText(/This file is only sent with this message and isn’t saved/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove attachment' }));
    expect(screen.queryByText('notes.txt')).not.toBeInTheDocument();
  });
});
