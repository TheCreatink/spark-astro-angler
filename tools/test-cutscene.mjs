// Tests for the Chronicler: scenes and the directive card. Run: node tools/test-cutscene.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Cutscene, Cutscenes, checkCutscenes, aimAt } from '../src/cutscene/cutscene.js';
import { Directives, checkDirectives } from '../src/directive/directive.js';
import { check, apply, checkScrolls } from '../src/scribe/scribe.js';

const j = (f) => JSON.parse(readFileSync(new URL(`../grimoire/${f}.json`, import.meta.url)));
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };

function game(extra = {}) {
  const st = { flags: {}, log: [], dir: null, pack: {}, ...extra,
    flag: (id) => st.flags[id], setFlag: (id, v) => { if (v) st.flags[id] = true; else delete st.flags[id]; },
    has: (id, k = 1) => (st.pack[id] ?? 0) >= k, count: (id) => st.pack[id] ?? 0, fits: () => 9, give: () => 1, take: () => {}, ability: () => false,
    toast: (x) => st.log.push(['toast', x]), sound: (x) => st.log.push(['sound', x]),
    currentDirective: () => st.dir, setDirective: (id) => { st.dir = id; st.log.push(['directive', id]); }, playCutscene: (id) => st.log.push(['cutscene', id]) };
  return st;
}
const run = (c, secs, dt = 0.1) => { for (let i = 0; i < Math.round(secs / dt); i++) c.update(dt); };

const scene = { duration: 10, events: [
  { at: 1, do: [{ sound: 'boom' }] }, { at: 4, say: 'Hello.', for: 2 }, { at: 5, fade: { to: 1, over: 2 } }, { at: 9, do: [{ set: 'late' }] }, { at: 3, shake: { amp: 1, dur: 1 } } ],
  then: [{ directive: 'two' }], crt: { lines: [{ at: 0.5, text: 'A' }, { at: 2, text: 'B' }], until: 3, fade: 1 },
  camera: [{ t: 0, eye: 0.5, yaw: 0, pitch: 0 }, { t: 4, eye: 1.8, yaw: 1, pitch: 0.2 }, { t: 8, look: [0, 11.7, -10] }] };

