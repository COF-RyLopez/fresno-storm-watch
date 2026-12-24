import test from 'node:test';
import assert from 'node:assert/strict';
import {BLOCKS,WEEK_PLACES,WEEK_VIEWS,blockValue,gridRows,hazards,loadWeek,outlook,readGrid,severity,shade,weekBlocks,weekDays,weekTable} from '../site/lib/week-ahead.js';
import {withGlobals} from './helpers/dom.mjs';

const H=3600000,now=Date.parse('2026-12-24T00:50:00Z'),first=Date.parse('2026-12-24T00:00:00Z'); // Wed 4:50 PM Pacific
const view=id=>WEEK_VIEWS.find(v=>v.id===id),iso=t=>new Date(t).toISOString().replace('.000','');
const series=(values,uom,hours=6)=>({uom,values:values.map((value,i)=>({validTime:`${iso(first+i*hours*H)}/PT${hours}H`,value}))});
const week=(over={})=>({quantitativePrecipitation:series(Array(BLOCKS).fill(0),'wmoUnit:mm'),snowfallAmount:series(Array(BLOCKS).fill(0),'wmoUnit:mm'),
 snowLevel:series(Array(BLOCKS).fill(1524),'wmoUnit:m'),windGust:series(Array(BLOCKS).fill(16.09344),'wmoUnit:km_h-1'),probabilityOfThunder:series(Array(BLOCKS).fill(0)),...over});
const square=([x,y])=>({coordinates:[[[x-.01,y-.01],[x+.01,y-.01],[x+.01,y+.01],[x-.01,y+.01]]]});
const body=(place,over={},issued=now-H)=>({geometry:square(place.at),properties:{updateTime:iso(issued),...week(over)}});
const shaver=WEEK_PLACES.find(p=>p.name==='Shaver Lake'),fresno=WEEK_PLACES.find(p=>p.name==='Fresno');

test('rain: six-hour amounts add up, and the sentence names the place and heaviest block',()=>{
 const mm=Array(BLOCKS).fill(0);mm[5]=2.54;mm[6]=7.62;
 const t=weekTable([readGrid(fresno,body(fresno),now),readGrid(shaver,body(shaver,{quantitativePrecipitation:series(mm,'wmoUnit:mm')}),now)],view('rain'),now);
 assert.equal(view('rain').text(t.rows[1].summary),'.40');assert.equal(t.rows[0].summary,0);
 assert.equal(t.peak,'Most at Shaver Lake: .40 in, heaviest in the six hours from Fri 12/25, 4 AM.');
 assert.equal(t.through,first+BLOCKS*6*H);
});
test('a hole is never dry: the block and the total are both withheld',()=>{
 const mm=Array(BLOCKS).fill(0);mm[4]=null;
 const row=weekTable([readGrid(fresno,body(fresno,{quantitativePrecipitation:series(mm,'wmoUnit:mm')}),now)],view('rain'),now).rows[0];
 assert.equal(row.values[4],null);assert.equal(row.summary,null);
});
test('blocks not published yet shorten the table instead of reading as zero',()=>{
 const t=weekTable([readGrid(fresno,body(fresno,{quantitativePrecipitation:series(Array(20).fill(1),'wmoUnit:mm')}),now)],view('rain'),now);
 assert.equal(t.blocks.length,20);assert.equal(t.through,first+120*H);assert.ok(t.rows[0].summary>0);
});
test('amounts are never split: a longer wet period leaves its blocks blank, a longer dry one is zero',()=>{
 const twelve=value=>gridRows(series([value],'wmoUnit:mm',12),'wmoUnit:mm');
 assert.equal(blockValue(twelve(5),first,'sum',now),null);assert.equal(blockValue(twelve(0),first,'sum',now),0);
});
test('gusts take the strongest hour, need every remaining hour, and accept a start inside the first block',()=>{
 const hourly=gridRows(series([10,20,60,20,20,20],'wmoUnit:km_h-1',1),'wmoUnit:km_h-1');
 assert.equal(blockValue(hourly,first,'max',now),60);
 assert.equal(blockValue(hourly.filter((_,i)=>i!==3),first,'max',now),null,'missing hour');
 assert.equal(blockValue(hourly.slice(1),first,'max',now+H),60,'elapsed hour dropped by NWS');
 assert.equal(blockValue(hourly.slice(0,4),first,'max',now),null,'ends early');
});
test('changed units and stale, moved or failed forecasts are refused',()=>{
 assert.deepEqual(gridRows(series([1],'wmoUnit:in'),'wmoUnit:mm'),[]);
 assert.throws(()=>readGrid(fresno,body(fresno,{},now-25*H),now),/Recent/);
 assert.throws(()=>readGrid(fresno,body(shaver),now),/moved/);
});
test('snow level: the lowest counts only while rain or snow is falling',()=>{
 const level=Array(BLOCKS).fill(1828.8);level[2]=900;level[6]=1524;
 const rain=Array(BLOCKS).fill(0);rain[6]=rain[7]=3;
 const over={snowLevel:series(level,'wmoUnit:m')};
 const t=weekTable([readGrid(shaver,body(shaver,{...over,quantitativePrecipitation:series(rain,'wmoUnit:mm')}),now)],view('level'),now);
 assert.equal(view('level').text(t.rows[0].summary),'5,000');assert.match(t.peak,/^Lowest with rain or snow falling, at Shaver Lake: 5,000 ft, in the six hours from Fri 12\/25, 4 AM/);
 const dry=weekTable([readGrid(shaver,body(shaver,over),now)],view('level'),now);
 assert.equal(dry.rows[0].summary,null);assert.match(dry.peak,/^No rain or snow/);
});
test('days are Pacific days, and shading steps start at their value',()=>{
 const days=weekDays(weekBlocks(now));
 assert.equal(days[0].label,'Wed, 12/23');assert.equal(days[0].span,2);assert.equal(days[1].span,4);assert.equal(days.reduce((n,d)=>n+d.span,0),BLOCKS);
 assert.equal(shade(.1,view('rain')),2);assert.equal(shade(.099,view('rain')),1);assert.equal(shade(null,view('rain')),0);
});
test('one failed place stays in the table as not available',async()=>{
 const fetchStub=async url=>{const place=WEEK_PLACES.find(p=>String(url).endsWith(p.grid));if(place.name==='Clovis')return {ok:false};return {ok:true,json:async()=>body(place,{},Date.now()-H)};};
 const places=await withGlobals({fetch:fetchStub},()=>loadWeek(new AbortController().signal));
 assert.equal(places.length,WEEK_PLACES.length);assert.deepEqual(places.filter(p=>p.error).map(p=>p.name),['Clovis']);
 const row=weekTable(places,view('rain')).rows.find(r=>r.name==='Clovis');assert.equal(row.last,-1);assert.equal(row.summary,null);
});

