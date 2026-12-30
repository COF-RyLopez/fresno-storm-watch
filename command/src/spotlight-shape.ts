type Ring = [number, number][];
/** Joins shapes that touch into one. */
type Union = (...shapes: any[]) => Ring[][];
const WORLD: Ring = [[-179, -80], [179, -80], [179, 84], [-179, 84], [-179, -80]];
const KM = 1 / 111.2;

/** What to light and what to darken around it. Alerts often cover zones that share an edge; cut out one by one, those edges tear the dark
 *  part open, so the zones are joined first. When that fails they are used as they came: a rough edge is better than no alert. */
export function litShape(geometries: any[], union: Union | null): { shape: any; mask: any } | null {
  const polygons: Ring[][] = geometries.flatMap(g => g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []);
  if (!polygons.length) return null;
  let joined = polygons;
  if (union && polygons.length > 1) try { joined = union(...polygons.map(p => [p])); } catch { /* as they came */ }
  return { shape: { type: "MultiPolygon", coordinates: joined }, mask: mask(joined) };
}
/** Dark outside the outer edges, and inside any hole, which the alert does not cover either. */
const mask = (polygons: Ring[][]) => ({ type: "MultiPolygon", coordinates: [[WORLD, ...polygons.map(p => p[0])], ...polygons.flatMap(p => p.slice(1).map(hole => [hole]))] });
/** A place with no outline of its own, such as a lake, gets a lit circle. */
export function litCircle([lon, lat]: [number, number], km = 6) {
  const ring = Array.from({ length: 65 }, (_, i): [number, number] => { const a = i / 32 * Math.PI;
    return [lon + Math.cos(a) * km * KM / Math.cos(lat * Math.PI / 180), lat + Math.sin(a) * km * KM]; });
  return { shape: { type: "Polygon", coordinates: [ring] }, mask: mask([[ring]]) };
}
