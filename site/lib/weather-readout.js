/** What the open weather layer shows at one point on the map, in the words and colours of its key. Every reading comes from
 *  the picture or grid already on the map, so it cannot disagree with the colour under the cursor, and it never turns a
 *  clear or missing spot into a zero.
 *  A reader is (lon, lat) => Promise<{title, detail, color?, band?} | null>; `band` is the place in the key, null is no reading. */
import {LOCAL,localWeight} from './gfs-wide.js';
import {NO_SNOW} from './weather-field.js';
import {CLOUD_BANDS} from './forecast-cloud-volume.js';

const mercator=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360));
const hex=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
const lines=(...parts)=>parts.filter(Boolean).join('\n');
const FAINT=20; // alpha: where a picture thins out at its edge, its colour is no longer worth reading

let spot;
/** One pixel, drawn alone, so no picture is ever unpacked in full just to be pointed at. */
function pixelOf(bitmap,x,y){
 if(!spot){const c=document.createElement('canvas');c.width=c.height=1;spot=c.getContext('2d',{willReadFrequently:true});spot.imageSmoothingEnabled=false;}
 spot.clearRect(0,0,1,1);spot.drawImage(bitmap,x,y,1,1,0,0,1,1);
 return spot.getImageData(0,0,1,1).data;
}
/** Where a point falls on a Web Mercator picture, as a share of its width and height; null when it is off the picture. */
export function placeOn([[west,north],,[east,south]],lon,lat){
 const u=(lon-west)/(east-west),v=(mercator(north)-mercator(lat))/(mercator(north)-mercator(south));
 return u>=0&&u<1&&v>=0&&v<1?[u,v]:null;
}
/** @param {any} image a blob or picture with its four corners @returns {(lon:number,lat:number)=>Promise<ArrayLike<number>|null>} RGBA; null off the picture */
export function pictureReader(image,{decode=blob=>createImageBitmap(blob),pixel=pixelOf}={}){
 let ready;
 return async(lon,lat)=>{
  const at=placeOn(image.coordinates,lon,lat);if(!at)return null;
  const bitmap=await(ready??=Promise.resolve(image.blob?decode(image.blob):image.picture));
  return pixel(bitmap,Math.floor(at[0]*bitmap.width),Math.floor(at[1]*bitmap.height));
 };
}
/** The key's class for a colour read back from a picture, -1 for none. Canvas alpha is premultiplied, so colours return a few steps off. */
export function nearestBand([r,g,b],colors){
 let best=-1,distance=600;
 colors.forEach((c,i)=>{const d=(c[0]-r)**2+(c[1]-g)**2+(c[2]-b)**2;if(d<distance){distance=d;best=i;}});
 return best;
}
/** The local forecast, or the wide one that takes over where the local picture has faded more than halfway out. */
const outside=(image,kind,lon,lat)=>!!image.wide&&localWeight(lon,lat,LOCAL[kind])<.5;
const plain=label=>label.replace('<','');
const COARSE='NOAA GFS, a coarser model';

/** @param {any} rain @param {readonly any[]} bands @param {string} when */
export function rainReader(rain,bands,when,options={}){
 const colors=bands.map(b=>b.rgba),near=rain.blob?pictureReader({blob:rain.blob,coordinates:rain.coordinates},options):null;
 const far=rain.wide?pictureReader(rain.wide,options):null;
 return async(lon,lat)=>{
  const wide=outside(rain,'rain',lon,lat);
  // A forecast with no rain anywhere comes without a picture.
  const rgba=wide?await far(lon,lat):near?await near(lon,lat):placeOn(rain.coordinates,lon,lat)&&[0,0,0,0];
  if(!rgba||rgba[3]&&rgba[3]<FAINT)return null;
  const band=rgba[3]?nearestBand(rgba,colors):-1,source=wide?COARSE:'WPC forecast';
  return band<0?{title:'No rain mapped here',detail:lines(when,'Under 0.01 in, or no forecast')}
   :{title:`${plain(bands[band].label)} in of rain`,detail:lines(when,source),color:bands[band].color,band};
 };
}

/** @param {any} image from loadGustImage @param {readonly any[]} legend key bands, each with its label and colour @param {string} when */
export function gustReader(image,legend,when,options={}){
 const far=image.wide?pictureReader(image.wide,options):null,colors=legend.map(b=>hex(b.color));
 return async(lon,lat)=>{
  if(outside(image,'gust',lon,lat)){
   const rgba=await far(lon,lat);if(!rgba||rgba[3]<FAINT)return null;
   const band=nearestBand(rgba,colors);
   return band<0?null:{title:`Gusts ${plain(legend[band].label)} mph`,detail:lines(when,COARSE),color:legend[band].color,band};
  }
  const gust=image.sample(lon,lat)?.gust;if(!Number.isFinite(gust))return null;
  const band=legend.findLastIndex(b=>gust>=parseFloat(b.label));
  return {title:`Gusts to ${Math.round(gust)} mph`,detail:lines(when,'HRRR model, not a station'),color:legend[Math.max(0,band)].color,band:Math.max(0,band)};
 };
}

