import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';

type Props = {
  onClose: () => void;
};

export function ShortcutsDialog({ onClose }: Props) {
  const closeButton = useRef<HTMLButtonElement>(null);

  // Mac shows "Cmd", everything else shows "Ctrl"
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = isMac ? 'Cmd' : 'Ctrl';

  const shortcuts = [
    { label: 'New chat', keys: [mod, 'Shift', 'O'] },
    { label: 'Focus message box', keys: ['Shift', 'Esc'] },
    { label: 'Show keyboard shortcuts', keys: [mod, '/'] },
  ];

  useEffect(() => {
    // Remember where focus was, then move it into the dialog
    const previous = document.activeElement;
    closeButton.current?.focus();

    // Runs when the dialog closes
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
    if (event.key === 'Tab') {
      // Keep focus inside the dialog
      event.preventDefault();
      closeButton.current?.focus();
    }
  }

  return (
    // Dark background: clicking it closes the dialog
    <div
      className="fixed inset-0 z-30 grid place-items-center bg-overlay p-4"
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {/* The white box */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        tabIndex={-1}
        className="w-full max-w-sm rounded-card border border-border bg-surface p-5 shadow-lg"
      >
        <div className="mb-8 flex items-center justify-between gap-4">
          <h2 id="shortcuts-title" className="text-lg font-medium">
            Keyboard shortcuts
          </h2>
          <IconButton ref={closeButton} label="Close" onClick={onClose}>
            <Icon name="close" />
          </IconButton>
        </div>

        <dl className="space-y-3 text-sm">
          {shortcuts.map((shortcut) => (
            <div key={shortcut.label} className="flex items-center justify-between gap-4">
              <dt>{shortcut.label}</dt>
              <dd className="flex gap-1">
                {shortcut.keys.map((key) => (
                  <kbd key={key} className="rounded bg-field px-2 py-0.5">
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>

      </div>
    </div>
  );
}