// Unit tests for inventory, crafting, abilities and save/load. Run: node tools/test-game.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Game } from '../src/game/game.js';
import { defaultPrefs, sanitizePrefs, loadPrefs, savePrefs, applyPrefs, PREFS_KEY } from '../src/core/prefs.js';

const j = (f) => JSON.parse(readFileSync(new URL(`../grimoire/${f}.json`, import.meta.url)));
const data = (f) => Object.fromEntries(Object.entries(j(f)).filter(([k]) => !k.startsWith('_')));
const mk = (over = {}, mem = new Map()) => {
  const settings = { player: { maxStamina: 100, gravity: 24 }, inventory: { ...j('settings').inventory, ...over } };
  const storage = { mem, getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  return new Game({ items: data('items'), recipes: data('recipes'), abilities: data('abilities'), settings, storage });
};
const fakePlayer = () => ({ stamina: 100, pos: { x: 0, y: 0, z: 0 }, vel: { y: 0 }, yaw: 0, s: { player: { gravity: 24, maxStamina: 100 } }, onGround: true, dashed: null, dash(s, t) { this.dashed = [s, t]; } });
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };

t('every item/recipe/ability reference resolves', () => {
  const items = data('items'), rec = data('recipes'), ab = data('abilities');
  for (const [id, r] of Object.entries(rec)) for (const k of [...Object.keys(r.in), ...Object.keys(r.out)]) assert.ok(items[k], `${id} -> ${k}`);
  for (const [id, i] of Object.entries(items)) { if (i.ability) assert.ok(ab[i.ability], `${id} ability`); for (const g of i.grants ?? []) assert.ok(ab[g], `${id} grants`); }
  for (const [id, a] of Object.entries(ab)) { if (a.consumes) assert.ok(items[a.consumes]); if (a.unlock?.item) assert.ok(items[a.unlock.item]); if (a.unlock?.equipped) assert.ok(items[a.unlock.equipped]); }
});
t('slot style: stacks fill slots', () => {
  const g = mk({ limitStyle: 'slots', slotCount: 2 });
  assert.equal(g.inventory.add('scrap', 20), 20);   // 1 slot (stack 20)
  assert.equal(g.inventory.add('scrap', 5), 5);     // 2nd slot
  assert.equal(g.inventory.add('plank', 1), 0);     // full
  assert.equal(g.inventory.usage().used, 2);
});
t('weight style', () => {
  const g = mk({ limitStyle: 'weight', maxWeight: 3 });
  assert.equal(g.inventory.add('plank', 10), 3);
  assert.equal(g.inventory.add('crystal', 2), 0);
});
t('pouch style: per-type limit', () => {
  const g = mk({ limitStyle: 'pouches', pouches: { resource: 1, tool: 1, consumable: 1, key: 1, gear: 1 } });
  assert.equal(g.inventory.add('scrap', 20), 20);
  assert.equal(g.inventory.add('crystal', 1), 0);   // resource pouch full
  assert.equal(g.inventory.add('tonic', 1), 1);     // consumable pouch free
});
t('switching style live keeps items', () => {
  const g = mk({ limitStyle: 'slots' }); g.inventory.add('plank', 20);
  g.inventory.s.limitStyle = 'weight'; g.inventory.s.maxWeight = 5;
  assert.equal(g.inventory.count('plank'), 20); assert.equal(g.inventory.add('plank', 1), 0);
});
t('crafting consumes and produces', () => {
  const g = mk(); g.inventory.add('scrap', 3); g.inventory.add('crystal', 1);
  assert.equal(g.inventory.craft('lantern').ok, true);
  assert.equal(g.inventory.count('lantern'), 1); assert.equal(g.inventory.count('scrap'), 0);
  assert.equal(g.inventory.craft('lantern').ok, false);
});
t('craft refuses when output has no room (inputs untouched)', () => {
  const g = mk({ limitStyle: 'pouches', pouches: { resource: 8, tool: 0, consumable: 4, key: 4, gear: 4 } });
  g.inventory.add('scrap', 3); g.inventory.add('crystal', 1);
  const r = g.inventory.craft('lantern');
  assert.equal(r.ok, false); assert.match(r.reason, /room/); assert.equal(g.inventory.count('scrap'), 3); assert.equal(g.inventory.count('crystal'), 1);
});
t('abilities: locked until gear equipped, then launch works', () => {
  const g = mk(), p = fakePlayer();
  assert.equal(g.hasAbility('launch'), false);
  assert.match(g.use({ kind: 'ability', id: 'launch' }, { player: p }).msg, /locked/);
  g.inventory.add('spring-boots'); assert.equal(g.hasAbility('launch'), false); // owned, not equipped
  g.inventory.equip('spring-boots'); assert.equal(g.hasAbility('launch'), true);
  const r = g.use({ kind: 'ability', id: 'launch' }, { player: p });
  assert.equal(r.ok, true); assert.ok(p.vel.y > 10); assert.equal(p.stamina, 65);
  assert.match(g.use({ kind: 'ability', id: 'launch' }, { player: p }).msg, /recharging/);
  g.update(2.1); assert.equal(g.use({ kind: 'ability', id: 'launch' }, { player: p }).ok, true);
});
t('stamina cost blocks use; tonic restores and is consumed', () => {
  const g = mk(), p = fakePlayer(); p.stamina = 10;
  assert.match(g.use({ kind: 'ability', id: 'dash' }, { player: p }).msg, /stamina/);
  g.inventory.add('tonic', 2);
  assert.equal(g.use({ kind: 'item', id: 'tonic' }, { player: p }).ok, true);
  assert.equal(p.stamina, 100); assert.equal(g.inventory.count('tonic'), 1);
});
t('slow time and wheel scale the clock', () => {
  const g = mk(), p = fakePlayer();
  assert.equal(g.timeScale(), 1);
  g.use({ kind: 'ability', id: 'slow' }, { player: p }); assert.equal(g.timeScale(), 0.35);
  g.wheelOpen = true; assert.equal(g.timeScale(), 0.15);
  g.wheelOpen = false; g.update(5); assert.equal(g.timeScale(), 1);
});
t('place lantern uses the item and records it', () => {
  const g = mk(), p = fakePlayer(); g.inventory.add('lantern');
  const world = { settings: { world: { waterLevel: 0 } }, terrain: { heightAt: () => 5 }, groundAt: () => 5, placed: [], placeModel(...a) { this.placed.push(a); } };
  assert.equal(g.use({ kind: 'item', id: 'lantern' }, { player: p, world }).ok, true);
  assert.equal(world.placed.length, 1); assert.equal(g.placed.length, 1); assert.equal(g.inventory.count('lantern'), 0);
});
t('pickups collect once; full pack does not burn the flag', () => {
  const g = mk({ limitStyle: 'slots', slotCount: 1 });
  assert.equal(g.collect('a', 'scrap', 2).ok, true); assert.equal(g.collect('a', 'scrap', 2).ok, false);
  assert.equal(g.collect('b', 'plank', 1).ok, false); assert.equal(g.flags.b, undefined);
});
t('save and load round-trip', () => {
  const a = mk(); a.inventory.add('spring-boots'); a.inventory.equip('spring-boots'); a.inventory.add('scrap', 4);
  a.assign(7, { kind: 'item', id: 'scrap' }); a.flags.k = true; a.directive = 'two'; a.active = 3; a.placed.push({ model: 'lantern', x: 1, z: 2, y: 3, rotY: 0 }); a.save();
  const b = mk({}, a.storage.mem); assert.equal(b.load(), true);
  assert.deepEqual(b.toJSON(), a.toJSON()); assert.equal(b.hasAbility('launch'), true); assert.equal(b.directive, 'two');
  assert.equal(mk().load(), false);
});

