/** Drape: 2D vector and raster overlays painted on canvases and projected straight down onto the terrain in its shader,
 *  so polygons, lines and weather images sit exactly on the ground at any level of detail. Two levels: a county canvas
 *  (whole base) and a detail canvas around the view target, repainted as the view moves. Overlays add a little emissive
 *  light so they stay readable at night. A third, coarse canvas carries weather far beyond the county (options.wide). Painting is debounced and happens off the interaction path. */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';

/**
 * @param {{frame: ReturnType<import('./frame.js').createFrame>, paint: (ctx: CanvasRenderingContext2D, level: object) => void,
 *   countySize?: number, detailSize?: number, glow?: number, margin?: number, shade?: ReturnType<typeof import('./cloud-shade.js').createCloudShade>}} options  margin: degrees of context around the county
 *   paint(ctx, level): level = {project(lon, lat) -> [px, py], pxPerMetre, linePx(screenPx) -> canvas px, rect}
 */
export function createDrape({ frame, paint, countySize = 4096, detailSize = 4096, glow = 0.55, margin = 3, wide = null, wideSize = 2048, shade = null }) {
  const { k } = frame;
  const [w, s, e, n] = frame.bounds.map((v, i) => v + (i < 2 ? -margin : margin)); // regional alerts reach past the county
  const [x0, z0] = frame.project(w, n), [x1, z1] = frame.project(e, s);
  const county = { size: Math.max(x1 - x0, z1 - z0) * 1.02 };
  Object.assign(county, { x0: (x0 + x1) / 2 - county.size / 2, z0: (z0 + z1) / 2 - county.size / 2 });
  const make = px => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = px;
    const tex = new THREE.CanvasTexture(canvas);
    // Canvas row 0 is north, as in the shader's uv (z grows south): CanvasTexture flips by default, which mirrored every
    // draped layer north-south about the middle of its canvas.
    Object.assign(tex, { colorSpace: THREE.SRGBColorSpace, flipY: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
    return { canvas, ctx: canvas.getContext('2d'), tex, px, rect: { x0: 0, z0: 0, size: 1 } };
  };
  const levels = [make(countySize), make(detailSize)];
  levels[0].rect = county;
  let wideOn = false;
  if (wide) {
    const [a, b] = frame.project(wide[0], wide[3]), [c, d] = frame.project(wide[2], wide[1]), size = Math.max(c - a, d - b);
    levels.push(Object.assign(make(wideSize), { wide: true, rect: { x0: (a + c) / 2 - size / 2, z0: (b + d) / 2 - size / 2, size } }));
  }
  const far = levels[2] ?? null, blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  const uniforms = {
    uDrape2: { value: far?.tex ?? blank }, uDrapeRect2: { value: far ? new THREE.Vector4(far.rect.x0, far.rect.z0, far.rect.size, far.rect.size) : new THREE.Vector4(0, 0, 1e-6, 1e-6) },
    // the flat backdrop the terrain fades into, and the terrain's own outline (x, z, width, height); off until both exist
    uBackdrop: { value: blank }, uBackdropRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uGroundRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uFadeGround: { value: 0 },
    uDrape0: { value: levels[0].tex }, uDrapeRect0: { value: new THREE.Vector4() },
    uDrape1: { value: levels[1].tex }, uDrapeRect1: { value: new THREE.Vector4(0, 0, 1e-6, 1e-6) }, uDrapeGlow: { value: glow }
  };

  /** Patch a terrain material to sample the drape. */
  function decorate(material) {
    material.customProgramCacheKey = () => shade ? 'county-drape-2-shade' : 'county-drape-2';
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDrapeXZ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDrapeXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vDrapeXZ; uniform sampler2D uDrape0, uDrape1, uDrape2, uBackdrop; uniform vec4 uDrapeRect0, uDrapeRect1, uDrapeRect2, uBackdropRect, uGroundRect; uniform float uDrapeGlow, uFadeGround;
        float insideBy(vec2 uv, float edge) { return smoothstep(0.0, edge, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y))); }
        vec4 drapeAt(sampler2D t, vec4 r) { vec2 uv = (vDrapeXZ - r.xy) / r.zw; return all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0))) ? texture2D(t, uv) : vec4(0.0); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 du = (vDrapeXZ - uDrapeRect1.xy) / uDrapeRect1.zw;
        float inDetail = smoothstep(0.0, 0.04, min(min(du.x, 1.0 - du.x), min(du.y, 1.0 - du.y)));
        if (uFadeGround > 0.5) {
          vec3 beyond = texture2D(uBackdrop, (vDrapeXZ - uBackdropRect.xy) / uBackdropRect.zw).rgb;
          diffuseColor.rgb = mix(beyond, diffuseColor.rgb, insideBy((vDrapeXZ - uGroundRect.xy) / uGroundRect.zw, 0.16));
        }
        ${shade?.wet ?? ''}
        // the county canvas hands over to the wide one before its edge, so weather has no border there
        vec4 around = mix(drapeAt(uDrape2, uDrapeRect2), drapeAt(uDrape0, uDrapeRect0), insideBy((vDrapeXZ - uDrapeRect0.xy) / uDrapeRect0.zw, 0.08));
        vec4 drape = mix(around, drapeAt(uDrape1, uDrapeRect1), inDetail);
        diffuseColor.rgb = mix(diffuseColor.rgb, drape.rgb, drape.a);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += drape.rgb * drape.a * uDrapeGlow;');
      shade?.patch(shader, 'vDrapeXZ', false);
    };
  }

  let view = { x: 0, z: 0, distance: 1e9, worldPerPx: 1 }, pending = 0, dirty = true;
  function draw(level) {
    const { ctx, px, rect } = level, scale = px / rect.size; // canvas px per world unit
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    const project = (lon, lat) => { const [x, z] = frame.project(lon, lat); return [(x - rect.x0) * scale, (z - rect.z0) * scale]; };
    paint(ctx, { project, pxPerMetre: scale * k, linePx: screenPx => Math.max(1, screenPx * view.worldPerPx * scale), rect, canvasPx: px, wide: !!level.wide });
    level.tex.needsUpdate = true;
  }
  const sync = () => {
    uniforms.uDrapeRect0.value.set(county.x0, county.z0, county.size, county.size);
    const r = levels[1].rect;
    uniforms.uDrapeRect1.value.set(r.x0, r.z0, r.size, r.size);
  };
  sync();
  function repaint() {
    pending = 0; dirty = false;
    const size = Math.min(Math.max(view.distance * 2.6, 3000 * k), county.size);
    Object.assign(levels[1].rect, { x0: view.x - size / 2, z0: view.z - size / 2, size });
    draw(levels[0]); draw(levels[1]); if (far && wideOn) draw(far); sync();
  }
  return {
    decorate, uniforms,
    /** Paint the wide canvas too: only while weather is shown or the view is far out, since it costs an upload per repaint. */
    showWide(on) { if (!far || on === wideOn) return; wideOn = on; if (on) dirty = true; else { far.ctx.setTransform(1, 0, 0, 1, 0, 0); far.ctx.clearRect(0, 0, far.px, far.px); far.tex.needsUpdate = true; } },
    /** Call each frame with the camera target and distance (world units) and world units per screen px. */
    track(x, z, distance, worldPerPx) {
      const r = levels[1].rect, size = Math.min(Math.max(distance * 2.6, 3000 * k), county.size);
      const moved = Math.hypot(x - (r.x0 + r.size / 2), z - (r.z0 + r.size / 2)) > r.size * 0.18, scaled = Math.abs(Math.log(size / r.size)) > 0.45;
      view = { x, z, distance, worldPerPx };
      if ((moved || scaled || dirty) && !pending) pending = setTimeout(repaint, dirty && !moved && !scaled ? 0 : 140);
    },
    /** Data changed: repaint soon. */
    invalidate() { dirty = true; if (!pending) pending = setTimeout(repaint, 0); },
    dispose() { clearTimeout(pending); levels.forEach(l => l.tex.dispose()); blank.dispose(); }
  };
}
