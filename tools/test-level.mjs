// Tests for hand-laid levels: the ground rules, the checker, and every level shipped in grimoire/levels/.
// Run: node tools/test-level.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { makeNoise2D } from '../src/core/noise.js';
import { sdf, levelHeight, levelPaint, choosePickups, yawToward, checkLevel, levelIds } from '../src/world/level.js';

const j = (f) => JSON.parse(readFileSync(new URL(`../grimoire/${f}`, import.meta.url)));
const items = Object.keys(j('items.json')).filter((k) => !k.startsWith('_')), models = j('armoury/index.json').models;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };
const noise = makeNoise2D(1), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

t('shapes: signed distance is negative inside, zero on the edge, and a turned rect turns', () => {
  const r = { shape: 'rect', x: 0, z: 0, w: 10, d: 4 }, c = { shape: 'circle', x: 5, z: 5, r: 2 };
  assert.ok(sdf(r, 0, 0) < 0); assert.equal(sdf(r, 5, 0), 0); assert.equal(sdf(r, 8, 0), 3); assert.equal(Math.round(sdf(c, 5, 9) * 100) / 100, 2);
  assert.ok(Math.abs(sdf({ ...r, rot: Math.PI / 2 }, 0, 5)) < 1e-9); // quarter turn: the long side now runs along z
});
const T = { base: -6, features: [{ shape: 'rect', x: 0, z: 0, w: 20, d: 20, h: 2.4, fall: 2 }, { shape: 'circle', x: 0, z: 0, r: 3, add: -1, fall: 1 }] };
t('height: base outside, the feature height inside, a smooth ramp over `fall`, and `add` raises or digs', () => {
  near(levelHeight(T, noise, 50, 50), -6);
  near(levelHeight(T, noise, 8, 8), 2.4);
  near(levelHeight(T, noise, 0, 0), 1.4);                       // the dip in the middle
  const ramp = [0, 0.5, 1, 1.5, 2].map((d) => levelHeight(T, noise, 10 + d, 8));
  for (let i = 1; i < ramp.length; i++) assert.ok(ramp[i] < ramp[i - 1]);
  assert.ok(Math.abs(ramp[0] - 2.4) < 1e-9 && Math.abs(ramp[4] - -6) < 1e-9);
});
t('a drop with fall 0 is a cliff of about the feature height within a metre', () => {
  const C = { base: -7.6, features: [{ shape: 'rect', x: 0, z: 0, w: 10, d: 10, h: 2.4, fall: 0 }] };
  assert.ok(levelHeight(C, noise, 5, 0) > 2.3 && levelHeight(C, noise, 5.2, 0) < -7);
});
t('relief adds a little noise to the base only where no feature has flattened it', () => {
  const R = { base: 0, relief: 1, features: [{ shape: 'rect', x: 0, z: 0, w: 10, d: 10, h: 3, fall: 0 }] };
  near(levelHeight(R, noise, 1, 1), 3); assert.notEqual(levelHeight(R, noise, 40, 40), 0);
});
t('paint: the last shape wins, then the level default, then nothing', () => {
  const P = { kind: 'sand', paint: [{ shape: 'rect', x: 0, z: 0, w: 10, d: 10, kind: 'rock' }, { shape: 'circle', x: 0, z: 0, r: 2, kind: 'grass', color: 'moss' }] };
  assert.equal(levelPaint(P, 0, 0).kind, 'grass'); assert.equal(levelPaint(P, 4, 4).kind, 'rock'); assert.equal(levelPaint(P, 40, 40).kind, 'sand'); assert.equal(levelPaint({}, 0, 0), null);
});
t('choosing pickups: the right count per group, stable for a seed, different seeds differ, other pickups untouched', () => {
  const L = { pickups: ['a', 'b', 'c', 'd'].map((id) => ({ id, group: 'g' })).concat([{ id: 'solo' }]), choose: [{ group: 'g', count: 2 }] };
  const s1 = choosePickups(L, 7); assert.equal(s1.size, 2); assert.ok(!s1.has('solo'));
  assert.deepEqual([...choosePickups(L, 7)], [...s1]);
  const seen = new Set(); for (let sd = 1; sd < 40; sd++) seen.add([...choosePickups(L, sd)].sort().join());
  assert.ok(seen.size > 3, 'different seeds should choose different sites');
});
t('facing a point gives the yaw the player uses', () => {
  assert.ok(Math.abs(yawToward(0, 0, 5, 3) - Math.atan2(-5, -3)) < 1e-12);
});
t('levelIds lists anchors (spawn, named anchors, props with an id) and points of interest', () => {
  const r = levelIds({ anchors: { city: { x: 0, z: 0 } }, props: [{ model: 'crate', at: [0, 0] }, { id: 'depot', model: 'crate', at: [1, 1] }], pois: [{ id: 'overlook' }] });
  assert.deepEqual(r.anchors, ['spawn', 'city', 'depot']); assert.deepEqual(r.pois, ['overlook']);
  assert.deepEqual(levelIds({}), { anchors: ['spawn'], pois: [] });
});
t('the checker catches mistakes', () => {
  const bad = { world: { size: 100 }, terrain: { features: [{ shape: 'blob' }, { shape: 'rect', x: 0, z: 0, w: 5, d: 5 }], paint: [{ shape: 'circle', x: 0, z: 0, r: 1, kind: 'lava' }] },
    props: [{ model: 'ghost', at: [0, 0] }, { model: 'crate', at: [90, 0], id: 'x' }, { model: 'crate', at: [1, 1], id: 'x' }],
    pois: [{ id: 'p', at: [0, 0], radius: 0 }], pickups: [{ id: 'a', item: 'unobtainium', at: [0, 0], group: 'g' }, { id: 'a', item: 'scrap', at: [1, 1] }],
    choose: [{ group: 'g', count: 3 }, { group: 'nope', count: 1 }] };
  const all = checkLevel(bad, { models, items }).errors.join('\n');
  for (const w of ['terrain.base', 'shape must be', 'needs "h"', 'kind must be', 'spawn needs', 'no model called "ghost"', 'outside the world', 'duplicate id "x"', 'radius must be', 'no item called "unobtainium"', 'duplicate pickup id', 'count must be 0 to 1', 'no pickups are in group "nope"']) assert.ok(all.includes(w), `missing: ${w}\n${all}`);
});
const dir = new URL('../grimoire/levels/', import.meta.url);
for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith('.json')) : []) {
  t(`shipped level ${f} is valid`, () => {
    const L = j(`levels/${f}`), r = checkLevel(L, { models, items });
    assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
    const sp = L.spawn; assert.ok(levelHeight(L.terrain, noise, sp.x, sp.z) > (L.world?.waterLevel ?? 0) + 0.5, 'the spawn is above water');
  });
}
console.log(`\n${n} tests passed`);
