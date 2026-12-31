/** Trial estimate of the ground Mill Creek floods near Wonder Valley at five modeled flows. Prepared by
 * scripts/build-mill-creek-flood-areas.py; docs/mill-creek-flood-areas.md has the method and checks. It shows where water
 * reached in a model, never how deep: the depths have not been confirmed and are not in the file. */
export const MILL_CREEK_GAUGE = 'MLPC1';
export const MILL_CREEK_FORECAST_URL = 'https://water.noaa.gov/gauges/mlpc1';
/** The modeled stretch: west, south, east, north. @type {[number, number, number, number]} */
export const MILL_CREEK_VIEW = [-119.343, 36.785, -119.285, 36.821];
/** River forecasts come out at least daily, so an older one is not compared. */
export const MILL_CREEK_FORECAST_MAX_AGE_MS = 36 * 3600000;
const COLORS = ['#1668d6', '#2f9be8', '#63c7ee', '#a6e3e4', '#f0f2c0'];
const FILL = 0.6;
/** How each modeled flow compares with the USGS yearly odds (published 2012) and with March 10, 2023. */
const CONTEXT = {
  4000: 'Smaller than the flow with a 10% chance in any year.',
  7000: 'About the flow with a 10% chance in any year.',
  12300: 'About the flow with a 4% chance in any year, and the low estimate for March 10, 2023.',
  18500: 'Between the flows with a 2% and a 1% chance in any year, and close to the high estimate for March 10, 2023.',
  21400: 'The flow with a 1% chance in any year.',
};
const dataUrl = new URL('../data/mill-creek-flood-areas.json', import.meta.url);
const flow = cfs => `${cfs.toLocaleString('en-US')} cfs`;
const rounded = cfs => flow(cfs < 1000 ? Math.round(cfs / 10) * 10 : Math.round(cfs / 100) * 100);
const clock = ms => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric',
  hour: 'numeric' }).format(ms);

/** @param {any} data The prepared file, checked. */
export function parseMillCreekFloodAreas(data) {
  const sizes = data?.sizes;
  if (data?.schemaVersion !== 1 || !Array.isArray(sizes) || !sizes.length || sizes.length > COLORS.length || !Array.isArray(data.features) ||
      !sizes.every((s, i) => Number.isFinite(s.cfs) && s.cfs > (sizes[i - 1]?.cfs ?? 0) && s.acres > 0 && Number.isInteger(s.buildings)))
    throw Error('Invalid Mill Creek flood area file');
  for (const f of data.features)
    if (f?.geometry?.type !== 'Polygon' || !sizes.some(s => s.cfs === f.properties?.cfs)) throw Error('Invalid Mill Creek flood area shape');
  return { sizes, features: data.features };
}

export async function loadMillCreekFloodAreas({ signal, fetchImpl = fetch } = {}) {
  const timeout = AbortSignal.timeout(30000);
  const response = await fetchImpl(dataUrl, { credentials: 'omit', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) throw Error(`Mill Creek flood areas HTTP ${response.status}`);
  return parseMillCreekFloodAreas(await response.json());
}

/** Shapes and colors for one flow, or for every flow when `cfs` is null.
 * Each shape in the file is only the ground a flow adds, so one flow is drawn from its own shapes and all the smaller ones.
 * @param {any} areas @param {number|null} [cfs] */
export function millCreekPicture(areas, cfs = null) {
  const color = size => COLORS[cfs === null ? areas.sizes.findIndex(s => s.cfs === size) : 1];
  return {
    type: 'FeatureCollection',
    caption: `Mill Creek flood area${cfs === null ? 's' : `, ${flow(cfs)}`} · trial estimate, not a forecast`,
    bands: cfs === null
      ? areas.sizes.map((s, i) => ({ color: color(s.cfs), label: i ? `Added at ${flow(s.cfs)}` : `Flooded at ${flow(s.cfs)}` }))
      : [{ color: color(cfs), label: `Flooded at ${flow(cfs)}` }],
    features: areas.features.filter(f => cfs === null || f.properties.cfs <= cfs).map((f, i) => ({ type: 'Feature', id: `mill-creek:${i}`,
      geometry: f.geometry, properties: { kind: 'mill-creek-flood-area', color: color(f.properties.cfs), fill: FILL } })),
  };
}

/** Where the river forecast's highest flow falls among the modeled flows. It names the sizes on both sides rather than picking one.
 * @param {any} areas @param {any} gauge normalized NWPS gauge, or null @param {number} [now] */
export function millCreekForecastNote(areas, gauge, now = Date.now()) {
  const forecast = gauge?.forecast, unit = { kcfs: 1000, cfs: 1 }[forecast?.secondaryUnits?.toLowerCase()];
  const age = now - (forecast?.issued ?? NaN);
  const points = unit && forecast.secondaryName === 'Flow' && age <= MILL_CREEK_FORECAST_MAX_AGE_MS
    ? forecast.points.filter(p => p.time >= now && Number.isFinite(p.secondary)) : [];
  if (!points.length) return 'No current river forecast to compare with these sizes.';
  const top = points.reduce((a, b) => (b.secondary > a.secondary ? b : a)), cfs = top.secondary * unit;
  const below = areas.sizes.findLast(s => s.cfs <= cfs), above = areas.sizes.find(s => s.cfs > cfs);
  const place = !below ? `below the smallest size here (${flow(above.cfs)})`
    : !above ? `at or above the largest size here (${flow(below.cfs)})`
    : `between the ${flow(below.cfs)} and ${flow(above.cfs)} sizes`;
  return `The river forecast tops out near ${rounded(cfs)} around ${clock(top.time)}, ${place}. Issued ${clock(forecast.issued)}. ` +
    'Look at a larger size too: a day ahead of one January 2023 flood, the forecast was a third too low.';
}

/** Sentences for the key, most important first. @param {any} areas @param {number|null} cfs @param {any} gauge @param {number} [now] */
export function millCreekNotes(areas, cfs, gauge, now = Date.now()) {
  const size = areas.sizes.find(s => s.cfs === cfs), first = areas.sizes[0], last = areas.sizes.at(-1);
  const buildings = n => (n ? `about ${n} building${n === 1 ? '' : 's'}` : 'no buildings');
  return [
    'Trial estimate from a computer model. Not a forecast, an evacuation map or current flooding.',
    size ? `At ${flow(size.cfs)}: about ${size.acres} acres, with ${buildings(size.buildings)} mostly inside. ${CONTEXT[size.cfs] ?? ''}`.trim()
      : `From about ${first.acres} acres and ${buildings(first.buildings)} at ${flow(first.cfs)} to ${last.acres} acres and ${buildings(last.buildings)} at ${flow(last.cfs)}.`,
    millCreekForecastNote(areas, gauge, now),
    'The flooded area matched satellite signs of the March 2023 flood. Depths are left out because they are not confirmed. The March 2023 flow is uncertain, from about 12,300 to 18,300 cfs.',
    'Uses the ground as it was in summer 2022, before the creek cut a second channel in March 2023. Leaves out bridges, sandbags, erosion and side creeks. Ground outside the color can still flood.',
  ];
}
