/** The week ahead in the layout NWS Hanford uses for its storm briefings: named places down the side, six-hour blocks
 *  across. Every number is the NWS Hanford forecast grid at that place. Rules: a missing value stays missing and is never
 *  counted as zero; a total with a hole in it is not shown; blocks are the forecast's own (00, 06, 12 and 18 UTC), so an
 *  amount is never split between blocks. No action threshold is implied. */
import {briefingLayerTime} from './briefing-layer-model.js';
const HOUR=3600000,BLOCK=6*HOUR,ISSUE_MAX=24*HOUR,ZONE='America/Los_Angeles';
export const BLOCKS=28;
/** Grid cells were read from api.weather.gov/points on 2026-12-24; each load checks that the cell still holds the place. */
export const WEEK_PLACES=Object.freeze([
 {name:'Firebaugh',grid:'HNX/29,109',at:[-120.456,36.8588]},
 {name:'Mendota',grid:'HNX/31,104',at:[-120.3816,36.7536]},
 {name:'Kerman',grid:'HNX/42,101',at:[-120.0599,36.7236]},
 {name:'Fresno',grid:'HNX/52,100',at:[-119.7871,36.7378]},
 {name:'Clovis',grid:'HNX/56,103',at:[-119.7029,36.8252]},
 {name:'Reedley',grid:'HNX/63,91',at:[-119.4504,36.5963]},
 {name:'Huron',grid:'HNX/36,78',at:[-120.1029,36.2027]},
 {name:'Coalinga',grid:'HNX/27,77',at:[-120.3602,36.1397]},
 {name:'Auberry',grid:'HNX/65,113',at:[-119.4854,37.0808]},
 {name:'Shaver Lake',grid:'HNX/71,113',at:[-119.318,37.105],sierra:true},
 {name:'Huntington Lake',grid:'HNX/76,118',at:[-119.22,37.233],sierra:true},
 {name:'Hume Lake',grid:'HNX/83,96',at:[-118.912,36.786],sierra:true}
]);
const stamp=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'short',month:'numeric',day:'numeric',hour:'numeric'});
/** "Wed 12/30, 10 AM". Seven days reach the same weekday twice, so the date is always there. */
export const weekTime=time=>stamp.format(time).replace(', ',' ');
const inches=mm=>mm/25.4,whole=v=>String(Math.round(v));
/** `steps` are display classes that shade a cell, not action thresholds. `block` says how a six-hour block is read. */
export const WEEK_VIEWS=Object.freeze([
 {id:'rain',label:'Rain',field:'quantitativePrecipitation',uom:'wmoUnit:mm',block:'sum',convert:inches,unit:'in',end:'Total',steps:[.01,.1,.25,.5,1],
  text:v=>v===0?'0':v<.005?'<.01':v.toFixed(2).replace(/^0/,''),note:'Inches of water in each six-hour block, including melted snow.'},
 {id:'snow',label:'Snow',field:'snowfallAmount',uom:'wmoUnit:mm',block:'sum',convert:inches,unit:'in',end:'Total',steps:[.1,1,2,4,8],sierra:true,
  text:v=>v===0?'0':v<.05?'<.1':v.toFixed(1).replace(/^0/,''),note:'Inches of new snow in each six-hour block.'},
 {id:'gust',label:'Gusts',field:'windGust',uom:'wmoUnit:km_h-1',block:'max',convert:v=>v/1.609344,unit:'mph',end:'Peak',steps:[15,25,35,45,58],
  text:whole,note:'Strongest gust in each six-hour block, in mph. NWS briefing tables show the block average, so theirs can read lower.'},
 {id:'thunder',label:'Thunder',field:'probabilityOfThunder',uom:null,block:'max',convert:v=>v,unit:'%',end:'Peak',steps:[5,10,20,40,60],
  text:v=>`${Math.round(v)}%`,note:'Highest chance of thunder in each six-hour block.'},
 {id:'level',label:'Snow level',field:'snowLevel',uom:'wmoUnit:m',block:'min',convert:v=>v/.3048,unit:'ft',end:'Lowest when wet',steps:[],sierra:true,wetOnly:true,
  text:v=>(Math.round(v/100)*100).toLocaleString('en-US'),note:'Lowest snow level in each six-hour block, in feet. This is the expected level, not a best or worst case. The last column counts only blocks with rain or snow in the forecast.'}
]);

