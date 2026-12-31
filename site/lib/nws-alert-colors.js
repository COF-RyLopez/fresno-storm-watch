/** The color NWS gives each alert on its own map, from the table on weather.gov/help-map (page dated March 10, 2025, read
 *  2026-12-31). They are names, not a scale: Flood Warning is lime green. So they only mark an alert's name, for matching with
 *  weather.gov or an NWS briefing, and never color Command's map. docs/nws-colors.md */
const COLORS=Object.freeze({
 'tsunami warning':'#fd6347','tornado warning':'#ff0000','extreme wind warning':'#ff8c00','severe thunderstorm warning':'#ffa500',
 'flash flood warning':'#8b0000','flash flood statement':'#8b0000','severe weather statement':'#00ffff','shelter in place warning':'#fa8072',
 'evacuation immediate':'#7fff00','civil danger warning':'#ffb6c1','nuclear power plant warning':'#4b0082','radiological hazard warning':'#4b0082',
 'hazardous materials warning':'#4b0082','fire warning':'#a0522d','civil emergency message':'#ffb6c1','law enforcement warning':'#c0c0c0',
 'storm surge warning':'#b524f7','hurricane force wind warning':'#cd5c5c','hurricane warning':'#dc143c','typhoon warning':'#dc143c',
 'special marine warning':'#ffa500','blizzard warning':'#ff4500','snow squall warning':'#c71585','ice storm warning':'#8b008b',
 'heavy freezing spray warning':'#00bfff','winter storm warning':'#ff69b4','lake effect snow warning':'#008b8b','dust storm warning':'#ffe4c4',
 'blowing dust warning':'#ffe4c4','high wind warning':'#daa520','tropical storm warning':'#b22222','storm warning':'#9400d3',
 'tsunami advisory':'#d2691e','tsunami watch':'#ff00ff','avalanche warning':'#1e90ff','earthquake warning':'#8b4513','volcano warning':'#2f4f4f',
 'ashfall warning':'#a9a9a9','flood warning':'#00ff00','coastal flood warning':'#228b22','lakeshore flood warning':'#228b22',
 'ashfall advisory':'#696969','high surf warning':'#228b22','extreme heat warning':'#c71585','tornado watch':'#ffff00',
 'severe thunderstorm watch':'#db7093','flash flood watch':'#2e8b57','gale warning':'#dda0dd','flood statement':'#00ff00',
 'extreme cold warning':'#0000ff','freeze warning':'#483d8b','red flag warning':'#ff1493','storm surge watch':'#db7ff7','hurricane watch':'#ff00ff',
 'hurricane force wind watch':'#9932cc','typhoon watch':'#ff00ff','tropical storm watch':'#f08080','storm watch':'#ffe4b5',
 'tropical cyclone local statement':'#ffe4b5','winter weather advisory':'#7b68ee','avalanche advisory':'#cd853f','cold weather advisory':'#afeeee',
 'heat advisory':'#ff7f50','flood advisory':'#00ff7f','coastal flood advisory':'#7cfc00','lakeshore flood advisory':'#7cfc00',
 'high surf advisory':'#ba55d3','dense fog advisory':'#708090','dense smoke advisory':'#f0e68c','small craft advisory':'#d8bfd8',
 'brisk wind advisory':'#d8bfd8','hazardous seas warning':'#d8bfd8','dust advisory':'#bdb76b','blowing dust advisory':'#bdb76b',
 'lake wind advisory':'#d2b48c','wind advisory':'#d2b48c','frost advisory':'#6495ed','freezing fog advisory':'#008080',
 'freezing spray advisory':'#00bfff','low water advisory':'#a52a2a','local area emergency':'#c0c0c0','winter storm watch':'#4682b4',
 'rip current statement':'#40e0d0','beach hazards statement':'#40e0d0','gale watch':'#ffc0cb','avalanche watch':'#f4a460',
 'hazardous seas watch':'#483d8b','heavy freezing spray watch':'#bc8f8f','flood watch':'#2e8b57','coastal flood watch':'#66cdaa',
 'lakeshore flood watch':'#66cdaa','high wind watch':'#b8860b','extreme heat watch':'#800000','extreme cold watch':'#5f9ea0','freeze watch':'#00ffff',
 'fire weather watch':'#ffdead','extreme fire danger':'#e9967a','911 telephone outage':'#c0c0c0','coastal flood statement':'#6b8e23',
 'lakeshore flood statement':'#6b8e23','special weather statement':'#ffe4b5','marine weather statement':'#ffdab9','air quality alert':'#808080',
 'air stagnation advisory':'#808080','hazardous weather outlook':'#eee8aa','hydrologic outlook':'#90ee90','short term forecast':'#98fb98',
 'administrative message':'#c0c0c0',
});
/** @param {unknown} name @returns {string|null} null for a name NWS does not list: no swatch, never a guessed one. */
export const nwsAlertColor=name=>{const key=String(name??'').trim().toLowerCase();return Object.hasOwn(COLORS,key)?COLORS[key]:null;};
