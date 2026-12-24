import test from 'node:test';
import assert from 'node:assert/strict';
import {setupAuth} from '../site/lib/auth.js';

const config={clientId:'app',portalUrl:'https://county.example',authNamespace:'test'};
/** A signed-out browser that still carries the shared flag from an earlier sign-in, with a fake ArcGIS SDK. */
async function open(t,{live=false,flag='1'}={}){
  const values=new Map(flag?[['frog-county-signin',flag]]:[]),calls={login:0},sessions=[],listeners={};
  let signedIn=live;
  const element=()=>({attributes:{},textContent:'',setAttribute(k,v){this.attributes[k]=v;},removeAttribute(k){delete this.attributes[k];}});
  const button=element(),status=element();
  const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const saved={window:globalThis.window,document:globalThis.document,setInterval:globalThis.setInterval};
  t.after(()=>Object.assign(globalThis,saved));
  globalThis.window={localStorage,sessionStorage:localStorage,addEventListener:(type,fn)=>{listeners[type]=fn;}};
  globalThis.document={hidden:false,querySelector:s=>s==='#sign-in'?button:s==='#identity-status'?status:null,addEventListener(){}};
  globalThis.setInterval=()=>0;
  const identity={registerOAuthInfos(){},async checkSignInStatus(){if(!signedIn)throw Error('signed out');},
    async getCredential(){calls.login++;signedIn=true;},findCredential:()=>({token:'t',expires:Infinity}),destroyCredentials(){signedIn=false;}};
  class Portal{user={username:'operator'};async load(){}}
  await setupAuth(config,false,s=>sessions.push(s),{loadSdk:async()=>({import:async()=>[class{},identity,Portal]})});
  return {button,status,calls,sessions,values,listeners};
}

test('opening a page never starts the ArcGIS login, even when an earlier sign-in is remembered',async t=>{
  const page=await open(t);
  assert.equal(page.calls.login,0);
  assert.equal(page.status.textContent,'Not signed in · sign in for private work');
  assert.equal('disabled' in page.button.attributes,false);
});

test('pressing the button starts the login once and signs in',async t=>{
  const page=await open(t,{flag:null});
  await page.button.onclick();
  assert.equal(page.calls.login,1);
  assert.equal(page.sessions.at(-1).username,'operator');
  assert.equal(page.values.get('frog-county-signin'),'1');
});

test('a session ArcGIS still holds is restored without a login, and signing out clears the flag',async t=>{
  const page=await open(t,{live:true});
  assert.equal(page.calls.login,0);
  assert.equal(page.status.textContent,'Signed in as operator');
  await page.button.onclick();
  assert.equal(page.values.has('frog-county-signin'),false);
  assert.equal(page.sessions.at(-1),null);
});

test('signing out in another tab signs this one out',async t=>{
  const page=await open(t,{live:true});
  page.listeners.storage({key:'frog-county-signin',newValue:null});
  assert.equal(page.sessions.at(-1),null);
  assert.match(page.status.textContent,/another tab/);
});
