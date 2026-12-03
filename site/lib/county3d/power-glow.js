/** Utility lines standing above the terrain in the county scene: a soft electric glow where no published outage covers
 * the line, dark dashes inside a published outage / PSPS shutoff, amber inside a PSPS warning. States come from
 * lib/power-line-glow.js and are planning reference, not live switching. Heights are display estimates.
 * Transmission lines are always built; distribution circuits only around the view target when zoomed in (bounded). */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';

const STATE = { live: 0, watch: 1, off: 2, stale: 3 };
const COLORS = ['#8fe9ff', '#ffc46b', '#59636d', '#a5afb8'].map(c => new THREE.Color(c));
const CIRCUIT_VIEW_M = 60000, CIRCUIT_RADIUS_M = 18000, CIRCUIT_LIMIT = 90000;

export function createPowerGlow({ scene, county, frame, k, camera, controls }) {
  let segments = null, circuitCenter = null, built = null, sampleAt = 0;
  const material = halo => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: halo ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uView: { value: new THREE.Vector2(1, 1) }, uWidth: { value: halo ? 4.5 : 1.1 }, uLift: { value: 0 }, uTime: { value: 0 }, uHalo: { value: halo ? 1 : 0 } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 aA, aB; attribute float aEnd, aSide, aState, aH, aAlong;
      uniform vec2 uView; uniform float uWidth, uLift, uTime, uHalo; varying vec3 vColor; varying float vState, vAlong, vAcross;
      vec3 stateColor(float s) { return s < 0.5 ? vec3(${COLORS[0].toArray().join(',')}) : s < 1.5 ? vec3(${COLORS[1].toArray().join(',')}) : s < 2.5 ? vec3(${COLORS[2].toArray().join(',')}) : vec3(${COLORS[3].toArray().join(',')}); }
      void main() {
        float lift = max(aH, uLift);
        vec4 a = projectionMatrix * modelViewMatrix * vec4(aA + vec3(0.0, lift, 0.0), 1.0), b = projectionMatrix * modelViewMatrix * vec4(aB + vec3(0.0, lift, 0.0), 1.0);
        vec2 d = b.xy / b.w - a.xy / a.w; d *= uView; float l = length(d);
        vec2 n = l > 1e-6 ? vec2(-d.y, d.x) / l : vec2(0.0);
        vec4 p = mix(a, b, aEnd);
        p.xy += n * aSide * uWidth / uView * p.w;
        gl_Position = p; vColor = stateColor(aState); vState = aState; vAlong = aAlong; vAcross = aSide;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime, uHalo; varying vec3 vColor; varying float vState, vAlong, vAcross;
      void main() {
        #include <logdepthbuf_fragment>
        float alpha;
        if (uHalo > 0.5) {
          if (vState > 1.5) discard; // no glow where a published outage / PSPS area or a stale reference covers the line
          float falloff = 1.0 - abs(vAcross);
          float shimmer = 0.82 + 0.18 * sin(vAlong * 0.004 - uTime * 2.2);
          alpha = falloff * falloff * (vState < 0.5 ? 0.55 : 0.45) * shimmer;
        } else {
          if (vState > 1.5 && vState < 2.5 && mod(vAlong, 90.0) > 50.0) discard; // dashed: inside an outage area
          alpha = vState > 1.5 ? 0.85 : 1.0;
        }
        gl_FragColor = vec4(vColor, alpha);
        #include <colorspace_fragment>
      }`
  });
  const halo = material(true), core = material(false);
  let haloMesh = null, coreMesh = null;

  /** Flatten line features into projected segments once per context change. */
  function set(collection) {
    const lines = (collection?.features || []).filter(f => f.geometry?.type === 'MultiLineString' && f.properties?.glow);
    let n = 0;
    for (const f of lines) for (const c of f.geometry.coordinates) n += Math.max(0, c.length - 1);
    const s = { ax: new Float32Array(n), az: new Float32Array(n), bx: new Float32Array(n), bz: new Float32Array(n), state: new Uint8Array(n),
      h: new Float32Array(n), circuit: new Uint8Array(n), along: new Float32Array(n), n };
    let i = 0;
    for (const f of lines) for (const c of f.geometry.coordinates) {
      const st = STATE[f.properties.glow] ?? 0, h = (f.properties.height || 12) * k, circuit = f.properties.network !== 'line' ? 1 : 0;
      let along = 0;
      for (let j = 0; j < c.length - 1; j++, i++) {
        const [ax, az] = frame.project(c[j][0], c[j][1]), [bx, bz] = frame.project(c[j + 1][0], c[j + 1][1]);
        s.ax[i] = ax; s.az[i] = az; s.bx[i] = bx; s.bz[i] = bz; s.state[i] = st; s.h[i] = h; s.circuit[i] = circuit; s.along[i] = along;
        along += Math.hypot(bx - ax, bz - az) / k;
      }
    }
    segments = n ? s : null; circuitCenter = null; rebuild();
  }

  function rebuild() {
    for (const m of [haloMesh, coreMesh]) if (m) scene.remove(m);
    built?.geometry.dispose(); built = null; haloMesh = coreMesh = null;
    if (!segments) return;
    const d = camera.position.distanceTo(controls.target) / k, cx = controls.target.x, cz = controls.target.z, r = CIRCUIT_RADIUS_M * k;
    const withCircuits = d < CIRCUIT_VIEW_M;
    circuitCenter = withCircuits ? [cx, cz] : null;
    const pick = [];
    for (let i = 0; i < segments.n && pick.length < CIRCUIT_LIMIT; i++) {
      if (segments.circuit[i] && (!withCircuits || Math.abs(segments.ax[i] - cx) > r || Math.abs(segments.az[i] - cz) > r)) continue;
      pick.push(i);
    }
    if (!pick.length) return;
    const q = pick.length, A = new Float32Array(q * 12), B = new Float32Array(q * 12), end = new Float32Array(q * 4), side = new Float32Array(q * 4),
      state = new Float32Array(q * 4), h = new Float32Array(q * 4), along = new Float32Array(q * 4), index = new Uint32Array(q * 6);
    pick.forEach((i, j) => {
      for (let v = 0; v < 4; v++) {
        A.set([segments.ax[i], 0, segments.az[i]], 12 * j + 3 * v); B.set([segments.bx[i], 0, segments.bz[i]], 12 * j + 3 * v);
        state[4 * j + v] = segments.state[i]; h[4 * j + v] = segments.h[i];
        along[4 * j + v] = segments.along[i] + (v >= 2 ? Math.hypot(segments.bx[i] - segments.ax[i], segments.bz[i] - segments.az[i]) / k : 0);
      }
      end.set([0, 0, 1, 1], 4 * j); side.set([-1, 1, -1, 1], 4 * j);
      index.set([4 * j, 4 * j + 1, 4 * j + 2, 4 * j + 2, 4 * j + 1, 4 * j + 3], 6 * j);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(q * 12), 3));
    g.setAttribute('aA', new THREE.BufferAttribute(A, 3)); g.setAttribute('aB', new THREE.BufferAttribute(B, 3));
    for (const [name, arr] of [['aEnd', end], ['aSide', side], ['aState', state], ['aH', h], ['aAlong', along]]) g.setAttribute(name, new THREE.BufferAttribute(arr, 1));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    built = { geometry: g, pick };
    haloMesh = new THREE.Mesh(g, halo); coreMesh = new THREE.Mesh(g, core);
    haloMesh.frustumCulled = coreMesh.frustumCulled = false; haloMesh.renderOrder = 7; coreMesh.renderOrder = 8;
    scene.add(haloMesh, coreMesh); sampleAt = 0;
  }

  /** Terrain loads progressively: re-seat segment ends on the finest ground about once a second. */
  function sample() {
    if (!built) return;
    const A = built.geometry.attributes.aA, B = built.geometry.attributes.aB;
    built.pick.forEach((i, j) => {
      const ya = county.terrain.groundAt(segments.ax[i], segments.az[i]) ?? 0, yb = county.terrain.groundAt(segments.bx[i], segments.bz[i]) ?? 0;
      for (let v = 0; v < 4; v++) { A.array[12 * j + 3 * v + 1] = ya; B.array[12 * j + 3 * v + 1] = yb; }
    });
    A.needsUpdate = B.needsUpdate = true;
  }

  county.onFrame(now => {
    if (!segments) return;
    const d = camera.position.distanceTo(controls.target), dm = d / k;
    // Rebuild the circuit window when zooming across the threshold or when the view target leaves the window's middle.
    const want = dm < CIRCUIT_VIEW_M;
    if (want !== !!circuitCenter || want && Math.hypot(controls.target.x - circuitCenter[0], controls.target.z - circuitCenter[1]) > CIRCUIT_RADIUS_M * k * 0.45) rebuild();
    if (!built) return;
    if (now - sampleAt > 1000) { sampleAt = now; sample(); }
    const pr = county.renderer.getPixelRatio(); // widths are half-widths in device px
    for (const m of [halo, core]) { county.renderer.getDrawingBufferSize(m.uniforms.uView.value); m.uniforms.uTime.value = now / 1000; m.uniforms.uLift.value = Math.max(8 * k, d * 0.0012); }
    halo.uniforms.uWidth.value = 5 * pr; core.uniforms.uWidth.value = 1.1 * pr;
  });

  return { set, dispose() { set(null); halo.dispose(); core.dispose(); } };
}
