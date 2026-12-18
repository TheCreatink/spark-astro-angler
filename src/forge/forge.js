// The Forge: turns primitive-model JSON (see docs/MODEL-FORMAT.md) into flat-shaded meshes,
// and checks models for mistakes (unknown shapes, bad colours, floating parts).
import * as THREE from '../../vendor/three.module.js';
import { makeChamfer, makeCutBox, makeLathe, makeExtrude, jitter, assignUV, varyColors, hashString, hash3 } from './smith.js';
import { makeTexture } from './textures.js';
import { checkImport, loadImported, placeImported } from './imported.js';

// ---------------------------------------------------------------- shapes

function makeWedge(w, h, d) {
  // Triangular prism: triangle in XY (ridge along Z), extruded along Z. Good for roofs and ramps.
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const A = [-hw, -hh], B = [hw, -hh], C = [0, hh];
  const P = (p, z) => new THREE.Vector3(p[0], p[1], z);
  const tris = [
    [P(A, hd), P(B, hd), P(C, hd)], // front cap
    [P(A, -hd), P(B, -hd), P(C, -hd)], // back cap
    [P(A, hd), P(A, -hd), P(B, hd)], [P(B, hd), P(A, -hd), P(B, -hd)], // bottom
    [P(A, hd), P(C, hd), P(A, -hd)], [P(C, hd), P(C, -hd), P(A, -hd)], // left slope
    [P(B, hd), P(B, -hd), P(C, hd)], [P(C, hd), P(B, -hd), P(C, -hd)], // right slope
  ];
  const pos = new Float32Array(tris.length * 9);
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Vector3();
  tris.forEach((t, i) => {
    // The prism is convex around the origin, so orient every face away from it.
    e1.subVectors(t[1], t[0]); e2.subVectors(t[2], t[0]); n.crossVectors(e1, e2);
    c.copy(t[0]).add(t[1]).add(t[2]).multiplyScalar(1 / 3);
    const ordered = n.dot(c) < 0 ? [t[0], t[2], t[1]] : t;
    ordered.forEach((v, j) => v.toArray(pos, i * 9 + j * 3));
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}

/** Every shape the forge knows. `min` is how many numbers `size` needs; `need` names an extra field the part must have. See docs/MODEL-FORMAT.md. */
export const SHAPES = {
  box: { min: 3, make: (s, p) => (p?.cuts?.length ? makeCutBox(s[0], s[1], s[2], p.cuts) : new THREE.BoxGeometry(s[0], s[1], s[2], s[3] ?? 1, s[4] ?? 1, s[5] ?? 1)) },
  chamfer: { min: 3, make: (s) => makeChamfer(s[0], s[1], s[2], s[3] ?? 0.04) },
  lathe: { min: 0, need: 'profile', make: (s, p) => makeLathe(p.profile, s[0] ?? 8) },
  extrude: { min: 1, need: 'outline', make: (s, p) => makeExtrude(p.outline, s[0], s[1] ?? 0) },
  sphere: { min: 1, make: (s) => new THREE.SphereGeometry(s[0], s[1] ?? 8, s[2] ?? 6) },
  cylinder: { min: 3, make: (s) => new THREE.CylinderGeometry(s[0], s[1], s[2], s[3] ?? 8) },
  cone: { min: 2, make: (s) => new THREE.ConeGeometry(s[0], s[1], s[2] ?? 8) },
  pyramid: { min: 2, make: (s) => { const g = new THREE.ConeGeometry(s[0] / Math.SQRT2, s[1], 4); g.rotateY(Math.PI / 4); return g; } },
  icosahedron: { min: 1, make: (s) => new THREE.IcosahedronGeometry(s[0], s[1] ?? 0) },
  torus: { min: 2, make: (s) => new THREE.TorusGeometry(s[0], s[1], s[2] ?? 6, s[3] ?? 12) },
  capsule: { min: 2, make: (s) => new THREE.CapsuleGeometry(s[0], s[1], s[2] ?? 3, s[3] ?? 8) },
  wedge: { min: 3, make: (s) => makeWedge(s[0], s[1], s[2]) },
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const isVec = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
const isNum = (a) => Number.isFinite(a);

export function resolveColor(value, palette) {
  return new THREE.Color(palette[value] ?? value);
}

// ---------------------------------------------------------------- baking

function flipWinding(geo) {
  // Swap the 2nd and 3rd vertex of every triangle in every attribute, so colours and texture coordinates stay with their corners.
  for (const attr of Object.values(geo.attributes)) {
    const a = attr.array, n = attr.itemSize;
    for (let i = 0; i < a.length; i += n * 3) for (let k = 0; k < n; k++) { const t = a[i + n + k]; a[i + n + k] = a[i + 2 * n + k]; a[i + 2 * n + k] = t; }
  }
}

function bakeLeaf(part, matrix, color, matDef, id) {
  let geo = SHAPES[part.shape].make(part.size ?? [], part);
  if (geo.index) geo = geo.toNonIndexed();
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const salt = hashString(id), sc = Array.isArray(part.scale) ? part.scale : [part.scale ?? 1, part.scale ?? 1, part.scale ?? 1];
  // Texture coordinates in the part's own space, offset per part so repeated parts do not all match.
  assignUV(geo, sc, matDef?.tile ?? [1, 1], [hash3(salt, 1, 2), hash3(salt, 3, 4)], !!part.texRot);
  if (part.jitter) jitter(geo, part.jitter, salt);
  varyColors(geo, color, part.vary ?? matDef?.vary ?? 0, salt);
  geo.applyMatrix4(matrix);
  if (matrix.determinant() < 0) flipWinding(geo); // a mirrored part would otherwise render inside out
  geo.computeVertexNormals(); // non-indexed, so the normals are flat
  geo.computeBoundingBox();
  return geo;
}

function localMatrix(part) {
  const s = part.scale;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...(part.pos ?? [0, 0, 0])),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...(part.rot ?? [0, 0, 0]))),
    Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s ?? 1, s ?? 1, s ?? 1),
  );
}

