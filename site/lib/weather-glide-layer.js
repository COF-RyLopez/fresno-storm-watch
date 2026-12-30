/** One weather picture that moves without a break from each time to the next, drawn on the graphics card in a single pass.
 *  A frame is either a `surface` (weather-field.js: class edges slide) or a `picture` (an ImageBitmap: colours blend).
 *  Seen from above it is drawn straight onto the map. On a tilted map (`draped`) MapLibre lays it over the terrain, tile by tile. */
const vertex=`#version 300 es
uniform mat4 matrix;uniform vec4 area;uniform float level;
out vec2 at;
const vec2 corners[6]=vec2[6](vec2(0,0),vec2(1,0),vec2(0,1),vec2(0,1),vec2(1,0),vec2(1,1));
void main(){at=mix(area.xy,area.zw,corners[gl_VertexID]);gl_Position=matrix*vec4(at,level,1.);}`;
const fragment=`#version 300 es
precision highp float;precision highp sampler2D;
in vec2 at;out vec4 pixel;
uniform sampler2D before,after;
uniform vec4 beforeBox,afterBox,beforeLocal,afterLocal;
uniform float progress,opacity,soft,fade;uniform bool surface;uniform int classes;uniform vec4 colors[10];
bool inside(vec2 p){return p.x>=0.&&p.y>=0.&&p.x<=1.&&p.y<=1.;}
float rise(float v,float low,float high){return smoothstep(0.,fade,v-low)*smoothstep(0.,fade,high-v);}
// Where a coarser map continues this one, thin out over the same edge as gfs-wide.js.
float share(vec4 local){
 if(local.x>=local.z)return 1.;
 float lon=at.x*360.-180.,lat=degrees(atan(sinh(3.14159265359*(1.-2.*at.y))));
 return rise(lon,local.x,local.z)*rise(lat,local.y,local.w);
}
vec4 paint(float height){
 float edge=clamp(floor(height+.5),1.,float(classes-1)),wide=max(soft,fwidth(height));
 return mix(colors[int(edge)-1],colors[int(edge)],clamp((height-edge)/wide+.5,0.,1.));
}
void main(){
 vec2 a=(at-beforeBox.xy)/(beforeBox.zw-beforeBox.xy),b=(at-afterBox.xy)/(afterBox.zw-afterBox.xy);
 vec4 A=texture(before,a),B=texture(after,b);
 float wa=inside(a)?1.-progress:0.,wb=inside(b)?progress:0.;
 if(!surface){pixel=(A*wa*share(beforeLocal)+B*wb*share(afterLocal))*opacity;return;}
 // Height counts only where it is known; .r is already weighted by .g, so missing cells never pull a value down.
 float known=A.g*wa+B.g*wb,height=(A.r*wa+B.r*wb)/max(known,1e-4);
 vec4 color=paint(height);
 float there=smoothstep(.35,.65,A.g)*wa*share(beforeLocal)+smoothstep(.35,.65,B.g)*wb*share(afterLocal);
 pixel=color*there*opacity;
}`;
function build(gl){
 const program=gl.createProgram();
 for(const [type,code]of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
  const shader=gl.createShader(type);gl.shaderSource(shader,code);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('Weather shader did not compile: '+gl.getShaderInfoLog(shader));
  gl.attachShader(program,shader);gl.deleteShader(shader);
 }
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Weather program did not link');
 return program;
}

