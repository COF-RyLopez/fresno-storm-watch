import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudReader,createWeatherHover,gustReader,keyReader,placeOn,radarReader,rainReader,snowReader} from '../site/lib/weather-readout.js';
import {RAIN_BANDS} from '../site/lib/rain-presentation.js';
import {gustLegend} from '../site/lib/command-gust.js';
import {CLOUD_SHAPE,layerCentres} from '../site/lib/forecast-cloud-volume.js';

const box=[[-125,42],[-113,42],[-113,32],[-125,32]];
/** A picture of one colour, read without a canvas. */
const paint=(...rgba)=>({decode:async()=>({width:10,height:10}),pixel:()=>rgba});
const fresno=[-119.8,36.75];

test('a point lands on its own Mercator row, and off the picture has no reading',()=>{
 const middle=(Math.atan(Math.sinh((Math.asinh(Math.tan(42*Math.PI/180))+Math.asinh(Math.tan(32*Math.PI/180)))/2)))*180/Math.PI;
 assert.deepEqual(placeOn(box,-119,middle).map(v=>+v.toFixed(6)),[.5,.5]);
 assert.equal(placeOn(box,-126,36),null);assert.equal(placeOn(box,-119,31.9),null);
});
test('rain gives the class in the key; a clear spot is never called dry or zero',async()=>{
 const rain={blob:{},coordinates:box};
 const wet=await rainReader(rain,RAIN_BANDS,'Fri 4 AM – 10 AM',paint(...RAIN_BANDS[2].rgba))(...fresno);
 assert.deepEqual([wet.title,wet.band,wet.color],['0.25–0.5 in of rain',2,RAIN_BANDS[2].color]);
 assert.match(wet.detail,/Fri 4 AM – 10 AM\nWPC forecast/);
 const clear=await rainReader(rain,RAIN_BANDS,'Fri',paint(0,0,0,0))(...fresno);
 assert.equal(clear.title,'No rain mapped here');assert.match(clear.detail,/or no forecast/);assert.equal(clear.band,undefined);
 assert.equal((await rainReader({...rain,blob:null},RAIN_BANDS,'Fri')(...fresno)).title,'No rain mapped here');
 assert.equal(await rainReader(rain,RAIN_BANDS,'Fri',paint(...RAIN_BANDS[2].rgba))(-150,36),null);
});
test('far from California the reading comes from, and names, the coarser model',async()=>{
 const wideBox=[[-180,60],[-85,60],[-85,15],[-180,15]];
 const rain={blob:{},coordinates:box,wide:{blob:{},coordinates:wideBox}},read=rainReader(rain,RAIN_BANDS,'Fri',paint(...RAIN_BANDS[4].rgba));
 assert.match((await read(-150,40)).detail,/GFS/);assert.match((await read(...fresno)).detail,/WPC/);
});
test('gusts read the model cell under the cursor, and a missing cell reads nothing',async()=>{
 const image=gust=>({sample:()=>({gust})});
 const reading=await gustReader(image(33.6),gustLegend,'Fri 4 AM')(...fresno);
 assert.deepEqual([reading.title,reading.band],['Gusts to 34 mph',2]);
 assert.equal((await gustReader(image(80),gustLegend,'')(...fresno)).band,5);
 assert.equal(await gustReader(image(null),gustLegend,'')(...fresno),null);
});
test('snow tells none expected apart from no forecast',async()=>{
 const legend=[{label:'Trace to <0.5',color:'#bdebf7'},{label:'8+',color:'#ff9bdb'}],image={blob:{},coordinates:box};
 const read=(...rgba)=>snowReader(image,legend,'Fri',paint(...rgba))(...fresno);
 assert.deepEqual([(await read(255,155,219,220)).title,(await read(255,155,219,220)).band],['8+ in of new snow',2]);
 assert.equal((await read(55,97,119,80)).title,'No new snow expected');
 assert.equal((await read(0,0,0,0)).title,'No snow forecast for this spot');
});
test('radar gives strength from the service colours; no echo is not proof of dry weather',async()=>{
 const ramp=[{dbz:15,rgb:[0,0,200]},{dbz:42,rgb:[250,0,0]}],legend=['10','20','30','40'].map(value=>({value}));
 const read=(...rgba)=>radarReader({blob:{},coordinates:box},ramp,legend,'Radar 5:20 AM',paint(...rgba))(...fresno);
 assert.deepEqual([(await read(250,0,0,255)).title,(await read(250,0,0,255)).band],['Heavy echo · 42 dBZ',3]);
 assert.match((await read(0,0,200,255)).detail,/May not reach the ground/);
 assert.match((await read(0,0,0,0)).detail,/Not proof that it is dry/);
});
test('a layer painted in its key colours uses the key words',async()=>{
 const clear={title:'No soil estimate here',detail:''},read=(...rgba)=>keyReader({blob:{},coordinates:box},[{label:'Wettest tenth',color:'#2350a8'}],{title:l=>l,detail:'Now',clear},paint(...rgba))(...fresno);
 assert.deepEqual(await read(0x23,0x50,0xa8,255),{title:'Wettest tenth',detail:'Now',color:'#2350a8',band:0});
 assert.equal(await read(0,0,0,0),clear);
});
test('clouds read the column over the point: fog, overcast, rain, clear and outside the model',async()=>{
 const [nz,ny,nx]=CLOUD_SHAPE,volume={shape:CLOUD_SHAPE,bounds3857:[-13525318,4235169,-13103004,4676000],values:new Uint8Array(nz*ny*nx*4)};
 const pack=mass=>Math.round(Math.log(mass/1e-4+1)/12.75*255),fill=(from,to,channel,mass)=>layerCentres().forEach((h,z)=>{
  if(h>=from&&h<to)for(let i=0;i<ny*nx;i++)volume.values[4*(z*ny*nx+i)+channel]=pack(mass);});
 const read=()=>cloudReader(volume,'Fri')(...fresno);
 assert.equal((await read()).title,'Clear sky');
 fill(2000,4000,0,.1);assert.equal((await read()).title,'Cloudy');
 fill(0,4000,1,.2);assert.deepEqual([(await read()).title,(await read()).band],['Cloudy, rain falling',2]);
 volume.values.fill(0);fill(0,200,0,.1);assert.equal((await read()).title,'Fog');
 assert.equal(await cloudReader(volume,'')(-130,36),null);
});
test('a late answer for a spot the cursor left is dropped, a new time answers again, and the key follows',async()=>{
 const shown=[],lit=[],waits=[];let hidden=0;
 const hover=createWeatherHover({show:(text,point,color)=>shown.push([text,point,color]),remove:()=>hidden++});
 hover.set(()=>new Promise(done=>waits.push(done)),r=>lit.push(r?.band??null));
 const first=hover.show('a',1,1),second=hover.show('b',2,2,'Flood Watch');
 waits[1]({title:'1–2 in of rain',detail:'Fri',color:'#111111',band:4});waits[0]({title:'old',detail:'',band:0});await Promise.all([first,second]);
 assert.deepEqual(shown,[['1–2 in of rain\nFri\nFlood Watch','b','#111111']]);assert.deepEqual(lit,[4]);
 hover.set(async()=>({title:'2+ in of rain',detail:'Sat',color:'#222222',band:5}),r=>lit.push(r?.band??null));await new Promise(setImmediate);
 assert.match(shown.at(-1)[0],/^2\+ in of rain\nSat/);assert.equal(lit.at(-1),5);
 hover.hide();assert.equal(lit.at(-1),null);
 hover.set(async()=>null);await hover.show('c',1,1);assert.equal(hidden,1);assert.equal(shown.length,2);
});
