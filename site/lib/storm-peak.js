/** Where and when the storm is worst, for the headline: the place with the most on the heaviest day, and its heaviest hours.
 *  Values are the NWS Hanford grid at the Week ahead table's places, over the days the storm alerts cover. Rules: a day or
 *  place with a hole in its forecast is counted as not checked, never as zero; places or hours that tie at the precision
 *  shown are all named or left out, never picked between; an old forecast names nothing. */
import {blockValue,weekBlocks,weekDays,weekTime} from './week-ahead.js';
import {depth} from './day-cards.js';
const HOUR=3600000,BLOCK=6*HOUR,ISSUE_MAX=24*HOUR,ZONE='America/Los_Angeles';
/** Snow under this many inches in a day still leaves its rain worth ranking (the day cards' own rule). */
const SNOW_DAY=.1;
const KINDS={
 rain:{most:'Most rain',unit:'rain',least:.1,text:depth},
 snow:{most:'Most snow',unit:'new snow',least:1,text:depth},
 gust:{most:'Strongest gusts',unit:'gusts',least:15,text:v=>`${Math.round(v)} mph`},
};
const clock=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'numeric'}),title=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'long',month:'short',day:'numeric'});
const weekday=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'short'});
const both=list=>list.length<3?list.join(' and '):`${list.slice(0,-1).join(', ')} and ${list.at(-1)}`;

/** Which measure answers "where is it worst": a storm of snow alerts alone asks about snow, of wind alerts alone about wind. */
export function peakKinds(names=[],flood=false){
 const has=re=>names.some(n=>re.test(n));
 if(flood||has(/flood|hydrologic|debris/i)||!names.length)return ['rain','snow'];
 if(has(/winter|snow|blizzard|ice|avalanche/i))return ['snow','rain'];
 return has(/wind/i)?['gust']:['rain','snow'];
}
/** One place's day. Null when any part is not published. A place with new snow that day counts only the rain that falls in
 *  its snow-free hours: the forecast's amounts include melted snow, so the rest cannot be called rain. */
function read(place,blocks,kind,now){
 const values=(field,how)=>blocks.map(b=>blockValue(place.rows?.[field]??[],b,how,now));
 if(kind==='gust'){const v=values('gust','max');return v.includes(null)?null:v.map(x=>x/1.609344);}
 const snow=values('snow','sum');
 if(snow.includes(null))return null;
 if(kind==='snow')return snow.map(v=>v/25.4);
 const water=values('rain','sum');
 if(water.includes(null))return null;
 const snowy=snow.reduce((a,b)=>a+b,0)/25.4>=SNOW_DAY;
 return water.map((v,i)=>snowy&&snow[i]>0?0:v/25.4);
}
/** The hours that share the highest value shown, when they run together. Null when they do not, or fill the whole day. */
function hours(values,blocks,text,now){
 const top=text(Math.max(...values)),at=values.flatMap((v,i)=>text(v)===top?[i]:[]);
 if(at.length===values.length&&values.length>1||at.at(-1)-at[0]!==at.length-1)return null;
 const start=blocks[at[0]],end=blocks[at.at(-1)]+BLOCK;
 return {start,end,text:start<=now?`now until ${clock.format(end)}`:`${clock.format(start)} to ${clock.format(end)}`};
}
/** @param {any[]|null} places loadWeek() places @param {{start:number,end:number|null,kinds?:string[]}} storm @param {number} [now]
 *  @returns {{line:string,detail:string,at:number|null}} the headline line and the sentence that explains it */
export function stormPeak(places,{start,end,kinds=['rain','snow']},now=Date.now()){
 if(!places)return {line:'',detail:'',at:null};
 const from=Math.max(start,now),blocks=weekBlocks(now);let next=0;
 const days=weekDays(blocks).map(d=>{const own=blocks.slice(next,next+=d.span);return {key:d.key,blocks:own,name:weekday.format(own[0])};})
  .slice(0,7).filter(d=>d.blocks.at(-1)+BLOCK>from&&(end===null||d.blocks[0]<end));
 const current=places.map(p=>!p.error&&Number.isFinite(p.issued)&&now-p.issued<=ISSUE_MAX&&p.issued<=now+HOUR?p:null),names=places.map(p=>p.name);
 const unavailable=kind=>({line:`${KINDS[kind].most}: place and hours not available`,detail:`The NWS forecast at the ${places.length} places could not be read, so the worst place and hours are not known.`,at:null});
 if(!days.length||!current.some(Boolean))return unavailable(kinds[0]);
 let shown=null;
 for(const kind of kinds){
  const {least,text,most,unit}=KINDS[kind],cells=[],missed=new Set(),noDay=[];
  for(const d of days){
   const found=current.map(p=>p&&read(p,d.blocks,kind,now));
   if(!found.some(Boolean)){noDay.push(d.name);continue;}
   found.forEach((v,i)=>{if(v)cells.push({day:d,place:names[i],values:v,total:kind==='gust'?Math.max(...v):v.reduce((a,b)=>a+b,0)});else missed.add(names[i]);});
  }
  if(!cells.length){shown??=unavailable(kind);continue;}
  const top=cells.reduce((a,b)=>b.total>a.total?b:a);
  const gaps=[...(missed.size?[`${missed.size} of ${places.length} places not checked`]:[]),...(noDay.length?[`${both(noDay)} not forecast yet`]:[])],gap=gaps.length?` (${gaps.join('; ')})`:'';
  if(top.total<least){
   if(gaps.length)shown??={line:`${most}: could not be fully checked`,detail:`No place checked has ${text(least)} of ${unit} on one day of the storm.${gap}`,at:null};
   continue;
  }
  const same=cells.filter(c=>text(c.total)===text(top.total)),where=[...new Set(same.map(c=>c.place))],when=[...new Set(same.map(c=>c.day))];
  const spans=same.map(c=>hours(c.values,c.day.blocks,text,now)),span=when.length===1&&spans.every(s=>s&&s.text===spans[0]?.text)?spans[0]:null;
  const near=where.length<3?both(where):`${where.length} places`,strongest=kind==='gust'?'':'heaviest ';
  const line=`${most} ${when.length<3?both(when.map(d=>d.name)):`on ${when.length} days`} near ${near}${span?`, ${strongest}${span.text}`:''}${gap}`;
  const issued=Math.min(...current.filter(Boolean).map(p=>p.issued));
  return {line,at:span?span.start:null,
   detail:`${most} on one day: ${text(top.total)} at ${both(where)}, ${both(when.map(d=>title.format(d.blocks[0])))}${span?`, ${kind==='gust'?'strongest':'heaviest'} ${span.start<=now?span.text:`${weekTime(span.start)} to ${clock.format(span.end)}`}`:''}. `+
    `This compares ${places.length} places in the NWS Hanford forecast, issued ${weekTime(issued)}${gap}. Other places can get more.`+
    (kind==='rain'?' Hours with new snow are left out.':kind==='gust'?' A wind alert can expect stronger gusts than this forecast grid.':'')};
 }
 return shown??{line:'',detail:'',at:null};
}
