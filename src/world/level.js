// The Surveyor: hand-laid levels. A level (grimoire/levels/<name>.json) replaces the procedural island with ground,
// props, points of interest and pickups placed by hand. Pure functions with no browser in them, tested in Node.
// Format: docs/LEVEL.md.
import { fbm, smoothstep } from '../core/noise.js';
import { mulberry32 } from '../core/noise.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Signed distance from (x, z) to a shape: negative inside, 0 on the edge, positive outside. Rects may turn (`rot`, radians). */
export function sdf(s, x, z) {
  if (s.shape === 'circle') return Math.hypot(x - s.x, z - s.z) - s.r;
  let dx = x - s.x, dz = z - s.z;
  if (s.rot) { const c = Math.cos(s.rot), n = Math.sin(s.rot); [dx, dz] = [dx * c - dz * n, dx * n + dz * c]; }
  const qx = Math.abs(dx) - s.w / 2, qz = Math.abs(dz) - s.d / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}

/**
 * Ground height at (x, z). Start from `base` (plus a little `relief` noise so it is not billiard-flat), then apply each
 * feature in order: ground inside the shape is pulled to `h` (or raised by `add`), easing back over `fall` metres outside.
 */
export function levelHeight(T, noise, x, z) {
  let h = T.base ?? 0;
  if (T.relief) h += fbm(noise, x * 0.04, z * 0.04, 3) * T.relief;
  for (const f of T.features ?? []) {
    const d = sdf(f, x, z);
    const k = 1 - smoothstep(0, Math.max(f.fall ?? 0, 0.05), Math.max(d, 0));
    if (k <= 0) continue;
    const target = f.h !== undefined ? f.h : h + (f.add ?? 0);
    h += (target - h) * k;
  }
  return h;
}

/** Ground kind at a point: the last `paint` shape that contains it, else `T.kind`, else null (use the height rule). */
export function levelPaint(T, x, z) {
  let hit = null;
  for (const p of T.paint ?? []) if (sdf(p, x, z) <= 0) hit = p;
  return hit ?? (T.kind ? { kind: T.kind } : null);
}

