import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {aboutHour,burnScarAreas,warningFor,winterNumber} from '../site/lib/burn-scar-watch.js';

const reference=JSON.parse(await readFile(new URL('../site/data/burn-scars.json',import.meta.url),'utf8'));
const now=Date.parse('2026-12-30T07:00:00Z'),[garnet,basin,salt]=reference.scars;
// The scars overlap in the east; the westernmost Basin drainage is Basin's alone.
const west=basin.drainages.reduce((a,b)=>b.point[0]<a.point[0]?b:a).point;
const scar=(s,n,more={})=>({id:s.id,drainages:s.drainages.length,reached:Array.from({length:n},(_,i)=>i),peakHour:.96,typicalLimit:1.02,
  worstHourEnd:'2026-12-30T22:00:00Z',lastHourEnd:n?'2026-12-31T00:00:00Z':null,rainOnSnow:{share:0,most:0},...more});
const forecast=(...scars)=>({schemaVersion:1,generatedAt:'2026-12-30T06:30:00Z',runs:[],scars});
const box=([x,y],d=.02)=>({type:'Polygon',coordinates:[[[x-d,y-d],[x+d,y-d],[x+d,y+d],[x-d,y+d],[x-d,y-d]]]});
const alert=(event,point,more={})=>({id:'a1',properties:{event,ends:'2026-12-30T10:00:00Z',...more},geometry:box(point)});

test('the reference holds every rated drainage with a limit and a place inside its shape',()=>{
  assert.deepEqual(reference.scars.map(s=>s.drainages.length),[522,167,164]);
  for(const s of reference.scars)for(const d of s.drainages){assert.ok(d.limit>.1&&d.limit<40);assert.ok(d.area.length);assert.ok(d.point[0]<-118.9&&d.point[1]>35.9);}
});

test('a scar appears only when enough drainages reach their limit',()=>{
  const areas=burnScarAreas({reference,forecast:forecast(scar(garnet,122),scar(basin,1),scar(salt,2)),now});
  assert.deepEqual(areas.map(a=>a.id),[garnet.id]);
  assert.equal(areas[0].headline,'Heavy rain could start mudslides Wed about 1 PM. 122 of 522 drainages reach the USGS limit.');
  assert.match(areas[0].note,/second winter/);
  assert.equal(areas[0].drainages.length,122);
  assert.equal(areas[0].why.rainOnSnow,false);
});

test('a warning over the scar shows it without a forecast, first, and only while it lasts',()=>{
  const warned=alert('Flash Flood Warning',west);
  const areas=burnScarAreas({reference,forecast:forecast(scar(garnet,122),scar(basin,0)),alerts:[warned],now});
  assert.deepEqual(areas.map(a=>a.id),[basin.id,garnet.id]);
  assert.equal(areas[0].headline,'Flash Flood Warning in effect.');
  assert.equal(burnScarAreas({reference,forecast:null,alerts:[warned],now})[0].why,null);
  assert.equal(warningFor(basin,[warned],Date.parse('2026-12-30T11:00:00Z')),null);
  assert.equal(warningFor(basin,[alert('Flash Flood Warning',[-119.8,36.7])],now),null);
  assert.equal(warningFor(basin,[alert('Flood Watch',west)],now),null);
  assert.equal(warningFor(basin,[alert('Flash Flood Warning',west,{messageType:'Cancel'})],now),null);
});

test('an old, future or mismatched forecast shows nothing, and past rain is not called upcoming',()=>{
  const data=forecast(scar(garnet,122));
  for(const at of ['2026-12-30T13:00:00Z','2026-12-30T05:00:00Z'])assert.deepEqual(burnScarAreas({reference,forecast:data,now:Date.parse(at)}),[]);
  assert.deepEqual(burnScarAreas({reference,forecast:forecast(scar(garnet,122,{drainages:500})),now}),[]);
  const ended=forecast(scar(garnet,122,{worstHourEnd:'2026-12-30T06:00:00Z',lastHourEnd:'2026-12-30T06:00:00Z'}));
  assert.deepEqual(burnScarAreas({reference,forecast:ended,now}),[]);
  const easing=forecast(scar(garnet,122,{worstHourEnd:'2026-12-30T06:00:00Z'}));
  assert.equal(burnScarAreas({reference,forecast:easing,now})[0].short,'Heavy rain could start mudslides');
});

test('winters and hours read the way people say them',()=>{
  assert.equal(winterNumber('2025-08-24',now),2);assert.equal(winterNumber('2024-06-26',now),3);
  assert.equal(winterNumber('2026-11-01',now),1);assert.equal(winterNumber('2025-11-01',now),2);
  assert.equal(aboutHour('2026-12-30T22:00:00Z'),'Wed about 1 PM');
});
