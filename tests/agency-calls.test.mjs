import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {layerUrl,tokenAllowed,validateConnection,validateRegistry,localConnections,mergedAgencies,suggestFields,agencyQuery,normalizeAgency,agencyConcerns} from '../site/lib/agency-calls-model.js';
import {createCommandFeeds} from '../site/lib/command-data.js';

const registry=JSON.parse(await readFile(new URL('../site/data/agency-connections.json',import.meta.url),'utf8'));
const LAYER='https://services3.arcgis.com/abc123/arcgis/rest/services/Sheriff_Incidents/FeatureServer/0';
const conn={layer:LAYER,fields:{id:'IncidentNumber',type:'CallType',time:'ReceivedAt',status:'Status'}};
const now=Date.parse('2026-12-04T12:00:00Z'),h=3600_000;
const feature=(n,type,at,status,x=-119.812345,y=36.812345)=>({attributes:{IncidentNumber:n,CallType:type,ReceivedAt:at,Status:status,Narrative:'RP JOHN DOE SAYS',Caller:'555-1212'},geometry:{x,y}});

test('the committed registry is valid and lists the agencies with their dispatch systems', () => {
  const r=validateRegistry(registry);
  assert.deepEqual(r.agencies.map(a=>a.id),['chp-fresno','fresno-fire-history','fresno-pd','fresno-sheriff','fresno-ems-dispatch','calfire-fku','clovis-pd']);
  assert.match(r.agencies.find(a=>a.id==='fresno-pd').dispatch,/Axon/);
  assert.match(r.agencies.find(a=>a.id==='fresno-sheriff').dispatch,/Mark43/);
  assert.throws(()=>validateRegistry({...r,agencies:[{...r.agencies[2],state:'connected'}]}),/disagree/);
  assert.throws(()=>validateRegistry({...r,agencies:[{...r.agencies[2],state:'connected',connection:{...conn,token:'x'}}]}),/only a layer link/);
});

test('connections hold only an ArcGIS layer link and field names; tokens go only to ArcGIS Online', () => {
  assert.equal(layerUrl(LAYER+'/query?where=1=1'),LAYER);
  assert.equal(layerUrl(' https://gisportal.co.fresno.ca.us/server/rest/services/CAD/Calls/MapServer/2/ '),'https://gisportal.co.fresno.ca.us/server/rest/services/CAD/Calls/MapServer/2');
  for(const bad of ['http://services.arcgis.com/a/arcgis/rest/services/x/FeatureServer/0','https://evil.example/collect','javascript:alert(1)'])assert.throws(()=>layerUrl(bad));
  assert.throws(()=>validateConnection({...conn,fields:{...conn.fields,type:'Call Type; drop'}}),/type/);
  assert.equal(tokenAllowed(LAYER),true);assert.equal(tokenAllowed('https://gisportal.co.fresno.ca.us/server/rest/services/x/MapServer/0'),false);
  const local=localConnections(JSON.stringify({'fresno-sheriff':conn,'not-an-agency':conn,'clovis-pd':{layer:'https://evil.example'}}),registry);
  assert.deepEqual(Object.keys(local),['fresno-sheriff']);
  const merged=mergedAgencies(registry,{...local,'chp-fresno':conn});
  assert.equal(merged.find(a=>a.id==='fresno-sheriff').state,'connected');assert.equal(merged.find(a=>a.id==='fresno-sheriff').local,true);
  assert.equal(merged.find(a=>a.id==='chp-fresno').state,'public');
});

test('field suggestions pick the call number, type, time and status a CAD layer usually has', () => {
  const f=(name,type='esriFieldTypeString')=>({name,type});
  assert.deepEqual(suggestFields([f('OBJECTID','esriFieldTypeOID'),f('incident_type'),f('dispatch_type'),f('alarm_at','esriFieldTypeDate'),f('incident_number'),f('zip_code')]),
    {id:'incident_number',type:'dispatch_type',time:'alarm_at',status:null});
  assert.deepEqual(suggestFields([f('OBJECTID','esriFieldTypeOID'),f('CallType'),f('ReceivedDate','esriFieldTypeDate'),f('Status')]),{id:'OBJECTID',type:'CallType',time:'ReceivedDate',status:'Status'});
});

test('queries ask for the mapped fields only, in a 24-hour window', () => {
  const u=agencyQuery(conn,now);
  assert.equal(u.searchParams.get('outFields'),'IncidentNumber,CallType,ReceivedAt,Status');
  assert.equal(u.searchParams.get('where'),"ReceivedAt >= TIMESTAMP '2026-12-03 12:00:00'");
  assert.equal(agencyQuery(conn,now,{preview:true}).searchParams.get('resultRecordCount'),'5');
});

