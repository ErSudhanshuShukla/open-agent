import { fireEvent, render, screen } from '@testing-library/react';
import type { FormEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { MessageInput } from './MessageInput.tsx';

describe('MessageInput', () => {
  function renderInput() {
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    render(<MessageInput value="Hello" busy={false} onChange={() => undefined} onSubmit={onSubmit} />);
    return { input: screen.getByRole('textbox', { name: 'Message' }), onSubmit };
  }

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
});
