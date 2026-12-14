import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {riverRecord,rainRecords,recordPath,appendNew,riverPoints,rainBlocks} from '../scripts/lib/forecast-archive.mjs';
import {observedStage,verifyRiverIssue,summarizeRivers,scoreArchive} from '../scripts/lib/forecast-scores.mjs';

const HOUR=3600000,iso=ms=>new Date(ms).toISOString();
const gvac1=JSON.parse(readFileSync(new URL('./fixtures/gvac1.json',import.meta.url),'utf8'));
const comparison=JSON.parse(readFileSync(new URL('../site/data/comparison-latest.json',import.meta.url),'utf8'));
const lines=async file=>(await readFile(file,'utf8')).trim().split('\n').map(l=>JSON.parse(l));

test('a CNRFC issue keeps its issue time, units and every forecast value',()=>{
  const now=Date.parse('2026-10-17T20:00:00Z'),r=riverRecord('GVAC1',gvac1.hydrograph,now),f=gvac1.hydrograph.forecast;
  assert.equal(r.issued,new Date(f.issuedTime).toISOString());
  assert.equal(r.stageUnits,'ft');
  assert.equal(r.points.length,f.data.length);
  const back=riverPoints(r);
  assert.equal(back[0].time,Date.parse(f.data[0].validTime));
  assert.equal(back.at(-1).stage,f.data.at(-1).primary);
  assert.equal(recordPath(r),join('rivers','2026','2026-10-17.jsonl'));
});

test('gauges without a forecast, placeholder issue times and future issues are not saved',()=>{
  const now=Date.parse('2026-10-17T20:00:00Z'),h=structuredClone(gvac1.hydrograph);
  h.forecast.issuedTime='0001-01-01T00:00:00Z';assert.equal(riverRecord('GVAC1',h,now),null);
  h.forecast.issuedTime=iso(now+HOUR);assert.equal(riverRecord('GVAC1',h,now),null);
  assert.equal(riverRecord('GVAC1',{forecast:{issuedTime:iso(now),data:[]}},now),null);
  assert.equal(riverRecord('../x',gvac1.hydrograph,now),null);
});

test('rain records round-trip the comparison blocks and skip failed sources',()=>{
  const now=Date.parse(comparison.generatedAt)+HOUR,records=rainRecords(comparison,now);
  const sources=comparison.points.flatMap(p=>p.rows.filter(r=>!r.error&&r.rain?.length));
  assert.equal(records.length,sources.length);
  const row=comparison.points[0].rows[0],rec=records.find(r=>r.point===comparison.points[0].point.id&&r.source===row.id);
  assert.deepEqual(rainBlocks(rec).map(b=>[b.start,b.end]),row.rain.map(b=>[b.start,b.end]));
  assert.ok(rainBlocks(rec).every((b,i)=>Math.abs(b.value-row.rain[i].value)<0.0005));
  const broken=structuredClone(comparison);broken.points[0].rows[0].error='HTTP 500';
  assert.equal(rainRecords(broken,now).length,records.length-1);
  assert.throws(()=>rainRecords({schemaVersion:2,points:[]},now));
});

test('a repeat of a saved issue is skipped, a new issue is appended',async()=>{
  const root=await mkdtemp(join(tmpdir(),'forecast-archive-'));
  try{
    const now=Date.parse('2026-10-17T20:00:00Z'),r=riverRecord('GVAC1',gvac1.hydrograph,now);
    assert.deepEqual(await appendNew(root,[r]),{added:1,skipped:0,files:[join('rivers','2026','2026-10-17.jsonl')]});
    assert.equal((await appendNew(root,[{...r,archived:iso(now+15*60000)}])).skipped,1);
    const later={...r,issued:iso(Date.parse(r.issued)+6*HOUR)};
    assert.equal((await appendNew(root,[later,later])).added,1);
    assert.equal((await lines(join(root,recordPath(r)))).length,2);
  }finally{await rm(root,{recursive:true,force:true});}
});

// A synthetic issue: forecast rises 1 ft over 48 h; the river rises 1.5 ft.
const issued=Date.parse('2026-12-01T12:00:00Z');
const hydro=(rise=1.5)=>({
  forecast:{issuedTime:iso(issued),primaryUnits:'ft',secondaryUnits:'kcfs',data:Array.from({length:121},(_,h)=>({validTime:iso(issued+h*HOUR),primary:5+Math.min(h,48)/48,secondary:1}))},
  observed:{primaryUnits:'ft',data:Array.from({length:150},(_,h)=>({validTime:iso(issued+(h-10)*HOUR),primary:5+Math.min(Math.max(h-10,0),48)/48*rise}))}});

test('an issue is verified only after the gauge reports past its forecast period',()=>{
  const r=riverRecord('LTDC1',hydro(),issued+HOUR),obs=observedStage(hydro());
  assert.equal(verifyRiverIssue(r,{...obs,points:obs.points.filter(p=>p.time<issued+60*HOUR)}),null);
  const v=verifyRiverIssue(r,obs);
  assert.equal(v.pairs[0][3],5);
  assert.equal(v.peak72h.error,-0.5);
  assert.equal(v.peak72h.timingHours,0);
  assert.equal(verifyRiverIssue({...r,stageUnits:'m'},obs),null);
});

test('scores group by lead time and compare with holding the stage flat',()=>{
  const v=verifyRiverIssue(riverRecord('LTDC1',hydro(),issued+HOUR),observedStage(hydro()));
  const s=summarizeRivers([v],issued+10*24*HOUR),g=s.gauges.LTDC1;
  assert.equal(g.issues,1);
  assert.deepEqual(g.buckets.map(b=>b.fromHours),[0,24,48,72,96]);
  const day1=g.buckets[0];
  assert.ok(day1.meanError<0,'forecast ran low');
  assert.ok(day1.beatBaselineShare>0.9,'a rising forecast beats a flat one when the river rises');
  assert.equal(day1.enough,false);
  assert.equal(g.peak72h.ranHigh,0);
});

test('scoring saves each verified issue once and rebuilds the summary',async()=>{
  const root=await mkdtemp(join(tmpdir(),'forecast-scores-'));
  try{
    const now=issued+6*24*HOUR,r=riverRecord('LTDC1',hydro(),issued+HOUR);
    await appendNew(root,[r]);
    const observed=new Map([['LTDC1',observedStage(hydro())]]);
    assert.deepEqual(await scoreArchive(root,observed,now),{verified:1,totalVerified:1});
    assert.deepEqual(await scoreArchive(root,observed,now),{verified:0,totalVerified:1});
    const summary=JSON.parse(await readFile(join(root,'scores','rivers.json'),'utf8'));
    assert.equal(summary.gauges.LTDC1.issues,1);
  }finally{await rm(root,{recursive:true,force:true});}
});
