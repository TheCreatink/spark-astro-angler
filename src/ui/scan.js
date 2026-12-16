// Scan overlay: labels floating over pickups and landmarks while the scan ability is active.
import * as THREE from '../../vendor/three.module.js';

export class ScanLayer {
  constructor(root) { this.el = document.createElement('div'); this.el.id = 'scan'; root.appendChild(this.el); this.pool = []; this.v = new THREE.Vector3(); }
  label(i) {
    if (!this.pool[i]) { const s = document.createElement('span'); this.el.appendChild(s); this.pool[i] = s; }
    return this.pool[i];
  }
  update(game, world, camera, player) {
    const sc = game.scan;
    if (!sc) { if (this.el.childElementCount && this.shown) { this.pool.forEach((s) => (s.hidden = true)); this.shown = false; } return; }
    this.shown = true;
    let i = 0;
    const put = (pos, text, cls) => {
      const d = pos.distanceTo(player.pos);
      if (d > sc.radius) return;
      this.v.copy(pos).project(camera);
      if (this.v.z > 1) return;
      const s = this.label(i++);
      s.hidden = false; s.className = cls;
      s.textContent = `${text}  ${Math.round(d)} m`;
      s.style.left = `${(this.v.x * 0.5 + 0.5) * 100}%`; s.style.top = `${(-this.v.y * 0.5 + 0.5) * 100}%`;
      s.style.opacity = Math.min(1, sc.left / 1.2);
    };
    for (const p of world.pickups) if (!game.flags[p.flag]) put(p.pos, game.items[p.item]?.name ?? p.item, p.special ? 'key' : 'pick');
    for (const poi of world.pois) put(poi.pos, poi.name, 'poi');
    for (let k = i; k < this.pool.length; k++) this.pool[k].hidden = true;
  }
}
