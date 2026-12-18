// How a spark takes in a newer kit. Pure functions, no file or git access, so they are tested in plain Node.
// Format and the reasons: docs/SPARKS.md.

/** Replaced wholesale on every sync. A spark does not edit these (it has spark/ for its own code). */
export const KIT_OWNED = ['src', 'vendor', 'tools', 'docs', 'assets/kit', 'index.html', 'forge.html', 'bard.html', 'package.json', 'CLAUDE.md', '.gitignore'];
/** Belongs to the spark. Sync only ever merges grimoire/ (see below) and leaves the rest alone. */
export const SPARK_OWNED = ['grimoire', 'assets', 'spark', 'spark.json', 'SPARK.md', 'README.md', 'kit.json'];
/** Never copied or synced. */
export const SKIP = ['node_modules', '.git', 'tools/out', 'grimoire/briefs', 'grimoire/.incoming'];
/** Kept even though grimoire/briefs is skipped. */
export const KEEP_ANYWAY = ['grimoire/briefs/README.md'];

export const isSkipped = (p) => !KEEP_ANYWAY.includes(p) && SKIP.some((s) => p === s || p.startsWith(s + '/'));
export const isKitOwned = (p) => !isSkipped(p) && KIT_OWNED.some((k) => p === k || p.startsWith(k + '/'));
export const isGrimoire = (p) => !isSkipped(p) && p.startsWith('grimoire/');

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isObj(a) && isObj(b)) { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => k in b && same(a[k], b[k])); }
  return false;
}

/**
 * A three-way merge of JSON. `base` is what the kit said last time, `kit` is what it says now, `spark` is the spark's copy.
 * A part that only one side changed takes that side's change. A part both changed differently is a conflict: the spark's
 * version stays and the path is reported. `lists: true` (index files) merges arrays of ids by adding what the kit added.
 * `undefined` means "not there" at any level. Returns { value, conflicts }.
 */
export function merge3(base, kit, spark, { lists = false } = {}, path = '') {
  const conflicts = [];
  const go = (b, k, s, at) => {
    if (same(s, b)) return k;          // the spark did not touch it: take the kit's
    if (same(k, b) || same(k, s)) return s; // the kit did not change it, or both agree: keep the spark's
    if (isObj(k) && isObj(s)) {
      const bb = isObj(b) ? b : {}, out = {};
      for (const key of [...Object.keys(s), ...Object.keys(k)]) {
        if (key in out) continue;
        const v = go(bb[key], k[key], s[key], at ? `${at}.${key}` : key);
        if (v !== undefined) out[key] = v;
      }
      return out;
    }
    if (lists && Array.isArray(k) && Array.isArray(s) && [...k, ...s].every((x) => typeof x === 'string')) {
      const old = Array.isArray(b) ? b : [];
      return [...s, ...k.filter((x) => !old.includes(x) && !s.includes(x))];
    }
    conflicts.push(at || '(whole file)');
    return s;
  };
  const value = go(base, kit, spark, path);
  return { value, conflicts };
}

const isJson = (p) => p.endsWith('.json');
const isIndex = (p) => /(^|\/)index\.json$/.test(p);
export const fmt = (v) => JSON.stringify(v, null, 1) + '\n';

/**
 * Plans the grimoire part of a sync. Each argument maps a path (such as "grimoire/items.json") to its text:
 * `kit` (the new kit), `base` (the kit as it was at the last sync, or null when unknown) and `spark` (the spark now).
 * Returns actions: { path, action, text?, conflicts?, incoming? }, where action is one of
 *  add       the kit has a new file: copy it in
 *  update    the spark never touched it: take the kit's
 *  merge     both changed it, and the changes fit together (JSON only): write the merged file
 *  conflict  both changed the same thing: the spark's stays; `incoming` is the kit's version to look at
 *  keep      only the spark changed it, or nothing changed (not listed unless `all`)
 *  gone      the spark deleted it on purpose: left deleted
 */
export function planGrimoire({ kit, base, spark }, { all = false } = {}) {
  const out = [];
  for (const path of Object.keys(kit).filter(isGrimoire).sort()) {
    const k = kit[path], s = spark[path], b = base ? base[path] : undefined;
    if (s === undefined) { out.push(b !== undefined ? { path, action: 'gone' } : { path, action: 'add', text: k }); continue; }
    if (k === s) { if (all) out.push({ path, action: 'keep' }); continue; }
    if (b !== undefined && s === b) { out.push({ path, action: 'update', text: k }); continue; }
    if (b !== undefined && k === b) { if (all) out.push({ path, action: 'keep' }); continue; }
    if (isJson(path) && b !== undefined) {
      let kj, sj, bj;
      try { kj = JSON.parse(k); sj = JSON.parse(s); bj = JSON.parse(b); } catch { out.push({ path, action: 'conflict', conflicts: ['(not valid JSON)'], incoming: k }); continue; }
      const m = merge3(bj, kj, sj, { lists: isIndex(path) });
      if (!m.conflicts.length) out.push({ path, action: 'merge', text: fmt(m.value) });
      else out.push({ path, action: 'conflict', conflicts: m.conflicts, incoming: k, text: fmt(m.value) });
      continue;
    }
    out.push({ path, action: 'conflict', conflicts: ['(whole file; no earlier kit version to compare)'], incoming: k });
  }
  return out;
}

/**
 * Plans the kit-owned part: every kit file is written; a file the previous kit had and this one does not is removed.
 * `kitHashes` and `lastOwned` map path to hash; `localHashes` is what the spark has now (to warn about local edits).
 */
export function planKitFiles({ kitHashes, lastOwned = {}, localHashes = {} }) {
  const write = [], remove = [], edited = [];
  for (const [p, h] of Object.entries(kitHashes)) {
    if (localHashes[p] !== h) write.push(p);
    if (localHashes[p] !== undefined && lastOwned[p] !== undefined && localHashes[p] !== lastOwned[p] && localHashes[p] !== h) edited.push(p);
  }
  for (const p of Object.keys(lastOwned)) if (!(p in kitHashes) && localHashes[p] !== undefined) remove.push(p);
  return { write, remove, edited };
}
