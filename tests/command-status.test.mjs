import test from 'node:test';
import assert from 'node:assert/strict';
import {FakeElement} from './helpers/dom.mjs';
import {createCommandStatus} from '../command/src/status.ts';
function setup(){
 const nodes=new Map();const get=id=>{if(!nodes.has(id))nodes.set(id,new FakeElement());return nodes.get(id);};
 get('save-message').hidden=true;
 let resized=0;const status=createCommandStatus({get,resize:()=>resized++});
 return {status,get,resized:()=>resized};
}

test('show and explicit dismissal update the status and resize the existing map',()=>{
 const h=setup();h.status.show('Evidence captured','capture-1');
 assert.equal(h.get('save-message').hidden,false);
 assert.equal(h.get('save-message-text').textContent,'Evidence captured');
 h.get('save-message-close').onclick();
 assert.equal(h.get('save-message').hidden,true);
 assert.equal(h.get('save-message-text').textContent,'');
 assert.equal(h.resized(),2);
});

test('removing the matching capture clears success, while unrelated capture refreshes retain it',()=>{
 const h=setup();h.status.show('Evidence captured','capture-1');
 h.status.reconcileCaptures([{id:'capture-1'},{id:'capture-2'}]);
 assert.equal(h.get('save-message').hidden,false);
 h.status.reconcileCaptures([{id:'capture-2'}]);
 assert.equal(h.get('save-message').hidden,true);
 assert.equal(h.get('save-message-text').textContent,'');
});

test('a newer failure is not cleared when an earlier capture is removed',()=>{
 const h=setup();h.status.show('Evidence captured','capture-1');
 h.status.show('Save failed; verify before retrying');h.status.reconcileCaptures([]);
 assert.equal(h.get('save-message').hidden,false);
 assert.equal(h.get('save-message-text').textContent,'Save failed; verify before retrying');
});

test('scope clearing removes private status text and later capture removals do not clear a new message',()=>{
 const h=setup();h.status.show('Private success','capture-1');h.status.clear();
 assert.equal(h.get('save-message').hidden,true);
 assert.equal(h.get('save-message-text').textContent,'');
 h.status.show('Public source unavailable');h.status.reconcileCaptures([]);
 assert.equal(h.get('save-message-text').textContent,'Public source unavailable');
});
