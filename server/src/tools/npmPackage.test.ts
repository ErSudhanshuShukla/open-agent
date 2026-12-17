import { describe, it, expect, vi, afterEach } from 'vitest';
import npmPackage from './npmPackage.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('npm package information tool', () => {
  it('returns the metadata for an existing package', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          name: 'toastiq',
          version: '0.1.0',
          description: 'A modern light-weight toast notification library for React.',
        }),
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const result = await npmPackage.invoke({
      packageName: 'toastiq',
    });

    expect(JSON.parse(result)).toEqual({
      name: 'toastiq',
      version: '0.1.0',
      description: 'A modern light-weight toast notification library for React.',
      url: 'https://www.npmjs.com/package/toastiq',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://registry.npmjs.org/toastiq/latest',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('throws an error for a non-existent package', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ error: 'Not found' }), { status: 404 }));

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      npmPackage.invoke({
        packageName: 'nonexistent-package',
      }),
    ).rejects.toThrow('Package not found');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws an error for an invalid package name', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      npmPackage.invoke({
        packageName: 'hello world',
      }),
    ).rejects.toThrow('Invalid package name');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws an error for an invalid response schema', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          name: 'toastiq',
          description: 'A React toast library',
        }),
        { status: 200 },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      npmPackage.invoke({
        packageName: 'toastiq',
      }),
    ).rejects.toThrow('Invalid response schema');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws an error when the npm registry returns HTTP 500', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ error: 'Internal Server Error' }), { status: 500 }));

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      npmPackage.invoke({
        packageName: 'toastiq',
      }),
    ).rejects.toThrow('npm registry returned HTTP 500');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws a timeout error for an aborted request', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new DOMException('Request timed out', 'TimeoutError'));

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      npmPackage.invoke({
        packageName: 'toastiq',
      }),
    ).rejects.toThrow('npm registry request timed out after 10 seconds');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('correctly encodes scoped package names', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          name: '@langchain/core',
          version: '1.0.0',
          description: 'LangChain core library',
        }),
        { status: 200 },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const result = await npmPackage.invoke({
      packageName: '@langchain/core',
    });

    expect(JSON.parse(result)).toEqual({
      name: '@langchain/core',
      version: '1.0.0',
      description: 'LangChain core library',
      url: 'https://www.npmjs.com/package/@langchain/core',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://registry.npmjs.org/%40langchain%2Fcore/latest',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    );
  });
});
