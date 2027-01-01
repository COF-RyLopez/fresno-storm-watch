/** Wind measured at weather stations in Fresno County, from the free NWS observation feed (data/station-wind-latest.json).
 *  Rules (docs/measured-wind.md): a station that reports no gust is never read as calm; each reading is judged by its own time;
 *  a doubtful sensor is marked, still shows its numbers, and is never named as the highest. */
import {HOUR} from './hrrr-model.js';
import {shortTime} from './weather-answers.js';

export const STATION_SOURCE='https://www.weather.gov/documentation/services-web-api';
/** A reading this recent is on the map as "now". Several mountain stations report once an hour, and NWS checks add up to 20 minutes. */
export const NOW_MAX=2*HOUR,DAY=24*HOUR;
export const DOUBTS=Object.freeze({
 speed:'Its gusts arrive without a wind speed, a sign of a faulty sensor',
 near:'Far above nearby stations at a similar height. It could be real on an exposed ridge',
 still:'No movement at all for 6 hours or more: calm, or the sensor is iced or blocked',
});
/** What a gust means, in one word each. 58 mph is where NWS calls wind damaging; its recent Hanford wind advisories call for
 *  gusts of 45 to 55. The 25 mph line is ours. */
export const STRENGTHS=Object.freeze([
 {from:0,word:'Light',color:'#7f97a3',label:'Light',size:0},
 {from:25,word:'Gusty',color:'#7cc0ea',label:'Gusty 25+',size:34},
 {from:45,word:'Strong',color:'#ffd166',label:'Strong 45+',size:40},
 {from:58,word:'Damaging',color:'#ff7a59',label:'Damaging 58+ mph',size:46},
]);
const strength=mph=>STRENGTHS.findLast(s=>Math.round(mph)>=s.from);
const GREY='#8b9aa1',DOUBT='#c9a27a',HOLLOW='#172126';

/** @param {any[]} readings one station's last 24 hours, oldest first: {time, speed, gust, dir} in mph @returns {'speed'|'still'|null} */
export function sensorDoubt(readings){
 const gusts=readings.filter(r=>r.gust!==null);
 if(gusts.length>=5&&gusts.filter(r=>r.speed!==null).length<gusts.length/4)return 'speed';
 // The newest readings back to the last sign of movement: a speed or gust above zero, or a vane that turned.
 const read=readings.filter(r=>r.speed!==null||r.gust!==null),last=read.at(-1);
 let first=last,count=0;
 for(const r of [...read].reverse()){if(r.speed||r.gust||r.dir!==null&&last.dir!==null&&r.dir!==last.dir)break;first=r;count++;}
 return count>=4&&last.time-first.time>=6*HOUR?'still':null;
}
const miles=(a,b)=>Math.hypot((a.lon-b.lon)*69.17*Math.cos((a.lat+b.lat)*Math.PI/360),(a.lat-b.lat)*69.05);
/** Marks a very high gust that at least three stations close by, at a similar height, come nowhere near. @param {any[]} rows */
export function compareNearby(rows){
 return rows.map(row=>{
  if(row.doubt==='speed'||!row.high||row.high[1]<60)return row;
  const near=rows.filter(r=>r!==row&&r.high&&r.doubt!=='speed'&&miles(r,row)<=12&&Math.abs(r.ft-row.ft)<=1500).map(r=>r.high[1]).sort((a,b)=>a-b);
  return near.length>=3&&row.high[1]>2.5*near[near.length>>1]?{...row,doubt:'near'}:row;
 });
}

