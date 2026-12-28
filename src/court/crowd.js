// Stands and spectators.
//
// Every spectator is a small seated 3D figure. They are instanced: one detailed
// figure (~410 triangles) for the blocks the player sees up close, one simple one
// (~110) for everybody else, and each block is a single draw call that is skipped
// when it is out of view. Clothes, skin, hair, build and pose come from a few
// numbers per person; the movement (breathing, heads following the ball, applause)
// happens in the vertex shader, so a full stand costs the CPU nothing per frame.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { merge, box, bar, paint, seeded } from './geometry.js';
import { WALL } from './walls.js';
import { CLAPS } from '../sound/synth.js';
import { KIDS, UMPIRE, officialParts } from './officials.js';

const ROWS = 8;
const TREAD = 0.85;     // depth of a row (m)
const RISE = 0.46;      // step up per row
const FLOOR0 = 1.12;    // height of the first row's floor beside the court
const FLOOR_FAR = WALL.height - 0.12; // and on top of the wall behind the player
const SEAT_H = 0.44;
const PITCH = 0.56;     // seat to seat
const SIDE_X = WALL.x;  // front wall of the side stands
const FAR_Z = -WALL.z;  // the far stand rises behind the wall
const SIDE_END = WALL.z; // the side stands run from wall to wall
const EMPTY = 0.14;     // share of seats nobody sits in
const NEAR_Z = -2;      // the detailed figure sits in the side stands this side of here,
const NEAR_ROWS = 4;    // in the front rows

// ---------------------------------------------------------------- the figure

// What a vertex belongs to; the shader colours and moves it accordingly.
const SHIRT = 0, SKIN = 1, HAIR = 2, TROUSERS = 3, BRIM = 4, SHOE = 5, LIPS = 6;

/** Tags a part: `arm` is -1/0/1 for the side, `head` 1 for whatever nods along. */
function part(geo, kind, { arm = 0, head = 0 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  const tag = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) tag.set([kind, arm, head], i * 3);
  g.setAttribute('aPart', new THREE.BufferAttribute(tag, 3));
  return g;
}

