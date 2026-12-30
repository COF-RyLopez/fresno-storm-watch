/** NOAA GFS rain and wind from the mid-Pacific to the Midwest (scripts/collect-gfs-wide.py), drawn around the detailed local
 *  forecast so the weather does not stop at a line. Same measures, same classes and exactly the same valid times as the local
 *  map; an hour GFS does not have is left out, never stood in for by a neighbour. Near Fresno the local forecast is shown
 *  alone; over the last two degrees of its area it fades into GFS. The fade is a drawing choice: no value is blended. */
import {GUST_STOPS} from './hrrr-model.js';
import {RAIN_BANDS} from './rain-presentation.js';
import {createWeatherFrameCache} from './weather-frame-cache.js';

const HOUR=3600000,MAX_AGE=24*HOUR,ROOT=new URL('../data/gfs-wide/',import.meta.url);
export const FADE=2; // degrees
const EDGE=5; // degrees over which the drawing thins out at the outer limit of the data, so it does not end in a line
/** Where each local forecast is complete. WPC and HRRR both thin out offshore, so the west edge stays near the coast. */
export const LOCAL={rain:Object.freeze([-125.5,31,-109,45]),gust:Object.freeze([-125,32,-113,42.5])};
const mercator=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360));
const latitude=y=>(2*Math.atan(Math.exp(y))-Math.PI/2)*180/Math.PI;
const smooth=t=>{const u=Math.min(1,Math.max(0,t));return u*u*(3-2*u);};
/** 1 well inside the local area, 0 outside it. */
const rise=(value,low,high)=>smooth((value-low)/FADE)*smooth((high-value)/FADE);
export const localWeight=(lon,lat,[west,south,east,north])=>rise(lon,west,east)*rise(lat,south,north);

export function validateGfsWide(m,now=Date.now()){
 const run=Date.parse(m?.run),g=m?.grid;
 if(m?.version!==1||!Number.isFinite(run)||run>now+HOUR||now-run>MAX_AGE)throw Error('GFS wide forecast is missing or old');
 if(!g||![g.west,g.north,g.step].every(Number.isFinite)||!(g.step>0)||!Number.isInteger(g.width)||!Number.isInteger(g.height)||g.width*g.height>200000||g.windStride!==2)throw Error('GFS wide grid changed');
 if(!Array.isArray(m.frames)||m.frames.some(f=>!['rain','wind'].includes(f.kind)||Date.parse(f.valid)!==run+f.lead*HOUR||!/^\d{10}-(rain|wind)-f\d{3}-[a-f0-9]{12}\.gz$/.test(f.file)||!/^[a-f0-9]{64}$/.test(f.sha256)||
   f.kind==='rain'&&Date.parse(f.start)!==run+(f.lead-6)*HOUR))throw Error('GFS wide frames are inconsistent');
 return m;
}

/** The six-hour periods that make up exactly start..end, or null if any is missing. */
export function rainPeriods(manifest,start,end){
 const found=[];
 for(let at=start;at<end;at+=6*HOUR){
  const f=manifest.frames.find(x=>x.kind==='rain'&&Date.parse(x.start)===at);
  if(!f)return null;
  found.push(f);
 }
 return found.length&&Date.parse(found.at(-1).valid)===end?found:null;
}

/** Where a drawn image's pixels fall on the grid: Mercator rows, evenly spaced columns, `scale` pixels per cell. */
export function imagePlan(grid,scale=2){
 const west=grid.west,east=west+(grid.width-1)*grid.step,north=grid.north,south=north-(grid.height-1)*grid.step;
 const width=(grid.width-1)*scale,top=mercator(north),bottom=mercator(south),height=Math.round(width*(top-bottom)/((east-west)*Math.PI/180));
 const lons=Float64Array.from({length:width},(_,x)=>west+(x+.5)/width*(east-west)),lats=Float64Array.from({length:height},(_,y)=>latitude(top+(bottom-top)*(y+.5)/height));
 return {width,height,lons,lats,coordinates:[[west,north],[east,north],[east,south],[west,south]]};
}
/** Colour the grid outside the local area. Smoothing is between neighbouring cells of one map, for display only.
 *  @param {(value:number)=>readonly number[]|null} paint value -> [r,g,b,a] or null for nothing */
