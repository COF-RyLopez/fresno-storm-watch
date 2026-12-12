/** Cartographic county ground from Overture Maps, painted per terrain tile in workers (styles: ground-style.js).
 *  Reads Overture's own vector tiles (PMTiles): `context` (land cover, land use, water) for low zooms and the land around
 *  the county, `base` (the same theme, z8-13) and `roads` (the transportation theme, z8-14) inside the county. These can
 *  all be Overture's hosted planet archives (tiles.overturemaps.org/<release>/base.pmtiles and transportation.pmtiles,
 *  CORS open) or county extracts cut by scripts/build-county3d-base.mjs and served from the county 3D bucket. Vector
 *  tiles are drawn at the terrain tile's own resolution, so streets stay sharp at every zoom (past z13/z14 the tiles are
 *  enlarged, not blurred). */
import { COUNTY_BOUNDS, tileTouches } from './frame.js';

const TEX = 512;
const resolve = path => new URL(import.meta.resolve?.(path) ?? path, import.meta.url).href;

const WORKER = `
let style, archives, ready;
const cache = new Map(); // 'archive/z/x/y' -> Promise<{paths, extent} | null>, least recently used first
function decoded(name, z, x, y) {
  const key = name + '/' + z + '/' + x + '/' + y;
  let p = cache.get(key);
  if (p) { cache.delete(key); cache.set(key, p); return p; }
  p = archives[name].getZxy(z, x, y).then(t => t?.data ? style.tilePaths(new Uint8Array(t.data), () => new Path2D()) : null).catch(() => null);
  cache.set(key, p);
  if (cache.size > 64) cache.delete(cache.keys().next().value);
  return p;
}
/** The archive tiles that cover terrain tile (z, x, y) at zoom s, each with where it lands on the canvas. */
function cover(name, z, x, y, s) {
  const out = [];
  if (s >= z) {
    const n = 2 ** (s - z), px = ${TEX} / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push(decoded(name, s, x * n + i, y * n + j).then(t => t && { ...t, x: i * px, y: j * px, scale: px }));
  } else {
    const n = 2 ** (z - s), ax = Math.floor(x / n), ay = Math.floor(y / n), scale = ${TEX} * n;
    out.push(decoded(name, s, ax, ay).then(t => t && { ...t, x: -(x - ax * n) * ${TEX}, y: -(y - ay * n) * ${TEX}, scale }));
  }
  return out;
}
onmessage = async ({ data }) => {
  if (data.init) {
    ready = (async () => {
      const pm = await import(data.pmtiles); style = await import(data.style);
      archives = Object.fromEntries(Object.entries(data.sources).map(([k, url]) => [k, new pm.PMTiles(url)]));
    })();
    return;
  }
  const { id, z, x, y, inside } = data;
  try {
    await ready;
    const sBase = Math.min(z + 1, 13), base = sBase <= 9 ? cover('context', z, x, y, sBase) : inside ? cover('base', z, x, y, sBase) : cover('context', z, x, y, 9);
    const sRoads = Math.min(z + 1, 14), roads = inside && sRoads >= 8 ? cover('roads', z, x, y, sRoads) : [];
    const parts = (await Promise.all([...base, ...roads])).filter(Boolean);
    const day = new OffscreenCanvas(${TEX}, ${TEX}), night = new OffscreenCanvas(${TEX}, ${TEX});
    style.drawGround({ day: day.getContext('2d'), night: night.getContext('2d'), size: ${TEX}, z: z + 1, metresPerPx: (2 * Math.PI * 6378137) / 2 ** z / ${TEX}, parts });
    const bitmap = day.transferToImageBitmap(), lights = night.transferToImageBitmap();
    postMessage({ id, bitmap, lights, missing: parts.length ? 0 : 1 }, [bitmap, lights]);
  } catch (error) { postMessage({ id, error: String(error) }); }
};`;

/** The three archives for a folder holding the county extracts (scripts/build-county3d-base.mjs). */
export function extractSources(folder) {
  const base = new URL(folder, location.href);
  return { context: new URL('base-context.pmtiles', base).href, base: new URL('base.pmtiles', base).href, roads: new URL('transportation.pmtiles', base).href };
}

/** Overture's hosted planet archives for one release: the same base archive serves the context and the county. */
export function overtureSources(release) {
  const root = `https://tiles.overturemaps.org/${release}/`;
  return { context: `${root}base.pmtiles`, base: `${root}base.pmtiles`, roads: `${root}transportation.pmtiles` };
}

/**
 * @param {{sources: {context: string, base: string, roads: string}, bounds?: number[], workers?: number}} options
 * @returns {{tile: (z: number, x: number, y: number) => Promise<{bitmap: ImageBitmap, lights: ImageBitmap, missing: number}>, dispose: () => void}}
 */
export function createGround({ sources, bounds = COUNTY_BOUNDS, workers: count = 2 }) {
  const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
  const workers = Array.from({ length: count }, () => new Worker(url, { type: 'module' }));
  const jobs = new Map();
  let jobId = 0;
  for (const w of workers) {
    w.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); data.error ? j.reject(Error(data.error)) : j.resolve(data); };
    w.postMessage({ init: true, pmtiles: resolve('../../vendor/pmtiles-4.5.0/pmtiles.js'), style: resolve('./ground-style.js'), sources });
  }
  return {
    tile: (z, x, y) => new Promise((resolve, reject) => {
      const id = ++jobId; jobs.set(id, { resolve, reject });
      // neighbours (same grandparent) go to the same worker, so the archive tiles it decoded are reused there
      workers[((x >> 2) * 7 + (y >> 2) * 13) % workers.length].postMessage({ id, z, x, y, inside: tileTouches(bounds, z, x, y) });
    }),
    dispose() { workers.forEach(w => w.terminate()); URL.revokeObjectURL(url); }
  };
}
