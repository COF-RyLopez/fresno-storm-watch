import {shortTime} from './weather-answers.js';
import {CATEGORIES,category} from './model.js';
export {nwsAlertColor} from './nws-alert-colors.js';

/** NWS public forecast zones that touch Fresno County, from the NWS zone-county correlation file bp16ap26.dbx
 *  (https://www.weather.gov/gis/ZoneCounty), those mostly inside the county first. A warning usually also names zones in
 *  other counties; those stay in Details. */
export const FRESNO_ZONES=new Map([
 ['CAZ307','Fresno-Clovis'],['CAZ306','Caruthers - San Joaquin - Selma'],['CAZ304','Coalinga - Avenal'],
 ['CAZ305','West Side of Fresno and Kings Counties'],['CAZ319','Fresno-Tulare Foothills'],['CAZ320','Fresno-Tulare Lower Sierra'],
 ['CAZ327','Kaiser to Rodgers Ridge'],['CAZ328','Kings Canyon NP'],['CAZ329','Grant Grove Area'],['CAZ326','Upper San Joaquin River'],
 ['CAZ325','San Joaquin River Canyon'],['CAZ300','West Side Mountains north of 198'],['CAZ308','West Side Mountains South of 198'],
 ['CAZ302','Merced - Madera - Mendota'],['CAZ301','Los Banos - Dos Palos'],['CAZ312','Visalia - Porterville - Reedley'],['CAZ311','Hanford - Corcoran - Lemoore'],
]);
const NAMED=2;

/** Fresno County places in the alert. Falls back to the words NWS sent when the alert carries no zone we know (county or
 *  polygon warnings, or a renumbered zone), so an area is never dropped silently. */
const fresnoPlaces=concern=>[...FRESNO_ZONES].filter(([id])=>(concern.alertZones||[]).includes(id)).map(([,name])=>name);
export function alertWhere(concern){
 const known=fresnoPlaces(concern);
 if(!known.length)return concern.alertArea||'Area not supplied';
 const more=known.length-NAMED;
 return known.slice(0,NAMED).join(', ')+(more>0?` and ${more} more area${more===1?'':'s'}`:'');
}

const WEEK=6*24*3600000,dated=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',hour:'numeric'});
const at=(time,now)=>Math.abs(time-now)<WEEK?shortTime(time,now):dated.format(time);
export function alertWhen(concern,now=Date.now()){
 const {start=null,end=null}=concern.alertTiming||{};
 if(end!==null&&end<=now)return `Stated end ${at(end,now)} has passed`;
 if(start!==null&&start>now){
  if(end===null)return `From ${at(start,now)}, no end time given`;
  const [a,b]=[at(start,now),at(end,now)],day=a.match(/^[A-Z][a-z]{2} (?=\d+(?::\d+)? [AP]M$)/)?.[0];
  return `${a} – ${day&&b.startsWith(day)?b.slice(day.length):b}`;
 }
 return end===null?'In effect, no end time given':`Now until ${at(end,now)}`;
}

/** The first sentence of an NWS text, word for word, and the second too when the first says little ("Heavy snow expected."). */
function opening(text){
 const parts=[];let from=0;
 for(const m of text.matchAll(/[.!?](?=\s+[A-Z0-9])/g)){
  if(/\b(?:U\.S|[ap]\.m|St|Mt|No|Hwy|Rd)$/i.test(text.slice(from,m.index)))continue;
  parts.push(text.slice(from,m.index+1).trim());from=m.index+1;
  if(parts.length===2)break;
 }
 if(parts.length<2)parts.push(text.slice(from).trim());
 return parts[0].length<45&&!/\d/.test(parts[0])?parts.slice(0,2).join(' ').trim():parts[0];
}
const INCHES=12;
/** The biggest snow depth and strongest gust in an NWS alert's WHAT, with the height NWS ties each to. A number is taken only where the
 *  sentence says plainly what it is; anything else is left out here and stays in the NWS text.
 *  @returns {{label:'Snow'|'Gusts',value:string,where:string|null,number:number}[]} */
