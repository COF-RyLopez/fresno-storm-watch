/** Pure helpers for flood-scenario-3js.js: footprint binaries, depth from the coloured depth PNGs, elevation tiles. */

/** footprints-3js.bin (already gunzipped) -> typed views; layout in scripts/build-flood-footprints-3js.py. */
export function parseFootprints(buffer) {
  const view = new DataView(buffer);
  if (String.fromCharCode(...new Uint8Array(buffer, 0, 4)) !== 'FP3J' || view.getUint32(4, true) !== 1) throw new Error('Not a footprints-3js v1 file');
  const n = view.getUint32(8, true), nv = view.getUint32(12, true);
  let at = 32;
  const take = (Type, count) => { const a = new Type(buffer, at, count); at += count * 4; return a; };
  const start = take(Uint32Array, n + 1), xy = take(Float32Array, 2 * nv), attr = take(Float32Array, 5 * n), fd = take(Int32Array, n);
  return { n, nv, origin: [view.getFloat64(16, true), view.getFloat64(24, true)], start, xy, attr, fd };
}

/** Depth (ft) of a legend colour: the nearest point on the legend's RGBA ramp. The depth PNGs are that ramp quantized to a
 *  64-colour palette (within ~2 RGBA units), so this recovers depth to about a quarter foot. Transparent is dry (0). */
export function legendDepth(legend) {
  const segs = legend.slice(1).map((b, k) => {
    const A = legend[k].rgba, d = b.rgba.map((v, i) => v - A[i]);
    return { A, d, dd: d.reduce((s, v) => s + v * v, 0), f0: legend[k].ft, f1: b.ft };
  });
  return (r, g, b, a) => {
    if (a === 0) return 0;
    const c = [r, g, b, a];
    let best = Infinity, ft = 0;
    for (const { A, d, dd, f0, f1 } of segs) {
      const u = Math.min(1, Math.max(0, c.reduce((s, v, i) => s + (v - A[i]) * d[i], 0) / dd));
      const e = c.reduce((s, v, i) => s + (v - A[i] - u * d[i]) ** 2, 0);
      if (e < best) { best = e; ft = f0 + u * (f1 - f0); }
    }
    return ft;
  };
}

export const DEPTH_STEPS_PER_FT = 12; // R8 depth texture: 0..21 ft in 1/12 ft steps

/** RGBA pixels of a depth PNG -> Uint8Array of depth * DEPTH_STEPS_PER_FT, one byte per pixel (each palette colour solved once). */
export function decodeDepth(rgba, toFt) {
  const out = new Uint8Array(rgba.length / 4), memo = new Map();
  for (let p = 0, q = 0; q < out.length; p += 4, q++) {
    if (rgba[p + 3] === 0) continue;
    const key = (rgba[p] << 24 | rgba[p + 1] << 16 | rgba[p + 2] << 8 | rgba[p + 3]) >>> 0;
    let v = memo.get(key);
    if (v === undefined) memo.set(key, v = Math.min(255, Math.max(1, Math.round(toFt(rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3]) * DEPTH_STEPS_PER_FT))));
    out[q] = v;
  }
  return out;
}

const WORLD = 2 * Math.PI * 6378137, HALF = WORLD / 2;
/** XYZ tile columns/rows at zoom z covering an EPSG:3857 extent, and the extent those tiles span. */
export function tileRange({ xmin, ymin, xmax, ymax }, z) {
  const size = WORLD / 2 ** z;
  const x0 = Math.floor((xmin + HALF) / size), x1 = Math.floor((xmax + HALF) / size);
  const y0 = Math.floor((HALF - ymax) / size), y1 = Math.floor((HALF - ymin) / size);
  return { x0, x1, y0, y1, span: { xmin: x0 * size - HALF, xmax: (x1 + 1) * size - HALF, ymin: HALF - (y1 + 1) * size, ymax: HALF - y0 * size } };
}

/** Terrarium-encoded elevation tile pixel -> metres. */
export const terrarium = (r, g, b) => r * 256 + g + b / 256 - 32768;

