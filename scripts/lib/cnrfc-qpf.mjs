/** CNRFC rain forecasts (QPF) for the forecast archive, and scoring of the Fresno airport point forecast.
 * Source: CNRFC SHEF text products, as archived by the Iowa Environmental Mesonet (years of history, no key).
 *   QPSRSA  point QPF; the FAT row is Fresno Yosemite International
 *   HD0RSA  basin QPF, days 1-3; rows under the Tulare and San Joaquin headings are kept
 * Records: {v, kind:'cnrfc-qpf', product, id, section?, issued, archived, units:'in', t0, stepHours:6, values}
 * where values[k] is the 6-hour total ending t0 + (k+1)*6 h. Reference only: nothing here feeds alerts or rankings. */
import {ARCHIVE_VERSION} from './forecast-archive.mjs';

const HOUR=3_600_000;
const round=(v,d=2)=>{const k=10**d;return Math.round(v*k)/k;};
const num=v=>{const n=typeof v==='number'?v:Number(v);return Number.isFinite(n)&&n>-999?n:null;};

/** Products and rows kept in the archive. */
export const CNRFC_PRODUCTS=[
  {product:'QPSRSA',keep:{ids:new Set(['FAT'])}},
  {product:'HD0RSA',keep:{sections:new Set(['Tulare','San Joaquin'])}}
];

/** @param {string} text IEM retrieve.py fmt=text download @returns {string[]} one string per product */
export const splitProducts=text=>text.split('\u0001').map(s=>s.replace(/\u0003/g,'').trim()).filter(Boolean);

/** @param {string} ymd YYYYMMDD of the .BR line @param {string} dc /DC stamp MMDDHHNN (UTC) @returns {number}
 * /DC has no year: take the year that puts it closest to the .BR date (handles New Year). */
function dcTime(ymd,dc){
  const y=+ymd.slice(0,4),ref=Date.UTC(y,+ymd.slice(4,6)-1,+ymd.slice(6,8));
  const [mo,d,h,mi]=[0,2,4,6].map(i=>+dc.slice(i,i+2));
  return [-1,0,1].map(k=>Date.UTC(y+k,mo-1,d,h,mi)).sort((a,b)=>Math.abs(a-ref)-Math.abs(b-ref))[0];
}

/**
 * Parse the 6-hour QPF block of a CNRFC SHEF product. Header `.BR RSA 20261211 Z /DC12111400` then
 * `/DH18/PPQFE/DRH+06/PPQFE...` gives each column's period end. The freezing-level block that follows is ignored.
 * @param {string} text @param {string} product @param {{ids?:Set<string>,sections?:Set<string>}} [keep] neither keeps all rows
 * @param {number} [archivedAt] @returns {object[]} cnrfc-qpf records
 */
export function parseCnrfcQpf(text,product,keep={},archivedAt=Date.now()){
  const {ids=null,sections=null}=keep,lines=text.replace(/\r/g,'').split('\n');
  const start=lines.findIndex((l,i)=>/^\.BR RSA \d{8} Z \/DC\d{8}/.test(l)&&lines.slice(i+1,i+3).some(n=>n.includes('PPQFE')));
  if(start<0)return [];
  const [,ymd,dc]=lines[start].match(/^\.BR RSA (\d{8}) Z \/DC(\d{8})/);
  let header='',i=start+1;
  for(;i<lines.length&&/^\.BR\d/.test(lines[i]);i++)header+=lines[i].replace(/^\.BR\d\s*/,'');
  const dh=header.match(/\/DH(\d{2})/);
  if(!dh)return [];
  const offsets=[0,...[...header.matchAll(/\/DRH\+(\d+)/g)].map(m=>+m[1])];
  if(offsets.some((h,k)=>h!==k*6))return [];// only evenly spaced 6-hour columns
  const firstEnd=Date.UTC(+ymd.slice(0,4),+ymd.slice(4,6)-1,+ymd.slice(6,8),+dh[1]);
  const issued=new Date(dcTime(ymd,dc)).toISOString(),t0=new Date(firstEnd-6*HOUR).toISOString(),archived=new Date(archivedAt).toISOString();
  const out=[];let section='';
  for(;i<lines.length;i++){
    const line=lines[i];
    if(/^\.(END|BR )/.test(line))break;
    const heading=line.match(/^:-+\s+(.+?)\s+-+\s*$/);
    if(heading){section=heading[1];continue;}
    const m=line.match(/^([A-Z0-9]{3,5})\s+([-\d. /]+?)(?::\s*[-\d.]+)?\s*$/);
    if(!m||((ids||sections)&&!(ids?.has(m[1])||sections?.has(section))))continue;
    const values=m[2].split('/').map(v=>num(v.trim()));
    if(values.length!==offsets.length)continue;
    out.push({v:ARCHIVE_VERSION,kind:'cnrfc-qpf',product,id:m[1],...(section?{section}:{}),issued,archived,units:'in',t0,stepHours:6,values});
  }
  return out;
}

