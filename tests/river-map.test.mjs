import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {lakeLevel,lakeText,loadRiverLines,poolTrend,riverAnswer,riverGlance,riverLayer,riverLevel,riverList,riverOffset,riverText} from '../site/lib/river-map.js';

const read=async path=>JSON.parse(await readFile(new URL('../site/data/'+path,import.meta.url)));
const lines=await read('river-lines.json'),settings=await read('reservoir-watchlist.json');
const H=3600000,now=Date.parse('2026-12-30T04:00:00Z'),daily=now-20*H;
const series=(units,...points)=>{const samples=points.map(([time,value])=>({time,value}));return {units,samples,lastValid:samples.at(-1),latest:samples.at(-1)};};
const snapshot=({pine={},millerton={}}={})=>({stations:[
 {id:'PNF',metrics:{elevation:series('FEET',[now-25*H,770],[now-H,770.5]),storage:series('AF',[daily,240000],[now-H,241500]),
  outflow:series('CFS',[now-7*H,158],[now-H,160]),floodSpace:series('AF',[daily,-422000]),...pine}},
 {id:'MIL',metrics:{elevation:series('FEET',[daily-24*H,500],[daily,500.02]),storage:series('AF',[daily,265500]),floodSpace:series('AF',[daily,-169300]),
  release:series('CFS'),outflow:series('CFS',[daily,900]),...millerton}}]});
const display=(over={})=>({units:'ft',current:true,value:6.9,forecast:null,thresholds:[],trend:{direction:'little change'},...over});
const gauge=(id,d=display(),concern='river:san-joaquin-lower')=>({type:'Feature',geometry:{type:'Point',coordinates:[-120,36.8]},properties:{id:concern,gaugeId:id,gaugeDisplay:d}});
const sources=(over={})=>({reservoirs:snapshot(),settings,gauges:[gauge('SJXC1')],...over});