const pair=(p,max)=>p===null||Array.isArray(p)&&p.length===2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[1]>=0&&p[1]<=max;
/** @param {any} d @param {number} [now] */
export function validateStationWind(d,now=Date.now()){
 if(d?.schemaVersion!==1||!(Date.parse(d.generatedAt)<=now+120000)||!Array.isArray(d.rows)||!Array.isArray(d.known))throw Error('Station wind file is not in the expected form');
 for(const r of d.rows)if(!/^\w{1,20}$/.test(r?.id)||typeof r.name!=='string'||typeof r.by!=='string'||![r.lon,r.lat,r.ft].every(Number.isFinite)
  ||![r.wind,r.gust,r.high].every(p=>pair(p,250))||r.doubt!==null&&!Object.hasOwn(DOUBTS,r.doubt))throw Error('Station wind row is not in the expected form');
 return d;
}
/** @param {AbortSignal} signal */
export async function loadStationWind(signal){
 const r=await fetch(new URL('../data/station-wind-latest.json',import.meta.url),{credentials:'omit',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
 if(!r.ok)throw Error('Station wind unavailable');
 return validateStationWind(await r.json());
}

const recent=(p,now,max)=>p&&p[0]<=now+120000&&now-p[0]<=max?p:null;
const isNow=(p,now)=>recent(p,now,NOW_MAX);
/** The whole map in one line, worst first: "Gusty at 6 of 110 stations, light at the rest". @param {string[]} words */
function picture(words){
 const n=words.length,count=word=>words.filter(w=>w===word).length,found=STRENGTHS.slice(1).reverse().filter(s=>count(s.word));
 if(!n)return '';
 if(!found.length)return `Light wind at all ${n} stations`;
 const [first,...others]=found,parts=[`${first.word} at ${count(first.word)} of ${n} stations`,...others.map(s=>`${s.word.toLowerCase()} at ${count(s.word)}`)];
 return parts.join(', ')+(count('Light')?', light at the rest':'');
}
/** Highest gust now and over 24 hours, doubtful sensors left out. A stuck sensor's earlier high still counts: it was moving then. */
export function windSummary(snapshot,now=Date.now()){
 const top=(rows,of)=>rows.reduce((a,r)=>of(r)&&(!a||of(r)[1]>of(a)[1])?r:a,null);
 const usable=snapshot.rows.filter(r=>r.doubt!=='speed'&&r.doubt!=='near');
 const live=snapshot.rows.filter(r=>isNow(r.gust,now)||isNow(r.wind,now));
 const best=top(usable,r=>r.doubt==='still'?null:isNow(r.gust,now)),day=top(usable,r=>recent(r.high,now,DAY));
 const sound=usable.filter(r=>r.doubt!=='still'&&isNow(r.gust,now)).map(r=>strength(r.gust[1]).word);
 const named=(r,p)=>r&&{name:r.name,lon:r.lon,lat:r.lat,time:p[0],mph:Math.round(p[1])};
 // NWS sometimes stops sending gusts for nearly every station (2026-12-31, from 1:40 PM). The few left must not speak for the county.
 const healthy=live.filter(r=>!r.doubt),missing=healthy.length-sound.length,gap=missing>healthy.length/2;
 const steady=gap?top(healthy,r=>isNow(r.wind,now)):null,gust=named(best,best?.gust),wind=named(steady,steady?.wind);
 const shown=gap&&!(gust&&gust.mph>=STRENGTHS[1].from&&gust.mph>=(wind?.mph??0))?wind:gust,say=(what,x)=>`${what} ${x.mph} mph, ${x.name}, ${shortTime(x.time,now)}`;
 const line=gap?`No recent gusts from ${missing} of ${healthy.length} stations`+(shown?`. ${say(shown===wind?'Highest steady wind':'Highest gust sent',shown)}`:''):gust?`${picture(sound)}. ${say('Highest',gust)}`:'';
 return {line,gap,shown,picture:picture(sound),now:gust,day:day&&{name:day.name,time:day.high[0],mph:Math.round(day.high[1])},
  stations:live.length,gusts:live.filter(r=>isNow(r.gust,now)).length,doubtful:live.filter(r=>r.doubt)};
}
/** For the Wind button: "Highest measured: 33 mph at Helms-Gregg, 7:40 AM". Empty when no station has a gust from the last two hours. */
export const measuredLine=(snapshot,now=Date.now())=>{const {now:top,gap,line}=windSummary(snapshot,now);return gap?`Measured: ${line[0].toLowerCase()}${line.slice(1)}`:top?`Highest measured: ${top.mph} mph at ${top.name}, ${shortTime(top.time,now)}`:'';};
export const loadMeasuredLine=async signal=>measuredLine(await loadStationWind(signal));

/** Light wind is a small quiet dot, so a calm county looks calm. Only gusts of 25 mph or more get a disc with the number, larger
 *  as they get stronger, and only the highest is named. Where discs would overlap the highest stays and the others keep their dot. @param {any} snapshot @param {(lon:number,lat:number)=>{mph:number,when:string}|null} [forecast] */
export function stationFeatures(snapshot,forecast=()=>null,now=Date.now()){
 const top=windSummary(snapshot,now).now;
 return snapshot.rows.flatMap(r=>{
  const gust=isNow(r.gust,now),wind=isNow(r.wind,now),high=recent(r.high,now,DAY);
  if(!gust&&!wind)return [];
  const mph=gust&&Math.round(gust[1]),model=forecast(r.lon,r.lat),level=gust&&!r.doubt?strength(gust[1]):null,color=r.doubt?DOUBT:level?.color??GREY;
  const readout=[`${r.name} · ${gust?`gust ${mph} mph${level?`, ${level.word.toLowerCase()}`:''}`:`wind ${Math.round(wind[1])} mph, no gust reported`}`,
   ...(r.doubt?[`Doubtful: ${DOUBTS[r.doubt]}`]:[]),
   `Measured ${shortTime((gust??wind)[0],now)} · ${r.by} · ${Math.round(r.ft).toLocaleString('en-US')} ft`,
   high?`Highest in 24 hours: ${Math.round(high[1])} mph, ${shortTime(high[0],now)}`:'This station has reported no gusts in 24 hours',
   model?`Forecast here for ${model.when}: ${Math.round(model.mph)} mph (HRRR model)`:'Forecast for this spot not available'].join('\n');
  const make=(id,extra)=>({type:'Feature',geometry:{type:'Point',coordinates:[r.lon,r.lat]},properties:{id:`${id}:${r.id}`,kind:'gust',station:true,name:r.name,readout,color,value:r.doubt?-1:mph??-1,...extra}});
  // A faulty or stuck sensor's number means nothing, so only its card has it. One that is just far above its neighbors could be real.
  const label=r.doubt?(r.doubt==='near'&&gust?`${mph}?`:'?'):level?.size?String(mph):'';
  const highest=!!level&&top?.lon===r.lon&&top.lat===r.lat;
  return [make('station-dot',{label:'',...(level?{dot:level.size?6:4,rim:HOLLOW}:{dot:4,color:HOLLOW,rim:color})}),
   ...(label?[make('station',{bubble:true,unit:r.doubt?'':'mph',label,size:r.doubt?(label==='?'?20:34):level.size,place:highest?`Highest: ${r.name}`:''})]:[])];
 });
}
