// Court, net, stands, lighting. buildCourt(surfaceId) returns a THREE.Group.
// Adapted from old/src/court.js; the court geometry constants (formerly in
// physics/constants.js, now owned by the MoonBit logic layer) are inlined here
// since they only drive visuals.
import * as THREE from 'three';
import { buildCrowd } from './court/crowd.js';
import { buildNet } from './court/net.js';
import { buildScenery } from './court/scenery.js';
import { buildSky } from './court/sky.js';
import { buildSurface } from './court/surface.js';
import { buildWalls } from './court/walls.js';

// Court geometry (visual). Mirrors the MoonBit COURT/NET constants.
const COURT = {
  halfLen: 11.885,    // baseline z
  halfWidth: 4.115,   // singles sideline x
  doublesHalfWidth: 5.485,
  serviceLine: 6.40,  // |z| of service lines
  netPostX: 5.029,    // singles sticks
};
const NET = {
  hCenter: 0.914,
  hPost: 1.07,
};

export const SURFACE_THEMES = {
  clay:  { court: 0xb1551e, apron: 0x8f4318, line: 0xf5f0e6, label: 'Clay' },
  grass: { court: 0x2e8b3d, apron: 0x246b30, line: 0xffffff, label: 'Grass' },
  hard:  { court: 0x2b629a, apron: 0x1e4c6b, line: 0xffffff, label: 'Hard' },
};

export function buildCourt(surfaceId) {
  const theme = SURFACE_THEMES[surfaceId];
  const g = new THREE.Group();

  const surface = buildSurface(theme, COURT);
  g.add(surface);
  const walls = buildWalls();
  g.add(walls);
  g.userData.textures = [...surface.userData.textures, ...walls.userData.textures];
  g.add(buildNet({ halfWidth: COURT.netPostX, hCenter: NET.hCenter, hPost: NET.hPost }));

  const crowd = buildCrowd();
  g.add(crowd.group);
  g.userData.crowd = crowd;
  return g;
}

// Lighting / atmosphere presets: a sunny day, dusk, and night under floodlights.
// `sky` is what buildSky paints, `around` what buildScenery does; `exposure` is the camera's,
// `env` how much the sky lights and mirrors in what has a sheen, and `ball` what the ball makes of the
// sun and of the sky: it stays as bright as it was before the court got this light (immersion 05 §5.6).
export const LIGHT_MOODS = {
  day: {
    sun: 0xffefd6, sunI: 2.6, sunPos: [12, 22, 8],
    above: 0xbfd9f7, below: 0x8b93a0, ambI: 1.05, env: 0.2, exposure: 1, ball: [0.86, 1.43],
    sky: { // from the horizon up
      blue: [0xd3e0e8, 0xa9c8e2, 0x6c9fd2, 0x3a6fb0], glow: 0xfffaf0, clouds: 0.55, cloud: 0xfbfbf9, cloudShade: 0xaebccb,
    },
    around: { haze: 0xbdd0de, sun: 0xffe9b8, side: 1, dark: 0, windows: 0, lamps: 0xdfe6ea },
  },
  dusk: {
    sun: 0xffb777, sunI: 1.75, sunPos: [16, 14, 6],
    above: 0xd2b6cc, below: 0x8a6c66, ambI: 0.72, env: 0.2, exposure: 1, ball: [0.78, 1.53],
    sky: {
      blue: [0xf0b583, 0xd68f78, 0x7a6489, 0x2f3864], glow: 0xffdca8, clouds: 0.6, cloud: 0xf0b798, cloudShade: 0x6d5068,
    },
    around: { haze: 0xd49a80, sun: 0xffb060, side: 1, dark: 0.42, windows: 0.16, lamps: 0xfff2d8 },
  },
  night: {
    // cool, bright floodlight from high up, little light from the sky
    sun: 0xe6ecff, sunI: 1.5, sunPos: [10, 28, 10],
    above: 0x9fb0d8, below: 0x8796b8, ambI: 0.34, env: 0.2, exposure: 1, ball: [0.94, 1.17],
    sky: { blue: [0x1f2741, 0x141c34, 0x0b1124, 0x050711], glow: 0x1f2741, clouds: 0, cloud: 0, cloudShade: 0 },
    around: { haze: 0x222a46, sun: 0x5a678c, side: 1, dark: 0.55, windows: 0.34, lamps: 0xffffff },
  },
};

/** Shared by the ball's material (entities/ball.js). */
export const BALL_LIGHT = { value: new THREE.Vector2(1, 1) };

// The camera's response: as the light is up to `knee`, then the highlights roll off and pale
// instead of burning out, and colours keep a little less than their full strength.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }', /* glsl */`
  vec3 CustomToneMapping(vec3 color) {
    const float knee = 0.55;
    color *= toneMappingExposure;
    color = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 0.9);
    float top = max(color.r, max(color.g, color.b));
    if (top <= knee) return color;
    float rolled = 1.0 - (1.0 - knee) * exp(-(top - knee) / (1.0 - knee));
    return mix(color * rolled / top, vec3(rolled), 0.55 * (1.0 - rolled / top));
  }`,
);

/** `renderer` gets the exposure of the mood, and makes of its sky what lights the players. */
export function buildLights(scene, renderer, mood = 'day') {
  const sun = new THREE.DirectionalLight(0xffffff, 1.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -11;
  sun.shadow.camera.right = 11;
  sun.shadow.camera.top = 19;
  sun.shadow.camera.bottom = -19;
  sun.shadow.camera.far = 60;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const amb = new THREE.HemisphereLight(0xffffff, 0xffffff, 0.55);
  scene.add(amb);
  const sky = buildSky();
  scene.add(sky.mesh);
  const scenery = buildScenery();
  scene.add(scenery.group);
  scene.background = new THREE.Color();
  renderer.toneMapping = THREE.CustomToneMapping;

  // the sky over a floor in the colour of the court
  const mirror = new THREE.Scene();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2).translate(0, -6, 0), new THREE.MeshBasicMaterial());
  mirror.add(floor);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let env = null;
  function mirrorSky(m) {
    floor.material.color.setHex(0x3a5f86).multiplyScalar(m.sunI / 2.6);
    mirror.add(sky.mesh);
    if (env) env.dispose();
    env = pmrem.fromScene(mirror, 0.02, 0.1, 400);
    scene.add(sky.mesh);
    scene.environment = env.texture;
    scene.environmentIntensity = m.env;
  }

  function setMood(name) {
    const m = LIGHT_MOODS[name] || LIGHT_MOODS.day;
    sun.color.setHex(m.sun);
    sun.intensity = m.sunI;
    sun.position.set(m.sunPos[0], m.sunPos[1], m.sunPos[2]);
    amb.color.setHex(m.above);
    amb.groundColor.setHex(m.below);
    amb.intensity = m.ambI;
    renderer.toneMappingExposure = m.exposure;
    BALL_LIGHT.value.fromArray(m.ball);
    scene.background.setHex(m.sky.blue[0]); // below the dome
    sky.setLook(m.sky, m.sunPos);
    scenery.setLook(m.around);
    mirrorSky(m);
  }
  setMood(mood);
  return { setMood };
}
