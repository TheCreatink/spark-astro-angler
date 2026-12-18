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

// Imported models (src/forge/imported.js)
const imported = await import('../src/forge/imported.js');
const { readGltfJson, gltfInfo, importTransform } = imported;
const { validateModel } = await import('../src/forge/forge.js');
const credit = { author: 'a', licence: 'CC0-1.0', source: 's' };
const tinyGltf = { scene: 0, scenes: [{ nodes: [1] }], nodes: [{ mesh: 0, translation: [0, 5, 0] }, { children: [0], scale: [2, 2, 2] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], accessors: [{ min: [-1, -1, -1], max: [1, 1, 1], count: 8 }, { count: 36 }] };
t('gltf info: bounds follow node transforms; triangles counted', () => {
  const i = gltfInfo(tinyGltf);
  assert.deepEqual(i.min, [-2, 8, -2]); assert.deepEqual(i.max, [2, 12, 2]); assert.equal(i.triangles, 12); assert.equal(i.meshes, 1);
});
t('glb: the JSON chunk is read from a binary file', () => {
  const j = new TextEncoder().encode(JSON.stringify(tinyGltf) + '  '.slice(0, (4 - (JSON.stringify(tinyGltf).length % 4)) % 4));
  const b = new Uint8Array(20 + j.length), dv = new DataView(b.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, b.length, true); dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); b.set(j, 20);
  assert.equal(readGltfJson(b).nodes.length, 2);
});
t('import transform: scaled, turned, and set on the ground', () => {
  const r = importTransform({ scale: 0.5, rotY: 90 }, [-2, 8, -4], [2, 12, 4]);
  near(r.min[1], 0); near(r.max[1], 2); near(r.max[0] - r.min[0], 4); near(r.max[2] - r.min[2], 2);
  const c = importTransform({ center: true }, [10, 0, 10], [12, 1, 14]);
  near(c.min[0], -1); near(c.max[2], 2);
  near(importTransform({ ground: false }, [0, 3, 0], [1, 4, 1]).min[1], 3);
});
t('imported model: needs a credit and a file, and warns about centimetre-scale files', () => {
  const info = gltfInfo(tinyGltf);
  assert.equal(validateModel({ import: { file: 'm.glb' }, credit }, palette, () => undefined, undefined, info).errors.length, 0);
  assert.ok(validateModel({ import: { file: 'm.glb' } }, palette, () => undefined, undefined, info).errors.some((e) => e.path === 'credit'));
  assert.ok(validateModel({ import: { file: 'm.obj' }, credit }, palette, () => undefined, undefined, info).errors.some((e) => e.path === 'import.file'));
  assert.ok(validateModel({ import: { file: 'm.glb', scale: 100 }, credit }, palette, () => undefined, undefined, info).warnings.some((e) => e.path === 'import.scale'));
  const draco = { ...tinyGltf, extensionsRequired: ['KHR_draco_mesh_compression'] };
  assert.ok(validateModel({ import: { file: 'm.glb' }, credit }, palette, () => undefined, undefined, gltfInfo(draco)).errors.some((e) => /cannot decode/.test(e.msg)));
});
t('imported model: colliders and lights still work', () => {
  const r = flattenModel({ import: { file: 'm.glb' }, credit, colliders: [{ pos: [1, 0], radius: 0.3 }], lights: [{ pos: [0, 2, 0] }] }, palette);
  assert.equal(r.colliders.length, 1); assert.equal(r.lights.length, 1); assert.equal(r.leaves.length, 0);
});
t('weather: fade greys a colour, dust pulls it toward the dust colour', () => {
  const { weatherRGB } = imported;
  const purple = [140, 60, 200];
  const grey = weatherRGB(...purple, { fade: 1, amount: 0 });
  assert.ok(Math.abs(grey[0] - grey[2]) <= 1 && Math.abs(grey[0] - grey[1]) <= 1, String(grey));
  assert.deepEqual(weatherRGB(...purple, { fade: 0, amount: 0 }), purple);
  const dusty = weatherRGB(...purple, { fade: 0.6, amount: 0.5, dustRGB: [200, 150, 100] });
  assert.ok(dusty[0] > dusty[2], 'dust should warm a cold colour: ' + dusty);
  assert.ok(validateModel({ import: { file: 'm.glb', weather: { amount: 2 } }, credit }, palette, () => undefined, undefined, gltfInfo(tinyGltf)).errors.some((e) => e.path === 'import.weather'));
});
console.log(`\n${n} tests passed`);
