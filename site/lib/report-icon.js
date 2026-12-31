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
/** @param {string} kind "Flooding" or "Road closed" @param {number} [scale] pixels for each of the 44 units @returns {HTMLCanvasElement} */
export function reportIcon(kind,scale=2){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE*scale;
 const c=canvas.getContext('2d');c.scale(scale,scale);c.lineJoin='round';
 const diamond=r=>{c.beginPath();c.moveTo(21.5,22.5-r);c.lineTo(21.5+r,22.5);c.lineTo(21.5,22.5+r);c.lineTo(21.5-r,22.5);c.closePath();};
 diamond(20);c.fillStyle=INK;c.fill();
 diamond(18.4);c.strokeStyle=REPORT_COLOR;c.lineWidth=2.4;c.setLineDash([4.6,2.9]);c.stroke();c.setLineDash([]);
 diamond(16);c.fillStyle='#fff';c.fill();
 (kind==='Road closed'?closed:flooding)(c);
 c.beginPath();c.arc(34.5,9.5,8,0,Math.PI*2);c.fillStyle=REPORT_COLOR;c.fill();c.lineWidth=1.8;c.strokeStyle=INK;c.stroke();
 c.fillStyle=INK;c.font='800 13px Inter, system-ui, sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText('?',34.5,10.2);
 return canvas;
}
