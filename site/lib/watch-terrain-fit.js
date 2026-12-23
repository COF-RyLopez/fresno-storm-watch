/** Fit a ground footprint with room for screen-sized labels and navigation.
 * MapLibre's cameraForBounds is unpitched. Near-side ground is magnified when
 * that camera tilts: increasing distance by 1 + sin(pitch)*tan(fov/2) bounds
 * that magnification for every corner of the original overhead fit.
 * Symmetric padding keeps the calculated centre on the footprint midpoint.
 * `room` is the least padding on each side, for labels; a continent view needs none.
 * This is a display fit, not a terrain viewshed or hydraulic calculation.
 */
export function fitWatchBounds(map,bounds,{width,height,padding=55,room=96,pitch=50,animate=true,reducedMotion=false}) {
  const requested=typeof padding==='number'?{top:padding,bottom:padding,left:padding,right:padding}:padding;
  const horizontal=Math.min(Math.max(room,requested.left,requested.right),Math.max(0,(width-80)/2));
  const vertical=Math.min(Math.max(room,requested.top,requested.bottom),Math.max(0,(height-80)/2));
  const safe={top:vertical,bottom:vertical,left:horizontal,right:horizontal};
  const camera=map.cameraForBounds([[bounds[0],bounds[1]],[bounds[2],bounds[3]]],{padding:safe,maxZoom:14,bearing:0});
  if (!camera) return;
  const halfFov=map.getVerticalFieldOfView()*Math.PI/360;
  const zoomOut=Math.log2(1+Math.sin(pitch*Math.PI/180)*Math.tan(halfFov));
  map.flyTo({...camera,zoom:camera.zoom-zoomOut,pitch,duration:animate&&!reducedMotion?850:0});
}
