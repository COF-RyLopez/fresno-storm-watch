/** Plain answers to the first questions people ask about weather, worked out from forecasts the app already publishes.
 *  Amounts and gusts are NWS Hanford grid values at named places, never a basin average. Rules: a missing or partial
 *  series is left out, never counted as zero; an amount belongs to its whole six-hour period, so rain is said to come
 *  "after" the period starts; nothing is interpolated and no action threshold is implied. */
import {hrrrAt} from './hrrr-model.js';
const HOUR=3600000,ZONE='America/Los_Angeles';
export const ANSWER_HOURS=72,GUST_HOURS=48,WEEK_HOURS=168;
const ISSUE_MAX=24*HOUR,CHECK_CURRENT=45*60000,CHECK_MAX=6*HOUR;
const clock=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'numeric',minute:'2-digit'});
const weekday=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'short'});
const day=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE});

/** "10 PM" today, "Thu 10 PM" on another day. */
export function shortTime(time,now=Date.now()){
 const hour=clock.format(time).replace(':00','');
 return day.format(time)===day.format(now)?hour:`${weekday.format(time)} ${hour}`;
}
/** "Friant / Millerton vicinity" -> "Friant": enough to recognise on a card; the full name stays in Details. */
export const shortPlace=name=>String(name||'').split(' / ')[0].replace(/ (vicinity|urban area)$/,'');
const inches=value=>`${value>=.1?value.toFixed(1):value.toFixed(2)} in`;
const gap=(detail='Forecast could not be checked')=>({state:'gap',headline:'Not available',detail,at:null});

/** Periods from now to the horizon, or null when any part of that time is missing. */
function covered(rows,now,hours){
 const found=(rows||[]).filter(r=>r.end>now&&r.start<now+hours*HOUR);
 if(!found.length||found[0].start>now||found.at(-1).end<now+hours*HOUR)return null;
 if(found.some((r,i)=>!Number.isFinite(r.value)||i&&r.start!==found[i-1].end))return null;
 return found;
}
const issuedNow=(issued,now)=>Number.isFinite(issued)&&issued<=now+5*60000&&now-issued<=ISSUE_MAX;

/** The whole storm when its end is known and published that far, otherwise the usual window. */
function toStormEnd(until,now,hours,answer){
 const storm=Number.isFinite(until)?Math.min((until-now)/HOUR,WEEK_HOURS):0;
 if(storm<=hours)return answer(hours);
 const whole=answer(storm);
 return whole.state==='gap'?answer(hours):whole;
}
/** Shared by rain and snow: when it starts, the most any place gets and, for a storm, its heaviest six hours there. */
const amounts=(places,now,least,format,what,until)=>toStormEnd(until,now,ANSWER_HOURS,hours=>amountsFor(places,now,least,format,what,hours,Number.isFinite(until)));
function amountsFor(places,now,least,format,what,hours,storm){
 const totals=places.map(p=>({...p,rows:covered(p.rows,now,hours)})).filter(p=>p.rows)
  .map(p=>({name:p.name,total:p.rows.reduce((sum,r)=>sum+r.value,0),first:p.rows.find(r=>r.value>=least),peak:p.rows.reduce((a,b)=>b.value>a.value?b:a),end:p.rows.at(-1).end}));
 if(!totals.length)return gap();
 const wet=totals.filter(p=>p.first);
 if(!wet.length)return {state:'none',headline:`No ${what.toLowerCase()} expected`,detail:`Through ${shortTime(Math.min(...totals.map(p=>p.end)),now)}`,at:null,places:totals.length};
 const first=wet.reduce((a,b)=>b.first.start<a.first.start?b:a).first,most=wet.reduce((a,b)=>b.total>a.total?b:a);
 return {state:'expected',headline:`${what} ${first.start<=now?`by ${shortTime(first.end,now)}`:`after ${shortTime(first.start,now)}`}`,
  detail:`Up to ${format(most.total)} by ${shortTime(most.end,now)}`,place:most.name,places:totals.length,
  // The map reaches 72 hours: a later start opens its overview instead.
  at:first.start<now+ANSWER_HOURS*HOUR?Math.max(first.start,now):null,
  ...(storm&&{peakAt:Math.max(most.peak.start,now),extra:`Heaviest ${shortTime(Math.max(most.peak.start,now),now)} – ${clock.format(most.peak.end).replace(':00','')}`})};
}

