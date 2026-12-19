---
title: "Add an air quality tool"
labels:
  - "area: tools"
  - "good first issue"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Air quality in Indian cities changes by the hour, and people ask whether it is safe to go outside. Only a live lookup can answer that.

## What to build

Add an `air_quality` tool that takes a place name, finds it, and returns the current US AQI with its category, PM2.5 and PM10.

## Acceptance criteria

- [ ] The tool follows every rule in "Adding a tool" in `AGENTS.md`: one camelCase file with a default-exported `tool()`, the name `air_quality`, a description of at least 20 characters saying when to use it, and a `z.object` schema where every field's `.describe()` text has an example written as `e.g. Delhi`.
- [ ] It geocodes the place with Open-Meteo's geocoding API, then calls Open-Meteo's air-quality API for `current=us_aqi,pm2_5,pm10`. Both calls need no API key, use `AbortSignal.timeout(10_000)` and check `res.ok`.
- [ ] An unknown place throws `Could not find a place called "{place}".`; other failures throw a clear `Error`.
- [ ] It returns one short line, e.g. `Delhi, India: US AQI 245 (very unhealthy), PM2.5 105.7 μg/m³, PM10 108 μg/m³`. The category follows the US AQI bands: 0–50 good, 51–100 moderate, 101–150 unhealthy for sensitive groups, 151–200 unhealthy, 201–300 very unhealthy, 301 and above hazardous.
- [ ] `server/src/tools/airQuality.test.ts` calls `.invoke()` with `fetch` mocked and covers a found place, a band boundary (for example 100 and 101), an unknown place (one `fetch` call only) and a failed air-quality response; no test makes a network call.
- [ ] Exactly one alphabetized export is added to `server/src/tools/index.tools.ts`, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/tools/airQuality.ts`
- `server/src/tools/airQuality.test.ts`
- `server/src/tools/index.tools.ts`

## Out of scope

- Forecasts, other pollutants, the Indian AQI scale and health advice.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Both APIs are free, need no key and work from India: `https://geocoding-api.open-meteo.com/v1/search?name=Delhi&count=1` (use `results[0]`: `name`, `country`, `latitude`, `longitude`) and `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=28.65&longitude=77.23&current=us_aqi,pm2_5,pm10`.
- Build query strings with `URLSearchParams`. Keep everything in this one file; do not import from another tool, even one that also geocodes.
- In tests, use `mockResolvedValueOnce` twice: the first call returns the geocoding result and the second the air-quality result.
- **Shared-file collision:** all 14 wave-2 tool issues add a line to `server/src/tools/index.tools.ts`. Keep every contributor's export and sort the lines alphabetically when resolving a merge conflict.
