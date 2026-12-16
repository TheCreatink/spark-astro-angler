// Player controller: walk, sprint (stamina), jump, swim, slide off steep slopes, collide with props.
import * as THREE from '../../vendor/three.module.js';
import { clamp } from '../core/noise.js';

export class Player {
  constructor(settings) {
    this.s = settings;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.bodyYaw = 0;
    this.onGround = false;
    this.inWater = false;
    this.sprinting = false;
    this.stamina = settings.player.maxStamina;
    this.sprintLocked = false;
    this.moving = false;
    this.speed = 0;
    this.dashT = 0; this.dashSpeed = 0;
    this.wish = { x: 0, z: -1 };
  }

  respawn(world) {
    this.pos.copy(world.spawn);
    this.vel.set(0, 0, 0);
    this.yaw = world.spawnYaw ?? Math.atan2(-5, -3); // a level says which way to face; the island faces the shrine at spawn + (5, 0, 3)
    this.pitch = -0.05;
    this.stamina = this.s.player.maxStamina;
  }

  // Burst of horizontal speed in the direction you are moving (or looking, if standing still).
  dash(speed, time) {
    if (!this.moving) this.wish = { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
    this.dashSpeed = speed; this.dashT = time;
  }

  eye() { return new THREE.Vector3(this.pos.x, this.pos.y + this.s.player.eyeHeight, this.pos.z); }

  update(dt, input, world, mode) {
    const P = this.s.player;
    dt = Math.min(dt, 0.05);

    // Look
    if (mode === 'top') {
      if (input.isDown('KeyQ')) this.yaw += 1.8 * dt;
      if (input.isDown('KeyR')) this.yaw -= 1.8 * dt;
    } else if (input.locked) {
      const k = 0.0022 * P.mouseSensitivity;
      this.yaw -= input.mouseDX * k;
      this.pitch = clamp(this.pitch - input.mouseDY * k * (P.invertY ? -1 : 1), -1.45, 1.45);
    }

    // Wish direction (camera relative)
    const { x: ax, y: ay } = input.axes();
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = ax * cos - ay * sin, wz = -ax * sin - ay * cos;
    const len = Math.hypot(wx, wz);
    this.moving = len > 0.01;
    if (this.moving) { wx /= len; wz /= len; this.wish = { x: wx, z: wz }; }

    // Water
    const ground = world.terrain.heightAt(this.pos.x, this.pos.z);
    const wl = this.s.world.waterLevel;
    this.inWater = ground < wl - 1.0 && this.pos.y < wl - 0.4;

    // Sprint / stamina
    const wantSprint = input.isDown('ShiftLeft', 'ShiftRight') && this.moving && !this.inWater;
    if (this.stamina <= 0) this.sprintLocked = true;
    if (this.stamina > P.maxStamina * 0.2) this.sprintLocked = false;
    this.sprinting = wantSprint && !this.sprintLocked;
    this.stamina = clamp(this.stamina + (this.sprinting ? -P.sprintDrain : P.staminaRegen) * dt, 0, P.maxStamina);

    const target = this.inWater ? P.swimSpeed : this.sprinting ? P.sprintSpeed : P.walkSpeed;
    const accel = P.acceleration * (this.onGround || this.inWater ? 1 : P.airControl);
    const tx = wx * target * (this.moving ? 1 : 0), tz = wz * target * (this.moving ? 1 : 0);
    const k = 1 - Math.exp(-accel * dt);
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    if (this.dashT > 0) { this.dashT -= dt; this.vel.x = this.wish.x * this.dashSpeed; this.vel.z = this.wish.z * this.dashSpeed; }

    // Jump and gravity
    if (this.inWater) {
      const floatY = wl - 1.15;
      this.vel.y += (floatY - this.pos.y) * 9 * dt;
      this.vel.y *= Math.exp(-6 * dt); // critically damped: floats up and settles without bobbing
    } else {
      if (input.wasPressed('Space') && this.onGround) {
        this.vel.y = Math.sqrt(2 * P.gravity * P.jumpHeight);
        this.onGround = false;
      }
      this.vel.y -= P.gravity * dt;
    }

    // Horizontal move with slope limit, per axis so we slide along walls
    const tryMove = (dx, dz) => {
      const nx = this.pos.x + dx, nz = this.pos.z + dz;
      const h = world.groundAt(nx, nz, this.pos.y);
      if (this.onGround && h - this.pos.y > 0.35 + Math.hypot(dx, dz) * 1.4) return false;
      this.pos.x = nx; this.pos.z = nz;
      return true;
    };
    tryMove(this.vel.x * dt, 0);
    tryMove(0, this.vel.z * dt);

    // Prop collisions: push out of circles
    for (const c of world.nearbyColliders(this.pos.x, this.pos.z)) {
      if (c.off) continue;                                             // a door that is open
      if (c.top !== undefined && this.pos.y >= c.top - 0.1) continue; // above a low obstacle: walk over it
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z, d = Math.hypot(dx, dz), min = c.r + P.radius;
      if (d < min && d > 1e-4) { this.pos.x = c.x + (dx / d) * min; this.pos.z = c.z + (dz / d) * min; }
    }
    const lim = this.s.world.size / 2 - 2, rr = Math.hypot(this.pos.x, this.pos.z);
    if (rr > lim) { this.pos.x *= lim / rr; this.pos.z *= lim / rr; }

    // Vertical move and ground contact
    this.pos.y += this.vel.y * dt;
    const g = world.groundAt(this.pos.x, this.pos.z, this.pos.y);
    if (!this.inWater || this.pos.y < g) {
      if (this.pos.y <= g + 0.001) { this.pos.y = g; if (this.vel.y < 0) this.vel.y = 0; this.onGround = true; }
      else if (this.onGround && this.pos.y - g < 0.35 && this.vel.y <= 0) { this.pos.y = g; this.onGround = true; }
      else this.onGround = false;
    } else this.onGround = false;
    if (this.pos.y < g - 4) this.respawn(world);

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.speed > 0.4) {
      const want = Math.atan2(-this.vel.x, -this.vel.z);
      let d = want - this.bodyYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.bodyYaw += d * (1 - Math.exp(-12 * dt));
    }
  }
}
