/** The Creeks layer: rain headed for each watershed and how high its creek is forecast to get, drawn from the same records as
 *  the tables in Details. Shapes are fixed (scripts/build-creek-watersheds.py). docs/creeks-layer.md says how to read it. */
import {RANGE_MAX_AGE} from './creek-range-model.js';
import {RAIN_BANDS} from './rain-presentation.js';
import {FLOOD_COLORS} from './river-model.js';

/** All six watersheds, with room for the cards beside their gauges. */
export const CREEK_VIEW=Object.freeze([-121.03,35.93,-118.93,37.12]);
/** On a phone the map tools cover the upper right, so the creeks sit lower. */
export const CREEK_VIEW_PHONE=Object.freeze([-121.03,36.05,-118.93,37.62]);
const FILE='creek-watersheds.json';
/** Where each card sits on its pointer, so neighbours do not cover each other: 0 left, 1 right. */
const POINTER={MLPC1:.12,LTDC1:.88,LGCC1:.12,WARC1:.88,LGAC1:.12,PNEC1:.62};
/** Three-day totals need wider steps than the six-hour rain map; the colours are the same, dark blue to pale yellow. */
export const CREEK_RAIN=Object.freeze([[0,'0–<1'],[1,'1–<2'],[2,'2–<3'],[3,'3–<4'],[4,'4–<6'],[6,'6+']]
 .map(([value,label],i)=>Object.freeze({value,label,color:RAIN_BANDS[i].color})));
/** `action` and `flood` are Command's own two steps, for areas to watch and lakes. A creek or river card takes NWS's color for the stage
 *  it passes instead (`stageColor`): there orange means minor flood, so it must not stand for the action stage. */
export const CREEK_COLORS=Object.freeze({quiet:'#c9d3d8',action:'#ffb454',flood:'#ff7d6e',unknown:'#4a5a62'});
export const stageColor=level=>FLOOD_COLORS[level.passed]??CREEK_COLORS.quiet;
const NAMES={MLPC1:'Mill Creek',LTDC1:'Little Dry Creek',LGCC1:'Los Gatos Creek',WARC1:'Warthan Creek',LGAC1:'Lower Los Gatos Creek',PNEC1:'Panoche Creek'};
const FLOOD=new Set(['minor','moderate','major']);
const known=Number.isFinite;

/** @param {AbortSignal} [signal] @returns {Promise<any>} */
export async function loadCreekShapes(signal,fetchImpl=fetch){
 const r=await fetchImpl(new URL(`../data/${FILE}`,import.meta.url),{credentials:'omit',signal});
 if(!r.ok)throw Error('Watershed outlines unavailable');
 const doc=await r.json();
 if(doc?.type!=='FeatureCollection'||!doc.features?.some(f=>f.properties?.kind==='watershed'))throw Error('Watershed outlines are invalid');
 return doc;
}
export const rainColor=inches=>known(inches)?CREEK_RAIN.findLast(b=>inches>=b.value)?.color??CREEK_RAIN[0].color:CREEK_COLORS.unknown;

/** One creek's level in feet: now, the forecast high, and what about 1 in 10 model runs go above. A number that is old, missing
 *  or not a stage stays null. */
export function creekLevel(display,now=Date.now()){
 const feet=display?.units==='ft',range=display?.range&&now-display.range.cycle<=RANGE_MAX_AGE?display.range:null;
 const current=feet&&display.current&&known(display.value)?display.value:null;
 const forecast=feet&&known(display.forecast?.value)?display.forecast.value:null;
 const tenth=feet&&known(range?.stage?.tenth)?range.stage.tenth:null;
 const stages=feet?(display.thresholds||[]).filter(t=>known(t.value)):[];
 const top=Math.max(current??-Infinity,forecast??-Infinity),passed=stages.filter(t=>top>=t.value);
 return {current,forecast,
  // The main forecast can sit above that level; then the card gives the forecast alone.
  reach:tenth!==null&&(forecast===null||tenth>forecast+.05)?tenth:null,
  stage:stages[0]?.value??null,
  // The highest published stage the reading or the forecast is at or above.
  passed:passed.at(-1)?.level??null,
  state:passed.some(t=>FLOOD.has(t.level))?'flood':passed.length?'action':'quiet'};
}

/** The nearest mapped height to the snow line: a shape at 5,500 ft stands for 5,250 to 5,750 ft. */
function snowShape(shapes,id,line){
 if(!known(line))return null;
 const feet=Math.round(line/500)*500;
 if(feet<2000)return shapes.features.find(f=>f.properties.creek===id&&f.properties.kind==='watershed')?.geometry??null;
 return shapes.features.find(f=>f.properties.creek===id&&f.properties.kind==='high'&&f.properties.feet===feet)?.geometry??null;
}

