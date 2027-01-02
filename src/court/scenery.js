// What stands around the stadium: a belt of trees, a hazy town further off, lamp masts at the
// corners and the ground they are all on. Painted once; nothing here moves or casts a shadow.
import * as THREE from 'three';
import { box, merge, paint, seeded } from './geometry.js';
import { WALL } from './walls.js';

const TREES = { radius: 62, height: 15, repeat: 4 };
const TOWN = { radius: 150, height: 40, repeat: 2 };
const MAST = { x: WALL.x + 9.5, z: WALL.z + 8.5, height: 21 };

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
const css = ([r, g, b], a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

/** Paints `draw(dx)` again one picture further, so that what crosses the edge comes back in. */
const around = (w, draw) => { for (const dx of [-w, 0, w]) draw(dx); };

// A crown is a heap of leaf clumps: each is lit by how far up and towards the sun it sits.
// The tree stands in the middle of the lower edge of a picture of its own, `h` metres high.
const KINDS = [[62, 92, 40], [78, 104, 44], [50, 80, 42], [92, 110, 52]];
function paintTree(kind, far, h, px, look, rnd) {
  const wide = h * (0.3 + rnd() * 0.1);
  const [c, x] = canvas(Math.ceil(wide * px * 3), Math.ceil(h * px * 1.08));
  const cx = c.width / 2, H = c.height;
  const mid = H - h * 0.62 * px;
  const turn = rnd() * 6;
  const clumps = [];
  for (let i = 0; i < 900; i++) { // in boughs, each a heap of its own
    const bough = i % 9;
    const ba = bough * 2.4 + turn, br = bough ? 0.62 : 0;
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.46;
    const u = Math.cos(ba) * br + Math.cos(a) * r, v = Math.sin(ba) * br * 0.9 + Math.sin(a) * r;
    clumps.push([u, v, rnd() * 0.75 + 0.25 * (0.5 - Math.sin(a) * r), Math.sin(a) * r * 1.3]);
  }
  clumps.sort((a, b) => a[2] - b[2]);
  x.fillStyle = css(mix(mix([58, 48, 38], look.haze, far), [0, 0, 0], look.dark));
  x.fillRect(cx - 0.16 * px, mid, 0.32 * px, H - mid);
  for (const [u, v, depth, low] of clumps) {
    const lit = 0.30 + 0.36 * depth - 0.30 * v - 0.38 * low + 0.12 * u * look.side;
    const leaf = mix(kind.map((k) => k * Math.max(0.22, lit) * 1.25), look.sun, 0.07 * depth * (v < 0 ? 1 : 0));
    x.fillStyle = css(mix(leaf, look.haze, far).map((k) => k * (1 - look.dark)), 0.85);
    const s = (0.16 + 0.2 * (1 - depth)) * px * (h / 11);
    x.beginPath();
    x.ellipse(cx + u * wide * px, mid + v * h * 0.38 * px, s, s * 0.7, u * 3, 0, 7);
    x.fill();
  }
  return c;
}

function paintTrees(x, W, H, look) {
  const rnd = seeded(41);
  const px = H / TREES.height;
  x.clearRect(0, 0, W, H);
  for (let row = 0; row < 3; row++) {
    const far = (2 - row) * 0.13 + 0.1; // air between
    const tall = row === 2 ? 7 : 11;
    const some = KINDS.map((kind) => paintTree(kind, far, tall, px, look, rnd));
    for (let at = rnd() * 3; at * px < W; at += 2.6 + rnd() * 3.2) {
      const tree = some[(rnd() * some.length) | 0];
      const k = 0.78 + rnd() * 0.44, w = tree.width * k * (0.88 + rnd() * 0.24), h = tree.height * k;
      around(W, (dx) => { if (Math.abs(at * px + dx - W / 2) < (W + w) / 2) x.drawImage(tree, at * px + dx - w / 2, H - h, w, h); });
    }
  }
  // the hedge along the fence closes the gaps below
  for (let at = 0; at < W; at += 5) {
    const t = 1.2 + 0.5 * Math.sin(at * 0.02) + rnd() * 0.5;
    const c = mix([44, 66, 34], look.haze, 0.08).map((k) => k * (0.75 + rnd() * 0.5) * (1 - look.dark));
    x.fillStyle = css(c);
    x.fillRect(at, H - t * px, 6, t * px);
  }
}

// Blocks of flats and offices, paler the further they are.
function paintTown(x, W, H, look) {
  const rnd = seeded(97);
  const px = H / TOWN.height;
  x.clearRect(0, 0, W, H);
  const walls = [[168, 158, 146], [140, 146, 154], [126, 108, 96], [158, 136, 114], [98, 114, 132]];
  for (let row = 0; row < 3; row++) {
    const far = 0.74 - row * 0.1;
    for (let at = 0; at < W;) {
      const w = (6 + rnd() * 9) * px;
      const tall = (row === 0 ? 14 + rnd() ** 2 * 24 : row === 1 ? 10 + rnd() ** 2 * 13 : 7 + rnd() * 6) * px;
      const wall = walls[(rnd() * walls.length) | 0];
      const top = H - tall;
      const dim = 1 - look.dark;
      const face = mix(wall, look.haze, far).map((k) => k * dim);
      const side = w * (0.25 + rnd() * 0.3);
      const glass = rnd() < 0.3;
      const cols = Math.max(3, Math.round(w / px / 1.7));
      const rows = Math.round(tall / px / 1.55);
      const roof = rnd();
      const lights = Array.from({ length: cols * rows }, rnd);
      around(W, (dx) => {
        const X = at + dx;
        if (X > W || X + w < 0) return;
        x.fillStyle = css(face);
        x.fillRect(X, top, w, tall);
        if (roof > 0.45) x.fillRect(X + w * 0.2, top - 1.6 * px, w * 0.35, 1.6 * px); // plant on the roof
        if (roof > 0.9) x.fillRect(X + w * 0.5, top - 6 * px, 0.35 * px, 6 * px);
        x.fillStyle = css(mix(glass ? [86, 110, 132] : [70, 78, 90], look.haze, far).map((k) => k * dim), 0.8);
        for (let r = 0; r < rows; r++) {
          if (glass) { x.fillRect(X + 1, top + (r * 1.55 + 0.3) * px, w - 2, 1.0 * px); continue; }
          for (let c = 0; c < cols; c++) x.fillRect(X + (c + 0.28) * w / cols, top + (r * 1.55 + 0.45) * px, w / cols * 0.5, 0.75 * px);
        }
        x.fillStyle = css(look.haze.map((k) => k * 0.45 * dim), 0.28 * (1 - far)); // the side turned from the sun
        x.fillRect(look.side > 0 ? X : X + w - side, top, side, tall);
        if (look.windows > 0) {
          for (let i = 0; i < lights.length; i++) {
            if (lights[i] > look.windows) continue;
            x.fillStyle = css([255, 214, 150], 0.45 + 0.4 * (lights[i] / look.windows));
            x.fillRect(X + ((i % cols) + 0.28) * w / cols, top + (((i / cols) | 0) * 1.55 + 0.45) * px, w / cols * 0.5, 0.75 * px);
          }
        }
      });
      at += w * (row === 0 ? 1.25 + rnd() * 1.2 : 0.96 + rnd() * 0.3);
    }
  }
  const air = x.createLinearGradient(0, H * 0.35, 0, H); // haze gathers at the ground
  air.addColorStop(0, css(look.haze, 0));
  air.addColorStop(1, css(look.haze, 0.55));
  x.globalCompositeOperation = 'source-atop';
  x.fillStyle = air;
  x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'source-over';
}

function ring({ radius, height, repeat }, w, h, order) {
  const [c, x] = canvas(w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(repeat, 1);
  t.anisotropy = 4;
  const geo = new THREE.CylinderGeometry(radius, radius, height, 64, 1, true).translate(0, height / 2 - 0.5, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    map: t, side: THREE.BackSide, transparent: true, depthWrite: false, toneMapped: false,
  }));
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  return { mesh, paint(draw, look) { draw(x, w, h, look); t.needsUpdate = true; } };
}

