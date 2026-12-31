/** The public information map the EOC prints for press briefings (docs/public-map.md): one 48 by 36 inch sheet, laid out in points and
 *  returned as a list of shapes and words, so the picture on screen and the printed page are always the same.
 *  It is for the public: official alerts, NOAA's rain forecast and burn scars. None of our own risk levels, and nothing about power, homes or Waze. */
import {alertAmounts,rankAlerts,worstAlert} from './alert-list.js';

export const WIDTH=3456,HEIGHT=2592;
const HEAD=310,SIDE=2500,FOOT=2392,EDGE=84,SMALL=46;
const INK='#10222b',MUTE='#4a5a62',WATER='#1f6496',RIVER='#15507b',SCAR='#7d2a04',LAND='#eceff0';
const LEFT=EDGE,TOP=HEAD+110,SPAN=2330,WEST=-120.91873,EAST=-118.36059,SOUTH=35.90691,NORTH=37.58584;
const rad=d=>d*Math.PI/180,up=lat=>Math.asinh(Math.tan(rad(lat))),K=SPAN/rad(EAST-WEST);
/** @param {number[]} p longitude and latitude @returns {[number,number]} points on the sheet, from its top left */
export const project=([lon,lat])=>[LEFT+rad(lon-WEST)*K,TOP+(up(NORTH)-up(lat))*K];
/** @param {number[]} p @returns {[number,number]} */
project.back=([x,y])=>[WEST+(x-LEFT)/K*180/Math.PI,Math.atan(Math.sinh(up(NORTH)-(y-TOP)/K))*180/Math.PI];
export const MAP={top:HEAD,right:SIDE,bottom:FOOT,metresPerPoint:6371000*Math.cos(rad(36.75))/K,
 relief:{left:LEFT,top:TOP,right:LEFT+SPAN,bottom:project([WEST,SOUTH])[1]}};

/** A ring cut to a rectangle. @param {number[][]} ring @param {number[]} box left, top, right, bottom */
export function clipRing(ring,box){
 let out=ring;
 for(const [axis,limit,sign] of [[0,box[0],1],[0,box[2],-1],[1,box[1],1],[1,box[3],-1]]){
  const from=out;out=[];
  for(let i=0;i<from.length;i++){
   const a=from[(i+from.length-1)%from.length],b=from[i],ina=(a[axis]-limit)*sign>=0,inb=(b[axis]-limit)*sign>=0;
   if(ina!==inb){const t=(limit-a[axis])/(b[axis]-a[axis]);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
   if(inb)out.push(b);
  }
 }
 return out;
}
const inside=([x,y],rings)=>{let hit=false;for(const r of rings)for(let i=0,j=r.length-1;i<r.length;j=i++)if((r[i][1]>y)!==(r[j][1]>y)&&x<(r[j][0]-r[i][0])*(y-r[i][1])/(r[j][1]-r[i][1])+r[i][0])hit=!hit;return hit;};
const polygons=g=>g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
const thin=(ring,step=1.5)=>{const out=[];for(const p of ring){const q=project(p),l=out.at(-1);if(!l||Math.hypot(q[0]-l[0],q[1]-l[1])>=step)out.push(q);}return out;};
const area=r=>Math.abs(r.reduce((s,p,i)=>{const q=r[(i+1)%r.length];return s+p[0]*q[1]-q[0]*p[1];},0)/2);

/* ---- NOAA's three-day rain forecast */
const RAIN='https://mapservices.weather.noaa.gov/vector/rest/services/precip/wpc_qpf/MapServer/9/query',utc=t=>Date.parse(String(t).replace(' ','T')+'Z');
/** NOAA WPC forecast rain for the next three days, as areas. Throws when it cannot be read or is out of date.
 *  @returns {Promise<{start:number,end:number,issued:number,areas:{inches:number,rings:number[][][]}[]}>} */
export async function loadRain(signal=AbortSignal.timeout(45000),now=Date.now(),fetchImpl=fetch){
 const query=new URLSearchParams({where:'1=1',geometry:'-121.1,35.75,-118.2,37.7',geometryType:'esriGeometryEnvelope',inSR:'4326',outSR:'4326',outFields:'qpf,issue_time,start_time,end_time',maxAllowableOffset:'0.004',geometryPrecision:'4',f:'geojson'});
 for(let tries=0;;tries++)try{
  const r=await fetchImpl(`${RAIN}?${query}`,{credentials:'omit',cache:'no-store',signal});
  if(!r.ok)throw Error(`Rain forecast HTTP ${r.status}`);
  return readRain(await r.json(),now);
 }catch(error){if(tries===2||signal.aborted)throw error;await new Promise(done=>setTimeout(done,900*(tries+1)));}
}
export function readRain(data,now=Date.now()){
 if(!Array.isArray(data?.features))throw Error('The rain forecast was not readable.');
 const box=[LEFT-40,TOP-40,LEFT+SPAN+40,MAP.relief.bottom+40],first=data.features[0]?.properties;
 // No area here at all means the service answered without a forecast, not that no rain is coming: its lowest class is a trace.
 if(!first)throw Error('The rain forecast held nothing for this area.');
 const start=utc(first.start_time),end=utc(first.end_time),issued=utc(first.issue_time);
 if(![start,end,issued].every(Number.isFinite)||end<=now)throw Error('The rain forecast is out of date.');
 const areas=data.features.map(f=>({inches:Number(f.properties.qpf),rings:polygons(f.geometry).flat().map(r=>clipRing(r.map(project),box)).filter(r=>r.length>2)}))
  .filter(a=>Number.isFinite(a.inches)&&a.rings.length).sort((a,b)=>a.inches-b.inches);
 return {start,end,issued,areas};
}

/* ---- Words */
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'}),day=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'long'}),
 date=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'long',day:'numeric'}),whole=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'long',month:'long',day:'numeric',year:'numeric'});
