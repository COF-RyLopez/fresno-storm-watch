# Pine Flat / Kings River pilot readiness audit

Baseline: main a2d7366a608733c20ae7a77562639fbb0779aee0. Work continues on the three.js desktop Command workspace, with the existing MapLibre phone/startup fallback.

## Confirmed from current code and CI

- Three.js default/fallback lives in command/src/renderer.ts; shared scene adapter is site/lib/county-scene-map.js, backed by site/lib/county3d/.
- R2 county building tiles, USGS imagery with Esri fallback, GOES cloud tops, KHNX radar volume and HRRR gust trails are present. Raw radar/forecast-cloud/forecastWind methods are explicit no-ops; their presence is not a working feature claim.
- PR166 brought FEMA references, Caltrans cameras and sandbag sites into Command. PR167 DWR supply/office integration remains a draft.
- Baseline Node1165/1165, TypeScript, Command build and repository checks passed.
- Hydrography run46308308348 fails because npm run check reads generated site/command/index.html and that workflow omits the Command build. Its failure handler retains last-good published reference; this does not establish a live USGS service outage.
- Reservoir and gauge evidence series already exist in command-data.js and main.ts; old checklist wording is not proof they need porting. Their visibility/completeness remains to be checked.

## Browser audit — published main, November 29 Pacific

Browser access recovered after the first timeout. Reloaded the published Command app, confirmed three.js terrain at 1280×720, and exercised its 390×844 phone layout and explicit MapLibre fallback. Local preview was not reachable from the controlled browser, although the Windows server listened on8777. The last attempt to return from fallback to three.js timed out; its final renderer/viewport state is unconfirmed.

| Case | Result | Evidence / limit |
|---|---|---|
| 1. Desktop scene | Pass | Current terrain/imagery attribution and three.js scene rendered the selected dam. |
| 2. Watershed and related gauges framed | Fail | A triggered Pine Flat concern fits the dam trigger alone. In fallback it zoomed to1000ft scale; the full watershed/downstream context was outside the view. main.ts chooses triggerFeatures instead of the basin/related features when triggers exist. |
| 3. Rain timing / legend | Pass, bounded | After fresh delivery,13 entries appeared; Next moved to six-hour Nov29 10PM–Nov30 4AM PST, fixed inches key visible. Earlier retained delivery offered only the72-hour overview. |
| 4. Units / source age | Pass | Pool in ft, release in cfs, near-dam stage in ft; old collection/observation labels visible before refresh and independent newer observation times afterward. |
| 5. Trends within Command | Pass | Release and gauge charts visible initially; pool under Sources before refresh, then prioritized after the pool-rise cue. No legacy navigation required. |
| 6. Nearby context | Partial | Empty context explicitly said coverage unassessed, no all-clear and authorized facilities/pumps require access. Protected layers were not loaded in this audit. |
| 7. Assignment | Partial | Without incident, Work requires one. Existing exercise context opens a prefilled Pine Flat question/evidence with owner/due/status fields. Canceled unsaved form; persistence, conflict handling and distinct-account permissions not tested. |
| 8. Briefing | Partial | Memory-only capture retained values, source dates, units and qualifications; Show on map returned to Pine Flat. Save disabled without operational period. Removed own capture; no briefing version or approval saved. Exact camera serialization/approved snapshot reproducibility remains unverified. |
| 9. Playback / continuity | Partial |13-frame sequence advanced to its final six-hour window and stopped; selected place survived Watch/Work/Briefing and resize. No frame-time/FPS or eight-hour measurement. Changing incident intentionally invalidated weather scope; ordinary navigation then retained rain. |
| 10. Phone / fallback | Partial | Attention/Map/Details usable at390×844; explicit fallback retained the place. A persistent capture-status notice covered part of the rain legend and remained after removing the capture. Actual phone, touch/coarse-pointer auto-detection, screen reader and startup-failure fallback not tested. |

