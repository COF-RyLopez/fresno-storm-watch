/** What is heading for each city in Fresno County, and what the city itself has posted. Rules: every number is a forecast or
 *  reading Command already shows; a city stands out only for something the rest of the county does not share; an empty alert
 *  page is never "all clear"; what a city tells the EOC never comes from here, because this site is public. */
import {FRESNO_ZONES,alertWhen} from './alert-list.js';
import {SANDBAG_STATES} from './county-sandbag-model.js';
import {countyGeometry} from './model.js';
import {pointInRings,powerScope} from './power-geometry.js';
import {shortTime} from './weather-answers.js';
import {WEEK_VIEWS,blockValue,json,readGrid,weekBlocks} from './week-ahead.js';
/** Checks a quiet city depends on. */
export const GAPS=Object.freeze({alerts:'NWS alerts',creeks:'Creek levels'});
const HOUR=3600000,DAY=24*HOUR,BLOCK=6*HOUR;
export const POSTS_FILE='city-posts-latest.json';
/** Collected about every 30 minutes; two missed rounds and it is old. */
export const POSTS_MAX_AGE=2*HOUR;
/** Older posts are not about this storm. */
export const POST_WINDOW=10*DAY;

/** Points and Census ids match command-context.json. `grid` and `zone` were read from api.weather.gov/points on 2026-12-29; each load
 *  checks the cell still holds the city. `creeks` are the forecast points on water that reaches or passes the city;
 *  those also in `upstream` are well above it, and the panel says so.
 *  `also` are other forecast zones that hold a piece of the city, with that piece as a share of its land; a test checks them against the maps.
 *  `facebook` was found by search or on the city's site; `embed` is true where Facebook's own page box showed posts to a
 *  signed-out visitor on 2026-12-29. `feed` says how the collector reads the city's site; null where it cannot. */
const city=(name,geoid,at,grid,zone,site,extra={})=>Object.freeze({id:'city:'+geoid,name,at,grid,zone,site,also:{},creeks:[],upstream:[],facebook:null,embed:false,alertPage:null,sandbags:null,...extra});
const civic=site=>({alertPage:site+'AlertCenter.aspx'});
export const CITIES=Object.freeze([
 city('Clovis','0614218',[-119.7029,36.8252],'HNX/56,103','CAZ307','https://www.clovisca.gov/',{also:{CAZ319:.003},facebook:'clovis.ca',embed:true}),
 city('Coalinga','0614274',[-120.3602,36.1397],'HNX/27,77','CAZ304','https://www.coalinga.com/',{...civic('https://www.coalinga.com/'),creeks:['LGCC1','WARC1'],facebook:'cityofcoalingafiredepartment',facebookName:'Coalinga Fire Department'}),
 city('Firebaugh','0624134',[-120.456,36.8588],'HNX/29,109','CAZ302','https://firebaugh.org/',{creeks:['SJMC1'],facebook:'people/City-of-Firebaugh/100066769651219'}),
 city('Fowler','0625436',[-119.6785,36.6305],'HNX/55,94','CAZ306','https://www.fowlercity.org/',{facebook:'people/The-City-of-Fowler/61584708455737'}),
 city('Fresno','0627000',[-119.7871,36.7378],'HNX/52,100','CAZ307','https://www.fresno.gov/',{also:{CAZ306:.037,CAZ302:.001},creeks:['SJXC1'],facebook:'FresnoCA'}),
 city('Huron','0636084',[-120.1029,36.2027],'HNX/36,78','CAZ305','https://huronca.gov/',{creeks:['LGCC1','LGAC1'],upstream:['LGCC1'],facebook:'CityofHuron',embed:true}),
 city('Kerman','0638226',[-120.0599,36.7236],'HNX/42,101','CAZ306','https://www.cityofkerman.gov/',{...civic('https://www.cityofkerman.gov/'),sandbags:'https://www.cityofkerman.gov/317/Sandbags-Available',facebook:'CityofKermanCA'}),
 city('Kingsburg','0638562',[-119.554,36.5138],'HNX/58,88','CAZ306','https://www.cityofkingsburg-ca.gov/',{also:{CAZ311:.009},...civic('https://www.cityofkingsburg-ca.gov/'),facebook:'cityofkingsburg',embed:true}),
 city('Mendota','0646828',[-120.3816,36.7536],'HNX/31,104','CAZ302','https://www.cityofmendota.com/',{creeks:['SJMC1','PNEC1'],facebook:'people/City-of-Mendota/100068240576786'}),
 city('Orange Cove','0654008',[-119.3137,36.6244],'HNX/68,91','CAZ312','https://cityoforangecove.com/',{facebook:'people/City-of-Orange-Cove-Ca/100064364244962'}),
 city('Parlier','0655856',[-119.5271,36.6116],'HNX/60,92','CAZ306','https://parlier.ca.us/',{...civic('https://parlier.ca.us/'),facebook:'cityofparlier',embed:true}),
 city('Reedley','0660242',[-119.4504,36.5963],'HNX/63,91','CAZ312','https://reedley.ca.gov/',{also:{CAZ306:.006},facebook:'CityofReedley',embed:true}),
 city('Sanger','0667056',[-119.556,36.708],'HNX/60,97','CAZ306','https://www.ci.sanger.ca.us/',{also:{CAZ312:.047},...civic('https://www.ci.sanger.ca.us/'),facebook:'cityofsanger',embed:true}),
 city('San Joaquin','0667126',[-120.189,36.6066],'HNX/37,96','CAZ306','https://cityofsanjoaquin.org/',{facebook:'san.joaquin.777'}),
 city('Selma','0670882',[-119.6121,36.5708],'HNX/57,91','CAZ306','https://www.cityofselma.com/',{facebook:'cityofselma',embed:true}),
]);
export const facebookPage=c=>c.facebook&&`https://www.facebook.com/${c.facebook}`;
/** Facebook's own Page box. It loads from Facebook only after the reader opens it; Command never reads the posts inside. */
export const facebookEmbed=c=>c.embed?`https://www.facebook.com/plugins/page.php?${new URLSearchParams({href:facebookPage(c),tabs:'timeline',width:'320',height:'600',small_header:'true',adapt_container_width:'true'})}`:null;

