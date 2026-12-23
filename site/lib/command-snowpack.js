import { SNOW_SITES } from './command-snow.js';

/** Daily NOAA SNODAS snowpack prepared by scripts/collect-snodas.py. Modeled estimate, not a measurement or runoff forecast. */
export const SNOWPACK_SOURCE = 'https://nsidc.org/data/g02158';
/** A day is valid at 06:00 UTC and replaced about 32 hours later, so anything older missed an update. */
export const SNOWPACK_STALE_MS = 48 * 3600000;
const root = new URL('../data/snodas/', import.meta.url);
const IMAGE = /^(?:change|water)-\d{8}-[a-f0-9]{16}\.png$/;
const LAKES = { MIL: 'Millerton Lake', PNF: 'Pine Flat Lake' };
/** Around both mapped watersheds: west, south, east, north. */
export const SNOWPACK_VIEW = [-119.74, 36.59, -118.33, 37.74];
const day = 24 * 3600000;
const acreFeet = value => Math.round(value / 100) * 100;
const signed = value => (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toLocaleString('en-US');
const options = signal => ({ signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000), credentials: 'omit', cache: 'no-store' });
const bands = value => Array.isArray(value) && value.length > 0 && value.every(b => typeof b.label === 'string' && /^#[\da-f]{6}$/i.test(b.color));
const totals = value => value === null || Number.isFinite(value?.waterAcreFeet) && value.waterAcreFeet >= 0 &&
  Number.isFinite(value.meanWaterInches) && Number.isFinite(value.snowCoveredPercent) &&
  (value.changeAcreFeet === null || Number.isFinite(value.changeAcreFeet));

/** @param {any} data @param {number} [now] Validated snapshot; days are oldest first. */
export function parseSnowpack(data, now = Date.now()) {
  if (data?.schemaVersion !== 1 || !Array.isArray(data.bounds) || data.bounds.length !== 4 || !data.bounds.every(Number.isFinite) ||
      !bands(data.legend?.change) || !bands(data.legend?.water) || !Array.isArray(data.days)) throw Error('Invalid snowpack snapshot');
  const days = data.days.map(entry => ({ ...entry, valid: Date.parse(entry.valid) }))
    .filter(entry => Number.isFinite(entry.valid) && entry.valid <= now && now - entry.valid < 9 * day &&
      IMAGE.test(entry.water) && (entry.change === null || IMAGE.test(entry.change)) &&
      Object.keys(LAKES).every(basin => totals(entry.basins?.[basin])))
    .sort((a, b) => a.valid - b.valid);
  if (!days.length) throw Error('No recent snowpack day');
  const [west, south, east, north] = data.bounds;
  return { days, legend: data.legend, coordinates: [[west, north], [east, north], [east, south], [west, south]],
    stale: now - days.at(-1).valid > SNOWPACK_STALE_MS };
}

/** @param {AbortSignal} [signal] @param {typeof fetch} [fetchImpl] Null when the collector has not published yet. */
export async function loadSnowpack(signal, fetchImpl = fetch) {
  const response = await fetchImpl(new URL('latest.json', root), options(signal));
  if (response.status === 404) return null;
  if (!response.ok) throw Error(`Snowpack HTTP ${response.status}`);
  return parseSnowpack(await response.json());
}

/** @param {string} file @param {number[][]} coordinates @param {AbortSignal} [signal] */
export async function loadSnowpackImage(file, coordinates, signal) {
  const response = await fetch(new URL(file, root), options(signal));
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw Error('Snowpack image unavailable');
  return { blob: await response.blob(), coordinates };
}

/** Map labels: the whole-watershed total, drawn at the existing upper-watershed sample point. */
export function snowpackPoints(entry, view) {
  return SNOW_SITES.map(site => {
    const total = entry.basins[site.basin], value = view === 'change' ? total?.changeAcreFeet : total?.waterAcreFeet;
    const text = !Number.isFinite(value) ? 'Unavailable' : view === 'change'
      ? `${signed(acreFeet(value))} ac-ft snow water` : `${acreFeet(value).toLocaleString('en-US')} ac-ft snow water`;
    return { type: 'Feature', geometry: { type: 'Point', coordinates: site.coordinates }, properties: { label: `${site.name}\n${text}` } };
  });
}

/** Both totals as text, because gauges and map tools can cover the map labels. */
export function snowpackSummary(entry, view) {
  return snowpackPoints(entry, view).map(point => point.properties.label.replace('\n', ' ').replace(' snow water', '')).join(' · ');
}

/** One evidence row for a river concern below this watershed's reservoir. */
export function snowpackEvidence(snapshot, basin, now = Date.now()) {
  if (!snapshot || !LAKES[basin]) return null;
  const latest = snapshot.days.at(-1), total = latest.basins[basin];
  const change = total?.changeAcreFeet;
  return {
    label: `Snow water above ${LAKES[basin]}`,
    value: total ? acreFeet(total.waterAcreFeet) : null,
    units: 'acre-feet',
    time: latest.valid,
    quality: [now - latest.valid > SNOWPACK_STALE_MS ? 'Old estimate' : 'NOAA modeled estimate',
      ...(Number.isFinite(change) ? [`${signed(acreFeet(change))} acre-feet in 24 h`] : []),
      ...(total ? [`snow on ${total.snowCoveredPercent}% of the watershed`] : ['no complete total'])].join(' · '),
    source: SNOWPACK_SOURCE,
    points: snapshot.days.filter(entry => entry.basins[basin]).map(entry => ({ time: entry.valid, value: acreFeet(entry.basins[basin].waterAcreFeet) })),
  };
}
