/** Storm problems people reported that no public dispatch or closure record shows: matching rules, the strict published snapshot, and Command's
 * records. Shared by scripts/collect-unheard.mjs. Rules and limits: docs/unheard-reports.md. */
import {fresh} from './source-health-model.js';
import {chpLabel} from './calls-model.js';
import {pointInRings,validPoint} from './power-geometry.js';

export const UNHEARD_FILE='unheard-latest.json';
export const UNHEARD_SOURCE='Waze for Cities reports compared with CHP, the National Weather Service and Caltrans';
export const UNHEARD_NOTE='Unconfirmed reports from the public. No match in public records does not mean nobody knows.';
export const HOUR=3600_000;
export const KEEP=24*HOUR;
/** A report that has left Waze stays listed this long. People rarely report the same flood twice, and the water outlasts the report. Fog lifts and
 *  crashes clear, so those two go when Waze drops them. */
export const EARLIER=3*HOUR;
const stays=(kind,keep)=>kind==='Fog'||kind==='Crashes'?0:keep;
export const MATCH_HOURS=2*HOUR;
export const COMPARE_MAX_AGE=45*60000;
/** Same spot, in miles. NWS rounds its places to about half a mile, so its reports get twice the room. */
export const NEAR={waze:.5,chp:.5,nws:1,caltrans:.5,power:.5};
/** Fog hangs over miles of road, so reports of it that far apart are one. */
export const SPREAD={Fog:3};
export const CHECKS={chp:'CHP calls',nws:'Weather Service reports',caltrans:'Caltrans closures',power:'PG&E and SCE outages',chains:'Chain controls'};
/** Each kind: how its name ends, what it is in a sentence, and the public records that could already show it. `minor` kinds are common and seldom
 *  storm damage, so they get a smaller symbol and a closed line in the list. */
const ABOUT={
 Flooding:{name:'flooding',noun:'flooding',checks:['chp','nws','caltrans']},
 'Road closed':{name:'closed',noun:'a closed road',checks:['chp','nws','caltrans']},
 'Ice, snow or hail':{name:'ice or snow',noun:'ice, snow or hail on the road',checks:['chp','nws','caltrans','chains']},
 'Signal out':{name:'signal out',noun:'a traffic signal out',checks:['chp','power'],note:'A signal out can be the first sign of a power outage.'},
 Crashes:{name:'crashes',noun:'crashes close together in bad weather',checks:[],note:'Listed only when three or more crashes are reported within a mile and an hour, in bad weather.'},
 Fog:{name:'fog',noun:'fog',checks:[],minor:true},
 'Object on road':{name:'object on road',noun:'something on the road',checks:['chp','nws','caltrans'],minor:true,note:'Waze does not say what it is. In a storm it could be a downed tree or rocks.'},
};
export const KINDS=Object.keys(ABOUT);

const RAD=Math.PI/180;
/** Miles from a point to a line or a single point. Flat-earth is right to a few feet at this size. @param {number[]} p @param {number[][]} line */
export function milesTo(p,line){
 const k=69.17*Math.cos(p[1]*RAD),xy=line.map(q=>[(q[0]-p[0])*k,(q[1]-p[1])*69.05]);
 return Math.min(...xy.map(([x,y],i)=>{
  if(!i)return Math.hypot(x,y);
  const [a,b]=xy[i-1],dx=x-a,dy=y-b,t=dx||dy?Math.max(0,Math.min(1,-(a*dx+b*dy)/(dx*dx+dy*dy))):0;
  return Math.hypot(a+t*dx,b+t*dy);
 }));
}
/** What a public record can speak for: water, mud or a closed road for flooding; any storm trouble for a closed road. An ordinary traffic hazard or a
 * signal out proves nothing about water, so it never hides a report. */
const SPEAKS={
 chp:(kind,c)=>kind==='Ice, snow or hail'?/^(SNOW|CHAINS|CLOSURE)/i.test(c.type):kind==='Signal out'?/^1166/.test(c.type)||c.category==='Wires & power'
  :kind==='Object on road'?/^(1125|SLIDE|CLOSURE)/i.test(c.type)||c.category==='Trees & debris'
  :/^CLOSURE/i.test(c.type)||!!c.category&&c.category!=='Weather on road'&&(kind==='Road closed'||c.category!=='Wires & power'),
 nws:(kind,c)=>(kind==='Flooding'?/flood|debris flow|landslide/i:kind==='Ice, snow or hail'?/snow|\bice\b|sleet|freezing|hail|blizzard/i:/flood|debris flow|landslide|wnd dmg|wind damage/i).test(c.type),
 caltrans:(kind,c)=>c.storm||kind!=='Flooding'&&c.full,
 power:kind=>kind==='Signal out',
};
/** @typedef {{by:'chp'|'nws'|'caltrans'|'power',what:string,at:string|null}} Known
 *  @typedef {{id:string,members:string[],kind:string,street:string|null,town:string|null,city:string|null,lon:number,lat:number,reportedAt:string,lastSeen:string,rain24:number|null,known:Known|null,slow?:{mph:number,usual:number}|null,beside?:{by:string,what:string,at:string|null,miles:number}[]}} Report
 *  `slow` is traffic Waze sees crawling at that spot: what drivers do there, apart from what they report. */

