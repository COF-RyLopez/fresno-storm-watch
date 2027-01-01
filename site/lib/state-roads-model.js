/** Caltrans storm closures and chain controls on state highways in or beside the county: the published snapshot and Command's records.
 * Written by scripts/collect-state-roads.mjs. Rules and limits: docs/state-roads.md. */
import {fresh} from './source-health-model.js';
import {validPoint} from './power-geometry.js';

export const STATE_ROADS_FILE='state-roads-latest.json';
export const STATE_ROADS_SOURCE='Caltrans QuickMap lane closures and chain controls';
export const STATE_ROADS_MAX_AGE=45*60000;
export const STATE_CHECKS={closures:'Caltrans closures',chains:'Chain controls'};
/** What Caltrans says each level asks of drivers, shortened. */
const LEVELS={'R-1':'Chains needed unless it is a car or light truck with snow tires','R-2':'Chains needed unless it has four-wheel drive and snow tires on all four wheels','R-3':'Chains needed on every vehicle'};
const COLOR='#f2ac6e',LINKS=[{label:'Caltrans QuickMap',url:'https://quickmap.dot.ca.gov/'},{label:'Caltrans road information',url:'https://roads.dot.ca.gov/'}];
const SHUT={closed:'closed','one-way':'down to one-way traffic',lane:'lane closed'};
export const SHUT_KINDS=Object.keys(SHUT);

const iso=(v,now)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now+120000,words=(v,max=160)=>typeof v==='string'&&v.length>0&&v.length<=max;
const maybe=(v,ok)=>v===null||ok(v),keys=(o,want)=>Object.keys(o).join()===want;
/** @param {any} d @returns {any} */
export function validateStateRoads(d,now=Date.now()){
 if(d?.schemaVersion!==1||d.source!==STATE_ROADS_SOURCE||!iso(d.generatedAt,now)||!Array.isArray(d.closures)||!Array.isArray(d.chains)||d.closures.length+d.chains.length>200)throw new Error('Invalid state roads snapshot');
 for(const key of Object.keys(STATE_CHECKS)){const s=d.checks?.[key];if(!s||!maybe(s.checkedAt,v=>iso(v,now))||!maybe(s.error,v=>typeof v==='string')||!s.checkedAt&&!s.error)throw new Error(`State roads ${key} check invalid`);}
 const ids=new Set(),once=id=>/^[\w:-]{1,40}$/.test(id)&&!ids.has(id)&&!!ids.add(id),road=v=>/^\d{1,3}$/.test(v);
 for(const c of d.closures)if(!keys(c,'id,road,kind,where,why,ends,line,drawn')||!once(c.id)||!road(c.road)||!SHUT[c.kind]||!maybe(c.where,words)||!words(c.why)||!maybe(c.ends,v=>Number.isFinite(Date.parse(v)))||!c.line?.length||!c.line.every(validPoint)||typeof c.drawn!=='boolean')throw new Error('State closure invalid');
 for(const c of d.chains)if(!keys(c,'id,road,level,points')||!once(c.id)||!road(c.road)||!LEVELS[c.level]||!c.points?.length||!c.points.every(p=>keys(p,'lon,lat,level,where,since')&&validPoint([p.lon,p.lat])&&LEVELS[p.level]&&maybe(p.where,words)&&maybe(p.since,v=>iso(v,now))))throw new Error('Chain control invalid');
 return d;
}

const stamp=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(t));
const clock=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'}).format(new Date(t));
const current=(snapshot,key,now)=>fresh(Date.parse(snapshot?.checks[key].checkedAt??''),STATE_ROADS_MAX_AGE,now);
/** Names of the checks that no longer speak for now: a closure could be missing. Empty when all is well, or nothing was published yet. */
export const stateRoadsOld=(snapshot,now=Date.now())=>snapshot?Object.keys(STATE_CHECKS).filter(key=>!current(snapshot,key,now)).map(key=>STATE_CHECKS[key]):[];
/** @param {any} snapshot @returns {import("../../command/src/contracts.ts").Concern[]} one record for each closure, and one for each highway with chain controls */
export function stateRoadConcerns(snapshot,now=Date.now()){
 if(!snapshot)return [];
 const record=(id,name,change,picture,hover,time,timeLabel,headline,rows,shapes)=>({id,kind:'state-road',group:1,review:false,name,change,time,timeLabel,quality:'Caltrans record',nextAction:'Ask Caltrans.',evidence:[],links:LINKS,
  features:shapes.map((geometry,i)=>({type:'Feature',id:`${id}:${i}`,geometry,properties:{id,name,label:name,kind:'state-road',picture,color:COLOR,hoverText:`${name}\n${hover}\nFrom Caltrans`}})),
  details:['Command lists closures that Caltrans puts down to a storm, flood, slide, snow or an emergency. Planned work and winter gates are left out.','No mark does not mean a road is open. Check QuickMap before sending anyone.'],
  stateRoad:{picture,headline,rows}});
 const checked=key=>({label:'Caltrans list checked',value:clock(snapshot.checks[key].checkedAt)}),point=p=>({type:'Point',coordinates:p});
 const shut=current(snapshot,'closures',now)?snapshot.closures.map(c=>{
  const name=`Highway ${c.road} ${SHUT[c.kind]}`,late=c.ends&&Date.parse(c.ends)<now,end=c.ends?stamp(c.ends):null;
  // Without Caltrans' own line, its two end points are all that is known of the course: one mark, at the first of them.
  return record('state-road:'+c.id,name,`${c.why}.${end?late?` Was due to end ${end}, still listed.`:` Expected to end ${end}.`:' No end time given.'}`,c.kind==='closed'?'closed':'partial',c.where??c.why,c.ends?Date.parse(c.ends):null,'Expected to end',
   `Caltrans: Highway ${c.road} is ${c.kind==='lane'?'missing a lane':SHUT[c.kind]}${c.where?`, ${c.where[0].toLowerCase()+c.where.slice(1)}`:''}.`,
   [{label:'Why',value:c.why},{label:'Expected to end',value:end??'No time given',...(late?{note:'That time has passed, and Caltrans still lists it',hot:true}:{})},checked('closures')],
   [point(c.line[c.drawn?c.line.length>>1:0]),...(c.drawn&&c.line.length>1?[{type:'LineString',coordinates:c.line}]:[])]);
 }):[];
 const chains=current(snapshot,'chains',now)?snapshot.chains.map(c=>{
  const name=`Highway ${c.road} chains required`,since=c.points.map(p=>p.since).filter(Boolean).sort()[0]??null,ends=[...new Set([c.points[0].where,c.points.at(-1).where].filter(Boolean))],mixed=new Set(c.points.map(p=>p.level)).size>1;
  return record('state-road:'+c.id,name,`${c.level}${ends.length?`, ${ends.length>1?'from ':''}${ends.join(' to ')}`:''}.`,'chains',`${c.level}: ${LEVELS[c.level].toLowerCase()}`,since?Date.parse(since):null,'In effect since',
   `Caltrans requires chains on part of Highway ${c.road}.`,
   [{label:'Level',value:c.level,note:`${LEVELS[c.level]}${mixed?'. Lower in some places':''}`},
    {label:'Where',value:c.points.length>1?`${c.points.length} posted places`:'1 posted place',...(ends.length?{note:ends.join(' to ')}:{})},...(since?[{label:'In effect since',value:stamp(since)}]:[]),checked('chains')],
   c.points.map(p=>point([p.lon,p.lat])));
 }):[];
 return [...shut,...chains];
}
