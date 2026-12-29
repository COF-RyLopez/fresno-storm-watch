/** County ToltHawk creek sensors. With TOLTHAWK_TOKEN it reads the ToltHawk Open API; without one, or if that fails, ToltHawk's public
 * ArcGIS layer. Only the public sites in creek-sensor-model.js are requested. The token is never logged or written: this
 * repository's run logs are public. */
import {CREEK_SENSORS,SENSOR_HISTORY,SENSOR_LAYER,SENSOR_NOTE,SENSOR_SOURCE,plausibleLevel,validateCreekSensors} from '../site/lib/creek-sensor-model.js';
import {bounded,loadPrevious,writeAtomic} from './lib/snapshot-io.mjs';

const OUTPUT=new URL('../site/data/creek-sensors-latest.json',import.meta.url);
const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/creek-sensors-latest.json';
const API='https://sensors.tolthawk.com/api/Mobile/WaterLevels',MAX_BYTES=5_000_000,TIMEOUT_MS=30_000,SKEW=600_000;

/** Known failures keep their wording; anything else is reduced to a fixed phrase, so a server reply cannot reach the public file or log. */
const SAFE=/^(ToltHawk (API|layer) (HTTP \d{3}|response too large|refused the token|refused the request|returned an unexpected reply|returned no readings for listed sites))$/;
const say=(error,what)=>error?.name==='TimeoutError'?`ToltHawk ${what} request timed out`:SAFE.test(error?.message)?error.message:`ToltHawk ${what} could not be read`;
const compact=t=>new Date(t).toISOString().slice(0,16).replace(/[-:T]/g,'');
/** The guide's times are UTC but carry no zone. */
const utc=text=>typeof text==='string'?Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(text)?text:text+'Z'):NaN;

