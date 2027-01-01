import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import clipping from 'polygon-clipping';
import {PDFDocument} from 'pdf-lib';
import {publicMapFacts,publicMapSheet,readRain,alertsKey,project,clipRing,SYMBOLS} from '../site/lib/public-map.js';
import {publicMapPdf} from '../command/src/public-map-pdf.ts';
import {exportReviewed} from '../command/src/reviewed-export.ts';

const site=new URL('../site/',import.meta.url),json=async name=>JSON.parse(await readFile(new URL('data/'+name,site)));
const [base,{scars},{zones}]=await Promise.all([json('print-map.json'),json('burn-scars.json'),json('nws-zones.json')]);
const now=Date.parse('2026-12-31T17:00:00Z'),HOUR=3600000,sat=Date.parse('2027-01-02T12:00:00Z'),high=['CAZ326','CAZ327','CAZ328','CAZ329'];
const union=p=>p.length>1?clipping.union(...p.map(x=>[x])):p,measure=(t,size)=>t.length*size*.5;
const alert=(name,ids,what='',more={})=>({id:name+ids,kind:'alert',name,alertZones:ids,alertTiming:{start:now-HOUR,end:sat},alertEvent:{issued:now-5*HOUR},guidance:{what},features:ids.map(id=>({geometry:zones[id].geometry})),...more});
const outlined=(name,ring)=>alert(name,[],'',{ownOutline:true,features:[{geometry:{type:'Polygon',coordinates:[ring]}}]});
const blizzard=alert('Blizzard Warning',high,'Total snow accumulations of 7 to 10 feet above 8,000 feet. Winds gusting as high as 70 mph, mainly above 8,000 feet.');
const flood=alert('Flood Watch',Object.keys(zones).filter(z=>!high.includes(z)));
const facts=(concerns,more={})=>publicMapFacts({concerns,base,union,scars,...more},now);
const lay=(f,more={})=>publicMapSheet({facts:f,words:{headline:f.headline,cards:f.cards,advice:f.advice,prepared:'',approved:'',incident:''},rain:null,base,draft:true,measure,...more});
const said=sheet=>sheet.ops.filter(o=>o.type==='text').map(o=>o.text);
const square=[[[-121,35.8],[-118,35.8],[-118,37.7],[-121,37.7],[-121,35.8]]];
const forecast=(amounts,end='2027-01-03 12:00:00')=>({features:amounts.map(qpf=>({properties:{qpf,issue_time:'2026-12-31 10:19:33',start_time:'2026-12-31 12:00:00',end_time:end},geometry:{type:'Polygon',coordinates:square}}))});

