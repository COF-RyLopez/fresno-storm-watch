import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {validateForecastClouds,loadForecastCloudHour} from '../site/lib/forecast-cloud-data.js';
import {CLOUD_BANDS,CLOUD_CHANNELS,CLOUD_SHAPE,cloudMarch,cloudBillows,cloudNoise,layerCentres,lightClouds,unpackClouds,wetGround} from '../site/lib/forecast-cloud-volume.js';
import {setTimeout as sleep} from 'node:timers/promises';
import {installForecastClouds} from '../site/lib/watch-forecast-cloud-ui.js';
import {FakeElement,stubGlobals} from './helpers/dom.mjs';

const run=Date.parse('2026-11-15T09:00:00Z'),hour=3600000;
const r=6378137,x=lon=>r*lon*Math.PI/180,y=lat=>r*Math.asinh(Math.tan(lat*Math.PI/180));
const shape=[100,96,104],columns=96*104,cells=100*columns;
// Packed cloud, rain and snow (each layer stored as the change from the one below), then the model ground in metres.
const values=new Uint8Array(cells*3+columns*2);values[12]=72;
const fixture=(bytes=gzipSync(values),wind=false)=>{
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const frames=Array.from({length:12},(_,i)=>{
  const lead=i+1;
  return {lead,valid:new Date(run+lead*hour).toISOString(),bytes:bytes.length,sha256,wind,
   file:`2026111509-f${String(lead).padStart(2,'0')}-${sha256.slice(0,12)}.gz`};
 });
 return {version:3,run:new Date(run).toISOString(),shape,channels:CLOUD_CHANNELS,bands:CLOUD_BANDS,heightRange:[0,16000],frames,
  bounds3857:[x(-121.5),y(35.5),x(-117.7),y(38.65)]};
};

test('the cloud timeline accepts one complete regional run and rejects mixed times and expired runs',()=>{
 const doc=fixture();
 const catalog=validateForecastClouds(doc,run+4*hour);
 assert.equal(catalog.frames[3].valid,run+4*hour);
 assert.throws(()=>validateForecastClouds(doc,run+13*hour),/unavailable/);
 assert.throws(()=>validateForecastClouds({...doc,frames:doc.frames.slice(0,11)},run),/unavailable/);
 for(const version of [1,2])assert.throws(()=>validateForecastClouds({...doc,version},run),/unavailable/);
 assert.throws(()=>validateForecastClouds({...doc,bands:[[0,16000,100]]},run),/unavailable/);
 doc.frames[4].valid=doc.frames[3].valid;
 assert.throws(()=>validateForecastClouds(doc,run),/forecast hour/);
});

test('volume loading checks the exact byte count, hash and inflated shape',async()=>{
 let bytes=gzipSync(values);
 const catalog=validateForecastClouds(fixture(bytes),run);
 const restore=stubGlobals({fetch:async()=>new Response(bytes)});
 const signal=new AbortController().signal;
 try{
  const frame=await loadForecastCloudHour(catalog,catalog.frames[0],signal);
  assert.equal(frame.values[48],72);assert.equal(frame.values.length,cells*4);assert.equal(frame.wind,null);
  const corrupt=Buffer.from(bytes);corrupt[10]^=1;bytes=corrupt;
  await assert.rejects(loadForecastCloudHour(catalog,catalog.frames[0],signal),/integrity/);
  bytes=gzipSync(new Uint8Array(19));
  const short=validateForecastClouds(fixture(bytes),run);
  await assert.rejects(loadForecastCloudHour(short,short.frames[0],signal),/shape/);
 }finally{restore();}
});

test('coarser clouds around the county load only for the 3D map, and a bad copy leaves the county clouds alone',async()=>{
 const doc=fixture(),far=new Uint8Array(cells*3+columns*2);far[12]=40;
 let farBytes=gzipSync(far);const near=gzipSync(values),sha=createHash('sha256').update(farBytes).digest('hex'),asked=[];
 doc.wideBounds3857=[x(-125.5),y(32),x(-113),y(42.5)];
 for(const f of doc.frames)f.wide={file:f.file.slice(0,15)+`wide-${sha.slice(0,12)}.gz`,sha256:sha,bytes:farBytes.length};
 doc.frames[1].wide={...doc.frames[1].wide,file:'../elsewhere.gz'};
 const catalog=validateForecastClouds(doc,run),signal=new AbortController().signal;
 const restore=stubGlobals({fetch:async url=>{asked.push(String(url));return new Response(String(url).includes('-wide-')?farBytes:near);},console:{...console,warn(){}}});
 try{
  assert.equal((await loadForecastCloudHour(catalog,catalog.frames[0],signal)).wide,null);assert.equal(asked.length,1);
  const both=await loadForecastCloudHour(catalog,catalog.frames[0],signal,{around:true});
  assert.equal(both.values[48],72);assert.equal(both.wide.values[48],40);assert.deepEqual(both.wide.shape,shape);assert.ok(both.wide.bounds3857[0]<both.bounds3857[0]);
  assert.equal((await loadForecastCloudHour(catalog,catalog.frames[1],signal,{around:true})).wide,null,'an unexpected file name is never requested');
  farBytes=Buffer.from(farBytes);farBytes[10]^=1;
  const kept=await loadForecastCloudHour(catalog,catalog.frames[0],signal,{around:true});
  assert.equal(kept.wide,null);assert.equal(kept.values[48],72);
 }finally{restore();}
 assert.equal(validateForecastClouds({...doc,wideBounds3857:[0,0,1,1]},run).frames[0].wide,null);
});

