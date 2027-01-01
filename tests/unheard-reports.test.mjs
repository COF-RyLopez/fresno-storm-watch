import test from 'node:test';
import assert from 'node:assert/strict';
import {CLOSURES,LSR_LIST,collectUnheard,gather,parseClosures,parseLsr,rainReader} from '../scripts/collect-unheard.mjs';
import {fresnoCounty} from '../scripts/lib/snapshot-io.mjs';
import {CHP_FEED} from '../site/lib/calls-model.js';
import {matchReport,milesTo,unheardConcerns,unheardOld,unheardReports,validateUnheard} from '../site/lib/unheard-model.js';

const county=await fresnoCounty(),now=Date.parse('2026-12-31T15:00:00Z'),MIN=60000,iso=t=>new Date(t).toISOString();
const DE_WOLF=[-119.6459,36.8216];
const alert=(id,point,minutes,extra={})=>({id:id.repeat(16),type:'HAZARD',subtype:'HAZARD_WEATHER_FLOOD',lon:point[0],lat:point[1],street:'N De Wolf Ave',city:'Clovis',reportedAt:iso(now-minutes*MIN),reliability:5,confidence:0,thumbsUp:0,...extra});
const waze=(alerts,extra={})=>({checkedAt:iso(now-2*MIN),error:null,alerts,...extra});
const chp=(type,latlon,time='Dec 31 2026  6:40AM',detail='')=>`<State><Dispatch ID = "FRCC"><Log ID = "261231FR0001"><LogTime>"${time}"</LogTime><LogType>"${type}"</LogType><Location>"X"</Location><LATLON>"${latlon}"</LATLON><LogDetails><details><IncidentDetail>"${detail}"</IncidentDetail></details></LogDetails></Log></Dispatch></State>`;
const FAR='36000000:120000000',NEAR='36824000:119646000';
const lsr=(type,at='36.82N 119.65W')=>`Preliminary Local Storm Report\n\n0633 AM     ${type.padEnd(17)}2 E Clovis              ${at}\n12/31/2026  M0.81 inch       Fresno             CA   Public\n\n            JANE DOE called this in.\n`;
const mark=(title,why,id,point)=>`<Placemark><description><![CDATA[<h2 class="iw-title">${title}</h2><p class="iw-text"> Due to ${why}</p>Closure ID: ${id}, Log Number: 1</div>]]></description><Point><coordinates>${point},0</coordinates></Point></Placemark>`;
const kml=(...marks)=>`<?xml version="1.0"?><kml xmlns="x">${marks.join('')}</kml>`;
const elsewhere=mark('Northbound 5 Lane Closure','Bridge Work','C5AA','-122.1,40.1');
const site=({log=chp('1182-Trfc Collision-No Inj',FAR),storm=null,closures=kml(elsewhere),fail=''}={})=>async url=>{
  const u=String(url),id='1889802d-01f9-4917-ad13-f6847caca968';
  if(fail&&u.includes(fail))return new Response('nope',{status:503});
  if(u===CHP_FEED)return new Response(log);
  if(u===LSR_LIST)return Response.json({'@graph':storm?[{id,issuanceTime:iso(now-20*MIN)}]:[]});
  if(u.endsWith(id))return Response.json({productText:storm});
  if(u===CLOSURES)return new Response(closures);
  throw Error('Unexpected address '+u);
};
const collect=(options={},alerts=[alert('a',DE_WOLF,29)],extra={})=>collectUnheard({county,waze:waze(alerts),fetchImpl:site(options),now,...extra});
const known=async(options,alerts)=>(await collect(options,alerts)).reports[0].known?.by??null;

test('a Waze report with nothing near it in public records stays open', async () => {
  const s=await collect(),[c]=unheardConcerns(s,now);
  assert.equal(s.reports[0].known,null);
  assert.equal(c.name,'N De Wolf Ave flooding');
  assert.equal(c.change,'One Waze report at 6:31 AM. No matching CHP call.');
  assert.match(c.report.headline,/outside city limits\. Not confirmed\./);
  assert.equal(c.report.ask,'County Roads');
});

