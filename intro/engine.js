/* Liquid glass engine: a WebGL2 port of Appllama's liquid-glass-screens
   (React Native Skia + Reanimated). One canvas, as in the app: the backdrop,
   the motes and the stickers go into a scene texture; one composite pass bends
   it through the lens and lays the glass over it. Copy, pill and "+" are DOM.
   Every number below is the repo's own unless a comment says otherwise. */
(function () {
  'use strict';
  const SIZES = [104, 82, 76, 93, 87, 68, 46, 58, 52, 55, 98, 49, 43, 54, 36, 91, 47, 41, 35, 62, 85, 32, 50, 30, 39, 27, 44, 24, 71, 40, 33, 64, 29, 57, 45, 26, 79, 31, 22, 37];
  const N = 40, K = 19, EMIT_DELAY = 350, M = 260, KM = 7, SINK_R = 20;
  const HOLD_MS = 1950, OUT_MS = 400, GAP_MS = 460, IN_MS = 560, RAMP = 0.34, SOFT = 26;
  const BLUR = 0.42; // expo-blur intensity → CSS px (a web stand-in for the iOS blur)
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const interp = (x, x0, x1, y0, y1) => y0 + (y1 - y0) * clamp((x - x0) / (x1 - x0), 0, 1);
  const per = (k, dt) => 1 - Math.pow(1 - k, dt * 60); // a per-frame lerp at 60 fps, made frame-rate free
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0; if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) { const e = X(t) - x, d = dX(t); if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break; t -= e / d; }
      if (t < 0 || t > 1 || Math.abs(X(t) - x) > 1e-3) { let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { t = (lo + hi) / 2; if (X(t) < x) lo = t; else hi = t; } }
      return Y(t);
    };
  }
  const EASE_IN_SHOWN = bezier(0.23, 1, 0.32, 1), EASE_WIPE = bezier(0.16, 0.42, 0.4, 1);
  const outQuad = (t) => t * (2 - t), inQuad = (t) => t * t, ioSine = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t), ioCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const hex = (c) => { const m = /^#(..)(..)(..)$/.exec(c); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [128, 128, 128]; };

  function Tween(v) { this.v = v; this.a = v; this.b = v; this.t0 = 0; this.d = 0; this.e = null; }
  Tween.prototype.to = function (b, d, e, now) { this.a = this.v; this.b = b; this.t0 = now; this.d = d; this.e = e; };
  Tween.prototype.set = function (v) { this.v = this.a = this.b = v; this.d = 0; };
  Tween.prototype.tick = function (now) { if (this.d > 0) { const u = clamp((now - this.t0) / this.d, 0, 1); this.v = this.a + (this.b - this.a) * this.e(u); if (u >= 1) this.d = 0; } return this.v; };

  function Spring(x, eps) { this.x = x; this.v = 0; this.target = x; this.on = false; this.eps = eps; }
  Spring.prototype.to = function (target, v, cfg) { this.target = target; this.v = v; this.cfg = cfg; this.on = true; };
  Spring.prototype.stop = function () { this.on = false; this.v = 0; };
  Spring.prototype.step = function (dt) {
    if (!this.on) return;
    const c = this.cfg, n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) { const a = (-c.stiffness * (this.x - this.target) - c.damping * this.v) / c.mass; this.v += a * h; this.x += this.v * h; }
    if (Math.abs(this.v) < this.eps * 10 && Math.abs(this.x - this.target) < this.eps) { this.x = this.target; this.v = 0; this.on = false; }
  };

  // ---------- shaders ----------
  const VS_FULL = `#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}`;
  const PRELUDE = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT,uAsp,uGlowA,uFeedA;
uniform sampler2D uTex0,uTex1; uniform float uTA0,uTA1;
out vec4 o;
float ss(float a,float b,float x){float t=clamp((x-a)/(b-a),0.,1.);return t*t*(3.-2.*t);}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}
vec2 cover(vec2 uv,float ta){vec2 s=ta>uAsp?vec2(uAsp/ta,1.):vec2(1.,ta/uAsp);return (uv-.5)*s+.5;}
`;
  const BG_MAIN = `
void main(){vec2 uv=vec2(gl_FragCoord.x/uRes.x,1.-gl_FragCoord.y/uRes.y);
 o=vec4(scene(uv)+glowL(uv)*(uGlowA+uFeedA),1.);}`;
  const BG_VIDEO = `vec3 scene(vec2 uv){return texture(uTex0,cover(uv,uTA0)).rgb;}`;
  const BG_LAYERS = `vec3 scene(vec2 uv){return texture(uTex0,cover(uv,uTA0)).rgb;}
vec3 glowL(vec2 uv){return texture(uTex1,cover(uv,uTA1)).rgb;}`;

  const VS_ST = `#version 300 es
layout(location=0) in vec2 aQ; layout(location=1) in vec4 aM; layout(location=2) in vec4 aT;
uniform vec2 uStage,uGrid; out vec2 vUV; out float vA;
void main(){vec2 p=vec2(aM.x*aQ.x+aM.y*aQ.y,aM.z*aQ.x+aM.w*aQ.y)+aT.xy;
 float cx=mod(aT.w,uGrid.x),cy=floor(aT.w/uGrid.x);
 vUV=(vec2(cx,cy)+aQ+.5)/uGrid; vA=aT.z;
 gl_Position=vec4(p.x/uStage.x*2.-1.,1.-p.y/uStage.y*2.,0.,1.);}`;
  const FS_ST = `#version 300 es
precision highp float; uniform sampler2D uAtlas; in vec2 vUV; in float vA; out vec4 o;
void main(){o=texture(uAtlas,vUV)*vA;}`;

  const VS_MT = `#version 300 es
layout(location=0) in vec4 aP;
uniform vec2 uStage; uniform float uDpr; uniform vec4 uCol[4]; uniform vec4 uDim; uniform vec2 uSize;
out vec4 vC;
void main(){bool br=aP.z>.55; vec4 c=uCol[int(aP.w)];
 vC=br?c:(uDim.a>0.?uDim:vec4(c.rgb,c.a*.42));
 gl_PointSize=(br?uSize.y:uSize.x)*uDpr;
 gl_Position=vec4(aP.x/uStage.x*2.-1.,1.-aP.y/uStage.y*2.,0.,1.);}`;
  const FS_MT = `#version 300 es
precision highp float; uniform float uRing; in vec4 vC; out vec4 o;
void main(){float d=length(gl_PointCoord*2.-1.);
 float a=uRing>.5?(1.-smoothstep(.78,1.,d))*smoothstep(.42,.62,d)+(1.-smoothstep(0.,.3,length(gl_PointCoord-vec2(.34,.3))))*.6:1.-smoothstep(.55,1.,d);
 o=vec4(vC.rgb*vC.a*a,vC.a*a);}`;

  // the composite: lens (backdrop filter, clipped to the circle) then glass on top, as in glass.ts
  const FS_COMP = `#version 300 es
