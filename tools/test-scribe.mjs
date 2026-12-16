// Tests for the Scribe: the shipped scrolls, and the rules for conditions, effects, dialogue and the journal.
// Run: node tools/test-scribe.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { worldIds } from './world-ids.mjs';
import { check, preflight, apply, Dialogue, Scribe, checkScrolls } from '../src/scribe/scribe.js';

const j = (f) => JSON.parse(readFileSync(new URL(`../grimoire/${f}.json`, import.meta.url)));
const index = j('scrolls/index'), scrolls = index.scrolls.map((id) => j(`scrolls/${id}`));
const items = j('items'), abilities = j('abilities');
const POIS = worldIds().pois;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };
// Tests of the kit's example conversation. A spark that has written its own scrolls (or none) skips them.
const kitScroll = scrolls.some((s) => s.id === 'stones-listener');
const tKit = (name, fn) => (kitScroll ? t(name, fn) : console.log('skip', name, '(this spark has no stones-listener scroll)'));

// A tiny stand-in for the game: flags, a pack of 3 slots, abilities.
function world({ cap = 3, have = {}, flags = {}, abil = [] } = {}) {
  const st = {
    flags: { ...flags }, pack: { ...have }, toasts: [], sounds: [],
    flag: (id) => st.flags[id], setFlag: (id, v) => { if (v) st.flags[id] = true; else delete st.flags[id]; },
    has: (id, k = 1) => (st.pack[id] ?? 0) >= k,
    fits: (id, k = 1) => Math.max(0, Math.min(k, cap - Object.values(st.pack).reduce((a, b) => a + b, 0))),
    give: (id, k = 1) => { const f = st.fits(id, k); if (f) st.pack[id] = (st.pack[id] ?? 0) + f; return f; },
    take: (id, k = 1) => { st.pack[id] -= k; if (st.pack[id] <= 0) delete st.pack[id]; },
    ability: (id) => abil.includes(id), toast: (x) => st.toasts.push(x), sound: (x) => st.sounds.push(x), itemName: (id) => items[id]?.name ?? id,
  };
  return st;
}

