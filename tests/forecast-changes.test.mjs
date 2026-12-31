import test from 'node:test';
import assert from 'node:assert/strict';
import {alertEvents,changesSince,forecastChanges,heldCreeks,remember,seenNow,SEEN_MAX} from '../site/lib/forecast-changes.js';
import {alertConcerns} from '../site/lib/command-data.js';
import {areaLayer,watchAreas} from '../site/lib/watch-areas.js';
import {forecastHistory,keepAlerts,withoutFlats} from '../scripts/build-forecast-history.mjs';

const HOUR=3600000,DAY=24*HOUR,now=Date.parse('2026-12-30T20:10:00Z'); // Wed 12:10 PM Pacific
const hours=(start,values)=>values.map((value,i)=>({time:start+i*HOUR,value}));
/** A forecast from now that sits at `base` and rises to `high` at hour `peak`. */
const curve=(base,high,peak,length=100)=>Array.from({length},(_,i)=>i<peak-3||i>peak+3?base:high-Math.abs(i-peak)*.1);
const t0=now-DAY-2*HOUR;
/** An archived line whose crest is `peak` hours from now. */
const line=(issued,base,high,peak)=>({issued,t0,stage:curve(base,high,peak+26,130).map((v,i)=>[i*60,v])});
const ACTION=[{level:'action',value:5,units:'ft'}];
function creek({base=3,high,peak,issued=now-3*HOUR,key='LGCC1',id='river:los-gatos',thresholds=ACTION,value=3}){
 const points=hours(now-HOUR,curve(base,high,peak+1)),top=points.reduce((a,b)=>b.value>a.value?b:a),cross=points.find(p=>p.value>=5);
 return {gauge:{geometry:{coordinates:[-120.4,36.2]},properties:{id,gaugeId:key,gaugeDisplay:{units:'ft',value,current:true,name:key,forecast:top,thresholds,crossings:cross&&thresholds.length?[{level:'action',value:5,time:cross.time}]:[]}}},
  entry:{id:key,gauge:{forecast:{name:'Stage',units:'ft',issued,points}}}};
}
const inputs=({creeks=[],lines={},alerts=[],kept=[],rain={},areas=[],burnRain=null,scars={},seen={}}={})=>({gauges:creeks.map(c=>c.gauge),entries:creeks.map(c=>c.entry),alerts,areas,burnRain,seen,
 history:{generatedAt:new Date(now).toISOString(),creeks:lines,rain,scars,alerts:kept}});

