/** Map symbols for unconfirmed public reports (docs/unheard-reports.md): the picture says what, the dashed edge and "?" say nobody has confirmed it.
 * The diamond is the hazard shape of the NAPSG incident symbols. The pictures are our own: NAPSG's flood symbol is a house in water, and these are roads. */
export const REPORT_COLOR='#b9c8ff';
const INK='#141d22',WATER='#1769b5',RED='#c22b2b',SIZE=44;

/** @param {CanvasRenderingContext2D} c */
function flooding(c){
 // A car up to its doors, on two waves.
 c.fillStyle=INK;c.beginPath();c.moveTo(11.5,21);c.lineTo(14.5,19.5);c.lineTo(16.8,14.8);c.lineTo(25.2,14.8);c.lineTo(28,19.5);c.lineTo(31.2,21);c.lineTo(31.2,24.5);c.lineTo(11.5,24.5);c.closePath();c.fill();
 c.fillStyle='#fff';c.fillRect(17.5,16.4,3,3);c.fillRect(21.7,16.4,3,3);
 c.strokeStyle=WATER;c.lineWidth=2.6;c.lineCap='round';
 for(const [y,from,to] of [[25.5,10.5,32.5],[30.3,15.5,27.5]]){
  c.beginPath();for(let x=from;x<=to;x+=.5){const v=y+1.3*Math.sin((x-21.5)*Math.PI/3.1);if(x===from)c.moveTo(x,v);else c.lineTo(x,v);}c.stroke();
 }
}
/** @param {CanvasRenderingContext2D} c */
function closed(c){
 c.fillStyle=RED;c.beginPath();c.arc(21.5,22.5,8.6,0,Math.PI*2);c.fill();
 c.fillStyle='#fff';c.fillRect(15.8,20.8,11.4,3.4);
}
/** @param {CanvasRenderingContext2D} c */
function snow(c){
 c.strokeStyle=WATER;c.lineWidth=2.1;c.lineCap='round';
 for(let k=0;k<6;k++){
  const a=k*Math.PI/3+Math.PI/6,at=(r,turn=0)=>[21.5+r*Math.cos(a+turn),22.5+r*Math.sin(a+turn)];
  c.beginPath();c.moveTo(21.5,22.5);c.lineTo(...at(10.4));c.moveTo(...at(9.6,.42));c.lineTo(...at(6));c.lineTo(...at(9.6,-.42));c.stroke();
 }
}
/** A dark signal: no lamp lit, and struck through. It sits low and left, clear of the "?". @param {CanvasRenderingContext2D} c */
function signal(c){
 c.fillStyle=INK;c.beginPath();c.roundRect(15.8,13.6,8.6,20,2.4);c.fill();
 c.fillStyle='#aab5bb';for(const y of [17.2,23.6,30]){c.beginPath();c.arc(20.1,y,2.3,0,Math.PI*2);c.fill();}
 for(const [color,width] of [['#fff',5.2],[RED,2.8]]){c.strokeStyle=color;c.lineWidth=width;c.lineCap='round';c.beginPath();c.moveTo(12.4,28.6);c.lineTo(28.6,20);c.stroke();}
}
/** Two cars, nose to nose, and the bang above them. @param {CanvasRenderingContext2D} c */
function crashes(c){
 c.fillStyle=INK;
 for(const flip of [1,-1]){
  c.save();c.translate(21.5,0);c.scale(flip,1);
  c.beginPath();c.moveTo(-12.8,28.6);c.lineTo(-12.8,24.6);c.lineTo(-10.6,24);c.lineTo(-9,20.6);c.lineTo(-4.6,20.6);c.lineTo(-3,24);c.lineTo(-.7,24.8);c.lineTo(-.7,28.6);c.closePath();c.fill();
  c.beginPath();c.arc(-9.8,28.8,1.9,0,Math.PI*2);c.arc(-3.6,28.8,1.9,0,Math.PI*2);c.fill();c.restore();
 }
 c.fillStyle=RED;c.beginPath();for(let k=0;k<14;k++){const a=k*Math.PI/7-Math.PI/2,r=k%2?2.7:5.6;c.lineTo(21.5+r*Math.cos(a),15.6+r*Math.sin(a));}c.closePath();c.fill();
}
/** @param {CanvasRenderingContext2D} c */
function fog(c){
 c.fillStyle='#6b7a82';c.beginPath();c.arc(17.6,19.3,3.9,0,Math.PI*2);c.arc(22.4,16.6,5,0,Math.PI*2);c.arc(26.6,19.6,3.6,0,Math.PI*2);c.rect(17.6,18.6,9,4.6);c.fill();
 c.strokeStyle='#6b7a82';c.lineWidth=2.2;c.lineCap='round';
 for(const [y,from,to] of [[26.4,13,30],[30.4,16.5,26.5]]){c.beginPath();c.moveTo(from,y);c.lineTo(to,y);c.stroke();}
}
/** A lump on the road. What it is, Waze does not say. @param {CanvasRenderingContext2D} c */
function object(c){
 c.fillStyle='#8a5a2b';c.beginPath();c.moveTo(12.6,27.4);c.lineTo(14.6,20.6);c.lineTo(19.4,15.6);c.lineTo(25,17);c.lineTo(29.4,22);c.lineTo(30.6,27.4);c.closePath();c.fill();
 c.strokeStyle='#fff';c.lineWidth=1.3;c.beginPath();c.moveTo(19.4,15.6);c.lineTo(20.6,21.4);c.lineTo(17.4,27.4);c.moveTo(20.6,21.4);c.lineTo(29.4,22);c.stroke();
 c.fillStyle=INK;c.fillRect(11,27.8,21,2.6);
}
const DRAW={Flooding:flooding,'Road closed':closed,'Ice, snow or hail':snow,'Signal out':signal,Crashes:crashes,Fog:fog,'Object on road':object};
/** The road from above, one lane barred and the other open. @param {CanvasRenderingContext2D} c */
function partial(c){
 c.fillStyle=INK;c.fillRect(11,9,22,26);
 c.fillStyle=RED;c.fillRect(12.6,19.2,8,5.6);
 c.strokeStyle='#fff';c.lineWidth=1.5;c.setLineDash([3.6,2.6]);c.beginPath();c.moveTo(22,9.5);c.lineTo(22,35);c.stroke();c.setLineDash([]);
 c.lineWidth=2.4;c.lineCap='round';c.beginPath();c.moveTo(27.6,31);c.lineTo(27.6,14);c.moveTo(24.6,17.4);c.lineTo(27.6,14);c.lineTo(30.6,17.4);c.stroke();
}
/** A tire with chains across the tread. @param {CanvasRenderingContext2D} c */
function chains(c){
 c.strokeStyle=INK;c.lineWidth=6.6;c.beginPath();c.arc(22,22,9.6,0,Math.PI*2);c.stroke();
 c.fillStyle=INK;c.beginPath();c.arc(22,22,2.4,0,Math.PI*2);c.fill();
 c.lineCap='round';
 for(const [color,width] of [['#fff',3.8],[WATER,2.2]]){
  c.strokeStyle=color;c.lineWidth=width;
  for(let k=0;k<8;k++){const a=k*Math.PI/4+Math.PI/8;c.beginPath();c.moveTo(22+6.6*Math.cos(a),22+6.6*Math.sin(a));c.lineTo(22+13.2*Math.cos(a),22+13.2*Math.sin(a));c.stroke();}
 }
}
const OFFICIAL={closed:c=>{c.translate(.5,-.5);closed(c);},partial,chains};
export const STATE_PICTURES=Object.keys(OFFICIAL);
/** Caltrans' own records: a square road sign with an unbroken edge and no "?". @param {string} picture one of STATE_PICTURES @returns {HTMLCanvasElement} */
export function stateIcon(picture,scale=2){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE*scale;
 const c=canvas.getContext('2d');c.scale(scale,scale);c.lineJoin='round';
 for(const [inset,radius,color] of [[3,7,INK],[4.5,5.8,'#f2ac6e'],[7,3.8,'#fff']]){c.fillStyle=color;c.beginPath();c.roundRect(inset,inset,SIZE-2*inset,SIZE-2*inset,radius);c.fill();}
 OFFICIAL[picture](c);
 return canvas;
}
/** Every kind with a picture: the same list as KINDS in unheard-model.js (tests/unheard-reports.test.mjs). */
export const REPORT_KINDS=Object.keys(DRAW);
/** @param {string} kind one of REPORT_KINDS @param {number} [scale] pixels for each of the 44 units @returns {HTMLCanvasElement} */
export function reportIcon(kind,scale=2){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE*scale;
 const c=canvas.getContext('2d');c.scale(scale,scale);c.lineJoin='round';
 const diamond=r=>{c.beginPath();c.moveTo(21.5,22.5-r);c.lineTo(21.5+r,22.5);c.lineTo(21.5,22.5+r);c.lineTo(21.5-r,22.5);c.closePath();};
 diamond(20);c.fillStyle=INK;c.fill();
 diamond(18.4);c.strokeStyle=REPORT_COLOR;c.lineWidth=2.4;c.setLineDash([4.6,2.9]);c.stroke();c.setLineDash([]);
 diamond(16);c.fillStyle='#fff';c.fill();
 (DRAW[kind]??flooding)(c);
 c.beginPath();c.arc(34.5,9.5,8,0,Math.PI*2);c.fillStyle=REPORT_COLOR;c.fill();c.lineWidth=1.8;c.strokeStyle=INK;c.stroke();
 c.fillStyle=INK;c.font='800 13px Inter, system-ui, sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText('?',34.5,10.2);
 return canvas;
}
