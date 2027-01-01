import {RANGE_MAX_AGE,highText} from './creek-range-model.js';
import {FLOOD_COLORS,convertRiverUnits,thresholdsFor,riverValue,assessGauge,HOUR} from './river-model.js';

export const GAUGE_STATES=Object.freeze({
 below:{color:'#68bea5',label:'Below published threshold'},
 action:{color:FLOOD_COLORS.action,label:'At/above action level'},minor:{color:FLOOD_COLORS.minor,label:'Minor flood level'},
 moderate:{color:FLOOD_COLORS.moderate,label:'Moderate flood level'},major:{color:FLOOD_COLORS.major,label:'Major flood level'},
 unknown:{color:'#6cc3e6',label:'No NWS flood stages published (thresholds unknown)'},stale:{color:'#aab5bf',label:'Reading stale / not current'},
 unavailable:{color:'#aab5bf',label:'Reading unavailable'},
});
const labels={action:'Action',minor:'Minor flood',moderate:'Moderate flood',major:'Major flood'};
const stamp=value=>Number.isFinite(value)?new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(value):'Time unavailable';
const known=value=>Number.isFinite(value);
const round=(value,units)=>Number(value.toFixed(units==='kcfs'?3:2));
/** Changes smaller than this are gauge noise, not a rise or fall worth an arrow. */
const steadyBand=(value,units)=>units==='ft'?.05:units==='m'?.015:Math.max(units==='kcfs'?.005:5,.02*Math.abs(value));
/** While weather numbers are on the map a gauge may shrink to a dot, unless it carries news: selected, rising, at or above a
 *  published stage, or forecast to reach one. */
export function quietGauge(properties){
 const d=properties?.gaugeDisplay;
 if(!d||properties.selected||labels[d.status]||d.trend?.direction==='rising')return false;
 return !(d.forecast&&d.thresholds?.some(t=>d.forecast.value>=t.value));
}
/** At or above a published stage, or forecast to reach one: the only gauges the whole-county map shows. */
export function gaugeOver(properties){
 const d=properties?.gaugeDisplay;
 return !!d&&(['action','minor','moderate','major'].includes(d.status)||!!d.forecast&&!!d.thresholds?.some(t=>d.forecast.value>=t.value));
}
/** Shorter names for map labels; the full name stays in the readout. */
export const shortGaugeName=name=>String(name||'').replace(/\s*\((?:CA|USGS)\)/g,'').replace(/^North Fork /,'NF ')
 .replace(/^San Joaquin River/,'San Joaquin R.').replace(/ River\b/,' R.').replace(/ Creek\b/,' Cr.').trim();
const ageText=hours=>hours<1?'<1 h old':hours<48?`${Math.round(hours)} h old`:`${Math.round(hours/24)} d old`;

function metric(series,point,preferStage=false) {
 if(!series||!point)return null;
 const secondary=preferStage&&series.secondaryName?.toLowerCase()==='stage'&&known(point.secondary);
 return {name:secondary?series.secondaryName:series.name,units:secondary?series.secondaryUnits:series.units,
  value:secondary?point.secondary:point.value,key:secondary?'secondary':'value'};
}

/** When the forecast first reaches each published stage, for the displayed variable only. */
const crossingTimes=(assessment,m)=>(assessment.crossings||[]).filter(c=>c.units===m.units).map(({level,value,time})=>({level,value,time}));

