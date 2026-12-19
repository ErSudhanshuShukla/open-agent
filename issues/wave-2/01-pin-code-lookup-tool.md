---
title: "Add an Indian PIN code lookup tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

People often ask which area or state a PIN code belongs to. The model guesses these, and the guesses are often wrong. A lookup gives the real post offices.

## What to build

Add a `postal_code_lookup` tool that takes a 6-digit Indian PIN code and returns its state and the post offices that use it.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `postal_code_lookup`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example written as `e.g. 110001`.
- [ ] A PIN code must be exactly 6 digits and must not start with 0; anything else is rejected with a clear error before `fetch` is called.
- [ ] It calls `https://api.zippopotam.us/in/{pin}` with no API key, uses `AbortSignal.timeout(10_000)`, and checks `res.ok`. A 404 throws `No places found for PIN code {pin}.`; other failures throw a clear `Error`.
- [ ] It returns one short line with at most 5 place names and a count of any others, never the raw response. For a mock with 7 places: `110001, New Delhi (DL): Janpath, Rail Bhawan, Connaught Place, Sansadiya Soudha, Sectt North and 2 more`.
- [ ] `server/src/tools/postalCodeLookup.test.ts` calls `.invoke()` with `fetch` mocked and covers a found PIN, an invalid PIN (no `fetch` call), a 404 and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/postalCodeLookup.ts`
- `server/src/tools/postalCodeLookup.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Searching by place name, other countries, maps or distances.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Zippopotam.us is free, needs no key and works from India. Its JSON keys contain spaces (`"post code"`, `"place name"`, `"state abbreviation"`), so validate the response with a `z.object` that uses quoted keys. Try `https://api.zippopotam.us/in/110001` in your browser.
- Copy the structure of `server/src/tools/ipCountry.ts` and its test.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
