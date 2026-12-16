// The Scribe: notes and dialogue. Pure logic with no browser in it, so it is tested in plain Node.
// Format: docs/SCRIBE.md. The text and the branching live in grimoire/scrolls/, not in code.

// ---- conditions ("if") and effects ("do") ----
// A condition list means ALL of them must hold. State comes from an adapter `st`:
//   flag(id) setFlag(id, bool) has(item, n) fits(item, n) give(item, n) take(item, n) ability(id) toast(text) sound(name)
// Optional, for the story: currentDirective() setDirective(id) playCutscene(id) count(item)

const COND_KEYS = ['flag', 'noFlag', 'has', 'lacks', 'ability', 'directive', 'not', 'any'];
const EFFECT_KEYS = ['set', 'clear', 'give', 'take', 'toast', 'sound', 'directive', 'cutscene'];

export function check(cond, st) {
  return [].concat(cond ?? []).every((c) => {
    if ('flag' in c) return !!st.flag(c.flag);
    if ('noFlag' in c) return !st.flag(c.noFlag);
    if ('has' in c) return st.has(c.has, c.n ?? 1);
    if ('lacks' in c) return !st.has(c.lacks, c.n ?? 1);
    if ('ability' in c) return !!st.ability(c.ability);
    if ('directive' in c) return st.currentDirective?.() === c.directive; // the stage the card is on now
    if ('not' in c) return !check(c.not, st);
    if ('any' in c) return c.any.some((x) => check(x, st));
    throw new Error(`Unknown condition ${JSON.stringify(c)}`);
  });
}

/** Can every effect happen? (A give needs room, a take needs the items.) Nothing is changed. */
export function preflight(effects, st) {
  for (const e of [].concat(effects ?? [])) {
    if ('give' in e && !(st.fits(e.give, e.n ?? 1) >= (e.n ?? 1))) return { ok: false, reason: 'Your pack is full.' };
    if ('take' in e && !st.has(e.take, e.n ?? 1)) return { ok: false, reason: 'You do not have that.' };
  }
  return { ok: true };
}

/** Run the effects. A give that no longer fits is skipped with a message (preflight normally prevents this). */
export function apply(effects, st) {
  for (const e of [].concat(effects ?? [])) {
    if ('set' in e) st.setFlag(e.set, true);
    else if ('clear' in e) st.setFlag(e.clear, false);
    else if ('give' in e) { if (st.give(e.give, e.n ?? 1) < (e.n ?? 1)) st.toast('Your pack is full.'); else st.toast(`+${e.n ?? 1} ${st.itemName?.(e.give) ?? e.give}`); }
    else if ('take' in e) st.take(e.take, e.n ?? 1);
    else if ('toast' in e) st.toast(e.toast);
    else if ('sound' in e) st.sound(e.sound);
    else if ('directive' in e) st.setDirective?.(e.directive);   // rewrite the directive card
    else if ('cutscene' in e) st.playCutscene?.(e.cutscene);      // play a scene (queued if one is running)
  }
}

// ---- a conversation ----
export class Dialogue {
  constructor(scroll, st) {
    this.scroll = scroll; this.st = st; this.id = null; this.ended = false; this.notice = '';
    const first = this.#start();
    this.#enter(first, true);
  }

  #start() {
    const s = this.scroll.start;
    if (typeof s === 'string') return s;
    for (const e of s) if (check(e.if, this.st)) return e.node;
    return this.scroll.start.at(-1).node;
  }
  get node() { return this.scroll.nodes[this.id]; }
  #enter(id, quiet = false) { this.id = id; apply(this.node.do, this.st); if (quiet) this.notice = ''; }

  /** What to show now: who speaks, the lines, the choices you can pick, and whether "Continue" applies. */
  view() {
    const n = this.node;
    const lines = [].concat(n.say);
    const choices = (n.choices ?? []).map((c, i) => ({ c, i })).filter(({ c }) => check(c.if, this.st)).map(({ c, i }) => ({ index: i, text: c.text }));
    const hasChoices = !!n.choices?.length && choices.length > 0;
    return { speaker: n.speaker ?? this.scroll.speaker ?? '', lines, choices, canContinue: !hasChoices && !this.ended, ended: this.ended, notice: this.notice, last: !hasChoices && !n.next };
  }

  /** Pick a visible choice by its position among the visible ones (0 is the first shown). */
  choose(visibleIndex) {
    const v = this.view();
    const pick = v.choices[visibleIndex]; if (!pick) return false;
    const c = this.node.choices[pick.index];
    return this.#go(c.next, c.do);
  }
  /** Move on from a node that has no choices: its `next`, or the end. */
  advance() { const n = this.node; return this.#go(n.next, null); }

  #go(next, effects) {
    const target = next ? this.scroll.nodes[next] : null;
    const pf = preflight([].concat(effects ?? [], target?.do ?? []), this.st);
    if (!pf.ok) { this.notice = pf.reason; return false; }
    this.notice = '';
    apply(effects, this.st);
    if (!next) { this.ended = true; return true; }
    this.#enter(next);
    return true;
  }
}

