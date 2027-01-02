import {pilotStyle,libreStyle} from './pilot-map.js';
import {waitForTerrain} from './watch-terrain-ready.js';
import {watchMapTiles} from './map-tile-watch.js';
import {fitWatchBounds} from './watch-terrain-fit.js';
import {createHanfordRadarLayer} from './hanford-radar-layer.js';
import {createHanfordVolumeLayer} from './hanford-volume-layer.js';
import {createCloudTopLayer} from './cloud-top-layer.js';
import {installCloudTopInspection} from './cloud-top-inspection.js';
import {createWatchWindTrails} from './watch-wind-trails.js';
import {gaugeIcon,quietGauge} from './command-gauge.js';
import {creekCard,cardOffset,areaRoom,hangsBelow,placeCards,placeLabel,CARD_SCALE} from './creek-map.js';
import {areaCard,areaCardSize} from './watch-areas.js';
import {riverCard,riverOffset,RIVER_COLORS} from './river-map.js';
import {REPORT_KINDS,STATE_PICTURES,reportIcon,stateIcon} from './report-icon.js';
import {weatherBubble} from './weather-bubble.js';
import {createWeatherRaster,weatherLayerBefore} from './weather-raster.js';
import {createWeatherGlide} from './weather-glide.js';
import {WEATHER_FLOOR,aboveWater,addWeatherShelf,keepGround} from './weather-ground.js';
let protocol;
/** Lazy focused map. Only in-memory authorized display features enter this renderer. */
/** @param {import("../../command/src/module-contracts.ts").TerrainOptions} options */
export async function createWatchTerrain({container,onSelect,onError,onNotice=()=>{},onCamera=()=>{},onInspect}){
 const ml=await import('../vendor/maplibre-6.15.0/maplibre-gl.mjs');
 if(!protocol){const {Protocol}=await import('../vendor/pmtiles-4.5.0/pmtiles.js');protocol=new Protocol();ml.addProtocol('pmtiles',protocol.tile);}
 const style=libreStyle(await pilotStyle('watch','pmtiles'));
 const dem={type:'raster-dem',tiles:['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],encoding:'terrarium',tileSize:256,maxzoom:14};
 style.sources.terrain={...dem,attribution:'Terrain Tiles · Mapzen / Tilezen · reference elevation'};
 style.sources.relief=dem;
 style.terrain={source:'terrain',exaggeration:1};
 // Add the storm demo's hillshade over the shared slate basemap.
 const index=style.layers.findIndex(l=>l.type==='line'||l.type==='symbol');
 style.layers.splice(index<0?style.layers.length:index,0,{id:'terrain-shading',type:'hillshade',source:'relief',paint:{'hillshade-exaggeration':.22,'hillshade-shadow-color':'#101b20','hillshade-highlight-color':'#a8b0a1'}});
 const map=new ml.Map({container,style,center:[-119.6,36.8],zoom:8,zoomSnap:0,pitch:50,maxPitch:60,attributionControl:{compact:true},renderWorldCopies:false,fadeDuration:0});
 const unwatchTiles=watchMapTiles(map,onNotice);
 try{await waitForTerrain(map,onError);}catch(e){
  unwatchTiles();map.remove();
  // A map archive that failed once is remembered as failed, so forget it before anyone tries again.
  protocol.tiles.clear();throw e;
 }
 map.addControl(new ml.NavigationControl({showCompass:false}),'bottom-left');
 // Shown on upright phones only, where "where am I" is the usual question. The position stays on the phone.
 const locate=new ml.GeolocateControl({positionOptions:{enableHighAccuracy:true},trackUserLocation:true,fitBoundsOptions:{maxZoom:12}});
 locate.on('error',()=>onNotice({text:'Your location is not available. Check that this site may use it.'}));
 map.addControl(locate,'top-right');
 map.addControl(new ml.ScaleControl({unit:'imperial'}),'bottom-right');
 const empty={type:'FeatureCollection',features:[]};
 map.addSource('watch-basin',{type:'geojson',data:empty});
 map.addLayer({id:'watch-basin-outline',type:'line',source:'watch-basin',paint:{'line-color':'#e4d8aa','line-width':2,'line-dasharray':[3,2]}});
 map.addSource('watch-records',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
 map.addLayer({id:'watch-polygons',type:'fill',source:'watch-records',filter:['==',['geometry-type'],'Polygon'],paint:{'fill-color':['get','color'],'fill-opacity':.13}});
 map.addLayer({id:'watch-alert-outline-halo',type:'line',source:'watch-records',filter:['all',['==',['geometry-type'],'Polygon'],['==',['get','kind'],'alert']],paint:{'line-color':'#edf5fb','line-width':4,'line-opacity':.85}});
 map.addLayer({id:'watch-polygon-outlines',type:'line',source:'watch-records',filter:['==',['geometry-type'],'Polygon'],paint:{'line-color':['get','color'],'line-width':2}});
 map.addLayer({id:'watch-lines',type:'line',source:'watch-records',filter:['all',['==',['geometry-type'],'LineString'],['!=',['get','detour'],true],['!=',['get','kind'],'nws-corridor']],paint:{'line-color':['get','color'],'line-width':3}});
 map.addLayer({id:'watch-nws-corridors',type:'line',source:'watch-records',filter:['==',['get','kind'],'nws-corridor'],paint:{'line-color':['get','color'],'line-width':3,'line-dasharray':[3,2]}});
 map.addLayer({id:'watch-detours',type:'line',source:'watch-records',filter:['all',['==',['geometry-type'],'LineString'],['==',['get','detour'],true]],paint:{'line-color':['get','color'],'line-width':2.5,'line-dasharray':[3,2]}});
 map.addLayer({id:'watch-points',type:'circle',source:'watch-records',filter:['==',['geometry-type'],'Point'],paint:{'circle-color':['get','color'],'circle-radius':['case',['==',['get','kind'],'facility'],5,7],'circle-stroke-color':'#e8f6fb','circle-stroke-width':1.5}});
 // Facility diamonds distinguish assets from round gauge/watchpoint symbols without relying on color.
 const canvas=document.createElement('canvas');canvas.width=24;canvas.height=24;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.beginPath();ctx.moveTo(12,1);ctx.lineTo(23,12);ctx.lineTo(12,23);ctx.lineTo(1,12);ctx.closePath();ctx.fill();map.addImage('facility',ctx.getImageData(0,0,24,24),{sdf:true});
 map.setFilter('watch-points',['all',['==',['geometry-type'],'Point'],['!=',['get','kind'],'facility'],['!=',['get','kind'],'road'],['!=',['get','kind'],'report'],['!=',['get','kind'],'state-road']]);
 ctx.clearRect(0,0,24,24);ctx.strokeStyle='#fff';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(5,5);ctx.lineTo(19,19);ctx.moveTo(19,5);ctx.lineTo(5,19);ctx.stroke();
 map.addImage('road-block',ctx.getImageData(0,0,24,24),{sdf:true});
 map.addLayer({id:'watch-road-blocks',type:'symbol',source:'watch-records',filter:['all',['==',['geometry-type'],'Point'],['==',['get','kind'],'road']],layout:{'icon-image':'road-block','icon-size':.75,'icon-allow-overlap':true},paint:{'icon-color':['get','color'],'icon-halo-color':'#15191a','icon-halo-width':1.5}});
 map.addLayer({id:'watch-facilities',type:'symbol',source:'watch-records',filter:['all',['==',['geometry-type'],'Point'],['==',['get','kind'],'facility']],layout:{'icon-image':'facility','icon-size':.6,'icon-allow-overlap':true},paint:{'icon-color':['get','color'],'icon-halo-color':'#e8f6fb','icon-halo-width':1}});
 const fonts=style.layers.find(l=>l.type==='symbol'&&l.layout?.['text-font']?.includes('Ubuntu Regular'))?.layout['text-font'];
 // Unconfirmed public reports: the picture says what happened, the dashed edge and "?" that nobody has confirmed it.
 for(const kind of REPORT_KINDS){const icon=reportIcon(kind);map.addImage('report-'+kind,icon.getContext('2d').getImageData(0,0,icon.width,icon.height),{pixelRatio:2});}
 map.addLayer({id:'watch-reports',type:'symbol',source:'watch-records',filter:['all',['==',['geometry-type'],'Point'],['==',['get','kind'],'report']],
  layout:{'icon-image':['concat','report-',['get','report']],'icon-allow-overlap':true,'icon-size':['interpolate',['linear'],['zoom'],7,['case',['==',['get','minor'],true],.58,.8],10,['case',['==',['get','minor'],true],.8,1.05]],'symbol-sort-key':['case',['==',['get','minor'],true],0,1],'text-field':['step',['zoom'],'',10,['case',['==',['get','selected'],true],'',['get','label']]],'text-size':12,'text-anchor':'left','text-offset':[1.9,0],'text-optional':true,...(fonts?{'text-font':fonts}:{})},
  paint:{'icon-opacity':['case',['all',['==',['get','left'],true],['!=',['get','selected'],true]],.55,1],'text-color':'#dfe6ff','text-halo-color':'#172126','text-halo-width':2}});
 // Caltrans closures and chain controls are official: a square sign with an unbroken edge.
 for(const picture of STATE_PICTURES){const icon=stateIcon(picture);map.addImage('state-'+picture,icon.getContext('2d').getImageData(0,0,icon.width,icon.height),{pixelRatio:2});}
 map.addLayer({id:'watch-state-roads',type:'symbol',source:'watch-records',filter:['all',['==',['geometry-type'],'Point'],['==',['get','kind'],'state-road']],
  layout:{'icon-image':['concat','state-',['get','picture']],'icon-allow-overlap':true,'icon-size':['interpolate',['linear'],['zoom'],7,.66,10,.9]}});
 for(const id of ['watch-counties','watch-cities','watch-burn-scars','watch-flood-zones','watch-satellite-water','watch-flood-areas','watch-power-network'])map.addSource(id,{type:'geojson',data:empty});
 map.addLayer({id:'watch-county-boundaries',type:'line',source:'watch-counties',paint:{
  'line-color':['case',['==',['get','GEOID'],'06019'],'#d7dfe0','#8b9da6'],
  'line-width':['case',['==',['get','GEOID'],'06019'],2,1],'line-opacity':.7,'line-dasharray':[6,3]}},'watch-lines');
 // Retain the quiet basemap's county-name placement instead of duplicating polygon labels.
 map.addLayer({id:'watch-city-boundaries',type:'line',source:'watch-cities',minzoom:9,
  paint:{'line-color':'#b0c3bb','line-width':1.1,'line-opacity':.7}},'watch-lines');
 map.addLayer({id:'watch-city-names',type:'symbol',source:'watch-cities',minzoom:9.5,
  layout:{'text-field':['concat',['get','name'],' (city)'],'text-size':11,...(fonts?{'text-font':fonts}:{})},
  paint:{'text-color':'#d7e5df','text-halo-color':'#172126','text-halo-width':2}},'watch-lines');
 // Reference perimeters sit beneath official alert polygons and their outlines.
 // FEMA flood zones (planning reference) sit beneath burn perimeters and every record.
 map.addLayer({id:'watch-flood-zone-fill',type:'fill',source:'watch-flood-zones',paint:{'fill-color':['get','color'],'fill-opacity':['coalesce',['get','fill'],.3]}},'watch-polygons');
 map.addLayer({id:'watch-flood-zone-lines',type:'line',source:'watch-flood-zones',minzoom:10,paint:{'line-color':['get','color'],'line-width':.6,'line-opacity':.8}},'watch-polygons');
 // Satellite-observed water sits above the planning zones, so the two can be compared.
 map.addLayer({id:'watch-satellite-water-fill',type:'fill',source:'watch-satellite-water',paint:{'fill-color':['get','color'],'fill-opacity':['get','fill']}},'watch-polygons');
 map.addLayer({id:'watch-satellite-water-lines',type:'line',source:'watch-satellite-water',minzoom:10,paint:{'line-color':['get','color'],'line-width':.8,'line-opacity':.9}},'watch-polygons');
 // Modeled flood areas: fill only, since each color band is its own shape and outlines would read as extra lines.
 map.addLayer({id:'watch-flood-areas-fill',type:'fill',source:'watch-flood-areas',paint:{'fill-color':['get','color'],'fill-opacity':['get','fill']}},'watch-polygons');
 map.addLayer({id:'watch-burn-fill',type:'fill',source:'watch-burn-scars',paint:{'fill-color':'#cda986','fill-opacity':.07}},'watch-polygons');
 map.addLayer({id:'watch-burn-outlines',type:'line',source:'watch-burn-scars',paint:{'line-color':'#cda986','line-width':1.5,'line-dasharray':[2,2]}},'watch-polygons');
 // Utility lines and substations (planning reference) above burn perimeters, beneath every record.
 map.addLayer({id:'watch-power-lines',type:'line',source:'watch-power-network',filter:['all',['!=',['geometry-type'],'Point'],['!=',['get','glow'],'off']],paint:{'line-color':['get','color'],'line-width':['get','width'],'line-opacity':.85}},'watch-polygons');
 // Inside a published outage / PSPS shutoff area: dark dashes (the 3D map draws the same state without glow).
 map.addLayer({id:'watch-power-lines-off',type:'line',source:'watch-power-network',filter:['==',['get','glow'],'off'],paint:{'line-color':'#59636d','line-width':['get','width'],'line-opacity':.9,'line-dasharray':[2,1.5]}},'watch-polygons');
 map.addLayer({id:'watch-power-substations',type:'circle',source:'watch-power-network',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':4,'circle-color':'#241b31','circle-stroke-color':['get','color'],'circle-stroke-width':2}},'watch-polygons');
 let contextKey,countiesRef;
 map.addLayer({id:'watch-nws-corridor-labels',type:'symbol',source:'watch-records',minzoom:8,filter:['==',['get','kind'],'nws-corridor'],layout:{'text-field':['get','citation'],'symbol-placement':'line','text-size':12,...(fonts?{'text-font':fonts}:{})},paint:{'text-color':'#c9eef4','text-halo-color':'#172126','text-halo-width':2}});
 map.addSource('command-triggers',{type:'geojson',data:empty});
 map.addLayer({id:'command-trigger-lines',type:'line',source:'command-triggers',
  filter:['all',['!=',['geometry-type'],'Point'],['!=',['get','detour'],true]],paint:{'line-color':'#ffce91','line-width':5,'line-opacity':.85}});
 map.addLayer({id:'command-trigger-detours',type:'line',source:'command-triggers',
  filter:['all',['==',['geometry-type'],'LineString'],['==',['get','detour'],true]],paint:{'line-color':'#ffce91','line-width':5,'line-opacity':.85,'line-dasharray':[3,2]}});
 map.addLayer({id:'command-trigger-points',type:'circle',source:'command-triggers',
  filter:['==',['geometry-type'],'Point'],paint:{'circle-color':'rgba(0,0,0,0)','circle-stroke-color':'#ffce91','circle-stroke-width':3,'circle-radius':10}});
 const triggerLabel={'text-field':['get','name'],'text-size':13,...(fonts?{'text-font':fonts}:{})};
 const triggerPaint={'text-color':'#ffe5c4','text-halo-color':'#172126','text-halo-width':2};
 map.addLayer({id:'command-trigger-labels',type:'symbol',source:'command-triggers',
  filter:['==',['geometry-type'],'Point'],layout:{...triggerLabel,'text-offset':[0,-1.1],'text-anchor':'bottom','text-allow-overlap':true},paint:triggerPaint});
 map.addLayer({id:'command-trigger-road-labels',type:'symbol',source:'command-triggers',
  filter:['==',['geometry-type'],'LineString'],layout:{...triggerLabel,'symbol-placement':'line-center','text-allow-overlap':true},paint:triggerPaint});
 map.addSource('command-snow-points',{type:'geojson',data:empty});
 map.addLayer({id:'command-snow-dots',type:'circle',source:'command-snow-points',paint:{'circle-radius':6,'circle-color':'#cde8ff','circle-stroke-color':'#172126','circle-stroke-width':2,'circle-pitch-alignment':'viewport'}});
 map.addLayer({id:'command-snow-labels',type:'symbol',source:'command-snow-points',layout:{'text-field':['get','label'],'text-size':13,'text-anchor':'bottom','text-offset':[0,-.75],...(fonts?{'text-font':fonts}:{})},paint:{'text-color':'#eef8ff','text-halo-color':'#172126','text-halo-width':2}});
 map.addSource('command-gust-points',{type:'geojson',data:empty});
 map.addLayer({id:'command-gust-dots',type:'circle',source:'command-gust-points',filter:['!',['has','bubble']],paint:{'circle-radius':['coalesce',['get','dot'],8],'circle-color':['get','color'],'circle-stroke-color':['coalesce',['get','rim'],'#eef8ff'],'circle-stroke-width':['case',['has','station'],1,2],'circle-pitch-alignment':'viewport'}});
 map.addLayer({id:'command-gust-labels',type:'symbol',source:'command-gust-points',filter:['!',['has','bubble']],layout:{'text-field':['get','label'],'text-size':13,'text-anchor':'bottom','text-offset':[0,-1],...(fonts?{'text-font':fonts}:{})},paint:{'text-color':'#eef8ff','text-halo-color':'#172126','text-halo-width':2}});
 map.addLayer({id:'command-weather-bubbles',type:'symbol',source:'command-gust-points',filter:['has','bubbleIcon'],layout:{'icon-image':['get','bubbleIcon'],'symbol-sort-key':['coalesce',['get','rank'],0],'icon-ignore-placement':false,'icon-padding':0,
  // A station's disc is centred on the station.
  'icon-anchor':['case',['has','station'],'center','bottom'],'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'}});
 map.addLayer({id:'watch-labels',type:'symbol',source:'watch-records',filter:['==',['geometry-type'],'Point'],minzoom:10,layout:{'text-field':['get','name'],'text-size':12,'text-offset':[0,1.3],'text-anchor':'top',...(fonts?{'text-font':fonts}:{})},paint:{'text-color':'#e6f5fa','text-halo-color':'#18252c','text-halo-width':2}});
 map.setFilter('watch-labels',['all',['==',['geometry-type'],'Point'],['!=',['get','kind'],'gauge'],['!=',['get','kind'],'state-road']]);
 const pointFilter=map.getFilter('watch-points');map.setFilter('watch-points',['all',pointFilter,['!',['has','gaugeIcon']]]);
 map.addLayer({id:'watch-gauges',type:'symbol',source:'watch-records',filter:['has','gaugeIcon'],layout:{
  'icon-image':['get','gaugeIcon'],'icon-size':['interpolate',['linear'],['zoom'],7,.95,10,1.1],'icon-allow-overlap':true,'icon-anchor':'bottom','icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport',
  'text-field':['step',['zoom'],'',9,['get','gaugeLabel']],'text-size':11,'text-anchor':'top','text-offset':[0,.3],
  'text-max-width':12,'text-optional':true,...(fonts?{'text-font':fonts}:{})},
  paint:{'text-color':'#eef8ff','text-halo-color':'#172126','text-halo-width':2}});
 map.addLayer({id:'watch-gauges-quiet',type:'circle',source:'watch-records',filter:['has','gaugeQuiet'],layout:{visibility:'none'},paint:{'circle-radius':5,'circle-color':['get','color'],'circle-stroke-color':'#13232b','circle-stroke-width':2,'circle-pitch-alignment':'viewport'}},'command-gust-dots');
 // Creeks: rain color on each watershed under the roads and names, the creek lines, then watershed names and level cards on top.
 map.addSource('command-creek-areas',{type:'geojson',data:empty});
 map.addSource('command-creek-snow',{type:'geojson',data:empty});
 map.addSource('command-creek-lines',{type:'geojson',data:empty});
 map.addSource('command-creek-labels',{type:'geojson',data:empty});
 map.addSource('command-creek-cards',{type:'geojson',data:empty});
 const landBefore=style.layers.find(l=>l.type==='line'||l.type==='symbol')?.id;
 map.addLayer({id:'command-creek-fill',type:'fill',source:'command-creek-areas',paint:{'fill-color':['get','color'],'fill-opacity':.82}},landBefore);
 map.addLayer({id:'command-creek-snow',type:'fill',source:'command-creek-snow',paint:{'fill-color':'#f5faff','fill-opacity':.9}},landBefore);
 map.addLayer({id:'command-creek-outline',type:'line',source:'command-creek-areas',paint:{'line-color':'#eaf4f7','line-width':['interpolate',['linear'],['zoom'],7,.8,10,1.6],'line-opacity':.75}},'watch-lines');
 map.addLayer({id:'command-creek-line-edge',type:'line',source:'command-creek-lines',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#0f2430','line-width':['interpolate',['linear'],['zoom'],7,2.2,10,4.5],'line-opacity':.7}},'watch-lines');
 map.addLayer({id:'command-creek-line',type:'line',source:'command-creek-lines',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#d5f3ff','line-width':['interpolate',['linear'],['zoom'],7,1,10,2.2]}},'watch-lines');
 map.addLayer({id:'command-creek-dots',type:'circle',source:'command-creek-cards',paint:{'circle-radius':4.5,'circle-color':['get','color'],'circle-stroke-color':'#13232b','circle-stroke-width':2,'circle-pitch-alignment':'viewport'}});
 const creekName=(id,size,range,field)=>map.addLayer({id,type:'symbol',source:'command-creek-labels',...range,layout:{'text-field':field,'text-size':size,'text-line-height':1.15,'text-padding':1,...(fonts?{'text-font':fonts}:{})},paint:{'text-color':'#fff','text-halo-color':'#10222c','text-halo-width':1.8}});
 creekName('command-creek-names',['interpolate',['linear'],['zoom'],7.6,11,10,15],{minzoom:7.6},['format',['get','title'],{},'\n',{},['get','amount'],{'font-scale':1.1}]);
 // Too far out for names: the amount alone, where it fits inside the shape.
 creekName('command-creek-amounts',11,{maxzoom:7.6},['get','short']);
 map.addLayer({id:'command-creek-cards',type:'symbol',source:'command-creek-cards',filter:['has','image'],layout:{'icon-allow-overlap':true,'icon-image':['get','image'],'icon-offset':['get','offset'],'icon-anchor':['case',['get','below'],'top','bottom'],'icon-padding':0,'symbol-sort-key':['get','rank'],'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'}});
 const creekImages=new Map();let creekIds=[],riverIds=[];
 /** Narrow maps get the short card until they are close enough for the full one. */
 const shortCards=()=>map.getZoom()<(container.clientWidth<700?8.4:7.4);
 let creekCards=[],creekPlaces='';
 /** Creek cards step around the labels of areas to watch, and around each other; one with no room left is its dot. Worked out again each time
  *  the map comes to rest, and nothing else moves or hides them. */
 function placeCreeks(){
  if(destroyed||!creekCards.length)return;
  const {clientWidth:width,clientHeight:height}=container;if(!width||!height)return;
  const small=shortCards(),at=f=>map.project(f.geometry.coordinates);
  const drawn=[...creekIds,...riverIds,...lakeIds],taken=areaCards.filter(f=>!drawn.includes(f.properties.key)).flatMap(f=>areaRooms.get(f.properties.key)??[]);
  const cards=creekCards.map(f=>({...at(f),creek:f.properties.creek,rank:f.properties.rank,card:f.properties.card}));
  const places=placeCards(cards.filter(c=>c.x>=0&&c.x<=width&&c.y>=0&&c.y<=height),taken,{width,height,small});
  const features=creekCards.map(f=>{
   const {creek}=f.properties,place=places.get(creek);if(!place)return f;
   const card={...f.properties.card,...place},image=`creek-${creek}${small?'-small':''}`,signature=JSON.stringify(card);
   if(creekImages.get(image)!==signature){
    // A card that gains the count of model runs changes size, and updateImage only takes a picture of the same size.
    if(map.hasImage(image))map.removeImage(image);
    map.addImage(image,creekCard(card,{small}),{pixelRatio:CARD_SCALE});creekImages.set(image,signature);
   }
   return {...f,properties:{...f.properties,image,below:card.below,offset:cardOffset(card,small)}};
  });
  const next=JSON.stringify(features);if(next===creekPlaces)return;
  creekPlaces=next;map.getSource('command-creek-cards').setData({type:'FeatureCollection',features});
 }
 /** @param {any} layer creekLayer() from creek-map.js, or null to clear */
 function creeks(layer){
  if(destroyed)return;
  const set=(id,features)=>map.getSource(id).setData({type:'FeatureCollection',features});
  set('command-creek-areas',layer?.areas||[]);set('command-creek-snow',layer?.snow||[]);set('command-creek-lines',layer?.lines||[]);set('command-creek-labels',layer?.labels||[]);
  creekCards=layer?.cards||[];if(!creekCards.length){creekPlaces='';set('command-creek-cards',[]);}
  creekIds=creekCards.map(f=>f.properties.creek);placeAreas();showGauges();placeCreeks();
 }
 map.on('moveend',()=>{if(creekCards.length||roadSigns.length)placeAreas();if(creekCards.length)placeCreeks();});
 // Rivers: thick blue lines and their names, lake and river cards on top. Everything that could pass for a river goes quiet meanwhile.
 for(const id of ['lines','names','cards'])map.addSource('command-river-'+id,{type:'geojson',data:empty});
 for(const [id,color,wide] of [['command-river-edge','#0a1a24',3],['command-river-line',RIVER_COLORS.water,0]])map.addLayer({id,type:'line',source:'command-river-lines',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':color,'line-width':['interpolate',['linear'],['zoom'],7,3+wide,9,4.6+wide,12,7+wide]}},'watch-lines');
 map.addLayer({id:'command-river-dots',type:'circle',source:'command-river-cards',paint:{'circle-radius':5,'circle-color':['get','color'],'circle-stroke-color':'#13232b','circle-stroke-width':2,'circle-pitch-alignment':'viewport'}});
 map.addLayer({id:'command-river-names',type:'symbol',source:'command-river-names',layout:{'text-field':['get','name'],'text-size':['interpolate',['linear'],['zoom'],7,12,9,14],'text-anchor':'top','text-offset':[0,.6],...(fonts?{'text-font':fonts}:{})},paint:{'text-color':RIVER_COLORS.name,'text-halo-color':'#0c1a22','text-halo-width':2}});
 for(const small of [false,true])map.addLayer({id:'command-river-cards'+(small?'-small':''),type:'symbol',source:'command-river-cards',layout:{'icon-image':['concat','river-',['get','key'],small?'-small':''],'icon-offset':['get',small?'smallOffset':'offset'],'icon-anchor':'bottom','icon-padding':2,'symbol-sort-key':['get','rank'],'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'}});
 const riverZooms=()=>{const from=container.clientWidth<700?9.2:8.2;map.setLayerZoomRange('command-river-cards',from,24);map.setLayerZoomRange('command-river-cards-small',0,from);};
 riverZooms();
 const riverImages=new Map();let quieted=null;
 /** While the rivers are drawn: hide city and burn outlines and the map's own water names, fade other waterways, thin the county line. */
 function quietMap(on){
  if(on===!!quieted)return;
  if(!on){for(const undo of quieted)undo();quieted=null;return;}
  quieted=[];
  const layout=id=>{const was=map.getLayoutProperty(id,'visibility')??'visible';map.setLayoutProperty(id,'visibility','none');quieted.push(()=>map.setLayoutProperty(id,'visibility',was));};
  const paint=(id,key,value)=>{const was=map.getPaintProperty(id,key);map.setPaintProperty(id,key,value);quieted.push(()=>map.setPaintProperty(id,key,was));};
  for(const {id,type} of map.getStyle().layers){
   if(/^(watch-city-|watch-burn-|frog-(waterbody-(major|local)|waterway|overview)-names)/.test(id))layout(id);
   else if(type==='line'&&/^frog-.*(canal|drain|unnamed|named-streams|connectors)/.test(id))paint(id,'line-opacity',.25);
  }
  for(const [key,value] of [['line-color','#8b979d'],['line-opacity',.4],['line-width',1]])paint('watch-county-boundaries',key,value);
 }
 /** @param {any} layer riverLayer() from river-map.js, or null to clear */
 function rivers(layer){
  if(destroyed)return;
  const set=(id,features)=>map.getSource('command-river-'+id).setData({type:'FeatureCollection',features});
  for(const f of layer?.cards||[]){
   const {card,key}=f.properties,signature=JSON.stringify(card);
   if(riverImages.get(key)===signature)continue;
   for(const small of [false,true]){
    const id=`river-${key}${small?'-small':''}`,image=riverCard(card,{small});
    if(map.hasImage(id))map.updateImage(id,image);else map.addImage(id,image,{pixelRatio:CARD_SCALE});
   }
   riverImages.set(key,signature);
  }
  set('lines',layer?.lines||[]);set('names',layer?.labels||[]);
  set('cards',(layer?.cards||[]).map(f=>({...f,properties:{...f.properties,offset:riverOffset(f.properties.card),smallOffset:riverOffset(f.properties.card,true)}})));
  riverIds=(layer?.cards||[]).map(f=>f.properties.gauge).filter(Boolean);lakeIds=(layer?.cards||[]).map(f=>f.properties.key);quietMap(!!layer);riverZooms();showGauges();
 }
 // Areas to watch: an edge around the watershed and one card each, over any weather. A place Creeks or Rivers already draws keeps that card.
 map.addSource('command-area-outlines',{type:'geojson',data:empty});map.addSource('command-area-cards',{type:'geojson',data:empty});map.addSource('command-area-fills',{type:'geojson',data:empty});
 map.addLayer({id:'command-area-fills',type:'fill',source:'command-area-fills',paint:{'fill-color':'#ff5a4a','fill-opacity':.6}},'watch-lines');
 map.addLayer({id:'command-area-outline-edge',type:'line',source:'command-area-outlines',layout:{'line-join':'round'},paint:{'line-color':'#13232b','line-width':6,'line-opacity':.6}},'watch-lines');
 map.addLayer({id:'command-area-outline',type:'line',source:'command-area-outlines',layout:{'line-join':'round'},paint:{'line-color':['get','color'],'line-width':3}},'watch-lines');
 map.addLayer({id:'command-area-cards',type:'symbol',source:'command-area-cards',layout:{'icon-image':['concat','area-',['get','key']],'icon-anchor':['case',['get','below'],'top','bottom'],'icon-offset':['get','offset'],'icon-padding':2,'icon-allow-overlap':true,'symbol-sort-key':['-',0,['get','rank']],'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'}});
 // The focus view: everything outside the open alert or area goes dark, above every road and name, with its own edge on top.
 map.addSource('command-spotlight',{type:'geojson',data:empty});
 const part=name=>['==',['get','part'],name],lit=['coalesce',['get','color'],'#ffb84d'];
 map.addLayer({id:'command-spotlight-inside',type:'fill',source:'command-spotlight',filter:part('shape'),paint:{'fill-color':lit,'fill-opacity':.08}},'command-area-fills');
 map.addLayer({id:'command-spotlight-mask',type:'fill',source:'command-spotlight',filter:part('mask'),paint:{'fill-color':'#070d11','fill-opacity':.58,'fill-antialias':false}},'command-area-fills');
 map.addLayer({id:'command-spotlight-edge',type:'line',source:'command-spotlight',filter:part('shape'),layout:{'line-join':'round'},paint:{'line-color':lit,'line-width':3}},'watch-lines');
 map.addLayer({id:'command-spotlight-point',type:'circle',source:'command-spotlight',filter:part('point'),paint:{'circle-radius':6,'circle-color':'#fff','circle-stroke-color':'#13232b','circle-stroke-width':3,'circle-pitch-alignment':'viewport'}});
 map.addLayer({id:'command-spotlight-names',type:'symbol',source:'command-spotlight',filter:part('point'),layout:{'text-field':['get','name'],'text-size':15,'text-anchor':'top','text-offset':[0,.7],'text-allow-overlap':true,...(fonts?{'text-font':fonts}:{})},paint:{'text-color':'#fff','text-halo-color':'#0c161b','text-halo-width':2}});
 let dimmed=null;
 /** Only these stay lit beside the basemap: the trouble spots inside the area, roads NWS names, and weather the person asked for. */
 const STAYS=/^(command-(spotlight|area-fills|weather-|snow-(dots|labels|cover)|gust|snowfall)|watch-(nws-corridor|basin-rain|regional-radar|goes|hanford|forecast-cloud|wide))/;
 /** @param {{shape:any|null,mask:any|null,color:string,points:{name:string,at:[number,number]}[]}|null} view the edge to light, or null for the whole map */
 function spotlight(view){
  if(destroyed)return;
  const feature=(part,geometry,rest={})=>({type:'Feature',geometry,properties:{part,...rest}});
  map.getSource('command-spotlight').setData({type:'FeatureCollection',features:view?[...(view.mask?[feature('mask',view.mask)]:[]),...(view.shape?[feature('shape',view.shape,{color:view.color})]:[]),
   ...view.points.map(p=>feature('point',{type:'Point',coordinates:p.at},{name:p.name}))]:[]});
  if(!!view===!!dimmed)return;
  if(!view){for(const undo of dimmed)undo();dimmed=null;return;}
  dimmed=map.getStyle().layers.filter(l=>/^(watch|command)-/.test(l.id)&&!STAYS.test(l.id)).map(({id})=>{
   const was=map.getLayoutProperty(id,'visibility')??'visible';map.setLayoutProperty(id,'visibility','none');return()=>map.setLayoutProperty(id,'visibility',was);});
 }
 const areaImages=new Map();let roadSigns=[],areaCards=[],areaIds=[],lakeIds=[],areaPlaces='',areaRooms=new Map();
 /** Each area's label on its usual side, or on another side when it would sit on a creek gauge that Creeks is showing. */
 function placeAreas(){
  if(destroyed)return;
  // On a phone the map's buttons sit at the top right, so a card in the east hangs to the left of its place.
  // A Caltrans sign counts twice, edge and middle, so a label that only clips one is better than a label on top of it.
  const {clientWidth:width,clientHeight:height}=container,narrow=width<600,at=f=>map.project(f.geometry.coordinates),gauges=[...creekCards.map(f=>({...at(f),rank:f.properties.rank})),...roadSigns.flatMap(f=>[11,2].map(size=>({...at(f),rank:1,size})))],rooms=[],seen=[],hidden=[...creekIds,...riverIds,...lakeIds];
  const features=areaCards.map(f=>{
   const {key,east}=f.properties,id='area-'+key,size=areaCardSize(f.properties.card),{x,y}=at(f);
   const below=hangsBelow(x,y,size,f.properties.below,seen,creekCards.length?height:Infinity),usual=below?.15:narrow&&east?.93:.5;
   const pointer=placeLabel(x,y,size,below,usual,gauges,rooms,creekCards.length?width:Infinity);
   const room=areaRoom(x,y,size,{pointer,below});rooms.push(...room);if(!hidden.includes(key))seen.push(...room);
   const card={...f.properties.card,below,pointer},signature=JSON.stringify(card);
   if(areaImages.get(key)!==signature){
    // The card is as wide as its words, and updateImage only takes a picture of the same size.
    if(map.hasImage(id))map.removeImage(id);
    map.addImage(id,areaCard(card),{pixelRatio:CARD_SCALE});areaImages.set(key,signature);
   }
   return {...f,properties:{...f.properties,below,pointer,offset:[size.width/CARD_SCALE*(.5-pointer),0]}};
  });
  areaRooms=new Map();features.forEach((f,i)=>areaRooms.set(f.properties.key,rooms.slice(i*2,i*2+2)));
  const next=JSON.stringify(features);if(next===areaPlaces)return;
  areaPlaces=next;map.getSource('command-area-cards').setData({type:'FeatureCollection',features});
 }
 /** @param {{cards:any[],outlines:any[],fills?:any[]}} layer areaLayer() from watch-areas.js */
 function areas({cards,outlines,fills=[]}){
  if(destroyed)return;
  map.getSource('command-area-outlines').setData({type:'FeatureCollection',features:outlines});
  map.getSource('command-area-fills').setData({type:'FeatureCollection',features:fills});
  areaCards=cards;areaIds=cards.map(f=>f.properties.key);placeAreas();showGauges();placeCreeks();
 }
 let weatherNumbers=false,stationDiscs=false;
 /** Which gauges keep their card: all of them, only those with news while weather is open, and never one Creeks, Rivers or an area card draws. */
 function showGauges(){
  const layered=[...creekIds,...riverIds,...lakeIds],drawn=[...layered,...areaIds],other=drawn.length?[['!',['in',['get','gaugeId'],['literal',drawn]]]]:[];
  map.setFilter('watch-gauges',['all',['has','gaugeIcon'],...(weatherNumbers?[['!',['has','gaugeQuiet']]]:[]),...other]);
  map.setFilter('watch-gauges-quiet',['all',['has','gaugeQuiet'],...other]);
  // Measured wind is the subject of its view, so area names step aside for it. Their outlines stay.
  map.setFilter('command-area-cards',stationDiscs?['boolean',false]:['!',['in',['get','key'],['literal',layered]]]);
 }
 /** Weather and gauge cards compete for the same ground: gauges without news become dots, and a
  *  selected alert keeps only its outline, while a weather question the person asked is open. */
 function weatherFocus(on){
  if(on===weatherNumbers)return;weatherNumbers=on;
  showGauges();
  if(!dimmed)map.setLayoutProperty('watch-gauges-quiet','visibility',on?'visible':'none');
  else dimmed.push(()=>map.setLayoutProperty('watch-gauges-quiet','visibility',weatherNumbers?'visible':'none'));
  map.setPaintProperty('watch-polygons','fill-opacity',on?['case',['==',['get','kind'],'alert'],0,.13]:.13);
 }
 const gaugeImages=new Map();
 const records=['command-area-cards','command-river-cards','command-river-cards-small','command-river-dots','command-creek-cards','command-creek-dots','command-creek-names','command-creek-amounts','command-creek-fill','watch-power-lines','watch-power-lines-off','watch-gauges','watch-gauges-quiet','command-gust-dots','command-gust-labels','command-weather-bubbles','watch-reports','watch-state-roads','watch-points','watch-facilities','watch-road-blocks','watch-lines','watch-detours','watch-nws-corridors','watch-nws-corridor-labels','watch-polygons','watch-burn-outlines','watch-burn-fill','watch-city-names'];
 const recordAt=point=>{const hits=map.queryRenderedFeatures(point,{layers:records}),line=hits.find(h=>h.layer.id.startsWith('watch-power-lines')),top=hits[0],hit=(line&&['watch-polygons','watch-burn-fill'].includes(top?.layer.id)?line:top);return hit&&{...hit.properties,...(['watch-polygons','watch-burn-fill'].includes(hit.layer.id)?{backdrop:true}:{})};};
 let destroyed=false,overhead=false,pendingBounds=null;
 const images=new Map();
 const weatherBefore=addWeatherShelf(map,aboveWater(style.layers));
 const withoutRepaint=keepGround(map,['command-snow-points','command-gust-points']);
 let radarLayer;
 let cloudTopLayer;
 let cloudMetadata;
 let windTrails;
 function forecastWind(field,options){
  if(field&&!windTrails)windTrails=createWatchWindTrails(map);
  windTrails?.set(field,options);
 }
 /** Forecast wind moving under the measured numbers, which stay clear of the lines. */
 function windFlow(field){
  forecastWind(field,{dense:true,avoid:()=>map.queryRenderedFeatures({layers:['command-weather-bubbles']}).filter(f=>f.properties.size).map(f=>{
   const {x,y}=map.project(f.geometry.coordinates);return {x,y,r:f.properties.size/2+3};
  })});
 }
 const inspection=installCloudTopInspection({map,Popup:ml.Popup,recordAt,onSelect,onInspect,getSurface:()=>cloudTopLayer,getMetadata:()=>cloudMetadata});
 function radar(samples,minDbz,options){
  if(!samples?.length){
   if(map.getLayer('watch-hanford-radar'))map.removeLayer('watch-hanford-radar');
   radarLayer=null;
   return;
  }
  if(!map.getLayer('watch-hanford-radar')){
   radarLayer=createHanfordRadarLayer(ml.MercatorCoordinate);
   map.addLayer(radarLayer,'watch-lines');
  }
  radarLayer.setSamples(samples,minDbz,options);
 }
 function volumeDisplay(id,cloud=false){
  let layer,onDrawFailure;
  return function display(volume,minDbz,onFailure,options){
  if(!volume){if(map.getLayer(id))map.removeLayer(id);layer=onDrawFailure=null;return;}
  if(onFailure)onDrawFailure=onFailure;
  if(!layer){
   const candidate=createHanfordVolumeLayer(ml.MercatorCoordinate,{cloud});
   const draw=candidate.render.bind(candidate);let failed=false;
   candidate.render=(gl,args)=>{
    if(failed)return;
    try{draw(gl,args);}catch{
     failed=true;
     queueMicrotask(()=>{
      if(destroyed||layer!==candidate)return;
      const notify=onDrawFailure;display(null);notify?.();
     });
    }
   };
   try{map.addLayer(candidate,'watch-lines');layer=candidate;}
   catch(error){if(map.getLayer(id))map.removeLayer(id);throw error;}
  }
  layer.setVolume(volume,minDbz,options);
  };
 }
 const radarVolume=volumeDisplay('watch-hanford-volume');
 const forecastClouds=volumeDisplay('watch-forecast-cloud-volume',true);
 function cloudTops(vertices,options={}){
  inspection.clear();cloudMetadata=vertices?.length?options:null;
  const id='watch-goes-cloud-tops';
  if(!vertices?.length){
   if(map.getLayer(id))map.removeLayer(id);
   cloudTopLayer=null;
   return;
  }
  if(!map.getLayer(id)){
   const candidate=createCloudTopLayer(ml.MercatorCoordinate),draw=candidate.render.bind(candidate);let failed=false;
   candidate.render=(gl,args)=>{
    if(failed)return;
    try{draw(gl,args);}catch{
     failed=true;
     queueMicrotask(()=>{
      if(destroyed||cloudTopLayer!==candidate)return;
      const notify=cloudMetadata?.onFailure;cloudTops(null);notify?.();
     });
    }
   };
   const before=map.getLayer('watch-hanford-radar')?'watch-hanford-radar':map.getLayer('watch-hanford-volume')?'watch-hanford-volume':'watch-lines';
   try{map.addLayer(candidate,before);cloudTopLayer=candidate;}
   catch(error){if(map.getLayer(id))map.removeLayer(id);throw error;}
  }
  return cloudTopLayer.setSurface(vertices,options);
 }
 function setImage(id,image,paint){
  if(destroyed)return Promise.resolve(false);
  if(!images.has(id))images.set(id,createWeatherRaster(map,id,{before:()=>weatherLayerBefore(map,id,weatherBefore)}));
  return images.get(id).set(image,paint);
 }
 /** Playing layers: rain, gusts, forecast snow and radar. `strength` is the opacity at a zoom, for the gliding picture. */
 const glides=new Map();
 const glide=(id,image,appearance,options)=>{
  if(destroyed)return Promise.resolve(false);
  if(!glides.has(id))glides.set(id,createWeatherGlide(map,id,{MercatorCoordinate:ml.MercatorCoordinate,before:()=>weatherLayerBefore(map,id,weatherBefore)}));
  return glides.get(id).set(image,appearance,options);
 };
 wideReference(map,{fonts,before:WEATHER_FLOOR,isDestroyed:()=>destroyed});
 /** A local image and, when it has one, the wide image that continues it. */
 const setPair=async(id,image,appearance,options={},wide=appearance)=>{
  const {durationMs}=options;
  return (await Promise.all([glide(`${id}-wide`,image?.wide??null,wide,{durationMs}),glide(id,image,appearance,options)])).every(Boolean);
 };
 const fit=(bounds,animate,padding,flat=false)=>{
  const {width,height}=container.getBoundingClientRect();
  if(!width||!height){pendingBounds={bounds,padding,flat};return;}
  pendingBounds=null;
  // Straight down, so the open place sits exactly in the room its card leaves.
  if(flat){
   const room={...padding},spare=[['left','right',width],['top','bottom',height]];
   for(const [a,b,size] of spare)if(room[a]+room[b]>size-80){const by=Math.max(0,size-80)/(room[a]+room[b]);room[a]*=by;room[b]*=by;}
   map.fitBounds([[bounds[0],bounds[1]],[bounds[2],bounds[3]]],{padding:room,pitch:0,bearing:0,maxZoom:12.5,duration:animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches?850:0});
   return;
  }
  fitWatchBounds(map,bounds,{width,height,padding,room:bounds[2]-bounds[0]>15?0:overhead?32:96,pitch:overhead||bounds[2]-bounds[0]>15?0:50,animate,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});
 };
 const observer=new ResizeObserver(()=>{map.resize();if(creekCards.length)placeAreas();placeCreeks();if(riverIds.length||quieted)riverZooms();if(pendingBounds)fit(pendingBounds.bounds,false,pendingBounds.padding,pendingBounds.flat);});observer.observe(container);
 map.on('moveend',()=>onCamera({center:map.getCenter().toArray(),zoom:map.getZoom(),pitch:map.getPitch(),bearing:map.getBearing()}));
 return {set(data){
  if(destroyed)return;inspection.clear();
  const features=data.features.map(feature=>{
   const display=feature.properties?.gaugeDisplay;if(!display)return feature;
   const id='gauge-'+display.id,signature=JSON.stringify(display);
   if(gaugeImages.get(id)!==signature){const image=gaugeIcon(display);if(map.hasImage(id))map.updateImage(id,image);else map.addImage(id,image,{pixelRatio:2});gaugeImages.set(id,signature);}
   return {...feature,properties:{...feature.properties,gaugeIcon:id,...(quietGauge(feature.properties)?{gaugeQuiet:true}:{})}};
  });
  map.getSource('watch-records').setData({...data,features});
  // An area's label steps aside for a closure or chain sign it would cover.
  const signs=features.filter(f=>f.properties?.kind==='state-road'&&f.geometry.type==='Point');
  if(JSON.stringify(signs)!==JSON.stringify(roadSigns)){roadSigns=signs;placeAreas();}
 },
 /** @param {import("../../command/src/module-contracts.ts").Bounds} bounds @param {boolean} [animate] @param {number | {top:number,bottom:number,left:number,right:number}} [padding] */
 focus(bounds,animate=true,padding,{flat=false}={}){if(destroyed)return;map.resize();fit(bounds,animate,padding,flat);},overhead(value){overhead=value;map.easeTo({pitch:overhead?0:50,duration:matchMedia('(prefers-reduced-motion: reduce)').matches?0:400});},
  restore(view,animate=false){if(!destroyed&&view){map.resize();animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches?map.flyTo({...view,duration:850}):map.jumpTo(view);}},resize(){if(!destroyed)map.resize();},
  watershed(feature){map.getSource('watch-basin').setData(feature||empty);},radar,radarVolume,forecastClouds,forecastWind,windFlow,cloudTops,
  viewBounds(){const b=map.getBounds();return [b.getWest(),b.getSouth(),b.getEast(),b.getNorth()];},
  /** True while pictures can glide from one time to the next. */
  glides(){return !destroyed&&![...glides.values()].some(g=>g.broken);},
  /** Finish any move in hand, so a pause rests on a published time. */
  settleWeather(){for(const g of glides.values())g.settle();},
  /** What the open layer shows at a point, for the cursor. */
  weatherReading(read,onReading){if(!destroyed)inspection.weather(read,onReading);},
  regionalRadar(image,options){return glide('watch-regional-radar',image,{paint:{'raster-opacity':.65},strength:()=>.65},options);},
  context({key,counties,cities,burnScars,floodZones=null,satelliteWater=null,floodAreas=null,powerNetwork=null}){
   if(destroyed||key===contextKey&&counties===countiesRef)return;
   contextKey=key;countiesRef=counties;
   map.getSource('watch-counties').setData(counties?.length?{type:'FeatureCollection',features:counties}:empty);
   map.getSource('watch-cities').setData(cities||empty);
   map.getSource('watch-burn-scars').setData(burnScars||empty);
   map.getSource('watch-flood-zones').setData(floodZones||empty);
   map.getSource('watch-satellite-water').setData(satelliteWater||empty);
   map.getSource('watch-flood-areas').setData(floodAreas||empty);
   map.getSource('watch-power-network').setData(powerNetwork||empty);
  },
  // Stronger when far out: from there the rain is the subject, not something to read streets through.
  rain(image,options){return setPair('watch-basin-rain',image,{paint:{'raster-opacity':['interpolate',['linear'],['zoom'],4.5,.9,7,.82]},strength:zoom=>.9-.08*Math.min(1,Math.max(0,(zoom-4.5)/2.5))},options);},
  gust(image,options){return setPair('command-gust',image,{paint:{'raster-opacity':.42,'raster-resampling':'nearest'},strength:()=>.42},options,{paint:{'raster-opacity':.42},strength:()=>.42});},
  snowCover(image){return setImage('command-snow-cover',image,{'raster-opacity':['interpolate',['linear'],['zoom'],9,.7,11,.25,12,0],'raster-resampling':'nearest'});},
  snowfall(image,options){return setPair('command-snowfall',image,{paint:{'raster-opacity':.65,'raster-resampling':'nearest'},strength:()=>.65},options);},
  highlightTriggers(features){map.getSource('command-triggers').setData({type:'FeatureCollection',features});},
  snowPoints(features){map.getSource('command-snow-points').setData({type:'FeatureCollection',features});},
  weatherFocus,creeks,rivers,areas,spotlight,
  /** `steady` keeps the places already labelled ahead of the others while a forecast plays, so labels do not swap from one
   *  time to the next. Otherwise the highest number wins where two would overlap. */
  gustPoints(features,{steady=false}={}){
   const discs=features.some(f=>f.properties?.station);if(discs!==stationDiscs){stationDiscs=discs;showGauges();}
   const held=steady?new Set(map.queryRenderedFeatures({layers:['command-weather-bubbles']}).map(f=>f.properties.place)):null;
   map.getSource('command-gust-points').setData({type:'FeatureCollection',features:features.map(f=>{
   const p=f.properties;if(!p?.bubble)return f;
   const id=`bubble-${p.color}-${p.unit}-${p.label}-${p.place??''}-${p.size??''}`;
   if(!map.hasImage(id))withoutRepaint(()=>map.addImage(id,weatherBubble(p),{pixelRatio:2}));
   return {...f,properties:{...p,bubbleIcon:id,rank:(held?.has(p.place)?-1000:0)-(p.value??0)}};
  })});},
  cloud(image){setImage('watch-goes-clouds',image,{'raster-opacity':.63,'raster-contrast':.48});},
  destroy(){if(destroyed)return;destroyed=true;unwatchTiles();observer.disconnect();inspection.destroy();windTrails?.destroy();for(const image of [...images.values(),...glides.values()])image.destroy();map.remove();}};
}

/** Coast, borders and city names for continental views. The county basemap has none, and weather out there needs a "where".
 *  Loaded the first time someone zooms out that far; gone again by the time regional detail takes over. */
function wideReference(map,{fonts,before,isDestroyed}){
 let asked=false;
 const add=async()=>{
  if(asked||map.getZoom()>5.5)return;asked=true;
  try{
   const [r,{WIDE_CITIES}]=await Promise.all([fetch(new URL('../data/wide-backdrop.json',import.meta.url),{credentials:'omit',signal:AbortSignal.timeout(20000)}),import('./wide-cities.js')]);
   if(!r.ok)throw Error('Wide backdrop unavailable');
   const doc=await r.json();if(isDestroyed())return;
   const lines=(kind,list)=>list.map(coordinates=>({type:'Feature',properties:{kind},geometry:{type:'LineString',coordinates}}));
   const fade=(from,to)=>['interpolate',['linear'],['zoom'],5,from,6.5,to];
   // Under every weather picture, whichever loads first: the sea shading must never dim a storm offshore.
   // Darken the sea rather than tint the land: each land ring is a hole in one large water shape.
   const [w,s,e,n]=doc.bounds,sea=[[[w,s],[e,s],[e,n],[w,n],[w,s]],...doc.land];
   map.addSource('watch-wide',{type:'geojson',data:{type:'FeatureCollection',features:[{type:'Feature',properties:{kind:'sea'},geometry:{type:'Polygon',coordinates:sea}},
    ...lines('coast',doc.land),...lines('country',doc.countries),...lines('state',doc.states)]}});
   map.addSource('watch-wide-cities',{type:'geojson',data:{type:'FeatureCollection',features:WIDE_CITIES.map(([name,lon,lat],rank)=>({type:'Feature',properties:{name,rank},geometry:{type:'Point',coordinates:[lon,lat]}}))}});
   map.addLayer({id:'watch-wide-sea',type:'fill',source:'watch-wide',maxzoom:6.5,filter:['==',['get','kind'],'sea'],paint:{'fill-color':'#0d2a3a','fill-antialias':false,'fill-opacity':fade(.75,0)}},before);
   map.addLayer({id:'watch-wide-lines',type:'line',source:'watch-wide',maxzoom:6.5,filter:['!=',['get','kind'],'sea'],paint:{'line-color':['match',['get','kind'],'state','#8b9da6','#d7dfe0'],
    'line-width':['match',['get','kind'],'state',.7,1.1],'line-opacity':fade(.75,0)}},'watch-lines');
   map.addLayer({id:'watch-wide-city-names',type:'symbol',source:'watch-wide-cities',maxzoom:5.5,layout:{'text-field':['get','name'],'text-size':12,'symbol-sort-key':['get','rank'],...(fonts?{'text-font':fonts}:{})},
    paint:{'text-color':'#eef5f2','text-halo-color':'#172126','text-halo-width':1.6}},'command-weather-bubbles'); // under the bubbles, which are placed first
  }catch(error){console.warn('Wide view reference',error.message);} // weather still draws
 };
 map.on('zoom',add);add();
}
