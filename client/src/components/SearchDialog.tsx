
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.ts';
import { searchMessages, type MessageSearchResult } from '../api/chats.ts';
import { Icon } from './Icon.tsx';

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect: (result: MessageSearchResult) => void;
};

export function SearchDialog({ open, onClose, onSelect }: Props) {
  const dialogRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MessageSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    inputRef.current?.focus();

    return () => {
      if (previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus();
      }

      previousFocusRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
        if (event.key === 'Escape') {
            setQuery('');
            setResults([]);
            setError('');
            setLoading(false);
            onClose();
        }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    const trimmedQuery = query.trim();

    if (!open || trimmedQuery.length < 2) return;

    let ignore = false;

    const timeout = window.setTimeout(async () => {
      setLoading(true);
      setError('');

      try {
        const searchResults = await searchMessages(trimmedQuery);
        if (!ignore) setResults(searchResults);
      } catch (reason) {
        if (!ignore) {
          setError(reason instanceof ApiError ? reason.message : 'Unable to search messages.');
          setResults([]);
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    }, 300);

    return () => {
      ignore = true;
      window.clearTimeout(timeout);
    };
  }, [open, query]);

  function handleChange(value: string) {
    setQuery(value);
    setResults([]);
    setError('');
    setLoading(value.trim().length >= 2);
  }

  function handleClose() {
    setQuery('');
    setResults([]);
    setError('');
    setLoading(false);
    onClose();
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-[15vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-dialog-title"
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;

          const focusableElements =
            dialogRef.current?.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
            );

          if (!focusableElements?.length) {
            event.preventDefault();
            return;
          }

          const firstElement = focusableElements[0];
          const lastElement = focusableElements[focusableElements.length - 1];

          if (event.shiftKey && document.activeElement === firstElement) {
            event.preventDefault();
            lastElement.focus();
          } else if (!event.shiftKey && document.activeElement === lastElement) {
            event.preventDefault();
            firstElement.focus();
          } else if (!dialogRef.current?.contains(document.activeElement)) {
            event.preventDefault();
            firstElement.focus();
          }
        }}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Icon name="search" />
          <h2 id="search-dialog-title" className="sr-only">Search messages</h2>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => handleChange(event.target.value)}
            placeholder="Search across all conversations..."
            aria-label="Search messages"
            className="h-14 min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted"
          />
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-hover hover:text-text"
          >
            Esc
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {query.trim().length < 2 && (
            <p className="px-4 py-8 text-center text-sm text-muted">
              Enter at least 2 characters to search messages.
            </p>
          )}

          {query.trim().length >= 2 && loading && (
            <p role="status" className="px-4 py-8 text-center text-sm text-muted">
              Searching messages...
            </p>
          )}

          {error && (
            <p role="alert" className="px-4 py-8 text-center text-sm text-danger">
              {error}
            </p>
          )}

          {query.trim().length >= 2 && !loading && !error && results.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-muted">
              No matching messages found.
            </p>
          )}

          {results.map((result) => (
            <button
              key={result.messageId}
              type="button"
              onClick={() => onSelect(result)}
              className="flex w-full flex-col gap-1 rounded-xl px-4 py-3 text-left transition-colors hover:bg-hover"
            >
              <span className="text-sm font-medium text-text">{result.chatTitle}</span>
              <span className="text-sm text-muted">{result.snippet}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
