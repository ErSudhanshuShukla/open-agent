---
title: "Add unit tests for the token helpers"
labels:
  - "area: backend"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Sign-in depends on `server/src/utils/tokens.ts` for token lifetimes, refresh-token hashing and cookie options. A small mistake there could log everyone out or weaken cookies, and only the route tests touch it today.

## What to build

Add `server/src/utils/tokens.test.ts` with direct unit tests for the token helpers and the refresh cookie options.

## Acceptance criteria

- [ ] A test checks that an access token has `sub` set to the user id and expires 15 minutes after it was issued (`exp - iat` is 900).
- [ ] A test checks that two refresh tokens for the same user have different `jti` values and expire 7 days after they were issued.
- [ ] A test checks that `hashRefreshToken` returns the same 64-character hex string for the same input and a different one for different input.
- [ ] Tests check that the refresh cookie is `httpOnly`, `sameSite: 'lax'`, scoped to `/api/auth` and lasts 7 days, and that `secure` is true only when `NODE_ENV` is `production`.
- [ ] Environment changes are undone after each test, and no test uses a real secret, database or network call.
- [ ] Only `server/src/utils/tokens.test.ts` is added; `tokens.ts` is not changed.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/utils/tokens.test.ts`

## Out of scope

- Changing token lifetimes, cookie settings or the auth routes.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Read `server/src/utils/tokens.ts` and `server/src/config/env.ts` first. Decode tokens with `jwt.decode()` from `jsonwebtoken`.
- The config is read once when the module is imported. For the production test, call `vi.resetModules()`, set `vi.stubEnv('NODE_ENV', 'production')` plus any required variable with a fake value such as `vi.stubEnv('COHERE_API_KEY', 'test-only')`, then `await import('./tokens.js')`. Call `vi.unstubAllEnvs()` in `afterEach`.
