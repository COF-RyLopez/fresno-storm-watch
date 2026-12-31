import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {cloudTopReadout,installCloudTopInspection} from '../site/lib/cloud-top-inspection.js';
import {stubGlobals} from './helpers/dom.mjs';

test('height readout rounds source altitude and retains observation time, never labels missing height as zero',()=>{
 assert.match(cloudTopReadout(5500,Date.parse('2026-11-15T18:03:00Z')),/18,000 ft.*5\.5 km/);
 assert.match(cloudTopReadout(5500,Date.parse('2026-11-15T18:03:00Z')),/10:03 AM PST/);
 assert.match(cloudTopReadout(5500,Date.parse('2026-11-15T18:03:00Z')),/geopotential.*not height above terrain/i);
 for(const invalid of [null,NaN,-1,20001])assert.equal(cloudTopReadout(invalid,0),null);
 assert.equal(cloudTopReadout(1000,NaN),null);
});

test('tap inspects the rendered cloud, gives ground records priority, and clears outdated readings',()=>{
 const map=new EventEmitter(),canvas=new EventTarget();canvas.style={};canvas.clientWidth=600;canvas.clientHeight=400;
 map.getCanvas=()=>canvas;map.isMoving=()=>false;
 const popups=[],selected=[];let record=null,surface={pick:()=>({height:5500,lon:-119.5,lat:37})};
 class Popup{constructor(){popups.push(this);}setText(text){this.text=text;return this;}setLngLat(point){this.point=point;return this;}addTo(){this.open=true;return this;}isOpen(){return this.open;}remove(){this.open=false;}}
 const restore=stubGlobals({matchMedia:()=>({matches:true}),requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame(){}});
 try{
  const view=installCloudTopInspection({map,Popup,recordAt:()=>record,onSelect:r=>selected.push(r),getSurface:()=>surface,getMetadata:()=>({observedAt:Date.parse('2026-11-15T18:03Z')})});
  map.emit('click',{point:{x:30,y:30},lngLat:{lng:-119.4,lat:36.9}});
  assert.match(popups[1].text,/18,000 ft/);assert.equal(popups[1].open,true);
  map.unproject=()=>({lng:-119.4,lat:36.9});map.queryTerrainElevation=()=>1000;
  surface.pick=()=>({height:5500,lon:-119.5,lat:37,depth:.6});surface.projectDepth=()=>.3;
  map.emit('click',{point:{x:30,y:30},lngLat:{lng:-119.4,lat:36.9}});
  assert.equal(popups[1].open,false,'A cloud hidden behind nearer terrain must not produce a reading.');
  surface.projectDepth=()=>.9;
  map.emit('click',{point:{x:30,y:30},lngLat:{lng:-119.4,lat:36.9}});
  assert.equal(popups[1].open,true,'Visible clouds in front of terrain remain selectable.');
  record={name:'Gauge',hoverText:'Observed stage 11 ft\nRising · thresholds unknown',readout:'Gauge\nObserved stage 11 ft\nPublished thresholds unknown',key:'gauge'};
  map.emit('mousemove',{point:{x:30,y:30},lngLat:{lng:-119.4,lat:36.9}});
  assert.match(popups[0].text,/Observed stage 11 ft/);
  map.emit('click',{point:{x:30,y:30},lngLat:{lng:-119.4,lat:36.9}});
  assert.match(popups[1].text,/Published thresholds unknown/);
  map.emit('mouseout',{originalEvent:{relatedTarget:{closest:selector=>selector==='.watch-cloud-readout'}}});
  assert.equal(popups[1].open,true,'Moving into the inset tap card must not dismiss it.');
  map.emit('movestart');assert.equal(popups[1].open,false,'Moving the map clears the old anchored reading.');
  record={name:'Gauge',key:'gauge'};map.emit('click',{point:{x:30,y:30},lngLat:{lng:-119.4,lat:36.9}});
  assert.deepEqual(selected,[record]);assert.equal(popups[1].open,false);
  record=null;surface=null;map.emit('click',{point:{x:30,y:30},lngLat:{lng:-119.4,lat:36.9}});
  assert.equal(popups[1].open,false,'Infrared imagery cannot yield a fabricated height.');
  view.destroy();assert.equal(map.listenerCount('click'),0);
 }finally{restore();}
});

