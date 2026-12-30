export type ApiEnvelope<T> =
  | { success: true; message: string; data: T }
  | {
      success: false;
      message: string;
      error: { code: string; details: { field?: string; message: string }[] };
    };

export class ApiError extends Error {
  readonly status: number;
  readonly errors: { field?: string; message: string }[];

  constructor(message: string, status: number, errors: { field?: string; message: string }[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

const REQUEST_TOO_LARGE_MESSAGE = 'The request is too large. Choose a smaller attachment or shorten your message.';

let accessToken: string | null = null;
let refreshRequest: Promise<string | null> | null = null;
let onUnauthorized: () => void = () => undefined;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshRequest) {
    refreshRequest = fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) return null;
        const result = (await response.json()) as ApiEnvelope<{ accessToken: string }>;
        if (!result.success) return null;
        accessToken = result.data.accessToken;
        return result.data.accessToken;
      })
      .finally(() => {
        refreshRequest = null;
      });
  }
  return refreshRequest;
}
const NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/logout'];

export async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  if (path === '/auth/refresh') {
    const token = await refreshAccessToken();
    if (!token) {
      onUnauthorized();
      throw new ApiError('Session expired', 401);
    }
    return { accessToken: token } as T;
  }
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const response = await fetch(`/api${path}`, { ...init, headers, credentials: 'include' });
  if (response.status === 401 && retry && !NO_REFRESH_PATHS.includes(path)) {
    let token: string | null;
    try {
      token = await refreshAccessToken();
    } catch (error) {
      accessToken = null;
      onUnauthorized();
      throw error;
    }
    if (token) return request<T>(path, init, false);
    accessToken = null;
    onUnauthorized();
  }
  if (response.status === 401 && !retry && !NO_REFRESH_PATHS.includes(path)) {
    accessToken = null;
    onUnauthorized();
  }
  const payload = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !payload.success) {
    if (!payload.success) throw new ApiError(payload.message, response.status, payload.error.details);
    throw new ApiError(response.statusText || 'Request failed', response.status);
  }
  return payload.data;
}

export async function requestStream(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const response = await fetch(`/api${path}`, { ...init, headers, credentials: 'include' });
  let token: string | null = null;
  if (response.status === 401) {
    try {
      token = await refreshAccessToken();
    } catch (error) {
      accessToken = null;
      onUnauthorized();
      throw error;
    }
  }
  if (response.status === 401 && token) {
    headers.set('Authorization', `Bearer ${accessToken}`);
    const retried = await fetch(`/api${path}`, { ...init, headers, credentials: 'include' });
    if (retried.status === 401) {
      accessToken = null;
      onUnauthorized();
    }
    if (retried.status === 413) throw new ApiError(REQUEST_TOO_LARGE_MESSAGE, 413);
    if (!retried.ok) {
      const payload = (await retried.json()) as ApiEnvelope<unknown>;
      if (!payload.success) throw new ApiError(payload.message, retried.status, payload.error.details);
      throw new ApiError(retried.statusText || 'Request failed', retried.status);
    }
    return retried;
  }
  if (response.status === 401) {
    accessToken = null;
    onUnauthorized();
  }
  if (response.status === 413) throw new ApiError(REQUEST_TOO_LARGE_MESSAGE, 413);
  if (!response.ok) {
    const payload = (await response.json()) as ApiEnvelope<unknown>;
    if (!payload.success) throw new ApiError(payload.message, response.status, payload.error.details);
    throw new ApiError(response.statusText || 'Request failed', response.status);
  }
  return response;
}

export const MAX_EXPORT_BYTES = 25 * 1024 * 1024;

async function readBoundedBlob(response: Response, maxBytes: number): Promise<Blob> {
  const contentLength = Number(response.headers.get('Content-Length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new ApiError('Export exceeds the maximum allowed size', 413);
  }

  if (!response.body) {
    const blob = await response.blob();
    if (blob.size > maxBytes) {
      throw new ApiError('Export exceeds the maximum allowed size', 413);
    }
    return blob;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new ApiError('Export exceeds the maximum allowed size', 413);
    }
    chunks.push(new Uint8Array(value));
  }

  return new Blob(chunks, { type: 'application/json' });
}

function filenameFromDisposition(header: string | null, fallback: string): string {
  const match = /filename="([^"]+)"/.exec(header ?? '');
  return match?.[1] || fallback;
}

export async function exportUserData(maxBytes = MAX_EXPORT_BYTES): Promise<void> {
  const fetchExport = () => {
    const headers = new Headers();
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return fetch('/api/auth/me/export', { headers, credentials: 'include' });
  };

  let response = await fetchExport();
  if (response.status === 401) {
    let token: string | null = null;
    try {
      token = await refreshAccessToken();
    } catch (error) {
      accessToken = null;
      onUnauthorized();
      throw error;
    }
    if (token) {
      response = await fetchExport();
    }
    if (response.status === 401) {
      accessToken = null;
      onUnauthorized();
    }
  }

  if (!response.ok) {
    const message = response.statusText || 'Unable to export data';
    try {
      const payload = (await response.json()) as ApiEnvelope<unknown>;
      if (!payload.success) throw new ApiError(payload.message, response.status, payload.error.details);
    } catch (error) {
      if (error instanceof ApiError) throw error;
    }
    throw new ApiError(message, response.status);
  }

  const blob = await readBoundedBlob(response, maxBytes);
  const fallback = `quietchat-export-${new Date().toISOString().slice(0, 10)}.json`;
  const filename = filenameFromDisposition(response.headers.get('Content-Disposition'), fallback);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
