# Ground saturation

Command's **Ground soaked?** card shows how wet the top 16 inches (40 cm) of soil are, how that is changing, and where heavy rain is
forecast to fall on ground that is already wet. It is a reason to look closer at a place, not a flood forecast.

- **Ground:** [NOAA National Water Model](https://water.noaa.gov/about/nwm) v3.0, hourly, 1 km, no account needed. The days ahead come
  from the run driven by the National Blend of Models. All of it is a model; no soil sensors are involved.
- **Rain:** Weather Prediction Center six-hour rain grids, 2.5 km.
- **Live files:** `scripts/collect-soil-saturation.py` runs with every Pages deploy.
- **Winter comparison:** `scripts/soil-saturation-normal.png`, built once by `scripts/build-soil-saturation-normal.py`.

## What the colors mean

Percent full alone misleads, because soils differ. Fresno's cells stay near 80% even in October. So the map compares each spot with
itself on 918 sampled days, every fifth day from November through March, 1993-94 to 2022-23. The dark blues are its wettest
quarter and wettest tenth of winter days.

**Rain on wet ground** marks at least 1 inch of forecast rain in 24 hours, within five days, on ground forecast to be in its wettest quarter
just before that rain. Red is 2 inches or more. The rain amounts include water that falls as snow in the high Sierra.

## Why flash flood guidance is not used

NWS flash flood guidance is described as changing with soil moisture. For this area it does not. The archived grids were the same
on every one of 140 days checked from December 2022 through April 2023, in dry spells and after floods. Files sampled from 2019 to 2026
show the table edited now and then, last between July and November 2024, but not following the seasons. The Fresno value was 1.77 inches
in six hours in all six December 2026 files checked. Used alone on day-ahead forecasts for the 2023 storms, today's table would have caught 6% of the reports below.

## Check against winter 2022-23

Los Gatos Creek near Coalinga (USGS 11224500) shows what the ground does to the same rain. Levels are from the model version of the time:

| Storm | Rain | Ground before | Peak flow |
|---|---|---|---|
| December 2, 2022 | 2.4 in | 42% full | 0 cfs |
| December 11, 2022 | 2.3 in | 54% full | 66 cfs |
| March 10, 2023 | 2.5 in | 69% full | 569 cfs |

The flag rule was replayed for December 25, 2022 to April 2, 2023 at places within 6 km of any of 365 NWS flood, mud and rock slide reports
in and around Fresno County. The table gives how often a place had a report that day:

| Forecast rain in 24 hours | Ground in its wettest quarter | Drier ground |
|---|---|---|
| 1 inch or more, forecast the day before | 16% | 5% |
| 2 inches or more, forecast the day before | 30% | 3% |
| 1 inch or more, forecast five days before | 18% | 4% |

The rule caught 63% of place-days with a report from day-ahead forecasts, and 56% from five-day forecasts. Under 1 inch of rain, wetter
ground made little difference.

Limits of this check:

- One winter, and the thresholds were chosen on that same winter.
- The reports come mostly from roads, so remote places are under-counted.
- In 2023 the model was version 2.1. Its levels were converted to version 3.0 using the dates that both cover (typical error 2 points).
- The replay used the model's estimate of the ground on the day, not its forecast of it. In 16 five-day ground forecasts from November and
  December 2026, one missed a soaking (8% of the county forecast in its wettest quarter, 22% estimated afterward).
- No study of the model's accuracy on irrigated Valley farmland was found.
