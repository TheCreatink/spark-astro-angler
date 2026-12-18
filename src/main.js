// Emberforge entry point: wires the grimoire, forge, world, player, cameras, HUD and tuning panel together.
import * as THREE from '../vendor/three.module.js';
import { Armoury } from './forge/forge.js';
import { World } from './world/world.js';
import { Player } from './player/player.js';
import { CameraRig } from './player/cameras.js';
import { Input } from './core/input.js';
import { Hud } from './ui/hud.js';
import { buildDebugPanel } from './ui/debug.js';
import { Game, saveKeyFor } from './game/game.js';
import { GameUi } from './ui/gameui.js';
import { ScanLayer } from './ui/scan.js';
import { PauseMenu } from './ui/pause.js';
import { Bard } from './bard/bard.js';
import { Scribe } from './scribe/scribe.js';
import { ArtificerRuntime } from './artificer/runtime.js';
import { ScrollUI } from './ui/scroll.js';
import { CircuitUI } from './ui/circuit.js';
import { Directives } from './directive/directive.js';
import { Cutscenes } from './cutscene/cutscene.js';
import { DirectiveCard, CutsceneView } from './ui/directive.js';
import { radar as readRadar } from './radar/radar.js';
import { RadarScope } from './ui/radar.js';
import { defaultPrefs, loadPrefs, savePrefs, applyPrefs } from './core/prefs.js';
import { Kiln } from './kiln/kiln.js';
import { renderSettings } from './kiln/plan.js';

const params = new URLSearchParams(location.search);
const autostart = params.has('autostart'); // skips the click-to-play overlay (testing, screenshots)

async function loadJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.json();
}

// Drop the "_about" notes from a data file.
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')));

// A spark's identity (spark.json). The kit itself is the spark called "emberforge". Missing file: the kit's defaults.
async function loadSpark() {
  try { const r = await fetch('spark.json'); if (r.ok) return { id: 'emberforge', title: 'Emberforge', ...(await r.json()) }; } catch { /* no spark.json */ }
  return { id: 'emberforge', title: 'Emberforge' };
}

