/**
 * Forecast archive and scoring helpers. Pure functions: no network, no files.
 * Records are one JSON object per line (NDJSON), grouped by kind and UTC month.
 * Kinds: 'river' (CNRFC stage/flow forecast via NWPS), 'rain-point' (NWS grid / HRRR / GFS rain at the
 * comparison points), 'cnrfc-qpf' (CNRFC point or basin QPF text products, 6-hour inches).
 */

const HOUR = 3_600_000;
/** Rain-point periods kept: those ending within 72 hours of the issue time. */
const RAIN_HORIZON = 72 * HOUR;

/** CNRFC products and rows kept: Fresno airport point QPF and the basins of the Tulare and San Joaquin groups. */
export const CNRFC_PRODUCTS = [
  { product: 'QPSRSA', keep: { ids: new Set(['FAT']) } },
  { product: 'HD0RSA', keep: { sections: new Set(['Tulare', 'San Joaquin']) } }
];

/** @param {object} record @returns {string} Stable identity used to skip repeats. */
export function recordKey(record) {
  if (record.kind === 'river') return `river|${record.id}|${record.issued}`;
  // Rain points: at most one issue per source and point in each 6-hour UTC block (HRRR and NWS update hourly).
  if (record.kind === 'rain-point') return `rain-point|${record.point}|${record.source}|${Math.floor(record.issued / (6 * HOUR))}`;
  if (record.kind === 'cnrfc-qpf') return `cnrfc-qpf|${record.product}|${record.id}|${record.issued}`;
  throw new Error(`Unknown archive record kind: ${record.kind}`);
}

/** @param {object} record @returns {string} Archive file path relative to the archive root, by issue month (UTC). */
export function recordPath(record) {
  return `${record.kind}/${new Date(record.issued).toISOString().slice(0, 7)}.ndjson`;
}

/**
 * @param {object} stageflow NWPS /gauges/{id}/stageflow response
 * @param {string} id NWSLI gauge id
 * @param {number} fetched epoch ms
 * @returns {object|null} One river record, or null when the gauge publishes no forecast.
 */
export function riverForecastRecord(stageflow, id, fetched) {
  const f = stageflow?.forecast;
  const issued = Date.parse(f?.issuedTime ?? '');
  if (!f || !Array.isArray(f.data) || !f.data.length || !Number.isFinite(issued) || issued < Date.UTC(2000, 0, 1)) return null;
  const points = f.data.map(p => [Date.parse(p.validTime), num(p.primary), num(p.secondary)]).filter(p => Number.isFinite(p[0]));
  if (!points.length) return null;
  return { kind: 'river', id, issued, fetched, source: `https://api.water.noaa.gov/nwps/v1/gauges/${id.toLowerCase()}/stageflow`,
    primary: { name: f.primaryName || '', units: f.primaryUnits || '' }, secondary: { name: f.secondaryName || '', units: f.secondaryUnits || '' },
    points };
}

/**
 * @param {object} snapshot comparison-latest.json (schema version 1)
 * @returns {object[]} One record per point and source that has rain periods and an issue time.
 */
export function comparisonRainRecords(snapshot) {
  if (snapshot?.schemaVersion !== 1 || !Array.isArray(snapshot.points)) throw new Error('Unexpected forecast comparison snapshot.');
  const out = [];
  for (const p of snapshot.points) for (const row of p.rows || []) {
    if (row.error || !Number.isFinite(row.issued) || !Array.isArray(row.rain) || !row.rain.length) continue;
    out.push({ kind: 'rain-point', point: p.point.id, source: row.id, issued: row.issued, fetched: p.checked ?? null,
      latitude: p.point.latitude, longitude: p.point.longitude, units: 'in',
      ...compactPeriods(row.rain.filter(r => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end <= row.issued + RAIN_HORIZON)) });
  }
  return out;
}

/**
 * @param {{start:number,end:number,value:number}[]} rain
 * @returns {{base:number|null,periods:number[][]}} periods as [hours after base, length in hours, inches], 3 decimals
 */
