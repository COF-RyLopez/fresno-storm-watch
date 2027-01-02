import { POWER_COLORS, POWER_STATES } from "./power-model.js";
import { restorationEstimate, createEstimateTracker } from "./command-power.js";
import { CATEGORIES } from "./model.js";
import { pilotAssessment, validatePilot } from "./pilot-model.js";
import { refreshPilotSnapshot } from "./pilot-data.js";
import {
  fetchRoads,
  roadInCurrentView,
  roadIsOld,
  roadLastTouched,
  ROAD_OLD_DAYS,
  isRoadTestRecord,
  roadConflictBacklog,
  missingRoadRecords,
  ROAD_MAP,
} from "./roads.js";
import { fetchFresnoAlerts, loadCounties } from "./nws.js";
import { CONFIG } from "../config.js";
import { concernSummary } from "./mission-model.js";
import { careRoadTriggers, riverTrigger } from "./watch-triggers.js";
import {
  arcGeometry,
  boundedFigure,
  orderedConcerns,
  geometryBounds,
  advisoryProfile,
} from "./command-model.js";
import { readCareCollection } from "./care-data.js";
import { nwsGuidance } from "./command-alert-guidance.js";
import { gaugeDisplay } from "./command-gauge.js";
import { BASIN_FILE, basinRow, validateBasinRain } from "./basin-rain-model.js";
import { RANGES_FILE, currentRanges, rangeRow, validateCreekRanges } from "./creek-range-model.js";
import { contextRecords } from "./command-context.js";
import { GAPS as CITY_GAPS, POSTS_FILE as CITY_POSTS_FILE, cityConcerns, cityOutlook, validateCityPosts } from "./city-model.js";
import { forecastOverdue, loadBurnScars, scarRecords } from "./burn-scar-watch.js";
import { REGISTRY_FILE as AGENCY_REGISTRY, LOCAL_KEY as AGENCY_LOCAL_KEY, validateRegistry as validateAgencyRegistry, localConnections, mergedAgencies, tokenAllowed, agencyQuery, normalizeAgency, agencyConcerns } from "./agency-calls-model.js";
import { STATE_ROADS_FILE, stateRoadConcerns, stateRoadsOld, validateStateRoads } from "./state-roads-model.js";
import { UNHEARD_FILE, unheardConcerns, unheardOld, validateUnheard } from "./unheard-model.js";
import { CAMERA_FEED, cameraConcerns, loadRidgeCameras, sandbagConcerns, loadDwrFloodFight, dwrConcerns, waterwayConcerns, planningQuestionConcerns, fleetConcerns, FLEET_FILE, wazeConcerns, WAZE_FILE, callConcerns, CALLS_FILE, creekSensorConcerns, SENSORS_FILE } from "./command-reference.js";
import { describePlace } from "./place-description.js";
import { pointInRings } from "./power-geometry.js";
import { buildReleaseTrend, gaugeTrendSeries, TREND_REACHES } from "./release-trend-model.js";
import { loadSnowpack, snowpackEvidence } from "./command-snowpack.js";
import { reservoirWatchSummary, RESERVOIR_CONNECTION_NOTE } from "./reservoir-watch-summary.js";
import { CARE_SOURCES, ZONE_STATUS, zonesAt } from "./care-model.js";