export function alertAmounts(concern){
 const text=concern.guidance?.what||'',out=[],above=rest=>{const m=/^[^.;\d]{0,24}\babove ([\d,]{4,6}) feet/i.exec(rest);return m?`above ${m[1]} feet`:null;};
 let snow=null,gust=null;
 // "Over 100 mph" and "6 feet or more" are not "up to".
 const most=(sentence,m)=>/\b(?:over|exceeding|excess of|greater than|more than)\s+$/i.test(sentence.slice(0,m.index))?'Over':/^\s+or (?:more|greater|higher)\b/i.test(sentence.slice(m.index+m[0].length))?'At least':'Up to';
 for(const sentence of text.split(/(?<=[.;])\s+(?=[A-Z])/)){
  // "6,000 feet" is a height, not a depth: heights have a comma and depths do not reach three figures.
  if(/\bsnow\b/i.test(sentence)&&/accumulat|\binches\b|\bfeet of\b/i.test(sentence))for(const m of sentence.matchAll(/(?<![\d,.])(?:(\d{1,2}(?:\.\d)?) (?:to|and) )?(\d{1,2}(?:\.\d)?) (feet|foot|inch(?:es)?)\b/gi)){
   if(/^ of (?:rain|water|liquid)/i.test(sentence.slice(m.index+m[0].length)))continue;
   const inches=Number(m[2])*(/^f/i.test(m[3])?INCHES:1);
   if(!snow||inches>snow.number)snow={label:'Snow',value:`${most(sentence,m)} ${m[2]} ${/^f/i.test(m[3])?'ft':'in'}`,where:above(sentence.slice(m.index+m[0].length)),number:inches};
  }
  const from=sentence.search(/\bgust/i);
  if(from>=0)for(const m of sentence.matchAll(/(?<!\d)(\d{2,3}) mph\b/gi)){
   if(m.index<from)continue;
   const mph=Number(m[1]);
   if(!gust||mph>gust.number)gust={label:'Gusts',value:`${most(sentence,m)} ${mph} mph`,where:above(sentence.slice(m.index+m[0].length)),number:mph};
  }
 }
 if(snow)out.push(snow);if(gust)out.push(gust);
 return out;
}
/** The amounts as one short line for the opening screen, from the most serious alert in effect or coming that gives any. '' when none does. */
export function amountsLine(concerns,now=Date.now()){
 for(const c of rankAlerts(concerns.filter(c=>c.kind==='alert'&&!(c.alertTiming?.end<=now)),now)){
  const a=alertAmounts(c);
  if(!a.length)continue;
  const where=[...new Set(a.map(x=>x.where))];
  return `${c.name}: ${a.map(x=>x.label==='Snow'?`${x.value.toLowerCase()} of snow`:`gusts ${x.value.toLowerCase()}`).join(', ')}${where.length===1&&where[0]?` ${where[0]}`:''}`;
 }
 return '';
}
/** The few facts that open an alert's Details; the full NWS text waits behind them. Every value is NWS's own wording or a
 *  time or place from the alert. Null when there is no guidance to open with.
 *  @returns {{title:string,headline:string,rows:{label:string,value:string,note:string|null}[]}|null} */
export function alertGlance(concern,now=Date.now()){
 const g=concern.guidance;if(concern.kind!=='alert'||!g)return null;
 const when=alertWhen(concern,now),known=fresnoPlaces(concern),places=known.length?known:(concern.alertArea||'').split(';').map(p=>p.trim()).filter(Boolean),more=places.length-1;
 const until=/^(?:Now until |In effect, )(.+)$/.exec(when),travel=/\btravel (?:could|will|may|is expected to) (?:be|become) ([^.,;]{3,48})[.,;]/i.exec(g.impacts||'');
 const upper=text=>text[0].toUpperCase()+text.slice(1),row=(label,value,note=null)=>({label,value,note});
 return {title:concern.name,headline:opening(g.what||concern.name),rows:[
  // A warning's damage threat is the most urgent thing in it.
  ...(g.tags||[]).map(t=>row(t.label,upper(t.value.toLowerCase()))),
  ...alertAmounts(concern).map(a=>row(a.label,a.value,a.where&&upper(a.where))),
  until?row('In effect',when.startsWith('Now')?`Until ${until[1]}`:upper(until[1])):row('When',when),
  row('Where',places[0]||'Area not supplied',more>0?`and ${more} more area${more===1?'':'s'}`:null),
  ...(travel?[row('Travel',upper(travel[1]))]:[]),
 ]};
}