/** NWS new snow. The key puts zero first, so `band` 0 is "none expected". */
export function snowReader(image,legend,when,options={}){
 const colors=[NO_SNOW,...legend.map(b=>hex(b.color))],near=pictureReader(image,options),far=image.wide?pictureReader(image.wide,options):null;
 return async(lon,lat)=>{
  let rgba=await near(lon,lat);
  if(!rgba?.[3]&&far)rgba=await far(lon,lat);
  if(!rgba)return null;
  const band=rgba[3]?nearestBand(rgba,colors):-1;
  return band<0?{title:'No snow forecast for this spot',detail:when}:band===0?{title:'No new snow expected',detail:lines(when,'NWS forecast'),color:`rgb(${NO_SNOW.slice(0,3)})`,band}
   :{title:`${plain(legend[band-1].label)} in of new snow`,detail:lines(when,'NWS forecast'),color:legend[band-1].color,band};
 };
}

/** A picture painted in its key's own colours. `clear` is the reading for an unpainted spot. */
export function keyReader(image,legend,{title,detail,clear},options={}){
 const read=pictureReader(image,options),colors=legend.map(b=>hex(b.color));
 return async(lon,lat)=>{
  const rgba=await read(lon,lat);if(!rgba)return null;
  const band=rgba[3]>=FAINT?nearestBand(rgba,colors):-1;
  return band<0?clear:{title:title(legend[band].label),detail,color:legend[band].color,band};
 };
}

const ECHO=[[50,'Very heavy echo'],[40,'Heavy echo'],[30,'Moderate echo'],[20,'Light echo'],[-Infinity,'Faint echo']];
/** @param {any} image @param {readonly {dbz:number,rgb:number[]}[]} ramp every colour the service paints @param {readonly {value:string}[]} legend @param {string} when */
export function radarReader(image,ramp,legend,when,options={}){
 const read=pictureReader(image,options),colors=ramp.map(e=>e.rgb);
 return async(lon,lat)=>{
  const rgba=await read(lon,lat);if(!rgba)return null;
  // The same limit as the county note: weaker than this is not counted as an echo.
  const i=rgba[3]>=40?nearestBand(rgba,colors):-1;
  if(i<0)return {title:'No echo here',detail:lines(when,'Not proof that it is dry')};
  const {dbz,rgb}=ramp[i];
  return {title:`${ECHO.find(([low])=>dbz>=low)[1]} · ${Math.round(dbz)} dBZ`,detail:lines(when,dbz<20&&'May not reach the ground'),
   color:`rgb(${rgb})`,band:legend.findLastIndex(b=>dbz>=Number(b.value))};
 };
}

const LAYERS=CLOUD_BANDS.flatMap(([base,top,count])=>Array(count).fill((top-base)/count)); // metres
const water=packed=>packed?(Math.exp(packed/255*12.75)-1)*1e-4:0; // g/m3, as packed by scripts/collect-hrrr-clouds.py
/** Cloud overhead and fog use the same limits as the county shares in scripts/collect-hrrr-clouds.py. */
const CLOUD_PATH=1,FOG=.017,FALLING=.01;
/** @param {any} volume one HRRR hour @param {string} when */
export function cloudReader(volume,when){
 const [nz,ny,nx]=volume.shape,[w,s,e,n]=volume.bounds3857,R=6378137;
 return async(lon,lat)=>{
  const x=Math.floor((R*lon*Math.PI/180-w)/(e-w)*nx),y=Math.floor((R*mercator(lat)-s)/(n-s)*ny);
  if(!(x>=0&&x<nx&&y>=0&&y<ny))return null;
  let path=0,ground=-1;
  for(let z=0;z<nz;z++){
   const i=4*((z*ny+y)*nx+x);if(volume.values[i+3])continue; // below the model ground
   if(ground<0)ground=i;
   path+=water(volume.values[i])*LAYERS[z];
  }
  if(ground<0)return null;
  const [fog,rain,snow]=[0,1,2].map(c=>water(volume.values[ground+c]));
  const sky=fog>=FOG?'Fog':path>=CLOUD_PATH?'Cloudy':'Clear sky',falls=[rain>=FALLING&&'rain',snow>=FALLING&&'snow'].filter(Boolean).join(' and ');
  return {title:falls?`${sky}, ${falls} falling`:sky,detail:lines(when,'HRRR model forecast'),
   band:falls?snow>rain?3:2:undefined};
 };
}

/** Shows the reading beside the cursor. Pictures decode on first use, so an answer that arrives late, for a spot the cursor
 *  has left, is dropped. A new forecast time answers again for the same spot. @param {any} preview createMapPreview() */
export function createWeatherHover(preview){
 let read=null,tell=(_reading)=>{},turn=0,last=null,lit=null;
 const light=reading=>{if(reading!==lit){lit=reading;tell(reading);}};
 const view={
  get on(){return !!read;},
  /** @param {string} [also] what else is under the cursor: an open alert or area that covers the ground */
  async show(point,lon,lat,also=''){
   const mine=++turn;last=[point,lon,lat,also];
   let reading=null;try{reading=await read?.(lon,lat);}catch{/* no reading: the map and its key still stand */}
   if(mine!==turn)return;
   light(reading??null);
   if(reading)preview.show(lines(reading.title,reading.detail,also),point,reading.color??'');
   else if(also)preview.show(also,point);else preview.remove();
  },
  hide(){turn++;last=null;light(null);},
  /** @param {any} next reader, or null when no weather is on the map @param {(reading:any)=>void} [onReading] */
  set(next,onReading=()=>{}){
   const at=last;light(null);read=next;tell=onReading;
   if(!at)return;
   if(read||at[3])void view.show(...at);else{view.hide();preview.remove();}
  },
 };
 return view;
}