/** @param {any} snapshot data/comparison-latest.json @param {number} [now] @param {number | null} [stormEnd] */
export function rainAnswer(snapshot,now=Date.now(),stormEnd=null){
 const checked=Date.parse(snapshot?.generatedAt),age=now-checked;
 if(!Array.isArray(snapshot?.points)||!(age>=-120000&&age<=CHECK_MAX))return gap();
 const places=snapshot.points.flatMap(({point,rows})=>{
  const nws=rows?.find(r=>r.id==='nws');
  return nws&&!nws.error&&issuedNow(nws.issued,now)?[{name:point.name,rows:nws.rain}]:[];
 });
 const answer=amounts(places,now,.01,inches,'Rain',stormEnd);
 return answer.state==='gap'||age<=CHECK_CURRENT?answer:{...answer,detail:`${answer.detail} · checked ${shortTime(checked,now)}`};
}

/** @param {any[]} sites command-snow loadSnowForecast(): new snowfall in mm at two Sierra points @param {number} [now] @param {number | null} [stormEnd] */
export function snowAnswer(sites,now=Date.now(),stormEnd=null){
 const places=(sites||[]).filter(s=>issuedNow(s.issued,now)).map(s=>({name:s.name,rows:s.snow}));
 return amounts(places,now,.254,mm=>`${mm/25.4<1?(mm/25.4).toFixed(1):Math.round(mm/25.4)} in`,'Snow',stormEnd);
}

/** The last hour the wind map can show, so the card never names a moment a tap cannot open. Null when the HRRR field is not
 *  current: the map then shows the NWS samples themselves, which run past 48 hours. */
export const gustHorizon=(manifest,now=Date.now())=>manifest&&hrrrAt(manifest,now,now).frame?Date.parse(manifest.frames.at(-1).valid):null;

/** @param {any} snapshot data/wind-latest.json @param {number} [now] @param {number | null} [until] @param {number | null} [stormEnd]
 *  In a storm the card names its strongest gust even past the wind map; a tap then opens the strongest hour the map has. */
export function gustAnswer(snapshot,now=Date.now(),until=null,stormEnd=null){
 const mapHours=Math.min(GUST_HOURS,until===null?GUST_HOURS:(until-now)/HOUR),onMap=strongestGust(snapshot,now,mapHours);
 const storm=toStormEnd(stormEnd,now,mapHours,hours=>strongestGust(snapshot,now,hours));
 if(storm.state==='gap'||storm.at<=now+mapHours*HOUR)return storm;
 return {...storm,at:onMap.at};
}
function strongestGust(snapshot,now,hours){
 if(!(hours>0))return gap();
 let best=null,places=0;
 for(const site of snapshot?.sites||[]){
  if(site.error||!issuedNow(site.forecast?.issued,now))continue;
  const rows=covered(site.forecast.series?.windGust,now,hours);
  if(!rows)continue;
  places++;
  for(const r of rows)if(!best||r.value>best.value)best={value:r.value,start:Math.max(r.start,now),name:site.name};
 }
 if(!best)return gap();
 return {state:'expected',headline:`Gusts to ${Math.round(best.value)} mph`,detail:`${shortPlace(best.name)}, ${best.start<=now?'now':shortTime(best.start,now)}`,
  place:best.name,at:best.start,places};
}

const feature=(place,kind,properties)=>({type:'Feature',geometry:{type:'Point',coordinates:[place.longitude,place.latitude]},
 properties:{id:`${kind}:${place.id}`,kind,bubble:true,...properties}});

/** Numbers for the map, read from the same HRRR grid cell that colours it, so number and shading always agree. */
export function gustPlaces(places,sample,valid,color){
 return places.flatMap(place=>{
  const gust=sample(place.longitude,place.latitude)?.gust;
  if(!Number.isFinite(gust))return [];
  const label=String(Math.round(gust)),readout=`${place.name} · gust ${label} mph\nHRRR model forecast · ${valid}\nNearest 3 km model cell, not a station reading`;
  return [feature(place,'gust',{label,unit:'mph',place:shortPlace(place.name),name:readout,readout,value:gust,color:color(gust)})];
 });
}

/** The rain class painted at each place. Unpainted places get no number: that can be dry, outside coverage or missing. */
export function rainPlaces(places,rain,pixel,bands,valid){
 const [[west,north],,[east,south]]=rain.coordinates,y=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360));
 return places.flatMap(place=>{
  const u=(place.longitude-west)/(east-west),v=(y(north)-y(place.latitude))/(y(north)-y(south));
  if(!(u>=0&&u<1&&v>=0&&v<1))return [];
  const [r,g,b,a]=pixel(u,v);
  if(!a)return [];
  // Canvas alpha is premultiplied, so a colour read back can be a step or two off: take the nearest class.
  const band=bands.map(x=>({x,d:(x.rgba[0]-r)**2+(x.rgba[1]-g)**2+(x.rgba[2]-b)**2})).reduce((m,n)=>n.d<m.d?n:m);
  if(band.d>300)return [];
  const label=band.x.label.replace('<',''),readout=`${place.name} · rain ${band.x.label} in\nWPC forecast · ${valid}\nAmount class painted on the map at this place`;
  return [feature(place,'rain-place',{label,unit:'in',place:shortPlace(place.name),name:readout,readout,value:band.x.value,color:band.x.color})];
 });
}

