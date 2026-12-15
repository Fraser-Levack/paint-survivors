// Procedural sound: everything is synthesised with WebAudio (no audio files).
// World sounds are positioned in 3D relative to the camera.

const MAX_VOICES = 48; // hard cap on simultaneously playing one-shots

// Gun voices: body thump f0 -> f1 over dur, a noise burst n0 -> n1 over ndur.
const SHOT_VOICES = {
  marker: { gap: 0.03, gain: 0.55, f0: 190, f1: 55, dur: 0.09, n0: 2400, n1: 900, ndur: 0.07, noise: 0.5 },
  light: { gap: 0.025, gain: 0.38, f0: 260, f1: 90, dur: 0.05, n0: 3200, n1: 1400, ndur: 0.045, noise: 0.45 },
  rifle: { gap: 0.03, gain: 0.55, f0: 230, f1: 60, dur: 0.07, n0: 3000, n1: 1000, ndur: 0.06, noise: 0.6 },
  heavy: { gap: 0.05, gain: 0.8, f0: 140, f1: 40, dur: 0.16, n0: 1800, n1: 500, ndur: 0.12, noise: 0.6, tail: 0.2 },
  boom: { gap: 0.05, gain: 0.9, f0: 120, f1: 35, dur: 0.2, n0: 1500, n1: 300, ndur: 0.22, noise: 1, tail: 0.3 },
  sniper: { gap: 0.05, gain: 1, f0: 170, f1: 38, dur: 0.22, n0: 4000, n1: 600, ndur: 0.12, noise: 0.8, tail: 0.45 },
  bubble: { gap: 0.03, gain: 0.3, f0: 500, f1: 1300, dur: 0.06, n0: 5000, n1: 2500, ndur: 0.03, noise: 0.15 },
  quack: { gap: 0.05, gain: 0.7, f0: 480, f1: 240, dur: 0.18, n0: 1400, n1: 700, ndur: 0.16, noise: 0.55 },
  thunk: { gap: 0.05, gain: 0.8, f0: 110, f1: 45, dur: 0.18, n0: 900, n1: 300, ndur: 0.14, noise: 0.7, tail: 0.15 },
  whoosh: { gap: 0.05, gain: 0.5, f0: 300, f1: 120, dur: 0.08, n0: 800, n1: 2600, ndur: 0.3, noise: 0.7 },
  silenced: { gap: 0.03, gain: 0.22, f0: 160, f1: 70, dur: 0.05, n0: 1200, n1: 500, ndur: 0.05, noise: 0.5 },
  kar98: { gap: 0.05, gain: 1, f0: 210, f1: 45, dur: 0.14, n0: 5200, n1: 1100, ndur: 0.1, noise: 1.1, tail: 0.6 },
  dart: { gap: 0.04, gain: 0.5, f0: 420, f1: 160, dur: 0.05, n0: 1600, n1: 4200, ndur: 0.1, noise: 0.5 },
  rocket: { gap: 0.05, gain: 0.8, f0: 480, f1: 200, dur: 0.16, n0: 500, n1: 2400, ndur: 0.45, noise: 0.9, tail: 0.25 },
  subsonic: { gap: 0.04, gain: 0.6, f0: 105, f1: 36, dur: 0.15, n0: 700, n1: 260, ndur: 0.07, noise: 0.45 },
  crossbow: { gap: 0.05, gain: 0.65, f0: 340, f1: 95, dur: 0.09, n0: 900, n1: 2600, ndur: 0.18, noise: 0.7 },
  trench: { gap: 0.03, gain: 0.7, f0: 250, f1: 60, dur: 0.06, n0: 4800, n1: 1500, ndur: 0.06, noise: 0.95, tail: 0.12 },
  antitank: { gap: 0.05, gain: 1.3, f0: 130, f1: 26, dur: 0.42, n0: 3600, n1: 240, ndur: 0.32, noise: 1.2, tail: 0.9 },
  bfg: { gap: 0.05, gain: 1.1, f0: 620, f1: 42, dur: 0.6, n0: 500, n1: 5200, ndur: 0.5, noise: 0.6, tail: 0.8 },
  throw: { gap: 0.05, gain: 0.55, f0: 200, f1: 90, dur: 0.06, n0: 600, n1: 1800, ndur: 0.25, noise: 0.6 },
  mist: { gap: 0.03, gain: 0.3, f0: 90, f1: 70, dur: 0.03, n0: 4200, n1: 2600, ndur: 0.12, noise: 0.6 },
  buzz: { gap: 0.03, gain: 0.35, f0: 220, f1: 180, dur: 0.07, n0: 600, n1: 400, ndur: 0.06, noise: 0.4 },
};

