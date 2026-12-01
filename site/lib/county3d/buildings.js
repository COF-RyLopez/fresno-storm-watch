/** County-wide 3D buildings for the county scene: zoom-13 BLD1 tiles (scripts/build-county3d-buildings.mjs) streamed around the
 *  view target when the camera is close, extruded on the terrain with hip roofs on simple houses (lib/flood-three-model.js
 *  hipRoof) and flat roofs elsewhere. Heights are Overture's where known, otherwise one storey (5 m). Reference context:
 *  footprints and heights are not verified against county records. */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';
import { fetchWithRetry } from './fetch-retry.js';

const Z = 13, R = 6378137, HALF = Math.PI * R, DEFAULT_HEIGHT = 5, SHOW_WITHIN = 14_000; // ground metres camera-to-target
// r2.dev rate-limits bursts (HTTP 429): at most MAX_INFLIGHT tile requests at once, a pause for every tile after any retry,
// and a tile that still failed is tried again after RETRY_FAILED_MS, up to MAX_TILE_ROUNDS times.
const MAX_INFLIGHT = 4, RETRY_FAILED_MS = 30_000, MAX_TILE_ROUNDS = 3;

/** BLD1 tile (gunzipped) -> {n, nv, origin, start, xy, height}. */
export function parseBuildings(buffer) {
  const view = new DataView(buffer);
  if (String.fromCharCode(...new Uint8Array(buffer, 0, 4)) !== 'BLD1' || view.getUint32(4, true) !== 1) throw Error('Not a BLD1 v1 tile');
  const n = view.getUint32(8, true), nv = view.getUint32(12, true);
  const start = new Uint32Array(buffer, 32, n + 1), xy = new Float32Array(buffer, 32 + 4 * (n + 1), 2 * nv), height = new Float32Array(buffer, 32 + 4 * (n + 1) + 8 * nv, n);
  return { n, nv, origin: [view.getFloat64(16, true), view.getFloat64(24, true)], start, xy, height };
}

async function inflate(response) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer; // already decoded by Content-Encoding
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/**
 * @param {{county: ReturnType<typeof import('./core.js').createCountyScene>, baseUrl: string|URL}} options
 */
