import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommandWeather,stripRange} from '../command/src/weather-controller.ts';
import {createForecastPlayback} from '../site/lib/command-weather-player.js';
import * as model from '../site/lib/command-model.js';
import {createForecastTimeline} from '../site/lib/forecast-timeline.js';
import {rainForecastWindows} from '../site/lib/command-rain.js';
import {precipitationTimeline} from '../site/lib/watershed-timeline-model.js';
import {FakeElement,stubGlobals} from './helpers/dom.mjs';

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const flush=async()=>{for(let i=0;i<12;i++)await new Promise(resolve=>setImmediate(resolve));};
class Element extends FakeElement {
  constructor(tag){super(tag);this.value='';this.type='';this.hidden=false;}
  append(...nodes){const empty=this.children.length===0;super.append(...nodes);if(this.tag==='select'&&empty)this.value=nodes[0]?.value??'';}
  querySelector(){return null;}
}
function setup(t,loadModule,{playback=createForecastPlayback,rainFactory,timelineModule=async()=>({createForecastTimeline}),mapMethods={},initialTimeline=null}={}){
  const nodes=new Map();
  const document=Object.assign(new EventTarget(),{hidden:false,
    getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element('div'));return nodes.get(id);},
    createElement:tag=>new Element(tag),createTextNode:text=>({textContent:text}),
  });
  const phone=Object.assign(new EventTarget(),{matches:false});
  const restore=stubGlobals({document,location:{href:'https://example.test/command/'},
    matchMedia:query=>query.includes('max-width')?phone:{matches:false},Option:class extends Element{constructor(text,value){super('option');this.textContent=text;this.value=value;}}});
  const calls=[],notices=[];
  const map=new Proxy({}, {get:(_,method)=>(...args)=>{calls.push([method,...args]);return mapMethods[method]?.(...args);}});
  const state={view:'watch',mobile:'map'};
  let selection,timeline=initialTimeline;
  const moduleAt=async name=>name==='forecast-timeline'?timelineModule():name==='command-rain'?{rainForecastWindows:rainFactory?rainForecastWindows:(prepared,windows)=>prepared??windows,RAIN_REFRESH_INTERVAL:15*60000,createCommandRainDelivery:rainFactory??(async()=>{
    const source=await loadModule('watch-watershed-data');
    return {windows:null,load:(window,signal)=>source.loadWatershedRain(source.regionalForecastBounds,{window,signal}),validate:async()=>{},destroy(){}};
  })}:loadModule(name);
  const owner=createCommandWeather({root:new URL('https://example.test/'),moduleAt,model,
    createForecastPlayback:playback,getMap:()=>map,ensureMap:async()=>{},getState:()=>state,getSelection:()=>selection,
    getTimeline:()=>timeline,updateMap:()=>{},renderEvidence:()=>{},pane:v=>state.mobile=v,
    requestFit:()=>{},notify:text=>notices.push(text),date:value=>String(value),
  });
  t.after(()=>{owner.destroy();restore();});
  return {owner,nodes,calls,notices,state,document,phone,setSelection:value=>selection=value,setTimeline:value=>timeline=value};
}
const snowNow={IMS:'https://example.test/snow',loadSnowCover:async()=>({fileTime:1,url:'snow'})};

test('rain waits for the map before changing time and reuses its unchanged legend DOM',async t=>{
 const gate=deferred();let delayed=true;
 const now=Date.now(),window={layer:14,issue:now-60000,start:now,end:now+6*3600000};
 const h=setup(t,async()=>({precipitationTimeline:()=>({windows:[]})}),{
  mapMethods:{rain:value=>value&&delayed?gate.promise:undefined},
  rainFactory:async()=>({windows:[window],validate:async()=>{},destroy(){},load:async w=>({
   cycle:{...window,hours:w?6:72},legend:[{value:.25,color:'rgb(1,2,3)'}],blob:null})})});
 const selected=h.owner.select('rain');await flush();
 assert.doesNotMatch(h.nodes.get('weather-time').textContent,/72-hour rain/);
 delayed=false;gate.resolve(true);await selected;
 const legend=h.nodes.get('weather-legend').children[1];
 const slider=h.nodes.get('weather-controls').children.find(n=>n.className==='forecast-timeline').children.find(n=>n.tag==='input');
 slider.value='1';slider.oninput();await flush();
 assert.match(h.nodes.get('weather-time').textContent,/6-hour rain/);
 // Different duration changes the title; selecting the same six-hour frame again does not rebuild the key.
 const sixHourLegend=h.nodes.get('weather-legend').children[1];
 slider.oninput();await flush();assert.equal(h.nodes.get('weather-legend').children[1],sixHourLegend);
 assert(legend);assert.equal(h.nodes.get('weather-controls').children.at(-1).hidden,false);
});