/** Mirror spec like "x" or "xz" into the sign flips to apply (always includes the original). */
function mirrorVariants(spec) {
  let out = [[1, 1, 1]];
  for (const ch of new Set(String(spec ?? ''))) {
    const axis = 'xyz'.indexOf(ch);
    if (axis < 0) continue;
    out = out.flatMap((s) => { const f = [...s]; f[axis] = -1; return [s, f]; });
  }
  return out;
}

/**
 * Walk a model definition and bake every primitive into world-space geometry.
 * Returns { leaves, issues, stats }. Never throws on bad data: problems go in `issues`
 * so the bench can still show whatever did build.
 */
export function flattenModel(def, palette, resolve = () => undefined, materials, importInfo) {
  const leaves = [], issues = [], colliders = [], lights = [], floors = [];
  const note = (level, path, msg) => issues.push({ level, path, msg });
  if (def?.import) { // an imported glTF (imported.js): no parts, but colliders, floors and lights work as usual
    addExtras(def, new THREE.Matrix4());
    const stats = checkImport(def, importInfo, note) ?? { triangles: 0, parts: 0, size: [0, 0, 0], min: [0, 0, 0], max: [0, 0, 0], groups: 0 };
    return { leaves, issues, stats, colliders, lights, floors };
  }
  if (!def || !Array.isArray(def.parts)) {
    note('error', 'model', 'The model needs a "parts" list.');
    return { leaves, issues, stats: measure(leaves, def, issues), colliders, lights, floors };
  }

  // Collision circles and lights travel with the model, so a scene built from other models gets theirs too.
  function addExtras(d, M) {
    const k = M.getMaxScaleOnAxis();
    for (const c of d.colliders ?? []) {
      if (!isVec(c?.pos, 2) || !isNum(c.radius)) { note('warn', 'colliders', 'Each collider needs "pos": [x, z] and "radius".'); continue; }
      const p = new THREE.Vector3(c.pos[0], 0, c.pos[1]).applyMatrix4(M);
      colliders.push({ x: p.x, z: p.z, r: c.radius * k, ...(isNum(c.height) ? { h: c.height * k } : {}) });
    }
    // Walkable surfaces: flat floors, or ramps (y at the -z end, y1 at the +z end). Y rotation and uniform scale only.
    for (const f of d.floors ?? []) {
      if (!isVec(f?.pos, 2) || !isVec(f.size, 2) || !isNum(f.y)) { note('warn', 'floors', 'Each floor needs "pos": [x, z], "size": [width, depth] and "y".'); continue; }
      const p0 = new THREE.Vector3(f.pos[0], f.y, f.pos[1]).applyMatrix4(M), p1 = new THREE.Vector3(f.pos[0], f.y1 ?? f.y, f.pos[1]).applyMatrix4(M), e = M.elements;
      floors.push({ x: p0.x, z: p0.z, rot: Math.atan2(e[8], e[0]), hw: (f.size[0] * k) / 2, hd: (f.size[1] * k) / 2, y0: p0.y, y1: p1.y });
    }
    for (const l of d.lights ?? []) {
      if (!isVec(l?.pos, 3)) { note('warn', 'lights', 'Each light needs "pos": [x, y, z].'); continue; }
      const p = new THREE.Vector3(...l.pos).applyMatrix4(M);
      lights.push({ pos: p.toArray(), color: l.color ?? 'ember', intensity: l.intensity ?? 6, distance: (l.distance ?? 12) * k, flicker: l.flicker ?? 0.15 });
    }
  }
  addExtras(def, new THREE.Matrix4());

  const walk = (parts, parentM, path, depth, inherit, stack) => {
    parts.forEach((part, idx) => {
      const id = `${path}${part.id ?? (part.shape ?? (part.use ? 'use:' + part.use : 'group')) + '-' + idx}`;
      if (!part || typeof part !== 'object') return note('error', id, 'Each part must be an object.');
      const kinds = ['shape', 'use', 'children'].filter((k) => part[k] !== undefined);
      if (kinds.length !== 1) return note('error', id, `A part needs exactly one of "shape", "use" or "children" (found ${kinds.length ? kinds.join(' and ') : 'none'}).`);
      for (const [k, n] of [['pos', 3], ['rot', 3]]) if (part[k] !== undefined && !isVec(part[k], n)) return note('error', id, `"${k}" must be [x, y, z] numbers.`);
      if (part.scale !== undefined && !isNum(part.scale) && !isVec(part.scale, 3)) return note('error', id, '"scale" must be a number or [x, y, z].');

      const color = part.color ?? inherit.color;
      const emissive = part.emissive ?? inherit.emissive;
      const matName = part.mat ?? inherit.mat;
      if (matName !== undefined && materials && !(matName in materials)) return note('error', id, `Unknown material "${matName}". Known: ${Object.keys(materials).filter((k) => !k.startsWith('_')).join(', ') || 'none'}.`);
      if (part.shape !== undefined) {
        const shape = SHAPES[part.shape];
        if (!shape) return note('error', id, `Unknown shape "${part.shape}". Use one of: ${Object.keys(SHAPES).join(', ')}.`);
        if (shape.min > 0 && (!Array.isArray(part.size) || part.size.length < shape.min || !part.size.every(isNum))) return note('error', id, `"${part.shape}" needs "size" with at least ${shape.min} numbers.`);
        if (shape.min === 0 && part.size !== undefined && !(Array.isArray(part.size) && part.size.every(isNum))) return note('error', id, '"size" must be a list of numbers.');
        if (shape.need && !(Array.isArray(part[shape.need]) && part[shape.need].length >= 3 && part[shape.need].every((q) => isVec(q, 2)))) return note('error', id, `"${part.shape}" needs "${shape.need}": a list of at least three [x, y] points.`);
        if (part.cuts !== undefined) {
          if (part.shape !== 'box') return note('error', id, '"cuts" only works on a box.');
          if (!Array.isArray(part.cuts) || part.cuts.some((c) => !isVec(c?.pos, 3) || !isVec(c?.size, 3))) return note('error', id, 'Each cut needs "pos": [x, y, z] and "size": [w, h, d], in the box\'s own space.');
        }
        for (const k of ['jitter', 'vary']) if (part[k] !== undefined && !(isNum(part[k]) && part[k] >= 0)) return note('error', id, `"${k}" must be a number of 0 or more.`);
        if (part.shape === 'box' && part.size.some((v) => v <= 0)) note('warn', id, 'A box dimension is zero or negative.');
        if (color === undefined) note('warn', id, 'No colour set; using light grey.');
      }
      if (color !== undefined && !(color in palette) && !HEX.test(color)) return note('error', id, `Colour "${color}" is neither a palette name nor a #hex value.`);

      let repeat = { count: 1, offset: [0, 0, 0], rotate: [0, 0, 0] };
      if (part.repeat !== undefined) {
        const r = part.repeat;
        if (!r || !Number.isInteger(r.count) || r.count < 1 || r.count > 200) return note('error', id, '"repeat.count" must be a whole number from 1 to 200.');
        for (const k of ['offset', 'rotate']) if (r[k] !== undefined && !isVec(r[k], 3)) return note('error', id, `"repeat.${k}" must be [x, y, z] numbers.`);
        repeat = { count: r.count, offset: r.offset ?? [0, 0, 0], rotate: r.rotate ?? [0, 0, 0] };
      }
      if (part.mirror !== undefined && !/^[xyz]{1,3}$/.test(part.mirror)) return note('error', id, '"mirror" must be letters x, y and/or z, for example "x" or "xz".');

      const local = localMatrix(part);
      for (let i = 0; i < repeat.count; i++) {
        const step = new THREE.Matrix4().compose(
          new THREE.Vector3(...repeat.offset).multiplyScalar(i),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(repeat.rotate[0] * i, repeat.rotate[1] * i, repeat.rotate[2] * i)),
          new THREE.Vector3(1, 1, 1),
        );
        const base = step.clone().multiply(local);
        const at = new THREE.Vector3().setFromMatrixPosition(base).toArray();
        for (const signs of mirrorVariants(part.mirror)) {
          // A part sitting on a mirror plane would just be duplicated in place.
          if (signs.some((s, a) => s < 0 && Math.abs(at[a]) < 1e-6)) continue;
          const V = new THREE.Matrix4().makeScale(...signs).multiply(base);
          const world = parentM.clone().multiply(V);
          const suffix = (repeat.count > 1 ? `#${i + 1}` : '') + (signs.some((s) => s < 0) ? `(${signs.map((s, a) => (s < 0 ? 'xyz'[a] : '')).join('')})` : '');
          if (part.shape !== undefined) {
            const geo = bakeLeaf(part, world, resolveColor(color ?? '#cccccc', palette), matName && materials ? materials[matName] : undefined, id + suffix);
            leaves.push({ id: id + suffix, geo, box: geo.boundingBox.clone(), emissive: !!emissive, mat: matName });
          } else if (part.children !== undefined) {
            if (!Array.isArray(part.children)) return note('error', id, '"children" must be a list of parts.');
            if (depth > 8) return note('error', id, 'Groups are nested too deeply.');
            walk(part.children, world, id + suffix + '/', depth + 1, { color, emissive, mat: matName }, stack);
          } else {
            const sub = resolve(part.use);
            if (!sub) return note('error', id, `No model called "${part.use}" in the armoury.`);
            if (stack.includes(part.use) || depth > 8) return note('error', id, `"${part.use}" ends up including itself.`);
            addExtras(sub, world);
            walk(sub.parts ?? [], world, id + suffix + '/', depth + 1, { color, emissive, mat: matName }, [...stack, part.use]);
          }
        }
      }
    });
  };

  walk(def.parts, new THREE.Matrix4(), '', 0, {}, [def.name ?? '']);
  const stats = measure(leaves, def, issues);
  if (def.grime) applyGrime(leaves, def.grime, issues);
  return { leaves, issues, stats, colliders, lights, floors };
}

