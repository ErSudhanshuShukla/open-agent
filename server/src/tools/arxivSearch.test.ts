import { afterEach, describe, expect, it, vi } from 'vitest';
import arxivSearch from './arxivSearch.js';

describe('arxiv_search tool', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends expected query parameters and parses multiple entries with entities, multiline titles, and >3 authors', async () => {
    const sampleXml = `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns="http://w3.org">
  <id>https://arxiv.org</id>
  <title>arXiv Query: search_query=all:transformer</title>
  <entry>
    <id>http://arxiv.org</id>
    <published>2022-01-04T04:56:57Z</published>
    <title>PyramidTNT: Improved Transformer-in-Transformer Baselines
      with &quot;Pyramid&quot; &amp; &lt;Architecture&gt; &apos;Test&apos;</title>
    <summary>Abstract text that must not appear in output.</summary>
    <author><name>Kai Han</name></author>
    <author><name>Jianyuan Guo</name></author>
    <author><name>Yehui Tang</name></author>
    <author><name>Yunhe Wang</name></author>
  </entry>
  <entry>
    <id>http://arxiv.org</id>
    <published>2017-06-12T17:57:34Z</published>
    <title>Attention Is All You Need</title>
    <summary>Second abstract text that must not appear in output.</summary>
    <author><name>Ashish Vaswani</name></author>
    <author><name>Noam Shazeer</name></author>
  </entry>
</feed>`;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(sampleXml, { status: 200, statusText: 'OK' })
    );

    const result = await arxivSearch.invoke({ query: '  transformer  ', maxResults: 2 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.origin + parsedUrl.pathname).toBe('https://export.arxiv.org/api/query');
    expect(parsedUrl.searchParams.get('search_query')).toBe('all:transformer');
    expect(parsedUrl.searchParams.get('start')).toBe('0');
    expect(parsedUrl.searchParams.get('max_results')).toBe('2');
    expect(calledInit?.signal).toBeInstanceOf(AbortSignal);

    expect(result).toBe(
      [
        `PyramidTNT: Improved Transformer-in-Transformer Baselines with "Pyramid" & <Architecture> 'Test' by Kai Han, Jianyuan Guo, Yehui Tang et al. (2022-01-04): http://arxiv.org`,
        `Attention Is All You Need by Ashish Vaswani, Noam Shazeer (2017-06-12): http://arxiv.org`,
      ].join('\n')
    );
  });

  it('defaults maxResults to 3 and returns a message when no entries exist', async () => {
    const emptyXml = `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns="http://w3.org">
  <id>https://arxiv.org</id>
  <title>arXiv Query: search_query=all:unknownterm</title>
</feed>`;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(emptyXml, { status: 200, statusText: 'OK' })
    );

    const result = await arxivSearch.invoke({ query: 'unknownterm' });

    const parsedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(parsedUrl.searchParams.get('max_results')).toBe('3');
    expect(result).toBe('No arXiv papers found for "unknownterm".');
  });

  it('throws a clear Error when the API returns a non-ok status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('Service Unavailable', { status: 503, statusText: 'Service Unavailable' })
    );

    await expect(arxivSearch.invoke({ query: 'diffusion' })).rejects.toThrow(
      /arXiv API request failed with status 503/
    );
  });

  it('caps output to maxResults when the API returns more entries than requested', async () => {
    const oversizedXml = `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns="http://w3.org">
  <entry>
    <id>http://arxiv.org</id>
    <published>2024-01-01T00:00:00Z</published>
    <title>First Paper</title>
    <author><name>Author One</name></author>
  </entry>
  <entry>
    <id>http://arxiv.org</id>
    <published>2024-01-02T00:00:00Z</published>
    <title>Second Paper</title>
    <author><name>Author Two</name></author>
  </entry>
  <entry>
    <id>http://arxiv.org</id>
    <published>2024-01-03T00:00:00Z</published>
    <title>Third Paper</title>
    <author><name>Author Three</name></author>
  </entry>
  <entry>
    <id>http://arxiv.org</id>
    <published>2024-01-04T00:00:00Z</published>
    <title>Fourth Paper</title>
    <author><name>Author Four</name></author>
  </entry>
</feed>`;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(oversizedXml, { status: 200, statusText: 'OK' })
    );

    const result = await arxivSearch.invoke({ query: 'transformer', maxResults: 2 });

    expect(result).toBe(
      [
        'First Paper by Author One (2024-01-01): http://arxiv.org',
        'Second Paper by Author Two (2024-01-02): http://arxiv.org',
      ].join('\n')
    );
  });
});
