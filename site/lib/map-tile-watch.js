/** Background tiles that fail on a phone are usually a dropped request, and MapLibre does not ask again on its own. Ask twice
 *  more, and only then say so, naming the part that is missing; take the notice back as soon as every tile arrives. A lost
 *  graphics context (a phone does this to a page left in the background) is announced until the map restores itself. */
const NAMES={terrain:'terrain height',relief:'terrain shading'};
const WAITS=[4000,20000];
/** @param {any} map @param {(notice: {kind:'tiles'|'context',text:string} | null) => void} notify */
export function watchMapTiles(map,notify,{schedule=setTimeout,cancel=clearTimeout}={}){
 const failed=new Map(),timers=new Set();let lost=false,said='';
 const later=(fn,ms)=>{const t=schedule(()=>{timers.delete(t);fn();},ms);timers.add(t);};
 const id=e=>{const t=e.tile?.tileID?.canonical;return e.sourceId&&t?`${e.sourceId}/${t.z}/${t.x}/${t.y}`:null;};
 function say(){
  const names=[...new Set([...failed.values()].filter(f=>f.tries>=WAITS.length).map(f=>NAMES[f.source]??'roads and place names'))];
  const text=lost?'The map picture was interrupted and is restarting.':names.length?`Part of the background did not load: ${names.join(', ')}.`:'';
  if(text===said)return;
  said=text;notify(text?{kind:lost?'context':'tiles',text}:null);
 }
 const onError=e=>{
  // Weather pictures and other single images have their own handling; this is for tiled background only.
  const key=id(e);if(!key||!['raster','raster-dem','vector'].includes(map.getSource(e.sourceId)?.type))return;
  const entry=failed.get(key)??{source:e.sourceId,tile:e.tile.tileID.canonical,tries:-1};
  entry.tries++;failed.set(key,entry);
  console.warn('Map background tile failed',key,e.error?.message);
  if(entry.tries<WAITS.length)later(()=>{
   if(!failed.has(key))return;
   try{map.refreshTiles(entry.source,[entry.tile]);}catch{failed.delete(key);say();}
  },WAITS[entry.tries]);
  say();
 };
 const onData=e=>{const key=id(e);if(key&&failed.has(key)&&e.tile.state==='loaded'){failed.delete(key);say();}};
 // A tile may have left the view: drop the ones given up on and ask once more. One still in view and missing reports again.
 const onMove=()=>{
  for(const [key,f] of failed)if(f.tries>=WAITS.length){failed.delete(key);try{map.refreshTiles(f.source,[f.tile]);}catch{/* source removed */}}
  say();
 };
 const onLost=()=>{lost=true;say();},onRestored=()=>{lost=false;say();};
 const events={error:onError,sourcedata:onData,moveend:onMove,webglcontextlost:onLost,webglcontextrestored:onRestored};
 for(const [name,fn] of Object.entries(events))map.on(name,fn);
 return ()=>{for(const [name,fn] of Object.entries(events))map.off(name,fn);for(const t of timers)cancel(t);timers.clear();failed.clear();};
}
