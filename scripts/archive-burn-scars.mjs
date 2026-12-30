/** Keep our burn scar levels beside the NWS's public rating, so the two can be scored against what happened; public sources only.
 * node --use-system-ca scripts/archive-burn-scars.mjs --archive <dir>
 * One line per scar in burn-scars/YYYY-MM.jsonl, written only when a level, a rating or the scar's share at its limit changes. */
import {readFile,appendFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {dayLevels,forecastOverdue,nwsDays} from '../site/lib/burn-scar-watch.js';

const DATA='https://cof-rylopez.github.io/fresno-storm-watch/data/';
/** @returns {object[]} One record per scar. ours: 2 high, 1 raised, 0 low, null not checked, for four days from `date`. */
export function scarRecordsNow({forecast,briefing},now){
  if(forecastOverdue(forecast,now))return [];
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  return forecast.scars.map(s=>({v:1,scar:s.id,date,ours:dayLevels(s,forecast.hourEnds,s.drainages,now),nws:nwsDays(briefing,s.id==='burn-scar-salt-2025'?'valley':'sierra',now)?.words??null,
    reached:s.reached.length,of:s.drainages,at:new Date(now).toISOString()}));
}
/** Records that say something new. @param {object[]} records @param {string[]} lines already saved, oldest first */
export function changed(records,lines){
  const last=new Map(lines.map(l=>JSON.parse(l)).map(r=>[r.scar,r])),same=(a,b)=>a&&JSON.stringify([a.date,a.ours,a.nws])===JSON.stringify([b.date,b.ours,b.nws])&&Math.abs(a.reached-b.reached)<.05*b.of;
  return records.filter(r=>!same(last.get(r.scar),r));
}
if(import.meta.main){
  const at=process.argv.indexOf('--archive');if(at<0)throw new Error('Pass --archive <directory>.');
  const now=Date.now(),get=async file=>{const r=await fetch(`${DATA}${file}?check=${now}`,{signal:AbortSignal.timeout(20_000)});if(!r.ok)throw new Error(`${file} HTTP ${r.status}`);return r.json();};
  const [forecast,briefing]=await Promise.all([get('burn-scars-latest.json'),get('hanford-briefing.json').catch(()=>null)]);
  const folder=join(process.argv[at+1],'burn-scars'),file=join(folder,`${new Date(now).toISOString().slice(0,7)}.jsonl`);
  const lines=(await readFile(file,'utf8').catch(()=>'')).split('\n').filter(Boolean),fresh=changed(scarRecordsNow({forecast,briefing},now),lines);
  await mkdir(folder,{recursive:true});
  if(fresh.length)await appendFile(file,fresh.map(r=>JSON.stringify(r)+'\n').join(''));
  console.log(JSON.stringify({event:'burn-scar-archive',added:fresh.length}));
}
