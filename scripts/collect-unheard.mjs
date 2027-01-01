/** Waze storm reports that no public record shows. Compares this run's Waze copy with CHP's log, NWS local storm reports, Caltrans closures and
 * utility outages, and writes site/data/unheard-latest.json. A record that could not be read is saved as a failed check,
 * never as "no match". Runs after the waze, power and mrms steps. Rules: docs/unheard-reports.md. */
import {countyGeometry} from '../site/lib/model.js';
import {pointInRings,validPoint} from '../site/lib/power-geometry.js';
import {chpCategory} from '../site/lib/calls-model.js';
import {validateWazeSnapshot,wazeKind} from '../site/lib/waze-model.js';
import {CHECKS,HOUR,KEEP,KINDS,MATCH_HOURS,NEAR,SPREAD,UNHEARD_FILE,UNHEARD_NOTE,UNHEARD_SOURCE,matchReport,milesTo,nearbyRecords,validateUnheard} from '../site/lib/unheard-model.js';
import {chpTime,readChp} from './collect-calls.mjs';
import {bounded,fresnoCounty,loadPrevious,siteJson,writeAtomic} from './lib/snapshot-io.mjs';

const OUTPUT=new URL('../site/data/'+UNHEARD_FILE,import.meta.url);
const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/'+UNHEARD_FILE;
export const LSR_LIST='https://api.weather.gov/products/types/LSR/locations/HNX';
export const CHAINS='https://quickmap.dot.ca.gov/data/cc.kml';
export const CLOSURES='https://quickmap.dot.ca.gov/data/lcs2way.kml';
const MAX_BYTES=12_000_000,TIMEOUT_MS=30_000,LSR_LIMIT=20,LSR_WINDOW=12*HOUR;
/** A closure this old is a long job, not something new to check. */
const CLOSURE_MAX_AGE=24*HOUR;
const STORM=/flood|storm|slide|slip ?out|\bmud|debris|emergency|weather|wash ?out|high water|\bsnow|avalanche|rock ?fall/i;

const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/** NWS local storm reports: fixed columns, two lines per event, Pacific time. Remarks can hold private detail, so they are never read.
 * @param {string} text @returns {{type:string,point:number[],at:string}[]} */
export function parseLsr(text){
  if(!/Local Storm Report/i.test(String(text)))throw new Error('NWS storm report is not the expected text');
  const lines=text.split(/\r?\n/),out=[];
  for(let i=0;i<lines.length-1;i++){
    const a=lines[i].match(/^(\d\d)(\d\d) ([AP])M +(.{1,17}?) {1,}.*?(\d{2}\.\d+)N +(\d{2,3}\.\d+)W\s*$/),b=lines[i+1].match(/^(\d\d)\/(\d\d)\/(\d{4})\b/);
    if(!a||!b)continue;
    const at=chpTime(`${MONTHS[b[1]-1]} ${Number(b[2])} ${b[3]} ${Number(a[1])}:${a[2]}${a[3]}M`),point=[-Number(a[6]),Number(a[5])];
    if(at&&validPoint(point))out.push({type:lines[i].slice(12,29).trim(),point,at});
  }
  return out;
}

const pairs=text=>text.trim().split(/\s+/).map(c=>c.split(',').slice(0,2).map(Number)).filter(validPoint);
/** Caltrans closures in effect: each has one or two points, then a separate line under the same closure number.
 * @param {string} kml @returns {{id:string,title:string,where:string|null,why:string,what:string,line:number[][],drawn:boolean,storm:boolean,full:boolean,block:string}[]} */
