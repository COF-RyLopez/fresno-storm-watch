/** HRRR forecast clouds with rain and snow shafts, ray-marched through a box at the grid's true extent (forecast).
 *  volume: {values RGBA Uint8Array [layer][row northward][column], shape, coarse, coarseShape, bounds3857, heightRange} from
 *  forecast-cloud-data.js; the shader core is shared with the MapLibre layer (forecast-cloud-volume.js).
 *  volume.wide, when present, is the same for California and the ocean beside it on a coarser grid: the box then covers
 *  that area and the detailed grid blends in over the county. The depth of the
 *  first visible sample is written so terrain in front hides the cloud; nothing is written to the depth buffer. Hours
 *  cross-fade on the GPU. Light through the cloud is worked out once per hour (lightClouds) from the key light: the sun at the
 *  forecast hour, or the dim night light. The same pass gives the shadow the clouds cast on the ground (cloud-shade.js). */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';
import { shadeTexture } from './cloud-shade.js';
import { CLOUD_SHAPE, billowSteps, cloudMarch, finish, lightSteps, wetGround } from '../forecast-cloud-volume.js';

const STEPS = 112, MAX_ALPHA = 0.94, FALL = 0.5; // FALL: km/s the rain streaks move, sped up so they read as falling

const RANGE = '4.0e7'; // the camera's far plane: distances are stored as a share of it
const BOX_VERTEX = `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
        #include <logdepthbuf_vertex>
      }`;

