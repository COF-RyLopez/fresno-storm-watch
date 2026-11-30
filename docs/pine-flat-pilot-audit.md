# Pine Flat / Kings River pilot readiness audit

Baseline: main a2d7366a608733c20ae7a77562639fbb0779aee0. Work continues on the three.js desktop Command workspace, with the existing MapLibre phone/startup fallback.

## Confirmed from current code and CI

- Three.js default/fallback lives in command/src/renderer.ts; shared scene adapter is site/lib/county-scene-map.js, backed by site/lib/county3d/.
- R2 county building tiles, USGS imagery with Esri fallback, GOES cloud tops, KHNX radar volume and HRRR gust trails are present. Raw radar/forecast-cloud/forecastWind methods are explicit no-ops; their presence is not a working feature claim.
- PR166 brought FEMA references, Caltrans cameras and sandbag sites into Command. PR167 DWR supply/office integration remains a draft.
- Baseline Node1165/1165, TypeScript, Command build and repository checks passed.
- Hydrography run46308308348 fails because npm run check reads generated site/command/index.html and that workflow omits the Command build. Its failure handler retains last-good published reference; this does not establish a live USGS service outage.
- Reservoir and gauge evidence series already exist in command-data.js and main.ts; old checklist wording is not proof they need porting. Their visibility/completeness remains to be checked.

## Not yet verified

The ten scripted cases in docs/superpowers/plans/2026-11-29-pine-flat-pilot-readiness.md remain open for actual browser verification. Browser discovery timed out; no screenshot, FPS, private save or actual-phone acceptance is claimed.

The coordinator's latest gbrain record notes missing R2 workflow secrets and a401 from the Pages dispatcher token. These are recorded setup needs, not newly tested credential results. No credential values were read or changed.

## Human test sheet

Terri, Operations and Planning should independently select a Pine Flat/Kings concern, explain what changed and its timing, distinguish observed/forecast/unknown evidence, inspect nearby access and facilities, assign verification in an authorized incident and create a handoff. Record time, coaching and incorrect conclusions. Targets: concern within60seconds, assignment within2minutes, handoff within3minutes. Staff testing requires their participation; an agent walkthrough does not substitute for it.
