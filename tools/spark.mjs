#!/usr/bin/env node
// Sparks: new prototypes that carry their own grimoire and take in kit updates. Reasons and layout: docs/SPARKS.md.
//   node tools/spark.mjs new <id> [--title "Name"] [--dir path] [--blank] [--git]   (run from the kit)
//   node tools/spark.mjs sync [--from <kit folder> | --repo owner/name] [--ref main] [--dry-run]   (run from a spark)
//   node tools/spark.mjs status                                                       (run from a spark)
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync, rmSync, mkdtempSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSkipped, isKitOwned, isGrimoire, planGrimoire, planKitFiles, fmt } from './lib/spark-merge.mjs';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), cmd = args[0];
const flag = (n) => args.includes('--' + n);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const die = (m) => { console.error(m); process.exit(1); };
const hash = (buf) => createHash('sha1').update(buf).digest('hex');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (cwd, ...a) => { try { return git(cwd, ...a); } catch { return null; } };

/** Every file under `root` (relative, forward slashes), minus anything a spark never carries. */
function walk(root, rel = '') {
  const out = [];
  for (const name of readdirSync(path.join(root, rel))) {
    const p = rel ? `${rel}/${name}` : name;
    if (isSkipped(p)) continue;
    if (statSync(path.join(root, p)).isDirectory()) out.push(...walk(root, p)); else out.push(p);
  }
  return out;
}
const read = (root, p) => readFileSync(path.join(root, p));
function put(root, p, data) { mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); writeFileSync(path.join(root, p), data); }
const hashes = (root, files) => Object.fromEntries(files.map((p) => [p, hash(read(root, p))]));

function kitInfo(dir) {
  const commit = tryGit(dir, 'rev-parse', 'HEAD');
  const dirty = commit ? !!tryGit(dir, 'status', '--porcelain', '--', '.', ':!tools/out') : true;
  const remote = tryGit(dir, 'remote', 'get-url', 'origin');
  const m = remote?.match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/);
  const repo = m ? m[1] : 'TheCreatink/Emberforge'; // a local clone has no GitHub address: fall back to the kit's home
  return { commit, dirty, repo };
}

const SPARK_MD = (id, title) => `# ${title}

*Spark \`${id}\`, built on the Emberforge kit.*

## Pitch

(One paragraph: what the player does, and why it might be fun. The pitch card goes here.)

## Scope of the slice

(What the vertical slice must prove. What it will not do.)

## What this spark changes in the grimoire

(Models, sounds, puzzles and writing that are this spark's own.)

## Status

- [ ] Kindled (pitch card written)
- [ ] First playable
- [ ] Stoked or burned out
`;
const README_MD = (id, title, repo) => `# ${title}

## Links

| What | URL |
| --- | --- |
| Play | https://thecreatink.github.io/spark-${id}/ |
| Repository | https://github.com/TheCreatink/spark-${id} |
| Kit | https://github.com/${repo} |

Add a row here whenever a new page or tool gets its own address.

A spark built on the Emberforge kit. Pitch and scope: [SPARK.md](SPARK.md). How the kit and the spark fit together: [docs/SPARKS.md](docs/SPARKS.md).

\`\`\`
python3 -m http.server 8000     # then open http://localhost:8000
npm test                        # kit and data checks
node tools/spark.mjs sync       # take in a newer kit
\`\`\`
`;

