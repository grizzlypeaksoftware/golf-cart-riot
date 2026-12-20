// Every sound is synthesised with the Web Audio API. No samples.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.last = {};
  }

  // Must be called from a key press: browsers will not start audio otherwise.
  init() {
    if (this.ctx) {
      this.unlock();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    // iOS: treat this as media playback so the ring/silent switch does not mute it
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch (e) {
      /* older iOS: nothing to set */
    }
    const ctx = (this.ctx = new AC());
    this.unlock();
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(ctx.destination);

    // two seconds of white noise, reused everywhere
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // electric motor: two detuned oscillators through a low-pass, with a wobble
    const e = (this.engine = {});
    e.o1 = ctx.createOscillator();
    e.o1.type = 'sawtooth';
    e.o2 = ctx.createOscillator();
    e.o2.type = 'square';
    e.filter = ctx.createBiquadFilter();
    e.filter.type = 'lowpass';
    e.filter.Q.value = 3;
    e.gain = ctx.createGain();
    e.gain.gain.value = 0;
    e.lfo = ctx.createOscillator();
    e.lfo.frequency.value = 9;
    e.lfoGain = ctx.createGain();
    e.lfoGain.gain.value = 0.012;
    e.lfo.connect(e.lfoGain).connect(e.gain.gain);
    e.o1.connect(e.filter);
    e.o2.connect(e.filter);
    e.filter.connect(e.gain).connect(this.master);
    e.o1.start();
    e.o2.start();
    e.lfo.start();

    // tyre squeal: band-passed noise
    const s = (this.skid = {});
    s.src = ctx.createBufferSource();
    s.src.buffer = this.noise;
    s.src.loop = true;
    s.filter = ctx.createBiquadFilter();
    s.filter.type = 'bandpass';
    s.filter.frequency.value = 1500;
    s.filter.Q.value = 5;
    s.gain = ctx.createGain();
    s.gain.gain.value = 0;
    s.src.connect(s.filter).connect(s.gain).connect(this.master);
    s.src.start();

    // turbo: a rocket roar, low-passed noise plus a growl
    const r = (this.rocket = {});
    r.src = ctx.createBufferSource();
    r.src.buffer = this.noise;
    r.src.loop = true;
    r.filter = ctx.createBiquadFilter();
    r.filter.type = 'lowpass';
    r.filter.frequency.value = 700;
    r.osc = ctx.createOscillator();
    r.osc.type = 'sawtooth';
    r.osc.frequency.value = 62;
    r.oscGain = ctx.createGain();
    r.oscGain.gain.value = 0.25;
    r.gain = ctx.createGain();
    r.gain.gain.value = 0;
    r.src.connect(r.filter).connect(r.gain);
    r.osc.connect(r.oscGain).connect(r.gain);
    r.gain.connect(this.master);
    r.src.start();
    r.osc.start();
  }

  setBoost(on) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (on && !this.boostOn) this.tone({ type: 'sawtooth', f0: 180, f1: 900, dur: 0.25, vol: 0.12 });
    this.boostOn = on;
    this.rocket.gain.gain.setTargetAtTime(on ? 0.32 : 0, t, on ? 0.04 : 0.12);
    this.rocket.filter.frequency.setTargetAtTime(on ? 1600 : 500, t, 0.2);
  }

  // iOS only lets audio start from inside a finished tap (touchend / click),
  // and parks the context again after a call or a trip to another app. Call
  // this from every gesture: it is cheap once the context is running.
  unlock() {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'running') return;
    ctx.resume().catch(() => {});
    // a one-sample silent blip, which is what actually opens the output on iOS
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start(0);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  // speed 0..1, throttle 0..1
  setEngine(speed, throttle, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const e = this.engine;
    const f = 48 + speed * 150 + throttle * 12;
    e.o1.frequency.setTargetAtTime(f, t, 0.06);
    e.o2.frequency.setTargetAtTime(f * 2.01, t, 0.06);
    e.filter.frequency.setTargetAtTime(260 + speed * 1500 + throttle * 300, t, 0.08);
    e.lfo.frequency.setTargetAtTime(7 + speed * 22, t, 0.1);
    e.gain.gain.setTargetAtTime(active ? 0.022 + throttle * 0.035 + speed * 0.03 : 0, t, 0.1);
  }

  setSkid(amount) {
    if (!this.ctx) return;
    this.skid.gain.gain.setTargetAtTime(Math.min(0.12, amount * 0.12), this.ctx.currentTime, 0.05);
  }

  // rate-limit a named sound
  ok(name, gap) {
    const t = this.ctx.currentTime;
    if (this.last[name] && t - this.last[name] < gap) return false;
    this.last[name] = t;
    return true;
  }

  burst({ dur, vol, type = 'lowpass', f0, f1, q = 1, delay = 0 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, t);
    if (f1) filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }

  tone({ type = 'sine', f0, f1, dur, vol, delay = 0, attack = 0.004 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // kind: metal | cardboard | plastic | thud. strength 0..1
  impact(kind, strength) {
    if (!this.ctx || strength <= 0.02) return;
    if (!this.ok(kind, 0.045)) return;
    const s = Math.min(1, strength);
    const r = 0.85 + Math.random() * 0.3;
    if (kind === 'metal') {
      this.burst({ dur: 0.12, vol: 0.3 * s, type: 'bandpass', f0: 2600 * r, q: 2 });
      for (const f of [523, 811, 1287, 1933]) {
        this.tone({ type: 'triangle', f0: f * r, dur: 0.25 + s * 0.3, vol: 0.07 * s });
      }
    } else if (kind === 'cardboard') {
      this.burst({ dur: 0.14, vol: 0.4 * s, f0: 900 * r, f1: 200 });
      this.tone({ f0: 130 * r, f1: 70, dur: 0.12, vol: 0.2 * s });
    } else if (kind === 'plastic') {
      this.tone({ type: 'triangle', f0: 620 * r, f1: 300, dur: 0.07, vol: 0.2 * s });
      this.burst({ dur: 0.05, vol: 0.15 * s, type: 'highpass', f0: 1800 });
    } else {
      this.tone({ f0: 150 * r, f1: 55, dur: 0.16, vol: 0.45 * s });
      this.burst({ dur: 0.09, vol: 0.22 * s, f0: 700, f1: 150 });
    }
  }

  // the big one
  crash(strength) {
    if (!this.ctx) return;
    const s = Math.min(1, 0.45 + strength * 0.55);
    this.burst({ dur: 0.55, vol: 0.75 * s, f0: 5000, f1: 220 });
    this.tone({ f0: 115, f1: 36, dur: 0.5, vol: 0.8 * s });
    this.burst({ dur: 0.3, vol: 0.3 * s, type: 'bandpass', f0: 3200, q: 3, delay: 0.03 });
    for (let i = 0; i < 6; i++) {
      // bits of trim tinkling off
      this.tone({ type: 'triangle', f0: 1800 + Math.random() * 2600, dur: 0.12, vol: 0.05 * s, delay: 0.1 + Math.random() * 0.5 });
    }
  }

  // slide whistle as the dummy departs
  eject() {
    if (!this.ctx) return;
    this.tone({ type: 'sine', f0: 380, f1: 1750, dur: 0.75, vol: 0.2, attack: 0.05 });
    this.tone({ type: 'triangle', f0: 384, f1: 1765, dur: 0.75, vol: 0.07, attack: 0.05 });
  }

  horn() {
    if (!this.ctx || !this.ok('horn', 0.25)) return;
    for (const f of [392, 494]) this.tone({ type: 'square', f0: f, dur: 0.22, vol: 0.09, attack: 0.01 });
  }

  tick(pitch = 1) {
    if (!this.ctx || !this.ok('tick', 0.03)) return;
    this.tone({ type: 'square', f0: 880 * pitch, dur: 0.03, vol: 0.05 });
  }

  fanfare(best) {
    if (!this.ctx) return;
    const notes = best ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
    notes.forEach((f, i) => {
      this.tone({ type: 'square', f0: f, dur: 0.22, vol: 0.08, delay: i * 0.09 });
      this.tone({ type: 'triangle', f0: f / 2, dur: 0.25, vol: 0.1, delay: i * 0.09 });
    });
  }

  bonus() {
    if (!this.ctx) return;
    [784, 988, 1175, 1568].forEach((f, i) => {
      this.tone({ type: 'triangle', f0: f, dur: 0.18, vol: 0.13, delay: i * 0.055 });
      this.tone({ type: 'sine', f0: f * 2, dur: 0.12, vol: 0.05, delay: i * 0.055 });
    });
  }

  blip() {
    if (!this.ctx) return;
    this.tone({ type: 'triangle', f0: 440, f1: 880, dur: 0.12, vol: 0.12 });
  }
}