test('a creek three hours sooner or a foot higher is a change, with the old and new numbers',()=>{
 const [change,...rest]=forecastChanges(inputs({creeks:[creek({high:9,peak:28})],lines:{LGCC1:[line(now-25*HOUR,3,7.4,39)]}}),now);
 assert.equal(rest.length,0);
 assert.equal(change.id,'river:los-gatos');
 assert.equal(change.line,'Los Gatos Creek: 11 hours sooner, 1.6 ft higher');
 assert.equal(change.tag,'▲ 11 hours sooner, 1.6 ft higher');
 assert.deepEqual(change.table.rows.map(r=>r[0]),['Passes action stage','Highest']);
 assert.deepEqual(change.table.rows[1],['Highest','7.4 ft','9.0 ft']);
 assert.deepEqual(change.table.columns,['Tue 11 AM forecast','9 AM forecast']);
});
test('small moves, lower forecasts and a missing history say nothing',()=>{
 const old=high=>({LGCC1:[line(now-25*HOUR,3,high,30)]});
 assert.deepEqual(forecastChanges(inputs({creeks:[creek({high:7.9,peak:28})],lines:old(7.4)}),now),[]);
 assert.deepEqual(forecastChanges(inputs({creeks:[creek({high:4.1,peak:40})],lines:old(8)}),now),[]);
 assert.deepEqual(forecastChanges({...inputs({creeks:[creek({high:9,peak:28})]}),history:null},now),[]);
});
test('a creek that newly passes its stage says so, and one without a published stage needs two feet',()=>{
 const [fresh]=forecastChanges(inputs({creeks:[creek({high:5.2,peak:28})],lines:{LGCC1:[line(now-25*HOUR,3,4.8,28)]}}),now);
 assert.equal(fresh.tag,'▲ Now expected to pass its action stage');
 assert.equal(fresh.table.rows[0][1],'Not expected');
 const mill=high=>forecastChanges(inputs({creeks:[creek({high,peak:28,key:'MLPC1',id:'river:mill',thresholds:[]})],lines:{MLPC1:[line(now-25*HOUR,3,4,28)]}}),now);
 assert.deepEqual(mill(5.9),[]);
 assert.equal(mill(6.1)[0].line,'Mill Creek: 2.1 ft higher');
});
test('opening a place settles it, and small rises after that add up',()=>{
 const at=(high,issued,lines,seen)=>inputs({creeks:[creek({high,peak:28,issued})],lines:{LGCC1:lines},seen});
 const first=line(now-25*HOUR,3,7,28),second=line(now-9*HOUR,3,7.6,28),third=line(now-3*HOUR,3,8.2,28);
 const seen=remember({},seenNow('river:los-gatos',at(7,first.issued,[first],{}),now-DAY),now);
 assert.deepEqual(forecastChanges(at(7.6,second.issued,[first,second],seen),now),[]);
 const [sum]=forecastChanges(at(8.2,third.issued,[first,second,third],seen),now);
 assert.equal(sum.tag,'▲ 1.2 ft higher');assert.equal(sum.from,now-DAY);
 const opened=remember(seen,seenNow('river:los-gatos',at(8.2,third.issued,[first,second,third],seen),now),now);
 assert.deepEqual(forecastChanges(at(8.2,third.issued,[first,second,third],opened),now+HOUR),[]);
 assert.deepEqual(remember(opened,{},now+SEEN_MAX+HOUR),{},'an old look is forgotten');
});
test('a creek already above its stage is news once, not again after it was opened',()=>{
 const above=seen=>inputs({creeks:[creek({base:4.5,high:4.9,peak:20,value:5.3})],lines:{LGCC1:[line(now-25*HOUR,3,4.6,20)]},seen});
 const [change]=forecastChanges(above({}),now);
 assert.equal(change.tag,'▲ Above its action stage now');assert.equal(change.table.rows[0][2],'Now');
 assert.deepEqual(forecastChanges(above(seenNow(change.id,above({}),now)),now),[]);
});
test('one lower forecast keeps a creek on the list, and a second one lets it go',()=>{
 const {gauge,entry}=creek({high:4.1,peak:40}),sources=lines=>({gauges:[gauge],entries:[entry],history:{creeks:{LGCC1:lines}}});
 const high=line(now-9*HOUR,3,7.8,40),low=line(now-9*HOUR,3,4.2,40);
 const list=lines=>watchAreas({gauges:[gauge],reservoirs:null,settings:null,contacts:null,held:heldCreeks(sources(lines),now)},now);
 const [area]=list([high]);
 assert.equal(area.card.headline,'Forecast lower. Still watching');assert.equal(area.change.lower,true);
 assert.deepEqual(area.change.table.rows[1],['Highest','7.8 ft','4.1 ft']);
 assert.deepEqual(list([high,{...low,issued:now-6*HOUR}]),[]);
 assert.deepEqual(list([]),[]);
});

const vtec=(action,event)=>[`/O.${action}.KHNX.${event}.261230T2003Z-261230T2300Z/`];
const alert=(name,{action='NEW',event='FA.Y.0044',issued=now-7*60000,start=issued,end=now+3*HOUR,zones=['CAZ307'],id=name}={})=>
 ({id:'nws:'+id,kind:'alert',name,alertTiming:{start,end},alertZones:zones,alertEvent:{vtec:vtec(action,event),issued,update:action!=='NEW'}});
