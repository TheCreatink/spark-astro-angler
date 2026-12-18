// Imported models: real 3D assets (glTF 2.0, .glb or .gltf) made in Blender or taken from a CC0 pack,
// placed in the armoury beside the hand-written ones. Format: docs/IMPORTED.md.
// The pure parts (reading a file's bounds, the placement transform, the checks) run in Node for tools/validate.mjs.
import * as THREE from '../../vendor/three.module.js';

/** Triangles before an imported model gets a budget note. Imported art is denser than Bench models; still, measure. */
export const IMPORT_BUDGET = 20000;
const isNum = (a) => Number.isFinite(a);

/** Read the JSON part of a .glb (or a .gltf's text). Returns the glTF object. */
export function readGltfJson(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.byteLength >= 20 && dv.getUint32(0, true) === 0x46546c67) { // "glTF"
    const len = dv.getUint32(12, true);
    if (dv.getUint32(16, true) !== 0x4e4f534a) throw new Error('The first chunk of the .glb is not JSON.');
    return JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + len)));
  }
  return JSON.parse(new TextDecoder().decode(u8));
}

/** Bounds (in the file's own units, after its node transforms) and triangle count of the default scene. */
export function gltfInfo(json) {
  const box = new THREE.Box3(), v = new THREE.Vector3();
  let triangles = 0, meshes = 0;
  const local = (n) => {
    if (n.matrix) return new THREE.Matrix4().fromArray(n.matrix);
    return new THREE.Matrix4().compose(new THREE.Vector3(...(n.translation ?? [0, 0, 0])), new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(n.scale ?? [1, 1, 1])));
  };
  const visit = (i, parentM, seen) => {
    if (seen.has(i)) return; seen.add(i);
    const n = json.nodes?.[i]; if (!n) return;
    const M = parentM.clone().multiply(local(n));
    const mesh = n.mesh !== undefined ? json.meshes?.[n.mesh] : null;
    if (mesh) {
      meshes++;
      for (const p of mesh.primitives ?? []) {
        const pos = json.accessors?.[p.attributes?.POSITION];
        if (pos?.min && pos?.max) for (let c = 0; c < 8; c++) box.expandByPoint(v.set(c & 1 ? pos.max[0] : pos.min[0], c & 2 ? pos.max[1] : pos.min[1], c & 4 ? pos.max[2] : pos.min[2]).applyMatrix4(M));
        const mode = p.mode ?? 4, count = p.indices !== undefined ? json.accessors?.[p.indices]?.count : pos?.count;
        if (mode === 4) triangles += Math.floor((count ?? 0) / 3); else if (mode === 5 || mode === 6) triangles += Math.max(0, (count ?? 0) - 2);
      }
    }
    for (const c of n.children ?? []) visit(c, M, seen);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  const seen = new Set();
  for (const r of scene?.nodes ?? []) visit(r, new THREE.Matrix4(), seen);
  return {
    min: box.isEmpty() ? [0, 0, 0] : box.min.toArray(), max: box.isEmpty() ? [0, 0, 0] : box.max.toArray(),
    triangles, meshes,
    required: json.extensionsRequired ?? [],
    images: (json.images ?? []).length,
  };
}

/** Extensions three.js's GLTFLoader reads without extra decoders (Draco, KTX2 and Meshopt need their own and are not vendored). */
export const SUPPORTED_REQUIRED = ['KHR_materials_unlit', 'KHR_texture_transform', 'KHR_mesh_quantization', 'KHR_materials_emissive_strength'];

/**
 * How the file is placed in the model's space: scale, turn about y, then (unless "ground": false) lifted so its
 * lowest point sits on y = 0, and (with "center": true) moved so it is centred on x and z. Returns the matrix and
 * the resulting bounds.
 */
