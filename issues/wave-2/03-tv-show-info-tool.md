---
title: "Add a TV show information tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Questions like "Is this show still running?" or "When did it start?" have answers that change over time. A lookup keeps them current.

## What to build

Add a `tv_show_info` tool that takes a show name and returns the best match's name, premiere date, status, genres, network, rating and a short summary.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `tv_show_info`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example written as `e.g. Panchayat`.
- [ ] The show name is trimmed and must be 1–100 characters; it is URL-encoded in the request.
- [ ] It calls `https://api.tvmaze.com/singlesearch/shows?q={name}` with no API key, uses `AbortSignal.timeout(10_000)`, and checks `res.ok`. A 404 throws `No TV show found for "{name}".`; other failures throw a clear `Error`.
- [ ] It returns a few short lines with only the name, premiere date, status, genres, network or web channel, average rating (when present), and the summary with HTML tags removed and cut to at most 300 characters.
- [ ] `server/src/tools/tvShowInfo.test.ts` calls `.invoke()` with `fetch` mocked and covers a match, a show with no rating or network, HTML removal, a 404 and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/tvShowInfo.ts`
- `server/src/tools/tvShowInfo.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Episode lists, cast, schedules, images and multiple search results.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- TVMaze is free, needs no key and works from India. Try `https://api.tvmaze.com/singlesearch/shows?q=friends`. Useful fields: `name`, `premiered`, `status`, `genres`, `rating.average`, `network.name`, `webChannel.name` and `summary`. No match returns HTTP 404 with the body `null`.
- `rating.average`, `network` and `webChannel` can be `null`; make them nullable in your zod schema.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
