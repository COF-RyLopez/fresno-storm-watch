/** The Rivers layer: how full Millerton and Pine Flat are, what they release, and the level of the rivers below them. Drawn from the
 *  same records as Details. docs/rivers-layer.md says how to read it. */
import {reservoirMetricState} from './environment-model.js';
import {cardFrame,creekLevel,stageColor,CARD_SCALE,CREEK_COLORS} from './creek-map.js';

/** Both lakes and the rivers down to Mendota, with room for the cards. */
export const RIVER_VIEW=Object.freeze([-120.55,36.5,-118.95,37.1]);
/** On a phone the map tools cover the upper right, so the rivers sit lower. */
export const RIVER_VIEW_PHONE=Object.freeze([-120.45,36.6,-119.1,37.28]);
export const RIVER_COLORS=Object.freeze({water:'#3fa9f5',name:'#8fd0ff',limit:'#ff5d4d'});
const HOUR=3600000,DAY=24*HOUR;
/** The flood limit moves by well under 1% a week, and CDEC can post it days late. */
const LIMIT_MAX_AGE=7*DAY;
const known=Number.isFinite;
/** Full storage in acre-feet: Millerton from the Bureau of Reclamation, Pine Flat from the Army Corps of Engineers. `release` is the
 *  water let into the river; Millerton's total outflow also counts its canals, so it is never used. */
const LAKES={
 MIL:{name:'Millerton Lake',capacity:520500,release:'release',concern:'river:san-joaquin-lower',pointer:.5,small:.85},
 PNF:{name:'Pine Flat Lake',capacity:1000000,release:'outflow',concern:'river:kings-lower',pointer:.3,small:.35}};
/** Gauges that get a card, most telling first. The others stay dots. */
const GAUGES=[
 {id:'JAMC1',name:'James Bypass',place:'Kings flood channel',short:'James Bypass',pointer:.5},
 {id:'SJMC1',name:'San Joaquin River',place:'near Mendota',short:'At Mendota',pointer:.5},
 {id:'SJXC1',name:'San Joaquin River',place:'at Highway 41',short:'At Highway 41',pointer:.88},
 {id:'KREC1',name:'Kings River',place:'above Pine Flat',short:'Above Pine Flat',pointer:.12}];
const NAMES=[['San Joaquin River',[-120.02,36.795]],['Kings River',[-119.52,36.6]],['Fresno Slough',[-120.02,36.5]]];

/** @param {AbortSignal} [signal] @returns {Promise<any>} */
export async function loadRiverLines(signal,fetchImpl=fetch){
 const r=await fetchImpl(new URL('../data/river-lines.json',import.meta.url),{credentials:'omit',signal});
 if(!r.ok)throw Error('River lines unavailable');
 const doc=await r.json();
 if(doc?.type!=='FeatureCollection'||!doc.features?.some(f=>f.geometry?.type==='MultiLineString'))throw Error('River lines are invalid');
 return doc;
}
/** A reading and how it moved over about `span`, or nulls when it is old, missing or flagged. */
function reading(series,metric,now,span){
 const state=metric?reservoirMetricState(series,metric,now):null;
 if(state?.tone!=='normal')return {value:null,change:null,time:null};
 const {value,time}=state.sample,slack=metric.duration==='D'?0:HOUR;
 const before=series.samples.filter(s=>known(s.value)&&Math.abs(time-span-s.time)<=slack).at(-1);
 return {value,time,change:before?value-before.value:null};
}
/** One lake. `limit` is the storage where the space kept empty for floods begins: storage less CDEC's "above top of conservation"
 *  (sensor 200, negative while below it), both from the same report. */
