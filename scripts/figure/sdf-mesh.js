// Signed-distance modelling + naive surface nets. The body is sculpted from a
// few dozen soft-blended primitives instead of loading a model file, so the game
// stays asset-free while muscles, cloth and joints flow into each other.
export function smin(a, b, k) {
  const h = 0.5 + (0.5 * (b - a)) / k;
  if (h <= 0) return b;
  if (h >= 1) return a;
  return b + (a - b) * h - k * h * (1 - h);
}
export const smax = (a, b, k) => -smin(-a, -b, k);

/** Ellipsoid at `c` with radii `r`. */
export function ellipsoid(c, r) {
  const [cx, cy, cz] = c;
  const ix = 1 / r[0];
  const iy = 1 / r[1];
  const iz = 1 / r[2];
  const inside = -Math.min(r[0], r[1], r[2]);
  return (x, y, z) => {
    const px = (x - cx) * ix;
    const py = (y - cy) * iy;
    const pz = (z - cz) * iz;
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    if (k0 < 1e-6) return inside;
    const gx = px * ix;
    const gy = py * iy;
    const gz = pz * iz;
    return (k0 * (k0 - 1)) / Math.sqrt(gx * gx + gy * gy + gz * gz);
  };
}

/**
 * Tapered limb from `a` (radius ra) to `b` (radius rb). `flat` squashes the
 * section along `axis` (0 = x, 2 = z) for forearms, feet and the like.
 */
export function limb(a, b, ra, rb, flat = 1, axis = 2) {
  const [ax, ay, az] = a;
  const bx = b[0] - ax;
  const by = b[1] - ay;
  const bz = b[2] - az;
  const inv = 1 / (bx * bx + by * by + bz * bz);
  const fx = axis === 0 ? 1 / flat : 1;
  const fz = axis === 2 ? 1 / flat : 1;
  const dr = rb - ra;
  return (x, y, z) => {
    const px = x - ax;
    const py = y - ay;
    const pz = z - az;
    let t = (px * bx + py * by + pz * bz) * inv;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = (px - bx * t) * fx;
    const dy = py - by * t;
    const dz = (pz - bz * t) * fz;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - ra - dr * t;
  };
}

/** Soft union of several primitives. */
export function blend(k, prims) {
  return (x, y, z) => {
    let d = prims[0](x, y, z);
    for (let i = 1; i < prims.length; i++) d = smin(d, prims[i](x, y, z), k);
    return d;
  };
}

/**
 * Polygonise f = 0 inside the box [lo, hi] with the given cell size.
 * Returns flat position / normal arrays and a triangle index.
 */
export function surfaceNets(f, lo, hi, cell) {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1;
  const ny = Math.ceil((hi[1] - lo[1]) / cell) + 1;
  const nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const at = (i, j, k) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz);
  // coarse pass: blocks far from the surface are filled without sampling them
  const B = 4;
  const far = B * cell * 1.75;
  for (let k0 = 0; k0 < nz; k0 += B) {
    for (let j0 = 0; j0 < ny; j0 += B) {
      for (let i0 = 0; i0 < nx; i0 += B) {
        const h = ((B - 1) * cell) / 2;
        const d = f(lo[0] + i0 * cell + h, lo[1] + j0 * cell + h, lo[2] + k0 * cell + h);
        const skip = Math.abs(d) > far;
        for (let k = k0; k < Math.min(nz, k0 + B); k++) {
          for (let j = j0; j < Math.min(ny, j0 + B); j++) {
            for (let i = i0; i < Math.min(nx, i0 + B); i++) {
              field[at(i, j, k)] = skip
                ? d : f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
            }
          }
        }
      }
    }
  }

  const pos = [];
  const index = [];
  const vert = new Int32Array(nx * ny * nz).fill(-1);
  const corner = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          corner[c] = field[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
          if (corner[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0; let sy = 0; let sz = 0; let n = 0;
        for (let c = 0; c < 8; c++) {
          for (let b = 1; b < 8; b <<= 1) {
            const e = c | b;
            if (e === c || (corner[c] < 0) === (corner[e] < 0)) continue;
            const t = corner[c] / (corner[c] - corner[e]);
            sx += (c & 1) + (b === 1 ? t : 0);
            sy += ((c >> 1) & 1) + (b === 2 ? t : 0);
            sz += (c >> 2) + (b === 4 ? t : 0);
            n++;
          }
        }
        vert[at(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + sx / n) * cell, lo[1] + (j + sy / n) * cell, lo[2] + (k + sz / n) * cell);
      }
    }
  }
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const s = field[at(i, j, k)] < 0;
        if (s !== field[at(i + 1, j, k)] < 0) {
          quad(vert[at(i, j - 1, k - 1)], vert[at(i, j, k - 1)], vert[at(i, j, k)], vert[at(i, j - 1, k)], !s);
        }
        if (s !== field[at(i, j + 1, k)] < 0) {
          quad(vert[at(i - 1, j, k - 1)], vert[at(i - 1, j, k)], vert[at(i, j, k)], vert[at(i, j, k - 1)], !s);
        }
        if (s !== field[at(i, j, k + 1)] < 0) {
          quad(vert[at(i - 1, j - 1, k)], vert[at(i, j - 1, k)], vert[at(i, j, k)], vert[at(i - 1, j, k)], !s);
        }
      }
    }
  }

  const nrm = new Array(pos.length);
  const e = cell * 0.4;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i]; const y = pos[i + 1]; const z = pos[i + 2];
    const gx = f(x + e, y, z) - f(x - e, y, z);
    const gy = f(x, y + e, z) - f(x, y - e, z);
    const gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    nrm[i] = gx / l; nrm[i + 1] = gy / l; nrm[i + 2] = gz / l;
  }
  return { pos, nrm, index };
}
