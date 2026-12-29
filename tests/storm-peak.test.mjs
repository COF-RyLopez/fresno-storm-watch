import test from 'node:test';
import assert from 'node:assert/strict';
import {stormPeak,peakKinds} from '../site/lib/storm-peak.js';
import {worstAlert} from '../site/lib/alert-list.js';
import {nwsBadge} from '../site/lib/command-model.js';

const H=3600000,t=s=>Date.parse(s+':00-08:00'),now=t('2026-12-29T06:30'),first=t('2026-12-29T04:00'); // blocks from Tue 4 AM, four a day
const storm={start:t('2026-12-29T10:00'),end:t('2027-01-02T04:00')};
const series=(values,scale)=>Array.from({length:28},(_,i)=>({start:first+i*6*H,end:first+(i+1)*6*H,value:values===null?null:(values[i]??0)*scale}));
/** Rain and snow in inches, gusts in mph, by six-hour block. */
const place=(name,{rain={},snow={},gust={},issued=now-H,holes=[]}={})=>{
 const rows={rain:series(rain,25.4),snow:series(snow,25.4),gust:series(gust,1.609344)};
 for(const [field,i] of holes)rows[field][i].value=null;
 return {name,error:null,issued,rows};
};
const down=name=>({name,error:'Not available',issued:null,rows:{}});
const line=(places,over={},at=now)=>stormPeak(places,{...storm,...over},at).line;

test('the headline names the place with the most rain on the heaviest day, and its heaviest hours',()=>{
 const places=[place('Fresno',{rain:{4:.3,5:.4}}),place('Auberry',{rain:{4:1,5:1.5,8:.9}})],p=stormPeak(places,storm,now);
 assert.equal(p.line,'Most rain Wed near Auberry, heaviest 10 AM to 4 PM');assert.equal(p.at,t('2026-12-30T10:00'));
 assert.match(p.detail,/2\.5 in at Auberry, Wednesday, Dec 30, heaviest Wed 12\/30, 10 AM to 4 PM/);assert.match(p.detail,/2 places in the NWS Hanford forecast/);
 assert.equal(line([place('Fresno',{rain:{0:1}})],{start:now-H}),'Most rain Tue near Fresno, heaviest now until 10 AM');
});
test('days outside the storm do not count',()=>{
 assert.equal(line([place('Fresno',{rain:{5:.5,18:3}})]),'Most rain Wed near Fresno, heaviest 10 AM to 4 PM');
 assert.match(line([place('Fresno',{rain:{5:.5,18:3}})],{end:null}),/^Most rain Sat/,'no stated end reaches as far as the forecast');
});
test('ties are named, never picked between',()=>{
 const one=place('Auberry',{rain:{5:1.51}}),same=place('Hume Lake',{rain:{5:1.49}}),later=place('Reedley',{rain:{6:1.5}});
 assert.equal(line([one,same]),'Most rain Wed near Auberry and Hume Lake, heaviest 10 AM to 4 PM');
 assert.equal(line([one,later]),'Most rain Wed near Auberry and Reedley','different hours are left out');
 assert.equal(line([one,same,later]),'Most rain Wed near 3 places');
 assert.equal(line([place('Auberry',{rain:{5:1.5,9:1.5}})]),'Most rain Wed and Thu near Auberry');
 assert.equal(line([place('Auberry',{rain:{4:1,5:1.02,6:.3}})]),'Most rain Wed near Auberry, heaviest 4 AM to 4 PM','hours that tie run together');
 assert.equal(line([place('Auberry',{rain:{4:1,6:1}})]),'Most rain Wed near Auberry','apart, neither is picked');
});
test('missing data is said, never read as zero',()=>{
 const ok=place('Fresno',{rain:{5:.5}});
 assert.equal(line([ok,down('Hume Lake')]),'Most rain Wed near Fresno, heaviest 10 AM to 4 PM (1 of 2 places not checked)');
 assert.match(line([ok,place('Hume Lake',{rain:{5:4},holes:[['rain',6]]})]),/near Fresno.*\(1 of 2 places not checked\)/);
 assert.match(line([ok,place('Hume Lake',{rain:{5:4},holes:[['snow',6]]})]),/\(1 of 2 places not checked\)/,'rain cannot be told from snow without the snow forecast');
 assert.match(line([place('Fresno',{rain:{5:.5},holes:[['rain',13]]})]),/\(Fri not forecast yet\)$/);
 assert.equal(line([down('Fresno'),down('Hume Lake')]),'Most rain: place and hours not available');
 assert.equal(line([place('Fresno',{rain:{5:2},issued:now-25*H})]),'Most rain: place and hours not available','an old forecast names nothing');
 assert.equal(line([place('Fresno'),down('Hume Lake')]),'Most rain: could not be fully checked');
 assert.equal(line([place('Fresno',{rain:{5:.02}})]),'','little everywhere says nothing');
 assert.equal(line(null),'','nothing until the forecast is in');
});
test('melted snow is not called rain, and rain before the snow still counts',()=>{
 const valley=place('Fresno',{rain:{5:.5}});
 assert.match(line([valley,place('Huntington Lake',{rain:{4:2,5:2},snow:{4:15,5:14}})]),/near Fresno/);
 assert.equal(line([valley,place('Shaver Lake',{rain:{4:2.7,7:.6},snow:{7:1.8}})]),'Most rain Wed near Shaver Lake, heaviest 4 AM to 10 AM');
});
test('the alerts decide whether rain, snow or wind is the question',()=>{
 assert.equal(peakKinds(['Blizzard Warning','Flood Watch'])[0],'rain');assert.equal(peakKinds(['Winter Storm Warning'])[0],'snow');
 assert.equal(peakKinds(['Winter Storm Warning'],true)[0],'rain');assert.deepEqual(peakKinds(['High Wind Watch']),['gust']);assert.equal(peakKinds([])[0],'rain');
 const places=[place('Huntington Lake',{rain:{5:1},snow:{5:12},gust:Object.fromEntries(Array.from({length:28},(_,i)=>[i,i===5?52:20]))})];
 assert.equal(line(places,{kinds:['snow','rain']}),'Most snow Wed near Huntington Lake, heaviest 10 AM to 4 PM');
 assert.equal(line(places,{kinds:['gust']}),'Strongest gusts Wed near Huntington Lake, 10 AM to 4 PM');
});

