import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {PDFDocument,PDFName} from 'pdf-lib';
import {CITIES,GAPS,cityOutlook} from '../site/lib/city-model.js';
import {QUESTIONS,citySheet,citySightings,loadMeasuredRain,measuredRain,sheetFile} from '../site/lib/city-sheet.js';
import {cityPdf,plain} from '../command/src/city-pdf.ts';
const now=Date.parse('2026-12-30T15:00:00Z'),H=3600000;
const context=JSON.parse(await readFile(new URL('../site/data/command-context.json',import.meta.url),'utf8'));
const at=(id,kind,point,extra={})=>({id,kind,name:id,change:'',time:now-H,quality:'',review:false,features:[{type:'Feature',properties:{},geometry:{type:'Point',coordinates:point}}],...extra});
const coalinga=[-120.3602,36.1397],fresno=[-119.7871,36.7378];
const alert=(name,extra={})=>({id:'nws:'+name,kind:'alert',name,alertZones:['CAZ304'],alertTiming:{start:now-H,end:now+48*H},features:[],...extra});
const gauge=(over={})=>({properties:{id:'river:los-gatos',gaugeId:'LGCC1',gaugeDisplay:{name:'Los Gatos Creek near Coalinga',units:'ft',current:true,value:2.6,thresholds:[{level:'action',value:5,units:'ft'}],forecast:{time:now+50*H,value:7.4},...over}}});
const feeds=(over={})=>({mapContext:{cities:context.cities},errors:{},checked:{'County roads':now,'River & reservoir evidence':now},power:{error:null,feeds:{}},concerns:[],
 reference:[at('calls','call',fresno,{features:[]}),at('waze','waze',fresno,{features:[]})],...over});
const grid={wkid:4326,width:101,height:80,x0:-121.25,y0:38.12,dx:.03,dy:-.03};
const last=Date.parse('2026-12-30T14:00:00Z');
const manifest={schemaVersion:1,product:'noaa-mrms-conus-analysis-hourly',license:'CC-BY-4.0',attribution:'NOAA',hourlyUnits:'in/h',totalUnits:'in',total:'total-24h.json',generatedAt:new Date(now-5*60000).toISOString(),grid,
 frames:Array.from({length:24},(_,i)=>{const valid=new Date(last-(23-i)*H).toISOString().replace('.000','');return {valid,file:`mrms-${valid.replace(/[-:]/g,'')}.json`};})};
const rain=(fill=0)=>({manifest,total:{schemaVersion:1,valid:manifest.frames.at(-1).valid,hours:24,width:101,height:80,rain:Array(8080).fill(fill)}});
const outlook=(name,input={})=>cityOutlook({alerts:[],features:[],...input},now).cities.find(o=>o.city.name===name);
const weather={through:now+61*H,rain:{total:2,from:now+45*H,to:now+51*H,peak:.8},gust:{mph:38,from:now+3*H,to:now+9*H}};
const sheet=(name,over={})=>citySheet({outlook:outlook(name,over.input),weather,feeds:feeds(),rain:rain(.12),href:'https://example.org/command/?code=secret#/watch?place=x',...over},now);

