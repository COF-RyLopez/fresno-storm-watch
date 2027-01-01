# Command weather controls and Details

## Upright phones (2026-12-31)

Ryan sent a recording of a weather app's map and wondered if it is the experience users expect. Ryan said of a mockup in that style: "It feels right to me." This section wins over older phone rules on this page. It applies to an upright phone only (`UPRIGHT_PHONE` in `command/src/phone-layout.ts`). Computers, tablets and a phone on its side keep their layout.

- **The map fills the screen.** One bar floats over its top and one panel over its foot. Whatever is framed goes in the clear part between them (`room()`), including the whole county, creeks, rivers and the wide view.
- **The worst alert is always in the bar,** with its end time, on every screen. A tap opens it. The count beside it opens the list. With no alert, or when NWS could not be checked, the count says so across the whole bar.
- **The panel holds one layer:** its answer in two lines, Play, and a slider. Rain, Snow, Wind, Radar and Creeks come first, and More shows the rest. A tap on the answer goes to the time it names. A second tap on a layer closes it.
- **The slider's track** (`site/lib/timeline-ruler.js`) marks what is past, a line at Now, and the days. It sits on the published times, so uneven gaps stay true. The rain overview is left out because it has no time of its own. Each layer says Forecast or Measured.
- **The legend** waits on the left edge.
- **Everything else is in the menu:** the storm headline, the week, search, the map key, the wide view, Views, Account and the clock. These are the page's own parts, moved by `phone-layout.ts` and put back when the window changes. A dot on the menu means a forecast changed.
- **No dead ends:** the list has "‹ Map", an open day has "‹ Map" and the phone's own Back, and an alert has Whole county on top of its card.
- **The location button** asks the phone for its position and draws it on the map. The position is not sent anywhere.

## What you tap is what opens (2027-01-01)

Ryan, on a camera picture that needed a second tap on a link and then played further down: "These are the details that we need to try to prevent across our app." For every new control:

- **The obvious thing is the button.** A picture, card or row does its main job on the first tap, with no second link below it for the same job.
- **The result shows where the tap was,** in view. A section opened near the foot of a panel scrolls up to show what it opened. Who to call starts at its top.
- **It keeps the name that was tapped.** The Millerton Lake card opens the San Joaquin record, and the panel says Millerton Lake.
- **Nothing moves under the finger.** Pictures keep their room while they load.
- **Chrome gives way to content.** On an upright phone the panel's tabs and Return to map share one row.
- **Said once.** A card's change tag is left out when it repeats the headline.

## Calm dark opening (2026-12-28)

Ryan: Command "is still really text heavy and it feels visually overwhelming", then, of two mockups, "I like that calmed down redesign in the dark mode. We can add some of the other elements slowly or as closed panels that we can open as we build this out". Where a later section disagrees with this one, this one is current.

- **Map first.** The flat dark standard map is the default on every device and frames the whole county. The 3D scene is in the Views menu (`?renderer=three`). Tilt map brings the terrain back. Burn perimeters start off (Map key).
- **One headline**, on the map or in a band above it on a phone: the storm's title, its dates, where and when it is heaviest, and the highest flash flood days with the outlook's own chance. Key messages opens the forecaster's words and the outlook for every day. A selected place takes the headline's spot.
- **One dock below the map.** Layers are one word each; the answer to each question stays in the button for screen readers and its tooltip. The 7-day table is the last item.
- **One timeline.** Each day has one number and a bar for each six hours, for the layer on the map (rain when the layer has no week of its own). A day's bars are the place with the most that day, so they add up to its number. The lit bar is the time on the map; the orange line is the span of the storm alerts; faded bars are past the end of the forecast maps. A tap or drag on the bars moves the map; a faded bar or the day itself opens What to look for. A day with a hole in its forecast shows a dash and no bars. The layer's own slider stays for the keyboard; radar and clouds keep a visible one.
- **Opening layer.** When at least 0.05 in of rain falls in some six hours the maps reach, rain opens by itself, held still at the heaviest six hours. It never opens over something the person chose.
- **Closed until asked for:** the Needs attention list (alert count in the header, or the list tool), the Explore list inside it, Details, the Map key, and the incident strip when no incident is chosen.
- **Rain colours** run from dark blue to pale yellow (`frog-rain-3`); the six amount classes are unchanged. The publisher's thin outline between classes takes the lower class it touches; it used to show as a broken dark line.
- **Cautions that left the strip** (coverage, GFS, wind lines) are in Weather details. The GFS note still shows in the wide view.