test('ground is wet only where rain reaches it, and more so in heavier rain',()=>{
 const layer=columns,cell=new Uint8Array(cells*4),terrain=new Float32Array(columns).fill(500),z=layerCentres(),low=z.findIndex(h=>h>=500);
 cell[(low*layer+1)*4+1]=60;cell[(low*layer+2)*4+1]=140;cell[((low+30)*layer+3)*4+1]=200;cell[(low*layer+4)*4]=200;
 const wet=wetGround(cell,terrain);
 assert.equal(wet[0],0);assert.ok(wet[1]>0&&wet[2]>wet[1]);assert.equal(wet[3],0,'rain that dries up aloft');assert.equal(wet[4],0,'cloud alone');
});

test('an hour with wind decodes signed 10 m wind after the cloud cells and model ground',async()=>{
 const joint=new Uint8Array(values.length+columns*4);
 joint.set(values);
 const packed=new DataView(joint.buffer,values.length);
 packed.setInt16(0,-123,true);packed.setInt16(2,450,true);
 const bytes=gzipSync(joint),catalog=validateForecastClouds(fixture(bytes,true),run);
 const restore=stubGlobals({fetch:async()=>new Response(bytes)});
 try{
  const result=await loadForecastCloudHour(catalog,catalog.frames[0],new AbortController().signal);
  assert.equal(result.values[48],72);
  assert.ok(Math.abs(result.wind.vectors[0]+1.23)<.00001);
  assert.equal(result.wind.vectors[1],4.5);
 }finally{restore();}
});

test('cloud cells undo the layer packing, mark the ground and flag only blocks near water as busy',()=>{
 const small=[10,16,40],layer=16*40,count=10*layer,packed=new Uint8Array(count*3),ground=new Float32Array(layer);
 packed[0]=200;packed[layer]=100;packed[2*layer]=256-44; // cloud 200, then 300-256=44, then 0
 packed[count+3*layer]=80;packed[count+4*layer]=256-80; // rain in the fourth layer only
 ground[1]=1000;
 const {values:out,coarse,coarseShape}=unpackClouds(packed,ground,small,Array.from({length:10},(_,i)=>i*200));
 assert.deepEqual([out[0],out[layer*4],out[2*layer*4]],[200,44,0]);
 assert.deepEqual([out[3*layer*4+1],out[4*layer*4+1],out[3*layer*4+2]],[80,0,0]);
 // The ground marker stops 250 m under the model ground.
 assert.deepEqual([0,3,4].map(z=>out[(z*layer+1)*4+3]),[255,255,0]);assert.equal(out[3],0);
 assert.deepEqual(coarseShape,[2,2,5]);
 assert.deepEqual(Array.from(coarse.subarray(0,5)),[255,255,0,0,0]);
 assert.throws(()=>unpackClouds(packed.subarray(1),ground,small),/shape/);
});

test('the layer table covers sea level to 16 km without gaps and matches the collector',async()=>{
 const centres=layerCentres();
 assert.equal(centres.length,CLOUD_SHAPE[0]);assert.equal(centres[0],25);assert.equal(centres.at(-1),15800);
 assert.ok(centres.every((z,i)=>!i||z>centres[i-1]));
 CLOUD_BANDS.forEach(([base],i)=>assert.equal(base,i?CLOUD_BANDS[i-1][1]:0));
 const source=await readFile(new URL('../scripts/collect-hrrr-clouds.py',import.meta.url),'utf8');
 const bands=JSON.parse(source.match(/^BANDS = (.*)$/m)[1].replaceAll('_','').replaceAll('(','[').replaceAll(')',']'));
 assert.deepEqual(bands,CLOUD_BANDS);
 assert.match(cloudMarch({steps:80,maxAlpha:.8,edge:.025}),/i<160;/);
 const noise=cloudNoise(16);assert.equal(noise.length,4096);assert.ok(new Set(noise).size>50);
});

