import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {collectCreekRanges,rated,runPeaks,summarize,unzipOne} from '../scripts/collect-creek-ranges.mjs';
import {RANGE_CREEKS,RANGE_MAX_AGE,currentRanges,forecastPeak,rangeRow,validateCreekRanges} from '../site/lib/creek-range-model.js';
import {assessGauge,normalizeGauge} from '../site/lib/river-model.js';
import {gaugeDisplay,gaugeFace} from '../site/lib/command-gauge.js';
import {evaluateAreas} from '../site/lib/planning-model.js';

const HOUR=3_600_000,cycle=Date.UTC(2026,11,29,12),now=cycle+8*HOUR;
const zip=text=>{
 const body=deflateRawSync(Buffer.from(text)),name=Buffer.from('a.csv'),local=Buffer.alloc(30),dir=Buffer.alloc(46),end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(8,8);local.writeUInt16LE(name.length,26);
 dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(8,10);dir.writeUInt32LE(body.length,20);dir.writeUInt16LE(name.length,28);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,10);end.writeUInt32LE(30+name.length+body.length,16);
 return Buffer.concat([local,name,body,dir,name,end]);
};
/** Run k of every creek peaks at k/10 kcfs, 24 hours in; day 6 holds a larger flow that must not count. */
const csv=ids=>{
 const columns=ids.flatMap(id=>Array.from({length:40},(_,k)=>[id,(k+1)/10])),rows=[];
 for(let h=0;h<=150;h++)rows.push([new Date(cycle+h*HOUR).toISOString().slice(0,19).replace('T',' '),...columns.map(([,v])=>h===24?v:h===140?99:0.01)].join(','));
 return [['GMT',...columns.map(c=>c[0])].join(','),['',...columns.map(()=>'QINE')].join(','),...rows].join('\n')+'\n';
};
const group=g=>RANGE_CREEKS.filter(c=>c.group===g).map(c=>c.id);
const rating={stageUnits:'ft',flowUnits:'cfs',data:[{stage:1,flow:0},{stage:5,flow:2000},{stage:7,flow:3500}]};
const server=(over={})=>{
 const calls=[];
 return {calls,fetchImpl:async(url,init={})=>{
  calls.push(`${init.method??'GET'} ${url}`);
  if(over.fail?.(url,init))return new Response('secret detail',{status:500});
  if(url.includes('cnrfc')){
   const m=url.match(/(\d{10})_(\w+)_hefs/);
   if(m[1]!=='2026122912')return new Response('',{status:404});
   return new Response(init.method==='HEAD'?null:zip(csv(group(m[2]))),{headers:{'last-modified':'x'}});
  }
  if(url.includes('/ratings'))return Response.json(rating);
  return Response.json({flood:{stageUnits:'ft',categories:url.includes('LGCC1')?{action:{stage:5}}:{action:{stage:-9999}}}});
 }};
};

test('a new run is read once, then left alone until CNRFC changes it',async()=>{
 const s=server(),first=await collectCreekRanges({fetchImpl:s.fetchImpl,now});
 assert.equal(first.error,null);assert.equal(first.points.length,RANGE_CREEKS.length);
 const p=first.points.find(p=>p.id==='LGCC1');
 assert.deepEqual(p.flow,{half:2100,quarter:3100,tenth:3700,highest:4000},'day six is outside the window');
 assert.equal(p.stage.half,5.13);assert.equal(p.stage.tenth,null,'above the rating table there is no height');
 assert.deepEqual(p.action,{stage:5,runs:21});assert.equal(first.points.find(p=>p.id==='WARC1').action,null);
 assert.equal(p.peak.from,cycle+24*HOUR);
 s.calls.length=0;const again=await collectCreekRanges({previous:first,fetchImpl:s.fetchImpl,now:now+HOUR});
 assert.deepEqual(again.points,first.points);assert(s.calls.every(c=>c.startsWith('HEAD')));
});
test('a failure keeps the last good runs and never repeats the server reply',async()=>{
 const first=await collectCreekRanges({fetchImpl:server().fetchImpl,now});
 const s=server({fail:url=>url.includes('Tulare')}),next=await collectCreekRanges({previous:first,fetchImpl:s.fetchImpl,now});
 assert.equal(next.error,'CNRFC HTTP 500');assert.equal(next.points.length,RANGE_CREEKS.length);
 const unrated=await collectCreekRanges({fetchImpl:server({fail:url=>url.includes('/ratings')}).fetchImpl,now});
 assert.equal(unrated.error,null);assert(unrated.points.every(p=>p.stage.half===null));
 const retried=server();await collectCreekRanges({previous:unrated,fetchImpl:retried.fetchImpl,now});
 assert(retried.calls.some(c=>c.includes('/ratings')),'heights are tried again');
});
test('damaged or changed files are refused',()=>{
 assert.throws(()=>unzipOne(Buffer.from('<html>not found</html>'.repeat(4))),/readable zip/);
 assert.equal(unzipOne(zip('hello')).toString(),'hello');
 const good=csv(['PNEC1']);
 assert.throws(()=>runPeaks(good.replaceAll('QINE','STG'),['PNEC1'],cycle),/layout/);
 assert.throws(()=>runPeaks(good,['MLPC1'],cycle),/layout/);
 assert.throws(()=>runPeaks(good.split('\n').slice(0,40).join('\n'),['PNEC1'],cycle),/layout/,'a file cut short');
 assert.throws(()=>runPeaks(good.replace(',0.01',',-999'),['PNEC1'],cycle),/layout/);
});
test('rating heights are interpolated and never guessed past the table',()=>{
 assert.equal(rated(rating.data,1000,'flow','stage'),3);assert.equal(rated(rating.data,9000,'flow','stage'),null);
 assert.equal(rated([{flow:100,stage:2},{flow:200,stage:3}],50,'flow','stage'),null);
});
test('a dry creek gets no peak time',()=>{
 const p=summarize('PNEC1',cycle,Array.from({length:44},(_,i)=>({flow:i>30?400:0,time:cycle+(i>30?30*HOUR:0)})));
 assert.equal(p.peak,null);assert.equal(p.flow.tenth,400);
});
test('old runs drop out and altered numbers are refused',async()=>{
 const s=await collectCreekRanges({fetchImpl:server().fetchImpl,now});
 assert.equal(currentRanges(s,now).size,6);assert.equal(currentRanges(s,cycle+RANGE_MAX_AGE+1).size,0);assert.equal(currentRanges(null).size,0);
 for(const change of [p=>p.flow.tenth=1,p=>p.id='MLPC2',p=>p.runs=3,p=>p.cycle=now+HOUR,p=>p.stage.half='5']){
  const bad=structuredClone(s);change(bad.points[2]);assert.throws(()=>validateCreekRanges(bad,now));
 }
});