const hour=t=>clock.format(t).replace(':00','').replace(/\u202f/g,' '),at=(t,now)=>`${hour(t)} ${Math.abs(t-now)<6*86400000?day.format(t):date.format(t)}`;
const FAMILIES=[
 {id:'snow',match:/blizzard|winter|snow|ice storm|avalanche|freez|frost|cold/i,color:'#5d1f92',fill:'#dccdf0'},
 {id:'flood',match:/flood|hydrologic/i,color:'#15507b'},
 {id:'wind',match:/wind|dust|tornado|thunderstorm|severe weather/i,color:'#0b5d4e'},
 {id:'heat',match:/heat|red flag|fire/i,color:'#9b1c1c'},
 {id:'other',match:/./,color:'#3b4a52'}];
/** The public alert symbols kept in assets/print-map, from the NAPSG Foundation. */
export const SYMBOLS=['blizzard-warning','winter-storm-warning','winter-storm-watch','snow-squall-warning','ice-storm-warning','avalanche-warning','avalanche-watch','flood-warning','flood-watch','flood-statement','flash-flood-warning','flash-flood-watch','flash-flood-statement',
 'high-wind-warning','high-wind-watch','extreme-wind-warning','dust-storm-warning','severe-thunderstorm-warning','severe-thunderstorm-watch','severe-weather-statement','tornado-warning','tornado-watch','extreme-heat-warning','extreme-heat-watch','fire-warning','evacuate-immediately-warning'];
const symbolOf=name=>{const id=name.toLowerCase().replace('evacuation immediate','evacuate immediately warning').replace(/ /g,'-');return SYMBOLS.includes(id)?id:null;};
/** NWS zones as the places people know. The first zones in each list make up the place; the others only touch the county's edge. */
const PLACES=[['the high Sierra',['CAZ326','CAZ327','CAZ328','CAZ329'],[]],['the lower Sierra',['CAZ320'],['CAZ325']],['the foothills',['CAZ319'],[]],
 ['the Valley',['CAZ304','CAZ305','CAZ306','CAZ307'],['CAZ301','CAZ302','CAZ311','CAZ312']],['the west side hills',['CAZ300'],['CAZ308']]];
const list=words=>words.length<3?words.join(' and '):`${words.slice(0,-1).join(', ')} and ${words.at(-1)}`;
const upper=t=>t&&t[0].toUpperCase()+t.slice(1);
function placeWords(zones){
 return list(PLACES.map(([name,core,edge])=>core.every(z=>zones.includes(z))?name:[...core,...edge].some(z=>zones.includes(z))?`parts of ${name}`:null).filter(Boolean));
}
const CITIES=[['Fresno',-119.7871,36.7378,'ul',118],['Clovis',-119.703,36.825,'ur'],['Sanger',-119.556,36.708,'ur'],['Fowler',-119.678,36.6305,'l'],['Parlier',-119.527,36.6116,'ur'],['Reedley',-119.4504,36.5963,'dr'],
 ['Orange Cove',-119.3137,36.6244,'r'],['Selma',-119.612,36.5708,'l'],['Kingsburg',-119.554,36.5138,'dr'],['Kerman',-120.06,36.7236,'dl'],['San Joaquin',-120.189,36.6066,'dl'],['Mendota',-120.3816,36.7536,'dl'],['Firebaugh',-120.456,36.8588,'dl'],
 ['Huron',-120.1029,36.2027,'ul'],['Coalinga',-120.3602,36.1397,'l'],['Shaver Lake',-119.318,37.105,'r'],['Auberry',-119.4854,37.0808,'dl']];
const HEADLINES={'Flood Watch':()=>'Flooding possible','Flash Flood Watch':()=>'Flash flooding possible','Flash Flood Warning':w=>`Flash Flood Warning${w}`,'Blizzard Warning':w=>`Blizzard${w}`,'Winter Storm Warning':w=>`Heavy snow${w}`,
 'Winter Storm Watch':w=>`Heavy snow possible${w}`,'High Wind Warning':w=>`Damaging wind${w}`,'High Wind Watch':w=>`Damaging wind possible${w}`,'Wind Advisory':w=>`Strong wind${w}`,'Dense Fog Advisory':w=>`Dense fog${w}`};
