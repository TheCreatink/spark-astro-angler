// Bard's Stage: audition every sound in the songbook, and see its measured peak and length.
import { Bard } from './bard.js';
import { renderSound, startLoop } from './voices.js';
import { analyse, validateSongbook } from './rules.js';

const book = await (await fetch('./grimoire/songbook.json')).json();
const abilityIds = Object.keys(await (await fetch('./grimoire/abilities.json')).json()).filter((k) => !k.startsWith('_'));
const bard = new Bard(book);
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

const issues = validateSongbook(book, abilityIds);
if (issues.length) { $('issues').hidden = false; $('issues').innerHTML = issues.map((i) => `<div>${i.replace(/</g, '&lt;')}</div>`).join(''); }

const groups = [
  ['Footsteps and movement', (n) => n.startsWith('step-') || ['swim', 'jump', 'land'].includes(n)],
  ['Pick-ups, crafting and menus', (n) => ['pickup', 'craft', 'deny', 'equip', 'ui-open', 'ui-close', 'ui-tick', 'unlock', 'shrine'].includes(n)],
  ['Abilities', (n) => n.startsWith('ability')],
  ['Scattered sounds (birds, crickets, fire)', (n) => ['bird-a', 'bird-b', 'cricket', 'pop', 'pop-low'].includes(n)],
  ['Puzzles (plates, switches, locks, gates)', (n) => ['plate-down', 'plate-up', 'switch', 'lock-click', 'solved', 'gate-open', 'gate-close', 'circuit-turn'].includes(n)],
  ['Story (directive card)', (n) => ['directive-glitch'].includes(n)],
  ['Other', () => true],   // anything a spark adds still shows up and is measured
];
const used = new Set();
const report = [];
function volume() { const v = Number($('vol').value); if (bard.master) bard.master.gain.value = v; return v; }
function ensure() { bard.unlock(); volume(); }

for (const [title, test] of groups) {
  const names = Object.keys(book.sounds).filter((n) => !used.has(n) && test(n));
  if (!names.length) continue;
  names.forEach((n) => used.add(n));
  $('groups').appendChild(el('h2', '', title));
  const grid = el('div', 'grid'); $('groups').appendChild(grid);
  for (const name of names) {
    const card = el('div', 'card'), left = el('div'), meta = el('div', 'meta', 'measuring…');
    left.appendChild(el('div', 'name', name)); left.appendChild(meta);
    const b = el('button', '', 'Play'); b.type = 'button';
    b.addEventListener('click', () => { ensure(); setTimeout(() => bard.play(name), bard.ready ? 0 : 150); });
    card.append(left, b); grid.appendChild(card);
    renderSound(book, name).then((x) => {
      const a = analyse(x, 44100), db = 20 * Math.log10(Math.max(a.peak, 1e-6));
      const cls = a.nan || a.peak > 0.95 ? 'bad' : a.peak < 0.03 ? 'warn' : 'ok';
      meta.innerHTML = `<span class="${cls}">peak ${db.toFixed(1)} dB</span> · ${a.seconds.toFixed(2)} s`;
      report.push({ name, peak: a.peak, rms: a.rms, seconds: a.seconds, nan: a.nan });
    });
  }
}

// Beds and emitters that loop.
const loops = [...Object.entries(book.ambience ?? {}).filter(([, a]) => a.loop).map(([id, a]) => [`ambience: ${id}`, a.loop, a.level]),
  ...Object.entries(book.emitters ?? {}).filter(([, e]) => e.loop).map(([id, e]) => [`emitter: ${id}`, e.loop, e.level])];
$('groups').appendChild(el('h2', '', 'Loops (ambience and hums)'));
const lgrid = el('div', 'grid'); $('groups').appendChild(lgrid);
const running = new Map();
for (const [label, layers, level] of loops) {
  const card = el('div', 'card'); card.appendChild(el('div', 'name', label));
  const b = el('button', '', 'Start'); b.type = 'button';
  b.addEventListener('click', () => {
    ensure();
    setTimeout(() => {
      if (!bard.ready) return;
      if (running.has(label)) { running.get(label).stop(); running.delete(label); b.textContent = 'Start'; b.classList.remove('on'); return; }
      const l = startLoop(bard.ctx, bard.master, bard.noises, layers); l.gain.gain.value = level;
      running.set(label, l); b.textContent = 'Stop'; b.classList.add('on');
    }, bard.ready ? 0 : 150);
  });
  card.appendChild(b); lgrid.appendChild(card);
}
$('stop').addEventListener('click', () => { for (const l of running.values()) l.stop(); running.clear(); lgrid.querySelectorAll('button').forEach((x) => { x.textContent = 'Start'; x.classList.remove('on'); }); });
$('vol').addEventListener('input', volume);
window.__bardStage = { report, bard, book, issues };
