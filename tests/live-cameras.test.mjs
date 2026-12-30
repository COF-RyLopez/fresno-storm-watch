import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cameraConcerns,loadRidgeCameras,roadCameraName,facing,CAMERA_STALE_MS,RIDGE_STALE_MS} from '../site/lib/live-cameras.js';

const json=async name=>JSON.parse(await readFile(new URL('../site/data/'+name,import.meta.url),'utf8'));
const watchlist=await json('camera-watchlist.json'),now=Date.parse('2026-12-30T14:20:00Z');
const road=(index,sourceName,lon,lat,extra={})=>({cctv:{index,location:{district:'6',locationName:sourceName,longitude:String(lon),latitude:String(lat),county:'Fresno',route:'I-5'},inService:'true',
  recordTimestamp:{recordEpoch:'1700000000'},imageData:{static:{currentImageUpdateFrequency:'1',currentImageURL:`https://cwwp2.dot.ca.gov/data/d6/cctv/image/c${index}/c${index}.jpg`},streamingVideoURL:'https://wzmedia.dot.ca.gov/D6/a.stream/playlist.m3u8'},...extra}});
const panoche=road('10','FRE-5-N/O PANOCHE ROAD',-120.630048,36.648405);
const streams=watchlist.ridge.sites.flatMap(s=>s.cameras.map(c=>c.stream));
const ridge=(change={},extra={})=>({checkedAt:now,editedAt:now-60_000,features:streams.map(s=>({attributes:{imageURL:`https://cameras.alertcalifornia.org/public-camera-data/${s}/latest-frame.jpg`,isActive:'active',isOnline:'online',positionPan:90,...change[s]}})),...extra});
const run=(sources,at=now)=>{const rows=cameraConcerns(watchlist,sources,at);return {parent:rows[0],rows:rows.slice(1),get:id=>rows.find(r=>r.id===id)};};

test('road camera names read as plain English',()=>{
  assert.equal(roadCameraName('FRE-41-AT TULARE AVE','SR-41'),'SR-41 at Tulare Ave');
  assert.equal(roadCameraName('FRE-5-AT RTE 33 ','I-5'),'I-5 at Route 33');
  assert.equal(roadCameraName('FRE-198-AT RTE 5','SR-198'),'SR-198 at I-5');
  assert.equal(roadCameraName('FRE-180-JEO 1ST ST','SR-180'),'SR-180 just east of 1st St');
  assert.equal(roadCameraName('FRE-41-AT RTE 99 IC','SR-41'),'SR-41 at Route 99 interchange');
});
test('direction comes from the reported pan, and a camera that reports none gets none',()=>{
  assert.equal(facing(113),'southeast');assert.equal(facing(354.7),'north');assert.equal(facing(-90),'west');
  for(const none of [0,null,undefined,NaN])assert.equal(facing(none),null);
});
test('every Fresno County highway camera joins the checked eight; one misfiled from Tulare does not',()=>{
  const {get,parent}=run({catalog:{data:[panoche,road('85','TUL-99-JNO RTE 198',-119.40925,36.32909),panoche],checkedAt:now}});
  assert.equal(get('caltrans-d6-85'),undefined);
  // The publisher listed 10 twice, so which one is real is unknown.
  assert.equal(get('caltrans-d6-10').cameras[0].usable,false);
  const once=run({catalog:{data:[panoche],checkedAt:now}}).get('caltrans-d6-10');
  assert.equal(once.name,'I-5 north of Panoche Road');assert.equal(once.cameras[0].usable,true);assert.match(once.cameras[0].videoUrl,/m3u8$/);
  assert.match(parent.quality,/highway cameras in service/);
});
test('a failed, old or missing highway list withholds pictures and says why',()=>{
  const catalog={data:[panoche],checkedAt:now};
  for(const r of [run({catalog,catalogError:'Caltrans HTTP 503'}),run({catalog},now+CAMERA_STALE_MS+1),run({})]){
    const roads=r.rows.filter(c=>c.id.startsWith('caltrans'));
    assert(roads.length>=8&&roads.every(c=>!c.cameras[0].usable&&!c.cameras[0].imageUrl&&!c.cameras[0].videoUrl&&c.cameras[0].status));
  }
  assert.match(run({catalog,catalogError:'x'}).parent.quality,/could not be checked/);
});
test('ridge cameras: online says where it faces, offline says the picture is old, unknown never says online',()=>{
  const list=ridge({'Axis-FenceMeadowLookout1':{isOnline:'offline'}}),fence=run({ridge:list}).get('ridge:fencemeadowlookout');
  assert.equal(fence.change,'1 of 2 online');assert.match(fence.cameras[0].status,/^Offline\. Old picture/);assert.equal(fence.cameras[1].status,'Online, facing east');
  assert.equal(fence.features[0].properties.kind,'camera');
  for(const sources of [{},{ridge:list,ridgeError:'HTTP 500'},{ridge:ridge({},{editedAt:now-RIDGE_STALE_MS-1})}])
    assert(run(sources).rows.filter(c=>c.id.startsWith('ridge:')).every(c=>c.change==='Not known if online'&&c.cameras.every(x=>!/^Online|^Offline/.test(x.status))));
  assert.deepEqual(run({ridge:list}).parent.cameraPlaces['burn-scar-basin-2024'].map(c=>c.id),['Axis-DelilahLookout1','Axis-DelilahLookout2','Axis-FenceMeadowLookout1']);
  assert.throws(()=>run({ridge:{checkedAt:now,editedAt:now}}),/unexpected format/);
});
test('every place names real cameras and a real creek, river or burn scar',async()=>{
  const {cameraPlaces}=run({catalog:{data:[panoche,road('95','FRE-5-S/O RTE 198',-120.215415,36.209442),road('109','FRE-198-AT RTE 5',-120.24457,36.25428)],checkedAt:now},ridge:ridge()}).parent;
  const rivers=(await json('river-areas.json')).areas.map(a=>'river:'+a.id),scars=(await json('burn-scars.json')).scars.map(s=>s.id);
  for(const [place,ids] of Object.entries(watchlist.places)){
    assert(rivers.includes(place)||scars.includes(place),place);
    assert.deepEqual(cameraPlaces[place].map(c=>c.id),ids,place);
  }
});
test('the ridge list asks only for our sites and keeps the publisher edit time',async()=>{
  const asked=[],reply=body=>async url=>{asked.push(String(url));return new Response(JSON.stringify(String(url).includes('/query?')?body:{editingInfo:{dataLastEditDate:123}}));};
  const got=await loadRidgeCameras(watchlist,reply({features:ridge().features}));
  assert.equal(got.editedAt,123);assert.match(decodeURIComponent(asked[0]),/siteId\+IN\+\('bearclover'/);
  await assert.rejects(loadRidgeCameras(watchlist,reply({error:{code:400}})),/unavailable/);
  await assert.rejects(loadRidgeCameras(watchlist,async()=>new Response('',{status:503})),/503/);
});
