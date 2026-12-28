import test from 'node:test';
import assert from 'node:assert/strict';
import {RAIN_BANDS,RAIN_PRESENTATION,rainBand,remapRainPixels} from '../site/lib/rain-presentation.js';
import {prepareRainImage} from '../scripts/lib/rain-image.mjs';
import {PNG} from 'pngjs';
test('six fixed non-overlapping amount bands preserve unknown values',()=>{
 assert.equal(RAIN_BANDS.length,6);
 for(const value of [null,undefined,NaN,-1,0,.009])assert.equal(rainBand(value),null);
 for(const [value,expected] of [[.01,0],[.099,0],[.1,1],[.25,2],[.5,3],[1,4],[2,5],[10,5]])assert.equal(rainBand(value),RAIN_BANDS[expected]);
 const p=new Uint8Array([0,255,0,255,8,139,0,128,245,245,245,255,0,0,0,0]);
 remapRainPixels(p,[{value:.1,color:'rgb(0,255,0)'},{value:.25,color:'rgb(8,139,0)'}]);
 assert.deepEqual([...p.slice(0,4)],[31,98,152,165]);
 assert.deepEqual([...p.slice(4,8)],[42,135,186,93]);assert.equal(p[11],0);assert.equal(p[15],0);
});
test('prepared PNG retains contour pixels, extent and dates while changing only its display palette',async()=>{
 const image=new PNG({width:2,height:1});image.data.set([0,255,0,255,8,139,0,255]);
 const source={cycle:{start:1,end:7,units:'in'},coordinates:[[0,1],[1,1],[1,0],[0,0]],legend:[{value:.1,color:'rgb(0,255,0)'},{value:.25,color:'rgb(8,139,0)'}],blob:new Blob([PNG.sync.write(image)])};
 const out=await prepareRainImage(source),pixels=PNG.sync.read(Buffer.from(await out.blob.arrayBuffer())).data;
 assert.equal(out.presentation,RAIN_PRESENTATION);assert.equal(out.legend.length,6);assert.equal(out.cycle,source.cycle);assert.equal(out.coordinates,source.coordinates);
 assert.deepEqual([...pixels],[31,98,152,165,42,135,186,185]);
});
test('the outline between two classes takes the lower one; an unknown area stays clear',()=>{
 const legend=[{value:.1,color:'rgb(0,255,0)'},{value:.25,color:'rgb(8,139,0)'}],low=[0,255,0,255],high=[8,139,0,255],line=[90,60,120,255],width=5;
 const row=(...cells)=>cells.flat(),out=remapRainPixels(new Uint8Array(row(low,line,high,high,high,...Array(20).fill(line).map((c,i)=>i<5?high:c))),legend,width);
 const at=(x,y)=>[...out.slice((y*width+x)*4,(y*width+x)*4+4)];
 assert.deepEqual(at(1,0),[...RAIN_BANDS[1].rgba]);
 assert.deepEqual(at(2,2),[...RAIN_BANDS[2].rgba]);
 assert.equal(at(2,3)[3],0,'only the edge next to a known class is an outline');
});
