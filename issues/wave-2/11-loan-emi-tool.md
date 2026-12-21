---
title: "Add a pure-code loan EMI calculator tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

People ask "What will my monthly EMI be?" for education, bike and home loans. Models often get compound interest wrong, and the formula is simple to code exactly.

## What to build

Add a `loan_emi` tool that takes a loan amount, an annual interest rate and a number of months, and returns the monthly EMI, total payment and total interest in rupees.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `loan_emi`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example (`e.g. 1000000`, `e.g. 10.5`, `e.g. 60`).
- [ ] `principal` is a number greater than 0 and at most 10,000,000,000; `annualRatePercent` is from 0 to 50; `months` is an integer from 1 to 600.
- [ ] With monthly rate `r = annualRatePercent / 12 / 100`, the EMI is `P × r × (1 + r)^n / ((1 + r)^n − 1)`. When the rate is 0, the EMI is `P / n`.
- [ ] The EMI is rounded to paise, and the totals are computed from the rounded EMI. Amounts use Indian grouping, e.g. `EMI ₹21,247.04 per month for 60 months. Total payment ₹12,74,822.40, total interest ₹2,74,822.40.` for ₹10,00,000 at 10% for 60 months.
- [ ] `server/src/tools/loanEmi.test.ts` calls `.invoke()` and covers the example above, a 0% loan and out-of-range input. It makes no network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/loanEmi.ts`
- `server/src/tools/loanEmi.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Amortization tables, prepayments, processing fees and other currencies.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- This tool needs no network call, so it has no `fetch` and no timeout.
- `new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })` formats `1274822.4` as `₹12,74,822.40`.
- `Math.round(value * 100) / 100` rounds to paise.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
