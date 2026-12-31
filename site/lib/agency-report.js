/** A short "what to watch" email for each agency an area names: what the EOC needs from them and by when, what we are
 *  seeing at the place they look after, and a link back to the area. Pure: the page passes in what it already shows, and a person reads and sends it. docs/agency-reports.md has the rules. */
import {alertWhen} from './alert-list.js';
import {CITIES} from './city-model.js';

const ZONE='America/Los_Angeles';
const format=(options,ms)=>new Intl.DateTimeFormat('en-US',{timeZone:ZONE,...options}).format(ms);
const DAY={weekday:'short',month:'short',day:'numeric'};
/** Mail apps on Windows cut a longer link off, some without saying so. */
export const MAILTO_LIMIT=2000;

const HOUR=3600000,when=ms=>`${format({weekday:'short'},ms)} ${format({hour:'numeric',minute:'2-digit'},ms).replace(':00','')}`;

/** Who a report can go to: everyone the area names, then any city it reaches that is not already there. Not the County OES, which runs
 *  the EOC that sends it. `spot` is the place each one looks after, or null for the area itself. `city` is a city's record id, or null.
 *  @param {any} area WatchArea @param {any} contacts water-contacts.json */
export function reportRecipients(area,contacts){
 if(!contacts)return [];
 const own=contacts.agencies.county.name,list=area.who.bringIn.filter(b=>b.name!==own);
 const citySpot=c=>{const at=CITIES.find(x=>x.id===c?.id)?.at;return at?{name:c.name,at,gauge:c.gauge}:null;};
 const cities=area.who.cities.filter(c=>!list.some(b=>b.name==='City of '+c.name))
  .map(c=>({name:'City of '+c.name,short:c.name,role:c.role,asks:contacts.cityAsks,spot:citySpot(c)}));
 return [...list,...cities].map(({name,short,role,asks,spot})=>({name,short,role,asks:[...(asks??[]),contacts.contactAsk],
  spot:spot??citySpot(area.who.cities.find(c=>'City of '+c.name===name)),city:CITIES.find(c=>'City of '+c.name===name)?.id??null}));
}
/** When answers are needed: before the limit is passed, or now if it already is. The EOC can type over it. */
export const replyBy=(area,now=Date.now())=>area.time>now+HOUR?`before ${when(area.time)}`:'as soon as you can';
/** What the forecast says at the agency's own place: the creek point nearest it, when that is not the area's own, and its rain.
 * @param {{spot:any,area:any,title?:string|null,level?:any,rain?:any}} input @returns {string[]} */
export function spotLines({spot,area,title=null,level=null,rain=null},now=Date.now()){
 const lines=[],ahead=(level?.forecast??[]).filter(p=>p.time>now&&Number.isFinite(p.value));
 if(spot?.gauge&&spot.gauge!==area.key&&ahead.length){const top=ahead.reduce((a,b)=>b.value>a.value?b:a);
  lines.push(`${title}: forecast high ${top.value.toFixed(1)} ${level.units}, ${when(top.time)}${level.flow?`, about ${Math.round(level.flow).toLocaleString('en-US')} cubic feet per second`:''}.${level.stage?'':' No flood level is published there.'}`);}
 const blocks=rain?.blocks;
 if(blocks?.length&&blocks.every(b=>Number.isFinite(b.value))){const total=blocks.reduce((s,b)=>s+b.value,0),top=blocks.reduce((a,b)=>b.value>a.value?b:a);
  lines.push(`Rain at ${spot?.name??area.name}: ${total<.05?'little or none':`about ${total.toFixed(1)} in`} by ${when(blocks.at(-1).end)}${area.id.startsWith('burn-scar:')?' (snow counted as water)':''}${total<.05?'':`, heaviest ${when(top.start)} to ${when(top.end).replace(when(top.start).slice(0,4),'')}`}.`);}
 return lines;
}
/** The app's own address for one record, without anything else in the page's address (a sign-in code, a test switch). */
export const areaLink=(id,href)=>{const url=new URL(href);return `${url.origin}${url.pathname}#/watch?${new URLSearchParams({place:id})}`;};

/** The ask comes first: a busy reader may stop there.
 *  `alerts` come from alertsFor() in watch-areas.js, each with a note on how sure the match is.
 *  @param {{area:any,to:{name:string,short:string,role:string},asks:string[],by?:string,lines?:string[],from?:string,alerts?:any[],alertsMissing?:boolean,contacts:any,href:string}} input
 *  @returns {{subject:string,body:string}} */
export function agencyReport({area,to,asks,by='',lines=[],from='',alerts=[],alertsMissing=false,contacts,href},now=Date.now()){
 const eoc=contacts.agencies.county,today=format(DAY,now),needs=asks.map(a=>a.trim()).filter(Boolean),due=by.trim();
 const running=alerts.filter(a=>a.alertTiming?.end==null||a.alertTiming.end>now);
 const seeing=[`${area.name}: ${area.headline}`,...(area.official?[area.official]:[]),...lines,...running.map(a=>`NWS ${a.name}: ${alertWhen(a,now)}${a.note?`. ${a.note}`:''}`),
  ...(alertsMissing?['The latest NWS alert check is missing or failed. Check weather.gov for alerts.']:[])];
 return {subject:`${area.name}: ${needs.length?`what we need from ${to.short}`:'what we are seeing'}, ${today}`,body:[
  `To: ${to.name}`,`From: Fresno County EOC${from.trim()?`, ${from.trim()}`:''}`,`As of ${today}, ${format({hour:'numeric',minute:'2-digit'},now)} Pacific`,'',
  ...(needs.length?[`WHAT WE NEED FROM YOU${due?`, ${due}`:''}`,...needs.map((n,i)=>`${i+1}. ${n}`),'']:[]),
  'WHAT WE ARE SEEING',...seeing.map(l=>'- '+l),'',
  `Why you: ${to.role}.`,'',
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
