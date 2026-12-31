/** What to say to someone who cannot see the map: six parts, always in the same order, built from what is already on screen. What, where, when,
 *  who says so, what to do, how to reply. Pure: a person picks who hears it, reads it over and says or sends it. docs/say-it.md has the rules. */
import {alertAmounts,alertGlance,alertWhen,alertWhere,rankAlerts} from './alert-list.js';

const DAYS={Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Thu:'Thursday',Fri:'Friday',Sat:'Saturday',Sun:'Sunday'};
const UNITS={ft:'feet',in:'inches',mph:'miles an hour',cfs:'cubic feet per second','acre-ft':'acre-feet'};
/** Short forms are fine on a card. Out loud they are not. The words stay the same otherwise. */
export function spoken(text){
 return text.replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/g,d=>DAYS[d])
  .replace(/(\d) ft (?=(?:action|flood|minor|moderate|major)\b)/g,'$1-foot ')
  .replace(/(\d) (ft|in|mph|cfs|acre-ft)\b(?! the\b)/g,(_,n,u)=>`${n} ${UNITS[u]}`)
  .replace(/\bRd\b/g,'Road').replace(/\bNP\b/g,'National Park').replace(/\bNWS\b/g,'Weather Service').replace(/ – /g,' to ').replace(/ - /g,', ').replace(/\s+/g,' ').trim();
}
const upper=t=>t?t[0].toUpperCase()+t.slice(1):'',stop=t=>{const s=upper(t.trim());return !s||/[.!?]$/.test(s)?s:s+'.';};
const list=names=>names.length<2?names.join(''):`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`;
const sentences=(text,n)=>(text??'').split(/(?<=[.!?])\s+(?=[A-Z])/).slice(0,n).join(' ');
const an=name=>`${/^[AEIOU]/.test(name)?'an':'a'} ${name}`;
const clock=ms=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'long',hour:'numeric',minute:'2-digit'}).format(ms).replace(' at ',' ').replace(':00','');

/** @typedef {{what:string,where:string,when:string,source:string}} Facts
 *  @typedef {{label:string,text:string}} Part
 *  @typedef {'phone'|'text'|'briefing'} Form */

/** An area to watch. @param {any} area WatchArea @returns {Facts} */
export function areaFacts(area){
 const {headline,text,source}=area.card,cities=area.who.cities.map(c=>c.name);
 if(area.id.startsWith('burn-scar:')){
  const slide=/^Mudslides possible\s*(.*)$/.exec(headline);
  return {what:slide?'Mudslides are possible':`${headline}. Mudslides are possible`,where:area.spokenPlace??area.name,when:slide?slide[1]:'Now',
   source:[ratingWords(area.official),slide?'The mudslide risk is our own estimate, not a warning.':'The warning is from the Weather Service.'].join(' ')};
 }
 // "Forecast to pass its action stage Fri 1 AM": the time has its own line.
 const m=/^(.*?)\s*((?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) )?\d{1,2}(?::\d\d)? [AP]M|now)$/.exec(headline);
 return {what:`${area.name} is ${(m?m[1]:headline).replace(/^[A-Z]/,c=>c.toLowerCase())}. ${text}`,where:cities.length?`${area.name}, which affects ${list(cities)}`:area.name,when:m?m[2]:'No time in the forecast',
  source:{'NWS forecast':'This is the Weather Service river forecast.','NWS river gauge':'This is the Weather Service river gauge.','Reservoir reading':"This is the reservoir's own reading."}[source]??source};
}
/** Adds who is in the area to where it is. What was checked with nothing found is left to the screen, to keep it short.
 *  @param {Facts} facts @param {import('./who-affected.js').Affected|null} people @returns {Facts} */
export const withPeople=(facts,people)=>people?{...facts,where:[stop(facts.where),people.line&&`${people.label}: ${people.line}`,people.gaps.replace('Still checking','Not checked yet')].filter(Boolean).join(' ')}:facts;
/** The rating sentence the agency email uses, turned to be said out loud. */
const ratingWords=official=>(official??'').replace(/^NWS Hanford rating for (.+?), all hazards: (.+) \(issued (.+)\)\.$/,'The Weather Service rates $1 $2 for all storm hazards, issued $3.');
/** A long list of forecast zones tells a listener little: the first one and how many more. */
const MANY=/^([^,]+), .* and (\d+) more areas$/;
const amountWords=c=>{
 const a=alertAmounts(c),where=[...new Set(a.map(x=>x.where))],say=x=>x.label==='Snow'?`${x.value.toLowerCase()} of snow`:`gusts ${x.value.toLowerCase()}`;
 if(!a.length)return '';
 return where.length===1?`${a.map(say).join(' and ')}${where[0]?` ${where[0]}`:''}`:a.map(x=>`${say(x)}${x.where?` ${x.where}`:''}`).join(', and ');
};
/** One NWS alert. The words on danger and travel are NWS's own. @returns {Facts} */
export function alertFacts(concern,now=Date.now()){
 const glance=alertGlance(concern,now),travel=glance?.rows.find(r=>r.label==='Travel'),amounts=amountWords(concern);
 return {what:[stop(`${concern.name}: ${glance?.headline??''}`.replace(/: $/,'')),amounts&&stop(amounts),travel&&stop(`Travel could be ${travel.value.toLowerCase()}`)].filter(Boolean).join(' '),
  where:alertWhere(concern),when:alertWhen(concern,now),source:`This is an official Weather Service ${/\b(warning|watch|advisory|statement)$/i.exec(concern.name)?.[1].toLowerCase()??'alert'}.`};
}
/** The six hours with the most rain at one place. @param {{blocks:{start:number,end:number,value:number|null}[]}|null} rain null when it could not be read */
export function heaviestRain(rain,now=Date.now()){
 const blocks=rain?.blocks?.filter(b=>b.end>now)??[];
 if(!blocks.length||!blocks.every(b=>Number.isFinite(b.value)))return 'The time of the heaviest rain could not be checked';
 const top=blocks.reduce((a,b)=>b.value>a.value?b:a);
 if(top.value<.05)return 'Little or no rain is forecast there';
 const [from,to]=[clock(Math.max(top.start,now)),clock(top.end)],day=from.split(' ')[0];
 return `Heaviest rain there is ${top.start<=now?'now':from} to ${to.startsWith(day+' ')?to.slice(day.length+1):to}`;
}
/** What NWS itself tells people to do, whole sentences only. */
export const alertAsk=concern=>sentences(concern.guidance?.instruction,2);

