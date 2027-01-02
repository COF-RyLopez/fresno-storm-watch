import {validateReplay,grids,rainAt,countyRain,stateAt,readingAt,findings,moments,baseMap,ms,when,day,clock,cfs,span} from './replay-model.js';

const $=id=>document.getElementById(id),HOUR=3600000;
const node=(tag,text,className)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(className)e.className=className;return e;};
const RAMPS={hour:[[.01,'#274b66'],[.1,'#2f78a8'],[.25,'#45b3c9'],[.5,'#a6d96a'],[.75,'#f2c94c'],[1,'#e5664d']],day:[[.1,'#274b66'],[.5,'#2f78a8'],[1,'#45b3c9'],[2,'#a6d96a'],[4,'#f2c94c'],[6,'#e5664d']]};
RAMPS.forecast=RAMPS.day;
const TOWNS=[['Fresno',-119.787,36.738],['Coalinga',-120.36,36.14],['Mendota',-120.381,36.754],['Huron',-120.103,36.203],['Reedley',-119.45,36.596],['Shaver Lake',-119.32,37.105],['Pine Flat Lake',-119.25,36.87],['Mill Creek',-119.338,36.755]];

/** Most servers hand over the .gz file as it is; some unpack it first. */
async function bytes(url){
  const r=await fetch(url);if(!r.ok)throw Error(`${r.status} ${url}`);
  const raw=new Uint8Array(await r.arrayBuffer());
  if(raw[0]!==0x1f||raw[1]!==0x8b)return raw;
  return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const json=async url=>{const r=await fetch(url);if(!r.ok)throw Error(`${r.status} ${url}`);return r.json();};
// The storm's own files come with the staff site. Everything else here is the public site, passed through.
import {project} from '/lib/public-map.js';

async function start(){
  const [replay,sheet,rainBytes,runBytes,ml]=await Promise.all([json('/staff/replay.json'),json('/data/print-map.json'),bytes('/staff/replay-rain.bin'),bytes('/staff/replay-forecast.bin'),import('/vendor/maplibre-6.15.0/maplibre-gl.mjs')]);
  const d=validateReplay(replay),rain=grids(rainBytes,d,'rain'),forecast=grids(runBytes,d,'forecast'),begin=ms(d.start),found=findings(d),stops=moments(d);
  const mill=d.rivers.find(r=>r.id==='MLPC1'),pineFlat=d.rivers.find(r=>r.id==='PNF-IN');
  const view={hour:0,layer:'day',hindsight:false,playing:null},now=()=>begin+view.hour*HOUR;
  const hourly=d.rain.hours.map((h,i)=>({known:ms(h.known),end:ms(h.end),mean:countyRain(d,rain(i)).mean})),most=Math.max(...hourly.map(h=>h.mean));

  // Map: every line is a file on this site, so the replay needs no outside map service.
  const base=baseMap(sheet,project),empty={type:'FeatureCollection',features:[]},g=d.grid;
  const west=g.west-g.step/2,north=g.north+g.step/2,east=west+g.nx*g.step,south=north-g.ny*g.step;
  const picture=document.createElement('canvas');picture.width=g.nx*8;picture.height=g.ny*10;const ink=picture.getContext('2d');
  const mercator=y=>Math.log(Math.tan(Math.PI/4+y*Math.PI/360)),down=y=>(mercator(north)-mercator(y))/(mercator(north)-mercator(south));
  const line=(id,color,width,opacity=1)=>({id,type:'line',source:id,paint:{'line-color':color,'line-width':width,'line-opacity':opacity}});
  const source=feature=>({type:'geojson',data:feature});
  const map=new ml.Map({container:'map',attributionControl:false,dragRotate:false,pitchWithRotate:false,bounds:[[-120.95,35.88],[-118.33,37.6]],fitBoundsOptions:{padding:innerWidth<=800?{top:132,left:6,right:6,bottom:6}:10},maxBounds:[[-123,34.5],[-116.5,39]],
    style:{version:8,sources:{...Object.fromEntries(Object.entries(base).map(([k,v])=>[k,source(v)])),rain:{type:'image',url:picture.toDataURL(),coordinates:[[west,north],[east,north],[east,south],[west,south]]},
      shapes:source(empty),closures:source(empty),spots:source(empty)},
    layers:[{id:'background',type:'background',paint:{'background-color':'#171c1f'}},{id:'lakes',type:'fill',source:'lakes',paint:{'fill-color':'#1f3a4a'}},
      {id:'rain',type:'raster',source:'rain',paint:{'raster-opacity':.62,'raster-fade-duration':0}},
      line('streets','#39444a',.6),line('rivers','#3f7f9f',1.2,.8),line('highways','#56646c',1),line('freeways','#7b8a92',1.6),line('neighbors','#4b575e',.8),line('county','#9fc7d1',1.8),
      {id:'shape-fill',type:'fill',source:'shapes',paint:{'fill-color':['get','color'],'fill-opacity':.1}},{id:'shape-line',type:'line',source:'shapes',paint:{'line-color':['get','color'],'line-width':2}},
      {id:'closure-case',type:'line',source:'closures',filter:['==',['geometry-type'],'MultiLineString'],layout:{'line-cap':'round'},paint:{'line-color':'#111','line-width':7}},
      {id:'closure-line',type:'line',source:'closures',filter:['==',['geometry-type'],'MultiLineString'],layout:{'line-cap':'round'},paint:{'line-color':'#ff9f43','line-width':4}},
      {id:'spot',type:'circle',source:'spots',paint:{'circle-radius':['case',['==',['get','kind'],'creek'],8,5.5],'circle-color':['get','color'],'circle-opacity':['case',['get','hollow'],0.05,1],'circle-stroke-color':['case',['get','hollow'],'#d9a8f0','#111'],'circle-stroke-width':['case',['get','hollow'],2.5,1.5]}}]}});
  map.touchZoomRotate.disableRotation();
  map.addControl(new ml.NavigationControl({showCompass:false}),'top-right');
  for(const [name,x,y] of TOWNS)new ml.Marker({element:node('span',name,'town'),anchor:'bottom'}).setLngLat([x,y]).addTo(map);
  await new Promise(done=>map.once('load',done));
  const popup=new ml.Popup({maxWidth:'280px'});
  const open=(lngLat,lines)=>{const box=node('div');lines.filter(Boolean).forEach((t,i)=>box.append(node('p',t,i?'quiet':'')));popup.setLngLat(lngLat).setDOMContent(box).addTo(map);};
  map.on('click',e=>{const near=[[e.point.x-8,e.point.y-8],[e.point.x+8,e.point.y+8]];
    const f=map.queryRenderedFeatures(near,{layers:['spot','closure-line']})[0]??map.queryRenderedFeatures(e.point,{layers:['shape-fill']})[0];if(f)open(e.lngLat,JSON.parse(f.properties.lines));});
  map.on('mousemove',e=>{map.getCanvas().style.cursor=map.queryRenderedFeatures(e.point,{layers:['spot','closure-line','shape-fill']}).length?'pointer':'';});

  const feature=(geometry,properties)=>({type:'Feature',geometry,properties});
  const color=name=>/Warning/.test(name)?'#ef8d87':'#75bddd';
  const closureLines=c=>[`${c.road} closed`,c.where!==c.road?c.where:'',c.why&&c.why!==c.where?c.why:'',`Entered ${when(ms(c.entered))}`,'The hour it closed is not in the record.'];
  const reportLines=r=>[r.type,r.text,r.size,`Happened ${when(ms(r.at))}`,`Published by NWS ${when(ms(r.known))}, ${span(ms(r.known)-ms(r.at))} later`];
  const middle=c=>{if(c.kind==='point')return c.geom;const longest=c.geom.reduce((a,b)=>b.length>a.length?b:a);return longest[longest.length>>1];};

  function drawMap(s,t){
    const r=rainAt(d,rain,forecast,t,view.layer),ramp=RAMPS[view.layer],W=picture.width,H=picture.height;
    ink.clearRect(0,0,W,H);ink.save();ink.beginPath();for(const ring of sheet.fresno)ring.forEach(([x,y],i)=>ink[i?'lineTo':'moveTo']((x-west)/(east-west)*W,down(y)*H));ink.clip();
    if(r)for(let c=0;c<r.values.length;c++){let hex=null;for(const [from,h] of ramp)if(r.values[c]>=from)hex=h;if(!hex)continue;const row=Math.floor(c/g.nx),y=Math.round(down(north-row*g.step)*H);ink.fillStyle=hex;ink.fillRect(c%g.nx*8,y,8,Math.round(down(north-(row+1)*g.step)*H)-y);}
    ink.restore();map.getSource('rain').updateImage({url:picture.toDataURL()});
    $('rain-time').textContent=r?(view.layer==='forecast'?`Forecast for ${when(r.from)} to ${when(r.to)}`:view.layer==='hour'?`Measured ${clock(r.from)} to ${clock(r.to)}`:`Measured, 24 hours to ${when(r.to)}`):'No rain picture had been published yet.';
    map.getSource('shapes').setData({type:'FeatureCollection',features:s.shapes.map(w=>feature({type:'MultiPolygon',coordinates:w.rings.map(x=>[x])},{color:color(w.name),lines:JSON.stringify([w.name,`Issued ${when(ms(w.issued))}`])}))});
    map.getSource('closures').setData({type:'FeatureCollection',features:s.closures.filter(c=>c.kind==='line').map(c=>feature({type:'MultiLineString',coordinates:c.geom},{lines:JSON.stringify(closureLines(c))}))});
    const spots=s.closures.map(c=>feature({type:'Point',coordinates:middle(c)},{kind:'closure',hollow:false,color:'#ff9f43',lines:JSON.stringify(closureLines(c))}));
    spots.push(...s.reports.map(r=>feature({type:'Point',coordinates:r.xy},{kind:'report',hollow:false,color:'#ffe08a',lines:JSON.stringify(reportLines(r))})));
    if(view.hindsight)spots.push(...s.unheard.map(r=>feature({type:'Point',coordinates:r.xy},{kind:'report',hollow:true,color:'#d9a8f0',lines:JSON.stringify(['Not known yet',...reportLines(r)])})));
    const flow=readingAt(d,mill,t),stage=readingAt(d,mill,t,'stage');
    spots.push(feature({type:'Point',coordinates:mill.xy},{kind:'creek',hollow:false,color:'#75bddd',lines:JSON.stringify(['Mill Creek near Piedra',flow?`${cfs(flow.value)} cfs at ${clock(flow.at)}`:'No recent reading',stage?`${stage.value.toFixed(1)} ft`:''])}));
    map.getSource('spots').setData({type:'FeatureCollection',features:spots});
  }

  /** Mill Creek: measured so far, and the newest river forecast that was out. */
  function chart(t,f){
    const W=348,H=132,left=34,bottom=18,top=8,max=24000,x=v=>left+(v-begin)/(d.hours*HOUR)*(W-left-4),y=v=>top+(1-v/max)*(H-top-bottom),NS='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('class','chart');svg.setAttribute('role','img');
    const add=(tag,at,text)=>{const e=document.createElementNS(NS,tag);for(const k in at)e.setAttribute(k,at[k]);if(text!=null)e.textContent=text;svg.append(e);return e;};
    const path=(list,at)=>{let pen='',out='';for(const [a,v] of list){if(v==null){pen='';continue;}out+=`${pen?'L':'M'}${x(a).toFixed(1)} ${y(v).toFixed(1)}`;pen='1';}if(out)add('path',{d:out,fill:'none',...at});};
    for(const v of [0,10000,20000]){add('line',{x1:left,x2:W-4,y1:y(v),y2:y(v),stroke:'#333c42'});add('text',{x:left-5,y:y(v)+4,fill:'#a9b4ba','font-size':11,'text-anchor':'end'},v?v/1000+'k':'0');}
    for(let i=12;i<d.hours;i+=48)add('text',{x:x(begin+i*HOUR),y:H-4,fill:'#a9b4ba','font-size':11,'text-anchor':'middle'},day(begin+i*HOUR).replace(/^\w+, /,''));
    const end=begin+d.hours*HOUR,ahead=f?f.MLPC1.values.map((v,i)=>[ms(f.MLPC1.from)+i*HOUR,v]).filter(([a])=>a<=end):[];
    path(ahead,{stroke:'#bea5e4','stroke-width':2,'stroke-dasharray':'5 4'});
    if(view.hindsight)path(mill.values.map((v,i)=>[begin+i*HOUR,v]).filter(([a])=>a>=t),{stroke:'#d9a8f0','stroke-width':1.5,opacity:.7});
    path(mill.values.map((v,i)=>[begin+i*HOUR,v]).filter(([a,v])=>a<=t&&v!=null),{stroke:'#75bddd','stroke-width':2.5});
    add('line',{x1:x(t),x2:x(t),y1:top,y2:H-bottom,stroke:'#e8ecee','stroke-width':1});
    svg.setAttribute('aria-label',`Mill Creek flow, March 7 to 15. ${f?`Forecast high ${cfs(f.MLPC1.peak)} cfs.`:''}`);
    return svg;
  }
  const list=(items,build,limit,more)=>{const ul=node('ul');items.slice(0,limit).forEach(x=>ul.append(build(x)));const out=[ul];
    if(items.length>limit){const box=node('details'),rest=node('ul');box.append(node('summary',more(items.length-limit)),rest);items.slice(limit).forEach(x=>rest.append(build(x)));out.push(box);}return out;};
  const item=(className,text,small)=>{const li=node('li',text,className);if(small)li.append(node('small',small));return li;};
  const title=(text,count)=>{const h=node('h2',text);if(count!=null)h.append(' ',node('b',count));return h;};
  const opened=new Set();

  function drawPanel(s,t){
    const out=[],f=s.riverForecast,flow=readingAt(d,mill,t),stage=readingAt(d,mill,t,'stage');
    const names=new Map();for(const w of s.shapes)names.set(w.name,(names.get(w.name)??0)+1);
    const alerts=[...names].map(([name,n])=>({name:n>1?`${name}, ${n} areas`:name,warn:/Warning/.test(name),small:'Outlined on the map'}))
      .concat(s.alerts.map(a=>({name:a.name,warn:/Warning/.test(a.name),small:`${a.started?'In effect':'Starts '+when(ms(a.begins))}. Issued ${when(ms(a.issued))}`}))).sort((a,b)=>b.warn-a.warn);
    out.push(title('Weather alerts',alerts.length||null));
    if(alerts.length)out.push(...list(alerts,a=>item(a.warn?'warning':'advisory',a.name,a.small),5,n=>`${n} more`));else out.push(node('p','None in effect.','quiet'));

    out.push(title('Mill Creek near Piedra'));
    out.push(node('p',flow?`${cfs(flow.value)} cfs${stage?`, ${stage.value.toFixed(1)} ft,`:''} at ${clock(flow.at)}`:'No recent reading.'));
    if(f)out.push(node('p',ms(f.MLPC1.peakAt)>t?`Forecast high ${cfs(f.MLPC1.peak)} cfs, ${when(ms(f.MLPC1.peakAt))}`:'The forecast high has passed.'));
    out.push(chart(t,f));
    out.push(node('p',`Solid is measured, dashed is the NWS river forecast${f?` posted ${when(ms(f.known))}`:''}.`,'quiet'));
    const inflow=readingAt(d,pineFlat,t);
    if(inflow)out.push(node('p',`Into Pine Flat Lake: ${cfs(inflow.value)} cfs${f&&ms(f['PNF-IN'].peakAt)>t?`, forecast high ${cfs(f['PNF-IN'].peak)}`:''}`));

    out.push(title('Storm reports, past 24 hours',s.reports.length||null));
    if(s.reports.length)out.push(...list(s.reports,r=>item('report',r.text||r.type,`Happened ${when(ms(r.at))}, published ${clock(ms(r.known))}`),4,n=>`${n} more reports`));else out.push(node('p','None published.','quiet'));
    if(view.hindsight&&s.unheard.length)out.push(...list(s.unheard,r=>item('unknown',r.text||r.type,`Happened ${when(ms(r.at))}. Not published until ${clock(ms(r.known))}`),4,n=>`${n} more not known yet`));

    out.push(title('Roads closed in the County system',s.closures.length||null));
    out.push(...list(s.closures,c=>item('closure',c.where||c.road,`${c.why&&c.why!==c.where?c.why.replace(/^[,. ]+/,'').replace(/[. ]*$/,'. '):''}Entered ${when(ms(c.entered))}`),4,n=>`${n} more closures`));

    const panel=$('now');out.filter(e=>e.tagName==='DETAILS').forEach(e=>{const key=e.querySelector('summary').textContent.replace(/^\d+ /,'');e.open=opened.has(key);e.addEventListener('toggle',()=>opened[e.open?'add':'delete'](key));});
    panel.replaceChildren(...out);
  }
  function drawBars(t){
    const c=$('bars'),w=c.clientWidth,h=c.clientHeight,k=devicePixelRatio||1;if(!w)return;c.width=w*k;c.height=h*k;const p=c.getContext('2d');p.scale(k,k);
    const inset=8,x=a=>inset+(a-begin)/(d.hours*HOUR)*(w-2*inset),bar=Math.max(1,(w-2*inset)/d.hours-1);
    p.font='12px system-ui';p.fillStyle='#a9b4ba';p.strokeStyle='#39444a';
    for(let i=0;i<=d.hours;i++){const a=begin+i*HOUR;if(clock(a)!=='00:00'||i===d.hours)continue;p.beginPath();p.moveTo(x(a),0);p.lineTo(x(a),h);p.stroke();p.fillText(w<560?day(a).replace(/\D+/,''):day(a),x(a)+4,11);}
    p.fillStyle='#45b3c9';for(const r of hourly)if(r.known<=t&&r.end>begin){const tall=r.mean/most*(h-14);if(tall>.4)p.fillRect(x(r.end-HOUR),h-tall,bar,tall);}
  }
  function drawLearned(){
    const o=found,box=$('learned'),ol=node('ol'),say=(...lines)=>{const li=node('li',lines[0]);lines.slice(1).forEach(t=>li.append(node('p',t,'quiet')));ol.append(li);};
    say(`The river forecast saw Mill Creek coming more than ${span(o.mill.first.at-o.mill.forecast.known)} ahead.`,`Posted ${when(o.mill.forecast.known)}: a high of ${cfs(o.mill.forecast.peak)} cfs. The gauge then reported ${cfs(o.mill.first.flow)} cfs on ${when(o.mill.first.at)}. That reading may be high; the published rating puts the same water level near 12,300 cfs.`);
    say(`The Flood Watch came about ${span(o.reports.firstAt-o.watch.at)} before the first road trouble.`,`Issued ${when(o.watch.at)}. It covered most of the county, so it did not say which roads.`);
    say(`${o.reports.beforeWarning} of the ${o.reports.count} flood reports on March 10 happened before the first Flash Flood Warning.`,`The first was mud and rock on Elwood Road at ${clock(o.reports.firstAt)}. The first warning in the county came at ${clock(o.warning.at)}. ${o.reports.warned} of the ${o.reports.count} places were inside a flood warning or advisory outline when it happened.`);
    say(`Half of those reports took ${span(o.reports.delay)} or more to be published.`,`None was out until ${clock(o.reports.firstKnown)}. Most came from CHP calls, which Storm Watch now reads directly every 15 minutes or so.`);
    say(`The first closure from this storm went into the County system at ${clock(o.closures.first)} on March 10.`,`${o.closures.count} were entered on March 10 and 11. ${o.closures.before} were left from the storms before it, and some of those ended first.`);
    say('The forecast was not always right.',`For the second storm it called for ${cfs(o.mill.overshoot.peak)} cfs on ${when(o.mill.overshoot.known)}. Mill Creek reached ${cfs(o.mill.second.flow)}.`);
    const jumps=node('div');jumps.id='jumps';for(const m of stops){const b=node('button');b.type='button';b.append(node('span',when(m.at)),node('div',m.label));b.addEventListener('click',()=>{stop();choose('now');set(Math.round((m.t-begin)/HOUR));});jumps.append(b);}
    const limits=node('details');limits.append(node('summary','What this cannot show'));
    for(const t of ['Evacuations, EOC decisions and crew work are not here. No public record gives their times.','Most closures have a date but no hour. They appear when they were entered, not when the road closed.',`${o.closures.july} closures end on July 31, 2023, which looks like a fill-in date.`,'River readings are shown at their own hour. When each was first posted in 2023 is not recorded, and some were corrected later.','Rain is estimated from radar and gauges, and is weakest in the mountains.','This replays the sources Storm Watch reads. It is not a test of the alerts Storm Watch would have raised.'])limits.append(node('p',t,'quiet'));
    const sources=node('details');sources.append(node('summary','Sources'),node('p','Rain: NOAA MRMS, first pass. Rain forecast: NOAA HRRR, 24 hours. River forecast: NOAA California Nevada River Forecast Center. Gauges: NWS, USGS and the California Data Exchange Center. Warnings and storm reports: National Weather Service Hanford, kept by Iowa State University. Closures: Fresno County road closure map, as it reads in January 2027.','quiet'));
    box.replaceChildren(ol,title('Jump to'),jumps,limits,sources);
  }
  let drawn=0;
  function draw(){const t=now(),s=stateAt(d,t);$('clock').textContent=when(t);$('hour').value=view.hour;$('hour').setAttribute('aria-valuetext',when(t));drawMap(s,t);drawPanel(s,t);drawBars(t);document.body.dataset.drawn=++drawn;}
  function set(hour){view.hour=Math.min(d.hours,Math.max(0,hour));popup.remove();draw();}
  function stop(){clearInterval(view.playing);view.playing=null;$('play').textContent='Play';$('play').setAttribute('aria-pressed','false');}
  function play(){if(view.hour>=d.hours)view.hour=0;view.playing=setInterval(()=>{if(view.hour>=d.hours)return stop();set(view.hour+1);},450);$('play').textContent='Pause';$('play').setAttribute('aria-pressed','true');}
  function choose(name){for(const id of ['now','learned']){const on=id===name;$(id).hidden=!on;$('tab-'+id).setAttribute('aria-selected',on);$('tab-'+id).tabIndex=on?0:-1;}}
  function ramp(){$('ramp').replaceChildren(...RAMPS[view.layer].map(([from,hex],i,a)=>{const s=node('span'),bar=node('i');bar.style.background=hex;s.append(bar,`${from}${i===a.length-1?'+ in':''}`);return s;}));}

  $('hour').max=d.hours;$('hour').disabled=false;$('play').disabled=false;
  $('hour').addEventListener('input',e=>{stop();set(+e.target.value);});
  $('play').addEventListener('click',()=>view.playing?stop():play());
  $('hindsight').addEventListener('change',e=>{view.hindsight=e.target.checked;document.querySelector('#key .unknown').hidden=!view.hindsight;draw();});
  for(const b of document.querySelectorAll('#rain button'))b.addEventListener('click',()=>{view.layer=b.dataset.layer;document.querySelectorAll('#rain button').forEach(x=>x.setAttribute('aria-pressed',x===b));ramp();draw();});
  for(const id of ['now','learned']){$('tab-'+id).addEventListener('click',()=>choose(id));$('tab-'+id).addEventListener('keydown',e=>{if(!/^Arrow(Left|Right)$/.test(e.key))return;const other=id==='now'?'learned':'now';choose(other);$('tab-'+other).focus();});}
  addEventListener('resize',()=>drawBars(now()));
  const asked=/^#t=(\d{1,3})$/.exec(location.hash);
  ramp();drawLearned();set(asked?+asked[1]:Math.round((stops[0].t-begin)/HOUR));
}
start().catch(error=>{console.error(error);$('now').replaceChildren(node('p','The replay could not open. Reload the page to try again.'));});
