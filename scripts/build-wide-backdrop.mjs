/** Build site/data/wide-backdrop.json: coastlines, country and US state borders for the wide weather view.
 *  Natural Earth 1:50m (public domain) and US Census states, from the npm packages world-atlas 2.0.2 and us-atlas 3.0.1 (ISC).
 *  Borders do not change, so the result is committed and this runs only when the area or detail should change:
 *    node scripts/build-wide-backdrop.mjs <world-atlas/countries-50m.json> <us-atlas/states-10m.json> <topojson-client.js> */
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [countriesFile, statesFile, clientFile] = process.argv.slice(2);
if (!clientFile) throw Error('Usage: build-wide-backdrop.mjs <countries-50m.json> <states-10m.json> <topojson-client.js>');
const { merge, mesh } = createRequire(import.meta.url)(resolve(clientFile));
const countries = JSON.parse(await readFile(countriesFile)), states = JSON.parse(await readFile(statesFile));
/** The drawn area: past the GFS weather on every side, so the map does not end where the weather does. */
const BOUNDS = [-180, 5, -60, 72], KEEP = 0.12, SMALLEST = 0.35; // degrees

const near = ([x, y]) => x >= BOUNDS[0] - 1 && x <= BOUNDS[2] + 1 && y >= BOUNDS[1] - 1 && y <= BOUNDS[3] + 1;
/** Drop points closer than KEEP to the line between their kept neighbours (Douglas-Peucker). */
function simplify(points, tolerance = KEEP) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length), stack = [[0, points.length - 1]];
  keep[0] = keep[points.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = points[a], [bx, by] = points[b], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = l ? Math.min(1, Math.max(0, ((points[i][0] - ax) * dx + (points[i][1] - ay) * dy) / l)) : 0;
      const d = Math.hypot(points[i][0] - ax - t * dx, points[i][1] - ay - t * dy);
      if (d > far) { far = d; at = i; }
    }
    if (far > tolerance) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}
const round = points => points.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
const size = points => Math.max(...[0, 1].map(i => Math.max(...points.map(p => p[i])) - Math.min(...points.map(p => p[i]))));
/** Clip a ring to the area so far-away coast costs nothing (Sutherland-Hodgman). */
function clip(ring) {
  const edges = [[0, BOUNDS[0], 1], [0, BOUNDS[2], -1], [1, BOUNDS[1], 1], [1, BOUNDS[3], -1]];
  return edges.reduce((points, [axis, limit, sign]) => points.flatMap((p, i) => {
    const q = points[(i + points.length - 1) % points.length], inside = v => (v[axis] - limit) * sign >= 0;
    const cross = () => { const t = (limit - q[axis]) / (p[axis] - q[axis]); return [q[0] + t * (p[0] - q[0]), q[1] + t * (p[1] - q[1])]; };
    return inside(p) ? (inside(q) ? [p] : [cross(), p]) : inside(q) ? [cross()] : [];
  }), ring);
}
const land = merge(countries, countries.objects.countries.geometries).coordinates.flat()
  .map(ring => clip(ring.slice(0, -1))).filter(ring => ring.length > 2 && size(ring) > SMALLEST)
  .map(ring => round(simplify([...ring, ring[0]]))).filter(ring => ring.length > 3);
const lines = object => object.coordinates.flatMap(line => { // split where a line leaves the area
  const runs = [[]];
  for (const p of line) near(p) ? runs.at(-1).push(p) : runs.at(-1).length && runs.push([]);
  return runs.filter(run => run.length > 1).map(run => round(simplify(run)));
});
const doc = {
  source: 'Natural Earth 1:50m (public domain) via world-atlas 2.0.2; US Census states via us-atlas 3.0.1', bounds: BOUNDS,
  land, countries: lines(mesh(countries, countries.objects.countries, (a, b) => a !== b)), states: lines(mesh(states, states.objects.states, (a, b) => a !== b)),
};
const body = JSON.stringify(doc);
await writeFile(new URL('../site/data/wide-backdrop.json', import.meta.url), body);
console.log(`land ${land.length} rings, borders ${doc.countries.length} + ${doc.states.length} lines, ${Math.round(body.length / 1024)} KB`);
