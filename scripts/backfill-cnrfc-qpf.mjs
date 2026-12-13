/**
 * Fill the forecast archive with past CNRFC QPF issues from the Iowa Environmental Mesonet text archive.
 * Same records and repeat-skipping as archive-forecasts.mjs, so it can be re-run safely.
 * One request per product per month, one second apart.
 *
 * Usage: node --use-system-ca scripts/backfill-cnrfc-qpf.mjs --from 2022-10 --to 2026-12 [--wet-season] [--archive DIR]
 * --wet-season skips May through September.
 */
import {readArchiveKeys,appendRecords,argValue} from './lib/forecast-archive-io.mjs';
import {parseCnrfcQpf,splitProducts,newRecordsByPath,CNRFC_PRODUCTS} from './lib/forecast-archive.mjs';

const archive=argValue('--archive','archive'),from=argValue('--from',''),to=argValue('--to','');
if(!/^\d{4}-\d{2}$/.test(from)||!/^\d{4}-\d{2}$/.test(to)||from>to)throw new Error('Give --from YYYY-MM and --to YYYY-MM.');
const months=[];for(let [y,m]=from.split('-').map(Number);`${y}-${String(m).padStart(2,'0')}`<=to;m===12?(y++,m=1):m++)if(!process.argv.includes('--wet-season')||m>=10||m<=4)months.push([y,m]);
const seen=await readArchiveKeys(archive),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let total=0;
for(const [y,m] of months){
  const sdate=`${y}-${String(m).padStart(2,'0')}-01`,end=new Date(Date.UTC(y,m,1)),edate=end.toISOString().slice(0,10);
  for(const {product,keep} of CNRFC_PRODUCTS){
    const url=`https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py?pil=${product}&sdate=${sdate}&edate=${edate}&limit=9999&fmt=text`;
    let records=[];
    for(let attempt=1;attempt<=3;attempt++){
      try{const r=await fetch(url,{signal:AbortSignal.timeout(120_000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);records=splitProducts(await r.text()).flatMap(p=>parseCnrfcQpf(p,product,keep));break;}
      catch(error){if(attempt===3)throw new Error(`${product} ${sdate}: ${error.message}`);await sleep(5000*attempt);}
    }
    const added=await appendRecords(archive,newRecordsByPath(seen,records));total+=added;
    console.log(JSON.stringify({product,month:sdate.slice(0,7),records:records.length,added}));
    await sleep(1000);
  }
}
console.log(JSON.stringify({event:'cnrfc-qpf-backfill',archive,months:months.length,added:total}));
