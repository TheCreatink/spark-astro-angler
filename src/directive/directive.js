// The directive: a short chain of goals the player is following, shown in a corner card, which the story rewrites.
// Pure logic with no browser in it, tested in plain Node. Format: docs/CHRONICLER.md. Stages are data in grimoire/directives.json.
import { check, checkConds } from '../scribe/scribe.js';

/**
 * `defs`: { start, stages: { id: { label, chain: [text...], tasks?: [{ text, done?: [conditions], progress?: { item, of } }] } } }.
 * `store`: { get(), set(id) } holds the current stage id (the game saves it). `st`: the Scribe's state adapter (flag, has, count ...).
 */
export class Directives {
  constructor(defs, store, st) {
    this.defs = defs ?? { stages: {} }; this.store = store; this.st = st;
    if (store.get() === null && this.defs.start) store.set(this.defs.start); // the first stage appears without a glitch
    this.shown = store.get();
  }
  get id() { return this.store.get(); }
  get stage() { return this.defs.stages?.[this.id] ?? null; }

  /** Moves to a stage. Returns { changed, from, to, fresh } where `fresh` are the chain steps that were not in the old chain. */
  set(id) {
    const to = this.defs.stages?.[id]; if (!to) throw new Error(`No directive stage "${id}"`);
    const from = this.id, old = new Set(this.stage?.chain ?? []);
    if (from === id) return { changed: false, from, to: id, fresh: [] };
    this.store.set(id);
    return { changed: true, from, to: id, fresh: to.chain.filter((c) => !old.has(c)) };
  }

  /** What the card shows: { id, label, chain: [{ text, fresh }], tasks: [{ text, done, have?, of? }] } or null before the first stage. */
  view(fresh = []) {
    const s = this.stage; if (!s) return null;
    const isNew = new Set(fresh);
    return {
      id: this.id, label: s.label,
      chain: s.chain.map((text) => ({ text, fresh: isNew.has(text) })),
      tasks: (s.tasks ?? []).map((t) => {
        if (t.progress) { const have = Math.min(t.progress.of, this.st.count?.(t.progress.item) ?? 0); return { text: t.text, done: have >= t.progress.of, have, of: t.progress.of }; }
        return { text: t.text, done: t.done ? check(t.done, this.st) : false };
      }),
    };
  }
}

/** Checks grimoire/directives.json. `ctx`: { items } (object of item defs, optional). Returns { errors, warnings }. */
export function checkDirectives(defs, ctx = {}) {
  const errors = [], warnings = [];
  const stages = defs?.stages ?? {};
  if (!Object.keys(stages).length) { if (!defs?.stages) warnings.push('no "stages" list'); return { errors, warnings }; } // an empty list is a spark with no story yet
  if (defs.start && !stages[defs.start]) errors.push(`start: no stage called "${defs.start}"`);
  if (!defs.start) warnings.push('no "start" stage: the card stays hidden until a rule sets a directive');
  for (const [id, s] of Object.entries(stages)) {
    const w = `stage "${id}"`;
    if (typeof s.label !== 'string' || !s.label) errors.push(`${w}: needs a label`);
    if (!Array.isArray(s.chain) || !s.chain.length || !s.chain.every((c) => typeof c === 'string' && c)) errors.push(`${w}: chain must be a list of text`);
    else if (new Set(s.chain).size !== s.chain.length) warnings.push(`${w}: a step appears twice in the chain (the glitch cannot tell them apart)`);
    (s.tasks ?? []).forEach((t, i) => {
      const tw = `${w} task ${i + 1}`;
      if (typeof t.text !== 'string' || !t.text) errors.push(`${tw}: needs text`);
      if (t.progress) {
        if (!(Number.isInteger(t.progress.of) && t.progress.of > 0)) errors.push(`${tw}: progress.of must be a whole number above 0`);
        if (ctx.items && !ctx.items[t.progress.item]) errors.push(`${tw}: no item called "${t.progress.item}"`);
      } else if (!t.done) warnings.push(`${tw}: has no "done" condition or "progress", so it never ticks`);
      else checkConds(t.done, tw, ctx, errors);
    });
  }
  return { errors, warnings };
}
