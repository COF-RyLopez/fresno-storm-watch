import test from 'node:test';
import assert from 'node:assert/strict';
import {stormAhead,floodDay,floodOutlook,floodLine,floodPeak,floodNotable,loadFloodOutlook,keyMessages,loadKeyMessages} from '../site/lib/storm-ahead.js';
import {rankAlerts,groupAlerts} from '../site/lib/alert-list.js';
import {rainAnswer,gustAnswer} from '../site/lib/weather-answers.js';
import {createWeatherAnswers} from '../command/src/weather-answers.ts';
import {FakeElement,withGlobals} from './helpers/dom.mjs';

const H=3600000,t=s=>Date.parse(s+':00-08:00'),now=t('2026-12-27T15:30');
const alert=(name,start,end)=>({id:name,kind:'alert',name,alertTiming:{start:start&&t(start),end:end&&t(end)}});
// The Fresno County alerts of Sunday Dec 27, 2026, in the order the list used to show them.
const fog=alert('Dense Fog Advisory','2026-12-28T00:00','2026-12-28T10:00'),snow=alert('Winter Weather Advisory','2026-12-28T16:00','2026-12-29T04:00'),
 winter=alert('Winter Storm Watch','2026-12-29T10:00','2027-01-02T04:00'),wind=alert('High Wind Watch','2026-12-29T13:00','2026-12-30T19:00'),flood=alert('Flood Watch','2026-12-29T16:00','2027-01-02T04:00');
const alerts=[fog,snow,winter,wind,flood];

test('watches come before advisories, and what is in effect before what is inbound',()=>{
 assert.deepEqual(rankAlerts(alerts,now).map(a=>a.name),['Winter Storm Watch','High Wind Watch','Flood Watch','Dense Fog Advisory','Winter Weather Advisory']);
 const later=rankAlerts(alerts,t('2026-12-28T05:00')).map(a=>a.name);
 assert.equal(later[0],'Dense Fog Advisory');assert.equal(later[1],'Winter Storm Watch');
 const outage={id:'p',kind:'power',name:'Outage'};
 assert.deepEqual(rankAlerts([fog,outage,flood],now).map(a=>a.id),['Flood Watch','p','Dense Fog Advisory'],'other concerns keep their place');
 assert.equal(groupAlerts(rankAlerts(alerts,now)).flat().length,5);
});
test('the storm is the span of its official watches and warnings, never fog or an advisory',()=>{
 const s=stormAhead(alerts,now);
 assert.deepEqual([s.title,s.when],['Storm ahead','Tue 10 AM to Sat 4 AM']);assert.deepEqual(s.names,['Winter Storm Watch','High Wind Watch','Flood Watch']);
 assert.equal(stormAhead(alerts,t('2026-12-29T06:30')).when,'Today 10 AM to Sat 4 AM');
 assert.equal(s.end,t('2027-01-02T04:00'));assert.equal(s.wind,'High Wind Watch from Tue 1 PM');
 assert.equal(stormAhead([fog,snow],now),null);
 assert.equal(stormAhead([alert('Freeze Warning','2026-12-28T00:00','2026-12-28T10:00'),alert('Wind Chill Warning','2026-12-28T00:00','2026-12-28T10:00')],now),null);
 const during=stormAhead(alerts,t('2026-12-31T08:00'));
 assert.deepEqual([during.title,during.when],['Storm alerts in effect','until Sat 4 AM']);assert.deepEqual(during.names,['Winter Storm Watch','Flood Watch'],'ended alerts drop out');assert.equal(during.wind,null);
 assert.equal(stormAhead(alerts,t('2027-01-02T05:00')),null);
 assert.equal(stormAhead([alert('Flood Watch','2026-12-29T16:00',null)],now).when,'Tue 4 PM, no end time given');
 assert.equal(stormAhead([winter,alert('Flood Watch','2027-01-05T00:00','2027-01-06T00:00')],now).end,winter.alertTiming.end,'a later storm is separate');
});

