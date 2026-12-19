---
title: "Show a not-found page for unknown URLs"
labels:
  - "area: frontend"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Every unknown URL currently redirects to `/chats` without explanation, so a typo in a shared link looks like the app ignored it. A real not-found page tells the user what happened.

## What to build

Add a `NotFoundPage` with a heading and a link back to chats, and show it for unknown paths. Keep `/` redirecting to `/chats`.

## Acceptance criteria

- [ ] `/` still redirects to `/chats`, and every existing route still works.
- [ ] Any other unknown path, e.g. `/nope`, renders a page with the heading `Page not found`, one sentence of explanation and a `Back to chats` link to `/chats`.
- [ ] The page has a single `h1`, works with keyboard only, and uses only theme tokens from `client/src/styles/theme.css` in light and dark themes.
- [ ] `client/src/pages/NotFoundPage.test.tsx` covers the unknown-path page and the `/` redirect.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `client/`.

## Files you'll probably touch

- `client/src/App.tsx`
- `client/src/pages/NotFoundPage.tsx`
- `client/src/pages/NotFoundPage.test.tsx`

## Out of scope

- A not-found page for missing conversations inside `/chats/:id`, server 404 pages and illustrations.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- `App.tsx` currently ends with `<Route path="*" element={<Navigate to="/chats" replace />} />`. Add an explicit `path="/"` redirect and point `*` at the new page.
- `App` uses `BrowserRouter`, so tests can call `window.history.pushState({}, '', '/nope')` before rendering `<App />`. For the `/` redirect, mock `../auth/AuthContext.tsx` as in `AuthPage.test.tsx` and return `{ loading: true }` from `useAuth`. Check that the path becomes `/chats` without loading chat data.
- Copy the button-like link styles from an existing page instead of inventing new ones.