export function compactPeriods(rain) {
  if (!rain.length) return { base: null, periods: [] };
  const base = Math.min(...rain.map(r => r.start));
  return { base, periods: rain.map(r => [(r.start - base) / HOUR, (r.end - r.start) / HOUR, num(r.value) === null ? null : round(r.value, 3)]) };
}

/** @param {{base:number,periods:number[][]}} record @returns {{start:number,end:number,value:number|null}[]} */
export function expandPeriods(record) {
  return (record.periods || []).map(([off, len, value]) => ({ start: record.base + off * HOUR, end: record.base + (off + len) * HOUR, value }));
}

/**
 * Parse the 6-hour QPF block of a CNRFC SHEF text product (QPSRSA point QPF or HD0RSA basin QPF).
 * Header: `.BR RSA 20261211 Z /DC12111400` then `/DH18/PPQFE/DRH+06/PPQFE...` gives each column's period end.
 * @param {string} text product text
 * @param {string} product AFOS pil, e.g. QPSRSA
 * @param {{ids?:Set<string>,sections?:Set<string>}} [keep] keep rows whose id is in ids or whose
 *   `:----  Section ----` heading is in sections; with neither, keep every row
 * @returns {object[]} cnrfc-qpf records
 */
export function parseCnrfcQpf(text, product, keep = {}) {
  const { ids = null, sections = null } = keep;
  const lines = text.replace(/\r/g, '').split('\n');
  const start = lines.findIndex((l, i) => /^\.BR RSA \d{8} Z \/DC\d{8}/.test(l) && lines.slice(i + 1, i + 3).some(n => n.includes('PPQFE')));
  if (start < 0) return [];
  const [, ymd, dc] = lines[start].match(/^\.BR RSA (\d{8}) Z \/DC(\d{8})/);
  const issued = dcTime(ymd, dc);
  let header = '', i = start + 1;
  for (; i < lines.length && /^\.BR\d/.test(lines[i]); i++) header += lines[i].replace(/^\.BR\d\s*/, '');
  const dh = header.match(/\/DH(\d{2})/);
  if (!dh) return [];
  const base = Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8), +dh[1]);
  const offsets = [0, ...[...header.matchAll(/\/DRH\+(\d+)/g)].map(m => +m[1])];
  const ends = offsets.map(h => base + h * HOUR);
  const out = [];
  let section = '';
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (/^\.(END|BR )/.test(line)) break;
    const heading = line.match(/^:-+\s+(.+?)\s+-+\s*$/);
    if (heading) { section = heading[1]; continue; }
    const m = line.match(/^([A-Z0-9]{3,5})\s+([-\d. /]+?)(?::\s*[-\d.]+)?\s*$/);
    if (!m) continue;
    if ((ids || sections) && !(ids?.has(m[1]) || sections?.has(section))) continue;
    const values = m[2].split('/').map(v => num(v.trim()));
    if (values.length !== ends.length) continue;
    out.push({ kind: 'cnrfc-qpf', product, id: m[1], ...(section ? { section } : {}), issued, units: 'in', start: ends[0] - 6 * HOUR, stepHours: 6, values });
  }
  return out;
}

/** @param {string} ymd YYYYMMDD of the .BR line @param {string} dc /DC creation stamp, MMDDHHNN (UTC) @returns {number} */
function dcTime(ymd, dc) {
  // /DC carries no year. Take the year that puts the creation time closest to the .BR date (handles New Year).
  const ref = Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8));
  const month = +dc.slice(0, 2) - 1, day = +dc.slice(2, 4), hour = +dc.slice(4, 6), minute = +dc.slice(6, 8);
  return [-1, 0, 1].map(k => Date.UTC(+ymd.slice(0, 4) + k, month, day, hour, minute)).sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref))[0];
}

/**
 * Split an AFOS multi-product download (IEM retrieve.py fmt=text) into products.
 * @param {string} text @returns {string[]}
 */
export function splitProducts(text) {
  return text.split('\u0001').map(s => s.replace(/\u0003/g, '').trim()).filter(Boolean);
}

/**
 * @param {Map<string,true>|Set<string>} seen keys already archived
 * @param {object[]} records
 * @returns {Map<string,object[]>} New records grouped by archive path; `seen` is updated.
 */
