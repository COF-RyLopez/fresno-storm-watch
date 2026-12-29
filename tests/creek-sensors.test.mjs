import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {collectCreekSensors,readApi,run} from '../scripts/collect-creek-sensors.mjs';
import {tokenFrom} from '../scripts/set-tolthawk-token.mjs';
import {CREEK_SENSORS,sensorDisplay,validateCreekSensors} from '../site/lib/creek-sensor-model.js';
import {creekSensorConcerns} from '../site/lib/command-reference.js';
import {quietGauge} from '../site/lib/command-gauge.js';

const HOUR=3_600_000,now=Date.parse('2026-12-29T18:00:00Z'),TOKEN='SECRET-TOKEN-VALUE-123456';
const json=(body,status=200)=>new Response(typeof body==='string'?body:JSON.stringify(body),{status});
const feature=(site,level,time,extra={})=>({attributes:{name:site.layerName,waterlevel:level,datetime:time,...extra},geometry:{x:site.lon,y:site.lat}});
const layer=(features,edited=now-HOUR)=>async url=>String(url).includes('/query')?json({features}):json({editingInfo:{dataLastEditDate:edited}});
const site=id=>CREEK_SENSORS.find(s=>s.id===id);
const reading=(id,hours,level)=>({Lid:id,DT:new Date(now-hours*HOUR).toISOString().replace('Z',''),GH:20,WLV:level});
const snapshot=rows=>({schemaVersion:1,source:'Fresno County ToltHawk water-level sensors',note:creekNote,generatedAt:new Date(now).toISOString(),checkedAt:new Date(now).toISOString(),via:'api',layerUpdated:null,apiError:null,error:null,rows});
const creekNote=(await import('../site/lib/creek-sensor-model.js')).SENSOR_NOTE;

test('the API is asked only for the listed public sites, with the token in a header and UTC times',async()=>{
 let seen;const out=await readApi({token:TOKEN,now,fetchImpl:async(url,init)=>{seen={url,init};return json([reading(23,1,.74),reading(23,2,.7),{lid:577,dt:'2026-12-29T17:00:00.000',wlv:.58},reading(999,1,3),reading(578,1,900),reading(450,-2,5)]);}});
 assert.equal(seen.url,'https://sensors.tolthawk.com/api/Mobile/WaterLevels/577,23,578,450,458,453/202612271800-202612291800');
 assert.equal(seen.init.headers.Token,TOKEN);assert.ok(!seen.url.includes(TOKEN));
 assert.deepEqual([...out.keys()].sort((a,b)=>a-b),[23,577]);
 assert.deepEqual(out.get(577),[[now-HOUR,.58]]);
});

test('a refused token falls back to the public layer; neither the token nor the server reply is kept or logged',async()=>{
 const logs=[],output=pathToFileURL(join(await mkdtemp(join(tmpdir(),'creek-')),'creek-sensors-latest.json'));
 const fallback=layer([feature(site(23),.74,now-HOUR)]);
 const fetchImpl=async(url,init)=>String(url).includes('tolthawk.com')?json({message:`Not Authorized. ${TOKEN}`}):fallback(url,init);
 const s=await run({env:{TOLTHAWK_TOKEN:TOKEN},output,fetchImpl,now,log:l=>logs.push(l)});
 assert.equal(s.via,'layer');assert.equal(s.apiError,'ToltHawk API refused the token');assert.equal(s.error,null);
 assert.deepEqual(s.rows,[{id:23,points:[[now-HOUR,.74]]}]);
 assert.ok(!(await readFile(output,'utf8')).includes(TOKEN)&&!logs.join().includes(TOKEN));
 const thrown=await collectCreekSensors({token:TOKEN,now,fetchImpl:async()=>{throw Error('failed with '+TOKEN);}});
 assert.ok(!JSON.stringify(thrown).includes(TOKEN));assert.equal(thrown.error,'ToltHawk layer could not be read');
});

test('a layer record counts only when it is the single one with that name at the known place',async()=>{
 const good=feature(site(577),.58,now-HOUR),moved={...feature(site(23),6,now-HOUR),geometry:{x:-119,y:36}};
 const s=await collectCreekSensors({now,fetchImpl:layer([good,moved,feature(site(578),1,now-HOUR),feature(site(578),6.9,now-HOUR),feature(site(450),4,now+HOUR)])});
 assert.deepEqual(s.rows.map(r=>r.id),[577]);
});

