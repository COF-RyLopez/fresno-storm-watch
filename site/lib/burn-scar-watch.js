/** Decide which burn scars need watching now, and the few words each one needs. Pure: no map, no page.
 *  A scar appears by itself when an NWS warning covers it, forecast rain reaches the USGS limit in enough of its drainages, or heavy rain
 *  is forecast on soaked ground within three days. */

import {advisoryMatches} from './command-model.js';
import {contactFor} from './watch-areas.js';

/** Our own choice, not a USGS or NWS rule: fewer drainages than this comes and goes between hourly model runs. */
export const SHARE_TO_SHOW=.05;
/** Also our own choice: a day is raised when at least half the scar's drainages get an inch or more of rain on soaked ground. */
export const SHARE_WET=.5;
const DAYS_AHEAD=4,DAYS_THAT_SHOW=3; // columns in the panel, and how near a raised day must be to bring a scar up by itself
const HOUR=3600000,MAX_AGE_MS=6*HOUR,MAX_WET_MS=24*HOUR,MAX_NWS_MS=30*HOUR,MAX_LULL_MS=6*HOUR,ZONE='America/Los_Angeles';
const WARNINGS=new Set(['Flash Flood Warning','Flash Flood Statement','Debris Flow Warning']);
/** Hand-kept, from Forest Service road records, the County street layer and public stream maps, read 2026-12-29. `agency` names an
 *  entry in water-contacts.json. A creek crossing is where a mapped stream meets the road: nobody has confirmed what pipe is there. */
const PLACES={
  'burn-scar-garnet-2025':{nws:'sierra',bringIn:[['county','Leads outside cities'],['usfs','Burned land and forest roads'],['pge','Balch Camp and Balch Power House, downhill']],
    roads:['Black Rock, Ross Crossing and McKinley Grove roads cross the scar. Forest Service road records list them as Forest Service maintained.',
      'Its water reaches a County road at the Kings River bridge on Trimmer Springs Rd.'],below:'Balch Camp is downhill.',spoken:'The Garnet burn scar. Balch Camp and Balch Power House are downhill.',landmarks:[['Balch Camp',[-119.123,36.905]]]},
  'burn-scar-basin-2024':{nws:'sierra',bringIn:[['county','Leads outside cities'],['roads','Trimmer Springs Rd, below the scar'],['usfs','Burned land and forest roads']],
    roads:['Trimmer Springs Rd runs below the scar for about 5 miles west of the Kings River bridge. County street records mark it County maintained.',
      'Creeks to check first: Sycamore Springs Creek (1.4 miles west of the bridge), Lower Rancheria Creek (2.6 miles) and an unnamed creek (1.2 miles).',
      'These are places where a mapped stream meets the road. No culvert list was checked, so others may be missing.'],below:'Trimmer Springs Rd runs below the scar.',spoken:'Trimmer Springs Road, the 5 miles west of the Kings River bridge, below the Basin burn scar.'},
  'burn-scar-salt-2025':{nws:'valley',spoken:'The Salt burn scar, in the hills about 10 miles south of Coalinga.',bringIn:[['county','Leads outside cities']],roads:[]},
};

/** Hand-kept lines on the roads below a scar, for the email Worker. @param {string} id */
export const roadsBelow=id=>PLACES[id]?.roads??[];

const format=(options,ms)=>new Intl.DateTimeFormat('en-US',{timeZone:ZONE,...options}).format(ms);
const day=ms=>format({weekday:'short'},ms),hour=ms=>format({hour:'numeric'},ms);

/** When enough drainages are at their limit, from now on: the first stretch, bridging lulls of a few hours, and the worst hour of all.
 *  A later stretch days away is not joined to it. @returns {{start:number,end:number,worst:number}|null} */
