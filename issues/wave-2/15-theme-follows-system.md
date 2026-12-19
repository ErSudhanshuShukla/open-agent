---
title: "Follow the system theme until the user picks one"
labels:
  - "area: frontend"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

The app reads the system light/dark setting only on first load, then saves it as if the user had chosen it. After that, changing the system theme does nothing, even though the user never touched the toggle.

## What to build

Save the theme only when the user presses the theme toggle. Until then, follow the system setting live.

## Acceptance criteria

- [ ] The theme is written to `localStorage` only when `toggleTheme` runs, not on the first render.
- [ ] With nothing saved, the theme follows `prefers-color-scheme` and updates when the system setting changes, without a reload.
- [ ] Once the user toggles the theme, the saved choice wins and system changes are ignored.
- [ ] The `matchMedia` change listener is removed when the provider unmounts or the user picks a theme.
- [ ] The `data-theme` attribute on `<html>` still reflects the active theme (`light` or `dark`).
- [ ] `client/src/theme/ThemeProvider.test.tsx` covers: nothing saved on first render, following a system change, ignoring system changes after a toggle, and removing the listener on unmount.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `client/`.

## Files you'll probably touch

- `client/src/theme/ThemeProvider.tsx`
- `client/src/theme/ThemeProvider.test.tsx`

## Out of scope

- A third "system" option in the UI, new colours and changes to `theme.css`.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- `window.matchMedia('(prefers-color-scheme: dark)')` returns an object with `matches`, `addEventListener('change', handler)` and `removeEventListener('change', handler)`.
- The existing tests stub `matchMedia` as `() => ({ matches })`. Add `addEventListener` and `removeEventListener` as `vi.fn()` to the stub, keep the handler they receive, and call it with `{ matches: true }` inside `act()` to simulate a system change.
- Other test files also stub `matchMedia` with only `matches`. If your code calls `addEventListener`, use optional chaining (`media.addEventListener?.(...)`) or those tests will fail.
