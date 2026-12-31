/** County scene core: renderer, sky and sun at the real sun position, controls, streamed terrain, frame loop with an
 *  honest smoothness readout and adaptive resolution. Layers add themselves to `scene` and register per-frame hooks. */
import * as THREE from '../../vendor/three-0.187.0/three.module.js';
import { OrbitControls } from '../../vendor/three-0.187.0/addons/OrbitControls.js';
import { Sky } from '../../vendor/three-0.187.0/addons/Sky.js';
import { COUNTY_BOUNDS, createFrame, sunPosition } from './frame.js';
import { createTerrain } from './terrain.js';

/**
 * @param {{container: HTMLElement, bounds?: number[], time?: Date, terrain?: object, onPerf?: (p: object) => void,
 *   maxPixelRatio?: number, nightFloor?: number, maxDistance?: number}} options  nightFloor 0..1 keeps the ground readable at night
 */
export function createCountyScene({ container, bounds = COUNTY_BOUNDS, time = new Date(), terrain: terrainOptions = {}, onPerf = () => {}, maxPixelRatio = 2, nightFloor = 0, maxDistance = 600_000 }) {
  const frame = createFrame(bounds), { k } = frame;
  const [lonC, latC] = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
  // Reversed depth where supported keeps early-z; logarithmic depth is only the fallback (it disables early-z).
  const renderer = new THREE.WebGLRenderer({ antialias: true, reversedDepthBuffer: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
  const maxRatio = Math.min(devicePixelRatio, maxPixelRatio);
  let ratio = maxRatio;
  renderer.setPixelRatio(ratio);
  // Khronos PBR Neutral keeps the map's colours (AgX greyed them and ACES pushed them to orange) while rolling off highlights
  renderer.toneMapping = THREE.NeutralToneMapping;
  const EXPOSURE = 0.8;
  renderer.toneMappingExposure = EXPOSURE;
  // Sun shadows, fitted around the view target while buildings are in view (see the frame loop)
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 5, 4e7);

  // ---------- sky, sun, light ----------
  const sky = new Sky(), skyScene = new THREE.Scene().add(sky);
  sky.scale.setScalar(1e4);
  Object.assign(sky.material.uniforms.turbidity, { value: 3 });
  Object.assign(sky.material.uniforms.rayleigh, { value: 1.2 });
  if (sky.material.uniforms.cloudCoverage) sky.material.uniforms.cloudCoverage.value = 0.3;
  // What setWeather adds to the clear sky: an overcast sheet, and haze that melts the horizon into the fogged ground.
  const overcastSky = new THREE.Mesh(new THREE.SphereGeometry(5e3, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, uniforms: { uAmount: { value: 0 }, uGrey: { value: new THREE.Color() }, uHazy: { value: 0 }, uHaze: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vDir; uniform float uAmount, uHazy; uniform vec3 uGrey, uHaze;
      void main() {
        float up = max(normalize(vDir).y, 0.0), band = uHazy * exp(-pow(up * 9.0, 1.3)), alpha = 1.0 - (1.0 - uAmount) * (1.0 - band);
        gl_FragColor = vec4(mix(uGrey * (1.0 - 0.3 * sqrt(up)), uHaze, band / max(alpha, 1e-3)), alpha); // darker overhead than at the horizon
      }`
  }));
  overcastSky.renderOrder = 1; // always drawn, fully clear without clouds, so its shader is ready before the first storm
  skyScene.add(overcastSky);
  const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const cubeCamera = new THREE.CubeCamera(1, 2e4, cube);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.2), hemi = new THREE.HemisphereLight(0xcfe4ff, 0x6b5a40, 0.5);
  scene.add(sun, sun.target, hemi);
  const SHADOW_WITHIN = 16_000; // ground metres camera-to-target: shadows are drawn while buildings are shown
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow, { bias: -0.0004, normalBias: 1.5 * k, radius: 2 });
  /** Shared by the materials of every layer: 0 by day, 1 at night (sun 8 degrees below the horizon); hour is local solar time. */
  const uniforms = { uNight: { value: 0 }, uHour: { value: 12 } };
  scene.fog = new THREE.FogExp2(0xb4c3ce, 1 / (700_000 * k)); // light aerial perspective: the county view spans ~250 km
  const sunDir = new THREE.Vector3(), keyDir = new THREE.Vector3(0, 1, 0), MOON = new THREE.Vector3(-0.45, 0.8, 0.4).normalize();
  let clock = time; // keyDir: towards the light in use, the sun by day and the night light after dark
  let overcast = 0, hazy = 0, skyDrawn = 0, daylight = 1;
  const clearHaze = new THREE.Color(), greyHaze = new THREE.Color();
  /** Fog skips tone mapping but the sky does not: the light that the renderer's Neutral curve turns into this colour. */
  function beforeToneMapping(color) {
    const low = Math.min(color.r, color.g, color.b), lift = (low >= 0.04 ? low + 0.04 : Math.sqrt(low / 6.25)) - low;
    return new THREE.Color(color.r + lift, color.g + lift, color.b + lift).multiplyScalar(1 / renderer.toneMappingExposure);
  }
  function renderSky() {
    const { uAmount, uGrey, uHazy, uHaze } = overcastSky.material.uniforms;
    skyDrawn = overcast + hazy; uHazy.value = hazy; uHaze.value.copy(beforeToneMapping(scene.fog.color)); uAmount.value = 0.92 * overcast; uGrey.value.setRGB(0.012 + 0.44 * daylight, 0.015 + 0.49 * daylight, 0.022 + 0.55 * daylight);
    cubeCamera.update(renderer, skyScene);
    scene.background = cube.texture;
    envRT?.dispose();
    envRT = pmrem.fromScene(skyScene, 0.02);
    scene.environment = envRT.texture;
  }
  const haze = () => scene.fog.color.copy(clearHaze).lerp(greyHaze.copy(clearHaze).multiplyScalar(0.8), overcast);
  /** How overcast it is around the view, 0..1: greys the sky, thickens the haze and opens the exposure a little.
   *  `horizon`, 0..1, is how far haze hides the line between the ground and the sky. */
  function setWeather(amount, horizon) {
    if (amount === overcast && horizon === hazy) return;
    overcast = amount; hazy = horizon; haze();
    renderer.toneMappingExposure = EXPOSURE * (1 + 0.3 * overcast); // eyes adapt: a storm is grey, but the map must stay readable
    const settled = overcast + hazy === 0 && skyDrawn !== 0;
    if (Math.abs(overcast + hazy - skyDrawn) >= 0.1 || settled) renderSky(); // redrawing the sky costs a few ms
  }
  /** Where the light comes from at a time, without changing the scene. */
  function lightAt(date) {
    const { elevation, azimuth } = sunPosition(date, lonC, latC), e = THREE.MathUtils.degToRad(elevation), a = THREE.MathUtils.degToRad(azimuth);
    const sunDir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)), sunUp = THREE.MathUtils.smoothstep(elevation, 0, 10);
    // With a night floor the key light swings from the sun to a dim, cool light from high in the south-west ("moonlight"),
    // so relief stays readable after dark without pretending it is day.
    const moon = nightFloor > 0 ? 1 - sunUp : 0;
    return { elevation, azimuth, sunDir, sunUp, moon, keyDir: sunDir.clone().lerp(MOON, moon).normalize() };
  }
  /** Set the scene clock: moves the sun and sky (night is dark), returns {elevation, azimuth}. */
  function setTime(date) {
    clock = date;
    const { elevation, azimuth, moon, sunUp, ...at } = lightAt(date);
    sunDir.copy(at.sunDir);
    sky.material.uniforms.sunPosition.value.copy(sunDir);
    daylight = THREE.MathUtils.smoothstep(elevation, -6, 12);
    renderSky();
    const day = Math.max(THREE.MathUtils.smoothstep(elevation, -4, 8), nightFloor);
    keyDir.copy(at.keyDir); // the frame loop places the light along it from the target
    sun.intensity = 3.2 * Math.max(sunUp, nightFloor * 0.38 * moon); // a strong key light: shaded walls and shadows read, as in Living Boston
    sun.color.setHSL(moon > 0.5 ? 0.6 : 0.09, moon > 0.5 ? 0.25 : 0.6, 0.5 + 0.4 * THREE.MathUtils.smoothstep(elevation, 2, 25));
    hemi.intensity = 0.06 + 0.3 * day;
    hemi.color.setRGB(0.78, 0.86, 1); hemi.groundColor.setRGB(0.55, 0.47, 0.36); // sky above, warm bounce from the ground
    const night = 1 - THREE.MathUtils.smoothstep(elevation, -8, 2);
    uniforms.uNight.value = night;
    uniforms.uHour.value = ((date.getUTCHours() + date.getUTCMinutes() / 60 + lonC / 15) % 24 + 24) % 24;
    terrain.setLights?.(0.6 * night);
    scene.environmentIntensity = 0.1 + 0.18 * day; // a little sky fill; more washes the city out
    clearHaze.setRGB(0.04 + 0.70 * day, 0.05 + 0.72 * day, 0.07 + 0.72 * day); // a warm valley haze by day
    haze();
    return { elevation, azimuth };
  }

  // ---------- controls: drag pans, right-drag rotates, wheel zooms toward the cursor ----------
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, screenSpacePanning: false, maxPolarAngle: THREE.MathUtils.degToRad(84),
    minDistance: 40 * k, maxDistance: maxDistance * k, zoomToCursor: true });
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.listenToKeyEvents(window);
  controls.keyPanSpeed = 60;

  const terrain = createTerrain({ frame, renderer, ...terrainOptions });
  scene.add(terrain.group);
  const groundAt = (x, z) => terrain.groundAt(x, z) ?? 0;

  /** Look at lon/lat from `distance` ground metres, `tilt` degrees from straight down, `heading` degrees clockwise from north. */
  function view(lon, lat, distance, tilt = 55, heading = 0) {
    const [x, z] = frame.project(lon, lat);
    controls.target.set(x, groundAt(x, z), z);
    const p = THREE.MathUtils.degToRad(tilt), h = THREE.MathUtils.degToRad(heading);
    // the camera sits opposite the heading: looking north means standing south of the target
    camera.position.set(x - Math.sin(h) * Math.sin(p) * distance * k, controls.target.y + Math.cos(p) * distance * k, z + Math.cos(h) * Math.sin(p) * distance * k);
    controls.update();
  }

  // ---------- frame loop ----------
  const hooks = new Set();
  const times = [];
  let last = performance.now(), perfAt = last, frames = 0, worst = 0;
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return false;
    if (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    return true;
  }
  renderer.setAnimationLoop(now => {
    if (!resize()) return;
    const dt = now - last; last = now;
    controls.update();
    // keep the pivot on the ground and the camera above it
    const tg = terrain.groundAt(controls.target.x, controls.target.z);
    if (tg !== null) controls.target.y += (tg - controls.target.y) * 0.2;
    const cg = terrain.groundAt(camera.position.x, camera.position.z);
    if (cg !== null && camera.position.y < cg + 25 * k) camera.position.y = cg + 25 * k;
    // aerial perspective scales with the view so wide views stay crisp and close views keep depth
    scene.fog.density = (1 + 0.8 * overcast) / Math.max(700_000 * k, 5 * camera.position.distanceTo(controls.target));
    // the shadow window follows the target and grows with the view; off when buildings are not drawn
    const reach = camera.position.distanceTo(controls.target);
    sun.castShadow = reach < SHADOW_WITHIN * k && sun.intensity > 0.05;
    {
      const r = Math.min(Math.max(reach * 0.75, 400 * k), 9_000 * k), c = sun.shadow.camera;
      // snap the window to whole shadow texels so edges do not crawl as the view pans
      const texel = (2 * r) / sun.shadow.mapSize.x, tx = Math.round(controls.target.x / texel) * texel, tz = Math.round(controls.target.z / texel) * texel;
      sun.target.position.set(tx, controls.target.y, tz);
      sun.position.copy(keyDir).multiplyScalar(20_000 * k).add(sun.target.position); // a directional light only uses position - target
      sun.target.updateMatrixWorld();
      if (sun.castShadow) { Object.assign(c, { left: -r, right: r, top: r, bottom: -r, near: 10 * k, far: 40_000 * k }); c.updateProjectionMatrix(); }
    }
    for (const hook of hooks) hook(now, dt);
    terrain.update(camera, container.clientHeight);
    renderer.render(scene, camera);
    frames++; worst = Math.max(worst, dt); times.push(dt);
    if (times.length > 90) times.shift();
    if (now - perfAt >= 1000) {
      const fps = (frames * 1000) / (now - perfAt), med = [...times].sort((a, b) => a - b)[times.length >> 1];
      // adaptive resolution: trade pixels for smoothness before dropping anything from the picture
      if (med > 24 && ratio > 1) ratio = Math.max(1, ratio - 0.25);
      else if (med < 14 && ratio < maxRatio) ratio = Math.min(maxRatio, ratio + 0.25);
      if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
      const info = renderer.info.render;
      onPerf({ fps, worst, pixelRatio: ratio, calls: info.calls, triangles: info.triangles, terrain: terrain.stats() });
      perfAt = now; frames = 0; worst = 0;
    }
  });

  setTime(time);
  view((bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, 230_000, 40);

  const api = {
    THREE, frame, renderer, scene, camera, controls, terrain, groundAt, setTime, lightAt, setWeather, view, sun, sunDir, keyDir, uniforms,
    get time() { return clock; },
    /** Register a per-frame hook (now ms, dt ms); returns an unsubscribe function. */
    onFrame(fn) { hooks.add(fn); return () => hooks.delete(fn); },
    destroy() { renderer.setAnimationLoop(null); terrain.dispose(); controls.dispose(); envRT?.dispose(); overcastSky.geometry.dispose(); overcastSky.material.dispose(); cube.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove(); delete container.county3d; }
  };
  container.county3d = api; // for checks from DevTools
  return api;
}
