import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSnowpack,parseSnowpack,snowpackEvidence,snowpackPoints,snowpackSummary} from '../site/lib/command-snowpack.js';

const H=3600000,now=Date.parse('2026-12-22T18:00:00Z');
const basin=(water,change)=>({waterAcreFeet:water,changeAcreFeet:change,meanWaterInches:3,snowCoveredPercent:88});
const entry=(date,change,basins)=>({date,valid:`${date}T06:00:00Z`,change,water:`water-${date.replaceAll('-','')}-0123456789abcdef.png`,basins});
const band=[{label:'x',color:'#123456'}];
const data=()=>({schemaVersion:1,bounds:[-122,35,-117,40],legend:{change:band,water:band},days:[
 entry('2026-12-22','change-20261222-0123456789abcdef.png',{MIL:basin(322789,78829),PNF:null}),
 entry('2026-12-21',null,{MIL:basin(243960,null),PNF:basin(318156,-4740)})]});

test('snapshot is ordered, dated and flagged once an update is missed',()=>{
 const s=parseSnowpack(data(),now);
 assert.deepEqual(s.days.map(d=>d.date),['2026-12-21','2026-12-22']);assert.equal(s.stale,false);
 assert.deepEqual(s.coordinates[0],[-122,40]);
 assert.equal(parseSnowpack(data(),now+40*H).stale,true);
 assert.throws(()=>parseSnowpack(data(),now+10*24*H),/No recent/);
 const unsafe=data();unsafe.days.forEach(d=>d.water='../secret.png');assert.throws(()=>parseSnowpack(unsafe,now),/No recent/);
});

test('reservoir evidence rounds, signs the change and never turns a missing total into zero',()=>{
 const s=parseSnowpack(data(),now),mil=snowpackEvidence(s,'MIL',now),pnf=snowpackEvidence(s,'PNF',now);
 assert.equal(mil.label,'Snow water above Millerton Lake');assert.equal(mil.value,322800);
 assert.match(mil.quality,/NOAA modeled estimate · \+78,800 acre-feet in 24 h · snow on 88%/);
 assert.deepEqual(mil.points.map(p=>p.value),[244000,322800]);
 assert.equal(pnf.value,null);assert.match(pnf.quality,/no complete total/);assert.equal(pnf.points.length,1);
 assert.match(snowpackEvidence(s,'MIL',now+40*H).quality,/^Old estimate/);
 assert.equal(snowpackEvidence(null,'MIL',now),null);assert.equal(snowpackEvidence(s,undefined,now),null);
});

test('map labels follow the chosen view',()=>{
 const [older,latest]=parseSnowpack(data(),now).days,text=(d,v)=>snowpackPoints(d,v).map(f=>f.properties.label.split('\n')[1]);
 assert.deepEqual(text(latest,'change'),['+78,800 ac-ft snow water','Unavailable']);
 assert.equal(snowpackSummary(latest,'change'),'Upper San Joaquin +78,800 ac-ft · Upper Kings Unavailable');
 assert.deepEqual(text(older,'change'),['Unavailable','−4,700 ac-ft snow water']);
 assert.deepEqual(text(older,'water'),['244,000 ac-ft snow water','318,200 ac-ft snow water']);
});

test('an unpublished snapshot is not an error, a failed one is',async()=>{
 assert.equal(await loadSnowpack(undefined,async()=>new Response('',{status:404})),null);
 await assert.rejects(loadSnowpack(undefined,async()=>new Response('',{status:503})),/HTTP 503/);
});