const station={id:'LGAC1',name:'Los Gatos Creek at El Dorado Ave',basin:'West side creeks',county:'Fresno',note:'x',forecastOnly:true};
const iso=t=>new Date(t).toISOString();
const raw=observed=>({observed:{primaryName:observed.length?'Stage':'',primaryUnits:observed.length?'ft':'',data:observed},
 forecast:{primaryName:'Stage',primaryUnits:'ft',secondaryName:'Flow',secondaryUnits:'kcfs',issuedTime:iso(now-2*HOUR),
  data:[[0,1,.1],[30,4.7,1.33],[60,3,.6]].map(([h,s,f])=>({validTime:iso(now+h*HOUR),primary:s,secondary:f}))}});
const meta={lid:'LGAC1',name:station.name,longitude:-120.2,latitude:36.17,flood:{}};
const config={staleMs:HOUR,observationMaxAgeMs:3*HOUR,forecastMaxAgeMs:30*HOUR};

test('a forecast-only point is not reported as a broken gauge',()=>{
 const gauge=normalizeGauge(meta,raw([]),station,now),a=assessGauge(gauge,config,72,now);
 assert.equal(a.tone,'change');assert(Math.abs(a.delta-3.7)<1e-9);assert(!a.gaps.includes('No observed value'));
 const d=gaugeDisplay(gauge,a,station,now,{cycle,flow:{tenth:3846},stage:{tenth:6.8}});
 assert.equal(d.value,null);assert.equal(d.mapLabel,'Forecast high 4.7 ft');assert.deepEqual(gaugeFace(d),{number:'4.70',unit:'ft'});
 assert.match(d.readout,/no gauge readings here/);assert.match(d.readout,/1 in 10 CNRFC model runs peak above 3,850 cfs · 6\.8 ft/);
 const area={id:'x',name:'X',gauges:['LGAC1'],releases:[],rainPoints:[]};
 const [row]=evaluateAreas({areas:[area],points:[],gaugeEntries:new Map([['LGAC1',{gauge}]]),riverConfig:config,reservoirs:{},rain:null,environmentConfig:{}},now);
 assert(!row.gaps.some(g=>g.startsWith('LGAC1')));assert.equal(row.higher.length,1);
 const old=assessGauge(gauge,config,72,now+31*HOUR);assert.equal(old.tone,'gap');assert.equal(gaugeDisplay(gauge,old,station,now+31*HOUR).mapLabel,'No forecast');
 assert.equal(normalizeGauge(meta,raw([{validTime:iso(now),primary:1}]),station,now).forecastOnly,false,'readings are used if they ever appear');
});
test('the table compares the main forecast with the runs in the same units',()=>{
 const gauge=normalizeGauge(meta,raw([]),station,now),range={id:'LGAC1',cycle,runs:44,flow:{tenth:3846},stage:{tenth:null},peak:null,action:{stage:5,runs:41}};
 const peak=forecastPeak(gauge,range,now);assert.equal(peak.stage,4.7);assert.equal(peak.flow,1330);
 const row=rangeRow(station,gauge,range,true,now);
 assert.equal(row.over,false);assert.equal(rangeRow(station,gauge,{...range,flow:{tenth:900}},true,now).over,true);
 assert.equal(row.forecast,'1,330 cfs · 4.7 ft');assert.equal(row.high,'3,850 cfs');assert.equal(row.action,'41 of 44 runs reach the 5 ft action stage.');
 assert.equal(rangeRow(station,gauge,range,false,now).forecast,'Unavailable');
});