/** Masts behind the corners of the stands, each with a rack of lamps. */
function masts() {
  const steel = [];
  const lamps = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const X = sx * MAST.x, Z = sz * MAST.z, top = MAST.height;
      steel.push(paint(new THREE.CylinderGeometry(0.16, 0.34, top, 10, 1, true).translate(X, top / 2, Z), 0x8f979e));
      const yaw = Math.atan2(-X, -Z);
      const rack = new THREE.Matrix4().makeRotationY(yaw).setPosition(X, top + 0.9, Z);
      const tilt = new THREE.Matrix4().makeRotationX(0.5);
      rack.multiply(tilt);
      const frame = [box(4.4, 2.5, 0.12, 0, 0, -0.1, 0x59626b)];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 5; c++) {
          const px = (c - 2) * 0.84, py = (r - 1) * 0.78;
          frame.push(paint(new THREE.CylinderGeometry(0.33, 0.24, 0.24, 10, 1, true).rotateX(Math.PI / 2).translate(px, py, 0.1), 0xb9c0c6));
          lamps.push(new THREE.CircleGeometry(0.31, 10).translate(px, py, 0.2).applyMatrix4(rack));
        }
      }
      for (const g of frame) steel.push(g.applyMatrix4(rack));
    }
  }
  return [merge(steel), merge(lamps.map((g) => paint(g, 0xffffff)))];
}

/** { group, setLook({ haze, sun, side, dark, windows, lamps }) } */
export function buildScenery() {
  const group = new THREE.Group();
  const town = ring(TOWN, 2048, 192, -2);
  const trees = ring(TREES, 2048, 314, -1);
  group.add(town.mesh, trees.mesh);

  const lawn = new THREE.Mesh(
    new THREE.RingGeometry(WALL.x, TOWN.radius, 48, 1).rotateX(-Math.PI / 2).translate(0, -0.06, 0),
    new THREE.MeshLambertMaterial({ color: 0x6d7d55 }),
  );
  group.add(lawn);

  const [steel, glass] = masts();
  group.add(new THREE.Mesh(steel, new THREE.MeshLambertMaterial({ vertexColors: true })));
  const lamps = new THREE.Mesh(glass, new THREE.MeshBasicMaterial({ toneMapped: false }));
  group.add(lamps);

  return {
    group,
    setLook(look) {
      const l = { ...look, haze: rgb(look.haze), sun: rgb(look.sun) };
      town.paint(paintTown, l);
      trees.paint(paintTrees, l);
      lamps.material.color.setHex(look.lamps);
    },
  };
}
