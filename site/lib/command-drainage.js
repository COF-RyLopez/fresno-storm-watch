import { drainageConnections, CONNECTION_GROUPS } from "./drainage-connections.js";
import { FMFCD_DETAIL_CATEGORIES } from "./drainage-nearby-model.js";
import { assessDrainagePumpPower } from "./drainage-power-model.js";
import { pumpTasks } from "./pump-task-model.js";
import { pumpReadiness as pumpReadinessOf } from "./pump-readiness-model.js";
import { DRAINAGE_MAX_AGE } from "./drainage-model.js";
import { powerScope } from "./power-geometry.js";
import { fresh } from "./source-health-model.js";

/** Shown wherever a pump's readiness would be when the setting is off. */
export const READINESS_OFF_LABEL = "Readiness checks off";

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

/** Classic's per-pump drainage review (utility power, WPC rainfall at the pump, owner readiness and assigned
 * follow-ups), as one private queue. Explainable cues only; no risk score. Roads and facilities near a pump are in
 * Details as Nearby concerns. @param {{pumps:{id:string,record:object}[], power:object|null, rain:object|null,
 * readiness:object|null, readinessOff?:boolean, inventoryChecked:number|null, rainMaxAge?:number, qpfMaxAge?:number}} input
 * Rain freshness matches Classic: the check within 7 minutes, the WPC issue within 24 hours.
 * readinessOff: the county has turned pump readiness checks off in this browser, so owner readiness and assigned
 * follow-ups are neither cues nor gaps; power and rainfall cues are unchanged. */
export function drainageQueue({ pumps, power, rain, readiness, readinessOff = false, inventoryChecked, rainMaxAge = 420000, qpfMaxAge = 24 * 3600000 }, now = Date.now()) {
  const inventoryCurrent = Number.isFinite(inventoryChecked) && fresh(inventoryChecked, DRAINAGE_MAX_AGE, now);
  const cycle = rain?.cycle, rainCurrent = !!cycle && !rain.error && fresh(rain.checked, rainMaxAge, now) && fresh(cycle.issue, qpfMaxAge, now) && cycle.end > now && cycle.hours === 72;
  const contours = rainCurrent ? (rain.features || []).map((f) => ({ value: f.value, scope: powerScope(f.geometry) })) : [];
  const records = pumps.map((p) => p.record);
  const assessed = assessDrainagePumpPower({ records, state: power, contours, cycle, rainCurrent, inventoryCurrent, readinessState: readiness }, now);
  const rows = pumps.map(({ id, record }) => {
    const p = assessed.get(record.key);
    if (!p) return null;
    const tasks = readinessOff ? { rows: [] } : pumpTasks(record, readiness, p.readiness.event, now);
    const readinessReview = !readinessOff && p.readinessReview;
    const taskReview = tasks.rows.some((t) => t.active || t.needsReview);
    const rainfall = rainCurrent && p.maximum !== null && p.maximum > 0;
    const review = p.powerRain || p.review || readinessReview || taskReview || rainfall;
    const change = p.powerRain ? "Pump power concern + forecast rain: verify timing and backup"
      : p.review ? "Pump power needs verification" : readinessReview ? "Backup readiness needs follow-up"
      : taskReview ? "Assigned follow-up needs review" : rainfall ? "Forecast rain at the pump: verify readiness" : "No current drainage cue";
    return { id, name: record.name.replace(/ · record \d+$/, ""), review, change, powerRain: p.powerRain, power: p.review, readiness: readinessReview, rainfall,
      maximum: p.maximum, label: p.label, readinessLabel: readinessOff ? READINESS_OFF_LABEL : p.readiness.label, tasks: tasks.rows.length, overdue: tasks.rows.filter((t) => t.overdue).length,
      timing: p.reviews.map((m) => `${m.row.utility} ${m.row.name} · ${m.timing.label}`) };
  }).filter(Boolean).sort((a, b) => Number(b.powerRain) - Number(a.powerRain) || Number(b.power) - Number(a.power)
    || Number(b.rainfall) - Number(a.rainfall) || Number(b.readiness) - Number(a.readiness) || Number(b.review) - Number(a.review) || a.name.localeCompare(b.name));
  const gaps = [
    ...(!inventoryCurrent ? ["Pump inventory retrieval is overdue; reload authorized sites."] : []),
    ...(!rainCurrent ? [rain?.error || "WPC rainfall at pumps is unavailable or overdue; rainfall cues are off."] : []),
    ...(!power ? ["Utility outage records have not loaded; power is unassessed."] : power.error ? [`Utility records: ${power.error}.`] : []),
    ...(!readinessOff && !readiness?.connected ? [readiness?.error || "Private readiness and assignments are not connected."] : []),
  ];
  return { rows, gaps, cycle: rainCurrent ? cycle : null, review: rows.filter((r) => r.review).length };
}

/** Owner readiness and assigned follow-ups for one pump, in the shape Classic's readiness summary renders. */
export function pumpSummary(record, readiness, now = Date.now()) {
  const r = pumpReadinessOf(record, readiness, now);
  return { readiness: r, tasks: pumpTasks(record, readiness, r.event, now) };
}
