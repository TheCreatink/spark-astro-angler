// The Kiln's rules: render settings from data, and what each graphics quality turns on. Run: node tools/test-kiln.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderSettings, qualityPlan, RENDER_DEFAULTS, QUALITIES } from '../src/kiln/plan.js';
import { defaultPrefs, sanitizePrefs } from '../src/core/prefs.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('render: missing or junk settings give the defaults', () => {
  assert.deepEqual(renderSettings(undefined), RENDER_DEFAULTS);
  assert.deepEqual(renderSettings('junk'), RENDER_DEFAULTS);
});
t('render: values are clamped, bad ones fall back, unknown keys dropped', () => {
  const r = renderSettings({ quality: 'ultra', exposure: 99, envIntensity: 'bright', bloom: { strength: -1 }, haze: { density: 0.01 }, evil: 1, shadowMapSize: 3000 });
  assert.equal(r.quality, RENDER_DEFAULTS.quality);
  assert.equal(r.exposure, 3);
  assert.equal(r.envIntensity, RENDER_DEFAULTS.envIntensity);
  assert.equal(r.bloom.strength, 0);
  assert.equal(r.bloom.radius, RENDER_DEFAULTS.bloom.radius);
  assert.equal(r.haze.density, 0.01);
  assert.equal(r.shadowMapSize, RENDER_DEFAULTS.shadowMapSize);
  assert.ok(!('evil' in r));
});
t('render: the shipped settings.json is already valid', () => {
  const s = JSON.parse(readFileSync(new URL('../grimoire/settings.json', import.meta.url)));
  const { _about, ...raw } = s.render;
  assert.deepEqual(renderSettings(raw), raw, 'settings.json render block has a value out of range or an unknown key');
});
t('quality: low draws straight to the screen, medium adds bloom, haze and grade, high adds AO', () => {
  const low = qualityPlan('low'), med = qualityPlan('medium'), high = qualityPlan('high');
  assert.deepEqual([low.post, low.bloom, low.haze, low.ao, low.msaa], [false, false, false, false, 0]);
  assert.deepEqual([med.post, med.bloom, med.haze, med.grade, med.ao], [true, true, true, true, false]);
  assert.deepEqual([high.post, high.ao, high.msaa], [true, true, 4]);
  assert.ok(low.shadowMapSize < med.shadowMapSize && med.shadowMapSize < high.shadowMapSize);
  assert.equal(qualityPlan('nonsense').quality, 'high');
});
t('quality: an effect at zero strength is skipped, not drawn', () => {
  const r = renderSettings({ bloom: { strength: 0 }, ao: { intensity: 0 }, haze: { density: 0 } });
  const p = qualityPlan('high', r);
  assert.deepEqual([p.bloom, p.ao, p.haze], [false, false, false]);
});
t('prefs: graphics quality is a player option with a default from settings', () => {
  const settings = { player: { mouseSensitivity: 1 }, camera: { fov: 75, headBob: 0.5 }, audio: { master: 0.8 }, render: { quality: 'medium' } };
  const d = defaultPrefs(settings);
  assert.equal(d.graphics, 'medium');
  assert.equal(sanitizePrefs({ graphics: 'low' }, d).graphics, 'low');
  assert.equal(sanitizePrefs({ graphics: 'ultra' }, d).graphics, 'medium');
  assert.ok(QUALITIES.includes(defaultPrefs({ ...settings, render: undefined }).graphics));
});
console.log(`\n${n} kiln checks passed`);
