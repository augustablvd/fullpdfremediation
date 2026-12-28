'use strict';
/* ------------------------------------------------------------------
   World state, actors, lights that breathe, particles, and the async
   script primitives the story is written in.
------------------------------------------------------------------- */
const NEWSAVE = () => ({ v: 1, step: 0, zone: null, pos: null, flags: {}, obs: [], books: [], knots: [], verbs: [], thesis: [], time: 0, phase: 0, choices: {}, secs: 0, reached: 0 });
const G = {
  t: 0, dt: 0, S: NEWSAVE(), zone: null, actors: [], player: null, epoch: 0, waiters: [], control: false, busy: 0, parts: [], smoke: [], motes: [], extraLights: [], beams: null, fast: 0, follow: null, cam: { x: 0, y: 0, tx: 0, ty: 0, k: 5, sway: 0, shake: 0 },
  post: { tint: [1, 1, 1], lift: [.012, .004, .028], sat: 1.06, vig: .55, fade: 1, bloom: .75, hood: 0, slit: [.5, .03, 0, 0], flash: 0, iris: [0, 0, 1e6], grain: .03 }, tableau: null, objective: '', onUpdate: null, glitter: {},
};
/* ---- actors ---- */
let AID = 0;
class Actor {
  constructor(spec, x, y, dir = 0, o = {}) { Object.assign(this, { id: ++AID, spec, x, y, z: 0, dir, pose: null, idle: o.idle || 'idle', ph: Math.random(), run: false, speed: 0, vx: 0, vy: 0, path: null, solid: true, hidden: false, tint: null, sh: [8, 46], tag: o.tag || spec, name: o.name, r: o.r || 9 }, o); if (o.pose) this.pose = o.pose; }
  get cur() { return this.pose || (this.speed > 8 ? (this.speed > 105 ? 'run' : 'walk') : this.idle); }
  update(dt) {
    if (this.path) { const p = this.path, dx = p.x - this.x, dy = (p.y - this.y) / .8, d = Math.hypot(dx, dy); if (d < 2.4) { this.path = null; this.speed = 0; p.res && p.res(); } else { const sp = Math.min(p.sp, d / Math.max(dt, .001)); this.x += dx / d * sp * dt; this.y += dy / d * sp * .8 * dt; this.speed = p.sp; this.faceV(dx, dy); if (p.block) collide(this); if ((p.t += dt) > p.max) { this.x = p.x; this.y = p.y; } } }
    const P = POSES[this.cur]; const k = this.cur === 'walk' ? clamp(this.speed / 70, .5, 1.5) : this.cur === 'run' ? clamp(this.speed / 130, .7, 1.3) : 1; this.ph = (this.ph + dt * P[1] * k * (this.rate || 1) / P[0]) % 1;
    if (this.speed > 8 && this === G.player) { const f = Math.floor(this.ph * 2); if (f !== this.lf) { this.lf = f; Sfx.step(G.zone); } }
  }
  faceV(dx, dy) { if (Math.hypot(dx, dy) < .01) return; const a = Math.atan2(dx, dy), d = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8; if (d !== this.dir) { const cur = this.dir * Math.PI / 4, df = Math.abs(((a - cur + Math.PI * 3) % TAU) - Math.PI); if (df > .48) this.dir = d; } }
  face(o) { if (typeof o === 'number') this.dir = o; else if (o) { const a = Math.atan2(o.x - this.x, (o.y - this.y) / .6); this.dir = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8; } return this; }
  frame(dir) { const n = POSES[this.cur][0], f = Math.floor(this.ph * n) % n, d = dir ?? this.dir, sp = this.spec; const k = sp + (this.vk || '') + this.cur + f + d; return GL.frame(k, () => bakeFigure(sp, this.cur, f, d, this.extra)); }
  sprite(mir) { const c = this.frame(); return { c, x: this.x, y: this.y, z: this.z, tint: this.tint, sh: this.noShadow ? null : this.sh, mir: mir ? this.frame((12 - this.dir) % 8) : null }; }
}
function hitSolid(z, x, y, r) { // resolve circle against zone solids; returns corrected pos
  for (let k = 0; k < 2; k++) for (const s of z.solids) {
    if (s[3] === -1) { const dx = x - s[0], dy = (y - s[1]) / .6, d = Math.hypot(dx, dy), m = s[2] + r; if (d < m && d > .01) { x = s[0] + dx / d * m; y = s[1] + dy / d * m * .6; } }
    else { const cx = clamp(x, s[0], s[0] + s[2]), cy = clamp(y, s[1], s[1] + s[3]), dx = x - cx, dy = (y - cy) / .7, d = Math.hypot(dx, dy); if (d < r) { if (d > .001) { x = cx + dx / d * r; y = cy + dy / d * r * .7; } else { const L = x - s[0], Rr = s[0] + s[2] - x, T = y - s[1], B = s[1] + s[3] - y, m = Math.min(L, Rr, T, B); if (m === L) x = s[0] - r; else if (m === Rr) x = s[0] + s[2] + r; else if (m === T) y = s[1] - r * .7; else y = s[1] + s[3] + r * .7; } } }
  }
  return [clamp(x, 4, z.w - 4), clamp(y, z.T0 - 30, z.h - 3)];
}
function collide(a) { [a.x, a.y] = hitSolid(G.zone, a.x, a.y, a.r * .85); if (a === G.player) for (const b of G.actors) if (b !== a && b.solid && !b.hidden) { const dx = a.x - b.x, dy = (a.y - b.y) / .6, d = Math.hypot(dx, dy); if (d < 17 && d > .1) { a.x = b.x + dx / d * 17; a.y = b.y + dy / d * 17 * .6; [a.x, a.y] = hitSolid(G.zone, a.x, a.y, a.r * .85); } } }
/* ---- lights ---- */
const nz = (t, s) => n2(t, s * 7.3) * 2 - 1;
function flick(l, t) { const s = l.seed || 0, k = Settings.flicker; let v = 0; switch (l.fl) { case 'gas': v = .05 * Math.sin(t * 9 + s) + .07 * nz(t * 5, s); break; case 'candle': v = .16 * nz(t * 6, s) - (n2(t * .7, s) > .82 ? .25 * n2(t * 16, s) : 0); break; case 'torch': v = .22 * nz(t * 8, s) + .08 * nz(t * 19, s); break; case 'forge': v = .3 * Math.sin(t * 2.1 + s) * Math.abs(Math.sin(t * 2.1 + s)) + .1 * nz(t * 9, s); break; case 'film': v = -.12 + .34 * nz(Math.floor(t * 16) * .77, s); break; case 'bulb': v = n2(t * .4, s) > .9 ? -.2 * (Math.floor(t * 20) & 1) : 0; break; } return Math.max(.05, 1 + v * k); }
/* ---- particles ---- */
function spark(x, y, z, n, c = [1, .6, .2], sp = 60, life = .8) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = Math.random() * sp; G.parts.push({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .5, vz: 20 + Math.random() * sp, g: 120, life: life * (.5 + Math.random()), t: 0, c, s: 1 + (Math.random() > .6), a: 1, k: 1 }); } }
function dustPuff(x, y, z, n = 14) { for (let i = 0; i < n; i++) G.parts.push({ x: x + (Math.random() - .5) * 8, y, z: z + Math.random() * 4, vx: (Math.random() - .5) * 18, vy: (Math.random() - .5) * 8, vz: 4 + Math.random() * 10, g: 14, life: 1.2 + Math.random(), t: 0, c: [.8, .7, .5], s: 1, a: .6, k: 1 }); }
function confetti(x, y, w, n) { const cs = [[1, .8, .3], [1, .35, .4], [.5, .8, 1], [1, .95, .8]]; for (let i = 0; i < n; i++) G.parts.push({ x: x + (Math.random() - .5) * w, y: y + Math.random() * 60, z: 120 + Math.random() * 60, vx: 0, vy: 0, vz: -14 - Math.random() * 16, g: 0, flut: Math.random() * 9, life: 11, t: 0, c: pick(cs), s: 1.4, a: .8, k: 1, settle: true }); }
function smokePuff(x, y, z, a = .1, big = 0) { G.smoke.push({ x, y, z, vx: (Math.random() - .5) * 3, vz: 9 + Math.random() * 5, life: 2.6 + Math.random(), t: 0, s: 2 + big, c: [.62, .6, .66], a0: a, a: 0 }); }
function updParticles(dt) {
  const z = G.zone, t = G.t, cx = G.cam.x, cy = G.cam.y; if (!z) return;
  if (!z.day) { while (G.motes.length < 70) G.motes.push({ x: cx + Math.random() * VW, y: cy + Math.random() * VH, s: 1, c: [1, .85, .6], a: 0, p: Math.random() * 99 }); for (const m of G.motes) { const w = nz(t * .2 + m.p, m.p); m.x += (w * 9 + 2) * dt; m.y += (nz(t * .23, m.p + 5) * 6 - 2) * dt; if (m.x < cx - 5) m.x += VW + 8; if (m.x > cx + VW + 5) m.x -= VW + 8; if (m.y < cy - 5) m.y += VH + 8; if (m.y > cy + VH + 5) m.y -= VH + 8; } }
  for (const l of z.lights) { if (l.x < cx - 40 || l.x > cx + VW + 40) continue; if ((l.fl === 'torch' || l.fl === 'forge') && Math.random() < dt * (l.fl === 'forge' ? 7 : 2.4)) G.parts.push({ x: l.x + (Math.random() - .5) * (l.fl === 'forge' ? 36 : 6), y: l.y, z: l.z, vx: (Math.random() - .5) * 10, vy: 0, vz: 18 + Math.random() * 20, g: -6, life: 1.6 + Math.random(), t: 0, c: [1, .5, .15], s: 1, a: 1, k: 1 }); }
  if (z.rain) for (let i = 0; i < 6; i++) { const x = cx + Math.random() * VW, y = Math.max(z.T0, cy + Math.random() * (VH + 60)); G.parts.push({ x: x + 20, y, z: 210, vx: -34, vy: 0, vz: -430, g: 0, life: .5, t: 0, c: [.42, .5, .72], s: -9, a: .3, k: 1, rain: true }); }
  for (const a of G.actors) { if (a.hidden || a.x < cx - 30 || a.x > cx + VW + 30) continue; const sc = CAST[a.spec]; if ((a.cur === 'smoke' || sc.cig && a.cur === 'idle') && Math.random() < dt * 5) { const f = a.dir * Math.PI / 4; smokePuff(a.x + Math.sin(f) * 5 - Math.cos(f) * 6, a.y + 2, 32 + Math.random() * 6, .13); } if (z.cold && a.ph > .3 && a.ph < .5 && Math.random() < dt * 14 && !a.nobreath) smokePuff(a.x + Math.sin(a.dir * Math.PI / 4) * 6, a.y + 3, 46 * sc.h * (POSES[a.cur][2](0).sit ? .72 : 1), .12, 1); if (G.glitter[a.tag] && Math.random() < dt * 5) G.parts.push({ x: a.x + (Math.random() - .5) * 14, y: a.y + 3, z: 18 + Math.random() * 36, vx: 0, vy: 0, vz: 0, g: 0, life: .5, t: 0, c: [1, .9, .6], s: 1, a: 1, k: 1 }); }
  for (const p of G.parts) { p.t += dt; p.vz -= (p.g || 0) * dt; p.x += (p.vx + (p.flut ? Math.sin(t * 3 + p.flut) * 12 : 0)) * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.z < 0) { p.z = 0; if (p.settle) { p.settle = false; p.vz = p.flut = 0; } else if (p.rain) { p.t = 99; if (Math.random() < .35) G.parts.push({ x: p.x, y: p.y, z: 0, vx: (Math.random() - .5) * 14, vy: 0, vz: 22, g: 160, life: .22, t: 0, c: [.5, .6, .85], s: 1, a: .5, k: 1 }); } else { p.vz = p.g ? -p.vz * .3 : 0; p.vx *= .5; } } p.a0 = p.a0 ?? p.a; p.a = p.a0 * clamp((p.life - p.t) * 2.5); }
  G.parts = G.parts.filter(p => p.t < p.life); if (G.parts.length > 1300) G.parts.splice(0, G.parts.length - 1300);
  for (const p of G.smoke) { p.t += dt; p.x += (p.vx + nz(t * .8, p.life) * 7) * dt; p.z += p.vz * dt; p.s += dt * 4.4; const u = p.t / p.life; p.a = p.a0 * Math.sin(Math.min(1, u) * Math.PI); } G.smoke = G.smoke.filter(p => p.t < p.life);
}
/* ---- the frame ---- */
function litDust(ls) { const out = []; const nr = ls.filter(l => l.i > .2); for (const m of G.motes) { let a = 0; for (const l of nr) { const d = Math.hypot(m.x - l.x, (m.y - l.y + l.z * .5) * 1.2) / l.r; if (d < 1) a += (1 - d) * (1 - d) * .7 * l.i; } if (G.zone.beam && G.beams) { const b = G.zone.beam, t = (m.y - b.a[1]) / (b.b[1] - b.a[1]); if (t > 0 && t < 1 && Math.abs(m.x - lerp(b.a[0], b.b[0], t)) < lerp(b.a[2], b.b[2], t)) a += .8; } m.a = Math.min(.75, a) * (.5 + .5 * Math.sin(G.t * 1.3 + m.p)); if (m.a > .03) out.push(m); } return out; }
const SKY = [{ s: [.4, .24, .2], g: [.17, .1, .1], b: [1, .6, .3] }, { s: [.27, .2, .17], g: [.14, .1, .09], b: [1, .8, .5] }, { s: [.16, .17, .31], g: [.09, .08, .14], b: [.45, .58, 1] }];
function renderWorld() {
  const z = G.zone; if (!z) return; const t = G.t, c = G.cam, S = { zone: z, t, sprites: [], lights: [], sky: z.sky, gnd: z.gnd, air: z.air, post: G.post, smoke: G.smoke };
  let cx = c.x + Math.sin(t * .4) * c.sway, cy = c.y + Math.cos(t * .33) * c.sway * .6; if (c.shake > 0) { cx += (Math.random() - .5) * c.shake; cy += (Math.random() - .5) * c.shake; } S.cx = cx; S.cy = cy;
  if (z.skylight) { const k = clamp(G.S.time, 0, 2), i = Math.min(1, Math.floor(k)), f = k - i, a = SKY[i], b = SKY[i + 1], cl = .78 + .22 * Math.sin(t * .13) * Math.sin(t * .071 + 1); S.sky = mix3(a.s, b.s, f).map(v => v * cl); S.gnd = mix3(a.g, b.g, f); S.lights.push({ x: 560 + Math.sin(t * .05) * 40, y: 330, z: 200, r: 210, c: mix3(a.b, b.b, f), i: .5 * cl, spot: true }); }
  for (const a of G.actors) if (!a.hidden) S.sprites.push(a.sprite(!!z.mirrorY)); if (G.bigs) for (const b of G.bigs) S.sprites.push(b);
  for (const l of z.lights) { if (l.off) continue; S.lights.push({ x: l.x, y: l.y, z: l.z, r: l.r, c: l.c, i: l.i, f: flick(l, t), sh: l.sh, spot: l.spot }); } for (const l of G.extraLights) S.lights.push({ ...l, f: flick(l, t) });
  if (G.player && !G.player.hidden && !z.day && !G.noHero) S.lights.push({ x: G.player.x + 14, y: G.player.y + 54, z: 74, r: 92, c: [1, .8, .6], i: .5 }); if (z.flash) S.lights.push(z.flash);
  if (G.beams) S.beams = G.beams; if (G.tableau && G.tableau.img) S.img = G.tableau.img; S.parts = G.parts.concat(litDust(S.lights)); GL.render(S);
}
/* ---- the camera. On a wide picture the page sits over the bottom of it, so the picture is raised while anyone talks;
   on a tall one the page has its own half of the screen, and the camera leans towards whoever is speaking instead. ---- */
