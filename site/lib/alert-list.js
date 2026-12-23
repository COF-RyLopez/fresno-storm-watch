import {shortTime} from './weather-answers.js';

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
export function alertWhere(concern){
 const zones=concern.alertZones||[],known=[...FRESNO_ZONES].filter(([id])=>zones.includes(id)).map(([,name])=>name);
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
