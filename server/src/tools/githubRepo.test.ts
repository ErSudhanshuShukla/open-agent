import { describe, it, expect, vi, afterEach } from 'vitest';
import githubRepo from './githubRepo.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('github repository summary tool', () => {
  it('returns a compact summary of a public repository', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          full_name: 'facebook/react',
          description: 'The library for web and native user interfaces.',
          stargazers_count: 240000,
          language: 'JavaScript',
          html_url: 'https://github.com/facebook/react',
          forks_count: 50000,
          owner: { login: 'facebook' },
        }),
        { status: 200 },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const result = await githubRepo.invoke({ owner: 'facebook', repo: 'react' });

    expect(JSON.parse(result)).toEqual({
      name: 'facebook/react',
      description: 'The library for web and native user interfaces.',
      stars: 240000,
      language: 'JavaScript',
      url: 'https://github.com/facebook/react',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.com/repos/facebook/react',
      expect.objectContaining({
        headers: expect.objectContaining({ Accept: 'application/vnd.github+json' }),
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('handles a repository without a description or language', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          full_name: 'octocat/empty',
          description: null,
          stargazers_count: 0,
          language: null,
          html_url: 'https://github.com/octocat/empty',
        }),
        { status: 200 },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const result = await githubRepo.invoke({ owner: 'octocat', repo: 'empty' });

    expect(JSON.parse(result)).toEqual({
      name: 'octocat/empty',
      description: '',
      stars: 0,
      language: 'Unknown',
      url: 'https://github.com/octocat/empty',
    });
  });

  it('throws an error for an invalid owner name without calling fetch', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await expect(githubRepo.invoke({ owner: 'bad owner!', repo: 'react' })).rejects.toThrow(
      'Invalid GitHub owner name',
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws an error for an invalid repository name without calling fetch', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await expect(githubRepo.invoke({ owner: 'facebook', repo: '../users' })).rejects.toThrow(
      'Invalid GitHub repository name',
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws an error for a missing or private repository', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 }));

    vi.stubGlobal('fetch', fetchMock);

    await expect(githubRepo.invoke({ owner: 'facebook', repo: 'does-not-exist' })).rejects.toThrow(
      'Repository not found or is private',
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws an error when the rate limit is exceeded', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ message: 'rate limit exceeded' }), { status: 403 }));

    vi.stubGlobal('fetch', fetchMock);

    await expect(githubRepo.invoke({ owner: 'facebook', repo: 'react' })).rejects.toThrow(
      'GitHub API rate limit exceeded, try again later',
    );
  });

  it('throws an error when the GitHub API returns HTTP 500', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ message: 'Server Error' }), { status: 500 }));

    vi.stubGlobal('fetch', fetchMock);

    await expect(githubRepo.invoke({ owner: 'facebook', repo: 'react' })).rejects.toThrow(
      'GitHub API returned HTTP 500',
    );
  });

  it('throws an error for an invalid response schema', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ full_name: 'facebook/react' }), { status: 200 }));

    vi.stubGlobal('fetch', fetchMock);

    await expect(githubRepo.invoke({ owner: 'facebook', repo: 'react' })).rejects.toThrow(
      'Invalid response schema',
    );
  });

  it('throws a timeout error for an aborted request', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new DOMException('Request timed out', 'TimeoutError'));

    vi.stubGlobal('fetch', fetchMock);

    await expect(githubRepo.invoke({ owner: 'facebook', repo: 'react' })).rejects.toThrow(
      'GitHub API request timed out after 10 seconds',
    );
  });
});
