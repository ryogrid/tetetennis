// The players' body as it is drawn: loads what scripts/figure/build.py made and turns it into
// skinned meshes that share one skeleton. Four of them, by what they are made of: skin, fabric
// (everything that is worn, and the eyes), the glossy paint of the racket, and hair.
import * as THREE from 'three';
import { BONES } from './body-model.js';
import FIGURE_URL from './figure.bin?url';
import SKIN_URL from './skin.webp?url';

const HAIR_LAYERS = 9;
const HAIR_LENGTH = 0.04; // m, of a vertex whose colour is full (see build.py)

// Skinning with dual quaternions: a joint that twists keeps its girth, where blended matrices
// would pinch it. A bone is two texels, its turn and its shift, and a third for its scale.
const SKIN_BASE = /* glsl */`
  uniform highp sampler2D boneTexture;
  vec4 boneTexel(float bone, int part) {
    int size = textureSize(boneTexture, 0).x;
    int j = int(bone) * 4 + part;
    return texelFetch(boneTexture, ivec2(j % size, j / size), 0);
  }
  vec3 turnBy(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }`;
const SKIN_BLEND = /* glsl */`
  vec4 turn = vec4(0.0), shift = vec4(0.0);
  float size = 0.0;
  for (int i = 0; i < 4; i++) {
    float w = skinWeight[i];
    if (w <= 0.0) continue;
    turn += w * boneTexel(skinIndex[i], 0);
    shift += w * boneTexel(skinIndex[i], 1);
    size += w * boneTexel(skinIndex[i], 2).x;
  }
  float unit = 1.0 / length(turn);
  turn *= unit; shift *= unit;`;
const SKIN_NORMAL = 'objectNormal = turnBy(turn, objectNormal);';
const SKIN_PLACE = /* glsl */`
  transformed = turnBy(turn, transformed * size)
    + 2.0 * (turn.w * shift.xyz - shift.w * turn.xyz + cross(turn.xyz, shift.xyz));`;
// Loose cloth lags behind the body (`sway`, metres in the player's own space).
const SWAY = 'transformed += sway * drape * drape;';

const skinned = (vertex = {}) => ({
  skinning_pars_vertex: SKIN_BASE,
  skinbase_vertex: SKIN_BLEND,
  skinnormal_vertex: SKIN_NORMAL,
  skinning_vertex: SKIN_PLACE,
  ...vertex,
});

// The bone each one hangs from (they come in this order; what follows no other has none).
const UP = BONES.map((name) => {
  const side = /[RL]$/.test(name) ? name.slice(-1) : '';
  const up = {
    spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', clav: 'chest', arm0: 'clav', armMid: 'arm0', arm: 'armMid',
    elbow: 'arm', fore: 'elbow', foreMid: 'fore', wrist: 'foreMid', hand: 'wrist', open: 'wrist',
    hipHalf: 'pelvis', thigh0: 'hipHalf', thigh: 'thigh0', knee: 'thigh', shin: 'knee', foot: 'shin', toe: 'foot',
  }[side ? name.slice(0, -1) : name];
  return BONES.includes(up + side) ? BONES.indexOf(up + side) : BONES.indexOf(up);
});
const turn = new THREE.Quaternion();
const back = new THREE.Quaternion();
const from = new THREE.Vector3();
/** The pose as dual quaternions, each bone relative to the bind pose. */
class Pose extends THREE.Skeleton {
  constructor(bind) {
    super(BONES.map(() => new THREE.Bone()), BONES.map(() => new THREE.Matrix4()));
    this.rest = BONES.map((name) => bind[name]);
    this.pose = this.rest.map(({ p, q }) => ({ p, q, s: 1 }));
  }

