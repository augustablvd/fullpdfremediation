'use strict';
/* ------------------------------------------------------------------
   Sweet Emma — core: maths, noise, input, settings, save store
   Plain scripts sharing one global scope; load order is in index.html
------------------------------------------------------------------- */
let VW = 640, VH = 360; // the picture, in its own pixels: UI.layout() fits it to the screen
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const hex = h => h.length < 7 ? hex('#' + [...h.slice(1)].map(c => c + c).join('')) : [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(1955);
const pick = a => a[(Math.random() * a.length) | 0];

// value noise from a 256² table
const NT = new Float32Array(65536); { const r = rng(77); for (let i = 0; i < 65536; i++) NT[i] = r(); }
function n2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = NT[((yi & 255) << 8) | (xi & 255)], b = NT[((yi & 255) << 8) | ((xi + 1) & 255)];
  const c = NT[(((yi + 1) & 255) << 8) | (xi & 255)], d = NT[(((yi + 1) & 255) << 8) | ((xi + 1) & 255)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => n2(x, y) * .55 + n2(x * 2.1 + 9, y * 2.1 + 4) * .28 + n2(x * 4.3 + 3, y * 4.3 + 7) * .17;
const h2 = (x, y) => NT[(((y * 57) & 255) << 8) | ((x * 131 + y * 17) & 255)];

/* ---------------- settings & saves (diegetic: she writes) ---------------- */
const Store = {
  mem: {},
  // she used to be called something else: the old key keeps old nights, and pages already written get her name right
  get(k) { try { const v = localStorage.getItem('sweetgwen.' + k); return v ? JSON.parse(v.replace(/Gwendolyn/g, 'Emma')) : (this.mem[k] ?? null); } catch (e) { return this.mem[k] ?? null; } },
  set(k, v) { this.mem[k] = v; try { localStorage.setItem('sweetgwen.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
};
const DEFKEYS = { up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], act: ['KeyE', 'Space', 'Enter'], run: ['ShiftLeft', 'ShiftRight'], wheel: ['KeyR', 'KeyF'], watch: ['KeyQ', null], note: ['KeyN', 'Tab'], pause: ['Escape', 'KeyP'] };
const DEFPAD = { act: 0, run: 1, wheel: 2, watch: 3, note: 8, pause: 9 };
const Settings = Object.assign({ music: .7, sfx: .8, text: 1, flicker: 1, quality: 2, hold: true, big: false, keys: {}, pad: {} }, Store.get('settings') || {});
Settings.keys = Object.assign({}, DEFKEYS, Settings.keys); Settings.pad = Object.assign({}, DEFPAD, Settings.pad);
if (matchMedia('(prefers-reduced-motion: reduce)').matches && !Store.get('settings')) Settings.flicker = .25;
const saveSettings = () => Store.set('settings', Settings);

/* ---------------- input ---------------- */
const ACTIONS = ['up', 'down', 'left', 'right', 'act', 'run', 'wheel', 'watch', 'note', 'pause'];
const In = {
  held: {}, pressed: {}, src: 'keys', keys: new Set(), touch: {}, tx: 0, ty: 0, px: 0, py: 0, padPrev: {}, padHeld: {}, capture: null,
  hit(a) { if (this.pressed[a]) { this.pressed[a] = false; return true; } return false; },
  down(a) { return !!(this.held[a]); },
  axis() {
    let x = (this.down('right') ? 1 : 0) - (this.down('left') ? 1 : 0), y = (this.down('down') ? 1 : 0) - (this.down('up') ? 1 : 0);
    if (Math.hypot(this.tx, this.ty) > .2) { x = this.tx; y = this.ty; } else if (Math.hypot(this.px, this.py) > .25) { x = this.px; y = this.py; }
    const l = Math.hypot(x, y); return l > 1 ? [x / l, y / l] : [x, y];
  },
  flush() { this.pressed = {}; },
  press(a) { this.pressed[a] = true; },
  poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : []; const p = [...pads].find(Boolean); this.px = this.py = 0; const ph = {};
    if (p) {
      this.px = p.axes[0] || 0; this.py = p.axes[1] || 0;
      const b = i => p.buttons[i] && p.buttons[i].pressed;
      if (this.capture && this.capture.pad) { const i = p.buttons.findIndex(q => q.pressed); if (i >= 0 && !this.padAny) { const c = this.capture; this.capture = null; c.fn(i, true); } }
      this.padAny = p.buttons.some(q => q.pressed);
      for (const a in Settings.pad) ph[a] = b(Settings.pad[a]);
      ph.up = b(12) || this.py < -.6; ph.down = b(13) || this.py > .6; ph.left = b(14) || this.px < -.6; ph.right = b(15) || this.px > .6;
      for (const a in ph) if (ph[a] && !this.padHeld[a]) { this.pressed[a] = true; this.src = 'pad'; }
    }
    this.padHeld = ph;
    for (const a of ACTIONS) this.held[a] = Settings.keys[a].some(k => k && this.keys.has(k)) || !!ph[a] || !!this.touch[a];
  }
};
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (In.capture && !In.capture.pad) { e.preventDefault(); const c = In.capture; In.capture = null; c.fn(e.code); return; }
  const a = ACTIONS.filter(a => Settings.keys[a].includes(e.code));
  if (a.length) { if (!(document.activeElement && document.activeElement.type === 'range' && e.code.startsWith('Arrow'))) e.preventDefault(); In.src = 'keys'; if (!e.repeat) for (const q of a) In.pressed[q] = true; }
  In.keys.add(e.code);
});
addEventListener('keyup', e => In.keys.delete(e.code));
addEventListener('blur', () => { In.keys.clear(); In.touch = {}; In.tx = In.ty = 0; });
const keyName = c => !c ? '—' : c.replace(/^Key|^Digit/, '').replace('Arrow', '').replace('ShiftLeft', 'Shift').replace('Escape', 'Esc');
const btn = a => In.src === 'pad' ? ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start'][Settings.pad[a]] || '•' : In.src === 'touch' ? ({ act: '✎', wheel: '❖', watch: '◉', note: '▤', pause: 'II' })[a] || a : keyName(Settings.keys[a][0]);