/** How old the published source bundle may be before the browser re-checks NWPS gauges and WPC rainfall itself. */
export const BROWSER_RECHECK_AFTER_MS = 15 * 60000;
const num = (n) => (Number.isFinite(n) ? n : null);
const point = (id, name, p, color = "#7dc6d6", kind = "gauge") => ({
  type: "Feature",
  id,
  properties: { id, name, kind, color },
  geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
});
const base = (id, kind, name) => ({
  id,
  kind,
  name,
  group: 3,
  review: false,
  time: null,
  timeLabel: "Source time",
  quality: "Not assessed",
  nextAction: "Review source evidence",
  features: [],
  evidence: [],
  details: [],
  links: [],
});
/** Active utility records whose published polygon contains a care facility point. Point-only records never match. */
export function careUtilityAreas(geometry, rows) {
  if (!Number.isFinite(geometry?.x) || !Number.isFinite(geometry?.y)) return [];
  return (rows || []).filter(c => c.kind === "power" && !["restored", "cancelled", "unknown"].includes(c.powerRow?.status)
    && c.powerRow.geometries?.some(g => g.rings && pointInRings([geometry.x, geometry.y], g.rings)));
}
export function riverConcerns(bundle, now = Date.now(), checkError = null, rangeSnapshot = null, basinSnapshot = null) {
  const ranges = currentRanges(rangeSnapshot, now);
  const assessment = pilotAssessment(validatePilot(bundle, now), now, [], checkError),
    input = bundle.input;
  const entries = new Map(input.entries.map(e => [e.id, checkError ? { ...e, error: checkError } : e]));
  const rows = assessment.areas.map((row) => {
    const s = concernSummary(row),
      id = "river:" + row.area.id,
      c = base(id, "river", row.area.name);
    c.change = row.status;
    c.review = row.review || row.gaps.length > 0;
    c.quality = row.gaps.length
      ? "Evidence needs verification"
      : "Publisher evidence available";
    c.details = [
      row.area.id === "kings-lower" && row.gauges.some((g) => g.id === "PFQC1")
        ? "Near-dam Kings stage is shown with Pine Flat releases. Farther-downstream routing, distributary operations and travel times remain unverified."
        : row.area.note,
      ...row.gaps,
    ];
    c.nextAction = s.nextReview;
    c.time = s.forecast || row.rainfall?.cycle?.start || s.observed;
    c.timeLabel = s.forecast
      ? "Forecast peak"
      : row.rainfall?.cycle
        ? "Rain window starts"
        : "Observation";
    c.features = [
      ...new Map(row.samplePoints.map((p) => [p.id, p])).values(),
    ].map((p) =>
      point(id, p.name, p, row.review ? "#e2ba75" : "#7dc6d6", "area"),
    );
    c.watershed = {
      "san-joaquin-lower": "MIL",
      "san-joaquin-upper": "MIL",
      "kings-lower": "PNF",
      "kings-upper": "PNF",
    }[row.area.id];
    const trigger = riverTrigger(row, input.reservoirSettings.stations);
    c.trigger = { ...trigger, features: trigger.points.map(p => ({
      ...point(c.id, p.name || p.id, p, "#ffce91", "trigger"),
      id: c.id + ":trigger:" + p.id,
    })) };
    const rain = row.rainfall;
    c.evidence.push({
      label: "Rain forecast · 72 h",
      value: num(rain.maximum),
      units: "in",
      time: rain.cycle?.start || null,
      start: rain.cycle?.start,
      end: rain.cycle?.end,
      issued: rain.cycle?.issue,
      quality: rain.usable
        ? "Maximum at configured sample points"
        : "Unavailable or expired",
      source: "https://www.wpc.ncep.noaa.gov/qpf/qpf2.shtml",
      points: [],
    });
    // How high CNRFC's model runs go, beside the main forecast. Context only: it never changes the status or the order.
    c.ranges = row.gauges.filter(g => ranges.has(g.id)).map(g => rangeRow(
      { id: g.id, name: g.gauge?.name || input.gauges.stations.find(s => s.id === g.id)?.name || g.id },
      g.gauge, ranges.get(g.id), g.assessment.forecastUsable, now));
    // Rain and freezing level over the whole basin above each creek point. Context only, like the ranges.
    c.basins = row.gauges.map(g => basinRow(basinSnapshot, { id: g.id, name: g.gauge?.name || input.gauges.stations.find(s => s.id === g.id)?.name || g.id }, now)).filter(Boolean);
    for (const g of row.gauges) {
      const a = g.assessment;
      if (a.forecastOnly) {
        c.evidence.push({
          label: `${g.gauge.name} · forecast high`,
          value: a.forecastUsable ? num(a.peak?.value) : null,
          units: g.gauge.forecast.units,
          time: a.peak?.time || null,
          quality: a.forecastUsable ? "CNRFC forecast; no gauge readings here" : "Forecast unavailable or old",
          source: g.gauge.sourceUrl,
          points: a.forecastUsable ? boundedFigure(a.future) : [],
          issued: g.gauge.forecast.issued,
        });
        continue;
      }
      c.evidence.push({
        label: g.gauge?.name || g.id,
        value: num(a.observed?.value),
        units: g.gauge?.observed.units || "",
        time: a.observed?.time || null,
        quality: a.current ? "Observed" : "Old / unavailable observation",
        source: g.gauge?.sourceUrl || `https://water.noaa.gov/gauges/${g.id}`,
        points: boundedFigure(g.gauge?.observed.points),
        forecast: boundedFigure(g.gauge?.forecast?.points),
        issued: g.gauge?.forecast?.issued,
      });
    }
    for (const metric of [...(row.releases || []), ...(row.pools || [])]) {
      const station = metric.station || metric.id,
        series = input.reservoirs.stations.find((r) => r.id === station)
          ?.metrics?.[metric.metric];
      c.evidence.push({
        label:
          metric.label ||
          metric.name ||
          metric.metric ||
          "Reservoir observation",
        value: num(metric.value ?? metric.sample?.value),
        units: metric.units || series?.units || "",
        time: metric.time || metric.sample?.time || null,
        quality: metric.current ? "Observed" : "Verify source freshness",
        source: metric.source,
        points: boundedFigure(series?.samples),
      });
    }
    const watch = reservoirWatchSummary(row);
    if (watch) c.details.unshift("Reservoir change · " + watch);
    if (c.watershed && row.releases?.length) {
      c.releaseTrend = releaseTrend(c.watershed, assessment.reservoirs, entries, now);
      c.details.push(RESERVOIR_CONNECTION_NOTE);
    }
    c.forecastReview = forecastReview(row.forecastDifference);
    c.links = [{ label: "NWS Hanford", url: "https://www.weather.gov/hnx/" }];
    c.revision = bundle.dataId;
    return c;
  });
  const features = assessment.gauges.map((g) => {
    const display = gaugeDisplay(g.gauge,g.assessment,g.station,now,ranges.get(g.station.id) || null);
    const feature = point(
      rows.find((r) =>
        assessment.areas
          .find((a) => "river:" + a.area.id === r.id)
          ?.gauges.some((x) => x.id === g.station.id),
      )?.id || "gauge:" + g.station.id,
      g.station.name,
      g.gauge || g.station,
      display.color,
    );
    feature.id = "gauge:" + g.station.id;
    Object.assign(feature.properties,{gaugeId:g.station.id,gaugeDisplay:display,
      gaugeLabel:display.shortName,readout:display.readout,hoverText:display.hoverText});
    return feature;
  });
  for (const r of input.reservoirSettings.stations)
    features.push(
      point(
        r.id === "MIL" ? "river:san-joaquin-lower" : "river:kings-lower",
        r.name,
        r,
        "#d8bc7e",
        "reservoir",
      ),
    );
  const power = assessment.powerRows
    .filter((r) => !["restored", "cancelled"].includes(r.status))
    .map((r) => {
      const c = base("power:" + r.key, "power", `${r.utility} · ${r.name}`);
      c.change = POWER_STATES[r.status] || "Status needs verification";
      c.utilityUpdate = {
        publisher: r.utility,
        text: r.details || "No event details supplied by the utility.",
        customers: Number.isFinite(r.customers) && r.customers >= 0 ? r.customers : null,
        restoration: restorationEstimate(r.restoration, r.utility, now),
      };
      c.review = true;
      c.group = 1;
      c.time = r.updated?.time || null;
      c.quality = r.health || "Utility published area";
      if (!r.geometries?.some(g => g.rings || /Polygon/.test(g.type || "")))
        c.mapGap = "Utility reported a point. Affected area and individual service are unverified.";
      c.nextAction = "Verify affected sites and backup power";
      c.details = [
        r.details,
        ...(r.issues || []),
        "Building or site service is unverified.",
        "Customer counts are utility-reported accounts, not people or buildings; PSPS counts can span counties or overlap. Restoration is an estimate, not confirmation. Estimate changes are compared while this page is open; reload starts a new baseline.",
      ];
      c.features = input.utilityFeatures
        .filter((f) => f.properties.powerKey === r.key)
        .map((f) => ({
          ...f,
          properties: {
            ...f.properties,
            id: c.id,
            name: c.name,
            kind: "power",
            color: POWER_COLORS[r.status] || POWER_COLORS.unknown,
          },
        }));
      c.links = [{ label: "Official utility source", url: r.official }];
      // The utility row itself, for the on-demand building and circuit review in Details.
      c.powerRow = r;
      c.revision = r.revision;
      return c;
    });
  // Classic's utility state shape, for the private pump review (areaPowerEvidence).
  const powerState = { rows: assessment.powerRows, feeds: input.power.feeds, checked: Date.parse(bundle.generatedAt), error: assessment.old ? "Pilot collection overdue" : checkError };
  return { rows: [...rows, forecastOverview(rows, bundle, now), ...power], features, power: powerState };
}

