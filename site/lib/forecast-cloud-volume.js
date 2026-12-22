/** HRRR forecast cloud, rain and snow volume: the packed grid from scripts/collect-hrrr-clouds.py and the ray-march
 *  shader shared by the 3D county scene and the MapLibre layer. Native-level fields, separate rain and snow shafts and
 *  the rain extinction follow Local Weather View by Neil Gordon (MIT, https://github.com/tehoro/local-weather-view). */

/** Output layers above sea level: [base m, top m, layers]. scripts/collect-hrrr-clouds.py holds the same table. */
export const CLOUD_BANDS=[[0,2000,40],[2000,8000,40],[8000,16000,20]];
export const CLOUD_CHANNELS=['cloud','rain','snow'];
export const CLOUD_SHAPE=[CLOUD_BANDS.reduce((sum,[,,count])=>sum+count,0),96,104];
/** Coarse occupancy blocks: [layers, rows, columns] of cells per block. */
export const COARSE_CELLS=[5,8,8];
const GROUND_MARGIN=250; // metres below the model ground where drawing stops: the map's finer terrain dips under it

/** Altitude (m) of the middle of each layer. */
export const layerCentres=()=>CLOUD_BANDS.flatMap(([base,top,count])=>
 Array.from({length:count},(_,i)=>base+(i+.5)*(top-base)/count));

/**
 * Turn one hour's packed bytes into textures. `packed` is [channel][layer][row northward][column], each layer stored as
 * the change from the layer below; `terrain` is the model ground (m) per column.
 * Returns RGBA cells (cloud, rain, snow, below-ground marker) and a coarse occupancy grid used to skip clear air: a block
 * is 0 only when it and all its neighbours are clear.
 */
export function unpackClouds(packed,terrain,shape=CLOUD_SHAPE,centres=layerCentres()){
 const [nz,ny,nx]=shape,layer=ny*nx,cells=nz*layer;
 if(packed.length!==cells*3||terrain.length!==layer||centres.length!==nz)throw Error('HRRR cloud volume shape mismatch');
 const values=new Uint8Array(cells*4);
 for(let channel=0;channel<3;channel++){
  const start=channel*cells;
  for(let i=0;i<cells;i++)values[i*4+channel]=packed[start+i]+(i>=layer?values[(i-layer)*4+channel]:0);
 }
 for(let z=0,i=0;z<nz;z++)for(let j=0;j<layer;j++,i++)if(centres[z]<terrain[j]-GROUND_MARGIN)values[i*4+3]=255;
 const [bz,by,bx]=COARSE_CELLS,coarseShape=[Math.ceil(nz/bz),Math.ceil(ny/by),Math.ceil(nx/bx)],[cz,cy,cx]=coarseShape;
 const occupied=new Uint8Array(cz*cy*cx),coarse=new Uint8Array(cz*cy*cx);
 for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++)
  if(values[i*4]||values[i*4+1]||values[i*4+2])occupied[(((z/bz)|0)*cy+((y/by)|0))*cx+((x/bx)|0)]=1;
 for(let z=0;z<cz;z++)for(let y=0;y<cy;y++)for(let x=0;x<cx;x++){
  if(!occupied[(z*cy+y)*cx+x])continue;
  for(let c=Math.max(0,z-1);c<=Math.min(cz-1,z+1);c++)for(let b=Math.max(0,y-1);b<=Math.min(cy-1,y+1);b++)
   for(let a=Math.max(0,x-1);a<=Math.min(cx-1,x+1);a++)coarse[(c*cy+b)*cx+a]=255;
 }
 return {values,coarse,coarseShape};
}

const f=value=>value.toFixed(6);
let below=0;
const layerCases=CLOUD_BANDS.map(([base,top,count])=>{
 const line=`if(z<${f(top)})return (${f(below)}+(z-${f(base)})*${f(count/(top-base))})/${f(CLOUD_SHAPE[0])};`;
 below+=count;return line;
}).join('\n ');
const thicknessCases=CLOUD_BANDS.map(([base,top,count])=>`if(z<${f(top)})return ${f((top-base)/count)};`).join('\n ');