export function lakeLevel(id,snapshot,settings,now=Date.now()){
 const lake=LAKES[id],station=settings?.stations?.find(s=>s.id===id),series=snapshot?.stations?.find(s=>s.id===id)?.metrics;
 if(!lake||!station||!series)return null;
 const metric=key=>station.metrics.find(m=>m.key===key),read=(key,span)=>reading(series[key],metric(key),now,span);
 const storage=read('storage',DAY),pool=read('elevation',DAY);
 const release=read(lake.release,metric(lake.release)?.duration==='D'?DAY:6*HOUR);
 const above=series.floodSpace?.lastValid,then=above&&series.storage?.samples?.find(s=>s.time===above.time&&known(s.value));
 const limit=then&&known(above.value)&&now-above.time<=LIMIT_MAX_AGE&&above.time<=now?then.value-above.value:null;
 return {id,name:lake.name,concern:lake.concern,station,storage:storage.value,time:storage.time,full:storage.value===null?null:storage.value/lake.capacity,
  limit,limitShare:limit===null?null:limit/lake.capacity,limitTime:limit===null?null:above.time,
  poolChange:pool.change,release:release.value,releaseTrend:release.change===null?null:trend(release.change,Math.max(10,Math.abs(release.value)*.05)),
  state:limit!==null&&storage.value!==null&&storage.value>=limit?'action':'quiet'};
}
const trend=(change,band)=>Math.abs(change)<band?'steady':change>0?'rising':'falling';
/** Feet, one decimal, as the cards show it. A change that would read "0.0" is steady. */
export const poolTrend=change=>change===null?'':Math.abs(change)<.05?'steady':`${change>0?'up':'down'} ${Math.abs(change).toFixed(1)} ft in a day`;
/** A river gauge in feet. A forecast that starts off the gauge's own reading (James Bypass publishes a flat placeholder) is left out. */
export function riverLevel(display,now=Date.now()){
 const level=creekLevel(display?.forecastOffset?{...display,forecast:null}:display,now),direction=display?.trend?.direction;
 const rise=level.current!==null&&level.forecast!==null&&level.forecast>=level.current+.5;
 return {...level,trend:level.current===null||!direction?'':direction==='little change'?'steady':direction,rise};
}
/** Lakes and river gauges now on hand. Missing ones are left out.
 * @param {{reservoirs:any,settings:any,gauges?:any[]}} sources */
export function riverList({reservoirs,settings,gauges=[]},now=Date.now()){
 return {lakes:Object.keys(LAKES).map(id=>lakeLevel(id,reservoirs,settings,now)).filter(Boolean),
  rivers:GAUGES.flatMap(g=>{const gauge=gauges.find(f=>f.properties?.gaugeId===g.id);return gauge?[{...g,gauge,level:riverLevel(gauge.properties.gaugeDisplay,now)}]:[];})};
}
const ft=v=>`${v.toFixed(1)} ft`.replace('-','−'),whole=v=>Math.round(v).toLocaleString('en-US'),percent=v=>`${Math.round(v*100)}%`;
const acreFeet=v=>`${(Math.round(v/100)*100).toLocaleString('en-US')} acre-ft`;
const releaseText=lake=>lake.release===null?'Release not reported':`Releasing ${whole(lake.release)} cfs${lake.releaseTrend?`, ${lake.releaseTrend}`:''}`;
/** Each lake in words, for hover and screen readers. */
export function lakeText(lake){
 return [lake.name,lake.full===null?'No current storage reading':`${percent(lake.full)} full${lake.poolChange===null?'':`, ${poolTrend(lake.poolChange)}`}`,
  lake.limitShare===null?'Flood space limit not reported':`Flood space starts at ${percent(lake.limitShare)}`,releaseText(lake)].join('\n');
}
export function riverText({name,place,level}){
 return [`${name} ${place}`,level.current===null?'No current reading':`${ft(level.current)} now${level.trend?`, ${level.trend}`:''}`,
  ...(level.rise?[`Forecast high ${ft(level.forecast)}`]:[]),level.stage===null?'No published action stage':`Action stage ${ft(level.stage)}`,
  "Level on the gauge's own scale, not water depth"].join('\n');
}
/** Everything the map draws. */
export function riverLayer(lines,sources,now=Date.now()){
 const {lakes,rivers}=riverList(sources,now);
 const cards=[...lakes.map(lake=>({type:'Feature',geometry:{type:'Point',coordinates:[lake.station.longitude,lake.station.latitude]},
   properties:{id:lake.concern,key:lake.id,name:lake.name,lake:true,hoverText:lakeText(lake),color:CREEK_COLORS[lake.state],rank:0,
    card:{kind:'lake',name:lake.name,full:lake.full,limit:lake.limitShare,change:poolTrend(lake.poolChange),release:releaseText(lake),state:lake.state,
     pointer:LAKES[lake.id].pointer,smallPointer:LAKES[lake.id].small}}})),
  ...rivers.map((river,i)=>({type:'Feature',geometry:river.gauge.geometry,
   properties:{id:river.gauge.properties.id,key:river.id,gauge:river.id,name:river.name,hoverText:riverText(river),color:stageColor(river.level),
    rank:river.level.state==='quiet'?i+1:0,card:{kind:'river',name:river.name,place:river.place,short:river.short,level:river.level,pointer:river.pointer,smallPointer:river.pointer}}}))];
 return {lines:lines.features,cards,lakes,rivers,
  labels:NAMES.map(([name,coordinates])=>({type:'Feature',geometry:{type:'Point',coordinates},properties:{name}}))};
}

