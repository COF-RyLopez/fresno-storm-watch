import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {validateReplay,grids,rainAt,countyRain,stateAt,readingAt,findings,moments,baseMap,span,cfs,when,ms} from '../services/staff-command/replay/model.js';
import {project} from '../site/lib/public-map.js';

const file=name=>fs.readFileSync(new URL('../services/staff-command/replay/'+name,import.meta.url)),print=fs.readFileSync(new URL('../site/data/print-map.json',import.meta.url));
const d=validateReplay(JSON.parse(file('replay.json')));
const rain=grids(zlib.gunzipSync(file('rain.bin.gz')),d,'rain'),forecast=grids(zlib.gunzipSync(file('forecast.bin.gz')),d,'forecast');
const begin=ms(d.start),HOUR=3600000,hours=[...Array(d.hours+1).keys()].map(i=>begin+i*HOUR);

test('no hour shows anything published later',()=>{
  for(const t of hours){
    const s=stateAt(d,t);
    for(const w of s.shapes)assert.ok(ms(w.issued)<=t&&w.to>t);
    for(const a of s.alerts)assert.ok(ms(a.issued)<=t);
    for(const r of s.reports)assert.ok(ms(r.known)<=t);
    for(const c of s.closures)assert.ok(ms(c.entered)<=t);
    if(s.riverForecast)assert.ok(ms(s.riverForecast.known)<=t);
    for(const layer of ['hour','day','forecast']){const r=rainAt(d,rain,forecast,t,layer);if(!r){assert.ok(layer==='day'&&t===begin);continue;}assert.ok(r.known<=t);if(layer!=='forecast')assert.ok(r.to<=t);}
    for(const r of s.unheard)assert.ok(ms(r.at)<=t&&ms(r.known)>t&&!s.reports.includes(r));
    for(const river of d.rivers){const r=readingAt(d,river,t);if(r)assert.ok(r.at<=t&&t-r.at<=3*HOUR);}
  }
});

test('before dawn on March 10 the flooding had begun and nothing had been published',()=>{
  const s=stateAt(d,ms('2023-03-10T14:00Z'));
  assert.equal(s.reports.length,0);assert.equal(s.unheard.length,6);
  assert.ok(!s.shapes.some(w=>w.name==='Flash Flood Warning'));
  assert.ok(stateAt(d,ms('2023-03-10T16:00Z')).shapes.some(w=>w.name==='Flash Flood Warning'));
});

test('a closure with an end date counts through that day',()=>{
  const fairfax=d.closures.find(c=>c.road==='Fairfax'&&c.entered==='2023-03-11T16:20Z'),on=t=>stateAt(d,ms(t)).closures.includes(fairfax);
  assert.equal(fairfax.end,'2023-03-11T07:00Z');
  assert.deepEqual([on('2023-03-11T16:00Z'),on('2023-03-11T17:00Z'),on('2023-03-12T08:00Z')],[false,true,false]);
});

test('the findings are the ones on record',()=>{
  const f=findings(d);
  assert.equal(f.mill.forecast.peak,17600);assert.equal(when(f.mill.forecast.known),'Tue, Mar 7, 13:54');
  assert.equal(f.mill.first.flow,19900);assert.equal(when(f.mill.first.at),'Fri, Mar 10, 08:00');
  assert.equal(span(f.mill.first.at-f.mill.forecast.known),'2½ days');
  assert.equal(f.mill.overshoot.peak,13409);assert.equal(f.mill.second.flow,4160);
  assert.equal(when(f.watch.at),'Tue, Mar 7, 12:26');assert.equal(when(f.warning.at),'Fri, Mar 10, 06:38');
  assert.deepEqual([f.reports.count,f.reports.beforeWarning,f.reports.warned,f.reports.delay/60000],[35,9,7,113]);
  assert.deepEqual([f.closures.count,f.closures.before,when(f.closures.first)],[14,12,'Fri, Mar 10, 07:13']);
  for(const m of moments(d))assert.ok(m.t>=m.at&&m.t-m.at<HOUR&&m.t<=begin+d.hours*HOUR);
});

test('rain: 24 hours is the sum of its hours and no-data stays no data',()=>{
  const t=ms('2023-03-10T16:00Z'),r=rainAt(d,rain,forecast,t,'day');assert.equal(r.to-r.from,24*HOUR);
  const i=d.rain.hours.findIndex(h=>ms(h.end)===r.to),c=d.grid.county.indexOf('1');let sum=0;for(let k=0;k<24;k++)sum+=rain(i-k)[c];
  assert.ok(Math.abs(sum-r.values[c])<1e-4);assert.ok(countyRain(d,r.values).mean>1);
  const g={grid:{nx:2,ny:1,county:'11'},rain:{top:2.54,hours:[{}]}},one=grids(Uint8Array.of(100,255),g,'rain')(0);
  assert.ok(Math.abs(one[0]-1)<1e-6);assert.ok(Number.isNaN(one[1]));assert.equal(countyRain(g,one).top,one[0]);
  assert.throws(()=>grids(Uint8Array.of(1),g,'rain'),/wrong size/);
});

test('a record known before it happened is refused',()=>{
  const bad=structuredClone(d);bad.reports[0].known='2023-03-01T00:00Z';assert.throws(()=>validateReplay(bad),/before it happened/);
});

test('the base map turns back into Fresno County',()=>{
  const base=baseMap(JSON.parse(print),project),all=base.county.geometry.coordinates.flat();
  assert.ok(Math.abs(Math.min(...all.map(p=>p[0]))+120.92)<.02);assert.ok(Math.abs(Math.max(...all.map(p=>p[1]))-37.58)<.02);
});

test('wording',()=>{assert.equal(span(113*60000),'113 minutes');assert.equal(span(5*HOUR),'5 hours');assert.equal(cfs(13409),'13,400');});

test('the page asks nothing of any other site and keeps the past labeled',()=>{
  const html=String(file('page.html')),js=String(file('page.js'));
  assert.match(html,/Past storm\. Not current conditions\./);assert.match(html,/noindex/);assert.doesNotMatch(html+js.replace('http://www.w3.org/2000/svg',''),/https?:\/\//);
});

test('the replay opens only after sign-in and is not on the public site',async()=>{
  const {handle}=await import('../services/staff-command/worker.mjs'),replay={'/staff/replay.html':['page','text/html; charset=utf-8']};
  const ask=(ctx,path='/staff/replay.html')=>handle(new Request('https://staff.example'+path),ctx,()=>assert.fail('must not reach the public site'),{},replay);
  const inside={access:{getIdentity:async()=>({email:'staff@example.com'})}};
  assert.equal((await ask({})).status,403);
  const answer=await ask(inside);assert.equal(await answer.text(),'page');assert.equal(answer.headers.get('cache-control'),'private, no-store');
  assert.equal((await ask(inside,'/staff/replay-nope.bin')).status,404);
  assert.deepEqual(fs.readdirSync(new URL('../site/',import.meta.url),{recursive:true}).filter(n=>/replay-2023|storm-2023|storm-replay/.test(n)),[]);
  const main=fs.readFileSync(new URL('../services/staff-command/main.mjs',import.meta.url),'utf8'),all=String(file('page.html'))+file('page.js');
  for(const path of all.match(/\/staff\/[\w.-]+/g))assert.ok(main.includes(`'${path}'`),path);
});
