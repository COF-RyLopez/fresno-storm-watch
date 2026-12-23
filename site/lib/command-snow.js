import { mercator } from './watch-watershed-data.js';
import { sourceTime } from './model.js';

export const IMS = 'https://mapservices.weather.noaa.gov/raster/rest/services/obs/usnic_ims_snow_ice_1km/ImageServer';
export const HANFORD_WINTER = 'https://www.weather.gov/hnx/winter';
export const SNOW_SITES = [
  { basin: 'MIL', name: 'Upper San Joaquin', coordinates: [-119.30, 37.29], grid: 'HNX/74,121' },
  { basin: 'PNF', name: 'Upper Kings', coordinates: [-118.98, 36.97], grid: 'HNX/82,105' },
];
const hour = 3600000;
const options = signal => ({ signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000), credentials: 'omit', cache: 'no-store' });
async function json(url, signal) {
  const response = await fetch(url, options(signal));
  if (!response.ok) throw Error('Snow source unavailable');
  const body = await response.json();
  if (body.error) throw Error('Snow source rejected the request');
  return body;
}

const mixedWinterProduct = /^(?:winter weather advisory|winter storm (?:watch|warning))$/i;
const snowfallProduct = /^(?:(?:lake effect|heavy) snow (?:advisory|watch|warning)|snow squall warning)$/i;

export function snowAdvisoryCandidate(concern) {
  return concern?.kind === 'alert' && (mixedWinterProduct.test(concern.name) || snowfallProduct.test(concern.name));
}

export function snowAdvisoryTiming(concern, alert) {
  if (!snowAdvisoryCandidate(concern)) return null;
  if (mixedWinterProduct.test(concern.name)) {
    const description = alert?.description ?? '';
    const what = /(?:^|\n)\s*\*?\s*WHAT\s*\.{2,}([\s\S]*?)(?=\n\s*\*?\s*(?:WHERE|WHEN|IMPACTS|ADDITIONAL DETAILS)\s*\.{2,}|$)/i.exec(description)?.[1];
    const text = what ?? description;
    // NWS sometimes sends one description for several alerts with separate WHAT clauses.
    const products = [...text.matchAll(/\bfor (?:the )?(winter weather advisory|winter storm (?:watch|warning))\b/gi)];
    const selected = products.findIndex(match => match[1].toLowerCase() === concern.name.toLowerCase());
    const selectedText = selected < 0 ? text : text.slice(products[selected].index, products[selected + 1]?.index);
    if (selected < 0 && products.length) return null;
    const fallingSnow = selectedText.replace(/\b(?:blowing|drifting|patches of|existing) snow\b/gi, '');
    if (!/\b(?:snowfall|snow accumulations?|(?:heavy|light|moderate|new|additional|wet) snow|snow (?:is |are )?(?:expected|possible|likely|developing)|(?:inch(?:es)?|feet|foot) of snow|snow (?:and|mixed with|changing to) (?:ice|rain|sleet|freezing rain))\b/i.test(fallingSnow)) return null;
  }
  const start = sourceTime(alert?.onset) ?? (concern.timeLabel === 'Effective' ? sourceTime(concern.time) : null);
  const end = sourceTime(alert?.ends);
  return { start, end: end !== null && (start === null || end > start) ? end : null };
}

export async function loadSnowAdvisory(concern, signal) {
  const url = concern.links?.[0]?.url;
  const alert = typeof url === 'string' && url.startsWith('https://api.weather.gov/alerts/')
    ? await json(url, signal).then(body => body.properties).catch(() => null) : null;
  return snowAdvisoryTiming(concern, alert);
}

/** Select the earliest available window overlapping the remaining hazard period. */
export function advisorySnowWindow(starts, frames, timing, now = Date.now()) {
  const from = Math.max(timing.start ?? now, now);
  const until = timing.end ?? from + 6 * hour;
  if (from >= until) return null;
  const available = new Set(frames.map(frame => frame.start));
  return starts.find(start => available.has(start) && start < until && start + 6 * hour > from) ?? null;
}
const lonLat = (x, y) => [x / 6378137 * 180 / Math.PI, Math.atan(Math.sinh(y / 6378137)) * 180 / Math.PI];
const SNOW_FILE = /^\d+-(?:wide-)?[a-f0-9]{16}\.png$/;
const snowGridRoot = new URL('../data/ndfd-snow/', import.meta.url);