/** Ring-by-ring body: rings of [y, half width, half depth, z offset]. */
function hull(rings, sides) {
  const pos = [];
  const idx = [];
  for (const [y, w, d, z] of rings) {
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      // squarer than an ellipse, as shoulders are
      const c = Math.cos(a), s = Math.sin(a);
      const q = Math.max(Math.abs(c), Math.abs(s)) ** -0.45;
      pos.push(c * w * q, y, z + s * d * q);
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let k = 0; k < sides; k++) {
      const a = r * sides + k, b = r * sides + ((k + 1) % sides);
      idx.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const top = (rings.length - 1) * sides;
  for (let k = 1; k + 1 < sides; k++) idx.push(top, top + k + 1, top + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function limb(a, b, ra, rb, sides) {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const g = new THREE.CylinderGeometry(rb, ra, dir.length(), sides, 1, true);
  g.translate(0, dir.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.normalize(),
  ));
  return g.translate(...a);
}

// Sitting at the origin, facing +z; y = 0 is the seat.
// `crouching`: down on one knee instead, y = 0 the hips.
function figure(detailed, crouching = false) {
  const s = detailed ? 8 : 5;
  const l = detailed ? 5 : 3;
  const parts = [];
  parts.push(part(hull(detailed
    ? [[-0.02, 0.17, 0.12, 0.02], [0.14, 0.155, 0.105, 0.03], [0.34, 0.185, 0.11, 0.02], [0.47, 0.18, 0.085, 0.01], [0.535, 0.06, 0.055, 0.015]]
    : [[-0.02, 0.17, 0.12, 0.02], [0.36, 0.185, 0.105, 0.02], [0.53, 0.07, 0.055, 0.015]], s), SHIRT));
  const head = { head: 1 };
  if (detailed) {
    parts.push(part(limb([0, 0.51, 0.015], [0, 0.61, 0.03], 0.05, 0.048, 6), SKIN, head));
    parts.push(part(new THREE.IcosahedronGeometry(1, 1).scale(0.082, 0.112, 0.098).translate(0, 0.69, 0.04), SKIN, head));
    parts.push(part(new THREE.ConeGeometry(0.016, 0.034, 4).rotateX(1.9).translate(0, 0.685, 0.143), SKIN, head));
    // eyes in the shade of the brows, and a mouth
    for (const x of [-1, 1]) {
      parts.push(part(new THREE.PlaneGeometry(0.03, 0.013).rotateY(x * 0.42).translate(x * 0.035, 0.706, 0.129), SHOE, head));
    }
    parts.push(part(new THREE.PlaneGeometry(0.04, 0.008).translate(0, 0.643, 0.127), LIPS, head));
    // hair: a cap tipped back, plus a fall down the neck that only some have
    parts.push(part(new THREE.SphereGeometry(1, 9, 4, 0, Math.PI * 2, 0, 1.75)
      .scale(0.092, 0.112, 0.106).rotateX(-0.42).translate(0, 0.708, 0.03), HAIR, head));
    parts.push(part(new THREE.CylinderGeometry(0.088, 0.075, 0.2, 7, 1, true, 1.9, 2.5).translate(0, 0.61, 0.012), HAIR, { head: 2 }));
    parts.push(part(new THREE.CylinderGeometry(0.078, 0.084, 0.012, 9, 1, false, -1.5, 3).scale(1, 1, 1.25).translate(0, 0.742, 0.082), BRIM, head));
  } else {
    parts.push(part(new THREE.SphereGeometry(1, 6, 4).scale(0.086, 0.13, 0.102).translate(0, 0.67, 0.04), SKIN, head));
    parts.push(part(new THREE.SphereGeometry(1, 6, 2, 0, Math.PI * 2, 0, 1.7)
      .scale(0.1, 0.112, 0.112).rotateX(-0.42).translate(0, 0.706, 0.03), HAIR, head));
  }
  for (const x of [-1, 1]) {
    const arm = { arm: x };
    parts.push(part(limb([x * 0.195, 0.44, 0.01], [x * 0.225, 0.2, 0.06], 0.052, 0.042, l), SHIRT, arm));
    parts.push(part(limb([x * 0.225, 0.2, 0.06], [x * 0.09, 0.13, 0.3], 0.038, 0.03, l), SKIN, arm));
    if (detailed) parts.push(part(new THREE.OctahedronGeometry(0.043, 0).translate(x * 0.075, 0.13, 0.33), SKIN, arm));
    if (crouching) { // the right foot in front, the left knee on the court
      const [knee, ankle, toe] = x > 0
        ? [[0.12, 0.04, 0.4], [0.12, -0.33, 0.36], [0.12, -0.365, 0.42]]
        : [[-0.12, -0.36, 0.12], [-0.12, -0.32, -0.3], [-0.12, -0.34, -0.36]];
      parts.push(part(limb([x * 0.09, 0.02, 0], knee, 0.088, 0.064, l), TROUSERS));
      parts.push(part(limb(knee, ankle, 0.062, 0.042, l), SKIN));
      parts.push(part(new THREE.BoxGeometry(0.085, 0.07, 0.24).translate(...toe), SHOE));
      continue;
    }
    parts.push(part(limb([x * 0.09, 0.06, 0.02], [x * 0.115, 0.075, 0.44], 0.088, 0.066, l), TROUSERS));
    if (detailed) {
      parts.push(part(limb([x * 0.115, 0.09, 0.43], [x * 0.12, -0.38, 0.4], 0.062, 0.042, l), TROUSERS));
      parts.push(part(new THREE.BoxGeometry(0.085, 0.07, 0.24).translate(x * 0.125, -0.405, 0.46), SHOE));
    }
  }
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return mergeVertices(g); // indexed: each vertex runs the shader once, not per triangle
}

// ----------------------------------------------------------- the crowd shader

// No skin tones, and nothing near the ball's yellow-green: it has to stand out.
const CLOTHES = [
  0x3d5a80, 0x6b7f94, 0x222831, 0xdcdad2, 0xeeeeec, 0x8c2f39, 0x31572c, 0x495867,
  0x5b3758, 0x1d3557, 0x7f8c8d, 0x2b2d42, 0xd4d4d8, 0x457b9d, 0xc4553f, 0x111111,
  0x5c6b73, 0x9db4c0, 0x7a1f3d, 0x3a506b, 0x253237, 0xb8c4d6, 0x44617b, 0xb5453a,
];
const SKINS = [0xf0c8a8, 0xe3b08c, 0xd29c74, 0xb67a52, 0x8a5636, 0x5f3a24];
const HAIRS = [0x17120f, 0x2a1b12, 0x4a2f1b, 0x7a5230, 0xb08a52, 0x8f8b86, 0xd9d6d0];
const LEGS = [0x20242c, 0x2f3e55, 0x3e4a5e, 0x5a4a3c, 0x8a7f6d, 0x15171b, 0xb9b2a3];

function crowdMaterial(uniforms) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 aPart;   // kind, arm side, head (2 = long hair)
      attribute vec4 aLook;   // skin, hair, legs (packed colours), phase
      attribute vec3 aBuild;  // hair style, liveliness, shade
      uniform float uTime, uCheer, uTogether, uBeat; // applause; clapping in time, 1 = palms meet
      uniform vec3 uBall;
      varying vec3 vCloth;
      vec3 unpack(float v) { return vec3(floor(v / 65536.0), mod(floor(v / 256.0), 256.0), mod(v, 256.0)) / 255.0; }
      mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      float kind = aPart.x, ph = aLook.w, life = aBuild.y;
      vec3 P = position, N = objectNormal;
      // hair style: 0 short, 1 long, 2 cap, 3 bald
      float longHair = step(0.5, aBuild.x) - step(1.5, aBuild.x);
      float cap = step(1.5, aBuild.x) - step(2.5, aBuild.x);
      float bald = step(2.5, aBuild.x);
      vec3 headC = vec3(0.0, 0.69, 0.03);
      if (aPart.z > 1.5) P = mix(headC, P, longHair);
      if (kind > 1.5 && kind < 2.5 && aPart.z < 1.5) P = mix(P, headC, bald);
      if (kind > 3.5 && kind < 4.5) P = mix(headC, P, cap);
      // applause: the forearms come up and the hands meet, each at their own pace
      float clap = max(uCheer, uTogether) * smoothstep(0.15, 0.5, life);
      if (aPart.y != 0.0) {
        float reach = smoothstep(0.42, 0.14, P.y); // 0 at the shoulder, 1 at the hand
        float beat = mix(0.5 + 0.5 * sin(uTime * (17.0 + 5.0 * life) + ph * 40.0), uBeat, uTogether);
        float fore = smoothstep(0.08, 0.28, P.z);
        P.y += clap * reach * (0.16 + 0.10 * fore);
        P.z += clap * reach * 0.05;
        P.x -= aPart.y * clap * fore * (beat * 0.05 - 0.015);
      }
      if (aPart.z > 0.5) { // heads follow the ball
        vec3 to = uBall - instanceMatrix[3].xyz;
        float yaw = atan(dot(to, instanceMatrix[0].xyz), max(dot(to, instanceMatrix[2].xyz), 0.01));
        // some look a little beside it, or are slow to turn
        mat2 R = turn(clamp(yaw * (0.7 + 0.3 * life) + (ph - 0.5) * 0.35, -1.15, 1.15));
        P.xz = R * (P.xz - headC.xz) + headC.xz;
        N.xz = R * N.xz;
      }
      // breathing, fidgeting, and leaning forward when it gets exciting
      float sway = sin(uTime * (0.5 + 0.5 * life) + ph * 31.0) * 0.014 * smoothstep(0.0, 0.6, P.y);
      P.x += sway;
      P.z += (0.02 * sin(uTime * 0.33 + ph * 17.0) + 0.05 * uCheer * life) * max(P.y, 0.0);
      P.y += clap * 0.012 * abs(sin(uTime * 7.0 + ph * 50.0));
      objectNormal = N;
      vec3 c = instanceColor;
      if (kind > 0.5) c = unpack(aLook.x);
      if (kind > 1.5) c = unpack(cap > 0.5 ? aLook.z : aLook.y);
      if (kind > 2.5) c = unpack(aLook.z);
      if (kind > 3.5) c = unpack(aLook.z) * 0.8;
      if (kind > 4.5) c = vec3(0.045);
      if (kind > 5.5) c = unpack(aLook.x) * vec3(0.55, 0.32, 0.32);
      // light is lost between the rows: legs and laps are darker than shoulders
      vCloth = c * mix(0.32, 1.0, smoothstep(-0.3, 0.5, position.y)) * aBuild.z;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = P;')
      .replace('#include <color_vertex>', '');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCloth;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vCloth;');
  };
  return mat;
}

