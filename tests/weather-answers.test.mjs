import test from 'node:test';
import assert from 'node:assert/strict';
import {countyEcho,echoNote,radarAnswer,rainAnswer,gustAnswer,snowAnswer,shortTime,shortPlace,gustPlaces,rainPlaces,skyNote,skyAnswer,countyRainNote} from '../site/lib/weather-answers.js';
import {quietGauge} from '../site/lib/command-gauge.js';
import {RAIN_BANDS} from '../site/lib/rain-presentation.js';
import {createWeatherAnswers,openOptions,CARDS} from '../command/src/weather-answers.ts';
import {FakeElement,withGlobals} from './helpers/dom.mjs';

const H=3600000,now=Date.parse('2026-12-23T18:00:00Z'); // Wed 10 AM Pacific
const periods=(values,start=now,step=6)=>values.map((value,i)=>({start:start+i*step*H,end:start+(i+1)*step*H,value}));
const rain=(series,over={})=>({generatedAt:new Date(now-5*60000).toISOString(),points:series.map((rows,i)=>({point:{name:`Place ${i}`},rows:[{id:'nws',issued:now-H,rain:rows}]})),...over});
const dry=Array(12).fill(0);

test('rain: says when it starts and the most any place gets, in Pacific time',()=>{
 const later=[...dry];later[6]=.03;later[7]=.12;
 const more=[...dry];more[7]=.31;
 const a=rainAnswer(rain([periods(later),periods(more)]),now);
 assert.equal(a.headline,'Rain after Thu 10 PM');assert.equal(a.detail,'Up to 0.3 in by Sat 10 AM');
 assert.equal(a.at,now+36*H);assert.equal(a.place,'Place 1');
});
test('rain in the current period is "by" its end, never "now"',()=>{
 const a=rainAnswer(rain([periods([.2,...dry.slice(1)],now-2*H).concat({start:now+70*H,end:now+76*H,value:0})]),now);
 assert.equal(a.headline,'Rain by 2 PM');assert.equal(a.at,now);
});
test('missing rain is never read as dry',()=>{
 const hole=[...dry];hole[4]=null;
 assert.equal(rainAnswer(rain([periods(hole)]),now).state,'gap','null period');
 assert.equal(rainAnswer(rain([periods(dry).slice(0,6)]),now).state,'gap','series ends early');
 assert.equal(rainAnswer(rain([periods(dry).filter((_,i)=>i!==5)]),now).state,'gap','period absent');
 const one=rainAnswer(rain([periods(hole),periods(dry)]),now);
 assert.equal(one.headline,'No rain expected');assert.equal(one.detail,'Through Sat 10 AM');assert.equal(one.places,1);
});
test('old forecasts: a late check says so, an old issue or check gives no answer',()=>{
 assert.match(rainAnswer(rain([periods(dry)],{generatedAt:new Date(now-2*H).toISOString()}),now).detail,/checked 8 AM$/);
 assert.equal(rainAnswer(rain([periods(dry)],{generatedAt:new Date(now-7*H).toISOString()}),now).state,'gap');
 const old=rain([periods(dry)]);old.points[0].rows[0].issued=now-25*H;assert.equal(rainAnswer(old,now).state,'gap');
 assert.equal(rainAnswer(null,now).state,'gap');
});
test('wind: strongest gust in 48 hours, its place and time; failed sites are left out',()=>{
 const site=(name,values,over={})=>({name,forecast:{issued:now-H,series:{windGust:periods(values)}},...over});
 const a=gustAnswer({sites:[site('Friant / Millerton vicinity',[5,9,22.4,8,8,8,8,8,60]),site('Shaver',[90,90,90,90,90,90,90,90],{error:'x'})]},now);
 assert.equal(a.headline,'Gusts to 22 mph','after 48 h and failed checks do not count');assert.equal(a.detail,'Friant, 10 PM');assert.equal(a.at,now+12*H);
 assert.equal(gustAnswer({sites:[]},now).state,'gap');
});
test('snow: millimetres become inches at the two Sierra points',()=>{
 const wet=[...dry];wet[6]=50.8;wet[7]=50.8;
 const a=snowAnswer([{name:'Upper Kings',issued:now-H,snow:periods(wet)},{name:'Upper San Joaquin',issued:null,snow:[]}],now);
 assert.equal(a.headline,'Snow after Thu 10 PM');assert.equal(a.detail,'Up to 4 in by Sat 10 AM');
});
test('short names and times',()=>{
 assert.equal(shortTime(now+90*60000,now),'11:30 AM');assert.equal(shortPlace('Pine Flat Dam vicinity'),'Pine Flat Dam');
});

