/** Weather pictures for paper and email: a county map with rain or radar, bars for each period, and a creek level. White background, dark
 *  words, no map on screen needed. Each panel draws at the top left of the canvas it is given, `width` by `height` units, and returns one
 *  line that says the same in words, including when its data is missing. Scale and move the context first for print. docs/agency-reports.md */
import {loadMosaicCatalog,loadMosaicImage} from './regional-radar-data.js';
import {loadWatershedRain,mercator} from './watch-watershed-data.js';
import {blockValue,json,readGrid,weekBlocks} from './week-ahead.js';

const HOUR=3600000,BLOCK=6*HOUR,ZONE='America/Los_Angeles',FACE='system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const INK='#1b2b33',MUTED='#55656d',LINE='#b9c4c9',PAPER='#ffffff',LAND='#f3f5f4',WATER='#5b9bd0',HOT='#c2410c',BLUE='#1d6fb8';
/** West, south, east, north: all of Fresno County, with room to see what is about to reach it. */
export const REPORT_BOUNDS=Object.freeze([-121.5,35.7,-117.9,37.8]);
/** Three-day totals, light to dark for a white page. The app's own classes stop at 2 inches, which a big storm passes everywhere. */
const PRINT_RAIN=[[.1,'#e3f0f9'],[.5,'#bfdcf0'],[1,'#8fc1e3'],[2,'#5a9fd0'],[3,'#3079b5'],[4,'#1a5591'],[6,'#4a2c85'],[8,'#2c1454']].map(([value,color])=>({value,color}));
const PLACES=[['Fresno',-119.7871,36.7378],['Coalinga',-120.3602,36.1397],['Mendota',-120.3816,36.7536],['Reedley',-119.4504,36.5963],['Huron',-120.1029,36.2027],['Shaver Lake',-119.318,37.105],['Firebaugh',-120.456,36.8588]];
const day=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'short'}),dayKey=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE});
const hourText=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'numeric',minute:'2-digit'}),clock=t=>hourText.format(t).replace(':00','');
/** Always with its day: a picture may be opened tomorrow. */
const when=t=>`${day.format(t)} ${clock(t)}`;
const hourOf=t=>Number(new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'numeric',hourCycle:'h23'}).format(t));
const known=Number.isFinite,font=(ctx,size,weight=400)=>{ctx.font=`${weight} ${size}px ${FACE}`;};
/** Whole pixels of one image, as a canvas ready to draw. */
async function decode(blob,change){
 const image=await createImageBitmap(blob),canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);image.close?.();
 if(change){const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);change(pixels.data);ctx.putImageData(pixels,0,0);}
 return canvas;
}
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
/** Repaint the publisher's rain map in the print classes, from its own legend. It outlines each class in blended colours that match
 *  none of them: those pixels take the class beside them. @param {{value:number,color:string}[]} legend */
export function printRain(data,legend){
 const from=legend.map(l=>({c:l.color.match(/\d+/g).map(Number),k:PRINT_RAIN.findLastIndex(b=>l.value>=b.value)})),memo=new Map();
 let beside=-1;
 for(let i=0;i<data.length;i+=4){
  if(!data[i+3]){beside=-1;continue;}
  const key=data[i]<<16|data[i+1]<<8|data[i+2];
  if(!memo.has(key)){let k=null,near=24**2;for(const f of from){const d=f.c.reduce((s,v,j)=>s+(v-data[i+j])**2,0);if(d<near){near=d;k=f.k;}}memo.set(key,k);}
  const k=memo.get(key)??beside;beside=k;
  if(k<0){data[i+3]=0;continue;}
  [data[i],data[i+1],data[i+2]]=rgb(PRINT_RAIN[k].color);data[i+3]=255;
 }
}
const LAYER_AGE=5*60000,pause=(ms,signal)=>new Promise((done,fail)=>{const t=setTimeout(done,ms);signal.addEventListener('abort',()=>{clearTimeout(t);fail(signal.reason);},{once:true});});
/** @type {Map<string,{at:number,value:any}>} */
const held=new Map();
/** A layer read in the last few minutes is used again. The services drop requests now and then in a storm, or leave one hanging, so each try
 *  has its own limit and a failure gets two more. */