const sourceName = label => label === "NWS Hanford grid" ? "NWS" : label?.split(" ")[0] || "Source";
/** Classic's forecast-difference reading for one river area, as plain items. Missing coverage stays unknown, never zero. */
export function forecastReview(fd) {
  if (!fd) return null;
  const timing = (entry, field, label) => {
    const t = entry?.[field];
    return t?.hours > 0
      ? { label, value: `${t.hours} h at ${entry.point.name}`, nws: t.nwsPeriods.map(p => p.start), model: t.modelPeriods.map(p => p.start), source: t.source }
      : { label, value: "Unknown or no positive peak; not assumed simultaneous" };
  };
  const rain = fd.rain;
  return {
    review: !!fd.review,
    complete: !!fd.complete,
    spread: rain ? Number(rain.rainSpread.toFixed(2)) : null,
    checked: Number.isFinite(fd.checked) ? fd.checked : null,
    window: rain?.window || fd.rainTiming?.window || fd.wind?.window || null,
    items: [
      rain ? { label: "Precipitation spread", value: `${rain.rainSpread.toFixed(2)} in at ${rain.point.name}`,
        sources: rain.values.filter(v => Number.isFinite(v.rain)).map(v => `${sourceName(v.source)} ${v.rain.toFixed(2)} in`).join(" · ") }
        : { label: "Precipitation spread", value: "Unknown" },
      timing(fd.rainTiming, "rainTiming", "Wettest-period separation"),
      timing(fd.wind, "windTiming", "Wind peak-period separation"),
    ],
  };
}
/** One searchable record ranking the river areas by precipitation spread, as Classic's forecast review did. */
function forecastOverview(rows, bundle, now) {
  const areas = rows.filter(r => r.kind === "river");
  const spread = r => r.forecastReview?.spread ?? null;
  const ranked = [...areas].sort((a, b) => { const x = spread(a), y = spread(b);
    return x === null && y !== null ? 1 : y === null && x !== null ? -1 : x !== null && y !== null && x !== y ? y - x : a.name.localeCompare(b.name); });
  const c = base("forecast-differences", "forecast-review", "Forecast differences by river area");
  const reviews = areas.filter(r => r.forecastReview?.review).length, incomplete = areas.filter(r => !r.forecastReview?.complete).length;
  const checks = areas.map(r => r.forecastReview?.checked).filter(Number.isFinite);
  c.time = checks.length ? Math.min(...checks) : null;
  c.timeLabel = "Earliest sample check";
  c.change = `${reviews} of ${areas.length} areas show a difference${incomplete ? ` · ${incomplete} incomplete` : ""}`;
  c.quality = incomplete ? "Comparison coverage incomplete; differences unknown or partial" : "NWS grid with HRRR and GFS at each area's sample points";
  c.nextAction = "Planning review, not deployment";
  c.details = [
    ...ranked.map(r => `${r.name} · ${r.forecastReview ? r.forecastReview.items.map(i => `${i.label.toLowerCase()} ${i.value}`).join(" · ") : "no comparison"}`),
    "Ranked by precipitation spread over the next 24 hours; areas without a measured spread sort last, not as zero. NWS plus at least one model is required for a difference. Comparisons older than 45 minutes are withheld.",
  ];
  c.links = [{ label: "NWS Hanford", url: "https://www.weather.gov/hnx/" }];
  c.revision = bundle.dataId;
  return c;
}
/** @param {object[] | {features: object[]} | null} [cities] Census city polygons: unnamed records are described by where
 *  their map line is ("Detour · 3.4 mi NW of Kerman"), labelled as derived from the geometry. */