/** @param {any} series NWS grid field @param {string|null} uom @returns {{start:number,end:number,value:number|null}[]} */
export function gridRows(series,uom){
 if(!Array.isArray(series?.values)||uom&&series.uom!==uom)return [];
 return series.values.flatMap(({validTime,value})=>{
  const [iso,length]=String(validTime).split('/'),start=Date.parse(iso),m=/^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?$/.exec(length||'');
  const hours=m?Number(m[1]||0)*24+Number(m[2]||0):0;
  return Number.isFinite(start)&&hours?[{start,end:start+hours*HOUR,value:Number.isFinite(value)&&value>=0?value:null}]:[];
 }).sort((a,b)=>a.start-b.start);
}
/** One block's value in publisher units, or null when any part of it is not published. */
export function blockValue(rows,start,how,now){
 const end=start+BLOCK;
 // An amount belongs to its own period: use only an exact match, or a longer period that is entirely zero.
 if(how==='sum')return rows.find(r=>r.start<=start&&r.end>=end&&(r.value===0||r.start===start&&r.end===end))?.value??null;
 let reached=Math.max(start,Math.min(now,end-HOUR));const values=[];
 for(const r of rows){
  if(r.end<=start||r.start>=end)continue;
  if(r.value===null&&r.end>reached)return null;
  if(r.value!==null)values.push(r.value);
  if(r.start<=reached)reached=Math.max(reached,r.end);
 }
 return reached>=end&&values.length?(how==='max'?Math.max:Math.min)(...values):null;
}
export const weekBlocks=now=>Array.from({length:BLOCKS},(_,i)=>Math.floor(now/BLOCK)*BLOCK+i*BLOCK);

/** @param {any[]} places loadWeek() places @returns one table: rows of block values in display units, and the peak in words */
export function weekTable(places,view,now=Date.now()){
 const blocks=weekBlocks(now);
 let rows=places.filter(p=>!view.sierra||p.sierra).map(p=>{
  const values=p.error?blocks.map(()=>null):blocks.map(b=>{const v=blockValue(p.rows[view.id],b,view.block,now);return v===null?null:view.convert(v);});
  const last=values.findLastIndex(v=>v!==null),known=values.slice(0,last+1);
  // A dry spell can have a very low snow level that never matters, so only blocks with precipitation count.
  const rain=view.wetOnly&&!p.error?blocks.map(b=>blockValue(p.rows.rain,b,'sum',now)):null;
  const counts=rain?known.filter((v,i)=>rain[i]>0):known,unknown=known.includes(null)||rain?.slice(0,last+1).includes(null);
  // A hole inside the forecast hides the total; the unpublished tail only shortens it.
  const summary=last<0||unknown||!counts.length?null:view.block==='sum'?counts.reduce((a,b)=>a+b,0):view.block==='max'?Math.max(...counts):Math.min(...counts);
  return {name:p.name,error:p.error||null,values,summary,last,wet:rain&&rain.map(v=>v>0),dry:!!rain&&last>=0&&!unknown&&!counts.length};
 });
 // Trailing blocks nobody has published yet are not columns.
 const width=Math.max(0,...rows.map(r=>r.last+1));
 rows=rows.map(r=>({...r,values:r.values.slice(0,width)}));
 const ends=rows.filter(r=>r.last>=0).map(r=>blocks[r.last]+BLOCK),through=ends.length?Math.min(...ends):null;
 return {blocks:blocks.slice(0,width),rows,through,peak:peakText(rows,blocks,view)};
}
function peakText(rows,blocks,view){
 const known=rows.filter(r=>r.summary!==null);
 if(!known.length&&rows.some(r=>r.dry))return 'No rain or snow in this forecast, so the snow level does not come into play.';
 if(!known.length)return 'This forecast is not available right now.';
 const low=view.block==='min',best=known.reduce((a,b)=>(low?b.summary<a.summary:b.summary>a.summary)?b:a);
 const shown=view.text(best.summary)+(view.unit==='%'?'':` ${view.unit}`);
 if(!low&&best.summary<view.steps[0])return view.block==='sum'?`No ${view.label.toLowerCase()} in this forecast.`:`Nothing above ${shown} in this forecast.`;
 const i=best.values.reduce((m,v,j)=>v!==null&&(!best.wet||best.wet[j])&&(m<0||(low?v<best.values[m]:v>best.values[m]))?j:m,-1);
 const when=`the six hours from ${weekTime(blocks[i])}`;
 return view.block==='sum'?`Most at ${best.name}: ${shown}, heaviest in ${when}.`:`${low?'Lowest with rain or snow falling, at':'Highest at'} ${best.name}: ${shown}, in ${when}.`;
}
export const shade=(value,view)=>value===null?0:view.steps.filter(s=>value>=s).length;