/** 'now' while in effect or when NWS gave no start, 'inbound' before the start. */
export const alertStage=(concern,now=Date.now())=>concern.alertTiming?.start>now?'inbound':'now';
/** Alerts in effect first, then inbound; within each, warnings, watches, advisories, then others; then whichever starts
 *  first. Only alerts move, and only among the places alerts already held. */
export function rankAlerts(rows,now=Date.now()){
 const key=c=>[alertStage(c,now)==='now'?0:1,CATEGORIES[category(c.name)].order,c.alertTiming?.start??0];
 const sorted=rows.filter(r=>r.kind==='alert').map(c=>({c,k:key(c)})).sort((a,b)=>a.k[0]-b.k[0]||a.k[1]-b.k[1]||a.k[2]-b.k[2]||String(a.c.id).localeCompare(String(b.c.id)));
 let i=0;
 return rows.map(r=>r.kind==='alert'?sorted[i++].c:r);
}

/** Alerts with the same name share one card. Every alert keeps its own line, so nothing is merged, hidden or miscounted.
 *  Other concerns pass through in the order given; a card sits where its first alert was. */
export function groupAlerts(rows){
 const cards=new Map(),out=[];
 for(const row of rows){
  if(row.kind!=='alert'){out.push([row]);continue;}
  const card=cards.get(row.name);
  if(card)card.push(row);else{const next=[row];cards.set(row.name,next);out.push(next);}
 }
 return out;
}

/** NWS's own order for its hazard map (weather.gov/help-map, read 2026-12-29), leaving out marine, coastal, tropical and
 *  volcano products. It decides which alert the header names, and nothing else. */
const PRIORITY=['Tornado Warning','Extreme Wind Warning','Severe Thunderstorm Warning','Flash Flood Warning','Flash Flood Statement','Severe Weather Statement',
 'Shelter In Place Warning','Evacuation Immediate','Civil Danger Warning','Nuclear Power Plant Warning','Radiological Hazard Warning','Hazardous Materials Warning','Fire Warning','Civil Emergency Message','Law Enforcement Warning',
 'Blizzard Warning','Snow Squall Warning','Ice Storm Warning','Winter Storm Warning','Dust Storm Warning','Blowing Dust Warning','High Wind Warning','Avalanche Warning','Earthquake Warning','Flood Warning','Extreme Heat Warning',
 'Tornado Watch','Severe Thunderstorm Watch','Flash Flood Watch','Flood Statement','Extreme Cold Warning','Freeze Warning','Red Flag Warning',
 'Winter Weather Advisory','Avalanche Advisory','Cold Weather Advisory','Heat Advisory','Flood Advisory','Dense Fog Advisory','Dense Smoke Advisory','Dust Advisory','Blowing Dust Advisory','Wind Advisory','Frost Advisory','Freezing Fog Advisory',
 'Local Area Emergency','Winter Storm Watch','Avalanche Watch','Flood Watch','High Wind Watch','Extreme Heat Watch','Extreme Cold Watch','Freeze Watch','Fire Weather Watch',
 '911 Telephone Outage','Special Weather Statement','Air Quality Alert','Air Stagnation Advisory','Hydrologic Outlook'].map(n=>n.toLowerCase());
/** Immediate threats to life, whatever word they end in. */
const IMMEDIATE=PRIORITY.indexOf('law enforcement warning');
/** The most serious alert: immediate threats, then warnings, watches and advisories, each in NWS's order, then the earliest
 *  start. Its map order alone would put a fog advisory above a Flood Watch. An alert NWS does not list comes last in its group. */
export function worstAlert(alerts){
 const key=a=>{const i=PRIORITY.indexOf(String(a.name).trim().toLowerCase()),at=i<0?PRIORITY.length:i;return [at<=IMMEDIATE?-1:CATEGORIES[category(a.name)].order,at,a.alertTiming?.start??0];};
 return alerts.map(a=>({a,k:key(a)})).sort((x,y)=>x.k[0]-y.k[0]||x.k[1]-y.k[1]||x.k[2]-y.k[2])[0]?.a??null;
}
