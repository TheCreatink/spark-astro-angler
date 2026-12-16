import { keysTableHTML } from './keys.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Minimal HUD: crosshair, stamina bar, interaction prompt, toast, click-to-play overlay.
export class Hud {
  constructor(root, { title = 'Emberforge', tagline = 'Kindle a spark. See if it burns.' } = {}) {
    root.innerHTML = `
      <div id="crosshair"></div>
      <div id="vitals"><div class="bar"><i id="stamina"></i></div><span id="mode"></span></div>
      <div id="prompt" hidden><kbd>E</kbd><span></span></div>
      <div id="toast" hidden></div>
      <div id="overlay">
        <div class="card">
          <h1>${esc(title)}</h1>
          <p class="tag">${esc(tagline)}</p>
          <p class="go">Click to play</p>
          ${keysTableHTML()}
        </div>
      </div>
      <div id="stats"></div>`;
    this.el = (id) => root.querySelector('#' + id);
    this.stamina = this.el('stamina');
    this.mode = this.el('mode');
    this.prompt = this.el('prompt');
    this.toastEl = this.el('toast');
    this.overlay = this.el('overlay');
    this.stats = this.el('stats');
    this.toastTimer = 0;
  }

  setStamina(frac) {
    this.stamina.style.width = (frac * 100).toFixed(1) + '%';
    this.stamina.classList.toggle('low', frac < 0.2);
  }
  setMode(name) {
    document.body.classList.toggle('camera-other', name !== 'first');
    this.mode.textContent = { first: 'First person', third: 'Third person', top: 'Top-down' }[name] ?? name;
  }
  setPrompt(text) {
    this.prompt.hidden = !text;
    if (text) this.prompt.querySelector('span').textContent = text;
  }
  toast(text, ms = 2600) {
    this.toastEl.textContent = text;
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { this.toastEl.hidden = true; }, ms);
  }
  showOverlay(show) { this.overlay.hidden = !show; }
  setStats(text) { this.stats.textContent = text; }
}
