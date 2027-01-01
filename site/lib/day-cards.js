/** The week as day cards: what each day brings and what to look for, from the same NWS grid as the Week ahead table, the
 *  flash flood outlook and the official alerts. A day runs 4 AM to 4 AM in winter (12 UTC to 12 UTC), which is also the flash
 *  flood outlook's day. A day with a hole in its forecast shows no amount, never a smaller one. */
import {WEEK_VIEWS,blockValue,weekBlocks,weekDays} from './week-ahead.js';
import {alertAmounts,alertStage,rankAlerts} from './alert-list.js';
import {shortTime} from './weather-answers.js';
const HOUR=3600000,BLOCK=6*HOUR,ZONE='America/Los_Angeles';
/** How far each forecast map reaches. */
const REACH={rain:72*HOUR,'snow-forecast':72*HOUR,gust:48*HOUR};
const view=id=>WEEK_VIEWS.find(v=>v.id===id),name=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'long',month:'short',day:'numeric'});
const clock=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'numeric'}),dayKey=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE});
export const depth=v=>v<.01?'0 in':v<.1?'under 0.1 in':v<10?`${v.toFixed(1)} in`:`${Math.round(v)} in`;

/** The place with the most of one thing on one day, and its strongest six hours. Null when no place has the whole day. */
function most(places,blocks,id,now){
 const v=view(id),rows=places.filter(p=>!p.error&&(!v.sierra||p.sierra)).flatMap(p=>{
  const values=blocks.map(b=>blockValue(p.rows[id],b,v.block,now));
  if(values.includes(null))return [];
  const shown=values.map(v.convert),peak=shown.reduce((m,x,i)=>x>shown[m]?i:m,0);
  return [{name:p.name,value:v.block==='sum'?shown.reduce((a,b)=>a+b,0):shown[peak],at:blocks[peak],values:shown}];
 });
 return rows.length?rows.reduce((a,b)=>b.value>a.value?b:a):null;
}
/** Rain only: the forecast's amounts count melted snow too, so a place with new snow that day is left to the snow line. */
const rainy=(places,blocks,now)=>places.filter(p=>!p.error&&blocks.map(b=>blockValue(p.rows.snow,b,'sum',now)).every(v=>v!==null)&&blocks.reduce((t,b)=>t+blockValue(p.rows.snow,b,'sum',now),0)<2.54);
/** @param {any[]} places loadWeek() places @param {{alerts?:any[],outlook?:any}} [around] @param {number} [now] */
export function dayCards(places,{alerts=[],outlook=null}={},now=Date.now()){
 const blocks=weekBlocks(now),fresno=places.filter(p=>p.name==='Fresno');let at=0;
 return weekDays(blocks).slice(0,7).map((d,i)=>{
  const own=blocks.slice(at,at+=d.span),start=own[0],end=own.at(-1)+BLOCK,middle=start+(end-start)/2;
  const high=fresno[0]?.high?.find(r=>r.start<=Math.max(middle,start)&&r.end>start&&dayKey.format(Math.max(r.start,start))===d.key)?.value;
  const flood=outlook?.days.find(x=>x.key===d.key)??null;
  return {key:d.key,label:i?d.label.split(',')[0]:'Today',title:name.format(start),start,end,high:Number.isFinite(high)?Math.round(high*9/5+32):null,
   rain:most(rainy(places,own,now),own,'rain',now),fresno:most(fresno,own,'rain',now),snow:most(places,own,'snow',now),gust:most(places,own,'gust',now),thunder:most(places,own,'thunder',now),flood,
   alerts:rankAlerts(alerts.filter(a=>(a.alertTiming?.start??now)<end&&(a.alertTiming?.end??Infinity)>Math.max(start,now)),now)};
 }).map(d=>({...d,icon:!d.rain&&!d.gust?'week':d.rain?.value>=.1?'rain':d.gust?.value>=35?'wind':d.rain?'dry':'week',
  summary:d.rain?d.rain.value<.01?'No rain':`${depth(d.rain.value)} rain`:'Rain not available'})).map(d=>({...d,summary:d.snow?.value>=.1?`${d.summary}, ${depth(d.snow.value)} snow`:d.summary}));
}
/** Which maps can show this day, and at which moment. The first is what a click opens. */
export function dayMap(day,now=Date.now()){
 const maps=[['rain','Rain map',day.rain,.01],['snow-forecast','Snow map',day.snow,.1],['gust','Wind map',day.gust,0]];
 return maps.filter(([mode,,m,least])=>m&&m.value>=least&&Math.max(m.at,now)<now+REACH[mode]-(mode==='gust'?0:BLOCK)).map(([mode,label,m])=>({mode,label,at:Math.max(m.at,now)}));
}
/** The measure the timeline shows for a map layer. Radar, clouds and the ground have no week of their own, so rain stays. */
const measure=mode=>mode.startsWith('gust')?'gust':mode.startsWith('snow-')?'snow':'rain';
/** The map a tap on the bars opens. */
export const barMode=mode=>({rain:'rain',snow:'snow-forecast',gust:'gust'})[measure(mode)];
/** A bar this tall fills the row, unless the week has more: a light shower must not look like a storm. */
const FULL={rain:.5,snow:4,gust:40};
const short=(id,v)=>id==='gust'?`${Math.round(v)} mph`:v<.01?'0 in':v<.1?'<0.1 in':depth(v);
/** The week as bars for one layer. Each day's bars are the place named in `place`, so they add up to that day's number.
 *  A day with a hole in its forecast has no number and no bars. `reach` is false past the end of the forecast maps. */
