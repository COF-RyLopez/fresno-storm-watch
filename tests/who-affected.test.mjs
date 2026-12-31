import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {affected,affectedScope,countyPower,homesIn,homesWords,loadHomes,powerChecked} from '../site/lib/who-affected.js';
import {alertFacts,sayIt,withPeople} from '../site/lib/say-it.js';

const now=Date.parse('2026-12-31T18:00:00Z');
const square=(x,y,size)=>({type:'Polygon',coordinates:[[[x,y],[x+size,y],[x+size,y+size],[x,y+size],[x,y]]]});
const record=(id,kind,geometry,more={})=>({id,kind,name:id,change:'',features:[{type:'Feature',geometry,properties:{}}],...more});
const at=(x,y)=>({type:'Point',coordinates:[x,y]});
const alert=record('alert:1','alert',square(-120,36,.5),{name:'Flood Warning'});
const feeds=(concerns=[],more={})=>({concerns,reference:[],errors:{},power:{feeds:{}},checked:{'River & reservoir evidence':now,'County roads':now,'Care & evacuation context':now},...more});
const outage=(id,x,customers,status='outage')=>record(id,'power',square(x,36.1,.05),{powerRow:{status},utilityUpdate:{customers}});
const tell=(f,more={})=>affected({scope:affectedScope(alert),count:3142,feeds:f,...more},now);

test('home counts add up to the 2020 Census total and are refused when they do not',async()=>{
 const text=await readFile(new URL('../site/data/homes.json',import.meta.url),'utf8'),fetcher=body=>async()=>({ok:true,json:async()=>body});
 const homes=await loadHomes(undefined,fetcher(JSON.parse(text)));
 assert.equal(homes.blocks.reduce((a,b)=>a+b[2],0),338441);
 await assert.rejects(loadHomes(undefined,fetcher({...JSON.parse(text),blocks:homes.blocks.slice(1)})),/incomplete/);
 await assert.rejects(loadHomes(undefined,async()=>({ok:false})),/unavailable/);
});
test('homes are counted once inside the outline, holes are left out, and overlapping zones do not count twice',()=>{
 const homes={year:2020,blocks:[[-119.9,36.1,10],[-119.7,36.3,5],[-121,36.1,99]]};
 const twice={...alert,features:[...alert.features,...alert.features]};
 assert.equal(homesIn(affectedScope(twice),homes),15);
 const hole=square(-120,36,.5);hole.coordinates.push(square(-119.95,36.05,.1).coordinates[0]);
 assert.equal(homesIn(affectedScope({...alert,features:[{geometry:hole}]}),homes),5);
});
test('a burn scar counts what is within two miles, not only the burned ground',()=>{
 const scope=affectedScope({},{id:'burn-scar:x'},square(-119.2,36.9,.1));
 // Two miles is about .029 degrees of latitude here.
 assert.equal(homesIn(scope,{year:2020,blocks:[[-119.15,36.95,1],[-119.15,37.02,20],[-119.15,37.04,300]]}),21);
 assert.match(scope.label,/2 miles/);
 const f=feeds([outage('near',-119.09,40)]);f.concerns[0].features[0].geometry=square(-119.08,36.92,.01);
 assert.match(affected({scope,count:21,feeds:f},now).line,/40 customers without power/);
});
test('counts are said round, never to the last home',()=>{
 assert.deepEqual([0,9,14,142,3142,338441].map(n=>homesWords(n)),['fewer than 10 homes','fewer than 10 homes','about 10 homes','about 140 homes','about 3,100 homes','about 340,000 homes']);
 assert.equal(homesWords(3142,true),'up to about 3,100 homes');
});
test('the line names homes, care homes, hospitals, power, roads and evacuation zones that are inside',()=>{
 const out=tell(feeds([outage('a',-119.9,120),outage('b',-119.8,20),outage('far',-121,900),outage('planned',-119.7,5000,'warning'),
  record('Manning Ave','road',{type:'LineString',coordinates:[[-119.9,36.2],[-119.8,36.2]]},{review:true}),
  record('zone:1','zone',square(-119.9,36.1,.1),{name:'Evacuation zone K12',change:'Evacuation Order'}),
  record('n','care',at(-119.9,36.1),{careKind:'SNF'}),record('i','care',at(-119.9,36.2),{careKind:'ICFDDN'}),record('h','care',at(-119.9,36.3),{careKind:'GACH'}),record('d','care',at(-119.9,36.3),{careKind:'ESRD/CDC'})]));
 assert.equal(out.line,'Evacuation Order: zone K12. About 3,100 homes, 2 care homes and 1 hospital. 140 customers without power. 1 County road closure or detour record: Manning Ave.');
 assert.equal(out.gaps,'');assert.equal(out.quiet,'');
 assert.equal(out.rows.find(r=>r.label==='Dialysis centers').value,'1');
});
test('nothing found is "on record", and old road records are never called closed or open',()=>{
 const out=tell(feeds([record('old','road',at(-119.9,36.1),{oldRecord:true})]));
 assert.equal(out.quiet,'No care home, power outage or County road closure on record here.');
 assert.match(out.rows.find(r=>r.label==='County roads').note,/1 older record not confirmed closed or open/);
});
test('a failed or unfinished check is named and never reads as none',()=>{
 const failed=tell(feeds([],{errors:{'County roads':'x','Care & evacuation context':'x'},power:{feeds:{pge:{error:'x'}}}}),{count:null});
 assert.equal(failed.gaps,'Could not be checked: evacuation zones, care homes, homes, power and County roads.');
 assert.equal(failed.line+failed.quiet,'');assert.deepEqual(failed.rows,[]);
 assert.match(tell(feeds([],{checked:{}}),{count:undefined}).gaps,/^Still checking: evacuation zones, care homes, homes, power and County roads\.$/);
 // An hour-old list of evacuation zones no longer speaks for now.
 const f=feeds();f.checked['Care & evacuation context']=now-3700000;
 assert.match(tell(f).gaps,/evacuation zones and care homes/);
});
test('a place without an outline says what could not be counted',()=>{
 assert.match(affected({scope:affectedScope({}, {id:'river:pine-flat'},null),count:5,feeds:feeds()},now).gaps,/have not been counted/);
 assert.match(affected({scope:affectedScope({features:[]}),count:5,feeds:feeds()},now).gaps,/without a map outline/);
});
test('a creek says the count is for the land that drains to it, not for a flood',()=>{
 const scope=affectedScope({}, {id:'river:mill'},square(-120,36,.5));
 assert.equal(affected({scope,count:1663,feeds:feeds()},now).line,'About 1,700 homes. How many could flood is not known.');
});
test('county power adds up outages, and a failed source gives no number',()=>{
 const f=feeds([outage('a',-119.9,120),outage('b',-119.8,null)]);
 assert.equal(countyPower(f),'120 customers or more without power.');
 assert.equal(countyPower(feeds()),'');
 f.power.feeds.pge={error:'x'};assert.equal(powerChecked(f),false);assert.equal(countyPower(f),'');
});
test('Say it puts who is there after where, and leaves out what was not found',()=>{
 const facts=withPeople(alertFacts({...alert,quality:'',guidance:{tags:[]},alertZones:[]},now),tell(feeds()));
 const where=sayIt({facts,form:'phone'},now).parts.find(p=>p.label==='Where').text;
 assert.match(where,/In the alert area: About 3,100 homes\./);assert.doesNotMatch(where,/on record/);
 assert.equal(withPeople(facts,null),facts);
 assert.match(withPeople(facts,tell(feeds([],{checked:{}}))).where,/Not checked yet: evacuation zones/);
});
