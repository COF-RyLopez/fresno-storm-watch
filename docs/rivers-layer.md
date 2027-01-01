# Rivers layer

Ryan (2026-12-29), after the Creeks layer: does any other layer need the same, "so we can eliminate as much text overload for our users. While
still allowing them to get that additional information if they need to?" Rivers and dams came first: the Kings panel was about 470 words.

## What it shows

- **Lake cards** for Millerton and Pine Flat: how full, the change in a day, and the release. The bar is water stored as a share of the full
  lake. The red mark is where the space kept empty for floods begins.
- **River cards**: the level at four gauges, with the trend in words. An arrow beside a level was unclear to Ryan, so there are none.
- **The rivers**, thick and blue with their names. The San Joaquin follows the county line for miles, so the county line goes thin and grey,
  other waterways fade, and city outlines, burn outlines and the map's own water names hide while the layer is open.
- **Details** for these rivers opens with the numbers. Reasons, charts, snow, forecast models, next review and sources wait behind their titles.

## Rules

- Display only. It never changes a river's status or an alert. Separately, a river past a published stage, or a lake in its flood space, leads the Needs attention list: [watch-areas.md](watch-areas.md).
- The flood limit is storage less CDEC sensor 200 ("above top of conservation", negative while below) from the same report. It moves with the
  season and can be posted days late, so Details gives its date. A limit more than 7 days old is not drawn.
- Full lake: 520,500 acre-feet for Millerton, 1,000,000 for Pine Flat.
- Millerton's total outflow includes its canals, so only the river outlet release is shown. When CDEC has none, the card says so.
- An old or missing reading leaves its number out. Feet are on each gauge's own scale, not water depth, and the text says so.
- A forecast that does not start at the gauge's own reading is left out. James Bypass publishes a flat 7.6 ft at zero flow.
- A lake card turns orange in its flood space. A river card takes the NWS color of the published stage it passes ([nws-colors.md](nws-colors.md)). Grey does not mean safe.
- Where cards would overlap, lakes and high rivers keep theirs and the others become dots. Zooming in shows them.
- Not drawn on the 3D map. The strip there says to switch to the standard map.

## The lines

`scripts/build-river-lines.mjs` makes `site/data/river-lines.json`: USGS NLDI main stems for the San Joaquin and Kings, and this site's own
waterway tiles (USGS NHD) for Fresno Slough and James Bypass. Rivers do not move, so it is run by hand. James Bypass stops where NHD stops naming it.