/** Each creek with its level and rain, from the river records on hand. Creeks without a gauge record yet are left out. */
export function creekList(concerns,gauges,now=Date.now()){
 return Object.entries(NAMES).flatMap(([id,name])=>{
  const gauge=gauges.find(f=>f.properties?.gaugeId===id);if(!gauge)return [];
  return [{id,name,gauge,level:creekLevel(gauge.properties.gaugeDisplay,now),basin:concerns.flatMap(c=>c.basins||[]).find(b=>b.id===id)??null}];
 });
}
/** Everything the map draws, or an empty list of creeks before the river records arrive.
 * @param {any} shapes @param {any[]} concerns river records with their `basins` rows @param {any[]} gauges map features with `gaugeDisplay` */
export function creekLayer(shapes,concerns,gauges,now=Date.now()){
 const areas=[],lines=[],snow=[],labels=[],cards=[],creeks=creekList(concerns,gauges,now);
 for(const {id,name,gauge,level,basin} of creeks){
  const shape=shapes.features.find(f=>f.properties.kind==='watershed'&&f.properties.creek===id);if(!shape)continue;
  const {label}=shape.properties;
  const rain=basin?`${basin.total} of rain, next 3 days`:'No current rain forecast';
  const properties={id:gauge.properties.id,creek:id,name:`${name} watershed`,hoverText:[`${name} watershed`,rain,...(basin?[basin.snowText]:[])].join('\n')};
  areas.push({type:'Feature',geometry:shape.geometry,properties:{...properties,color:rainColor(basin?.inches)}});
  const line=shapes.features.find(f=>f.properties.creek===id&&f.properties.kind==='creek');
  if(line)lines.push({type:'Feature',geometry:line.geometry,properties:{creek:id}});
  const high=snowShape(shapes,id,basin?.snowLine);
  if(high)snow.push({type:'Feature',geometry:high,properties:{creek:id}});
  labels.push({type:'Feature',geometry:{type:'Point',coordinates:label},properties:{...properties,title:name.startsWith('Lower')?'Lower Los Gatos\nCreek watershed':`${name}\nwatershed`,amount:basin?`${basin.total} rain`:'No rain forecast',short:basin?.total??''}});
  cards.push({type:'Feature',geometry:gauge.geometry,properties:{id:gauge.properties.id,creek:id,name,hoverText:levelText(name,level),
   color:stageColor(level),rank:level.state==='quiet'?1:0,card:{name,level,pointer:POINTER[id]??.5}}});
 }
 return {areas,lines,snow,labels,cards,creeks};
}
const ft=v=>`${v.toFixed(1)} ft`.replace('-','−');
/** The card in words, for hover and screen readers. */
export function levelText(name,level){
 return [name,level.current===null?'No current reading':`${ft(level.current)} now`,level.forecast===null?'No level forecast':`Forecast high ${ft(level.forecast)}`,
  ...(level.reach===null?[]:[`Could reach ${ft(level.reach)}: about 1 in 10 CNRFC model runs go above that`]),
  level.stage===null?'No published action stage':`Action stage ${ft(level.stage)}`].join('\n');
}

/** The Creeks button's answer: a creek forecast past a published stage first, then the watershed with the most rain. */
export function creekAnswer(creeks){
 const high=creeks.filter(c=>c.level.state!=='quiet').sort((a,b)=>(b.level.state==='flood'?1:0)-(a.level.state==='flood'?1:0))[0];
 if(high){
  const now=high.level.current!==null&&high.level.stage!==null&&high.level.current>=high.level.stage;
  return {state:'expected',headline:now?`${high.name} is high`:`${high.name} to ${ft(high.level.forecast)}`,
   detail:`${now?'At or above':'Forecast past'} its ${ft(high.level.stage)} action stage`,at:null};
 }
 const wet=creeks.filter(c=>known(c.basin?.inches)).sort((a,b)=>b.basin.inches-a.basin.inches)[0];
 if(!wet)return {state:'gap',headline:'Not available',detail:'Creek forecasts could not be checked',at:null};
 return {state:wet.basin.inches>=.1?'expected':'none',headline:wet.basin.inches>=.1?`Up to ${wet.basin.total} of rain`:'Little rain expected',
  detail:wet.basin.inches>=.1?`${wet.name} watershed, next 3 days`:'All creek watersheds, next 3 days',at:null};
}

