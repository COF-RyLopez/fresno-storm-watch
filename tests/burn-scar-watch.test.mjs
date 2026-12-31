import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {areaLayer,orderAreas} from '../site/lib/watch-areas.js';
import {burnScarAreas,dayLevels,difference,nwsDays,riskWindow,scarRecordId,scarRecords,warningFor,windowText,winterNumber,officialRisk} from '../site/lib/burn-scar-watch.js';

const contacts=JSON.parse(await readFile(new URL('../site/data/water-contacts.json',import.meta.url),'utf8'));
const reference=JSON.parse(await readFile(new URL('../site/data/burn-scars.json',import.meta.url),'utf8'));
const now=Date.parse('2026-12-30T07:00:00Z'),[garnet,basin,salt]=reference.scars;
// The scars overlap in the east; the westernmost Basin drainage is Basin's alone.
const west=basin.drainages.reduce((a,b)=>b.point[0]<a.point[0]?b:a).point;
const scar=(s,n,more={})=>({id:s.id,drainages:s.drainages.length,reached:Array.from({length:n},(_,i)=>i),peakHour:.96,typicalLimit:1.02,
  over:[0,0,30,0,n,40].map(v=>Math.min(v,n)),lastHourEnd:n?'2026-12-31T00:00:00Z':null,rainOnSnow:{share:0,most:0},...more});
const forecast=(...scars)=>({schemaVersion:1,generatedAt:'2026-12-30T06:30:00Z',runs:['2026-12-30T05:00:00Z'],hourEnds:[18,19,20,21,22,23].map(h=>`2026-12-30T${h}:00:00Z`),scars});
const box=([x,y],d=.02)=>({type:'Polygon',coordinates:[[[x-d,y-d],[x+d,y-d],[x+d,y+d],[x-d,y+d],[x-d,y-d]]]});
const alert=(name,point)=>({id:'nws:a1',kind:'alert',name,alertTiming:{end:'2026-12-30T10:00:00Z'},features:[{geometry:box(point)}]});

test('the reference holds every rated drainage with a limit and a place inside its shape',()=>{
  assert.deepEqual(reference.scars.map(s=>s.drainages.length),[522,167,164]);
  for(const s of reference.scars)for(const d of s.drainages){assert.ok(d.limit>.1&&d.limit<40);assert.ok(d.area.length);assert.ok(d.point[0]<-118.9&&d.point[1]>35.9);}
});

test('a scar appears only when enough drainages reach their limit',()=>{
  const areas=burnScarAreas({reference,forecast:forecast(scar(garnet,122),scar(basin,1),scar(salt,2)),contacts},now);
  assert.deepEqual(areas.map(a=>a.id),[garnet.id]);
  assert.equal(areas[0].headline,'Heavy rain could start mudslides Wed 11 AM to 3 PM, worst about 1 PM. 122 of 522 drainages reach the USGS limit.');
  assert.equal(areas[0].short,'Mudslide risk Wed 11 AM to 3 PM');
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
  const ended=forecast(scar(garnet,122,{lastHourEnd:'2026-12-30T06:00:00Z'}));
  assert.deepEqual(burnScarAreas({reference,forecast:ended},now),[]);
  const later={...data,generatedAt:'2026-12-30T22:10:00Z'};
  assert.equal(burnScarAreas({reference,forecast:later},Date.parse('2026-12-30T22:20:00Z'))[0].reason,'Heavy rain could start mudslides now to 3 PM');
  assert.equal(burnScarAreas({reference,forecast:forecast(scar(garnet,122,{over:undefined}))},now)[0].reason,'Heavy rain could start mudslides','a copy without hourly counts names no hour');
});

test('winters and hours read the way people say them',()=>{
  assert.equal(winterNumber('2025-08-24',now),2);assert.equal(winterNumber('2024-06-26',now),3);
  assert.equal(winterNumber('2026-11-01',now),1);assert.equal(winterNumber('2025-11-01',now),2);
});