/** Bilinear sample of a row-major grid (row 0 = north) at fractional column u, row v. */
export function sampleGrid(grid, w, h, u, v) {
  const x = Math.min(Math.max(u, 0), w - 1), y = Math.min(Math.max(v, 0), h - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1), fx = x - x0, fy = y - y0;
  const top = grid[y0 * w + x0] * (1 - fx) + grid[y0 * w + x1] * fx, bottom = grid[y1 * w + x0] * (1 - fx) + grid[y1 * w + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

/** Hip roof for a near-rectangular footprint, on its minimum-area bounding rectangle (so the eaves overhang the walls a
 *  little): 18 vertices [x, rise, z] (rise above the eaves), or null to keep a flat roof (irregular, many-sided or large
 *  footprints: mostly commercial). pts are [x, z] pairs; maxArea is in the same units squared. */
export function hipRoof(pts, { minFill = 0.88, maxVerts = 16, maxArea = 600, pitch = 5 / 12 } = {}) {
  const m = pts.length;
  if (m < 4 || m > maxVerts) return null;
  let area = 0;
  for (let i = 0; i < m; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % m]; area += x0 * z1 - x1 * z0; }
  area = Math.abs(area) / 2;
  if (area > maxArea) return null;
  let best = null;
  for (let i = 0; i < m; i++) { // the minimum-area rectangle has a side along one of the polygon's edges (convex hull edges suffice)
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % m], L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 1e-9) continue;
    const u = [(x1 - x0) / L, (z1 - z0) / L], v = [-u[1], u[0]];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of pts) {
      const a = x * u[0] + z * u[1], b = x * v[0] + z * v[1];
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const A = (a1 - a0) * (b1 - b0);
    if (!best || A < best.A) best = { A, u, v, ca: (a0 + a1) / 2, cb: (b0 + b1) / 2, ha: (a1 - a0) / 2, hb: (b1 - b0) / 2 };
  }
  if (!best || area / best.A < minFill) return null;
  let { u, v, ca, cb, ha, hb } = best;
  const c = [u[0] * ca + v[0] * cb, u[1] * ca + v[1] * cb];
  if (ha < hb) [u, v, ha, hb] = [v, u, hb, ha]; // ridge along the long axis
  const rise = hb * pitch, r = ha - hb;
  const P = (a, b, y = 0) => [c[0] + u[0] * a + v[0] * b, y, c[1] + u[1] * a + v[1] * b];
  const [ppp, pmp, ppm, pmm, rp, rm] = [P(ha, hb), P(-ha, hb), P(ha, -hb), P(-ha, -hb), P(r, 0, rise), P(-r, 0, rise)];
  const tris = [[ppp, pmp, rm], [ppp, rm, rp], [ppm, pmm, rm], [ppm, rm, rp], [ppm, ppp, rp], [pmm, pmp, rm]];
  // Every face points up (counter-clockwise seen from above), so a front-face-only material shows every slope: opposite
  // slopes listed in the same order otherwise face opposite ways, and half the roof disappears.
  for (const t of tris) if (upward(t) < 0) [t[1], t[2]] = [t[2], t[1]];
  return new Float32Array(tris.flat(2));
}

/** Pitched roof for a house footprint: a hip roof on a near-rectangle, or, on a square-cornered house (L, T, U, a garage
 *  wing), overlapping hip roofs on the rectangles that make it up, meeting in valleys as cross-gabled roofs do. Returns
 *  triangles (x, rise, z) like hipRoof, or null to keep the roof flat. */
export function pitchedRoof(pts, { maxArea = 600, ...options } = {}) {
  return hipRoof(pts, { maxArea, ...options }) ?? wingRoof(pts, { maxArea: maxArea * 1.5, pitch: options.pitch });
}

