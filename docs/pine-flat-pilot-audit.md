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