// ---- player preferences (pause menu) ----
const prefSettings = () => JSON.parse(JSON.stringify(j('settings')));
const memStore = (mem = new Map()) => ({ mem, getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) });
t('prefs: defaults come from settings.json', () => {
  const d = defaultPrefs(prefSettings());
  assert.equal(d.fov, j('settings').camera.fov);
  assert.equal(d.sensitivity, j('settings').player.mouseSensitivity);
  assert.equal(d.invertY, false);
});
t('prefs: bad and out-of-range values are fixed, unknown keys dropped', () => {
  const d = defaultPrefs(prefSettings());
  const p = sanitizePrefs({ fov: 500, sensitivity: -4, headBob: 'lots', master: NaN, invertY: 'yes', showFps: true, evil: 1 }, d);
  assert.equal(p.fov, 110); assert.equal(p.sensitivity, 0.2);
  assert.equal(p.headBob, d.headBob); assert.equal(p.master, d.master); assert.equal(p.invertY, false); assert.equal(p.showFps, true);
  assert.equal('evil' in p, false);
  assert.deepEqual(sanitizePrefs('junk', d), d);
});
t('prefs: save, load and apply round-trip; separate from the game save', () => {
  const st = memStore(), s = prefSettings(), d = defaultPrefs(s);
  const p = { ...d, fov: 90, invertY: true, master: 0.3 };
  assert.ok(savePrefs(st, p));
  const q = loadPrefs(st, d);
  assert.deepEqual(q, p);
  applyPrefs(q, s);
  assert.equal(s.camera.fov, 90); assert.equal(s.player.invertY, true); assert.equal(s.audio.master, 0.3);
  st.setItem(PREFS_KEY, '{not json'); assert.deepEqual(loadPrefs(st, d), d);
  const g = mk({}, st.mem); g.reset();
});
t('prefs: resetting the saved game leaves the prefs alone', () => {
  const st = memStore(), d = defaultPrefs(prefSettings());
  savePrefs(st, { ...d, fov: 100 });
  const g = mk({}, st.mem); g.save(); g.reset();
  assert.equal(loadPrefs(st, d).fov, 100);
});
console.log(`\n${n} tests passed`);
