# 3D migration checklist: every page and feature

Started 2026-11-28 to track what is on the three.js county scene, what still runs on the old map engines, and which old pages can go. Companion to `docs/county-3d-plan.md` (the why and the architecture). Tick a box in the same PR that lands the work, and add the PR number.

## Short answer: swap defaults, don't remove pages yet

Only one old page was safe to remove (the ArcGIS 3D flood page), and it is gone. Everything else either has no 3D replacement yet, or is a 2D page the plan keeps on purpose (phones, printing, forms).

**No redirects.** Only Ryan and Claude use the app (Ryan, 2026-11-28), so a retired page is deleted outright and links to it are updated in the same PR. No stub pages are kept for old bookmarks.

The bigger move is to **swap defaults** rather than delete: make the 3D map the default where it already does everything the old map did, and keep the old one one click (or one URL parameter) away. Pages get deleted (no redirect) only after the 3D default has run through a real storm or exercise without anyone needing the fallback.

Two reasons not to start deleting:

1. **Command is the front door (root swap PR).** The site root (`site/index.html`) now opens Command; the classic ArcGIS app moved to `site/classic.html`, and it still holds about 15 tool areas Command does not have yet (list below). Removing it would remove those tools.
2. **Command's 3D map has no safety net yet.** It is behind `?renderer=three`, has not had staff acceptance on county machines, and nothing falls back to MapLibre if WebGL fails on a machine.

## Pages