const alert=(name,start=0)=>({id:name,kind:'alert',name,alertTiming:{start,end:null}});
test('the header names the most serious alert, in NWS order within warnings, watches and advisories',()=>{
 const worst=(...n)=>worstAlert(n.map(x=>alert(x)))?.name;
 assert.equal(worst('Wind Advisory','Flood Watch','Blizzard Warning'),'Blizzard Warning');
 assert.equal(worst('Freeze Warning','Blizzard Warning','Flash Flood Warning','Flood Warning'),'Flash Flood Warning');
 assert.equal(worst('Dense Fog Advisory','Flood Watch'),'Flood Watch');assert.equal(worst('Freeze Warning','Evacuation Immediate'),'Evacuation Immediate');
 assert.equal(worst('Something New Warning','Flood Watch'),'Something New Warning');assert.equal(worst('Freeze Warning','Something New Warning'),'Freeze Warning');
 assert.equal(worst('Special Weather Statement','Wind Advisory'),'Wind Advisory');assert.equal(worst(),undefined);
 const b=nwsBadge([alert('Flood Watch'),alert('Blizzard Warning'),{id:'x',kind:'power',name:'Outage'}],{checked:now,now});
 assert.deepEqual([b.count,b.worst,b.tone],[2,'Blizzard Warning','warning']);assert.match(b.label,/2 alerts in all, most serious: Blizzard Warning/);
 const old=nwsBadge([alert('Blizzard Warning')],{checked:now-60*60000,now});
 assert.equal(old.tone,'gap');assert.doesNotMatch(old.label,/most serious/);
});