const pointOf=c=>({type:'Feature',id:c.id,geometry:{type:'Point',coordinates:c.at},properties:{id:c.id,name:c.name,kind:'city'}});
/** A piece this small is named as the edge of the city, and does not make the city stand out. */
const EDGE=.01;
const scopes=new WeakMap(),shapes=new WeakMap();
const keep=(held,key,make)=>{if(!held.has(key))held.set(key,make());return held.get(key);};
/** One intersection scope for each polygon of the alert. `broken` when any part cannot be used, so a miss is not proof. */
const alertScope=features=>keep(scopes,features,()=>{
 const parts=[];let broken=false;
 for(const {geometry:g} of features){
  const polygons=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
  if(!polygons.length)broken=true;
  for(const coordinates of polygons)try{const shape=countyGeometry({type:'Polygon',coordinates});parts.push({scope:powerScope(shape),rings:shape.rings});}catch{broken=true;}
 }
 return {parts,broken};
});
const cityShape=outline=>keep(shapes,outline,()=>{const shape=countyGeometry(outline.geometry);return {shape,rings:shape.rings};});
/** How much of the city the alert's own shape covers: 'all', 'part' or null. Any overlap counts, wherever the city's forecast point is. */
function overlap(features,outline){
 const {parts,broken}=alertScope(features),{shape,rings}=cityShape(outline),hit=parts.filter(p=>p.scope.intersects(shape));
 if(!hit.length)return {part:null,broken};
 const whole=hit.some(p=>rings.every(r=>r.every(v=>pointInRings(v,p.rings)))&&!p.rings.some(r=>r.some(v=>pointInRings(v,rings))));
 return {part:whole?'all':'part',broken};
}
/** Alerts that reach a city. An alert with its own shape is tested against the city's outline, never against one point. An alert sent for
 *  forecast zones goes by every zone that holds a piece of the city, and that is approximate. One that cannot be placed is returned as
 *  unplaced, never dropped. `coverage` says how each was matched, by alert id.
 *  @param {any} outline the city's outline from command-context.json, or null before it loads
 *  @returns {{covers:any[],unplaced:any[],coverage:Record<string,{by:'outline'|'zone'|'point',part:'all'|'part'|'edge'}>}} */
