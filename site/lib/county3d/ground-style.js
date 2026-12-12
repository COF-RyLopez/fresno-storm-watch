/** The county ground drawn from Overture Maps (base and transportation themes) instead of aerial imagery: a cartographic
 *  palette in the manner of Living Boston (MIT, github.com/RealMithrandir/living-boston, web/src/engine/ground.ts), with
 *  warm land, green parks and orchards, blue water and grey streets with pale sidewalks. Each terrain tile gets two
 *  images: the day colours, and a night-lights image (streets lit by class, a faint glow over built-up land) that the
 *  terrain adds as emitted light after dark. Street lights are representative: the brightness follows road class, not
 *  mapped lamps. Pure functions, no DOM, so the classification is testable in Node and the drawing runs in a worker. */
import { readTile, tracePath } from './mvt.js';

/** Properties the styles read; everything else in the tile is skipped while decoding. */
export const KEYS = new Set(['subtype', 'class', 'is_intermittent', 'road_flags']);

// Draw order is the array order. width: ground metres; minPx: the narrowest a line may get in texture pixels.
// light: night brightness of a street (0..1); lit land is a soft glow.
export const STYLES = [
  // land cover (ESA WorldCover via Overture), the coarse base everywhere
  { id: 'cover-forest', fill: '#899c6b' }, { id: 'cover-shrub', fill: '#bbb38c' }, { id: 'cover-grass', fill: '#b9bd8b' },
  { id: 'cover-crop', fill: '#cbc59b' }, { id: 'cover-barren', fill: '#d8cfba' }, { id: 'cover-wetland', fill: '#a3ad88' },
  { id: 'cover-moss', fill: '#bab894' }, { id: 'cover-snow', fill: '#eceef1' }, { id: 'cover-urban', fill: '#cec6b4' },
  // land use: what the land is for
  { id: 'use-residential', fill: '#d0c8b5' }, { id: 'use-commercial', fill: '#d6ccbb', glow: 0.05 }, { id: 'use-industrial', fill: '#c8c2b7', glow: 0.04 },
  { id: 'use-civic', fill: '#d4cfb5' }, { id: 'use-farm', fill: '#cdc79c' }, { id: 'use-orchard', fill: '#aab37c' }, { id: 'use-vineyard', fill: '#bdb985' },
  { id: 'use-meadow', fill: '#c0c391' }, { id: 'use-park', fill: '#a4b47b' }, { id: 'use-sport', fill: '#97b072' }, { id: 'use-golf', fill: '#a3b97a' },
  { id: 'use-cemetery', fill: '#a8b68b' }, { id: 'use-construction', fill: '#cfbc9a' }, { id: 'use-airport', fill: '#c3c2a6' }, { id: 'use-paved', fill: '#bdb8ae', glow: 0.05 },
  // land (OpenStreetMap natural features via Overture)
  { id: 'land-trees', fill: '#8b9f6c' }, { id: 'land-grass', fill: '#b1bb87' }, { id: 'land-scrub', fill: '#a8ab82' }, { id: 'land-sand', fill: '#e2d5b3' },
  { id: 'land-rock', fill: '#c3bbad' }, { id: 'land-wetland', fill: '#a2ac86' },
  // water
  { id: 'water', fill: '#6b96a4' }, { id: 'water-dry', fill: '#a9bcb5' }, { id: 'pool', fill: '#74b9c6' },
  { id: 'river', line: '#6b96a4', width: 14, minPx: 1.1 }, { id: 'canal', line: '#6b96a4', width: 7, minPx: 0.8 },
  { id: 'stream', line: '#7c9fa9', width: 3, minPx: 0.5 },
  // transport: sidewalks first (a pale edge under every street), then streets from minor to major, rail on top
  { id: 'path', line: '#d8ceb8', width: 1.8, minPx: 0.35, minZ: 14 },
  { id: 'service', line: '#a39d93', width: 5, minPx: 0.4, minZ: 13, light: 0.1 },
  { id: 'walk-residential', line: '#c4bcad', width: 13, minPx: 0, minZ: 14, under: 'residential' },
  { id: 'residential', line: '#8a8783', width: 8.5, minPx: 0.55, minZ: 11, light: 0.25 },
  { id: 'walk-tertiary', line: '#c4bcad', width: 16, minPx: 0, minZ: 14, under: 'tertiary' },
  { id: 'tertiary', line: '#84817d', width: 11, minPx: 0.75, minZ: 10, light: 0.4 },
  { id: 'walk-secondary', line: '#c4bcad', width: 20, minPx: 0, minZ: 14, under: 'secondary' },
  { id: 'secondary', line: '#7d7a77', width: 14, minPx: 0.9, minZ: 9, light: 0.5 },
  { id: 'walk-primary', line: '#c4bcad', width: 23, minPx: 0, minZ: 14, under: 'primary' },
  { id: 'primary', line: '#787573', width: 17, minPx: 1.1, minZ: 8, light: 0.6 },
  { id: 'motorway-edge', line: '#9a958d', width: 24, minPx: 0, minZ: 12, under: 'motorway' },
  { id: 'motorway', line: '#6f6d6b', width: 20, minPx: 1, minZ: 6, light: 0.7 },
  { id: 'rail', line: '#8d8274', width: 3.5, minPx: 0.6, minZ: 10, dash: [9, 7] }
];
const INDEX = Object.fromEntries(STYLES.map((s, i) => [s.id, i]));
for (const s of STYLES) if (s.under) s.over = INDEX[s.under]; // a sidewalk is drawn wherever its street is

