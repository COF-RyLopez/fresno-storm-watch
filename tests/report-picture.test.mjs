import test from 'node:test';
import assert from 'node:assert/strict';
import {closeUp,drawBars,drawLevel,drawWeatherMap,inchText,levelSeries,printRain,scarHours} from '../site/lib/report-picture.js';

const now=Date.parse('2026-12-30T15:00:00Z'),HOUR=3600000;
/** A canvas context that only remembers its words. */
const paper=()=>{const words=[];return {words,ctx:new Proxy({},{get:(t,k)=>k in t?t[k]:k==='fillText'?text=>words.push(text):k==='measureText'?text=>({width:text.length*6}):()=>{},set:(t,k,v)=>{t[k]=v;return true;}})};};
const six=values=>values.map((value,i)=>({start:now+i*6*HOUR,end:now+(i+1)*6*HOUR,value}));

test('bars name the most and when, and a period with no number is said, not drawn as zero',()=>{
 const {ctx,words}=paper(),line=drawBars(ctx,{width:600,height:200,title:'Rain',blocks:six([0,.42,null]),format:inchText});
 assert.equal(line,'Rain. Most: 0.4, Wed 1 PM to Wed 7 PM. 1 of 3 periods have no number.');
 assert.ok(words.includes('0'));assert.ok(words.includes('?'));
 assert.match(drawBars(paper().ctx,{width:600,height:200,title:'Rain',blocks:six([null,null]),format:inchText}),/could not be loaded/);
 assert.match(drawBars(paper().ctx,{width:600,height:200,title:'Rain',blocks:null,format:inchText}),/could not be loaded/);
 assert.match(drawBars(paper().ctx,{width:600,height:200,title:'Rain',blocks:six([0,0]),format:inchText}),/None in this forecast/);
});
test('a close-up holds every place given and is never tighter than about 40 miles',()=>{
 const one=closeUp([[-120,36]]);assert.ok(one[2]-one[0]>.7&&one[3]-one[1]>.5);
 const [w,s,e,n]=closeUp([[-120.5,36.1],[-119.1,36.9]]);assert.ok(w<-120.5&&e>-119.1&&s<36.1&&n>36.9);
});
test('a level chart puts whole steps on its lines and names the stage and the high',()=>{
 const {ctx,words}=paper(),line=drawLevel(ctx,{width:700,height:200,title:'Creek level',units:'ft',stage:{label:'Action stage',value:5},
  observed:[{time:now-2*HOUR,value:2.6},{time:now-HOUR,value:2.6}],forecast:[{time:now+HOUR,value:3},{time:now+51*HOUR,value:7.4}]},now);
 assert.equal(line,'Creek level. Now 2.6 ft. Forecast high 7.4 ft, Fri 10 AM. Action stage 5.0 ft.');
 assert.ok(['4','6'].every(t=>words.includes(t)),words.join());assert.ok(words.includes('Action stage, 5.0 ft'));
 assert.match(drawLevel(paper().ctx,{width:700,height:200,title:'Creek level',units:'ft',stage:null,observed:[],forecast:[]}),/No current readings/);
});
test('a map layer that did not load says so',()=>{
 assert.equal(drawWeatherMap(paper().ctx,{width:300,height:300,kind:'rain',layer:null,county:null}),'Rain forecast: Rain forecast could not be loaded.');
});
test('rain is repainted by the amount in the publisher legend, and class outlines take the class beside them',()=>{
 const legend=[{value:.05,color:'rgb(0,200,0)'},{value:2.5,color:'rgb(200,0,0)'},{value:10,color:'rgb(0,0,200)'}];
 const data=new Uint8ClampedArray([0,200,0,255, 200,0,0,255, 90,90,90,255, 0,0,200,255, 0,0,0,0]);printRain(data,legend);
 assert.equal(data[3],0,'under a tenth is left clear');assert.deepEqual([...data.slice(4,8)],[0x5a,0x9f,0xd0,255]);
 assert.deepEqual([...data.slice(8,12)],[...data.slice(4,8)]);assert.deepEqual([...data.slice(12,15)],[0x2c,0x14,0x54]);assert.equal(data[19],0);
});
test('a gauge is drawn in the units its card shows, and old readings are left out',()=>{
 const gauge={observed:{units:'kcfs',secondaryUnits:'ft',points:[{time:now,value:1,secondary:3}]},forecast:{units:'ft',points:[{time:now+HOUR,value:4}]}};
 const display={units:'ft',current:true,forecast:{value:4},thresholds:[{level:'action',value:5}]};
 assert.deepEqual(levelSeries(gauge,display),{units:'ft',flow:null,observed:[{time:now,value:3}],forecast:[{time:now+HOUR,value:4}],stage:{label:'Action stage',value:5}});
 const old=levelSeries(gauge,{...display,current:false,forecast:null});assert.deepEqual([old.observed,old.forecast],[[],[]]);
 assert.equal(levelSeries(null,display),null);
});
test('burn scar hours start now, and a mismatched forecast is not drawn',()=>{
 const forecast={hourEnds:[-1,1,2].map(h=>new Date(now+h*HOUR).toISOString()),scars:[{id:'a',over:[9,3,0]}]};
 assert.deepEqual(scarHours(forecast,'a',now).map(h=>h.value),[3,0]);assert.equal(scarHours(forecast,'b',now),null);
 forecast.scars[0].over.pop();assert.equal(scarHours(forecast,'a',now),null);
});
