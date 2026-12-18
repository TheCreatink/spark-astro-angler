#!/usr/bin/env node
// Checks armoury models without a browser: bad shapes and colours, floating parts, size, triangle count.
//   node tools/validate.mjs                 check every model listed in grimoire/armoury/index.json
//   node tools/validate.mjs cottage barrel  check specific models by id
//   node tools/validate.mjs path/to/new.json   check a file that is not in the index yet
//   --json   machine-readable output     --strict   treat warnings as failures
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateModel } from '../src/forge/forge.js';
import { readGltfJson, gltfInfo } from '../src/forge/imported.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const armouryDir = path.join(root, 'grimoire', 'armoury');
const palette = JSON.parse(readFileSync(path.join(root, 'grimoire', 'palette.json'), 'utf8'));
const materials = existsSync(path.join(root, 'grimoire', 'materials.json'))
  ? Object.fromEntries(Object.entries(JSON.parse(readFileSync(path.join(root, 'grimoire', 'materials.json'), 'utf8'))).filter(([k]) => !k.startsWith('_'))) : undefined;
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const names = args.filter((a) => !a.startsWith('--'));

const cache = new Map();
const load = (id) => {
  if (cache.has(id)) return cache.get(id);
  const file = existsSync(id) ? id : path.join(armouryDir, id + '.json');
  const def = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  cache.set(id, def);
  return def;
};
const resolve = (id) => load(id);
const index = JSON.parse(readFileSync(path.join(armouryDir, 'index.json'), 'utf8')).models;
const targets = names.length ? names : index;

const color = (c, s) => (process.stdout.isTTY && !flags.has('--json') ? `\x1b[${c}m${s}\x1b[0m` : s);
const results = [];
let failed = false;
for (const id of targets) {
  const base = existsSync(id) ? path.basename(id, '.json') : id;
  let def;
  try { def = load(id); } catch (e) { results.push({ id: base, errors: [{ path: 'file', msg: 'Not valid JSON: ' + e.message }], warnings: [], infos: [], stats: null }); failed = true; continue; }
  if (!def) { results.push({ id: base, errors: [{ path: 'file', msg: 'No such model.' }], warnings: [], infos: [], stats: null }); failed = true; continue; }
  // An imported model: read its file's bounds here (the checks themselves are pure, in src/forge/imported.js).
  let info;
  if (def.import && typeof def.import.file === 'string') {
    const f = path.join(root, def.import.file);
    if (!existsSync(f)) { results.push({ id: base, errors: [{ path: 'import.file', msg: `${def.import.file} does not exist.` }], warnings: [], infos: [], stats: null }); failed = true; continue; }
    try { info = gltfInfo(readGltfJson(readFileSync(f))); } catch (e) { results.push({ id: base, errors: [{ path: 'import.file', msg: 'Could not read the file: ' + e.message }], warnings: [], infos: [], stats: null }); failed = true; continue; }
  }
  const r = validateModel(def, palette, resolve, materials, info);
  results.push({ id: base, ...r });
  if (r.errors.length || (flags.has('--strict') && r.warnings.length)) failed = true;
}
if (!names.length) for (const id of index) if (!existsSync(path.join(armouryDir, id + '.json'))) { console.error(`index.json lists "${id}" but ${id}.json is missing`); failed = true; }

if (flags.has('--json')) {
  console.log(JSON.stringify(results.map((r) => ({ ...r, stats: r.stats && { ...r.stats, min: undefined, max: undefined } })), null, 2));
} else {
  const f = (n) => n.toFixed(1);
  for (const r of results) {
    const s = r.stats;
    const dims = s ? `${f(s.size[0])} x ${f(s.size[1])} x ${f(s.size[2])} m` : '';
    const status = r.errors.length ? color(31, 'ERROR') : r.warnings.length ? color(33, 'WARN') : color(32, 'ok');
    console.log(`${r.id.padEnd(16)} ${dims.padEnd(22)} ${String(s?.triangles ?? 0).padStart(5)} tris  ${String(s?.parts ?? 0).padStart(3)} parts  ${status}`);
    for (const i of r.errors) console.log(color(31, `    error  ${i.path}: ${i.msg}`));
    for (const i of r.warnings) console.log(color(33, `    warn   ${i.path}: ${i.msg}`));
    for (const i of r.infos) console.log(`    info   ${i.path}: ${i.msg}`);
  }
  const bad = results.filter((r) => r.errors.length).length, warn = results.filter((r) => r.warnings.length).length;
  console.log(`\n${results.length} model(s): ${bad} with errors, ${warn} with warnings.`);
}
process.exit(failed ? 1 : 0);