// ------------------------------------------------------------------ new
function cmdNew() {
  const id = args[1];
  if (!id || !/^[a-z][a-z0-9-]{1,40}$/.test(id)) die('Usage: node tools/spark.mjs new <id> [--title "Name"] [--dir path] [--blank] [--git]\n  <id> is lower-case letters, digits and hyphens, for example "driftwood".');
  if (existsSync(path.join(here, 'kit.json'))) die('This folder is a spark, not the kit. Run "new" from the kit.');
  const title = opt('title', id.replace(/(^|-)(\w)/g, (m, a, c) => (a ? ' ' : '') + c.toUpperCase()));
  const dir = path.resolve(opt('dir', `spark-${id}`));
  if (existsSync(dir) && readdirSync(dir).length) die(`${dir} already exists and is not empty.`);
  const kit = kitInfo(here);
  if (kit.dirty) console.warn('Warning: the kit has uncommitted changes. Commit them first, or the spark will have no earlier kit version to compare against when it syncs.');

  const files = walk(here), owned = files.filter(isKitOwned), grim = files.filter(isGrimoire);
  for (const p of [...owned, ...grim]) { mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); copyFileSync(path.join(here, p), path.join(dir, p)); }
  if (flag('blank')) {
    for (const p of grim.filter((f) => f.startsWith('grimoire/scrolls/') && !f.endsWith('index.json'))) rmSync(path.join(dir, p));
    put(dir, 'grimoire/scrolls/index.json', fmt({ scrolls: [] }));
    put(dir, 'grimoire/contraptions.json', fmt({ _about: 'Puzzles for this spark. See docs/ARTIFICER.md.' }));
    put(dir, 'grimoire/directives.json', fmt({ _about: 'Directive stages for the corner card. See docs/CHRONICLER.md.', stages: {} }));
    put(dir, 'grimoire/cutscenes.json', fmt({ _about: 'Cutscenes. See docs/CHRONICLER.md.', scenes: {} }));
    put(dir, 'grimoire/radar.json', fmt({ _about: 'Objective radar targets. See docs/RADAR.md.', range: 100, targets: [] }));
  }
  put(dir, 'spark.json', fmt({ id, title, tagline: 'A spark built on Emberforge.', code: false }));
  put(dir, 'SPARK.md', SPARK_MD(id, title));
  put(dir, 'README.md', README_MD(id, title, kit.repo));
  put(dir, 'kit.json', fmt({ kit: { repo: kit.repo, commit: kit.commit, syncedAt: new Date().toISOString() }, owned: hashes(dir, owned) }));
  if (flag('git')) {
    git(dir, 'init', '-q', '-b', 'main'); git(dir, 'add', '-A');
    git(dir, '-c', 'user.name=Claude', '-c', 'user.email=noreply@anthropic.com', 'commit', '-q', '-m', `Kindle ${title} from the Emberforge kit${kit.commit ? ' ' + kit.commit.slice(0, 7) : ''}\n\nCo-Authored-By: Claude <noreply@anthropic.com>`);
  }
  console.log(`Spark "${id}" kindled in ${dir}${flag('blank') ? ' (blank: no notes or puzzles)' : ''}.`);
  console.log(`  kit ${kit.repo} @ ${kit.commit?.slice(0, 7) ?? 'unknown'}   ${owned.length} kit files, ${grim.length} grimoire files`);
  console.log('Next: cd there, npm test, serve it, write SPARK.md. Spark-only code goes in spark/index.js (set "code": true in spark.json).');
}

// ------------------------------------------------------------------ sync
function kitSource() {
  const from = opt('from');
  if (from) { if (!existsSync(path.join(from, 'src/main.js'))) die(`${from} does not look like the Emberforge kit.`); return { dir: path.resolve(from), temp: null }; }
  const meta = JSON.parse(readFileSync(path.join(here, 'kit.json'), 'utf8'));
  const repo = opt('repo', meta.kit.repo), tmp = mkdtempSync(path.join(tmpdir(), 'emberforge-kit-'));
  console.log(`Fetching ${repo} ...`);
  git(tmp, 'clone', '--quiet', `https://github.com/${repo}.git`, '.');
  const ref = opt('ref'); if (ref) git(tmp, 'checkout', '--quiet', ref);
  return { dir: tmp, temp: tmp };
}

