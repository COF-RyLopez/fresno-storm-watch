/** The last few days of forecasts, small enough for Command to compare with the newest one (docs/forecast-changes.md).
 * node --use-system-ca scripts/build-forecast-history.mjs --archive <git ref>   writes site/data/forecast-history.json
 * Creeks, rain and burn scar levels come from the forecast-archive branch. NWS alerts are not archived, so this file keeps its own short
 * list of them: the published copy is read back and added to. Public sources only. */
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {alertEvents} from '../site/lib/forecast-changes.js';
import {bounded,writeAtomic} from './lib/snapshot-io.mjs';

const DAY=86400000,MINUTE=60000;
/** Baselines reach back three days (forecast-changes.js), and the forecast in force then can be a day older. */
export const DAYS_KEPT=4;
/** A baseline is at most four days old and is read two days ahead. */
const RAIN_KEPT=6*DAY;
const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/forecast-history.json',ALERTS='https://api.weather.gov/alerts/active?zone=CAC019';
const byTime=(a,b)=>Date.parse(a.issued)-Date.parse(b.issued);

/** Drops each middle point of a flat stretch: the line drawn through the rest is the same. @param {[number,number][]} points */
export const withoutFlats=points=>points.filter(([,v],i)=>i===0||i===points.length-1||v!==points[i-1][1]||v!==points[i+1][1]);

/** @param {{rivers:any[],rain:any[],scars:any[]}} lines archive records, any order @param {number} now */
export function forecastHistory({rivers,rain,scars},now){
  const from=now-DAYS_KEPT*DAY,recent=list=>list.filter(r=>Date.parse(r.issued)>=from&&Date.parse(r.issued)<=now+10*MINUTE).sort(byTime);
  const group=(list,key,value)=>{const out={};for(const r of list)(out[r[key]]??=[]).push(value(r));return out;};
  const creeks=group(recent(rivers.filter(r=>r.stageUnits==='ft')),'gauge',r=>({issued:Date.parse(r.issued),t0:Date.parse(r.t0),
    stage:withoutFlats(r.points.filter(p=>p[1]!==null).map(([m,stage])=>[m,stage]))}));
  // NWS updates its grid many times a day, mostly without touching the rain near these places.
  const places=group(recent(rain.filter(r=>r.source==='nws')),'point',r=>({issued:Date.parse(r.issued),t0:Date.parse(r.t0),blocks:r.blocks.filter(([m])=>m<RAIN_KEPT/MINUTE)}));
  // The first amount shrinks as its hours go by. An issue whose other amounts were all in the one before says nothing new.
  const amounts=r=>r.blocks.map(([m,len,v])=>`${r.t0+m*MINUTE} ${len} ${v}`);
  for(const id of Object.keys(places)){
    let last=new Set();
    places[id]=places[id].filter(r=>{const own=amounts(r),fresh=!last.size||own.slice(1).some(b=>!last.has(b));if(fresh)last=new Set(own);return fresh;});
  }
  // A level is saved only when it changes, so the last line before the window still says what it was when the window opens.
  const levels={};
  for(const r of [...scars].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))){
    const list=levels[r.scar]??=[],line={at:Date.parse(r.at),date:r.date,ours:r.ours};
    if(line.at<from)list.length=0;
    list.push(line);
  }
  return {creeks,rain:places,scars:levels};
}
/** Adds what NWS says now to the alerts already kept. A new line is written only when an alert's times or places change.
 * @param {any[]} kept @param {ReturnType<typeof alertEvents>} current @param {number} now */
export function keepAlerts(kept,current,now){
  const facts=e=>JSON.stringify([e.start,e.end,[...e.zones].sort()]),last=new Map(kept.map(e=>[e.key,e]));
  const fresh=current.flatMap(e=>{const before=last.get(e.key);
    if(before&&facts(before)===facts(e))return [];
    // An update to an alert this list never saw: it was already in effect, so it is not news.
    return [{key:e.key,start:e.start,end:e.end,zones:e.zones,at:before||e.first?e.issued:null}];});
  const all=[...kept,...fresh],live=new Set(current.map(e=>e.key)),newest=new Map(all.map(e=>[e.key,e]));
  return all.filter(e=>live.has(e.key)||newest.get(e.key).at>now-DAYS_KEPT*DAY);
}

async function archiveLines(archive,now){
  const git=promisify(execFile);
  // A day or a month with nothing saved has no file.
  const read=async path=>{
    const text=await git('git',['show',`${archive}:${path}`],{maxBuffer:64_000_000}).then(r=>r.stdout,error=>{if(/does not exist/.test(error.stderr??''))return '';throw error;});
    return text.split('\n').filter(Boolean).map(line=>JSON.parse(line));
  };
  const days=Array.from({length:DAYS_KEPT+1},(_,i)=>new Date(now-i*DAY).toISOString().slice(0,10));
  const months=[...new Set([now-31*DAY,now].map(t=>new Date(t).toISOString().slice(0,7)))];
  const files=kind=>Promise.all(days.map(day=>read(`${kind}/${day.slice(0,4)}/${day}.jsonl`))).then(all=>all.flat());
  const [rivers,rain,scars]=await Promise.all([files('rivers'),files('rain'),Promise.all(months.map(month=>read(`burn-scars/${month}.jsonl`))).then(all=>all.flat())]);
  return {rivers,rain,scars};
}

if(import.meta.main){
  const flag=process.argv.indexOf('--archive');if(flag<0)throw Error('Pass --archive <git ref>.');
  const now=Date.now(),get=async(url,headers={})=>JSON.parse((await bounded(await fetch(url,{headers,signal:AbortSignal.timeout(20_000)}),8_000_000,'Forecast history','Reply too large')).toString());
  const history=forecastHistory(await archiveLines(process.argv[flag+1],now),now);
  if(!Object.keys(history.creeks).length)throw Error('The archive has no recent creek forecasts');
  // The first run has nothing published yet. Alerts are extra: without them the creeks, rain and scars are still compared.
  const kept=await get(`${PUBLISHED}?check=${now}`).then(doc=>Array.isArray(doc.alerts)?doc.alerts:[],()=>[]);
  const alerts=await get(ALERTS,{'User-Agent':'storm-check'}).then(doc=>keepAlerts(kept,alertEvents(doc.features.map(f=>f.properties)
    .filter(p=>p.status==='Actual'&&p.messageType!=='Cancel').map(p=>({name:p.event,issued:Date.parse(p.sent),start:p.onset?Date.parse(p.onset):null,end:p.ends?Date.parse(p.ends):null,
      zones:p.geocode?.UGC??[],vtec:p.parameters?.VTEC??[],update:p.messageType==='Update'}))),now),error=>{console.warn('NWS alerts not read:',error.message);return kept;});
  const doc={schemaVersion:1,generatedAt:new Date(now).toISOString(),...history,alerts};
  await writeAtomic(new URL('../site/data/forecast-history.json',import.meta.url),JSON.stringify(doc));
  console.log(JSON.stringify({event:'forecast-history',creeks:Object.values(doc.creeks).flat().length,rain:Object.values(doc.rain).flat().length,alerts:alerts.length,bytes:JSON.stringify(doc).length}));
}
