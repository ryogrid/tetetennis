// Racket model, built to the measurements of a 100 sq in all-round frame: 0.687 m
// long, 645 cm2 of strings (16 x 19), a beam of 23 to 26 mm, an open throat and a
// 111 mm (size 3) octagonal grip. The colours are a glossy blue with black
// guards; there is no maker's mark on it.
//
// Its own frame: +y butt -> tip, the string bed in the plane z = 0, origin in the
// middle of the grip. Free of Three.js, like the rest of the player model.
import {
  add, addScaled, clamp, cross, dot, lerp, norm, scale, smooth, sub,
} from '../../src/entities/player/vec.js';
import { RACKET } from '../../src/entities/player/metrics.js';

const srgb = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [16, 8, 0].map((s) => srgb(((hex >> s) & 255) / 255));
const tint = (c, s) => c.map((v) => v * s);

const BLUE = rgb(0x0d74e0);
const SKY = rgb(0x6cc4fa); // lighter flash on the shoulders
const WHITE = rgb(0xf2f5f8);
const BLACK = rgb(0x14171c); // bumper, grommet strips, collar
const WRAP = rgb(0x2b2e34);
const STRING = rgb(0xeceadb);

const { butt, gripEnd, headY, headHalfLen, headHalfWidth } = RACKET;
const RIM = 0.0055; // half the width of the frame, seen from the front
const JOIN = -0.84; // (rad) where the throat's arms leave the head
const Z = [0, 0, 1];

/** Point `a` radians round the head, `out` metres outside the string bed. */
function head(a, out = RIM) {
  // a touch squarer than an ellipse, and widest just above the middle
  const sq = 1 + 0.022 * Math.sin(2 * a) ** 2;
  return [
    Math.cos(a) * (headHalfWidth + out) * sq * (1 + 0.02 * Math.sin(a)),
    headY + Math.sin(a) * (headHalfLen + out) * sq, 0,
  ];
}

class Shell {
  constructor() { this.position = []; this.normal = []; this.color = []; this.index = []; }

  vertex(p, n, c) {
    this.position.push(...p); this.normal.push(...n); this.color.push(...c);
    return this.position.length / 3 - 1;
  }