const packed = (hex) => { // as linear 8-bit colour, the space the shader lights in
  const c = new THREE.Color(hex);
  return (Math.round(c.r * 255) << 16) + (Math.round(c.g * 255) << 8) + Math.round(c.b * 255);
};

// ------------------------------------------------------------------- the stands

/** Rows of one straight stand, in its own frame: +z faces the court, x along it. */
function* seatPositions(length, floor, rnd) {
  const n = Math.floor((length - 0.6) / PITCH);
  const aisle = 11; // seats between two stairways
  for (let row = 0; row < ROWS; row++) {
    for (let i = 0; i < n; i++) {
      if (i % (aisle + 2) >= aisle) continue; // stairs
      const x = (i - (n - 1) / 2) * PITCH;
      yield { row, x, y: floor + row * RISE + SEAT_H, z: -(row + 0.74) * TREAD, taken: rnd() >= EMPTY };
    }
  }
}

function standParts(length, floor, panels) {
  const parts = [];
  const n = Math.floor((length - 0.6) / PITCH);
  for (let row = 0; row < ROWS; row++) {
    const y = floor + row * RISE;
    // tread, and a riser that catches a little light along its edge
    parts.push(box(length, 0.06, TREAD, 0, y - 0.03, -(row + 0.5) * TREAD, 0x868c95));
    parts.push(box(length, RISE, 0.05, 0, y - RISE / 2, -row * TREAD - 0.025, 0x5f656f));
    parts.push(box(length, 0.03, 0.07, 0, y - 0.005, -row * TREAD - 0.03, 0xa9afb7));
    for (let i = 11; i < n; i += 13) { // half steps on the stairways
      const x = (i + 0.5 - (n - 1) / 2) * PITCH;
      parts.push(box(PITCH * 1.9, RISE / 2, TREAD * 0.5, x, y + RISE / 4, -(row + 0.75) * TREAD, 0x99a0a9));
      parts.push(box(PITCH * 1.9, 0.02, 0.05, x, y + RISE / 2, -(row + 0.52) * TREAD, 0xb9a24a));
    }
  }
  const back = floor + ROWS * RISE;
  parts.push(box(length, back + 1.1, 0.12, 0, (back + 1.1) / 2, -ROWS * TREAD - 0.06, 0x2f5f92));
  // front wall: padded windscreen panels between posts, with a rail on top
  if (panels) {
    parts.push(box(length, floor + 0.12, 0.08, 0, (floor + 0.12) / 2, -0.02, 0x1c5288));
    for (let x = -length / 2 + 1; x < length / 2; x += 2) {
      parts.push(box(0.03, floor + 0.1, 0.02, x, (floor + 0.1) / 2, 0.026, 0x123a5e));
    }
    parts.push(box(length, 0.03, 0.02, 0, 0.05, 0.028, 0xb9c0c7));
  }
  parts.push(box(length, 0.05, 0.12, 0, floor + 0.14, -0.04, 0xb4bbc3));
  for (let x = -length / 2 + 1; x < length / 2; x += 2) {
    parts.push(bar([x, floor + 0.14, -0.05], [x, floor + 0.62, -0.05], 0.014, 0xb4bbc3, 4));
  }
  parts.push(bar([-length / 2, floor + 0.62, -0.05], [length / 2, floor + 0.62, -0.05], 0.018, 0xa6adb5, 5));
  parts.push(bar([-length / 2, floor + 0.38, -0.05], [length / 2, floor + 0.38, -0.05], 0.01, 0xb4bbc3, 4));
  return parts;
}

