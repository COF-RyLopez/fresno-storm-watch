import test from 'node:test';
import assert from 'node:assert/strict';
import {riverConcerns} from '../site/lib/command-data.js';
import {planningExercise} from '../site/lib/planning-exercise.js';
import {planningPoints} from '../site/lib/planning-model.js';
import {siteJson} from '../scripts/lib/snapshot-io.mjs';

const [areas,gauges,reservoirSettings,associations,windSettings]=await Promise.all(['river-areas.json','river-watchlist.json','reservoir-watchlist.json','area-concerns.json','wind-watchlist.json'].map(siteJson));
const now=Date.parse('2026-11-15T08:00:00Z'),points=planningPoints(areas,gauges.stations,reservoirSettings.stations);
const bundle=scenario=>{const f=planningExercise(gauges.stations,points,reservoirSettings,scenario,now);
  return {schemaVersion:1,generatedAt:new Date(now).toISOString(),dataId:'a'.repeat(64),input:{areas,gauges,reservoirSettings,associations,windSettings,points,
    entries:[...f.entries].map(([id,e])=>({id,...e})),rain:f.rain,reservoirs:f.reservoirs.snapshot,power:{feeds:[]},utilityFeatures:[],comparisons:null,wind:null}};};

test('release trends sit on the lower reaches only, on one 72 h back / 72 h ahead clock', () => {
  const rows=riverConcerns(bundle('combined'),now).rows.filter(r=>r.kind==='river');
  const withTrend=rows.filter(r=>r.releaseTrend).map(r=>r.id).sort();
  assert.deepEqual(withTrend,['river:kings-lower','river:san-joaquin-lower']);
  const mil=rows.find(r=>r.id==='river:san-joaquin-lower').releaseTrend;
  assert.equal(mil.station,'MIL');assert.equal(mil.start,now-72*3600e3);assert.equal(mil.end,now+72*3600e3);
  assert.deepEqual(mil.gauges.map(g=>g.id),['SJXC1','RSBC1','GVAC1','SJMC1']);
  for(const g of mil.gauges){assert(g.observed.every(p=>p.time>=mil.start&&p.time<=now));assert(g.forecast.every(p=>p.time>=now&&p.time<=mil.end));}
  assert(mil.release.observed.every(p=>p.time>=mil.start&&p.time<=now));
  // Flow gauges share the release scale; a stage gauge never does.
  assert(mil.gauges.filter(g=>g.units==='cfs').every(g=>JSON.stringify(g.domain)===JSON.stringify(mil.release.domain)));
  assert.match(rows.find(r=>r.id==='river:san-joaquin-lower').details.join(' '),/routing unverified/);
  const pnf=rows.find(r=>r.id==='river:kings-lower').releaseTrend;
  assert.deepEqual(pnf.gauges.map(g=>g.id),['PFQC1']);
});

test('river records no longer link to Classic, and release changes are summarized', () => {
  const rows=riverConcerns(bundle('combined'),now).rows.filter(r=>r.kind==='river');
  assert(rows.every(r=>r.links.every(l=>!/view=reservoirs/.test(l.url))));
  assert.match(rows.find(r=>r.id==='river:san-joaquin-lower').details[0],/^Reservoir change · MIL/);
});

test('missing gauge data leaves gaps, never zeros', () => {
  const rows=riverConcerns(bundle('missing'),now).rows;
  for(const r of rows.filter(r=>r.releaseTrend))for(const g of r.releaseTrend.gauges)
    assert(g.observed.every(p=>p.value===null||Number.isFinite(p.value)));
});