export function cityAlerts(c,alerts,now=Date.now(),outline=null){
 const covers=[],unplaced=[],coverage={},add=(a,by,part)=>{covers.push(a);coverage[a.id]={by,part};};
 for(const a of alerts){
  if(a.kind!=='alert'||a.alertTiming?.end<=now)continue;
  const zones=(a.alertZones||[]).filter(z=>/^[A-Z]{2}Z/.test(z));
  if(a.features?.length&&(a.ownOutline||!zones.length)){
   if(outline){const {part,broken}=overlap(a.features,outline);if(part)add(a,'outline',part);else if(broken)unplaced.push(a);}
   else if(alertScope(a.features).parts.some(p=>pointInRings(c.at,p.rings)))add(a,'point','part');
   else unplaced.push(a);
  }else if(zones.includes(c.zone))add(a,'zone','all');
  else{
   const share=Math.max(0,...zones.map(z=>c.also[z]??0));
   if(share)add(a,'zone',share<EDGE?'edge':'part');
   else if(!zones.some(z=>FRESNO_ZONES.has(z)))unplaced.push(a);
  }
 }
 return {covers,unplaced,coverage};
}
/** How sure the match is, in words, for every place that names the alert. */
export function coverageNote(outlook,alert){
 const {name}=outlook.city,{by,part}=outlook.coverage[alert.id]??{};
 if(by==='outline')return part==='all'?`Its mapped area covers ${name}`:`Its mapped area covers part of ${name}`;
 if(by==='point')return `Approximate: the outline of ${name} has not loaded`;
 return `Approximate, by forecast zone${part==='part'?`: a small part of ${name}`:part==='edge'?`: only the edge of ${name}`:''}`;
}
/** Forecast or observed level on the city's creeks. `over` only where the publisher sets an action or flood level.
 *  @param {any[]} features gauge features from createCommandFeeds */
export function cityCreeks(c,features){
 return c.creeks.flatMap(id=>{
  const p=features.find(f=>f.properties?.gaugeId===id)?.properties,d=p?.gaugeDisplay;
  if(!d)return [];
  const now=d.current?d.value:null,high=d.forecast;
  if(now===null&&!high)return [];
  const levels=d.thresholds||[],top=Math.max(now??-Infinity,high?.value??-Infinity);
  return [{id,record:p.id,name:d.name+(c.upstream.includes(id)?`, upstream of ${c.name}`:''),units:d.units,now,high,over:levels.filter(t=>top>=t.value).at(-1)||null,reached:levels.some(t=>now!==null&&now>=t.value)}];
 });
}
/** What each city faces beyond the alerts every city shares. `gaps` names checks that are missing or failed, so quiet is never read as clear.
 *  @param {{alerts:any[],features:any[],gaps?:string[],outlines?:any}} input `outlines` is `cities` in command-context.json */
export function cityOutlook({alerts,features,gaps=[],outlines=null},now=Date.now()){
 const shape=new Map((outlines?.features||[]).map(f=>[f.properties.id,f]));
 const found=CITIES.map(c=>({city:c,...cityAlerts(c,alerts,now,shape.get(c.id)??null),creeks:cityCreeks(c,features)}));
 // Two alerts of one name (one for each side of the valley) are still the same news for everyone.
 const names=new Set(found[0].covers.map(a=>a.name).filter(n=>found.every(f=>f.covers.some(a=>a.name===n))));
 return {gaps,cities:found.map(f=>{
  const own=f.covers.filter(a=>!names.has(a.name)),over=f.creeks.filter(k=>k.over);
  const edge=own.filter(a=>f.coverage[a.id].part==='edge');
  return {...f,gaps,own,edge,shared:f.covers.filter(a=>names.has(a.name)),over,reasons:[...over.map(k=>creekReason(k)),...own.filter(a=>!edge.includes(a)).map(a=>a.name)]};
 })};
}
const LEVEL={action:'action stage',minor:'minor flood stage',moderate:'moderate flood stage',major:'major flood stage'};
const amount=(v,units)=>units==='ft'?`${v.toFixed(1)} ft`:units==='kcfs'?`${Math.round(v*1000).toLocaleString('en-US')} cfs`:`${Math.round(v).toLocaleString('en-US')} ${units}`;
const creekReason=k=>k.reached?`${short(k.name)} above ${LEVEL[k.over.level]}`:`${short(k.name)} forecast to ${amount(k.high.value,k.units)}`;
const short=name=>name.replace(/ (?:near|above|below|at) .*$/i,'').replace(/\s*\((?:CA|USGS)\)/,'');

