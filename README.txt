FRESNO COUNTY STORM WATCH
Main app: Storm Watch Command (3D), command/ in this repository.

START HERE: STORM WATCH COMMAND
App: https://cof-rylopez.github.io/fresno-storm-watch/command/
Command is the app to open and share. It uses a three.js 3D county map on
desktops and falls back to the MapLibre map on phones, without hardware WebGL2,
when the 3D scene fails to start, or with ?renderer=maplibre.
Source: command/src/ (Vite + TypeScript), built to site/command/. Shared modules
it loads live in site/lib/ (allow-listed in command/src/module-loader.ts).
Migration status and what is still Classic-only: docs/county-3d-checklist.md.
Plan and change log: docs/county-3d-plan.md.

Run locally (Node 22.22.3):
  npm install
  npm run build:command        (after editing command/ or site/lib/)
  npm run build:import-map     (after editing site JS or CSS)
  npm test; npm run check; npx tsc -p command/tsconfig.json --noEmit
  npm start, then browse http://127.0.0.1:8777/command/

CLASSIC STORM WATCH (RETIRED)
The ArcGIS-based Classic app (site/classic.html) was deleted on 2026-12-04 after
its last tools (Waze reports and the phone NWS badge) reached Command; see
docs/county-3d-checklist.md. Everything below this line is the Classic app's
original notes and release history, kept for reference only. Links to
/classic.html in it no longer work.

------------------------------------------------------------------------------
Classic version 0.73.0 | October 29, 2026 | Zone population to private PIO outreach

ZONE-TO-PIO HANDOFF (v0.73.0)
Select a zone -> Open private PIO outreach for this zone. The private incident
list filters to that zone; new drafts retain its dated map estimate, source
times and uncertainty. Existing approvals remain unchanged. Named-account
access and explicit saving are required. See docs/pio-zone-handoff.txt.

EVACUATION-ZONE POPULATION (v0.72.0)
Share /zone-population.html for the read-only Sheriff zone / ACS map.
397 Fresno zones; 357 complete estimates and 40 marked Needs review.
ACS 2020-2024 totals allocated using 2020 block population patterns; not live
occupancy or current orders. Search, labels, selected-zone evidence, CSV and print.
See docs/zone-population-operations.txt for sources, uncertainty and maintenance.

FMFCD CONNECTION REVIEW (v0.55.0)
Selecting an existing basin/pump highlights shared-vertex candidate paths and
separates upstream, downstream and uncertain directions in the evidence pane.
All links remain unverified; the public service documents general drawn flow
but exposes no verified network or pump connection IDs. Proposed assets are
excluded. Pumps without a coincident pipe vertex offer explicit unverified
starting-point review, never automatic snapping. The trace is bounded to loaded
nearby data and does not establish live flow, capacity or safe access.
See docs/fmfcd-connections-operations.txt for evidence, limitations and rollback.

FMFCD MAP SYMBOLS (v0.54.0)
Nearby drainage pipes use the original FMFCD web-map renderers, including blue
pipe arrows, red master-plan lines and light-blue design lines. Basins use the
source pale-blue palette. Dark-map casing improves visibility. Unclassified
records remain visibly distinct, and proposed/design layers stay opt-in.
Arrows show source line orientation, not measured flow or a hydraulic trace.
3D uses terrain-draped geometry because CIM lines are supported only in 2D.
Existing private access, live queries and readiness workflows are unchanged.
See docs/fmfcd-direct-detail-operations.txt for limitations and rollback.

CIRCUIT FOCUS (v0.50.0)
Selecting a utility reference fades the other network layers and retains the
selected geometry at every scale. Wide views hide distribution detail;
transmission and station references appear at area scales. The evidence pane
shows authorized nearby county assets and existing FMFCD pumps at a selectable
horizontal distance. Published electrical connections remain unverified.
The existing private AGOL pump copy uses county AGOL sign-in only. Current
owner readiness, fuel/runtime and contact evidence is shown with its dates;
unknown or overdue records retain qualifications. No private records are
published or persisted in browser storage. No new AGOL items or permissions.

