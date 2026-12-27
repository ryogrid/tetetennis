// Court, net, stands, lighting. buildCourt(surfaceId) returns a THREE.Group.
// Adapted from old/src/court.js; the court geometry constants (formerly in
// physics/constants.js, now owned by the MoonBit logic layer) are inlined here
// since they only drive visuals.
import * as THREE from 'three';
import { buildCrowd } from './court/crowd.js';
import { buildNet } from './court/net.js';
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
  hard:  { court: 0x2966a3, apron: 0x1b4f72, line: 0xffffff, label: 'Hard' },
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

// Lighting / atmosphere presets. `day` keeps the original look exactly; `dusk`
// and `night` (floodlit) are selectable moods. (immersion 05 §5.6)
export const LIGHT_MOODS = {
  day: {
    sun: 0xffffff, sunI: 1.1, sunPos: [12, 22, 8],
    amb: 0xffffff, ambI: 0.55, bg: 0x0d0d14, fog: 0x0d0d14,
  },
  dusk: {
    sun: 0xffc89a, sunI: 0.85, sunPos: [16, 14, 6],
    amb: 0xffd0b0, ambI: 0.42, bg: 0x1b1018, fog: 0x241420,
  },
  night: {
    // cool, bright floodlight from high up + low cool ambient → stadium-at-night
    sun: 0xdfe8ff, sunI: 1.35, sunPos: [10, 28, 10],
    amb: 0x9fb0d8, ambI: 0.38, bg: 0x05060d, fog: 0x070912,
  },
};

export function buildLights(scene, mood = 'day') {
  const sun = new THREE.DirectionalLight(0xffffff, 1.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 20;
  sun.shadow.camera.bottom = -20;
  sun.shadow.camera.far = 60;
  scene.add(sun);
  const amb = new THREE.AmbientLight(0xffffff, 0.55);
  scene.add(amb);

  function setMood(name) {
    const m = LIGHT_MOODS[name] || LIGHT_MOODS.day;
    sun.color.setHex(m.sun);
    sun.intensity = m.sunI;
    sun.position.set(m.sunPos[0], m.sunPos[1], m.sunPos[2]);
    amb.color.setHex(m.amb);
    amb.intensity = m.ambI;
    if (scene.background instanceof THREE.Color) scene.background.setHex(m.bg);
    else scene.background = new THREE.Color(m.bg);
    if (scene.fog) { scene.fog.color.setHex(m.fog); }
    else scene.fog = new THREE.Fog(m.fog, 45, 120);
  }

  scene.fog = new THREE.Fog(0x0d0d14, 45, 120);
  scene.background = new THREE.Color(0x0d0d14);
  setMood(mood);
  return { setMood };
}
