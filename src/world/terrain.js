// Procedural island terrain. Height is an analytic function, so collision never depends on mesh detail.
import { groundKind } from './ground.js';
import * as THREE from '../../vendor/three.module.js';
import { makeNoise2D, fbm, mulberry32, smoothstep, clamp } from '../core/noise.js';
import { assignUV } from '../forge/smith.js';
import { levelHeight, levelPaint } from './level.js';

export class Terrain {
  /** `lib` (optional, from the armoury) supplies the textured ground-* materials. Without it the ground is plain vertex colour. */
  constructor(world, palette, lib, level = null) {
    this.lib = lib;
    this.level = level?.terrain ? level.terrain : null; // a hand-laid level's ground (see level.js); null = the procedural island
    this.world = world;
    this.palette = palette;
    this.noise = makeNoise2D(world.seed);
    this.half = world.size / 2;
    this.group = new THREE.Group();
    this.zones = []; // level ground for buildings; add them before build()
  }

  /** Blend the ground toward height h inside radius r, easing back to natural terrain over `fall` more units. */
  addFlatZone(x, z, r, fall, h) { this.zones.push({ x, z, r, fall, h }); }

  /** Terrain height in world units at (x, z). */
  heightAt(x, z) {
    if (this.level) return levelHeight(this.level, this.noise, x, z);
    const { heightScale } = this.world;
    const n = this.noise;
    const d = Math.hypot(x, z) / this.half;
    const mask = 1 - smoothstep(0.45, 0.98, d);
    const rolling = fbm(n, x * 0.011, z * 0.011, 5) * 0.5 + 0.5;
    const ridge = 1 - Math.abs(fbm(n, x * 0.016 + 41.7, z * 0.016 - 17.3, 4));
    const peaks = ridge * ridge * smoothstep(0.35, 0.8, rolling);
    const land = rolling * 0.42 + peaks * 0.7;
    const h = (land * mask - 0.1 * (1 - mask)) * heightScale + 1.2 * mask;
    let out = h - (1 - mask) * 2.5;
    for (const zn of this.zones) {
      const d2 = Math.hypot(x - zn.x, z - zn.z);
      if (d2 < zn.r + zn.fall) out += (zn.h - out) * (1 - smoothstep(zn.r, zn.r + zn.fall, d2));
    }
    return out;
  }

  normalAt(x, z, e = 0.6) {
    const hx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return new THREE.Vector3(-hx, 2 * e, -hz).normalize();
  }

  /** Colour and ground kind ('sand', 'rock', 'snow' or 'grass') for one triangle. */
  faceColor(cx, cz, h, up, rand) {
    const P = this.palette, wl = this.world.waterLevel, hs = this.world.heightScale;
    const c = new THREE.Color();
    const paint = this.level ? levelPaint(this.level, cx, cz) : null;
    let kind = paint?.kind ?? groundKind(h, up, wl, hs);
    if (this.level && up < 0.75 && this.level.cliff !== false) kind = 'rock'; // a seawall or cliff face reads as rock whatever is painted on top
    if (paint?.color && kind === paint.kind) c.set(this.palette[paint.color] ?? paint.color);
    else if (kind === 'sand') c.set(P.sand);
    else if (kind === 'rock') c.set(P.rock);
    else if (kind === 'snow') c.set(P.snow);
    else {
      c.set(P.grassLow).lerp(new THREE.Color(P.grassHigh), clamp((h - wl) / (hs * 0.55), 0, 1));
    }
    if (h < wl - 0.2) c.lerp(new THREE.Color(P.water), 0.5).multiplyScalar(0.7);
    const v = 0.9 + rand() * 0.2;
    return { color: c.multiplyScalar(v), kind };
  }

  build() {
    const { size, resolution, waterLevel } = this.world;
    const rand = mulberry32(this.world.seed + 99);
    const n = resolution, step = size / n;
    const H = new Float32Array((n + 1) * (n + 1));
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) H[j * (n + 1) + i] = this.heightAt(-this.half + i * step, -this.half + j * step);

    // Triangles are sorted by ground kind so each kind can have its own texture (one mesh per kind).
    const groups = { grass: { pos: [], col: [] }, sand: { pos: [], col: [] }, rock: { pos: [], col: [] }, snow: { pos: [], col: [] } };
    const b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
    const push = (p1, p2, p3) => {
      b.subVectors(p2, p1); c.subVectors(p3, p1); nn.crossVectors(b, c).normalize();
      const cx = (p1.x + p2.x + p3.x) / 3, cz = (p1.z + p2.z + p3.z) / 3, ch = (p1.y + p2.y + p3.y) / 3;
      const { color, kind } = this.faceColor(cx, cz, ch, nn.y, rand), g = groups[kind];
      for (const p of [p1, p2, p3]) { g.pos.push(p.x, p.y, p.z); g.col.push(color.r, color.g, color.b); }
    };
    const v = (i, j) => new THREE.Vector3(-this.half + i * step, H[j * (n + 1) + i], -this.half + j * step);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const p00 = v(i, j), p10 = v(i + 1, j), p01 = v(i, j + 1), p11 = v(i + 1, j + 1);
        if ((i + j) % 2 === 0) { push(p00, p01, p10); push(p10, p01, p11); }
        else { push(p00, p01, p11); push(p00, p11, p10); }
      }
    const plain = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
    this.meshes = [];
    for (const [kind, g] of Object.entries(groups)) {
      if (!g.pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.pos), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.col), 3));
      const tex = this.lib?.defs?.[`ground-${kind}`];
      // Texture coordinates in world metres, projected along each face's dominant axis, so cliffs are not smeared.
      if (tex) assignUV(geo, [1, 1, 1], tex.tile ?? [4, 4], [0, 0], false);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, tex ? this.lib.material(`ground-${kind}`) : plain);
      mesh.name = `ground ${kind}`;
      mesh.receiveShadow = true;
      mesh.userData.sharedMaterial = !!tex;
      this.group.add(mesh);
      this.meshes.push(mesh);
    }

    const water = new THREE.Mesh(
      new THREE.CircleGeometry(size * 2.2, 48),
      // Low roughness: the water mirrors the Kiln's sky light, brighter at grazing angles.
      new THREE.MeshStandardMaterial({ color: this.palette.water, transparent: true, opacity: 0.82, flatShading: true, roughness: 0.12, metalness: 0 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = waterLevel;
    water.receiveShadow = true;
    this.water = water;
    this.group.add(water);
  }

  /** Scatter spawn points that satisfy a filter, using a jittered grid. */
  /** Ground kind at a point, from the same rule the mesh colours use. */
  kindAt(x, z) { const p = this.level ? levelPaint(this.level, x, z) : null; return p?.kind ?? groundKind(this.heightAt(x, z), this.normalAt(x, z).y, this.world.waterLevel, this.world.heightScale); }

  scatter(count, rand, accept, margin = 4) {
    const out = [];
    let tries = 0;
    while (out.length < count && tries < count * 30) {
      tries++;
      const x = (rand() * 2 - 1) * (this.half - margin), z = (rand() * 2 - 1) * (this.half - margin);
      const h = this.heightAt(x, z);
      if (accept(x, z, h, this.normalAt(x, z).y)) out.push({ x, z, y: h });
    }
    return out;
  }

  dispose() {
    this.group.traverse((o) => { o.geometry?.dispose(); if (!o.userData.sharedMaterial) o.material?.dispose?.(); });
  }
}