POWER NETWORK (v0.49.1)
Violet distribution/transmission lines, hexagonal station badges and matching
legends distinguish the electrical network from streets and waterways. Symbol
contrast follows the selected basemap. Circuit association rules are unchanged.
Power / PSPS starts with public PG&E and SCE distribution circuit lines,
transmission lines and substations. Open Electric network for controls, name/ID
search, source times and limitations. Reference features can be inspected in the
right evidence pane and located in 2D or 3D. Other workspaces retain their defaults.
Exact, unique SCE CIRCUIT_NAME / Circuit_Number associations highlight a circuit;
leading zeros and punctuation are retained. Missing, ambiguous, stale or conflicting
identifiers remain unverified. PG&E public outage/PSPS feeds expose no supported
circuit identifier, so nearby geometry never becomes an electrical connection.
No fault, switching, energized-state, capacity or facility-service inference is made.
Only publisher county-intersecting full features are selected, generalized for
map display. See docs/power-network-operations.txt for provenance and rollback.

PUMP REFRESH (v0.48.0)
Hourly Standard Notebook worker and private deployment template are prepared;
live scheduling awaits county Notebook privileges, a secured read-only source
connection and credit approval. No source credential or active task is created.
The form polls AGOL every five minutes while visible, retains unchanged-pump
drafts and clears changed/removed associations. Matching private verification
metadata distinguishes source checks from snapshot capture and app retrieval.
See site/pump-refresh-setup.html for exact IT setup, costs and acceptance.

DIRECT PUMP READINESS FORM (v0.47.0)
Share https://cof-rylopez.github.io/fresno-storm-watch/pump-readiness.html
Named-account sign-in, pump-only inventory, location check and readiness update
run on one page, using the same private exercise records and correction history.
The form now reads an existing-only private AGOL copy, with no Enterprise sign-in.
The original FMFCD source and readiness storage remain unchanged.
See docs/pump-readiness-link.txt for onboarding, test modes and rollback.

PRIVATE INVENTORY MAINTENANCE (v0.47.0)
County GIS uses pump-inventory.html to stage and verify complete pump snapshots.
Only the query-only existing-pump view is used by form operators. Proposed and
other classifications stay in the owner-private parent; source IDs and exact
WGS84 coordinates preserve the existing readiness associations. Source-copy
freshness and query freshness are separate. Refresh is manual; no unattended
source credential or scheduler is configured. See docs/pump-inventory-copy.txt.

PUMP ASSIGNMENTS (v0.45.0)
County Watch -> Pump readiness -> select a pump -> Assign / update pump follow-up.
Backup power, refueling and verification tasks retain person/team, due time,
status, update evidence and append-only history in existing private coordination
views. Summary and banner use current records; briefing captures freeze exact
versions. New readiness versions flag task review. No dispatch or messages.
See docs/pump-followups.txt and eoc-guide.html#pump-followups for instructions.
FMFCD field mappings support a local validation preview; actual external schema,
maintained-ID crosswalk and approved integration remain pending. Preview files
must stay outside this public checkout; the adapter performs no AGOL writes.
448 JavaScript tests passed, plus desktop/mobile rehearsal and private owner
acceptance (create, correction, reload, sign-out). Anonymous coordination queries
were denied with ArcGIS 499. Tests with a second named account remain pending.

MISSION WORKSPACE (v0.39.0)
County Watch, Scenarios and Briefing are the primary destinations. Topic tools
retain the existing map workspaces and direct links. Live monitoring continues
while hypothetical playback uses an independent clock. County Watch selections
open right-side evidence; briefing captures are frozen in tab memory and may be
saved to existing private EOC exercise storage with eligible accounts/permissions.

