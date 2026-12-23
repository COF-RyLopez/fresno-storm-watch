import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {LOCAL,WIDE_VIEW,createWideWeather,gustPaint,imagePlan,localWeight,paintWide,rainPaint,rainPeriods,validateGfsWide} from '../site/lib/gfs-wide.js';

const HOUR=3600000,run=Date.parse('2026-12-23T12:00:00Z'),now=run+5*HOUR,hash='a'.repeat(64);
const grid={west:-180,north:60,step:.25,width:381,height:181,windStride:2};
const rain=lead=>({kind:'rain',lead,start:new Date(run+(lead-6)*HOUR).toISOString(),valid:new Date(run+lead*HOUR).toISOString(),file:`2026122312-rain-f${String(lead).padStart(3,'0')}-aaaaaaaaaaaa.gz`,sha256:hash});
const manifest=(over={})=>({version:1,run:new Date(run).toISOString(),grid,frames:[6,12,18,24].map(rain),...over});

test('an old, future or changed GFS run is refused',()=>{
 assert.equal(validateGfsWide(manifest(),now).grid.width,381);
 assert.throws(()=>validateGfsWide(manifest(),run+25*HOUR),/old/);
 assert.throws(()=>validateGfsWide(manifest(),run-2*HOUR),/old/);
 assert.throws(()=>validateGfsWide(manifest({grid:{...grid,windStride:3}}),now),/grid/);
 assert.throws(()=>validateGfsWide(manifest({frames:[{...rain(6),valid:rain(12).valid}]}),now),/inconsistent/);
 assert.throws(()=>validateGfsWide(manifest({frames:[{...rain(6),file:'../latest.json'}]}),now),/inconsistent/);
});

test('a rain period is matched exactly or not at all',()=>{
 const m=manifest(),at=h=>run+h*HOUR;
 assert.deepEqual(rainPeriods(m,at(6),at(12)).map(f=>f.lead),[12]);
 assert.deepEqual(rainPeriods(m,at(0),at(24)).map(f=>f.lead),[6,12,18,24]);
 assert.equal(rainPeriods(m,at(3),at(9)),null,'no neighbouring period stands in');
 assert.equal(rainPeriods(m,at(18),at(30)),null,'a missing part is not treated as dry');
});

test('the local forecast stands alone over Fresno and GFS alone beyond its area',()=>{
 for(const area of Object.values(LOCAL)){
  assert.equal(localWeight(-119.8,36.7,area),1);
  assert.equal(localWeight(-140,40,area),0);
  assert.equal(localWeight(-95,39,area),0);
 }
});

test('each cell is drawn at its own place, faded at the outer edge, and dry stays clear',()=>{
 const values=new Float64Array(grid.width*grid.height),cell=(lon,lat)=>Math.round((60-lat)/.25)*grid.width+Math.round((lon+180)/.25);
 for(const [lon,lat] of [[-145,40],[-119.75,36.75],[-94.5,39]])for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)values[cell(lon+dx*.25,lat+dy*.25)]=1.2;
 const plan=imagePlan(grid),out=paintWide(values,grid,LOCAL.rain,rainPaint,plan);
 const alpha=(lon,lat)=>{const near=(list,v)=>list.reduce((best,x,i)=>Math.abs(x-v)<Math.abs(list[best]-v)?i:best,0);return out[4*(near(plan.lats,lat)*plan.width+near(plan.lons,lon))+3];};
 const full=rainPaint(1.2)[3];
 assert.equal(alpha(-145,40),full,'Pacific storm');
 assert.equal(alpha(-94.5,39),full,'Midwest');
 assert.equal(alpha(-119.75,36.75),0,'the detailed local map is not overdrawn');
 assert.equal(alpha(-150,30),0,'dry');
 const wet=paintWide(new Float64Array(values.length).fill(1.2),grid,LOCAL.rain,rainPaint,plan);
 assert(wet[3]<8&&wet[4*(plan.width*(plan.height>>1))+3]<8,'no hard line where the data ends');
});

test('colours follow the local classes',()=>{
 assert.equal(rainPaint(.009),null);assert(rainPaint(.01));assert.notDeepEqual(rainPaint(.3),rainPaint(1.2));
 assert.notDeepEqual(gustPaint(20),gustPaint(50));
});

test('a missing, mismatched or corrupt GFS file leaves the local rain exactly as it was',async()=>{
 const image={blob:null,cycle:{start:run+6*HOUR,end:run+12*HOUR}},body=gzipSync(Buffer.alloc(grid.width*grid.height*2));
 const respond=(m,file)=>async url=>String(url).endsWith('latest.json')?Response.json(m):file();
 const load=(m,file=()=>new Response(body))=>createWideWeather({fetchImpl:respond(m,file),now:()=>now,root:'https://example.test/gfs/'}).rain(image);
 assert.equal(await load(manifest()),image,'checksum does not match');
 assert.equal(await load(manifest({frames:[]})),image,'period not published');
 assert.equal(await load(manifest(),()=>new Response('',{status:404})),image,'file missing');
 assert.notEqual(createHash('sha256').update(body).digest('hex'),hash);
});

test('the backdrop covers the wide view and stays small',()=>{
 const text=readFileSync(new URL('../site/data/wide-backdrop.json',import.meta.url),'utf8'),{bounds:[w,s,e,n],land,states}=JSON.parse(text);
 assert(w<=WIDE_VIEW[0]&&s<=WIDE_VIEW[1]&&e>=WIDE_VIEW[2]&&n>=WIDE_VIEW[3]);
 assert(text.length<80000&&land.length>50&&states.length>30);
 for(const ring of land)assert.deepEqual(ring[0],ring.at(-1),'closed coast');
});
