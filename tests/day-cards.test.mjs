import test from 'node:test';
import assert from 'node:assert/strict';
import {dayCards,dayLook,dayMap} from '../site/lib/day-cards.js';
import {createDayCards} from '../command/src/day-cards.ts';
import {FakeElement,withGlobals} from './helpers/dom.mjs';

const H=3600000,t=s=>Date.parse(s+':00-08:00'),now=t('2026-12-27T15:30'),first=t('2026-12-27T10:00');
const rows=(v,step=6)=>v.map((value,i)=>({start:first+i*step*H,end:first+(i+1)*step*H,value}));
const flat=v=>Array(32).fill(v),set=(v,at)=>{const r=flat(0);for(const [i,x] of Object.entries(at))r[i]=x;return v==='gust'?rows(r.map(x=>x||16.09344)):rows(r);};
const place=(name,{rain={},snow={},gust={},sierra=false,high=[]}={})=>({name,sierra,error:null,high,rows:{rain:set('',rain),snow:set('',snow),gust:set('gust',gust),thunder:rows(flat(0)),level:rows(flat(1500))}});
// Blocks start 10 AM, 4 PM, 10 PM, 4 AM: today holds 3, each later day 4. Block 13 is Wed 4 PM, 14 is Wed 10 PM.
const fresno=place('Fresno',{rain:{14:12.7},high:[{start:t('2026-12-27T08:00'),end:t('2026-12-27T20:00'),value:15},{start:t('2026-12-28T07:00'),end:t('2026-12-28T20:00'),value:10}]});
const auberry=place('Auberry',{rain:{13:25.4,14:50.8}}),lake=place('Huntington Lake',{sierra:true,rain:{14:100},snow:{14:508},gust:{13:64.37376}});
const alert={id:'f',kind:'alert',name:'Flood Watch',alertTiming:{start:t('2026-12-29T16:00'),end:t('2027-01-02T04:00')}};
const outlook={missing:0,days:[{key:'2026-12-30',rank:2,level:'Moderate',chance:'at least 40%'}]};
const week=()=>dayCards([fresno,auberry,lake],{alerts:[alert],outlook},now);

