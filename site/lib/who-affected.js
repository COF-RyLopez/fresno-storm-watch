/** Who is in the way of the open alert or area: homes, care homes, hospitals, power, roads and evacuation zones inside its outline.
 *  Counts of what is there, never of what is damaged. A check that failed is named, and "none on record" is never "none".
 *  Pure except loadHomes. docs/who-affected.md has the rules. */
import {bounds,overlaps,pointInRings} from './power-geometry.js';
import {advisoryMatches} from './command-model.js';

/** @typedef {{year:number,blocks:[number,number,number][]}} Homes `blocks` are [longitude, latitude, homes], one point for each census block */
/** Where to count. `near` counts what is within that many miles as well as inside. `partial` is an outline that covers more than the alert may.
 * @typedef {{label:string,features:{geometry:any}[],near:number,partial:boolean,note:string}} Scope */
/** `line` is for the card and for saying out loud. `quiet` is what was checked with nothing found. `gaps` is what could not be counted, in one sentence. `rows` is the longer list behind More.
 * @typedef {{label:string,line:string,quiet:string,gaps:string,rows:{label:string,value:string,note?:string}[]}} Affected */

const NEAR_SCAR=2,PLACES='Care & evacuation context',
 /** An evacuation order can be new. After an hour the last list no longer speaks for now. */
 PLACES_AGE=3600000;
/** The state's own codes for the places it licenses. */
const KINDS=[['care home',/^(SNF|ICF)/],['hospital',/^(GACH|APH)$/],['dialysis center',/^ESRD/]];
const plural=(n,one)=>`${n.toLocaleString('en-US')} ${one}${n===1?'':'s'}`;
const list=names=>names.length<2?names.join(''):`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`;
const upper=t=>t[0].toUpperCase()+t.slice(1);

/** @param {AbortSignal} [signal] @returns {Promise<Homes>} */
export async function loadHomes(signal,fetchImpl=fetch){
 const r=await fetchImpl(new URL('../data/homes.json',import.meta.url),{credentials:'omit',signal});
 if(!r.ok)throw Error('Home counts unavailable');
 const doc=await r.json();
 if(doc?.schemaVersion!==1||!Array.isArray(doc.blocks)||doc.blocks.reduce((sum,b)=>sum+b[2],0)!==doc.homes)throw Error('Home counts are incomplete');
 return doc;
}

const polygons=scope=>scope.features.flatMap(({geometry:g})=>g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[]);
/** Miles from a point to the nearest edge. Good to well under 1% at this size. */
function milesToEdge([x,y],rings){
 const kx=69.17*Math.cos(y*Math.PI/180),ky=69;let least=Infinity;
 for(const ring of rings)for(let i=1;i<ring.length;i++){
  const ax=(ring[i-1][0]-x)*kx,ay=(ring[i-1][1]-y)*ky,dx=(ring[i][0]-ring[i-1][0])*kx,dy=(ring[i][1]-ring[i-1][1])*ky,size=dx*dx+dy*dy;
  const t=size?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/size)):0;
  least=Math.min(least,Math.hypot(ax+t*dx,ay+t*dy));
 }
 return least;
}
/** Tells if a point, or any part of a record, is inside the scope or within its `near` miles. @param {Scope} scope */
function reach(scope){
 const shapes=polygons(scope).map(rings=>{const [w,s,e,n]=bounds(rings[0]),y=scope.near/69,x=scope.near/55;return {rings,box:[w-x,s-y,e+x,n+y]};});
 const at=p=>shapes.some(({rings,box})=>overlaps(box,[p[0],p[1],p[0],p[1]])&&(pointInRings(p,rings)||scope.near>0&&milesToEdge(p,rings)<=scope.near));
 const points=c=>typeof c?.[0]==='number'?[c]:(c??[]).flatMap(points);
 return {at,record:c=>(c.features??[]).some(f=>f.geometry?.type==='Point'?at(f.geometry.coordinates):advisoryMatches(scope,f)||scope.near>0&&points(f.geometry?.coordinates).some(at))};
}

/** Where to count for the open alert or area. A string says why it cannot be done.
 * @param {any} concern @param {any} [area] WatchArea @param {any} [outline] areaShape() of the area @returns {Scope|string} */
export function affectedScope(concern,area,outline){
 if(area?.id.startsWith('burn-scar:'))return {label:`Within ${NEAR_SCAR} miles of the scar`,features:[{geometry:outline}],near:NEAR_SCAR,partial:false,note:''};
 if(area)return outline?{label:'In the land that drains to it',features:[{geometry:outline}],near:0,partial:false,note:'How many could flood is not known.'}
  :'Homes along this water have not been counted.';
 if(!polygons(concern).length)return 'Homes could not be counted without a map outline for this alert.';
 return {label:'In the alert area',features:concern.features,near:0,partial:!!concern.mapGap,note:''};
}
/** Census counts are exact, but blocks cross the edge of an outline, so what is said is round. */
export function homesWords(count,partial=false){
 if(count<10)return 'fewer than 10 homes';
 const step=10**Math.max(1,Math.floor(Math.log10(count))-1);
 return `${partial?'up to ':''}about ${(Math.round(count/step)*step).toLocaleString('en-US')} homes`;
}
/** @param {Scope} scope @param {Homes} homes */
export function homesIn(scope,homes){
 const {at}=reach(scope);
 return homes.blocks.reduce((sum,b)=>at(b)?sum+b[2]:sum,0);
}
/** True when every power source was read. An outage list with a failed source is not a list of all outages. */
export const powerChecked=feeds=>!!feeds.checked['River & reservoir evidence']&&!feeds.errors['River & reservoir evidence']&&!feeds.errors['Published source bundle']&&!feeds.power?.error&&!Object.values(feeds.power?.feeds??{}).some(f=>f?.error);

