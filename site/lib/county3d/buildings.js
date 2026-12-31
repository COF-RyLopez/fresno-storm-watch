/** County-wide 3D buildings for the county scene: zoom-13 BLD1 tiles (scripts/build-county3d-buildings.mjs) streamed around the
 *  view target when the camera is close, extruded on the terrain with hip or L-shaped roofs on houses (lib/flood-three-model.js
 *  pitchedRoof) and flat roofs elsewhere. Heights are Overture's where known, otherwise one storey (5 m). Reference context:
 *  footprints and heights are not verified against county records.
 *  Trees are illustrative: placed in the yards around houses by a fixed rule (no tree data is used), so they give a
 *  neighbourhood its look but do not show where real trees stand. */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';
import { fetchWithRetry } from './fetch-retry.js';

const Z = 13, R = 6378137, HALF = Math.PI * R, DEFAULT_HEIGHT = 5, SHOW_WITHIN = 14_000; // ground metres camera-to-target
// Trees are drawn only up close: within TREES_WITHIN camera-to-target, and on tiles whose centre is within TREE_TILES of the target.
const TREES_WITHIN = 4_000, TREE_TILES = 4_500, TREE_DETAIL = 1_200; // full crowns within TREE_DETAIL of the view target, 20-face crowns beyond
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
 * @param {{county: ReturnType<typeof import('./core.js').createCountyScene>, baseUrl: string|URL, shade?: ReturnType<typeof import('./cloud-shade.js').createCloudShade>}} options
 */
