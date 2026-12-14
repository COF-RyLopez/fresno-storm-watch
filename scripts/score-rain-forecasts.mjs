/**
 * Score CNRFC's Fresno airport point rain forecast (QPSRSA, FAT) against the airport's own hourly rain reports.
 * Forecast: the first CNRFC issue each day made between 12Z and 18Z; days 1-3 are the 12Z-12Z windows it covers.
 * Observed: FAT routine hourly METAR precipitation from the Iowa Environmental Mesonet (trace = 0; 20+ reports a day).
 * Reads cnrfc-qpf/ from the forecast archive (scripts/archive-cnrfc-qpf.mjs); writes scores/fat-qpf.json and scores/fat-qpf.md there.
 *
 * Usage: node --use-system-ca scripts/score-rain-forecasts.mjs [--archive DIR] [--if-older-than-hours N]
 */
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {dailyQpf,parseAsosHourly,observedTotal,scoreDaily} from './lib/cnrfc-qpf.mjs';

const argValue=(name,fallback)=>{const i=process.argv.indexOf(name);return i>0&&process.argv[i+1]?process.argv[i+1]:fallback;};
async function readFatForecasts(root){
  const out=[],base=join(root,'cnrfc-qpf');
  for(const year of await readdir(base).catch(()=>[]))for(const file of (await readdir(join(base,year))).filter(f=>f.endsWith('.jsonl')))
    for(const line of (await readFile(join(base,year,file),'utf8')).split('\n')){
      if(!line.includes('"FAT"'))continue;
      const r=JSON.parse(line);if(r.product==='QPSRSA'&&r.id==='FAT')out.push({...r,issuedMs:Date.parse(r.issued),start:Date.parse(r.t0)});
    }
  return out;
}

const archive=argValue('--archive','archive'),HOUR=3_600_000,DAY=24*HOUR,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const maxAge=Number(argValue('--if-older-than-hours','0'));
if(maxAge>0){
  const previous=await readFile(join(archive,'scores','fat-qpf.json'),'utf8').then(JSON.parse,()=>null);
  if(previous&&Date.now()-Date.parse(previous.generatedAt)<maxAge*HOUR){console.log(JSON.stringify({event:'rain-forecast-score',skipped:'recent scores',generatedAt:previous.generatedAt}));process.exit(0);}
}
const records=(await readFatForecasts(archive)).sort((a,b)=>a.issuedMs-b.issuedMs);
if(!records.length){console.log(JSON.stringify({event:'rain-forecast-score',skipped:'no FAT forecasts in the archive yet'}));process.exit(0);}

// One morning issue per UTC day.
const daily=new Map();
for(const r of records){const d=new Date(r.issuedMs),h=d.getUTCHours(),day=d.toISOString().slice(0,10);if(h>=12&&h<18&&!daily.has(day))daily.set(day,r);}

// Observations, one request per wet season (or partial range) covering all forecast windows.
const first=Math.min(...[...daily.values()].map(r=>r.start)),last=Math.max(...[...daily.values()].map(r=>r.start+3*DAY));
const obs={hours:new Map()};
for(let y=new Date(first).getUTCFullYear();y<=new Date(last).getUTCFullYear();y++){
  const s=new Date(Math.max(first,Date.UTC(y,0,1))),e=new Date(Math.min(last+DAY,Date.UTC(y+1,0,1)));
  if(s>=e)continue;
  const url=`https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=FAT&data=p01i&year1=${s.getUTCFullYear()}&month1=${s.getUTCMonth()+1}&day1=${s.getUTCDate()}&year2=${e.getUTCFullYear()}&month2=${e.getUTCMonth()+1}&day2=${e.getUTCDate()}&tz=Etc/UTC&format=onlycomma&latlon=no&missing=M&trace=T&report_type=3`;
  let text=null;
  for(let attempt=0;attempt<5&&text===null;attempt++){
    if(attempt)await sleep(15_000*attempt);// IEM answers 429 to rapid requests
    const r=await fetch(url,{signal:AbortSignal.timeout(120_000)});
    if(r.ok)text=await r.text();else if(r.status!==429||attempt===4)throw new Error(`ASOS HTTP ${r.status}`);
  }
  for(const [t,v] of parseAsosHourly(text).hours)obs.hours.set(t,v);
  await sleep(2000);
}

