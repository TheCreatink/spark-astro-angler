// The Bard: the kit's sound. Everything is made in the browser from the songbook (grimoire/songbook.json),
// so a spark changes how it sounds by changing data. Format: docs/SOUND.md.
import { StrideClock, ambienceDrive, nextDelay } from './rules.js';
import { makeNoiseSet, playSound, startLoop } from './voices.js';

const MAX_VOICES = 28;

export class Bard {
  /** `book` is the parsed songbook. Without Web Audio (or before unlock) every call quietly does nothing. */
  constructor(book, { rand = Math.random } = {}) {
    this.book = book; this.rand = rand;
    this.ctx = null; this.master = null; this.noises = null;
    this.volume = 0.8; this.duck = 1; this.paused = false;
    this.beds = []; this.emitters = new Map();
    this.stride = new StrideClock();
    this.ends = [];      // context times when recent one-shots finish, to cap the number playing at once
    this.footLeft = false;
    this.prev = null;    // last frame's player facts, to spot jumps, landings and steps
    this.lastSurface = 'grass';
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** Call from a user gesture (a click or key press): browsers only allow sound after one. Safe to call often. */
  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch { return; }
      this.master = this.ctx.createGain(); this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      this.noises = makeNoiseSet(this.ctx);
      this.buildBeds();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  /** Quiet the world while a menu is open, and stop all work while the tab is hidden. */
  setPaused(p) { this.paused = p; }
  suspend() { this.ctx?.suspend?.(); }
  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {}); }

  buildBeds() {
    for (const [id, a] of Object.entries(this.book.ambience ?? {})) {
      const bed = { id, spec: a, drive: a.drive, level: 0, timer: a.scatter ? nextDelay(a.every, this.rand) : 0 };
      if (a.loop) { bed.loop = startLoop(this.ctx, this.master, this.noises, a.loop); }
      this.beds.push(bed);
    }
  }

  // ---- one-shots ----
  voicesFree() { const now = this.ctx.currentTime; this.ends = this.ends.filter((e) => e > now); return this.ends.length < MAX_VOICES; }

  /** Play a sound by name. `pos` (an {x,y,z}) places it in the world; `gain` and `rate` scale loudness and pitch. */
  play(name, { gain = 1, rate = 1, pos = null, delay = 0 } = {}) {
    const s = this.book.sounds[name];
    if (!s || !this.ready || !this.voicesFree()) return;
    const pv = s.pitchVar ?? 0, gv = s.gainVar ?? 0, r = this.rand;
    const rt = rate * (1 + (r() - 0.5) * 2 * pv), gm = gain * (1 - r() * gv);
    let out = this.master, panner = null;
    if (pos) { panner = this.makePanner(pos, 30); out = panner; }
    const end = playSound(this.ctx, out, this.noises, s, this.ctx.currentTime + delay, rt, gm, r);
    this.ends.push(end);
    if (panner) setTimeout(() => { try { panner.disconnect(); } catch { /* gone */ } }, (end - this.ctx.currentTime + 0.3) * 1000);
  }

  /** Play a named game event ("pickup", "uiOpen", ...) using the songbook's events table. */
  event(key, opts) { const n = this.book.events?.[key]; if (n) this.play(n, opts); }
  /** The sound of using an ability: ability-<id>, or the generic one. */
  ability(id) { this.play(this.book.sounds[`ability-${id}`] ? `ability-${id}` : 'ability'); }

  makePanner(pos, maxDistance) {
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower'; p.distanceModel = 'inverse';
    p.refDistance = 3; p.maxDistance = maxDistance; p.rolloffFactor = 1.3;
    this.setPos(p, pos);
    p.connect(this.master);
    return p;
  }
  setPos(p, pos) { if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z); }

  // ---- world emitters (a shrine's hum, a campfire's crackle) ----
  /** Put a sound source at a point of the world, using the songbook's "emitters" entry of that id. */
  addEmitter(id, pos) {
    const spec = this.book.emitters?.[id];
    if (!spec || this.emitters.has(id)) return;
    this.emitters.set(id, { id, spec, pos: { x: pos.x, y: pos.y, z: pos.z }, loop: null, panner: null, timer: spec.scatter ? nextDelay(spec.every, this.rand) : 0 });
  }

  // ---- per frame ----
  /**
   * `f`: { dt (real seconds), listener: {pos, forward, up}, player: {pos, onGround, vy, sprinting, inWater, speed},
   *        surface, waterLevel, heightScale, daylight, master }
   */
  update(f) {
    if (!this.ctx) return;
    this.volume = f.master ?? this.volume;
    this.duck += ((this.paused ? 0.18 : 1) - this.duck) * Math.min(1, f.dt * 8);
    if (this.ready) this.master.gain.setTargetAtTime(this.volume * this.duck, this.ctx.currentTime, 0.05);
    if (!this.ready) return;
    this.updateListener(f.listener);
    if (!this.paused) this.footsteps(f);
    this.ambience(f);
    this.updateEmitters(f);
  }

  updateListener(l) {
    const L = this.ctx.listener;
    if (L.positionX) {
      L.positionX.value = l.pos.x; L.positionY.value = l.pos.y; L.positionZ.value = l.pos.z;
      L.forwardX.value = l.forward.x; L.forwardY.value = l.forward.y; L.forwardZ.value = l.forward.z;
      L.upX.value = l.up.x; L.upY.value = l.up.y; L.upZ.value = l.up.z;
    } else { L.setPosition(l.pos.x, l.pos.y, l.pos.z); L.setOrientation(l.forward.x, l.forward.y, l.forward.z, l.up.x, l.up.y, l.up.z); }
  }

  footsteps(f) {
    const p = f.player, prev = this.prev;
    const moved = prev ? Math.hypot(p.pos.x - prev.x, p.pos.z - prev.z) : 0;
    if (prev) {
      if (prev.onGround && !p.onGround && p.vy > 2.5 && !p.inWater) this.event('jump');
      if (!prev.onGround && p.onGround && prev.vy < -4.5 && !p.inWater) {
        this.event('land', { gain: Math.min(1, 0.5 + (-prev.vy - 4.5) * 0.08) });
        this.play(this.book.surfaces[f.surface] ?? this.book.surfaces.grass, { gain: 1.2 });
      }
    }
    const swimming = p.inWater;
    const steps = this.stride.update(moved, p.onGround || swimming, p.sprinting && !swimming);
    if (steps && p.speed > 0.6 && dtOk(f.dt)) {
      this.footLeft = !this.footLeft;
      this.play(this.book.surfaces[swimming ? 'swim' : f.surface] ?? this.book.surfaces.grass, { gain: p.sprinting ? 1.2 : 1 });
    }
    this.prev = { x: p.pos.x, z: p.pos.z, onGround: p.onGround, vy: p.vy };
  }

  ambience(f) {
    const drive = ambienceDrive({ y: f.player.pos.y, waterLevel: f.waterLevel, heightScale: f.heightScale, daylight: f.daylight, sprinting: f.player.sprinting, inWater: f.player.inWater });
    for (const b of this.beds) {
      const v = drive[b.drive] ?? 0, a = b.spec;
      if (b.loop) b.loop.gain.gain.setTargetAtTime(a.level * v, this.ctx.currentTime, 0.6);
      else if (!this.paused && v >= (a.min ?? 0)) {
        b.timer -= f.dt;
        if (b.timer <= 0) {
          b.timer = nextDelay(a.every, this.rand) / Math.max(0.3, v);
          const name = a.scatter[Math.floor(this.rand() * a.scatter.length)];
          // Birds and crickets sit somewhere around you, a little above the ground.
          const ang = this.rand() * Math.PI * 2, d = 8 + this.rand() * 26;
          this.play(name, { gain: a.level * v, pos: { x: f.listener.pos.x + Math.cos(ang) * d, y: f.listener.pos.y + 2 + this.rand() * 8, z: f.listener.pos.z + Math.sin(ang) * d } });
        }
      }
    }
  }

  updateEmitters(f) {
    const lp = f.listener.pos;
    for (const e of this.emitters.values()) {
      const d = Math.hypot(lp.x - e.pos.x, lp.y - e.pos.y, lp.z - e.pos.z), near = d < e.spec.radius;
      if (e.spec.loop) {
        if (near && !e.loop) { // start only while you are close, so far-off emitters cost nothing
          e.panner = this.makePanner(e.pos, e.spec.radius);
          e.loop = startLoop(this.ctx, e.panner, this.noises, e.spec.loop);
        }
        if (e.loop) {
          e.loop.gain.gain.setTargetAtTime(near ? e.spec.level : 0, this.ctx.currentTime, 0.4);
          if (!near && d > e.spec.radius * 1.3) { e.loop.stop(); try { e.panner.disconnect(); } catch { /* gone */ } e.loop = e.panner = null; }
        }
      } else if (near && !this.paused) {
        e.timer -= f.dt;
        if (e.timer <= 0) {
          e.timer = nextDelay(e.spec.every, this.rand);
          const name = e.spec.scatter[Math.floor(this.rand() * e.spec.scatter.length)];
          this.play(name, { gain: e.spec.level, pos: { x: e.pos.x + (this.rand() - 0.5) * 0.6, y: e.pos.y, z: e.pos.z + (this.rand() - 0.5) * 0.6 } });
        }
      }
    }
  }

  /** Forget every emitter (the island was regenerated); loops stop and panners are released. */
  clearEmitters() {
    for (const e of this.emitters.values()) { e.loop?.stop(); try { e.panner?.disconnect(); } catch { /* gone */ } }
    this.emitters.clear();
  }

  stats() { return { state: this.ctx?.state ?? 'none', voices: this.ends.length, emittersOn: [...this.emitters.values()].filter((e) => e.loop).length }; }
}

const dtOk = (dt) => dt > 0;
