import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSoil,parseSoil,soilAnswer,soilFlagPoints,soilFlagSummary,soilPoints,soilTrends,weekChange} from '../site/lib/soil-saturation.js';

const H=3600000,D=24*H,now=Date.parse('2026-12-26T18:00:00Z'),valid=now-2*H,iso=t=>new Date(t).toISOString();
const file=(kind='wetness')=>`${kind}-2026122616-0123456789abcdef.png`;
const flag=(changes={})=>({file:file('flag'),start:iso(now-H),end:iso(now+70*H),issued:iso(now-3*H),first:iso(now+17*H),countyPercent:12.4,heavyPercent:0,mostRain:1.6,...changes});
const data=(changes={})=>({schemaVersion:1,bounds:[-121,35.8,-118.3,37.6],valid:iso(valid),forecastRun:iso(now-12*H),
 legend:{wetness:[{label:'x',color:'#123456'}],flag:[{label:'x',color:'#123456'}]},flag:flag(),
 days:[{valid:iso(valid+D),forecast:true,file:file(),wetPercent:9},{valid:iso(valid),forecast:false,file:file(),wetPercent:8}],
 places:[{name:'Reedley',coordinates:[-119.45,36.6],rank:3,flag:1,rain:1.23,series:[
  {time:iso(valid-7*D),full:61,forecast:false},{time:iso(valid),full:63,forecast:false},{time:iso(valid+D),full:70,forecast:true}]}],...changes});

test('estimate is ordered, dated and flagged when updates stop',()=>{
 const s=parseSoil(data(),now);
 assert.deepEqual(s.days.map(d=>d.forecast),[false,true]);assert.equal(s.stale,false);assert.deepEqual(s.coordinates[0],[-121,37.6]);
 assert.equal(parseSoil(data(),now+11*H).stale,true);
 assert.throws(()=>parseSoil(data(),now+4*D),/No recent/);
 assert.throws(()=>parseSoil(data({days:[{valid:iso(valid),forecast:false,file:'../x.png',wetPercent:8}]}),now),/Invalid/);
 assert.throws(()=>parseSoil(data({days:data().days.slice(0,1)}),now),/Invalid/,'a forecast alone is not the current estimate');
});

test('an old or finished rain forecast is dropped, never read as "no rain on wet ground"',()=>{
 assert.equal(parseSoil(data({flag:flag({issued:iso(now-25*H)})}),now).flag,null);
 assert.equal(parseSoil(data({flag:flag({end:iso(now-H),start:iso(now-9*H)})}),now).flag,null);
 assert.equal(parseSoil(data({flag:null}),now).flag,null);
 assert.throws(()=>parseSoil(data({flag:flag({file:'x'})}),now),/Invalid/);
});

test('town text gives the level, its own winter comparison, the week and the days ahead',()=>{
 const s=parseSoil(data(),now),place=s.places[0],[today,tomorrow]=s.days;
 assert.equal(weekChange(place,valid),2);assert.equal(weekChange(place,valid+D),null);
 assert.equal(soilPoints(s,today)[0].properties.label,'Reedley\n63% full');
 assert.equal(soilPoints(s,tomorrow)[0].properties.label,'Reedley\n70% full');
 assert.equal(soilFlagPoints(s)[0].properties.label,'Reedley\n1.2 in rain');
 assert.equal(soilTrends(s,now)[0],'Reedley: 63% full, wetter than 3 of 4 past winter days, up 2 points in a week, forecast to reach 70% by Sun 8 AM.');
});

test('the card leads with rain on wet ground and never calls the ground safe',()=>{
 const s=parseSoil(data(),now);
 assert.deepEqual([soilAnswer(s,now).state,soilAnswer(s,now).headline,soilAnswer(s,now).detail],['expected','Rain on wet soil','12% of county, Sun']);
 const quiet=parseSoil(data({flag:flag({countyPercent:0,first:null})}),now);
 assert.deepEqual([soilAnswer(quiet,now).headline,soilAnswer(quiet,now).detail],['Not very wet','Very wet: 8% of county']);
 assert.equal(soilFlagSummary(quiet.flag,now),'No heavy rain on wet ground by Tue 8 AM');
 const soaking=data();soaking.days[0].wetPercent=66;
 assert.deepEqual([soilAnswer(parseSoil(soaking,now),now).headline,soilAnswer(parseSoil(soaking,now),now).detail],['Very wet Sun','66% of county']);
 assert.equal(soilAnswer(parseSoil(data(),now+11*H),now).state,'gap');assert.equal(soilAnswer(null).state,'gap');
});

test('an unpublished estimate is not an error, a failed one is',async()=>{
 assert.equal(await loadSoil(undefined,async()=>new Response('',{status:404})),null);
 await assert.rejects(loadSoil(undefined,async()=>new Response('',{status:503})),/HTTP 503/);
});