export function paintWide(values,grid,local,paint,plan=imagePlan(grid)){
 const {width,height,lons,lats}=plan,out=new Uint8ClampedArray(width*height*4);
 const across=lons.map(l=>rise(l,local[0],local[2])),down=lats.map(l=>rise(l,local[1],local[3]));
 const [[west,north],,[east,south]]=plan.coordinates,edge=(v,a,b)=>smooth(Math.min(v-a,b-v)/EDGE);
 const outerX=lons.map(l=>edge(l,west,east)),outerY=lats.map(l=>edge(l,south,north));
 for(let y=0;y<height;y++){
  const r=(grid.north-lats[y])/grid.step,j=Math.min(grid.height-2,Math.floor(r)),fy=r-j;
  for(let x=0;x<width;x++){
   const share=(1-across[x]*down[y])*outerX[x]*outerY[y];
   if(share<=0)continue;
   const c=(lons[x]-grid.west)/grid.step,i=Math.min(grid.width-2,Math.floor(c)),fx=c-i,o=j*grid.width+i;
   const value=(values[o]*(1-fx)+values[o+1]*fx)*(1-fy)+(values[o+grid.width]*(1-fx)+values[o+grid.width+1]*fx)*fy,rgba=paint(value);
   if(!rgba)continue;
   const p=4*(y*width+x);out[p]=rgba[0];out[p+1]=rgba[1];out[p+2]=rgba[2];out[p+3]=Math.round(rgba[3]*share);
  }
 }
 return out;
}
const gustRgb=GUST_STOPS.map(([mph,c])=>[mph,[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)).concat(255)]);
// Plain loops: these run for every pixel while a forecast plays.
export const rainPaint=inches=>{for(let i=RAIN_BANDS.length-1;i>=0;i--)if(inches>=RAIN_BANDS[i].value)return RAIN_BANDS[i].rgba;return null;};
export const gustPaint=mph=>{for(let i=gustRgb.length-1;i>=0;i--)if(mph>=gustRgb[i][0])return gustRgb[i][1];return null;};

const makeCanvas=(w,h)=>{const c=typeof OffscreenCanvas==='function'?new OffscreenCanvas(w,h):document.createElement('canvas');c.width=w;c.height=h;return c;};
const png=c=>c.convertToBlob?c.convertToBlob({type:'image/png'}):new Promise((done,fail)=>c.toBlob(b=>b?done(b):fail(Error('Image encoding failed')),'image/png'));
async function wideImage(values,grid,local,paint,live){
 const plan=imagePlan(grid),image=new ImageData(paintWide(values,grid,local,paint,plan),plan.width,plan.height);
 const encode=()=>{const c=makeCanvas(plan.width,plan.height);c.getContext('2d').putImageData(image,0,0);return png(c);};
 // A playing map draws the pixels as they are. Encoding a file for each hour would only make it stutter.
 if(live)return {picture:await createImageBitmap(image),coordinates:plan.coordinates,prepare:async()=>({blob:await encode()})};
 return {blob:await encode(),coordinates:plan.coordinates};
}
/** What the gliding picture needs to thin out as fadeLocal does; the faded file itself is made only for the plain stepping picture. */
const localEdge=(image,local)=>({...image,local,fade:FADE,prepare:async()=>image.blob?{blob:(await fadeLocal(image,local)).blob}:{}});
/** Fade a local image out over the edge of its own area, matching paintWide. */
export async function fadeLocal(image,local){
 const bitmap=await createImageBitmap(image.blob),{width,height}=bitmap,c=makeCanvas(width,height),g=c.getContext('2d');
 const [[west,north],,[east,south]]=image.coordinates,top=mercator(north),bottom=mercator(south);
 g.imageSmoothingEnabled=false;g.drawImage(bitmap,0,0);bitmap.close?.();
 g.globalCompositeOperation='destination-in';
 const strip=(gradient,weight)=>{for(let i=0;i<=64;i++)gradient.addColorStop(i/64,`rgba(0,0,0,${weight(i/64).toFixed(4)})`);g.fillStyle=gradient;g.fillRect(0,0,width,height);};
 strip(g.createLinearGradient(0,0,width,0),t=>rise(west+t*(east-west),local[0],local[2]));
 strip(g.createLinearGradient(0,0,0,height),t=>rise(latitude(top+t*(bottom-top)),local[1],local[3]));
 return {...image,blob:await png(c)};
}

