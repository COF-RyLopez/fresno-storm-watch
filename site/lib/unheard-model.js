/** Storm problems people reported that no public dispatch or closure record shows: matching rules, the strict published snapshot, and Command's
 * records. Shared by scripts/collect-unheard.mjs. Rules and limits: docs/unheard-reports.md. */
import {fresh} from './source-health-model.js';
import {chpLabel} from './calls-model.js';
import {validPoint} from './power-geometry.js';

export const UNHEARD_FILE='unheard-latest.json';
export const UNHEARD_SOURCE='Waze for Cities reports compared with CHP, the National Weather Service and Caltrans';
export const UNHEARD_NOTE='Unconfirmed reports from the public. No match in public records does not mean nobody knows.';
export const HOUR=3600_000;
export const KEEP=24*HOUR;
/** A report that has left Waze stays listed this long. People rarely report the same flood twice, and the water outlasts the report. */
export const EARLIER=3*HOUR;
export const MATCH_HOURS=2*HOUR;
export const COMPARE_MAX_AGE=45*60000;
/** Same spot, in miles. NWS rounds its places to about half a mile, so its reports get twice the room. */
export const NEAR={waze:.5,chp:.5,nws:1,caltrans:.5};
export const KINDS=['Flooding','Road closed'];
export const CHECKS={chp:'CHP calls',nws:'Weather Service reports',caltrans:'Caltrans closures'};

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
 chp:(kind,c)=>/^CLOSURE/i.test(c.type)||!!c.category&&c.category!=='Weather on road'&&(kind==='Road closed'||c.category!=='Wires & power'),
 nws:(kind,c)=>(kind==='Flooding'?/flood|debris flow|landslide/i:/flood|debris flow|landslide|wnd dmg|wind damage/i).test(c.type),
 caltrans:(kind,c)=>c.storm||kind==='Road closed'&&c.full,
};
/** @typedef {{by:'chp'|'nws'|'caltrans',what:string,at:string|null}} Known
 *  @typedef {{id:string,members:string[],kind:string,street:string|null,town:string|null,city:string|null,lon:number,lat:number,reportedAt:string,lastSeen:string,rain24:number|null,known:Known|null}} Report */

/** The first public record that already covers a report, or null. Records are near in place and time; a CHP log or a Caltrans closure is live, so it
 *  counts however long ago it was opened.
 * @param {Report} report @param {{chp?:{type:string,category:string|null,point:number[]|null,at:string|null}[]|null,nws?:{type:string,point:number[],at:string}[]|null,caltrans?:{what:string,line:number[][],storm:boolean,full:boolean}[]|null}} records
 * @returns {Known|null} */
export function matchReport(report,{chp=null,nws=null,caltrans=null},now=Date.now()){
 const p=[report.lon,report.lat],from=Date.parse(report.reportedAt)-MATCH_HOURS,to=Date.parse(report.lastSeen)+MATCH_HOURS,within=at=>Date.parse(at)>=from&&Date.parse(at)<=to;
 const call=chp?.find(c=>c.point&&c.at&&Date.parse(c.at)<=to&&SPEAKS.chp(report.kind,c)&&milesTo(p,[c.point])<=NEAR.chp);
 if(call)return {by:'chp',what:chpLabel(call.type).slice(0,60),at:call.at};
 const seen=nws?.find(c=>within(c.at)&&SPEAKS.nws(report.kind,c)&&milesTo(p,[c.point])<=NEAR.nws);
 if(seen)return {by:'nws',what:seen.type.slice(0,60),at:seen.at};
 const shut=now<=to&&caltrans?.find(c=>SPEAKS.caltrans(report.kind,c)&&milesTo(p,c.line)<=NEAR.caltrans);
 return shut?{by:'caltrans',what:shut.what.slice(0,60),at:null}:null;
}

const iso=(v,now)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now+120000;
const REPORT_KEYS='id,members,kind,street,town,city,lon,lat,reportedAt,lastSeen,rain24,known';
const words=v=>v===null||typeof v==='string'&&v.length<=120,hash=v=>/^[0-9a-f]{16}$/.test(v);
/** Exact keys, so nothing about the person who reported can ever be published. */
export function validateUnheard(d,now=Date.now()){
 if(d?.schemaVersion!==1||d.source!==UNHEARD_SOURCE||d.note!==UNHEARD_NOTE||!iso(d.generatedAt,now)||!Array.isArray(d.reports)||d.reports.length>2000)throw new Error('Invalid reports snapshot');
 for(const key of ['waze',...Object.keys(CHECKS)]){const s=d.checks?.[key];if(!s||!(s.checkedAt===null||iso(s.checkedAt,now))||!(s.error===null||typeof s.error==='string')||!s.checkedAt&&!s.error)throw new Error(`Reports ${key} check invalid`);}
 const seen=new Set();
 for(const r of d.reports){
  if(Object.keys(r).join()!==REPORT_KEYS||!hash(r.id)||seen.has(r.id)||!KINDS.includes(r.kind)||!Array.isArray(r.members)||!r.members.length||!r.members.every(hash))throw new Error('Report identity invalid');
  if(!validPoint([r.lon,r.lat])||![r.street,r.town,r.city].every(words)||!iso(r.reportedAt,now)||!iso(r.lastSeen,now)||!(r.rain24===null||Number.isFinite(r.rain24)&&r.rain24>=0))throw new Error('Report fields invalid');
  if(r.known!==null&&(Object.keys(r.known).join()!=='by,what,at'||!CHECKS[r.known.by]||!words(r.known.what)||!(r.known.at===null||iso(r.known.at,now))))throw new Error('Report match invalid');
  seen.add(r.id);
 }
 return d;
}

