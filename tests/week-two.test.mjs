import test from 'node:test';
import assert from 'node:assert/strict';
import {hazardLine,loadWeekTwo,readHazardKml,weekTwoLines,WEEK_TWO_FILES} from '../site/lib/week-two.js';
import {powerScope} from '../site/lib/power-geometry.js';

const now=Date.parse('2026-12-31T19:30:00Z'),DAY=86400000;
// A square county around Fresno, Kerman and Clovis, but not Coalinga.
const county={type:'Polygon',coordinates:[[[-120.2,36.5],[-119.5,36.5],[-119.5,37],[-120.2,37],[-120.2,36.5]]]},scope=powerScope({rings:county.coordinates});
const ring=(w,s,e,n)=>`<Polygon><outerBoundaryIs><LinearRing><coordinates> ${[[w,s],[e,s],[e,n],[w,n],[w,s]].map(p=>p.join(',')+',0').join(' ')} </coordinates></LinearRing></outerBoundaryIs></Polygon>`;
const row=(k,v)=>`<tr>\n<td>${k}</td>\n<td>${v}</td>\n</tr>`;
const mark=(label,start,end,shape,start2='&lt;Null&gt;',end2='&lt;Null&gt;')=>`<Placemark id="1"><name>${label}</name><description><![CDATA[<table>${row('FID',0)}${row('Label',label)}${row('Start_Date',start)}${row('End_Date',end)}${row('Start_Dt2',start2)}${row('End_Dt2',end2)}</table>]]></description><MultiGeometry>${shape}</MultiGeometry></Placemark>`;
const kml=(...marks)=>`<?xml version="1.0"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${marks.join('')}</Document>\n</kml>\n`;
const fresno=ring(-119.9,36.6,-119.75,36.78),wide=ring(-125,30,-115,40),away=ring(-100,30,-90,35);
const rain=WEEK_TWO_FILES[1],flood=WEEK_TWO_FILES[0],line=(source,...marks)=>hazardLine(readHazardKml(kml(...marks)),source,scope,now);

test('the highest risk that touches the county is given, with its days, chance and places',()=>{
 const slight=mark('Slight Risk of Heavy Precipitation','1/8/2027','1/14/2027',wide),moderate=mark('Moderate Risk of Heavy Precipitation','1/8/2027','1/12/2027',fresno);
 assert.deepEqual(line(rain,slight,moderate),{name:'heavy precipitation',risk:'moderate',text:'Moderate risk of heavy precipitation (over 40%), Jan 8 to Jan 12: Fresno'});
 assert.equal(line(rain,slight).text,'Slight risk of heavy precipitation (over 20%), Jan 8 to Jan 14: across the county');
 assert.equal(line(rain,mark('Moderate Risk of Heavy Precipitation','1/8/2027','1/12/2027',away)),null);
 assert.match(line(rain,mark('High Risk of Heavy Precipitation','1/8/2027','1/8/2027',ring(-119.6,36.9,-119.4,36.99),'1/11/2027','1/13/2027')).text,/^High risk .*\(over 60%\), Jan 8 and Jan 11 to Jan 13: part of the county$/);
});
test('flooding comes without a level, and the other shapes in its file are left to the risk file',()=>{
 assert.equal(line(flood,mark('Flooding Possible','1/8/2027','1/14/2027',fresno),mark('Heavy Precipitation','1/8/2027','1/12/2027',wide)).text,'Flooding possible, Jan 8 to Jan 14: Fresno');
 assert.equal(line(flood,mark('Heavy Precipitation','1/8/2027','1/12/2027',wide)),null);
 assert.equal(line(flood,mark('Flooding Possible','12/20/2026','12/30/2026',wide)),null,'an ended period is dropped');
});
test('a file that is cut off or changed is refused, not read as no risk',()=>{
 assert.throws(()=>readHazardKml(kml().slice(0,-10)),/incomplete/);assert.throws(()=>readHazardKml('<html>Not found</html>'),/incomplete/);
 assert.throws(()=>readHazardKml(kml(mark('Slight Risk of Heavy Precipitation','Jan 8','1/12/2027',wide))),/changed/);
 assert.throws(()=>readHazardKml(kml(mark('Slight Risk of Heavy Precipitation','1/8/2027','1/12/2027',''))),/changed/);
 assert.throws(()=>line(rain,mark('Enhanced Risk of Heavy Precipitation','1/8/2027','1/12/2027',wide)),/levels changed/);
 assert.deepEqual(readHazardKml(kml()),[]);
});
test('each file fails on its own and is named; an old one is not used',async()=>{
 const files={'prcp_D8_14.kml':kml(),'prcp_prob_D8_14.kml':kml(mark('Slight Risk of Heavy Precipitation','1/8/2027','1/14/2027',wide)),'snow_prob_D8_14.kml':kml(),'wind_prob_D8_14.kml':kml()};
 const from=(age={},gone=[])=>async url=>{const name=url.split('/').at(-1);return new Response(gone.includes(name)?'':files[name],{status:gone.includes(name)?404:200,headers:{'last-modified':new Date(now-(age[name]??.02)*DAY).toUTCString()}});};
 const load=fetchImpl=>loadWeekTwo(new AbortController().signal,Promise.resolve(county),{fetchImpl,now});
 const whole=await load(from());assert.deepEqual(whole.missing,[]);assert.deepEqual(weekTwoLines(whole),['Slight risk of heavy precipitation (over 20%), Jan 8 to Jan 14: across the county.']);
 const part=await load(from({'prcp_D8_14.kml':6},['wind_prob_D8_14.kml']));
 assert.deepEqual(part.missing,['flooding','high winds']);assert.equal(weekTwoLines(part).at(-1),'Could not be checked: flooding and high winds.');
 const none=await load(from({},Object.keys(files)));assert.equal(none.posted,null);assert.deepEqual(weekTwoLines(none),['Not available right now.']);assert.deepEqual(weekTwoLines(null),['Not available right now.']);
 files['prcp_prob_D8_14.kml']=kml();assert.deepEqual(weekTwoLines(await load(from())),['No hazard area touches the county.']);
 assert.deepEqual(weekTwoLines(await load(from({'snow_prob_D8_14.kml':6}))),['Could not be checked: heavy snow.'],'never "no hazard" with a file unread');
});
