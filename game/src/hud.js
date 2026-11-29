// SKYFALL — the heads-up display and the screens around the game: crystal pips, lives, the
// gravity badge, the block picker, short toasts, and the title, paused, fail and win screens.

import { PLACEABLE, CONFIG } from './config.js';

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export class Hud {
  constructor(onStart, onRestart) {
    this.onStart = onStart;
    this.onRestart = onRestart;
    this.el = (id) => document.getElementById(id);
    this.hud = this.el('hud');
    this.crystals = this.el('crystalCount');
    this.pips = this.el('pips');
    this.lifePips = this.el('lifePips');
    this.nearest = this.el('nearest');
    this.gravityCard = this.el('gravityCard');
    this.gravityWord = this.el('gravityWord');
    this.gravityArrow = this.el('gravityArrow');
    this.gravityHint = this.el('gravityHint');
    this.toastEl = this.el('toast');
    this.hotbar = this.el('hotbar');
    this.screens = {
      title: this.el('titleScreen'),
      fail: this.el('failScreen'),
      win: this.el('winScreen'),
      pause: this.el('pauseScreen'),
    };
    this.last = {};
    this.toastTimer = 0;
    this.buildPips();
    this.buildHotbar();

    const play = this.el('playButton');
    play.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onStart?.();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyR') this.onRestart?.();
    });
  }

  buildPips() {
    this.pips.innerHTML = '';
    for (let i = 0; i < CONFIG.crystals; i++) {
      const pip = document.createElement('div');
      pip.className = 'pip';
      this.pips.appendChild(pip);
    }
    this.lifePips.innerHTML = '';
    for (let i = 0; i < CONFIG.lives; i++) {
      const life = document.createElement('div');
      life.className = 'life';
      this.lifePips.appendChild(life);
    }
  }

  buildHotbar() {
    this.hotbar.innerHTML = '';
    this.slots = PLACEABLE.map((block, index) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      const swatch = document.createElement('div');
      swatch.className = 'swatch';
      swatch.style.background = hex(block.color);
      const name = document.createElement('div');
      name.className = 'slotName';
      name.textContent = block.name;
      const key = document.createElement('div');
      key.className = 'slotKey mono';
      key.textContent = String(index + 1);
      slot.append(swatch, name, key);
      this.hotbar.appendChild(slot);
      return slot;
    });
  }

  /** Show exactly one of the full-screen states, or 'play' for the bare HUD. */
  showScreen(state) {
    for (const [name, node] of Object.entries(this.screens)) node.classList.toggle('on', name === state);
    this.hud.classList.toggle('on', state === 'play' || state === 'pause');
  }

  setSeed(seed) {
    const line = this.el('seedLine');
    if (line) line.textContent = `SEED ${seed}`;
  }

  setCrystals(count) {
    if (this.last.crystals === count) return;
    this.last.crystals = count;
    this.crystals.innerHTML = `${count}<small>/${CONFIG.crystals}</small>`;
    [...this.pips.children].forEach((pip, i) => pip.classList.toggle('full', i < count));
  }

  setLives(lives) {
    if (this.last.lives === lives) return;
    this.last.lives = lives;
    [...this.lifePips.children].forEach((pip, i) => pip.classList.toggle('gone', i >= lives));
  }

  setGravity(inverted) {
    if (this.last.inverted === inverted) return;
    this.last.inverted = inverted;
    this.gravityCard.classList.toggle('up', inverted);
    this.gravityWord.innerHTML = '<span id="gravityArrow">▼</span>' + (inverted ? 'UP' : 'DOWN');
    this.gravityArrow = this.el('gravityArrow');
    this.gravityHint.textContent = inverted ? 'Mining the sky island' : 'G to flip';
  }

  setSelection(index) {
    if (this.last.selected === index) return;
    this.last.selected = index;
    this.slots.forEach((slot, i) => slot.classList.toggle('sel', i === index));
  }

  setNearest(distance) {
    const text = distance == null ? 'all found' : `nearest ${Math.round(distance)} m`;
    if (this.last.nearest === text) return;
    this.last.nearest = text;
    this.nearest.textContent = text;
  }

  flash(text, seconds = 2.2) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    this.toastTimer = seconds;
  }

  tick(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('on');
    }
  }

  showFail(stats) {
    this.el('failCrystals').textContent = `${stats.crystals} / ${CONFIG.crystals}`;
    this.el('failFlips').textContent = String(stats.flips);
    this.el('failPlaced').textContent = String(stats.placed);
    this.showScreen('fail');
  }

  showWin(stats) {
    this.el('winLives').textContent = String(stats.lives);
    this.el('winFlips').textContent = String(stats.flips);
    this.el('winTime').textContent = stats.time;
    this.showScreen('win');
  }

  resetCache() {
    this.last = {};
  }
}
