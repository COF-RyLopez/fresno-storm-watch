/** A number on a place, drawn once for both maps: the number, the place's name, and a dot on the ground in the map's own
 *  colour for that value. No box, so the weather underneath stays in view. The unit is in the legend and the readout. */
export const BUBBLE_PX=56;
export function weatherBubble(p){
 return p.station?stationDisc(p):placeNumber(p);
}
/** A measured gust: a filled disc centred on its station, with the number and its unit inside. A doubtful one is only an outline. */
function stationDisc({label,color,unit,size,place=''}){
 const scale=2,c=document.createElement('canvas'),g=c.getContext('2d'),name='600 12px system-ui, sans-serif';
 g.font=name;
 // The name sits below, with the same room above, so the disc stays on the station.
 const W=Math.ceil(Math.max(size+4,place?g.measureText(place).width+8:0)),H=size+4+(place?32:0),x=W/2,y=H/2;
 c.width=W*scale;c.height=H*scale;g.scale(scale,scale);g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';
 g.beginPath();g.arc(x,y,size/2,0,Math.PI*2);g.fillStyle=unit?color:'#172126';g.fill();g.lineWidth=1.5;g.strokeStyle=unit?'#0d161b':color;g.stroke();
 g.fillStyle=unit?'#0d161b':color;g.font=`700 ${Math.round(size*(unit?.45:label==='?'?.65:.38))}px system-ui, sans-serif`;g.fillText(label,x,y-(unit?size*.1:0)+.5);
 if(unit){g.font=`600 ${Math.max(9,Math.round(size*.25))}px system-ui, sans-serif`;g.fillText(unit,x,y+size*.25);}
 if(place){g.font=name;g.lineWidth=4;g.strokeStyle='#0d161be6';g.strokeText(place,x,y+size/2+10);g.fillStyle='#fff';g.fillText(place,x,y+size/2+10);}
 return g.getImageData(0,0,c.width,c.height);
}
function placeNumber({label,color,place=''}){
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
