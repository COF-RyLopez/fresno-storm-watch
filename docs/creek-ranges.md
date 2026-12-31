# CNRFC model run ranges for Fresno creeks

The main CNRFC forecast is one line. CNRFC also runs its river model about 44 times, once for each of a set of possible weather
outcomes (the HEFS ensemble). Command shows the level that only about 1 in 10 of those runs peak above, next to the main forecast.

## Creeks

Mill Creek near Piedra (MLPC1), Little Dry Creek (LTDC1), Los Gatos Creek near Coalinga (LGCC1), Warthan Creek (WARC1), Los Gatos Creek
at El Dorado Avenue (LGAC1) and Panoche Creek at I-5 (PNEC1). CNRFC labels these points unofficial. The list is in
`site/lib/creek-range-model.js`.

LGAC1 has a forecast and no gauge readings. `forecastOnly` in `river-watchlist.json` keeps it from being reported as a broken gauge.
Its map card is dashed and shows the forecast high.

## Collection

`scripts/collect-creek-ranges.mjs` runs with each scheduled Pages build. CNRFC posts one zipped CSV per river group and run, usually the
4 AM Pacific run at about 10 AM. The job asks for headers first and downloads a file only when it is new or changed.

- Each run's highest flow over the 5 days after the run time is kept. The runs are sorted, and the 1 in 2, 1 in 4 and 1 in 10 levels taken.
- Heights come from the NWPS rating table. Above the top of the table no height is given (Mill Creek's table ends near 12,300 cfs).
- For a creek with a published action stage, the job counts how many runs reach it. The Creeks card shows the count from 1 in 10 up ([creeks-layer.md](creeks-layer.md)).
- If a check fails, the last good runs stay with their own time. Command drops them once the run is 36 hours old.

## Limits

- Display only. Ranges never change a creek's status, its place in the list, or an alert.
- The spread covers weather uncertainty, not errors in the river model. "1 in 10 runs" is not a measured 1 in 10 chance: in a check of 93
  daily Mill Creek forecasts from December 24, 2022 to March 31, 2023, the creek went above the 1 in 10 level on 20% of days, from a few storms.
- The main forecast can be higher than most runs. Details says so when it is.
