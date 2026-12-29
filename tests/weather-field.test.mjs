import test from 'node:test';
import assert from 'node:assert/strict';
import {classSurface,readClasses,valueSurface} from '../site/lib/weather-field.js';
const now={yieldTo:async()=>{}};
/** The class drawn at every pixel, `t` of the way from one surface to the next. */
const drawn=(a,b,t)=>Array.from({length:a.length/2},(_,i)=>{const known=a[2*i+1]*(1-t)+b[2*i+1]*t;return known?Math.floor((a[2*i]*(1-t)+b[2*i]*t)/known+1e-6):-1;});

test('on a published time the drawn classes are exactly the published ones',async()=>{
 const width=23,height=17,classes=Int8Array.from({length:width*height},(_,i)=>{const x=i%width,y=Math.floor(i/width);return x<2?-1:Math.min(6,Math.floor(Math.hypot(x-12,y-8)/2));});
 const s=await classSurface(classes,width,height,now);
 assert.deepEqual(drawn(s,s,0),[...classes]);
 for(let i=0;i<classes.length;i++)assert.equal(s[2*i+1],classes[i]<0?0:1,'missing data stays missing');
});
test('between two times a rain edge slides across the ground, and never leaves the range of the two',async()=>{
 const width=60,row=edge=>Int8Array.from({length:width},(_,x)=>x<edge?1:0);
 const a=await classSurface(row(20),width,1,now),b=await classSurface(row(40),width,1,now);
 const edge=t=>drawn(a,b,t).filter(c=>c===1).length,at=[0,.25,.5,.75,1].map(edge);
 assert.equal(at[0],20);assert.equal(at[4],40);
 assert(at.every((v,i)=>!i||v>=at[i-1]),'moves one way');assert(at[2]>20&&at[2]<40,'and is part-way at the middle: '+at);
});
test('a dry map and a map all in one class are both valid surfaces',async()=>{
 assert.deepEqual([...await classSurface(new Int8Array(4),2,2,now)],[0,1,0,1,0,1,0,1]);
 assert.deepEqual([...await classSurface(new Int8Array([3]),1,1,now)],[3.5,1]);
});
test('gust values keep their own class at every limit, and a missing cell is not calm air',()=>{
 const s=valueSurface([0,14.9,15,44,75,120,null],[0,15,30,45,60,75]);
 assert.deepEqual([0,1,2,3,4,5].map(i=>Math.floor(s[2*i])),[0,0,1,2,5,5]);
 assert.deepEqual([s[12],s[13]],[0,0]);
});
test('painted colours are read back to their class, a step or two off included',()=>{
 const pixels=new Uint8ClampedArray([30,72,112,130, 0,0,0,0, 241,235,161,220, 30,72,112,130]);
 const read=readClasses(pixels,4,1,[{rgb:[30,72,112],cls:1},{rgb:[240,236,160],cls:6}],0,1);
 assert.deepEqual([...read.classes],[1,0,6,1]);
});