const isOut=c=>c.kind==='power'&&['outage','psps'].includes(c.powerRow?.status);
function outageWords(out){
 const known=out.map(c=>c.utilityUpdate?.customers).filter(Number.isFinite),customers=`${plural(known.reduce((a,b)=>a+b,0),'customer')}${known.length<out.length?' or more':''}`;
 return {known:known.length>0,customers,words:known.length?`${customers} without power.`:`${plural(out.length,'power outage')}.`};
}
/** Outages across the county for the county's own words, or '' when there are none or the check failed. Power shut off for safety can reach
 *  into other counties. */
export function countyPower(feeds){
 const out=powerChecked(feeds)?feeds.concerns.filter(isOut):[];
 return out.length?outageWords(out).words:'';
}

/** @param {{scope:Scope|string,count:number|null|undefined,feeds:any,year?:number}} input `count` is homesIn(), null when the list failed and undefined
 *  while it loads. @returns {Affected} */
export function affected({scope,count,feeds,year=2020},now=Date.now()){
 if(typeof scope==='string')return {label:'',line:'',quiet:'',gaps:scope,rows:[]};
 const {record}=reach(scope),said=[],rows=[],failed=[],waiting=[];
 const all=[...new Map([...feeds.concerns,...(feeds.reference??[])].map(c=>[c.id,c])).values()],inside=kind=>all.filter(c=>c.kind===kind&&record(c));
 const people=[],quiet=[],placesRead=feeds.checked[PLACES]&&!feeds.errors[PLACES]&&now-feeds.checked[PLACES]<PLACES_AGE;

 if(placesRead){
  for(const status of ['Evacuation Order','Evacuation Warning']){
   const zones=inside('zone').filter(z=>z.change===status).map(z=>z.name.replace(/^Evacuation zone /,''));
   if(!zones.length)continue;
   said.push(`${status}${zones.length>1?'s':''}: ${zones.length>4?plural(zones.length,'zone'):`zone${zones.length>1?'s':''} ${list(zones)}`}.`);
   rows.push({label:status,value:plural(zones.length,'zone'),note:`${list(zones)}. Confirm with the Sheriff`});
  }
 }else (feeds.errors[PLACES]?failed:waiting).push('evacuation zones','care homes');

 if(count===undefined)waiting.push('homes');else if(count===null)failed.push('homes');
 else{
  people.push(homesWords(count,scope.partial));
  rows.push({label:'Homes',value:upper(homesWords(count,scope.partial)),note:`Fresno County only, ${year} Census. Counts vacation homes and leaves out newer ones.${scope.note?` ${scope.note}`:''}`});
 }
 if(placesRead){
  const care=inside('care');
  for(const [name,codes] of KINDS){
   const found=care.filter(c=>codes.test(c.careKind??''));
   // Dialysis waits behind More: on the card two kinds are enough to act on.
   if(found.length&&name!=='dialysis center')people.push(plural(found.length,name));
   if(found.length)rows.push({label:`${upper(name)}s`,value:String(found.length),note:`${found.slice(0,4).map(c=>c.name).join('; ')}${found.length>4?`; and ${found.length-4} more`:''}. State license list. Call to confirm`});
  }
  if(!care.some(c=>KINDS[0][1].test(c.careKind??''))){quiet.push('care home');rows.push({label:'Care homes',value:'None on the state list'});}
 }
 if(people.length)said.push(`${upper(list(people))}.${scope.note&&count!=null?` ${scope.note}`:''}`);

 if(powerChecked(feeds)){
  const out=inside('power').filter(isOut);
  if(out.length){
   const {known,customers,words}=outageWords(out);said.push(words);
   rows.push({label:'Power',value:plural(out.length,'outage'),note:`${known?`${customers}. An outage can reach past this area. `:''}From the utilities. Customers are accounts, not people`});
  }else{quiet.push('power outage');rows.push({label:'Power',value:'No outage on record'});}
 }else (feeds.checked['River & reservoir evidence']||feeds.errors['River & reservoir evidence']?failed:waiting).push('power');
 if(feeds.checked['County roads']&&!feeds.errors['County roads']){
  const roads=inside('road').filter(c=>c.features?.length),recent=roads.filter(c=>c.review&&!c.oldRecord),old=roads.filter(c=>c.oldRecord).length,names=[...new Set(recent.map(c=>c.name))];
  const also=old?`${plural(old,'older record')} not confirmed closed or open`:'';
  if(recent.length){
   said.push(`${plural(recent.length,'County road closure or detour record')}${names.length<3?`: ${list(names)}`:''}.`);
   rows.push({label:'County roads',value:plural(recent.length,'current record'),note:`${names.slice(0,4).join('; ')}${names.length>4?`; and ${names.length-4} more`:''}. Confirm before use${also?`. Also ${also}`:''}`});
  }else{quiet.push('County road closure');rows.push({label:'County roads',value:'No current record',note:`${also?`${upper(also)}. `:''}Ask Road Maintenance`});}
 }else (feeds.errors['County roads']?failed:waiting).push('County roads');
 return {label:scope.label,line:said.join(' '),quiet:quiet.length?`No ${list(quiet).replace(/ and (?=[^,]*$)/,' or ')} on record here.`:'',gaps:[failed.length?`Could not be checked: ${list(failed)}.`:'',waiting.length?`Still checking: ${list(waiting)}.`:''].filter(Boolean).join(' '),rows};
}