export function parseClosures(kml){
  if(!/<kml[\s>]/.test(String(kml)))throw new Error('Caltrans closures are not the expected KML');
  const byId=new Map(),out=[];
  for(const [,block] of kml.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)){
    const line=[...block.matchAll(/<coordinates>([\s\S]*?)<\/coordinates>/g)].flatMap(m=>pairs(m[1]));
    if(!line.length)continue;
    const path=block.match(/<name>\s*(\S+) Log (\d+) path\s*<\/name>/);
    if(path){const c=byId.get(path[1]+':'+path[2]);if(c){c.line=c.drawn?[...c.line,...line]:line;c.drawn=true;}continue;}
    const title=block.match(/class="iw-title">([^<]*)</)?.[1].replace(/\s+/g,' ').trim(),id=block.match(/Closure ID:\s*([^,<\s]+),\s*Log Number:\s*(\d+)/);
    if(!title||!id)continue;
    const key=id[1]+':'+id[2];
    if(byId.has(key)){const c=byId.get(key);if(!c.drawn)c.line.push(line[0]);continue;}
    const why=block.match(/Due to ([^<]*)</)?.[1].trim()??'';
    // The start and end points share one closure number; the drawn line that follows replaces them.
    const c={id:key,title,where:block.match(/class="iw-text">\s*((?:From|At) [^<]*)</)?.[1].trim()??null,why,block,what:`${title}${why?`, ${why.toLowerCase()}`:''}`,line:[line[0]],drawn:false,storm:STORM.test(why),full:/full closure/i.test(title)&&!/ramp|connector/i.test(title)};
    byId.set(key,c);out.push(c);
  }
  if(!out.length)throw new Error('Caltrans sent no closures at all; not checked');
  return out;
}

/** Chain controls in effect. None at all is normal in summer. @param {string} kml @returns {{what:string,point:number[],block:string}[]} */
export function parseChains(kml){
  if(!/<name>Caltrans Chain Controls<\/name>/.test(String(kml)))throw new Error('Caltrans chain controls are not the expected KML');
  return kml.split('<Placemark>').slice(1).flatMap(b=>{
    const level=/Chain Control level ([\w-]+)/.exec(b)?.[1],road=/class="iw-title">([^<]*)</.exec(b)?.[1].trim(),p=b.match(/<coordinates>\s*([-\d.]+),([-\d.]+)/)?.slice(1).map(Number);
    return /^R-[123]$/.test(level??'')&&road&&validPoint(p)?[{what:`${level} on ${road}`,point:p,block:b}]:[];
  });
}

const cell=(grid,rain,p)=>{
  const i=Math.round((p[0]-grid.x0)/grid.dx),j=Math.round((p[1]-grid.y0)/grid.dy);
  if(i<0||j<0||i>=grid.width||j>=grid.height)return null;
  const v=rain[j*grid.width+i];return Number.isFinite(v)?Math.round(v*100)/100:null;
};
/** Rain in the last 24 hours at a point, or null when this run has no radar total under three hours old. */
export function rainReader(manifest,total,now){
  const age=now-Date.parse(total?.valid??'');
  return manifest?.grid&&Array.isArray(total?.rain)&&age>=-HOUR&&age<=3*HOUR?p=>cell(manifest.grid,total.rain,p):()=>null;
}

/** Utility outages on the map, from this run's power-latest.json. A utility that could not be read makes the whole check a failed one. */
export function powerOutages(power){
  const feeds=['pge-outages','sce-outages'].map(id=>power?.feeds?.find(f=>f.id===id)),bad=feeds.find(f=>!f?.lastSuccess||f.error);
  if(feeds.includes(undefined)||bad)throw new Error('Utility outages could not be read');
  return {checkedAt:feeds.map(f=>f.lastSuccess).sort()[0],outages:feeds.flatMap(f=>f.rows).filter(r=>['outage','psps'].includes(r.status)).map(r=>({what:`${r.utility} outage`,at:null,
    rings:r.geometries.flatMap(g=>g.rings??[]),parts:r.geometries.flatMap(g=>Number.isFinite(g.x)?[[[g.x,g.y]]]:g.rings??[])})).filter(o=>o.parts.length)};
}

/** Three crashes within this many miles and hours, in bad weather, are worth a look. One is not. */
export const PILEUP={crashes:3,miles:1,hours:1};
/** Rain that makes an ordinary hazard storm news, and how near a weather report counts. */
const WET=.1,WEATHER_MILES=5;
/** Add this run's Waze reports to the earlier ones. Reports of one kind close in place and time are one report: several drivers are still one source.
 * @param {import('../site/lib/unheard-model.js').Report[]} previous */
