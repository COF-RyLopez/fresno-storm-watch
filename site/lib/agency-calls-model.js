/** Opt-in agency dispatch connections. An agency shares an ArcGIS layer of its incidents; Storm Watch stores only the layer
 * link and which fields mean id, type, time and status (never credentials or records), reads it with the viewer's own ArcGIS
 * sign-in, and keeps a minimised storm-only copy in memory. Used by Command and the Agency connections page. */
import {CALL_CATEGORIES,CALL_COLORS,CALL_GREY,keywordCategory} from './calls-model.js';

export const REGISTRY_FILE='agency-connections.json';
/** Connections added on the Agency connections page live only in that browser until copied into the registry. */
export const LOCAL_KEY='frog-agency-connections';
/** Calls received in this window are read; older ones are never fetched or kept. */
export const AGENCY_WINDOW=24*3600_000;
export const AGENCY_LIMIT=500;
export const AGENCY_STATES=Object.freeze({public:'Public feed',connected:'Connected · sign-in required','not-connected':'Not connected'});
const CLOSED=/\b(closed?|clear(ed)?|complete[d]?|cancel+ed|resolved|inactive|available|disposed|done)\b/i;
const FIELD=/^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const LAYER=/^https:\/\/[a-z0-9.-]+\/(?:[A-Za-z0-9_-]+\/)?(?:arcgis\/)?rest\/services\/[A-Za-z0-9_/.-]+\/(?:FeatureServer|MapServer)\/\d+$/;

/** @param {string} url @returns {string} Trimmed layer URL; throws unless it is an https ArcGIS Feature/MapServer layer. */
export function layerUrl(url){
  const u=String(url||'').trim().replace(/\/(query)?\/?(\?.*)?$/,'');
  if(!LAYER.test(u))throw Error('Paste an https ArcGIS layer link ending in /FeatureServer/<number> or /MapServer/<number>.');
  return u;
}
/** ArcGIS Online tokens are only sent to ArcGIS Online hosts, never to another server. */
export const tokenAllowed=url=>/^https:\/\/(services\d*\.arcgis\.com|[a-z0-9-]+\.maps\.arcgis\.com|www\.arcgis\.com)\//.test(String(url));

/** @param {object} c @returns {object} Validated connection: link and field names only. */
export function validateConnection(c){
  if(!c||typeof c!=='object')throw Error('Connection missing');
  const f=c.fields||{},out={layer:layerUrl(c.layer),fields:{id:f.id,type:f.type,time:f.time,status:f.status??null}};
  for(const key of ['id','type','time'])if(!FIELD.test(out.fields[key]||''))throw Error(`Choose the ${key} field.`);
  if(out.fields.status!==null&&!FIELD.test(out.fields.status))throw Error('Status field name invalid.');
  if(Object.keys(c).some(k=>!['layer','fields'].includes(k))||Object.keys(f).some(k=>!['id','type','time','status'].includes(k)))throw Error('Connections hold only a layer link and field names.');
  return out;
}
const AGENCY_KEYS=['id','name','covers','dispatch','source','state','connection'];
/** @param {object} d agency-connections.json @returns {object} Registry with every agency's state consistent with its connection. */
export function validateRegistry(d){
  if(d?.schemaVersion!==1||!Array.isArray(d.agencies)||d.agencies.length>40)throw Error('Invalid agency registry');
  const seen=new Set();
  for(const a of d.agencies){
    if(Object.keys(a).some(k=>!AGENCY_KEYS.includes(k))||!/^[a-z0-9-]{2,40}$/.test(a.id)||seen.has(a.id)||!(a.state in AGENCY_STATES))throw Error('Agency entry invalid');
    if(![a.name,a.covers,a.dispatch,a.source].every(v=>typeof v==='string'&&v.length<=200))throw Error('Agency text invalid');
    if(a.state==='connected'?!a.connection:a.connection!==null)throw Error(`${a.id}: state and connection disagree`);
    if(a.connection)validateConnection(a.connection);
    seen.add(a.id);
  }
  return d;
}
/** @param {string|null} raw localStorage value @param {object} registry @returns {Record<string,object>} Valid browser-only connections by agency id. */
export function localConnections(raw,registry){
  let d={};try{d=JSON.parse(raw||'{}');}catch{return {};}
  const ids=new Set(registry.agencies.map(a=>a.id)),out={};
  for(const [id,c] of Object.entries(d&&typeof d==='object'?d:{}))try{if(ids.has(id))out[id]=validateConnection(c);}catch{/* Ignore a bad saved entry. */}
  return out;
}
/** Registry agencies with this browser's connections applied (marked local). */
export function mergedAgencies(registry,local={}){
  return registry.agencies.map(a=>local[a.id]&&a.state!=='public'?{...a,state:'connected',connection:local[a.id],local:true}:{...a,local:false});
}

