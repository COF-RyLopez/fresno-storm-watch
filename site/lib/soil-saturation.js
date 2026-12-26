/** How full of water the ground is, and where forecast rain would fall on ground that is already wet. Prepared by
 * scripts/collect-soil-saturation.py from NOAA's National Water Model and the NWS rainfall forecast. A model estimate of the
 * top 16 inches, not a sensor reading, and the flag is a reason to look closer, not a flood forecast. */
import { shortTime } from './weather-answers.js';
export const SOIL_SOURCE = 'https://water.noaa.gov/about/nwm';
/** Command's six towns, the valley floor and the foothills: west, south, east, north. @type {[number, number, number, number]} */
export const SOIL_VIEW = [-120.95, 35.9, -118.4, 37.55];
/** The model updates hourly and the site several times an hour, so older than this means updates have stopped. */
export const SOIL_STALE_MS = 12 * 3600000;
const HOUR = 3600000, DAY = 24 * HOUR, MAX_AGE = 3 * DAY;
const root = new URL('../data/soil-saturation/', import.meta.url);
const IMAGE = /^(?:wetness|flag)-\d{10}-[a-f0-9]{16}\.png$/;
export const SOIL_RANKS = ['drier than 3 of 4 past winter days', 'drier than half of past winter days', 'wetter than half of past winter days',
  'wetter than 3 of 4 past winter days', 'wetter than 9 of 10 past winter days'];
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short' });
const percent = value => Number.isFinite(value) && value >= 0 && value <= 100;
const bands = value => Array.isArray(value) && value.length > 0 && value.every(b => typeof b.label === 'string' && /^#[\da-f]{6}$/i.test(b.color));
const share = value => value > 0 && value < 1 ? 'under 1%' : `${Math.round(value)}%`;
const options = signal => ({ signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000), credentials: 'omit', cache: 'no-store' });

function parseFlag(flag, now) {
  if (!flag) return null;
  const [start, end, issued] = [flag.start, flag.end, flag.issued].map(Date.parse), first = flag.first === null ? null : Date.parse(flag.first);
  if (!IMAGE.test(flag.file) || ![start, end, issued].every(Number.isFinite) || Number.isNaN(first) || end <= start || !percent(flag.countyPercent) ||
      !percent(flag.heavyPercent) || !Number.isFinite(flag.mostRain)) throw Error('Invalid wet-ground flag');
  // A forecast that has run out, or that stopped updating, is not an answer about the days ahead.
  return end <= now || now - issued > 24 * HOUR ? null : { ...flag, start, end, issued, first };
}

/** @param {any} data @param {number} [now] Validated snapshot, days oldest first. */
export function parseSoil(data, now = Date.now()) {
  const valid = Date.parse(data?.valid);
  if (data?.schemaVersion !== 1 || !Array.isArray(data.bounds) || data.bounds.length !== 4 || !data.bounds.every(Number.isFinite) ||
      !bands(data.legend?.wetness) || !bands(data.legend?.flag) || !Array.isArray(data.days) || !Array.isArray(data.places)) throw Error('Invalid ground saturation file');
  if (!Number.isFinite(valid) || valid > now + HOUR || now - valid > MAX_AGE) throw Error('No recent ground saturation estimate');
  const days = data.days.map(d => ({ ...d, valid: Date.parse(d.valid) })).sort((a, b) => a.valid - b.valid);
  if (!days.every(d => Number.isFinite(d.valid) && IMAGE.test(d.file) && percent(d.wetPercent) && typeof d.forecast === 'boolean') ||
      !days.some(d => d.valid === valid && !d.forecast)) throw Error('Invalid ground saturation day');
  const places = data.places.map(p => {
    const series = p.series.map(s => ({ ...s, time: Date.parse(s.time) }));
    if (typeof p.name !== 'string' || p.coordinates?.length !== 2 || !series.every(s => Number.isFinite(s.time) && percent(s.full))) throw Error('Invalid ground saturation place');
    return { ...p, series };
  });
  const [west, south, east, north] = data.bounds;
  return { valid, days, places, legend: data.legend, flag: parseFlag(data.flag, now), stale: now - valid > SOIL_STALE_MS,
    coordinates: [[west, north], [east, north], [east, south], [west, south]] };
}

/** Null when the collector has not published yet. @param {AbortSignal} [signal] @param {typeof fetch} [fetchImpl] */
export async function loadSoil(signal, fetchImpl = fetch) {
  const response = await fetchImpl(new URL('latest.json', root), options(signal));
  if (response.status === 404) return null;
  if (!response.ok) throw Error(`Ground saturation HTTP ${response.status}`);
  return parseSoil(await response.json());
}

