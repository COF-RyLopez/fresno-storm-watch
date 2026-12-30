/** CNRFC basin rain (6-hour blocks, 6 days) and freezing levels for the creeks in basin-rain-model.js. Three public files, none with the
 * header a browser would need: the QPF table (CSV), and two text products, HD0 (6-hour freezing levels, days 1 to 3) and HD6 (daily, days
 * 1 to 6). The three are posted together but fetched apart, so a text product's freezing levels are used only when it was issued with the
 * table, covers the same days and repeats the same rain. */
import {BASIN_IDS,BASIN_MAX_AGE,BLOCKS,STEP,validateBasinRain} from '../site/lib/basin-rain-model.js';
import {bounded,loadPrevious,writeAtomic} from './lib/snapshot-io.mjs';

const OUTPUT=new URL('../site/data/basin-rain-latest.json',import.meta.url);
const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/basin-rain-latest.json';
const ROOT='https://www.cnrfc.noaa.gov/',MAX_BYTES=3_000_000,TIMEOUT_MS=30_000;
const SAFE=/^CNRFC basin rain (HTTP \d{3}|reply too large|table has an unexpected layout|table is too old)$/;
const say=error=>error?.name==='TimeoutError'?'CNRFC basin rain request timed out':SAFE.test(error?.message)?error.message:'CNRFC basin rain could not be read';
const layout=()=>{throw Error('CNRFC basin rain table has an unexpected layout');};
/** "12/29/2026 18:00" with an optional " UTC". */
const utc=text=>{const m=text?.trim().match(/^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)(?: UTC)?$/);return m?Date.UTC(+m[3],m[1]-1,+m[2],+m[4],+m[5]):NaN;};
const DAY=24*3_600_000,ISSUE_SLACK=10*60_000; // issues have come as little as 24 minutes apart
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],ZONES={UTC:0,PST:8,PDT:7};
const amount=text=>/^\s*\d+(\.\d+)?\s*$/.test(text??'')?Number(text):null;

/** @returns {{issued:number,start:number,rain:Map<string,number[]>}} */
export function parseQpfTable(csv){
 const rows=csv.split(/\r?\n/).map(l=>l.split(',')),starts=rows.find(r=>r[0].startsWith('Start Time (UTC)'))?.slice(3,3+BLOCKS).map(utc);
 const issued=utc(rows[0]?.[0].startsWith('Forecast Issued')?rows[0][1]:'');
 // Day 1 is the 12Z day the forecast was issued in.
 if(!Number.isFinite(issued)||starts?.length!==BLOCKS||!(issued>=starts[0]&&issued<starts[0]+DAY)||starts.some((t,k)=>t!==starts[0]+k*STEP))layout();
 const rain=new Map();
 for(const id of BASIN_IDS){
  const found=rows.filter(r=>r[0].trim()===id);
  const values=found[0]?.slice(3,3+BLOCKS).map(amount);
  if(found.length!==1||values.length!==BLOCKS||values.includes(null))layout();
  rain.set(id,values);
 }
 return {issued,start:starts[0],rain};
}
const plain=html=>html.replace(/<[^>]*>/g,'');
/** Rows of numbers for one creek, in order. */
const lines=(text,id)=>plain(text).split(/\r?\n/).filter(l=>l.startsWith(id+' ')).map(l=>l.slice(id.length).split(':')[0].split(/[\s/]+/).filter(Boolean).map(amount));

