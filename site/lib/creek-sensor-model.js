/** Fresno County's own ToltHawk creek and canal level sensors: the public site list, strict snapshot schema and gauge display.
 * Shared by scripts/collect-creek-sensors.mjs. Only sites the County already shows publicly on ToltHawk's dashboard are listed;
 * the account can see others, and the collector never asks for or logs them. */
import {fresh} from './source-health-model.js';
import {FLOOD_COLORS} from './river-model.js';

export const SENSOR_SOURCE='Fresno County ToltHawk water-level sensors';
export const SENSOR_NOTE='Automatic water-level readings, not field confirmation. Levels are feet above each sensor\'s own reference, so two sites cannot be compared. Alert levels are the ones set on the County\'s ToltHawk dashboard; they are not NWS flood stages.';
export const SENSOR_DASHBOARD='https://sensors.tolthawk.com/Dashboard/Index?regionId=48';
/** ToltHawk's public ArcGIS copy of the same readings. It stopped updating on 4 October 2025. */
export const SENSOR_LAYER='https://services8.arcgis.com/XtLLrFZE8MAypnZf/arcgis/rest/services/Tolthawk-Fresno-County-ESRI-Layer/FeatureServer/0';
const HOUR=3_600_000;
/** Older readings are drawn grey with their age. Some sites report only every few hours. */
export const SENSOR_CURRENT_AGE=6*HOUR;
/** Older still and the site leaves the map: it is not reporting. */
export const SENSOR_MAP_AGE=7*24*HOUR;
export const SENSOR_CHECK_AGE=45*60_000;
/** Readings kept in the published file, enough for the 24-hour line and a trend. */
export const SENSOR_HISTORY=48*HOUR;

/** Alert levels in feet, read from the dashboard on 29 December 2026. `shared`: the same 10 and 15 ft appears on many sites, so it
 * may never have been set for this one; those levels are listed but never colour the gauge. */
export const CREEK_SENSORS=Object.freeze([
 {id:577,name:'Mill Creek at Dunlap/Millwood Rd',short:'Mill Cr. at Dunlap',layerName:'Dunlap/Millwood Rd at Mill Creek',lat:36.7254,lon:-119.1101,levels:[3,6]},
 {id:23,name:'Wonder Valley',short:'Wonder Valley',layerName:'Wonder Valley',lat:36.7873,lon:-119.2956,levels:[7,7.8],levelNames:['Level 1','100 yr flood level']},
 {id:578,name:'Panoche Creek at Fairfax Ave',short:'Panoche Cr.',layerName:'Panoche Creek @ Fairfax Ave',lat:36.7081,lon:-120.5679,levels:[5,7]},
 {id:450,name:'James Bypass (County sensor)',short:'James Bypass (County)',layerName:'James Bypass',lat:36.6837,lon:-120.2276,levels:[15,17]},
 {id:458,name:'Stinson Weir',short:'Stinson Weir',layerName:'Stinson Weir',lat:36.4606,lon:-119.9939,levels:[10,15],shared:true},
 {id:453,name:'North Fork Rd Bridge',short:'North Fork Rd Bridge',layerName:'North Fork Rd Bridge',lat:36.9919,lon:-119.7133,levels:[10,15,17],shared:true},
].map(Object.freeze));

/** @param {unknown} v @returns {boolean} A believable level in feet; sensors can read slightly below their reference. */
export const plausibleLevel=v=>Number.isFinite(v)&&v>=-5&&v<=60;
const iso=(v,now)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now+120_000;

/** Strict published-snapshot check: exact keys, listed sites only, ordered plausible readings. */
export function validateCreekSensors(d,now=Date.now()){
 if(d?.schemaVersion!==1||d.source!==SENSOR_SOURCE||d.note!==SENSOR_NOTE||!Array.isArray(d.rows))throw new Error('Invalid creek sensor snapshot');
 if(!iso(d.generatedAt,now)||!(d.checkedAt===null||iso(d.checkedAt,now))||!(d.layerUpdated===null||iso(d.layerUpdated,now)))throw new Error('Creek sensor timestamp invalid');
 if(![null,'api','layer'].includes(d.via)||!(d.error===null||typeof d.error==='string')||!(d.apiError===null||typeof d.apiError==='string'))throw new Error('Creek sensor source state invalid');
 const seen=new Set();
 for(const r of d.rows){
  if(Object.keys(r).join()!=='id,points'||seen.has(r.id)||!CREEK_SENSORS.some(s=>s.id===r.id)||!Array.isArray(r.points)||r.points.length>1000)throw new Error('Creek sensor site invalid');
  seen.add(r.id);
  r.points.forEach((p,i)=>{if(!Array.isArray(p)||p.length!==2||!Number.isInteger(p[0])||p[0]>now+600_000||!plausibleLevel(p[1])||i&&p[0]<=r.points[i-1][0])throw new Error('Creek sensor reading invalid');});
 }
 return d;
}