test('Command routes full tapped readings to Details instead of opening a map popup',()=>{
 const map=new EventEmitter(),canvas=new EventTarget();canvas.style={};canvas.clientWidth=390;canvas.clientHeight=400;
 const element={style:{},setAttribute(){},remove(){}};
 map.getCanvas=()=>canvas;map.isMoving=()=>false;map.getContainer=()=>({append(){}});
 let opened=0,reading;
 class Popup{remove(){}isOpen(){return false;}addTo(){opened++;return this;}}
 const restore=stubGlobals({document:{createElement:()=>element}});
 try{
  const record={name:'Kings gauge',readout:'3.1 ft\nThreshold unknown\nObserved Nov 25'};
  const view=installCloudTopInspection({map,Popup,recordAt:()=>record,onSelect(){throw Error('must inspect the reading');},onInspect:r=>reading=r,getSurface:()=>null,getMetadata:()=>null});
  map.emit('click',{point:{x:2,y:2},lngLat:{lng:-119,lat:37}});
  assert.equal(reading,record);assert.equal(opened,0);view.destroy();
 }finally{restore();}
});

test('with weather open, open ground and the area over it read the weather; places keep their own words',async()=>{
 const map=new EventEmitter(),canvas=new EventTarget();canvas.style={};canvas.clientWidth=600;canvas.clientHeight=400;
 class Node{constructor(){this.style={};this.hidden=true;}setAttribute(){}append(...nodes){this.text=nodes.map(n=>n.textContent??n).join('');}prepend(){}remove(){}set textContent(v){this.text=v;}get textContent(){return this.text;}}
 const made=[];
 map.getCanvas=()=>canvas;map.isMoving=()=>false;map.unproject=()=>({lng:-119,lat:37});
 map.getContainer=()=>({append:n=>made.push(n),getBoundingClientRect:()=>({left:0,top:0,width:600,height:400}),parentElement:{querySelectorAll:()=>[]}});
 class Popup{remove(){}isOpen(){return false;}}
 let hover=true,record=null;const selected=[];
 const restore=stubGlobals({document:{createElement:()=>new Node()},matchMedia:()=>({matches:hover}),requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame(){}});
 try{
  const view=installCloudTopInspection({map,Popup,recordAt:()=>record,onSelect:r=>selected.push(r),onInspect(){},getSurface:()=>null,getMetadata:()=>null});
  const tip=made[0],event={point:{x:30,y:30},lngLat:{lng:-119,lat:37}},settle=()=>new Promise(setImmediate);
  view.weather(async()=>({title:'1–2 in of rain',detail:'Fri',color:'#111111',band:4}));
  map.emit('mousemove',event);await settle();assert.equal(tip.text,'1–2 in of rain\nFri');assert.equal(tip.hidden,false);
  map.emit('movestart');assert.equal(tip.hidden,true);map.emit('moveend');await settle();assert.equal(tip.hidden,false,'The reading returns once the map stops.');
  view.clear();await settle();assert.equal(tip.hidden,false,'A data refresh must not drop the reading.');
  record={id:'a',name:'Flood Watch',backdrop:true};map.emit('mousemove',event);await settle();
  assert.equal(tip.text,'1–2 in of rain\nFri\nFlood Watch');map.emit('click',event);assert.equal(selected.length,1);
  record={name:'Kings gauge',hoverText:'3.1 ft'};map.emit('mousemove',event);await settle();assert.equal(tip.text,'3.1 ft');
  record=null;hover=false;map.emit('click',event);await settle();map.emit('mouseout',{});assert.equal(tip.hidden,false,'A tap reading outlives the finger.');
  view.weather(null);assert.equal(tip.hidden,true);map.emit('click',event);await settle();assert.equal(tip.hidden,true);
  view.destroy();assert.equal(map.listenerCount('moveend'),0);
 }finally{restore();}
});
