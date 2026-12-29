import {createGlideLayer} from './weather-glide-layer.js';
import {createWeatherRaster} from './weather-raster.js';

/** One weather layer on the standard map. Seen from above it is a gliding picture; tilted, it is the draped image that follows
 *  the terrain. Both show the same published frame, and whichever is leaving stays until the other is on the map. */
export function createWeatherGlide(map,id,{MercatorCoordinate,before,rasterBefore=before,duration=240,raster=createWeatherRaster(map,id,{before:rasterBefore,duration}),
 reducedMotion=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,createLayer=createGlideLayer}){
 const frames=new WeakMap();
 let layer=null,broken=false,shown=null,look={},draped=false,turn=0;
 const flat=()=>map.getPitch()<1;
 const usable=image=>!broken&&flat()&&!!(image?.surface||image?.picture);
 function frameOf(image){
  const source=image.surface??image.picture;let frame=frames.get(source);
  if(!frame||frame.local!==image.local)frames.set(source,frame={surface:image.surface,picture:image.picture,coordinates:image.coordinates,local:image.local,fade:image.fade});
  return frame;
 }
 function remove(){if(layer){const old=layer;layer=null;if(map.getLayer(old.id))map.removeLayer(old.id);}}
 let drapes=0;
 async function drape(image,paint){
  const mine=++drapes;
  if(image?.prepare)try{image={...image,...await image.prepare()};}catch{/* the picture as it came */}
  if(mine!==drapes)return false;
  draped=!!image?.blob;return raster.set(draped?image:null,paint);
 }
 function mount(){
  if(layer)return true;
  const made=createLayer({MercatorCoordinate,id:`${id}-glide`,opacity:zoom=>look.strength?.(zoom)??1,onFailure:()=>{
   // Fall back to the plain picture for good; the forecast itself is unaffected.
   broken=true;if(layer!==made)return;remove();if(shown)void drape(shown,look.paint);
  }});
  try{map.addLayer(made,before());layer=made;return true;}
  catch(error){console.warn('Smooth weather',error.message);broken=true;if(map.getLayer(made.id))map.removeLayer(made.id);return false;}
 }
 async function toDrape(){const image=shown,mine=turn;if(await drape(image,look.paint)&&mine===turn&&!flat())remove();}
 const onPitch=()=>{if(layer&&shown&&!draped&&!flat())void toDrape();};
 map.on('pitch',onPitch);
 return {
  /** @param {any} image @param {{paint?:any,strength?:(zoom:number)=>number}} appearance
   *  @param {{durationMs?:number,onMiddle?:()=>void}} [options] @returns {Promise<boolean>} */
  async set(image,appearance={},{durationMs=duration,onMiddle=()=>{}}={}){
   const mine=++turn;look=appearance;shown=image??null;
   if(!image){remove();return drape(null);}
   if(usable(image)&&mount()){
    const ok=await layer.show(frameOf(image),{durationMs:reducedMotion()?0:durationMs,onMiddle});
    if(ok&&mine===turn&&layer&&draped)void drape(null);
    // A graphics failure part-way has already put the plain picture up.
    return ok||broken&&mine===turn;
   }
   const started=Date.now(),ok=await drape(image,appearance.paint);
   if(ok&&mine===turn)remove();
   // Playing at a glide's pace but unable to glide: hold the picture for its share of the time instead of racing on.
   const rest=durationMs-(Date.now()-started);
   if(ok&&durationMs>duration&&rest>0)await new Promise(done=>setTimeout(done,rest));
   return ok;
  },
  get broken(){return broken;},
  settle(){layer?.settle();},
  destroy(){map.off('pitch',onPitch);turn++;remove();raster.destroy();},
 };
}