t('events fire in order at their time, and the scene ends with its `then`', () => {
  const st = game(), c = new Cutscene('s', scene, st);
  run(c, 0.9); assert.deepEqual(st.log, []);
  run(c, 0.2); assert.deepEqual(st.log, [['sound', 'boom']]);
  run(c, 7.8); assert.equal(st.flags.late, undefined); assert.equal(c.done, false);
  run(c, 0.4); assert.equal(st.flags.late, true); assert.equal(c.done, false);
  run(c, 1.0); assert.equal(c.done, true); assert.deepEqual(st.log.at(-1), ['directive', 'two']);
});
t('skipping cuts the show but still runs every state change, once', () => {
  const st = game(), c = new Cutscene('s', scene, st); run(c, 2);
  assert.ok(c.skip()); assert.equal(c.done, true); assert.equal(st.flags.late, true); assert.equal(st.dir, 'two');
  assert.equal(st.log.filter((l) => l[0] === 'sound').length, 1); assert.equal(c.skip(), false);
  assert.deepEqual(c.view().caption, null); assert.equal(c.view().fade.alpha, 0);
  const locked = new Cutscene('l', { ...scene, skippable: false }, game()); assert.equal(locked.skip(), false); assert.equal(locked.done, false);
});
t('the screen: crt lines appear as their time comes, then the crt fades away', () => {
  const c = new Cutscene('s', scene, game());
  run(c, 0.3); assert.deepEqual(c.view().crt.lines, []);
  run(c, 0.4); assert.deepEqual(c.view().crt.lines, ['A']);
  run(c, 1.5); assert.deepEqual(c.view().crt.lines, ['A', 'B']); assert.equal(c.view().crt.alpha, 1);
  run(c, 1.3); const a = c.view().crt.alpha; assert.ok(a > 0.4 && a < 0.6, `alpha ${a}`);
  run(c, 1); assert.equal(c.view().crt, null);
});
t('captions last as long as they say; fades ramp; shake dies away', () => {
  const c = new Cutscene('s', scene, game());
  run(c, 3.5); const s1 = c.view().shake.map(Math.abs).reduce((a, b) => a + b);
  run(c, 0.9); assert.equal(c.view().caption, 'Hello.'); const s2 = c.view().shake.map(Math.abs).reduce((a, b) => a + b);
  run(c, 1.7); assert.equal(c.view().caption, null); assert.ok(c.view().fade.alpha > 0.4 && c.view().fade.alpha < 0.7);
  run(c, 2); assert.equal(c.view().fade.alpha, 1); assert.ok(s1 > 0 && Math.abs(c.view().shake[0]) < 1e-9);
});
t('camera: the eye rises between keys, and a look point turns the view by the short way', () => {
  const c = new Cutscene('s', scene, game()), ctx = { pos: { x: 0, y: 10, z: 0 }, yaw: 0, pitch: 0 };
  assert.equal(c.sample(ctx).pos[1], 10.5);
  run(c, 2); const mid = c.sample(ctx); assert.ok(mid.pos[1] > 10.5 && mid.pos[1] < 11.8); assert.ok(Math.abs(mid.pos[1] - 11.15) < 1e-9, 'halfway is smooth 0.5');
  run(c, 2); assert.ok(Math.abs(c.sample(ctx).yaw - 1) < 1e-9);
  run(c, 4); const end = c.sample(ctx); assert.ok(Math.abs(end.yaw) < 1e-9 && end.pitch < 0.001 && end.pitch > -0.001); // looking straight at -z from the eye
  assert.equal(new Cutscene('x', { events: [{ at: 0, do: [] }] }, game()).sample(ctx), null);
  const a = aimAt([0, 0, 0], [5, 0, 3]); assert.ok(Math.abs(a.yaw - Math.atan2(-5, -3)) < 1e-12);
  const w = new Cutscene('w', { camera: [{ t: 0, yaw: 3.0 }, { t: 1, yaw: -3.0 }] }, game()); run(w, 0.5, 0.5);
  assert.ok(Math.abs(Math.abs(w.sample({ pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 }).yaw) - Math.PI) < 0.01, 'turns through pi, not through 0');
});
const defs = { startup: 'a', scenes: { a: { duration: 1, events: [{ at: 0, do: [{ cutscene: 'b' }] }] }, b: { duration: 1, events: [{ at: 0.5, do: [{ set: 'b-ran' }] }] }, r: { repeat: true, duration: 1, events: [{ at: 0, do: [{ sound: 'x' }] }] } } };
t('the director plays the startup scene once per save, queues what is asked mid-scene, and remembers', () => {
  const st = game(), d = new Cutscenes(defs, { ...st, playCutscene: (id) => d.play(id) });
  assert.ok(d.startup()); assert.equal(d.active.id, 'a');
  d.update(0.1); assert.deepEqual(d.queue.map((q) => q.id), ['b']);
  d.update(1); assert.equal(d.active.id, 'b'); assert.equal(st.flags['cutscene:a'], true);
  d.update(1.2); assert.equal(d.active, null); assert.equal(st.flags['b-ran'], true); assert.equal(st.flags['cutscene:b'], true);
  assert.equal(d.startup(), false); assert.equal(d.play('b'), false); assert.ok(d.play('b', { force: true }));
  d.skip(); assert.equal(d.active, null);
  assert.ok(d.play('r')); d.update(2); assert.ok(d.play('r'));
  assert.throws(() => d.play('nope'), /No cutscene/);
});
t('skipping a scene lets the queued one start', () => {
  const st = game(), d = new Cutscenes(defs, { ...st, playCutscene: (id) => d.play(id) }); d.startup(); d.update(0.1); d.skip();
  assert.equal(d.active.id, 'b'); assert.equal(st.flags['cutscene:a'], true);
});
t('the cutscene checker catches mistakes', () => {
  const bad = { startup: 'nope', scenes: { s: { events: [{ at: 1, do: [{ cutscene: 'ghost' }] }, { at: 'x', say: 'hi' }, { at: 2, say: 'a', do: [] }, { at: 3, fade: { to: 2 } }, { at: 200, do: [{ sound: 'nosuch' }] }], camera: [{ t: 0, look: [1, 2] }], crt: { lines: [{ text: 'x' }] } }, e: {} } };
  const r = checkCutscenes(bad, { sounds: ['boom'], directives: [] }), all = [...r.errors, ...r.warnings].join('\n');
  for (const w of ['startup: no scene', 'no cutscene called "ghost"', 'needs "at"', 'exactly one of', 'fade.to must be', 'no sound called "nosuch"', 'look must be', 'crt.lines must be', 'nothing happens', 'length must be above 0']) assert.ok(all.includes(w), `missing: ${w}\n${all}`);
});
t('the shipped scenes are valid', () => {
  const book = j('songbook'), dirs = j('directives');
  const r = checkCutscenes(j('cutscenes'), { sounds: Object.keys(book.sounds), events: Object.keys(book.events), directives: Object.keys(dirs.stages) });
  assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
});

