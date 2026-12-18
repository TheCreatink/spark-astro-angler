// The Forge Bench stage: a neutral studio with an orbit camera, a scale figure, helpers and a contact-sheet renderer.
import * as THREE from '../../vendor/three.module.js';
import { OrbitControls } from '../../vendor/jsm/controls/OrbitControls.js';
import { resolveColor } from '../forge/forge.js';

export const VIEWS = {
  front: [0, 0.12, 1], back: [0, 0.12, -1], right: [1, 0.12, 0], left: [-1, 0.12, 0], top: [0, 1, 0.0001], iso: [1, 0.75, 1.1],
};
export const SHEET_ORDER = ['front', 'right', 'back', 'left', 'top', 'iso'];

/** A soft sky-over-ground light probe for the studio, baked once. */
function studioEnvironment(renderer, sky, ground) {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { sky: { value: new THREE.Color(sky) }, ground: { value: new THREE.Color(ground) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 sky, ground; varying vec3 vP; void main(){ float h = normalize(vP).y; gl_FragColor = vec4(mix(ground * 0.6, sky, smoothstep(-0.15, 0.4, h)), 1.0); }',
  })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.04).texture;
  pmrem.dispose();
  return tex;
}

export class Stage {
  constructor(canvas, labelsEl, palette, armoury) {
    this.canvas = canvas;
    this.labelsEl = labelsEl;
    this.palette = palette;
    this.armoury = armoury;
    this.sheetMode = false;
    this.caption = '';
    this.opts = { scale: true, grid: true, wire: false, bounds: false, colliders: false, lights: true, turn: false };
    this.bounds = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    this.lightsList = [];
    this.mats = [];

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;

    const s = (this.scene = new THREE.Scene());
    s.background = new THREE.Color('#d9cdbb');
    // Light from a studio sky (the Kiln's image-based light, as in the game), with a little flat fill.
    s.add(new THREE.HemisphereLight('#dbe6f5', '#8f7a62', 0.35));
    s.environment = studioEnvironment(r, '#dbe6f5', '#8f7a62');
    s.environmentIntensity = 0.5;
    const sun = new THREE.DirectionalLight('#ffe2b8', 2.4);
    sun.position.set(7, 11, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { near: 1, far: 60, left: -16, right: 16, top: 16, bottom: -16 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
    s.add(sun);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshStandardMaterial({ color: '#c4b8a3', roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);
    this.grid = new THREE.GridHelper(60, 60, '#8a7d68', '#b3a690');
    this.grid.position.y = 0.003;
    s.add(this.grid);

    this.modelRoot = new THREE.Group();
    this.helpers = new THREE.Group();
    s.add(this.modelRoot, this.helpers);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 500);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 0.3;
    this.controls.autoRotateSpeed = 1.6;

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
    this.clock = new THREE.Clock();
    const loop = () => { requestAnimationFrame(loop); this.frame(); };
    loop();
  }

  resize() {
    const p = this.canvas.parentElement;
    const w = Math.max(1, p.clientWidth), h = Math.max(1, p.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.sheetMode) this.renderSheet();
  }

  setOption(name, value) {
    this.opts[name] = value;
    this.applyOptions();
    if (this.sheetMode) this.renderSheet();
  }

  applyOptions() {
    const o = this.opts;
    this.grid.visible = o.grid;
    this.controls.autoRotate = o.turn;
    for (const m of this.mats) m.wireframe = o.wire;
    for (const h of this.helpers.children) {
      if (h.userData.kind === 'scale') h.visible = o.scale;
      if (h.userData.kind === 'bounds') h.visible = o.bounds;
      if (h.userData.kind === 'colliders') h.visible = o.colliders;
    }
    for (const l of this.lightsList) l.visible = o.lights;
  }

  /** Show a model built by the forge. `refit` moves the camera to frame it. */
  setModel(group, { refit = false } = {}) {
    for (const c of [...this.modelRoot.children]) { this.modelRoot.remove(c); c.traverse((o) => o.geometry?.dispose()); }
    for (const c of [...this.helpers.children]) this.helpers.remove(c);
    this.lightsList.length = 0;
    this.mats.length = 0;

    group.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); this.mats.push(o.material); } });
    this.modelRoot.add(group);
    this.group = group;

    const st = group.userData.stats;
    this.bounds = st && st.parts ? new THREE.Box3(new THREE.Vector3(...st.min), new THREE.Vector3(...st.max)) : new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));

    const bh = new THREE.Box3Helper(this.bounds, '#ff7a2f');
    bh.userData.kind = 'bounds';
    this.helpers.add(bh);

    this.helpers.add(this.makeScaleFigure());

    const rings = new THREE.Group();
    rings.userData.kind = 'colliders';
    for (const c of group.userData.colliders ?? []) {
      const pts = Array.from({ length: 40 }, (_, i) => new THREE.Vector3(c.x + Math.cos((i / 40) * Math.PI * 2) * c.r, 0.04, c.z + Math.sin((i / 40) * Math.PI * 2) * c.r));
      rings.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#e0432a' })));
    }
    this.helpers.add(rings);

    for (const l of group.userData.lights ?? []) {
      const pl = new THREE.PointLight(resolveColor(l.color, this.palette), l.intensity, l.distance, 1.6);
      pl.position.set(...l.pos);
      pl.userData = { base: l.intensity, flicker: l.flicker, seed: Math.random() * 100 };
      this.helpers.add(pl);
      this.lightsList.push(pl);
    }
    this.applyOptions();
    if (refit) this.fit(this.currentView ?? 'iso');
    if (this.sheetMode) this.renderSheet();
  }

  makeScaleFigure() {
    const g = new THREE.Group();
    g.userData.kind = 'scale';
    const b = this.bounds;
    if (this.armoury?.has('wanderer')) {
      const fig = this.armoury.build('wanderer');
      fig.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); } });
      fig.position.set(b.max.x + 1.1, 0, (b.min.z + b.max.z) / 2);
      g.add(fig);
    }
    // Metre ruler: a pole with a tick every metre
    const h = Math.max(1, Math.ceil(b.max.y));
    const mat = new THREE.MeshBasicMaterial({ color: '#4a3524' });
    const rx = b.min.x - 0.6, rz = (b.min.z + b.max.z) / 2;
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.03, h, 0.03), mat);
    pole.position.set(rx, h / 2, rz);
    g.add(pole);
    for (let i = 0; i <= h; i++) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(i % 5 === 0 ? 0.4 : 0.22, 0.02, 0.02), mat);
      tick.position.set(rx, i, rz);
      g.add(tick);
    }
    return g;
  }

  fitSphere() {
    const box = this.bounds.clone();
    if (this.opts.scale) box.expandByPoint(new THREE.Vector3(box.max.x + 1.7, 2.4, box.max.z)).expandByPoint(new THREE.Vector3(box.min.x - 0.8, box.min.y, box.min.z));
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    sphere.radius = Math.max(sphere.radius, 0.4);
    return sphere;
  }

  placeCamera(cam, view, sphere, aspect) {
    const dir = new THREE.Vector3(...VIEWS[view]).normalize();
    const vfov = THREE.MathUtils.degToRad(cam.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const dist = (sphere.radius / Math.sin(Math.min(vfov, hfov) / 2)) * 1.02;
    cam.position.copy(sphere.center).addScaledVector(dir, dist);
    cam.near = Math.max(0.02, dist / 500);
    cam.far = dist * 12 + 100;
    cam.updateProjectionMatrix();
    cam.lookAt(sphere.center);
  }

  fit(view = 'iso') {
    this.currentView = view;
    const sphere = this.fitSphere();
    this.placeCamera(this.camera, view, sphere, this.camera.aspect);
    this.controls.target.copy(sphere.center);
    this.controls.update();
  }

  frame() {
    const t = this.clock.getElapsedTime();
    if (this.sheetMode) return;
    this.controls.update();
    for (const l of this.lightsList) l.intensity = l.userData.base * (1 + Math.sin(t * 9 + l.userData.seed) * l.userData.flicker * 0.5 + Math.sin(t * 17.3 + l.userData.seed) * l.userData.flicker * 0.5);
    this.renderer.render(this.scene, this.camera);
  }

  /** A line of text at the bottom-left of the image, used to make screenshots self-describing. */
  drawCaption() {
    this.labelsEl.querySelector('.caption')?.remove();
    if (!this.caption) return;
    const tag = document.createElement('span');
    tag.className = 'caption';
    tag.textContent = this.caption;
    this.labelsEl.append(tag);
  }

  /** Render front, right, back, left, top and iso views in one image, labelled. */
  renderSheet() {
    const r = this.renderer, w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const cols = 3, rows = 2, tw = Math.floor(w / cols), th = Math.floor(h / rows);
    const sphere = this.fitSphere();
    const cam = new THREE.PerspectiveCamera(this.camera.fov, tw / th, 0.1, 500);
    this.labelsEl.replaceChildren();
    r.setScissorTest(true);
    SHEET_ORDER.forEach((view, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const x = col * tw, y = (rows - 1 - row) * th;
      r.setViewport(x, y, tw, th);
      r.setScissor(x, y, tw, th);
      this.placeCamera(cam, view, sphere, tw / th);
      r.render(this.scene, cam);
      const tag = document.createElement('span');
      tag.textContent = view;
      tag.style.left = x + 8 + 'px';
      tag.style.top = row * th + 8 + 'px';
      this.labelsEl.append(tag);
    });
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    this.drawCaption();
  }
}