/** Compare only the displayed variable in compatible units. The bar is a station scale, never capacity/depth. */
export function gaugeDisplay(gauge,assessment,station,now=Date.now(),range=null) {
 const observed=assessment.observed,forecastOnly=!!assessment.forecastOnly;
 const m=forecastOnly?metric(gauge.forecast,assessment.peak,true):metric(gauge?.observed,observed,true);
 const value=!forecastOnly&&m&&known(m.value)?m.value:null;
 const current=!!assessment.current&&value!==null;
 const thresholds=m?thresholdsFor(gauge,m.name,m.units):[];
 const exceeded=current?thresholds.filter(t=>value>=t.value):[];
 const status=forecastOnly&&assessment.forecastUsable?'unknown':value===null?'unavailable':!current?'stale':!thresholds.length?'unknown':exceeded.at(-1)?.level||'below';
 let trend=null,forecast=null;
 if(current){
  const prior=gauge.observed.points.filter(p=>p.time<=observed.time-2.5*HOUR&&p.time>=observed.time-4*HOUR&&known(p[m.key])).at(-1);
  if(prior){const delta=round(value-prior[m.key],m.units);trend={delta,hours:(observed.time-prior.time)/HOUR,start:prior.time,
   direction:Math.abs(delta)<steadyBand(value,m.units)?'little change':delta>0?'rising':'falling'};}
 }
 // Last 24 h for the map sparkline (the published bundle keeps ~26 h): the shape of the day is useful even when
 // NWS publishes no flood stages for a station, which is every Fresno-area NWPS gauge today.
 let recent=null;
 if(value!==null){
  const window=gauge.observed.points.filter(p=>p.time<=observed.time&&p.time>=observed.time-24*HOUR&&known(p[m.key]));
  if(window.length>1){const step=Math.ceil(window.length/32);recent=window.filter((p,i)=>i%step===0||i===window.length-1).map(p=>p[m.key]);}
 }
 const age=observed?.time!=null?(now-observed.time)/HOUR:null;
 if(assessment.forecastUsable&&m){
  const points=assessment.future.flatMap(p=>{
   const f=metric(gauge.forecast,p,true);
   const converted=f?.name.toLowerCase()===m.name.toLowerCase()?convertRiverUnits(f.value,f.units,m.units):null;
   return converted===null?[]:[{time:p.time,value:converted}];
  });
  forecast=points.reduce((best,p)=>!best||p.value>best.value?p:best,null);
 }
 let scale=null,fraction=null;
 if(thresholds.length){
  const first=thresholds[0].value,last=thresholds.at(-1).value,span=last-first||Math.max(Math.abs(first)*.1,1);
  scale={min:first-span,max:last+span*.2};
  if(value!==null)fraction=Math.max(0,Math.min(1,(value-scale.min)/(scale.max-scale.min)));
 }
 const reading=forecastOnly?'CNRFC forecast point · no gauge readings here':value===null?'Reading unavailable':`${current?'Observed':'Last reported'} ${m.name.toLowerCase()}: ${riverValue(value,m.units)}`;
 const qualifier=GAUGE_STATES[status].label;
 const trendText=trend?`${trend.direction} · ${trend.delta>0?'+':''}${riverValue(trend.delta,m.units)} over ${trend.hours.toFixed(1)} h`:'Trend unavailable';
 const thresholdText=thresholds.length?thresholds.map(t=>`${labels[t.level]} ${riverValue(t.value,t.units)}`).join(' · '):'Published thresholds unknown for this variable';
 const readout=[gauge?.name||station.name,reading,qualifier,...(forecastOnly?[]:[`Observation · ${stamp(observed?.time)}`,
  `Trend · ${trendText}`]),thresholdText,
  ...(forecast?[`Forecast high · ${riverValue(forecast.value,m.units)} · ${stamp(forecast.time)}; issued ${stamp(gauge.forecast.issued)}`]:[]),
  ...(range&&now-range.cycle<=RANGE_MAX_AGE?[`High end · about 1 in 10 CNRFC model runs peak above ${highText(range)}; run ${stamp(range.cycle)}, next 5 days`]:[]),
  ...(assessment.gaps||[]),
  ...(scale?[`Station display scale ${riverValue(scale.min,m.units)} to ${riverValue(scale.max,m.units)}; capped at ends. Not capacity or water depth.`]:['No threshold scale available.']),
  `NWS NWPS · ${station.id}`].join('\n');
 return {id:station.id,range,forecastOnly,crossings:m?crossingTimes(assessment,m):[],name:gauge?.name||station.name,metric:m?.name||'Reading',units:m?.units||'',value,time:observed?.time??null,forecastOffset:!!assessment.forecastOffset,
  current,status,color:GAUGE_STATES[status].color,label:qualifier,thresholds,trend,forecast,scale,fraction,readout,recent,
  age:age===null?null:Math.round(age*2)/2,shortName:shortGaugeName(gauge?.name||station.name),
  hoverText:[gauge?.name||station.name,reading,qualifier,forecastOnly?forecast?`Forecast high · ${riverValue(forecast.value,m.units)}`:'Forecast unavailable':`Trend · ${trendText}`].join('\n'),
  mapLabel:forecastOnly?forecast?`Forecast high ${riverValue(forecast.value,m.units)}`:'No forecast':`${value===null?'No reading':riverValue(value,m.units)}${value===null?'':!current?` · ${age===null?'stale':ageText(age)}`:trend?` · ${trend.direction==='little change'?'steady':trend.direction}`:''}`};
}