/**
 * Z-fighting finder. Two faces that face the same way, lie in the same plane (within 2 mm) and overlap
 * will flicker against each other. Returns [{ a, b, area }] for part pairs that do this.
 */
export function findCoplanar(leaves, tol = 0.002, minArea = 1e-4) {
  const tris = [];
  leaves.forEach((leaf, li) => {
    const p = leaf.geo.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) {
      const A = new THREE.Vector3(p[i], p[i + 1], p[i + 2]), B = new THREE.Vector3(p[i + 3], p[i + 4], p[i + 5]), C = new THREE.Vector3(p[i + 6], p[i + 7], p[i + 8]);
      const n = new THREE.Vector3().crossVectors(B.clone().sub(A), C.clone().sub(A));
      if (n.length() < 1e-9) continue;
      n.normalize();
      // 2D basis in the plane
      const u = Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0).cross(n).normalize() : new THREE.Vector3(0, 1, 0).cross(n).normalize();
      const v = new THREE.Vector3().crossVectors(n, u);
      const pts = [A, B, C].map((q) => [q.dot(u), q.dot(v)]);
      // Faces lying on the ground pointing down are never seen, so they cannot flicker visibly.
      if (n.y < -0.99 && A.y < 0.005) continue;
      tris.push({ li, n, d: n.dot(A), pts, key: [Math.round(n.x * 50), Math.round(n.y * 50), Math.round(n.z * 50)].join(',') });
    }
  });
  // Two overlapping faces of the same colour look identical, so only different colours show a flicker.
  const col = leaves.map((l) => { const c = l.geo.attributes.color?.array; return c ? [c[0], c[1], c[2]] : [0, 0, 0]; });
  const sameColour = (a, b) => Math.abs(col[a][0] - col[b][0]) + Math.abs(col[a][1] - col[b][1]) + Math.abs(col[a][2] - col[b][2]) < 0.01 && !!leaves[a].emissive === !!leaves[b].emissive;
  const byKey = new Map();
  for (const t of tris) { if (!byKey.has(t.key)) byKey.set(t.key, []); byKey.get(t.key).push(t); }
  const found = new Map();
  const overlap = (P, Q) => {
    // strict SAT: triangles overlap in area only if no edge normal separates them
    for (const T of [P, Q]) for (let i = 0; i < 3; i++) {
      const a = T[i], b = T[(i + 1) % 3], ax = -(b[1] - a[1]), ay = b[0] - a[0];
      const proj = (X) => X.map((q) => q[0] * ax + q[1] * ay);
      const p1 = proj(P), p2 = proj(Q), e = 1e-6 * Math.hypot(ax, ay);
      if (Math.max(...p1) <= Math.min(...p2) + e || Math.max(...p2) <= Math.min(...p1) + e) return false;
    }
    return true;
  };
  const bboxArea = (P, Q) => {
    const lo = (T, k) => Math.min(...T.map((q) => q[k])), hi = (T, k) => Math.max(...T.map((q) => q[k]));
    return Math.max(0, Math.min(hi(P, 0), hi(Q, 0)) - Math.max(lo(P, 0), lo(Q, 0))) * Math.max(0, Math.min(hi(P, 1), hi(Q, 1)) - Math.max(lo(P, 1), lo(Q, 1)));
  };
  for (const group of byKey.values()) {
    group.sort((a, b) => a.d - b.d);
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length && group[j].d - group[i].d <= tol; j++) {
      const a = group[i], b = group[j];
      if (a.li === b.li || sameColour(a.li, b.li)) continue;
      if (a.n.dot(b.n) < 0.99) continue;
      const area = bboxArea(a.pts, b.pts);
      if (area < minArea || !overlap(a.pts, b.pts)) continue;
      const k = a.li < b.li ? a.li + ':' + b.li : b.li + ':' + a.li;
      found.set(k, (found.get(k) ?? 0) + area);
    }
  }
  return [...found].map(([k, area]) => { const [x, y] = k.split(':').map(Number); return { a: leaves[x].id, b: leaves[y].id, area }; }).sort((p, q) => q.area - p.area);
}

