---
title: "Add unit tests for the SSE helpers"
labels:
  - "area: backend"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Every streamed chat reply goes through `server/src/utils/sse.ts`, but it has no direct tests. A broken event format or a leaked ping timer would break streaming quietly.

## What to build

Add `server/src/utils/sse.test.ts` with unit tests for `writeSseEvent` and `startSsePing`, using a small fake response and fake timers.

## Acceptance criteria

- [ ] A test checks that `writeSseEvent` writes exactly `event: <type>\ndata: <JSON>\n\n`, where the JSON is the event without its `type` field.
- [ ] Tests check that `startSsePing` writes `: ping\n\n` every 15 seconds, writes nothing when the response is destroyed or has ended, and stops writing after the returned cleanup function is called.
- [ ] The tests use `vi.useFakeTimers()` and restore real timers afterwards; nothing waits on real time.
- [ ] The fake response is typed without `any`.
- [ ] Only `server/src/utils/sse.test.ts` is added; `sse.ts` is not changed.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/utils/sse.test.ts`

## Out of scope

- Changing the SSE format, the ping interval or the chat controller.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Read `server/src/utils/sse.ts` first; it is short.
- A fake response can be `{ write: vi.fn(), destroyed: false, writableEnded: false }`. Change `destroyed` or `writableEnded` between timer ticks.
- `vi.advanceTimersByTime(15_000)` runs one ping.