function cmdSync() {
  if (!existsSync(path.join(here, 'kit.json'))) die('No kit.json here: this is the kit, not a spark. Run "sync" from a spark.');
  const meta = JSON.parse(readFileSync(path.join(here, 'kit.json'), 'utf8')), dry = flag('dry-run');
  if (!dry && tryGit(here, 'status', '--porcelain')) console.warn('Warning: this spark has uncommitted changes. Commit first so a sync is easy to review or undo.');
  const { dir: kitDir, temp } = kitSource();
  try {
    const info = kitInfo(kitDir);
    if (info.dirty && flag('from')) console.warn('Warning: that kit folder has uncommitted changes; they will be taken as they are.');
    const kitFiles = walk(kitDir), kitOwned = kitFiles.filter(isKitOwned), kitGrim = kitFiles.filter(isGrimoire);
    const localFiles = existsSync(path.join(here, 'src')) ? walk(here) : [];

    // 1. kit-owned files
    const kitHashes = hashes(kitDir, kitOwned), localHashes = hashes(here, localFiles.filter((p) => kitOwned.includes(p) || p in (meta.owned ?? {})));
    const k = planKitFiles({ kitHashes, lastOwned: meta.owned ?? {}, localHashes });

    // 2. grimoire: three-way, using the kit as it was at the last sync (read from git)
    const text = (root, p) => readFileSync(path.join(root, p), 'utf8');
    const spark = Object.fromEntries(localFiles.filter(isGrimoire).map((p) => [p, text(here, p)]));
    const kit = Object.fromEntries(kitGrim.map((p) => [p, text(kitDir, p)]));
    let base = null;
    if (meta.kit.commit && tryGit(kitDir, 'cat-file', '-e', meta.kit.commit + '^{commit}') !== null) {
      base = {};
      for (const p of tryGit(kitDir, 'ls-tree', '-r', '--name-only', meta.kit.commit).split('\n').filter(isGrimoire)) base[p] = git(kitDir, 'show', `${meta.kit.commit}:${p}`);
    } else console.warn(`The kit's earlier version (${meta.kit.commit?.slice(0, 7) ?? 'unknown'}) is not available, so changed grimoire files cannot be merged, only reported.`);
    const g = planGrimoire({ kit, base, spark });

    const to = info.commit?.slice(0, 7) ?? 'unknown', from = meta.kit.commit?.slice(0, 7) ?? 'unknown';
    console.log(`\nKit ${from} -> ${to}${dry ? '   (dry run: nothing is written)' : ''}`);
    console.log(`  kit files: ${k.write.length} to write, ${k.remove.length} to remove`);
    for (const p of k.edited) console.log(`    note: you had edited ${p}; the kit's version replaces it (git has yours)`);
    const by = (a) => g.filter((x) => x.action === a);
    console.log(`  grimoire:  ${by('add').length} new, ${by('update').length} updated, ${by('merge').length} merged, ${by('conflict').length} to look at, ${by('gone').length} you deleted (left deleted)`);
    for (const a of by('add')) console.log(`    + ${a.path}`);
    for (const a of by('update')) console.log(`    ~ ${a.path}`);
    for (const a of by('merge')) console.log(`    ⇄ ${a.path} (merged)`);
    for (const a of by('conflict')) console.log(`    ! ${a.path}: ${a.conflicts.join(', ')}  (yours stays; the kit's version goes to grimoire/.incoming/)`);
    if (dry) return;

    for (const p of k.write) put(here, p, read(kitDir, p));
    for (const p of k.remove) rmSync(path.join(here, p), { force: true });
    for (const a of g) {
      if (a.action === 'add' || a.action === 'update' || a.action === 'merge') put(here, a.path, a.text);
      if (a.action === 'conflict') { put(here, 'grimoire/.incoming/' + a.path.slice('grimoire/'.length), a.incoming); if (a.text) put(here, a.path, a.text); }
    }
    meta.kit = { ...meta.kit, commit: info.commit ?? meta.kit.commit, syncedAt: new Date().toISOString() };
    meta.owned = kitHashes;
    put(here, 'kit.json', fmt(meta));
    console.log(by('conflict').length ? '\nDone. Look through grimoire/.incoming/ for the conflicts, then delete that folder.' : '\nDone. Run npm test, then play it.');
  } finally { if (temp) rmSync(temp, { recursive: true, force: true }); }
}

// ------------------------------------------------------------------ status
function cmdStatus() {
  if (!existsSync(path.join(here, 'kit.json'))) die('This is the kit itself, not a spark.');
  const meta = JSON.parse(readFileSync(path.join(here, 'kit.json'), 'utf8')), spark = JSON.parse(readFileSync(path.join(here, 'spark.json'), 'utf8'));
  console.log(`${spark.title} (${spark.id})\nkit ${meta.kit.repo} @ ${meta.kit.commit?.slice(0, 7) ?? 'unknown'}, synced ${meta.kit.syncedAt}`);
  const owned = meta.owned ?? {}, changed = Object.keys(owned).filter((p) => existsSync(path.join(here, p)) && hash(read(here, p)) !== owned[p]);
  console.log(changed.length ? `kit files edited here (they will be overwritten on sync): ${changed.join(', ')}` : 'no kit files edited here');
  if (existsSync(path.join(here, 'grimoire/.incoming'))) console.log('grimoire/.incoming/ has unresolved conflicts from the last sync');
}

const run = { new: cmdNew, sync: cmdSync, status: cmdStatus }[cmd];
if (!run) die('Usage: node tools/spark.mjs new|sync|status   (see docs/SPARKS.md)');
run();
