// Small helpers for building static scenery as few meshes as possible.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Paints a whole geometry one colour (vertex colours), so parts can share a mesh. */
export function paint(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Merges parts (position, normal, uv and colour) and frees them. */
export function merge(parts) {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = mergeVertices(mergeGeometries(flat));
  for (const g of new Set([...parts, ...flat])) g.dispose();
  return out;
}

export function box(w, h, d, x, y, z, hex) {
  return paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
}

/** Straight round bar between two points. */
export function bar(a, b, r, hex, sides = 6) {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const g = new THREE.CylinderGeometry(r, r, dir.length(), sides);
  g.translate(0, dir.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.clone().normalize(),
  ));
  return paint(g.translate(...a), hex);
}

/** Flat court-level strips (x1, z1, x2, z2, width) as one geometry facing up. */
export function strips(list, y) {
  const pos = [];
  const uv = [];
  for (const [x1, z1, x2, z2, w] of list) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const nx = (-(z2 - z1) / len) * (w / 2);
    const nz = ((x2 - x1) / len) * (w / 2);
    const quad = [
      [x1 + nx, z1 + nz], [x2 + nx, z2 + nz], [x2 - nx, z2 - nz],
      [x1 + nx, z1 + nz], [x2 - nx, z2 - nz], [x1 - nx, z1 - nz],
    ];
    for (const [x, z] of quad) { pos.push(x, y, z); uv.push(x, z); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** Repeatable generator, so the court looks the same in every match. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