const kept=(e,at,over={})=>({key:`KHNX.${e}`,start:now-30*HOUR,end:now+3*HOUR,zones:['CAZ307'],at,...over});
test('a new alert is named with its end, and one sent again with the same facts is quiet',()=>{
 const [change]=forecastChanges(inputs({alerts:[alert('Flood Advisory')]}),now);
 assert.equal(change.line,'New Flood Advisory until 3:10 PM');assert.equal(change.tag,'New at 12:03 PM');
 const again=alert('Wind Advisory',{action:'CON',event:'WI.Y.0039'});
 assert.deepEqual(forecastChanges(inputs({alerts:[again],kept:[kept('WI.Y.0039',now-30*HOUR)]}),now),[]);
 assert.deepEqual(forecastChanges(inputs({alerts:[again],kept:[kept('WI.Y.0039',null)]}),now),[],'already in effect when the list began');
 assert.deepEqual(forecastChanges(inputs({alerts:[again]}),now),[],'no way to tell when it began');
 assert.equal(forecastChanges(inputs({alerts:[again],kept:[kept('WI.Y.0039',now-5*HOUR)]}),now)[0].tag,'New at 7:10 AM','sent again since, still new to this device');
});
test('an alert that lasts longer, starts sooner or covers more places says which',()=>{
 const base=kept('FA.A.0005',now-30*HOUR,{start:now+9*HOUR,end:now+20*HOUR}),watch=over=>forecastChanges(inputs({alerts:[alert('Flood Watch',{action:'EXT',event:'FA.A.0005',start:now+9*HOUR,end:now+20*HOUR,...over})],kept:[base]}),now)[0]?.tag;
 assert.equal(watch({}),undefined);
 assert.equal(watch({end:now+30*HOUR}),'▲ Now until Thu 6:10 PM, was Thu 8:10 AM');
 assert.equal(watch({start:now+4*HOUR}),'▲ Starts 5 hours sooner');
 assert.equal(watch({zones:['CAZ307','CAZ328']}),'▲ Now also Kings Canyon NP');
 assert.equal(watch({zones:['CAZ307','CAZ999']}),undefined,'a place outside the County is not a change here');
 assert.equal(watch({end:now+10*HOUR}),undefined,'shorter is not worse');
});
test('one event in two parts is one change, settled by opening either part',()=>{
 const parts=[alert('Flood Watch',{event:'FA.A.0005',id:'a'}),alert('Flood Watch',{event:'FA.A.0005',id:'b',zones:['CAZ328']})],changes=forecastChanges(inputs({alerts:parts}),now);
 assert.deepEqual(changes.map(c=>c.ids),[['nws:a','nws:b']]);
 assert.deepEqual(forecastChanges(inputs({alerts:parts,seen:seenNow('nws:b',inputs({alerts:parts}),now)}),now),[]);
});
test('a statement without an event number is the same one while its end is',()=>{
 const event=(issued,end)=>alertEvents([{name:'Special Weather Statement',issued,start:null,end,zones:[]}])[0].key;
 assert.equal(event(1,5),event(2,5));assert.notEqual(event(1,5),event(2,9));
});
test('the alert record carries what the comparison needs',()=>{
 const [c]=alertConcerns([{key:'k',type:'Flood Advisory',category:'Flood',counties:['Fresno'],issued:now,onset:now,ends:now+HOUR,geometries:[],parameters:{VTEC:vtec('NEW','FA.Y.0044')},update:false,sourceUrl:'https://x',office:'NWS',signature:'s'}]);
 assert.deepEqual(c.alertEvent,{vtec:vtec('NEW','FA.Y.0044'),issued:now,update:false});
});

const scarArea={id:'fire:garnet',key:'garnet',name:'Garnet burn scar',levels:{},time:now};
const drainages=Array.from({length:10},()=>({})),hourEnds=[new Date(now+HOUR).toISOString()];
const burnRain=reached=>({reference:{scars:[{id:'garnet',drainages}]},forecast:{schemaVersion:1,generatedAt:new Date(now).toISOString(),hourEnds,
 scars:[{id:'garnet',drainages:10,over:[reached],reached:[],wetGround:{issued:new Date(now-HOUR).toISOString(),days:[0,1,2,3].map(d=>({start:new Date(now+d*DAY).toISOString(),share:1}))}}]}});