for(const product of ['gust','rain'])test(`late empty ${product} timeline cannot overwrite a newly selected snow product`,async t=>{
 const pending=deferred();
 const h=setup(t,async name=>name==='command-snow'?snowNow:name==='watershed-timeline-model'?{precipitationTimeline:()=>({windows:[]})}:
   {loadGustForecast:async()=>({provider:'nws',manifest:{},windows:[],snapshot:{sites:[]}})},
   {timelineModule:()=>pending.promise,rainFactory:async()=>({windows:[],load:async()=>null,validate:async()=>{},destroy(){}})});
 const restore=stubGlobals({fetch:async()=>Response.json({})});
 try{
  let task;
  if(product==='rain'){h.setSelection({id:'flood',kind:'alert',name:'Flood Advisory',alertTiming:{start:Date.now(),end:Date.now()+60000}});h.owner.syncAdvisory();}
  else task=h.owner.select('gust');
  await flush();await h.owner.select('snow-now');pending.resolve({createForecastTimeline});if(task)await task;await flush();
  assert.equal(h.nodes.get('weather-time').textContent,'Snow cover · source file 1');
  assert.equal(h.owner.snapshot.mode,'snow-now');
 }finally{restore();}
});

test('a late rejected import cannot clear the newer selected weather',async t=>{
  const old=deferred();let count=0;
  const h=setup(t,async()=>++count===1?old.promise:snowNow);
  const first=h.owner.select('gust');await flush();
  await h.owner.select('snow-now');
  old.reject(Error('old import failed'));await first;await flush();
  assert.equal(h.owner.snapshot.mode,'snow-now');
  assert.equal(h.nodes.get('weather-time').textContent,'Snow cover · source file 1');
  assert.deepEqual(h.notices,[]);
});

test('scope invalidation aborts requests and ignores their late successes',async t=>{
  const pending=deferred();let signal;
  const h=setup(t,async()=>({...snowNow,loadSnowCover:s=>{signal=s;return pending.promise;}}));
  const selected=h.owner.select('snow-now');await flush();
  h.owner.invalidateScope();assert.equal(signal.aborted,true);
  const count=h.calls.length;pending.resolve({fileTime:2});await selected;
  assert.equal(h.owner.snapshot.mode,'off');assert.equal(h.calls.length,count);
});

test('hidden initialization does not draw; resume draws retained evidence without restarting playback',async t=>{
  const pending=deferred();
  const h=setup(t,async()=>({...snowNow,loadSnowCover:()=>pending.promise}));
  const selected=h.owner.select('snow-now');await flush();
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));
  pending.resolve({fileTime:3});await selected;
  assert.equal(h.calls.some(([m,v])=>m==='snowCover'&&v?.fileTime===3),false);
  h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(h.calls.some(([m,v])=>m==='snowCover'&&v?.fileTime===3),true);
});

test('destroy cancels pending work and unregisters visibility handling',async t=>{
  const pending=deferred();let signal;
  const h=setup(t,async()=>({...snowNow,loadSnowCover:s=>{signal=s;return pending.promise;}}));
  const selected=h.owner.select('snow-now');await flush();h.owner.destroy();
  assert.equal(signal.aborted,true);const count=h.calls.length;
  pending.resolve({fileTime:4});await selected;
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));
  await h.owner.select('radar');
  assert.equal(h.calls.length,count);
});

test('navigation cancels an advisory lookup before it can select a product',async t=>{
  const pending=deferred();let signal;
  const h=setup(t,async()=>({snowAdvisoryCandidate:()=>true,loadSnowAdvisory:(_c,s)=>{signal=s;return pending.promise;}}));
  h.setSelection({id:'winter',kind:'alert',name:'Unclassified winter hazard'});
  h.owner.requestAutoplay('winter');h.owner.syncAdvisory();await flush();
  h.state.view='work';h.owner.suspend();h.owner.syncAdvisory();
  assert.equal(signal.aborted,true);
  pending.resolve({start:1,end:2});await flush();
  assert.equal(h.owner.snapshot.mode,'off');assert.deepEqual(h.notices,[]);
});

test('a tapped alert with no weather layer says so and leaves the open layer alone',async t=>{
  const h=setup(t,async()=>({...snowNow,snowAdvisoryCandidate:()=>false}));
  await h.owner.select('snow-now');
  h.setSelection({id:'freeze',kind:'alert',name:'Freeze Warning'});
  h.owner.syncAdvisory();await flush();
  assert.deepEqual(h.notices,[]); // restored from the address, not tapped
  h.owner.requestAutoplay('freeze');h.owner.syncAdvisory(true);await flush();
  assert.match(h.notices[0],/no weather layer for this Freeze Warning/);
  assert.equal(h.owner.snapshot.mode,'snow-now');
});