precision highp float;
uniform sampler2D uScene; uniform vec2 uStage,uRes;
uniform vec2 uC,uSlosh,uDv; uniform float uR,uAmount,uBezel,uDisp,uGlow,uSmall,uCaus,uNight;
out vec4 o;
float ss(float a,float b,float x){float t=clamp((x-a)/(b-a),0.,1.);return t*t*(3.-2.*t);}
vec4 S(vec2 p){return texture(uScene,vec2(p.x/uStage.x,1.-p.y/uStage.y));}
vec4 glassCol(vec2 p){
  vec2 d=(p-uC)/uR; float rr=length(d);
  if(rr>1.34) return vec4(0.);
  float aa=1.4/uR;
  float inside=1.-ss(1.-aa,1.+aa,rr);
  vec2 nd=d/max(rr,1e-4);
  float haloW=mix(mix(.075,.20,uSmall),mix(.16,.30,uSmall),uNight);
  float halo=(1.-ss(1.,1.+haloW,rr))*(1.-inside);
  float shDay=halo*(.075+.11*ss(-.4,1.,d.y))*mix(1.,1.5,uSmall);
  float shNight=halo*halo*(.10+.08*ss(.6,-1.,d.y))*mix(1.,1.4,uSmall);
  float sh=mix(shDay,shNight,uNight);
  float dome=1.-ss(0.,1.,rr);
  float a=mix(mix(.06+.06*dome,.22+.08*dome,uSmall),mix(.018+.035*dome,.20+.08*dome,uSmall),uNight);
  vec3 col=mix(vec3(1.),vec3(.93,.96,1.),uNight);
  float rim=ss(.958,.990,rr)*(1.-ss(.990,1.,rr));
  float inner=ss(.90,.975,rr)*(1.-ss(.975,1.,rr));
  float up=clamp(dot(nd,normalize(vec2(.30,-.95))),0.,1.);
  float sheen=ss(.86,.945,rr)*(1.-ss(.965,.995,rr))*pow(up,1.3)+ss(.62,.90,rr)*(1.-ss(.90,.97,rr))*pow(up,2.2)*.35;
  float lowRim=ss(.86,.975,rr)*(1.-ss(.975,1.,rr))*pow(clamp(dot(nd,normalize(vec2(.42,.90))),0.,1.),2.4);
  a+=rim*mix(.62,.80,uSmall)+sheen*mix(.62,.50,uSmall)+lowRim*mix(.14,.40,uSmall);
  col=mix(col,vec3(.70,.72,.76),inner*.34);
  float g=uGlow*uCaus;
  if(g>.002){
    a+=g*mix(.12,.05,uNight)*(1.-ss(.80,1.,rr));
    vec2 ax=uDv, px=vec2(-ax.y,ax.x);
    float u=dot(d,px), v=dot(d,ax);
    float focus=ss(.10,.80,g);
    float holeR=mix(.06,.245,focus), soft=mix(.55,0.,focus);
    float eo=length(vec2(u/.52,(v-.639)/.361));
    float eh=length(vec2(u,v-.750))/holeR;
    float band=(1.-ss(.86-soft,1.06+soft*.5,eo))*ss(.80-soft*.6,1.18+soft,eh);
    band*=1.-ss(.955,1.,rr);
    vec3 cyan=vec3(.36,.86,.96), azur=vec3(.06,.53,.98), deep=mix(vec3(.12,.31,.91),vec3(.22,.44,1.),uNight), lav=vec3(.66,.68,.92);
    vec3 ring=mix(cyan,azur,ss(.46,.72,eo)); ring=mix(ring,deep,ss(.72,.86,eo)); ring=mix(lav,ring,.35+.65*focus);
    float grade=.28+.72*ss(.42,.80,eo);
    float ba=band*grade*mix(mix(.55,.92,focus),mix(.30,.55,focus),uNight)*g;
    col=mix(col,ring,clamp(ba*mix(1.25,1.6,uNight),0.,1.));
    a+=ba;
    a+=(1.-ss(.10,1.06,eh))*g*mix(.30,.16,uNight)*focus*(1.-ss(.94,1.,rr));
    float trail=.35+.65*ss(.2,.9,-v);
    float gold=ss(1.115,1.145,eo)*(1.-ss(1.155,1.19,eo))*(1.-ss(.965,1.,rr))*g*focus*trail;
    col=mix(col,vec3(1.,.85,.42),clamp(gold*1.4,0.,1.)); a+=gold*.32;
    float trace=rim*(.45+.55*(1.-ss(.55,1.25,eo)))*g;
    col=mix(col,vec3(.30,.86,1.),clamp(trace*1.7,0.,1.)); a+=trace*.35;
  }
  if(uSmall>.01){
    float ang=atan(d.y,d.x);
    float edge=ss(.955,.985,rr)*(1.-ss(.985,1.,rr));
    vec3 iris=.5+.5*cos(6.2832*(ang*.55+vec3(0.,.33,.67)));
    col=mix(col,iris,clamp(edge*.28*uSmall,0.,1.));
    float ln=ss(.985,.995,rr)*(1.-ss(.995,1.,rr));
    col=mix(col,vec3(.55,.56,.60),ln*.55*uSmall); a+=ln*.30*uSmall;
  }
  a=clamp(a,0.,1.)*inside+sh;
  vec3 outc=mix(mix(vec3(0.),vec3(.55,.72,1.),uNight),col,inside);
  return vec4(outc*a,a);
}
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)*(uStage.x/uRes.x);
  vec2 d=(p-uC)/uR; float rr=length(d);
  vec3 base=S(p).rgb;
  if(rr<1.){
    float bev=ss(1.-uBezel,1.,rr);
    float k=uAmount*(.42+.58*bev*bev);
    vec2 back=(p-uC)*k+uSlosh*(1.-rr*rr);
    vec3 L=vec3(S(p-back*(1.+uDisp)).r,S(p-back).g,S(p-back*(1.-uDisp)).b);
    base=mix(L,base,ss(1.-1.2/uR,1.,rr));
  }
  vec4 g=glassCol(p);
  o=vec4(g.rgb+base*(1.-g.a),1.);
}`;

  function compile(gl, vs, fs) {
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    const cache = {}; p.u = (n) => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n)));
    return p;
  }
  const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('could not load ' + src)); i.src = src; });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function mount(T) {
    const root = document.getElementById('stage');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // ?solo: the only live phone on its page (the gallery), so it keeps full sharpness even inside a frame
    const embedded = window.self !== window.top && !/[?&]solo/.test(location.search);
    if (/[?&]solo/.test(location.search)) document.documentElement.classList.add('solo'); // the host frame draws its own Dynamic Island
    const APP = /[?&]app/.test(location.search);   // STL: màn mở đầu trong app (không tự chạy demo, bấm nút thì vào app)
    if (APP) root.classList.add('app');
    const tell = (m) => { if (window.parent !== window) try { window.parent.postMessage({ lg: m }, '*'); } catch (_) { /* ignore */ } };
    const C = T.colors, copy = T.copy;
    document.documentElement.style.background = C.page;
    root.style.setProperty('--ink', C.ink); root.style.setProperty('--tshadow', C.shadow || 'none'); root.style.setProperty('--hint', C.hint); root.style.setProperty('--plus', C.plus);
    root.style.setProperty('--pillText', C.pillText); root.style.setProperty('--sb', T.statusBar === 'dark' ? '#000' : '#fff');
    root.classList.toggle('night', !!T.night);
    root.innerHTML = `<canvas class="gl" aria-hidden="true"></canvas>
