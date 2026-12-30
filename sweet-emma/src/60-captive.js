'use strict';
/* ------------------------------------------------------------------
   Walking about, and not being able to.
   Explore: free movement, inspection, doors.
   Captive: the five verbs, played against captors' attention.
   Stealth: lantern patrols.
------------------------------------------------------------------- */
const Explore = {
  cur: null,
  update(dt) {
    const p = G.player, z = G.zone; let [x, y] = In.axis(); if (Math.hypot(x, y) > .15) this.nav = null; else if (this.nav) [x, y] = Nav.steer(dt) || [0, 0]; const l = Math.hypot(x, y), run = (In.down('run') || (this.nav && this.nav.run)) && !p.noRun, sp = (run ? 134 : 80) * (p.slow || 1);
    if (l > .15) { p.x += x * sp * dt; p.y += y * sp * .8 * dt; p.speed = l * sp; p.vx = x; p.vy = y; p.faceV(x, y); p.pose = null; collide(p); } else { p.speed = 0; p.vx *= .9; p.vy *= .9; }
    { const T = G.trail || (G.trail = []), L = T[T.length - 1]; if (!L || Math.hypot(p.x - L[0], p.y - L[1]) > 5) { if (L && Math.hypot(p.x - L[0], p.y - L[1]) > 60) T.length = 0; T.push([p.x, p.y]); if (T.length > 60) T.shift(); } // friends walk where you walked, so walls never come between you
      (G.party || []).forEach((a, i) => { const back = 7 + i * 5, d = Math.hypot(p.x - a.x, (p.y - a.y) / .7), q = T[Math.max(0, T.length - 1 - back)], dx = q[0] - a.x, dy = q[1] - a.y, l = Math.hypot(dx, dy); if (d > 34 + i * 24 && l > 2) { const s = Math.min(170, 30 + l * 3.4, l / Math.max(dt, .001)); a.x += dx / l * s * dt; a.y += dy / l * s * dt; a.speed = s; a.faceV(dx, dy); if (d > 300) { a.x = p.x - 30; a.y = p.y + 4; } } else a.speed = 0; }); }
    for (const e of z.exits) { const r = e.r; if (p.x > r[0] && p.x < r[0] + r[2] && p.y > r[1] && p.y < r[1] + r[3]) { const q = G.exitRule ? G.exitRule(e) : true; if (q === true) { this.travel(e); return; } if (r[0] < 20) p.x = r[0] + r[2] + 7; else if (r[0] + r[2] > z.w - 20) p.x = r[0] - 7; else p.y = r[1] < z.h / 2 ? r[1] + r[3] + 7 : r[1] - 7; p.speed = 0; if (typeof q === 'string') this.go(() => think(q)); else if (typeof q === 'function') this.go(q); return; } }
    let best = null, bd = 1e9; const fa = p.dir * Math.PI / 4, fx = Math.sin(fa), fy = Math.cos(fa); let mine = null; const nv = this.nav, test = (X, Y, r, o) => { const dx = X - p.x, dy = (Y - p.y) / .7, d = Math.hypot(dx, dy); if (d > r) return; if (nv && nv.t && (o.a === nv.t || o.s === nv.t) && d < Math.max(30, r * .8)) mine = o; const f = (dx * fx + dy * fy) / (d || 1), s = d - f * 12 + (o.pri || 0); if (s < bd) { bd = s; best = o; } };
    for (const a of G.actors) if (a !== p && a.talk && !a.hidden) test(a.x, a.y, a.reach || 40, { a, x: a.x, y: a.y - 62 * CAST[a.spec].h, t: a.verb || 'Talk to ' + (a.name || NAMES[a.spec] || 'them'), pri: -8 }); for (const s of z.spots) { const e = EXAM[s.ex]; if (!e) continue; const a = e.who && G.actors.find(q => q.spec === e.who && q.talk && !q.hidden); if (a) { test(s.x, s.y, s.r + 24, { a, s, x: a.x, y: a.y - 62 * CAST[a.spec].h, t: 'Talk to ' + (a.name || NAMES[a.spec]) }); continue; } /* somebody stands behind this one, so in front of it is where you talk to them */ test(s.x, s.y, s.r, { s, x: s.x, y: s.y - 52, t: EXAM[s.ex].act || EXAM[s.ex].n }); } for (const s of G.spots || []) test(s.x, s.y, s.r || 30, { s, x: s.x, y: s.y - (s.h || 46), t: s.t, pri: -14 });
    this.cur = best; UI.prompt(best ? best.x : 0, best ? best.y : 0, best && best.t); if (mine) { this.nav = null; p.speed = 0; p.face(mine.a || mine.s); this.act(mine); return; } if (best && In.hit('act')) this.act(best); if (In.hit('wheel')) { if (!this.wt || G.t - this.wt > 20) { this.wt = G.t; UI.toast('<i>Her hands are free. She writes with them.</i>'); } }
  },
  async go(f) { this.nav = null; G.busy++; UI.prompt(); try { await f(); } finally { G.busy--; } },
  act(b) { if (b.a) this.go(async () => { if (b.s && G.player.spec === 'emma' && !G.S.flags['ex_' + b.s.ex]) await examine(b.s.ex); const a = b.a, d = a.dir, ps = a.pose; if (!a.still) a.face(G.player); G.player.face(a); if (a.idle === 'idle' && !a.still) a.pose = 'talk'; await a.talk(a); if (G.actors.includes(a)) { a.dir = a.still ? d : a.dir; a.pose = ps; } }); else if (b.s.fn) this.go(() => b.s.fn(b.s)); else this.go(() => examine(b.s.ex)); },
  travel(e) { this.go(async () => { Sfx.door(); await fadeTo(1, .28); await enter(e.to, e.at[0], e.at[1], e.d); }); },
};
async function enter(id, x, y, d, o = {}) { const sp = G.player ? G.player.spec : 'emma', party = (G.party || []).map(a => [a.spec, a.tag]); setZone(id, x, y, d, o.spec || sp); G.party = party.map(([s, t], i) => { const a = spawn(s, x - 22 - i * 20, y + (d === 4 ? 14 : -4), d, { tag: t, solid: false }); return a; }); People.fill(id); G.S.pos = [x, y, d]; if (G.onEnter) G.onEnter(id); UI.zoneName(G.zone); await fadeTo(0, .35); }
async function examine(id) {
  const e = EXAM[id]; if (!e) return; const p = G.player; if (p.spec === 'lucien') { if (id === 'marquee') return saveSign(); await think(LUCIEN_SEES[id] || pick(['He built this. He knows what’s behind it, and it isn’t her.', 'Not here. He made this corner himself; there is nowhere in it to hide a person.', 'He runs a thumb along the join out of habit, and keeps walking.'])); return; } if (id === 'marquee' || e.save) { await saveSign(); return; } p.pose = 'notes'; Sfx.scratch(); const seen = G.S.flags['ex_' + id]; await think(e.s); if (e.v && (!seen || Math.random() < .5)) await think(e.v, 'shy'); G.S.flags['ex_' + id] = 1; if (e.obs) learnObs(e.obs); if (e.book && !G.S.books.includes(e.book)) { p.pose = 'read'; await nar(e.find || 'Behind the respectable spines, a thinner one, unlettered.'); getBook(e.book); } if (e.fn) await e.fn(); p.pose = null; if (G.onExam) G.onExam(id);
}
async function saveSign() { const p = G.player; p.pose = 'notes'; Sfx.scratch(); if (p.spec === 'emma' || p.spec === 'emmaMaid') await think(pick(['Written down, therefore it happened.', 'For the record. The record is getting long.', 'Pencil’s going blunt. Worth it.'])); Game.save(true); await UI.toast('<b>Saved.</b> <i>In pencil, under the marquee.</i>'); p.pose = null; }

