---
title: "Add an Open Library book search tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

When asked "Who wrote this book?" or "What else did this author write?", the model can mix up titles and dates. A catalogue search gives real records.

## What to build

Add a `book_search` tool that searches Open Library and returns up to 5 matching books with their authors, first publication year and link.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `book_search`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example written as `e.g. The White Tiger`.
- [ ] The query is trimmed and must be 1–100 characters.
- [ ] It calls `https://openlibrary.org/search.json` with `q`, `limit=5` and `fields=key,title,author_name,first_publish_year`, built with `URLSearchParams`. It needs no API key, uses `AbortSignal.timeout(10_000)`, checks `res.ok`, and throws a clear `Error` on failure.
- [ ] It returns one line per book, e.g. `The White Tiger by Aravind Adiga (2008): https://openlibrary.org/works/OL…W`, and returns `No books found for "{query}".` when there are no results.
- [ ] `server/src/tools/bookSearch.test.ts` calls `.invoke()` with `fetch` mocked and covers results, a book with no author or year, no results, the request URL and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/bookSearch.ts`
- `server/src/tools/bookSearch.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Book covers, editions, ISBN lookups, borrowing and reviews.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Open Library's search API is free, needs no key and works from India. Try `https://openlibrary.org/search.json?q=dune&limit=2&fields=key,title,author_name,first_publish_year`. Results are in `docs`; `key` looks like `/works/OL893415W`.
- `author_name` and `first_publish_year` are missing for some books, so make them optional.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
