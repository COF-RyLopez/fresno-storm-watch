# Fresno Storm Watch — temporary Self-Improvement Memory

Domain: fresno-storm-watch. Append-only; never change earlier attempts or outcomes. Predictions are committed before evaluation, outcomes in separate commits. Transfer to gbrain only when access works or Ryan asks; preserve order and prediction commit hashes in provenance. This log is outside site/ and is not a GitHub Pages artifact.

Evaluator: primary `npm test` (Node pass/total), supported by `npm run check:command`, `npm run build:command`, `npm run build:import-map`, `npm run check`, GitHub Actions verify/deploy and bounded browser checks. Main 408f206f (release0.104.0) passed1120/1120. Test count is not live-feed uptime, smooth-animation or operator-usability certification. Focused tests are scored separately by exact command.

Access check2026-11-27: no ToolSearch tool is exposed in Codex. Tool inventory searched; gbrain request_tools returned schemas for whoami/get_page/put_page/append_page/takes_add/takes_resolve but the corresponding functions are not exposed. Attempting whoami returned a local TypeError, not a server response. Profile and allowed_operations remain unknown. Do not assert an owner-side permission denial without a whoami response. Gbrain facts227/228 and local work/gbrain-setup-packet.md record the setup work; project/index/problem pages are not filed.

## Problem: weather-raster-playback

- domain: fresno-storm-watch
- root_cause: Visible raster sources are torn down before replacement readiness, and asynchronous map presentation is outside the playback clock.
- symptoms: Repeated rain/radar jumpiness reports; bytes preload while the map image still loads; network preparation extends the dwell; accumulation overview is mixed with six-hour playback.

### A1 — backfill of initial two-slot rendering attempt

- date: 2026-11-27
- agent: Codex Windows; model identity not recorded
- edit: Added bounded two-slot image presentation, awaited rendering and concurrent preload/dwell.
- files: site/lib/weather-raster.js, watch-terrain-map.js, command-weather-player.js, command/src/module-contracts.ts and corresponding tests
- rationale: Keep a visible frame until the next image is ready.
- predicted_fixed: Not recorded prospectively; no retrospective bet claimed.
- confidence: unknown
- status: historical, evaluated before Ryan's local-log instruction; uncommitted

#### A1 outcome

- observed_fixed: Async presentation and slot cancellation tests passed.
- missed: Missing next-frame error left a scheduled timer (expected0, observed1).
- regressions: One focused failure in the existing missing-buffered-frame case.
- score: 12/13 focused (before:9/11 player cases passed with the new tests; missing raster module was an additional file-level failure).
- verdict: kept locally for correction, not deployed; no prospective prediction exists.

### A2 — cancel failed preparation and retain ready-frame sequencing

- date: 2026-11-27
- agent: Codex Windows
- edit: Cancel the dwell timer when next-frame preparation fails; retain bounded slots and awaited presentation; remove duplicate stale completion paths if exposed by tests.
- rationale: A failed preload must not leave a queued advance or clear the valid current image.
- predicted_fixed: `node --test tests/weather-raster.test.mjs tests/command-weather-player.test.mjs` passes13/13, including missing-frame stop, old timer isolation, reduced motion, async readiness and source cleanup.
- confidence: 0.90
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A2 outcome

- prediction_commit: eddf16805101cc97a2913ed3e0789dd046cae2f1
- observed_fixed: Focused readiness, cancellation, reduced-motion and failed-preload tests all passed. Failed preparation cancels the dwell timer.
- missed: Actual map/weather integration, rainfall style and UI stability remain for the next attempt.
- regressions: None in this focused run; full suite not run in A2.
- score: 13/13 focused (before:12/13).
- verdict: kept in this branch; not deployed.

### A3 — synchronize actual weather products with ready images

- date: 2026-11-27
- agent: Codex Windows
- edit: Await map presentation for rain/gust/snow/radar before moving the displayed timestamp; remove per-frame gust clears and keep overview out of comparable six-hour playback.
- rationale: A player cannot guarantee readiness if product callbacks discard the map's Promise or clear the old frame first.
- predicted_fixed: New delayed-render/controller and mixed-duration playback regressions pass; existing forecast/radar/player tests remain green. Full npm suite, TypeScript/build/site checks pass before release.
- confidence: 0.82
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A3 outcome

- prediction_commit: 5aafd8fa0545ece8498dfe0cbd40944c62091f25
- observed_fixed: Delayed map/date synchronization, comparable-period sequence and slot tests passed in the combined focused suite.
- missed: Failed first six-hour frame emitted an error then overwrote it with paused status (`1 of 3`).
- regressions: Existing missing-rain-frame status assertion failed; TypeScript also rejected readonly palette passed into mutable colors parameter.
- score: 64/65 focused; TypeScript failed (before:A2 focused13/13 on a smaller suite).
- verdict: kept on branch for correction, not deployed; full regression and browser evaluation not yet run.

### A4 — preserve first-playable failure status

- date: 2026-11-27
- agent: Codex Windows
- edit: Do not overwrite show()'s failure report with a paused report when starting playback at the first six-hour frame.
- rationale: show() already owns load/render error reporting; duplicate completion reporting hides the actual failure.
- predicted_fixed: Focused65/65, complete Node suite and compiler/build/site gates pass after the paired readonly fix. Missing frame remains conspicuous and no stale timer survives.
- confidence: 0.92
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A4 outcome

- prediction_commit: b848ec0d8ebe12a334d766d1bf923eed4e662da3
- observed_fixed: Failed first-playable frame retains its error status. Complete Node suite and compiler/build/import-map/site checks passed.
- missed: Browser playback cannot be evaluated yet: local data offers only the overview, not current six-hour windows.
- regressions: None in1129 Node cases.
- score: 1129/1129 full suite (before:1120/1120 main; prior focused64/65). Coverage increased, not a measured speed score.
- verdict: kept; not deployed.

### A5 — evaluate current prepared frames and actual map playback

- date: 2026-11-27
- agent: Codex Windows
- edit: No new behavior planned; prepare current public WPC frames locally, inspect PNG alpha and compare frame dimensions/time/legend in desktop/phone browsers. Review outstanding code findings before release.
- rationale: Old local snapshots cannot evaluate current animation; a valid PNG signature alone does not prove visible nontransparent forecast pixels.
- predicted_fixed: Current prepared manifest supplies>=2 six-hour frames, custom PNG has nontransparent pixels, playback advances through actual six-hour dates without map/strip movement>1px. Stop/switch/reduced-motion and resource bounds remain intact.
- confidence: 0.80
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A5 outcome

- prediction_commit: d0db88f8332a4426d556baad3fce942749fa6bb6
- observed_fixed: Local current preparation produced13 frames (12 six-hour plus overview), no failed layers, one elapsed layer skipped;65 requests,203227 response bytes.
- missed: Alpha/content and timed browser dimensions not yet evaluated.
- regressions: Independent review found pause during presentation could leave internal index behind the displayed frame; GOES/radar slot ordering could change.
- score: Preparation13/13 selected current products; no all-feed success score. Previous Node1129/1129 did not cover those review cases.
- verdict: keep branch, fix review findings before release.

### A6 — settle paused presentation and retain fixed radar/cloud order

