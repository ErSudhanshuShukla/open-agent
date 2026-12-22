import { useRef, useState } from 'react';
import { listTools, type Tool } from '../api/tools.ts';

type Props = {
  disabledTools: string[];
  busy: boolean;
  onLoad: () => Promise<void>;
  onChange: (disabledTools: string[]) => Promise<void>;
};

/** Lets the user choose which tools the current chat may use. */
export function ChatToolsMenu({ disabledTools, busy, onLoad, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [tools, setTools] = useState<Tool[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const loadVersion = useRef(0);

  async function load() {
    const version = ++loadVersion.current;
    setLoading(true);
    setError('');
    try {
      const [available] = await Promise.all([listTools(), onLoad()]);
      if (version === loadVersion.current) setTools(available);
    } catch (reason) {
      if (version === loadVersion.current) {
        setError(reason instanceof Error ? reason.message : 'Unable to load tools.');
      }
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }

  function close() {
    ++loadVersion.current;
    setOpen(false);
    trigger.current?.focus();
  }

  async function toggleTool(name: string) {
    const next = disabledTools.includes(name)
      ? disabledTools.filter((tool) => tool !== name)
      : [...disabledTools, name];
    setSaving(true);
    setError('');
    try {
      await onChange(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save tools.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          close();
        }
      }}>
      <button ref={trigger} type="button" aria-expanded={open && !busy} aria-controls="chat-tools-panel"
        disabled={busy} onClick={() => {
          if (open) close();
          else {
            setOpen(true);
            void load();
          }
        }}
        className="rounded-full bg-surface px-4 py-2 text-sm font-medium text-text hover:bg-hover disabled:opacity-50">
        Chat tools
      </button>
      {open && !busy && (
        <div id="chat-tools-panel" className="absolute bottom-full left-0 z-20 mb-2 w-72 max-w-[80vw] rounded-card border border-border bg-surface p-4 shadow-lg">
          <fieldset disabled={loading || saving || Boolean(error)}>
            <legend className="mb-2 text-sm font-medium">Enabled tools</legend>
            {loading && <p role="status" className="text-sm text-muted">Loading tools…</p>}
            {saving && <p role="status" className="text-sm text-muted">Saving tools…</p>}
            {!loading && !error && tools.length === 0 && <p className="text-sm text-muted">No tools available.</p>}
            <ul className="max-h-64 space-y-3 overflow-y-auto">
              {!loading && tools.map((tool) => (
                <li key={tool.name}>
                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-1 accent-accent" checked={!disabledTools.includes(tool.name)}
                      onChange={() => void toggleTool(tool.name)} />
                    <span>
                      <span className="block font-medium">{tool.name}</span>
                      <span className="block text-xs text-muted">{tool.description}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          {error && (
            <div>
              <p role="alert" className="text-sm text-danger">{error}</p>
              <button type="button" onClick={() => void load()} className="mt-2 text-sm text-accent">Reload tools</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