t('the shipped scrolls are valid, with no warnings', () => {
  const r = checkScrolls(scrolls, { items, abilities, pois: POIS });
  assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
  assert.equal(new Set(index.scrolls).size, index.scrolls.length);
});
t('the checker catches mistakes', () => {
  const bad = [
    { id: 'a', type: 'note', title: '', text: 'x', at: 'nowhere' },
    { id: 'a', type: 'note', title: 'dup', text: 'x', style: 'neon' },
    { id: 'd', type: 'dialogue', start: 'one', nodes: {
      one: { say: 'hi', speaker: 'X', choices: [{ text: 'go', next: 'ghost', if: [{ has: 'unobtainium' }], do: [{ give: 'scrap' }, { frobnicate: 1 }] }] },
      two: { say: 'lonely', speaker: 'X', next: 'one', choices: [{ text: 'a' }] } } },
    { id: 'f', type: 'dialogue', found: { near: 'spawn', range: [1, 2] }, start: 'x', nodes: { x: { say: 'x', speaker: 'Y' } } },
  ];
  const msg = checkScrolls(bad, { items, abilities, pois: POIS }); const all = [...msg.errors, ...msg.warnings].join('\n');
  for (const want of ['needs a title', 'does not exist ("nowhere")', 'duplicate id', 'style must be', 'missing node "ghost"', 'no item called "unobtainium"', 'exactly one of set', 'not both', 'nothing leads here', 'only notes can be found']) assert.ok(all.includes(want), `missing: ${want}\n${all}`);
});
t('conditions: flags, items, abilities, not, any, lists mean AND', () => {
  const st = world({ have: { lantern: 1 }, flags: { a: true }, abil: ['dash'] });
  assert.ok(check([{ flag: 'a' }, { has: 'lantern' }, { ability: 'dash' }], st));
  assert.ok(!check([{ flag: 'a' }, { noFlag: 'a' }], st));
  assert.ok(check({ not: { has: 'tonic' } }, st) && check({ any: [{ flag: 'zzz' }, { lacks: 'tonic' }] }, st));
  assert.ok(!check({ has: 'lantern', n: 2 }, st)); assert.ok(check(undefined, st)); assert.throws(() => check({ wat: 1 }, st));
});
t('effects: preflight refuses when the pack is full, and changes nothing', () => {
  const st = world({ cap: 1, have: { scrap: 1 } });
  const r = preflight([{ set: 'x' }, { give: 'crystal' }], st);
  assert.equal(r.ok, false); assert.equal(r.reason, 'Your pack is full.'); assert.deepEqual(st.flags, {});
  assert.equal(preflight([{ take: 'tonic' }], st).ok, false); assert.equal(preflight([{ take: 'scrap' }], st).ok, true);
  const free = world(); apply([{ set: 'x' }, { give: 'crystal', n: 2 }, { toast: 'hello' }, { sound: 'pickup' }, { clear: 'x' }], free);
  assert.equal(free.pack.crystal, 2); assert.equal(free.flag('x'), undefined); assert.deepEqual(free.sounds, ['pickup']); assert.ok(free.toasts.includes('hello'));
});
tKit('dialogue: the stones, from first meeting to the gift', () => {
  const scroll = scrolls.find((s) => s.id === 'stones-listener');
  const st = world({ have: { lantern: 1 } }), d = new Dialogue(scroll, st);
  let v = d.view(); assert.equal(v.speaker, 'The Listener'); assert.match(v.lines[0], /Warm hands/);
  assert.deepEqual(v.choices.map((c) => c.text), ['Who is speaking?', 'What is this place?', 'I brought a light.', 'Leave quietly.']);
  assert.ok(d.choose(0)); v = d.view(); assert.equal(v.canContinue, true); assert.match(v.lines[0], /keeping/);
  assert.ok(d.advance()); assert.equal(d.view().choices.length, 4);       // back at the start
  assert.ok(d.choose(2));                                                  // "I brought a light"
  assert.equal(st.pack.crystal, 1); assert.equal(st.flag('stones-gift'), true);
  assert.ok(d.advance()); v = d.view(); assert.match(v.lines[0], /quiet now/);
  assert.deepEqual(v.choices.map((c) => c.text), ['What is this place?', 'Leave quietly.']);
  assert.ok(d.choose(1)); assert.equal(d.view().ended, true);
  // Meeting again: the gift is remembered, and the light choice is gone.
  const again = new Dialogue(scroll, st); assert.match(again.view().lines[0], /quiet now/);
});
tKit('dialogue: a full pack stops the gift and says why; no light, no option', () => {
  const scroll = scrolls.find((s) => s.id === 'stones-listener');
  const full = world({ cap: 1, have: { lantern: 1 } }), d = new Dialogue(scroll, full);
  assert.equal(d.choose(2), false); assert.equal(d.view().notice, 'Your pack is full.');
  assert.equal(full.flag('stones-gift'), undefined); assert.match(d.view().lines[0], /Warm hands/);   // still at the start
  const dark = new Dialogue(scroll, world()); assert.deepEqual(dark.view().choices.map((c) => c.text), ['Who is speaking?', 'What is this place?', 'Leave quietly.']);
});
t('notes: first read sets the flag and runs effects once; the journal keeps index order', () => {
  const st = world(), list = [
    { id: 'n1', type: 'note', title: 'One', text: 'a', do: [{ give: 'scrap' }], at: 'hamlet' },
    { id: 'n2', type: 'note', title: 'Two', text: 'b', at: 'hamlet', if: [{ flag: 'late' }] },
    { id: 'd1', type: 'dialogue', start: 's', nodes: { s: { say: 'x', speaker: 'Q' } } },
    { id: 'n3', type: 'note', title: 'Three', text: 'c' }];
  const s = new Scribe(list, st);
  assert.equal(s.at('hamlet').id, 'n1'); st.setFlag('late', true); assert.equal(s.at('hamlet').id, 'n1'); // first in order wins
  assert.equal(s.at('ruin'), null);
  assert.equal(s.open('n3').firstRead, true); assert.equal(s.open('n3').firstRead, false);
  const r = s.open('n1'); assert.equal(r.firstRead, true); assert.equal(st.pack.scrap, 1); s.open('n1'); assert.equal(st.pack.scrap, 1);
  const jr = s.journal(); assert.deepEqual(jr.entries.map((e) => e.id), ['n1', 'n3']); assert.equal(jr.total, 3);
  assert.equal(s.open('nope'), null); assert.equal(s.open('d1').kind, 'dialogue');
});
t('shipped scrolls: places exist for every bound scroll, and notes found lying around name a nearby spot', () => {
  for (const s of scrolls) { if (s.at) assert.ok(POIS.includes(s.at)); if (s.found) assert.ok(['spawn', ...POIS].includes(s.found.near)); }
  if (kitScroll) assert.ok(scrolls.filter((s) => s.found).length >= 2); // the kit's own example has found pages
});
console.log(`\n${n} tests passed`);