const COVER = { forest: 'cover-forest', shrub: 'cover-shrub', grass: 'cover-grass', crop: 'cover-crop', barren: 'cover-barren', wetland: 'cover-wetland',
  mangrove: 'cover-wetland', moss: 'cover-moss', snow: 'cover-snow', urban: 'cover-urban' };
const USE_SUBTYPE = { residential: 'use-residential', education: 'use-civic', medical: 'use-civic', religious: 'use-civic', military: 'use-industrial',
  park: 'use-park', golf: 'use-golf', cemetery: 'use-cemetery', construction: 'use-construction', horticulture: 'use-orchard', managed: 'use-park',
  entertainment: 'use-commercial', campground: 'use-meadow', landfill: 'use-industrial', resource_extraction: 'use-industrial', winter_sports: 'use-meadow' };
const USE_CLASS = { commercial: 'use-commercial', retail: 'use-commercial', industrial: 'use-industrial', orchard: 'use-orchard', vineyard: 'use-vineyard',
  farmland: 'use-farm', farmyard: 'use-farm', greenhouse_horticulture: 'use-orchard', plant_nursery: 'use-orchard', meadow: 'use-meadow', allotments: 'use-park',
  pitch: 'use-sport', stadium: 'use-sport', track: 'use-sport', playground: 'use-sport', recreation_ground: 'use-park', grass: 'use-park', village_green: 'use-park',
  garden: 'use-park', dog_park: 'use-park', aerodrome: 'use-airport', airfield: 'use-airport', parking: 'use-paved', garages: 'use-paved', railway: 'use-industrial',
  pedestrian: 'use-paved', plaza: 'use-paved', golf_course: 'use-golf', grave_yard: 'use-cemetery', brownfield: 'use-construction', greenfield: 'use-construction' };
const LAND = { forest: 'land-trees', tree: 'land-trees', wood: 'land-trees', grass: 'land-grass', grassland: 'land-grass', meadow: 'land-grass', shrub: 'land-scrub',
  scrub: 'land-scrub', heath: 'land-scrub', sand: 'land-sand', beach: 'land-sand', rock: 'land-rock', bare_rock: 'land-rock', scree: 'land-rock', wetland: 'land-wetland', marsh: 'land-wetland' };
const WATER_LINE = { river: 'river', canal: 'canal', stream: 'stream', drain: 'stream', ditch: 'stream' };
const ROAD = { motorway: 'motorway', trunk: 'motorway', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary', residential: 'residential',
  unclassified: 'residential', living_street: 'residential', unknown: 'residential', service: 'service', footway: 'path', path: 'path', pedestrian: 'path',
  steps: 'path', cycleway: 'path', track: 'path', bridleway: 'path', sidewalk: 'path', crosswalk: 'path' };