test('readings build up between runs, and a failed check keeps them without renewing the check time',async()=>{
 const first=await collectCreekSensors({now:now-3*HOUR,fetchImpl:layer([feature(site(23),1,now-3*HOUR)],now-4*HOUR)});
 const second=await collectCreekSensors({now,previous:first,fetchImpl:layer([feature(site(23),1.5,now-60_000)])});
 assert.deepEqual(second.rows[0].points,[[now-3*HOUR,1],[now-60_000,1.5]]);
 const failed=await collectCreekSensors({now:now+HOUR,previous:second,fetchImpl:async()=>json('<html>',500)});
 assert.equal(failed.error,'ToltHawk layer HTTP 500');assert.equal(failed.checkedAt,second.checkedAt);assert.deepEqual(failed.rows,second.rows);
 const later=await collectCreekSensors({now:now+60*HOUR,previous:second,fetchImpl:layer([])});
 assert.deepEqual(later.rows[0].points,[[now-60_000,1.5]],'a silent sensor keeps only its last reading');
});

test('a gauge colours only for a current reading at a confirmed alert level',()=>{
 const show=(id,level,hours=1)=>sensorDisplay(site(id),[[now-(hours+3)*HOUR,level-1],[now-hours*HOUR,level]],now);
 assert.equal(show(23,.74).status,'below');assert.equal(show(23,7.1).status,'action');assert.equal(show(23,8).status,'minor');
 assert.match(show(23,8).label,/100 yr flood level/);
 assert.equal(show(458,16).status,'unknown','levels shared by many sites do not colour');
 assert.equal(show(23,8,7).status,'stale');assert.equal(show(23,8,7).trend,null);
 const d=show(577,2.5);assert.equal(d.trend.direction,'rising');assert.equal(quietGauge({gaugeDisplay:d}),false);assert.equal(d.mapLabel,'2.50 ft · rising · 1 h old');
 assert.equal(sensorDisplay(site(23),[],now).status,'unavailable');
});

test('records ask for review only at a current alert level; a silent site is not drawn',()=>{
 const rows=creekSensorConcerns(snapshot([{id:577,points:[[now-4*HOUR,2],[now-HOUR,3.2]]},{id:23,points:[[now-8*24*HOUR,9]]},{id:578,points:[[now-7*HOUR,6]]}]),{now});
 const by=id=>rows.find(r=>r.id===id);
 assert.deepEqual(rows.filter(r=>r.review).map(r=>r.id),['sensor:577']);assert.equal(by('sensor:577').group,1);
 assert.equal(by('sensor:23').features.length,0);assert.ok(by('sensor:23').mapGap);
 assert.match(by('sensor:578').change,/^Not current/);assert.equal(by('sensor:450').change,'Not reporting');
 assert.deepEqual(by('creek-sensors').features.map(f=>f.properties.id),['sensor:577','sensor:578']);
 assert.match(by('creek-sensors').change,/1 of 6 reporting · 1 at a County alert level/);
 assert.match(creekSensorConcerns(null)[0].change,/not collected yet/);
 const stopped={...snapshot([]),via:'layer',layerUpdated:'2025-10-05T02:41:03.368Z'};
 assert.match(creekSensorConcerns(stopped,{now})[0].change,/^Waiting for ToltHawk: its map layer last updated Oct 4, 2025/);
});

test('the published file accepts only listed sites with ordered, plausible readings',()=>{
 const bad=rows=>assert.throws(()=>validateCreekSensors(snapshot(rows),now));
 bad([{id:999,points:[]}]);bad([{id:23,points:[[now,1],[now-1,1]]}]);bad([{id:23,points:[[now,900]]}]);bad([{id:23,points:[],name:'x'}]);
 bad([{id:23,points:[[now+HOUR,1]]}]);assert.ok(validateCreekSensors(snapshot([{id:23,points:[[now,1]]}]),now));
});

test('the token helper accepts a bare or single-field reply and nothing else',()=>{
 for(const reply of [TOKEN,`"${TOKEN}"`,JSON.stringify({token:TOKEN}),JSON.stringify({Token:TOKEN})])assert.equal(tokenFrom(reply),TOKEN);
 for(const reply of ['{"message":"Not Authorized."}','<!DOCTYPE html><html>','Not Authorized. Try again later','{}','null'])assert.equal(tokenFrom(reply),null);
});