/** The 6-hour product is this table's: its header time (day, hour, minute) is the issue time, and both its tables start on the same day. */
export function sixHourIssue(text,{issued,start}){
 const body=plain(text),head=body.match(/^FSUS\d\d KRSA (\d\d)(\d\d)(\d\d)\s*$/m),at=new Date(issued);
 // The header has no month, so take the day nearest the table's issue.
 const near=head&&[-1,0,1].some(m=>Math.abs(Date.UTC(at.getUTCFullYear(),at.getUTCMonth()+m,+head[1],+head[2],+head[3])-issued)<=ISSUE_SLACK);
 const day=new Date(start).toISOString().slice(0,10).replaceAll('-','');
 const tables=[...body.matchAll(/^\.BR RSA (\d{8}) Z .*\r?\n\.BR1\s+\/DH(\d\d)\/(\w+)/gm)].map(m=>m.slice(1).join(' '));
 return Boolean(near)&&tables.length===2&&tables[0]===`${day} 18 PPQFE`&&tables[1]===`${day} 12 HZIFE`;
}
/** The daily product is this table's: its printed issue time matches, and its day 1 is the 12Z day that time falls in. */
export function dailyIssue(text,{issued,start}){
 const body=plain(text),m=body.match(/Freezing Level Forecasts\.\s+(\d{1,2})(\d\d) (UTC|PST|PDT) \w{3} (\w{3}) +(\d{1,2}) (\d{4})/);
 if(!m||!MONTHS.includes(m[4])||!/^All days begin at 0(400 PST|500 PDT)/m.test(body))return false;
 const at=Date.UTC(+m[6],MONTHS.indexOf(m[4]),+m[5],+m[1]+ZONES[m[3]],+m[2]);
 return Math.abs(at-issued)<=ISSUE_SLACK&&at>=start-ISSUE_SLACK&&at<start+DAY+ISSUE_SLACK;
}
/** Days 1 to 3: 13 levels at the 6-hour marks. A block takes the lower of its two ends. @returns {(number|null)[]|null} feet */
export function sixHourLevels(text,id,rain){
 const [amounts,levels]=lines(text,id);
 if(amounts?.length!==12||levels?.length!==13||levels.includes(null)||amounts.some((v,k)=>v===null||Math.abs(v-rain[k])>.006))return null;
 return rain.slice(0,12).map((_,k)=>Math.round(Math.min(levels[k],levels[k+1])*1000));
}
/** Days 1 to 6: one mean level a day. @returns {number[]|null} feet */
export function dailyLevels(text,id,rain){
 const [row]=lines(text,id);
 if(row?.length!==12||row.includes(null))return null;
 const same=row.slice(0,6).every((v,d)=>Math.abs(v-rain.slice(d*4,d*4+4).reduce((a,b)=>a+b,0))<.056);
 return same?row.slice(6).map(v=>Math.round(v*1000)):null;
}

export async function collectBasinRain({previous=null,fetchImpl=fetch,now=Date.now()}={}){
 const snapshot={schemaVersion:1,source:'NOAA California Nevada River Forecast Center basin rain and freezing level forecasts',generatedAt:new Date(now).toISOString(),error:null,issued:previous?.issued??null,start:previous?.start??null,basins:previous?.basins??[]};
 const read=async path=>(await bounded(await fetchImpl(ROOT+path,{cache:'no-store',headers:{'User-Agent':'storm-check'},signal:AbortSignal.timeout(TIMEOUT_MS)}),MAX_BYTES,'CNRFC basin rain','CNRFC basin rain reply too large')).toString();
 try{
  const [table,...texts]=await Promise.all([read('data/cnrfc_qpf.csv'),...['RNOHD0RSA','RNOHD6RSA'].map(p=>read(`awipsProducts/${p}.php`).catch(()=>''))]);
  const {issued,start,rain}=parseQpfTable(table);
  if(now-issued>BASIN_MAX_AGE)throw Error('CNRFC basin rain table is too old');
  const same=[sixHourIssue(texts[0],{issued,start}),dailyIssue(texts[1],{issued,start})];
  const basins=BASIN_IDS.map(id=>{
   const values=rain.get(id),six=same[0]?sixHourLevels(texts[0],id,values):null,daily=same[1]?dailyLevels(texts[1],id,values):null;
   return {id,rain:values,freezing:values.map((_,k)=>(k<12?six?.[k]:null)??daily?.[Math.floor(k/4)]??null)};
  });
  return validateBasinRain({...snapshot,issued,start,basins},now);
 }catch(error){snapshot.error=say(error);return validateBasinRain(snapshot,now);}
}

export async function run({output=OUTPUT,fetchImpl=fetch,now=Date.now(),log=console.log}={}){
 const previous=await loadPrevious(output,d=>validateBasinRain(d,now),'Previous basin rain snapshot unavailable:',{url:PUBLISHED,future:'Published collection time is in the future.',warning:'Published prior basin rain snapshot unavailable; using local fallback:'});
 const snapshot=await collectBasinRain({previous,fetchImpl,now});
 await writeAtomic(output,JSON.stringify(snapshot)+'\n');
 log(JSON.stringify({event:'basin-rain-collection',error:snapshot.error,issued:snapshot.issued&&new Date(snapshot.issued).toISOString(),basins:snapshot.basins.length,levelsMissing:snapshot.basins.filter(b=>b.freezing.includes(null)).map(b=>b.id)}));
 return snapshot;
}
if(import.meta.main)await run();
