// The objective radar: a small scope that shows only what the current objective needs. Pure logic, tested in Node.
// Format: docs/RADAR.md. Targets are data in grimoire/radar.json and are switched on by Scribe conditions
// (the directive stage, flags, the pack), so the story decides what the scope may show.
import { check, checkConds } from '../scribe/scribe.js';

const SOURCES = ['poi', 'anchor', 'pickup', 'at'];

/**
 * `defs`: { range, unlock?: [conditions], targets: [{ label, when?: [conditions], poi | anchor | pickup | at, kind? }] }.
 * `pickup` is { group } | { item } | { id }. `world`: { pois: [{id, name, pos:{x,z}}], pickups: [{flag, item, id?, group?, pos}], anchors: {id:{x,z}} }.
 * `st`: the Scribe's state adapter; `flagged(flag)` says a pickup was already taken. `view`: { x, z, yaw } (yaw as the player's).
 * Returns { on, range, blips: [{ label, kind, x, z, dist, nx, ny, edge }] } nearest first. nx, ny are scope coordinates in -1..1,
 * with straight ahead at the top (ny = -1); a target past `range` is pinned to the rim with edge = true.
 */
export function radar(defs, st, world, view, flagged = () => false) {
  const range = defs?.range ?? 100;
  const on = (defs?.targets?.length ?? 0) > 0 && (!defs?.unlock || check(defs.unlock, st)); // no targets at all: no scope
  if (!on) return { on: false, range, blips: [] };
  const fx = -Math.sin(view.yaw), fz = -Math.cos(view.yaw), rx = Math.cos(view.yaw), rz = -Math.sin(view.yaw);
  const blips = [];
  const put = (label, kind, x, z) => {
    const dx = x - view.x, dz = z - view.z, dist = Math.hypot(dx, dz);
    let nx = (dx * rx + dz * rz) / range, ny = -(dx * fx + dz * fz) / range;
    const len = Math.hypot(nx, ny), edge = len > 1;
    if (edge) { nx /= len; ny /= len; }
    blips.push({ label, kind, x, z, dist, nx, ny, edge });
  };
  for (const t of defs?.targets ?? []) {
    if (t.when && !check(t.when, st)) continue;
    const kind = t.kind ?? (t.pickup ? 'pickup' : 'place');
    if (t.poi) { const p = world.pois.find((q) => q.id === t.poi); if (p) put(t.label ?? p.name, kind, p.pos.x, p.pos.z); }
    else if (t.anchor) { const a = world.anchors?.[t.anchor]; if (a) put(t.label ?? t.anchor, kind, a.x, a.z); }
    else if (t.at) put(t.label ?? 'Marker', kind, t.at[0], t.at[1]);
    else if (t.pickup) {
      const q = t.pickup;
      for (const p of world.pickups) {
        if (flagged(p.flag)) continue;
        if ((q.group && p.group === q.group) || (q.item && p.item === q.item) || (q.id && p.id === q.id)) put(t.label ?? p.item, kind, p.pos.x, p.pos.z);
      }
    }
  }
  blips.sort((a, b) => a.dist - b.dist);
  return { on: true, range, blips };
}

/** Checks grimoire/radar.json. `ctx`: { items, directives: [ids], anchors: [ids], pois: [ids] }. Returns { errors, warnings }. */
export function checkRadar(defs, ctx = {}) {
  const errors = [], warnings = [];
  if (!defs || typeof defs !== 'object') return { errors: ['radar: the file must be an object'], warnings };
  const ok = (v) => typeof v === 'number' && Number.isFinite(v);
  if (defs.range !== undefined && !(ok(defs.range) && defs.range > 0)) errors.push('radar: range must be a number above 0');
  if (defs.unlock !== undefined) checkConds(defs.unlock, 'radar unlock', ctx, errors);
  if (!Array.isArray(defs.targets)) errors.push('radar: targets must be a list');
  (Array.isArray(defs.targets) ? defs.targets : []).forEach((t, i) => {
    const w = `radar target ${i + 1}${t.label ? ` "${t.label}"` : ''}`;
    const given = SOURCES.filter((k) => t[k] !== undefined);
    if (given.length !== 1) { errors.push(`${w}: give exactly one of ${SOURCES.join(', ')}`); return; }
    const k = given[0];
    if (k === 'poi' && ctx.pois && !ctx.pois.includes(t.poi)) errors.push(`${w}: "${t.poi}" is not a known place`);
    if (k === 'anchor' && ctx.anchors && !ctx.anchors.includes(t.anchor)) errors.push(`${w}: "${t.anchor}" is not a known anchor`);
    if (k === 'at' && !(Array.isArray(t.at) && t.at.length === 2 && t.at.every(ok))) errors.push(`${w}: at must be [x, z]`);
    if (k === 'pickup') {
      const q = t.pickup, keys = ['group', 'item', 'id'].filter((x) => q && q[x] !== undefined);
      if (keys.length !== 1) errors.push(`${w}: pickup needs exactly one of group, item, id`);
      else if (keys[0] === 'item' && ctx.items && !(q.item in ctx.items)) errors.push(`${w}: no item called "${q.item}"`);
    }
    if (!t.label && k !== 'pickup' && k !== 'poi') warnings.push(`${w}: has no label`);
    if (t.when === undefined) warnings.push(`${w}: has no "when", so it is always shown and does not follow the objective`);
    else checkConds(t.when, w, ctx, errors);
  });
  return { errors, warnings };
}
