# Burn scars that need watching

A burn scar appears in Command by itself, and only when it matters. There is no burn scar button.
It uses the shared cards, list and panel in `docs/watch-areas.md`.

**When a scar appears**
- A Flash Flood Warning (or Flash Flood Statement, or Debris Flow Warning) covers any part of it (one with no map area yet cannot raise a scar, but it is listed by itself and named in every report), or
- the forecast reaches the USGS limit in at least 5% of its rated drainages (our level **High**), or
- within three days, an inch or more of rain in a day is forecast on soaked ground over at least half its drainages (our level **Raised**).

The 5% is our own choice, not a USGS or NWS rule. A handful of drainages comes and goes between hourly model runs. The first test, on
December 30, 2026, gave Garnet 122 of 522 (shown), Basin 1 of 167 and Salt 2 of 164 (not shown). It is one evening of one storm: check it
against what really happened, and change it if it is wrong.

**The limits.** `site/data/burn-scars.json` holds the USGS postfire debris-flow assessments for Garnet 2025, Basin 2024 and Salt 2025, made
once by `scripts/build-burn-scars.py`. Each small drainage keeps the rain in one hour that gave a debris flow a 50% chance. Boone 2024 and
older fires have no USGS assessment we could find, so they never appear.

**The forecast.** `scripts/collect-burn-scars.py` runs with each site update and writes `burn-scars-latest.json`. It uses NOAA's HRRR model:
the newest run for 18 hours, then the newest 48-hour run, one 3 km cell per drainage. Hourly snow (as water) is subtracted.
`site/lib/burn-scar-watch.js` turns it into the short text: the first stretch of hours with at least 5% of drainages at
their limit (lulls of up to six hours are bridged), and the worst hour. A forecast more than six hours
old is ignored, and the list then says the scars could not be checked. Rain so far comes from the MRMS radar totals of the same site update.

**Raised: rain on soaked ground.** On December 30, 2026 the public NWS briefing rated the Sierra at its highest level for two days and named burn
scars, while no forecast hour on the second day came near a USGS limit, so the card showed nothing for it. `scripts/collect-soil-saturation.py` now
judges each scar by the rule in `docs/soil-saturation.md`, one day at a time (12 to 12 UTC). `collect-burn-scars.py` copies the result in as
`wetGround`. That rule was tested on one winter of reports across the county, not on burn scars; the "half the drainages" share is our own choice.

**The NWS rating comes first.** The panel shows four days of the regional risk table in the NWS's public briefing PDF, read by
`scripts/render-briefing.py` (Sierra for Garnet and Basin, San Joaquin Valley and Coastal Range for Salt), then our own level, then one
sentence where they differ. The NWS table covers every hazard, not only mudslides. If any near day or label cannot be read, or the
briefing is over 30 hours old, the panel says so and shows no rating. A day we could not check says "No data", never "Low".
Only public products belong here. Nothing sent to partners by email may be used without NWS or County approval.

The agency emails and PDFs state the same rating in one sentence with its issue time, or say that it could not be read. The headline shows it when it is Major or Extreme.

**Keeping score.** `scripts/archive-burn-scars.mjs` saves our levels beside the public rating to `burn-scars/` on the forecast-archive branch
whenever they change, so they can be compared later with what happened.

**Alerts by email**: `docs/burn-scar-alerts.md`.

**What it cannot tell you**
- The limits assume a fresh burn. The panel says which winter this is. The NWS says burn areas stay prone for at least two years; in a
  study of 75 western debris flows, 85% came within a year and about 8% came after two to ten years
  ([DeGraff and others, 2015](https://pubs.usgs.gov/publication/70146121)).
- USGS limits leave out snowmelt and rain on snow, which may raise the risk
  ([USGS, 2013](https://pubs.usgs.gov/of/2013/1260/pdf/of2013-1260.pdf)). The panel says so when at least 5% of the drainages get half an
  inch or more of rain on an inch or more of snow. That is also our choice.
- A clock-hour total can miss a shorter, harder burst. It is a forecast check, not a warning. NWS warnings come first.

**Kept by hand.** Who to bring in and the roads below each scar are in `PLACES` in `site/lib/burn-scar-watch.js`; agency names and numbers
are in `site/data/water-contacts.json`. The creek crossings on Trimmer Springs Rd come from public stream and street maps, where the two
meet. They are not from a County culvert inventory, and the panel says so.