const pick=(fields,tests,types)=>{for(const re of tests){const hit=fields.find(f=>(!types||types.includes(f.type))&&re.test(f.name));if(hit)return hit.name;}return null;};
const STRING=['esriFieldTypeString'],DATE=['esriFieldTypeDate','esriFieldTypeDateOnly','esriFieldTypeTimestampOffset'];
/** @param {{name:string,type:string}[]} fields layer fields @returns {{id:string|null,type:string|null,time:string|null,status:string|null}} Best guesses, for the person to confirm. */
export function suggestFields(fields=[]){
  const fs=fields.filter(f=>FIELD.test(f?.name||''));
  return {
    id:pick(fs,[/^(incident|event|call|cad|master)_?(num(ber)?|no|id)$/i,/(incident|event|call|cad).*(num|no|id)/i,/^(incident|event|call)_?id$/i])??pick(fs,[/^objectid$/i,/^fid$/i]),
    type:pick(fs,[/^call_?type$/i,/^dispatch_?type$/i,/^(incident|event|problem)_?type$/i,/^(nature|problem|type)$/i,/(type|nature|problem|category)/i],STRING),
    time:pick(fs,[/^(alarm|received|call|dispatch|create|report|incident)_?(at|date|time|datetime)$/i,/(alarm|receiv|call|dispatch|creat|report|start).*(date|time|at)$/i,/(date|time)/i],DATE),
    status:pick(fs,[/^(status|state|disposition|call_?status|incident_?status)$/i,/(status|disposition)/i],STRING)
  };
}

/** @param {object} connection @param {number} now @param {{preview?: boolean}} [options] @returns {URL} Query for the mapped fields only. */
export function agencyQuery(connection,now,{preview=false}={}){
  const c=validateConnection(connection),f=c.fields,since=new Date(now-AGENCY_WINDOW).toISOString().slice(0,19).replace('T',' ');
  const fields=[f.id,f.type,f.time,...(f.status?[f.status]:[])];
  const u=new URL(c.layer+'/query');
  u.search=new URLSearchParams({where:preview?'1=1':`${f.time} >= TIMESTAMP '${since}'`,outFields:fields.join(','),orderByFields:`${f.time} DESC`,
    outSR:'4326',returnGeometry:'true',resultRecordCount:String(preview?5:AGENCY_LIMIT),f:'json'}).toString();
  return u;
}

const round=v=>Math.round(v*1e3)/1e3;
const asTime=v=>typeof v==='number'?v:typeof v==='string'?Date.parse(v):NaN;
/** Keep storm calls under 24 h old; keep only ref, category, type, time, active and a ~100 m point.
 * @returns {{calls:object[],dropped:{notStorm:number,old:number,noLocation:number,invalid:number},rows:object[]}} rows: every record, for the preview. */
