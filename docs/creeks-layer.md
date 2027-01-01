# Creeks layer

Ryan (2026-12-29), of the creek tables in Details: "How could we show this on the map instead and still communicate the same thing but at a
glance?" The Creeks button, next to Rain, draws the same CNRFC records on the flat map. The tables stay in Details, one tap away.

## What it shows

- **Watershed shapes**, named, colored by CNRFC's average rain over that land for the next 3 days. The colors are the ones Rain uses, but
  the steps are whole inches because the amounts are 3-day totals.
- **Creek lines** down to the gauge, so it is clear where the water goes.
- **White** on ground where snow is possible: above the lowest freezing level in the wet hours, less 1,000 ft ([basin-rain.md](basin-rain.md)).
- **Level cards** at each gauge, in feet: now, the forecast high, and "could reach", the level about 1 in 10 model runs pass
  ([creek-ranges.md](creek-ranges.md)). When the forecast or the reading passes a published stage, the card takes the NWS
  color for it: yellow action, orange minor, red moderate, purple major ([nws-colors.md](nws-colors.md)).

- **"31 of 44 runs hit 5 ft"** takes the place of "could reach" when at least 1 in 10 model runs reach the published stage and the creek is
  not there yet. On a phone it is the one extra line. The card keeps its color: the runs are not the forecast. (2026-12-31: the main forecast
  was 4.2 ft while about 70% of the runs passed the stage, and only Details said so.)

Ryan first read blue level cards as rain gauges, so level cards are never a rain color and always carry the creek's name.

## Rules

- Display only. It never changes a creek's status or an alert. Separately, a creek past a published stage leads the Needs attention list: [watch-areas.md](watch-areas.md).
- Only Los Gatos Creek near Coalinga has a published stage (5 ft action). A gray card means no stage was passed or none is published. It
  does not mean safe, and the layer's information text says so.
- An old reading, an expired forecast or a missing one leaves its number out. A watershed with no rain forecast is gray.
- Cards step aside, they do not hide each other. Each time the map comes to rest, `placeCards()` in `site/lib/creek-map.js` gives every card a free
  side of its gauge, above or below, and `placeLabel()` moves a burn scar's label off a gauge. The creek past its stage chooses first, then one
  whose runs reach it. A card with no room is a dot, and zooming in shows it.
- On a wide screen the view starts farther west, so the headline panel does not cover Panoche Creek.
- A tap on a watershed, line or card opens that creek in Details. The ordinary gauge cards of these creeks hide while the layer is on.
- Not drawn on the 3D map. The strip there says to switch to the standard map.

## The shapes

`scripts/build-creek-watersheds.py` makes `site/data/creek-watersheds.json` from the USGS NLDI upstream basins and main stems and USGS 3DEP
heights. The shapes do not change, so it is run by hand. Lower Los Gatos Creek is drawn without the Los Gatos and Warthan watersheds that feed it,
so no land is colored twice. CNRFC does not say which land its rain amount for that point covers.
