---
title: "Add an RDAP domain registration lookup tool"
labels:
  - "area: tools"
  - "level: medium"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

"When does this domain expire?" and "Who is the registrar?" need registry data. RDAP is the modern JSON replacement for WHOIS, but its nested format and privacy rules make this a medium issue.

## What to build

Add a `domain_lookup` tool that looks up a domain through RDAP. It returns the registration date, expiry date, registrar, status and nameservers, and never any personal contact data.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `domain_lookup`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example (`e.g. example.com`).
- [ ] `domain` is trimmed and lowercased. It must be a registrable-looking name, with dot-separated labels of letters, digits and hyphens, a top-level domain of at least two letters, and at most 253 characters. URLs, IP addresses and invalid names are rejected before `fetch` is called.
- [ ] It calls `https://rdap.org/domain/{domain}` with no API key, follows redirects, uses `AbortSignal.timeout(10_000)` and checks `res.ok`. A 404 throws `No RDAP record found for {domain}.`, a 429 throws a clear "try again later" error, and other failures throw a clear `Error`.
- [ ] It returns one short block with the registration date, expiry date (both as `YYYY-MM-DD` from `events`), registrar name, `status` values and up to 4 lowercased nameservers. Missing fields are shown as `unknown`.
- [ ] It never returns registrant, administrative, technical or billing contact details, even if the response includes them. Only an entity with the `registrar` role is read.
- [ ] `server/src/tools/domainLookup.test.ts` calls `.invoke()` with `fetch` mocked and covers a full record, a record whose contacts include a name and email (which must not appear in the output), missing events, 404, 429 and invalid input; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/domainLookup.ts`
- `server/src/tools/domainLookup.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- IP and ASN lookups, domain availability or pricing, WHOIS over port 43 and DNS records (the DNS lookup issue covers those).
- This issue is independent; do not make it depend on another wave issue.

## Hints

- rdap.org is a free, keyless bootstrap service that works from India. It redirects to the right registry, e.g. `.in` to NIXI and `.com` to Verisign, and `fetch` follows redirects by default. Try `https://rdap.org/domain/example.com` and `https://rdap.org/domain/google.in`. Some top-level domains have no RDAP server and return 404. rdap.org also rate-limits bursts with 429.
- Dates are in `events` as `{ eventAction: 'registration' | 'expiration' | …, eventDate }`.
- The registrar name is in the entity whose `roles` include `registrar`, inside `vcardArray[1]`. Find the entry whose first item is `fn`; its fourth item is the name.
- Nameservers are in `nameservers[].ldhName`; some registries return them in capitals.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
