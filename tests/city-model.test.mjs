import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {CITIES,GAPS,citiesFor,cityBriefing,cityConcerns,cityOutlook,cityPostRows,cityRows,citySandbagRow,cityWeather,facebookEmbed,validateCityPosts} from '../site/lib/city-model.js';
import {collectCityPosts,parseRevize,parseRss,stormPost} from '../scripts/collect-city-posts.mjs';
import {SANDBAG_STATES} from '../site/lib/county-sandbag-model.js';
const now=Date.parse('2026-12-30T06:00:00Z'),H=3600000;
const alert=(name,zones,extra={})=>({id:'nws:'+name,kind:'alert',name,alertZones:zones,alertTiming:{start:now-H,end:now+48*H},features:[],...extra});
const all=[...new Set(CITIES.map(c=>c.zone))];
const gauge=(value,time=now+60*H)=>({properties:{id:'river:los-gatos',gaugeId:'LGCC1',gaugeDisplay:{name:'Los Gatos Creek near Coalinga',units:'ft',current:true,value:2.56,thresholds:[{level:'action',value:5,units:'ft'}],forecast:{time,value}}}});
const byName=(o,name)=>o.cities.find(x=>x.city.name===name);
const context=JSON.parse(await readFile(new URL('../site/data/command-context.json',import.meta.url),'utf8'));

