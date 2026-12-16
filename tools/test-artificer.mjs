// Tests for the Artificer's rules and the shipped puzzles. Run: node tools/test-artificer.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Contraption, evalExpr, checkContraptions } from '../src/artificer/artificer.js';
import { Board, turnMask, N, E, S, W } from '../src/artificer/circuit.js';
import { worldIds } from './world-ids.mjs';

const j = (f) => JSON.parse(readFileSync(new URL(`../grimoire/${f}.json`, import.meta.url)));
const defs = j('contraptions'), items = j('items'), abilities = j('abilities'), book = j('songbook');
const models = j('armoury/index').models;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };

function game({ cap = 4, have = {}, flags = {} } = {}) {
  const st = { flags: { ...flags }, pack: { ...have }, toasts: [], sounds: [],
    flag: (id) => st.flags[id], setFlag: (id, v) => { if (v) st.flags[id] = true; else delete st.flags[id]; },
    has: (id, k = 1) => (st.pack[id] ?? 0) >= k,
    fits: (id, k = 1) => Math.max(0, Math.min(k, cap - Object.values(st.pack).reduce((a, b) => a + b, 0))),
    give: (id, k = 1) => { const f = st.fits(id, k); if (f) st.pack[id] = (st.pack[id] ?? 0) + f; return f; },
    take: (id, k = 1) => { st.pack[id] -= k; if (st.pack[id] <= 0) delete st.pack[id]; },
    ability: () => false, toast: (x) => st.toasts.push(x), sound: (x) => st.sounds.push(x), itemName: (i) => i };
  return st;
}
const stand = (...ids) => ({ standing: (id) => ids.includes(id), near: (id) => ids.includes(id) });
const tick = (c, secs, sense, dt = 0.1) => { for (let i = 0; i < Math.round(secs / dt); i++) c.update(dt, sense); };

t('the shipped puzzles are valid, with no warnings', () => {
  const r = checkContraptions(defs, { items, abilities, anchors: worldIds().anchors, models, sounds: Object.keys(book.sounds), events: Object.keys(book.events), directives: Object.keys(j('directives').stages), cutscenes: Object.keys(j('cutscenes').scenes) });
  assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
});
t('the checker catches mistakes', () => {
  const bad = { a: { place: { anchor: 'moon' }, elements: [
    { id: 'p', type: 'plate', at: [0, 0] }, { id: 'p', type: 'plate', at: [1, 1] },
    { id: 'd', type: 'door', at: [0, 0], when: { all: ['p', 'ghost'] } },
    { id: 'e', type: 'door', at: [0, 0], when: 'f', move: [0, 1, 0] }, { id: 'f', type: 'lamp', at: [0, 0], when: 'e' },
    { id: 'l', type: 'lock', at: [99, 0], needs: [{ has: 'unobtainium' }] }, { id: 'z', type: 'zone', at: [0, 0] }, { id: 's', type: 'switch', at: [0, 0], mode: 'wobble' }, { id: 'x', type: 'cog', at: [0, 0] }],
    rules: [{ when: 'p', do: [{ give: 'scrap' }], once: true }, { id: 'r', when: 'nope' }] } };
  const m = checkContraptions(bad, { items, anchors: ['rock-arch'], models, sounds: [] }), all = [...m.errors, ...m.warnings].join('\n');
  for (const w of ['not a known anchor', 'duplicate id', '"ghost", which is not an element', 'needs "move"', 'depends on itself', 'no item called "unobtainium"', 'within 40 m', 'needs a radius', 'mode must be', 'type must be one of', 'needs "do"', '"nope", which is not an element', 'should have an "id"']) assert.ok(all.includes(w), `missing: ${w}\n${all}`);
});
t('expressions: all, any, not, and a bare id', () => {
  const v = { a: true, b: false };
  assert.ok(evalExpr('a', (x) => v[x])); assert.ok(!evalExpr({ all: ['a', 'b'] }, (x) => v[x])); assert.ok(evalExpr({ any: ['a', 'b'] }, (x) => v[x]));
  assert.ok(evalExpr({ not: 'b' }, (x) => v[x])); assert.ok(evalExpr({ all: ['a', { not: 'b' }] }, (x) => v[x]));
});
const toy = (extra = {}) => ({ place: { anchor: 'spawn' }, elements: [
  { id: 'p1', type: 'plate', at: [0, 0], linger: 2 }, { id: 'p2', type: 'plate', at: [4, 0], linger: 2 },
  { id: 'gate', type: 'door', at: [2, 0], when: { all: ['p1', 'p2'] }, move: [0, -3, 0] }], ...extra });
