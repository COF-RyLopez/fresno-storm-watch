import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import polygonClipping from 'polygon-clipping';
import {focusCard,focusNext,focusOrder} from '../site/lib/focus-card.js';
import {countyFeatures,areaLayer} from '../site/lib/watch-areas.js';
import {burnScarAreas} from '../site/lib/burn-scar-watch.js';
import {litCircle,litShape} from '../command/src/spotlight-shape.ts';

const now=Date.parse('2026-12-30T18:00:00Z'),HOUR=3600000;
const alert=(name,over={})=>({id:'nws:'+name,kind:'alert',name,features:[{}],alertZones:['CAZ327'],alertTiming:{start:now-HOUR,end:now+5*HOUR},guidance:{what:'Heavy snow expected above 6,000 feet, up to 4 feet.',impacts:'Travel could be very difficult to impossible.'},...over});

test('an alert card gives its source, its times, the NWS words and its forecast',()=>{
 const card=focusCard(alert('Blizzard Warning'),undefined,now);
 assert.deepEqual([card.name,card.source,card.headline,card.forecast,card.gap],['Blizzard Warning','NWS warning','Now until 3 PM','Snow forecast',null]);
 assert.equal(card.text,'Heavy snow expected above 6,000 feet, up to 4 feet. Travel: very difficult to impossible. Where: Kaiser to Rodgers Ridge.');
 assert.equal(focusCard(alert('Flood Watch'),undefined,now).forecast,'Rain forecast');
 assert.equal(focusCard(alert('Extreme Cold Watch'),undefined,now).forecast,null,'no button for a layer Command does not have');
});
test('an alert without its outline, or without guidance, says so in words',()=>{
 assert.match(focusCard(alert('Flood Watch',{mapGap:'No outline.',features:[]}),undefined,now).gap,/^No outline\. Where: Kaiser/);
 assert.match(focusCard(alert('Flood Watch',{mapGap:'Whole forecast zones shown, because.'}),undefined,now).gap,/may cover only part\. Where: Kaiser/);
 assert.equal(focusCard(alert('Flood Watch',{guidance:undefined}),undefined,now).text,'Where: Kaiser to Rodgers Ridge.');
});
test('a burn scar card is our estimate over the official rating, and a failed check is on the card',async()=>{
 const reference=JSON.parse(await readFile(new URL('../site/data/burn-scars.json',import.meta.url))),scar=reference.scars.find(s=>/GARNET/.test(s.fire));
 const warned={kind:'alert',name:'Flash Flood Warning',alertTiming:{end:now+HOUR},features:[{type:'Feature',geometry:scar.outline,properties:{}}]};
 const area=burnScarAreas({reference,forecast:null,alerts:[warned]},now).find(a=>a.key===scar.id),card=focusCard({id:area.id,name:area.name},area,now);
 assert.equal(card.source,'NWS warning');assert.equal(card.headline,'Flash Flood Warning in effect');
 assert.match(card.text,/^Forecast rain over this scar could not be checked\. Balch Camp is downhill\./);
 assert.match(card.strip.note,/could not be read\. Check weather\.gov/);
 assert.equal(area.label,scar.name.replace(' burn scar',''));
});
test('Next walks through areas, then alerts, and comes back round',()=>{
 const order=focusOrder([{id:'a',name:'Garnet'}],[alert('Wind Advisory'),alert('Blizzard Warning'),{id:'r',kind:'river',name:'Kings'}],now);
 assert.deepEqual(order.map(x=>x.name),['Garnet','Blizzard Warning','Wind Advisory']);
 assert.equal(focusNext(order,'a').name,'Blizzard Warning');assert.equal(focusNext(order,'nws:Wind Advisory').name,'Garnet');
 assert.equal(focusNext(order.slice(0,1),'a'),null);
});
test('the county map keeps a gauge past a stage and leaves out the quiet ones and the dams',()=>{
 const gauge=(status,forecast=null)=>({properties:{gaugeDisplay:{status,forecast,thresholds:[{value:5}],trend:{direction:'rising'}}}});
 const [below,over,ahead,road,dam]=[gauge('below',{value:4}),gauge('minor'),gauge('below',{value:6}),{properties:{kind:'road'}},{properties:{kind:'reservoir'}}];
 assert.deepEqual(countyFeatures([below,over,ahead,road,dam]),[over,ahead,road]);
});
test('two places close together keep both names readable: the southern one hangs below',()=>{
 const place=(id,point)=>({id,key:id,name:id,state:'action',reason:'',point,outline:null});
 const {cards}=areaLayer([place('north',[-119.05,36.96]),place('south',[-119.27,36.86]),place('far',[-120.4,36.2])]);
 assert.deepEqual(cards.map(c=>c.properties.below),[false,true,false]);
});
test('zones that share an edge are lit as one, with everything else dark',()=>{
 const box=(x,w=1)=>({type:'Polygon',coordinates:[[[x,0],[x+w,0],[x+w,1],[x,1],[x,0]]]});
 const {shape,mask}=litShape([box(0),box(1),box(5)],polygonClipping.union);
 assert.equal(shape.coordinates.length,2);assert.equal(mask.coordinates[0].length,3,'the world, less two shapes');
 assert.equal(litShape([box(0),box(1)],()=>{throw Error('no');}).shape.coordinates.length,2,'a failed join still lights the alert');
 const ring={type:'Polygon',coordinates:[...box(0,9).coordinates,[[2,.2],[3,.2],[3,.8],[2,.2]]]};
 assert.equal(litShape([ring],null).mask.coordinates.length,2,'a hole in the alert is dark too');
 assert.equal(litShape([],null),null);assert.equal(litCircle([-119,37]).mask.coordinates[0].length,2);
});

test('an alert card shows the snow and wind amounts as large as the words around them',()=>{
 const what='Total snow accumulations of 2 to 4 feet above 6,000 feet and 7 to 10 feet above 8,000 feet. Winds gusting as high as 70 mph, mainly above 8,000 feet.';
 const strip=focusCard(alert('Blizzard Warning',{guidance:{what}}),undefined,now).strip;
 assert.deepEqual(strip,{note:'From the NWS warning. Highest amounts above 8,000 feet',cells:[{label:'Snow',value:'Up to 10 ft',level:2},{label:'Gusts',value:'Up to 70 mph',level:2}]});
 assert.equal(focusCard(alert('Flood Watch'),undefined,now).strip,null);
});
