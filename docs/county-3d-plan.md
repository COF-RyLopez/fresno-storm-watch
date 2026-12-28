# Fresno County in 3D: porting Storm Watch to three.js

Page-by-page status and what is left: `docs/county-3d-checklist.md`.

Started 2026-11-27. A working plan, written after the three.js flood-scenario pages (PR #156, #157, draft #158) proved the renderer. Update it as phases land; the change log at the end records what changed and what was measured.

## Why

Emergency managers need one picture of what is happening and where: which water is rising, which roads are cut, where the storm is, who is in the way. Today that picture is spread across four map engines (MapLibre, ArcGIS 2D, ArcGIS SceneView, Leaflet), flat semi-transparent weather overlays on a dark hillshade, and lists that carry most of the meaning. The three.js flood pages showed that a single scene can make the same data legible at a glance: terrain and real imagery, water that sits in the landscape, buildings that change colour as water reaches them, traffic, all on one clock, at 45 fps on a laptop.

The goal is one fast 3D county scene, built once and kept loaded, with live sources layered onto it as they arrive.

## Ground rules (carried over from existing decisions)

These come from `docs/command-calcite-shell-spec.md`, `command-module-weather-ownership.md`, `command-weather-clarity.md`, `command-preview.md` and `performance-080.md`, and still apply in 3D:

- Observations, published forecasts, reference layers and hypothetical scenarios stay visibly distinct. Missing, stale or unknown coverage is shown as such, never as zero or clear.
- No invented data: no interpolated radar scans or forecast frames, gaps stay gaps, no fabricated river velocity or water surfaces from point gauges. Modelled surfaces (flood scenarios) are labelled as models.
- Terrain is reference context. Placing modelled water on lidar terrain needs a vertical-datum check first.
- One persistent map, place, camera, weather product and clock across Watch, Work and Briefing. Timeline, legend and valid time sit below the map, not over it.
- Private data stays in memory, out of URLs and public files. No new feeds or permissions without review.
- A 2D view stays available (Overhead, and a MapLibre fallback for phones or weak GPUs).
- Reduced motion is honoured; nothing autoplays on return.

## Audit (2026-11-27)

### Screens

| Screen | Map today | 3D value | Plan |
|---|---|---|---|
| Command Watch | MapLibre terrain + hillshade, GeoJSON records, raster weather overlays | High | New three.js renderer behind the existing map seam (below) |
| Command Work, Briefing | None (records, forms, versioned briefings) | Low | Keep. Briefing "captured evidence" gains a 3D camera + snapshot |
| river-3d | ArcGIS SceneView (+ optional Google 3D Tiles) | High | Port: surge tubes on DEM-sampled river lines, profile from the same DEM |
| flood-scenario-3js | three.js | Done | Becomes a scene layer; extract its engine |
| flood-scenario-3d | ArcGIS SceneView | Superseded | Deleted 2026-11-28 (PR #164) |
| flood-scenario (2D) | ArcGIS MapView | Fallback | Keep for phones / low GPU |
| index.html (legacy Storm Watch) | ArcGIS MapView/SceneView + MapLibre sub-map, ~25 live layers | Medium | Do not port wholesale; its useful layers move into Command layers |
| weather-delivery (lab) | MapLibre terrain | Medium | Test bed for three.js weather texture delivery |
| map-pilot (harness) | MapLibre + ArcGIS | Retired | Deleted 2026-12-23: Command's default is settled, so the engine comparison is no longer needed |
| zone-population, reported-locations, pump-readiness | ArcGIS / Leaflet | Low / none | Keep 2D: labels, print, CSV, location confirmation |
| eoc, guides, setup, planning, pump admin pages | None | None | Keep |

### The seam in Command

Every map call in Command goes through one object, `createWatchTerrain` in `site/lib/watch-terrain-map.js`, loaded through the allow-listed module loader (`command/src/module-loader.ts`, `module-contracts.ts`). `main.ts` and `weather-controller.ts` never touch MapLibre. The interface is about 20 methods: `set` (records FeatureCollection), `focus`, `overhead`, `restore`, `resize`, `watershed`, `context`, `highlightTriggers`, `viewBounds`, `rain`, `gust`, `gustPoints`, `snowCover`, `snowfall`, `snowPoints`, `regionalRadar`, `cloud`, `cloudTops`, `radar`, `radarVolume`, `forecastClouds`, `forecastWind`, `destroy`, plus callbacks `onSelect`, `onInspect`, `onCamera`, `onError`. Raster methods take a Web Mercator PNG plus four corners and return `Promise<boolean>` (false = not displayed, which stops playback).

So the port is: write `county-scene-map.js` with the same interface in three.js, add it to the loader allow-list, select it with a flag, and switch the default after acceptance. The attention list, search, timelines, private records and briefing code do not change.

Record features carry `id, name, kind (gauge, area, reservoir, power, road, alert, zone, facility, burn-scar, nws-corridor, trigger, gust), color, detour, gaugeDisplay, readout, hoverText, label`; Multi* geometries must be handled explicitly.

### Data

38 feeds were inventoried (details in the audit notes of this PR). For the 3D design they fall into four groups:

- **Already 3D, already prepared every 15 minutes:** HRRR cloud, rain and snow voxels (100×96×104, 0–16 km, 12 forecast hours), KHNX radar reflectivity Zarr volume (24×48×64, 0–12 km, last hour), KHNX raw radar samples (≤150k points/scan, external host), GOES-18 cloud-top height mesh (≤300k vertices, ≤20 scans). Three of these have WebGL layers in the repo that Command currently switches off.
- **Real-valued surface grids:** HRRR wind u/v, gust and rain rate (201×176, 49 hourly frames), MRMS observed rainfall (101×80, 24 h).
- **Colour-classed images (drape only):** WPC QPF, NDFD snowfall, IMS snow cover, nowCOAST radar mosaic, GOES infrared, WPC probability.
- **Vector features needing terrain placement:** NWS alerts, NWPS/USGS gauges, CDEC reservoirs, road closures and detours, PG&E/SCE outages and PSPS, evacuation zones, care facilities, sandbags, yards/fuel/pumps (some private), cameras (8 Caltrans D6 with JPEG + HLS), burn scars, cities, watersheds, Waze (private key).

County-wide base data in hand: Overture buildings (368,492 footprints, 79% with heights, 35 MB in 0.05° tiles), USGS 3DHP waterways and waterbodies (vector tiles, 113 MB), flood-scenario footprints. Not in hand: any county DEM, imagery mosaic or mesh. Every page streams Terrarium, Esri World Imagery, Esri World Elevation or Google tiles at runtime.

Budget: `site/` is 283 MB of GitHub Pages' 1 GB, before generated weather. A pre-rendered county base must live elsewhere (Cloudflare R2, already used by the KHNX samples host).

## Architecture

### One engine, many layers

`site/lib/county3d/` (vendored three.js 0.187, no new dependencies to start):

- **Scene core:** renderer (reversed depth buffer, log-depth fallback, ACES), sky and sun at the real sun position for the scene clock (night matters in an incident), PMREM environment, fog, shadow window that follows the camera, adaptive resolution that drops DPR when frames run long.
- **Frame:** Web Mercator metres from a county origin, x east, y up, z south, heights scaled by k = 1/cos(lat) (as in the flood page). Every layer converts lon/lat through one `project()`.
- **Terrain:** a quadtree of tiles (heightmap + imagery per tile, skirts, LOD by screen-space error), with a ground-height query for placing features and a GPU height texture for draping.
- **Layers:** each layer declares `kind` (observation, forecast, reference, scenario, private), its time behaviour, and implements `update(clock)`, `pick(ray)`, `dispose()`. Layers never invent frames; a layer with no frame for the clock time shows its gap.
- **Clock:** one scene clock (now, a past observation time, or a forecast valid time), owned by the existing weather controller in Command. The renderer only displays.
- **Picking and labels:** GPU-friendly raycast on simple proxies; labels as a bounded set of HTML elements positioned each frame, hidden when occluded by terrain.

### The county base, in two stages

- **Stage A, streamed (no hosting change):** the quadtree reads Terrarium elevation (z8–z14) and Esri World Imagery (z9–z17) live, exactly as the current pages already do, with attribution. Covers Fresno County and the upstream Millerton/Pine Flat watersheds, bounds [-120.92, 35.91, -118.33, 37.74].
- **Stage B, pre-rendered:** the same tile layout, built once from public-domain sources: USGS 3DEP (1 m lidar where available, 1/3 arc-second elsewhere, after the datum check) and USDA NAIP imagery (0.6 m), plus county-wide Overture buildings packed per tile in the `FP3J` binary layout. Hosted on R2. The client only changes a URL template. Rough size: valley floor at full detail and mountains coarser is low single-digit GB.

### How each feed should look

| Feed | 3D treatment | Kind |
|---|---|---|
| NWS alerts | Draped fill and a low translucent curtain along the polygon edge, colour by category; ends at expiry | Official |
| KHNX radar volume (Zarr) / samples | Raymarched reflectivity volume at true altitude; rain shafts only below observed echoes | Observation |
| Regional radar mosaic | Draped on terrain at county scale; volume takes over near KHNX | Observation |
| GOES-18 cloud tops | Cloud ceiling surface at retrieved altitude, soft-shaded; inspectable height | Observation |
| HRRR condensate | Volumetric cloud field per forecast hour | Forecast |
| HRRR wind / gust | Wind particles advected by u/v at 10 m, coloured by gust class | Forecast |
| MRMS rainfall | Draped accumulation; optional columns per basin | Observation |
| WPC QPF | Draped six-class bands under roads and waterways | Forecast |
| IMS snow cover / NDFD snowfall | Snow on the terrain shader (mask), snowfall bands draped | Observation / forecast |
| NWPS / USGS gauges | Stage column at the gauge: current stage against action/flood/moderate/major marks, forecast crest marker, stale clock | Observation + forecast |
| CDEC reservoirs | Lake surface at the reported pool elevation (storage→elevation table), release arrow at the dam | Observation |
| Road closures / detours | Raised ribbons on the road, closure barriers, detours dashed | Official |
| PG&E / SCE outages, PSPS | Shaded polygons; buildings inside go dark at night | Observation |
| Evacuation zones | Draped zone fills (Order / Warning), zone labels, population on demand | Official |
| Cameras | Pins with a facing cone; snapshot and HLS in Details | Observation |
| Facilities, sandbags, pumps | Simple 3D markers; private ones only when signed in | Reference / private |
| Burn scars, cities, watersheds | Draped outlines | Reference |
| Flood scenarios | The existing scenario layer (water, buildings, traffic) | Scenario |
| River surge (river-3d) | Tubes along DEM-sampled river lines | Illustrative |

### Performance budget

16.7 ms per frame on a recent laptop at DPR 2 for the county view with weather on; 33 ms floor on staff desktops; adaptive resolution before dropping features. Measure with the visible-pane method below. Phones keep the MapLibre renderer until the 3D view passes on actual devices.

## What the flood-scenario work taught us

Measured on Big Dry Creek, Mac, Chrome, 2026-11-27:

- Decode data off the main thread. Moving depth PNG decode to a worker took main-thread stalls over 20 ms from 27 to 0 (worst 49 → 18 ms).
- Never allocate GPU textures per frame. A two-texture pool refilled in place took the frame after a time step from 116 ms to 17 ms. A WebGL DataTexture cannot change size after first upload; make a new one only when the size changes.
- Measure honestly. A hidden browser pane throttles rAF to about 2–11 Hz; only a visible window gives real fps. `gl.finish()` does not block in Chrome on this Mac; a 1-pixel `readPixels` after `render()` gives real GPU time. A MessageChannel ping loop finds main-thread stalls that interval timers miss.
- Water reads as water when it behaves like water: Beer-Lambert absorption so shallow water shows the ground, reflections of the scene's own sky, and ripples and foam carried along the flow. For scenarios the flow comes from the modelled water-surface slope (Manning speed); for live rivers this is not allowed (no fabricated velocity).
- Sample what is drawn. Wall water lines were 0.4 m off until they used the water mesh's own triangle interpolation and a ground texture at one texel per mesh vertex. The depth raster also reads dry inside many building footprints.
- Tone mapping hides subtle cues: a 30–60% darkening on sunlit walls is invisible after ACES. Make operational cues strong.
- Results so far: 45 fps on the flood page (p99 34 ms) before the realism pass; GPU 6.3 → 10.4 ms after see-through water, sky reflections, flow, hip roofs and water lines.

## Phases

Each phase ends with tests, `npm run check`, screenshots at the acceptance viewports and a visible-pane fps check, and an entry in the change log below.

1. **Engine and county base (Stage A).** Extract the scene core from the flood page into `site/lib/county3d/`. Quadtree terrain with streamed elevation and imagery over the full county bounds. A standalone `county-3d.html` to measure it. Flood page moves onto the shared core.
2. **Command adapter.** `county-scene-map.js` implementing the TerrainMap interface: records (polygons, lines, points, gauge columns, closures, facilities), context (counties, cities, burn scars, watershed outline), draped rasters (rain, gust, snow, regional radar, GOES IR), focus/overhead/restore/camera callbacks, picking into `onSelect`/`onInspect`. Behind `?renderer=three`. MapLibre stays the default and the phone renderer.
3. **Weather in 3D.** Port the radar volume, GOES cloud-top surface, HRRR cloud volume and wind trails onto the core; snow on terrain; rain shafts under observed echoes.
4. **Operational 3D.** Gauge stage columns, reservoir pool surfaces, closure ribbons, outage darkening, evacuation zones, cameras.
5. **Pages.** Port river-3d; retire flood-scenario-3d; add three.js to weather-delivery for benchmarking (map-pilot was retired instead, 2026-12-23).
6. **Pre-rendered base (Stage B).** Build pipeline for 3DEP + NAIP + Overture tiles, datum check, hosting on R2.
7. **Switch the default** in Command after staff acceptance on actual devices.

## Decisions needed

1. Hosting for the pre-rendered base (Stage B): an R2 bucket and public URL, a few GB. Until then Stage A streams public tiles.
2. Imagery: keep streaming Esri World Imagery (current practice, no offline copy) and pre-render NAIP (public domain) for Stage B. Recommended.
3. Google Photorealistic 3D Tiles for urban close-ups: the key already exists in the workflow, but it needs a 3D Tiles loader and Google's display terms (no caching, logo). Optional, later.
4. When to make three.js the default in Command: after acceptance at the four viewports and on staff machines.
5. The KHNX raw-sample feed is served from `frog-demo.ryanlopez.tech`, outside this repo. Keep, or move it into the workflow like the Zarr volume.

## Change log

- 2026-11-27: Plan written from a full audit of the repo (screens, Command map seam, 38 data feeds). Flood-scenario pages: #156 merged (three.js page), #157 merged (worker decode, texture pool), #158 draft (water realism, flow, roofs, water lines).
- 2026-11-27, phase 1 (commit 06d4ef7c): `site/lib/county3d/` (frame, quadtree terrain, scene core) and the `county-3d.html` test bed. Whole county and watersheds streamed from Terrarium + Esri imagery, z16 close-ups, no cracks. Mac/Chrome, visible pane, 1.47 M px canvas: overview GPU 4.6 ms and cold load 0.9 s; downtown Fresno close-up GPU 3.9 ms (282 tiles, 13.7 s to fully load); 60 fps.
- 2026-11-27, phase 2 first cut (commit efc122ee): `site/lib/county-scene-map.js` gives Command a three.js map behind `?renderer=three` (MapLibre stays default). Records, context and weather images are draped onto the terrain; gauges and points stand on it; camera, fit, overhead, picking and hover follow the existing interface. Checked by hand: alert select and fit, 72 h rain forecast, observed radar, GOES IR, gauge readout. GPU 3.4 ms, 59 fps at a 764x1038 px map. Learned: the county needs a night floor (moonlit key light) to stay readable after dark; wide fits need coarse context terrain and a wider drape so regional alerts are not cut at the county edge; MapLibre zoom must be converted with the scene camera's field of view.
- Still open in phase 2: Work/Briefing captures with the 3D camera, phone layout and the four acceptance viewports, labels for lines at close range, a visible-pane fps run during weather playback.
- 2026-11-27, UX walkthrough of Command Watch on the 3D map (commit 9bfebd9d): every Watch control exercised. Fixed: road records with no county name or location text are named from their map line ("Detour · 4.4 mi W of Fresno"), labelled as derived; the selected place gets a halo and a beacon with its name and status, so the map answers "what am I looking at"; the map caption shows the place's status instead of a generic line. Earlier the same day a north-south mirror in the drape (CanvasTexture flipY) was found by Ryan and fixed (9d0083f9).
- 2026-11-27, phase 5 start: river-3d moved from the ArcGIS SceneView to the county engine (network draped, surge pulses as tubes, profile sampled from the scene terrain; 60 fps while playing the exercise data). Google 3D tiles are not available there until the engine can load 3D Tiles. The ArcGIS 3D flood page now redirects to the three.js flood page with its scenario; the 2D flood page gained a "Realistic 3D" link.
- 2026-11-27, step 1 (d3decaac, c20fd60e): Command's 3D map checked at 1920x1080, 1280x720, 390x844 and 844x390. Fits requested while the map is hidden are held until it has a size, the last fit follows size changes until the person moves the camera, the beacon label slides to stay on screen, and the credit line shortens on phones. Briefing's captured evidence gains "Show on map" (place + captured camera; the weather frame is not replayed).
- 2026-11-27, step 2 (0211d056, 9720bcd2): GOES-18 cloud tops drawn as a surface at their altitude under Observed radar (about 1.7 ms GPU at 3 Mpx after baking light into vertex colours; double-sided transparent PBR cost about 15 ms). HRRR 10 m wind trails with the gust forecast, labelled as sped up. Not yet: the Hanford radar volume in Command, HRRR cloud volume. Note: Esri World Imagery changes source between zoom levels, which shows as a colour seam in some close views; a pre-rendered NAIP base would remove it.
- 2026-11-27, step 3: a Views menu in Command's header reaches every other screen, grouped (3D views; maps and records) with one line on what each is for, and switches between the standard map and the 3D preview for the same place. The flood, river and county pages return to Command.
- 2026-11-27 (branch feat/radar-volume-3d): Hanford KHNX reflectivity volume under Observed radar in the 3D map (cells >= 20 dBZ as boxes at true extent and altitude, paired within 10 minutes before the displayed scan; ray-marching cost about 11 ms and was replaced). 2D pages tidied: the zone-population map shades zones by approximate residents, shows names from far out and residents up close, and opens on the zones; zone population, reported locations and pump readiness link back to Command. The 3D map now streams USGS National Map imagery (public domain, NAIP-based, zoom 16), falling back to Esri per tile: one consistent source, no Esri zoom-level seams, no licensing question for the base imagery.
- Finding: the Pages workflow's 15-minute cron is not running that often. GitHub ran scheduled deploys at about 8-10 hour intervals on 2026-11-26/27; feeds the browser reads from the published site (GOES cloud tops, KHNX volume, HRRR, MRMS, NDFD, prepared WPC) were 2+ hours old when checked, and freshness limits correctly fell back. Pushes to main also refresh them. A dependable 15-minute collector needs a scheduler outside GitHub cron (e.g. a Cloudflare Worker cron writing to R2) — see Decisions.
- Stage B status: USGS imagery streaming covers the public-domain imagery goal without hosting. Still open: sharper-than-Terrarium terrain (3DEP 1 m lidar after the datum check) and county-wide Overture buildings in the scene, which need prepared tiles and a host (R2).
- 2026-11-27, R2 hosting and county buildings: `scripts/build-county3d-buildings.mjs` packs the repo's Overture footprints (release 2026-10-21.0) into 773 zoom-13 BLD1 tiles (368,492 buildings, 290,349 with a height; 19.5 MB gzipped). `site/lib/county3d/buildings.js` streams them around the view target when the camera is within about 14 km, builds walls and roofs (hip roofs on small simple houses) in a worker, and seats each building on the terrain under its centre; it runs in the county test bed and in Command's 3D map. Downtown Fresno (4 tiles, about 0.79 M triangles): +1.8 ms GPU, no main-thread long tasks from tile builds; building the geometry on the main thread had stalled frames by hundreds of ms. Tiles come from `CONFIG.county3dBaseUrl` (the R2 bucket `fsw-county-3d`, created) or, when it is empty, from locally built tiles. `.github/workflows/county3d.yml` builds and syncs them to R2 (manifest last). Needs from Ryan: an R2 API token and three repository secrets, public access and CORS on the bucket, then the URL in config.js.
- 2026-11-27, stale-feed fix (to deploy): `services/pages-dispatch/` is a Cloudflare Worker whose cron (7,22,37,52 each hour) calls GitHub's workflow_dispatch for pages.yml, so publishing no longer depends on GitHub's own cron. Needs a fine-grained GitHub token (Actions read/write on this repo only) as its secret and a `wrangler deploy`.
- 2026-11-28, phase 5 (weather delivery lab): `weather-delivery.html?renderer=three` draws the recorded WPC forecast on the shared county scene through the same TerrainMap interface Command uses (`county-scene-map.js`); MapLibre stays the default and the header links between the two. The delivery measurement is unchanged (it ends when validated data is ready, before paint), so both renderers time the same thing. Fixed in the shared adapter: it forced `position: relative` on any host without an inline position, which collapsed hosts the page positions absolutely (the lab's map was cut to two thirds of its height); it now only positions a static host. Command's map box is unchanged (checked: host and viewport rects match). Next still-2D item in this phase: map-pilot.
- 2026-11-28, page retirement (PR #164): `docs/county-3d-checklist.md` tracks every page and feature. The ArcGIS 3D flood page is deleted outright (only Ryan and Claude use the app, so retired pages get no redirects), and the weather delivery lab now opens on the 3D county map, with MapLibre at `?renderer=maplibre`.
- 2026-11-28, phase 7 for desktops (PR #165): Command opens on the three.js county scene. MapLibre is used on phones, when hardware WebGL2 is missing (probed with failIfMajorPerformanceCaveat), when the scene throws on start (the map is rebuilt on MapLibre with a note saying why), and at `?renderer=maplibre`. Named lines (roads, closures, detours) are labelled up close. Still open: visible-pane fps during weather playback and acceptance on county desktops.
- 2026-11-28, classic retirement, first tools (PR #166): FEMA flood zones (Map key toggle, drawn under every record and culled to the drape canvas in 3D), the eight Caltrans river-area cameras (map points; Details shows the still image with its file time and plays HLS on demand) and county sandbag sites (searchable references with an overview on the map) moved into Command through one renderer-neutral module, `site/lib/command-reference.js`. The remaining classic-only tools are triaged in the checklist; three are proposed for dropping.
- 2026-11-29, classic retirement, DWR flood fight (PR #167): DWR flood-fight supply locations and DWR offices are Command reference records, queried live as Esri JSON in WGS84 from the dashboard's public services (`loadDwrFloodFight`, `dwrConcerns` in `command-reference.js`). Inventories stay inspection reports with their age; failures keep the last returned sites, marked as retained.
- 2026-11-30, classic retirement, release trends (release-trend PR): `releaseTrend()` in `command-data.js` reuses Classic's `buildReleaseTrend` on the published bundle and attaches a compact series set to the Millerton and Pine Flat river records; `command/src/release-trend.ts` draws them as small multiples on one clock in Details. Upstream reaches get no release trend, as in Classic.
- 2026-11-30, classic retirement, power (power PR): `loadPowerNetwork` and `powerAreaReview` in `command-reference.js` reuse Classic's network validation, building target and circuit matching. The network is an off-by-default Map key layer drawn on both renderers; the building and circuit check runs on demand from a power record's Details. Nothing in it claims who has power.
- 2026-11-30, classic retirement, forecast review (forecast-review PR): `forecastReview()` in `command-data.js` turns the bundle's merged forecast difference (`mergeForecastReviews`) into plain items for a river record's Details, and a `forecast-differences` reference record ranks the areas the way Classic's `rankDifferences` did. No new fetches.
- 2026-11-30, classic retirement, waterway connections (waterway PR): `waterwayConcerns()` in `command-reference.js` turns the irrigation source register into reference records anchored on existing reservoir and gauge points; a new "Waterway connections" feed job reads it with the reservoir and river watchlists.
- 2026-11-30, classic retirement, care records (care PR): care facility records stop linking to Classic; `careUtilityAreas()` in `command-data.js` puts a facility under review when an active utility polygon contains it. Point-only utility records never match.
- 2026-11-30, classic retirement, planning questions (planning-questions PR): `planningQuestionConcerns()` in `command-reference.js` validates the prepared questions with Classic's `validateQuestions` and orders them with `questionsFor`; a "Planning questions" feed job loads them once per refresh.
- 2026-11-30, classic retirement, pump and facility power (pump-power PR): Details for authorized pumps and facilities reuse `careUtilityAreas()` against the loaded utility records. Nothing is matched by distance.
- 2026-11-30, classic retirement, drainage connections (drainage-trace PR): `createCommandAssets().readDrainage(id)` keeps FMFCD source records out of published state and reuses `openDrainageDetail`; `site/lib/command-drainage.js` wraps Classic's `drainageConnections` into map features drawn with the selected pump.
- 2026-11-30, classic retirement, drainage review (drainage-review PR): `drainageQueue()` and `pumpSummary()` in `command-drainage.js`; `riverConcerns` now returns Classic's utility state shape as `feeds.power`; `createCommandAssets` exposes in-memory pump records and the WPC envelope rain read; Command reuses `createPumpReadiness` for the readiness and assignment forms.
- 2026-11-30, power lines in 3D (power-glow PR): with the utility layer on, `site/lib/power-line-glow.js` splits each PG&E / SCE line by the published outage and PSPS areas in the river bundle (and exact SCE PSPS circuit matches), and `site/lib/county3d/power-glow.js` draws them above the terrain as screen-space ribbons: a soft cyan glow where no published outage covers the line, amber in a PSPS warning area, dark dashes inside an outage or shutoff area. Transmission lines are always built; distribution circuits within 18 km of the view target when zoomed inside 60 km (capped at 90,000 segments). Heights (30 m transmission, 12 m distribution) are display estimates. MapLibre shows the same states as colours with dashes for "off". Not checked on a GPU yet.
- 2026-11-30, classic retirement, snow fleet (snow-fleet PR): `fleetConcerns()` in `command-reference.js` reuses Classic's `validateFleet`, `feedAge`, `fleetSummary`, `repairPriority` and `needsPass`; a "Snow fleet" feed job reads the collector file (`createCommandFeeds({snowFleet})`).
- 2026-12-01, phase 3, classic Watch weather into Command 3D: "Forecast clouds" joins Command's Weather picker. The HRRR cloud volume (32 levels to 16 km over a 104 x 96 grid, 12 hourly frames) is ray-marched in a box on the county scene with the MapLibre layer's density, shading and opacity mapping, writes the depth of its first visible sample so terrain in front hides it, cross-fades hours on the GPU and dims at night with the key light. HRRR 10 m wind uses the gust forecast's trail system (two sources, so clearing one keeps the other), at half strength under the clouds. Classic Watch's hour player (`watch-forecast-cloud-ui.js`) is reused as is; MapLibre keeps drawing the same product on phones and fallback. Checked in headless Chromium (software WebGL) against the live 2026-12-01 09Z run: hour slider, cross-fade end callback, Off clears it, no shader errors. Learned: three.js only declares `projectionMatrix` for vertex shaders, and the grid edge needed a wider feather (0.08 of the box, MapLibre uses 0.025) or it reads as a box from county height. Raw KHNX sample points are dropped on the 3D map (the volume shows the same scan). Still open: GPU cost at DPR 2 on a real laptop (80 steps per pixel worst case; measure in the visible-pane fps run).
- 2026-12-01, buildings (after PR #174 fixed their facing): houses with square corners (L, T, U, garage wings) get overlapping hip roofs on the rectangles that make them up (`wingRoof` in `flood-three-model.js`, also on the flood page); in one residential tile flat-roofed house footprints fell from 2,754 to 268. Illustrative yard trees, up to two per house and never inside a footprint, labelled "Trees illustrative, not mapped" in the credit line: full crowns within 1.2 km of the view target, 20-face crowns beyond, none past 4.5 km or above 4 km camera distance. Cost at a close residential view in software rendering: about 0.42 M triangles per frame before, 0.99 M with trees and wing roofs. Buildings and trees now re-seat whenever the terrain refines (a terrain revision counter); the old single re-seat after 4 s left houses sunk into finer terrain that arrived later. Real tree positions would need a canopy dataset (for example Meta and WRI's 1 m global canopy height, CC BY 4.0) processed into R2 tiles like the buildings.
- 2026-12-03, root swap (root swap PR, with Ryan's okay): the bare site address opens Command. Classic moved from `site/index.html` to `site/classic.html` with its deep links (`./?view=…`, share links in `population-ui.js` and `pio-ui.js`) and Command's "Classic Storm Watch" links updated; the new `site/index.html` is a no-script page that refreshes to `./command/index.html`. No redirects for old `/?view=` links (single user). ArcGIS sign-in on Classic still returns to a URL under the registered `…/fresno-storm-watch/` redirect, the same way Command at `/command/` does.
- 2026-12-03, classic retirement, nearby sites (nearby-sites PR, Ryan chose port over drop): `nearbySites()` in `command-reference.js` measures straight-line distance from each authorized pump / facility point to every published part of a line or matched circuit (Classic's distances and 12-per-group cap). Utility lines became pickable: MapLibre queries `watch-power-lines*` and prefers a line over an outage polygon under the click; the 3D scene checks the drawn network within 6 px on click only (not hover), against the ground trace, so a lifted ribbon seen steeply may need a click on its ground line. `networkLineConcern()` turns the picked line into a reference record held with search results. No electrical connection is inferred.
- 2026-12-12, the Living Boston look (living-city PR, Ryan's ask): the 3D ground is painted from Overture Maps vector tiles instead of air photos, in the manner of Living Boston (MIT): warm land, green parks and orchards, blue water, grey streets with pale sidewalks and rail (`county3d/ground.js` in workers, palette and Overture classification in `county3d/ground-style.js`, a dependency-free MVT reader in `county3d/mvt.js`). Each terrain tile also gets a night-lights image (streets lit by road class, a faint glow over commercial land) that the terrain adds as emitted light after dark. Buildings get a window shader by kind (houses, low commercial, mid-rise, towers, warehouses): floors, shop fronts, darker wall feet, glassy towers, and windows lit by a typical day for homes and offices; sun shadows within 16 km of the view; Khronos PBR Neutral tone mapping with a stronger key light and less sky fill. Window and street lights are illustrative. The ground reads Overture's hosted tiles for `CONFIG.county3dGroundRelease` (tiles.overturemaps.org, open CORS) until `CONFIG.county3dGroundExtracts` is switched on; `scripts/build-county3d-base.mjs` cuts the county extracts (436 MB: context z0-9, base z13, transportation z14) and the R2 workflow now runs it. `?ground=aerial` (Views menu) brings back the USGS / Esri imagery. Checked in headless Chromium with software WebGL (slow to refine; not yet on a GPU).
- 2026-12-22, forecast clouds upgrade: the HRRR volume now comes from the model's native levels (`wrfnatf`, levels 1-40) instead of 21 pressure levels, resampled to 100 layers that are 50 m thick below 2 km, 150 m to 8 km and 400 m to 16 km, so tule fog and low stratus show at their real depth. Rain and snow (plus graupel) are separate channels, drawn as shafts down to the ground. The approach follows Local Weather View by Neil Gordon (MIT). `site/lib/forecast-cloud-volume.js` holds the layer table and one ray-march shader for both the 3D scene (`county3d/forecast-clouds.js`) and the MapLibre layer; the 3D scene also skips clear air and thins cloud edges with noise (never adding cloud where the forecast has none). A column below the model ground stops the ray, so weather behind a mountain no longer shows through it. Output version 3; versions 1 and 2 are not read. Checked against three past HRRR hours (2026-12-09 valley fog, 2026-12-21 showers, 2023-03-10 atmospheric river): an hour is 75-480 KB. In software WebGL the storm hour costs about 2-3 times the old layer; frame rate on a real laptop is still unmeasured.
- 2026-12-28, forecast clouds lit like real ones (3D scene only; the flat map keeps its plain shading): `lightClouds` in `site/lib/forecast-cloud-volume.js` works out, once per hour on the CPU, how much sun and open sky reaches each forecast cell, and the shader reads that instead of taking two extra cloud samples per step. Forward scattering, the softer repeated-scattering terms and the way depth is stored follow Cloud Lab by Lovis Odin (MIT, https://github.com/lovisdotio/cloud-lab); its clouds are invented from a seed, so none of its shapes are used. The scene's sun now stands where it will be at the forecast hour shown, so evening hours glow and night hours are moonlit; it returns to the present when the layer closes. `county3d/cloud-shade.js` puts the clouds' shadow on the ground and buildings, leaving draped data and night lights at full brightness. Rounded lumps carved from the cloud edges only ever thin the forecast. The grid is read up to a third of a cell off so its squares do not show. Frame rate on a real GPU is still unmeasured.
- 2026-12-23, map-pilot retired (retire-map-pilot PR, Ryan's okay): the MapLibre / ArcGIS comparison page is deleted rather than ported, since Command already opens on the county scene. Every screen meant for 3D is now on it; the rest stay 2D by design. The page's data bundle and shared modules remain for Command.
