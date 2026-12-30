/** Build site/data/river-lines.json: the rivers drawn thick by the Rivers layer.
 *
 * San Joaquin and Kings: USGS NLDI main stem above and below each dam, so the line has no gaps. Fresno Slough and James Bypass,
 * which carry Kings flood water to the San Joaquin: this site's own county waterway tiles (USGS NHD). Rivers do not move, so the
 * result is committed and this runs only when a river is added:
 *     npm run build:waterway-archives && node scripts/build-river-lines.mjs */
import {readFile,writeFile} from 'node:fs/promises';
import {PMTiles} from 'pmtiles';
import {VectorTile} from '@mapbox/vector-tile';
import Pbf from 'pbf';

const root=new URL('../',import.meta.url),ZOOM=12;
/** Room around the county; the rivers go on past it. */
const BOX=[-120.9,36.2,-118.4,37.45],KEEP=.0004;
const RIVERS=[{name:'San Joaquin River',site:'USGS-11251000',up:110,down:230},{name:'Kings River',site:'USGS-11221500',up:110,down:250}];
const CHANNELS=['Fresno Slough','James Bypass'];

async function stem(site,direction,distance){
 const url=`https://api.water.usgs.gov/nldi/linked-data/nwissite/${site}/navigation/${direction}/flowlines?distance=${distance}&f=json`;
 for(let i=0;i<4;i++){
  try{const r=await fetch(url,{signal:AbortSignal.timeout(50000)});if(r.ok)return (await r.json()).features.map(f=>f.geometry.coordinates);}catch(e){console.error('retry',e.message);}
 }
 throw Error('Could not read '+url);
}
async function channels(){
 const file=await readFile(new URL('site/basemaps/frog-waterways-dark/archives/waterways.pmtiles',root));
 const tiles=new PMTiles({getKey:()=>'waterways',getBytes:async(o,n)=>({data:file.buffer.slice(file.byteOffset+o,file.byteOffset+o+n)})});
 const n=2**ZOOM,x=lon=>Math.floor((lon+180)/360*n),y=lat=>Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n);
 const found=Object.fromEntries(CHANNELS.map(name=>[name,[]]));
 for(let i=x(-120.5);i<=x(-119.7);i++)for(let j=y(36.9);j<=y(36.3);j++){
  const tile=await tiles.getZxy(ZOOM,i,j);if(!tile)continue;
  for(const layer of Object.values(new VectorTile(new Pbf(new Uint8Array(tile.data))).layers))for(let k=0;k<layer.length;k++){
   const f=layer.feature(k),list=found[f.properties.name];if(!list||f.type!==2)continue;
   const {type,coordinates}=f.toGeoJSON(i,j,ZOOM).geometry;list.push(...(type==='LineString'?[coordinates]:coordinates));
  }
 }
 return found;
}
/** Join pieces that meet end to end, then drop points within KEEP degrees of the line. */
function join(lines){
 const near=(a,b)=>Math.abs(a[0]-b[0])<2e-4&&Math.abs(a[1]-b[1])<2e-4,rest=lines.map(l=>[...l]),out=[];
 while(rest.length){
  let line=rest.pop(),grew=true;
  while(grew){grew=false;
   for(let i=0;i<rest.length;i++){const r=rest[i];
    if(near(line.at(-1),r[0]))line=[...line,...r.slice(1)];else if(near(line.at(-1),r.at(-1)))line=[...line,...[...r].reverse().slice(1)];
    else if(near(line[0],r.at(-1)))line=[...r,...line.slice(1)];else if(near(line[0],r[0]))line=[...[...r].reverse(),...line.slice(1)];else continue;
    rest.splice(i,1);grew=true;break;}
  }
  out.push(line);
 }
 return out;
}
function thin(line){
 if(line.length<3)return line;
 const [a,b]=[line[0],line.at(-1)],dx=b[0]-a[0],dy=b[1]-a[1],len=dx*dx+dy*dy;let far=0,at=0;
 line.forEach((p,i)=>{const t=len?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/len)):0,d=Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);if(d>far){far=d;at=i;}});
 return far<=KEEP?[a,b]:[...thin(line.slice(0,at+1)).slice(0,-1),...thin(line.slice(at))];
}
const inside=([x,y])=>x>=BOX[0]&&x<=BOX[2]&&y>=BOX[1]&&y<=BOX[3];
const clip=line=>{const runs=[[]];for(const p of line)if(inside(p))runs.at(-1).push(p);else if(runs.at(-1).length)runs.push([]);return runs.filter(r=>r.length>1);};
const feature=(name,lines)=>({type:'Feature',properties:{name},geometry:{type:'MultiLineString',
 coordinates:join(lines).flatMap(clip).map(l=>thin(l).map(p=>p.map(v=>Number(v.toFixed(4)))))}});

const features=[];
for(const {name,site,up,down} of RIVERS)features.push(feature(name,[...await stem(site,'UM',up),...await stem(site,'DM',down)]));
for(const [name,lines] of Object.entries(await channels()))features.push(feature(name,lines));
for(const f of features)console.error(f.properties.name,f.geometry.coordinates.length,'piece(s)',f.geometry.coordinates.flat().length,'points');
await writeFile(new URL('site/data/river-lines.json',root),JSON.stringify({type:'FeatureCollection',source:'USGS NLDI flowlines; USGS NHD',features})+'\n');
