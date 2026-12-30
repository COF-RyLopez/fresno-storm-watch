import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {areaLayer,orderAreas} from '../site/lib/watch-areas.js';
import {aboutHour,burnScarAreas,scarRecordId,scarRecords,warningFor,winterNumber} from '../site/lib/burn-scar-watch.js';

const contacts=JSON.parse(await readFile(new URL('../site/data/water-contacts.json',import.meta.url),'utf8'));
const reference=JSON.parse(await readFile(new URL('../site/data/burn-scars.json',import.meta.url),'utf8'));
const now=Date.parse('2026-12-30T07:00:00Z'),[garnet,basin,salt]=reference.scars;
// The scars overlap in the east; the westernmost Basin drainage is Basin's alone.
const west=basin.drainages.reduce((a,b)=>b.point[0]<a.point[0]?b:a).point;
const scar=(s,n,more={})=>({id:s.id,drainages:s.drainages.length,reached:Array.from({length:n},(_,i)=>i),peakHour:.96,typicalLimit:1.02,
  worstHourEnd:'2026-12-30T22:00:00Z',lastHourEnd:n?'2026-12-31T00:00:00Z':null,rainOnSnow:{share:0,most:0},...more});
const forecast=(...scars)=>({schemaVersion:1,generatedAt:'2026-12-30T06:30:00Z',runs:['2026-12-30T05:00:00Z'],scars});
const box=([x,y],d=.02)=>({type:'Polygon',coordinates:[[[x-d,y-d],[x+d,y-d],[x+d,y+d],[x-d,y+d],[x-d,y-d]]]});
const alert=(name,point)=>({id:'nws:a1',kind:'alert',name,alertTiming:{end:'2026-12-30T10:00:00Z'},features:[{geometry:box(point)}]});

test('the reference holds every rated drainage with a limit and a place inside its shape',()=>{
  assert.deepEqual(reference.scars.map(s=>s.drainages.length),[522,167,164]);
  for(const s of reference.scars)for(const d of s.drainages){assert.ok(d.limit>.1&&d.limit<40);assert.ok(d.area.length);assert.ok(d.point[0]<-118.9&&d.point[1]>35.9);}
});

test('a scar appears only when enough drainages reach their limit',()=>{
  const areas=burnScarAreas({reference,forecast:forecast(scar(garnet,122),scar(basin,1),scar(salt,2)),contacts},now);
  assert.deepEqual(areas.map(a=>a.id),[garnet.id]);
  assert.equal(areas[0].headline,'Heavy rain could start mudslides Wed about 1 PM. 122 of 522 drainages reach the USGS limit.');
  assert.equal(areas[0].short,'Mudslide risk Wed 1 PM');
  assert.match(areas[0].who.note,/second winter/);assert.doesNotMatch(areas[0].who.note,/snow/);
  assert.deepEqual(areas[0].who.bringIn.map(b=>b.short),['County','Forest Service','PG&E']);
  const layer=areaLayer(areas,null,areas[0].id);
  assert.equal(layer.cards.length,0);assert.equal(layer.outlines[0].geometry,garnet.outline);assert.ok(layer.fills.length>=122);
  assert.equal(areaLayer(areas).fills.length,0,'red drainages only while the scar is open');
});

test('a warning over the scar shows it without a forecast, first, and only while it lasts',()=>{
  const warned=alert('Flash Flood Warning',west);
  const areas=burnScarAreas({reference,forecast:forecast(scar(garnet,122),scar(basin,0)),alerts:[warned]},now);
  assert.deepEqual(orderAreas(areas).map(a=>a.id),[basin.id,garnet.id]);
  assert.equal(areas[0].headline,'Flash Flood Warning in effect.');
  assert.equal(burnScarAreas({reference,forecast:null,alerts:[warned]},now)[0].rows.length,0);
  assert.equal(warningFor(basin,[warned],Date.parse('2026-12-30T11:00:00Z')),null);
  assert.equal(warningFor(basin,[alert('Flash Flood Warning',[-119.8,36.7])],now),null);
  assert.equal(warningFor(basin,[alert('Flood Watch',west)],now),null);
});

test('every rated scar can be opened, with or without the perimeter reference',async()=>{
  const context=JSON.parse(await readFile(new URL('../site/data/command-context.json',import.meta.url),'utf8'));
  for(const s of reference.scars)assert.match(scarRecordId(s,context),/^burn-scar:/,s.name);
  assert.deepEqual(scarRecords(reference,context),[]);assert.deepEqual(scarRecords(null,null),[]);
  assert.deepEqual(scarRecords(reference,null).map(r=>r.id),reference.scars.map(s=>s.id));
});

test('rain on snow is said only when enough of the scar gets it',()=>{
  const [a]=burnScarAreas({reference,forecast:forecast(scar(garnet,122,{rainOnSnow:{share:.5,most:3}}))},now);
  assert.match(a.who.note,/on top of snow/);
});

test('an old, future or mismatched forecast shows nothing, and past rain is not called upcoming',()=>{
  const data=forecast(scar(garnet,122));
  for(const at of ['2026-12-30T13:00:00Z','2026-12-30T05:00:00Z'])assert.deepEqual(burnScarAreas({reference,forecast:data},Date.parse(at)),[]);
  assert.deepEqual(burnScarAreas({reference,forecast:forecast(scar(garnet,122,{drainages:500}))},now),[]);
  const ended=forecast(scar(garnet,122,{worstHourEnd:'2026-12-30T06:00:00Z',lastHourEnd:'2026-12-30T06:00:00Z'}));
  assert.deepEqual(burnScarAreas({reference,forecast:ended},now),[]);
  const easing=forecast(scar(garnet,122,{worstHourEnd:'2026-12-30T06:00:00Z'}));
  assert.equal(burnScarAreas({reference,forecast:easing},now)[0].reason,'Heavy rain could start mudslides');
});

test('winters and hours read the way people say them',()=>{
  assert.equal(winterNumber('2025-08-24',now),2);assert.equal(winterNumber('2024-06-26',now),3);
  assert.equal(winterNumber('2026-11-01',now),1);assert.equal(winterNumber('2025-11-01',now),2);
  assert.equal(aboutHour('2026-12-30T22:00:00Z'),'Wed about 1 PM');
});
