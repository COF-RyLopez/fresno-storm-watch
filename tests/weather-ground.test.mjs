import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WEATHER_FLOOR,aboveWater,addWeatherShelf} from '../site/lib/weather-ground.js';

const {layers}=JSON.parse(readFileSync(new URL('../site/basemaps/frog-waterways-dark/root.json',import.meta.url),'utf8'));

test('weather goes above the ocean and lakes of the published basemap, and below its roads and names',()=>{
 const at=layers.findIndex(l=>l.id===aboveWater(layers));
 const ocean=layers.findIndex(l=>l.id.startsWith('Marine area')&&l.type==='fill');
 assert(ocean>0&&ocean<at,'an ocean painted over the weather cuts every storm off at the coast');
 for(const [i,l] of layers.entries()){
  if(l.type==='fill'&&/water|marine/i.test(l['source-layer']??''))assert(i<at,`${l.id} would hide the weather over it`);
  if(/^Road/.test(l['source-layer']??''))assert(i>at,`${l.id} should stay readable`);
  if(l.type==='symbol'&&/^(City|Admin)/.test(l['source-layer']??''))assert(i>at,`${l.id} should stay readable`);
 }
});
test('a basemap without filled water keeps weather under its first line',()=>{
 assert.equal(aboveWater([{id:'land',type:'fill'},{id:'road',type:'line'}]),'road');
 assert.equal(aboveWater([{id:'land',type:'fill'}]),undefined);
});
test('weather and the sea shading take their places in either order: shading always underneath',()=>{
 for(const order of [['weather','sea'],['sea','weather']]){
  const ids=['ocean','road'],map={addLayer(l,before){ids.splice(ids.indexOf(before),0,l.id);}},ceiling=addWeatherShelf(map,'road');
  for(const id of order)map.addLayer({id},id==='sea'?WEATHER_FLOOR:ceiling);
  assert.deepEqual(ids,['ocean','sea',WEATHER_FLOOR,'weather',ceiling,'road']);
 }
});