export async function loadSnowGrid(signal) {
  const data = await json(new URL('manifest.json', snowGridRoot), signal);
  if (data.schemaVersion !== 1 || data.units !== 'in' ||
      !Array.isArray(data.bounds) || data.bounds.length !== 4 || !data.bounds.every(Number.isFinite) ||
      !Array.isArray(data.legend) || data.legend.length !== 6 ||
      !data.legend.every(band => typeof band.label === 'string' && /^#[\da-f]{6}$/i.test(band.color)) ||
      !Array.isArray(data.frames)) throw Error('Invalid snowfall grid manifest');
  const now = Date.now();
  const frames = data.frames.filter(frame => Number.isFinite(frame.issued) && frame.issued <= now + 900000 &&
    now - frame.issued <= 12 * hour && Number.isFinite(frame.end) && frame.end > now &&
    frame.end - frame.start === 6 * hour && Number.isSafeInteger(frame.validCells) && frame.validCells > 0 &&
    Number.isSafeInteger(frame.snowCells) && frame.snowCells >= 0 && frame.snowCells <= frame.validCells &&
    typeof frame.file === 'string' && SNOW_FILE.test(frame.file));
  const corners = ([west, south, east, north]) => [[west,north],[east,north],[east,south],[west,south]];
  // The same NWS grid over the rest of the lower 48, coarser and with the local area left out.
  const reach = Array.isArray(data.wideBounds) && data.wideBounds.length === 4 && data.wideBounds.every(Number.isFinite) ? corners(data.wideBounds) : null;
  return { frames: frames.map(frame => ({ ...frame, wideFile: reach && SNOW_FILE.test(frame.wideFile) ? frame.wideFile : null, wideCoordinates: reach })),
    legend: data.legend, coordinates: corners(data.bounds) };
}

export async function loadSnowGridImage(frame, coordinates, signal) {
  const png = async file => {
    const response = await fetch(new URL(file, snowGridRoot), options(signal));
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png'))
      throw Error('Snowfall grid image unavailable');
    return response.blob();
  };
  const [blob, far] = await Promise.all([png(frame.file), frame.wideFile ? png(frame.wideFile).catch(() => null) : null]);
  return { blob, coordinates, ...(far ? { wide: { blob: far, coordinates: frame.wideCoordinates } } : {}) };
}

export async function loadSnowCover(signal) {
  const query = new URLSearchParams({ where: 'category=1', outFields: 'objectid,idp_filedate', orderByFields: 'idp_filedate DESC', resultRecordCount: '1', returnGeometry: 'false', f: 'json' });
  const record = (await json(`${IMS}/query?${query}`, signal)).features?.[0]?.attributes;
  if (!Number.isSafeInteger(record?.objectid) || !Number.isFinite(record.idp_filedate) ||
      record.idp_filedate > Date.now() + hour || Date.now() - record.idp_filedate > 72 * hour)
    throw Error('Recent snow analysis date unavailable');
  const [xmin, ymin] = mercator(-125, 32), [xmax, ymax] = mercator(-113, 42.5);
  const params = new URLSearchParams({
    bbox: [xmin, ymin, xmax, ymax].join(','), bboxSR: '3857', imageSR: '3857',
    size: '1000,1100', format: 'png32', noData: '0,1,2,3', noDataInterpretation: 'esriNoDataMatchAny',
    interpolation: 'RSP_NearestNeighbor', mosaicRule: JSON.stringify({ mosaicMethod: 'esriMosaicLockRaster', lockRasterIds: [record.objectid] }), f: 'json',
  });
  const image = await json(`${IMS}/exportImage?${params}`, signal);
  const extent = image.extent;
  if (!extent || (extent.spatialReference?.latestWkid ?? extent.spatialReference?.wkid) !== 3857 ||
      ![extent.xmin, extent.ymin, extent.xmax, extent.ymax].every(Number.isFinite))
    throw Error('Snow map georeferencing unavailable');
  // Use the same locked export directly. The returned temporary directory URL can be inaccessible.
  params.set('f', 'image');
  const response = await fetch(`${IMS}/exportImage?${params}`, options(signal));
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw Error('Snow image unavailable');
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  try {
    if (!context || bitmap.width !== image.width || bitmap.height !== image.height) throw Error('Snow image dimensions invalid');
    context.drawImage(bitmap, 0, 0);
  } finally { bitmap.close(); }
  // The publisher export masks all classes except snow. Preserve the exact alpha mask.
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = '#eef8ff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(Error('Snow image unavailable')), 'image/png'));
  const {xmin: west, ymin: south, xmax: east, ymax: north} = extent;
  return { blob, fileTime: record.idp_filedate, coordinates: [lonLat(west,north), lonLat(east,north), lonLat(east,south), lonLat(west,south)] };
}

function intervals(series, unit) {
  if (series?.uom !== unit || !Array.isArray(series.values)) return [];
  return series.values.flatMap(({ validTime, value }) => {
    const [iso, duration] = String(validTime).split('/');
    const start = Date.parse(iso);
    const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(duration);
    const length = parts ? (Number(parts[1] || 0) * 24 + Number(parts[2] || 0) + Number(parts[3] || 0) / 60) * hour : 0;
    return Number.isFinite(start) && length > 0 && Number.isFinite(value) && value >= 0 ? [{ start, end: start + length, value }] : [];
  }).sort((a, b) => a.start - b.start);
}

export function snowWindow(site, start, end) {
  const snow = site.snow.find(row => row.start <= start && row.end >= end &&
    ((row.start === start && row.end === end) || row.value === 0));
  const levels = site.level.filter(row => row.start < end && row.end > start);
  const coveredUntil = levels.reduce((covered, row) => row.start <= covered ? Math.max(covered, row.end) : covered, start);
  const feet = metres => Math.round(metres / 0.3048 / 100) * 100;
  return { inches: snow ? snow.value / 25.4 : null, level: coveredUntil >= end
    ? [feet(Math.min(...levels.map(row => row.value))), feet(Math.max(...levels.map(row => row.value)))] : null };
}

export async function loadSnowForecast(signal) {
  const result = await Promise.allSettled(SNOW_SITES.map(async site => {
    const url = `https://api.weather.gov/gridpoints/${site.grid}`;
    const { properties: p } = await json(url, signal);
    const issued = Date.parse(p?.updateTime);
    if (!Number.isFinite(issued) || issued > Date.now() + hour || Date.now() - issued > 24 * hour)
      throw Error('Recent forecast unavailable');
    return { ...site, url, issued, snow: intervals(p.snowfallAmount, 'wmoUnit:mm'), level: intervals(p.snowLevel, 'wmoUnit:m') };
  }));
  return result.map((entry, i) => entry.status === 'fulfilled' ? entry.value : { ...SNOW_SITES[i], issued: null, snow: [], level: [] });
}