export class Sfx {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('ps-muted') === '1';
    this.voices = 0;
    this.last = {}; // per-sound throttle timestamps
    this.ambience = 'subway'; // which level's background sounds to play
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyM') this.toggleMute();
    });
  }

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    // A gentle limiter so a big fight doesn't clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.55;
    this.ambBus.connect(this.master);

    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startAmbience();
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('ps-muted', this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** Keeps the listener on the camera. */
  update(camera) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const p = camera.position;
    const t = this.ctx.currentTime;
    camera.getWorldDirection(this._fwd || (this._fwd = camera.position.clone()));
    const f = this._fwd;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.02);
      l.positionY.setTargetAtTime(p.y, t, 0.02);
      l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(f.x, t, 0.02);
      l.forwardY.setTargetAtTime(f.y, t, 0.02);
      l.forwardZ.setTargetAtTime(f.z, t, 0.02);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  // ------------------------------------------------------------ helpers

  /** Returns false (and plays nothing) if this sound played within `gap` seconds. */
  ok(name, gap) {
    if (!this.ctx || this.muted || this.voices >= MAX_VOICES) return false;
    const t = this.ctx.currentTime;
    if (t - (this.last[name] ?? -1) < gap) return false;
    this.last[name] = t;
    return true;
  }

  /** Output node for a one-shot: positioned if `pos` is given. */
  out(pos, gain = 1, ref = 3) {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    if (pos) {
      const p = this.ctx.createPanner();
      p.panningModel = 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = ref;
      p.rolloffFactor = 1.2;
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
      g.connect(p).connect(this.sfxBus);
    } else {
      g.connect(this.sfxBus);
    }
    return g;
  }

  track(node, dur) {
    this.voices++;
    node.onended = () => this.voices--;
    node.start(this.ctx.currentTime);
    node.stop(this.ctx.currentTime + dur);
  }

  noiseSrc() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random() * 0.5;
    return s;
  }

  env(param, t, attack, peak, decay) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  // -------------------------------------------------------------- sounds

  /**
   * Your gun: a pneumatic thump with a hiss, voiced per gun type. A gold ding
   * on top for critical hits.
   */
  shoot(kind = 'marker', crit = false) {
    const v = SHOT_VOICES[kind] || SHOT_VOICES.marker;
    if (!this.ok('shoot', v.gap)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(null, v.gain);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(v.f0, t);
    o.frequency.exponentialRampToValueAtTime(v.f1, t + v.dur);
    const og = c.createGain();
    this.env(og.gain, t, 0.002, 1, v.dur + 0.01);
    o.connect(og).connect(out);
    this.track(o, v.dur + 0.06);
    const n = this.noiseSrc();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(v.n0, t);
    bp.frequency.exponentialRampToValueAtTime(v.n1, t + v.ndur);
    bp.Q.value = 0.8;
    const ng = c.createGain();
    this.env(ng.gain, t, 0.001, v.noise, v.ndur);
    n.connect(bp).connect(ng).connect(out);
    this.track(n, v.ndur + 0.05);
    if (v.tail) {
      // A long airy tail (big guns): echo off the station walls.
      const e = this.noiseSrc();
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      const eg = c.createGain();
      eg.gain.setValueAtTime(0.0001, t);
      eg.gain.exponentialRampToValueAtTime(v.tail, t + 0.03);
      eg.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      e.connect(lp).connect(eg).connect(out);
      this.track(e, 0.75);
    }
    if (crit) this.arp([1567.98, 2093], 0.05, 'triangle', 0.12, 0.12);
  }

  /**
   * The saxophone: each shot is the next note of a bluesy riff (a sawtooth
   * through a low-pass, with vibrato). `chord` adds a third and a fifth.
   */
  sax(i, chord = false) {
    if (!this.ok('sax', 0.04)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const riff = [0, 3, 5, 6, 7, 10, 7, 12];
    const base = 233.08 * Math.pow(2, riff[i % riff.length] / 12);
    const out = this.out(null, 0.32);
    const notes = chord ? [base, base * 1.26, base * 1.5] : [base];
    const dur = chord ? 0.45 : 0.2;
    for (const f of notes) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.97, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.04); // a little scoop up into the note
      const lfo = c.createOscillator();
      lfo.frequency.value = 5.5;
      const lg = c.createGain();
      lg.gain.value = f * 0.012;
      lfo.connect(lg).connect(o.frequency);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(900, t);
      lp.frequency.exponentialRampToValueAtTime(2400, t + 0.05);
      lp.frequency.exponentialRampToValueAtTime(1100, t + dur);
      lp.Q.value = 3;
      const g = c.createGain();
      this.env(g.gain, t, 0.025, 0.7 / notes.length + 0.15, dur);
      o.connect(lp).connect(g).connect(out);
      this.track(o, dur + 0.05);
      this.track(lfo, dur + 0.05);
    }
    // Breath on top.
    const n = this.noiseSrc();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3000;
    const ng = c.createGain();
    this.env(ng.gain, t, 0.01, 0.12, 0.08);
    n.connect(bp).connect(ng).connect(out);
    this.track(n, 0.12);
  }

  /** The Silent Whisper: a horn section falling down the stairs. Loud, and detuned on purpose. */
  blare(i, crit = false) {
    this.shoot('heavy', crit);
    if (!this.ok('blare', 0.045)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(null, 0.75);
    const riff = [0, 7, 3, 10, 5, 12, 6, 15];
    const base = 311.13 * Math.pow(2, riff[(i >> 1) % riff.length] / 12);
    for (const k of [1, 1.012, 0.502]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(base * k * 0.94, t);
      o.frequency.exponentialRampToValueAtTime(base * k, t + 0.02);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3400;
      const g = c.createGain();
      this.env(g.gain, t, 0.006, 0.4, 0.1);
      o.connect(lp).connect(g).connect(out);
      this.track(o, 0.14);
    }
  }

  /** A sword swing: a fast sweep of airy noise. */
  swish() {
    if (!this.ok('swish', 0.05)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(null, 0.6);
    const n = this.noiseSrc();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.5;
    bp.frequency.setValueAtTime(600, t);
    bp.frequency.exponentialRampToValueAtTime(3800, t + 0.09);
    bp.frequency.exponentialRampToValueAtTime(1200, t + 0.2);
    const g = c.createGain();
    this.env(g.gain, t, 0.03, 0.9, 0.2);
    n.connect(bp).connect(g).connect(out);
    this.track(n, 0.25);
  }

  /** The katana cutting a paintball out of the air: a bright ting. */
  deflect() {
    if (!this.ok('deflect', 0.05)) return;
    this.arp([2637, 3520], 0.03, 'triangle', 0.2, 0.25);
  }

  /** Working a rifle's bolt, in time with the model (`time`: seconds until the next shot). */
  bolt(time) {
    if (!this.ok('bolt', 0.1)) return;
    const out = this.out(null, 0.45);
    const t = this.ctx.currentTime;
    this.click(out, t + time * 0.26, 1500, 0.5);
    this.click(out, t + time * 0.46, 900, 0.8);
    this.click(out, t + time * 0.7, 1100, 0.7);
    this.click(out, t + time * 0.86, 2000, 0.6);
  }

  /** Winding up a throw: a creak. */
  draw() {
    if (!this.ok('draw', 0.2)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(null, 0.25);
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    o.frequency.linearRampToValueAtTime(95, t + 0.5);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const g = c.createGain();
    this.env(g.gain, t, 0.08, 0.5, 0.5);
    o.connect(lp).connect(g).connect(out);
    this.track(o, 0.6);
  }

  /** Starting a reload: the hopper lid pops and balls rattle in. */
  reload(shell = false) {
    if (!this.ok('reload', 0.2)) return;
    const c = this.ctx;
    const out = this.out(null, 0.3);
    this.click(out, c.currentTime, 1800, 0.5);
    if (shell) return;
    for (let k = 0; k < 7; k++) this.click(out, c.currentTime + 0.12 + k * 0.05 + Math.random() * 0.03, 2600 + Math.random() * 1600, 0.25);
  }

  /** One shotgun shell going in. */
  shell() {
    if (!this.ok('shell', 0.05)) return;
    const out = this.out(null, 0.35);
    this.click(out, this.ctx.currentTime, 900, 0.8);
    this.click(out, this.ctx.currentTime + 0.06, 1400, 0.5);
  }

  /** Reload done: a solid clack. */
  reloaded() {
    if (!this.ok('reloaded', 0.1)) return;
    const out = this.out(null, 0.4);
    this.click(out, this.ctx.currentTime, 700, 1);
    this.click(out, this.ctx.currentTime + 0.07, 1500, 0.7);
  }

  /** Dry fire. */
  empty() {
    if (!this.ok('empty', 0.2)) return;
    this.click(this.out(null, 0.3), this.ctx.currentTime, 3000, 0.6);
  }

  /** Picking up a new gun. */
  equip() {
    if (!this.ok('equip', 0.2)) return;
    const out = this.out(null, 0.35);
    const t = this.ctx.currentTime;
    this.click(out, t, 600, 1);
    this.click(out, t + 0.12, 1100, 0.8);
    this.click(out, t + 0.2, 2200, 0.6);
  }

  /** A short filtered noise tick. */
  click(out, t, freq, amp) {
    const c = this.ctx;
    const n = this.noiseSrc();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    this.env(g.gain, t, 0.001, amp, 0.035);
    n.connect(bp).connect(g).connect(out);
    this.voices++;
    n.onended = () => this.voices--;
    n.start(c.currentTime);
    n.stop(t + 0.06);
  }

  /** Headshot: a bright helmet "tonk" (rats wear headbands, but still). */
  headshot(pos) {
    if (!this.ok('headshot', 0.06)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(null, 0.32);
    for (const [f, a] of [[1320, 1], [1980, 0.5], [2970, 0.25]]) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.94, t + 0.18);
      const g = c.createGain();
      this.env(g.gain, t, 0.002, a, 0.2);
      o.connect(g).connect(out);
      this.track(o, 0.25);
    }
  }

  /** A fanfare when the level-up hand holds something special. */
  rarity(r) {
    if (r < 2 || !this.ok('rarity', 0.5)) return;
    const notes = [
      [880, 1108.73, 1318.51],
      [880, 1108.73, 1318.51, 1760],
      [659.25, 880, 1108.73, 1318.51, 1760, 2217.46],
    ][r - 2];
    this.arp(notes, 0.06, 'triangle', 0.18, 0.35);
  }

  /** A synergy or fusion clicks into place: a rising major arpeggio with a sparkle on top. */
  synergy() {
    if (!this.ok('synergy', 0.3)) return;
    this.arp([440, 554.37, 659.25, 880, 1108.73, 1760], 0.055, 'triangle', 0.22, 0.4);
    this.arp([1760, 2217.46, 2637.02], 0.11, 'sine', 0.1, 0.5);
  }

  /** A rat's gun: a smaller, higher "pff-tok". */
  enemyShoot(pos) {
    if (!this.ok('eshoot', 0.04)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.6, 4);
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.06);
    const og = c.createGain();
    this.env(og.gain, t, 0.002, 0.7, 0.07);
    o.connect(og).connect(out);
    this.track(o, 0.1);
    const n = this.noiseSrc();
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3000;
    const ng = c.createGain();
    this.env(ng.gain, t, 0.001, 0.35, 0.05);
    n.connect(hp).connect(ng).connect(out);
    this.track(n, 0.08);
  }

  /** One tone sliding from f0 to f1, positioned: what the variants' sounds are built from. */
  tone(pos, { type = 'sine', f0, f1, dur, gain, attack = 0.01, ref = 4, wobble = 0, depth = 0 }) {
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    if (wobble) {
      const lfo = c.createOscillator();
      lfo.frequency.value = wobble;
      const lg = c.createGain();
      lg.gain.value = f0 * depth;
      lfo.connect(lg).connect(o.frequency);
      this.track(lfo, dur + 0.05);
    }
    const g = c.createGain();
    this.env(g.gain, t, attack, 1, Math.max(0.02, dur - attack));
    o.connect(g).connect(this.out(pos, gain, ref));
    this.track(o, dur + 0.05);
  }

  /** A burst of noise through a filter sliding from f0 to f1, positioned. */
  whoosh(pos, { type = 'lowpass', f0, f1, dur, gain, ref = 4, q = 1 }) {
    const c = this.ctx;
    const t = c.currentTime;
    const n = this.noiseSrc();
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    this.env(g.gain, t, 0.003, 1, dur);
    n.connect(f).connect(g).connect(this.out(pos, gain, ref));
    this.track(n, dur + 0.05);
  }

  /** A Sniper Rat or Laser Alien charging up: a rising whine, so you know before you see it. */
  charge(pos, dur) {
    if (!this.ok('charge', 0.1)) return;
    this.tone(pos, { type: 'triangle', f0: 380, f1: 1500, dur, gain: 0.3, attack: dur * 0.8, ref: 7, wobble: 14, depth: 0.04 });
  }

  /** The Sniper Rat's shot: a sharp crack with a thump under it. */
  enemySnipe(pos) {
    if (!this.ok('esnipe', 0.05)) return;
    this.whoosh(pos, { type: 'bandpass', f0: 4200, f1: 700, dur: 0.16, gain: 1.1, ref: 8 });
    this.tone(pos, { f0: 240, f1: 45, dur: 0.22, gain: 0.9, attack: 0.003, ref: 8 });
  }

  /** A Bin Lid Rat's blunderbuss. */
  enemyBlast(pos) {
    if (!this.ok('eblast', 0.05)) return;
    this.whoosh(pos, { f0: 2200, f1: 260, dur: 0.24, gain: 0.9, ref: 5 });
    this.tone(pos, { f0: 170, f1: 42, dur: 0.2, gain: 0.8, attack: 0.003, ref: 5 });
  }

  /** The laser beam: a buzz, played a slice at a time for as long as it's on. */
  laser(pos) {
    if (!this.ok('laser', 0.08)) return;
    this.tone(pos, { type: 'sawtooth', f0: 185, f1: 170, dur: 0.28, gain: 0.22, attack: 0.03, ref: 5, wobble: 47, depth: 0.12 });
    this.tone(pos, { type: 'square', f0: 742, f1: 690, dur: 0.28, gain: 0.06, attack: 0.03, ref: 5, wobble: 31, depth: 0.05 });
  }

  /** The Piranha's barrels spinning up. */
  spinUp(pos, dur) {
    if (!this.ok('spinup', 0.1)) return;
    this.tone(pos, { type: 'sawtooth', f0: 60, f1: 340, dur, gain: 0.2, attack: dur * 0.7, ref: 5 });
  }

  /** A Pufferfish that has seen you. */
  shriek(pos, pitch) {
    if (!this.ok('shriek', 0.15)) return;
    this.tone(pos, { type: 'sawtooth', f0: 620 * pitch, f1: 1500 * pitch, dur: 0.55, gain: 0.4, attack: 0.04, ref: 8, wobble: 31, depth: 0.14 });
    this.whoosh(pos, { type: 'bandpass', f0: 1800, f1: 4200, dur: 0.5, gain: 0.4, ref: 8, q: 4 });
  }

  /** A Pufferfish swelling up: a balloon about to go. */
  swell(pos, dur) {
    if (!this.ok('swell', 0.08)) return;
    this.tone(pos, { f0: 220, f1: 980, dur, gain: 0.45, attack: dur * 0.6, ref: 5, wobble: 22, depth: 0.1 });
    this.whoosh(pos, { type: 'bandpass', f0: 900, f1: 3800, dur, gain: 0.35, ref: 5, q: 3 });
  }

  /** ...and going. */
  burst(pos) {
    if (!this.ok('burst', 0.05)) return;
    this.whoosh(pos, { f0: 5200, f1: 160, dur: 0.4, gain: 1.2, ref: 6 });
    this.tone(pos, { f0: 190, f1: 34, dur: 0.35, gain: 1, attack: 0.003, ref: 6 });
  }

  /** Paint bouncing off a dustbin lid. */
  clang(pos) {
    if (!this.ok('clang', 0.06)) return;
    for (const [f, a] of [[512, 0.3], [1187, 0.18], [1913, 0.1]]) this.tone(pos, { type: 'triangle', f0: f, f1: f * 0.97, dur: 0.28, gain: a, attack: 0.002 });
  }

  /** A force field taking a hit. */
  shieldHit(pos) {
    if (!this.ok('shieldhit', 0.06)) return;
    this.tone(pos, { f0: 1250, f1: 720, dur: 0.14, gain: 0.25, attack: 0.003, wobble: 60, depth: 0.1 });
  }

  /** ...and giving way. */
  shieldBreak(pos) {
    if (!this.ok('shieldbreak', 0.06)) return;
    this.tone(pos, { type: 'triangle', f0: 1700, f1: 190, dur: 0.35, gain: 0.45, attack: 0.003, ref: 5 });
    this.whoosh(pos, { type: 'highpass', f0: 2400, f1: 5200, dur: 0.25, gain: 0.35, ref: 5 });
  }

  /** Wet paint hitting something. `big` for kills. */
  splat(pos, big = false) {
    if (!this.ok(big ? 'bigsplat' : 'splat', big ? 0.02 : 0.045)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, big ? 1.1 : 0.5, 3);
    const n = this.noiseSrc();
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    const f0 = (big ? 2200 : 3200) * (0.8 + Math.random() * 0.4);
    lp.frequency.setValueAtTime(f0, t);
    lp.frequency.exponentialRampToValueAtTime(big ? 180 : 300, t + (big ? 0.3 : 0.14));
    lp.Q.value = 3;
    const ng = c.createGain();
    this.env(ng.gain, t, 0.003, 1, big ? 0.32 : 0.13);
    n.connect(lp).connect(ng).connect(out);
    this.track(n, big ? 0.4 : 0.2);
    // A little "plip" bubble.
    const o = c.createOscillator();
    o.type = 'sine';
    const p0 = (big ? 300 : 500) * (0.8 + Math.random() * 0.5);
    o.frequency.setValueAtTime(p0, t);
    o.frequency.exponentialRampToValueAtTime(p0 * 2.2, t + 0.05);
    const og = c.createGain();
    this.env(og.gain, t, 0.002, big ? 0.35 : 0.2, 0.06);
    o.connect(og).connect(out);
    this.track(o, 0.1);
  }

  /** A rat squeak; `pitch` varies per rat. `long` for the death "eeeek". */
  squeak(pos, pitch = 1, long = false) {
    if (!this.ok(long ? 'eek' : 'squeak', long ? 0.03 : 0.06)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const dur = long ? 0.42 : 0.13 + Math.random() * 0.06;
    const out = this.out(pos, long ? 0.4 : 0.28, 4);
    const o = c.createOscillator();
    o.type = 'sawtooth';
    const f = 2300 * pitch * (0.9 + Math.random() * 0.2);
    o.frequency.setValueAtTime(f * 0.8, t);
    o.frequency.exponentialRampToValueAtTime(f * 1.25, t + dur * 0.3);
    o.frequency.exponentialRampToValueAtTime(f * (long ? 0.45 : 0.9), t + dur);
    // Vibrato makes it sound alive.
    const lfo = c.createOscillator();
    lfo.frequency.value = long ? 28 : 40;
    const lg = c.createGain();
    lg.gain.value = f * 0.06;
    lfo.connect(lg).connect(o.frequency);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f * 1.1;
    bp.Q.value = 2;
    const g = c.createGain();
    this.env(g.gain, t, 0.01, 1, dur);
    o.connect(bp).connect(g).connect(out);
    this.track(o, dur + 0.05);
    this.track(lfo, dur + 0.05);
  }

  /**
   * A fish getting hit: a wet, bubbly "glub" (a sine that wobbles fast and
   * drops). `long` for the death gargle.
   */
  glub(pos, pitch = 1, long = false) {
    if (!this.ok(long ? 'gargle' : 'glub', long ? 0.03 : 0.06)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const dur = long ? 0.6 : 0.16 + Math.random() * 0.06;
    const out = this.out(pos, long ? 0.55 : 0.4, 4);
    const f = 420 * pitch * (0.9 + Math.random() * 0.2);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.3, t);
    o.frequency.exponentialRampToValueAtTime(f * (long ? 0.35 : 0.7), t + dur);
    // Bubbles: a fast, deep wobble on the pitch.
    const lfo = c.createOscillator();
    lfo.frequency.value = long ? 18 : 26;
    const lg = c.createGain();
    lg.gain.value = f * 0.35;
    lfo.connect(lg).connect(o.frequency);
    const g = c.createGain();
    this.env(g.gain, t, 0.008, 1, dur);
    o.connect(g).connect(out);
    this.track(o, dur + 0.05);
    this.track(lfo, dur + 0.05);
    if (long) {
      // A last gasp of bubbles.
      for (let k = 0; k < 5; k++) this.bubble(out, t + 0.1 + k * 0.08, f * (1.5 + Math.random()));
    }
  }

  /** One small bubble pop: a quick rising sine blip. */
  bubble(out, t, f) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 2.2, t + 0.05);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    this.env(g.gain, t, 0.004, 0.5, 0.06);
    o.connect(g).connect(out);
    this.voices++;
    o.onended = () => this.voices--;
    o.start(c.currentTime);
    o.stop(t + 0.08);
  }

  /** Rabid fish chatter: teeth gnashing and a gurgling snarl. */
  gnash(pos, pitch = 1) {
    if (!this.ok('gnash', 0.25)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.3, 4);
    // Snarl: a growly sawtooth through a low-pass, with tremolo.
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 95 * pitch;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    const g = c.createGain();
    this.env(g.gain, t, 0.03, 0.6, 0.45);
    const trem = c.createOscillator();
    trem.frequency.value = 22;
    const tg = c.createGain();
    tg.gain.value = 0.4;
    trem.connect(tg).connect(g.gain);
    o.connect(lp).connect(g).connect(out);
    this.track(o, 0.5);
    this.track(trem, 0.5);
    // Teeth: three sharp clacks.
    for (let k = 0; k < 3; k++) this.click(out, t + 0.05 + k * 0.11, 3200 + Math.random() * 800, 0.9);
  }

  /** Quiet rat chatter, a couple of quick chirps. */
  chitter(pos, pitch = 1) {
    if (!this.ok('chitter', 0.25)) return;
    const c = this.ctx;
    const out = this.out(pos, 0.12, 3);
    for (let k = 0; k < 3; k++) {
      const t = c.currentTime + k * 0.07;
      const o = c.createOscillator();
      o.type = 'square';
      const f = 3000 * pitch * (0.85 + Math.random() * 0.3);
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.7, t + 0.04);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, c.currentTime);
      this.env(g.gain, t, 0.004, 0.6, 0.04);
      o.connect(g).connect(out);
      this.voices++;
      o.onended = () => this.voices--;
      o.start(c.currentTime);
      o.stop(t + 0.06);
    }
  }

  /** You've been hit: a muffled thud. */
  /** An alien getting hit: a slippery electronic warble. `long` for the death wail. */
  warble(pos, pitch = 1, long = false) {
    if (!this.ok(long ? 'wail' : 'warble', long ? 0.03 : 0.06)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const dur = long ? 0.75 : 0.2 + Math.random() * 0.06;
    const out = this.out(pos, long ? 0.32 : 0.24, 4);
    const f = 760 * pitch * (0.9 + Math.random() * 0.2);
    // Two detuned voices beating against each other, like a cheap theremin.
    for (const [mult, amp] of [[1, 0.8], [1.51, 0.4]]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f * mult * 0.7, t);
      o.frequency.exponentialRampToValueAtTime(f * mult * 1.5, t + dur * 0.25);
      o.frequency.exponentialRampToValueAtTime(f * mult * (long ? 0.22 : 0.8), t + dur);
      const lfo = c.createOscillator();
      lfo.frequency.value = long ? 13 : 24;
      const lg = c.createGain();
      lg.gain.value = f * 0.22;
      lfo.connect(lg).connect(o.frequency);
      const g = c.createGain();
      this.env(g.gain, t, 0.01, amp, dur);
      o.connect(g).connect(out);
      this.track(o, dur + 0.05);
      this.track(lfo, dur + 0.05);
    }
  }

  /** Alien chatter: a quick run of blips and pops, as if it were saying something. */
  babble(pos, pitch = 1) {
    if (!this.ok('babble', 0.25)) return;
    const c = this.ctx;
    const out = this.out(pos, 0.2, 4);
    const n = 4 + ((Math.random() * 4) | 0);
    let t = c.currentTime;
    for (let k = 0; k < n; k++) {
      const len = 0.05 + Math.random() * 0.07;
      const f = (350 + Math.random() * 700) * pitch;
      const o = c.createOscillator();
      o.type = k % 2 ? 'square' : 'triangle';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.7 : 0.6), t + len);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, c.currentTime);
      this.env(g.gain, t, 0.006, k % 2 ? 0.3 : 0.8, len);
      o.connect(g).connect(out);
      this.voices++;
      o.onended = () => this.voices--;
      o.start(c.currentTime);
      o.stop(t + len + 0.03);
      t += len + 0.02 + Math.random() * 0.03;
    }
  }

  hurt() {
    if (!this.ok('hurt', 0.08)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(null, 0.8);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.18);
    const g = c.createGain();
    this.env(g.gain, t, 0.003, 1, 0.2);
    o.connect(g).connect(out);
    this.track(o, 0.25);
    this.splat(null);
  }

  /** XP pickup: a blip that climbs while you keep collecting. */
  pickup() {
    if (!this.ok('pickup', 0.035)) return;
    const c = this.ctx;
    const t = c.currentTime;
    this.combo = t - (this.comboT ?? 0) < 0.6 ? Math.min((this.combo ?? 0) + 1, 14) : 0;
    this.comboT = t;
    const f = 660 * Math.pow(2, this.combo / 12);
    const out = this.out(null, 0.22);
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f, t);
    o.frequency.setValueAtTime(f * 1.5, t + 0.04);
    const g = c.createGain();
    this.env(g.gain, t, 0.004, 1, 0.12);
    o.connect(g).connect(out);
    this.track(o, 0.16);
  }

  /** Health jug: glug glug. */
  heal() {
    if (!this.ok('heal', 0.2)) return;
    const c = this.ctx;
    const out = this.out(null, 0.35);
    for (let k = 0; k < 3; k++) {
      const t = c.currentTime + k * 0.11;
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(220 + k * 40, t);
      o.frequency.exponentialRampToValueAtTime(520 + k * 60, t + 0.08);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, c.currentTime);
      this.env(g.gain, t, 0.01, 1, 0.08);
      o.connect(g).connect(out);
      this.voices++;
      o.onended = () => this.voices--;
      o.start(c.currentTime);
      o.stop(t + 0.12);
    }
  }

  /** Level up: a bright rising arpeggio. */
  levelUp() {
    if (!this.ok('levelup', 0.3)) return;
    this.arp([523.25, 659.25, 783.99, 1046.5], 0.08, 'triangle', 0.3);
  }

  /** Picking a card. */
  select() {
    if (!this.ok('select', 0.1)) return;
    this.arp([783.99, 1174.66], 0.06, 'square', 0.12);
  }

  gameOver() {
    if (!this.ok('gameover', 1)) return;
    this.arp([392, 311.13, 261.63, 196], 0.22, 'triangle', 0.35, 0.4);
  }

  arp(notes, step, type, gain, len = 0.18) {
    const c = this.ctx;
    const out = this.out(null, gain);
    notes.forEach((f, k) => {
      const t = c.currentTime + k * step;
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, c.currentTime);
      this.env(g.gain, t, 0.008, 1, len);
      o.connect(g).connect(out);
      this.voices++;
      o.onended = () => this.voices--;
      o.start(c.currentTime);
      o.stop(t + len + 0.05);
    });
  }

  // ------------------------------------------------------------ trains

  /**
   * A running train: rumble and wheel clacks that follow the train. Returns a
   * handle; call update(pos, speed) each frame and stop() when it leaves.
   */
  trainLoop() {
    if (!this.ctx) return null;
    const c = this.ctx;
    const n = this.noiseSrc();
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 150;
    lp.Q.value = 0.7;
    const body = c.createGain();
    body.gain.value = 0;
    // Clacks: a square LFO ducks the rumble in time with the rail joints.
    const clack = c.createGain();
    clack.gain.value = 0.75;
    const lfo = c.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 0.1;
    const depth = c.createGain();
    depth.gain.value = 0.25;
    lfo.connect(depth).connect(clack.gain);
    // A motor whine that rises with speed.
    const whine = c.createOscillator();
    whine.type = 'sawtooth';
    whine.frequency.value = 80;
    const wf = c.createBiquadFilter();
    wf.type = 'bandpass';
    wf.Q.value = 4;
    wf.frequency.value = 400;
    const wg = c.createGain();
    wg.gain.value = 0;
    const out = c.createGain();
    const pan = c.createPanner();
    pan.panningModel = 'equalpower';
    pan.distanceModel = 'inverse';
    pan.refDistance = 6;
    pan.rolloffFactor = 1;
    n.connect(lp).connect(clack).connect(body).connect(out);
    whine.connect(wf).connect(wg).connect(out);
    out.connect(pan).connect(this.ambBus);
    n.start();
    lfo.start();
    whine.start();
    return {
      update: (pos, speed) => {
        const t = c.currentTime;
        pan.positionX.setTargetAtTime(pos.x, t, 0.05);
        pan.positionY.setTargetAtTime(pos.y, t, 0.05);
        pan.positionZ.setTargetAtTime(pos.z, t, 0.05);
        const v = Math.min(1, speed / 14);
        body.gain.setTargetAtTime(0.12 + v * 1.6, t, 0.1);
        lp.frequency.setTargetAtTime(140 + v * 520, t, 0.1);
        lfo.frequency.setTargetAtTime(Math.max(0.1, speed / 1.8), t, 0.1);
        whine.frequency.setTargetAtTime(60 + v * 260, t, 0.1);
        wf.frequency.setTargetAtTime(300 + v * 900, t, 0.1);
        wg.gain.setTargetAtTime(speed > 0.2 ? 0.05 + v * 0.06 : 0.015, t, 0.2);
      },
      stop: () => {
        const t = c.currentTime;
        out.gain.setTargetAtTime(0, t, 0.3);
        for (const node of [n, lfo, whine]) node.stop(t + 1.5);
      },
    };
  }

  /** Brake squeal as a train pulls in. */
  brakes(pos) {
    if (!this.ok('brakes', 2)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.1, 8);
    for (const f of [2950, 3320]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 0.94, t + 3);
      const lfo = c.createOscillator();
      lfo.frequency.value = 7 + Math.random() * 4;
      const lg = c.createGain();
      lg.gain.value = f * 0.01;
      lfo.connect(lg).connect(o.frequency);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + 0.4);
      g.gain.setValueAtTime(1, t + 2.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
      o.connect(g).connect(out);
      this.track(o, 3.3);
      this.track(lfo, 3.3);
    }
  }

  /** Door chime: "ding-dong" when opening, a falling triple when about to close. */
  chime(pos, closing = false) {
    if (!this.ok(closing ? 'chimeC' : 'chimeO', 1)) return;
    const notes = closing ? [987.77, 783.99, 659.25] : [659.25, 523.25];
    const c = this.ctx;
    const out = this.out(pos, 0.35, 10);
    notes.forEach((f, k) => {
      const t = c.currentTime + k * (closing ? 0.28 : 0.45);
      for (const [mult, amp] of [[1, 1], [2.01, 0.25]]) {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * mult;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, c.currentTime);
        this.env(g.gain, t, 0.005, amp, 1.1);
        o.connect(g).connect(out);
        this.voices++;
        o.onended = () => this.voices--;
        o.start(c.currentTime);
        o.stop(t + 1.2);
      }
    });
  }

  /** Pneumatic door hiss. */
  hiss(pos) {
    if (!this.ok('hiss', 0.5)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.35, 6);
    const n = this.noiseSrc();
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    n.connect(hp).connect(g).connect(out);
    this.track(n, 1);
  }

  /** Train horn, for anyone standing on the tracks. */
  horn(pos) {
    if (!this.ok('horn', 2.5)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.45, 12);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1600;
    lp.connect(out);
    for (const f of [311.13, 369.99, 466.16]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.05);
      g.gain.setValueAtTime(0.3, t + 1.0);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
      o.connect(g).connect(lp);
      this.track(o, 1.3);
    }
  }

  /** Room tone: low rumble, fluorescent hum, and now and then a distant train. */
  // ------------------------------------------------------ the space hangar

  /** The blast doors' alarm: one two-tone "aaoogah" (call it every frame; it paces itself). */
  klaxon(pos) {
    if (!this.ok('klaxon', 1.05)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.22, 9);
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(330, t);
    o.frequency.setValueAtTime(247, t + 0.35);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.8, t + 0.03);
    g.gain.setValueAtTime(0.8, t + 0.62);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    o.connect(lp).connect(g).connect(out);
    this.track(o, 0.8);
  }

  /** A blast door grinding open or shut, for `dur` seconds. */
  blastDoor(pos, dur) {
    if (!this.ok('blastDoor', 0.5)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.9, 8);
    const shape = (param, peak) => {
      param.setValueAtTime(0.0001, t);
      param.exponentialRampToValueAtTime(peak, t + 0.25);
      param.setValueAtTime(peak, t + dur - 0.3);
      param.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);
    };
    const n = this.noiseSrc();
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    const ng = c.createGain();
    shape(ng.gain, 1);
    n.connect(lp).connect(ng).connect(out);
    this.track(n, dur + 0.2);
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(48, t);
    o.frequency.linearRampToValueAtTime(62, t + dur * 0.5);
    o.frequency.linearRampToValueAtTime(44, t + dur);
    const of = c.createBiquadFilter();
    of.type = 'lowpass';
    of.frequency.value = 260;
    const og = c.createGain();
    shape(og.gain, 0.5);
    o.connect(of).connect(og).connect(out);
    this.track(o, dur + 0.2);
  }

  /** Something very heavy coming to rest. */
  clunk(pos) {
    if (!this.ok('clunk', 0.2)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.9, 8);
    const o = c.createOscillator();
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.3);
    const g = c.createGain();
    this.env(g.gain, t, 0.004, 1, 0.4);
    o.connect(g).connect(out);
    this.track(o, 0.5);
    this.click(out, t + 0.01, 900, 0.8);
    this.click(out, t + 0.09, 1400, 0.4);
  }

  /** A teleport beam: a rising shimmer. */
  beam(pos) {
    if (!this.ok('beam', 0.12)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.2, 5);
    for (const [f, d] of [[420, 0], [633, 0.05], [851, 0.1]]) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 2.4, t + 0.8 + d);
      const trem = c.createOscillator();
      trem.frequency.value = 19 + d * 60;
      const tg = c.createGain();
      tg.gain.value = 0.2;
      const g = c.createGain();
      this.env(g.gain, t, 0.12, 0.45, 0.75);
      trem.connect(tg).connect(g.gain);
      o.connect(g).connect(out);
      this.track(o, 0.95);
      this.track(trem, 0.95);
    }
  }

  /** The saucer's wobbling hum. Returns { update(pos, speed), stop() }. */
  saucerLoop() {
    return this.hum([[92, 'triangle', 0.55], [138.5, 'sine', 0.4], [277, 'sine', 0.14]], { wobble: 5.5, depth: 7, gain: 0.5, ref: 5, rise: 0.035 });
  }

  /** The lift's motor. */
  liftLoop() {
    return this.hum([[74, 'sawtooth', 0.14], [148, 'triangle', 0.2]], { wobble: 11, depth: 1.5, gain: 0.55, ref: 3, rise: 0.12 });
  }

  /** A looping hum of a few wobbling tones at [frequency, wave, amplitude], rising with speed. */
  hum(tones, { wobble, depth, gain, ref, rise }) {
    if (!this.ctx) return null;
    const c = this.ctx;
    const lfo = c.createOscillator();
    lfo.frequency.value = wobble;
    const lg = c.createGain();
    lg.gain.value = depth;
    lfo.connect(lg);
    const out = c.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(gain, c.currentTime, 0.4);
    const pan = c.createPanner();
    pan.panningModel = 'equalpower';
    pan.distanceModel = 'inverse';
    pan.refDistance = ref;
    pan.rolloffFactor = 1;
    out.connect(pan).connect(this.ambBus);
    const oscs = tones.map(([f, type, amp]) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      lg.connect(o.frequency);
      const g = c.createGain();
      g.gain.value = amp;
      o.connect(g).connect(out);
      o.start();
      return [o, f];
    });
    lfo.start();
    return {
      update: (pos, speed) => {
        const t = c.currentTime;
        pan.positionX.setTargetAtTime(pos.x, t, 0.05);
        pan.positionY.setTargetAtTime(pos.y, t, 0.05);
        pan.positionZ.setTargetAtTime(pos.z, t, 0.05);
        for (const [o, f] of oscs) o.frequency.setTargetAtTime(f * (1 + speed * rise), t, 0.15);
      },
      stop: () => {
        const t = c.currentTime;
        out.gain.setTargetAtTime(0, t, 0.25);
        for (const o of [lfo, ...oscs.map(([osc]) => osc)]) o.stop(t + 1.5);
      },
    };
  }

  /** The station's hull settling: a long, low metal groan, far off. */
  hullGroan() {
    const c = this.ctx;
    const t = c.currentTime;
    const dur = 2.5 + Math.random() * 2;
    const f = 55 + Math.random() * 40;
    for (const [mult, amp] of [[1, 0.2], [2.76, 0.05]]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f * mult, t);
      o.frequency.linearRampToValueAtTime(f * mult * (0.7 + Math.random() * 0.5), t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp, t + dur * 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.ambBus);
      this.track(o, dur + 0.1);
    }
  }

  startAmbience() {
    const c = this.ctx;
    // Rumble: filtered noise.
    const n = this.noiseSrc();
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 160;
    const ng = c.createGain();
    ng.gain.value = 0.35;
    n.connect(lp).connect(ng).connect(this.ambBus);
    n.start();
    // Mains hum from the strip lights.
    for (const [f, a] of [[60, 0.025], [120, 0.018], [180, 0.006]]) {
      const o = c.createOscillator();
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = a;
      o.connect(g).connect(this.ambBus);
      o.start();
    }
    // Now and then: a distant train (subway), splashes and drips echoing
    // round the pool hall, or the space station's hull groaning.
    const event = () => {
      if (!this.muted) {
        if (this.ambience === 'pool') this.poolEcho();
        else if (this.ambience === 'hangar') this.hullGroan();
        else this.distantTrain();
      }
      const often = this.ambience !== 'subway';
      this.trainTimer = setTimeout(event, often ? 6000 + Math.random() * 9000 : 25000 + Math.random() * 35000);
    };
    this.trainTimer = setTimeout(event, 8000);
  }

  /** Riding a water slide: a rushing, swooshing hiss over `dur` seconds. */
  slide(dur) {
    if (!this.ok('slide', 1)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const n = this.noiseSrc();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(500, t);
    bp.frequency.linearRampToValueAtTime(1400, t + dur * 0.6);
    bp.frequency.linearRampToValueAtTime(900, t + dur);
    // Swooshes as you round the bends.
    const lfo = c.createOscillator();
    lfo.frequency.value = 1.6;
    const lg = c.createGain();
    lg.gain.value = 300;
    lfo.connect(lg).connect(bp.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.3);
    g.gain.setValueAtTime(0.35, t + dur - 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(bp).connect(g).connect(this.out(null, 1));
    this.track(n, dur + 0.05);
    this.track(lfo, dur + 0.05);
  }

  /** A big splash: landing in the pool. */
  splash(pos) {
    if (!this.ok('splash', 0.3)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = this.out(pos, 0.9, 5);
    const n = this.noiseSrc();
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3000, t);
    lp.frequency.exponentialRampToValueAtTime(400, t + 0.7);
    const g = c.createGain();
    this.env(g.gain, t, 0.01, 0.9, 0.7);
    n.connect(lp).connect(g).connect(out);
    this.track(n, 0.8);
    for (let k = 0; k < 6; k++) this.bubble(out, t + 0.15 + k * 0.07, 500 + Math.random() * 700);
  }

  /** Which level's background sounds to play: 'subway' or 'pool'. */
  setAmbience(kind) {
    this.ambience = kind;
  }

  /** Pool hall: a far-off splash, then drips, all with a long tiled echo. */
  poolEcho() {
    const c = this.ctx;
    const t = c.currentTime;
    const out = c.createGain();
    out.gain.value = 0.5;
    // A cheap echo: a feedback delay.
    const delay = c.createDelay(1);
    delay.delayTime.value = 0.23;
    const fb = c.createGain();
    fb.gain.value = 0.45;
    out.connect(this.ambBus);
    out.connect(delay).connect(fb).connect(delay);
    delay.connect(this.ambBus);
    if (Math.random() < 0.6) {
      const n = this.noiseSrc();
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(900, t);
      bp.frequency.exponentialRampToValueAtTime(300, t + 0.5);
      const g = c.createGain();
      this.env(g.gain, t, 0.01, 0.35, 0.5);
      n.connect(bp).connect(g).connect(out);
      n.start(t);
      n.stop(t + 0.6);
    }
    for (let k = 0; k < 3; k++) {
      const at = t + 0.4 + k * (0.5 + Math.random() * 0.6);
      const o = c.createOscillator();
      o.type = 'sine';
      const f = 900 + Math.random() * 900;
      o.frequency.setValueAtTime(f, at);
      o.frequency.exponentialRampToValueAtTime(f * 1.8, at + 0.04);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      this.env(g.gain, at, 0.003, 0.25, 0.08);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(at + 0.1);
    }
  }

  distantTrain() {
    const c = this.ctx;
    const t = c.currentTime;
    const dur = 9;
    const n = this.noiseSrc();
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(120, t);
    lp.frequency.linearRampToValueAtTime(420, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(120, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // Wheels clacking over rail joints.
    const clack = c.createGain();
    clack.gain.value = 0;
    const lfo = c.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 3.2;
    const lfoGain = c.createGain();
    lfoGain.gain.value = 0.35;
    lfo.connect(lfoGain).connect(clack.gain);
    n.connect(lp).connect(g).connect(clack).connect(this.ambBus);
    n.connect(lp); // dry rumble too
    const dry = c.createGain();
    dry.gain.value = 0.6;
    g.connect(dry).connect(this.ambBus);
    n.start(t);
    n.stop(t + dur);
    lfo.start(t);
    lfo.stop(t + dur);
  }
}

export const sfx = new Sfx();
