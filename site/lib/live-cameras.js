/** Every live camera Command shows, from two publishers: Caltrans highway cameras and ALERTCalifornia ridge cameras.
 *  docs/live-cameras.md has the sources, the terms and the limits. Pure: no page, no map. */
import { CAMERA_FEED, normalizeCameras, cameraAvailability } from './camera-model.js';

export const CAMERA_STALE_MS = 10 * 60000;
/** ALERTCalifornia's list is rewritten about once a minute; past this its online and offline marks mean nothing. */
export const RIDGE_STALE_MS = 30 * 60000;
const ON = '#8fd3ff', OFF = '#aab5bf';
const STREAM = /^Axis-[A-Za-z0-9]+$/;
const DIRECTIONS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** @typedef {{id:string,record:string,name:string,publisher:'caltrans'|'alertcalifornia',imageUrl:string|null,videoUrl:string|null,pageUrl:string|null,
 *   usable:boolean,status:string,intervalMs:number}} LiveCamera `record` is the entry a tap opens. */

/** "FRE-41-AT TULARE AVE" on SR-41 becomes "SR-41 at Tulare Ave". @param {string} name @param {string} route */
export function roadCameraName(name, route) {
  const words = { AT: 'at', TO: 'to', RTE: 'Route', IC: 'interchange', 'N/O': 'north of', 'S/O': 'south of', 'E/O': 'east of', 'W/O': 'west of',
    JNO: 'just north of', JSO: 'just south of', JEO: 'just east of', JWO: 'just west of', WB: 'westbound', EB: 'eastbound', NB: 'northbound', SB: 'southbound' };
  const place = name.trim().replace(/^[A-Z]{3}-\d+-/, '').split(/\s+/).filter(w => w !== 'SEP')
    .map(w => words[w] ?? (/^\d/.test(w) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase())).join(' ').replace(/\bRoute 5\b/, 'I-5');
  return `${route} ${place}`;
}
/** Which way a camera reports it is pointing, or null. The publisher leaves 0 where a camera does not report it. */
export const facing = pan => Number.isFinite(pan) && pan !== 0 ? DIRECTIONS[Math.round((((pan % 360) + 360) % 360) / 45) % 8] : null;

const resting = c => !c.usable || c.status.startsWith('Offline');
const point = (id, lon, lat, name, on, hoverText) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { id, name, kind: 'camera', color: on ? ON : OFF, hoverText } });

/** The rest of Caltrans's Fresno County cameras, beside the few whose place and name are checked by hand.
 *  A camera whose own name starts with another county (TUL-99) is misfiled by Caltrans and left out. */
function otherRoadCameras(catalog, curated) {
  const known = new Set(curated.map(c => c.index)), rows = [];
  for (const { cctv: c } of catalog.data) {
    const at = c?.location, sourceName = String(at?.locationName ?? '').trim(), index = String(c?.index);
    if (at?.county !== 'Fresno' || !sourceName.startsWith('FRE-') || known.has(index)) continue;
    known.add(index);
    rows.push({ id: `caltrans-d6-${index}`, index, name: roadCameraName(sourceName, at.route), sourceName, county: 'Fresno', route: at.route,
      longitude: Number(at.longitude), latitude: Number(at.latitude) });
  }
  return rows;
}
/** @param {any} watchlist @param {any} catalog @param {string|null} error @param {number} now */
function roadCameras(watchlist, catalog, error, now) {
  const cameras = catalog ? normalizeCameras(catalog, [...watchlist.cameras, ...otherRoadCameras(catalog, watchlist.cameras)], catalog.checkedAt ?? now)
    : watchlist.cameras.map(c => ({ ...c, checked: null, inService: null, error: 'Waiting for the Caltrans list' }));
  return cameras.filter(c => Number.isFinite(c.longitude) && Number.isFinite(c.latitude)).map(c => {
    const { usable, label, reason } = cameraAvailability(c, error, now, CAMERA_STALE_MS);
    /** @type {LiveCamera} */
    const live = { id: c.id, record: c.id, name: c.name, publisher: 'caltrans', imageUrl: usable ? c.imageUrl : null, videoUrl: usable ? c.videoUrl : null, pageUrl: null,
      usable, status: usable ? '' : label, intervalMs: c.imageIntervalMs ?? 60_000 };
    return { live: [live], id: c.id, name: c.name, lon: c.longitude, lat: c.latitude, on: usable, change: usable ? 'In service' : label,
      quality: usable ? 'Caltrans highway camera' : reason, checked: c.checked, details: [c.note].filter(Boolean),
      links: [{ label: 'About Caltrans cameras', url: watchlist.documentationUrl }] };
  });
}
/** @param {any} feed the ALERTCalifornia feature list with `checkedAt` and `editedAt` @returns {Map<string,{online:boolean,pan:number}>} */
function ridgeStates(feed) {
  if (!Array.isArray(feed?.features)) throw Error('ALERTCalifornia camera list has an unexpected format.');
  return new Map(feed.features.map(({ attributes: a }) => [String(a?.imageURL).split('/').at(-2), { online: a?.isOnline === 'online' && a?.isActive === 'active', pan: a?.positionPan }]));
}
function ridgeCameras({ ridge }, feed, error, now) {
  const current = feed && !error && now - feed.checkedAt <= RIDGE_STALE_MS && now - feed.editedAt <= RIDGE_STALE_MS;
  const states = current ? ridgeStates(feed) : new Map();
  return ridge.sites.map(site => {
    const live = site.cameras.map(({ stream, number }) => {
      if (!STREAM.test(stream)) throw Error('Camera watchlist has an invalid stream.');
      const state = states.get(stream), toward = state?.online ? facing(state.pan) : null;
      return { id: stream, record: site.id, name: number ? `${site.name} ${number}` : site.name, publisher: 'alertcalifornia',
        imageUrl: `https://cameras.alertcalifornia.org/public-camera-data/${stream}/latest-frame.jpg`, videoUrl: null, pageUrl: `https://cameras.alertcalifornia.org/?id=${stream}`,
        // An offline camera still serves its last picture, which can be days old: it is shown, and said to be old.
        usable: true, intervalMs: 60_000,
        status: !state ? 'Not known if online. Check the time on the picture' : !state.online ? 'Offline. Old picture, time printed on it' : toward ? `Online, facing ${toward}` : 'Online' };
    });
    const on = live.filter(c => states.get(c.id)?.online).length;
    return { live, id: site.id, name: site.name, lon: site.longitude, lat: site.latitude, on: on > 0, online: on,
      change: !current ? 'Not known if online' : on === live.length ? 'Online' : on ? `${on} of ${live.length} online` : 'Offline',
      quality: 'ALERTCalifornia ridge camera', checked: feed?.checkedAt ?? null,
      details: ['Fire agencies aim these cameras, so the view can change at any time. Some shut down in winter storms to save power.'],
      links: [{ label: 'ALERTCalifornia terms of use', url: ridge.termsUrl }] };
  });
}

