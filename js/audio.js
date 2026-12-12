// Tiny synth: every sound is generated, no audio files to host.
export class Sound {
  constructor() {
    this.on = localStorage.getItem('lt-sound') !== 'off';
    this.ctx = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.out = c.createGain();
    this.out.gain.value = this.on ? 0.55 : 0;
    const comp = c.createDynamicsCompressor();
    this.out.connect(comp);
    comp.connect(c.destination);
    const len = c.sampleRate;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    // continuous pencil scratch, volume follows pen speed
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 3200;
    f.Q.value = 0.9;
    this.scrG = c.createGain();
    this.scrG.gain.value = 0;
    src.connect(f).connect(this.scrG).connect(this.out);
    src.start();
  }

  toggle() {
    this.on = !this.on;
    localStorage.setItem('lt-sound', this.on ? 'on' : 'off');
    if (this.out) this.out.gain.setTargetAtTime(this.on ? 0.55 : 0, this.ctx.currentTime, 0.05);
  }

  noise({ dur, f, q = 1, type = 'bandpass', gain = 0.3, attack = 0.003, fEnd, delay = 0 }) {
    const c = this.ctx;
    if (!c || !this.on) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (fEnd) fl.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    fl.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  tone({ f, dur, type = 'sine', gain = 0.2, fEnd, attack = 0.005, delay = 0 }) {
    const c = this.ctx;
    if (!c || !this.on) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  chuff(speedK, accent) {
    this.noise({ dur: 0.08 + 0.05 * accent, f: 500 + speedK * 500, q: 0.8, type: 'lowpass', gain: 0.07 + 0.06 * accent });
  }

  whistle() {
    const c = this.ctx;
    if (!c || !this.on) return;
    const t = c.currentTime;
    const lfo = c.createOscillator();
    lfo.frequency.value = 5.5;
    const lg = c.createGain();
    lg.gain.value = 7;
    lfo.connect(lg);
    for (const f of [587, 740, 880]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f * 0.94, t);
      o.frequency.linearRampToValueAtTime(f, t + 0.08);
      lg.connect(o.frequency);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.06);
      g.gain.setValueAtTime(0.06, t + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      o.connect(g).connect(this.out);
      o.start(t);
      o.stop(t + 0.9);
    }
    lfo.start(t);
    lfo.stop(t + 0.9);
    this.noise({ dur: 0.8, f: 2200, q: 2, gain: 0.06, attack: 0.05 });
  }

  pop() {
    const f = 380 + Math.random() * 380;
    this.tone({ f, fEnd: f * 2.4, dur: 0.14, type: 'square', gain: 0.05 });
  }
  thud(k = 1) {
    this.tone({ f: 140, fEnd: 50, dur: 0.18, gain: 0.18 * k });
    this.noise({ dur: 0.12, f: 400, type: 'lowpass', gain: 0.15 * k });
  }
  land(k) {
    this.thud(0.4 + k);
    if (k > 0.3) this.noise({ dur: 0.25, f: 4000, q: 3, gain: 0.05 * k });
  }
  crash() {
    this.noise({ dur: 1.4, f: 1800, fEnd: 90, type: 'lowpass', gain: 0.55 });
    this.tone({ f: 130, fEnd: 32, dur: 0.7, type: 'sawtooth', gain: 0.16 });
    for (let i = 0; i < 6; i++) this.tone({ f: 300 + Math.random() * 900, fEnd: 100, dur: 0.15, type: 'square', gain: 0.03, delay: 0.05 + i * 0.07 });
  }
  ding() {
    this.tone({ f: 1320, dur: 0.22, type: 'triangle', gain: 0.1 });
    this.tone({ f: 1760, dur: 0.3, type: 'triangle', gain: 0.1, delay: 0.06 });
  }
  loop() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone({ f, dur: 0.2, type: 'square', gain: 0.05, delay: i * 0.07 }));
  }
  scribble(v) {
    if (!this.ctx || !this.scrG) return;
    this.scrG.gain.setTargetAtTime(Math.min(0.09, v * 0.004), this.ctx.currentTime, 0.03);
  }
}