/** The whole county, short enough to read in about half a minute: the alerts, the places to watch, the heaviest rain and the official rating.
 *  @param {{alerts:any[],areas:any[],risk:{line:string,detail:string}|null,peak:string,flood:string,until:string,alertsMissing:boolean,power?:string,unread?:string[]}} input unread names what was not checked @returns {Facts} */
export function countyFacts({alerts,areas,risk,peak,flood,until,alertsMissing,power='',unread=[]},now=Date.now()){
 const live=rankAlerts(alerts.filter(c=>c.kind==='alert'&&!(c.alertTiming?.end<=now)),now),names=[...new Set(live.map(c=>c.name))],active=live.filter(c=>!(c.alertTiming?.start>now));
 const top=names.slice(0,3),begun=top.every(n=>active.some(c=>c.name===n)),worst=live.find(c=>alertAmounts(c).length),scars=areas.filter(a=>a.id.startsWith('burn-scar:')),water=areas.filter(a=>!scars.includes(a));
 const more=names.length-top.length;
 return {
  what:[!live.length?(alertsMissing?'':'No Weather Service alert is out for the county now.'):`${upper(list(top.map(an)))}${more?` and ${more} more alert${more>1?'s':''}`:''} ${names.length>1?'are':'is'} ${begun?'in effect':'out'}.`,
   worst?stop(`The ${worst.name} calls for ${amountWords(worst)}`):'',flood?stop(flood.replace(/, \d+% or more in places$/,'')):''].filter(Boolean).join(' '),
  where:[...top.slice(0,2).map(name=>{const same=live.filter(c=>c.name===name),zones=[...new Set(same.flatMap(c=>c.alertZones??[]))];
    return `${name}: ${alertWhere({...same[0],alertZones:zones}).replace(MANY,(all,first,n)=>Number(n)>4?`${first} and ${Number(n)+1} more areas`:all)}.`;}),
   scars.length?`Mudslides are possible at the ${list(scars.map(a=>a.name.replace(/ burn scar$/,'')))} burn scar${scars.length>1?'s':''}.`:'',water.length?`High water to watch: ${list(water.map(a=>a.name))}.`:'',power].filter(Boolean).join(' ')||(unread.length?'':'No place is on our watch list now. That does not mean all clear.'),
  when:[until?stop(live.length?upper(until):until):'',peak?stop(peak):''].filter(Boolean).join(' ')||'No time to give',
  source:[risk?`The Weather Service rates ${risk.line.replace(/^NWS risk (\S+): (.*)$/,'the risk $1: $2')}, ${risk.detail.split(', ').at(-1)}.`:live.length?'The alerts are official Weather Service alerts.':'',scars.length?'The mudslide risk is our own estimate.':'',unread.length?`Not checked yet: ${list(unread)}.`:''].filter(Boolean).join(' ')||'Weather Service forecast.',
 };
}
/** The six parts in the words for one way of telling it. `ask` and `reply` are what the person typed; an empty ask is left out, never made up.
 *  @param {{facts:Facts,form:Form,to?:string,ask?:string,callback?:string,alertsMissing?:boolean}} input
 *  @returns {{parts:Part[],copy:string,seconds:number}} */
export function sayIt({facts,form,to='',ask='',callback='',alertsMissing=false},now=Date.now()){
 const say=t=>stop(spoken(t)),phone=form==='phone',call=callback.trim();
 const parts=[
  {label:'What',text:(phone?`${to?`${to}, this`:'This'} is the Fresno County EOC. `:'')+say(facts.what)},
  {label:'Where',text:say(facts.where)},{label:'When',text:say(facts.when)},
  {label:'Who says so',text:say(facts.source)+(alertsMissing?' Our latest alert check did not finish, so confirm at weather.gov.':'')},
  ...(ask.trim()?[{label:'What to do',text:say(ask)}]:[]),
  {label:'How to reply',text:[call?`Call ${call} with questions or changes.`:'',phone?'Please read that back to me.':''].filter(Boolean).join(' ')},
 ].filter(p=>p.text);
 const words=parts.map(p=>p.text).join(' '),as=`${clock(now)}`;
 return {parts,seconds:Math.max(5,Math.round(words.split(/\s+/).length/2.5/5)*5),
  copy:phone?words:form==='text'?`Fresno County EOC, ${as}: ${words}`:[`Fresno County EOC briefing, as of ${as}`,...parts.map(p=>`${p.label}: ${p.text}`)].join('\n')};
}
