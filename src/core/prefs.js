// Player preferences: the options a person sets in the pause menu. Kept apart from the saved game so
// resetting progress does not undo them. Pure functions, so they can be tested without a browser.
export const PREFS_KEY = 'emberforge.prefs';

/** Allowed range of each number. Anything outside is clamped when loaded. */
export const PREF_RANGES = { sensitivity: [0.2, 3], fov: [60, 110], headBob: [0, 2], master: [0, 1] };

/** Options that pick one of a list. */
export const PREF_CHOICES = { graphics: ['low', 'medium', 'high'] };

/** The defaults come from the grimoire's settings.json, so a spark can change them in data. */
export function defaultPrefs(settings) {
  return {
    sensitivity: settings.player.mouseSensitivity,
    invertY: false,
    fov: settings.camera.fov,
    headBob: settings.camera.headBob,
    master: settings.audio?.master ?? 0.8,
    showFps: false,
    graphics: PREF_CHOICES.graphics.includes(settings.render?.quality) ? settings.render.quality : 'high',
  };
}

/** Return a complete, valid prefs object. Unknown keys are dropped and bad values fall back to `defaults`. */
export function sanitizePrefs(raw, defaults) {
  const out = { ...defaults };
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, [lo, hi]] of Object.entries(PREF_RANGES)) {
    const v = raw[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, v));
  }
  for (const k of ['invertY', 'showFps']) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  for (const [k, list] of Object.entries(PREF_CHOICES)) if (list.includes(raw[k])) out[k] = raw[k];
  return out;
}

export function loadPrefs(storage, defaults) {
  try {
    const t = storage?.getItem(PREFS_KEY);
    return sanitizePrefs(t ? JSON.parse(t) : null, defaults);
  } catch { return { ...defaults }; }
}

export function savePrefs(storage, prefs) {
  try { storage?.setItem(PREFS_KEY, JSON.stringify(prefs)); return true; } catch { return false; }
}

/** Write the prefs into the live settings object that the player, camera and audio read. */
export function applyPrefs(prefs, settings) {
  settings.player.mouseSensitivity = prefs.sensitivity;
  settings.player.invertY = prefs.invertY;
  settings.camera.fov = prefs.fov;
  settings.camera.headBob = prefs.headBob;
  settings.audio = { ...(settings.audio ?? {}), master: prefs.master };
}
