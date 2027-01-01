/** Builds the still parts of the public information map (docs/public-map.md): site/data/print-map.json and the relief picture.
 *  Rerun only when the sheet's projection or one of these sources changes: node --use-system-ca scripts/build-print-map.mjs */
import {readFile,writeFile} from 'node:fs/promises';
import {VectorTile} from '@mapbox/vector-tile';
import Pbf from 'pbf';
import {PNG} from 'pngjs';
import clipping from 'polygon-clipping';
import {project,MAP,clipRing} from '../site/lib/public-map.js';

const BOUNDS=[-121.6,35.6,-117.75,37.95],TIGER='https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/';
const col=(lon,z)=>(lon+180)/360*2**z,row=(lat,z)=>(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*2**z;
const get=async url=>{for(let i=0;;i++){const r=await fetch(url).catch(()=>null);if(r?.ok)return Buffer.from(await r.arrayBuffer());if(i===4)throw Error(`${r?.status} ${url}`);await new Promise(d=>setTimeout(d,900*(i+1)));}};
const json=async url=>{const d=JSON.parse(await get(url));if(d.error)throw Error(JSON.stringify(d.error));return d;};
const local=async name=>JSON.parse(await readFile(new URL('../site/data/'+name,import.meta.url)));
const lines=g=>({Polygon:g.coordinates,MultiPolygon:g.coordinates.flat(),LineString:[g.coordinates],MultiLineString:g.coordinates})[g.type]??[];
const box=[-60,MAP.top-60,MAP.right+60,MAP.bottom+60];
/** Sheet points, whole numbers, without the ones too close together to print. */
const thin=(points,step)=>{const out=[];for(const p of points){const q=project(p).map(v=>Math.round(v*2)/2),l=out.at(-1);if(!l||Math.hypot(q[0]-l[0],q[1]-l[1])>=step)out.push(q);}return out;};
const seen=points=>points.some(p=>p[0]>box[0]&&p[0]<box[2]&&p[1]>box[1]&&p[1]<box[3]);
const area=r=>Math.abs(r.reduce((s,p,i)=>{const q=r[(i+1)%r.length];return s+p[0]*q[1]-q[0]*p[1];},0)/2);
const path=(g,step=2)=>lines(g).map(l=>thin(l,step)).filter(l=>l.length>1&&seen(l));

const counties=(await local('counties.geojson')).features,home=counties.find(f=>f.properties.BASENAME==='Fresno');
const roads=async layer=>(await json(`${TIGER}Transportation/MapServer/${layer}/query?where=1%3D1&geometry=${BOUNDS}&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=NAME&maxAllowableOffset=0.0004&geometryPrecision=5&f=geojson`)).features;
const [main,national,state]=await Promise.all([2,3,4].map(roads));
const numbered=/\b(?:Hwy|Highway|Rte|Fwy|I-|US)\b/;
const california=(await json(`${TIGER}State_County/MapServer/0/query?where=STATE%3D%2706%27&outSR=4326&outFields=NAME&maxAllowableOffset=0.05&geometryPrecision=3&f=geojson`)).features[0].geometry;

const tiles=(await json('https://tiles.openfreemap.org/planet')).tiles[0],Z=9,water=[],jobs=[];
for(let x=Math.floor(col(BOUNDS[0],Z));x<=col(BOUNDS[2],Z);x++)for(let y=Math.floor(row(BOUNDS[3],Z));y<=row(BOUNDS[1],Z);y++)jobs.push([x,y]);
await Promise.all(jobs.map(async([x,y])=>{
 const layer=new VectorTile(new Pbf(await get(tiles.replace('{z}',Z).replace('{x}',x).replace('{y}',y)))).layers.water;
 for(let i=0;i<(layer?.length??0);i++){const f=layer.feature(i);if(f.properties.class==='lake'){const g=f.toGeoJSON(x,y,Z).geometry;water.push(...(g.type==='Polygon'?[g.coordinates]:g.coordinates));}}
}));
const lakes=clipping.union(...water.map(p=>[p])).map(p=>p.map(r=>thin(r,1.5)).filter(r=>r.length>3&&area(r)>60)).filter(p=>p.length&&area(p[0])>260&&seen(p[0]));

const out={note:'Sheet points for the 48 by 36 inch public information map. Built by scripts/build-print-map.mjs.',
 county:path(home.geometry),neighbors:counties.filter(f=>f!==home).flatMap(f=>path(f.geometry,3)),
 freeways:main.flatMap(f=>path(f.geometry)),highways:[...national,...state.filter(f=>numbered.test(f.properties.NAME??''))].flatMap(f=>path(f.geometry)),
 streets:state.filter(f=>!numbered.test(f.properties.NAME??'')).flatMap(f=>path(f.geometry)),
 lakes,rivers:(await local('river-lines.json')).features.flatMap(f=>path(f.geometry)),
 california:lines(california).filter(r=>r.length>8),fresno:[lines(home.geometry).sort((a,b)=>b.length-a.length)[0].filter((_,i)=>i%12===0).map(p=>p.map(v=>+v.toFixed(3)))]};
await writeFile(new URL('../site/data/print-map.json',import.meta.url),JSON.stringify(out));

// Relief: slopes facing away from the light are darker, nothing is lighter than paper, so it can be multiplied over any colour.
{const z=10,x0=Math.floor(col(BOUNDS[0],z)),x1=Math.floor(col(BOUNDS[2],z)),y0=Math.floor(row(BOUNDS[3],z)),y1=Math.floor(row(BOUNDS[1],z)),W=(x1-x0+1)*256,H=(y1-y0+1)*256,height=new Float32Array(W*H),want=[];
 for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)want.push([x,y]);
 await Promise.all(want.map(async([x,y])=>{const p=PNG.sync.read(await get(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`));
  for(let r=0;r<256;r++)for(let c=0;c<256;c++){const i=(r*256+c)*4;height[((y-y0)*256+r)*W+(x-x0)*256+c]=p.data[i]*256+p.data[i+1]+p.data[i+2]/256-32768;}}));
 const {left,top,right,bottom}=MAP.relief,w=1800,h=Math.round(w*(bottom-top)/(right-left)),shade=new PNG({width:w,height:h,colorType:0,inputColorType:0,inputHasAlpha:false}),cell=(right-left)/w;
 const at=(x,y)=>{const [lon,lat]=project.back([x,y]),fx=Math.min(W-2,Math.max(0,(col(lon,z)-x0)*256-.5)),fy=Math.min(H-2,Math.max(0,(row(lat,z)-y0)*256-.5)),c=Math.floor(fx),r=Math.floor(fy),u=fx-c,v=fy-r;
  return (height[r*W+c]*(1-u)+height[r*W+c+1]*u)*(1-v)+(height[(r+1)*W+c]*(1-u)+height[(r+1)*W+c+1]*u)*v;};
 const data=Buffer.alloc(w*h),metres=cell*MAP.metresPerPoint*2;
 for(let r=0;r<h;r++)for(let c=0;c<w;c++){const x=left+(c+.5)*cell,y=top+(r+.5)*cell,dx=(at(x+cell,y)-at(x-cell,y))/metres*1.6,dy=(at(x,y+cell)-at(x,y-cell))/metres*1.6,lit=(dx*.5+dy*.5+.707)/Math.hypot(dx,dy,1)/.707;
  data[r*w+c]=255-Math.round(Math.min(66,Math.max(0,1-lit)*62)/6)*6;}
 shade.data=data;await writeFile(new URL('../site/assets/print-map/relief.png',import.meta.url),PNG.sync.write(shade,{colorType:0,inputColorType:0,inputHasAlpha:false,deflateLevel:9}));}