export function newRecordsByPath(seen, records) {
  const out = new Map();
  for (const r of records) {
    const key = recordKey(r);
    if (seen.has(key)) continue;
    seen.add(key);
    const path = recordPath(r);
    if (!out.has(path)) out.set(path, []);
    out.get(path).push(r);
  }
  return out;
}

/**
 * Daily (12Z to 12Z) totals of one QPF record for lead days 1..n. Day 1 is the 12Z-12Z window that starts at or
 * just before the issue time (CNRFC's first column starts at 12Z of the issue day).
 * @param {object} record cnrfc-qpf record @param {number} days
 * @returns {{lead:number,start:number,end:number,inches:number}[]} complete days only
 */
export function dailyQpf(record, days = 3) {
  if (!Number.isFinite(record.start) || record.stepHours !== 6 || !Array.isArray(record.values)) return [];
  const out = [];
  for (let lead = 1; lead <= days; lead++) {
    const day = record.values.slice((lead - 1) * 4, lead * 4);
    if (day.length !== 4 || day.some(v => !Number.isFinite(v))) continue;
    const start = record.start + (lead - 1) * 24 * HOUR;
    out.push({ lead, start, end: start + 24 * HOUR, inches: round(day.reduce((s, v) => s + v, 0)) });
  }
  return out;
}

/**
 * Hourly airport precipitation (IEM ASOS CSV with station,valid,p01i; routine hourly reports) summed per window.
 * A window needs at least 20 hourly reports. Trace counts as zero.
 * @param {string} csv @returns {{hours:Map<number,number>}} hour-ending epoch ms -> inches
 */
export function parseAsosHourly(csv) {
  const hours = new Map();
  for (const line of csv.split('\n').slice(1)) {
    const [, valid, p] = line.split(',');
    if (!valid || !p || p.trim() === 'M') continue;
    const t = Date.parse(valid.trim().replace(' ', 'T') + 'Z');
    if (!Number.isFinite(t)) continue;
    const hourEnd = Math.ceil(t / HOUR) * HOUR;
    const v = p.trim() === 'T' ? 0 : Number(p);
    if (Number.isFinite(v)) hours.set(hourEnd, Math.max(hours.get(hourEnd) ?? 0, v));
  }
  return { hours };
}

/** @param {{hours:Map<number,number>}} obs @param {number} start @param {number} end @returns {number|null} */
export function observedTotal(obs, start, end) {
  let n = 0, sum = 0;
  for (let t = start + HOUR; t <= end; t += HOUR) if (obs.hours.has(t)) { n++; sum += obs.hours.get(t); }
  return n >= 20 ? round(sum) : null;
}

/**
 * Score forecast/observed daily pairs.
 * @param {{forecast:number,observed:number}[]} pairs @param {number} wet threshold in inches for a "rain day"
 * @returns {object} counts, hit rate, false alarm ratio, total bias, mean absolute error
 */
export function scoreDaily(pairs, wet = 0.1) {
  let hits = 0, misses = 0, falseAlarms = 0, correctDry = 0, abs = 0, f = 0, o = 0;
  for (const p of pairs) {
    const fw = p.forecast >= wet, ow = p.observed >= wet;
    if (fw && ow) hits++; else if (!fw && ow) misses++; else if (fw && !ow) falseAlarms++; else correctDry++;
    abs += Math.abs(p.forecast - p.observed); f += p.forecast; o += p.observed;
  }
  const n = pairs.length;
  return { days: n, wetThreshold: wet, observedWetDays: hits + misses, forecastWetDays: hits + falseAlarms, hits, misses, falseAlarms, correctDry,
    hitRate: hits + misses ? round(hits / (hits + misses)) : null, falseAlarmRatio: hits + falseAlarms ? round(falseAlarms / (hits + falseAlarms)) : null,
    forecastTotal: round(f), observedTotal: round(o), totalBias: o ? round(f / o) : null, meanAbsError: n ? round(abs / n, 3) : null };
}

function num(v) { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) && n > -999 ? n : null; }
function round(v, d = 2) { const k = 10 ** d; return Math.round(v * k) / k; }
