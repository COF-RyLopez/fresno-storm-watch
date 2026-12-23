/** A light backdrop for wide weather views: coast, country and state lines on one flat sheet far beyond the county terrain.
 *  Built the first time the view needs it. The terrain fades into it (drape.js), so the detailed ground has no visible edge. */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';

const LAND = '#bdb78f', WATER = '#6b96a4', STATE = 'rgba(92,88,70,.55)', COUNTRY = 'rgba(70,66,52,.8)', WIDTH = 3072;

/** @param {{frame: ReturnType<import('./frame.js').createFrame>, decorate: (m: THREE.MeshStandardMaterial) => void, url: URL}} options */
export async function createBackdrop({ frame, decorate, url }) {
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Error('Wide backdrop unavailable');
  const { bounds: [w, s, e, n], land, countries, states } = await response.json();
  const [x0, z0] = frame.project(w, n), [x1, z1] = frame.project(e, s), scale = WIDTH / (x1 - x0);
  const canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = Math.round((z1 - z0) * scale);
  const g = canvas.getContext('2d'), trace = line => line.forEach(([lon, lat], i) => { const [x, z] = frame.project(lon, lat); g[i ? 'lineTo' : 'moveTo']((x - x0) * scale, (z - z0) * scale); });
  g.fillStyle = WATER; g.fillRect(0, 0, canvas.width, canvas.height);
  g.beginPath(); for (const ring of land) { trace(ring); g.closePath(); } g.fillStyle = LAND; g.fill('evenodd');
  g.lineJoin = 'round';
  for (const [lines, colour, width] of [[states, STATE, 1.2], [countries, COUNTRY, 2]]) { g.beginPath(); lines.forEach(trace); g.strokeStyle = colour; g.lineWidth = width; g.stroke(); }
  const texture = new THREE.CanvasTexture(canvas);
  Object.assign(texture, { colorSpace: THREE.SRGBColorSpace, flipY: false, anisotropy: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const geometry = new THREE.BufferGeometry(), y = -160 * frame.k; // under the terrain, whose sea level is clamped to -100 m
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z0, x1, y, z0, x0, y, z1, x1, y, z1], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); // canvas row 0 is north
  geometry.setIndex([0, 2, 1, 1, 2, 3]);
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, metalness: 0 });
  decorate(material);
  const mesh = new THREE.Mesh(geometry, material);
  // Open water past the sheet on every side, so a tall or very wide window never shows where it ends.
  const width = x1 - x0, height = z1 - z0, open = new THREE.Mesh(new THREE.PlaneGeometry(width * 5, height * 5), new THREE.MeshStandardMaterial({ color: WATER, roughness: 0.95, metalness: 0 }));
  open.rotation.x = -Math.PI / 2; open.position.set((x0 + x1) / 2, y - 4000 * frame.k, (z0 + z1) / 2);
  mesh.add(open);
  return { mesh, texture, rect: { x: x0, z: z0, width: x1 - x0, height: z1 - z0 }, dispose() { geometry.dispose(); material.dispose(); texture.dispose(); open.geometry.dispose(); open.material.dispose(); } };
}