test('a CHP, Weather Service or Caltrans record of the same trouble covers it', async () => {
  assert.equal(await known({log:chp('FLOOD-Roadway Flooding',NEAR)}),'chp');
  assert.equal(await known({log:chp('1125-Traffic Hazard',NEAR,undefined,'WATER ACROSS RD')}),'chp');
  assert.equal(await known({storm:lsr('Flood')}),'nws');
  assert.equal(await known({closures:kml(elsewhere,mark('Northbound 168 Lane Closure','Flooding','C168A','-119.6460,36.8230'))}),'caltrans');
});

test('other trouble, far away or hours apart does not hide a report', async () => {
  assert.equal(await known({log:chp('1125-Traffic Hazard',NEAR,undefined,'MATTRESS IN LN 1')}),null);
  assert.equal(await known({log:chp('1182-Trfc Collision-No Inj',NEAR)}),null);
  assert.equal(await known({log:chp('FLOOD-Roadway Flooding','36840000:119646000')}),null);
  assert.equal(await known({storm:lsr('Rain')}),null);
  assert.equal(await known({storm:lsr('Flood').replace('0633 AM','0133 AM')}),null);
  assert.equal(await known({closures:kml(mark('Northbound 168 Full Closure','Bridge Work','C168A','-119.6460,36.8230'))}),null);
});

test('a planned full closure covers a closed road, a ramp closure does not', async () => {
  const closed=[alert('a',DE_WOLF,29,{type:'ROAD_CLOSED',subtype:''})];
  assert.equal(await known({closures:kml(mark('Northbound 168 Full Closure','Bridge Work','C168A','-119.6460,36.8230'))},closed),'caltrans');
  assert.equal(await known({closures:kml(mark('Northbound 168 Off Ramp Full Closure','Bridge Work','C168A','-119.6460,36.8230'))},closed),null);
});

test('a record that cannot be read is never "no match"', async () => {
  for(const [fail,key,label] of [['chp.ca.gov','chp','CHP calls'],['api.weather.gov','nws','Weather Service reports'],['quickmap','caltrans','Caltrans closures']]){
    const s=await collect({fail}),[c]=unheardConcerns(s,now);
    assert.match(s.checks[key].error,/503/);
    assert.equal(c.report.rows.find(r=>r.label===label).value,'Could not check');
    if(key==='chp')assert.match(c.change,/CHP calls could not be checked/);
  }
  const empty=await collect({log:'<State></State>',closures:kml()});
  assert.match(empty.checks.chp.error,/no Fresno calls/);
  assert.match(empty.checks.caltrans.error,/no closures/);
});

test('drivers near each other are one report, and a match holds after the record is gone', async () => {
  const first=await collect({log:chp('FLOOD-Roadway Flooding',NEAR)},[alert('a',DE_WOLF,29),alert('b',[-119.6470,36.8240],10)]);
  assert.deepEqual(first.reports.map(r=>r.members.length),[2]);
  const later=await collect({},[alert('b',[-119.6470,36.8240],10)],{previous:first});
  assert.equal(later.reports[0].id,'a'.repeat(16));
  assert.equal(later.reports[0].known.by,'chp');
  assert.deepEqual(unheardConcerns(later,now),[]);
});

test('a report that leaves Waze is kept as earlier, then dropped', async () => {
  const first=await collect(),at=now+30*MIN;
  const next=await collectUnheard({county,waze:{checkedAt:iso(at),error:null,alerts:[]},previous:first,fetchImpl:site(),now:at});
  const {current,earlier}=unheardReports(next,at);
  assert.equal(current.length,0);assert.equal(earlier.length,1);
  assert.equal(unheardConcerns(next,at)[0].report.rows.find(r=>r.label==='Still on Waze').value.slice(0,3),'No,');
  const [f]=unheardConcerns(next,at)[0].features;
  assert.equal(f.properties.left,true);assert.match(f.properties.hoverText,/No longer on Waze/);
  assert.equal(gather(first.reports,{checkedAt:iso(now+25*3600_000),error:null,alerts:[]},{},now+25*3600_000).length,0);
});

