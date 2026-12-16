// Scenes: short skippable sequences that take the camera and the screen (a boot screen, a slow look at a view, a crash).
// Pure logic with no browser in it, tested in plain Node. Format: docs/CHRONICLER.md. Scenes are data in grimoire/cutscenes.json.
import { apply, checkEffects } from '../scribe/scribe.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a, b, k) => a + wrap(b - a) * k;

/** The yaw and pitch that look from `pos` at `look` (the convention the player and camera use). */
export function aimAt(pos, look) {
  const dx = look[0] - pos[0], dy = look[1] - pos[1], dz = look[2] - pos[2];
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

export class Cutscene {
  /** `st` is the Scribe's state adapter (effects in `do` and `then` run through it). */
  constructor(id, def, st) {
    this.id = id; this.def = def; this.st = st;
    this.t = 0; this.done = false; this.skipped = false;
    this.events = [...(def.events ?? [])].map((e, i) => ({ ...e, i })).sort((a, b) => a.at - b.at || a.i - b.i);
    this.next = 0;
    this.keys = [...(def.camera ?? [])].sort((a, b) => a.t - b.t);
    this.fades = this.events.filter((e) => e.fade);
    this.says = []; this.shakes = [];
    this.duration = def.duration ?? Math.max(0, ...this.events.map((e) => e.at + (e.say ? e.for ?? 3 : 0)), ...this.keys.map((k) => k.t));
  }
  get skippable() { return this.def.skippable !== false; }

  update(dt) {
    if (this.done) return;
    this.t += dt;
    this.#fire(this.t);
    if (this.t >= this.duration) this.#finish();
  }
  #fire(upTo) {
    while (this.next < this.events.length && this.events[this.next].at <= upTo) {
      const e = this.events[this.next++];
      if (e.do) apply(e.do, this.st);
      if (e.say) this.says.push({ text: e.say, from: e.at, to: e.at + (e.for ?? 3) });
      if (e.shake) this.shakes.push({ from: e.at, amp: e.shake.amp ?? 0.05, dur: e.shake.dur ?? 1 });
    }
  }
  #finish() {
    if (this.done) return;
    this.done = true;
    if (this.def.then) apply(this.def.then, this.st);
  }
  /** Skip to the end. The state changes in `do` and `then` still happen; only the show is cut. */
  skip() {
    if (this.done || !this.skippable) return false;
    this.skipped = true;
    while (this.next < this.events.length) { const e = this.events[this.next++]; if (e.do) apply(e.do, this.st); }
    this.#finish();
    return true;
  }

  /** What the overlay shows now. */
  view() {
    const t = this.t, c = this.def.crt;
    let crt = null;
    if (c && !this.done) {
      const until = c.until ?? this.duration, fade = c.fade ?? 1;
      const alpha = t < (c.from ?? 0) ? 0 : t <= until ? 1 : clamp(1 - (t - until) / Math.max(fade, 1e-6), 0, 1);
      if (alpha > 0) crt = { alpha, lines: c.lines.filter((l) => l.at <= t).map((l) => l.text) };
    }
    let a = this.def.fadeStart ?? 0, fadeAlpha = null;
    for (const f of this.fades) {
      if (t < f.at) break;
      const p = clamp((t - f.at) / Math.max(f.fade.over ?? 0, 1e-6), 0, 1), v = a + (f.fade.to - a) * p;
      if (p < 1) { fadeAlpha = v; break; }
      a = f.fade.to;
    }
    const alpha = this.done ? 0 : fadeAlpha ?? a;
    const say = this.done ? null : this.says.filter((s) => t >= s.from && t < s.to).pop()?.text ?? null;
    let sx = 0, sy = 0, sz = 0;
    for (const s of this.shakes) {
      const p = (t - s.from) / s.dur; if (p < 0 || p >= 1 || this.done) continue;
      const k = s.amp * (1 - p) * (1 - p);
      sx += Math.sin(t * 53.1) * k; sy += Math.sin(t * 61.7 + 1.3) * k; sz += Math.sin(t * 47.3 + 2.1) * k * 0.5;
    }
    return { crt, fade: { alpha, color: this.def.fadeColor ?? '#000000' }, caption: say, shake: [sx, sy, sz], t, hideHud: this.def.hideHud !== false, canSkip: this.skippable && !this.done };
  }

  /** The camera now: { pos: [x, y, z], yaw, pitch, fov? } or null if the scene leaves the camera alone. `ctx`: { pos: {x,y,z} of the player's feet, yaw, pitch, eye }. */
  sample(ctx) {
    if (!this.keys.length) return null;
    const eyeDefault = ctx.eye ?? 1.7;
    let yaw = ctx.yaw, pitch = ctx.pitch;
    const R = this.keys.map((k) => {
      const pos = k.at ?? [ctx.pos.x, ctx.pos.y + (k.eye ?? eyeDefault), ctx.pos.z];
      if (k.look) ({ yaw, pitch } = aimAt(pos, k.look)); else { if (k.yaw !== undefined) yaw = k.yaw; if (k.pitch !== undefined) pitch = k.pitch; }
      return { t: k.t, pos, yaw, pitch, fov: k.fov, ease: k.ease };
    });
    const t = this.t;
    if (t <= R[0].t) return { ...R[0], fov: R[0].fov };
    for (let i = 1; i < R.length; i++) {
      if (t > R[i].t) continue;
      const a = R[i - 1], b = R[i], p = (t - a.t) / Math.max(b.t - a.t, 1e-6), k = b.ease === 'linear' ? p : smooth(p);
      return { pos: a.pos.map((v, j) => v + (b.pos[j] - v) * k), yaw: lerpAngle(a.yaw, b.yaw, k), pitch: a.pitch + (b.pitch - a.pitch) * k, fov: a.fov !== undefined && b.fov !== undefined ? a.fov + (b.fov - a.fov) * k : b.fov ?? a.fov };
    }
    return { ...R[R.length - 1] };
  }
}

