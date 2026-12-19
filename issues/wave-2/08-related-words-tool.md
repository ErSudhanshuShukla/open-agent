---
title: "Add a rhymes and synonyms tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Language models are weak at rhymes because they see tokens, not sounds. A word database gives better rhymes, synonyms and related words for writing help.

## What to build

Add a `related_words` tool that takes a word and a relation (`rhymes`, `synonyms` or `similar`) and returns up to 10 matching words from Datamuse.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `related_words`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example (`e.g. happy`, `e.g. rhymes`).
- [ ] `word` is trimmed and must be 1–50 letters, spaces, apostrophes or hyphens. `relation` is `z.enum(['rhymes', 'synonyms', 'similar'])`.
- [ ] It calls `https://api.datamuse.com/words` with `rel_rhy`, `rel_syn` or `ml` (one per relation) and `max=10`, built with `URLSearchParams`. It needs no API key, uses `AbortSignal.timeout(10_000)`, checks `res.ok`, and throws a clear `Error` on failure.
- [ ] It returns one line naming the requested relation and word. For example, `Rhymes for "cat": flat, brat, hat` or `No synonyms found for "xyz".` when a synonym search is empty.
- [ ] `server/src/tools/relatedWords.test.ts` calls `.invoke()` with `fetch` mocked and covers each relation's query parameter, an empty list, invalid input (no `fetch` call) and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/relatedWords.ts`
- `server/src/tools/relatedWords.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Definitions (the dictionary tool covers those), spelling suggestions and languages other than English.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Datamuse is free, needs no key and works from India. Try `https://api.datamuse.com/words?rel_rhy=cat&max=3`. It returns an array of `{ "word": "...", "score": 123 }`.
- A small object that maps each relation to its query parameter keeps the code short.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
