/** Areas to watch: creeks, rivers and lakes past a published limit, why, and who to bring in. Nothing appears while nothing is over a
 *  limit, and a source that failed is said out loud, never read as quiet. docs/watch-areas.md has the rules.
 *  Another kind of area (a burn scar) joins by returning the same WatchArea shape. */
import {creekLevel,cardFrame,CREEK_COLORS,CARD_SCALE} from './creek-map.js';
import {riverLevel,riverList} from './river-map.js';
import {shortTime} from './weather-answers.js';
import {advisoryMatches} from './command-model.js';
import {countyGeometry} from './model.js';
import {gaugeOver} from './command-gauge.js';

/** @typedef {{name:string,short:string,role:string,phone:string|null,afterHours?:string|null,asks?:string[],spot?:Spot|null}} Contact */
/** The place an agency looks after, and the forecast point nearest it when that is not the area's own.
 * @typedef {{name:string,at:[number,number],gauge?:string}} Spot */
/** @typedef {{name:string,role:string,id:string|null,gauge?:string}} AreaCity */
/** @typedef {{what:string,owns:string,runs:string}} Owner */
/** @typedef {{bringIn:Contact[],cities:AreaCity[],note:string|null,owners:Owner[],lead:string,sources:{label:string,url:string}[]}} WhoToCall */
/** `id` is the record a tap opens; `key` names the place itself (a gauge or lake), so a layer that already draws it can say so.
 * @typedef {{id:string,key:string,name:string,state:'action'|'flood',reason:string,short:string,headline:string,time:number|null,
 *   point:[number,number],outline:string|any|null,who:WhoToCall,
 *   levels?:{note:string,days:string[],rows:{name:string,note:string,cells:{text:string,level:0|1|2|null}[]}[]},
 *   held?:boolean,change?:import('./focus-card.js').CardChange,label?:string,landmarks?:[string,[number,number]][],card:import('./focus-card.js').AreaWords,
 *   fills?:any[],rows?:{label:string,value:string,note?:string}[],quality?:string,source?:string,caption?:string,folds?:{title:string,lines:string[],links?:{label:string,url:string}[]}[]}} WatchArea
 * `label` is the shortest name that still says which place it is, for the map. `card` is what the focus view says (focus-card.js).
 * `asks` are what the EOC may want from that agency, for its report (agency-report.js). `source` says whose numbers these are.
 * `outline` is a creek id or a GeoJSON shape. `fills` are the trouble spots inside, drawn while the area is open. */

const CREEKS={MLPC1:'Mill Creek',LTDC1:'Little Dry Creek',LGCC1:'Los Gatos Creek',WARC1:'Warthan Creek',LGAC1:'Lower Los Gatos Creek',PNEC1:'Panoche Creek'};
export const LEVELS={action:'action stage',minor:'minor flood stage',moderate:'moderate flood stage',major:'major flood stage'};
/** The short name of a creek or river gauge. @param {string} key @param {any} display */
export const gaugeName=(key,display)=>CREEKS[key]??display.shortName??display.name;
const known=Number.isFinite,ft=v=>`${v.toFixed(1)} ft`;
const weekday=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'short'});
/** Midnight and noon in words, because "12 AM" is easy to put on the wrong day. */
export const placeTime=(time,now)=>shortTime(time,now).replace(/\b12 AM$/,'midnight').replace(/\b12 PM$/,'noon').replace(/^(\w{3}) midnight$/,'$1, just after midnight');

