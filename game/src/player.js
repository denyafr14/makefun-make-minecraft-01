// SKYFALL — the player.
//
// The body is a single axis-aligned box whose "down" is a signed Y direction. Walking,
// jumping, step-ups and collision never ask which island they are on: `downY` is -1 on the
// ground island and +1 on the inverted sky island, and the same code runs either way.

import { CONFIG, AIR } from './config.js';

const P = CONFIG.player;
const HALF_W = P.width / 2;
const HALF_H = P.height / 2;
// Keeps a box resting exactly on a face from counting that face as an overlap.
const EPS = 1e-5;
const SKIN = 0.02;

export class Player {
  constructor(world) {
    this.world = world;
    this.center = { x: 0, y: 0, z: 0 };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = 0;
    this.downY = -1;
    this.grounded = false;
    this.wasGrounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.flipCooldown = 0;
    this.walkTime = 0;
    this.reset(world.spawn);
  }

  reset(spawn) {
    this.center.x = spawn.x;
    this.center.y = spawn.y + HALF_H;
    this.center.z = spawn.z;
    this.velocity.x = 0;
    this.velocity.y = 0;
    this.velocity.z = 0;
    this.yaw = 0;
    this.pitch = -0.1;
    this.downY = -1;
    this.grounded = false;
    this.wasGrounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.flipCooldown = 0;
    this.walkTime = 0;
  }

  get inverted() {
    return this.downY > 0;
  }

  /** Camera position: the body's eye on the side the head currently points to. */
  eye(out = { x: 0, y: 0, z: 0 }) {
    out.x = this.center.x;
    out.y = this.center.y - this.downY * (P.eye - HALF_H);
    out.z = this.center.z;
    return out;
  }

  /** Apply a pointer-lock mouse delta. Look inverts with gravity so the screen stays upright. */
  look(dx, dy) {
    const sign = this.inverted ? -1 : 1;
    this.yaw -= dx * P.sensitivity * sign;
    this.pitch -= dy * P.sensitivity * sign;
    if (this.pitch > P.maxPitch) this.pitch = P.maxPitch;
    else if (this.pitch < -P.maxPitch) this.pitch = -P.maxPitch;
  }

  /** Turn gravity over. Returns false while the flip is still on cooldown. */
  flip() {
    if (this.flipCooldown > 0) return false;
    this.downY = -this.downY;
    this.velocity.y = 0;
    this.grounded = false;
    this.wasGrounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.flipCooldown = P.flipCooldown;
    return true;
  }

  /** Unit direction the camera is looking, from yaw and pitch. */
  forward(out = { x: 0, y: 0, z: 0 }) {
    const cosPitch = Math.cos(this.pitch);
    out.x = -Math.sin(this.yaw) * cosPitch;
    out.y = Math.sin(this.pitch);
    out.z = -Math.cos(this.yaw) * cosPitch;
    return out;
  }

  /**
   * One fixed step. `controls` is { forward, strafe, jump, jumpPressed, sprint }.
   * Returns { pad, speed, grounded } for the game to react to.
   */
  step(dt, controls, world) {
    if (this.flipCooldown > 0) this.flipCooldown -= dt;
    this.wasGrounded = this.grounded;

    // A fresh press is buffered for a moment, so a jump pressed just before landing still
    // fires instead of being swallowed by the frame in the air.
    if (controls.jumpPressed) this.jumpBuffer = P.jumpBuffer;
    else if (this.jumpBuffer > 0) this.jumpBuffer -= dt;

    // Horizontal intent in camera space, then rotated into the world. In inverted gravity
    // the camera is rolled a half turn, so screen-right is world-left.
    let forward = controls.forward;
    let strafe = this.inverted ? -controls.strafe : controls.strafe;
    const length = Math.hypot(forward, strafe);
    if (length > 1) {
      forward /= length;
      strafe /= length;
    }
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const wishX = -sin * forward + cos * strafe;
    const wishZ = -cos * forward - sin * strafe;
    const topSpeed = controls.sprint ? P.sprint : P.walk;

    // Accelerate toward the wish velocity rather than snapping to it, so movement has weight
    // on the ground and only slight steering in the air.
    const rate = Math.min(1, (this.grounded ? P.accel : P.airAccel) * dt);
    this.velocity.x += (wishX * topSpeed - this.velocity.x) * rate;
    this.velocity.z += (wishZ * topSpeed - this.velocity.z) * rate;

    // Jump, with coyote time after walking off a ledge.
    if (this.jumpBuffer > 0 && (this.grounded || this.coyote > 0)) {
      this.velocity.y = -this.downY * P.jump;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
    }

    this.velocity.y += this.downY * P.gravity * dt;
    const fallSpeed = this.velocity.y * this.downY;
    if (fallSpeed > P.terminal) this.velocity.y = P.terminal * this.downY;

    this.grounded = false;
    this.moveHorizontal(world, 'x', this.velocity.x * dt);
    this.moveHorizontal(world, 'z', this.velocity.z * dt);
    this.moveVertical(world, this.velocity.y * dt);

    if (this.grounded) this.coyote = P.coyote;
    else if (this.coyote > 0) this.coyote -= dt;

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.walkTime += dt * speed;
    return { pad: this.padUnderFoot(world), speed, grounded: this.grounded };
  }