const level=(at,ours)=>({at,date:'2026-12-30',ours});
test('a burn scar is news when a day goes up a level, never when more slopes reach the limit',()=>{
 const scar=(reached,lines,seen={})=>forecastChanges(inputs({areas:[scarArea],burnRain:burnRain(reached),scars:{garnet:lines},seen}),now);
 const [up]=scar(5,[level(now-26*HOUR,[1,1,1,0]),level(now-2*HOUR,[2,1,1,0])]);
 assert.equal(up.line,'Garnet burn scar up to High');assert.equal(up.tag,'▲ Up from Raised to High, 10:10 AM');
 assert.deepEqual(scar(9,[level(now-26*HOUR,[2,1,1,0])]),[]);
 assert.deepEqual(scar(0,[level(now-26*HOUR,[2,2,1,0])]),[],'down is not a change');
 assert.deepEqual(scar(5,[level(now-26*HOUR,[1,1,1,0])],seenNow('fire:garnet',inputs({areas:[scarArea],burnRain:burnRain(5)}),now)),[]);
});
test('rain needs half an inch and a quarter more over the next two days, and is settled by opening it',()=>{
 const rain=(issued,each)=>({issued,t0:now-30*HOUR,blocks:Array.from({length:20},(_,i)=>[i*360,360,each])}),lines=(a,b)=>({COALINGA:[rain(now-26*HOUR,a),rain(now-HOUR,b)]});
 const [up]=forecastChanges(inputs({rain:lines(.1,.2)}),now);
 assert.equal(up.id,null);assert.equal(up.line,'More rain near Coalinga: 1.6 in over two days, was 0.8 in');
 assert.deepEqual(forecastChanges(inputs({rain:lines(.1,.15)}),now),[]);
 assert.deepEqual(forecastChanges(inputs({rain:lines(.4,.47)}),now),[]);
 assert.deepEqual(forecastChanges(inputs({rain:lines(.1,.2),seen:seenNow('rain',inputs({rain:lines(.1,.2)}),now)}),now),[]);
});
test('a creek forecast made before the rain dropped says it may change again',()=>{
 const rain=(issued,each)=>({issued,t0:now-30*HOUR,blocks:Array.from({length:20},(_,i)=>[i*360,360,each])});
 const [change]=forecastChanges(inputs({creeks:[creek({high:9,peak:28})],lines:{LGCC1:[line(now-25*HOUR,3,7.4,39)]},rain:{COALINGA:[rain(now-4*HOUR,.2),rain(now-HOUR,.1)]}}),now);
 assert.match(change.note,/^NWS has since lowered its rain forecast near Coalinga/);
});
test('the soonest change leads, and the second line says how many and since when',()=>{
 const all=forecastChanges(inputs({alerts:[alert('Flood Advisory')],creeks:[creek({high:9,peak:28})],lines:{LGCC1:[line(now-25*HOUR,3,7.4,39)]}}),now);
 assert.deepEqual(all.map(c=>c.kind),['alert','creek']);
 assert.equal(changesSince(all,now),'and 1 more change since yesterday');
 assert.equal(changesSince([{...all[0],from:now-5*HOUR-10*60000}],now),'Changed since 7 AM');
});
test('the map marks only the places that changed',()=>{
 const place=id=>({id,key:id,name:id,state:'action',reason:'',point:[-120+id.length,36],outline:null});
 assert.deepEqual(areaLayer([place('a'),place('bb')],null,null,['bb',null]).cards.map(c=>c.properties.card.changed),[false,true]);
});

test('the published history keeps every bend, only real rain changes, and the level before its window',()=>{
 assert.deepEqual(withoutFlats([[0,1],[60,1],[120,1],[180,2],[240,2]]),[[0,1],[120,1],[180,2],[240,2]]);
 const iso=t=>new Date(t).toISOString(),rain=(issued,t0,blocks,source='nws')=>({point:'COALINGA',source,issued:iso(issued),t0:iso(t0),blocks});
 const doc=forecastHistory({rivers:[{gauge:'LGCC1',issued:iso(now-9*DAY),t0:iso(now),stageUnits:'ft',points:[[0,1,0]]},{gauge:'LGCC1',issued:iso(now-DAY),t0:iso(now),stageUnits:'ft',points:[[0,1,0],[60,2,0]]}],
  rain:[rain(now-3*HOUR,now,[[0,360,.3],[360,360,.2]]),rain(now-2*HOUR,now+HOUR,[[0,300,.2],[300,360,.2]]),rain(now-HOUR,now,[[0,360,.3],[360,360,.5]]),rain(now-HOUR,now,[[0,360,9]],'hrrr')],
  scars:[{scar:'garnet',date:'2026-12-20',ours:[0],at:iso(now-10*DAY)},{scar:'garnet',date:'2026-12-24',ours:[1],at:iso(now-6*DAY)},{scar:'garnet',date:'2026-12-30',ours:[2],at:iso(now-HOUR)}]},now);
 assert.equal(doc.creeks.LGCC1.length,1);
 assert.deepEqual(doc.rain.COALINGA.map(r=>r.issued),[now-3*HOUR,now-HOUR]);
 assert.deepEqual(doc.scars.garnet.map(l=>l.ours),[[1],[2]]);
});
test('the alert list adds a line only when the facts change, and never calls an old alert new',()=>{
 const event=over=>({key:'KHNX.WI.Y.0039',name:'Wind Advisory',issued:now,start:1,end:2,zones:['CAZ307'],first:false,...over});
 const first=keepAlerts([],[event()],now);assert.equal(first[0].at,null);
 assert.equal(keepAlerts([],[event({first:true})],now)[0].at,now);
 assert.equal(keepAlerts(first,[event({issued:now+HOUR})],now).length,1);
 assert.deepEqual(keepAlerts(first,[event({end:9,issued:now+HOUR})],now).map(e=>e.at),[null,now+HOUR]);
 assert.deepEqual(keepAlerts([{...first[0],at:now-5*DAY}],[],now),[]);
});