- date: 2026-11-27
- agent: Codex Windows
- edit: Track presentation separately from selection cancellation; settle the in-flight visual frame and index consistently on Pause, while newer selections supersede it. Starting Play waits for that settlement. Insert both GOES slots below both radar slots, below reference/operational linework.
- rationale: Physical presentation and metadata must share a commit boundary; product layering must not depend on fetch order.
- predicted_fixed: New delayed-render pause/resume and superseded-selection tests pass, fixed stack selection tests pass, entire Node suite/type/build checks remain green. Current-frame playback and desktop/phone dimensions can then be measured.
- confidence: 0.85
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A6 outcome

- prediction_commit: 99f576ad634a07c2b8be2846aeaaf398d55c7836
- observed_fixed: Pause/committed-index, superseded selection and fixed cloud/radar order regressions pass; all1132 Node tests plus compiler/build/site checks pass.
- missed: Live image audit found the custom WPC PNG entirely transparent, despite a valid PNG header and legend. Timed browser acceptance remains pending.
- regressions: No Node failures; zero visible rain pixels is a release-blocking cartographic failure tracked in weather-layout-obscures-context.
- score: 1132/1132 Node (before1129/1129). PNG audit0 nontransparent pixels of2017400.
- verdict: keep pause/stack repair; do not release until imagery is repaired. Standalone Python audit was blocked by Windows Application Control; approved Node audit produced the pixel evidence instead.

## Problem: weather-layout-obscures-context

- domain: fresno-storm-watch
- root_cause: Highly saturated rainfall and changing legend/status dimensions obscure terrain and shift the map during playback.
- symptoms: User screenshots show bright green rainfall over roads/terrain; repeated text/clutter complaints; weather-controller rebuilds legends and hides/shows status rows each frame.

### A1 — backfill of bounded weather strip and Calcite shell

- date: 2026-11-27
- agent: Codex Windows
- edit: PR153 moved weather controls below the map; PR154 added docked Calcite panels and reading Flow.
- rationale: Keep long evidence out of map overlays and retain one map.
- predicted_fixed: Historical prediction not recorded; no retrospective bet claimed.
- confidence: unknown
- status: historical

#### A1 outcome

- observed_fixed: Docked panels, focus/Back and phone pane checks passed; source times remained visible.
- missed: User still reports rain washout and text-driven animation jumps.
- regressions: Resize/footer mismatch found and repaired before PR154 merge.
- score: 1120/1120 Node tests at408f206f (before:1115/1115 on prior release; changed test coverage, not a measured usability gain).
- verdict: kept, merged/deployed0.104.0; mitigation only.

### A2 — fixed rain classes and stable weather furniture

- date: 2026-11-27
- agent: Codex Windows
- edit: Version the subdued six-band rainfall presentation for prepared/direct delivery; draw weather below reference/operational lines; deduplicate legend updates and reserve consistent time/status space; simplify Map key.
- rationale: Fewer fixed amount classes, restrained fill and stationary controls let users compare timing while retaining terrain and infrastructure context.
- predicted_fixed: Fixed-class boundary/renderer/style-compatibility and stable-legend regressions pass. No mixed publisher/custom palette. Existing freshness tests remain green. Desktop and phone frame stepping retain map/strip bounds within1px; one map; units/window/coverage warnings remain accessible.
- confidence: 0.80
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A2 outcome

- prediction_commit: 5aafd8fa0545ece8498dfe0cbd40944c62091f25
- observed_fixed: Amount-class/export and incompatible-prepared-style tests passed. Existing freshness tests passed in the combined suite.
- missed: TypeScript requires the legend helper to accept readonly bands. Browser stability/visibility prediction is not evaluated yet.
- regressions: Shared run has one rain-player error-status failure (weather-raster-playback A3).
- score: 64/65 focused; TypeScript failed (before:main1120/1120, different coverage).
- verdict: kept on branch for correction, not deployed.

### A3 — accept immutable legend contract and verify delivered frames

- date: 2026-11-27
- agent: Codex Windows
- edit: Make legend helper accept readonly data, then run compiler/build/full regression checks and a live custom WPC export probe. Inspect desktop/phone stepping, key, labels and dimensions.
- rationale: The palette is intentionally immutable; consumers should not require mutable arrays. Readiness and UI stability need actual renderer evidence in addition to unit tests.
- predicted_fixed: Compiler passes; focused65/65 and full suite pass; live WPC custom export returns a PNG with the six-band legend and verified dates. Desktop/phone stepping changes map and strip bounds by<=1px after initialization. No second map, unknown/missing data remains qualified.
- confidence: 0.86
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A3 outcome

- prediction_commit: b848ec0d8ebe12a334d766d1bf923eed4e662da3
- observed_fixed: Immutable palette contract compiles;1129/1129 tests and build/site checks pass. Live WPC export returned PNG signature89504e470d0a1a0a,11228 bytes, six bands and verified72-hour dates.
- missed: Local browser has only an overview; timed playback stability and nontransparent pixel content were not established by this run.
- regressions: None in the full Node suite.
- score: 1129/1129 full suite; compiler passed (before:focused64/65 and compiler failed).
- verdict: kept; browser prediction remains unverified rather than claimed successful.

### A4 — verify fixed controls with current imagery

- date: 2026-11-27
- agent: Codex Windows
- edit: Evaluate actual prepared six-hour frames and map key at desktop/phone widths; no additional design change unless defects are found and logged.
- rationale: Need current comparable frames to measure text/legend layout rather than infer smoothness from static screenshots.
- predicted_fixed: Six stable legend classes and retained operational context; map/strip bounds vary<=1px while stepping/playing; no horizontal overflow on390px phone; source window remains explicit.
- confidence: 0.82
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A4 outcome

- prediction_commit: d0db88f8332a4426d556baad3fce942749fa6bb6
- observed_fixed: Prepared current twelve six-hour frames and overview; fixed six-band key available.
- missed: Custom exported image has0 nontransparent pixels. Visual rainfall and playback stability are not accepted; a quiet image alone was insufficient evidence.
- regressions: Invisible rain overlay is release-blocking. Unit tests used PNG stubs and did not detect this live-render failure.
- score: PNG coverage0/2017400 nontransparent;1132/1132 unit tests do not substitute for this check. Previous live PNG content score unknown.
- verdict: do not deploy; preserve failure and fix exporter.

### A5 — diagnose empty custom WPC rendering against publisher output

- date: 2026-11-27
- agent: Codex Windows
- edit: Inspect actual qpf field type, publisher renderer value codes, queried numeric values and custom export definition. Compare the same-cycle publisher/custom image, then fix exact value matching or dynamic definition as evidence requires.
- rationale: A legend and PNG signature cannot prove the service drew the selected data. Exact publisher value codes and renderer field definitions may differ from normalized numeric display values.
- predicted_fixed: Same-cycle publisher image has visible pixels; preserving the actual renderer value/field contract yields>0 nontransparent custom pixels when publisher has coverage, with unchanged forecast dates/amounts and six fixed classes. Add a regression for the actual mismatch; full suite passes.
- confidence: 0.78
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A5 outcome

- prediction_commit: 6a6f94d7052715872c64f96ce7d7ab353f50106d
- observed_fixed: Same-cycle control demonstrated845986 visible publisher pixels; field is numeric qpf and renderer values match normalized codes.
- missed: Adding the publisher delimiter or using a simple uniform dynamic renderer still produced0 visible pixels. Value-code hypothesis did not fix the response; server/proxy cause remains unknown.
- regressions: None additionally deployed; custom-render path remains blocked.
- score: Publisher845986/2017400 nontransparent pixels; all three custom export variants0/2017400. This disproves the matching-only prediction.
- verdict: supersede custom export approach; retain source-image contract and recolor verified publisher PNG instead.

