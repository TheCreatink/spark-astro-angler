// Builds a whole playable island: terrain, sky, light, props, landmarks, colliders.
import { anchorPoint } from '../artificer/artificer.js';
import { choosePickups, yawToward } from './level.js';
import * as THREE from '../../vendor/three.module.js';
import { Terrain } from './terrain.js';
import { mulberry32, smoothstep } from '../core/noise.js';

const hashStr = (str) => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % 100000; };

const skyVert = `
varying vec3 vDir;
void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const skyFrag = `
uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor;
varying vec3 vDir;
void main(){
  float h = clamp(vDir.y, 0.0, 1.0);
  vec3 col = mix(horizon, top, pow(h, 0.55));
  float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
  col += sunColor * (pow(s, 600.0) * 1.4 + pow(s, 12.0) * 0.18);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class World {
  constructor({ settings, palette, armoury, items = {}, scrolls = [], contraptions = {}, level = null }) {
    this.level = level; // a hand-laid level (grimoire/levels/*.json), or null for the procedural island
    this.contraptions = contraptions; // puzzles (grimoire/contraptions.json): their spots are kept clear of trees and rocks
    this.scrolls = scrolls; // notes that may lie around the island (their `found` field)
    this.settings = settings;
    this.items = items; // item definitions, used to colour pickups
    this.palette = palette;
    this.armoury = armoury;
    this.scene = new THREE.Scene();
    this.colliders = [];
    this.pois = [];
    this.animated = [];
    this.pickups = [];
    this.buildSky();
    this.buildLights();
    this.generate();
  }

  buildSky() {
    const P = this.palette;
    this.skyUniforms = {
      top: { value: new THREE.Color(P.skyTop) },
      horizon: { value: new THREE.Color(P.skyHorizon) },
      sunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3) },
      sunColor: { value: new THREE.Color(P.sun) },
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(500, 24, 12),
      new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, uniforms: this.skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    this.sky.renderOrder = -1;
    this.sky.userData.noAO = true;
    this.scene.add(this.sky);
    // The Kiln lights the world from this little scene: the same sky, over a dark ground. It is re-baked
    // whenever `envVersion` changes (time of day).
    this.envScene = new THREE.Scene();
    this.envGround = new THREE.Mesh(new THREE.CircleGeometry(480, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(P.ambientGround).multiplyScalar(0.55), fog: false }));
    this.envGround.rotation.x = -Math.PI / 2;
    this.envGround.position.y = -12;
    this.envScene.add(new THREE.Mesh(this.sky.geometry, this.sky.material), this.envGround);
    this.envVersion = 0;
    this.scene.fog = new THREE.FogExp2(P.fog, this.settings.world.fogDensity);
  }

  buildLights() {
    const P = this.palette;
    this.hemi = new THREE.HemisphereLight(P.ambientSky, P.ambientGround, 1.1);
    this.sun = new THREE.DirectionalLight(P.sun, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.near = 1; sc.far = 160; sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.4;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.updateTimeOfDay();
  }

  /** timeOfDay 0..1 : 0 dawn, 0.5 noon, 1 dusk. */
  updateTimeOfDay() {
    const t = this.settings.world.timeOfDay;
    const ang = Math.PI * (0.06 + t * 0.88);
    this.sunDir = new THREE.Vector3(Math.cos(ang) * 0.8, Math.sin(ang), 0.35).normalize();
    this.skyUniforms.sunDir.value.copy(this.sunDir);
    const warm = 1 - smoothstep(0.0, 0.5, Math.sin(ang));
    const P = this.palette;
    const horizon = new THREE.Color(P.skyHorizon).lerp(new THREE.Color('#ff9560'), warm * 0.7);
    this.skyUniforms.horizon.value.copy(horizon);
    this.scene.fog.color.copy(horizon).lerp(new THREE.Color(P.fog), 0.3);
    this.sun.color.set(P.sun).lerp(new THREE.Color('#ff8a4a'), warm * 0.8);
    // With the Kiln's sky light on, the flat hemisphere light is mostly redundant: `render.hemiScale` turns it down.
    const r = this.settings.render ?? {};
    this.sun.intensity = (0.4 + 2.2 * smoothstep(0.0, 0.35, Math.sin(ang))) * (r.sunScale ?? 1);
    this.hemi.intensity = (0.9 + 0.55 * smoothstep(0.0, 0.4, Math.sin(ang))) * (r.hemiScale ?? 1);
    this.envVersion++;
  }

  /** Shadow detail, set by the Kiln's quality. */
  setShadowSize(n) {
    if (this.sun.shadow.mapSize.x === n) return;
    this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    this.sun.shadow.mapSize.set(n, n);
  }

  /** Keep the shadow box around a point (the player). */
  followSun(p) {
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(this.sunDir, 80);
    this.sky.position.copy(p);
  }

  generate() {
    if (this.terrainGroup) { this.scene.remove(this.terrainGroup); this.terrain.dispose(); }
    for (const g of this.propGroups ?? []) this.scene.remove(g);
    this.propGroups = [];
    this.colliders.length = 0;
    this.anchors = {};
    this.floors = [];
    this.pois.length = 0;
    this.animated.length = 0;
    this.pickups = [];
    this.ruinObj = null;
    this.grid = new Map();

    const w = this.settings.world;
    this.scene.fog.density = w.fogDensity;
    this.terrain = new Terrain(w, this.palette, this.armoury.lib, this.level);
    this.terrainGroup = this.terrain.group;
    this.scene.add(this.terrainGroup);
    this.updateTimeOfDay();

    if (this.level) { this.generateLevel(); return; }
    const rand = mulberry32(w.seed * 31 + 5);
    this.spawn = this.findSpawn();
    this.anchors.spawn = { x: this.spawn.x, z: this.spawn.z, y: this.terrain?.heightAt?.(this.spawn.x, this.spawn.z) ?? 0, rot: 0 };
    // Building sites: level ground reserved before the terrain is built. Each uses its own random stream,
    // so adding a site never moves the tower, trees or rocks that came before it.
    this.sites = [];
    this.keepOut = []; // spots reserved for rock formations: trees, rocks and ground cover keep clear
    this.hamletSite = this.addSite('hamlet', rand, { r: 12, fall: 8, minD: 40, maxD: 80 });
    this.ruinSite = this.addSite('ruin', mulberry32(w.seed * 31 + 99), { r: 8.5, fall: 6, minD: 45, maxD: 90 });
    this.stonesSite = this.addSite('stones', mulberry32(w.seed * 31 + 313), { r: 9, fall: 6, minD: 35, maxD: 95 });
    if (this.stonesSite) this.anchors.stones = { x: this.stonesSite.x, z: this.stonesSite.z, y: this.stonesSite.h, rot: this.stonesSite.rot };
    this.terrain.build();
    this.placeLandmarks(rand);
    this.placeHamlet();
    this.placeRuin();
    this.planOutcrops();
    this.reserveContraptions();
    this.placeNature(rand);
    this.placeStones();
    this.placeOutcrops();
    this.placeGroundCover();
    this.placePickups();
    this.placeFoundNotes();
  }

  /** Builds a hand-laid level (see level.js, docs/LEVEL.md) instead of the procedural island. */
  generateLevel() {
    const L = this.level, t = this.terrain, w = this.settings.world;
    this.sites = []; this.keepOut = [];
    const sp = L.spawn, y0 = t.heightAt(sp.x, sp.z);
    this.spawn = new THREE.Vector3(sp.x, y0, sp.z);
    this.spawnYaw = sp.face ? yawToward(sp.x, sp.z, sp.face[0], sp.face[1]) : (sp.yaw ?? 0);
    this.anchors.spawn = { x: sp.x, z: sp.z, y: y0, rot: 0 };
    for (const [id, a] of Object.entries(L.anchors ?? {})) this.anchors[id] = { x: a.x, z: a.z, y: a.y ?? t.heightAt(a.x, a.z), rot: a.rot ?? 0 };
    t.build();
    for (const p of L.props ?? []) {
      if (!this.armoury.has(p.model)) { console.warn(`Level: no model "${p.model}"`); continue; }
      const [x, z] = p.at, y = p.y ?? t.heightAt(x, z), rot = p.rot ?? 0;
      this.placeModel(p.model, x, z, rot, y);
      if (p.id) this.anchors[p.id] = { x, z, y, rot };
    }
    for (const p of L.pois ?? []) {
      const [x, z] = p.at;
      this.pois.push({ id: p.id, name: p.name ?? p.id, pos: new THREE.Vector3(x, (p.y ?? this.groundAt(x, z)) + (p.height ?? 1), z), radius: p.radius, prompt: p.prompt ?? '' });
    }
    this.reserveContraptions();
    if (L.nature) { this.placeNature(mulberry32(w.seed * 31 + 5)); this.placeGroundCover(); }
    const skip = choosePickups(L, w.seed);
    for (const p of L.pickups ?? []) {
      if (skip.has(p.id)) continue;
      const [x, z] = p.at;
      const pk = this.addPickup(`${w.seed}:level:${p.id}`, p.item, p.n ?? 1, x, (p.y ?? this.groundAt(x, z)) + (p.height ?? 0.85), z, !!p.special);
      pk.id = p.id; pk.group = p.group; // so the radar can ask for "the cells" by name
    }
    this.placeFoundNotes();
  }

  addSite(id, rand, o) {
    const s = this.findSite(rand, o);
    if (!s) return null;
    Object.assign(s, { id, r: o.r, fall: o.fall });
    this.sites.push(s);
    this.terrain.addFlatZone(s.x, s.z, s.r, s.fall, s.h);
    return s;
  }

  /** True when (x, z) is inside any building site, plus `pad`. Trees and rocks keep out of these. */
  nearSite(x, z, pad = 0) {
    return this.sites.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + pad) || this.keepOut.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + pad);
  }

  /** A fairly level, dry spot minD to maxD from the spawn, clear of other sites. Faces the spawn. */
  findSite(rand, { r: R, minD, maxD }) {
    const t = this.terrain, wl = this.settings.world.waterLevel;
    let best = null;
    for (let tries = 0; tries < 600; tries++) {
      const a = rand() * Math.PI * 2, d = minD + rand() * (maxD - minD);
      const x = this.spawn.x + Math.cos(a) * d, z = this.spawn.z + Math.sin(a) * d;
      if (Math.hypot(x, z) > this.settings.world.size / 2 - R - 10) continue;
      if (this.sites.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + o.fall + R + 6)) continue;
      let lo = Infinity, hi = -Infinity, sum = 0, n = 0, ok = true;
      for (const rr of [0, R * 0.5, R])
        for (let k = 0; k < (rr ? 12 : 1) && ok; k++) {
          const ang = (k / 12) * Math.PI * 2, hh = t.heightAt(x + Math.cos(ang) * rr, z + Math.sin(ang) * rr);
          if (hh < wl + 1.5 || hh > wl + 10) ok = false;
          lo = Math.min(lo, hh); hi = Math.max(hi, hh); sum += hh; n++;
        }
      if (ok && hi - lo < 3.4 && (!best || hi - lo < best.range)) best = { x, z, h: sum / n, range: hi - lo };
    }
    if (best) best.rot = Math.atan2(this.spawn.x - best.x, this.spawn.z - best.z);
    return best;
  }

  /**
   * Height of the ground to stand on at (x, z). Terrain, or a model's walkable floor or ramp when the
   * floor is no more than a step (0.5 m) above `fromY`. Floors overhead are ignored, so you can walk under them.
   */
  groundAt(x, z, fromY = Infinity) {
    let g = this.terrain.heightAt(x, z);
    for (const f of this.floors) {
      const dx = x - f.x, dz = z - f.z, c = Math.cos(f.rot), s = Math.sin(f.rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) > f.hw || Math.abs(lz) > f.hd) continue;
      const y = f.y0 + (f.y1 - f.y0) * ((lz + f.hd) / (2 * f.hd));
      if (y > g && y <= fromY + 0.5) g = y;
    }
    // Low colliders (rocks, an altar) are stepping stones: standing inside one puts you on its top.
    for (const c of this.nearbyColliders(x, z)) {
      if (c.top !== undefined && c.top > g && c.top <= fromY + 0.5 && Math.hypot(x - c.x, z - c.z) < c.r) g = c.top;
    }
    return g;
  }

  /** What the player is standing on, for sound: 'swim', 'shallows', 'wood', 'rock', or the ground kind. */
  surfaceAt(x, z, y, inWater = false) {
    if (inWater) return 'swim';
    const h = this.terrain.heightAt(x, z), g = this.groundAt(x, z, y);
    if (g > h + 0.08) {
      for (const c of this.nearbyColliders(x, z)) if (c.top !== undefined && Math.abs(c.top - g) < 0.02 && Math.hypot(x - c.x, z - c.z) < c.r) return 'rock';
      return 'wood';
    }
    if (h < this.settings.world.waterLevel - 0.05) return 'shallows';
    return this.terrain.kindAt(x, z);
  }

  /** 0 at night, 1 in full day, from the time-of-day setting (same curve as the sun). */
  daylight() {
    const ang = Math.PI * (0.06 + this.settings.world.timeOfDay * 0.88);
    const k = Math.min(1, Math.max(0, Math.sin(ang) / 0.35));
    return k * k * (3 - 2 * k);
  }

  /** Place any armoury model. Its colliders and lights (declared in its JSON) come along. */
  placeModel(id, x, z, rotY = 0, y = this.terrain.heightAt(x, z)) {
    const obj = this.armoury.build(id);
    obj.position.set(x, y, z);
    obj.rotation.y = rotY;
    this.addProp(obj);
    const c = Math.cos(rotY), s = Math.sin(rotY);
    obj.userData.placed = [];
    for (const col of obj.userData.colliders ?? []) obj.userData.placed.push(this.addCollider(x + col.x * c + col.z * s, z - col.x * s + col.z * c, col.r, col.h === undefined ? undefined : y + col.h));
    for (const l of obj.userData.lights ?? []) {
      const light = new THREE.PointLight(this.palette[l.color] ?? l.color, l.intensity, l.distance, 1.6);
      light.position.set(...l.pos);
      obj.add(light);
      const seed = Math.random() * 100;
      this.animated.push((time) => { light.intensity = l.intensity * (obj.userData.power ?? 1) * (1 + (Math.sin(time * 9 + seed) + Math.sin(time * 17.3 + seed)) * 0.5 * l.flicker); });
    }
    for (const f of obj.userData.floors ?? []) this.floors.push({ x: x + f.x * c + f.z * s, z: z - f.x * s + f.z * c, rot: rotY + f.rot, hw: f.hw, hd: f.hd, y0: y + f.y0, y1: y + f.y1 });
    obj.updateMatrixWorld(true);
    return obj;
  }

  placeHamlet() {
    const s = this.hamletSite;
    if (!s || !this.armoury.has('hamlet')) return;
    // The model's origin is its first cottage; the level zone is centred 4 m in front of it.
    const ox = s.x - Math.sin(s.rot) * 4, oz = s.z - Math.cos(s.rot) * 4;
    const obj = this.placeModel('hamlet', ox, oz, s.rot, s.h);
    this.anchors.hamlet = { x: s.x, z: s.z, y: s.h, rot: s.rot };
    this.pois.push({ id: 'hamlet', name: 'Abandoned hamlet', pos: obj.localToWorld(new THREE.Vector3(2, 1, 4)), radius: 12, prompt: 'Look around the hamlet' });
  }

  placeRuin() {
    const s = this.ruinSite;
    if (!s || !this.armoury.has('solarpunk-ruin')) return;
    // The footprint centre is (0.7, 0.7) in model space. The floor slab stands 3 cm proud of the level ground.
    const c = Math.cos(s.rot), sn = Math.sin(s.rot), cx = 0.7, cz = 0.7;
    const obj = this.placeModel('solarpunk-ruin', s.x - (cx * c + cz * sn), s.z - (-cx * sn + cz * c), s.rot, s.h - 0.17);
    this.ruinObj = obj;
    this.anchors.ruin = { x: s.x, z: s.z, y: s.h, rot: s.rot };
    this.pois.push({ id: 'ruin', name: 'Overgrown solar hall', pos: obj.localToWorld(new THREE.Vector3(0, 1, 2)), radius: 9, prompt: 'Explore the ruin' });
  }

  /**
   * Things to pick up. They use their own random stream (seed * 31 + 777), so they never move the
   * landmarks, trees or rocks. Each has a flag like "7:scrap:3" that the game saves once it is collected.
   * The tower key sits on the ruin's upper floor.
   */
  placePickups() {
    const t = this.terrain, w = this.settings.world, wl = w.waterLevel, rand = mulberry32(w.seed * 31 + 777);
    const clear = (x, z, h) => h > wl + 0.8 && t.normalAt(x, z).y > 0.9 && !this.nearbyColliders(x, z).some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 1.2);
    const around = (cx, cz, rmin, rmax, count, ok = () => true) => {
      const out = [];
      for (let tries = 0; out.length < count && tries < count * 60; tries++) {
        const a = rand() * Math.PI * 2, d = rmin + rand() * (rmax - rmin), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (Math.hypot(x, z) > w.size / 2 - 4) continue;
        const h = t.heightAt(x, z);
        if (clear(x, z, h) && ok(x, z, h)) out.push({ x, z, y: h });
      }
      return out;
    };
    const add = (item, n, pts) => pts.forEach((p) => this.addPickup(`${w.seed}:${item}:${this.pickups.length}`, item, n, p.x, p.y + 0.85, p.z)); // flag is unique per pickup
    const sp = this.spawn;
    // A few close to the spawn, so a first lantern or tonic is a short walk away
    add('scrap', 2, around(sp.x, sp.z, 8, 26, 3));
    add('crystal', 1, around(sp.x, sp.z, 10, 30, 2));
    add('herb', 2, around(sp.x, sp.z, 8, 28, 3));
    // Around the buildings
    for (const [name, site] of [['hamlet', this.hamletSite], ['ruin', this.ruinSite]]) {
      if (!site) continue;
      add('scrap', 2, around(site.x, site.z, site.r + 1, site.r + 14, 4));
      if (name === 'hamlet') add('plank', 3, around(site.x, site.z, site.r - 6, site.r + 10, 5));
    }
    add('crystal', 1, around(0, 0, 20, 80, 5, (x, z, h) => h > wl + 5));
    add('herb', 2, around(0, 0, 10, 85, 8, (x, z, h) => h < wl + 5));
    add('scrap', 3, around(0, 0, 20, 85, 4));
    // The tower key: on the ruin's upper floor, so climbing the stairs is the reward
    if (this.ruinObj) {
      const p = this.ruinObj.localToWorld(new THREE.Vector3(-2.3, 3.1 + 0.8, -1.85));
      this.addPickup(`${w.seed}:tower-key`, 'tower-key', 1, p.x, p.y, p.z, true);
    }
  }

  /** Notes that lie around the island (a scroll's `found: { near, range }`), each with its own random stream. */
  placeFoundNotes() {
    const w = this.settings.world, spots = { spawn: this.spawn };
    for (const poi of this.pois) spots[poi.id] = poi.pos;
    this.scrolls.filter((s) => s.found).forEach((s) => {
      const c = spots[s.found.near]; if (!c) return;
      const rand = mulberry32(w.seed * 31 + 951 + hashStr(s.id));
      const t = this.terrain, wl = w.waterLevel;
      for (let tries = 0; tries < 80; tries++) {
        const a = rand() * Math.PI * 2, d = s.found.range[0] + rand() * (s.found.range[1] - s.found.range[0]), x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
        if (Math.hypot(x, z) > w.size / 2 - 4) continue;
        const h = t.heightAt(x, z);
        if (h < wl + 0.8 || t.normalAt(x, z).y < 0.9 || this.nearbyColliders(x, z).some((k) => Math.hypot(x - k.x, z - k.z) < k.r + 1.0)) continue;
        const p = this.addPickup(`${w.seed}:note:${s.id}`, null, 1, x, h + 0.7, z, false, '#f2e3bf');
        p.scroll = s.id; p.mesh.scale.set(1.5, 0.15, 1.1); // a flat glowing page
        return;
      }
    });
  }

  addPickup(flag, item, n, x, y, z, special = false, color = null) {
    const def = this.items?.[item];
    const col = color ?? this.palette[def?.color] ?? def?.color ?? '#ffd9a0';
    const geo = special ? new THREE.OctahedronGeometry(0.34, 0) : new THREE.IcosahedronGeometry(0.22, 0);
    const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: special ? 1.1 : 0.7, flatShading: true, roughness: 0.6 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    this.scene.add(mesh); this.propGroups.push(mesh);
    const p = { flag, item, n, pos: mesh.position, mesh, base: y, special, seed: Math.random() * 6 };
    this.pickups.push(p);
    return p;
  }

  /** Hide pickups the game has already collected. */
  syncPickups(flags) { for (const p of this.pickups) p.mesh.visible = !flags[p.flag]; }

  findSpawn() {
    const t = this.terrain, wl = this.settings.world.waterLevel;
    for (let r = 0; r < 90; r += 2)
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const x = Math.cos(a) * r, z = Math.sin(a) * r, h = t.heightAt(x, z);
        if (h > wl + 2 && h < wl + 7 && t.normalAt(x, z).y > 0.96) return new THREE.Vector3(x, h, z);
      }
    return new THREE.Vector3(0, t.heightAt(0, 0), 0);
  }

  /** A circle on the ground. With `top` (an absolute height) it is a low obstacle: the player can jump onto it and stand on it. */
  addCollider(x, z, r, top) {
    const c = { x, z, r };
    if (top !== undefined) c.top = top;
    this.colliders.push(c);
    const key = (Math.floor(x / 8)) + ',' + (Math.floor(z / 8));
    if (!this.grid.has(key)) this.grid.set(key, []);
    this.grid.get(key).push(c);
    return c;
  }

  nearbyColliders(x, z) {
    const out = [], cx = Math.floor(x / 8), cz = Math.floor(z / 8);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = this.grid.get((cx + i) + ',' + (cz + j));
      if (l) out.push(...l);
    }
    return out;
  }

  placeLandmarks(rand) {
    const t = this.terrain, wl = this.settings.world.waterLevel;
    // Ember shrine just ahead of the spawn
    const sx = this.spawn.x + 5, sz = this.spawn.z + 3;
    const shrine = this.armoury.build('ember-shrine');
    shrine.position.set(sx, t.heightAt(sx, sz), sz);
    const light = new THREE.PointLight(this.palette.ember, 9, 14, 1.6);
    light.position.set(0, 1.9, 0);
    shrine.add(light);
    this.addProp(shrine);
    this.addCollider(sx, sz, 1.2);
    this.pois.push({ id: 'ember-shrine', name: 'Ember shrine', pos: shrine.position.clone().setY(shrine.position.y + 1), radius: 3.2, prompt: 'Warm your hands at the shrine' });
    this.animated.push((time) => { light.intensity = 8 + Math.sin(time * 7) * 1.2 + Math.sin(time * 13.3) * 0.7; });

    // Watchtower on the highest reasonable hill
    let best = null;
    for (const p of t.scatter(500, rand, (x, z, h, up) => h > wl + 6 && up > 0.93 && !this.nearSite(x, z, 6))) if (!best || p.y > best.y) best = p;
    if (best) {
      const tower = this.armoury.build('watchtower');
      tower.position.set(best.x, best.y - 0.3, best.z);
      tower.rotation.y = rand() * Math.PI * 2;
      tower.scale.setScalar(1.6); // rises above the pine canopy so it reads as a landmark
      this.addProp(tower);
      this.addCollider(best.x, best.z, 3.0);
      this.pois.push({ id: 'watchtower', name: 'Old watchtower', pos: new THREE.Vector3(best.x, best.y + 1.5, best.z), radius: 7, prompt: 'Inspect the watchtower' });
      this.towerSpot = best;
    }
  }

  placeNature(rand) {
    const t = this.terrain, w = this.settings.world, wl = w.waterLevel;
    const treePts = t.scatter(Math.round(900 * w.treeDensity), rand, (x, z, h, up) => h > wl + 1.2 && h < w.heightScale * 0.55 && up > 0.86 && Math.hypot(x - this.spawn.x, z - this.spawn.z) > 6 && !this.nearSite(x, z, 2) && !(this.towerSpot && Math.hypot(x - this.towerSpot.x, z - this.towerSpot.z) < 14));
    const rockPts = t.scatter(Math.round(260 * w.rockDensity), rand, (x, z, h, up) => h > wl + 0.4 && up > 0.6 && Math.hypot(x - this.spawn.x, z - this.spawn.z) > 9 && !this.nearSite(x, z, 2));
    const q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const mats = (pts, scaleMin, scaleVar, tilt) => pts.map((pt) => {
      const k = scaleMin + rand() * scaleVar;
      e.set((rand() - 0.5) * tilt, rand() * Math.PI * 2, (rand() - 0.5) * tilt);
      q.setFromEuler(e);
      s.set(k, k * (0.9 + rand() * 0.3), k);
      p.set(pt.x, pt.y - 0.08, pt.z);
      pt.scale = k;
      return new THREE.Matrix4().compose(p, q, s);
    });
    if (treePts.length) {
      // Same positions, sizes and colliders as ever; only the look changes. Species follow altitude, picked by a hash of
      // the position so it never touches the random stream. Low ground gets oak and birch, the hills stay pine.
      const all = mats(treePts, 0.8, 0.9, 0.08), kinds = { pine: [], oak: [], birch: [] }, fit = new THREE.Matrix4();
      const pineId = this.armoury.has('pine-smith') ? 'pine-smith' : 'pine';
      treePts.forEach((pt, i) => {
        const r = Math.abs(Math.sin(pt.x * 12.9898 + pt.z * 78.233) * 43758.5453) % 1;
        let kind = 'pine';
        if (this.armoury.has('oak') && this.armoury.has('birch')) {
          if (pt.y < wl + 7) kind = r < 0.4 ? 'oak' : r < 0.62 ? 'birch' : 'pine';
          else if (pt.y < wl + 11 && r < 0.12) kind = 'birch';
        }
        // The new trees are taller than the old pine, so they are drawn a little smaller.
        const f = kind === 'oak' ? 0.78 : kind === 'birch' ? 0.85 : 1;
        kinds[kind].push(f === 1 ? all[i] : all[i].clone().multiply(fit.makeScale(f, f, f)));
      });
      for (const [kind, list] of Object.entries(kinds)) if (list.length) this.addProp(this.armoury.buildInstanced(kind === 'pine' ? pineId : kind, list));
      for (const pt of treePts) this.addCollider(pt.x, pt.z, 0.35 * pt.scale);
    }
    if (rockPts.length) {
      // Same positions, sizes and colliders as ever. Boulders come in two shapes, picked by a hash of the position.
      const all = mats(rockPts, 0.6, 1.1, 0.5), kinds = { a: [], b: [], old: [] }, fit = new THREE.Matrix4();
      const smith = this.armoury.has('boulder-a') && this.armoury.has('boulder-b');
      rockPts.forEach((pt, i) => {
        const r = Math.abs(Math.sin(pt.x * 4.1414 + pt.z * 91.7) * 43758.5453) % 1;
        if (!smith) kinds.old.push(all[i]);
        else (r < 0.6 ? kinds.a : kinds.b).push(all[i].clone().multiply(fit.makeScale(0.62, 0.62, 0.62)));
      });
      const ids = { a: 'boulder-a', b: 'boulder-b', old: 'rock' };
      for (const [k, list] of Object.entries(kinds)) if (list.length) this.addProp(this.armoury.buildInstanced(ids[k], list));
      // Tight circle with a top, so small boulders can be jumped onto and over.
      for (const pt of rockPts) this.addCollider(pt.x, pt.z, 0.6 * pt.scale, pt.y + 0.8 * pt.scale);
    }
  }

  /** A ring of standing stones round an altar, on its own level site. Own stream, so nothing else moves. */
  placeStones() {
    const s = this.stonesSite;
    if (!s || !this.armoury.has('standing-stone')) return;
    const rand = mulberry32(this.settings.world.seed * 31 + 314);
    this.anchors.stones = { x: s.x, z: s.z, y: s.h, rot: s.rot };
    if (this.armoury.has('altar-stone')) this.placeModel('altar-stone', s.x, s.z, s.rot, s.h);
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.15, d = 5 + rand() * 0.6;
      const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
      // Stones face the centre; the rune side is +z in model space.
      this.placeModel(i % 3 === 1 && this.armoury.has('standing-stone-b') ? 'standing-stone-b' : 'standing-stone', x, z, Math.atan2(s.x - x, s.z - z), this.terrain.heightAt(x, z) - 0.05);
    }
    this.pois.push({ id: 'stones', name: 'Standing stones', pos: new THREE.Vector3(s.x, s.h + 1, s.z), radius: 8, prompt: 'Study the standing stones' });
  }

  /** Picks the spots for the outcrops and the arch (own streams: seed * 31 + 411 and + 412) and reserves them. */
  planOutcrops() {
    this.outcropPlan = null;
    if (!this.armoury.has('rock-outcrop')) return;
    const t = this.terrain, w = this.settings.world, wl = w.waterLevel;
    let arch = null;
    const ok = (x, z, h, up) => h > wl + 0.8 && up > 0.8 && Math.hypot(x - this.spawn.x, z - this.spawn.z) > 14 && !this.nearSite(x, z, 5) && !(this.towerSpot && Math.hypot(x - this.towerSpot.x, z - this.towerSpot.z) < 12) && !(arch && Math.hypot(x - arch.x, z - arch.z) < 10);
    if (this.armoury.has('rock-arch')) {
      arch = t.scatter(1, mulberry32(w.seed * 31 + 412), (x, z, h, up) => ok(x, z, h, up) && up > 0.92 && h > wl + 2)[0] ?? null;
      if (arch) this.keepOut.push({ x: arch.x, z: arch.z, r: 4.5 });
    }
    // Flat-ish ground only, so a slab never hangs in the air on a slope.
    const rand = mulberry32(w.seed * 31 + 411);
    const pts = t.scatter(Math.round(16 * w.rockDensity), rand, (x, z, h, up) => ok(x, z, h, up) && up > 0.9);
    for (const pt of pts) this.keepOut.push({ x: pt.x, z: pt.z, r: 3.2 });
    // The arch's turn is drawn now (it was the first draw at placement, so nothing else moves) so puzzles can be laid out around it.
    const archRot = arch ? rand() * Math.PI * 2 : 0;
    if (arch) this.anchors['rock-arch'] = { x: arch.x, z: arch.z, y: arch.y - 0.1, rot: archRot };
    this.outcropPlan = { arch, pts, rand, archRot };
  }

  /** Reserves the ground each puzzle uses, so trees, rocks and ground cover keep out of it. */
  reserveContraptions() {
    for (const [cid, def] of Object.entries(this.contraptions)) {
      if (cid.startsWith('_')) continue;
      const a = this.anchors[def.place?.anchor]; if (!a) continue;
      if (def.place.clear) this.keepOut.push({ x: a.x, z: a.z, r: def.place.clear });
      for (const e of def.elements) {
        if (!e.model) continue;
        const p = anchorPoint(a, e.at);
        this.keepOut.push({ x: p.x, z: p.z, r: e.type === 'plate' ? 1.2 : 1.6 });
      }
    }
  }

  /** Places the planned outcrops and arch. */
  placeOutcrops() {
    const plan = this.outcropPlan;
    if (!plan) return;
    if (plan.arch) {
      this.placeModel('rock-arch', plan.arch.x, plan.arch.z, plan.archRot, plan.arch.y - 0.1);
    }
    for (const pt of plan.pts) this.placeModel('rock-outcrop', pt.x, pt.z, plan.rand() * Math.PI * 2, pt.y - 0.3);
  }

  /**
   * Ground cover: bushes, grass, ferns, flowers and mushrooms. Each kind has its own random stream, so none of it moves
   * the trees, rocks, landmarks or pickups. `world.groundCover` (0 to 2) scales the counts; 0 turns it off.
   * Instanced, no shadows (except bushes) and no colliders: you walk through it.
   */
  placeGroundCover() {
    const w = this.settings.world, k = w.groundCover ?? 1;
    if (k <= 0) return;
    const t = this.terrain, wl = w.waterLevel, spawn = this.spawn;
    const q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
    const place = (id, seed, count, ok, { smin = 0.8, svar = 0.5, shadow = false, lift = -0.03, around } = {}) => {
      if (!this.armoury.has(id) || count < 1) return;
      const rand = mulberry32(w.seed * 31 + seed), mats = [];
      for (let tries = 0; mats.length < count && tries < count * 25; tries++) {
        let x, z;
        if (around) { const c = around[Math.floor(rand() * around.length)], a = rand() * 6.283, d = Math.sqrt(rand()) * c.r; x = c.x + Math.cos(a) * d; z = c.z + Math.sin(a) * d; }
        else { x = (rand() * 2 - 1) * (t.half - 4); z = (rand() * 2 - 1) * (t.half - 4); }
        const h = t.heightAt(x, z), up = t.normalAt(x, z).y, jr = rand(), sr = rand(), tr = rand();
        if (h < wl + 1.1 || up < 0.88 || this.nearSite(x, z, 0.5) || Math.hypot(x - spawn.x, z - spawn.z) < 2.5 || !ok(x, z, h, up)) continue;
        const sc = smin + sr * svar;
        e.set((tr - 0.5) * 0.25, jr * Math.PI * 2, (tr - 0.5) * 0.25); q.setFromEuler(e);
        mats.push(new THREE.Matrix4().compose(pv.set(x, h + lift, z), q, sv.set(sc, sc * (0.9 + tr * 0.3), sc)));
      }
      if (!mats.length) return;
      const group = this.armoury.buildInstanced(id, mats);
      group.traverse((o) => { if (o.isMesh) { o.castShadow = shadow; o.frustumCulled = true; } });
      this.addProp(group);
      return mats;
    };
    const lowland = (x, z, h) => h < w.heightScale * 0.5;
    place('bush', 4201, Math.round(70 * k), lowland, { smin: 0.8, svar: 0.7, shadow: true, lift: -0.05 });
    place('grass-tuft', 4202, Math.round(900 * k), lowland, { smin: 0.8, svar: 0.9 });
    place('fern', 4203, Math.round(100 * k), (x, z, h) => h > wl + 2.5 && h < w.heightScale * 0.55, { smin: 0.8, svar: 0.7 });
    // Wildflowers grow in drifts: pick drift centres first, then scatter within them.
    const rd = mulberry32(w.seed * 31 + 4204), drifts = [];
    for (let i = 0; i < Math.round(26 * k) * 4 && drifts.length < Math.round(26 * k); i++) {
      const x = (rd() * 2 - 1) * (t.half - 12), z = (rd() * 2 - 1) * (t.half - 12), h = t.heightAt(x, z);
      if (h > wl + 1.5 && h < w.heightScale * 0.4 && t.normalAt(x, z).y > 0.95 && !this.nearSite(x, z, 3)) drifts.push({ x, z, r: 2.6 });
    }
    if (drifts.length) place('wildflowers', 4205, Math.round(drifts.length * 6), lowland, { smin: 1.0, svar: 0.7, around: drifts });
    // Mushrooms huddle at the edge of the woods: near drift-free forest floor.
    place('mushrooms', 4206, Math.round(40 * k), (x, z, h) => h > wl + 2 && h < w.heightScale * 0.5, { smin: 0.9, svar: 0.8, lift: -0.02 });
  }

  addProp(obj) {
    this.scene.add(obj);
    this.propGroups.push(obj);
  }

  update(time) {
    for (const fn of this.animated) fn(time);
    for (const p of this.pickups) if (p.mesh.visible) { p.mesh.rotation.y = time * 1.4 + p.seed; p.mesh.position.y = p.base + Math.sin(time * 2 + p.seed) * 0.08; }
    if (this.terrain?.water) this.terrain.water.position.y = this.settings.world.waterLevel + Math.sin(time * 0.8) * 0.06;
  }
}
