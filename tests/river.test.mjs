import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {HOUR,riverNumber,riverTime,convertRiverUnits,normalizeGauge,assessGauge,formatRiverTime} from '../site/lib/river-model.js';
import {fetchRiverWatch} from '../site/lib/nwps.js';
import {CONFIG} from '../site/config.js';
import {BROWSER_RECHECK_AFTER_MS} from '../site/lib/command-data.js';
const now=Date.parse('2026-10-17T20:00:00Z');
const station={id:'TEST1',name:'Test gauge',basin:'Test',county:'Fresno',longitude:-120,latitude:37};
const iso=t=>new Date(t).toISOString();
function source(){return {metadata:{lid:'TEST1',name:'Test gauge',longitude:-120,latitude:37,inService:{enabled:true},status:{},flood:{stageUnits:'ft',flowUnits:'cfs',categories:{action:{stage:10},minor:{stage:12},moderate:{stage:15},major:{stage:18}}}},hydrograph:{observed:{primaryName:'Stage',primaryUnits:'ft',secondaryName:'Flow',secondaryUnits:'kcfs',issuedTime:iso(now),data:[{validTime:iso(now-3*HOUR),primary:8,secondary:0},{validTime:iso(now),primary:9,secondary:0.2}]},forecast:{primaryName:'Stage',primaryUnits:'ft',issuedTime:iso(now-HOUR),data:[{validTime:iso(now+HOUR),primary:9},{validTime:iso(now+4*HOUR),primary:13},{validTime:iso(now+80*HOUR),primary:19}]}}};}
function gauge(src=source()){return normalizeGauge(src.metadata,src.hydrograph,station,now);}
const assess=g=>assessGauge(g,CONFIG.rivers,72,now);
test('missing observation and forecast times never display the current application clock',()=>{assert.equal(formatRiverTime(undefined,'America/Los_Angeles'),'Not available');assert.equal(formatRiverTime(null,'America/Los_Angeles'),'Not available');assert.match(formatRiverTime(now,'America/Los_Angeles'),/Oct 17, 1:00:00 PM PDT/);});
test('NWPS missing sentinels are not zero; negative stage and zero flow survive',()=>{for(const x of [-999,-9999,null,NaN,Infinity,'2'])assert.equal(riverNumber(x),null);assert.equal(riverNumber(0),0);assert.equal(riverNumber(-2),-2);assert.equal(riverTime('0001-01-01T00:00:00Z'),null);assert.equal(riverTime('2026-10-17T20:00:00'),null);assert.equal(riverTime(iso(now)),now);});
test('dimensional conversions are explicit and never compare flow with stage',()=>{assert.equal(convertRiverUnits(2,'kcfs','cfs'),2000);assert.equal(convertRiverUnits(2000,'cfs','kcfs'),2);assert.equal(convertRiverUnits(10,'ft','m'),3.048);assert.equal(convertRiverUnits(2,'ft','cfs'),null);assert.equal(convertRiverUnits(undefined,'ft','ft'),null);});
test('gauge identity, schema, location and conflicting timestamps fail validation',()=>{let s=source();s.metadata.lid='WRONG';assert.throws(()=>gauge(s),/identity/);s=source();s.metadata.latitude=0;assert.throws(()=>gauge(s),/location/);s=source();delete s.hydrograph.forecast;assert.throws(()=>gauge(s),/schema/);s=source();s.hydrograph.observed.data.push({validTime:iso(now),primary:10});assert.throws(()=>gauge(s),/Conflicting/);});
test('future observations and missing samples are excluded with accounting',()=>{const s=source();s.hydrograph.observed.data.push({validTime:iso(now+HOUR),primary:500},{validTime:iso(now),primary:-999});const g=gauge(s);assert.equal(g.observed.points.length,2);assert.equal(g.observed.excluded,2);assert.equal(assess(g).observed.value,9);});
test('only future samples inside the selected horizon determine the planning high',()=>{const a=assess(gauge());assert.equal(a.peak.value,13);assert.equal(a.peak.time,now+4*HOUR);assert.equal(a.crossings.at(-1).level,'minor');assert.equal(a.crossings.at(-1).priorTime,now+HOUR);assert.equal(a.crossings.at(-1).firstSample,false);assert.equal(a.trend.delta,1);assert.equal(a.trend.hours,3);});
test('first forecast sample already above threshold does not invent crossing time',()=>{const s=source();s.hydrograph.forecast.data[0].primary=13;const a=assess(gauge(s));assert.equal(a.crossings.at(-1).firstSample,true);assert.equal(a.crossings.at(-1).priorTime,null);});
test('horizon change and forecast coverage never extrapolate beyond last sample',()=>{const s=source();s.hydrograph.forecast.data=s.hydrograph.forecast.data.slice(0,2);const a=assess(gauge(s));assert.equal(a.partialWindow,true);assert.equal(a.forecastEnd,now+4*HOUR);assert.equal(assessGauge(gauge(),CONFIG.rivers,1,now).peak.value,9);});
test('unknown and contradictory thresholds cannot become a flood category',()=>{const s=source();s.metadata.flood.categories={action:{stage:-9999},minor:{stage:-9999}};let a=assess(gauge(s));assert.equal(a.thresholdKnown,false);assert.equal(a.crossings.length,0);assert.equal(a.label,'Forecast higher');s.metadata.flood.categories={action:{stage:12},minor:{stage:10}};assert.equal(assess(gauge(s)).thresholdKnown,false);});
test('old observation, forecast, failed query and out-of-service flags suppress current cues',()=>{const s=source();s.hydrograph.observed.data.forEach(p=>p.validTime=iso(Date.parse(p.validTime)-4*HOUR));assert.equal(assess(gauge(s)).current,false);s.hydrograph.forecast.issuedTime=iso(now-25*HOUR);const a=assess(gauge(s));assert.equal(a.forecastUsable,false);assert.equal(a.crossings.length,0);assert.equal(a.peak.value,13);assert.equal(assessGauge(gauge(),CONFIG.rivers,72,now,'Connection failed').crossings.length,0);s.metadata.inService.enabled=false;assert.equal(assess(gauge(s)).current,false);});
test('a stalled app query becomes unknown even when a saved observation is recent',()=>{const g=gauge();g.fetched=now-CONFIG.rivers.staleMs-1;const a=assess(g);assert.equal(a.current,false);assert.equal(a.forecastUsable,false);assert(a.gaps.includes('Station check overdue'));});
test('flow thresholds are converted from cfs to kcfs with zero retained',()=>{const s=source();for(const b of Object.values(s.hydrograph)){b.primaryName='Flow';b.primaryUnits='kcfs';}s.metadata.flood.categories={action:{flow:10000},minor:{flow:12000}};const a=assess(gauge(s));assert.equal(a.crossings.at(-1).value,12);});
test('repeat maxima are represented as a time span rather than a unique crest',()=>{const s=source();s.hydrograph.forecast.data[2]={validTime:iso(now+8*HOUR),primary:13};const a=assess(gauge(s));assert.equal(a.peak.lastTime,now+8*HOUR);});
test('missing or future-issued forecasts are not actionable',()=>{const s=source();s.hydrograph.forecast.issuedTime='0001-01-01T00:00:00Z';assert.equal(assess(gauge(s)).forecastUsable,false);s.hydrograph.forecast.issuedTime=iso(now+HOUR);assert.equal(assess(gauge(s)).crossings.length,0);});
test('three publisher fixtures preserve observed values, source times and missingness',async()=>{for(const[id,value,peak]of [['gvac1',3.2,3.24],['krec1',2.32,null],['ltdc1',null,4.6]]){const f=JSON.parse(await readFile(new URL(`fixtures/${id}.json`,import.meta.url),'utf8'));const g=normalizeGauge(f.metadata,f.hydrograph,{...station,id:id.toUpperCase()},now);const a=assess(g);assert.equal(a.observed?.value??null,value);assert.equal(a.peak?.value??null,peak);assert.equal(a.thresholdKnown,false);if(id==='gvac1')assert.equal(g.forecast.issued,Date.parse('2026-10-17T13:59:00Z'));}});
test('a failing station is isolated; successful stations return with bounded concurrency',async()=>{let active=0,max=0;const fake=async url=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;if(url.includes('FAIL1'))return {ok:false,status:503};const s=source();s.metadata.lid='TEST1';return {ok:true,json:async()=>url.endsWith('stageflow')?s.hydrograph:s.metadata};};const result=await fetchRiverWatch([station,{...station,id:'FAIL1'}],{...CONFIG.rivers,baseUrl:'https://example.invalid'},async url=>fake(url.replace('fail1','FAIL1')),()=>now);assert.equal(result[0].gauge.id,'TEST1');assert.match(result[1].error,/503/);assert(max<=3);});
test('watchlist duplicate IDs cannot silently overwrite a station',async()=>{await assert.rejects(()=>fetchRiverWatch([station,station],CONFIG.rivers),/watchlist/);});
test('a flat forecast well above the gauge is an offset, not a crest (James Bypass, Dec 1 2026)',()=>{
  // CNRFC published 7.6 ft at 0 cfs for every hour while the gauge read 5.77 ft.
  const s=source();s.metadata.flood.categories={};
  s.hydrograph.observed.data=[{validTime:iso(now-3*HOUR),primary:5.77},{validTime:iso(now),primary:5.77}];
  s.hydrograph.forecast.data=[-2,-1,0,1,2,3].map(h=>({validTime:iso(now+h*HOUR),primary:7.6}));
  const a=assess(gauge(s));
  assert.equal(a.delta,0);assert.equal(a.label,'Monitor source');assert.equal(a.tone,'monitor');
  assert.equal(Number(a.forecastOffset.value.toFixed(2)),1.83);
  assert(a.gaps.some(g=>/Forecast starts 1\.83 ft above the gauge reading/.test(g)));
});
test('an offset forecast that still rises reports only its own rise',()=>{
  // Mill Creek: gauge 1.11 ft, forecast starting at 1.66 ft and rising to 2.07 ft.
  const s=source();s.metadata.flood.categories={};
  s.hydrograph.observed.data=[{validTime:iso(now-3*HOUR),primary:1.11},{validTime:iso(now),primary:1.11}];
  s.hydrograph.forecast.data=[{validTime:iso(now),primary:1.66},{validTime:iso(now+24*HOUR),primary:1.9},{validTime:iso(now+48*HOUR),primary:2.07}];
  const a=assess(gauge(s));
  assert.equal(Number(a.delta.toFixed(2)),0.41);assert.equal(a.label,'Forecast higher');assert(a.forecastOffset);
});
test('a forecast that starts at the gauge keeps the gauge as its baseline',()=>{
  const a=assess(gauge());assert.equal(a.forecastOffset,null);assert.equal(a.delta,4);assert(!a.gaps.some(g=>/Forecast starts/.test(g)));
});
test('gauges stay current for as long as Command reuses the published copy',()=>{
  // Collected every 15 minutes, re-read every 5: a limit under 20 greyed every gauge and hid its flood level between updates.
  const reuse=BROWSER_RECHECK_AFTER_MS+CONFIG.rivers.pollMs;
  assert(CONFIG.rivers.staleMs>reuse);
  const g=gauge();g.fetched=now-reuse;assert.equal(assess(g).current,true);
});
