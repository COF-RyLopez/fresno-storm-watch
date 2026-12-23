import test from 'node:test';
import assert from 'node:assert/strict';
import {groupAlerts,alertWhen,alertWhere,FRESNO_ZONES} from '../site/lib/alert-list.js';
import {gustAnswer,gustHorizon} from '../site/lib/weather-answers.js';

const H=3600000,now=Date.parse('2026-12-23T15:00:00Z'); // Wed 7 AM Pacific
const t=iso=>Date.parse(iso);
const alert=(id,start,end,zones=[],name='Freeze Warning')=>({id,kind:'alert',name,alertTiming:{start,end},alertZones:zones,alertArea:'Area as sent'});
// The three freeze warnings in effect on 2026-12-23.
const west=['CAZ301','CAZ302','CAZ303','CAZ304','CAZ305','CAZ306','CAZ309','CAZ310','CAZ311','CAZ312','CAZ314','CAZ315','CAZ316'];
const a=alert('a',t('2026-12-23T14:31:00Z'),t('2026-12-23T17:00:00Z'),west),b=alert('b',t('2026-12-23T14:31:00Z'),t('2026-12-23T17:00:00Z'),['CAZ307']),
 c=alert('c',t('2026-12-24T10:00:00Z'),t('2026-12-24T17:00:00Z'),west);

test('alerts with one name share a card and every alert keeps its own line',()=>{
 const outage={id:'p',kind:'power',name:'Freeze Warning'},wind=alert('w',null,null,[],'Wind Advisory');
 const cards=groupAlerts([a,b,outage,wind,c]);
 assert.deepEqual(cards.map(x=>x.map(y=>y.id)),[['a','b','c'],['p'],['w']]);
 assert.equal(cards.flat().length,5);
});
test('each line says when and where in Fresno County, so the three differ',()=>{
 assert.deepEqual([a,b,c].map(x=>`${alertWhen(x,now)} | ${alertWhere(x)}`),[
  'Now until 9 AM | Caruthers - San Joaquin - Selma, Coalinga - Avenal and 5 more areas',
  'Now until 9 AM | Fresno-Clovis',
  'Thu 2 AM – 9 AM | Caruthers - San Joaquin - Selma, Coalinga - Avenal and 5 more areas']);
});
test('times that are missing, passed, cross days or are far off are said plainly',()=>{
 const when=(s,e)=>alertWhen(alert('x',s,e),now);
 assert.equal(when(now-H,null),'In effect, no end time given');
 assert.equal(when(null,null),'In effect, no end time given');
 assert.equal(when(now+20*H,null),'From Thu 3 AM, no end time given');
 assert.equal(when(now-9*H,now-H),'Stated end 6 AM has passed');
 assert.equal(when(t('2026-12-25T06:00:00Z'),t('2026-12-25T18:00:00Z')),'Thu 10 PM – Fri 10 AM');
 assert.equal(when(now+2*H,now+5*H),'9 AM – 12 PM');
 assert.equal(when(now-H,t('2027-01-05T18:00:00Z')),'Now until Jan 5, 10 AM','a weekday alone would mislead');
});
test('an alert without a known zone keeps the words NWS sent',()=>{
 assert.equal(alertWhere(alert('x',null,null,['CAC019'])),'Area as sent');
 assert.equal(alertWhere({}),'Area not supplied');
 assert.equal(FRESNO_ZONES.size,17);
});
test('the wind card stops where the wind map stops',()=>{
 const values=Array(9).fill(10);
 values[7]=40; // strongest at +42 h
 const site={name:'Friant',forecast:{issued:now-H,series:{windGust:values.map((value,i)=>({start:now+i*6*H,end:now+(i+1)*6*H,value}))}}};
 assert.equal(gustAnswer({sites:[site]},now).headline,'Gusts to 40 mph');
 const capped=gustAnswer({sites:[site]},now,now+41*H);
 assert.equal(capped.headline,'Gusts to 10 mph');
 assert.ok(capped.at<=now+41*H);
 assert.equal(gustAnswer({sites:[site]},now,now-H).state,'gap');
 const run=now-3*H,manifest={run:new Date(run).toISOString(),generatedAt:new Date(now-5*60000).toISOString(),
  frames:Array.from({length:49},(_,i)=>({valid:new Date(run+i*H).toISOString()}))};
 assert.equal(gustHorizon(manifest,now),run+48*H);
 assert.equal(gustHorizon({...manifest,generatedAt:new Date(now-2*H).toISOString()},now),null,'a field the map would hide sets no limit');
 assert.equal(gustHorizon(null,now),null);
});
