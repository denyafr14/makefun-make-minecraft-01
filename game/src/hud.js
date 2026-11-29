// SKYFALL — the heads-up display and the full-screen states around play.
//
// Crystal count, pips and progress bar, lives, nearest crystal, which way is down, the
// block hotbar, a toast line, and the title, pause, fail and win screens. This file is pure
// DOM: the game tells it values, and it decides what actually needs to change on screen.

import { CONFIG, PLACEABLE } from './config.js';

const cssColor = (value) => `#${value.toString(16).padStart(6, '0')}`;

export class Hud {
  constructor({ onStart, onRestart } = {}) {
    this.onStart = onStart;
    this.onRestart = onRestart;
    this.$ = (id) => document.getElementById(id);

    this.hud = this.$('hud');
    this.crystalCount = this.$('crystalCount');
    this.crystalBar = this.$('crystalFill');
    this.pips = this.$('pips');
    this.lifePips = this.$('lifePips');
    this.nearest = this.$('nearest');
    this.gravityCard = this.$('gravityCard');
    this.gravityLabel = this.$('gravityLabel');
    this.gravityHint = this.$('gravityHint');
    this.toast = this.$('toast');
    this.hotbar = this.$('hotbar');
    this.screens = {
      title: this.$('titleScreen'),
      play: null,
      pause: this.$('pauseScreen'),
      fail: this.$('failScreen'),
      win: this.$('winScreen'),
    };
    this.slots = [];
    this.shown = {};
    this.toastLeft = 0;
    this.screen = '';

    this.buildPips();
    this.buildHotbar();
    this.bindButtons();
  }

  bindButtons() {
    this.$('playButton')?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.onStart?.();
    });
    // Retry is the same action as R; giving it a real button makes the end screens usable
    // with the mouse, since the pointer lock has already been released there.
    for (const id of ['retryFail', 'retryWin']) {
      this.$(id)?.addEventListener('click', (event) => {
        event.stopPropagation();
        this.onRestart?.();
      });
    }
  }

  buildPips() {
    this.pips.replaceChildren();
    for (let i = 0; i < CONFIG.crystals; i++) {
      const pip = document.createElement('span');
      pip.className = 'pip';
      this.pips.appendChild(pip);
    }
    this.lifePips.replaceChildren();
    for (let i = 0; i < CONFIG.lives; i++) {
      const life = document.createElement('span');
      life.className = 'life';
      this.lifePips.appendChild(life);
    }
  }

  buildHotbar() {
    this.hotbar.replaceChildren();
    this.slots = PLACEABLE.map((definition, index) => {
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'slot';
      slot.title = `${definition.name} (${index + 1})`;
      slot.tabIndex = -1;

      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = cssColor(definition.color);

      const name = document.createElement('span');
      name.className = 'slotName';
      name.textContent = definition.name;

      const key = document.createElement('span');
      key.className = 'slotKey mono';
      key.textContent = String(index + 1);

      slot.append(swatch, name, key);
      this.hotbar.appendChild(slot);
      return slot;
    });
  }

  /** Show one state: 'title' | 'play' | 'pause' | 'fail' | 'win'. */
  showScreen(state) {
    if (this.screen === state) return;
    this.screen = state;
    for (const [name, node] of Object.entries(this.screens)) {
      node?.classList.toggle('on', name === state);
    }
    this.hud.classList.toggle('on', state === 'play' || state === 'pause');
    if (state !== 'play') this.toast.classList.remove('on');
  }

  setSeed(seed) {
    const line = this.$('seedLine');
    if (line) line.textContent = `SEED ${seed}`;
  }

  setCrystals(count) {
    if (this.shown.crystals === count) return;
    this.shown.crystals = count;
    this.crystalCount.innerHTML = `${count}<small>/${CONFIG.crystals}</small>`;
    [...this.pips.children].forEach((pip, i) => pip.classList.toggle('full', i < count));
    if (this.crystalBar) this.crystalBar.style.width = `${(count / CONFIG.crystals) * 100}%`;
  }

  setLives(lives) {
    if (this.shown.lives === lives) return;
    this.shown.lives = lives;
    [...this.lifePips.children].forEach((life, i) => life.classList.toggle('gone', i >= lives));
  }

  setGravity(inverted) {
    if (this.shown.inverted === inverted) return;
    this.shown.inverted = inverted;
    this.gravityCard.classList.toggle('up', inverted);
    this.gravityLabel.textContent = inverted ? 'UP' : 'DOWN';
    this.gravityHint.textContent = inverted ? 'sky island is the floor' : 'G to flip';
    // Restart the one-shot pulse on every flip without forcing a layout read.
    this.gravityCard.classList.remove('pulse');
    void this.gravityCard.offsetWidth;
    this.gravityCard.classList.add('pulse');
  }

  setSelection(index) {
    if (this.shown.selected === index) return;
    this.shown.selected = index;
    this.slots.forEach((slot, i) => slot.classList.toggle('sel', i === index));
  }

  setNearest(distance) {
    const text = distance == null ? 'all found' : `nearest ${Math.round(distance)} m`;
    if (this.shown.nearest === text) return;
    this.shown.nearest = text;
    this.nearest.textContent = text;
  }

  flash(message, seconds = 2.2) {
    this.toast.textContent = message;
    this.toast.classList.add('on');
    this.toastLeft = seconds;
  }

  tick(dt) {
    if (this.toastLeft <= 0) return;
    this.toastLeft -= dt;
    if (this.toastLeft <= 0) this.toast.classList.remove('on');
  }

  showFail(stats) {
    this.$('failCrystals').textContent = `${stats.crystals} / ${CONFIG.crystals}`;
    this.$('failFlips').textContent = String(stats.flips);
    this.$('failPlaced').textContent = String(stats.placed);
    this.showScreen('fail');
  }

  showWin(stats) {
    this.$('winLives').textContent = String(stats.lives);
    this.$('winFlips').textContent = String(stats.flips);
    this.$('winTime').textContent = stats.time;
    this.showScreen('win');
  }

  /** Forget cached values so the next setter redraws even when the value is unchanged. */
  resetCache() {
    this.shown = {};
  }
}
