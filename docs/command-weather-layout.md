# Command weather controls and Details

## Question cards (2026-12-23)

The Weather dropdown is replaced by a row of cards above the map, each a question with its answer: Rain coming?, How windy?, Raining now?, Clouds or fog?, Snow coming?. Prompted by Ryan's recording of a phone weather app: one tap per layer, one timeline, the answer as a number on a place. Taken: that simplicity. Not taken: its look, or controls floating over the map (the timeline, legend and valid time still sit below it).

- **Answers** (`site/lib/weather-answers.js`) come from forecasts already published: NWS Hanford grid rain at the river points over 72 h (`comparison-latest.json`), NWS gusts at the nine wind points over 48 h or to the last hour the HRRR wind map can show, whichever is sooner (`wind-latest.json`, `hrrr/latest.json`), NWS new snow at the two Sierra points over 72 h. A place with a missing or partial series is left out, never counted as dry. A forecast issued over 24 h ago, or a rain check over 6 h old, gives "Not available"; a rain check over 45 min old says when it was checked. Rain comes "after" its six-hour period starts, or "by" the end of the current one. Radar reads the newest scan (see below). Clouds has no computed answer, so its card only says what it shows.
- **A tap** opens the layer at the moment the answer is about. Rain, radar and clouds then play; wind and snow hold on that frame. Tap again, or the close button, to turn weather off; the strip then disappears and the map takes the space. Snow's three products are one card with a Forecast / On the ground / Snowpack switch.
- **Numbers on places** read the grid cell (HRRR gusts) or the painted amount class (WPC rain) under the shading, so the number and the colour cannot disagree. They can differ from the card, which quotes the NWS grid. An unpainted place gets no number. Where numbers would overlap, the highest stays until you zoom in.
- **Gauges** shrink to tappable dots while a question is open, except a gauge that is selected, rising, at or above a published stage, or forecast to reach one. An alert that opens its own forecast leaves every gauge card up.
- **A selected alert steps back.** From Ryan's phone recording (2026-12-23): an open freeze warning filled the county and its label covered the numbers. While a question the person asked is open, a selected alert is a thin outline, and no selected place shows its label box; the map caption still names it. Closing weather restores both. An alert that opens its own forecast keeps its full look.
- The strip holds its finished height while a layer loads, so the map does not resize (not on a phone held sideways).
- **Alerts in the list** (`site/lib/alert-list.js`): NWS alerts with the same name share one card with a line each, saying when and where in Fresno County. Each line opens its own alert; none are merged and the count is unchanged. Zone names come from the NWS zone-county file `bp16ap26.dbx`; zones outside the county are left to Details, and an alert with no known zone shows NWS's own area text. Check the list when NWS publishes a newer file.
- **Radar shows radar only.** The square blocks in Ryan's recording were GOES cloud-top cells the radar view added by itself, in colours its key does not explain. Satellite cloud tops now start off (Clouds button in Weather details). The card and each scan say what is over Fresno County, read from the mosaic's own colours inside the county outline: rain at 20 dBZ and up, faint echoes from 5 dBZ, and under 0.2% of the county counts as nothing. No echo is not proof of no rain: Details keeps the coverage caution. The 3D KHNX cells are soft-edged and use the key's colours, strongest on top; their values are not interpolated.
- On a phone, the brown alert strip is hidden when it only repeats the NWS badge above it.

Release 0.103.0 replaces the expanding map overlay with a weather strip below the actual map viewport. The map resizes around that strip; weather content cannot grow upward over the map or get clipped by its container.

## Operator workflow

- Choose **Rain forecast**, **Gust forecast**, **Observed radar**, **Observed snow cover** or **Snow forecast** in the strip. Keep the valid time and weather legend beside the timeline.
- Use **Play/Pause**, the slider and **Previous/Next** to inspect actual available periods. Radar also has **Latest**. No missing periods are synthesized.
- Open **Weather details** for issue/model times, source, method and coverage. It uses the same Details pane as selected-place evidence.
- Open **Map key** for reference layers, gauge status colors, explanations and gauge readings. The list scrolls in the pane, not over the map.
- Hover for a short map preview; tap/click a gauge or other dated readout for its complete information in Details. Cloud-top inspection uses the same path when enabled. Preview placement is constrained to the map viewport and avoids map controls.
- **Place**, **Weather** and **Map key** organize one inspector. Closing the pane preserves the location and camera. **Return to map** and the phone's **Attention / Map / Details** controls preserve the selected forecast frame.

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
