# Forecast archive

Storm Watch keeps each public forecast issue so it can be scored later. Before this, every 15-minute Pages run
overwrote `site/data/comparison-latest.json`, and CNRFC river forecasts were only read live in the browser, so
nothing could be checked against what happened.

## What is saved, and where

The `archive-forecasts` job in `.github/workflows/pages.yml` runs after each Pages deploy on `main` and writes to
the `forecast-archive` branch (created on its first run). It is the only job with `contents: write`.

| Path on forecast-archive | One line per | Source |
| --- | --- | --- |
| `rivers/YYYY/YYYY-MM-DD.jsonl` | CNRFC stage and flow forecast issue per gauge | NWPS `/gauges/{id}/stageflow` for the river watchlist; gauges without a forecast are skipped |
| `rain/YYYY/YYYY-MM-DD.jsonl` | Rain forecast issue per comparison point and source (NWS grid, HRRR, GFS) | The published `comparison-latest.json` |
| `verified/rivers/YYYY/YYYY-MM-DD.jsonl` | River issue matched to observed stage, once the gauge has reported past its last forecast hour | NWPS observed stage |
| `scores/rivers.json` | Summary by gauge and lead time (0-24 h to 96-120 h) | Rebuilt each run from `verified/` |
| `cnrfc-qpf/YYYY/YYYY-MM-DD.jsonl` | CNRFC 6-hour rain forecast (QPF) issue per point or basin | Iowa Environmental Mesonet copy of CNRFC `QPSRSA` (Fresno airport row `FAT`) and `HD0RSA` (Tulare and San Joaquin basins); `scripts/archive-cnrfc-qpf.mjs` |
| `scores/fat-qpf.json`, `scores/fat-qpf.md` | Track record of CNRFC's Fresno airport rain forecast, days 1 to 3 | Rebuilt about daily by `scripts/score-rain-forecasts.mjs` against FAT hourly rain reports |

Files are named by the UTC day the forecast was issued. An issue already in its file is skipped, so the 15-minute
runs add only new issues. Times are stored once (`t0`) with minute offsets to keep the files small. The record
format is in `scripts/lib/forecast-archive.mjs`.

Scores are reference only, with no effect on alerts, thresholds or rankings. A lead-time bucket is marked
`enough` at 10 issues. Rain scoring against MRMS is not built yet; the rain archive is what makes it possible.

## CNRFC rain forecasts and the Fresno airport score

Unlike NWPS, the Iowa Environmental Mesonet keeps CNRFC's text products for years, so past seasons can be filled in.
Each run saves the latest issues and backfills up to four wet-season months (October to April, since October 2022)
not yet listed in `cnrfc-qpf/backfilled.json`, so the backfill finishes over the first few hours of runs.

The score uses the first CNRFC issue each day made between 12Z and 18Z; days 1 to 3 are the 12Z-to-12Z windows it
covers. Observed rain is FAT's routine hourly METAR total from the Iowa Environmental Mesonet, trace counted as zero,
and a day needs at least 20 hourly reports. First result (October 2022 to 13 December 2026, run locally):

| Lead | Rain days (0.10 in+) seen | Caught | Missed | False alarms | Forecast total vs seen |
| --- | --- | --- | --- | --- | --- |
| Day 1 | 109 | 105 | 4 | 40 | 1.36x |
| Day 2 | 109 | 103 | 6 | 40 | 1.36x |
| Day 3 | 109 | 94 | 15 | 53 | 1.45x |

It is one valley-floor gauge, not the foothills or the Sierra, and a forecast for the area around a point catches
showers the gauge misses, so some over-forecast is expected.

## Rollback

Delete the `archive-forecasts` job (or only its CNRFC and scoring steps). The branch can stay as a record or be deleted; `scripts/build-forecast-history.mjs` reads its last few days for [what changed](forecast-changes.md), which then keeps its last published copy and says so under Coverage.