// ---- the whole library ----
export class Scribe {
  /** `scrolls`: every scroll, in the order of index.json. `st`: the state adapter. */
  constructor(scrolls, st) { this.list = scrolls; this.byId = Object.fromEntries(scrolls.map((s) => [s.id, s])); this.st = st; }
  readFlag(id) { return `read:${id}`; }
  isRead(id) { return !!this.st.flag(this.readFlag(id)); }

  /** The scroll that answers "interact" at a point of interest right now (first whose `if` holds), or null. */
  at(poiId) { return this.list.find((s) => s.at === poiId && check(s.if, this.st)) ?? null; }

  /** Open a scroll: { kind: 'note', scroll, firstRead } or { kind: 'dialogue', dialogue }. */
  open(id) {
    const s = this.byId[id]; if (!s) return null;
    if (s.type === 'dialogue') return { kind: 'dialogue', scroll: s, dialogue: new Dialogue(s, this.st) };
    const firstRead = !this.isRead(id);
    if (firstRead) { this.st.setFlag(this.readFlag(id), true); apply(s.do, this.st); }
    return { kind: 'note', scroll: s, firstRead };
  }

  /** Notes read so far, in index order, and how many exist. */
  journal() {
    const notes = this.list.filter((s) => s.type === 'note');
    return { entries: notes.filter((s) => this.isRead(s.id)), total: notes.length };
  }
}

// ---- checking the data ----
/** Problems in a condition list, pushed onto `errors`. `ctx`: { items, abilities } objects (optional). */
export function checkConds(c, where, ctx = {}, errors = []) {
  const items = new Set(Object.keys(ctx.items ?? {})), abilities = new Set(Object.keys(ctx.abilities ?? {}));
  for (const x of [].concat(c ?? [])) {
    const keys = Object.keys(x).filter((k) => COND_KEYS.includes(k));
    if (keys.length !== 1 || Object.keys(x).some((k) => !COND_KEYS.includes(k) && k !== 'n')) { errors.push(`${where}: a condition needs exactly one of ${COND_KEYS.join(', ')} (got ${JSON.stringify(x)})`); continue; }
    const k = keys[0];
    if ((k === 'has' || k === 'lacks') && ctx.items && !items.has(x[k])) errors.push(`${where}: no item called "${x[k]}"`);
    if (k === 'ability' && ctx.abilities && !abilities.has(x.ability)) errors.push(`${where}: no ability called "${x.ability}"`);
    if (k === 'directive' && ctx.directives && !ctx.directives.includes(x.directive)) errors.push(`${where}: no directive stage called "${x.directive}"`);
    if (k === 'not') checkConds(x.not, where, ctx, errors);
    if (k === 'any') checkConds(x.any, where, ctx, errors);
  }
  return errors;
}

/** Problems in an effect list, pushed onto `errors`. */
export function checkEffects(e, where, ctx = {}, errors = []) {
  const items = new Set(Object.keys(ctx.items ?? {}));
  for (const x of [].concat(e ?? [])) {
    const keys = Object.keys(x).filter((k) => EFFECT_KEYS.includes(k));
    if (keys.length !== 1 || Object.keys(x).some((k) => !EFFECT_KEYS.includes(k) && k !== 'n')) { errors.push(`${where}: an effect needs exactly one of ${EFFECT_KEYS.join(', ')} (got ${JSON.stringify(x)})`); continue; }
    const k = keys[0];
    if ((k === 'give' || k === 'take') && ctx.items && !items.has(x[k])) errors.push(`${where}: no item called "${x[k]}"`);
    if (k === 'directive' && ctx.directives && !ctx.directives.includes(x.directive)) errors.push(`${where}: no directive stage called "${x.directive}"`);
    if (k === 'cutscene' && ctx.cutscenes && !ctx.cutscenes.includes(x.cutscene)) errors.push(`${where}: no cutscene called "${x.cutscene}"`);
  }
  return errors;
}

