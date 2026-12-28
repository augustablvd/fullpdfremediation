'use strict';
/* ------------------------------------------------------------------
   Portraits. The same drawings as the sprites, at eight times the
   size, with a face that can do something about what it is hearing.
   Drawn live: they breathe, blink, look away and talk.
------------------------------------------------------------------- */
const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const FACES = {
  gwen: { bg: ['#9a6a3a', '#2a1614'], hair: 'heavy', age: 0, brow: 1.05, lipw: 1, eye: 1.16, cloth: 'peter', lash: 1 },
  gwenMaid: { of: 'gwen', bg: ['#8a4a20', '#241010'], cloth: 'maid' },
  simone: { bg: ['#26284e', '#0c0a16'], hair: 'updo', age: .4, brow: 1.1, lipw: 1.05, eye: 1, cloth: 'strapless', lash: 1.2, jaw: 1.02, lid: .3 },
  lucien: { bg: ['#3a2c26', '#100c0e'], hair: 'swept', age: .6, brow: 1.4, cloth: 'suit', jaw: 1.05 },
  anselm: { bg: ['#4a2e18', '#120b08'], hair: 'tonsure', age: .6, brow: .9, cloth: 'habit', jaw: .92 },
  bastien: { bg: ['#2f3a3a', '#0e1010'], hair: 'crop', age: .2, brow: 1.4, cloth: 'work', beard: 1 },
  odile: { bg: ['#4a2028', '#140a0c'], hair: 'greybun', age: 1, brow: .8, cloth: 'peter', lash: .6 },
  colette: { bg: ['#4a3420', '#120c0a'], hair: 'part', age: .7, brow: .95, cloth: 'binder', lash: .8, specs: 1, lid: .25 },
  theo: { bg: ['#3a2c20', '#100c0a'], hair: 'crop', age: 0, brow: 1.1, cloth: 'binder', jaw: .95 },
  orchidee: { bg: ['#34184a', '#0c0612'], hair: 'waves', age: .5, brow: 1, cloth: 'strapless', lash: 1.5, orchid: 1, lid: .45 },
  lis: { bg: ['#2a2230', '#09070c'], hair: 'bob', age: 0, brow: .8, cloth: 'suit', lash: 1, lid: .4 },
  lys: { of: 'lis', flip: 1 },
  ada: { bg: ['#5a3a1a', '#160c08'], hair: 'turban', age: .8, brow: 1, cloth: 'tux', lash: .8, monocle: 1, lid: .2 },
  violaine: { bg: ['#5a1a22', '#14080c'], hair: 'bettie', age: 0, brow: 1, cloth: 'dress', lash: 1.4, lipw: 1.1 },
  star: { bg: ['#4a4a5a', '#100e16'], hair: 'waves', age: .2, brow: .7, cloth: 'stole', lash: 1.5, lid: .5, lipw: 1.1 },
  mireille: { bg: ['#2a3448', '#0a0c12'], hair: 'cropf', age: .1, brow: 1.1, cloth: 'work', lash: .5, specs: 1 },
  herald: { bg: ['#5a2018', '#140908'], hair: 'plume', age: .5, brow: 1.2, cloth: 'suit', mous: 1 },
  patronne: { bg: ['#5a3a20', '#160e08'], hair: 'part', age: .9, brow: .9, cloth: 'peter', lash: .3, round: 1 },
  gustave: { bg: ['#4a3420', '#120c08'], hair: 'bald', age: .9, brow: 1.4, cloth: 'work', mous: 1, round: 1 },
  seller1: { bg: ['#3a3424', '#0e0c08'], hair: 'beret', age: 1, brow: 1.3, cloth: 'work', beard: 1 },
  seller2: { bg: ['#4a3018', '#120b08'], hair: 'part', age: .6, brow: 1, cloth: 'shawl', lash: .7 },
  seller3: { bg: ['#34284a', '#0c0912'], hair: 'crop', age: .4, brow: 1.1, cloth: 'suit', specs: 1 },
  guard: { bg: ['#1f2a4a', '#080a14'], hair: 'kepi', age: .4, brow: 1.4, cloth: 'suit', mous: 1 },
  exam1: { bg: ['#4a4030', '#120f0b'], hair: 'greys', age: 1, brow: 1.4, cloth: 'robe', beard: 1, specs: 1 },
  exam2: { bg: ['#4a4030', '#120f0b'], hair: 'greybun', age: .9, brow: .8, cloth: 'robe', specs: 1, lash: .3 },
  exam3: { bg: ['#4a4030', '#120f0b'], hair: 'bald', age: .7, brow: 1.3, cloth: 'robe' },
};
const EXPR = { // browLift, browTilt(+worry/-stern), open, gazeX, gazeY, smile, mouthOpen, blush
  neutral: [0, 0, 1, 0, 0, .15, 0, 0], smile: [1, .1, .92, 0, 0, 1, .12, .15], worry: [2, 1, 1.12, .2, 0, -.55, .1, 0], stern: [-1.5, -1, .82, 0, 0, -.35, 0, 0], surprise: [4, .3, 1.35, 0, 0, 0, .7, .1],
  shy: [1, .7, .8, .55, .7, .45, 0, 1], sly: [.6, -.4, .72, -.5, .1, .8, 0, 0], down: [0, .3, .5, 0, 1, .05, 0, .2], shut: [.5, .4, 0, 0, 0, .25, 0, .4], talk: [.6, 0, 1, 0, 0, .3, .4, 0], tears: [2, 1.1, .9, 0, .3, -.3, .25, .7], warm: [.6, .2, .86, .1, .1, .75, 0, .5],
};
const POSEP = { gwen: 'idle', simone: 'hips', lucien: 'idle', colette: 'arms', ada: 'smoke', orchidee: 'arms', lis: 'idle', lys: 'idle', violaine: 'hips', anselm: 'hold' };
const Portrait = {
  bgs: new Map(),
  bg(who, F, w, h) { // a deco ground per sitter: fan rays and a soft lamp
    let c = this.bgs.get(who); if (c) return c; c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), a = hex(F.bg[0]), b = hex(F.bg[1]); let q = g.createRadialGradient(w * .5, h * .42, 10, w * .5, h * .5, h * .82); q.addColorStop(0, rgba(mix3(a, [255, 220, 160], .28))); q.addColorStop(.45, rgba(a)); q.addColorStop(1, rgba(b)); g.fillStyle = q; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2, h * 1.02); for (let i = 0; i < 22; i++) { g.rotate(TAU / 44); g.save(); g.rotate(-Math.PI); g.fillStyle = i % 2 ? rgba(mix3(a, [255, 214, 140], .4), .16) : rgba(b, .22); g.beginPath(); g.moveTo(0, 0); g.lineTo(-w * .16, -h * 1.5); g.lineTo(w * .16, -h * 1.5); g.fill(); g.restore(); } g.restore(); q = g.createLinearGradient(0, h * .6, 0, h); q.addColorStop(0, rgba(b, 0)); q.addColorStop(1, rgba(b, .8)); g.fillStyle = q; g.fillRect(0, 0, w, h); this.bgs.set(who, c); return c;
  },
  // t: seconds; mouth 0..1; blink 0..1
  draw(cv, who, ex = 'neutral', t = 0, mouth = 0, blink = 0) {
    const W = 400, H = 460; if (cv.width !== W) { cv.width = W; cv.height = H; } const g = cv.getContext('2d'), F = this.face(who); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.bg(who, F, W, H), 0, 0); this.figure(g, who, ex, t, mouth, blink, { x: W * .5 - (F.flip ? -1 : 1) * 10, y: H * .47, K: ((CAST[who] || {}).male ? 12.2 : 12.4) * ({ herald: .84, simone: .94, ada: .9, guard: .94, seller1: .94 }[who] || 1) });
    // lamplight, once, over everything
    g.globalCompositeOperation = 'soft-light'; const L = F.flip ? W * .8 : W * .2, q = g.createRadialGradient(L, 90, 20, L, 130, 430); q.addColorStop(0, 'rgba(255,226,170,.75)'); q.addColorStop(.5, 'rgba(255,190,120,.12)'); q.addColorStop(1, 'rgba(30,8,50,.7)'); g.fillStyle = q; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; return cv;
  },
  face(who) { const b = FACES[who] || FACES.violaine; return Object.assign({}, b.of ? FACES[b.of] : {}, b); },
  // the head sits at (x, y); K is pixels per unit; gaze overrides where the eyes go
  figure(g, who, ex, t, mouth, blink, { x, y, K, yaw, gaze, tilt = 0 }) {
    const F = this.face(who), S = Object.assign({}, CAST[who] || CAST.w0, { cig: false }), E = [...(EXPR[ex] || EXPR.neutral)]; if (who.startsWith('gwen') && ex !== 'stern') { E[0] += .5; E[1] += .38; E[5] += .14; } if (gaze) { E[3] = gaze[0]; E[4] = gaze[1]; } const ph = (t / 5.2) % 1, pose = POSES.idle[2](ph), male = !!S.male, hs = S.head || 1; const P = Object.assign({}, pose, { amp: .55, hy: (F.flip ? .12 : -.1) + E[3] * .05 + Math.sin(t * .7) * .012, hp: (E[4] || 0) * .12 + (ex === 'down' || ex === 'tears' ? .12 : 0) + (ex === 'stern' ? -.05 : 0), ht: tilt + (ex === 'shy' || ex === 'warm' ? .09 : ex === 'sly' ? -.09 : .02) + Math.sin(t * .9) * .012, sw: Math.sin(t * .8) * .35, br: Math.sin(ph * TAU) * 1.5, rh: male ? [10, 0, 30] : [8.4, 1, 30], lh: male ? [-10, 0, 30] : [-8.4, 1, 30] });
    S.h = 1; K /= hs * .5 + .5; const I = new Ink(g, K); I.lw = 2.6 / K / 2; I.sd = .8; I.E = { bl: E[0], bt: E[1], op: E[2] * (1 - blink) * (1 - (F.lid || 0) * .3), gx: E[3], gy: E[4], sm: E[5], mo: Math.max(E[6] * (mouth ? 1 : .85), mouth * .62), blu: E[7], tears: ex === 'tears', age: F.age || 0, lash: F.lash || 0, brow: F.brow || 1, shut: E[2] === 0 || blink > .8 }; g.save(); g.setTransform(K, 0, 0, K, x, y + 66 * ZK * K); I.ox = I.oy = 0; paintFigure(I, S, P, yaw ?? (F.flip ? -.38 : .38), ph); g.restore(); g.setTransform(1, 0, 0, 1, 0, 0);
  },
};