test('the risky window bridges a short lull, leaves out a far later storm, and still names the worst hour',()=>{
  const first=Date.parse('2026-12-30T14:00:00Z'),ends=n=>Array.from({length:n},(_,i)=>new Date(first+i*3600000).toISOString()),at=first-1800000;
  // Counts forecast for Garnet on the morning of December 30, 2026: 5 AM to 4 PM with a lull from 7 to 9 AM.
  const live=[47,10,0,0,44,32,10,70,87,176,88,0,0],risk=riskWindow(live,ends(13),522,at);
  assert.equal(windowText(risk,at),'now to 4 PM');assert.equal(risk.worst,Date.parse('2026-12-30T22:00:00Z'));
  const two=Array(48).fill(0);two[1]=30;two[40]=90;const far=riskWindow(two,ends(48),522,at);
  assert.equal(windowText(far,at),'Wed 6 AM to 7 AM');assert.equal(far.worst,first+39*3600000);
  assert.equal(windowText({start:Date.parse('2026-12-31T05:00:00Z'),end:Date.parse('2026-12-31T10:00:00Z')},at),'Wed 9 PM to Thu 2 AM');
  assert.equal(windowText(riskWindow([3,0,2],ends(3),522,at),at),'now to 8 AM','few at once, but enough in all');
  assert.equal(riskWindow([0,0],ends(2),522,at),null);assert.equal(riskWindow(undefined,ends(2),522,at),null);
});

test('a warning that crosses the edge of a scar counts even where it touches no drainage point',()=>{
  const corners=garnet.outline.coordinates.flatMap(p=>p[0]),clear=corners.find(c=>garnet.drainages.every(d=>Math.abs(d.point[0]-c[0])>.002||Math.abs(d.point[1]-c[1])>.002));
  const edge={...alert('Flash Flood Warning',clear),features:[{geometry:box(clear,.001)}]};
  assert.equal(warningFor(garnet,[edge],now),edge);
});

const wet=(...shares)=>({issued:'2026-12-30T00:00:00Z',days:shares.map((share,i)=>({start:new Date(Date.parse('2026-12-30T12:00:00Z')+i*86400000).toISOString(),end:'',rain:1,share}))});
const risk=(sierra,issued='2026-12-30T14:44:00Z')=>({document:{risk:{issued,days:['2026-12-30','2026-12-31','2027-01-01','2027-01-02'],sierra,valley:['Major','Major','Moderate','Minor']}}});

test('soaked ground raises days the hourly limit misses, and the NWS rating comes first',()=>{
  const day=Date.parse('2026-12-30T17:30:00Z'),rain={...forecast(scar(garnet,122,{wetGround:wet(.7,1,.99,0)}),scar(basin,0,{wetGround:wet(0,1,0,0)}),scar(salt,0,{wetGround:wet(0,0,0,1)})),generatedAt:'2026-12-30T17:20:00Z'};
  const [g,b,...rest]=burnScarAreas({reference,forecast:rain,briefing:risk(['Extreme','Extreme','Moderate','Minor'])},day);
  assert.equal(rest.length,0,'a day three days off does not bring a scar up by itself');
  assert.match(g.headline,/ Raised Thu and Fri too: rain on soaked ground\.$/);
  assert.deepEqual(g.levels.days,['Wed','Thu','Fri','Sat']);assert.deepEqual(g.levels.rows.map(r=>r.name),['NWS Hanford','Our estimate']);
  assert.deepEqual(g.levels.rows.map(r=>r.cells.map(c=>c.text)),[['Extreme','Extreme','Moderate','Minor'],['High','Raised','Raised','Low']]);
  assert.equal(g.levels.note,'NWS rates Thu higher than we do. Plan on the NWS rating.');assert.match(g.who.note,/^Limits assume/);
  assert.equal(b.headline,'Rain on soaked ground could start mudslides Thu.');assert.equal(b.short,'Raised risk Thu');assert.equal(b.fills.length,0);assert.ok(b.time>day);
  assert.equal(b.who.note,null);
});

