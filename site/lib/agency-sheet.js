/** One agency's page for the status PDF: what we see at the place it looks after, what to watch, and boxes for its answers. It is the same
 *  page the cities get (command/src/city-pdf.ts) and the same facts and asks as the email. Pure. docs/agency-reports.md has the rules. */
import {alertWhen} from './alert-list.js';
import {areaLink} from './agency-report.js';
import {measuredRain,sheetFile} from './city-sheet.js';
import {shortTime} from './weather-answers.js';

const format=(options,ms)=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',...options}).format(ms);
/** @param {{area:any,to:{name:string,short:string,role:string,spot:any},asks:string[],by?:string,from?:string,lines?:string[],level?:any,title?:string|null,rain?:any,
 *   alerts?:any[],alertsMissing?:boolean,contacts:any,href:string}} input `level` and `title` are the creek point nearest the agency's place, `rain` is
 *   loadMeasuredRain() or null, `lines` are the email's forecast lines.
 *  @returns {import('./city-sheet.js').Sheet} */
export function agencySheet({area,to,asks,by='',from='',lines=[],level=null,title=null,rain=null,alerts=[],alertsMissing=false,contacts,href},now=Date.now()){
 const eoc=contacts.agencies.county,today=format({weekday:'short',month:'short',day:'numeric'},now),place=to.spot?.name??area.name,seen=[],missing=[];
 const reading=level?.observed?.at(-1),wet=measuredRain(to.spot?.at??area.point,rain,now);
 if(reading)seen.push({label:'Creek now',value:`${reading.value.toFixed(1)} ${level.units}`,note:`${title??area.name}, ${shortTime(reading.time,now)}`});
 if(wet)seen.push({label:'Rain so far',value:wet.inches===0?'None':wet.inches<.05?'Under 0.1 in':`${wet.inches.toFixed(1)} in`,note:`24 hours through ${shortTime(wet.through,now)}, at ${place} (NOAA radar and gauges)`});
 else missing.push('measured rain');
 if(!lines.some(l=>l.startsWith('Rain at ')))missing.push('the rain forecast');
 const running=alerts.filter(a=>a.alertTiming?.end==null||a.alertTiming.end>now),needs=asks.map(a=>a.trim()).filter(Boolean);
 return {id:`${area.id}-${to.short}`.replace(/[^a-zA-Z0-9-]+/g,'-'),city:to.short,title:`${area.name}: ${to.short}`,
  asOf:`As of ${today}, ${format({hour:'numeric',minute:'2-digit'},now)} Pacific`,
  now:seen,
  gaps:[...(missing.length?[`Could not be checked: ${missing.join(', ')}.`]:[]),`Why you: ${to.role}.`],
  ahead:[{label:'Area to watch',value:area.name,note:area.headline},
   ...(area.official?[{label:'Official rating',value:'NWS Hanford',note:area.official}]:[]),
   ...(area.rows??[]).map(r=>({label:'Mudslide check',value:r.value,note:`${r.label.toLowerCase().replace('usgs','USGS')}, ${r.note}`})),
   ...lines.map(l=>{const i=l.indexOf(': ');return {label:'Forecast',value:l.slice(0,i),note:l[i+2].toUpperCase()+l.slice(i+3)};}),
   ...running.map(a=>({label:'NWS alert',value:a.name,note:`${alertWhen(a,now)}${a.note?`. ${a.note}`:''}`})),
   ...(alertsMissing?[{label:'Not checked',value:'NWS alerts',note:'The latest check is missing or failed. Check weather.gov'}]:[])],
  questions:[...needs.map((label,i)=>({name:`ask${i+1}`,label:i===0&&by.trim()?`${label} (${by.trim()})`:label,kind:/** @type {'text'} */('text'),lines:label===contacts.contactAsk?1:2})),
   {name:'worst',label:'Is anything above wrong or missing?',kind:'text',lines:2},{name:'by',label:'Filled in by, phone, and time',kind:'text',lines:1}],
  link:areaLink(area.id,href),
  closing:[`${from.trim()?`Sent by ${from.trim()}. `:''}Reply to the email this came with, or call ${eoc.name} at ${eoc.phone}${eoc.afterHours?` (after hours ${eoc.afterHours})`:''}. Do not post a filled-in sheet online.`,
   `Times without a day are for ${today}. ${area.source??''} Forecasts change, so check the link before acting.`.replace(/ {2,}/g,' ')]};
}
export const agencyFile=(area,to,now=Date.now())=>sheetFile(`${area.name} ${to.short}`,now);