The protected scenario service and single-slot durable queue are implemented and
tested with labeled fixtures. Actual custom hydraulic runs remain disabled until
county cloud provisioning and a reviewed runnable local model/baseline are ready.
Existing local inundation playback is map visualization, not a new computation.
See site/scenario-guide.html and docs/scenario-deployment.txt for county tasks,
API/worker setup, recovery, costs, exposure preparation and acceptance boundaries.
services/scenarios is never part of Pages' public artifact. Private result files
must live outside site/ and git. NSI/Overture conflation uses the pinned exposure
environment and explicitly retains ambiguous matches and unknown heights/depths.

HRRR WEATHER (v0.37.0)
Weather now has a public regional HRRR wind field and surface gust shading.
Use the shared weather timeline; NWS point forecasts remain alongside.
See docs/hrrr-weather.txt and site/planning.html#hrrr-weather for source, time,
processing, local setup and rollback. Public grids rebuild during Pages deploy.

MAP CONTEXT (introduced v0.15.0)
USGS 3DHP named waterways and close-scale unnamed features are county-filtered
in 2D/3D. Open 3D Buildings loads on demand in 3D. Source geometry is reference
context; private county-to-building matches remain pending. Waze is not shown in the
app yet; a gated Pages collector exists (see WAZE PARTNER FEED). The AGOL Data
Pipelines route needs privileges, a credit budget and verified coverage.
See site/planning.html#map-context and #waze for source contracts and setup.

EOC PILOT LINKS (CLASSIC)
App (Command, current): https://cof-rylopez.github.io/fresno-storm-watch/command/
Testing and setup guide: https://cof-rylopez.github.io/fresno-storm-watch/setup.html
Repository: https://github.com/COF-RyLopez/fresno-storm-watch
Deployment runs: https://github.com/COF-RyLopez/fresno-storm-watch/actions/workflows/pages.yml
The app is ready to share only after its Pages deployment succeeds. This is a
public-source prototype; public-map testers do not need GitHub or ArcGIS accounts.
The separate private EOC exercise requires an authorized county ArcGIS account;
group assignments and two-account acceptance remain pending.
For a manual reservoir refresh/deployment: Actions -> Verify and deploy Storm
Watch -> Run workflow -> main. Normal collection targets 15-minute intervals;
GitHub scheduling can be delayed. Check source and collection times in the app.
A failed collection step never stops the deploy: scripts/keep-published.mjs puts back
the last published copy with its original dates, and the run lists what failed. A new
collection step needs an id, continue-on-error, a time limit and a FEEDS entry there.