/** Daily 12Z-to-12Z totals for lead days 1..n; day 1 starts at the record's first column (12Z on the issue day).
 * @param {object} record @param {number} [days] @returns {{lead:number,start:number,end:number,inches:number}[]} complete days only */
export function dailyQpf(record,days=3){
  const t0=Date.parse(record.t0);
  if(!Number.isFinite(t0)||record.stepHours!==6||!Array.isArray(record.values))return [];
  const out=[];
  for(let lead=1;lead<=days;lead++){
    const day=record.values.slice((lead-1)*4,lead*4);
    if(day.length!==4||day.some(v=>!Number.isFinite(v)))continue;
    const start=t0+(lead-1)*24*HOUR;
    out.push({lead,start,end:start+24*HOUR,inches:round(day.reduce((s,v)=>s+v,0))});
  }
  return out;
}

/** IEM ASOS CSV (station,valid,p01i; routine hourly reports, UTC) to hour-ending time -> inches. Trace counts as 0.
 * @param {string} csv @returns {{hours:Map<number,number>}} */
export function parseAsosHourly(csv){
  const hours=new Map();
  for(const line of csv.split('\n').slice(1)){
    const [,valid,p]=line.split(',');
    if(!valid||!p||p.trim()==='M')continue;
    const t=Date.parse(valid.trim().replace(' ','T')+'Z');
    const v=p.trim()==='T'?0:Number(p);
    if(Number.isFinite(t)&&Number.isFinite(v)){const end=Math.ceil(t/HOUR)*HOUR;hours.set(end,Math.max(hours.get(end)??0,v));}
  }
  return {hours};
}

/** @returns {number|null} Observed total for a window; null with fewer than 20 hourly reports. */
export function observedTotal(obs,start,end){
  let n=0,sum=0;
  for(let t=start+HOUR;t<=end;t+=HOUR)if(obs.hours.has(t)){n++;sum+=obs.hours.get(t);}
  return n>=20?round(sum):null;
}

/** @param {{forecast:number,observed:number}[]} pairs @param {number} wet inches that count as a rain day @returns {object} */
export function scoreDaily(pairs,wet=0.1){
  let hits=0,misses=0,falseAlarms=0,correctDry=0,abs=0,f=0,o=0;
  for(const p of pairs){
    const fw=p.forecast>=wet,ow=p.observed>=wet;
    if(fw&&ow)hits++;else if(ow)misses++;else if(fw)falseAlarms++;else correctDry++;
    abs+=Math.abs(p.forecast-p.observed);f+=p.forecast;o+=p.observed;
  }
  const n=pairs.length;
  return {days:n,wetThreshold:wet,observedWetDays:hits+misses,forecastWetDays:hits+falseAlarms,hits,misses,falseAlarms,correctDry,
    hitRate:hits+misses?round(hits/(hits+misses)):null,falseAlarmRatio:hits+falseAlarms?round(falseAlarms/(hits+falseAlarms)):null,
    forecastTotal:round(f),observedTotal:round(o),totalBias:o?round(f/o):null,meanAbsError:n?round(abs/n,3):null};
}
