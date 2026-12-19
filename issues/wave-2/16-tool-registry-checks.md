---
title: "Add registry tests for tool order and schema examples"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Reviewers check by hand that tool exports are alphabetized and that every schema field has an example. With many tool PRs in this wave, tests should catch both rules automatically.

## What to build

Add two tests to the existing tool registry test: one checks that `index.tools.ts` exports are sorted, the other checks that every schema field description contains an example.

## Acceptance criteria

- [ ] A test reads `server/src/tools/index.tools.ts`, collects the `default as name` export names in file order, and fails with a message naming the first out-of-order export when they aren't sorted alphabetically.
- [ ] A test checks every registered tool and fails with the tool and field name when a schema field's description is missing or lacks an example. Accept `e.g.`, `for example` and the `Example:` wording in `CONTRIBUTING.md` (case-insensitive).
- [ ] Both tests pass on the current tools, and each fails when you temporarily break the rule (describe how you checked this in the PR).
- [ ] A tool with no schema fields passes.
- [ ] Only `server/src/agent/toolRegistry.test.ts` changes; no tool, registry or production file is edited.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/agent/toolRegistry.test.ts`

## Out of scope

- Changing any tool, adding a lint rule and checking tool descriptions.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Read the file with `readFile(new URL('../tools/index.tools.ts', import.meta.url), 'utf8')` from `node:fs/promises`, then match `/default as (\w+)/g`.
- Compare with a sorted copy: `[...names].sort((a, b) => a.localeCompare(b))`.
- The file already has a test that reads `index.tools.ts` with `readFile`; reuse that approach.
- The server uses Zod 4. Narrow the schema to `z.ZodObject` before reading its `shape`. Check each field's `description` for an example marker followed by non-blank text.
- If other wave issues add tools before yours merges, they must keep passing. Rebase and re-run the tests before asking for review.
