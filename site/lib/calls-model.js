/** Storm-related calls for service: CHP's public dispatch log (live) and Fresno Fire's public incident layer (posted about a
 * day late). Storm allowlists, the strict minimised snapshot schema and client rows. Shared by scripts/collect-calls.mjs.
 * No Fresno PD, Sheriff, Clovis or County Fire feed is public; county dispatch access would add one later. */
import {fresh} from './source-health-model.js';

export const CALLS_SOURCE='CHP public dispatch log and Fresno Fire public incident layer';
export const CALLS_NOTE='Dispatch records, not field confirmation. A call shows where help was sent, not how big the problem is, and a call that drops off the CHP log may only mean CHP cleared it.';
export const CHP_FEED='https://media.chp.ca.gov/sa_xml/sa.xml';
/** The same calls as Caltrans QuickMap passes them on: read when CHP's own file comes without Fresno (collect-calls.mjs). */
export const CHP_BACKUP='https://quickmap.dot.ca.gov/data/chp-only.kml';
export const CHP_PAGE='https://cad.chp.ca.gov/';
/** CHP Fresno Communications Center in the statewide log. */
export const CHP_CENTER='FRCC';
/** Area-wide CHP advisories (fog, wind) are logged at the Fresno center's own address; they have no real place. */
export const CHP_CENTER_ADDRESS='1380 E Fortune Ave';
export const FIRE_LAYER='https://services2.arcgis.com/WkBUojyNPhsWOk1W/arcgis/rest/services/Fire_Incident_Data_One_Year_FD/FeatureServer/1';
export const FIRE_DASHBOARD='https://cityoffresno.maps.arcgis.com/apps/dashboards/c58409399fee412386b6751dd1b9f83a';
/** Fresno Fire records are kept this long after the alarm; the layer is posted about a day late, so a shorter window is often empty. */
export const FIRE_WINDOW=7*86400_000;
export const CHP_MAX_AGE=20*60000;
export const FIRE_MAX_AGE=3*3600_000;
/** CHP calls this new get a pulse ring on the 3D map. */
export const NEW_CALL_AGE=30*60000;

export const CALL_CATEGORIES=['Flooding','Trees & debris','Wires & power','Water rescue','Road closed','Weather on road'];
export const CALL_COLORS=Object.freeze({Flooding:'#3fa9f5','Trees & debris':'#7cc46a','Wires & power':'#f2c94c','Water rescue':'#e5484d','Road closed':'#ff8a3d','Weather on road':'#9fb8c8'});
export const CALL_GREY='#7d8790';

/** Fresno Fire dispatch types kept, by category. Medical, alarm and animal calls are never collected. */
export const FIRE_TYPES=Object.freeze({
  'Cit Assist-Flooded Roadway':'Flooding','*WaterProb-StructFlood-No Fire':'Flooding',
  'Cit Assist-Downed Trees/Object':'Trees & debris',
  'Elect Haz-WiresDownNoArcing':'Wires & power','Elect Haz-WiresDownW/Arcing':'Wires & power','*Elect-Power Lines Down':'Wires & power',
  '*Elect-Arcing Power Lines':'Wires & power','*Elect-Arcing Pow Lines w/Haz':'Wires & power','Elect Haz-Transformer out':'Wires & power','Elect Haz-With or Near Water':'Wires & power',
  'Water Rescue-Swift Water':'Water rescue','Water Rescue-Stranded Person':'Water rescue','*Rescue-Water-River/Swift':'Water rescue','*Rescue-Water-Canal/Pond':'Water rescue'
});

// Keywords read from CHP's free-text details. The text itself is never published: it can name people and vehicles.
const KEYWORDS=[['Water rescue',/\b(water rescue|swift ?water|stranded in (the )?water)/i],['Flooding',/\b(flood\w*|standing water|ponding|water (over|across|in) (the )?(rd|road|ln|lns|lanes?|hwy))/i],
  ['Wires & power',/\b(wires?|power ?lines?|poles? down|transformer|arcing|power out(age)?|no power)/i],['Trees & debris',/\b(trees?|limbs?|branch(es)?|(?<!stuck in )(?<!stuck in the )mud|(rock|land|hill) ?slide|slide (blk|block|across|over|on|in)|debris ?flow|boulders?|(?<!the )rocks? (in|on|across|and|over|blk|block)|wash ?out|washed out|sinkhole)/i]];
/** @param {string} text any call type or description @returns {string|null} storm category named by its words, or null. */
export const keywordCategory=text=>KEYWORDS.find(([,re])=>re.test(String(text||'')))?.[0]??null;
/** @param {string} type CHP LogType @param {string[]} details free text @returns {string|null} storm category, or null to drop.
 * Flooding, slide and weather types always count. Hazards, closures, Sig Alerts and dark signals count only when their details name
 * a storm cause; collisions and everything else are dropped (rain raises them, but they are not storm damage). */
