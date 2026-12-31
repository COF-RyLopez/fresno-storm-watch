# Mill Creek flood areas (trial estimate)

The **Mill Creek flood areas** layer in Command's Map key shows which ground floods near Wonder Valley at five creek flows. It is a
trial model result: not a forecast, an evacuation map or current flooding. It never shows depths, because those have not been confirmed.

- **Stretch:** about three miles, ending just above the Mill Creek near Piedra gauge (MLPC1). The Kings River is not modeled.
- **Model:** [TRITON](https://triton.ornl.gov/), a 2D flood model, on a 4 m grid. Each run covers 3 hours: the flow builds over the first
  hour, then holds steady. Over the last 15 minutes the mapped area grew by half an acre at 4,000 cfs and by less at the larger flows.
- **Ground:** USGS 1 m elevation (CA_SierraNevada_B22), flown June to September 2022.
- **Buildings:** Overture footprints, counted when at least half the footprint is inside the area.
- **File:** `scripts/build-mill-creek-flood-areas.py` wrote `site/data/mill-creek-flood-areas.json` once. It leaves out water shallower
  than 4 inches (10 cm). Nothing updates it on a schedule.

| Flow (cfs) | Acres | Buildings | For comparison |
| --- | --- | --- | --- |
| 4,000 | 197 | 0 | below the 10% yearly flow |
| 7,000 | 271 | 7 | 10% yearly flow (7,050) |
| 12,300 | 360 | 18 | 4% yearly flow (12,100); low estimate for March 10, 2023 |
| 18,500 | 424 | 34 | between 2% (16,600) and 1%; high estimate for March 10, 2023 |
| 21,400 | 444 | 39 | 1% yearly flow (21,400) |

Yearly odds are USGS estimates for gauge 11221700, published in 2012.

## Checks against March 2023

- 99% of the ground stripped of plants between satellite images of March 7 and 17 is inside the modeled water.
- A house where people were rescued by boat is surrounded by water in the model about two hours before the rescue.
- Water levels average about 0.4 ft above FEMA's at 14 cross sections, and up to 2.7 ft above. The flow behind FEMA's levels is not known.
- The model floods about 12 buildings at a resort where 2 were reported. Its 20,000 sandbags are not in the model.

## Why no single size is matched to the gauge

The gauge feed reported 18,300 cfs at 10.27 ft on March 10, 2023, but the published rating gives about 12,300 cfs at that height. The model
also runs 1 to 3.6 ft high at the gauge, whose own elevation is only inferred. So the key says which two sizes the river forecast's
highest flow falls between and leaves the choice to the reader. The day before three 2023 peaks, the forecast was 8,100, 17,900 and
13,400 cfs, and the feed then showed 12,300, 18,300 and 4,100 cfs. A forecast issued more than 36 hours ago is not compared.

A surveyed gauge elevation and the current rating would be needed before showing depths.

## Limits

The ground predates March 2023, when the creek cut a second channel. Bridges, sandbags, erosion and side creeks are left out.
Ground outside the color can still flood.
