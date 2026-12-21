import { afterEach, describe, expect, it, vi } from 'vitest';
import tvShowInfo from './tvShowInfo.js';

describe('tvShowInfo tool', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns formatted show details for a valid match', async () => {
    const mockShow = {
      name: 'Panchayat',
      premiered: '2020-04-03',
      status: 'Running',
      genres: ['Comedy', 'Drama'],
      rating: { average: 8.9 },
      network: null,
      webChannel: { name: 'Prime Video' },
      summary: '<p><b>Panchayat</b> follows an engineering graduate in Phulera.</p>',
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(mockShow), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await tvShowInfo.invoke({ name: '  Panchayat  ' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl] = fetchMock.mock.calls[0] as [string];
    expect(calledUrl).toBe('https://api.tvmaze.com/singlesearch/shows?q=Panchayat');

    expect(result).toContain('Name: Panchayat');
    expect(result).toContain('Premiered: 2020-04-03');
    expect(result).toContain('Status: Running');
    expect(result).toContain('Genres: Comedy, Drama');
    expect(result).toContain('Network: Prime Video');
    expect(result).toContain('Rating: 8.9/10');
    expect(result).toContain('Summary: Panchayat follows an engineering graduate in Phulera.');
    expect(result).not.toContain('<p>');
    expect(result).not.toContain('<b>');
  });

  it('handles shows with missing rating and network', async () => {
    const mockShow = {
      name: 'Indie Pilot',
      premiered: '2025-01-10',
      status: 'Ended',
      genres: ['Drama'],
      rating: { average: null },
      network: null,
      webChannel: null,
      summary: '<p>A short pilot story.</p>',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockShow), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const result = await tvShowInfo.invoke({ name: 'Indie Pilot' });

    expect(result).toContain('Name: Indie Pilot');
    expect(result).toContain('Status: Ended');
    expect(result).not.toContain('Network:');
    expect(result).not.toContain('Rating:');
  });

  it('strips HTML tags and trims summary to at most 300 characters', async () => {
    const longText = 'word '.repeat(80).trim();
    const mockShow = {
      name: 'Long Summary Show',
      summary: `<div><p>${longText}</p></div>`,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockShow), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const result = await tvShowInfo.invoke({ name: 'Long Summary Show' });
    const summaryLine = result.split('\n').find((line) => line.startsWith('Summary: '));

    expect(summaryLine).toBeDefined();
    const summaryText = summaryLine!.replace('Summary: ', '');
    expect(summaryText.length).toBeLessThanOrEqual(300);
    expect(summaryText.endsWith('...')).toBe(true);
    expect(summaryText).not.toContain('<');
    expect(summaryText).not.toContain('>');
  });

  it('throws a clear error when TVMaze returns 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(null), { status: 404 })));

    await expect(tvShowInfo.invoke({ name: 'UnknownShowXYZ' })).rejects.toThrow(
      'No TV show found for "UnknownShowXYZ".',
    );
  });

  it('throws a clear error when TVMaze returns a non-404 HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Server error', { status: 500 })));

    await expect(tvShowInfo.invoke({ name: 'Panchayat' })).rejects.toThrow(
      'TVMaze service returned an HTTP error (500).',
    );
  });
  it('accepts a show name between 51 and 100 characters', async () => {
    const longName = 'A'.repeat(60);
    const mockShow = {
      name: longName,
      status: 'Running',
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(mockShow), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await tvShowInfo.invoke({ name: longName });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl] = fetchMock.mock.calls[0] as [string];
    expect(calledUrl).toBe(`https://api.tvmaze.com/singlesearch/shows?q=${longName}`);
    expect(result).toContain(`Name: ${longName}`);
  });

  it('rejects a show name longer than 100 characters before calling fetch', async () => {
    const tooLongName = 'A'.repeat(101);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(tvShowInfo.invoke({ name: tooLongName })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