export function chpCategory(type,details=[]){
  const t=String(type||'').toUpperCase(),text=details.join(' ').toUpperCase(),hit=KEYWORDS.find(([,re])=>re.test(text))?.[0]??null;
  if(t.startsWith('FLOOD'))return 'Flooding';
  if(t.startsWith('SLIDE'))return 'Trees & debris';
  if(/^(FOG|WIND|SNOW|CHAINS|1013)/.test(t))return 'Weather on road';
  if(/^(1125|SIG|1166)/.test(t))return hit;
  if(t.startsWith('CLOSURE'))return hit?'Road closed':null;
  return null;
}
/** CHP log types that can ever be kept. */
const CHP_TYPES=/^(FLOOD|SLIDE|FOG|WIND|SNOW|CHAINS|1013|1125|SIG|1166|CLOSURE)/i;
/** Readable CHP type: "1125-Traffic Hazard" -> "Traffic hazard". */
export const chpLabel=type=>{const s=String(type||'').replace(/^[0-9A-Z]+-/,'').trim()||String(type||'Call');return s.charAt(0).toUpperCase()+s.slice(1).toLowerCase();};
/** Readable Fresno Fire type: "Cit Assist-Downed Trees/Object" -> "Downed trees/object". */
export const fireLabel=type=>{const s=String(type||'').replace(/^\*/,'').replace(/^[^-]+-/,'').trim()||String(type||'Call');return s.charAt(0).toUpperCase()+s.slice(1).toLowerCase();};

const CALL_KEYS='id,source,ref,category,type,place,lon,lat,areaWide,reportedAt,clearedAt';
const COUNT_KEYS=['logs','kept','notStormRelevant','outsideCounty','noLocation'];
const iso=(v,now)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now+120000;
const rounded=(v,places)=>Number.isFinite(v)&&Math.round(v*10**places)/10**places===v;
const sourceState=(s,now)=>s&&(s.checkedAt===null||iso(s.checkedAt,now))&&(s.error===null||typeof s.error==='string')&&(s.checkedAt||s.error)&&s.counts&&COUNT_KEYS.every(k=>Number.isInteger(s.counts[k])&&s.counts[k]>=0);
/** Category counts derived from rows, so published totals cannot drift from the calls. */
export const callCounts=calls=>Object.fromEntries(CALL_CATEGORIES.map(c=>[c,calls.filter(a=>a.category===c).length]));

/** Strict published-snapshot check: exact call keys (minimisation), allowlisted categories and types, rounded points
 * (CHP to ~10 m on roads, Fresno Fire to ~100 m so a home call is a block, not a house), consistent counts. */
export function validateCallsSnapshot(d,now=Date.now()){
  if(d?.schemaVersion!==1||d.source!==CALLS_SOURCE||d.note!==CALLS_NOTE||!Array.isArray(d.calls)||d.calls.length>2000)throw new Error('Invalid calls snapshot');
  if(!iso(d.generatedAt,now))throw new Error('Calls snapshot timestamp invalid');
  for(const key of ['chp','fire'])if(!sourceState(d.sources?.[key],now))throw new Error(`Calls ${key} state invalid`);
  if(!(d.sources.fire.newest===null||iso(d.sources.fire.newest,now)))throw new Error('Calls fire newest invalid');
  const seen=new Set();
  for(const c of d.calls){
    if(Object.keys(c).join()!==CALL_KEYS||!/^(chp|fire):[A-Za-z0-9-]{1,24}$/.test(c.id)||seen.has(c.id)||c.id!==`${c.source}:${c.ref}`||!CALL_CATEGORIES.includes(c.category))throw new Error('Call identity or category invalid');
    const fixed=c.source==='chp'?chpCategory(c.type,[]):null;
    if(c.source==='fire'?FIRE_TYPES[c.type]!==c.category:c.source!=='chp'||!CHP_TYPES.test(c.type)||fixed!==null&&fixed!==c.category)throw new Error('Call type invalid');
    const places=c.source==='fire'?3:4,located=c.lon!==null||c.lat!==null;
    if(located&&(!rounded(c.lon,places)||!rounded(c.lat,places)||Math.abs(c.lon)>180||Math.abs(c.lat)>90)||typeof c.areaWide!=='boolean'||c.areaWide&&located)throw new Error('Call location invalid');
    if(!iso(c.reportedAt,now)||!(c.clearedAt===null||iso(c.clearedAt,now))||!(c.place===null||typeof c.place==='string'&&c.place.length<=120)||typeof c.type!=='string'||c.type.length>60)throw new Error('Call fields invalid');
    seen.add(c.id);
  }
  const counts=callCounts(d.calls);
  for(const c of CALL_CATEGORIES)if(d.byCategory?.[c]!==counts[c])throw new Error('Calls category counts mismatch');
  return d;
}

/** @param {object|null} snapshot @param {number} now @returns {object[]} Newest-first rows with source freshness applied. */
export function callRows(snapshot,now=Date.now()){
  if(!snapshot)return [];
  const d=validateCallsSnapshot(snapshot,now);
  const stale={chp:!fresh(Date.parse(d.sources.chp.checkedAt??''),CHP_MAX_AGE,now),fire:!fresh(Date.parse(d.sources.fire.checkedAt??''),FIRE_MAX_AGE,now)};
  return d.calls.map(c=>{
    const age=Math.max(0,Math.round((now-Date.parse(c.reportedAt))/60000)),label=c.source==='chp'?chpLabel(c.type):fireLabel(c.type);
    return {...c,label,name:c.place?`${label} · ${c.place}`:label,ageMinutes:age,stale:stale[c.source],fresh:c.source==='chp'&&!stale.chp&&now-Date.parse(c.reportedAt)<=NEW_CALL_AGE};
  }).sort((a,b)=>Date.parse(b.reportedAt)-Date.parse(a.reportedAt)||a.id.localeCompare(b.id));
}