// Moulded plastic seat: pan and back, open underneath.
// Only the sides that can be seen from the court.
function seatGeometry() {
  const quad = (w, h, x, y, z, rx) => paint(new THREE.PlaneGeometry(w, h).rotateX(rx).translate(x, y, z), 0xffffff);
  return merge([
    quad(0.46, 0.4, 0, -0.012, 0.03, -Math.PI / 2), quad(0.46, 0.035, 0, -0.03, 0.23, 0),
    quad(0.46, 0.36, 0, 0.17, -0.165, 0), quad(0.46, 0.03, 0, 0.35, -0.18, -Math.PI / 2),
  ]);
}

/**
 * Stands on three sides, filled with people.
 * Returns { group, tick(dt, ball), cheer(strength), setCalm(on), setDetail(level) }.
 */
export function buildCrowd() {
  const group = new THREE.Group();
  const rnd = seeded(714);
  const pick = (list) => list[(rnd() * list.length) | 0];
  const uniforms = {
    uTime: { value: 0 }, uCheer: { value: 0 }, uTogether: { value: 0 }, uBeat: { value: 0 }, uBall: { value: new THREE.Vector3() },
  };

  const sideLen = SIDE_END - FAR_Z;
  const stands = [
    { len: sideLen, at: [-SIDE_X, 0, (SIDE_END + FAR_Z) / 2], yaw: Math.PI / 2, floor: FLOOR0 },
    { len: sideLen, at: [SIDE_X, 0, (SIDE_END + FAR_Z) / 2], yaw: -Math.PI / 2, floor: FLOOR0 },
    { len: SIDE_X * 2, at: [0, 0, FAR_Z - 0.08], yaw: 0, floor: FLOOR_FAR }, // its front is the wall (walls.js)
  ];

  const concrete = [];
  const seats = [];
  const blocks = new Map(); // name -> people; the far stand, behind the ball, is dimmer
  const place = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  // a plain blue slope behind the near wall, for the replay camera; seen from the court only
  concrete.push(paint(new THREE.PlaneGeometry(SIDE_X * 2, 6.2)
    .rotateX(-0.45).rotateY(Math.PI).translate(0, 3.95, WALL.z + 3.3), 0x2a5480));
  stands.forEach(({ len, at, yaw, floor }, si) => {
    place.makeRotationY(yaw).setPosition(...at);
    for (const g of standParts(len, floor, si < 2)) concrete.push(g.applyMatrix4(place));
    for (const s of seatPositions(len, floor, rnd)) {
      const p = new THREE.Vector3(s.x, s.y, s.z).applyMatrix4(place);
      seats.push(new THREE.Matrix4().compose(p, q.setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1)));
      if (!s.taken) continue;
      const near = si < 2 && p.z > NEAR_Z && s.row < NEAR_ROWS;
      const name = `${si}${near}${p.z > 7.5 ? 'a' : p.z > NEAR_Z ? 'b' : 'c'}`;
      if (!blocks.has(name)) blocks.set(name, { near, shade: si === 2 ? 0.72 : 1, people: [] });
      blocks.get(name).people.push({ p, yaw });
    }
  });

  for (const g of officialParts()) concrete.push(g);
  // the umpire is one more seated figure, in the nearest block of the left stand
  blocks.get('0trueb').people.push({ p: new THREE.Vector3(...UMPIRE.seat), yaw: UMPIRE.yaw, works: true });
  blocks.set('kids', {
    near: true, crouching: true, shade: 1,
    people: KIDS.map(({ at, yaw }) => ({ p: new THREE.Vector3(...at), yaw, works: true, size: 0.86 })),
  });

  const standMesh = new THREE.Mesh(merge(concrete), new THREE.MeshLambertMaterial({ vertexColors: true }));
  group.add(standMesh);
  const seatMesh = new THREE.InstancedMesh(
    seatGeometry(), new THREE.MeshLambertMaterial({ color: 0x2f6ca6, vertexColors: true }), seats.length,
  );
  seats.forEach((m, i) => seatMesh.setMatrixAt(i, m));
  group.add(seatMesh);

  const mat = crowdMaterial(uniforms);
  const detailed = figure(true);
  const simple = figure(false);
  const crouched = figure(true, true);
  const meshes = [];
  const m4 = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const col = new THREE.Color();
  for (const { near, shade, people, crouching } of blocks.values()) {
    const n = people.length;
    const look = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    const build = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    const geoFor = (base) => {
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
      g.setIndex(base.index);
      g.setAttribute('aLook', look);
      g.setAttribute('aBuild', build);
      return g;
    };
    const geos = crouching ? [geoFor(crouched), geoFor(crouched)] : [geoFor(near ? detailed : simple), geoFor(simple)];
    const mesh = new THREE.InstancedMesh(geos[0], mat, n);
    people.forEach(({ p, yaw, works, size = 1 }, i) => {
      if (works) { // in the dark blue of the tournament; they watch, and do not clap
        m4.compose(p, q.setFromAxisAngle(up, yaw), scale.setScalar(size));
        mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, col.setHex(0x1c3f73));
        look.setXYZW(i, packed(SKINS[(i * 2 + 1) % SKINS.length]), packed(HAIRS[i % 4]), packed(0x15294a), i * 0.23);
        build.setXYZ(i, 2, 0.1, 1.25);
        return;
      }
      const lean = (rnd() - 0.5) * 0.5; // nobody sits exactly square
      const h = 0.93 + rnd() * 0.15;
      scale.set(h * (0.94 + rnd() * 0.18), h, h);
      m4.compose(p, q.setFromAxisAngle(up, yaw + lean), scale);
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, col.setHex(pick(CLOTHES)));
      look.setXYZW(i, packed(pick(SKINS)), packed(pick(HAIRS)), packed(pick(LEGS)), rnd());
      const r = rnd();
      build.setXYZ(i, r < 0.5 ? 0 : r < 0.78 ? 1 : r < 0.93 ? 2 : 3, rnd(), (0.8 + rnd() * 0.3) * shade);
    });
    mesh.computeBoundingSphere();
    meshes.push({ mesh, geos });
    group.add(mesh);
  }
  let cheer = 0; // how long the applause still goes on (s)
  let calm = false;
  let together = -1; // s since the clapping in time began; < 0 = no
  return {
    group,
    /** Everybody claps in time (CLAPS in sound/synth.js, a quarter of a second from now). */
    clapAlong() { together = 0; },
    /** The point begins: all hands down. */
    hush() { together = -1; cheer = 0; },
    /** Applause for `seconds`; it swells and dies away. */
    cheer(seconds) { cheer = Math.max(cheer, seconds); },
    /** Reduced motion: everybody sits still. */
    setCalm(on) { calm = on; },
    /** 0 = detailed figures up close, 1 = simple figures everywhere. */
    setDetail(level) { for (const { mesh, geos } of meshes) mesh.geometry = geos[level ? 1 : 0]; },
    tick(dt, ball) {
      if (calm) return;
      uniforms.uTime.value = (uniforms.uTime.value + dt) % 3600;
      cheer = Math.max(0, cheer - dt);
      const c = uniforms.uCheer;
      c.value += (Math.min(1, cheer) - c.value) * Math.min(1, dt * 5);
      const all = uniforms.uTogether;
      if (together >= 0) {
        together += dt;
        const t = together - 0.25;
        uniforms.uBeat.value = Math.max(...CLAPS.map((at) => 1 - Math.min(1, Math.abs(t - at) / 0.11)));
        if (t > CLAPS[CLAPS.length - 1] + 0.1) together = -1;
      }
      all.value += ((together >= 0 ? 1 : 0) - all.value) * Math.min(1, dt * 6);
      if (ball && ball.active) {
        // eyes lag behind the ball
        const b = uniforms.uBall.value;
        const k = Math.min(1, dt * 9);
        b.x += (ball.pos.x - b.x) * k;
        b.z += (ball.pos.z - b.z) * k;
      }
    },
    dispose() {
      for (const { geos } of meshes) for (const g of geos) g.dispose();
      detailed.dispose();
      simple.dispose();
      crouched.dispose();
      mat.dispose();
    },
  };
}