async function layer(kind,signal,load){
 const last=held.get(kind);if(last&&Date.now()-last.at<LAYER_AGE)return last.value;
 for(const wait of [1500,4000,null])try{const value=await load(AbortSignal.any([signal,AbortSignal.timeout(15000)]));held.set(kind,{at:Date.now(),value});return value;}
 catch(error){if(signal.aborted||wait===null)throw error;await pause(wait,signal);}
}
/** Rain and radar for the whole county, loaded once for any number of pictures. A layer that failed is null, and its map says so.
 * @param {AbortSignal} signal */
export async function loadReportWeather(signal){
 const [rain,radar]=await Promise.allSettled([layer('rain',signal,async signal=>{
  const r=await loadWatershedRain(REPORT_BOUNDS,{signal});
  return {kind:'rain',image:r.blob?await decode(r.blob,data=>printRain(data,r.legend)):null,coordinates:r.coordinates,start:r.cycle.start,end:r.cycle.end,
   legend:PRINT_RAIN.map((b,i)=>({label:b.value+(i===PRINT_RAIN.length-1?'+':''),color:b.color}))};
 }),layer('radar',signal,async signal=>{
  const {frames,legend}=await loadMosaicCatalog(signal),frame=frames.at(-1),r=await loadMosaicImage(frame,signal,{bounds:[...REPORT_BOUNDS]});
  return {kind:'radar',image:await decode(r.blob),coordinates:r.coordinates,time:frame.time,legend:legend.map(b=>({label:b.value,color:b.color}))};
 })]);
 return {rain:rain.status==='fulfilled'?rain.value:null,radar:radar.status==='fulfilled'?radar.value:null};
}
/** NWS rain for one spot, in the same six-hour blocks as the 7-day table. A block with no number stays null.
 * @param {[number,number]} at @param {AbortSignal} signal */
