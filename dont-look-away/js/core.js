// Core: canvas, bitmap font, input, clock, layer stack, save slots.
'use strict';
// The view is 480x270 on wide screens. On a phone held upright (PT) it is about 240 wide and as tall as the glass.
let W = 480, H = 270, PT = false, TOUCH = matchMedia('(pointer:coarse)').matches; const TAU = Math.PI * 2;
const screenC = document.getElementById('screen'), screenG = screenC.getContext('2d');
let buf = mk(W, H), G = buf.getContext('2d'); const viewHooks = [];
function setView(w, h, pt) { W = w; H = h; PT = pt; buf = mk(W, H); G = buf.getContext('2d'); for (const f of viewHooks) f(); }
function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
const hash = (x, y = 0) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];
const rgb = h => { if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
const hex = (r, g, b) => '#' + [r, g, b].map(v => clamp(v | 0, 0, 255).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const p = rgb(a), q = rgb(b); return hex(lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)); };
const dark = (c, t = .35) => mix(c, '#0c0a24', t), light = (c, t = .3) => mix(c, '#ffe9c4', t);
const rgba = (c, a) => { const p = rgb(c); return `rgba(${p[0]},${p[1]},${p[2]},${a})`; };

// ---------- 5x7 bitmap font ----------
const FONT = '0000000000 00005F0000 0007000700 147F147F14 242A7F2A12 2313086462 3649562050 0000070000 001C224100 0041221C00 2A1C7F1C2A 08083E0808 0050300000 0808080808 0060600000 2010080402 3E5149453E 00427F4000 4261514946 2141454B31 1814127F10 2745454539 3C4A494930 0171090503 3649494936 064949291E 0036360000 0056360000 0814224100 1414141414 0041221408 0201510906 324979413E 7E1111117E 7F49494936 3E41414122 7F4141221C 7F49494941 7F09090901 3E4149497A 7F0808087F 00417F4100 2040413F01 7F08142241 7F40404040 7F020C027F 7F0408107F 3E4141413E 7F09090906 3E4151215E 7F09192946 4649494931 01017F0101 3F4040403F 1F2040201F 3F4038403F 6314081463 0708700807 6151494543 007F414100 0204081020 0041417F00 0402010204 4040404040 0001020400 2054545478 7F48444438 3844444420 384444487F 3854545418 087E090102 18A4A4A47C 7F08040478 00447D4000 4080847D00 7F10284400 00417F4000 7C04180478 7C08040478 3844444438 FC24242418 18242418FC 7C08040408 4854545420 043F444020 3C4040207C 1C2040201C 3C4030403C 4428102844 1CA0A0A07C 4464544C44 0008364100 00007F0000 0041360800 0804080408'.split(' ').map((s, i) => {
  let c = s.match(/../g).map(h => parseInt(h, 16));
  if (i === 0) return [0, 0, 0];
  while (c.length > 1 && !c[0]) c.shift(); while (c.length > 1 && !c[c.length - 1]) c.pop(); return c;
});
const DASH = [8, 8, 8, 8, 8, 8, 8, 8];
const glyph = ch => ch === '—' ? DASH : FONT[ch.charCodeAt(0) - 32] || FONT[31];
const norm = s => String(s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...');
const textW = s => { let w = 0; for (const c of norm(s)) w += glyph(c).length + 1; return w; };
const tcache = new Map();
function text(g, s, x, y, col = '#fff', o = {}) {
  s = norm(s); if (!s) return 0; const w = textW(s), k = col + '|' + s; let c = tcache.get(k);
  if (!c) { c = mk(w, 9); const q = c.getContext('2d'); q.fillStyle = col; let px = 0; for (const ch of s) { const gl = glyph(ch); gl.forEach((b, i) => { for (let r = 0; r < 8; r++) if (b >> r & 1) q.fillRect(px + i, r, 1, 1); }); px += gl.length + 1; } if (tcache.size > 900) tcache.clear(); tcache.set(k, c); }
  const sc = o.scale || 1; x = Math.round(o.center ? x - w * sc / 2 : o.right ? x - w * sc : x); y = Math.round(y);
  if (o.shadow !== false) text(g, s, x + sc, y + sc, '#08060f', { shadow: false, scale: sc });
  g.drawImage(c, x, y, w * sc, 9 * sc); return w;
}
function wrap(s, w) { const out = []; for (const para of norm(s).split('\n')) { let l = ''; for (const word of para.split(' ')) { const t = l ? l + ' ' + word : word; if (textW(t) > w && l) { out.push(l); l = word; } else l = t; } out.push(l); } return out; }
// Large pulp lettering: a system serif, thresholded so it stays hard-edged.
const bigCache = {};
function bigText(g, s, x, y, size, col, o = {}) {
  const k = [s, size, col, o.font, o.edge].join('|'); let c = bigCache[k]; if (c && o.fit && c.width > o.fit && size > 10) return bigText(g, s, x, y, Math.max(10, Math.min(size - 1, Math.floor(size * o.fit / c.width))), col, o);
  if (!c) {
    const f = `${o.style || 'italic 900'} ${size}px ${o.font || 'Georgia,"Times New Roman",serif'}`; const m = mk(1, 1).getContext('2d'); m.font = f;
    const w = Math.ceil(m.measureText(s).width) + 16; c = mk(w, size * 1.5); const q = c.getContext('2d'); q.font = f; q.textBaseline = 'top'; q.fillStyle = '#fff'; q.fillText(s, 6, 4);
    const d = q.getImageData(0, 0, c.width, c.height), A = rgb(col), B = rgb(o.edge || '#8a1026'), src = d.data.slice(); const on = (px, py) => px >= 0 && py >= 0 && px < c.width && py < c.height && src[(py * c.width + px) * 4 + 3] > 110;
    for (let py = 0; py < c.height; py++) for (let px = 0; px < c.width; px++) { const i = (py * c.width + px) * 4; let v = null; if (on(px, py)) { v = !on(px, py - 1) ? rgb(light(col, .6)) : py > size * .72 ? rgb(mix(col, '#ff8a1e', .45)) : A; } else if (on(px - 1, py - 1) || on(px - 2, py - 2) || on(px - 1, py) || on(px, py - 1)) v = B; else if (on(px + 1, py) || on(px, py + 1) || on(px - 3, py - 3)) v = [10, 6, 16]; d.data[i + 3] = v ? 255 : 0; if (v) { d.data[i] = v[0]; d.data[i + 1] = v[1]; d.data[i + 2] = v[2]; } }
    q.putImageData(d, 0, 0); bigCache[k] = c; if (o.fit && c.width > o.fit && size > 10) return bigText(g, s, x, y, size, col, o);
  }
  g.drawImage(c, Math.round(o.center ? x - c.width / 2 : x), Math.round(y)); return c.width;
}

// ---------- input ----------
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', KeyZ: 'act', Enter: 'act', Space: 'act', KeyE: 'act', KeyX: 'gaze', ShiftLeft: 'gaze', ShiftRight: 'gaze', KeyC: 'wheel', KeyQ: 'wheel', Tab: 'wheel', Escape: 'menu', KeyP: 'menu' };
const kd = {}, pd = {}, td = {}, down = {}, hit = {}; const queued = {};
const axis = { x: 0, y: 0 }; let tAxis = null, padSeen = false;
addEventListener('keydown', e => { const a = KEYS[e.code]; if (!a) return; e.preventDefault(); TOUCH = false; if (!e.repeat) queued[a] = 1; kd[e.code] = 1; Snd.wake(); });
addEventListener('keyup', e => { delete kd[e.code]; });
addEventListener('blur', () => { for (const k in kd) delete kd[k]; for (const k in td) delete td[k]; tAxis = null; stick = null; ptrs.clear(); });
// Touch and mouse. Buttons are drawn on the canvas each frame and registered here, so what you see is what you can press.
let hots = [], stick = null; const ptrs = new Map();
const hot = (x, y, w, h, fn) => hots.push({ x, y, w, h, fn });
function btn(g, label, x, y, w, h, act, o = {}) { const on = typeof act === 'string' && td[act], c = o.col || '#7d1633'; P(g, '#07050e', x - 1, y - 1, w + 2, h + 2); P(g, on ? '#ffd84a' : light(c, .35), x, y, w, h); P(g, on ? '#b3203f' : c, x + 1, y + 1, w - 2, h - 2); P(g, light(c, .2), x + 2, y + 2, w - 4, 1); text(g, label, x + w / 2, y + h / 2 - 4, o.ink || '#ffe9ad', { center: 1 }); hots.push(typeof act === 'string' ? { x, y, w, h, a: act } : { x, y, w, h, fn: act }); }
{
  const at = e => { const r = screenC.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
  const wrapEl = document.getElementById('wrap');
  wrapEl.addEventListener('pointerdown', e => { e.preventDefault(); Snd.wake(); screenC.focus({ preventScroll: true }); try { wrapEl.setPointerCapture(e.pointerId); } catch (_) { } TOUCH = e.pointerType !== 'mouse' || TOUCH && PT; const [x, y] = at(e), q = { x, y, t: T }; ptrs.set(e.pointerId, q);
    for (let i = hots.length - 1; i >= 0; i--) { const h = hots[i], m = 4; if (x > h.x - m && x < h.x + h.w + m && y > h.y - m && y < h.y + h.h + m) { if (h.fn) h.fn(); else { queued[h.a] = 1; td[h.a] = 1; q.a = h.a; } return; } }
    const top = layers[layers.length - 1]; if (top?.press) { q.layer = top; top.press(x, y); } else if (top) { queued.act = 1; td.act = 1; q.a = 'act'; } else q.w = 1; });
  wrapEl.addEventListener('pointermove', e => { const q = ptrs.get(e.pointerId); if (!q) return; const [x, y] = at(e); if (q.layer) q.layer.drag?.(x, y); else if (q.w) { const dx = x - q.x, dy = y - q.y, l = Math.hypot(dx, dy); if (l > 7 || q.moved) { q.moved = 1; World.path = null; const m = 26; if (l > m) { q.x = x - dx / l * m; q.y = y - dy / l * m; } stick = { x: q.x, y: q.y, dx: x - q.x, dy: y - q.y }; tAxis = l > 5 ? { x: clamp((x - q.x) / 18, -1, 1), y: clamp((y - q.y) / 18, -1, 1) } : null; } } });
  const up = e => { const q = ptrs.get(e.pointerId); if (!q) return; ptrs.delete(e.pointerId); Snd.wake(); if (q.a) delete td[q.a]; q.layer?.lift?.(); if (q.w) { tAxis = null; stick = null; if (!q.moved && e.type === 'pointerup' && !layers.length) World.tap(q.x, q.y); } };
  wrapEl.addEventListener('pointerup', up); wrapEl.addEventListener('pointercancel', up); addEventListener('contextmenu', e => e.preventDefault());
}
const ACTS = ['up', 'down', 'left', 'right', 'act', 'gaze', 'wheel', 'menu'];
function pollInput() {
  const now = {}; for (const c in kd) now[KEYS[c]] = 1; for (const a in td) now[a] = 1;
  let ax = 0, ay = 0; let gp = null; try { gp = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected); } catch (e) { }
  if (gp) { const b = i => gp.buttons[i]?.pressed; if (gp.buttons.some(q => q.pressed)) { padSeen = true; Snd.wake(); }
    if (b(0)) now.act = 1; if (b(1) || b(2) || b(7)) now.gaze = 1; if (b(4) || b(5) || b(3)) now.wheel = 1; if (b(9) || b(8)) now.menu = 1; if (b(12)) now.up = 1; if (b(13)) now.down = 1; if (b(14)) now.left = 1; if (b(15)) now.right = 1;
    const dx = gp.axes[0] || 0, dy = gp.axes[1] || 0; if (Math.hypot(dx, dy) > .28) { ax = dx; ay = dy; } }
  if (tAxis) { ax = tAxis.x; ay = tAxis.y; }
  if (ax > .45) now.right = 1; if (ax < -.45) now.left = 1; if (ay > .45) now.down = 1; if (ay < -.45) now.up = 1;
  if (!ax && !ay) { ax = (now.right ? 1 : 0) - (now.left ? 1 : 0); ay = (now.down ? 1 : 0) - (now.up ? 1 : 0); }
  const l = Math.hypot(ax, ay); if (l > 1) { ax /= l; ay /= l; } axis.x = ax; axis.y = ay;
  for (const a of ACTS) { hit[a] = !!(queued[a] || now[a] && !down[a]); down[a] = !!now[a]; delete queued[a]; }
}
const keyName = a => TOUCH && !padSeen ? { act: 'TAP', gaze: 'GAZE', wheel: 'TAP', menu: 'BOOK' }[a] : padSeen ? { act: 'A', gaze: 'X', wheel: 'LB', menu: 'START' }[a] : { act: 'Z', gaze: 'X', wheel: 'C', menu: 'ESC' }[a];

// ---------- clock, layers ----------
let T = 0; const timers = []; const layers = [];
const wait = ms => new Promise(r => timers.push({ t: T + ms / 1000, r }));
function run(layer) { return new Promise(r => { layer.end = v => { const i = layers.indexOf(layer); if (i >= 0) layers.splice(i, 1); r(v); }; layers.push(layer); layer.enter?.(); }); }
const fade = { v: 0, to: 0, sp: 1, col: '#05040a' };
async function fadeTo(v, ms = 450) { fade.to = v; fade.sp = Math.abs(v - fade.v) / (ms / 1000) || 1; await wait(ms + 20); }
let shake = 0, flash = 0, flashCol = '#fff';

// ---------- settings and save ----------
const store = { get(k) { try { return JSON.parse(localStorage.getItem('dla.' + k)); } catch (e) { return this.mem?.[k] ?? null; } }, set(k, v) { (this.mem ||= {})[k] = v; try { localStorage.setItem('dla.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
const opt = Object.assign({ crt: 0, music: 7, sfx: 8, speed: 2, steady: 0 }, store.get('opt') || {});
const newState = () => ({ ch: 1, f: {}, tells: {}, cmds: ['LOOK AT ME', "DON'T MOVE"], dev: 0, tender: 0, cold: 0, stay: 0, map: 'lot', x: 0, y: 0, time: 0, quest: '' });
let S = newState();
const save = slot => { if (World.map) { S.map = World.map.id; S.x = World.p.x; S.y = World.p.y; } return store.set(slot || 'save', S); };
const buzz = ms => { if (TOUCH) try { navigator.vibrate?.(ms); } catch (e) { } };