test('an old or failed Waze check says so and shows nothing as current', async () => {
  const s=await collect(),late=now+50*MIN;
  assert.equal(unheardOld(s,now),null);
  assert.deepEqual(unheardOld(s,late),{since:now-2*MIN});
  assert.deepEqual(unheardConcerns(s,late),[]);
  assert.equal(unheardOld(null,now),null);
  assert.deepEqual(gather(s.reports,waze([alert('c',[-119.9,36.7],1)],{error:'HTTP 500'}),{},now),s.reports);
});

test('who to ask follows the road, and a city street does not lean on CHP', async () => {
  const cities=[{name:'Fresno',rings:[[[[-119.9,36.7],[-119.7,36.7],[-119.7,36.9],[-119.9,36.9],[-119.9,36.7]]]]}];
  const s=await collect({},[alert('a',[-119.78,36.86],29,{street:'N Friant Rd',city:'Fresno'}),alert('b',[-119.8,36.75],20,{street:'CA-41 N',city:'Fresno'})],{cities});
  const by=Object.fromEntries(unheardConcerns(s,now).map(c=>[c.name,c]));
  assert.equal(by['N Friant Rd flooding'].report.ask,'City of Fresno');
  assert.match(by['N Friant Rd flooding'].change,/City police calls are not public/);
  assert.match(by['N Friant Rd flooding'].report.say.source,/could not compare/);
  assert.equal(by['CA-41 N flooding'].report.ask,'Caltrans');
});

test('nothing about a person is published, and the snapshot is strict', async () => {
  const s=await collect({storm:lsr('Flood'),log:chp('1125-Traffic Hazard',FAR,undefined,'PTY JOHN DOE FLOODED')});
  assert(!/DOE/.test(JSON.stringify(s)));
  assert.throws(()=>validateUnheard({...s,reports:[{...s.reports[0],reporter:'x'}]},now));
  assert.throws(()=>validateUnheard({...s,checks:{...s.checks,chp:{checkedAt:null,error:null}}},now));
});

test('reads Weather Service columns and Caltrans lines as sent', () => {
  assert.deepEqual(parseLsr('Preliminary Local Storm Report\n1033 AM     Debris Flow      4 N Shaver Lake         37.15N 119.30W\n12/30/2026                   Fresno             CA   Law Enforcement\n'),
    [{type:'Debris Flow',point:[-119.3,37.15],at:'2026-12-30T18:33:00.000Z'}]);
  assert.deepEqual(parseLsr('Preliminary Local Storm Report\n0901 PM     Non-Tstm Wnd Dmg El Portal               37.68N 119.78W\n12/29/2026                   Mariposa           CA   Public\n')[0].type,'Non-Tstm Wnd Dmg');
  assert.throws(()=>parseLsr('<html>'));
  const [c]=parseClosures(kml(mark('Route 162 One-way Traffic Operation','Slide Removal','C162HA','-123.3,39.6'),mark('Route 162 One-way Traffic Operation','Slide Removal','C162HA','-123.2,39.6'),
    '<Placemark><name>C162HA Log 1 path</name><LineString><coordinates>-123.3,39.6,0\n-123.25,39.61,0\n-123.2,39.6,0</coordinates></LineString></Placemark>'));
  assert.equal(c.line.length,3);assert.equal(c.storm,true);assert.equal(c.full,false);
});

test('distance is to the nearest part of a line, and rain comes only from a fresh total', () => {
  assert(milesTo([-119.6,36.81],[[-119.7,36.8],[-119.5,36.8]])<.7);
  assert(milesTo([-119.6,36.8],[[-119.5,36.8]])>5);
  const manifest={grid:{width:2,height:1,x0:-119.7,y0:36.8,dx:.1,dy:-.1}},total={valid:iso(now-3600_000),rain:[.4,.9]};
  assert.equal(rainReader(manifest,total,now)([-119.61,36.8]),.9);
  assert.equal(rainReader(manifest,total,now)([-118,36.8]),null);
  assert.equal(rainReader(manifest,{...total,valid:iso(now-9*3600_000)},now)([-119.61,36.8]),null);
  assert.equal(matchReport({kind:'Flooding',lon:0,lat:0,reportedAt:iso(now),lastSeen:iso(now)},{},now),null);
});
