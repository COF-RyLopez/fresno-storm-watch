/** Reference tools moved from Classic Storm Watch into Command: county sandbag sites, Caltrans river-area cameras and
 * FEMA flood zones. Each stays reference context (group 3, never "needs attention" on its own) and keeps the
 * qualifications Classic showed: sandbag status is not stock, a camera catalog time is not an image time, and a FEMA
 * zone is a planning map, not a flood forecast. Renderer-neutral: features are plain GeoJSON for either map. */
import { SANDBAG_APP, SANDBAG_GUIDANCE, SANDBAG_STATES, validateSandbagSnapshot, sandbagHealth, sandbagHours } from './county-sandbag-model.js';
import { normalizeSupplyFeatures, inspectionAge } from './dwr-supply-planning-model.js';
import { inventoryQuantity } from './dwr-flood-fight-model.js';
import { countyGeometry } from './model.js';
import { validateNetworkSnapshot, networkSourceProblem, matchPowerCircuit, NETWORK_SOURCES } from './power-network-model.js';
import { buildingPowerTarget } from './power-buildings-model.js';
import { loadPowerBuildings } from './power-buildings-data.js';
import { pointInRings } from './power-geometry.js';
import { validateFleet, feedAge, fleetSummary, repairPriority, needsPass, unitName, FLEET_STATUS } from './snow-fleet-model.js';
import { validateQuestions, questionsFor, questionOwner, QUESTION_KINDS, COUNTY } from './planning-questions-model.js';
import { WAZE_NOTE, WAZE_MAX_AGE, validateWazeSnapshot, wazeReports, wazeTraffic } from './waze-model.js';
import { fresh } from './source-health-model.js';
import { CALLS_NOTE, CALL_CATEGORIES, CALL_COLORS, CALL_GREY, CHP_MAX_AGE, CHP_PAGE, FIRE_DASHBOARD, FIRE_MAX_AGE, callRows, validateCallsSnapshot } from './calls-model.js';
import { SENSOR_DASHBOARD, SENSOR_MAP_AGE, SENSOR_NOTE, ageText, levelText, sensorCheckFresh, sensorRows, validateCreekSensors } from './creek-sensor-model.js';
import { CAMERA_FEED, normalizeCameras, cameraAvailability, cameraImageFreshness, cameraMediaUrl } from './camera-model.js';

export { CAMERA_FEED, cameraImageFreshness, cameraMediaUrl };
export { createCameraVideo } from './camera-video.js';

const when = ms => Number.isFinite(ms) && ms > 0
  ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' }).format(ms)
  : 'not supplied';
// County record dates are calendar dates stored at UTC midnight: show the date, never a shifted local time.
const day = ms => Number.isFinite(ms) && ms > 0 ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' }).format(ms) : 'not supplied';
const point = (id, lon, lat, properties) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { id, ...properties } });

// ---------- county sandbag sites ----------
export const SANDBAG_COLORS = { active: '#e3c26b', unknown: '#c4ad7c', inactive: '#9aa3aa' };

/** @param {object} snapshot county-sandbags-latest.json @param {number} [now] @returns {import("../../command/src/contracts.ts").Concern[]} */
export function sandbagConcerns(snapshot, now = Date.now()) {
  const d = validateSandbagSnapshot(snapshot, now), health = sandbagHealth(d, now);
  const sourceState = d.error ? 'Collection failed; last returned list retained' : !health.current ? 'Collection overdue' : null;
  const quality = [sourceState, 'Sand, bags, hours and access unconfirmed'].filter(Boolean).join(' · ');
  const common = { kind: 'sandbag', group: 3, review: false, quality, evidence: [], revision: d.lastSuccess || d.generatedAt,
    nextAction: 'Confirm sand, bags, hours and access with the site operator before directing residents.',
    links: [{ label: 'County sandbag map', url: SANDBAG_APP }, { label: 'County sandbag instructions & yard hours', url: SANDBAG_GUIDANCE }] };
  const rows = d.rows.map(r => {
    const hours = sandbagHours(r);
    const feature = r.geometry && point(r.key, r.geometry.x, r.geometry.y, { name: r.name, kind: 'sandbag', color: SANDBAG_COLORS[r.state],
      hoverText: `${r.name} · sandbag site\n${SANDBAG_STATES[r.state]}` });
    return { ...common, id: r.key, name: `${r.name} · sandbag site`, change: SANDBAG_STATES[r.state],
      time: r.edited ?? health.checked, timeLabel: r.edited ? 'County record edited' : 'List collected',
      features: feature ? [feature] : [], ...(r.geometry ? {} : { mapGap: `${r.locationIssue || 'No map point'}. No location is inferred.` }),
      details: [
        [r.address, r.city].filter(Boolean).join(' · ') || 'Address not supplied',
        hours ? `County page lists ${hours} for this road yard (local time). Confirm current hours, eligibility and stock.`
          : 'Hours, eligibility and stock are not supplied in this layer. Confirm with the site operator.',
        ...(r.yard ? [`County road yard ${r.yard}`] : []),
        ...(r.jointLocation ? [`Joint location: ${r.jointLocation}`] : []),
        `County record edited ${day(r.edited)} · maintenance field ${day(r.maintained)} · list collected ${when(health.checked)}.`,
        'A published site status does not confirm sand, bags, staffing or access.',
      ] };
  });
  const mapped = rows.filter((r, i) => d.rows[i].state !== 'inactive').flatMap(r => r.features);
  const a = d.accounting;
  return [{ ...common, id: 'sandbags', name: 'County sandbag sites', time: health.checked, timeLabel: 'List collected',
    change: `${a.active} marked active · ${a.unknown} status unknown · ${a.inactive} inactive`,
    features: mapped,
    details: [`${a.read} county records read · ${a.mapped} mapped · ${a.unmapped} address-only.`,
      `Prepared collection ${when(health.checked)}${d.appSubtitle ? ' · county app: ' + d.appSubtitle : ''}.`,
      'Gold points: marked active. Muted points: status unknown. Inactive and address-only sites are listed in search, not drawn here.',
      ...(d.error ? ['Latest collection failed: ' + d.error] : [])] }, ...rows];
}

// ---------- Caltrans river-area cameras ----------
export const CAMERA_STALE_MS = 10 * 60000;

/** @param {{cameras:object[], coverageGaps?:string}} watchlist camera-watchlist.json @param {object|null} catalog Caltrans D6 catalog
 * @param {string|null} feedError @param {number} [now] @returns {import("../../command/src/contracts.ts").Concern[]} */
