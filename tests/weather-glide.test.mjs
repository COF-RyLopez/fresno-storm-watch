import test from 'node:test';
import assert from 'node:assert/strict';
import {createGlideLayer} from '../site/lib/weather-glide-layer.js';
import {createWeatherGlide} from '../site/lib/weather-glide.js';
const MercatorCoordinate={fromLngLat:([x,y])=>({x:x/360+.5,y:.5-y/180,z:0})};
const coordinates=[[-125,42],[-113,42],[-113,32],[-125,32]];
const frame=name=>({name,picture:{name},coordinates});
function fakeGl(){
 const uniforms={},live=new Set();
 const gl=new Proxy({},{get:(_,key)=>{
  if(key==='getUniformLocation')return (_p,name)=>name;
  if(key==='uniform1f')return (name,value)=>{uniforms[name]=value;};
  if(key==='createTexture')return ()=>{const t={};live.add(t);return t;};
  if(key==='deleteTexture')return t=>live.delete(t);
  if(/^(create|get)/.test(String(key)))return ()=>({});
  if(key===String(key).toUpperCase())return key;
  return ()=>{};}});
 return {gl,uniforms,live};
}
function layerHarness(){
 let time=0;const timers=new Map();let serial=0;const g=fakeGl();
 const layer=createGlideLayer({MercatorCoordinate,id:'x',opacity:()=>.5,now:()=>time,later:(fn,ms)=>{timers.set(++serial,{fn,ms});return serial;},cancel:id=>timers.delete(id)});
 layer.onAdd({triggerRepaint(){},getCenter:()=>[-119,37],getZoom:()=>7},g.gl);
 const draw=at=>{if(at!==undefined)time=at;layer.render(g.gl,{defaultProjectionData:{mainMatrix:new Float32Array(16)}});};
 return {...g,layer,draw,timers};
}
test('one frame moves into the next at an even pace, and the label changes at the halfway point',async()=>{
 const h=layerHarness(),a=frame('a'),b=frame('b');const first=h.layer.show(a,{durationMs:0});h.draw(0);h.draw(1);assert.equal(await first,true);
 let named=0;const next=h.layer.show(b,{durationMs:1000,onMiddle:()=>named++});
 h.draw(10);h.draw(260);assert.equal(h.uniforms.progress,.25);assert.equal(named,0);
 h.draw(510);assert.equal(h.uniforms.progress,.5);assert.equal(named,1);assert.equal(h.uniforms.opacity,.5,'strength never dips between frames');
 h.draw(1010);assert.equal(await next,true);assert.equal(named,1);assert.equal(h.live.size,1,'the frame left behind is released');
});
test('a pause finishes the move quickly and lands on the published frame',async()=>{
 const h=layerHarness();const first=h.layer.show(frame('a'),{durationMs:0});h.draw(0);h.draw(1);await first;
 const next=h.layer.show(frame('b'),{durationMs:1000});h.draw(0);h.draw(300);h.layer.settle(200);
 h.draw(300);assert(Math.abs(h.uniforms.progress-.3)<.01,'without a jump');h.draw(501);assert.equal(await next,true);
});
test('a newer frame takes over; the older one reports it was not shown',async()=>{
 const h=layerHarness();const old=h.layer.show(frame('a'),{durationMs:500});h.draw(0);
 const next=h.layer.show(frame('b'),{durationMs:100});assert.equal(await old,false);h.draw(0);h.draw(101);assert.equal(await next,true);
 h.layer.clear();assert.equal(h.live.size,0);
});
test('a page that stops drawing does not hold playback for ever',async()=>{
 const h=layerHarness(),shown=h.layer.show(frame('a'),{durationMs:500});
 [...h.timers.values()].at(-1).fn();assert.equal(await shown,true);
});
function glideHarness(){
 let pitch=0;const events={},layers=new Set(),draped=[],shown=[];let onFailure;
 const map={getPitch:()=>pitch,on:(n,f)=>events[n]=f,off(){},addLayer:l=>layers.add(l.id),getLayer:id=>layers.has(id),removeLayer:id=>layers.delete(id)};
 const glide=createWeatherGlide(map,'rain',{MercatorCoordinate,before:()=>'roads',reducedMotion:()=>false,raster:{set:async image=>{draped.push(image?.blob??null);return true;},destroy(){}},
  createLayer:o=>{onFailure=o.onFailure;return {id:o.id,show:async f=>{shown.push(f.picture);return true;},settle(){}};}});
 return {glide,layers,draped,shown,events,fail:()=>onFailure(),tilt:v=>{pitch=v;events.pitch();}};
}
const settle=()=>new Promise(r=>setImmediate(r));
test('seen from above the picture glides; tilting hands the same frame to the terrain before the flat one goes',async()=>{
 const h=glideHarness(),image={blob:'file',picture:{},coordinates};
 assert.equal(await h.glide.set(image),true);assert(h.layers.has('rain-glide'));assert.deepEqual(h.draped,[]);
 h.tilt(50);await settle();assert.deepEqual(h.draped,['file']);assert(!h.layers.has('rain-glide'));
 h.tilt(0);await h.glide.set({...image,picture:{}});await settle();assert(h.layers.has('rain-glide'));assert.equal(h.draped.at(-1),null);
 await h.glide.set(null);assert.equal(h.layers.size,0);
});
test('a graphics failure falls back to the plain picture and stays there',async()=>{
 const h=glideHarness();await h.glide.set({blob:'one',picture:{},coordinates});h.fail();await settle();
 assert.equal(h.glide.broken,true);assert.deepEqual(h.draped,['one']);
 await h.glide.set({blob:'two',picture:{},coordinates});assert.equal(h.draped.at(-1),'two');assert.equal(h.layers.size,0);
});
test('a file made only for the terrain is made only when the map is tilted',async()=>{
 const h=glideHarness();let made=0;const image={blob:'plain',picture:{},coordinates,prepare:async()=>{made++;return {blob:'faded'};}};
 await h.glide.set(image);assert.equal(made,0);h.tilt(40);await settle();await settle();assert.deepEqual(h.draped,['faded']);
});
