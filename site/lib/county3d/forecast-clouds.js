/** HRRR forecast clouds with rain and snow shafts, ray-marched through a box at the grid's true extent (forecast).
 *  volume: {values RGBA Uint8Array [layer][row northward][column], shape, coarse, coarseShape, bounds3857, heightRange} from
 *  forecast-cloud-data.js; the shader core is shared with the MapLibre layer (forecast-cloud-volume.js). The depth of the
 *  first visible sample is written so terrain in front hides the cloud; nothing is written to the depth buffer. Hours
 *  cross-fade on the GPU. Light through the cloud is worked out once per hour (lightClouds) from the key light: the sun at the
 *  forecast hour, or the dim night light. The same pass gives the shadow the clouds cast on the ground (cloud-shade.js). */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';
import { CLOUD_SHAPE, cloudBillows, cloudMarch, lightClouds } from '../forecast-cloud-volume.js';

const STEPS = 112, MAX_ALPHA = 0.94, FALL = 0.5; // FALL: km/s the rain streaks move, sped up so they read as falling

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
    cloudSunlight: { value: new THREE.Vector3() }, cloudSky: { value: new THREE.Vector3() }, cloudFall: { value: 0 }, uHaze: { value: new THREE.Color() }, uHazeDensity: { value: 0 }
  };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, side: THREE.BackSide, uniforms,
    defines: { CLOUD_SKIP: 1, CLOUD_LIGHT: 1 },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `precision highp sampler3D;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform mat4 projectionMatrix; // three declares it for vertex shaders only
      uniform sampler3D cloudNow, cloudPrevious, coarseNow, coarsePrevious, cloudNoise, lightNow, lightPrevious;
      uniform float cloudBlend, uTop, cloudFall, uHazeDensity; uniform vec2 cloudExtent; uniform vec3 cloudSun, cloudSunlight, cloudSky, uMin, uSize, uHaze;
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
        vec4 clip = projectionMatrix * viewMatrix * vec4(cameraPosition + rayDir * firstAt, 1.0);
        #if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
          gl_FragDepth = log2(1.0 + clip.w) * logDepthBufFC * 0.5;
        #elif defined( USE_REVERSED_DEPTH_BUFFER )
          gl_FragDepth = clamp(clip.z / clip.w, 0.0, 1.0);
        #else
          gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
        #endif
        vec3 lit = pow(1.0 - exp(-2.1 * cloud.rgb / cloud.a), vec3(1.4)); // roll bright edges off gently instead of clipping them
        float far = firstAt * length(rayDir) * uHazeDensity;
        gl_FragColor = vec4(mix(uHaze, lit, exp(-far * far)), cloud.a); // straight alpha for normal blending
        #include <colorspace_fragment>
      }`
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5), material);
  box.frustumCulled = false; box.visible = false; box.renderOrder = 8; scene.add(box);

  let shown = null, previous = null, fade = null, notify = null, check = 0; // shown, previous: {volume, cells, coarse, light, ground, sun, sunlight, sky}
  const release = frame => { for (const name of ['cells', 'coarse', 'light', 'ground']) frame?.[name].dispose(); };
  const LAYERS = [['cloudNow', 'cloudPrevious', 'cells'], ['coarseNow', 'coarsePrevious', 'coarse'], ['lightNow', 'lightPrevious', 'light']];
  /** Point the shader at the shown hour and the one it fades from (the same hour when there is no fade). */
  function bind() {
    const before = previous ?? shown;
    for (const [now, then, name] of LAYERS) { uniforms[now].value = shown?.[name] ?? null; uniforms[then].value = before?.[name] ?? null; }
    shade.uniforms.uShadeNow.value = shown?.ground ?? shade.clear; shade.uniforms.uShadeBefore.value = before?.ground ?? shade.clear;
  }
  function endFade() {
    const done = fade; fade = null; uniforms.cloudBlend.value = 1;
    release(previous); previous = null; bind();
    done?.onEnd?.();
  }
  /** Colours and direction of the light for the scene's current time. */
  function lighting() {
    const { smoothstep } = THREE.MathUtils, up = county.sunDir.y, risen = smoothstep(up, -0.03, 0.05), high = smoothstep(up, 0.05, 0.4);
    const d = up > 0 ? county.sunDir : county.keyDir, mix = (night, low, noon) => new THREE.Vector3(...night).lerp(new THREE.Vector3(...low).lerp(new THREE.Vector3(...noon), high), risen);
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
    shade.uniforms.uShadeBlend.value = u;
    uniforms.uHaze.value.copy(scene.fog.color); uniforms.uHazeDensity.value = scene.fog.density;
  }
  const unhook = county.onFrame(now => {
    if (!box.visible) return;
    if (!reduced()) uniforms.cloudFall.value = (now / 1000 * FALL) % (1 / 0.03); // wraps where the noise repeats
    if (fade) { const u = Math.min(1, (now - fade.start) / fade.ms); uniforms.cloudBlend.value = u; if (u >= 1) endFade(); }
    light();
    // A shader that fails to compile on this GPU reports through onFailure, the same contract as the MapLibre layer.
    // Checked for a few frames after each new hour, not every frame.
    if (!check) return;
    check--;
    if (renderer.properties.get(material).currentProgram?.diagnostics?.runnable === false) { const failed = notify; set(null); failed?.(); }
  });

  /** Show one forecast hour, or null for none. options: {durationMs, onTransitionEnd}. */
  function set(volume, onFailure, options = {}) {
    if (onFailure) notify = onFailure;
    if (!volume) {
      if (fade) endFade();
      release(shown); shown = notify = null; box.visible = false;
      bind();
      return;
    }
    if (volume === shown?.volume) { options.onTransitionEnd?.(); return; }
    const { shape = [], coarse, coarseShape = [] } = volume, [west, south, east, north] = volume.bounds3857 ?? [], size = s => s.reduce((a, b) => a * b, 1);
    if (!(volume.values instanceof Uint8Array) || String(shape) !== String(CLOUD_SHAPE) || volume.values.length !== size(shape) * 4 ||
      !(coarse instanceof Uint8Array) || coarseShape.length !== 3 || coarse.length !== size(coarseShape) || !(east > west) || !(north > south) ||
      !(volume.terrain instanceof Float32Array) || volume.terrain.length !== shape[1] * shape[2])
      throw Error('Invalid HRRR cloud volume');
    if (fade) endFade();
    if (!uniforms.cloudNoise.value) { // made when clouds are first asked for: it takes a moment
      const noise = uniforms.cloudNoise.value = texture3d(cloudBillows(), [64, 64, 64], THREE.RGFormat, THREE.LinearFilter);
      noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
    }
    const extent = [(east - west) / k, (north - south) / k], look = lighting();
    const { light: lit, ground } = lightClouds(volume.values, volume.terrain, look.sun.toArray(), extent);
    const shadow = new THREE.DataTexture(ground, shape[2], shape[1], THREE.RedFormat);
    Object.assign(shadow, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true });
    const next = { volume, ...look, light: texture3d(lit, shape, THREE.RGFormat, THREE.LinearFilter), ground: shadow,
      cells: texture3d(volume.values, shape, THREE.RGBAFormat, THREE.LinearFilter), coarse: texture3d(coarse, coarseShape, THREE.RedFormat, THREE.NearestFilter) };
    const ms = reduced() ? 0 : options.durationMs || 0;
    if (shown && ms > 0) {
      previous = shown; fade = { start: performance.now(), ms, onEnd: options.onTransitionEnd }; uniforms.cloudBlend.value = 0;
    } else { release(shown); uniforms.cloudBlend.value = 1; }
    shown = next;
    bind();
    // Scene frame: x = mercator east - ox, z = -(mercator north - oy), y = metres * k (as the radar volume).
    const top = volume.heightRange[1];
    uniforms.uTop.value = top;
    uniforms.uMin.value.set(west - frame.ox, 0, -(north - frame.oy));
    uniforms.uSize.value.set(east - west, top * k, north - south);
    uniforms.cloudExtent.value.fromArray(extent);
    shade.uniforms.uShadeRect.value.set(west - frame.ox, -(south - frame.oy), east - west, north - south);
    box.position.copy(uniforms.uMin.value); box.scale.copy(uniforms.uSize.value);
    box.visible = true; check = 3;
    if (!fade) options.onTransitionEnd?.();
  }
  return { set, dispose() { set(null); unhook?.(); scene.remove(box); box.geometry.dispose(); material.dispose(); uniforms.cloudNoise.value?.dispose(); } };
}
