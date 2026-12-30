/** What got worse since this device last looked: NWS alerts, creek and river forecasts, burn scar levels and NWS rain. Pure: no map, no page,
 *  no storage. docs/forecast-changes.md has the rules and why each was chosen. A drop is never a change here: a creek that falls below its
 *  stage in one forecast stays on the list (heldCreeks) until the next one agrees. */
import {FRESNO_ZONES} from './alert-list.js';
import {datesAhead,dayLevels,forecastOverdue} from './burn-scar-watch.js';
import {gaugeName,LEVELS,placeTime} from './watch-areas.js';
import {shortPlace,shortTime} from './weather-answers.js';

const MINUTE=60000,HOUR=3600000,DAY=24*HOUR;
/** A place opened longer ago than this is compared with yesterday, as on a new device. */
export const SEEN_MAX=3*DAY;
/** CNRFC forecasts reach five days. All of it is compared, or a rise that is four days off would never be news: by the time it came
 *  within the 72 hours that Command's areas look ahead (assessGauge), both forecasts would have it. */
const RIVER_AHEAD=120*HOUR,LIST_AHEAD=72*HOUR,RAIN_AHEAD=48*HOUR,HISTORY_MAX=12*HOUR,ISSUE_MAX=24*HOUR;
/** Our own choices, checked against the archive for Dec 13 to 30, 2026: these three creek rules fired 3 times in 162 forecasts. */
const SOONER=3*HOUR,HIGHER=1,HIGHER_NO_STAGE=2,RAIN_UP=.5,RAIN_SHARE=.25;
const known=Number.isFinite,ft=v=>`${v.toFixed(1)} ft`,inches=v=>`${v.toFixed(1)} in`;
const WORDS=['Low','Raised','High'];
/** The forecast place whose rain feeds each creek. */
const RAIN_NEAR={LGCC1:'COALINGA',LGAC1:'COALINGA',WARC1:'COALINGA',MLPC1:'PINEFLAT',LTDC1:'FRIANT'};
const RAIN_PLACES={SJ41:'Highway 41',FRIANT:'Friant',MENDOTA:'Mendota',RJQC1:'Redinger Lake',JAMES:'James Bypass',PINEFLAT:'Pine Flat Dam',COALINGA:'Coalinga',TRIMMER:'Trimmer'};

/** `id` is the record a tap opens, and `ids` every record that shows it (one alert can come in parts); null for rain, which opens its layer. `from` is when the last look was, null for the usual day ago.
 * @typedef {{id:string|null,ids?:string[],key:string,kind:'alert'|'creek'|'scar'|'rain',when:number,from:number|null,line:string,tag:string,
 *   table:{columns:[string,string],rows:[string,string,string][]}|null,note:string|null}} Change */
/** What this device saw, by place. @typedef {Record<string,any>} Seen */
/** @typedef {{gauges:any[],entries:any[],alerts:any[],areas:any[],burnRain:any,history:any,seen:Seen}} Inputs */

const text=(time,now)=>shortTime(time,now);
/** A forecast sent at 8:57 is the 9 AM one. @returns {string} */
const madeAt=(issued,now)=>`${text(Math.round(issued/HOUR)*HOUR,now)} forecast`;
const usable=(record,now)=>record&&record.at<=now+MINUTE&&now-record.at<=SEEN_MAX?record:null;
const upper=words=>words[0].toUpperCase()+words.slice(1);

/* ---- NWS alerts ---- */
/** One entry per NWS event, however many messages carry it. The event number (VTEC) stays the same when NWS sends an alert again.
 * @param {{name:string,issued:number,start:number|null,end:number|null,zones:string[],vtec?:string[],update?:boolean}[]} alerts
 * @returns {{key:string,name:string,issued:number,start:number|null,end:number|null,zones:string[],first:boolean}[]} */
