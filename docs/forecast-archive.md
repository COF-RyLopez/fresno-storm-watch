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

Files are named by the UTC day the forecast was issued. An issue already in its file is skipped, so the 15-minute
runs add only new issues. Times are stored once (`t0`) with minute offsets to keep the files small. The record
format is in `scripts/lib/forecast-archive.mjs`.

Scores are reference only, with no effect on alerts, thresholds or rankings. A lead-time bucket is marked
`enough` at 10 issues. Rain scoring against MRMS is not built yet; the rain archive is what makes it possible.

## Rollback

Delete the `archive-forecasts` job. The branch can stay as a record or be deleted; nothing on `main` reads it yet.
