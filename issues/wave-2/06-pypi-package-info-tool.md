---
title: "Add a PyPI package information tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Python package versions change every week, so the model's knowledge of the latest version and supported Python versions is often out of date.

## What to build

Add a `pypi_package_info` tool that takes a Python package name and returns its latest version, summary, required Python version and home page.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `pypi_package_info`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example written as `e.g. requests`.
- [ ] A package name must match `/^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/` and be at most 100 characters; anything else is rejected with a clear error before `fetch` is called.
- [ ] It calls `https://pypi.org/pypi/{name}/json` with no API key, uses `AbortSignal.timeout(10_000)`, and checks `res.ok`. A 404 throws `PyPI has no package named "{name}".`; other failures throw a clear `Error`.
- [ ] It returns a few short lines with only the name, latest version, summary, `requires_python` (or "not specified") and a home page URL when one exists.
- [ ] `server/src/tools/pypiPackageInfo.test.ts` calls `.invoke()` with `fetch` mocked and covers a found package, missing optional fields, an invalid name (no `fetch` call), a 404 and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/pypiPackageInfo.ts`
- `server/src/tools/pypiPackageInfo.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Download counts, vulnerabilities, dependency trees and version history.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- PyPI's JSON API is free, needs no key and works from India. Try `https://pypi.org/pypi/requests/json`. Read only `info.name`, `info.version`, `info.summary`, `info.requires_python`, `info.home_page` and `info.project_urls`; ignore the large `releases` object.
- `summary`, `requires_python`, `home_page` and `project_urls` can be `null` or empty.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