| Page | Map today | 3D status | Recommendation | What has to be true first |
|---|---|---|---|---|
| Command (`command/`) | three.js default on desktops; MapLibre on phones, without WebGL2, on 3D failure, and at `?renderer=maplibre` | Most of the map interface done (see checklist) | **Default swapped** (PR #165) | fps check during weather playback, staff acceptance on county desktops |
| Classic Storm Watch (`classic.html`; the site root now opens Command) | ArcGIS MapView/SceneView + MapLibre | Not ported (by design: its useful layers move into Command) | **Deleted 2026-12-04** (delete-classic PR, Ryan's okay), no redirect | Every item in "Classic-only tools" is in Command or deliberately dropped |
| Flood scenarios, 3D (`flood-scenario-3js.html`) | three.js | Done | Keep, it is the 3D flood view | |
| Flood scenarios, 2D (`flood-scenario.html`) | ArcGIS MapView | 2D by design | **Keep** as the phone / weak-GPU fallback | |
| ~~Flood scenarios, ArcGIS 3D (`flood-scenario-3d.html`)~~ | — | Superseded | **Removed** (PR #164, Ryan's okay 2026-11-28), no redirect | |
| River surge (`river-3d.html`) | County engine (three.js) | Done (SceneView version already gone) | Keep | Google 3D tiles only return once the engine loads 3D Tiles (optional) |
| County scene (`county-3d.html`) | County engine | Test bed | Keep as a developer page. Take it out of Command's Views menu once 3D is Command's default | |
| Weather delivery lab (`weather-delivery.html`) | three.js default, MapLibre at `?renderer=maplibre` | Done (PR #163) | **Default swapped to 3D** (PR #164). The toggle stays so both renderers can still be timed | |
| ~~Map comparison pilot (`map-pilot.html`)~~ | — | Retired | **Removed** 2026-12-23 (Ryan's okay), no redirect. Its data bundle and shared modules stay for Command | |
| Evacuation-zone population (`zone-population.html`) | ArcGIS | 2D by design | **Keep 2D** (labels, print, CSV) | |
| Reported problem locations (`reported-locations.html`) | Leaflet | 2D by design | **Keep 2D** (printable review list) | |
| Pump readiness, rehearsal, inventory (`pump-*.html`) | ArcGIS (sign-in, location confirm) | 2D by design | **Keep 2D** (forms) | |
| EOC workspace, guides, setup, planning, terrain notes (`eoc*.html`, `*-guide.html`, `setup.html`, `planning.html`, `terrain.html`, `pump-refresh-setup.html`) | No map | n/a | Keep. Update their links and text when classic is deleted (they point at `./` and describe SceneView sources) | |

## Command 3D map (`site/lib/county-scene-map.js`)

Checked against the TerrainMap interface Command calls and the open items in the plan.

### Done

- [x] Records: polygons and lines draped, points and gauges standing on the terrain, labels (phase 2, efc122ee)
- [x] Camera: focus, overhead, restore, view bounds, camera callback; fits held while hidden (d3decaac)
- [x] Picking and hover into `onSelect` / `onInspect`; selection halo and beacon (9bfebd9d)
- [x] Context: counties, cities, burn scars, watershed outline, trigger highlights, snow and gust points
- [x] Rain forecast, observed regional radar, GOES infrared, snow cover, snowfall (draped)
- [x] Gust forecast with HRRR 10 m wind trails (9720bcd2)
- [x] GOES-18 cloud tops as a surface at altitude (0211d056)
- [x] Hanford KHNX reflectivity volume (PR #160)
- [x] Public-domain USGS imagery with Esri fallback (PR #160)
- [x] County buildings streamed from R2 (PR #161, #162)
- [x] Four acceptance viewports: 1920x1080, 1280x720, 390x844, 844x390 (d3decaac)
- [x] Briefing evidence "Show on map" with the captured camera (c20fd60e)
- [x] Views menu reaches every screen and switches 2D/3D (cd378060)

### Making 3D Command's default

Done in PR #165 for desktops. Still needed before calling it accepted:

- [x] Fall back to MapLibre automatically when hardware WebGL2 is missing or the scene fails to start, with a note under the map saying why (`command/src/renderer.ts`)
- [x] `?renderer=maplibre` / `?renderer=three` force either map; the default flipped to 3D on desktops
- [x] Phones stay on MapLibre until the 3D view passes on actual devices (touch screen under 600 px on its short side; judged by the device screen, so a narrow desktop window keeps 3D)
- [ ] Visible-pane fps run during weather playback (plan, phase 2 open item). Needs a real GPU in a visible window; the cloud container only has software WebGL and cannot reach the tile hosts
- [x] Line labels at close range: named roads, closures and detours show their name at the middle of their longest part within about 25 km
- [ ] Staff acceptance on county desktops

### Nice to have, not blocking the default

- [ ] Snapshot image of the 3D view in briefings (today the camera is captured, not the picture)
- [x] Wide weather view, Pacific to Midwest: GFS rain and wind around the local forecasts, national snow grid and radar, coast and border backdrop (branch `feat/wide-weather`; see `command-weather-layout.md`)
- [x] Third phone recording: snow pictures that waited for a touch, tile banner, clear-sky and no-rain wording, stronger light rain, labelled way back (branch `fix/phone-weather-clarity`)
- [ ] Wide view on a real iPhone: frame rate, and pinching out in 3D
- [x] HRRR forecast cloud volume: "Forecast clouds" in Command's Weather picker, ray-marched on the county scene (MapLibre keeps its own layer), with classic Watch's hour player (PR to follow this branch, `feat/command-3d-forecast-clouds`)
- [x] Raw KHNX radar samples (`radar`): dropped on the 3D map on purpose; the KHNX reflectivity volume shows the same scan. Stays a no-op
- [x] `forecastWind`: HRRR 10 m wind trails for the shown cloud hour, on the same trail system as the gust forecast (drawn at half strength under the clouds)

### Phase 4: operational 3D (not started, by code search)

- [ ] Gauge stage columns with action / flood / moderate / major marks and forecast crest
- [ ] Reservoir pool surfaces at reported elevation, release arrow at the dam
- [ ] Road closures as raised ribbons with barriers, detours dashed (today: draped lines)
- [ ] Outage and PSPS areas, buildings dark at night (today: draped)
- [ ] Evacuation zone fills with Order / Warning and labels (today: draped records)
- [ ] Cameras as pins with a facing cone, snapshot and HLS in Details

## Classic-only tools (must reach Command, or be dropped on purpose, before classic retires)

Found in the classic app's modules with no matching module in Command (code search, 2026-11-28). Each needs a decision: move into Command (any renderer), or drop. Triaged 2026-11-28 in priority order; the order is value during a flood event against porting cost.

### Moved into Command

- [x] FEMA flood zones (1% / 0.2% / Zone D): Map key toggle and "FEMA flood zones" in Explore. Off by default, loaded once for the county box from the same Esri Living Atlas copy classic used, drawn as reference context under every record on both maps (`site/lib/command-reference.js`, PR #166)
- [x] Caltrans cameras with snapshots and video: the eight curated river-area cameras as map points and searchable records; Details shows the still image with its file time and plays HLS video on demand. Media is withheld when the catalog check fails or is overdue (PR #166)
- [x] County sandbags and yards: every county sandbag record as a searchable reference with status, hours where the county page lists them, and an "Sandbag sites" overview on the map. Address-only sites are listed with a map gap, never an inferred point (PR #166)

- [x] DWR flood-fight layers and supply planning: DWR flood-fight supply locations (with every reported inventory quantity and the inspection age) and DWR offices in Fresno County, read live from the dashboard's public services as searchable records with a "DWR flood-fight supplies" overview. A selected site shows nearby gauges on the map and reviewed road records in Nearby concerns (PR #167). Not carried over: Classic's 10/25/50 km river-area radius picker with WPC rainfall per area, and the background layers (levees, levee agencies, rivers, flood-fight regions, hydrologic regions). The levee service is already gone at DWR ("Service not found" in the catalog); Command has its own waterways and watersheds

- [x] Release and gauge trends; reservoir watch summary; Pine Flat telemetry: the Millerton and Pine Flat river records show the release beside each downstream gauge on one 72 h back / 72 h ahead clock, with planned releases marked, the reservoir change summary, and Pine Flat near-dam stage (PFQC1, HADS) where the bundle carries it. River records no longer link to Classic's reservoir view (release-trend PR). Not carried over: Classic's 72/168 h window switch and per-sample data table

- [x] Power network and power-area buildings: a Map key toggle draws the published PG&E and SCE lines, circuits and substations (`data/power-network.json`) on both maps, grey when a source check is failed or overdue. An active outage or PSPS record with a published area gets "Check buildings and circuit" in Details: building footprints overlapping the area (`data/power-buildings/`), with address and height counts and the first 40 addresses, plus the exact circuit match where SCE publishes one. Power records no longer link to Classic's power view (power PR). Facility power is covered by Nearby concerns for authorized facilities; the circuit-vicinity facility and pump list moves with Drainage. Not carried over: building footprints drawn on the map, and Classic's per-circuit highlight and network search
- [x] Forecast review: every river record has a "Forecast models" section in Details (precipitation spread with each source's 24 h total, wettest-period and wind peak-period separation, sample window and check time), and "Forecast model differences" in Explore opens one record ranking the river areas by precipitation spread, unknowns last (forecast-review PR). Read from the comparison already in the published river bundle, so comparisons older than 45 minutes show as unknown. Not carried over: Classic's rain / wind-timing sort switch, the manual "check now" live collection and the per-source time-series comparison pane
- [x] Waterway and irrigation connections: the seven documented supply relationships in `data/irrigation-sources.json` are searchable reference records, each on the Millerton, Pine Flat or Mendota reference point it is located by (never an intake or route), with its district sources and their limits. "Waterway & irrigation connections" in Explore opens the register with every source and the district coordination list, linking to the planning guide and the data request text (waterway PR)
- [x] Planning questions: the 112 prepared questions in `data/planning/questions.json` (flood zones and sandbags, dams, levees, critical-facility power) are searchable reference records with why each is asked, who answers it, nearby sites and the flood-zone pocket outline where there is one. "Planning questions" in Explore opens the overview with counts and each city's flood-zone exposure (planning-questions PR). Not carried over: Classic's answered / changed state per question, CSV export, the live gauge-threshold and snow-fleet questions, and dam failure scenario links
- [x] Snow fleet (Samsara): "County snow fleet" in Explore opens readiness counts by type, repair priority (plows first) and priority 1–2 routes needing a pass; each unit is a searchable record on the map coloured by status, grey when the feed is stale, hidden when it has stopped. Before the collector publishes `data/snow-fleet/latest.json` it says the feed is not connected; `?snowfleet=sample` previews the Oct 29 export (snow-fleet PR). Missed in the 2026-11-28 triage. Not carried over: snow-route colouring by last pass (the feed has no routes yet), County yard and fuel-site context, and the in-shop planning questions

### Port next (recommended order)


- [x] Pump and facility power: an authorized pump or county facility shows "Utility power" in Details, naming any active PG&E or SCE outage or PSPS polygon that contains it (exact containment, no buffers), as Classic's pump power review did (pump-power PR)
- [x] Drainage connections: an authorized pump's Details has "Trace nearby FMFCD pipes" (250 / 500 / 1,000 m). It reuses Classic's FMFCD reads and candidate trace and draws upstream, downstream, both-way and unconfirmed candidates with the selection. A pump off the pipe network is never snapped; pipe ends within 25 m are offered as a start you choose. Proposed and design records are excluded (drainage-trace PR). Not carried over: the planned / unknown layer toggles and the per-record list. Needs a signed-in check on Ryan's Mac
- [x] Drainage review queue, backup readiness and pump assignments: with authorized sites loaded, a private "Drainage review · authorized pumps" record ranks pumps the way Classic did (utility power + WPC 72 h rain first, then power, rain, readiness, assignments), using Classic's `assessDrainagePumpPower` and `pumpTasks`. A pump's Details shows owner readiness and assigned follow-ups with Classic's "Confirm readiness" and "Assign follow-up" forms. The Work panel no longer links to Classic for pump assignments (drainage-review PR). Roads and facilities near a pump are in Nearby concerns rather than the queue. Not carried over: basins (Command loads pumps only), FMFCD code grouping, and the frozen briefing handoff. Needs a signed-in check on Ryan's Mac
- [x] Classic's "facilities and pumps near this circuit" list (`power-nearby-*`): ported, Ryan chose to keep it (2026-12-03). With the utility layer on, click a published line or circuit on either map to open it; "County sites near this line" lists authorized FMFCD pumps (with readiness) and county facilities within 0.5 / 1 / 2 / 5 miles of every published part, nearest 12 of each. A matched circuit in an outage record's "Buildings and circuit" check shows the same list (nearby-sites PR)

### Already covered in Command, or by a kept page

- [x] Map search for lakes, streams, roads and assets: Command's search uses the same name indexes (roads, waterways, waterbodies) and now includes sandbag sites and cameras. Classic's ArcGIS address geocoder is not carried over (no county address search in Command yet)
- [x] Briefing nearby-record search around gauges and dams: Details "Nearby concerns" lists mapped records near any selection
- [x] Population: ACS / AFN / zone population panels: evacuation zones in Command link to `zone-population.html`, which stays (2D by design)
- [x] Inundation scenario fly-to and in-map playback: Command links to `flood-scenario-3js.html`; in-map playback becomes the phase 4 scenario layer, not a classic port
- [x] Mission follow-up: Command's "Assign verification" saves a Work follow-up on any record, including the planning questions below, and Work lists outstanding follow-ups for the selected incident

### Dropped (Ryan, 2026-11-29)

- [x] Basemap gallery and Google Photorealistic 3D: the county scene replaces both. Deleted with classic, not ported

### Port later (Ryan kept these, 2026-11-29)

- [x] Waze reports: "Waze reports" in Explore (and the "Waze reports" type filter) reads the same `data/waze-latest.json` snapshot Classic did. Each report and unusual-traffic segment is a record on the map, coloured by category, grey when the feed check is overdue; flooding reports and Medium+ or worsening traffic ask for review as planning items (never above official alerts), closures and hazards stay reference with an overview count, as Classic's summary row did. Waze credit on every record. Until the collector publishes (partner key `WAZE_FEED_URL` + `WAZE_PUBLISH`), it says the feed is not published rather than showing zero (waze-badge PR). Not carried over: the per-report "nearby Caltrans cameras" box (Details "Nearby concerns" lists cameras near any record)
- [x] Phone alert summary (NWS badge): on phones the incident strip carries "NWS · 1 warning / 2 alerts / no alerts / checking / unavailable / outdated", Fresno County scope (Classic counted five counties), red for warnings and amber when the check failed or is over 7 minutes old. Tapping opens the first warning, else the first alert (waze-badge PR)

### Also needed before classic is deleted

- [x] Care facility records in Command linked to `../?view=watch&care=1` (classic). Now they link to the CDPH facility source, and a facility inside an active published outage or PSPS polygon goes to review with that record named, as Classic's care review did (care PR)
- [x] The private Work panel linked "Open County Watch for pump assignments" to `../?view=watch`; replaced by pump Details (drainage-review PR)
- [ ] Check FEMA zones, cameras and sandbag points on Ryan's Mac in both `?renderer=three` and `?renderer=maplibre` (the cloud container cannot reach services.arcgis.com, cwwp2.dot.ca.gov or the map tiles, and has no hardware GPU)

## Removing MapLibre

Added 2026-12-01 (Ryan asked whether MapLibre is still needed). Not on desktops, but it is still the only map in four places, so it stays until each one below is ticked. Keeping it means every weather feature is built twice (once per renderer) and about 1.7 MB of vendor files ship. The three.js map does not depend on MapLibre: it only keeps MapLibre's camera (`{center, zoom, pitch, bearing}`) and method names so Command can swap renderers.

Where MapLibre is still the map, in the order it can be retired:

- [ ] **Phones.** Command uses MapLibre on touch screens under 600 px (`command/src/renderer.ts`). Check the 3D view on a real iPhone and Android phone (frame rate, touch camera, layout at 390x844 and 844x390), then remove the phone rule. Needs Ryan with the phones; the cloud container has no GPU
- [ ] **Fallback on weak or failing machines.** Command falls back to MapLibre without hardware WebGL2 or when the scene fails to start. After the visible-pane fps run and staff acceptance on county desktops (see "Making 3D Command's default"), replace the fallback with a plain note that the 3D map needs a newer browser or GPU, and point to the 2D pages that stay
- [x] **Classic Storm Watch.** Deleted 2026-12-04 (delete-classic PR). `watch-terrain-map.js` is now only Command's phone and fallback map
- [ ] **Comparison pages.** ~~Retire `map-pilot.html`~~ (done 2026-12-23). Still to do once the renderer decision is final: drop the `?renderer=maplibre` option from the weather delivery lab (`weather-delivery-renderer.js`)

When all four are ticked, in one PR:

- [ ] Delete `site/lib/watch-terrain-map.js`, `watch-terrain-fit.js`, `pilot-map.js`, `hanford-volume-layer.js` and `site/vendor/maplibre-6.15.0/`
- [ ] Trim the MapLibre-only parts of shared modules, keeping what the 3D map uses: `watch-wind-trails.js` (keep `sampleForecastWind`), `cloud-top-inspection.js`, `watch-regional-radar-ui.js`, `command-gust.js`, `map-preview.js` (MapLibre control selector)
- [ ] Remove the `maplibre` renderer from `command/src/renderer.ts`, the Views menu 2D/3D switch, the `watch-terrain-map` module entry in `command/src/module-loader.ts` and `module-contracts.ts` (move the `TerrainMap` type onto `county-scene-map.js`), and the MapLibre entries in the import maps (`npm run build:import-map`)
- [ ] Update the plan, this checklist and the README; record the removal in the log below

## Infrastructure

- [x] R2 bucket `fsw-county-3d` public, CORS set, tiles published (PR #161, #162)
- [x] Tile and manifest retry with backoff for r2.dev rate limits (PR #162)
- [ ] Custom domain for the R2 bucket (r2.dev is rate limited and not meant for production)
- [ ] Pages dispatch Worker: re-set its GitHub token secret (401 Bad credentials since 2026-11-28 04:52 UTC), so feeds publish every 15 minutes
- [ ] Sharper terrain: 3DEP 1 m lidar after the vertical-datum check (Stage B)

## Removal log

Record each page removed or redirected, with the PR and Ryan's okay.

- 2026-11-28, PR #164: deleted `flood-scenario-3d.html` and `flood-scenario-3d.js` (ArcGIS SceneView flood page, superseded by `flood-scenario-3js.html`). No redirect. Ryan's okay in the project thread.
- 2026-11-28, PR #165: Command defaults to the 3D county map on desktops, with automatic MapLibre fallback; MapLibre at `?renderer=maplibre`.
- 2026-11-28, PR #164: weather delivery lab defaults to the 3D county map; MapLibre at `?renderer=maplibre`.
- 2026-11-28, PR #166: FEMA flood zones, Caltrans river-area cameras and county sandbag sites moved into Command. Classic keeps its copies until it is deleted.
- 2026-11-29, PR #166: basemap gallery and Google 3D dropped (Ryan's choice); Waze and the phone NWS badge stay on the port list.
- 2026-12-04, waze-badge PR (#181): Waze reports and the phone NWS badge moved into Command, the last Classic-only tools.
- 2026-12-04, delete-classic PR (Ryan's okay): deleted `site/classic.html`, `site/app.js`, `site/scenario-config.js`, Classic's stylesheets and the 48 modules in `site/lib` only Classic used, with their 16 tests. No redirect; links in the guide pages now open Command. 46 Classic-era modules stay because tests of kept code still import them; prune them separately.
- 2026-11-29, PR #167: DWR flood-fight supplies and offices moved into Command.
- 2026-11-30, PR #168: reservoir release and downstream gauge trends moved into Command; river records stop linking to Classic.
- 2026-12-23, retire-map-pilot PR: deleted `map-pilot.html`, `map-pilot.js` and `map-pilot.css` (MapLibre / ArcGIS comparison page). No redirect. Ryan's okay in the project chat. The `map-pilot-latest.json` bundle, its collector and the shared `pilot-*.js` modules stay because Command reads them.
