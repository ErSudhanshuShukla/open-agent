import { useRef, useState, useEffect } from 'react';
import type { Message } from '../api/chats.ts';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { StatusChip, ToolBadge } from './ToolBadge.tsx';
import { AvailableTools } from './AvailableTools.tsx';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import { Skeleton } from './Skeleton.tsx';
import { MarkdownCodeBlock } from './MarkdownCodeBlock.tsx';

type ActiveTool = { name: string; status: 'started' | 'finished' };

type Props = {
  messages: Message[];
  loading?: boolean;
  busy: boolean;
  activeTools: ActiveTool[];
  onSuggestion: (text: string) => void;
  onBranch: (messageId: string) => void;
  onRegenerate: (messageId: string) => void;
};

const suggestions = [
  'What time is it in Tokyo right now?',
  'What is 18% of 2,450?',
  'Help me plan a calm, focused workday',
  'Explain a tricky idea in simple words',
];

function isPersistedMessageId(id: string) {
  return /^[a-f\d]{24}$/i.test(id);
}

export function MessageList({
  messages,
  loading = false,
  busy,
  activeTools,
  onSuggestion,
  onBranch,
  onRegenerate,
}: Props) {
  if (loading) {
    return (
      <div data-testid="message-placeholders" aria-hidden="true" className="mx-auto max-w-3xl space-y-10">
        <Skeleton className="ml-auto h-14 w-1/2 rounded-card" />
        <Skeleton className="h-24 w-full rounded-card" />
        <Skeleton className="ml-auto h-14 w-2/5 rounded-card" />
        <Skeleton className="h-32 w-5/6 rounded-card" />
      </div>
    );
  }
  if (messages.length === 0) {
    return (
      <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center py-12 text-center has-[details[open]]:justify-start">
        <h1 className="font-display text-4xl leading-tight sm:text-5xl">What would you like to explore?</h1>
        <p className="mt-4 text-muted">Ask a question, work through an idea, or get help with a task.</p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          {suggestions.map((text) => (
            <button
              key={text}
              type="button"
              onClick={() => onSuggestion(text)}
              className="rounded-full bg-surface px-5 py-2.5 text-sm transition-colors hover:bg-hover"
            >
              {text}
            </button>
          ))}
        </div>
        <AvailableTools />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-10">
      {messages.map((message, index) => {
        const canRegenerate =
          !busy &&
          message.role === 'assistant' &&
          !message.stopped &&
          index === messages.length - 1 &&
          messages[index - 1]?.role === 'user';

        return message.role === 'user' ? (
          <article key={message.id} className="ml-auto w-fit max-w-[85%]">
            <div className="whitespace-pre-wrap rounded-card bg-accent px-5 py-3.5 leading-7 text-accent-text">
              {message.content}
            </div>

            {!busy && !message.stopped && isPersistedMessageId(message.id) && (
              <IconButton
                label="Branch from this message"
                onClick={() => onBranch(message.id)}
                className="ml-auto mt-1 size-9"
              >
                <Icon name="git-branch" />
              </IconButton>
            )}
          </article>
        ) : (
          <AssistantMessage
            key={message.id}
            message={message}
            busy={busy}
            activeTools={activeTools}
            canRegenerate={canRegenerate}
            onRegenerate={() => onRegenerate(message.id)}
            onBranch={onBranch}
          />
        );
      })}
    </div>
  );
}

function AssistantMessage({
  message,
  busy,
  activeTools,
  canRegenerate,
  onRegenerate,
  onBranch,
}: {
  message: Message;
  busy: boolean;
  activeTools: ActiveTool[];
  canRegenerate: boolean;
  onRegenerate: () => void;
  onBranch: (messageId: string) => void;
}) {
  const pending = message.id === 'assistant-pending' || message.id === 'assistant-regenerating';
  const tools = pending
    ? activeTools
    : (message.toolsUsed ?? []).map((name) => ({ name, status: 'finished' as const }));
  const thinking = pending && busy && !message.content && !tools.some((tool) => tool.status === 'started');
  return (
    <article>
      {(tools.length > 0 || thinking) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {tools.map((tool) => (
            <ToolBadge key={tool.name} {...tool} />
          ))}
          {thinking && <StatusChip active>Thinking…</StatusChip>}
        </div>
      )}
      {message.content && (
        <div className="markdown-content leading-8">
          <ReactMarkdown
            rehypePlugins={[rehypeHighlight]}
            components={{
              pre: ({ children }) => <MarkdownCodeBlock>{children}</MarkdownCodeBlock>,
              img: () => null,
            }}
          >
            {message.content}
          </ReactMarkdown>
        </div>
      )}

      {!pending && message.content && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <CopyButton text={message.content} />
          {!busy && !message.stopped && isPersistedMessageId(message.id) && (
            <IconButton
              label="Branch from this message"
              onClick={() => onBranch(message.id)}
              className="mt-2 size-9"
            >
              <Icon name="git-branch" />
            </IconButton>
          )}
          {message.usage && (
            <span className="text-xs text-muted">
              {message.usage.isEstimated ? '~' : ''}
              {message.usage.inputTokens} in · {message.usage.outputTokens} out
              {message.usage.isEstimated ? ' (est.)' : ''}
            </span>
          )}
          {canRegenerate && (
            <IconButton label="Regenerate answer" onClick={onRegenerate} className="size-9">
              <Icon name="refresh" className="size-[18px]" />
            </IconButton>
          )}
        </div>
      )}
    </article>
  );
}

function CopyButton({ text }: { text: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const resetTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(resetTimer.current);
  }, []);

  async function copy() {
    window.clearTimeout(resetTimer.current);
    setStatus('idle');

    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');

      resetTimer.current = window.setTimeout(() => {
        setStatus('idle');
      }, 2000);
    } catch {
      setStatus('error');
    }
  }
  return (
    <div className="mt-2 flex items-center gap-2">
      <IconButton
        label={status === 'copied' ? 'Copied' : 'Copy message'}
        onClick={() => void copy()}
        className="-ml-2.5 size-9"
      >
        <Icon name={status === 'copied' ? 'check' : 'copy'} className="size-4.5" />
      </IconButton>

      {status === 'error' && (
        <span role="alert" className="text-sm text-danger">
          Could not copy. Please try again.
        </span>
      )}
    </div>
  );
}