test('a day nobody checked is not called low, and an old or odd NWS rating is not shown',()=>{
  const day=Date.parse('2026-12-30T17:30:00Z');
  assert.deepEqual(dayLevels({over:[0],wetGround:null},['2026-12-30T18:00:00Z'],100,day),[null,null,null,null]);
  assert.deepEqual(dayLevels({over:[0],wetGround:{...wet(1),issued:'2026-12-28T00:00:00Z'}},['2026-12-30T18:00:00Z'],100,day),[null,null,null,null]);
  assert.deepEqual(dayLevels({over:[9],wetGround:wet(1,0)},['2026-12-30T18:00:00Z'],100,day),[2,0,null,null]);
  assert.equal(nwsDays(risk(['Extreme'],'2026-12-28T14:44:00Z'),'sierra',day),null);assert.equal(nwsDays({document:{}},'sierra',day),null);assert.equal(nwsDays(risk(['Not rated']),'sierra',day),null);
  assert.deepEqual(nwsDays(risk(['Major','Not rated']),'sierra',day).words,['Major',null,null,null]);
  assert.equal(difference([2,null],['Minor','Extreme'],['2026-12-30','2026-12-31']),'We rate Wed higher than NWS does. Its rating is for the whole region, not this scar.');
  assert.equal(difference([2],null,['2026-12-30']),'');
});

test('the archive keeps our level beside the NWS rating, only when something changed',async()=>{
  const {changed,scarRecordsNow}=await import('../scripts/archive-burn-scars.mjs');
  const day=Date.parse('2026-12-30T17:30:00Z'),data={forecast:{...forecast(scar(garnet,122,{wetGround:wet(1,1)}),scar(salt,0)),generatedAt:'2026-12-30T17:20:00Z'},briefing:risk(['Extreme','Extreme','Moderate','Minor'])};
  const records=scarRecordsNow(data,day);assert.deepEqual(records.map(r=>r.nws[0]),['Extreme','Major']);assert.deepEqual(records[0].ours,[2,1,null,null]);
  const lines=records.map(r=>JSON.stringify(r));assert.equal(changed(records,lines).length,0);
  assert.deepEqual(changed([{...records[0],reached:150},{...records[1],ours:[1,0,0,0]}],lines).map(r=>r.scar),[garnet.id,salt.id]);
});

test('the NWS rating leads the opening screen when it is Major or Extreme, and is never read as low when missing',()=>{
 const at=Date.parse('2026-12-31T14:00:00Z'),briefing=(sierra,valley,issued='2026-12-30T14:44:00Z')=>({document:{risk:{issued,days:['2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'],sierra,valley}}});
 const live=briefing(['Extreme','Extreme','Moderate','Minor','Minor'],['Major','Major','Moderate','Minor','Minor']);
 assert.deepEqual(officialRisk(live,at),{line:'NWS risk today: Sierra Extreme, Valley Major',detail:'NWS Hanford rating for all storm hazards, issued Wed 6:44 AM'});
 assert.equal(officialRisk(briefing(['None','Minor','Extreme','None','None'],['None','None','Minor','None','None']),at).line,'NWS risk Fri: Sierra Extreme');
 assert.equal(officialRisk(briefing(Array(5).fill('Moderate'),Array(5).fill('Minor')),at),null);
 for(const missing of [null,{},briefing(['Extreme','Extreme','Extreme','Extreme','Extreme'],Array(5).fill('Major'),'2026-12-28T14:44:00Z')])assert.equal(officialRisk(missing,at),null);
 const warned={...alert('Flash Flood Warning',west),alertTiming:{end:at+3600000}};
 const area=more=>burnScarAreas({reference,forecast:null,alerts:[warned],...more},at).find(a=>a.key===basin.id);
 assert.match(area({briefing:live}).official,/^NWS Hanford rating for the Sierra, all hazards: Thu Extreme and Fri Moderate \(issued Wed 6:44 AM\)\.$/);
 assert.match(area({}).official,/could not be read/);
});
