/** Forecast weather on the 3D ground and buildings: shadow under the clouds (lightClouds in forecast-cloud-volume.js) and
 *  darker, shinier ground where it is raining that hour (wetGround). Only the key light dims (and the sky a little), so
 *  draped data, street lights and windows keep their brightness. Two maps: the detailed box, and the wide one around it. */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';

const WORLD = `
        { vec4 shadeAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          shadeAt = instanceMatrix * shadeAt;
        #endif
          vShadeXZ = (modelMatrix * shadeAt).xz; }`;

/** Sunlight left and wetness per column, as one texture. */
export function shadeTexture(ground, wet, width, height) {
  const data = new Uint8Array(ground.length * 2);
  for (let i = 0; i < ground.length; i++) { data[2 * i] = ground[i]; data[2 * i + 1] = wet[i]; }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGFormat);
  return Object.assign(texture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true });
}

export function createCloudShade() {
  const clear = shadeTexture(new Uint8Array([255]), new Uint8Array([0]), 1, 1), nowhere = () => new THREE.Vector4(0, 0, 1e-6, 1e-6);
  const uniforms = {
    uShadeNow: { value: clear }, uShadeBefore: { value: clear }, uShadeWideNow: { value: clear }, uShadeWideBefore: { value: clear },
    uShadeBlend: { value: 1 }, uShadeRect: { value: nowhere() }, uShadeWideRect: { value: nowhere() } // west x, south z, width, depth
  };
  /** GLSL that darkens the ground's own colour where it is wet. */
  const wet = 'diffuseColor.rgb *= 1.0 - 0.38 * weatherHere.y;';
  const shade = {
    uniforms, clear,
    /** Patch a lit material's shader. `xz` is a GLSL expression for the fragment's world x and z. The ground passes
     *  soak: false and places shade.wet itself, before it lays data over its colour. */
    patch(shader, xz, soak = true) {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
        uniform sampler2D uShadeNow, uShadeBefore, uShadeWideNow, uShadeWideBefore; uniform float uShadeBlend; uniform vec4 uShadeRect, uShadeWideRect;
        vec2 weatherHere; // sunlight left, wetness
        vec2 weatherIn(sampler2D now, sampler2D before, vec4 rect, vec2 at, vec2 beyond, float soft) {
          vec2 uv = vec2(at.x - rect.x, rect.y - at.y) / rect.zw, m = min(uv, 1.0 - uv);
          float inside = min(m.x, m.y);
          return inside <= 0.0 ? beyond : mix(beyond, mix(texture2D(before, uv).rg, texture2D(now, uv).rg, uShadeBlend), smoothstep(0.0, soft, inside));
        }
        vec2 weatherAt(vec2 at) {
          vec2 around = weatherIn(uShadeWideNow, uShadeWideBefore, uShadeWideRect, at, vec2(1.0, 0.0), 0.2);
          return weatherIn(uShadeNow, uShadeBefore, uShadeRect, at, around, 0.12);
        }`)
        .replace('#include <map_fragment>', `weatherHere = weatherAt(${xz});\n#include <map_fragment>${soak ? `\n${wet}` : ''}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.5), weatherHere.y);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= weatherHere.x; reflectedLight.directSpecular *= weatherHere.x; reflectedLight.indirectDiffuse *= 0.6 + 0.4 * weatherHere.x;`);
    },
    wet,
    /** Add the weather to a lit material that has no other use for its world position. */
    attach(material) {
      const before = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}-shade`;
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vShadeXZ;').replace('#include <begin_vertex>', `#include <begin_vertex>${WORLD}`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vShadeXZ;');
        shade.patch(shader, 'vShadeXZ');
      };
    },
    dispose() { clear.dispose(); }
  };
  return shade;
}
