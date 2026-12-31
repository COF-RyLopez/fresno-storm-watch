/** Homes by census block, for the "who is in this area" line (docs/who-affected.md). The 2020 count does not change, so this runs by hand:
 *  node scripts/build-homes.mjs */
import {writeFile} from 'node:fs/promises';

const LAYER='https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/2',COUNTY="STATE='06' AND COUNTY='019'";
/** Fresno County in the 2020 Census (table H1). A file that does not add up to it is refused. */
const TOTAL=338441,BLOCKS=16854;
const query=new URL(LAYER+'/query');
query.search=new URLSearchParams({where:COUNTY,outFields:'INTPTLON,INTPTLAT,HU100',returnGeometry:'false',resultRecordCount:'100000',f:'json'});
const response=await fetch(query,{signal:AbortSignal.timeout(60_000)});
if(!response.ok)throw Error(`Census HTTP ${response.status}`);
const {features,exceededTransferLimit}=await response.json();
if(exceededTransferLimit||features?.length!==BLOCKS)throw Error(`Census returned ${features?.length} blocks, not ${BLOCKS}`);
const blocks=features.map(f=>[Number(f.attributes.INTPTLON),Number(f.attributes.INTPTLAT),f.attributes.HU100]).filter(b=>b[2]>0)
 .map(([x,y,homes])=>[Math.round(x*1e4)/1e4,Math.round(y*1e4)/1e4,homes]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
const total=blocks.reduce((sum,b)=>sum+b[2],0);
if(total!==TOTAL)throw Error(`Census blocks add up to ${total} homes, not ${TOTAL}`);
await writeFile(new URL('../site/data/homes.json',import.meta.url),JSON.stringify({schemaVersion:1,year:2020,source:LAYER,county:'06019',homes:total,blocks})+'\n');
console.log(`${blocks.length} blocks, ${total} homes`);
