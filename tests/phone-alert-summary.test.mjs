import test from 'node:test';
import assert from 'node:assert/strict';
import {phoneAlertSummary} from '../site/lib/phone-alert-summary.js';
test('phone warnings retain regional scope and failures never imply no alerts',()=>{
 assert.deepEqual(phoneAlertSummary(null),{text:'NWS · checking',tone:'neutral'});
 assert.deepEqual(phoneAlertSummary(0),{text:'NWS · 0 regional',tone:'neutral'});
 assert.deepEqual(phoneAlertSummary(3,{warnings:2}),{text:'NWS · 2 regional warnings',tone:'warning'});
 assert.deepEqual(phoneAlertSummary(1,{warnings:0}),{text:'NWS · 1 regional',tone:'neutral'});
 assert.deepEqual(phoneAlertSummary(0,{error:'offline'}),{text:'NWS · unavailable',tone:'gap'});
 assert.deepEqual(phoneAlertSummary(1,{stale:true,warnings:1}),{text:'NWS · outdated',tone:'gap'});
});

test('Command phone badge: Fresno County scope, warnings first, failures and old checks never read as no alerts',async()=>{
 const {nwsBadge}=await import('../site/lib/command-model.js');
 const now=Date.parse('2026-12-04T12:00:00Z'),a=(id,name)=>({id,name,kind:'alert'});
 const rows=[a('nws:1','Wind Advisory'),a('nws:2','Flood Warning'),{id:'road:1',name:'Road closed',kind:'road'}];
 assert.deepEqual(phoneAlertSummary(2,{warnings:1,scope:''}),{text:'NWS · 1 warning',tone:'warning'});
 let b=nwsBadge(rows,{checked:now-60_000,now});
 assert.equal(b.text,'NWS · 1 warning');assert.equal(b.tone,'warning');assert.equal(b.open,'nws:2');assert.match(b.label,/Fresno County/);
 b=nwsBadge(rows.slice(0,1),{checked:now,now});assert.equal(b.text,'NWS · 1 alert');assert.equal(b.open,'nws:1');
 b=nwsBadge([],{checked:now,now});assert.equal(b.text,'NWS · no alerts');assert.equal(b.open,null);
 assert.equal(nwsBadge([],{now}).text,'NWS · checking');
 assert.equal(nwsBadge([],{error:'offline',now}).text,'NWS · unavailable');
 b=nwsBadge(rows,{checked:now-10*60_000,now});assert.deepEqual([b.text,b.tone],['NWS · outdated','gap']);
 b=nwsBadge(rows,{checked:now-60_000,error:'HTTP 503',now});assert.deepEqual([b.text,b.tone],['NWS · outdated','gap']);assert.match(b.label,/HTTP 503/);
});
