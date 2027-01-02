/** The March 2023 storm, hour by hour, showing only what had been published by then. docs/storm-2023-replay.md */
import {project} from './public-map.js';

const HOUR=3600000,DAY=24*HOUR;
export const ms=iso=>Date.parse(iso);
const PT='America/Los_Angeles';
const part=(t,options)=>new Intl.DateTimeFormat('en-US',{timeZone:PT,...options}).format(t);
export const clock=t=>part(t,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const day=t=>part(t,{weekday:'short',month:'short',day:'numeric'});
export const when=t=>`${day(t)}, ${clock(t)}`;
export const number=n=>Math.round(n).toLocaleString('en-US');
/** Flows are rounded to three figures: the gauge and the forecast are not better than that. */
export const cfs=n=>{const step=10**Math.max(0,Math.floor(Math.log10(Math.max(1,n)))-2);return number(Math.round(n/step)*step);};
export function span(milliseconds){
  const minutes=Math.round(milliseconds/60000);if(minutes<120)return `${minutes} minutes`;
  const hours=Math.round(minutes/60);if(hours<48)return `${hours} hours`;
  const days=Math.floor(hours/12)/2;return `${days===Math.floor(days)?days:Math.floor(days)+'½'} days`;
}
const latest=(list,t)=>{let found=-1;list.forEach((x,i)=>{if(x.known&&ms(x.known)<=t)found=i;});return found;};
const FLOOD=/flood/i;
export const isFlood=report=>FLOOD.test(report.type);

export function validateReplay(d){
  if(d?.version!==1||!(d.hours>0)||!Number.isFinite(ms(d.start)))throw Error('Storm replay file not understood');
  const cells=d.grid.nx*d.grid.ny;
  if(d.grid.county.length!==cells)throw Error('Storm replay grid does not match');
  for(const key of ['warnings','alerts','reports','closures','rivers','riverForecasts'])if(!Array.isArray(d[key]))throw Error('Storm replay is missing '+key);
  for(const r of d.reports)if(!(ms(r.known)>=ms(r.at)-10*60000))throw Error('A report is known before it happened');
  for(const h of [...d.rain.hours.filter(h=>h.known),...d.forecast.runs.map(r=>({end:r.run,known:r.known})),...d.riverForecasts.map(r=>({end:r.run,known:r.known}))])
    if(!(ms(h.known)>ms(h.end)))throw Error('A file is known before its own time');
  return d;
}

/** One byte a cell, 255 for no data. Returns inches. */
export function grids(bytes,d,which){
  const cells=d.grid.nx*d.grid.ny,count=which==='rain'?d.rain.hours.length:d.forecast.runs.length,top=d[which].top;
  if(bytes.length!==cells*count)throw Error(`Storm replay ${which} file is the wrong size`);
  return i=>{const out=new Float32Array(cells);for(let c=0;c<cells;c++){const v=bytes[i*cells+c];out[c]=v===255?NaN:v/254*top;}return out;};
}

export const LAYERS=['hour','day','forecast'];
/** The rain picture on offer at time t. */
export function rainAt(d,rain,forecast,t,layer){
  if(layer==='forecast'){
    const i=latest(d.forecast.runs,t);if(i<0)return null;
    const from=ms(d.forecast.runs[i].run);return {values:forecast(i),from,to:from+DAY,known:ms(d.forecast.runs[i].known)};
  }
  const i=latest(d.rain.hours,t);if(i<0)return null;
  const to=ms(d.rain.hours[i].end),count=layer==='day'?24:1;if(i+1<count)return null;
  const values=new Float32Array(d.grid.nx*d.grid.ny);
  for(let k=0;k<count;k++){const g=rain(i-k);for(let c=0;c<values.length;c++)values[c]+=g[c];}
  return {values,from:to-count*HOUR,to,known:ms(d.rain.hours[i].known)};
}
export function countyRain(d,values){
  let sum=0,n=0,top=0;
  for(let c=0;c<values.length;c++)if(d.grid.county[c]==='1'&&Number.isFinite(values[c])){sum+=values[c];n++;if(values[c]>top)top=values[c];}
  return n?{mean:sum/n,top}:null;
}

/** Ends are dates, saved as midnight on either clock, so a closure counts through the end of that day. */
const over=(c,t)=>c.end&&ms(c.end)+DAY<=t;
/** Everything published by time t, plus what had happened and was not out yet. */
export function stateAt(d,t){
  const shapes=d.warnings.flatMap(w=>w.shapes.filter(s=>ms(s.from)<=t&&ms(s.to)>t).map(s=>({...w,rings:s.rings,to:ms(s.to)})));
  const alerts=d.alerts.filter(a=>ms(a.issued)<=t&&ms(a.ends)>t).map(a=>({...a,started:ms(a.begins)<=t}));
  const reports=d.reports.filter(r=>ms(r.known)<=t&&ms(r.known)>t-DAY).sort((a,b)=>ms(b.known)-ms(a.known)||ms(b.at)-ms(a.at));
  const closures=d.closures.filter(c=>ms(c.entered)<=t&&!over(c,t)).sort((a,b)=>ms(b.entered)-ms(a.entered));
  const i=latest(d.riverForecasts,t);
  return {shapes,alerts,reports,closures,riverForecast:i<0?null:d.riverForecasts[i],
    // Closures are left out of this: their start hours are blank or unreliable, so none can be called late.
    unheard:d.reports.filter(r=>ms(r.at)<=t&&ms(r.known)>t)};
}
/** Newest reading at or before t, unless it is over three hours old. */
export function readingAt(d,river,t,key='values'){
  const now=Math.floor((t-ms(d.start))/HOUR);
  for(let i=now;i>=Math.max(0,now-3);i--)if(river[key]?.[i]!=null)return {value:river[key][i],at:ms(d.start)+i*HOUR};
  return null;
}

const median=list=>{const s=[...list].sort((a,b)=>a-b),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const hit=(ring,[x,y])=>{let inside=false;for(let i=1;i<ring.length;i++){const [x1,y1]=ring[i-1],[x2,y2]=ring[i];if((y1>y)!==(y2>y)&&x<(x2-x1)*(y-y1)/(y2-y1)+x1)inside=!inside;}return inside;};
/** Was this place inside an NWS flood warning or advisory that was already out when it happened? */
export const warnedFor=(d,report,name=/Flood/)=>d.warnings.some(w=>name.test(w.name)&&w.shapes.some(s=>ms(s.from)<=ms(report.at)&&ms(s.to)>ms(report.at)&&s.rings.some(r=>hit(r,report.xy))));

/** Every number on the "What it shows" tab, worked out from the records so none can drift from them. */
export function findings(d){
  const mill=d.rivers.find(r=>r.id==='MLPC1');
  const top=(from,to)=>{let best=null;mill.values.forEach((v,i)=>{const t=ms(d.start)+i*HOUR;if(v!=null&&t>=ms(from)&&t<ms(to)&&(!best||v>best.flow))best={flow:v,at:t};});return best;};
  const first=top('2023-03-10T00:00Z','2023-03-12T00:00Z'),second=top('2023-03-14T00:00Z','2023-03-16T07:00Z');
  const big=d.riverForecasts.find(f=>f.MLPC1.peak>=.85*first.flow&&ms(f.known)<first.at);
  const secondForecasts=d.riverForecasts.filter(f=>ms(f.known)>=ms('2023-03-13T12:00Z')&&ms(f.known)<ms('2023-03-14T12:00Z'));
  const overshoot=secondForecasts.reduce((a,b)=>b.MLPC1.peak>a.MLPC1.peak?b:a);
  const night=d.reports.filter(r=>isFlood(r)&&ms(r.at)>=ms('2023-03-10T08:00Z')&&ms(r.at)<ms('2023-03-11T08:00Z')),byTime=[...night].sort((a,b)=>ms(a.at)-ms(b.at)),firstKnown=[...night].sort((a,b)=>ms(a.known)-ms(b.known))[0];
  const warning=d.warnings.find(w=>w.name==='Flash Flood Warning'),watch=d.alerts.find(a=>a.name==='Flood Watch');
  const entered=d.closures.filter(c=>ms(c.entered)>=ms('2023-03-10T08:00Z')&&ms(c.entered)<ms('2023-03-12T08:00Z'));
  return {mill:{first,second,forecast:{known:ms(big.known),peak:big.MLPC1.peak,peakAt:ms(big.MLPC1.peakAt)},overshoot:{known:ms(overshoot.known),peak:overshoot.MLPC1.peak}},
    watch:{at:ms(watch.issued)},warning:{at:ms(warning.issued)},
    reports:{count:night.length,firstAt:ms(byTime[0].at),firstKnown:ms(firstKnown.known),delay:median(night.map(r=>ms(r.known)-ms(r.at))),
      beforeWarning:night.filter(r=>ms(r.at)<ms(warning.issued)).length,warned:night.filter(r=>warnedFor(d,r)).length},
    closures:{first:ms(entered[0].entered),count:entered.length,before:d.closures.filter(c=>ms(c.entered)<ms(entered[0].entered)).length,july:d.closures.filter(c=>c.end?.startsWith('2023-07-31')).length}};
}
/** The stops under "Jump to". */
export function moments(d){
  const f=findings(d),next=t=>ms(d.start)+Math.ceil((t-ms(d.start))/HOUR)*HOUR;
  return [
    [f.watch.at,'Flood Watch issued'],
    [f.mill.forecast.known,`River forecast: Mill Creek to ${cfs(f.mill.forecast.peak)} cfs`],
    [f.reports.firstAt,'First flooding or mudslide on a road'],
    [f.warning.at,'First Flash Flood Warning'],
    [f.closures.first,'First closure from this storm entered'],
    [f.reports.firstKnown,'First flood report published'],
    [f.mill.first.at,'Mill Creek at its highest'],
    [ms('2023-03-13T01:15Z'),'Sunday storms: wind and hail'],
    [f.mill.second.at,'Second rise on Mill Creek'],
  ].map(([at,label])=>({at,label,t:next(at)})).sort((a,b)=>a.at-b.at);
}

/** Base map lines come from the printed map's file, turned back from sheet points into longitude and latitude. */
export function baseMap(sheet){
  const back=line=>line.map(p=>project.back(p).map(v=>+v.toFixed(4)));
  const lines=key=>({type:'Feature',properties:{},geometry:{type:'MultiLineString',coordinates:sheet[key].map(back)}});
  return {county:lines('county'),neighbors:lines('neighbors'),freeways:lines('freeways'),highways:lines('highways'),streets:lines('streets'),rivers:lines('rivers'),
    lakes:{type:'Feature',properties:{},geometry:{type:'MultiPolygon',coordinates:sheet.lakes.map(p=>p.map(back))}}};
}