/** Style index for one decoded feature (type 1 point, 2 line, 3 polygon), or -1 to leave it out. */
export function classify(layer, { subtype, class: cls, is_intermittent: dry, road_flags: flags }, type) {
  let id;
  if (layer === 'land_cover' && type === 3) id = COVER[subtype];
  else if (layer === 'land_use' && type === 3) id = USE_CLASS[cls] ?? USE_SUBTYPE[subtype] ?? (subtype === 'agriculture' ? 'use-farm' : subtype === 'recreation' ? 'use-park' : subtype === 'developed' ? 'use-commercial' : undefined);
  else if (layer === 'land' && type === 3) id = LAND[cls] ?? LAND[subtype];
  else if (layer === 'water') {
    if (type === 3) id = subtype === 'human_made' && cls === 'swimming_pool' ? 'pool' : dry ? 'water-dry' : 'water';
    else if (type === 2) id = WATER_LINE[cls] ?? WATER_LINE[subtype];
  } else if (layer === 'segment' && type === 2) {
    if (typeof flags === 'string' && flags.includes('is_tunnel')) return -1; // underground: not on the surface
    id = subtype === 'rail' ? 'rail' : subtype === 'road' ? ROAD[cls] : undefined;
  }
  return id === undefined ? -1 : INDEX[id];
}

/** Decode a tile into one path per style (shared across every tile drawn from it). makePath: () => Path2D-like. */
export function tilePaths(bytes, makePath) {
  const paths = new Map(), layers = readTile(bytes, KEYS);
  let extent = 4096;
  for (const [name, layer] of layers) {
    extent = layer.extent;
    for (const f of layer.features) {
      const s = classify(name, f.props, f.type);
      if (s < 0) continue;
      let p = paths.get(s);
      if (!p) paths.set(s, p = makePath());
      tracePath(f.geometry, p);
      // a street's sidewalk shares its geometry
      for (const w of WALK_FOR[s] ?? []) { let q = paths.get(w); if (!q) paths.set(w, q = makePath()); tracePath(f.geometry, q); }
    }
  }
  return { paths, extent };
}
const WALK_FOR = {};
STYLES.forEach((s, i) => { if (s.over !== undefined) (WALK_FOR[s.over] ??= []).push(i); });

/** Metres between street lamps on the night-lights image (illustrative, not mapped lamps). */
const LAMP_SPACING = 35;

/**
 * Draw decoded tiles onto a day context and a night-lights context.
 * @param {{day: CanvasRenderingContext2D, night: CanvasRenderingContext2D, size: number, z: number, metresPerPx: number,
 *   parts: {paths: Map<number, object>, extent: number, x: number, y: number, scale: number}[]}} o
 *   parts: decoded tiles, each placed at canvas px (x, y) and scaled so the tile is `scale` px across.
 *   z: the terrain tile's zoom (for minZ); metresPerPx: Mercator metres per canvas pixel.
 */
export function drawGround({ day, night, size, z, metresPerPx, parts, k = 1.25 }) {
  day.fillStyle = '#cfc7b4'; day.fillRect(0, 0, size, size); // bare land where nothing is mapped
  night.fillStyle = '#000'; night.fillRect(0, 0, size, size);
  for (const [layer, ctx] of [[0, day], [1, night]]) {
    for (let s = 0; s < STYLES.length; s++) {
      const st = STYLES[s];
      if (st.minZ && z < st.minZ) continue;
      if (layer === 1 && !st.light && !st.glow) continue;
      for (const part of parts) {
        const path = part.paths.get(s);
        if (!path) continue;
        const unit = part.scale / part.extent; // canvas px per tile unit
        ctx.setTransform(unit, 0, 0, unit, part.x, part.y);
        if (st.fill) {
          ctx.fillStyle = layer ? `rgba(255,196,128,${st.glow})` : st.fill;
          ctx.fill(path);
        } else {
          const px = Math.max((st.width * k) / metresPerPx, st.minPx);
          if (px < 0.25) continue;
          ctx.lineWidth = px / unit; ctx.lineCap = st.dash ? 'butt' : 'round'; ctx.lineJoin = 'round';
          ctx.setLineDash(st.dash ? st.dash.map(d => (d * k) / metresPerPx / unit) : []);
          if (layer) {
            // street lamps: pools of light about every 35 m along the street, brightness by class; where they would be
            // closer than a few pixels apart they merge into a dimmer continuous line
            const lit = Math.max(px * 1.15, 0.8), gap = (LAMP_SPACING * k) / metresPerPx;
            ctx.lineWidth = lit / unit; ctx.lineCap = 'round';
            ctx.setLineDash(gap > lit * 2.5 ? [0.01, gap / unit] : []);
            const a = gap > lit * 2.5 ? st.light : st.light * 0.6;
            ctx.strokeStyle = `rgba(255,${Math.round(170 + 40 * st.light)},${Math.round(100 + 60 * st.light)},${a})`;
          } else ctx.strokeStyle = st.line;
          ctx.stroke(path);
        }
      }
    }
  }
  for (const ctx of [day, night]) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.setLineDash([]); }
}