/** Rain and gusts at the city until the storm ends (or 72 hours). Reads the blocks the 7-day table reads, so the numbers agree.
 *  A total with a hole in it is null. */
export function cityWeather(place,until,now=Date.now()){
 if(!place||place.error)return null;
 const end=until&&until>now?until:now+72*HOUR,blocks=weekBlocks(now).filter(b=>b<end),view=id=>WEEK_VIEWS.find(v=>v.id===id);
 const read=(id,how)=>blocks.map(b=>{const v=blockValue(place.rows[id],b,how,now);return v===null?null:view(id).convert(v);});
 const rain=read('rain','sum'),gust=read('gust','max'),top=a=>a.reduce((m,v,i)=>v>a[m]?i:m,0),through=blocks.at(-1)+BLOCK;
 const whole=rain.length&&!rain.includes(null),peak=top(rain),g=top(gust);
 return {through,issued:place.issued,
  /** Inches in each block, for a picture; null where the forecast has no number. */
  blocks:blocks.map((start,i)=>({start,end:start+BLOCK,value:rain[i]})),
  rain:whole?{total:rain.reduce((a,b)=>a+b,0),from:blocks[peak],to:blocks[peak]+BLOCK,peak:rain[peak]}:null,
  gust:gust.length&&!gust.includes(null)?{mph:Math.round(gust[g]),from:Math.max(blocks[g],Math.floor(now/HOUR)*HOUR),to:blocks[g]+BLOCK}:null};
}
export const loadCityWeather=async(c,signal)=>readGrid({name:c.name,at:c.at},await json(`https://api.weather.gov/gridpoints/${c.grid}`,signal));

