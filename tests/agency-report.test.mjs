import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {agencyReport,areaLink,mailLink,reportRecipients} from '../site/lib/agency-report.js';
import {burnScarAreas} from '../site/lib/burn-scar-watch.js';
import {contactFor,validateWaterContacts,whoToCall} from '../site/lib/watch-areas.js';

const contacts=JSON.parse(await readFile(new URL('../site/data/water-contacts.json',import.meta.url),'utf8'));
const now=Date.parse('2026-12-30T14:48:00Z'),href='https://cof-rylopez.github.io/fresno-storm-watch/?code=secret#/watch?place=x';
const area={id:'river:los-gatos',name:'Los Gatos Creek',headline:'Forecast to pass its 5.0 ft action stage Fri 1 AM. Now 2.6 ft.',source:'Source: National Weather Service river gauge and forecast.',who:whoToCall(contacts,'river:los-gatos')};
const write=(over={})=>agencyReport({area,to:reportRecipients(area,contacts)[0],asks:reportRecipients(area,contacts)[0].asks,contacts,href,...over},now);

test('reports go to every agency and city named, but not to the County OES that sends them',()=>{
 assert.deepEqual(reportRecipients(area,contacts).map(p=>p.name),['City of Coalinga','State Department of Water Resources','City of Huron']);
 assert.deepEqual(reportRecipients(area,null),[]);
 for(const id of Object.keys(contacts.areas))for(const p of reportRecipients({who:whoToCall(contacts,'river:'+id)},contacts))
  assert.ok(p.asks.length>=3&&new Set(p.asks).size===p.asks.length,`${id} ${p.name}`);
});
test('a report says what, when, why them, what is needed, and links to the area alone',()=>{
 const {subject,body}=write({from:'Test Person'});
 assert.equal(subject,'Los Gatos Creek: what to watch, Wed, Dec 30');
 for(const part of ['To: City of Coalinga','From: Fresno County EOC, Test Person','As of Wed, Dec 30, 6:48 AM Pacific','- Forecast to pass its 5.0 ft action stage Fri 1 AM','- Leads inside the city','- Tell us who will check the levees at Coalinga.','Times without a day are for Wed, Dec 30.','National Weather Service'])assert.ok(body.includes(part),part);
 assert.ok(body.includes('https://cof-rylopez.github.io/fresno-storm-watch/#/watch?place=river%3Alos-gatos'));assert.doesNotMatch(body,/secret/);
 assert.doesNotMatch(write({asks:['  ']}).body,/WHAT WE NEED/);
 assert.equal(areaLink('city:1',href),'https://cof-rylopez.github.io/fresno-storm-watch/#/watch?place=city%3A1');
});
test('alerts in effect are listed, ended ones are not, and a failed check is said',()=>{
 const alert=(name,end)=>({name,alertTiming:{start:now-3600000,end}});
 const {body}=write({alerts:[alert('Flood Watch',now+7200000),alert('Flood Advisory',now-1)],alertsMissing:true});
 assert.match(body,/- NWS Flood Watch: Now until 8:48 AM/);assert.doesNotMatch(body,/Flood Advisory/);assert.match(body,/alert check is missing or failed/);
});
test('every usual report fits in a mail link, and a longer one is refused, not cut',()=>{
 for(const id of Object.keys(contacts.areas)){const a={...area,who:whoToCall(contacts,'river:'+id)};
  for(const to of reportRecipients(a,contacts)){const url=mailLink(write({area:a,to,asks:to.asks,alerts:[{name:'Flood Watch',alertTiming:{start:now,end:now+9e7}}]}));assert.ok(url,`${id} ${to.name}`);}}
 const url=mailLink(write());assert.equal(new URL(url).searchParams.get('body'),write().body.replace(/\n/g,'\r\n'));
 assert.equal(mailLink(write({asks:['x'.repeat(2000)]})),null);
});
test('a burn scar report says the risk is our own check, not a warning',async()=>{
 const reference=JSON.parse(await readFile(new URL('../site/data/burn-scars.json',import.meta.url),'utf8')),garnet=reference.scars[0],n=garnet.drainages.length;
 const rain={id:garnet.id,drainages:n,reached:garnet.drainages.map((_,i)=>i),peakHour:.96,typicalLimit:1.02,over:[n,n],lastHourEnd:'2026-12-30T20:00:00Z',rainOnSnow:{share:0,most:0}};
 const [scar]=burnScarAreas({reference,forecast:{schemaVersion:1,generatedAt:'2026-12-30T14:30:00Z',runs:['2026-12-30T13:00:00Z'],hourEnds:['2026-12-30T19:00:00Z','2026-12-30T20:00:00Z'],scars:[rain]},contacts},now);
 const people=reportRecipients(scar,contacts);assert.deepEqual(people.map(p=>p.short),['Forest Service','PG&E']);
 const report=write({area:scar,to:people[0],asks:people[0].asks});
 assert.match(report.body,/our own check of NOAA forecast rain/);assert.match(report.body,/not an official forecast or a warning/);assert.match(report.body,/Heaviest hour forecast: 1\.0 in/);assert.ok(mailLink(report));
});
test('a slip in the hand-kept requests is refused',()=>{
 assert.equal(contactFor(contacts,{agency:'nobody',role:'x'}),null);
 const broken=change=>{const d=structuredClone(contacts);change(d);assert.throws(()=>validateWaterContacts(d),/invalid/);};
 broken(d=>{d.agencies.dwr.asks=[''];});broken(d=>{delete d.contactAsk;});broken(d=>{d.areas['los-gatos'].bringIn[0].asks=[];});
});
