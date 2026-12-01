import test from 'node:test';
import assert from 'node:assert/strict';
import {FakeElement,withGlobals} from './helpers/dom.mjs';
import {createCommandStatus} from '../command/src/status.ts';
function setup(options={}){
 const nodes=new Map();const get=id=>{if(!nodes.has(id))nodes.set(id,new FakeElement());return nodes.get(id);};
 get('save-message').hidden=true;
 let resized=0;const status=createCommandStatus({get,resize:()=>resized++,...options});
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

function focusControl(){
 const node=new FakeElement('button');node.hidden=false;node.focused=0;
 node.focus=()=>node.focused++;
 node.getClientRects=()=>node.hidden?[]:[{}];
 node.closest=()=>node.hidden?node:null;
 return node;
}
test('explicit Dismiss returns focus to the initiating control',()=>{
 const origin=focusControl(),fallback=focusControl();
 const h=setup({activeElement:()=>origin,focusFallback:()=>fallback});
 h.status.show('Choose an incident');h.get('save-message-close').onclick();
 assert.equal(origin.focused,1);assert.equal(fallback.focused,0);
});
test('Dismiss never focuses a removed, hidden or disabled origin',()=>{
 for(const change of [node=>node.isConnected=false,node=>node.hidden=true,node=>node.setAttribute('disabled','')]){
  const origin=focusControl(),fallback=focusControl();
  const h=setup({activeElement:()=>origin,focusFallback:()=>fallback});
  h.status.show('Choose an incident');change(origin);h.get('save-message-close').onclick();
  assert.equal(origin.focused,0);assert.equal(fallback.focused,1);
 }
});
test('automatic capture/scope invalidation does not steal keyboard focus',()=>{
 const origin=focusControl(),fallback=focusControl();
 const h=setup({activeElement:()=>origin,focusFallback:()=>fallback});
 h.status.show('Captured','id');h.status.reconcileCaptures([]);
 h.status.show('Private error');h.status.clear();
 assert.equal(origin.focused,0);assert.equal(fallback.focused,0);
});
test('a status update while Dismiss is focused preserves the original return target',()=>{
 const origin=focusControl(),fallback=focusControl();let active=origin;
 const h=setup({activeElement:()=>active,focusFallback:()=>fallback});
 h.status.show('First');active=h.get('save-message-close');
 h.get('save-message').append(active);h.status.show('Newer source error');active.onclick();
 assert.equal(origin.focused,1);assert.equal(fallback.focused,0);
});
test('background statuses and Safari clicks with body active use the destination fallback',async()=>{
 const body=focusControl(),fallback=focusControl();
 await withGlobals({document:{body,documentElement:focusControl(),activeElement:body}},()=>{
  const h=setup({focusFallback:()=>fallback});
  h.status.show('Background source unavailable');h.get('save-message-close').onclick();
  assert.equal(body.focused,0);assert.equal(fallback.focused,1);
 });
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