const MEANS={'Flood Watch':'Creeks, streams and low roads could flood.','Flash Flood Watch':'Water could rise fast in creeks, canyons and low roads.','Flash Flood Warning':'Flash flooding is happening or about to happen.','Flood Warning':'Flooding is happening or about to happen.'};
const feet=value=>value.toLowerCase().replace(/ 1 ft$/,' 1 foot').replace(/ ft$/,' feet').replace(/ in$/,' inches');
const sentence=text=>{const s=String(text??'').replace(/\s+/g,' ').trim().match(/^.*?[.!?](?=\s+[A-Z]|$)/)?.[0]??'';return s.length<=130?s:'';};
/** One entry for each kind of alert, the most serious first. @param {any[]} concerns @param {any} base print-map.json @param {(p:number[][][][])=>number[][][][]} union */
function kinds(concerns,base,union,now){
 const live=rankAlerts(concerns.filter(c=>c.kind==='alert'&&!(c.alertTiming?.end<=now)),now),groups=new Map(),cells=[];
 for(const c of live)groups.set(c.name,[...(groups.get(c.name)??[]),c]);
 const names=[];for(let left=live;left.length;){const worst=worstAlert(left);names.push(worst.name);left=left.filter(c=>c.name!==worst.name);}
 for(let x=LEFT;x<LEFT+SPAN;x+=34)for(let y=TOP;y<MAP.relief.bottom;y+=34)if(inside([x,y],base.county))cells.push([x,y]);
 const used={};
 const out=names.map(name=>{
  const alerts=groups.get(name),raw=alerts.flatMap(c=>c.features??[]).flatMap(f=>polygons(f.geometry)),family=FAMILIES.find(f=>f.match.test(name));
  let joined=raw;try{joined=union(raw);}catch{/* drawn one by one */}
  // The gaps left between neighbouring zones are drawing error, not places without an alert.
  const shapes=joined.map(p=>p.map(r=>thin(r)).filter((r,i)=>r.length>2&&(!i||area(r)>400))).filter(p=>p.length&&area(p[0])>30);
  const turn=used[family.id]=(used[family.id]??-1)+1;
  return {name,alerts,shapes,family,dash:turn?[60,24+turn*14]:null,filled:family.id==='snow'&&/Warning$/.test(name),symbol:symbolOf(name),in:cells.map(c=>shapes.some(p=>inside(c,p))),reach:shapes.length?'':'none',where:'',when:'',text:''};
 });
 const share=test=>{let all=0,yes=0;cells.forEach((_,i)=>{const v=test(i);if(v!==null){all++;if(v)yes++;}});return all?yes/all:0;};
 for(const k of out){
  if(!k.reach)k.reach=share(i=>k.in[i])>=.95?'all':'';
  if(!k.reach&&out.some(o=>o!==k&&!o.reach)){
   const others=out.filter(o=>o!==k&&o.reach!=='all'&&o.reach!=='rest');
   if(share(i=>others.some(o=>o.in[i])?null:k.in[i])>=.95&&share(i=>k.in[i])>=.5)k.reach='rest';
  }
  const zones=k.alerts.flatMap(c=>c.ownOutline?[]:c.alertZones??[]),own=k.alerts.filter(c=>c.ownOutline||!(c.alertZones??[]).length);
  const near=own.length?CITIES.filter(([,lon,lat])=>k.shapes.some(p=>inside(project([lon,lat]),p))).map(c=>c[0]):[];
  const words=[placeWords(zones),near.length?`near ${list(near.slice(0,4))}`:''].filter(Boolean).join(', ');
  k.where=k.reach==='all'?'all of the county':k.reach==='rest'?'rest of the county':words||String(k.alerts[0].alertArea||'').split(';')[0].trim()||'area not supplied';
  const starts=k.alerts.map(c=>c.alertTiming?.start??null),ends=k.alerts.map(c=>c.alertTiming?.end??null),first=Math.min(...starts.map(s=>s??now)),ahead=starts.every(s=>s>now);
  const [soon,late]=[Math.min(...ends),Math.max(...ends)],open=ends.some(e=>e===null);
  k.when=open?(ahead?`From ${at(first,now)}, no end time given`:'In effect, no end time given'):soon!==late?`Ends ${at(soon,now)} to ${at(late,now)}, by area`:ahead?`${at(first,now)} to ${at(late,now)}`:`Until ${at(late,now)}`;
  const amounts=[];for(const c of k.alerts)for(const a of alertAmounts(c)){const same=amounts.findIndex(b=>b.label===a.label);if(same<0)amounts.push(a);else if(a.number>amounts[same].number)amounts[same]=a;}
  k.snow=amounts.find(a=>a.label==='Snow')??null;
  const say=a=>a.label==='Snow'?`${feet(a.value)} of snow`:`gusts ${a.value.toLowerCase()}`,shared=amounts.length>1&&amounts[0].where&&amounts.every(a=>a.where===amounts[0].where)?amounts[0].where:'';
  k.text=amounts.length?shared?`${upper(shared)}: ${amounts.map(say).join(', ')}.`:amounts.map(a=>`${upper(say(a))}${a.where?` ${a.where}`:''}.`).join(' '):MEANS[k.name]??sentence(k.alerts[0].guidance?.what);
 }
 return out;
}
/** @param {{name:string,family:any}[]} found @param {boolean} scars */
function advice(found,scars){
 const has=re=>found.some(k=>re.test(k.name)),of=id=>found.some(k=>k.family.id===id),out=[];
 if(has(/evacuat|shelter|civil|law enforcement/i))out.push('Follow the orders you are given.');
 if(has(/tornado warning/i))out.push('Take shelter in an inside room now.');
 if(of('flood')){out.push('Never cross a flooded road.');if(scars)out.push('Near a burn scar, be ready to leave.');}
 if(has(/blizzard/i))out.push('Travel in the mountains only in an emergency.');else if(of('snow')&&has(/winter|snow|ice/i))out.push('Carry chains, food and water in the mountains.');
 if(has(/thunder/i))out.push('When you hear thunder, go indoors.');
 if(of('wind'))out.push('Stay away from downed power lines.');
 if(has(/fog/i))out.push('In fog, slow down and leave more space.');
 if(has(/heat/i))out.push('Drink water and stay somewhere cool.');
 return out.length?out.slice(0,3):['Check for updates often.'];
}
/** What the sheet starts with, for a person to read over and change.
 *  @param {{concerns:any[],base:any,union:(p:any)=>any,alertsMissing?:boolean,scars?:any[]}} input */
