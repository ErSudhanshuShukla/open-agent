import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type Ref } from 'react';
import type { ChatAttachment } from '../api/chats.ts';
import type { SpeechRecognitionStatus } from '../hooks/useSpeechRecognition.ts';
import { Icon } from './Icon.tsx';

type VoiceControl = {
  supported: boolean;
  status: SpeechRecognitionStatus;
  start: () => void;
  stop: () => void;
  abortedByCallerRef?: { readonly current: boolean };
};

type Props = {
  value: string;
  busy: boolean;
  streaming?: boolean;
  attachment?: ChatAttachment;
  attachmentResetKey?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  voice?: VoiceControl;
  onChange: (value: string) => void;
  onAttachmentChange?: (attachment: ChatAttachment | undefined) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onStop?: () => void;
};

const MESSAGE_LIMIT = 4_000;

const LISTENING_BARS = [
  { height: 'h-3', delay: '0ms' },
  { height: 'h-5', delay: '150ms' },
  { height: 'h-4', delay: '300ms' },
  { height: 'h-5', delay: '450ms' },
  { height: 'h-2.5', delay: '600ms' },
] as const;

const MAX_ATTACHMENT_JSON_BYTES = 64 * 1024;

export function MessageInput({
  value,
  busy,
  streaming = false,
  attachment,
  attachmentResetKey,
  inputRef,
  voice,
  onChange,
  onAttachmentChange,
  onSubmit,
  onStop,
}: Props) {
  const counterId = useId();
  const length = Array.from(value.trim()).length;
  const showCounter = length >= 3_500;
  const excess = length - MESSAGE_LIMIT;
  const overLimit = excess > 0;
  const announcement = useRef<HTMLSpanElement>(null);
  const wasOverLimit = useRef(overLimit);

  // Keep the live region quiet while the visible count changes within the same range.
  useEffect(() => {
    if (wasOverLimit.current === overLimit || !announcement.current) return;
    wasOverLimit.current = overLimit;
    announcement.current.textContent = overLimit
      ? 'Message exceeds the character limit.'
      : 'Message is back within the character limit.';
  }, [overLimit]);
  const voiceStatus = voice?.status ?? 'idle';
  const isListening = voiceStatus === 'listening';
  const isProcessing = voiceStatus === 'processing';
  const isVoiceActive = voiceStatus !== 'idle';
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const micButtonRef = useRef<HTMLButtonElement | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const attachmentReadId = useRef(0);
  const prevStatusRef = useRef<SpeechRecognitionStatus>(voiceStatus);

  useLayoutEffect(() => () => {
    attachmentReadId.current += 1;
  }, []);

  useLayoutEffect(() => {
    attachmentReadId.current += 1;
    setAttachmentError('');
    if (fileInput.current) fileInput.current.value = '';
  }, [attachmentResetKey]);

  function setTextareaRef(node: HTMLTextAreaElement | null) {
    textareaRef.current = node;
    if (typeof inputRef === 'function') {
      inputRef(node);
    } else if (inputRef) {
      inputRef.current = node;
    }
  }

  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    prevStatusRef.current = voiceStatus;

    if (prevStatus === 'idle' || voiceStatus !== 'idle') return;
    if (voice?.abortedByCallerRef?.current) return;

    const active = document.activeElement;
    const textarea = textareaRef.current;
    const canRestoreFocus =
      active === null || active === document.body || active === micButtonRef.current || active === textarea;
    if (!canRestoreFocus || !textarea) return;

    const len = textarea.value.length;
    textarea.focus();
    textarea.setSelectionRange(len, len);
  }, [voiceStatus, voice]);

  useEffect(() => {
    if (!attachment && fileInput.current) fileInput.current.value = '';
  }, [attachment]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Some browsers report the composition key as 229 at the IME boundary.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (voiceStatus === 'listening') {
        voice?.stop();
      } else if (isProcessing || overLimit) {
        return;
      } else {
        event.currentTarget.form?.requestSubmit();
      }
    }
  }

  function handleMicClick() {
    if (isListening) {
      voice?.stop();
    } else {
      voice?.start();
      textareaRef.current?.focus();
    }
  }

  function handleStopClick() {
    attachmentReadId.current += 1;
    if (fileInput.current) fileInput.current.value = '';
    onStop?.();
    textareaRef.current?.focus();
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const readId = ++attachmentReadId.current;
    setAttachmentError('');

    if (!/\.txt$/i.test(file.name)) {
      setAttachmentError('Only plain text (.txt) files are supported');
      onAttachmentChange?.(undefined);
      input.value = '';
      return;
    }

    if (file.size > MAX_ATTACHMENT_JSON_BYTES) {
      setAttachmentError('Attachment text must be no larger than 64 KB when JSON-encoded');
      onAttachmentChange?.(undefined);
      input.value = '';
      return;
    }

    let text: string;
    try {
      text = await file.text();
    } catch {
      if (readId !== attachmentReadId.current) return;
      setAttachmentError('Unable to read the attached text file');
      onAttachmentChange?.(undefined);
      input.value = '';
      return;
    }
    if (readId !== attachmentReadId.current) return;
    if (text.length === 0) {
      setAttachmentError('Attachment text must not be empty');
      onAttachmentChange?.(undefined);
      input.value = '';
      return;
    }
    if (new TextEncoder().encode(JSON.stringify(text)).byteLength > MAX_ATTACHMENT_JSON_BYTES) {
      setAttachmentError('Attachment text must be no larger than 64 KB when JSON-encoded');
      onAttachmentChange?.(undefined);
      input.value = '';
      return;
    }
    if (text.includes('\u0000')) {
      setAttachmentError('Attachment text must not contain a NUL character');
      onAttachmentChange?.(undefined);
      input.value = '';
      return;
    }

    onAttachmentChange?.({ name: file.name, text });
  }

  function removeAttachment() {
    setAttachmentError('');
    onAttachmentChange?.(undefined);
  }

  return (
    <>
      {attachment && (
        <div className="mx-auto mb-2 max-w-3xl px-2">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm text-muted">{attachment.name}</span>
            <button type="button" aria-label="Remove attachment" onClick={removeAttachment}
              className="rounded-lg px-2 py-1 text-sm text-danger hover:bg-danger/10">
              Remove attachment
            </button>
          </div>
          <p className="mt-1 text-xs text-muted">
            This file is only sent with this message and isn’t saved. Follow-up questions may not be able to reference it.
          </p>
        </div>
      )}
      {attachmentError && (
        <p role="alert" className="mx-auto mb-2 max-w-3xl px-2 text-sm text-danger">{attachmentError}</p>
      )}
      {isVoiceActive && (
        <p role="status" aria-live="polite" className="mx-auto mb-2 max-w-3xl px-2 text-sm text-muted">
          {isListening ? 'Listening…' : 'Processing…'}
        </p>
      )}
      <span ref={announcement} className="sr-only" aria-live="polite" />
      {showCounter && (
        <p id={counterId} className={`mx-auto mb-2 max-w-3xl px-2 text-right text-sm ${overLimit ? 'text-danger' : 'text-muted'}`}>
          {length.toLocaleString('en-US')} / {MESSAGE_LIMIT.toLocaleString('en-US')}
          {overLimit && ` · Remove ${excess.toLocaleString('en-US')} ${excess === 1 ? 'character' : 'characters'}.`}
        </p>
      )}
      <form onSubmit={overLimit ? (event) => event.preventDefault() : onSubmit}
        className="mx-auto flex max-w-3xl items-end gap-3 rounded-panel bg-surface py-2.5 pl-6 pr-2.5 -outline-offset-2 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-accent">
        <textarea ref={setTextareaRef} aria-label="Message" value={value} readOnly={isVoiceActive}
          aria-describedby={showCounter ? counterId : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown} rows={1} placeholder="Message QuietChat…"
          className="field-sizing-content max-h-48 min-h-11 flex-1 resize-none border-0 bg-transparent py-2.5 leading-6 text-text outline-none placeholder:text-muted focus-visible:outline-none" />
        <div className="flex shrink-0 items-center gap-2">
          <input ref={fileInput} type="file" accept=".txt" aria-label="Choose text file"
            className="hidden" onChange={(event) => void handleFileChange(event)} />
          <button type="button" aria-label="Attach file" disabled={busy || isVoiceActive}
            onClick={() => fileInput.current?.click()}
            className="grid size-11 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-accent/10 disabled:opacity-40">
            <Icon name="plus" />
          </button>
          {voice?.supported && isListening && (
            <div aria-hidden="true" data-testid="listening-bars"
              className="flex h-6 w-6 shrink-0 items-center justify-center gap-0.5">
              {LISTENING_BARS.map((bar, index) => (
                <span key={index} style={{ animationDelay: bar.delay }}
                  className={`listening-bar w-0.5 rounded-full bg-danger motion-reduce:animate-none ${bar.height}`} />
              ))}
            </div>
          )}
          {voice?.supported && (
            <button
              ref={micButtonRef}
              type="button"
              aria-label={isListening ? 'Stop voice input' : isProcessing ? 'Processing voice input' : 'Start voice input'}
              aria-pressed={isListening}
              aria-busy={isProcessing}
              disabled={isProcessing}
              onClick={handleMicClick}
              className={`grid size-11 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 ${
                isListening
                  ? 'bg-danger text-surface hover:opacity-90'
                  : isProcessing
                    ? 'bg-accent-soft text-accent'
                    : 'bg-field text-muted hover:bg-hover hover:text-text'
              }`}
            >
              {isProcessing ? (
                <span aria-hidden="true"
                  className="size-4 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />
              ) : (
                <Icon name={isListening ? 'square' : 'mic'} />
              )}
            </button>
          )}
          {streaming && onStop ? (
            <button
              key="stop"
              type="button"
              aria-label="Stop generating"
              onClick={handleStopClick}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-text transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Icon name="square" />
            </button>
          ) : (
            <button
              key="send"
              type="submit"
              aria-label="Send message"
              disabled={busy || isVoiceActive || !length || overLimit}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-text transition-colors hover:bg-accent-hover disabled:opacity-40"
            >
              <Icon name="arrow-up" />
            </button>
          )}
        </div>
      </form>
    </>
  );
}
