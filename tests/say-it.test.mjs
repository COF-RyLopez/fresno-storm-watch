import test from 'node:test';
import assert from 'node:assert/strict';
import {spoken,areaFacts,alertFacts,alertAsk,countyFacts,heaviestRain,sayIt} from '../site/lib/say-it.js';

const now=Date.parse('2026-12-31T15:00:00Z'),HOUR=3600000,sat=Date.parse('2027-01-02T12:00:00Z');
const blizzard={id:'nws:b',kind:'alert',name:'Blizzard Warning',alertZones:['CAZ327'],alertTiming:{start:now-HOUR,end:sat},
 guidance:{what:'Heavy snow and gusty winds expected above 6,000 feet. Total snow accumulations of 2 to 4 feet above 6,000 feet and 7 to 10 feet above 8,000 feet. Winds gusting as high as 70 mph, mainly above 8,000 feet.',impacts:'Travel could be very difficult to impossible.',instruction:'Travel should be restricted to emergencies only. If you must travel, have a winter survival kit with you. If you get stranded, stay with your vehicle.'}};
const flood={id:'nws:f',kind:'alert',name:'Flood Watch',alertZones:['CAZ327'],alertTiming:{start:now-HOUR,end:sat},guidance:{what:'Flooding is possible.'}};
const scar={id:'burn-scar:basin',name:'Basin burn scar',who:{cities:[]},spokenPlace:'Trimmer Springs Road, below the Basin burn scar.',card:{source:'Our estimate',headline:'Mudslides possible Thu and Fri',text:''},
 official:'NWS Hanford rating for the Sierra, all hazards: Thu Extreme and Fri Moderate (issued Wed 6:44 AM).'};
const creek={id:'river:x',name:'Los Gatos Creek',who:{cities:[{name:'Coalinga'}]},card:{source:'NWS forecast',headline:'Forecast to pass its action stage Fri 1 AM',text:'Forecast high 5.4 ft, Fri 4 AM.'}};
const part=(out,label)=>out.parts.find(p=>p.label===label)?.text;

test('short forms are spelled out, and nothing else changes',()=>{
 assert.equal(spoken('Thu and Fri. Up to 10 ft, 1.1 in by Sat 4 AM, 70 mph on Trimmer Springs Rd'),'Thursday and Friday. Up to 10 feet, 1.1 inches by Saturday 4 AM, 70 miles an hour on Trimmer Springs Road');
 assert.equal(spoken('its 5.0 ft action stage'),'its 5.0-foot action stage');assert.equal(spoken('3 in the county'),'3 in the county');
});
test('an area is said in six parts, in order, without our own labels',()=>{
 const out=sayIt({facts:areaFacts(scar),form:'phone',to:'County Roads',ask:'Check the crossings, if it is safe',callback:'the EOC at 555-0100'},now);
 assert.deepEqual(out.parts.map(p=>p.label),['What','Where','When','Who says so','What to do','How to reply']);
 assert.equal(part(out,'What'),'County Roads, this is the Fresno County EOC. Mudslides are possible.');assert.equal(part(out,'When'),'Thursday and Friday.');
 assert.equal(part(out,'Who says so'),'The Weather Service rates the Sierra Thursday Extreme and Friday Moderate for all storm hazards, issued Wednesday 6:44 AM. The mudslide risk is our own estimate, not a warning.');
 assert.match(out.copy,/Please read that back to me\.$/);assert.doesNotMatch(out.copy,/Raised/);
 const wet=areaFacts(creek);assert.equal(wet.what,'Los Gatos Creek is forecast to pass its action stage. Forecast high 5.4 ft, Fri 4 AM.');assert.equal(wet.when,'Fri 1 AM');assert.match(wet.where,/affects Coalinga/);
 const lost=areaFacts({...scar,official:'The NWS risk rating could not be read. Check weather.gov/hnx.'});assert.match(lost.source,/^The NWS risk rating could not be read/);
 const warned=areaFacts({...scar,card:{source:'NWS warning',headline:'Flash Flood Warning in effect',text:''}});assert.equal(warned.what,'Flash Flood Warning in effect. Mudslides are possible');assert.match(warned.source,/The warning is from the Weather Service\.$/);
});
test('an alert keeps the NWS words, amounts and first instructions',()=>{
 const out=sayIt({facts:alertFacts(blizzard,now),form:'text',ask:alertAsk(blizzard)},now);
 assert.match(part(out,'What'),/Up to 10 feet of snow and gusts up to 70 miles an hour above 8,000 feet\. Travel could be very difficult to impossible\.$/);
 assert.equal(part(out,'When'),'Now until Saturday 4 AM.');assert.equal(part(out,'What to do'),'Travel should be restricted to emergencies only. If you must travel, have a winter survival kit with you.');
 assert.match(out.copy,/^Fresno County EOC, Thursday 7 AM: Blizzard Warning/);assert.doesNotMatch(out.copy,/read that back/);assert.equal(part(out,'How to reply'),undefined);
});
test('the county version leads with the alerts, gives the rating, and is short enough to read out',()=>{
 const input={alerts:[flood,blizzard],areas:[scar,creek],risk:{line:'NWS risk today: Sierra Extreme, Valley Major',detail:'NWS Hanford rating for all storm hazards, issued Wed 6:44 AM'},peak:'Most rain Thu near Hume Lake, heaviest 10 AM to 4 PM',flood:'Flash flood risk Thu: moderate, 40% or more in places',until:'until Sat 4 AM',alertsMissing:false};
 const out=sayIt({facts:countyFacts(input,now),form:'briefing'},now);
 assert.match(part(out,'What'),/^A Blizzard Warning and a Flood Watch are in effect\..*Flash flood risk Thursday: moderate\.$/);
 assert.match(part(out,'Where'),/Mudslides are possible at the Basin burn scar\. High water to watch: Los Gatos Creek\.$/);
 assert.equal(part(out,'Who says so'),'The Weather Service rates the risk today: Sierra Extreme, Valley Major, issued Wednesday 6:44 AM. The mudslide risk is our own estimate.');
 assert.equal(part(out,'What to do'),undefined,'a decision is never made up');assert(out.seconds<=45,`${out.seconds} seconds`);assert.match(out.copy,/^Fresno County EOC briefing, as of Thursday 7 AM\nWhat: /);
});
test('what was not checked is said and never read as quiet',()=>{
 const none={alerts:[],areas:[],risk:null,peak:'',flood:'',until:''};
 const failed=sayIt({facts:countyFacts({...none,alertsMissing:true,unread:['burn scars']},now),form:'briefing',alertsMissing:true},now);
 assert.doesNotMatch(failed.copy,/No Weather Service alert|No place/);assert.match(failed.copy,/Not checked yet: burn scars\. Our latest alert check did not finish, so confirm at weather\.gov\./);
 assert.match(sayIt({facts:countyFacts({...none,alertsMissing:false},now),form:'briefing'},now).copy,/No Weather Service alert is out.*\n.*does not mean all clear/);
 const block=(i,value)=>({start:now+i*6*HOUR,end:now+(i+1)*6*HOUR,value});
 assert.equal(heaviestRain({blocks:[block(0,.2),block(1,1.1)]},now),'Heaviest rain there is Thursday 1 PM to 7 PM');
 assert.match(heaviestRain(null,now),/could not be checked/);assert.match(heaviestRain({blocks:[block(0,null),block(1,1)]},now),/could not be checked/);assert.match(heaviestRain({blocks:[block(0,0)]},now),/Little or no rain/);
});
