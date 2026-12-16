// The Artificer: switches, plates, locks, doors and the wiring between them. Pure logic with no browser in it,
// so it is tested in plain Node. Format: docs/ARTIFICER.md. The puzzles live in grimoire/contraptions.json.
import { check, preflight, apply, checkConds, checkEffects } from '../scribe/scribe.js';
import { Board, checkCircuit } from './circuit.js';

/** A point [x, z] in an anchor's own frame ({ x, z, rot }) as a world point. Same turn as World.placeModel uses. */
export function anchorPoint(a, at) {
  const c = Math.cos(a.rot), s = Math.sin(a.rot);
  return { x: a.x + at[0] * c + at[1] * s, z: a.z - at[0] * s + at[1] * c };
}

export const INPUTS = ['plate', 'switch', 'lock', 'zone', 'circuit'];
export const OUTPUTS = ['door', 'lamp'];
export const TYPES = [...INPUTS, ...OUTPUTS];

// ---- expressions: "a", { all: [...] }, { any: [...] }, { not: x } ----
export function evalExpr(x, get) {
  if (typeof x === 'string') return !!get(x);
  if ('all' in x) return x.all.every((y) => evalExpr(y, get));
  if ('any' in x) return x.any.some((y) => evalExpr(y, get));
  if ('not' in x) return !evalExpr(x.not, get);
  throw new Error(`Unknown expression ${JSON.stringify(x)}`);
}
export function exprRefs(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (x && typeof x === 'object') for (const k of ['all', 'any']) if (Array.isArray(x[k])) x[k].forEach((y) => exprRefs(y, out)); else if (x.not !== undefined) exprRefs(x.not, out);
  return out;
}

/**
 * One puzzle's rules. `st` is the same adapter the Scribe uses (flag, setFlag, has, fits, give, take, ability, toast, sound).
 * Each frame call update(dt, sense) with sense = { standing(id), near(id) } answering "is something on this plate" and
 * "is the player in this zone". It returns events [{ id, type, on }] so the caller can play sounds and move things.
 */