test('rain uses actual published frames; missing next frame stops playback, retaining the current dated map',async t=>{
  const timers=new Map();let sequence=0;
  const playback=options=>createForecastPlayback({...options,dwell:1,
    schedule:fn=>{const id=++sequence;timers.set(id,fn);return id;},cancel:id=>timers.delete(id)});
  let reads=0;
  const h=setup(t,async name=>{
    if(name==='watershed-timeline-model')return {precipitationTimeline:()=>({windows:[{layer:1,start:10,end:20},{layer:2,start:20,end:30}]})};
    if(name==='watch-watershed-data')return {regionalForecastBounds:[-131,28,-107,47],loadWatershedRain:async()=>{
      if(++reads>1)throw Error('missing frame');
      return {cycle:{hours:72,start:1,end:Date.now()+60000,issue:1},legend:[],blob:null};
    }};
    throw Error('Unexpected module '+name);
  },{playback});
  await h.owner.select('rain');
  const retained=h.calls.filter(([m,v])=>m==='rain'&&v).at(-1)[1];
  const play=h.nodes.get('weather-controls').children[0];
  play.onclick();await flush();
  assert.equal(play.textContent,'Play');
  assert.equal(h.nodes.get('weather-controls').children.at(-1).textContent,'Frame unavailable · playback stopped');
  assert.equal(h.calls.filter(([m,v])=>m==='rain'&&v).at(-1)[1],retained);
  assert.equal(timers.size,0);
  h.state.view='work';h.owner.suspend();
  assert.equal(h.calls.filter(([m])=>m==='rain').at(-1)[1],null);
  h.state.view='watch';h.owner.resume();
  await flush();
  assert.equal(h.calls.filter(([m])=>m==='rain').at(-1)[1],retained);
  assert.equal(play.textContent,'Play');
});

test('Command uses prepared windows and retains the selected actual time when layer IDs roll at refresh',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const now=Date.now(),calls=[];let generation=0,destroys=0;
  const window={layer:14,issue:now-60000,start:now,end:now+6*3600000};
  const h=setup(t,async()=>({precipitationTimeline:()=>({windows:[]})}),{rainFactory:async()=>{
    const n=++generation;
    return {windows:[{...window,layer:n===1?14:13}],destroy(){destroys++;},validate:async()=>{},
      load:async(w)=>{calls.push(w);return {cycle:{...window,hours:w?6:72},legend:[],delivery:{method:'prepared',preparedAt:new Date(now).toISOString()}};}};
  }});
  await h.owner.select('rain');
  const slider=h.nodes.get('weather-controls').children.find(n=>n.className==='forecast-timeline').children.find(n=>n.tag==='input');
  slider.value='1';slider.oninput();await flush();
  assert.equal(calls.at(-1).start,now);
  t.mock.timers.tick(15*60000);await flush();
  assert.equal(generation,2);assert.equal(destroys,1);
  assert.equal(calls.at(-1).layer,13);assert.equal(calls.at(-1).start,now);
  assert.match(h.nodes.get('weather-source').children.map(n=>n.textContent).join(' '),/Prepared/);
  h.owner.select('off');t.mock.timers.tick(15*60000);await flush();assert.equal(generation,2);
});

test('rain source validation failure clears the previous image and legend without clearing the official alert',async t=>{
  let valid=true;
  const h=setup(t,async()=>({precipitationTimeline:()=>({windows:[]})}),{rainFactory:async()=>({windows:[],destroy(){},
    load:async()=>({cycle:{hours:72,start:1,end:Date.now()+60000,issue:1},legend:[]}),
    validate:async()=>{if(!valid)throw Error('source revised');}})});
  await h.owner.select('rain');valid=false;
  h.owner.suspend();h.owner.resume();await flush();
  assert.equal(h.calls.filter(([m])=>m==='rain').at(-1)[1],null);
  assert.equal(h.nodes.get('weather-legend').hidden,true);
  assert.match(h.nodes.get('weather-time').textContent,/unavailable|updated|current/i);
  assert.equal(h.owner.snapshot.mode,'rain');
});

test('an early flood alert fills partial prepared coverage from the independent published timeline',async t=>{
  const now=Date.now(),window={layer:14,issue:now-60000,start:now,end:now+6*3600000};
  let requested=false,loaded;
  const h=setup(t,async()=>({precipitationTimeline:snapshot=>({windows:snapshot?.windows??[]})}),{rainFactory:async()=>({
    windows:[],destroy(){},validate:async()=>{},load:async(w)=>{loaded=w;return {cycle:{...window,hours:6},legend:[]};},
  })});
  const restore=stubGlobals({fetch:async()=>{requested=true;return Response.json({windows:[window]});}});
  try {
    h.setSelection({id:'flood',kind:'alert',name:'Flood Advisory',alertTiming:{start:now,end:window.end}});
    h.owner.syncAdvisory();await flush();
    assert.equal(requested,true);assert.equal(loaded?.layer,14);
  }finally{restore();}
});

