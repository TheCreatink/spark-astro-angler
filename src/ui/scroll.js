// Notes, conversations and the journal, drawn over the game. It only shows what the Scribe hands it:
// the logic (conditions, effects, branching) is in src/scribe/scribe.js.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const paras = (v) => [].concat(v).map((p) => `<p>${esc(p)}</p>`).join('');

export class ScrollUI {
  /** `onClose()` is called when the person dismisses whatever is showing. */
  constructor(root, { onClose }) {
    this.onClose = onClose;
    const el = this.el = document.createElement('div');
    el.id = 'scroll'; el.hidden = true; el.setAttribute('role', 'dialog');
    root.appendChild(el);
    this.mode = null; this.dialogue = null; this.journal = null;
    el.addEventListener('click', (e) => this.#click(e));
    // While open this takes the keyboard (capture, before the game's own handlers), so Esc closes it instead of pausing.
    addEventListener('keydown', (e) => this.#key(e), true);
  }
  get isOpen() { return !this.el.hidden; }

  hide() { this.el.hidden = true; this.mode = null; this.dialogue = null; this.journal = null; this.el.innerHTML = ''; }

  showNote(scroll, { firstRead = false } = {}) {
    this.mode = 'note'; this.el.hidden = false; this.el.className = 'is-note';
    this.el.setAttribute('aria-label', scroll.title);
    this.el.innerHTML = `<article class="sheet ${esc(scroll.style ?? 'paper')}">
      <h2>${esc(scroll.title)}</h2><div class="body">${paras(scroll.text)}</div>
      <footer>${firstRead ? '<span class="added">Added to your journal (J)</span>' : '<span></span>'}<button data-act="close" class="primary">Close</button></footer></article>`;
    this.el.querySelector('[data-act=close]').focus({ preventScroll: true });
  }

  showDialogue(dialogue) { this.mode = 'dialogue'; this.dialogue = dialogue; this.el.hidden = false; this.el.className = 'is-talk'; this.#renderDialogue(); }
  #renderDialogue() {
    const v = this.dialogue.view();
    this.el.setAttribute('aria-label', v.speaker || 'Conversation');
    this.el.innerHTML = `<section class="talk">
      ${v.speaker ? `<div class="who">${esc(v.speaker)}</div>` : ''}
      <div class="lines">${paras(v.lines)}</div>
      ${v.notice ? `<div class="notice">${esc(v.notice)}</div>` : ''}
      <ol class="choices">${v.choices.map((c, i) => `<li><button data-act="choose" data-i="${i}"><kbd>${i + 1}</kbd>${esc(c.text)}</button></li>`).join('')}</ol>
      ${v.canContinue ? `<button data-act="next" class="primary">${v.last ? 'Close' : 'Continue'}</button>` : ''}
      ${!v.canContinue && !v.choices.length ? '<button data-act="close" class="primary">Close</button>' : ''}
    </section>`;
    this.el.querySelector('button')?.focus({ preventScroll: true });
  }

  showJournal({ entries, total }, openId = null) {
    this.mode = 'journal'; this.journal = { entries, total }; this.el.hidden = false; this.el.className = 'is-note';
    this.el.setAttribute('aria-label', 'Journal');
    const cur = entries.find((e) => e.id === openId) ?? entries[0];
    this.journal.cur = cur?.id ?? null;
    this.el.innerHTML = `<article class="sheet journal paper">
      <h2>Journal <small>${entries.length} of ${total} notes found</small></h2>
      ${entries.length ? `<div class="jcols"><ul class="jlist">${entries.map((e) => `<li><button data-act="entry" data-id="${esc(e.id)}" class="${e.id === cur.id ? 'sel' : ''}">${esc(e.title)}</button></li>`).join('')}</ul>
        <div class="body jbody"><h3>${esc(cur.title)}</h3>${paras(cur.text)}</div></div>`
        : '<div class="body"><p class="muted">Nothing yet. Notes you read are kept here.</p></div>'}
      <footer><span></span><button data-act="close" class="primary">Close</button></footer></article>`;
    this.el.querySelector('[data-act=close]').focus({ preventScroll: true });
  }

  #click(e) {
    const b = e.target.closest?.('[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'close') this.onClose();
    else if (a === 'choose') this.#choose(Number(b.dataset.i));
    else if (a === 'next') this.#next();
    else if (a === 'entry') this.showJournal(this.journal, b.dataset.id);
  }
  #choose(i) { if (this.dialogue.choose(i) || this.dialogue.view().notice) this.#afterStep(); }
  #next() { this.dialogue.advance(); this.#afterStep(); }
  #afterStep() { if (this.dialogue.view().ended) this.onClose(); else this.#renderDialogue(); }

  #key(e) {
    if (this.el.hidden) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.code === 'Escape' || (e.code === 'KeyJ' && this.mode === 'journal') || (e.code === 'KeyE' && this.mode === 'note')) { stop(); if (!e.repeat) this.onClose(); return; }
    if (this.mode === 'dialogue') {
      const d = /^Digit([1-9])$/.exec(e.code);
      if (d) { stop(); if (!e.repeat) this.#choose(Number(d[1]) - 1); return; }
      if (['Enter', 'Space', 'KeyE'].includes(e.code) && this.dialogue.view().canContinue) { stop(); if (!e.repeat) this.#next(); return; }
    }
    if (e.code === 'Tab') return; // let focus move between buttons
    if (e.code !== 'Enter' && e.code !== 'Space') stop(); // keep game keys (move, jump, inventory) from reaching the game
  }
}