test('only what falls inside the city is on its sheet',()=>{
 const f=feeds();
 f.reference.push(at('waze:1','waze',coalinga,{name:'Flooding · Madison St',change:'Flooding'}),at('waze:2','waze',fresno,{name:'Flooding · Olive Ave',change:'Flooding'}),
  at('waze:3','waze',coalinga,{name:'Slow',change:'Large · 9 min delay'}),at('call:chp:1','call',coalinga,{change:'Flooding · active'}),at('call:fire:2','call',coalinga,{change:'Road closed',time:now-30*H}),
  at('sensor:1','sensor',coalinga,{name:'Phelps Ave',change:'1.2 ft · County alert at 4 ft',quality:'Automatic reading'}),at('sensor:2','sensor',coalinga,{change:'Not current',quality:'Old reading'}));
 f.concerns.push(at('power:1','power',coalinga,{utilityUpdate:{publisher:'PG&E',customers:57}}),at('road:1','road',coalinga,{name:'Jayne Ave',review:true}),at('road:2','road',coalinga,{name:'Old',review:false}));
 const {rows,clear,missing}=citySightings({outlook:outlook('Coalinga',{features:[gauge()]}),feeds:f,rain:rain(.12)},now),of=label=>rows.filter(r=>r.label===label);
 assert.equal(of('Rain so far')[0].value,'0.1 in');assert.equal(of('Creek now')[0].value,'2.6 ft');
 assert.equal(of('Waze')[0].value,'1 report');assert.match(of('Waze')[0].note,/Madison St.*not confirmed/);
 assert.equal(of('Storm calls')[0].value,'1 call');assert.equal(of('Creek sensor').length,1);
 assert.match(of('Power')[0].note,/57 customers.*PG&E/);assert.match(of('Roads')[0].note,/^Jayne Ave\./);
 assert.deepEqual([clear,missing],[[],[]]);
 assert.deepEqual(citySightings({outlook:outlook('Clovis'),feeds:f,rain:rain()},now).clear,['power outages','storm calls','Waze reports','County road records']);
});
test('a failed, old or missing source is named and never counts as nothing found',()=>{
 const f=feeds({errors:{'County roads':'down','Waze reports':'down'},power:{error:'old',feeds:{}},reference:[at('calls','call',fresno,{features:[],time:now-3*H}),at('waze','waze',fresno,{features:[]})]});
 const seen=citySightings({outlook:outlook('Coalinga',{gaps:[GAPS.creeks]}),feeds:f,rain:null},now);
 assert.deepEqual(seen.clear,[]);assert.deepEqual(seen.rows,[]);
 assert.deepEqual(seen.missing,['measured rain','creek levels','power outages','storm calls','Waze reports','County road records']);
 assert.deepEqual(citySightings({outlook:outlook('Clovis'),feeds:feeds({mapContext:null}),rain:rain()},now).clear,[]);
 const text=JSON.stringify(sheet('Coalinga',{feeds:f,rain:null}));assert.match(text,/Could not be checked: measured rain/);assert.doesNotMatch(text,/Nothing found/);
});
test('measured rain: no coverage and an old field are unknown, not zero',async()=>{
 assert.equal(measuredRain(coalinga,rain(null),now),null);assert.equal(measuredRain(coalinga,rain(1),now+5*H),null);assert.equal(measuredRain([-130,36],rain(1),now),null);
 assert.equal(measuredRain(coalinga,rain(0),now).inches,0);
 const one=rain(0);one.total.rain[Math.round((36.1397-38.12)/-.03)*101+Math.round((-120.3602+121.25)/.03)]=1.5;
 assert.equal(measuredRain(coalinga,one,now).inches,1.5);assert.equal(measuredRain(fresno,one,now).inches,0);
 await assert.rejects(loadMeasuredRain(undefined,async()=>({ok:false,status:404})));
});
test('what to watch keeps the panel numbers, each alert once, and areas that name the city',()=>{
 const area={id:'river:kings-lower',name:'Pine Flat Lake',headline:'In its flood space.',who:{cities:[{name:'Coalinga'}]}},own={...area,id:'river:los-gatos'};
 const s=sheet('Coalinga',{input:{alerts:[alert('Wind Advisory')],features:[gauge()]},areas:[area,own]});
 assert.deepEqual(s.ahead.map(r=>`${r.label}: ${r.value}`),['Creek: 7.4 ft','Nearby: Pine Flat Lake','NWS alert: Wind Advisory','Rain: 2.0 in','Gusts: 38 mph']);
 assert.equal(sheet('Clovis').ahead[0].value,'None for this city now');
 const unknown=sheet('Clovis',{input:{gaps:[GAPS.alerts]},weather:null}).ahead.map(r=>r.value);assert.deepEqual(unknown,['Not available','NWS alerts']);
});
test('the link opens the city and carries nothing else from the page address',()=>{
 const s=sheet('Coalinga',{office:{name:'Fresno County OES',phone:'(559) 600-0000'}});
 assert.equal(s.link,'https://example.org/command/#/watch?place=city%3A0614274');assert.equal(s.asOf,'As of Wed, Dec 30, 7:00 AM Pacific');
 assert.match(s.closing[0],/call Fresno County OES at \(559\) 600-0000\./);assert.equal(sheetFile('San Joaquin',now),'san-joaquin-storm-status-2026-12-30-0700.pdf');
});
test('the PDF has one page a city, boxes that keep an answer, and room on a very busy day',async()=>{
 const busy=sheet('Coalinga',{input:{alerts:Array.from({length:12},(_,i)=>alert('Severe Thunderstorm Warning '+i)),features:[gauge()]}});
 const pdf=await PDFDocument.load(await cityPdf([busy,...CITIES.slice(2).map(c=>sheet(c.name))])),form=pdf.getForm();
 assert.equal(pdf.getPageCount(),14);
 const each=QUESTIONS.reduce((n,q)=>n+(q.kind==='many'?q.options.length:1),0);assert.equal(form.getFields().length,14*each);
 for(const field of form.getFields())for(const w of field.acroField.getWidgets()){const r=w.getRectangle();assert.ok(r.y>50&&r.x>=40&&r.x+r.width<=572,field.getName());}
 form.getRadioGroup('city-0614274.status').select('Need help');form.getTextField('city-0614274.worst').setText('Madison St');form.getCheckBox('city-0614274.happening.1').check();
 const back=(await PDFDocument.load(await pdf.save())).getForm();
 assert.equal(back.getRadioGroup('city-0614274.status').getSelected(),'Need help');assert.equal(back.getTextField('city-0614274.worst').getText(),'Madison St');assert.equal(back.getRadioGroup('city-0627000.status').getSelected(),undefined);
});
test('pictures sit above the questions, and give way before anything is cut',async()=>{
 const jpeg='data:image/jpeg;base64,'+'/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
 const strip=[{x:0,width:196,height:126,jpeg},{x:208,width:324,height:126,jpeg}],full=sheet('Coalinga',{input:{alerts:Array.from({length:14},(_,i)=>alert('Severe Thunderstorm Warning '+i)),features:[gauge()]}});
 const pdf=await PDFDocument.load(await cityPdf([sheet('Clovis'),full],[strip,strip]));
 const images=pdf.getPages().map(p=>p.node.Resources()?.lookup(PDFName.of('XObject'))?.keys().filter(k=>/Image/.test(k.toString())).length??0);
 assert.deepEqual(images,[2,0]);
 for(const f of pdf.getForm().getFields())for(const w of f.acroField.getWidgets())assert.ok(w.getRectangle().y>50,f.getName());
});
test('text the PDF fonts cannot hold is swapped, never thrown',async()=>{
 assert.equal(plain('Rain ≥ 1 in → “San José” 雨'),'Rain at least  1 in to “San José” ?');
 const s=sheet('Coalinga');s.now.push({label:'Waze',value:'雨 🌊',note:'line\nbreak\u202f'});await cityPdf([s]);
});

