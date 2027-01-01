import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {check,readWarnings,rises,scarsCovered} from '../services/scar-alerts/worker.mjs';
import {scarEstimate,scarShapes} from '../scripts/build-scar-estimate.mjs';
import {warningFor} from '../site/lib/burn-scar-watch.js';

const reference=JSON.parse(await readFile(new URL('../site/data/burn-scars.json',import.meta.url),'utf8'));
const [garnet,basin,salt]=reference.scars,now=Date.parse('2026-12-30T17:30:00Z'),MIN=60000;
const west=basin.drainages.reduce((a,b)=>b.point[0]<a.point[0]?b:a).point;
const box=([x,y],d=.02)=>({type:'Polygon',coordinates:[[[x-d,y-d],[x+d,y-d],[x+d,y+d],[x-d,y+d],[x-d,y-d]]]});
const warning=(geometry,{number='0012',threat,messageType='Alert',same='006019',id='a'}={})=>({geometry,properties:{id,'@id':'https://api.weather.gov/alerts/'+id,status:'Actual',messageType,event:'Flash Flood Warning',senderName:'NWS Hanford CA',
  sent:'2026-12-30T09:25:00-08:00',ends:'2026-12-30T12:15:00-08:00',geocode:{SAME:[same]},parameters:{VTEC:[`/O.NEW.KHNX.FF.W.${number}.261230T1725Z-261230T2015Z/`],...(threat&&{flashFloodDamageThreat:[threat]})}}});
const days=(...shares)=>shares.map((share,i)=>({start:new Date(Date.parse('2026-12-30T12:00:00Z')+i*86400000).toISOString(),end:'',rain:1,share}));
const quiet=s=>({id:s.id,drainages:s.drainages.length,reached:[],over:[0,0],lastHourEnd:null,rainOnSnow:{share:0,most:0},peakHour:.1,typicalLimit:1,wetGround:{issued:'2026-12-30T12:00:00Z',days:days(0,0,0)}});
const feed=(changes={})=>({schemaVersion:1,generatedAt:'2026-12-30T17:10:00Z',runs:['2026-12-30T16:00:00Z'],hourEnds:['2026-12-30T18:00:00Z','2026-12-30T19:00:00Z'],scars:reference.scars.map(s=>({...quiet(s),...changes[s.id]}))});
/** A pretend NWS, site, mail service and storage. */
function world({warnings=[],forecast=feed(),state={hello:true},reports=null}={}){
  const w={reports,warnings,forecast,at:0,mail:[],store:{state:JSON.stringify(state)},refuse:false,nwsDown:false};
  w.env={RESEND_KEY:'k',ALERT_TO:'reader@example.com',STATE:{get:async k=>w.store[k]?JSON.parse(w.store[k]):null,put:async(k,v)=>{w.store[k]=v;}}};
  w.fetch=async(url,init)=>{
    if(url.startsWith('https://api.resend.com/')){if(w.refuse)return new Response('no',{status:500});w.mail.push({...JSON.parse(init.body),key:init.headers['idempotency-key']});return Response.json({id:'1'});}
    if(url.startsWith('https://api.weather.gov/'))return w.nwsDown?new Response('',{status:503}):Response.json({features:w.warnings});
    if(url.endsWith('/report-alerts.json')&&w.reports)return Response.json(w.reports);
    // The site build that failed publishes nothing.
    try{if(url.endsWith('/burn-scar-estimate.json'))return Response.json(scarEstimate({reference,forecast:w.forecast},w.at));}catch{}
    return new Response('',{status:404});
  };
  w.run=at=>{w.at=at;return check(w.env,at,(...a)=>w.fetch(...a));};
  return w;
}
const early=Date.parse('2026-12-30T13:00:00Z'); // 5 AM, before the morning note

