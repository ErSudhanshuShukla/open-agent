import { describe, expect, it } from 'vitest';
import type { Message } from '../api/chats.ts';
import { chatTitleToFilename, chatToMarkdown } from './chatMarkdown.ts';

describe('chat Markdown utilities', () => {
  it('formats messages under You and Assistant headings', () => {
    const messages: Message[] = [
      { id: '1', role: 'user', content: 'What should I pack?' },
      { id: '2', role: 'assistant', content: 'Pack a light jacket.' },
    ];

    expect(chatToMarkdown('Trip to Kyoto', messages)).toBe(
      '# Trip to Kyoto\n\n'
      + '## You\n\n'
      + 'What should I pack?\n\n'
      + '## Assistant\n\n'
      + 'Pack a light jacket.',
    );
  });

  it('adds one tool usage line for assistant messages', () => {
    const messages: Message[] = [{
      id: '1',
      role: 'assistant',
      content: 'It is 18:00 in Tokyo.',
      toolsUsed: ['current_time', 'calculator'],
    }];

    expect(chatToMarkdown('Tokyo time', messages)).toContain(
      '_Tools used: current_time, calculator_',
    );
  });

  it('does not add a tool usage line when no tools were used', () => {
    const messages: Message[] = [{
      id: '1',
      role: 'assistant',
      content: 'Hello!',
      toolsUsed: [],
    }];

    expect(chatToMarkdown('Greeting', messages)).not.toContain('Tools used');
  });

  it('copies message text without trimming it', () => {
    const messages: Message[] = [{
      id: '1',
      role: 'assistant',
      content: 'Keep this spacing  ',
    }];

    expect(chatToMarkdown('Spacing', messages).endsWith('Keep this spacing  ')).toBe(true);
  });

  it.each([
    ['Trip to Kyoto!', 'trip-to-kyoto.md'],
    ['  Team / Time Zones  ', 'team-time-zones.md'],
    ['UPPER_CASE 123', 'upper-case-123.md'],
    ['!!!', 'chat.md'],
    ['', 'chat.md'],
  ])('turns %j into %j', (title, fileName) => {
    expect(chatTitleToFilename(title)).toBe(fileName);
  });

  it('caps complete file names at 60 characters', () => {
    const title = 'a'.repeat(80);
    const fileName = chatTitleToFilename(title);
    expect(fileName).toBe(`${'a'.repeat(57)}.md`);
    expect(fileName.length).toBeLessThanOrEqual(60);
  });
});