export function publicMapFacts({concerns,base,union,alertsMissing=false,scars=[]},now=Date.now()){
 const found=alertsMissing?[]:kinds(concerns,base,union,now),place=k=>k.reach==='all'?'':k.reach==='rest'?'':/^(?:the|parts of) [^,]+$/.test(k.where)&&!/ and /.test(k.where)?` in ${k.where}`:'';
 const headline=alertsMissing?'NWS alerts could not be checked':found.length?found.slice(0,2).map(k=>`${HEADLINES[k.name]?.(place(k))??k.name}.`).join(' '):'No weather alerts right now';
 return {found,spots:/** @type {Map<string,number[]|null>} */(new Map()),now,alertsMissing,scars,headline,cards:found.slice(0,2).map(k=>({name:k.name,text:k.text})),advice:advice(found,scars.length>0)};
}
/** The alerts a sheet was made from. When this changes, the sheet is out of date. */
export const alertsKey=(concerns,now=Date.now())=>concerns.filter(c=>c.kind==='alert'&&!(c.alertTiming?.end<=now)).map(c=>[c.id,c.revision??c.alertEvent?.issued,c.features?.length??0].join()).sort().join('|');

/* ---- The sheet */
/** More kinds than this would fill the map with lines, so the rest are only named beside it. */
const KINDS=4;
const RAMP=['#eef6fb','#cfe5f3','#a3cde8','#74b0d9'];
const steps=most=>most<1.5?[0,.25,.5,1]:most<6?[0,1,2,3]:[0,2,4,6];
const CODE=['1111111000011111111101011100001111111','1000001011100000011101000100101000001','1011101010010000000111101011101011101','1011101010010111010101001100001011101','1011101001010001101110010000101011101','1000001001110110001011100100101000001','1111111010101010101010101010101111111','0000000011000101100011001000100000000','1000001011101100001011111111011001110','0110010010010110010010100111000110110','0001111010010110010011011111111100111','0000000111100111100000110000110101001','1110011111101100100110100000101001001','0011000101111010110110010001110101010','0011001010100111110001001111010111011','1011110111010011011110000001100101111','0010111101100110100001001111011110111','0100010110001110001011101101110101110','1001101011011011010010011001001001001','0110100101110000000110001010110111001','1011001010100001010110100111111011100','1000010010000011100001110011010010100','0110101111100011101010101011011111011','1101010001101011000111010011101111000','0110101011000001111001001001101100011','1110010111010100100000001000110101100','1010101101000000011010100101111110111','1001100011010111001010001000010010101','1001111001000100110000111110111111101','0000000011110001111100010100100010010','1111111000001001000111110000101010001','1000001000000110111110100001100010000','1011101001110011100001000111111110111','1011101001110010101001010110001001001','1011101000100001111100100110100000011','1000001000010010000110111010100011001','1111111011111001100000010001101101101'];
const PHONES=[['Emergency','911'],['State highways','511'],['County roads','(559) 600-4240'],['After hours, holidays','(559) 600-3111']];
const INTERSTATE=curve([-.95,-.55],[[-.6,-.42,-.3,-.5,0,-.8],[.3,-.5,.6,-.42,.95,-.55],[1.2,.15,.7,.75,0,1.05],[-.7,.75,-1.2,.15,-.95,-.55]]);
const STATE=curve([0,-1],[[.2,-.8,.75,-.85,.92,-.45],[1.1,.05,.8,.65,0,1.05],[-.8,.65,-1.1,.05,-.92,-.45],[-.75,-.85,-.2,-.8,0,-1]]);
function curve(from,parts){
 const out=[from];let p=from;
 for(const [a,b,c,d,e,f] of parts){for(let i=1;i<=10;i++){const t=i/10,u=1-t;out.push([0,1].map(k=>u**3*p[k]+3*u*u*t*[a,b][k]+3*u*t*t*[c,d][k]+t**3*[e,f][k]));}p=[e,f];}
 return out;
}
/** @typedef {{type:'path',rings:number[][][],close:boolean,fill?:string,stroke?:string,width?:number,dash?:number[]|null}|{type:'text',text:string,x:number,y:number,size:number,weight:string,color:string,halo?:string}
 *  |{type:'image',name:string,x:number,y:number,width:number,height:number,multiply?:boolean}|{type:'clip',rings:number[][][]}|{type:'restore'}} Op */
/** Lays the sheet out.
 *  @param {{facts:ReturnType<typeof publicMapFacts>,words:{headline:string,cards:{name:string,text:string}[],advice:string[],prepared:string,approved:string,incident:string},rain:Awaited<ReturnType<typeof loadRain>>|null,base:any,
 *   draft:boolean,measure:(text:string,size:number,weight:string)=>number,clean?:(text:string)=>string}} input
 *  @returns {{ops:Op[],problems:string[],overlaps:string[]}} */
