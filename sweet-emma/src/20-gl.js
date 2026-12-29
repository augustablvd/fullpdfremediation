'use strict';
/* ------------------------------------------------------------------
   WebGL2 pipeline. G-buffer (albedo+material / normal+height) →
   per-pixel lights with ray-marched shadows → beams & particles →
   bloom, grade, hood, iris → sharp upscale.
   All targets are y-down; only the final blit flips.
------------------------------------------------------------------- */
let RW = VW + 2, RH = VH + 2; const MAXL = 40;
const GL = {
  ok: false, cells: new Map(), free: [], tick: 0, bakes: 0,
  init(cv) {
    const g = this.g = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }); if (!g) return false; this.cv = cv;
    this.f16 = !!g.getExtension('EXT_color_buffer_float') || !!g.getExtension('EXT_color_buffer_half_float');
    const H = `#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;const float CS=.6,CC=.8;uniform vec2 RS;\n`;
    const quad = H + `uniform vec4 uR;out vec2 v;void main(){v=vec2(gl_VertexID&1,gl_VertexID>>1);vec2 p=uR.xy+v*uR.zw;gl_Position=vec4(p/RS*2.-1.,0.,1.);}`;
    this.P = {};
    const prog = (n, vs, fs) => { const mk = (t, s) => { const o = g.createShader(t); g.shaderSource(o, s); g.compileShader(o); if (!g.getShaderParameter(o, g.COMPILE_STATUS)) throw new Error(n + ': ' + g.getShaderInfoLog(o)); return o; }; const p = g.createProgram(); g.attachShader(p, mk(g.VERTEX_SHADER, vs)); g.attachShader(p, mk(g.FRAGMENT_SHADER, fs)); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(n + ': ' + g.getProgramInfoLog(p)); const u = {}, c = g.getProgramParameter(p, g.ACTIVE_UNIFORMS); for (let i = 0; i < c; i++) { const a = g.getActiveUniform(p, i).name.replace('[0]', ''); u[a] = g.getUniformLocation(p, a); } this.P[n] = { p, u }; };
    // --- background
    prog('bg', quad, H + `uniform sampler2D uA,uN;uniform ivec2 uC;layout(location=0)out vec4 oA;layout(location=1)out vec4 oN;
void main(){ivec2 p=ivec2(gl_FragCoord.xy)+uC;ivec2 s=textureSize(uA,0);if(p.x<0||p.y<0||p.x>=s.x||p.y>=s.y){oA=vec4(0.,0.,0.,.004);oN=vec4(.5,.9,0.,1.);gl_FragDepth=.9999;return;}oA=texelFetch(uA,p,0);oN=texelFetch(uN,p,0);gl_FragDepth=clamp(1.-oN.b-.002,0.,1.);}`);
    // --- sprites (normal / mirror / wet-floor reflections)
    prog('spr', quad, H + `uniform sampler2D uA,uN,uBN;uniform vec4 uUV;uniform float uZ;uniform vec4 uTint;uniform int uMode;uniform ivec2 uC;uniform float uT;in vec2 v;layout(location=0)out vec4 oA;layout(location=1)out vec4 oN;
void main(){ivec2 sp=ivec2(gl_FragCoord.xy);vec2 q=v;if(uMode==2){ivec2 w=sp+uC;vec4 b=texelFetch(uBN,clamp(w,ivec2(0),textureSize(uBN,0)-1),0);if(b.a<.2||b.a>.3)discard;q.x+=sin(float(w.y)*.9+uT*3.)*.014+sin(float(w.y)*.31-uT*1.7)*.012;if(q.x<0.||q.x>1.)discard;}
if(uMode==1){ivec2 w=sp+uC;vec4 b=texelFetch(uBN,clamp(w,ivec2(0),textureSize(uBN,0)-1),0);if(b.a<.4||b.a>.6)discard;}
ivec2 t=ivec2(uUV.xy+q*uUV.zw);vec4 a=texelFetch(uA,t,0);if(a.a<.002)discard;vec4 n=texelFetch(uN,t,0);
a.rgb=mix(a.rgb,uTint.rgb,uTint.a);float h=n.b+uZ/255.;
if(uMode==1){oA=vec4(a.rgb*vec3(.78,.84,.86),a.a);oN=vec4(n.rg,h,.5);gl_FragDepth=clamp(1.-h-.0005,0.,1.);return;}
if(uMode==2){oA=vec4(a.rgb*.5,a.a>.5?a.a:.2);oN=vec4(n.r,.9,0.,.25);gl_FragDepth=.9995;return;}
oA=a;oN=vec4(n.rg,h,1.);gl_FragDepth=clamp(1.-h,0.,1.);}`);
    // --- occluder footprints
    prog('occ', quad, H + `uniform sampler2D uO;uniform vec2 uC;uniform vec4 uE;uniform int uMode;in vec2 v;out vec4 o;void main(){if(uMode==0){vec2 p=(v*RS+uC)/2.;o=texelFetch(uO,clamp(ivec2(p),ivec2(0),textureSize(uO,0)-1),0);return;}vec2 d=v*2.-1.;if(dot(d,d)>1.)discard;o=vec4(uE.x);}`);
    // --- lighting
    prog('lit', quad, H + `uniform sampler2D uA,uN,uO;uniform vec2 uC;uniform vec4 uP[${MAXL}],uK[${MAXL}];uniform int uNL,uSteps;uniform vec3 uSky,uGnd;uniform float uMir,uT,uAir;out vec4 o;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float sh(vec2 g,float h,vec2 l,float lz,float j){vec2 d=l-g;float D=length(d*vec2(1.,1./CS));if(D<9.)return 1.;float m=min(D-3.,130.);float s=0.;for(int i=0;i<24;i++){if(i>=uSteps)break;float t=(6.+(m-6.)*(float(i)+j)/float(uSteps))/D;vec2 p=(g+d*t-uC)*.5;if(p.x<0.||p.y<0.||p.x>=RS.x*.5||p.y>=RS.y*.5)continue;float oh=texelFetch(uO,ivec2(p),0).r*255.;float r=mix(h,lz,t);s=max(s,smoothstep(1.5,7.,oh-r));}return 1.-s;}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 a=texelFetch(uA,p,0),n=texelFetch(uN,p,0);vec2 w=gl_FragCoord.xy+uC;float h=n.b*255.,gy=w.y+h;
vec2 e=(n.rg*255.-127.5)/127.;float nv=sqrt(max(0.,1.-dot(e,e)));vec3 N=normalize(vec3(e.x,-e.y*CS+nv*CC,e.y*CC+nv*CS));
bool mir=n.a>.4&&n.a<.6,wet=n.a>.2&&n.a<.3;float m=a.a*255.,sp=m<128.?max(0.,m-1.)/126.:0.,em=m<128.?0.:(m-128.)/127.;bool ink=m>2.5&&m<3.5;
vec3 al=a.rgb*a.rgb,P=vec3(w.x,gy/CS,h/CC),V=vec3(0.,CC,CS);vec3 c=al*mix(uGnd,uSky,N.z*.5+.5)*(1.+.25*N.y)*(ink?1.45:1.);vec3 air=vec3(0.);float j=ign(gl_FragCoord.xy);
for(int i=0;i<${MAXL};i++){if(i>=uNL)break;vec4 L=uP[i],K=uK[i];float ty=K.w;vec3 q=vec3(L.x,L.y/CS,L.z/CC);if(mir)q.y=(uMir-(L.y-uMir)*.42)/CS;
if(ty>1.5){vec2 g=vec2(w.x-L.x,(gy-L.y)/CS);float r=length(g)/L.w;float k=smoothstep(1.,.72,r);if(k<=0.)continue;vec3 l=normalize(vec3(0.,60.,190.)-vec3(g*.4,h));float s=ty>2.5?sh(vec2(w.x,gy),h,vec2(L.x+(ty-3.)*0.,L.y+70.),230.,j):1.;vec3 H=normalize(l+V);c+=K.rgb*k*s*(al*(ink?dot(N,l)*.35+.65:max(0.,dot(N,l))*.85+.15)+sp*pow(max(0.,dot(N,H)),22.)*1.6);continue;}
vec3 d=q-P;float D=length(d);float R=L.w*1.75;
vec2 sc=vec2(L.x,L.y-L.z)-w;air+=K.rgb*exp(-dot(sc,sc)/(R*R*.0085))*.13*uAir;
if(wet){float sy=L.y+L.z*.55-w.y;air+=K.rgb*exp(-sc.x*sc.x/(26.+abs(sy)*1.4)-sy*sy/(R*R*.04))*.5*(.55+.45*sin(w.y*1.3+sin(w.x*.35)*2.+uT*2.));}
if(D>R)continue;float f=1.-D/R;f=f*f*(1.15+1.5*f);vec3 l=d/max(D,.001);float nd=dot(N,l);float lam=ink?max(0.,nd*.5+.5):max(0.,nd*.86+.14);if(lam*f<.004)continue;float s=1.;if(ty>.5&&!mir)s=sh(vec2(w.x,gy),h,L.xy,L.z,j);vec3 H=normalize(l+V);float spc=sp*pow(max(0.,dot(N,H)),mix(10.,42.,sp))*1.7;c+=K.rgb*f*s*(al*lam+spc);}
c+=al*em*2.6+a.rgb*em*.35;o=vec4((c+air)*.5,1.);}`);
    // --- beam: quad in (x, ground y, height)
    prog('beam', quad, H + `uniform vec3 uK;uniform float uT;uniform vec2 uC;uniform vec4 uG;uniform vec3 uG2;out vec4 o;float hs(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
void main(){vec2 w=gl_FragCoord.xy+uC;float t=(w.y-uG.y)/(uG2.y-uG.y);if(t<0.||t>1.)discard;float hw=mix(uG.z,uG2.z,t),a=(w.x-mix(uG.x,uG2.x,t))/hw;if(abs(a)>1.)discard;float e=smoothstep(1.,.72,abs(a));float n=.45+.8*ns(w*vec2(.03,.05)+vec2(uT*.35,uT*.12))*ns(w*.08-uT*.2)+.3*ns(vec2(a*9.,uT*5.));o=vec4(uK*e*n*mix(1.5,.5,sqrt(t))*.5,1.);gl_FragDepth=clamp(1.-uG.w/255.,0.,1.);}`);
    // --- particles, instanced
    prog('par', H + `layout(location=0)in vec4 a;layout(location=1)in vec4 b;uniform vec2 uC;out vec4 c;out vec2 v;void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);v=q*2.-1.;c=b;vec2 s=a.z<0.?vec2(1.,-a.z):vec2(a.z);gl_Position=vec4((a.xy-uC+(q-.5)*s)/RS*2.-1.,0.,1.);gl_PointSize=1.;}`, H + `uniform int uSoft;in vec4 c;in vec2 v;out vec4 o;void main(){float k=uSoft==1?max(0.,1.-dot(v,v)):1.;o=vec4(c.rgb*.5*k,c.a*k);}`);
    prog('img', quad, H + `uniform sampler2D uA;in vec2 v;out vec4 o;void main(){vec4 c=texture(uA,v);o=vec4(c.rgb*c.rgb*.5*1.25,c.a);}`);
    // --- bloom
    prog('blur', quad, H + `uniform sampler2D uA;uniform vec2 uD;uniform float uTh;in vec2 v;out vec4 o;void main(){vec3 c=vec3(0.);float W=0.;for(int i=-4;i<=4;i++){float k=exp(-float(i*i)/8.);vec3 s=texture(uA,v+uD*float(i)).rgb;if(uTh>0.){float l=max(s.r,max(s.g,s.b));s*=smoothstep(uTh,uTh*2.6,l);}c+=s*k;W+=k;}o=vec4(c/W,1.);}`);
    // --- final
    prog('fin', H + `out vec2 v;void main(){v=vec2(gl_VertexID&1,gl_VertexID>>1);gl_Position=vec4(v.x*2.-1.,1.-v.y*2.,0.,1.);}`, H + `uniform sampler2D uA,uB;uniform vec2 uF,uPx;uniform vec3 uTint,uLift;uniform float uSat,uVig,uFade,uT,uBloom,uHood,uFlash,uGrain;uniform vec4 uSlit;uniform vec3 uIris;in vec2 v;out vec4 o;
float hs(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float b4(vec2 p){ivec2 q=ivec2(p)&3;int m[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);return (float(m[q.y*4+q.x])+.5)/16.;}
void main(){vec2 S=RS-2.;vec2 t=v*S+uF;vec2 i=floor(t),f=fract(t);f=clamp((f-.5)*uPx+.5,0.,1.);vec2 uv=(i+f)/RS;vec3 c=texture(uA,uv).rgb*2.;c+=texture(uB,uv).rgb*2.*uBloom;
c*=uTint;c=c/(1.+c*.28)*1.18;c=pow(max(c,0.),vec3(.5));float l=dot(c,vec3(.3,.59,.11));c=mix(vec3(l),c,uSat);c+=uLift*(1.-l);
vec2 q=(v-.5)*vec2(1.,.9);c*=1.-uVig*smoothstep(.12,.62,dot(q,q)*1.9);vec2 px=floor(v*S);c+=(hs(px+floor(uT*12.)*7.)-.5)*uGrain;
c=floor(c*44.+b4(px))/44.;
if(uHood>0.){vec2 g=v*S;float wv=.5+.5*sin(g.x*2.1)*sin(g.y*2.1);float y=v.y-uSlit.x-sin(v.x*5.+uT*.6)*.012-(v.x-.5)*uSlit.z;float sl=smoothstep(uSlit.y,uSlit.y*.35,abs(y))*uSlit.w;vec3 k=c*sl+vec3(.05,.04,.035)*wv*(.35+sl)*(.6+.4*sin(uT*1.3));c=mix(c,k,uHood);}
c=mix(c,vec3(1.,.96,.86),uFlash);c*=1.-uFade;vec2 d=(v*S-uIris.xy);c*=smoothstep(uIris.z+1.,uIris.z-1.,length(d));o=vec4(c,1.);}`);
    g.bindVertexArray(this.vao = g.createVertexArray());
    // targets
    const tex = (w, h, i, f, t, lin) => { const o = g.createTexture(); g.bindTexture(g.TEXTURE_2D, o); g.texImage2D(g.TEXTURE_2D, 0, i, w, h, 0, f, t, null); const q = lin ? g.LINEAR : g.NEAREST; g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, q); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, q); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE); return o; };
    this.tex = tex; const u8 = g.UNSIGNED_BYTE, I = this.f16 ? g.RGBA16F : g.RGBA8, ty = this.f16 ? g.HALF_FLOAT : u8;
    const fbo = (cs, d) => { const f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f); cs.forEach((c, i) => g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0 + i, g.TEXTURE_2D, c, 0)); if (d) g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, d); g.drawBuffers(cs.map((c, i) => g.COLOR_ATTACHMENT0 + i)); return f; };
    this.targets = () => { // everything the size of the picture; made again whenever the picture changes shape
      if (this.dep) { for (const t of [this.tA, this.tN, this.tO, this.tL, ...this.tB]) g.deleteTexture(t); for (const f of [this.fG, this.fO, this.fL, ...this.fB]) g.deleteFramebuffer(f); g.deleteRenderbuffer(this.dep); }
      const dep = this.dep = g.createRenderbuffer(); g.bindRenderbuffer(g.RENDERBUFFER, dep); g.renderbufferStorage(g.RENDERBUFFER, g.DEPTH_COMPONENT24, RW, RH);
      this.tA = tex(RW, RH, g.RGBA8, g.RGBA, u8); this.tN = tex(RW, RH, g.RGBA8, g.RGBA, u8); this.fG = fbo([this.tA, this.tN], dep);
      this.tO = tex(RW / 2, RH / 2, g.R8, g.RED, u8); this.fO = fbo([this.tO]);
      this.tL = tex(RW, RH, I, g.RGBA, ty, true); this.fL = fbo([this.tL], dep);
      this.bw = RW >> 2; this.bh = RH >> 2; this.tB = [0, 1].map(() => tex(this.bw, this.bh, I, g.RGBA, ty, true)); this.fB = this.tB.map(t => fbo([t]));
    }; this.targets();
    this.AT = 2048; this.atA = tex(2048, 2048, g.RGBA8, g.RGBA, u8); this.atN = tex(2048, 2048, g.RGBA8, g.RGBA, u8);
    for (let y = 0; y + CH <= 2048; y += CH) for (let x = 0; x + CW <= 2048; x += CW) this.free.push([x, y]);
    // particle buffers
    this.pv = g.createVertexArray(); g.bindVertexArray(this.pv); this.pb = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, this.pb); this.pa = new Float32Array(1600 * 8); g.bufferData(g.ARRAY_BUFFER, this.pa.byteLength, g.DYNAMIC_DRAW); for (const i of [0, 1]) { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, 4, g.FLOAT, false, 32, i * 16); g.vertexAttribDivisor(i, 1); } g.bindVertexArray(this.vao);
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1); this.imgT = tex(4, 4, g.RGBA8, g.RGBA, u8, true);
    return this.ok = true;
  },
  // LRU sprite atlas
  frame(key, fn) {
    let c = this.cells.get(key); if (c) { c.t = this.tick; return c; }
    let s = this.free.pop(); if (!s) { let ok = null, ot = 1e12; for (const [k, v] of this.cells) if (v.t < ot) { ot = v.t; ok = k; } s = [this.cells.get(ok).x, this.cells.get(ok).y]; this.cells.delete(ok); }
    const b = fn(), g = this.g; this.bakes++; c = { x: s[0], y: s[1], w: b.w, h: b.h, ax: b.ax, ay: b.ay, t: this.tick };
    for (const [t, d] of [[this.atA, b.A], [this.atN, b.N]]) { g.bindTexture(g.TEXTURE_2D, t); g.texSubImage2D(g.TEXTURE_2D, 0, s[0], s[1], b.w, b.h, g.RGBA, g.UNSIGNED_BYTE, d); }
    this.cells.set(key, c); return c;
  },
  own(b) { const g = this.g, o = { w: b.w, h: b.h, ax: b.ax, ay: b.ay, x: 0, y: 0 }; for (const [k, d] of [['tA', b.A], ['tN', b.N]]) { o[k] = this.tex(4, 4, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, b.w, b.h, 0, g.RGBA, g.UNSIGNED_BYTE, d); } return o; },
  zone(z) { if (z.tA) return; const g = this.g, o = this.own({ w: z.w, h: z.h, A: z.A, N: z.N }); z.tA = o.tA; z.tN = o.tN; z.tO = this.tex(4, 4, g.R8, g.RED, g.UNSIGNED_BYTE); g.texImage2D(g.TEXTURE_2D, 0, g.R8, z.w >> 1, z.h >> 1, 0, g.RED, g.UNSIGNED_BYTE, z.O); },
  drop(z) { const g = this.g; for (const k of ['tA', 'tN', 'tO']) if (z[k]) { g.deleteTexture(z[k]); z[k] = null; } },
  use(n) { const p = this.P[n]; this.g.useProgram(p.p); if (p.u.RS) this.g.uniform2f(p.u.RS, RW, RH); return p.u; },
  size(w, h) { w += w & 1; h += h & 1; if (w === VW && h === VH) return; VW = w; VH = h; RW = w + 2; RH = h + 2; if (this.ok) this.targets(); },
  bind(i, t, l) { const g = this.g; g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t); if (l) g.uniform1i(l, i); },
  render(S) {
    const g = this.g, z = S.zone, T = S.t; this.tick++; const cx = Math.floor(S.cx), cy = Math.floor(S.cy), fx = S.cx - cx, fy = S.cy - cy; let u;
    g.disable(g.BLEND); g.viewport(0, 0, RW, RH);
    g.bindFramebuffer(g.FRAMEBUFFER, this.fG); g.enable(g.DEPTH_TEST); g.depthFunc(g.ALWAYS); g.depthMask(true);
    u = this.use('bg'); g.uniform4f(u.uR, 0, 0, RW, RH); this.bind(0, z.tA, u.uA); this.bind(1, z.tN, u.uN); g.uniform2i(u.uC, cx, cy); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    u = this.use('spr'); g.uniform2i(u.uC, cx, cy); g.uniform1f(u.uT, T); this.bind(2, z.tN, u.uBN); g.uniform1i(u.uA, 0); g.uniform1i(u.uN, 1);
    const sp = S.sprites; let last = null; const draw = (c, x, y, mode, zz, tint, flip) => {
      const tA = c.tA || this.atA, tN = c.tN || this.atN; if (last !== tA) { this.bind(0, tA); this.bind(1, tN); last = tA; }
      const X = Math.round(x) - c.ax - cx, Y = Math.round(y) - c.ay - cy; if (!flip) { g.uniform4f(u.uR, X, Y, c.w, c.h); g.uniform4f(u.uUV, c.x, c.y, c.w, c.h); } else { const Y2 = Math.round(y) + c.ay - c.h - cy; g.uniform4f(u.uR, X, Y2 + 2, c.w, c.h); g.uniform4f(u.uUV, c.x, c.y + c.h - .01, c.w, -c.h); }
      g.uniform1i(u.uMode, mode); g.uniform1f(u.uZ, zz || 0); g.uniform4f(u.uTint, tint ? tint[0] : 0, tint ? tint[1] : 0, tint ? tint[2] : 0, tint ? tint[3] : 0); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    };
    g.enable(g.SCISSOR_TEST); g.scissor(0, 0, RW, RH);
    if (z.mirrorY) { g.depthMask(false); for (const s of [...sp].sort((a, b) => b.y - a.y)) if (s.mir) draw(s.mir, s.x, z.mirrorY - (s.y - z.mirrorY) * .42 - (s.z || 0), 1, s.z, s.tint); g.depthMask(true); }
    if (z.wet) { g.depthMask(false); for (const s of [...sp].sort((a, b) => a.y - b.y)) if (!s.tex) draw(s.c, s.x, s.y, 2, 0, s.tint, true); g.depthMask(true); }
    g.depthFunc(g.LEQUAL); sp.sort((a, b) => a.y - b.y); for (const s of sp) draw(s.c, s.x, s.y - (s.z || 0), 0, s.z, s.tint);
    g.disable(g.SCISSOR_TEST); g.disable(g.DEPTH_TEST);
    // occluders
    g.bindFramebuffer(g.FRAMEBUFFER, this.fO); g.viewport(0, 0, RW / 2, RH / 2); u = this.use('occ'); this.bind(0, z.tO, u.uO); g.uniform2f(u.uC, cx, cy); g.uniform1i(u.uMode, 0); g.uniform4f(u.uR, 0, 0, RW, RH); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); g.enable(g.BLEND); g.blendEquation(g.MAX); g.uniform1i(u.uMode, 1);
    for (const s of sp) if (s.sh) { g.uniform4f(u.uR, s.x - s.sh[0] - cx, s.y - s.sh[0] * .6 - cy, s.sh[0] * 2, s.sh[0] * 1.2); g.uniform4f(u.uE, (s.sh[1] + (s.z || 0)) / 255, 0, 0, 0); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); }
    g.blendEquation(g.FUNC_ADD); g.disable(g.BLEND); g.viewport(0, 0, RW, RH);
    // lights: nearest first, shadow casters capped by quality
    const mid = [cx + RW / 2, cy + RH / 2]; let L = S.lights.filter(l => l.x > cx - l.r && l.x < cx + RW + l.r && l.y - l.z > cy - l.r && l.y - l.z < cy + RH + l.r * .8); L.sort((a, b) => dist(a.x, a.y, ...mid) - dist(b.x, b.y, ...mid)); L = L.slice(0, MAXL); const pa = new Float32Array(MAXL * 4), ka = new Float32Array(MAXL * 4); let sc = 0; const ms = [3, 6, 12][Settings.quality];
    L.forEach((l, i) => { pa.set([l.x, l.y, l.z, l.r], i * 4); const k = l.i * (l.f ?? 1); let t = l.spot ? (l.sh ? 3 : 2) : (l.sh ? 1 : 0); if (t & 1) { if (++sc > ms) t -= 1; } ka.set([l.c[0] * k, l.c[1] * k, l.c[2] * k, t], i * 4); });
    g.bindFramebuffer(g.FRAMEBUFFER, this.fL); u = this.use('lit'); g.uniform4f(u.uR, 0, 0, RW, RH); this.bind(0, this.tA, u.uA); this.bind(1, this.tN, u.uN); this.bind(2, this.tO, u.uO); g.uniform2f(u.uC, cx, cy); g.uniform4fv(u.uP, pa); g.uniform4fv(u.uK, ka); g.uniform1i(u.uNL, L.length); g.uniform1i(u.uSteps, [8, 12, 18][Settings.quality]); g.uniform3fv(u.uSky, S.sky); g.uniform3fv(u.uGnd, S.gnd); g.uniform1f(u.uMir, z.mirrorY || 0); g.uniform1f(u.uT, T); g.uniform1f(u.uAir, S.air ?? 1); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    // beams
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE);
    if (S.beams) { g.enable(g.DEPTH_TEST); g.depthFunc(g.LEQUAL); g.depthMask(false); u = this.use('beam'); g.uniform2f(u.uC, cx, cy); g.uniform1f(u.uT, T); for (const b of S.beams) { g.uniform4f(u.uR, 0, 0, RW, RH); g.uniform4fv(u.uG, b.a); g.uniform3fv(u.uG2, b.b); g.uniform3fv(u.uK, b.c); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); } g.depthMask(true); g.disable(g.DEPTH_TEST); }
    // painted overlay (tableau brushwork)
    if (S.img) { g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); u = this.use('img'); this.bind(0, this.imgT, u.uA); if (S.img.dirty !== false) { g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, S.img.cv); S.img.dirty = false; } g.blendFuncSeparate(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA, g.ONE, g.ONE); g.uniform4f(u.uR, S.img.fit ? 0 : -cx, S.img.fit ? 0 : -cy, S.img.fit ? RW : S.img.cv.width, S.img.fit ? RH : S.img.cv.height); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); }
    // particles
    u = this.use('par'); g.uniform2f(u.uC, cx, cy); g.bindVertexArray(this.pv); g.bindBuffer(g.ARRAY_BUFFER, this.pb);
    for (const [arr, add] of [[S.smoke, 0], [S.parts, 1]]) { if (!arr || !arr.length) continue; const n = Math.min(arr.length, 1600); for (let i = 0; i < n; i++) { const p = arr[i], o = i * 8, A = this.pa; A[o] = p.x; A[o + 1] = p.y - (p.z || 0); A[o + 2] = p.s; A[o + 3] = 0; const k = add ? p.a : 1; A[o + 4] = p.c[0] * k; A[o + 5] = p.c[1] * k; A[o + 6] = p.c[2] * k; A[o + 7] = p.a; } g.bufferSubData(g.ARRAY_BUFFER, 0, this.pa.subarray(0, n * 8)); g.uniform1i(u.uSoft, add ? 0 : 1); if (add) g.blendFunc(g.ONE, g.ONE); else g.blendFunc(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, n); }
    g.bindVertexArray(this.vao); g.disable(g.BLEND);
    // bloom
    u = this.use('blur'); g.viewport(0, 0, this.bw, this.bh); g.uniform4f(u.uR, 0, 0, RW, RH); const pass = (src, f, dx, dy, th) => { g.bindFramebuffer(g.FRAMEBUFFER, this.fB[f]); this.bind(0, src, u.uA); g.uniform2f(u.uD, dx, dy); g.uniform1f(u.uTh, th); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); };
    pass(this.tL, 0, 1 / this.bw, 0, .28); pass(this.tB[0], 1, 0, 1 / this.bh, 0); pass(this.tB[1], 0, 2.2 / this.bw, 0, 0); pass(this.tB[0], 1, 0, 2.2 / this.bh, 0);
    // final
    const q = S.post; g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, this.cv.width, this.cv.height); u = this.use('fin'); this.bind(0, this.tL, u.uA); this.bind(1, this.tB[1], u.uB); g.uniform2f(u.uF, fx, fy); const px = Math.max(1, this.cv.width / VW); g.uniform2f(u.uPx, px, px); g.uniform3fv(u.uTint, q.tint); g.uniform3fv(u.uLift, q.lift); g.uniform1f(u.uSat, q.sat); g.uniform1f(u.uVig, q.vig); g.uniform1f(u.uFade, q.fade); g.uniform1f(u.uT, T); g.uniform1f(u.uBloom, q.bloom); g.uniform1f(u.uHood, q.hood || 0); g.uniform4fv(u.uSlit, q.slit || [.5, .03, 0, 0]); g.uniform1f(u.uFlash, q.flash || 0); g.uniform1f(u.uGrain, q.grain ?? .035); g.uniform3fv(u.uIris, q.iris); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  }
};
