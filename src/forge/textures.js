// Procedural textures, painted into a canvas from a few numbers in grimoire/materials.json.
// Every texture tiles seamlessly and is close to white with darker detail, because the part's colour
// is multiplied on top of it. Same spec and seed always paint the same picture.
import { mulberry32 } from '../core/noise.js';

/** Tileable value noise: `freq` lattice cells across the tile, wrapping at the edges. Returns a function (u, v in 0..1) -> 0..1. */
function tileNoise(freq, rand, freqY = freq) {
  const grid = Float32Array.from({ length: freq * freqY }, () => rand());
  const fade = (t) => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = (((u * freq) % freq) + freq) % freq, y = (((v * freqY) % freqY) + freqY) % freqY;
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = (x0 + 1) % freq, y1 = (y0 + 1) % freqY, fx = fade(x - x0), fy = fade(y - y0);
    const a = grid[y0 * freq + x0], b = grid[y0 * freq + x1], c = grid[y1 * freq + x0], d = grid[y1 * freq + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/** Several octaves of tileable noise, normalised to 0..1. */
function fbm(rand, base = 4, octaves = 3, baseY = base) {
  const layers = Array.from({ length: octaves }, (_, i) => tileNoise(base * 2 ** i, rand, baseY * 2 ** i));
  return (u, v) => { let s = 0, t = 0; layers.forEach((n, i) => { const w = 0.5 ** i; s += n(u, v) * w; t += w; }); return s / t; };
}

const grey = (v) => { const g = Math.max(0, Math.min(255, Math.round(v * 255))); return `rgb(${g},${g},${g})`; };

const painters = {
  /** Soft mottled plaster or daub. */
  plaster(ctx, n, spec, rand) {
    const f = fbm(rand, spec.scale ?? 4, 3), g = fbm(rand, 16, 2), c = spec.contrast ?? 0.16;
    return per(ctx, n, (u, v) => 0.93 - c * (f(u, v) - 0.3) - 0.5 * c * Math.max(0, g(u, v) - 0.62) * 2);
  },
  /** Vertical (or horizontal) boards with grain, gaps and nails. */
  planks(ctx, n, spec, rand) {
    const boards = spec.boards ?? 5, grain = fbm(rand, 8, 2, 2), fine = tileNoise(64, rand, 8), horiz = spec.dir === 'u';
    const tone = Array.from({ length: boards }, () => 0.8 + rand() * 0.18), joint = Array.from({ length: boards }, () => 0.15 + rand() * 0.7);
    per(ctx, n, (u0, v0) => {
      const u = horiz ? v0 : u0, v = horiz ? u0 : v0; // u across the boards, v along them
      const b = Math.min(boards - 1, Math.floor(u * boards)), local = u * boards - b;
      let val = tone[b] - 0.07 * grain(u, v) + 0.025 * Math.sin((local * 9 + grain(u * 3, v) * 7) * Math.PI) - 0.05 * fine(u, v);
      if (local < 0.045 || local > 0.955) val = 0.42;
      if (Math.abs(v - joint[b]) < 0.012) val = 0.5;
      return val;
    });
    if (spec.nails !== false) {
      ctx.fillStyle = grey(0.35);
      for (let b = 0; b < boards; b++) for (const v of [0.07, 0.93]) { const x = (b + 0.5) / boards, y = v; const [px, py] = horiz ? [y, x] : [x, y]; ctx.fillRect(px * n - 1.5, py * n - 1.5, 3, 3); }
    }
  },
  /** Long fibres, for beams and logs. */
  grain(ctx, n, spec, rand) {
    const a = fbm(rand, 2, 2, 12), fine = tileNoise(2, rand, 48), horiz = spec.dir !== 'v';
    per(ctx, n, (u0, v0) => { const u = horiz ? u0 : v0, v = horiz ? v0 : u0; return 0.88 - 0.08 * (a(u, v) - 0.4) - 0.07 * fine(u, v) + 0.03 * Math.sin((v * 14 + a(u, v) * 6) * Math.PI); });
  },
  /** Irregular stone blocks with mortar. */
  stone(ctx, n, spec, rand) {
    const rows = spec.rows ?? 4, mortar = Math.max(2, Math.round(n * (spec.mortar ?? 0.03)));
    ctx.fillStyle = grey(0.5); ctx.fillRect(0, 0, n, n);
    for (let r = 0; r < rows; r++) {
      const y0 = Math.round((r / rows) * n), y1 = Math.round(((r + 1) / rows) * n), count = spec.cols ?? 3;
      let widths = Array.from({ length: count }, () => 0.6 + rand() * 0.8); const sum = widths.reduce((p, q) => p + q, 0); widths = widths.map((w) => (w / sum) * n);
      let x = rand() * n * 0.3;
      for (let i = 0; i < count; i++) {
        const w = widths[i], tone = 0.7 + rand() * 0.25;
        for (const dx of [-n, 0, n]) {
          ctx.fillStyle = grey(tone); ctx.fillRect(x + dx + mortar / 2, y0 + mortar / 2, w - mortar, y1 - y0 - mortar);
          ctx.fillStyle = grey(Math.min(1, tone + 0.08)); ctx.fillRect(x + dx + mortar / 2, y0 + mortar / 2, w - mortar, 2); // lit top edge
          ctx.fillStyle = grey(tone - 0.14); ctx.fillRect(x + dx + mortar / 2, y1 - mortar / 2 - 2, w - mortar, 2); // shaded bottom edge
        }
        x += w;
      }
    }
    const f = fbm(rand, 8, 3); shade(ctx, n, (u, v) => 1 + (f(u, v) - 0.5) * (spec.contrast ?? 0.28));
  },
  /** Overlapping rounded shingles or tiles. */
  shingle(ctx, n, spec, rand) {
    const rows = spec.rows ?? 5, cols = spec.cols ?? 4, h = n / rows, w = n / cols;
    ctx.fillStyle = grey(0.4); ctx.fillRect(0, 0, n, n);
    for (let r = rows - 1; r >= 0; r--) for (let c = -1; c <= cols; c++) {
      const x = c * w + (r % 2 ? w / 2 : 0), top = r * h, tone = 0.72 + rand() * 0.26;
      for (const dx of [-n, 0, n]) {
        const g = ctx.createLinearGradient(0, top, 0, top + h * 1.15);
        g.addColorStop(0, grey(tone + 0.06)); g.addColorStop(1, grey(tone - 0.12));
        ctx.fillStyle = g; ctx.beginPath();
        ctx.moveTo(x + dx + 1, top - h * 0.5); ctx.lineTo(x + dx + w - 1, top - h * 0.5); ctx.lineTo(x + dx + w - 1, top + h * 0.75);
        ctx.quadraticCurveTo(x + dx + w / 2, top + h * 1.2, x + dx + 1, top + h * 0.75); ctx.closePath(); ctx.fill();
      }
    }
    const f = fbm(rand, 8, 2); shade(ctx, n, (u, v) => 1 + (f(u, v) - 0.5) * (spec.contrast ?? 0.18));
  },
  /** Blotchy growth: moss, lichen, mould. */
  moss(ctx, n, spec, rand) {
    const f = fbm(rand, 5, 4), s = tileNoise(40, rand);
    per(ctx, n, (u, v) => 0.95 - 0.38 * Math.max(0, f(u, v) - 0.4) * 2 - 0.12 * s(u, v));
  },
  /** Brushed or rusty metal with scratches. */
  metal(ctx, n, spec, rand) {
    const streak = tileNoise(3, rand, 64), patch = fbm(rand, 4, 3), horiz = spec.dir !== 'v';
    per(ctx, n, (u0, v0) => { const u = horiz ? u0 : v0, v = horiz ? v0 : u0; return 0.9 - 0.1 * streak(u, v) - 0.22 * Math.max(0, patch(u, v) - 0.55) * 2; });
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
    for (let i = 0; i < (spec.scratches ?? 14); i++) { const y = rand() * n, x = rand() * n, l = 6 + rand() * 24; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + l, y + (rand() - 0.5) * 3); ctx.stroke(); }
  },
  /** Furrowed bark, running up the trunk (v). */
  bark(ctx, n, spec, rand) {
    const furrow = tileNoise(spec.furrows ?? 10, rand, 3), fine = tileNoise(24, rand, 12), blotch = fbm(rand, 3, 2);
    per(ctx, n, (u, v) => { const f = furrow(u, v); return 0.38 + 0.6 * Math.min(1, f * 1.5) - 0.12 * fine(u, v) - 0.12 * Math.max(0, blotch(u, v) - 0.5); });
  },
  /** Pale papery bark with dark horizontal marks. */
  birch(ctx, n, spec, rand) {
    const f = fbm(rand, 4, 2);
    per(ctx, n, (u, v) => 0.97 - 0.1 * f(u, v));
    for (let i = 0; i < (spec.marks ?? 34); i++) {
      const x = rand() * n, y = rand() * n, w = 8 + rand() * 34, h = 2 + rand() * 3;
      ctx.fillStyle = grey(0.18 + rand() * 0.3);
      for (const dx of [-n, 0, n]) ctx.fillRect(x + dx, y, w, h);
    }
  },
  /** Blotchy clumps of leaves with lighter and darker flecks. */
  foliage(ctx, n, spec, rand) {
    const f = fbm(rand, 5, 3), c = spec.contrast ?? 0.42;
    per(ctx, n, (u, v) => 0.98 - c * Math.max(0, f(u, v) - 0.42) * 2);
    for (let i = 0; i < (spec.flecks ?? 150); i++) {
      const x = rand() * n, y = rand() * n, r = 2 + rand() * 3, a = rand() * Math.PI, light = rand() > 0.45;
      ctx.fillStyle = grey(light ? 1 : 0.52 + rand() * 0.15);
      for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { ctx.beginPath(); ctx.ellipse(x + dx, y + dy, r, r * 0.55, a, 0, Math.PI * 2); ctx.fill(); }
    }
  },
  /** Short crossing strokes, for pine needles. */
  needles(ctx, n, spec, rand) {
    ctx.fillStyle = grey(0.78); ctx.fillRect(0, 0, n, n);
    ctx.lineWidth = 1.5;
    for (let i = 0; i < (spec.strokes ?? 520); i++) {
      const x = rand() * n, y = rand() * n, len = 5 + rand() * 7, a = Math.PI / 2 + (rand() - 0.5) * 1.6;
      ctx.strokeStyle = grey(0.5 + rand() * 0.5);
      for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { ctx.beginPath(); ctx.moveTo(x + dx, y + dy); ctx.lineTo(x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len); ctx.stroke(); }
    }
  },
  /** Meadow: soft patches with short blade flecks. Meant for ground, so it stays calm. */
  grass(ctx, n, spec, rand) {
    const k = n / 128, f = fbm(rand, 4, 3), g = fbm(rand, 12, 2), c = spec.contrast ?? 0.16;
    per(ctx, n, (u, v) => 0.97 - c * Math.max(0, f(u, v) - 0.35) - 0.07 * g(u, v));
    ctx.lineWidth = Math.max(1, 1.1 * k);
    for (let i = 0; i < (spec.blades ?? 700) * k * k; i++) {
      const x = rand() * n, y = rand() * n, len = (2.5 + rand() * 4) * k, lean = (rand() - 0.5) * 0.9, dark = rand() > 0.4;
      ctx.strokeStyle = grey(dark ? 0.78 + rand() * 0.12 : 1);
      for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { ctx.beginPath(); ctx.moveTo(x + dx, y + dy); ctx.lineTo(x + dx + lean * len, y + dy - len); ctx.stroke(); }
    }
  },
  /** Fine sand with wind ripples. */
  sand(ctx, n, spec, rand) {
    const f = fbm(rand, 4, 3), fine = tileNoise(48, rand), warp = fbm(rand, 3, 2);
    per(ctx, n, (u, v) => 0.95 - 0.07 * fine(u, v) - 0.08 * f(u, v) + 0.04 * Math.sin((v * 9 + warp(u, v) * 5) * Math.PI * 2) * 0.5);
  },
  /** Layered rock: horizontal strata, cracks and speckle. */
  rockface(ctx, n, spec, rand) {
    const bands = spec.bands ?? 9, strata = tileNoise(3, rand, bands), f = fbm(rand, 5, 3), speck = tileNoise(64, rand);
    per(ctx, n, (u, v) => { const b = strata(u, v); return 0.72 + 0.28 * (Math.floor(b * 4) / 4) - 0.1 * f(u, v) - 0.1 * speck(u, v); });
    const k = n / 128;
    ctx.strokeStyle = grey(0.4); ctx.lineWidth = Math.max(1, 1.1 * k);
    for (let i = 0; i < (spec.cracks ?? 7); i++) {
      let x = rand() * n, y = rand() * n; ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) { x += (rand() - 0.5) * 18 * k; y += (6 + rand() * 12) * k; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.strokeStyle = grey(0.85); ctx.lineWidth = Math.max(1, k);
    for (let i = 0; i < 12; i++) { const y = rand() * n, x = rand() * n; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (10 + rand() * 22) * k, y); ctx.stroke(); }
  },
  /** Packed snow, barely textured. */
  snow(ctx, n, spec, rand) {
    const f = fbm(rand, 5, 3);
    per(ctx, n, (u, v) => 0.99 - 0.07 * f(u, v));
  },
  /** Plain fine noise, for anything that just needs some life. */
  noise(ctx, n, spec, rand) {
    const f = fbm(rand, spec.scale ?? 6, 3), c = spec.contrast ?? 0.2;
    per(ctx, n, (u, v) => 0.95 - c * f(u, v));
  },
};

/** Paint every pixel from a function of (u, v). */
function per(ctx, n, fn) {
  const img = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const g = Math.max(0, Math.min(255, Math.round(fn(x / n, y / n) * 255))), o = (y * n + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = g; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
/** Multiply what is already painted by a function of (u, v). */
function shade(ctx, n, fn) {
  const img = ctx.getImageData(0, 0, n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const f = fn(x / n, y / n), o = (y * n + x) * 4;
    for (let k = 0; k < 3; k++) img.data[o + k] = Math.max(0, Math.min(255, img.data[o + k] * f));
  }
  ctx.putImageData(img, 0, 0);
}

export const TEXTURE_TYPES = Object.keys(painters);

/** Paint a material's texture. `spec`: { type, size, seed, ...type options }. Needs a browser canvas. */
export function makeTexture(THREE, spec, name = '') {
  const n = spec.size ?? 128, canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  (painters[spec.type] ?? painters.noise)(ctx, n, spec, mulberry32(spec.seed ?? 1));
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (spec.pixel) { tex.magFilter = THREE.NearestFilter; } // chunky hand-painted pixels instead of smooth blur
  tex.name = name;
  return tex;
}