test('resuming forecast clouds restores a selected paused hour and rearms the five-minute refresh',async t=>{
 t.mock.method(Date,'now',()=>run);
 const doc=fixture(), bytes=gzipSync(values), timers=new Map();
 let timerId=0, requests=0, shown=null;
 const document=new EventTarget();
 document.hidden=false;
 document.createElement=tag=>new FakeElement(tag);
 document.createTextNode=text=>({textContent:text});
 const restore=stubGlobals({
  document,
  fetch:async url=>{
   if(url.pathname.endsWith('/latest.json')){requests++;return Response.json(doc);}
   return new Response(bytes);
  },
  setTimeout:(callback,delay)=>{const id=++timerId;timers.set(id,{callback,delay});return id;},
  clearTimeout:id=>timers.delete(id)
 });
 const info=new FakeElement('p');
 const ui=installForecastClouds({info,items:new FakeElement('div'),visible:()=>true,
  session:{forecastClouds(next){shown=next;},forecastWind(){}},source:()=>new FakeElement('a')});
 t.after(()=>{ui.close();restore();});
 const ready=async condition=>{
  const deadline=performance.now()+3000;
  while(!condition()){assert.ok(performance.now()<deadline,'Forecast frame was not ready');await sleep(5);}
 };
 const fiveMinuteTimers=()=>[...timers].filter(([,timer])=>timer.delay===5*60_000);
 ui.open();await ready(()=>shown&&fiveMinuteTimers().length);
 const [play,scrub]=ui.controls.children;
 const initial=info.textContent;
 scrub.value='3';scrub.dispatchEvent(new Event('change'));
 await ready(()=>scrub.value==='3'&&info.textContent!==initial);
 const selected=info.textContent;
 ui.suspend();
 assert.equal(shown,null);
 assert.equal(fiveMinuteTimers().length,0);
 ui.resume();
 assert.ok(shown);
 assert.equal(info.textContent,selected);
 assert.equal(scrub.value,'3');
 assert.equal(play.textContent,'Play');
 assert.equal(requests,1);
 const scheduled=fiveMinuteTimers();
 assert.equal(scheduled.length,1);
 const [id,timer]=scheduled[0];timers.delete(id);timer.callback();
 await ready(()=>requests===2&&fiveMinuteTimers().length);
 assert.equal(info.textContent,selected);
 assert.equal(scrub.value,'3');
});

test('light through forecast clouds: clear air is untouched, cloud shades what is below and away from the sun',()=>{
 const [nz,ny,nx]=CLOUD_SHAPE,layer=ny*nx,cells=new Uint8Array(nz*layer*4),terrain=new Float32Array(layer),extent=[340000,350000];
 const clear=lightClouds(cells,terrain,[0,0,1],extent);
 assert.ok(clear.light.every(v=>v===255)&&clear.ground.every(v=>v===255));
 const deck=60,centres=layerCentres(),at=(z,y,x)=>(z*layer+y*nx+x)*2; // a thick patch of cloud about 5 km up
 for(let z=deck;z<deck+8;z++)for(let y=44;y<52;y++)for(let x=48;x<56;x++)cells[(z*layer+y*nx+x)*4]=180;
 const noon=lightClouds(cells,terrain,[0,0,1],extent);
 assert.equal(noon.light[at(deck+20,48,52)],255,'nothing above the cloud is shaded');
 assert.ok(noon.light[at(deck,48,52)]<noon.light[at(deck+7,48,52)],'the base is darker than the top');
 assert.ok(noon.ground[48*nx+52]<90&&noon.ground[48*nx+20]===255);
 // Sun low in the west: the shadow falls to the east, about height / tan(elevation) away.
 const up=.25,evening=lightClouds(cells,terrain,[-Math.sqrt(1-up*up),0,up],extent).ground;
 const shift=centres[deck+4]*Math.sqrt(1-up*up)/up/(extent[0]/nx);
 const row=Array.from(evening.subarray(48*nx,49*nx)),middle=row.reduce((s,v,x)=>s+(255-v)*x,0)/row.reduce((s,v)=>s+255-v,0);
 assert.ok(Math.abs(middle-(51.5+shift))<1.2,`shadow centre ${middle}, expected ${51.5+shift}`);
 // The part of a volume under the model ground is not cloud.
 cells.fill(0);for(let i=0;i<layer;i++){cells[i*4]=200;cells[i*4+3]=255;}
 assert.ok(lightClouds(cells,terrain,[0,0,1],extent).ground.every(v=>v===255));
});

test('billows repeat without a seam and fill the range the shader carves with',()=>{
 const n=64,b=cloudBillows(n);assert.equal(b.length,n**3*2);
 let seam=0,inside=0;
 for(let z=0;z<n;z++)for(let y=0;y<n;y++){const i=(z*n+y)*n*2;seam+=Math.abs(b[i]-b[i+(n-1)*2]);inside+=Math.abs(b[i+64]-b[i+62]);}
 assert.ok(seam<inside*1.5);assert.ok(Math.max(...b.subarray(0,20000))>180);
});
