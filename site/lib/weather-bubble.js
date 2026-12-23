/** A number on a place, drawn once for both maps: dark disc, ring in the map's own colour for that value, a point on the ground. */
export const BUBBLE_PX=56;
export function weatherBubble({label,unit,color}){
 const scale=2,long=label.length>3,w=(long?64:48)*scale,h=BUBBLE_PX*scale,c=document.createElement('canvas');c.width=w;c.height=h;
 const g=c.getContext('2d');g.scale(scale,scale);
 const W=w/scale,box=44;
 g.fillStyle='#13232bf2';g.strokeStyle=color;g.lineWidth=3;
 g.beginPath();g.moveTo(W/2-6,box);g.lineTo(W/2,box+9);g.lineTo(W/2+6,box);g.closePath();g.fillStyle=color;g.fill();
 g.fillStyle='#13232bf2';g.beginPath();g.roundRect(2,2,W-4,box-2,21);g.fill();g.stroke();
 g.textAlign='center';g.textBaseline='middle';
 g.fillStyle='#f6fbfd';g.font=`700 ${long?13:19}px system-ui, sans-serif`;g.fillText(label,W/2,20);
 g.fillStyle='#b9cbd2';g.font='600 10px system-ui, sans-serif';g.fillText(unit,W/2,35);
 return g.getImageData(0,0,w,h);
}