export function createWideWeather({fetchImpl=fetch,now=Date.now,root=ROOT}={}){
 let catalog,checked=0;const files=createWeatherFrameCache(6);
 const manifest=()=>{
  if(!catalog||now()-checked>10*60000){
   checked=now();
   catalog=fetchImpl(new URL('latest.json',root),{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)})
    .then(r=>{if(!r.ok)throw Error('GFS wide forecast unavailable');return r.json();}).then(m=>validateGfsWide(m,now()));
   catalog.catch(()=>{});
  }
  return catalog;
 };
 const file=(record,length)=>files.get(record.file,async signal=>{
  const r=await fetchImpl(new URL(record.file,root),{credentials:'omit',cache:'force-cache',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
  if(!r.ok)throw Error('GFS wide hour unavailable');
  const packed=await r.arrayBuffer(),digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',packed))].map(b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==record.sha256)throw Error('GFS wide hour failed its integrity check');
  const body=await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if(body.byteLength!==length)throw Error('GFS wide hour has the wrong size');
  return body;
 });
 return {
  /** Continue a local WPC rain image outward. `live` is for a map that glides: pixels now, files only on request.
   *  Returns it unchanged when GFS cannot match its exact period. */
  async rain(image,live=false){
   try{
    const m=await manifest(),periods=rainPeriods(m,image.cycle.start,image.cycle.end);
    if(!periods)return image;
    const {grid}=m,cells=grid.width*grid.height,total=new Float64Array(cells);
    for(const p of periods){const v=new DataView(await file(p,cells*2));for(let i=0;i<cells;i++)total[i]+=v.getUint16(2*i,true)/1000;}
    const wide=await wideImage(total,grid,LOCAL.rain,rainPaint,live);
    return {...(live?localEdge(image,LOCAL.rain):image.blob?await fadeLocal(image,LOCAL.rain):image),wide,wideRun:Date.parse(m.run)};
   }catch{return image;}
  },
  /** Continue a local HRRR gust image, and its wind lines, outward for the same hour. */
  async gust(image,valid,live=false){
   try{
    const m=await manifest(),record=m.frames.find(f=>f.kind==='wind'&&Date.parse(f.valid)===valid);
    if(!record)return image;
    const {grid}=m,cells=grid.width*grid.height,s=grid.windStride,w=Math.floor((grid.width-1)/s)+1,h=Math.floor((grid.height-1)/s)+1;
    const body=await file(record,cells+2*w*h),wide=await wideImage(new Uint8Array(body,0,cells),grid,LOCAL.gust,gustPaint,live);
    const metres=offset=>Float32Array.from(new Int8Array(body,offset,w*h),v=>v/2);
    const wideWind={u:metres(cells),v:metres(cells+w*h),grid:{x0:grid.west,y0:grid.north,dx:grid.step*s,dy:-grid.step*s,width:w,height:h}};
    return {...(live?localEdge(image,LOCAL.gust):await fadeLocal(image,LOCAL.gust)),wide,wideWind,wideRun:Date.parse(m.run)};
   }catch{return image;}
  },
 };
}
/** The view the Wide button opens: storms from the Gulf of Alaska and Hawaii side in, across to the Midwest. */
export const WIDE_VIEW=Object.freeze([-150,24,-90,52]);
