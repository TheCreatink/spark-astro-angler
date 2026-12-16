// Unit tests for the Blacksmith geometry. Run: node tools/test-forge.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeChamfer, makeCutBox, makeLathe, makeExtrude, ensureOutward, hash3 } from '../src/forge/smith.js';
import { flattenModel } from '../src/forge/forge.js';

const volume = (g) => { const p = g.attributes.position.array; let v = 0; for (let i = 0; i < p.length; i += 9) v += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]); return v / 6; };
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };
const near = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

t('chamfer box is closed, outward, and slightly smaller than a box', () => {
  const g = makeChamfer(2, 1, 1, 0.1), v = volume(g);
  assert.ok(v > 0 && v < 2 && v > 1.9, `volume ${v}`); assert.equal(g.attributes.position.count / 3, 44);
});
t('cut box with no cuts equals the plain box volume', () => near(volume(makeCutBox(4, 2, 1, [])), 8));
t('through cut removes exactly the hole volume', () => near(volume(makeCutBox(4, 2, 1, [{ pos: [0, 0, 0], size: [1, 1, 2] }])), 8 - 1));
t('recessed cut removes only the recess volume', () => near(volume(makeCutBox(4, 2, 1, [{ pos: [0, 0, 0.3], size: [1, 1, 0.4] }])), 8 - 0.4));
t('two overlapping cuts do not double count', () => near(volume(makeCutBox(4, 2, 1, [{ pos: [0, 0, 0], size: [1, 1, 2] }, { pos: [0.25, 0, 0], size: [1, 1, 2] }])), 8 - 1.25));
t('lathe closes itself and faces outward', () => { const g = makeLathe([[0.3, 0], [0.5, 0.5], [0.2, 1]], 8); assert.ok(volume(g.index ? g.toNonIndexed() : g) > 0); });
t('extrude of a square has the right volume', () => near(volume(makeExtrude([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], 2)), 2));
t('ensureOutward flips an inside-out solid', () => { const g = makeChamfer(1, 1, 1, 0.1); const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const q = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = q; } assert.ok(volume(g) < 0); assert.ok(volume(ensureOutward(g)) > 0); });
t('hash3 is stable and in range', () => { assert.equal(hash3(1, 2, 3), hash3(1, 2, 3)); for (let i = 0; i < 50; i++) { const h = hash3(i, i * 2, 3, 5); assert.ok(h >= 0 && h < 1); } });

const palette = JSON.parse(readFileSync(new URL('../grimoire/palette.json', import.meta.url)));
const mats = { planks: { tile: [1, 1] } };
const run = (parts, m = mats) => flattenModel({ parts }, palette, () => undefined, m);
t('unknown material is an error', () => assert.ok(run([{ shape: 'box', size: [1, 1, 1], color: 'rock', mat: 'nope' }]).issues.some((i) => /Unknown material/.test(i.msg))));
t('lathe without a profile is an error', () => assert.ok(run([{ shape: 'lathe', color: 'rock' }]).issues.some((i) => i.level === 'error')));
t('cuts on a non-box is an error', () => assert.ok(run([{ shape: 'sphere', size: [1], color: 'rock', cuts: [] }]).issues.some((i) => /only works on a box/.test(i.msg))));
t('a mirrored textured part keeps its texture coordinates attached to its corners', () => {
  // On an axis-aligned box each triangle lies in a plane, so the uv step between two corners has the same two
  // lengths as the world step along the plane (tile 1 m). A winding flip that leaves the uvs behind breaks this.
  const r = run([{ shape: 'box', size: [1, 2, 3], pos: [1, 1, 0], color: 'rock', mat: 'planks', mirror: 'x' }]);
  assert.equal(r.leaves.length, 2);
  let checked = 0;
  for (const l of r.leaves) {
    const p = l.geo.attributes.position.array, u = l.geo.attributes.uv.array;
    for (let i = 0; i < p.length / 9; i++) for (const k of [1, 2]) {
      const d = [0, 1, 2].map((a) => Math.abs(p[i * 9 + k * 3 + a] - p[i * 9 + a])).sort((x, y) => y - x).slice(0, 2);
      const w = [Math.abs(u[i * 6 + k * 2] - u[i * 6]), Math.abs(u[i * 6 + k * 2 + 1] - u[i * 6 + 1])].sort((x, y) => y - x);
      near(d[0], w[0], 1e-4); near(d[1], w[1], 1e-4); checked++;
    }
  }
  assert.equal(checked, 48);
});
t('grime darkens low vertices only', () => {
  const r = flattenModel({ grime: { height: 1, amount: 0.5 }, parts: [{ shape: 'box', size: [1, 2, 1], pos: [0, 1, 0], color: '#ffffff' }] }, palette, () => undefined);
  const p = r.leaves[0].geo.attributes.position.array, c = r.leaves[0].geo.attributes.color.array; let lo = 1, hi = 0;
  for (let i = 0; i < p.length / 3; i++) { if (p[i * 3 + 1] < 0.01) lo = Math.min(lo, c[i * 3]); if (p[i * 3 + 1] > 1.5) hi = Math.max(hi, c[i * 3]); }
  assert.ok(lo < 0.6 * hi, `${lo} vs ${hi}`);
});
console.log(`\n${n} tests passed`);
