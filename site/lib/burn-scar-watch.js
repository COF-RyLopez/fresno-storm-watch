/** Decide which burn scars need watching now, and the few words each one needs. Pure: no map, no page, no requests.
 *  A scar appears by itself when an NWS warning covers it or forecast rain reaches the USGS limit in enough of its drainages. */

/** Our own choice, not a USGS or NWS rule: fewer drainages than this comes and goes between hourly model runs. */
export const SHARE_TO_SHOW=.05;
const MAX_AGE_MS=6*3600000,HOUR=3600000,ZONE='America/Los_Angeles';
const WARNINGS=new Set(['Flash Flood Warning','Flash Flood Statement','Debris Flow Warning']);
const COUNTY={name:'Fresno County OES',role:'Leads outside cities',phone:'(559) 600-4065'};
const FOREST={name:'US Forest Service',role:'Burned land and forest roads'};
const PGE={name:'PG&E',role:'Balch Camp and Balch Power House, downhill'};
/** Who to bring in. Roads: Forest Service road records and the County street layer, read 2026-12-29. */
const BRING_IN={
  'burn-scar-garnet-2025':[COUNTY,FOREST,PGE],
  'burn-scar-basin-2024':[COUNTY,{name:'Fresno County Roads',role:'Trimmer Springs Rd, below the scar'},FOREST],
  'burn-scar-salt-2025':[COUNTY],
};

const format=(options,ms)=>new Intl.DateTimeFormat('en-US',{timeZone:ZONE,...options}).format(ms);
/** "Wed about 1 PM", from the end of the model hour. */
export const aboutHour=end=>{const start=Date.parse(end)-HOUR;return `${format({weekday:'short'},start)} about ${format({hour:'numeric'},start)}`;};

/** Winters since the fire, counting the current one: a rainy season starts in October. @param {string} burned ISO date */
export function winterNumber(burned,now){
  const season=ms=>{const [year,month]=new Date(ms).toISOString().split('-').map(Number);return month>=10?year:year-1;};
  return season(now)-season(Date.parse(burned))+(new Date(burned).getUTCMonth()>=9?1:0);
}
const ordinal=n=>['first','second','third','fourth','fifth'][n-1]??`${n}th`;

const inRing=([x,y],ring)=>{let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [ax,ay]=ring[i],[bx,by]=ring[j];if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;}
  return inside;};
const polygons=g=>g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
const covers=(geometry,point)=>polygons(geometry).some(([outer,...holes])=>inRing(point,outer)&&!holes.some(hole=>inRing(point,hole)));

/** The warning in effect that covers any rated drainage of this scar. @param {object[]} alerts GeoJSON features from the NWS */
export function warningFor(scar,alerts,now){
  return alerts.find(({properties:p,geometry})=>WARNINGS.has(p?.event)&&p.messageType!=='Cancel'&&Date.parse(p.ends??p.expires)>now&&
    scar.drainages.some(d=>covers(geometry,d.point)))??null;
}

/** @param {{reference:object,forecast:object|null,alerts?:object[],now?:number}} input
 *  @returns {object[]} Areas to watch, warned ones first; each also lists the drainages to draw red. */
export function burnScarAreas({reference,forecast,alerts=[],now=Date.now()}){
  if(reference?.schemaVersion!==1||!Array.isArray(reference.scars))throw Error('Burn scar reference is invalid');
  const made=Date.parse(forecast?.generatedAt),usable=forecast?.schemaVersion===1&&made<=now+120000&&now-made<=MAX_AGE_MS;
  const areas=[];
  for(const scar of reference.scars){
    const rain=usable?forecast.scars.find(s=>s.id===scar.id&&s.drainages===scar.drainages.length):null;
    const ahead=rain&&Date.parse(rain.lastHourEnd)>now,reached=ahead?rain.reached:[];
    const enough=reached.length/scar.drainages.length>=SHARE_TO_SHOW;
    const warning=warningFor(scar,alerts,now);
    if(!warning&&!enough)continue;
    // A worst hour already past must not be announced as still to come.
    const when=enough&&Date.parse(rain.worstHourEnd)>now?aboutHour(rain.worstHourEnd):null;
    const count=enough?`${reached.length} of ${scar.drainages.length} drainages reach the USGS limit.`:'';
    const short=warning?`${warning.properties.event} in effect`:`Heavy rain could start mudslides${when?` ${when}`:''}`;
    const winter=winterNumber(scar.burned,now);
    areas.push({id:scar.id,name:scar.name,point:middle(scar,reached),outline:scar.outline,short,
      headline:[`${short}.`,count].filter(Boolean).join(' '),
      why:rain?{heaviestHour:rain.peakHour,typicalLimit:rain.typicalLimit,reached:reached.length,drainages:scar.drainages.length,
        rainOnSnow:rain.rainOnSnow.share>=SHARE_TO_SHOW}:null,
      bringIn:BRING_IN[scar.id]??[COUNTY],cities:[],
      note:[winter>1?`Limits assume a fresh burn. This is its ${ordinal(winter)} winter, so the risk may be lower.`:'',
        rain?.rainOnSnow.share>=SHARE_TO_SHOW?'Rain is forecast on top of snow in part of the scar. Melt is not in these numbers.':''].filter(Boolean).join(' '),
      drainages:reached.map(i=>scar.drainages[i].area),warning:warning?.id??warning?.properties.id??null,source:scar.source,runs:usable?forecast.runs:[]});
  }
  return areas.sort((a,b)=>!!b.warning-!!a.warning);
}

/** A real drainage point nearest the middle of those at their limit, so the card sits on the scar. */
function middle(scar,reached){
  const points=(reached.length?reached.map(i=>scar.drainages[i]):scar.drainages).map(d=>d.point);
  const [x,y]=[0,1].map(k=>points.reduce((sum,p)=>sum+p[k],0)/points.length);
  return points.reduce((best,p)=>Math.hypot(p[0]-x,p[1]-y)<Math.hypot(best[0]-x,best[1]-y)?p:best);
}