## Header clock (2026-12-30)

Ryan asked whether EOCs run a military-time clock, then said yes to one in the header.

- **24-hour Fresno time with seconds, the zone and the date**, whatever time zone the device is set to. PST and PDT change by themselves. It reads the device's own clock, so a device set wrong shows the wrong time.
- **No Zulu**, to keep the header calm. Forecast and alert times still use AM and PM; changing those is a separate choice.
- **On an upright phone** it is at the foot of the menu.

## One side panel at a time (2026-12-30)

Ryan sent a 1200 px wide window with the list, a day and Details all open: "It's just gets overwhelming quickly", then chose this layout from two pictures. Where a later section says an open day covers the map's corner, this one is current.

- **One panel.** On a computer of any width, opening an alert, a place or a day folds the Needs attention list away. Closing it brings the list back if it was open. The list button swaps them at any time.
- **A day opens in the side panel**, with the days before and after one tap away. Opening an alert, Weather details or the Map key replaces it. A tap on the map for a reading keeps the day behind a Back button. On a phone the day stays under the map, with the same content.
- **Key facts first.** An alert opens with NWS's own first sentence (the second too when the first says little and has no number), when it is in effect, where in Fresno County, any damage threat NWS set, and travel when NWS's impacts give it. A day opens with snow, rain, gusts, flash flood level and thunder.
- **The panel's title is the name of what was tapped** ("Blizzard Warning"), said once. It used to say "Selected place", which meant nothing to a reader and was wrong for an alert. Return to map shows on phones only, because on a computer the map is already beside the panel.
- **An alert keeps an outline.** NWS sends most alerts without a shape, and the shape comes from a separate NOAA map service that is sometimes late or silent. Until it arrives the map draws the stored forecast zones the alert names (`site/data/nws-zones.json`, made by `scripts/build-nws-zones.mjs`), and the map and Details say these are whole zones that the alert may only partly cover. The live outline always wins. County, polygon and fire weather alerts never get a stored outline.
- **The rest is folded, not removed:** Full NWS text (the whole message), Affected places and instructions, Roads named by NWS, Next review, Nearby concerns, Sources and limits; for a day, its alerts and More about this day. Sections the reader opened stay open when the data refreshes.
- **Never folded:** a failed alert or outlook check, a missing alert outline, and a rain amount that is not available for the whole day. The wind note stays beside the gusts, because the forecast grid can show less than the alert.

## A narrow map (2026-12-29)

When a panel leaves the map about 720 px or less on a computer:

- **Nothing overlaps or is cut off.** Layer names wrap to a second line, and the colour key sits under Play and the time.
- **An alert's Details** does not repeat its own name under the title.

## Smooth playback (2026-12-29)

Ryan: the weather animations are "really clunky looking" and do not feel "very smooth like other weather apps make it look". Each time used to hold for 1.8 seconds and then fade to the next, the wind was drawn as 4 mile squares, and the place labels changed from one time to the next.

