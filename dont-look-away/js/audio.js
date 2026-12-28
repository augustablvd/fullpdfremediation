// Orchestral-noir score, synthesised live: strings, upright bass, brushes, vibraphone, theremin.
'use strict';
const Snd = {
  ctx: null, track: null, want: null, next: 0, step: 0,
  wake() { if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return; try { const c = this.ctx = new A(); this.out = c.createDynamicsCompressor(); this.out.connect(c.destination); this.mus = c.createGain(); this.fx = c.createGain(); this.bus = c.createGain(); this.bus.connect(this.mus);
      const d = c.createConvolver(), n = c.sampleRate * 2.2 | 0, ir = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const a = ir.getChannelData(ch); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; } d.buffer = ir; const wet = c.createGain(); wet.gain.value = .32; this.bus.connect(d); d.connect(wet); wet.connect(this.mus); this.fx.connect(this.out); this.mus.connect(this.out); const fw = c.createGain(); fw.gain.value = .2; this.fx.connect(fw); fw.connect(d);
      const nb = this.nb = c.createBuffer(1, c.sampleRate, c.sampleRate), q = nb.getChannelData(0); for (let i = 0; i < q.length; i++) q[i] = Math.random() * 2 - 1; this.vol(); if (this.want) this.play(this.want, true); } catch (e) { this.ctx = null; } },
  vol() { if (!this.ctx) return; this.mus.gain.value = opt.music / 10 * .5; this.fx.gain.value = opt.sfx / 10 * .6; },
  f: m => 440 * 2 ** ((m - 69) / 12),
  env(g, t, a, v, h, r) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.setValueAtTime(v, t + a + h); g.gain.exponentialRampToValueAtTime(.0001, t + a + h + r); },
  osc(type, f, t, dur, v, o = {}) { const c = this.ctx, s = c.createOscillator(), g = c.createGain(); s.type = type; s.frequency.setValueAtTime(f, t); if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || dur)); if (o.det) s.detune.value = o.det; const a = o.a ?? .01, r = o.r ?? .2; this.env(g, t, a, v, Math.max(0, dur - a), r); let n = s; if (o.lp) { const l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.setValueAtTime(o.lp, t); if (o.lpTo) l.frequency.linearRampToValueAtTime(o.lpTo, t + dur); l.Q.value = o.q || .6; s.connect(l); n = l; } n.connect(g); g.connect(o.fx ? this.fx : this.bus); if (o.vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = o.vr || 5.5; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * o.vib, t + .4); l.connect(lg); lg.connect(s.frequency); l.start(t); l.stop(t + dur + r + .1); } s.start(t); s.stop(t + dur + r + .1); },
  noise(t, dur, v, o = {}) { const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), b = c.createBiquadFilter(); s.buffer = this.nb; s.loop = true; b.type = o.type || 'bandpass'; b.frequency.setValueAtTime(o.f || 5000, t); if (o.to) b.frequency.exponentialRampToValueAtTime(o.to, t + dur); b.Q.value = o.q || .8; this.env(g, t, o.a ?? .005, v, Math.max(0, dur - (o.a ?? .005)), o.r ?? .06); s.connect(b); b.connect(g); g.connect(o.fx ? this.fx : this.bus); s.start(t, Math.random() * .5); s.stop(t + dur + (o.r ?? .06) + .1); },
  strings(ns, t, d, v = .03, lp = 1100) { for (const n of ns) for (const k of [-7, 6]) this.osc('sawtooth', this.f(n), t, d, v, { a: Math.min(.7, d * .4), r: .9, det: k, lp, lpTo: lp * 1.4, vib: .003 }); },
  bass(n, t, d, v = .2) { this.osc('triangle', this.f(n), t, d * .5, v, { a: .008, r: .28, lp: 700 }); this.noise(t, .015, v * .2, { f: 900 }); },
  vibes(n, t, v = .07) { this.osc('sine', this.f(n), t, .05, v, { a: .003, r: 1.4 }); this.osc('sine', this.f(n) * 4, t, .02, v * .25, { a: .002, r: .3 }); },
  ther(n, n2, t, d, v = .06) { this.osc('sine', this.f(n), t, d, v, { a: .25, r: .5, to: this.f(n2), glide: d * .5, vib: .022, vr: 6.2 }); },
  brush(t, v = .05) { this.noise(t, .13, v, { f: 3200, to: 6500, a: .05, q: .5, r: .08 }); }, tick(t, v = .02) { this.noise(t, .02, v, { f: 9000, type: 'highpass' }); },
  // chord: [bass, ...voices]; tracks describe tempo, harmony, a melody, and which players sit in
  T: {
    title: { bpm: 76, sw: .1, ch: [[38, 57, 60, 65], [38, 58, 62, 65], [43, 58, 62, 67], [45, 55, 61, 64]], mel: [74, , , 77, , 76, , , 74, , 73, , 70, , , , 72, , , 70, , 67, , , 69, , , , , , , ,], s: .034, br: 1, v: 1, th: .4 },
    lot: { bpm: 92, sw: .2, ch: [[40, 55, 59, 62], [45, 55, 60, 64], [42, 57, 60, 64], [47, 57, 61, 66]], mel: [71, , 74, , , 71, , 69, , , 67, , 64, , , , , , 66, , 69, , , 72, , 70, , , , , , ,], walk: 1, br: 1, v: 1, s: .012 },
    town: { bpm: 84, sw: .2, ch: [[41, 57, 60, 64], [38, 57, 60, 65], [43, 58, 62, 65], [36, 58, 62, 64]], mel: [72, , , 69, , 72, , , 74, , 72, , 69, , , , 70, , , 67, , 70, , , 72, , , , , , , ,], walk: 1, br: 1, v: 1, s: .014 },
    duel: { bpm: 112, sw: 0, ch: [[36, 55, 58, 63], [36, 56, 60, 63], [36, 54, 57, 63], [35, 55, 59, 62]], mel: [], pulse: 1, s: .03, th: .25, br: .7 },
    seduce: { bpm: 66, sw: .22, ch: [[38, 60, 64, 69], [43, 59, 65, 69], [36, 59, 64, 67], [45, 61, 64, 67]], mel: [76, , , , 74, , 72, , 71, , , , , 69, , , 67, , , 71, , 74, , , 73, , , , , , , ,], br: 1, s: .025, v: 1 },
    fear: { bpm: 54, sw: 0, ch: [[33, 56, 57, 63], [32, 55, 56, 62], [34, 57, 58, 64], [33, 54, 57, 63]], mel: [], s: .02, th: 1, heart: 1 },
    tender: { bpm: 62, sw: .1, ch: [[41, 60, 64, 69], [40, 59, 62, 67], [38, 57, 60, 65], [43, 58, 62, 65]], mel: [81, , , 79, , 77, , , 76, , , 74, , , , , 77, , , 76, , 74, , , 72, , , , , , , ,], s: .034, v: 1 },
    road: { bpm: 126, sw: .12, ch: [[40, 55, 59, 64], [40, 57, 60, 64], [38, 54, 57, 62], [35, 54, 59, 63]], mel: [76, , 74, 71, , , 74, , , , 71, , 69, 67, , , 69, , , 72, , 71, , , 66, , , , , , , ,], walk: 1, br: 1, v: 1, s: .02 },
    holly: { bpm: 104, sw: .22, ch: [[36, 59, 64, 67], [45, 60, 64, 67], [38, 60, 65, 69], [43, 59, 65, 69]], mel: [79, , 76, , 74, 76, , , 72, , , 69, , , 71, , 72, , 74, , , 77, , 76, , 74, , , , , , ,], walk: 1, br: 1, v: 1, s: .02 },
    storm: { bpm: 74, sw: 0, ch: [[38, 57, 62, 65], [34, 58, 62, 65], [31, 58, 62, 67], [33, 57, 61, 64]], mel: [], s: .036, th: .7, pulse: .5 }
  },
  play(n, force) { if (n === this.want && !force) return; this.want = n; if (!this.ctx) return; this.track = this.T[n] || null; this.step = 0; this.next = this.ctx.currentTime + .15; },
  tickMusic() {
    if (!this.ctx || !this.track || this.ctx.state !== 'running') return; const k = this.track, st = 60 / k.bpm / 2; if (this.next < this.ctx.currentTime - .5) this.next = this.ctx.currentTime + .05;
    while (this.next < this.ctx.currentTime + .25) { const s = this.step, t = this.next + (s % 2 ? st * k.sw : 0), bar = s >> 3, ch = k.ch[bar % 4], b = s % 8, pass = s >> 5;
      if (b === 0 && k.s) this.strings(ch.slice(1), t, st * 7.6, k.s, pass % 2 ? 1500 : 950);
      if (k.walk) { if (b % 2 === 0) this.bass([ch[0], ch[0] + 7, ch[0] + (b === 4 ? 10 : 3), ch[0] + 12 - (bar % 2)][b / 2], t, st * 2); } else if (k.pulse) this.bass(ch[0] + (b === 7 ? 1 : 0), t, st, .16 * (b % 3 ? .5 : 1) * k.pulse); else if (k.heart) { if (b === 0 || b === 1) this.osc('sine', 62, t, .08, b ? .14 : .2, { to: 40, r: .15 }); } else if (b === 0 || b === 5) this.bass(ch[0], t, st * 3, .15);
      if (k.br) { if (b % 4 === 2) this.brush(t, .07 * k.br); if (b % 2 === 0 || b === 5) this.tick(t, .025 * k.br); this.noise(t, st * .8, .006, { f: 4500, a: .1, q: .4 }); }
      const m = k.mel[s % 32]; if (m && (pass % 3 !== 2)) this.vibes(m, t, .06); else if (k.v && pass % 3 === 2 && b % 3 === 0 && hash(s) > .35) this.vibes(ch[1 + (s % 3)] + 12, t, .035);
      if (k.th && b === 0 && bar % 2 === 0 && (k.th === 1 || pass % 2)) { const n = ch[1 + (bar >> 1) % 3] + 12; this.ther(n, n + (bar % 4 ? -1 : 3), t, st * 9, .045 * k.th + .015); }
      this.step++; this.next += st; }
  },
  sfx(n) { if (!this.ctx || this.ctx.state !== 'running') return; const t = this.ctx.currentTime, F = { fx: true }; switch (n) {
    case 'blip': this.osc('square', 520 + rnd(120), t, .012, .018, { ...F, r: .02, lp: 1800 }); break;
    case 'move': this.osc('triangle', 660, t, .02, .08, { ...F, r: .05 }); break;
    case 'ok': this.osc('triangle', 520, t, .04, .12, { ...F, r: .1 }); this.osc('triangle', 780, t + .06, .05, .12, { ...F, r: .16 }); break;
    case 'no': this.osc('sawtooth', 150, t, .12, .1, { ...F, to: 90, lp: 700 }); break;
    case 'step': this.noise(t, .02, .05, { ...F, f: 700 + rnd(500), r: .03 }); break;
    case 'door': this.noise(t, .05, .2, { ...F, f: 300 }); this.osc('triangle', 90, t + .08, .05, .3, { ...F, r: .15 }); break;
    case 'gaze': this.osc('sine', 110, t, .35, .2, { ...F, a: .1, to: 165, r: .4 }); this.osc('sawtooth', 55, t, .3, .06, { ...F, lp: 400, r: .4 }); break;
    case 'key': [72, 76, 79, 84].forEach((m, i) => this.vibesFx(m, t + i * .09)); break;
    case 'tell': [79, 83, 78].forEach((m, i) => this.vibesFx(m, t + i * .12)); break;
    case 'save': [67, 71, 74, 79].forEach((m, i) => this.vibesFx(m, t + i * .14)); break;
    case 'sting': [57, 58, 63, 64, 70].forEach((m, i) => this.osc('sawtooth', this.f(m + 12), t, .7, .07, { ...F, a: .01, r: 1.2, lp: 3000, det: i * 5 })); this.noise(t, .3, .25, { ...F, f: 2000, to: 300, r: .5 }); this.osc('sine', this.f(88), t, 1.2, .1, { ...F, to: this.f(76), vib: .03, r: .6 }); break;
    case 'heart': this.osc('sine', 66, t, .07, .4, { ...F, to: 38, r: .14 }); this.osc('sine', 60, t + .2, .07, .28, { ...F, to: 36, r: .16 }); break;
    case 'win': [62, 65, 69, 74].forEach((m, i) => this.osc('sawtooth', this.f(m), t + i * .06, .9, .05, { ...F, a: .05, r: 1, lp: 1900 })); break;
    case 'lose': this.osc('sawtooth', 220, t, .5, .1, { ...F, to: 98, lp: 900, r: .4 }); break;
    case 'click': this.noise(t, .01, .3, { ...F, f: 2500, r: .02 }); break;
    case 'horn': for (const f of [311, 392]) this.osc('sawtooth', f, t, .6, .07, { ...F, lp: 1500, r: .15 }); break;
    case 'skid': this.noise(t, .8, .22, { ...F, f: 2600, to: 1500, q: 9, r: .4 }); break;
    case 'thunder': this.noise(t, 1.2, .5, { ...F, type: 'lowpass', f: 500, to: 60, r: 1.5 }); break;
    case 'chain': for (let i = 0; i < 6; i++) this.osc('square', 1800 + rnd(1600), t + i * .06, .01, .03, { ...F, r: .08 }); break;
    case 'music': [84, 79, 76, 79, 83, 79].forEach((m, i) => this.vibesFx(m, t + i * .22)); break;
    case 'creak': this.osc('sawtooth', 180, t, .7, .05, { ...F, to: 320, lp: 1200, q: 6, vib: .06, vr: 17 }); break;
  } },
  vibesFx(m, t) { this.osc('sine', this.f(m), t, .04, .16, { fx: true, a: .003, r: .8 }); }
};
