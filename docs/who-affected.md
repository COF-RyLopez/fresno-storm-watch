# Who is affected

Ryan approved this 2026-12-31: every alert and area card says who is there, so nobody has to count from the map. Code: `site/lib/who-affected.js`. The same words follow "where" in Say it, and the longer list is behind More.

- **Counts of what is there, not of damage.** The label says where the count was made: in the alert area, in the land that drains to a creek, or within 2 miles of a burn scar.
- **Homes** are housing units in the 2020 Census, one point for each block (`site/data/homes.json`, built by `scripts/build-homes.mjs`, refused unless it adds up to the county's 338,441). They include vacation homes and leave out newer ones. Fresno County only. Blocks cross the edge of an outline, so the count is rounded to two figures, and under 10 is "fewer than 10". Mountain blocks can be 20 square miles or more, so small counts there are rough.
- **Checked against the Sheriff zone estimates:** adding up residents the same way in 240 zones came within about 1% overall. The middle zone was 13% off, and one zone in ten was 80% off or more, mostly small ones. The two use different years as well.
- **Creeks:** the count covers the whole watershed and says that how many could flood is not known.
- **Burn scars:** almost nobody lives on the burned land, and mudslides run downhill, so the count reaches 2 miles past the edge. Two miles is our choice, not a USGS distance.
- **Lakes and river gauges** have no outline, so the card says homes have not been counted.
- **Care homes, hospitals and dialysis centers** come from the state license list. Dialysis is only behind More.
- **Evacuation orders and warnings** come first when a zone touches the area. The list is read again when a place opens and it is over 15 minutes old. After an hour it counts as not checked.
- **Power:** reported outages and safety shutoffs in effect. Planned shutoffs are not counted as out. Customers are accounts, and an outage can reach past the area.
- **Roads:** current County closure and detour records only. Old records are never called closed or open (`docs/command-weather-layout.md`). State highways are not included.
- **A check that failed or has not finished is named on the card.** Nothing found is "on record", never "none". On a phone that sentence is behind More, to leave room for the map.