const places=[{id:'A',name:'A',longitude:-119.5,latitude:36.5},{id:'B',name:'B',longitude:-100,latitude:36.5}];
test('map numbers come from the painted grid; places without a value get none',()=>{
 const g=gustPlaces(places,lon=>lon===-119.5?{gust:17.6}:null,'Fri 4 AM',()=>'#123456');
 assert.deepEqual(g.map(f=>[f.properties.label,f.properties.color]),[['18','#123456']]);
 const image={coordinates:[[-120,37],[-119,37],[-119,36],[-120,36]]},c=RAIN_BANDS[1].rgba;
 const r=rainPlaces(places,image,()=>[c[0]+1,c[1]-1,c[2],c[3]],RAIN_BANDS,'x');
 assert.deepEqual(r.map(f=>f.properties.label),['0.1–0.25']);
 assert.equal(rainPlaces(places,image,()=>[0,0,0,0],RAIN_BANDS,'x').length,0,'unpainted is not zero');
 assert.equal(rainPlaces(places,image,()=>[255,0,0,255],RAIN_BANDS,'x').length,0,'an unknown colour is not guessed');
});
test('gauges with news keep their cards',()=>{
 const g=(d,p={})=>quietGauge({...p,gaugeDisplay:{status:'unknown',trend:null,forecast:null,thresholds:[],...d}});
 assert.equal(g({}),true);assert.equal(g({status:'stale'}),true);
 for(const status of ['action','minor','moderate','major'])assert.equal(g({status}),false,status);
 assert.equal(g({trend:{direction:'rising'}}),false);assert.equal(g({},{selected:true}),false);
 assert.equal(g({forecast:{value:12},thresholds:[{value:11}]}),false);assert.equal(quietGauge({}),false);
});

test('cards: a failed source leaves the others, a tap opens the answer at its time, a second tap closes it',async()=>{
 await withGlobals({matchMedia:()=>({matches:false}),document:{createElement:tag=>new FakeElement(tag)}},async()=>{
  const host=new FakeElement(),layerViews=new FakeElement(),opened=[];let closed=0;
  const source={loadRainAnswer:async()=>({state:'expected',headline:'Rain after Thu 10 PM',detail:'d',at:5}),loadGustAnswer:async()=>{throw Error('down');},loadSkyAnswer:async()=>({state:'none',headline:'Clear to 7 PM',detail:'d',at:null}),loadRadarAnswer:async()=>({state:'none',headline:'Nothing on radar',detail:'d',at:null}),
   snowAnswer:()=>({state:'none',headline:'No snow expected',detail:'d',at:null}),unavailable:()=>({state:'gap',headline:'Not available',detail:'d',at:null})};
  const soil={loadSoil:async()=>({}),soilAnswer:()=>({state:'expected',headline:'Very wet by Wed 10 PM',detail:'d',at:7})};
  const ui=createWeatherAnswers({moduleAt:async name=>name==='command-snow'?{loadSnowForecast:async()=>[]}:name==='soil-saturation'?soil:source,host,layerViews,
   open:(...a)=>opened.push(a),close:()=>closed++,county:Promise.resolve({}),schedule:()=>0});
  await ui.refresh();
  assert.equal(host.children[1].dataset.state,'checking','Creeks waits for the river records');
  ui.creeks({state:'expected',headline:'Los Gatos Creek to 8.3 ft',detail:'d',at:null});
  assert.equal(host.children[2].dataset.state,'checking','so does Rivers');
  ui.rivers({state:'none',headline:'Millerton 51% full',detail:'d',at:null});
  const state=()=>Object.fromEntries(host.children.map(c=>[c.dataset.answer,c.dataset.state]));
  assert.deepEqual(state(),{rain:'expected',creeks:'expected',rivers:'none',wind:'gap',radar:'none',clouds:'none',snow:'none',ground:'expected'});
  host.children[0].onclick();assert.deepEqual(opened,[['rain',{at:5,autoplay:true}]]);
  host.children[7].onclick();assert.deepEqual(opened.pop(),['ground',{at:7}]);
  host.children[1].onclick();assert.deepEqual(opened.pop(),['creeks',{}]);
  host.children[2].onclick();assert.deepEqual(opened.pop(),['rivers',{}]);
  ui.mode('rain');assert.equal(host.children[0].attributes.get('aria-pressed'),'true');assert.equal(layerViews.hidden,true);
  host.children[0].onclick();assert.equal(closed,1);
  ui.mode('snow-pack');assert.equal(host.children[6].attributes.get('aria-pressed'),'true');assert.equal(layerViews.hidden,false);
  // Opening a question scrolls its row only; scrollIntoView slid the whole page sideways on an iPhone.
  const slid=[],node=host.children[3];host.getBoundingClientRect=()=>({left:0,width:395});host.scrollBy=o=>slid.push(o.left);
  node.getBoundingClientRect=()=>({left:211,width:161});node.scrollIntoView=()=>assert.fail('moves the page');
  ui.mode('gust');assert.deepEqual(slid,[94]);
  ui.destroy();
 });
 const card=id=>CARDS.find(c=>c.id===id);
 assert.deepEqual(openOptions(card('wind'),{state:'expected',at:9}),{at:9,autoplay:false});
 assert.deepEqual(openOptions(card('rain'),{state:'none',at:null}),{},'dry frames are not played through');
 assert.deepEqual(openOptions(card('radar')),{autoplay:true});
 assert.deepEqual(openOptions(card('clouds'),{state:'none',at:null}),{},'a clear sky is not played through');
 assert.equal(openOptions(card('clouds'),{state:'expected',at:9}).autoplay,true);
});