export function importTransform(imp, min, max) {
  const s = isNum(imp?.scale) && imp.scale > 0 ? imp.scale : 1;
  const M = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(imp?.rotY ?? 0)).multiply(new THREE.Matrix4().makeScale(s, s, s));
  const box = new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
  const pts = []; for (let c = 0; c < 8; c++) pts.push(new THREE.Vector3(c & 1 ? max[0] : min[0], c & 2 ? max[1] : min[1], c & 4 ? max[2] : min[2]).applyMatrix4(M));
  box.setFromPoints(pts);
  const shift = new THREE.Vector3();
  if (imp?.ground !== false) shift.y = -box.min.y;
  if (imp?.center) { shift.x = -(box.min.x + box.max.x) / 2; shift.z = -(box.min.z + box.max.z) / 2; }
  if (isVec3(imp?.offset)) shift.add(new THREE.Vector3(...imp.offset));
  box.translate(shift);
  return { matrix: new THREE.Matrix4().makeTranslation(shift.x, shift.y, shift.z).multiply(M), min: box.min.toArray(), max: box.max.toArray() };
}
const isVec3 = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);

/** Checks for the "import" block and its credit. `info` is gltfInfo of the file, or null if it could not be read. */
export function checkImport(def, info, note) {
  const imp = def.import;
  if (typeof imp?.file !== 'string' || !/\.(glb|gltf)$/i.test(imp.file)) note('error', 'import.file', 'Needs "file": the path of a .glb or .gltf, from the repository root (for example "assets/models/lantern.glb").');
  if (imp?.scale !== undefined && !(isNum(imp.scale) && imp.scale > 0)) note('error', 'import.scale', '"scale" must be a number above 0.');
  if (imp?.rotY !== undefined && !isNum(imp.rotY)) note('error', 'import.rotY', '"rotY" must be a number of degrees.');
  if (imp?.offset !== undefined && !isVec3(imp.offset)) note('error', 'import.offset', '"offset" must be [x, y, z] numbers.');
  if (imp?.roughness !== undefined && !(isNum(imp.roughness) && imp.roughness >= 0 && imp.roughness <= 1)) note('error', 'import.roughness', '"roughness" must be a number from 0 to 1.');
  const w = imp?.weather;
  if (w !== undefined) {
    if (!w || typeof w !== 'object') note('error', 'import.weather', '"weather" must be { "dust": "#rrggbb", "amount": 0..1, "fade": 0..1 }.');
    else {
      for (const k of ['amount', 'fade']) if (w[k] !== undefined && !(isNum(w[k]) && w[k] >= 0 && w[k] <= 1)) note('error', 'import.weather', `"${k}" must be a number from 0 to 1.`);
      if (w.dust !== undefined && !/^#[0-9a-f]{6}$/i.test(w.dust)) note('error', 'import.weather', '"dust" must be a hex colour like "#b8a080".');
    }
  }
  const c = def.credit;
  if (!c || typeof c.licence !== 'string' || typeof c.author !== 'string' || typeof c.source !== 'string') note('error', 'credit', 'An imported model needs "credit": { "author", "licence", "source" }. Only use art whose licence allows it (CC0 is simplest).');
  if (Array.isArray(def.parts)) note('error', 'parts', 'A model is either imported or built from "parts", not both.');
  if (!info) return null;
  const bad = info.required.filter((e) => !SUPPORTED_REQUIRED.includes(e));
  if (bad.length) note('error', 'import.file', `The file needs ${bad.join(', ')}, which the kit cannot decode. Export it again without that compression.`);
  if (!info.meshes) note('error', 'import.file', 'The file has no meshes in its default scene.');
  const t = importTransform(imp, info.min, info.max);
  const size = t.max.map((v, i) => v - t.min[i]);
  const tall = Math.max(...size);
  if (tall > 150) note('warn', 'import.scale', `The model is ${tall.toFixed(0)} m across. Files are often in centimetres: try "scale": ${(1 / 100).toString()} or measure it in the Bench.`);
  if (tall < 0.05) note('warn', 'import.scale', `The model is only ${(tall * 100).toFixed(1)} cm across. Check "scale".`);
  const budget = isNum(def.budget) ? def.budget : IMPORT_BUDGET;
  if (info.triangles > budget) note('info', 'model', `${info.triangles} triangles is over this model's budget of ${budget}${def.budget ? '' : ' (set "budget" on the model to change it)'}.`);
  return { triangles: info.triangles, parts: info.meshes, size, min: t.min, max: t.max, groups: 1 };
}

/** Browser only: load the file. Returns its scene as exported, with its bounds and size, for placing copies. */
export async function loadImported(url) {
  const { GLTFLoader } = await import('../../vendor/jsm/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(scene);
  let triangles = 0, parts = 0;
  scene.traverse((o) => { if (o.isMesh) { parts++; const g = o.geometry; triangles += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return { scene, min: b.min.toArray(), max: b.max.toArray(), triangles: Math.round(triangles), parts };
}

/**
 * Weathering, so bright store-bought colours fit a spark's world: `fade` (0 to 1) drains colour toward grey,
 * then `amount` (0 to 1) mixes toward the `dust` colour. Works on 0..255 sRGB values; returns [r, g, b].
 */
export function weatherRGB(r, g, b, w) {
  const fade = clamp01(w?.fade ?? 0.5), amount = clamp01(w?.amount ?? 0.3), d = w?.dustRGB ?? [184, 160, 128];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const mix = (c, i) => { const f = c + (l - c) * fade; return Math.round(f + (d[i] * (l / 200 + 0.35) - f) * amount); };
  return [r, g, b].map(mix).map((v) => Math.max(0, Math.min(255, v)));
}
const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const hexRGB = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h ?? ''); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };

/** Weathered copies of a loaded file's materials, made once per weather setting and shared by every copy. */
function weatheredMaterials(loaded, w, roughness) {
  const key = JSON.stringify([w ?? null, roughness ?? null]);
  loaded.variants ??= new Map();
  if (loaded.variants.has(key)) return loaded.variants.get(key);
  const ww = w ? { ...w, dustRGB: hexRGB(w.dust) ?? undefined } : null;
  const swap = new Map(), textures = new Map();
  const weatherTexture = (tex) => {
    if (!ww || !tex?.image) return tex;
    if (textures.has(tex)) return textures.get(tex);
    const img = tex.image, c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height), a = px.data;
    for (let i = 0; i < a.length; i += 4) { const o = weatherRGB(a[i], a[i + 1], a[i + 2], ww); a[i] = o[0]; a[i + 1] = o[1]; a[i + 2] = o[2]; }
    g.putImageData(px, 0, 0);
    const t = tex.clone(); t.image = c; t.needsUpdate = true;
    textures.set(tex, t);
    return t;
  };
  loaded.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (swap.has(m)) continue;
      const n = m.clone();
      if (ww) {
        n.map = weatherTexture(m.map);
        if (n.color) { const c = weatherRGB(n.color.r * 255, n.color.g * 255, n.color.b * 255, ww); n.color.setRGB(c[0] / 255, c[1] / 255, c[2] / 255); }
      }
      if (Number.isFinite(roughness) && 'roughness' in n) { n.roughness = roughness; n.roughnessMap = null; }
      swap.set(m, n);
    }
  });
  loaded.variants.set(key, swap);
  return swap;
}

/** A placed copy of a loaded file, following the model's "import" block (scale, turn, ground, centre, shadows, weather). */
export function placeImported(loaded, imp) {
  const t = importTransform(imp, loaded.min, loaded.max);
  const copy = loaded.scene.clone(true);
  if (imp?.weather || Number.isFinite(imp?.roughness)) {
    const swap = weatheredMaterials(loaded, imp.weather, imp.roughness);
    copy.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((m) => swap.get(m) ?? m) : (swap.get(o.material) ?? o.material); });
  }
  copy.applyMatrix4(t.matrix);
  copy.traverse((o) => { if (o.isMesh) { o.castShadow = imp?.shadows !== false; o.receiveShadow = true; } });
  const size = t.max.map((v, i) => v - t.min[i]);
  return { object: copy, stats: { triangles: loaded.triangles, parts: loaded.parts, size, min: t.min, max: t.max, groups: 1 } };
}
