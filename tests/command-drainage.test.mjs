import test from 'node:test';
import assert from 'node:assert/strict';
import {drainageTrace} from '../site/lib/command-drainage.js';
import {CONNECTION_GROUPS} from '../site/lib/drainage-connections.js';
import {createCommandAssets} from '../site/lib/command-assets.js';

const sr={wkid:4326},xy=(x,y=0)=>[-119.8+x*.00001,36.8+y*.00001];
const pump=(p=xy(0))=>({key:'fictional-pump',kind:'pump',category:'existing',geometry:{x:p[0],y:p[1],spatialReference:sr}});
const pipe=(id,points,more={})=>({key:'pipe:'+id,name:'Fictional pipe '+id,id,layerId:6,kind:'pipe',category:'mapped',geometry:{paths:[points],spatialReference:sr},attributes:{},...more});
const inlet=(id,p)=>({key:'inlet:'+id,name:'Fictional inlet '+id,id,layerId:3,kind:'inlet',category:'mapped',geometry:{x:p[0],y:p[1],spatialReference:sr},attributes:{}});
const result=rows=>({radius:500,checked:1,layers:[{spec:{id:6,kind:'pipe',name:'Pipes'},directionDocumented:true,rows:rows.filter(r=>r.kind==='pipe')},{spec:{id:3,kind:'inlet',name:'Inlets'},rows:rows.filter(r=>r.kind!=='pipe')},{spec:{id:2,kind:'pipe',name:'Master-plan pipes',planned:true},rows:[]}]});

test('a traced pump draws upstream and downstream candidates in Classic colours, tied to the selected record', () => {
  const t=drainageTrace('authorized-1',pump(),result([pipe(1,[xy(-2),xy(-1),xy(0)]),pipe(2,[xy(0),xy(1)]),inlet(1,xy(-2))]));
  assert(t.traced);
  assert(t.features.every(f=>f.properties.id==='authorized-1'&&f.properties.kind==='drainage'));
  const colors=new Set(t.features.map(f=>f.properties.color));
  assert(colors.has(CONNECTION_GROUPS.upstream.color)&&colors.has(CONNECTION_GROUPS.downstream.color));
  assert(t.features.some(f=>f.geometry.type==='MultiLineString')&&t.features.some(f=>f.geometry.type==='Point'));
  assert(t.lines.includes('Pipes · 2 within 500 m'));
  assert(!t.lines.some(l=>/Master-plan/.test(l)));
});

test('a pump off the pipe network is never snapped; a pipe end within 25 m is offered and used only when chosen', () => {
  const rows=[pipe(1,[xy(5),xy(20)])];
  const off=drainageTrace('authorized-1',pump(),result(rows));
  assert(!off.traced&&off.features.length===0&&off.starts.length>=1);
  assert.match(off.lines.join(' '),/not on a mapped pipe vertex/);
  const chosen=drainageTrace('authorized-1',pump(),result(rows),{start:off.starts[0].id});
  assert(chosen.traced);assert.match(chosen.lines.join(' '),/chosen by you/);
  assert(chosen.features.some(f=>f.id==='authorized-1:drain:seed'));
});

test('drainage reads need a county session and a loaded pump', async () => {
  const assets=createCommandAssets({loadSdk:async()=>{throw Error('no sdk');}});
  await assert.rejects(assets.readDrainage('authorized-x'),/sign-in/);
});

test('the private drainage queue reuses Classic pump review cues and ranks power + rain first', async () => {
  const {drainageQueue}=await import('../site/lib/command-drainage.js');
  const {drainageReviewExercise}=await import('../site/lib/drainage-review-exercise.js');
  const now=Date.parse('2026-10-24T18:00:00Z'),d=drainageReviewExercise(now);
  const pumps=d.snapshot.rows.filter(r=>r.kind==='pump'&&r.category==='existing').map((record,i)=>({id:'authorized-'+i,record}));
  assert(pumps.length);
  const q=drainageQueue({pumps,power:d.power,rain:{...d.rain,checked:now},readiness:{connected:true,records:[],tasks:[],checked:now,error:null},inventoryChecked:now},now);
  assert.equal(q.rows.length,pumps.length);
  assert(q.rows[0].powerRain&&q.rows[0].review);
  assert.match(q.rows[0].change,/power concern \+ forecast rain/);
  assert(q.rows.every(r=>r.id.startsWith('authorized-')));
  // Without rain or readiness the queue says so instead of reading as clear.
  const gaps=drainageQueue({pumps,power:d.power,rain:null,readiness:null,inventoryChecked:now},now).gaps.join(' ');
  assert.match(gaps,/rainfall/i);assert.match(gaps,/readiness/i);
  // With readiness checks turned off, readiness is neither a gap nor a cue; power and rainfall cues stay.
  const off=drainageQueue({pumps,power:d.power,rain:{...d.rain,checked:now},readiness:null,readinessOff:true,inventoryChecked:now},now);
  assert.doesNotMatch(off.gaps.join(' '),/readiness/i);
  assert(off.rows.every(r=>!r.readiness&&r.tasks===0&&r.readinessLabel==='Readiness checks off'));
  assert(off.rows[0].powerRain&&off.rows[0].review);
  assert.doesNotMatch(off.rows.map(r=>r.change).join(' '),/Backup readiness needs follow-up|Assigned follow-up/);
});
