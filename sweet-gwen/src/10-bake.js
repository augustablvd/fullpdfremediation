'use strict';
/* ------------------------------------------------------------------
   Software 3-D baker. Every sprite, prop and knot is modelled from
   primitives and rasterised once into albedo + camera-space normal +
   height, so the GPU can light each pixel for real.
   Model space: x right, y toward the viewer, z up.
------------------------------------------------------------------- */
const CS = .6, CC = .8;             // sin / cos of the camera elevation
let cr = 0, cg = 0, cb = 0;            // scratch colour used by texture functions
class Bake {
  constructor(w, h, ax, ay, scale = 1, ss = 2) {
    this.w = w; this.h = h; this.ax = ax; this.ay = ay; this.k = scale * ss; this.scale = scale; this.ss = ss;
    const W = this.W = w * ss, H = this.HH = h * ss, n = W * H; this.ox = ax * ss; this.oy = ay * ss;
    this.D = new Float32Array(n).fill(-1e9); this.C = new Float32Array(n * 3); this.N = new Float32Array(n * 2); this.Z = new Float32Array(n); this.M = new Float32Array(n);
  }
  put(i, d, nr, nu, z, m, x, y) {
    this.D[i] = d; const c = m.c; cr = c[0]; cg = c[1]; cb = c[2]; if (m.f) m.f(x, y, z, nr, nu);
    const j = i * 3; this.C[j] = cr; this.C[j + 1] = cg; this.C[j + 2] = cb; this.N[i * 2] = nr; this.N[i * 2 + 1] = nu; this.Z[i] = z; this.M[i] = m.e ? 128 + m.e * 127 : 1 + (m.s || 0) * 126;
  }
  ball(x, y, z, r, m, bias = 0) {
    const k = this.k, W = this.W, H = this.HH, px = this.ox + x * k, py = this.oy + (y * CS - z * CC) * k, dc = y * CC + z * CS + bias, rp = Math.max(r * k, .72), D = this.D;
    const x0 = Math.max(0, Math.ceil(px - rp)), x1 = Math.min(W - 1, Math.floor(px + rp)), y0 = Math.max(0, Math.ceil(py - rp)), y1 = Math.min(H - 1, Math.floor(py + rp)), ir = 1 / rp;
    for (let j = y0; j <= y1; j++) { const qv = (j - py) * ir, v2 = 1 - qv * qv; for (let i = x0; i <= x1; i++) { const qx = (i - px) * ir, t = v2 - qx * qx; if (t <= 0) continue; const w = Math.sqrt(t), d = dc + r * w, q = j * W + i; if (d > D[q]) this.put(q, d, qx, -qv, z + r * (-qv * CC + w * CS), m, x + r * qx, y + r * (qv * CS + w * CC)); } }
  }
  // tapered tube through points [x,y,z,r]
  tube(pts, m, dens = .28, bias = 0) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.ceil(L / (Math.max(.35, Math.min(a[3], b[3])) * dens)));
      for (let j = i ? 1 : 0; j <= n; j++) { const t = j / n; this.ball(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t), m, bias); }
    }
  }
  // oriented ellipsoid: basis u,v,w (unit) and radii a,b,c
  ell(x, y, z, a, b, c, m, u = [1, 0, 0], v = [0, 1, 0], w = [0, 0, 1], bias = 0) {
    const k = this.k, W = this.W, H = this.HH, px = this.ox + x * k, py = this.oy + (y * CS - z * CC) * k, dc = y * CC + z * CS + bias, D = this.D;
    const M = [[u[0] / a, u[1] / a, u[2] / a], [v[0] / b, v[1] / b, v[2] / b], [w[0] / c, w[1] / c, w[2] / c]];
    const cu = q => q[2] * CC - q[1] * CS, ex = Math.hypot(u[0] * a, v[0] * b, w[0] * c) * k, ey = Math.hypot(cu(u) * a, cu(v) * b, cu(w) * c) * k;
    const Ax = M[0][1] * CC + M[0][2] * CS, Ay = M[1][1] * CC + M[1][2] * CS, Az = M[2][1] * CC + M[2][2] * CS, AA = Ax * Ax + Ay * Ay + Az * Az;
    const Ux = -M[0][1] * CS + M[0][2] * CC, Uy = -M[1][1] * CS + M[1][2] * CC, Uz = -M[2][1] * CS + M[2][2] * CC;
    const x0 = Math.max(0, Math.ceil(px - ex)), x1 = Math.min(W - 1, Math.floor(px + ex)), y0 = Math.max(0, Math.ceil(py - ey)), y1 = Math.min(H - 1, Math.floor(py + ey));
    for (let j = y0; j <= y1; j++) {
      const qu = -(j - py) / k; for (let i = x0; i <= x1; i++) {
        const qx = (i - px) / k, Bx = M[0][0] * qx + Ux * qu, By = M[1][0] * qx + Uy * qu, Bz = M[2][0] * qx + Uz * qu;
        const ab = Ax * Bx + Ay * By + Az * Bz, dd = ab * ab - AA * (Bx * Bx + By * By + Bz * Bz - 1); if (dd < 0) continue;
        const t = (-ab + Math.sqrt(dd)) / AA, d = dc + t, q = j * W + i; if (d <= D[q]) continue;
        const ix = Bx + t * Ax, iy = By + t * Ay, iz = Bz + t * Az;
        let nx = M[0][0] * ix + M[1][0] * iy + M[2][0] * iz, ny = M[0][1] * ix + M[1][1] * iy + M[2][1] * iz, nz = M[0][2] * ix + M[1][2] * iy + M[2][2] * iz; const l = 1 / Math.hypot(nx, ny, nz); nx *= l; ny *= l; nz *= l;
        this.put(q, d, nx, nz * CC - ny * CS, z + qu * CC + t * CS, m, x + qx, y - qu * CS + t * CC);
      }
    }
  }
  // stacked cross-sections: prof(t)->[z,r,cx,cy], squash y, folds count/depth
  lathe(prof, m, { n = 60, sq = 1, folds = 0, fd = 0, ph = 0, yaw = 0, cap = true } = {}) {
    const k = this.k, W = this.W, H = this.HH, D = this.D, cy_ = Math.cos(yaw), sy_ = Math.sin(yaw); let prev = prof(0);
    for (let s = 0; s <= n; s++) {
      const [z, r, cx, cy] = prof(s / n), last = s === n && cap, dz = z - prev[0], sl = Math.abs(dz) > .001 ? clamp(-(r - prev[1]) / dz, -1.2, 1.2) : 0; prev = [z, r];
      const R = r * (1 + fd), px = this.ox + cx * k, py = this.oy + (cy * CS - z * CC) * k, ry = R * CS * k, rx = R * k;
      const x0 = Math.max(0, Math.ceil(px - rx)), x1 = Math.min(W - 1, Math.floor(px + rx)), y0 = Math.max(0, Math.ceil(py - ry)), y1 = Math.min(H - 1, Math.floor(py + ry));
      for (let j = y0; j <= y1; j++) {
        const wy = (j - py) / (k * CS); for (let i = x0; i <= x1; i++) {
          const wx = (i - px) / k, lx = wx * cy_ + wy * sy_, ly = (-wx * sy_ + wy * cy_) / sq, q2 = lx * lx + ly * ly; if (q2 > R * R) continue;
          let rr = r, nx, ny, nz; const l = Math.sqrt(q2) || .001; let th = 0;
          if (folds) { th = Math.atan2(ly, lx); rr = r * (1 + fd * Math.sin(th * folds + ph)); } if (l > rr) continue;
          if (!last && l < rr - 3 / k - r * .12) continue;
          const y = cy + wy, d = y * CC + z * CS, q = j * W + i; if (d <= D[q]) continue;
          if (last) { nx = 0; ny = 0; nz = 1; } else { nx = lx / l; ny = ly / l; if (folds) { const t = -fd * 5 * Math.cos(th * folds + ph); const a = nx; nx = a - ny * t; ny = ny + a * t; } nz = sl; const ox = nx; nx = ox * cy_ - ny * sy_; ny = ox * sy_ + ny * cy_; const L = 1 / Math.hypot(nx, ny, nz); nx *= L; ny *= L; nz *= L; }
          this.put(q, d, nx, nz * CC - ny * CS, z, m, cx + wx, y);
        }
      }
    }
  }
  cyl(x, y, z0, z1, r0, r1, m, sq = 1, yaw = 0) { this.lathe(t => [lerp(z0, z1, t), lerp(r0, r1, t), x, y], m, { n: Math.max(2, Math.ceil(Math.abs(z1 - z0) * this.k * CC * 1.3)), sq, yaw }); }
  box(x, y, z, hx, hy, hz, m, yaw = 0) {
    const k = this.k, W = this.W, H = this.HH, D = this.D, c = Math.cos(yaw), s = Math.sin(yaw), px = this.ox + x * k, py = this.oy + (y * CS - z * CC) * k, dc = y * CC + z * CS;
    const ex = (Math.abs(c) * hx + Math.abs(s) * hy) * k, ey = ((Math.abs(s) * hx + Math.abs(c) * hy) * CS + hz * CC) * k;
    const Vx = s * CC, Vy = c * CC, Vz = CS; // view dir in local
    const x0 = Math.max(0, Math.ceil(px - ex)), x1 = Math.min(W - 1, Math.floor(px + ex)), y0 = Math.max(0, Math.ceil(py - ey)), y1 = Math.min(H - 1, Math.floor(py + ey));
    for (let j = y0; j <= y1; j++) {
      const qu = -(j - py) / k; for (let i = x0; i <= x1; i++) {
        const qx = (i - px) / k, wy = -qu * CS, wz = qu * CC, ox = qx * c + wy * s, oy = -qx * s + wy * c; let lo = -1e9, hi = 1e9, ax = 0;
        const S1 = (o, v, h, a) => { if (Math.abs(v) < 1e-5) { if (Math.abs(o) > h) hi = -2e9; return; } let t0 = (-h - o) / v, t1 = (h - o) / v; if (t0 > t1) { const q = t0; t0 = t1; t1 = q; } if (t0 > lo) lo = t0; if (t1 < hi) { hi = t1; ax = a; } };
        S1(ox, Vx, hx, 1); S1(oy, Vy, hy, 2); S1(wz, Vz, hz, 3); if (hi < lo) continue;
        const d = dc + hi, q = j * W + i; if (d <= D[q]) continue; let nx = 0, ny = 0, nz = 0; if (ax === 1) { const g = Math.sign(Vx); nx = c * g; ny = s * g; } else if (ax === 2) { const g = Math.sign(Vy); nx = -s * g; ny = c * g; } else nz = 1;
        this.put(q, d, nx, nz * CC - ny * CS, z + wz + hi * CS, m, x + qx, y + wy + hi * CC);
      }
    }
  }
  // → { A, N } byte arrays. outline: silhouette darkening amount
  done(outline = .55, inner = .7) {
    const { w, h, ss, W, D, C, N, Z, M } = this, A = new Uint8Array(w * h * 4), B = new Uint8Array(w * h * 4), need = ss * ss / 2, mean = new Float32Array(w * h).fill(-1e9), sc = this.scale;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let n = 0, r = 0, g = 0, b = 0, a = 0, u = 0, z = 0, m = 0, d = 0;
      for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const q = (y * ss + j) * W + x * ss + i; if (D[q] < -1e8) continue; n++; r += C[q * 3]; g += C[q * 3 + 1]; b += C[q * 3 + 2]; a += N[q * 2]; u += N[q * 2 + 1]; z += Z[q]; m = Math.max(m, M[q]); d += D[q]; }
      if (n < need) continue; const o = (y * w + x) * 4; mean[y * w + x] = d / n * sc;
      A[o] = clamp(r / n, 0, 255); A[o + 1] = clamp(g / n, 0, 255); A[o + 2] = clamp(b / n, 0, 255); A[o + 3] = m; B[o] = 127.5 + a / n * 127; B[o + 1] = 127.5 + u / n * 127; B[o + 2] = clamp(z / n * CC * sc, 0, 255); B[o + 3] = 255;
    }
    if (outline < 1) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, d = mean[p]; if (d < -1e8 || A[p * 4 + 3] > 127) continue; let f = 1;
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + i, Y = y + j, e = X < 0 || Y < 0 || X >= w || Y >= h ? -1e9 : mean[Y * w + X]; if (e < -1e8) f = Math.min(f, outline); else if (e > d + 3.2) f = Math.min(f, inner); }
      if (f < 1) { A[p * 4] *= f; A[p * 4 + 1] *= f; A[p * 4 + 2] *= f; }
    }
    return { w, h, ax: this.ax, ay: this.ay, A, N: B };
  }
}
// quick canvas preview with a fixed key light (portraits of props, knots, tests)
function bakeToCanvas(s, light = [-.45, .6, .65], key = [1.25, 1.12, .95], amb = [.34, .32, .42], cv) {
  cv = cv || document.createElement('canvas'); cv.width = s.w; cv.height = s.h; const g = cv.getContext('2d'), im = g.createImageData(s.w, s.h), l = Math.hypot(...light);
  for (let i = 0; i < s.w * s.h; i++) {
    const o = i * 4, m = s.A[o + 3]; if (!m) continue; const a = (s.N[o] - 127.5) / 127, u = (s.N[o + 1] - 127.5) / 127, v = Math.sqrt(Math.max(0, 1 - a * a - u * u));
    const d = Math.max(0, (a * light[0] + u * light[1] + v * light[2]) / l), sp = m < 128 ? Math.pow(d, 18) * (m - 1) / 126 * 150 : 0, e = m > 127 ? 1 : 0;
    for (let c = 0; c < 3; c++) im.data[o + c] = e ? s.A[o + c] : clamp(s.A[o + c] * (amb[c] + key[c] * d) + sp * key[c], 0, 255); im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); return cv;
}
