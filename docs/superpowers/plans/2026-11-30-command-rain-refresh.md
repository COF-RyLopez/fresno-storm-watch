# Command Rain Refresh Implementation Plan

> Execute inline with superpowers:executing-plans. Continue the user-authorized pilot-readiness sequence; preserve the current renderer and data rules.

**Goal:** Newly published rain windows become available without reselection, while staff retain their place, selected valid interval and control of playback.

**Architecture:** The existing collector notifies the weather owner after feed publications. That owner compares normalized valid-window identities and coalesces rain refresh requests. It waits while the map is hidden, a refresh is underway or playback is running. Refreshes continue to use the existing prepared-delivery/publisher validation path. No new collector, persistent cache or rendering engine.

**Tech stack:** Existing TypeScript controller, Node test runner and in-memory forecast player.

**Spec:** docs/pine-flat-pilot-audit.md, Next repairs item3; Command Workspace state/time/refresh requirements in the user-approved redesign.

## Constraints

- Preserve exact issue/valid times, unknown coverage and failed-source qualifications.
- Retain current place, camera, incident and exercise designation.
- Preserve selected start/end when layer IDs roll; keep the overview selected when staff chose it.
- Do not interrupt active playback, resume playback automatically or fetch for a hidden map.
- Ignore obsolete async results after product/scope changes and do not accumulate timers.
- Cloudflare dispatcher401/R2 secrets remain owner setup; this repair does not certify unattended15-minute collection.

## Task1: Reproduce and implement the rain handoff

Files: command/src/weather-controller.ts, command/src/main.ts, tests/command-weather-controller.test.mjs.

- [ ] Commit SIM A3 prediction before evaluations.
- [ ] Add late-timeline and selected-window tests using the real player and normalized timeline rules; observe failures.
- [ ] Add source notification to the controller and collector composition root. Deduplicate unchanged windows, coalesce requests and defer while playing/hidden.
- [ ] Verify selected valid time, source date/legend agreement, no focus calls, product/scope cancellation, repeated refresh and visibility restoration.
- [ ] Keep the existing fifteen-minute refresh as a fallback, governed by the same queue.

## Task2: Validate and hand off

- [ ] Run focused tests, full Node suite, TypeScript, Command build, generated import maps and site checks.
- [ ] Independent read-only review, including source revision rollover, player pause during refresh and old request completion.
- [ ] Append outcomes in a separate commit, resolve the bet and update gbrain/index/current state.
- [ ] Push a draft PR; retain unverified real-device and live schedule checks explicitly. No merge/deployment unless authorized.

## Browser acceptance

At Pine Flat and Millerton, open Rain before the source timeline finishes; new supported slots should arrive without toggling Rain. Keep a six-hour interval selected while a same-time newer issue/layer is published. Test playing→new source→Pause, Work→Watch and phone Attention→Map. Camera/place must remain stable. Timestamp and legend must match the image; missing or revised frames must remain qualified. Never substitute synthetic browser fixtures for live operational acceptance.