- **Play has no stops**, flat or tilted: rain and snow take 1.3 seconds per six hours, wind 0.7 seconds an hour, radar 0.45 seconds a scan, clouds 1.4 seconds an hour. It still ends at the last published time and never loops.
- **Rain, wind and snow slide.** Each class edge moves from where one forecast has it to where the next one does (`site/lib/weather-field.js`, drawn by `weather-glide-layer.js`). On a published time the rain and snow edges are the published ones, apart from thinning the picture to half its pixels. Wind edges are smoothed between neighbouring grid cells. Classes and colours are unchanged; their edges are slightly soft.
- **Radar only fades** from one scan to the next. Those are observations, so no echo is moved or invented between them.
- **Words and numbers always belong to a published time.** The time, the lit bar and the numbers on places change together, halfway between two times. In between, the colour under a number can differ from it. No in-between amount is ever written. Clouds name both hours while they blend.
- **Pause lands on a published time**, within about a quarter of a second.
- **Labels hold still.** While playing, places already labelled keep their spot; paused, the highest number wins again where two would overlap.
- **Tilted too (2026-12-30).** Ryan: "they seem jumpy still". The tilted map used to fall back to stepping pictures of square cells. Now MapLibre lays the same gliding picture over the terrain (`renderToTerrainTile` in `weather-glide-layer.js`).
- **The ground is not repainted for a number.** MapLibre repainted all land, roads and water each time the place numbers changed, a hitch on every step, flat or tilted. `site/lib/weather-ground.js` stops that and keeps the weather's picture apart from the ground's, so only the weather is redrawn. It uses parts of MapLibre that are not public; a test checks they still exist after an upgrade.
- **Still steps:** the 3D scene, a device whose graphics cannot draw the gliding picture, and anyone who asked their device for reduced motion.
- **Not measured:** frame rate on a real phone. The checks ran on software graphics.

## Weather over the ocean (2026-12-30)

Ryan: radar and other layers "might be clipping what is over the pacific ocean which kinda blindsides our observation of what is coming". The data was there; the map hid it.