/** Darken the lowest part of the model, as if mud and damp have crept up it: { height, amount }. */
function applyGrime(leaves, g, issues) {
  if (!isNum(g?.height) || g.height <= 0 || !isNum(g.amount)) return issues.push({ level: 'warn', path: 'grime', msg: '"grime" needs "height" (metres) and "amount" (0 to 1).' });
  for (const l of leaves) {
    if (l.emissive) continue;
    const p = l.geo.attributes.position.array, c = l.geo.attributes.color.array;
    for (let i = 0; i < p.length / 3; i++) {
      const t = Math.max(0, 1 - p[i * 3 + 1] / g.height), f = 1 - g.amount * t * t * (3 - 2 * t);
      c[i * 3] *= f; c[i * 3 + 1] *= f; c[i * 3 + 2] *= f;
    }
  }
}

/** Bounds, triangle count and a connectedness check, with advice added to `issues`. */
function measure(leaves, def, issues) {
  const box = new THREE.Box3();
  let triangles = 0;
  for (const l of leaves) { box.union(l.box); triangles += l.geo.attributes.position.count / 3; }
  const size = leaves.length ? box.getSize(new THREE.Vector3()) : new THREE.Vector3();
  const stats = {
    parts: leaves.length,
    triangles,
    min: leaves.length ? box.min.toArray() : [0, 0, 0],
    max: leaves.length ? box.max.toArray() : [0, 0, 0],
    size: size.toArray(),
    groups: leaves.length ? 1 : 0,
  };
  if (!leaves.length) return stats;

  // Connectedness: parts whose boxes touch (within 2 cm) belong together.
  const tol = 0.02, parent = leaves.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const boxes = leaves.map((l) => l.box.clone().expandByScalar(tol));
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) if (boxes[i].intersectsBox(boxes[j])) parent[find(i)] = find(j);
  const comps = new Map();
  leaves.forEach((l, i) => { const r = find(i); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(l.id); });
  stats.groups = comps.size;
  const isScene = (def?.tags ?? []).includes('scene');
  if (comps.size > 1 && !isScene) {
    const sorted = [...comps.values()].sort((a, b) => b.length - a.length);
    const show = sorted.slice(0, 4).map((g) => '[' + g.slice(0, 3).join(', ') + (g.length > 3 ? `, +${g.length - 3} more` : '') + ']');
    issues.push({ level: 'warn', path: 'model', msg: `${comps.size} separate pieces that do not touch: ${show.join(' and ')}${comps.size > 4 ? ' and more' : ''}. One of them is probably floating or misplaced.` });
  }
  if (!isScene) {
    if (stats.min[1] > 0.05) issues.push({ level: 'warn', path: 'model', msg: `The lowest point is ${stats.min[1].toFixed(2)} m above the ground. Models should sit on y = 0.` });
    if (stats.min[1] < -0.35) issues.push({ level: 'warn', path: 'model', msg: `The model sinks ${(-stats.min[1]).toFixed(2)} m below the ground (y = 0).` });
  }
  const zf = findCoplanar(leaves);
  if (zf.length) {
    const show = zf.slice(0, 3).map((z) => `${z.a} and ${z.b}`).join('; ');
    issues.push({ level: 'warn', path: 'model', msg: `${zf.length} pair${zf.length > 1 ? 's' : ''} of parts share a flat face and will flicker (z-fighting): ${show}${zf.length > 3 ? '; and more' : ''}. Move one of each pair by about 1 cm.` });
  }
  const budget = isNum(def?.budget) ? def.budget : 3000;
  if (triangles > budget && !isScene) issues.push({ level: 'info', path: 'model', msg: `${triangles} triangles is over this model's budget of ${budget}${def?.budget ? '' : ' (set "budget" on the model to change it)'}.` });
  return stats;
}

