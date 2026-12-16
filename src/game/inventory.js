// Inventory: counts per item id, three switchable limit styles, equipment slots and crafting.
// Pure logic with no rendering, so it can be unit-tested in node.
export class Inventory {
  constructor(items, recipes, settings) {
    this.items = items; this.recipes = recipes; this.s = settings;
    this.counts = {};   // id -> number
    this.equipped = {}; // slot -> item id
  }

  count(id) { return this.counts[id] ?? 0; }
  has(id, n = 1) { return this.count(id) >= n; }
  list() { return Object.keys(this.counts).filter((id) => this.counts[id] > 0); }
  def(id) { const d = this.items[id]; if (!d) throw new Error(`Unknown item "${id}"`); return d; }
  stacks(id, n = this.count(id)) { return Math.ceil(n / (this.def(id).stack || 1)); }

  // Current load for the active limit style, as { used, max, label }.
  usage() {
    const st = this.s.limitStyle;
    if (st === 'weight') {
      const used = this.list().reduce((a, id) => a + this.count(id) * (this.def(id).weight ?? 0), 0);
      return { used, max: this.s.maxWeight, label: `${used.toFixed(1)} / ${this.s.maxWeight} kg` };
    }
    if (st === 'pouches') {
      const used = {}; for (const id of this.list()) used[this.def(id).type] = (used[this.def(id).type] ?? 0) + this.stacks(id);
      const total = Object.values(used).reduce((a, b) => a + b, 0);
      return { used: total, max: Object.values(this.s.pouches).reduce((a, b) => a + b, 0), perType: used, label: 'pouches' };
    }
    const used = this.list().reduce((a, id) => a + this.stacks(id), 0);
    return { used, max: this.s.slotCount, label: `${used} / ${this.s.slotCount} slots` };
  }

  // How many of `n` would fit right now.
  fits(id, n = 1) {
    const d = this.def(id), st = this.s.limitStyle;
    let fit = 0;
    for (let k = 1; k <= n; k++) {
      const c = this.count(id) + k;
      let ok;
      if (st === 'weight') ok = this.usage().used + k * (d.weight ?? 0) <= this.s.maxWeight + 1e-9;
      else if (st === 'pouches') {
        const typeUsed = this.list().filter((i) => this.def(i).type === d.type && i !== id).reduce((a, i) => a + this.stacks(i), 0);
        ok = typeUsed + this.stacks(id, c) <= (this.s.pouches[d.type] ?? 0);
      } else {
        const others = this.list().filter((i) => i !== id).reduce((a, i) => a + this.stacks(i), 0);
        ok = others + this.stacks(id, c) <= this.s.slotCount;
      }
      if (!ok) break;
      fit = k;
    }
    return fit;
  }

  // Adds as many as fit. Returns the number added.
  add(id, n = 1) {
    const k = this.fits(id, n);
    if (k > 0) this.counts[id] = this.count(id) + k;
    return k;
  }

  remove(id, n = 1) {
    if (this.count(id) < n) return false;
    this.counts[id] -= n;
    if (this.counts[id] <= 0) { delete this.counts[id]; this.#unequipMissing(); }
    return true;
  }

  equip(id) {
    const d = this.def(id), slot = d.equip;
    if (!slot || !this.has(id)) return false;
    this.equipped[slot] = id;
    return true;
  }
  unequip(slot) { delete this.equipped[slot]; }
  isEquipped(id) { return Object.values(this.equipped).includes(id); }
  #unequipMissing() { for (const [s, id] of Object.entries(this.equipped)) if (!this.has(id)) delete this.equipped[s]; }

  canCraft(rid) {
    const r = this.recipes[rid]; if (!r) return { ok: false, reason: 'Unknown recipe' };
    for (const [id, n] of Object.entries(r.in)) if (!this.has(id, n)) return { ok: false, reason: `Needs ${n} ${this.def(id).name}` };
    // Test room by simulating: take the inputs, check outputs fit, restore.
    const saved = { ...this.counts };
    for (const [id, n] of Object.entries(r.in)) { this.counts[id] -= n; if (this.counts[id] <= 0) delete this.counts[id]; }
    const room = Object.entries(r.out).every(([id, n]) => this.fits(id, n) >= n);
    this.counts = saved;
    return room ? { ok: true } : { ok: false, reason: 'No room to carry it' };
  }
  craft(rid) {
    const c = this.canCraft(rid); if (!c.ok) return c;
    const r = this.recipes[rid];
    for (const [id, n] of Object.entries(r.in)) this.remove(id, n);
    for (const [id, n] of Object.entries(r.out)) this.add(id, n);
    return { ok: true };
  }

  toJSON() { return { counts: this.counts, equipped: this.equipped }; }
  fromJSON(d) { this.counts = { ...(d?.counts ?? {}) }; this.equipped = { ...(d?.equipped ?? {}) }; for (const id of Object.keys(this.counts)) if (!this.items[id]) delete this.counts[id]; this.#unequipMissing(); }
}
