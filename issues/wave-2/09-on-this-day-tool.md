---
title: "Add a Wikipedia on-this-day tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

"What happened on this day in history?" is a common question. The model often gets years wrong, while Wikipedia's on-this-day feed has sourced events.

## What to build

Add an `on_this_day` tool that takes a month and a day and returns up to 5 historical events from Wikipedia for that date.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `on_this_day`, a description of at least 20 characters saying when to use it (and that the model should call `current_time` first when the user says "today"), and a `z.object` schema where every field's `.describe()` text has an example (`e.g. 1`, `e.g. 26`).
- [ ] `month` is an integer 1–12 and `day` an integer 1–31, and the pair must be a real date in a leap year: 29 February is allowed, 30 February and 31 April are rejected before `fetch` is called.
- [ ] It calls `https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/{MM}/{DD}` with a zero-padded month and day and no API key, uses `AbortSignal.timeout(10_000)`, checks `res.ok`, and throws a clear `Error` on failure.
- [ ] It returns at most 5 events, newest year first, one per line as `{year}: {text}`, with each text cut to at most 200 characters.
- [ ] `server/src/tools/onThisDay.test.ts` calls `.invoke()` with `fetch` mocked and covers the zero-padded URL, sorting and the 5-event cap, an invalid date (no `fetch` call) and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/onThisDay.ts`
- `server/src/tools/onThisDay.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Births, deaths, holidays, other languages and images.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- The Wikimedia REST API is free, needs no key and works from India. Try `https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/01/26`. Each item in `events` has `year` and `text`.
- Wikimedia asks API clients to identify themselves. Send a `User-Agent` header such as `QuietChat/1.0 (class project)`; your tests should check the URL, not the header text.
- `String(month).padStart(2, '0')` gives `01`.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