CLASSIC SETUP (LEGACY)
Open site/setup.html for the complete GitHub and optional ArcGIS sign-in guide.
To run locally: Node 22.22.3; npm test; npm run check; npm start.
Browse http://127.0.0.1:8777/command/ . Stop with Ctrl+C.
Command builds need npm install (see the top of this file).
For updating reservoir readings, run npm run watch:reservoirs in a second terminal.
After editing site JS or CSS, run npm run build:import-map. Each page's import map
gives every module a content-hash cache key; npm test fails while a page is stale.
Import site modules with plain relative paths ('./map.js'), never with ?v= keys.
The collector runs every 15 minutes until stopped; opening the browser does not start it.
If a managed sandbox prevents Node from spawning its test workers, use:
node --experimental-test-isolation=none --test tests/*.test.mjs

SCOPE
Separate custom ArcGIS Maps SDK for JavaScript 5.1 and Calcite app. The unified
Esri CDN entry loads the compatible component libraries together. The Experience Builder
pilot is untouched. NWS layer 1 queries intersect the complete Fresno, Madera,
Merced, Kings and Tulare county polygons. Five-minute foreground polling;
atomic updates, duplicate handling, new/revised-alert banner, explicit failure
and overdue-query states, Pacific timestamps, source links, and exercise mode.

COUNTY ROAD FEED (v0.10.2)
The road map and EOC queue read through the county's existing public ArcGIS Online
route: https://www.arcgis.com/home/item.html?id=d3081a918b7f41219077449bcaa9146d
The upstream hostname resolves to a private address on county workstations;
requests from the public Pages app failed there while local queries succeeded.
The ArcGIS Online route avoids that browser-to-private-network dependency. All
479 records matched the official public view by layer/GlobalID, selected fields
and geometry on October 17. This includes historical records, not 479 active closures.
No copying schedule, new service, browser security exception or credential change
is needed. Both app workspaces use the same reader, with credentials omitted.
Queries repeat every five minutes. Temporary connection/server failures retry
once; incomplete inventories, duplicate IDs and unexpected geometry CRS fail
closed. Failed refreshes retain the last successful records and source timestamps.
An empty response, expired end date or absent record never means a road is open.
The route's metadata advertises editing capabilities. This app calls only /query;
no write capability was tested or changed. County GIS should review the existing
route's effective permissions and maintain its stored-service connection.
Run npm run check:roads for a read-only count/geometry diagnostic. Add
-- --compare-source to compare against the original public view. Neither command
prints record contents or changes the service. See docs/roads-source-check.json.

F.R.O.G. AND PHOTOREALISTIC 3D (v0.9.0)
The user-provided F.R.O.G. PNG replaces the placeholder header and browser icons
in the app and both guides. Original image bytes are preserved. Required Esri
and data-provider map attribution remains visible.
County 3D in the map toolbar opens the saved county Scene Viewer companion at
the current map area. The baseline app remains anonymous.
Esri's hosted photorealistic preview requires an enabled organization and named
ArcGIS account; it is not yet available inside custom apps. The county gallery
did not expose this basemap on October 17. No org settings or entitlements changed.
The saved companion c01a4396e54448e59b83cfb4bf40ebd7 is in Storm Operations 2026-27,
shared with Storm Operations 2026-27 - Authorized viewers. It currently uses
topographic mapping, Terrain3D and full FEMA reference, not Storm Watch's selected
zone/county filter. After administrator enablement, update this existing scene,
verify mesh coverage and named-user access, then set arcgis.photorealisticVerified
to true. The current false setting explicitly reports pending imagery. No gauge records, camera
media, alert state or credentials are passed. No mesh is loaded by the Pages app.
See site/setup.html#photorealistic for exact tasks, coverage checks and the separate
Google Maps Platform option for future direct integration. Live mesh rendering
and second-user companion acceptance remain unverified until access is configured.

DARK MODE (v0.8.0)
Dark mode is the default for new browser sessions. Use Light mode in the top
navigation (sun icon on phones) to switch; Dark mode switches back. Your browser
remembers the choice when local storage is available. The same preference applies
to the setup and planning guides and other open app tabs on this origin.
Calcite controls, 2D/3D gray basemaps, county labels, gauge symbols, hydrographs,
source gaps and error messages adapt together. Historical imagery and camera
pixels are not recolored. Theme changes preserve map location and imagery choice.
Legend hues and shapes remain consistent with the map; FEMA/radar/QPF colors and
all data, calculations and thresholds retain their meaning.

CALCITE WORKSPACE (v0.7.0)
The application now uses native Calcite Shell Panels and an Action Bar for Area
watch, River watch, Weather & reservoirs, Weather alerts, Map and Cameras.
Hover or focus an action to read its label. The active action is highlighted.
Area and reservoir records use Calcite Blocks; expand Source evidence to inspect
values, timestamps and gaps. Camera choices use a Calcite List.
On screens at most 900 pixels wide, one work pane or the map fills the available
space. Show map and Map watchpoints switch directly to the map; the review banner
stays at the top. Wider screens dock the review panel beside the map. At 1280
pixels and wider the camera panel starts open; it can be closed independently.
Closing the camera panel stops its media and retains camera locations on the map.
Application styles are in site/calcite-layout.css; the standalone setup/planning
guides use site/guide.css. All pages share site/theme.css and site/theme.js. No new account or build step is required.
Source calculations, scope, freshness rules and thresholds are unchanged.

RIVER PLANNING
The default River watch view reads NWPS observations and stage/flow forecasts for
9 candidate watchpoints for Fresno County: San Joaquin boundary reaches, Kings
River, Little Dry Creek and James Bypass.
Five-minute foreground polling; separate station failures retain their last values.
Choose a 24/48/72-hour window and river group. Counts cover the entire Fresno watchlist. The river map initially fits Fresno
County; the weather view retains its five-county regional scope.
Open a gauge for its hydrograph, native units, source times, forecast high, gaps
and published threshold cues. Missing categories are unknown, never assumed zero.
The selected live stations lacked usable thresholds at the October 17 source check.
Two-hour observation and 24-hour forecast age limits are prototype review rules.
No local action thresholds, inundation prediction or staging recommendation is
generated. This is a candidate watchlist, not complete river/channel coverage.
For a read-only publisher spot check: node --use-system-ca scripts/probe-rivers.mjs
This command reports station and FEMA failures independently; it does not publish.
Read-only NWS alert contract check: npm run probe:nws
Read-only briefing layer source check: npm run check:briefing-layers

Use Inspect FEMA vicinity to see selected NFHL flood zones intersecting Fresno
County at local zoom levels. This display filter retains whole source polygons;
it does not clip cross-boundary polygons or calculate exposure.
Click a polygon for its zone and study identifiers. FEMA mapped susceptibility is
separate from the point forecast; an unshaded area is not established as safe.
3D AND CAMERAS
Use 3D terrain to tilt the existing map over Esri World Terrain, then choose
Overhead, Tilt terrain or 2D. One view renders at a time. Gauges and cameras stay
selectable; FEMA keeps the same county display filter and local scale limit.
Imagery is optional historical basemap context, never a live scene. Elevation
uses the publisher's orthometric meter surface, with variable resolution and
no vertical exaggeration. There is no flood-depth surface or camera viewshed.

Eight Caltrans District 6 highway cameras are curated for Fresno river approaches:
SR-41 Avenue 9, Friant Road and Valley Children's Blvd; SR-99 Herndon and Avenue 7;
SR-99 Route 201/Kingsburg and south of 18th Avenue; SR-180 Reed Avenue.
Madera/Tulare-side cameras are labeled boundary approaches, not Fresno locations.
The list is not a full camera inventory; direct river visibility is unverified.
Choose a camera from the dropdown or its map icon. Locate on map keeps the current
2D/3D mode. The SR-41 cameras link to the existing Highway 41 gauge.

The catalog refreshes every five minutes while the tab is visible. One selected
still image refreshes at the publisher interval (at least 60 seconds), only while
the camera panel and tab are visible. Source file Last-Modified and app load time
are separate; file time is a freshness proxy, not a verified capture time. Old,
unknown, future-dated and failed images are explicit. Catalog record time never
stands in for frame time. Media URLs are allowlisted to the observed Caltrans hosts.
Live HLS video starts only on request, uses a pinned bundled hls.js 1.7.3 player,
and stops when the panel/tab is hidden or camera changes. Failed or stalled video
returns to still-image view. No camera media is archived or sent through a proxy.
Read-only source check: node --use-system-ca scripts/probe-cameras.mjs
See docs/camera-source-check.json for a dated endpoint check, not an uptime promise.

At the October 17 visual check, five still images showed road conditions. Valley
Children's Blvd, Herndon Avenue and Route 201/Kingsburg served outage graphics
despite recent file times and in-service catalog flags. These three carry dated
review warnings and crossed map icons. A maintainer must recheck before clearing
the warnings; no automatic image-content availability detector is implemented.

site/planning.html explains evidence, coverage gaps and future cloud-data work.
DuckDB, private assets, hydraulic modeling, task workflows and routing remain future work.

PUBLICATION
Publish this folder alone as the repository root. The included GitHub Actions
workflow checks the code and deploys only site/. No GitHub repository or Pages
deployment has been created as part of this package. See site/setup.html.
Do not upload the surrounding workspace or the Experience Builder pilot package.

WEATHER AND RESERVOIRS
Open Weather & reservoirs, or /?view=conditions&overlay=qpf&qpf=11 for the seven-day
forecast view. Radar uses a locked, dated CONUS image from NOAA MRMS; choose Latest
or a historical frame. Rainfall forecast offers WPC Day 1 (24h), Days 1-3 (72h)
and Days 1-7 (168h). Their fixed source periods and issuance times are explicit.
QPF is liquid equivalent including snow/ice, not runoff or an inundation model.
One atmospheric overlay is visible at a time; gauges/cameras/FEMA remain available.

CDEC supplies two initial reservoir controls: Millerton/Friant daily reports and
Pine Flat hourly reports. Elevation, storage, inflow and outflow retain units and
individual timestamps. Millerton river outlet release (85), spill (71) and total
outflow (23) remain separate. No future release schedule is ingested. Pine Flat's
USACE release notices link opens separately. Datum reconciliation is not performed.

CDEC lacks browser CORS at the source check. scripts/collect-reservoirs.mjs requests
only public series and atomically writes site/data/reservoir-latest.json. Local
watch:reservoirs or the included scheduled Pages workflow targets 15-minute updates.
GitHub scheduled work can be delayed or disabled; confirm deployments in Actions.
The app checks the snapshot each minute, warns after 45 minutes without collection,
and never treats a fresh collection as a fresh measurement. Failed source checks
retain marked old data. Daily/hourly age rules are 72h/3h prototype review limits.
No credentials or npm package installation is required. A ZIP alone is not a running
collector. See site/setup.html and site/planning.html#weather-reservoirs.

WAZE PARTNER FEED (collector only; no UI yet)
scripts/collect-waze.mjs (npm run collect:waze) reads the county Waze for Cities
JSON feed. The feed URL embeds an access key: it lives only in the GitHub Actions
secret WAZE_FEED_URL, is never committed, logged or written, and is redacted from
errors. Without the secret the Pages step logs a skip and succeeds.
Publishing is OFF by default. Only when the repository variable WAZE_PUBLISH is
exactly true does it write site/data/waze-latest.json (public on Pages; gitignored,
so it disappears from the next deploy once the variable is cleared). Otherwise it
fetches, validates and logs counts only. Before setting WAZE_PUBLISH=true, confirm
the county data-sharing agreement permits public display, retention and required
Waze attribution. Kept: flood/weather/object-on-road hazards and hazard, event or
unspecified closures inside the county polygon (site/lib/waze-model.js allowlist).
Each row: hashed id, type/subtype, 4-decimal point, street, city, report time,
reliability, confidence, thumbs-up. No uuid, description or reporter fields. Jams
and irregularities are counted only. Invalid feeds keep the prior snapshot with an
error. Reports are unverified crowd cues, not county verification.

AUTHENTICATION
Public NWS alerts, NWPS gauges, FEMA zones, terrain and Caltrans cameras need no account.
County user OAuth and the private AGOL EXERCISE views are configured in v0.10.1.
The EOC workspace loads private records after sign-in; ordinary group membership
and AGOL view permissions control access. No client secret is used. Private records
stay out of GitHub and persistent app-owned browser storage. Pilot group assignments
and two-account permission acceptance remain pending; see site/eoc-guide.html#access.

BEHAVIOR AND LIMITS
Clear notification affects only this tab's memory. Reloading starts a new session.
It never removes a hazard or records a team acknowledgement. No SMS/email,
background escalation, push notifications or complete source archive is provided.
Queries are tied to fixed county boundaries, not the visible map extent.
Known expired records are excluded. Source removals appear on the next complete
query. The NWS product-code field is not treated as a cancellation flag.
Unknown expiration is shown.
Failure keeps last successful data. Empty results are never called safe.
County boundaries are display/query data, not legal or hydrologic boundaries.

FILES
docs/interface.json          Calcite component inventory and interface decisions
site/                       Public static website and source metadata
site/config.js              Public configuration; optional OAuth Client ID
site/lib/model.js            Alert identity, data validation, notification rules
site/lib/nws.js              Complete county queries, pagination and timeouts
site/lib/map.js              Shared ArcGIS 2D/3D map and graphic layers
site/lib/camera-model.js     Camera identity, URL safety and freshness contracts
site/lib/camera-ui.js        Camera catalog, still images, selection and failures
site/lib/camera-video.js     On-demand HLS playback and cleanup
site/data/camera-watchlist.json Curated river-crossing approaches and coverage gaps
site/vendor/                Pinned HLS player, license and source integrity
site/lib/river-model.js      Units, freshness, forecast windows and threshold cues
site/lib/nwps.js             Bounded direct NWPS queries; independent failures
site/lib/river-ui.js         River list, banner, filters and source detail
site/lib/river-chart.js      Observed and forecast samples with time/units labels
site/data/river-watchlist.json Candidate stations, source coordinates and caveats
site/planning.html          Evidence rules and next integration increments
site/lib/auth.js             Optional user OAuth; no data-writing calls
site/lib/exercise.js         Explicitly fictional test scenarios
scripts/                    Local server and checks (not deployed)
tests/                      Domain and HTTP-contract tests (not deployed)
.github/workflows/pages.yml  Test then deploy site/ on main
docs/validation.json         Recorded verification and remaining setup work

OPERATIONS
Assign a county maintainer and backup. Update through reviewed commits. Revert a
bad commit and redeploy for rollback; preserve Git history. Watch service errors,
last-successful query, source issue/expiry times and regional counts. No unattended
monitoring is implied. Keep direct official NWS links available during outages.

SOURCE / STYLE
NOAA WWA FeatureServer is authoritative for the displayed products; original
product types remain visible. Warning/red, Watch/amber, Advisory/blue, Other/purple
is an app category scheme, not NOAA's full product symbology. Text accompanies
colors. Display uses Web Mercator, data/query coordinates WGS84 (EPSG:4326).
FEMA NFHL uses its publisher coordinates (NAD83); the SDK projects for display.
There are no area, depth or impact calculations. Source provenance and original
geometry validation are in site/data/. Esri attribution remains visible on map.

License terms for Esri SDK/services remain applicable. Census/NOAA data retain
publisher attribution. County distribution/licensing of application code has
not been assigned by this package.

RIVER-AREA REVIEW (v0.6.0)
Open /classic.html?view=watch for six fixed Fresno river groups and /classic.html?exercise=1&view=watch
for isolated fictional cases. The banner combines WPC Days 1-3 point samples,
NWPS observed/forecast changes, and consecutive valid CDEC release reports.
Map layers, panning and gauge filters do not change this fixed scope.
Source changes are readiness-review cues; no county action thresholds, risk
score, inundation prediction or staging-site selection have been configured.
See site/planning.html#area-watch and site/setup.html#area-watch-check.

POWER SYMBOLS AND TERRAIN (v0.16.0)
The Power symbols dialog and map legend share shapes, glyphs and area patterns
with utility cards and map graphics. Source failure adds a retained-data clock
badge without changing the last utility status. Use All symbols in the fictional
power exercise to inspect all seven states. County assets remain overlap cues.

site/terrain.html contains a Fresno USGS LiDAR shortlist, 15-work-unit inventory,
download links and a Pro preparation guide. No new terrain is connected yet.

The named-waterway format trial preserves 16,184 county-intersecting segments,
stable IDs and full WKB geometry. GeoParquet is 4.67 MB; equivalent plain GeoJSON
14.04 MB; gzip GeoJSON 3.73 MB. No browser rendering speed improvement is claimed.
The live app retains its viewport USGS service for both 2D and 3D. ParquetLayer
is currently a beta 2D option, not a replacement for SceneView.

Reproduce with a separate Python environment (do not modify the Pro environment):
  python -m venv work/waterways-env
  work/waterways-env/Scripts/python -m pip install -r scripts/requirements-waterways.txt
  work/waterways-env/Scripts/python scripts/export-waterways.py
  work/waterways-env/Scripts/python -m unittest discover -s tests -p test_waterway_export.py
Results, source download, rejected-record accounting and manifest go under
work/waterways-geoparquet. --reuse-download repeats conversion of that snapshot.
No credentials, private layers, AGOL writes or scheduled collection are used.

0.25.0 WPC probability map images
Weather > Briefing map tour now includes probability of at least 0.25 / 0.50
inches for available successive 24-hour windows. Original WPC PNG colors,
source cycle, valid window, collection time and related partner slides are shown.
The supplied NWS States Borders PBF query is reference context, not a forecast.
Run npm run collect:probability before local preview. The Pages workflow collects
these public files before deploy; ignored site/data/precip-probability.json and
site/data/probability-images are generated artifacts, never private data.
Source contract/provenance: docs/wpc-probability-sources.json.
Operating rules: planning.html#rainfall-probabilities.
Rollback: redeploy 5105df9 (0.24.0); no data migration.


0.26.0 Automatic briefing following and basemap gallery
The verified October 19 partner deck follows reviewed page/product/UTC-window
associations in site/lib/briefing-follow-model.js. Unmapped pages clear the old
forecast; unavailable exact periods are withheld. New PDF revisions require a
reviewed mapping. Source dates and legends remain pinned above the preview.
Map tools uses the SDK 5.1 Basemap Gallery: Dark Gray, Light Gray, Imagery Hybrid.
Choices stay in page memory and are independent per workspace and from UI theme.
The current working copy is in the county OneDrive Storm Prep folder; the old
project checkout and its local data were not moved or modified.
Local preview: npm run collect:probability then npm start (STORM_PORT=8778 if
8777 is occupied). Operational notes: planning.html#slide-following and
planning.html#basemap-gallery. Rollback: redeploy 347e7d1 (0.25.0); no migration.


0.27.0 Location selections focus the 3D map
Left-panel named area/reservoir controls and gauge, road, utility, facility,
wind and camera selections now locate source geometry and open terrain in 3D.
Release-chart reservoir/gauge selections also locate their corresponding point.
The latest selection wins across workspace and mode initialization; manually
changing modes or using Fit cancels pending selection navigation. Refreshes only
repaint evidence. County facilities are re-resolved after mode loading so cleared
private geometry cannot be navigated to by a delayed selection.
Missing geometry remains explicit. Failed 3D uses the retained 2D view. No new
sources, thresholds, persistence, permissions or AGOL items are introduced.
Operating notes: planning.html#location-selection.
Rollback: redeploy d1b3407322cb68b4da60d9f6e53963ec7d6f4b26 (0.26.0);
no data migration.


0.27.1 Waterway label cleanup
USGS source-segment labels are replaced by a separate display-only names layer.
Each normalized name is shown at most once in the visible map, in 2D and 3D,
with conservative screen spacing and alternate source-segment anchor positions.
Original line geometry, source popups and county filtering remain unchanged.
Projection work is bounded for highly detailed lines; no source vertices are
connected across skipped samples. Pending local queries are invalidated on a
view change, resize or visibility change. Labels use loaded LayerView features,
not a second national hydrography download or a new AGOL item.
Operating notes: planning.html#waterway-labels.
Rollback: redeploy 38064470990e62e547fe6a26bd791299f6d661f3 (0.27.0);
no data migration.
