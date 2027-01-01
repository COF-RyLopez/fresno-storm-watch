import test from 'node:test';
import assert from 'node:assert/strict';
import {collectCalls,parseChp,chpTime,fireQuery} from '../scripts/collect-calls.mjs';
import {fresnoCounty} from '../scripts/lib/snapshot-io.mjs';
import {callRows,chpCategory,validateCallsSnapshot,CHP_FEED,CALL_GREY} from '../site/lib/calls-model.js';
import {callConcerns} from '../site/lib/command-reference.js';

const county=await fresnoCounty(),now=Date.parse('2026-12-04T11:30:00Z');
const log=(id,time,type,location,latlon,details=[])=>`
		<Log ID = "${id}">
			<LogTime>"${time}"</LogTime>
			<LogType>"${type}"</LogType>
			<Location>"${location}"</Location>
			<LocationDesc>""</LocationDesc>
			<Area>"Fresno"</Area>
			<ThomasBrothers>""</ThomasBrothers>
			<LATLON>"${latlon}"</LATLON>
			<LogDetails>${details.map(d=>`<details><DetailTime>"${time}"</DetailTime><IncidentDetail>"${d}"</IncidentDetail></details>`).join('')}</LogDetails></Log>`;
const xml=`<?xml version="1.0" ?>
<State><Center ID = "SAHB">
<Dispatch ID = "SACC">${log('261204SA0001','Dec  4 2026  3:00AM','FLOOD-Roadway Flooding','I5 N / Garden Hwy','38630853:121505619')}
</Dispatch>
<Dispatch ID = "FRCC">
${log('261204FR0001','Dec  4 2026  3:10AM','FLOOD-Roadway Flooding','Sr99 N / Clinton Ave','36773500:119812300',['[1] 2 FT WATER IN LNS 1-2'])}
${log('261204FR0002','Dec  4 2026  3:12AM','1125-Traffic Hazard','Sr41 S / Herndon Ave','36837000:119790000',['[2] PTY JOHN DOE PLATE 8ABC123','[1] LARGE TREE BLKG LN 2'])}
${log('261204FR0003','Dec  4 2026  3:14AM','1125-Traffic Hazard','Sr180 E / Clovis Ave','36736000:119700000',['[1] MATTRESS IN LN 1'])}
${log('261204FR0004','Dec  4 2026 12:03AM','FOG-Foggy Conditions','1380 E Fortune Ave','36689728:119765082',['[1] DENSE FOG'])}
${log('261204FR0005','Dec  4 2026  2:50AM','1182-Trfc Collision-No Inj','Sr99 S / Ashlan Ave','36794000:119830000',['[1] SPUN OUT IN RAIN FLOODED LN'])}
${log('261204FR0006','Dec  4 2026  3:20AM','CLOSURE of a Road','Sr168 / Tollhouse Rd','36880000:119550000',['[1] RD CLOSED FOR ROCK SLIDE'])}
${log('261204FR0007','Dec  4 2026  3:21AM','FLOOD-Roadway Flooding','Sr99 N / Merced line','37300000:120480000')}
</Dispatch></Center></State>`;
const fireBody={features:[
  {attributes:{incident_number:'6090001',dispatch_type:'Cit Assist-Flooded Roadway',alarm_at:Date.parse('2026-12-02T20:00:00Z'),total_call_duration_in_seconds:900,zip_code:'93704'},geometry:{x:-119.812345,y:36.812345}},
  {attributes:{incident_number:'6090002',dispatch_type:'Elect Haz-WiresDownW/Arcing',alarm_at:Date.parse('2026-12-01T10:00:00Z'),total_call_duration_in_seconds:1800,zip_code:'93705'},geometry:{x:-119.83,y:36.785}},
  {attributes:{incident_number:'6090003',dispatch_type:'MED-Chest Pain',alarm_at:Date.parse('2026-12-02T10:00:00Z'),zip_code:'93705'},geometry:{x:-119.83,y:36.785}},
  {attributes:{incident_number:'6090004',dispatch_type:'Cit Assist-Downed Trees/Object',alarm_at:Date.parse('2026-11-20T10:00:00Z'),zip_code:'93705'},geometry:{x:-119.83,y:36.785}}]};
const routes=(chp,fire)=>async url=>String(url)===CHP_FEED?chp():fire();
const ok=body=>()=>new Response(typeof body==='string'?body:JSON.stringify(body),{status:200});
const fail=status=>()=>new Response('nope',{status});
const collect=(fetchImpl,previous=null,at=now)=>collectCalls({county,previous,fetchImpl,now:at});

test('CHP times are Pacific wall clock, in both standard and daylight time', () => {
  assert.equal(chpTime('Dec  4 2026  3:20AM'),'2026-12-04T11:20:00.000Z');
  assert.equal(chpTime('Dec  4 2026 12:03AM'),'2026-12-04T08:03:00.000Z');
  assert.equal(chpTime('Jul  1 2026 12:30PM'),'2026-07-01T19:30:00.000Z');
  assert.equal(chpTime('yesterday'),null);
});