test('the fifteen cities match the county outlines, and a Kings County city is left out',()=>{
 assert.equal(CITIES.length,15);
 const outlines=new Map(context.cities.features.map(f=>[f.properties.id,f.properties.name]));
 for(const c of CITIES)assert.equal(outlines.get(c.id),c.name);
 assert.ok(!CITIES.some(c=>c.name==='Avenal'));
});
test('a city stands out only for what the others do not share',()=>{
 const flood=alert('Flood Watch',all),wind=alert('Wind Advisory',['CAZ302','CAZ304','CAZ305']);
 const o=cityOutlook({alerts:[flood,wind],features:[gauge(8.34)]},now);
 assert.deepEqual(o.cities.filter(c=>c.reasons.length).map(c=>c.city.name),['Coalinga','Firebaugh','Huron','Mendota']);
 assert.deepEqual(byName(o,'Coalinga').reasons,['Los Gatos Creek forecast to 8.3 ft','Wind Advisory']);
 assert.deepEqual(byName(o,'Huron').reasons,['Los Gatos Creek forecast to 8.3 ft','Wind Advisory']);
 assert.match(cityBriefing(byName(o,'Huron'),null,now),/near Coalinga, upstream of Huron: forecast to reach 8\.3 ft/);
 assert.deepEqual(byName(o,'Clovis').shared,[flood]);
 assert.equal(citiesFor(flood,o).length,15);assert.deepEqual(citiesFor({id:'river:los-gatos'},o).map(c=>c.name),['Coalinga','Huron']);
 const [list,...cities]=cityConcerns(o,context.cities);
 assert.equal(list.cityIds.length,15);assert.equal(list.cityIds[0],byName(o,'Coalinga').city.id);
 assert.ok(cities.every(c=>!c.review&&c.features.length===1));
});
test('two alerts of one name that together cover every city are still countywide',()=>{
 const o=cityOutlook({alerts:[alert('Flood Watch',all.slice(0,3),{id:'a'}),alert('Flood Watch',all.slice(3),{id:'b'})],features:[]},now);
 assert.ok(o.cities.every(c=>!c.reasons.length&&c.shared.length));
});
test('a creek below its published level, or with none, does not mark a city',()=>{
 assert.deepEqual(byName(cityOutlook({alerts:[],features:[gauge(4.9)]},now),'Coalinga').reasons,[]);
 const bare=gauge(20);bare.properties.gaugeDisplay.thresholds=[];
 assert.deepEqual(byName(cityOutlook({alerts:[],features:[bare]},now),'Coalinga').reasons,[]);
});
test('an old gauge reading is never the current level',()=>{
 const old=gauge(8.34);old.properties.gaugeDisplay.current=false;
 const o=byName(cityOutlook({alerts:[],features:[old]},now),'Coalinga');
 assert.equal(o.creeks[0].now,null);assert.doesNotMatch(cityBriefing(o,null,now),/2\.6/);
});
test('an alert with neither zone nor outline is said, not dropped; a mountain zone alert is not a city alert',()=>{
 const o=byName(cityOutlook({alerts:[alert('Flash Flood Warning',[]),alert('Blizzard Warning',['CAZ327'])],features:[]},now),'Reedley');
 assert.deepEqual(o.unplaced.map(a=>a.name),['Flash Flood Warning']);assert.equal(o.covers.length,0);
 const text=cityBriefing(o,null,now);assert.match(text,/check whether it includes Reedley/);assert.doesNotMatch(text,/No NWS alert covers|Blizzard/);
});
test('a warning outline marks only the cities inside it, and an ended alert marks none',()=>{
 const box={type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[-120.5,36],[-120.2,36],[-120.2,36.3],[-120.5,36.3],[-120.5,36]]]}};
 const at=end=>cityOutlook({alerts:[alert('Flash Flood Warning',['CAC019'],{features:[box],alertTiming:{start:now-H,end}})],features:[]},now).cities.filter(c=>c.own.length).map(c=>c.city.name);
 assert.deepEqual(at(now+H),['Coalinga']);assert.deepEqual(at(now-1),[]);
});
test('a missing check is never quiet',()=>{
 const o=cityOutlook({alerts:[],features:[],gaps:[GAPS.alerts,GAPS.creeks]},now),[list,clovis]=cityConcerns(o,null);
 assert.match(clovis.change,/not checked/);assert.match(list.change,/not checked/);
 assert.ok(cityRows(o.cities[0],null,now).some(r=>r.value==='NWS alerts'&&r.hot));
 const text=cityBriefing(byName(o,'Coalinga'),null,now);
 assert.match(text,/alert check is missing or failed/);assert.match(text,/creek check is missing or failed/);assert.match(text,/Rain: the forecast could not be read/);assert.doesNotMatch(text,/No NWS alert/);
});
test('rain adds six-hour amounts to the storm end; a hole makes the total unavailable',()=>{
 const start=Math.floor(now/(6*H))*6*H,rows=n=>Array.from({length:n},(_,i)=>({start:start+i*6*H,end:start+(i+1)*6*H,value:i===2?25.4:0}));
 const place={issued:now,rows:{rain:rows(8),gust:[{start,end:start+48*H,value:64.37}]}};
 const w=cityWeather(place,start+24*H,now);
 assert.equal(w.rain.total.toFixed(2),'1.00');assert.equal(w.rain.from,start+12*H);assert.equal(w.through,start+24*H);assert.equal(w.gust.mph,40);
 place.rows.rain.splice(1,1);assert.equal(cityWeather(place,start+24*H,now).rain,null);
});
test('sandbags: only active County sites with an address in that city',()=>{
 const site=(id,address,state='active')=>({id,kind:'sandbag',name:id+' · sandbag site',change:SANDBAG_STATES[state],details:[address]});
 const rows=[site('a','1 Main St · Coalinga CA 93210'),site('b','2 Main St · Coalinga CA','inactive'),site('c','3 Fresno St · Selma CA 93662')],c=name=>CITIES.find(x=>x.name===name);
 assert.equal(citySandbagRow(c('Coalinga'),rows)[0].value,'a');assert.deepEqual(citySandbagRow(c('Fresno'),rows),[]);
 assert.equal(citySandbagRow(c('Kerman'),rows)[0].value,'City page');
});
test('Facebook boxes only for pages that showed posts signed out',()=>{
 assert.equal(CITIES.filter(facebookEmbed).length,7);assert.equal(facebookEmbed(CITIES.find(c=>c.name==='Fresno')),null);
});