/** "Fri 4 AM to 10 AM": the day is said once unless it changes. */
const span=(from,to,now)=>{const a=shortTime(from,now),b=shortTime(to,now),day=a.match(/^[A-Z][a-z]{2} /)?.[0];return `${a} to ${day&&b.startsWith(day)?b.slice(day.length):b}`;};
const inches=v=>v<.05?v===0?'None':'Under 0.1 in':`${v.toFixed(1)} in`;
/** The panel's few facts. `hot` marks what this city faces and others may not. */
export function cityRows(outlook,weather,now=Date.now()){
 const rows=[];
 for(const k of outlook.creeks){
  const level=k.over&&`Its ${LEVEL[k.over.level]} is ${amount(k.over.value,k.units)}.`;
  // A low, steady creek with no published level is not news here; the Creeks and Rivers buttons have it.
  if(!k.over)continue;
  rows.push({label:'Creek',value:amount(k.high&&(k.now===null||k.high.value>k.now)?k.high.value:k.now,k.units),hot:true,
   note:`${k.name}, ${k.high&&(k.now===null||k.high.value>k.now)?`forecast high ${shortTime(k.high.time,now)}`:'reading now'}. ${level}`});
 }
 for(const a of outlook.own)rows.push({label:'Alert',value:a.name,note:`${alertWhen(a,now)}. ${coverageNote(outlook,a)}`,hot:!outlook.edge.includes(a),open:a.id});
 for(const a of outlook.unplaced)rows.push({label:'Alert',value:a.name,note:'Not mapped yet, so it may or may not include this city',hot:true,open:a.id});
 if(outlook.shared.length)rows.push({label:'Countywide',value:[...new Set(outlook.shared.map(a=>a.name))].join(', '),note:`Reaches all 15 cities${outlook.shared.every(a=>outlook.coverage[a.id].by==='outline')?'':'. Approximate, by forecast zone'}`,open:outlook.shared[0].id});
 for(const gap of outlook.gaps)rows.push({label:'Not checked',value:gap,note:'The latest check is missing or failed',hot:true});
 if(weather===undefined)rows.push({label:'Weather',value:'Checking…',note:null});
 else if(!weather)rows.push({label:'Weather',value:'Not available',note:'The NWS forecast for this city could not be read'});
 else{
  rows.push(weather.rain?{label:'Rain',value:inches(weather.rain.total),note:`by ${shortTime(weather.through,now)}${weather.rain.total>=.05?`, heaviest ${span(weather.rain.from,weather.rain.to,now)}`:''}`}
   :{label:'Rain',value:'Not available',note:'Part of this forecast is missing'});
  rows.push(weather.gust?{label:'Gusts',value:`${weather.gust.mph} mph`,note:`strongest ${span(weather.gust.from,weather.gust.to,now)}`}:{label:'Gusts',value:'Not available',note:'Part of this forecast is missing'});
 }
 return rows;
}
const stamp=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
/** Plain words to send to a city. Says when it was made, and says what could not be checked. */
export function cityBriefing(outlook,weather,now=Date.now()){
 const {city:c}=outlook,lines=[`${c.name}: storm update from Fresno County, ${stamp.format(now)}`,''];
 for(const k of outlook.over){
  const rising=k.high&&(k.now===null||k.high.value>k.now);
  lines.push(`${k.name}: ${rising?`forecast to reach ${amount(k.high.value,k.units)} ${shortTime(k.high.time,now)}`:`at ${amount(k.now,k.units)}`}${rising&&k.now!==null?`, now ${amount(k.now,k.units)}`:''}. Its ${LEVEL[k.over.level]} is ${amount(k.over.value,k.units)}.`);
 }
 if(weather?.rain)lines.push(`Rain: ${weather.rain.total<.05?inches(weather.rain.total).toLowerCase():'about '+inches(weather.rain.total)} by ${shortTime(weather.through,now)}${weather.rain.total>=.05?`, heaviest ${span(weather.rain.from,weather.rain.to,now)}`:''}.`);
 else lines.push('Rain: the forecast could not be read. Check weather.gov.');
 if(weather?.gust)lines.push(`Wind: gusts near ${weather.gust.mph} mph, strongest ${span(weather.gust.from,weather.gust.to,now)}.`);
 const seen=new Map();for(const a of [...outlook.own,...outlook.covers])seen.set(a.id,a);
 lines.push(...[...seen.values()].map(a=>`${a.name}: ${lower(alertWhen(a,now))}. ${coverageNote(outlook,a)}.`));
 if(outlook.gaps.includes(GAPS.alerts))lines.push('The latest NWS alert check is missing or failed, so alerts may be out of date.');
 else if(!seen.size&&!outlook.unplaced.length)lines.push('No NWS alert covers the city at this time.');
 for(const a of outlook.unplaced)lines.push(`${a.name}: in effect in the county. Its area is not mapped yet, so check whether it includes ${c.name}.`);
 if(c.creeks.length&&outlook.gaps.includes(GAPS.creeks))lines.push('The latest creek check is missing or failed, so creek levels may be out of date.');
 lines.push('','Source: National Weather Service. Forecasts change, so check again before acting.');
 return lines.join('\n');
}
const lower=s=>s.replace(/^(?:Now|In|From|Stated)\b/,w=>w.toLowerCase());

