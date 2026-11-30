import { pointInRings } from './power-geometry.js';
import { matchPowerCircuit } from './power-network-model.js';

/** How a utility line reads on the 3D map. Nothing here is live switching data:
 * - off: the segment lies inside an active outage or PSPS shutoff area the utility published, or its circuit is the
 *   exact circuit an SCE PSPS record names. Inside the published area, not confirmed de-energized.
 * - watch: inside a PSPS warning or consideration area.
 * - live: no published outage or PSPS area covers it. Not confirmation of power.
 * - stale: the line reference itself is overdue or failed; drawn without glow. */
export const LINE_STATES = Object.freeze({
  live: { label: 'No published outage here', color: '#8fe9ff' },
  watch: { label: 'Inside a PSPS warning / consideration area', color: '#ffc46b' },
  off: { label: 'Inside a published outage / PSPS shutoff area', color: '#4d5660' },
  stale: { label: 'Line reference overdue', color: '#a5afb8' },
});
/** Estimated conductor height above ground for display; not surveyed. */
export const LINE_HEIGHT_M = Object.freeze({ line: 30, circuit: 12 });
const OFF = new Set(['psps', 'outage']), WATCH = new Set(['warning', 'consideration']);
const M_PER_DEG = 111320;

/** Douglas-Peucker in metres (local equirectangular). Keeps endpoints; display only. */
export function simplifyPath(path, tolerance = 15) {
  if (path.length < 3) return path;
  const lat = path[0][1] * Math.PI / 180, sx = M_PER_DEG * Math.cos(lat), keep = new Uint8Array(path.length);
  keep[0] = keep[path.length - 1] = 1;
  const stack = [[0, path.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = path[a][0] * sx, ay = path[a][1] * M_PER_DEG, bx = path[b][0] * sx, by = path[b][1] * M_PER_DEG;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    let far = -1, worst = tolerance;
    for (let i = a + 1; i < b; i++) {
      const px = path[i][0] * sx, py = path[i][1] * M_PER_DEG;
      const d = len === 1 && !dx && !dy ? Math.hypot(px - ax, py - ay) : Math.abs(dy * (px - ax) - dx * (py - ay)) / len;
      if (d > worst) { worst = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return path.filter((_, i) => keep[i]);
}

const box = rings => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1]; };

/** Split each utility line into runs by published outage / PSPS area, simplified for drawing.
 * @param {{collection:object, rows:object[], snapshot?:object|null, now?:number, tolerance?:number}} input
 * collection: loadPowerNetwork().collection · rows: utility outage / PSPS rows (Classic shape) · snapshot: network snapshot */
export function powerLineStates({ collection, rows = [], snapshot = null, now = Date.now(), tolerance = 15 }) {
  const areas = [];
  for (const r of rows) {
    const state = OFF.has(r.status) ? 'off' : WATCH.has(r.status) ? 'watch' : null;
    if (!state) continue;
    for (const g of r.geometries || []) if (g.rings?.length) areas.push({ state, rings: g.rings, box: box(g.rings), name: `${r.utility} · ${r.name}` });
  }
  // Exact SCE PSPS circuit matches dim the whole circuit, wherever it runs.
  const circuits = new Map();
  if (snapshot) for (const r of rows) {
    if (r.utility !== 'SCE' || !(OFF.has(r.status) || WATCH.has(r.status))) continue;
    const m = matchPowerCircuit(r, snapshot, now);
    if (m.state === 'matched') for (const c of m.circuits) {
      const state = OFF.has(r.status) ? 'off' : 'watch';
      if (circuits.get(c.key) !== 'off') circuits.set(c.key, state);
    }
  }
  const at = (x, y) => { let s = null;
    for (const a of areas) if (x >= a.box[0] && x <= a.box[2] && y >= a.box[1] && y <= a.box[3] && pointInRings([x, y], a.rings)) { if (a.state === 'off') return 'off'; s = 'watch'; }
    return s; };
  const features = [], counts = { live: 0, watch: 0, off: 0, stale: 0 };
  for (const f of collection?.features || []) {
    const p = f.properties || {};
    if (f.geometry?.type !== 'MultiLineString') { features.push(f); continue; }
    const stale = p.color === '#a5afb8', whole = circuits.get(p.id);
    const height = LINE_HEIGHT_M[p.network] ?? LINE_HEIGHT_M.circuit;
    const runs = [];
    for (const path of f.geometry.coordinates) {
      // States come from the published vertices; each run is simplified afterwards, so a boundary is never smoothed away.
      let run = null;
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i], b = path[i + 1];
        const state = stale ? 'stale' : whole || at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) || 'live';
        if (!run || run.state !== state) { run = { state, path: [a] }; runs.push(run); }
        run.path.push(b);
      }
    }
    // One feature per line and state, so a circuit stays a handful of features however it is split.
    const byState = new Map();
    for (const run of runs) { if (!byState.has(run.state)) byState.set(run.state, []); byState.get(run.state).push(simplifyPath(run.path, tolerance)); }
    for (const [state, list] of byState) {
      counts[state]++;
      features.push({ type: 'Feature', id: `${f.id}:${state}`, geometry: { type: 'MultiLineString', coordinates: list },
        properties: { ...p, id: p.id, glow: state, height, color: LINE_STATES[state].color, dashed: state === 'off' || p.dashed,
          name: `${p.name} · ${LINE_STATES[state].label}`, circuitMatch: !!whole } });
    }
  }
  return { type: 'FeatureCollection', features, counts, areas: areas.length, circuitMatches: circuits.size };
}
