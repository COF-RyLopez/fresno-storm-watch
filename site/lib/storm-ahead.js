/** What the opening screen says about an inbound storm: the official alerts that make it up, WPC's flash flood outlook and
 *  the forecaster's own key messages. Rules: the storm window comes only from NWS warnings and watches, never from a model;
 *  a day that could not be checked is never shown as no risk; NWS text is quoted, not reworded. */
import {category} from './model.js';
import {alertStage,rankAlerts} from './alert-list.js';
import {shortTime} from './weather-answers.js';
import {briefingLayerTime} from './briefing-layer-model.js';
import {SERVICES,countyRings,json} from './week-ahead.js';
const HOUR=3600000,DAY=24*HOUR,ZONE='America/Los_Angeles';
/** Fog, heat, freeze and air quality alerts stay in the list; they are not a storm. */
const STORM=/\b(?:flood|hydrologic|high wind|extreme wind|wind advisory|winter|storm|snow|blizzard|ice|tornado|thunderstorm|debris flow|avalanche)\b/i;
const WIND=/\b(?:wind (?:advisory|watch|warning)|blizzard|tornado)\b/i;
const dated=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,month:'short',day:'numeric',hour:'numeric'});
const at=(time,now)=>Math.abs(time-now)<6*DAY?shortTime(time,now):dated.format(time);

/** The next storm in the official warnings and watches: alerts less than a day apart are one storm. Null when there is none.
 *  @param {any[]} concerns alertConcerns() rows @param {number} [now] */
export function stormAhead(concerns,now=Date.now()){
 const span=c=>({c,start:c.alertTiming?.start??now,end:c.alertTiming?.end??null});
 const rows=concerns.filter(c=>c.kind==='alert'&&STORM.test(c.name)&&['Warning','Watch'].includes(category(c.name))).map(span)
  .filter(r=>r.end===null||r.end>now).sort((a,b)=>a.start-b.start);
 if(!rows.length)return null;
 const storm=[rows[0]];let end=rows[0].end;
 for(const r of rows.slice(1)){if(end!==null&&r.start>end+DAY)break;storm.push(r);end=end===null||r.end===null?null:Math.max(end,r.end);}
 const start=Math.min(...storm.map(r=>r.start)),active=start<=now,alerts=rankAlerts(storm.map(r=>r.c),now);
 const wind=rankAlerts(concerns.filter(c=>c.kind==='alert'&&WIND.test(c.name)&&!(c.alertTiming?.end<=now)),now)[0];
 return {active,start,end,open:alerts[0].id,names:[...new Set(alerts.map(c=>c.name))],
  title:active?'Storm alerts in effect':'Storm ahead',
  when:active?end===null?'':`until ${at(end,now)}`:`${at(start,now).replace(/^(?=\d)/,'Today ')}${end===null?', no end time given':` to ${at(end,now)}`}`,
  wind:wind?`${wind.name}${alertStage(wind,now)==='inbound'?` from ${at(wind.alertTiming.start,now)}`:''}`:null};
}

