// Game state: inventory, abilities (cost, cooldown, unlock), the wheel loadout, world flags and save/load.
import { Inventory } from './inventory.js';
import { effects } from './effects.js';

export const SAVE_KEY = 'emberforge.save';
/** The save key for a spark id. The kit's own id keeps the original key, so existing saves still load. */
export const saveKeyFor = (id) => (!id || id === 'emberforge' ? SAVE_KEY : `emberforge.${id}.save`);

export class Game {
  constructor({ items, recipes, abilities, settings, storage = null, saveKey = SAVE_KEY }) {
    this.saveKey = saveKey; // each spark has its own, because sparks on one GitHub Pages site share browser storage
    this.items = items; this.recipes = recipes; this.abilities = abilities; this.settings = settings;
    this.storage = storage;
    this.inventory = new Inventory(items, recipes, settings.inventory);
    this.cooldowns = {};          // ability id -> seconds left
    this.slow = null;             // { scale, left }
    this.scan = null;             // { radius, left }
    this.wheelOpen = false;
    this.flags = {};              // world state: collected pickups, opened doors
    this.directive = null;        // the stage of the directive card (src/directive); saved
    this.placed = [];             // objects the player has placed
    const n = settings.inventory.wheelSlots;
    this.loadout = Array.from({ length: n }, () => null);
    this.active = 0;
    this.assignDefaults();
  }

  assignDefaults() {
    const d = [['ability', 'dash'], ['ability', 'launch'], ['ability', 'slow'], ['ability', 'scan'], ['item', 'lantern'], ['item', 'tonic']];
    d.forEach(([kind, id], i) => { if (i < this.loadout.length) this.loadout[i] = { kind, id }; });
  }

  // ---- abilities ----
  abilityOf(entry) {
    if (!entry) return null;
    if (entry.kind === 'ability') return entry.id;
    return this.items[entry.id]?.ability ?? null;
  }
  isUnlocked(abilityId) {
    const a = this.abilities[abilityId]; if (!a) return false;
    const u = a.unlock; if (!u) return true;
    if (u.item) return this.inventory.has(u.item);
    if (u.equipped) return this.inventory.isEquipped(u.equipped);
    return true;
  }
  hasAbility(id) { return this.isUnlocked(id); } // for puzzles and areas: game.hasAbility('launch')

  // Everything the HUD needs about one wheel entry.
  describe(entry) {
    if (!entry) return null;
    const aid = this.abilityOf(entry);
    const a = aid ? this.abilities[aid] : null;
    const item = entry.kind === 'item' ? this.items[entry.id] : null;
    const src = item ?? a;
    if (!src) return null;
    const count = entry.kind === 'item' ? this.inventory.count(entry.id) : null;
    const locked = a ? !this.isUnlocked(aid) : false;
    return { name: src.name, glyph: src.glyph, color: src.color, count, locked, cooldown: aid ? (this.cooldowns[aid] ?? 0) : 0, cooldownMax: a?.cooldown ?? 0, empty: entry.kind === 'item' && count === 0 };
  }

  canUse(entry, player) {
    const aid = this.abilityOf(entry);
    if (!aid) return { ok: false, msg: 'Nothing happens.' };
    const a = this.abilities[aid];
    if (!this.isUnlocked(aid)) return { ok: false, msg: `${a.name} is locked.` };
    if (entry.kind === 'item' && !this.inventory.has(entry.id)) return { ok: false, msg: 'You have none left.' };
    if (a.consumes && !this.inventory.has(a.consumes)) return { ok: false, msg: 'You have none left.' };
    if ((this.cooldowns[aid] ?? 0) > 0) return { ok: false, msg: `${a.name} is recharging.` };
    const st = a.cost?.stamina ?? 0;
    if (st && player.stamina < st) return { ok: false, msg: 'Not enough stamina.' };
    return { ok: true };
  }

  use(entry, ctx) {
    const c = this.canUse(entry, ctx.player);
    if (!c.ok) return c;
    const aid = this.abilityOf(entry), a = this.abilities[aid];
    const fx = effects[a.effect];
    if (!fx) return { ok: false, msg: `Unknown effect "${a.effect}"` };
    const r = fx({ ...ctx, game: this }, a);
    if (!r.ok) return r;
    ctx.player.stamina -= a.cost?.stamina ?? 0;
    if (a.consumes) this.inventory.remove(a.consumes, 1);
    this.cooldowns[aid] = a.cooldown ?? 0;
    return r;
  }
  useActive(ctx) { return this.use(this.loadout[this.active], ctx); }

  // Unscaled seconds. Slow-time and the wheel scale the world's dt, not the player's cooldown clock.
  update(realDt) {
    for (const k of Object.keys(this.cooldowns)) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - realDt);
    if (this.slow) { this.slow.left -= realDt; if (this.slow.left <= 0) this.slow = null; }
    if (this.scan) { this.scan.left -= realDt; if (this.scan.left <= 0) this.scan = null; }
  }
  timeScale() {
    let s = 1;
    if (this.slow) s = Math.min(s, this.slow.scale);
    if (this.wheelOpen) s = Math.min(s, this.settings.inventory.wheelSlowScale);
    return s;
  }

  assign(i, entry) { this.loadout[i] = entry ? { kind: entry.kind, id: entry.id } : null; }

  // Pickups and other world state.
  collect(flag, itemId, n = 1) {
    if (this.flags[flag]) return { ok: false, msg: '' };
    const got = this.inventory.add(itemId, n);
    if (!got) return { ok: false, msg: 'Your pack is full.' };
    this.flags[flag] = true;
    return { ok: true, got };
  }

  // ---- save / load ----
  toJSON() { return { v: 1, inventory: this.inventory.toJSON(), loadout: this.loadout, active: this.active, flags: this.flags, placed: this.placed, directive: this.directive }; }
  fromJSON(d) {
    if (!d || d.v !== 1) return false;
    this.inventory.fromJSON(d.inventory);
    if (Array.isArray(d.loadout)) this.loadout = this.loadout.map((_, i) => d.loadout[i] ?? null);
    this.active = Math.min(d.active ?? 0, this.loadout.length - 1);
    this.flags = { ...(d.flags ?? {}) };
    this.placed = Array.isArray(d.placed) ? d.placed : [];
    this.directive = typeof d.directive === 'string' ? d.directive : null;
    return true;
  }
  save() { try { this.storage?.setItem(this.saveKey, JSON.stringify(this.toJSON())); return true; } catch { return false; } }
  load() { try { const t = this.storage?.getItem(this.saveKey); return t ? this.fromJSON(JSON.parse(t)) : false; } catch { return false; } }
  reset() { this.storage?.removeItem?.(this.saveKey); }
}
