import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createGlideLayer} from '../site/lib/weather-glide-layer.js';
import {createWeatherGlide} from '../site/lib/weather-glide.js';
import {keepGround} from '../site/lib/weather-ground.js';
const MercatorCoordinate={fromLngLat:([x,y])=>({x:x/360+.5,y:.5-y/180,z:0})};
const coordinates=[[-125,42],[-113,42],[-113,32],[-125,32]];
const frame=name=>({name,picture:{name},coordinates});
function fakeGl(){
 const uniforms={},live=new Set();
 const gl=new Proxy({},{get:(_,key)=>{
  if(key==='getUniformLocation')return (_p,name)=>name;
  if(key==='uniform1f')return (name,value)=>{uniforms[name]=value;};
  if(key==='uniformMatrix4fv')return (name,_t,value)=>{uniforms[name]=value;};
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
 return {...g,layer,draw,timers,tick:at=>{time=at;}};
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
test('on a tilted map one moment is drawn into every tile, the ground is redrawn only while moving, and nothing is drawn flat',async()=>{
 const h=layerHarness(),frames=[];h.layer.draped=true;
 const picture=at=>{h.tick(at);h.layer.prerender();frames.push([0,1].map(x=>{h.layer.renderToTerrainTile(h.gl,{tileID:{canonical:{x,y:0,z:1}}});return h.uniforms.progress;}));};
 const first=h.layer.show(frame('a'),{durationMs:0});picture(0);picture(1);await first;
 let named=0;const next=h.layer.show(frame('b'),{durationMs:1000,onMiddle:()=>named++});
 picture(10);const before=h.layer.terrainTileRevision;picture(260);assert.deepEqual(frames.at(-1),[.25,.25]);assert(h.layer.terrainTileRevision>before);assert.equal(named,0);
 picture(510);assert.equal(named,1);picture(1010);assert.equal(await next,true);
 picture(1020);const still=h.layer.terrainTileRevision;picture(1030);picture(1040);assert.equal(h.layer.terrainTileRevision,still,'a picture at rest costs nothing');
 h.layer.draped=false;assert.equal(h.layer.renderToTerrainTile,undefined);
});
test('a tile gets its own part of the world, north up',()=>{
 const h=layerHarness();h.layer.draped=true;void h.layer.show(frame('a'));h.layer.prerender();
 h.layer.renderToTerrainTile(h.gl,{tileID:{canonical:{x:1,y:2,z:2}}});
 const m=h.uniforms.matrix,at=(x,y)=>[m[0]*x+m[12],m[5]*y+m[13]];
 assert.deepEqual(at(.25,.75),[-1,-1],'south-west corner');assert.deepEqual(at(.5,.5),[1,1],'north-east corner');
});
function glideHarness(){
 let pitch=0;const events={},layers=new Set(),plain=[],shown=[],made=[];let onFailure,released=0;
 const map={terrain:{tileManager:{releaseAllRTT:()=>released++}},getPitch:()=>pitch,on:(n,f)=>events[n]=f,off(){},addLayer:l=>layers.add(l.id),getLayer:id=>layers.has(id),removeLayer:id=>layers.delete(id)};
 const glide=createWeatherGlide(map,'rain',{MercatorCoordinate,before:()=>'roads',reducedMotion:()=>false,raster:{set:async image=>{plain.push(image?.blob??null);return true;},destroy(){}},
  createLayer:o=>{onFailure=o.onFailure;const layer={id:o.id,draped:false,show:async f=>{shown.push(f.picture);return true;},settle(){}};made.push(layer);return layer;}});
 return {glide,layers,plain,shown,made,released:()=>released,fail:()=>onFailure(),tilt:v=>{pitch=v;events.pitch();}};
}
const settle=()=>new Promise(r=>setImmediate(r));
test('tilting lays the same gliding picture over the terrain, and it keeps gliding',async()=>{
 const h=glideHarness();assert.equal(await h.glide.set({blob:'file',picture:{},coordinates}),true);const [layer]=h.made;assert.equal(layer.draped,false);
 const before=h.released();h.tilt(20);assert.equal(layer.draped,true);assert.equal(h.released(),before+1);h.tilt(50);assert.equal(h.released(),before+1,'once, not on every step of the tilt');
 await h.glide.set({blob:'next',picture:{},coordinates});await settle();
 assert.equal(h.made.length,1);assert.equal(h.shown.length,2);assert.deepEqual(h.plain,[],'the stepping picture is never used');
 h.tilt(0);assert.equal(layer.draped,false);await h.glide.set(null);assert.equal(h.layers.size,0);
});
test('a layer opened on a tilted map starts out laid over the terrain',async()=>{
 const h=glideHarness();h.tilt(50);await h.glide.set({picture:{},coordinates});assert.equal(h.made[0].draped,true);
});
test('a graphics failure falls back to the plain picture and stays there',async()=>{
 const h=glideHarness();await h.glide.set({blob:'one',picture:{},coordinates});h.fail();await settle();
 assert.equal(h.glide.broken,true);assert.deepEqual(h.plain,['one']);
 await h.glide.set({blob:'two',picture:{},coordinates});assert.equal(h.plain.at(-1),'two');assert.equal(h.layers.size,0);
});
test('a file needed only by the plain picture is made only for it',async()=>{
 const h=glideHarness();let made=0;const image={blob:'plain',picture:{},coordinates,prepare:async()=>{made++;return {blob:'faded'};}};
 await h.glide.set(image);h.tilt(40);await settle();assert.equal(made,0);h.fail();await settle();await settle();assert.deepEqual(h.plain,['faded']);
});
test('new place numbers do not repaint the ground; anything else still does',()=>{
 const listeners=new Set(),repainted=[],repaint=e=>repainted.push(e.sourceId??e.dataType);listeners.add(repaint);
 const fire=e=>{for(const f of listeners)f(e);},style={_changed:false,_updatedLayers:{},_removedLayers:{},_updatedSources:{},_updatedPaintProps:{},
  on:(_n,f)=>listeners.add(f),off:(_n,f)=>listeners.delete(f),
  update(){const changed=this._changed;this._changed=false;this._updatedPaintProps={};if(changed)fire({dataType:'style'});}};
 const quietly=keepGround({style,_terrainDataCallback:repaint},['numbers']);
 const addPicture=()=>{style._changed=true;fire({dataType:'style'});},paint=()=>{style._changed=true;style._updatedPaintProps={roads:true};};
 fire({dataType:'source',sourceId:'numbers',tile:{}});quietly(addPicture);quietly(addPicture);style.update();assert.deepEqual(repainted,[]);
 fire({dataType:'source',sourceId:'roads',tile:{}});assert.deepEqual(repainted,['roads']);
 paint();style.update();assert.equal(repainted.length,2,'a change on its own');
 quietly(addPicture);paint();style.update();assert.equal(repainted.length,3,'a change after a new number');
 paint();quietly(addPicture);style.update();assert.equal(repainted.length,4,'a change before a new number');
 assert.throws(()=>quietly(()=>{throw Error('no');}));fire({dataType:'style'});assert.equal(repainted.length,5);
 assert.equal(keepGround({style:{}},[])(()=>7),7,'a map without those parts still gets the change');
});
test('the MapLibre in use still has the parts this relies on',async()=>{
 const text=await readFile(new URL('../site/vendor/maplibre-6.15.0/maplibre-gl.mjs',import.meta.url),'utf8');
 for(const name of ['_terrainDataCallback','releaseAllRTT','renderToTerrainTile','terrainTileRevision','_changed','_updatedLayers','_removedLayers','_updatedSources','_updatedPaintProps'])assert(text.includes(name),name);
});
