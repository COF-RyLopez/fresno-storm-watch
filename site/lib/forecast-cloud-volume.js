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

const scaled=Array.from({length:256},(_,packed)=>Math.max(0,(Math.exp(packed/255*12.75)-1)*1e-4)); // packed value to g/m3
const DIM=Float32Array.from(scaled,mass=>144.7*.2*mass**.88),DIM_RAIN=Float32Array.from(scaled,mass=>2.24*.16*mass**.75),
 DIM_SNOW=Float32Array.from(scaled,mass=>10.36*.03*mass**.78); // extinction per km, as cloudExtinction in the shader

/**
 * How much light reaches every cell, worked out once per hour instead of at every step of every ray. The idea, and the way
 * depth is stored so it blends smoothly, come from the light cache in Cloud Lab by Lovis Odin (MIT,
 * https://github.com/lovisdotio/cloud-lab). One pass from the top layer down follows the sun's slant; the other looks
 * straight up through a slowly widening cone.
 * `sun` is the direction to the light (east, north, up); `extent` the grid's width and depth in metres.
 * Returns {light: [towards the sun, open sky] per cell, ground: sunlight left at the model ground per column}, 0..255.
 */
export function lightClouds(...input){return finish(lightSteps(...input));}
/** Run one of the generators below to its end. */
export function finish(steps){for(;;){const {done,value}=steps.next();if(done)return value;}}
/** lightClouds in pieces of a few ms, for callers that must not hold up the page. */
export function* lightSteps(values,terrain,sun,extent,shape=CLOUD_SHAPE,centres=layerCentres()){
 const [nz,ny,nx]=shape,layer=ny*nx,light=new Uint8Array(nz*layer*2),ground=new Uint8Array(layer).fill(255);
 const rise=Math.max(sun[2],.12),flat=Math.hypot(sun[0],sun[1])||1,slope=Math.sqrt(1-Math.min(rise,1)**2)/rise; // metres across per metre up
 let above=new Float32Array(layer),here=new Float32Array(layer),aboveSky=new Float32Array(layer),sky=new Float32Array(layer);
 let dimAbove=new Float32Array(layer),dim=new Float32Array(layer),lit=false; // lit: some cloud at or above this layer
 for(let z=nz-1;z>=0;z--){
  const thick=(z+1<nz?centres[z+1]-centres[z]:0)/1000,start=z*layer; // km
  let any=false;
  for(let j=0,i=start*4;j<layer;j++,i+=4){
   const value=values[i+3]?0:DIM[values[i]]+DIM_RAIN[values[i+1]]+DIM_SNOW[values[i+2]];
   dim[j]=value;if(value)any=true;
  }
  if(!any&&!lit){light.fill(255,start*2,(start+layer)*2);continue;}
  lit=true;yield;
  const east=sun[0]/flat*slope*thick*1000/extent[0]*nx,north=sun[1]/flat*slope*thick*1000/extent[1]*ny;
  const path=thick/rise,ix=Math.floor(east),iy=Math.floor(north),fx=east-ix,fy=north-iy,spread=Math.min(.12*thick,.2);
  for(let y=0,j=0;y<ny;y++){
   const y0=Math.min(ny-1,Math.max(0,y+iy))*nx,y1=Math.min(ny-1,Math.max(0,y+iy+1))*nx,up=y+1<ny?nx:0,down=y?nx:0;
   for(let x=0;x<nx;x++,j++){
    const x0=Math.min(nx-1,Math.max(0,x+ix)),x1=Math.min(nx-1,Math.max(0,x+ix+1));
    const a=y0+x0,b=y0+x1,c=y1+x0,d=y1+x1,wa=(1-fx)*(1-fy),wb=fx*(1-fy),wc=(1-fx)*fy,wd=fx*fy;
    here[j]=above[a]*wa+above[b]*wb+above[c]*wc+above[d]*wd
     +.5*path*(dim[j]+dimAbove[a]*wa+dimAbove[b]*wb+dimAbove[c]*wc+dimAbove[d]*wd);
    const mid=aboveSky[j];
    sky[j]=mid+spread*(aboveSky[x?j-1:j]+aboveSky[x+1<nx?j+1:j]+aboveSky[j-down]+aboveSky[j+up]-4*mid)+.5*thick*(dim[j]+dimAbove[j]);
    const out=(start+j)*2;
    light[out]=255/(1+.24*here[j])+.5;light[out+1]=255/(1+.24*sky[j])+.5;
   }
  }
  // The last layer written above the model ground is the light that reaches it. Diffuse light keeps thick decks off black.
  for(let j=0;j<layer;j++)if(centres[z]>=terrain[j]||z===nz-1)ground[j]=255*(.3*Math.exp(-.06*here[j])+.7*Math.exp(-.7*here[j]))+.5;
  [above,here]=[here,above];[aboveSky,sky]=[sky,aboveSky];[dimAbove,dim]=[dim,dimAbove];
 }
 return {light,ground};
}

