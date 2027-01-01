const DAY=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'short'});
const CLOCK=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'});
const HOUR=3600000,REDRAW=5*60000;
/** Where a time falls on a slider whose steps are `times`, from 0 to 1. Steps can be uneven, so each gap is measured on its own. */
export function place(times,time){
 const last=times.length-1;
 if(last<1||time<=times[0])return 0;
 if(time>=times[last])return 1;
 const i=times.findIndex(t=>t>time)-1;
 return (i+(time-times[i])/(times[i+1]-times[i]))/last;
}
const clock=(time,now)=>(DAY.format(time)===DAY.format(now)?'':DAY.format(time)+' ')+CLOCK.format(time).replace(':00','');
/** Names under a slider: each day where it starts, or clock times when the slider covers less than two days. Names that would touch Now
 *  or each other are left out.
 * @returns {{at:number,name:string}[]} */
export function marks(times,now){
 const last=times.length-1;if(last<1)return [];
 const found=[];
 for(let t=Math.floor(times[0]/HOUR)*HOUR+HOUR,day=DAY.format(times[0]);t<times[last];t+=HOUR){const next=DAY.format(t);if(next!==day){found.push({at:place(times,t),name:next});day=next;}}
 if(found.length<2){found.length=0;for(const i of new Set([0,Math.round(last/2),last]))found.push({at:i/last,name:clock(times[i],Date.now())});}
 const taken=now===null?[]:[now],gap=found[0]&&/\d/.test(found[0].name)?.25:.12;
 return found.filter(m=>{if(taken.some(at=>Math.abs(at-m.at)<gap))return false;taken.push(m.at);return true;});
}
/** The track a phone shows behind a time slider: what is past, a line at now, and the days. Drawn on phones only (command/src/style.css);
 *  the slider itself speaks the time, so this is hidden from screen readers. */
export function createTimelineRuler(){
 const element=document.createElement('div');element.className='timeline-ruler';element.setAttribute('aria-hidden','true');
 let times=[],drawn=0;
 const mark=(tag,name,at,text='')=>{const n=document.createElement(tag);n.className=name;n.style.left=`${(at*100).toFixed(1)}%`;n.textContent=text;if(at<.06)n.dataset.edge='start';else if(at>.94)n.dataset.edge='end';return n;};
 function draw(){
  drawn=Date.now();
  if(times.length<2){element.replaceChildren();return;}
  const now=place(times,drawn),past=document.createElement('i');
  past.className='ruler-past';past.style.width=`${(now*100).toFixed(1)}%`;
  element.replaceChildren(past,mark('i','ruler-line',now),mark('b','ruler-name',now,'Now'),...marks(times,now).map(m=>mark('span','ruler-name',m.at,m.name)));
 }
 return {element,
  /** The times the slider steps through, in order. */
  set(next){if(next.length===times.length&&next.every((t,i)=>t===times[i])){if(Date.now()-drawn>REDRAW)draw();return;}times=[...next];draw();}};
}