- **Ocean and lakes go under the weather.** The basemap paints its filled water after its first river lines, and weather was placed under the first line. From zoom 4 in, the ocean covered radar, rain, wind and satellite clouds, and lakes punched holes in them. `aboveWater` in `site/lib/weather-ground.js` finds the right place; a test reads the published basemap.
- **The wide view's sea shading is always the lowest.** It could land on top of the weather when it loaded first, and dimmed storms offshore.
- **Satellite clouds reach from west of Hawaii to the Rockies** (160 to 106 W). They used to stop about 125 miles off San Francisco. They stay off until asked for: Clouds, in Weather details, while radar is open.
- **Still ends near the coast:** radar itself (the coast's radars do not see far out), and the 3D forecast clouds, which cover central California only.

## The weather under the cursor (2026-12-31)

Ryan asked for a hover on the weather layers, "another way of seeing what's in the legend, but as they cursor over the map".

- **Point at the map** and a small box gives the open layer's value there, its colour, the forecast time and the source. The same colour is outlined in the key. On a phone, a tap on open ground does the same. It works on the standard map, the 3D map and the wide view.
- **It reads what is drawn** (`site/lib/weather-readout.js`): the painted class for rain, snow, snowpack, ground and radar; the model cell for gusts; the column overhead for clouds. So it cannot disagree with the picture. In the wide view it names GFS where GFS is what shows.
- **A clear spot is never called dry or zero.** It says that nothing is mapped, and what that can mean (under 0.01 in, no data, no radar coverage).
- **It belongs to a published time**, like the numbers on places. While a forecast plays, a resting cursor answers again at each time.
- **Places first.** A gauge, road, camera or named place keeps its own box. An open alert or area covers the ground, so there the weather comes first and its name last; a click still opens it.
- **Creeks and Rivers** keep the boxes they had. The NWS backup for gusts has values at nine places only, so open ground gives none.

## Creeks (2026-12-29)

Watersheds colored by the rain headed for them, with their names, creek lines and level cards, second in the layer row. Rules: [creeks-layer.md](creeks-layer.md).

- **It steps in** to the six creeks when it opens, because their names do not fit in the county view. It stays put when a place is open.
- **No timeline.** The colors are 3-day totals, so the strip gives only the time they run to.

## Rivers (2026-12-30)

How full the two lakes are, what they release, and the level of the rivers below them, third in the layer row. A tap opens the few numbers that matter, with everything else behind closed titles. Rules: [rivers-layer.md](rivers-layer.md).

## The whole answer in the headline (2026-12-29)

From the research into faster storm screens: a risk word alone is easy to misread, and a closed panel should say what is in it.

- **Where and when** (`site/lib/storm-peak.js`): "Most rain Wed near Hume Lake, heaviest 10 AM to 4 PM". The place with the most on the heaviest day of the storm's alerts, from the Week ahead table's 12 places on the NWS Hanford grid. Snow is named instead when the alerts are only about snow, and gusts when they are only about wind. Key messages gives the amount, the issue time and the caution that other places can get more.
- **Ties** at the precision shown are all named ("Auberry and Hume Lake", "3 places"). Hours that differ or are apart are left out, never picked between.
- **Gaps** are counted in the line: "(1 of 12 places not checked)", "(Fri not forecast yet)". With no forecast, or one over 24 hours old, it says the place and hours are not available.
- **Rain and snow:** a place with new snow that day counts only the rain in its snow-free hours, because forecast amounts include melted snow. So its rain can be higher than shown, never lower.
- **Flash flood chance:** the outlook's own number, "40% or more in places". It is the chance of rain above flash flood guidance within 25 miles of a point, not the chance of a flood at one place. Days that share the highest level are all named.
- **The alert count names the most serious alert:** "9 alerts · Blizzard Warning". Immediate threats to life first, then warnings, watches and advisories, each in the order NWS uses for its own hazard map (weather.gov/help-map). The list itself keeps its order. When alerts are old or could not be read, no alert is named.

- **Room of its own:** from Ryan's iPhone recording, map labels ran into the words and white cloud hid them. On an upright phone the headline is a band above the map; elsewhere it has a dark backing. While the map still shows the whole county, it is framed again when its height changes.
- **Checking is not failing:** until the NWS alert check ends, the headline says "Checking storm alerts" and other sources' errors wait. A check that fails still says so.

## An alert opens its own weather (2026-12-29)

Ryan: "when I clicked the alerts buttons I'd expect that the correct weather layer would also launch". Tapping an alert, in the list, a day or the headline, opens the layer that shows it and plays it (`advisoryForecastMode` in `site/lib/command-model.js`).

- **Rain:** flood watches, warnings, advisories and statements. **Radar:** flash flood, severe thunderstorm and tornado warnings, and thunderstorm and tornado watches. **Wind:** wind, dust, red flag and fire weather alerts. **Snow:** blizzard, avalanche and snow alerts, and winter storm alerts whose text mentions snow. **Clouds:** fog advisories (HRRR can miss shallow valley fog).
- Heat, cold, freeze, ice and air quality alerts have no layer. A message says so. A layer the person chose stays; one opened by the previous alert closes.
- The alert count in the header opens the list, because it covers several alerts at once.

## Question cards (2026-12-23)

The Weather dropdown is replaced by a row of cards above the map, each a question with its answer: Rain coming?, How windy?, Raining now?, Clouds or fog?, Snow coming?. Prompted by Ryan's recording of a phone weather app: one tap per layer, one timeline, the answer as a number on a place. Taken: that simplicity. Not taken: its look, or controls floating over the map (the timeline, legend and valid time still sit below it).

- **Answers** (`site/lib/weather-answers.js`) come from forecasts already published: NWS Hanford grid rain at the river points over 72 h (`comparison-latest.json`), NWS gusts at the nine wind points over 48 h or to the last hour the HRRR wind map can show, whichever is sooner (`wind-latest.json`, `hrrr/latest.json`), NWS new snow at the two Sierra points over 72 h. A place with a missing or partial series is left out, never counted as dry. A forecast issued over 24 h ago, or a rain check over 6 h old, gives "Not available"; a rain check over 45 min old says when it was checked. Rain comes "after" its six-hour period starts, or "by" the end of the current one. Radar reads the newest scan (see below). Clouds reads the HRRR hours to come (see the third recording below).
- **A tap** opens the layer at the moment the answer is about. Rain, radar and clouds then play (clouds only when some are expected); wind and snow hold on that frame. Tap again, or the close button, to turn weather off; the strip then disappears and the map takes the space. Snow's three products are one card with a Forecast / On the ground / Snowpack switch.
- **Numbers on places** read the grid cell (HRRR gusts) or the painted amount class (WPC rain) under the shading, so the number and the colour cannot disagree. They can differ from the card, which quotes the NWS grid. An unpainted place gets no number. Where numbers would overlap, the highest stays until you zoom in.
- **Gauges** shrink to tappable dots while a question is open, except a gauge that is selected, rising, at or above a published stage, or forecast to reach one. An alert that opens its own forecast leaves every gauge card up.
- **A selected alert steps back.** From Ryan's phone recording (2026-12-23): an open freeze warning filled the county and its label covered the numbers. While a question the person asked is open, a selected alert is a thin outline, and no selected place shows its label box; the map caption still names it. Closing weather restores both. An alert that opens its own forecast keeps its full look.
- The strip holds its finished height while a layer loads, so the map does not resize (not on a phone held sideways).
- **Alerts in the list** (`site/lib/alert-list.js`): NWS alerts with the same name share one card with a line each, saying when and where in Fresno County. Each line opens its own alert; none are merged and the count is unchanged. Zone names come from the NWS zone-county file `bp16ap26.dbx`; zones outside the county are left to Details, and an alert with no known zone shows NWS's own area text. Check the list when NWS publishes a newer file.
- **Radar shows radar only.** The square blocks in Ryan's recording were GOES cloud-top cells the radar view added by itself, in colours its key does not explain. Satellite cloud tops now start off (Clouds button in Weather details). The card and each scan say what is over Fresno County, read from the mosaic's own colours inside the county outline: rain at 20 dBZ and up, faint echoes from 5 dBZ, and under 0.2% of the county counts as nothing. No echo is not proof of no rain: Details keeps the coverage caution. The 3D KHNX cells are soft-edged and use the key's colours, strongest on top; their values are not interpolated.
- On a phone, the brown alert strip is hidden when it only repeats the NWS badge above it.

Release 0.103.0 replaces the expanding map overlay with a weather strip below the actual map viewport. The map resizes around that strip; weather content cannot grow upward over the map or get clipped by its container.

## Wide view (2026-12-23)

Ryan: "It seems like there is a clear border on our weather forecasts." It was coverage, not speed: each forecast was cut out around California, and the 3D map stopped weather 3 degrees from the county.

- **Wide view** appears in the map tools while rain, wind, radar or forecast snow is open. It frames the Pacific to the Midwest; a **‹ Fresno County** button at the top left returns to the exact earlier view. Zooming by hand works too. The play bar, time and legend are shared: there is no second timeline.
- **Rain and wind** continue outward from NOAA GFS (`scripts/collect-gfs-wide.py`, 0.25 degree, about 15 miles; 180-85 W, 15-60 N). GFS is shown only for exactly the local map's valid period; a missing period is left out. Near Fresno the WPC and HRRR forecasts stand alone; over the last 2 degrees of their area they fade into GFS. No values are blended, and all numbers on the map and cards still come from the local forecast. The legend and the time line name GFS and its run.
- **Snow** uses the same NWS grid over the rest of the lower 48. **Radar** is the national mosaic, which ends near the coast: there is no radar far out over the ocean.
- **Forecast clouds stay local.** The 3D cloud volumes cover central California only, so the button is hidden there.
- Coast, borders and city names come from `site/data/wide-backdrop.json` (Natural Earth, public domain; US Census states), built by `scripts/build-wide-backdrop.mjs`. It loads only when needed.
- GFS is optional. If it is missing, over 24 hours old or fails its checksum, the local maps work as before.

## Third phone recording (2026-12-23)

Ryan's third iPhone recording had no words, so these are read from the screen.

- **Pictures that waited for a touch.** Snow cover and Snowpack said they were ready but appeared only when the map was next moved. On the standard map with terrain, MapLibre 6.15 keeps the drawn ground and does not redraw it for an opacity change alone. `weather-raster.js` now announces each picture again when its fade ends. This applied to every picture layer; playing layers hid it by redrawing. The snow strip also says "Loading…" until the picture is on the map.
- **Background tiles** (`site/lib/map-tile-watch.js`). One failed tile put a brown banner across the map for good. A failed tile is now asked for twice more; only then does a small line at the foot of the map name what is missing (terrain height, terrain shading, or roads and place names). It goes away when the tiles arrive, and can be dismissed. A lost graphics context is announced until the map restores itself. "Map unavailable" is still a full message. The recording does not show which tile failed.
- **Empty maps say so.** Clouds: `collect-hrrr-clouds.py` adds two shares of the county to each hour, cloud overhead (1 g/m² or more) and fog (0.017 g/m³ or more at the lowest model level, about 1 km visibility). The card and strip use them: "Clear to 7 PM", "Fog by 5 AM", "clouds over about 60% of the county". Without them the card says "Not available", never clear. HRRR can miss shallow valley fog. Rain: a period that paints under 0.2% of the county says "none mapped over the county", which is not a promise of dry weather.
- **Light rain is stronger.** The four lightest classes and the rain layer are more opaque on both maps; class limits and colours are unchanged (`frog-rain-2`).
- **Play from the 72-hour overview** starts with the period the card named instead of dry hours. A period chosen by hand plays on from there.
- **Snowpack's title is one line.** The exact period and both watershed totals are in Weather details; the totals are also on the map.
- On a phone, the county caption steps aside while weather is open, because it covered lake and watershed names. It stays when a place or alert is selected.

## Operator workflow

- Choose **Rain forecast**, **Gust forecast**, **Observed radar**, **Observed snow cover** or **Snow forecast** in the strip. Keep the valid time and weather legend beside the timeline.
- Use **Play/Pause**, the slider and **Previous/Next** to inspect actual available periods. Radar also has **Latest**. No missing periods are synthesized.
- Open **Weather details** for issue/model times, source, method and coverage. It uses the same Details pane as selected-place evidence.
- Open **Map key** for reference layers, gauge status colors, explanations and gauge readings. The list scrolls in the pane, not over the map.
- Hover for a short map preview; tap/click a gauge or other dated readout for its complete information in Details. Cloud-top inspection uses the same path when enabled. Preview placement is constrained to the map viewport and avoids map controls.
- **Details**, **Weather** and **Map key** organize one inspector. Closing the pane preserves the location and camera. **Return to map** and the phone's **Attention / Map / Details** controls preserve the selected forecast frame.

The interface switches to its compact layout on narrow screens or screens no taller than 520 pixels. Short landscape views use a two-column weather strip and horizontal zoom controls. All standard weather and map action buttons retain 44-pixel targets. Observation/forecast distinctions, fixed publisher colors, missing-data notices and source time qualifications stay intact.

## Boundaries

This changes presentation and inspection only. Weather collection, prepared-rainfall freshness/revision checks, official alerts, authorization and exercise storage remain unchanged. Nothing is submitted, assigned or approved automatically. Source and private operational data are not added to persistent browser storage.

The legacy map inspection behavior remains available to callers that do not opt into the Command inspector, avoiding a forced change to the retained legacy app.

## Verification

- 1,115 JavaScript tests passed, including inspector close/selection/private clearing, product-change readout cleanup, stale async timeline responses, timeline gaps/steps, radar stepping, edge/obstacle placement and full-readout callbacks.
- Command type check, Vite build, content-keyed imports and repository checks passed.
- Browser layouts checked at 1920×1080, 1280×720, 390×844 and 844×390. Also checked 640×360 as the CSS-layout equivalent of a 1280×720 viewport at 200% zoom; this is not a claim of physical-phone or assistive-technology certification.
- Phone rain: approximately 500 px of map plus 159 px of strip, with no map/strip overlap or horizontal document overflow. Short landscape: approximately 125 px of map plus 103 px of strip with controls inside the viewport.
- Real gauge tap opened a complete dated reading in Details. Keyboard Close focused `command-map`; the selected Kings River place and URL survived closing.
- Live rain and gust timeline controls worked. Radar displayed a dated observed mosaic. The local preview's missing snowfall grid correctly retained explicitly labeled point guidance; missing grid coverage was not rendered as zero snow.
- Independent review findings (stale reading after product switch, late empty-state overwrite and close focus) were reproduced in failing tests and corrected.

Staff acceptance on their own phones and screen readers remains part of the pilot. Rollback is redeploying the prior app version; no data migration is involved.

## Week ahead (2026-12-24)

Ryan shared an NWS Hanford storm briefing that County OES passes on: "these are what we are trying to highlight in our app. Or at least give them a realtime data to work against."

- **Week ahead?** is the sixth weather card. It opens a table over the map and leaves the current map layer alone. Nothing loads until it is opened; while open it refreshes every 15 minutes.
- **Table:** 12 Fresno County places by six-hour block, for rain, snow, gusts, thunder and snow level. Values are the NWS Hanford grid cell at each place (`api.weather.gov/gridpoints`). Blocks are the forecast's own (00, 06, 12, 18 UTC). A missing value is a dash and withholds the total; it is never zero.
- **Gusts** are the strongest in the block. NWS briefing tables show the block average, so the two will differ.
- **Snow level** is the expected level. The last column counts only blocks with precipitation in the forecast.
- **Below the table:** Winter Storm Severity Index and WPC chance of 4 inches of snow (days 1 to 3, highest category touching the county), WPC hazard areas for days 3 to 7, CPC's for days 8 to 14, and the CPC 6 to 10 and 8 to 14 day outlooks at Fresno. Each group fails on its own. "No area marked" means exactly that, not "no risk".
- **Days 8 to 14** (`site/lib/week-two.js`) are read from CPC's own files, also shown in Key messages. NOAA's map service has the same outlook, but on 2026-12-31 its copy was two days old and missed the flooding area over the county, and it leaves out the risk level. Each line is the highest level touching the county and which of the 12 places it covers. CPC posts Monday to Friday, so a file is good for 5 days, and its posting time is shown. A file that is missing, older or changed is listed as not checked.
- **Not covered:** best and worst case snow levels, chance of 47 mph gusts, and the briefing's 2 and 6 inch snow chances (WPC publishes 4, 8 and 12).

## Storm on the opening screen (2026-12-27)

Prompted by comparing the opening screen with an NWS Hanford storm briefing: fog was listed above a Flood Watch, and the cards ended before the storm peaked.

- **Headline** (`site/lib/storm-ahead.js`): the span of the official storm warnings and watches for Fresno County. Alerts less than a day apart are one storm. Advisories, fog, heat and freeze alerts never make a headline. No model decides that there is a storm.
- **Flash flood outlook**: WPC Excessive Rainfall Outlook, days 1 to 5, highest level touching the county. A day runs 4 AM to 4 AM. Days that failed, are old or changed format are counted as "could not be checked", never as no risk. A slight or higher level shows the strip even before NWS issues a watch.
- **Key messages**: quoted from the newest NWS Hanford forecast discussion that has them, within 24 hours, with its issue time. Early-morning updates often leave them out. They cover the whole Hanford forecast area.
- **Alert order**: in effect, then inbound; within each, warnings, watches, advisories; then the earliest start.
- **Cards in a storm** run to the end of the storm and name the heaviest six hours at the place with the most. If the forecast does not reach that far, the usual 48 or 72 hours stay. The wind card also names the wind alert, because the forecast grid can run below what the alert expects. The wind map still ends with the HRRR forecast, so a tap opens the strongest hour it has.
- **Not covered**: best and worst case rain, days 8 to 14, and what changed since the last forecast.

## Day cards (2026-12-27)

Ryan asked for "cards that kind of read like ... a weather app for each day", where a click shows "further details in the map and what to look for".

- **Row of days** (`site/lib/day-cards.js`): today and the next six, with Fresno's high, the most rain, the most new snow and either the flash flood level or the strongest gust, from the same 12 places as the Week ahead table. The table is the last card. The row appears once its forecast has loaded.
- **A day is 4 AM to 4 AM** in winter (12 UTC to 12 UTC), the forecast's own blocks and the flash flood outlook's day.
- **Rain and snow are kept apart.** Forecast amounts include melted snow, so the rain line uses only places with under 0.1 in of new snow that day.
- **A click** lists what to look for (official alerts that day, flash flood outlook, heaviest hours, gusts, thunder) and moves the map to the heaviest six hours. Rain and snow maps reach about 3 days and wind about 2; a later day says so and clears the last day's picture.
- **On a phone** Command opens on the map, with the days and then the question cards above it (Ryan, 2026-12-27: "start with the map first"). A day opens under the map in place of those rows and moves the map right away.
- **An open day is never a dead end:** All days goes back, and the previous and next days have their own buttons. On a phone the open day is one step in the browser's history, so the phone's own Back closes it too, and Back from one of its alerts returns to it.
- **Check phones at about 395×667, not only 390×844:** a phone browser's own bars take the rest. At that height the map tools sit in a row and the storm headline steps aside while a forecast is open.
- A place without the whole day's forecast is left out of that day; when none has it, the card says the amount is not available.

## One alert at a time (2026-12-30)

Ryan, after an alert email landed on the crowded county map: "the views and intent and as simple of alerts as possible without cluttering the map, but driving the focus to what we're calling out". Ryan chose this from a mockup.

- **What opens this way**: every NWS alert and every area to watch, from a tap, the list or a link. Other places keep their panel.
- **The map** (`spotlight` in `site/lib/watch-terrain-map.js`): looks straight down, frames the place in the room its card leaves, darkens everything outside its outline and hides gauges, dams, other areas and weather. Zones that touch are joined first (`command/src/spotlight-shape.ts`), because cutting them out one by one tears the dark part open.
- **The card** (`site/lib/focus-card.js`, `command/src/focus-view.ts`): name, whose words they are (Our estimate, NWS forecast, NWS warning), when, and what is in the way. On a burn scar the days are the NWS rating for all hazards in the region, and the card says so; our own estimate by day is under More.
- **Never hidden behind a button**: a missing or approximate outline, a rating that could not be read, rain that could not be checked.
- **Weather**: an alert's forecast opens from its card, inside the lit outline. The county map's layer waits meanwhile and comes back at the same time.
- **Ways out**: Whole county, Next, and the browser's own Back. More opens Details; closing it returns to the card. When an alert ends while it is open, Command says so and shows the county.
- **On a phone** the map and card take the whole screen. The 3D map gets the card but not the dark surroundings.
- **What changed** since the last look is one orange bar in the headline, a mark on the place's name and old and new numbers on its card: [forecast-changes.md](forecast-changes.md).

## Nothing that reads milder than it is (2026-12-31)

Ryan asked how well Command answers each EOC position at a glance, then agreed to fix five things that could mislead someone who only glances.

- **The NWS risk rating is in the headline** when Hanford rates today or the next two days Major or Extreme: "NWS risk today: Sierra Extreme, Valley Major" (`officialRisk` in `site/lib/burn-scar-watch.js`). It names the first day with the worst rating. The rating is for all storm hazards. When it is old or was not read, the line is left out and nothing says the risk is low. Reports to agencies carry the same rating, or say it could not be read: [burn-scars.md](burn-scars.md).
- **Amounts from the warning** (`alertAmounts` in `site/lib/alert-list.js`): the largest snow depth and gust in the NWS text, with the height NWS ties them to. They are in the headline on a computer, on the alert's card, in its details, and above the Wind and Snow bars whenever the warning calls for more than the 12 places in the bars do. A number is taken only from a sentence that says plainly what it is; tests hold the wording of several NWS offices. On a phone the headline leaves the amounts to the card and the bars, so the map keeps its room.
- **Old road records are not current.** The County layer keeps records from past winters switched on. One with no date in the last 90 days, and no end date still to come, is counted in one line, "Older County road records", and no longer flags a care home nearby. 90 days is our choice (`ROAD_OLD_DAYS` in `site/lib/roads.js`). None of them is called open or closed, and a city's status page says when it has only older ones.
- **Not checked is not none.** Choosing evacuation zones or resident care in the list loads them. Until that ends it says "Not checked yet"; after it, the time of the check; and a failure says it does not mean there are none.
- **A flash flood day that fails** is asked for twice more. If it still fails, a whole check from the last two hours stays. Without one, the headline says "Flash flood risk not fully checked" before the highest day that was read, because the missing day may be the worst.
