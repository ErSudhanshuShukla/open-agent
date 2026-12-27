import { useEffect, useRef } from 'react';
import type { ResponseStyle } from '../api/chats.ts';
import { Icon } from './Icon.tsx';

const STYLE_LABELS: Record<ResponseStyle, string> = {
  default: 'Default',
  concise: 'Concise',
  detailed: 'Detailed',
  friendly: 'Friendly',
};

type Props = {
  style: ResponseStyle;
  disabled: boolean;
  saving: boolean;
  onChange: (style: ResponseStyle) => void;
};

/** Lets the user choose how the assistant writes its replies in the current chat. */
export function ResponseStylePicker({ style, disabled, saving, onChange }: Props) {
  const select = useRef<HTMLSelectElement>(null);

  // Browsers drop focus from a disabled control, so give it back to keyboard users after saving.
  useEffect(() => {
    if (!saving) return undefined;
    return () => {
      if (document.activeElement === document.body) select.current?.focus();
    };
  }, [saving]);

  return (
    <>
      <div className="group relative flex items-center text-sm has-[select:disabled]:opacity-50">
        <span aria-hidden="true" className="pointer-events-none absolute left-4 text-muted group-hover:text-text">Style</span>
        <select ref={select} aria-label="Response style" value={style} disabled={disabled || saving}
          onChange={(event) => onChange(event.target.value as ResponseStyle)}
          className="field-sizing-content appearance-none rounded-full bg-surface py-2 pl-15 pr-9 font-medium text-text enabled:cursor-pointer enabled:hover:bg-hover">
          {Object.entries(STYLE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <Icon name="chevron-down" className="pointer-events-none absolute right-3 size-4 text-muted group-hover:text-text" />
      </div>
      {saving && <p role="status" className="text-sm text-muted max-sm:sr-only">Saving style…</p>}
    </>
  );
}
