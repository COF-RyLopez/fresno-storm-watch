/** River forecast scoring for the forecast archive. Reference only: nothing here feeds alerts, thresholds or rankings.
 * An issue is verified once the gauge has reported past its last forecast time; its matched pairs are then saved
 * (verified/rivers/YYYY/YYYY-MM-DD.jsonl) so scores keep building after NWPS drops observations older than ~30 days. */
import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {riverPoints,appendNew,ARCHIVE_VERSION} from './forecast-archive.mjs';

const HOUR=3600000,DAY=24*HOUR;
export const LEAD_BUCKETS=[[0,24],[24,48],[48,72],[72,96],[96,120]];
export const MIN_ISSUES=10;
const round=(v,p=3)=>Number.isFinite(v)?Number(v.toFixed(p)):null;

/** @param {object} hydrograph NWPS /stageflow body @returns {{units:string,points:{time:number,value:number}[]}} Observed stage. */
export function observedStage(hydrograph){
  const o=hydrograph?.observed;
  return {units:o?.primaryUnits||'',points:(Array.isArray(o?.data)?o.data:[]).map(p=>({time:Date.parse(p.validTime),value:Number(p.primary)}))
    .filter(p=>Number.isFinite(p.time)&&Number.isFinite(p.value)&&p.value>-999).sort((a,b)=>a.time-b.time)};
}
/** @returns {number|null} Nearest observation within 1 hour. */
export function observedAt(points,time){
  let best=null;for(const p of points){const d=Math.abs(p.time-time);if(d<=HOUR&&(!best||d<Math.abs(best.time-time)))best=p;}
  return best?best.value:null;
}

/** @param {object} record river archive record @param {{units:string,points:object[]}} observed @returns {object|null} Null until the issue can be fully checked. */
export function verifyRiverIssue(record,observed){
  const issued=Date.parse(record.issued),forecast=riverPoints(record).filter(p=>p.stage!==null&&p.time>=issued&&p.time<=issued+LEAD_BUCKETS.at(-1)[1]*HOUR);
  if(!forecast.length||!observed.points.length||observed.points.at(-1).time<forecast.at(-1).time)return null;
  if(record.stageUnits&&observed.units&&record.stageUnits!==observed.units)return null;
  const base=observedAt(observed.points,issued);
  // [lead hours, forecast stage, observed stage, stage at issue ("no change" baseline) or null]
  const pairs=forecast.map(p=>[round((p.time-issued)/HOUR,2),p.stage,observedAt(observed.points,p.time),base]).filter(p=>p[2]!==null);
  if(!pairs.length)return null;
  const window=pairs.filter(p=>p[0]<=72),peak=list=>list.reduce((a,b)=>b[1]>a[1]?b:a);
  const fPeak=window.length?peak(window.map(p=>[p[0],p[1]])):null,oPeak=window.length?peak(window.map(p=>[p[0],p[2]])):null;
  return {v:ARCHIVE_VERSION,kind:'river-verified',gauge:record.gauge,issued:record.issued,units:record.stageUnits||observed.units,pairs,
    peak72h:fPeak&&{forecast:fPeak[1],observed:oPeak[1],error:round(fPeak[1]-oPeak[1]),timingHours:round(fPeak[0]-oPeak[0],2)}};
}

