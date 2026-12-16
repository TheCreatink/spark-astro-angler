// Swappable cameras: first-person, third-person (over the shoulder) and top-down.
import * as THREE from '../../vendor/three.module.js';
import { clamp } from '../core/noise.js';

export const CAMERA_MODES = ['first', 'third', 'top'];

export class CameraRig {
  constructor(camera, settings) {
    this.camera = camera;
    this.s = settings;
    this.bob = 0;
    this.fovBoost = 0;
    this.smoothPos = new THREE.Vector3();
    this.ready = false;
    this._look = new THREE.Vector3();
  }

  get mode() { return this.s.camera.mode; }

  cycle() {
    const i = CAMERA_MODES.indexOf(this.mode);
    this.s.camera.mode = CAMERA_MODES[(i + 1) % CAMERA_MODES.length];
    this.ready = false;
    return this.mode;
  }

  update(dt, player, input, world, avatar) {
    const C = this.s.camera, cam = this.camera, mode = this.mode;
    dt = Math.min(dt, 0.05);

    // Mouse wheel zooms the third-person and top-down cameras
    if (input.wheel) {
      if (mode === 'third') C.thirdDistance = clamp(C.thirdDistance + input.wheel * 0.5, 1.5, 12);
      if (mode === 'top') C.topHeight = clamp(C.topHeight + input.wheel * 2, 8, 80);
    }

    const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    const cp = Math.cos(player.pitch), sp = Math.sin(player.pitch);
    const dir = new THREE.Vector3(-sin * cp, sp, -cos * cp);

    // Field of view widens a little when sprinting
    this.fovBoost += ((player.sprinting ? 9 : 0) - this.fovBoost) * (1 - Math.exp(-6 * dt));
    const fov = C.fov + this.fovBoost;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }

    avatar.visible = mode !== 'first';
    avatar.position.copy(player.pos);
    avatar.rotation.y = player.bodyYaw;

    if (mode === 'first') {
      if (player.onGround && player.speed > 0.5) this.bob += dt * (player.sprinting ? 12 : 8.5);
      const bobY = Math.sin(this.bob) * 0.045 * C.headBob * clamp(player.speed / 6, 0, 1.4);
      const bobX = Math.cos(this.bob * 0.5) * 0.03 * C.headBob * clamp(player.speed / 6, 0, 1.4);
      const eye = player.eye();
      cam.position.set(eye.x + cos * bobX, eye.y + bobY, eye.z - sin * bobX);
      cam.lookAt(cam.position.clone().add(dir));
    } else if (mode === 'third') {
      const pivot = new THREE.Vector3(player.pos.x, player.pos.y + C.thirdHeight + 0.5, player.pos.z);
      const right = new THREE.Vector3(cos, 0, -sin);
      const want = pivot.clone().addScaledVector(dir, -C.thirdDistance).addScaledVector(right, 0.7);
      const floor = world.terrain.heightAt(want.x, want.z) + 0.5;
      if (want.y < floor) want.y = floor;
      if (!this.ready) { this.smoothPos.copy(want); this.ready = true; }
      this.smoothPos.lerp(want, 1 - Math.exp(-18 * dt));
      cam.position.copy(this.smoothPos);
      cam.lookAt(this._look.copy(pivot).addScaledVector(right, 0.5));
    } else {
      const focus = new THREE.Vector3(player.pos.x, player.pos.y + 0.8, player.pos.z);
      const want = new THREE.Vector3(focus.x + sin * C.topHeight * 0.32, focus.y + C.topHeight, focus.z + cos * C.topHeight * 0.32);
      if (!this.ready) { this.smoothPos.copy(want); this.ready = true; }
      this.smoothPos.lerp(want, 1 - Math.exp(-10 * dt));
      cam.position.copy(this.smoothPos);
      cam.lookAt(focus);
    }
  }
}
