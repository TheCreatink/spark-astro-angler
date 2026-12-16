// Inventory panel (I), radial wheel (hold F), hotbar and the active-slot chip. Plain DOM, driven by Game.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class GameUi {
  constructor(root, game, palette, { onUse, onChange }) {
    this.game = game; this.palette = palette; this.onUse = onUse; this.onChange = onChange ?? (() => {});
    this.selected = null;     // { kind: 'item'|'ability', id }
    this.panelOpen = false;
    this.wheelVec = { x: 0, y: 0 };
    this.hover = -1;
    this.sig = {};

    this.hotbar = el(root, 'div', 'hotbar');
    this.chip = el(root, 'div', 'active-chip');
    this.wheel = el(root, 'div', 'wheel'); this.wheel.hidden = true;
    this.panel = el(root, 'div', 'inv'); this.panel.hidden = true;
    this.panel.addEventListener('click', (e) => this.#click(e));
    this.buildWheel();
    this.bindSelects();
    this.refresh(true);
  }

  col(c) { return this.palette[c] ?? c ?? '#888'; }
  chipHtml(d, extra = '') {
    if (!d) return `<span class="ic empty ${extra}"></span>`;
    const cd = d.cooldownMax > 0 && d.cooldown > 0 ? ` style="--cd:${(d.cooldown / d.cooldownMax).toFixed(2)}"` : '';
    return `<span class="ic ${d.locked ? 'locked' : ''} ${d.empty ? 'none' : ''} ${d.cooldown > 0 ? 'cd' : ''} ${extra}" style="--c:${this.col(d.color)}"${cd}><b>${esc(d.glyph)}</b>${d.count != null ? `<i>${d.count}</i>` : ''}</span>`;
  }

  // ---- wheel ----
  buildWheel() {
    const n = this.game.loadout.length;
    this.wheel.innerHTML = '<div class="hub"><span class="hub-name"></span><span class="hub-sub"></span></div>' +
      this.game.loadout.map((_, i) => {
        const a = (i / n) * Math.PI * 2;
        return `<div class="seg" data-i="${i}" style="--x:${(Math.sin(a) * 150).toFixed(1)}px;--y:${(-Math.cos(a) * 150).toFixed(1)}px"></div>`;
      }).join('');
    this.segs = [...this.wheel.querySelectorAll('.seg')];
    this.hubName = this.wheel.querySelector('.hub-name'); this.hubSub = this.wheel.querySelector('.hub-sub');
  }
  openWheel() { this.wheelVec = { x: 0, y: 0 }; this.hover = -1; this.game.wheelOpen = true; this.wheel.hidden = false; this.refresh(true); }
  // Returns the chosen slot index, or -1 if the mouse never left the middle.
  closeWheel() { this.game.wheelOpen = false; this.wheel.hidden = true; const h = this.hover; this.hover = -1; return h; }
  moveWheel(dx, dy) {
    const v = this.wheelVec; v.x += dx; v.y += dy;
    const L = Math.hypot(v.x, v.y), max = 110;
    if (L > max) { v.x *= max / L; v.y *= max / L; }
    if (L < 28) this.hover = -1;
    else {
      const n = this.game.loadout.length, ang = (Math.atan2(v.x, -v.y) + Math.PI * 2) % (Math.PI * 2);
      this.hover = Math.round(ang / (Math.PI * 2 / n)) % n;
    }
    this.refresh();
  }

  // ---- inventory panel ----
  setPanel(open) { this.panelOpen = open; this.panel.hidden = !open; if (open) this.renderPanel(); }
  renderPanel() {
    const g = this.game, inv = g.inventory, u = inv.usage();
    const items = inv.list();
    const cells = items.map((id) => {
      const d = inv.def(id), sel = this.selected?.kind === 'item' && this.selected.id === id;
      return `<button class="cell ${sel ? 'sel' : ''}" data-act="pick-item" data-id="${id}" title="${esc(d.name)}">${this.chipHtml({ glyph: d.glyph, color: d.color, count: inv.count(id), cooldown: 0, cooldownMax: 0 })}<span class="nm">${esc(d.name)}${inv.isEquipped(id) ? ' <em>worn</em>' : ''}</span></button>`;
    }).join('') || '<p class="muted">Your pack is empty. Look around for things to pick up.</p>';

    const abilityRows = Object.entries(g.abilities).filter(([k]) => !k.startsWith('_')).map(([id, a]) => {
      const unlocked = g.isUnlocked(id), sel = this.selected?.kind === 'ability' && this.selected.id === id;
      return `<button class="cell small ${sel ? 'sel' : ''} ${unlocked ? '' : 'dim'}" data-act="pick-ability" data-id="${id}">${this.chipHtml({ glyph: a.glyph, color: a.color, locked: !unlocked, cooldown: 0, cooldownMax: 0 })}<span class="nm">${esc(a.name)}</span></button>`;
    }).join('');

    const recipes = Object.entries(this.game.recipes).filter(([k]) => !k.startsWith('_')).map(([rid, r]) => {
      const c = inv.canCraft(rid);
      const need = Object.entries(r.in).map(([id, n]) => `<span class="${inv.has(id, n) ? 'ok' : 'no'}">${n} ${esc(inv.def(id).name)}</span>`).join(' + ');
      return `<div class="recipe"><div><b>${esc(r.name)}</b><div class="need">${need}</div></div><button data-act="craft" data-id="${rid}" ${c.ok ? '' : 'disabled'} title="${esc(c.reason ?? '')}">Craft</button></div>`;
    }).join('');

    const gear = Object.entries(inv.equipped).map(([slot, id]) => `<div class="eq"><span>${esc(slot)}</span><b>${esc(inv.def(id).name)}</b><button data-act="unequip" data-id="${slot}">Remove</button></div>`).join('') || '<p class="muted">Nothing worn.</p>';

    this.panel.innerHTML = `
      <div class="inv-card">
        <header><h2>Pack</h2><span class="load">${esc(u.label === 'pouches' ? this.pouchLabel(u) : u.label)}</span>
          <label>Limit <select data-act="style">${['slots', 'weight', 'pouches'].map((s) => `<option value="${s}" ${g.settings.inventory.limitStyle === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          <label>Wheel <select data-act="wheelmode">${['wheel', 'hotbar'].map((s) => `<option value="${s}" ${g.settings.inventory.wheelMode === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        </header>
        <div class="cols">
          <section><h3>Items</h3><div class="grid">${cells}</div><h3>Abilities</h3><div class="grid">${abilityRows}</div></section>
          <section>${this.detailHtml()}<h3>Worn</h3>${gear}<h3>Craft</h3>${recipes}</section>
        </div>
        <footer><kbd>I</kbd> or <kbd>Esc</kbd> closes. Pick something, then pick a wheel slot to assign it.</footer>
      </div>`;
  }
  pouchLabel(u) { return Object.entries(this.game.settings.inventory.pouches).map(([t, m]) => `${t} ${u.perType[t] ?? 0}/${m}`).join('  '); }
  detailHtml() {
    const s = this.selected, g = this.game;
    if (!s) return '<h3>Details</h3><p class="muted">Select an item or ability.</p>';
    const inv = g.inventory;
    const src = s.kind === 'item' ? g.items[s.id] : g.abilities[s.id];
    if (!src) return '';
    const entry = { kind: s.kind, id: s.id };
    const aid = g.abilityOf(entry);
    let btns = '';
    if (s.kind === 'item' && src.equip) btns += `<button data-act="equip" data-id="${s.id}">${inv.isEquipped(s.id) ? 'Worn' : 'Wear'}</button>`;
    const slots = g.loadout.map((e, i) => `<button class="slot ${g.loadout[i]?.kind === s.kind && g.loadout[i]?.id === s.id ? 'on' : ''}" data-act="assign" data-i="${i}" title="Slot ${i + 1}">${i + 1}</button>`).join('');
    const extra = [src.type ? src.type : 'ability', aid && s.kind === 'item' ? `does: ${g.abilities[aid]?.name}` : '', src.cooldown ? `cooldown ${src.cooldown}s` : '', src.cost?.stamina ? `${src.cost.stamina} stamina` : ''].filter(Boolean).join(' · ');
    return `<h3>${esc(src.name)}</h3><p>${esc(src.desc ?? '')}</p><p class="muted">${esc(extra)}</p><div class="row">${btns}</div><div class="slots-label">Wheel slot</div><div class="row">${slots}</div>`;
  }
  #click(e) {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const g = this.game, act = b.dataset.act, id = b.dataset.id;
    if (act === 'pick-item') this.selected = { kind: 'item', id };
    else if (act === 'pick-ability') this.selected = { kind: 'ability', id };
    else if (act === 'assign' && this.selected) g.assign(Number(b.dataset.i), this.selected);
    else if (act === 'craft') { const r = g.inventory.craft(id); this.onChange(r.ok ? `Crafted ${g.recipes[id].name}.` : r.reason, r.ok ? 'craft' : 'deny'); }
    else if (act === 'equip') { g.inventory.equip(id); this.onChange(`Wearing ${g.items[id].name}.`, 'equip'); }
    else if (act === 'unequip') g.inventory.unequip(id);
    if (act === 'style' || act === 'wheelmode') return;
    this.renderPanel(); this.refresh(true);
  }
  bindSelects() {
    this.panel.addEventListener('change', (e) => {
      const act = e.target.dataset.act, s = this.game.settings.inventory;
      if (act === 'style') s.limitStyle = e.target.value;
      if (act === 'wheelmode') s.wheelMode = e.target.value;
      this.renderPanel(); this.refresh(true);
    });
  }

  // ---- per-frame HUD ----
  refresh(force = false) {
    const g = this.game, mode = g.settings.inventory.wheelMode;
    // hotbar
    const bar = g.loadout.map((e, i) => {
      const d = g.describe(e);
      return `<div class="hb ${i === g.active ? 'act' : ''}"><kbd>${i + 1}</kbd>${this.chipHtml(d)}</div>`;
    }).join('');
    const hbSig = mode + bar;
    if (force || this.sig.hb !== hbSig) { this.sig.hb = hbSig; this.hotbar.innerHTML = bar; this.hotbar.hidden = mode !== 'hotbar'; }
    // chip (active slot, wheel mode)
    const ad = g.describe(g.loadout[g.active]);
    const chip = ad ? `${this.chipHtml(ad)}<span><b>${esc(ad.name)}</b><small>click to use · hold <kbd>F</kbd> for wheel</small></span>` : '<small>Empty slot</small>';
    if (force || this.sig.chip !== chip + mode) { this.sig.chip = chip + mode; this.chip.innerHTML = chip; this.chip.hidden = mode === 'hotbar'; }
    // wheel
    if (!this.wheel.hidden) {
      this.segs.forEach((s, i) => {
        const d = g.describe(g.loadout[i]);
        const html = this.chipHtml(d) + `<kbd>${i + 1}</kbd>`;
        const cls = `seg ${i === this.hover ? 'hov' : ''} ${i === g.active ? 'act' : ''}`;
        if (s.dataset.h !== html) { s.dataset.h = html; s.innerHTML = html; }
        if (s.className !== cls) s.className = cls;
      });
      const hd = this.hover >= 0 ? g.describe(g.loadout[this.hover]) : null;
      this.hubName.textContent = hd ? hd.name : 'Move the mouse';
      this.hubSub.textContent = hd ? (hd.locked ? 'Locked' : hd.cooldown > 0 ? 'Recharging' : 'Release F to select') : 'Release to cancel';
    }
  }
}

function el(root, tag, id) { const e = document.createElement(tag); e.id = id; root.appendChild(e); return e; }