export class Contraption {
  constructor(id, def, st) {
    this.id = id; this.def = def; this.st = st;
    this.el = {}; this.events = []; this.first = true;
    for (const e of def.elements) this.el[e.id] = { def: e, type: e.type, out: false, timer: 0, board: e.type === 'circuit' && e.board ? new Board(e.board) : null };
    this.order = this.#outputOrder();
    this.rules = (def.rules ?? []).map((r, i) => ({ ...r, key: r.id ?? `rule${i}`, prev: false, retry: 0, told: false }));
    for (const e of Object.values(this.el)) this.#load(e);
  }
  flag(eid, sub = '') { return `puz:${this.id}:${eid}${sub ? ':' + sub : ''}`; }
  #load(e) {
    const d = e.def;
    if (e.type === 'switch' && d.mode !== 'pulse') e.out = !!this.st.flag(this.flag(d.id));
    if (e.type === 'lock') e.out = !!this.st.flag(this.flag(d.id));
    if (e.type === 'circuit' && this.st.flag(this.flag(d.id))) { e.board.solve(); e.out = true; } // a solved board stays solved
    if (e.type === 'plate' && d.latch) e.out = !!this.st.flag(this.flag(d.id));
  }
  #outputOrder() {
    const outs = this.def.elements.filter((e) => OUTPUTS.includes(e.type)), byId = Object.fromEntries(outs.map((e) => [e.id, e])), done = [], seen = new Set();
    const visit = (e) => { if (seen.has(e.id)) return; seen.add(e.id); for (const r of exprRefs(e.when)) if (byId[r]) visit(byId[r]); done.push(e.id); };
    outs.forEach(visit);
    return done;
  }

  state(id) { return !!this.el[id]?.out; }

  /** The player pressed E on a switch or lock. Returns { ok, msg } (msg may be ''). */
  press(id) {
    const e = this.el[id]; if (!e) return { ok: false, msg: '' };
    const d = e.def;
    if (e.type === 'switch') {
      if (d.mode === 'pulse') { e.timer = d.time ?? 6; this.#note(e, true); return { ok: true, msg: d.text ?? '' }; }
      e.out = !e.out; this.st.setFlag(this.flag(id), e.out); this.#note(e, e.out);
      return { ok: true, msg: (e.out ? d.onText : d.offText) ?? '' };
    }
    if (e.type === 'circuit') {
      if (d.when !== undefined && !e.out && !evalExpr(d.when, (x) => this.el[x]?.out)) return { ok: false, msg: d.failText ?? 'It has no power.' }; // not wired up yet
      return { ok: true, msg: '', open: 'circuit', id };
    }   // the game shows the board; turning tiles needs no press
    if (e.type === 'lock') {
      if (e.out) return { ok: false, msg: d.doneText ?? 'It is already done.' };
      if (!check(d.needs, this.st)) return { ok: false, msg: d.failText ?? 'Something is missing.' };
      const take = d.take ? [{ take: d.take, n: d.takeN ?? 1 }] : [];
      const pf = preflight(take, this.st); if (!pf.ok) return { ok: false, msg: d.failText ?? pf.reason };
      apply(take, this.st);
      e.out = true; this.st.setFlag(this.flag(id), true); this.#note(e, true);
      return { ok: true, msg: d.okText ?? '' };
    }
    return { ok: false, msg: '' };
  }
  isInteractive(id) { const t = this.el[id]?.type; return t === 'switch' || t === 'lock' || t === 'circuit'; }
  /** The Board of a circuit element (for the screen that shows it), or null. */
  board(id) { return this.el[id]?.board ?? null; }
  #note(e, on) { this.events.push({ id: e.def.id, type: e.type, on }); }

  update(dt, sense = {}) {
    this.events = [];
    const out = (e) => e.out;
    for (const e of Object.values(this.el)) {
      const d = e.def, was = e.out;
      if (e.type === 'plate') {
        const raw = !!sense.standing?.(d.id);
        if (raw) e.timer = d.linger ?? 0; else e.timer = Math.max(0, e.timer - dt);
        const latched = d.latch && this.st.flag(this.flag(d.id));
        e.out = raw || e.timer > 0 || !!latched;
        if (d.latch && e.out && !latched) this.st.setFlag(this.flag(d.id), true);
      } else if (e.type === 'circuit') {
        const solved = e.board.solved;
        if (solved && !e.board.locked) { e.board.lock(); this.st.setFlag(this.flag(d.id), true); } // solved for good: the flag is the save
        e.out = solved;
      } else if (e.type === 'zone') {
        e.out = !!sense.near?.(d.id);
      } else if (e.type === 'switch' && d.mode === 'pulse') {
        e.timer = Math.max(0, e.timer - dt); e.out = e.timer > 0;
      }
      if (INPUTS.includes(e.type) && e.out !== was && !(e.type === 'switch' || e.type === 'lock')) this.#note(e, e.out);
      else if (e.type === 'switch' && d.mode === 'pulse' && e.out !== was) this.#note(e, e.out);
    }
    for (const id of this.order) {
      const e = this.el[id], was = e.out;
      e.out = evalExpr(e.def.when, (x) => this.el[x]?.out);
      if (e.out !== was && !this.first) this.#note(e, e.out);
    }
    for (const e of Object.values(this.el)) {
      const pub = e.def.publish; if (!pub) continue;
      if (!!this.st.flag(pub) !== e.out) this.st.setFlag(pub, e.out);
    }
    this.#runRules(dt);
    this.first = false;
  }

  #runRules(dt) {
    const get = (x) => this.el[x]?.out;
    for (const r of this.rules) {
      const on = evalExpr(r.when, get), fired = r.once && this.st.flag(this.flag(r.key, 'fired'));
      r.retry = Math.max(0, r.retry - dt);
      if (this.first && !r.once) { r.prev = on; continue; }       // a non-once rule does not fire for a state that was already true at load
      if (on && !r.prev && !fired && r.retry === 0) {
        const pf = preflight(r.do, this.st);
        if (!pf.ok) { if (!r.told) { this.st.toast(pf.reason); r.told = true; } r.retry = 1.5; continue; } // wait for room, try again
        apply(r.do, this.st); r.told = false;
        if (r.once) this.st.setFlag(this.flag(r.key, 'fired'), true);
        r.prev = true;
      } else if (!on) { r.prev = false; r.told = false; }
      else if (fired) r.prev = true;
    }
  }
}