test('radar: share of the county with rain-strength echoes; a few stray pixels are not called rain',()=>{
 const ramp=[{dbz:6,rgb:[89,148,148]},{dbz:10,rgb:[0,236,236]},{dbz:20,rgb:[0,0,246]},{dbz:30,rgb:[0,200,0]}],area=1000;
 const px=(n,rgb)=>Array.from({length:n},()=>[...rgb,255]).flat();
 const read=(...parts)=>countyEcho(Uint8ClampedArray.from(parts.flat()),area,ramp);
 assert.equal(echoNote(read(px(120,[0,200,0]))),'rain over about 12% of the county');
 assert.equal(echoNote(read(px(5,[0,0,246]))),'rain over under 1% of the county');
 assert.equal(read(px(1,[0,200,0])).kind,'none');assert.equal(read(px(80,[0,236,236])).kind,'faint');
 assert.equal(read([0,200,0,0]).kind,'none','transparent pixels paint nothing');
 assert.equal(radarAnswer(read(px(120,[0,200,0])),now-5*60000,now).detail,'About 12% of the county, 9:55 AM');
 assert.equal(radarAnswer({kind:'none'},now,now).headline,'Nothing on radar');
 assert.equal(radarAnswer({kind:'none'},now-2*H,now).state,'gap','an old empty scan is not an answer');
});

test('clouds: an empty map is called clear only when the forecast says so',()=>{
 const run=skies=>({frames:skies.map((sky,i)=>({valid:now+i*H,sky}))}),clear={cloud:0,fog:0};
 assert.equal(skyNote(clear),'clear over the county');assert.equal(skyNote({cloud:.05,fog:0}),'mostly clear over the county');
 assert.equal(skyNote({cloud:.6,fog:0}),'clouds over about 60% of the county');assert.equal(skyNote({cloud:.6,fog:.18}),'fog over about 18% of the county');
 for(const unknown of [undefined,null,{},{cloud:0},{cloud:null,fog:0}])assert.equal(skyNote(unknown),'','unknown is not clear');
 const none=skyAnswer(run([clear,clear,clear]),now);
 assert.equal(none.state,'none');assert.match(none.headline,/^Clear to /);
 const later=skyAnswer(run([clear,clear,{cloud:.5,fog:.2}]),now);
 assert.equal(later.at,now+2*H);assert.match(later.headline,/^Fog by /);assert.match(later.detail,/about 20%/);
 assert.equal(skyAnswer(run([{cloud:.5,fog:0},clear]),now).headline,'Clouds now');
 assert.equal(skyAnswer(run([clear,undefined]),now).state,'gap','one unread hour cannot be promised clear');
 assert.equal(skyAnswer(run([]),now).state,'gap');
});
test('rain: a picture that paints nothing in the county says so; any real patch does not',()=>{
 const px=(painted,total)=>Uint8ClampedArray.from(Array.from({length:total},(_,i)=>[1,1,1,i<painted?65:0]).flat());
 assert.equal(countyRainNote(px(0,1000),1000),'none mapped over the county');
 assert.equal(countyRainNote(px(20,1000),1000),'');assert.equal(countyRainNote(px(0,0),0),'','no county, no claim');
});