export const FLOOD_LEVELS=Object.freeze(['Marginal','Slight','Moderate','High']);
const weekday=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'short'}),dayKey=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE});
/** One day's Excessive Rainfall Outlook: the highest level touching the county, or level null when no area does. */
export function floodDay(body,now=Date.now()){
 if(!Array.isArray(body?.features)||body.exceededTransferLimit)throw Error('Incomplete response');
 const rows=body.features.map(({attributes:a})=>{
  const m=/^(\w+) \((At Least \d+%)\)$/i.exec(a.outlook),rank=m?FLOOD_LEVELS.indexOf(m[1]):-1;
  return {rank,chance:m?.[2].toLowerCase(),start:briefingLayerTime(a.start_time),end:briefingLayerTime(a.end_time),issued:briefingLayerTime(a.issue_time)};
 });
 if(rows.some(r=>r.rank<0||r.start===null||r.end===null||r.issued===null))throw Error('Source categories or times changed');
 if(!rows.length)return null;
 const top=rows.reduce((a,b)=>b.rank>a.rank?b:a);
 if(top.end<=now||now-top.issued>36*HOUR)throw Error('Outlook is out of date');
 return {...top,level:FLOOD_LEVELS[top.rank],day:weekday.format(top.start),key:dayKey.format(top.start)};
}
/** @param {PromiseSettledResult<any>[]} found days 1 to 5 @returns the days with a level, in order, and how many could not be checked */
export function floodOutlook(found){
 const days=new Map();
 for(const f of found){
  if(f.status!=='fulfilled'||!f.value)continue;
  // Just after an update two layers can briefly hold the same day: keep the newer issue.
  const d=f.value,known=days.get(d.key);
  if(!known||d.issued>known.issued||d.issued===known.issued&&d.rank>known.rank)days.set(d.key,d);
 }
 return {days:[...days.values()].sort((a,b)=>a.start-b.start),missing:found.filter(f=>f.status!=='fulfilled').length};
}
/** @param {ReturnType<typeof floodOutlook>|null} outlook */
export function floodLine(outlook){
 if(!outlook)return 'Flash flood outlook: checking…';
 const {days,missing}=outlook,gap=missing?`${missing} of 5 days could not be checked`:'';
 if(!days.length)return `Flash flood outlook: ${gap||'no area marked in the county, next 5 days'}`;
 return `Flash flood outlook: ${days.map(d=>`${d.day} ${d.level.toLowerCase()}`).join(', ')}${gap?` (${gap})`:''}`;
}
/** One short line for the map: the highest days, with the outlook's own chance. Every day, and the ones that failed, are listed beside the key messages. */
export function floodPeak(outlook){
 if(!outlook)return '';
 const {days,missing}=outlook;
 if(!days.length)return missing?'Flash flood outlook could not be fully checked':'';
 const rank=Math.max(...days.map(d=>d.rank)),top=days.filter(d=>d.rank===rank),names=top.map(d=>d.day);
 // A day that was not read could be the worst one, so the highest that was read is never given as the risk.
 if(missing)return `Flash flood risk not fully checked (${missing} of 5 days missing). Highest read: ${names.join(', ')} ${top[0].level.toLowerCase()}`;
 // Days that share the highest level are all named: "Wed to Fri" only when none is skipped.
 const run=top.length>2&&top.every((d,i)=>!i||d.start-top[i-1].start<=25*HOUR);
 const when=run?`${names[0]} to ${names.at(-1)}`:names.length>1?`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`:names[0];
 return `Flash flood risk ${when}: ${top[0].level.toLowerCase()}, ${top[0].chance.replace(/^at least (\d+%)$/,'$1 or more')} in places`;
}
/** Slight or higher is worth a line of its own when no storm alert is out yet. */
export const floodNotable=outlook=>!!outlook?.days.some(d=>d.rank>=1);
const RETRY_WAIT=1500;
/** @param {AbortSignal} signal @param {Promise<any>} county outline geometry */
export async function loadFloodOutlook(signal,county,{wait=RETRY_WAIT}={}){
 const geometry=JSON.stringify(countyRings(await county));
 // NOAA's service drops requests now and then in a storm, so a day that failed is asked for twice more.
 const again=async read=>{for(let tries=0;;tries++)try{return await read();}catch(error){if(tries===2||signal?.aborted)throw error;await new Promise(done=>setTimeout(done,wait*(tries+1)));}};
 return floodOutlook(await Promise.allSettled([0,1,2,3,4].map(layer=>again(async()=>floodDay(await json(`${SERVICES}hazards/wpc_precip_hazards/MapServer/${layer}/query`,signal,
  {method:'POST',body:new URLSearchParams({where:'1=1',geometry,geometryType:'esriGeometryPolygon',inSR:'4326',spatialRel:'esriSpatialRelIntersects',
   outFields:'outlook,start_time,end_time,issue_time',returnGeometry:'false',f:'json'})}))))));
}

/** The numbered key messages of an Area Forecast Discussion, word for word with its line breaks undone. Empty when it has none. */
export function keyMessages(text){
 const section=/^\.KEY MESSAGES\b[ .]*\n([\s\S]*?)(?=^&&|^\.[A-Z]|^\$\$)/m.exec(String(text??'').replace(/\r/g,''))?.[1];
 if(!section)return [];
 const numbered=/^\s*\d+[.)]\s/m.test(section);
 return section.split(numbered?/^\s*\d+[.)]\s+/m:/\n\s*\n/).map(s=>s.replace(/^\s*[-*]\s+/,'').replace(/\s+/g,' ').trim()).filter(Boolean);
}
const API='https://api.weather.gov/products';
/** Early-morning updates often leave the key messages out, so look back through the last day. `newest` is the latest issue. */
export async function loadKeyMessages(signal,now=Date.now()){
 const list=(await json(`${API}/types/AFD/locations/HNX`,signal))['@graph'];
 if(!Array.isArray(list))throw Error('Discussion list changed');
 const recent=list.map(p=>({id:p.id,issued:Date.parse(p.issuanceTime)})).filter(p=>/^[\w-]+$/.test(p.id)&&now-p.issued<=DAY).sort((a,b)=>b.issued-a.issued).slice(0,5);
 if(!recent.length)throw Error('No recent discussion');
 for(const p of recent){
  const messages=keyMessages((await json(`${API}/${p.id}`,signal)).productText);
  if(messages.length)return {messages,issued:p.issued,newest:recent[0].issued};
 }
 return {messages:[],issued:null,newest:recent[0].issued};
}