export function createBuildings({ county, baseUrl }) {
  const { scene, camera, controls, frame } = county, k = frame.k, base = new URL(baseUrl, location.href);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: true });
  const group = new THREE.Group(); scene.add(group);
  // compile the building shader up front: its first draw otherwise stalls a frame for ~180 ms
  county.renderer.compileAsync?.(new THREE.Mesh(new THREE.BoxGeometry(), material), camera, scene).catch(() => {});
  const tiles = new Map(); // 'x/y' -> {state, mesh, used}
  let available = null, inflight = 0, pausedUntil = 0;
  const pause = ({ delay }) => { pausedUntil = Math.max(pausedUntil, performance.now() + delay); };
  const manifest = fetchWithRetry(new URL('manifest.json', base), { cache: 'no-cache' }, { retries: 6, onRetry: pause }).then(r => r.json())
    .then(m => { available = new Set(m.tiles.map(([x, y]) => `${x}/${y}`)); return m; }).catch(error => { console.warn('County buildings unavailable:', error.message); return null; });

  // Geometry is built in a worker (triangulation and roofs for ~13k buildings took hundreds of ms on the main thread); the
  // worker returns positions relative to each building's ground, and the main thread adds the terrain height per building.
  // Workers ignore the page's import map, so resolve through it here: the worker then loads the same cache-keyed modules.
  const resolve = path => new URL(import.meta.resolve?.(path) ?? path, import.meta.url).href;
  const worker = new Worker(URL.createObjectURL(new Blob([`
    import * as THREE from ${JSON.stringify(resolve('../../vendor/three-0.187.0/three.module.js'))};
    import { hipRoof } from ${JSON.stringify(resolve('../flood-three-model.js'))};
    const WALLS = [[0.72, 0.67, 0.58], [0.66, 0.62, 0.55], [0.74, 0.70, 0.63], [0.62, 0.55, 0.46], [0.69, 0.66, 0.62]];
    const PITCHED = [[0.36, 0.36, 0.37], [0.28, 0.28, 0.30], [0.44, 0.42, 0.40], [0.42, 0.33, 0.27], [0.56, 0.34, 0.25], [0.50, 0.44, 0.36]];
    const FLAT = [[0.58, 0.57, 0.54], [0.52, 0.52, 0.50], [0.64, 0.63, 0.59], [0.45, 0.44, 0.42]];
    onmessage = ({ data: { id, buffer, fox, foy, k, defaultHeight } }) => {
      try {
        const view = new DataView(buffer), n = view.getUint32(8, true), nv = view.getUint32(12, true), ox = view.getFloat64(16, true), oy = view.getFloat64(24, true);
        const start = new Uint32Array(buffer, 32, n + 1), xy = new Float32Array(buffer, 32 + 4 * (n + 1), 2 * nv), height = new Float32Array(buffer, 32 + 4 * (n + 1) + 8 * nv, n);
        const pos = [], col = [], owner = [], index = [], centre = new Float32Array(2 * n);
        for (let b = 0; b < n; b++) {
          const ring = [];
          for (let v = start[b]; v < start[b + 1]; v++) ring.push([xy[2 * v] + ox - fox, -(xy[2 * v + 1] + oy - foy)]);
          centre[2 * b] = ring.reduce((s, p) => s + p[0], 0) / ring.length; centre[2 * b + 1] = ring.reduce((s, p) => s + p[1], 0) / ring.length;
          const h = (Number.isFinite(height[b]) ? height[b] : defaultHeight) * k, hash = Math.abs(Math.sin(b * 12.9898 + ox) * 43758.5453) % 1;
          // Stucco walls; pitched roofs from the shingle and tile colours common in Fresno; flat (mostly commercial) roofs in the
          // light greys of membrane and gravel roofing. Display colours, converted to linear for the material.
          const pick = (list, u) => list[Math.floor(u * list.length) % list.length], tone = (c, u) => c.map(v => (v * (0.92 + 0.16 * u)) ** 2.2);
          const wall = tone(pick(WALLS, hash), (hash * 3) % 1), pitched = tone(pick(PITCHED, (hash * 7) % 1), (hash * 11) % 1), flat = tone(pick(FLAT, (hash * 5) % 1), (hash * 13) % 1);
          // Footprints come in either direction. Walls face outward only when the ring runs clockwise in (x, z) (negative
          // shoelace sum): the material draws front faces only, so an inward wall shows as a sliver of the far side.
          let turn = 0;
          for (let j = 0; j < ring.length; j++) { const [x0, z0] = ring[j], [x1, z1] = ring[(j + 1) % ring.length]; turn += x0 * z1 - x1 * z0; }
          if (turn > 0) ring.reverse();
          const first = pos.length / 3, m = ring.length;
          for (const [x, z] of ring) { pos.push(x, -3 * k, z, x, h, z); col.push(...wall, ...wall); owner.push(b, b); }
          for (let j = 0; j < m; j++) { const a = first + 2 * j, c = first + 2 * ((j + 1) % m); index.push(a, c, a + 1, c, c + 1, a + 1); }
          const hip = hipRoof(ring, { maxArea: 600 * k * k }), r0 = pos.length / 3;
          if (hip) for (let i = 0; i < hip.length; i += 3) { pos.push(hip[i], h + hip[i + 1], hip[i + 2]); col.push(...pitched); owner.push(b); index.push(r0 + i / 3); }
          else {
            // flat roof: its own vertices in the roof colour (sharing the wall tops gave flat roofs the wall colour), facing up
            for (const [x, z] of ring) { pos.push(x, h, z); col.push(...flat); owner.push(b); }
            for (const [a, b2, c] of THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
              const [ax, az] = ring[a], [bx, bz] = ring[b2], [cx, cz] = ring[c];
              (bz - az) * (cx - ax) - (bx - ax) * (cz - az) >= 0 ? index.push(r0 + a, r0 + b2, r0 + c) : index.push(r0 + a, r0 + c, r0 + b2);
            }
          }
        }
        const out = { id, n, position: new Float32Array(pos), color: new Float32Array(col), owner: new Uint32Array(owner), index: new Uint32Array(index), centre };
        postMessage(out, [out.position.buffer, out.color.buffer, out.owner.buffer, out.index.buffer, out.centre.buffer]);
      } catch (error) { postMessage({ id, error: String(error) }); }
    };`], { type: 'text/javascript' })), { type: 'module' });
  const jobs = new Map(); let jobId = 0;
  worker.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); data.error ? j.reject(Error(data.error)) : j.resolve(data); };
  const buildInWorker = buffer => new Promise((resolve, reject) => { const id = ++jobId; jobs.set(id, { resolve, reject }); worker.postMessage({ id, buffer, fox: frame.ox, foy: frame.oy, k, defaultHeight: DEFAULT_HEIGHT }, [buffer]); });

  /** Seat each building on the terrain: relative heights from the worker plus the ground under its centre. */
  function seat(t) {
    const { relative, owner, centre, n } = t.parts, base = new Float32Array(n), pos = t.mesh.geometry.attributes.position.array;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let b = 0; b < n; b++) {
      const x = centre[2 * b], z = centre[2 * b + 1], y = (base[b] = county.terrain.groundAt(x, z) ?? 0);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    for (let v = 0; v < owner.length; v++) pos[3 * v + 1] = relative[v] + base[owner[v]];
    t.mesh.geometry.attributes.position.needsUpdate = true;
    // a sphere from building centres (the tile) padded by the largest footprint and height; computeBoundingSphere scans every vertex
    const pad = t.parts.reach, c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    t.mesh.geometry.boundingSphere = new THREE.Sphere(c, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + pad);
  }
  function meshFrom(parts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(parts.position, 3));
    g.setAttribute('color', new THREE.BufferAttribute(parts.color, 3));
    g.setIndex(new THREE.BufferAttribute(parts.index, 1));
    const relative = new Float32Array(parts.owner.length), { position: p, owner, centre } = parts;
    let reach = 0;
    for (let v = 0; v < relative.length; v++) {
      relative[v] = p[3 * v + 1];
      reach = Math.max(reach, Math.abs(p[3 * v + 1]), Math.abs(p[3 * v] - centre[2 * owner[v]]), Math.abs(p[3 * v + 2] - centre[2 * owner[v] + 1]));
    }
    return { mesh: new THREE.Mesh(g, material), parts: { relative, owner, centre, n: parts.n, reach: reach * Math.SQRT2 } };
  }

  async function load(key) {
    const t = tiles.get(key) ?? { mesh: null, rounds: 0, built: 0 };
    Object.assign(t, { state: 'loading', used: performance.now() }); t.rounds++;
    tiles.set(key, t); inflight++;
    try {
      const response = await fetchWithRetry(new URL(`${Z}/${key}.bin.gz`, base), undefined, { onRetry: pause });
      const built = meshFrom(await buildInWorker(await inflate(response)));
      Object.assign(t, built); seat(t); t.built = performance.now(); group.add(t.mesh); t.state = 'ready';
    } catch (error) {
      t.state = 'failed'; t.retryAt = performance.now() + RETRY_FAILED_MS;
      console.warn('Building tile', key, error.message, t.rounds < MAX_TILE_ROUNDS ? '(will retry)' : '(giving up)');
    }
    finally { inflight--; }
  }

  county.onFrame(now => {
    const d = camera.position.distanceTo(controls.target) / k;
    group.visible = d < SHOW_WITHIN;
    if (!available || !group.visible) return;
    // tiles within about 1.4 view distances of the target (ground metres), nearest first
    const radius = Math.max(1500, d * 1.4) * k, size = (2 * HALF) / 2 ** Z;
    const cx = controls.target.x + frame.ox, cy = -controls.target.z + frame.oy;
    const x0 = Math.floor((cx - radius + HALF) / size), x1 = Math.floor((cx + radius + HALF) / size);
    const y0 = Math.floor((HALF - (cy + radius)) / size), y1 = Math.floor((HALF - (cy - radius)) / size);
    const wanted = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const key = `${x}/${y}`;
      if (!available.has(key)) continue;
      const t = tiles.get(key);
      if (t) {
        t.used = now; if (t.mesh) t.mesh.visible = true;
        if (t.state !== 'failed' || t.rounds >= MAX_TILE_ROUNDS || now < t.retryAt) continue;
      }
      wanted.push([Math.hypot(-HALF + (x + 0.5) * size - cx, HALF - (y + 0.5) * size - cy), key]);
    }
    wanted.sort((a, b) => a[0] - b[0]);
    if (now >= pausedUntil) for (const [, key] of wanted) { if (inflight >= MAX_INFLIGHT) break; load(key); }
    // re-seat once on finer terrain, and drop tiles unused for a while
    for (const [key, t] of tiles) {
      if (t.state === 'ready' && t.built && now - t.built > 4000 && !t.reseated) { seat(t); t.reseated = true; } // finer terrain has arrived
      if (now - t.used > 20_000 && t.mesh) { group.remove(t.mesh); t.mesh.geometry.dispose(); tiles.delete(key); }
      else if (t.mesh && now - t.used > 100) t.mesh.visible = false;
    }
  });
  return { group, manifest, dispose() { worker.terminate(); for (const t of tiles.values()) t.mesh?.geometry.dispose(); material.dispose(); scene.remove(group); } };
}