/** Age retained readings independently of source success. A failed check must not retain a live color. */
export function refreshGaugeFeatures(features,bundle,config,now=Date.now(),error=null) {
 if(!bundle?.input)return features;
 return features.map(feature=>{
  const id=feature.properties?.gaugeId;if(!id)return feature;
  const station=bundle.input.gauges.stations.find(s=>s.id===id);
  if(!station)return feature;
  const entry=bundle.input.entries.find(e=>e.id===id);
  const display=gaugeDisplay(entry?.gauge,assessGauge(entry?.gauge,config,72,now,error||entry?.error),station,now,feature.properties.gaugeDisplay?.range);
  return {...feature,properties:{...feature.properties,color:display.color,gaugeDisplay:display,
   gaugeLabel:display.shortName,readout:display.readout,hoverText:display.hoverText}};
 });
}

const FONT='system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
/** Number for the face of the symbol: kcfs reads as cfs, stage keeps two decimals under 10 ft. */
export function gaugeFace(display){
 let {value,units}=display;if(display.forecastOnly&&display.forecast)value=display.forecast.value;
 if(value===null)return {number:'No data',unit:''};
 if(units==='kcfs'){value*=1000;units='cfs';}
 const digits=units==='cfs'?0:Math.abs(value)<10?2:1;
 return {number:new Intl.NumberFormat('en-US',{maximumFractionDigits:digits,minimumFractionDigits:digits}).format(value),unit:units};
}
const FLOOD=new Set(['action','minor','moderate','major']);
function roundRect(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();}

/** Gauge card, screen-facing in 3D and on the 2D map: the reading, a trend arrow and the last 24 h at a glance.
 * Border/fill colour = NWS flood category when one is published (fill turns solid at action and above); river blue
 * when the gauge is current but NWS publishes no flood stages; grey and dashed when the reading is old or missing.
 * A forecast-only point has no reading: blue and dashed, with the forecast high as its number.
 * Drawn at 2x (132x92), so it is 66x46 CSS px with a pointer to the station at the bottom centre. */
