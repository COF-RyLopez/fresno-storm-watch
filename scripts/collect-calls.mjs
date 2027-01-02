/** Storm-related calls for service from two public feeds: CHP's statewide dispatch log (Fresno center only) and Fresno Fire's
 * public incident layer. Writes site/data/calls-latest.json. Each source keeps its last good calls when its own check fails. */
import {countyGeometry} from '../site/lib/model.js';
import {pointInRings,validPoint} from '../site/lib/power-geometry.js';
import {CALLS_SOURCE,CALLS_NOTE,CHP_FEED,CHP_BACKUP,CHP_CENTER,CHP_CENTER_ADDRESS,FIRE_LAYER,FIRE_TYPES,FIRE_WINDOW,chpCategory,callCounts,validateCallsSnapshot} from '../site/lib/calls-model.js';
import {bounded,fresnoCounty,loadPrevious,writeAtomic} from './lib/snapshot-io.mjs';

const OUTPUT=new URL('../site/data/calls-latest.json',import.meta.url);
const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/calls-latest.json';
const MAX_BYTES=8_000_000,TIMEOUT_MS=30_000,FIRE_LIMIT=1000;
const emptyCounts=()=>({logs:0,kept:0,notStormRelevant:0,outsideCounty:0,noLocation:0});
const text=(v,n=120)=>{const s=String(v??'').replace(/\s+/g,' ').trim();return s?s.slice(0,n):null;};
const round=(v,places)=>Math.round(v*10**places)/10**places;

const MONTHS={Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
const PACIFIC=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'});
/** @param {string} value CHP local time like "Dec  4 2026  3:20AM" (Pacific) @returns {string|null} ISO UTC. */
export function chpTime(value){
  const m=String(value??'').match(/^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{4})\s+(\d{1,2}):(\d\d)\s*([AP])M$/);
  if(!m||!(m[1] in MONTHS))return null;
  const hour=Number(m[4])%12+(m[6]==='P'?12:0),wall=Date.UTC(Number(m[3]),MONTHS[m[1]],Number(m[2]),hour,Number(m[5]));
  // Offset of Los Angeles at that instant; checking at the guessed instant handles both PST and PDT.
  const offsetAt=t=>{const p=Object.fromEntries(PACIFIC.formatToParts(t).map(x=>[x.type,x.value]));return Date.UTC(+p.year,p.month-1,+p.day,+p.hour,+p.minute)-t;};
  let t=wall-offsetAt(wall);t=wall-offsetAt(t);
  return Number.isFinite(t)?new Date(t).toISOString():null;
}

const field=(block,name)=>{const m=block.match(new RegExp(`<${name}>\\s*"?([\\s\\S]*?)"?\\s*</${name}>`));return m?m[1]:'';};
/** @param {string} xml statewide sa.xml @returns {object[]} Logs of the Fresno center only, with details read for keywords. */
export function parseChp(xml){
  if(typeof xml!=='string'||!/<State>/.test(xml))throw new Error('CHP log is not the expected XML');
  const start=xml.search(new RegExp(`<Dispatch ID\\s*=\\s*"${CHP_CENTER}"`));
  if(start<0)return [];
  const end=xml.indexOf('</Dispatch>',start),block=xml.slice(start,end<0?undefined:end);
  return [...block.matchAll(/<Log ID\s*=\s*"([^"]+)">([\s\S]*?)<\/Log>/g)].map(([,id,b])=>{
    const [lat,lon]=field(b,'LATLON').split(':').map(Number);
    return {id,time:field(b,'LogTime'),type:field(b,'LogType'),location:field(b,'Location'),area:field(b,'Area'),
      point:lat&&lon?[-lon/1e6,lat/1e6]:null,details:[...b.matchAll(/<IncidentDetail>\s*"?([\s\S]*?)"?\s*<\/IncidentDetail>/g)].map(x=>x[1])};
  });
}

/** The Fresno center always has a few logs open. CHP sometimes sends the file without them: that is a failed check, never "no calls".
 * @param {string} xml @returns {object[]} */
export function fresnoLogs(xml){
  const logs=parseChp(xml);
  if(!logs.length)throw new Error('CHP sent no Fresno calls at all; not checked');
  return logs;
}
const plain=html=>html.replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
/** Milliseconds since the newest "Last updated" in a QuickMap file, or 0 when no entry has one. @param {string} kml */
export function quickmapAge(kml,now=Date.now()){
  const stamps=[...kml.matchAll(/Last updated:\s*<strong>(\d+)\/(\d+)\/(\d{4})<\/strong>\s*(\d+:\d\d)([ap])m/g)].map(m=>Date.parse(chpTime(`${Object.keys(MONTHS)[m[1]-1]} ${m[2]} ${m[3]} ${m[4]}${m[5].toUpperCase()}M`)??'')).filter(Number.isFinite);
  return stamps.length?now-Math.max(...stamps):0;
}
/** QuickMap's copy of the CHP log, in the shape of parseChp(). A call number says which center took it. A copy with no time on it, or one over an
 * hour old, is refused. @param {string} kml @returns {object[]} */