/** @param {{MercatorCoordinate:any,id:string,opacity?:(zoom:number)=>number,now?:()=>number,later?:any,cancel?:any,onFailure?:()=>void}} options */
export function createGlideLayer({MercatorCoordinate,id,opacity=()=>1,now=()=>performance.now(),later=setTimeout,cancel=clearTimeout,onFailure=()=>{}}){
 let map,gl,program,vao,where={},from=null,to=null,move=null,failed=false,draped=false;
 const textures=new Map();
 const box=frame=>{
  if(!frame)return null;
  const a=MercatorCoordinate.fromLngLat(frame.coordinates[0]),b=MercatorCoordinate.fromLngLat(frame.coordinates[2]);
  return [a.x,a.y,b.x,b.y];
 };
 const drop=()=>{for(const [frame,texture]of textures)if(frame!==from&&frame!==to){gl?.deleteTexture(texture);textures.delete(frame);}};
 function finish(ok){
  const done=move;if(!done)return;
  move=null;cancel(done.timer);
  if(ok){from=null;drop();done.middle();}
  done.resolve(ok);
 }
 const progress=()=>move?Math.min(1,Math.max(0,(now()-move.start)/Math.max(1,move.duration))):1;
 const guard=()=>{cancel(move.timer);move.timer=later(()=>{finish(true);map?.triggerRepaint();},Math.max(0,move.start+move.duration-now())+400);}; // a hidden page draws nothing, and must not hold playback
 function upload(frame){
  let texture=textures.get(frame);if(texture)return texture;
  texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
  if(frame.surface){
   const {width,height,data}=frame.surface;
   // Weight each height by whether it is known before the card blends neighbours.
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RG16F,width,height,0,gl.RG,gl.FLOAT,data);
  }else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,frame.picture);
  for(const [key,value]of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,key,value);
  textures.set(frame,texture);return texture;
 }
 /** Upload what is needed and start the clock; true when there is something to draw. */
 function prepare(){
  if(from)upload(from);if(to)upload(to);
  // The first upload of a frame takes a moment; the move starts once it is ready.
  if(move&&!move.started){move.started=true;move.start=now();guard();}
 }
 function advance(p){if(move){if(p>=.5)move.middle();if(p>=1)finish(true);}if(move)map.triggerRepaint();}
 function fail(error){failed=true;console.warn('Smooth weather',error.message);finish(false);queueMicrotask(onFailure);}
 /** Draw the moment `p` with a matrix from the square world map to the target. */
 function draw(matrix,level,p){
  const before=from?upload(from):null,after=to?upload(to):null;
  const a=from??to,b=to??from,boxA=box(a),boxB=box(b),look=(b.surface??a.surface);
  gl.useProgram(program);gl.bindVertexArray(vao);
  gl.uniformMatrix4fv(where.matrix,false,matrix);
  gl.uniform4f(where.area,Math.min(boxA[0],boxB[0]),Math.min(boxA[1],boxB[1]),Math.max(boxA[2],boxB[2]),Math.max(boxA[3],boxB[3]));
  gl.uniform1f(where.level,level);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,before??after);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,after??before);
  gl.bindSampler(0,null);gl.bindSampler(1,null);
  gl.uniform1i(where.before,0);gl.uniform1i(where.after,1);
  gl.uniform4f(where.beforeBox,...boxA);gl.uniform4f(where.afterBox,...boxB);
  gl.uniform4f(where.beforeLocal,...(a.local??[0,0,0,0]));gl.uniform4f(where.afterLocal,...(b.local??[0,0,0,0]));
  gl.uniform1f(where.fade,b.fade??a.fade??1);
  // Arriving from nothing, or leaving, only the strength changes.
  gl.uniform1f(where.progress,from&&to?p:1);
  gl.uniform1f(where.opacity,opacity(map.getZoom())*(from&&to?1:to?p:1-p));
  gl.uniform1i(where.surface,look?1:0);
  if(look){
   gl.uniform1f(where.soft,look.soft);gl.uniform1i(where.classes,look.colors.length);
   const colors=new Float32Array(40);look.colors.forEach(([r,g,blue,alpha],i)=>{const k=alpha/255;colors.set([r/255*k,g/255*k,blue/255*k,k],4*i);});
   gl.uniform4fv(where.colors,colors);
  }
  gl.disable(gl.DEPTH_TEST);gl.disable(gl.STENCIL_TEST);gl.disable(gl.CULL_FACE);gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.drawArrays(gl.TRIANGLES,0,6);
  gl.bindVertexArray(null);gl.activeTexture(gl.TEXTURE0);
 }
 function drawTile(_gl,{tileID:{canonical:{x,y,z}}}){
  if(failed||!to&&!from)return;
  const n=2**z;
  try{draw(new Float32Array([2*n,0,0,0, 0,-2*n,0,0, 0,0,1,0, -2*x-1,2*y+1,0,1]),0,moment);}catch(error){fail(error);}
 }
 let moment=1; // every tile of one picture shows the same moment
 return {
  id,type:'custom',renderingMode:'2d',
  /** MapLibre redraws the ground's copy when this changes, and only drapes a layer that has `renderToTerrainTile`. */
  terrainTileRevision:0,
  get renderToTerrainTile(){return draped?drawTile:undefined;},
  get draped(){return draped;},
  /** Lay the picture over the terrain, or draw it flat. The same frame carries on at the same moment. */
  set draped(value){if(value===draped)return;draped=value;this.terrainTileRevision++;map?.triggerRepaint();},
  /** Once per picture, before any tile is drawn. */
  prerender(){
   if(!draped||failed||!to&&!from)return;
   try{const p=(prepare(),progress());if(move||moment!==p){moment=p;this.terrainTileRevision++;map.triggerRepaint();}advance(p);}catch(error){fail(error);}
  },
  onAdd(owner,context){
   gl=context;program=build(gl);vao=gl.createVertexArray();map=owner;
   where=Object.fromEntries(['matrix','area','level','before','after','beforeBox','afterBox','beforeLocal','afterLocal','progress','opacity','soft','fade','surface','classes','colors'].map(name=>[name,gl.getUniformLocation(program,name)]));
  },
  /** Move to this frame, or to nothing. Resolves true once it is fully shown, false when something newer took its place.
   *  `onMiddle` runs when the new time is the nearer of the two, which is when a label should change. */
  show(frame,{durationMs=240,onMiddle=()=>{}}={}){
   if(failed)return Promise.resolve(false);
   if(move){const nearer=progress()<.5?from:to;finish(false);to=nearer;}
   if(frame===to){onMiddle();return Promise.resolve(true);}
   from=to;to=frame;drop();
   return new Promise(resolve=>{
    let passed=false;
    move={start:now(),started:false,duration:durationMs,resolve,middle:()=>{if(!passed){passed=true;onMiddle();}},timer:undefined};
    this.terrainTileRevision++;guard();map?.triggerRepaint();
   });
  },
  /** Finish the move in hand quickly: a pause lands on a published time, never between two. */
  settle(ms=220){
   if(!move)return;
   const p=progress(),left=(1-p)*move.duration;if(left<=ms)return;
   move.duration=ms/(1-p);move.start=now()-p*move.duration;guard();map?.triggerRepaint();
  },
  get shown(){return !!(to||from);},
  render(_gl,{defaultProjectionData}){
   if(failed||!to&&!from)return;
   try{
    prepare();const p=progress();
    // With terrain on, the camera is measured from the ground at the middle of the view, so draw at that height.
    const centre=map.getCenter(),ground=map.terrain?map.transform?.elevation??0:0;
    draw(defaultProjectionData.mainMatrix,MercatorCoordinate.fromLngLat(centre,ground).z,p);
    advance(p);
   }catch(error){fail(error);}
  },
  clear(){finish(false);from=to=null;drop();this.terrainTileRevision++;map?.triggerRepaint();},
  onRemove(){finish(false);from=to=null;drop();if(program)gl.deleteProgram(program);if(vao)gl.deleteVertexArray(vao);program=vao=null;map=gl=null;},
 };
}