const FONT='system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
export const CARD_SCALE=2;
/** The box and pointer every level card is drawn in, `B` high with 26 more for the pointer, which is above the box when it hangs `below` its place. `text` returns the width it used. */
export function cardFrame({W,B,pointer,edge,strong=false,below=false,createCanvas=()=>document.createElement('canvas')}){
 const P=W*pointer,canvas=createCanvas();canvas.width=W;canvas.height=B+26;
 const c=canvas.getContext('2d');if(!c)throw Error('Level card rendering unavailable');
 const box=(x,y,w,h,r)=>{c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();};
 const point=()=>{c.beginPath();c.moveTo(P-12,B-2);c.lineTo(P,B+21);c.lineTo(P+12,B-2);c.closePath();};
 if(below){c.translate(0,B+26);c.scale(1,-1);}
 c.lineJoin='round';c.strokeStyle='rgba(8,14,18,.85)';c.lineWidth=8;point();c.stroke();box(5,5,W-10,B-8,13);c.stroke();
 c.fillStyle=edge;point();c.fill();
 c.fillStyle='#13232b';c.strokeStyle=edge;c.lineWidth=strong?5:3;box(5,5,W-10,B-8,13);c.fill();c.stroke();
 if(below){c.scale(1,-1);c.translate(0,-B);} // words upright again, inside the box
 c.textBaseline='alphabetic';c.textAlign='left';
 const text=(value,x,at,size,weight,color)=>{c.font=`${weight} ${size}px ${FONT}`;c.fillStyle=color;c.fillText(value,x,at);return c.measureText(value).width;};
 return {c,box,text};
}
/** Creek level card, drawn at 2x: a column of water on the left (white now, tinted to the forecast high, faint to the 1 in 10 high,
 *  yellow mark at the first published stage) and the numbers beside it. `small` leaves out the last line, for a phone at county size. */
export function creekCard({name,level,pointer},{small=false,createCanvas=()=>document.createElement('canvas')}={}){
 const W=small?212:250,B=small?88:126,H=B+26,edge=stageColor(level),{current,forecast,reach,stage}=level;
 const {c,box,text}=cardFrame({W,B,pointer,edge,strong:level.state!=='quiet',createCanvas});
 const L=17,w=small?16:20,T=18,D=B-16,values=[current,forecast,reach,stage].filter(v=>v!==null);
 const lo=Math.min(0,...values),hi=Math.max(...values,lo+1),y=v=>D-(v-lo)/(hi-lo)*(D-T);
 c.save();box(L,T,w,D-T,5);c.clip();
 c.fillStyle=edge;c.globalAlpha=.16;c.fillRect(L,T,w,D-T);
 if(reach!==null){c.globalAlpha=.3;c.fillRect(L,y(reach),w,D);}
 if(forecast!==null){c.globalAlpha=.7;c.fillRect(L,y(forecast),w,D);}
 c.globalAlpha=1;
 // A creek at the bottom of its scale still gets a sliver, so "now" is never mistaken for missing.
 if(current!==null){c.fillStyle='#fff';c.fillRect(L,Math.min(y(current),D-4),w,D);}
 c.restore();
 // The dark edge keeps the mark readable over a yellow or white column.
 if(stage!==null){c.fillStyle='#13232b';c.fillRect(L-6,y(stage)-6,w+12,12);c.fillStyle=FLOOD_COLORS.action;c.fillRect(L-6,y(stage)-3,w+12,6);}
 const X=L+w+14,room=W-X-14;
 const title=small||name.startsWith('Lower')?name.replace(/ Creek$/,''):name;let size=22;
 for(c.font=`600 ${size}px ${FONT}`;c.measureText(title).width>room&&size>15;)c.font=`600 ${--size}px ${FONT}`;
 text(title,X,35,size,600,'#dbe7ec');
 const num=v=>v.toFixed(1).replace('-','−');let x=X;
 if(forecast!==null){
  if(current!==null)x+=text(`${num(current)} →`,x,70,24,600,'#b8cad3')+8;
  x+=text(num(forecast),x,71,32,700,'#fff')+5;text('ft',x,71,21,600,'#fff');
 }else if(current!==null){x+=text(num(current),x,71,32,700,'#fff')+5;text('ft now',x,71,21,600,'#b8cad3');}
 else text('No level data',X,68,21,600,'#b8cad3');
 if(!small)text(reach!==null?`could reach ${num(reach)}`:forecast===null?'no forecast':'forecast high',X,102,20,500,'#b8cad3');
 return c.getImageData(0,0,W,H);
}
/** Pixels to move a card sideways so its pointer stands on the gauge. */
export const cardOffset=(pointer,small=false)=>[(small?212:250)/CARD_SCALE*(.5-pointer),0];