/** @param {any} s @returns {any} Throws unless every entry can be shown as it stands. */
export function validateCityPosts(s,now=Date.now()){
 const bad=()=>{throw Error('City post snapshot is invalid.');},iso=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&Date.parse(t)<=now+600000;
 if(s?.schemaVersion!==1||!iso(s.generatedAt)||!Array.isArray(s.cities))bad();
 const ids=new Set(CITIES.map(c=>c.id));
 for(const c of s.cities){
  if(!ids.delete(c.id)||!(c.checked===null||iso(c.checked))||!(c.error===null||typeof c.error==='string')||!(c.alerts===null||Array.isArray(c.alerts))||!Array.isArray(c.posts))bad();
  const host=new URL(CITIES.find(x=>x.id===c.id).site).hostname;
  for(const p of [...(c.alerts||[]),...c.posts]){
   let url;try{url=new URL(p.url);}catch{bad();}
   if(typeof p.title!=='string'||!p.title||p.title.length>160||url.protocol!=='https:'||url.hostname!==host||!(p.time===null||iso(p.time)))bad();
  }
 }
 return s;
}
/** What the city's own website says, as one row for the panel. */
export function cityPostRows(c,snapshot,now=Date.now()){
 const s=snapshot?.cities.find(x=>x.id===c.id),old=s?.checked&&now-Date.parse(s.checked)>POSTS_MAX_AGE;
 if(!s)return [{label:'City website',value:'Open the site',note:snapshot?'Command does not read this site':'Not checked yet',url:c.site}];
 const checked=s.checked?`checked ${shortTime(Date.parse(s.checked),now)}`:'not checked yet',rows=[];
 if(!s.checked)return [{label:'City website',value:'Could not be read',note:'Open the site instead',url:c.site}];
 const late=old||s.error?`Last ${checked}. Open the page for anything newer`:null;
 for(const a of s.alerts||[])rows.push({label:'City alert',value:a.title,note:late||checked,url:a.url,hot:true});
 if(s.alerts&&!s.alerts.length)rows.push({label:'Alert page',value:'Nothing posted',note:late||checked,url:c.alertPage});
 for(const p of s.posts)if(p.time&&now-Date.parse(p.time)<=POST_WINDOW)rows.push({label:'City post',value:p.title,note:shortDate.format(Date.parse(p.time))+(late?`. ${late}`:''),url:p.url});
 if(!rows.length)rows.push({label:'City website',value:'No storm posts seen',note:late||checked,url:c.site});
 return rows;
}
const shortDate=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric'});
/** County sandbag records whose address is in the city. */
export const citySandbags=(c,rows)=>rows.filter(r=>r.kind==='sandbag'&&r.id!=='sandbags'&&r.change===SANDBAG_STATES.active&&new RegExp(`(?:^|·) *${c.name},? CA\\b`,'i').test(r.details?.[0]||''));
export function citySandbagRow(c,rows){
 const sites=citySandbags(c,rows);
 if(sites.length)return [{label:'Sandbags',value:sites.length===1?sites[0].name.replace(/ · sandbag site$/,''):`${sites.length} sites`,note:'On the County list. Confirm stock first',open:sites.length===1?sites[0].id:'sandbags'}];
 return c.sandbags?[{label:'Sandbags',value:'City page',note:'Confirm stock first',url:c.sandbags}]:[];
}

/** One record for each city, so search finds it, and one that lists all fifteen with the affected cities first. */
export function cityConcerns(outlook,cities){
 const quiet=outlook.gaps.length?`${outlook.gaps.join(' and ')} not checked`:'Nothing beyond the countywide alerts';
 const outlines=new Map((cities?.features||[]).map(f=>[f.properties.id,f])),plain=outlook.cities.map(o=>{
  const c=o.city,outline=outlines.get(c.id),touch=[...new Set([...o.unplaced.map(a=>`${a.name}: area not known yet`),...o.edge.map(a=>`${a.name} at the edge only`)])].join(' · ')||quiet,color=o.reasons.length?'#ffc466':'#dfe8eb';
  const marker={...pointOf(c),properties:{...pointOf(c).properties,color,hoverText:[c.name,...(o.reasons.length?o.reasons:[touch])].join('\n')}};
  return {id:c.id,kind:'city',name:c.name,change:o.reasons.join(' · ')||touch,time:null,timeLabel:'',quality:'City in Fresno County',group:3,review:false,
   nextAction:'Confirm local conditions with the city.',features:outline?[{...outline,properties:{...outline.properties,kind:'city',color}}]:[marker],evidence:[],
   details:[],links:[],marker,affected:o.reasons.length>0,revision:o.reasons.join('|')};
 });
 const affected=plain.filter(c=>c.affected),unknown=[...new Set(outlook.cities.flatMap(o=>o.unplaced.map(a=>a.name)))];
 return [{id:'cities',kind:'cities',name:'Cities',change:affected.length?`${affected.length} of 15 face more than the countywide alerts${unknown.length?`. Area not known yet: ${unknown.join(', ')}`:''}`:outlook.gaps.length?quiet:unknown.length?`Area not known yet: ${unknown.join(', ')}`:'None of the 15 faces more than the countywide alerts',
  time:null,timeLabel:'',quality:'Orange on the map: something the other cities do not face',group:3,review:false,nextAction:'',features:plain.map(c=>c.marker),evidence:[],details:[],links:[],
  cityIds:[...affected,...plain.filter(c=>!c.affected)].map(c=>c.id)},...plain];
}
/** Cities an alert reaches, or on a creek forecast past its published level, for a panel that needs to say who is affected. */
export const citiesFor=(concern,outlook)=>outlook.cities.filter(o=>o.covers.some(a=>a.id===concern.id)||o.over.some(k=>k.record===concern.id)).map(o=>o.city);
