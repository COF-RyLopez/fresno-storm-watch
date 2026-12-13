# Forecast scoring

Goal: show how far each forecast for Fresno can be trusted, by scoring past forecasts against what the gauges recorded.
Nothing here changes Command yet. This step only keeps the forecasts, which public services do not keep for us, and
scores the one forecast with years of history: CNRFC's rain forecast for Fresno airport.

## What is kept

`.github/workflows/forecast-archive.yml` runs hourly on main and appends new forecast issues to the
`forecast-archive` branch (repeats skipped), one JSON record per line, in `<kind>/<YYYY-MM>.ndjson` by issue month (UTC):

| Kind | Source | Notes |
|---|---|---|
| `river` | NWPS `/gauges/{id}/stageflow` forecast | CNRFC stage and flow forecasts. Only GVAC1, SJMC1, JAMC1, LTDC1 and MLPC1 publish one (checked 2026-12-12). NWPS serves only the latest issue. |
| `rain-point` | Published `comparison-latest.json` | NWS Hanford grid, HRRR and GFS rain at the 7 comparison points. One issue per source and point per 6-hour UTC block, periods ending within 72 hours. |
| `cnrfc-qpf` | Iowa Environmental Mesonet AFOS archive | CNRFC 6-hour QPF: `QPSRSA` row `FAT` (Fresno airport point) and `HD0RSA` Tulare and San Joaquin basins. |

Expected growth is roughly 20 to 30 MB a year. On its first run the workflow creates the branch and backfills
`cnrfc-qpf` for the wet seasons (October to April) since October 2022. A manual run can backfill other months.

## Fresno airport rain score

`scripts/score-rain-forecasts.mjs` (about once a day) writes `scores/fat-qpf.json` and `scores/fat-qpf.md` on the
archive branch. Forecast: the first CNRFC issue each day made between 12Z and 18Z; days 1 to 3 are the 12Z-to-12Z
windows it covers (day 1 starts about two hours before the issue). Observed: FAT routine hourly METAR rain from
the Iowa Environmental Mesonet, trace counted as zero, and a day needs at least 20 hourly reports.

First result (wet seasons 2022-10 to 2026-12-12, checked 2026-12-13):

| Lead | Rain days (0.10 in+) seen | Caught | Missed | False alarms | Forecast total vs seen |
|---|---|---|---|---|---|
| Day 1 | 109 | 105 | 4 | 40 | 1.36x |
| Day 2 | 109 | 103 | 6 | 40 | 1.36x |
| Day 3 | 109 | 94 | 15 | 53 | 1.45x |

CNRFC rarely misses a rain day at the airport, but about a third of its forecast rain days stay dry or under a
tenth of an inch, and it forecasts about 35 to 45 percent more rain than the airport records. Part of that is
expected: a forecast for the area around a point catches showers the gauge misses. It is one valley-floor gauge,
not the foothills or the Sierra.

## Next steps

1. Score `river` forecasts once a storm or two is archived: peak stage and flow error, peak timing, and whether the
   forecast beat a "no change" baseline. Regulated reaches below Friant and Pine Flat mostly reflect scheduled releases;
   Little Dry Creek and Mill Creek are the truer tests.
2. Score `rain-point` NWS, HRRR and GFS rain against MRMS at each point.
3. Show a one-line track record in Command (reference only, with sample size and date) once there are enough cases.