test('scope invalidation aborts the early-alert timeline fallback request',async t=>{
  const pending=deferred();let requestSignal;
  const h=setup(t,async name=> name==='watch-watershed-data'
    ? {regionalForecastBounds:[],loadWatershedRain:async()=>{throw Error('must not load');}}
    : {precipitationTimeline:()=>({windows:[]})});
  const restore=stubGlobals({fetch:(_url,{signal})=>{requestSignal=signal;return pending.promise;}});
  try {
    h.setSelection({id:'flood',kind:'alert',name:'Flood Advisory',alertTiming:{start:1,end:2}});
    h.owner.syncAdvisory();await flush();
    assert.ok(requestSignal);
    h.owner.invalidateScope();assert.equal(requestSignal.aborted,true);
    const count=h.calls.length;pending.resolve({ok:true,json:async()=>({})});await flush();
    assert.equal(h.calls.length,count);
  } finally {restore();}
});

test('narrowing to a hidden phone map suspends pending drawing and resumes when Map opens',async t=>{
  const pending=deferred();
  const h=setup(t,async()=>({...snowNow,loadSnowCover:()=>pending.promise}));
  h.state.mobile='attention';
  const selected=h.owner.select('snow-now');await flush();
  h.phone.matches=true;h.phone.dispatchEvent(new Event('change'));
  pending.resolve({fileTime:5});await selected;
  assert.equal(h.calls.some(([m,v])=>m==='snowCover'&&v?.fileTime===5),false);
  h.state.mobile='map';h.owner.resume();
  assert.equal(h.calls.some(([m,v])=>m==='snowCover'&&v?.fileTime===5),true);
});

test('radar has one adapter, closes when switching and does not resume after destruction',async t=>{
  const events=[];let installs=0;
  const h=setup(t,async name=>name==='command-snow'?snowNow:{installRegionalRadar:()=>{
    installs++;
    return {controls:new Element('div'),cloudButton:new Element('button'),cloudStatus:new Element('p'),cloudLegend:new Element('div'),
      open:()=>events.push('open'),close:()=>events.push('close'),suspend:()=>events.push('suspend'),
      resume:()=>events.push('resume'),viewportChanged:()=>events.push('viewport')};
  }});
  await h.owner.select('radar');h.owner.viewportChanged();
  h.owner.suspend();h.owner.resume();
  assert.deepEqual(events,['open','viewport','suspend','resume']);
  await h.owner.select('snow-now');assert.equal(events.at(-1),'close');
  await h.owner.select('radar');assert.equal(installs,1);
  h.owner.destroy();const count=events.length;
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));
  h.owner.viewportChanged();await h.owner.select('radar');
  assert.equal(events.length,count);
});

for(const product of ['rain','gust'])test(`${product} retries the selected initial frame when visibility interrupts its load`,async t=>{
  const pending=deferred();let reads=0;
  const image=product==='rain'?{cycle:{hours:72,start:1,end:Date.now()+60000,issue:1},legend:[],blob:null}:{blob:'gust'};
  const load=async()=>++reads===1?pending.promise:image;
  const h=setup(t,async name=>{
    if(name==='watershed-timeline-model')return {precipitationTimeline:()=>({windows:[]})};
    if(name==='watch-watershed-data')return {regionalForecastBounds:[],loadWatershedRain:load};
    return {loadGustForecast:async()=>({provider:'hrrr',manifest:{attribution:'NOAA',run:new Date().toISOString()},
      windows:[{start:Date.now()+60000,end:Date.now()+60000}]}),loadGustImage:load,gustLegend:[]};
  });
  const selected=h.owner.select(product);await flush();
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));
  h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));await flush();
  assert.equal(reads,2);
  assert.ok(h.calls.some(([method,value])=>method===product&&value));
  const rendered=h.calls.length;
  pending.resolve(image);await selected;
  assert.equal(h.calls.length,rendered,'aborted first request cannot repaint after the retry');
});

test('a late snow forecast cannot replace the active snow-cover redraw callback',async t=>{
  const pending=deferred();
  const first=Math.floor(Date.now()/(6*3600000))*6*3600000;
  const source={...snowNow,loadSnowForecast:async()=>[],
    loadSnowGrid:async()=>({coordinates:[[0,1],[1,1],[1,0],[0,0]],legend:[],frames:[{start:first,end:first+6*3600000,issued:first}]}),
    loadSnowGridImage:()=>pending.promise};
  const h=setup(t,async name=>name==='forecast-timeline'?{createForecastTimeline}:source);
  const selected=h.owner.select('snow-forecast');await flush();
  await h.owner.select('snow-now');pending.resolve({blob:'old-snow'});await selected;
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));
  const count=h.calls.length;
  h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));await flush();
  assert.ok(h.calls.slice(count).some(([method,value])=>method==='snowCover'&&value?.fileTime===1));
});

function rainSourceHarness(t,options={}){
 const now=Date.now(),base={layer:14,issue:now-60000,start:now,end:now+6*3600000,max:{MIL:.1,PNF:.2}};
 let count=0;
 const h=setup(t,async name=>name==='command-snow'?snowNow:{precipitationTimeline},{
  rainFactory:async()=>{
   const generation=++count;
   if(options.gate&&generation===2)await options.gate.promise;
   return {windows:[],validate:async()=>{},destroy(){},load:async w=>({cycle:{...(w??base),hours:w?6:72},legend:[],generation})};
  },...options,
 });
 const publish=windows=>{h.setTimeline({schemaVersion:1,generatedAt:new Date().toISOString(),windows});h.owner.syncSources?.();};
 const slider=()=>h.nodes.get('weather-controls').children.find(n=>n.className==='forecast-timeline').children.find(n=>n.tag==='input');
 return {...h,base,publish,slider,count:()=>count};
}