t('plates: a gate needs both, and the linger bridges the run between them', () => {
  const st = game(), c = new Contraption('toy', toy(), st);
  tick(c, 0.5, stand('p1')); assert.equal(c.state('gate'), false);
  tick(c, 1, stand());                                  // step off p1; the run takes 1 s
  tick(c, 0.2, stand('p2')); assert.equal(c.state('gate'), true);   // p1 is still lingering
  tick(c, 2.5, stand());                                // both lingers run out
  assert.equal(c.state('gate'), false);
  tick(c, 0.5, stand('p1')); tick(c, 3, stand()); tick(c, 0.2, stand('p2')); assert.equal(c.state('gate'), false); // too slow: p1 expired
});
t('plate events say when to play a sound', () => {
  const c = new Contraption('toy', toy(), game());
  c.update(0.1, stand()); c.update(0.1, stand('p1'));
  assert.deepEqual(c.events.map((e) => [e.id, e.on]), [['p1', true]]);
  c.update(0.1, stand('p1', 'p2')); assert.deepEqual(c.events.map((e) => e.id).sort(), ['gate', 'p2']);
});
t('a latched plate stays down, and is remembered across a reload', () => {
  const st = game(), d = toy(); d.elements[0].latch = true;
  const c = new Contraption('toy', d, st); tick(c, 0.3, stand('p1')); tick(c, 5, stand());
  assert.equal(c.state('p1'), true);
  const again = new Contraption('toy', d, st); assert.equal(again.state('p1'), true);
  assert.equal(new Contraption('toy', d, game()).state('p1'), false);
});
t('a toggle switch flips and is saved; a pulse switch runs out', () => {
  const st = game(), d = { place: { anchor: 'spawn' }, elements: [
    { id: 'sw', type: 'switch', at: [0, 0], onText: 'On.', offText: 'Off.' }, { id: 'pu', type: 'switch', at: [1, 0], mode: 'pulse', time: 3 },
    { id: 'l1', type: 'lamp', at: [0, 1], when: 'sw', publish: 'lit' }, { id: 'l2', type: 'lamp', at: [1, 1], when: 'pu' }] };
  const c = new Contraption('t', d, st);
  assert.equal(c.press('sw').msg, 'On.'); c.update(0.1); assert.equal(c.state('l1'), true); assert.equal(st.flag('lit'), true);
  assert.equal(c.press('sw').msg, 'Off.'); c.update(0.1); assert.equal(c.state('l1'), false); assert.equal(st.flag('lit'), undefined);
  c.press('sw'); assert.equal(new Contraption('t', d, st).state('sw'), true);
  c.press('pu'); tick(c, 2.5); assert.equal(c.state('l2'), true); tick(c, 1); assert.equal(c.state('l2'), false);
});
t('a lock opens only for what it needs, takes the price, and stays open', () => {
  const d = { place: { anchor: 'spawn' }, elements: [{ id: 'k', type: 'lock', at: [0, 0], needs: [{ has: 'scrap', n: 2 }], take: 'scrap', takeN: 2, failText: 'Two scrap.', okText: 'Click.' },
    { id: 'g', type: 'door', at: [1, 0], when: 'k', move: [0, -3, 0] }] };
  const st = game({ have: { scrap: 1 } }), c = new Contraption('t', d, st);
  assert.deepEqual(c.press('k'), { ok: false, msg: 'Two scrap.' }); st.pack.scrap = 3;
  assert.deepEqual(c.press('k'), { ok: true, msg: 'Click.' }); assert.equal(st.pack.scrap, 1);
  c.update(0.1); assert.equal(c.state('g'), true); assert.equal(c.press('k').ok, false);
  assert.equal(st.pack.scrap, 1);                                    // not charged twice
  const re = new Contraption('t', d, st); re.update(0.1); assert.equal(re.state('g'), true);
});
t('rules fire once on the rising edge, wait for room, and are remembered', () => {
  const d = toy({ rules: [{ id: 'prize', when: 'gate', once: true, do: [{ give: 'crystal' }, { toast: 'A prize.' }] }, { id: 'every', when: 'gate', do: [{ sound: 'pickup' }] }] });
  const full = game({ cap: 1, have: { scrap: 1 } }), c = new Contraption('toy', d, full);
  c.update(0.1, stand());                                  // the first frame only reads the saved state
  tick(c, 0.3, stand('p1', 'p2'));
  assert.equal(full.pack.crystal, undefined); assert.deepEqual(full.toasts, ['Your pack is full.']);    // told once, not every frame
  delete full.pack.scrap; tick(c, 2, stand('p1', 'p2'));
  assert.equal(full.pack.crystal, 1); assert.ok(full.toasts.includes('A prize.'));
  tick(c, 4, stand()); tick(c, 0.3, stand('p1', 'p2')); assert.equal(full.pack.crystal, 1);             // once means once
  assert.equal(full.sounds.length, 2);                                                                  // "every" fires each time it opens
  const re = new Contraption('toy', d, full); tick(re, 0.3, stand('p1', 'p2')); assert.equal(full.pack.crystal, 1);
});
t('loading a world where the gate was already open does not replay its non-once rules', () => {
  const d = toy({ rules: [{ id: 'every', when: 'gate', do: [{ sound: 'pickup' }] }] }); d.elements[0].latch = true; d.elements[1].latch = true;
  const st = game({ flags: { 'puz:toy:p1': true, 'puz:toy:p2': true } }), c = new Contraption('toy', d, st);
  tick(c, 1, stand()); assert.equal(c.state('gate'), true); assert.equal(st.sounds.length, 0);
});
t('zones follow where the player is', () => {
  const d = { place: { anchor: 'spawn' }, elements: [{ id: 'z', type: 'zone', at: [0, 0], radius: 2 }], rules: [{ id: 'r', when: 'z', once: true, do: [{ set: 'been-there' }] }] };
  const st = game(), c = new Contraption('t', d, st); tick(c, 1, stand()); assert.equal(st.flag('been-there'), undefined);
  tick(c, 0.2, stand('z')); assert.equal(st.flag('been-there'), true);
});

