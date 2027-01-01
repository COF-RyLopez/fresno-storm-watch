/** What the focus view says about the one alert or area that is open: its name, whose words these are, what and when, and one line on what is
 *  in the way. Pure: no map, no page. docs/command-weather-layout.md, "One alert at a time". */
import {alertAmounts,alertGlance,nwsAlertColor,alertWhen,alertWhere,rankAlerts} from './alert-list.js';
import {advisoryForecastMode} from './command-model.js';
import {snowAdvisoryCandidate} from './command-snow.js';

/** `level` colors a cell: 0 quiet, 1 raised, 2 high, null when there is nothing to rate.
 * @typedef {{label:string,value:string,level:0|1|2|null}} Cell
 * `lower` is for a forecast that dropped: grey, never the color of a warning.
 * @typedef {{tag:string,lower?:boolean,table:{columns:string[],rows:string[][]}|null,note:string|null}} CardChange
 * @typedef {{source:string,headline:string,text:string,strip:{note:string,cells:Cell[]}|null}} AreaWords
 * @typedef {AreaWords&{name:string,tone:'area'|'alert',gap:string|null,forecast:string|null,swatch:string|null}} FocusCard */

const FORECASTS={rain:'Rain forecast',gust:'Wind forecast','snow-forecast':'Snow forecast',radar:'Radar',clouds:'Cloud forecast'};
/** The button that puts an alert's own weather on the map, or null when Command has no layer for it. @returns {string|null} */
export function forecastButton(concern){
 const mode=advisoryForecastMode(concern);
 return mode?FORECASTS[mode]:snowAdvisoryCandidate(concern)?FORECASTS['snow-forecast']:null;
}
const KIND=/\b(warning|watch|advisory|statement)$/i;

/** @param {any} concern the open record @param {import('./watch-areas.js').WatchArea|undefined} area the area it is, if any
 *  @returns {FocusCard} */
export function focusCard(concern,area,now=Date.now()){
 if(area)return {name:area.name,tone:'area',gap:null,forecast:null,swatch:null,...area.card,
  text:[area.card.text,area.who.cities.length?`${area.who.cities.length>1?'Cities':'City'} affected: ${area.who.cities.map(c=>c.name).join(', ')}.`:''].filter(Boolean).join(' ')};
 const glance=alertGlance(concern,now),kind=KIND.exec(concern.name)?.[1].toLowerCase(),when=alertWhen(concern,now);
 const travel=glance?.rows.find(r=>r.label==='Travel');
 const amounts=alertAmounts(concern),where=[...new Set(amounts.map(a=>a.where).filter(Boolean))];
 const cells=[...(concern.guidance?.tags??[]).map(t=>({label:t.label,value:t.value[0].toUpperCase()+t.value.slice(1).toLowerCase(),level:/** @type {2} */(2)})),
  ...amounts.map(a=>({label:a.label,value:a.value,level:/** @type {2|1} */(kind==='warning'?2:1)}))];
 return {name:concern.name,tone:'alert',swatch:nwsAlertColor(concern.name),source:kind?`NWS ${kind}`:'National Weather Service',headline:when,
  text:[glance?.headline??'',travel?`Travel: ${travel.value[0].toLowerCase()}${travel.value.slice(1)}.`:'',concern.mapGap?'':`Where: ${alertWhere(concern)}.`].filter(Boolean).join(' '),
  strip:cells.length?{note:`From the NWS ${kind??'alert'}${where.length?`. Highest amounts ${where.join(' and ')}`:''}`,cells}:null,
  // An outline that is missing or only approximate is said on the card, with the places in words.
  gap:concern.mapGap?`${concern.features?.length?'Whole forecast zones shown. The alert may cover only part.':concern.mapGap} Where: ${alertWhere(concern)}.`:null,forecast:forecastButton(concern)};
}
/** Everything that can be open, in the order Next walks through it: areas first, as in the list, then alerts in effect.
 * @param {{id:string,name:string}[]} areas @param {any[]} concerns @returns {{id:string,name:string}[]} */
export function focusOrder(areas,concerns,now=Date.now()){
 const seen=new Set();
 return [...areas,...rankAlerts(concerns.filter(c=>c.kind==='alert'),now)].filter(x=>!seen.has(x.id)&&seen.add(x.id)).map(({id,name})=>({id,name}));
}
/** The one after `id`, back to the first after the last; null when there is no other. @param {{id:string,name:string}[]} order */
export function focusNext(order,id){
 const i=order.findIndex(x=>x.id===id),next=order[(i+1)%order.length];
 return next&&next.id!==id?next:null;
}
