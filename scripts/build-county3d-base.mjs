/**
 * Cut the county's Overture Maps ground data out of Overture's hosted vector tiles (PMTiles) for the three.js county map
 * (site/lib/county3d/ground.js), written to site/data/county3d/base/ (git-ignored) for upload to the R2 bucket
 * fsw-county-3d (.github/workflows/county3d.yml):
 *   base-context.pmtiles    base theme (land cover, land use, land, water), z0-9, the county and 5 degrees around it
 *   base.pmtiles            base theme, z0-13, the county
 *   transportation.pmtiles  transportation theme (roads and rail), z0-14, the county
 * Once these are in the bucket, set CONFIG.county3dGroundExtracts to true and the map reads them instead of Overture's
 * hosted planet archives (which Overture keeps only for recent releases).
 * Needs the go-pmtiles CLI (`pmtiles`, github.com/protomaps/go-pmtiles); PMTILES=<command> picks another binary.
 * Usage: node scripts/build-county3d-base.mjs [--release 2026-11-18.0]
 */
import { execFileSync } from 'node:child_process';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { COUNTY_BOUNDS } from '../site/lib/county3d/frame.js';
import { CONFIG } from '../site/config.js';

const CONTEXT_DEGREES = 5; // as CONTEXT_DEGREES in site/lib/county3d/terrain.js: the land drawn around the county

export function extracts(release, [w, s, e, n] = COUNTY_BOUNDS) {
  const root = `https://tiles.overturemaps.org/${release}/`, fix = v => +v.toFixed(4), county = [w, s, e, n].map(fix).join(',');
  const context = [w - CONTEXT_DEGREES, s - CONTEXT_DEGREES, e + CONTEXT_DEGREES, n + CONTEXT_DEGREES].map(fix).join(',');
  return [
    { file: 'base-context.pmtiles', source: `${root}base.pmtiles`, bbox: context, maxzoom: 9 },
    { file: 'base.pmtiles', source: `${root}base.pmtiles`, bbox: county, maxzoom: 13 },
    { file: 'transportation.pmtiles', source: `${root}transportation.pmtiles`, bbox: county, maxzoom: 14 }
  ];
}

async function main() {
  const args = process.argv.slice(2), at = args.indexOf('--release');
  const release = at >= 0 ? args[at + 1] : CONFIG.county3dGroundRelease;
  if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(release || '')) throw Error(`Not an Overture release: ${release}`);
  const out = fileURLToPath(new URL('../site/data/county3d/base/', import.meta.url)), bin = process.env.PMTILES || 'pmtiles';
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const files = [];
  for (const x of extracts(release)) {
    console.log(`${x.file}: ${x.source} z0-${x.maxzoom} ${x.bbox}`);
    execFileSync(bin, ['extract', x.source, out + x.file, `--bbox=${x.bbox}`, `--maxzoom=${x.maxzoom}`], { stdio: 'inherit' });
    files.push({ file: x.file, bytes: (await stat(out + x.file)).size, maxzoom: x.maxzoom, bbox: x.bbox });
  }
  await writeFile(out + 'manifest.json', JSON.stringify({ source: 'Overture Maps Foundation', release, built: new Date().toISOString(), files }, null, 1));
  console.log(`Wrote ${files.length} archives (${(files.reduce((s, f) => s + f.bytes, 0) / 1e6).toFixed(0)} MB) to ${out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error); process.exit(1); });
