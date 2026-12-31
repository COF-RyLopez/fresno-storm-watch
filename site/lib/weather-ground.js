/** Keeps a playing forecast from redrawing the whole map. MapLibre paints the ground (land, roads, water, weather) into textures
 *  that it lays over the terrain, and by default it throws all of them away whenever anything on the map changes. */
export const WEATHER_FLOOR='command-weather-floor';
const CEILING='command-weather-ceiling';

/** The basemap layer that weather goes under: the first one above the filled ocean and lakes. The basemap paints those after its
 *  first river lines, so weather placed under the first line was hidden by them, and storms ended at the coast.
 *  @param {{id:string,type:string}[]} layers from the bottom up @returns {string|undefined} */
export function aboveWater(layers){
 const water=layers.findLastIndex(l=>l.type==='fill'&&/^(Marine area|Water area|frog-waterbody)/.test(l.id));
 return (water<0?layers.find(l=>l.type==='line'||l.type==='symbol'):layers[water+1])?.id;
}

/** Two empty layers that the weather goes between, so the ground below and the lines above keep their own textures while the
 *  weather's changes. Returns the layer that weather is added under. */
export function addWeatherShelf(map,before){
 for(const id of [WEATHER_FLOOR,CEILING])map.addLayer({id,type:'custom',renderingMode:'2d',render(){}},before);
 return CEILING;
}

/** Place numbers stand on the ground but are never painted into it, so a new number need not repaint it.
 *  `sources` hold only such points. Returns a function that adds their pictures without a repaint. MapLibre reports a new
 *  picture twice, at once and at the next style update; the second also speaks for any other change made in between, so it
 *  is held back only when there was none.
 *  Uses parts of MapLibre that are not public: if an upgrade renames them, the repaint simply comes back. */
const CHANGES=['_updatedLayers','_removedLayers','_updatedSources','_updatedPaintProps'];
export function keepGround(map,sources){
 const style=map.style,repaint=map._terrainDataCallback,update=style?.update;
 if(typeof repaint!=='function'||typeof style?.off!=='function'||typeof update!=='function'||CHANGES.some(key=>!style[key]))return change=>change();
 let quiet=false,pictures=false;
 const listener=event=>{if(quiet&&event.dataType==='style'||sources.includes(event.sourceId))return;repaint(event);};
 style.off('data',repaint);style.on('data',listener);map._terrainDataCallback=listener;
 style.update=function(...args){
  quiet=pictures&&CHANGES.every(key=>!Object.keys(this[key]).length);pictures=false;
  try{return update.apply(this,args);}finally{quiet=false;}
 };
 return change=>{
  if(!style._changed)pictures=true; // otherwise something else already waits for the next update
  quiet=true;try{return change();}finally{quiet=false;}
 };
}