/** Returns { errors, warnings } for a list of scrolls. `ctx`: { items, abilities, pois } (id lists or objects). */
export function checkScrolls(list, ctx = {}) {
  const errors = [], warnings = [];
  const items = new Set(Object.keys(ctx.items ?? {})), abilities = new Set(Object.keys(ctx.abilities ?? {})), pois = new Set(ctx.pois ?? []);
  const ids = new Set();
  const text = (v) => typeof v === 'string' ? v.trim().length > 0 : Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x.trim().length > 0);
  const len = (v) => [].concat(v).join(' ').length;

  const condIssues = (c, where) => checkConds(c, where, ctx, errors);
  const effIssues = (e, where) => checkEffects(e, where, ctx, errors);

  for (const s of list) {
    const w = `scroll "${s.id}"`;
    if (!s.id || typeof s.id !== 'string') { errors.push('a scroll has no id'); continue; }
    if (ids.has(s.id)) errors.push(`${w}: duplicate id`); ids.add(s.id);
    if (s.type !== 'note' && s.type !== 'dialogue') { errors.push(`${w}: type must be "note" or "dialogue"`); continue; }
    if (s.at && ctx.pois && !pois.has(s.at)) errors.push(`${w}: "at" names a point of interest that does not exist ("${s.at}")`);
    if (s.at && s.found) errors.push(`${w}: use "at" or "found", not both`);
    if (s.found && !(typeof s.found.near === 'string' && Array.isArray(s.found.range) && s.found.range.length === 2 && s.found.range[0] >= 0 && s.found.range[1] > s.found.range[0])) errors.push(`${w}: "found" needs near (a poi id, or "spawn") and range [min, max] metres`);
    if (s.found && s.type !== 'note') errors.push(`${w}: only notes can be found lying around`);
    condIssues(s.if, w);
    if (s.type === 'note') {
      if (!text(s.title)) errors.push(`${w}: needs a title`);
      if (!text(s.text)) errors.push(`${w}: needs text`);
      else if (len(s.text) > 1400) warnings.push(`${w}: ${len(s.text)} characters; notes read best under 1400`);
      if (s.style && !['paper', 'stone', 'sign'].includes(s.style)) errors.push(`${w}: style must be paper, stone or sign`);
      effIssues(s.do, w);
    } else {
      if (!s.nodes || typeof s.nodes !== 'object' || !Object.keys(s.nodes).length) { errors.push(`${w}: needs "nodes"`); continue; }
      const starts = typeof s.start === 'string' ? [{ node: s.start }] : s.start;
      if (!Array.isArray(starts) || !starts.length) { errors.push(`${w}: needs "start"`); continue; }
      starts.forEach((e) => { if (!s.nodes[e.node]) errors.push(`${w}: start names a missing node "${e.node}"`); condIssues(e.if, `${w} start`); });
      if (Array.isArray(s.start) && s.start.at(-1).if) warnings.push(`${w}: the last start has a condition; give it a plain fallback`);
      const reach = new Set(), todo = starts.map((e) => e.node).filter((n) => s.nodes[n]);
      while (todo.length) { const id = todo.pop(); if (reach.has(id)) continue; reach.add(id); const n = s.nodes[id]; for (const t of [n.next, ...(n.choices ?? []).map((c) => c.next)]) if (t && s.nodes[t]) todo.push(t); }
      for (const [id, n] of Object.entries(s.nodes)) {
        const nw = `${w} node "${id}"`;
        if (!text(n.say)) errors.push(`${nw}: needs "say"`);
        else if (len(n.say) > 500) warnings.push(`${nw}: ${len(n.say)} characters; keep a line under 500`);
        if (!n.speaker && !s.speaker) warnings.push(`${nw}: nobody is named as the speaker`);
        if (n.next && !s.nodes[n.next]) errors.push(`${nw}: next names a missing node "${n.next}"`);
        if (n.next && n.choices) errors.push(`${nw}: use "next" or "choices", not both`);
        if (n.choices) {
          if (!n.choices.length || n.choices.length > 6) errors.push(`${nw}: needs 1 to 6 choices`);
          n.choices.forEach((c, i) => {
            const cw = `${nw} choice ${i + 1}`;
            if (!text(c.text)) errors.push(`${cw}: needs text`);
            if (c.next && !s.nodes[c.next]) errors.push(`${cw}: next names a missing node "${c.next}"`);
            condIssues(c.if, cw); effIssues(c.do, cw);
          });
          if (n.choices.every((c) => c.if)) warnings.push(`${nw}: every choice has a condition; if none holds the conversation ends there`);
        }
        effIssues(n.do, nw);
        if (!reach.has(id)) warnings.push(`${nw}: nothing leads here`);
      }
    }
  }
  return { errors, warnings };
}