const clock=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'}).format(new Date(t));
const HIGHWAY=/^(?:CA|SR|I|US|State Route|State Hwy)[- ]?\d+/i;
/** Who looks after the road. A highway is Caltrans even inside a city. @param {Report} r */
export const whoToAsk=r=>r.street&&HIGHWAY.test(r.street)?'Caltrans':r.city?`City of ${r.city}`:'County Roads';
/** CHP takes calls on highways and outside the cities. On a city street, nothing in its log means nothing. @param {Report} r */
const chpCovers=r=>!r.city||whoToAsk(r)==='Caltrans';
const noun=r=>r.kind==='Flooding'?'flooding':'a closed road';
const count=r=>r.members.length>1?`${r.members.length} Waze reports`:'One Waze report';

/** Reports to look at now, newest first. Null when the comparison is missing or too old to say anything.
 * @param {any} snapshot @returns {{current:Report[],earlier:Report[]}|null} */
export function unheardReports(snapshot,now=Date.now()){
 if(!snapshot||!fresh(Date.parse(snapshot.checks.waze.checkedAt??''),COMPARE_MAX_AGE,now))return null;
 const open=snapshot.reports.filter(r=>!r.known&&now-Date.parse(r.lastSeen)<=EARLIER).sort((a,b)=>Date.parse(b.reportedAt)-Date.parse(a.reportedAt)||a.id.localeCompare(b.id));
 const live=r=>r.lastSeen===snapshot.checks.waze.checkedAt;
 return {current:open.filter(live),earlier:open.filter(r=>!live(r))};
}
const LINKS=[{label:'Waze App (data credit)',url:'https://www.waze.com'},{label:'CHP traffic incidents (live)',url:'https://cad.chp.ca.gov/'},{label:'Caltrans QuickMap',url:'https://quickmap.dot.ca.gov/'}];
/** Null while the comparison is current; else when it last was. A report could then be missing. @param {any} snapshot @returns {{since:number|null}|null} */
export function unheardOld(snapshot,now=Date.now()){
 const at=Date.parse(snapshot?.checks?.waze?.checkedAt??'');
 return !snapshot||fresh(at,COMPARE_MAX_AGE,now)?null:{since:Number.isFinite(at)?at:null};
}
/** @param {any} snapshot @returns {import("../../command/src/contracts.ts").Concern[]} one record for each report that no public record covers */
export function unheardConcerns(snapshot,now=Date.now()){
 const open=unheardReports(snapshot,now);
 if(!open)return [];
 const failed=key=>!!snapshot.checks[key].error||!fresh(Date.parse(snapshot.checks[key].checkedAt??''),COMPARE_MAX_AGE,now);
 return [...open.current,...open.earlier].map(r=>{
  const id='report:'+r.id,left=!open.current.includes(r),ask=whoToAsk(r),covered=chpCovers(r);
  const name=`${r.street??(r.city??r.town??'Unnamed road')} ${r.kind==='Flooding'?'flooding':'closed'}`,when=clock(r.reportedAt);
  const reason=`${count(r)} at ${when}. ${!covered?'City police calls are not public.':failed('chp')?'CHP calls could not be checked.':'No matching CHP call.'}`;
  const row=key=>key==='chp'&&!covered?{label:CHECKS.chp,value:'Not on city streets',note:'City police take these calls, and theirs are not public'}
   :failed(key)?{label:CHECKS[key],value:'Could not check',hot:true}:{label:CHECKS[key],value:'None match',note:`Checked ${clock(snapshot.checks[key].checkedAt)}`};
  return {id,kind:'report',group:3,review:false,name,change:reason,time:Date.parse(r.reportedAt),timeLabel:'Reported',quality:'Not confirmed',nextAction:`Ask ${ask}.`,evidence:[],links:LINKS,
   features:[{type:'Feature',id,geometry:{type:'Point',coordinates:[r.lon,r.lat]},properties:{id,name,label:r.street??r.city??r.town??'',kind:'report',report:r.kind,left,color:'#b9c8ff',hoverText:`${name}\n${reason}${left?`\nNo longer on Waze since about ${clock(r.lastSeen)}. The road may still be bad.`:''}`}}],
   details:[UNHEARD_NOTE,'A match is a record of the same kind of trouble within half a mile (one mile for the Weather Service) and two hours.','Data provided by Waze App. Learn more at Waze.com.'],
   report:{kind:r.kind,ask,left,members:r.members,headline:`${count(r)} of ${noun(r)} at ${when}, ${r.city?`in ${r.city}`:'outside city limits'}. Not confirmed.`,
    rows:[...['chp','nws','caltrans'].map(row),{label:'County road closures',value:'Can’t tell',note:'The public list is out of date',hot:true},
     {label:'Rain here, last 24 hours',value:r.rain24===null?'Not available':r.rain24<.05?'Little or none':`About ${r.rain24.toFixed(1)} in`},
     {label:'Still on Waze',value:left?`No, last seen ${clock(r.lastSeen)}`:'Yes',...(left?{note:'That does not mean the road is clear'}:{})}],
    say:{what:`We have a report of ${noun(r)}. It is not confirmed`,where:`${r.street??'A road with no name given'}${r.city?` in ${r.city}`:r.town?` near ${r.town}, outside city limits`:', outside city limits'}. Map point ${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`,
     when:`Reported at ${when}`,source:`${r.members.length>1?`${r.members.length} reports`:'One report'} on Waze. ${covered&&!failed('chp')?'We found no matching CHP call.':'We could not compare it with police calls.'}`},
    sayAsk:'Tell us if you already know about this. If not, please have someone check it when it is safe.'}};
 });
}
