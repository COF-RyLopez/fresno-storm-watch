/** CNRFC's forecast rain and freezing level over each Fresno creek's basin: strict snapshot schema, basin heights and plain wording.
 * Shared by scripts/collect-basin-rain.mjs and Command. Context only; it never sets a review cue. */
import {HOUR} from './river-model.js';

/** Share of each basin (%) at or above a height, and its highest ground (ft). Outlines: USGS NLDI upstream basin at the gauge.
 * Heights: USGS 3DEP sampled every 150 to 300 ft (2026-12-29). docs/basin-rain.md says how. */
const HEIGHTS=[2000,2500,3000,3500,4000,4500,5000,5500,6000,6500,7000];
export const BASINS=Object.freeze({
 MLPC1:{top:7100,above:[64.6,45.3,29.5,18.1,12.4,7,3.8,1.6,.5,.1,0]},
 LTDC1:{top:3600,above:[2.3,.7,.2,0,0,0,0,0,0,0,0]},
 LGCC1:{top:5000,above:[79.2,52.3,28.9,14.4,5.8,1.4,0,0,0,0,0]},
 WARC1:{top:4400,above:[62.6,32.6,12.5,2.3,.2,0,0,0,0,0,0]},
 LGAC1:{top:4900,above:[42.7,24.9,11.7,4.3,1.5,.3,0,0,0,0,0]},
 PNEC1:{top:5200,above:[48,27.7,13.1,4.4,1.8,.4,0,0,0,0,0]},
});
export const BASIN_IDS=Object.freeze(Object.keys(BASINS));
export const BASIN_FILE='basin-rain-latest.json';
export const BASIN_SOURCE='https://www.cnrfc.noaa.gov/awipsProducts/RNOHD6RSA.php';
/** CNRFC issues at least daily; older than this and the numbers leave the screen. */
export const BASIN_MAX_AGE=30*HOUR;
/** Snow usually reaches the ground some way below the freezing level. */
export const SNOW_BELOW_FT=1000;
export const STEP=6*HOUR,BLOCKS=24;
const DAY=24*HOUR,WET=.05;

/** @param {any} s @param {number} now @returns {any} Throws unless every number can be shown as it stands. */
export function validateBasinRain(s,now=Date.now()){
 const bad=()=>{throw Error('Basin rain snapshot is invalid.');};
 const generated=Date.parse(s?.generatedAt);
 if(s?.schemaVersion!==1||!Number.isFinite(generated)||generated>now+600_000||(s.error!==null&&typeof s.error!=='string')||!Array.isArray(s.basins))bad();
 if(!s.basins.length&&s.issued===null)return s;
 if(!Number.isInteger(s.issued)||s.issued>now+600_000||!Number.isInteger(s.start)||s.start%STEP||Math.abs(s.start-s.issued)>2*DAY)bad();
 const ids=new Set();
 for(const b of s.basins){
  if(!BASINS[b.id]||ids.has(b.id))bad();ids.add(b.id);
  if(b.rain?.length!==BLOCKS||!b.rain.every(v=>Number.isFinite(v)&&v>=0&&v<20))bad();
  if(b.freezing?.length!==BLOCKS||!b.freezing.every(v=>v===null||(Number.isFinite(v)&&v>=0&&v<=25000)))bad();
 }
 return s;
}

/** % of the basin at or above a height. */
export function shareAbove(id,feet){
 const a=BASINS[id].above;
 if(feet>=BASINS[id].top)return 0;
 if(feet<=HEIGHTS[0])return feet===HEIGHTS[0]?a[0]:null; // below the table: most of the basin
 const i=HEIGHTS.findIndex(h=>h>=feet);
 if(i<0)return 0;
 return a[i-1]+(a[i]-a[i-1])*(feet-HEIGHTS[i-1])/(HEIGHTS[i]-HEIGHTS[i-1]);
}
const feet=v=>(Math.round(v/100)*100).toLocaleString('en-US');
const inches=v=>v>0&&v<.05?'under 0.1 in':`${v.toFixed(1)} in`;
const range=(lo,hi)=>feet(lo)===feet(hi)?`${feet(lo)} ft`:`${feet(lo)} to ${feet(hi)} ft`;
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'short',hour:'numeric'});
const weekday=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'short'});

