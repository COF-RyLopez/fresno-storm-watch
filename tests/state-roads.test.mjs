import test from 'node:test';
import assert from 'node:assert/strict';
import {chainControls,collectStateRoads,plainPlace,stormClosures} from '../scripts/collect-state-roads.mjs';
import {CHAINS} from '../scripts/collect-unheard.mjs';
import {fresnoCounty} from '../scripts/lib/snapshot-io.mjs';
import {stateRoadConcerns,stateRoadsOld,validateStateRoads} from '../site/lib/state-roads-model.js';
import {STATE_PICTURES} from '../site/lib/report-icon.js';

const county=await fresnoCounty(),now=Date.parse('2027-01-01T02:30:00Z'),yes=()=>true,DOCK=[-119.3013,37.1493];
const foot=(time='6:24pm')=>`Last updated: <strong>12/31/2026</strong> ${time}`;
const shut=(title,why,{id='C168EA',p=DOCK,end='Expected to end at 5:59pm Dec 31, 2026',time}={})=>`<Placemark><description><![CDATA[<h2 class="iw-title">${title}</h2><p class="iw-text">From  2300 ft South of Dock Turnout to Launching Ramp</p><p class="iw-text"> Due to ${why}</p><p class="iw-text">${end}</p>Closure ID: ${id}, Log Number: 2 ${foot(time)}]]></description><Point><coordinates>${p},0</coordinates></Point></Placemark>`;
const path=(id,...points)=>`<Placemark><name>${id} Log 2 path</name><LineString><coordinates>${points.map(p=>p+',0').join('\n')}</coordinates></LineString></Placemark>`;
const chain=(level,where,p,since='12/27/2026 14:28',road='Highway 168')=>`<Placemark><description><![CDATA[<h2 class="iw-title">${road}</h2>Chain Control level ${level} <strong>Location: </strong> ${where}<br><strong>Effective from: </strong>${since} ${foot()}]]></description><Point><coordinates>${p},0</coordinates></Point></Placemark>`;
const closures=(...x)=>`<kml xmlns="x">${x.join('')}</kml>`,chains=(...x)=>`<kml><Document><name>Caltrans Chain Controls</name>${x.join('')}</Document></kml>`;
const ONE_WAY=shut('Route 168 One-way Traffic Operation','Emergency Closure- Storm Event');
const collect=(a,b,extra={})=>collectStateRoads({county,now,fetchImpl:async url=>{const body=String(url)===CHAINS?b:a;return body===null?new Response('no',{status:503}):new Response(body);},...extra});

test('only storm and emergency trouble on a state highway is kept',()=>{
  const kinds=(...x)=>stormClosures(closures(...x),yes).map(c=>c.kind);
  assert.deepEqual(kinds(ONE_WAY),['one-way']);
  assert.deepEqual(kinds(shut('Eastbound / Westbound 180 Full Closure','Slide Removal')),['closed']);
  assert.deepEqual(kinds(shut('Northbound 168 Lane Closure','Flooding')),['lane']);
  assert.deepEqual(kinds(shut('Eastbound / Westbound 180 Full Closure','Storm Damage Repairs')),['closed']);
  for(const [title,why] of [['Eastbound / Westbound 168 Full Closure','Winter Closure'],['180 Surface Street Full Closure','Storm Event'],['Northbound 99 Off Ramp Full Closure','Flooding'],['Northbound 41 Lane Closure','Bridge Work'],['Northbound 198 Lane Closure','Storm Damage Repairs']])
    assert.deepEqual(kinds(shut(title,why)),[],title+why);
  assert.equal(stormClosures(closures(shut('Northbound 168 Lane Closure','Flooding',{id:'A1'}),shut('Southbound 168 Lane Closure','Flooding',{id:'A2'})),yes).length,1);
});

