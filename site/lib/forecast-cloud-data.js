import {boundedVolumeBytes} from './radar-volume-data.js';
import {CLOUD_BANDS,CLOUD_CHANNELS,CLOUD_SHAPE,unpackClouds} from './forecast-cloud-volume.js';

const base=new URL('../data/hrrr-clouds/',import.meta.url);
const HOUR=3600000;
const shape=CLOUD_SHAPE,heightRange=[0,16000];
const byteCount=shape.reduce((a,b)=>a*b,1)*CLOUD_CHANNELS.length;
const columns=shape[1]*shape[2];
const windCount=shape[1]*shape[2]*2;
const r=6378137;
const x=lon=>r*lon*Math.PI/180;
const y=lat=>r*Math.log(Math.tan(Math.PI/4+lat*Math.PI/360));
const bounds=[x(-121.5),y(35.5),x(-117.7),y(38.65)];
const wideBounds=[x(-125.5),y(32),x(-113),y(42.5)]; // WIDE_BOUNDS in scripts/collect-hrrr-clouds.py
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function validateForecastClouds(doc,now=Date.now()){
 const run=Date.parse(doc?.run);
 if(doc?.version!==3||!Number.isFinite(run)||run%HOUR!==0||run>now||run+12*HOUR<now||
   !same(doc.shape,shape)||!same(doc.channels,CLOUD_CHANNELS)||!same(doc.bands,CLOUD_BANDS)||!same(doc.heightRange,heightRange)||
   !Array.isArray(doc.bounds3857)||doc.bounds3857.length!==4||
   doc.bounds3857.some((value,i)=>!Number.isFinite(value)||Math.abs(value-bounds[i])>.1)||
   !Array.isArray(doc.frames)||doc.frames.length!==12)
  throw Error('Current HRRR cloud forecast unavailable');
 const around=Array.isArray(doc.wideBounds3857)&&doc.wideBounds3857.length===4&&doc.wideBounds3857.every((value,i)=>Math.abs(value-wideBounds[i])<=.1);
 const cycle=new Date(run).toISOString().slice(0,13).replaceAll('-','').replace('T','');
 const frames=doc.frames.map((frame,i)=>{
  const lead=i+1,valid=Date.parse(frame?.valid),hash=frame?.sha256;
  if(frame?.lead!==lead||valid!==run+lead*HOUR||typeof hash!=='string'||!(/^[a-f0-9]{64}$/).test(hash)||
    frame.file!==`${cycle}-f${String(lead).padStart(2,'0')}-${hash.slice(0,12)}.gz`||
    !Number.isInteger(frame.bytes)||frame.bytes<=0||frame.bytes>1000000||
    typeof frame.wind!=='boolean')
   throw Error('Invalid HRRR cloud forecast hour');
  // The coarser clouds around the county are extra: a run without them, or with a bad record, still shows the county.
  const w=frame.wide,wide=around&&typeof w?.sha256==='string'&&(/^[a-f0-9]{64}$/).test(w.sha256)&&
   w.file===`${cycle}-f${String(lead).padStart(2,'0')}-wide-${w.sha256.slice(0,12)}.gz`&&
   Number.isInteger(w.bytes)&&w.bytes>0&&w.bytes<=1000000?w:null;
  return {...frame,valid,wide};
 });
 return {run,frames,bounds3857:[...doc.bounds3857]};
}

async function read(name,limit,signal,cache='no-store'){
 const response=await fetch(new URL(name,base),{
  credentials:'omit',redirect:'error',cache,signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])
 });
 if(!response.ok)throw Error(`HRRR clouds HTTP ${response.status}`);
 return boundedVolumeBytes(response.body,limit);
}

export async function loadForecastClouds(signal){
 const bytes=await read('latest.json',30000,signal);
 return validateForecastClouds(JSON.parse(new TextDecoder().decode(bytes)));
}

async function verified(record,expected,signal){
 const compressed=await read(record.file,record.bytes,signal,'force-cache');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',compressed)),
  byte=>byte.toString(16).padStart(2,'0')).join('');
 if(compressed.length!==record.bytes||hash!==record.sha256)throw Error('HRRR cloud frame integrity check failed');
 const inflated=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
 const bundle=await boundedVolumeBytes(inflated,expected);
 signal.throwIfAborted();
 if(bundle.length!==expected)throw Error('HRRR cloud volume shape mismatch');
 return bundle;
}
/** Cells, model ground and clear-air blocks from one inflated file; both sizes of map share the layout. */
function cloudBox(bundle,view){
 const terrain=Float32Array.from({length:columns},(_,i)=>view.getInt16(byteCount+i*2,true));
 return {...unpackClouds(bundle.subarray(0,byteCount),terrain),terrain,shape};
}

/** One forecast hour. `around` also loads the coarser clouds for California and the ocean beside it (3D map only). */
export async function loadForecastCloudHour(catalog,frame,signal,{around=false}={}){
 if(!catalog.frames.includes(frame))throw Error('Unknown HRRR forecast hour');
 const [bundle,far]=await Promise.all([
  verified(frame,byteCount+columns*2+(frame.wind?windCount*2:0),signal),
  around&&frame.wide?verified(frame.wide,byteCount+columns*2,signal).catch(error=>{signal.throwIfAborted();console.warn('Clouds around the county',error.message);return null;}):null
 ]);
 const view=new DataView(bundle.buffer,bundle.byteOffset);
 const box=cloudBox(bundle,view);
 const wide=far?{...cloudBox(far,new DataView(far.buffer,far.byteOffset)),bounds3857:wideBounds}:null;
 let wind=null;
 if(frame.wind){
  const start=byteCount+columns*2;
  const vectors=new Float32Array(windCount);
  for(let i=0;i<windCount;i++){
   vectors[i]=view.getInt16(start+i*2,true)/100;
   if(Math.abs(vectors[i])>200)throw Error('Invalid HRRR surface wind');
  }
  wind={vectors,width:shape[2],height:shape[1],bounds:catalog.bounds3857};
 }
 return {...box,wide,valid:frame.valid,bounds3857:catalog.bounds3857,heightRange,wind};
}