/** @returns {Promise<Map<number,number[][]>>} Readings by site id. Errors arrive as HTTP 200 with a message. */
export async function readApi({token,fetchImpl=fetch,now=Date.now()}){
 const ids=CREEK_SENSORS.map(s=>s.id);
 const response=await fetchImpl(`${API}/${ids.join(',')}/${compact(now-SENSOR_HISTORY)}-${compact(now)}`,{cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json',Token:token},signal:AbortSignal.timeout(TIMEOUT_MS)});
 if([401,403].includes(response.status))throw Error('ToltHawk API refused the token');
 const text=(await bounded(response,MAX_BYTES,'ToltHawk API','ToltHawk API response too large')).toString();
 let body;try{body=JSON.parse(text);}catch{throw Error('ToltHawk API returned an unexpected reply');}
 if(!Array.isArray(body)){
  const message=String(body?.message??body?.Message??'');
  throw Error(/authori|token|expire/i.test(message)?'ToltHawk API refused the token':message?'ToltHawk API refused the request':'ToltHawk API returned an unexpected reply');
 }
 const out=new Map();
 for(const raw of body){
  // The guide warns that field-name casing may differ.
  const r=Object.fromEntries(Object.entries(raw??{}).map(([k,v])=>[k.toLowerCase(),v])),time=utc(r.dt);
  if(!ids.includes(r.lid)||!Number.isFinite(time)||time>now+SKEW||!plausibleLevel(r.wlv))continue;
  if(!out.has(r.lid))out.set(r.lid,[]);out.get(r.lid).push([time,r.wlv]);
 }
 if(!out.size)throw Error('ToltHawk API returned no readings for listed sites');
 return out;
}

/** The public layer holds one reading per site. A site counts only when exactly one record has its name at its known place, so a stray
 * or added record cannot stand in for a sensor. @returns {Promise<{readings:Map<number,number[][]>,updated:number|null}>} */
export async function readLayer({fetchImpl=fetch,now=Date.now()}){
 const get=async path=>{
  const response=await fetchImpl(SENSOR_LAYER+path,{cache:'no-store',signal:AbortSignal.timeout(TIMEOUT_MS)});
  let body;const text=(await bounded(response,MAX_BYTES,'ToltHawk layer','ToltHawk layer response too large')).toString();
  try{body=JSON.parse(text);}catch{throw Error('ToltHawk layer returned an unexpected reply');}
  if(body?.error)throw Error('ToltHawk layer refused the request');
  return body;
 };
 const [info,data]=await Promise.all([get('?f=json'),get('/query?where=1%3D1&outFields=name,waterlevel,datetime&returnGeometry=true&outSR=4326&f=json')]);
 if(!Array.isArray(data.features))throw Error('ToltHawk layer returned an unexpected reply');
 const readings=new Map();
 for(const site of CREEK_SENSORS){
  const named=data.features.filter(f=>String(f.attributes?.name??'').trim()===site.layerName);
  if(named.length!==1)continue;
  const {waterlevel:level,datetime:time}=named[0].attributes,{x,y}=named[0].geometry??{};
  if(!(Math.abs(x-site.lon)<.01&&Math.abs(y-site.lat)<.01)||!Number.isInteger(time)||time<=0||time>now+SKEW||!plausibleLevel(level))continue;
  readings.set(site.id,[[time,level]]);
 }
 const edited=info.editingInfo?.dataLastEditDate??info.editingInfo?.lastEditDate;
 return {readings,updated:Number.isFinite(edited)&&edited<=now+SKEW?Math.min(edited,now):null};
}

/** Keep two days of readings, plus the newest one however old it is, so a silent sensor shows its last time. */
export function mergeReadings(previous,readings,now){
 return CREEK_SENSORS.flatMap(({id})=>{
  const old=previous?.rows.find(r=>r.id===id)?.points??[];
  const all=[...new Map([...old,...readings.get(id)??[]].map(p=>[p[0],p])).values()].sort((a,b)=>a[0]-b[0]);
  const points=all.filter((p,i)=>i===all.length-1||p[0]>=now-SENSOR_HISTORY).slice(-1000);
  return points.length?[{id,points}]:[];
 });
}

export async function collectCreekSensors({token='',previous=null,fetchImpl=fetch,now=Date.now()}={}){
 const at=new Date(now).toISOString();
 const snapshot={schemaVersion:1,source:SENSOR_SOURCE,note:SENSOR_NOTE,generatedAt:at,checkedAt:previous?.checkedAt??null,via:previous?.via??null,layerUpdated:previous?.layerUpdated??null,apiError:null,error:null,rows:previous?.rows??[]};
 const accept=(readings,via)=>Object.assign(snapshot,{checkedAt:at,via,rows:mergeReadings(previous,readings,now)});
 if(token){
  try{accept(await readApi({token,fetchImpl,now}),'api');return validateCreekSensors(snapshot,now);}
  catch(error){snapshot.apiError=say(error,'API');}
 }
 try{
  const {readings,updated}=await readLayer({fetchImpl,now});
  accept(readings,'layer');snapshot.layerUpdated=updated===null?null:new Date(updated).toISOString();
 }catch(error){snapshot.error=say(error,'layer');}
 return validateCreekSensors(snapshot,now);
}

export async function run({env=process.env,output=OUTPUT,fetchImpl=fetch,now=Date.now(),log=console.log}={}){
 const previous=await loadPrevious(output,d=>validateCreekSensors(d,now),'Previous creek sensor snapshot unavailable:',{url:PUBLISHED,future:'Published collection time is in the future.',warning:'Published prior creek sensor snapshot unavailable; using local fallback:'});
 const snapshot=await collectCreekSensors({token:env.TOLTHAWK_TOKEN?.trim()??'',previous,fetchImpl,now});
 await writeAtomic(output,JSON.stringify(snapshot)+'\n');
 log(JSON.stringify({event:'creek-sensor-collection',via:snapshot.via,checkedAt:snapshot.checkedAt,layerUpdated:snapshot.layerUpdated,apiError:snapshot.apiError,error:snapshot.error,sites:snapshot.rows.length}));
 if(snapshot.apiError)log('::warning title=ToltHawk API::'+snapshot.apiError+'; the token may have expired.');
 return snapshot;
}
if(import.meta.main)await run();
