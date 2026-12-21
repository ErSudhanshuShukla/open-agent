import type { FormEvent, KeyboardEvent, Ref } from 'react';
import { Icon } from './Icon.tsx';

type Props = {
  value: string;
  busy: boolean;
  inputRef?: Ref<HTMLTextAreaElement>;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function MessageInput({ value, busy, inputRef, onChange, onSubmit }: Props) {
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Some browsers report the composition key as 229 at the IME boundary.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }
  return (
    <form onSubmit={onSubmit}
      className="mx-auto flex max-w-3xl items-end gap-3 rounded-panel bg-surface py-2.5 pl-6 pr-2.5 -outline-offset-2 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-accent">
      <textarea ref={inputRef} aria-label="Message" value={value} onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown} rows={1} placeholder="Message QuietChat…"
        className="field-sizing-content max-h-48 min-h-11 flex-1 resize-none border-0 bg-transparent py-2.5 leading-6 text-text outline-none placeholder:text-muted focus-visible:outline-none" />
      <button type="submit" aria-label="Send message" disabled={busy || !value.trim()}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-text transition-colors hover:bg-accent-hover disabled:opacity-40">
        <Icon name="arrow-up" />
      </button>
    </form>
  );
}
