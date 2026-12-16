// Tests for the Bard's rules and the songbook data (no audio needed). Run: node tools/test-bard.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { validateSongbook, StrideClock, ambienceDrive, nextDelay, analyse, soundSeconds, DRIVES } from '../src/bard/rules.js';
import { groundKind } from '../src/world/ground.js';

const j = (f) => JSON.parse(readFileSync(new URL(`../grimoire/${f}.json`, import.meta.url)));
const book = j('songbook'), abilities = Object.keys(j('abilities')).filter((k) => !k.startsWith('_'));
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };

t('the songbook is valid and every ability has its own sound', () => assert.deepEqual(validateSongbook(book, abilities), []));
t('the validator catches mistakes', () => {
  const bad = structuredClone(book);
  bad.sounds['step-grass'].layers[0].gain = 9;
  bad.sounds['step-rock'].layers[0].tone = 'sine'; // noise and tone together
  delete bad.sounds['pickup'];
  bad.surfaces.grass = 'nope';
  bad.ambience.wind.drive = 'moon';
  bad.sounds.long = { layers: [{ tone: 'sine', freq: 440, env: { a: 0.01, d: 6 }, gain: 0.2 }] };
  const msg = validateSongbook(bad, ['dash', 'zzz']).join('\n');
  for (const want of ['gain', 'exactly one of "noise" or "tone"', 'no sound called "pickup"', 'no sound called "nope"', 'drive must be', 'under 4 s', 'ability-zzz']) assert.ok(msg.includes(want), `missing: ${want}\n${msg}`);
});
t('footsteps: one per stride, none in the air, sprint strides are longer', () => {
  const c = new StrideClock(2, 3);
  let steps = 0; for (let i = 0; i < 100; i++) steps += c.update(0.1, true, false);
  assert.equal(steps, 5);                       // 10 m at 2 m
  steps = 0; for (let i = 0; i < 100; i++) steps += c.update(0.1, true, true);
  assert.equal(steps, 3);                       // 10 m at 3 m
  for (let i = 0; i < 50; i++) assert.equal(c.update(0.5, false, false), 0);
  assert.equal(c.acc, 0);                       // landing starts a fresh stride
});
t('ambience: wind rises with height, sea fades inland, day and night trade places', () => {
  const base = { waterLevel: 2, heightScale: 22, daylight: 1 };
  const lo = ambienceDrive({ ...base, y: 3 }), hi = ambienceDrive({ ...base, y: 20 });
  assert.ok(hi.wind > lo.wind); assert.ok(lo.sea > 0.7 && hi.sea === 0);
  assert.equal(ambienceDrive({ ...base, y: 30, inWater: true }).sea, 1);
  const night = ambienceDrive({ ...base, y: 5, daylight: 0 });
  assert.equal(night.day, 0); assert.equal(night.night, 1);
  for (const k of DRIVES) for (const y of [-5, 0, 10, 99]) { const v = ambienceDrive({ ...base, y })[k]; assert.ok(v >= 0 && v <= 1, `${k} ${y}`); }
});
t('nextDelay stays within its range', () => { for (const r of [0, 0.5, 0.999]) { const d = nextDelay([2, 6], () => r); assert.ok(d >= 2 && d <= 6); } });
t('ground kinds: beach, grass, cliff, snow', () => {
  const wl = 2, hs = 22;
  assert.equal(groundKind(2.5, 1, wl, hs), 'sand'); assert.equal(groundKind(8, 0.95, wl, hs), 'grass');
  assert.equal(groundKind(8, 0.6, wl, hs), 'rock'); assert.equal(groundKind(20, 0.95, wl, hs), 'snow'); assert.equal(groundKind(20, 0.3, wl, hs), 'rock');
});
t('analyse spots silence, clipping and length', () => {
  const sr = 1000, x = new Float32Array(2000); for (let i = 0; i < 500; i++) x[i] = Math.sin(i) * 0.5 * (1 - i / 500);
  const a = analyse(x, sr); assert.ok(a.peak > 0.4 && a.peak <= 0.5); assert.ok(a.seconds > 0.4 && a.seconds < 0.5); assert.equal(a.nan, false);
  assert.equal(analyse(new Float32Array(100), sr).peak, 0);
  assert.equal(soundSeconds({ layers: [{ at: 0.5, env: { a: 0.1, d: 0.4 } }] }), 1);
});
console.log(`\n${n} tests passed`);