export async function loadSpotRain(at,signal,now=Date.now()){
 const point=await json(`https://api.weather.gov/points/${at[1].toFixed(4)},${at[0].toFixed(4)}`,signal),url=point?.properties?.forecastGridData;
 if(!/^https:\/\/api\.weather\.gov\/gridpoints\//.test(url))throw Error('Forecast grid unavailable');
 const grid=readGrid({name:'',at},await json(url,signal),now);
 return {issued:grid.issued,blocks:weekBlocks(now).slice(0,12).map(start=>{const mm=blockValue(grid.rows.rain,start,'sum',now);return {start,end:start+BLOCK,value:mm===null?null:mm/25.4};})};
}

function start(ctx,width,height,title,note,size){
 ctx.save();ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();ctx.fillStyle=PAPER;ctx.fillRect(0,0,width,height);
 ctx.textBaseline='alphabetic';ctx.textAlign='left';ctx.fillStyle=INK;font(ctx,size*1.1,700);ctx.fillText(title,0,size*1.1,width);
 if(note){ctx.fillStyle=MUTED;font(ctx,size*.92);ctx.fillText(note,0,size*2.35,width);}
 return size*(note?2.9:1.7);
}
/** The panel's title over plain words, for data that did not arrive. */
function missing(ctx,width,height,title,words,size){
 const top=start(ctx,width,height,title,'',size);
 ctx.fillStyle=LAND;ctx.fillRect(0,top,width,height-top);ctx.fillStyle=MUTED;ctx.textAlign='center';font(ctx,size);ctx.fillText(words,width/2,(top+height)/2,width-8);ctx.restore();
 return `${title}: ${words}`;
}
const rings=g=>g?.type==='Polygon'?g.coordinates:g?.type==='MultiPolygon'?g.coordinates.flat():g?.type==='LineString'?[g.coordinates]:g?.type==='MultiLineString'?g.coordinates:[];
/** A county map with one weather layer under it. `layer` comes from loadReportWeather(); null draws the reason instead of an empty map.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width:number,height:number,kind:'rain'|'radar',layer:any,county:any,rivers?:any,outline?:any,point?:[number,number]|null,name?:string,size?:number,
 *  bounds?:readonly number[],second?:{name:string,at:[number,number]}|null}} input `bounds` zooms in; `second` is another place to name. */
export function drawWeatherMap(ctx,{width,height,kind,layer,county,rivers=null,outline=null,point=null,name='',size=13,bounds=REPORT_BOUNDS,second=null}){
 const title=kind==='rain'?'Rain forecast':'Radar';
 if(!layer)return missing(ctx,width,height,title,`${title} could not be loaded.`,size);
 const period=kind==='rain'?`Total inches, ${when(layer.start)} to ${when(layer.end)}`:when(layer.time);
 const top=start(ctx,width,height,title,period,size),key=size*1.9,h=height-top-key;
 const [w,s,e,n]=bounds,[x0,y0]=mercator(w,s),[x1,y1]=mercator(e,n),scale=Math[bounds===REPORT_BOUNDS?'max':'min'](width/(x1-x0),h/(y1-y0));
 const at=([lon,lat])=>{const [x,y]=mercator(lon,lat);return [width/2+(x-(x0+x1)/2)*scale,top+h/2-(y-(y0+y1)/2)*scale];};
 const path=g=>{ctx.beginPath();for(const ring of rings(g))ring.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](...at(p)));};
 ctx.save();ctx.beginPath();ctx.rect(0,top,width,h);ctx.clip();ctx.fillStyle=LAND;ctx.fillRect(0,top,width,h);
 if(layer.image){const [a,,b]=layer.coordinates,[ax,ay]=at(a),[bx,by]=at(b);ctx.imageSmoothingEnabled=kind==='rain';ctx.drawImage(layer.image,ax,ay,bx-ax,by-ay);}
 ctx.lineJoin='round';
 if(rivers)for(const f of rivers.features){path(f.geometry);ctx.strokeStyle=WATER;ctx.lineWidth=size*.09;ctx.stroke();}
 path(county);ctx.strokeStyle='rgba(255,255,255,.75)';ctx.lineWidth=size*.32;ctx.stroke();ctx.strokeStyle='#26353c';ctx.lineWidth=size*.13;ctx.stroke();
 if(outline){path(outline);ctx.strokeStyle=PAPER;ctx.lineWidth=size*.42;ctx.stroke();ctx.strokeStyle=HOT;ctx.lineWidth=size*.2;ctx.stroke();}
 const taken=[],label=(text,[x,y],weight,color)=>{
  font(ctx,size*.88,weight);const wide=ctx.measureText(text).width,left=x+wide+size>width?x-wide-size*.5:x+size*.5,box=[Math.min(left,x-size*.3)-2,y-size*.7,left+wide+2,y+size*.5];
  if(taken.some(t=>box[0]<t[2]&&box[2]>t[0]&&box[1]<t[3]&&box[3]>t[1]))return false;
  taken.push(box);ctx.textAlign='left';ctx.strokeStyle=PAPER;ctx.lineWidth=size*.28;ctx.strokeText(text,left,y+size*.32);ctx.fillStyle=color;ctx.fillText(text,left,y+size*.32);return true;
 };
 const dot=([x,y],r,color)=>{ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle=PAPER;ctx.lineWidth=size*.1;ctx.stroke();};
 const dots=[];
 if(point){const p=at(point);dot(p,size*.36,HOT);if(name)label(name,p,700,HOT);}
 if(second){const p=at(second.at);dot(p,size*.36,INK);label(second.name,p,700,INK);}
 for(const [text,...place] of PLACES){if(text===name||text===second?.name)continue;const p=at(/** @type {[number,number]} */(place));if(label(text,p,500,INK))dots.push(p);}
 for(const p of dots)dot(p,size*.18,INK);
 ctx.restore();ctx.strokeStyle=LINE;ctx.lineWidth=1;ctx.strokeRect(.5,top+.5,width-1,h-1);
 const unit=kind==='rain'?'in':'dBZ';font(ctx,size*.8);const room=ctx.measureText(unit).width+6,step=(width-room)/layer.legend.length;
 layer.legend.forEach((b,i)=>{ctx.fillStyle=b.color;ctx.fillRect(i*step,height-key+size*.35,step-1,size*.5);ctx.fillStyle=MUTED;ctx.textAlign='center';ctx.fillText(b.label,(i+.5)*step,height-size*.15,step);});
 ctx.textAlign='right';ctx.fillText(unit,width,height-size*.15);ctx.restore();
 return `${title} map of Fresno County. ${period}.${kind==='rain'&&!layer.image?' No rain in this forecast.':''}`;
}
/** Bars for back-to-back periods. A period with no number says so and is never drawn as zero.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width:number,height:number,title:string,note?:string,blocks:{start:number,end:number,value:number|null}[]|null,format:(v:number)=>string,color?:string,least?:number,size?:number}} input
 *  `least` is the value a full-height bar stands for at the smallest, so a trace never looks like a storm. */
