// SKYFALL — desktop input.
//
// Pointer-lock mouse look, WASD/arrow movement, held mine and place buttons, a number-key
// and wheel block picker, G for gravity and R for restart. Nothing here knows about the
// simulation: it collects intent, and the game drains it once per fixed step.

import { CONFIG, PLACEABLE } from './config.js';

const MOVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
]);

export class Input {
  constructor(canvas, handlers = {}) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.keys = new Set();
    this.lookX = 0;
    this.lookY = 0;
    this.locked = false;
    this.selected = 0;
    this.actions = [];
    this.held = { mine: false, place: false };
    this.mineTimer = 0;
    this.placeTimer = 0;
    // Latched until the next step consumes it, so a tap between two steps still jumps.
    this.jumpQueued = false;

    window.addEventListener('keydown', (event) => this.handleKeyDown(event));
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.release());
    document.addEventListener('mousemove', (event) => this.handleMouseMove(event));
    window.addEventListener('mouseup', (event) => this.handleMouseUp(event));
    window.addEventListener('wheel', (event) => this.handleWheel(event), { passive: false });
    canvas.addEventListener('mousedown', (event) => this.handleMouseDown(event));
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('click', () => this.handleCanvasClick());
    document.addEventListener('pointerlockchange', () => this.handleLockChange());
    document.addEventListener('pointerlockerror', () => this.release());
  }

  // ---- pointer lock -----------------------------------------------------

  lock() {
    if (this.locked || !this.canvas.requestPointerLock) return;
    try {
      const pending = this.canvas.requestPointerLock();
      // Chrome rejects a lock requested without a fresh user gesture; never leave that
      // promise unhandled.
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // A browser without pointer lock keeps keyboard controls only.
    }
  }

  handleLockChange() {
    this.locked = document.pointerLockElement === this.canvas;
    if (!this.locked) this.release();
    this.handlers.onLockChange?.(this.locked);
  }

  handleCanvasClick() {
    if (this.locked) return;
    // The title/fail/win screens own their own buttons; only a bare canvas starts a lock.
    if (this.handlers.onCanvasClick && !this.handlers.onCanvasClick()) return;
    this.lock();
  }

  // ---- events -----------------------------------------------------------

  handleKeyDown(e) {
    if (MOVE_KEYS.has(e.code)) e.preventDefault();
    this.keys.add(e.code);
    if (e.repeat) return;

    if (e.code === 'KeyG') {
      this.handlers.onFlip?.();
    } else if (e.code === 'KeyR') {
      this.handlers.onRestart?.();
      this.release();
    } else if (e.code === 'Space') {
      this.jumpQueued = true;
    } else {
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (digit) this.choose(Number(digit[1]) - 1);
    }
  }

  handleMouseMove(e) {
    if (!this.locked) return;
    this.lookX += e.movementX || 0;
    this.lookY += e.movementY || 0;
  }

  handleMouseDown(e) {
    if (!this.locked) return;
    e.preventDefault();
    if (e.button === 0) {
      this.held.mine = true;
      this.mineTimer = 0;
    } else if (e.button === 2) {
      this.held.place = true;
      this.placeTimer = 0;
    }
  }

  handleMouseUp(e) {
    if (e.button === 0) this.held.mine = false;
    if (e.button === 2) this.held.place = false;
  }

  handleWheel(e) {
    if (!this.locked) return;
    e.preventDefault();
    this.cycle(e.deltaY > 0 ? 1 : -1);
  }

  // ---- block picker -----------------------------------------------------

  /** Pick a hotbar slot by index; out-of-range digits are ignored instead of wrapping. */
  choose(index) {
    if (index < 0 || index >= PLACEABLE.length) return;
    this.setSelected(index);
  }

  /** Move the selection by `delta` slots, wrapping at both ends. */
  cycle(delta) {
    const count = PLACEABLE.length;
    if (count === 0) return;
    this.setSelected(((this.selected + delta) % count + count) % count);
  }

  setSelected(index) {
    if (index === this.selected) return;
    this.selected = index;
    this.handlers.onSelect?.(index);
  }

  // ---- per-step draining ------------------------------------------------

  /** Movement intent for one simulation step. Clears the latched jump. */
  controls() {
    const k = this.keys;
    const jumpPressed = this.jumpQueued;
    this.jumpQueued = false;
    return {
      forward:
        (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) -
        (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0),
      strafe:
        (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) -
        (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0),
      jump: k.has('Space'),
      jumpPressed,
      sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
    };
  }

  /** Accumulated look delta since the previous step. */
  takeLook() {
    const out = { x: this.lookX, y: this.lookY };
    this.lookX = 0;
    this.lookY = 0;
    return out;
  }

  /** Mine/place requests since the last step, including repeats from a held button. */
  takeActions(dt) {
    const out = this.actions;
    this.actions = [];

    this.mineTimer = this.held.mine ? this.mineTimer - dt : 0;
    this.placeTimer = this.held.place ? this.placeTimer - dt : 0;
    if (this.held.mine && this.mineTimer <= 0) {
      out.push('mine');
      this.mineTimer = CONFIG.player.breakRepeat;
    }
    if (this.held.place && this.placeTimer <= 0) {
      out.push('place');
      this.placeTimer = CONFIG.player.breakRepeat * 1.15;
    }
    return out;
  }

  // ---- teardown ---------------------------------------------------------

  /** Drop every held key, button and pending gesture. */
  release() {
    this.keys.clear();
    this.held.mine = false;
    this.held.place = false;
    this.actions.length = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.mineTimer = 0;
    this.placeTimer = 0;
    this.jumpQueued = false;
  }

  clear() {
    this.release();
    this.selected = 0;
  }
}