/** The Rivers button's answer: a river past its stage, then a lake in its flood space, then how full the lakes are. */
export function riverAnswer({lakes,rivers}){
 const high=rivers.find(r=>r.level.state!=='quiet');
 if(high)return {state:'expected',headline:`${high.name} is high`,detail:`${high.place}: reading or forecast past its ${ft(high.level.stage)} action stage`,at:null};
 const over=lakes.find(l=>l.state!=='quiet');
 if(over)return {state:'expected',headline:`${over.name} in flood space`,detail:releaseText(over),at:null};
 const read=lakes.filter(l=>l.full!==null);
 if(!read.length)return {state:'gap',headline:'Not available',detail:'Lake levels could not be checked',at:null};
 return {state:'none',headline:read.map(l=>`${l.name.replace(' Lake','')} ${percent(l.full)} full`).join(', '),detail:read.every(l=>l.limit!==null)?'Below flood space':'Flood space limit not fully reported',at:null};
}

/** The few numbers at the top of a river's Details, or null for a place this layer does not cover. `below` is the gauge just under
 *  the dam and `rain` the 72-hour forecast, both already in the record.
 * @param {string} concern @param {{reservoirs:any,settings:any,gauges?:any[]}} sources @param {{rain?:number|null,below?:{value:number|null}|null}} [extra] */
export function riverGlance(concern,sources,{rain=null,below=null}={},now=Date.now()){
 const {lakes,rivers}=riverList(sources,now),lake=lakes.find(l=>l.concern===concern),here=rivers.filter(r=>r.gauge.properties.id===concern);
 if(!lake&&!here.length)return null;
 const rows=[];
 if(lake){
  rows.push({label:'Water stored',value:lake.full===null?'Not reported':`${percent(lake.full)} full`,note:lake.storage===null?'':acreFeet(lake.storage)});
  if(lake.limit!==null&&lake.storage!==null)rows.push({label:lake.state==='quiet'?'Room below flood space':'Into flood space by',value:acreFeet(Math.abs(lake.limit-lake.storage)),
   note:`limit reported ${new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric'}).format(lake.limitTime)}`});
  else rows.push({label:'Flood space',value:'Not reported',note:''});
  rows.push({label:'Release to the river',value:lake.release===null?'Not reported':`${whole(lake.release)} cfs`,note:lake.releaseTrend??''});
 }
 if(below)rows.push({label:'River below the dam',value:known(below.value)?`${below.value.toFixed(2)} ft`:'Not reported',note:''});
 for(const r of here)rows.push({label:`${r.name} ${r.place}`,value:r.level.current===null?'No current reading':ft(r.level.current),
  note:[r.level.trend,r.level.rise&&`forecast high ${ft(r.level.forecast)}`,r.level.stage!==null&&`action stage ${ft(r.level.stage)}`].filter(Boolean).join(' · ')});
 if(known(rain))rows.push({label:'Rain, next 3 days',value:`${rain} in`,note:'at the wettest point checked'});
 // Where no river gauge shares the record, the lake is its whole story and gives it its title.
 const title=lake&&!here.length?lake.name:null;
 return {title,headline:lake?headline(lake,!title):here.length===1&&here[0].level.current!==null?riverLine(here[0]):'',rows};
}
function headline(lake,named){
 if(lake.full===null)return `${named?lake.name+' has no':'No'} current storage reading.`;
 const moving=lake.poolChange===null?'':Math.abs(lake.poolChange)<.05?'steady':lake.poolChange>0?'rising':'falling';
 const place=lake.limit===null?`${percent(lake.full)} full`:lake.state==='quiet'?'below its flood space':'in its flood space';
 const line=[moving,place].filter(Boolean).join(', ')+'.';
 return named?`${lake.name} is ${line}`:line[0].toUpperCase()+line.slice(1);
}
const riverLine=({level})=>level.state!=='quiet'?'At or forecast past a published stage.':level.rise?`Forecast to reach ${ft(level.forecast)}.`:level.trend?`The river is ${level.trend}.`:'';