/** One parent entry ("cameras"), one per highway camera and one per ridge, all with map points. The parent carries `cameraPlaces`:
 *  the cameras worth opening for each creek, river, lake and burn scar, in the order they are shown.
 * @param {any} watchlist camera-watchlist.json
 * @param {{catalog?:any,catalogError?:string|null,ridge?:any,ridgeError?:string|null}} sources @param {number} [now]
 * @returns {import("../../command/src/contracts.ts").Concern[]} */
export function cameraConcerns(watchlist, { catalog = null, catalogError = null, ridge = null, ridgeError = null } = {}, now = Date.now()) {
  if (!Array.isArray(watchlist?.cameras) || !Array.isArray(watchlist.ridge?.sites) || !watchlist.places) throw Error('Camera watchlist has an unexpected format.');
  const roads = roadCameras(watchlist, catalog, catalogError, now), ridges = ridgeCameras(watchlist, ridge, ridgeError, now), all = [...ridges, ...roads];
  const common = { kind: 'camera', group: 3, review: false, evidence: [], timeLabel: 'List checked', nextAction: 'Read the time on the picture before relying on it.' };
  const rows = all.map(c => ({ ...common, id: c.id, name: c.name, change: c.change, quality: c.quality, time: c.checked,
    features: [point(c.id, c.lon, c.lat, c.name, c.on, `${c.name}\n${c.change}`)], details: c.details, links: c.links, cameras: c.live }));
  const byId = new Map(all.flatMap(c => c.live).map(c => [c.id, c]));
  const places = Object.fromEntries(Object.entries(watchlist.places).map(([place, ids]) => [place, 
    // Working cameras first: an offline one shows an old picture, and must not lead.
    ids.map(id => byId.get(id)).filter(Boolean).sort((a, b) => Number(resting(a)) - Number(resting(b)))]));
  const working = roads.filter(c => c.on).length, online = ridges.reduce((n, c) => n + c.online, 0), ridgeTotal = ridges.reduce((n, c) => n + c.live.length, 0);
  const said = [catalogError ? 'Highway cameras could not be checked' : catalog ? `${working} of ${roads.length} highway cameras in service` : 'Checking highway cameras',
    ridgeError ? 'ridge cameras could not be checked' : ridge ? `${online} of ${ridgeTotal} ridge cameras online` : 'checking ridge cameras'];
  return [{ ...common, id: 'cameras', name: 'Live cameras', time: catalog?.checkedAt ?? ridge?.checkedAt ?? null, change: 'Tap a dot on the map for its picture', quality: said.join(', '),
    features: rows.flatMap(r => r.features), cameraPlaces: places, details: [watchlist.selection, watchlist.coverageGaps],
    links: [{ label: 'Caltrans camera list', url: CAMERA_FEED }, { label: 'ALERTCalifornia terms of use', url: watchlist.ridge.termsUrl }] }, ...rows];
}

/** Which ridge cameras are online, and which way they point. @param {any} watchlist @param {typeof fetch} [fetchImpl] */
export async function loadRidgeCameras(watchlist, fetchImpl = fetch) {
  const { feedUrl, sites } = watchlist.ridge, get = async url => {
    const r = await fetchImpl(url, { credentials: 'omit', cache: 'no-store', priority: 'low', signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw Error(`ALERTCalifornia list HTTP ${r.status}`);
    const body = await r.json();
    if (body.error) throw Error('ALERTCalifornia list unavailable');
    return body;
  };
  const query = new URLSearchParams({ where: `siteId IN (${sites.map(s => `'${s.site}'`).join(',')})`, outFields: 'imageURL,isActive,isOnline,positionPan', returnGeometry: 'false', f: 'json' });
  const [list, about] = await Promise.all([get(`${feedUrl}/query?${query}`), get(`${feedUrl}?f=json`)]);
  ridgeStates(list);
  return { ...list, checkedAt: Date.now(), editedAt: about.editingInfo?.dataLastEditDate ?? 0 };
}