export function riskWindow(over,hourEnds,total,now){
  if(over?.length!==hourEnds?.length)return null;
  const ahead=over.map((count,i)=>({count,end:Date.parse(hourEnds[i])})).filter(h=>h.count&&h.end>now);
  const enough=ahead.filter(h=>h.count/total>=SHARE_TO_SHOW),hours=enough.length?enough:ahead;
  if(!hours.length)return null;
  let last=0;while(hours[last+1]&&hours[last+1].end-hours[last].end<=MAX_LULL_MS+HOUR)last++;
  return {start:hours[0].end-HOUR,end:hours[last].end,worst:hours.reduce((a,b)=>b.count>a.count?b:a).end-HOUR};
}
/** "now to 4 PM", "Wed 9 AM to 4 PM", "Wed 9 PM to Thu 2 AM". */
export function windowText({start,end},now){
  const from=start<=now?now:start;
  return `${start<=now?'now':`${day(start)} ${hour(start)}`} to ${day(end)===day(from)?'':`${day(end)} `}${hour(end)}`;
}

const DATE=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const dateOf=ms=>DATE.format(ms);
/** Pacific calendar dates from today. Noon UTC keeps each step inside its own day through clock changes. */
export const datesAhead=(now,count)=>{const first=Date.parse(`${dateOf(now)}T12:00:00Z`);return Array.from({length:count},(_,i)=>new Date(first+i*24*HOUR).toISOString().slice(0,10));};
const dayName=date=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short'}).format(Date.parse(`${date}T12:00:00Z`));
const spoken=list=>list.length<2?list.join(''):`${list.slice(0,-1).join(', ')} and ${list.at(-1)}`;

/** Our level for each day from today: 2 high (drainages reach their USGS limit), 1 raised (rain on soaked ground), 0 low, null not checked.
 * @param {any} rain one scar in burn-scars-latest.json, or null @param {string[]} hourEnds @param {number} total @returns {(0|1|2|null)[]} */
export function dayLevels(rain,hourEnds,total,now,count=DAYS_AHEAD){
  const issued=Date.parse(rain?.wetGround?.issued),wet=issued<=now&&now-issued<=MAX_WET_MS?rain.wetGround.days:[];
  const high=new Set((rain?.over?.length===hourEnds?.length?rain?.over??[]:[]).flatMap((n,i)=>{const end=Date.parse(hourEnds[i]);return end>now&&n/total>=SHARE_TO_SHOW?[dateOf(end-HOUR)]:[];}));
  return datesAhead(now,count).map(date=>{
    if(high.has(date))return 2;
    const day=wet.find(d=>dateOf(Date.parse(d.start))===date);
    return day?day.share>=SHARE_WET?1:0:null;
  });
}
const NWS_RANK={Extreme:2,Major:2,Moderate:1,Minor:0,None:0},NWS_PLACE={sierra:'the Sierra',valley:'the Valley and Coast Range'};
/** The NWS's own words for each day, from the risk table in its public briefing. Null when it is old or was not read.
 * @param {any} briefing hanford-briefing.json @param {'sierra'|'valley'} place */
export function nwsDays(briefing,place,now,count=DAYS_AHEAD){
  const risk=briefing?.document?.risk,issued=Date.parse(risk?.issued);
  if(!(issued<=now+120000&&now-issued<=MAX_NWS_MS)||!Array.isArray(risk[place]))return null;
  const words=datesAhead(now,count).map(date=>{const word=risk[place][risk.days.indexOf(date)];return word in NWS_RANK?word:null;});
  return words[0]?{issued,words}:null;
}
const SEVERITY=['None','Minor','Moderate','Major','Extreme'],REGION={sierra:'Sierra',valley:'Valley'};
/** The NWS rating for the opening screen: the worst of the next three days, when it is Major or Extreme anywhere here. Null otherwise, which
 *  also covers a rating that is old or was not read, so its absence is never said to mean low risk.
 *  @param {any} briefing hanford-briefing.json @returns {{line:string,detail:string}|null} */
