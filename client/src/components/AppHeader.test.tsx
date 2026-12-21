import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../api/chats.ts';
import { ThemeProvider } from '../theme/ThemeProvider.tsx';
import { AppHeader } from './AppHeader.tsx';

describe('AppHeader export', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('disables export when there are no messages or a reply is streaming', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));

    const { rerender } = render(
      <ThemeProvider>
        <AppHeader title="New chat" sidebarCollapsed={false} onMenuClick={vi.fn()} messages={[]} busy={false} />
      </ThemeProvider>,
    );
    expect(screen.getByRole('button', { name: 'Export chat as Markdown' })).toBeDisabled();

    const messages: Message[] = [{ id: '1', role: 'user', content: 'Hello' }];
    rerender(
      <ThemeProvider>
        <AppHeader title="New chat" sidebarCollapsed={false} onMenuClick={vi.fn()} messages={messages} busy />
      </ThemeProvider>,
    );
    expect(screen.getByRole('button', { name: 'Export chat as Markdown' })).toBeDisabled();
  });

  it('downloads the current chat as Markdown and revokes the object URL', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    let exportedBlob: Blob | undefined;
    const createObjectURL = vi.fn((blob: Blob) => {
      exportedBlob = blob;
      return 'blob:chat-export';
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    let downloadedName = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadedName = this.download;
    });
    const messages: Message[] = [
      { id: '1', role: 'user', content: 'What should I pack?' },
      { id: '2', role: 'assistant', content: 'Pack a light jacket.', toolsUsed: ['weather'] },
    ];

    render(
      <ThemeProvider>
        <AppHeader title="Trip to Kyoto" sidebarCollapsed={false} onMenuClick={vi.fn()} messages={messages} />
      </ThemeProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Export chat as Markdown' }));

    expect(createObjectURL).toHaveBeenCalledOnce();
    const blob = exportedBlob;
    expect(blob).toBeInstanceOf(Blob);
    if (!blob) throw new Error('Export did not create a Blob');
    expect(blob.type).toBe('text/markdown');
    expect(downloadedName).toBe('trip-to-kyoto.md');
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:chat-export');
  });
});
