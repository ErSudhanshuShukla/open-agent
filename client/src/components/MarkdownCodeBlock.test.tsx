import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkdownCodeBlock } from './MarkdownCodeBlock.tsx';

async function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') {
    return blob.text();
  }

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob'));
    reader.readAsText(blob);
  });
}

describe('MarkdownCodeBlock download', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('downloads code with the correct filename and content', async () => {
    const user = userEvent.setup();

    const createObjectURL = vi.fn().mockReturnValue('blob:test-url');
    const revokeObjectURL = vi.fn();

    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL,
    });

    let downloadedFilename = '';
    let downloadedHref = '';

    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloadedFilename = this.download;
        downloadedHref = this.href;
      });

    render(
      <MarkdownCodeBlock>
        <code className="language-js">{'const answer = 42;'}</code>
      </MarkdownCodeBlock>,
    );

    await user.click(
      screen.getByRole('button', { name: 'Download code' }),
    );

    expect(createObjectURL).toHaveBeenCalledTimes(1);

    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob).toBeInstanceOf(Blob);

    if (!(blob instanceof Blob)) {
      throw new Error('Expected a Blob passed to URL.createObjectURL');
    }

    expect(blob.type).toBe('text/plain;charset=utf-8');

    expect(click).toHaveBeenCalledTimes(1);
    expect(downloadedFilename).toBe('code.js');
    expect(downloadedHref).toBe('blob:test-url');

    const content = await readBlobText(blob);
    expect(content).toBe('const answer = 42;');
  });

});