test('late collector rain windows appear without product reselection or map refocusing',async t=>{
 const h=rainSourceHarness(t);h.setSelection({id:'river-kings',kind:'river',features:[]});
 await h.owner.select('rain');assert.equal(h.slider().max,'0');
 h.publish([h.base]);await flush();
 assert.equal(h.slider().max,'1');assert.equal(h.count(),2);assert.equal(h.owner.snapshot.mode,'rain');
 assert.equal(h.calls.some(([method])=>method==='focus'),false);
 h.publish([{...h.base,max:{MIL:.1,PNF:.2}}]);await flush();assert.equal(h.count(),2,'identical issue/window must not refetch');
});

test('a source rollover retains exact selected valid interval and uses its newer issue',async t=>{
 const h=rainSourceHarness(t);h.publish([h.base]);await h.owner.select('rain');
 h.slider().value='1';h.slider().oninput();await flush();
 const next={...h.base,layer:13,issue:h.base.issue+30000};h.publish([next]);await flush();
 assert.equal(h.count(),2);assert.equal(h.owner.snapshot.window.start,h.base.start);
 assert.equal(h.owner.snapshot.window.layer,13);assert.equal(h.owner.snapshot.window.issue,next.issue);
 assert.match(h.nodes.get('weather-time').textContent,/6-hour rain/);
});

test('source updates do not interrupt active rain playback and coalesce until Pause',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const h=rainSourceHarness(t),second={...h.base,layer:15,start:h.base.end,end:h.base.end+6*3600000};
 h.publish([h.base,second]);await h.owner.select('rain');
 const play=h.nodes.get('weather-controls').children[0];play.onclick();await flush();assert.equal(play.textContent,'Pause');
 h.publish([{...h.base,issue:h.base.issue+10000},second]);
 h.publish([{...h.base,issue:h.base.issue+20000},second]);await flush();
 assert.equal(h.count(),1);assert.equal(play.textContent,'Pause');
 play.onclick();await flush();assert.equal(h.count(),2);assert.equal(h.owner.snapshot.window.issue,h.base.issue+20000);
 assert.equal(h.nodes.get('weather-controls').children[0].textContent,'Play');
});

test('hidden-map timer and source updates wait for Watch/Map visibility',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=rainSourceHarness(t);
 await h.owner.select('rain');h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));
 h.publish([h.base]);t.mock.timers.tick(15*60000);await flush();assert.equal(h.count(),1);
 h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));await flush();
 assert.equal(h.count(),2);assert.equal(h.slider().max,'1');
});

test('new updates during a refresh coalesce and an obsolete product cannot repaint',async t=>{
 const gate=deferred(),h=rainSourceHarness(t,{gate});await h.owner.select('rain');
 h.publish([h.base]);await flush();assert.equal(h.count(),2);
 h.publish([{...h.base,issue:h.base.issue+10000}]);h.publish([{...h.base,issue:h.base.issue+20000}]);await flush();
 assert.equal(h.count(),2,'only one refresh may run at once');
 await h.owner.select('snow-now');const before=h.calls.length;gate.resolve();await flush();
 assert.equal(h.count(),2);assert.equal(h.owner.snapshot.mode,'snow-now');
 assert.equal(h.calls.slice(before).some(([method,value])=>method==='rain'&&value),false);
});

test('collector changes arriving during preparation use the latest window set in one refresh',async t=>{
 const gate=deferred(),h=rainSourceHarness(t,{gate});h.publish([h.base]);await h.owner.select('rain');
 h.slider().value='1';h.slider().oninput();await flush();
 h.publish([{...h.base,issue:h.base.issue+10000}]);await flush();
 const latest={...h.base,issue:h.base.issue+20000,layer:13};h.publish([latest]);await flush();
 gate.resolve();await flush();assert.equal(h.count(),2);
 assert.equal(h.owner.snapshot.window.issue,latest.issue);assert.equal(h.owner.snapshot.window.layer,13);
});

test('a queued timer refresh waits for manual Pause and does not restart animation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let serial=0;const frames=new Map();
 const h=rainSourceHarness(t,{playback:options=>createForecastPlayback({...options,
  schedule:fn=>{frames.set(++serial,fn);return serial;},cancel:id=>frames.delete(id)})});
 h.publish([h.base,{...h.base,layer:15,start:h.base.end,end:h.base.end+6*3600000}]);
 await h.owner.select('rain');const play=h.nodes.get('weather-controls').children[0];
 play.onclick();await flush();t.mock.timers.tick(15*60000);await flush();
 assert.equal(h.count(),1);play.onclick();await flush();
 assert.equal(h.count(),2);assert.equal(h.nodes.get('weather-controls').children[0].textContent,'Play');
});

