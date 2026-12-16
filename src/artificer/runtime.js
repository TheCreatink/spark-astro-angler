// The Artificer in the game: puts each contraption's models into the world, feeds the player's position to its
// rules, and shows the result (plates sink, gates slide, glow and light come on). The rules are in artificer.js.
import * as THREE from '../../vendor/three.module.js';
import { Contraption, anchorPoint } from './artificer.js';

const UP = new THREE.Vector3(0, 1, 0);

const REACH = 2.3;      // metres: how close you must stand to a switch or lock to use it
const PLATE_R = 0.8;    // a plate is pressed while you stand within this of its centre
const SINK = 0.045;

export class ArtificerRuntime {
  /** `st` is the Scribe's state adapter; `hooks` = { sound(name, pos), toast(text) }. */
  constructor({ world, defs, st, hooks }) {
    this.world = world; this.st = st; this.hooks = hooks; this.list = [];
    for (const [cid, def] of Object.entries(defs)) {
      if (cid.startsWith('_')) continue;
      const a = world.anchors[def.place?.anchor];
      if (!a) { console.warn(`Artificer: no anchor "${def.place?.anchor}" for "${cid}"; skipped.`); continue; }
      const c = new Contraption(cid, def, st);
      const items = def.elements.map((e) => this.#place(a, e));
      this.list.push({ id: cid, def, c, a, items });
    }
  }

  #place(a, e) {
    const p = anchorPoint(a, e.at);
    const item = { e, x: p.x, z: p.z, y: 0, obj: null, glows: [], p: 0, power: 0 };
    if (!e.model || !this.world.armoury.has(e.model)) return item;
    item.y = e.snap === 'anchor' ? a.y : this.world.terrain.heightAt(p.x, p.z) - 0.02;
    const obj = this.world.placeModel(e.model, p.x, p.z, a.rot + (e.rot ?? 0), item.y);
    if (e.type === 'plate') obj.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, this.world.terrain.normalAt(p.x, p.z))); // lie on the slope
    item.obj = obj; item.base = obj.position.clone();
    obj.traverse((o) => { if (o.isMesh && o.name.endsWith(' glow')) { o.visible = false; item.glows.push(o); } });
    obj.userData.power = 0;
    return item;
  }

  update(dt, player) {
    for (const k of this.list) {
      const near = (id) => { const it = k.items.find((i) => i.e.id === id); return !!it && Math.hypot(player.pos.x - it.x, player.pos.z - it.z) < (it.e.radius ?? 1); };
      const standing = (id) => { const it = k.items.find((i) => i.e.id === id); return !!it && player.onGround && Math.hypot(player.pos.x - it.x, player.pos.z - it.z) < PLATE_R && Math.abs(player.pos.y - it.y) < 0.8; };
      k.c.update(dt, { standing, near });
      for (const ev of k.c.events) this.#sound(k, ev);
      for (const it of k.items) this.#show(k, it, dt);
    }
  }

  #sound(k, ev) {
    const it = k.items.find((i) => i.e.id === ev.id), name = it?.e.sounds?.[ev.on ? 'on' : 'off'];
    if (name) this.hooks.sound(name, it.obj ? { x: it.x, y: it.y + 1, z: it.z } : null);
  }

  #show(k, it, dt) {
    const { e, obj } = it; if (!obj) return;
    const on = k.c.state(e.id);
    const rate = e.type === 'door' ? (e.speed ?? 1.5) / Math.max(0.1, Math.hypot(...e.move)) : 5;
    it.p += Math.sign((on ? 1 : 0) - it.p) * Math.min(Math.abs((on ? 1 : 0) - it.p), rate * dt);
    if (e.type === 'plate') obj.position.y = it.base.y - SINK * it.p;   // (a tilted plate still sinks straight down: it is only 4 cm)
    else if (e.type === 'door') {
      obj.position.set(it.base.x + e.move[0] * it.p, it.base.y + e.move[1] * it.p, it.base.z + e.move[2] * it.p);
      for (const c of obj.userData.placed ?? []) c.off = it.p > 0.45;
    }
    for (const g of it.glows) g.visible = e.type === 'door' ? it.p > 0 : on;
    obj.userData.power = Math.min(1, Math.max(0, (obj.userData.power ?? 0) + (on ? 1 : -1) * dt * 1.5));
  }

  /** The switch or lock you could use right now: { contraption, element, prompt } or null. */
  nearest(pos) {
    let best = null, bd = REACH;
    for (const k of this.list) for (const it of k.items) {
      if (!k.c.isInteractive(it.e.id)) continue;
      const d = Math.hypot(pos.x - it.x, pos.z - it.z); if (d >= bd) continue;
      if (it.e.type === 'lock' && k.c.state(it.e.id)) continue; // already open: nothing to offer
      best = { k, it }; bd = d;
    }
    return best && { key: `${best.k.id}/${best.it.e.id}`, prompt: best.it.e.prompt ?? 'Use', press: () => this.press(best.k, best.it) };
  }

  press(k, it) {
    const r = k.c.press(it.e.id);
    if (r.open === 'circuit') this.hooks.openCircuit?.({ board: k.c.board(it.e.id), title: it.e.title ?? 'Circuit', done: it.e.doneText ?? 'Power restored.', at: { x: it.x, y: it.y + 1, z: it.z } });
    if (r.msg) this.hooks.toast(r.msg);
    if (!r.ok && it.e.type === 'lock') this.hooks.sound('deny');
    return r;
  }
}