export function drawBars(ctx,{width,height,title,note='',blocks,format,color=BLUE,least=0,size=13}){
 if(!blocks?.some(b=>known(b.value)))return missing(ctx,width,height,title,'This forecast could not be loaded.',size);
 const top=start(ctx,width,height,title,note,size)+size*1.1,foot=size*2.5,base=height-foot,most=Math.max(least,...blocks.map(b=>b.value??0)),wide=width/blocks.length;
 let last='',labelEnd=-1;
 blocks.forEach((b,i)=>{
  const x=i*wide,key=dayKey.format(b.start),gone=!known(b.value),h=gone||!most?0:b.value/most*(base-top);
  if(key!==last){if(i){ctx.strokeStyle=LINE;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,top-size);ctx.lineTo(x,height);ctx.stroke();}
   last=key;const end=blocks.findIndex((c,j)=>j>i&&dayKey.format(c.start)!==key),span=((end<0?blocks.length:end)-i)*wide;
   ctx.fillStyle=INK;ctx.textAlign='left';font(ctx,size*.9,600);const text=day.format(b.start);if(ctx.measureText(text).width<=span)ctx.fillText(text,x+3,height-size*.2);}
  ctx.fillStyle=color;if(h)ctx.fillRect(x+wide*.12,base-h,wide*.76,h);
  ctx.textAlign='center';font(ctx,size*.82,600);ctx.fillStyle=gone?MUTED:INK;const value=gone?'?':format(b.value);
  if(value&&ctx.measureText(value).width<=wide*1.15)ctx.fillText(value,x+wide/2,base-h-size*.3);
  font(ctx,size*.74);const hour=clock(b.start).replace(/\s/,'').toLowerCase().replace('m',''),center=x+wide/2,half=ctx.measureText(hour).width/2;
  if(center-half>labelEnd+3&&(b.end-b.start>=3*HOUR||hourOf(b.start)%3===0)){ctx.fillStyle=MUTED;ctx.fillText(hour,center,base+size*.95);labelEnd=center+half;}
 });
 ctx.strokeStyle=INK;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,base+.5);ctx.lineTo(width,base+.5);ctx.stroke();ctx.restore();
 const top1=blocks.filter(b=>known(b.value)).reduce((a,b)=>b.value>a.value?b:a),holes=blocks.filter(b=>!known(b.value)).length;
 return `${title}. ${top1.value?`Most: ${format(top1.value)}, ${when(top1.start)} to ${when(top1.end)}.`:'None in this forecast.'}${holes?` ${holes} of ${blocks.length} periods have no number.`:''}`;
}
/** A creek or river: readings, forecast and the published stage it is watched against.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width:number,height:number,title:string,observed:{time:number,value:number}[],forecast:{time:number,value:number}[],stage:{label:string,value:number}|null,units:string,size?:number}} input */
export function drawLevel(ctx,{width,height,title,observed,forecast,stage,units,size=13},now=Date.now()){
 const clean=list=>list.filter(p=>known(p.time)&&known(p.value)),seen=clean(observed).filter(p=>p.time<=now&&p.time>=now-24*HOUR),ahead=clean(forecast).filter(p=>p.time>=now-HOUR&&p.time<=now+5*24*HOUR);
 if(!seen.length&&!ahead.length)return missing(ctx,width,height,title,'No current readings or forecast.',size);
 const top=start(ctx,width,height,title,`Solid: readings. Dashed: NWS forecast.${ahead.length?'':' No forecast now.'}`,size)+size*.6,left=size*2.6,base=height-size*1.6;
 const all=[...seen,...ahead],from=Math.min(now,all[0].time),to=Math.max(now+6*HOUR,...all.map(p=>p.time)),values=[...all.map(p=>p.value),...(stage?[stage.value]:[])];
 const low=Math.min(...values),high=Math.max(...values),pad=Math.max((high-low)*.12,.1),x=t=>left+(t-from)/(to-from)*(width-left-2),y=v=>base-(v-low+pad)/(high-low+2*pad)*(base-top);
 const line=(a,b,c,d,color,dash=[],w=1)=>{ctx.strokeStyle=color;ctx.lineWidth=w;ctx.setLineDash(dash);ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.stroke();ctx.setLineDash([]);};
 // Round steps, so a printed level sits exactly on its line.
 const step=[.1,.2,.5,1,2,5,10,20,50,100,200,500,1000,2000,5000,10000,20000].find(s=>(high-low+2*pad)/s<=5)??50000;ctx.fillStyle=MUTED;ctx.textAlign='right';font(ctx,size*.82);
 for(let k=Math.ceil((low-pad)/step);k*step<=high+pad;k++){const v=k*step;line(left,y(v),width,y(v),'#e3e8ea');ctx.fillText(step<1?v.toFixed(1):v.toLocaleString('en-US'),left-4,y(v)+size*.28);}
 ctx.textAlign='left';ctx.fillText(units,0,top-size*.1);
 // Midnights, found an hour at a time so a clock change cannot shift them.
 let last=dayKey.format(from);
 for(let t=Math.ceil(from/HOUR)*HOUR;t<to;t+=HOUR){const key=dayKey.format(t);if(key===last)continue;last=key;line(x(t),top,x(t),base,LINE);font(ctx,size*.88,600);const text=day.format(t);ctx.fillStyle=INK;if(x(t)+3+ctx.measureText(text).width<width)ctx.fillText(text,x(t)+3,height-size*.3);}
 if(stage){line(left,y(stage.value),width,y(stage.value),HOT,[],1.6);ctx.fillStyle=HOT;font(ctx,size*.88,700);ctx.textAlign='left';ctx.fillText(`${stage.label}, ${stage.value.toFixed(1)} ${units}`,left+4,y(stage.value)-size*.35);}
 line(x(now),top,x(now),base,MUTED,[2,3]);
 const draw=(points,dash,gap)=>{ctx.strokeStyle=BLUE;ctx.lineWidth=size*.19;ctx.setLineDash(dash);ctx.beginPath();points.forEach((p,i)=>ctx[i&&p.time-points[i-1].time<=gap*HOUR?'lineTo':'moveTo'](x(p.time),y(p.value)));ctx.stroke();ctx.setLineDash([]);};
 draw(seen,[],3);draw(ahead,[size*.45,size*.3],7);
 const peak=ahead.length?ahead.reduce((a,b)=>b.value>a.value?b:a):null;
 if(peak){const px=x(peak.time),text=`${peak.value.toFixed(1)} ${units}, ${when(peak.time)}`;ctx.beginPath();ctx.arc(px,y(peak.value),size*.28,0,7);ctx.fillStyle=BLUE;ctx.fill();
  font(ctx,size*.92,700);const w=ctx.measureText(text).width;ctx.textAlign='left';const tx=Math.min(Math.max(left,px+size*.6),width-w-2);ctx.strokeStyle=PAPER;ctx.lineWidth=4;ctx.strokeText(text,tx,y(peak.value)-size*.35);ctx.fillText(text,tx,y(peak.value)-size*.35);}
 ctx.restore();
 return `${title}.${seen.length?` Now ${seen.at(-1).value.toFixed(1)} ${units}.`:''}${peak?` Forecast high ${peak.value.toFixed(1)} ${units}, ${when(peak.time)}.`:''}${stage?` ${stage.label} ${stage.value.toFixed(1)} ${units}.`:''}`;
}