Score:4 pass,1 fail,5 partial across the10 scripted cases. This is agent verification, not EOC acceptance. No operational records were written or official status changed.

## Source refresh and DWR review

- Main refresh/deploy [46356224970](https://github.com/COF-RyLopez/fresno-storm-watch/actions/runs/46356224970) succeeded. Published pilot/reservoir/timeline collection times advanced from about01:17–01:18Z to04:56–04:58Z on November30. One-off success does not repair or certify the15-minute scheduler.
- HADS PFTC1 pool762.08ft and PFQC1 near-dam stage1.46ft were observed at04:00Z. Command showed newer CDEC pool762.07ft (03:00Z) and release158cfs (04:00Z). They are separate readings; no flood-depth, travel-time or routing inference added.
- Draft [PR167](https://github.com/COF-RyLopez/fresno-storm-watch/pull/167): both public services reachable without authentication, complete WGS84 responses and CORS*. Two Fresno supplies; three offices in query bounds, two inside county geometry. Supply inspection dates2024-09-25 and2024-10-01 remain historical inventory, not confirmed availability. No map acceptance or merge of that draft claimed.
- [PR168](https://github.com/COF-RyLopez/fresno-storm-watch/pull/168) adds the missing Command build to hydrography validation. Exact local ENOENT reproduction, after-build check and clean-runner verify passed; full weekly USGS acquisition not rerun.

## Next repairs, in order

1. Fit the selected river concern's trigger plus relevant basin/near-dam/downstream context, using scale/label rules to keep the actual trigger legible. Test both renderers before changing defaults.
2. Reserve space for or relocate persistent save status so it cannot hide weather legends. Clear obsolete capture status when its memory-only capture is removed. Preserve inline failures and source qualifications.
3. Test automatic adoption of freshly published prepared weather while retaining the chosen window/selection; initial overview-only delivery required refresh/reselection here. Do not manufacture absent frames.
4. Check authorized facilities/roads, private save/approval round trips, distinct accounts and actual phones with staff. Repeatable simulator/browser checks do not substitute for these.

Each repair requires a separate prospective SIM attempt. No card redesign is included.

The coordinator's latest gbrain record notes missing R2 workflow secrets and a401 from the Pages dispatcher token. These are recorded setup needs, not newly tested credential results. No credential values were read or changed.

## Human test sheet

Terri, Operations and Planning should independently select a Pine Flat/Kings concern, explain what changed and its timing, distinguish observed/forecast/unknown evidence, inspect nearby access and facilities, assign verification in an authorized incident and create a handoff. Record time, coaching and incorrect conclusions. Targets: concern within60seconds, assignment within2minutes, handoff within3minutes. Staff testing requires their participation; an agent walkthrough does not substitute for it.

## Repair follow-up and Mac handoff

PR168 merged at aaf9f6cc; main verify/deploy46357757375 succeeded. PR169 merged at33a624e3 with river context composition, flow-docked dismissible status and first delayed-load repair; main deploy46359969360 succeeded. Independent review found further cache, keyboard and retained-error retry cases; draft PR170 carries their repairs on `fix/command-context-framing`. Use its latest head, which includes the pointerup/click ordering repair after9368f55d.

Automated result:1183/1183 Node tests, TypeScript, Command build and repository checks passed. This does not update the earlier ten-case operator score. Windows input failed with access denied; no Mac host or browser is connected to this session. Ryan requested Mac testing instead. The Mac agent should fetch the follow-up branch in a clean checkout, preserve other agents' work, read current SIM pages and record its own prospective browser evaluation before testing. Use Node22.18+ and the existing `npm ci --ignore-scripts`, `npm run check:command`, `npm run build:command`, `npm start` commands. The default approved sign-in preview port is8777; do not change account registration to accommodate another port.

Verify in Mac Chrome and Safari:

1. Open Command on capable desktop hardware; confirm three.js. Select Pine Flat and Millerton; the published upstream watershed and configured downstream watchpoints must fit while the trigger remains legible. Repeat the same places with the explicit standard-map fallback.
2. Select a river before slow watershed loading finishes; it should frame the full context after arrival. Pan or zoom before arrival and verify that the app leaves the user's camera alone. Check keyboard arrows and Enter/Space activation of map zoom/compass controls.
3. Visit Pine Flat, another place, then Pine Flat before geometry arrives. It must not restore the preceding place's unfitted camera. A deliberately moved camera must remain remembered. Source failure/retry must not turn an unverified connection or unavailable observation into a current one.
4. At390x844 and1280x720, open a status using an authorized exercise context and capture evidence to a memory-only draft. Weather legend and valid time must remain unobstructed; Dismiss must work by keyboard. Remove that exact capture and confirm its success status clears. Preserve newer errors. Cancel/remove only test drafts, save no operational records.
5. Record source dates, screenshots, actual browser/device and dimensions; verify phone Attention/Map/Details, reduced motion and focus. No claim about real-phone FPS or approved/private-save workflows from desktop emulation alone.

Use the follow-up PR for results; do not describe these pending visual checks as passed merely because CI is green.

## Mac results and repair follow-up — November30

[Mac review of head1d6f321b](https://github.com/COF-RyLopez/fresno-storm-watch/pull/170#issuecomment-7270632494) tested Chrome and Safari27.2 at1280×720 and a390×844 iframe. Checklist items2–3 passed in both;1,4,5 were partial. Three.js loaded, Pine Flat framing passed, delayed focus/cached visits/retries retained intent and source qualifications. Status/legend rectangles did not intersect. Millerton's western standard-map point was clipped, Dismiss lost focus to body, and the phone caption overlapped the action panel. Capture removal with sign-in and reduced motion were untested. An iframe is not an actual phone.

The follow-up repairs account for tilted MapLibre perspective and label/control margins, return focus on explicit dismissal (including the Safari/body-active case), and put the caption and actions in separate flex columns. Automatic status clearing does not move focus. PR167's DWR integration is merged into main and this follow-up branch. No card redesign, source-threshold change, private record save or permission change is included.

### Fresh-checkout preview prerequisites

Use Node22.18+ and run from the repository root. The public reference and prepared-weather files below are generated and ignored; installing dependencies alone does not create them.

```powershell
npm ci --ignore-scripts
npm run collect:map-pilot -- --published
npm run build:waterway-archives
node --use-system-ca scripts/collect-prepared-weather.mjs
npm run check:command
npm run build:command
npm run build:import-map
npm test
npm run check
npm start
```

Collectors need network access and may report unavailable/stale publisher data. Keep those qualifications; do not create replacement zero readings or private fixtures. Prepared rainfall is public WPC data. The preview uses http://127.0.0.1:8777/command/ and the existing approved ArcGIS callback port. Building is required after source changes; refresh the page, not merely its fragment.

### Recheck on the repaired PR head

1. Repeat Millerton and Pine Flat with `?renderer=maplibre`, tilted and overhead: include all downstream watchpoints and basin edges, with the western labels clear of navigation. Repeat desktop/phone-width aspect ratios. Verify delayed input cancellation still wins.
2. Trigger an unsaved incident-required message, tab to Dismiss, press Enter/Space. Focus should return to the initiating control when visible, otherwise the current Watch/Work/Briefing destination. Repeat a pointer action in Safari. Automatic scope/capture invalidation must not steal focus.
3. At390×844 and short landscape dimensions, verify the selected-place caption never runs under Fit/Overhead/Map key. Check the anchored3D beacon as well; its separate screen-edge clamp is unchanged. If that beacon overlaps controls, record it separately rather than accepting a caption-only fix.
4. Test reduced motion and, with an authorized exercise incident, memory-only capture removal/newer-error preservation. Save no operational records. Record actual device/browser and distinguish desktop iframe checks from real touch hardware.

Automated projection and focus tests do not establish rendered Mac geometry, screen-reader behavior or actual-device performance. These rechecks remain acceptance gates.

## Fresh rainfall handoff — November30 follow-up

PR170 merged as008aaf79; main verify/deploy46513353960 succeeded. The next scoped repair addresses item3 above, without changing the renderer or cards.

The watershed collector now notifies the weather owner when validated rain-window identities change. Rain coalesces those updates with its existing fifteen-minute timer, waits while the map is hidden or playback is running, then adopts the newest available prepared/publisher delivery. A refresh keeps the chosen start/end through layer-ID rollover and starts paused. If that interval is no longer published, the displayed replacement is explicitly qualified. Source revisions, issue/valid dates and freshness guards remain unchanged.

During preparation, existing time controls stay usable; a candidate cannot erase a newer manual time choice. Early-advisory fallback loading rechecks the collector on arrival, so a newer timeline is not mistakenly marked consumed. Product/scope changes abort preparation, dispose obsolete candidates and prevent late repaint. Map camera, place, incident and official alert state are untouched.

Browser handoff: open Rain before watershed timing finishes; supported six-hour slots should arrive without toggling Rain. Select a six-hour period, deliver a newer same-time revision, and confirm time/legend/image agree. While playing, queue an update then scrub/Next/Pause; retain that newly requested time. Start Play while a replacement manifest is still loading; it must not stop the new playback. Repeat Watch→Work→Watch, phone Attention→Map, missing/expired windows and sign-out. These are pending rendered checks, not measured actual-device results.

This repair does not configure the dispatcher token or R2 secrets, guarantee fifteen-minute public collection, remove exercise guards or alter stored briefings.

## Windows rain verification — November30

Native Windows Chrome tested local `/command/` code2b58886b from draftPR171. Predictiondddf7106 was committed before evaluation. Screenshot dimensions3440×1392, Chrome125%; CSS viewport and frame rate were not separately measured. Public local inputs were refreshed with the existing collectors; no private record, credential or permission changed. The local preview remains at http://127.0.0.1:8777/command/.

| Bounded case | Result | Evidence / limit |
|---|---|---|
| Three.js river/rain scene | Partial | Pine Flat and Millerton selections render terrain, reservoir/watchpoints and corresponding evidence. Gray/jagged tile edges remain visible outside focused context. Full basin framing and terrain continuity are not accepted by this check. |
| Six-hour stepping, Play and Pause | Pass | Next changes overview to six-hour period; playback advances valid intervals; Pause leaves selected period and fixed six-hour inch legend. No measured smoothness/FPS claim. |
| Watch→Work→Briefing→Watch | Pass | Pine Flat, selected window and camera retained. Work is sign-in gated; no private workflows tested or records saved. |
| Public evidence refresh | Partial | Selected Dec2,10PM–Dec3,4AM PST window remains selected without product reselection. A distinct new publisher revision/window arrival was not forced; that race remains regression-tested rather than rendered acceptance. |
| Product/visibility changes | Pass, bounded | Rain→Off removes timeline. Refresh while Off does not restore rain. Returning to Rain restores the same period paused. Millerton selection changes map/evidence while retaining time. Not a proof of every delayed-network sequence. |

Score3 pass/2 partial/0 observed hard failures. The twelve prepared six-hour candidates normalize to eight accepted intervals under the current timing/source validators, plus the overview; discarded/absent periods are not zero rain. Refreshed Pine Flat evidence shows pool762.32ft observedNov30,1PM PST and keeps verification qualifications. Separate observation, forecast and collector dates remain material.

Next: render a controlled newer-window/revision arrival while paused and during playback; address terrain tile gaps under the existing county-3d-picture SIM problem; check actual phone, reduced motion, source gaps and authorized private saves with staff. This receipt does not upgrade earlier Mac framing/focus/caption or operational acceptance gates. PR171 remains draft and unmerged.
