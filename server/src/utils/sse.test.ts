
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import { startSsePing, writeSseEvent } from './sse.js';

function createFakeResponse() {
  return {
    write: vi.fn<(chunk: string) => boolean>(() => true),
    destroyed: false,
    writableEnded: false,
  };
}

describe('writeSseEvent', () => {
  it('writes the event name and JSON payload without the type field', () => {
    const res = createFakeResponse();

    writeSseEvent(res as unknown as Response, {
      type: 'conversation',
      conversationId: '123',
      title: 'My Chat',
    });

    expect(res.write).toHaveBeenCalledTimes(1);
    expect(res.write).toHaveBeenCalledWith(
      'event: conversation\ndata: {"conversationId":"123","title":"My Chat"}\n\n',
    );
  });
});

describe('startSsePing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes a ping every 15 seconds', () => {
    const res = createFakeResponse();

    startSsePing(res as unknown as Response);

    vi.advanceTimersByTime(15_000);

    expect(res.write).toHaveBeenCalledTimes(1);
    expect(res.write).toHaveBeenCalledWith(': ping\n\n');

    vi.advanceTimersByTime(30_000);

    expect(res.write).toHaveBeenCalledTimes(3);
  });

  it('does not write when the response is destroyed', () => {
    const res = createFakeResponse();
    res.destroyed = true;

    startSsePing(res as unknown as Response);

    vi.advanceTimersByTime(15_000);

    expect(res.write).not.toHaveBeenCalled();
  });

  it('does not write when the response has ended', () => {
    const res = createFakeResponse();
    res.writableEnded = true;

    startSsePing(res as unknown as Response);

    vi.advanceTimersByTime(15_000);

    expect(res.write).not.toHaveBeenCalled();
  });

  it('stops writing after the cleanup function is called', () => {
    const res = createFakeResponse();

    const stopPing = startSsePing(res as unknown as Response);

    vi.advanceTimersByTime(15_000);

    expect(res.write).toHaveBeenCalledTimes(1);

    stopPing();

    vi.advanceTimersByTime(30_000);

    expect(res.write).toHaveBeenCalledTimes(1);
  });
});
