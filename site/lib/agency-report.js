/** A short "what to watch" email for each agency an area names: what, when, why them, what the EOC needs from them, and a link back to
 *  the area. Pure: the page passes in what it already shows, and a person reads and sends it. docs/agency-reports.md has the rules. */
import {alertWhen} from './alert-list.js';

const ZONE='America/Los_Angeles';
const format=(options,ms)=>new Intl.DateTimeFormat('en-US',{timeZone:ZONE,...options}).format(ms);
const DAY={weekday:'short',month:'short',day:'numeric'};
/** Mail apps on Windows cut a longer link off, some without saying so. */
export const MAILTO_LIMIT=2000;

/** Who a report can go to: everyone the area names, then any city it reaches that is not already there. Not the County OES, which runs
 *  the EOC that sends it. @param {any} area WatchArea @param {any} contacts water-contacts.json */
export function reportRecipients(area,contacts){
 if(!contacts)return [];
 const own=contacts.agencies.county.name,list=area.who.bringIn.filter(b=>b.name!==own);
 const cities=area.who.cities.filter(c=>!list.some(b=>b.name==='City of '+c.name))
  .map(c=>({name:'City of '+c.name,short:c.name,role:c.role,asks:contacts.cityAsks}));
 return [...list,...cities].map(({name,short,role,asks})=>({name,short,role,asks:[...(asks??[]),contacts.contactAsk]}));
}
/** The app's own address for one record, without anything else in the page's address (a sign-in code, a test switch). */
export const areaLink=(id,href)=>{const url=new URL(href);return `${url.origin}${url.pathname}#/watch?${new URLSearchParams({place:id})}`;};

/** @param {{area:any,to:{name:string,role:string},asks:string[],from?:string,alerts?:any[],alertsMissing?:boolean,contacts:any,href:string}} input
 *  @returns {{subject:string,body:string}} */
export function agencyReport({area,to,asks,from='',alerts=[],alertsMissing=false,contacts,href},now=Date.now()){
 const eoc=contacts.agencies.county,today=format(DAY,now),bullets=list=>list.map(line=>'- '+line);
 const running=alerts.filter(a=>a.alertTiming?.end==null||a.alertTiming.end>now);
 const watch=[area.headline,...(area.rows??[]).map(r=>`${r.label}: ${r.value}${r.note?` (${r.note})`:''}`),
  ...running.map(a=>`NWS ${a.name}: ${alertWhen(a,now)}`),
  ...(alertsMissing?['The latest NWS alert check is missing or failed. Check weather.gov for alerts.']:[])];
 const needs=asks.map(a=>a.trim()).filter(Boolean);
 return {subject:`${area.name}: what to watch, ${today}`,body:[
  `To: ${to.name}`,`From: Fresno County EOC${from.trim()?`, ${from.trim()}`:''}`,`As of ${today}, ${format({hour:'numeric',minute:'2-digit'},now)} Pacific`,'',
  `WHAT TO WATCH: ${area.name}`,...bullets(watch),'',
  'WHY YOU',...bullets([to.role]),'',
  ...(needs.length?['WHAT WE NEED FROM YOU',...bullets(needs),'']:[]),
  'SEE THE LATEST',areaLink(area.id,href),'',
  `Reply to this email, or call ${eoc.name} at ${eoc.phone}${eoc.afterHours?` (after hours ${eoc.afterHours})`:''}.`,'',
  // A bare hour is today's in the app; an email may be read tomorrow.
  `Times without a day are for ${today}. ${area.source??area.quality??''} Forecasts change, so check the link before acting.`.replace(/ {2,}/g,' '),
 ].join('\n')};
}
/** Opens the reader's own mail app with everything but the address filled in. Null when it is too long to arrive whole. */
export function mailLink({subject,body}){
 const url=`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g,'\r\n'))}`;
 return url.length<=MAILTO_LIMIT?url:null;
}
