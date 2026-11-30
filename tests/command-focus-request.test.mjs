import test from 'node:test';
import assert from 'node:assert/strict';
import {concernFocusBounds} from '../site/lib/command-model.js';
import {createCommandFocus,isMapNavigationKey} from '../command/src/focus.ts';
import * as focusModule from '../command/src/focus.ts';
const point=(x,y)=>({geometry:{type:'Point',coordinates:[x,y]}});
const kings={id:'river:kings-lower',kind:'river',watershed:'PNF',features:[point(-119.325,36.833)]};
const basin={geometry:{type:'Polygon',coordinates:[[[-119.42,36.59],[-118.33,36.59],[-118.33,37.21],[-119.42,37.21],[-119.42,36.59]]]}};

test('river-first publication retains the fit until its watershed arrives',()=>{
 const focus=createCommandFocus(concernFocusBounds);focus.request();
 assert.equal(focus.resolve(kings,{},true),undefined);
 assert.equal(focus.pending,true);
 assert.deepEqual(focus.resolve(kings,{watershed:basin},true),[-119.42,36.59,-118.33,37.21]);
 assert.equal(focus.pending,false);
});

test('manual navigation cancels outstanding focus; late data does not move the camera',()=>{
 const focus=createCommandFocus(concernFocusBounds);focus.request();focus.resolve(kings,{},true);
 focus.cancel();
 assert.equal(focus.pending,false);
 assert.equal(focus.resolve(kings,{watershed:basin},false),undefined);
 focus.request();
 assert.deepEqual(focus.resolve(kings,{watershed:basin},false),[-119.42,36.59,-118.33,37.21]);
});

test('finished collection with missing watershed still fits known points; non-rivers never wait',()=>{
 const focus=createCommandFocus(concernFocusBounds);focus.request();
 assert.deepEqual(focus.resolve(kings,{},false),[-119.325,36.833,-119.325,36.833]);
 focus.request();
 assert.deepEqual(focus.resolve({kind:'road',features:[point(-120,36.7)]},{},true),[-120,36.7,-120,36.7]);
});

test('a new request resolves only the current place, and keyboard focus alone is not navigation',()=>{
 const focus=createCommandFocus(concernFocusBounds);focus.request();focus.resolve(kings,{},true);
 focus.request();
 assert.deepEqual(focus.resolve({kind:'river',features:[point(-120.1,36.8)]},{},false),[-120.1,36.8,-120.1,36.8]);
 assert.equal(focus.resolve(kings,{watershed:basin},false),undefined);
 assert.equal(isMapNavigationKey('ArrowLeft'),true);
 assert.equal(isMapNavigationKey('+'),true);
 assert.equal(isMapNavigationKey('Tab'),false);
 assert.equal(isMapNavigationKey('Escape'),false);
});

test('an unresolved river visit never caches the preceding view, but manual camera intent is retained',()=>{
 const focus=createCommandFocus(concernFocusBounds);focus.request(kings.id);focus.resolve(kings,{},true);
 focus.request('river:millerton');
 assert.equal(focus.canCache(kings.id),false);
 focus.request(kings.id);focus.resolve(kings,{watershed:basin},false);
 focus.request('river:millerton');assert.equal(focus.canCache(kings.id),true);
 focus.request(kings.id);focus.resolve(kings,{},true);focus.cancel();
 assert.equal(focus.canCache(kings.id),true);
});

test('restoring another cached place does not mark an abandoned river fit as settled',()=>{
 const focus=createCommandFocus(concernFocusBounds);focus.request(kings.id);focus.resolve(kings,{},true);
 focus.cancel('river:millerton');
 assert.equal(focus.canCache(kings.id),false);
 assert.equal(focus.canCache('river:millerton'),true);
});

test('a queued new-place fit cannot be consumed by the old place before routing completes',()=>{
 const focus=createCommandFocus(concernFocusBounds);focus.request('river:millerton');
 assert.equal(focus.resolve(kings,{watershed:basin},false),undefined);
 assert.equal(focus.pending,true);
});

test('global three.js arrows and keyboard navigation-control clicks cancel deferred fits',t=>{
 const focus=createCommandFocus(concernFocusBounds),map=new EventTarget(),win=new EventTarget();
 const dispose=focusModule.bindFocusInput({map,window:win,cancel:()=>focus.cancel(),globalArrows:()=>true});
 t.after(()=>dispose?.());
 const key=value=>Object.assign(new Event('keydown'),{key:value});
 focus.request(kings.id);win.dispatchEvent(key('ArrowLeft'));assert.equal(focus.pending,false);
 focus.request(kings.id);map.dispatchEvent(Object.assign(new Event('click'),{detail:0}));assert.equal(focus.pending,false);
 focus.request(kings.id);win.dispatchEvent(key('Tab'));assert.equal(focus.pending,true);
});

test('the generated pointer click does not cancel a fit requested by three.js pointerup selection',t=>{
 const focus=createCommandFocus(concernFocusBounds),map=new EventTarget(),win=new EventTarget();
 const dispose=focusModule.bindFocusInput({map,window:win,cancel:()=>focus.cancel(),globalArrows:()=>true});t.after(dispose);
 map.dispatchEvent(new Event('pointerdown'));
 focus.request(kings.id);focus.resolve(kings,{},true); // three.js selects on pointerup.
 map.dispatchEvent(Object.assign(new Event('click'),{detail:1}));
 assert.equal(focus.pending,true);
 assert.deepEqual(focus.resolve(kings,{watershed:basin},false),[-119.42,36.59,-118.33,37.21]);
});