export function normalizeAgency(body,connection,{agency,now=Date.now()}){
  if(body?.error)throw Error(`Layer error ${Number(body.error.code)||''}${/token|permission|not authorized/i.test(body.error.message||'')?' · sign-in or sharing required':''}`.trim());
  if(!Array.isArray(body?.features))throw Error('Layer response has no features');
  const f=validateConnection(connection).fields,calls=[],rows=[],seen=new Set(),dropped={notStorm:0,old:0,noLocation:0,invalid:0};
  for(const feature of body.features){
    const a=feature?.attributes||{},ref=String(a[f.id]??'').trim().slice(0,40),type=String(a[f.type]??'').trim().slice(0,60),time=asTime(a[f.time]);
    const status=f.status?String(a[f.status]??'').trim().slice(0,40):null,active=f.status?!CLOSED.test(status||''):null;
    const x=feature?.geometry?.x,y=feature?.geometry?.y,located=Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x)<=180&&Math.abs(y)<=90&&!(x===0&&y===0);
    const category=keywordCategory(type)??(/\b(road|street|hwy)\b.*\bclos/i.test(type)?'Road closed':null);
    const reason=!ref||!type||!Number.isFinite(time)||seen.has(ref)?'invalid':!category?'notStorm':now-time>AGENCY_WINDOW?'old':!located?'noLocation':null;
    rows.push({ref,type,time:Number.isFinite(time)?time:null,status,category,kept:!reason,reason});
    if(reason){dropped[reason]++;continue;}
    seen.add(ref);
    calls.push({id:`${agency}:${ref}`.replace(/[^A-Za-z0-9:_-]/g,'-'),agency,ref,category,type,reportedAt:new Date(time).toISOString(),active,lon:round(x),lat:round(y)});
  }
  return {calls,dropped,rows};
}

const when=ms=>Number.isFinite(ms)?new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short'}).format(ms):'not supplied';
/** Command records for one connected agency. A failed or unauthorized read says so and never means "no calls".
 * @param {object} agency merged registry entry @param {{calls?:object[],error?:string|null,checked?:number|null,now?:number}} result */
export function agencyConcerns(agency,{calls=[],error=null,checked=null,now=Date.now()}={}){
  const base={kind:'call',group:3,evidence:[],links:[],features:[]},id='agency:'+agency.id;
  const sourceNote=`${agency.name} shares this layer through ArcGIS; Storm Watch keeps only storm calls, without names or narrative, at about a block.`;
  const rows=calls.map(c=>{
    const rid='call:'+c.id,label=c.type;
    return {...base,id:rid,name:`${label} · ${agency.name}`,review:c.active!==false&&!error,
      change:[c.category,c.active===true?'active':c.active===false?'closed':null,agency.name].filter(Boolean).join(' · '),
      time:Date.parse(c.reportedAt),timeLabel:'Received',quality:`${agency.name} dispatch record${error?' · last read failed; retained':''}`,
      nextAction:`Confirm with ${agency.name} before acting.`,
      features:[{type:'Feature',id:rid,geometry:{type:'Point',coordinates:[c.lon,c.lat]},properties:{id:rid,name:label,kind:'call',color:error?CALL_GREY:CALL_COLORS[c.category],
        pulse:!error&&c.active!==false&&now-Date.parse(c.reportedAt)<=30*60000,hoverText:`${label}\n${agency.name} · ${c.category.toLowerCase()}`}}],
      details:[`${agency.name} call ${c.ref}: ${c.type}. Received ${when(Date.parse(c.reportedAt))}.`,'Point rounded to about a city block.',sourceNote]};
  });
  const n=c=>calls.filter(x=>x.category===c).length;
  return [{...base,id,name:`${agency.name} calls`,review:!!error,
    change:error?`${error}`:calls.length?CALL_CATEGORIES.filter(n).map(c=>`${n(c)} ${c.toLowerCase()}`).join(' · '):'No storm calls in the last 24 hours',
    time:checked,timeLabel:'Layer read',quality:error?'Read failed; nothing is assumed':`Shared by ${agency.name}${agency.local?' · connected in this browser only':''}`,
    nextAction:error&&/sign[- ]in|token|sharing/i.test(error)?'Sign in with a county account that the agency shared its layer with.':`Open ${agency.name}'s calls; confirm with the agency before acting.`,
    features:rows.flatMap(r=>r.features),details:[`${agency.dispatch} · ${agency.covers}.`,sourceNote]},...rows];
}