const area=(outlook,day,over={})=>({attributes:{outlook,start_time:`2026-12-${day} 12:00:00`,end_time:`2026-12-${day+1} 12:00:00`,issue_time:'2026-12-27 20:04:00',...over}});
const done=value=>({status:'fulfilled',value}),failed={status:'rejected',reason:Error('x')};
test('flash flood outlook: the highest level in the county for each day',()=>{
 const d=floodDay({features:[area('Slight (At Least 15%)',30),area('Moderate (At Least 40%)',30)]},now);
 assert.equal(d.level,'Moderate');assert.equal(d.chance,'at least 40%');assert.equal(d.day,'Wed');
 assert.equal(floodDay({features:[]},now),null);
 const tue=floodDay({features:[area('Marginal (At Least 5%)',29)]},now);
 assert.equal(floodLine(floodOutlook([done(null),done(null),done(d),done(tue),done(null)])),'Flash flood outlook: Tue marginal, Wed moderate');
 assert.equal(floodNotable(floodOutlook([done(d)])),true);assert.equal(floodNotable(floodOutlook([done(tue)])),false);assert.equal(floodNotable(null),false);
});
test('flash flood outlook: a failed, old or changed source is never shown as no risk',()=>{
 assert.throws(()=>floodDay({features:[area('Severe',30)]},now));assert.throws(()=>floodDay({},now));
 assert.throws(()=>floodDay({features:[area('High (At Least 70%)',30,{issue_time:'2026-12-25 20:00:00'})]},now),/out of date/);
 assert.throws(()=>floodDay({features:[area('High (At Least 70%)',26)]},now),/out of date/);
 assert.match(floodLine(floodOutlook([done(null),failed,done(null),done(null),done(null)])),/1 of 5 days could not be checked/);
 assert.match(floodLine(floodOutlook(Array(5).fill(failed))),/5 of 5 days could not be checked/);
 assert.match(floodLine(floodOutlook(Array(5).fill(done(null)))),/no area marked/);
});
test('two layers holding the same day show the newer issue once',()=>{
 const old=floodDay({features:[area('High (At Least 70%)',30,{issue_time:'2026-12-27 08:00:00'})]},now),fresh=floodDay({features:[area('Slight (At Least 15%)',30)]},now);
 assert.deepEqual(floodOutlook([done(old),done(fresh)]).days.map(d=>d.level),['Slight']);
});

const discussion='\n000\nFXUS66 KHNX\n\n.KEY MESSAGES....\n\n1. Fast moving system moving through Monday evening, quickly \nfollowed by stronger system.\n\n\n2. Flood Watch in effect below 6,000 feet\nfrom Tuesday. \n\n&&\n\n.DISCUSSION...\n1. Not a key message.\n';
test('key messages are quoted whole, and nothing else is taken for one',()=>{
 assert.deepEqual(keyMessages(discussion),['Fast moving system moving through Monday evening, quickly followed by stronger system.','Flood Watch in effect below 6,000 feet from Tuesday.']);
 assert.deepEqual(keyMessages('.UPDATE...\nAviation only\n&&'),[]);assert.deepEqual(keyMessages(undefined),[]);
 assert.deepEqual(keyMessages('.KEY MESSAGES...\nOne thought\nhere.\n\nAnother.\n\n.DISCUSSION...'),['One thought here.','Another.']);
});
test('an update without key messages falls back to the last discussion that has them, and says which is newest',async()=>{
 const issue=(id,h)=>({id,issuanceTime:new Date(now-h*H).toISOString()}),bodies={a:'.UPDATE...\nx\n&&',b:discussion},asked=[];
 const real=globalThis.fetch;
 globalThis.fetch=async url=>{const id=String(url).split('/').at(-1);asked.push(id);
  return new Response(JSON.stringify(id==='HNX'?{'@graph':[issue('b',10),issue('a',2),issue('old',30)]}:{productText:bodies[id]}));};
 try{
  const r=await loadKeyMessages(new AbortController().signal,now);
  assert.equal(r.messages.length,2);assert.equal(r.issued,now-10*H);assert.equal(r.newest,now-2*H);assert.deepEqual(asked,['HNX','a','b']);
 }finally{globalThis.fetch=real;}
});