<div class="plus" aria-hidden="true">+</div>
<div class="blk wm" aria-hidden="true"></div>
<div class="blk hint"><span></span></div>
<div class="blk body"><div class="hl"></div><div class="row"><span class="st"><span class="sw"></span><i></i></span><span class="kp"></span></div></div>
<div class="third" aria-live="polite"></div>
<button class="pill" type="button" tabindex="-1"><span></span></button>
<div class="sb" aria-hidden="true"><span class="tm">9:41</span><svg class="ic" viewBox="0 0 78 14"><rect x="0" y="9" width="3.2" height="4" rx="1"/><rect x="5" y="6.5" width="3.2" height="6.5" rx="1"/><rect x="10" y="4" width="3.2" height="9" rx="1"/><rect x="15" y="1.5" width="3.2" height="11.5" rx="1"/><path d="M31 3.6a10 10 0 0 1 13.4 0l-1.5 1.6a7.8 7.8 0 0 0-10.4 0zM33.6 6.4a6.2 6.2 0 0 1 8.2 0l-1.5 1.6a4 4 0 0 0-5.2 0zM36.2 9.2a2.4 2.4 0 0 1 3 0L37.7 11z"/><rect x="51" y="1" width="23" height="12" rx="3.6" fill="none" stroke-width="1" opacity=".4"/><rect x="53" y="3" width="19" height="8" rx="2"/><rect x="75" y="5" width="1.8" height="4" rx=".9" opacity=".4"/></svg></div>
<div class="island" aria-hidden="true"></div><div class="homebar" aria-hidden="true"></div><div class="finger" aria-hidden="true"></div>`;
    const $ = (s) => root.querySelector(s);
    const cvs = $('canvas.gl'), plusEl = $('.plus'), wmEl = $('.wm'), hintEl = $('.hint'), bodyEl = $('.body'), thirdEl = $('.third'), pill = $('.pill'), finger = $('.finger');
    $('.hint span').textContent = copy.hint; $('.hl').textContent = copy.headline; $('.sw').textContent = copy.struck; $('.kp').textContent = ' ' + copy.kept;
    pill.firstChild.textContent = copy.cta; pill.setAttribute('aria-label', copy.cta);
    root.setAttribute('aria-label', copy.hint + '. Vuốt lên để mở, vuốt xuống để đóng.');

    if (APP) {
      root.setAttribute('aria-label', 'Vuốt lên để chụp ảnh, vuốt xuống để chỉnh ảnh. Chạm dấu cộng để chọn ảnh.');
      root.insertAdjacentHTML('beforeend', `<button class="route up" data-route="camera">Chụp ảnh</button>
        <button class="route down" data-route="enter">Chỉnh ảnh</button>`);
      root.querySelectorAll('.route').forEach(button => button.addEventListener('click', e => {
        if (e.detail === 0) tell(button.dataset.route);
      }));
    }
    const gl = cvs.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: /[?&]tick/.test(location.search) });
    if (!gl) throw new Error('Máy không hỗ trợ WebGL2.');

    // ---------- geometry (the reference is 402 × 874 pt) ----------
    let W = 0, H = 0, sx = 1, sy = 1, R0, CY0, R1, CY1, RF, CX, TRAVEL, dpr = 1, cw = 0, ch = 0, warm = 0;
    let sceneTex = null, fbo = null;
    function layout() {
      const vw = innerWidth, vh = innerHeight;
      // STL: phủ kín màn hình; tỉ lệ chi tiết theo cạnh chật hơn so với khung chuẩn 402 x 874
      if (APP) { W = vw; H = vh; sx = sy = Math.min(W / 402, H / 874); }
      else { W = Math.min(vw, vh * 402 / 874); H = W * 874 / 402; sx = W / 402; sy = H / 874; }
      root.style.width = W + 'px'; root.style.height = H + 'px';
      R0 = 245 * sx; CY0 = H; R1 = APP ? Math.min(W * 0.23, H * 0.19, 132) : 44 * sx; CY1 = (APP ? 0.5 : 0.469) * H; RF = 32 * sx; CX = W / 2; TRAVEL = CY0 - CY1;
      if (APP) root.style.setProperty('--orb-radius', R1 + 'px');
      dpr = Math.min(devicePixelRatio || 1, embedded ? 1.25 : 2);
      cw = Math.round(W * dpr); ch = Math.round(H * dpr);
      cvs.width = cw; cvs.height = ch;
      const st = (el, o) => Object.assign(el.style, o);
      st(wmEl, { top: H * 0.4368 - 115 * sx + 'px', height: 230 * sx + 'px' });
      wmEl.style.setProperty('--wm', 230 * sx + 'px');
      st(hintEl, { top: H * 0.8853 + 'px', height: 22 * sx + 'px', fontSize: 15 * sx + 'px', lineHeight: 20 * sx + 'px' });
      st(bodyEl, { top: H * 0.6163 + 'px', height: 76 * sx + 'px' });
      root.style.setProperty('--fs', 32 * sx + 'px'); root.style.setProperty('--lh', 38 * sx + 'px'); root.style.setProperty('--ls', -0.7 * sx + 'px');
      root.style.setProperty('--strikeTop', (38 * sx * 0.5 + 32 * sx * 0.36 - 32 * sx * 0.234 - 32 * sx * 0.052) + 'px');
      root.style.setProperty('--strikeH', 32 * sx * 0.104 + 'px');
      st(thirdEl, { top: H * 0.7032 + 'px', height: 38 * sx + 'px' });
      st(pill, { top: H * 0.8848 + 'px', left: 50 * sx + 'px', right: 50 * sx + 'px', height: 58.7 * sy + 'px' });
      warm = 0;
      if (sceneTex) { gl.bindTexture(gl.TEXTURE_2D, sceneTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cw, ch, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); }
    }
    layout();

    // ---------- GL resources ----------
    const progs = {};
    // a video theme may name a flash colour: a wash from the bottom edge that only the exit's feed lights (Encore's pops)
    const flash = T.bg.flash ? `\nvec3 glowL(vec2 uv){return vec3(${T.bg.flash.map((v) => (v / 255).toFixed(3)).join(',')})*pow(uv.y,1.8)*uFeedA/max(uGlowA+uFeedA,1e-3);}` : '';
    const bgCode = T.bg.kind === 'video' ? BG_VIDEO + flash : T.bg.kind === 'layers' ? BG_LAYERS : T.bg.code;
    progs.bg = compile(gl, VS_FULL, PRELUDE + bgCode + (/glowL/.test(bgCode) ? '' : '\nvec3 glowL(vec2 uv){return vec3(0.);}') + BG_MAIN);
    progs.st = compile(gl, VS_ST, FS_ST);
    progs.mt = compile(gl, VS_MT, FS_MT);
    progs.cp = compile(gl, VS_FULL, FS_COMP);
    const mkTex = (filter) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    const upload = (t, src, mip) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); if (mip) gl.generateMipmap(gl.TEXTURE_2D); };
    sceneTex = mkTex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cw, ch, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const tex0 = mkTex(), tex1 = mkTex(), atlasTex = mkTex(gl.LINEAR_MIPMAP_LINEAR);
    let ta0 = 0.5625, ta1 = 0.5625;

    // ---------- assets ----------
    let video = null, videoFresh = false, atlasGrid = [6, 1], cellOf = new Array(N).fill(0);
    if (T.bg.kind === 'video') {
      const poster = await loadImg(T.bg.poster); upload(tex0, poster); ta0 = poster.width / poster.height;
      video = document.createElement('video'); video.muted = true; video.loop = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.preload = 'auto';
      (async () => {
        try { const r = await fetch(T.bg.src); if (!r.ok) throw new Error(r.status); video.src = URL.createObjectURL(await r.blob()); } catch (e) { video.src = T.bg.src; }
        video.play().catch(() => {});
        const mark = () => { videoFresh = true; if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(mark); };
        if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(mark); else video.addEventListener('timeupdate', () => { videoFresh = true; });
      })();
    } else if (T.bg.kind === 'layers') {
      const [b, g] = await Promise.all([loadImg(T.bg.base), loadImg(T.bg.glow)]);
      upload(tex0, b); upload(tex1, g); ta0 = b.width / b.height; ta1 = g.width / g.height;
    }
    const im = new Image(); im.alt = ''; im.src = T.wordmark.img; wmEl.appendChild(im);
    const names = [...new Set(T.stickers.order)];
    const imgs = await Promise.all(names.map((n) => loadImg(T.stickers.dir + n + '.png')));
    // 512 px sources; the atlas cell is 384 px at full size (a 104 pt sticker at 2x is 208 px, mipmapped) and 256 px embedded
    const CELL = embedded ? 256 : 384, cols = 6, rows = Math.ceil(names.length / cols), a = document.createElement("canvas"); a.width = cols * CELL; a.height = rows * CELL;
    const g = a.getContext('2d'); g.imageSmoothingQuality = 'high'; imgs.forEach((im2, i) => g.drawImage(im2, (i % cols) * CELL, Math.floor(i / cols) * CELL, CELL, CELL));
    upload(atlasTex, a, true); atlasGrid = [cols, rows];
    cellOf = T.stickers.order.map((n) => names.indexOf(n));

    // ---------- buffers ----------
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
    const inst = new Float32Array(N * 8), instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
    const stVao = gl.createVertexArray(); gl.bindVertexArray(stVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
    const mts = new Float32Array(M * 4), mtBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, mtBuf); gl.bufferData(gl.ARRAY_BUFFER, mts.byteLength, gl.DYNAMIC_DRAW);
    const mtVao = gl.createVertexArray(); gl.bindVertexArray(mtVao); gl.bindBuffer(gl.ARRAY_BUFFER, mtBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    const emptyVao = gl.createVertexArray(); gl.bindVertexArray(null);
    const MOTE = T.mote || { kind: 'none', cols: [[255, 255, 255, 1]], sz: [2, 3] };
    const moteCols = new Float32Array(16); MOTE.cols.forEach((c, i) => { moteCols.set([c[0] / 255, c[1] / 255, c[2] / 255, c[3]], i * 4); });
    const moteDim = MOTE.dim ? new Float32Array([MOTE.dim[0] / 255, MOTE.dim[1] / 255, MOTE.dim[2] / 255, MOTE.dim[3]]) : new Float32Array(4);

    // ---------- the screen's state ----------
    const SPRING = reduce ? { damping: 30, stiffness: 160, mass: 1 } : { damping: 15, stiffness: 120, mass: 1.05 };
    const pS = new Spring(APP ? 1 : 0, 0.0005), cxS = new Spring(0, 0.05);
    let p0 = 0, cx0 = 0, settled = 0, mode = 0, feed = 0, glow = 0, dirX = 0, dirY = -1, sloshX = 0, sloshY = 0;
    let prevCy = 0, prevCx = 0, prevV = 0, fvx = 0, fvy = 0, touchOn = 0, touchX = 0, touchY = 0, windX = 0, windY = 0;
    const shown = new Tween(0);
    const radiusOf = (t) => APP ? R1 : (t <= 1 ? R0 + (R1 - R0) * t : RF + (R1 - RF) * Math.exp(-((t - 1) * TRAVEL) / (40 * sy)));

    function screenStep(dt, now) {
      const cy = CY0 + (CY1 - CY0) * pS.x;
      if (warm < 4) { warm++; prevCy = cy; prevCx = cxS.x; return; }
      const orbVy = (cy - prevCy) / dt, orbVx = (cxS.x - prevCx) / dt;
      prevCy = cy; prevCx = cxS.x;
      const orbA = (orbVy - prevV) / dt; prevV = orbVy;
      const cur = pS.x;
      if (cur > 0.97 && !settled && !touchOn) { settled = 1; if (mode !== 1) mode = 1; shown.to(1, 520, EASE_IN_SHOWN, now); }
      else if (cur < 0.8 && settled) { settled = 0; shown.to(0, 240, outQuad, now); }
      if (cur < T.releaseAt && mode === 1) mode = 2;
      if (cur <= 0.02 && mode === 2) mode = 0;
      const mx = fvx + (touchOn ? 0 : orbVx), my = orbVy + fvy * 0.7, sp = Math.hypot(mx, my);
      let target = 0;
      if (touchOn) {
        target = Math.min(1, sp / 430);
        if (sp > 45) { const tx = (mx / sp) * 0.42, ty = (my / sp > 0.55 ? 1 : -1) * Math.sqrt(1 - tx * tx); dirX += (tx - dirX) * per(0.16, dt); dirY += (ty - dirY) * per(0.16, dt); }
      } else {
        const slowing = orbVy * orbA < 0 ? Math.abs(orbA) : 0;
        target = Math.min(1, slowing / 12000);
        if (target > 0.05) { dirX += (0 - dirX) * per(0.2, dt); dirY += (-1 - dirY) * per(0.2, dt); }
      }
      glow += (target - glow) * per(target > glow ? 0.22 : 0.12, dt);
      sloshX += (clamp(mx / 430, -1, 1) - sloshX) * per(0.12, dt);
      sloshY += (clamp(my / 430, -1, 1) - sloshY) * per(0.12, dt);
      const decay = Math.pow(0.02, dt); fvx *= decay; fvy *= decay;
      const wd = Math.pow(0.85, dt * 60); windX *= wd; windY *= wd;
    }

    // ---------- the plume (orb-field.tsx), plus eight new ways to leave ----------
    const s = new Float32Array(N * K), d = new Float32Array(M * KM);
    let dustHead = 0, emitT = -1, leaveT = 0, leaving = 0, lastMode = 0, clock = 0, fileDropAt = 0;
    const EXIT = T.exit, persistent = EXIT !== 'fall';
    const nCol = MOTE.cols.length, rc = () => Math.floor(Math.random() * nCol);
    function seedHomes() {
      for (let i = 0; i < N; i++) {
        const b = i * K, big = SIZES[i] / 104, t = Math.random(), spread = 34 + t * 178, stray = i % 7 === 3;
        s[b + 7] = (Math.random() * 2 - 1) * spread * (stray ? 1.8 : 1 - 0.3 * big);
        s[b + 8] = -40 - t * 545 - (stray ? 90 : 0);
        if (i % 6 === 4 && SIZES[i] < 82) { s[b + 7] = (Math.random() * 2 - 1) * 40; s[b + 8] = -14 + (Math.random() * 2 - 1) * 30; }
      }
    }
    for (let i = 0; i < N; i++) { s[i * K + 6] = Math.random() * Math.PI * 2; s[i * K + 9] = (Math.random() * 2 - 1) * 0.5; }
    seedHomes();
    function mote(x, y, vx, vy, life, col) { const c = dustHead * KM; dustHead = (dustHead + 1) % M; d[c] = x; d[c + 1] = y; d[c + 2] = vx; d[c + 3] = vy; d[c + 4] = life; d[c + 5] = life; d[c + 6] = col; }
    function smear(b, vx, vy, dt) {
      const sp = Math.hypot(vx, vy); if (sp > 40) s[b + 11] = Math.atan2(vy, vx);
      const st = Math.min(0.9, Math.max(0, (sp - 450) / 2400)); s[b + 12] += (st - s[b + 12]) * Math.min(1, dt * 16); return sp;
    }
    function shed(b, i, vx, vy, sp) {
      if (sp <= 200) return;
      const n = sp > 1400 ? 4 : sp > 600 ? 3 : 2, ux = vx / Math.max(1, sp), uy = vy / Math.max(1, sp);
      for (let k = 0; k < n; k++) {
        const off = (Math.random() - 0.5) * SIZES[i] * 0.45, back = Math.random() * SIZES[i] * 0.3;
        mote(s[b] - ux * back - uy * off, s[b + 1] - uy * back + ux * off, vx * (0.25 + 0.3 * Math.random()) + (Math.random() - 0.5) * 80, vy * (0.25 + 0.3 * Math.random()) + (Math.random() - 0.5) * 80, 0.45 + Math.random() * 0.4, rc());
      }
    }
    const kill = (b) => { s[b + 5] = 0; s[b + 18] = 0; };

    function startLeave(cxNow, cyNow) {
      leaveT = 0;
      const live = [];
      for (let i = 0; i < N; i++) {
        const b = i * K;
        if (s[b + 5] <= 0) continue;
        s[b + 18] = persistent ? 1 : 0;
        const r = Math.random();
        if (EXIT === 'fall') { s[b + 2] += (r - 0.5) * 90; s[b + 3] += 40 + Math.random() * 160; s[b + 10] += (Math.random() - 0.5) * 3; continue; }
        if (EXIT === 'vortex' || EXIT === 'inhale') {
          const sxk = EXIT === 'vortex' ? CX : cxNow, syk = EXIT === 'vortex' ? H : cyNow;
          const dx = s[b] - sxk, dy = s[b + 1] - syk, r0 = Math.max(1, Math.hypot(dx, dy)), far = Math.min(1, r0 / 900);
          s[b + 13] = r0; s[b + 14] = Math.atan2(dy, dx);
          if (EXIT === 'vortex') { s[b + 15] = 0.02 + 0.12 * far + Math.random() * 0.05; s[b + 16] = 0.3 + 0.28 * far + Math.random() * 0.08; s[b + 17] = 0.42 + Math.random() * 0.3; s[b + 10] = 0.6 + Math.random() * 1.2; }
          else { s[b + 15] = 0.02 + 0.1 * far + Math.random() * 0.12; s[b + 16] = 0.46 + 0.3 * far + Math.random() * 0.1; s[b + 17] = (Math.random() < 0.5 ? -1 : 1) * (0.1 + Math.random() * 0.12); }
          continue;
        }
        if (EXIT === 'rise') { s[b + 15] = r * 0.18; s[b + 17] = Math.random(); }
        else if (EXIT === 'gust') s[b + 15] = 0.28 * clamp(s[b] / W, 0, 1) + r * 0.08;
        else if (EXIT === 'dash') s[b + 15] = 0.22 * clamp(s[b] / W, 0, 1) + r * 0.06;
        else if (EXIT === 'pop') s[b + 15] = 0.05 + r * 0.55;
        else if (EXIT === 'evaporate') s[b + 15] = r * 0.3;
        else if (EXIT === 'toss') { s[b + 15] = r * 0.12; s[b + 17] = 0; }
        else if (EXIT === 'file') live.push(i);
      }
      if (EXIT === 'file') {
        const stx = CX, sty = H * 0.6;
        live.sort((a, c) => Math.hypot(s[a * K] - stx, s[a * K + 1] - sty) - Math.hypot(s[c * K] - stx, s[c * K + 1] - sty));
        live.forEach((i, rank) => {
          const b = i * K; s[b + 13] = s[b]; s[b + 14] = s[b + 1];
          s[b + 7] = stx + ((rank % 3) - 1) * 3; s[b + 8] = sty - rank * 1.3;
          s[b + 15] = 0.02 + rank * 0.024; s[b + 16] = 0.34; s[b + 17] = 66 / SIZES[i];
        });
        fileDropAt = 0.02 + live.length * 0.024 + 0.34 + 0.18;
      }
    }

    function fieldStep(dt, cxNow, cyNow) {
      clock += dt;
      const m = mode, ox = CX, oy = CY1;
      if (m !== lastMode) {
        if (m === 1) {
          emitT = 0; seedHomes();
          for (let i = 0; i < N; i++) {
            const b = i * K;
            if (s[b + 5] > 0 && s[b + 18] > 0) continue;
            s[b] = ox; s[b + 1] = oy; s[b + 2] = 0; s[b + 3] = 0; s[b + 4] = 0; s[b + 5] = 0; s[b + 11] = 0; s[b + 12] = 0; s[b + 18] = 0;
          }
        } else if (m === 2) startLeave(cxNow, cyNow);
        lastMode = m;
      }
      if (emitT >= 0) emitT += dt * 1000;
      if (m === 2 || leaving > 0) leaveT += dt;
      const t = clock, ramp = Math.min(1, leaveT / 0.3), pull = 0.25 + 0.75 * ramp * ramp;
      let swallowed = 0, still = 0;
      for (let i = 0; i < N; i++) {
        const b = i * K, r = SIZES[i] * 0.5;
        if (m === 1 && emitT >= 0 && s[b + 5] === 0 && emitT > EMIT_DELAY + i * 30) {
          const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.2, sp = 90 + Math.random() * 200;
          if (i % 5 !== 2) { const a2 = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * 26; s[b] = ox + Math.cos(a2) * rr; s[b + 1] = oy + 8 + Math.sin(a2) * rr * 0.6; s[b + 4] = 0.34; }
          else { s[b] = ox + (Math.random() - 0.5) * 120; s[b + 1] = oy - 50 - Math.random() * 70; s[b + 4] = 0.16; }
          s[b + 2] = Math.cos(ang) * sp; s[b + 3] = Math.sin(ang) * sp; s[b + 5] = 1; s[b + 10] = (Math.random() - 0.5) * 3.2;
          s[b + 11] = 0; s[b + 12] = 0; s[b + 18] = 0;
        }
        if (s[b + 5] <= 0) continue;
        let vx = s[b + 2], vy = s[b + 3];
        const out = m === 2 || (persistent && s[b + 18] > 0);
        if (out && persistent) {
          still += 1;
          const tau = leaveT - s[b + 15];
          if (EXIT === 'vortex' || EXIT === 'inhale') {
            const vtx = EXIT === 'vortex', skx = vtx ? CX : cxNow, sky = vtx ? H : cyNow, r0 = s[b + 13];
            if (tau > 0) {
              const u = Math.min(1, tau / s[b + 16]), e = Math.pow(u, vtx ? 2 : 2.2), rad = r0 * (1 - e);
              const th = s[b + 14] + s[b + 17] * Math.log(r0 / Math.max(rad, 6));
              const nx = skx + Math.cos(th) * rad, ny = sky + Math.sin(th) * rad;
              vx = (nx - s[b]) / dt; vy = (ny - s[b + 1]) / dt; s[b] = nx; s[b + 1] = ny;
              s[b + 4] = vtx ? 0.12 + 0.88 * Math.pow(Math.min(1, rad / 260), 0.8) : 0.08 + 0.92 * Math.pow(Math.min(1, rad / 220), 0.8);
              s[b + 10] += (Math.sign(s[b + 10]) || 1) * (vtx ? 26 : 6) * e * dt;
              if (u >= 1 || rad < SINK_R) {
                kill(b); swallowed += 0.6 + 0.4 * (SIZES[i] / 104);
                const nm = vtx ? 5 : 3;
                for (let k = 0; k < nm; k++) { const a2 = Math.random() * Math.PI * 2, spd = (vtx ? 120 : 40) + Math.random() * (vtx ? 260 : 90); mote(skx, sky - (vtx ? 6 : 0), Math.cos(a2) * spd, Math.sin(a2) * spd - (vtx ? 120 : 30), 0.3 + Math.random() * (vtx ? 0.25 : 0.6), rc()); }
                continue;
              }
            } else { vx *= Math.pow(0.05, dt); vy *= Math.pow(0.05, dt); s[b] += vx * dt; s[b + 1] += vy * dt; }
            s[b + 2] = vx; s[b + 3] = vy; s[b + 9] += s[b + 10] * dt;
            const sp = smear(b, vx, vy, dt);
            if (vtx) shed(b, i, vx, vy, sp); else if (sp > 300 && Math.random() < 0.25) mote(s[b], s[b + 1], vx * 0.2, vy * 0.2, 0.5 + Math.random() * 0.4, rc());
            continue;
          }
          if (EXIT === 'file') {
            const u = tau / s[b + 16];
            if (tau <= 0) { vx *= Math.pow(0.05, dt); vy *= Math.pow(0.05, dt); s[b] += vx * dt; s[b + 1] += vy * dt; }
            else if (u < 1) {
              const e = ioCubic(u), x0 = s[b + 13], y0 = s[b + 14], tx = s[b + 7], ty = s[b + 8];
              const lx = tx - x0, ly = ty - y0, ll = Math.max(1, Math.hypot(lx, ly)), arc = Math.sin(Math.PI * e) * Math.min(60, ll * 0.25) * (i % 2 ? 1 : -1);
              const nx = x0 + lx * e - (ly / ll) * arc, ny = y0 + ly * e + (lx / ll) * arc;
              vx = (nx - s[b]) / dt; vy = (ny - s[b + 1]) / dt; s[b] = nx; s[b + 1] = ny;
              s[b + 9] += (((i % 3) - 1) * 0.06 - s[b + 9]) * Math.min(1, dt * 12); s[b + 4] += (s[b + 17] - s[b + 4]) * Math.min(1, dt * 12);
            } else if (leaveT > fileDropAt + s[b + 15] * 0.35) {
              vy += 2600 * dt; s[b + 1] += vy * dt; vx = 0; s[b + 4] *= Math.pow(0.3, dt);
              if (s[b + 1] > H - 6) {
                kill(b); swallowed += 0.35;
                for (let k = 0; k < 3; k++) mote(s[b] + (Math.random() - 0.5) * 30, H - 10, (Math.random() - 0.5) * 260, -160 - Math.random() * 240, 0.5 + Math.random() * 0.4, rc());
                continue;
              }
            } else { vx = 0; vy = 0; }
            s[b + 2] = vx; s[b + 3] = vy; smear(b, vx, vy, dt); continue;
          }
          // the force-driven exits
          if (EXIT === 'rise') {
            if (tau > 0) { vy -= (700 + 500 * s[b + 17]) * dt; vx += Math.sin(t * 3.2 + s[b + 6]) * 160 * dt; if (Math.random() < dt * 9) mote(s[b] + (Math.random() - 0.5) * SIZES[i] * 0.5, s[b + 1] + r * 0.4, (Math.random() - 0.5) * 40, -60 - Math.random() * 80, 0.8 + Math.random() * 0.6, rc()); }
            vx *= Math.pow(0.5, dt); vy *= Math.pow(0.85, dt); s[b + 9] += Math.sin(t * 2 + s[b + 6]) * 0.6 * dt;
          } else if (EXIT === 'gust') {
            if (tau > 0) {
              const gr = Math.min(1, tau / 0.25); vx += 2600 * gr * dt; vy += (-260 + Math.sin(t * 5 + s[b + 6]) * 900) * dt;
              s[b + 10] += ((s[b + 10] < 0 ? -6 : 6) - s[b + 10]) * dt * 2;
              if (Math.random() < dt * 10) mote(s[b], s[b + 1], vx * 0.6 + (Math.random() - 0.5) * 120, vy * 0.6 + (Math.random() - 0.5) * 120, 0.6 + Math.random() * 0.6, rc());
            }
            vx *= Math.pow(0.3, dt); vy *= Math.pow(0.3, dt);
          } else if (EXIT === 'dash') {
            if (tau > 0) { vx -= 5200 * dt; vy -= 140 * dt; }
            vx *= Math.pow(0.35, dt); vy *= Math.pow(0.35, dt);
          } else if (EXIT === 'pop') {
            vx *= Math.pow(0.05, dt); vy *= Math.pow(0.05, dt);
            if (tau > 0) {
              const u = tau / 0.11; s[b + 4] = 1 + 0.3 * Math.min(1, u);
              if (u >= 1) {
                kill(b); swallowed += 0.22;
                for (let k = 0; k < 10; k++) { const a2 = Math.random() * Math.PI * 2, spd = 200 + Math.random() * 360; mote(s[b] + Math.cos(a2) * r * 0.4, s[b + 1] + Math.sin(a2) * r * 0.4, Math.cos(a2) * spd, Math.sin(a2) * spd - 120, 0.5 + Math.random() * 0.45, rc()); }
                continue;
              }
            }
          } else if (EXIT === 'evaporate') {
            if (tau > 0) {
              vy -= 300 * dt; vx += 60 * dt; s[b + 5] -= dt / 0.6; s[b + 4] += dt * 0.35;
              if (Math.random() < dt * 16) mote(s[b] + (Math.random() - 0.5) * SIZES[i] * 0.6, s[b + 1] + (Math.random() - 0.5) * SIZES[i] * 0.6, 30 + Math.random() * 50, -40 - Math.random() * 90, 0.7 + Math.random() * 0.7, rc());
              if (s[b + 5] <= 0) { kill(b); continue; }
            }
            vx *= Math.pow(0.6, dt); vy *= Math.pow(0.6, dt);
          } else if (EXIT === 'toss') {
            if (tau > 0 && s[b + 17] === 0) {
              s[b + 17] = 1; vy = -(480 + Math.random() * 420); vx = (s[b] - cxNow) * 0.9 + (Math.random() - 0.5) * 260; s[b + 10] = (Math.random() - 0.5) * 12;
              for (let k = 0; k < 3; k++) mote(s[b] + (Math.random() - 0.5) * r, s[b + 1] + r * 0.5, (Math.random() - 0.5) * 90, -20 - Math.random() * 50, 0.6 + Math.random() * 0.5, rc());
            }
            if (tau > 0) { vy += 2400 * dt; s[b + 11] = Math.PI / 2; s[b + 12] = -0.5 * Math.abs(Math.sin(tau * 9 + s[b + 6])); }
            vx *= Math.pow(0.8, dt);
          }
          s[b + 2] = vx; s[b + 3] = vy; s[b] += vx * dt; s[b + 1] += vy * dt;
          if (EXIT !== 'gust' && EXIT !== 'toss') {
            const sp = smear(b, vx, vy, dt);
            if (EXIT === 'dash') shed(b, i, vx, vy, sp);
          } else if (EXIT === 'gust') { s[b + 11] = 0; s[b + 12] = tau > 0 ? -0.45 * Math.abs(Math.sin(t * 7 + s[b + 6])) : s[b + 12] * Math.pow(0.02, dt); }
          s[b + 9] += s[b + 10] * dt;
          if (s[b + 1] < -SIZES[i] || s[b + 1] > H + SIZES[i] || s[b] < -SIZES[i] || s[b] > W + SIZES[i]) kill(b);
          continue;
        }
        if (s[b + 4] < 1) s[b + 4] = Math.min(1, s[b + 4] + dt * 3.6);
        s[b + 12] *= Math.pow(0.02, dt);
        if (out) { still += 1; vy += 1500 * dt; vx += Math.sin(t * 1.3 + s[b + 6]) * 30 * dt; }
        else {
          vy -= 16 * dt; vx += Math.sin(t * 0.85 + s[b + 6]) * 11 * dt; vy += Math.cos(t * 0.65 + s[b + 6] * 1.3) * 7 * dt;
          vx += (ox + s[b + 7] - s[b]) * 2.0 * dt; vy += (oy + s[b + 8] - s[b + 1]) * 2.0 * dt;
        }
        if (touchOn) {
          const dx = s[b] - touchX, dy = s[b + 1] - touchY, dd = Math.hypot(dx, dy);
          if (dd < 170 && dd > 0.5) { const f = (1 - dd / 170) * 2600 * dt; vx += (dx / dd) * f; vy += (dy / dd) * f; s[b + 10] += (dx / dd) * 0.9 * dt * 12; }
          vx += windX * 0.09; vy += windY * 0.09;
        }
        for (let j = 0; j < N; j++) {
          if (j === i) continue; const c = j * K; if (s[c + 5] <= 0) continue;
          const dx = s[b] - s[c], dy = s[b + 1] - s[c + 1], dd = Math.hypot(dx, dy), minD = (r + SIZES[j] * 0.5) * 0.86;
          if (dd < minD && dd > 0.1) { const f = (minD - dd) * 13 * dt; vx += (dx / dd) * f; vy += (dy / dd) * f; }
        }
        const pad = -r * 0.5;
        if (s[b] < pad) vx += (pad - s[b]) * 6 * dt;
        if (s[b] > W - pad) vx -= (s[b] - (W - pad)) * 6 * dt;
        if (!out) {
          if (s[b + 1] < -r * 1.3) vy += (-r * 1.3 - s[b + 1]) * 8 * dt;
          const floor = i % 6 === 4 && SIZES[i] < 82 ? oy + r : oy - r * 0.8;
          if (s[b + 1] > floor) vy -= (s[b + 1] - floor) * 10 * dt;
        }
        const drag = Math.pow(out ? 0.55 : 0.07, dt);
        vx *= drag; vy *= drag; s[b + 2] = vx; s[b + 3] = vy; s[b] += vx * dt; s[b + 1] += vy * dt;
        s[b + 10] *= Math.pow(out ? 0.6 : 0.25, dt);
        s[b + 9] += s[b + 10] * dt + Math.sin(t * 0.7 + s[b + 6]) * 0.09 * dt;
        if (out && s[b + 1] > H + r * 1.5) kill(b);
        if (m === 0 && !out) s[b + 5] = Math.max(0, s[b + 5] - dt * 0.65);
      }
      // motes
      const mk = MOTE.kind;
      for (let q = 0; q < M; q++) {
        const c = q * KM; if (d[c + 4] <= 0) continue;
        d[c + 4] -= dt;
        if (mk === 'vortex') {
          const dx = CX - d[c], dy = H - d[c + 1], dist = Math.max(1, Math.hypot(dx, dy));
          const g = (700 + 7e5 / Math.max(dist, 60)) * (m === 2 ? pull : 0.3), nx = dx / dist, ny = dy / dist;
          d[c + 2] += (nx * g - ny * g * 0.3) * dt; d[c + 3] += (ny * g + nx * g * 0.3) * dt;
          const dr = Math.pow(0.25, dt); d[c + 2] *= dr; d[c + 3] *= dr;
          if (dist < SINK_R * 0.6) d[c + 4] = 0;
        } else if (mk === 'rise') { d[c + 3] -= 260 * dt; d[c + 2] += Math.sin((clock + q) * 4) * 40 * dt; const dr = Math.pow(0.6, dt); d[c + 2] *= dr; d[c + 3] *= dr; }
        else if (mk === 'drift') { d[c + 2] += 90 * dt; d[c + 3] += (Math.sin(clock * 3 + q) * 60 + 40) * dt; const dr = Math.pow(0.5, dt); d[c + 2] *= dr; d[c + 3] *= dr; }
        else if (mk === 'confetti') { d[c + 3] += 700 * dt; const dr = Math.pow(0.15, dt); d[c + 2] *= dr; d[c + 3] *= dr; }
        else if (mk === 'sand') { d[c + 2] += 50 * dt; d[c + 3] -= 30 * dt; const dr = Math.pow(0.4, dt); d[c + 2] *= dr; d[c + 3] *= dr; }
        else if (mk === 'float' || mk === 'puff') { d[c + 3] -= (mk === 'puff' ? 40 : 10) * dt; const dr = Math.pow(0.1, dt); d[c + 2] *= dr; d[c + 3] *= dr; }
        else { const dr = Math.pow(0.05, dt); d[c + 2] *= dr; d[c + 3] *= dr; }
        d[c] += d[c + 2] * dt; d[c + 1] += d[c + 3] * dt;
      }
      leaving = still;
      if (swallowed > 0) feed = Math.min(1, feed + swallowed * 0.16);
      feed *= Math.pow(0.08, dt);
    }

    // ---------- copy ----------
    let phrase = 0, live = false, words = [], thirdFade = 0, wipe = 1, cyc = null;
    const thirdSoft = new Tween(14), thirdFadeT = new Tween(0), wipeT = new Tween(1);
    function setPhrase() {
      const text = copy.phrases[phrase], parts = text.split(' '), total = text.length; let start = 0;
      thirdEl.textContent = ''; words = parts.map((w, i) => { const el = document.createElement('span'); el.textContent = (i ? ' ' : '') + w; thirdEl.appendChild(el); const at = (start + w.length * 0.5) / total; start += w.length + 1; return { el, at, o: -1, f: -1 }; });
    }
    function reveal(now) { setPhrase(); thirdSoft.set(0); thirdFadeT.set(1); if (reduce) wipeT.set(1); else { wipeT.set(0); wipeT.to(1, IN_MS, EASE_WIPE, now); } cyc = { k: 'hold', at: now + HOLD_MS + IN_MS }; }
    function cycle(now) {
      if (!cyc) return;
      if (now < cyc.at) return;
      if (cyc.k === 'hold') { thirdSoft.to(19, OUT_MS, outQuad, now); thirdFadeT.to(0, OUT_MS, inQuad, now); cyc = { k: 'out', at: now + OUT_MS }; }
      else if (cyc.k === 'out') { phrase = (phrase + 1) % copy.phrases.length; thirdFadeT.set(0); cyc = { k: 'gap', at: now + GAP_MS }; }
      else reveal(now);
    }
    const last = {};
    const css = (el, key, prop, v) => { if (last[key] !== v) { last[key] = v; el.style[prop] = v; } };
    const blur = (px) => (px < 0.05 ? 'none' : `blur(${px.toFixed(2)}px)`);
    const pf = hex(C.pillFrom), pt = hex(C.pillTo);
    function domStep(now, cxNow, cyNow, R) {
      const p = pS.x, sh = shown.tick(now);
      css(plusEl, 'pt', 'transform', `translate(${(cxNow - 30).toFixed(2)}px,${(cyNow - 30).toFixed(2)}px)`);
      css(plusEl, 'po', 'opacity', interp(R, R1 * 1.2, R1 * 1.7, 1, 0).toFixed(3));
      css(wmEl, 'wo', 'opacity', interp(p, 0.08, 0.62, 1, 0).toFixed(3));
      css(wmEl, 'wf', 'filter', blur(interp(p, 0.05, 0.6, 0, 13) * BLUR));
      css(hintEl, 'ho', 'opacity', interp(p, 0.06, 0.3, 1, 0).toFixed(3));
      css(hintEl, 'hf', 'filter', blur(interp(p, 0.04, 0.28, 0, 12) * BLUR));
      css(hintEl, 'ht', 'transform', `translate(${(sloshX * R * 0.04).toFixed(2)}px,${(sloshY * R * 0.04).toFixed(2)}px)`);
      css(bodyEl, 'bo', 'opacity', sh.toFixed(3));
      css(bodyEl, 'bf', 'filter', blur((1 - sh) * 14 * BLUR));
      const pillLive = !APP && sh > 0.9;
      css(pill, 'lo', 'opacity', sh.toFixed(3));
      css(pill, 'lt', 'transform', `translateY(${((1 - sh) * 10 * sy).toFixed(2)}px)`);
      css(pill, 'lb', 'backgroundColor', `rgb(${pf.map((v, k) => Math.round(v + (pt[k] - v) * sh)).join(',')})`);
      if (last.live !== pillLive) { last.live = pillLive; pill.style.pointerEvents = pillLive ? 'auto' : 'none'; pill.tabIndex = pillLive ? 0 : -1; pill.setAttribute('aria-hidden', pillLive ? 'false' : 'true'); }
      const nowLive = !APP && sh > 0.5;
      if (nowLive !== live) { live = nowLive; if (live) reveal(now); else { cyc = null; thirdFadeT.set(0); } }
      if (live) cycle(now);
      const tf = thirdFadeT.tick(now), soft = thirdSoft.tick(now), w = wipeT.tick(now);
      css(thirdEl, 'to', 'opacity', tf.toFixed(3));
      if (tf > 0.001) {
        const front = -RAMP + w * (1 + RAMP * 2);
        for (const wd of words) {
          const tt = clamp((front - wd.at) / RAMP + 0.5, 0, 1), o = tt.toFixed(3), f = blur(((1 - tt) * SOFT + soft) * BLUR);
          if (wd.o !== o) { wd.o = o; wd.el.style.opacity = o; }
          if (wd.f !== f) { wd.f = f; wd.el.style.filter = f; }
        }
      }
    }

    // ---------- gesture: Gesture.Pan with a 6 pt activation, as in the app ----------
    const gs = { active: false, sx: 0, sy: 0, samples: [], pill: false, wasActive: false };
    function vel() {
      const a = gs.samples; if (a.length < 2) return [0, 0];
      const l = a[a.length - 1]; let f = a[0];
      for (let k = a.length - 1; k >= 0; k--) { if (l[0] - a[k][0] > 90) break; f = a[k]; }
      const dt = (l[0] - f[0]) / 1000; return dt < 0.008 ? [0, 0] : [(l[1] - f[1]) / dt, (l[2] - f[2]) / dt];
    }
    function down(x, y, now) { touchOn = 1; touchX = x; touchY = y; gs.sx = x; gs.sy = y; gs.active = false; gs.wasActive = false; gs.samples = [[now, x, y]]; }
    function move(x, y, now) {
      touchX = x; touchY = y; gs.samples.push([now, x, y]); if (gs.samples.length > 24) gs.samples.shift();
      const tx = x - gs.sx, ty = y - gs.sy;
      if (!gs.active) { if (Math.abs(tx) < 6 && Math.abs(ty) < 6) return; gs.active = gs.wasActive = true; p0 = pS.x; cx0 = cxS.x; pS.stop(); cxS.stop(); }
      const v = vel(); fvx = v[0]; fvy = v[1]; windX = v[0] / 60; windY = v[1] / 60;
      if (APP) {
        pS.x = 1 - 0.32 * Math.tanh(ty / (TRAVEL * 0.32));
        cxS.x = 18 * Math.tanh(tx / 80);
        return;
      }
      const raw = p0 - ty / TRAVEL; pS.x = raw < 0 ? raw * 0.25 : raw > 1 ? 1 + (raw - 1) * 0.25 : raw;
      const lim = 150 * sx; cxS.x = lim * Math.tanh((cx0 + tx) / lim);
    }
    function up(now, still) {
      if (gs.active) {
        const v = still ? [0, 0] : vel(), vy = -v[1] / TRAVEL, target = pS.x + vy * 0.18 > 0.5 ? 1 : 0;
        pS.to(APP ? 1 : target, APP ? 0 : vy, SPRING); cxS.to(0, APP ? 0 : v[0], SPRING);
      }
      touchOn = 0; gs.active = false;
    }
    const local = (e) => { const r = root.getBoundingClientRect(); return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)]; };
    let ptr = null;
    const press = () => { pill.animate([{ scale: '1' }, { scale: '0.95' }, { scale: '1' }], { duration: 300, easing: 'ease-out' }); };
    root.addEventListener('pointerdown', (e) => {
      if (ptr !== null || (e.button && e.button > 0)) return;
      demoAbort(); tell('touch'); ptr = e.pointerId; try { root.setPointerCapture(ptr); } catch (_) { /* ignore */ }
      gs.route = e.target.closest('[data-route]')?.dataset.route;
      gs.pill = !!(e.target.closest && e.target.closest('.pill')) && shown.v > 0.9;
      if (video && video.paused) video.play().catch(() => {});
      const [x, y] = local(e); down(x, y, performance.now());
    });
    root.addEventListener('pointermove', (e) => { if (e.pointerId !== ptr) return; const [x, y] = local(e); move(x, y, performance.now()); });
    const end = (e) => {
      if (e.pointerId !== ptr) return; ptr = null;
      if (APP && e.type === 'pointerup') {
        const [x, y] = local(e), dx = x - gs.sx, dy = y - gs.sy;
        if (Math.abs(dy) >= clamp(H * 0.065, 38, 68) && Math.abs(dy) > Math.abs(dx) * 1.25)
          tell(dy < 0 ? 'camera' : 'enter');
        else if (!gs.wasActive && Math.hypot(dx, dy) < 8) {
          if (gs.route) tell(gs.route);
          else if (Math.hypot(gs.sx - CX, gs.sy - CY1) <= R1) tell('pick');
        }
      } else if (!APP && gs.pill && !gs.wasActive) { press(); tell('enter'); }
      up(performance.now(), e.type === 'pointercancel'); demo.idleAt = performance.now() + 4500;
    };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
    if (APP) root.addEventListener('lostpointercapture', end);
    pill.addEventListener('click', (e) => { if (e.detail === 0) { press(); tell('enter'); } });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); if (APP) return tell(e.key === 'ArrowUp' ? 'camera' : 'enter'); demoAbort(); demo.idleAt = performance.now() + 6000; pS.to(e.key === 'ArrowUp' ? 1 : 0, 0, SPRING); }
    });

    // ---------- the demo: the flow plays itself until someone touches it ----------
    const demo = { on: !reduce && !APP, q: [], cur: null, idleAt: 0, touching: false };
    const swish = () => [{ k: 'down', at: [0.16, 0.3] }, { k: 'wait', ms: 90 }, { k: 'move', to: [0.86, 0.23], ms: 560, ease: ioSine }, { k: 'up' }];
    const close = () => [{ k: 'down', at: [0.5, 0.475] }, { k: 'wait', ms: 160 }, { k: 'move', to: [0.47, 0.985], ms: 780, ease: inQuad, sway: -10 }, { k: 'up' }];
    const build = () => (pS.x > 0.5
      ? [{ k: 'wait', ms: 1300 }, ...swish(), { k: 'wait', ms: 2600 }, ...close(), { k: 'wait', ms: 2900 }]
      : [{ k: 'wait', ms: 1300 }, { k: 'down', at: [0.54, 0.86] }, { k: 'wait', ms: 110 }, { k: 'move', to: [0.5, 0.4], ms: 640, ease: inQuad, sway: 14 }, { k: 'up' },
        { k: 'wait', ms: 3600 }, ...swish(), { k: 'wait', ms: 3000 }, ...close(), { k: 'wait', ms: 2900 }]);
    function showFinger(on, x, y) {
      if (on) { finger.style.transform = `translate(${x - 22}px,${y - 22}px)`; }
      finger.classList.toggle('on', on);
    }
    function demoAbort() { if (demo.touching) { up(performance.now(), true); demo.touching = false; showFinger(false); } demo.q = []; demo.cur = null; }
    function demoStep(now) {
      if (!demo.on || ptr !== null || now < demo.idleAt) return;
      if (!demo.cur) { if (!demo.q.length) { if (demo.built) tell('cycle'); demo.q = build(); demo.built = true; } demo.cur = demo.q.shift(); demo.cur.t0 = now; demo.cur.from = [touchX, touchY]; }
      const st = demo.cur;
      if (st.k === 'wait') { if (now - st.t0 >= st.ms) demo.cur = null; }
      else if (st.k === 'down') { const x = st.at[0] * W, y = st.at[1] * H; down(x, y, now); demo.touching = true; showFinger(true, x, y); demo.cur = null; }
      else if (st.k === 'move') {
        const u = clamp((now - st.t0) / st.ms, 0, 1), e = st.ease(u);
        const x = st.from[0] + (st.to[0] * W - st.from[0]) * e + (st.sway || 0) * Math.sin(Math.PI * u), y = st.from[1] + (st.to[1] * H - st.from[1]) * e;
        move(x, y, now); showFinger(true, x, y); if (u >= 1) demo.cur = null;
      } else if (st.k === 'up') { up(now, false); demo.touching = false; showFinger(false); demo.cur = null; }
    }

    // ---------- render ----------
    function render(now, cxNow, cyNow, R) {
      const t = now / 1000;
      if (video && videoFresh && video.readyState >= 2) { videoFresh = false; gl.bindTexture(gl.TEXTURE_2D, tex0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video); ta0 = video.videoWidth / video.videoHeight || ta0; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, cw, ch); gl.disable(gl.BLEND);
      let P = progs.bg; gl.useProgram(P); gl.bindVertexArray(emptyVao);
      gl.uniform2f(P.u('uRes'), cw, ch); gl.uniform1f(P.u('uT'), reduce ? 0 : t % 1000); gl.uniform1f(P.u('uAsp'), W / H);
      gl.uniform1f(P.u('uGlowA'), interp(pS.x, 0.04, 0.7, 1, 0)); gl.uniform1f(P.u('uFeedA'), Math.min(0.85, feed * 0.85));
      gl.uniform1f(P.u('uTA0'), ta0); gl.uniform1f(P.u('uTA1'), ta1);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex0); gl.uniform1i(P.u('uTex0'), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex1); gl.uniform1i(P.u('uTex1'), 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      let nm = 0;
      for (let q = 0; q < M; q++) { const c = q * KM; if (d[c + 4] <= 0) continue; mts[nm * 4] = d[c]; mts[nm * 4 + 1] = d[c + 1]; mts[nm * 4 + 2] = d[c + 4] / d[c + 5]; mts[nm * 4 + 3] = d[c + 6]; nm++; }
      if (nm) {
        P = progs.mt; gl.useProgram(P); gl.bindVertexArray(mtVao); gl.bindBuffer(gl.ARRAY_BUFFER, mtBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, mts, 0, nm * 4);
        gl.uniform2f(P.u('uStage'), W, H); gl.uniform1f(P.u('uDpr'), dpr); gl.uniform4fv(P.u('uCol[0]'), moteCols); gl.uniform4fv(P.u('uDim'), moteDim);
        gl.uniform2f(P.u('uSize'), MOTE.sz[0], MOTE.sz[1]); gl.uniform1f(P.u('uRing'), MOTE.ring ? 1 : 0);
        gl.drawArrays(gl.POINTS, 0, nm);
      }
      let n = 0;
      for (let i = 0; i < N; i++) {
        const b = i * K; if (s[b + 5] <= 0) continue;
        const st = s[b + 12] || 0, h = s[b + 11] || 0, ch2 = Math.cos(h), sh2 = Math.sin(h), ax = 1 + st * 0.9, ay = 1 - st * 0.42;
        const a00 = ch2 * ch2 * ax + sh2 * sh2 * ay, a01 = ch2 * sh2 * (ax - ay), a11 = sh2 * sh2 * ax + ch2 * ch2 * ay;
        const k = Math.max(0.001, s[b + 4]) * SIZES[i], cr = Math.cos(s[b + 9]) * k, sr = Math.sin(s[b + 9]) * k;
        inst.set([a00 * cr + a01 * sr, -a00 * sr + a01 * cr, a01 * cr + a11 * sr, -a01 * sr + a11 * cr, s[b], s[b + 1], Math.min(1, s[b + 5]), cellOf[i]], n * 8); n++;
      }
      if (n) {
        P = progs.st; gl.useProgram(P); gl.bindVertexArray(stVao); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, n * 8);
        gl.uniform2f(P.u('uStage'), W, H); gl.uniform2f(P.u('uGrid'), atlasGrid[0], atlasGrid[1]);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex); gl.uniform1i(P.u('uAtlas'), 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch); gl.disable(gl.BLEND);
      P = progs.cp; gl.useProgram(P); gl.bindVertexArray(emptyVao);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneTex); gl.uniform1i(P.u('uScene'), 0);
      const nn = Math.max(1e-4, Math.hypot(dirX, dirY)), L = T.lens;
      gl.uniform2f(P.u('uStage'), W, H); gl.uniform2f(P.u('uRes'), cw, ch);
      gl.uniform2f(P.u('uC'), cxNow, cyNow); gl.uniform1f(P.u('uR'), R);
      gl.uniform1f(P.u('uAmount'), interp(R, R1, R0, 0.62, 0.42)); gl.uniform1f(P.u('uBezel'), interp(R, R1, R0, 0.42, 0.25));
      gl.uniform1f(P.u('uDisp'), interp(R, R1, R0 * L.at, L.b, L.d)); gl.uniform2f(P.u('uSlosh'), sloshX * R * 0.1, sloshY * R * 0.1);
      gl.uniform1f(P.u('uGlow'), glow); gl.uniform2f(P.u('uDv'), dirX / nn, dirY / nn);
      gl.uniform1f(P.u('uSmall'), interp(R, R1 * 1.05, R1 * 1.7, 1, 0)); gl.uniform1f(P.u('uCaus'), interp(R, 100 * sx, 190 * sx, 0, 1)); gl.uniform1f(P.u('uNight'), T.night);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // ---------- loop ----------
    let lastT = performance.now(), raf = 0, told = false;
    const nextFrame = /[?&]tick/.test(location.search) ? (f) => setTimeout(() => f(performance.now()), 16) : requestAnimationFrame;
    // không ai chạm ~12 giây: dừng vẽ (giữ khung cuối trên màn hình), chạm lại là chạy tiếp – đỡ tốn pin, nhường máy cho app
    let lastInput = performance.now(), sleeping = false;
    const wake = () => {
      lastInput = performance.now();
      if (sleeping && !document.hidden) { sleeping = false; lastT = performance.now(); raf = nextFrame(frame); if (video) video.play().catch(() => {}); }
    };
    for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(ev, wake, { capture: true, passive: true });
    function frame(now) {
      if (now - lastInput > 12000 && told && !/[?&]tick/.test(location.search)) { sleeping = true; raf = 0; if (video) video.pause(); return; }
      raf = nextFrame(frame);
      const dtRaw = Math.max(1, now - lastT) / 1000, dt = Math.min(0.05, dtRaw); lastT = now;
      demoStep(now);
      pS.step(dt); cxS.step(dt);
      screenStep(Math.min(0.1, dtRaw), now);
      const cyNow = CY0 + (CY1 - CY0) * pS.x, cxNow = CX + cxS.x, R = radiusOf(pS.x);
      fieldStep(dt, cxNow, cyNow);
      domStep(now, cxNow, cyNow, R);
      render(now, cxNow, cyNow, R);
      if (!told) { told = true; tell('ready'); }   // the first frame is on the glass
    }
    addEventListener('resize', () => { layout(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; if (video) video.pause(); }
      else if (!raf && !sleeping) { lastT = performance.now(); raf = nextFrame(frame); if (video) video.play().catch(() => {}); }
    });
    root.classList.add('ready');
    raf = nextFrame(frame);
    window.__lg = {
      get p() { return pS.x; }, get mode() { return mode; }, get alive() { let a = 0; for (let i = 0; i < N; i++) if (s[i * K + 5] > 0) a++; return a; },
      state() { return { p: pS.x, cx: cxS.x, glow, dirX, dirY, sloshX, sloshY, feed, fvx, fvy, lost: gl.isContextLost(), err: gl.getError(), nanS: s.some((v) => !isFinite(v)), nanD: d.some((v) => !isFinite(v)) }; },
      snap() {
        const now = performance.now(), cyNow = CY0 + (CY1 - CY0) * pS.x, cxNow = CX + cxS.x; render(now, cxNow, cyNow, radiusOf(pS.x));
        const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d'); g.drawImage(cvs, 0, 0);
        const wm = wmEl.firstChild; if (wm) { const r = wm.getBoundingClientRect(), rr = root.getBoundingClientRect(); g.globalAlpha = +wmEl.style.opacity || 0; g.drawImage(wm, (r.left - rr.left) * dpr, (r.top - rr.top) * dpr, r.width * dpr, r.height * dpr); }
        return c.toDataURL('image/jpeg', 0.85);
      },
      probe() { const now = performance.now(), cyNow = CY0 + (CY1 - CY0) * pS.x, cxNow = CX + cxS.x; render(now, cxNow, cyNow, radiusOf(pS.x)); const px = new Uint8Array(4), out = []; for (const [fx, fy] of [[0.5, 0.2], [0.5, 0.5], [0.5, 0.95], [0.1, 0.1]]) { gl.readPixels(Math.round(fx * cw), Math.round((1 - fy) * ch), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); out.push([...px]); } return out; },
    };
  }

  window.LiquidGlass = {
    start(id) {
      const T = window.LG_THEMES[id];
      document.title = T.name;
      mount(T).catch((e) => {
        console.error(e);
        if (window.parent !== window) try { window.parent.postMessage({ lg: 'error' }, '*'); } catch (_) { /* ignore */ }
        const r = document.getElementById('stage'); const m = document.createElement('p'); m.className = 'err'; m.textContent = 'Không chạy được màn mở đầu: ' + e.message; r.appendChild(m);
      });
    },
  };
})();