/** `importInfo` (gltfInfo of the file) is only needed for an imported model; validate.mjs reads it. */
export function validateModel(def, palette, resolve, materials, importInfo) {
  const { issues, stats } = flattenModel(def, palette, resolve, materials, importInfo);
  return {
    errors: issues.filter((i) => i.level === 'error'),
    warnings: issues.filter((i) => i.level === 'warn'),
    infos: issues.filter((i) => i.level === 'info'),
    stats,
  };
}

// ---------------------------------------------------------------- meshes

function merge(geos) {
  if (!geos.length) return null;
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const sizes = { position: 3, normal: 3, color: 3, uv: 2 };
  const out = Object.fromEntries(Object.entries(sizes).map(([k, n]) => [k, new Float32Array(total * n)]));
  let o = 0;
  for (const g of geos) {
    for (const [k, n] of Object.entries(sizes)) out[k].set(g.attributes[k].array, o * n);
    o += g.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  for (const [k, n] of Object.entries(sizes)) merged.setAttribute(k, new THREE.BufferAttribute(out[k], n));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

// Surfaces react to light (the Kiln's sky light, the sun, reflections). Flat shading keeps the faceted look.
// A material in grimoire/materials.json can set its own `roughness` (0 mirror, 1 chalk) and `metalness`.
export const SURFACE_DEFAULTS = { roughness: 0.88, metalness: 0 };
const TYPE_SURFACE = { metal: { roughness: 0.42, metalness: 0.55 }, snow: { roughness: 0.7 }, sand: { roughness: 0.95 }, rockface: { roughness: 0.92 }, foliage: { roughness: 0.8 }, needles: { roughness: 0.8 } };
export function surfaceOf(def) {
  const t = { ...SURFACE_DEFAULTS, ...(TYPE_SURFACE[def?.type] ?? {}) };
  for (const k of ['roughness', 'metalness']) if (typeof def?.[k] === 'number') t[k] = Math.min(1, Math.max(0, def[k]));
  return t;
}
const solidMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, ...SURFACE_DEFAULTS });
const glowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });

