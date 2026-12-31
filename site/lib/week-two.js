/** Days 8 to 14: the Climate Prediction Center's own hazard files, read straight from its site. NOAA's map service carries the same
 *  outlook, but its copy has been days old in a storm, and it leaves the risk level out. Rules: a file that is missing, old or changed
 *  is named as not checked, never shown as no risk; the highest risk that touches the county is given, with the places it covers. */
import {powerScope,pointInRings} from './power-geometry.js';
import {WEEK_PLACES,dates} from './week-ahead.js';
const DAY=24*3600000,BASE='https://www.cpc.ncep.noaa.gov/products/predictions/threats/';
export const WEEK_TWO_PAGE=BASE+'threats.php';
/** New files come Monday to Friday, so one from before a long weekend is still the newest. */
export const WEEK_TWO_MAX_AGE=5*DAY;
/** CPC's own levels: slight is over 20%, moderate over 40%, high over 60%. */
const RISKS=['slight','moderate','high'],CHANCE={slight:'over 20%',moderate:'over 40%',high:'over 60%'};
/** The first file marks flooding without a level. Its other shapes repeat the second file's. */
export const WEEK_TWO_FILES=Object.freeze([
 {file:'prcp_D8_14.kml',name:'flooding',only:/^flooding/i},
 {file:'prcp_prob_D8_14.kml',name:'heavy precipitation'},
 {file:'snow_prob_D8_14.kml',name:'heavy snow'},
 {file:'wind_prob_D8_14.kml',name:'high winds'}
]);
const day=value=>{const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value??'');return m?Date.UTC(+m[3],m[1]-1,+m[2]):null;};
const blank=value=>value===undefined||/^\s*(?:&lt;null&gt;)?\s*$/i.test(value);

/** @param {string} text one KML file @returns {{label:string,spans:{start:number,end:number}[],polygons:number[][][][]}[]} Throws on anything it cannot read whole. */
export function readHazardKml(text){
 if(!/<kml[\s>]/i.test(text)||!/<\/kml>\s*$/i.test(text))throw Error('Hazard file is incomplete');
 return (text.match(/<Placemark[\s>][\s\S]*?<\/Placemark>/g)||[]).map(mark=>{
  const cells=Object.fromEntries([...mark.matchAll(/<td>(\w+)<\/td>\s*<td>([^<]*)<\/td>/g)].map(m=>[m[1],m[2]]));
  const spans=[['Start_Date','End_Date'],['Start_Dt2','End_Dt2']].filter(([a,b])=>!blank(cells[a])||!blank(cells[b])).map(([a,b])=>({start:day(cells[a]),end:day(cells[b])}));
  const polygons=(mark.match(/<Polygon[\s>][\s\S]*?<\/Polygon>/g)||[]).map(p=>[...p.matchAll(/<coordinates>([\s\S]*?)<\/coordinates>/g)].map(c=>c[1].trim().split(/\s+/).map(v=>v.split(',').slice(0,2).map(Number))));
  if(!cells.Label||!spans.length||spans.some(s=>s.start===null||s.end===null||s.end<s.start)||!polygons.length||polygons.some(p=>!p.length))throw Error('Hazard file changed');
  return {label:cells.Label.trim(),spans,polygons};
 });
}
const list=names=>names.length<2?names.join(''):`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`;
const sentence=s=>s.charAt(0).toUpperCase()+s.slice(1);
/** One line for a file: its highest risk that touches the county and has not ended, or null.
 * @param {ReturnType<typeof readHazardKml>} areas @param {typeof WEEK_TWO_FILES[number]} source @param {any} scope powerScope() of the county */
export function hazardLine(areas,source,scope,now=Date.now()){
 const rows=areas.filter(a=>!source.only||source.only.test(a.label)).map(a=>{
  const risk=/^(\w+) risk of /i.exec(a.label)?.[1].toLowerCase()??null;
  if(!source.only&&!RISKS.includes(risk))throw Error('Hazard levels changed');
  return {risk,rank:RISKS.indexOf(risk),spans:a.spans.filter(s=>s.end+DAY>now),near:a.polygons.filter(rings=>scope.intersects({rings}))};
 }).filter(r=>r.spans.length&&r.near.length);
 if(!rows.length)return null;
 const rank=Math.max(...rows.map(r=>r.rank)),top=rows.filter(r=>r.rank===rank);
 // Two shapes of one level can hold for different days, so each run of days is listed once.
 const when=[...new Set(top.flatMap(r=>r.spans).sort((a,b)=>a.start-b.start||a.end-b.end).map(s=>dates(s.start,s.end)))];
 const places=WEEK_PLACES.filter(p=>top.some(r=>r.near.some(rings=>pointInRings(p.at,rings)))).map(p=>p.name),risk=top[0].risk;
 const where=!places.length?'part of the county':places.length===WEEK_PLACES.length?'across the county':list(places);
 return {name:source.name,risk,text:`${risk?`${sentence(risk)} risk of ${source.name} (${CHANCE[risk]})`:`${sentence(source.name)} possible`}, ${list(when)}: ${where}`};
}
/** @param {AbortSignal} signal @param {Promise<any>} county outline geometry
 * @returns {Promise<{rows:{name:string,risk:string|null,text:string}[],missing:string[],posted:number|null}>} */
export async function loadWeekTwo(signal,county,{fetchImpl=fetch,now=Date.now()}={}){
 const outline=await county,scope=powerScope({rings:outline.type==='Polygon'?outline.coordinates:outline.coordinates.flat()});
 const found=await Promise.allSettled(WEEK_TWO_FILES.map(async source=>{
  const r=await fetchImpl(BASE+source.file,{credentials:'omit',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
  const posted=Date.parse(r.headers.get('last-modified')??'');
  if(!r.ok||!Number.isFinite(posted)||posted>now+3600000||now-posted>WEEK_TWO_MAX_AGE)throw Error('No recent hazard file');
  return {posted,row:hazardLine(readHazardKml(await r.text()),source,scope,now)};
 }));
 const read=found.flatMap(f=>f.status==='fulfilled'?[f.value]:[]);
 return {rows:read.flatMap(r=>r.row??[]),missing:WEEK_TWO_FILES.filter((_,i)=>found[i].status!=='fulfilled').map(f=>f.name),posted:read.length?Math.min(...read.map(r=>r.posted)):null};
}
/** The outlook as list items, for the Week ahead table and the key messages. @param {Awaited<ReturnType<typeof loadWeekTwo>>|null} outlook */
export function weekTwoLines(outlook){
 if(!outlook||!outlook.posted)return ['Not available right now.'];
 return [...(outlook.rows.length?outlook.rows.map(r=>`${r.text}.`):outlook.missing.length?[]:['No hazard area touches the county.']),
  ...(outlook.missing.length?[`Could not be checked: ${list(outlook.missing)}.`]:[])];
}