const feet=v=>`${v.toFixed(2)} ft`;
const stamp=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(t);
export const ageText=ms=>ms<HOUR?`${Math.max(0,Math.round(ms/60_000))} min old`:ms<48*HOUR?`${Math.round(ms/HOUR)} h old`:`${Math.round(ms/(24*HOUR))} days old`;
/** @param {object} site @param {number} i @returns {string} */
const levelName=(site,i)=>site.levelNames?.[i]??`Level ${i+1}`;
export const levelText=site=>site.levels.map((v,i)=>`${levelName(site,i)} ${v} ft`).join(' · ');

/** One sensor as the gauge symbol both maps already draw. The first alert level uses the "action" colour and any higher one "minor".
 * @param {object} site @param {number[][]} points @param {number} [now] */
export function sensorDisplay(site,points,now=Date.now()){
 const last=points.at(-1)??null,age=last?Math.max(0,now-last[0]):null,value=last?.[1]??null,current=last!==null&&age<=SENSOR_CURRENT_AGE;
 const thresholds=site.shared?[]:site.levels.map((v,i)=>({level:i?'minor':'action',value:v,units:'ft'}));
 const over=current?site.levels.findLastIndex((v,i)=>!site.shared&&value>=v):-1;
 const status=value===null?'unavailable':!current?'stale':over>=0?thresholds[over].level:site.shared?'unknown':'below';
 const color={below:'#68bea5',action:FLOOD_COLORS.action,minor:FLOOD_COLORS.minor,unknown:'#6cc3e6'}[status]??'#aab5bf';
 const label=value===null?'Reading unavailable':!current?'Reading old / not current':over>=0?`At or above County alert ${levelName(site,over)} (${site.levels[over]} ft)`
  :site.shared?'Alert levels not confirmed':`Below County alert ${levelName(site,0)} (${site.levels[0]} ft)`;
 let trend=null;
 if(current){
  // Compare with the reading closest to three hours earlier; a site that has not reported that far back has no trend yet.
  const prior=points.filter(p=>last[0]-p[0]>=HOUR&&last[0]-p[0]<=7*HOUR).sort((a,b)=>Math.abs(last[0]-a[0]-3*HOUR)-Math.abs(last[0]-b[0]-3*HOUR))[0];
  if(prior){const delta=Math.round((value-prior[1])*100)/100;trend={delta,hours:(last[0]-prior[0])/HOUR,start:prior[0],direction:Math.abs(delta)<.05?'little change':delta>0?'rising':'falling'};}
 }
 const day=points.filter(p=>last&&p[0]>=last[0]-24*HOUR),step=Math.ceil(day.length/32);
 const recent=day.length>1?day.filter((p,i)=>i%step===0||i===day.length-1).map(p=>p[1]):null;
 const trendText=trend?`${trend.direction} · ${trend.delta>0?'+':''}${feet(trend.delta)} over ${trend.hours.toFixed(1)} h`:'Trend unavailable';
 const reading=value===null?'Reading unavailable':`${current?'Observed':'Last reported'} level: ${feet(value)}`;
 return {id:`TH${site.id}`,name:site.name,metric:'Stage',units:'ft',value,time:last?.[0]??null,current,status,color,label,thresholds,trend,forecast:null,scale:null,fraction:null,recent,
  age:age===null?null:Math.round(age/HOUR*2)/2,shortName:site.short,
  readout:[site.name,reading,label,last?`Observation · ${stamp(last[0])} · ${ageText(age)}`:'Observation · none',`Trend · ${trendText}`,
   `County alert levels · ${levelText(site)}${site.shared?' (shared by many sites, may be defaults)':''}`,'Fresno County ToltHawk sensor'].join('\n'),
  hoverText:[site.name,reading,label,`Trend · ${trendText}`,'County ToltHawk sensor'].join('\n'),
  mapLabel:value===null?'No reading':[feet(value),current&&trend?trend.direction==='little change'?'steady':trend.direction:null,age>=HOUR?ageText(age):null].filter(Boolean).join(' · ')};
}

/** @param {object} snapshot @param {number} [now] @returns {{site:object,points:number[][],display:object,mapped:boolean}[]} */
export function sensorRows(snapshot,now=Date.now()){
 const byId=new Map(validateCreekSensors(snapshot,now).rows.map(r=>[r.id,r.points]));
 return CREEK_SENSORS.map(site=>{
  const points=(byId.get(site.id)??[]).filter(p=>p[0]<=now+600_000),display=sensorDisplay(site,points,now);
  return {site,points,display,mapped:display.time!==null&&now-display.time<=SENSOR_MAP_AGE};
 });
}
export const sensorCheckFresh=(snapshot,now=Date.now())=>fresh(Date.parse(snapshot?.checkedAt??''),SENSOR_CHECK_AGE,now);
