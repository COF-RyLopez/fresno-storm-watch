/** Caltrans storm closures and chain controls in or beside Fresno County, from QuickMap. Writes site/data/state-roads-latest.json. A list that could
 * not be read keeps its last good entries under their own check time, which ages out in Command. Rules: docs/state-roads.md. */
import {countyGeometry} from '../site/lib/model.js';
import {pointInRings} from '../site/lib/power-geometry.js';
import {milesTo} from '../site/lib/unheard-model.js';
import {STATE_CHECKS,STATE_ROADS_FILE,STATE_ROADS_SOURCE,validateStateRoads} from '../site/lib/state-roads-model.js';
import {chpTime,quickmapAge} from './collect-calls.mjs';
import {CHAINS,CLOSURES,parseChains,parseClosures} from './collect-unheard.mjs';
import {bounded,fresnoCounty,loadPrevious,writeAtomic} from './lib/snapshot-io.mjs';

const OUTPUT=new URL('../site/data/'+STATE_ROADS_FILE,import.meta.url),PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/'+STATE_ROADS_FILE;
const MAX_BYTES=12_000_000,TIMEOUT_MS=30_000;
/** Highway 180 runs along the county line, so a mark just past it still matters here. */
const BESIDE=2;
/** Downtown, to tell which posted place a driver from the Valley meets first. */
const FRESNO=[-119.787,36.738];
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/** Caltrans shorthand in plain words: "8.4 MI E/O SHAVER LAKE" is "8.4 mi east of Shaver Lake". @param {string|null} text */
export function plainPlace(text){
  const s=String(text??'').replace(/[_\s]+/g,' ').trim();
  if(!s)return null;
  const side={N:'north',S:'south',E:'east',W:'west'},shout=!/[a-z]/.test(s);
  return s.replace(/\bJCT\.?\s+(\d+)\/(\d+)/i,'Highways $1 and $2').replace(/\bMI\.?\s+([NSEW])\/O\b/gi,(_,d)=>`mi ${side[d.toUpperCase()]} of`).replace(/\b([NSEW])\/O\b/gi,(_,d)=>`${side[d.toUpperCase()]} of`)
    .replace(/[A-Z][A-Z]+/g,w=>shout?w[0]+w.slice(1).toLowerCase():w).slice(0,160);
}
const sentence=s=>s.replace(/\s*-\s*/g,', ').replace(/^(.)(.*)$/,(_,a,b)=>a.toUpperCase()+b.toLowerCase());
const number=title=>/\b(\d{1,3})\b/.exec(title)?.[1]??null;

/** @param {string} kml @param {(line:number[][])=>boolean} near */
export function stormClosures(kml,near){
  const out=[];
  for(const c of parseClosures(kml)){
    const road=number(c.title);
    // Repairs can take a season. One that leaves the road open is a work zone, not news. A side street or a ramp is not the highway.
    if(!c.storm||!road||!near(c.line)||/ramp|connector|surface street/i.test(c.title))continue;
    const kind=/full closure/i.test(c.title)?'closed':/one-way/i.test(c.title)?'one-way':'lane';
    if(kind==='lane'&&/repair/i.test(c.why))continue;
    const ends=/Expected to end at (\d+:\d\d)([ap])m ([A-Z][a-z]{2})\w* (\d+), (\d{4})/.exec(c.block),why=sentence(c.why);
    // Each direction has its own record.
    if(out.some(o=>o.road===road&&o.kind===kind&&o.why===why&&milesTo(o.line[0],c.line)<1))continue;
    out.push({id:c.id,road,kind,where:plainPlace(c.where),why,ends:ends?chpTime(`${ends[3]} ${ends[4]} ${ends[5]} ${ends[1]}${ends[2].toUpperCase()}M`):null,line:c.line,drawn:c.drawn});
  }
  return out;
}
/** One entry for each highway, its posted places in order from the Valley side. @param {string} kml @param {(line:number[][])=>boolean} near */
export function chainControls(kml,near){
  const roads=new Map();
  for(const {what,point,block} of parseChains(kml)){
    const level=what.slice(0,3),road=number(what.slice(3)),since=/Effective from:[^\d]*(\d+)\/(\d+)\/(\d{4}) (\d+):(\d\d)/.exec(block);
    if(!road||!near([point]))continue;
    const hour=Number(since?.[4]),at=since?chpTime(`${MONTHS[since[1]-1]} ${Number(since[2])} ${since[3]} ${hour%12||12}:${since[5]}${hour<12?'A':'P'}M`):null;
    if(!roads.has(road))roads.set(road,[]);
    roads.get(road).push({lon:point[0],lat:point[1],level,where:plainPlace(/Location:\s*<\/strong>([^<]*)/.exec(block)?.[1]),since:at});
  }
  return [...roads].map(([road,points])=>({id:'chains-'+road,road,level:points.map(p=>p.level).sort().at(-1),points:points.sort((a,b)=>milesTo(FRESNO,[[a.lon,a.lat]])-milesTo(FRESNO,[[b.lon,b.lat]]))}));
}

/** @returns {Promise<object>} Validated snapshot. */
export async function collectStateRoads({county,previous=null,fetchImpl=fetch,now=Date.now()}){
  const rings=countyGeometry(county.geometry).rings,near=line=>line.some(p=>pointInRings(p,rings)||rings.some(ring=>milesTo(p,ring)<=BESIDE));
  const at=new Date(now).toISOString(),out={closures:[],chains:[]},checks={},read={closures:[CLOSURES,stormClosures],chains:[CHAINS,chainControls]};
  await Promise.all(Object.keys(STATE_CHECKS).map(async key=>{
    const [url,parse]=read[key];
    try{
      const kml=(await bounded(await fetchImpl(url,{cache:'no-store',headers:{'User-Agent':'fresno-storm-watch'},signal:AbortSignal.timeout(TIMEOUT_MS)}),MAX_BYTES,STATE_CHECKS[key],`${STATE_CHECKS[key]} response too large`)).toString('utf8');
      const found=parse(kml,near);
      // No entries at all carry no time. That is normal for chains in summer; parseClosures() has already refused an empty list of closures.
      if(quickmapAge(kml,now)>3600_000)throw new Error(`${STATE_CHECKS[key]} copy is old`);
      out[key]=found;checks[key]={checkedAt:at,error:null};
    }catch(error){out[key]=previous?.[key]??[];checks[key]={checkedAt:previous?.checks?.[key]?.checkedAt??null,error:String(error?.message||'Not checked').slice(0,180)};}
  }));
  return validateStateRoads({schemaVersion:1,source:STATE_ROADS_SOURCE,generatedAt:at,checks:{closures:checks.closures,chains:checks.chains},...out},now);
}

if(import.meta.main){
  const now=Date.now(),previous=await loadPrevious(OUTPUT,d=>validateStateRoads(d,now),'Previous state roads snapshot unavailable:',{url:PUBLISHED,future:'Published collection time is in the future.',warning:'Published state roads snapshot unavailable; using local fallback:'});
  const snapshot=await collectStateRoads({county:await fresnoCounty(),previous,now});
  await writeAtomic(OUTPUT,JSON.stringify(snapshot)+'\n');
  console.log(JSON.stringify({event:'state-roads-collection',checks:snapshot.checks,closures:snapshot.closures.map(c=>`${c.road} ${c.kind}`),chains:snapshot.chains.map(c=>`${c.road} ${c.level}`)}));
}
