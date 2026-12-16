// The circuit board: a small grid of wire tiles the player turns until power runs from the source(s) to every sink.
// Pure logic with no browser in it, tested in plain Node. Format: docs/ARTIFICER.md (the "circuit" element).
//
// Layout characters:  S source (powers all four sides)   E sink (takes power from any side)   . empty
//                     a, b  two more sources, kept apart (a and b are two "colours" of power)   # a burned chip (fixed, carries nothing)
//                     - straight   L corner   T tee (turnable)    + cross (a crossing, fixed)
// Sources work in groups: all S together, all a together, all b together. When the board has more than one group a sink only
// counts once EVERY group reaches it (two cells feeding one bus). With only S it is "power from the source".
// Turnable tiles have a turn 0..3 (quarter turns clockwise) from the "start" grid; the "solution" grid is one answer.

export const N = 1, E = 2, S = 4, W = 8;
const BASE = { '-': E | W, L: N | E, T: N | E | W, '+': 15, S: 15, a: 15, b: 15, E: 15, '.': 0, '#': 0 };
const SOURCES = new Set(['S', 'a', 'b']);
export const TURNABLE = new Set(['-', 'L', 'T']);
const DIRS = [[N, 0, -1, S], [E, 1, 0, W], [S, 0, 1, N], [W, -1, 0, E]]; // bit, dx (column), dy (row), the bit on the far side
export const turnMask = (m, k) => { for (let i = 0; i < ((k % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15; return m; };

const grid = (rows) => (Array.isArray(rows) ? rows.map((r) => String(r)) : []);

export class Board {
  /** `def`: { layout: [rows], start: [rows of digits], solution: [rows of digits] }. */
  constructor(def) {
    this.layout = grid(def.layout); this.rows = this.layout.length; this.cols = this.layout[0]?.length ?? 0;
    this.start = grid(def.start ?? this.layout.map((r) => '0'.repeat(r.length))); this.solution = def.solution ? grid(def.solution) : null;
    this.labels = def.labels ?? {}; this.moves = 0;
    this.turns = this.#digits(this.start); this.locked = false;
  }
  #digits(g) { return g.map((r, y) => [...r].map((d, i) => (TURNABLE.has(this.layout[y]?.[i]) ? Number(d) % 4 : 0))); }
  /** The turns grid for a list of digit rows (non-turnable tiles read as 0). */
  turnsOf(g) { return this.#digits(grid(g)); }
  kind(c, r) { return this.layout[r]?.[c] ?? '.'; }
  turnable(c, r) { return TURNABLE.has(this.kind(c, r)); }
  /** Openings of the tile at column c, row r as a bit mask (N=1, E=2, S=4, W=8), with its current turn. */
  mask(c, r, turns = this.turns) { const k = this.kind(c, r); return turnMask(BASE[k] ?? 0, turns[r]?.[c] ?? 0); }

  /** Turn a tile a quarter turn (dir 1 clockwise, -1 the other way). False if it cannot be turned. */
  turn(c, r, dir = 1) {
    if (this.locked || !this.turnable(c, r)) return false;
    this.turns[r][c] = (this.turns[r][c] + (dir < 0 ? 3 : 1)) % 4; this.moves++; return true;
  }
  reset() { if (this.locked) return false; this.turns = this.#digits(this.start); this.moves = 0; return true; }
  /** Put every tile in its solved position and lock the board (used when a saved game says it was solved). */
  solve() { if (!this.solution) return false; this.turns = this.#digits(this.solution); this.locked = true; return true; }
  lock() { this.locked = true; }

  /** Source groups on this board, in a fixed order: ["S"], ["a", "b"] ... */
  groups() { const g = new Set(); for (const row of this.layout) for (const ch of row) if (SOURCES.has(ch)) g.add(ch); return ['S', 'a', 'b'].filter((x) => g.has(x)); }

  /** Which cells each source group reaches: { S: Set("c,r"), a: ... }, plus `set` (any group) and `order` (the order power
   *  reached cells, group by group). A sink takes power but passes none on. */
  powered(turns = this.turns) {
    const by = {}, all = new Set(), order = [];
    for (const g of this.groups()) {
      const seen = new Set(), q = [];
      for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) if (this.kind(c, r) === g) { seen.add(`${c},${r}`); q.push([c, r]); }
      for (let i = 0; i < q.length; i++) {
        const [c, r] = q[i], m = this.kind(c, r) === 'E' ? 0 : this.mask(c, r, turns); // a lamp takes power and passes none on
        for (const [bit, dx, dy, far] of DIRS) {
          if (!(m & bit)) continue;
          const nc = c + dx, nr = r + dy; if (nc < 0 || nr < 0 || nc >= this.cols || nr >= this.rows) continue;
          const nk = this.kind(nc, nr);
          if (SOURCES.has(nk) && nk !== g) continue;                      // another source is a dead end for this one
          if (seen.has(`${nc},${nr}`) || !(this.mask(nc, nr, turns) & far)) continue;
          seen.add(`${nc},${nr}`); q.push([nc, nr]);
        }
      }
      by[g] = seen; for (const k of seen) if (!all.has(k)) { all.add(k); } for (const [c, r] of q) if (!order.some((o) => o[0] === c && o[1] === r)) order.push([c, r]);
    }
    return { set: all, order, by };
  }
  sinks() { const s = []; for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) if (this.kind(c, r) === 'E') s.push([c, r]); return s; }
  solvedWith(turns) { const p = this.powered(turns).by, s = this.sinks(), g = this.groups(); return s.length > 0 && g.length > 0 && s.every(([c, r]) => g.every((x) => p[x].has(`${c},${r}`))); }
  get solved() { return this.solvedWith(this.turns); }

  /** A nudge: the first turnable tile along the solution's path that is not yet as the solution has it, and how many
   *  clockwise quarter turns it needs. Null if there is no solution on file or the board is already right. */
  hint() {
    if (!this.solution) return null;
    const sol = this.#digits(this.solution);
    for (const [c, r] of this.powered(sol).order) {
      if (!this.turnable(c, r)) continue;
      const want = this.mask(c, r, sol);
      for (let k = 0; k < 4; k++) if (turnMask(this.mask(c, r), k) === want) { if (k === 0) break; return { c, r, turns: k }; }
    }
    return null;
  }

  /** What to draw: { cols, rows, solved, locked, moves, groups: [{ id, label, linked }], sinkLabel, cells: [{ c, r, kind, mask, powered, by, turnable }] }.
   *  `by` lists the source groups that power a cell; `linked` says a group reaches every sink. */
  view() {
    const p = this.powered(), cells = [], sinks = this.sinks(), gs = this.groups();
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      const k = `${c},${r}`;
      cells.push({ c, r, kind: this.kind(c, r), mask: this.mask(c, r), powered: p.set.has(k), by: gs.filter((g) => p.by[g].has(k)), turnable: this.turnable(c, r) });
    }
    const dflt = { S: 'POWER', a: 'CELL A', b: 'CELL B' };
    return { cols: this.cols, rows: this.rows, solved: this.solved, locked: this.locked, moves: this.moves, sinkLabel: this.labels.sink ?? 'LAMP',
      groups: gs.map((g) => ({ id: g, label: this.labels[g] ?? dflt[g], linked: sinks.length > 0 && sinks.every(([c, r]) => p.by[g].has(`${c},${r}`)) })), cells };
  }
}

/** Problems in an element's `board`, pushed onto `errors` / `warnings`. */
export function checkCircuit(d, w, errors, warnings) {
  const b = d.board;
  if (!b || typeof b !== 'object') { errors.push(`${w}: a circuit needs "board" { layout, start, solution }`); return; }
  const rows = grid(b.layout);
  if (!rows.length || rows.length > 8 || !rows.every((r) => r.length === rows[0].length && r.length >= 2 && r.length <= 8)) { errors.push(`${w}: board.layout must be 2 to 8 rows of the same length, 2 to 8 characters each`); return; }
  const bad = [...new Set(rows.join('').split('').filter((ch) => !(ch in BASE)))];
  if (bad.length) { errors.push(`${w}: board.layout has unknown tiles ${bad.map((x) => `"${x}"`).join(', ')} (use S a b E . # - L T +)`); return; }
  const all = rows.join('');
  if (!/[Sab]/.test(all)) errors.push(`${w}: board.layout needs a source ("S", or "a" and "b")`);
  if (/S/.test(all) && /[ab]/.test(all)) warnings.push(`${w}: "S" and "a"/"b" sources are mixed; S counts as a group of its own that must also reach every sink`);
  if (/a/.test(all) !== /b/.test(all)) warnings.push(`${w}: only one of "a" and "b" is on the board`);
  if (!all.includes('E')) errors.push(`${w}: board.layout needs a sink "E"`);
  if (![...all].some((ch) => TURNABLE.has(ch))) warnings.push(`${w}: nothing on the board can be turned`);
  const dims = (g, name) => { const v = grid(g); if (v.length !== rows.length || !v.every((r, i) => r.length === rows[i].length && /^[0-3]+$/.test(r))) { errors.push(`${w}: board.${name} must be digits 0 to 3 in the same shape as the layout`); return false; } return true; };
  if (b.start === undefined) { errors.push(`${w}: board needs "start" (the turns the player finds)`); return; }
  if (b.solution === undefined) { errors.push(`${w}: board needs "solution" (one answer, used for the hint and checked here)`); return; }
  if (!dims(b.start, 'start') | !dims(b.solution, 'solution')) return;
  const board = new Board(b);
  if (!board.solvedWith(board.turnsOf(b.solution))) errors.push(`${w}: board.solution does not power every sink`);
  else if (board.solved) errors.push(`${w}: board.start is already solved, so there is nothing to do`);
}