/**
 * GLSL shared by both renderers. The host shader defines, before including it:
 *   vec3 cloudPoint(float t)   east 0..1, north 0..1 and altitude in metres at distance t along the view ray
 *   sampler3D cloudNow, cloudPrevious; float cloudBlend (1 = now only)
 *   vec2 cloudExtent           width and depth of the grid in metres on the ground
 *   vec3 cloudSun              direction to the light: east, north, up
 * and calls marchClouds. Optional defines: CLOUD_SKIP (coarseNow, coarsePrevious) and CLOUD_DETAIL (cloudNoise).
 * Water content is the forecast; opacity, tint and the fine wisps are display choices. Detail only thins the
 * forecast's edges: it never adds cloud, rain or snow where the forecast has none.
 */
export const cloudMarch=({steps,maxAlpha,edge})=>`
float cloudLayer(float z){
 ${layerCases}
 return 1.0;
}
float cloudThickness(float z){
 ${thicknessCases}
 return ${f(400)};
}
vec4 cloudCell(vec3 point){
 vec3 uvw=vec3(point.xy,cloudLayer(max(point.z,0.0)));
 vec4 now=texture(cloudNow,uvw);
 return cloudBlend>=1.0?now:mix(texture(cloudPrevious,uvw),now,cloudBlend);
}
// Extinction per km. Rain: 2.24 M^0.75, snow: 10.36 M^0.78, cloud water: 144.7 M^0.88 (Stoelinga and Warner 1999), each
// scaled down so the map stays readable underneath and shafts stay visible against the deck above them.
vec3 cloudExtinction(vec3 value){
 vec3 mass=max((exp(value*12.75)-1.0)*0.0001,vec3(0.0)); // packed value to g/m3
 return vec3(144.7*0.20*pow(mass.x,0.88),2.24*0.16*pow(mass.y,0.75),10.36*0.03*pow(mass.z,0.78));
}
float cloudWater(float value){return 144.7*0.20*pow(max((exp(value*12.75)-1.0)*0.0001,0.0),0.88);}
// rgb premultiplied by alpha. firstAt is the distance to the first visible sample.
vec4 marchClouds(float entry,float exitAt,float jitter,out float firstAt){
 vec3 a=cloudPoint(entry),b=cloudPoint(exitAt);
 float span=exitAt-entry;
 float across=length((b.xy-a.xy)*cloudExtent)/span,climb=abs(b.z-a.z)/span; // metres per unit t
 float metres=max(length(vec2(across,climb)),1e-6);
 float cell=0.7*cloudExtent.x/${f(CLOUD_SHAPE[2])};
 float t=entry,leastStep=span/${f(steps)};
 bool inAir=false,started=false;
 vec4 acc=vec4(0.0);firstAt=-1.0;
 for(int i=0;i<${steps*2};i++){
  if(t>=exitAt||acc.a>=${f(maxAlpha)}-0.0001)break;
  vec3 p=cloudPoint(t);
  float thick=cloudThickness(p.z);
#ifdef CLOUD_SKIP
  vec3 block=vec3(p.xy,cloudLayer(max(p.z,0.0)));
  float busy=texture(coarseNow,block).r;
  if(cloudBlend<1.0)busy=max(busy,texture(coarsePrevious,block).r);
  if(busy<0.5){
   float lower=cloudThickness(max(p.z-${f(COARSE_CELLS[0])}*thick,0.0));
   t+=min(${f(COARSE_CELLS[0]*.95)}*lower/max(climb,1e-6),${f(COARSE_CELLS[2]*1.8)}*cell/max(across,1e-6));
   continue;
  }
#endif
  // About a layer at a time, so shallow fog holds together; across the grid, most of a cell, or coarser with distance
  // and budget. Steps lengthen behind cloud that already hides most of the view.
  float ds=min(0.9*thick/max(climb,1e-6),max(cell/max(across,1e-6),max(leastStep,0.006*t)))*(1.0+1.2*acc.a);
  if(!started){t+=ds*jitter;started=true;p=cloudPoint(t);if(t>=exitAt)break;}
  vec4 value=cloudCell(p);
  if(value.a>0.5){if(inAir)break;t+=ds;continue;} // reached the ground: do not draw what is behind the mountain
  inAir=true;
  if(value.r+value.g+value.b<0.004){t+=ds;continue;}
#ifdef CLOUD_DETAIL
  vec3 q=vec3(p.xy*cloudExtent,p.z)/1000.0;
  float fine=1.0-smoothstep(600.0,1800.0,ds*metres);
  float wisp=texture(cloudNoise,q*vec3(0.036,0.036,0.16)).r;
  if(fine>0.0)wisp=mix(wisp,0.6*wisp+0.4*texture(cloudNoise,q.yxz*vec3(0.11,0.11,0.43)).r,fine);
  float streak=value.g+value.b>0.0?texture(cloudNoise,q*vec3(0.075,0.075,0.012)).r:0.0;
  // Thin edges break up; solid decks and valley fog stay whole, with only a light surface texture.
  float solid=smoothstep(0.35,0.62,value.r),relief=1.0-mix(0.35,0.14,solid)*wisp*fine;
  value.rgb-=vec3(mix(0.26,0.07,solid)*wisp,0.20*streak,0.20*streak)*step(0.001,value.rgb);
#else
  const float relief=0.85;
#endif
  value.rgb=max(value.rgb,vec3(0.0));
  vec3 part=cloudExtinction(value.rgb);
  float total=part.x+part.y+part.z;
  if(total<0.0005){t+=ds;continue;}
  float sunlit=0.5;
  if(part.x>0.01&&acc.a<0.7){
   vec3 reach=vec3(cloudSun.xy/cloudExtent,cloudSun.z);
   float over=0.35*cloudWater(cloudCell(p+reach*350.0).r)+1.1*cloudWater(cloudCell(p+reach*1300.0).r);
   sunlit=exp(-0.16*over);
  }
  vec3 tint=(part.x*mix(vec3(0.44,0.51,0.61),vec3(0.99,0.99,1.0),sunlit*relief)
   +part.y*vec3(0.30,0.38,0.50)+part.z*vec3(0.76,0.83,0.92))/total;
  float edge=smoothstep(0.0,${f(edge)},min(min(p.x,1.0-p.x),min(p.y,1.0-p.y)));
  float opacity=1.0-exp(-total*edge*ds*metres*0.001);
  if(opacity>=0.0001){
   if(acc.a==0.0)firstAt=t;
   opacity=min(opacity,(${f(maxAlpha)}-acc.a)/(1.0-acc.a));
   acc.rgb+=(1.0-acc.a)*opacity*tint;acc.a+=(1.0-acc.a)*opacity;
  }
  t+=ds;
 }
 return acc;
}`;

