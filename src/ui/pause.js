// Pause and settings menu. Shown whenever the mouse is released in play (Esc, or the window lost focus).
// It only edits the prefs object it is given and calls back; main.js applies and saves them.
import { PREF_RANGES, PREF_CHOICES } from '../core/prefs.js';
import { keysTableHTML } from './keys.js';

const SLIDERS = [
  ['sensitivity', 'Mouse sensitivity', 0.05, (v) => v.toFixed(2)],
  ['fov', 'Field of view', 1, (v) => Math.round(v) + '°'],
  ['headBob', 'Head bob', 0.05, (v) => (v === 0 ? 'off' : v.toFixed(2))],
  ['master', 'Volume', 0.05, (v) => Math.round(v * 100) + '%'],
];
const TOGGLES = [['invertY', 'Invert vertical look'], ['showFps', 'Show frame rate']];
const CHOICES = [['graphics', 'Graphics', { low: 'Low', medium: 'Medium', high: 'High' }]];

export class PauseMenu {
  /** `opts`: { prefs, onChange(key), onResume(), onResetSettings(), onResetSave() } */
  constructor(root, opts) {
    this.opts = opts;
    const el = this.el = document.createElement('div');
    el.id = 'pause';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Paused');
    el.innerHTML = `
      <div class="card">
        <h1>Paused</h1>
        <p class="tag">Your progress saves by itself.</p>
        <button class="primary" data-act="resume">Resume</button>
        <h2>Settings</h2>
        <div class="rows">
          ${SLIDERS.map(([k, label]) => `<label class="row"><span>${label}</span><input type="range" data-k="${k}" min="${PREF_RANGES[k][0]}" max="${PREF_RANGES[k][1]}" step="${SLIDERS.find((s) => s[0] === k)[2]}"><output data-o="${k}"></output></label>`).join('')}
          ${CHOICES.map(([k, label, names]) => `<label class="row choice"><span>${label}</span><select data-k="${k}">${PREF_CHOICES[k].map((v) => `<option value="${v}">${names[v]}</option>`).join('')}</select></label>`).join('')}
          ${TOGGLES.map(([k, label]) => `<label class="row toggle"><span>${label}</span><input type="checkbox" data-k="${k}"></label>`).join('')}
        </div>
        <details><summary>Controls</summary>${keysTableHTML()}</details>
        <div class="danger">
          <button data-act="reset-settings">Reset settings</button>
          <button data-act="reset-save" class="warn">Erase saved progress…</button>
          <div class="confirm" hidden><span>Erase everything you have collected and start again?</span>
            <button data-act="reset-save-yes" class="warn">Yes, erase</button><button data-act="reset-save-no">Keep it</button></div>
        </div>
      </div>`;
    root.appendChild(el);
    el.addEventListener('input', (e) => {
      const k = e.target.dataset?.k; if (!k) return;
      opts.prefs[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.tagName === 'SELECT' ? e.target.value : Number(e.target.value);
      this.sync(); opts.onChange(k);
    });
    el.addEventListener('click', (e) => {
      const act = e.target.closest?.('[data-act]')?.dataset.act; if (!act) return;
      const confirm = el.querySelector('.confirm');
      if (act === 'resume') opts.onResume();
      else if (act === 'reset-settings') { opts.onResetSettings(); this.sync(); }
      else if (act === 'reset-save') confirm.hidden = false;
      else if (act === 'reset-save-no') confirm.hidden = true;
      else if (act === 'reset-save-yes') opts.onResetSave();
    });
  }

  /** Make the controls show the current prefs. */
  sync() {
    const { prefs } = this.opts;
    for (const [k, , , fmt] of SLIDERS) {
      this.el.querySelector(`input[data-k="${k}"]`).value = prefs[k];
      this.el.querySelector(`output[data-o="${k}"]`).textContent = fmt(prefs[k]);
    }
    for (const [k] of TOGGLES) this.el.querySelector(`input[data-k="${k}"]`).checked = !!prefs[k];
    for (const [k] of CHOICES) this.el.querySelector(`select[data-k="${k}"]`).value = prefs[k];
  }

  get isOpen() { return !this.el.hidden; }
  show() { this.sync(); this.el.querySelector('.confirm').hidden = true; this.el.hidden = false; this.el.querySelector('[data-act="resume"]').focus({ preventScroll: true }); }
  hide() { this.el.hidden = true; }
}
