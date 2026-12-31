/** The words on a city's status sheet: what Command sees inside the city, what is coming, and the questions the city answers. Pure except
 *  loadMeasuredRain; command/src/city-pdf.ts draws it. A source that failed is named, and "nothing seen" is never "nothing happened".
 *  docs/cities.md has the rules. */
import {alertWhen} from './alert-list.js';
import {advisoryMatches} from './command-model.js';
import {cityRows,coverageNote} from './city-model.js';
import {mrmsReason,validateMrmsGrid,validateMrmsManifest} from './mrms-model.js';
import {shortTime} from './weather-answers.js';

const HOUR=3600000,DAY=24*HOUR,ZONE='America/Los_Angeles';
const format=(options,ms)=>new Intl.DateTimeFormat('en-US',{timeZone:ZONE,...options}).format(ms);
const plural=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`;
/** Collected snapshots are republished every 15 to 30 minutes; an older one may have missed what is happening now. */
const SNAPSHOT_AGE=2*HOUR;
const WAZE=['Flooding','Road closed','Hazard on road'];

/** @typedef {{label:string,value:string,note?:string}} SheetRow */
/** @typedef {{name:string,label:string,kind:'one'|'many'|'text',options?:string[],lines?:number}} Question */

/** A page of the status PDF, for a city or an agency.
 * @typedef {{id:string,city:string,title:string,asOf:string,now:SheetRow[],gaps:string[],ahead:SheetRow[],questions:Question[],link:string,closing:string[]}} Sheet */

/** The city's own part. Options are short, so the sheet can be filled in on a phone in a minute. @type {Question[]} */
export const QUESTIONS=[
 {name:'status',label:'How is the city doing?',kind:'one',options:['Normal','Watching','Responding','Need help']},
 {name:'eoc',label:'Is the city EOC open?',kind:'one',options:['No','Partly','Yes']},
 {name:'happening',label:'What is happening? Mark all that apply.',kind:'many',options:['Street flooding','Creek or canal high','Power out','Roads closed','Trees down','Homes affected']},
 {name:'worst',label:'Where is it worst? Is anything above wrong or missing?',kind:'text',lines:2},
 {name:'sandbags',label:'Are sandbags available?',kind:'one',options:['Yes','Running low','No']},
 {name:'shelter',label:'Is a shelter or warming center open? Where?',kind:'text',lines:1},
 {name:'need',label:'What do you need from the County? This is a heads-up, not an official resource request.',kind:'text',lines:2},
 {name:'by',label:'Filled in by, phone, and time',kind:'text',lines:1},
];

/** The last 24 hours of rain measured by radar and gauges. @returns {Promise<{manifest:any,total:any}>} */
export async function loadMeasuredRain(signal,fetchImpl=fetch){
 const read=async name=>{const r=await fetchImpl(new URL('../data/mrms/'+name,import.meta.url),{credentials:'omit',cache:'no-store',signal});if(!r.ok)throw Error(`Measured rain HTTP ${r.status}`);return r.json();};
 const manifest=validateMrmsManifest(await read('latest.json'));
 const total=await read(manifest.total);
 return {manifest,total:validateMrmsGrid(total,manifest,manifest.frames.at(-1).valid,true)};
}
/** Inches at the grid cell nearest a point; null where there is no coverage or the field is old. */
export function measuredRain(at,rain,now=Date.now()){
 if(!rain||mrmsReason(rain.manifest,now))return null;
 const g=rain.manifest.grid,x=Math.round((at[0]-g.x0)/g.dx),y=Math.round((at[1]-g.y0)/g.dy);
 const inches=x>=0&&x<g.width&&y>=0&&y<g.height?rain.total.rain[y*g.width+x]:null;
 return inches===null?null:{inches,through:Date.parse(rain.total.valid)};
}

/** What Command holds inside one city's outline. @param {{outlook:any,feeds:any,rain:any}} input
 *  @returns {{rows:SheetRow[],clear:string[],missing:string[]}} `clear` are the sources checked with nothing inside the city. */
export function citySightings({outlook,feeds,rain},now=Date.now()){
 const {city}=outlook,rows=[],clear=[],missing=[],when=t=>shortTime(t,now);
 const outline=feeds.mapContext?.cities?.features.find(f=>f.properties.id===city.id),scope={features:[outline]};
 const inside=c=>c.features?.some(f=>advisoryMatches(scope,f));
 const add=(source,ok,list,describe)=>{if(!ok||!outline)missing.push(source);else if(list().length)rows.push(describe(list()));else clear.push(source);};
 const latest=times=>{const known=times.filter(Number.isFinite);return known.length?Math.max(...known):null;};
 const names=(list,name)=>{const all=[...new Set(list.map(name))];return all.slice(0,3).join('; ')+(all.length>3?`; and ${all.length-3} more`:'');};
 const reference=feeds.reference??[],from=prefix=>reference.filter(c=>c.id.startsWith(prefix)&&inside(c));
 const snapshot=(job,id)=>{const s=reference.find(c=>c.id===id);return !feeds.errors[job]&&Number.isFinite(s?.time)&&now-s.time<=SNAPSHOT_AGE&&!/failed|overdue/i.test(s.quality);};

 const wet=measuredRain(city.at,rain,now);
 if(wet)rows.push({label:'Rain so far',value:wet.inches===0?'None':wet.inches<.05?'Under 0.1 in':`${wet.inches.toFixed(1)} in`,note:`24 hours through ${when(wet.through)}, at the city center (NOAA radar and gauges)`});
 else missing.push('measured rain');

 for(const k of outlook.creeks)if(k.now!==null)rows.push({label:'Creek now',value:k.units==='ft'?`${k.now.toFixed(1)} ft`:k.units==='kcfs'?`${Math.round(k.now*1000).toLocaleString('en-US')} cfs`:`${Math.round(k.now).toLocaleString('en-US')} ${k.units}`,note:k.name+(k.now<0?'. Below zero on this gauge means very low water':'')});
 if(city.creeks.length&&(outlook.gaps.includes('Creek levels')||!outlook.creeks.some(k=>k.now!==null)))missing.push('creek levels');
 for(const c of from('sensor:').filter(c=>c.quality==='Automatic reading'))rows.push({label:'Creek sensor',value:c.change.split(' · ')[0],note:`${c.name}, ${when(c.time)} (County sensor)`});

 add('power outages',feeds.checked['River & reservoir evidence']&&!feeds.errors['River & reservoir evidence']&&!feeds.errors['Published source bundle']&&!feeds.power?.error&&!Object.values(feeds.power?.feeds??{}).some(f=>f?.error),
  ()=>feeds.concerns.filter(c=>c.kind==='power'&&inside(c)),list=>{
   const counts=list.map(c=>c.utilityUpdate?.customers),known=counts.filter(Number.isFinite);
   return {label:'Power',value:plural(list.length,'outage area'),note:`${known.length?`${known.reduce((a,b)=>a+b,0).toLocaleString('en-US')} customers${known.length<counts.length?' or more':''}, may extend past the city. `:''}From ${names(list,c=>c.utilityUpdate?.publisher??c.name)}`};
  });
 add('storm calls',snapshot('Storm calls for service','calls'),()=>from('call:').filter(c=>now-c.time<=DAY),
  list=>({label:'Storm calls',value:plural(list.length,'call'),note:`${names(list,c=>c.change.split(' · ')[0])}. Latest ${when(latest(list.map(c=>c.time)))} (CHP and Fresno Fire, last 24 hours)`}));
 add('Waze reports',snapshot('Waze reports','waze'),()=>from('waze:').filter(c=>WAZE.includes(c.change.split(' · ')[0])),
  list=>({label:'Waze',value:plural(list.length,'report'),note:`${names(list,c=>c.name)}. Latest ${when(latest(list.map(c=>c.time)))}. From drivers, not confirmed`}));
 add('County road records',feeds.checked['County roads']&&!feeds.errors['County roads'],()=>feeds.concerns.concat(reference).filter((c,i,all)=>c.kind==='road'&&(c.review||c.oldRecord)&&all.findIndex(x=>x.id===c.id)===i&&inside(c)),
  list=>{
   const recent=list.filter(c=>!c.oldRecord),old=list.length-recent.length,also=old?`${plural(old,'older record')} not confirmed closed or open`:'';
   return recent.length?{label:'Roads',value:plural(recent.length,'County record'),note:`${names(recent,c=>c.name)}. Confirm before use${also?`. Also ${also}`:''}`}
    :{label:'Roads',value:'No recent County record',note:`${also[0].toUpperCase()+also.slice(1)}. Ask Road Maintenance`};
  });
 return {rows,clear,missing};
}

/** Forecast and alerts, in the panel's own numbers. @param {any[]} areas areas to watch (docs/watch-areas.md) that name their cities */
export function cityAhead(outlook,weather,areas=[],now=Date.now()){
 const panel=cityRows(outlook,weather??null,now),alerts=[...new Map([...outlook.own,...outlook.covers].map(a=>[a.id,a])).values()];
 const over=new Set(outlook.over.map(k=>k.record)),pick=label=>panel.filter(r=>r.label===label).map(({label,value,note})=>({label,value,note:note??undefined}));
 return [...pick('Creek'),
  ...areas.filter(a=>!over.has(a.id)&&a.who.cities.some(c=>c.name===outlook.city.name)).map(a=>({label:'Nearby',value:a.name,note:a.headline})),
  ...alerts.map(a=>({label:'NWS alert',value:a.name,note:`${alertWhen(a,now)}. ${coverageNote(outlook,a)}`})),
  ...outlook.unplaced.map(a=>({label:'NWS alert',value:a.name,note:`${alertWhen(a,now)}. Not mapped yet, so it may or may not include ${outlook.city.name}`})),
  ...(!alerts.length&&!outlook.unplaced.length&&!outlook.gaps.includes('NWS alerts')?[{label:'NWS alert',value:'None for this city now'}]:[]),
  ...pick('Rain'),...pick('Gusts'),...pick('Weather'),...pick('Not checked')];
}

/** Everything on one city's page. The heading, closing lines and link match the agency reports (docs/agency-reports.md).
 *  @param {{outlook:any,weather:any,feeds:any,rain:any,areas?:any[],office?:{name:string,phone:string,afterHours?:string}|null,href:string}} input
 *  @returns {Sheet} */
export function citySheet({outlook,weather,feeds,rain,areas=[],office=null,href},now=Date.now()){
 const {city}=outlook,seen=citySightings({outlook,feeds,rain},now),url=new URL(href),today=format({weekday:'short',month:'short',day:'numeric'},now);
 const list=items=>new Intl.ListFormat('en-US').format(items);
 return {id:city.id,city:city.name,title:`${city.name} storm status`,
  asOf:`As of ${today}, ${format({hour:'numeric',minute:'2-digit'},now)} Pacific`,
  now:seen.rows,
  gaps:[...(seen.clear.length?[`Nothing found inside the city: ${list(seen.clear)}. The city’s own calls and crews are not in these sources, so the city may know more.`]:[]),
   ...(seen.missing.length?[`Could not be checked: ${list(seen.missing)}.`]:[])],
  ahead:cityAhead(outlook,weather,areas,now),
  questions:QUESTIONS,
  link:`${url.origin}${url.pathname}#/watch?${new URLSearchParams({place:city.id})}`,
  closing:[`Reply to the email this came with${office?`, or call ${office.name} at ${office.phone}${office.afterHours?` (after hours ${office.afterHours})`:''}`:''}. Do not post a filled-in sheet online.`,
   `Times without a day are for ${today}. Forecasts change, so check the link before acting.`]};
}
/** @param {string} name @returns {string} "coalinga-storm-status-2026-12-30-0720.pdf" */
export const sheetFile=(name,now=Date.now())=>`${name.toLowerCase().replace(/[^a-z0-9]+/g,'-')}-storm-status-${new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,dateStyle:'short',timeStyle:'short'}).format(now).replace(':','').replace(' ','-')}.pdf`;
