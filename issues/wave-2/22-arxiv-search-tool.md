---
title: "Add an arXiv paper search tool"
labels:
  - "area: tools"
  - "level: medium"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Students ask for papers on a topic, and models invent titles and authors. arXiv's public API returns real papers, but in Atom XML instead of JSON, which makes this a medium issue.

## What to build

Add an `arxiv_search` tool that searches arXiv by keyword and returns up to 5 papers with title, first authors, publication date and abstract link. Parse the XML without adding a dependency.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `arxiv_search`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example (`e.g. transformer`, `e.g. 3`).
- [ ] `query` is trimmed and must be a single keyword of 2–80 letters or digits. `maxResults` is an optional integer from 1 to 5, defaulting to 3.
- [ ] It calls `https://export.arxiv.org/api/query` with `search_query=all:{query}`, `start=0` and `max_results`, built with `URLSearchParams`. It needs no API key, uses `AbortSignal.timeout(10_000)`, checks `res.ok`, and throws a clear `Error` on failure.
- [ ] It reads each `<entry>`: `title`, the first three `<author><name>` values (adding `et al.` when there are more), the `published` date as `YYYY-MM-DD`, and the `id` link. Whitespace is collapsed, and `&amp;`, `&lt;`, `&gt;`, `&quot;` and `&apos;` are decoded.
- [ ] It returns one line per paper, e.g. `PyramidTNT: Improved Transformer-in-Transformer Baselines with Pyramid Architecture by Kai Han, Jianyuan Guo, Yehui Tang et al. (2022-01-04): http://arxiv.org/abs/2201.00978v1`, or `No arXiv papers found for "{query}".` when there are no entries. The abstract text is not returned.
- [ ] No new dependency is added.
- [ ] `server/src/tools/arxivSearch.test.ts` calls `.invoke()` with `fetch` mocked returning small XML strings. It covers the request parameters, several entries, a title split across lines, entities, more than three authors, no entries and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/arxivSearch.ts`
- `server/src/tools/arxivSearch.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Phrase searches, downloading PDFs, summarizing abstracts, category filters, sorting options and paging.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- The arXiv API is free, needs no key and works from India. Try `https://export.arxiv.org/api/query?search_query=all:transformer&max_results=1` to see the XML. arXiv asks clients to wait about 3 seconds between calls, so don't call it in a loop.
- The feed has its own `<id>` and `<title>` before the first `<entry>`. Split on `<entry>` first, then read fields inside each entry.
- A small helper like `readTag(xml, 'title')` using `/<title>([\s\S]*?)<\/title>/` is enough. Use `matchAll` for authors.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