/** What falls on the high ground while it is wet. `missing` of the `wet` 6-hour periods have no freezing level, and any of them could be
 * colder, so with a gap it never says rain to the top. @returns {{kind:'rain'|'top'|'mixed'|'partial'|'unknown',text:string}} */
export function snowText(id,freezing,missing=0,wet=missing){
 if(freezing===null)return {kind:'unknown',text:'No current CNRFC freezing level for the wet hours.'};
 const line=freezing-SNOW_BELOW_FT,share=shareAbove(id,line);
 if(missing){
  const gap=`no freezing level for ${missing} of the ${wet} wet 6-hour periods`;
  return share!==null&&share<1?{kind:'unknown',text:`Rain or snow on the high ground is not known: ${gap}.`}
   :{kind:'partial',text:`Snow is possible above about ${feet(line)} ft, and maybe lower: ${gap}.`};
 }
 if(share!==null&&share<1)return {kind:'rain',text:'Rain is expected all the way to the top of the basin.'};
 return share!==null&&share<20
  ?{kind:'top',text:`Mostly rain. Snow is possible above about ${feet(line)} ft, the highest ${Math.round(share)}% of the basin.`}
  :{kind:'mixed',text:`Rain low and snow high. Snow is possible above about ${feet(line)} ft, ${share===null?'most':`about ${Math.round(share)}%`} of the basin.`};
}

/** One row per creek for Details, or null once the forecast is old or used up. */
export function basinRow(snapshot,station,now=Date.now()){
 const basin=snapshot?.basins?.find(b=>b.id===station.id);
 if(!basin||now-snapshot.issued>BASIN_MAX_AGE)return null;
 const blocks=basin.rain.map((rain,k)=>({rain,freezing:basin.freezing[k],start:snapshot.start+k*STEP,end:snapshot.start+(k+1)*STEP,day:Math.floor(k/4)})).filter(b=>b.end>now);
 const next=blocks.filter(b=>b.start<now+3*DAY);
 if(next.length<8)return null;
 const total=next.reduce((sum,b)=>sum+b.rain,0),wet=next.filter(b=>b.rain>=WET),levels=wet.map(b=>b.freezing).filter(v=>v!==null);
 const peak=next.reduce((best,b)=>b.rain>best.rain?b:best);
 const lo=levels.length?Math.min(...levels):null,hi=levels.length?Math.max(...levels):null;
 const missing=wet.length-levels.length,snow=wet.length?snowText(station.id,lo,missing,wet.length):{kind:'dry',text:'Little or no rain expected.'};
 const days=[...new Set(blocks.map(b=>b.day))].map(day=>{
  const list=blocks.filter(b=>b.day===day),known=list.map(b=>b.freezing).filter(v=>v!==null);
  const name=weekday.format(snapshot.start+day*DAY);
  return `${list.length<4?`Rest of ${name}`:name}: ${inches(list.reduce((s,b)=>s+b.rain,0))}${known.length?`, freezing level ${range(Math.min(...known),Math.max(...known))}${known.length<list.length?' (some hours missing)':''}`:''}`;
 });
 return {id:station.id,name:station.name,total:inches(total),inches:total,
  /** Height (ft) above which snow is possible in the wet hours; null when it is rain to the top, dry or not given. */
  snowLine:lo!==null&&['top','mixed','partial'].includes(snow.kind)?lo-SNOW_BELOW_FT:null,
 freezing:lo===null?wet.length?'Not given':'Little rain':`${range(lo,hi)}${missing?', some hours missing':''}`,snow:snow.kind,snowText:snow.text,
  heaviest:peak.rain>=WET?`Heaviest: ${inches(peak.rain)} from ${clock.format(peak.start)} to ${clock.format(peak.end)}.`:null,days,issued:snapshot.issued,top:BASINS[station.id].top};
}
