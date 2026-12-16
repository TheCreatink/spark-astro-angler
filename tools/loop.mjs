#!/usr/bin/env node
// One round of the look-and-fix loop for a model: validate, then render a contact sheet to look at.
//   node tools/loop.mjs market-stall
//   node tools/loop.mjs market-stall --scale     include the human figure and ruler
// Exit code 1 if the model has errors. Warnings do not fail the round but must be fixed before approval.
// The model must already be listed in grimoire/armoury/index.json.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith('--'));
if (!id) { console.error('Usage: node tools/loop.mjs <model-id> [--scale]'); process.exit(2); }

const index = JSON.parse(readFileSync(path.join(root, 'grimoire/armoury/index.json'), 'utf8')).models;
if (!existsSync(path.join(root, 'grimoire/armoury', id + '.json'))) { console.error(`grimoire/armoury/${id}.json does not exist.`); process.exit(2); }
if (!index.includes(id)) { console.error(`Add "${id}" to grimoire/armoury/index.json first.`); process.exit(2); }

const run = (script, extra) => spawnSync(process.execPath, [path.join(root, 'tools', script), id, ...extra], { encoding: 'utf8' });
const v = run('validate.mjs', ['--json']);
let report;
try { report = JSON.parse(v.stdout)[0]; } catch { console.error(v.stdout || v.stderr); process.exit(1); }

const line = (l) => `  ${l.level.padEnd(5)} ${l.path}: ${l.msg}`;
const s = report.stats;
console.log(`${id}: ${report.errors.length} error(s), ${report.warnings.length} warning(s)${s ? `, ${s.size.map((n) => n.toFixed(2)).join(' x ')} m, ${s.triangles} triangles, ${s.parts} parts` : ''}`);
for (const l of [...report.errors, ...report.warnings, ...report.infos]) console.log(line(l));
if (report.errors.length) { console.log('Fix the errors first; no sheet rendered.'); process.exit(1); }

const sh = run('sheet.mjs', args.includes('--scale') ? ['--scale'] : []);
if (sh.status !== 0) { console.error(sh.stderr || sh.stdout); process.exit(sh.status ?? 1); }
console.log('Sheet: ' + sh.stdout.trim().split('\n').pop());
console.log('Now open the sheet and look at it before approving. Check: proportions, floating or sunken parts, colours, front faces +z.');