// ---- the circuit board ----
const kitBoard = defs['power-board']; // the kit's example; a spark has its own puzzles, so the tests that lean on it are skipped there
const demoBoard = () => kitBoard.elements.find((e) => e.id === 'board').board;
const tKit = (name, fn) => (kitBoard ? t(name, fn) : console.log('skip', name, '(the kit example is not in this spark)'));
t('tiles turn clockwise: a corner N+E becomes E+S, a straight flips between sideways and upright', () => {
  assert.equal(turnMask(N | E, 1), E | S); assert.equal(turnMask(N | E, 4), N | E); assert.equal(turnMask(E | W, 1), N | S); assert.equal(turnMask(E | W, 2), E | W);
  const b = new Board({ layout: ['S-E'], start: ['000'], solution: ['000'] });
  assert.equal(b.mask(1, 0), E | W); assert.ok(b.turn(1, 0)); assert.equal(b.mask(1, 0), N | S); assert.ok(b.turn(1, 0, -1)); assert.equal(b.mask(1, 0), E | W);
});
t('power runs from the source through matching openings, and only those', () => {
  const b = new Board({ layout: ['S-E'], start: ['010'], solution: ['000'] });
  assert.equal(b.solved, false); assert.deepEqual([...b.powered().set], ['0,0']);   // the upright straight blocks the way
  b.turn(1, 0); assert.equal(b.solved, true); assert.deepEqual([...b.powered().set].sort(), ['0,0', '1,0', '2,0']);
});
t('every sink must be powered, and a wire whose neighbour does not open towards it carries nothing', () => {
  const b = new Board({ layout: ['S-E', '..E'], start: ['000', '000'], solution: ['000', '000'] });
  assert.equal(b.solved, false);  // the lower lamp has no wire to it
  const c = new Board({ layout: ['SL', '.E'], start: ['00', '00'], solution: ['02', '00'] }); // corner N+E at (1,0) must open west and south: two turns
  assert.equal(c.solved, false); c.turn(1, 0); assert.equal(c.solved, false); c.turn(1, 0); assert.equal(c.solved, true);
});
tKit('fixed tiles (source, lamp, empty, cross) do not turn; a locked board does not turn; reset puts the tiles back', () => {
  const b = new Board(demoBoard());
  assert.equal(b.turn(0, 2), false); assert.equal(b.turn(2, 0), false); assert.equal(b.turn(0, 0), false);
  assert.ok(b.turn(1, 2)); assert.ok(b.reset()); assert.deepEqual(b.turns, new Board(demoBoard()).turns);
  b.lock(); assert.equal(b.turn(1, 2), false); assert.equal(b.reset(), false);
});
tKit('the shipped board starts unsolved, the stated solution solves it, and following the hints gets there', () => {
  const d = demoBoard(), b = new Board(d);
  assert.equal(b.solved, false); assert.equal(b.solvedWith(b.turnsOf(d.solution)), true);
  let n = 0; for (let h = b.hint(); h && n < 40; h = b.hint(), n++) for (let k = 0; k < h.turns; k++) b.turn(h.c, h.r);
  assert.equal(b.solved, true); assert.ok(n > 0 && n < 12, `took ${n} hints`);
  assert.equal(b.hint(), null);
});
tKit('a hint names a tile that really is wrong and the turns it needs', () => {
  const b = new Board(demoBoard()), h = b.hint(); assert.ok(h.turns >= 1 && h.turns <= 3);
  for (let k = 0; k < h.turns; k++) b.turn(h.c, h.r);
  const sol = new Board(demoBoard()); sol.solve(); assert.equal(b.mask(h.c, h.r), sol.mask(h.c, h.r));
});
tKit('in a contraption: pressing the console asks the game to open the board; solving it powers the lamp, sets the flag and rings once', () => {
  const st = game(), c = new Contraption('power-board', defs['power-board'], st);
  tick(c, 0.2, {}); assert.equal(c.state('board'), false); assert.equal(c.state('beacon'), false);
  assert.deepEqual(c.press('board'), { ok: true, msg: '', open: 'circuit', id: 'board' });
  const b = c.board('board'), sol = new Board(demoBoard()); sol.solve();
  for (let r = 0; r < b.rows; r++) for (let q = 0; q < b.cols; q++) while (b.mask(q, r) !== sol.mask(q, r) && b.turnable(q, r)) b.turn(q, r);
  c.update(0.1, {}); assert.deepEqual(c.events.filter((x) => x.type === 'circuit'), [{ id: 'board', type: 'circuit', on: true }]);
  tick(c, 0.2, {}); assert.equal(c.events.filter((x) => x.type === 'circuit').length, 0);
  assert.equal(c.state('board'), true); assert.equal(c.state('beacon'), true); assert.ok(st.flags['puz:power-board:board']); assert.ok(st.flags['power-board-lit']);
  assert.equal(b.locked, true); assert.equal(b.turn(1, 2), false);
  assert.equal(st.toasts.filter((x) => x.includes('second flame')).length, 1);
});
tKit('a solved board stays solved after a reload, with the tiles in place and no replayed rule', () => {
  const st = game({ flags: { 'puz:power-board:board': true, 'puz:power-board:surge:fired': true } }), c = new Contraption('power-board', defs['power-board'], st);
  tick(c, 0.2, {}); assert.equal(c.state('board'), true); assert.equal(c.state('beacon'), true); assert.equal(c.board('board').solved, true); assert.equal(c.board('board').locked, true);
  assert.deepEqual(st.toasts, []);
});
tKit('half-turned tiles are not saved: a fresh load starts the board from "start" again', () => {
  const st = game(), a = new Contraption('power-board', defs['power-board'], st); a.board('board').turn(1, 2);
  const b = new Contraption('power-board', defs['power-board'], st); assert.deepEqual(b.board('board').turns, new Board(demoBoard()).turns);
});
t('the checker catches circuit mistakes', () => {
  const mk = (board) => ({ a: { place: { anchor: 'stones' }, elements: [{ id: 'c', type: 'circuit', at: [0, 0], board }, { id: 'l', type: 'lamp', at: [1, 1], when: 'c' }] } });
  const run = (board) => { const r = checkContraptions(mk(board), { anchors: ['stones'] }); return [...r.errors, ...r.warnings].join('\n'); };
  const ok = { layout: ['S-E'], start: ['010'], solution: ['000'] };
  assert.equal(run(ok), '');
  const cases = [[undefined, 'needs "board"'], [{ ...ok, layout: ['S-E', '..'] }, 'same length'], [{ ...ok, layout: ['S?E'] }, 'unknown tiles'], [{ ...ok, layout: ['--E'] }, 'needs a source'], [{ ...ok, layout: ['S--'] }, 'needs a sink'],
    [{ ...ok, start: undefined }, 'needs "start"'], [{ ...ok, solution: undefined }, 'needs "solution"'], [{ ...ok, start: ['01'] }, 'same shape'], [{ ...ok, solution: ['010'] }, 'does not power every sink'], [{ ...ok, start: ['000'] }, 'already solved'], [{ layout: ['SE'], start: ['00'], solution: ['00'] }, 'already solved'], [{ layout: ['S.E', 'S.E'].map((x) => x), start: ['000', '000'], solution: ['000', '000'] }, 'does not power every sink']];
  for (const [board, want] of cases) assert.ok(run(board).includes(want), `missing: ${want}\n${run(board)}`);
});

