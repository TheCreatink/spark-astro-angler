// The directive card (top left) and the scene overlay (boot screen, fades, captions). Plain DOM; the rules are in
// src/directive/directive.js and src/cutscene/cutscene.js.
const GLYPHS = '#%&@$?/\\|<>01';
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, id, cls) => { const e = document.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; return e; };

export class DirectiveCard {
  constructor(root) {
    this.root = el('div', 'directive'); this.root.hidden = true;
    this.label = el('div', null, 'dr-label'); this.chain = el('ol', null, 'dr-chain'); this.tasks = el('ul', null, 'dr-tasks');
    this.root.append(this.label, this.chain, this.tasks);
    root.appendChild(this.root);
    this.sig = ''; this.timer = null;
  }
  /** Show a view from Directives.view(). Redraws only when something changed. */
  render(view) {
    if (!view) { this.root.hidden = true; return; }
    const sig = JSON.stringify(view);
    if (sig === this.sig) return;
    this.sig = sig; this.root.hidden = false;
    this.label.textContent = view.label;
    this.chain.replaceChildren(...view.chain.map((c) => { const li = el('li', null, c.fresh ? 'fresh' : ''); li.textContent = c.text; li.dataset.text = c.text; return li; }));
    this.tasks.replaceChildren(...view.tasks.map((t) => { const li = el('li', null, t.done ? 'done' : ''); li.textContent = t.of ? `${t.text} (${t.have}/${t.of})` : t.text; return li; }));
    this.tasks.hidden = !view.tasks.length;
  }
  /** The rewrite effect: a glitch, and the new steps scramble before they settle. */
  glitch() {
    clearInterval(this.timer);
    this.root.classList.remove('glitch'); void this.root.offsetWidth; this.root.classList.add('glitch');
    setTimeout(() => this.root.classList.remove('glitch'), 1500);
    if (reduced()) return;
    const fresh = [...this.chain.querySelectorAll('li.fresh')];
    const start = performance.now(), final = fresh.map((li) => li.dataset.text);
    this.timer = setInterval(() => {
      const k = Math.min(1, (performance.now() - start) / 1000);
      fresh.forEach((li, i) => { li.textContent = [...final[i]].map((ch, j) => (ch === ' ' || j < k * final[i].length ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(''); });
      if (k >= 1) clearInterval(this.timer);
    }, 55);
  }
}

export class CutsceneView {
  constructor(root) {
    this.root = el('div', 'cs'); this.root.hidden = true;
    this.crt = el('div', null, 'cs-crt'); this.crtText = el('pre'); this.crt.appendChild(this.crtText);
    this.fade = el('div', null, 'cs-fade'); this.caption = el('div', null, 'cs-caption'); this.skip = el('div', null, 'cs-skip'); this.skip.textContent = 'SPACE to skip';
    this.root.append(this.fade, this.crt, this.caption, this.skip); // the boot screen sits over the black, so a scene can start in the dark and the screen can switch on
    root.appendChild(this.root);
    this.hud = root;
  }
  /** `view` from Cutscene.view(), or null when no scene is playing. */
  render(view) {
    this.root.hidden = !view; this.hud.classList.toggle('in-cutscene', !!view?.hideHud);
    if (!view) return;
    this.crt.hidden = !view.crt;
    if (view.crt) { this.crt.style.opacity = view.crt.alpha; this.crtText.textContent = view.crt.lines.join('\n') + (Math.floor(view.t * 2) % 2 ? ' _' : '  '); }
    this.fade.style.background = view.fade.color; this.fade.style.opacity = view.fade.alpha;
    this.caption.textContent = view.caption ?? ''; this.caption.hidden = !view.caption;
    this.skip.hidden = !view.canSkip;
  }
}
