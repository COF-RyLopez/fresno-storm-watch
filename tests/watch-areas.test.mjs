import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {alertsFor,areaLayer,areaShape,loadWaterContacts,validateWaterContacts,watchAreas,whoToCall} from '../site/lib/watch-areas.js';
import {advisoryMatches} from '../site/lib/command-model.js';
import {gaugeDisplay} from '../site/lib/command-gauge.js';

const read=async name=>JSON.parse(await readFile(new URL('../site/data/'+name,import.meta.url)));
const contacts=await read('water-contacts.json'),shapes=await read('creek-watersheds.json'),settings=await read('reservoir-watchlist.json');
const now=Date.parse('2026-12-30T06:00:00Z'),HOUR=3600000,friday=Date.parse('2027-01-01T18:00:00Z');
const display=(over={})=>({units:'ft',current:true,value:2.6,forecast:{value:8.3,time:friday},thresholds:[{level:'action',value:5}],
 crossings:[{level:'action',value:5,time:friday-9*HOUR}],shortName:'Gauge',...over});
const gauge=(key,area,d)=>({type:'Feature',geometry:{type:'Point',coordinates:[-120.47,36.21]},properties:{id:'river:'+area,gaugeId:key,gaugeDisplay:d}});
const areas=(gauges,over={})=>watchAreas({gauges,reservoirs:null,settings:null,contacts,...over},now);

