---
title: "Add a pure-code date difference tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

"How many days until my exam?" and "What weekday was 15 August 1947?" are easy to get wrong in your head, and models get them wrong too. Exact date arithmetic is simple to code.

## What to build

Add a `date_difference` tool that takes two calendar dates and returns the number of days between them, the same span in weeks and days, and the weekday of each date.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `date_difference`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example (`e.g. 2026-01-26`).
- [ ] `from` and `to` must be `YYYY-MM-DD` strings for real dates between 1900-01-01 and 2100-12-31; `2026-02-30` and `2026-13-01` are rejected with a clear error.
- [ ] It counts whole days in UTC, so daylight-saving changes never add or lose a day, and works when `to` is before `from`.
- [ ] It returns one short line, e.g. `2026-01-26 (Monday) to 2026-08-15 (Saturday) is 201 days, or 28 weeks and 5 days.` If `to` is earlier, the line says the second date is that many days before the first.
- [ ] `server/src/tools/dateDifference.test.ts` calls `.invoke()` and covers the example above, a leap year (`2024-02-28` to `2024-03-01` is 2 days), the same date (0 days), reversed dates and an invalid date. It makes no network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/dateDifference.ts`
- `server/src/tools/dateDifference.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Times of day, time zones (the time-zone converter covers those), working days, holidays and month/year breakdowns.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- This tool needs no network call, so it has no `fetch` and no timeout.
- `Date.UTC(year, month - 1, day)` gives a UTC timestamp. Build the date, then check that `getUTCFullYear()`, `getUTCMonth()` and `getUTCDate()` match the input, because JavaScript quietly rolls 30 February into March.
- Divide the difference by `86_400_000` (milliseconds per day). Format weekdays with `toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })`.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