export function parseChpBackup(kml,now=Date.now()){
  if(!/<name>CHP Incidents<\/name>/.test(String(kml)))throw new Error('CHP copy is not the expected KML');
  if(!/Last updated:/.test(kml)||quickmapAge(kml,now)>3600_000)throw new Error('CHP copy is old');
  return kml.split('<Placemark>').slice(1).flatMap(b=>{
    const id=/CHP Incident\s+(\d{6}FR\d+)/.exec(b)?.[1],p=/<coordinates>\s*([-\d.]+),([-\d.]+)/.exec(b),[when='',...details]=[...b.matchAll(/<p class="iw-text">([\s\S]*?)<\/p>/g)].map(m=>m[1]);
    if(!id)return [];
    const [time,...where]=when.split(/<br ?\/?>/);
    return [{id,time:time.trim(),type:plain(/class="iw-title">([^<]*)</.exec(b)?.[1]??''),location:plain(where.join(' ')),area:'',point:p?[Number(p[1]),Number(p[2])]:null,details:details.map(plain)}];
  });
}
/** Fresno's calls from CHP, or from QuickMap's copy when CHP's file fails or comes without them. When neither works, CHP's own error stands.
 * @param {(url:string)=>Promise<string>} get @returns {Promise<object[]>} */
export async function readChp(get,now=Date.now()){
  try{return fresnoLogs(await get(CHP_FEED));}
  catch(error){
    let copy=[];
    try{copy=parseChpBackup(await get(CHP_BACKUP),now);}catch{}
    if(!copy.length)throw error;
    return copy;
  }
}
/** Allowlist, county polygon, then minimise: public log number, type, road location, rounded point. Free-text details never leave. */
export function filterChp(logs,rings){
  const counts={...emptyCounts(),logs:logs.length},calls=[],seen=new Set();
  for(const l of logs){
    const category=chpCategory(l.type,l.details),reportedAt=chpTime(l.time);
    if(!category||!/^[A-Za-z0-9-]{1,24}$/.test(l.id)||seen.has(l.id)){counts.notStormRelevant++;continue;}
    if(!reportedAt){counts.noLocation++;continue;}
    const areaWide=String(l.location).trim().toLowerCase()===CHP_CENTER_ADDRESS.toLowerCase();
    if(!areaWide&&!(l.point&&validPoint(l.point))){counts.noLocation++;continue;}
    if(!areaWide&&!pointInRings(l.point,rings)){counts.outsideCounty++;continue;}
    seen.add(l.id);
    calls.push({id:'chp:'+l.id,source:'chp',ref:l.id,category,type:text(l.type,60),place:areaWide?'Area-wide advisory':text(l.location),
      lon:areaWide?null:round(l.point[0],4),lat:areaWide?null:round(l.point[1],4),areaWide,reportedAt,clearedAt:null});
  }
  counts.kept=calls.length;
  return {calls,counts};
}

/** @param {number} now @returns {string} Query for allowlisted storm types alarmed inside the window, newest first. */
export function fireQuery(now){
  const since=new Date(now-FIRE_WINDOW).toISOString().slice(0,19).replace('T',' ');
  const types=Object.keys(FIRE_TYPES).map(t=>`'${t.replace(/'/g,"''")}'`).join(',');
  const q=new URLSearchParams({where:`dispatch_type IN (${types}) AND alarm_at >= TIMESTAMP '${since}'`,outFields:'incident_number,dispatch_type,alarm_at,total_call_duration_in_seconds,zip_code',
    orderByFields:'alarm_at DESC',outSR:'4326',resultRecordCount:String(FIRE_LIMIT),f:'json'});
  return `${FIRE_LAYER}/query?${q}`;
}
/** Minimise Fresno Fire records: incident number, type, ZIP, point rounded to ~100 m. No unit, address or NFIRS detail. */
export function filterFire(body,rings,now){
  if(body?.error)throw new Error(`Fresno Fire layer error ${Number(body.error.code)||''}`.trim());
  if(!Array.isArray(body?.features))throw new Error('Fresno Fire layer response has no features');
  const counts={...emptyCounts(),logs:body.features.length},calls=[],seen=new Set();let newest=null;
  for(const f of body.features){
    const a=f?.attributes||{},category=FIRE_TYPES[a.dispatch_type],ref=String(a.incident_number??'').trim(),alarm=a.alarm_at;
    if(!category||!/^[A-Za-z0-9-]{1,24}$/.test(ref)||seen.has(ref)||!Number.isFinite(alarm)||alarm>now+120000||now-alarm>FIRE_WINDOW){counts.notStormRelevant++;continue;}
    const p=[f.geometry?.x,f.geometry?.y];
    if(!validPoint(p)){counts.noLocation++;continue;}
    if(!pointInRings(p,rings)){counts.outsideCounty++;continue;}
    seen.add(ref);newest=Math.max(newest??0,alarm);
    const duration=a.total_call_duration_in_seconds;
    calls.push({id:'fire:'+ref,source:'fire',ref,category,type:a.dispatch_type,place:/^\d{5}$/.test(String(a.zip_code??'').trim())?'ZIP '+String(a.zip_code).trim():null,
      lon:round(p[0],3),lat:round(p[1],3),areaWide:false,reportedAt:new Date(alarm).toISOString(),
      clearedAt:Number.isFinite(duration)&&duration>0&&alarm+duration*1000<=now+120000?new Date(alarm+duration*1000).toISOString():null});
  }
  counts.kept=calls.length;
  return {calls,counts,newest:newest?new Date(newest).toISOString():null,possiblyTruncated:body.features.length>=FIRE_LIMIT||body.exceededTransferLimit===true};
}