test('seven days from today, each with its own blocks, high, alerts and flood level',()=>{
 const days=week();
 assert.deepEqual(days.map(d=>d.label),['Today','Mon 12/28','Tue 12/29','Wed 12/30','Thu 12/31','Fri 1/1','Sat 1/2'].map(l=>l.split(' ')[0]));
 const wed=days[3];
 assert.equal(wed.start,t('2026-12-30T04:00'));assert.equal(wed.end,t('2026-12-31T04:00'));
 assert.deepEqual(days.slice(0,3).map(d=>d.high),[59,50,null]);
 assert.equal(wed.flood.level,'Moderate');assert.deepEqual(days.map(d=>d.alerts.length),[0,0,1,1,1,1,0]);
});
test('melted snow is not called rain',()=>{
 const wed=week()[3];
 assert.equal(wed.rain.name,'Auberry');assert.equal(wed.summary,'3.0 in rain, 20 in snow');assert.equal(wed.rain.at,t('2026-12-30T22:00'));
});
test('a hole in the forecast is not a dry day',()=>{
 const hole=place('Fresno');hole.rows.rain[5].value=null;
 const [today,mon,tue]=dayCards([hole],{},now);
 assert.equal(today.summary,'No rain');assert.equal(mon.rain,null);assert.equal(mon.summary,'Rain not available');assert.equal(tue.summary,'No rain');
 assert.match(dayLook(mon,{},now).map(l=>l.text).join(' '),/not available for the whole day/);
 assert.equal(dayCards([{name:'Fresno',error:'x',rows:{}}],{},now)[0].summary,'Rain not available');
});
test('what to look for: official alerts first, then the outlook, then the heaviest hours',()=>{
 const lines=dayLook(week()[3],{alertsChecked:true,outlook},now);
 assert.deepEqual(lines[0],{text:'Flood Watch: Tue 4 PM to Sat 4 AM',alert:'f'});
 assert.equal(lines[1].text,'Flash flood outlook: moderate, at least 40% somewhere in the county.');
 assert.equal(lines[2].text,'Rain: most without snow at Auberry, 3.0 in, heaviest 10 PM to 4 AM. Fresno 0.5 in.');
 assert.match(dayLook(week()[1],{alertsChecked:false,outlook:{days:[],missing:2}},now).map(l=>l.text).join(' '),/alerts could not be checked.*could not be fully checked/);
});
test('maps are offered only as far as they reach',()=>{
 const days=dayCards([place('Fresno',{rain:{5:10,14:10}})],{},now);
 assert.deepEqual(dayMap(days[1],now).map(m=>m.mode),['rain','gust']);assert.equal(dayMap(days[1],now)[0].at,t('2026-12-28T16:00'));
 assert.deepEqual(dayMap(days[3],now),[],'Wed 10 PM is past 72 hours');
});
const page=()=>Object.assign(new FakeElement(),{querySelector:()=>null});
test('a click opens the day and its map; a day past the maps clears the picture; a second click closes',async()=>{
 await withGlobals({document:{createElement:tag=>new FakeElement(tag),activeElement:null}},async()=>{
  const host=page(),view=page(),shown=[];let cleared=0;
  const cards=await import('../site/lib/day-cards.js'),real=Date.now;Date.now=()=>now;
  try{
   const ui=createDayCards({moduleAt:async n=>n==='day-cards'?cards:{loadWeek:async()=>[place('Fresno',{rain:{5:10,14:10}})]},host,view,openWeek(){},select(){},
    context:()=>({alerts:[],alertsChecked:true,outlook:null}),show:(...a)=>shown.push(a),clear:()=>cleared++,schedule:()=>0});
   await ui.refresh();assert.equal(host.children.length,8);
   host.children[1].onclick();assert.deepEqual(shown,[['rain',t('2026-12-28T16:00')]]);assert.equal(view.hidden,false);
   host.children[3].onclick();assert.equal(cleared,1);assert.equal(shown.length,1);
   host.children[3].onclick();assert.equal(view.hidden,true);
  }finally{Date.now=real;}
 });
});
test('on a phone an open day steps to its neighbours, and Back returns to the week',async()=>{
 const entries=[{state:null}];let ui;
 const history={get state(){return entries.at(-1).state;},pushState:s=>entries.push({state:s}),replaceState:s=>{entries.at(-1).state=s;},back(){entries.pop();ui.returned(this.state);}};
 await withGlobals({history,document:{createElement:tag=>new FakeElement(tag),activeElement:null}},async()=>{
  const host=page(),view=page(),picked=[];let cleared=0,maps=0;
  const cards=await import('../site/lib/day-cards.js'),real=Date.now;Date.now=()=>now;
  const header=()=>view.children[0].children,title=()=>header()[3].textContent,alerts=[{id:'f',kind:'alert',name:'Flood Watch',alertTiming:{start:t('2026-12-28T16:00'),end:t('2027-01-02T04:00')}}];
  try{
   ui=createDayCards({moduleAt:async n=>n==='day-cards'?cards:{loadWeek:async()=>[place('Fresno',{rain:{5:10}})]},host,view,openWeek(){},select:id=>picked.push(id),
    context:()=>({alerts,alertsChecked:true,outlook:null}),show(){},clear:()=>cleared++,compact:()=>true,toMap:()=>maps++,schedule:()=>0});
   await ui.refresh();
   host.children[0].onclick();assert.equal(maps,1);assert.equal(header()[1].disabled,true,'nothing before today');
   header()[2].onclick();assert.equal(title(),'Monday, Dec 28');assert.equal(entries.length,2,'stepping adds no history');
   // The alert takes over the screen; Back finds the same day again.
   view.children[1].children[1].children[0].children[0].onclick();assert.deepEqual(picked,['f']);assert.equal(view.hidden,true);
   ui.returned(history.state);assert.equal(view.hidden,false);assert.equal(title(),'Monday, Dec 28');
   header()[0].onclick();assert.equal(view.hidden,true);assert.equal(entries.length,1);assert.equal(cleared,1,'the day takes its map with it');
  }finally{Date.now=real;}
 });
});