  update() {
    const out = this.boneMatrices;
    this.pose.forEach(({ p, q, s }, i) => {
      const rest = this.rest[i];
      turn.fromArray(q).multiply(back.fromArray(rest.q).conjugate()).normalize();
      from.fromArray(rest.p).multiplyScalar(s).applyQuaternion(turn);
      const x = (p[0] - from.x) / 2;
      const y = (p[1] - from.y) / 2;
      const z = (p[2] - from.z) / 2;
      const o = i * 16;
      // a turn and its negative are the same: the one nearer to the bone above, so that they mix
      const u = UP[i] * 16;
      if (u >= 0 && turn.x * out[u] + turn.y * out[u + 1] + turn.z * out[u + 2] + turn.w * out[u + 3] < 0) {
        turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
      }
      turn.toArray(out, o);
      out[o + 4] = x * turn.w + y * turn.z - z * turn.y;
      out[o + 5] = y * turn.w + z * turn.x - x * turn.z;
      out[o + 6] = z * turn.w + x * turn.y - y * turn.x;
      out[o + 7] = -x * turn.x - y * turn.y - z * turn.z;
      out[o + 8] = s;
    });
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

function unpack(buffer) {
  const length = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const from = 4 + length;
  const parts = {};
  for (const [name, h] of Object.entries(head)) {
    const n = h.vertices;
    const packed = new Int16Array(buffer, from + h.position, n * 4);
    const position = new Float32Array(n * 3);
    const drape = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) position[i * 3 + c] = packed[i * 4 + c] / 16384;
      drape[i] = packed[i * 4 + 3] / 16384;
    }
    const all = h.indices + h.coarse; // the coarse triangles follow the fine ones
    parts[name] = {
      position, drape, fine: h.indices, coarse: h.coarse,
      index: new (h.wide ? Uint32Array : Uint16Array)(buffer, from + h.index, all),
      normal: new Int8Array(buffer, from + h.normal, n * 4),
      color: new Uint8Array(buffer, from + h.color, n * 4),
      uv: new Uint16Array(buffer, from + h.uv, n * 2),
      bone: new Uint8Array(buffer, from + h.bone, n * 4),
      weight: new Uint8Array(buffer, from + h.weight, n * 4),
    };
  }
  return parts;
}

let loading = null;
/** Loads the figure once; the players of every match share it. */
export function loadFigure() {
  loading ||= Promise.all([
    fetch(FIGURE_URL).then((r) => { if (!r.ok) throw new Error(`figure.bin: ${r.status}`); return r.arrayBuffer(); }).then(unpack),
    new THREE.TextureLoader().loadAsync(SKIN_URL),
  ]).then(([parts, skin]) => {
    skin.colorSpace = THREE.SRGBColorSpace;
    skin.anisotropy = 4;
    return { geometry: shapes(parts), skin };
  }).catch((e) => { loading = null; throw e; });
  return loading;
}

/** The same, and again every other second for as long as the net is away and `wanted()`. */
export async function figureFor(wanted) {
  for (;;) {
    try { return await loadFigure(); } catch { /* not there yet */ }
    if (!wanted()) return null;
    await new Promise((done) => { setTimeout(done, 2000); });
  }
}

function shapes(parts) {
  const geometry = {};
  for (const [name, p] of Object.entries(parts)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(p.color, 4, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(p.bone, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(p.weight, 4, true));
    if (name === 'skin' || name === 'fabric') g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2, true));
    if (name === 'fabric') g.setAttribute('drape', new THREE.BufferAttribute(p.drape, 1));
    g.setIndex(new THREE.BufferAttribute(p.index, 1));
    // the ranges of the index to draw: as it is, on a slow device, and from afar
    g.userData = { high: [0, p.fine], low: [0, p.fine], far: [p.fine, p.coarse] };
    geometry[name] = name === 'hair' ? layered(g, p) : g;
  }
  return geometry;
}

/** The scalp once per layer of hair; every other layer comes first, so that those alone can be drawn. */
function layered(g, { index: scalp, fine, coarse }) {
  const out = new THREE.BufferGeometry();
  const n = g.attributes.position.count;
  for (const [name, a] of Object.entries(g.attributes)) {
    const array = new a.array.constructor(a.array.length * HAIR_LAYERS);
    for (let l = 0; l < HAIR_LAYERS; l++) array.set(a.array, l * a.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(array, a.itemSize, a.normalized));
  }
  const layer = new Float32Array(n * HAIR_LAYERS);
  const index = [];
  const grow = (l, from, count) => { for (let i = 0; i < count; i++) index.push(scalp[from + i] + l * n); };
  const last = HAIR_LAYERS - 1;
  for (let l = 0; l < HAIR_LAYERS; l++) layer.fill(l / last, l * n, (l + 1) * n);
  for (let l = 0; l <= last; l += 2) grow(l, 0, fine);
  const half = index.length;
  for (let l = 1; l <= last; l += 2) grow(l, 0, fine);
  const all = index.length;
  for (const l of [0, last / 2, last]) grow(l, fine, coarse);
  out.setAttribute('layer', new THREE.BufferAttribute(layer, 1));
  out.setIndex(index);
  out.userData = { high: [0, all], low: [0, half], far: [all, index.length - all] };
  return out;
}

