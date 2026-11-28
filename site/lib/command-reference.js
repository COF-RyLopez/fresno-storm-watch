/** Reference tools moved from Classic Storm Watch into Command: county sandbag sites, Caltrans river-area cameras and
 * FEMA flood zones. Each stays reference context (group 3, never "needs attention" on its own) and keeps the
 * qualifications Classic showed: sandbag status is not stock, a camera catalog time is not an image time, and a FEMA
 * zone is a planning map, not a flood forecast. Renderer-neutral: features are plain GeoJSON for either map. */
import { SANDBAG_APP, SANDBAG_GUIDANCE, SANDBAG_STATES, validateSandbagSnapshot, sandbagHealth, sandbagHours } from './county-sandbag-model.js';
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