const dayKey=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE}),dayName=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'short',month:'numeric',day:'numeric'});
const hourName=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'numeric'});
/** Column heads: each Pacific day and how many blocks start in it. */
export function weekDays(blocks){
 const days=[];
 for(const b of blocks){const key=dayKey.format(b);if(days.at(-1)?.key===key)days.at(-1).span++;else days.push({key,label:dayName.format(b),span:1});}
 return days;
}
export const blockHour=b=>hourName.format(b);

const holds=(ring,[x,y])=>{const xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]),pad=.01;
 return x>=Math.min(...xs)-pad&&x<=Math.max(...xs)+pad&&y>=Math.min(...ys)-pad&&y<=Math.max(...ys)+pad;};
/** @param {any} body one api.weather.gov/gridpoints response */
export function readGrid(place,body,now=Date.now()){
 const p=body?.properties,issued=Date.parse(p?.updateTime),ring=body?.geometry?.coordinates?.[0];
 if(!Array.isArray(ring)||!holds(ring,place.at))throw Error('Forecast grid moved');
 if(!Number.isFinite(issued)||issued>now+HOUR||now-issued>ISSUE_MAX)throw Error('Recent forecast unavailable');
 return {...place,error:null,issued,high:gridRows(p.maxTemperature,'wmoUnit:degC'),rows:Object.fromEntries(WEEK_VIEWS.map(v=>[v.id,gridRows(p[v.field],v.uom)]))};
}
export async function json(url,signal,init={}){
 const r=await fetch(url,{credentials:'omit',cache:'no-store',...init,signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
 if(!r.ok)throw Error('Source unavailable');
 const body=await r.json();if(body?.error)throw Error('Source rejected the request');
 return body;
}
export async function loadWeek(signal){
 const found=await Promise.allSettled(WEEK_PLACES.map(async p=>readGrid(p,await json(`https://api.weather.gov/gridpoints/${p.grid}`,signal))));
 return found.map((f,i)=>f.status==='fulfilled'?f.value:{...WEEK_PLACES[i],error:'Not available',issued:null,rows:{}});
}

export const SERVICES='https://mapservices.weather.noaa.gov/vector/rest/services/';
const ORDER={wssi:['WINTER WEATHER AREA','MINOR','MODERATE','MAJOR','EXTREME'],snow:['Slight','Moderate','High']};
const sentence=s=>s.charAt(0).toUpperCase()+s.slice(1).toLowerCase();
const attributes=body=>{if(!Array.isArray(body?.features)||body.exceededTransferLimit)throw Error('Incomplete response');return body.features.map(f=>f.attributes);};

/** The highest category touching the county on one day's map. No area is reported as exactly that, never as "no risk". */
export function severity(body,kind,now=Date.now()){
 const field=kind==='wssi'?'impact':'outlook',order=ORDER[kind];
 const rows=attributes(body).map(a=>({rank:order.findIndex(o=>String(a[field]).toUpperCase().startsWith(o.toUpperCase())),label:String(a[field]),
  start:briefingLayerTime(a.start_time)??slashTime(a.start_time),end:briefingLayerTime(a.end_time)??slashTime(a.end_time)}));
 if(rows.some(r=>r.rank<0||r.start===null||r.end===null))throw Error('Source categories or times changed');
 const live=rows.filter(r=>r.end>now);
 if(rows.length&&!live.length)throw Error('Published period has ended');
 if(!live.length)return null;
 const top=live.reduce((a,b)=>b.rank>a.rank?b:a);
 return {label:kind==='wssi'?sentence(top.label)+(top.rank?' impacts':''):top.label.replace(/^(\w+) \((.+)\)$/,(_,w,p)=>`${w} chance (${p})`),start:top.start,end:top.end};
}
/** WSSI writes "18Z 2026/12/23". */
function slashTime(value){
 const m=/^(\d{2})Z (\d{4})\/(\d{2})\/(\d{2})$/.exec(value);
 return m?briefingLayerTime(`${m[2]}-${m[3]}-${m[4]} ${m[1]}:00:00`):null;
}
const utcDay=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
/** CPC dates are calendar days stored at midnight UTC, so they are read in UTC. */
export const dates=(start,end)=>start===end?utcDay.format(start):`${utcDay.format(start)} to ${utcDay.format(end)}`;
/** CPC 6-10 or 8-14 day outlook at Fresno. */
export function outlook(body,words,now=Date.now()){
 const a=attributes(body)[0];
 if(!a)throw Error('Outlook not published here');
 if(!(now-a.fcst_date<=4*24*HOUR&&a.end_date>now)||!Number.isFinite(a.prob))throw Error('Outlook is out of date');
 const word=/^above$/i.test(a.cat)?words[0]:/^below$/i.test(a.cat)?words[1]:/^(normal|near)/i.test(a.cat)?'near normal':null;
 if(!word)throw Error('Outlook category changed');
 return {text:word==='near normal'?`${sentence(words[2])}: near normal favored`:`${sentence(word)} than normal favored (${Math.round(a.prob)}% chance or more)`,dates:dates(a.start_date,a.end_date)};
}
/** WPC hazard areas for days 3 to 7 that touch the county, one line for each hazard, with the days joined. Days 8 to 14 are in week-two.js. */
export function hazards(bodies,now=Date.now()){
 const found=new Map();
 for(const a of bodies.flatMap(attributes)){
  if(typeof a.label!=='string'||!Number.isFinite(a.start_date)||!Number.isFinite(a.end_date))throw Error('Hazard outlook changed');
  if(a.end_date+24*HOUR<=now)continue;
  const h=found.get(a.label);
  found.set(a.label,h?{...h,start:Math.min(h.start,a.start_date),end:Math.max(h.end,a.end_date)}:{label:a.label,start:a.start_date,end:a.end_date});
 }
 return [...found.values()].sort((a,b)=>a.start-b.start||a.label.localeCompare(b.label)).map(h=>({label:sentence(h.label),dates:dates(h.start,h.end)}));
}

/** County outline as an ArcGIS query polygon. @param {any} g GeoJSON geometry */
export const countyRings=g=>({rings:g.type==='Polygon'?g.coordinates:g.coordinates.flat(),spatialReference:{wkid:4326}});
/** @param {Promise<any>} county outline geometry. Each group fails on its own, so one outage never hides the others. */
export async function loadOutlooks(signal,county){
 const query=(path,geometry,type,fields)=>json(`${SERVICES}${path}/query`,signal,{method:'POST',body:new URLSearchParams({where:'1=1',geometry:JSON.stringify(geometry),
  geometryType:type,inSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:fields,returnDistinctValues:'true',returnGeometry:'false',f:'json'})});
 const fresno={x:-119.7871,y:36.7378},shape=county.then(countyRings);
 const inCounty=async(path,fields)=>query(path,await shape,'esriGeometryPolygon',fields);
 const days=(path,layers,kind)=>Promise.all(layers.map(async l=>severity(await inCounty(`${path}/MapServer/${l}`,`${kind==='wssi'?'impact':'outlook'},start_time,end_time`),kind)));
 const at=async(path,layer,words)=>outlook(await query(`outlooks/${path}/MapServer/${layer}`,fresno,'esriGeometryPoint','fcst_date,start_date,end_date,prob,cat'),words);
 const pair=path=>Promise.all([at(path,1,['wetter','drier','rain and snow']),at(path,0,['warmer','colder','temperatures'])]);
 const jobs={
  winter:days('outlooks/wpc_wssi',[1,2,3],'wssi'),snow:days('precip/wpc_prob_winter_precip',[1,6,11],'snow'),
  days6:pair('cpc_6_10_day_outlk'),days8:pair('cpc_8_14_day_outlk'),
  hazards:Promise.all([1,4].map(l=>inCounty(`hazards/cpc_weather_hazards/MapServer/${l}`,'label,start_date,end_date'))).then(b=>hazards(b))
 };
 const names=Object.keys(jobs),done=await Promise.allSettled(Object.values(jobs));
 return Object.fromEntries(names.map((n,i)=>[n,done[i].status==='fulfilled'?done[i].value:null]));
}
