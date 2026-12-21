import type { Message } from '../api/chats.ts';

/** Converts a chat and its messages into a plain Markdown document. */
export function chatToMarkdown(title: string, messages: readonly Message[]): string {
  const sections = [`# ${title}`];

  for (const message of messages) {
    const heading = message.role === 'user' ? 'You' : 'Assistant';
    const lines = [``, `## ${heading}`, ``, message.content];

    if (message.role === 'assistant' && message.toolsUsed && message.toolsUsed.length > 0) {
      lines.push('', `_Tools used: ${message.toolsUsed.join(', ')}_`);
    }

    sections.push(...lines);
  }

  return sections.join('\n');
}

/** Converts a chat title into a safe, browser-downloadable Markdown file name. */
export function chatTitleToFilename(title: string): string {
  const baseName = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 57)
    .replace(/-+$/g, '');

  return baseName ? `${baseName}.md` : 'chat.md';
}