export function alertEvents(alerts){
 const events=new Map();
 for(const a of alerts){
  const code=/^\/[A-Z]\.(\w{3})\.(\w{4}\.\w{2}\.\w\.\d{4})\./.exec(a.vtec?.[0]??'');
  // A statement without a number is the same one while its end time is.
  const key=code?.[2]??`${a.name}@${a.end??a.issued}`,first=code?code[1]==='NEW':!a.update,old=events.get(key);
  const zones=a.zones.filter(z=>FRESNO_ZONES.has(z));
  // One event can come in parts, each with its own places.
  events.set(key,old?{...old,issued:Math.max(old.issued,a.issued),start:old.start===null||a.start===null?null:Math.min(old.start,a.start),
   end:old.end===null||a.end===null?null:Math.max(old.end,a.end),zones:[...new Set([...old.zones,...zones])],first:old.first&&first}:
   {key,name:a.name,issued:a.issued,start:a.start,end:a.end,zones,first});
 }
 return [...events.values()];
}
const eventOf=c=>({name:c.name,issued:c.alertEvent?.issued??null,start:c.alertTiming?.start??null,end:c.alertTiming?.end??null,zones:c.alertZones??[],vtec:c.alertEvent?.vtec??[],update:!!c.alertEvent?.update});
const liveAlerts=(alerts,now)=>alerts.filter(c=>known(c.alertEvent?.issued)&&!(c.alertTiming?.end<=now));
function alertChanges({alerts,history,seen},now){
 const live=liveAlerts(alerts,now);
 return alertEvents(live.map(eventOf)).flatMap(e=>{
  const parts=live.filter(c=>alertEvents([eventOf(c)])[0].key===e.key),mine=usable(seen['alert:'+e.key],now),lines=(history?.alerts??[]).filter(l=>l.key===e.key),from=mine?.at??null;
  const base=mine??lines.findLast(l=>l.at===null||l.at<=now-DAY),began=lines[0]?.at??(e.first?e.issued:null);
  const make=(line,tags)=>[{id:parts[0].id,ids:parts.map(c=>c.id),key:'alert:'+e.key,kind:'alert',when:Math.max(e.start??now,now),from,line,tag:upper(tags.join(', ')),table:null,note:null}];
  if(!base){
   if(began===null||began<=now-DAY)return [];
   const at=text(began,now),when=e.start>now?` from ${text(e.start,now)}`:e.end===null?'':` until ${text(e.end,now)}`;
   return make(`New ${e.name}${when}`,[/^\d/.test(at)?`new at ${at}`:`new ${at}`]);
  }
  const tags=[],lines2=[];
  if(known(base.start)&&known(e.start)&&base.start-e.start>=HOUR&&base.start>(mine?.at??now-DAY)){const hours=Math.round((base.start-e.start)/HOUR);
   tags.push(`starts ${hours} hour${hours===1?'':'s'} sooner`);lines2.push(e.start>now?`${e.name} now starts ${text(e.start,now)}`:`${e.name} started early`);}
  if(base.end!==null&&(e.end===null||e.end-base.end>=HOUR)){const end=e.end===null?'with no end time':`until ${text(e.end,now)}`;
   tags.push(`now ${end}, was ${text(base.end,now)}`);lines2.push(`${e.name} now ${end}`);}
  const wider=e.zones.filter(z=>!base.zones.includes(z)).map(z=>FRESNO_ZONES.get(z));
  if(wider.length){tags.push(`now also ${wider[0]}${wider.length>1?` and ${wider.length-1} more`:''}`);lines2.push(`${e.name} covers more places`);}
  return tags.length?make(lines2[0],['▲ '+upper(tags[0]),...tags.slice(1)]):[];
 });
}