  /**
   * Skin a row of rings (all with the same number of points, going round).
   * `color(i, j)` is asked per ring and strip, so colours meet at a clean edge.
   * `faceted` keeps the edges between strips sharp.
   */
  loft(rings, color, { closed = false, faceted = false } = {}) {
    const n = rings.length;
    const m = rings[0].length;
    const at = (i, j) => rings[closed ? (i + n) % n : clamp(i, 0, n - 1)][(j + m) % m];
    const mid = scale(rings[0].reduce(add), 1 / m);
    const facing = (i, j, j0, j1) => cross(sub(at(i + 1, j), at(i - 1, j)), sub(at(i, j1), at(i, j0)));
    const turn = dot(facing(0, 0, -1, 1), sub(at(0, 0), mid)) > 0 ? 1 : -1;
    for (let j = 0; j < m; j++) {
      const base = this.position.length / 3;
      for (let i = 0; i < n; i++) {
        const c = color(i, j);
        for (const e of [0, 1]) {
          const nn = faceted ? facing(i, j + e, j, j + 1) : facing(i, j + e, j + e - 1, j + e + 1);
          this.vertex(at(i, j + e), scale(norm(nn), turn), c);
        }
      }
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const a = base + i * 2;
        const b = base + ((i + 1) % n) * 2;
        if (turn > 0) this.index.push(a, b, a + 1, a + 1, b, b + 1);
        else this.index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  /** Close the end of a loft with a flat disc facing `dir`. */
  cap(ring, dir, c) {
    const mid = this.vertex(scale(ring.reduce(add), 1 / ring.length), dir, c);
    const rim = ring.map((p) => this.vertex(p, dir, c));
    ring.forEach((p, j) => {
      const q = (j + 1) % ring.length;
      const out = dot(cross(sub(p, this.at(mid)), sub(ring[q], this.at(mid))), dir) > 0;
      if (out) this.index.push(mid, rim[j], rim[q]); else this.index.push(mid, rim[q], rim[j]);
    });
  }

  at(i) { return this.position.slice(i * 3, i * 3 + 3); }
}

const SIDES = 12;
/** Rounded box section round `p`: `out` across the frame, z through the beam. */
function section(p, out, ru, rz, guard = 0) {
  const ring = [];
  for (let j = 0; j < SIDES; j++) {
    const f = ((j + 0.5) / SIDES) * Math.PI * 2;
    const c = Math.cos(f);
    const s = Math.sin(f);
    const u = Math.sign(c) * Math.abs(c) ** 0.75 * ru + (c > 0.6 ? guard : 0);
    ring.push(add(addScaled(p, out, u), [0, 0, Math.sign(s) * Math.abs(s) ** 0.85 * rz]));
  }
  return ring;
}
// which way a strip of a section looks: outwards, inwards, or to a string face
const strip = (j) => {
  const c = Math.cos(((j + 1) / SIDES) * Math.PI * 2);
  return c > 0.6 ? 'out' : c < -0.6 ? 'in' : 'face';
};

/** The painted parts: head, throat and bridge. */
function frame(s) {
  // one tube, as in the mould: up one arm of the throat, round the head, down the other
  const foot = [0.0082, gripEnd - 0.01, 0];
  const join = head(JOIN);
  const along = norm(sub(head(JOIN + 0.01), head(JOIN - 0.01)));
  const pull = 0.2;
  const path = [];
  const ARM = 10;
  for (let i = 0; i < ARM; i++) {
    const t = i / ARM;
    const h = [2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, 3 * t ** 2 - 2 * t ** 3, t ** 3 - t ** 2];
    let p = scale(foot, h[0]);
    p = addScaled(p, [0.1, 1, 0], h[1] * pull);
    p = addScaled(p, join, h[2]);
    path.push({ p: addScaled(p, along, h[3] * pull), arm: 1 - t, a: JOIN });
  }
  const ROUND = 60;
  for (let i = 0; i <= ROUND; i++) {
    const a = lerp(JOIN, Math.PI - JOIN, i / ROUND);
    path.push({ p: head(a), arm: 0, a });
  }
  for (let i = ARM - 1; i >= 0; i--) {
    path.push({ p: [-path[i].p[0], path[i].p[1], 0], arm: path[i].arm, a: Math.PI - JOIN });
  }
  const last = path.length - 1;
  const guarded = (o) => smooth(0.42, 0.5, Math.sin(o.a)) * (1 - o.arm);
  s.loft(path.map((o, i) => {
    const t = norm(sub(path[Math.min(last, i + 1)].p, path[Math.max(0, i - 1)].p));
    const out = cross(t, Z);
    // the beam is deepest at the shoulders, 26 mm, and 23 at the tip and handle
    const deep = o.arm > 0 ? smooth(1, 0.3, o.arm) : 1 - smooth(0.1, 1, Math.sin(o.a));
    return section(o.p, out, lerp(RIM, 0.0068, smooth(0, 0.5, o.arm)), lerp(0.0115, 0.013, deep), 0.0016 * guarded(o));
  }), (i, j) => {
    const o = path[i];
    const side = strip(j);
    if (side === 'in') return o.arm > 0 ? tint(BLUE, 0.5) : BLACK; // grommet strip
    if (side === 'out' && guarded(o) > 0.5) return BLACK; // bumper
    if (o.arm > 0.8) return BLACK;
    if (o.arm > 0.74) return WHITE;
    // a light flash with a white edge where the head meets the throat
    const y = Math.sin(o.a);
    if (side === 'face' && o.arm === 0) {
      if (y > -0.42 && y < -0.05) return SKY;
      if (y >= -0.05 && y < 0.02) return WHITE;
    }
    return BLUE;
  });
  // the bridge under the strings closes the head
  const bridge = [];
  for (let i = 0; i <= 10; i++) {
    const a = lerp(Math.PI - JOIN, Math.PI * 2 + JOIN, i / 10);
    const p = head(a, RIM * 0.8);
    bridge.push(section(p, norm(sub(head(a, 0.02), head(a, 0))), 0.0048, 0.0098));
  }
  s.loft(bridge, (i, j) => (strip(j) === 'in' ? BLACK : BLUE));
}

/** Butt cap, wrapped octagonal grip and the collar at its top. */
function handle(s) {
  // half sizes: the flats that look at the strings' faces are the wide ones
  const HX = 0.0166;
  const HZ = 0.0146;
  const CUT = 0.0068;
  const corners = [
    [HX, HZ - CUT], [HX - CUT, HZ], [CUT - HX, HZ], [-HX, HZ - CUT],
    [-HX, CUT - HZ], [CUT - HX, -HZ], [HX - CUT, -HZ], [HX, CUT - HZ],
  ];
  const PITCH = 0.027; // the tape goes round once in this much of the handle
  const top = gripEnd - 0.012;
  const ring = (y, grow) => corners.map(([x, z]) => [x * grow, y, z * grow]);
  const rings = [];
  const seam = [];
  const STEP = 0.0042;
  const n = Math.round((top - butt) / STEP);
  for (let i = 0; i <= n; i++) {
    const y = lerp(butt, top, i / n);
    const flare = 1 + 0.2 * smooth(butt + 0.022, butt + 0.004, y);
    const turnAt = (j) => {
      const u = (y - butt) / PITCH + j / 8;
      return u - Math.floor(u);
    };
    seam.push(corners.map((c, j) => turnAt(j + 0.5) < 0.14 && y > butt + 0.016));
    rings.push(corners.map(([x, z], j) => {
      const g = flare * (turnAt(j) < 0.14 && y > butt + 0.016 ? 0.955 : 1);
      return [x * g, y, z * g];
    }));
  }
  s.loft(rings, (i, j) => {
    if (rings[i][0][1] < butt + 0.014) return BLACK; // the cap's own rim
    return seam[i][j] ? tint(WRAP, 0.45) : WRAP;
  }, { faceted: true });
  s.cap(rings[0], [0, -1, 0], BLACK);
  const badge = ring(butt - 0.0006, 0.72);
  s.cap(badge, [0, -1, 0], BLUE);
  // rubber collar over the end of the tape
  const collar = [[top - 0.006, 1.03], [top - 0.004, 1.1], [top + 0.004, 1.08], [top + 0.012, 0.86]];
  s.loft(collar.map(([y, g]) => ring(y, g)), () => BLACK, { faceted: true });
  s.cap(ring(top + 0.012, 0.86), [0, 1, 0], BLACK);
}

/** 16 mains and 19 crosses, denser in the middle. */
function strings(s) {
  const HALF = 0.00085; // a little over the real 1.3 mm, or it would not show
  const inside = (t, from, to, half) => lerp(from, to, (t + 1) / 2) * (0.82 + 0.18 * t * t) * half;
  const xs = Array.from({ length: 16 }, (_, i) => inside(lerp(-1, 1, i / 15), -0.94, 0.94, headHalfWidth));
  const ys = Array.from({ length: 19 }, (_, i) => headY + inside(lerp(-1, 1, i / 18), -0.95, 0.95, headHalfLen));
  // ends of the string at x (or y): where it goes into the frame
  const reach = (v, across) => {
    let lo = 0;
    let hi = Math.PI / 2;
    for (let k = 0; k < 20; k++) {
      const a = (lo + hi) / 2;
      const p = head(across ? Math.sign(v - headY || 1) * a : a, RIM * 0.4);
      const past = across ? Math.abs(p[1] - headY) > Math.abs(v - headY) : p[0] < Math.abs(v);
      if (past) hi = a; else lo = a;
    }
    const a = (lo + hi) / 2;
    return across ? head(Math.sign(v - headY || 1) * a, RIM * 0.4)[0] : head(a, RIM * 0.4)[1] - headY;
  };
  const ribbon = (from, to) => {
    const sideways = scale(norm(cross(sub(to, from), Z)), HALF);
    for (const f of [1, -1]) {
      const lift = [0, 0, f * 0.0005];
      const [a, b, c, d] = [
        add(from, sideways), sub(from, sideways), add(to, sideways), sub(to, sideways),
      ].map((p) => s.vertex(add(p, lift), [0, 0, f], STRING));
      if (f > 0) s.index.push(a, c, b, b, c, d); else s.index.push(a, b, c, b, d, c);
    }
  };
  for (const x of xs) {
    const h = reach(x, false);
    ribbon([x, headY - h, 0], [x, headY + h, 0]);
  }
  for (const y of ys) {
    const h = reach(y, true);
    ribbon([-h, y, 0], [h, y, 0]);
  }
}

/** { matte, gloss }: two shells, so that only the paint shines. */
export function buildRacket() {
  const matte = new Shell();
  handle(matte);
  strings(matte);
  const gloss = new Shell();
  frame(gloss);
  return { matte, gloss };
}