/** Where it is raining at the ground this hour, 0..255 per column: the rain in the first layer above the model ground. */
export function wetGround(values,terrain,shape=CLOUD_SHAPE,centres=layerCentres()){
 const layer=shape[1]*shape[2],wet=new Uint8Array(layer);
 for(let j=0;j<layer;j++){
  let z=0;while(z<shape[0]-1&&centres[z]<terrain[j])z++;
  wet[j]=255*Math.sqrt(Math.min(1,scaled[values[(z*layer+j)*4+1]]/.12)); // about 2 mm an hour counts as fully wet
 }
 return wet;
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
 * CLOUD_LIGHT (the 3D scene) lights each sample from the light cache instead of two extra cloud samples, and needs
 * sampler3D lightNow, lightPrevious; vec3 cloudSunlight, cloudSky, cloudRain (the tint of rain); float cloudToward (cosine from the view ray to the
 * light), cloudFall (km the streaks in rain and snow have fallen), and CLOUD_WIDE. It returns linear light.
 * CLOUD_WIDE adds the coarser clouds around the detailed box: sampler3D wideNow, widePrevious, wideCoarseNow, wideCoarsePrevious, wideLightNow, wideLightPrevious; float cloudWide (0 =
 * none, 1 = the point runs over the wide box) and vec4 cloudInner (the detailed box in it); the wideCoarse samplers are for
 * CLOUD_SKIP and the wideLight ones for CLOUD_LIGHT.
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
float cloudMargin(vec2 p){return min(min(p.x,1.0-p.x),min(p.y,1.0-p.y));}
#ifdef CLOUD_WIDE
vec3 cloudDetailed(vec3 p){return vec3((p.xy-cloudInner.xy)/cloudInner.zw,p.z);}
// 1 inside the detailed box, 0 outside it, and a blend of both forecasts along its edge.
float cloudNear(vec3 p){return cloudWide<0.5?1.0:smoothstep(0.0,0.12,cloudMargin(cloudDetailed(p).xy));}
vec4 cloudWideCell(vec3 point){
 vec3 uvw=vec3(point.xy,cloudLayer(max(point.z,0.0)));
 vec4 now=texture(wideNow,uvw);
 return cloudBlend>=1.0?now:mix(texture(widePrevious,uvw),now,cloudBlend);
}
vec4 cloudAnywhere(vec3 p,float near){
 vec4 value=near>0.0?cloudCell(cloudDetailed(p)):vec4(0.0);
 return near<1.0?mix(cloudWideCell(p),value,near):value;
}
#else
vec4 cloudAnywhere(vec3 p,float near){return cloudCell(p);}
#endif
#ifdef CLOUD_LIGHT
const vec3 WIDE=vec3(0.0133,0.0133,0.031),LUMP=vec3(0.047,0.047,0.083),CURL=vec3(0.19,0.19,0.28); // noise scales, per km
const float NUDGE=3500.0,LAG=1.6; // NUDGE: metres per unit of noise; LAG: longer steps where the picture is nearly settled
float cloudLobe(float g){float d=1.0+g*g-2.0*g*cloudToward;return (1.0-g*g)/(d*sqrt(d));}
// Light scattered once, then softer and wider the more often it bounces: weights after Cloud Lab (MIT).
vec3 cloudGlow(vec3 point,float near,float extra,float phase){
 float layer=cloudLayer(max(point.z,0.0));
 vec2 seen=vec2(0.0);
 if(near>0.0){
  vec3 uvw=vec3(cloudDetailed(point).xy,layer);
  seen=texture(lightNow,uvw).rg;
  if(cloudBlend<1.0)seen=mix(texture(lightPrevious,uvw).rg,seen,cloudBlend);
 }
 if(near<1.0){
  vec3 uvw=vec3(point.xy,layer);
  vec2 far=texture(wideLightNow,uvw).rg;
  if(cloudBlend<1.0)far=mix(texture(wideLightPrevious,uvw).rg,far,cloudBlend);
  seen=mix(far,seen,near);
 }
 vec2 depth=(1.0/max(seen,vec2(0.004))-1.0)/0.24;
 float sun=depth.x+extra;
 float often=(0.406+0.103*cloudToward)*exp(-0.32*sun)+(0.221+0.02*cloudToward)*exp(-0.094*sun)+0.068*exp(-0.034*sun);
 float open=0.35*exp(-0.5*(depth.y+extra))+0.4*exp(-0.09*depth.y)+0.12;
 return cloudSunlight*(phase*exp(-sun)+often)+cloudSky*open;
}
#else
const float LAG=0.0;
#endif
// rgb premultiplied by alpha. firstAt is the distance to the first visible sample.
vec4 marchClouds(float entry,float exitAt,float jitter,out float firstAt){
 vec3 a=cloudPoint(entry),b=cloudPoint(exitAt);
 float span=exitAt-entry;
 float across=length((b.xy-a.xy)*cloudExtent)/span,climb=abs(b.z-a.z)/span; // metres per unit t
 float metres=max(length(vec2(across,climb)),1e-6);
 float wideCell=0.7*cloudExtent.x/${f(CLOUD_SHAPE[2])};
 float cell=wideCell;
 float t=entry,leastStep=span/${f(steps)};
 bool inAir=false,started=false;
 vec4 acc=vec4(0.0);firstAt=-1.0;
#ifdef CLOUD_LIGHT
 float phase=0.22+0.335*cloudLobe(0.64)+0.043*cloudLobe(0.89)+0.13*cloudLobe(-0.28);
#endif
 for(int i=0;i<${steps*2};i++){
  if(t>=exitAt||acc.a>=${f(maxAlpha)}-0.0001)break;
  vec3 p=cloudPoint(t);
  float thick=cloudThickness(p.z);
  float near=1.0;
#ifdef CLOUD_WIDE
  near=cloudNear(p);
  cell=wideCell*mix(1.0,cloudInner.z,near);
#endif
#ifdef CLOUD_SKIP
  vec3 block=vec3(p.xy,cloudLayer(max(p.z,0.0)));
#ifdef CLOUD_WIDE
  float busy=0.0;
  if(near>0.0){
   vec3 inner=cloudDetailed(block);
   busy=texture(coarseNow,inner).r;
   if(cloudBlend<1.0)busy=max(busy,texture(coarsePrevious,inner).r);
  }
  if(near<1.0){
   busy=max(busy,texture(wideCoarseNow,block).r);
   if(cloudBlend<1.0)busy=max(busy,texture(wideCoarsePrevious,block).r);
  }
#else
  float busy=texture(coarseNow,block).r;
  if(cloudBlend<1.0)busy=max(busy,texture(coarsePrevious,block).r);
#endif
  if(busy<0.5){
   float lower=cloudThickness(max(p.z-${f(COARSE_CELLS[0])}*thick,0.0));
   t+=min(${f(COARSE_CELLS[0]*.95)}*lower/max(climb,1e-6),${f(COARSE_CELLS[2]*1.8)}*cell/max(across,1e-6));
   continue;
  }
#endif
  // About a layer at a time, so shallow fog holds together; across the grid, most of a cell, or coarser with distance
  // and budget. Steps lengthen behind cloud that already hides most of the view.
#ifdef CLOUD_WIDE
  // Far clouds are read in coarser layers, most of all away from the county: finer than a pixel or two is wasted work.
  thick=max(thick,min(0.0006*t*metres,mix(300.0,130.0,near))*mix(1.0,0.6,near));
#ifndef CLOUD_LIGHT
  thick=max(thick,130.0*(1.0-near));
#endif
#endif
  float ds=min(0.9*thick/max(climb,1e-6),max(cell/max(across,1e-6),max(leastStep,0.006*t)))*(1.0+1.2*acc.a+LAG*acc.a*acc.a);
  if(!started){t+=ds*jitter;started=true;p=cloudPoint(t);if(t>=exitAt)break;}
#ifdef CLOUD_LIGHT
  // Read the grid up to a third of a cell off, by smooth noise, so 3.5 km cells do not show as squares. That is finer than
  // the forecast can place a cloud, and nothing moves to another cell.
  vec3 q=vec3(p.xy*cloudExtent,p.z)/1000.0;
  vec2 wide=texture(cloudNoise,q.yxz*WIDE+0.37).rg;
  vec4 value=cloudAnywhere(vec3(p.xy+(wide-vec2(0.65,0.68))*NUDGE*mix(3.4,1.0,near)/cloudExtent,p.z),near);
#else
  vec4 value=cloudAnywhere(p,near);
#endif
  if(value.a>0.5){if(inAir)break;t+=ds;continue;} // reached the ground: do not draw what is behind the mountain
  inAir=true;
  if(value.r+value.g+value.b<0.004){t+=ds;continue;}
#ifdef CLOUD_LIGHT
  // Billows: rounded lumps from about 15 km down to 1 km carved out of the forecast cloud, deep at thin edges, shallow in
  // decks, and gathered into rougher and smoother patches as real cloud fields are.
  float fine=1.0-smoothstep(500.0,1500.0,ds*metres),solid=smoothstep(0.35,0.68,value.r);
  float depth=0.0,lit=value.r;
  if(lit>0.0){
   depth=mix(0.36,mix(0.07,0.17,smoothstep(0.5,0.8,wide.r)),solid);
   float carve=0.6*(1.0-wide.r)+0.55*(1.0-texture(cloudNoise,q*LUMP).r);
   if(fine>0.0)carve+=0.42*fine*(0.5-texture(cloudNoise,q.yxz*CURL).g);
   value.r-=depth*clamp(carve,0.0,1.0);
  }
  if(value.g+value.b>0.0){
   float streak=texture(cloudNoise,vec3(q.xy*0.061,(q.z+cloudFall)*0.03)).r;
   value.gb-=0.2*(1.0-streak)*step(0.001,value.gb);
  }
#elif defined(CLOUD_DETAIL)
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
#ifdef CLOUD_LIGHT
  // The lump just sunward of this point shades it, so billows look round at a scale the forecast grid cannot hold.
  float shade=0.0;
  if(part.x>0.01&&acc.a<0.6){
   float ahead=1.0-texture(cloudNoise,(q+cloudSun*0.7)*LUMP).r;
   shade=min(0.65*cloudWater(max(lit-depth*(0.6*(1.0-wide.r)+0.55*ahead),0.0)),3.5);
  }
  vec3 tint=cloudGlow(p,near,shade,phase)*(part.x*vec3(1.0)+part.y*cloudRain+part.z*vec3(0.36,0.52,0.80))/total;
#else
  float sunlit=0.5;
  if(part.x>0.01&&acc.a<0.7){
   vec3 reach=vec3(cloudSun.xy/cloudExtent,cloudSun.z);
   float over=0.35*cloudWater(cloudAnywhere(p+reach*350.0,near).r)+1.1*cloudWater(cloudAnywhere(p+reach*1300.0,near).r);
   sunlit=exp(-0.16*over);
  }
  vec3 tint=(part.x*mix(vec3(0.44,0.51,0.61),vec3(0.99,0.99,1.0),sunlit*relief)
   +part.y*vec3(0.30,0.38,0.50)+part.z*vec3(0.76,0.83,0.92))/total;
#endif
#ifdef CLOUD_LIGHT
  // The wide box ends in a ragged fade, not a wall.
  float edge=cloudWide<0.5?smoothstep(0.0,0.08,cloudMargin(p.xy)):smoothstep(0.02,0.2,cloudMargin(p.xy)+0.2*(wide.r-0.65));
#elif defined(CLOUD_WIDE)
  float edge=cloudWide<0.5?smoothstep(0.0,0.08,cloudMargin(p.xy)):smoothstep(0.0,0.2,cloudMargin(p.xy));
#else
  float edge=smoothstep(0.0,${f(edge)},min(min(p.x,1.0-p.x),min(p.y,1.0-p.y)));
#endif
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

/** Tileable billows for the lit clouds: two channels of rounded lumps (1 = middle of a lump, 0 = the gap between), broad and
 *  fine, each mixing two sizes with smooth noise so the lumps do not look regular. */
export function cloudBillows(size=64){return finish(billowSteps(size));}
export function* billowSteps(size=64){
 let seed=20261228;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const wrap=(i,n)=>(i+n)%n;
 function* lumps(n){
  const seeds=Float32Array.from({length:n**3*3},random),out=new Float32Array(size**3);
  for(let z=0,i=0;z<size;z++){yield;for(let y=0;y<size;y++)for(let x=0;x<size;x++,i++){
   const u=x*n/size,v=y*n/size,w=z*n/size,a=u|0,b=v|0,c=w|0;let near=1;
   for(let k=c-1;k<=c+1;k++)for(let j=b-1;j<=b+1;j++)for(let h=a-1;h<=a+1;h++){
    const s=((wrap(k,n)*n+wrap(j,n))*n+wrap(h,n))*3,dx=h+seeds[s]-u,dy=j+seeds[s+1]-v,dz=k+seeds[s+2]-w;
    near=Math.min(near,dx*dx+dy*dy+dz*dz);
   }
   out[i]=1-near; // squared distance: round tops, sharp creases
  }}
  return out;
 }
 const wide=yield* lumps(4),middle=yield* lumps(9),small=yield* lumps(16),smooth=cloudNoise(32),half=size/32,out=new Uint8Array(size**3*2);
 for(let z=0,i=0;z<size;z++)for(let y=0;y<size;y++)for(let x=0;x<size;x++,i++){
  const s=smooth[(((z/half)|0)*32+((y/half)|0))*32+((x/half)|0)]/255;
  out[i*2]=255*(.5*wide[i]+.25*middle[i]+.25*s);out[i*2+1]=255*(.6*middle[i]+.4*small[i]);
 }
 return out;
}
