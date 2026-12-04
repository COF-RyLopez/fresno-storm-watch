import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {sandbagConcerns,cameraConcerns,loadFloodZones,floodZoneSummary,femaClass,FEMA_ZONES_URL,FRESNO_BOUNDS,SANDBAG_COLORS,CAMERA_STALE_MS} from '../site/lib/command-reference.js';
import {createModuleLoader} from '../command/src/module-loader.ts';

const json=async name=>JSON.parse(await readFile(new URL(`../site/data/${name}`,import.meta.url),'utf8'));
const sandbags=await json('county-sandbags-latest.json');
const watchlist=await json('camera-watchlist.json');

test('sandbag sites become reference records, never attention items, with stock unconfirmed', () => {
  const now=Date.parse(sandbags.lastSuccess)+60_000;
  const rows=sandbagConcerns(sandbags,now),[all,...sites]=rows;
  assert.equal(all.id,'sandbags');assert.equal(sites.length,sandbags.rows.length);
  assert(rows.every(r=>r.review===false&&r.group===3&&r.kind==='sandbag'));
  assert(rows.every(r=>/unconfirmed/.test(r.quality)));
  // Inactive sites are listed, not drawn on the overview; address-only sites carry a map gap, never an inferred point.
  const inactive=sandbags.rows.filter(r=>r.state==='inactive'&&r.geometry).map(r=>r.key);
  assert(all.features.every(f=>!inactive.includes(f.id)));
  assert(all.features.every(f=>f.properties.color!==SANDBAG_COLORS.inactive&&f.geometry.type==='Point'));
  for(const r of sites){
    const source=sandbags.rows.find(s=>s.key===r.id);
    if(source.geometry)assert.deepEqual(r.features[0].geometry.coordinates,[source.geometry.x,source.geometry.y]);
    else {assert.equal(r.features.length,0);assert.match(r.mapGap,/No location is inferred/);}
  }
  // Calendar dates stored at UTC midnight stay on their own day.
  const auberry=sites.find(r=>r.name.startsWith('AUBERRY YARD'));
  assert.match(auberry.details.join(' '),/edited Sep 10, 2019/);
  assert.match(auberry.details.join(' '),/7:00 AM–3:00 PM/);
});

test('an overdue or failed sandbag collection says so', () => {
  const later=Date.parse(sandbags.lastSuccess)+2*3600_000;
  assert.match(sandbagConcerns(sandbags,later)[0].quality,/Collection overdue/);
  const failed={...sandbags,error:'County sandbag HTTP 500',generatedAt:new Date(later).toISOString(),lastAttempt:new Date(later).toISOString()};
  const [all]=sandbagConcerns(failed,later+1000);
  assert.match(all.quality,/Collection failed/);assert.match(all.details.join(' '),/HTTP 500/);
  assert.throws(()=>sandbagConcerns({...sandbags,schemaVersion:2}),/Invalid county sandbag snapshot/);
});

const site=watchlist.cameras[0];
const record=(extra={})=>({cctv:{index:site.index,location:{district:'6',locationName:site.sourceName,longitude:String(site.longitude),latitude:String(site.latitude),county:site.county,route:site.route},inService:'true',
  recordTimestamp:{recordEpoch:'1700000000'},imageData:{static:{currentImageUpdateFrequency:'2',currentImageURL:'https://cwwp2.dot.ca.gov/data/d6/cctv/image/mad41atave9/mad41atave9.jpg'},streamingVideoURL:'https://wzmedia.dot.ca.gov/D6/41_Ave_9.stream/playlist.m3u8'},...extra}});

