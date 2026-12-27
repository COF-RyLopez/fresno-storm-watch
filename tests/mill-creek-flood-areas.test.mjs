import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MILL_CREEK_VIEW, millCreekForecastNote, millCreekNotes, millCreekPicture, parseMillCreekFloodAreas } from '../site/lib/mill-creek-flood-areas.js';

const raw = JSON.parse(await readFile(new URL('../site/data/mill-creek-flood-areas.json', import.meta.url), 'utf8'));
const areas = parseMillCreekFloodAreas(raw);
const HOUR = 3600000, now = Date.parse('2026-12-29T18:00:00Z');
const gauge = (kcfs, changes = {}) => ({ forecast: { issued: now - 2 * HOUR, secondaryName: 'Flow', secondaryUnits: 'kcfs',
  points: [{ time: now - HOUR, value: 9, secondary: 30 }, { time: now + HOUR, value: 2, secondary: 0.1 }, { time: now + 20 * HOUR, value: 8, secondary: kcfs }], ...changes } });

test('the published file holds areas for the five modeled flows, inside the modeled stretch, and no depths', () => {
  assert.deepEqual(areas.sizes.map(s => s.cfs), [4000, 7000, 12300, 18500, 21400]);
  assert.ok(areas.sizes.every((s, i) => !i || (s.acres > areas.sizes[i - 1].acres && s.buildings >= areas.sizes[i - 1].buildings)));
  assert.doesNotMatch(JSON.stringify(raw), /depth/i);
  assert.ok(raw.features.every(f => Object.keys(f.properties).join() === 'cfs'));
  const [west, south, east, north] = MILL_CREEK_VIEW;
  for (const [lon, lat] of raw.features.flatMap(f => f.geometry.coordinates.flat())) assert.ok(lon >= west && lon <= east && lat >= south && lat <= north);
});

test('one flow is drawn from its own ground and all the smaller flows, in one color', () => {
  const all = millCreekPicture(areas), one = millCreekPicture(areas, 12300);
  assert.equal(all.features.length, raw.features.length);
  assert.equal(new Set(all.features.map(f => f.properties.color)).size, 5);
  assert.equal(all.bands.length, 5);
  assert.equal(one.features.length, raw.features.filter(f => f.properties.cfs <= 12300).length);
  assert.equal(new Set(one.features.map(f => f.properties.color)).size, 1);
  for (const picture of [all, one]) assert.match(picture.caption, /trial estimate, not a forecast/);
});

test('the river forecast is placed between modeled flows, never matched to one', () => {
  assert.match(millCreekForecastNote(areas, gauge(0.993), now), /near 990 cfs .* below the smallest size here \(4,000 cfs\)/);
  assert.match(millCreekForecastNote(areas, gauge(8.1), now), /near 8,100 cfs .* between the 7,000 cfs and 12,300 cfs sizes/);
  assert.match(millCreekForecastNote(areas, gauge(25), now), /at or above the largest size here \(21,400 cfs\)/);
});

test('a missing, old or stage-only forecast is said to be missing', () => {
  const none = /^No current river forecast/;
  assert.match(millCreekForecastNote(areas, undefined, now), none);
  assert.match(millCreekForecastNote(areas, gauge(8, { issued: null }), now), none);
  assert.match(millCreekForecastNote(areas, gauge(8, { issued: now - 40 * HOUR }), now), none);
  assert.match(millCreekForecastNote(areas, gauge(8, { secondaryUnits: '' }), now), none);
  assert.match(millCreekForecastNote(areas, gauge(8, { points: [{ time: now + HOUR, value: 3, secondary: null }] }), now), none);
});

test('the notes lead with the trial label and carry the limits', () => {
  for (const cfs of [null, ...areas.sizes.map(s => s.cfs)]) {
    const notes = millCreekNotes(areas, cfs, null, now);
    assert.match(notes[0], /^Trial estimate/);
    assert.match(notes.join(' '), /Depths are left out.*uncertain.*second channel.*can still flood/);
  }
  assert.match(millCreekNotes(areas, 4000, null, now)[1], /about 196 acres, with about 1 building mostly inside/);
});

test('a broken file is refused', () => {
  assert.throws(() => parseMillCreekFloodAreas({ ...raw, sizes: [...raw.sizes].reverse() }));
  assert.throws(() => parseMillCreekFloodAreas({ ...raw, features: [{ ...raw.features[0], properties: { cfs: 5000 } }] }));
});
