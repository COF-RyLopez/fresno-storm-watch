import { drainageConnections, CONNECTION_GROUPS } from "./drainage-connections.js";
import { FMFCD_DETAIL_CATEGORIES } from "./drainage-nearby-model.js";

export const DRAINAGE_RADII = Object.freeze([250, 500, 1000]);

const geo = (g) => Number.isFinite(g?.x) ? { type: "Point", coordinates: [g.x, g.y] }
  : g?.paths ? { type: "MultiLineString", coordinates: g.paths } : g?.rings ? { type: "Polygon", coordinates: g.rings } : null;

/** Classic's FMFCD candidate trace for one authorized pump, as map features and plain lines for Details.
 * Shared mapped vertices only: candidates, never verified hydraulic links. Planned and design records are excluded.
 * @param {string} id the selected Command record id, so traced features draw with the selection
 * @param {object} record Classic pump inventory record (kind 'pump', category 'existing', 4326 point)
 * @param {object} result openDrainageDetail(...).read() result @param {{start?: string|null}} [options]
 * @returns {{features: object[], lines: string[], starts: {id: string, meters: number}[], counts: object, error: string|null, traced: boolean}} */
export function drainageTrace(id, record, result, { start = null } = {}) {
  const trace = /** @type {any} */ (drainageConnections)(record, result, { includeUnknown: true, start });
  const features = [];
  for (const line of trace.lines) {
    const geometry = geo(line.geometry);
    if (geometry) features.push({ type: "Feature", id: `${id}:drain:${line.key}:${features.length}`, geometry,
      properties: { id, name: `${CONNECTION_GROUPS[line.group].label} · FMFCD pipe`, kind: "drainage", color: CONNECTION_GROUPS[line.group].color } });
  }
  for (const item of trace.items.filter((i) => i.row.kind !== "pipe")) {
    const geometry = geo(item.row.geometry);
    if (geometry) features.push({ type: "Feature", id: `${id}:drain:${item.row.key}`, geometry,
      properties: { id, name: `${item.row.name} · ${CONNECTION_GROUPS[item.group].label}`, kind: "drainage", color: CONNECTION_GROUPS[item.group].color } });
  }
  if (trace.seedLink) {
    const geometry = geo(trace.seedLink.geometry);
    if (geometry) features.push({ type: "Feature", id: `${id}:drain:seed`, geometry, properties: { id, name: "Chosen starting link · not a mapped pipe", kind: "drainage", color: "#ffffff" } });
  }
  const layers = (result?.layers || []).filter((l) => !l.spec.planned);
  const lines = [
    ...layers.map((l) => `${l.spec.name} · ${l.error ? "unavailable: " + l.error : `${l.rows.length} within ${result.radius} m`}`),
    ...(trace.error ? [trace.error] : []),
    ...(!trace.error && !trace.seedCount ? [trace.starts.length
      ? `The pump point is not on a mapped pipe vertex. ${trace.starts.length} pipe end${trace.starts.length === 1 ? "" : "s"} within 25 m can be chosen as a start.`
      : "The pump point is not on a mapped pipe vertex and no pipe end is within 25 m. Nothing is traced; nothing is snapped."] : []),
    ...(trace.seedCount ? Object.entries(trace.counts).filter(([, n]) => n).map(([g, n]) => `${CONNECTION_GROUPS[g].label}: ${n}`) : []),
    ...(trace.manual ? [`Started from a pipe end ${trace.seedDistance.toFixed(1)} m from the pump point, chosen by you.`] : []),
    ...(trace.plannedExcluded ? [`${trace.plannedExcluded} proposed or design records excluded (${FMFCD_DETAIL_CATEGORIES.planned.label.toLowerCase()}).`] : []),
    ...(trace.partial ? ["Some FMFCD layers did not load; the trace may be incomplete."] : []),
  ];
  return { features, lines, starts: trace.starts, counts: trace.counts, error: trace.error, traced: trace.seedCount > 0 };
}