export function officialRisk(briefing,now=Date.now()){
  const found=Object.keys(REGION).flatMap(place=>{const days=nwsDays(briefing,place,now,DAYS_THAT_SHOW);return days?[{place,...days}]:[];});
  const rank=w=>SEVERITY.indexOf(w),worst=Math.max(-1,...found.flatMap(f=>f.words.map(rank)));
  if(worst<3)return null;
  const day=datesAhead(now,DAYS_AHEAD).findIndex((_,i)=>found.some(f=>rank(f.words[i])===worst)),name=day?dayName(datesAhead(now,DAYS_AHEAD)[day]):'today';
  const parts=found.filter(f=>rank(f.words[day])>=2).sort((a,b)=>rank(b.words[day])-rank(a.words[day])).map(f=>`${REGION[f.place]} ${f.words[day]}`);
  return {line:`NWS risk ${name}: ${parts.join(', ')}`,detail:`NWS Hanford rating for all storm hazards, issued ${format({weekday:'short',hour:'numeric',minute:'2-digit'},found[0].issued)}`};
}
/** The same rating as one sentence for a report about one scar. */
function officialWords(nws,place,dates){
  if(!nws)return 'The NWS risk rating could not be read. Check weather.gov/hnx.';
  const days=nws.words.flatMap((w,i)=>w&&SEVERITY.indexOf(w)>=2?[`${dayName(dates[i])} ${w}`]:[]);
  return `NWS Hanford rating for ${place}, all hazards: ${days.length?spoken(days):'nothing above Minor'} (issued ${format({weekday:'short',hour:'numeric',minute:'2-digit'},nws.issued)}).`;
}
/** One plain sentence where the two disagree, and which to follow. '' when they agree. */
export function difference(ours,nws,dates){
  if(!nws)return '';
  const days=test=>spoken(dates.filter((_,i)=>ours[i]!==null&&nws[i]&&test(NWS_RANK[nws[i]]-ours[i])).map(dayName));
  const higher=days(d=>d>0),lower=days(d=>d<0);
  return [higher&&`NWS rates ${higher} higher than we do. Plan on the NWS rating.`,
    lower&&`We rate ${lower} higher than NWS does. Its rating is for the whole region, not this scar.`].filter(Boolean).join(' ');
}

/** Winters since the fire, counting the current one: a rainy season starts in October. @param {string} burned ISO date */
export function winterNumber(burned,now){
  const season=ms=>{const [year,month]=new Date(ms).toISOString().split('-').map(Number);return month>=10?year:year-1;};
  return season(now)-season(Date.parse(burned))+(new Date(burned).getUTCMonth()>=9?1:0);
}
const ordinal=n=>['first','second','third','fourth','fifth'][n-1]??`${n}th`;

/** @param {AbortSignal} [signal] */
export async function loadBurnScars(signal,fetchImpl=fetch){
  const r=await fetchImpl(new URL('../data/burn-scars.json',import.meta.url),{credentials:'omit',signal});
  if(!r.ok)throw Error('Burn scar reference unavailable');
  return r.json();
}

const inRing=([x,y],ring)=>{let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [ax,ay]=ring[i],[bx,by]=ring[j];if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;}
  return inside;};
const polygons=g=>g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
const covers=(geometry,point)=>polygons(geometry).some(([outer,...holes])=>inRing(point,outer)&&!holes.some(hole=>inRing(point,hole)));

/** The warning in effect that covers any part of this scar, or a rated drainage just outside its edge. @param {any} scar @param {any[]} alerts Command's alert records */
export function warningFor(scar,alerts,now){
  const running=a=>a.alertTiming?.end==null||new Date(a.alertTiming.end).getTime()>now;
  return alerts.find(a=>a.kind==='alert'&&WARNINGS.has(a.name)&&running(a)&&(advisoryMatches(a,{geometry:scar.outline})||scar.drainages.some(d=>a.features.some(f=>covers(f.geometry,d.point)))))??null;
}

/** The record a tap opens: the fire's own entry among the burn perimeters, or a plain one made here when those did not load.
 * @param {any} scar @param {any} context command-context.json, or null */
export function scarRecordId(scar,context){
  const fire=context?.burnScars?.features?.find(f=>f.properties.name===scar.fire&&f.properties.year===Number(scar.burned.slice(0,4)));
  return fire?.properties.id??scar.id;
}
/** Records for rated scars that the perimeter reference lacks, so a scar at risk can always be opened. */
export function scarRecords(reference,context){
  return (reference?.scars??[]).filter(scar=>scarRecordId(scar,context)===scar.id).map(scar=>({id:scar.id,kind:'burn-scar',group:3,review:false,name:scar.name,
    time:Date.parse(scar.issued),timeLabel:'USGS assessment',change:'USGS-rated burn scar',quality:'Not a current debris-flow hazard map',
    nextAction:'Review short-duration rainfall and NWS instructions',details:[],evidence:[],links:[{label:'USGS assessment',url:scar.source}],revision:scar.issued,
    features:[{type:'Feature',id:scar.id,geometry:scar.outline,properties:{id:scar.id,kind:'burn-scar',color:'#cda986',hoverText:scar.name}}]}));
}
/** True when there is no forecast check recent enough to say a scar is quiet. */
export const forecastOverdue=(forecast,now=Date.now())=>{const made=Date.parse(forecast?.generatedAt);return !(forecast?.schemaVersion===1&&made<=now+120000&&now-made<=MAX_AGE_MS);};

