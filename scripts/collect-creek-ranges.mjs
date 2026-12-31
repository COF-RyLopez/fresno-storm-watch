/** CNRFC ensemble (HEFS) peaks for the Fresno creeks in creek-range-model.js. CNRFC posts one zipped CSV per river group and run,
 * without the header a browser would need to read it. The files are 1 to 4 MB, so an unchanged run is not downloaded again. */
import {inflateRawSync} from 'node:zlib';
import {RANGE_CREEKS,RANGE_HOURS,RANGE_MAX_AGE,RANGE_NOTE,validateCreekRanges} from '../site/lib/creek-range-model.js';
import {riverNumber} from '../site/lib/river-model.js';
import {bounded,loadPrevious,writeAtomic} from './lib/snapshot-io.mjs';

const OUTPUT=new URL('../site/data/creek-ranges-latest.json',import.meta.url);
const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/creek-ranges-latest.json';
const FILES='https://www.cnrfc.noaa.gov/csv/',NWPS='https://api.water.noaa.gov/nwps/v1/gauges/';
const HOUR=3_600_000,STEP=6*HOUR,MAX_ZIP=20_000_000,MAX_CSV=80_000_000,TIMEOUT_MS=45_000,HEADERS={'User-Agent':'storm-check'};

/** Only these phrases reach the public file and log. */
const SAFE=/^(CNRFC (HTTP \d{3}|file too large|file is not a readable zip|file has an unexpected layout|has no recent run posted))$/;
const say=error=>error?.name==='TimeoutError'?'CNRFC request timed out':SAFE.test(error?.message)?error.message:'CNRFC file could not be read';

/** The one file inside a zip, found through its central directory. @param {Buffer} zip @returns {Buffer} */
export function unzipOne(zip){
 const fail=()=>{throw Error('CNRFC file is not a readable zip');};
 let end=zip.length-22;while(end>=0&&zip.readUInt32LE(end)!==0x06054b50)end--;
 if(end<0||zip.readUInt16LE(end+10)!==1)fail();
 const dir=zip.readUInt32LE(end+16);
 if(dir+46>zip.length||zip.readUInt32LE(dir)!==0x02014b50)fail();
 const method=zip.readUInt16LE(dir+10),size=zip.readUInt32LE(dir+20),local=zip.readUInt32LE(dir+42);
 if(local+30>zip.length||zip.readUInt32LE(local)!==0x04034b50)fail();
 const start=local+30+zip.readUInt16LE(local+26)+zip.readUInt16LE(local+28),body=zip.subarray(start,start+size);
 if(body.length!==size)fail();
 if(method===0)return body;
 if(method!==8)fail();
 try{return inflateRawSync(body,{maxOutputLength:MAX_CSV});}catch{return fail();}
}

/** Highest flow of each run over the window. @returns {Map<string,{flow:number,time:number}[]>} cfs by creek id. */
export function runPeaks(csv,ids,cycle){
 const fail=()=>{throw Error('CNRFC file has an unexpected layout');};
 const lines=csv.split(/\r?\n/),head=lines[0]?.split(',')??[],kinds=lines[1]?.split(',')??[];
 if(head[0]?.trim()!=='GMT')fail();
 const columns=new Map(ids.map(id=>[id,head.flatMap((h,i)=>h.trim()===id?[i]:[])]));
 for(const list of columns.values())if(list.length<20||list.some(i=>kinds[i]?.trim()!=='QINE'))fail();
 const out=new Map(ids.map(id=>[id,columns.get(id).map(()=>null)])),end=cycle+RANGE_HOURS*HOUR;let last=0;
 for(const line of lines.slice(2)){
  if(!line)continue;
  const cells=line.split(','),time=Date.parse(cells[0].trim().replace(' ','T')+'Z');
  if(!Number.isFinite(time))fail();
  if(time<cycle||time>end)continue;
  last=Math.max(last,time);
  for(const [id,list] of columns)list.forEach((column,run)=>{
   const value=cells[column]?.trim()?riverNumber(Number(cells[column])):null;
   if(value===null||value<0)fail();
   const peaks=out.get(id);if(!peaks[run]||value*1000>peaks[run].flow)peaks[run]={flow:value*1000,time};
  });
 }
 if(last<end-HOUR)fail();
 return out;
}

/** Straight line between rating-table rows; nothing is guessed outside the table. */
export function rated(table,value,from,to){
 const i=table.findIndex(r=>r[from]>=value);
 if(i<0||(i===0&&table[0][from]!==value))return null;
 if(table[i][from]===value)return table[i][to];
 const a=table[i-1],b=table[i];
 return a[to]+(b[to]-a[to])*(value-a[from])/(b[from]-a[from]);
}
/** @param {object} raw NWPS ratings reply @returns {{stage:number,flow:number}[]} ft and cfs, rising. */
export function ratingTable(raw){
 if(raw?.stageUnits!=='ft'||raw.flowUnits!=='cfs'||!Array.isArray(raw.data))throw Error('Rating table unavailable');
 const rows=raw.data.map(r=>({stage:riverNumber(r?.stage),flow:riverNumber(r?.flow)})).filter(r=>r.stage!==null&&r.flow!==null).sort((a,b)=>a.stage-b.stage);
 const rising=rows.filter((r,i)=>!i||r.flow>rows[i-1].flow);
 if(rising.length<2)throw Error('Rating table unavailable');
 return rising;
}