test('the PDF names a warning over the edge of a city, for one city and for all fifteen, and one that cannot be placed',async()=>{
 const ring=[[-119.95,36.68],[-119.91,36.68],[-119.91,36.72],[-119.95,36.72],[-119.95,36.68]],shape=r=>[{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[r]}}];
 const edge=alert('Flash Flood Warning',{alertZones:['CAC019'],ownOutline:true,features:shape(ring)}),lost=alert('Flash Flood Warning',{id:'nws:lost',alertZones:['CAC019']});
 const ahead=(name,alerts)=>sheet(name,{input:{alerts,outlines:context.cities}}).ahead.filter(r=>r.label==='NWS alert');
 assert.match(ahead('Fresno',[edge])[0].note,/covers part of Fresno$/);
 for(const c of CITIES)assert.equal(ahead(c.name,[edge])[0].value,c.name==='Fresno'?'Flash Flood Warning':'None for this city now',c.name);
 assert.match(ahead('Fresno',[edge,lost])[1].note,/may or may not include Fresno/);assert.equal(ahead('Clovis',[lost])[0].value,'Flash Flood Warning');
 assert.equal((await PDFDocument.load(await cityPdf(CITIES.map(c=>sheet(c.name,{input:{alerts:[edge],outlines:context.cities}}))))).getPageCount(),15);
});
