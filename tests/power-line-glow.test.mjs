import test from 'node:test';
import assert from 'node:assert/strict';
import {powerLineStates,simplifyPath,LINE_STATES} from '../site/lib/power-line-glow.js';

const line=(id,coords,props={})=>({type:'Feature',id,geometry:{type:'MultiLineString',coordinates:[coords]},properties:{id,kind:'power-line',network:'circuit',utility:'PG&E',color:'#b48ce8',name:id,...props}});
const square=(x0,y0,x1,y1)=>[[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]];
const row=(status,rings,more={})=>({status,utility:'PG&E',name:'Test area',geometries:[{rings}],...more});
const coll=(...features)=>({type:'FeatureCollection',features});
const path=[[-119.80,36.70],[-119.79,36.70],[-119.78,36.70],[-119.77,36.70]];

test('a line is split where it crosses a published outage area; the rest keeps its glow', () => {
  const out=powerLineStates({collection:coll(line('a',path)),rows:[row('outage',square(-119.792,36.69,-119.778,36.71))]});
  const states=Object.fromEntries(out.features.map(f=>[f.properties.glow,f]));
  assert.deepEqual(Object.keys(states).sort(),['live','off']);
  assert.equal(states.off.geometry.coordinates.flat().length,2); // the middle segment only
  assert.equal(states.off.properties.color,LINE_STATES.off.color);assert.equal(states.off.properties.dashed,true);
  assert.equal(states.live.geometry.coordinates.length,2); // both ends, as separate runs
});

test('restored, cancelled and point-only records never darken a line; PSPS warnings turn it amber', () => {
  const rings=square(-119.9,36.6,-119.7,36.8);
  for(const status of ['restored','cancelled','unknown'])
    assert(powerLineStates({collection:coll(line('a',path)),rows:[row(status,rings)]}).features.every(f=>f.properties.glow==='live'));
  assert(powerLineStates({collection:coll(line('a',path)),rows:[{status:'outage',utility:'PG&E',name:'p',geometries:[{x:-119.79,y:36.7}]}]}).features.every(f=>f.properties.glow==='live'));
  assert(powerLineStates({collection:coll(line('a',path)),rows:[row('warning',rings)]}).features.every(f=>f.properties.glow==='watch'));
  // An outage area wins over an overlapping warning.
  assert(powerLineStates({collection:coll(line('a',path)),rows:[row('warning',rings),row('psps',rings)]}).features.every(f=>f.properties.glow==='off'));
});

test('stale reference lines get no glow; substations pass through; heights follow line type', () => {
  const sub={type:'Feature',id:'s',geometry:{type:'Point',coordinates:[-119.8,36.7]},properties:{kind:'power-substation'}};
  const out=powerLineStates({collection:coll(line('a',path,{color:'#a5afb8'}),line('t',path,{network:'line'}),sub),rows:[]});
  assert.equal(out.features.find(f=>f.id==='a:stale').properties.glow,'stale');
  assert.equal(out.features.find(f=>f.id==='t:live').properties.height,30);
  assert.equal(out.features.find(f=>f.id==='a:stale').properties.height,12);
  assert(out.features.includes(sub));
});

test('simplification keeps endpoints and bends, drops collinear noise', () => {
  const p=[[-119.8,36.7],[-119.79,36.70000001],[-119.78,36.7],[-119.78,36.72]];
  assert.deepEqual(simplifyPath(p,15),[p[0],p[2],p[3]]);
});
