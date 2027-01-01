import test from 'node:test';
import assert from 'node:assert/strict';
import {CHAINS,CLOSURES,LSR_LIST,collectUnheard,gather,parseClosures,parseLsr,rainReader} from '../scripts/collect-unheard.mjs';
import {fresnoCounty} from '../scripts/lib/snapshot-io.mjs';
import {CHP_FEED} from '../site/lib/calls-model.js';
import {reportAlerts,risingCreeks} from '../scripts/build-report-alerts.mjs';
import {REPORT_KINDS} from '../site/lib/report-icon.js';
import {readFile} from 'node:fs/promises';
import {KINDS,matchReport,milesTo,unheardConcerns,unheardOld,unheardReports,validateUnheard} from '../site/lib/unheard-model.js';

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
const site=({log=chp('1182-Trfc Collision-No Inj',FAR),storm=null,closures=kml(elsewhere),chains='',fail=''}={})=>async url=>{
  const u=String(url),id='1889802d-01f9-4917-ad13-f6847caca968';
  if(fail&&u.includes(fail))return new Response('nope',{status:503});
  if(u===CHP_FEED)return new Response(log);
  if(u===LSR_LIST)return Response.json({'@graph':storm?[{id,issuanceTime:iso(now-20*MIN)}]:[]});
  if(u.endsWith(id))return Response.json({productText:storm});
  if(u===CHAINS)return new Response(`<kml><Document><name>Caltrans Chain Controls</name>${chains}</Document></kml>`);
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

const other=(id,type,subtype,point=DE_WOLF,minutes=20,extra={})=>alert(id,point,minutes,{type,subtype,...extra});
const kinds=s=>s.reports.map(r=>r.kind);
const power=(rows=[],error=null)=>({feeds:['pge-outages','sce-outages'].map((id,i)=>({id,lastSuccess:iso(now-3*MIN),error,rows:i?[]:rows}))});

test('ice, snow, signals and fog become their own kinds, and every kind has a picture', async () => {
  assert.deepEqual(REPORT_KINDS,KINDS);
  const s=await collect({},[other('a','HAZARD','HAZARD_ON_ROAD_ICE',[-119.2,37.15]),other('b','WEATHERHAZARD','HAZARD_WEATHER_HEAVY_SNOW',[-119.25,37.1]),other('c','HAZARD','HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT'),
    other('d','HAZARD','HAZARD_WEATHER_FOG',[-120,36.6]),other('e','HAZARD','HAZARD_WEATHER_FOG',[-120.03,36.61])],{power:power()});
  assert.deepEqual(kinds(s).sort(),['Fog','Ice, snow or hail','Ice, snow or hail','Signal out']);
  const fog=unheardConcerns(s,now).find(c=>c.report.kind==='Fog');
  assert.equal(fog.report.members.length,2);assert.equal(fog.report.minor,true);assert.doesNotMatch(fog.change,/CHP/);
  const signal=unheardConcerns(s,now).find(c=>c.report.kind==='Signal out');
  assert.match(signal.report.headline,/first sign of a power outage/);
  assert.equal(signal.report.rows.find(r=>r.label==='PG&E and SCE outages').value,'None match');
});

test('crashes are listed only when three are close together in bad weather', async () => {
  const three=[1,2,3].map(n=>other(String(n),'ACCIDENT','',[-119.6459+n*.003,36.8216],n*9)),wet=()=>.4;
  assert.deepEqual(kinds(await collect({},three.slice(0,2),{rain:wet})),[]);
  assert.deepEqual(kinds(await collect({},three,{rain:()=>0})),[]);
  const s=await collect({},three,{rain:wet}),[c]=unheardConcerns(s,now);
  assert.equal(s.reports[0].members.length,3);assert.equal(c.report.ask,'CHP');
  assert.match(c.report.headline,/^3 Waze reports of crashes close together in bad weather at 6:33 AM/);
  assert.deepEqual(kinds(await collect({},[...three,other('f','HAZARD','HAZARD_WEATHER_FOG',[-119.66,36.84])])).sort(),['Crashes','Fog']);
});

test('something on the road counts only in bad weather', async () => {
  const thing=[other('a','HAZARD','HAZARD_ON_ROAD_OBJECT')];
  assert.deepEqual(kinds(await collect({},thing)),[]);
  assert.deepEqual(kinds(await collect({},thing,{rain:()=>.4})),['Object on road']);
});

test('a known outage explains a dark signal, and an unread outage list is never "none"', async () => {
  const dark=[other('a','HAZARD','HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT')],outage=(x,y)=>({utility:'PG&E',status:'outage',geometries:[{x,y}]});
  assert.equal((await collect({},dark,{power:power([outage(-119.647,36.822)])})).reports[0].known.by,'power');
  assert.equal((await collect({},dark,{power:power([outage(-119.9,36.7)])})).reports[0].known,null);
  for(const missing of [null,power([],'HTTP 500')]){
    const [c]=unheardConcerns(await collect({},dark,{power:missing}),now);
    assert.equal(c.report.rows.find(r=>r.label==='PG&E and SCE outages').value,'Could not check');
  }
  assert.equal((await collect({},[alert('b',DE_WOLF,5)],{power:power([outage(-119.647,36.822)])})).reports[0].known,null,'an outage says nothing about water');
});

test('crawling traffic at the spot is shown, and traffic elsewhere is not', async () => {
  const jam=line=>({speedKmh:12,regularSpeedKmh:72,line}),run=irregularities=>collectUnheard({county,waze:waze([alert('a',DE_WOLF,29)],{irregularities}),fetchImpl:site(),now});
  const [c]=unheardConcerns(await run([jam([[-119.66,36.8216],[-119.63,36.8216]])]),now);
  assert.match(c.change,/Traffic is crawling there too/);assert.equal(c.report.rows[0].value,'7 mph, usually 45');
  assert.equal((await run([jam([[-119.9,36.7],[-119.91,36.7]])])).reports[0].slow,null);
});

test('reports saved before these kinds existed still read', async () => {
  const s=structuredClone(await collect());delete s.checks.power;delete s.checks.chains;for(const r of s.reports){delete r.slow;delete r.beside;}
  assert.equal(unheardConcerns(validateUnheard(s,now),now).length,1);
});

const files=await Promise.all(['burn-scars','creek-watersheds'].map(async f=>JSON.parse(await readFile(new URL(`../site/data/${f}.json`,import.meta.url),'utf8'))));
const pick=async(alerts,{rising={ids:[],error:null},...extra}={},at=now)=>reportAlerts({unheard:await collect({},alerts,extra),scars:files[0],creeks:files[1],rising},at).reports;

test('an email goes out for an unmatched flood, for two reports together, and for any report by a scar or rising creek', async () => {
  const [flood]=await pick([alert('a',DE_WOLF,29)]);
  assert.deepEqual([flood.urgent,flood.why],[false,['No public record we can read shows it.']]);
  assert.match(flood.link,/command\/index\.html#\/watch\?place=report%3A/);
  const ice=(id,lon=-119.2)=>other(id,'HAZARD','HAZARD_ON_ROAD_ICE',[lon,37.4]);
  assert.deepEqual(await pick([ice('a')]),[]);
  assert.deepEqual((await pick([ice('a'),ice('b',-119.201)]))[0].why,['2 reports close together.']);
  const scar=files[0].scars[0],point=scar.drainages[0].point;
  const [near]=await pick([other('a','HAZARD','HAZARD_ON_ROAD_OBJECT',point)],{rain:()=>1});
  assert.equal(near.urgent,true);assert.match(near.why[0],new RegExp(scar.name));
  const line=files[1].features.find(f=>f.properties.kind==='creek'&&f.properties.creek==='LGAC1').geometry.coordinates,mid=line[Math.floor(line.length/2)];
  assert.deepEqual(await pick([other('a','HAZARD','HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT',mid)]),[]);
  assert.match((await pick([other('a','HAZARD','HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT',mid)],{rising:{ids:['LGCC1'],error:null}}))[0].why[0],/Los Gatos Creek/);
  assert.deepEqual(await pick([other('a','HAZARD','HAZARD_WEATHER_FOG',point)]),[],'fog says nothing about a scar');
});

test('a creek counts as rising only past a published action stage, and a failed read says so', async () => {
  const gauge=(lid,stage,top,when='2026-12-31T22:00:00Z')=>({lid,flood:{stageUnits:'ft',categories:{action:{stage}}},status:{forecast:{primary:top,primaryUnit:'ft',validTime:when}}});
  const all={AAAC1:gauge('AAAC1',5,5.6),BBBC1:gauge('BBBC1',5,4.1),CCCC1:gauge('CCCC1',-9999,9),DDDC1:gauge('DDDC1',5,6,'2026-12-30T22:00:00Z')};
  const read=async u=>Response.json(all[String(u).split('/').at(-1)]);
  assert.deepEqual(await risingCreeks(Object.keys(all),{fetchImpl:read,now}),{ids:['AAAC1'],error:null});
  const bad=await risingCreeks(['AAAC1'],{fetchImpl:async()=>new Response('',{status:503}),now});
  assert.deepEqual(bad.ids,[]);assert.match(bad.error,/503/);
});

const chain=(level,road,point)=>`<Placemark><description><![CDATA[<h2 class="iw-title">${road}</h2><p class="iw-text"><strong>Chain Control level ${level}</strong></p>]]></description><Point><coordinates>${point},-119</coordinates></Point></Placemark>`;
test('a CHP call of another kind beside a report is shown as support, never as a match, and says nothing about injuries', async () => {
  const s=await collect({log:chp('1181-Trfc Collision-Minor Inj',NEAR,undefined,'DRIVER JOHN DOE')}),[c]=unheardConcerns(s,now);
  assert.equal(s.reports[0].known,null);assert.match(c.change,/CHP has a crash call nearby\./);
  const row=c.report.rows.find(r=>r.label==='CHP call nearby');
  assert.equal(row.value,'Crash, 6:40 AM');assert.match(row.note,/^0\.2 mi away/);
  assert.doesNotMatch(JSON.stringify(s),/Inj|DOE/);
  assert.match((await collect({log:chp('1125-Traffic Hazard',NEAR,undefined,'MATTRESS')}).then(s=>unheardConcerns(s,now)))[0].change,/traffic hazard call/);
  assert.deepEqual((await collect()).reports[0].beside,[]);
  assert.deepEqual((await collect({log:chp('1181-Trfc Collision-Minor Inj',NEAR,'Dec 31 2026  1:40AM')})).reports[0].beside,[]);
});

test('chain controls back up an ice report and keep it out of email', async () => {
  const ice=id=>other(id,'HAZARD','HAZARD_ON_ROAD_ICE',[-119.2414,37.16]),chains=chain('R-2','Highway 168','-119.241559,37.159063'),two=[ice('a'),ice('b')];
  const s=await collect({chains},two),row=unheardConcerns(s,now)[0].report.rows.find(r=>r.label==='Chain controls');
  assert.equal(row.value,'R-2 on Highway 168');
  const email=u=>reportAlerts({unheard:u,scars:files[0],creeks:files[1],rising:{ids:[],error:null}},now).reports.length;
  assert.equal(email(s),0);assert.equal(email(await collect({},two)),1);
  const lost=await collect({fail:'cc.kml'},two);
  assert.equal(unheardConcerns(lost,now)[0].report.rows.find(r=>r.label==='Chain controls').value,'Could not check');
  assert.deepEqual((await collect({chains},[alert('a',[-119.2414,37.16],9)])).reports[0].beside,[],'chains say nothing about flooding');
});
