/** Which "Reported, not confirmed" reports are worth an email to the one person testing them (docs/unheard-reports.md, "Emails"). The Worker in
 * services/scar-alerts only reads the answer, because its free plan allows 10 ms of computing. Runs right after scripts/collect-unheard.mjs and
 * writes site/data/report-alerts.json. */
import {readFile} from 'node:fs/promises';
import {bounded,writeAtomic} from './lib/snapshot-io.mjs';
import {pointInRings} from '../site/lib/power-geometry.js';
import {riverNumber,riverTime} from '../site/lib/river-model.js';
import {gaugeName} from '../site/lib/watch-areas.js';
import {HOUR,MATCH_HOURS,NEAR,UNHEARD_FILE,milesTo,unheardConcerns,validateUnheard} from '../site/lib/unheard-model.js';

const COMMAND='https://cof-rylopez.github.io/fresno-storm-watch/command/index.html',NWPS='https://api.water.noaa.gov/nwps/v1/gauges/';
/** Miles from a burn scar's edge (the same as "Who is affected" uses) and from a creek. */
export const SCAR_MILES=2,CREEK_MILES=1;
/** Long enough that what came in overnight is still here in the morning. */
export const ALERT_KEEP=9*HOUR;
const at=path=>new URL(`../site/data/${path}`,import.meta.url),json=async path=>JSON.parse(await readFile(at(path),'utf8'));

/** Creeks the Weather Service forecasts to reach their action stage. A creek without a published action stage can never be one of them.
 * @returns {Promise<{ids:string[],error:string|null}>} */
export async function risingCreeks(ids,{fetchImpl=fetch,now=Date.now()}={}){
  try{
    const high=await Promise.all(ids.map(async id=>{
      const g=JSON.parse((await bounded(await fetchImpl(NWPS+id,{cache:'no-store',headers:{'User-Agent':'fresno-storm-watch'},signal:AbortSignal.timeout(20000)}),2_000_000,'River forecast','River forecast too large')).toString('utf8'));
      if(g?.lid!==id)throw new Error('River forecast is for another gauge');
      const stage=g.flood?.stageUnits==='ft'?riverNumber(g.flood.categories?.action?.stage):null,f=g.status?.forecast,top=f?.primaryUnit==='ft'?riverNumber(f.primary):null,when=riverTime(f?.validTime);
      return stage!==null&&top!==null&&top>=stage&&when!==null&&when>=now-HOUR;
    }));
    return {ids:ids.filter((_,i)=>high[i]),error:null};
  }catch(error){return {ids:[],error:String(error?.message||'Not checked').slice(0,180)};}
}

/** @param {{unheard:any,scars:any,creeks:any,rising:{ids:string[],error:string|null}}} input @returns {object} */
export function reportAlerts({unheard,scars,creeks,rising},now=Date.now()){
  const concerns=unheardConcerns(unheard,now,ALERT_KEEP),byId=new Map(unheard.reports.map(r=>[r.id,r]));
  const spots=concerns.map(c=>byId.get(c.id.slice(7))),seen=(a,b)=>Date.parse(a.reportedAt)<=Date.parse(b.lastSeen)+MATCH_HOURS;
  const edges=scars.scars.map(s=>({name:s.name,rings:s.outline.type==='Polygon'?s.outline.coordinates:s.outline.coordinates.flat()}));
  // Creeks that run into each other rise together: Los Gatos at its gauge, then Lower Los Gatos through Coalinga.
  const groups=creeks.features.filter(f=>f.properties.kind==='area').map(f=>f.properties.creeks),lines=new Map(creeks.features.filter(f=>f.properties.kind==='creek').map(f=>[f.properties.creek,f.geometry.coordinates]));
  const wet=rising.ids.map(id=>({name:gaugeName(id,{name:id}),lines:(groups.find(g=>g.includes(id))??[id]).map(c=>lines.get(c)).filter(Boolean)}));
  const reports=concerns.flatMap((c,i)=>{
    const r=spots[i],p=[r.lon,r.lat];
    if(r.kind==='Fog')return [];
    const scar=edges.find(s=>pointInRings(p,s.rings)||s.rings.some(ring=>milesTo(p,ring)<=SCAR_MILES)),creek=wet.find(w=>w.lines.some(line=>milesTo(p,line)<=CREEK_MILES));
    const others=spots.filter(o=>o!==r&&o.kind!=='Fog'&&seen(o,r)&&seen(r,o)&&milesTo(p,[[o.lon,o.lat]])<=NEAR.waze).reduce((n,o)=>n+o.members.length,0),together=r.members.length+others;
    const why=[...(scar?[`Within ${SCAR_MILES} miles of the ${scar.name}.`]:[]),...(creek?[`Near ${creek.name}, which is forecast to pass its action stage.`]:[]),
      ...(together>1?[`${together} reports close together.`]:[]),...(['Flooding','Road closed'].includes(r.kind)?['No public record we can read shows it.']:[])];
    // Two drivers reporting snow where chains are already required is not news.
    if(!why.length||!scar&&!creek&&r.beside?.some(b=>b.by==='chains'))return [];
    return [{id:r.id,urgent:!!(scar||creek),left:c.report.left,name:c.name,why,lines:[c.report.headline,...c.report.rows.filter(row=>['Traffic there','CHP call nearby'].includes(row.label)||row.hot&&row.value==='Could not check'||row.label.startsWith('Rain')||row.label==='Still on Waze').map(row=>`${row.label}: ${row.value}`),
      `Ask: ${c.report.ask}`],link:`${COMMAND}#/watch?${new URLSearchParams({place:c.id})}`}];
  });
  return {schemaVersion:1,generatedAt:unheard.generatedAt,creekError:rising.error,reports};
}

if(import.meta.main){
  const found=await json(UNHEARD_FILE).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
  if(!found)console.log(JSON.stringify({event:'report-alerts',skipped:'no compared reports'}));
  else{
    const now=Date.now(),[scars,creeks]=await Promise.all(['burn-scars.json','creek-watersheds.json'].map(json));
    const rising=await risingCreeks(creeks.features.filter(f=>f.properties.kind==='creek').map(f=>f.properties.creek),{now});
    const out=reportAlerts({unheard:validateUnheard(found,now),scars,creeks,rising},now);
    await writeAtomic(at('report-alerts.json'),JSON.stringify(out));
    console.log(JSON.stringify({event:'report-alerts',rising,worth:out.reports.length,urgent:out.reports.filter(r=>r.urgent).length}));
  }
}
