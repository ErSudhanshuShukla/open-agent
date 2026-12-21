import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import type { Message } from '../api/chats.ts';
import { chatToMarkdown, chatTitleToFilename } from '../utils/chatMarkdown.ts';

type Props = {
  title: string;
  sidebarCollapsed: boolean;
  onMenuClick: () => void;
  messages?: readonly Message[];
  busy?: boolean;
};

export function AppHeader({ title, sidebarCollapsed, onMenuClick, messages = [], busy = false }: Props) {
  function exportChat() {
    if (messages.length === 0 || busy) return;

    const blob = new Blob([chatToMarkdown(title, messages)], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = chatTitleToFilename(title);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <header className="flex h-18 shrink-0 items-center gap-2 px-4 sm:px-6 lg:px-10">
      <IconButton label="Open sidebar" onClick={onMenuClick} className={sidebarCollapsed ? '' : 'md:hidden'}>
        <Icon name="panel" />
      </IconButton>
      <p className="min-w-0 flex-1 truncate px-2 text-[15px] font-medium">{title}</p>
      <IconButton label="Export chat as Markdown" onClick={exportChat} disabled={messages.length === 0 || busy}>
        <Icon name="download" />
      </IconButton>
      <ThemeToggle />
    </header>
  );
}