const start=t('2026-12-27T10:00'),periods=v=>v.map((value,i)=>({start:start+i*6*H,end:start+(i+1)*6*H,value}));
const rain=v=>({generatedAt:new Date(now-5*60000).toISOString(),points:[{point:{name:'Trimmer'},rows:[{id:'nws',issued:now-H,rain:periods(v)}]}]});
test('in a storm the rain card reaches its end and names the heaviest six hours',()=>{
 const v=Array(28).fill(0);v[5]=.4;v[14]=2;v[20]=.6; // v[14] starts Wed 10 PM
 const end=t('2027-01-02T04:00'),a=rainAnswer(rain(v),now,end);
 assert.equal(a.headline,'Rain after Mon 4 PM');assert.equal(a.detail,'Up to 3.0 in by Sat 4 AM');assert.equal(a.extra,'Heaviest Wed 10 PM – 4 AM');
 assert.equal(rainAnswer(rain(v),now).extra,undefined);assert.equal(rainAnswer(rain(v),now).detail,'Up to 0.4 in by Wed 4 PM');
 const short=rainAnswer(rain(v.slice(0,14)),now,end);
 assert.equal(short.detail,'Up to 0.4 in by Wed 4 PM','a forecast that stops early keeps the usual window');
 const late=Array(28).fill(0);late[14]=1;assert.equal(rainAnswer(rain(late),now,end).at,null,'the rain map does not reach the start');
});
test('in a storm the wind card names the strongest gust; the map opens at the strongest hour it has',()=>{
 const v=Array(28).fill(10);v[3]=20;v[12]=38;
 const snapshot={sites:[{name:'Coalinga / west county',forecast:{issued:now-H,series:{windGust:periods(v)}}}]};
 const a=gustAnswer(snapshot,now,now+40*H,t('2027-01-02T04:00'));
 assert.equal(a.headline,'Gusts to 38 mph');assert.equal(a.detail,'Coalinga, Wed 10 AM');assert.equal(a.at,start+18*H);
 assert.equal(gustAnswer(snapshot,now,now+40*H).headline,'Gusts to 20 mph');
});
test('a storm found after the first check re-reads only rain, wind and snow, once',async()=>{
 await withGlobals({document:{createElement:tag=>new FakeElement(tag)}},async()=>{
  const host=new FakeElement(),asked=[],answer={state:'none',headline:'h',detail:'d',at:null},say=id=>async(_,end)=>{asked.push([id,end]);return answer;};
  const source={loadRainAnswer:say('rain'),loadGustAnswer:say('wind'),loadSkyAnswer:say('sky'),loadRadarAnswer:say('radar'),snowAnswer:(_,__,end)=>{asked.push(['snow',end]);return answer;},unavailable:()=>answer};
  const ui=createWeatherAnswers({moduleAt:async name=>name==='command-snow'?{loadSnowForecast:async()=>[]}:name==='soil-saturation'?{loadSoil:async()=>({}),soilAnswer:()=>answer}:source,
   host,layerViews:new FakeElement(),open(){},close(){},county:Promise.resolve({}),schedule:()=>0});
  await ui.refresh();ui.storm({end:9,wind:'High Wind Watch'});await new Promise(r=>setTimeout(r,5));
  for(const id of ['rain','wind','snow'])assert.deepEqual(asked.filter(a=>a[0]===id).map(a=>a[1]),[null,9]);
  assert.equal(asked.filter(([id])=>id==='radar').length,1);
  const n=asked.length;ui.storm({end:9,wind:'High Wind Watch'});await new Promise(r=>setTimeout(r,5));assert.equal(asked.length,n,'unchanged storm asks nothing');
  assert.equal(host.children.find(c=>c.dataset.answer==='wind').children.at(-1).textContent,'High Wind Watch');
  ui.destroy();
 });
});
test('the map headline names the highest flood day and never hides a day that failed',()=>{
 const day=(d,rank,level,at=0)=>({day:d,rank,level,start:t('2026-12-29T04:00')+at*24*H,chance:['at least 5%','at least 15%','at least 40%'][rank]});
 assert.equal(floodPeak({missing:0,days:[day('Tue',1,'Slight'),day('Wed',2,'Moderate')]}),'Flash flood risk Wed: moderate, 40% or more in places');
 assert.equal(floodPeak({missing:0,days:[day('Wed',2,'Moderate',1),day('Thu',2,'Moderate',2)]}),'Flash flood risk Wed and Thu: moderate, 40% or more in places');
 assert.match(floodPeak({missing:0,days:[day('Wed',2,'Moderate',1),day('Thu',2,'Moderate',2),day('Fri',2,'Moderate',3)]}),/^Flash flood risk Wed to Fri:/);
 assert.match(floodPeak({missing:1,days:[day('Tue',2,'Moderate',0),day('Thu',2,'Moderate',2),day('Fri',2,'Moderate',3)]}),/^Flash flood risk not fully checked \(1 of 5 days missing\)\. Highest read: Tue, Thu, Fri moderate$/);
 assert.equal(floodPeak({missing:2,days:[day('Tue',1,'Slight')]}),'Flash flood risk not fully checked (2 of 5 days missing). Highest read: Tue slight');
 assert.equal(floodPeak({missing:1,days:[]}),'Flash flood outlook could not be fully checked');
 assert.equal(floodPeak({missing:0,days:[]}),'');assert.equal(floodPeak(null),'');
});

test('a flash flood day that fails is asked for again, and is counted as missing only after three tries',async()=>{
 const county={type:'Polygon',coordinates:[[[-120,36],[-119,36],[-119,37],[-120,36]]]},tries={};
 const run=good=>withGlobals({fetch:async url=>{const layer=/MapServer\/(\d)/.exec(url)[1];tries[layer]=(tries[layer]??0)+1;
  return layer==='1'&&tries[1]<good?{ok:false,status:503,json:async()=>({})}:{ok:true,json:async()=>({features:[]})};}},()=>loadFloodOutlook(new AbortController().signal,Promise.resolve(county),{wait:0}));
 assert.equal((await run(3)).missing,0);assert.equal(tries[1],3);assert.equal(tries[0],1);
 tries[1]=0;assert.equal((await run(9)).missing,1);assert.equal(tries[1],3);
});