export function publicMapSheet({facts,words,rain,base,draft,measure,clean=t=>t}){
 const {found,now,scars}=facts,mapped=found.slice(0,KINDS),/** @type {Op[]} */ops=[],/** @type {string[]} */problems=[],/** @type {string[]} */overlaps=[],taken=[];
 const width=(t,size,weight='600')=>measure(clean(t),size,weight);
 const path=(rings,style,close=true)=>{if(rings.length)ops.push({type:'path',rings,close,...style});};
 const rect=(x,y,w,h,style)=>path([[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]],style);
 const text=(t,x,y,size,{weight='600',color=INK,align='start',halo=undefined}={})=>{t=clean(t);if(t)ops.push({type:'text',text:t,x:align==='start'?x:x-width(t,size,weight)/(align==='middle'?2:1),y,size,weight,color,halo});};
 const image=(name,x,y,size)=>ops.push({type:'image',name,x,y,width:size,height:size});
 const clear=(b,pad=4)=>!taken.some(({box:q})=>b[0]-pad<q[2]&&b[2]+pad>q[0]&&b[1]-pad<q[3]&&b[3]+pad>q[1]);
 const claim=(name,b,pad=0)=>{for(const {name:other,box:q} of taken)if(b[0]-pad<q[2]&&b[2]+pad>q[0]&&b[1]-pad<q[3]&&b[3]+pad>q[1])overlaps.push(`${name} / ${other}`);taken.push({name,box:b});};
 const frame=[[[0,HEAD],[SIDE,HEAD],[SIDE,FOOT],[0,FOOT]]];

 // Map
 rect(0,0,WIDTH,HEIGHT,{fill:'#ffffff'});ops.push({type:'clip',rings:frame});rect(0,HEAD,SIDE,FOOT-HEAD,{fill:LAND});
 path(base.neighbors,{stroke:'#b3bec3',width:4});path(base.freeways,{stroke:'#ffffff',width:12},false);path(base.freeways,{stroke:'#bcc6ca',width:7},false);
 ops.push({type:'clip',rings:base.county});path(base.county,{fill:rain?RAMP[0]:'#ffffff'});
 let limits=steps(0);
 if(rain){
  const deep=rain.areas.filter(a=>a.rings.some(r=>r.some(p=>inside(p,base.county)))||base.county[0].some((p,i)=>i%40===0&&inside(p,a.rings)));limits=steps(Math.max(0,...deep.map(a=>a.inches)));
  for(const a of rain.areas){const fill=RAMP[limits.findLastIndex(v=>a.inches>=v)];path(a.rings,{fill,stroke:fill,width:1.5});}
 }
 for(const k of mapped)if(k.filled)for(const p of k.shapes)path(p,{fill:k.family.fill});
 ops.push({type:'image',name:'relief',x:MAP.relief.left,y:MAP.relief.top,width:SPAN,height:MAP.relief.bottom-MAP.relief.top,multiply:true});
 for(const p of base.lakes)path(p,{fill:WATER});
 path(base.rivers,{stroke:WATER,width:7},false);
 // The most serious alert is drawn last, on top. Half of each line falls outside its area or the county and half inside.
 for(const k of [...mapped].reverse())if(!k.reach)for(const p of k.shapes)path(p,{stroke:k.family.color,width:22,dash:k.dash});
 for(const [rings,w] of [[base.streets,5],[base.highways,9],[base.freeways,14]]){path(rings,{stroke:'#ffffff',width:w+9},false);path(rings,{stroke:w===5?'#8b9498':'#5a6266',width:w},false);}
 ops.push({type:'restore'});
 const burned=scars.map(s=>({name:s.name,rings:polygons(s.outline).flat().map(r=>thin(r,3)).filter(r=>r.length>2)}));
 for(const s of burned)path(s.rings,{fill:'#e8762c',stroke:'#8a2f05',width:6});
 path(base.county,{stroke:INK,width:11});

 // Labels that never move, then the alerts wherever there is room left
 const shield=(ref,lon,lat,interstate=false)=>{
  let best=/** @type {any} */(null);const q=project([lon,lat]);
  for(const r of [...base.freeways,...base.highways])for(let i=1;i<r.length;i++){const [a,b]=[r[i-1],r[i]],l=(b[0]-a[0])**2+(b[1]-a[1])**2,t=l?Math.max(0,Math.min(1,((q[0]-a[0])*(b[0]-a[0])+(q[1]-a[1])*(b[1]-a[1]))/l)):0,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],d=Math.hypot(p[0]-q[0],p[1]-q[1]);if(!best||d<best.d)best={d,p};}
  const [x,y]=best?.d<160?best.p:q,rx=interstate?46:ref.length<3?46:54,ry=interstate?46:48,scaled=shape=>shape.map(([a,b])=>[x+a*rx,y+b*ry]);
  path([scaled(interstate?INTERSTATE:STATE)],{fill:interstate?'#1f4f9e':'#1d6b43',stroke:'#ffffff',width:6});
  if(interstate)path([scaled([[-.95,-.55],[-.5,-.47],[0,-.8],[.5,-.47],[.95,-.55],[1.02,-.25],[-1.02,-.25]])],{fill:'#b3262e'});
  text(ref,x,y+(interstate?26:17),52,{weight:'700',color:'#ffffff',align:'middle'});claim('Highway '+ref,[x-rx,y-48,x+rx,y+50]);
 };
 const places=CITIES.map(([name,lon,lat,side,size=60])=>{
  const [x,y]=project([lon,lat]),big=size>60,r=big?24:13,gap=big?14:9,weight=big?'700':'600',tw=width(name,size,weight),cap=size*.66;
  const left=side.endsWith('r')?x+r+gap:x-r-gap-tw,base=side[0]==='u'?y-r*.4-gap*.6:side[0]==='d'?y+cap+r*.3+gap*.7:y+cap/2;
  claim(name,[left,base-cap,left+tw,base+size*.16]);return {name,x,y,left,base,size,weight,r};
 });
 for(const p of places)taken.push({name:p.name+' dot',box:[p.x-p.r,p.y-p.r,p.x+p.r,p.y+p.r]});
 const roads=[['5',-120.757,36.712,true],['5',-120.13,36.02,true],['99',-120.17,37.08],['99',-119.47,36.405],['41',-119.79,36.5],['180',-119.17,36.74],['168',-119.5,36.98],['33',-120.39,36.47],['198',-120.02,36.26]];
 for(const [ref,lon,lat,interstate] of roads)shield(ref,lon,lat,interstate);
 for(const p of places)path([Array.from({length:40},(_,i)=>[p.x+p.r*Math.cos(i*Math.PI/20),p.y+p.r*Math.sin(i*Math.PI/20)])],{fill:INK,stroke:'#ffffff',width:6});
 for(const p of places)text(p.name,p.left,p.base,p.size,{weight:p.weight,halo:'#ffffff'});
 const lines=(rows,x,y,size,{weight='600',color=INK,align='start',halo='#ffffff',lead=1}={})=>rows.forEach((row,i)=>{
  const w=width(row,size,weight),from=align==='start'?x:align==='middle'?x-w/2:x-w,line=y+i*size*lead;text(row,x,line,size,{weight,color,align,halo});claim(row,[from,line-size*.66,from+w,line+size*.05]);
 });
 const spaced=(t,lon,lat)=>{const size=50,gap=8,w=[...t].reduce((s,c)=>s+width(c,size)+gap,-gap);let [x,y]=project([lon,lat]);x-=w/2;claim(t,[x,y-size*.66,x+w,y]);for(const c of t){text(c,x,y,size,{color:'#66757c'});x+=width(c,size)+gap;}};
 spaced('MADERA COUNTY',-119.93,37.24);spaced('KINGS COUNTY',-119.93,35.945);spaced('TULARE COUNTY',-118.655,36.66);
 lines(['Kings River'],1475,1317,50,{weight:'600-italic',color:RIVER});lines(['San Joaquin River'],611,1175,50,{weight:'600-italic',color:RIVER,align:'middle',halo:LAND});
 const flooding=found.some(k=>k.family.id==='flood'),known=new Set();
 const spot=(ids,rows,lon,lat,align,halo,slide)=>{
  if(!ids.every(id=>scars.some(s=>s.id.includes(id))))return;
  for(const s of scars)if(ids.some(id=>s.id.includes(id)))known.add(s.name);
  const [x,y]=project([lon,lat]);lines(rows,x,y,60,{weight:'700',color:SCAR,align,halo});
  if(flooding)symbol('landslide',slide[0],slide[1],slide[2]);
 };
 const symbol=(name,x,y,size)=>{image(name,x-size/2,y-size/2,size);claim('symbol '+name,[x-size/2,y-size*.42,x+size/2,y+size*.42]);};
 spot(['garnet','basin'],['Garnet and Basin','burn scars'],-118.97,36.9,'start','#ffffff',[1755,1137,96]);spot(['salt'],['Salt','burn scar'],-120.4,35.93,'end',LAND,[609,2200,84]);
 for(const s of burned)if(!known.has(s.name)&&s.rings.length){const p=s.rings.flat(),x=(Math.min(...p.map(q=>q[0]))+Math.max(...p.map(q=>q[0])))/2;lines([s.name],x,Math.max(...p.map(q=>q[1]))+62,60,{weight:'700',color:SCAR,align:'middle'});}

 // Legend, in the corner of the map outside the county
 const rows=mapped.length+(burned.length?1:0),pitch=rows>4?62:76,LX=1470,LW=1000,LH=(rain?318:180)+rows*pitch,LY=FOOT-14-LH;
 taken.push({name:'legend',box:[LX,LY,LX+LW,FOOT]});
 const legend=()=>{
  rect(LX,LY,LW,LH,{fill:'#ffffff'});
  if(rain){
   text('Rain expected, in inches',LX+40,LY+78,62,{weight:'700'});text(`Total, ${at(rain.start,now)} to ${at(rain.end,now)}`,LX+40,LY+136,50,{weight:'400'});
   const w=(LW-80)/4,part=v=>v===.25?'¼':v===.5?'½':v,name=(v,i)=>i===0?`Under ${part(limits[1])}`:i===3?`${v} or more`:`${part(v)} to ${part(limits[i+1])}`;
   limits.forEach((v,i)=>{rect(LX+40+i*w,LY+164,w-8,62,{fill:RAMP[i],stroke:'#5f7681',width:3});text(name(v,i),LX+40+i*w+w/2-4,LY+280,50,{align:'middle'});});
  }else{text('Rain forecast not shown',LX+40,LY+78,62,{weight:'700'});text('It could not be loaded.',LX+40,LY+136,50,{weight:'400'});}
  let y=LY+(rain?318:180);
  const row=(style,icon,words)=>{const mark=pitch>70?88:70;if(style)rect(LX+49,y+5,76,pitch>70?46:40,style);if(icon)image(icon,LX+184-mark/2,y+26-mark/2,mark);let size=pitch>70?50:SMALL;while(size>42&&width(words,size)>LW-262)size--;
   while(width(words,size)>LW-262)words=words.replace(/\s*\S+$/,'');text(words,LX+244,y+26+size*.33,size);y+=pitch;};
  for(const k of mapped)row(k.reach?null:{fill:k.filled?k.family.fill:'#ffffff',stroke:k.family.color,width:10,dash:k.dash&&[18,10]},k.symbol,
   k.reach?`${k.name}: ${k.where}`:k.filled&&rain?`${k.name} (rain not shown)`:k.name);
  if(burned.length)row({fill:'#e8762c',stroke:'#8a2f05',width:6},flooding?'landslide':null,flooding?'Burn scar, mudslides possible':'Burn scar');
 };
 // North, scale, latitude and longitude, and where the county is
 const cal=base.california.flat(),cx=Math.min(...cal.map(p=>p[0])),cy=Math.max(...cal.map(p=>up(p[1]))),k=360/(cy-Math.min(...cal.map(p=>up(p[1])))),IX=120,IY=430,small=r=>r.map(([lon,lat])=>[IX+rad(lon-cx)*k,IY+(cy-up(lat))*k]);
 path(base.california.map(small),{fill:'#ffffff',stroke:'#66757c',width:5});path(base.fresno.map(small),{fill:'#c0392b',stroke:'#7d1b10',width:4});text('California',IX+215,IY+60,SMALL,{color:MUTE});
 path([[[640,IY+20],[686,IY+210],[640,IY+178]]],{fill:INK});path([[[640,IY+20],[594,IY+210],[640,IY+178]]],{fill:'#ffffff',stroke:INK,width:6});text('N',640,IY+270,76,{weight:'900',align:'middle'});
 const mile=1609.344/MAP.metresPerPoint,sy=IY+470;rect(IX,sy,10*mile,20,{fill:INK});rect(IX+10*mile,sy,10*mile,20,{fill:'#ffffff',stroke:INK,width:4});
 for(const v of [0,10,20])text(v===20?'20 miles':String(v),IX+v*mile-(v?12:0),sy-16,SMALL);
 taken.push({name:'locator',box:[0,HEAD,760,sy+30]});
 for(const lat of [37,36.5,36]){const y=project([-120,lat])[1];rect(0,y-3,44,6,{fill:INK});text(`${lat}° N`,54,y+15,SMALL,{weight:'400',color:MUTE,halo:LAND});}
 for(const lon of [120.5,120,119.5,119,118.5]){const x=project([-lon,36])[0];rect(x-3,HEAD,6,34,{fill:INK});text(`${lon}° W`,x,HEAD+78,SMALL,{weight:'400',color:MUTE,align:'middle'});}
 const free=(b,k)=>clear(b)&&[0,.25,.5,.75,1].every(u=>[0,.5,1].every(v=>{const p=[b[0]+(b[2]-b[0])*u,b[1]+(b[3]-b[1])*v];return inside(p,base.county)&&k.shapes.some(s=>inside(p,s))&&!burned.some(s=>inside(p,s.rings));}));
 const put=(k,rows,icon)=>{ // rows: [text, size, weight]
  const w=Math.max(icon,...rows.map(([t,s,g])=>width(t,s,g))),h=icon+rows.reduce((s,r)=>s+r[1]*.98,0),middle=k.shapes.flat(2);
  if(!middle.length)return false;
  // Typing in the window lays the sheet out again, and the search for room is the slow part: its answer only depends on the alerts.
  const key=`${k.name}/${Math.round(w)}/${Math.round(h)}`;
  if(!facts.spots.has(key)){
   const cells=[];for(let x=LEFT;x<LEFT+SPAN;x+=26)for(let y=TOP;y<MAP.relief.bottom;y+=26)if(free([x-14,y-10,x+w+14,y+h+12],k))cells.push([x,y]);
   const mean=[0,1].map(i=>cells.reduce((s,c)=>s+c[i],0)/cells.length);
   facts.spots.set(key,cells.length?cells.reduce((a,b)=>Math.hypot(b[0]-mean[0],b[1]-mean[1])<Math.hypot(a[0]-mean[0],a[1]-mean[1])?b:a):null);
  }
  const at=facts.spots.get(key);if(!at)return false;
  const [x,y]=at;
  if(icon)image(k.symbol,x+w/2-icon/2,y,icon);
  let line=y+icon;for(const [t,s,g] of rows){line+=s*.98;text(t,x+w/2,line-s*.26,s,{weight:g,color:k.family.color,align:'middle',halo:'#ffffff'});}
  taken.push({name:k.name,box:[x,y,x+w,y+h]});return true;
 };
 for(const k of mapped){
  if(k.reach){if(k.symbol)put(k,[],130)||put(k,[],96);continue;}
  const parts=k.name.split(' '),half=Math.ceil(parts.length/2),split=[parts.slice(0,half).join(' '),parts.slice(half).join(' ')].filter(Boolean);
  const snow=k.snow?[upper(feet(k.snow.value)),...(/^above /.test(k.snow.where??'')?['of snow above',k.snow.where.slice(6)]:['of snow'])]:[];
  let done=false;
  for(const [extra,icon] of [[snow,k.symbol?130:0],[snow,0],[[],0]]){for(const size of [104,88,72,60])if(done=put(k,[...split.map(t=>[t,size,'900']),...extra.map(t=>[t,Math.max(SMALL,size*.58),'700'])],icon))break;if(done)break;}
  // Too small an area for words: the legend still says what the outline means.
  if(!done&&k.symbol)put(k,[],96);
 }
 legend();ops.push({type:'restore'});

 // Foot
 rect(0,FOOT,WIDTH,HEIGHT-FOOT,{fill:'#ffffff'});rect(0,FOOT-2,WIDTH,5,{fill:INK});
 const wrap=(t,size,weight,room)=>{const out=[];let line='';for(const word of clean(t).split(/\s+/).filter(Boolean)){const next=line?`${line} ${word}`:word;if(line&&width(next,size,weight)>room){out.push(line);line=word;}else line=next;}return line?[...out,line]:out;};
 const who=[['Prepared by',words.prepared,'EOC to add'],['Approved by',words.approved,'EOC to add'],['Incident name and number',words.incident,'EOC to add']].map(([label,value,none])=>`${label}: ${value.trim()||`[${none}]`}`).join('      ');
 const issued=[...new Set(found.flatMap(k=>k.alerts.map(c=>c.alertEvent?.issued)).filter(Boolean).map(t=>typeof t==='number'?t:Date.parse(t)).filter(Number.isFinite).sort((a,b)=>a-b).map(t=>at(t,now)))];
 const sources=[found.length?`NWS alerts${issued.length?`, issued ${issued.length>3?`${issued[0]} to ${issued.at(-1)}`:list(issued)}`:''}, by forecast zone or warning outline.`:facts.alertsMissing?'NWS alerts could not be checked.':'No NWS alerts in effect when made.',
  rain?`NOAA rain forecast, issued ${at(rain.issued,now)}.`:'',`${burned.length?'Burn scars and rivers':'Rivers'}: USGS. Roads and boundaries: U.S. Census. Lakes: OpenStreetMap. Terrain: Mapzen. Symbols: NAPSG Foundation, CC BY 4.0. Datum: WGS 84. Projection: Web Mercator.`].filter(Boolean).join(' ');
 let whoSize=SMALL;while(whoSize>38&&width(who,whoSize,'700')>WIDTH-2*EDGE)whoSize--;
 if(width(who,whoSize,'700')>WIDTH-2*EDGE)problems.push('The names at the bottom are too long. Shorten them.');
 let size=SMALL;while(size>40&&wrap(`Sources: ${sources}`,size,'400',WIDTH-2*EDGE).length>2)size--;
 text(who,EDGE,FOOT+58,whoSize,{weight:'700'});wrap(`Sources: ${sources}`,size,'400',WIDTH-2*EDGE).slice(0,3).forEach((l,i)=>text(l,EDGE,FOOT+114+i*(size>40?56:44),size,{weight:'400'}));

 // Head
 rect(0,0,WIDTH,HEAD,{fill:'#0f2f42'});
 let head=150;while(head>96&&width(words.headline,head,'900')>WIDTH-2*EDGE)head-=2;
 if(width(words.headline,head,'900')>WIDTH-2*EDGE)problems.push('The headline is too long. Shorten it.');
 if(!words.headline.trim())problems.push('The headline is empty.');
 text(words.headline,EDGE,158,head,{weight:'900',color:'#ffffff'});
 const title='Fresno County public information map';text(title,EDGE,258,74,{color:'#ffffff'});text(`Made ${whole.format(now)}, ${hour(now)}`,EDGE+width(title,74)+50,258,74,{weight:'400',color:'#dbe8ef'});
 if(draft){rect(WIDTH-EDGE-330,186,330,96,{fill:'#ffd166'});text('DRAFT',WIDTH-EDGE-165,260,84,{weight:'900',align:'middle'});}

 // Side: what each alert means, and what to do
 const X=SIDE+76,PW=WIDTH-EDGE-X,BOTTOM=1736;
 const side=(scale,draw)=>{
  let y=HEAD+50;const s=v=>Math.max(SMALL,v*scale);
  const para=(t,size,weight,color=INK,lead=1.12,room=PW)=>{for(const l of wrap(t,size,weight,room)){y+=size*lead;if(draw)text(l,X,y-size*.2,size,{weight,color});if(width(l,size,weight)>room)y+=1e4;}};
  const card=(color,title,facts,body,icon)=>{
   if(draw)rect(X,y,PW,12,{fill:color});y+=26*scale;para(title,s(94),'900',color,1.06);const top=y;y+=2;
   if(icon&&draw)image(icon,WIDTH-EDGE-150*scale,top,150*scale);
   for(const f of facts)para(f,s(66),'700',INK,1.12,icon?PW-165*scale:PW);
   y+=10*scale;for(const b of body){para(b,s(70),'400');y+=12*scale;}y+=30*scale;
  };
  if(facts.alertsMissing)card('#9b1c1c','Alerts not checked',[],['The National Weather Service could not be reached. Do not use this map.'],null);
  else if(!found.length)card('#3b4a52','No alerts',[],['The National Weather Service has no alerts for Fresno County right now.'],null);
  found.slice(0,2).forEach((k,i)=>card(k.family.color,k.name,[upper(k.where),k.when],[words.cards[i]?.text??''].filter(t=>t.trim()),k.symbol));
  if(mapped.length>2)para(`Also: ${list(mapped.slice(2).map(k=>k.name))}.`,s(62),'700');
  if(found.length>KINDS)para(`Not on the map: ${list(found.slice(KINDS).map(k=>k.name))}.`,s(62),'700');
  if(found.length>2)y+=24*scale;
  const todo=words.advice.filter(t=>t.trim());if(todo.length)card('#9a3706','What to do',[],todo,null);
  return y;
 };
 let scale=1;while(scale>.68&&side(scale,false)>BOTTOM+20)scale-=.02;
 if(side(scale,false)>BOTTOM+20)problems.push('The words on the right do not fit. Shorten them.');
 side(scale,true);
 rect(X,1772,PW,12,{fill:INK});PHONES.forEach(([label,number],i)=>{text(label,X,1852+i*66,50);text(number,X+PW,1852+i*66,50,{weight:'700',align:'end'});});
 const q=204,cell=q/CODE.length,qy=2080,dark=[];CODE.forEach((r,j)=>{for(const m of r.matchAll(/1+/g))dark.push([[X+m.index*cell,qy+j*cell],[X+(m.index+m[0].length)*cell,qy+j*cell],[X+(m.index+m[0].length)*cell,qy+(j+1)*cell+.2],[X+m.index*cell,qy+(j+1)*cell+.2]]);});
 for(const r of dark)path([r],{fill:'#000000'});
 text('County updates',X+q+36,qy+88,64,{weight:'700'});text('Scan, or go to:',X+q+36,qy+156,56);text('fresnocountyemergency.com',X,qy+q+70,60,{weight:'700',color:RIVER});
 return {ops,problems,overlaps};
}