### A6 — recolor verified publisher PNG in preparation and direct fallback

- date: 2026-11-27
- agent: Codex Windows
- edit: Use pinned pngjs for Node preparation and browser canvas for direct fallback, sharing a numeric-value-to-color transform. Preserve source geometry/dates/revision validation, transparent/missing pixels and fixed six-band legend. Keep recorded experiments unchanged.
- rationale: Publisher rendering works; applying a documented display palette to that image avoids unreliable dynamicLayers while retaining authoritative contour boundaries. Prepared delivery avoids repeated client conversion.
- predicted_fixed: Source palette pixels map to their exact amount classes; unsupported pixels stay transparent. Live output contains visible pixels comparable to publisher coverage, no green wash, valid dates and12 current six-hour frames. Tests/type/build pass, browser map/strip moves<=1px during playback and operational symbols stay visible.
- confidence: 0.87
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A6 outcome

- prediction_commit: c009542d60eeaeaad754f02c7d5cb7c34d8fff01
- observed_fixed: Shared publisher-PNG recoloring produces six muted amount bands; prepared collection produced13 current images including12 six-hour frames. Desktop1280x720 and phone390x844 playback retained fixed map, strip, time and legend rectangles across multiple frames; measured movement0px and no horizontal overflow. Pause settled to the displayed frame. Static reviewer found no release-blocking defect.
- missed: Pixel coverage differs from original because unsupported/antialiased colors outside the documented tolerance remain transparent; live sample813681/2017400 nontransparent versus publisher control845986. No claim that clear pixels mean zero rain. Actual phone hardware, full-day monitoring and operator acceptance remain untested.
- regressions: None observed in1132 Node tests, TypeScript, Command build, import-map generation or repository checks. No private records or permission changes.
- score: Unit1132/1132 before and after conversion; live output0->813681 nontransparent pixels with alpha0..200; desktop7 samples and phone6 samples each0px layout movement. Prepared collection13/13 requested supported frames,0 failures; unsupported slot13 skipped explicitly.
- verdict: kept; ready for release validation, not a certification of all feed uptime or production usability.

### A7 — release validation of weather clarity package

- date: 2026-11-27
- agent: Codex Windows
- edit: Set package release0.105.0, document actual PNG conversion and evidence, rebuild Command/import map and run final regression/deployment checks. Preserve all prediction commits in Git history.
- rationale: Release artifacts must match the tested source and the display repair must not compromise source freshness or private exercise restrictions.
- predicted_fixed: Node1132/1132, TypeScript/build/repository checks and GitHub CI pass; published Command shows six fixed amount bands, stable timeline and bounded two-slot rendering with current forecast dates. SIM log remains outside Pages.
- confidence: 0.9
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A7 outcome

- prediction_commit: bfd33654 (full hash recoverable from Git)
- observed_fixed: Release0.105.0 passed1132/1132 Node tests, TypeScript, Command build, import-map generation, repository checks and git diff --check.
- missed: Remote CI and deployed-page checks not run yet; those claims remain unverified and are covered prospectively by A8.
- regressions: None observed locally. Existing Vite warning for runtime vendor CSS path remains; built app loaded the stylesheet in browser checks.
- score:1132/1132 before and after release build; local validation gates5/5.
- verdict: kept locally; remote release pending.

### A8 — remote CI and published-page validation

- date: 2026-11-27
- agent: Codex Windows
- edit: Push reviewed branch, create PR for0.105.0, require green CI, preserve SIM prediction commits with a normal merge, and verify the deployed Command page. Append the actual remote outcome in a separate commit.
- rationale: Windows checks do not cover Linux CI, Pages packaging or current public-data collection.
- predicted_fixed: Verify CI passes, Pages publishes the exact merged source, six fixed rainfall bands appear with current forecast timing, and SIM log/private data remain outside the Pages artifact. Existing exercise label and access controls remain.
- confidence: 0.88
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

## Problem: retained-feed-freshness

- domain: fresno-storm-watch
- root_cause: Retained feed values can retain a successful assessment after collection fails or the source ages.
- symptoms: docs/code-review-repairs-2026-11-24.md records two controlled-clock failures; old successful timestamps and changed source revisions require separate handling.

### A1 — backfill of reassessment and prepared-delivery guards

- date: 2026-11-27 (backfill; original work November24)
- agent: Codex Windows
- edit: PR149/1f114a9f reassessed retained bundles; PR152/f51252b0 validated prepared rainfall freshness/revisions with direct-publisher fallback.
- rationale: Never turn a failed collection into current or safe conditions.
- predicted_fixed: Historical prediction not recorded; no retrospective bet claimed.
- confidence: unknown
- status: historical

#### A1 outcome

- observed_fixed: Changes merged; current main includes freshness/revision/cancellation regressions.
- missed: All-feed operational success rate is unknown; source availability is not certified by unit tests.
- regressions: None attributed in this session; historical per-PR totals unknown.
- score: Main1120/1120 at408f206f; before per-attempt score unknown.
- verdict: kept; regression sentinel, not a claim all feeds are healthy.

+### A2 — refresh public published feeds and verify source times

- date:2026-11-29
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:a2d7366a; branch:fix/pine-flat-pilot-readiness
- edit:Run the existing main Pages workflow once using the already authorized GitHub account, then compare published generatedAt, PFTC1/PFQC1 observation times and forecast issue/valid times. No new scheduler, credentials, source classifications or app permissions.
- rationale:Published reservoir/pilot/timeline copies are around3.5hours old; coordinator records external-dispatcher credential failure. A bounded refresh can provide current test inputs while permanent credentials remain an owner setup task.
- predicted_fixed:Existing verification/deploy workflow succeeds; published source collection times advance and usable observation times remain publisher supplied. Old/missing values remain qualified, not rewritten as current. Source errors or unchanged times are recorded explicitly. This does not claim reliable15-minute unattended scheduling.
- confidence:0.85
- status:pending
- prediction_commit:Local commit recorded before dispatch/evaluation.

## Problem: flood-scenario-realism

- domain: fresno-storm-watch
- root_cause: The 3D flood page renders through the ArcGIS SceneView: depth is a draped colour image, footprints are flat-coloured extrusions recoloured by renderer swaps or edits, and cars are a 2D canvas on a plane. There is no water surface, lighting, imagery or vehicle geometry to make the scenario read as a real place.
- symptoms: Ryan asked (2026-11-27) to recreate the flood scenarios as playable three.js scenes "for better rendering and realism".

### A1 — three.js scenario page (terrain, water surface, GPU-classed buildings, instanced cars)