/**
 * Plays scenes one at a time. `defs`: { startup?, scenes }. `st` is the Scribe adapter. A scene plays once per save (the flag
 * `cutscene:<id>`) unless it says `repeat: true` or is played with `force`. Scenes asked for while one is playing are queued.
 */
export class Cutscenes {
  constructor(defs, st) { this.defs = defs ?? { scenes: {} }; this.st = st; this.active = null; this.queue = []; }
  seen(id) { return !!this.st.flag(`cutscene:${id}`); }
  play(id, { force = false } = {}) {
    const def = this.defs.scenes?.[id]; if (!def) throw new Error(`No cutscene "${id}"`);
    if (!force && !def.repeat && this.seen(id)) return false;
    if (this.active || this.queue.length) { if (!this.queue.some((q) => q.id === id) && this.active?.id !== id) this.queue.push({ id, force }); return true; }
    this.active = new Cutscene(id, def, this.st);
    return true;
  }
  /** The scene the game starts with, if the player has not seen it. */
  startup() { return this.defs.startup ? this.play(this.defs.startup) : false; }
  update(dt) {
    while (this.active) {
      this.active.update(dt); dt = 0;
      if (!this.active.done) return;
      this.#ended();
    }
  }
  skip() { if (this.active?.skip()) this.#ended(); }
  #ended() {
    this.st.setFlag(`cutscene:${this.active.id}`, true);
    this.active = null;
    while (this.queue.length && !this.active) {
      const n = this.queue.shift(), def = this.defs.scenes[n.id];
      if (n.force || def.repeat || !this.seen(n.id)) this.active = new Cutscene(n.id, def, this.st);
    }
  }
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);
/** Checks grimoire/cutscenes.json. `ctx`: { items, directives: [ids], cutscenes (filled in here), sounds: [names], events: [names] }. */
export function checkCutscenes(defs, ctx = {}) {
  const errors = [], warnings = [], scenes = defs?.scenes ?? {};
  const ids = Object.keys(scenes), sounds = ctx.sounds ? new Set([...ctx.sounds, ...(ctx.events ?? [])]) : null;
  if (defs?.startup && !scenes[defs.startup]) errors.push(`startup: no scene called "${defs.startup}"`);
  for (const [id, s] of Object.entries(scenes)) {
    const w = `scene "${id}"`, ectx = { ...ctx, cutscenes: ids };
    const fx = (list, where) => { checkEffects(list, where, ectx, errors); for (const e of [].concat(list ?? [])) if (e.sound && sounds && !sounds.has(e.sound)) errors.push(`${where}: no sound called "${e.sound}"`); };
    const events = s.events ?? [];
    if (!events.length && !s.camera?.length && !s.crt) errors.push(`${w}: nothing happens (no events, camera or crt)`);
    const dur = s.duration ?? Math.max(0, ...events.map((e) => (num(e.at) ? e.at + (e.say ? e.for ?? 3 : 0) : 0)), ...(s.camera ?? []).map((k) => k.t ?? 0));
    if (!(dur > 0 && dur <= 120)) errors.push(`${w}: length must be above 0 and at most 120 seconds (got ${dur})`);
    events.forEach((e, i) => {
      const ew = `${w} event ${i + 1}`;
      if (!num(e.at) || e.at < 0) errors.push(`${ew}: needs "at" (seconds from the start)`); else if (e.at > dur) warnings.push(`${ew}: happens after the scene ends (${e.at} > ${dur}), so it is only run when skipped`);
      const kinds = ['do', 'say', 'fade', 'shake'].filter((k) => k in e);
      if (kinds.length !== 1) errors.push(`${ew}: needs exactly one of do, say, fade, shake`);
      if (e.do) fx(e.do, ew);
      if (e.say !== undefined && (typeof e.say !== 'string' || !e.say)) errors.push(`${ew}: say needs text`);
      if (e.fade && !(num(e.fade.to) && e.fade.to >= 0 && e.fade.to <= 1)) errors.push(`${ew}: fade.to must be 0 to 1`);
    });
    const fades = events.filter((e) => e.fade && num(e.at)).sort((a, b) => a.at - b.at);
    for (let i = 1; i < fades.length; i++) if (fades[i].at < fades[i - 1].at + (fades[i - 1].fade.over ?? 0)) warnings.push(`${w}: two fades overlap (at ${fades[i - 1].at}s and ${fades[i].at}s); the second cuts the first short`);
    (s.camera ?? []).forEach((k, i) => {
      const kw = `${w} camera key ${i + 1}`;
      if (!num(k.t) || k.t < 0) errors.push(`${kw}: needs "t"`);
      if (k.look && !(Array.isArray(k.look) && k.look.length === 3 && k.look.every(num))) errors.push(`${kw}: look must be [x, y, z]`);
      if (k.at && !(Array.isArray(k.at) && k.at.length === 3 && k.at.every(num))) errors.push(`${kw}: at must be [x, y, z]`);
      if (k.look && (k.yaw !== undefined || k.pitch !== undefined)) warnings.push(`${kw}: has both look and yaw/pitch; look wins`);
    });
    if (s.crt) {
      if (!Array.isArray(s.crt.lines) || !s.crt.lines.length || !s.crt.lines.every((l) => num(l.at) && typeof l.text === 'string')) errors.push(`${w}: crt.lines must be a list of { at, text }`);
      else if (s.crt.until !== undefined && s.crt.lines.some((l) => l.at > s.crt.until)) warnings.push(`${w}: a crt line comes after the screen has gone`);
    }
    if (s.then) fx(s.then, `${w} then`);
    if (s.skippable === false && dur > 25) warnings.push(`${w}: cannot be skipped and runs ${dur} s`);
  }
  return { errors, warnings };
}