test('nothing shows while nothing is past a published limit',()=>{
 assert.deepEqual(areas([]),[]);
 assert.deepEqual(areas([gauge('LGCC1','los-gatos',display({forecast:{value:4.9,time:friday}}))]),[]);
 assert.deepEqual(areas([gauge('MLPC1','mill-creek',display({thresholds:[]}))]),[],'no published stage, so no limit to pass');
 assert.deepEqual(areas([gauge('LGCC1','los-gatos',display({units:'cfs'}))]),[]);
 assert.deepEqual(areas([gauge('LGCC1','los-gatos',display({current:false,value:9,forecast:null}))]),[],'an old reading is not a level');
});
test('a creek forecast past its stage says when, how high, and who to bring in',()=>{
 const [a,...rest]=areas([gauge('WARC1','los-gatos',display({thresholds:[]})),gauge('LGCC1','los-gatos',display())]);
 assert.equal(rest.length,0);assert.equal(a.id,'river:los-gatos');assert.equal(a.name,'Los Gatos Creek');assert.equal(a.state,'action');
 assert.equal(a.reason,'Forecast to pass its action stage Fri 1 AM');assert.equal(a.short,'Past action stage Fri');
 assert.equal(a.headline,'Forecast to pass its 5.0 ft action stage Fri 1 AM. Now 2.6 ft. Forecast high 8.3 ft, Fri 10 AM.');
 assert.deepEqual(a.who.bringIn.map(b=>b.short),['Coalinga','County','State DWR','Caltrans']);
 assert.deepEqual(a.who.cities.map(c=>c.id),['city:0614274','city:0636084']);assert.match(a.who.note,/no listed owner/);
});
test('midnight is said in words, so it is not read as the wrong day',()=>{
 const [a]=areas([gauge('LGCC1','los-gatos',display({crossings:[{level:'action',value:5,time:friday-10*HOUR}]}))]);
 assert.equal(a.reason,'Forecast to pass its action stage Fri, just after midnight');
});
test('a creek already there says so, and the higher stage is the one named',()=>{
 const [a]=areas([gauge('LGCC1','los-gatos',display({value:5.4,forecast:null}))]);
 assert.equal(a.reason,'Above its action stage now');assert.equal(a.headline,'At 5.4 ft, above its 5.0 ft action stage.');
 const [b]=areas([gauge('LGCC1','los-gatos',display({value:5.4,thresholds:[{level:'action',value:5},{level:'minor',value:8}],crossings:[{level:'action',value:5,time:now},{level:'minor',value:8,time:friday-HOUR}]}))]);
 assert.equal(b.state,'flood');assert.match(b.reason,/^Forecast to pass its minor flood stage Fri 9 AM$/);
 assert.equal(areas([gauge('KREC1','kings-upper',display()),gauge('LGCC1','los-gatos',display({thresholds:[{level:'minor',value:5}]}))])[0].id,'river:los-gatos','flood first');
});
test('a forecast that does not fit its own gauge never raises a river',()=>{
 assert.deepEqual(areas([gauge('JAMC1','james-bypass',display({forecastOffset:true}))]),[]);
});
test('a lake in its flood space is an area, and one below it is not',()=>{
 const time=now-HOUR,series=(value,units='AF')=>{const last={time,value};return {units,samples:[last],lastValid:last,latest:last};};
 const snap=above=>({stations:[{id:'PNF',metrics:{elevation:series(900,'FEET'),storage:series(700000),outflow:series(5000,'CFS'),floodSpace:series(above)}}]});
 const lakes=above=>areas([],{reservoirs:snap(above),settings});
 assert.deepEqual(lakes(-20000),[]);
 const [a]=lakes(20000);
 assert(a,'in flood space');assert.equal(a.id,'river:kings-lower');assert.equal(a.name,'Pine Flat Lake');assert.equal(a.headline,'In its flood space by 20,000 acre-ft, releasing 5,000 cfs.');
 assert.equal(a.who.bringIn[0].name,'Army Corps of Engineers');
});
test('areas still show when the contact list is missing, and an area nobody looked up says so',()=>{
 assert.deepEqual(areas([gauge('LGCC1','los-gatos',display())],{contacts:null})[0].who.bringIn,[]);
 const who=whoToCall(contacts,'river:kings-upper');
 assert.deepEqual(who.bringIn.map(b=>b.name),['Fresno County OES']);assert.match(who.note,/not been looked up/);
 assert.equal(whoToCall(contacts,'nws:1'),null);assert.equal(whoToCall(null,'river:los-gatos'),null);
});
test('the map gets one card per area and the outline of its own watershed',()=>{
 const list=areas([gauge('LGCC1','los-gatos',display())]),layer=areaLayer(list,shapes);
 assert.equal(layer.cards.length,1);assert.equal(layer.cards[0].properties.id,'river:los-gatos');assert.equal(layer.cards[0].properties.key,'LGCC1');
 assert.equal(layer.outlines[0].geometry,shapes.features.find(f=>f.properties.kind==='area').geometry,'one edge around the creeks that share the record');
 assert.equal(areaLayer(areas([gauge('PNEC1','panoche',display())]),shapes).outlines[0].geometry,shapes.features.find(f=>f.properties.creek==='PNEC1'&&f.properties.kind==='watershed').geometry);
 assert.deepEqual(areaLayer(list,shapes,'river:los-gatos').cards,[],'the open area is in the panel instead');assert.equal(areaLayer(list,shapes,'river:los-gatos').outlines.length,1);
 assert.deepEqual(areaLayer(list).outlines,[],'the card does not wait for the outline');
});
test('the hand-kept list is complete, names real places, and a slip in it is refused',async()=>{
 validateWaterContacts(contacts);
 const known=(await read('river-areas.json')).areas.map(a=>a.id);for(const id of Object.keys(contacts.areas))assert(known.includes(id),id);
 const {cities}=await read('command-context.json'),names=new Map((cities.features??cities).map(f=>[f.properties.geoid,f.properties.name]));
 for(const area of Object.values(contacts.areas))for(const c of area.cities)assert.equal(names.get(c.geoid),c.name);
 const broken=change=>{const d=structuredClone(contacts);change(d);assert.throws(()=>validateWaterContacts(d),/invalid/);};
 broken(d=>{d.areas['los-gatos'].bringIn[0].agency='nobody';});broken(d=>{d.agencies.county.phone='call us';});broken(d=>{d.areas.panoche.sources=[];});
 await assert.rejects(loadWaterContacts(undefined,async()=>({ok:false})),/unavailable/);
});
test('the gauge display carries when each stage is first reached, in the units on show',()=>{
 const series=points=>({name:'Stage',units:'ft',points});
 const g={categories:{},stageUnits:'ft',observed:series([{time:now,value:2}]),forecast:{...series([{time:friday,value:8}]),issued:now}};
 const a={observed:{time:now,value:2},current:true,forecastUsable:true,future:g.forecast.points,crossings:[{level:'action',value:5,units:'ft',time:friday},{level:'action',value:500,units:'cfs',time:friday}],gaps:[]};
 assert.deepEqual(gaugeDisplay(g,a,{id:'X',name:'X'},now).crossings,[{level:'action',value:5,time:friday}]);
});
const box=([x,y],d=.01)=>({type:'Polygon',coordinates:[[[x-d,y-d],[x+d,y-d],[x+d,y+d],[x-d,y+d],[x-d,y-d]]]});
const warn=(geometry,over={})=>({id:'nws:1',kind:'alert',name:'Flash Flood Warning',alertTiming:{start:null,end:now+HOUR},features:geometry?[{geometry}]:[],...over});
/** The corner of a shape farthest from a point, so a small box there crosses its edge and misses the point. */
const farCorner=(g,[x,y])=>(g.type==='Polygon'?[g.coordinates]:g.coordinates).flatMap(p=>p[0]).reduce((a,b)=>Math.hypot(b[0]-x,b[1]-y)>Math.hypot(a[0]-x,a[1]-y)?b:a);
const ids=rows=>rows.map(r=>[r.id,r.reaches]);
test('a warning that crosses the edge of an area but misses its point still counts',()=>{
 const [area]=areas([gauge('LGCC1','los-gatos',display())]),shape=areaShape(area,shapes),edge=warn(box(farCorner(shape,area.point))),place=[{name:'Los Gatos Creek',at:area.point,shape}];
 assert.equal(advisoryMatches(edge,{geometry:{type:'Point',coordinates:area.point}}),false,'the point alone misses it');
 const [found]=alertsFor([edge],place,now);assert.deepEqual(found.reaches,['Los Gatos Creek']);assert.equal(found.note,'Its mapped area reaches Los Gatos Creek.');
 assert.equal(alertsFor([warn(box([-120.625,36.27],.001))],place,now)[0].reaches.length,1,'wholly inside, touching no edge');
 const away=warn(box([-118.8,37.1])),over=warn(box(area.point),{alertTiming:{end:now}}),wind=warn(box(area.point),{name:'Wind Advisory'});
 assert.deepEqual(alertsFor([away,over,wind],place,now),[]);
 assert.equal(alertsFor([warn(box(area.point),{name:'Debris Flow Warning'})],place,now).length,1);
 const watch=over=>alertsFor([warn(box(area.point),{alertZones:['CAZ304'],...over})],place,now)[0].note;
 assert.equal(watch({ownOutline:false}),'Approximate, by forecast zone.');assert.match(watch({ownOutline:true}),/^Its mapped area/);
});
test('an alert or a place without a usable shape is named, not dropped',()=>{
 const [area]=areas([gauge('LGCC1','los-gatos',display())]),shape=areaShape(area,shapes),place={name:'Los Gatos Creek',at:area.point,shape};
 const bare=warn(null),broken=warn({type:'Polygon',coordinates:[[[0,0]]]},{id:'nws:2'}),away=warn(box([-118.8,37.1])),here=warn(box(area.point));
 const rows=alertsFor([bare,broken],[place],now);assert.deepEqual(ids(rows),[['nws:1',[]],['nws:2',[]]]);assert.match(rows[0].note,/could not tell if it covers Los Gatos Creek/);
 assert.equal(areaShape(area,null),null);assert.equal(areaShape({outline:null},shapes),null);
 assert.deepEqual(ids(alertsFor([away],[place,{name:'Huron',shape:null}],now)),[['nws:1',[]]]);
 assert.deepEqual(alertsFor([away],[place,{name:'I-5',at:[-120.2,36.2]}],now),[],'a crossing is a point and misses nothing');
 assert.deepEqual(ids(alertsFor([here],[{...place,shape:null}],now)),[['nws:1',['Los Gatos Creek']]],'the point alone can still say yes');
});
test('a report to a city counts an alert over any part of the city',async()=>{
 const {cities}=await read('command-context.json'),at=[-120.3602,36.1397],shape=cities.features.find(f=>f.properties.id==='city:0614274').geometry,edge=warn(box(farCorner(shape,at),.0005));
 assert.equal(advisoryMatches(edge,{geometry:{type:'Point',coordinates:at}}),false);
 assert.deepEqual(alertsFor([edge],[{name:'Creek',at:[-120.47,36.21]},{name:'Coalinga',at},{name:'Coalinga',shape}],now)[0].reaches,['Coalinga']);
});
