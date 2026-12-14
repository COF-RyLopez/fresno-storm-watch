/** Save CNRFC rain forecast (QPF) issues to the forecast archive; public sources only, no credentials.
 * node --use-system-ca scripts/archive-cnrfc-qpf.mjs --archive <dir> [--max-months N] [--from YYYY-MM --to YYYY-MM]
 * Each run saves the latest issues and backfills up to N (default 4) wet-season months (October to April) since
 * October 2022 that cnrfc-qpf/backfilled.json does not list yet, so the 15-minute Pages runs finish the backfill in
 * small steps. --from/--to backfills those months regardless of the list. Repeats are skipped; safe to re-run. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {appendNew} from './lib/forecast-archive.mjs';
import {CNRFC_PRODUCTS,parseCnrfcQpf,splitProducts} from './lib/cnrfc-qpf.mjs';

const arg=name=>{const i=process.argv.indexOf(name);return i>0?process.argv[i+1]:undefined;};
const root=arg('--archive');
if(!root)throw new Error('Pass --archive <directory>.');
const IEM='https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py',now=Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pad=n=>String(n).padStart(2,'0'),thisMonth=new Date(now).toISOString().slice(0,7);

async function fetchRecords(query){
  const out=[];
  for(const {product,keep} of CNRFC_PRODUCTS){
    const url=`${IEM}?pil=${product}&${query}&fmt=text`;
    for(let attempt=1;;attempt++){
      try{
        const response=await fetch(url,{signal:AbortSignal.timeout(120_000)});
        if(!response.ok)throw new Error(`HTTP ${response.status}`);
        out.push(...splitProducts(await response.text()).flatMap(p=>parseCnrfcQpf(p,product,keep,now)));
        break;
      }catch(error){if(attempt===3)throw new Error(`${product} ${query}: ${error.message}`);await sleep(5000*attempt);}
    }
    await sleep(1000);
  }
  return out;
}

/** @returns {string[]} YYYY-MM wet-season months from..to */
function wetMonths(from,to){
  const out=[];
  for(let [y,m]=from.split('-').map(Number);`${y}-${pad(m)}`<=to;m===12?(y++,m=1):m++)if(m>=10||m<=4)out.push(`${y}-${pad(m)}`);
  return out;
}

const markerFile=join(root,'cnrfc-qpf','backfilled.json');
const done=new Set(await readFile(markerFile,'utf8').then(t=>JSON.parse(t).months,()=>[]));
const from=arg('--from'),to=arg('--to'),explicit=Boolean(from);
if(explicit&&(!/^\d{4}-\d{2}$/.test(from)||!/^\d{4}-\d{2}$/.test(to||'')||from>to))throw new Error('Give --from YYYY-MM and --to YYYY-MM.');
const todo=explicit?wetMonths(from,to):wetMonths('2022-10',thisMonth).filter(m=>!done.has(m)).slice(0,Number(arg('--max-months')||4));
let backfilled=0;
for(const month of todo){
  const [y,m]=month.split('-').map(Number),next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);
  backfilled+=(await appendNew(root,await fetchRecords(`sdate=${month}-01&edate=${next}&limit=9999`))).added;
  done.add(month);
  await mkdir(join(root,'cnrfc-qpf'),{recursive:true});
  await writeFile(markerFile,JSON.stringify({note:'Wet-season months already backfilled from the Iowa Environmental Mesonet AFOS archive.',months:[...done].sort()})+'\n');
}
const latest=await appendNew(root,await fetchRecords('limit=6'));
const remaining=wetMonths('2022-10',thisMonth).filter(m=>!done.has(m)).length;
console.log(JSON.stringify({event:'cnrfc-qpf-archive',durationMs:Date.now()-now,backfill:{months:todo,added:backfilled,remaining},latest:{added:latest.added,skipped:latest.skipped}}));