/** @param {AbortSignal} [signal] @returns {Promise<any>} */
export async function loadWaterContacts(signal,fetchImpl=fetch){
 const r=await fetchImpl(new URL('../data/water-contacts.json',import.meta.url),{credentials:'omit',signal});
 if(!r.ok)throw Error('Water contacts unavailable');
 return validateWaterContacts(await r.json());
}
/** Refuses a list with a missing agency, city id or source, so a slip in the hand-kept file shows up in tests and not in a storm. */
export function validateWaterContacts(doc){
 const text=v=>typeof v==='string'&&v.trim().length>0,fail=what=>{throw Error('Water contacts are invalid: '+what);};
 if(doc?.version!==1||!doc.agencies||!doc.areas||!doc.sources||!text(doc.leadOrder))fail('missing sections');
 const asks=v=>Array.isArray(v)&&v.length>0&&v.every(text);
 if(!asks(doc.cityAsks)||!text(doc.contactAsk))fail('asks');
 const spot=s=>s===undefined||text(s?.name)&&s.at?.length===2&&s.at[0]>-121.5&&s.at[0]<-117.9&&s.at[1]>35.7&&s.at[1]<37.8&&(s.gauge===undefined||/^[A-Z]{4}\d$/.test(s.gauge));
 for(const [id,a] of Object.entries(doc.agencies))if(!text(a.name)||!text(a.short)||[a.phone,a.afterHours].some(p=>p!==undefined&&!/^\(\d{3}\) \d{3}-\d{4}$/.test(p))||a.asks!==undefined&&!asks(a.asks)||!spot(a.spot))fail(id);
 for(const s of [doc.leadSource,...Object.values(doc.sources)])if(!text(s?.label)||!/^https:\/\//.test(s?.url))fail('source');
 for(const [id,area] of Object.entries(doc.areas)){
  if(!area.bringIn?.length||area.bringIn.some(b=>!doc.agencies[b.agency]||!text(b.role)||b.asks!==undefined&&!asks(b.asks)||!spot(b.spot)))fail(id+' bringIn');
  if(area.cities.some(c=>!/^06\d{5}$/.test(c.geoid)||!text(c.name)||!text(c.role)))fail(id+' cities');
  if(area.owners.some(o=>!text(o.what)||!text(o.owns)||!text(o.runs)))fail(id+' owners');
  if(!area.sources.length||area.sources.some(s=>!doc.sources[s]))fail(id+' sources');
 }
 return doc;
}
/** One agency as a panel and a report show it, or null when the list does not have it. `asks` are for this place, before its usual ones.
 * @returns {Contact|null} */
export function contactFor(contacts,{agency,role,asks=[],spot=null}){
 const a=contacts?.agencies?.[agency];if(!a)return null;
 return {name:a.name,short:a.short,role,phone:a.phone??null,afterHours:a.afterHours??null,asks:[...asks,...(a.asks??(a.name.startsWith('City of ')?contacts.cityAsks:[]))],spot:spot??a.spot??null};
}
/** Who to call for one record ("river:los-gatos"). An area nobody has looked up still names the County, and says so. Null until the
 *  list has loaded, or for a record that is not a creek or river.
 * @param {any} contacts @param {string} id @returns {WhoToCall|null} */
export function whoToCall(contacts,id){
 if(!contacts||!id.startsWith('river:'))return null;
 const area=contacts.areas[id.slice(6)];
 const contact=b=>/** @type {Contact} */(contactFor(contacts,b));
 if(!area)return {bringIn:[contact({agency:'county',role:'Leads outside cities'})],cities:[],note:'Who owns and runs this water has not been looked up yet.',owners:[],lead:contacts.leadOrder,sources:[contacts.leadSource]};
 return {bringIn:area.bringIn.map(contact),cities:area.cities.map(c=>({name:c.name,role:c.role,id:'city:'+c.geoid,...(c.gauge&&{gauge:c.gauge})})),note:area.note,owners:area.owners,
  lead:contacts.leadOrder,sources:[contacts.leadSource,...area.sources.map(s=>contacts.sources[s])]};
}

/** @param {any} gauge map feature with `gaugeDisplay` @param {number} now */
function gaugeArea(gauge,now){
 const {id,gaugeId:key,gaugeDisplay:display}=gauge.properties;
 // A creek is judged exactly as its card in the Creeks layer is, a river as in Rivers, so the two never disagree.
 const level=CREEKS[key]?creekLevel(display,now):riverLevel(display,now);
 if(level.state==='quiet')return null;
 const top=Math.max(level.current??-Infinity,level.forecast??-Infinity);
 const stages=display.thresholds.filter(t=>known(t.value)),over=stages.filter(t=>top>=t.value).at(-1),here=level.current===null?null:stages.filter(t=>level.current>=t.value).at(-1);
 const name=gaugeName(key,display),stage=LEVELS[over.level]??'published stage';
 const rising=level.forecast!==null&&level.forecast>(level.current??-Infinity),peak=rising?display.forecast.time??null:null;
 const area={id,key,name,state:level.state,point:gauge.geometry.coordinates,outline:CREEKS[key]?key:null,
  source:'Source: National Weather Service river gauge and forecast.'};
 const hot=/** @type {1|2} */(level.state==='flood'?2:1),passed=here===over;
 /** @param {string} headline */
 const card=headline=>({source:passed?'NWS river gauge':'NWS forecast',headline,text:peak===null?'':`Forecast high ${ft(level.forecast)}, ${placeTime(peak,now)}.`,
  strip:{note:'Water level at the river gauge',cells:[{label:'Now',value:level.current===null?'No reading':ft(level.current),level:passed?hot:0},
   {label:stage[0].toUpperCase()+stage.slice(1),value:ft(over.value),level:0},...(peak===null?[]:[{label:placeTime(peak,now),value:ft(level.forecast),level:hot}])]}});
 const crest=peak===null?'':` Forecast high ${ft(level.forecast)}, ${placeTime(peak,now)}.`;
 if(passed)return {...area,card:card(`Above its ${stage} now`),time:now,reason:`Above its ${stage} now`,short:`Above ${stage}`,headline:`At ${ft(level.current)}, above its ${ft(over.value)} ${stage}.${crest}`};
 const pass=display.crossings?.find(c=>c.level===over.level)?.time??peak;
 return {...area,card:card(`Forecast to pass its ${stage}${pass===null?'':` ${placeTime(pass,now)}`}`),time:pass,reason:`Forecast to pass its ${stage}${pass===null?'':` ${placeTime(pass,now)}`}`,short:`Past ${stage}${pass===null?'':` ${weekday.format(pass)}`}`,
  headline:`Forecast to pass its ${ft(over.value)} ${stage}${pass===null?'':` ${placeTime(pass,now)}`}.${level.current===null?'':` Now ${ft(level.current)}.`}${crest}`};
}
/** @param {any} lake riverList() lake in its flood space */
function lakeArea(lake,now){
 const over=(Math.round((lake.storage-lake.limit)/100)*100).toLocaleString('en-US');
 return {id:lake.concern,key:lake.id,name:lake.name,state:'action',point:[lake.station.longitude,lake.station.latitude],outline:null,time:now,
  source:`Source: reservoir readings from the ${lake.id==='MIL'?'Bureau of Reclamation':'Army Corps of Engineers'}.`,
  card:{source:'Reservoir reading',headline:'In its flood space now',text:`Over by ${over} acre-ft${lake.release===null?'':`, releasing ${Math.round(lake.release).toLocaleString('en-US')} cfs`}.`,strip:null},reason:'In its flood space now',short:'In flood space',headline:`In its flood space by ${over} acre-ft${lake.release===null?'':`, releasing ${Math.round(lake.release).toLocaleString('en-US')} cfs`}.`};
}
/** Flood stages and warnings first, then the soonest. @param {any[]} list */
export const orderAreas=list=>list.sort((a,b)=>Number(b.state==='flood')-Number(a.state==='flood')||(a.time??Infinity)-(b.time??Infinity)||a.name.localeCompare(b.name));
/** Every area past a published limit: flood stages first, then the soonest. One entry per record, its most serious place.
 * `held` are creeks to keep on the list with their last forecast (heldCreeks() in forecast-changes.js).
 * @param {{gauges:any[],reservoirs:any,settings:any,contacts:any,held?:Map<string,{gauge:any,words:(area:any)=>any}>}} sources @returns {WatchArea[]} */
export function watchAreas({gauges,reservoirs,settings,contacts,held},now=Date.now()){
 const area=g=>{const kept=held?.get(g.properties.gaugeId),a=gaugeArea(kept?.gauge??g,now);return a&&kept?kept.words(a):a;};
 const found=[...gauges.filter(g=>String(g.properties?.id).startsWith('river:')).map(area),
  ...riverList({reservoirs,settings},now).lakes.filter(l=>l.state!=='quiet').map(l=>lakeArea(l,now))].filter(Boolean);
 orderAreas(found);
 const seen=new Set();
 return /** @type {WatchArea[]} */(found.filter(a=>!seen.has(a.id)&&seen.add(a.id)).map(a=>({...a,who:whoToCall(contacts,a.id)??{bringIn:[],cities:[],note:null,owners:[],lead:'',sources:[]}})));
}
/** An area's edge: its own shape, or its watershed. Creeks that share a record share one edge, around the land above and between them.
 *  Null when it has none (a lake) or the watersheds have not loaded. @param {any} area @param {any} [shapes] loadCreekShapes() */
export function areaShape(area,shapes=null){
 const own=kind=>shapes?.features.find(f=>f.properties.kind===kind&&(f.properties.creek===area.outline||f.properties.creeks?.includes(area.outline)))?.geometry;
 return area.outline?.type?area.outline:area.outline?own('area')??own('watershed')??null:null;
}
const usable=geometry=>{try{countyGeometry(geometry);return true;}catch{return false;}};
const FLOODING=/flood|rain|debris/i;
const names=list=>list.length<2?list.join(''):`${list.slice(0,-1).join(', ')} and ${list.at(-1)}`;
/** Flood alerts in effect or ahead for some places, tested against whole shapes: a warning can cross an edge and miss every point.
 *  An alert that nobody can say is elsewhere, because it or a place has no usable shape, is kept with an empty `reaches`: it must be named,
 *  never dropped. `note` says how sure the match is.
 *  @param {any[]} alerts @param {{name:string,shape?:any,at?:[number,number]}[]} places a `shape` of null is one that is missing
 *  @returns {(any&{reaches:string[],note:string})[]} */
export function alertsFor(alerts,places,now=Date.now()){
 const missing=places.some(p=>'shape' in p&&!usable(p.shape));
 return alerts.flatMap(a=>{
  if(a.kind!=='alert'||!FLOODING.test(a.name)||a.alertTiming?.end!=null&&a.alertTiming.end<=now)return [];
  const hits=geometry=>advisoryMatches(a,{geometry});
  const reaches=[...new Set(places.filter(p=>p.shape&&hits(p.shape)||p.at&&hits({type:'Point',coordinates:p.at})).map(p=>p.name))];
  if(!reaches.length)return missing||!a.features?.length||!a.features.every(f=>usable(f.geometry))?[{...a,reaches,note:`We could not tell if it covers ${places[0].name}. Check weather.gov.`}]:[];
  // A watch sent for whole forecast zones has no shape of its own.
  const zones=a.ownOutline===false&&a.alertZones?.some(z=>/^[A-Z]{2}Z/.test(z));
  return [{...a,reaches,note:zones?'Approximate, by forecast zone.':`Its mapped area reaches ${names(reaches)}.`}];
 });
}
/** The whole-county map calls out places to watch and leaves the dams and other gauges to Creeks and Rivers. A gauge past a stage always stays, in
 *  case no area speaks for it. @param {any[]} features */
export const countyFeatures=features=>features.filter(f=>f.properties?.kind!=='reservoir'&&(!f.properties?.gaugeDisplay||gaugeOver(f.properties)));
/** Map pictures for the areas: a name at each place, and the watershed's edge where one is on file. `shapes` is loadCreekShapes().
 *  The open area needs no card: the panel beside the map says the same, and more.
 *  A place in `changed` carries the mark of a forecast that got worse.
 * @param {WatchArea[]} areas @param {any} [shapes] @param {string|null} [open] @param {(string|null)[]} [changed] */
export function areaLayer(areas,shapes=null,open=null,changed=[]){
 const shown=areas.filter(a=>a.id!==open);
 // Two places close together would cover each other's name, so the southern one hangs below its place.
 const close=(a,b)=>Math.abs(a.point[0]-b.point[0])<.6&&a.point[1]<b.point[1]&&b.point[1]-a.point[1]<.35;
 return {cards:shown.map((a,rank)=>({type:'Feature',geometry:{type:'Point',coordinates:a.point},
   properties:{id:a.id,key:a.key,name:a.name,rank,hoverText:`${a.name}\n${a.reason}`,card:{name:a.label??a.name,state:a.state,changed:changed.includes(a.id)},below:shown.some(b=>close(a,b)),east:a.point[0]>-119.4}})),
  fills:areas.filter(a=>a.id===open).flatMap(a=>(a.fills??[]).map(coordinates=>({type:'Feature',geometry:{type:'Polygon',coordinates},properties:{id:a.id}}))),
  outlines:areas.flatMap(a=>{const geometry=areaShape(a,shapes);
   return geometry?[{type:'Feature',geometry,properties:{id:a.id,color:CREEK_COLORS[a.state]}}]:[];})};
}
const FONT='system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
/** How big areaCard() is, in the picture's own pixels. @param {{name:string,line?:string,changed?:boolean}} card */
export function areaCardSize({name,line='',changed=false},{createCanvas=()=>document.createElement('canvas')}={}){
 const probe=createCanvas().getContext('2d');if(!probe)throw Error('Area card rendering unavailable');
 const measure=(text,weight,size)=>{probe.font=`${weight} ${size}px ${FONT}`;return probe.measureText(text).width;};
 return {width:Math.ceil(Math.max(measure(name,700,27),line?measure(line,600,23):0))+44+(changed?36:0),height:(line?88:58)+26};
}
/** The place's name, over one short reason when it is given, in the frame every level card uses.
 *  @param {{name:string,line?:string,state:'action'|'flood',pointer?:number,below?:boolean,changed?:boolean}} card */
export function areaCard({name,line='',state,pointer=.5,below=false,changed=false},{createCanvas=()=>document.createElement('canvas')}={}){
 const {width:W,height}=areaCardSize({name,line,changed},{createCanvas}),B=height-26;
 const {c,text}=cardFrame({W,B,pointer,edge:CREEK_COLORS[state],strong:true,below,createCanvas});
 text(name,22,39,27,700,'#fff');if(line)text(line,22,69,23,600,state==='flood'?'#ffb3a8':'#ffcf94');
 if(changed){
  const x=W-33,y=29; // cardFrame already moved the words down for a label that hangs below
  c.fillStyle='#ffb84d';c.beginPath();c.arc(x,y,14,0,2*Math.PI);c.fill();
  c.fillStyle='#14191c';c.beginPath();c.moveTo(x,y-8);c.lineTo(x+8,y+6);c.lineTo(x-8,y+6);c.closePath();c.fill();
 }
 return c.getImageData(0,0,W,B+26);
}
export {CARD_SCALE};
