import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {nwsAlertColor} from '../site/lib/nws-alert-colors.js';
import {focusCard} from '../site/lib/focus-card.js';
import {FLOOD_COLORS} from '../site/lib/river-model.js';
import {GAUGE_STATES} from '../site/lib/command-gauge.js';
import {CREEK_COLORS,creekLevel,stageColor} from '../site/lib/creek-map.js';

const now=Date.parse('2026-12-31T18:00:00Z');
test('an alert carries the color weather.gov gives it, and none when NWS lists none',()=>{
 for(const [name,color] of [['Flood Warning','#00ff00'],['Flash Flood Warning','#8b0000'],['Blizzard Warning','#ff4500'],['Flood Watch','#2e8b57'],['Winter Storm Warning','#ff69b4'],['Wind Advisory','#d2b48c']])assert.equal(nwsAlertColor(name),color,name);
 assert.equal(nwsAlertColor(' flood watch '),'#2e8b57');
 for(const name of ['Made Up Warning','constructor','',null,undefined])assert.equal(nwsAlertColor(name),null);
 const alert=name=>({id:name,kind:'alert',name,features:[{}],alertZones:[],alertTiming:{start:now,end:now+1}});
 assert.equal(focusCard(alert('Flood Watch'),undefined,now).swatch,'#2e8b57');
 assert.equal(focusCard(alert('Made Up Warning'),undefined,now).swatch,null);
});
test('a card takes the NWS color of the highest published stage, and none without a published stage',()=>{
 const stages=['action','minor','moderate','major'].map((level,i)=>({level,value:5+i}));
 const color=(value,thresholds=stages)=>stageColor(creekLevel({units:'ft',current:true,value,thresholds},now));
 assert.deepEqual([4,5,6,7,8].map(v=>color(v)),[CREEK_COLORS.quiet,...Object.values(FLOOD_COLORS)]);
 assert.equal(color(99,[]),CREEK_COLORS.quiet);
 for(const level of Object.keys(FLOOD_COLORS))assert.equal(GAUGE_STATES[level].color,FLOOD_COLORS[level]);
});
test('the map key shows the same flood colors',async()=>{
 const main=await readFile(new URL('../command/src/main.ts',import.meta.url),'utf8');
 for(const [level,name] of [['action','Action'],['minor','Minor'],['moderate','Moderate'],['major','Major']])assert.match(main,new RegExp(`\\["${name}[^"]*","${FLOOD_COLORS[level]}"\\]`));
});