test('cameras: usable only with a current catalog; media withheld otherwise', () => {
  const now=Date.parse('2026-11-28T20:00:00Z');
  const [all,first,...rest]=cameraConcerns(watchlist,{data:[record()],checkedAt:now},null,now+1000);
  assert.equal(all.id,'cameras');assert.equal(all.features.length,watchlist.cameras.length);
  assert.equal(first.id,site.id);assert.equal(first.camera.usable,true);
  assert.match(first.camera.imageUrl,/^https:\/\/cwwp2\.dot\.ca\.gov\//);assert.match(first.camera.videoUrl,/playlist\.m3u8$/);
  assert.equal(first.camera.intervalMs,120_000);assert.equal(first.timeLabel,'Catalog checked (not the image time)');assert.equal(first.time,now);
  // Cameras missing from the catalog stay on the map, unusable, with no media.
  assert(rest.every(r=>r.camera.usable===false&&r.camera.imageUrl===null&&r.features.length===1));
  assert.match(all.change,/1 of 8 cameras usable/);
  // A stale catalog or a failed check withholds media.
  const stale=cameraConcerns(watchlist,{data:[record()],checkedAt:now},null,now+CAMERA_STALE_MS+1)[1];
  assert.equal(stale.camera.usable,false);assert.equal(stale.camera.imageUrl,null);assert.match(stale.change,/overdue/);
  const failed=cameraConcerns(watchlist,{data:[record()],checkedAt:now},'Caltrans HTTP 503',now+1000);
  assert(failed.slice(1).every(r=>r.camera.usable===false&&r.change==='Catalog check failed'));
  assert.match(failed[0].quality,/HTTP 503/);
  // Before any catalog, every camera waits.
  assert(cameraConcerns(watchlist,null,null).slice(1).every(r=>!r.camera.usable&&r.camera.videoUrl===null));
  assert(cameraConcerns(watchlist,null,null).every(r=>r.review===false&&r.group===3));
  assert.throws(()=>cameraConcerns({},null,null),/unexpected format/);
});

test('cameras: a placeholder image at the last visual check is not usable', () => {
  const now=Date.parse('2026-11-28T20:00:00Z');
  const list={...watchlist,cameras:[{...site,imageReview:{...site.imageReview,needsReview:true,checked:'2026-11-01'}}]};
  const [,c]=cameraConcerns(list,{data:[record()],checkedAt:now},null,now);
  assert.equal(c.camera.usable,false);assert.match(c.change,/placeholder/);assert.match(c.details.join(' '),/Temporarily Unavailable/);
});

const zone=(i,p)=>({type:'Feature',geometry:{type:'Polygon',coordinates:[[[-119.8,36.7],[-119.79,36.7],[-119.79,36.71],[-119.8,36.7]]]},properties:{FLD_AR_ID:'06019C_'+i,DFIRM_ID:'06019C',...p}});

test('FEMA zones load in pages, classed and clipped to the county box', async () => {
  const calls=[];
  const pages=[
    {type:'FeatureCollection',features:[zone(1,{FLD_ZONE:'AE',SFHA_TF:'T'}),zone(2,{FLD_ZONE:'X',ZONE_SUBTY:'0.2 PCT ANNUAL CHANCE FLOOD HAZARD',SFHA_TF:'F'})],properties:{exceededTransferLimit:true}},
    {type:'FeatureCollection',features:[zone(3,{FLD_ZONE:'D',SFHA_TF:'F'}),{type:'Feature',geometry:{type:'Point',coordinates:[0,0]},properties:{}}]},
  ];
  const fetchImpl=async url=>{calls.push(new URL(url));return {ok:true,json:async()=>pages[calls.length-1]};};
  const fc=await loadFloodZones({fetchImpl,pageSize:2,now:()=>42});
  assert.equal(calls.length,2);
  assert.equal(calls[0].origin+calls[0].pathname,FEMA_ZONES_URL+'/query');
  assert.equal(calls[0].searchParams.get('geometry'),FRESNO_BOUNDS.join(','));
  assert.equal(calls[0].searchParams.get('f'),'geojson');
  assert.match(calls[0].searchParams.get('where'),/SFHA_TF = 'T'/);
  assert.equal(calls[1].searchParams.get('resultOffset'),'2');
  assert.equal(fc.features.length,3);assert.equal(fc.checked,42);assert.equal(fc.limited,false);
  assert.deepEqual(fc.features.map(f=>f.properties.zone),['sfha','moderate','undetermined']);
  assert(fc.features.every(f=>f.properties.kind==='flood-zone'&&f.properties.color&&f.id.startsWith('fema:')));
  assert.deepEqual(floodZoneSummary(fc),{sfha:1,moderate:1,undetermined:1});
});

test('FEMA zones: errors are explicit and a runaway service is capped as incomplete', async () => {
  await assert.rejects(loadFloodZones({fetchImpl:async()=>({ok:false,status:502})}),/HTTP 502/);
  await assert.rejects(loadFloodZones({fetchImpl:async()=>({ok:true,json:async()=>({error:{code:400,message:'Invalid query'}})})}),/Invalid query/);
  await assert.rejects(loadFloodZones({fetchImpl:async()=>({ok:true,json:async()=>({})})}),/unexpected format/);
  let n=0;
  const fc=await loadFloodZones({maxPages:3,fetchImpl:async()=>({ok:true,json:async()=>({features:[zone(++n,{SFHA_TF:'T',FLD_ZONE:'A'})],exceededTransferLimit:true})})});
  assert.equal(n,3);assert.equal(fc.limited,true);
  assert.equal(femaClass({SFHA_TF:'T',FLD_ZONE:'D'}),'sfha');
});

test('Command loads the reference module through the allow-list', async () => {
  const root=new URL('../site/',import.meta.url);
  const loaded=await createModuleLoader(root)('command-reference');
  for(const name of ['loadFloodZones','floodZoneSummary','cameraImageFreshness','createCameraVideo'])assert.equal(typeof loaded[name],'function');
});

import {loadDwrFloodFight,dwrConcerns} from '../site/lib/command-reference.js';
const dwrCatalog=await json('dwr-flood-fight.json');
const counties=await json('counties.geojson');
const fresno=counties.features.find(c=>c.properties.GEOID==='06019');
const supplyFeature=(id,extra={})=>({attributes:{Location:'Fresno Yard '+id,Location_ID:' '+id+' ',Type:'Warehouse',Region:'South',County:'Fresno',Address:'1 Main',City:'Fresno',Inspection_Date:Date.parse('2026-01-15T00:00:00Z'),Burlap_Sandbags__ea_:1200,Plastic_Sandbags__ea_:0,Plastic__rolls_:null,Super_Sack__ea_:40,...extra},geometry:{x:-119.78,y:36.74}});

test('DWR supplies and Fresno offices load from the catalog services, in WGS84', async () => {
  const calls=[];
  const fetchImpl=async url=>{const u=new URL(url);calls.push(u);
    const body=u.href.startsWith(dwrCatalog.layers.find(l=>l.key==='supplies').url)
      ?{spatialReference:{wkid:4326},features:[supplyFeature('A1'),supplyFeature('B2',{Inspection_Date:null})]}
      :{spatialReference:{wkid:4326},features:[{attributes:{OBJECTID:7,DWR_Office:'South Central Region Office',Comments:'Fresno'},geometry:{x:-119.75,y:36.8}},
        {attributes:{OBJECTID:8,DWR_Office:'Outside office'},geometry:{x:-121.5,y:38.5}}]};
    return {ok:true,json:async()=>body};};
  const data=await loadDwrFloodFight({catalog:dwrCatalog,county:fresno,fetchImpl});
  assert.equal(calls.length,2);
  assert(calls.every(u=>u.searchParams.get('outSR')==='4326'&&u.searchParams.get('f')==='json'));
  assert.equal(calls[0].searchParams.get('where'),"County = 'Fresno'");
  assert.equal(data.supplies.length,2);assert.equal(data.offices.length,1);
  const now=Date.parse('2026-11-29T12:00:00Z');
  const [all,...rows]=dwrConcerns(data,{catalog:dwrCatalog,checked:now,now});
  assert.equal(all.id,'dwr-flood-fight');assert.equal(all.features.length,3);
  assert(rows.concat(all).every(r=>r.review===false&&r.group===3));
  const a1=rows.find(r=>r.id==='dwr-supply:A1');
  assert.match(a1.change,/days old/);assert.match(a1.quality,/not confirmed availability/);
  const text=a1.details.join(' ');
  assert.match(text,/Burlap Sandbags \(ea\): 1,200/);assert.match(text,/Super Sack \(ea\): 40/);
  assert.doesNotMatch(text,/Plastic \(rolls\)/);assert.match(text,/Jan 15, 2026/);
  assert.match(rows.find(r=>r.id==='dwr-supply:B2').change,/Inspection date unknown/);
  assert.equal(rows.find(r=>r.kind==='dwr-office').name,'South Central Region Office');
});

test('DWR: errors are explicit and retained sites say so', async () => {
  const bad=body=>({fetchImpl:async()=>({ok:true,json:async()=>body}),catalog:dwrCatalog});
  await assert.rejects(loadDwrFloodFight(bad({error:{message:'Token required'}})),/Token required/);
  await assert.rejects(loadDwrFloodFight(bad({features:[],exceededTransferLimit:true})),/partial/);
  await assert.rejects(loadDwrFloodFight(bad({spatialReference:{wkid:3857},features:[supplyFeature('A')]})),/WGS84/);
  await assert.rejects(loadDwrFloodFight({catalog:{...dwrCatalog,countyGeoid:'06001'}}),/catalog invalid/);
  await assert.rejects(loadDwrFloodFight(bad({features:[supplyFeature('A',{County:'Kings'})]})),/Fresno attribution/);
  const none=dwrConcerns(null,{catalog:dwrCatalog,checked:null,error:'DWR service HTTP 503'});
  assert.equal(none.length,1);assert.match(none[0].quality,/HTTP 503/);assert.match(none[0].change,/failed/);
});

test('utility network reference becomes map features, greys overdue sources, keeps SCE dashed', async () => {
  const {loadPowerNetwork,POWER_NETWORK_COLORS}=await import('../site/lib/command-reference.js');
  const text=await readFile(new URL('../site/data/power-network.json',import.meta.url),'utf8'),raw=JSON.parse(text);
  const fetchImpl=async()=>({ok:true,json:async()=>JSON.parse(text)});
  const fresh=Math.max(...raw.sources.map(s=>Date.parse(s.lastSuccess)).filter(Number.isFinite))+60_000;
  const net=await loadPowerNetwork({fetchImpl,now:fresh});
  const total=raw.sources.reduce((n,s)=>n+s.features.length,0);
  assert.equal(net.collection.features.length,total);
  const subs=net.collection.features.filter(f=>f.properties.kind==='power-substation');
  assert(subs.length&&subs.every(f=>f.geometry.type==='Point'));
  assert(net.collection.features.filter(f=>f.properties.kind==='power-line').every(f=>f.geometry.type==='MultiLineString'));
  assert(net.collection.features.every(f=>f.properties.dashed===(f.properties.utility==='SCE')));
  const old=await loadPowerNetwork({fetchImpl,now:fresh+400*86400000});
  assert(old.problems.length&&old.collection.features.every(f=>f.properties.color===POWER_NETWORK_COLORS.stale));
  await assert.rejects(loadPowerNetwork({fetchImpl:async()=>({ok:false,status:503})}),/HTTP 503/);
});

test('power area review counts footprints only for active published areas and never guesses a circuit', async () => {
  const {powerAreaReview}=await import('../site/lib/command-reference.js');
  const rings=[[[-119.8,36.7],[-119.79,36.7],[-119.79,36.71],[-119.8,36.71],[-119.8,36.7]]];
  const row={status:'active',utility:'PG&E',kind:'pge-outage',geometries:[{rings}]};
  let asked=null;
  const read=async polygons=>{asked=polygons;return {index:{release:'2026-10-01.0'},scope:'Whole selected utility area',
    rows:[{height:6,addresses:['1 Main St'],label:'1 Main St'},{height:null,addresses:[],label:'Address not matched'}]};};
  const r=await powerAreaReview(row,{read});
  assert.equal(asked.length,1);
  assert.deepEqual({count:r.buildings.count,withHeight:r.buildings.withHeight,addressed:r.buildings.addressed},{count:2,withHeight:1,addressed:1});
  assert.match(r.reason,/unverified/);assert.equal(r.circuit,null);
  const point=await powerAreaReview({...row,geometries:[{x:-119.8,y:36.7}]},{read:()=>assert.fail('no read for point-only rows')});
  assert.equal(point.buildings,null);assert.match(point.reason,/point only/);
  const restored=await powerAreaReview({...row,status:'restored'},{read:()=>assert.fail('no read for restored rows')});
  assert.equal(restored.buildings,null);
  const snapshot=JSON.parse(await readFile(new URL('../site/data/power-network.json',import.meta.url),'utf8'));
  const unmatched=await powerAreaReview({...row,geometries:[]},{network:{snapshot},read});
  assert.equal(unmatched.circuit.state,'unverified');assert.deepEqual(unmatched.circuit.circuits,[]);
});

test('waterway connections are reference records anchored to existing reservoir and gauge points, never inferred routes', async () => {
  const {waterwayConcerns,WATERWAY_COLOR}=await import('../site/lib/command-reference.js');
  const [register,reservoirs,gauges]=await Promise.all(['irrigation-sources.json','reservoir-watchlist.json','river-watchlist.json'].map(json));
  const rows=waterwayConcerns(register,[...reservoirs.stations,...gauges.stations]),[all,...links]=rows;
  assert.equal(all.id,'waterway-connections');assert.equal(links.length,register.connections.length);
  assert(rows.every(r=>r.review===false&&r.group===3));
  assert(links.every(r=>r.features.length===1&&r.features[0].geometry.type==='Point'&&r.features[0].properties.color===WATERWAY_COLOR));
  assert(links.every(r=>/not an exact intake or modeled route/.test(r.details.join(' '))&&r.links.length>0));
  assert.equal(all.features.length,3); // Millerton, Pine Flat and the Mendota gauge, each once
  const missing=waterwayConcerns(register,reservoirs.stations).filter(r=>r.id.startsWith('waterway:')&&!r.features.length);
  assert(missing.length&&missing.every(r=>/No location is inferred/.test(r.mapGap)));
  assert.throws(()=>waterwayConcerns({version:2},[]),/invalid/);
});

test('planning questions are reference records with their owner, never attention items', async () => {
  const {planningQuestionConcerns}=await import('../site/lib/command-reference.js');
  const data=await json('planning/questions.json');
  const [all,...rows]=planningQuestionConcerns(data);
  assert.equal(all.id,'planning-questions');assert.equal(rows.length,data.questions.length);
  assert([all,...rows].every(r=>r.review===false&&r.group===3&&r.kind==='planning-question'));
  assert(rows.every(r=>r.details.some(d=>d.startsWith('Answer from: '))));
  // Sandbag gaps come first, by parcels; pockets with an outline draw it as a polygon.
  assert(rows[0].id.startsWith('question:sandbags:'));
  const pocket=data.questions.find(q=>q.geometry),row=rows.find(r=>r.id==='question:'+pocket.id);
  assert(row.features.some(f=>f.geometry.type==='Polygon'));
  assert.throws(()=>planningQuestionConcerns({schemaVersion:2}));
});

test('snow fleet: overview with readiness and repair priority, units as records; stale greys, stopped hides, missing says so', async () => {
  const {fleetConcerns}=await import('../site/lib/command-reference.js');
  const sample=await json('snow-fleet/sample.json'),now=Date.parse(sample.generatedAt)+60_000;
  const [all,...units]=fleetConcerns(sample,{now});
  assert.equal(all.id,'snow-fleet');assert.equal(units.length,sample.vehicles.length);
  assert([all,...units].every(r=>r.review===false&&r.group===3));
  assert.match(all.quality,/SAMPLE/);assert.match(all.change,/available/);
  assert(units.every(u=>u.features.length||/No location is inferred/.test(u.mapGap)));
  const live={...sample,sample:false};
  const stale=fleetConcerns(live,{now:Date.parse(sample.generatedAt)+3*3600_000});
  assert(stale.slice(1).flatMap(u=>u.features).filter(f=>f.geometry.type==='Point').every(f=>f.properties.color==='#7d8790'));
  const stopped=fleetConcerns(live,{now:Date.parse(sample.generatedAt)+30*3600_000});
  assert.equal(stopped.length,1);assert.match(stopped[0].change,/stopped/);
  const missing=fleetConcerns(null);
  assert.equal(missing.length,1);assert.match(missing[0].change,/not connected/);assert.doesNotMatch(missing[0].change,/\b0 available/);
});

test('county sites near a selected line: straight-line distance to every part, nearest first, private records only', async () => {
  const {nearbySites,networkLineConcern,mileLabel,NEARBY_MILES}=await import('../site/lib/command-reference.js');
  const site=(id,kind,lon,lat,extra={})=>({id,kind,name:id,private:true,features:lat===null?[]:[{geometry:{type:'Point',coordinates:[lon,lat]}}],...extra});
  const sites=[site('far','pump',-119.70,36.75),site('near','pump',-119.80,36.75),site('nearer','pump',-119.809,36.75),
    site('hall','asset',-119.81,36.80),site('nowhere','asset',0,null),site('public','pump',-119.81,36.75,{private:false}),site('queue','drainage-review',-119.81,36.75)];
  // Two published parts: the second part is what makes "hall" near.
  const parts=[{type:'LineString',coordinates:[[-119.81,36.74],[-119.81,36.76]]},{paths:[[[-119.82,36.80],[-119.81,36.801]]]}];
  const r=nearbySites(parts,sites,{miles:1});
  assert.deepEqual(r.pump.rows.map(x=>x.id),['nearer','near']);
  assert.equal(r.pump.loaded,3);
  assert.deepEqual(r.asset.rows.map(x=>x.id),['hall']);
  assert.equal(r.unknown,1);
  assert.equal(nearbySites(parts,sites,{miles:1,limit:1}).pump.total,2);
  assert.equal(nearbySites([],sites).pump.rows.length,0);
  assert.equal(mileLabel(50),'<0.1 mi');
  assert.deepEqual(NEARBY_MILES,[0.5,1,2,5]);
  const network={generatedAt:'2026-12-01T00:00:00Z',collection:{features:[
    {geometry:{type:'MultiLineString',coordinates:[[[-119.8,36.7],[-119.7,36.7]]]},properties:{id:'pge-1',name:'PG&E circuit · X',kind:'power-line',color:'#b48ce8'}},
    {geometry:{type:'Point',coordinates:[-119.8,36.7]},properties:{id:'sub-1',kind:'power-substation'}}]}};
  const c=networkLineConcern(network,'pge-1');
  assert.equal(c.id,'power-line:pge-1');
  assert.equal(c.kind,'power-line');
  assert.equal(c.networkGeometry.type,'MultiLineString');
  assert.equal(networkLineConcern(network,'sub-1'),null);
});

test('Waze: unverified reports as records; flooding and heavy unusual traffic ask for review; missing feed says so', async () => {
  const {wazeConcerns}=await import('../site/lib/command-reference.js');
  const {collectWaze}=await import('../scripts/collect-waze.mjs');
  const {fresnoCounty}=await import('../scripts/lib/snapshot-io.mjs');
  const feed=JSON.parse(await readFile(new URL('./fixtures/waze-feed.json',import.meta.url),'utf8'));
  const now=Date.parse('2026-11-01T18:00:00Z');
  const snap=await collectWaze({url:'https://example.invalid/feed',county:await fresnoCounty(),fetchImpl:async()=>new Response(JSON.stringify(feed)),now});
  const [all,...rows]=wazeConcerns(snap,{now:now+60_000});
  assert.equal(all.id,'waze');assert.equal(rows.length,snap.alerts.length+snap.irregularities.length);
  assert([all,...rows].every(r=>r.group===3&&r.kind==='waze'&&r.links.some(l=>l.url==='https://www.waze.com')));
  assert(rows.every(r=>r.details.some(d=>/Data provided by Waze App/.test(d))&&/Unverified Waze/.test(r.quality)));
  const flood=rows.filter(r=>/Flooding/.test(r.change));
  assert(flood.length&&flood.every(r=>r.review===true));
  assert(rows.filter(r=>/Road closed|Hazard on road/.test(r.change)).every(r=>r.review===false));
  assert.equal(all.review,true);assert.match(all.change,/flooding · \d+ road closed · \d+ hazards · \d+ unusual traffic/);
  assert.equal(all.features.length,rows.length);
  assert(rows.flatMap(r=>r.features).every(f=>f.properties.color!=='#7d8790'));
  // Overdue: still listed, greyed, and the overview says so.
  const old=wazeConcerns(snap,{now:now+3600_000});
  assert(old.slice(1).flatMap(r=>r.features).every(f=>f.properties.color==='#7d8790'));assert.match(old[0].change,/overdue/);
  // Failed check keeps the last snapshot, marked as retained.
  const kept=wazeConcerns(snap,{now:now+60_000,error:'Waze snapshot HTTP 500'});
  assert.equal(kept.length,rows.length+1);assert.match(kept[0].quality,/retained/);
  const missing=wazeConcerns(null);
  assert.equal(missing.length,1);assert.equal(missing[0].review,false);assert.match(missing[0].change,/not published/);
  assert.throws(()=>wazeConcerns({schemaVersion:2}));
});
