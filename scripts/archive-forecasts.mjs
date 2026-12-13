/**
 * Keep forecasts so they can be scored later. Public sources only, no credentials.
 * Appends new forecast issues (repeats skipped) as NDJSON under the archive folder, by kind and UTC month:
 *   river/      CNRFC stage/flow forecasts from NWPS, for every watch gauge that publishes one
 *   rain-point/ NWS Hanford grid, HRRR and GFS 6-hour rain at the seven comparison points (Pages snapshot)
 *   cnrfc-qpf/  CNRFC 6-hour QPF: Fresno airport point (QPSRSA) and Tulare/San Joaquin basins (HD0RSA)
 * Each source fails on its own; the run exits non-zero only if every source failed.
 *
 * Usage: node --use-system-ca scripts/archive-forecasts.mjs [--archive DIR] [--comparison PATH_OR_URL]
 */
import {siteJson} from './lib/snapshot-io.mjs';
import {readArchiveKeys,appendRecords,argValue} from './lib/forecast-archive-io.mjs';
import {riverForecastRecord,comparisonRainRecords,parseCnrfcQpf,splitProducts,newRecordsByPath,CNRFC_PRODUCTS} from './lib/forecast-archive.mjs';

const archive=argValue('--archive','archive');
const comparison=argValue('--comparison','https://cof-rylopez.github.io/fresno-storm-watch/data/comparison-latest.json');
const started=Date.now(),timeout=AbortSignal.timeout.bind(AbortSignal);
const getJson=async url=>{const r=await fetch(url,{signal:timeout(30_000)});if(!r.ok)throw new Error(`HTTP ${r.status} for ${url}`);return r.json();};
const getText=async url=>{const r=await fetch(url,{signal:timeout(60_000)});if(!r.ok)throw new Error(`HTTP ${r.status} for ${url}`);return r.text();};

const sources={
  async river(){
    const {stations}=await siteJson('river-watchlist.json'),out=[],errors=[];
    for(const s of stations){
      try{const rec=riverForecastRecord(await getJson(`https://api.water.noaa.gov/nwps/v1/gauges/${s.id.toLowerCase()}/stageflow`),s.id,Date.now());if(rec)out.push(rec);}
      catch(error){errors.push(`${s.id}: ${error.message}`);}
    }
    if(errors.length===stations.length)throw new Error(errors.join('; '));
    return {records:out,warnings:errors};
  },
  async rainPoints(){
    const snapshot=/^https?:/.test(comparison)?await getJson(`${comparison}?check=${Date.now()}`):JSON.parse(await (await import('node:fs/promises')).readFile(comparison,'utf8'));
    return {records:comparisonRainRecords(snapshot),warnings:[]};
  },
  async cnrfcQpf(){
    const out=[];
    for(const {product,keep} of CNRFC_PRODUCTS){
      const text=await getText(`https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py?pil=${product}&limit=6&fmt=text`);
      for(const p of splitProducts(text))out.push(...parseCnrfcQpf(p,product,keep));
    }
    return {records:out,warnings:[]};
  }
};

const seen=await readArchiveKeys(archive),summary={};let failures=0;
for(const [name,run] of Object.entries(sources)){
  try{
    const {records,warnings}=await run();
    const added=await appendRecords(archive,newRecordsByPath(seen,records));
    summary[name]={fetched:records.length,added,...(warnings.length?{warnings}:{})};
  }catch(error){failures++;summary[name]={error:error.message};}
}
console.log(JSON.stringify({event:'forecast-archive',durationMs:Date.now()-started,archive,summary}));
if(failures===Object.keys(sources).length)process.exit(1);