/** Decode a presented rain image once for point reads. */
export async function rainPixels(blob){
 const image=await createImageBitmap(blob),canvas=document.createElement('canvas');
 canvas.width=image.width;canvas.height=image.height;
 const context=canvas.getContext('2d',{willReadFrequently:true});
 if(!context)throw Error('Rain image cannot be read');
 context.drawImage(image,0,0);image.close?.();
 const {data,width,height}=context.getImageData(0,0,canvas.width,canvas.height);
 return (u,v)=>{const i=4*(Math.floor(v*height)*width+Math.floor(u*width));return data.subarray(i,i+4);};
}

const RAIN_DBZ=20,FAINT_DBZ=5,SPECKLE=.002;
/** What the radar shows inside the county: share of its area with rain-strength (20 dBZ and up) and with any echo. A few
 *  stray pixels are ground clutter as often as rain, so under 0.2% of the county counts as nothing.
 *  @param {Uint8ClampedArray} pixels radar RGBA, already cut to the county @param {number} area county pixels */
export function countyEcho(pixels,area,ramp){
 let rain=0,any=0;const seen=new Map();
 for(let i=0;i<pixels.length;i+=4){
  if(pixels[i+3]<40)continue;
  const key=pixels[i]<<16|pixels[i+1]<<8|pixels[i+2];
  if(!seen.has(key))seen.set(key,ramp.reduce((m,e)=>{const d=(e.rgb[0]-pixels[i])**2+(e.rgb[1]-pixels[i+1])**2+(e.rgb[2]-pixels[i+2])**2;return d<m.d?{d,dbz:e.dbz}:m;},{d:Infinity,dbz:0}).dbz);
  const dbz=seen.get(key);if(dbz>=RAIN_DBZ)rain++;if(dbz>=FAINT_DBZ)any++;
 }
 const share=n=>area?n/area:0;
 return {kind:share(rain)>=SPECKLE?'rain':share(any)>=SPECKLE?'faint':'none',rain:share(rain)};
}
const portion=share=>share<.01?'under 1%':`about ${Math.round(share*100)}%`;
export const echoNote=echo=>echo.kind==='rain'?`rain over ${portion(echo.rain)} of the county`:echo.kind==='faint'?'faint echoes over the county':'nothing over the county';

/** Cut a map picture to the county outline. @param {any} image @param {any} shape GeoJSON geometry */
async function cutToCounty(image,shape){
 const bitmap=await createImageBitmap(image.blob);
 const [[west,north],,[east,south]]=image.coordinates,y=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)),W=bitmap.width,H=bitmap.height;
 const px=(lon,lat)=>[(lon-west)/(east-west)*W,(y(north)-y(lat))/(y(north)-y(south))*H];
 const rings=shape.type==='Polygon'?shape.coordinates:shape.coordinates.flat(),points=rings.flat().map(p=>px(...p));
 const x0=Math.max(0,Math.floor(Math.min(...points.map(p=>p[0])))),y0=Math.max(0,Math.floor(Math.min(...points.map(p=>p[1]))));
 const w=Math.min(W,Math.ceil(Math.max(...points.map(p=>p[0]))))-x0,h=Math.min(H,Math.ceil(Math.max(...points.map(p=>p[1]))))-y0;
 if(!(w>0&&h>0))throw Error('Image does not cover the county');
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const g=canvas.getContext('2d',{willReadFrequently:true});
 g.beginPath();for(const ring of rings){ring.forEach((p,i)=>{const [a,b]=px(...p);i?g.lineTo(a-x0,b-y0):g.moveTo(a-x0,b-y0);});g.closePath();}
 g.fill('evenodd');const mask=g.getImageData(0,0,w,h).data;let area=0;for(let i=3;i<mask.length;i+=4)if(mask[i]>127)area++;
 g.globalCompositeOperation='source-in';g.drawImage(bitmap,-x0,-y0);bitmap.close?.();
 return {pixels:g.getImageData(0,0,w,h).data,area};
}
/** @param {any} image @param {any[]} ramp @param {any} shape */
export async function readCountyEcho(image,ramp,shape){
 if(!ramp.length)throw Error('Radar colour scale unavailable');
 const {pixels,area}=await cutToCounty(image,shape);
 return countyEcho(pixels,area,ramp);
}
/** Whether a rain picture paints anything inside the county. Unpainted can be dry, under 0.01 in or missing, so the words
 *  are about the map, not a promise of dry weather. @param {Uint8ClampedArray} pixels @param {number} area */
