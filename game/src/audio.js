// SKYFALL — every sound is synthesised with Web Audio at play time, so the game ships no
// audio files. Each event is a short, distinct gesture: dig, place, flip, crystal, hurt, win.

import { CONFIG } from './config.js';

// A small note table, so multi-note cues are readable instead of magic frequencies.
const SEMITONE = 2 ** (1 / 12);
const note = (midi) => 440 * SEMITONE ** (midi - 69);

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.volume = CONFIG.audio.volume;
  }

  /**
   * Create or resume the audio context. Browsers only allow this from a user gesture, so
   * the first call happens on the play button.
   */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;

    this.ctx = new Context();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;

    // A gentle limiter keeps a burst of overlapping cues from clipping.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 8;
    limiter.ratio.value = 6;
    this.master.connect(limiter);
    limiter.connect(this.ctx.destination);
    return this.ctx;
  }

  /** One oscillator with an optional pitch sweep and a short percussive envelope. */
  tone({ from = 320, to = from, dur = 0.12, type = 'triangle', gain = 1, delay = 0 }) {
    const ctx = this.ensure();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(25, to), start + dur);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(amp);
    amp.connect(this.master);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  /** A short burst of filtered white noise: the gritty half of a block being dug. */
  noise({ dur = 0.09, gain = 0.5, freq = 900, q = 0.9, delay = 0 }) {
    const ctx = this.ensure();
    if (!ctx) return;
    if (!this.noiseBuffer) {
      const frames = Math.floor(ctx.sampleRate * 0.35);
      const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    }
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, start);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    source.connect(filter);
    filter.connect(amp);
    amp.connect(this.master);
    source.start(start);
    source.stop(start + dur + 0.01);
  }

  mine() {
    this.noise({ dur: 0.08, freq: 760, gain: 0.42 });
    this.tone({ from: 180, to: 92, dur: 0.07, type: 'square', gain: 0.2 });
  }

  place() {
    this.tone({ from: 240, to: 430, dur: 0.1, type: 'triangle', gain: 0.42 });
    this.noise({ dur: 0.03, freq: 1500, gain: 0.16, q: 1.2 });
  }

  flip() {
    this.tone({ from: 130, to: 560, dur: 0.38, type: 'sine', gain: 0.6 });
    this.tone({ from: 260, to: 880, dur: 0.34, type: 'sine', gain: 0.24, delay: 0.05 });
    this.noise({ dur: 0.3, freq: 420, gain: 0.1, q: 0.6 });
  }

  /** `count` crystals already collected lifts the cue a whole tone each time. */
  crystal(count = 0) {
    const root = 76 + Math.min(5, count) * 2;
    this.tone({ from: note(root), dur: 0.15, type: 'sine', gain: 0.55 });
    this.tone({ from: note(root + 7), dur: 0.2, type: 'sine', gain: 0.26, delay: 0.07 });
    this.tone({ from: note(root + 12), dur: 0.26, type: 'triangle', gain: 0.14, delay: 0.13 });
  }

  hurt() {
    this.tone({ from: 210, to: 52, dur: 0.44, type: 'sawtooth', gain: 0.42 });
    this.noise({ dur: 0.22, freq: 240, gain: 0.2, q: 0.5 });
  }

  win() {
    [72, 76, 79, 84].forEach((midi, i) => {
      this.tone({ from: note(midi), dur: 0.28, type: 'sine', gain: 0.34, delay: i * 0.11 });
    });
    this.tone({ from: note(60), dur: 0.9, type: 'triangle', gain: 0.12, delay: 0.4 });
  }

  /** Called when the game pauses or the tab hides: nothing should ring out behind a menu. */
  hush() {
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.02);
    }
  }

  /** Restore the master gain after a pause. */
  wake() {
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }
}
