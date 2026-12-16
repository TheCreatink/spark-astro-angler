// Live tuning panel (press Tab). Every slider edits the settings object directly.
import GUI from '../../vendor/lil-gui.esm.min.js';

export function buildDebugPanel({ settings, onRegenerate, onTimeOfDay, onFog, onRespawn, onResetSave, getStatsVisible, setStatsVisible }) {
  const gui = new GUI({ title: 'Emberforge tuning', width: 300 });
  gui.domElement.style.zIndex = 30;

  const p = gui.addFolder('Player');
  p.add(settings.player, 'walkSpeed', 1, 14, 0.1).name('Walk speed');
  p.add(settings.player, 'sprintSpeed', 2, 24, 0.1).name('Sprint speed');
  p.add(settings.player, 'jumpHeight', 0.2, 6, 0.05).name('Jump height');
  p.add(settings.player, 'gravity', 4, 60, 0.5).name('Gravity');
  p.add(settings.player, 'airControl', 0, 1, 0.01).name('Air control');
  p.add(settings.player, 'acceleration', 2, 40, 0.5).name('Acceleration');
  p.add(settings.player, 'maxStamina', 20, 400, 5).name('Max stamina');
  p.add(settings.player, 'sprintDrain', 0, 80, 1).name('Sprint drain');
  p.add(settings.player, 'staminaRegen', 0, 80, 1).name('Stamina regen');
  p.add(settings.player, 'mouseSensitivity', 0.2, 3, 0.05).name('Mouse sensitivity');
  p.add({ respawn: onRespawn }, 'respawn').name('Respawn');

  const c = gui.addFolder('Camera');
  c.add(settings.camera, 'fov', 50, 110, 1).name('Field of view');
  c.add(settings.camera, 'thirdDistance', 1.5, 12, 0.1).name('Third-person distance');
  c.add(settings.camera, 'topHeight', 8, 80, 1).name('Top-down height');
  c.add(settings.camera, 'headBob', 0, 2, 0.05).name('Head bob');

  const w = gui.addFolder('World');
  w.add(settings.world, 'timeOfDay', 0, 1, 0.005).name('Time of day').onChange(onTimeOfDay);
  w.add(settings.world, 'fogDensity', 0, 0.03, 0.0005).name('Fog').onChange(onFog);
  w.add(settings.world, 'seed', 1, 999, 1).name('Seed');
  w.add(settings.world, 'heightScale', 6, 50, 1).name('Mountain height');
  w.add(settings.world, 'waterLevel', 0, 8, 0.1).name('Water level');
  w.add(settings.world, 'treeDensity', 0, 2, 0.05).name('Tree density');
  w.add(settings.world, 'rockDensity', 0, 2, 0.05).name('Rock density');
  w.add(settings.world, 'groundCover', 0, 2, 0.05).name('Grass, flowers, ferns');
  w.add({ regenerate: onRegenerate }, 'regenerate').name('Regenerate island');

  const inv = gui.addFolder('Inventory');
  inv.add(settings.inventory, 'limitStyle', ['slots', 'weight', 'pouches']).name('Limit style');
  inv.add(settings.inventory, 'slotCount', 4, 40, 1).name('Slots');
  inv.add(settings.inventory, 'maxWeight', 5, 100, 1).name('Max weight');
  inv.add(settings.inventory, 'wheelMode', ['wheel', 'hotbar']).name('Wheel or hotbar');
  inv.add(settings.inventory, 'wheelSlowScale', 0, 1, 0.01).name('Time while wheel open');
  inv.add({ reset: onResetSave }, 'reset').name('Reset saved game');

  const d = gui.addFolder('Debug');
  d.add({ stats: getStatsVisible() }, 'stats').name('Show stats').onChange(setStatsVisible);
  d.add({
    copy: async () => {
      const text = JSON.stringify(settings, null, 2);
      try { await navigator.clipboard.writeText(text); } catch { window.prompt?.('Copy these settings', text); }
      console.log(text);
    },
  }, 'copy').name('Copy settings as JSON');

  p.open(); c.open(); w.close(); inv.close(); d.close();
  gui.hide();
  return gui;
}
