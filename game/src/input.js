// SKYFALL — keyboard and mouse: pointer-lock look, WASD movement, held break/place clicks,
// the number-key and wheel block picker, G for the gravity flip and R to restart.

import { CONFIG, PLACEABLE } from './config.js';

export class Input {
  constructor(canvas, handlers = {}) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.keys = new Set();
    this.lookX = 0;
    this.lookY = 0;
    this.locked = false;
    this.actions = [];
    this.held = { break: false, place: false };
    this.repeat = 0;
    this.selected = 0;

    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.held.break = false;
      this.held.place = false;
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.lookX += e.movementX || 0;
      this.lookY += e.movementY || 0;
    });
    canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.held.break = false;
      if (e.button === 2) this.held.place = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      e.preventDefault();
      this.cycle(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) {
        this.held.break = false;
        this.held.place = false;
      }
      this.handlers.onLockChange?.(this.locked);
    });
    canvas.addEventListener('click', () => {
      if (this.locked) return;
      if (this.handlers.onCanvasClick && !this.handlers.onCanvasClick()) return;
      this.lock();
    });
  }

  lock() {
    if (!this.canvas.requestPointerLock) return;
    // Newer Chrome returns a promise that rejects without a user gesture; a paused or
    // programmatic restart must not leave an unhandled rejection in the console.
    const request = this.canvas.requestPointerLock();
    if (request && typeof request.catch === 'function') request.catch(() => {});
  }

  onKeyDown(e) {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyG') this.handlers.onFlip?.();
    if (e.code === 'KeyR') this.handlers.onRestart?.();
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) this.select(Number(digit[1]) - 1);
  }

  onMouseDown(e) {
    if (!this.locked) return;
    if (e.button === 0) {
      this.held.break = true;
      this.repeat = CONFIG.player.breakRepeat;
      this.actions.push('break');
    } else if (e.button === 2) {
      this.held.place = true;
      this.repeat = CONFIG.player.breakRepeat;
      this.actions.push('place');
    }
  }

  select(index) {
    if (index < 0 || index >= PLACEABLE.length) return;
    this.selected = index;
    this.handlers.onSelect?.(index);
  }

  cycle(dir) {
    const n = PLACEABLE.length;
    this.select((this.selected + dir + n) % n);
  }

  /** The movement controls for one simulation step. */
  controls() {
    const k = this.keys;
    return {
      forward: (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0),
      strafe: (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0),
      jump: k.has('Space'),
    };
  }

  /** Look delta accumulated since the last step, in pointer pixels. */
  takeLook() {
    const out = { x: this.lookX, y: this.lookY };
    this.lookX = 0;
    this.lookY = 0;
    return out;
  }

  /** Break/place clicks that happened since the last step, with held-button repeating. */
  takeActions(dt) {
    const out = this.actions;
    this.actions = [];
    if (this.held.break || this.held.place) {
      this.repeat -= dt;
      if (this.repeat <= 0) {
        out.push(this.held.break ? 'break' : 'place');
        this.repeat = CONFIG.player.breakRepeat;
      }
    } else {
      this.repeat = 0;
    }
    return out;
  }

  clear() {
    this.keys.clear();
    this.held.break = false;
    this.held.place = false;
    this.actions = [];
    this.lookX = 0;
    this.lookY = 0;
  }
}
