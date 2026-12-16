// The Bard's rules: no audio and no browser in here, so they can be tested in plain Node.
// Songbook format: docs/SOUND.md.

const FILTERS = new Set(['lowpass', 'highpass', 'bandpass', 'notch', 'peaking']);
const WAVES = new Set(['sine', 'triangle', 'square', 'sawtooth']);
const NOISES = new Set(['white', 'pink', 'brown']);
export const DRIVES = ['wind', 'sea', 'day', 'night'];
export const SURFACES = ['grass', 'sand', 'rock', 'snow', 'wood', 'shallows', 'swim'];
export const EVENTS = ['pickup', 'craft', 'deny', 'equip', 'uiOpen', 'uiClose', 'uiTick', 'unlock', 'shrine', 'jump', 'land'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const pair = (v, lo, hi) => (isNum(v) ? v >= lo && v <= hi : Array.isArray(v) && v.length === 2 && v.every((x) => isNum(x) && x >= lo && x <= hi));
/** [from, to] or one number, as a [from, to] pair. */
export const asPair = (v) => (Array.isArray(v) ? v : [v, v]);

/** Seconds a one-shot layer sounds for (delay + attack + decay). */
export function layerSeconds(l) { return (l.at ?? 0) + (l.env?.a ?? 0.005) + (l.env?.d ?? 0.1); }
export function soundSeconds(s) { return Math.max(0, ...s.layers.map(layerSeconds)); }

function checkLayer(l, path, issues, loop) {
  const bad = (m) => issues.push(`${path}: ${m}`);
  if (!l || typeof l !== 'object') return bad('layer is not an object');
  if ((l.noise === undefined) === (l.tone === undefined)) bad('needs exactly one of "noise" or "tone"');
  if (l.noise !== undefined && !NOISES.has(l.noise)) bad(`noise must be one of ${[...NOISES]}`);
  if (l.tone !== undefined) { if (!WAVES.has(l.tone)) bad(`tone must be one of ${[...WAVES]}`); if (!pair(l.freq, 20, 12000)) bad('a tone needs "freq" (20 to 12000 Hz, or [from, to])'); }
  if (l.noise !== undefined && l.freq !== undefined) bad('"freq" only applies to a tone; use "filter" to shape noise');
  for (const k of ['filter', 'filter2']) if (l[k]) {
    if (!FILTERS.has(l[k].type)) bad(`${k}.type must be one of ${[...FILTERS]}`);
    if (!pair(l[k].freq, 20, 20000)) bad(`${k}.freq must be 20 to 20000 Hz (or [from, to])`);
    if (l[k].q !== undefined && !(isNum(l[k].q) && l[k].q > 0 && l[k].q <= 30)) bad(`${k}.q must be above 0 and at most 30`);
  }
  if (!(isNum(l.gain) && l.gain > 0 && l.gain <= 4)) bad('"gain" must be above 0 and at most 4 (filtered noise needs a lot; the Stage page shows the measured peak)');
  if (!loop) {
    if (l.env && !(isNum(l.env.a) && l.env.a >= 0.001 && isNum(l.env.d) && l.env.d > 0)) bad('env needs a (attack, at least 0.001 s) and d (decay, above 0 s)');
    if (l.at !== undefined && !(isNum(l.at) && l.at >= 0 && l.at <= 3)) bad('"at" (delay) must be 0 to 3 s');
  } else if (l.lfo && !(isNum(l.lfo.rate) && l.lfo.rate > 0 && l.lfo.rate <= 20 && isNum(l.lfo.depth) && l.lfo.depth >= 0 && l.lfo.depth <= 1)) bad('lfo needs rate (0 to 20 Hz) and depth (0 to 1)');
}

/** Returns a list of problems (empty when the songbook is sound). `abilityIds` adds a check that each has a sound. */
export function validateSongbook(book, abilityIds = []) {
  const issues = [];
  const sounds = book.sounds ?? {};
  for (const [name, s] of Object.entries(sounds)) {
    if (!Array.isArray(s.layers) || !s.layers.length) { issues.push(`sounds.${name}: needs "layers"`); continue; }
    s.layers.forEach((l, i) => checkLayer(l, `sounds.${name}.layers[${i}]`, issues, false));
    if (soundSeconds(s) > 4) issues.push(`sounds.${name}: lasts ${soundSeconds(s).toFixed(1)} s; keep one-shots under 4 s`);
    for (const k of ['pitchVar', 'gainVar']) if (s[k] !== undefined && !(isNum(s[k]) && s[k] >= 0 && s[k] <= 0.5)) issues.push(`sounds.${name}.${k} must be 0 to 0.5`);
    if (s.gain !== undefined && !(isNum(s.gain) && s.gain > 0 && s.gain <= 1)) issues.push(`sounds.${name}.gain must be above 0 and at most 1`);
  }
  const need = (id, where) => { if (!sounds[id]) issues.push(`${where}: no sound called "${id}"`); };
  for (const k of SURFACES) { if (!book.surfaces?.[k]) issues.push(`surfaces.${k} is missing`); else need(book.surfaces[k], `surfaces.${k}`); }
  for (const k of EVENTS) { if (!book.events?.[k]) issues.push(`events.${k} is missing`); else need(book.events[k], `events.${k}`); }
  need('ability', 'fallback');
  for (const id of abilityIds) if (!sounds[`ability-${id}`]) issues.push(`ability "${id}" has no sound "ability-${id}" (the generic "ability" sound will play)`);
  const loopOrScatter = (o, where) => {
    if ((o.loop === undefined) === (o.scatter === undefined)) issues.push(`${where}: needs exactly one of "loop" or "scatter"`);
    if (o.loop) { if (!Array.isArray(o.loop) || !o.loop.length) issues.push(`${where}.loop: needs a list of layers`); else o.loop.forEach((l, i) => checkLayer(l, `${where}.loop[${i}]`, issues, true)); }
    if (o.scatter) { if (!Array.isArray(o.scatter) || !o.scatter.length) issues.push(`${where}.scatter: needs a list of sound names`); else o.scatter.forEach((n) => need(n, `${where}.scatter`)); if (!(Array.isArray(o.every) && o.every.length === 2 && o.every[0] > 0 && o.every[1] >= o.every[0])) issues.push(`${where}.every must be [min, max] seconds`); }
  };
  for (const [id, a] of Object.entries(book.ambience ?? {})) {
    if (!DRIVES.includes(a.drive)) issues.push(`ambience.${id}.drive must be one of ${DRIVES}`);
    if (!(isNum(a.level) && a.level > 0 && a.level <= 1)) issues.push(`ambience.${id}.level must be above 0 and at most 1`);
    loopOrScatter(a, `ambience.${id}`);
  }
  for (const [id, e] of Object.entries(book.emitters ?? {})) {
    if (!(isNum(e.radius) && e.radius >= 2)) issues.push(`emitters.${id}.radius must be at least 2 m`);
    if (!(isNum(e.level) && e.level > 0 && e.level <= 1)) issues.push(`emitters.${id}.level must be above 0 and at most 1`);
    loopOrScatter(e, `emitters.${id}`);
  }
  return issues;
}

/** Counts footsteps from distance walked. Pure: feed it metres moved each frame. */
export class StrideClock {
  constructor(stride = 1.9, sprintStride = 2.5) { this.stride = stride; this.sprintStride = sprintStride; this.acc = 0; this.left = false; }
  /** Returns the number of steps taken this frame (0 or 1 in practice). Airborne frames reset the stride. */
  update(dist, grounded, sprinting) {
    if (!grounded) { this.acc = 0; return 0; }
    this.acc += dist;
    const s = sprinting ? this.sprintStride : this.stride;
    if (this.acc < s) return 0;
    this.acc -= s; this.left = !this.left;
    return 1;
  }
}

/** How loud each ambience bed should be (0..1) from where the player is. */
export function ambienceDrive({ y, waterLevel, heightScale, daylight, sprinting = false, inWater = false }) {
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const above = y - waterLevel;
  const wind = clamp01(0.18 + 0.7 * clamp01(above / (heightScale * 0.7)) + (sprinting ? 0.08 : 0));
  const sea = inWater ? 1 : clamp01(1 - above / 14);
  return { wind, sea, day: clamp01(daylight), night: clamp01(1 - daylight) };
}

export const nextDelay = (every, rand = Math.random) => every[0] + (every[1] - every[0]) * rand();

/** Facts about a rendered sound, for the check tool and the stage page. `samples` are mono floats. */
export function analyse(samples, sampleRate) {
  let peak = 0, sum = 0;
  for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; sum += samples[i] * samples[i]; }
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  let last = 0; const floor = Math.max(peak * 0.001, 1e-6); // 60 dB below its own peak
  for (let i = samples.length - 1; i >= 0; i--) if (Math.abs(samples[i]) > floor) { last = i; break; }
  let nan = false; for (let i = 0; i < samples.length; i += 1) if (!Number.isFinite(samples[i])) { nan = true; break; }
  return { peak, rms, seconds: last / sampleRate, nan };
}