/* ================================================================ */
class Captive {
  constructor(o) { Object.assign(this, { binds: [], watch: [], sel: 0, mode: 'idle', limp: false, strict: 1, items: [], poses: { still: 'bound', work: 'boundWork', read: 'boundRead', limp: 'limp', move: 'hopw' }, speed: 26, caught: 0, failObs: [], seenT: 0, paused: 0, help: true, line: ['bad'] }, o); }
  start() { G.cap = this; this.p = G.player; G.capCtl = true; G.control = false; UI.prompt(); G.onUpdate = dt => this.update(dt); this.p.pose = this.poses.still; Music.setThin(.7); return new Promise(r => this.res = r); }
  end(v) { if (this.over) return; this.over = true; G.cap = null; G.onUpdate = null; G.capCtl = false; UI.inset(); UI.help(); UI.prompt(); camFree(); G.extraLights = G.extraLights.filter(l => !l.att); const r = this.res; r && r(v); }
  get b() { return this.binds[this.sel]; }
  async run(f) { this.paused++; this.stop(); try { return await f(); } finally { this.paused--; } }
  stop() { this.mode = this.mode === 'roll' ? 'roll' : 'idle'; this.p.pose = this.limp ? this.poses.limp : this.poses.still; this.p.speed = 0; }
  looking() { return this.watch.some(w => w.st === 'look' && !w.off); }
  tickWatch(dt) {
    for (const w of this.watch) {
      if (w.off) continue; w.tt -= dt; const s = w.seq[w.i]; if (w.tt <= 0) {
        if (w.st !== 'look' && w.seq[(w.i + 1) % w.seq.length].s === 'look' && !w.turn) { w.turn = true; w.tt = 1.25; w.a.path = null; w.a.speed = 0; w.a.face(this.p); w.a.pose = null; UI.caption(w.hush || 'a pause'); if (w.onHush) w.onHush(true); continue; }
        w.turn = false; if (w.st === 'look' && w.onHush) w.onHush(false); w.i = (w.i + 1) % w.seq.length; const n = w.seq[w.i]; w.st = n.s; w.tt = n.t * (.85 + Math.random() * .35) * (n.s === 'busy' ? this.strict : 1); if (n.cap) UI.caption(n.cap); if (n.x !== undefined) { walkTo(w.a, n.x, n.y, n.sp || 46).then(() => { if (w.seq[w.i] === n) { w.a.pose = n.pose || null; if (n.d !== undefined) w.a.dir = n.d; } }); } else { w.a.pose = n.pose || null; if (n.d !== undefined) w.a.dir = n.d; } if (n.s === 'look') { w.a.face(this.p); if (this.limp && this.onLimpSeen) this.onLimpSeen(w); }
      }
      if (w.st === 'look') w.a.face(this.p);
    }
  }
  update(dt) {
    if (this.over) return; const p = this.p, slow = G.slowmo ? .22 : 1; const frozen = this.paused || (UI.q); if (!frozen) this.tickWatch(dt * slow * (this.reading ? .55 : 1)); const w0 = In.down('watch') && !this.paused && !UI.modal && this.watch.length;
    G.extraLights = G.extraLights.filter(l => !l.att); if (w0) { const w = this.watch.reduce((a, b) => b.off ? a : (!a || a.off || b.st === 'look') ? b : a, null); if (w) { camAt((w.a.x + p.x) / 2, (w.a.y + p.y) / 2 - 30, 3); for (const q of this.watch) if (!q.off) { const f = q.a.dir * Math.PI / 4, on = q.st === 'look', tx = on ? p.x : q.a.x + Math.sin(f) * 40, ty = on ? p.y : q.a.y + Math.cos(f) * 24; G.extraLights.push({ att: 1, x: tx, y: ty, z: 100, r: 34, c: on ? [1, .5, .4] : [.6, .8, 1], i: .9, spot: true, fl: 'none' }); } if (!this.watched) { this.watched = true; if (this.onWatch) this.run(() => this.onWatch()); } } } else if (!this.camHold) { const w = VW < 520 && this.watch.find(q => !q.off && !q.a.hidden); if (w) camAt(p.x + clamp((w.a.x - p.x) / 2, 54 - VW / 2, VW / 2 - 54), p.y - 34 + clamp((w.a.y - p.y) / 3, -30, 20), 3); else camOn(p, 3); }
    if (this.over || UI.modal || this.paused) { if (this.mode === 'slack') this.stop(); return; }
    const b = this.b, pl = this.plan(), safe = this.safe();
    if (this.help) UI.help([pl && ['act', ...this.words(pl, safe)], ['wheel', 'What can I do?'], this.watch.length && ['watch', In.src === 'touch' ? 'Watch (hold)' : 'Hold to watch them'], this.binds.filter(b => !b.free).length > 1 && this.mode !== 'roll' && ['next', In.src === 'touch' ? 'Next knot' : 'The other binding']].filter(Boolean));
    if (b) UI.inset(b.knot, b.slack || 0, b.free ? 1 : 0, b.read ? `<b>${KNOTS[b.knot].name}</b>${b.label}` : `<b>Unread</b>${b.label}`);
    if (this.mode === 'roll' && this.goal) UI.prompt(this.goal.x, this.goal.y - 46, this.goal.n);
    if (this.mode !== 'roll') { const d = (In.hit('right') || In.hit('next') ? 1 : 0) - (In.hit('left') ? 1 : 0); if (d && this.binds.some(q => !q.free)) { do this.sel = (this.sel + d + this.binds.length) % this.binds.length; while (this.b.free); this.stop(); this.mode = 'idle'; this.tog = false; Sfx.ui(); return; } }
    if (In.hit('wheel')) { if (this.mode === 'slack') this.stop(); UI.wheel(G.S.verbs, v => v && this.verb(v)); return; }
    if (pl && pl.hold === 'work') {
      if (this.holding(safe, dt)) { if (this.mode !== 'slack') { this.mode = 'slack'; this.limp = false; p.pose = this.poses.work; this.rt = 0; } this.on = true; b.slack = (b.slack || 0) + dt / (b.time || 5); if ((this.rt -= dt) <= 0) { this.rt = .9; (b.knot === 'pin' ? Sfx.chain(.9 + Math.random() * .3) : Sfx.rope(.8)); } if (this.looking()) { this.seenT += dt; if (this.seenT > .5) this.seen(); } else this.seenT = 0; if (b.slack >= 1) this.freeBind(b); } else { this.on = false; if (this.mode === 'slack') { this.stop(); this.mode = 'ready'; } } return;
    }
    if (this.mode === 'roll') { let [x, y] = In.axis(); const g = this.goal; if (Math.hypot(x, y) <= .2 && g && this.holding(safe, dt)) { const dx = g.x - p.x, dy = (g.y - p.y) / .8, d = Math.hypot(dx, dy) || 1; x = dx / d; y = dy / d; } if (this.sure && !safe) x = y = 0; const l = Math.hypot(x, y); this.on = l > .2; if (l > .2) { p.x += x * this.speed * dt; p.y += y * this.speed * .8 * dt; p.speed = 0; p.pose = this.poses.move; p.faceV(x, y); [p.x, p.y] = hitSolid(G.zone, p.x, p.y, 8); if ((this.rt = (this.rt || 0) - dt) <= 0) { this.rt = .55; Sfx.n({ ty: 'noise', f: 300, v: .06, t: .12 }); } if (this.looking()) { this.seenT += dt; if (this.seenT > .5) this.seen(); } else this.seenT = 0; this.onMove && this.onMove(); } else p.pose = this.limp ? this.poses.limp : this.poses.still; if (In.hit('run')) { this.mode = 'idle'; this.stop(); } if (g) return; }
    if (pl && In.hit('act')) { if (pl.read) this.read(b); else if (pl.v) this.verb(pl.v); }
  }
  // nobody is looking, nor just about to
  safe() { return !this.watch.some(w => !w.off && (w.st === 'look' || w.turn)); }
  // the next useful thing. The big button always is this, so that it can never be a dead end
  plan() {
    if (this.mode === 'roll' && this.goal) return { hold: 'roll' }; const b = this.b, n = this.next && this.next(b); if (n) return { t: n[0], v: n[1], c: n[2] }; if (!b || b.free) return null; if (!b.read) return { t: 'Read the binding', read: 1 };
    return !this.canSlacken || this.canSlacken(b) === true ? { hold: 'work' } : { t: 'Pull at this one', v: 'SLACKEN' };
  }
  words(pl, safe) { if (!pl.hold) return [pl.t, pl.c || '']; const c = pl.hold === 'work' ? ' work' : ''; if (!safe) return this.on && !this.sure ? ['Let go!', 'warn' + c] : ['Hold still…', 'dim' + c]; if (this.on) return [Settings.hold ? 'Keep holding…' : 'Stop', 'go' + c]; return [(Settings.hold ? 'Hold to ' : 'Start to ') + (pl.hold === 'roll' ? this.goal.t : 'work it loose'), c.trim()]; }
  // a held button works; so do quick taps. She won't begin under anyone's eyes, but she can be caught still at it
  holding(safe, dt) { if (In.hit('act')) { this.tog = !this.tog; this.tapT = safe ? .4 : 0; } else this.tapT = safe ? Math.max(0, (this.tapT || 0) - dt) : 0; const want = Settings.hold ? In.down('act') || this.tapT > 0 : this.tog; return want && (safe || (this.on && !this.sure)); }
  read(b) { this.reading = true; const first = !G.S.knots.length; this.p.pose = this.poses.read; this.paused += this.softRead ? 0 : 0; UI.readKnot(b.knot, { first, known: b.read, }).then(async ok => { this.reading = false; this.stop(); if (ok && !b.read) { this.binds.forEach(q => { if (q.knot === b.knot) q.read = true; }); /* the same knot twice is only one thing to learn */ learnKnot(b.knot); await this.run(async () => { await think(KNOTS[b.knot].file); if (this.onRead) await this.onRead(b); if (this.best && !this.over) this.sel = Math.max(0, this.best()); }); } }); }
  async verb(v) {
    const b = this.b, p = this.p; this.tog = false; if (this.onVerb && await this.onVerb(v) === true) return;
    if (v === 'SLACKEN') { if (!b || b.free) return; if (!b.read) return this.run(() => think('I can’t loosen what I haven’t read.')); const r = this.canSlacken ? this.canSlacken(b) : true; if (r !== true) { this.run(async () => { if (typeof r === 'string') await think(r); else await r(); }); return; } if (this.limp) this.limp = false; this.mode = 'ready'; p.pose = this.poses.still; }
    if (v === 'FEIGN') { if (this.limp) { this.limp = false; this.stop(); return; } this.limp = true; this.mode = 'idle'; this.stop(); Sfx.breath(1.4); if (this.onFeign) this.run(() => this.onFeign()); }
    if (v === 'ROLL') { if (this.noRoll) return this.run(() => think(this.noRoll)); this.limp = false; this.mode = this.mode === 'roll' ? 'idle' : 'roll'; if (this.mode === 'roll') UI.toast('<i>Shoulders. Hips. A bound body is not an immobile body.</i>'); }
    if (v === 'REACH') { const near = this.items.filter(i => !i.taken && Math.hypot(i.x - p.x, (i.y - p.y) / .7) < (i.r || 34)); if (!near.length) return this.run(() => think(this.noReach || 'Stone. More stone. A little sawdust. Nothing I can hold.')); const k = await this.run(() => pickOne(near.map(i => i.t).concat('Leave it'), { prompt: 'Within reach of two bound hands:' })); if (k < near.length) { near[k].taken = near[k].keep ? false : true; await this.run(() => near[k].fn(near[k])); } }
    if (v === 'ASK') { if (!this.onAsk) return this.run(() => think(this.noAsk || 'There is no one here to ask.')); this.run(() => this.onAsk()); }
  }
  freeBind(b) { b.free = true; b.slack = 1; this.stop(); this.mode = 'idle'; Sfx.slip(); dustPuff(this.p.x, this.p.y + 2, 26); this.on = this.tog = false; const nx = this.best ? this.best() : this.binds.findIndex(q => !q.free); if (nx >= 0) this.sel = nx; this.run(async () => { let t = 0; await waitFn(dt => { t += dt * 1.6; UI.inset(b.knot, 1, Math.min(.98, t), '<b>Loose.</b>'); return t >= 1; }); if (this.onFree) await this.onFree(b); if (this.binds.every(q => q.free) && this.onAll) await this.onAll(); }); }
  seen() { if (this.busySeen) return; this.busySeen = true; this.seenT = 0; const w = this.watch.find(q => q.st === 'look') || this.watch[0]; this.caught++; Sfx.bad(); this.run(async () => { this.mode = 'idle'; this.stop(); G.cam.shake = 2; if (this.onSeen) await this.onSeen(w); else { const b = this.b; w.a.path = null; w.a.pose = null; await walkTo(w.a, this.p.x + 24, this.p.y + 6, 90); w.a.face(this.p); w.a.pose = 'kneelwork'; await say(w.a.spec, this.retie[(this.caught - 1) % this.retie.length]); Sfx.taut(); if (b) b.slack = (b.slack || 0) * .5; await wait(.5); if (this.caught === 2) { this.sure = true; await think('I’ve got the rhythm of it now. When the noise stops, my hands stop by themselves.', 'sly'); } } this.strict = Math.min(1.5, this.strict * 1.12); this.on = this.tog = false; const o = this.failObs[(this.caught - 1) % Math.max(1, this.failObs.length)]; if (o) learnObs(o); for (const q of this.watch) { q.i = q.seq.length - 1; q.tt = .1; q.st = 'look'; q.turn = false; } this.busySeen = false; }); }
}
/* ================================================================ */
const Stealth = {
  // guards: [{a, nodes:[[x,y,wait]], sp}], returns when goal() is true; onCaught resets
  run({ guards, goal, caught, tick }) {
    G.control = true; G.sneak = true; let busy = false; for (const g of guards) { g.i = 0; g.w = 0; g.a.solid = false; g.a.guard = true; } const p = G.player;
    return new Promise(res => { G.onUpdate = dt => {
      G.extraLights = G.extraLights.filter(l => !l.grd); if (busy) return; for (const g of guards) {
        const a = g.a, n = g.nodes[g.i], f = a.dir * Math.PI / 4; G.extraLights.push({ grd: 1, x: a.x + Math.sin(f) * 48, y: a.y + Math.cos(f) * 30, z: 90, r: 40, c: [1, .72, .4], i: .85, spot: true, fl: 'candle', seed: a.id }); G.extraLights.push({ grd: 1, x: a.x + Math.sin(f) * 9, y: a.y + Math.cos(f) * 6, z: 26, r: 72, c: [1, .6, .28], i: .7, fl: 'candle', sh: true, seed: a.id });
        if (UI.modal || G.busy) continue; if (g.w > 0) { g.w -= dt; a.speed = 0; if (g.w <= 0) g.i = (g.i + 1) % g.nodes.length; } else { const dx = n[0] - a.x, dy = (n[1] - a.y) / .8, d = Math.hypot(dx, dy); if (d < 3) { g.w = (n[2] || .8); if (n[3] !== undefined) a.dir = n[3]; a.speed = 0; } else { const sp = g.sp || 44; a.x += dx / d * sp * dt; a.y += dy / d * sp * .8 * dt; a.speed = sp; a.faceV(dx, dy); } }
        const dx = p.x - a.x, dy = (p.y - a.y) / .7, d = Math.hypot(dx, dy), dot = (dx * Math.sin(f) + dy * Math.cos(f)) / (d || 1); let see = (d < 104 * (this.soft || 1) && dot > .62) || d < 17; if (see) for (let t = .15; t < .95; t += .08) { const X = lerp(a.x, p.x, t), Y = lerp(a.y, p.y, t); if (G.zone.solids.some(s => s[3] !== -1 && X > s[0] && X < s[0] + s[2] && Y > s[1] - 2 && Y < s[1] + s[3] + 2)) { see = false; break; } } g.see = see ? (g.see || 0) + dt * (d < 50 ? 2.2 : 1) : Math.max(0, (g.see || 0) - dt); if (see && g.see > .08 && !g.hm) { g.hm = true; UI.caption('“Who’s there?”', 1.2); a.speed = 0; } if (!see && !g.see) g.hm = false; if (g.see > .55) { busy = true; g.see = 0; Sfx.bad(); p.speed = 0; Explore.go(() => caught(g)).then(() => { busy = false; }); return; } }
      if (tick) tick(dt); if (goal()) { G.onUpdate = null; G.sneak = false; G.extraLights = G.extraLights.filter(l => !l.grd); res(); }
    }; });
  }
};