/** The first public record that already covers a report, or null. Records are near in place and time; a CHP log or a Caltrans closure is live, so it
 *  counts however long ago it was opened.
 * @param {Report} report @param {{chp?:{type:string,category:string|null,point:number[]|null,at:string|null}[]|null,nws?:{type:string,point:number[],at:string}[]|null,caltrans?:{what:string,line:number[][],storm:boolean,full:boolean}[]|null,power?:{what:string,parts:number[][][],rings:number[][][],at:string|null}[]|null}} records
 * @returns {Known|null} */
export function matchReport(report,records,now=Date.now()){
 const can=ABOUT[report.kind].checks,[chp,nws,caltrans,power]=['chp','nws','caltrans','power'].map(key=>can.includes(key)?records[key]:null);
 const p=[report.lon,report.lat],from=Date.parse(report.reportedAt)-MATCH_HOURS,to=Date.parse(report.lastSeen)+MATCH_HOURS,within=at=>Date.parse(at)>=from&&Date.parse(at)<=to;
 const call=chp?.find(c=>c.point&&c.at&&Date.parse(c.at)<=to&&SPEAKS.chp(report.kind,c)&&milesTo(p,[c.point])<=NEAR.chp);
 if(call)return {by:'chp',what:chpLabel(call.type).slice(0,60),at:call.at};
 const seen=nws?.find(c=>within(c.at)&&SPEAKS.nws(report.kind,c)&&milesTo(p,[c.point])<=NEAR.nws);
 if(seen)return {by:'nws',what:seen.type.slice(0,60),at:seen.at};
 const shut=now<=to&&caltrans?.find(c=>SPEAKS.caltrans(report.kind,c)&&milesTo(p,c.line)<=NEAR.caltrans);
 if(shut)return {by:'caltrans',what:shut.what.slice(0,60),at:null};
 const dark=now<=to&&power?.find(c=>pointInRings(p,c.rings)||c.parts.some(line=>milesTo(p,line)<=NEAR.power));
 return dark?{by:'power',what:dark.what.slice(0,60),at:dark.at}:null;
}

/** CHP's crash types say whether anyone is hurt. That is left out: a crash is a crash here. */
const crash=type=>/^(1179|1180|1181|1182|1183|20001|20002)/.test(type);
const besideWhat=type=>crash(type)?'Crash':/^(1125|1166|SIG|SLIDE|FLOOD|CLOSURE)/i.test(type)?chpLabel(type).slice(0,60):null;
/** Official records close to a report that are not the same kind of trouble. They do not settle it, but a crash call beside a flooding report
 *  makes it easier to believe. Chain controls are posted at points along a road, so they reach further. At most one of each.
 * @returns {{by:'chp'|'chains',what:string,at:string|null,miles:number}[]} */
export function nearbyRecords(report,{chp=null,chains=null}){
 const p=[report.lon,report.lat],from=Date.parse(report.reportedAt)-MATCH_HOURS,to=Date.parse(report.lastSeen)+MATCH_HOURS;
 const nearest=(list,limit)=>list.map(c=>({...c,miles:Math.round(milesTo(p,[c.point])*10)/10})).filter(c=>c.miles<=limit).sort((a,b)=>a.miles-b.miles)[0];
 const call=nearest((chp??[]).filter(c=>c.point&&besideWhat(c.type)&&Date.parse(c.at)>=from&&Date.parse(c.at)<=to),NEAR.chp);
 const chain=report.kind==='Ice, snow or hail'?nearest(chains??[],3):null;
 return [...(call?[{by:'chp',what:besideWhat(call.type),at:call.at,miles:call.miles}]:[]),...(chain?[{by:'chains',what:chain.what.slice(0,60),at:null,miles:chain.miles}]:[])];
}
const BESIDE=v=>Array.isArray(v)&&v.length<=2&&v.every(b=>Object.keys(b).join()==='by,what,at,miles'&&['chp','chains'].includes(b.by)&&words(b.what)&&(b.at===null||Number.isFinite(Date.parse(b.at)))&&b.miles>=0&&b.miles<=3);

