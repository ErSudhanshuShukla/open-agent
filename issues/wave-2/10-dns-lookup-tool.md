---
title: "Add a DNS lookup tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

When someone asks "Where does this domain point?" or "Which mail server does this domain use?", the answer is in DNS, and the model can't see DNS without a tool.

## What to build

Add a `dns_lookup` tool that takes a domain and a record type and returns the matching DNS records from Google Public DNS's JSON API.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `dns_lookup`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example (`e.g. example.com`, `e.g. MX`).
- [ ] `domain` is trimmed, lowercased, at most 253 characters, and made of dot-separated labels of letters, digits and hyphens. `type` is `z.enum(['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'])`. Invalid input is rejected before `fetch` is called.
- [ ] It calls `https://dns.google/resolve` with `name` and `type`, built with `URLSearchParams`, with no API key. It uses `AbortSignal.timeout(10_000)`, checks `res.ok`, and throws a clear `Error` on failure.
- [ ] `Status` 3 throws `The domain {domain} does not exist.` When there is no `Answer`, it returns `No {type} records for {domain}.` Otherwise it returns at most 10 records, one per line, e.g. `MX example.com: 0 . (TTL 300s)`.
- [ ] `server/src/tools/dnsLookup.test.ts` calls `.invoke()` with `fetch` mocked and covers records, no answer, a non-existent domain, an invalid domain (no `fetch` call) and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/dnsLookup.ts`
- `server/src/tools/dnsLookup.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Reverse lookups, DNSSEC details, choosing a resolver and WHOIS data.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Google Public DNS's JSON API is free, needs no key and works from India. Try `https://dns.google/resolve?name=example.com&type=A`. `Status` 0 means success and 3 means the name doesn't exist; records are in `Answer` as `{ name, type, TTL, data }`. `name` ends with a dot (`example.com.`) and `type` is a number (15 for MX), so print the type you asked for.
- Use the JSON API with `fetch`, not `node:dns`, so the test can mock `fetch` as the tool rules require.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