export function gaugeIcon(display,createCanvas=()=>document.createElement('canvas')) {
 const canvas=createCanvas();canvas.width=132;canvas.height=92;
 const c=canvas.getContext('2d');if(!c)throw Error('Gauge symbol rendering unavailable');
 const X=4,Y=4,W=124,H=64,cx=66,forecastOnly=!!display.forecastOnly&&!!display.forecast,live=forecastOnly||display.current&&display.value!==null,flood=live&&FLOOD.has(display.status);
 const edge=live?display.color:'#9aa6ae',fill=flood?display.color:live?'#13232b':'#262f35',ink=flood?'#10191e':live?'#f2fbff':'#b9c3c9';
 // Dark halo, then the card and its pointer as one shape so it reads on imagery, terrain and the dark basemap.
 const shape=()=>{roundRect(c,X,Y,W,H,12);c.moveTo(cx-9,Y+H-1);c.lineTo(cx,Y+H+18);c.lineTo(cx+9,Y+H-1);};
 c.lineJoin='round';c.strokeStyle='rgba(8,14,18,.85)';c.lineWidth=7;shape();c.stroke();
 c.fillStyle=fill;shape();c.fill();
 c.strokeStyle=edge;c.lineWidth=3.5;if(!live||forecastOnly)c.setLineDash([7,5]);roundRect(c,X,Y,W,H,12);c.stroke();c.setLineDash([]);
 c.fillStyle=edge;c.beginPath();c.moveTo(cx-8,Y+H+1);c.lineTo(cx,Y+H+16);c.lineTo(cx+8,Y+H+1);c.closePath();c.fill();
 // Left: trend arrow (live), clock (old reading) or a slashed circle (no reading).
 const gx=26,gy=24;c.strokeStyle=ink;c.fillStyle=ink;c.lineWidth=4;c.lineCap='round';
 if(live&&display.trend){
  const d=display.trend.direction;c.beginPath();
  if(d==='rising'||d==='falling'){const s=d==='rising'?-1:1;c.moveTo(gx,gy-11*s);c.lineTo(gx,gy+10*s);c.stroke();
   c.beginPath();c.moveTo(gx-8,gy+3*s);c.lineTo(gx,gy+12*s);c.lineTo(gx+8,gy+3*s);c.closePath();c.fill();}
  else{c.moveTo(gx-11,gy);c.lineTo(gx+8,gy);c.stroke();c.beginPath();c.moveTo(gx+3,gy-8);c.lineTo(gx+12,gy);c.lineTo(gx+3,gy+8);c.closePath();c.fill();}
 }else if(live){c.beginPath();c.arc(gx,gy,4,0,Math.PI*2);c.fill();}
 else if(display.value!==null){c.lineWidth=3;c.beginPath();c.arc(gx,gy,10,0,Math.PI*2);c.moveTo(gx,gy-6);c.lineTo(gx,gy);c.lineTo(gx+5,gy+3);c.stroke();}
 else{c.lineWidth=3;c.beginPath();c.arc(gx,gy,10,0,Math.PI*2);c.moveTo(gx-7,gy+7);c.lineTo(gx+7,gy-7);c.stroke();}
 // Right of the glyph: the reading itself.
 const face=gaugeFace(display);c.textBaseline='alphabetic';c.textAlign='left';
 c.font=`700 ${face.unit?25:20}px ${FONT}`;const nw=c.measureText(face.number).width;c.fillText(face.number,44,gy+9);
 if(face.unit){c.font=`600 15px ${FONT}`;c.globalAlpha=.85;c.fillText(face.unit,48+nw,gy+9);c.globalAlpha=1;}
 // Bottom strip: 24 h sparkline when live; age of the last reading otherwise.
 const sx=14,sw=W-20,sy=Y+H-22,sh=16;
 if(live&&display.recent?.length>1){
  const v=display.recent,lo=Math.min(...v),hi=Math.max(...v),u=display.units;
  // A minimum span keeps gauge noise flat instead of turning millimetres into a cliff.
  const minSpan=u==='ft'?.5:u==='m'?.15:Math.max(u==='kcfs'?.02:20,.1*Math.abs(hi)),mid=(lo+hi)/2,span=Math.max(hi-lo,minSpan);
  const yOf=val=>sy+sh-(val-(mid-span/2))/span*sh,xOf=i=>sx+i/(v.length-1)*sw;
  for(const t of display.thresholds||[]){const y=yOf(t.value);if(y>=sy-2&&y<=sy+sh+2){c.strokeStyle=flood?'#10191e':GAUGE_STATES[t.level].color;c.lineWidth=1.5;c.setLineDash([3,3]);c.beginPath();c.moveTo(sx,y);c.lineTo(sx+sw,y);c.stroke();c.setLineDash([]);}}
  c.strokeStyle=ink;c.globalAlpha=.9;c.lineWidth=2.5;c.lineCap='round';c.beginPath();v.forEach((val,i)=>i?c.lineTo(xOf(i),yOf(val)):c.moveTo(xOf(i),yOf(val)));c.stroke();c.globalAlpha=1;
  c.fillStyle=flood?'#10191e':edge;c.beginPath();c.arc(xOf(v.length-1),yOf(v.at(-1)),3.5,0,Math.PI*2);c.fill();
 }else{
  c.font=`600 14px ${FONT}`;c.textAlign='center';c.fillStyle=ink;
  c.fillText(forecastOnly?'Forecast high':display.value===null?'Not reporting':display.age!=null?`Old · ${ageText(display.age).replace(' old','')}`:'Not current',X+W/2,sy+sh-1);
 }
 return c.getImageData(0,0,canvas.width,canvas.height);
}