const iso=(v,now)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now+120000;
const REPORT_KEYS='id,members,kind,street,town,city,lon,lat,reportedAt,lastSeen,rain24,known',SLOW=v=>v===null||Object.keys(v).join()==='mph,usual'&&[v.mph,v.usual].every(n=>Number.isInteger(n)&&n>=0);
const words=v=>v===null||typeof v==='string'&&v.length<=120,hash=v=>/^[0-9a-f]{16}$/.test(v);
/** Exact keys, so nothing about the person who reported can ever be published. */
export function validateUnheard(d,now=Date.now()){
 if(d?.schemaVersion!==1||d.source!==UNHEARD_SOURCE||d.note!==UNHEARD_NOTE||!iso(d.generatedAt,now)||!Array.isArray(d.reports)||d.reports.length>2000)throw new Error('Invalid reports snapshot');
 for(const key of ['waze',...Object.keys(CHECKS)]){const s=d.checks?.[key];if((key==='power'||key==='chains')&&s===undefined)continue;if(!s||!(s.checkedAt===null||iso(s.checkedAt,now))||!(s.error===null||typeof s.error==='string')||!s.checkedAt&&!s.error)throw new Error(`Reports ${key} check invalid`);}
 const seen=new Set();
 for(const r of d.reports){
  if(![REPORT_KEYS,REPORT_KEYS+',slow',REPORT_KEYS+',slow,beside'].includes(Object.keys(r).join())||!SLOW(r.slow??null)||!BESIDE(r.beside??[])||!hash(r.id)||seen.has(r.id)||!KINDS.includes(r.kind)||!Array.isArray(r.members)||!r.members.length||!r.members.every(hash))throw new Error('Report identity invalid');
  if(!validPoint([r.lon,r.lat])||![r.street,r.town,r.city].every(words)||!iso(r.reportedAt,now)||!iso(r.lastSeen,now)||!(r.rain24===null||Number.isFinite(r.rain24)&&r.rain24>=0))throw new Error('Report fields invalid');
  if(r.known!==null&&(Object.keys(r.known).join()!=='by,what,at'||!CHECKS[r.known.by]||!words(r.known.what)||!(r.known.at===null||iso(r.known.at,now))))throw new Error('Report match invalid');
  seen.add(r.id);
 }
 return d;
}

const clock=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'}).format(new Date(t));
const HIGHWAY=/^(?:CA|SR|I|US|State Route|State Hwy)[- ]?\d+/i;
/** Who looks after the road. A highway is Caltrans even inside a city. @param {Report} r */
export const whoToAsk=r=>r.kind==='Crashes'&&chpCovers(r)?'CHP':roadKeeper(r);
const roadKeeper=r=>r.street&&HIGHWAY.test(r.street)?'Caltrans':r.city?`City of ${r.city}`:'County Roads';
/** CHP takes calls on highways and outside the cities. On a city street, nothing in its log means nothing. @param {Report} r */
const chpCovers=r=>!r.city||roadKeeper(r)==='Caltrans';
const noun=r=>ABOUT[r.kind].noun;
const count=r=>r.members.length>1?`${r.members.length} Waze reports`:'One Waze report';

/** Reports to look at now, newest first. Null when the comparison is missing or too old to say anything.
 * @param {any} snapshot @returns {{current:Report[],earlier:Report[]}|null} */
