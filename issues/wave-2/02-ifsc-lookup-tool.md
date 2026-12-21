---
title: "Add a bank IFSC code lookup tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Students and their families often need to check which bank branch an IFSC code belongs to before sending money. The model cannot know this without a lookup.

## What to build

Add an `ifsc_lookup` tool that takes an Indian IFSC code and returns the bank, branch, city and state.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `ifsc_lookup`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example written as `e.g. HDFC0000001`.
- [ ] Input is trimmed and uppercased, then must match 4 letters, a `0`, and 6 letters or digits (`/^[A-Z]{4}0[A-Z0-9]{6}$/`). Anything else is rejected with a clear error before `fetch` is called.
- [ ] It calls `https://ifsc.razorpay.com/{IFSC}` with no API key, uses `AbortSignal.timeout(10_000)`, and checks `res.ok`. A 404 throws `No bank branch found for IFSC {code}.`; other failures throw a clear `Error`.
- [ ] It returns one short line, e.g. `HDFC Bank, TULSIANI CHMBRS - NARIMAN PT, GREATER MUMBAI, MAHARASHTRA (HDFC0000001)`. It never returns phone numbers or the raw response.
- [ ] `server/src/tools/ifscLookup.test.ts` calls `.invoke()` with `fetch` mocked and covers a found code, lowercase input, an invalid code (no `fetch` call), a 404 and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/ifscLookup.ts`
- `server/src/tools/ifscLookup.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Searching branches by bank or city, MICR or SWIFT codes, and anything about accounts or payments.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Razorpay's IFSC API is free, needs no key and works from India. Successful responses use upper-case keys such as `BANK`, `BRANCH`, `CITY`, `STATE` and `IFSC`; a missing code returns HTTP 404 with the body `"Not Found"`. Try `https://ifsc.razorpay.com/HDFC0000001`.
- Validate only the fields you return with `z.object`; the response has many more.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