/** Tileable value noise for cloud edges: a repeatable 32-cell cube of smooth 0..1 values. */
export function cloudNoise(size=32){
 let seed=20261222;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const out=new Float32Array(size**3),smooth=u=>u*u*(3-2*u);
 for(const [lattice,weight] of [[8,.65],[16,.35]]){
  const knots=Float32Array.from({length:lattice**3},random),at=(x,y,z)=>knots[((z%lattice)*lattice+y%lattice)*lattice+x%lattice];
  for(let z=0,i=0;z<size;z++)for(let y=0;y<size;y++)for(let x=0;x<size;x++,i++){
   const u=x*lattice/size,v=y*lattice/size,w=z*lattice/size,a=u|0,b=v|0,c=w|0,fx=smooth(u-a),fy=smooth(v-b),fz=smooth(w-c);
   const row=(y1,z1)=>at(a,y1,z1)*(1-fx)+at(a+1,y1,z1)*fx;
   out[i]+=weight*((row(b,c)*(1-fy)+row(b+1,c)*fy)*(1-fz)+(row(b,c+1)*(1-fy)+row(b+1,c+1)*fy)*fz);
  }
 }
 return Uint8Array.from(out,value=>Math.round(255*Math.min(1,Math.max(0,(value-.2)/.6))));
}
