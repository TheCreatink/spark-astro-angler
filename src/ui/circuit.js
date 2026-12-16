// The circuit board screen: a grid of wire tiles the player turns. The rules are in src/artificer/circuit.js.
// Keys: arrows or WASD move the cursor, Enter / Space / E turn the tile clockwise (Shift or Q the other way),
// H gives a hint, R resets the board, Esc closes. The mouse works too: click turns right, right-click turns left.
const N = 1, E = 2, S = 4, W = 8;
const CYAN = '#4df5e1', AMBER = '#f5b84b', EMERALD = '#6cf599', DIM = '#3d6466';
// Wire colour from which source groups reach the tile: cyan (S, a), amber (b), emerald where both meet or once the board is solved.
const tint = (cell, solved) => (!cell.powered ? DIM : solved || (cell.by.includes('b') && cell.by.some((g) => g !== 'b')) ? EMERALD : cell.by.includes('b') ? AMBER : CYAN);
const wires = (mask, colour, on) => {
  const out = [];
  if (mask & N) out.push('M50 50V6'); if (mask & E) out.push('M50 50H94'); if (mask & S) out.push('M50 50V94'); if (mask & W) out.push('M50 50H6');
  return mask ? `<path d="${out.join('')}" stroke="${colour}" stroke-width="9" stroke-linecap="round" fill="none"${on ? ' filter="url(#cb-glow)"' : ''}/><circle cx="50" cy="50" r="7" fill="${colour}"/>` : '';
};
const cellBox = (letter, colour) => `<rect x="22" y="22" width="56" height="56" rx="6" fill="${colour}"/><text x="50" y="62" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-weight="700" font-size="34" fill="#071416">${letter}</text>`;
const tileSvg = (cell, solved) => {
  const colour = tint(cell, solved);
  const body = cell.kind === 'S' ? `<rect x="24" y="24" width="52" height="52" rx="6" fill="#ffbe5a" /><path d="M54 30 38 54h11l-3 16 17-26H52z" fill="#241a08"/>`
    : cell.kind === 'a' ? cellBox('A', CYAN) : cell.kind === 'b' ? cellBox('B', AMBER)
    : cell.kind === '#' ? `<rect x="24" y="24" width="52" height="52" rx="5" fill="#1b1410" stroke="#4a362a" stroke-width="3"/><path d="M12 36h12M12 50h12M12 64h12M76 36h12M76 50h12M76 64h12" stroke="#4a362a" stroke-width="5" stroke-linecap="round"/><path d="M36 36 64 64M64 36 36 64" stroke="#a8532f" stroke-width="5" stroke-linecap="round"/>`
    : cell.kind === 'E' ? `<circle cx="50" cy="50" r="26" fill="${cell.powered ? (solved ? EMERALD : '#ffbe5a') : '#26393b'}" stroke="${cell.powered ? '#fff0c8' : DIM}" stroke-width="4"${cell.powered ? ' filter="url(#cb-glow)"' : ''}/><circle cx="50" cy="50" r="9" fill="${cell.powered ? '#fff6dc' : DIM}"/>`
    : cell.kind === '.' ? '' : wires(cell.mask, colour, cell.powered);
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class CircuitUI {
  /** `hooks`: { onClose(), sound(name) }. */
  constructor(root, hooks) {
    this.hooks = hooks; this.spec = null; this.cur = [0, 0]; this.hinted = null; this.note = '';
    const el = this.el = document.createElement('div'); el.id = 'circuit'; el.hidden = true; el.setAttribute('role', 'dialog');
    root.appendChild(el);
    el.addEventListener('click', (e) => this.#click(e, 1));
    el.addEventListener('contextmenu', (e) => { if (e.target.closest?.('[data-c]')) { e.preventDefault(); this.#click(e, -1); } });
    addEventListener('keydown', (e) => this.#key(e), true);
  }
  get isOpen() { return !this.el.hidden; }
  /** `spec`: { board, title, done }. */
  show(spec) {
    this.spec = spec; this.hinted = null; this.note = ''; this.el.hidden = false;
    const b = spec.board; this.cur = [Math.min(this.cur[0], b.cols - 1), Math.min(this.cur[1], b.rows - 1)];
    const first = b.view().cells.find((c) => c.turnable); if (first) this.cur = [first.c, first.r];
    this.#render();
  }
  hide() { this.el.hidden = true; this.spec = null; this.el.innerHTML = ''; }

  #render() {
    const { board, title, done } = this.spec, v = board.view();
    this.el.setAttribute('aria-label', title);
    const hint = this.hinted;
    this.el.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><filter id="cb-glow" filterUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs></svg><section class="cb ${v.solved ? 'solved' : ''}" style="--cols:${v.cols};--rows:${v.rows}">
      <h2>${esc(title)} <small>${v.solved ? 'POWER ON' : 'NO POWER'}</small></h2>
      <div class="cb-status">${v.groups.length > 1 || v.groups[0]?.id !== 'S' ? v.groups.map((g) => `<span class="cb-badge ${g.id} ${g.linked ? 'linked' : ''}">${esc(g.label)}: ${g.linked ? 'LINKED' : 'OPEN'}</span>`).join('') : ''}<span class="cb-moves">MOVES ${v.moves}</span></div>
      <div class="cb-grid" style="grid-template-columns: repeat(${v.cols}, 1fr)">${v.cells.map((c) => `<button class="cb-tile ${c.turnable ? 'turn' : ''} ${c.powered ? 'live' : ''} ${this.cur[0] === c.c && this.cur[1] === c.r ? 'cur' : ''} ${hint && hint.c === c.c && hint.r === c.r ? 'hint' : ''}" data-c="${c.c}" data-r="${c.r}" tabindex="-1" aria-label="${c.kind === 'S' || c.kind === 'a' || c.kind === 'b' ? 'power source' : c.kind === 'E' ? v.sinkLabel : c.kind === '#' ? 'burned chip' : c.turnable ? 'wire tile' : 'fixed tile'}">${tileSvg(c, v.solved)}</button>`).join('')}</div>
      <p class="cb-note">${esc(v.solved ? done : this.note || 'Turn the tiles until power reaches the lamp.')}</p>
      <footer><span class="cb-keys">arrows move &middot; Enter turns &middot; Shift+Enter turns back &middot; H hint &middot; R reset &middot; Esc close</span>
        ${v.locked || v.solved ? '' : '<button data-act="hint">Hint</button><button data-act="reset">Reset</button>'}<button data-act="close" class="primary">${v.solved ? 'Done' : 'Close'}</button></footer></section>`;
  }
  #turn(c, r, dir) {
    const b = this.spec.board;
    if (!b.turn(c, r, dir)) { if (b.locked) return; this.note = ''; this.#render(); return; }
    this.hinted = null; this.note = ''; this.hooks.sound?.('circuit-turn'); this.#render();
  }
  #hint() {
    const h = this.spec.board.hint();
    this.hinted = h; this.note = h ? `Turn the marked tile ${h.turns === 3 ? 'once to the left' : h.turns === 1 ? 'once to the right' : 'twice'}.` : 'Nothing to suggest.';
    if (h) this.cur = [h.c, h.r]; this.#render();
  }
  #click(e, dir) {
    const t = e.target.closest?.('[data-c]');
    if (t) { this.cur = [Number(t.dataset.c), Number(t.dataset.r)]; if (!this.spec.board.locked) this.#turn(this.cur[0], this.cur[1], dir); else this.#render(); return; }
    const a = e.target.closest?.('[data-act]')?.dataset.act; if (!a) return;
    if (a === 'close') this.hooks.onClose();
    else if (a === 'hint') this.#hint();
    else if (a === 'reset') this.#reset();
  }
  #reset() { if (this.spec.board.reset()) { this.hinted = null; this.note = 'The board is back as you found it.'; this.hooks.sound?.('circuit-turn'); this.#render(); } }
  #key(e) {
    if (this.el.hidden || !this.spec) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    const b = this.spec.board;
    if (e.code === 'Escape') { stop(); if (!e.repeat) this.hooks.onClose(); return; }
    if (e.code === 'Tab') return;
    const mv = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] }[e.code];
    if (mv) { stop(); this.cur = [Math.max(0, Math.min(b.cols - 1, this.cur[0] + mv[0])), Math.max(0, Math.min(b.rows - 1, this.cur[1] + mv[1]))]; this.#render(); return; }
    if (['Enter', 'Space', 'KeyE', 'KeyQ'].includes(e.code)) {
      if (document.activeElement?.dataset?.act && e.code !== 'KeyE' && e.code !== 'KeyQ') return; // Enter on a focused button presses that button
      stop(); if (!e.repeat) this.#turn(this.cur[0], this.cur[1], e.shiftKey || e.code === 'KeyQ' ? -1 : 1); return;
    }
    if (e.code === 'KeyH') { stop(); if (!e.repeat && !b.locked) this.#hint(); return; }
    if (e.code === 'KeyR') { stop(); if (!e.repeat && !b.locked) this.#reset(); return; }
    stop(); // keep game keys from reaching the game
  }
}