export function countyRainNote(pixels,area){
 let painted=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]>20)painted++;
 return area&&painted/area<SPECKLE?'none mapped over the county':'';
}
/** @param {any} rain @param {any} shape */
export async function readCountyRain(rain,shape){const {pixels,area}=await cutToCounty(rain,shape);return countyRainNote(pixels,area);}

const FOG_SHARE=.02,CLOUD_SHARE=.1;
/** What the HRRR hour says about the sky over the county. `sky` holds shares of the county: any cloud overhead, and cloud at
 *  the ground thick enough to cut visibility under about a kilometre. Null when the hour was collected without them. */
export function skyNote(sky){
 if(!Number.isFinite(sky?.cloud)||!Number.isFinite(sky?.fog))return '';
 return sky.fog>=FOG_SHARE?`fog over ${portion(sky.fog)} of the county`:sky.cloud>=CLOUD_SHARE?`clouds over ${portion(sky.cloud)} of the county`
  :sky.cloud>=SPECKLE?'mostly clear over the county':'clear over the county';
}
/** @param {any} catalog loadForecastClouds() */
export function skyAnswer(catalog,now=Date.now()){
 const hours=(catalog?.frames||[]).filter(f=>f.valid>now-HOUR/2);
 if(!hours.length||hours.some(f=>!skyNote(f.sky)))return gap();
 const until=`HRRR forecast to ${shortTime(hours.at(-1).valid,now)}`,most=(of)=>hours.reduce((a,b)=>b.sky[of]>a.sky[of]?b:a);
 const when=f=>f.valid<=now+HOUR/2?'now':`by ${shortTime(f.valid,now)}`;
 const fog=hours.find(f=>f.sky.fog>=FOG_SHARE),cloud=hours.find(f=>f.sky.cloud>=CLOUD_SHARE);
 if(fog)return {state:'expected',headline:`Fog ${when(fog)}`,detail:`Up to ${portion(most('fog').sky.fog)} of the county · ${until}`,at:fog.valid};
 if(cloud)return {state:'expected',headline:`Clouds ${when(cloud)}`,detail:`Up to ${portion(most('cloud').sky.cloud)} of the county · ${until}`,at:cloud.valid};
 return {state:'none',headline:`${hours.some(f=>f.sky.cloud>=SPECKLE)?'Mostly clear':'Clear'} to ${shortTime(hours.at(-1).valid,now)}`,detail:'No fog in the HRRR forecast',at:null};
}
export async function loadSkyAnswer(signal){
 const {loadForecastClouds}=await import('./forecast-cloud-data.js');
 return skyAnswer(await loadForecastClouds(signal));
}
export function radarAnswer(echo,time,now=Date.now()){
 if(now-time>60*60000)return gap('No recent radar scan');
 const when=shortTime(time,now);
 return echo.kind==='rain'?{state:'expected',headline:'Rain on radar',detail:`${portion(echo.rain).replace(/^./,c=>c.toUpperCase())} of the county, ${when}`,at:null}
  :echo.kind==='faint'?{state:'none',headline:'Faint echoes only',detail:`May not reach the ground, ${when}`,at:null}
  :{state:'none',headline:'Nothing on radar',detail:`Fresno County, ${when}`,at:null};
}
export async function loadRadarAnswer(signal,shape){
 const {loadMosaicCatalog,loadMosaicImage}=await import('./regional-radar-data.js');
 const catalog=await loadMosaicCatalog(signal),frame=catalog.frames.at(-1);
 const image=await loadMosaicImage(frame,signal,{bounds:[-121,35.8,-118.2,37.7]});
 return radarAnswer(await readCountyEcho(image,catalog.ramp,shape),frame.time);
}

async function read(file,signal){
 const r=await fetch(new URL(`../data/${file}`,import.meta.url),{credentials:'omit',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
 if(!r.ok)throw Error(`${file} unavailable`);
 return r.json();
}
/** @param {AbortSignal} signal @param {number | null} [stormEnd] */
export const loadRainAnswer=async(signal,stormEnd=null)=>rainAnswer(await read('comparison-latest.json',signal),Date.now(),stormEnd);
/** @param {AbortSignal} signal @param {number | null} [stormEnd] */
export async function loadGustAnswer(signal,stormEnd=null){
 const [snapshot,manifest]=await Promise.all([read('wind-latest.json',signal),read('hrrr/latest.json',signal).catch(()=>null)]);
 const now=Date.now();
 return gustAnswer(snapshot,now,gustHorizon(manifest,now),stormEnd);
}
export const loadPlaces=async signal=>(await read('wind-watchlist.json',signal)).sites;
export const unavailable=()=>gap();
