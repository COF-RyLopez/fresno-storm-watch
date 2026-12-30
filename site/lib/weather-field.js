/** Turns a forecast picture made of amount classes into a surface whose height is the class. Between two forecast times the map
 *  can then slide each class edge from one place to the next, the way weather apps do, instead of fading one picture over
 *  another. On a published time the edges are exactly the published ones: only the time between is a drawing. */

const ROWS=48; // rows worked through between looks at the clock
const REACH=8; // pixels over which a class with nothing above it (or nothing below) levels off
const pause=()=>new Promise(done=>setTimeout(done,0));
/** Lets the map draw whenever this work has held the page for `most` milliseconds: a quarter of one picture at 60 a second. */
function breather(yieldTo,most=4){
 let since=performance.now();
 return async()=>{if(performance.now()-since<most)return;await yieldTo();since=performance.now();};
}

/** Distance in pixels to the nearest marked pixel, in two sweeps. Infinity when nothing is marked.
 *  @param {(cls:number)=>boolean} marked @param {()=>Promise<void>} rest */
async function distances(classes,width,height,marked,rest){
 const d=new Float32Array(classes.length),far=1e9,side=1,corner=Math.SQRT2;
 for(let i=0;i<d.length;i++)d[i]=marked(classes[i])?0:far;
 for(let y=0,i=0;y<height;y++){if(y%ROWS===0)await rest();for(let x=0;x<width;x++,i++){
  let v=d[i];if(!v)continue;
  if(x&&d[i-1]+side<v)v=d[i-1]+side;
  if(y){const u=i-width;
   if(d[u]+side<v)v=d[u]+side;
   if(x&&d[u-1]+corner<v)v=d[u-1]+corner;
   if(x<width-1&&d[u+1]+corner<v)v=d[u+1]+corner;}
  d[i]=v;
 }}
 for(let y=height-1,i=d.length-1;y>=0;y--){if(y%ROWS===0)await rest();for(let x=width-1;x>=0;x--,i--){
  let v=d[i];if(!v)continue;
  if(x<width-1&&d[i+1]+side<v)v=d[i+1]+side;
  if(y<height-1){const u=i+width;
   if(d[u]+side<v)v=d[u]+side;
   if(x&&d[u-1]+corner<v)v=d[u-1]+corner;
   if(x<width-1&&d[u+1]+corner<v)v=d[u+1]+corner;}
  d[i]=v;
 }}
 return d;
}

/** Class k becomes a height from k to k+1: k at its lower edge, rising to k+1 at the edge of the class above. A class below 0
 *  is missing data and stays missing. Works in short steps so a playing map keeps moving.
 *  @param {Int8Array} classes @returns {Promise<Float32Array>} pairs of height and 1 (known) or 0 (missing) */
export async function classSurface(classes,width,height,{yieldTo=pause}={}){
 const out=new Float32Array(classes.length*2),present=new Uint8Array(128),rest=breather(yieldTo);
 for(let i=0;i<classes.length;i++)if(classes[i]>=0)present[classes[i]]=1;
 for(let k=0;k<present.length;k++){
  if(!present[k])continue;
  const below=await distances(classes,width,height,c=>c>=0&&c<k,rest);
  const above=await distances(classes,width,height,c=>c>k,rest);await rest();
  for(let i=0;i<classes.length;i++){
   if(i%(ROWS*width)===0)await rest();
   if(classes[i]!==k)continue;
   const low=below[i]<1e8?below[i]-.5:null,high=above[i]<1e8?above[i]-.5:null;
   out[2*i]=k+(low===null?high===null?(k?.5:0):REACH/(REACH+high):low/(low+(high??REACH)));
   out[2*i+1]=1;
  }
 }
 return out;
}

/** Values already on a grid, as a height per class. @param {readonly number[]} stops the lower limit of each class, rising */
export function valueSurface(values,stops){
 const out=new Float32Array(values.length*2),last=stops.length-1;
 for(let i=0;i<values.length;i++){
  const v=values[i];if(v===null||!Number.isFinite(v))continue;
  let k=0;while(k<last&&v>=stops[k+1])k++;
  const step=k<last?stops[k+1]-stops[k]:stops[last]-(stops[last-1]??0)||1;
  out[2*i]=k+Math.max(0,Math.min(.99,(v-stops[k])/step));out[2*i+1]=1;
 }
 return out;
}

/** The class painted at every `step`th pixel. @param {{rgb:readonly number[],cls:number}[]} palette @param {number} clear class of an unpainted pixel */
export function readClasses(pixels,width,height,palette,clear,step=2){
 const w=Math.floor(width/step),h=Math.floor(height/step),out=new Int8Array(w*h).fill(clear),memo=new Map(),half=step>>1;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*((y*step+half)*width+x*step+half);if(!pixels[i+3])continue;
  const key=pixels[i]<<16|pixels[i+1]<<8|pixels[i+2];
  let cls=memo.get(key);
  if(cls===undefined){
   let nearest=600;cls=clear; // canvas alpha is premultiplied, so a colour can read back a few steps off
   for(const p of palette){const d=(p.rgb[0]-pixels[i])**2+(p.rgb[1]-pixels[i+1])**2+(p.rgb[2]-pixels[i+2])**2;if(d<nearest){nearest=d;cls=p.cls;}}
   memo.set(key,cls);
  }
  out[y*w+x]=cls;
 }
 return {classes:out,width:w,height:h};
}

async function pixelsOf(blob){
 const image=await createImageBitmap(blob),{width,height}=image;
 const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):Object.assign(document.createElement('canvas'),{width,height});
 const context=/** @type {any} */(canvas.getContext('2d',{willReadFrequently:true}));
 context.drawImage(image,0,0);image.close?.();
 return {data:context.getImageData(0,0,width,height).data,width,height};
}
const NOTHING=[0,0,0,0];
/** @param {readonly {rgba:readonly number[]}[]} bands @returns {Promise<any>} WPC rain; an unpainted place is class 0, drawn clear. */
export async function rainSurface(blob,bands){
 const colors=[NOTHING,...bands.map(b=>b.rgba)];
 if(!blob)return {width:1,height:1,data:new Float32Array([0,1]),colors,soft:.12};
 const image=await pixelsOf(blob),read=readClasses(image.data,image.width,image.height,bands.map((b,i)=>({rgb:b.rgba,cls:i+1})),0);
 return {width:read.width,height:read.height,data:await classSurface(read.classes,read.width,read.height),colors,soft:.12};
}
const hex=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
export const NO_SNOW=[55,97,119,80]; // as painted by scripts/collect-ndfd-snow.py: in the grid, none expected
/** @param {{color:string}[]} legend NWS new snow; an unpainted place is missing, not zero. */
export async function snowSurface(blob,legend){
 const colors=[NO_SNOW,...legend.map(b=>[...hex(b.color),220])],image=await pixelsOf(blob);
 const read=readClasses(image.data,image.width,image.height,colors.map((rgb,cls)=>({rgb,cls})),-1);
 return {width:read.width,height:read.height,data:await classSurface(read.classes,read.width,read.height),colors,soft:.12};
}