const FAR = 130; // pixels: a player smaller than this needs few triangles
const size = new THREE.Vector2();
const heightOf = (renderer, mesh, camera) => { // pixels, about
  const [x, y, z] = mesh.matrixWorld.elements.slice(12, 15);
  const away = Math.hypot(camera.position.x - x, camera.position.y - y - 1, camera.position.z - z);
  return (renderer.getDrawingBufferSize(size).y * 1.8 * camera.projectionMatrix.elements[5]) / (2 * Math.max(0.5, away));
};
/** Draws only as many triangles as show (the geometry is shared: the range is set for each draw). */
function thrifty(mesh, quality) {
  const use = (range) => mesh.geometry.setDrawRange(...mesh.geometry.userData[range]);
  mesh.onBeforeRender = (renderer, scene, camera) => {
    use(heightOf(renderer, mesh, camera) < FAR ? 'far' : quality.low ? 'low' : 'high');
  };
  mesh.onBeforeShadow = () => use('far');
}

const NOISE = /* glsl */`
  float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float soft3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

/** Puts code in place of the given chunks of a standard material's shader. */
function amend(material, key, { uniforms = {}, vertex = {}, fragment = {} }) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    for (const [which, parts] of [['vertexShader', vertex], ['fragmentShader', fragment]]) {
      for (const [at, code] of Object.entries(parts)) {
        shader[which] = shader[which].replace(`#include <${at}>`, code);
      }
    }
  };
  material.customProgramCacheKey = () => key;
  return material;
}

function skinMaterial(map) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.52 });
  return amend(m, 'player-skin', {
    vertex: skinned(),
    fragment: {
      // light that went a little way through the skin: the edge of a shadow is warm and soft
      lights_fragment_end: `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          float lit = dot(geometryNormal, directionalLights[0].direction);
          float through = smoothstep(-0.45, 0.25, lit) * (1.0 - smoothstep(0.0, 0.6, lit));
          reflectedLight.directDiffuse += through * vec3(0.17, 0.045, 0.02) * directionalLights[0].color * material.diffuseColor * RECIPROCAL_PI * 2.0;
        #endif`,
    },
  });
}

function fabricMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  return amend(m, 'player-fabric', {
    uniforms,
    vertex: skinned({
      common: '#include <common>\nattribute float drape;\nuniform vec3 sway;\nvarying vec3 vCloth;\nvarying vec2 vSeam;',
      color_vertex: 'vColor = color * color;', // stored as its root: dark colours keep their steps
      skinning_vertex: `vCloth = position; vSeam = uv;\n${SKIN_PLACE}\n${SWAY}`,
    }),
    fragment: {
      common: '#include <common>\nuniform vec3 shirt;\nvarying vec3 vCloth;\nvarying vec2 vSeam;',
      // where the piece of another colour begins is stored as a distance, so its edge is clean
      color_fragment: `
        vec2 wide = max(fwidth(vSeam), vec2(0.004));
        vec2 piece = smoothstep(0.5 - wide, 0.5 + wide, vSeam);
        float shade = vColor.r; // (of shirt and shorts, which are the only ones with seams)
        vec3 cloth = vColor.rgb * mix(vec3(1.0), shirt, vColor.a);
        if (vSeam.x > 0.0) {
          float lit = vColor.a > 0.5 ? shade : vColor.g / 0.0159;
          cloth = mix(cloth, shirt * lit * (vColor.a > 0.5 ? 0.38 : 0.95), piece.y);
          cloth = mix(cloth, vec3(0.80, 0.82, 0.85) * lit, piece.x);
        }
        diffuseColor.rgb = cloth;`,
      // knitted: fades out before it could shimmer
      normal_fragment_maps: `#include <normal_fragment_maps>
        float near = 1.0 - smoothstep(0.0004, 0.0011, max(length(dFdx(vCloth)), length(dFdy(vCloth))));
        if (near > 0.0) {
          vec3 q = vCloth * 2600.0;
          normal = normalize(normal + near * 0.07 * vec3(sin(q.x + sin(q.y * 0.5)), sin(q.y + sin(q.x * 0.5)), 0.0));
        }`,
    },
  });
}

function hairMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x4f3620, roughness: 0.62, vertexColors: true });
  return amend(m, 'player-hair', {
    vertex: skinned({
      common: '#include <common>\nattribute float layer;\nvarying float vLayer;\nvarying vec3 vRoot;\nvarying float vDense;',
      color_vertex: 'vColor = vec4(1.0);',
      begin_vertex: `
        float len = color.r * color.r * ${HAIR_LENGTH.toFixed(3)};
        vLayer = layer; vDense = color.a * color.a; vRoot = position;
        // it grows out, is combed to the back and one side, and the top layers fall over
        vec3 comb = vec3(0.35, 0.10, 0.9);
        comb -= objectNormal * dot(comb, objectNormal);
        vec3 transformed = position + objectNormal * (len * layer * (1.0 - 0.25 * layer) + 0.0012) + comb * len * layer * layer * 0.55;`,
    }),
    fragment: {
      common: `#include <common>\nvarying float vLayer;\nvarying vec3 vRoot;\nvarying float vDense;${NOISE}`,
      map_fragment: `
        vec3 flow = vRoot * vec3(620.0, 620.0, 260.0);
        float strand = soft3(flow), lock = soft3(vRoot * vec3(150.0, 130.0, 70.0));
        float far = smoothstep(0.0008, 0.0035, length(fwidth(vRoot)));
        float cover = mix(strand * 0.62 + lock * 0.55, 0.30 + lock * 0.62, far);
        if (cover * vDense < vLayer * 0.82 + 0.06) discard;
        // dark at the roots, bleached by the sun at the tips
        diffuseColor.rgb *= (0.42 + 0.95 * vLayer) * (0.72 + 0.56 * mix(strand, 0.5, far)) * (0.8 + 0.4 * lock);`,
    },
  });
}

/** What casts the shadow has to take the same pose. */
function shadowMaterial() {
  return amend(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 'player-shadow', { vertex: skinned() });
}

/** Fills the depth only, for a body that is seen through (see setTransparent in ../player.js). */
export function depthOnly(mesh) {
  const twin = new THREE.SkinnedMesh(mesh.geometry, amend(new THREE.MeshBasicMaterial({
    colorWrite: false, transparent: true, // offset: never fights the visible pass
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
  }), 'player-depth', { vertex: skinned() }));
  twin.bind(mesh.skeleton, new THREE.Matrix4());
  twin.frustumCulled = false;
  twin.onBeforeRender = mesh.onBeforeRender;
  return twin;
}

/** A body for one player, in the colour of the shirt. */
export function createFigure({ geometry, skin }, { color, bind }) {
  const skeleton = new Pose(bind);
  const uniforms = { shirt: { value: new THREE.Color(color).multiplyScalar(0.72) }, sway: { value: new THREE.Vector3() } };
  const gloss = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24 });
  amend(gloss, 'player-gloss', { vertex: skinned({ color_vertex: 'vColor = color * color; vColor.a = 1.0;' }) });
  const materials = { skin: skinMaterial(skin), fabric: fabricMaterial(uniforms), gloss, hair: hairMaterial() };
  const shadow = shadowMaterial();
  const group = new THREE.Group();
  const meshes = {};
  const quality = { low: false };
  for (const [name, material] of Object.entries(materials)) {
    const mesh = new THREE.SkinnedMesh(geometry[name], material);
    mesh.castShadow = name !== 'hair';
    mesh.customDepthMaterial = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // the bind pose says nothing about a lunge
    mesh.bind(skeleton, new THREE.Matrix4());
    thrifty(mesh, quality);
    group.add(mesh);
    meshes[name] = mesh;
  }
  return {
    group, meshes,
    materials: Object.values(materials),
    sway: uniforms.sway.value,
    /** 0 = as it is, 1 = half the layers of hair. */
    setDetail(level) { quality.low = level > 0; },
    /** [{ p, q, s }] per bone, in the player's own space. */
    setPose(pose) { skeleton.pose = pose; },
    dispose() { // (the geometry and the picture of the skin are shared and stay)
      for (const m of [...Object.values(materials), shadow]) m.dispose();
      skeleton.dispose();
    },
  };
}