/**
 * Build a Group from a model definition. Glowing parts become one mesh; solid parts become one mesh per material,
 * so a textured model costs a handful of draw calls. `lib` (optional) supplies textured materials: { material(name) }.
 */
export function buildModel(def, palette, resolve, lib) {
  const { leaves, issues, stats, colliders, lights, floors } = flattenModel(def, palette, resolve, lib && Object.keys(lib.defs).length ? lib.defs : undefined);
  const group = new THREE.Group();
  group.name = def?.name ?? 'model';
  const byMat = new Map();
  for (const l of leaves) if (!l.emissive) { const k = l.mat && lib ? l.mat : ''; if (!byMat.has(k)) byMat.set(k, []); byMat.get(k).push(l.geo); }
  for (const [k, geos] of byMat) {
    const mesh = new THREE.Mesh(merge(geos), k ? lib.material(k) : solidMaterial);
    mesh.name = k ? `${group.name} ${k}` : group.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const glowGeo = merge(leaves.filter((l) => l.emissive).map((l) => l.geo));
  if (glowGeo) { const glow = new THREE.Mesh(glowGeo, glowMaterial); glow.name = group.name + ' glow'; group.add(glow); }
  for (const l of leaves) l.geo.dispose();
  group.userData = { def, issues, stats, colliders, lights, floors };
  return group;
}

/** The Armoury: every model listed in grimoire/armoury/index.json, plus any drafts registered at runtime. */
export class Armoury {
  constructor(palette) {
    this.palette = palette;
    this.defs = new Map();
    this.resolve = (id) => this.defs.get(id);
    // Procedural materials (grimoire/materials.json). Textures are painted the first time a model asks for one.
    this.materialDefs = {};
    this.cache = new Map();
    this.lib = { defs: this.materialDefs, material: (name) => this.material(name) };
    this.imports = new Map(); // id -> template Group of an imported model (null if its file failed to load)
  }
  material(name) {
    if (!this.cache.has(name)) {
      const d = this.materialDefs[name];
      this.cache.set(name, d ? new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, map: makeTexture(THREE, d, name), ...surfaceOf(d) }) : solidMaterial);
    }
    return this.cache.get(name);
  }
  async load(base = './grimoire/armoury/') {
    try {
      const res = await fetch(base + '../materials.json');
      if (res.ok) for (const [k, v] of Object.entries(await res.json())) if (!k.startsWith('_')) this.materialDefs[k] = v;
    } catch { /* no materials file: models just stay flat-coloured */ }
    const index = await (await fetch(base + 'index.json')).json();
    await Promise.all(index.models.map(async (id) => {
      this.defs.set(id, await (await fetch(`${base}${id}.json`)).json());
    }));
    // Imported models: load each file once. The path in "import.file" is from the site root (base is grimoire/armoury/).
    this.root = new URL(base + '../../', location.href);
    await Promise.all([...this.defs].filter(([, d]) => d.import).map(([id, d]) => this.loadImport(id, d)));
    return this;
  }
  async loadImport(id, def) {
    const file = def.import.file;
    try { this.imports.set(id, { file, loaded: await loadImported(new URL(file, this.root ?? location.href).href) }); }
    catch (e) { console.error(`Armoury: could not load "${id}" from ${file}:`, e); this.imports.set(id, { file, loaded: null }); }
  }
  /** Add or replace a model. For an imported one, returns a promise that settles once its file is loaded. */
  register(id, def) {
    this.defs.set(id, def);
    if (def?.import && typeof def.import.file === 'string' && this.imports.get(id)?.file !== def.import.file) return this.loadImport(id, def);
    return Promise.resolve();
  }
  has(id) { return this.defs.has(id); }
  get(id) { return this.defs.get(id); }
  ids() { return [...this.defs.keys()]; }
  /** A fresh Group for one placed copy. */
  build(id) {
    const def = this.defs.get(id);
    if (!def) throw new Error(`Armoury: no model "${id}"`);
    if (def.import) return this.buildImported(id, def);
    return buildModel(def, this.palette, this.resolve, this.lib);
  }
  /** A copy of an imported model. Geometry and materials are shared between copies. */
  buildImported(id, def) {
    const { issues, colliders, lights, floors } = flattenModel(def, this.palette, this.resolve);
    const loaded = this.imports.get(id)?.loaded, group = new THREE.Group();
    group.name = def.name ?? id;
    let stats = { triangles: 0, parts: 0, size: [0, 0, 0], min: [0, 0, 0], max: [0, 0, 0], groups: 0 };
    if (loaded) { const p = placeImported(loaded, def.import); group.add(p.object); stats = p.stats; }
    else issues.push({ level: 'error', path: 'import.file', msg: `Could not load ${def.import?.file}. See the console.` });
    group.userData = { def, issues, stats, colliders, lights, floors };
    return group;
  }
  /** One InstancedMesh per sub-mesh for many copies of a model (used for trees and rocks). */
  buildInstanced(id, matrices) {
    if (this.defs.get(id)?.import) { // imported scenes are nested: place plain copies instead
      const out = new THREE.Group();
      for (const m of matrices) { const c = this.build(id); c.applyMatrix4(m); out.add(c); }
      return out;
    }
    const proto = this.build(id);
    const out = new THREE.Group();
    for (const child of proto.children) {
      const inst = new THREE.InstancedMesh(child.geometry, child.material, matrices.length);
      inst.name = child.name;
      inst.castShadow = child.castShadow;
      inst.receiveShadow = child.receiveShadow;
      matrices.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      out.add(inst);
    }
    return out;
  }
}
