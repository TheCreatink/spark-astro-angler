// Tests for the objective radar. Run: node tools/test-radar.mjs
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { radar, checkRadar } from '../src/radar/radar.js';

const j = (f) => JSON.parse(readFileSync(new URL(`../grimoire/${f}.json`, import.meta.url)));
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const st = (o = {}) => ({ flags: o.flags ?? {}, dir: o.dir ?? null, pack: o.pack ?? {},
  flag: (id) => st_flags(o)[id], has: (i, k = 1) => (o.pack?.[i] ?? 0) >= k, currentDirective: () => o.dir ?? null, ability: () => false });
const st_flags = (o) => o.flags ?? {};
const world = {
  pois: [{ id: 'hall', name: 'Hall', pos: { x: 0, z: -50 } }],
  anchors: { gate: { x: 30, z: 0 } },
  pickups: [{ flag: 'a', item: 'cell', id: 'c1', group: 'cells', pos: { x: -20, z: 0 } }, { flag: 'b', item: 'cell', id: 'c2', group: 'cells', pos: { x: 0, z: 10 } }, { flag: 'c', item: 'scrap', id: 's1', pos: { x: 5, z: 5 } }],
};
const look = (yaw = 0, x = 0, z = 0) => ({ x, z, yaw });

t('a target straight ahead is at the top of the scope, a target to the right is on the right', () => {
  const r = radar({ range: 100, targets: [{ poi: 'hall' }, { anchor: 'gate', label: 'Gate' }] }, st(), world, look());
  const hall = r.blips.find((b) => b.label === 'Hall'), gate = r.blips.find((b) => b.label === 'Gate');
  near(hall.nx, 0); near(hall.ny, -0.5); near(gate.nx, 0.3); near(gate.ny, 0);
});
t('the scope turns with the player: after turning left a target on the left comes ahead', () => {
  // yaw +90 degrees faces -x; a pickup at x = -20 is then straight ahead
  const r = radar({ range: 100, targets: [{ pickup: { id: 'c1' }, label: 'Cell' }] }, st(), world, look(Math.PI / 2));
  near(r.blips[0].nx, 0); near(r.blips[0].ny, -0.2);
});
t('behind the player is the bottom of the scope', () => {
  const r = radar({ range: 100, targets: [{ pickup: { id: 'c2' } }] }, st(), world, look());
  near(r.blips[0].ny, 0.1);
});
t('a target past the range is pinned to the rim and marked as an edge blip', () => {
  const r = radar({ range: 30, targets: [{ poi: 'hall' }] }, st(), world, look());
  assert.equal(r.blips[0].edge, true); near(Math.hypot(r.blips[0].nx, r.blips[0].ny), 1); near(r.blips[0].dist, 50);
});
t('targets follow the objective: only the ones whose conditions hold are shown', () => {
  const defs = { targets: [{ poi: 'hall', when: [{ directive: 'one' }] }, { anchor: 'gate', label: 'G', when: [{ directive: 'two' }] }] };
  assert.deepEqual(radar(defs, st({ dir: 'one' }), world, look()).blips.map((b) => b.label), ['Hall']);
  assert.deepEqual(radar(defs, st({ dir: 'two' }), world, look()).blips.map((b) => b.label), ['G']);
  assert.deepEqual(radar(defs, st({ dir: 'three' }), world, look()).blips, []);
});
t('a pickup group shows every cell that is still lying about, and not the ones already taken', () => {
  const defs = { targets: [{ pickup: { group: 'cells' }, label: 'Power cell' }] };
  assert.equal(radar(defs, st(), world, look()).blips.length, 2);
  const r = radar(defs, st(), world, look(), (f) => f === 'a');
  assert.deepEqual(r.blips.map((b) => b.x), [0]);
});
t('pickups can be asked for by item as well', () => {
  const r = radar({ targets: [{ pickup: { item: 'scrap' } }] }, st(), world, look());
  assert.equal(r.blips.length, 1); assert.equal(r.blips[0].label, 'scrap');
});
t('the nearest blip comes first', () => {
  const r = radar({ targets: [{ poi: 'hall' }, { anchor: 'gate', label: 'G' }, { at: [1, 1], label: 'Near' }] }, st(), world, look());
  assert.deepEqual(r.blips.map((b) => b.label), ['Near', 'G', 'Hall']);
});
t('the radar stays dark until it is unlocked', () => {
  const defs = { unlock: [{ flag: 'radar-online' }], targets: [{ poi: 'hall' }] };
  assert.deepEqual(radar(defs, st(), world, look()), { on: false, range: 100, blips: [] });
  assert.equal(radar(defs, st({ flags: { 'radar-online': true } }), world, look()).blips.length, 1);
});
t('a radar with no targets defined is not drawn at all', () => {
  assert.equal(radar({ range: 100, targets: [] }, st(), world, look()).on, false); assert.equal(radar({}, st(), world, look()).on, false);
  assert.equal(radar({ targets: [{ poi: 'hall', when: [{ flag: 'never' }] }] }, st(), world, look()).on, true); // targets exist, none active now: an empty scope
});
t('a target that is not in the world is skipped without an error', () => {
  assert.deepEqual(radar({ targets: [{ poi: 'nowhere' }, { anchor: 'nowhere' }] }, st(), world, look()).blips, []);
});
t('the checker catches mistakes', () => {
  const bad = { range: -1, unlock: [{ wobble: 1 }], targets: [
    {}, { poi: 'x', anchor: 'y' }, { poi: 'ghost', when: [] }, { anchor: 'moon', when: [] }, { at: [1], when: [] },
    { pickup: { group: 'g', item: 'scrap' }, when: [] }, { pickup: { item: 'unobtainium' }, when: [] }, { poi: 'hall', when: [{ directive: 'nope' }] }, { at: [0, 0] }] };
  const r = checkRadar(bad, { items: { scrap: {} }, directives: ['one'], anchors: ['gate'], pois: ['hall'] }), all = [...r.errors, ...r.warnings].join('\n');
  for (const w of ['range must be', 'a condition needs exactly one', 'give exactly one of', 'is not a known place', 'is not a known anchor', 'at must be [x, z]', 'pickup needs exactly one', 'no item called "unobtainium"', 'no directive stage called "nope"', 'has no "when"', 'has no label']) assert.ok(all.includes(w), `missing: ${w}\n${all}`);
  assert.deepEqual(checkRadar({ targets: 3 }).errors, ['radar: targets must be a list']);
});
t('the shipped radar is valid, with no warnings', () => {
  const spark = existsSync(new URL('../spark.json', import.meta.url)); // a spark's places come from its level, which the checker cannot see
  const r = checkRadar(j('radar'), { items: j('items'), directives: Object.keys(j('directives').stages), ...(spark ? {} : { anchors: ['rock-arch', 'stones', 'spawn', 'hamlet', 'ruin'], pois: ['hamlet', 'ruin', 'ember-shrine', 'watchtower', 'stones'] }) });
  assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
});
console.log(`\n${n} tests passed`);
