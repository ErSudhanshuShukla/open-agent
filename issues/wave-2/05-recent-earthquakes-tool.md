---
title: "Add a recent earthquakes tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

After a tremor, people ask "Was that an earthquake? How strong was it?" Only live data can answer that.

## What to build

Add a `recent_earthquakes` tool that lists the strongest recent earthquakes from the USGS feed for the past day or week.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `recent_earthquakes`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example (`e.g. day`, `e.g. 4.5`).
- [ ] The schema has `period` as `z.enum(['day', 'week'])` and `minMagnitude` as `z.enum(['2.5', '4.5'])`, matching the USGS feed names.
- [ ] It calls `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/{minMagnitude}_{period}.geojson` with no API key, uses `AbortSignal.timeout(10_000)`, and checks `res.ok`; failures throw a clear `Error`.
- [ ] It returns at most 5 earthquakes, strongest first, one per line, e.g. `M4.9, 55 km ENE of Ossora, Russia, 16 Dec 2026 23:36 UTC`. An empty feed returns `No earthquakes of magnitude {minMagnitude} or more in the past {period}.`
- [ ] `server/src/tools/recentEarthquakes.test.ts` calls `.invoke()` with `fetch` mocked and covers sorting and the 5-item cap, an empty feed, the URL built from both inputs and a failed response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/recentEarthquakes.ts`
- `server/src/tools/recentEarthquakes.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Filtering by country or distance, maps, tsunami alerts and older history.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- The USGS GeoJSON feeds are free, need no key and work from India. Try `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson`. Each item in `features` has `properties.mag`, `properties.place` and `properties.time` (milliseconds since 1970, UTC).
- `mag` and `place` can be `null` for a few events; skip events without a magnitude.
- Format times in UTC (`timeZone: 'UTC'`) so tests give the same result on every computer.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
