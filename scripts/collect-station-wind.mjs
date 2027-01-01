/** Wind measured at every Fresno County station in the free NWS observation feed. No key is needed. Rules: docs/measured-wind.md. */
import {STATION_SOURCE,compareNearby,sensorDoubt,validateStationWind} from '../site/lib/station-wind.js';
import {bounded,loadPrevious,writeAtomic} from './lib/snapshot-io.mjs';

const OUTPUT=new URL('../site/data/station-wind-latest.json',import.meta.url);
const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/station-wind-latest.json';
const API='https://api.weather.gov',COUNTY='/CAC019',HOUR=3600000,DAY=24*HOUR,WORKERS=8,MAX_BYTES=8_000_000;
const HEADERS={Accept:'application/geo+json','User-Agent':'FresnoCountyStormWatch/0.105 (https://cof-rylopez.github.io/fresno-storm-watch/)'};
const NETWORKS={PGE:'PG&E station','SC-EDISON':'Southern California Edison station',RAWS:'Fire weather station (RAWS)',ASOS:'Airport station','ASOS-HFM':'Airport station',NonFedAWOS:'Airport station',APRSWXNET:'Volunteer weather station'};
/** NWS quality codes for a value it rejected or questioned. */
const REJECTED=new Set(['X','Q','B']);

async function get(url,fetchImpl){
 for(let left=2;;left--){
  try{
   const response=await fetchImpl(url,{headers:HEADERS,signal:AbortSignal.timeout(20_000)});
   return JSON.parse((await bounded(response,MAX_BYTES,'NWS','NWS response too large')).toString());
  }catch(error){if(!left)throw error;await new Promise(done=>setTimeout(done,1000));}
 }
}

/** "SCE Point Rd" -> "Point Rd", "PANOCHE ROAD" -> "Panoche Road", "HUNTINGTON LAKE NEAR BIG CREEK 2NE  (HNT)" -> "Huntington Lake". */
export function stationName(raw){
 let name=String(raw??'').replace(/^(SCE|[A-Z]W\d{4}|[A-Z0-9]+-\d+|Fresno,)\s+/,'').replace(/\s+NEAR .*$/,'').replace(/\s*\([A-Z]+\)$/,'').replace(/\s+EMS$/,'').replace(/^- /,'').replace(/\s+/g,' ').trim();
 if(name===name.toUpperCase())name=name.toLowerCase().replace(/(^|[\s-])[a-z]/g,c=>c.toUpperCase());
 return name.slice(0,60)||'Weather station';
}

/** The state list is about 20 pages, so it is read once a day. The per-zone lists are cut short and miss stations, and the state list
 *  itself sometimes comes back with stations missing (27 of 187 on 2026-12-31), so a new list only ever adds to the known one. */
export async function listStations(fetchImpl=fetch){
 const found=[];let url=`${API}/stations?state=CA&limit=500`;
 for(let page=0;page<40;page++){
  const data=await get(url,fetchImpl);
  if(!Array.isArray(data.features))throw Error('NWS station list is not in the expected form');
  if(!data.features.length)break;
  for(const {geometry,properties:p} of data.features){
   if(!String(p?.county??'').endsWith(COUNTY)||!/^\w{1,20}$/.test(p.stationIdentifier))continue;
   const [lon,lat]=geometry?.coordinates??[],metres=p.elevation?.value;
   if([lon,lat,metres].every(Number.isFinite))found.push({id:p.stationIdentifier,name:stationName(p.name),lon,lat,ft:Math.round(metres*3.28084)});
  }
  const next=new URL(data.pagination?.next??'about:blank');
  if(next.origin!==API)break;
  url=next.href;
 }
 if(found.length<40)throw Error('NWS station list is unexpectedly short');
 return found;
}

const mph=(field,max=250)=>{
 const v=field?.value;
 return Number.isFinite(v)&&v>=0&&field.unitCode==='wmoUnit:km_h-1'&&!REJECTED.has(field.qualityControl)&&v/1.609344<=max?Math.round(v/1.609344*10)/10:null;
};
/** One station's last 24 hours, or null when it measured no wind. */
export function stationRow(station,data,now){
 if(!Array.isArray(data?.features))throw Error('NWS observations are not in the expected form');
 const list=data.features.map(({properties:p})=>({time:Date.parse(p.timestamp),speed:mph(p.windSpeed),gust:mph(p.windGust),dir:Number.isFinite(p.windDirection?.value)?p.windDirection.value:null}))
  .filter(r=>r.time<=now+600_000&&r.time>=now-DAY).sort((a,b)=>a.time-b.time);
 const wind=list.findLast(r=>r.speed!==null),gusts=list.filter(r=>r.gust!==null),gust=gusts.at(-1);
 if(!wind&&!gust)return null;
 const high=gusts.reduce((a,r)=>!a||r.gust>=a.gust?r:a,null),p=data.features[0].properties;
 return {...station,by:NETWORKS[p.subProvider]??NETWORKS[p.provider]??'Weather station',wind:wind?[wind.time,wind.speed]:null,gust:gust?[gust.time,gust.gust]:null,high:high?[high.time,high.gust]:null,doubt:sensorDoubt(list)};
}

export async function collectStationWind({previous=null,fetchImpl=fetch,now=Date.now()}={}){
 let known=previous?.known??[],listed=previous?.listedAt??null;
 if(!known.length||!(now-Date.parse(listed)<DAY)){
  try{known=[...new Map([...known,...await listStations(fetchImpl)].map(s=>[s.id,s])).values()];listed=new Date(now).toISOString();}
  catch(error){if(!known.length)throw error;console.warn('NWS station list not refreshed:',error.message);}
 }
 const start=new Date(now-DAY).toISOString().slice(0,19)+'Z',rows=[],queue=[...known];let failed=0;
 await Promise.all(Array.from({length:WORKERS},async()=>{
  for(let station;station=queue.shift();){
   try{
    const row=stationRow(station,await get(`${API}/stations/${station.id}/observations?start=${start}&limit=500`,fetchImpl),now);
    if(row)rows.push(row);
   }catch{
    // The last good reading stays, with its own time, so it leaves the map by itself when it is old.
    failed++;const old=previous?.rows.find(r=>r.id===station.id);if(old)rows.push(old);
   }
  }
 }));
 if(failed>known.length/2)throw Error(`NWS observations failed for ${failed} of ${known.length} stations`);
 // Judged afresh each time, so a station that calmed down is not marked for good.
 const fresh=rows.map(r=>r.doubt==='near'?{...r,doubt:null}:r).sort((a,b)=>a.id.localeCompare(b.id));
 return validateStationWind({schemaVersion:1,source:STATION_SOURCE,generatedAt:new Date(now).toISOString(),listedAt:listed,failed,rows:compareNearby(fresh),known},now);
}

async function main(){
 const started=Date.now();
 const previous=await loadPrevious(OUTPUT,validateStationWind,'Previous station wind unavailable:',{url:PUBLISHED,future:'Published collection time is in the future.',warning:'Published prior station wind unavailable; using local fallback:'});
 const snapshot=await collectStationWind({previous});
 await writeAtomic(OUTPUT,JSON.stringify(snapshot)+'\n');
 console.log(JSON.stringify({event:'station-wind-collection',generatedAt:snapshot.generatedAt,durationMs:Date.now()-started,known:snapshot.known.length,stations:snapshot.rows.length,failed:snapshot.failed,doubtful:snapshot.rows.filter(r=>r.doubt).map(r=>`${r.id}:${r.doubt}`)}));
}
if(import.meta.main)await main();
