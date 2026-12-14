/** Save each new public forecast issue so it can be scored later; nothing here touches county credentials.
 * node --use-system-ca scripts/archive-forecasts.mjs --archive <dir> [--comparison <file or https URL>]
 * Rivers: CNRFC stage/flow forecasts for the river watchlist from NWPS (gauges without a forecast are skipped).
 * Rain: every point and source in the forecast comparison snapshot. Repeats of an issue already saved are skipped.
 * Then river issues whose forecast period the gauge has now reported are checked and scores/rivers.json is rebuilt. */
import {readFile} from 'node:fs/promises';
import {siteJson,bounded} from './lib/snapshot-io.mjs';
import {riverRecord,rainRecords,appendNew} from './lib/forecast-archive.mjs';
import {observedStage,scoreArchive} from './lib/forecast-scores.mjs';

const arg=name=>{const i=process.argv.indexOf(name);return i>0?process.argv[i+1]:undefined;};
const root=arg('--archive'),comparison=arg('--comparison')||new URL('../site/data/comparison-latest.json',import.meta.url).pathname;
if(!root)throw new Error('Pass --archive <directory>.');
const NWPS='https://api.water.noaa.gov/nwps/v1',now=Date.now(),started=now,failures=[];

async function getJson(url){
  const response=await fetch(url,{signal:AbortSignal.timeout(20_000),headers:{accept:'application/json'}});
  return JSON.parse((await bounded(response,8_000_000,url,`${url} exceeded 8 MB`)).toString('utf8'));
}

const {stations}=await siteJson('river-watchlist.json');
const rivers=[],observed=new Map();
for(const {id} of stations){
  try{const h=await getJson(`${NWPS}/gauges/${id.toLowerCase()}/stageflow`),r=riverRecord(id,h,now);if(r)rivers.push(r);observed.set(id,observedStage(h));}
  catch(error){failures.push({source:'nwps',gauge:id,error:error.message});}
}

let rain=[];
try{
  const snapshot=/^https:\/\//.test(comparison)?await getJson(`${comparison}?check=${now}`):JSON.parse(await readFile(comparison,'utf8'));
  if(Date.parse(snapshot.generatedAt)>now+120_000)throw new Error('Comparison snapshot is dated in the future.');
  rain=rainRecords(snapshot,now);
}catch(error){failures.push({source:'comparison',error:error.message});}

const result=await appendNew(root,[...rivers,...rain]);
let scoring=null;
try{scoring=await scoreArchive(root,observed,now);}catch(error){failures.push({source:'scoring',error:error.message});}
console.log(JSON.stringify({event:'forecast-archive',durationMs:Date.now()-started,riverIssues:rivers.length,rainIssues:rain.length,...result,scoring,failures}));
// Fail only when nothing at all could be read, so one bad gauge never stops the rest from being saved.
if(!rivers.length&&!rain.length&&failures.length)process.exitCode=1;