export function cameraConcerns(watchlist, catalog, feedError = null, now = Date.now()) {
  if (!Array.isArray(watchlist?.cameras)) throw Error('Camera watchlist has an unexpected format.');
  const cameras = catalog ? normalizeCameras(catalog, watchlist.cameras, catalog.checkedAt ?? now)
    : watchlist.cameras.map(s => ({ ...s, checked: null, inService: null, error: feedError || 'Waiting for the Caltrans catalog' }));
  const common = { kind: 'camera', group: 3, review: false, evidence: [],
    nextAction: 'Open the still image and read its on-image timestamp. River visibility from this camera is unverified.' };
  const rows = cameras.map(c => {
    const a = cameraAvailability(c, feedError, now, CAMERA_STALE_MS), review = !!c.imageReview?.needsReview;
    const usable = a.usable && !review;
    return { ...common, id: c.id, name: `${c.name} camera`,
      change: !a.usable ? a.label : review ? 'Image placeholder at last visual check' : 'Still image and video on demand',
      time: c.checked, timeLabel: 'Catalog checked (not the image time)',
      quality: `${c.corridor} · ${c.scopeRole} · ${a.reason || 'river visibility unverified'}`,
      features: [point(c.id, c.longitude, c.latitude, { name: c.name, kind: 'camera', color: usable ? '#8fd3ff' : '#aab5bf',
        hoverText: `${c.name} · Caltrans camera\n${a.label}` })],
      details: [`Publisher county: ${c.county}. ${c.note}`,
        ...(review ? [`Visual check ${c.imageReview.checked}: publisher image showed “Temporarily Unavailable.” A new file time does not prove recovery.`] : []),
        c.imageIntervalMs ? `Publisher image interval: ${c.imageIntervalMs / 60000} min.` : 'Publisher image interval not supplied.',
        `Catalog record changed ${when(c.recordChanged)}. This is not the image time.`],
      links: [...(c.imageUrl ? [{ label: 'Caltrans still image', url: c.imageUrl }] : []),
        { label: 'Caltrans camera documentation', url: watchlist.documentationUrl || 'https://cwwp2.dot.ca.gov/documentation/cctv/cctv.htm' }],
      camera: { imageUrl: a.usable ? c.imageUrl : null, videoUrl: a.usable ? c.videoUrl : null, usable, intervalMs: c.imageIntervalMs, gaugeId: c.gaugeId || null } };
  });
  const usable = rows.filter(r => r.camera.usable).length;
  return [{ ...common, id: 'cameras', name: 'Caltrans river-area cameras', time: catalog ? (catalog.checkedAt ?? now) : null,
    timeLabel: 'Catalog checked', change: catalog ? `${usable} of ${rows.length} cameras usable now` : feedError ? 'Catalog check failed' : 'Checking the Caltrans catalog',
    quality: feedError ? `Catalog check failed · ${feedError}` : 'Highway cameras near river crossings · fields of view not verified as river views',
    features: rows.flatMap(r => r.features),
    details: [watchlist.selection, watchlist.coverageGaps].filter(Boolean), links: [{ label: 'Caltrans District 6 camera catalog', url: CAMERA_FEED }] }, ...rows];
}

// ---------- FEMA flood zones ----------
/** Esri Living Atlas copy of FEMA NFHL flood hazard zones (same fields as FEMA's NFHL/MapServer/28; draws at county scale). */
export const FEMA_ZONES_URL = 'https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Flood_Hazard_Reduced_Set_gdb/FeatureServer/0';
export const FEMA_WHERE = "SFHA_TF = 'T' OR ZONE_SUBTY LIKE '%0.2%' OR FLD_ZONE = 'D'";
export const FEMA_SOURCE = 'https://msc.fema.gov/portal/home';
export const FEMA_CLASSES = {
  sfha: { label: '1% annual chance (special flood hazard area)', color: '#8f6fbe', fill: 0.34 },
  moderate: { label: '0.2% annual chance', color: '#dba64f', fill: 0.28 },
  undetermined: { label: 'Zone D · undetermined risk', color: '#aeb6bd', fill: 0.16 },
};
/** Fresno County's bounding box (lon/lat); the query is clipped to it. */
export const FRESNO_BOUNDS = [-120.92, 35.90, -118.36, 37.59];

export const femaClass = p => p?.SFHA_TF === 'T' ? 'sfha' : p?.FLD_ZONE === 'D' ? 'undetermined' : 'moderate';

/** Paged GeoJSON read of the filtered FEMA zones in a bounding box, simplified for county display.
 * @returns {Promise<{type:'FeatureCollection', features:object[], checked:number, limited:boolean}>} */