export function dayBars(days,mode,now=Date.now()){
 const id=measure(mode),end=now+REACH[barMode(mode)],top=Math.max(FULL[id],...days.flatMap(d=>d[id]?.values??[]));
 return days.map(d=>{
  const m=d[id],starts=Array.from({length:Math.round((d.end-d.start)/BLOCK)},(_,i)=>d.start+i*BLOCK);
  return {key:d.key,text:m?short(id,m.value):'–',place:m?.name??null,more:id==='rain'?'':alertSays(d,id),
   bars:starts.map((start,i)=>({start,end:start+BLOCK,value:m?m.values[i]:null,height:m?m.values[i]/top:0,reach:start+(id==='gust'?0:BLOCK)<=end}))};
 });
}
/** The heaviest six hours of rain the map can show, or null when no more than a trace is coming. */
export function heaviestRain(days,now=Date.now()){
 const bars=dayBars(days,'rain',now).flatMap(d=>d.bars).filter(b=>b.reach&&b.value>=.05);
 return bars.length?Math.max(now,bars.reduce((a,b)=>b.value>a.value?b:a).start):null;
}
/** The most an alert that day calls for, when it is more than the places in the forecast table: the table has 12 places, none of them high
 *  in the Sierra. `id` is 'snow' or 'gust'. */
export function alertSays(day,id){
 const own=id==='gust'?day.gust?.value??0:day.snow?.value??0,label=id==='gust'?'Gusts':'Snow';
 const top=day.alerts.flatMap(a=>alertAmounts(a).filter(x=>x.label===label).map(x=>({...x,name:a.name}))).sort((a,b)=>b.number-a.number)[0];
 return top&&top.number>own?`${top.name}: ${top.value.toLowerCase()}${id==='snow'?' while it lasts':''}${top.where?`, highest ${top.where}`:''}`:'';
}
const span=m=>`${clock.format(m.at)} to ${clock.format(m.at+BLOCK)}`;
/** What to look for: the day's numbers first, then its official alerts, then the rest. `notes` are gaps in the sources and
 *  are never folded away, so a missing check cannot pass for a quiet day.
 *  @returns {{rows:{label:string,value:string,note:string|null}[],alerts:{text:string,alert:string}[],notes:string[],more:string[]}} */
export function dayLook(day,{alertsChecked=true,outlook=null}={},now=Date.now()){
 const rows=[],alerts=[],notes=[],more=[],seen=new Set(),row=(label,value,note=null)=>rows.push({label,value,note});
 const peak=m=>`${m.name}, heaviest ${span(m)}`,{rain,fresno,snow,gust,thunder}=day;
 for(const a of day.alerts){
  const {start=null,end=null}=a.alertTiming||{},when=alertStage(a,now)==='now'?end===null?'in effect':`until ${shortTime(end,now)}`:`${shortTime(start,now)}${end===null?'':` to ${shortTime(end,now)}`}`,text=`${a.name}: ${when}`;
  if(!seen.has(text)){seen.add(text);alerts.push({text,alert:a.id});}
 }
 if(!alertsChecked)notes.push('Official alerts could not be checked.');
 if(snow?.value>=.1)row('Snow',depth(snow.value),[peak(snow),alertSays(day,'snow')].filter(Boolean).join('. '));
 if(rain?.value>=.01){
  row('Rain',depth(rain.value),peak(rain));
  if(fresno&&fresno.name!==rain.name)more.push(`Fresno: ${depth(fresno.value)} of rain.`);
  if(snow?.value>=.1)more.push('Rain is the most at a place without new snow that day, because the forecast counts melted snow as rain.');
 }else row('Rain',rain?'None':'Not available',rain?null:'for the whole day');
 if(gust)row('Gusts',`${Math.round(gust.value)} mph`,`${gust.name}, ${span(gust)}${alertSays(day,'gust')?`. ${alertSays(day,'gust')}`:day.alerts.some(a=>/\bwind\b/i.test(a.name))?'. The wind alert may expect more':''}`);
 if(day.flood)row('Flash flood',day.flood.level,`${day.flood.chance} somewhere in the county`);
 else if(outlook?.missing&&day.start<now+5*24*HOUR)notes.push('Flash flood outlook could not be fully checked.');
 if(thunder?.value>=10)row('Thunder',`${Math.round(thunder.value)}% chance`,thunder.name);
 if(day.high!==null)more.push(`High in Fresno: ${day.high}°F.`);
 return {rows,alerts,notes,more};
}
