// Tennis net: knotted netting, headband over a steel cable, centre strap,
// posts with a winch. The top edge follows net_height() in the MoonBit physics
// (straight from the centre strap up to each post), so what looks like the tape
// is where the ball meets it.
import * as THREE from 'three';
import { paint, merge, box, bar } from './geometry.js';

const CELL = 0.045;      // mesh size (m)
const TILE_CELLS = 4;    // cells per texture tile
const BAND = 0.06;       // depth of the white headband
const HANG = 0.02;       // gap between the net and the court
const COLS = 48;

const STEEL = 0x8d949b;
const POST = 0x16352b;
const DARK = 0x15181b;

// Braided cord, knotted where it crosses. Mipmaps turn it into an even veil at a
// distance, so far away it costs and shimmers no more than a plain sheet.
function nettingTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.clearRect(0, 0, S, S);
  const step = S / TILE_CELLS;
  const cord = step * 0.125;
  for (let i = 0; i <= TILE_CELLS; i++) {
    const p = i * step;
    for (const flip of [false, true]) {
      x.save();
      if (flip) { x.translate(S, 0); x.rotate(Math.PI / 2); }
      x.fillStyle = '#20242a';
      x.fillRect(0, p - cord / 2, S, cord);
      x.fillStyle = '#4a525c'; // light on the upper side of the braid
      for (let k = 0; k < S; k += 6) x.fillRect(k, p - cord / 2 + (k % 12 ? 1 : 2), 4, cord * 0.3);
      x.restore();
    }
  }
  x.fillStyle = '#2c3138';
  for (let i = 0; i <= TILE_CELLS; i++) {
    for (let j = 0; j <= TILE_CELLS; j++) {
      x.beginPath();
      x.arc(i * step, j * step, cord * 0.85, 0, Math.PI * 2);
      x.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildNet({ halfWidth, hCenter, hPost }) {
  const group = new THREE.Group();
  const top = (x) => hCenter + (hPost - hCenter) * Math.min(Math.abs(x) / halfWidth, 1);
  const inner = halfWidth - 0.07;

  // --- netting: hangs in a shallow belly and is a little gathered at the strap
  const net = new THREE.PlaneGeometry(1, 1, COLS, 6);
  const p = net.attributes.position;
  const uv = net.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * 2 * inner;
    const v = p.getY(i) + 0.5;
    const h = top(x) - BAND * 0.5;
    const y = HANG + (h - HANG) * v;
    const belly = Math.sin(Math.PI * v) * (0.018 + 0.012 * Math.sin(x * 2.3 + 0.7));
    p.setXYZ(i, x, y, belly * Math.min(1, Math.abs(x) * 2));
    uv.setXY(i, x / (CELL * TILE_CELLS), (y - h) / (CELL * TILE_CELLS));
  }
  net.computeVertexNormals();
  const netting = new THREE.Mesh(net, new THREE.MeshLambertMaterial({
    map: nettingTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false,
  }));
  netting.renderOrder = 1; // after the court overlays, before the player's ghost
  group.add(netting);

  // --- headband: canvas folded over the cable, one swept strip
  const profile = [[0.012, -BAND], [0.014, -0.012], [0.008, -0.002], [0, 0], [-0.008, -0.002], [-0.014, -0.012], [-0.012, -BAND]];
  const band = [];
  for (let i = 0; i < COLS; i++) {
    const xa = -inner + (2 * inner * i) / COLS;
    const xb = -inner + (2 * inner * (i + 1)) / COLS;
    for (let k = 0; k + 1 < profile.length; k++) {
      const [za, ya] = profile[k];
      const [zb, yb] = profile[k + 1];
      const A = [xa, top(xa) + ya, za];
      const B = [xb, top(xb) + ya, za];
      const C = [xb, top(xb) + yb, zb];
      const D = [xa, top(xa) + yb, zb];
      band.push(...A, ...B, ...C, ...A, ...C, ...D);
    }
  }
  const bandGeo = new THREE.BufferGeometry();
  bandGeo.setAttribute('position', new THREE.Float32BufferAttribute(band, 3));
  bandGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((band.length / 3) * 2), 2));
  bandGeo.computeVertexNormals();

  const parts = [paint(bandGeo, 0xf4f3ee)];
  // stitching along the lower edge of the band
  for (const z of [0.0128, -0.0128]) {
    for (const s of [-1, 1]) {
      parts.push(bar([0, hCenter - BAND + 0.011, z], [s * inner, hPost - BAND + 0.011, z], 0.0016, 0xb9b6ab, 3));
    }
  }
  // centre strap, buckled to an anchor in the court
  parts.push(box(0.05, hCenter - 0.01, 0.006, 0, (hCenter - 0.01) / 2 + 0.008, 0.017, 0xf4f3ee));
  parts.push(box(0.05, hCenter - 0.01, 0.006, 0, (hCenter - 0.01) / 2 + 0.008, -0.017, 0xf4f3ee));
  parts.push(box(0.05, 0.006, 0.04, 0, hCenter + 0.003, 0, 0xf4f3ee));
  parts.push(box(0.056, 0.035, 0.012, 0, 0.17, 0.022, STEEL));
  parts.push(box(0.09, 0.012, 0.09, 0, 0.012, 0, STEEL));

  for (const s of [-1, 1]) {
    const X = s * halfWidth;
    // side band laced to the post, bottom cord
    parts.push(box(0.05, hPost - BAND - HANG, 0.012, s * (inner - 0.02), (hPost - BAND + HANG) / 2, 0, 0xe9e7e0));
    for (let y = 0.1; y < hPost - 0.1; y += 0.115) {
      parts.push(bar([s * (inner - 0.02), y, 0.008], [X, y + 0.035, 0.036], 0.004, 0xdedcd3, 4));
      parts.push(bar([s * (inner - 0.02), y, -0.008], [X, y + 0.035, -0.036], 0.004, 0xdedcd3, 4));
    }
    // post in its ground sleeve, with a cap and a pulley the cable runs over
    parts.push(paint(new THREE.CylinderGeometry(0.04, 0.04, hPost, 20).translate(X, hPost / 2, 0), POST));
    parts.push(paint(new THREE.CylinderGeometry(0.044, 0.044, 0.018, 20).translate(X, hPost + 0.006, 0), DARK));
    parts.push(paint(new THREE.CylinderGeometry(0.062, 0.07, 0.022, 20).translate(X, 0.014, 0), STEEL));
    parts.push(paint(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 14).rotateX(Math.PI / 2).translate(X, hPost - 0.004, 0), STEEL));
    // cable from the end of the band, over the pulley and down the outside
    parts.push(bar([s * (inner - 0.03), hPost - 0.008, 0], [X, hPost + 0.018, 0], 0.0045, STEEL, 5));
    parts.push(bar([X, hPost + 0.018, 0], [X + s * 0.047, hPost - 0.02, 0], 0.0045, STEEL, 5));
    parts.push(bar([X + s * 0.047, hPost - 0.02, 0], [X + s * 0.05, s > 0 ? 0.72 : 0.5, 0], 0.0045, STEEL, 5));
    parts.push(bar([-0.0 + s * (inner - 0.02), HANG + 0.004, 0], [0, HANG + 0.004, 0], 0.005, 0x20242a, 4));
  }
  // winch on the right-hand post, a plain cleat on the other
  const X = halfWidth;
  parts.push(box(0.075, 0.13, 0.075, X + 0.075, 0.68, 0, DARK));
  parts.push(paint(new THREE.CylinderGeometry(0.03, 0.03, 0.09, 16).rotateX(Math.PI / 2).translate(X + 0.075, 0.7, 0), STEEL));
  parts.push(bar([X + 0.075, 0.7, 0.045], [X + 0.075, 0.7, 0.075], 0.008, STEEL, 8));
  parts.push(bar([X + 0.075, 0.7, 0.072], [X + 0.12, 0.58, 0.072], 0.008, STEEL, 8));
  parts.push(bar([X + 0.12, 0.58, 0.066], [X + 0.12, 0.58, 0.135], 0.013, DARK, 10));
  parts.push(bar([-X - 0.05, 0.44, 0], [-X - 0.05, 0.56, 0], 0.012, STEEL, 8));
  parts.push(bar([-X - 0.03, 0.5, 0], [-X - 0.07, 0.5, 0], 0.01, STEEL, 8));

  const solid = new THREE.Mesh(merge(parts), new THREE.MeshPhongMaterial({
    vertexColors: true, specular: 0x2a2d30, shininess: 28, side: THREE.DoubleSide,
  }));
  solid.castShadow = true;
  solid.receiveShadow = true;
  group.add(solid);
  return group;
}
