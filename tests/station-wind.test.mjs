import test from 'node:test';
import assert from 'node:assert/strict';
import {compareNearby,measuredLine,sensorDoubt,stationFeatures,validateStationWind,windSummary} from '../site/lib/station-wind.js';
import {collectStationWind,listStations,stationName,stationRow} from '../scripts/collect-station-wind.mjs';

const H=3600000,now=Date.parse('2026-12-31T17:00:00Z');
const row=(id,o={})=>({id,name:id,by:'PG&E station',lon:-119.2,lat:37,ft:6000,wind:[now-600000,10],gust:[now-600000,20],high:[now-5*H,30],doubt:null,...o});
const file=rows=>({schemaVersion:1,generatedAt:new Date(now).toISOString(),rows,known:[]});
const kmh=mph=>mph===null?null:mph*1.609344;
const reading=(ago,speed,gust,{dir=180,qc='S',unit='wmoUnit:km_h-1'}={})=>({properties:{timestamp:new Date(now-ago*H).toISOString(),provider:'MesoWest',subProvider:'PGE',
 windSpeed:{value:kmh(speed),unitCode:unit,qualityControl:'V'},windGust:{value:kmh(gust),unitCode:unit,qualityControl:gust===null?'Z':qc},windDirection:{value:dir}}});
const place={id:'T1',name:'Test',lon:-119.2,lat:37,ft:6000};

test('a station row keeps the latest wind, latest gust and 24-hour high, each with its own time',()=>{
 const r=stationRow(place,{features:[reading(.2,12,null),reading(.5,11,24),reading(9,20,51),reading(30,40,90)]},now);
 assert.deepEqual(r.wind,[now-.2*H,12]);assert.deepEqual(r.gust,[now-.5*H,24]);
 assert.deepEqual(r.high,[now-9*H,51],'older than a day does not count');assert.equal(r.by,'PG&E station');
 assert.equal(stationRow(place,{features:[reading(1,null,null)]},now),null,'no wind sensor, no row');
 assert.equal(stationRow(place,{features:[reading(1,10,null)]},now).high,null,'a missing gust is not zero');
 assert.equal(stationRow(place,{features:[reading(1,10,80,{qc:'X'})]},now).gust,null,'a value NWS rejected is not used');
 assert.equal(stationRow(place,{features:[reading(1,10,80,{unit:'wmoUnit:m_s-1'})]},now),null,'an unexpected unit is not guessed');
});
test('gusts that keep arriving without a wind speed mark the sensor; a few do not',()=>{
 const list=(n,without)=>Array.from({length:n},(_,i)=>({time:now-(n-i)*H/2,speed:i<without?null:10,gust:60,dir:i}));
 assert.equal(sensorDoubt(list(20,20)),'speed');assert.equal(sensorDoubt(list(20,8)),null,'San Joaquin Ridge, 76 mph, lost a third of its speeds');
 assert.equal(sensorDoubt(list(3,3)),null,'too few to judge');
});
test('six hours without movement marks the sensor, whatever it read before',()=>{
 const still=(hours,dir=()=>176)=>[{time:now-20*H,speed:18,gust:55,dir:200},...Array.from({length:hours+1},(_,i)=>({time:now-(hours-i)*H,speed:0,gust:i%2?0:null,dir:dir(i)}))];
 assert.equal(sensorDoubt(still(8)),'still');assert.equal(sensorDoubt(still(4)),null);
 assert.equal(sensorDoubt(still(8,i=>i*20)),null,'the vane is turning');assert.equal(sensorDoubt([]),null);
});
test('a very high gust far above three close stations of similar height is marked; a lone ridge is not',()=>{
 const near=[1,2,3].map(i=>row('N'+i,{lat:37+i/50,high:[now-H,28]}));
 const high=row('HI',{high:[now-H,110]});
 assert.equal(compareNearby([high,...near])[0].doubt,'near');
 assert.equal(compareNearby([high,...near.slice(1)])[0].doubt,null,'two neighbors are not enough');
 assert.equal(compareNearby([high,...near.map(r=>({...r,ft:3000}))])[0].doubt,null,'a ridge is not compared with the valley');
 assert.equal(compareNearby([row('HI',{high:[now-H,65]}),...near])[0].doubt,null,'65 over 28 can be real');
});
test('the highest gust leaves doubtful sensors out and judges each reading by its age',()=>{
 const rows=[row('A',{gust:[now-H,33]}),row('Bad',{gust:[now-H,120],high:[now-H,147],doubt:'speed'}),row('Old',{gust:[now-3*H,60],high:[now-3*H,60]}),
  row('Iced',{gust:[now-H,0],high:[now-20*H,75],doubt:'still'})];
 const s=windSummary(file(rows),now);
 assert.deepEqual([s.now.name,s.now.mph],['A',33]);assert.deepEqual([s.day.name,s.day.mph],['Iced',75],'it was moving then');
 assert.equal(measuredLine(file(rows),now),'Highest measured: 33 mph at A, 8 AM');
 assert.equal(measuredLine(file(rows),now+5*H),'','old readings are not "now"');assert.equal(windSummary(file(rows),now+30*H).day,null);
});
test('the map: every live station has a dot, only a gust of 25 mph or more gets a number, and only the highest is named',()=>{
 const rows=[row('A'),row('B',{lon:-119.4,gust:[now-H,24.6]}),row('C',{lon:-119.3,gust:[now-H,58]}),row('Ridge',{gust:[now-H,90],doubt:'near'}),row('NoGust',{gust:null,high:null}),row('Bad',{gust:[now-H,120],doubt:'speed'}),row('Iced',{gust:[now-H,0],doubt:'still'}),row('Gone',{wind:[now-9*H,5],gust:null})];
 const f=stationFeatures(file(rows),()=>({mph:22.4,when:'10 AM'}),now),labels=f.filter(x=>x.properties.bubble).map(x=>x.properties.label);
 assert.deepEqual(labels,['25','58','90?','?','?']);assert.equal(f.filter(x=>!x.properties.bubble).length,7);
 assert.deepEqual(f.filter(x=>x.properties.place).map(x=>x.properties.place),['Highest: C']);
 const words=id=>f.find(x=>x.properties.id===`station-dot:${id}`).properties.readout;
 assert.match(words('A'),/^A · gust 20 mph, light\nMeasured 8:50 AM · PG&E station · 6,000 ft\nHighest in 24 hours: 30 mph, 4 AM\nForecast here for 10 AM: 22 mph \(HRRR model\)$/);
 assert.match(words('B'),/gust 25 mph, gusty/);assert.match(words('C'),/gust 58 mph, damaging/);
 assert.match(words('NoGust'),/wind 10 mph, no gust reported/);assert.match(words('Bad'),/Doubtful: /);
});
test('one line says what the whole map shows, worst first, without doubtful sensors',()=>{
 const say=(...gusts)=>windSummary(file([...gusts.map((g,i)=>row('S'+i,{gust:[now-H,g]})),row('Bad',{gust:[now-H,120],doubt:'speed'}),row('Iced',{gust:[now-H,0],doubt:'still'})]),now).picture;
 assert.equal(say(3,24),'Light wind at all 2 stations');assert.equal(say(3,30),'Gusty at 1 of 2 stations, light at the rest');
 assert.equal(say(3,30,46,60),'Damaging at 1 of 4 stations, strong at 1, gusty at 1, light at the rest');assert.equal(say(50),'Strong at 1 of 1 stations');assert.equal(say(),'');
});
test('when most stations send no gusts, the few that do never speak for the county',()=>{
 const quiet=i=>row('Q'+i,{gust:[now-3*H,20],wind:[now-H,i]}),rows=[row('A',{gust:[now-H,10]}),...[1,2,15].map(quiet)];
 const s=windSummary(file(rows),now);
 assert.equal(s.line,'No recent gusts from 3 of 4 stations. Highest steady wind 15 mph, Q15, 8 AM');assert.equal(s.shown.name,'Q15');
 assert.equal(measuredLine(file(rows),now),'Measured: no recent gusts from 3 of 4 stations. Highest steady wind 15 mph, Q15, 8 AM');
 assert.match(windSummary(file([row('A',{gust:[now-H,40]}),...rows.slice(1)]),now).line,/Highest gust sent 40 mph, A, 8 AM$/,'a strong gust still counts');
 assert.equal(windSummary(file([row('A'),row('B'),quiet(9)]),now).gap,false);
 assert.equal(windSummary(file([row('A')]),now).line,'Light wind at all 1 stations. Highest 20 mph, A, 8:50 AM');
});
test('names read like places',()=>{
 for(const [raw,name] of [['SCE Point Rd','Point Rd'],['PANOCHE ROAD','Panoche Road'],['HUNTINGTON LAKE NEAR BIG CREEK 2NE  (HNT)','Huntington Lake'],['DW1297 Clovis','Clovis'],['Haas Power House EMS','Haas Power House'],['Fresno, Fresno Air Terminal','Fresno Air Terminal'],['','Weather station']])assert.equal(stationName(raw),name);
});

