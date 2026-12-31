/** How high CNRFC's model runs take each Fresno creek: the shared creek list, strict snapshot schema and plain wording.
 * Shared by scripts/collect-creek-ranges.mjs and Command. Context beside the official forecast; it never sets a review cue. */
import {convertRiverUnits,riverValue,HOUR} from './river-model.js';

/** Creeks with both a CNRFC ensemble and an NWPS forecast. `group` is CNRFC's download file. */
export const RANGE_CREEKS=Object.freeze([
 {id:'MLPC1',group:'Tulare'},
 {id:'LTDC1',group:'SanJoaquin'},{id:'LGCC1',group:'SanJoaquin'},{id:'WARC1',group:'SanJoaquin'},
 {id:'LGAC1',group:'SanJoaquin'},{id:'PNEC1',group:'SanJoaquin'},
]);
export const RANGES_FILE='creek-ranges-latest.json';
export const RANGE_HOURS=120;
/** CNRFC posts the 4 AM run about 10 AM Pacific, so the newest one is up to 30 hours old just before the next arrives. */
export const RANGE_MAX_AGE=36*HOUR;
export const RANGE_NOTE='CNRFC runs its river model once for each of about 44 possible weather outcomes. These are unofficial forecast points, and the spread covers uncertainty in the weather, not in the river model itself.';
export const rangePage=id=>`https://www.cnrfc.noaa.gov/ensembleProduct.php?id=${id}&prodID=3`;

const whole=v=>Number.isInteger(v)&&v>=0&&v<1e6;
const ordered=(o,keys)=>keys.every((k,i)=>!i||o[k]===null||o[keys[i-1]]===null||o[k]>=o[keys[i-1]]);
const FLOWS=['half','quarter','tenth','highest'],STAGES=['half','quarter','tenth'];
/** @param {any} s @param {number} now @returns {any} Throws unless every number can be shown as it stands. */
export function validateCreekRanges(s,now=Date.now()){
 const bad=()=>{throw Error('Creek range snapshot is invalid.');};
 const time=t=>Number.isInteger(t)&&t>Date.UTC(2020,0,1)&&t<=now+600_000;
 if(s?.schemaVersion!==1||!Number.isFinite(Date.parse(s.generatedAt))||Date.parse(s.generatedAt)>now+600_000||!Array.isArray(s.points)||(s.error!==null&&typeof s.error!=='string'))bad();
 const ids=new Set();
 for(const p of s.points){
  if(!RANGE_CREEKS.some(c=>c.id===p.id)||ids.has(p.id)||!time(p.cycle)||!Number.isInteger(p.runs)||p.runs<20||p.runs>200)bad();
  ids.add(p.id);
  if(!FLOWS.every(k=>whole(p.flow?.[k]))||!ordered(p.flow,FLOWS))bad();
  if(!STAGES.every(k=>p.stage?.[k]===null||(Number.isFinite(p.stage?.[k])&&Math.abs(p.stage[k])<100))||!ordered(p.stage,STAGES))bad();
  if(p.peak!==null&&!(p.peak?.from>=p.cycle&&p.peak.to>=p.peak.from&&p.peak.to<=p.cycle+RANGE_HOURS*HOUR))bad();
  if(p.action!==null&&!(Number.isFinite(p.action?.stage)&&Number.isInteger(p.action.runs)&&p.action.runs>=0&&p.action.runs<=p.runs))bad();
 }
 return s;
}

/** @returns {Map<string,any>} Ranges still recent enough to sit beside today's forecast. */
export function currentRanges(snapshot,now=Date.now()){
 return new Map((snapshot?.points||[]).filter(p=>now-p.cycle<=RANGE_MAX_AGE).map(p=>[p.id,p]));
}
/** Three significant figures: the runs are not more precise than that. */
export const flowText=cfs=>`${Number(cfs.toPrecision(3)).toLocaleString('en-US')} cfs`;
const stageText=ft=>`${ft.toFixed(1)} ft`;
export const highText=p=>`${flowText(p.flow.tenth)}${p.stage.tenth===null?'':` · ${stageText(p.stage.tenth)}`}`;

/** Highest value of the main CNRFC forecast over the same days as the runs, in cfs and feet. */
export function forecastPeak(gauge,range,now=Date.now()){
 const f=gauge?.forecast;if(!f)return null;
 const end=range.cycle+RANGE_HOURS*HOUR,best={flow:null,stage:null};
 for(const p of f.points){
  if(p.time<now||p.time>end)continue;
  for(const [name,units,value] of [[f.name,f.units,p.value],[f.secondaryName,f.secondaryUnits,p.secondary]]){
   const flow=/flow/i.test(name),v=flow?convertRiverUnits(value,units,'cfs'):/stage/i.test(name)?convertRiverUnits(value,units,'ft'):null,key=flow?'flow':'stage';
   if(v!==null&&(best[key]===null||v>best[key]))best[key]=v;
  }
 }
 return best.flow===null&&best.stage===null?null:best;
}
/** One table row per creek for Details. */
export function rangeRow(station,gauge,range,forecastUsable,now=Date.now()){
 const peak=forecastUsable?forecastPeak(gauge,range,now):null;
 return {id:station.id,name:station.name,
  forecast:peak?[peak.flow===null?null:flowText(peak.flow),peak.stage===null?null:stageText(peak.stage)].filter(Boolean).join(' · '):'Unavailable',
  high:highText(range),over:peak?.flow!=null&&peak.flow>range.flow.tenth,runs:range.runs,cycle:range.cycle,end:range.cycle+RANGE_HOURS*HOUR,peak:range.peak,
  action:range.action?`${range.action.runs} of ${range.runs} runs reach the ${riverValue(range.action.stage,'ft')} action stage.`:null,url:rangePage(station.id)};
}