/** 1 in 2, 1 in 4 and 1 in 10 of the runs peak above these. */
export function summarize(id,cycle,peaks,table=null,actionStage=null){
 const flows=peaks.map(p=>p.flow).sort((a,b)=>a-b),at=share=>flows[Math.min(flows.length-1,Math.floor(share*flows.length))];
 const levels={half:at(.5),quarter:at(.75),tenth:at(.9)},times=peaks.filter(p=>p.flow>0).map(p=>p.time).sort((a,b)=>a-b);
 const actionFlow=table&&actionStage!==null?rated(table,actionStage,'stage','flow'):null;
 return {id,cycle,runs:peaks.length,flow:Object.fromEntries([...Object.entries(levels),['highest',flows.at(-1)]].map(([k,v])=>[k,Math.round(v)])),
  stage:Object.fromEntries(Object.entries(levels).map(([k,v])=>{const s=table?rated(table,v,'flow','stage'):null;return [k,s===null?null:Math.round(s*100)/100];})),
  // Middle half of the runs. Not given when most runs keep the creek dry.
  peak:levels.half>=1?{from:times[Math.floor(times.length*.25)],to:times[Math.floor(times.length*.75)]}:null,
  action:actionFlow===null?null:{stage:actionStage,runs:flows.filter(f=>f>=actionFlow).length}};
}

export async function collectCreekRanges({previous=null,fetchImpl=fetch,now=Date.now()}={}){
 const request=(url,init={})=>fetchImpl(url,{cache:'no-store',headers:HEADERS,signal:AbortSignal.timeout(TIMEOUT_MS),...init});
 const json=async path=>JSON.parse((await bounded(await request(NWPS+path),5_000_000,'NWPS','NWPS reply too large')).toString());
 const collect=async group=>{
  const ids=RANGE_CREEKS.filter(c=>c.group===group).map(c=>c.id),prior=previous?.files?.[group];
  const kept=(previous?.points??[]).filter(p=>ids.includes(p.id));
  let found=null;
  for(let cycle=Math.floor(now/STEP)*STEP;cycle>=now-RANGE_MAX_AGE&&!found;cycle-=STEP){
   const url=`${FILES}${new Date(cycle).toISOString().slice(0,13).replace(/[-T]/g,'')}_${group}_hefs_csv_hourly.zip`;
   const reply=await request(url,{method:'HEAD'});
   if(reply.ok)found={cycle,url,modified:reply.headers.get('last-modified')??''};
   else if(reply.status!==404)throw Error(`CNRFC HTTP ${reply.status}`);
  }
  if(!found)throw Error('CNRFC has no recent run posted');
  if(prior?.complete&&prior.cycle===found.cycle&&prior.modified===found.modified&&kept.length===ids.length)return {points:kept,file:prior};
  const zip=await bounded(await request(found.url),MAX_ZIP,'CNRFC','CNRFC file too large');
  const peaks=runPeaks(unzipOne(zip).toString(),ids,found.cycle);
  let complete=true;
  const points=await Promise.all(ids.map(async id=>{
   let table=null,action=null;
   // Heights come from the rating table NWPS publishes. Without it the flows still stand, and the next run tries again.
   try{const [ratings,meta]=await Promise.all([json(`${id}/ratings?onlyTenths=true`),json(id)]);table=ratingTable(ratings);
    if(meta?.flood?.stageUnits==='ft')action=riverNumber(meta.flood.categories?.action?.stage);}
   catch{complete=false;}
   return summarize(id,found.cycle,peaks.get(id),table,action);
  }));
  return {points,file:{cycle:found.cycle,modified:found.modified,complete}};
 };
 const groups=[...new Set(RANGE_CREEKS.map(c=>c.group))],results=await Promise.allSettled(groups.map(collect));
 const snapshot={schemaVersion:1,source:'NOAA California Nevada River Forecast Center ensemble forecasts',note:RANGE_NOTE,generatedAt:new Date(now).toISOString(),error:null,files:{},points:[]};
 results.forEach((r,i)=>{
  const group=groups[i];
  if(r.status==='fulfilled'){snapshot.files[group]=r.value.file;snapshot.points.push(...r.value.points);return;}
  snapshot.error=say(r.reason);
  // Keep the last good numbers with their own run time; Command drops them once they are old.
  if(previous?.files?.[group])snapshot.files[group]=previous.files[group];
  snapshot.points.push(...(previous?.points??[]).filter(p=>RANGE_CREEKS.some(c=>c.id===p.id&&c.group===group)));
 });
 return validateCreekRanges(snapshot,now);
}

export async function run({output=OUTPUT,fetchImpl=fetch,now=Date.now(),log=console.log}={}){
 const previous=await loadPrevious(output,d=>validateCreekRanges(d,now),'Previous creek range snapshot unavailable:',{url:PUBLISHED,future:'Published collection time is in the future.',warning:'Published prior creek range snapshot unavailable; using local fallback:'});
 const snapshot=await collectCreekRanges({previous,fetchImpl,now});
 await writeAtomic(output,JSON.stringify(snapshot)+'\n');
 log(JSON.stringify({event:'creek-range-collection',error:snapshot.error,creeks:snapshot.points.map(p=>`${p.id} ${new Date(p.cycle).toISOString().slice(0,13)}Z`)}));
 return snapshot;
}
if(import.meta.main)await run();