test('keeps storm calls from the Fresno CHP center inside the county and never publishes free text', async () => {
  const s=await collect(routes(ok(xml),ok(fireBody)));
  const chp=s.calls.filter(c=>c.source==='chp');
  assert.deepEqual(chp.map(c=>[c.ref,c.category]),[['261204FR0001','Flooding'],['261204FR0002','Trees & debris'],['261204FR0004','Weather on road'],['261204FR0006','Road closed']]);
  assert.deepEqual(s.sources.chp.counts,{logs:7,kept:4,notStormRelevant:2,outsideCounty:1,noLocation:0});
  const fog=chp.find(c=>c.ref==='261204FR0004');
  assert.equal(fog.areaWide,true);assert.equal(fog.lon,null);assert.equal(fog.place,'Area-wide advisory');
  assert.deepEqual(chp[0],{id:'chp:261204FR0001',source:'chp',ref:'261204FR0001',category:'Flooding',type:'FLOOD-Roadway Flooding',place:'Sr99 N / Clinton Ave',lon:-119.8123,lat:36.7735,areaWide:false,reportedAt:'2026-12-04T11:10:00.000Z',clearedAt:null});
  const text=JSON.stringify(s);
  for(const leak of ['JOHN DOE','8ABC123','TREE BLKG','WATER IN LNS','SACC','261204SA0001'])assert(!text.includes(leak),leak);
});

test('keeps only allowlisted Fresno Fire storm types in the window, rounded to a block', async () => {
  const s=await collect(routes(ok(xml),ok(fireBody)));
  const fire=s.calls.filter(c=>c.source==='fire');
  assert.deepEqual(fire.map(c=>c.ref),['6090001','6090002']);
  assert.deepEqual(fire[0],{id:'fire:6090001',source:'fire',ref:'6090001',category:'Flooding',type:'Cit Assist-Flooded Roadway',place:'ZIP 93704',lon:-119.812,lat:36.812,areaWide:false,reportedAt:'2026-12-02T20:00:00.000Z',clearedAt:'2026-12-02T20:15:00.000Z'});
  assert.equal(s.sources.fire.newest,'2026-12-02T20:00:00.000Z');
  assert.deepEqual(s.byCategory,{Flooding:2,'Trees & debris':1,'Wires & power':1,'Water rescue':0,'Road closed':1,'Weather on road':1});
  const q=new URL(fireQuery(now)).searchParams.get('where');
  assert.match(q,/alarm_at >= TIMESTAMP '2026-11-27 11:30:00'/);assert.match(q,/'\*WaterProb-StructFlood-No Fire'/);assert(!/MED-/.test(q));
});

test('a failed source keeps its own previous calls; the other source still updates', async () => {
  const good=await collect(routes(ok(xml),ok(fireBody)));
  const later=now+15*60000,s=await collect(routes(fail(503),ok({features:[]})),good,later);
  assert.match(s.sources.chp.error,/HTTP 503/);assert.equal(s.sources.chp.checkedAt,good.sources.chp.checkedAt);
  assert.deepEqual(s.calls.filter(c=>c.source==='chp'),good.calls.filter(c=>c.source==='chp'));
  assert.equal(s.sources.fire.error,null);assert.equal(s.calls.filter(c=>c.source==='fire').length,0);
  const bad=await collect(routes(ok('<html>maintenance</html>'),ok({error:{code:400}})),good,later);
  assert.match(bad.sources.chp.error,/expected XML/);assert.match(bad.sources.fire.error,/Fresno Fire layer error 400/);
  assert.equal(bad.calls.length,good.calls.length);
});

test('snapshot validation rejects extra fields, unrounded points and types outside the allowlist', async () => {
  const s=await collect(routes(ok(xml),ok(fireBody))),c=s.calls[0];
  assert.throws(()=>validateCallsSnapshot({...s,calls:[{...c,details:'x'},...s.calls.slice(1)]},now),/identity/);
  assert.throws(()=>validateCallsSnapshot({...s,calls:[{...c,lon:-119.81234},...s.calls.slice(1)]},now),/location/);
  assert.throws(()=>validateCallsSnapshot({...s,calls:[{...c,type:'1182-Trfc Collision-No Inj',category:'Flooding'},...s.calls.slice(1)]},now),/type/);
  const fire=s.calls.find(x=>x.source==='fire');
  assert.throws(()=>validateCallsSnapshot({...s,calls:s.calls.map(x=>x===fire?{...x,lon:-119.8123}:x)},now),/location/);
  assert.equal(chpCategory('1166-Defective Traffic Signals',['SIGNALS DARK NO POWER IN AREA']),'Wires & power');
  assert.equal(chpCategory('1166-Defective Traffic Signals',['FLASHING RED']),null);
});

