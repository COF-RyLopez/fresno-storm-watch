import test from 'node:test';
import assert from 'node:assert/strict';
import {createTimelineRuler,marks,place} from '../site/lib/timeline-ruler.js';
import {createForecastTimeline} from '../site/lib/forecast-timeline.js';
import {FakeElement,stubGlobals} from './helpers/dom.mjs';
const H=3600000,at=s=>Date.parse(s+'-08:00');

test('a time sits between the steps around it, also when the steps are uneven',()=>{
 const times=[0,6*H,18*H];
 assert.equal(place(times,3*H),.25);assert.equal(place(times,12*H),.75);
 assert.equal(place(times,-H),0);assert.equal(place(times,99*H),1);assert.equal(place([5],5),0);
});
test('days are named where they start in Fresno, and a name too close to Now is left out',()=>{
 const start=at('2026-12-31T22:00:00'),times=Array.from({length:13},(_,i)=>start+i*6*H);
 const days=marks(times,null);assert.deepEqual(days.map(m=>m.name),['Fri','Sat','Sun']);
 assert.equal(days[1].at,place(times,at('2027-01-02T00:00:00')));
 assert.deepEqual(marks(times,place(times,start+H)).map(m=>m.name),['Sat','Sun']);
});
test('a slider of a few hours is named by the clock, with the day when it is not today',t=>{
 t.mock.timers.enable({apis:['Date'],now:at('2026-12-31T23:00:00')});
 const times=Array.from({length:21},(_,i)=>at('2026-12-31T22:00:00')+i*H/2);
 assert.deepEqual(marks(times,null).map(m=>m.name),['10 PM','Fri 3 AM','Fri 8 AM']);
});
test('the ruler draws the past up to now and redraws only for new times',t=>{
 t.after(stubGlobals({document:{createElement:tag=>new FakeElement(tag)}}));
 t.mock.timers.enable({apis:['Date'],now:at('2027-01-01T03:00:00')});
 const ruler=createTimelineRuler(),times=[0,6,12,18,24].map(h=>at('2027-01-01T00:00:00')+h*H);
 ruler.set(times);const [past,line]=ruler.element.children;
 assert.equal(past.style.width,'12.5%');assert.equal(line.style.left,'12.5%');
 ruler.set([...times]);assert.equal(ruler.element.children[0],past);
 ruler.set([]);assert.equal(ruler.element.children.length,0);
});
test('a phone slider starts after the overview, which has no time of its own',t=>{
 t.after(stubGlobals({document:{createElement:tag=>new FakeElement(tag)}}));
 const ui=createForecastTimeline({frames:[{start:0,end:0},{start:6*H,end:12*H},{start:12*H,end:18*H}],selectedStart:6*H,format:(a,b)=>`${a} to ${b}`,first:1});
 assert.equal(ui.input.min,'1');assert.equal(ui.input.value,'1');
});
