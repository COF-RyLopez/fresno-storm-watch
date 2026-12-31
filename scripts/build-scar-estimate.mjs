/** Do the burn scar email Worker's heavy work ahead of time: Cloudflare's free plan allows it 10 ms per run (docs/burn-scar-alerts.md).
 * node scripts/build-scar-estimate.mjs            site/data/burn-scar-estimate.json, each site update: our estimate, in the words of Command
 * node scripts/build-scar-estimate.mjs --shapes   services/scar-alerts/scars.json, when the USGS list or the road notes change */
import {readFile,writeFile} from 'node:fs/promises';
import {writeAtomic} from './lib/snapshot-io.mjs';
import {burnScarAreas,dayLevels,roadsBelow,scarRecordId} from '../site/lib/burn-scar-watch.js';
import {bounds} from '../site/lib/power-geometry.js';

const COMMAND='https://cof-rylopez.github.io/fresno-storm-watch/command/index.html',DAYS=3;
const at=path=>new URL(`../${path}`,import.meta.url),json=async path=>JSON.parse(await readFile(at(path),'utf8'));

/** @param {{reference:any,forecast:any,briefing?:any,context?:any,contacts?:any}} input @param {number} now
 *  @returns {object} Each scar's level for today and the next two days, the sentence Command shows, and whether it needs watching. */
export function scarEstimate({reference,forecast,briefing=null,context=null,contacts=null},now){
  if(forecast?.schemaVersion!==1)throw Error('Burn scar forecast is invalid');
  const noon=Date.parse(`${new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)}T12:00:00Z`);
  const areas=burnScarAreas({reference,forecast,briefing,contacts},now);
  return {schemaVersion:1,generatedAt:forecast.generatedAt,scars:reference.scars.map(scar=>{
    const rain=forecast.scars.find(s=>s.id===scar.id&&s.drainages===scar.drainages.length)??null,area=areas.find(a=>a.key===scar.id);
    return {id:scar.id,name:scar.name,watch:!!area,headline:area?.headline??'',link:`${COMMAND}#/watch?${new URLSearchParams({place:scarRecordId(scar,context)})}`,
      days:dayLevels(rain,forecast.hourEnds,scar.drainages.length,now,DAYS).map((level,i)=>({date:new Date(noon+i*86400000).toISOString().slice(0,10),level}))};
  })};
}
/** What the Worker needs to tell whether a warning covers a scar, and nothing more. */
export const scarShapes=reference=>reference.scars.map(scar=>{
  const rings=scar.outline.type==='Polygon'?scar.outline.coordinates:scar.outline.coordinates.flat(),points=scar.drainages.map(d=>d.point);
  return {id:scar.id,name:scar.name,roads:roadsBelow(scar.id),box:bounds([...rings.flat(),...points]),rings,points};
});

if(import.meta.main){
  const reference=await json('site/data/burn-scars.json');
  if(process.argv.includes('--shapes'))await writeFile(at('services/scar-alerts/scars.json'),JSON.stringify(scarShapes(reference))+'\n');
  else {
    const optional=path=>json(path).catch(()=>null);
    const [forecast,briefing,context,contacts]=await Promise.all([json('site/data/burn-scars-latest.json'),...['hanford-briefing','command-context','water-contacts'].map(f=>optional(`site/data/${f}.json`))]);
    await writeAtomic(at('site/data/burn-scar-estimate.json'),JSON.stringify(scarEstimate({reference,forecast,briefing,context,contacts},Date.now())));
  }
}