/* captors on a cycle: watcher(actor, [steps], opts) */
const watcher = (a, seq, o = {}) => { a.solid = false; const w = Object.assign({ a, seq, i: 0, st: seq[0].s, tt: seq[0].t }, o); if (seq[0].x !== undefined) { a.x = seq[0].x; a.y = seq[0].y; } if (seq[0].pose) a.pose = seq[0].pose; if (seq[0].d !== undefined) a.dir = seq[0].d; return w; };
/* a run of arrows, answered in time with nobody in particular */
function steps(seq, o = {}) {
  return new Promise(res => { const box = el('div', 'seq', `<b>${o.title || ''}</b><div>${seq.map(d => `<i data-d="${d}">${{ up: '▲', down: '▼', left: '◀', right: '▶' }[d]}</i>`).join('')}</div><div class="dp">${['left', 'up', 'down', 'right'].map(d => `<button data-k="${d}" aria-label="${d}">${{ up: '▲', down: '▼', left: '◀', right: '▶' }[d]}</button>`).join('')}</div>`); $('#ui').append(box); const K = [...box.querySelectorAll('i')]; box.querySelectorAll('[data-k]').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); In.press(b.dataset.k); })); let i = 0, miss = 0, t = 0; UI.modal++; K[0].className = 'on'; const ep = G.epoch; const hit = d => { if (d === seq[i]) { K[i].className = 'ok'; Sfx.ui(); o.on && o.on(i, d); i++; if (K[i]) K[i].className = 'on'; } else { miss++; K[i].classList.add('no'); setTimeout(() => K[i] && K[i].classList.remove('no'), 250); Sfx.bad(); o.miss && o.miss(miss); } };
    waitFn(dt => { t += dt; if (i < seq.length) { for (const d of ['up', 'down', 'left', 'right']) if (In.hit(d)) { hit(d); break; } if (G.bot && t > .1) { t = 0; hit(seq[i]); } return false; } return (o.end = (o.end || 0) + dt) > .35; }).then(() => { box.remove(); UI.modal--; if (ep === G.epoch) res(miss); }); });
}