export function unheardReports(snapshot,now=Date.now(),keep=EARLIER){
 if(!snapshot||!fresh(Date.parse(snapshot.checks.waze.checkedAt??''),COMPARE_MAX_AGE,now))return null;
 const checked=snapshot.checks.waze.checkedAt,open=snapshot.reports.filter(r=>!r.known&&(r.lastSeen===checked||now-Date.parse(r.lastSeen)<=stays(r.kind,keep))).sort((a,b)=>Date.parse(b.reportedAt)-Date.parse(a.reportedAt)||a.id.localeCompare(b.id));
 const live=r=>r.lastSeen===checked;
 return {current:open.filter(live),earlier:open.filter(r=>!live(r))};
}
const LINKS=[{label:'Waze App (data credit)',url:'https://www.waze.com'},{label:'CHP traffic incidents (live)',url:'https://cad.chp.ca.gov/'},{label:'Caltrans QuickMap',url:'https://quickmap.dot.ca.gov/'}];
/** Null while the comparison is current; else when it last was. A report could then be missing. @param {any} snapshot @returns {{since:number|null}|null} */
export function unheardOld(snapshot,now=Date.now()){
 const at=Date.parse(snapshot?.checks?.waze?.checkedAt??'');
 return !snapshot||fresh(at,COMPARE_MAX_AGE,now)?null:{since:Number.isFinite(at)?at:null};
}
/** @param {any} snapshot @param {number} [keep] how long a report stays after Waze drops it @returns {import("../../command/src/contracts.ts").Concern[]} one record for each report that no public record covers */
export function unheardConcerns(snapshot,now=Date.now(),keep=EARLIER){
 const open=unheardReports(snapshot,now,keep);
 if(!open)return [];
 const failed=key=>!snapshot.checks[key]||!!snapshot.checks[key].error||!fresh(Date.parse(snapshot.checks[key].checkedAt??''),COMPARE_MAX_AGE,now);
 return [...open.current,...open.earlier].map(r=>{
  const id='report:'+r.id,left=!open.current.includes(r),ask=whoToAsk(r),about=ABOUT[r.kind],chp=about.checks.includes('chp'),covered=chpCovers(r);
  const name=`${r.street??(r.city??r.town??'Unnamed road')} ${about.name}`,when=clock(r.reportedAt);
  const call=r.beside?.find(b=>b.by==='chp'),chain=r.beside?.find(b=>b.by==='chains'),distance=b=>b.miles<.1?'At the same spot':`${b.miles} mi away`;
  const compared=call?` CHP has a ${call.what.toLowerCase()} call ${call.miles<.1?'at the same spot':'nearby'}.`:!chp?'':!covered?' City police calls are not public.':failed('chp')?' CHP calls could not be checked.':' No matching CHP call.';
  const reason=`${count(r)} at ${when}.${r.slow?` Traffic ${left?'was':'is'} crawling there too.`:''}${compared}`;
  const row=key=>key==='chp'&&call?{label:'CHP call nearby',value:`${call.what}, ${clock(call.at)}`,note:`${distance(call)}. It may be about the same thing`,hot:true}
   :key==='chains'&&chain?{label:CHECKS.chains,value:chain.what,note:`${distance(chain)}. Caltrans already knows of ice or snow near here`,hot:true}
   :key==='chp'&&!covered?{label:CHECKS.chp,value:'Not on city streets',note:'City police take these calls, and theirs are not public'}
   :failed(key)?{label:CHECKS[key],value:'Could not check',hot:true}:{label:CHECKS[key],value:'None match',note:`Checked ${clock(snapshot.checks[key].checkedAt)}`};
  return {id,kind:'report',group:3,review:false,name,change:reason,time:Date.parse(r.reportedAt),timeLabel:'Reported',quality:'Not confirmed',nextAction:`Ask ${ask}.`,evidence:[],links:LINKS,
   features:[{type:'Feature',id,geometry:{type:'Point',coordinates:[r.lon,r.lat]},properties:{id,name,label:r.street??r.city??r.town??'',kind:'report',report:r.kind,left,minor:!!about.minor,color:'#b9c8ff',hoverText:`${name}\n${reason}${left?`\nNo longer on Waze since about ${clock(r.lastSeen)}. The road may still be bad.`:''}`}}],
   details:[UNHEARD_NOTE,...(about.note?[about.note]:[]),...(about.checks.length?['A match is a record of the same kind of trouble within half a mile (one mile for the Weather Service) and two hours.']:['Command does not compare this kind with other records.']),'Data provided by Waze App. Learn more at Waze.com.'],
   report:{kind:r.kind,minor:!!about.minor,ask,left,members:r.members,headline:`${count(r)} of ${noun(r)} at ${when}, ${r.city?`in ${r.city}`:'outside city limits'}. Not confirmed.${about.note&&r.kind!=='Crashes'?` ${about.note}`:''}`,
    rows:[...(r.slow?[{label:'Traffic there',value:`${r.slow.mph} mph, usually ${r.slow.usual}`,note:'Measured by Waze, so drivers really are slowing',hot:true}]:[]),
     ...(call&&!chp?['chp']:[]).concat(about.checks).map(row),...(r.kind==='Flooding'||r.kind==='Road closed'?[{label:'County road closures',value:'Can’t tell',note:'The public list is out of date',hot:true}]:[]),
     {label:'Rain here, last 24 hours',value:r.rain24===null?'Not available':r.rain24<.05?'Little or none':`About ${r.rain24.toFixed(1)} in`},
     {label:'Still on Waze',value:left?`No, last seen ${clock(r.lastSeen)}`:'Yes',...(left?{note:'That does not mean the road is clear'}:{})}],
    say:{what:`We have a report of ${noun(r)}. It is not confirmed`,where:`${r.street??'A road with no name given'}${r.city?` in ${r.city}`:r.town?` near ${r.town}, outside city limits`:', outside city limits'}. Map point ${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`,
     when:`Reported at ${when}`,source:`${r.members.length>1?`${r.members.length} reports`:'One report'} on Waze.${!chp?'':call?` CHP has a ${call.what.toLowerCase()} call ${call.miles<.1?'at the same spot':`${call.miles} miles away`}.`:covered&&!failed('chp')?' We found no matching CHP call.':' We could not compare it with police calls.'}`},
    sayAsk:'Tell us if you already know about this. If not, please have someone check it when it is safe.'}};
 });
}