test('Command: live CHP storm calls ask for review and pulse; Fresno Fire and advisories are reference; overdue greys', async () => {
  const s=await collect(routes(ok(xml),ok(fireBody))),at=now+60_000;
  const [all,...rows]=callConcerns(s,{now:at});
  assert.equal(all.id,'calls');assert.equal(rows.length,s.calls.length);
  assert([all,...rows].every(r=>r.group===3&&r.kind==='call'));
  const byRef=ref=>rows.find(r=>r.id.endsWith(ref));
  assert.equal(byRef('FR0001').review,true);assert.equal(byRef('FR0001').features[0].properties.pulse,true);
  assert.equal(byRef('FR0004').review,false);assert.equal(byRef('FR0004').features.length,0);assert.match(byRef('FR0004').mapGap,/Area-wide/);
  assert.equal(byRef('6090001').review,false);assert.equal(byRef('6090001').features[0].properties.pulse,false);
  assert.equal(all.review,false);assert.match(all.change,/2 flooding · 1 trees & debris/);assert.match(all.change,/4 live CHP · 2 Fresno Fire/);
  assert(all.details.some(d=>/Sheriff/.test(d)));
  const old=callConcerns(s,{now:now+3600_000});
  assert.equal(old[0].review,true);assert.match(old[0].change,/chp check overdue/);
  assert(old.filter(r=>r.id.startsWith('call:chp')).flatMap(r=>r.features).every(f=>f.properties.color===CALL_GREY&&!f.properties.pulse));
  assert(old.filter(r=>r.id.startsWith('call:chp')).every(r=>!r.review));
  const missing=callConcerns(null);assert.equal(missing.length,1);assert.match(missing[0].change,/not collected/);
  assert.equal(callRows(s,at)[0].ref,'261204FR0006');
});

test('mud, debris flows and boulders on a road are storm calls, in the words dispatchers use', () => {
  for(const text of ['MUD ON RDWY','MUDFLOW','DEBRIS FLOW','ROCKS AND MUD ACROSS RDWY','BOULDERS IN RDWY','SLIDE BLKG WB','MUDSLIDE','ROCK SLIDE'])
    assert.equal(chpCategory('1125-Traffic Hazard',[text]),'Trees & debris',text);
  assert.equal(chpCategory('SLIDE-Mud/Dirt/Rock',[]),'Trees & debris');
  for(const text of ['MATTRESS IN LN 1','VEH DEBRIS IN LANES','VEH STUCK IN MUD','VEH SLID OFF RD'])assert.equal(chpCategory('1125-Traffic Hazard',[text]),null,text);
});

test('a CHP file without any Fresno calls is a failed check and keeps the last calls', async () => {
  const first=await collect(routes(ok(xml),ok(fireBody)));
  const next=await collect(routes(ok('<State></State>'),ok(fireBody)),first,now+15*60000);
  assert.match(next.sources.chp.error,/no Fresno calls/);
  assert.equal(next.sources.chp.checkedAt,first.sources.chp.checkedAt);
  assert.deepEqual(next.calls.filter(c=>c.source==='chp'),first.calls.filter(c=>c.source==='chp'));
});

test('when CHP sends no Fresno calls, the same calls are read from QuickMap, and an old or empty copy is refused',async()=>{
  const {readChp,parseChpBackup}=await import('../scripts/collect-calls.mjs'),{CHP_BACKUP}=await import('../site/lib/calls-model.js'),at=Date.parse('2027-01-01T02:25:00Z');
  const mark=(id,time='6:23pm')=>`<Placemark><description><![CDATA[CHP Incident ${id}
    <h2 class="iw-title">FLOOD-Roadway Flooding</h2><p class="iw-text">Dec 31 2026  6:14PM <br> N Friant Rd / E Shaw Ave</p><p class="iw-text">Dec 31 2026  6:16PM [5] WATER ACROSS RD<br /></p>
    Last updated: <strong>12/31/2026</strong> ${time}]]></description><Point><coordinates>-119.7,36.8,0</coordinates></Point></Placemark>`;
  const copy=(...marks)=>`<kml><Document><name>CHP Incidents</name>${marks.join('')}</Document></kml>`,get=body=>async url=>url===CHP_BACKUP?body:'<State></State>';
  const logs=await readChp(get(copy(mark('261231FR0001'),mark('261231SA0002'))),at);
  assert.deepEqual(logs.map(l=>[l.id,l.type,l.location,l.point,l.time]),[['261231FR0001','FLOOD-Roadway Flooding','N Friant Rd / E Shaw Ave',[-119.7,36.8],'Dec 31 2026  6:14PM']]);
  assert.match(logs[0].details[0],/WATER ACROSS RD/);
  assert.throws(()=>parseChpBackup(copy(mark('261231FR0001','1:23pm')),at),/old/);
  for(const bad of [copy(mark('261231SA0002')),copy(),'<html>'])await assert.rejects(readChp(get(bad),at),/no Fresno calls/);
});
