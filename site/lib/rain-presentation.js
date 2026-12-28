/** Fixed amount classes, not hazard/action thresholds: dark blue for a little to pale yellow for a lot, so the most rain is the brightest thing
 *  on the dark map. Shared by export and map key. */
export const RAIN_PRESENTATION='frog-rain-3';
export const RAIN_BANDS=Object.freeze([
 {value:.01,label:'0.01–<0.1',rgba:[30,72,112,130]},
 {value:.1,label:'0.1–<0.25',rgba:[31,98,152,165]},
 {value:.25,label:'0.25–<0.5',rgba:[42,135,186,185]},
 {value:.5,label:'0.5–<1',rgba:[84,178,200,200]},
 {value:1,label:'1–<2',rgba:[152,216,190,210]},
 {value:2,label:'2+',rgba:[240,236,160,220]},
].map(b=>Object.freeze({...b,rgba:Object.freeze(b.rgba),color:`rgb(${b.rgba.slice(0,3).join(',')})`})));

export function rainBand(value){
 if(typeof value!=='number'||!Number.isFinite(value)||value<.01)return null;
 return RAIN_BANDS.findLast(b=>value>=b.value);
}
/** Recolor display pixels only; never infer numerical rainfall from an arbitrary image. The publisher draws a thin outline
 *  between classes in blended colours that match none of them; with a width, each outline pixel takes the lower class it
 *  touches, so the outline does not show as a broken dark line. Anything else unknown stays clear. */
export function remapRainPixels(pixels,sourceLegend,width=0){
 const entries=sourceLegend.map(entry=>{
  const rgb=entry.color?.match(/^rgb\((\d+),(\d+),(\d+)\)$/),band=rainBand(entry.value);
  if(!rgb||!band)throw Error('Invalid publisher rain legend');
  return {rgb:rgb.slice(1).map(Number),band};
 });
 const memo=new Map(),classes=width?new Int8Array(pixels.length/4).fill(-1):null,outline=[];
 for(let i=0;i<pixels.length;i+=4){
  if(!pixels[i+3])continue;
  const key=(pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2];
  if(!memo.has(key)){
   let best=null,distance=24**2;
   for(const e of entries){const d=e.rgb.reduce((s,v,j)=>s+(v-pixels[i+j])**2,0);if(d<distance){distance=d;best=e.band;}}
   memo.set(key,best);
  }
  const band=memo.get(key);
  if(!band){if(classes)outline.push(i/4,pixels[i+3]);pixels[i+3]=0;continue;}
  if(classes)classes[i/4]=RAIN_BANDS.indexOf(band);
  pixels[i]=band.rgba[0];pixels[i+1]=band.rgba[1];pixels[i+2]=band.rgba[2];
  pixels[i+3]=Math.round(pixels[i+3]*band.rgba[3]/255);
 }
 for(let o=0;o<outline.length;o+=2){
  const at=outline[o],x=at%width;let low=-1;
  for(const dy of [-width,0,width])for(let dx=-1;dx<=1;dx++){
   const n=at+dy+dx,c=x+dx<0||x+dx>=width||n<0||n>=classes.length?-1:classes[n];
   if(c>=0&&(low<0||c<low))low=c;
  }
  if(low<0)continue;
  const {rgba}=RAIN_BANDS[low];pixels.set(rgba.slice(0,3),at*4);pixels[at*4+3]=Math.round(outline[o+1]*rgba[3]/255);
 }
 return pixels;
}
