# Pine Flat / Kings River Pilot Readiness

> Execute inline with the existing architecture. Preserve the three.js desktop default and MapLibre phone/startup fallback.

**Goal:** An EOC operator can select Pine Flat, understand rainfall/release/gauge timing and uncertainties, assign verification in an authorized incident, and prepare a handoff.

**Architecture:** Continue the current shared county scene and renderer-neutral data/evidence interfaces. Reuse existing collectors and private exercise records. No renderer replacement, new authentication or permission changes.

**Spec:** User-approved pilot sequence in this conversation; docs/county-3d-plan.md and docs/county-3d-checklist.md.

## Scope and safeguards

- Public source inspection and local browser checks are authorized; private saves use the existing exercise context only, with visible test designation.
- No automatic activation, safe-access conclusions, invented travel times or production readiness claim.
- Source failure, retained values, unknown thresholds and missing coverage remain visible.
- Log predictions in gbrain and commit local sim-log.md before each evaluation. Append outcomes separately, including failures.
- Draft DWR PR167 is reviewed against live sources; do not merge until findings and source/render checks are complete.

## Tasks

- [ ] Establish baseline at main a2d7366a; inspect latest CI failures and current public source timestamps.
- [ ] Run ten operator checks below on three.js, then phone/fallback where relevant.
- [ ] Record failures and distinguish app defects, publisher outages, authentication blockers and unverified staff acceptance.
- [ ] Add narrow regression tests and repairs only after a new prospective SIM attempt.
- [ ] Review PR167: bounds/CRS, complete query results, inspection age, retained data, map/search/Details behavior on both renderers.
- [ ] Run applicable regression/type/build/site checks and review changes before any release.
- [ ] Provide Terri and staff a short uncoached test sheet; staff participation remains their task, never simulated by the agent.

## Ten operator checks (score pass/fail/unverified)

1. Desktop opens the three.js county scene; selected place and geometry agree.
2. Pine Flat selection frames the Kings watershed and related gauges/reservoir.
3. Rain window and legend match the displayed forecast; current observations remain distinct.
4. Release, pool and downstream gauge values have units and source times; missing/stale data is explicit.
5. Operator can inspect release/pool/gauge trends without leaving Command.
6. Nearby closures and authorized facilities preserve nearby versus verified associations.
7. Assign verification has a required incident, owner, due time and unchanged official hazard state.
8. Add to briefing retains evidence/time/camera and returns to the selected place.
9. Playback, resize and Work/Briefing navigation preserve selection and map context.
10. Phone/failure fallback retains usable Attention/Map/Details, legends and actions.

## Human acceptance handoff

Ask Terri, Operations and Planning to complete: identify one concern within60seconds; explain observed versus forecast evidence; assign a follow-up within2minutes; prepare a handoff within3minutes. Record incorrect conclusions and coaching separately from completion time. Use no real activation or public message as test data.