/** @param {object[]} verified river-verified records @param {number} now @returns {object} Per gauge, per lead bucket. */
export function summarizeRivers(verified,now){
  const gauges={};
  for(const v of verified){
    const g=gauges[v.gauge]??={units:v.units,issues:0,peak72h:{issues:0,meanError:0,meanAbsError:0,meanTimingHours:0,ranHigh:0},buckets:LEAD_BUCKETS.map(([from,to])=>({fromHours:from,toHours:to,issues:new Set(),pairs:0,sumErr:0,sumAbs:0,baselinePairs:0,sumBaseAbs:0,beatBaseline:0}))};
    g.issues++;
    if(v.peak72h){const p=g.peak72h;p.issues++;p.meanError+=v.peak72h.error;p.meanAbsError+=Math.abs(v.peak72h.error);p.meanTimingHours+=v.peak72h.timingHours;if(v.peak72h.error>0)p.ranHigh++;}
    for(const [lead,f,o,base] of v.pairs){
      const b=g.buckets.find(b=>lead>=b.fromHours&&lead<b.toHours);if(!b)continue;
      b.issues.add(v.issued);b.pairs++;b.sumErr+=f-o;b.sumAbs+=Math.abs(f-o);
      if(base!==null){b.baselinePairs++;b.sumBaseAbs+=Math.abs(base-o);if(Math.abs(f-o)<Math.abs(base-o))b.beatBaseline++;}
    }
  }
  for(const g of Object.values(gauges)){
    const p=g.peak72h,n=p.issues||1;
    Object.assign(p,{meanError:round(p.meanError/n),meanAbsError:round(p.meanAbsError/n),meanTimingHours:round(p.meanTimingHours/n,1)});
    g.buckets=g.buckets.filter(b=>b.pairs).map(b=>({fromHours:b.fromHours,toHours:b.toHours,issues:b.issues.size,pairs:b.pairs,
      meanError:round(b.sumErr/b.pairs),meanAbsError:round(b.sumAbs/b.pairs),
      baselineMeanAbsError:b.baselinePairs?round(b.sumBaseAbs/b.baselinePairs):null,
      beatBaselineShare:b.baselinePairs?round(b.beatBaseline/b.baselinePairs,2):null,
      enough:b.issues.size>=MIN_ISSUES}));
  }
  return {schemaVersion:1,generatedAt:new Date(now).toISOString(),minIssues:MIN_ISSUES,
    note:'Reference only. Stage error is forecast minus observed; baseline is the stage at issue time held flat. Pairs within one issue are hourly and not independent; read "issues" as the sample size.',
    gauges};
}

/** Verify river issues from the last `days` days that have not been verified yet, then rebuild scores/rivers.json.
 * @param {string} root archive root @param {Map<string,object>} observedByGauge @param {number} now @param {number} days */
export async function scoreArchive(root,observedByGauge,now,days=10){
  const issues=await readJsonl(root,'rivers',now-days*DAY),done=new Set((await readJsonl(root,'verified/rivers',now-(days+1)*DAY)).map(v=>`${v.gauge}|${v.issued}`));
  const fresh=[];
  for(const r of issues){
    if(done.has(`${r.gauge}|${r.issued}`)||!observedByGauge.has(r.gauge))continue;
    const v=verifyRiverIssue(r,observedByGauge.get(r.gauge));if(v)fresh.push(v);
  }
  // appendNew files records by issue day under the record's kind; verified records go to their own tree.
  const added=await appendNew(join(root,'verified'),fresh.map(v=>({...v,kind:'river'})));
  const all=(await readJsonl(root,'verified/rivers',0)).map(v=>({...v,kind:'river-verified'}));
  await mkdir(join(root,'scores'),{recursive:true});
  await writeFile(join(root,'scores','rivers.json'),JSON.stringify(summarizeRivers(all,now),null,1)+'\n','utf8');
  return {verified:added.added,totalVerified:all.length};
}

async function readJsonl(root,sub,sinceMs){
  const out=[],since=new Date(sinceMs).toISOString().slice(0,10);
  let years=[];try{years=(await readdir(join(root,sub))).filter(y=>/^\d{4}$/.test(y)&&y>=since.slice(0,4));}catch(e){if(e.code!=='ENOENT')throw e;}
  for(const y of years.sort())for(const f of (await readdir(join(root,sub,y))).filter(f=>/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)&&f.slice(0,10)>=since).sort())
    for(const line of (await readFile(join(root,sub,y,f),'utf8')).split('\n'))if(line.trim())out.push(JSON.parse(line));
  return out;
}