test('a warning over a scar is emailed once, with the official part first',async()=>{
  const w=world({warnings:[warning(box(west))]});
  await w.run(early);await w.run(early+2*MIN);
  const sent=w.mail.filter(m=>m.key.startsWith('warning'));
  assert.equal(sent.length,1);assert.deepEqual(sent[0].to,['reader@example.com']);
  assert.equal(sent[0].subject,'Flash Flood Warning covers the Basin burn scar');
  assert.match(sent[0].text,/^OFFICIAL, NWS Hanford CA\nFlash Flood Warning until Wed 12:15 PM\./);
  assert.match(sent[0].text,/Trimmer Springs Rd/);assert.match(sent[0].text,/No email from us does not mean no warning/);
});
test('an update is not a new warning, a raised damage threat is, and a warning elsewhere or cancelled is neither',async()=>{
  const w=world({warnings:[warning(box(west))]});await w.run(early);
  w.warnings=[warning(box(west),{messageType:'Update',id:'b'})];await w.run(early+2*MIN);assert.equal(w.mail.length,1);
  w.warnings=[warning(box(west),{messageType:'Update',id:'c',threat:'CONSIDERABLE'})];await w.run(early+4*MIN);assert.equal(w.mail.length,2);
  assert.match(w.mail[1].text,/Damage threat: considerable/);
  w.warnings[0].properties.ends='2026-12-30T14:15:00-08:00';await w.run(early+6*MIN);assert.equal(w.mail.length,3,'an extension');
  const other=world({warnings:[warning(box([-119.8,36.7])),warning(box(west),{messageType:'Cancel'})]});await other.run(early);assert.equal(other.mail.length,0);
});
test('a broken forecast file never stops a warning',async()=>{
  for(const forecast of [{...feed(),scars:null},{...feed(),hourEnds:null},{schemaVersion:9},null]){const w=world({warnings:[warning(box(west))],forecast});await w.run(early);assert.equal(w.mail.length,1);}
});
test('a county warning without a shape is sent with that said; one for another county is not',async()=>{
  const w=world({warnings:[warning(null),warning(null,{number:'0013',same:'006053'})]});await w.run(early);
  assert.equal(w.mail.length,1);assert.match(w.mail[0].text,/could not tell which burn scars/);
  assert.throws(()=>readWarnings({title:'error'}),/no list/);
});
test('an email that was refused is tried again, and nothing already sent repeats',async()=>{
  const w=world({warnings:[warning(box(west)),warning(box(salt.drainages[0].point),{number:'0014',id:'d'})]});w.refuse=true;
  await assert.rejects(w.run(early),/Email not accepted/);w.refuse=false;
  await w.run(early+2*MIN);await w.run(early+4*MIN);
  assert.deepEqual(w.mail.map(m=>m.subject),['Flash Flood Warning covers the Basin burn scar','Flash Flood Warning covers the Salt burn scar']);
});
test('our estimate is emailed when a day rises, at most once per day and level, even if the forecast wavers',async()=>{
  const wet=(...s)=>feed({[garnet.id]:{wetGround:{issued:'2026-12-30T12:00:00Z',days:days(...s)}}});
  const w=world({forecast:wet(0,1,0)}),at=Date.parse('2026-12-30T17:12:00Z');
  w.store.state=JSON.stringify({hello:true,morning:'2026-12-30'});
  await w.run(at);assert.equal(w.mail.length,1);assert.match(w.mail[0].subject,/estimate rose: Garnet burn scar/);
  assert.match(w.mail[0].text,/Wednesday: Low\n- Thursday: Raised\n- Friday: Low/);assert.match(w.mail[0].text,/not an official forecast/);
  assert.match(w.mail[0].text,/fresno-storm-watch\/command\/index\.html#\/watch\?place=burn-scar/,'the front page once dropped the place');
  w.forecast=wet(0,0,0);await w.run(at+2*MIN);w.forecast=wet(0,1,0);await w.run(at+4*MIN);assert.equal(w.mail.length,1);
  w.forecast=wet(0,1,1);await w.run(at+6*MIN);assert.equal(w.mail.length,2);
  w.forecast=feed({[garnet.id]:{reached:Array.from({length:60},(_,i)=>i),over:[60,0],lastHourEnd:'2026-12-30T18:00:00Z'}});await w.run(at+8*MIN);
  assert.equal(w.mail.length,3);assert.match(w.mail[2].text,/Wednesday: High/);
  assert.deepEqual(rises([{scar:garnet,days:[{date:'2026-12-30',level:null}]}],{}),[],'not checked is not a rise');
});
test('a morning note says it still runs, only on days worth watching',async()=>{
  const w=world({warnings:[warning(box(west))]});await w.run(now);await w.run(now+2*MIN);
  assert.equal(w.mail.filter(m=>m.key.startsWith('morning')).length,1);assert.match(w.mail.at(-1).text,/A warning covers a burn scar now/);
  const calm=world();await calm.run(now);assert.equal(calm.mail.length,0);
  const blind=world({forecast:null});await blind.run(now);assert.match(blind.mail[0].text,/could not be updated/);
});
test('the Worker places a warning on the same scars as Command, and its shapes match the USGS list',async()=>{
  assert.deepEqual(JSON.parse(await readFile(new URL('../services/scar-alerts/scars.json',import.meta.url),'utf8')),JSON.parse(JSON.stringify(scarShapes(reference))),'run node scripts/build-scar-estimate.mjs --shapes');
  const command=geometry=>reference.scars.filter(s=>warningFor(s,[{kind:'alert',name:'Flash Flood Warning',alertTiming:{end:null},features:[{geometry}]}],now)).map(s=>s.id);
  let covered=0,missed=0;
  for(const scar of reference.scars)for(let i=0;i<scar.drainages.length;i+=9)for(const [dx,dy,size] of [[0,0,.01],[.06,0,.03],[0,-.09,.05],[.12,.12,.02],[-.2,0,.15]]){
    const [x,y]=scar.drainages[i].point,shape=box([x+dx,y+dy],size),expected=command(shape);
    assert.deepEqual(scarsCovered(shape.coordinates).map(s=>s.id),expected);expected.length?covered++:missed++;
  }
  assert.ok(covered>50&&missed>50,`${covered} covered, ${missed} not`);
});
test('a warning whose shape cannot be read counts as one without a shape',async()=>{
  const w=world({warnings:[warning({type:'Polygon',coordinates:[[[-119,36.9],[-119,37]]]})]});await w.run(early);
  assert.equal(w.mail.length,1);assert.match(w.mail[0].text,/could not tell which burn scars/);
});
test('an estimate from before midnight says nothing about the day that is over',async()=>{
  const w=world({forecast:feed({[garnet.id]:{wetGround:{issued:'2026-12-30T12:00:00Z',days:days(1,0,0)}}}),state:{hello:true,morning:'2026-12-31'}});
  const file=scarEstimate({reference,forecast:{...w.forecast,generatedAt:'2026-12-31T06:00:00Z'}},Date.parse('2026-12-31T07:50:00Z')),serve=w.fetch;
  w.fetch=async(url,init)=>url.endsWith('/burn-scar-estimate.json')?Response.json(file):serve(url,init);
  await w.run(Date.parse('2026-12-31T08:10:00Z'));assert.equal(w.mail.length,0);
  await w.run(Date.parse('2026-12-31T07:52:00Z'));assert.ok(w.mail.some(m=>m.key.startsWith('rise')),'the same file did matter that evening');
});
test('failed NWS checks are reported once after ten minutes, and again when they work',async()=>{
  const w=world();w.nwsDown=true;
  for(const m of [0,2,8])await w.run(early+m*MIN);assert.equal(w.mail.length,0);
  await w.run(early+10*MIN);await w.run(early+12*MIN);assert.deepEqual(w.mail.map(m=>m.subject),['Storm Watch cannot check NWS warnings']);
  w.nwsDown=false;await w.run(early+14*MIN);await w.run(early+16*MIN);assert.equal(w.mail.length,2);assert.match(w.mail[1].subject,/again/);
});
test('the first run says hello, and it will not run without an address',async()=>{
  const w=world({state:{}});await w.run(early);await w.run(early+2*MIN);assert.deepEqual(w.mail.map(m=>m.subject),['Storm Watch burn scar alerts are on']);
  await assert.rejects(check({...w.env,ALERT_TO:''},early,w.fetch),/not set/);
});

const report=(id,extra={})=>({id:id.repeat(16),urgent:false,left:false,name:`Road ${id} flooding`,why:['No public record we can read shows it.'],lines:['One Waze report.'],link:'https://example.com/'+id,...extra});
const told=(at,...reports)=>({schemaVersion:1,generatedAt:new Date(at-5*MIN).toISOString(),creekError:null,reports});
const noon=Date.parse('2026-12-30T20:00:00Z'),midnight=Date.parse('2026-12-31T08:00:00Z'),driver=w=>w.mail.filter(m=>m.key.startsWith('reports'));
test('driver reports come in one email, once, and are called not confirmed',async()=>{
  const w=world({reports:told(noon,report('a'),report('b'))});await w.run(noon);await w.run(noon+2*MIN);
  assert.equal(driver(w).length,1);assert.equal(driver(w)[0].subject,'Reported, not confirmed: Road a flooding and 1 more');
  assert.match(driver(w)[0].text,/^REPORTED BY DRIVERS ON WAZE, NOT CONFIRMED\nSomeone may already know/);assert.deepEqual(driver(w)[0].to,['reader@example.com']);
  w.reports=told(noon,report('a'),report('b'),report('c'));await w.run(noon+4*MIN);assert.equal(driver(w).length,2);assert.doesNotMatch(driver(w)[1].text,/ROAD A/);
});
test('at night only a report by a burn scar or rising creek is sent; the rest wait for 6 AM',async()=>{
  const w=world({reports:told(midnight,report('a'),report('b',{urgent:true}))});await w.run(midnight);
  assert.equal(driver(w).length,1);assert.match(driver(w)[0].subject,/Road b flooding$/);
  const six=midnight+6*60*MIN;w.reports=told(six,report('a'),report('b',{urgent:false}));await w.run(six);
  assert.equal(driver(w).length,2);assert.match(driver(w)[1].subject,/Road a flooding$/);
  w.reports=told(six,report('a',{urgent:true}));await w.run(six+2*MIN);assert.equal(driver(w).length,3,'sent again once it is near a creek that is now rising');
});
test('old, missing or broken reports are skipped and never stop a warning',async()=>{
  for(const reports of [told(noon-2*60*MIN,report('a')),null,{schemaVersion:1,generatedAt:new Date(noon).toISOString(),reports:null}]){
    const w=world({reports,warnings:[warning(box(west))]});await w.run(noon);
    assert.equal(driver(w).length,0);assert.equal(w.mail.filter(m=>m.key.startsWith('warning')).length,1);
  }
});