export function roadConcerns(snapshot, error = null, now = Date.now(), cities = null) {
  if (!snapshot) return [];
  const rows = snapshot.rows;
  const conflicts = roadConflictBacklog(rows, now);
  const old = rows.filter(r => !isRoadTestRecord(r) && roadInCurrentView(r, now) && roadIsOld(r, now));
  const result = rows.map((r) => {
    const aged = old.includes(r);
    const geometry = arcGeometry(r.geometry);
    const unnamed = r.name === "Unnamed county record", noLocation = r.location === "Location not supplied";
    const where = geometry && (unnamed || noLocation) ? describePlace(geometry, cities) : null;
    const c = base(r.key, "road", unnamed && where ? `${r.kind || "Road record"} · ${where}` : r.name);
    const location = noLocation && where ? `Mapped ${where} (from the record's map line; the county record has no location text)` : r.location;
    c.change = aged ? "Old County record · not confirmed closed or open" : r.status;
    c.review = roadInCurrentView(r, now) && !aged;
    c.oldRecord = aged;
    c.sourceReview = isRoadTestRecord(r);
    c.group = 1;
    c.time = r.sourceTime || r.edited;
    c.quality = c.sourceReview ? "Source test entry · owner review needed" : error
      ? "Last successful query; current status unverified"
      : aged ? `No update in the last ${ROAD_OLD_DAYS} days`
      : r.issues.length
        ? "Record needs verification"
        : "County published record";
    c.nextAction = c.sourceReview
      ? "Ask the road-data owner to confirm or retire this source test entry"
      : "Confirm road status and access with Road Maintenance";
    c.details = [
      location,
      r.reason,
      r.comment,
      r.alternateRoute,
      ...r.issues,
    ].filter(Boolean);
    c.trigger = {
      lines: [location, ...(r.issues.length ? r.issues : [r.status]), r.reason].filter(Boolean),
      question: c.sourceReview ? "Should the road-data owner retire or correct this source test entry?"
        : "Does this segment restrict travel now, and which alternate access has Road Maintenance confirmed?",
    };
    if (!geometry) c.mapGap = "The county source has no usable location for this record.";
    c.features = geometry
      ? [
          {
            type: "Feature",
            id: c.id,
            properties: {
              id: c.id,
              name: c.name,
              kind: "road",
              color:
                r.issues.length || error || aged
                  ? "#a9b0b5"
                  : r.layer === 2
                    ? "#73c8bd"
                    : "#f2ac6e",
              detour: r.layer === 2,
            },
            geometry,
          },
        ]
      : [];
    c.links = [{ label: "County road source", url: ROAD_MAP }];
    c.revision = r.revision;
    return c;
  });
  if (old.length) {
    const newest = Math.max(...old.map(r => roadLastTouched(r, now)));
    result.push({
      ...base("roads:old", "road", "Older County road records"),
      change: `${old.length} record${old.length === 1 ? "" : "s"} with no update in ${ROAD_OLD_DAYS} days. Not confirmed closed or open`,
      review: true,
      group: 3,
      time: newest,
      timeLabel: "Newest of them",
      quality: "The County layer keeps records from past storms switched on",
      nextAction: "Ask Road Maintenance which of these roads are closed today",
      details: old.map(r => `${r.name} · ${new Date(roadLastTouched(r, now)).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", year: "numeric" })}`),
      memberIds: old.map(r => r.key),
      mapGap: "This is a list of dated records. Choose an individual road below to locate it.",
      links: [{ label: "County road status source", url: ROAD_MAP }],
    });
  }
  if (conflicts.length)
    result.push({
      ...base("roads:legacy-review", "road", "County road records"),
      change: conflicts.length + " elapsed-date records need verification",
      review: true,
      group: 3,
      quality: "Older active flags; reopening is not confirmed",
      nextAction:
        "Reconcile old dates with Road Maintenance before treating these roads as open or closed",
      details: conflicts.map((r) => r.name + " · " + r.status),
      memberIds: conflicts.map((r) => r.key),
      mapGap: "This is a list of dated records. Choose an individual road below to locate it.",
      links: [{ label: "County road status source", url: ROAD_MAP }],
    });
  return result;
}
export function alertConcerns(alerts) {
  return alerts
    .filter((a) => a.counties.includes("Fresno"))
    .map((a) => ({
      ...base("nws:" + a.key, "alert", a.type),
      change: a.type,
      group: 0,
      review: true,
      time: a.onset || a.issued,
      timeLabel: a.onset ? "Effective" : "Issued",
      alertTiming: { start: a.onset ?? null, end: a.ends ?? null },
      alertZones: a.zones ?? [],
      alertEvent: { vtec: a.parameters?.VTEC ?? [], issued: a.issued, update: !!a.update },
      ownOutline: !!a.ownOutline,
      alertArea: a.area || "",
      alertText: a.description || "",
      guidance: nwsGuidance(a),
      quality: a.quality || "Official NWS " + a.category,
      nextAction: advisoryProfile(a.type).nextAction,
      details: [
        a.headline, a.area, a.description, a.instruction,
        a.sourceUrl,
        `Issuing office ${a.office}`,
        "Issued " + (a.issued ? new Date(a.issued).toISOString() : "not supplied"),
        "Expires " +
          (a.expires ? new Date(a.expires).toISOString() : "not supplied"),
      ],
      links: [{ label: "Official NWS alert", url: a.sourceUrl }],
      revision: a.signature,
      mapGap: a.wholeZones ? "Whole forecast zones shown, because this alert's own outline has not arrived. The alert may cover only part of them. Zones that do not touch Fresno County are not drawn."
        : a.geometries.length ? undefined : "No map outline has arrived for this alert, so nearby places are not checked against it. See its affected places.",
      features: a.geometries.map((g, i) => ({
        type: "Feature",
        id: a.key + ":" + i,
        geometry: arcGeometry(g),
        properties: {
          id: "nws:" + a.key,
          name: a.type,
          kind: "alert",
          color: (CATEGORIES[a.category] || CATEGORIES.Other).color,
        },
      })).filter((f) => f.geometry),
    }));
}

/** Reservoir release beside each downstream gauge on one clock (72 h back, 72 h ahead), as Classic's release trends.
 * Comparable windows only: no routing, travel time or inferred arrival. Stage and flow are never mixed on one axis. */
export function releaseTrend(stationId, reservoirs, entries, now = Date.now()) {
  const reach = TREND_REACHES[stationId];
  if (!reach) return null;
  const slim = points => points.map(p => ({ time: p.time, value: Number.isFinite(p.value) ? p.value : null, kind: p.kind }));
  let first;
  const gauges = reach.gauges.map(gaugeId => {
    const raw = gaugeId === "PFQC1" ? null : entries.get(gaugeId)?.gauge?.observed;
    const measure = raw && gaugeTrendSeries(raw, "flow", now - 1, now).supported ? "flow" : "stage";
    try {
      const t = buildReleaseTrend({ stationId, gaugeId, measure, historyHours: 72, futureHours: 72, reservoirs, entries, config: CONFIG, now });
      first ??= t;
      return { id: t.gauge.id, title: t.gauge.title, units: t.gauge.units, observed: slim(t.gauge.observed), forecast: slim(t.gauge.forecast),
        health: t.gauge.health, current: t.gauge.current, forecastCurrent: t.gauge.forecastCurrent, domain: t.gaugeDomain };
    } catch (error) {
      return { id: gaugeId, title: gaugeId, units: "", observed: [], forecast: [], health: "Trend unavailable · " + (error.message || "check failed"), current: false, forecastCurrent: false, domain: [0, 1] };
    }
  });
  if (!first) return null;
  const r = first.release;
  return { station: stationId, name: reach.name, note: reach.note, start: first.start, end: first.end, now,
    release: { title: r.title, units: r.units, observed: slim(r.observed), health: r.health, current: r.current, daily: r.daily, domain: first.releaseDomain },
    markers: first.markers.map(m => ({ time: m.time, value: m.value, current: !!m.current })), gauges };
}

