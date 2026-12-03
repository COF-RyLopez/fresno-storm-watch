import test from 'node:test';
import assert from 'node:assert/strict';
import {riverConcerns,forecastReview} from '../site/lib/command-data.js';
import {planningExercise} from '../site/lib/planning-exercise.js';
import {planningPoints} from '../site/lib/planning-model.js';
import {siteJson} from '../scripts/lib/snapshot-io.mjs';

const [areas,gauges,reservoirSettings,associations,windSettings,comparisons]=await Promise.all(['river-areas.json','river-watchlist.json','reservoir-watchlist.json','area-concerns.json','wind-watchlist.json','comparison-latest.json'].map(siteJson));
const points=planningPoints(areas,gauges.stations,reservoirSettings.stations);
const bundle=(now,comparison)=>{const f=planningExercise(gauges.stations,points,reservoirSettings,'combined',now);
  return {schemaVersion:1,generatedAt:new Date(now).toISOString(),dataId:'b'.repeat(64),input:{areas,gauges,reservoirSettings,associations,windSettings,points,
    entries:[...f.entries].map(([id,e])=>({id,...e})),rain:f.rain,reservoirs:f.reservoirs.snapshot,power:{feeds:[]},utilityFeatures:[],comparisons:comparison,wind:null}};};

test('each river record carries its forecast comparison, and one reference record ranks the areas', () => {
  const now=Date.parse(comparisons.generatedAt)+60_000;
  const rows=riverConcerns(bundle(now,comparisons),now).rows;
  const rivers=rows.filter(r=>r.kind==='river');
  assert.equal(rivers.length,areas.areas.length);
  assert(rivers.every(r=>r.forecastReview&&r.forecastReview.items.length===3));
  const overview=rows.find(r=>r.id==='forecast-differences');
  assert.equal(overview.review,false);assert.equal(overview.group,3);
  // Ranked by measured spread; unknown spreads sort last, never as zero.
  const expected=[...rivers].sort((a,b)=>{const x=a.forecastReview.spread,y=b.forecastReview.spread;return x===null&&y!==null?1:y===null&&x!==null?-1:x!==null&&y!==null&&x!==y?y-x:a.name.localeCompare(b.name);});
  expected.forEach((r,i)=>assert(overview.details[i].startsWith(r.name+' · '),`${i}: ${overview.details[i]}`));
  assert(rivers.some(r=>r.forecastReview.spread!==null),'fresh snapshot gives at least one measured spread');
  const measured=rivers.find(r=>r.forecastReview.spread!==null);
  if(measured)assert.match(measured.forecastReview.items[0].sources,/NWS \d/);
});

test('an overdue or missing comparison stays unknown, not zero', () => {
  const now=Date.parse(comparisons.generatedAt)+3*3600_000;
  const rivers=riverConcerns(bundle(now,comparisons),now).rows.filter(r=>r.kind==='river');
  assert(rivers.every(r=>r.forecastReview.spread===null&&!r.forecastReview.complete&&r.forecastReview.items[0].value==='Unknown'));
  const empty=riverConcerns(bundle(now,null),now).rows.find(r=>r.id==='forecast-differences');
  assert.match(empty.change,/incomplete/);
  assert.equal(forecastReview(null),null);
});

test('a care facility matches only active utility areas whose published polygon contains it', async () => {
  const {careUtilityAreas}=await import('../site/lib/command-data.js');
  const rings=[[[-119.8,36.7],[-119.79,36.7],[-119.79,36.71],[-119.8,36.71],[-119.8,36.7]]];
  const power=(id,status,geometries)=>({id,kind:'power',name:id,change:status,powerRow:{status,geometries}});
  const rows=[power('a','active',[{rings}]),power('b','restored',[{rings}]),power('c','active',[{x:-119.795,y:36.705}]),{id:'river:x',kind:'river'}];
  assert.deepEqual(careUtilityAreas({x:-119.795,y:36.705},rows).map(r=>r.id),['a']);
  assert.deepEqual(careUtilityAreas({x:-119.7,y:36.705},rows),[]);
  assert.deepEqual(careUtilityAreas(null,rows),[]);
});