/* ---- Creeks and rivers ---- */
/** The level a forecast gives from `from` to `to`, starting between its points. @param {{time:number,value:number}[]} points */
function ahead(points,from,to){
 const i=points.findIndex(p=>p.time>=from);if(i<0)return [];
 const a=points[i-1],b=points[i],start=a&&b.time>from?[{time:from,value:a.value+(b.value-a.value)*(from-a.time)/(b.time-a.time)}]:[];
 return [...start,...points.slice(i).filter(p=>p.time<=to)];
}
const highest=points=>points.reduce((a,b)=>!a||b.value>a.value?b:a,/** @type {any} */(null));
const passes=(points,stage)=>points.find(p=>p.value>=stage)?.time??null;
const linePoints=line=>line.stage.map(([m,value])=>({time:line.t0+m*MINUTE,value}));
/** A gauge whose newest forecast is a stage in feet and in use, or null. */
function forecastStage(gauge,entries,now){
 const {gaugeId:key,gaugeDisplay:display}=gauge.properties,f=entries.find(e=>e.id===key)?.gauge?.forecast;
 if(!display?.forecast||display.units!=='ft'||f?.name!=='Stage'||f.units!=='ft'||!known(f.issued)||now-f.issued>ISSUE_MAX+6*HOUR)return null;
 const points=f.points.filter(p=>known(p.value)),next=ahead(points,now,now+RIVER_AHEAD);
 return next.length?{key,display,issued:f.issued,next,stages:display.thresholds.filter(t=>known(t.value)&&(t.units??'ft')==='ft'),current:display.current&&known(display.value)?display.value:null}:null;
}
/** The newest rain total near a creek against the one its forecast was made with, when it has gone the other way. */
function rainSince(key,issued,history,now){
 const id=RAIN_NEAR[key],lines=history?.rain?.[id]??[],then=lines.findLast(l=>l.issued<=issued),latest=lines.at(-1);
 if(!then||latest===then)return null;
 const [a,b]=[then,latest].map(l=>rainTotal(l,now));
 return a!==null&&b!==null&&a-b>=RAIN_UP&&a-b>=a*RAIN_SHARE?`NWS has since lowered its rain forecast near ${RAIN_PLACES[id]}, so this may change again.`:null;
}
function creekChanges({gauges,entries,history,seen},now){
 return gauges.flatMap(gauge=>{
  const id=gauge.properties.id,g=forecastStage(gauge,entries,now);if(!g)return [];
  const lines=history?.creeks?.[g.key]??[],mine=usable(seen[id],now),shown=mine?.issued?.[g.key];
  const line=(shown&&lines.findLast(l=>l.issued<=shown))??lines.findLast(l=>l.issued<=now-DAY);
  if(!line||line.issued>=g.issued||shown===g.issued&&!(g.current>(mine.level?.[g.key]??Infinity)))return [];
  const was=linePoints(line),old=ahead(was,now,now+RIVER_AHEAD);if(!old.length)return [];
  const name=gaugeName(g.key,g.display),[before,after]=[highest(old),highest(g.next)];
  const pass=stage=>g.current>=stage?now:passes(g.next,stage),reached=mine?.level?.[g.key]??-Infinity;
  // Rain that passed a stage as forecast is not news, so the whole old forecast counts here, not only what is left of it.
  const fresh=g.stages.findLast(s=>pass(s.value)!==null&&passes(was,s.value)===null&&reached<s.value);
  const both=fresh?undefined:g.stages.find(s=>{const [a,b]=[passes(old,s.value),pass(s.value)];return a!==null&&b!==null&&reached<s.value&&a-b>=SOONER;});
  const rise=after.value-before.value,higher=rise>=(g.stages.length?HIGHER:HIGHER_NO_STAGE);
  if(!fresh&&!both&&!higher)return [];
  const stage=fresh??both??g.stages[0],stageName=stage&&(LEVELS[stage.level]??'published stage'),at=stage?pass(stage.value):null,oldAt=stage?passes(old,stage.value):null;
  const hours=both?Math.round((oldAt-at)/HOUR):0,parts=[...(both?[`${hours} hours sooner`]:[]),...(higher?[`${ft(rise)} higher`]:[])];
  const words=fresh?at===now?`above its ${stageName} now`:`now expected to pass its ${stageName}`:parts.join(', ');
  return [{id,key:id,kind:'creek',when:at??after.time,from:mine?.at??null,line:`${name}: ${words}`,tag:`▲ ${upper(words)}`,
   table:{columns:[madeAt(line.issued,now),madeAt(g.issued,now)],rows:[
    ...(stage?[[`Passes ${stageName}`,oldAt===null?'Not expected':placeTime(oldAt,now),at===null?'Not expected':at===now?'Now':placeTime(at,now)]]:[]),
    ['Highest',ft(before.value),ft(after.value)]]},note:rainSince(g.key,g.issued,history,now)}];
 });
}

/** Creeks that passed a published stage in the last forecast and do not in this one. One lower forecast is not an all clear: on Dec 28, 2026 Los
 *  Gatos Creek fell to 4.1 ft in one and was back at 7.8 ft in the next. Each comes back as the gauge with its last forecast, so the area
 *  is built as before, and `words` is what its card says instead.
 * @param {{gauges:any[],entries:any[],history:any}} sources @returns {Map<string,{gauge:any,words:(area:any)=>any}>} */