/** @param {string} file @param {number[][]} coordinates @param {AbortSignal} [signal] */
export async function loadSoilImage(file, coordinates, signal) {
  const response = await fetch(new URL(file, root), options(signal));
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw Error('Ground saturation picture unavailable');
  return { blob: await response.blob(), coordinates };
}

const at = (place, time) => place.series.find(s => s.time === time);
/** Change over the seven days before `time`, in percentage points; null when either end is missing. */
export function weekChange(place, time) {
  const now = at(place, time), before = at(place, time - 7 * DAY);
  return now && before ? now.full - before.full : null;
}
const changeText = change => change === null ? '' : change === 0 ? 'same as a week before' : `${change > 0 ? 'up' : 'down'} ${Math.abs(change)} point${Math.abs(change) === 1 ? '' : 's'} in a week`;

/** Map labels for one day of the wetness view. */
export function soilPoints(snapshot, day) {
  return snapshot.places.map(place => {
    const value = at(place, day.valid);
    return { type: 'Feature', geometry: { type: 'Point', coordinates: place.coordinates },
      properties: { label: `${place.name}\n${value ? `${value.full}% full` : 'No estimate'}` } };
  });
}

/** Map labels for the rain view: the most forecast rain in any 24 hours. */
export function soilFlagPoints(snapshot) {
  return snapshot.places.map(place => ({ type: 'Feature', geometry: { type: 'Point', coordinates: place.coordinates },
    properties: { label: `${place.name}\n${Number.isFinite(place.rain) ? `${place.rain.toFixed(1)} in rain` : 'No forecast'}` } }));
}

/** One line per town for Details: where it stands against its own past winters, the past week, and the days ahead. */
export function soilTrends(snapshot, now = Date.now()) {
  return snapshot.places.map(place => {
    const current = at(place, snapshot.valid), ahead = place.series.filter(s => s.forecast && s.time > snapshot.valid);
    if (!current) return `${place.name}: no estimate.`;
    const parts = [`${current.full}% full`, SOIL_RANKS[place.rank] ?? 'no winter comparison', changeText(weekChange(place, snapshot.valid))].filter(Boolean);
    const peak = ahead.length ? ahead.reduce((a, b) => b.full > a.full ? b : a) : null;
    if (peak) parts.push(peak.full > current.full ? `forecast to reach ${peak.full}% by ${shortTime(peak.time, now)}` : `not forecast to get wetter by ${shortTime(ahead.at(-1).time, now)}`);
    return `${place.name}: ${parts.join(', ')}.`;
  });
}

/** Kept short: seven cards share a desktop row, and a cut-off headline loses the day.
 * The card: heavy rain on wet ground first, then ground forecast to soak, then how it stands now. Never "safe". */
export function soilAnswer(snapshot, now = Date.now()) {
  if (!snapshot || snapshot.stale) return { state: 'gap', headline: 'Not available', detail: 'No recent estimate', at: null };
  const wet = snapshot.days.find(d => d.valid === snapshot.valid && !d.forecast).wetPercent, flag = snapshot.flag;
  const soaked = soakingAhead(snapshot, now), marked = flag?.first != null;
  // Whichever covers more of the county: a small corner must not hide the whole valley filling up, or the other way round.
  if (marked && flag.countyPercent >= (soaked?.wetPercent ?? 0)) return { state: 'expected', headline: 'Rain on wet soil', detail: `${share(flag.countyPercent)} of county, ${weekday.format(Math.max(flag.first, now))}`, at: flag.first };
  if (soaked) return { state: 'expected', headline: `Very wet ${weekday.format(soaked.valid)}`, detail: `${share(soaked.wetPercent)} of county`, at: soaked.valid };
  return { state: 'none', headline: wet >= 50 ? 'Very wet' : wet >= 10 ? 'Wet in places' : 'Not very wet',
    detail: `Very wet: ${share(wet)} of county`, at: null };
}

/** The first forecast day that at least doubles the very wet part of the county to a quarter of it or more; null when none does. */
export function soakingAhead(snapshot, now = Date.now()) {
  const wet = snapshot.days.find(d => d.valid === snapshot.valid && !d.forecast).wetPercent;
  return snapshot.days.find(d => d.forecast && d.valid > now && d.wetPercent >= 25 && d.wetPercent >= 2 * wet) ?? null;
}

/** One line for the strip in the rain view. */
export function soilFlagSummary(flag, now = Date.now()) {
  const until = shortTime(flag.end, now);
  return flag.countyPercent > 0 ? `Rain on wet ground · ${share(flag.countyPercent)} of county by ${until}` : `No heavy rain on wet ground by ${until}`;
}