function texture3d(data, [nz, ny, nx], format, filter) {
  const t = new THREE.Data3DTexture(data, nx, ny, nz);
  t.format = format; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = filter;
  t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

/** @param {{county: ReturnType<typeof import('./core.js').createCountyScene>, frame: ReturnType<typeof import('./frame.js').createFrame>, reduced: () => boolean, shade: ReturnType<typeof import('./cloud-shade.js').createCloudShade>}} options */
export function createForecastClouds({ county, frame, reduced, shade }) {
  const { scene, renderer } = county, k = frame.k;
  const uniforms = {
    cloudNow: { value: null }, cloudPrevious: { value: null }, coarseNow: { value: null }, coarsePrevious: { value: null }, cloudNoise: { value: null },
    cloudBlend: { value: 1 }, cloudSun: { value: new THREE.Vector3(-0.5, -0.4, 0.77) }, cloudExtent: { value: new THREE.Vector2(1, 1) },
    uMin: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector3(1, 1, 1) }, uTop: { value: 16000 }, lightNow: { value: null }, lightPrevious: { value: null },
    wideNow: { value: null }, widePrevious: { value: null }, wideCoarseNow: { value: null }, wideCoarsePrevious: { value: null }, wideLightNow: { value: null }, wideLightPrevious: { value: null },
    cloudWide: { value: 0 }, cloudInner: { value: new THREE.Vector4(0, 0, 1, 1) },
    cloudSunlight: { value: new THREE.Vector3() }, cloudSky: { value: new THREE.Vector3() }, cloudRain: { value: new THREE.Vector3() }, cloudFall: { value: 0 }, uHaze: { value: new THREE.Color() }, uHazeDensity: { value: 0 }
  };
  // Two passes: the march runs into a smaller picture (colour and distance), then `paint` lays that over the scene and lets the
  // terrain hide it. Clouds are soft, so the smaller size barely shows, and it costs about a quarter as much on a sharp screen.
  const march = new THREE.WebGLRenderTarget(1, 1, { count: 2, depthBuffer: false });
  Object.assign(march.textures[0], { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  Object.assign(march.textures[1], { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const material = new THREE.ShaderMaterial({
    blending: THREE.NoBlending, depthWrite: false, depthTest: false, side: THREE.BackSide, uniforms, glslVersion: THREE.GLSL3,
    defines: { CLOUD_SKIP: 1, CLOUD_LIGHT: 1, CLOUD_WIDE: 1 },
    vertexShader: BOX_VERTEX,
    fragmentShader: `precision highp sampler3D;
      layout(location = 0) out vec4 outColor;
      layout(location = 1) out vec4 outDistance;
      #include <common>
      #include <packing>
      uniform sampler3D cloudNow, cloudPrevious, coarseNow, coarsePrevious, cloudNoise, lightNow, lightPrevious,
        wideNow, widePrevious, wideCoarseNow, wideCoarsePrevious, wideLightNow, wideLightPrevious;
      uniform float cloudWide; uniform vec4 cloudInner;
      uniform float cloudBlend, uTop, cloudFall, uHazeDensity; uniform vec2 cloudExtent; uniform vec3 cloudSun, cloudSunlight, cloudSky, cloudRain, uMin, uSize, uHaze;
      float cloudToward;
      varying vec3 vWorld;
      vec3 rayDir; // world units per metre of ray
      // Box space: x east, y up, z south (scene z); the grid's rows run northward.
      vec3 cloudPoint(float t) { vec3 b = (cameraPosition + rayDir * t - uMin) / uSize; return vec3(b.x, 1.0 - b.z, b.y * uTop); }
      ${cloudMarch({ steps: STEPS, maxAlpha: MAX_ALPHA, edge: 0.08 })}
      void main() {
        rayDir = normalize(vWorld - cameraPosition) * ${k.toFixed(8)};
        cloudToward = dot(normalize(vec3(rayDir.x, -rayDir.z, rayDir.y)), cloudSun);
        vec3 inv = 1.0 / rayDir, a = (uMin - cameraPosition) * inv, b = (uMin + uSize - cameraPosition) * inv;
        float entry = max(max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z)), 0.0), exitAt = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
        if (exitAt <= entry) discard;
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), firstAt;
        vec4 cloud = marchClouds(entry, exitAt, jitter, firstAt);
        if (cloud.a <= 0.0) discard;
        vec3 lit = pow(1.0 - exp(-2.1 * cloud.rgb / cloud.a), vec3(1.4)); // roll bright edges off gently instead of clipping them
        float dist = firstAt * length(rayDir), far = dist * uHazeDensity;
        vec3 shown = sRGBTransferOETF(vec4(mix(uHaze, lit, exp(-far * far)), 1.0)).rgb;
        outColor = vec4(shown * cloud.a, cloud.a);
        outDistance = packDepthToRGBA(dist / RANGE);
      }`.replaceAll('RANGE', RANGE)
  });
  const marchBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5), material), marchScene = new THREE.Scene().add(marchBox);
  marchBox.frustumCulled = false;
  const paint = new THREE.ShaderMaterial({
    transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: true, side: THREE.BackSide,
    uniforms: { uCloud: { value: march.textures[0] }, uDistance: { value: march.textures[1] }, uScreen: { value: new THREE.Vector2(1, 1) } },
    vertexShader: BOX_VERTEX,
    fragmentShader: `#include <common>
      #include <packing>
      #include <logdepthbuf_pars_fragment>
      uniform mat4 projectionMatrix; // three declares it for vertex shaders only
      uniform sampler2D uCloud, uDistance; uniform vec2 uScreen;
      varying vec3 vWorld;
      void main() {
        vec2 uv = gl_FragCoord.xy / uScreen, texel = 1.0 / vec2(textureSize(uCloud, 0));
        // Four soft reads average the march's dither pattern away.
        vec4 cloud = 0.25 * (texture2D(uCloud, uv + texel * vec2(0.75, 0.25)) + texture2D(uCloud, uv + texel * vec2(-0.25, 0.75))
          + texture2D(uCloud, uv + texel * vec2(-0.75, -0.25)) + texture2D(uCloud, uv + texel * vec2(0.25, -0.75)));
        if (cloud.a <= 0.002) discard;
        // The nearest of the neighbours: the dither moves the first sample about, and a ridge would show through as dots.
        float dist = 2.0;
        for (int i = 0; i < 9; i++) {
          float there = unpackRGBAToDepth(texture2D(uDistance, uv + texel * vec2(float(i % 3 - 1), float(i / 3 - 1))));
          if (there > 0.0) dist = min(dist, there);
        }
        if (dist > 1.0) discard;
        vec4 clip = projectionMatrix * viewMatrix * vec4(cameraPosition + normalize(vWorld - cameraPosition) * dist * RANGE, 1.0);
        #if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
          gl_FragDepth = log2(1.0 + clip.w) * logDepthBufFC * 0.5;
        #elif defined( USE_REVERSED_DEPTH_BUFFER )
          gl_FragDepth = clamp(clip.z / clip.w, 0.0, 1.0);
        #else
          gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
        #endif
        gl_FragColor = cloud; // already display colour, times its opacity
      }`.replaceAll('RANGE', RANGE)
  });
  const box3d = new THREE.Mesh(marchBox.geometry, paint);
  box3d.frustumCulled = false; box3d.visible = false; box3d.renderOrder = 8; scene.add(box3d);

  // shown, previous: {volume, box, wide, sun, sunlight, sky}; box and wide: textures {cells, coarse, light, ground} and the rectangle they cover
  let shown = null, previous = null, fade = null, notify = null, check = 0, overcast = 0, horizon = 0;
  const PARTS = ['cells', 'coarse', 'light', 'ground'];
  const release = hour => { for (const area of [hour?.box, hour?.wide]) if (area) for (const part of PARTS) area[part].dispose(); };
  /** Point the shaders at the shown hour and the one it fades from (the same hour when there is no fade). */
  function bind() {
    const now = shown, before = previous ?? shown, s = shade.uniforms, both = !!(now?.wide && before.wide), wide = hour => both ? hour?.wide : hour?.box;
    const use = (name, then, area, part) => { uniforms[name].value = area(now)?.[part] ?? null; uniforms[then].value = area(before)?.[part] ?? null; }, box = hour => hour?.box;
    use('cloudNow', 'cloudPrevious', box, 'cells'); use('coarseNow', 'coarsePrevious', box, 'coarse'); use('lightNow', 'lightPrevious', box, 'light');
    use('wideNow', 'widePrevious', wide, 'cells'); use('wideCoarseNow', 'wideCoarsePrevious', wide, 'coarse'); use('wideLightNow', 'wideLightPrevious', wide, 'light');
    s.uShadeNow.value = now?.box.ground ?? shade.clear; s.uShadeBefore.value = before?.box.ground ?? shade.clear;
    s.uShadeWideNow.value = both ? now.wide.ground : shade.clear; s.uShadeWideBefore.value = both ? before.wide.ground : shade.clear;
    if (!now) return;
    // Scene frame: x = mercator east - ox, z = -(mercator north - oy), y = metres * k (as the radar volume).
    const inner = now.box.rect, outer = both ? now.wide.rect : inner, top = now.volume.heightRange[1];
    const place = (target, r) => target.set(r.west - frame.ox, -(r.south - frame.oy), r.width, r.height);
    uniforms.cloudWide.value = both ? 1 : 0;
    uniforms.cloudInner.value.set((inner.west - outer.west) / outer.width, (inner.south - outer.south) / outer.height, inner.width / outer.width, inner.height / outer.height);
    uniforms.uTop.value = top;
    uniforms.uMin.value.set(outer.west - frame.ox, 0, -(outer.south + outer.height - frame.oy));
    uniforms.uSize.value.set(outer.width, top * k, outer.height);
    uniforms.cloudExtent.value.set(outer.width / k, outer.height / k);
    for (const mesh of [box3d, marchBox]) { mesh.position.copy(uniforms.uMin.value); mesh.scale.copy(uniforms.uSize.value); }
    place(s.uShadeRect.value, inner);
    if (both) place(s.uShadeWideRect.value, outer);
  }
  /** Textures for one grid, lit from `sun`. */
  function* area({ values, terrain, coarse, coarseShape, shape, bounds3857: [west, south, east, north] }, sun) {
    const rect = { west, south, width: east - west, height: north - south };
    const { light, ground } = yield* lightSteps(values, terrain, sun, [rect.width / k, rect.height / k]);
    const textures = { ground: shadeTexture(ground, wetGround(values, terrain), shape[2], shape[1]), light: texture3d(light, shape, THREE.RGFormat, THREE.LinearFilter),
      cells: texture3d(values, shape, THREE.RGBAFormat, THREE.LinearFilter), coarse: texture3d(coarse, coarseShape, THREE.RedFormat, THREE.NearestFilter) };
    for (const part of PARTS) { yield; renderer.initTexture(textures[part]); } // sent to the GPU now, not in the first frame that needs it
    return { rect, sunlight: ground, ...textures };
  }
  /** Everything one hour needs, in pieces of a few ms. */
  function* build(volume) {
    for (const { shape = [], coarse, coarseShape = [], values, terrain, bounds3857: [west, south, east, north] = [] } of [volume, volume.wide ?? volume]) {
      const size = dims => dims.reduce((a, b) => a * b, 1);
      if (!(values instanceof Uint8Array) || String(shape) !== String(CLOUD_SHAPE) || values.length !== size(shape) * 4 ||
        !(coarse instanceof Uint8Array) || coarseShape.length !== 3 || coarse.length !== size(coarseShape) || !(east > west) || !(north > south) ||
        !(terrain instanceof Float32Array) || terrain.length !== shape[1] * shape[2])
        throw Error('Invalid HRRR cloud volume');
    }
    if (!uniforms.cloudNoise.value) { // made when clouds are first asked for
      const noise = texture3d(yield* billowSteps(), [64, 64, 64], THREE.RGFormat, THREE.LinearFilter);
      noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
      if (uniforms.cloudNoise.value) noise.dispose(); else uniforms.cloudNoise.value = noise;
    }
    const look = lighting(Number.isFinite(volume.valid) ? county.lightAt(new Date(volume.valid)) : county), sun = look.sun.toArray();
    const box = yield* area(volume, sun);
    return { volume, ...look, box, wide: volume.wide ? yield* area(volume.wide, sun) : null };
  }
  let warmed = null;
  /** Compile both shaders and draw once, one pixel wide, before the first hour is shown: the first frame would stall on it. */
  function warmUp() {
    return warmed ??= (async () => {
      const target = renderer.getRenderTarget(), into = () => renderer.setRenderTarget(march), back = () => renderer.setRenderTarget(target);
      into(); const marching = renderer.compileAsync(marchScene, county.camera); back();
      await Promise.all([marching, renderer.compileAsync(box3d, county.camera, scene)]);
      if (disposed || shown) return;
      into(); renderer.render(marchScene, county.camera); back();
    })().catch(() => {}); // a shader that fails is reported when an hour is shown
  }
  const ready = new Map(); // volume → its hour, built ahead of being shown
  let queue = Promise.resolve(), disposed = false;
  /** Build an hour ahead of time in short turns, so showing it does not stop the page. Resolves when done; never rejects. */
  function prepare(volume) {
    return queue = queue.then(async () => {
      if (disposed || !volume || volume === shown?.volume || ready.has(volume)) return;
      try {
        await warmUp();
        const steps = build(volume);
        for (;;) {
          const until = performance.now() + 6;
          let step; do step = steps.next(); while (!step.done && performance.now() < until);
          if (step.done) {
            if (disposed) { release(step.value); return; }
            ready.set(volume, step.value); break;
          }
          await new Promise(resolve => setTimeout(resolve));
          if (disposed) return;
        }
        while (ready.size > 3) { const [oldest, hour] = ready.entries().next().value; ready.delete(oldest); release(hour); }
      } catch { /* set() meets the same error and reports it */ }
    });
  }
  /** Share of the sunlight the clouds take around the view target (about 40 km), and less of it seen from high above them. */
  function overcastHere() {
    if (!shown) return 0;
    const { rect, sunlight } = shown.box, [, ny, nx] = CLOUD_SHAPE, { x, z } = county.controls.target;
    const cx = Math.round((x + frame.ox - rect.west) / rect.width * nx), cy = Math.round((frame.oy - z - rect.south) / rect.height * ny);
    let sum = 0, n = 0;
    for (let j = Math.max(0, cy - 12); j <= Math.min(ny - 1, cy + 12); j += 2) for (let i = Math.max(0, cx - 12); i <= Math.min(nx - 1, cx + 12); i += 2) { sum += sunlight[j * nx + i]; n++; }
    if (!n) return 0;
    const height = county.camera.position.y / k;
    return Math.round((1 - sum / n / 255) * (1 - 0.45 * THREE.MathUtils.smoothstep(height, 5_000, 20_000)) * 50) / 50;
  }
  function endFade() {
    const done = fade; fade = null; uniforms.cloudBlend.value = 1;
    release(previous); previous = null; bind();
    done?.onEnd?.();
  }
  /** Colours and direction of the light for the scene's current time. */
  function lighting({ sunDir, keyDir }) {
    const { smoothstep } = THREE.MathUtils, up = sunDir.y, risen = smoothstep(up, -0.03, 0.05), high = smoothstep(up, 0.05, 0.4);
    const d = up > 0 ? sunDir : keyDir, mix = (night, low, noon) => new THREE.Vector3(...night).lerp(new THREE.Vector3(...low).lerp(new THREE.Vector3(...noon), high), risen);
    return {
      sun: new THREE.Vector3(d.x, -d.z, Math.max(d.y, 0.12)).normalize(), // scene z points south
      // direct light, then the sky's: moonlight that keeps clouds visible without glowing, a warm low sun, white daylight
      sunlight: mix([0.3, 0.36, 0.48], [1.5, 0.92, 0.56], [1.58, 1.52, 1.43]), sky: mix([0.055, 0.075, 0.115], [0.2, 0.2, 0.31], [0.17, 0.24, 0.36])
    };
  }
  function light() {
    const u = uniforms.cloudBlend.value, from = previous ?? shown;
    uniforms.cloudSun.value.lerpVectors(from.sun, shown.sun, u).normalize();
    uniforms.cloudSunlight.value.lerpVectors(from.sunlight, shown.sunlight, u); uniforms.cloudSky.value.lerpVectors(from.sky, shown.sky, u);
    // Under the clouds, eyes adapt to the dark, and rain is grey; from above it is tinted blue to tell it from cloud and snow.
    const below = 1 - THREE.MathUtils.smoothstep(county.camera.position.y / k, 1_500, 9_000), adapted = 1 + 1.3 * overcast * below;
    uniforms.cloudRain.value.set(0.15 + 0.17 * below, 0.27 + 0.1 * below, 0.48 - 0.04 * below);
    uniforms.cloudSunlight.value.multiplyScalar(adapted); uniforms.cloudSky.value.multiplyScalar(adapted);
    shade.uniforms.uShadeBlend.value = u;
    uniforms.uHaze.value.copy(scene.fog.color); uniforms.uHazeDensity.value = scene.fog.density;
  }
  const clearColor = new THREE.Color();
  const unhook = county.onFrame((now, dt) => {
    const ease = (from, to) => reduced() || Math.abs(to - from) < 0.01 ? to : from + (to - from) * Math.min(1, dt / 350);
    overcast = ease(overcast, overcastHere()); horizon = ease(horizon, shown ? 1 : 0); // the sky follows within about a second
    county.setWeather(overcast, horizon);
    if (!box3d.visible) return;
    if (!reduced()) uniforms.cloudFall.value = (now / 1000 * FALL) % (1 / 0.03); // wraps where the noise repeats
    if (fade) { const u = Math.min(1, (now - fade.start) / fade.ms); uniforms.cloudBlend.value = u; if (u >= 1) endFade(); }
    light();
    renderer.getDrawingBufferSize(paint.uniforms.uScreen.value);
    const { x, y } = paint.uniforms.uScreen.value, ratio = renderer.getPixelRatio(), scale = Math.min(1, Math.max(0.5, 0.7 / ratio));
    march.setSize(Math.max(1, Math.round(x * scale)), Math.max(1, Math.round(y * scale)));
    const target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(); renderer.getClearColor(clearColor);
    renderer.setRenderTarget(march); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(marchScene, county.camera);
    renderer.setRenderTarget(target); renderer.setClearColor(clearColor, alpha);
    // A shader that fails to compile on this GPU reports through onFailure, the same contract as the MapLibre layer.
    // Checked for a few frames after each new hour, not every frame.
    if (!check) return;
    check--;
    if ([material, paint].some(m => renderer.properties.get(m).currentProgram?.diagnostics?.runnable === false)) { const failed = notify; set(null); failed?.(); }
  });

  /** Show one forecast hour, or null for none. options: {durationMs, onTransitionEnd}. */
  function set(volume, onFailure, options = {}) {
    if (onFailure) notify = onFailure;
    if (!volume) {
      if (fade) endFade();
      release(shown); shown = notify = null; box3d.visible = false;
      bind();
      return;
    }
    if (volume === shown?.volume) { options.onTransitionEnd?.(); return; }
    const next = ready.get(volume) ?? finish(build(volume));
    ready.delete(volume);
    if (fade) endFade();
    const ms = reduced() ? 0 : options.durationMs || 0;
    if (shown && ms > 0) {
      previous = shown; fade = { start: performance.now(), ms, onEnd: options.onTransitionEnd }; uniforms.cloudBlend.value = 0;
    } else { release(shown); uniforms.cloudBlend.value = 1; }
    shown = next;
    bind();
    box3d.visible = true; check = 3;
    if (!fade) options.onTransitionEnd?.();
  }
  return { set, prepare, dispose() { disposed = true; set(null); for (const hour of ready.values()) release(hour); ready.clear(); march.dispose(); paint.dispose(); unhook?.(); scene.remove(box3d); box3d.geometry.dispose(); material.dispose(); uniforms.cloudNoise.value?.dispose(); } };
}