/** The readings behind an area's gauge, in the units its card shows. Null for an area that is not a gauge. */
export function levelSeries(gauge,display){
 if(!gauge||!display)return null;
 const read=(series,on=true)=>{const key=series?.units===display.units?'value':series?.secondaryUnits===display.units?'secondary':null;return on&&key?series.points.map(p=>({time:p.time,value:p[key]})):[];};
 const stage=display.thresholds?.find(t=>known(t.value));
 // Peak flow, when the forecast gives it beside the level.
 const flows=display.forecast&&display.units==='ft'&&gauge.forecast?.secondaryUnits==='kcfs'?gauge.forecast.points.map(p=>p.secondary).filter(v=>known(v)&&v>0):[];
 return {units:display.units,flow:flows.length?Math.max(...flows)*1000:null,observed:read(gauge.observed,!!display.current),forecast:read(gauge.forecast,!!display.forecast),
  stage:stage?{label:{action:'Action stage',minor:'Minor flood stage',moderate:'Moderate flood stage',major:'Major flood stage'}[stage.level]??'Published stage',value:stage.value}:null};
}
const W=800,GAP=24,SIZE=15;
/** Bounds that hold every point given with room around them, never closer than about 40 miles across. */
export function closeUp(points){
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),mid=[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2];
 const x=Math.max(.36,(Math.max(...xs)-Math.min(...xs))*.62),y=Math.max(.27,(Math.max(...ys)-Math.min(...ys))*.62);
 return [mid[0]-x,mid[1]-y,mid[0]+x,mid[1]+y];
}
function wrap(ctx,text,width){
 const lines=[];let line='';
 for(const word of text.split(/\s+/)){const next=line?line+' '+word:word;if(line&&ctx.measureText(next).width>width){lines.push(line);line=word;}else line=next;}
 return line?[...lines,line]:lines;
}
/** The whole picture for one agency: what the EOC needs from it, then what we are seeing at the place it looks after.
 * @param {{area:any,to:{name:string,short:string},asks:string[],by?:string,spot?:{name:string,at:[number,number]}|null,weather:{rain:any,radar:any},rain:any,county:any,rivers:any,outline:any,
 *  level:any,levelTitle?:string,hours?:{start:number,end:number,value:number}[]|null}} input
 * @returns {{canvas:HTMLCanvasElement,words:string}} */
