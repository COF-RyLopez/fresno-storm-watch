import test from 'node:test';
import assert from 'node:assert/strict';
import {collectBasinRain,dailyLevels,parseQpfTable,sixHourLevels} from '../scripts/collect-basin-rain.mjs';
import {BASINS,BASIN_IDS,BASIN_MAX_AGE,basinRow,shareAbove,snowText,validateBasinRain} from '../site/lib/basin-rain-model.js';

const HOUR=3_600_000,start=Date.UTC(2026,11,29,12),issued=start+9*HOUR,now=issued+HOUR;
const stamp=t=>{const d=new Date(t).toISOString();return `${d.slice(5,7)}/${d.slice(8,10)}/${d.slice(0,4)} ${d.slice(11,16)}`;};
const rain=Array.from({length:24},(_,k)=>k===5?1.2:k<12?.3:.1);
const table=(row=rain,at=issued)=>[`Forecast Issued:,${stamp(at)} UTC,x`,['Start Time (UTC)','','',...row.map((_,k)=>stamp(start+k*6*HOUR)),''].join(','),'ID,Forecast Group,Name',...BASIN_IDS.map(id=>[id,'Tulare','NAME',...row.map(v=>v.toFixed(2))].join(','))].join('\n');
const levels=[6,6.6,6.7,7,8,8.3,8.4,8.1,7.4,6.8,6.8,7.5,7.6];
const hd0=(row=rain)=>'<pre>'+BASIN_IDS.map(id=>`${id} ${row.slice(0,12).map(v=>v.toFixed(2)).join('/')}: 4.80`).join('\n')+'\n.END\n'+BASIN_IDS.map(id=>`${id}  ${levels.map(v=>v.toFixed(1)).join('/ ')}`).join('\n')+'</pre>';
const daily=[0,1,2,3,4,5].map(d=>rain.slice(d*4,d*4+4).reduce((a,b)=>a+b,0));
const hd6=(row=daily)=>'<pre>'+BASIN_IDS.map(id=>`${id}   ${row.map(v=>v.toFixed(1)).join('  ')}         6.9  8.0  7.2  6.4  5.7  7.3`).join('\n')+'</pre>';
const server=({csv=table(),six=hd0(),days=hd6()}={})=>async url=>{
 const body=url.includes('.csv')?csv:url.includes('HD0')?six:days;
 return body===null?new Response('secret detail',{status:503}):new Response(body);
};

test('rain and freezing levels come from one issue',async()=>{
 const s=await collectBasinRain({fetchImpl:server(),now});
 assert.equal(s.error,null);assert.equal(s.basins.length,6);
 const b=s.basins[0];assert.deepEqual(b.rain,rain);
 assert.equal(b.freezing[0],6000,'the lower end of the block');assert.equal(b.freezing[4],8000);
 assert.equal(b.freezing[12],6400,'daily value after day three');assert.equal(b.freezing[20],7300);
});
test('freezing levels from another issue are not mixed in',async()=>{
 const other=rain.map((v,k)=>k===2?v+.4:v);
 const s=await collectBasinRain({fetchImpl:server({six:hd0(other)}),now});
 assert.equal(s.basins[0].freezing[4],8000,'falls back to the daily value for Wednesday');assert.equal(s.basins[0].freezing[0],6900);
 const none=await collectBasinRain({fetchImpl:server({six:hd0(other),days:hd6(daily.map(v=>v+1))}),now});
 assert(none.basins[0].freezing.every(v=>v===null));
 assert.equal(basinRow(none,{id:'MLPC1',name:'Mill'},now).freezing,'Not given');
 assert.equal(sixHourLevels('','MLPC1',rain),null);assert.equal(dailyLevels('','MLPC1',rain),null);
});
test('a failed, changed or old table keeps the last good one',async()=>{
 const first=await collectBasinRain({fetchImpl:server(),now});
 const down=await collectBasinRain({previous:first,fetchImpl:server({csv:null}),now});
 assert.equal(down.error,'CNRFC basin rain HTTP 503');assert.deepEqual(down.basins,first.basins);
 const odd=await collectBasinRain({previous:first,fetchImpl:server({csv:table().replace('MLPC1','XXXX1')}),now});
 assert.match(odd.error,/unexpected layout/);assert.equal(odd.issued,issued);
 const old=await collectBasinRain({fetchImpl:server(),now:issued+BASIN_MAX_AGE+HOUR});
 assert.match(old.error,/too old/);assert.deepEqual(old.basins,[]);
 assert.throws(()=>parseQpfTable(table().replace('0.30','-9.9')),/layout/,'a missing amount is never zero');
});
test('the row totals what is left of the next three days',async()=>{
 const s=await collectBasinRain({fetchImpl:server(),now}),row=basinRow(s,{id:'MLPC1',name:'Mill Creek'},now);
 // Block 0 (4 to 10 AM) is over; blocks 1 to 13 remain in the window.
 assert.equal(row.total,'4.4 in');assert.equal(row.freezing,'6,400 to 8,300 ft');
 assert.equal(row.heaviest,'Heaviest: 1.2 in from Wed 10 AM to Wed 4 PM.');
 assert.match(row.days[0],/^Rest of Tue: 0\.9 in, freezing level 6,600 to 7,000 ft$/);assert.equal(row.days.length,6);
 assert.match(row.snowText,/Mostly rain\. Snow is possible above about 5,400 ft, the highest 2%/);
 assert.equal(basinRow(s,{id:'LGCC1',name:'x'},now).snow,'rain');
 assert.equal(basinRow(s,{id:'RJQC1',name:'x'},now),null);assert.equal(basinRow(s,{id:'MLPC1',name:'x'},issued+BASIN_MAX_AGE+1),null);
});
test('snow wording follows how much of the basin is high enough',()=>{
 for(const [id,b] of Object.entries(BASINS)){assert.equal(shareAbove(id,b.top),0);assert(b.above.every((v,i)=>!i||v<=b.above[i-1]));}
 assert.equal(shareAbove('MLPC1',2250),(64.6+45.3)/2);assert.equal(shareAbove('MLPC1',1500),null);
 assert.equal(snowText('MLPC1',4000).kind,'mixed');assert.match(snowText('MLPC1',2000).text,/most of the basin/);
 assert.equal(snowText('LTDC1',5000).kind,'rain');assert.equal(snowText('MLPC1',null).kind,'unknown');
});
test('altered snapshots are refused',async()=>{
 const s=await collectBasinRain({fetchImpl:server(),now});
 for(const change of [x=>x.basins[0].rain[3]=null,x=>x.basins[0].rain.pop(),x=>x.basins[1].id='MLPC1',x=>x.basins[0].freezing[2]=-5,x=>x.issued=now+HOUR,x=>x.start+=HOUR]){
  const bad=structuredClone(s);change(bad);assert.throws(()=>validateBasinRain(bad,now));
 }
});
