// SKYFALL — the player body: one axis-aligned box with a gravity direction of +Y or -Y, so the
// same collision code walks on tops in normal gravity and on undersides when gravity is flipped.

import { CONFIG } from './config.js';

const P = CONFIG.player;

export class Player {
  constructor(world) {
    this.world = world;
    this.center = { x: 32, y: 30, z: 32 };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = -0.12;
    this.downY = -1;
    this.grounded = false;
    this.flipCooldown = 0;
    this.walkTime = 0;
    this.reset(world.spawn);
  }

  reset(spawn) {
    this.center = { x: spawn.x, y: spawn.y + P.height / 2, z: spawn.z };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = -0.1;
    this.downY = -1;
    this.grounded = false;
    this.flipCooldown = 0;
    this.walkTime = 0;
  }

  /** 1 when the world is upside down (gravity pulls toward +Y), else 0. */
  get inverted() {
    return this.downY > 0;
  }

  eye(out = { x: 0, y: 0, z: 0 }) {
    const up = -this.downY;
    out.x = this.center.x;
    out.y = this.center.y + up * (P.eye - P.height / 2);
    out.z = this.center.z;
    return out;
  }

  look(dx, dy) {
    const sign = this.inverted ? -1 : 1;
    this.yaw -= dx * P.sensitivity * sign;
    this.pitch -= dy * P.sensitivity * sign;
    const lim = P.maxPitch;
    if (this.pitch > lim) this.pitch = lim;
    if (this.pitch < -lim) this.pitch = -lim;
  }

  flip() {
    if (this.flipCooldown > 0) return false;
    this.downY = -this.downY;
    this.velocity.y = 0;
    this.grounded = false;
    this.flipCooldown = P.flipCooldown;
    return true;
  }

  /** World-space direction the camera is looking, from yaw and pitch. */
  forward(out = { x: 0, y: 0, z: 0 }) {
    const cp = Math.cos(this.pitch);
    out.x = -Math.sin(this.yaw) * cp;
    out.y = Math.sin(this.pitch);
    out.z = -Math.cos(this.yaw) * cp;
    return out;
  }

  /**
   * One fixed simulation step. `controls` is { forward, strafe, jump }; returns the events the
   * rest of the game reacts to (pads stepped on, landings).
   */
  step(dt, controls, world) {
    if (this.flipCooldown > 0) this.flipCooldown -= dt;

    let f = controls.forward;
    let s = controls.strafe;
    if (this.inverted) s = -s;
    const len = Math.hypot(f, s);
    if (len > 1) {
      f /= len;
      s /= len;
    }
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const wishX = -sin * f + cos * s;
    const wishZ = -cos * f - sin * s;

    const accel = (this.grounded ? P.accel : P.airAccel) * dt;
    this.velocity.x += (wishX * P.walk - this.velocity.x) * Math.min(1, accel);
    this.velocity.z += (wishZ * P.walk - this.velocity.z) * Math.min(1, accel);

    this.velocity.y += this.downY * P.gravity * dt;
    const fall = this.velocity.y * this.downY;
    if (fall > P.terminal) this.velocity.y = P.terminal * this.downY;

    if (controls.jump && this.grounded) {
      this.velocity.y = -this.downY * P.jump;
      this.grounded = false;
    }

    this.grounded = false;
    this.moveAxis(world, 'x', this.velocity.x * dt);
    this.moveAxis(world, 'z', this.velocity.z * dt);
    this.moveAxis(world, 'y', this.velocity.y * dt);

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.walkTime += dt * speed;

    return { pad: this.padUnderFoot(world), speed, grounded: this.grounded };
  }

  moveAxis(world, axis, amount) {
    if (amount === 0) return;
    const c = this.center;
    const hw = P.width / 2;
    const hh = P.height / 2;
    c[axis] += amount;
    const half = axis === 'y' ? hh : hw;
    let push = 0;
    const bx0 = Math.floor(c.x - hw + 1e-5);
    const bx1 = Math.floor(c.x + hw - 1e-5);
    const by0 = Math.floor(c.y - hh + 1e-5);
    const by1 = Math.floor(c.y + hh - 1e-5);
    const bz0 = Math.floor(c.z - hw + 1e-5);
    const bz1 = Math.floor(c.z + hw - 1e-5);
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        for (let bz = bz0; bz <= bz1; bz++) {
          if (!world.isSolid(bx, by, bz)) continue;
          const blockMin = axis === 'x' ? bx : axis === 'y' ? by : bz;
          const blockMax = blockMin + 1;
          if (amount > 0) {
            const correction = blockMin - (c[axis] + half);
            if (correction < push) push = correction;
          } else {
            const correction = blockMax - (c[axis] - half);
            if (correction > push) push = correction;
          }
        }
      }
    }
    if (push !== 0 || this.overlapping(world)) {
      c[axis] += push;
      this.velocity[axis] = 0;
      if (axis === 'y' && Math.sign(amount) === Math.sign(this.downY)) this.grounded = true;
    }
  }

  overlapping(world) {
    const c = this.center;
    const hw = P.width / 2;
    const hh = P.height / 2;
    const bx0 = Math.floor(c.x - hw + 1e-5);
    const bx1 = Math.floor(c.x + hw - 1e-5);
    const by0 = Math.floor(c.y - hh + 1e-5);
    const by1 = Math.floor(c.y + hh - 1e-5);
    const bz0 = Math.floor(c.z - hw + 1e-5);
    const bz1 = Math.floor(c.z + hw - 1e-5);
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        for (let bz = bz0; bz <= bz1; bz++) if (world.isSolid(bx, by, bz)) return true;
      }
    }
    return false;
  }

  /** The block the feet rest on in the current gravity, tested at the body's four corners. */
  padUnderFoot(world) {
    const c = this.center;
    const y = this.downY < 0 ? Math.floor(c.y - P.height / 2 - 0.08) : Math.floor(c.y + P.height / 2 + 0.08);
    const hw = P.width / 2 - 0.05;
    const id = world.get(Math.floor(c.x - hw), y, Math.floor(c.z - hw));
    if (world.get(Math.floor(c.x + hw), y, Math.floor(c.z - hw)) !== id) return null;
    if (world.get(Math.floor(c.x - hw), y, Math.floor(c.z + hw)) !== id) return null;
    if (world.get(Math.floor(c.x + hw), y, Math.floor(c.z + hw)) !== id) return null;
    return { id, x: Math.floor(c.x), y, z: Math.floor(c.z) };
  }

  /** True when a block would be placed inside the body, which is not allowed. */
  intersectsBlock(x, y, z) {
    const c = this.center;
    const hw = P.width / 2;
    const hh = P.height / 2;
    return (
      c.x + hw > x && c.x - hw < x + 1 &&
      c.y + hh > y && c.y - hh < y + 1 &&
      c.z + hw > z && c.z - hw < z + 1
    );
  }
}
