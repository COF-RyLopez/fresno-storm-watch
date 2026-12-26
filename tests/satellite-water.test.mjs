import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadSatelliteWater,loadSatelliteReplay,parseSatelliteWater,satelliteWaterCaption,satelliteWaterNotes} from '../site/lib/satellite-water.js';

const DAY=24*3600000,root=new URL('../site/data/satellite-water-2023/',import.meta.url);
const square={type:'Polygon',coordinates:[[[-119.8,36],[-119.7,36],[-119.7,36.1],[-119.8,36]]]};
const data=()=>({schemaVersion:1,passes:['2026-12-24T01:57:53Z','2026-12-24T13:58:22Z'],minAcres:10,notJudgedPercent:31,passAcres:[4562,18057],
 acres:{new:{Fresno:112,Kings:812,Tulare:65},before:{Fresno:327,Kings:1111,Tulare:511}},
 features:[{type:'Feature',geometry:square,properties:{kind:'new'}}]});
const now=Date.parse('2026-12-26T06:00:00Z');

test('latest pass is stamped, says when the next is due and warns when the two passes disagree',()=>{
 const w=parseSatelliteWater(data()),notes=satelliteWaterNotes(w,null,now).join('\n');
 assert.equal(satelliteWaterCaption(w),'Satellite water · Dec 24, 5:58 AM');
 assert.match(notes,/^1,000 acres newly seen: Fresno 100, Kings 800, Tulare 70\. Radar passes Dec 23, 5:57 PM and Dec 24, 5:58 AM/);
 assert.match(notes,/Next valley passes expected Dec 29, 5:57 PM and Dec 30, 5:58 AM/);
 assert.match(notes,/disagree widely/);assert.match(notes,/cannot judge 31%/);assert.match(notes,/not proof of dry ground/);
 const calm=data();calm.passAcres=[16000,18057];
 assert.doesNotMatch(satelliteWaterNotes(parseSatelliteWater(calm),null,now).join('\n'),/disagree/);
 const old=satelliteWaterNotes(w,null,now+8*DAY).join('\n');
 assert.match(old,/Old picture/);assert.doesNotMatch(old,/Next valley passes/);
});

test('malformed files are refused and an unpublished layer is not an error',async()=>{
 for(const change of [d=>d.schemaVersion=2,d=>d.passes.pop(),d=>d.passes.reverse(),d=>delete d.acres.new.Kings,d=>d.passAcres=[1],d=>d.features[0].properties.kind='x',d=>d.features[0].geometry={type:'Point'}]){
  const d=data();change(d);assert.throws(()=>parseSatelliteWater(d),/Invalid satellite/);
 }
 assert.equal(await loadSatelliteWater({fetchImpl:async()=>new Response('',{status:404})}),null);
 await assert.rejects(loadSatelliteWater({fetchImpl:async()=>new Response('',{status:500})}),/HTTP 500/);
});

test('every committed 2023 date loads and shows the lake filling and draining',async()=>{
 const index=await readFile(new URL('index.json',root)),days=await loadSatelliteReplay({fetchImpl:async()=>new Response(index)});
 assert.ok(days.length>=10);
 const kings=days.map(d=>d.acres.new.Kings),peak=kings.indexOf(Math.max(...kings));
 assert.equal(days[peak].date,'2023-06-18');assert.ok(kings[0]<5000&&kings.at(-1)<kings[peak]/2);
 for(const day of days){
  const w=parseSatelliteWater(JSON.parse(await readFile(new URL(day.file,root),'utf8')));
  assert.equal(new Date(w.passes[1]).toISOString().slice(0,10),day.date);assert.deepEqual(w.acres,day.acres);
  assert.match(satelliteWaterNotes(w,day).join('\n'),/The state mapped about/);
 }
 await assert.rejects(loadSatelliteReplay({fetchImpl:async()=>new Response(JSON.stringify({schemaVersion:1,days:[{file:'../x.json'}]}))}),/Invalid 2023/);
});