const rss=(...items)=>`<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${items.map(([t,l,d])=>`<item><title>${t}</title><link>${l}</link><pubDate>${d}</pubDate></item>`).join('')}</channel></rss>`;
const day='Tue, 29 Dec 2026 10:00:00 -0800';
test('feed titles are plain text and links stay on the city site',()=>{
 const [a,b]=parseRss(rss(['<![CDATA[Sandbags &amp; <b>storm</b>]]>','http://www.coalinga.com/a',day],['&lt;img src=x onerror=1&gt;Flood','https://evil.example/x',day]),'https://www.coalinga.com/',now);
 assert.deepEqual([a.title,a.url],['Sandbags & storm','https://www.coalinga.com/a']);
 assert.deepEqual([b.title,b.url],['Flood','https://www.coalinga.com/']);
 assert.throws(()=>parseRss('<html><meta http-equiv="refresh"></html>','https://www.coalinga.com/',now));
 assert.throws(()=>parseRevize('<html></html>','https://www.clovisca.gov/',now));
});
test('a news list gives the date and the linked headline',()=>{
 const [p]=parseRevize('<div class="news-date">Dec 17, 2026</div><a href="news_detail_T5_R423.php"><h3 class="news-title">Storm prep</h3></a>','https://www.clovisca.gov/',now);
 assert.deepEqual(p,{title:'Storm prep',url:'https://www.clovisca.gov/news_detail_T5_R423.php',time:'2026-12-17T20:00:00.000Z'});
});
test('storm words, not every notice',()=>{
 for(const t of ['Sandbags available','Warming Center open','Road closed at 5th','Winter Storm Update'])assert.ok(stormPost(t),t);
 for(const t of ['City Council Meeting','Window replacement program','Animal shelter hours','Train station art'])assert.ok(!stormPost(t),t);
});
test('a failed city keeps its last items and says so; a fresh one is not asked again; blocked cities never are',async()=>{
 const asked=[],serve=ok=>async url=>{asked.push(url);return ok(url)?new Response(url.includes('newslist')?'<div class="news-date">Dec 29, 2026</div><h3 class="news-title">Sandbags</h3>':rss(['Flood notice',new URL(url).origin+'/x',day])):new Response('no',{status:403});};
 const first=await collectCityPosts({fetchImpl:serve(()=>true),now});
 assert.ok(first.cities.every(c=>!c.error&&c.posts.length===1));
 assert.ok(!asked.some(u=>/reedley|fowler|mendota|facebook/.test(u)));
 asked.length=0;await collectCityPosts({previous:first,fetchImpl:serve(()=>true),now:now+15*60000});assert.equal(asked.length,0);
 const later=now+3*H,second=await collectCityPosts({previous:first,fetchImpl:serve(u=>!u.includes('coalinga')),now:later}),coalinga=CITIES.find(c=>c.name==='Coalinga'),s=second.cities.find(c=>c.id===coalinga.id);
 assert.equal(s.error,'City site HTTP 403');assert.equal(s.checked,first.generatedAt);assert.equal(s.alerts.length,1);
 assert.match(cityPostRows(coalinga,second,later)[0].note,/^Last checked/);
});
test('an empty alert page says nothing posted, never all clear; unread cities say so',()=>{
 const c=name=>CITIES.find(x=>x.name===name),snap={schemaVersion:1,generatedAt:new Date(now).toISOString(),cities:[{id:c('Kerman').id,checked:new Date(now).toISOString(),error:null,alerts:[],posts:[]}]};
 validateCityPosts(snap,now);
 assert.equal(cityPostRows(c('Kerman'),snap,now)[0].value,'Nothing posted');
 assert.match(cityPostRows(c('Reedley'),snap,now)[0].note,/does not read/);assert.equal(cityPostRows(c('Kerman'),null,now)[0].note,'Not checked yet');
 snap.cities[0].posts=[{title:'x',url:'https://evil.example/',time:null}];assert.throws(()=>validateCityPosts(snap,now));
});

