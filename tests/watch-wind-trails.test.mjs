import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleForecastWind} from '../site/lib/watch-wind-trails.js';

test('trails interpolate signed east and north vectors with northward grid rows',()=>{
 const field={width:2,height:2,bounds:[0,0,200,200],
  vectors:new Float32Array([-12,1,4,1,-12,9,4,9])};
 assert.deepEqual(sampleForecastWind(field,50,50),[-12,1]);
 assert.deepEqual(sampleForecastWind(field,150,150),[4,9]);
 assert.deepEqual(sampleForecastWind(field,100,100),[-4,5]);
 assert.deepEqual(sampleForecastWind(field,200,0),[4,1]);
 assert.equal(sampleForecastWind(field,201,50),null);
 assert.equal(sampleForecastWind(field,NaN,50),null);
});
test('trails read the gust forecast grid by longitude and latitude, and a missing cell is not calm',()=>{
 const field={u:[-12,4,-12,4],v:[1,1,9,9],grid:{x0:-120,y0:36,dx:1,dy:1,width:2,height:2}};
 const at=(lon,lat)=>sampleForecastWind(field,lon*Math.PI/180*6378137,Math.asinh(Math.tan(lat*Math.PI/180))*6378137)?.map(v=>Math.round(v*1e6)/1e6);
 assert.deepEqual(at(-119.5,36.5),[-4,5]);assert.deepEqual(at(-119.001,36.001).map(Math.round),[4,1]);assert.equal(at(-118.9,36.5),undefined);
 field.u[0]=null;assert.equal(at(-119.5,36.5),undefined);
});