test('a removed selected interval is qualified when refresh falls back to the overview',async t=>{
 const h=rainSourceHarness(t);h.publish([h.base]);await h.owner.select('rain');
 h.slider().value='1';h.slider().oninput();await flush();
 h.publish([{...h.base,layer:15,start:h.base.end,end:h.base.end+6*3600000}]);await flush();
 assert.equal(h.owner.snapshot.window,null);
 assert.match(h.nodes.get('weather-time').textContent,/Previous window no longer published/);
});

test('invalidating scope while a source refresh is queued discards that private context',async t=>{
 const gate=deferred(),h=rainSourceHarness(t,{gate});await h.owner.select('rain');
 h.publish([h.base]);await flush();assert.equal(h.count(),2);
 h.owner.invalidateScope();const count=h.calls.length;gate.resolve();await flush();
 assert.equal(h.owner.snapshot.mode,'off');assert.equal(h.count(),2);
 assert.equal(h.calls.slice(count).some(([method,value])=>method==='rain'&&value),false);
});

for(const input of ['scrub','next'])test(`queued source refresh preserves a new ${input} selection`,async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=rainSourceHarness(t);
 const second={...h.base,layer:15,start:h.base.end,end:h.base.end+6*3600000};
 h.publish([h.base,second]);await h.owner.select('rain');
 const controls=h.nodes.get('weather-controls');controls.children[0].onclick();await flush();
 h.publish([{...h.base,issue:h.base.issue+10000},{...second,issue:second.issue+10000}]);await flush();
 if(input==='scrub'){h.slider().value='2';h.slider().oninput();}
 else controls.children.find(n=>n.attributes?.get('aria-label')==='Next forecast frame').onclick();
 await flush();assert.equal(h.count(),2);assert.equal(h.owner.snapshot.window.start,second.start);
});

test('time controls stay usable while the replacement manifest is preparing',async t=>{
 const gate=deferred(),h=rainSourceHarness(t,{gate});
 const second={...h.base,layer:15,start:h.base.end,end:h.base.end+6*3600000};
 h.publish([h.base,second]);await h.owner.select('rain');
 h.publish([{...h.base,issue:h.base.issue+10000},second]);await flush();assert.equal(h.count(),2);
 h.slider().value='2';h.slider().oninput();await flush();
 assert.equal(h.owner.snapshot.window?.start,second.start,'old controls must not target a destroyed player');
 gate.resolve();await flush();assert.equal(h.owner.snapshot.window.start,second.start);
});

test('a collector timeline arriving during advisory fallback is actually consumed',async t=>{
 const pending=deferred(),now=Date.now(),base={layer:14,issue:now-60000,start:now,end:now+6*3600000,max:{MIL:.1,PNF:.2}};
 const h=rainSourceHarness(t);let requested=false;
 const restore=stubGlobals({fetch:async()=>{requested=true;return pending.promise;}});
 try{
  h.setSelection({id:'flood',kind:'alert',name:'Flood Advisory',alertTiming:{start:now,end:now+12*3600000}});
  h.owner.syncAdvisory();await flush();assert.equal(requested,true);
  const second={...base,layer:15,start:base.end,end:base.end+6*3600000};
  h.publish([base,second]);pending.resolve(Response.json({schemaVersion:1,generatedAt:new Date().toISOString(),windows:[]}));
  await flush();assert.equal(h.slider().max,'1','both current collector intervals must be present');
  assert.equal(h.owner.snapshot.window.start,base.start);
 }finally{restore();}
});

test('Pause during an autoplay draw retains that pending time through a queued refresh',async t=>{
 const gate=deferred(),scheduled=new Map();let serial=0,heldStart;
 const h=rainSourceHarness(t,{mapMethods:{rain:value=>value?.cycle.start===heldStart?gate.promise:undefined},
  playback:options=>createForecastPlayback({...options,schedule:fn=>{scheduled.set(++serial,fn);return serial;},cancel:id=>scheduled.delete(id)})});
 const second={...h.base,layer:15,start:h.base.end,end:h.base.end+6*3600000};heldStart=second.start;
 h.publish([h.base,second]);await h.owner.select('rain');
 const play=h.nodes.get('weather-controls').children[0];play.onclick();await flush();
 const [id,advance]=scheduled.entries().next().value;scheduled.delete(id);void advance();await flush();
 h.publish([{...h.base,issue:h.base.issue+10000},{...second,issue:second.issue+10000}]);
 play.onclick();await flush();gate.resolve(true);await flush();
 assert.equal(h.owner.snapshot.window?.start,second.start);
 assert.equal(h.nodes.get('weather-controls').children[0].textContent,'Play');
});