/** Which pickups of a group are placed in this world: `count` of the group, picked by `seed`, in a stable order. */
export function choosePickups(level, seed) {
  const skip = new Set();
  (level.choose ?? []).forEach((c, ci) => {
    const members = (level.pickups ?? []).filter((p) => p.group === c.group).map((p) => p.id);
    const rand = mulberry32(seed * 31 + 4242 + ci * 17);
    const order = members.map((id) => [rand(), id]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    for (const id of order.slice(c.count)) skip.add(id);
  });
  return skip;
}

/** The yaw that faces point [fx, fz] from [x, z] (the convention Player uses). */
export const yawToward = (x, z, fx, fz) => Math.atan2(-(fx - x), -(fz - z));

/** The anchor and point-of-interest ids a level defines, for checkers that cannot see the world. `spawn` is always an anchor; a prop with an `id` is one too. */
export function levelIds(L) {
  return {
    anchors: ['spawn', ...Object.keys(L.anchors ?? {}), ...(L.props ?? []).filter((p) => p.id).map((p) => p.id)],
    pois: (L.pois ?? []).map((p) => p.id),
  };
}

/**
 * Checks a level. `ctx`: { models, items, scrolls } as arrays of ids (each optional). Returns { errors, warnings }.
 */
export function checkLevel(L, ctx = {}) {
  const errors = [], warnings = [];
  const models = ctx.models ? new Set(ctx.models) : null, items = ctx.items ? new Set(ctx.items) : null;
  const at = (o, w) => { if (!(Array.isArray(o.at) && o.at.length === 2 && o.at.every(num))) { errors.push(`${w}: "at" must be [x, z]`); return false; } return true; };
  const half = (L.world?.size ?? 220) / 2;
  const inside = (o, w) => { if (at(o, w) && Math.hypot(o.at[0], o.at[1]) > half - 2) errors.push(`${w}: at [${o.at}] is outside the world (radius ${half - 2} m)`); };
  const shape = (s, w) => {
    if (s.shape === 'circle') { if (![s.x, s.z, s.r].every(num) || s.r <= 0) errors.push(`${w}: a circle needs x, z and r above 0`); }
    else if (s.shape === 'rect') { if (![s.x, s.z, s.w, s.d].every(num) || s.w <= 0 || s.d <= 0) errors.push(`${w}: a rect needs x, z, w and d above 0`); }
    else errors.push(`${w}: shape must be "rect" or "circle"`);
  };
  const T = L.terrain;
  if (!T || !num(T.base)) errors.push('terrain.base (a number, metres) is required');
  (T?.features ?? []).forEach((f, i) => { const w = `terrain.features[${i}]`; shape(f, w); if (!num(f.h) && !num(f.add)) errors.push(`${w}: needs "h" (height) or "add" (raise by)`); if (f.fall !== undefined && !(num(f.fall) && f.fall >= 0)) errors.push(`${w}: fall must be 0 or more`); });
  (T?.paint ?? []).forEach((p, i) => { const w = `terrain.paint[${i}]`; shape(p, w); if (!['grass', 'sand', 'rock', 'snow'].includes(p.kind)) errors.push(`${w}: kind must be grass, sand, rock or snow`); });
  if (T?.kind && !['grass', 'sand', 'rock', 'snow'].includes(T.kind)) errors.push('terrain.kind must be grass, sand, rock or snow');
  if (!L.spawn || !num(L.spawn.x) || !num(L.spawn.z)) errors.push('spawn needs x and z');
  const ids = new Set();
  const uniq = (id, w, set = ids, what = 'anchors and props share one list of names') => { if (!id) { errors.push(`${w}: needs an id`); return; } if (set.has(id)) errors.push(`${w}: duplicate id "${id}" (${what})`); set.add(id); };
  const poiIds = new Set(['spawn']); ids.add('spawn'); // 'spawn' is always both an anchor and a place notes can be found near
  for (const [id, a] of Object.entries(L.anchors ?? {})) { uniq(id, `anchor "${id}"`); if (![a.x, a.z].every(num)) errors.push(`anchor "${id}": needs x and z`); }
  (L.props ?? []).forEach((p, i) => {
    const w = `props[${i}] (${p.model})`;
    if (models && !models.has(p.model)) errors.push(`${w}: no model called "${p.model}"`);
    inside(p, w); if (p.id) uniq(p.id, w);
  });
  (L.pois ?? []).forEach((p, i) => { const w = `pois[${i}]`; uniq(p.id, w, poiIds, 'points of interest have their own list of names, and "spawn" is taken'); inside(p, w); if (!p.prompt) warnings.push(`${w}: has no prompt`); if (!(num(p.radius) && p.radius > 0)) errors.push(`${w}: radius must be above 0`); });
  const pk = new Set(), groups = new Set();
  (L.pickups ?? []).forEach((p, i) => {
    const w = `pickups[${i}] (${p.id})`;
    if (!p.id) errors.push(`${w}: needs an id`); else if (pk.has(p.id)) errors.push(`${w}: duplicate pickup id`); pk.add(p.id);
    if (items && !items.has(p.item)) errors.push(`${w}: no item called "${p.item}"`);
    inside(p, w); if (p.group) groups.add(p.group);
  });
  (L.choose ?? []).forEach((c, i) => {
    const n = (L.pickups ?? []).filter((p) => p.group === c.group).length;
    if (!groups.has(c.group)) errors.push(`choose[${i}]: no pickups are in group "${c.group}"`);
    else if (!(Number.isInteger(c.count) && c.count >= 0 && c.count <= n)) errors.push(`choose[${i}]: count must be 0 to ${n} (the size of group "${c.group}")`);
  });
  if (L.spawn && T && num(T.base)) {
    // The player must not start inside a prop that has a model with colliders: only a sanity check on the point itself.
    if (L.spawn.face && !(Array.isArray(L.spawn.face) && L.spawn.face.length === 2 && L.spawn.face.every(num))) errors.push('spawn.face must be [x, z]');
  }
  return { errors, warnings };
}
