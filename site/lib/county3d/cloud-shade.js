/** Cloud shadows on the 3D ground and buildings: sunlight left under the forecast clouds, from lightClouds in
 *  forecast-cloud-volume.js. Only the lamp-like key light dims (and the sky a little), so draped data, street lights and
 *  windows keep their brightness. */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';

const WORLD = `
        { vec4 shadeAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          shadeAt = instanceMatrix * shadeAt;
        #endif
          vShadeXZ = (modelMatrix * shadeAt).xz; }`;

export function createCloudShade() {
  const clear = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat); clear.needsUpdate = true;
  const uniforms = { uShadeNow: { value: clear }, uShadeBefore: { value: clear }, uShadeBlend: { value: 1 }, uShadeRect: { value: new THREE.Vector4(0, 0, 1, 1) } };
  const shade = {
    uniforms, clear,
    /** Patch a lit material's shader. `xz` is a GLSL expression for the fragment's world x and z. */
    patch(shader, xz) {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
        uniform sampler2D uShadeNow, uShadeBefore; uniform float uShadeBlend; uniform vec4 uShadeRect; // west x, south z, width, depth
        float cloudShade(vec2 at) {
          vec2 uv = vec2(at.x - uShadeRect.x, uShadeRect.y - at.y) / uShadeRect.zw, m = min(uv, 1.0 - uv);
          return mix(1.0, mix(texture2D(uShadeBefore, uv).r, texture2D(uShadeNow, uv).r, uShadeBlend), smoothstep(0.0, 0.08, min(m.x, m.y)));
        }`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { float left = cloudShade(${xz}); reflectedLight.directDiffuse *= left; reflectedLight.directSpecular *= left; reflectedLight.indirectDiffuse *= 0.7 + 0.3 * left; }`);
    },
    /** Add the shadow to a lit material that has no other use for its world position. */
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