// ---- circuit v2: two cells, burned chips, a gate ----
// The shape of the Astro-Angler board: cell A top left, cell B bottom left, burned chips, a merge tee, the core bus on the right.
const twoCell = () => ({ layout: ['a-L#L-.', '.L-T-L.', '.#LT--E', '.L#-TL.', 'b--L#L.'], start: ['0000000', '0000000', '0000000', '0000000', '0000000'], solution: ['0020000', '0010000', '0002000', '0001000', '0003000'] });
t('two sources are kept apart: the lamp needs both, and one cell on its own is not enough', () => {
  const b = new Board({ layout: ['a-E', 'b..'], start: ['000', '000'], solution: ['000', '000'] });
  assert.deepEqual(b.groups(), ['a', 'b']); assert.equal(b.solved, false);
  const v = b.view(); assert.deepEqual(v.groups.map((g) => [g.id, g.label, g.linked]), [['a', 'CELL A', true], ['b', 'CELL B', false]]);
  const c = new Board({ layout: ['a-E', 'b-.'], start: ['000', '000'], solution: ['000', '000'] });
  assert.equal(c.solved, false);   // b has a wire but it does not reach the lamp
  const d = new Board({ layout: ['a-T-E', '..|..'.replace('|', '-'), 'b-L..'], start: ['00000', '00000', '00000'], solution: ['00000', '00000', '00000'] });
  assert.equal(d.groups().length, 2);
});
t('power from one cell does not run through the other cell\'s tile', () => {
  const b = new Board({ layout: ['a-E', 'b..'], start: ['000', '000'], solution: ['000', '000'] });
  assert.equal(b.powered().by.b.has('2,0'), false);
});
t('the Astro-Angler shape: the solution feeds the bus from both cells; the start does not; a burned chip carries nothing', () => {
  const d = twoCell(), b = new Board(d);
  assert.equal(b.solvedWith(b.turnsOf(d.solution)), true);
  assert.equal(b.kind(3, 0), '#'); assert.equal(b.turn(3, 0), false); assert.equal(b.mask(3, 0), 0);
  const sol = new Board(d); sol.solve(); const v = sol.view(); assert.ok(v.groups.every((g) => g.linked) && v.solved);
  // a path through a chip is no path: break the first cell's route by putting a chip where its wire would pass
  const blocked = new Board({ ...d, layout: ['a-#' + d.layout[0].slice(3), ...d.layout.slice(1)] });
  assert.equal(blocked.solvedWith(blocked.turnsOf(d.solution)), false);
});
t('a tile lit by one cell shows which; once the cells meet, the shared network shows both', () => {
  const d = twoCell(), b = new Board(d); b.solve(); b.locked = false; b.turn(1, 4);   // break cell B's first wire
  const at = (c, r) => b.view().cells.find((x) => x.c === c && x.r === r);
  assert.deepEqual(at(1, 0).by, ['a']); assert.deepEqual(at(5, 2).by, ['a']); assert.equal(at(1, 4).powered, false); assert.deepEqual(at(0, 4).by, ['b']);
  assert.equal(b.solved, false); assert.deepEqual(b.view().groups.map((g) => g.linked), [true, false]);
  b.turn(1, 4, -1); assert.equal(b.solved, true); assert.deepEqual(at(5, 2).by.sort(), ['a', 'b']); assert.deepEqual(at(1, 4).by, ['b', 'a'].sort());
});
t('the move counter counts turns, and a reset sets it back', () => {
  const b = new Board(twoCell()); assert.equal(b.moves, 0); b.turn(1, 0); b.turn(1, 0, -1); b.turn(0, 2); assert.equal(b.moves, 2);
  assert.equal(b.view().moves, 2); b.reset(); assert.equal(b.moves, 0);
});
t('the hint works on a two-cell board and following it solves it', () => {
  const d = twoCell(); d.start = ['0111011', '0220202', '0000000', '0301230', '0121012'];
  const b = new Board(d); assert.equal(b.solved, false);
  let n = 0; for (let h = b.hint(); h && n < 40; h = b.hint(), n++) for (let k = 0; k < h.turns; k++) b.turn(h.c, h.r);
  assert.equal(b.solved, true); assert.ok(n < 30, `took ${n} hints`);
});
t('a circuit can wait for other elements: pressing it says so until its "when" holds, then it opens', () => {
  const def = { place: { anchor: 'x' }, elements: [
    { id: 'slot-a', type: 'lock', at: [0, 0], needs: [{ has: 'cell' }], take: 'cell' }, { id: 'slot-b', type: 'lock', at: [1, 0], needs: [{ has: 'cell' }], take: 'cell' },
    { id: 'bus', type: 'circuit', at: [2, 0], when: { all: ['slot-a', 'slot-b'] }, failText: 'Both cells first.', board: twoCell() },
    { id: 'lamp', type: 'lamp', at: [3, 0], when: 'bus' }] };
  const st = game({ have: { cell: 2 } }), c = new Contraption('m', def, st);
  assert.deepEqual(c.press('bus'), { ok: false, msg: 'Both cells first.' });
  assert.equal(c.press('slot-a').ok, true); assert.equal(c.press('bus').ok, false);
  assert.equal(c.press('slot-b').ok, true); assert.deepEqual(c.press('bus'), { ok: true, msg: '', open: 'circuit', id: 'bus' });
  const r = checkContraptions({ m: def }, { anchors: ['x'], items: { cell: {} } }); assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
});
t('the checker: a "when" that points nowhere or at itself, "when" on a plate, only one of a and b, no source', () => {
  const mk = (extra, board) => ({ m: { place: { anchor: 'x' }, elements: [{ id: 'c', type: 'circuit', at: [0, 0], ...extra, board }, { id: 'l', type: 'lamp', at: [1, 0], when: 'c' }] } });
  const run = (extra, board) => { const r = checkContraptions(mk(extra, board), { anchors: ['x'] }); return [...r.errors, ...r.warnings].join('\n'); };
  const ok = twoCell();
  assert.equal(run({}, ok), '');
  assert.ok(run({ when: 'ghost' }, ok).includes('not an element')); assert.ok(run({ when: 'c' }, ok).includes('depends on itself'));
  assert.ok(run({}, { layout: ['a-E'], start: ['010'], solution: ['000'] }).includes('only one of "a" and "b"'));
  assert.ok(run({}, { layout: ['.-E'], start: ['010'], solution: ['000'] }).includes('needs a source'));
  const plate = { m: { place: { anchor: 'x' }, elements: [{ id: 'p', type: 'plate', at: [0, 0], when: 'q' }, { id: 'q', type: 'plate', at: [1, 0] }, { id: 'l', type: 'lamp', at: [2, 0], when: 'p' }] } };
  assert.ok(checkContraptions(plate, { anchors: ['x'] }).errors.join('\n').includes('only a circuit can have "when"'));
});
console.log(`\n${n} tests passed`);