export async function loadFloodZones({ bounds = FRESNO_BOUNDS, fetchImpl = fetch, signal, pageSize = 2000, maxPages = 12, now = Date.now } = {}) {
  const features = [];
  let limited = false;
  for (let page = 0; ; page++) {
    if (page >= maxPages) { limited = true; break; }
    const params = new URLSearchParams({ where: FEMA_WHERE, geometry: bounds.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects', outFields: 'FLD_ZONE,ZONE_SUBTY,SFHA_TF,DFIRM_ID,FLD_AR_ID', returnGeometry: 'true', outSR: '4326',
      maxAllowableOffset: '0.0002', geometryPrecision: '5', resultOffset: String(page * pageSize), resultRecordCount: String(pageSize), f: 'geojson' });
    const timeout = AbortSignal.timeout(30000);
    const r = await fetchImpl(`${FEMA_ZONES_URL}/query?${params}`, { credentials: 'omit', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!r.ok) throw Error(`FEMA flood zones HTTP ${r.status}`);
    const d = await r.json();
    if (d?.error) throw Error('FEMA flood zone query failed' + (d.error.message ? ': ' + String(d.error.message).slice(0, 120) : ''));
    if (!Array.isArray(d?.features)) throw Error('FEMA flood zone response has an unexpected format');
    for (const f of d.features) {
      if (!['Polygon', 'MultiPolygon'].includes(f?.geometry?.type)) continue;
      const p = f.properties || {}, zone = femaClass(p), cls = FEMA_CLASSES[zone];
      const id = `fema:${p.FLD_AR_ID || p.DFIRM_ID + ':' + (features.length + 1)}`;
      features.push({ type: 'Feature', id, geometry: f.geometry, properties: { id, kind: 'flood-zone', zone, color: cls.color, fill: cls.fill,
        name: `FEMA zone ${p.FLD_ZONE || '?'}${p.ZONE_SUBTY ? ' · ' + p.ZONE_SUBTY.toLowerCase() : ''}`, study: p.DFIRM_ID || null } });
    }
    if (!(d.exceededTransferLimit || d.properties?.exceededTransferLimit) || d.features.length === 0) break;
  }
  return { type: 'FeatureCollection', features, checked: now(), limited };
}

/** Legend counts for the loaded zones. */
export function floodZoneSummary(collection) {
  const counts = { sfha: 0, moderate: 0, undetermined: 0 };
  for (const f of collection?.features || []) counts[f.properties.zone]++;
  return counts;
}

// ---------- DWR flood-fight supplies and offices ----------
/** One ArcGIS REST query as Esri JSON in WGS84, bounded to the county box. */
async function esriQuery(url, params, fetchImpl, signal) {
  const query = new URLSearchParams({ returnGeometry: 'true', outSR: '4326', geometry: FRESNO_BOUNDS.join(','), geometryType: 'esriGeometryEnvelope',
    inSR: '4326', spatialRel: 'esriSpatialRelIntersects', resultRecordCount: '2000', f: 'json', ...params });
  const timeout = AbortSignal.timeout(25000);
  const r = await fetchImpl(`${url}/query?${query}`, { credentials: 'omit', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!r.ok) throw Error(`DWR service HTTP ${r.status}`);
  const d = await r.json();
  if (d?.error) throw Error('DWR service error' + (d.error.message ? ': ' + String(d.error.message).slice(0, 120) : ''));
  if (!Array.isArray(d?.features)) throw Error('DWR service response has an unexpected format');
  if (d.exceededTransferLimit) throw Error('DWR service returned a partial list');
  const sr = d.spatialReference?.latestWkid || d.spatialReference?.wkid;
  if (d.features.length && sr && sr !== 4326) throw Error('DWR service ignored the WGS84 request');
  return d.features.map(f => ({ ...f, geometry: f.geometry && { ...f.geometry, spatialReference: { wkid: 4326 } } }));
}

/** Read the DWR flood-fight supply locations (County = 'Fresno') and the DWR offices inside Fresno County.
 * @param {{catalog: object, county?: object, fetchImpl?: typeof fetch, signal?: AbortSignal}} options */
export async function loadDwrFloodFight({ catalog, county = null, fetchImpl = fetch, signal } = {}) {
  const layer = key => catalog?.layers?.find(l => l.key === key);
  const supplies = layer('supplies'), offices = layer('offices');
  if (catalog?.version !== 1 || catalog.countyGeoid !== '06019' || !supplies || !offices) throw Error('DWR flood-fight catalog invalid');
  const fields = l => l.fields.map(f => f.name).join(',');
  const [supplyFeatures, officeFeatures] = await Promise.all([
    esriQuery(supplies.url, { where: supplies.where, outFields: fields(supplies) }, fetchImpl, signal),
    esriQuery(offices.url, { where: offices.where, outFields: fields(offices) }, fetchImpl, signal),
  ]);
  const rings = county ? countyGeometry(county.geometry).rings : null;
  const sites = normalizeSupplyFeatures(supplyFeatures).map((site, i) => ({ ...site, attributes: supplyFeatures[i].attributes }));
  const officeRows = officeFeatures.filter(f => Number.isFinite(f.geometry?.x) && Number.isFinite(f.geometry?.y))
    .filter(f => !rings || pointInRings([f.geometry.x, f.geometry.y], rings))
    .map((f, i) => ({ key: `dwr-office:${f.attributes?.OBJECTID ?? f.attributes?.FID ?? i}`, name: String(f.attributes?.DWR_Office || 'DWR office').trim(),
      longitude: f.geometry.x, latitude: f.geometry.y, attributes: f.attributes || {} }));
  return { supplies: sites, offices: officeRows, fields: Object.fromEntries(supplies.fields.map(f => [f.name, f.label])) };
}

const SUPPLY_SKIP = new Set(['Location', 'Location_ID', 'Type', 'Region', 'County', 'Address', 'City', 'Inspection_Date']);

/** @param {object|null} data loadDwrFloodFight result @param {{catalog:object, checked:number|null, error?:string|null, now?:number}} meta
 * @returns {import("../../command/src/contracts.ts").Concern[]} */
export function dwrConcerns(data, { catalog, checked, error = null, now = Date.now() }) {
  const links = [{ label: 'DWR Flood Fight Dashboard', url: catalog?.dashboard || 'https://www.arcgis.com/apps/dashboards/e2ef0f8a2100424b8fb6ab0e9bd7faf6' }];
  const sourceState = error ? `Source check failed · ${error}` : null;
  const common = { group: 3, review: false, evidence: [], time: checked, timeLabel: 'DWR service checked', links };
  const supplies = (data?.supplies || []).map(site => {
    const a = site.attributes || {}, age = inspectionAge(site.inspection, now);
    const stock = Object.entries(data.fields).filter(([name]) => !SUPPLY_SKIP.has(name) && a[name] !== null && a[name] !== undefined && a[name] !== 0)
      .map(([name, label]) => `${label.replace(/""/g, '"')}: ${inventoryQuantity(a[name])}`);
    return { ...common, id: site.key, kind: 'dwr-supply', name: `${site.name} · DWR flood-fight supplies`, change: age.label,
      quality: [sourceState, 'Reported inspection inventory, not confirmed availability'].filter(Boolean).join(' · '),
      nextAction: 'Confirm current stock and release arrangements with DWR before planning on these supplies.',
      features: [point(site.key, site.longitude, site.latitude, { name: site.name, kind: 'dwr-supply', color: '#e59a5b', hoverText: `${site.name} · DWR flood-fight supplies\n${age.label}` })],
      details: [site.address || 'Address not supplied', `Type: ${a.Type || 'not supplied'} · DWR region: ${a.Region || 'not supplied'} · location ID ${site.locationId}`,
        `Inspection ${day(site.inspection)} (UTC date).`,
        ...(stock.length ? ['Reported inventory · ' + stock.join(' · ')] : ['No inventory quantities reported.']),
        catalog?.inventoryNote].filter(Boolean) };
  });
  const offices = (data?.offices || []).map(o => ({ ...common, id: o.key, kind: 'dwr-office', name: o.name,
    change: 'DWR office location', quality: [sourceState, 'Office location only; not a duty contact or supply site'].filter(Boolean).join(' · '),
    nextAction: 'Use the DWR flood operations contacts for requests; an office location is not a staffed response point.',
    features: [point(o.key, o.longitude, o.latitude, { name: o.name, kind: 'dwr-office', color: '#7fb6e0', hoverText: `${o.name} · DWR office` })],
    details: [o.attributes.Comments, o.attributes.Source && `Source: ${o.attributes.Source}`].filter(Boolean) }));
  return [{ ...common, id: 'dwr-flood-fight', kind: 'dwr-supply', name: 'DWR flood-fight supplies',
    change: data ? `${supplies.length} supply location${supplies.length === 1 ? '' : 's'} · ${offices.length} DWR office${offices.length === 1 ? '' : 's'} in Fresno County` : error ? 'DWR source check failed' : 'Checking DWR services',
    quality: [sourceState, 'Inspection inventories, not confirmed availability'].filter(Boolean).join(' · '),
    nextAction: 'Confirm stock and release arrangements with DWR before planning on these supplies.',
    features: [...supplies, ...offices].flatMap(r => r.features),
    details: ['Orange points: DWR flood-fight supply locations. Blue points: DWR offices.', catalog?.scopeNote, catalog?.inventoryNote,
      'Select a site to see river gauges near it on the map and road records under review in Nearby concerns. Map proximity only, not routing or service areas.'].filter(Boolean) }, ...supplies, ...offices];
}

// ---------- utility power network and buildings in outage areas ----------
export const POWER_NETWORK_COLORS = { line: '#d6a6ff', circuit: '#b48ce8', substation: '#e3c6ff', stale: '#a5afb8' };

/** Published utility lines and substations (planning reference, not an energized state), as GeoJSON for either map. */
export async function loadPowerNetwork({ fetchImpl = fetch, url = new URL('../data/power-network.json', import.meta.url), now = Date.now() } = {}) {
  const r = await fetchImpl(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw Error(`Utility network reference HTTP ${r.status}`);
  const snapshot = validateNetworkSnapshot(await r.json());
  const features = [], problems = [];
  for (const spec of NETWORK_SOURCES) {
    const source = snapshot.sources.find(x => x.id === spec.id), problem = networkSourceProblem(source, now);
    if (problem) problems.push(`${spec.label}: ${problem}`);
    for (const f of source?.features || []) {
      const g = f.geometry, color = problem ? POWER_NETWORK_COLORS.stale : POWER_NETWORK_COLORS[f.kind];
      const geometry = Number.isFinite(g.x) ? { type: 'Point', coordinates: [g.x, g.y] } : { type: 'MultiLineString', coordinates: g.paths };
      features.push({ type: 'Feature', id: f.key, geometry, properties: { id: f.key, kind: f.kind === 'substation' ? 'power-substation' : 'power-line',
        network: f.kind, utility: f.utility, color, dashed: f.utility === 'SCE', width: f.kind === 'line' ? 2.2 : 1.2,
        name: `${f.utility} ${f.kind === 'substation' ? 'substation' : f.kind === 'line' ? 'transmission line' : 'circuit'} · ${f.name}${f.voltage ? ' · ' + f.voltage + ' kV' : ''}` } });
    }
  }
  return { collection: { type: 'FeatureCollection', features }, snapshot, problems, generatedAt: snapshot.generatedAt };
}

/** Footprints overlapping a utility's published outage / PSPS polygon, and an exact circuit match where the utility
 * publishes one. Neither establishes individual service, a fault or the de-energized extent. */
export async function powerAreaReview(row, { network = null, read = loadPowerBuildings, now = Date.now() } = {}) {
  const target = buildingPowerTarget(row);
  const circuit = network ? matchPowerCircuit(row, network.snapshot, now) : null;
  if (!target.polygons.length) return { buildings: null, reason: target.reason, circuit };
  const result = await read(target.polygons);
  const rows = result?.rows || [];
  return { reason: target.reason, circuit, buildings: { count: rows.length, withHeight: rows.filter(b => b.height !== null).length,
    addressed: rows.filter(b => b.addresses.length).length, labels: rows.slice(0, 40).map(b => b.label), release: result?.index?.release, scope: result?.scope } };
}

/** Distance choices for county sites near a selected utility line, in miles (Classic's set). */
export const NEARBY_MILES = [0.5, 1, 2, 5];
const MILE = 1609.344;
function linePaths(geometry) {
  if (!geometry) return [];
  if (Array.isArray(geometry.paths)) return geometry.paths;
  if (geometry.type === 'LineString') return [geometry.coordinates];
  if (geometry.type === 'MultiLineString') return geometry.coordinates;
  return [];
}
/** Horizontal metres from a lon/lat point to the nearest segment of any path (local equirectangular; fine at county scale). */
export function distanceToPaths(point, paths) {
  const [lon, lat] = point, kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
  let best = Infinity;
  for (const path of paths) for (let i = 0; i < path.length; i++) {
    const ax = (path[i][0] - lon) * kx, ay = (path[i][1] - lat) * ky;
    if (i === 0) { best = Math.min(best, Math.hypot(ax, ay)); continue; }
    const bx = (path[i - 1][0] - lon) * kx, by = (path[i - 1][1] - lat) * ky, dx = ax - bx, dy = ay - by, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(bx * dx + by * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(bx + t * dx, by + t * dy));
  }
  return best;
}
/** Authorized pumps and county facilities within `miles` of every published part of a selected line or circuit, nearest
 * first. Straight-line distance only: never a service territory, an electrical connection or a predicted outage. */
export function nearbySites(geometries, sites, { miles = 2, limit = 12 } = {}) {
  const paths = geometries.flatMap(linePaths).filter(p => p.length);
  const out = { pump: { rows: [], total: 0, loaded: 0 }, asset: { rows: [], total: 0, loaded: 0 }, unknown: 0, paths: paths.length };
  if (!paths.length) return out;
  for (const c of sites) {
    if (!c?.private || !(c.kind in out) || typeof out[c.kind] !== 'object') continue;
    const group = out[c.kind]; group.loaded++;
    const at = c.features?.find(f => f.geometry?.type === 'Point')?.geometry.coordinates;
    if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) { out.unknown++; continue; }
    const d = distanceToPaths(at, paths);
    if (d <= miles * MILE) group.rows.push({ id: c.id, name: c.name, distance: d, concern: c });
  }
  for (const k of ['pump', 'asset']) { const g = out[k]; g.rows.sort((a, b) => a.distance - b.distance); g.total = g.rows.length; g.rows = g.rows.slice(0, limit); }
  return out;
}
export const mileLabel = m => m < 0.1 * MILE ? '<0.1 mi' : (m / MILE).toFixed(1) + ' mi';
/** A selected published line or circuit as a Command reference record (built on demand from the loaded network). */
export function networkLineConcern(network, id) {
  const f = network?.collection?.features.find(x => x.properties?.id === id && x.geometry?.type !== 'Point');
  if (!f) return null;
  const p = f.properties;
  return { id: 'power-line:' + id, kind: 'power-line', name: p.name, group: 3, review: false,
    change: 'Published utility line · operating state not shown', time: Date.parse(network.generatedAt) || null, timeLabel: 'Network snapshot',
    quality: p.color === POWER_NETWORK_COLORS.stale ? 'Source failed or overdue in this snapshot; verify with the utility' : 'Utility publication; planning reference only',
    nextAction: 'Use the utility outage map for live status.', features: [{ ...f, properties: { ...p, id: 'power-line:' + id, kind: 'power-line-selected' } }],
    evidence: [], links: [], details: ['Published line geometry, not live switching or a service territory.'], networkGeometry: f.geometry };
}

// ---------- waterway / irrigation connections ----------
export const WATERWAY_COLOR = '#8fc7b0';
const WATERWAY_ANCHOR = { MIL: 'Millerton', PNF: 'Pine Flat', SJMC1: 'Mendota watchpoint' };

/** Classic's documentary supply relationships as reference records. The map point is the existing reservoir or gauge
 * reference, never an intake, gate or modeled route. @param {object} data irrigation-sources.json
 * @param {{id:string,name:string,latitude:number,longitude:number}[]} stations reservoir and gauge references */
export function waterwayConcerns(data, stations) {
  if (data?.version !== 1 || !Array.isArray(data.sources) || !Array.isArray(data.connections)) throw Error('Waterway connection register is invalid.');
  const sources = new Map(data.sources.map(s => [s.id, s]));
  const checked = Date.parse(data.checkedDate + 'T12:00:00Z');
  const common = { kind: 'waterway-connection', group: 3, review: false, evidence: [], time: Number.isFinite(checked) ? checked : null,
    timeLabel: 'Sources checked', revision: data.checkedDate,
    quality: 'Published supply relationship · not current flow, gate settings or verified connectivity',
    nextAction: 'Confirm deliveries, gates and diversions with the district or operator.' };
  const rows = data.connections.map(c => {
    const s = stations.find(x => x.id === c.locate), refs = c.sources.map(id => sources.get(id)).filter(Boolean);
    return { ...common, id: 'waterway:' + c.id, name: `${c.title} · waterway connection`, change: c.dateLabel,
      features: s ? [point('waterway:' + c.id, s.longitude, s.latitude, { name: `${s.name} · reference for ${c.title}`, kind: 'waterway-connection', color: WATERWAY_COLOR })] : [],
      ...(s ? {} : { mapGap: 'No reference point for this connection. No location is inferred.' }),
      details: [c.nodes.join(' → '), c.note,
        `Map point: the existing ${WATERWAY_ANCHOR[c.locate] || c.locate} reference, not an exact intake or modeled route.`,
        ...refs.map(r => `${r.publisher} · ${r.title}: ${r.limitation}`)],
      links: refs.map(r => ({ label: r.title, url: r.url })) };
  });
  const request = data.request;
  return [{ ...common, id: 'waterway-connections', name: 'Waterway and irrigation connections',
    change: `${rows.length} documented supply relationships · ${data.sources.length} district and agency sources`,
    features: [...new Map(rows.flatMap(r => r.features).map(f => [f.geometry.coordinates.join(','), f])).values()],
    details: [data.scope,
      'Arrows describe published supply relationships, not modeled routes, current flow, gate settings or verified asset-level connectivity.',
      ...rows.map(r => `${r.name.replace(' · waterway connection', '')}: ${r.details[0]}`),
      ...data.sources.map(s => `${s.publisher} · ${s.title} (${s.kind}) · ${s.status}. ${s.coverage}. ${s.dateLabel}.`),
      ...(request?.priorityAgencies?.length ? [`District coordination: ${request.priorityAgencies.join(', ')}.`] : [])],
    links: [{ label: 'Planning guide · district sources', url: '../planning.html#irrigation-connections' },
      { label: 'District data request text', url: '../irrigation-data-request.txt' }] }, ...rows];
}

// ---------- planning questions ----------
export const QUESTION_COLOR = '#b9a2e8';

/** Classic's prepared planning questions as reference records: what the data raises before a storm and who can answer it.
 * Assigning a follow-up in Work is how a question gets answered. @param {object} data site/data/planning/questions.json */
export function planningQuestionConcerns(data) {
  const d = validateQuestions(data), generated = Date.parse(d.generatedAt);
  const common = { kind: 'planning-question', group: 3, review: false, evidence: [], links: [], revision: d.generatedAt,
    time: Number.isFinite(generated) ? generated : null, timeLabel: 'Questions prepared', quality: 'Prepared from public and county references · unanswered here' };
  const rows = questionsFor(d.questions, COUNTY).map(q => {
    const id = 'question:' + q.id, owner = questionOwner(q), at = Number.isFinite(q.lon) && Number.isFinite(q.lat);
    const features = [];
    if (q.geometry) features.push({ type: 'Feature', id: id + ':area', geometry: { type: 'Polygon', coordinates: q.geometry.rings },
      properties: { id, name: `${q.title} · flood-zone pocket`, kind: 'planning-question', color: QUESTION_COLOR } });
    if (at) features.push(point(id, q.lon, q.lat, { name: q.title, kind: 'planning-question', color: QUESTION_COLOR }));
    return { ...common, id, name: q.title, change: `${QUESTION_KINDS[q.kind]} · ${q.place}`, features,
      ...(at ? {} : { mapGap: 'County-wide question; no map location.' }),
      nextAction: `Answer from ${owner}. Assign a follow-up to record the answer.`,
      details: [q.detail, `Answer from: ${owner}.`, `Source: ${q.source}.`,
        ...(q.nearby || []).map(n => `Nearby · ${n.name} (${n.kind}) · ${n.miles.toFixed(1)} mi${n.address ? ' · ' + n.address : ''}`)] };
  });
  const counts = Object.entries(QUESTION_KINDS).map(([k, label]) => [label, d.questions.filter(q => q.kind === k).length]).filter(([, n]) => n);
  return [{ ...common, id: 'planning-questions', name: 'Planning questions', change: `${rows.length} prepared questions · ${counts.map(([l, n]) => `${n} ${l.toLowerCase()}`).join(' · ')}`,
    features: rows.flatMap(r => r.features.filter(f => f.geometry.type === 'Point')),
    nextAction: 'Select a question to see why it is asked and who can answer it.',
    details: ['Questions the data raises before a storm, and which agency can answer each. Prepared from FEMA flood zones, county parcels and sandbag sites, the National Inventory of Dams, levee references and the County buildings inventory; they are not findings or deficiencies.',
      ...counts.map(([l, n]) => `${l}: ${n}`),
      ...Object.entries(d.exposure || {}).map(([place, e]) => `${place} · ${e.sfhaParcels} parcels in the 1% zone · ${e.sandbagSites} sandbag site${e.sandbagSites === 1 ? '' : 's'} · ${e.fireStations} fire station${e.fireStations === 1 ? '' : 's'}`)],
    links: [{ label: 'Planning guide', url: '../planning.html' }] }, ...rows];
}

// ---------- County snow fleet (Samsara collector snapshot) ----------
export const FLEET_FILE = Object.freeze({ live: 'snow-fleet/latest.json', sample: 'snow-fleet/sample.json' });

/** Classic's snow fleet as Command records: an overview with readiness counts, repair priority and routes that need a
 * pass, and one record per unit. Positions are delayed by contract; a stale feed greys units, a stopped feed hides them.
 * @param {object|null} snapshot the collector file, or null when it is not published yet @param {{error?:string|null, now?:number}} [options] */
export function fleetConcerns(snapshot, { error = null, now = Date.now() } = {}) {
  const base = { kind: 'snow-fleet', group: 3, review: false, evidence: [], links: [], details: [], features: [] };
  if (!snapshot) return [{ ...base, id: 'snow-fleet', name: 'County snow fleet', change: error || 'Snow fleet feed not connected yet (Samsara collector pending)',
    time: null, timeLabel: 'Feed', quality: 'No fleet positions; nothing is assumed about plows or blowers', nextAction: 'Check fleet status with Road Maintenance & Operations.',
    details: ['The Samsara collector has not published a snapshot yet. Add ?snowfleet=sample to Command to preview the Oct 29 export.'] }];
  const fleet = validateFleet(snapshot), age = feedAge(fleet, now), generated = Date.parse(fleet.generatedAt);
  const asOf = generated - fleet.delayMinutes * 60000, hidden = !!fleet.error || age.state === 'stopped', grey = age.state === 'stale';
  const old = age.hours < 48 ? `${Math.round(age.hours)} h` : `${Math.round(age.hours / 24)} days`;
  const quality = [fleet.sample ? 'SAMPLE · Samsara export, not live' : null, fleet.error ? `Feed problem: ${fleet.error}` : null,
    age.state === 'stopped' ? `Feed stopped ${old} ago; units hidden` : age.state === 'stale' ? `Feed ${old} old; positions may be out of date` : null,
    `Positions delayed at least ${fleet.delayMinutes} min; no driver information published`].filter(Boolean).join(' · ');
  const s = fleetSummary(fleet), shop = repairPriority(fleet), need = needsPass(fleet.routes, now);
  const common = { ...base, time: asOf, timeLabel: 'Positions as of', quality, links: [] };
  const units = hidden ? [] : fleet.vehicles.map(v => {
    const id = 'fleet:' + v.id, st = FLEET_STATUS[v.status], color = grey ? '#7d8790' : st.color, features = [];
    if (v.trail.length > 1 && v.lon !== null) features.push({ type: 'Feature', id: id + ':trail', geometry: { type: 'LineString', coordinates: [...v.trail.map(p => [p[0], p[1]]), [v.lon, v.lat]] },
      properties: { id, name: `${unitName(v)} · recent track`, kind: 'snow-fleet', color: '#4aa3ff' } });
    if (v.lon !== null) features.push(point(id, v.lon, v.lat, { name: `${unitName(v)} · ${st.label}`, kind: 'snow-fleet', color, label: v.status === 'in-shop' ? `${v.id} · in shop` : v.id }));
    return { ...common, id, name: unitName(v), change: `${st.label}${v.statusBasis ? ` (${v.statusBasis})` : ''}`, features,
      time: v.seen ? Date.parse(v.seen) : asOf, timeLabel: v.seen ? 'Position as of' : 'Positions as of',
      ...(v.lon === null ? { mapGap: 'No GPS position in this snapshot (or newer than the published delay). No location is inferred.' } : {}),
      nextAction: v.status === 'in-shop' ? 'Confirm the repair and return date with Fleet Services.' : 'Confirm assignment with Road Maintenance & Operations.',
      details: [v.yard ? `Home yard: ${v.yard}` : null, v.onRoute ? `On snow route: ${v.onRoute}` : null,
        v.expectedBack ? `Expected back ${new Date(v.expectedBack).toISOString().slice(0, 10)}` : v.status === 'in-shop' ? 'Return date not set' : null,
        `${fleet.source}. Status is the fleet feed's, not a work order system.`].filter(Boolean) };
  });
  return [{ ...common, id: 'snow-fleet', name: 'County snow fleet',
    change: hidden ? (fleet.error ? 'Snow fleet data unavailable' : `Feed stopped ${old} ago`) : `${s.available} available · ${s.inShop} in shop${s.notReporting === null ? '' : ` · ${s.notReporting} not reporting GPS`}`,
    features: units.flatMap(u => u.features),
    nextAction: shop.length ? 'Review repair priority with Fleet Services before snow.' : 'Confirm staffing and routes with Road Maintenance & Operations.',
    details: hidden ? [quality] : [
      ...s.byType.map(t => `${t.label}s: ${t.available} available${t.inShop ? ` · ${t.inShop} in shop` : ''}`),
      ...(shop.length ? ['Repair priority (plows first, then blowers; earliest expected return first):',
        ...shop.map((v, i) => `${i + 1}. ${unitName(v)}${v.expectedBack ? ` · expected back ${new Date(v.expectedBack).toISOString().slice(0, 10)}` : ' · return date not set'}`)] : []),
      ...(fleet.routes.length ? need.length ? ['Priority 1–2 routes with no pass in 6 h:', ...need.slice(0, 10).map(r => `${r.name} · ${r.lastPass ? 'last pass ' + new Date(r.lastPass).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'no pass recorded'}${r.by ? ' by ' + r.by : ''}`)]
        : ['Every priority 1–2 route has a pass within 6 h.'] : ['Route last-pass needs location history with coordinates; not in this feed yet.']),
      ...(fleet.tooRecent ? [`${fleet.tooRecent} position(s) newer than the published delay were withheld.`] : []),
      'Units without GPS are not reporting: their condition is unknown, not available.'] }, ...units];
}

// ---------- Waze reports (Classic's Storm now rows and map marks) ----------
export const WAZE_FILE = 'waze-latest.json';
const WAZE_COLORS = { Flooding: '#3fa9f5', 'Road closed': '#e5484d', 'Hazard on road': '#c86bfa' };
const WAZE_GREY = '#7d8790';
const WAZE_CREDIT = 'Data provided by Waze App. Learn more at Waze.com.';
const WAZE_LINKS = [{ label: 'Waze App (data credit)', url: 'https://www.waze.com' }];

/** Waze for Cities partner snapshot as Command records. Unverified crowd reports, so never above planning review:
 * flooding reports and Medium+ or worsening unusual traffic ask for review (Classic ranked these "Next"), closures and
 * hazards collapse into the overview, as Classic's summary row did. A missing file means the county feed is not
 * published (no partner key yet), never "no reports". A failed check keeps the last snapshot, marked as retained.
 * @param {object|null} snapshot waze-latest.json @param {{error?: string|null, now?: number}} [options]
 * @returns {import("../../command/src/contracts.ts").Concern[]} */
export function wazeConcerns(snapshot, { error = null, now = Date.now() } = {}) {
  const base = { kind: 'waze', group: 3, evidence: [], links: WAZE_LINKS, features: [] };
  if (!snapshot) return [{ ...base, id: 'waze', name: 'Waze reports', review: false, time: null, timeLabel: 'Feed',
    change: error || 'Waze feed not published yet (county partner key pending)',
    quality: 'No Waze reports loaded; nothing is assumed about roads',
    nextAction: 'Use county road records, cameras and field reports.',
    details: ['The Waze for Cities collector publishes data/waze-latest.json only when WAZE_FEED_URL is set and WAZE_PUBLISH is on.', WAZE_NOTE] }];
  const d = validateWazeSnapshot(snapshot, now), reports = wazeReports(d, now), traffic = wazeTraffic(d, now);
  const checked = Date.parse(d.checkedAt ?? ''), overdue = !Number.isFinite(checked) || !fresh(checked, WAZE_MAX_AGE, now);
  const sourceState = [error ? `Current check failed (${error}); last snapshot retained` : null,
    d.error ? 'Collector check failed; reports may be old' : overdue ? 'Feed check overdue; reports may be old' : null].filter(Boolean).join(' · ');
  const quality = ['Unverified Waze user report', sourceState || null].filter(Boolean).join(' · ');
  const grey = overdue || !!error;
  const nextAction = 'Confirm with a camera, field crew or county road records before acting.';
  const rows = [];
  for (const r of reports) {
    const id = 'waze:' + r.id, flood = r.category === 'Flooding';
    rows.push({ ...base, id, name: r.label, review: flood, change: [r.category, r.city, r.thumbsUp ? `${r.thumbsUp} thumbs up` : null].filter(Boolean).join(' · '),
      time: Date.parse(r.reportedAt), timeLabel: 'Reported', quality, nextAction,
      features: [point(id, r.lon, r.lat, { name: r.label, kind: 'waze', color: grey ? WAZE_GREY : WAZE_COLORS[r.category], hoverText: `${r.label}\nWaze · unverified` })],
      details: [`Waze ${r.category.toLowerCase()} report${r.city ? ' in ' + r.city : ''}, ${r.ageMinutes} min old at the last check.`,
        `Waze reliability ${r.reliability ?? 'not supplied'} / 10 · confidence ${r.confidence ?? 'not supplied'} / 10.`,
        ...(r.category === 'Road closed' ? ['The same closure may also be in the county road records; do not count it twice.'] : []),
        'A report that disappears from the feed does not mean the road reopened.', WAZE_NOTE, WAZE_CREDIT] });
  }
  for (const t of traffic) {
    const id = 'waze:' + t.id, hot = t.major || t.rising;
    rows.push({ ...base, id, name: t.label, review: hot,
      change: [t.size && t.size !== 'None' ? t.size : null, t.delaySeconds !== null ? `${Math.round(t.delaySeconds / 60)} min delay` : null,
        t.speedMph !== null && t.regularMph !== null ? `${t.speedMph} mph vs usual ${t.regularMph}` : null,
        t.rising ? 'getting worse' : t.trend === -1 ? 'improving' : null].filter(Boolean).join(' · ') || 'Slower than usual for this time',
      time: Date.parse(t.updatedAt), timeLabel: 'Updated', quality: quality.replace('user report', 'traffic'), nextAction,
      features: [{ type: 'Feature', id, geometry: t.line.length > 1 ? { type: 'LineString', coordinates: t.line } : { type: 'Point', coordinates: t.line[0] },
        properties: { id, name: t.label, kind: 'waze', color: grey ? WAZE_GREY : hot ? '#d946ef' : '#c4a5fd', hoverText: `${t.label}\nWaze · unverified` } }],
      details: ['Waze flags traffic that is slower than usual for this road and time. It does not say why; check a camera or field report.',
        ...(t.lengthM !== null ? [`About ${(t.lengthM / 1609.344).toFixed(1)} mi affected.`] : []),
        `First detected ${when(Date.parse(t.detectedAt))}.`, WAZE_NOTE, WAZE_CREDIT] });
  }
  const n = c => reports.filter(r => r.category === c).length;
  const others = reports.length - n('Flooding');
  return [{ ...base, id: 'waze', name: 'Waze reports', review: others > 0 || overdue || !!d.error,
    change: [`${n('Flooding')} flooding`, `${n('Road closed')} road closed`, `${n('Hazard on road')} hazards`, `${traffic.length} unusual traffic`].join(' · ') + (sourceState ? ' · ' + sourceState.toLowerCase() : ''),
    time: Number.isFinite(checked) ? checked : null, timeLabel: 'Waze feed checked', quality,
    nextAction: others ? 'Compare Waze closures and hazards with county road closures.' : nextAction,
    features: rows.flatMap(r => r.features),
    details: [`${reports.length} storm-relevant reports and ${traffic.length} unusual-traffic segments inside Fresno County.`,
      ...(d.possiblyTruncated ? ['The Waze feed hit its event limit; some reports may be missing.'] : []),
      'Colours: blue flooding · red road closed · violet hazard · magenta / lilac unusual traffic. Grey when the feed is overdue.',
      'Closures may also be in the county road records; do not count them twice.', WAZE_NOTE, WAZE_CREDIT] }, ...rows];
}

// ---------- Storm calls for service (CHP live log, Fresno Fire posted a day late) ----------
export const CALLS_FILE = 'calls-latest.json';
const CALL_LINKS = [{ label: 'CHP traffic incidents (live)', url: CHP_PAGE }, { label: 'Fresno Fire incident dashboard', url: FIRE_DASHBOARD }];
const CALL_COVERAGE = 'CHP covers state highways and the roads it patrols; Fresno Fire covers the City of Fresno only. Fresno PD, the Sheriff, Clovis and County Fire / CAL FIRE do not publish calls, so a quiet map is not a quiet county.';

/** Storm-related calls for service as Command records. Active CHP calls about flooding, trees, wires, rescues and storm
 * closures ask for review; weather advisories and Fresno Fire calls (already a day old when posted) are reference only.
 * New CHP calls carry `pulse` so the 3D map rings them. A missing file means the collector has not run yet, never "no calls".
 * @param {object|null} snapshot calls-latest.json @param {{error?: string|null, now?: number}} [options]
 * @returns {import("../../command/src/contracts.ts").Concern[]} */
export function callConcerns(snapshot, { error = null, now = Date.now() } = {}) {
  const base = { kind: 'call', group: 3, evidence: [], links: CALL_LINKS, features: [] };
  if (!snapshot) return [{ ...base, id: 'calls', name: 'Storm calls for service', review: false, time: null, timeLabel: 'Feed',
    change: error || 'Calls not collected yet', quality: 'No calls loaded; nothing is assumed about roads or neighborhoods',
    nextAction: 'Use the CHP incident page and county dispatch.', details: [CALL_COVERAGE, CALLS_NOTE] }];
  const d = validateCallsSnapshot(snapshot, now), rows = callRows(d, now);
  const health = key => {
    const s = d.sources[key], checked = Date.parse(s.checkedAt ?? ''), max = key === 'chp' ? CHP_MAX_AGE : FIRE_MAX_AGE;
    return s.error ? `${key === 'chp' ? 'CHP' : 'Fresno Fire'} check failed; last calls retained`
      : !fresh(checked, max, now) ? `${key === 'chp' ? 'CHP' : 'Fresno Fire'} check overdue` : null;
  };
  const problems = [error ? `Current check failed (${error}); last snapshot retained` : null, health('chp'), health('fire')].filter(Boolean);
  const out = rows.map(r => {
    const id = 'call:' + r.id, chp = r.source === 'chp', grey = r.stale || !!error;
    const review = chp && !grey && r.category !== 'Weather on road';
    const source = chp ? 'CHP dispatch' : 'Fresno Fire';
    const quality = [chp ? 'CHP dispatch log' : 'Fresno Fire record, posted about a day after the call', grey ? 'source check overdue or failed' : null].filter(Boolean).join(' · ');
    const color = grey ? CALL_GREY : CALL_COLORS[r.category];
    return { ...base, id, name: r.name, review,
      change: [r.category, chp ? (r.areaWide ? 'area-wide' : 'active on the CHP log') : r.clearedAt ? 'cleared' : null, `${source}`].filter(Boolean).join(' · '),
      time: Date.parse(r.reportedAt), timeLabel: chp ? 'Logged' : 'Alarm', quality,
      nextAction: chp ? 'Check a camera or the CHP log, then confirm with road crews before routing around it.' : 'Use as history: compare with county road and drainage records for repeat locations.',
      features: r.lon === null ? [] : [point(id, r.lon, r.lat, { name: r.label, kind: 'call', color, pulse: r.fresh && !grey,
        hoverText: `${r.label}\n${source} · ${r.category.toLowerCase()}` })],
      ...(r.lon === null ? { mapGap: 'Area-wide CHP advisory. CHP logs these at its own office, so no place is shown.' } : {}),
      details: [
        `${source} ${chp ? 'log' : 'incident'} ${r.ref}: ${r.type}.`,
        chp ? `Logged ${when(Date.parse(r.reportedAt))}, ${r.ageMinutes} min before this check. It leaves the map when CHP closes the log.`
          : `Alarm ${when(Date.parse(r.reportedAt))}${r.clearedAt ? `; last unit cleared ${when(Date.parse(r.clearedAt))}` : ''}.`,
        chp ? 'Location is the road and cross street CHP logged.' : 'Point rounded to about a city block; the address is not published.',
        CALLS_NOTE] };
  });
  const n = c => rows.filter(r => r.category === c).length, live = rows.filter(r => r.source === 'chp').length;
  const fireNewest = Date.parse(d.sources.fire.newest ?? '');
  const checked = Math.max(...['chp', 'fire'].map(k => Date.parse(d.sources[k].checkedAt ?? '')).filter(Number.isFinite), -Infinity);
  return [{ ...base, id: 'calls', name: 'Storm calls for service', review: problems.length > 0,
    change: [...CALL_CATEGORIES.filter(n).map(c => `${n(c)} ${c.toLowerCase()}`), `${live} live CHP`, `${rows.length - live} Fresno Fire (7 days)`].join(' · ') + (problems.length ? ' · ' + problems.join(' · ').toLowerCase() : ''),
    time: Number.isFinite(checked) ? checked : null, timeLabel: 'Calls checked', quality: problems.join(' · ') || 'Public dispatch records',
    nextAction: live ? 'Open the live CHP calls first; Fresno Fire calls show where the last storm hit.' : 'No live CHP storm calls; Fresno Fire calls show where the last storm hit.',
    features: out.flatMap(r => r.features),
    details: [`${live} storm-related calls on CHP's live Fresno log and ${rows.length - live} Fresno Fire storm calls in the last 7 days.`,
      `Fresno Fire posts calls about a day late; newest posted call ${when(fireNewest)}.`,
      ...(d.sources.fire.possiblyTruncated ? ['The Fresno Fire query hit its record limit; older calls may be missing.'] : []),
      'Colours: blue flooding · green trees & debris · yellow wires & power · red water rescue · orange road closed · slate weather. Grey when a source check is overdue. New CHP calls pulse on the 3D map.',
      CALL_COVERAGE, CALLS_NOTE] }, ...out];
}

// ---------- County creek and canal level sensors (ToltHawk) ----------
export const SENSORS_FILE = 'creek-sensors-latest.json';
const SENSOR_LINKS = [{ label: 'County sensor dashboard (ToltHawk)', url: SENSOR_DASHBOARD }];

/** The County's own water-level sensors as Command records. A current reading at a confirmed County alert level asks for review; old
 * readings never do. A site silent for a week leaves the map but keeps its record, so it is never mistaken for low water.
 * @param {object|null} snapshot creek-sensors-latest.json @param {{error?: string|null, now?: number}} [options]
 * @returns {import("../../command/src/contracts.ts").Concern[]} */
export function creekSensorConcerns(snapshot, { error = null, now = Date.now() } = {}) {
  const base = { kind: 'sensor', group: 3, evidence: [], links: SENSOR_LINKS, features: [] };
  if (!snapshot) return [{ ...base, id: 'creek-sensors', name: 'County creek sensors', review: false, time: null, timeLabel: 'Feed',
    change: error || 'Sensor readings not collected yet', quality: 'No readings loaded; nothing is assumed about creek levels',
    nextAction: 'Use the County sensor dashboard.', details: [SENSOR_NOTE] }];
  const d = validateCreekSensors(snapshot, now), all = sensorRows(d, now), overdue = !sensorCheckFresh(d, now);
  const sourceState = error || d.error ? 'Last check failed; earlier readings kept' : overdue ? 'Sensor check overdue' : null;
  const layerUpdated = Date.parse(d.layerUpdated ?? '');
  const out = all.map(({ site, points, display, mapped }) => {
    const id = 'sensor:' + site.id, over = display.current && ['action', 'minor'].includes(display.status);
    const quality = [display.time === null ? 'No reading' : display.current ? 'Automatic reading' : 'Old reading', sourceState].filter(Boolean).join(' · ');
    return { ...base, id, name: site.name, review: over, ...(over ? { group: 1 } : {}), time: display.time, timeLabel: 'Last reading',
      change: over ? `${display.mapLabel} · ${display.label}` : display.current ? `${display.mapLabel}${site.shared ? '' : ` · County alert at ${site.levels[0]} ft`}` : display.time === null ? 'Not reporting' : `Not current · last ${display.mapLabel}`,
      quality,
      nextAction: over ? 'Check the crossing with road crews or a camera, then compare nearby rain and gauges.'
        : display.current ? 'Watch the trend against the County alert levels.' : 'Do not use this level. Check the sensor with whoever maintains it.',
      features: mapped ? [point(id, site.lon, site.lat, { name: site.name, kind: 'gauge', color: display.color, gaugeDisplay: display,
        gaugeLabel: display.shortName, readout: display.readout, hoverText: display.hoverText })] : [],
      ...(mapped ? {} : { mapGap: 'No reading in the last 7 days, so it is not drawn on the map.' }),
      evidence: display.time === null ? [] : [{ label: site.name, value: display.value, units: 'ft', time: display.time,
        quality: display.current ? 'Observed' : 'Old / unavailable observation', source: SENSOR_DASHBOARD,
        points: points.map(([time, value]) => ({ time, value })) }],
      details: [
        `County alert levels: ${levelText(site)}.${site.shared ? ' Many County sites share these numbers, so they may be defaults. They do not color this gauge until someone confirms them.' : ''}`,
        SENSOR_NOTE] };
  });
  const current = all.filter(r => r.display.current).length, alerting = out.filter(r => r.review).length, mapped = all.filter(r => r.mapped).length;
  const checked = Date.parse(d.checkedAt ?? ''), newest = Math.max(...all.map(r => r.display.time ?? -Infinity));
  const stopped = d.via === 'layer' && Number.isFinite(layerUpdated) && now - layerUpdated > SENSOR_MAP_AGE;
  return [{ ...base, id: 'creek-sensors', name: 'County creek sensors', review: false,
    change: stopped ? `Waiting for ToltHawk: its map layer last updated ${when(layerUpdated)}`
      : [`${current} of ${all.length} reporting`, alerting ? `${alerting} at a County alert level` : null, sourceState?.toLowerCase()].filter(Boolean).join(' · '),
    time: Number.isFinite(checked) ? checked : null, timeLabel: 'Sensors checked', quality: sourceState || (stopped ? 'No current readings' : 'Automatic readings'),
    nextAction: mapped ? 'Open any sensor for its trend and alert levels.' : 'Use the County sensor dashboard until readings return here.',
    features: out.flatMap(r => r.features),
    details: [Number.isFinite(newest) ? `Newest reading ${when(newest)} (${ageText(now - newest)}).` : 'No readings held.',
      ...(d.apiError ? ['The direct ToltHawk connection failed at the last check, so the public map layer was tried instead.'] : []),
      ...all.map(r => `${r.site.name}: ${r.display.mapLabel}`), SENSOR_NOTE] }, ...out];
}
