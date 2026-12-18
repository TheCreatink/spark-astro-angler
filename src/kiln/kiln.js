// The Kiln: how a frame is fired. It lights the scene from its own sky (image-based light), and on medium and
// high quality runs a post chain: ambient occlusion (high only), bloom, tone mapping and a colour grade.
// Tuning is data (grimoire/settings.json "render", see docs/KILN.md); the rules are in plan.js.
import * as THREE from '../../vendor/three.module.js';
import { EffectComposer } from '../../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../../vendor/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from '../../vendor/jsm/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from '../../vendor/jsm/postprocessing/Pass.js';
import { OutputPass } from '../../vendor/jsm/postprocessing/OutputPass.js';
import { UnrealBloomPass } from '../../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from '../../vendor/jsm/postprocessing/GTAOPass.js';
import { qualityPlan } from './plan.js';

/** The colour grade. It runs last, on display colours, so its numbers mean what they say on screen. */
export const GradeShader = {
  name: 'EmberforgeGrade',
  uniforms: {
    tDiffuse: { value: null }, saturation: { value: 1 }, contrast: { value: 1 }, warmth: { value: 0 }, lift: { value: 0 }, vignette: { value: 0 }, aspect: { value: 1 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float saturation, contrast, warmth, lift, vignette, aspect;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.5) * contrast + 0.5;
      col *= vec3(1.0 + warmth, 1.0 + warmth * 0.25, 1.0 - warmth);
      col += lift * (1.0 - col);
      vec2 d = (vUv - 0.5) * vec2(aspect, 1.0);
      col *= 1.0 - vignette * smoothstep(0.35, 1.05, length(d) * 1.25);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

/** Sun haze: light scattered by the air between the eye and what it sees, brightest looking toward the sun.
 * It reads the depth of the scene, so distance makes things paler and warmer, and the sun glows through the trees. */
export const HazeShader = {
  name: 'EmberforgeHaze',
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, cameraNear: { value: 0.1 }, cameraFar: { value: 700 },
    projInv: { value: new THREE.Matrix4() }, camWorld: { value: new THREE.Matrix4() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color(1, 0.9, 0.7) }, hazeColor: { value: new THREE.Color(0.7, 0.75, 0.8) },
    density: { value: 0.006 }, sunGlow: { value: 1 }, tint: { value: 0.25 },
  },
  vertexShader: GradeShader.vertexShader,
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tDiffuse, tDepth; uniform float cameraNear, cameraFar, density, sunGlow, tint;
    uniform mat4 projInv, camWorld; uniform vec3 sunDir, sunColor, hazeColor;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float d = texture2D(tDepth, vUv).x;
      vec4 v = projInv * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); v /= v.w;
      vec3 dir = normalize((camWorld * vec4(v.xyz, 0.0)).xyz);
      float dist = d >= 1.0 ? cameraFar : length(v.xyz);
      float amount = 1.0 - exp(-dist * density);
      float mu = max(dot(dir, normalize(sunDir)), 0.0);
      float glow = pow(mu, 6.0) * 0.5 + pow(mu, 40.0) * 1.0;
      bool sky = d >= 1.0; // the sky already has its own sun: it only gets a little of the glow, and no haze colour
      vec3 col = mix(c.rgb, hazeColor, sky ? 0.0 : amount * tint);
      col += sunColor * (sky ? glow * 0.2 : 0.04 + glow) * amount * sunGlow;
      gl_FragColor = vec4(col, c.a);
    }`,
};

class HazePass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.material = new THREE.ShaderMaterial({ ...HazeShader, uniforms: THREE.UniformsUtils.clone(HazeShader.uniforms), depthTest: false, depthWrite: false });
    this.uniforms = this.material.uniforms;
    this.quad = new FullScreenQuad(this.material);
  }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.uniforms, cam = this.camera;
    u.tDiffuse.value = readBuffer.texture; u.tDepth.value = readBuffer.depthTexture;
    u.cameraNear.value = cam.near; u.cameraFar.value = cam.far;
    u.projInv.value.copy(cam.projectionMatrixInverse); u.camWorld.value.copy(cam.matrixWorld);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}

export class Kiln {
  /** `render` is the sanitised render block (plan.js renderSettings). It is read live, so the debug panel can edit it. */
  constructor(renderer, scene, camera, render) {
    Object.assign(this, { renderer, scene, camera, render });
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envTarget = null;
    this.width = 1; this.height = 1;
    this.setQuality(render.quality);
  }

  /** Light the scene from a small scene of sky (and ground) seen from the middle. Call again when the sky changes. */
  bake(envScene) {
    const rt = this.pmrem.fromScene(envScene, 0.02, 0.1, 1000);
    this.envTarget?.dispose();
    this.envTarget = rt;
    this.scene.environment = rt.texture;
    this.tune();
  }

  setQuality(q) {
    this.plan = qualityPlan(q, this.render);
    this.build();
    return this.plan;
  }

  build() {
    this.composer?.dispose?.(); this.composer?.renderTarget1.dispose(); this.composer?.renderTarget2.dispose();
    this.composer = this.gtao = this.bloom = this.grade = this.haze = null;
    const p = this.plan, w = this.width, h = this.height;
    if (p.post) {
      const pr = this.renderer.getPixelRatio();
      const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: p.msaa });
      rt.depthTexture = new THREE.DepthTexture(w * pr, h * pr); // the haze reads it (the composer clones it for its second buffer)
      const c = this.composer = new EffectComposer(this.renderer, rt);
      c.addPass(new RenderPass(this.scene, this.camera));
      // Haze first, while the buffer still holds the depth the scene was drawn with.
      if (p.haze) c.addPass(this.haze = new HazePass(this.camera));
      if (p.ao) {
        const g = this.gtao = new GTAOPass(this.scene, this.camera, w, h);
        // The sky, water and anything see-through would cast false shade, so they are hidden from the AO's own pass.
        const hideAll = g.overrideVisibility.bind(g);
        g.overrideVisibility = () => {
          hideAll();
          this.scene.traverse((o) => { if (o.userData.noAO || (o.material && !Array.isArray(o.material) && (o.material.transparent || o.material.isShaderMaterial))) o.visible = false; });
        };
        c.addPass(g);
      }
      if (p.bloom) c.addPass(this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0, 0, 1));
      c.addPass(new OutputPass());
      if (p.grade) c.addPass(this.grade = new ShaderPass(GradeShader));
      c.setSize(w, h);
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.tune();
  }

  /** Push the live render settings into the passes. Cheap: call it whenever a value changes. */
  tune() {
    const r = this.render;
    this.renderer.toneMappingExposure = r.exposure;
    this.scene.environmentIntensity = r.envIntensity;
    if (this.bloom) Object.assign(this.bloom, { strength: r.bloom.strength, radius: r.bloom.radius, threshold: r.bloom.threshold });
    if (this.gtao) {
      this.gtao.blendIntensity = r.ao.intensity;
      this.gtao.updateGtaoMaterial({ radius: r.ao.radius, thickness: r.ao.thickness, distanceFallOff: r.ao.distanceFalloff, scale: 1, samples: 16 });
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 16 });
    }
    if (this.haze) {
      const u = this.haze.uniforms;
      u.density.value = r.haze.density; u.sunGlow.value = r.haze.sunGlow; u.tint.value = r.haze.tint;
    }
    if (this.grade) {
      const u = this.grade.uniforms;
      for (const k of ['saturation', 'contrast', 'warmth', 'lift', 'vignette']) u[k].value = r.grade[k];
      u.aspect.value = this.width / this.height;
    }
  }

  /** Where the sun is and what colour the air is, from the world each frame. */
  setSky(sunDir, sunColor, hazeColor) {
    if (!this.haze) return;
    const u = this.haze.uniforms;
    u.sunDir.value.copy(sunDir); u.sunColor.value.copy(sunColor); u.hazeColor.value.copy(hazeColor);
  }

  setSize(w, h) {
    this.width = w; this.height = h;
    this.composer?.setSize(w, h);
    if (this.grade) this.grade.uniforms.aspect.value = w / h;
  }

  draw() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