  /** Move one horizontal axis; if a wall blocks it, try a step up, then slide to contact. */
  moveHorizontal(world, axis, amount) {
    if (amount === 0) return;
    const start = this.center[axis];
    this.center[axis] = start + amount;
    if (!this.collides(world)) return;

    // A small lip can be stepped over while grounded, which keeps a bumpy moss cap walkable.
    if (this.wasGrounded) {
      const lift = this.center.y;
      this.center.y += P.stepHeight;
      if (!this.collides(world)) {
        this.velocity[axis] = 0;
        return;
      }
      this.center.y = lift;
    }

    // Binary search for the last free position along this axis, then stop there.
    this.center[axis] = start;
    let free = 0;
    let blocked = 1;
    for (let i = 0; i < 7; i++) {
      const mid = (free + blocked) / 2;
      this.center[axis] = start + amount * mid;
      if (this.collides(world)) blocked = mid;
      else free = mid;
    }
    this.center[axis] = start + amount * free;
    this.velocity[axis] = 0;
  }

  /** Move vertically; land on a surface when moving with gravity, bump the ceiling otherwise. */
  moveVertical(world, amount) {
    if (amount === 0) {
      this.grounded = this.touchingGround(world);
      return;
    }
    const start = this.center.y;
    this.center.y = start + amount;
    if (!this.collides(world)) return;

    this.center.y = start;
    let free = 0;
    let blocked = 1;
    for (let i = 0; i < 7; i++) {
      const mid = (free + blocked) / 2;
      this.center.y = start + amount * mid;
      if (this.collides(world)) blocked = mid;
      else free = mid;
    }
    this.center.y = start + amount * free;
    if (Math.sign(amount) === this.downY) this.grounded = true;
    this.velocity.y = 0;
  }

  /** True when the body's box overlaps any solid block. */
  collides(world) {
    const c = this.center;
    const x0 = Math.floor(c.x - HALF_W + EPS);
    const x1 = Math.floor(c.x + HALF_W - EPS);
    const y0 = Math.floor(c.y - HALF_H + EPS);
    const y1 = Math.floor(c.y + HALF_H - EPS);
    const z0 = Math.floor(c.z - HALF_W + EPS);
    const z1 = Math.floor(c.z + HALF_W - EPS);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          if (world.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  /** How far the box's leading foot-side face is from the centre. */
  get feetY() {
    return this.center.y + this.downY * HALF_H;
  }

  /** One sliver of block below the feet is solid (keeps `grounded` true when standing still). */
  touchingGround(world) {
    const c = this.center;
    const y = Math.floor(this.feetY + this.downY * SKIN);
    const x0 = Math.floor(c.x - HALF_W + 0.06);
    const x1 = Math.floor(c.x + HALF_W - 0.06);
    const z0 = Math.floor(c.z - HALF_W + 0.06);
    const z1 = Math.floor(c.z + HALF_W - 0.06);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) if (world.isSolid(x, y, z)) return true;
    }
    return false;
  }

  /**
   * The block directly underfoot, but only when all four corners agree and the feet are
   * close to it. Flip pads use this.
   */
  padUnderFoot(world) {
    const c = this.center;
    const feet = this.feetY;
    const probe = feet + this.downY * 0.09;
    const y = Math.floor(probe);
    // The surface of the block under a downward-looking player is its top face (+1); for an
    // upward-looking one it is its bottom face.
    const surface = y + (this.downY < 0 ? 1 : 0);
    if (Math.abs(feet - surface) > 0.14) return null;

    const inset = HALF_W - 0.06;
    const ax = Math.floor(c.x - inset);
    const bx = Math.floor(c.x + inset);
    const az = Math.floor(c.z - inset);
    const bz = Math.floor(c.z + inset);
    const id = world.get(ax, y, az);
    if (id === AIR) return null;
    if (world.get(bx, y, az) !== id) return null;
    if (world.get(ax, y, bz) !== id) return null;
    if (world.get(bx, y, bz) !== id) return null;
    return { id, x: Math.floor(c.x), y, z: Math.floor(c.z) };
  }

  /** A block cannot be placed inside the body. */
  intersectsBlock(x, y, z) {
    const c = this.center;
    return (
      c.x + HALF_W > x && c.x - HALF_W < x + 1 &&
      c.y + HALF_H > y && c.y - HALF_H < y + 1 &&
      c.z + HALF_W > z && c.z - HALF_W < z + 1
    );
  }
}