async function boot() {
  const spark = await loadSpark();
  document.title = spark.title;
  const scrollIndex = await loadJSON('grimoire/scrolls/index.json');
  const scrollList = await Promise.all(scrollIndex.scrolls.map((id) => loadJSON(`grimoire/scrolls/${id}.json`)));
  const contraptions = await loadJSON('grimoire/contraptions.json');
  const [directiveDefs, cutsceneDefs, radarDefs] = await Promise.all([loadJSON('grimoire/directives.json'), loadJSON('grimoire/cutscenes.json'), loadJSON('grimoire/radar.json')]);
  // A hand-laid level replaces the procedural island: ?level=<name> or "level" in spark.json, from grimoire/levels/<name>.json.
  const levelName = params.get('level') ?? spark.level;
  const level = levelName ? await loadJSON(`grimoire/levels/${levelName}.json`) : null;
  const [settings, palette, items, recipes, abilities, songbook] = await Promise.all(
    ['settings', 'palette', 'items', 'recipes', 'abilities', 'songbook'].map((n) => loadJSON(`./grimoire/${n}.json`)));
  const itemDefs = clean(items), recipeDefs = clean(recipes), abilityDefs = clean(abilities);
  if (params.get('camera')) settings.camera.mode = params.get('camera');
  if (params.get('seed')) settings.world.seed = Number(params.get('seed'));
  if (level?.world) Object.assign(settings.world, level.world); // a level sets its own size, water, light and fog
  const lr = level?.render ?? {}; // the Kiln's look; a level may override any of it
  settings.render = renderSettings(Object.fromEntries([...new Set([...Object.keys(settings.render ?? {}), ...Object.keys(lr)])].map((k) => {
    const a = settings.render?.[k], b = lr[k];
    return [k, a && b && typeof a === 'object' && typeof b === 'object' ? { ...a, ...b } : (b ?? a)];
  })));
  if (params.get('quality')) settings.render.quality = params.get('quality');
  const armoury = await new Armoury(palette).load('./grimoire/armoury/');

  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.info.autoReset = false; // the Kiln draws several passes a frame; the stats count them all

  // Options from the pause menu are kept in the browser and override the grimoire's defaults.
  let storage = null; try { storage = localStorage; } catch { /* private mode */ }
  const prefDefaults = defaultPrefs(settings);
  const prefs = loadPrefs(storage, prefDefaults);
  applyPrefs(prefs, settings);

  const camera = new THREE.PerspectiveCamera(settings.camera.fov, 1, 0.1, 700);
  const input = new Input(canvas);
  // The Bard makes all the sound. Browsers only allow audio after a click or key press, so it wakes on the first one.
  const bard = new Bard(songbook);
  const wake = () => bard.unlock();
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, wake, { capture: true });
  document.addEventListener('visibilitychange', () => (document.hidden ? bard.suspend() : bard.resume()));
  const hud = new Hud(document.getElementById('hud'), { title: spark.title, tagline: spark.tagline });
  const world = new World({ settings, palette, armoury, items: itemDefs, scrolls: scrollList, contraptions, level });
  const kiln = new Kiln(renderer, world.scene, camera, settings.render);
  let bakedEnv = -1;
  const setQuality = (q) => { world.setShadowSize(kiln.setQuality(q).shadowMapSize); kiln.setSize(innerWidth, innerHeight); };
  setQuality(params.get('quality') ?? prefs.graphics ?? settings.render.quality);
  const player = new Player(settings);
  const rig = new CameraRig(camera, settings);
  const avatar = armoury.build('wanderer');
  world.scene.add(avatar);
  player.respawn(world);
  hud.setMode(settings.camera.mode);

  // Inventory, abilities and the wheel. Progress saves to this browser (add ?fresh to ignore it).
  const game = new Game({ items: itemDefs, recipes: recipeDefs, abilities: abilityDefs, settings, storage, saveKey: saveKeyFor(spark.id) });
  if (!params.has('fresh')) game.load();
  const ui = new GameUi(document.getElementById('hud'), game, palette, { onChange: (m, kind) => { if (m) hud.toast(m); if (kind) bard.event(kind); } });
  const scanLayer = new ScanLayer(document.getElementById('hud'));
  const ctx = { player, world, hud };
  const syncEmitters = () => { bard.clearEmitters(); for (const poi of world.pois) bard.addEmitter(poi.id, poi.pos); };
  syncEmitters();
  function restoreWorld() {
    for (const o of game.placed) if (o.seed === settings.world.seed) world.placeModel(o.model, o.x, o.z, o.rotY, o.y);
    world.syncPickups(game.flags);
  }
  restoreWorld();
  let noSave = false;
  const save = () => { if (!noSave) game.save(); };
  setInterval(save, 8000);
  addEventListener('pagehide', save);

  let panelOpen = false, invOpen = false, statsOn = params.has('stats') || prefs.showFps;
  let started = autostart, paused = false; // started: the mouse has been captured once, so releasing it means pause
  const panel = buildDebugPanel({
    settings,
    onRegenerate: () => { world.generate(); buildArtificer(); restoreWorld(); syncEmitters(); player.respawn(world); hud.toast('A new island rises'); },
    onResetSave: () => { noSave = true; game.reset(); location.reload(); },
    onTimeOfDay: () => world.updateTimeOfDay(),
    onFog: (v) => { world.scene.fog.density = v; },
    onRender: () => { kiln.tune(); world.updateTimeOfDay(); },
    onRespawn: () => player.respawn(world),
    getStatsVisible: () => statsOn,
    setStatsVisible: (v) => { statsOn = v; if (!v) hud.setStats(''); },
  });

  function setPanel(open) {
    panelOpen = open;
    open ? panel.show() : panel.hide();
    input.enabled = !open;
    if (open) input.unlock(); else if (!autostart) input.lock();
    hud.showOverlay(!open && !input.locked && !autostart);
  }

  // Pause and settings. It opens whenever the mouse is released in play, and freezes the world while open.
  const pause = new PauseMenu(document.getElementById('hud'), {
    prefs,
    onChange: (k) => { applyPrefs(prefs, settings); savePrefs(storage, prefs); if (k === 'graphics') setQuality(prefs.graphics); if (k === 'showFps') { statsOn = prefs.showFps; if (!statsOn) hud.setStats(''); } },
    onResetSettings: () => { Object.assign(prefs, prefDefaults); applyPrefs(prefs, settings); savePrefs(storage, prefs); setQuality(prefs.graphics); statsOn = prefs.showFps; if (!statsOn) hud.setStats(''); },
    onResume: () => setPause(false),
    onResetSave: () => { noSave = true; game.reset(); location.reload(); },
  });
  function setPause(open) {
    if (open === paused) return;
    paused = open;
    input.enabled = !open;
    bard.setPaused(open); bard.event(open ? 'uiOpen' : 'uiClose');
    if (open) { hud.showOverlay(false); pause.show(); save(); return; }
    pause.hide();
    input.enabled = true;
    if (!autostart) {
      input.lock();
      // The browser may refuse to re-capture the mouse right after Esc; then fall back to the click-to-play card.
      setTimeout(() => { if (!input.locked && !paused && !panelOpen && !invOpen) hud.showOverlay(true); }, 400);
    }
  }
  if (params.has('pause')) setPause(true); // testing: open the menu without pointer lock

  function setInventory(open) {
    if (open === invOpen || (open && panelOpen)) return;
    invOpen = open;
    if (open && game.wheelOpen) ui.closeWheel();
    ui.setPanel(open); bard.event(open ? 'uiOpen' : 'uiClose');
    input.enabled = !open;
    if (open) { input.unlock(); hud.showOverlay(false); } else { if (!autostart) input.lock(); save(); }
  }
  addEventListener('keydown', (e) => {
    if (paused) { if (e.code === 'Escape' && !e.repeat) setPause(false); return; }
    if (scrollOpen || cutscenes.active) return;
    if (e.code === 'Tab') { e.preventDefault(); if (!invOpen) setPanel(!panelOpen); }
    else if (e.code === 'KeyI' && !e.repeat && !panelOpen) setInventory(!invOpen);
    else if (e.code === 'KeyJ' && !e.repeat && !panelOpen && !invOpen) openJournal();
    else if (e.code === 'Escape' && invOpen) setInventory(false);
    else if (e.code === 'Escape' && !e.repeat && !panelOpen && !input.locked && started) setPause(true);
  });
  hud.overlay.addEventListener('click', () => { input.lock(); if (!autostart) hud.showOverlay(false); });
  canvas.addEventListener('click', () => { if (!input.locked && !panelOpen && !invOpen && !paused && !scrollOpen) input.lock(); });
  input.onLockChange = (locked) => {
    if (locked) { started = true; beginStory(); hud.showOverlay(false); if (paused) setPause(false); return; }
    if (panelOpen || invOpen || paused || scrollOpen) return;
    if (started && !autostart) setPause(true); else hud.showOverlay(!autostart);
  };
  if (autostart) hud.showOverlay(false);

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    kiln.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // Interaction: nearest point of interest within reach
  function nearestPoi() {
    let best = null, bd = Infinity;
    for (const poi of world.pois) {
      const d = poi.pos.distanceTo(player.pos);
      if (d < poi.radius && d < bd) { best = poi; bd = d; }
    }
    return best;
  }
  // The Scribe: notes, conversations and the journal. `scribeState` is how scrolls see and change the game.
  const scribeState = {
    flag: (id) => game.flags[id], setFlag: (id, v) => { if (v) game.flags[id] = true; else delete game.flags[id]; },
    has: (id, n = 1) => game.inventory.has(id, n), fits: (id, n = 1) => game.inventory.fits(id, n),
    give: (id, n = 1) => game.inventory.add(id, n), take: (id, n = 1) => game.inventory.remove(id, n),
    ability: (id) => game.hasAbility(id), toast: (t) => hud.toast(t, 2200), sound: (name) => (bard.book.events[name] ? bard.event(name) : bard.play(name)),
    itemName: (id) => itemDefs[id]?.name ?? id,
    count: (id) => game.inventory.count(id),
    currentDirective: () => directives.id, setDirective: (id) => rewriteDirective(id), playCutscene: (id) => cutscenes.play(id),
  };
  const scribe = new Scribe(scrollList, scribeState);
  // The Chronicler: the directive card and scenes. The card is the story's thread; a scene takes the camera and the screen.
  const hudRoot = document.getElementById('hud');
  const directives = new Directives(directiveDefs, { get: () => game.directive, set: (v) => { game.directive = v; } }, scribeState);
  const card = new DirectiveCard(hudRoot), csView = new CutsceneView(hudRoot);
  let freshSteps = [];
  function rewriteDirective(id) {
    const r = directives.set(id);
    if (!r.changed) return;
    freshSteps = r.fresh; card.render(directives.view(freshSteps)); card.glitch(); bard.play('directive-glitch');
  }
  const scope = new RadarScope(hudRoot); let radarWasOn = null;
  const cutscenes = new Cutscenes(cutsceneDefs, scribeState);
  let storyStarted = false, lastShot = null;
  function beginStory() { // the opening scene waits until the player has taken the mouse, so it is not played behind the start card
    if (storyStarted) return; storyStarted = true;
    if (params.get('cutscene')) cutscenes.play(params.get('cutscene'), { force: true });
    else if (!params.has('nostory')) cutscenes.startup();
  }
  // The Artificer: plates, switches, locks and gates. Rebuilt whenever the island is.
  let artificer = null;
  const buildArtificer = () => {
    artificer = new ArtificerRuntime({ world, defs: contraptions, st: scribeState, hooks: {
      sound: (name, at) => (bard.book.events[name] ? bard.event(name, at ? { pos: at } : undefined) : bard.play(name, at ? { pos: at } : undefined)),
      toast: (t) => hud.toast(t, 2600),
      openCircuit: (spec) => openCircuit(spec) } });
  };
  buildArtificer();
  let scrollOpen = false;
  const scrollUi = new ScrollUI(document.getElementById('hud'), { onClose: () => closeScroll() });
  function beginScroll() { scrollOpen = true; input.enabled = false; input.unlock(); hud.showOverlay(false); bard.event('uiOpen'); }
  function openScroll(id) {
    if (scrollOpen || paused || panelOpen || invOpen) return;
    const r = scribe.open(id); if (!r) return;
    beginScroll();
    if (r.kind === 'note') scrollUi.showNote(r.scroll, { firstRead: r.firstRead }); else scrollUi.showDialogue(r.dialogue);
  }
  const circuitUi = new CircuitUI(document.getElementById('hud'), { onClose: () => closeScroll(), sound: (name) => bard.play(name) });
  function openCircuit(spec) { if (scrollOpen || paused || panelOpen || invOpen) return; beginScroll(); circuitUi.show(spec); }
  function openJournal() { if (scrollOpen || paused || panelOpen || invOpen) return; beginScroll(); scrollUi.showJournal(scribe.journal()); }
  function closeScroll() {
    if (!scrollOpen) return;
    scrollUi.hide(); circuitUi.hide(); scrollOpen = false; input.enabled = true; bard.event('uiClose');
    if (!autostart) input.lock();
    save();
  }

  const interactions = {
    'ember-shrine': () => { player.stamina = settings.player.maxStamina; hud.toast('The shrine glows. Stamina restored.'); bard.event('shrine'); },
    'stones': () => hud.toast('Seven stones lean in around a low altar. One rune on each glows a faint orange.'),
    'ruin': () => hud.toast('Panels hum on the roof and the lamps are lit. Someone still tends this place.'),
    'hamlet': () => hud.toast('Smoke curls from a campfire, but nobody is home. A door on the far cottage is open.'),
    'watchtower': () => {
      const inv = game.inventory;
      if (game.flags.towerOpen) hud.toast('The tower stands open. There is nothing more inside.');
      else if (!inv.has('tower-key')) hud.toast('Its door is barred from the inside. Something here needs a key.');
      else if (!inv.fits('spring-boots')) hud.toast('Make some room in your pack first.');
      else {
        inv.remove('tower-key'); inv.add('spring-boots'); game.flags.towerOpen = true;
        hud.toast('The key turns. Inside, on a hook: spring boots. Wear them from your pack (I).', 5200);
        bard.event('unlock'); save();
      }
    },
  };

  function useActive() {
    const aid = game.abilityOf(game.loadout[game.active]);
    const r = game.useActive(ctx);
    if (r.msg) hud.toast(r.msg, 1800);
    if (r.ok) bard.ability(aid); else if (r.msg) bard.event('deny');
    return r;
  }
  let fullToast = 0;
  function collectNearby() {
    for (const p of world.pickups) {
      if (game.flags[p.flag]) continue;
      if (Math.hypot(p.pos.x - player.pos.x, p.pos.z - player.pos.z) > 1.5 || Math.abs(p.pos.y - (player.pos.y + 1)) > 1.8) continue;
      if (p.scroll) { if (scrollOpen || paused || panelOpen || invOpen) continue; game.flags[p.flag] = true; p.mesh.visible = false; bard.event('pickup'); openScroll(p.scroll); continue; }
      const r = game.collect(p.flag, p.item, p.n);
      if (r.ok) { p.mesh.visible = false; hud.toast(`+${r.got} ${itemDefs[p.item].name}`, 1500); bard.event('pickup'); }
      else if (r.msg && time > fullToast) { fullToast = time + 3; hud.toast(r.msg, 1500); }
    }
  }

  const fwd = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  let lastActive = game.active;
  const frameHooks = []; // a spark's own code (spark/index.js) can run every frame
  let last = performance.now(), time = 0, frames = 0, fpsClock = 0, fps = 0;
  function frame(now) {
    const real = Math.min((now - last) / 1000, 0.1), dt = paused ? 0 : real;
    last = now;
    game.update(dt);                       // cooldowns and effect timers run on real time
    const wdt = dt * game.timeScale();     // slow time and the open wheel slow the world
    time += wdt;
    if (started && !storyStarted) beginStory(); // autostart
    if (cutscenes.active && scrollOpen) closeScroll(); // a scene takes the whole screen: a board or note left open would swallow Space (and the skip)
    const scene = cutscenes.active;               // a scene freezes the player and takes the camera
    if (scene && input.wasPressed('Space')) cutscenes.skip();
    cutscenes.update(dt);
    if (lastShot && !cutscenes.active) { player.yaw = lastShot.yaw; player.pitch = lastShot.pitch; lastShot = null; } // the player keeps the way the scene left them facing
    const frozen = !!cutscenes.active;

    if (input.enabled && !frozen) {
      const hotbar = settings.inventory.wheelMode === 'hotbar', n = game.loadout.length;
      if (input.wasPressed('KeyV')) { hud.setMode(rig.cycle()); }
      for (let i = 0; i < Math.min(n, 8); i++) if (input.wasPressed('Digit' + (i + 1))) game.active = i;
      if (input.wheel) game.active = (game.active + Math.sign(input.wheel) + n) % n;
      if (!hotbar && input.isDown('KeyF')) {
        if (!game.wheelOpen) ui.openWheel();
        ui.moveWheel(input.mouseDX, input.mouseDY);
        input.mouseDX = input.mouseDY = 0; // the mouse steers the wheel, not the camera
      } else if (game.wheelOpen) {
        const pick = ui.closeWheel();
        if (pick >= 0) game.active = pick;
      }
      if (!game.wheelOpen && input.wasPressed('Mouse0')) useActive();
    }
    ui.refresh();
    if (!frozen) { player.update(game.wheelOpen ? wdt : dt, input, world, rig.mode); collectNearby(); }
    artificer.update(wdt, player);
    const poi = frozen ? null : nearestPoi(), puz = input.enabled && !frozen ? artificer.nearest(player.pos) : null;
    hud.setPrompt(puz ? puz.prompt : poi && input.enabled ? (scribe.at(poi.id)?.prompt ?? poi.prompt) : '');
    if (puz && input.wasPressed('KeyE')) puz.press();
    else if (poi && input.wasPressed('KeyE')) { const s = scribe.at(poi.id); if (s) openScroll(s.id); else interactions[poi.id]?.(); }

    for (const f of frameHooks) f(dt, wdt);
    world.update(time);
    world.followSun(player.pos);
    rig.update(dt, player, input, world, avatar);
    if (cutscenes.active) {
      const eye = player.eye(), shot = cutscenes.active.sample({ pos: player.pos, yaw: player.yaw, pitch: player.pitch, eye: eye.y - player.pos.y });
      if (shot) {
        const sh = cutscenes.active.view().shake;
        camera.position.set(shot.pos[0] + sh[0], shot.pos[1] + sh[1], shot.pos[2] + sh[2]);
        camera.rotation.set(shot.pitch, shot.yaw, 0, 'YXZ');
        lastShot = { yaw: shot.yaw, pitch: shot.pitch }; avatar.visible = false;
      }
    }
    csView.render(cutscenes.active?.view() ?? null);
    card.render(directives.view(freshSteps));
    const rd = readRadar(radarDefs, scribeState, { pois: world.pois, pickups: world.pickups, anchors: world.anchors }, { x: player.pos.x, z: player.pos.z, yaw: player.yaw }, (f) => game.flags[f]);
    if (radarWasOn === false && rd.on) { hud.toast('Proximity radar online', 2200); bard.event('uiOpen'); }
    radarWasOn = rd.on; scope.render(rd, now / 1000);
    scanLayer.update(game, world, camera, player);
    if (game.active !== lastActive) { lastActive = game.active; bard.event('uiTick'); }
    camera.getWorldDirection(fwd);
    bard.update({
      dt: real, listener: { pos: camera.position, forward: fwd, up: UP },
      player: { pos: player.pos, onGround: player.onGround, vy: player.vel.y, sprinting: player.sprinting, inWater: player.inWater, speed: player.speed },
      surface: world.surfaceAt(player.pos.x, player.pos.z, player.pos.y, player.inWater),
      waterLevel: settings.world.waterLevel, heightScale: settings.world.heightScale, daylight: world.daylight(), master: settings.audio.master,
    });
    hud.setStamina(player.stamina / settings.player.maxStamina);

    if (world.envVersion !== bakedEnv) { kiln.bake(world.envScene); bakedEnv = world.envVersion; }
    kiln.setSky(world.sunDir, world.sun.color, world.scene.fog.color);
    renderer.info.reset();
    kiln.draw();
    input.endFrame();

    frames++; fpsClock += real;
    if (fpsClock >= 0.5) {
      fps = Math.round(frames / fpsClock); frames = 0; fpsClock = 0;
      if (statsOn) hud.setStats(`${fps} fps\n${renderer.info.render.triangles.toLocaleString()} triangles\n${renderer.info.render.calls} draw calls\nx ${player.pos.x.toFixed(1)}  y ${player.pos.y.toFixed(1)}  z ${player.pos.z.toFixed(1)}`);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Handy for tinkering in the browser console, and used by tests.
  window.emberforge = { get artificer() { return artificer; }, scope, radarDefs, cutscenes, directives, scribe, openScroll, bard, settings, palette, armoury, world, player, rig, camera, renderer, kiln, setQuality, input, hud, game, ui, useActive };
  document.getElementById('loading')?.remove();

  // A spark's own code: spark.json says "code": true, and spark/index.js exports a default function. It gets the same
  // handles as the console (window.emberforge) and can run something every frame. It never needs to touch src/.
  if (spark.code) {
    try {
      const m = await import(new URL('../spark/index.js', import.meta.url).href);
      await m.default?.(window.emberforge, { spark, onFrame: (f) => frameHooks.push(f) });
    } catch (e) { console.error('spark/index.js failed:', e); hud.toast("The spark's own code failed. See the console."); }
  }
}

boot().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading');
  if (el) el.innerHTML = `<b>Emberforge could not start.</b><br>${String(err.message ?? err)}<br><small>Serve this folder over http (for example <code>npx serve</code>) instead of opening the file directly.</small>`;
});