const reply=body=>new Response(JSON.stringify(body));
const listed=n=>Array.from({length:n},(_,i)=>({geometry:{coordinates:[-119.5,36.7]},properties:{stationIdentifier:'S'+i,name:'S'+i,county:'https://api.weather.gov/zones/county/CAC019',elevation:{value:100}}}));
const api=({n=50,fail=()=>false}={})=>async url=>{
 if(url.includes('/observations?')){const id=url.split('/')[4];if(fail(id))throw Error('down');return reply({features:[reading(.5,10,20)]});}
 return reply(url.includes('cursor')?{features:[]}:{features:[...listed(n),{geometry:null,properties:{stationIdentifier:'X',county:'CAC107'}}],pagination:{next:'https://api.weather.gov/stations?cursor=2'}});
};
test('collection: a new list only adds stations, and a list with too few is refused',async()=>{
 const first=await collectStationWind({fetchImpl:api(),now});assert.equal(first.rows.length,50);assert.equal(first.failed,0);
 const later=await collectStationWind({previous:first,fetchImpl:api({n:45}),now:now+25*H});assert.equal(later.known.length,50);
 await assert.rejects(listStations(api({n:5})),/unexpectedly short/);
});
test('collection: one failed station keeps its last reading; most failing stops the update',{timeout:60000},async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const tick=setInterval(()=>t.mock.timers.tick(1000),1);t.after(()=>clearInterval(tick));
 const first=await collectStationWind({fetchImpl:api(),now});
 const next=await collectStationWind({previous:first,fetchImpl:api({fail:id=>id==='S1'}),now:now+H});
 assert.equal(next.failed,1);assert.deepEqual(next.rows.find(r=>r.id==='S1').gust,first.rows.find(r=>r.id==='S1').gust);
 await assert.rejects(collectStationWind({previous:first,fetchImpl:api({fail:()=>true}),now:now+H}),/failed for 50 of 50/);
});
test('a file in another form is refused',()=>{
 assert.throws(()=>validateStationWind(file([row('A',{gust:[now,-5]})]),now));assert.throws(()=>validateStationWind(file([row('A',{doubt:'odd'})]),now));
 assert.equal(validateStationWind(file([row('A')]),now).rows.length,1);
});
