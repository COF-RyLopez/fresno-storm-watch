# Areas to watch, and who to bring in

Ryan (2026-12-29) wanted a glance to say "these are the areas we need to watch and who we should bring into the picture", without more buttons at the bottom: when something happens it should "just like appear in those panes". So there is no layer to turn on. An area shows up by itself when it passes a published limit, and goes the same way.

## What makes an area appear

- **A creek or river**: its reading, or its current official forecast, is at or above a published NWS stage. On 2026-12-30 only Los Gatos Creek near Coalinga has one (5 ft action stage).
- **A lake**: Millerton or Pine Flat holds more than the point where its flood space starts.
- **A burn scar**: a flash flood warning covers it, forecast rain reaches its USGS limits, or heavy rain is forecast on soaked ground (`docs/burn-scars.md`).

An old reading, an expired forecast, a forecast that does not fit its own gauge (James Bypass), a high model run and a County creek sensor never raise an area. A creek is judged by the same code as its card in the Creeks layer.

**No area is not an all-clear.** Most creeks here have no published stage, so they can never appear. If the river check fails, the list says so.

## Where it shows

- **Map**: its name only, and the edge of its watershed. When two are close together the southern name hangs below its place. The whole-county map leaves out dams and other gauges, unless a gauge is at or forecast to reach a published stage. Creeks and Rivers draw their own card for the same place, so ours steps aside there. The open area has the map to itself ("One alert at a time" in `docs/command-weather-layout.md`). Standard map only, not the 3D one.
- **Needs attention**: "Areas to watch" comes first, flood stages before action stages, then the soonest. The same record is not listed again further down.
- **The area's panel**, behind More on its card: why, Bring in now, Cities affected, Cameras (`docs/live-cameras.md`), and anything nobody could find out. **Write agency reports** makes an email for each of them (`docs/agency-reports.md`). Everything else is folded.
- **A storm alert's panel**: "Where it matters most" links to the areas any part of the alert's outline touches. Flood alerts only.

Any creek or river with known owners also has "Who owns, who runs, who leads" folded in its panel, all year.

## The contact list

`site/data/water-contacts.json` is kept by hand. **Levels and alerts update by themselves; this file does not.** Change it when an agency takes over a dam, canal or levee, and update `checked`. `npm run check` refuses a missing agency, role or source, and a misspelled phone number.

- Owner, operator and emergency lead are three different jobs and stay apart.
- Agency names and published office numbers only. No staff contacts, and nothing from the confidential storm emails: this site is public.
- "Not listed" means a source was read and names nobody.
- It is built from published sources, not from a County call list. Nobody has called the numbers to check them.

## Adding another kind of area

Return the `WatchArea` shape in `site/lib/watch-areas.js` and add it to the list in `refreshAreas()` (`command/src/main.ts`). The map card, list row, panel and alert links follow. `site/lib/burn-scar-watch.js` is an example with its own shape, facts and folded sections. A city becomes a link once a record with its `city:` id exists.
