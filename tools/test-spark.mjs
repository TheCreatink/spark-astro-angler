// Tests for how a spark takes in a newer kit (tools/lib/spark-merge.mjs). Run: node tools/test-spark.mjs
import assert from 'node:assert/strict';
import { merge3, planGrimoire, planKitFiles, isKitOwned, isGrimoire, isSkipped, fmt } from './lib/spark-merge.mjs';

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };
const J = (o) => fmt(o);

t('a part only the kit changed is taken; a part only the spark changed is kept', () => {
  const base = { a: 1, b: 2 }, kit = { a: 9, b: 2 }, spark = { a: 1, b: 5 };
  const m = merge3(base, kit, spark); assert.deepEqual(m.value, { a: 9, b: 5 }); assert.deepEqual(m.conflicts, []);
});
t('new keys from both sides arrive, deep down', () => {
  const base = { sounds: { x: 1 } }, kit = { sounds: { x: 1, plate: 2 } }, spark = { sounds: { x: 1, mine: 3 } };
  assert.deepEqual(merge3(base, kit, spark).value, { sounds: { x: 1, mine: 3, plate: 2 } });
});
t('the same part changed two ways is a conflict, and the spark wins until you decide', () => {
  const m = merge3({ gain: 1 }, { gain: 2 }, { gain: 3 });
  assert.deepEqual(m.value, { gain: 3 }); assert.deepEqual(m.conflicts, ['gain']);
});
t('a spark that removed something the kit left alone keeps it removed', () => {
  const m = merge3({ a: 1, b: 2 }, { a: 1, b: 2 }, { a: 1 }); assert.deepEqual(m.value, { a: 1 }); assert.deepEqual(m.conflicts, []);
});
t('a kit removal of something the spark never touched removes it', () => {
  assert.deepEqual(merge3({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 2 }).value, { a: 1 });
});
t('removed by the spark but changed by the kit is a conflict', () => {
  const m = merge3({ a: 1 }, { a: 2 }, {}); assert.deepEqual(m.conflicts, ['a']);
});
t('index lists gain what the kit added and keep what the spark added, in the spark order', () => {
  const m = merge3({ models: ['a', 'b'] }, { models: ['a', 'b', 'gate'] }, { models: ['b', 'mine', 'a'] }, { lists: true });
  assert.deepEqual(m.value, { models: ['b', 'mine', 'a', 'gate'] }); assert.deepEqual(m.conflicts, []);
  assert.deepEqual(merge3({ x: ['a'] }, { x: ['a', 'b'] }, { x: ['c'] }).conflicts, ['x']); // not an index: arrays are atoms
});
const plan = (kit, base, spark) => Object.fromEntries(planGrimoire({ kit, base, spark }).map((a) => [a.path, a]));
t('new kit files are added; files the spark deleted stay deleted', () => {
  const p = plan({ 'grimoire/new.json': '{}', 'grimoire/old.json': '{}' }, { 'grimoire/old.json': '{}' }, {});
  assert.equal(p['grimoire/new.json'].action, 'add'); assert.equal(p['grimoire/old.json'].action, 'gone');
});
t('files the spark never edited are updated; files only the spark edited are left', () => {
  const p = plan({ 'grimoire/a.json': J({ v: 2 }), 'grimoire/b.json': J({ v: 1 }) }, { 'grimoire/a.json': J({ v: 1 }), 'grimoire/b.json': J({ v: 1 }) }, { 'grimoire/a.json': J({ v: 1 }), 'grimoire/b.json': J({ v: 7 }) });
  assert.equal(p['grimoire/a.json'].action, 'update'); assert.equal(p['grimoire/b.json'], undefined);
});
t('both edited, different parts: merged into one file', () => {
  const p = plan({ 'grimoire/songbook.json': J({ sounds: { a: 1, plate: 2 } }) }, { 'grimoire/songbook.json': J({ sounds: { a: 1 } }) }, { 'grimoire/songbook.json': J({ sounds: { a: 5 } }) });
  const a = p['grimoire/songbook.json']; assert.equal(a.action, 'merge'); assert.deepEqual(JSON.parse(a.text), { sounds: { a: 5, plate: 2 } });
});
t('both edited the same part: conflict, with the kit version offered and the rest merged', () => {
  const p = plan({ 'grimoire/x.json': J({ a: 2, c: 1 }) }, { 'grimoire/x.json': J({ a: 1 }) }, { 'grimoire/x.json': J({ a: 3 }) });
  const a = p['grimoire/x.json']; assert.equal(a.action, 'conflict'); assert.deepEqual(a.conflicts, ['a']); assert.deepEqual(JSON.parse(a.text), { a: 3, c: 1 }); assert.ok(a.incoming);
});
t('with no earlier kit version to compare, a differing file is a conflict, never overwritten', () => {
  const a = planGrimoire({ kit: { 'grimoire/x.json': J({ a: 2 }) }, base: null, spark: { 'grimoire/x.json': J({ a: 1 }) } })[0];
  assert.equal(a.action, 'conflict'); assert.equal(a.text, undefined);
});
t('briefs are not part of a spark, but the briefs README is', () => {
  assert.ok(isSkipped('grimoire/briefs/signpost.md')); assert.ok(!isSkipped('grimoire/briefs/README.md')); assert.ok(isGrimoire('grimoire/briefs/README.md'));
  assert.ok(isSkipped('tools/out/x.png')); assert.ok(isKitOwned('src/main.js')); assert.ok(!isKitOwned('spark/index.js')); assert.ok(!isKitOwned('grimoire/items.json'));
});
t('kit files are written when they differ, removed when the kit dropped them, and local edits are flagged', () => {
  const r = planKitFiles({ kitHashes: { 'src/a.js': 'h2', 'src/b.js': 'h1' }, lastOwned: { 'src/a.js': 'h1', 'src/b.js': 'h1', 'src/gone.js': 'h1' }, localHashes: { 'src/a.js': 'edited', 'src/b.js': 'h1', 'src/gone.js': 'h1' } });
  assert.deepEqual(r.write, ['src/a.js']); assert.deepEqual(r.remove, ['src/gone.js']); assert.deepEqual(r.edited, ['src/a.js']);
});
console.log(`\n${n} tests passed`);