const speakerOf = who => { let a = null; for (const b of G.actors) if (b.spec === who && !b.hidden) { a = b; if (b === G.player) break; } return a; };
function camLean(dt, tx, ty) { // the least the camera must move for the person talking to be in the picture
  const c = G.cam, q = UI.q; if (q && q.who) { c.sp = speakerOf(q.who); c.spt = .6; } else if ((c.spt = (c.spt || 0) - dt) <= 0) c.sp = null; const a = c.sp; if (!a || !G.actors.includes(a)) return [0, 0];
  const m = Math.min(64, VW * .2), x = a.x - tx, y = a.y - ty; return [x < m ? x - m : x > VW - m ? x - VW + m : 0, y < 88 ? y - 88 : y > VH - 16 ? y - VH + 16 : 0];
}
function updCamera(dt) {
  const c = G.cam, z = G.zone; if (!z) return; UI.fit(z); const f = c.target || (c.lock ? null : G.follow || G.player), in_ = (v, m, w) => m <= w ? (m - w) / 2 : clamp(v, 0, m - w); let tx, ty;
  if (c.free) { const p = c.pan; if (p) { p.t += dt; const e = smooth(p.t / p.d); tx = in_(lerp(p.a, p.b, e) - VW / 2, z.w, VW); ty = in_(0, z.h, VH); } else { tx = c.tx; ty = c.ty; } }
  else {
    if (f) { const la = f === G.player && G.control ? 26 : 0; c.tx = f.x - VW / 2 + (f.vx || 0) * la; c.ty = f.y - 34 - VH / 2 + (f.vy || 0) * la * .7; } else if (c.at) { c.tx = c.at[0] - VW / 2; c.ty = c.at[1] - VH / 2; }
    tx = in_(c.tx, z.w, VW); ty = in_(c.ty, z.h, VH); const [lx, ly] = camLean(dt, tx, ty); if (lx) tx = in_(tx + lx, z.w, VW); if (ly) ty = in_(ty + ly, z.h, VH);
    c.dt = UI.q ? .5 : Math.max(0, (c.dt || 0) - dt); const p = G.player; if (!UI.tall && p && !p.hidden && c.dt > 0) ty += clamp(p.y - ty - VH * .52, 0, 96);
  }
  const k = 1 - Math.exp(-dt * c.k); c.x = c.snap ? tx : lerp(c.x, tx, k); c.y = c.snap ? ty : lerp(c.y, ty, k); c.snap = false; c.shake = Math.max(0, c.shake - dt * 8);
}
function tween(o, k, to, d, ease = smooth) { return new Promise(r => { const from = Array.isArray(o[k]) ? [...o[k]] : o[k]; let t = 0; waitFn(dt => { t += dt / Math.max(.001, d); const e = ease(clamp(t)); o[k] = Array.isArray(from) ? from.map((v, i) => lerp(v, to[i], e)) : lerp(from, to, e); return t >= 1; }).then(r); }); }
/* ---- script primitives. A cancelled script simply never resolves. ---- */
function waitFn(f) { return new Promise(res => G.waiters.push({ f, res })); }
const wait = s => { let t = 0; return waitFn(dt => (t += dt) >= s); };
const until = f => waitFn(() => f());
const fadeTo = (v, d = .6) => tween(G.post, 'fade', v, d);
const grade = (o, d = 1) => Promise.all(Object.entries(o).map(([k, v]) => tween(G.post, k, v, d)));
const GRADE0 = { tint: [1, 1, 1], lift: [.012, .004, .028], sat: 1.06, vig: .55, bloom: .75 };
const GRADES = { stage: { tint: [1.06, .98, .94], vig: .7 }, salon: { tint: [1.05, .95, 1], sat: 1.12 }, pavilion: { tint: [1.06, .98, .9], sat: 1 }, pageant: { tint: [1.06, .98, .9], sat: 1 }, dungeon: { tint: [1.04, .98, .92], sat: .95 }, gallery: { tint: [.98, .92, 1.08], sat: 1.08 }, street: { tint: [.95, .98, 1.1], sat: .95 }, cellar: { tint: [.94, .98, 1.1], sat: .82, vig: .8 }, bindery: { tint: [1.05, 1, .9], sat: .95 }, passage: { tint: [1, .97, .95], sat: .85, vig: .8 }, steps: { tint: [1.04, 1.01, .95], sat: 1.12, vig: .2, bloom: .5, lift: [.02, .02, .03] }, exam: { tint: [1.05, 1.02, .95], vig: .4 } };
function spawn(spec, x, y, dir = 0, o = {}) { const a = new Actor(spec, x, y, dir, o); G.actors.push(a); return a; }
const A = tag => G.actors.find(a => a.tag === tag);
const gone = a => { G.actors = G.actors.filter(b => b !== a); };
function walkTo(a, x, y, sp = 72, o = {}) { if (!a) return Promise.resolve(); return new Promise(res => { a.path = { x, y, sp, res, t: 0, max: dist(a.x, a.y, x, y) / sp * 2.4 + .6, block: o.block }; a.pose = o.pose || null; }); }
function setZone(id, x, y, d = 0, spec = 'gwen') {
  G.actors = []; G.parts = []; G.smoke = []; G.motes = []; G.extraLights = []; G.bigs = null; G.tableau = null; G.beams = null; G.zone = ZoneCache.get(id); G.S.zone = id; const c = G.cam; c.target = null; c.lock = false; c.free = false; c.at = c.pan = c.sp = null; c.k = 5; c.sway = 0; c.snap = true; G.follow = null; G.trail = null; Explore.nav = null; UI.fit(G.zone);
  if (G.zone.beam) G.beams = [{ ...G.zone.beam, c: [.26, .29, .34] }]; G.player = spec ? spawn(spec, x, y, d, { tag: 'gwen' }) : null; Object.assign(G.post, structuredClone(GRADE0), structuredClone(GRADES[id] || {})); if (G.player) c.at = [x, y - 34]; Music.zone(id); Sfx.ambient(id); G.hood = 0; G.post.hood = 0;
}
function camAt(x, y, k = 2.5) { const c = G.cam; c.lock = true; c.target = null; c.at = [x, y]; c.k = k; }
function camOn(a, k = 3) { G.cam.lock = false; G.cam.target = a; G.cam.k = k; }
function camFree() { G.cam.lock = false; G.cam.target = null; G.cam.k = 5; }
/* ---- main loop ---- */
let _last = 0;
function step(dt) {
  G.dt = dt; G.t += dt; G.S.secs += dt; In.poll(); UI.update(dt);
  if (G.control && !G.busy && !UI.modal && G.player && !G.player.hidden && !(G.roamDone && G.roamDone())) Explore.update(dt); else if (G.player && !G.player.path && !G.capCtl) { G.player.speed = 0; G.player.vx = G.player.vy = 0; }
  if (G.onUpdate) G.onUpdate(dt);
  if (!UI.paused) { for (const a of G.actors) a.update(dt); const w = G.waiters; G.waiters = []; for (const q of w) { let done = false; try { done = q.f(dt); } catch (e) { console.error(e); done = true; } if (done) q.res(); else G.waiters.push(q); } updCamera(dt); updParticles(dt); }
  In.flush();
}
function frame(now) { requestAnimationFrame(frame); const dt = Math.min(.05, (now - _last) / 1000 || .016); _last = now; if (document.hidden) return; const n = G.fast || 1; for (let i = 0; i < n; i++) step(dt); renderWorld(); G.fps = lerp(G.fps || 60, 1 / Math.max(.001, dt), .05); if (Settings.auto !== false && !G.fast) { if (dt > .03) G.slow = (G.slow || 0) + 1; else G.slow = Math.max(0, (G.slow || 0) - .25); if (G.slow > 150 && Settings.quality > 0) { Settings.quality--; G.slow = 0; } } }
