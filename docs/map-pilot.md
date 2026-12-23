# Map pilot data bundle (page retired)

The MapLibre / ArcGIS comparison page (`site/map-pilot.html`) was retired on 2026-12-23 with Ryan's okay. Its job was comparing map engines, and Command now opens on the three.js county scene on desktops, with MapLibre as the phone and fallback renderer. No redirect is kept (single user).

What stays: the public data bundle `site/data/map-pilot-latest.json`, its collector (`npm run collect:map-pilot`, run by the Pages workflow), the shared modules `site/lib/pilot-model.js`, `pilot-map.js` and `pilot-data.js`, and the MapLibre checksums in `docs/map-pilot-runtime.json`. Command, the weather delivery lab and the weather replay capture read these. The contracts below still describe the bundle.

## Data and map contracts

- `scripts/collect-map-pilot.mjs` reuses the existing NWPS and WPC collectors plus the public reservoir, power, NWS wind and NWS/Dynamical comparison snapshots. Seven existing review groups, ten gauge IDs and two reporting reservoirs are retained.
- The bundle has a SHA-256 identifier covering all shared inputs. Both modes consume precisely the same GeoJSON feature IDs, geometry, tone, county outline, targets and assessments. Observation, issue and valid times remain publisher times. No engine-specific warning thresholds are introduced.
- Earlier observed NWPS samples are omitted after retaining 26 hours; this covers the existing 24-hour chart and trend comparison. All normalized forecasts and original units/status/times remain. Missing and failed queries stay explicit.
- Live checks of the NWPS and WPC collectors keep failures as prior dated evidence with explicit errors, never relabeling old source observations. The shared input hash is recalculated after each check.
- Public wind, reservoir, power and model-comparison copies come from the scheduled deployment, normally every 15 minutes; GitHub scheduling/delivery is not guaranteed. Original source issue, observation, collection and last-success times remain intact. Freshness limits from the main app remain unchanged. Command keeps its regular polling.
- Area Watch shows configured sample points and referenced utility polygons, not invented area boundaries. Polygon membership at those samples is not complete facility exposure or proof of access. Rivers displays all ten gauges and two dam reporting locations; no inundation is inferred.
- Geometry is GeoJSON longitude/latitude (EPSG:4326), rendered in Web Mercator. Both views and both engines use the existing F.R.O.G. Waterways-Dark vector tile style. MapLibre adapts the native Esri vector service metadata to its public PBF tile template; native label placement and marker pixels can differ across engines.
- Existing colors are retained: published-threshold cue, change/review, monitor, gap. Text and triangle/circle/diamond symbols distinguish review points, gauges and reservoirs. Utility colors retain existing utility status semantics; source evidence links back to the full app. No new hazard, dispatch or staging logic.
- The bundle is public-only: never add private facilities, forms, credentials or operational records to it.

## Maintenance and rollback

Pinned runtime: MapLibre GL JS 6.15.0 (BSD-3-Clause), locally vendored from its npm package; checksums in `docs/map-pilot-runtime.json` verified by `npm run check`. Terraformer ArcGIS 2.2.2 (MIT) converts public utility geometry during collection, preserving polygon parts/holes.

Local setup: `npm ci --ignore-scripts`, `npm run collect:map-pilot -- --published`, `npm run build:waterway-archives`, then `npm start`. The generated public bundle is excluded from git and recreated before Pages uploads; never add operational records to it. Collector logs duration, station count and failures; UI shows missing/stale evidence. Pipeline failure writes an unavailable manifest rather than retaining apparently current data.

Rollback of the retirement: restore `site/map-pilot.html`, `map-pilot.js`, `map-pilot.css` and the route test from the commit before it. No data migration.

API references checked 2026-10-20: [MapLibre Map](https://maplibre.org/maplibre-gl-js/docs/API/classes/Map/), [Calcite Shell Panel](https://developers.arcgis.com/calcite-design-system/components/shell-panel/), [Esri SDK loader](https://developers.arcgis.com/javascript/latest/), [Terraformer](https://github.com/terraformer-js/terraformer).

