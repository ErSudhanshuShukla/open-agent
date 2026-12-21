---
title: "Show the assistant's available tools on the empty chat screen"
labels:
  - "area: backend"
  - "area: frontend"
  - "level: medium"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Students keep adding tools, but users can't see what the assistant can do. Listing the registered tools on the empty chat screen shows that, and stays accurate as tools are added.

## What to build

Add an authenticated `GET /api/tools` endpoint that returns the registered tools' names and descriptions. Then show them in a collapsible "Available tools" list on the empty chat screen.

## Acceptance criteria

- [ ] `GET /api/tools` requires a valid access token. Without one it returns 401 in the shared error envelope.
- [ ] With a token it returns 200 and `sendSuccess(res, 200, 'Tools retrieved', { tools })`, where `tools` is `[{ name, description }]` sorted by name and has no schemas or functions.
- [ ] The server follows the project flow: `server/src/routes/tool.routes.ts` uses `requireAuth`, and a `ToolController` class in `server/src/controller/tool.controller.ts` receives the tool list in its constructor and has an arrow-function `list` handler. The route takes no input, so it has no validator, and nothing reads the database, so it has no DAO.
- [ ] `server/src/tool.test.ts` uses supertest and covers 401 without a token and the sorted list with a token, without a database.
- [ ] `client/src/api/tools.ts` fetches the list with the shared `request` helper. `client/src/components/AvailableTools.tsx` renders a `<details>` element with the summary `Available tools`. On first expansion, load the names and descriptions. If the request fails, show `Unable to load tools.` inside the list without blocking chat.
- [ ] The empty chat screen in `MessageList.tsx` shows `AvailableTools` under the suggestions. Styling uses only theme tokens, and the list works with the keyboard.
- [ ] `client/src/components/AvailableTools.test.tsx` mocks the request and covers no fetch before expansion, a successful list and a failed request.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/` and `client/`.

## Files you'll probably touch

- `server/src/routes/tool.routes.ts`
- `server/src/controller/tool.controller.ts`
- `server/src/app.ts` (one `app.use('/api/tools', …)` line and its imports)
- `server/src/tool.test.ts`
- `client/src/api/tools.ts`
- `client/src/components/AvailableTools.tsx`
- `client/src/components/AvailableTools.test.tsx`
- `client/src/components/MessageList.tsx` (one line in the empty state)

## Out of scope

- Turning tools on or off, tool usage statistics and per-user tool lists.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- `tools` from `server/src/agent/toolRegistry.ts` is the validated list. Each item has `name` and `description`.
- `requireAuth` only verifies the JWT, so a test can use `createAccessToken('507f1f77bcf86cd799439011')` from `server/src/utils/tokens.ts` and `request(createApp())`.
- Copy the route-group shape from `server/src/routes/chat.routes.ts`, and the client request shape from `client/src/api/chats.ts` (paths there start after `/api`, e.g. `/conversation`).
- **Collision note:** wave-1 issues for the Redis rate limiter, structured logging and the MongoDB health check also edit `server/src/app.ts`. Wave-1 issues for Markdown rendering, regenerate and per-message usage also edit `MessageList.tsx`. Keep your edits to those files to the lines listed above, and rebase before asking for review.
