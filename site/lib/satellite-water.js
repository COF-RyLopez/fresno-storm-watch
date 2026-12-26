/** Water seen by Sentinel-1 radar outside its usual places: the latest pass pair and a replay of Tulare Lake's 2023 return.
 * Prepared by scripts/collect-satellite-water.py and scripts/build-satellite-water-replay.py from Copernicus Global Flood
 * Monitoring. It is a look back at two moments, not live tracking, a depth or a forecast, and bare smooth fields can look like water. */
export const SATELLITE_WATER_SOURCE = 'https://global-flood.emergency.copernicus.eu/';
/** The valley is seen every six days, so older than this means a visit was missed. */
export const SATELLITE_WATER_STALE_MS = 7 * 24 * 3600000;
const VISIT_MS = 6 * 24 * 3600000;
/** @typedef {[number, number, number, number]} View */
/** Three counties' valley floor: west, south, east, north. @type {View} */
export const SATELLITE_WATER_VIEW = [-120.95, 35.78, -118.75, 37.2];
/** The lakebed the 2023 replay is about. @type {View} */
export const TULARE_LAKE_VIEW = [-120.05, 35.85, -119.45, 36.25];
export const SATELLITE_WATER_KINDS = {
  new: { label: 'Newly seen water', color: '#35c9ff', fill: 0.55 },
  before: { label: 'Also flagged weeks earlier: standing water or bare field', color: '#9fb4bd', fill: 0.25 },
};
const latestRoot = new URL('../data/satellite-water/', import.meta.url);
const replayRoot = new URL('../data/satellite-water-2023/', import.meta.url);
const COUNTIES = ['Fresno', 'Kings', 'Tulare'];
const DAY_FILE = /^2023-\d{2}-\d{2}\.json$/;
const total = acres => COUNTIES.reduce((sum, name) => sum + acres[name], 0);
const round = value => (value < 100 ? Math.round(value / 10) * 10 : Math.round(value / 100) * 100).toLocaleString('en-US');
const clock = (ms, year) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric',
  ...(year ? { year: 'numeric' } : {}), hour: 'numeric', minute: '2-digit' }).format(ms);
const countsValid = acres => COUNTIES.every(name => Number.isFinite(acres?.[name]) && acres[name] >= 0);

async function read(url, { signal, fetchImpl = fetch } = {}) {
  const timeout = AbortSignal.timeout(30000);
  const response = await fetchImpl(url, { credentials: 'omit', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (response.status === 404) return null;
  if (!response.ok) throw Error(`Satellite water HTTP ${response.status}`);
  return response.json();
}

/** @param {any} data One prepared pass pair, checked and styled for either map. */
export function parseSatelliteWater(data) {
  const passes = Array.isArray(data?.passes) ? data.passes.map(Date.parse) : [];
  if (data?.schemaVersion !== 1 || passes.length !== 2 || !passes.every(Number.isFinite) || passes[1] <= passes[0] ||
      !countsValid(data.acres?.new) || !countsValid(data.acres?.before) || !Array.isArray(data.features) ||
      !Array.isArray(data.passAcres) || data.passAcres.length !== 2 || !data.passAcres.every(Number.isFinite)) throw Error('Invalid satellite water file');
  const features = data.features.map((f, i) => {
    const kind = SATELLITE_WATER_KINDS[f?.properties?.kind];
    if (!kind || f.geometry?.type !== 'Polygon') throw Error('Invalid satellite water shape');
    return { type: 'Feature', id: `satellite-water:${i}`, geometry: f.geometry,
      properties: { kind: 'satellite-water', color: kind.color, fill: kind.fill, name: kind.label } };
  });
  const [low, high] = [...data.passAcres].sort((a, b) => a - b);
  return { type: 'FeatureCollection', features, passes, acres: data.acres, notJudgedPercent: data.notJudgedPercent ?? null,
    minAcres: data.minAcres, passesDisagree: high > 0 && low / high < 0.5 };
}

/** Null when no pass pair has been published yet. */
export async function loadSatelliteWater(options) {
  const data = await read(new URL('latest.json', latestRoot), options);
  return data && parseSatelliteWater(data);
}

/** The 2023 dates in order, each with the state's own acreage for the closest week. */
export async function loadSatelliteReplay(options) {
  const data = await read(new URL('index.json', replayRoot), options);
  if (data?.schemaVersion !== 1 || !Array.isArray(data.days) || !data.days.length || !data.days.every(d => DAY_FILE.test(d.file) &&
      countsValid(d.acres?.new) && Number.isFinite(d.dwr?.acres))) throw Error('Invalid 2023 satellite replay');
  return data.days;
}

/** @param {{file:string}} day One entry from loadSatelliteReplay. */
export async function loadSatelliteReplayDay(day, options = undefined) {
  const data = await read(new URL(day.file, replayRoot), options);
  if (!data) throw Error('This 2023 date is missing');
  return parseSatelliteWater(data);
}

/** Short stamp for the map caption. The image times always travel with the picture. */
export function satelliteWaterCaption(water, replay = false) {
  return `Satellite water ${replay ? '2023 replay ' : ''}· ${clock(water.passes[1], replay)}`;
}

/** Sentences for the key, most important first. @param {any} water @param {any} [day] replay entry @param {number} [now] */
export function satelliteWaterNotes(water, day = null, now = Date.now()) {
  const { acres, passes } = water;
  const notes = [`${round(total(acres.new))} acres newly seen: ${COUNTIES.map(name => `${name} ${round(acres.new[name])}`).join(', ')}. ` +
    `Radar passes ${clock(passes[0], !!day)} and ${clock(passes[1], !!day)}.`];
  if (day) notes.push(`The state mapped about ${round(day.dwr.acres)} acres around Tulare Lake for the week ending ${day.dwr.weekEnding}, from optical images. ` +
    'It also counts shallow water and ponds that are normally wet, so its number is higher.');
  else {
    if (now - passes[1] > SATELLITE_WATER_STALE_MS) notes.push('Old picture: a newer pass was expected and has not been published.');
    else {
      const next = passes.map(ms => ms + VISIT_MS);
      if (next[1] > now) notes.push(`Next valley passes expected ${clock(next[0], false)} and ${clock(next[1], false)}, with maps some hours later.`);
    }
    if (water.passesDisagree) notes.push('The two passes disagree widely, so wind, frost or wet ground may be confusing the radar. Treat this pair with extra care.');
  }
  notes.push(`Drawn only where both passes agree, in patches of ${water.minAcres} acres or more.` +
    (water.notJudgedPercent === null ? '' : ` Radar cannot judge ${water.notJudgedPercent}% of the area shown, including hills, many city blocks and orchards.`) +
    ' A blank area is not proof of dry ground, and a bare smooth field can look like water. Not a depth, a forecast or live tracking.');
  return notes;
}
