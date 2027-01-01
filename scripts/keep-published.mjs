/** Put back the last published copy of every feed whose collection step failed, so one bad source cannot empty or stop a deploy.
 *  Each Pages deploy replaces the whole site: without this, a failed step would publish the old copy committed to git, or nothing.
 *  Files are restored unchanged, so their own dates still tell the app how old they are.
 *  Usage (pages.yml): STEPS='${{ toJSON(steps) }}' node scripts/keep-published.mjs [step-id ...]   (no ids: every failed step) */
import {createHash} from 'node:crypto';
import {appendFile,mkdir,writeFile} from 'node:fs/promises';
import {posix} from 'node:path';
import {writeAtomic} from './lib/snapshot-io.mjs';

const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/',MAX_BYTES=20_000_000;
const DATA=new URL('../site/data/',import.meta.url);
const frames=doc=>doc.frames.map(f=>({file:f.file,sha256:f.sha256}));

/** Step id → its index file under site/data/, and the files that index names (relative to the index). null: nothing to restore. */
export const FEEDS={
  reservoirs:{index:'reservoir-latest.json'},
  'watershed-timeline':{index:'watershed-timeline.json'},
  sandbags:{index:'county-sandbags-latest.json'},
  'command-context':{index:'command-context.json'},
  power:{index:'power-latest.json'},
  'power-network':{index:'power-network.json'},
  wind:{index:'wind-latest.json'},
  hrrr:{index:'hrrr/latest.json',files:frames},
  'hrrr-clouds':{index:'hrrr-clouds/latest.json',files:doc=>[...frames(doc),...doc.frames.flatMap(f=>f.wide?[{file:f.wide.file,sha256:f.wide.sha256}]:[])]},
  'gfs-wide':{index:'gfs-wide/latest.json',files:frames},
  mrms:{index:'mrms/latest.json',files:doc=>[...frames(doc),{file:doc.total}]},
  'planning-questions':{index:'planning/questions.json'},
  comparisons:{index:'comparison-latest.json'},
  'map-pilot':{index:'map-pilot-latest.json'},
  'ndfd-snow':{index:'ndfd-snow/manifest.json',files:doc=>doc.frames.flatMap(f=>[{file:f.file},...(f.wideFile?[{file:f.wideFile}]:[])])},
  snodas:{index:'snodas/latest.json',files:doc=>doc.days.flatMap(d=>[d.change,d.water]).filter(Boolean).map(file=>({file}))},
  'satellite-water':{index:'satellite-water/latest.json'},
  'soil-saturation':{index:'soil-saturation/latest.json',files:doc=>[...doc.days,...(doc.flag?[doc.flag]:[])].map(d=>({file:d.file}))},
  'burn-scars':{index:'burn-scars-latest.json'},
  // The baseline for "what changed": an old copy still tells which forecast is newer.
  'forecast-history':{index:'forecast-history.json'},
  // The email alert says our estimate is missing rather than read an old one.
  'scar-estimate':null,
  briefing:{index:'hanford-briefing.json',files:doc=>doc.document?[{file:'hanford-briefing-current.pdf',sha256:doc.document.sha256},
    ...(doc.document.previews??[]).map(p=>({file:p.path.replace(/^\.\/data\//,'')}))]:[]},
  probability:{index:'precip-probability.json',files:doc=>doc.records.map(r=>({file:r.file,sha256:r.sha256}))},
  // The briefing itself was collected; the app offers the original PDF when page pictures are missing.
  'briefing-previews':null,
  // Each reading keeps its own time, so an old copy shows as old.
  'basin-rain':{index:'basin-rain-latest.json'},
  'creek-ranges':{index:'creek-ranges-latest.json'},
  'creek-sensors':{index:'creek-sensors-latest.json'},
  'station-wind':{index:'station-wind-latest.json'},
  'city-posts':{index:'city-posts-latest.json'},
  // Live reports can be withdrawn by their publisher (or by WAZE_PUBLISH), so an old copy is never put back.
  waze:null,calls:null,unheard:null,'state-roads':null,'report-alerts':null,
  // Current for minutes only, or the app reads the publisher directly without them.
  'cloud-tops':null,'radar-volume':null,'prepared-rain':null,'weather-replay':null,'google-tiles':null,
};

/** @param {string} root index folder @param {string} file @returns {string} Path under site/data/; refuses anything outside it. */
function inside(root,file){
  const path=typeof file==='string'?posix.normalize(posix.join(root,file)):'';
  if(!/^[\w-][\w./-]*$/.test(path)||path.includes('..'))throw Error('Unexpected file name in published index');
  return path;
}

/** Download the whole published set before writing any of it; the index goes last so it never names a missing file. */
export async function restore(id,{fetchImpl=fetch,data=DATA}={}){
  const {index,files}=FEEDS[id],signal=AbortSignal.timeout(60_000);
  const get=async path=>{
    const response=await fetchImpl(`${PUBLISHED}${path}?check=${Date.now()}`,{signal});
    if(!response.ok)throw Error(`${path} HTTP ${response.status}`);
    const bytes=Buffer.from(await response.arrayBuffer());
    if(!bytes.length||bytes.length>MAX_BYTES)throw Error(`${path} has an unexpected size`);
    return bytes;
  };
  const raw=await get(index),doc=JSON.parse(raw);
  // A copy that itself only records a failure is not a good copy, unless it also carries retained data.
  if(doc.error&&!doc.document&&!doc.frames&&!doc.rows)throw Error('the published copy is also marked unavailable');
  const wanted=(files?.(doc)??[]).map(f=>({...f,path:inside(posix.dirname(index),f.file)})),saved=[];
  for(let i=0;i<wanted.length;i+=8)saved.push(...await Promise.all(wanted.slice(i,i+8).map(async f=>{
    const bytes=await get(f.path);
    if(f.sha256&&createHash('sha256').update(bytes).digest('hex')!==f.sha256)throw Error(`${f.path} does not match its index`);
    return [f.path,bytes];
  })));
  for(const [path,bytes] of saved){const url=new URL(path,data);await mkdir(new URL('.',url),{recursive:true});await writeFile(url,bytes);}
  const url=new URL(index,data);await mkdir(new URL('.',url),{recursive:true});await writeAtomic(url,raw);
  return doc.generatedAt??doc.lastSuccessAt??doc.checkedAt??doc.run??null;
}

/** @param {Record<string,{outcome:string}>} steps GitHub's steps context @param {string[]} [only] @returns {string[]} Failed feed steps. */
export const failedFeeds=(steps,only=[])=>Object.keys(FEEDS).filter(id=>steps[id]&&!['success','skipped'].includes(steps[id].outcome)&&(!only.length||only.includes(id)));

async function main(){
  const failed=failedFeeds(JSON.parse(process.env.STEPS||'{}'),process.argv.slice(2));
  for(const id of failed){
    let result;
    if(!FEEDS[id])result='published without it';
    else try{const from=await restore(id);result=`kept the last published copy${from?` (${from})`:''}`;}
    catch(error){result=`no published copy to keep: ${String(error.message).slice(0,160)}`;}
    console.log(`::warning title=Feed failed: ${id}::${result}`);
    if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,`- **${id}** failed; ${result}\n`);
  }
  if(!failed.length)console.log('Every feed step succeeded.');
}
if(import.meta.main)await main();