test('each river is drawn without gaps through its gauges',()=>{
 const near=(name,[x,y])=>Math.min(...lines.features.find(f=>f.properties.name===name).geometry.coordinates.flatMap(l=>l.slice(1).map((b,i)=>{
  const a=l[i],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)));return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);})));
 for(const [name,at] of [['San Joaquin River',[-119.79333,36.8761]],['San Joaquin River',[-120.378,36.8105]],['James Bypass',[-120.180278,36.6525]],['Kings River',[-119.1408,36.8747]]])assert(near(name,at)<.003,name);
 const ends=l=>[l[0],l.at(-1)];
 for(const name of ['San Joaquin River','Kings River']){const own=lines.features.find(f=>f.properties.name===name).geometry.coordinates;
  // Pieces may only end where the river leaves the box, at its source, or on another piece.
  for(const line of own)assert(own.length===1||ends(line).some(p=>own.some(o=>o!==line&&o.some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<.02)))||ends(line).some(([x,y])=>x<-120.8||y<36.3||y>37.4),name);}
});
test('a lake: share full, flood limit from the same report, a day of change, and the release',()=>{
 const pine=lakeLevel('PNF',snapshot(),settings,now);
 assert.equal(pine.full,.2415);assert.equal(pine.limit,662000);assert.equal(pine.state,'quiet');
 assert.equal(poolTrend(pine.poolChange),'up 0.5 ft in a day');assert.equal(pine.release,160);assert.equal(pine.releaseTrend,'steady');
 assert.equal(lakeText(pine),'Pine Flat Lake\n24% full, up 0.5 ft in a day\nFlood space starts at 66%\nReleasing 160 cfs, steady');
 const over=lakeLevel('PNF',snapshot({pine:{storage:series('AF',[daily,700000],[now-H,710000]),floodSpace:series('AF',[daily,30000])}}),settings,now);
 assert.equal(over.limit,670000);assert.equal(over.state,'action');
});
test('Millerton: its total outflow, which includes canals, never stands in for the river release',()=>{
 const lake=lakeLevel('MIL',snapshot(),settings,now);
 assert.equal(lake.release,null);assert.match(lakeText(lake),/steady\n.*\nRelease not reported$/);
});
test('old or missing lake readings leave their numbers out',()=>{
 const old=lakeLevel('PNF',snapshot({pine:{storage:series('AF',[now-9*H,241500]),outflow:series('CFS',[now-9*H,160])}}),settings,now);
 assert.equal(old.full,null);assert.equal(old.release,null);assert.equal(old.limit,null,'no storage from the same report');
 assert.match(lakeText(old),/No current storage reading/);
 const stale=now-8*24*H,late=lakeLevel('PNF',snapshot({pine:{storage:series('AF',[stale,240000],[now-H,241500]),floodSpace:series('AF',[stale,-422000])}}),settings,now);
 assert.equal(late.limit,null,'a limit more than a week old is not drawn');assert.equal(late.full,.2415);
 assert.equal(lakeLevel('PNF',null,settings,now),null);
});
test('a river: the trend in words, and a forecast that starts off the gauge is never a rise',()=>{
 assert.equal(riverLevel(display(),now).trend,'steady');
 assert.equal(riverLevel(display({value:5.8,forecast:{value:7.6}}),now).rise,true);
 const placeholder=riverLevel(display({value:5.8,forecast:{value:7.6},forecastOffset:true}),now);
 assert.equal(placeholder.rise,false);assert.equal(placeholder.forecast,null);
 assert.equal(riverLevel(display({current:false}),now).trend,'');
 assert.match(riverText({name:'James Bypass',place:'Kings flood channel',level:placeholder}),/^James Bypass Kings flood channel\n5\.8 ft now, steady\nNo published action stage\nLevel on the gauge's own scale, not water depth$/);
});
test('the layer: lakes keep their cards first, a river past its stage joins them, and a tap opens the river record',()=>{
 const high=display({value:9,thresholds:[{level:'action',value:8}]}),layer=riverLayer(lines,sources({gauges:[gauge('SJXC1',high),gauge('KREC1'),gauge('ELSE')]}),now);
 assert.deepEqual(layer.cards.map(c=>[c.properties.key,c.properties.rank]),[['MIL',0],['PNF',0],['SJXC1',0],['KREC1',2]]);
 assert.equal(layer.cards[1].properties.id,'river:kings-lower');assert.equal(layer.cards[2].properties.gauge,'SJXC1');assert.equal(layer.cards[0].properties.gauge,undefined);assert.deepEqual(layer.cards.map(c=>!!c.properties.lake),[true,true,false,false]);
 assert.equal(layer.lines.length,4);
 assert.deepEqual(riverLayer(lines,{reservoirs:null,settings:null},now).cards,[]);
 assert.equal(riverOffset(layer.cards[0].properties.card)[0],0);assert(riverOffset(layer.cards[0].properties.card,true)[0]<0);
});
test('the button answers with a high river, then a lake in its flood space, then how full the lakes are',()=>{
 const say=over=>riverAnswer(riverList(sources(over),now));
 assert.deepEqual(say(),{state:'none',headline:'Millerton 51% full, Pine Flat 24% full',detail:'Below flood space',at:null});
 assert.equal(say({gauges:[gauge('SJXC1',display({value:9,thresholds:[{level:'action',value:8}]}))]}).headline,'San Joaquin River is high');
 const over={reservoirs:snapshot({pine:{floodSpace:series('AF',[daily,5000])}})};assert.equal(say(over).headline,'Pine Flat Lake in flood space');
 assert.equal(say({reservoirs:snapshot({pine:{floodSpace:series('AF')}})}).detail,'Flood space limit not fully reported');
 assert.equal(say({reservoirs:null,gauges:[]}).state,'gap');
});
test('Details opens with the few numbers that matter, only on rivers this layer draws',()=>{
 const pine=riverGlance('river:kings-lower',sources(),{rain:4,below:{value:1.43}},now);
 assert.equal(pine.title,'Pine Flat Lake');assert.equal(pine.headline,'Rising, below its flood space.');
 assert.deepEqual(pine.rows.map(r=>[r.label,r.value]),[['Water stored','24% full'],['Room below flood space','420,500 acre-ft'],['Release to the river','160 cfs'],['River below the dam','1.43 ft'],['Rain, next 3 days','4 in']]);
 const san=riverGlance('river:san-joaquin-lower',sources(),{},now);
 assert.equal(san.title,null,'a record that also covers river gauges keeps its own name');assert.equal(san.headline,'Millerton Lake is steady, below its flood space.');
 assert.deepEqual(san.rows.slice(2).map(r=>[r.label,r.value]),[['Release to the river','Not reported'],['San Joaquin River at Highway 41','6.9 ft']]);
 assert.equal(riverGlance('river:mill-creek',sources(),{rain:4},now),null);
 assert.equal(riverGlance('river:kings-lower',sources(),{below:{value:null}},now).rows.at(-1).value,'Not reported');
});
test('lines that fail to load or are not lines are refused',async()=>{
 await assert.rejects(loadRiverLines(undefined,async()=>({ok:false})),/unavailable/);
 await assert.rejects(loadRiverLines(undefined,async()=>({ok:true,json:async()=>({type:'FeatureCollection',features:[]})})),/invalid/);
});
