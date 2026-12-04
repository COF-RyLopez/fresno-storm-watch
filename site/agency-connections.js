import {CONFIG} from './config.js';
import {setupAuth} from './lib/auth.js';
import {el,node} from './lib/dom.js';
import {REGISTRY_FILE,LOCAL_KEY,AGENCY_STATES,layerUrl,tokenAllowed,validateConnection,validateRegistry,localConnections,mergedAgencies,suggestFields,agencyQuery,normalizeAgency} from './lib/agency-calls-model.js';

const $=id=>document.getElementById(id),time=v=>v===null?'—':new Date(v).toLocaleString('en-US',{timeZone:CONFIG.timeZone,dateStyle:'medium',timeStyle:'short'});
const REASONS={notStorm:'Not a storm call · dropped',old:'Older than 24 h · dropped',noLocation:'No location · dropped',invalid:'Missing number, type or time · dropped'};
let session=null,registry=null,layer=null,fields=[],connection=null;
const readLocal=()=>{try{return localStorage.getItem(LOCAL_KEY);}catch{return null;}};
const writeLocal=value=>{try{localStorage.setItem(LOCAL_KEY,JSON.stringify(value));return true;}catch{return false;}};

/** Token only for ArcGIS Online hosts, never another server. */
async function arcgis(url){
  const u=new URL(url);
  if(session&&tokenAllowed(u))try{u.searchParams.set('token',await session.getToken());}catch{/* Expired: read as public. */}
  const r=await fetch(u,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error(`Layer HTTP ${r.status}`);
  return r.json();
}

function renderAgencies(){
  const list=$('agency-list'),local=localConnections(readLocal(),registry);list.replaceChildren();
  for(const a of mergedAgencies(registry,local)){
    const item=node('calcite-list-item');item.label=a.name;item.description=`${a.dispatch} · ${a.covers}`;
    const chip=node('calcite-chip',AGENCY_STATES[a.state]+(a.local?' · this browser':''));chip.label='Connection state';chip.scale='s';chip.slot='content-end';chip.kind=a.state==='not-connected'?'neutral':'brand';
    item.append(chip);
    if(a.local){const remove=node('calcite-action');remove.text=`Remove ${a.name} from this browser`;remove.icon='trash';remove.slot='actions-end';
      remove.addEventListener('click',()=>{const next=JSON.parse(readLocal()||'{}');delete next[a.id];writeLocal(next);renderAgencies();});item.append(remove);}
    else if(a.state==='not-connected'){const go=node('calcite-action');go.text=`Connect ${a.name}`;go.icon='link';go.slot='actions-end';
      go.addEventListener('click',()=>{$('agency-pick').value=a.id;$('agency-layer').setFocus?.();});item.append(go);}
    list.append(item);
  }
  $('agency-list-note').textContent=`${Object.keys(local).length} connection(s) saved in this browser. Shared connections come from the Storm Watch registry.`;
  const pick=$('agency-pick'),keep=pick.value;pick.replaceChildren();
  for(const a of registry.agencies.filter(a=>a.state!=='public')){const o=el('calcite-option',a.name);o.value=a.id;o.selected=a.id===keep;pick.append(o);}
}

function fieldSelect(id,choices,chosen,optional=false){
  const s=$(id);s.replaceChildren();
  if(optional){const o=el('calcite-option','None');o.value='';o.selected=!chosen;s.append(o);}
  for(const f of choices){const o=el('calcite-option',`${f.alias&&f.alias!==f.name?f.alias+' · ':''}${f.name}`);o.value=f.name;o.selected=f.name===chosen;s.append(o);}
}
const mapping=()=>({layer,fields:{id:$('field-id').value,type:$('field-type').value,time:$('field-time').value,status:$('field-status').value||null}});

$('agency-check').addEventListener('click',async()=>{
  $('agency-mapping').hidden=true;$('agency-save').disabled=true;$('agency-share').hidden=true;connection=null;
  try{
    layer=layerUrl($('agency-layer').value);$('agency-check-status').textContent='Reading the layer description…';
    const meta=await arcgis(layer+'?f=json');
    if(meta.error)throw Error(/token|permission|not authorized/i.test(meta.error.message||'')?'This layer needs a sign-in that the agency shared it with.':`Layer error ${meta.error.code||''}`);
    if(meta.geometryType!=='esriGeometryPoint')throw Error('Calls need a point layer.');
    fields=(meta.fields||[]).filter(f=>/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(f.name));
    const s=suggestFields(fields),str=fields.filter(f=>f.type==='esriFieldTypeString'),dates=fields.filter(f=>/Date|Timestamp/.test(f.type));
    fieldSelect('field-id',fields,s.id);fieldSelect('field-type',str,s.type);fieldSelect('field-time',dates.length?dates:fields,s.time);fieldSelect('field-status',str,s.status,true);
    $('agency-check-status').textContent=`${meta.name||'Layer'} · ${fields.length} fields. Suggested fields are selected below.`;$('agency-mapping').hidden=false;
  }catch(e){$('agency-check-status').textContent=e.message;}
});

$('agency-preview').addEventListener('click',async()=>{
  $('agency-save').disabled=true;$('agency-share').hidden=true;const host=$('agency-preview-table');host.replaceChildren();
  try{
    const c=validateConnection(mapping()),agency=$('agency-pick').value,now=Date.now();
    $('agency-preview-status').textContent='Reading the 5 newest records (mapped fields only)…';
    const [sample,recent]=await Promise.all([arcgis(agencyQuery(c,now,{preview:true})),arcgis(agencyQuery(c,now))]);
    const preview=normalizeAgency(sample,c,{agency,now}),live=normalizeAgency(recent,c,{agency,now});
    const table=node('calcite-table');table.caption='Five newest records as Storm Watch would read them';table.scale='s';table.bordered=true;
    const head=node('calcite-table-row');head.slot='table-header';for(const h of ['Type','Received','Status','Storm Watch'])head.append(Object.assign(node('calcite-table-header'),{heading:h}));table.append(head);
    for(const r of preview.rows){const row=node('calcite-table-row');for(const v of [r.type||'—',time(r.time),r.status??'—',r.kept?`Kept · ${r.category}`:REASONS[r.reason]])row.append(el('calcite-table-cell',v));table.append(row);}
    host.append(table);
    $('agency-preview-status').textContent=`Last 24 hours: ${live.calls.length} storm call(s) would show in Command; ${live.dropped.notStorm} other calls dropped. Sample types and times above are shown only to you.`;
    connection=c;$('agency-save').disabled=false;
    $('agency-config').textContent=JSON.stringify({id:agency,state:'connected',connection:c},null,2);$('agency-share').hidden=false;
  }catch(e){$('agency-preview-status').textContent=e.message;}
});

$('agency-save').addEventListener('click',()=>{
  if(!connection)return;const next=localConnections(readLocal(),registry);next[$('agency-pick').value]=connection;
  $('agency-preview-status').textContent=writeLocal(next)?'Saved in this browser. Command reads it on its next refresh.':'This browser blocks storage; copy the registry entry instead.';
  renderAgencies();
});

try{registry=validateRegistry(await(await fetch(`./data/${REGISTRY_FILE}`,{cache:'no-store'})).json());renderAgencies();}
catch(e){$('agency-list-note').textContent=`Agency list unavailable: ${e.message}`;}
void setupAuth(CONFIG.arcgis,false,value=>{session=value;});
