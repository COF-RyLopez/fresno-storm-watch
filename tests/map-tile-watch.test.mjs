import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {watchMapTiles} from '../site/lib/map-tile-watch.js';
function harness(){
 const map=new EventEmitter(),asked=[],said=[],due=[];
 map.getSource=id=>({terrain:{type:'raster-dem'},relief:{type:'raster-dem'},base:{type:'vector'},'command-snowfall-0':{type:'image'}})[id];
 map.refreshTiles=(id,tiles)=>asked.push([id,tiles[0].x]);
 const stop=watchMapTiles(map,n=>said.push(n),{schedule:fn=>(due.push(fn),due.length),cancel(){}});
 const tile=(x,state='errored')=>({state,tileID:{canonical:{z:8,x,y:1}}});
 return {map,asked,said,stop,run:()=>due.splice(0).forEach(fn=>fn()),
  fail:(sourceId,x=1)=>map.emit('error',{sourceId,tile:tile(x),error:Error('Load failed')}),
  load:(sourceId,x=1)=>map.emit('sourcedata',{sourceId,tile:tile(x,'loaded')})};
}
test('one dropped tile is asked for again and never announced',t=>{
 t.mock.method(console,'warn',()=>{});const h=harness();
 h.fail('terrain');assert.deepEqual(h.said,[]);h.run();assert.deepEqual(h.asked,[['terrain',1]]);
 h.load('terrain');h.run();assert.deepEqual(h.said,[]);assert.equal(h.asked.length,1);
});
test('a tile that keeps failing is named, and the notice is taken back when it arrives',t=>{
 t.mock.method(console,'warn',()=>{});const h=harness();
 h.fail('relief');h.run();h.fail('relief');h.run();assert.deepEqual(h.said,[]);h.fail('relief');
 assert.deepEqual(h.said,[{kind:'tiles',text:'Part of the background did not load: terrain shading.'}]);
 h.load('relief');assert.equal(h.said.at(-1),null);
});
test('moving the map asks again for tiles that were given up on',t=>{
 t.mock.method(console,'warn',()=>{});const h=harness();
 for(let i=0;i<3;i++){h.fail('base',7);h.run();}
 assert.match(h.said.at(-1).text,/roads and place names/);const before=h.asked.length;
 h.map.emit('moveend');assert.equal(h.said.at(-1),null);assert.equal(h.asked.length,before+1);
});
test('weather pictures are not background; a lost graphics context is announced until restored',t=>{
 t.mock.method(console,'warn',()=>{});const h=harness();
 h.fail('command-snowfall-0');h.map.emit('error',{error:Error('style')});h.run();assert.deepEqual(h.asked,[]);assert.deepEqual(h.said,[]);
 h.map.emit('webglcontextlost');assert.equal(h.said[0].kind,'context');h.map.emit('webglcontextrestored');assert.equal(h.said[1],null);
 h.stop();assert.equal(h.map.listenerCount('error'),0);
});