// ---- the directive card ----
const D = { start: 'one', stages: {
  one: { label: 'PRIMARY // FISHING', chain: ['EXIT DEPOT', 'FIND WATER', 'FISH', 'FEED PEOPLE'], tasks: [{ text: 'Leave the depot', done: [{ flag: 'out' }] }, { text: 'Power cells', progress: { item: 'cell', of: 2 } }] },
  two: { label: 'REWRITTEN v1.1', chain: ['FIND COMMAND', 'POWER DATA', 'REACH MOON', 'FISH'] } } };
const mk = (st) => { let cur = null; return new Directives(D, { get: () => cur, set: (v) => { cur = v; } }, st); };
t('the first stage appears at once; later stages report what changed in the chain', () => {
  const d = mk(game()); assert.equal(d.id, 'one'); assert.equal(d.view().chain.length, 4);
  const r = d.set('two'); assert.deepEqual(r, { changed: true, from: 'one', to: 'two', fresh: ['FIND COMMAND', 'POWER DATA', 'REACH MOON'] }); // FISH was already there
  assert.deepEqual(d.view(r.fresh).chain.map((c) => c.fresh), [true, true, true, false]);
  assert.equal(d.set('two').changed, false); assert.throws(() => d.set('zzz'), /No directive stage/);
});
t('tasks tick from conditions and from counted items', () => {
  const st = game(), d = mk(st);
  assert.deepEqual(d.view().tasks.map((x) => x.done), [false, false]);
  st.flags.out = true; st.pack.cell = 1; let v = d.view().tasks;
  assert.deepEqual([v[0].done, v[1].done, v[1].have, v[1].of], [true, false, 1, 2]);
  st.pack.cell = 5; assert.equal(d.view().tasks[1].have, 2); assert.equal(d.view().tasks[1].done, true);
});
t('a directive is an effect and a condition in the Scribe, and a store failure never breaks a game without one', () => {
  const st = game(); apply([{ directive: 'two' }, { cutscene: 'a' }], st);
  assert.ok(check([{ directive: 'two' }], st)); assert.ok(!check([{ directive: 'one' }], st)); assert.deepEqual(st.log, [['directive', 'two'], ['cutscene', 'a']]);
  const bare = { flag: () => false, setFlag() {} }; apply([{ directive: 'x' }], bare); assert.ok(!check([{ directive: 'x' }], bare));
  const bad = checkScrolls([{ id: 's', type: 'note', title: 'T', text: ['x'], at: 'p', on: [{ directive: 'nope' }] }], { directives: ['one'] });
  assert.ok(Array.isArray(bad.errors));
});
t('the directive checker catches mistakes', () => {
  const r = checkDirectives({ start: 'zzz', stages: { a: { chain: [] }, b: { label: 'L', chain: ['X', 'X'], tasks: [{ text: '', done: [{ has: 'unobtainium' }] }, { text: 'Cells', progress: { item: 'unobtainium', of: 0 } }, { text: 'Never ticks' }] } } }, { items: { cell: {} } });
  const all = [...r.errors, ...r.warnings].join('\n');
  for (const w of ['no stage called "zzz"', 'needs a label', 'chain must be', 'appears twice', 'needs text', 'no item called "unobtainium"', 'progress.of must be', 'never ticks']) assert.ok(all.includes(w), `missing: ${w}\n${all}`);
});
t('the shipped directives are valid', () => {
  const items = j('items'), r = checkDirectives(j('directives'), { items }); assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
});
console.log(`\n${n} tests passed`);