export function createBuildings({ county, baseUrl, shade = null }) {
  const { scene, camera, controls, frame } = county, k = frame.k, base = new URL(baseUrl, location.href);
  const material = facadeMaterial(county.uniforms);
  const group = new THREE.Group(); scene.add(group);
  const tree = treeGeometry(1), farTree = treeGeometry(0), treeMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true });
  for (const m of [material, treeMaterial]) shade?.attach(m);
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
    import { pitchedRoof } from ${JSON.stringify(resolve('../flood-three-model.js'))};
    // Wall colours by kind: 0 house (stucco), 1 low commercial, 2 mid-rise, 3 tower, 4 warehouse and industrial
    const WALLS = [
      [[0.76, 0.71, 0.61], [0.70, 0.66, 0.58], [0.79, 0.74, 0.66], [0.68, 0.60, 0.50], [0.74, 0.71, 0.66], [0.66, 0.67, 0.63]],
      [[0.78, 0.74, 0.66], [0.70, 0.67, 0.61], [0.64, 0.55, 0.46], [0.82, 0.79, 0.72], [0.58, 0.50, 0.44]],
      [[0.72, 0.70, 0.66], [0.66, 0.63, 0.58], [0.76, 0.72, 0.64], [0.55, 0.47, 0.41]],
      [[0.42, 0.49, 0.54], [0.52, 0.56, 0.58], [0.66, 0.64, 0.60], [0.36, 0.42, 0.48]],
      [[0.74, 0.74, 0.72], [0.66, 0.67, 0.66], [0.70, 0.66, 0.60], [0.60, 0.62, 0.64]]];
    const PITCHED = [[0.36, 0.36, 0.37], [0.28, 0.28, 0.30], [0.44, 0.42, 0.40], [0.42, 0.33, 0.27], [0.56, 0.34, 0.25], [0.50, 0.44, 0.36]];
    const FLAT = [[0.58, 0.57, 0.54], [0.52, 0.52, 0.50], [0.64, 0.63, 0.59], [0.45, 0.44, 0.42]];
    // Illustrative yard trees: up to two per house, a few metres out from its walls, never inside a footprint (with the
    // crown's spread) or crowding another tree. Deterministic per building, so a tile looks the same every time it loads.
    // -> Float32Array [x, z, crown radius, tint] per tree, scene units.
    function yardTrees(houses, centre, boxes, k, seed) {
      const cell = 30 * k, grid = new Map(), key = (x, z) => Math.floor(x / cell) + ',' + Math.floor(z / cell);
      for (let b = 0; b < boxes.length / 4; b++) {
        const [x0, z0, x1, z1] = boxes.subarray(4 * b, 4 * b + 4);
        for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
          const kk = gx + ',' + gz; (grid.get(kk) ?? grid.set(kk, []).get(kk)).push(b);
        }
      }
      const out = [], placed = new Map(), rand = (b, i) => Math.abs(Math.sin(b * 78.233 + i * 12.9898 + seed) * 43758.5453) % 1;
      for (let h = 0; h < houses.length; h += 2) {
        const b = houses[h], cx = centre[2 * b], cz = centre[2 * b + 1], r = Math.sqrt(houses[h + 1] / Math.PI);
        for (let i = 0; i < 2; i++) {
          if (rand(b, i) < 0.25) continue;
          const angle = rand(b, i + 3) * 2 * Math.PI, crown = (2 + 2.2 * rand(b, i + 6)) * k, dist = r + crown + (1 + 3 * rand(b, i + 9)) * k;
          const x = cx + Math.cos(angle) * dist, z = cz + Math.sin(angle) * dist, clear = crown * 0.7;
          const hits = (grid.get(key(x, z)) ?? []).some(o => { const [x0, z0, x1, z1] = boxes.subarray(4 * o, 4 * o + 4); return x > x0 - clear && x < x1 + clear && z > z0 - clear && z < z1 + clear; });
          if (hits) continue;
          const near = placed.get(key(x, z)) ?? [];
          if (near.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < 0.8 * (pr + crown))) continue;
          near.push([x, z, crown]); placed.set(key(x, z), near);
          out.push(x, z, crown, rand(b, i + 12));
        }
      }
      return new Float32Array(out);
    }
    onmessage = ({ data: { id, buffer, fox, foy, k, defaultHeight } }) => {
      try {
        const view = new DataView(buffer), n = view.getUint32(8, true), nv = view.getUint32(12, true), ox = view.getFloat64(16, true), oy = view.getFloat64(24, true);
        const start = new Uint32Array(buffer, 32, n + 1), xy = new Float32Array(buffer, 32 + 4 * (n + 1), 2 * nv), height = new Float32Array(buffer, 32 + 4 * (n + 1) + 8 * nv, n);
        const pos = [], col = [], owner = [], index = [], fac = [], centre = new Float32Array(2 * n), houses = [], boxes = new Float32Array(4 * n);
        for (let b = 0; b < n; b++) {
          const ring = [];
          for (let v = start[b]; v < start[b + 1]; v++) ring.push([xy[2 * v] + ox - fox, -(xy[2 * v + 1] + oy - foy)]);
          centre[2 * b] = ring.reduce((s, p) => s + p[0], 0) / ring.length; centre[2 * b + 1] = ring.reduce((s, p) => s + p[1], 0) / ring.length;
          const h = (Number.isFinite(height[b]) ? height[b] : defaultHeight) * k, hash = Math.abs(Math.sin(b * 12.9898 + ox) * 43758.5453) % 1;
          // Stucco walls; pitched roofs from the shingle and tile colours common in Fresno; flat (mostly commercial) roofs in the
          // light greys of membrane and gravel roofing. Display colours, converted to linear for the material.
          const pick = (list, u) => list[Math.floor(u * list.length) % list.length], tone = (c, u) => c.map(v => (v * (0.92 + 0.16 * u)) ** 2.2);
          const area = Math.abs(ring.reduce((s, [x0, z0], j) => { const [x1, z1] = ring[(j + 1) % ring.length]; return s + x0 * z1 - x1 * z0; }, 0)) / 2 / (k * k);
          const metres = h / k, houseLike = metres < 9 && area < 600;
          const kind = metres >= 40 ? 3 : metres >= 12 ? 2 : area > 2500 ? 4 : houseLike ? 0 : 1;
          const wall = tone(pick(WALLS[kind], hash), (hash * 3) % 1), pitched = tone(pick(PITCHED, (hash * 7) % 1), (hash * 11) % 1), flat = tone(pick(FLAT, (hash * 5) % 1), (hash * 13) % 1);
          // Footprints come in either direction. Walls face outward only when the ring runs clockwise in (x, z) (negative
          // shoelace sum): the material draws front faces only, so an inward wall shows as a sliver of the far side.
          let turn = 0;
          for (let j = 0; j < ring.length; j++) { const [x0, z0] = ring[j], [x1, z1] = ring[(j + 1) % ring.length]; turn += x0 * z1 - x1 * z0; }
          if (turn > 0) ring.reverse();
          boxes.set([Math.min(...ring.map(p => p[0])), Math.min(...ring.map(p => p[1])), Math.max(...ring.map(p => p[0])), Math.max(...ring.map(p => p[1]))], 4 * b);
          // Walls: four vertices per edge, each carrying facade = (metres along the wall, metres above the ground, building
          // height, kind + seed) for the window shader; the run along the wall continues round the building.
          const m = ring.length, seed = Math.min(hash, 0.999);
          let along = 0;
          for (let j = 0; j < m; j++) {
            const [x0, z0] = ring[j], [x1, z1] = ring[(j + 1) % m], len = Math.hypot(x1 - x0, z1 - z0) / k, a = pos.length / 3;
            pos.push(x0, -3 * k, z0, x0, h, z0, x1, -3 * k, z1, x1, h, z1);
            for (let i = 0; i < 4; i++) col.push(...wall);
            owner.push(b, b, b, b);
            fac.push(along, -3, metres, kind + seed, along, metres, metres, kind + seed, along + len, -3, metres, kind + seed, along + len, metres, metres, kind + seed);
            index.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
            along += len;
          }
          const hip = pitchedRoof(ring, { maxArea: 600 * k * k }), r0 = pos.length / 3;
          const roofFacade = () => fac.push(0, metres + 2, metres, kind + seed); // above the building height: a roof
          if (hip) houses.push(b, Math.abs(turn) / 2);
          if (hip) for (let i = 0; i < hip.length; i += 3) { pos.push(hip[i], h + hip[i + 1], hip[i + 2]); col.push(...pitched); owner.push(b); roofFacade(); index.push(r0 + i / 3); }
          else {
            // flat roof: its own vertices in the roof colour (sharing the wall tops gave flat roofs the wall colour), facing up
            for (const [x, z] of ring) { pos.push(x, h, z); col.push(...flat); owner.push(b); roofFacade(); }
            for (const [a, b2, c] of THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
              const [ax, az] = ring[a], [bx, bz] = ring[b2], [cx, cz] = ring[c];
              (bz - az) * (cx - ax) - (bx - ax) * (cz - az) >= 0 ? index.push(r0 + a, r0 + b2, r0 + c) : index.push(r0 + a, r0 + c, r0 + b2);
            }
          }
        }
        const trees = yardTrees(houses, centre, boxes, k, ox);
        const out = { id, n, position: new Float32Array(pos), color: new Float32Array(col), facade: new Float32Array(fac), owner: new Uint32Array(owner), index: new Uint32Array(index), centre, trees };
        postMessage(out, [out.position.buffer, out.color.buffer, out.facade.buffer, out.owner.buffer, out.index.buffer, out.centre.buffer, out.trees.buffer]);
      } catch (error) { postMessage({ id, error: String(error) }); }
    };`], { type: 'text/javascript' })), { type: 'module' });
  const jobs = new Map(); let jobId = 0;
  worker.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); data.error ? j.reject(Error(data.error)) : j.resolve(data); };
  const buildInWorker = buffer => new Promise((resolve, reject) => { const id = ++jobId; jobs.set(id, { resolve, reject }); worker.postMessage({ id, buffer, fox: frame.ox, foy: frame.oy, k, defaultHeight: DEFAULT_HEIGHT }, [buffer]); });

  /** Seat each building on the terrain: relative heights from the worker plus the ground under its centre. */
  function seat(t) {
    t.seatedAt = county.terrain.revision; t.lastSeat = performance.now();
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
    seatTrees(t);
  }
  /** The tile's yard trees as two instanced meshes, near (full crowns) and far (20-face crowns), filled by sortTrees.
   *  Unit tree: crown radius 0.35, top at 1, scaled by height. */
  function treesFrom(trees) {
    const count = trees.length / 4;
    if (!count) return null;
    const group = new THREE.Group(), near = new THREE.InstancedMesh(tree, treeMaterial, count), far = new THREE.InstancedMesh(farTree, treeMaterial, count);
    near.count = far.count = 0;
    near.castShadow = far.castShadow = near.receiveShadow = true;
    group.add(near, far); group.userData = { near, far, ground: new Float32Array(count), at: null };
    return group;
  }
  function seatTrees(t) {
    if (!t.treeMesh) return;
    const { trees } = t, ground = t.treeMesh.userData.ground;
    for (let i = 0; i < ground.length; i++) ground[i] = county.terrain.groundAt(trees[4 * i], trees[4 * i + 1]) ?? 0;
    t.treeMesh.userData.at = null; // re-sort with the new heights
  }
  const treeMatrix = new THREE.Matrix4(), treeColor = new THREE.Color();
  /** Split the tile's trees by ground distance from the view target (scene x, z); skipped while the target stays put. */
  function sortTrees(t, tx, tz) {
    const u = t.treeMesh.userData, { near, far, ground } = u, trees = t.trees, r = TREE_DETAIL * k;
    if (u.at && Math.hypot(u.at[0] - tx, u.at[1] - tz) < 0.15 * r) return;
    u.at = [tx, tz]; near.count = far.count = 0;
    for (let i = 0; i < ground.length; i++) {
      const x = trees[4 * i], z = trees[4 * i + 1], h = trees[4 * i + 2] / 0.35 * 0.95, tint = trees[4 * i + 3];
      const mesh = Math.hypot(x - tx, z - tz) < r ? near : far, j = mesh.count++;
      mesh.setMatrixAt(j, treeMatrix.makeScale(h, h, h).setPosition(x, ground[i], z));
      mesh.setColorAt(j, treeColor.setRGB(0.78 + 0.3 * tint, 0.95 + 0.1 * (1 - tint), 0.7 + 0.25 * tint)); // olive to deep green
    }
    for (const mesh of [near, far]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; mesh.computeBoundingSphere(); } // culled by their own extent
  }
  function meshFrom(parts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(parts.position, 3));
    g.setAttribute('color', new THREE.BufferAttribute(parts.color, 3));
    g.setAttribute('facade', new THREE.BufferAttribute(parts.facade, 4));
    g.setIndex(new THREE.BufferAttribute(parts.index, 1));
    const relative = new Float32Array(parts.owner.length), { position: p, owner, centre } = parts;
    let reach = 0;
    for (let v = 0; v < relative.length; v++) {
      relative[v] = p[3 * v + 1];
      reach = Math.max(reach, Math.abs(p[3 * v + 1]), Math.abs(p[3 * v] - centre[2 * owner[v]]), Math.abs(p[3 * v + 2] - centre[2 * owner[v] + 1]));
    }
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return { mesh, trees: parts.trees, treeMesh: treesFrom(parts.trees), parts: { relative, owner, centre, n: parts.n, reach: reach * Math.SQRT2 } };
  }

  async function load(key) {
    const t = tiles.get(key) ?? { mesh: null, rounds: 0, built: 0 };
    Object.assign(t, { state: 'loading', used: performance.now() }); t.rounds++;
    tiles.set(key, t); inflight++;
    try {
      const response = await fetchWithRetry(new URL(`${Z}/${key}.bin.gz`, base), undefined, { onRetry: pause });
      const built = meshFrom(await buildInWorker(await inflate(response)));
      Object.assign(t, built); seat(t); t.built = performance.now(); group.add(t.mesh); if (t.treeMesh) t.mesh.add(t.treeMesh); t.state = 'ready';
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
        if (t.treeMesh) {
          t.treeMesh.visible = d < TREES_WITHIN && Math.hypot(-HALF + (x + 0.5) * size - cx, HALF - (y + 0.5) * size - cy) / k < TREE_TILES;
          if (t.treeMesh.visible) sortTrees(t, controls.target.x, controls.target.z);
        }
        if (t.state !== 'failed' || t.rounds >= MAX_TILE_ROUNDS || now < t.retryAt) continue;
      }
      wanted.push([Math.hypot(-HALF + (x + 0.5) * size - cx, HALF - (y + 0.5) * size - cy), key]);
    }
    wanted.sort((a, b) => a[0] - b[0]);
    if (now >= pausedUntil) for (const [, key] of wanted) { if (inflight >= MAX_INFLIGHT) break; load(key); }
    // re-seat on finer terrain, and drop tiles unused for a while
    for (const [key, t] of tiles) {
      // re-seat on the terrain as it refines (or coarsens): a second after loading settles, or every 3 s while it keeps loading
      if (t.state === 'ready' && t.mesh?.visible && t.seatedAt !== county.terrain.revision && now - (t.lastSeat ?? 0) > (county.terrain.idle ? 1000 : 3000)) seat(t);
      if (now - t.used > 20_000 && t.mesh) { group.remove(t.mesh); t.mesh.geometry.dispose(); for (const m of t.treeMesh?.children ?? []) m.dispose(); tiles.delete(key); }
      else if (t.mesh && now - t.used > 100) t.mesh.visible = false;
    }
  });
  return { group, manifest, dispose() { worker.terminate(); for (const t of tiles.values()) { t.mesh?.geometry.dispose(); for (const m of t.treeMesh?.children ?? []) m.dispose(); } material.dispose(); tree.dispose(); farTree.dispose(); treeMaterial.dispose(); scene.remove(group); } };
}

/** Low-poly shade tree, 1 unit tall (crown of 80 faces at detail 1, 20 at detail 0): a tapered trunk and a slightly flattened, lumpy crown, coloured per vertex. */
function treeGeometry(detail) {
  const trunk = new THREE.CylinderGeometry(0.025, 0.04, 0.5, 5, 1, true).translate(0, 0.25, 0).toNonIndexed(); // no end caps: never seen
  const crown = new THREE.IcosahedronGeometry(0.35, detail); // already non-indexed
  const p = crown.attributes.position;
  for (let i = 0; i < p.count; i++) { // lumps: push vertices in or out by a fixed pattern, flatten the base a little
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = 1 + 0.12 * Math.sin(7 * x + 5 * z + 3 * y);
    p.setXYZ(i, x * f, (y < 0 ? y * 0.75 : y) * f * 0.95, z * f);
  }
  crown.translate(0, 0.65, 0);
  const parts = [[trunk, [0.25, 0.18, 0.12]], [crown, [0.16, 0.24, 0.10]]], n = parts.reduce((a, [g]) => a + g.attributes.position.count, 0);
  const position = new Float32Array(3 * n), color = new Float32Array(3 * n);
  let o = 0;
  for (const [g, rgb] of parts) {
    position.set(g.attributes.position.array, 3 * o);
    for (let i = 0; i < g.attributes.position.count; i++) color.set(rgb.map(c => c ** 2.2), 3 * (o + i));
    o += g.attributes.position.count; g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Building material: three's standard lighting (sun, shadows, sky, fog) with facades drawn in the shader from the worker's
 * facade attribute, after Living Boston's building shader (MIT, web/src/engine/buildings.ts): rows of windows by floor,
 * floors that merge into bands of glazing where windows get too small to resolve, darker wall feet (ambient occlusion),
 * glass that reflects the sky on towers, and windows lit at night by a typical day for homes and offices. Windows and their
 * lights are illustrative: they follow the building's height and kind, not its real openings or occupancy.
 * @param {{uNight: {value: number}, uHour: {value: number}}} [shared]
 */
export function facadeMaterial(shared = { uNight: { value: 0 }, uHour: { value: 12 } }) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, flatShading: true });
  material.customProgramCacheKey = () => 'county-facade';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 facade; varying vec4 vFacade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = facade;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vFacade; uniform float uNight, uHour;
        float fHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float fGlass = 0.; vec3 fLight = vec3(0.);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float H = vFacade.z, v = vFacade.y, u = vFacade.x, kind = floor(vFacade.w + 1e-3), seed = fract(vFacade.w + 1e-3);
          if (v <= H + .5) {
            // floor height, window pitch, window width and height as fractions of the bay, by kind
            float fh = kind < .5 ? 3. : kind < 1.5 ? 3.6 : kind < 2.5 ? 3.5 : kind < 3.5 ? 3.8 : 6.;
            float ww = kind < .5 ? 3.4 : kind < 1.5 ? 3.2 : kind < 2.5 ? 2.6 : kind < 3.5 ? 1.6 : 7.;
            float wf = kind < .5 ? .30 : kind < 1.5 ? .62 : kind < 2.5 ? .55 : kind < 3.5 ? .9 : .28;
            float wh = kind < .5 ? .40 : kind < 1.5 ? .55 : kind < 2.5 ? .55 : kind < 3.5 ? .84 : .22;
            vec2 c = vec2(u / ww, v / fh), fr = fract(c) - .5, id = floor(c), aa = max(fwidth(c), vec2(1e-4));
            float wx = 1. - smoothstep(wf * .5 - aa.x, wf * .5 + aa.x, abs(fr.x));
            float wy = 1. - smoothstep(wh * .5 - aa.y, wh * .5 + aa.y, abs(fr.y + .05));
            // shop fronts: the ground floor of commercial blocks is mostly glass
            if (kind > .5 && kind < 2.5 && v < fh) { wx = 1. - smoothstep(.46 - aa.x, .46 + aa.x, abs(fr.x)); wy = 1. - smoothstep(.36 - aa.y, .36 + aa.y, abs(fr.y + .08)); }
            float inWall = step(.3, v) * step(v, H - .7);
            float lod = 1. - smoothstep(.22, .55, max(aa.x, aa.y)); // too small to draw: average them into bands
            float win = mix(wf * wh, wx * wy, lod) * inWall;
            vec3 glass = kind > 2.5 ? mix(vec3(.12, .17, .22), vec3(.25, .31, .36), seed) : mix(vec3(.09, .10, .11), vec3(.20, .23, .25), seed);
            diffuseColor.rgb = mix(diffuseColor.rgb, glass, win * .9);
            diffuseColor.rgb *= mix(.55, 1., smoothstep(-1., 5., v)); // wall feet darken toward the ground
            diffuseColor.rgb *= 1. + .05 * (fHash(vec2(id.y, seed * 91.)) - .5) * lod; // floors differ slightly
            fGlass = win * (kind > 2.5 ? 1. : .45);
            // who is in at this hour: homes in the evening, offices by day with a few late floors
            float home = smoothstep(16.5, 19., uHour) * (1. - smoothstep(22., 24.5, uHour)) + smoothstep(5.5, 7., uHour) * (1. - smoothstep(7.5, 9., uHour)) * .6 + (1. - smoothstep(0., 1.5, uHour)) * .25;
            float office = smoothstep(6.5, 8.5, uHour) * (1. - smoothstep(17.5, 21., uHour)) + .12;
            float occ = kind < .5 ? home * .5 + .05 : office * .55 + .05;
            occ *= mix(.15, 1.2, smoothstep(.15, .6, fract(seed * 29.3))); // some buildings are simply dark
            float on = step(fHash(id + seed * 311.), occ);
            vec3 lamp = kind < .5 ? mix(vec3(1., .58, .26), vec3(1., .77, .5), fHash(id + 7.)) : mix(vec3(1., .84, .6), vec3(.82, .9, 1.), step(.6, fHash(vec2(id.y, seed))));
            fLight = lamp * mix(occ * .7, on, lod) * win * uNight * 1.8;
            // shops glow at street level
            if (kind > .5 && kind < 2.5 && v < 3.6) fLight += vec3(1., .78, .5) * win * uNight * step(.4, fHash(vec2(floor(u / 7.), seed))) * .9;
          } else diffuseColor.rgb *= .94 + .1 * fHash(floor(vFacade.xy) + seed); // roofs: a little texture
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .12, fGlass);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += fLight;');
  };
  return material;
}