export function heldCreeks({gauges,entries,history},now=Date.now()){
 const held=new Map();
 for(const gauge of gauges){
  const g=forecastStage(gauge,entries,now),stage=g?.stages[0];
  if(!stage||g.current>=stage.value||passes(g.next,stage.value)!==null)continue;
  const last=(history?.creeks?.[g.key]??[]).findLast(l=>l.issued<g.issued);if(!last||g.issued-last.issued>ISSUE_MAX)continue;
  const old=ahead(linePoints(last),now,now+LIST_AHEAD);if(passes(old,stage.value)===null)continue;
  const top=highest(g.next),stageName=LEVELS[stage.level]??'published stage';
  held.set(g.key,{gauge:{...gauge,properties:{...gauge.properties,gaugeDisplay:{...g.display,forecast:highest(old),
    crossings:g.stages.flatMap(s=>{const time=passes(old,s.value);return time===null?[]:[{level:s.level,value:s.value,time}];})}}},
   words:area=>({...area,reason:'Forecast lower. Still watching',short:'Still watching',held:true,
    headline:`The newest forecast stays below its ${ft(stage.value)} ${stageName}, with a high of ${ft(top.value)}. The one before did not, so this creek stays on watch until the next forecast agrees.`,
    card:{source:'NWS forecast',headline:'Forecast lower. Still watching',text:'This creek stays on watch until the next forecast agrees.',strip:null},
    change:{tag:'▼ Lower in one forecast',lower:true,table:{columns:[madeAt(last.issued,now),madeAt(g.issued,now)],
     rows:[[`Passes ${stageName}`,placeTime(passes(old,stage.value),now),'Not expected'],['Highest',ft(highest(old).value),ft(top.value)]]},note:null}})});
 }
 return held;
}

/* ---- Burn scars ---- */
/** Our level for each of the next three days, by date. The number of slopes at their limit moves every hour, so it is never compared. */
function scarLevels(area,burnRain,now){
 const {reference,forecast}=burnRain??{},scar=reference?.scars?.find(s=>s.id===area.key);
 if(!scar||forecastOverdue(forecast,now))return null;
 const rain=forecast.scars.find(s=>s.id===scar.id&&s.drainages===scar.drainages.length),dates=datesAhead(now,3);
 return rain?Object.fromEntries(dayLevels(rain,forecast.hourEnds,scar.drainages.length,now,3).map((level,i)=>[dates[i],level])):null;
}
const lineLevels=line=>Object.fromEntries(line.ours.map((level,i)=>[new Date(Date.parse(line.date+'T12:00:00Z')+i*DAY).toISOString().slice(0,10),level]));
function scarChanges({areas,burnRain,history,seen},now){
 return areas.filter(a=>a.levels).flatMap(area=>{
  const levels=scarLevels(area,burnRain,now);if(!levels)return [];
  const lines=history?.scars?.[area.key]??[],mine=usable(seen[area.id],now),line=lines.findLast(l=>l.at<=now-DAY)??lines[0],base=mine?.days??(line&&lineLevels(line));
  if(!base)return [];
  // The biggest step up, and the soonest of equal ones.
  const up=Object.entries(levels).filter(([date,level])=>known(level)&&known(base[date])&&level>base[date]).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
  if(!up)return [];
  const [date,level]=up,low=lines.findLastIndex(l=>lineLevels(l)[date]<level),since=lines[low+1]?.at,today=datesAhead(now,1)[0];
  const day=date===today?'':` for ${new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long'}).format(Date.parse(date+'T12:00:00Z'))}`;
  return [{id:area.id,key:area.id,kind:'scar',when:area.time??now,from:mine?.at??null,line:`${area.name} up to ${WORDS[level]}${day}`,
   tag:`▲ Up from ${WORDS[base[date]]} to ${WORDS[level]}${day}${low>=0&&since?`, ${text(since,now)}`:''}`,table:null,note:'Updated hourly. It can go back down.'}];
 });
}