// Ryan's report, 2026-12-30: a warning over the edge of Fresno that misses its forecast point was left out, and the briefing said no alert covered the city.
const cities=context.cities,box=(w,s,e,n)=>[[w,s],[e,s],[e,n],[w,n],[w,s]];
const warning=(rings,extra={})=>alert('Flash Flood Warning',['CAC019'],{ownOutline:true,features:[{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:rings}}],...extra});
const outlookFor=alerts=>cityOutlook({alerts,features:[],outlines:cities},now);
const edge=warning([box(-119.95,36.68,-119.91,36.72)]);
test('a warning over the edge of Fresno that misses its forecast point reaches the panel, the affected list and the copied text',()=>{
 const fresno=CITIES.find(c=>c.name==='Fresno');assert.ok(!(fresno.at[0]<-119.91&&fresno.at[1]<36.72));
 const all=outlookFor([edge]),o=byName(all,'Fresno');
 assert.deepEqual(o.covers,[edge]);assert.deepEqual(o.reasons,['Flash Flood Warning']);
 assert.match(cityRows(o,null,now).find(r=>r.value==='Flash Flood Warning').note,/Its mapped area covers part of Fresno$/);
 assert.deepEqual(citiesFor(edge,all).map(c=>c.name),['Fresno']);
 const text=cityBriefing(o,null,now);assert.match(text,/Flash Flood Warning: .*covers part of Fresno\./);assert.doesNotMatch(text,/No NWS alert/);
 const [list,...rows]=cityConcerns(all,cities);assert.equal(list.cityIds[0],fresno.id);assert.match(rows.find(r=>r.id===fresno.id).change,/Flash Flood Warning/);
 assert.match(cityBriefing(byName(all,'Clovis'),null,now),/No NWS alert covers/);
});
test('a warning inside a city, around it, or in one of several shapes all count',()=>{
 const inside=outlookFor([warning([box(-119.80,36.75,-119.79,36.76)])]);assert.equal(byName(inside,'Fresno').coverage['nws:Flash Flood Warning'].part,'part');
 const round=outlookFor([warning([box(-120.2,36.4,-119.2,37.1)])]);assert.equal(byName(round,'Fresno').coverage['nws:Flash Flood Warning'].part,'all');
 const two=warning([box(-121,36,-120.9,36.1)]);two.features.push(edge.features[0]);assert.deepEqual(citiesFor(two,outlookFor([two])).map(c=>c.name),['Fresno']);
});
test('a storm alert that also names forecast zones goes by its own shape when NWS drew one, and by zones when it did not',()=>{
 const drawn={...edge,name:'Special Weather Statement',alertZones:['CAZ306','CAZ307']};
 assert.deepEqual(citiesFor(drawn,outlookFor([drawn])).map(c=>c.name),['Fresno']);
 const sent={...drawn,ownOutline:false},o=outlookFor([sent]);assert.ok(citiesFor(sent,o).some(c=>c.name==='Clovis'));
 assert.match(cityBriefing(byName(o,'Clovis'),null,now),/Approximate, by forecast zone\./);
});
test('a zone alert reaches a city through any zone that holds a piece of it, and says so',()=>{
 const o=outlookFor([alert('Wind Advisory',['CAZ306','CAZ302'])]),fresno=byName(o,'Fresno');
 assert.deepEqual(fresno.reasons,['Wind Advisory']);assert.match(cityBriefing(fresno,null,now),/Approximate, by forecast zone: a small part of Fresno\./);
 const only=byName(outlookFor([alert('Wind Advisory',['CAZ302'])]),'Fresno');
 assert.deepEqual(only.reasons,[]);assert.match(cityBriefing(only,null,now),/only the edge of Fresno/);assert.doesNotMatch(cityBriefing(only,null,now),/No NWS alert/);
 assert.match(cityConcerns(outlookFor([alert('Wind Advisory',['CAZ302'])]),cities).find(c=>c.name==='Fresno').change,/at the edge only/);
});
test('the zone pieces match the city and NWS zone maps',async()=>{
 const {default:clip}=await import('polygon-clipping'),{zones}=JSON.parse(await readFile(new URL('../site/data/nws-zones.json',import.meta.url),'utf8'));
 const parts=g=>g.type==='Polygon'?[g.coordinates]:g.coordinates,size=m=>Math.abs(m.flat(1).reduce((s,r)=>{for(let i=1;i<r.length;i++)s+=(r[i-1][0]*r[i][1]-r[i][0]*r[i-1][1])/2;return s;},0));
 for(const c of CITIES){
  const land=parts(cities.features.find(f=>f.properties.id===c.id).geometry),found={};
  for(const [id,z] of Object.entries(zones)){const share=size(clip.intersection(land,parts(z.geometry)))/size(land);if(share>.0005&&id!==c.zone)found[id]=share;}
  assert.deepEqual(Object.keys(found).sort(),Object.keys(c.also).sort(),c.name);
  for(const [id,share] of Object.entries(found))assert.ok(Math.abs(share-c.also[id])<.002,`${c.name} ${id} ${share}`);
 }
});
test('an alert that cannot be placed is named and never read as none',()=>{
 const broken=warning([[[-119.9,36.7],[-119.9,36.7],[-119.9,36.7],[-119.9,36.7]]]);
 const early=cityOutlook({alerts:[warning([box(-119.95,36.68,-119.91,36.72)])],features:[]},now),renumbered=outlookFor([alert('Flood Warning',['CAZ999'])]);
 for(const o of [outlookFor([broken]),early,renumbered]){
  const fresno=byName(o,'Fresno');assert.equal(fresno.unplaced.length,1);assert.doesNotMatch(cityBriefing(fresno,null,now),/No NWS alert/);
  assert.match(cityConcerns(o,cities)[0].change,/Area not known yet/);
 }
});
