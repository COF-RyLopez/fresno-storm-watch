import test from 'node:test';
import assert from 'node:assert/strict';

// A separate pinhole projection checks the full extent, not just returned options.
const {fitWatchBounds}=await import('../site/lib/watch-terrain-fit.js').catch(()=>({}));
const rad=n=>n*Math.PI/180;
function harness(width,height){
 const fov=2*Math.atan(1/3),C=height/(2*Math.tan(fov/2));let result,pad;
 return {get result(){return result;},get pad(){return pad;},getVerticalFieldOfView:()=>fov*180/Math.PI,
 cameraForBounds(bounds,options){
  pad=options.padding;
  const scale=Math.min((width-2*pad.left)/2,(height-2*pad.top)/2);
  return {center:[0,0],zoom:Math.log2(scale),bearing:0};
 },flyTo(value){result=value;},
 corners(){const scale=2**result.zoom,d=C/scale,p=rad(result.pitch);
  return [-1,1].flatMap(x=>[-1,1].map(z=>({
   x:width/2+C*x/(d-z*Math.sin(p)),y:height/2+C*z*Math.cos(p)/(d-z*Math.sin(p)),
  })));
 }};
}
test('tilted and overhead fits retain western/eastern edges and control clearance',()=>{
 assert.equal(typeof fitWatchBounds,'function','missing perspective-aware fit');
 for(const [width,height]of [[390,360],[900,600]])for(const pitch of [0,50]){
  const map=harness(width,height);
  fitWatchBounds(map,[-120,36,-118,38],{width,height,pitch,padding:{top:75,bottom:45,left:45,right:45},animate:false});
  for(const point of map.corners()){
   assert(point.x>=map.pad.left-1e-7&&point.x<=width-map.pad.right+1e-7,JSON.stringify({width,height,pitch,point,pad:map.pad}));
   assert(point.y>=map.pad.top-1e-7&&point.y<=height-map.pad.bottom+1e-7);
  }
  assert(map.pad.left>=85&&map.pad.bottom>=85,'leave space for gauge labels and navigation');
 }
});
test('reduced motion disables fit animation without snapping fractional zoom',()=>{
 assert.equal(typeof fitWatchBounds,'function');const map=harness(900,600);
 fitWatchBounds(map,[-120,36,-118,38],{width:900,height:600,pitch:50,padding:55,animate:true,reducedMotion:true});
 assert.equal(map.result.duration,0);assert.notEqual(map.result.zoom,Math.round(map.result.zoom));
});
test('small viewports retain a nonzero drawable area and unavailable fits do not fly',()=>{
 assert.equal(typeof fitWatchBounds,'function');const map=harness(170,160);
 fitWatchBounds(map,[-120,36,-118,38],{width:170,height:160,pitch:50,padding:200});
 assert(map.pad.left*2<170&&map.pad.top*2<160);
 let called=false;fitWatchBounds({getVerticalFieldOfView:()=>36.87,cameraForBounds:()=>undefined,flyTo(){called=true;}},[-120,36,-118,38],{width:390,height:360,pitch:50});
 assert.equal(called,false);
});