/** Footprint ring without repeated points or straight-through vertices (turns under `degrees`). */
export function simplifyRing(pts, degrees = 12) {
  let ring = pts.filter((p, i) => Math.hypot(p[0] - pts[(i + 1) % pts.length][0], p[1] - pts[(i + 1) % pts.length][1]) > 1e-6);
  for (let changed = true; changed && ring.length > 3;) {
    changed = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(i + ring.length - 1) % ring.length], b = ring[i], c = ring[(i + 1) % ring.length];
      const t1 = Math.atan2(b[1] - a[1], b[0] - a[0]), t2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
      const turn = Math.abs(((t2 - t1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      if (turn < degrees * Math.PI / 180) { ring = ring.filter((_, j) => j !== i); changed = true; break; }
    }
  }
  return ring;
}

/** Square-cornered footprint (6-16 near-right-angle corners) -> hip roofs on at most `maxRects` overlapping rectangles that
 *  together cover it exactly, or null. Coordinates are snapped to a grid of the footprint's own edge lines; each rectangle
 *  is the largest one inside the footprint that still covers new ground (greedy), so an L gets its two full-length arms. */
export function wingRoof(pts, { maxArea = 900, pitch = 5 / 12, squareDegrees = 12, maxRects = 4 } = {}) {
  const ring = simplifyRing(pts), m = ring.length;
  if (m < 6 || m > 16 || m % 2) return null;
  let area = 0;
  for (let i = 0; i < m; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % m]; area += x0 * z1 - x1 * z0; }
  area = Math.abs(area) / 2;
  if (area > maxArea) return null;
  let u = null, longest = 0;
  for (let i = 0; i < m; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % m], L = Math.hypot(x1 - x0, z1 - z0); if (L > longest) { longest = L; u = [(x1 - x0) / L, (z1 - z0) / L]; } }
  const v = [-u[1], u[0]], tol = Math.sin(squareDegrees * Math.PI / 180);
  for (let i = 0; i < m; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % m], L = Math.hypot(x1 - x0, z1 - z0), along = Math.abs(((x1 - x0) * u[0] + (z1 - z0) * u[1]) / L);
    if (Math.min(along, Math.sqrt(Math.max(0, 1 - along * along))) > tol) return null;
  }
  const ab = ring.map(([x, z]) => [x * u[0] + z * u[1], x * v[0] + z * v[1]]);
  const extent = Math.min(Math.max(...ab.map(p => p[0])) - Math.min(...ab.map(p => p[0])), Math.max(...ab.map(p => p[1])) - Math.min(...ab.map(p => p[1])));
  // grid lines: each axis's corner coordinates, merged when closer than 4% of the footprint's short side
  const lines = values => values.sort((a, b) => a - b).reduce((out, x) => (out.length && x - out.at(-1).at(-1) < 0.04 * extent ? out.at(-1).push(x) : out.push([x]), out), []).map(g => g.reduce((a, b) => a + b) / g.length);
  const A = lines(ab.map(p => p[0])), B = lines(ab.map(p => p[1])), na = A.length - 1, nb = B.length - 1;
  if (na < 1 || nb < 1) return null;
  const snap = (x, axis) => axis.reduce((best, y) => Math.abs(y - x) < Math.abs(best - x) ? y : best);
  const poly = ab.map(([a, b]) => [snap(a, A), snap(b, B)]);
  const inside = (a, b) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [ai, bi] = poly[i], [aj, bj] = poly[j]; if ((bi > b) !== (bj > b) && a < ((aj - ai) * (b - bi)) / (bj - bi) + ai) c = !c; } return c; };
  const cellIn = [], covered = [];
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) { cellIn.push(inside((A[i] + A[i + 1]) / 2, (B[j] + B[j + 1]) / 2)); covered.push(false); }
  const cellArea = (i, j) => (A[i + 1] - A[i]) * (B[j + 1] - B[j]);
  let snapped = 0;
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) if (cellIn[i * nb + j]) snapped += cellArea(i, j);
  if (Math.abs(snapped - area) > 0.12 * area) return null; // snapping changed the shape: not a square-cornered house
  const rects = [];
  for (;;) {
    let best = null;
    for (let i0 = 0; i0 < na; i0++) for (let i1 = i0; i1 < na; i1++) for (let j0 = 0; j0 < nb; j0++) for (let j1 = j0; j1 < nb; j1++) {
      let ok = true, fresh = 0;
      for (let i = i0; ok && i <= i1; i++) for (let j = j0; j <= j1; j++) { if (!cellIn[i * nb + j]) { ok = false; break; } if (!covered[i * nb + j]) fresh += cellArea(i, j); }
      if (!ok || !fresh) continue;
      const total = (A[i1 + 1] - A[i0]) * (B[j1 + 1] - B[j0]);
      if (!best || fresh > best.fresh || (fresh === best.fresh && total > best.total)) best = { i0, i1, j0, j1, fresh, total };
    }
    if (!best) break;
    const { i0, i1, j0, j1 } = best;
    if (rects.length === maxRects || Math.min(A[i1 + 1] - A[i0], B[j1 + 1] - B[j0]) < 0.15 * extent) return null; // too many, or a sliver
    rects.push([A[i0], A[i1 + 1], B[j0], B[j1 + 1]]);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) covered[i * nb + j] = true;
  }
  if (rects.length < 2) return null;
  const xz = (a, b) => [a * u[0] + b * v[0], a * u[1] + b * v[1]];
  const roofs = rects.map(([p0, p1, q0, q1]) => hipRoof([xz(p0, q0), xz(p1, q0), xz(p1, q1), xz(p0, q1)], { maxArea: Infinity, minFill: 0, pitch }));
  if (roofs.some(r => !r)) return null;
  const out = new Float32Array(roofs.reduce((n, r) => n + r.length, 0));
  roofs.reduce((o, r) => { out.set(r, o); return o + r.length; }, 0);
  return out;
}

/** y component of a triangle's (unnormalised) normal in three.js winding: positive when it faces up. */
function upward([a, b, c]) {
  return (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
}