export function gather(previous,waze,{cities=[],rain=()=>null},now){
  const reports=previous.filter(r=>now-Date.parse(r.lastSeen)<=KEEP).map(r=>({...r,slow:r.slow??null,members:[...r.members]}));
  if(waze.error)return reports;
  const seen=waze.checkedAt,at=a=>Date.parse(a.reportedAt),all=waze.alerts.map(a=>({...a,kind:wazeKind(a)}))
    .filter(a=>a.kind&&!(a.kind==='Road closed'&&now-at(a)>CLOSURE_MAX_AGE)).sort((a,b)=>at(a)-at(b)||a.id.localeCompare(b.id));
  const apart=(a,b)=>milesTo([a.lon,a.lat],[[b.lon,b.lat]]);
  const badWeather=a=>(rain([a.lon,a.lat])??0)>=WET||all.some(b=>['Flooding','Ice, snow or hail','Fog'].includes(b.kind)&&apart(a,b)<=WEATHER_MILES);
  const pileup=a=>all.filter(b=>b.kind==='Crashes'&&apart(a,b)<=PILEUP.miles&&Math.abs(at(a)-at(b))<=PILEUP.hours*HOUR).length>=PILEUP.crashes;
  const slow=r=>{const t=(waze.irregularities??[]).find(t=>t.speedKmh!==null&&t.regularSpeedKmh>t.speedKmh&&milesTo([r.lon,r.lat],t.line)<=NEAR.waze);return t?{mph:Math.round(t.speedKmh*.621371),usual:Math.round(t.regularSpeedKmh*.621371)}:null;};
  for(const a of all){
    const p=[a.lon,a.lat],reach=a.kind==='Crashes'?PILEUP.miles:SPREAD[a.kind]??NEAR.waze;
    const near=r=>r.kind===a.kind&&apart(a,r)<=reach&&at(a)>=Date.parse(r.reportedAt)-MATCH_HOURS&&at(a)<=Date.parse(r.lastSeen)+MATCH_HOURS;
    const hit=reports.find(r=>r.members.includes(a.id))??reports.find(near);
    if(hit){if(!hit.members.includes(a.id))hit.members.push(a.id);hit.lastSeen=seen;hit.rain24=rain([hit.lon,hit.lat]);hit.slow=slow(hit);continue;}
    // A mattress on a dry freeway or a lone crash is not storm news. Both still count under Waze reports or not at all.
    if(a.kind==='Crashes'&&!(pileup(a)&&badWeather(a))||a.kind==='Object on road'&&!badWeather(a))continue;
    const city=cities.find(c=>c.rings.some(rings=>pointInRings(p,rings)))?.name??null;
    reports.push({id:a.id,members:[a.id],kind:a.kind,street:a.street,town:a.city,city,lon:a.lon,lat:a.lat,reportedAt:a.reportedAt,lastSeen:seen,rain24:rain(p),known:null,slow:slow(a)});
  }
  return reports;
}