- date: 2026-11-27
- agent: Claude Code desktop (Opus 5.5)
- edit: New site/flood-scenario-3js.html + flood-scenario-3js.js with vendored three 0.187.0: Terrarium terrain draped with Esri World Imagery, a water surface displaced to terrain + depth decoded from the existing depth PNGs (legend inverted), fresnel/sun/turbidity shading with animated normals, Overture footprints as one merged mesh coloured in the shader from the clock (per-building class hours in a data texture), evacuation cars as an InstancedMesh on the terrain. Compact gzip footprint binaries per scenario (scripts/build-flood-footprints-3js.py) because footprints.geojson is not committed.
- files: site/flood-scenario-3js.{html,js}, site/lib/flood-three-model.js, site/vendor/three-0.187.0/, site/data/flood-scenarios/*/footprints-3js.bin, scripts/build-flood-footprints-3js.py, tests/flood-three-model.test.mjs, scripts/check.mjs
- rationale: A shader-driven scene removes per-tick renderer rebuilds (classes come from a uniform) and adds the physical cues (water level against walls, reflections, terrain, imagery) the SceneView page lacks.
- predicted_fixed: npm test passes 1132+new/1132+new; npm run check passes; the page loads Big Dry Creek and Redbank with no console errors, shows water rising against buildings and moving cars, and plays at >= 30 fps on Ryan's MacBook Air at the opening view (perf readout).
- confidence: 0.6
- status: pending
- prediction_commit: Commit containing this block; exact hash will be appended with the outcome.

#### A1 outcome

- prediction_commit: aafabdd4
- observed_fixed: site/flood-scenario-3js.html loads Big Dry Creek (3.7 s on localhost) and Redbank with no new console errors; T+4 h counters match the scenario (9,677 acres, 12,915 buildings with water). Water rises against footprints, impact colours follow the clock in the shader, cars move along roads as instanced vehicles. npm test 1135/1135 (before 1132/1132 on 5885b0b9); npm run check passed.
- missed: The >= 30 fps prediction was not measured: the browser pane was hidden (rAF throttled to ~11 Hz) and Ryan was not watching. Proxy: GPU-synced render 9.3 ms median at 1568x1212 with 2.91 M triangles, plus 3.0 ms per clock tick, on Ryan's Mac. Decoding a new depth frame costs ~45 ms on the main thread (one hitch per 15 model minutes). Flood front lines, velocity, water shadows and NSI points without footprints are not drawn.
- regressions: none observed. Mid-session slip: deleting a scratch .claude/ in the worktree removed tracked .claude/skills/calcite; restored before committing, never committed.
- score: 1135/1135 tests; fps unmeasured (prediction not confirmed).
- verdict: kept on feat/flood-threejs (701e8aba) for review; fps check pending a visible-pane run.

## Problem: county-3d-picture

- domain: fresno-storm-watch
- root_cause: Storm Watch's maps do not give emergency managers a consistent operational picture across renderers and workflows.
- symptoms: Current three.js migration checklist still defers release/gauge trend evidence, live service checks, Briefing continuity and staff/device acceptance. Canonical history A1-A11 is in gbrain sim/problems/fresno-storm-watch-county-3d-picture; do not renumber or rewrite it here.
+
### A12 — Pine Flat/Kings River pilot-readiness baseline on current three.js Command

- date: 2026-11-29
- agent: Codex Windows; model: GPT-6 family, exact runtime model not exposed
- domain: fresno-storm-watch; round:12; repo/base:a2d7366a608733c20ae7a77562639fbb0779aee0; branch:fix/pine-flat-pilot-readiness
- edit: First audit, not a renderer migration. Check live rainfall/release/pool/downstream-gauge freshness, selected-place/map evidence, Work/Briefing continuity and desktop/phone fallback. Review draft PR167 against live DWR responses. Record each check as pass/fail/unverified before any scoped repair. Preserve three.js as desktop default and existing MapLibre fallback.
- files: command/src/main.ts, command/src/renderer.ts, site/lib/county-scene-map.js, site/lib/command-data.js, docs/county-3d-checklist.md, PR167 diff; initial changes limited to plan/audit log.
- rationale: Earlier project summary lagged the implemented renderer. Current checklist explicitly defers release/gauge trend evidence and live DWR/actual-device acceptance. A user workflow must be evaluated against the current three.js entry, not the legacy map or recorded benchmark.
- predicted_fixed: Baseline should reproduce at least one missing reservoir trend/detail capability in Command; current renderer choice should match renderer.ts (three on capable desktop, MapLibre fallback on phone/failure). Retained source dates should not become current after failed checks. Score10 scripted pilot cases separately from Node pass/total and TypeScript/build checks. Source availability, account-dependent writes and actual-device acceptance may remain unverified; record these rather than claiming success. No operational records, activation changes, permissions, credentials or public sharing are changed by this audit.
- confidence:0.75
- status:pending
- prediction_commit: The local prediction commit will be linked before evaluation. This round records baseline findings; subsequent fixes require a new attempt.

#### A12 outcome

- prediction_commit:859e60a094cccfc2aa31714fd865377ba668cabf
- observed_fixed: Main a2d7366a confirmed three.js desktop default, MapLibre phone/startup fallback, R2 building and weather adapters. Node1165/1165, compiler/build/site checks pass. CI46308308348 failed on missing generated site/command/index.html, not an established USGS publisher outage.
- missed: Trend evidence already exists in Command source; predicted missing capability is unconfirmed pending visual inspection. Browser control timed out after300seconds. All10 operator cases remain unverified; no actual-device or private write acceptance claimed.
- regressions: No application code changed during baseline.
- score:1165/1165 Node; compiler/build/site gates3/3; operator cases0 verified/10, all10 unverified rather than scored as app failures.
- verdict: baseline retained; next repair targets confirmed secondary-workflow build prerequisite.

+### A13 — live public source check for Pine Flat and draft DWR references

- date:2026-11-29
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:a2d7366a; branch:fix/pine-flat-pilot-readiness
- edit:No new map behavior. Read published pilot/reservoir/timeline metadata and query the two public DWR services used by draft PR167 with its Fresno bounds/filter and WGS84 output. Compare returned completeness, field dates, county geometry and unknown/retained labeling requirements.
- rationale:The author's cloud could not reach DWR; source reachability and timestamps need independent verification before claiming the three.js pilot current.
- predicted_fixed:Public DWR queries should return complete WGS84 results without authentication; inspection dates may be historical and must remain distinct from query time/availability. Published Pine Flat observations and gauge checks receive explicit fresh/stale/unknown results based on their own timestamps. No data is silently relabeled current. Actual map/UI checks stay unverified if browser access remains unavailable.
- confidence:0.80
- status:pending
- prediction_commit:Local log commit recorded before network evaluation.

## Problem: hydrography-build-prerequisite

- domain:fresno-storm-watch
- root_cause: Secondary refresh workflow invokes shared site validation without generating required Command Vite output.
- symptoms: Run46308308348 ends ENOENT site/command/index.html; old hydrography is retained after validation fails.

### A1 — build Command before secondary-workflow site validation

- date:2026-11-29
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- edit:Add npm run build:command before npm test/npm run check in .github/workflows/hydrography.yml. Reproduce missing generated index before repair; retain existing last-good/failure behavior.
- rationale: Shared validation requires a generated entry point absent on clean checkout.
- predicted_fixed: Missing-index check reproduces ENOENT; Command build restores the entry and unchanged site validation passes. Node1165/1165 and compiler/build gates stay green; GitHub PR CI passes. No geometry, credential, permission or operational-record changes.
- confidence:0.95
- status:pending
- take_row:1, gbrain sim/problems/fresno-storm-watch-hydrography-build-prerequisite; holder:world per authorized fallback.
- prediction_commit:This block is committed before reproduction and repair.

## Outcome receipts — November29 pilot pass

These append-only receipts identify their earlier problem section explicitly; original predictions remain unchanged.

#### A13 outcome — county-3d-picture

- prediction_commit:d4043c3f191e006258ee9759f5df3ae709596e4e
- observed_fixed: Public source audit at2026-11-30T04:53:40Z reached both draft PR167 DWR services without sign-in. Supply query returned2 Fresno records; office bounding-box query returned3, of which2 are inside county geometry. Both complete WGS84 responses, CORS*. Supply inspection dates2024-09-25/2024-10-01 remain historical, not availability confirmation. Published reservoir/pilot/timeline copies were approximately3.5hours old; finite PNF162cfs/762.04ft and HADS PFQC1 1.47ft/PFTC1 762.06ft exist, so latest null daily slots do not prove no data. Browser access later recovered: published three.js Command displays release/gauge charts and pool under Details, with overdue qualifications and unverified downstream travel times.
- missed: Draft PR167 map rendering is still unverified; source access alone does not accept it. Rain initially exposes only one72-hour frame, not the intended six-hour playback; subsequent refreshed delivery needs checking. Actual-device and full private-save workflow not yet accepted.
- regressions: No application behavior changed by this source audit.
- score: Public DWR services reachable/complete2/2; exact source observations/dates recorded separately from1165/1165 unit baseline. Ten operator cases tracked separately in audit; no blanket pass.
- verdict: bounded source audit retained; full pilot readiness remains partial.

#### A2 outcome — retained-feed-freshness

- prediction_commit:d679e9454c341bade78bf51a8f199ab98f6ee2da
- observed_fixed: Main verify/deploy run46356224970 succeeded. Published pilot generatedAt advanced01:18:33Z to04:58:33Z; reservoir01:17:15Z to04:56:19Z; watershed timeline01:17:17Z to04:56:20Z on2026-11-30. HADS pool PFTC1 now762.08ft and PFQC1 near-dam stage1.46ft at04:00Z, no source error. Command Refresh retained Pine Flat selection and showed newer CDEC762.07ft pool/158cfs release with independent observation times; existing review rules updated the reason. Six-hour rain delivery recovered13 timeline entries after refreshing/reselecting rain.
- missed: Permanent unattended15-minute dispatch remains unverified; coordinator's401 credential issue and R2 refresh setup are not repaired. Initial stale app required evidence refresh and rain reselection before full frames appeared. This is one bounded refresh, not a reliability certification.
- regressions: No application, credential or permission changes. No test operational records saved.
- score: One requested main verify/deploy1/1; three published collection times advanced3/3. All-feed availability, actual-device FPS and long-duration reliability remain separate unknowns.
- verdict: kept public refresh; schedule ownership remains open.

#### A1 outcome — hydrography-build-prerequisite

- prediction_commit:5f8a4db5a3c44a612c3a953292416c6102879a12
- observed_fixed: Missing generated Command index reproduced the exact ENOENT in npm run check; npm run build:command regenerated it and unchanged validation passed. One build prerequisite added to hydrography.yml in d4043c3f. Node1165/1165, TypeScript/build/site checks pass; PR168 verify run46356681453 passed on a clean GitHub runner. PR deploy correctly skipped.
- missed: Full weekly USGS acquire/apply workflow has not been rerun with this branch, so restored reference freshness is not claimed. Published last-good geometry/failed status remains until a successful actual refresh.
- regressions: None observed in tested scope; map behavior, source permissions and private records unchanged.
- score: Missing-index reproduction fails as expected, after-build check passes;1165/1165 Node; PR verify1/1. Live hydrography refresh not measured.
- verdict: kept in PR168, awaiting review/merge; failure handling retained.

#### A12 operator audit supplement — county-3d-picture

- observed_fixed: Browser recovered; current published three.js desktop,390x844 layout, explicit fallback, chart/source qualifications, assignment incident gate and memory-only briefing handoff checked. Fresh six-hour rain frames played to the end. Own unsaved capture removed, assignment canceled; no saved test records.
- missed: Trigger-only fit omits the wider basin/downstream picture. Persistent capture notice obscures phone legend and survives removal. Protected facilities/private saves, actual devices, smoothness/FPS and long-duration acceptance remain unverified. Last browser attempt to restorethree.js/reset viewport timed out; final UI state unknown.
- score:10-case audit4 pass/1 fail/5 partial; Node baseline1165/1165 separately. See docs/pine-flat-pilot-audit.md for per-case limits.
- verdict: pilot remains preview; narrow map-fit/status fixes next, not a card redesign.


- final_receipt: Outcome commit1e99be90; PR168 verify46357184358 passed on that head. Main public refresh46356224970 succeeded; no merge or full hydrography acquisition claimed.

## Continuing repairs — prospective predictions

### A14 — frame river triggers with watershed and configured watchpoints

- date:2026-11-29
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:aaf9f6cc (PR168 merged); branch:fix/command-context-framing
- edit:Extract renderer-neutral concern focus bounds; river concerns include trigger, configured place/watchpoint features and matching published watershed even when a trigger exists. Preserve focused non-river/care/alert behavior. Wire the shared camera fit without changing manual camera retention, source rules or rendering defaults.
- rationale:main.ts uses only triggerFeatures when nonempty, dropping the basin and other known watchpoints. Both renderers consequently focus too tightly on the dam.
- predicted_fixed:New hand-checked Pine Flat/Millerton bounds regressions fail before implementation and pass afterward, including absent watershed/trigger geometry and existing non-river focus. Full Node baseline1165/1165 plus added cases, TypeScript/build/site/PR CI stay green. Browser selection on three.js and explicit fallback fits upstream watershed and downstream configured context; trigger remains highlighted. No hydraulic connectivity or travel time inferred.
- confidence:0.88
- status:pending
- prediction_commit:Commit this block before evaluations; append exact hash afterward.

#### A14 intermediate review

- observed:1173/1173 and TypeScript/build/site checks pass after a JSDoc inference repair. Independent reviewer found that river-first/watershed-second publication can consume the fit too early. Footer's pinned Calcite5.1 layout uses normal flow; actual UI remains pending Windows input access.
- verdict:Keep bounds composition; do not claim asynchronous framing fixed. Follow-on A15 records a new prediction before its tests.

### A15 — defer river focus until context arrives, respecting manual navigation

- date:2026-11-29
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:5614361a; branch:fix/command-context-framing
- edit:Replace pending-fit boolean with a small pending focus request. While matching river watershed is absent and feeds are loading, retain the request. Resolve once geometry arrives or loading finishes; cancel when users pan/zoom/keyboard-navigate the actual map. A new selection or explicit Fit requests a new fit. Preserve cached camera restoration and non-river behavior.
- rationale:Independent review found separate river and watershed jobs can publish in either order. A14 bounds composition alone consumes the fit before late geometry exists. Programmatic camera notifications cannot identify user intent, so cancel on actual map input rather than all camera callbacks.
- predicted_fixed:New delayed-arrival/cancellation/changed-selection/failure-completion tests fail before implementation and pass afterward using the real bounds helper; no camera jump on late arrival after manual input, and missing watershed does not block local context forever. Existing1173 tests plus additions, TypeScript/build/site/PR CI pass. Browser checks remain separately required.
- confidence:0.86
- status:pending
- prediction_commit:Commit before new tests/evaluation. A14 intermediate review gap preserved, not rewritten.


### A9 — dock dismissible status outside the map/weather and invalidate removed captures

- date:2026-11-29
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:aaf9f6cc; branch:fix/command-context-framing
- edit:Move the existing save-status region into the existing Calcite Shell footer flow with an explicit keyboard-accessible dismiss button. Bound long status text and resize the existing map when visibility changes. Associate capture success status with its capture ID; remove it when that capture disappears, without hiding newer errors or other statuses.
- rationale:Fixed bottom85px placement covers phone rainfall legend, and removeCapture currently cannot invalidate an obsolete success message.
- predicted_fixed:New status lifecycle tests fail before implementation, then pass for dismissal, capture removal, unchanged captures, newer error preservation and scope clearing. At390x844 and1280x720 a real status occupies reserved footer space, never intersects the weather legend; full unit/type/build/site/PR checks pass. Existing weather/hazard failures remain inline and do not disappear on a timer. No records saved or source metadata altered.
- confidence:0.86
- status:pending
- prediction_commit:Commit this block before evaluations; append exact hash afterward.


#### A15 intermediate review

- observed:1177/1177, type/build/site and PR CI pass; initial late-arrival branch is fixed.
- missed:Second review found global/keyboard control cancellation, unfitted-camera caching on return visits, and retained errors masking active retries. No visual acceptance claimed; A16 covers new counterexamples prospectively.

### A16 — retain correct focus intent across cached visits, keyboard controls and source retries

- date:2026-11-29
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:c41758a5; branch:fix/command-context-framing
- edit:Track settled versus unresolved place fits so an unfitted camera cannot be cached/restored; retain manually canceled cameras. Bind cancellation to captured map clicks (including keyboard zoom buttons), map navigation keys, and the existing three.js global arrow-key path. Expose current watershed-job pending state independently of retained errors/checked times, so an active retry waits correctly.
- rationale:Second read-only review found three counterexamples to A15: A→B→A before geometry, Enter/Space navigation-control activation/global OrbitControls arrows, and retry with retained previous failure. These were missed by the first four tests; preserve that miss explicitly.
- predicted_fixed:New real focus/cache/input/retry regressions fail before changes and pass afterward; old failures remain qualified while the retry is pending. Prior1177 tests and type/build/site/PR checks remain green. Source fetch chronology does not determine camera framing, and manual camera intent wins. Browser geometry/actual-device checks remain unverified until Windows input is available.
- confidence:0.84
- status:pending
- prediction_commit:Commit before new tests/evaluation; append original hash afterward.


## Continuing repair outcome receipts

#### A14 outcome — county-3d-picture

- prediction_commit:61074cfb80a96d2e9b9f131dfb0557f83fd0b759
- observed_fixed:Bounds composition tests RED4/4 then GREEN4/4; includes published watershed and configured watchpoint/trigger geometry without changing non-river/care/alert rules. Live public PNF/MIL geometry checks expand their extents correctly. Implementation5614361a merged in PR169/33a624e3; main deploy46359969360 succeeded.
- missed:First type gate exposed empty-array inference; explicit JSDoc repaired it. Independent review found late-arrival ordering was still wrong; A15/A16 handle it. Actual three.js/fallback browser framing remains unverified because Windows input is denied; Mac requested but not connected.
- regressions:No full-suite regression; initial broader framing claim was incomplete and is not scored as a visual pass.
- score:1173/1173 after initial8 added tests versus1165/1165 baseline. Latest combined repair1183/1183; browser acceptance separate.
- verdict:kept, merged169; prediction partial, preserve missing browser evidence and review finding.

#### A9 outcome — weather-layout-obscures-context

- prediction_commit:61074cfb80a96d2e9b9f131dfb0557f83fd0b759
- observed_fixed:Four status lifecycle regressions RED then GREEN. Existing footer now reserves normal-flow space, with explicit native dismissal, bounded text and resize notification. Capture-ID reconciliation clears removed-capture success while preserving newer errors; scope clearing removes text. Independent reviewer confirmed pinned Calcite5.1 footer layout contract and lifecycle wiring. Merged in169/33a624e3, deployed46359969360.
- missed:Actual390x844/1280x720 status-to-legend intersection, keyboard focus and screen-reader behavior were not measured on repaired UI. Windows GetCursorPos denied input; in-app browser cannot reach Windows localhost. No connected Mac host; Mac handoff prepared.
- regressions:No unit/type/build/site regression observed; no private records saved or permission changes.
- score:4/4 status behavior tests; combined suite1183/1183. Pixel/actual-device/operator acceptance remains unverified.
- verdict:kept, merged169; predicted visual acceptance remains partial.

#### A15 outcome — county-3d-picture

- prediction_commit:b44be712876b5d0aebc99bf7bd5c204bae4291ff
- observed_fixed:Four delayed-focus/cancellation/new-place/failure-completion tests RED then GREEN using real geometry bounds. First arrival race fixed in c41758a5, merged169/33a624e3. Type gate initially rejected number[] versus Bounds tuple; explicit contract repaired it.
- missed:Independent re-review reproduced global arrow/keyboard-button cancellation gaps, an unfitted camera cached on A→B→A, and retained source errors masking active retries. These were not covered by the first4 tests; A16 records a new prospective repair. No browser acceptance inferred.
- regressions:No existing Node failures; initial cancellation scope was incomplete.
- score:1177/1177 after4 additional cases (before1173/1173); PR verify46359227239 passed. Actual UI/device checks not run.
- verdict:kept as initial mitigation; prediction partial, superseded edge handling by A16.

#### A16 outcome — county-3d-picture — local and independent review

- prediction_commit:5aece321381c5b267ee5f1c5b0d52f829627a57b
- observed_fixed:Initial edge run4/8 passed,4 failed as predicted. Cached-restore case then RED7/8; final pointerup→generated-click ordering regression RED8/9. All now pass. Focus tracks settled camera eligibility and current requested place; restoring a different cached place does not settle an abandoned request. Keyboard-control clicks cancel; pointer-generated click preserves a new pointerup selection. Current watershedPending distinguishes active retry from retained failure. Real collector test keeps error qualification during retry and clears it only on success. Reviewer confirmed all reported blockers resolved.
- missed:Actual Mac/phone/rendered UI remains unverified; Mac is not connected. PR170 final-head CI still pending at this local receipt; prior9368f55d check is not evidence for a later pointer fix.
- regressions:Review caught generated-click cancellation introduced by broad click handling; fixed and regression preserved. No remaining full-suite/type/build/site failures. No operational writes, credentials or access changes.
- score:Final1183/1183 Node, TypeScript/Command build/site gates3/3; focused request9/9 and source-retry1/1. Before final pointer fix1182/1182 with new RED test exposing the gap. Runtime FPS/source uptime are separate unknowns.
- verdict:kept in draftPR170 for final CI and Mac visual check; no deployment or operational acceptance claim.


### county-3d-picture A17 — keep standard-map watershed fits inside padded tilted viewport

- date:2026-11-30
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:1d6f321b; branch:fix/command-context-framing
- edit:Merge current main (DWR PR167) without rewriting predictions; account for perspective tilt and navigation/label clearance in MapLibre fallback fits. Preserve three.js default, focus cancellation and source rules.
- rationale:Mac Chrome/Safari clips western Millerton context. cameraForBounds is unpitched; applying50degree pitch can magnify near-edge points. Short maps discard caller padding.
- predicted_fixed:Independent projection tests keep all four footprint corners within padded390x360/900x600 tilted and overhead views, without integer snapping. Node1183 baseline plus added tests, type/build/site/PR gates pass. Mac visual recheck still required; no actual-device/FPS claim.
- confidence:0.82
- status:pending

### weather-layout-obscures-context A11 — recover dismissal focus and separate phone caption/actions

- date:2026-11-30
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:1d6f321b; branch:fix/command-context-framing
- edit:Restore focus to eligible initiating control on explicit dismissal, or active destination fallback. Automatic invalidation never steals focus. Place caption/actions in separate flex columns; document local public-data prerequisites.
- rationale:Mac review found focus drops to body after Dismiss; caption right100px does not reserve actual action-panel width. Mac A10 results are on gbrain and PR170 comment7270632494, not a new Windows evaluation.
- predicted_fixed:New tests RED then GREEN for explicit dismissal, hidden/removed origin fallback, newer messages and automatic clearing; existing capture lifecycle stays green. Browser geometry and signed-in capture flow remain follow-up gates.
- confidence:0.85
- status:pending

#### county-3d-picture A17 outcome

- prediction_commit:41a54850319d4977871fd81eeb3374e5e041f523; gbrain take7, holder world.
- observed_fixed:Current main f2063192 merged without rewriting history (969b845d). New projection/reduced-motion/small-viewport tests RED3/3 then GREEN3/3. Standard fallback now fits with symmetric control/label margins and an analytic perspective distance guard; fractional zoom retained. Three.js default and existing focus/input/source behavior unchanged.
- missed:Repaired Mac viewport geometry and actual phone still require visual recheck; no browser/device/FPS acceptance inferred from synthetic footprint projection. Native Windows inventory exposes no Chrome/browser window in this pass.
- regressions:First full run1191/1192 failed the generated-import-map consistency gate; npm run build:import-map updated both affected pages and their CSP hashes. No source failure hidden. Final1193/1193 after added body-focus regression.
- score:Focused fit3/3; combined status/fit12/12. Full1193/1193 (prior PR head1183/1183; merged DWR adds2 and this repair adds8). TypeScript/build/import-map/site gates pass. Remote CI pending at local receipt.
- verdict:kept in draftPR170; visual part remains unverified.

#### weather-layout-obscures-context A11 outcome

- prediction_commit:41a54850319d4977871fd81eeb3374e5e041f523; gbrain take9, holder world.
- observed_fixed:Explicit dismissal now restores a connected visible enabled initiating element, otherwise current destination control; automatic capture/scope invalidation never steals focus. Status lifecycle9/9, including5 added cases. Caption/actions use separate flex columns; local public-data prerequisites and exact Mac recheck are documented.
- missed:Actual repaired phone layout, anchored3D beacon collision, screen reader and signed-in capture-removal remain unverified. Existing beacon clamp is unchanged; no claim of resolving an unobserved beacon-only issue.
- regressions:First focused11-case run5/11 (six expected repair failures); initial implementation11/11. Independent reviewer caught body as a false eligible origin; new regression RED8/9 status cases, then GREEN9/9 after excluding body/documentElement. Full-suite import-map failure and regeneration recorded under A17. Vite retains its existing runtime vendor-CSS warning.
- score:Final status9/9, combined focused12/12, full1193/1193; TypeScript/build/site checks pass. Mac original checklist2 pass/3 partial per browser remains the last visual score, not upgraded by unit tests.
- verdict:kept in draftPR170; local logic verified, browser acceptance pending.

### retained-feed-freshness A3 — hand fresh rainfall windows to the active weather view

- date:2026-11-30
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; base:008aaf7947cafdbc33ad660ec03c177b28b49e78; branch:fix/command-rain-refresh
- edit:Notify rain owner of changed collector timeline; coalesce periodic/source refresh, defer while playing/hidden, retain exact selected valid interval across layer rollover, reject obsolete async completions. Existing prepared/publisher checks remain.
- rationale:Pilot audit needed refresh/reselection after overview-only rain. Collector never informs weather owner; timer destroys player regardless of visibility/playback.
- predicted_fixed:New late-timeline, unchanged-input, revised-cycle, hidden/resume, playback/pause, coalescing and superseded-product regressions RED then GREEN. Existing1193 plus added tests, type/build/import-map/site/PR CI pass. No camera/place reset or automatic playback restart. Live unattended dispatcher/R2 credentials and device/FPS acceptance remain unverified.
- confidence:0.82
- status:pending

#### retained-feed-freshness A3 outcome — initial implementation and review

- prediction_commit:76c1b9b018967e68e814d45760b7b4e81d7e39cf; gbrain take7, holder world.
- observed_fixed:Initial RED18/23 then GREEN23/23. Nine added controller regressions bring focused58/58 and full1202/1202; TypeScript/build/import-map/site pass. New collector windows are adopted; source/timer updates coalesce while playing/hidden and retain selected intervals in tested cases.
- missed:Reviewer found scrub/Next during queued refresh loses requested time because initial paused event drains too early; new collector timeline during advisory fallback fetch is marked consumed without being used. Both block release and require A4.
- regressions:Initial TypeScript implicit-any failure repaired with existing window shape. Supplementary timer test26/27 failed because a15-minute mock jump also advanced playback to its end; isolated clocks fix fixture. Expected initial failures, fixture miss and review counterexamples retained. No source/credential/permission/record changes.
- score:58/58 focused,1202/1202 full, type/build/site pass; actual browser/device/live schedule unverified.
- verdict:kept as initial branch mitigation, not released; A3 prediction partial.

### retained-feed-freshness A4 — preserve pending selection and consume actual timeline

- date:2026-11-30
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; branch:fix/command-rain-refresh
- edit:Wait for requested frame settlement before draining queued refresh, prevent dead controls during preparation, retain requested interval; re-read current collector timeline after advisory fallback await before consuming its signature.
- rationale:A3 review reproduced selection loss and falsely-consumed collector revisions despite green tests. Preserve these misses and add exact sequences.
- predicted_fixed:Scrub/Next while source update queued, selection during manifest preparation and collector arrival during advisory fallback fail before repair, pass afterward. Existing58 focused/1202 full plus additions and type/build/site/CI pass. No camera/source-permission/record changes or false source-success upgrades.
- confidence:0.84
- status:pending

#### retained-feed-freshness A4 intermediate review finding

Initial scrub/Next/preparation/fallback cases now31/31 and TypeScript pass. Re-review found Pause during pending autoplay draw B leaves desiredWindow at A, so queued refresh jumps back despite B's presentation. A4 remains pending; add this exact sequence before final outcome. Original prediction be77bb21 covers preserving pending selection; no result is rewritten or newly claimed.

#### retained-feed-freshness A4 outcome — local and reviewed

- prediction_commit:be77bb219302fac205384e267c0262c52606c896; gbrain take8, holder world.
- observed_fixed:Four review cases RED27/31 then GREEN31/31; additional Pause-during-draw RED31/32 then GREEN32/32. Queued refresh waits for requested selection settlement; desired time is distinct from displayed snapshot. Existing controls/player remain alive during candidate preparation, and candidate swap waits if playback restarted. Current collector timeline is reread after fallback await. Autoplay intent is captured before map drawing so Pause retains the pending committed interval; later explicit choices supersede it. Candidate abort/disposal and current-request guards prevent obsolete repaint. Reviewer confirms exact findings resolved.
- missed:Rendered live browser/actual-phone/time-to-task acceptance and unattended dispatcher credentials remain unverified; no simulation, source owner or hazard-threshold changes.
- regressions:A4 intermediate re-review found paused presentation could restore preceding time; preserved in ded8ed95 and new regression, then repaired. No remaining unit/type/build/site failures observed. Existing Vite runtime stylesheet warning remains unchanged.
- score:Final controller32/32; focused controller/rain/player63/63; full1207/1207 (A3 1202/1202; prior main1193/1193). TypeScript, Command build, import-map and site validation pass; remote PR CI pending.
- verdict:kept on feature branch for draft PR and final CI; no merge/deployment or private operational saves.

### retained-feed-freshness A5 — Windows browser verification of rain handoff

- date:2026-11-30
- agent:Codex Windows; model:GPT-6 family, exact runtime not exposed
- domain:fresno-storm-watch; head:2b58886be71d7fa86b20da22a2c2c3411a0b801c
- edit:Evaluation only: start tested local8777 preview, update public preview inputs if needed, use native Windows browser. No private saves, credentials, sharing or deployment changes.
- rationale:Ryan unlocked Windows and authorized rendered checks; unit/CI cannot establish live layout/image-time agreement.
- predicted_fixed:Five bounded cases: three.js river/rain rendering; timeline step/Play/Pause legend/time agreement; Work/Briefing return retains place/time/camera; source Refresh adopts supported windows without reselection; product/visibility switches prevent obsolete repaint. Record actual browser/viewport and pass/partial/fail/unverified. Phone/FPS/forced publisher-race acceptance remains separate; real blockers logged explicitly.
- confidence:0.72
- status:pending

#### A5 outcome — native Windows browser

- prediction_commit:dddf7106c57252cf9e6d2e5be956ac0bb93b0279; tested_runtime_source:2b58886be71d7fa86b20da22a2c2c3411a0b801c; gbrain take9, holder world.
- observed_fixed:Native Windows Chrome input works. Local three.js scene and focused Pine Flat/Millerton selections render. Rain Next/Play/Pause advances real displayed six-hour intervals and fixed inch legend; Rain Off removes time controls and Refresh while Off does not restore rain. Restoring Rain retains Dec2,10PM–Dec3,4AM PST paused. Watch→Work→Briefing→Watch retains Pine Flat, camera and selected interval. Public evidence Refresh retains that interval and selection. Millerton selection changes place/evidence/map while retaining time.
- missed:Five-case rendered score3 pass/2 partial: scene rendering partial because visible gray/jagged terrain tile edges remain; step/play/pause pass; navigation continuity pass; source refresh partial because no genuinely new forecast-window revision was forced; product/visibility case passes for the exercised Off/Refresh/return sequence, not every forced network race. No FPS/smoothness measurement, actual phone, full-basin fit acceptance, reduced motion/screen reader, private saves/approval or uninterrupted long-session test.
- regressions:Initial local preview inputs were old. Refreshed public pilot/prepared-weather/timeline/reservoir copies locally, without changing source timestamps, thresholds or access. Prepared12 interval candidates normalize to8 accepted intervals under existing validators, plus overview in UI; do not infer missing intervals as zero rain. Pine Flat evidence subsequently shows pool762.32ft with Nov30,1PM observation and explicit verification qualification. Gray terrain artifacts are recorded as a follow-up, not attributed to the rain-controller patch. Work remained county-sign-in gated; no operational records saved.
- score:Before Windows rendered checks unverified; after3/5 pass,2/5 partial,0 observed hard failures. Native screenshot3440×1392, Chrome125%; CSS viewport not separately measured. Existing exact-code automated receipt remains controller32/32, focused63/63, full1207/1207 and CI46519567573 success; no code changed in this evaluation.
- verdict:keep PR171 draft/open and browser receipt; partial prediction. No merge, publication, permission or credential changes. Local preview8777 left running. Generated public reservoir/timeline files remain uncommitted preview inputs.

### retained-feed-freshness A6 — reconcile PR171 with forecast-cloud integration

- date:2026-12-02
- agent:Codex Windows
- domain:fresno-storm-watch; branch:fix/command-rain-refresh; current main:b9546b44
- edit:Merge current main into the PR branch without rewriting prior predictions. Resolve the weather resume conflict by retaining cloud resume and queued rain refresh, each behind its own product guard. Retain all rainfall-race tests and the added forecast-cloud adapter lifecycle test.
- rationale:PR173 added HRRR clouds/wind in the same controller and appended tests beside PR171's rainfall tests. These are complementary product paths. Gbrain whoami/context calls return connection failed; current protocol/problem pages and takes cannot be reached. Use Ryan's authorized local append-only fallback; prior attempt history is retained here. Transfer this attempt/bet with its original prediction commit when access returns.
- predicted_fixed:No unresolved merge markers; controller suite preserves rain refresh/selection and cloud install/suspend/resume/close tests. Full Node suite, TypeScript, Command build, import-map/site gates and PR CI pass on the combined head. Existing local public-data edits and unrelated untracked files remain unstaged. No PR merge to main, deployment, source-threshold or permission change.
- confidence:0.90
- status:pending

#### retained-feed-freshness A6 outcome — conflict resolution and local validation

- prediction_commit:9d4622e0; main integrated:b9546b44. Original prediction and prior A3-A5 history retained without rebase.
- observed_fixed:Resolved both conflicted files. Weather resume retains queued rain refresh and cloud resume behind mutually exclusive product guards; both full test groups remain. No unresolved paths or staged whitespace errors remain.
- missed:Gbrain connection still unavailable, so no brain bet/resolution or Current state/index update claimed. No new rendered browser, actual-phone, private-save or source-scheduler acceptance. Remote PR CI pending at this receipt.
- regressions:None observed in local validation. Existing Vite runtime MapLibre stylesheet warning persists; import-map regeneration changed zero pages. Local generated reservoir/timeline edits and unrelated untracked files remain outside the commit.
- score:Focused weather64/64 (prior63/63); full Node1210/1210 (prior1207/1207); TypeScript, Command build, import-map consistency and site validation pass. Merge conflict paths2 before/0 after.
- verdict:Keep reconciliation on PR171 and push for remote verification. Do not merge PR171 into main or deploy. Transfer this local attempt/outcome with prediction provenance when gbrain is reachable.


## Problem: undeclared-identifier-ships-to-browser

- domain: fresno-storm-watch
- root_cause: Node tests and the Command build don't run the 3D drape paint in a browser, and nothing checks site/lib JavaScript for undeclared names, so a stray identifier reaches GitHub Pages and throws on every repaint.
- symptoms: 2026-12-04 live check in Ryan's Chrome (main 18d1f8a): `ReferenceError: lines is not defined` at site/lib/county-scene-map.js:88 (`if (lines)` before the utility-line loop). Drape stops after FEMA zones and burn scars; county/city outlines, basin and record polygons don't drape on the 3D map. npm test was 1233/1234 green on main apart from a stale import-map hash.
- status: open

### undeclared-identifier-ships-to-browser A1 — drop the undefined guard (PR 182)

- date: 2026-12-04
- agent: Claude Code (cloud thread, Storm Watch project); model identity in chat only
- domain: fresno-storm-watch; branch: claude/project-thread-omu970; fix commit 8c60ad57
- edit: Remove `if (lines)` so the utility loop runs over `context.powerNetwork?.features ?? []` (null when the layer is off). Rebuild the import map (weather-delivery.html hash).
- rationale: The guard names nothing in scope; the loop already no-ops without data.
- predicted_fixed: After deploy, `command/index.html?renderer=three` in Ryan's Chrome shows no console errors on load or with the utility layer on; the Fresno County outline and outage polygons drape; utility lines still draw and pick; npm test 1234/1234.
- confidence: 0.85
- status: pending (evaluate on the Mac after PR 182 merges and Pages deploys)
- note: Gbrain connector sign-in is expired, so no brain take is filed. Transfer this block with its prediction commit when access returns. A follow-up idea (not done): a test that loads site/lib modules through a checker for undeclared names.