test('keeps storm calls from the last 24 hours, minimised and rounded; drops everything else', () => {
  const body={features:[feature('A1','TREE DOWN',now-h,'Dispatched'),feature('A2','FLOODING - ROADWAY',now-2*h,'Closed'),feature('A3','MED-CHEST PAIN',now-h,'Open'),
    feature('A4','WIRES DOWN',now-30*h,'Open'),feature('A5','WATER RESCUE',now-h,'Open',null,null),feature('A1','TREE DOWN',now-h,'Open'),feature('','FLOODING',now,'Open')]};
  const r=normalizeAgency(body,conn,{agency:'fresno-sheriff',now});
  assert.deepEqual(r.dropped,{notStorm:1,old:1,noLocation:1,invalid:2});
  assert.deepEqual(r.calls[0],{id:'fresno-sheriff:A1',agency:'fresno-sheriff',ref:'A1',category:'Trees & debris',type:'TREE DOWN',reportedAt:new Date(now-h).toISOString(),active:true,lon:-119.812,lat:36.812});
  assert.equal(r.calls[1].active,false);
  assert(!JSON.stringify(r.calls).includes('JOHN DOE')&&!JSON.stringify(r.calls).includes('555'));
  assert.throws(()=>normalizeAgency({error:{code:499,message:'Token Required'}},conn,{agency:'x',now}),/sign-in or sharing/);
});

test('Command records: active storm calls ask for review; a read failure says so and never means no calls', () => {
  const agency=mergedAgencies(registry,{'fresno-sheriff':conn}).find(a=>a.id==='fresno-sheriff');
  const {calls}=normalizeAgency({features:[feature('A1','TREE DOWN',now-10*60000,'Dispatched'),feature('A2','FLOODING',now-2*h,'Closed')]},conn,{agency:agency.id,now});
  const [all,...rows]=agencyConcerns(agency,{calls,checked:now,now});
  assert.equal(all.id,'agency:fresno-sheriff');assert.match(all.change,/1 flooding · 1 trees & debris/);assert.match(all.quality,/this browser only/);
  assert.deepEqual(rows.map(r=>r.review),[true,false]);
  assert.equal(rows[0].features[0].properties.pulse,true);assert.equal(rows[1].features[0].properties.pulse,false);
  const failed=agencyConcerns(agency,{error:"Sign in to read this agency's shared layer",checked:now,now});
  assert.equal(failed.length,1);assert.equal(failed[0].review,true);assert.match(failed[0].nextAction,/Sign in/);
});

test('Command feeds read connected agency layers with a token only for ArcGIS Online', async () => {
  const seen=[];
  const fetchImpl=async url=>{
    const u=String(url);seen.push(u);
    if(u.endsWith('agency-connections.json'))return new Response(JSON.stringify(registry));
    if(u.startsWith(LAYER))return new Response(JSON.stringify({features:[feature('A1','TREE DOWN',Date.now()-60000,'Open')]}));
    return new Response('{}',{status:404});
  };
  let state;
  const feeds=createCommandFeeds({baseUrl:new URL('https://example.test/site/'),fetchImpl,onChange:v=>{state=v;},getToken:async()=>'TOKEN123',readAgencyConnections:()=>JSON.stringify({'fresno-sheriff':conn})});
  await feeds.refresh();feeds.stop?.();feeds.destroy?.();
  const layerCall=seen.find(u=>u.startsWith(LAYER));
  assert.match(layerCall,/token=TOKEN123/);assert.match(layerCall,/outFields=IncidentNumber%2CCallType%2CReceivedAt%2CStatus/);
  const rows=state.reference.filter(r=>r.id.startsWith('agency:')||r.id.startsWith('call:fresno-sheriff'));
  assert.deepEqual(rows.map(r=>r.id),['agency:fresno-sheriff','call:fresno-sheriff:A1']);
});

test('Command feeds only ask the browser for request priorities it accepts', async () => {
  // A list index passed as the priority made every browser refuse the waterway files, so a source always showed as failed.
  const priorities=[];
  const feeds=createCommandFeeds({baseUrl:new URL('https://example.test/site/'),onChange:()=>{},
    fetchImpl:async(url,options)=>{if(options&&'priority' in options)priorities.push([String(url),options.priority]);return new Response('{}',{status:404});}});
  await feeds.refresh();feeds.stop?.();feeds.destroy?.();
  assert(priorities.some(([url])=>url.endsWith('irrigation-sources.json')));
  assert.deepEqual(priorities.filter(([,p])=>!['high','low','auto'].includes(p)),[]);
});
