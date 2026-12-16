// Blacksmith: the shapes and surface tricks that go beyond blocky primitives.
// Bevelled boxes, lathe and extrude solids, boxes with openings cut out, hand-made wobble,
// per-face colour variation and texture coordinates. No rendering here, only geometry.
import * as THREE from '../../vendor/three.module.js';

/** Stable pseudo-random number in 0..1 from a position (to 1 mm), so shared corners move together. */
export function hash3(x, y, z, salt = 0) {
  let h = Math.imul(Math.round(x * 1000), 73856093) ^ Math.imul(Math.round(y * 1000), 19349663) ^ Math.imul(Math.round(z * 1000), 83492791) ^ Math.imul(salt, 2654435761);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
export function hashString(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function geoFromTris(tris, outward) {
  const pos = new Float32Array(tris.length * 9), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Vector3();
  tris.forEach((t, i) => {
    let tri = t;
    e1.subVectors(t[1], t[0]); e2.subVectors(t[2], t[0]); n.crossVectors(e1, e2);
    if (typeof outward === 'function') { c.copy(outward(t)); if (n.dot(c) < 0) tri = [t[0], t[2], t[1]]; }
    tri.forEach((v, j) => v.toArray(pos, i * 9 + j * 3));
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}

/** Box with all 12 edges chamfered by `b`. Catches the light like a hand-planed beam. 44 triangles. */
export function makeChamfer(w, h, d, b = 0.04) {
  const hw = w / 2, hh = h / 2, hd = d / 2;
  b = Math.max(0.001, Math.min(b, hw * 0.95, hh * 0.95, hd * 0.95));
  const S = [-1, 1], tris = [];
  const vx = (sx, sy, sz) => V(sx * hw, sy * (hh - b), sz * (hd - b));
  const vy = (sx, sy, sz) => V(sx * (hw - b), sy * hh, sz * (hd - b));
  const vz = (sx, sy, sz) => V(sx * (hw - b), sy * (hh - b), sz * hd);
  const quad = (a, b2, c, d2) => tris.push([a, b2, c], [a, c, d2]);
  for (const s of S) {
    quad(vx(s, -1, -1), vx(s, 1, -1), vx(s, 1, 1), vx(s, -1, 1));
    quad(vy(-1, s, -1), vy(1, s, -1), vy(1, s, 1), vy(-1, s, 1));
    quad(vz(-1, -1, s), vz(1, -1, s), vz(1, 1, s), vz(-1, 1, s));
    for (const t of S) {
      quad(vx(s, t, -1), vx(s, t, 1), vy(s, t, 1), vy(s, t, -1)); // edges along z
      quad(vx(s, -1, t), vx(s, 1, t), vz(s, 1, t), vz(s, -1, t)); // edges along y
      quad(vy(-1, s, t), vy(1, s, t), vz(1, s, t), vz(-1, s, t)); // edges along x
      for (const u of S) tris.push([vx(s, t, u), vy(s, t, u), vz(s, t, u)]); // corners
    }
  }
  return geoFromTris(tris, (t) => t[0].clone().add(t[1]).add(t[2]).multiplyScalar(1 / 3));
}

/**
 * A box with openings carved out. `cuts` are boxes in the part's own space ({ pos, size }); they may
 * run through the box (a doorway) or stop inside it (a recessed window). Built by slicing the box on
 * every cut boundary and keeping only the faces that show, so the surface stays continuous and the
 * texture does not break at the opening.
 */
export function makeCutBox(w, h, d, cuts = []) {
  const half = [w / 2, h / 2, d / 2];
  const holes = cuts.map((c) => ({ lo: [0, 1, 2].map((a) => c.pos[a] - c.size[a] / 2), hi: [0, 1, 2].map((a) => c.pos[a] + c.size[a] / 2) }));
  const grid = [0, 1, 2].map((a) => {
    const set = new Set([-half[a], half[a]]);
    for (const c of holes) for (const v of [c.lo[a], c.hi[a]]) if (v > -half[a] + 1e-6 && v < half[a] - 1e-6) set.add(Math.round(v * 1e5) / 1e5);
    return [...set].sort((p, q) => p - q);
  });
  const [gx, gy, gz] = grid, nx = gx.length - 1, ny = gy.length - 1, nz = gz.length - 1;
  const filled = new Uint8Array(nx * ny * nz);
  const id = (i, j, k) => (i * ny + j) * nz + k;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const c = [(gx[i] + gx[i + 1]) / 2, (gy[j] + gy[j + 1]) / 2, (gz[k] + gz[k + 1]) / 2];
    filled[id(i, j, k)] = holes.some((H) => c.every((v, a) => v > H.lo[a] && v < H.hi[a])) ? 0 : 1;
  }
  const has = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && filled[id(i, j, k)] === 1;
  const tris = [];
  const quad = (a, b, c, d2, normal) => {
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3().subVectors(b, a), new THREE.Vector3().subVectors(c, a));
    if (n.dot(normal) < 0) { tris.push([a, c, b], [a, d2, c]); } else tris.push([a, b, c], [a, c, d2]);
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    if (!filled[id(i, j, k)]) continue;
    const x0 = gx[i], x1 = gx[i + 1], y0 = gy[j], y1 = gy[j + 1], z0 = gz[k], z1 = gz[k + 1];
    if (!has(i - 1, j, k)) quad(V(x0, y0, z0), V(x0, y1, z0), V(x0, y1, z1), V(x0, y0, z1), V(-1, 0, 0));
    if (!has(i + 1, j, k)) quad(V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1), V(x1, y0, z1), V(1, 0, 0));
    if (!has(i, j - 1, k)) quad(V(x0, y0, z0), V(x1, y0, z0), V(x1, y0, z1), V(x0, y0, z1), V(0, -1, 0));
    if (!has(i, j + 1, k)) quad(V(x0, y1, z0), V(x1, y1, z0), V(x1, y1, z1), V(x0, y1, z1), V(0, 1, 0));
    if (!has(i, j, k - 1)) quad(V(x0, y0, z0), V(x1, y0, z0), V(x1, y1, z0), V(x0, y1, z0), V(0, 0, -1));
    if (!has(i, j, k + 1)) quad(V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1), V(0, 0, 1));
  }
  return geoFromTris(tris);
}

