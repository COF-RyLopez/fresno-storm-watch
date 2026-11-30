import test from 'node:test';
import assert from 'node:assert/strict';
import {concernFocusBounds} from '../site/lib/command-model.js';

const point=(x,y)=>({type:'Feature',geometry:{type:'Point',coordinates:[x,y]}});
const basin={type:'Feature',geometry:{type:'Polygon',coordinates:[[[-119.5,36.8],[-118.3,36.8],[-118.3,37.2],[-119.5,37.2],[-119.5,36.8]]]}};

test('a Pine Flat trigger fits its watershed and downstream watchpoint, not just the dam',()=>{
 const c={kind:'river',features:[point(-119.33,36.83),point(-119.7,36.65)]};
 const bounds=concernFocusBounds(c,{triggers:[point(-119.33,36.83)],watershed:basin});
 assert.deepEqual(bounds,[-119.7,36.65,-118.3,37.2]);
});

test('river focus retains configured context when a watershed is missing; absent geometry stays unknown',()=>{
 assert.deepEqual(concernFocusBounds({kind:'river',features:[point(-120.05,36.8)]},{triggers:[point(-119.7,37)]}),[-120.05,36.8,-119.7,37]);
 assert.equal(concernFocusBounds({kind:'river',features:[]},{triggers:[{geometry:null}]}),null);
});

test('a triggered non-river concern keeps its local focus rather than adopting unrelated context',()=>{
 assert.deepEqual(concernFocusBounds({kind:'power',features:[point(-120,36)]},{triggers:[point(-119.7,36.9)],watershed:basin,gauges:[point(-118,38)]}),[-119.7,36.9,-119.7,36.9]);
 assert.deepEqual(concernFocusBounds({kind:'care',features:[point(-119.8,36.8)]},{triggers:[point(-119.7,36.9)]}),[-119.8,36.8,-119.7,36.9]);
});

test('an alert without triggers fits its official geometry and relevant gauges',()=>{
 assert.deepEqual(concernFocusBounds({kind:'alert',features:[point(-119.8,36.8)]},{gauges:[point(-119.7,36.9)]}),[-119.8,36.8,-119.7,36.9]);
});
