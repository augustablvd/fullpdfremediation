'use strict';
/* ------------------------------------------------------------------
   Hands. On a phone the lower part of the screen belongs to them: a
   stick that appears wherever the thumb lands, and buttons that say in
   words what they are about to do. A tap on the picture walks there;
   a tap on a person walks over and speaks.
------------------------------------------------------------------- */
const Nav = { // finding the way round the furniture
  S: 8,
  grid(z) {
    const key = z.solids.length; if (z.nav && z.nav.key === key) return z.nav; const S = this.S, W = Math.ceil(z.w / S), H = Math.ceil(z.h / S), g = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = (i + .5) * S, y = (j + .5) * S, q = hitSolid(z, x, y, 9); if (Math.hypot(q[0] - x, q[1] - y) > 1.6) g[j * W + i] = 1; }
    return z.nav = { key, W, H, g };
  },
  path(z, x0, y0, x1, y1, skip) {
    const S = this.S, N = this.grid(z), { W, H } = N, g = N.g.slice(), at = (x, y) => clamp(y / S | 0, 0, H - 1) * W + clamp(x / S | 0, 0, W - 1);
    for (const b of G.actors) if (b !== G.player && b !== skip && b.solid && !b.hidden) for (let y = b.y - 10; y <= b.y + 10; y += S) for (let x = b.x - 16; x <= b.x + 16; x += S) if (Math.hypot(x - b.x, (y - b.y) / .6) < 18) g[at(x, y)] = 1;
    const s = at(x0, y0), e = at(x1, y1), ex = e % W, ey = e / W | 0, D = new Float32Array(W * H).fill(1e9), from = new Int32Array(W * H).fill(-1), h = c => Math.hypot(c % W - ex, (c / W | 0) - ey), heap = [[h(s), s]], done = new Uint8Array(W * H); D[s] = 0; let best = s, bh = h(s), n = 0;
    const push = q => { let i = heap.push(q) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } }, pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (; ;) { let m = i, a = 2 * i + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (a + 1 < heap.length && heap[a + 1][0] < heap[m][0]) m = a + 1; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return r; };
    while (heap.length && n++ < 20000) { const c = pop()[1]; if (done[c]) continue; done[c] = 1; const q = h(c); if (q < bh) { bh = q; best = c; } if (c === e) break; const cx = c % W, cy = c / W | 0; for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { if (!dx && !dy) continue; const X = cx + dx, Y = cy + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const k = Y * W + X; if (g[k] || (dx && dy && (g[cy * W + X] || g[Y * W + cx]))) continue; const d = D[c] + (dx && dy ? 1.414 : 1); if (d < D[k] - 1e-4) { D[k] = d; from[k] = c; push([d + h(k), k]); } } }
    const P = []; for (let c = best; c !== -1 && c !== s; c = from[c]) P.push([(c % W + .5) * S, ((c / W | 0) + .5) * S]); P.reverse(); if (best === e && P.length) P[P.length - 1] = [x1, y1];
    const clear = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.ceil(l / 5); for (let i = 1; i < m; i++) if (g[at(lerp(a[0], b[0], i / m), lerp(a[1], b[1], i / m))]) return false; return true; };
    const out = []; let a = [x0, y0], i = 0; while (i < P.length) { let j = P.length - 1; while (j > i && !clear(a, P[j])) j--; out.push(a = P[j]); i = j + 1; } return { pts: out, len: D[best] * S };
  },
  // what is under a finger, in the room's own measure
  under(X, Y) {
    const z = G.zone, p = G.player; let b = null, bd = 1e9; const t = (d, o) => { if (d < bd) { bd = d; b = o; } };
    for (const a of G.actors) if (a !== p && a.talk && !a.hidden) { const h = 66 * CAST[a.spec].h, dx = Math.abs(X - a.x); if (dx < 21 && Y > a.y - h - 8 && Y < a.y + 10) t(dx * .5, { t: a, x: a.x, y: a.y }); }
    for (const s of G.spots || []) { const d = Math.hypot(X - s.x, Y - s.y + 16); if (d < Math.max(30, (s.r || 30) * .8)) t(d * .6, { t: s, x: s.x, y: s.y }); }
    for (const s of z.spots) if (EXAM[s.ex]) { const d = Math.hypot(X - s.x, (Y - s.y + 24) * .8); if (d < Math.max(30, s.r * .72)) t(d * .8 + 6, { t: s, x: s.x, y: s.y }); }
    if (!b) for (const e of z.exits) { const r = e.r; if (X > r[0] - 10 && X < r[0] + r[2] + 10 && Y > r[1] - (r[1] < z.h / 2 && r[3] < 30 ? 78 : 16) && Y < r[1] + r[3] + 14) t(0, { exit: 1, x: r[0] + r[2] / 2, y: r[1] + r[3] / 2 }); }
    return b;
  },
  go(X, Y) {
    if (!G.control || G.busy || UI.modal || !G.player || G.post.fade > .3) return; const z = G.zone, p = G.player, u = this.under(X, Y), g = u || { x: X, y: Y }; const N = this.grid(z); let gx = clamp(g.x, 6, z.w - 6), gy = clamp(g.y, z.T0 - 8, z.h - 5);
    const r = this.path(z, p.x, p.y, gx, gy, u && u.t); Explore.nav = { ...r, i: 0, t: u && u.t, exit: u && u.exit, goal: [gx, gy], stuck: 0, run: r.len > 210 && !G.sneak, tries: 0 }; if (u && u.exit) Explore.nav.pts.push([gx, gy]); Hands.mark(u && u.t ? g.x : r.pts.length ? r.pts.at(-1)[0] : X, u && u.t ? g.y : r.pts.length ? r.pts.at(-1)[1] : Y); Sfx.ui();
  },
  // which way to push the stick this instant
  steer(dt) {
    const n = Explore.nav, p = G.player; if (!n) return null; if (n.t && n.t.spec && n.tries < 4 && Math.hypot(n.t.x - n.goal[0], n.t.y - n.goal[1]) > 30) { const r = this.path(G.zone, p.x, p.y, n.t.x, n.t.y, n.t); Object.assign(n, r, { i: 0, goal: [n.t.x, n.t.y], tries: n.tries + 1 }); }
    while (n.i < n.pts.length) { const q = n.pts[n.i], dx = q[0] - p.x, dy = (q[1] - p.y) / .8, d = Math.hypot(dx, dy); if (d < 4) { n.i++; continue; } if (n.lx !== undefined && Math.hypot(p.x - n.lx, p.y - n.ly) < 12 * dt) n.stuck += dt; n.lx = p.x; n.ly = p.y; if (n.stuck > .4) break; return [dx / d, dy / d]; }
    Explore.nav = null; if (n.t) p.face(n.t); return null;
  }
};
const Hands = {
  btns: {}, cues: '', sx: 0, id: null,
  init() {
    const pad = $('#pad'), ring = $('#ring'), nub = $('#nub'), game = $('#game'); const touch = () => { document.body.classList.add('touch'); In.src = 'touch'; };
    if (matchMedia('(hover:none) and (pointer:coarse)').matches || navigator.maxTouchPoints > 1 && !matchMedia('(any-hover:hover)').matches) touch();
    addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touch(); audioInit(); }, true);
    let ox, oy, t0, moved, onpic, last = ''; const Rk = 42;
    const nav = () => { const k = Math.abs(In.tx) > Math.abs(In.ty) ? (In.tx > .6 ? 'right' : In.tx < -.6 ? 'left' : '') : (In.ty > .6 ? 'down' : In.ty < -.6 ? 'up' : ''); if (k !== last) { last = k; if (k) In.press(k); } };
    const put = (x, y) => { const r = $('#hands').getBoundingClientRect(); ring.style.transform = `translate(${x - r.left}px,${y - r.top}px)`; ring.classList.add('live'); };
    const mv = e => { let dx = e.clientX - ox, dy = e.clientY - oy; const d = Math.hypot(dx, dy); if (d > Rk * 1.25) { ox += dx * (1 - Rk * 1.25 / d); oy += dy * (1 - Rk * 1.25 / d); dx = e.clientX - ox; dy = e.clientY - oy; put(ox, oy); } const m = Math.min(1, d / Rk) || 0, a = Math.atan2(dy, dx); In.tx = Math.cos(a) * m; In.ty = Math.sin(a) * m; In.touch.run = m > .97 && !G.sneak; nub.style.transform = `translate(${In.tx * Rk * .8}px,${In.ty * Rk * .8}px)`; nav(); };
    const up = () => { this.id = null; In.tx = In.ty = 0; In.touch.run = false; last = ''; nub.style.transform = ''; ring.style.transform = ''; ring.classList.remove('live'); document.body.classList.remove('steer'); };
    game.addEventListener('pointerdown', e => {
      if (this.id !== null || UI.menu || e.target.closest('button,input,#menu,#dlg.pick,#knot,#wheel,.seq')) return; onpic = !!e.target.closest('#stage'); this.id = e.pointerId; ox = e.clientX; oy = e.clientY; t0 = performance.now(); moved = false; try { game.setPointerCapture(this.id); } catch (x) { }
      if (!onpic && e.target.closest('#pad') && !UI.q) { moved = true; put(ox, oy); document.body.classList.add('steer'); }
    });
    game.addEventListener('pointermove', e => { if (e.pointerId !== this.id || UI.q) return; if (!moved) { if (Math.hypot(e.clientX - ox, e.clientY - oy) < 9 || (onpic && e.pointerType === 'mouse')) return; moved = true; put(ox, oy); document.body.classList.add('steer'); } mv(e); });
    game.addEventListener('pointerup', e => { if (e.pointerId !== this.id) return; const tap = !moved && performance.now() - t0 < 500; up(); if (!tap || UI.menu) return; if (UI.q) { if (!UI.q.choice) UI.adv(); return; } if (onpic) { const r = $('#stage').getBoundingClientRect(); Nav.go((e.clientX - r.left) / UI.scale + G.cam.x, (e.clientY - r.top) / UI.scaleY + G.cam.y); } });
    game.addEventListener('pointercancel', e => { if (e.pointerId === this.id) up(); }); addEventListener('blur', up);
    for (const b of document.querySelectorAll('#hbar [data-a]')) this.wire(b, b.dataset.a);
    // reading a knot: swipe the way the cord goes
    const K = $('#knot'); let ky = null; K.addEventListener('pointerdown', e => { ky = e.target.closest('button') ? null : e.clientY; }); K.addEventListener('pointerup', e => { if (ky === null) return; const d = e.clientY - ky; ky = null; if (Math.abs(d) > 26) UI.kAns(d < 0); });
    $('#kover').onclick = () => UI.kAns(true); $('#kunder').onclick = () => UI.kAns(false); $('#kquit').onclick = () => UI.kQuit(); $('#wquit').onclick = () => In.press('wheel');
  },
  wire(b, a) { // a button is a key: it can be tapped or held
    const off = () => { b.fing = b.late = false; In.touch[a] = false; b.classList.remove('on'); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (e.pointerType === 'touch') In.src = 'touch'; b.fing = true; try { b.setPointerCapture(e.pointerId); } catch (x) { } if (b.classList.contains('cue') && this.fresh()) { b.late = true; return; } In.press(a); In.touch[a] = true; b.classList.add('on'); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, off); b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('click', e => { if (e.detail === 0) In.press(a); });
  },
  // the buttons say what they do; they are kept, not rebuilt, so a finger can stay down on one while its words change
  show(list) {
    const key = JSON.stringify(list); if (key === this.cues) return; this.cues = key; list.forEach(([a, t, k], i) => { let b = this.btns[a]; if (!b) { b = this.btns[a] = el('button', 'cue'); this.wire(b, a); $('#acts').append(b); } b.innerHTML = t; b.className = 'cue ' + a + (k ? ' ' + k : '') + (i === list.length - 1 ? ' last' : '') + (b.classList.contains('on') ? ' on' : ''); b.style.order = i; });
    for (const a in this.btns) if (!list.some(l => l[0] === a)) { this.btns[a].className = 'cue off'; In.touch[a] = false; } // hidden, never taken away: a finger may still be on it
  },
  // the last tap of a conversation is not the first of what follows; but a finger that stays down means it
  fresh() { return performance.now() - (this.qt || 0) < 300; },
  still() { if (this.fresh()) return; for (const a in this.btns) { const b = this.btns[a]; if (b.fing && !In.touch[a] && !b.classList.contains('off')) { if (b.late) In.press(a); b.late = false; In.touch[a] = true; b.classList.add('on'); } } },
  mark(x, y) { this.mk = [x, y]; const m = $('#tapm'); m.className = ''; void m.offsetWidth; m.className = 'show'; this.mt = .7; },
  update(dt) {
    const c = document.body.classList, cap = G.cap && !G.cap.over, quiet = UI.modal || UI.menu || UI.busyPanel || (cap && G.cap.paused), walk = G.control && !G.busy && !quiet; if (quiet) this.qt = performance.now(); let list = UI.cues || []; if (walk && UI.pt && !list.some(l => l[0] === 'act')) list = [['act', UI.pt], ...list]; if (quiet) list = []; this.show(list); this.still(); c.toggle('cued', !!list.length);
    const mode = !G.started ? 'off' : quiet ? 'quiet' : cap ? (G.cap.mode === 'roll' ? 'roll' : 'cap') : walk ? 'walk' : list.length ? 'cue' : 'idle'; if (mode !== this.mode) { if (this.mode) c.remove('h-' + this.mode); c.add('h-' + mode); this.mode = mode; }
    if (this.mt > 0) { this.mt -= dt; $('#tapm').style.transform = `translate(${(this.mk[0] - G.cam.x) * UI.scale}px,${(this.mk[1] - G.cam.y) * UI.scaleY}px)`; if (this.mt <= 0) $('#tapm').className = ''; }
  }
};
