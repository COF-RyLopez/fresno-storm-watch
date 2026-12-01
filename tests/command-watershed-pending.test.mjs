import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommandFeeds} from '../site/lib/command-data.js';
import {createCommandFocus} from '../command/src/focus.ts';
import {concernFocusBounds} from '../site/lib/command-model.js';

test('a retained watershed failure remains qualified while a new attempt is pending, then clears on success',async t=>{
 let latest,retry=false,release;
 const waiting=new Promise(resolve=>release=resolve);
 const feeds=createCommandFeeds({baseUrl:new URL('https://example.invalid/'),onChange:s=>latest=s,fetchImpl:async input=>{
  const url=new URL(input);
  if(retry&&url.pathname.endsWith('/reservoir-watersheds.geojson')){await waiting;return Response.json({features:[]});}
  if(retry&&url.pathname.endsWith('/watershed-timeline.json'))return Response.json({windows:[]});
  return new Response('',{status:503});
 }});
 t.after(()=>{release();feeds.destroy();});
 await feeds.refresh();assert.ok(latest.errors['Watershed timing']);
 retry=true;const refreshing=feeds.refresh();
 assert.ok(latest.errors['Watershed timing'],'retained failure must not be relabeled successful during retry');
 assert.equal(latest.watershedPending,true);
 const focus=createCommandFocus(concernFocusBounds);focus.request('river:kings-lower');
 assert.equal(focus.resolve({id:'river:kings-lower',kind:'river',watershed:'PNF',features:[]},{},latest.watershedPending),undefined);
 assert.equal(focus.pending,true);
 release();await refreshing;
 assert.equal(latest.watershedPending,false);assert.equal(latest.errors['Watershed timing'],undefined);
});
