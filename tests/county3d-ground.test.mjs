import test from 'node:test';
import assert from 'node:assert/strict';
import {STYLES,classify,tilePaths} from '../site/lib/county3d/ground-style.js';
import {readTile} from '../site/lib/county3d/mvt.js';
import {extracts} from '../scripts/build-county3d-base.mjs';

const id=i=>STYLES[i]?.id;
test('Overture features map to the ground palette, and tunnels and unknown kinds are left out',()=>{
  assert.equal(id(classify('land_use',{subtype:'agriculture',class:'orchard'},3)),'use-orchard');
  assert.equal(id(classify('land_use',{subtype:'park',class:'park'},3)),'use-park');
  assert.equal(id(classify('land_cover',{subtype:'crop'},3)),'cover-crop');
  assert.equal(id(classify('water',{subtype:'human_made',class:'swimming_pool'},3)),'pool');
  assert.equal(id(classify('water',{subtype:'river',class:'river'},2)),'river');
  assert.equal(id(classify('segment',{subtype:'road',class:'motorway'},2)),'motorway');
  assert.equal(id(classify('segment',{subtype:'road',class:'residential'},2)),'residential');
  assert.equal(id(classify('segment',{subtype:'rail',class:'standard_gauge'},2)),'rail');
  assert.equal(classify('segment',{subtype:'road',class:'primary',road_flags:'["is_tunnel"]'},2),-1);
  assert.equal(classify('land_use',{subtype:'nothing-known'},3),-1);
});
test('sidewalks are drawn under their streets, never over them',()=>{
  for(const [i,s] of STYLES.entries())if(s.under!==undefined)assert.ok(i<STYLES.findIndex(t=>t.id===s.under),s.id);
});

// a hand-built one-feature MVT: layer "segment", a residential road from (0,0) to (10,0), extent 4096
function vint(n){const o=[];while(n>127){o.push((n&127)|128);n>>>=7;}o.push(n);return o;}
const field=(f,w,bytes)=>[...vint((f<<3)|w),...(w===2?vint(bytes.length):[]),...bytes];
const str=s=>[...new TextEncoder().encode(s)];
function tile(){
  const geom=[9,0,0,10,20,0].flatMap(vint); // MoveTo(0,0) LineTo(+10,0)
  const feature=[...field(2,2,[0,0,1,1]),...field(3,0,vint(2)),...field(4,2,geom)];
  const value=s=>field(1,2,str(s));
  const layer=[...field(1,2,str('segment')),...field(2,2,feature),...field(3,2,str('subtype')),...field(3,2,str('class')),
    ...field(4,2,value('road')),...field(4,2,value('residential')),...field(5,0,vint(4096)),...field(15,0,vint(2))];
  return new Uint8Array(field(3,2,layer));
}
test('the vector tile reader decodes layers, properties and geometry, and paths group by style',()=>{
  const layers=readTile(tile());
  const seg=layers.get('segment');
  assert.equal(seg.extent,4096);
  assert.deepEqual(seg.features[0].props,{subtype:'road',class:'residential'});
  assert.equal(seg.features[0].type,2);
  const calls=[];const make=()=>({moveTo:(x,y)=>calls.push(['M',x,y]),lineTo:(x,y)=>calls.push(['L',x,y]),closePath:()=>calls.push(['Z'])});
  const {paths}=tilePaths(tile(),make);
  const names=[...paths.keys()].map(id).sort();
  assert.deepEqual(names,['residential','walk-residential']);
  assert.deepEqual(calls.slice(0,2),[['M',0,0],['L',10,0]]);
});
test('county extracts: context at z9 around the county, base z13 and roads z14 over it, from one Overture release',()=>{
  const x=extracts('2026-11-18.0',[-120.92,35.91,-118.33,37.74]);
  assert.deepEqual(x.map(e=>[e.file,e.maxzoom]),[['base-context.pmtiles',9],['base.pmtiles',13],['transportation.pmtiles',14]]);
  assert.equal(x[0].bbox,'-125.92,30.91,-113.33,42.74');
  assert.ok(x.every(e=>e.source.startsWith('https://tiles.overturemaps.org/2026-11-18.0/')));
});
