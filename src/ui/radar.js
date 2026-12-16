// The radar scope (top right) drawn on a small canvas. The rules are in src/radar/radar.js.
const SIZE = 132;
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class RadarScope {
  constructor(root) {
    this.el = document.createElement('div'); this.el.id = 'radar'; this.el.hidden = true;
    this.canvas = document.createElement('canvas'); this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = SIZE * this.dpr; this.canvas.style.width = this.canvas.style.height = `${SIZE}px`;
    this.read = document.createElement('div'); this.read.className = 'rd-read';
    this.el.append(this.canvas, this.read); root.appendChild(this.el);
    this.ctx = this.canvas.getContext('2d'); this.text = '';
  }
  /** `r` is the result of radar(). `t` is the time in seconds (drives the sweep). */
  render(r, t) {
    if (!r || !r.on) { this.el.hidden = true; return; }
    this.el.hidden = false;
    const c = this.ctx, d = this.dpr, R = SIZE / 2 - 3;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, SIZE, SIZE); c.translate(SIZE / 2, SIZE / 2);
    c.fillStyle = 'rgba(8, 26, 28, 0.78)'; c.beginPath(); c.arc(0, 0, R, 0, 7); c.fill();
    c.strokeStyle = 'rgba(77, 245, 225, 0.28)'; c.lineWidth = 1;
    for (const f of [1, 0.66, 0.33]) { c.beginPath(); c.arc(0, 0, R * f, 0, 7); c.stroke(); }
    c.beginPath(); c.moveTo(-R, 0); c.lineTo(R, 0); c.moveTo(0, -R); c.lineTo(0, R); c.stroke();
    if (!reduced) { // the sweep
      const a = (t * 1.6) % (Math.PI * 2), g = c.createConicGradient(a - Math.PI / 2 - 0.9, 0, 0);
      g.addColorStop(0, 'rgba(77, 245, 225, 0)'); g.addColorStop(0.14, 'rgba(77, 245, 225, 0.22)'); g.addColorStop(0.15, 'rgba(77, 245, 225, 0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, 7); c.fill();
    }
    for (const b of r.blips) {
      const x = b.nx * R * (b.edge ? 1 : 0.96), y = b.ny * R * (b.edge ? 1 : 0.96);
      c.fillStyle = b.edge ? 'rgba(255, 190, 90, 0.55)' : '#ffbe5a';
      c.save(); c.translate(x, y);
      if (b.edge) { c.rotate(Math.atan2(b.ny, b.nx) + Math.PI / 2); c.beginPath(); c.moveTo(0, -5); c.lineTo(4.5, 3); c.lineTo(-4.5, 3); c.closePath(); }
      else { c.rotate(Math.PI / 4); c.beginPath(); c.rect(-3.5, -3.5, 7, 7); }
      c.fill(); c.restore();
    }
    c.fillStyle = '#bff7ee'; c.beginPath(); c.moveTo(0, -6); c.lineTo(4.5, 5); c.lineTo(0, 2.5); c.lineTo(-4.5, 5); c.closePath(); c.fill(); // you, facing up
    const n = r.blips[0], text = n ? `${n.label}  ${Math.round(n.dist)} m` : 'NO SIGNAL';
    if (text !== this.text) { this.text = text; this.read.textContent = text; }
  }
}