const LAKE=[330,158],LAKE_SMALL=[226,100],RIVER=[250,118],RIVER_SMALL=[210,92];
const size=(card,small)=>card.kind==='lake'?small?LAKE_SMALL:LAKE:small?RIVER_SMALL:RIVER;
/** Pixels to move a card sideways so its pointer stands on the place. */
export const riverOffset=(card,small=false)=>[size(card,small)[0]/CARD_SCALE*(.5-(small?card.smallPointer:card.pointer)),0];
/** A lake is a wide tank (white water, red mark where flood space starts); a river is its name in blue over its level in words. */
export function riverCard(card,{small=false,createCanvas=()=>document.createElement('canvas')}={}){
 const [W,B]=size(card,small),edge=card.kind==='lake'?CREEK_COLORS[card.state]:stageColor(card.level),strong=edge!==CREEK_COLORS.quiet;
 const {c,box,text}=cardFrame({W,B,pointer:small?card.smallPointer:card.pointer,edge,strong,createCanvas}),bright=strong&&card.kind==='lake'?'#ffcf94':'#fff',soft='#dbe7ec',L=small?18:20;
 if(card.kind==='lake'){
  text(card.name,L,small?34:38,small?21:23,600,soft);
  const at=small?68:80;let x=L;
  if(card.full===null)text('No reading',x,at,small?24:28,600,'#b8cad3');
  else{
   x+=text(percent(card.full),x,at,small?30:35,700,bright)+7;x+=text('full',x,at,small?20:22,600,bright)+(small?9:11);
   text(small?card.change.startsWith('up')?'rising':card.change.startsWith('down')?'falling':card.change:card.change,x,at-(small?0:1),20,500,soft);
  }
  const y=small?77:94,h=small?11:16,w=W-2*L;
  c.save();box(L,y,w,h,h/2);c.clip();c.fillStyle='#46545b';c.fillRect(L,y,w,h);if(card.full!==null){c.fillStyle='#fff';c.fillRect(L,y,w*Math.min(1,card.full),h);}c.restore();
  if(card.limit!==null){c.fillStyle=RIVER_COLORS.limit;c.fillRect(L+w*Math.min(1,card.limit)-3,y-5,6,h+10);}
  if(!small)text(card.release,L,139,20,500,'#b8cad3');
 }else{
  text(small?card.short:card.name,L,35,21,600,RIVER_COLORS.name);
  if(!small)text(card.place,L,61,19,500,'#b8cad3');
  const at=small?70:96,{current,forecast,rise,trend}=card.level;
  if(current===null)text('No current reading',L,at,19,500,'#b8cad3');
  else{let x=L+text(current.toFixed(1).replace('-','−'),L,at,29,700,bright);x+=5;x+=text('ft',x,at,20,600,bright)+10;text(rise?`${small?'then':'forecast'} ${forecast.toFixed(1)}`:trend,x,at,20,500,soft);}
 }
 return c.getImageData(0,0,W,B+26);
}
