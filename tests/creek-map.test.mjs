import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CREEK_COLORS,CREEK_RAIN,CREEK_VIEW_PHONE,areaRoom,hangsBelow,creekAnswer,creekLayer,creekLevel,creekList,levelText,loadCreekShapes,placeCards,placeLabel,rainColor} from '../site/lib/creek-map.js';
import {RANGE_CREEKS} from '../site/lib/creek-range-model.js';

const now=Date.parse('2026-12-30T02:00:00Z'),shapes=JSON.parse(await readFile(new URL('../site/data/creek-watersheds.json',import.meta.url)));
const display=(over={})=>({units:'ft',current:true,value:2.6,forecast:{value:8.3},thresholds:[{level:'action',value:5}],range:{cycle:now-6*3600000,stage:{tenth:11.3}},...over});
const gauge=(id,d)=>({type:'Feature',geometry:{type:'Point',coordinates:[-120,36]},properties:{id:'river:'+id,gaugeId:id,gaugeDisplay:d}});
const basin=(id,inches,over={})=>({id,total:`${inches.toFixed(1)} in`,inches,snowLine:null,snowText:'Rain is expected all the way to the top of the basin.',...over});

test('every CNRFC creek has a watershed that holds its own name, and a creek line that ends at the gauge',()=>{
 const inside=([x,y],ring)=>ring.reduce((c,a,i)=>{const b=ring[(i+1)%ring.length];return (a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]?!c:c;},false);
 for(const {id} of RANGE_CREEKS){
  const own=shapes.features.filter(f=>f.properties.creek===id),land=own.find(f=>f.properties.kind==='watershed');
  assert(land.geometry.coordinates.some(p=>inside(land.properties.label,p[0])),id);
  assert.equal(own.filter(f=>f.properties.kind==='creek').length,1);
 }
 // The lower watershed is drawn without the two above it, so no land is coloured twice.
 const lower=shapes.features.find(f=>f.properties.creek==='LGAC1'&&f.properties.kind==='watershed');
 for(const id of ['LGCC1','WARC1']){const {label}=shapes.features.find(f=>f.properties.creek===id&&f.properties.kind==='watershed').properties;
  assert(!lower.geometry.coordinates.some(p=>inside(label,p[0])),id);}
});
test('a level is marked when the forecast or the reading passes a published stage, and stays quiet without one',()=>{
 assert.deepEqual(creekLevel(display(),now),{current:2.6,forecast:8.3,reach:11.3,stage:5,passed:'action',chance:null,state:'action'});
 assert.equal(creekLevel(display({forecast:{value:4}}),now).state,'quiet');
 assert.equal(creekLevel(display({forecast:null,value:5}),now).state,'action','a creek already there');
 assert.equal(creekLevel(display({thresholds:[]}),now).state,'quiet');assert.match(levelText('Mill Creek',creekLevel(display({thresholds:[]}),now)),/No published action stage/);
 assert.equal(creekLevel(display({thresholds:[{level:'action',value:5},{level:'minor',value:8}]}),now).state,'flood');
});
test('an old reading, an old model run or a flow in cfs never becomes a level',()=>{
 assert.equal(creekLevel(display({current:false}),now).current,null);
 assert.equal(creekLevel(display({range:{cycle:now-40*3600000,stage:{tenth:11.3}}}),now).reach,null);
 assert.deepEqual(creekLevel(display({units:'cfs'}),now),{current:null,forecast:null,reach:null,stage:null,passed:null,chance:null,state:'quiet'});
 assert.equal(creekLevel(display({forecast:{value:11.3}}),now).reach,null,'the forecast already covers it');
 assert.equal(creekLevel(undefined,now).current,null);
});
test('a card gives the count of model runs that reach the stage from 1 in 10 up, and keeps its colour',()=>{
 const range=(action,over={})=>({cycle:now-6*3600000,runs:44,stage:{tenth:7.9},action,peak:{from:now,to:now+80*3600000},...over});
 const level=(r,over={})=>creekLevel(display({value:4.3,forecast:{value:4.2},range:r,...over}),now),some=level(range({stage:5,runs:31}));
 assert.deepEqual(some.chance,{runs:31,of:44});assert.equal(some.state,'quiet');assert.match(levelText('Los Gatos Creek',some),/31 of 44 CNRFC model runs reach that stage/);
 assert.equal(level(range({stage:5,runs:4})).chance,null,'fewer than 1 in 10');
 assert.equal(level(range({stage:5,runs:31}),{value:5.1}).chance,null,'already there');
 assert.equal(level(range({stage:6,runs:31})).chance,null,'counted against another stage');
 assert.equal(level(range(null)).chance,null);
 assert.equal(level(range({stage:5,runs:31},{peak:{from:now-9,to:now-1}})).chance,null,'the high runs are over');
 assert.equal(level(range({stage:5,runs:31},{cycle:now-40*3600000})).chance,null,'an old run');
 const cards=creekLayer(shapes,[],[gauge('MLPC1',display({thresholds:[]})),gauge('LGCC1',display({value:4.3,forecast:{value:4.2},range:range({stage:5,runs:31})}))],now).cards;
 assert.deepEqual(cards.map(c=>c.properties.rank),[2,1],'it chooses its place before a creek with no news');
});
test('creek cards step aside for area labels and for each other, and one with no room is left a dot',()=>{
 const level={chance:null},card=(creek,x,y,rank=2,pointer=.12)=>({creek,x,y,rank,card:{level,pointer}}),view={width:800,height:600,small:false};
 assert.deepEqual(placeCards([card('A',400,300)],[],view).get('A'),{pointer:.12,below:false},'its usual side when nothing is there');
 // A label where the card would go to the right: the card takes the left.
 const label=areaRoom(470,290,{width:120,height:84},{pointer:.5,below:false});
 const moved=placeCards([card('A',400,300)],label,view).get('A');assert.equal(moved.below,false);assert(moved.pointer>.8);
 const wall=[{left:0,right:800,top:0,bottom:296}];
 assert.equal(placeCards([card('A',400,300)],wall,view).get('A').below,true,'below its gauge when a label fills the space above');
 assert.equal(placeCards([card('A',400,300)],[...wall,{left:0,right:800,top:310,bottom:600}],view).size,0,'its pointer cannot cross a label');
 assert.equal(placeCards([card('A',400,20)],[],view).get('A').below,true,'no room above at the top of the map');
 const two=placeCards([card('A',400,300),card('B',430,300,0)],[],view);assert.equal(two.size,2);assert.equal(two.get('B').pointer,.12,'the creek with news chooses first');
 assert.equal(placeCards([],[],view).size,0);
});
test('on a phone Mill Creek keeps its card when a banner leaves a short map, clear of the map tools',()=>{
 const north=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))*180/Math.PI,[W,S,E,N]=CREEK_VIEW_PHONE;
 // Garnet, Basin and Salt burn scar labels, as Command hangs them, and the gauges beside them.
 const scars=[[-119.077,36.951,130,false,.93],[-119.131,36.876,112,true,.15],[-120.336,35.998,126,false,.5]];
 const gauges={MLPC1:[-119.3413,36.8184],LTDC1:[-119.7296,36.9345],LGCC1:[-120.4709,36.2145],WARC1:[-120.4435,36.0983],LGAC1:[-120.209,36.1663],PNEC1:[-120.632,36.6524]};
 const cards=creekLayer(shapes,[],Object.keys(gauges).map(id=>gauge(id,display({thresholds:[],range:null}))),now).cards;
 for(const [width,height] of [[375,290],[390,316],[390,370],[430,420]]){
  const k=Math.min((width-64)/(E-W),(height-64)/(north(N)-north(S))),at=([x,y])=>({x:width/2+(x-(W+E)/2)*k,y:height/2-(north(y)-(north(N)+north(S))/2)*k});
  const on=cards.map(({properties:{creek,card}})=>({...at(gauges[creek]),creek,rank:creek==='LGCC1'?1:2,card:{...card,level:{chance:creek==='LGCC1'?{runs:31,of:44}:null}}})),taken=[];
  for(const [x,y,w,below,usual] of scars){const p=at([x,y]),size={width:w,height:84};taken.push(...areaRoom(p.x,p.y,size,{pointer:placeLabel(p.x,p.y,size,below,usual,on,taken,width),below}));}
  const places=placeCards(on,taken,{width,height,small:true});
  for(const id of ['MLPC1','LTDC1','LGCC1','PNEC1'])assert(places.has(id),`${id} at ${width}x${height}`);
  const {x,y}=at(gauges.MLPC1),mill=areaRoom(x,y,{width:212,height:114},places.get('MLPC1'));
  for(const r of [...mill,...taken])assert(r.right<width-62||r.top>130,`Mill Creek and the scar labels clear of the map tools at ${width}x${height}`);
 }
});
test('an area label leaves its usual side only to uncover a creek gauge',()=>{
 const size={width:120,height:84},on={x:380,y:270,rank:1};
 assert.equal(placeLabel(400,300,size,false,.5,[],[]),.5);
 assert.equal(placeLabel(400,300,size,false,.5,[{x:100,y:100,rank:0}],[]),.5);
 assert.equal(placeLabel(400,300,size,false,.5,[on],[],800),.07);
 assert.equal(placeLabel(400,300,size,false,.5,[on,{x:440,y:270,rank:2}],[],800),.07,'the creek with news is the one uncovered');
 assert.equal(placeLabel(400,300,size,false,.5,[on],[{left:430,right:500,top:250,bottom:290}],800),.5,'never over another label');
});
test('an area label the bottom of the map would cut off goes above its place, unless another label is there',()=>{
 const size={width:126,height:84};
 assert.equal(hangsBelow(140,200,size,true,[],316),true,'room below: it stays there');
 assert.equal(hangsBelow(140,290,size,true,[],316),false);
 assert.equal(hangsBelow(140,290,size,true,[{left:100,right:180,top:230,bottom:270}],316),true,'never over another label');
 assert.equal(hangsBelow(140,290,size,false,[],316),false);
});
test('rain colours climb with the amount; no forecast has a colour of its own',()=>{
 assert.equal(rainColor(0),CREEK_RAIN[0].color);assert.equal(rainColor(3.99),CREEK_RAIN[3].color);assert.equal(rainColor(4),CREEK_RAIN[4].color);assert.equal(rainColor(9),CREEK_RAIN[5].color);
 assert.equal(rainColor(undefined),CREEK_COLORS.unknown);assert(!CREEK_RAIN.some(b=>b.color===CREEK_COLORS.unknown));
});
test('the layer draws each creek on hand, white where snow is possible, and says when rain is missing',()=>{
 const concerns=[{basins:[basin('MLPC1',6.5,{snowLine:5400}),basin('LGCC1',4.9)]}],gauges=[gauge('MLPC1',display({thresholds:[]})),gauge('LGCC1',display()),gauge('PNEC1',display({thresholds:[]})),gauge('ELSE',display())];
 const layer=creekLayer(shapes,concerns,gauges,now);
 assert.deepEqual(layer.creeks.map(c=>c.id),['MLPC1','LGCC1','PNEC1']);
 for(const kind of ['areas','lines','labels','cards'])assert.equal(layer[kind].length,3,kind);
 assert.deepEqual(layer.snow.map(f=>f.properties.creek),['MLPC1']);
 assert.equal(layer.snow[0].geometry,shapes.features.find(f=>f.properties.creek==='MLPC1'&&f.properties.feet===5500).geometry);
 assert.equal(layer.labels[0].properties.title,'Mill Creek\nwatershed');assert.equal(layer.labels[0].properties.amount,'6.5 in rain');
 assert.equal(layer.labels[2].properties.amount,'No rain forecast');assert.equal(layer.areas[2].properties.color,CREEK_COLORS.unknown);
 assert.equal(layer.areas[1].properties.id,'river:LGCC1','a tap opens the creek in Details');
 assert.equal(layer.cards[1].properties.rank,0,'the creek with news keeps its card');
 assert.deepEqual(creekLayer(shapes,[],[],now).cards,[]);
 const low=creekLayer(shapes,[{basins:[basin('MLPC1',3,{snowLine:1200})]}],gauges,now);
 assert.equal(low.snow[0].geometry,low.areas[0].geometry,'snow to the bottom covers the whole watershed');
});
test('the button answers with the creek past its stage, then the most rain, then that it could not check',()=>{
 const list=(concerns,gauges)=>creekAnswer(creekList(concerns,gauges,now)),rain=[{basins:[basin('MLPC1',6.5),basin('LGCC1',4.9)]}];
 const quiet=gauge('MLPC1',display({thresholds:[]}));
 assert.deepEqual(list(rain,[quiet,gauge('LGCC1',display())]),{state:'expected',headline:'Los Gatos Creek to 8.3 ft',detail:'Forecast past its 5.0 ft action stage',at:null});
 assert.equal(list(rain,[gauge('LGCC1',display({value:6}))]).headline,'Los Gatos Creek is high');
 assert.equal(list(rain,[quiet]).headline,'Up to 6.5 in of rain');
 assert.equal(list([{basins:[basin('MLPC1',0)]}],[quiet]).state,'none');assert.equal(list([],[quiet]).state,'gap');
});
test('outlines that fail to load or are not outlines are refused',async()=>{
 await assert.rejects(loadCreekShapes(undefined,async()=>({ok:false})),/unavailable/);
 await assert.rejects(loadCreekShapes(undefined,async()=>({ok:true,json:async()=>({type:'FeatureCollection',features:[]})})),/invalid/);
});
