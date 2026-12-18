// The Kiln's rules, kept free of three.js so they can be tested in Node.
// A spark tunes its look in grimoire/settings.json under "render"; the player picks a quality in the Hearth.

export const QUALITIES = ['low', 'medium', 'high'];

/** Every render setting, with its default and allowed range. */
export const RENDER_DEFAULTS = {
  quality: 'high',     // default quality before the player picks one
  exposure: 0.98,      // brightness before tone mapping
  envIntensity: 0.65,  // how much light comes from the sky itself (image-based light)
  hemiScale: 0.15,     // the old flat ambient light, scaled down because the sky now lights the scene
  sunScale: 1.2,       // multiplies the sun
  shadowMapSize: 4096, // shadow detail on high (medium uses half, low a quarter)
  ao: { intensity: 1.0, radius: 1.0, thickness: 1.5, distanceFalloff: 1.0 },
  haze: { density: 0.008, sunGlow: 0.7, tint: 0.25 },
  bloom: { strength: 0.35, radius: 0.55, threshold: 0.85 },
  grade: { saturation: 1.12, contrast: 1.06, warmth: 0.04, lift: 0.0, vignette: 0.22 },
};

const RANGES = {
  exposure: [0.2, 3], envIntensity: [0, 3], hemiScale: [0, 2], sunScale: [0, 3],
  'ao.intensity': [0, 1.5], 'ao.radius': [0.05, 4], 'ao.thickness': [0.1, 10], 'ao.distanceFalloff': [0, 1],
  'haze.density': [0, 0.05], 'haze.sunGlow': [0, 3], 'haze.tint': [0, 1],
  'bloom.strength': [0, 3], 'bloom.radius': [0, 1], 'bloom.threshold': [0, 4],
  'grade.saturation': [0, 2], 'grade.contrast': [0.5, 1.6], 'grade.warmth': [-0.3, 0.3], 'grade.lift': [-0.2, 0.2], 'grade.vignette': [0, 1],
};
const SHADOW_SIZES = [512, 1024, 2048, 4096, 8192];

const clamp = (v, [lo, hi], d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** A complete, valid render block from whatever settings.json says. Unknown keys are dropped. */
export function renderSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = structuredClone(RENDER_DEFAULTS);
  out.quality = QUALITIES.includes(r.quality) ? r.quality : RENDER_DEFAULTS.quality;
  for (const [path, range] of Object.entries(RANGES)) {
    const [a, b] = path.split('.');
    if (b) out[a][b] = clamp(r[a]?.[b], range, out[a][b]);
    else out[a] = clamp(r[a], range, out[a]);
  }
  out.shadowMapSize = SHADOW_SIZES.includes(r.shadowMapSize) ? r.shadowMapSize : RENDER_DEFAULTS.shadowMapSize;
  return out;
}

/** What each quality turns on. Low draws straight to the screen, like the kit before the Kiln. */
export function qualityPlan(quality, render = RENDER_DEFAULTS) {
  const q = QUALITIES.includes(quality) ? quality : 'high';
  const step = QUALITIES.indexOf(q);
  return {
    quality: q,
    post: step >= 1,                  // bloom and grading need the post chain
    bloom: step >= 1 && render.bloom.strength > 0,
    haze: step >= 1 && render.haze.density > 0,
    grade: step >= 1,
    ao: step >= 2 && render.ao.intensity > 0,
    msaa: step >= 1 ? 4 : 0,          // the post chain loses the canvas's own antialiasing, so it multisamples itself
    shadowMapSize: Math.max(512, render.shadowMapSize >> (2 - step)),
  };
}
