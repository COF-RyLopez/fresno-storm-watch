/** A number on a place, drawn once for both maps: the number, the place's name, and a dot on the ground in the map's own
 *  colour for that value. No box, so the weather underneath stays in view. The unit is in the legend and the readout. */
export const BUBBLE_PX=56;
export function weatherBubble({label,color,place=''}){
 const scale=2,h=BUBBLE_PX*scale,c=document.createElement('canvas'),g=c.getContext('2d');
 const big=`700 ${label.length>3?15:20}px system-ui, sans-serif`,small='500 11px system-ui, sans-serif';
 const width=(font,text)=>{g.font=font;return g.measureText(text).width;};
 const W=Math.ceil(Math.max(width(big,label),width(small,place))+10),w=W*scale;
 c.width=w;c.height=h;g.scale(scale,scale);
 g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';g.strokeStyle='#0d161be6';
 const text=(font,value,y,fill,halo)=>{g.font=font;g.lineWidth=halo;g.strokeText(value,W/2,y);g.fillStyle=fill;g.fillText(value,W/2,y);};
 text(big,label,14,'#ffffff',4);
 if(place)text(small,place,31,'#dfe9ec',3);
 g.beginPath();g.arc(W/2,BUBBLE_PX-8,4,0,Math.PI*2);g.fillStyle=color;g.fill();g.lineWidth=1.5;g.strokeStyle='#ffffff';g.stroke();
 return g.getImageData(0,0,w,h);
}
