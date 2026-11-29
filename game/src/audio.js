// SKYFALL — a few synthesised blips (no files, no downloads): one short wave per event, so
// mining, building, flipping, a crystal and a lost life each sound like themselves.

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
  }

  /** Browsers only allow audio after a gesture, so the context is made on the first play call. */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.16;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  tone({ freq = 320, to = freq, dur = 0.12, type = 'triangle', gain = 1, delay = 0 }) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), t0 + dur);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env);
    env.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  mine() {
    this.tone({ freq: 190, to: 90, dur: 0.09, type: 'square', gain: 0.5 });
  }

  place() {
    this.tone({ freq: 260, to: 420, dur: 0.1, type: 'triangle', gain: 0.55 });
  }

  flip() {
    this.tone({ freq: 150, to: 620, dur: 0.34, type: 'sine', gain: 0.7 });
    this.tone({ freq: 300, to: 900, dur: 0.3, type: 'sine', gain: 0.28, delay: 0.04 });
  }

  crystal() {
    this.tone({ freq: 720, to: 1180, dur: 0.16, type: 'sine', gain: 0.8 });
    this.tone({ freq: 1080, to: 1620, dur: 0.22, type: 'sine', gain: 0.4, delay: 0.08 });
  }

  hurt() {
    this.tone({ freq: 220, to: 60, dur: 0.42, type: 'sawtooth', gain: 0.55 });
  }

  win() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, dur: 0.24, type: 'sine', gain: 0.5, delay: i * 0.12 }));
  }
}
