---
title: "Warn when Caps Lock is on in the password field"
labels:
  - "area: frontend"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Passwords are hidden, so a student with Caps Lock on types the wrong password and doesn't know why sign-in failed. A short warning saves a confusing retry.

## What to build

On the sign-in and registration pages, show "Caps Lock is on" under the password field while the field is focused and Caps Lock is on.

## Acceptance criteria

- [ ] The password field on `/login` and `/register` shows `Caps Lock is on` while it has focus and `event.getModifierState('CapsLock')` is true on `keydown` or `keyup`.
- [ ] The warning disappears when Caps Lock is turned off or the field loses focus.
- [ ] The warning is announced politely (for example `aria-live="polite"`) and is linked to the input with `aria-describedby`. The existing hint or error stays visible and stays linked too.
- [ ] Styling uses only theme tokens from `client/src/styles/theme.css`, with no raw palette classes or hex values, and works in light and dark themes.
- [ ] `client/src/pages/AuthPage.test.tsx` covers the warning appearing, disappearing on Caps Lock off and disappearing on blur.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `client/`.

## Files you'll probably touch

- `client/src/pages/AuthPage.tsx` (the password `Field` and the `Field` component)
- `client/src/pages/AuthPage.test.tsx`

## Out of scope

- Password strength meters, the show/hide password button and the email field.
- Server changes.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- `Field` builds `aria-describedby` from one note id today. `aria-describedby` accepts several ids separated by spaces.
- In tests, `fireEvent.keyDown(input, { key: 'A', modifierCapsLock: true })` from `@testing-library/react` makes `getModifierState('CapsLock')` return true in jsdom; send another key event with `modifierCapsLock: false` to turn it off.
- `text-muted` or `text-danger` from the theme are good colour choices for the warning.