test('forecast clouds install once, reach the current map with the adapter argument order, and close when switching',async t=>{
  const events=[];let installs=0,session;
  const h=setup(t,async name=>name==='command-snow'?snowNow:{installForecastClouds:options=>{
    installs++;session=options.session;
    return {controls:new Element('div'),open:()=>events.push('open'),close:()=>events.push('close'),
      suspend:()=>events.push('suspend'),resume:()=>events.push('resume')};
  }});
  await h.owner.select('clouds');
  assert.equal(h.owner.snapshot.mode,'clouds');
  assert.match(h.nodes.get('weather-legend').children[0].textContent,/HRRR forecast clouds/);
  const volume={},failure=()=>{},wind={};
  session.forecastClouds(volume,failure,{durationMs:700});session.forecastWind(wind,{durationMs:0});
  assert.deepEqual(h.calls.find(([m])=>m==='forecastClouds'),['forecastClouds',volume,undefined,failure,{durationMs:700}]);
  assert.deepEqual(h.calls.find(([m])=>m==='forecastWind'),['forecastWind',wind,{durationMs:0}]);
  h.owner.suspend();h.owner.resume();
  assert.deepEqual(events,['open','suspend','resume']);
  await h.owner.select('snow-now');assert.equal(events.at(-1),'close');
  await h.owner.select('clouds');assert.equal(installs,1);assert.equal(events.at(-1),'open');
});

test('Sierra snowpack switches view and day, drops late images and clears when another product opens',async t=>{
  const valid=[Date.now()-30*3600000,Date.now()-6*3600000],gates=new Map();
  const days=valid.map((v,i)=>({valid:v,change:i?'change-1':null,water:'water-'+i,basins:{}}));
  const pack={SNOWPACK_SOURCE:'https://example.test/snodas',snowpackPoints:(d,view)=>[view+':'+days.indexOf(d)],snowpackSummary:()=>'totals',
    loadSnowpack:async()=>({days,stale:false,coordinates:[],legend:{change:[{label:'c',color:'#111111'}],water:[{label:'w',color:'#222222'}]}}),
    loadSnowpackImage:file=>gates.get(file)?.promise??Promise.resolve({blob:file})};
  const h=setup(t,async name=>name==='command-snowpack'?pack:snowNow);
  const last=method=>h.calls.filter(([m])=>m===method).at(-1)[1];
  await h.owner.select('snow-pack');
  assert.equal(last('snowfall').blob,'change-1');assert.deepEqual(last('snowPoints'),['change:1']);
  const [view,day]=h.nodes.get('weather-controls').children[0].children;
  gates.set('water-1',deferred());
  view.value='water';view.onchange();
  day.value=String(valid[0]);day.onchange();await flush();
  assert.equal(last('snowfall').blob,'water-0');
  gates.get('water-1').resolve({blob:'late'});await flush();
  assert.equal(last('snowfall').blob,'water-0','a slower earlier choice cannot repaint');
  view.value='change';view.onchange();await flush();
  assert.equal(last('snowfall'),null);assert.match(h.nodes.get('weather-time').textContent,/No 24-hour change/);
  view.value='water';view.onchange();await flush();
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(last('snowfall'),null);
  h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(last('snowfall').blob,'water-0');
  await h.owner.select('snow-now');
  assert.equal(last('snowfall'),null);assert.deepEqual(last('snowPoints'),[]);
});

test('ground saturation opens on marked rain or the day a card names, and clears when closed',async t=>{
  const valid=Date.now()-2*3600000,soaked=valid+5*24*3600000,legend={wetness:[{label:'w',color:'#111111'}],flag:[{label:'f',color:'#222222'}]};
  const days=[{valid,forecast:false,file:'now',wetPercent:2},{valid:soaked,forecast:true,file:'soaked',wetPercent:66}];
  let flag={file:'flag',start:valid,end:soaked,issued:valid,first:valid,countyPercent:7};
  const soil={SOIL_SOURCE:'https://example.test/nwm',soilTrends:()=>['Reedley: 63% full.'],soilFlagSummary:()=>'Rain on wet ground',
    soilPoints:(s,d)=>['wet:'+d.file],soilFlagPoints:()=>['rain'],loadSoil:async()=>({valid,days,flag,legend,coordinates:[],stale:false}),loadSoilImage:async file=>({blob:file})};
  const h=setup(t,async name=>name==='soil-saturation'?soil:snowNow);
  const last=method=>h.calls.filter(([m])=>m===method).at(-1)[1];
  await h.owner.select('ground');
  assert.equal(last('snowfall').blob,'flag');assert.deepEqual(last('snowPoints'),['rain']);
  const [view,day]=h.nodes.get('weather-controls').children[0].children;
  assert.equal(day.hidden,true,'the marked rain covers all five days');
  view.value='wetness';view.onchange();await flush();
  assert.equal(last('snowfall').blob,'now');assert.equal(day.hidden,false);
  await h.owner.select('ground',{at:soaked});
  assert.equal(last('snowfall').blob,'soaked');assert.match(h.nodes.get('weather-time').textContent,/forecast/);
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(last('snowfall'),null);
  h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(last('snowfall').blob,'soaked');
  flag=null;await h.owner.select('ground');
  assert.equal(last('snowfall').blob,'now');
  h.nodes.get('weather-controls').children[0].children[0].value='flag';h.nodes.get('weather-controls').children[0].children[0].onchange();await flush();
  assert.equal(last('snowfall'),null);assert.match(h.nodes.get('weather-time').textContent,/not checked/);
  await h.owner.select('off');assert.deepEqual(last('snowPoints'),[]);
});