const features=rows=>({features:rows.map(attributes=>({attributes}))});
test('winter severity: highest category wins, both NOAA date styles read, unknown words refused',()=>{
 const row=impact=>({impact,start_time:'18Z 2026/12/24',end_time:'18Z 2026/12/25'});
 const s=severity(features([row('MINOR'),row('MODERATE'),row('WINTER WEATHER AREA')]),'wssi',now);
 assert.equal(s.label,'Moderate impacts');assert.equal(s.start,Date.parse('2026-12-24T18:00:00Z'));
 assert.equal(severity(features([row('WINTER WEATHER AREA')]),'wssi',now).label,'Winter weather area');
 assert.equal(severity(features([]),'wssi',now),null);
 assert.throws(()=>severity(features([row('PURPLE')]),'wssi',now),/changed/);
 assert.throws(()=>severity(features([{...row('MINOR'),end_time:'18Z 2026/12/23'}]),'wssi',now),/ended/);
 const snow=severity(features([{outlook:'Slight (10-39%)',start_time:'2026-12-25 00:00:00',end_time:'2026-12-26 00:00:00'}]),'snow',now);
 assert.equal(snow.label,'Slight chance (10-39%)');
});
test('outlooks keep NOAA calendar days and refuse an old issue',()=>{
 const row={fcst_date:Date.parse('2026-12-23'),start_date:Date.parse('2026-12-29'),end_date:Date.parse('2027-01-02'),prob:90,cat:'Above'},words=['wetter','drier','rain and snow'];
 assert.deepEqual(outlook(features([row]),words,now),{text:'Wetter than normal favored (90% chance or more)',dates:'Dec 29 to Jan 2'});
 assert.throws(()=>outlook(features([{...row,fcst_date:Date.parse('2026-12-18')}]),words,now),/out of date/);
 assert.throws(()=>outlook(features([]),words,now));
});
test('hazards: one line each, days joined, ended ones dropped',()=>{
 const area=(label,start,end)=>({label,start_date:Date.parse(start),end_date:Date.parse(end)});
 assert.deepEqual(hazards([features([area('Heavy Precipitation','2026-12-31','2027-01-02'),area('Heavy Precipitation','2026-12-30','2027-01-01')]),features([area('High Winds','2026-12-20','2026-12-21')])],now),
  [{label:'Heavy precipitation',dates:'Dec 30 to Jan 2'}]);
});
