/** Forecast archive records: compact, line-per-record JSON kept so past forecasts can be scored later.
 * One file per kind and UTC issue day: rivers/, rain/ and cnrfc-qpf/ (scripts/lib/cnrfc-qpf.mjs), each YYYY/YYYY-MM-DD.jsonl.
 * A record's key includes its issue time, so a repeat always lands in the same file and is skipped there. */
import {readFile,appendFile,mkdir} from 'node:fs/promises';
import {join,dirname} from 'node:path';

export const ARCHIVE_VERSION=1;
const MINUTE=60000;
const round=(value,places)=>Number.isFinite(value)?Number(value.toFixed(places)):null;
const iso=ms=>new Date(ms).toISOString();

/** @param {string} gauge @param {object} hydrograph NWPS /stageflow body @param {number} archivedAt
 * @returns {object|null} One CNRFC forecast issue, or null when the gauge has no usable forecast. */
export function riverRecord(gauge,hydrograph,archivedAt){
  const f=hydrograph?.forecast,issued=Date.parse(f?.issuedTime);
  // NWPS sends 0001-01-01 for gauges without a forecast; anything before 2000 or in the future is not an issue.
  if(!/^[A-Z0-9]{5}$/.test(gauge)||!Number.isFinite(issued)||issued<Date.UTC(2000,0,1)||issued>archivedAt+10*MINUTE)return null;
  const rows=(Array.isArray(f.data)?f.data:[]).map(p=>[Date.parse(p.validTime),round(Number(p.primary),3),round(Number(p.secondary),4)])
    .filter(([t,stage,flow])=>Number.isFinite(t)&&(stage!==null&&stage>-999||flow!==null&&flow>-999)).sort((a,b)=>a[0]-b[0]);
  if(!rows.length)return null;
  const t0=rows[0][0];
  return {v:ARCHIVE_VERSION,kind:'river',gauge,issued:iso(issued),archived:iso(archivedAt),
    stageUnits:f.primaryUnits||'',flowUnits:f.secondaryUnits||'',t0:iso(t0),
    // [minutes after t0, stage, flow]
    points:rows.map(([t,stage,flow])=>[Math.round((t-t0)/MINUTE),stage,flow])};
}

/** @param {object} snapshot site/data/comparison-latest.json @param {number} archivedAt @returns {object[]} One record per point and source issue that carries rain. */
export function rainRecords(snapshot,archivedAt){
  if(snapshot?.schemaVersion!==1||!Array.isArray(snapshot.points))throw new Error('Unexpected comparison snapshot schema.');
  const out=[];
  for(const {point,rows} of snapshot.points){
    if(!point?.id||!Array.isArray(rows))continue;
    for(const row of rows){
      const issued=Number(row?.issued),blocks=Array.isArray(row?.rain)?row.rain.filter(b=>Number.isFinite(b?.start)&&Number.isFinite(b?.end)&&b.end>b.start&&Number.isFinite(b?.value)):[];
      if(row?.error||!row?.id||!Number.isFinite(issued)||issued>archivedAt+10*MINUTE||!blocks.length)continue;
      blocks.sort((a,b)=>a.start-b.start);
      const t0=blocks[0].start;
      out.push({v:ARCHIVE_VERSION,kind:'rain',point:point.id,source:row.id,issued:iso(issued),archived:iso(archivedAt),
        latitude:point.latitude,longitude:point.longitude,units:'in',t0:iso(t0),
        // [minutes after t0, length in minutes, inches]
        blocks:blocks.map(b=>[Math.round((b.start-t0)/MINUTE),Math.round((b.end-b.start)/MINUTE),round(b.value,3)])});
    }
  }
  return out;
}

/** @param {object} record @returns {string} */
export const recordKey=r=>r.kind==='river'?`river|${r.gauge}|${r.issued}`:r.kind==='cnrfc-qpf'?`cnrfc-qpf|${r.product}|${r.id}|${r.issued}`:`rain|${r.point}|${r.source}|${r.issued}`;

/** @param {object} record @returns {string} Path relative to the archive root. */
export function recordPath(r){
  const day=r.issued.slice(0,10);
  return join(r.kind==='river'?'rivers':r.kind==='cnrfc-qpf'?'cnrfc-qpf':'rain',day.slice(0,4),`${day}.jsonl`);
}

/** @param {string} root @param {object[]} records @returns {Promise<{added:number,skipped:number,files:string[]}>} Append only records whose key is new. */
export async function appendNew(root,records){
  const byFile=new Map();
  for(const r of records){const p=recordPath(r);if(!byFile.has(p))byFile.set(p,[]);byFile.get(p).push(r);}
  let added=0,skipped=0;const files=[];
  for(const [rel,list] of [...byFile].sort(([a],[b])=>a.localeCompare(b))){
    const file=join(root,rel),seen=new Set();
    try{for(const line of (await readFile(file,'utf8')).split('\n'))if(line.trim())seen.add(recordKey(JSON.parse(line)));}
    catch(error){if(error.code!=='ENOENT')throw error;}
    const fresh=[];
    for(const r of list){const k=recordKey(r);if(seen.has(k)){skipped++;continue;}seen.add(k);fresh.push(r);}
    if(!fresh.length)continue;
    await mkdir(dirname(file),{recursive:true});
    await appendFile(file,fresh.map(r=>JSON.stringify(r)).join('\n')+'\n','utf8');
    added+=fresh.length;files.push(rel);
  }
  return {added,skipped,files};
}

/** @param {object} record @returns {{time:number,stage:number|null,flow:number|null}[]} Absolute times back from a river record. */
export const riverPoints=r=>{const t0=Date.parse(r.t0);return r.points.map(([m,stage,flow])=>({time:t0+m*MINUTE,stage,flow}));};
/** @param {object} record @returns {{start:number,end:number,value:number}[]} */
export const rainBlocks=r=>{const t0=Date.parse(r.t0);return r.blocks.map(([m,len,value])=>({start:t0+m*MINUTE,end:t0+(m+len)*MINUTE,value}));};
