// Court, net, stands, lighting. buildCourt(surfaceId) returns a THREE.Group.
// Adapted from old/src/court.js; the court geometry constants (formerly in
// physics/constants.js, now owned by the MoonBit logic layer) are inlined here
// since they only drive visuals.
import * as THREE from 'three';
import { buildCrowd } from './court/crowd.js';
import { buildNet } from './court/net.js';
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

// Lighting / atmosphere presets: a sunny day, dusk, and night under floodlights.
// `sky` is what buildSky paints. (immersion 05 §5.6)
export const LIGHT_MOODS = {
  day: {
    sun: 0xfff4e0, sunI: 2.0, sunPos: [12, 22, 8],
    above: 0xd8e9ff, below: 0x93a4b4, ambI: 1.35,
    sky: { // from the horizon up
      blue: [0xc3def3, 0x8cc0ea, 0x559ce0, 0x2b6cc0], glow: 0xffffff, clouds: 0.5, cloud: 0xffffff, cloudShade: 0xb9c9da,
    },
  },
  dusk: {
    sun: 0xffc48c, sunI: 1.25, sunPos: [16, 14, 6],
    above: 0xe0c4d0, below: 0x9a7a70, ambI: 1.0,
    sky: {
      blue: [0xf2b27a, 0xd98a72, 0x7a5f86, 0x2a3260], glow: 0xffd8a0, clouds: 0.6, cloud: 0xf4b894, cloudShade: 0x6a4a62,
    },
  },
  night: {
    // cool, bright floodlight from high up, little light from the sky
    sun: 0xdfe8ff, sunI: 1.35, sunPos: [10, 28, 10],
    above: 0x9fb0d8, below: 0x9fb0d8, ambI: 0.38,
    sky: { blue: [0x1a2340, 0x121a33, 0x0b1124, 0x04060f], glow: 0x1a2340, clouds: 0, cloud: 0, cloudShade: 0 },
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
  const amb = new THREE.HemisphereLight(0xffffff, 0xffffff, 0.55);
  scene.add(amb);
  const sky = buildSky();
  scene.add(sky.mesh);
  scene.background = new THREE.Color();

  function setMood(name) {
    const m = LIGHT_MOODS[name] || LIGHT_MOODS.day;
    sun.color.setHex(m.sun);
    sun.intensity = m.sunI;
    sun.position.set(m.sunPos[0], m.sunPos[1], m.sunPos[2]);
    amb.color.setHex(m.above);
    amb.groundColor.setHex(m.below);
    amb.intensity = m.ambI;
    scene.background.setHex(m.sky.blue[0]); // below the dome
    sky.setLook(m.sky, m.sunPos);
  }
  setMood(mood);
  return { setMood };
}