/** Progressive independent source refresh. Failed updates retain their source times and carry explicit failures. */
/** @param {import("../../command/src/module-contracts.ts").FeedOptions} [options] */
export function createCommandFeeds({
  baseUrl = new URL("../", import.meta.url),
  onChange = () => {},
  fetchImpl = fetch,
  snowFleet = "live",
  getToken = async () => null,
  readAgencyConnections = () => { try { return localStorage.getItem(AGENCY_LOCAL_KEY); } catch { return null; } },
} = {}) {
  let alive = true,
    busy = false,
    watershedPending = false,
    timer,
    freshnessTimer,
    epoch = 0;
  const sources = {},
    errors = {},
    checked = {};
  const estimateTracker = createEstimateTracker();
  let bundle,
    assessment = { rows: [], features: [] },
    roads,
    missing = new Map(),
    counties,
    care = [],
    zones = [],
    careRoadIndex = [],
    watersheds,
    timeline,
    mapContext,
    cameraWatchlist,
    cameraCatalog = null,
    cameraErrors = { road: null, ridge: null },
    ridgeList = null,
    dwrCatalog,
    dwrData = null,
    dwrChecked = null,
    wazeSnapshot = null,
    snowpack = null,
    callsSnapshot = null,
    cityPosts = null,
    unheard = null,
    stateRoads = null,
    sensorSnapshot = null,
    rangeSnapshot = null,
    basinSnapshot = null,
    burnRain = null,
    forecastHistory = null,
    zoneShapes = null;
  // Several sources need the county outline and start together: share one request instead of one per source.
  let countiesRequest;
  const countyOutlines = async () => {
    countiesRequest ??= loadCounties(new URL("data/counties.geojson", baseUrl), fetchImpl).catch(error => { countiesRequest = undefined; throw error; });
    return countiesRequest;
  };
  // The river bundle draws the first cards; large reference files (planning questions, burn scars and city outlines,
  // watershed shapes) ask for low priority so they do not take bandwidth from it on a phone connection.
  const read = async (name, priority = name === "map-pilot-latest.json" ? "high" : "auto") => {
    const r = await fetchImpl(new URL("data/" + name, baseUrl), {
      credentials: "omit",
      cache: "no-store",
      priority,
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) throw Error("Source unavailable");
    return r.json();
  };
  function publish() {
    if (!alive) return;
    const now = Date.now(), checkError = errors["River & reservoir evidence"];
    if (bundle) {
      assessment = riverConcerns(bundle, now, checkError, rangeSnapshot, basinSnapshot);
      assessment.rows = estimateTracker.apply(assessment.rows, now);
      // Qualify retained evidence after tracking: presentation failures must not
      // become cached utility revisions or overwrite estimate-change history.
      if (checkError) assessment.rows = assessment.rows.map(row => ({
        ...row,
        quality: row.quality + " · Source check failed; retained evidence",
        evidence: row.evidence.map(item => ({...item,
          quality: item.quality + " · Source check failed; retained evidence",
        })),
      }));
      // Added after the river check note: the snowpack is a separate source with its own date.
      assessment.rows = assessment.rows.map(row => {
        const snow = row.watershed && snowpackEvidence(snowpack, row.watershed, now);
        return snow ? { ...row, evidence: [...row.evidence, snow] } : row;
      });
    }
    const features = [...assessment.features, ...(sources.sensors?.[0]?.features || [])];
    const cities = cityOutlook({ alerts: sources.alerts || [], features: assessment.features, gaps: [
      ...(!sources.alerts || errors["NWS alerts"] ? [CITY_GAPS.alerts] : []), ...(!bundle || checkError ? [CITY_GAPS.creeks] : [])], outlines: mapContext?.cities }, now);
    const all = [...assessment.rows, ...Object.values(sources).flat(), ...unheardConcerns(unheard, now), ...stateRoadConcerns(stateRoads, now), ...scarRecords(burnRain?.reference, mapContext), ...cityConcerns(cities, mapContext?.cities)];
    onChange({
      concerns: orderedConcerns(all.filter((c) => c.review)),
      reference: all,
      // County sensors sit beside the NWS gauges on every map view.
      features,
      cities,
      cityPosts,
      reportsOld: unheardOld(unheard, now),
      stateRoadsOld: stateRoadsOld(stateRoads, now),
      errors: { ...errors },
      checked: { ...checked },
      loading: busy,
      watershedPending,
      bundle,
      power: assessment.power || null,
      watersheds,
      timeline,
      counties,
      mapContext,
      burnRain,
      forecastHistory,
    });
  }
  async function job(name, fn) {
    const e = epoch;
    try {
      await fn();
      if (!alive || e !== epoch) return;
      delete errors[name];
      checked[name] = Date.now();
    } catch (error) {
      if (!alive || e !== epoch) return;
      errors[name] = error.message || "Source could not be checked";
    }
    publish();
  }
  async function refresh() {
    if (busy || !alive) return;
    busy = true;
    watershedPending = true;
    publish();
    await Promise.allSettled([
      job("River & reservoir evidence", async () => {
        const next = await read("map-pilot-latest.json");
        validatePilot(next);
        if (!alive) return;
        bundle = next;
        if (Date.now() - Date.parse(next.generatedAt) > 45 * 60000)
          errors["Published source bundle"] = "Scheduled collection overdue";
        else delete errors["Published source bundle"];
        publish();
        // The scheduled collector publishes this bundle every 15 minutes. While it is that fresh, a browser re-check of
        // every NWPS gauge (about 400 KB each, ~4 MB per load and per 5-minute refresh) adds little but cellular data
        // and main-thread JSON parsing, so only re-check once the published copy is older than that.
        if (Date.now() - Date.parse(next.generatedAt) < BROWSER_RECHECK_AFTER_MS) return;
        const refreshed = await refreshPilotSnapshot(next, { fetchImpl });
        if (alive) {
          bundle = refreshed;
        }
      }),
      job("County roads", async () => {
        const next = await fetchRoads(fetchImpl);
        if (!alive) return;
        missing = missingRoadRecords(roads?.rows || [], next.rows, missing);
        roads = next;
        sources.roads = roadConcerns(next, null, Date.now(), mapContext?.cities);
        const byId = new Map(sources.roads.map(c => [c.id, c.features[0]]));
        careRoadIndex = next.rows.map(row => {
          const feature = byId.get(row.key);
          return {row, feature, bounds: feature && geometryBounds([feature])};
        });
        sources.missing = [...missing.values()]
          .map(({ row }) => ({
            ...roadConcerns({ rows: [row] }, "Source record disappeared", Date.now(), mapContext?.cities)[0],
            change: "No longer returned · access unconfirmed",
          }))
          .filter((r) => r.id);
      }),
      job("NWS alerts", async () => {
        counties ??= await countyOutlines();
        const alerts = await fetchFresnoAlerts(counties.find(c => c.properties.GEOID === '06019'), CONFIG, fetchImpl, Date.now,
          async () => (zoneShapes ??= (await read("nws-zones.json")).zones));
        if (alive) sources.alerts = alertConcerns(alerts);
      }),
      job("Watershed timing", async () => {
        try {
          const [w, t] = await Promise.all([
            read("reservoir-watersheds.geojson", "low"),
            read("watershed-timeline.json", "low"),
          ]);
          if (alive) {
            watersheds = w;
            timeline = t;
          }
        } finally {
          watershedPending = false;
        }
      }),
      job("County sandbag sites", async () => {
        const next = sandbagConcerns(await read("county-sandbags-latest.json"));
        if (alive) sources.sandbags = next;
      }),
      job("Waterway connections", async () => {
        const [register, reservoirs, gauges] = await Promise.all(["irrigation-sources.json", "reservoir-watchlist.json", "river-watchlist.json"].map(name => read(name)));
        const next = waterwayConcerns(register, [...reservoirs.stations, ...gauges.stations]);
        if (alive) sources.waterways = next;
      }),
      job("Snow fleet", async () => {
        const r = await fetchImpl(new URL("data/" + FLEET_FILE[snowFleet === "sample" ? "sample" : "live"], baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
        // Not published yet: say so, never zero plows.
        const next = r.status === 404 ? fleetConcerns(null) : r.ok ? fleetConcerns(await r.json()) : fleetConcerns(null, { error: `Snow fleet unavailable · HTTP ${r.status}` });
        if (alive) sources.fleet = next;
      }),
      job("Sierra snowpack", async () => {
        const next = await loadSnowpack(undefined, fetchImpl);
        if (alive) snowpack = next;
      }),
      job("Waze reports", async () => {
        try {
          const r = await fetchImpl(new URL("data/" + WAZE_FILE, baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
          // 404: the county feed is not published (no partner key or WAZE_PUBLISH off). Say so; never "no reports".
          if (r.status === 404) wazeSnapshot = null;
          else if (!r.ok) throw Error(`Waze snapshot HTTP ${r.status}`);
          else {
            const next = await r.json();
            wazeConcerns(next);
            wazeSnapshot = next;
          }
          if (alive) sources.waze = wazeConcerns(wazeSnapshot);
        } catch (error) {
          const message = error.name === "TimeoutError" ? "Waze snapshot request timed out" : error.message || "Waze snapshot unavailable";
          // Keep the last good snapshot, marked as retained and greyed.
          if (alive) sources.waze = wazeConcerns(wazeSnapshot, { error: message });
          throw Error(message);
        }
      }),
      job("Waze reports compared with other records", async () => {
        // 404: Waze reports are not published, so there is nothing to compare. A failed check keeps the last copy, which ages out.
        const r = await fetchImpl(new URL("data/" + UNHEARD_FILE, baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
        if (r.status !== 404 && !r.ok) throw Error(`Reports comparison HTTP ${r.status}`);
        const next = r.status === 404 ? null : validateUnheard(await r.json());
        if (alive) unheard = next;
      }),
      job("Caltrans storm closures and chain controls", async () => {
        // 404: not collected yet. A failed check keeps the last copy, whose own check times age out.
        const r = await fetchImpl(new URL("data/" + STATE_ROADS_FILE, baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
        if (r.status !== 404 && !r.ok) throw Error(`State roads HTTP ${r.status}`);
        const next = r.status === 404 ? null : validateStateRoads(await r.json());
        if (alive) stateRoads = next;
      }),
      job("City website posts", async () => {
        // 404: the collector has not published yet. A failed check keeps the last copy, which carries its own check times.
        const r = await fetchImpl(new URL("data/" + CITY_POSTS_FILE, baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
        if (r.status !== 404 && !r.ok) throw Error(`City posts HTTP ${r.status}`);
        const next = r.status === 404 ? null : validateCityPosts(await r.json());
        if (alive) cityPosts = next;
      }),
      job("Storm calls for service", async () => {
        try {
          const r = await fetchImpl(new URL("data/" + CALLS_FILE, baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
          // 404: the collector has not published yet. Say so; never "no calls".
          if (r.status === 404) callsSnapshot = null;
          else if (!r.ok) throw Error(`Calls snapshot HTTP ${r.status}`);
          else {
            const next = await r.json();
            callConcerns(next);
            callsSnapshot = next;
          }
          if (alive) sources.calls = callConcerns(callsSnapshot);
        } catch (error) {
          const message = error.name === "TimeoutError" ? "Calls snapshot request timed out" : error.message || "Calls snapshot unavailable";
          if (alive) sources.calls = callConcerns(callsSnapshot, { error: message });
          throw Error(message);
        }
      }),
      job("CNRFC creek ranges", async () => {
        const r = await fetchImpl(new URL("data/" + RANGES_FILE, baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
        // 404: the collector has not published yet. A failed check keeps the last good runs, which drop out by age.
        if (r.status === 404) { rangeSnapshot = null; return; }
        if (!r.ok) throw Error(`Creek range snapshot HTTP ${r.status}`);
        const next = validateCreekRanges(await r.json());
        rangeSnapshot = next;
        if (next.error) throw Error(next.error);
      }),
      job("CNRFC basin rain", async () => {
        const r = await fetchImpl(new URL("data/" + BASIN_FILE, baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
        if (r.status === 404) { basinSnapshot = null; return; }
        if (!r.ok) throw Error(`Basin rain snapshot HTTP ${r.status}`);
        const next = validateBasinRain(await r.json());
        basinSnapshot = next;
        if (next.error) throw Error(next.error);
      }),
      job("County creek sensors", async () => {
        try {
          const r = await fetchImpl(new URL("data/" + SENSORS_FILE, baseUrl), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
          // 404: the collector has not published yet. Say so; never "low water".
          if (r.status === 404) sensorSnapshot = null;
          else if (!r.ok) throw Error(`Creek sensor snapshot HTTP ${r.status}`);
          else {
            const next = await r.json();
            creekSensorConcerns(next);
            sensorSnapshot = next;
          }
          if (alive) sources.sensors = creekSensorConcerns(sensorSnapshot);
        } catch (error) {
          const message = error.name === "TimeoutError" ? "Creek sensor request timed out" : error.message || "Creek sensors unavailable";
          if (alive) sources.sensors = creekSensorConcerns(sensorSnapshot, { error: message });
          throw Error(message);
        }
      }),
      job("Agency dispatch calls", async () => {
        const registry = validateAgencyRegistry(await read(AGENCY_REGISTRY));
        const connected = mergedAgencies(registry, localConnections(readAgencyConnections(), registry)).filter(a => a.state === "connected");
        const token = connected.length ? await getToken().catch(() => null) : null, now = Date.now(), rows = [];
        await Promise.all(connected.map(async a => {
          try {
            const url = agencyQuery(a.connection, now);
            // An ArcGIS Online token goes only to ArcGIS Online hosts, never to another server.
            if (token && tokenAllowed(url)) url.searchParams.set("token", token);
            const r = await fetchImpl(url, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(20000) });
            if (!r.ok) throw Error(`Layer HTTP ${r.status}`);
            const { calls } = normalizeAgency(await r.json(), a.connection, { agency: a.id, now });
            rows.push(...agencyConcerns(a, { calls, checked: now, now }));
          } catch (error) {
            const message = /sign-in|token|permission|HTTP 40[13]|Layer error 49[89]/i.test(error.message || "") && !token ? "Sign in to read this agency's shared layer" : error.message || "Layer unavailable";
            rows.push(...agencyConcerns(a, { error: message, checked: now, now }));
          }
        }));
        if (alive) sources.agencies = rows;
      }),
      job("Planning questions", async () => {
        const next = planningQuestionConcerns(await read("planning/questions.json", "low"));
        if (alive) sources.questions = next;
      }),
      job("Caltrans cameras", async () => {
        cameraWatchlist ??= await read("camera-watchlist.json");
        try {
          const r = await fetchImpl(CAMERA_FEED, { credentials: "omit", cache: "no-store", priority: "low", signal: AbortSignal.timeout(25000) });
          if (!r.ok) throw Error(`Caltrans HTTP ${r.status}`);
          cameraCatalog = { ...(await r.json()), checkedAt: Date.now() };
          cameraErrors.road = null;
        } catch (error) {
          // Keep the last list's places; availability turns to "check failed" and pictures are withheld.
          cameraErrors.road = error.name === "TimeoutError" ? "Camera list request timed out" : error.message || "Camera list unavailable";
          throw Error(cameraErrors.road);
        } finally { publishCameras(); }
      }),
      job("ALERTCalifornia cameras", async () => {
        cameraWatchlist ??= await read("camera-watchlist.json");
        try {
          ridgeList = await loadRidgeCameras(cameraWatchlist, fetchImpl);
          cameraErrors.ridge = null;
        } catch (error) {
          cameraErrors.ridge = error.name === "TimeoutError" ? "Camera list request timed out" : error.message || "Camera list unavailable";
          throw Error(cameraErrors.ridge);
        } finally { publishCameras(); }
      }),
      job("DWR flood-fight supplies", async () => {
        dwrCatalog ??= await read("dwr-flood-fight.json", "low");
        try {
          counties ??= await countyOutlines();
          dwrData = await loadDwrFloodFight({ catalog: dwrCatalog, county: counties.find(c => c.properties.GEOID === "06019"), fetchImpl });
          dwrChecked = Date.now();
          if (alive) sources.dwr = dwrConcerns(dwrData, { catalog: dwrCatalog, checked: dwrChecked });
        } catch (error) {
          const message = error.name === "TimeoutError" ? "DWR service request timed out" : error.message || "DWR services unavailable";
          // Keep the last returned sites, marked as retained.
          if (alive) sources.dwr = dwrConcerns(dwrData, { catalog: dwrCatalog, checked: dwrChecked, error: message });
          throw Error(message);
        }
      }),
      job("Burn scars & city boundaries", async () => {
        const context = await read("command-context.json", "low");
        const rows = contextRecords(context);
        if (alive) { mapContext = context; sources.context = rows; }
      }),
      job("Burn scar rain check", async () => {
        const reference = burnRain?.reference ?? await loadBurnScars(AbortSignal.timeout(25000), fetchImpl);
        // The limits alone let a warning raise a scar while the forecast is missing.
        if (alive) burnRain = { reference, forecast: burnRain?.forecast ?? null, briefing: burnRain?.briefing ?? null };
        // Without the briefing the scar still shows; its panel says the NWS rating could not be read.
        const [forecast, briefing] = await Promise.all([read("burn-scars-latest.json", "low"), read("hanford-briefing.json", "low").catch(() => null)]);
        if (alive) burnRain = { reference, forecast, briefing };
        if (forecastOverdue(forecast)) throw Error("Scheduled forecast check overdue");
      }),
      job("Recent forecasts", async () => {
        const next = await read("forecast-history.json", "low");
        if (next?.schemaVersion !== 1) throw Error("Recent forecasts are invalid");
        if (alive) forecastHistory = next;
        if (Date.now() - Date.parse(next.generatedAt) > 6 * 3600000) throw Error("Scheduled collection overdue");
      }),
    ]);
    if (!alive) return;
    // Roads and city boundaries load in parallel: describe unnamed road records once both are in.
    if (roads && mapContext?.cities && !errors["County roads"]) sources.roads = roadConcerns(roads, null, Date.now(), mapContext.cities);
    if (errors["County roads"])
      sources.roads = roadConcerns(roads, errors["County roads"], Date.now(), mapContext?.cities);
    if (errors["NWS alerts"])
      sources.alerts = (sources.alerts || []).map((c) => ({
        ...c,
        quality: "Last returned alert; current source check failed",
      }));
    if (care.length) publishCare();
    busy = false;
    publish();
    clearTimeout(timer);
    timer = setTimeout(refresh, 300000);
  }
  async function loadPlaces() {
    await job("Care & evacuation context", async () => {
      counties ??= await countyOutlines();
      const county = counties.find((c) => c.properties.GEOID === "06019");
      const result = await Promise.all([
        readCareCollection("facilities", { county, fetcher: fetchImpl }),
        readCareCollection("zones", { county, fetcher: fetchImpl }),
      ]);
      if (!alive) return;
      care = result[0].rows;
      zones = result[1].rows;
      sources.zones = zones.map((z) => ({
        ...base(z.key, "zone", `Evacuation zone ${z.name}`),
        change: ZONE_STATUS[z.status] || "Published zone reference",
        review: ["Order", "Warn"].includes(z.status),
        group: z.status === "Order" ? 0 : 1,
        quality: "Individual issue time unavailable",
        nextAction: "Confirm current instructions with Sheriff / OES",
        details: [
          "Population estimates describe residents, not people currently present.",
        ],
        features: [
          {
            type: "Feature",
            id: z.key,
            properties: {
              id: z.key,
              name: z.name,
              kind: "zone",
              color: z.status === "Order" ? "#e78278" : "#d5c28a",
            },
            geometry: arcGeometry(z.geometry),
          },
        ],
        links: [
          {
            label: "Population & outreach context",
            url: `../zone-population.html?zone=${encodeURIComponent(z.name)}&id=${z.oid}`,
          },
          { label: "Official zone reference", url: CARE_SOURCES.zoneItem },
        ],
      }));
      publishCare();
    });
  }
  function publishCameras() {
    if (alive) sources.cameras = cameraConcerns(cameraWatchlist, { catalog: cameraCatalog, catalogError: cameraErrors.road, ridge: ridgeList, ridgeError: cameraErrors.ridge });
  }
  function publishCare() {
      sources.care = care.map((r) => {
        const zs = zonesAt(r.geometry, zones).filter((z) =>
          ["Order", "Warn"].includes(z.status),
        );
        const roadMatches = careRoadTriggers(r.geometry, careRoadIndex);
        const powerMatches = careUtilityAreas(r.geometry, assessment.rows);
        return {
          ...base(r.key, "care", r.name),
          careKind: r.kind,
          change: zs.length
            ? "Mapped in evacuation area"
            : powerMatches.length ? "Inside a published outage / PSPS area · verify backup power"
            : roadMatches.length ? "Nearby road records · review access" : "Resident-care reference",
          review: !!(zs.length || roadMatches.length || powerMatches.length),
          group: 1,
          quality: "Facility operating / evacuation status unverified",
          nextAction: "Verify contact, backup power and transport needs",
          details: [
            r.address,
            r.kind,
            ...zs.map((z) => z.name + " · " + ZONE_STATUS[z.status]),
            ...powerMatches.map((c) => `${c.name} · ${c.change}. The facility point is inside the utility's published area; its own service is unverified.`),
            ...(errors["County roads"] ? ["County road check failed. Access remains unassessed."] : []),
          ],
          trigger: {
            lines: [
              ...zs.map(z => z.name + " · " + ZONE_STATUS[z.status]),
              ...powerMatches.map((c) => `${c.name} · ${c.change} · facility inside the published area.`),
              ...roadMatches.map(({row, miles}) => `${row.name} · ${row.status} · approx. ${miles.toFixed(2)} mi from facility.`),
            ],
            relatedIds: [...zs.map(z => z.key), ...powerMatches.map(c => c.id), ...roadMatches.map(({row}) => row.key)],
            question: "Which route can transport providers use, and should the facility stage help?",
          },
          features: [
            {
              type: "Feature",
              id: r.key,
              geometry: arcGeometry(r.geometry),
              properties: {
                id: r.key,
                name: r.name,
                kind: "facility",
                color: "#c3b7de",
              },
            },
          ],
          links: [
            { label: "CDPH facility source", url: CARE_SOURCES.facilityItem },
          ],
        };
      });
  }
  function ageReadings() {
    if (!alive) return;
    publish();
    freshnessTimer = setTimeout(ageReadings,60000);
  }
  freshnessTimer = setTimeout(ageReadings,60000);
  return {
    refresh,
    loadPlaces,
    destroy() {
      alive = false;
      epoch++;
      clearTimeout(timer);
      clearTimeout(freshnessTimer);
      estimateTracker.clear();
    },
    get state() {
      return { bundle, roads };
    },
  };
}