/** @param {{reference:any,forecast:any,briefing?:any,alerts?:any[],context?:any,contacts?:any}} input @param {number} [now]
 *  @returns {import('./watch-areas.js').WatchArea[]} Scars to watch, in the shape every area uses (docs/watch-areas.md). */
export function burnScarAreas({reference,forecast,briefing=null,alerts=[],context=null,contacts=null},now=Date.now()){
  if(reference?.schemaVersion!==1||!Array.isArray(reference.scars))throw Error('Burn scar reference is invalid');
  const usable=!forecastOverdue(forecast,now),areas=[];
  for(const scar of reference.scars){
    const rain=usable?forecast.scars.find(s=>s.id===scar.id&&s.drainages===scar.drainages.length):null;
    const reached=rain&&Date.parse(rain.lastHourEnd)>now?rain.reached:[],total=scar.drainages.length;
    const enough=reached.length/total>=SHARE_TO_SHOW,warning=warningFor(scar,alerts,now);
    const place=PLACES[scar.id],dates=datesAhead(now,DAYS_AHEAD),ours=dayLevels(rain,forecast?.hourEnds,total,now);
    const raised=dates.filter((_,i)=>ours[i]===1),wetSoon=ours.slice(0,DAYS_THAT_SHOW).includes(1),wetDays=spoken(raised.map(dayName));
    if(!warning&&!enough&&!wetSoon)continue;
    const risk=enough?riskWindow(rain.over,forecast.hourEnds,total,now):null,when=risk?` ${windowText(risk,now)}`:'';
    // The hour under way is "now", and a one-hour stretch has no worst part to name.
    const worst=risk&&risk.worst>now&&risk.end-risk.start>HOUR?`, worst ${day(risk.worst)===day(Math.max(risk.start,now))?'':`${day(risk.worst)} `}about ${hour(risk.worst)}`:'';
    const reason=warning?`${warning.name} in effect`:enough?`Heavy rain could start mudslides${when}${worst}`:`Rain on soaked ground could start mudslides ${wetDays}`;
    const nws=nwsDays(briefing,place?.nws,now),differ=difference(ours,nws?.words,dates);
    const onSnow=!!rain&&rain.rainOnSnow.share>=SHARE_TO_SHOW,winter=winterNumber(scar.burned,now);
    const inches=v=>`${v.toFixed(1)} in`;
    const note=[winter>1&&(enough||onSnow)?`Limits assume a fresh burn. This is its ${ordinal(winter)} winter, so the risk may be lower.`:'',
      onSnow?'Rain is also forecast on top of snow in part of the scar. The limits do not count melting snow, which may raise the risk.':''].filter(Boolean).join(' ');
    const contact=([agency,role])=>contactFor(contacts,{agency,role})??[];
    const red=reached.length&&(enough||warning)?`${worst?`Worst ${worst.slice(8)}. `:''}Red marks the slopes where forecast rain reaches the USGS limit.`:'';
    const card={source:warning?'NWS warning':'Our estimate',headline:warning?reason:enough?`Mudslides possible${when}`:`Mudslides possible ${wetDays}`,
      // A check that failed is said on the card itself, never behind a button.
      text:[rain?'':'Forecast rain over this scar could not be checked.',red||(warning?'':'Rain is forecast on soaked ground.'),place?.below].filter(Boolean).join(' '),
      strip:{note:nws?`NWS rating for all hazards in ${NWS_PLACE[place.nws]}`:'The NWS rating could not be read. Check weather.gov/hnx.',
        cells:nws?nws.words.map((w,i)=>({label:dayName(dates[i]),value:w??'Not given',level:w?NWS_RANK[w]:null})):[]}};
    areas.push({spokenPlace:place?.spoken??scar.name,official:officialWords(nws,NWS_PLACE[place?.nws]??'this area',dates),card,label:scar.name.replace(/ burn scar$/i,''),landmarks:place?.landmarks??[],id:scarRecordId(scar,context),key:scar.id,name:scar.name,state:warning?'flood':'action',reason,
      short:warning?warning.name:enough?`Mudslide risk${when}`:`Raised risk ${wetDays}`,
      headline:[`${reason}.`,enough?`${reached.length} of ${total} drainages reach the USGS limit.`:'',(warning||enough)&&raised.length?`Raised ${wetDays} too: rain on soaked ground.`:''].filter(Boolean).join(' '),
      time:warning?now:Math.max(risk?.start??(enough||ours[0]===1?now:Date.parse(`${raised[0]}T12:00:00Z`)),now),point:middle(scar,reached),outline:scar.outline,
      fills:reached.flatMap(i=>scar.drainages[i].area),
      levels:{note:differ,days:dates.map(dayName),rows:[
        {name:'NWS Hanford',note:nws?`Official. All hazards in ${NWS_PLACE[place.nws]}, ${format({weekday:'short',hour:'numeric',minute:'2-digit'},nws.issued)}`:'No current rating could be read. Check weather.gov/hnx.',
          cells:nws?nws.words.map(w=>({text:w??'Not given',level:w?NWS_RANK[w]:null})):[]},
        {name:'Our estimate',note:'This scar only. Not a warning',cells:ours.map(level=>({text:level===null?'No data':['Low','Raised','High'][level],level}))}]},
      rows:rain?[{label:'Heaviest hour forecast',value:inches(rain.peakHour),note:'at the wettest spot'},{label:'USGS limit for one hour',value:inches(rain.typicalLimit),note:'typical drainage, fresh burn'}]:[],
      caption:reached.length?'Red: drainages forecast to reach the USGS limit':reason,
      source:rain?'Mudslide risk is our own check of NOAA forecast rain against USGS limits and of how wet the ground is. It is not an official forecast or a warning.':'Forecast rain over this scar could not be checked.',
      quality:rain?`NOAA HRRR forecast, run ${format({weekday:'short',hour:'numeric'},Date.parse(forecast.runs.at(-1)))}. A forecast check, not a warning.`:'Forecast rain over this scar could not be checked.',
      folds:[...(place?.roads.length?[{title:'Roads and crossings below',lines:place.roads}]:[]),
        ...(rain?.radar?[{title:'Rain so far, by radar',lines:[`About ${inches(rain.radar.typical)} across the scar and up to ${inches(rain.radar.most)} during the ${rain.radar.hours} hours to ${format({weekday:'short',hour:'numeric'},Date.parse(rain.radar.valid))}. Radar can miss rain in the mountains.`]}]:[]),
        {title:'How the limit works',lines:['USGS rated each small drainage right after the fire: the rain in one hour that gave a mudslide a 50% chance. Drainages forecast to reach it are red on the map.',
          `A scar shows here when a flash flood warning covers it, or when at least ${SHARE_TO_SHOW*100}% of its drainages reach their limit. That share is our own choice, not a USGS rule.`,
          `High means drainages reach that limit. Raised means an inch or more of rain in a day on ground wetter than on three of four past winter days, over at least half the scar. Raised is also our own choice.`],
          links:[{label:'USGS assessment for this fire',url:scar.source}]}],
      who:{bringIn:(place?.bringIn??[['county','Leads outside cities']]).flatMap(contact),cities:[],note:note||null,owners:[],lead:'',sources:[]}});
  }
  return areas;
}

/** A real drainage point nearest the middle of those at their limit, so the card sits on the scar. */
function middle(scar,reached){
  const points=(reached.length?reached.map(i=>scar.drainages[i]):scar.drainages).map(d=>d.point);
  const [x,y]=[0,1].map(k=>points.reduce((sum,p)=>sum+p[k],0)/points.length);
  return points.reduce((best,p)=>Math.hypot(p[0]-x,p[1]-y)<Math.hypot(best[0]-x,best[1]-y)?p:best);
}