const seasonOf=t=>{const d=new Date(t),y=d.getUTCFullYear(),m=d.getUTCMonth()+1;return m>=7?`${y}-${String(y+1).slice(2)}`:`${y-1}-${String(y).slice(2)}`;};
const pairs=[];
for(const r of daily.values())for(const f of dailyQpf(r,3)){
  const o=observedTotal(obs,f.start,f.end);if(o===null)continue;
  pairs.push({lead:f.lead,day:new Date(f.start).toISOString().slice(0,10),season:seasonOf(f.start),forecast:f.inches,observed:o});
}
const leads=[1,2,3],seasons=[...new Set(pairs.map(p=>p.season))].sort();
const byLead=(list,wet)=>Object.fromEntries(leads.map(l=>[`day${l}`,scoreDaily(list.filter(p=>p.lead===l),wet)]));
const stormDays=pairs.filter(p=>p.lead===1&&p.observed>=0.5).map(p=>({day:p.day,observed:p.observed,...Object.fromEntries(leads.map(l=>[`day${l}`,pairs.find(q=>q.lead===l&&q.day===p.day)?.forecast??null]))}));
const result={generatedAt:new Date().toISOString(),forecast:'CNRFC QPSRSA point QPF for FAT (Fresno Yosemite International), first issue 12Z-18Z each day',
  observed:'FAT routine hourly METAR precipitation via Iowa Environmental Mesonet; trace counted as 0; a day needs 20+ hourly reports',
  window:'12Z to 12Z (4 AM to 4 AM PST)',from:pairs[0]?.day,to:pairs.at(-1)?.day,issuesUsed:daily.size,
  overall:{wet010:byLead(pairs,0.1),wet050:byLead(pairs,0.5)},
  bySeason:Object.fromEntries(seasons.map(s=>[s,byLead(pairs.filter(p=>p.season===s),0.1)])),stormDays};

const pct=v=>v===null?'n/a':`${Math.round(v*100)}%`,ratio=v=>v===null?'n/a':`${v.toFixed(2)}x`;
const row=(name,s)=>`| ${name} | ${s.days} | ${s.observedWetDays} | ${s.hits} | ${s.misses} | ${s.falseAlarms} | ${pct(s.hitRate)} | ${pct(s.falseAlarmRatio)} | ${ratio(s.totalBias)} | ${s.meanAbsError?.toFixed(3)} |`;
const head='| Lead | Days | Rain days seen | Caught | Missed | False alarms | Hit rate | False alarm share | Forecast total vs seen | Avg error (in) |\n|---|---|---|---|---|---|---|---|---|---|';
const md=[`# CNRFC rain forecast for Fresno airport: track record`,``,`${result.from} to ${result.to}, wet seasons (October to April). Generated ${result.generatedAt.slice(0,10)}.`,``,
  `Forecast: ${result.forecast}. Observed: ${result.observed}. Days run ${result.window}.`,``,
  `## Rain days (0.10 inch or more)`,``,head,...leads.map(l=>row(`Day ${l}`,result.overall.wet010[`day${l}`])),``,
  `## Wet days (0.50 inch or more)`,``,head,...leads.map(l=>row(`Day ${l}`,result.overall.wet050[`day${l}`])),``,
  `## Day 1 by season (0.10 inch)`,``,head.replace('Lead','Season'),...seasons.map(s=>row(s,result.bySeason[s].day1)),``,
  `## Days with 0.50 inch or more at the airport`,``,'| Day (12Z start) | Seen | Day 1 forecast | Day 2 | Day 3 |','|---|---|---|---|---|',
  ...stormDays.map(d=>`| ${d.day} | ${d.observed.toFixed(2)} | ${d.day1??'n/a'} | ${d.day2??'n/a'} | ${d.day3??'n/a'} |`),''].join('\n');
await mkdir(join(archive,'scores'),{recursive:true});
await writeFile(join(archive,'scores','fat-qpf.json'),JSON.stringify(result,null,1)+'\n');
await writeFile(join(archive,'scores','fat-qpf.md'),md);
console.log(JSON.stringify({event:'rain-forecast-score',pairs:pairs.length,from:result.from,to:result.to,day1:result.overall.wet010.day1}));
