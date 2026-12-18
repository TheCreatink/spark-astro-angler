// Forge Bench: browse, edit and export primitive models. Edits rebuild live; drafts persist in this browser only.
import { Armoury, buildModel } from '../forge/forge.js';
import { Stage } from './stage.js';
import { GLTFExporter } from '../../vendor/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from '../../vendor/jsm/exporters/OBJExporter.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const BASE = './grimoire/armoury/';
const DRAFTS_KEY = 'emberforge.bench.drafts';
const NEW_KEY = 'emberforge.bench.new';
const STARTER = `{
  "name": "New model",
  "tags": ["prop"],
  "parts": [
    { "id": "body", "shape": "box", "size": [1, 1, 1], "pos": [0, 0.5, 0], "color": "#a9783f" }
  ]
}
`;

const store = {
  read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable: drafts just will not persist */ } },
};

async function boot() {
  const palette = await (await fetch('./grimoire/palette.json')).json();
  const armoury = await new Armoury(palette).load(BASE);
  const index = (await (await fetch(BASE + 'index.json')).json()).models;
  const originals = new Map(await Promise.all(index.map(async (id) => [id, await (await fetch(`${BASE}${id}.json`)).text()])));
  const drafts = new Map(Object.entries(store.read(DRAFTS_KEY, {})));
  const created = new Set(store.read(NEW_KEY, []));
  const texts = new Map();
  for (const id of index) texts.set(id, drafts.get(id) ?? originals.get(id));
  for (const id of [...created]) { if (drafts.has(id)) texts.set(id, drafts.get(id)); else created.delete(id); }
  for (const [id, text] of texts) { try { armoury.register(id, JSON.parse(text)); } catch { /* shown when selected */ } }

  const bare = params.has('sheet') || params.has('view') || params.get('ui') === '0';
  if (bare) document.body.classList.add('bare');
  const stage = new Stage($('view'), $('labels'), palette, armoury);
  stage.sheetMode = params.has('sheet');

  let current = null, timer = 0, tris = new Map();
  const ids = () => [...index, ...[...created].filter((id) => !index.includes(id))];
  const isDraft = (id) => texts.get(id) !== originals.get(id);

  const persist = () => {
    const out = {};
    for (const id of ids()) if (isDraft(id)) out[id] = texts.get(id);
    store.write(DRAFTS_KEY, out);
    store.write(NEW_KEY, [...created]);
  };

  // ---- list
  function renderList() {
    const q = $('filter').value.trim().toLowerCase();
    const ul = $('list');
    ul.replaceChildren();
    for (const id of ids().filter((i) => i.includes(q))) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      if (id === current) b.setAttribute('aria-current', 'true');
      const name = document.createElement('span');
      name.textContent = id;
      const meta = document.createElement('span');
      meta.className = 'tris';
      meta.textContent = (isDraft(id) ? '● ' : '') + (tris.get(id) ?? '');
      if (isDraft(id)) meta.classList.add('dot');
      b.append(name, meta);
      b.addEventListener('click', () => select(id));
      li.append(b);
      ul.append(li);
    }
  }
  function measureAll() {
    for (const id of ids()) {
      try { tris.set(id, armoury.build(id).userData.stats.triangles); } catch { tris.set(id, ''); }
    }
  }

  // ---- issues and readout
  function showIssues(issues, jsonError) {
    const box = $('issues');
    box.replaceChildren();
    const add = (cls, label, msg) => {
      const p = document.createElement('p');
      p.className = cls;
      if (label) { const b = document.createElement('b'); b.textContent = label + ': '; p.append(b); }
      p.append(document.createTextNode(msg));
      box.append(p);
    };
    if (jsonError) return add('error', 'JSON', jsonError);
    const order = { error: 0, warn: 1, info: 2 };
    for (const i of [...issues].sort((a, b) => order[a.level] - order[b.level])) add(i.level, i.path, i.msg);
    if (!issues.length) add('ok', '', 'No problems found.');
  }
  function showReadout(group) {
    const s = group.userData.stats;
    const parts = [`${s.size.map((v) => v.toFixed(1)).join(' × ')} m`, `${s.triangles} triangles`, `${s.parts} parts`];
    const n = (k, one, many) => (k === 1 ? `1 ${one}` : `${k} ${many}`);
    if (group.userData.colliders?.length) parts.push(n(group.userData.colliders.length, 'collider', 'colliders'));
    if (group.userData.lights?.length) parts.push(n(group.userData.lights.length, 'light', 'lights'));
    $('readout').textContent = parts.join('  ·  ');
  }
  function jsonErrorText(text, err) {
    const m = /line (\d+) column (\d+)/.exec(err.message);
    if (m) return `${err.message.split(' (line')[0]} (line ${m[1]}, column ${m[2]})`;
    const p = /position (\d+)/.exec(err.message);
    if (p) { const before = text.slice(0, Number(p[1])).split('\n'); return `${err.message} (line ${before.length}, column ${before.at(-1).length + 1})`; }
    return err.message;
  }

  // ---- build the current text
  function apply(text, opts) {
    let def;
    try { def = JSON.parse(text); } catch (e) { showIssues([], jsonErrorText(text, e)); return false; }
    const loading = armoury.register(current, def);
    if (def.import) { // an imported glTF: wait for its file (only the first time, or when the path changes)
      const id = current;
      window.__benchReady = false;
      loading.then(() => { if (id === current) show(armoury.build(id), opts); window.__benchReady = true; });
      return true;
    }
    show(buildModel(def, palette, armoury.resolve, armoury.lib), opts);
    return true;
  }
  function show(group, opts) {
    stage.setModel(group, opts);
    showIssues(group.userData.issues);
    showReadout(group);
    tris.set(current, group.userData.stats.triangles);
    stage.caption = `${current}  \u00B7  ${$('readout').textContent}`;
    if (bare && !stage.sheetMode) stage.drawCaption();
    if (stage.sheetMode) stage.renderSheet();
  }

  function updateBadges() {
    $('draft').hidden = !isDraft(current);
    $('revert').hidden = !isDraft(current) || !originals.has(current);
  }

  function select(id) {
    current = id;
    $('json').value = texts.get(id);
    $('modelId').value = id;
    $('modelId').disabled = !created.has(id) || index.includes(id);
    history.replaceState(null, '', `?model=${encodeURIComponent(id)}`);
    apply(texts.get(id), { refit: true });
    updateBadges();
    renderList();
  }

  // ---- editing
  $('json').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      texts.set(current, $('json').value);
      apply($('json').value, { refit: false });
      persist();
      updateBadges();
      renderList();
    }, 250);
  });
  $('json').addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { // keep Tab inside the editor as indentation
      e.preventDefault();
      const t = e.target, s = t.selectionStart;
      t.setRangeText('  ', s, t.selectionEnd, 'end');
      t.dispatchEvent(new Event('input'));
    }
  });
  $('filter').addEventListener('input', renderList);
  $('revert').addEventListener('click', () => { texts.set(current, originals.get(current)); persist(); select(current); });

  $('new').addEventListener('click', () => {
    let n = 1, id = 'new-model';
    while (ids().includes(id)) id = `new-model-${++n}`;
    created.add(id);
    texts.set(id, STARTER);
    armoury.register(id, JSON.parse(STARTER));
    persist();
    select(id);
    $('json').focus();
  });
  $('modelId').addEventListener('change', () => {
    const next = $('modelId').value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!next || next === current || ids().includes(next)) { $('modelId').value = current; return; }
    texts.set(next, texts.get(current)); texts.delete(current);
    created.delete(current); created.add(next);
    armoury.register(next, JSON.parse(texts.get(next))); armoury.defs.delete(current);
    tris.set(next, tris.get(current));
    persist();
    select(next);
  });

  // ---- toggles and views
  if (bare && params.get('scale') !== '1') $('t-scale').checked = false; // the scale figure crowds small props in sheets
  for (const [id, opt] of [['t-scale', 'scale'], ['t-grid', 'grid'], ['t-wire', 'wire'], ['t-bounds', 'bounds'], ['t-colliders', 'colliders'], ['t-lights', 'lights'], ['t-turn', 'turn']]) {
    const el = $(id);
    el.addEventListener('change', () => stage.setOption(opt, el.checked));
    stage.opts[opt] = el.checked;
  }
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => stage.fit(b.dataset.view)));

  // ---- export
  const download = (data, name, type) => {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const notice = (text) => { $('note').textContent = text; };
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('json').value); notice('Copied the JSON.'); }
    catch { $('json').select(); notice('Press Ctrl+C (or Cmd+C) to copy the selected JSON.'); }
  });
  $('download').addEventListener('click', () => download($('json').value, `${current}.json`, 'application/json'));
  $('glb').addEventListener('click', () => {
    new GLTFExporter().parse(stage.group, (buf) => { download(buf, `${current}.glb`, 'model/gltf-binary'); notice(`Exported ${current}.glb for Blender or any engine.`); },
      (err) => notice('Export failed: ' + (err.message ?? err)), { binary: true });
  });
  $('obj').addEventListener('click', () => {
    download(new OBJExporter().parse(stage.group), `${current}.obj`, 'text/plain');
    notice(`Exported ${current}.obj (shape only, OBJ cannot hold these colours). Use Export GLB to keep colours.`);
  });
  notice('Edits rebuild live. Drafts are saved in this browser only. To add a model to the game, download its JSON into grimoire/armoury/ and add its id to index.json.');

  measureAll();
  const start = ids().includes(params.get('model')) ? params.get('model') : (ids().includes('cottage') ? 'cottage' : ids()[0]);
  select(start);
  if (params.has('view') && !params.has('sheet')) stage.fit(params.get('view'));
  if (params.has('turn')) { $('t-turn').checked = true; stage.setOption('turn', true); }
  requestAnimationFrame(() => requestAnimationFrame(() => { if (window.__benchReady !== false) window.__benchReady = true; }));
  window.bench = { stage, armoury, select, texts };
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('afterbegin', `<p style="padding:16px;color:#ef6a52">Forge Bench could not start: ${String(err.message ?? err).replace(/</g, '&lt;')}. Serve this folder over http (for example <code>python3 -m http.server</code>) instead of opening the file directly.</p>`);
});