/** Flip triangles if the solid is inside out (negative volume). Needs a closed shape. */
export function ensureOutward(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position.array;
  let vol = 0;
  for (let i = 0; i < p.length; i += 9) {
    vol += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
  }
  if (vol < 0) for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
  return g;
}

/** A solid of revolution: barrels, pots, columns, lantern caps. `profile` is [[radius, y], ...] from bottom to top. */
export function makeLathe(profile, segments = 8) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  if (pts[0].x > 0) pts.unshift(new THREE.Vector2(0, pts[0].y));
  if (pts[pts.length - 1].x > 0) pts.push(new THREE.Vector2(0, pts[pts.length - 1].y));
  return ensureOutward(new THREE.LatheGeometry(pts, segments));
}

/** A flat outline pushed out into a solid: beams, arches, gable boards, brackets. Centred on its depth. */
export function makeExtrude(outline, depth, bevel = 0) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -depth / 2);
  return ensureOutward(g);
}

/** Nudge every corner by up to `amount` metres so edges are no longer machine-straight. */
export function jitter(geo, amount, salt = 0) {
  const p = geo.attributes.position.array;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    p[i] += (hash3(x, y, z, salt + 1) - 0.5) * 2 * amount;
    p[i + 1] += (hash3(x, y, z, salt + 2) - 0.5) * 2 * amount;
    p[i + 2] += (hash3(x, y, z, salt + 3) - 0.5) * 2 * amount;
  }
}

/**
 * Texture coordinates by box projection in the part's own space, in metres: every face is mapped along
 * the axis it faces most, so planks keep their width and stones keep their size however big the part is.
 */
export function assignUV(geo, scale, tile, offset, swap) {
  const p = geo.attributes.position.array, uv = new Float32Array((p.length / 3) * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    a.set(p[i] * scale[0], p[i + 1] * scale[1], p[i + 2] * scale[2]);
    b.set(p[i + 3] * scale[0], p[i + 4] * scale[1], p[i + 5] * scale[2]);
    c.set(p[i + 6] * scale[0], p[i + 7] * scale[1], p[i + 8] * scale[2]);
    n.crossVectors(b.clone().sub(a), c.clone().sub(a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z), axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    [a, b, c].forEach((q, k) => {
      let s = axis === 0 ? q.z : q.x, t = axis === 1 ? q.z : q.y;
      if (swap) [s, t] = [t, s];
      const o = ((i / 3) + k) * 2;
      uv[o] = s / tile[0] + offset[0]; uv[o + 1] = t / tile[1] + offset[1];
    });
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Per-colour-array brightness variation: each triangle gets its own small random shade, like hand-painted facets. */
export function varyColors(geo, base, amount, salt = 0) {
  const p = geo.attributes.position.array, n = p.length / 3, out = new Float32Array(n * 3);
  for (let i = 0; i < p.length; i += 9) {
    const cx = (p[i] + p[i + 3] + p[i + 6]) / 3, cy = (p[i + 1] + p[i + 4] + p[i + 7]) / 3, cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
    const f = amount > 0 ? 1 + (hash3(cx, cy, cz, salt + 7) - 0.5) * 2 * amount : 1;
    for (let k = 0; k < 3; k++) { const o = (i / 3 + k) * 3; out[o] = base.r * f; out[o + 1] = base.g * f; out[o + 2] = base.b * f; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
}