test('Creeks draws the records on hand, follows new ones, and leaves with the layer',async t=>{
  let built=0,snow='rain';
  const creeks={CREEK_RAIN:[{label:'0–<1',color:'#111111'}],CREEK_VIEW:[0,0,1,1],CREEK_VIEW_PHONE:[0,0,1,1],loadCreekShapes:async()=>({}),
    creekLayer:()=>({n:++built,creeks:[{basin:{issued:Date.now(),snow}}],snow:[]})};
  const h=setup(t,async name=>name==='creek-map'?creeks:snowNow);
  const last=()=>h.calls.filter(([m])=>m==='creeks').at(-1)?.[1];
  await h.owner.select('creeks');
  assert.equal(last().n,1);assert.match(h.nodes.get('weather-time').textContent,/^Rain to /);
  h.owner.syncSources();assert.equal(last().n,2,'new river records redraw it');assert.doesNotMatch(h.nodes.get('weather-time').textContent,/snow/);
  snow='unknown';h.owner.syncSources();assert.match(h.nodes.get('weather-time').textContent,/ · snow unknown in places$/);
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(last(),null);
  h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(last().n,3);
  await h.owner.select('off');assert.equal(last(),null);
  h.owner.syncSources();assert.equal(last(),null,'a closed layer is not redrawn');
});

test('Rivers draws the readings on hand, follows new ones, and leaves with the layer',async t=>{
  let built=0;
  const rivers={RIVER_VIEW:[0,0,1,1],RIVER_VIEW_PHONE:[0,0,1,1],loadRiverLines:async()=>({}),
    riverLayer:()=>({n:++built,cards:built>2?[]:[{}],lakes:[{name:'Pine Flat Lake',time:Date.now()}]})};
  const h=setup(t,async name=>name==='river-map'?rivers:snowNow);
  const last=()=>h.calls.filter(([m])=>m==='rivers').at(-1)?.[1];
  await h.owner.select('rivers');
  assert.equal(last().n,1);assert.equal(h.nodes.get('weather-time').textContent,'Latest readings');assert.match(h.nodes.get('weather-issued').textContent,/^Lake readings: Pine Flat /);
  h.owner.syncSources();assert.equal(last().n,2,'new readings redraw it');
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(last(),null);
  h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(last().n,2);
  h.owner.syncSources();assert.match(h.nodes.get('weather-time').textContent,/not available/);
  await h.owner.select('off');assert.equal(last(),null);
  h.owner.syncSources();assert.equal(last(),null,'a closed layer is not redrawn');
});

test('an answer opens the rain at its own period with place numbers, and closing clears both',async t=>{
 const now=Date.now(),base=Math.floor(now/(6*3600000))*6*3600000;
 const windows=[0,1,2,3].map(i=>({layer:14+i,issue:now-60000,start:base+i*6*3600000,end:base+(i+1)*6*3600000}));
 const answers={loadPlaces:async()=>[{id:'A'}],rainPixels:async()=>()=>[],rainPlaces:()=>[{properties:{label:'0.1–0.25'}}]};
 const h=setup(t,async name=>name==='weather-answers'?answers:{precipitationTimeline:()=>({windows:[]})},{
  rainFactory:async()=>({windows,validate:async()=>{},destroy(){},load:async w=>({cycle:{...(w??windows[0]),hours:w?6:72},legend:[1],blob:{}})})});
 await h.owner.select('rain',{at:windows[2].start});await flush();
 assert.equal(h.owner.snapshot.window.start,windows[2].start);
 assert.equal(h.nodes.get('weather-dock').hidden,false);
 assert.ok(h.calls.some(([m,v])=>m==='gustPoints'&&v[0]?.properties.label==='0.1–0.25'));
 assert.deepEqual(h.calls.filter(([m])=>m==='weatherFocus').at(-1),['weatherFocus',true]);
 await h.owner.select('off');
 assert.deepEqual(h.calls.filter(([m])=>m==='gustPoints').at(-1),['gustPoints',[]]);
 assert.deepEqual(h.calls.filter(([m])=>m==='weatherFocus').at(-1),['weatherFocus',false]);
 assert.equal(h.nodes.get('weather-dock').hidden,true);
});

test('strip times name the day once unless it changes',()=>{
 const at=Date.parse('2026-12-25T06:00:00Z'),h=3600000;
 assert.equal(stripRange(at,at+6*h),'Thu 10 PM – Fri 4 AM');
 assert.equal(stripRange(at+6*h,at+12*h),'Fri 4 AM – 10 AM');
 assert.equal(stripRange(at,at+72*h),'Thu 10 PM – Sun 10 PM');
});