// ---- checking the data ----
const num = (v) => typeof v === 'number' && Number.isFinite(v);
/**
 * `defs`: the contraptions object. `ctx`: { items, abilities, anchors: [ids], models: [ids], sounds: [ids] } (each optional).
 * Returns { errors, warnings }.
 */
export function checkContraptions(defs, ctx = {}) {
  const errors = [], warnings = [];
  const models = ctx.models ? new Set(ctx.models) : null, sounds = ctx.sounds ? new Set(ctx.sounds) : null, anchors = ctx.anchors ? new Set(ctx.anchors) : null;
  for (const [cid, def] of Object.entries(defs)) {
    if (cid.startsWith('_')) continue;
    const w = `contraption "${cid}"`;
    if (!def.place || typeof def.place.anchor !== 'string') errors.push(`${w}: needs place.anchor`);
    else if (anchors && !anchors.has(def.place.anchor)) errors.push(`${w}: place.anchor "${def.place.anchor}" is not a known anchor (${[...anchors].join(', ')})`);
    if (def.place?.clear !== undefined && !(num(def.place.clear) && def.place.clear >= 0 && def.place.clear <= 30)) errors.push(`${w}: place.clear must be 0 to 30 metres`);
    if (!Array.isArray(def.elements) || !def.elements.length) { errors.push(`${w}: needs elements`); continue; }
    const ids = new Set(), byId = {};
    for (const e of def.elements) {
      const ew = `${w} element "${e.id}"`;
      if (!e.id || typeof e.id !== 'string') { errors.push(`${w}: an element has no id`); continue; }
      if (ids.has(e.id)) errors.push(`${ew}: duplicate id`); ids.add(e.id); byId[e.id] = e;
      if (!TYPES.includes(e.type)) { errors.push(`${ew}: type must be one of ${TYPES.join(', ')}`); continue; }
      if (!(Array.isArray(e.at) && e.at.length === 2 && e.at.every(num) && e.at.every((v) => Math.abs(v) <= 40))) errors.push(`${ew}: "at" must be [x, z] within 40 m of the anchor`);
      if (e.model && models && !models.has(e.model)) errors.push(`${ew}: no model called "${e.model}"`);
      for (const s of Object.values(e.sounds ?? {})) if (sounds && !sounds.has(s)) errors.push(`${ew}: no sound called "${s}"`);
      if (e.type === 'plate') { if (e.linger !== undefined && !(num(e.linger) && e.linger >= 0 && e.linger <= 60)) errors.push(`${ew}: linger must be 0 to 60 seconds`); }
      if (e.type === 'switch' && e.mode !== undefined && !['toggle', 'pulse'].includes(e.mode)) errors.push(`${ew}: mode must be "toggle" or "pulse"`);
      if (e.type === 'switch' && e.mode === 'pulse' && e.time !== undefined && !(num(e.time) && e.time > 0 && e.time <= 120)) errors.push(`${ew}: time must be above 0 and at most 120 seconds`);
      if (e.type === 'lock') { if (!e.needs) errors.push(`${ew}: a lock needs "needs" (a condition list)`); else checkConds(e.needs, ew, ctx, errors); if (e.take && ctx.items && !ctx.items[e.take]) errors.push(`${ew}: no item called "${e.take}"`); }
      if (e.type === 'circuit') checkCircuit(e, ew, errors, warnings);
      if (e.when !== undefined && e.type !== 'circuit' && INPUTS.includes(e.type)) errors.push(`${ew}: only a circuit can have "when" (outputs use it too, inputs do not)`);
      if (e.type === 'zone' && !(num(e.radius) && e.radius > 0 && e.radius <= 20)) errors.push(`${ew}: a zone needs a radius of 0 to 20 metres`);
      if (OUTPUTS.includes(e.type) && e.when === undefined) errors.push(`${ew}: needs "when" (an expression)`);
      if (e.type === 'door') { if (!(Array.isArray(e.move) && e.move.length === 3 && e.move.every(num))) errors.push(`${ew}: a door needs "move" [x, y, z] (how far it travels when open)`); }
    }
    const refCheck = (x, where) => { try { for (const r of exprRefs(x)) if (!ids.has(r)) errors.push(`${where}: refers to "${r}", which is not an element`); evalExpr(x, () => false); } catch { errors.push(`${where}: not a valid expression (${JSON.stringify(x)})`); } };
    for (const e of def.elements) if (OUTPUTS.includes(e.type) && e.when !== undefined) {
      refCheck(e.when, `${w} element "${e.id}" when`);
      for (const r of exprRefs(e.when)) if (byId[r] && !INPUTS.includes(byId[r].type) && !OUTPUTS.includes(byId[r].type)) errors.push(`${w} element "${e.id}": "${r}" cannot be used in a condition`);
    }
    // cycles among outputs
    const stack = new Set(), done = new Set();
    const visit = (id) => { if (done.has(id)) return; if (stack.has(id)) { errors.push(`${w}: "${id}" depends on itself`); return; } stack.add(id); const e = byId[id]; if (e && OUTPUTS.includes(e.type) && e.when !== undefined) for (const r of exprRefs(e.when)) if (byId[r]) visit(r); stack.delete(id); done.add(id); };
    Object.keys(byId).forEach(visit);
    for (const e of def.elements) if (e.type === 'circuit' && e.when !== undefined) { refCheck(e.when, `${w} element "${e.id}" when`); if (exprRefs(e.when).includes(e.id)) errors.push(`${w}: "${e.id}" depends on itself`); }
    const used = new Set(def.elements.flatMap((e) => ((OUTPUTS.includes(e.type) || e.type === 'circuit') && e.when !== undefined ? exprRefs(e.when) : [])));
    const rules = def.rules ?? [], rids = new Set();
    rules.forEach((r, i) => {
      const rw = `${w} rule ${r.id ?? i + 1}`;
      if (r.id) { if (rids.has(r.id)) errors.push(`${rw}: duplicate rule id`); rids.add(r.id); }
      if (r.when === undefined) errors.push(`${rw}: needs "when"`); else { refCheck(r.when, `${rw} when`); exprRefs(r.when).forEach((x) => used.add(x)); }
      if (!r.do) errors.push(`${rw}: needs "do" (a list of effects)`); else checkEffects(r.do, rw, ctx, errors);
      if (r.once && !r.id) warnings.push(`${rw}: a "once" rule should have an "id", so it is remembered under a name you chose`);
      for (const e of [].concat(r.do ?? [])) if (e.sound && sounds && !sounds.has(e.sound) && !(ctx.events ?? []).includes(e.sound)) errors.push(`${rw}: no sound called "${e.sound}"`);
    });
    for (const e of def.elements) if (e.publish) used.add(e.id);
    for (const e of def.elements) if (INPUTS.includes(e.type) && !used.has(e.id)) warnings.push(`${w} element "${e.id}": nothing uses it`);
    if (!def.elements.some((e) => OUTPUTS.includes(e.type)) && !rules.length) warnings.push(`${w}: nothing happens (no door, lamp or rule)`);
  }
  return { errors, warnings };
}