test('a closure past its end time stays and says so, and a drawn course becomes a line',async()=>{
  const s=await collect(closures(ONE_WAY,path('C168EA',DOCK,[-119.2995,37.152],[-119.2978,37.1543])),chains()),[c]=stateRoadConcerns(s,now);
  assert.equal(c.name,'Highway 168 down to one-way traffic');
  assert.equal(c.change,'Emergency closure, storm event. Was due to end Thu, Dec 31, 5:59 PM, still listed.');
  assert.deepEqual(c.features.map(f=>f.geometry.type),['Point','LineString']);
  const [point]=stateRoadConcerns(await collect(closures(ONE_WAY),chains()),now)[0].features;
  assert.deepEqual(point.geometry.coordinates,DOCK);
  const open=stateRoadConcerns(await collect(closures(shut('Eastbound / Westbound 168 Full Closure','Slide Removal',{end:'No estimated time for reopening of closure.'})),chains()),now)[0];
  assert.match(open.change,/No end time given/);assert.equal(open.stateRoad.picture,'closed');
});

test('chain controls are one entry for each highway, strictest level, from the Valley side',async()=>{
  const kml=chains(chain('R-2','21.4 MI E/O SHAVER LAKE',[-119.161,37.255]),chain('R-1','8.4 MI E/O SHAVER LAKE',[-119.242,37.159],'12/29/2026 00:06'),chain('R-2','HUME LAKE RD',[-118.934,36.802],undefined,'Highway 180'),chain('R-1','Toms Place',[-118.683,37.564],undefined,'Northbound US 395'));
  const s=await collect(closures(ONE_WAY),kml),[,c,other]=stateRoadConcerns(s,now);
  assert.equal(s.chains.length,2);assert.equal(other.name,'Highway 180 chains required');
  assert.equal(c.change,'R-2, from 8.4 mi east of Shaver Lake to 21.4 mi east of Shaver Lake.');
  assert.equal(c.features.length,2);assert.equal(new Date(c.time).toISOString(),'2026-12-27T22:28:00.000Z');
  assert.match(c.stateRoad.rows[0].note,/four-wheel drive.*Lower in some places/);
  for(const x of stateRoadConcerns(s,now))assert(STATE_PICTURES.includes(x.stateRoad.picture));
  assert.deepEqual(chainControls(chains(chain('TTA','X',DOCK)),yes),[]);
});

test('Caltrans shorthand reads as words',()=>{
  assert.equal(plainPlace('1.6 MI W/O JCT 180/245'),'1.6 mi west of Highways 180 and 245');
  assert.equal(plainPlace('NORTH PARK BOUNDARY'),'North Park Boundary');
  assert.equal(plainPlace('From  2300 ft South of Dock Turnout to Launching Ramp'),'From 2300 ft South of Dock Turnout to Launching Ramp');
  assert.equal(plainPlace(' _ _ '),null);
});

test('a list that fails keeps its entries until they are too old, then is named as not checked',async()=>{
  const good=await collect(closures(ONE_WAY),chains(chain('R-2','HUME LAKE RD',[-118.934,36.802]))),later=now+20*60000;
  const s=await collect(null,chains(),{previous:good,now:later});
  assert.match(s.checks.closures.error,/503/);assert.equal(stateRoadConcerns(s,later).length,1);assert.deepEqual(stateRoadsOld(s,later),[]);
  const old=now+50*60000;
  assert.deepEqual(stateRoadConcerns(s,old),[]);assert.deepEqual(stateRoadsOld(s,old),['Caltrans closures']);
  const stale=await collect(closures(shut('Route 168 One-way Traffic Operation','Flooding',{time:'4:24pm'})),chains());
  assert.match(stale.checks.closures.error,/old/);assert.deepEqual(stateRoadsOld(stale,now),['Caltrans closures']);
  assert.match((await collect(closures(),chains())).checks.closures.error,/no closures/);
  assert.deepEqual(stateRoadsOld(null,now),[]);
  assert.throws(()=>validateStateRoads({...good,closures:[{...good.closures[0],note:'x'}]},now),/State closure/);
});