export function agencyPicture({area,to,asks,by='',spot=null,weather,rain,county,rivers,outline,level,levelTitle=area.name,hours=null},now=Date.now()){
 const canvas=document.createElement('canvas'),ctx=/** @type {CanvasRenderingContext2D} */(canvas.getContext('2d')),inner=W-2*GAP,needs=asks.map(a=>a.trim()).filter(Boolean);
 font(ctx,17);const asked=needs.map(n=>wrap(ctx,n,inner-66)),box=asked.length?50+asked.reduce((h,l)=>h+l.length*23+6,0)+8:0;
 const middle=level||hours,mapH=330,rowH=215,head=62,H=GAP+head+(box?box+GAP:0)+34+mapH+GAP+(middle?rowH+GAP:0)+rowH+GAP+44;
 canvas.width=W*2;canvas.height=H*2;ctx.scale(2,2);ctx.fillStyle=PAPER;ctx.fillRect(0,0,W,H);
 const stamp=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(now),words=[];
 ctx.fillStyle=INK;font(ctx,26,700);ctx.fillText(`${area.name}: for ${to.short}`,GAP,GAP+24,inner);ctx.fillStyle=MUTED;font(ctx,SIZE);ctx.fillText(`Fresno County EOC. As of ${stamp} Pacific`,GAP,GAP+47,inner);
 let y=GAP+head;
 if(box){
  ctx.fillStyle='#fff4ec';ctx.fillRect(GAP,y,inner,box);ctx.fillStyle=HOT;ctx.fillRect(GAP,y,6,box);
  font(ctx,20,700);ctx.fillText(`What we need from you${by.trim()?`, ${by.trim()}`:''}`,GAP+22,y+32,inner-34);let line=y+62;
  asked.forEach((lines,i)=>{ctx.fillStyle=HOT;font(ctx,17,700);ctx.fillText(`${i+1}.`,GAP+22,line);ctx.fillStyle=INK;font(ctx,17);for(const l of lines){ctx.fillText(l,GAP+48,line);line+=23;}line+=6;});
  words.push(`What we need from ${to.short}: ${needs.join(' ')}`);y+=box+GAP;
 }
 ctx.fillStyle=INK;font(ctx,20,700);ctx.fillText('What we are seeing',GAP,y+16);y+=34;
 const put=(x,top,draw)=>{ctx.save();ctx.translate(x,top);words.push(draw());ctx.restore();},half=(inner-GAP)/2,near=[area.point,...(spot?[spot.at]:[]),...rings(outline).flat()];
 const map={width:half,height:mapH,county,rivers,outline,point:area.point,name:area.name,second:spot,size:SIZE};
 put(GAP,y,()=>drawWeatherMap(ctx,{...map,kind:'rain',layer:weather.rain,bounds:closeUp(near)}));put(GAP+half+GAP,y,()=>drawWeatherMap(ctx,{...map,second:null,kind:'radar',layer:weather.radar}));y+=mapH+GAP;
 if(middle){put(GAP,y,()=>level?drawLevel(ctx,{width:inner,height:rowH,title:`${levelTitle} level`,...level,size:SIZE},now)
  :drawBars(ctx,{width:inner,height:rowH,title:'Drainages forecast to reach the USGS mudslide limit, each hour',note:'Our own check of NOAA forecast rain. Not an official forecast or a warning.',blocks:hours,format:v=>v?String(v):'',color:HOT,size:SIZE}));y+=rowH+GAP;}
 put(GAP,y,()=>drawBars(ctx,{width:inner,height:rowH,title:`Rain at ${spot?.name??area.name}, every six hours`,note:'NWS forecast, inches of water. Snow counts as the water in it.',blocks:rain?.blocks??null,format:inchText,least:.5,size:SIZE}));y+=rowH+GAP;
 ctx.fillStyle=MUTED;font(ctx,12.5);ctx.fillText(`Sources: National Weather Service radar and rain forecast${level?', and its river forecast':hours?', NOAA HRRR forecast rain and USGS limits':''}. Orange: the area to watch.`,GAP,y,inner);
 ctx.fillText('Forecasts change, so check the link in the email before acting.',GAP,y+18,inner);
 return {canvas,words:words.join(' ')};
}
/** Hundredths under a tenth, so light rain is not shown as none. */
export const inchText=v=>v===0?'0':v<.01?'<0.01':v<.095?v.toFixed(2):v.toFixed(1);
/** How many drainages reach their limit in each forecast hour from now. @param {any} forecast burn-scars-latest.json @param {string} id */
export function scarHours(forecast,id,now=Date.now()){
 const rain=forecast?.scars?.find(s=>s.id===id);
 if(!rain||rain.over?.length!==forecast.hourEnds?.length)return null;
 const hours=forecast.hourEnds.map((end,i)=>({start:Date.parse(end)-HOUR,end:Date.parse(end),value:rain.over[i]})).filter(h=>h.end>now);
 return hours.length?hours:null;
}
