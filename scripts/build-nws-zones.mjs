/** Build site/data/nws-zones.json: the NWS forecast zones that touch Fresno County, for an alert whose own outline has not
 *  arrived. NWS changes its zones about once a year at most (weather.gov/gis/PublicZones), so the result is committed. Run
 *  this again when FRESNO_ZONES in site/lib/alert-list.js changes or NWS announces new zones:
 *     node --use-system-ca scripts/build-nws-zones.mjs */
import {writeFile} from 'node:fs/promises';
import {FRESNO_ZONES} from '../site/lib/alert-list.js';
import {countyGeometry} from '../site/lib/model.js';

/** Degrees, about 100 m: less than the width of an outline at county zoom. */
const KEEP=.001;
function thin(points){
 const keep=new Uint8Array(points.length),stack=[[0,points.length-1]];keep[0]=keep[points.length-1]=1;
 while(stack.length){
  const [a,b]=stack.pop(),[ax,ay]=points[a],dx=points[b][0]-ax,dy=points[b][1]-ay,long=dx*dx+dy*dy;let far=0,at=-1;
  for(let i=a+1;i<b;i++){
   const x=points[i][0]-ax,y=points[i][1]-ay,t=long?Math.min(1,Math.max(0,(x*dx+y*dy)/long)):0,d=Math.hypot(x-t*dx,y-t*dy);
   if(d>far){far=d;at=i;}
  }
  if(far>KEEP){keep[at]=1;stack.push([a,at],[at,b]);}
 }
 return points.filter((_,i)=>keep[i]).map(p=>p.map(v=>Math.round(v*1e4)/1e4));
}
const zones={};
for(const [id,name] of FRESNO_ZONES){
 const response=await fetch(`https://api.weather.gov/zones/forecast/${id}`,{headers:{'User-Agent':'zone-outline-build'},signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error(`${id}: HTTP ${response.status}`);
 const {geometry,properties}=await response.json();
 if(properties.name!==name)throw Error(`${id} is now called ${properties.name}, not ${name}. Update FRESNO_ZONES first.`);
 const polygons=(geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates)
  .map(polygon=>polygon.map(thin).filter((ring,i)=>i===0||ring.length>3)).filter(polygon=>polygon[0].length>3);
 const shape={type:'MultiPolygon',coordinates:polygons};
 countyGeometry(shape); // the same check the site makes before it draws one
 zones[id]={name,effective:properties.effectiveDate,geometry:shape};
}
await writeFile(new URL('../site/data/nws-zones.json',import.meta.url),JSON.stringify({source:'https://api.weather.gov/zones/forecast',zones})+'\n');