test('today reads in plain words, with the place, the end and the amounts',()=>{
 const f=facts([flood,blizzard]);
 assert.equal(f.headline,'Blizzard in the high Sierra. Flooding possible.');
 assert.deepEqual(f.found.map(k=>[k.name,k.where,k.when,k.reach]),[['Blizzard Warning','the high Sierra','Until 4 AM Saturday',''],['Flood Watch','rest of the county','Until 4 AM Saturday','rest']]);
 assert.equal(f.cards[0].text,'Above 8,000 feet: up to 10 feet of snow, gusts up to 70 mph.');
 assert.deepEqual(f.advice,['Never cross a flooded road.','Near a burn scar, be ready to leave.','Travel in the mountains only in an emergency.']);
});
test('"rest" and "all" of the county are claimed only when they are true',()=>{
 assert.equal(facts([alert('Flood Watch',Object.keys(zones))]).found[0].where,'all of the county');
 const part=facts([blizzard,alert('Flood Watch',['CAZ306','CAZ307'])]).found[1];assert.equal(part.reach,'');assert.equal(part.where,'parts of the Valley');
});
test('a warning with its own outline names the cities inside it',()=>{
 assert.equal(facts([outlined('Flash Flood Warning',[[-120.6,36.3],[-120.2,36.35],[-120.1,36.05],[-120.45,35.95],[-120.6,36.3]])]).found[0].where,'near Coalinga');
});
test('ended alerts are left off, different end times are said, and an unread or unplaced alert is never hidden',()=>{
 assert.equal(facts([{...flood,alertTiming:{start:null,end:now}}]).headline,'No weather alerts right now');
 assert.equal(facts([flood,{...flood,id:'x',alertTiming:{start:now,end:sat+24*HOUR}}]).found[0].when,'Ends 4 AM Saturday to 4 AM Sunday, by area');
 const lost=facts([blizzard],{alertsMissing:true});assert.equal(lost.headline,'NWS alerts could not be checked');assert(said(lay(lost)).join(' ').includes('Do not use this'));
 const bare=facts([{...blizzard,features:[]}]);assert.equal(bare.found[0].reach,'none');assert(said(lay(bare)).includes('Blizzard Warning: the high Sierra'));
});
test('the sheet says DRAFT until cleared, and what it could not load',()=>{
 const f=facts([blizzard,flood]);
 assert(said(lay(f)).includes('DRAFT'));assert(!said(lay(f,{draft:false})).includes('DRAFT'));
 assert(said(lay(f)).includes('Rain forecast not shown'));assert(said(lay(f)).some(t=>t.includes('Prepared by: [EOC to add]')));
 assert(said(lay(f,{rain:readRain(forecast([.5,3]),now)})).includes('3 or more'));
 assert(!said(lay(f)).some(t=>/raised|waze|storm-watch/i.test(t)));
});
test('words that do not fit stop the print',()=>{
 const f=facts([blizzard]),words={headline:'word '.repeat(40),cards:[{name:'',text:'word '.repeat(300)}],advice:[],prepared:'',approved:'',incident:''};
 assert.deepEqual(lay(f,{words}).problems,['The headline is too long. Shorten it.','The words on the right do not fit. Shorten them.']);
 assert.deepEqual(lay(f).problems,[]);
});
test('more than four kinds: the rest are named as not on the map',()=>{
 const f=facts([flood,blizzard,alert('Wind Advisory',['CAZ304']),alert('Dense Fog Advisory',['CAZ306']),alert('Frost Advisory',['CAZ307'])]),text=said(lay(f)).join(' ');
 assert.match(text,new RegExp(`Not on the map: ${f.found[4].name}`));
});
test('a rain forecast that is empty or out of date is refused',()=>{
 assert.throws(()=>readRain({features:[]},now),/nothing/);assert.throws(()=>readRain({error:{code:500}},now),/readable/);assert.throws(()=>readRain(forecast([1],'2026-12-31 12:00:00'),now),/out of date/);
 assert.deepEqual(readRain(forecast([2,.5]),now).areas.map(a=>a.inches),[.5,2]);
});
test('the alerts key changes with a new, updated or ended alert',()=>{
 const key=alertsKey([blizzard],now);assert.equal(alertsKey([{...blizzard}],now),key);
 assert.notEqual(alertsKey([blizzard,flood],now),key);assert.notEqual(alertsKey([{...blizzard,revision:'2'}],now),key);assert.equal(alertsKey([blizzard],sat),'');
});
test('places land where they should, and shapes are cut to the frame',()=>{
 const [lon,lat]=project.back(project([-119.7871,36.7378]));assert(Math.abs(lon+119.7871)<1e-9&&Math.abs(lat-36.7378)<1e-9);
 assert.deepEqual(new Set(clipRing([[-5,-5],[5,-5],[5,5],[-5,5]],[0,0,10,10]).map(String)),new Set(['0,0','5,0','5,5','0,5']));
 assert.deepEqual(clipRing([[20,20],[30,20],[30,30]],[0,0,10,10]),[]);
});
test('every symbol is in the folder, and the PDF is one page at each paper size',async()=>{
 const asset=name=>readFile(new URL('assets/print-map/'+name,site));
 for(const name of [...SYMBOLS,'landslide','relief'])assert.equal((await asset(name+'.png')).readUInt32BE(0),0x89504e47,name);
 const fonts=Object.fromEntries(await Promise.all(['400','600','700','900','600-italic'].map(async w=>[w,await asset(`sans-${w}.ttf`)]))),{ops}=lay(facts([blizzard,flood]));
 for(const paper of [[48,36],[11,8.5]]){
  const pdf=await PDFDocument.load(await publicMapPdf({ops,paper,title:'Map',fonts,images:name=>asset(name+'.png')}));
  assert.equal(pdf.getPageCount(),1);assert.deepEqual(pdf.getPage(0).getSize(),{width:paper[0]*72,height:paper[1]*72});
 }
});
test('a file is saved only when nothing changed while it was made, and from the locked copy',async()=>{
 const run=async during=>{
  const live={alerts:'blizzard',words:'Storm',approved:true,paper:'48x36'},state=()=>JSON.stringify(live),snapshot={state:state(),paper:live.paper},saved=[];
  const kept=await exportReviewed({snapshot,state,save:file=>saved.push(file),make:async locked=>{await null;during(live,snapshot);await null;return locked.paper;}});
  return {kept,saved};
 };
 assert.deepEqual(await run(()=>{}),{kept:true,saved:['48x36']});
 for(const change of [l=>{l.alerts='flood';},l=>{l.words='Other';},l=>{l.approved=false;},l=>{l.paper='letter';}])assert.deepEqual(await run(change),{kept:false,saved:[]});
 assert.deepEqual(await run((_,snapshot)=>{snapshot.paper='letter';}),{kept:true,saved:['48x36']});
 let made=0;assert.equal(await exportReviewed({snapshot:{state:'old'},state:()=>'new',make:async()=>{made++;},save:()=>{}}),false);assert.equal(made,0);
});