/** @returns {Promise<object>} Validated snapshot. A failed source keeps its previous calls and records the error. */
export async function collectCalls({county,previous=null,fetchImpl=fetch,now=Date.now()}){
  const at=new Date(now).toISOString(),rings=countyGeometry(county.geometry).rings;
  const prior=key=>previous?.calls?.filter(c=>c.source===key)||[];
  const state=key=>({checkedAt:previous?.sources?.[key]?.checkedAt||null,error:null,counts:previous?.sources?.[key]?.counts||emptyCounts()});
  const sources={chp:state('chp'),fire:{...state('fire'),newest:previous?.sources?.fire?.newest||null,possiblyTruncated:previous?.sources?.fire?.possiblyTruncated||false}};
  let chp=prior('chp'),fire=prior('fire');
  try{
    const out=filterChp(await readChp(async url=>(await bounded(await fetchImpl(url,{cache:'no-store',signal:AbortSignal.timeout(TIMEOUT_MS)}),MAX_BYTES,'CHP log','CHP log too large')).toString('utf8'),now),rings);
    chp=out.calls;Object.assign(sources.chp,{checkedAt:at,counts:out.counts});
  }catch(error){sources.chp.error=String(error?.message||'CHP log unavailable').slice(0,180);}
  try{
    const r=await fetchImpl(fireQuery(now),{cache:'no-store',signal:AbortSignal.timeout(TIMEOUT_MS)});
    const out=filterFire(JSON.parse((await bounded(r,MAX_BYTES,'Fresno Fire layer','Fresno Fire response too large')).toString('utf8')),rings,now);
    fire=out.calls;Object.assign(sources.fire,{checkedAt:at,counts:out.counts,newest:out.newest,possiblyTruncated:out.possiblyTruncated});
  }catch(error){sources.fire.error=String(error?.message||'Fresno Fire layer unavailable').slice(0,180);}
  // Retained Fresno Fire calls still age out of the window.
  fire=fire.filter(c=>now-Date.parse(c.reportedAt)<=FIRE_WINDOW);
  if(!sources.chp.checkedAt&&!sources.chp.error)sources.chp.error='CHP log not checked';
  if(!sources.fire.checkedAt&&!sources.fire.error)sources.fire.error='Fresno Fire layer not checked';
  const calls=[...chp,...fire];
  return validateCallsSnapshot({schemaVersion:1,source:CALLS_SOURCE,note:CALLS_NOTE,generatedAt:at,sources,byCategory:callCounts(calls),calls},now);
}

export async function run({output=OUTPUT,fetchImpl=fetch,now=Date.now(),log=console.log}={}){
  try{
    const previous=await loadPrevious(output,d=>validateCallsSnapshot(d,now),'Previous calls snapshot unavailable:',{url:PUBLISHED,future:'Published collection time is in the future.',warning:'Published prior calls snapshot unavailable; using local fallback:'});
    const snapshot=await collectCalls({county:await fresnoCounty(),previous,fetchImpl,now});
    await writeAtomic(output,JSON.stringify(snapshot,null,2)+'\n');
    log(JSON.stringify({event:'calls-collection',chp:snapshot.sources.chp,fire:snapshot.sources.fire,byCategory:snapshot.byCategory}));
    return snapshot;
  }catch(error){log(JSON.stringify({event:'calls-collection',published:false,error:String(error?.message).slice(0,180)}));return null;}
}
if(import.meta.main)await run();