/* ---- Rain ---- */
/** Inches over the next two days, or null when the forecast does not reach that far. */
function rainTotal(line,now){
 let sum=0,covered=0;const end=now+RAIN_AHEAD;
 for(const [m,length,value] of line.blocks){
  const start=line.t0+m*MINUTE,share=Math.max(0,Math.min(start+length*MINUTE,end)-Math.max(start,now));
  if(known(value)){sum+=value*share/(length*MINUTE);covered+=share;}
 }
 return covered>=RAIN_AHEAD-MINUTE?sum:null;
}
const newestRain=history=>Object.fromEntries(Object.entries(history?.rain??{}).map(([id,lines])=>[id,lines.at(-1)?.issued]));
function rainChanges({history,seen},now){
 if(!(now-Date.parse(history?.generatedAt)<=HISTORY_MAX))return [];
 const mine=usable(seen.rain,now);
 const up=Object.entries(history.rain).flatMap(([id,lines])=>{
  const line=lines.findLast(l=>l.issued<=(mine?.issued?.[id]??now-DAY));if(!line||line===lines.at(-1))return [];
  const [was,is]=[line,lines.at(-1)].map(l=>rainTotal(l,now));
  return was!==null&&is!==null&&is-was>=RAIN_UP&&is-was>=was*RAIN_SHARE?[{id,was,is}]:[];
 }).sort((a,b)=>b.is-b.was-(a.is-a.was))[0];
 return up?[{id:null,key:'rain',kind:'rain',when:now+RAIN_AHEAD,from:mine?.at??null,line:`More rain near ${RAIN_PLACES[up.id]??shortPlace(up.id)}: ${inches(up.is)} over two days, was ${inches(up.was)}`,tag:'▲ More rain',table:null,note:null}]:[];
}

/** Everything that got worse and has not been opened yet, the soonest first. One entry per place. @param {Inputs} inputs @returns {Change[]} */
export function forecastChanges(inputs,now=Date.now()){
 const seen=new Set();
 return /** @type {Change[]} */([...alertChanges(inputs,now),...creekChanges(inputs,now),...scarChanges(inputs,now),...rainChanges(inputs,now)])
  .sort((a,b)=>a.when-b.when||a.line.localeCompare(b.line)).filter(c=>!seen.has(c.key)&&seen.add(c.key));
}
/** The bar's second line: how many more, and since when. @param {Change[]} changes */
export function changesSince(changes,now=Date.now()){
 const from=changes.some(c=>c.from===null)?null:Math.min(...changes.map(c=>/** @type {number} */(c.from))),since=from===null?'yesterday':text(from,now),more=changes.length-1;
 return more>0?`and ${more} more change${more===1?'':'s'} since ${since}`:`Changed since ${since}`;
}
/** What to remember once a place is opened, so it is quiet until something new happens there. `id` is a record, or 'rain'.
 * @param {string} id @param {Inputs} inputs @returns {Seen} */
export function seenNow(id,{gauges,entries,alerts,areas,burnRain,history},now=Date.now()){
 if(id==='rain')return {rain:{at:now,issued:newestRain(history)}};
 const alert=alerts.find(c=>c.id===id);
 if(alert&&known(alert.alertEvent?.issued)){
  const key=alertEvents([eventOf(alert)])[0].key,e=alertEvents(liveAlerts(alerts,now).map(eventOf)).find(e=>e.key===key);
  return e?{['alert:'+key]:{at:now,start:e.start,end:e.end,zones:e.zones}}:{};
 }
 const area=areas.find(a=>a.id===id&&a.levels),days=area&&scarLevels(area,burnRain,now);
 if(days)return {[id]:{at:now,days}};
 const own=gauges.filter(g=>g.properties.id===id).flatMap(g=>forecastStage(g,entries,now)??[]);
 return own.length?{[id]:{at:now,issued:Object.fromEntries(own.map(g=>[g.key,g.issued])),level:Object.fromEntries(own.filter(g=>g.current!==null).map(g=>[g.key,g.current]))}}:{};
}
/** Joins what is remembered with what was just opened, and forgets what is too old to use. @param {Seen} seen @param {Seen} opened @returns {Seen} */
export const remember=(seen,opened,now=Date.now())=>Object.fromEntries(Object.entries({...seen,...opened}).filter(([,r])=>usable(r,now)));
