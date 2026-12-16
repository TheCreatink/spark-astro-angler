// The Bard's synthesiser: turns a sound description from the songbook into Web Audio nodes.
// Works on any AudioContext, including an OfflineAudioContext, so sounds can be rendered and measured.
import { asPair, soundSeconds } from './rules.js';

/** A looping buffer of white, pink or brown noise. */
export function makeNoise(ctx, kind, seconds = 2, seed = 1) {
  const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  let s = seed >>> 0 || 1; const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1; };
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const w = rnd();
    if (kind === 'white') d[i] = w * 0.6;
    else if (kind === 'pink') { // Paul Kellet's filter
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; } // brown
  }
  // Cross-fade the ends so the loop has no click.
  const f = Math.min(2000, n >> 3);
  for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }
  return buf;
}

export function makeNoiseSet(ctx) { return { white: makeNoise(ctx, 'white', 2, 11), pink: makeNoise(ctx, 'pink', 2, 22), brown: makeNoise(ctx, 'brown', 2, 33) }; }

function filterNode(ctx, f, t, rate, dur) {
  const node = ctx.createBiquadFilter();
  node.type = f.type; node.Q.value = f.q ?? 1;
  const [a, b] = asPair(f.freq);
  node.frequency.setValueAtTime(a * rate, t);
  if (b !== a) node.frequency.exponentialRampToValueAtTime(b * rate, t + dur);
  return node;
}

/** One layer of a one-shot, starting `t` (+ its own delay). Returns the time it ends. */
export function playLayer(ctx, out, noises, l, t, rate = 1, gainMul = 1, rand = Math.random) {
  const at = t + (l.at ?? 0), a = l.env?.a ?? 0.005, d = l.env?.d ?? 0.1, end = at + a + d;
  let src;
  if (l.noise) {
    src = ctx.createBufferSource(); src.buffer = noises[l.noise]; src.loop = true; src.playbackRate.value = rate;
  } else {
    src = ctx.createOscillator(); src.type = l.tone;
    const [f0, f1] = asPair(l.freq);
    src.frequency.setValueAtTime(f0 * rate, at);
    if (f1 !== f0) src.frequency.exponentialRampToValueAtTime(f1 * rate, end);
    if (l.detune) src.detune.value = l.detune;
  }
  let node = src;
  for (const f of [l.filter, l.filter2]) if (f) { const fn = filterNode(ctx, f, at, rate, a + d); node.connect(fn); node = fn; }
  const env = ctx.createGain(), g = Math.max(0.0001, l.gain * gainMul);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(g, at + a);
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  node.connect(env); env.connect(out);
  if (l.noise) src.start(at, rand() * 1.5); else src.start(at);
  src.stop(end + 0.05);
  src.onended = () => { try { env.disconnect(); } catch { /* already gone */ } };
  return end;
}

/** Play a whole sound. `rate` shifts pitch, `gainMul` scales loudness. Returns when it ends (context time). */
export function playSound(ctx, out, noises, sound, t, rate = 1, gainMul = 1, rand = Math.random) {
  let end = t;
  const g = gainMul * (sound.gain ?? 1);
  for (const l of sound.layers) end = Math.max(end, playLayer(ctx, out, noises, l, t, rate, g, rand));
  return end;
}

/** A continuous layer group (an ambience bed or a hum). Returns { gain, stop() }; `gain` is the master of the group. */
export function startLoop(ctx, out, noises, layers) {
  const master = ctx.createGain(); master.gain.value = 0; master.connect(out);
  const stops = [];
  for (const l of layers) {
    let src;
    if (l.noise) { src = ctx.createBufferSource(); src.buffer = noises[l.noise]; src.loop = true; }
    else { src = ctx.createOscillator(); src.type = l.tone; src.frequency.value = asPair(l.freq)[0]; if (l.detune) src.detune.value = l.detune; }
    let node = src, firstFilter = null;
    for (const f of [l.filter, l.filter2]) if (f) { const fn = ctx.createBiquadFilter(); fn.type = f.type; fn.Q.value = f.q ?? 1; fn.frequency.value = asPair(f.freq)[0]; node.connect(fn); node = fn; firstFilter ??= fn; }
    const lg = ctx.createGain(), depth = l.lfo?.depth ?? 0;
    lg.gain.value = l.gain * (1 - depth * 0.5);
    node.connect(lg); lg.connect(master);
    if (l.lfo) { // slow swell: an oscillator wobbling the layer's loudness (or its filter, for a sweeping wind)
      const o = ctx.createOscillator(); o.frequency.value = l.lfo.rate; const og = ctx.createGain();
      if (l.lfo.target === 'freq' && firstFilter) { og.gain.value = asPair(l.filter.freq)[0] * depth * 0.5; o.connect(og); og.connect(firstFilter.frequency); }
      else { og.gain.value = l.gain * depth * 0.5; o.connect(og); og.connect(lg.gain); }
      o.start(); stops.push(o);
    }
    src.start(0, l.noise ? Math.random() * 1.5 : 0); stops.push(src);
  }
  return { gain: master, stop() { for (const s of stops) { try { s.stop(); } catch { /* already stopped */ } } try { master.disconnect(); } catch { /* ignore */ } } };
}

/** Render one sound offline to a Float32Array (mono), for measuring. */
export async function renderSound(book, name, sampleRate = 44100, seconds = null) {
  const sound = book.sounds[name];
  const len = seconds ?? Math.min(5, soundSeconds(sound) + 0.5);
  const ctx = new OfflineAudioContext(1, Math.ceil(len * sampleRate), sampleRate);
  playSound(ctx, ctx.destination, makeNoiseSet(ctx), sound, 0, 1, 1, () => 0);
  const buf = await ctx.startRendering();
  return buf.getChannelData(0);
}