/** @returns {Promise<object>} Validated snapshot. */
export async function collectUnheard({county,waze,cities=[],rain,power=null,previous=null,fetchImpl=fetch,now=Date.now()}){
  const at=new Date(now).toISOString(),rings=countyGeometry(county.geometry).rings,records={chp:null,nws:null,caltrans:null,power:null,chains:null};
  const get=async(url,label)=>(await bounded(await fetchImpl(url,{cache:'no-store',headers:{'User-Agent':'fresno-storm-watch'},signal:AbortSignal.timeout(TIMEOUT_MS)}),MAX_BYTES,label,`${label} response too large`)).toString('utf8');
  const read={
    chp:async()=>(await readChp(url=>get(url,'CHP log'),now)).map(l=>({type:l.type,category:chpCategory(l.type,l.details),point:l.point,at:chpTime(l.time)})),
    nws:async()=>{
      const list=JSON.parse(await get(LSR_LIST,'NWS storm report list'))['@graph'];
      if(!Array.isArray(list))throw new Error('NWS storm report list has no products');
      const recent=list.filter(p=>/^[0-9a-f-]{36}$/.test(p.id)&&now-Date.parse(p.issuanceTime)<=LSR_WINDOW).slice(0,LSR_LIMIT);
      return (await Promise.all(recent.map(async p=>parseLsr(JSON.parse(await get('https://api.weather.gov/products/'+p.id,'NWS storm report')).productText)))).flat();
    },
    caltrans:async()=>parseClosures(await get(CLOSURES,'Caltrans closures')),
    chains:async()=>parseChains(await get(CHAINS,'Caltrans chain controls')),
    power:async()=>{const {checkedAt,outages}=powerOutages(power);checks.power={checkedAt,error:null};return outages;},
  };
  const checks={waze:{checkedAt:waze.checkedAt,error:waze.error}};
  await Promise.all(Object.keys(CHECKS).map(async key=>{
    try{records[key]=await read[key]();checks[key]??={checkedAt:at,error:null};}
    catch(error){checks[key]={checkedAt:previous?.checks?.[key]?.checkedAt??null,error:String(error?.message||'Not checked').slice(0,180)};}
  }));
  const reports=gather(previous?.reports??[],waze,{cities,rain},now).filter(r=>pointInRings([r.lon,r.lat],rings))
    .map(r=>({...r,known:r.known??matchReport(r,records,now),beside:r.lastSeen===waze.checkedAt?nearbyRecords(r,records):r.beside??[]}));
  const {waze:first,chp,nws,caltrans,power:outages,chains}=checks;
  return validateUnheard({schemaVersion:1,source:UNHEARD_SOURCE,note:UNHEARD_NOTE,generatedAt:at,checks:{waze:first,chp,nws,caltrans,power:outages,chains},reports},now);
}

const optional=async name=>{try{return await siteJson(name);}catch(error){if(error.code!=='ENOENT')throw error;return null;}};
/** @param {any} context command-context.json */
export const cityOutlines=context=>(context?.cities?.features??[]).map(f=>({name:f.properties.name,rings:f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates}));

/** Without this run's Waze file (no key, or WAZE_PUBLISH off) nothing is written, so withdrawn Waze reports do not live on here. */
export async function run({output=OUTPUT,fetchImpl=fetch,now=Date.now(),log=console.log}={}){
  try{
    const found=await optional('waze-latest.json');
    if(!found){log(JSON.stringify({event:'unheard-collection',skipped:'no Waze reports published'}));return null;}
    const waze=validateWazeSnapshot(found,now),[manifest,total,context,power]=await Promise.all(['mrms/latest.json','mrms/total-24h.json','command-context.json','power-latest.json'].map(optional));
    const previous=await loadPrevious(output,d=>validateUnheard(d,now),'Previous reports snapshot unavailable:',{url:PUBLISHED,future:'Published collection time is in the future.',warning:'Published prior reports snapshot unavailable; using local fallback:'});
    const snapshot=await collectUnheard({county:await fresnoCounty(),waze,cities:cityOutlines(context),rain:rainReader(manifest,total,now),power,previous,fetchImpl,now});
    await writeAtomic(output,JSON.stringify(snapshot,null,2)+'\n');
    const by=key=>snapshot.reports.filter(r=>r.known?.by===key).length;
    log(JSON.stringify({event:'unheard-collection',checks:snapshot.checks,reports:snapshot.reports.length,unmatched:snapshot.reports.filter(r=>!r.known).length,matched:{chp:by('chp'),nws:by('nws'),caltrans:by('caltrans'),power:by('power')},kinds:Object.fromEntries(KINDS.map(k=>[k,snapshot.reports.filter(r=>r.kind===k).length]))}));
    return snapshot;
  }catch(error){log(JSON.stringify({event:'unheard-collection',published:false,error:String(error?.message).slice(0,180)}));return null;}
}
if(import.meta.main)await run();
