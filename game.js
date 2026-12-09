// Snowball Dodger: Holiday Edition - a friendly snowball dodging game (a holiday spin on Dart Dodger).
// All art is drawn procedurally / from pixel arrays below; all sound is synthesized with WebAudio.
(function () {
  'use strict';

  // ---------- tuning (defaults) ----------
  const BASE_W = 640, H = 360;             // logical height stays 360; W grows on wide screens (up to 21:9)
  const MIN_ASPECT = 16 / 9, MAX_ASPECT = 21 / 9;
  let W = BASE_W;
  let HUD_PAD = 8;
  const RUN = 270;                        // seconds from 06:00 sunrise to midnight (4.5 min)
  const ROOF_Y = 290;
  let ROOF_L = 150, ROOF_R = 490;
  const GRAV = 1500, JUMP_V = 540, DJUMP_V = 470;   // jump apex ~97px (2.7x player height), air time ~0.72s
  const BASE_SPEED = 175, SPEED_STEP = 0.2, SPEED_MAX = 2;
  const DASH_V = 560, DASH_T = 0.14, DASH_CD = 0.35; // flick dash-step ~78px
  const SHIELD_DUR = 3, SHIELD_CD = 20, SHIELD_R = 28;
  const TP_COST = 100, TP_CD = 90;
  const UPG_EVERY = 500;
  const HB_W = 12, HB_H = 28;             // player hitbox (sprite is 24x36) -> lenient
  const PHASE_NAMES = ['SUNRISE', 'MIDDAY', 'TWILIGHT', 'NIGHT'];
  const PHASE_CLOCK = [6, 10, 17, 20.5, 24]; // clock hours at the phase boundaries
  const ENEMIES_PER_PHASE = [3, 4, 5, 5];

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  const rnd = (a, b) => a + Math.random() * (b - a);

  const Q = new URLSearchParams(location.search);
  const qn = (k, d) => (Q.has(k) && Q.get(k) !== '' && isFinite(+Q.get(k))) ? +Q.get(k) : d;
  // test-only flags: ?auto=1 ?score=480 ?phase=0..3 ?t=sec ?god=1 ?unlock=tp,shield,dj,speed ?super=sec ?calm=1
  const DBG = {
    auto: Q.get('auto') === '1', score: qn('score', 0), phase: qn('phase', -1), t: qn('t', -1),
    god: Q.get('god') === '1', unlock: (Q.get('unlock') || '').split(',').filter(Boolean),
    superIn: qn('super', -1), calm: Q.get('calm') === '1'
  };

  // ---------- colour helpers ----------
  const hx = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgb = (c, a) => a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  // ---------- lighting keyframes (4 phases) ----------
  const LOOKS = {
    sunrise: { top: [104, 144, 226], bot: [255, 190, 112], far: [226, 166, 140], mid: [190, 130, 122], near: [92, 68, 96], roof: [132, 104, 118],
      tint: [255, 150, 60], tintA: 0.12, lit: 0.12, stars: 0, sunA: 1, sunX: 120, sunY: 108, sun: [255, 206, 120], cloud: [255, 228, 204] },
    midday: { top: [36, 136, 255], bot: [176, 224, 255], far: [158, 182, 210], mid: [118, 138, 170], near: [84, 96, 124], roof: [146, 152, 166],
      tint: [255, 255, 255], tintA: 0, lit: 0, stars: 0, sunA: 1, sunX: 330, sunY: 48, sun: [255, 250, 222], cloud: [255, 255, 255] },
    twilight: { top: [38, 26, 92], bot: [214, 98, 142], far: [96, 62, 116], mid: [68, 46, 94], near: [46, 34, 68], roof: [74, 60, 94],
      tint: [70, 30, 120], tintA: 0.30, lit: 0.55, stars: 0.35, sunA: 0.85, sunX: 585, sunY: 262, sun: [255, 118, 80], cloud: [200, 120, 170] },
    night: { top: [4, 6, 20], bot: [24, 24, 56], far: [28, 30, 56], mid: [19, 21, 42], near: [13, 14, 30], roof: [34, 34, 54],
      tint: [6, 6, 30], tintA: 0.50, lit: 0.92, stars: 1, sunA: 0, sunX: 600, sunY: 300, sun: [255, 100, 60], cloud: [60, 60, 90] }
  };
  const STOPS = [[0, 'sunrise'], [0.18, 'sunrise'], [0.30, 'midday'], [0.45, 'midday'], [0.55, 'twilight'], [0.68, 'twilight'], [0.80, 'night'], [1.01, 'night']];
  const L = {};
  const SH = new Map();
  function computeLook(p) {
    let i = 0;
    while (i < STOPS.length - 2 && p > STOPS[i + 1][0]) i++;
    const [p0, a] = STOPS[i], [p1, b] = STOPS[i + 1];
    const t = smooth(clamp((p - p0) / (p1 - p0), 0, 1));
    const A = LOOKS[a], B = LOOKS[b];
    for (const k in A) L[k] = Array.isArray(A[k]) ? mixc(A[k], B[k], t) : lerp(A[k], B[k], t);
    L.moonA = clamp((p - 0.62) / 0.15, 0, 1);
    // LOOKS sunX is authored for 640-wide; slide mid / right suns when the world is wider
    if (W !== 640 && L.sunX != null) {
      if (L.sunX > 500) L.sunX += (W - 640);
      else if (L.sunX > 200) L.sunX += (W - 640) / 2;
    }
    SH.clear();
  }
  function sh(h) { // a base colour, shaded by the current ambient light
    let v = SH.get(h);
    if (!v) { v = rgb(mixc(hx(h), L.tint, L.tintA)); SH.set(h, v); }
    return v;
  }

  // ---------- pixel art ----------
  function spr(rows, pal) {
    const w = Math.max(...rows.map(r => r.length)), c = document.createElement('canvas');
    c.width = w; c.height = rows.length;
    const x = c.getContext('2d');
    rows.forEach((r, y) => { for (let i = 0; i < r.length; i++) { const p = pal[r[i]]; if (p) { x.fillStyle = p; x.fillRect(i, y, 1, 1); } } });
    return c;
  }
  const PPAL = { K: '#1b1626', S: '#f1c19b', s: '#d39a74', W: '#f6f8ff', C: '#d42a2a', c: '#9c1a1a', J: '#d42a2a', j: '#9c1a1a', P: '#b3202a', B: '#2a2530', Y: '#ffd23a' };
  // Santa: floppy red hat with a white pom, white beard, red coat, black belt and boots
  const UP = [
    '.......KWWK.',
    '....KKKCCWK.',
    '..KCCCCCCCK.',
    '..KWWWWWWWK.',
    '..KWSSSSSWK.',
    '..KWSKSKSWK.',
    '..KWWWWWWWK.',
    '...KWWWWWK..'];
  const ARMS = [
    '..KJJJJJJK..',
    '.KJJjJJjJJK.',
    '.KJKJJJJKJK.',
    '.KWKjjjjKWK.'];
  const BELT = '..KBBYYBBK..';
  const PL = {
    stand: spr([...UP, ...ARMS,
      BELT, '...KPPPPK...', '...KPKKPK...', '...KPK.KPK..', '..KBBK.KBBK.', '..KKKK.KKKK.'], PPAL),
    run1: spr([...UP, ...ARMS,
      BELT, '..KPPPPPPK..', '.KPPK..KPPK.', '.KPK....KPK.', 'KBBK....KBBK', 'KKKK....KKKK'], PPAL),
    run2: spr([...UP, ...ARMS,
      BELT, '...KPPPPK...', '...KPPPK....', '...KPKPK....', '...KBBKBBK..', '...KKKKKKK..'], PPAL),
    jump: spr([...UP,
      'KWKJJJJJJKWK', 'KJKJJjJJJKJK', '.KJJJJJJJJK.', '..KBBYYBBK..',
      '..KPPPPPPK..', '..KPPKKPPK..', '.KPPK..KPPK.', '.KBBK..KBBK.', '.KKKK..KKKK.', '............'], PPAL),
    hit: spr([
      '............', '.......KWWK.', '..KKKKKCCWK.', '.KCCCCCCCCK.', '.KWWWWWWWK..', '.KWSKSSKWK..', '.KWWWWWWWK..', '..KWWWWWK...',
      'KWKJJJJJJKWK', 'KJKJJJJJJKJK', '.KJJJJJJJJK.', '..KBBYYBBK..', '..KPPPPPPK..', '.KPPK..KPPK.', 'KPPK....KPPK', 'KBBK....KBBK', 'KKKK....KKKK', '............'], PPAL)
  };

  // ---------- mountains (seeded, rebuilt when the width changes) ----------
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const SKY = { far: null, mid: null, trees: [], stars: [], clouds: [] };
  const FLAKES = [];
  let SNOW = 0.1;                         // how deep the snow is right now, 0..1 (grows through the day)
  let SNOWC = 'rgb(250,252,255)', SNOWSH = 'rgb(205,218,238)';
  function makeRidge(r, x0, x1, topMin, topMax, spanMin, spanMax, jag) {
    const peaks = []; let x = x0 - 40;
    while (x < x1 + 60) { peaks.push({ x, y: topMin + r() * (topMax - topMin) }); x += spanMin + r() * (spanMax - spanMin); }
    const raw = [];
    for (let i = 0; i < peaks.length; i++) {
      raw.push([peaks[i].x, peaks[i].y]);
      if (i < peaks.length - 1) { const b = peaks[i + 1]; raw.push([(peaks[i].x + b.x) / 2 + (r() - 0.5) * 10, Math.max(peaks[i].y, b.y) + 14 + r() * 26]); }
    }
    const pts = [];
    for (let i = 0; i < raw.length - 1; i++) {
      const [ax, ay] = raw[i], [bx, by] = raw[i + 1], n = Math.max(1, Math.round((bx - ax) / 9));
      for (let j = 0; j < n; j++) { const t = j / n; pts.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t + (j ? (r() - 0.5) * jag : 0), k: 0.65 + r() * 0.7 }); }
    }
    const last = raw[raw.length - 1]; pts.push({ x: last[0], y: last[1], k: 1 });
    let top = 1e9, bot = -1e9;
    for (const p of pts) { top = Math.min(top, p.y); bot = Math.max(bot, p.y); }
    return { pts, top, bot };
  }
  function genSkyline() {
    SKY.stars.length = 0; SKY.clouds.length = 0; SKY.trees.length = 0;
    const r = mulberry32(90210), x0 = -260, x1 = W + 260;
    SKY.far = makeRidge(r, x0, x1, 78, 150, 70, 120, 8);
    SKY.mid = makeRidge(r, x0, x1, 150, 215, 50, 90, 6);
    for (let x = x0; x < x1; x += 12 + r() * 16) SKY.trees.push({ x, h: 20 + r() * 26, y: 268 + r() * 34 });
    for (let i = 0; i < 90; i++) SKY.stars.push({ x: r() * W, y: r() * 200, s: r() < 0.15 ? 2 : 1, tw: 1 + r() * 3, ph: r() * 6 });
    for (let i = 0; i < 7; i++) SKY.clouds.push({ x: r() * W, y: 24 + r() * 120, w: 60 + r() * 80, v: 3 + r() * 6 });
  }
  genSkyline();
  function initFlakes() {
    const r = mulberry32(777);
    FLAKES.length = 0;
    const lo = typeof OX === 'number' ? -OX : 0, span = W + (typeof OX === 'number' ? OX * 2 : 0), top = typeof OY === 'number' ? -OY : 0;
    for (let i = 0; i < 160; i++) FLAKES.push({ x: lo + r() * span, y: top + r() * (H + (typeof OY === 'number' ? OY * 2 : 0)), z: r(), ph: r() * 6.28 });
  }
  // near cliffs: the player's ledge plus neighbouring crags at different heights
  const NEAR = [
    { x: 0, w: 82, top: 120, col: '#5b4a6e', trim: '#7d6a92' },      // left tall crag
    { x: 86, w: 52, top: 236, col: '#6e4a4a', trim: '#93685f' },     // left short crag
    { x: ROOF_L - 8, w: ROOF_R - ROOF_L + 16, top: ROOF_Y, col: '#4f5a74', trim: '#76839f', player: true },
    { x: 502, w: 52, top: 226, col: '#4e6a5a', trim: '#6f927e' },    // right short crag
    { x: 558, w: 82, top: 104, col: '#6a5a44', trim: '#8f7c5e' }     // right tall crag
  ];
  function layoutWorld(prevW) {
    ROOF_L = 150;
    ROOF_R = W - 150;
    const extra = W - BASE_W;
    NEAR[0].x = 0; NEAR[0].w = 82;
    NEAR[1].x = 86; NEAR[1].w = 52;
    NEAR[2].x = ROOF_L - 8; NEAR[2].w = ROOF_R - ROOF_L + 16;
    NEAR[3].x = 502 + extra; NEAR[3].w = 52;
    NEAR[4].x = 558 + extra; NEAR[4].w = 82;
    if (typeof genSkyline === 'function') genSkyline();
    initFlakes();
    const places = [
      { x: 40, y: 120 },
      { x: W - 112, y: 226 },
      { x: W - 48, y: 104 },
      { x: 112, y: 236 },
      { x: 205 + extra / 2, y: 84 }
    ];
    if (typeof E !== 'undefined') {
      for (const e of E) {
        const p = places[e.i];
        if (!p) continue;
        const dx = p.x - e.bx, dy = p.y - e.by;
        e.bx = p.x; e.by = p.y; e.x += dx; e.y += dy;
      }
    }
    if (typeof P !== 'undefined') {
      if (typeof prevW === 'number' && prevW > 0 && prevW !== W) P.x += (W - prevW) / 2;
      P.x = clamp(P.x, ROOF_L + 10, ROOF_R - 10);
    }
  }

  // ---------- canvas / scaling ----------
  const cvs = document.getElementById('screen');
  const ctx = cvs.getContext('2d');
  const fitEl = document.getElementById('fit');
  let KX = 1, KY = 1, OX = 0, OY = 0;
  function fillView() { ctx.fillRect(-OX, -OY, W + OX * 2, H + OY * 2); }
  function groundY() { return H + OY; }

  function readSafeCss() {
    if (!readSafeCss.el) {
      const d = document.createElement('div');
      d.setAttribute('aria-hidden', 'true');
      d.style.cssText = 'position:fixed;inset:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);pointer-events:none;visibility:hidden;';
      document.body.appendChild(d);
      readSafeCss.el = d;
    }
    const s = getComputedStyle(readSafeCss.el);
    return {
      top: parseFloat(s.paddingTop) || 0,
      right: parseFloat(s.paddingRight) || 0,
      bottom: parseFloat(s.paddingBottom) || 0,
      left: parseFloat(s.paddingLeft) || 0
    };
  }
  function viewSize() {
    const vv = window.visualViewport;
    if (vv && vv.width > 1 && vv.height > 1) {
      return { aw: vv.width, ah: vv.height, x: vv.offsetLeft || 0, y: vv.offsetTop || 0 };
    }
    return { aw: window.innerWidth, ah: window.innerHeight, x: 0, y: 0 };
  }
  function syncChrome(vx, vy, aw, ah) {
    for (const id of ['stage', 'ui', 'rotate']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.style.top = vy + 'px';
      el.style.left = vx + 'px';
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.width = aw + 'px';
      el.style.height = ah + 'px';
    }
  }
  function resize() {
    const view = viewSize();
    const aw = Math.max(1, view.aw), ah = Math.max(1, view.ah);
    syncChrome(view.x, view.y, aw, ah);
    const prevW = W;
    const aspect = aw / ah;
    if (aspect > MIN_ASPECT) W = Math.round(H * Math.min(aspect, MAX_ASPECT));
    else W = BASE_W;
    W = Math.max(BASE_W, W);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const s = Math.max(0.05, Math.min(aw / W, ah / H));
    cvs.style.width = aw + 'px'; cvs.style.height = ah + 'px';
    cvs.width = Math.max(1, Math.round(aw * dpr)); cvs.height = Math.max(1, Math.round(ah * dpr));
    KX = s * dpr; KY = s * dpr;
    OX = (aw / s - W) / 2; OY = (ah / s - H) / 2;
    const safe = readSafeCss();
    HUD_PAD = Math.max(8, Math.ceil(Math.max(safe.left, safe.right) / s));
    // When the pause button sits on the HUD row (wide phones, little/no top letterbox),
    // inset both side panels equally so the name box clears pause and the row stays symmetric.
    const pauseReserve = Math.max(safe.left, safe.right) + 10 + 46 + 8;
    const hudTopCss = OY * s + 8 * s;
    const pauseBottomCss = safe.top + 10 + 46;
    if (pauseBottomCss > hudTopCss - 4) {
      HUD_PAD = Math.max(HUD_PAD, Math.ceil(pauseReserve / s - OX));
    }
    layoutWorld(prevW);
    checkOrient();
  }
  const FINE = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  if (FINE) document.body.classList.add('desk');

  // ---------- audio (WebAudio synth) ----------
  let AC = null, master = null, noiseBuf = null;
  function initAudio() {
    try {
      if (!AC) {
        const A = window.AudioContext || window.webkitAudioContext;
        if (!A) return;
        AC = new A();
        master = AC.createGain(); master.gain.value = 0.25; master.connect(AC.destination);
        noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (AC.state !== 'running') AC.resume();
      // iOS: play a 1-sample silent buffer inside the gesture to fully unlock output
      const b = AC.createBuffer(1, 1, 22050), s = AC.createBufferSource();
      s.buffer = b; s.connect(AC.destination); s.start(0);
    } catch (e) { /* audio unavailable */ }
  }
  // iOS 17+: treat as media playback so the Silent switch doesn't mute the game
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* ignore */ }
  // iOS only grants audio on touchend/pointerup/click/keydown, not touchstart/pointerdown
  ['touchend', 'pointerup', 'click', 'keydown'].forEach(t => document.addEventListener(t, () => {
    if (!AC || AC.state !== 'running') initAudio();
  }, { capture: true, passive: true }));
  const live = () => AC && AC.state === 'running';
  function osc(type, f0, f1, d, v, t0, attack) {
    if (!live()) return;
    const t = AC.currentTime + (t0 || 0), o = AC.createOscillator(), gn = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + d);
    if (attack) { gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(v, t + attack); }
    else gn.gain.setValueAtTime(v, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(gn); gn.connect(master); o.start(t); o.stop(t + d + 0.05);
  }
  function hiss(d, v, type, f0, f1, t0, q) {
    if (!live()) return;
    const t = AC.currentTime + (t0 || 0), s = AC.createBufferSource(), f = AC.createBiquadFilter(), gn = AC.createGain();
    s.buffer = noiseBuf; f.type = type; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + d);
    gn.gain.setValueAtTime(v, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(f); f.connect(gn); gn.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + d + 0.05);
  }
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  function arp(notes, step, type, v, t0) { notes.forEach((n, i) => osc(type, hz(n), 0, step * 1.6, v, (t0 || 0) + i * step, 0.005)); }
  const SFX = {
    fire() { hiss(0.09, 0.32, 'bandpass', 1600, 500, 0, 2); osc('triangle', 210, 90, 0.07, 0.18); },
    superFire() { hiss(0.35, 0.5, 'lowpass', 1400, 200, 0, 1); osc('sine', 150, 38, 0.38, 0.5); },
    warn() { osc('sawtooth', 170, 1150, 1.0, 0.12, 0, 0.05); osc('square', 85, 575, 1.0, 0.06, 0, 0.05); },
    dodge() { osc('sine', 1700, 2100, 0.04, 0.05); },
    dodgeBig() { arp([84, 88, 91], 0.045, 'triangle', 0.16); },
    jump() { osc('sine', 300, 720, 0.13, 0.22); osc('triangle', 150, 360, 0.13, 0.12); },
    djump() { osc('sine', 520, 1150, 0.14, 0.2); hiss(0.1, 0.12, 'highpass', 3000, 6000); },
    land() { hiss(0.06, 0.18, 'lowpass', 500, 120); },
    dash() { hiss(0.14, 0.25, 'bandpass', 900, 3500, 0, 1.5); },
    shieldOn() { osc('sine', 330, 990, 0.35, 0.22); osc('triangle', 495, 1485, 0.35, 0.1); },
    shieldOff() { osc('sine', 880, 260, 0.25, 0.15); },
    block() { osc('triangle', 1900, 900, 0.07, 0.18); hiss(0.05, 0.15, 'highpass', 4000); },
    teleport() { for (let i = 0; i < 8; i++) osc('sine', 600 + i * 180, 0, 0.09, 0.12, i * 0.025, 0.004); hiss(0.3, 0.12, 'bandpass', 6000, 1500, 0, 4); },
    deny() { osc('square', 160, 120, 0.12, 0.12); osc('square', 160, 120, 0.12, 0.12, 0.14); },
    upgrade() { arp([67, 71, 74, 79, 83], 0.07, 'triangle', 0.22); },
    pick() { arp([79, 83, 86], 0.03, 'square', 0.1); osc('sine', hz(55), 0, 0.5, 0.25); },
    phase() { osc('sine', 988, 0, 1.1, 0.16, 0, 0.01); osc('sine', 1482, 0, 0.9, 0.08, 0.02, 0.01); osc('sine', 659, 0, 1.3, 0.1, 0.12, 0.01); },
    hit() { hiss(0.35, 0.55, 'lowpass', 2500, 200); osc('square', 360, 55, 0.4, 0.2); },
    over() { [64, 62, 58, 55].forEach((n, i) => osc('triangle', hz(n), hz(n) * 0.97, 0.3, 0.25, i * 0.2, 0.01)); osc('sine', hz(31), 0, 1.2, 0.3, 0.6); },
    win() { arp([60, 64, 67, 72, 67, 72, 76, 79, 84], 0.09, 'triangle', 0.22); arp([48, 55, 60], 0.27, 'sine', 0.25); },
    start() { arp([72, 76, 79, 84], 0.05, 'square', 0.1); }
  };

  // ---------- state ----------
  const HI_KEY = 'rooftopHolidayBest';
  function loadHi() { try { return parseInt(localStorage.getItem(HI_KEY) || '0', 10) || 0; } catch (e) { return 0; } }
  function saveHi() { try { localStorage.setItem(HI_KEY, String(G.hi)); } catch (e) { /* ignore */ } }
  const G = {
    state: 'title', paused: false, pauseWhy: '', t: 0, phase: 0, score: 0, hi: loadHi(), newBest: false, nextUp: UPG_EVERY,
    up: { dj: 0, speed: 0, shield: 0, tp: 0 }, cards: [], sel: 0, menuT: 0,
    fireT: 2, superT: 15, shieldT: 0, shieldCd: 0, tpCd: 0, endT: 0, deathT: 0, bannerT: 0, banner: '',
    dodged: 0, superDodged: 0, hintT: 0, upPending: false, frame: 0, grace: 0
  };
  const P = { x: 320, y: ROOF_Y, vx: 0, vy: 0, ground: true, air: 0, face: 1, anim: 0, dashT: 0, dashDir: 1, dashCd: 0, inv: 0, tpFx: 0 };
  const B = [];   // bullets
  const FX = [];  // particles
  const FL = [];  // floating texts
  // enemy placement: 3 at sunrise, 4 from midday, 5 from twilight; both sides, different heights
  const SLOTS = [
    { type: 'grinch', x: 40, y: 120, face: 1 },       // left tall crag
    { type: 'yeti', x: 528, y: 226, face: -1 },       // right short crag
    { type: 'krampus', x: 592, y: 104, face: -1 },    // right tall crag
    { type: 'yeti', x: 112, y: 236, face: 1 },        // left short crag (from midday)
    { type: 'sleigh', x: 205, y: 84, face: 1 }        // the Grinch flying a sleigh, upper left (from twilight)
  ];
  const E = SLOTS.map((s, i) => ({ i, ...s, bx: s.x, by: s.y, active: false, inT: 0, ang: s.face > 0 ? 0.4 : Math.PI - 0.4, recoil: 0, warn: 0, cd: 0, bob: Math.random() * 6 }));

  const UPGRADES = {
    dj: { name: 'DOUBLE JUMP', max: 1, desc: ['Jump again', 'in mid-air'] },
    speed: { name: 'SPEED BOOST', max: SPEED_MAX, desc: ['+20% run speed', 'stacks x2'] },
    shield: { name: 'SNOW SHIELD', max: 1, desc: ['Bubble blocks snowballs', '3s, S key / button, 20s cd'] },
    tp: { name: 'TELEPORT', max: 1, desc: ['Blink to safest spot', '-100 pts, 90s cd'] }
  };

  function progress() { return clamp(G.t / RUN, 0, 1); }
  function phaseOf(t) { return Math.min(3, Math.floor(clamp(t / RUN, 0, 0.9999) * 4)); }
  function clockStr(t) {
    const p = clamp(t / RUN, 0, 1), ph = Math.min(3, Math.floor(p * 4)), f = p * 4 - ph;
    const h = p >= 1 ? 24 : lerp(PHASE_CLOCK[ph], PHASE_CLOCK[ph + 1], f);
    const mins = Math.floor(h * 60 / 5) * 5, hh = Math.floor(mins / 60) % 24, mm = mins % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }
  const bulletSpeed = p => 130 + 350 * Math.pow(p, 1.5);           // 130 px/s at sunrise -> 480 px/s at midnight
  const fireGap = p => lerp(1.7, 0.3, Math.pow(p, 1.2));             // seconds between shots (all enemies combined)
  const superGap = p => lerp(16, 8, p) + rnd(0, 3);                   // seconds between super bullets
  const playerSpeed = () => BASE_SPEED * (1 + SPEED_STEP * G.up.speed);

  function newGame() {
    Object.assign(G, {
      state: 'play', paused: false, t: 0, phase: 0, score: DBG.score, newBest: false, nextUp: (Math.floor(DBG.score / UPG_EVERY) + 1) * UPG_EVERY,
      up: { dj: 0, speed: 0, shield: 0, tp: 0 }, cards: [], fireT: 1.6, superT: DBG.superIn >= 0 ? DBG.superIn : 15,
      shieldT: 0, shieldCd: 0, tpCd: 0, endT: 0, deathT: 0, bannerT: 2.4, dodged: 0, superDodged: 0, hintT: 14, upPending: false, grace: 0
    });
    for (const u of DBG.unlock) if (G.up[u] !== undefined) G.up[u] = Math.min(UPGRADES[u].max, G.up[u] + 1);
    if (DBG.phase >= 0) G.t = clamp(DBG.phase, 0, 3) * RUN / 4 + 3;
    if (DBG.t >= 0) G.t = DBG.t;
    G.phase = phaseOf(G.t); G.banner = PHASE_NAMES[G.phase];
    Object.assign(P, { x: W / 2, y: ROOF_Y, vx: 0, vy: 0, ground: true, air: 0, face: 1, anim: 0, dashT: 0, dashCd: 0, inv: 0, tpFx: 0 });
    B.length = 0; FX.length = 0; FL.length = 0;
    for (const e of E) { e.active = false; e.inT = 0; e.warn = 0; e.cd = 0; e.recoil = 0; }
    activateEnemies(true);
    computeLook(progress());
    jumpQ = 0; clearMove(); SFX.start();
  }
  function activateEnemies(instant) {
    const n = ENEMIES_PER_PHASE[G.phase];
    E.forEach((e, i) => { if (i < n && !e.active) { e.active = true; e.inT = instant ? 1 : 0; e.cd = 1; } });
  }
  function endGame(won) {
    G.state = won ? 'win' : 'over'; G.endT = 0; G.paused = false;
    if (G.score > G.hi) { G.hi = G.score; G.newBest = true; }
    saveHi();
    if (won) SFX.win(); else SFX.over();
    if (window.DartDodgerBoard) window.DartDodgerBoard.onGameEnd(G);
  }
  function addScore(n, x, y, col) {
    G.score = Math.max(0, G.score + n);
    FL.push({ x, y, t: 0, txt: (n > 0 ? '+' : '') + n, col: col || (n > 0 ? '#ffe45c' : '#ff6b6b') });
    if (n > 0 && G.score >= G.nextUp) {
      while (G.score >= G.nextUp) G.nextUp += UPG_EVERY;
      G.upPending = true;
    }
  }
  function available() { return Object.keys(UPGRADES).filter(k => G.up[k] < UPGRADES[k].max); }
  function openUpgrade() {
    const av = available();
    if (!av.length) return;
    for (let i = av.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = av[i]; av[i] = av[j]; av[j] = t; }
    G.cards = av.slice(0, 3); G.sel = 0; G.menuT = 0; G.state = 'upgrade';
    clearMove(); SFX.upgrade();
  }
  function pickUpgrade(i) {
    if (G.state !== 'upgrade' || G.paused || G.menuT < 0.35 || i < 0 || i >= G.cards.length) return;
    const k = G.cards[i];
    G.up[k] = Math.min(UPGRADES[k].max, G.up[k] + 1);
    G.state = 'play'; G.grace = 0.5; SFX.pick();
    FL.push({ x: P.x, y: P.y - 50, t: 0, txt: UPGRADES[k].name + '!', col: '#9fe8ff' });
    clearMove();
  }

  // ---------- abilities ----------
  function useShield() {
    if (G.state !== 'play' || G.paused) return;
    if (!G.up.shield || G.shieldCd > 0 || G.shieldT > 0) { SFX.deny(); return; }
    G.shieldT = SHIELD_DUR; G.shieldCd = SHIELD_CD; SFX.shieldOn();
  }
  function safestX() {
    // score each roof spot by how close incoming darts will pass in the next 1.2s (sooner and super = worse)
    let best = P.x, bestD = 1e9;
    const cy = ROOF_Y - 16;
    for (let x = ROOF_L + 16; x <= ROOF_R - 16; x += 6) {
      let d = 0;
      for (const b of B) {
        if (b.state !== 'fly') continue;
        for (let t = 0; t <= 1.2; t += 0.05) {
          const dist = Math.hypot(b.x + b.vx * t - x, b.y + b.vy * t - cy);
          if (dist < 70) d += (b.super ? 3 : 1) * Math.pow(1 - dist / 70, 2) * (1.4 - t);
        }
      }
      for (const e of E) if (e.active && e.warn > 0) d += 0.6 * Math.max(0, 1 - Math.abs(e.x - x) / 400);
      d += 0.4 * Math.max(0, 1 - Math.min(x - ROOF_L, ROOF_R - x) / 50); // avoid hugging the parapet
      d -= 0.002 * Math.min(120, Math.abs(x - P.x));                       // mild preference to actually move
      if (d < bestD) { bestD = d; best = x; }
    }
    return best;
  }
  function useTeleport() {
    if (G.state !== 'play' || G.paused) return false;
    if (!G.up.tp || G.tpCd > 0 || G.score < TP_COST) { SFX.deny(); return false; }
    const nx = safestX();
    sparkle(P.x, P.y - 18);
    addScore(-TP_COST, P.x, P.y - 44);
    P.x = nx; P.y = ROOF_Y; P.vy = 0; P.vx = 0; P.ground = true; P.air = 0; P.inv = 0.35; P.tpFx = 0.4;
    sparkle(P.x, P.y - 18);
    G.tpCd = TP_CD; SFX.teleport();
    return true;
  }
  function jumpPress() { jumpQ = 0.12; }
  function dash(dir) {
    if (G.state !== 'play' || G.paused || P.dashCd > 0) return;
    P.dashT = DASH_T; P.dashDir = dir; P.dashCd = DASH_CD; P.face = dir; SFX.dash();
    for (let i = 0; i < 6; i++) FX.push({ x: P.x, y: P.y - rnd(4, 30), vx: -dir * rnd(40, 120), vy: rnd(-20, 20), life: 0.3, max: 0.3, col: '#ffffff', s: 2, g: 0 });
  }

  // ---------- input ----------
  const keys = { left: false, right: false };
  const ptrs = new Map(); // pointerId -> {sx, sy, st, x, mode, dir, ax, btn}
  let jumpQ = 0;
  const DRAG_PX = 14, FLICK_MS = 230, FLICK_PX = 30, TAP_MS = 350;
  function moveDir() {
    let d = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (!d) { let latest = null; for (const p of ptrs.values()) if (p.mode === 'drag' && (!latest || p.st > latest.st)) latest = p; if (latest) d = latest.dir; }
    return d;
  }
  function clearMove() { ptrs.clear(); keys.left = keys.right = false; }
  const BTN = { tp: document.getElementById('bT'), shield: document.getElementById('bS'), pause: document.getElementById('bP') };
  const BTN_TXT = { tp: document.getElementById('bTs'), shield: document.getElementById('bSs') };
  function hitBtn(x, y) {
    for (const k in BTN) {
      const el = BTN[k];
      if (el.classList.contains('hide')) continue;
      const r = el.getBoundingClientRect(), pad = 8;
      if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) return k;
    }
    return null;
  }
  function toLogical(cx, cy) {
    const r = cvs.getBoundingClientRect();
    return [(cx - r.left) / r.width * (W + OX * 2) - OX, (cy - r.top) / r.height * (H + OY * 2) - OY];
  }
  function pauseGame(why) {
    if ((G.state === 'play' || G.state === 'dying' || G.state === 'upgrade') && !G.paused) { G.paused = true; G.pauseWhy = why || ''; clearMove(); saveHi(); }
  }
  function togglePause() { if (G.paused) { if (!rotateOn) G.paused = false; } else pauseGame('button'); }
  function confirmAction(lx, ly) {
    // tap / Enter on menus. Returns true if the input was consumed.
    if (window.DartDodgerBoard && window.DartDodgerBoard.consumeTap()) return true;
    if (rotateOn) return true;
    if (G.paused) { G.paused = false; return true; }
    if (G.state === 'title') { newGame(); return true; }
    if ((G.state === 'over' || G.state === 'win') && window.DartDodgerBoard && window.DartDodgerBoard.isOpen()) return true;
    if ((G.state === 'over' || G.state === 'win') && G.endT > 0.9) { newGame(); return true; }
    if (G.state === 'over' || G.state === 'win' || G.state === 'dying') return true;
    if (G.state === 'upgrade') {
      if (lx === undefined) pickUpgrade(G.sel);
      else { const i = cardAt(lx, ly); if (i >= 0) pickUpgrade(i); }
      return true;
    }
    return false;
  }
  const ui = document.getElementById('ui');
  ui.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { ui.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const btn = hitBtn(e.clientX, e.clientY);
    if (btn === 'pause') { if (G.state === 'play' || G.state === 'dying' || G.state === 'upgrade') togglePause(); return; }
    if (btn === 'tp' && G.state === 'play' && !G.paused) { useTeleport(); BTN.tp.classList.add('on'); }
    if (btn === 'shield' && G.state === 'play' && !G.paused) { useShield(); BTN.shield.classList.add('on'); }
    ptrs.set(e.pointerId, { sx: e.clientX, sy: e.clientY, st: performance.now(), x: e.clientX, mode: btn ? 'btn' : 'pending', dir: 0, ax: e.clientX, btn });
  }, { passive: false });
  ui.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    p.x = e.clientX;
    if (p.mode === 'pending') {
      const dx = e.clientX - p.sx, dy = e.clientY - p.sy;
      if (Math.abs(dx) >= DRAG_PX && Math.abs(dx) >= Math.abs(dy) * 0.8) { p.mode = 'drag'; p.dir = dx > 0 ? 1 : -1; p.ax = e.clientX; }
      else if (dy <= -28 && Math.abs(dy) > Math.abs(dx) && G.state === 'play' && !G.paused) { p.mode = 'swipe'; jumpPress(); }
    } else if (p.mode === 'drag') {
      // direction follows the finger: reversing by DRAG_PX from the furthest point flips it
      if (p.dir > 0) { if (e.clientX > p.ax) p.ax = e.clientX; else if (e.clientX < p.ax - DRAG_PX) { p.dir = -1; p.ax = e.clientX; } }
      else { if (e.clientX < p.ax) p.ax = e.clientX; else if (e.clientX > p.ax + DRAG_PX) { p.dir = 1; p.ax = e.clientX; } }
    }
  }, { passive: false });
  function endPtr(e, cancelled) {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    ptrs.delete(e.pointerId);
    if (p.btn) { if (BTN[p.btn]) BTN[p.btn].classList.remove('on'); return; }
    if (cancelled) return;
    const dt = performance.now() - p.st, dx = e.clientX - p.sx;
    if (p.mode === 'pending') {
      const [lx, ly] = toLogical(e.clientX, e.clientY);
      if (!confirmAction(lx, ly) && G.state === 'play' && dt < TAP_MS) jumpPress();
    } else if (p.mode === 'drag' && dt < FLICK_MS && Math.abs(dx) >= FLICK_PX && G.state === 'play') dash(dx > 0 ? 1 : -1);
  }
  ui.addEventListener('pointerup', e => endPtr(e, false));
  ui.addEventListener('pointercancel', e => endPtr(e, true));
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(t => document.addEventListener(t, e => { if (window.DartDodgerBoard && window.DartDodgerBoard.eventInBoard(e)) return; if (e.cancelable) e.preventDefault(); }, { passive: false }));
  ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));

  window.addEventListener('keydown', e => {
    const c = e.code;
    if (c === 'KeyP' || c === 'Escape') { if (!e.repeat) togglePause(); e.preventDefault(); return; }
    if (G.state === 'upgrade' && !G.paused) {
      if (c === 'Digit1' || c === 'Numpad1') pickUpgrade(0);
      else if (c === 'Digit2' || c === 'Numpad2') pickUpgrade(1);
      else if (c === 'Digit3' || c === 'Numpad3') pickUpgrade(2);
      else if (c === 'ArrowLeft' || c === 'KeyA') G.sel = (G.sel + G.cards.length - 1) % G.cards.length;
      else if (c === 'ArrowRight' || c === 'KeyD') G.sel = (G.sel + 1) % G.cards.length;
      else if ((c === 'Enter' || c === 'Space') && !e.repeat) pickUpgrade(G.sel);
      e.preventDefault(); return;
    }
    const isJump = c === 'Space' || c === 'KeyW' || c === 'ArrowUp';
    if (c === 'Enter' || (isJump && (G.state !== 'play' || G.paused))) { if (!e.repeat) confirmAction(); e.preventDefault(); return; }
    if (c === 'ArrowLeft' || c === 'KeyA') { keys.left = true; e.preventDefault(); return; }
    if (c === 'ArrowRight' || c === 'KeyD') { keys.right = true; e.preventDefault(); return; }
    if (e.repeat) { if (isJump || c === 'KeyT' || c === 'KeyS' || c === 'ArrowDown') e.preventDefault(); return; }
    if (isJump) { jumpPress(); e.preventDefault(); }
    else if (c === 'KeyT') { useTeleport(); e.preventDefault(); }
    else if (c === 'KeyS' || c === 'ArrowDown') { useShield(); e.preventDefault(); }
    else if (c === 'ShiftLeft' || c === 'ShiftRight') dash(moveDir() || P.face);
  });
  window.addEventListener('keyup', e => {
    const c = e.code;
    if (c === 'ArrowLeft' || c === 'KeyA') keys.left = false;
    if (c === 'ArrowRight' || c === 'KeyD') keys.right = false;
    if ((c === 'Space' || c === 'KeyW' || c === 'ArrowUp') && P.vy < -200) P.vy *= 0.55; // short hop
  });
  window.addEventListener('blur', () => { clearMove(); pauseGame('blur'); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearMove(); pauseGame('hidden'); if (AC) AC.suspend(); }
    else if (AC) AC.resume();
  });
  window.addEventListener('pagehide', () => { pauseGame('hidden'); saveHi(); });

  const rotEl = document.getElementById('rotate');
  let rotateOn = false;
  function checkOrient() {
    const view = viewSize();
    const portrait = view.ah > view.aw;
    if (portrait !== rotateOn) {
      rotateOn = portrait;
      rotEl.style.display = portrait ? 'flex' : 'none';
      if (portrait) { clearMove(); pauseGame('rotate'); }
    }
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 120));
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resize);
    window.visualViewport.addEventListener('scroll', resize);
  }

  // ---------- simulation ----------
  const DT = 1 / 60;
  function enemyPivot(e) {
    if (e.type === 'grinch') return [e.x + e.face * 17, e.y - 17];
    if (e.type === 'yeti') return [e.x + e.face * 21, e.y - 28];
    if (e.type === 'krampus') return [e.x + e.face * 20, e.y - 30];
    return [e.x + e.face * 16, e.y - 2];
  }
  function fireFrom(e, isSuper) {
    const p = progress();
    const spd = isSuper ? bulletSpeed(p) * 0.78 : bulletSpeed(p);
    const [px, py] = enemyPivot(e);
    const ty = P.y - HB_H / 2 - 2;
    const tt = Math.hypot(P.x - px, ty - py) / spd;
    const lead = isSuper ? 0.5 : 0.6;                    // partial lead on the player's current velocity
    const tx = clamp(P.x + P.vx * tt * lead, ROOF_L - 20, ROOF_R + 20);
    const a = Math.atan2(ty - py, tx - px) + rnd(-1, 1) * lerp(0.06, 0.02, p);
    const mx = px + Math.cos(a) * 15, my = py + Math.sin(a) * 15;
    B.push({ x: mx, y: my, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: isSuper ? 10 : 4, hitR: isSuper ? 8 : 3.5, super: isSuper, dodged: false, state: 'fly', t: 0, spin: 0 });
    e.ang = a; e.recoil = 1;
    for (let i = 0; i < (isSuper ? 14 : 5); i++) FX.push({ x: mx, y: my, vx: Math.cos(a) * rnd(20, 80) + rnd(-30, 30), vy: Math.sin(a) * rnd(20, 80) + rnd(-30, 30), life: 0.25, max: 0.25, col: isSuper ? '#ff5050' : '#ffffff', s: isSuper ? 3 : 2, g: 0 });
    if (isSuper) SFX.superFire(); else SFX.fire();
  }
  function markDodged(b) {
    if (b.dodged) return;
    b.dodged = true;
    if (G.state !== 'play') return;
    if (b.super) { G.superDodged++; addScore(50, clamp(b.x, 30, W - 30), clamp(b.y, 90, ROOF_Y - 10), '#ff8ad0'); SFX.dodgeBig(); }
    else { G.dodged++; addScore(10, clamp(b.x, 20, W - 20), clamp(b.y, 90, ROOF_Y - 6)); SFX.dodge(); }
  }
  function playerHit(b) {
    const cx = P.x, cy = P.y - HB_H / 2 - 2;
    const nx = clamp(b.x, cx - HB_W / 2, cx + HB_W / 2), ny = clamp(b.y, cy - HB_H / 2, cy + HB_H / 2);
    return (b.x - nx) * (b.x - nx) + (b.y - ny) * (b.y - ny) < b.hitR * b.hitR;
  }
  function die(b) {
    if (DBG.god) { if (!b.godT) { FL.push({ x: P.x, y: P.y - 50, t: 0, txt: 'GOD MODE', col: '#9fe8ff' }); b.godT = 1; } return; }
    if (G.state !== 'play') return;
    G.state = 'dying'; G.deathT = 0; SFX.hit();
    for (let i = 0; i < 26; i++) FX.push({ x: b.x, y: b.y, vx: rnd(-160, 160), vy: rnd(-220, 40), life: 0.9, max: 0.9, col: b.super ? '#ff4f7a' : (i % 2 ? '#bfe0ff' : '#ffffff'), s: 3, g: 500 });
    b.state = 'gone';
  }
  function sparkle(x, y) {
    for (let i = 0; i < 22; i++) { const a = rnd(0, 6.283), v = rnd(30, 140); FX.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5, max: 0.5, col: i % 2 ? '#c8a0ff' : '#9fe8ff', s: 2, g: 0 }); }
  }
  function burst(x, y) {
    const cols = ['#ffe45c', '#7bdc3a', '#ff7ac8', '#7ff6ff'];
    for (let i = 0; i < 40; i++) { const a = rnd(0, 6.283), v = rnd(40, 170); FX.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.2, max: 1.2, col: cols[i % 4], s: 2, g: 60 }); }
    SFX.block();
  }

  function stepPlayer(dt) {
    const dir = G.state === 'play' ? moveDir() : 0, sp = playerSpeed();
    P.dashCd = Math.max(0, P.dashCd - dt);
    if (P.dashT > 0) { P.dashT -= dt; P.vx = P.dashDir * DASH_V; }
    else { const tgt = dir * sp, a = (P.ground ? 2800 : 1900) * dt; P.vx += clamp(tgt - P.vx, -a, a); }
    if (dir) P.face = dir;
    if (jumpQ > 0) {
      if (P.ground) { P.vy = -JUMP_V; P.ground = false; P.air = 1; jumpQ = 0; SFX.jump(); }
      else if (G.up.dj && P.air === 1) {
        P.vy = -DJUMP_V; P.air = 2; jumpQ = 0; SFX.djump();
        for (let i = 0; i < 8; i++) FX.push({ x: P.x + rnd(-8, 8), y: P.y, vx: rnd(-50, 50), vy: rnd(30, 90), life: 0.35, max: 0.35, col: '#ffffff', s: 2, g: 0 });
      }
      jumpQ = Math.max(0, jumpQ - dt);
    }
    if (!P.ground) P.vy += GRAV * dt;
    P.x += P.vx * dt; P.y += P.vy * dt;
    if (P.y >= ROOF_Y) { if (!P.ground) SFX.land(); P.y = ROOF_Y; P.vy = 0; P.ground = true; P.air = 0; }
    const lo = ROOF_L + 10, hi = ROOF_R - 10;
    if (P.x < lo) { P.x = lo; if (P.vx < 0) P.vx = 0; } else if (P.x > hi) { P.x = hi; if (P.vx > 0) P.vx = 0; }
    P.anim += Math.abs(P.vx) * dt;
    P.inv = Math.max(0, P.inv - dt); P.tpFx = Math.max(0, P.tpFx - dt);
  }
  function stepEnemies(dt, firing) {
    const p = progress();
    for (const e of E) {
      if (!e.active) continue;
      e.bob += dt;
      if (e.inT < 1) e.inT = Math.min(1, e.inT + dt / 1.4);
      const k = 1 - smooth(e.inT);
      if (e.type === 'sleigh') { e.x = e.bx - k * 300 + Math.sin(e.bob * 0.45) * 34; e.y = e.by + Math.sin(e.bob * 1.3) * 5; }
      else { e.x = e.bx; e.y = e.by + k * 24; }
      e.recoil = Math.max(0, e.recoil - dt * 6);
      e.cd = Math.max(0, e.cd - dt);
      const [px, py] = enemyPivot(e);   // dart launcher follows the player
      const want = Math.atan2(P.y - 16 - py, P.x - px);
      let d = want - e.ang; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      e.ang += d * Math.min(1, dt * 5);
      if (e.warn > 0) {
        e.warn -= dt;
        if (e.warn <= 0) { e.warn = 0; if (firing) fireFrom(e, true); e.cd = 0.8; }
      }
    }
    if (!firing) return;
    G.fireT -= dt;
    if (G.fireT <= 0) {
      const ready = E.filter(e => e.active && e.inT >= 1 && e.warn <= 0 && e.cd <= 0);
      if (ready.length && !DBG.calm) { const e = ready[Math.floor(Math.random() * ready.length)]; fireFrom(e, false); e.cd = 0.55; }
      G.fireT = fireGap(p) * rnd(0.75, 1.25);
    }
    G.superT -= dt;
    if (G.superT <= 0) {
      const ready = E.filter(e => e.active && e.inT >= 1 && e.warn <= 0);
      if (ready.length) { const e = ready[Math.floor(Math.random() * ready.length)]; e.warn = 1.0; SFX.warn(); }
      G.superT = superGap(p);
    }
  }
  function stepBullets(dt) {
    const pcx = P.x, pcy = P.y - HB_H / 2 - 2;
    for (const b of B) {
      b.t += dt;
      if (b.state === 'fly') {
        b.x += b.vx * dt; b.y += b.vy * dt; b.spin += dt * 12;
        if ((G.frame & 3) === 0) FX.push({ x: b.x, y: b.y, vx: rnd(-10, 10), vy: rnd(-10, 10), life: 0.3, max: 0.3, col: '#ffffff', s: b.super ? 3 : 1.5, g: 0 });
        if (G.state === 'play' && G.shieldT > 0 && !b.super && Math.hypot(b.x - pcx, b.y - pcy) < SHIELD_R + b.r) {
          b.state = 'drop'; b.t = 0;
          const a = Math.atan2(b.y - pcy, b.x - pcx);
          b.vx = Math.cos(a) * 180; b.vy = Math.sin(a) * 180 - 120; markDodged(b); SFX.block();
          for (let i = 0; i < 5; i++) FX.push({ x: b.x, y: b.y, vx: rnd(-80, 80), vy: rnd(-80, 80), life: 0.3, max: 0.3, col: '#bff6ff', s: 2, g: 0 });
          continue;
        }
        if (G.state === 'play' && P.inv <= 0 && G.grace <= 0 && playerHit(b)) { die(b); continue; }
        if (b.vy > 0 && b.y >= ROOF_Y - b.r * 0.5 && b.x > ROOF_L - 8 && b.x < ROOF_R + 8) {
          b.y = ROOF_Y - b.r * 0.5; b.state = 'drop'; b.t = 0; b.vx *= 0.25; b.vy = -Math.abs(b.vy) * 0.18; markDodged(b);
          continue;
        }
        if (!b.dodged) {
          const rx = pcx - b.x, ry = pcy - b.y;
          if (rx * b.vx + ry * b.vy < 0 && rx * rx + ry * ry > 34 * 34) markDodged(b);
        }
        if (b.x < -40 || b.x > W + 40 || b.y > H + 40 || b.y < -60) { markDodged(b); b.state = 'gone'; }
      } else if (b.state === 'drop') {
        b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.spin += dt * 4;
        if (b.y > ROOF_Y - b.r * 0.5 && b.x > ROOF_L - 8 && b.x < ROOF_R + 8 && b.vy > 0) { b.y = ROOF_Y - b.r * 0.5; b.vy = -b.vy * 0.3; b.vx *= 0.6; }
        if (b.t > 1.4 || b.y > H + 20) b.state = 'gone';
      }
    }
    for (let i = B.length - 1; i >= 0; i--) if (B[i].state === 'gone') B.splice(i, 1);
  }
  function stepFx(dt) {
    for (const f of FX) { f.life -= dt; f.vy += f.g * dt; f.x += f.vx * dt; f.y += f.vy * dt; }
    for (let i = FX.length - 1; i >= 0; i--) if (FX[i].life <= 0) FX.splice(i, 1);
    for (const f of FL) f.t += dt;
    for (let i = FL.length - 1; i >= 0; i--) if (FL[i].t > 1) FL.splice(i, 1);
  }
  function update(dt) {
    G.frame++;
    for (const c of SKY.clouds) { c.x += c.v * dt; if (c.x > W + OX + 80) c.x = -OX - c.w - 40; }
    if (G.paused) return;
    stepFlakes(dt);
    if (G.state === 'title') {
      computeLook(0.08);
      for (const e of E) { e.active = e.i < 3; e.inT = 1; }
      stepEnemies(dt, false); stepFx(dt); return;
    }
    if (G.state === 'upgrade') { G.menuT += dt; return; }
    if (G.state === 'play') {
      G.t += dt;
      G.grace = Math.max(0, G.grace - dt);
      G.hintT = Math.max(0, G.hintT - dt);
      const ph = phaseOf(G.t);
      if (ph !== G.phase) { G.phase = ph; G.banner = PHASE_NAMES[ph]; G.bannerT = 2.4; SFX.phase(); activateEnemies(false); }
      G.bannerT = Math.max(0, G.bannerT - dt);
      if (G.shieldT > 0) { G.shieldT -= dt; if (G.shieldT <= 0) { G.shieldT = 0; SFX.shieldOff(); } }
      G.shieldCd = Math.max(0, G.shieldCd - dt);
      G.tpCd = Math.max(0, G.tpCd - dt);
      computeLook(progress());
      stepPlayer(dt);
      stepEnemies(dt, true);
      stepBullets(dt);
      stepFx(dt);
      if (G.state === 'play' && G.t >= RUN) {
        for (const b of B) if (b.state === 'fly') markDodged(b);
        endGame(true); return;
      }
      if (G.state === 'play' && G.upPending) { G.upPending = false; openUpgrade(); }
      return;
    }
    if (G.state === 'dying') {
      G.deathT += dt;
      stepEnemies(dt, false); stepBullets(dt); stepFx(dt);
      if (G.deathT > 1.0) endGame(false);
      return;
    }
    if (G.state === 'over' || G.state === 'win') {
      G.endT += dt; stepEnemies(dt, false); stepBullets(dt); stepFx(dt);
      if (G.state === 'win' && (G.frame % 50) === 0) burst(rnd(140, 500), rnd(60, 150));
    }
  }

  // ---------- rendering ----------
  const FONT = '-apple-system, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  function font(sz, wt) { ctx.font = `${wt || 800} ${sz}px ${FONT}`; }
  function txt(s, x, y, sz, col, align, outline, wt) {
    font(sz, wt); ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    if (outline) { ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, sz / 5); ctx.strokeStyle = outline; ctx.strokeText(s, x, y); }
    ctx.fillStyle = col; ctx.fillText(s, x, y);
  }
  function rrect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  const scratch = document.createElement('canvas'), sctx = scratch.getContext('2d');
  function drawSprite(img, x, y, scale, flip, extra) {
    let src = img;
    if (L.tintA > 0.01 || extra) {   // shade the sprite with the ambient light (and optional warning tint)
      scratch.width = img.width; scratch.height = img.height;
      sctx.globalCompositeOperation = 'source-over'; sctx.drawImage(img, 0, 0);
      sctx.globalCompositeOperation = 'source-atop';
      if (L.tintA > 0.01) { sctx.fillStyle = rgb(L.tint, L.tintA); sctx.fillRect(0, 0, img.width, img.height); }
      if (extra) { sctx.fillStyle = extra; sctx.fillRect(0, 0, img.width, img.height); }
      src = scratch;
    }
    ctx.save(); ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(x), Math.round(y));
    if (flip) { ctx.translate(img.width * scale, 0); ctx.scale(-1, 1); }
    ctx.drawImage(src, 0, 0, img.width * scale, img.height * scale);
    ctx.restore();
  }
  function glow(x, y, r, col, a) {
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rgb(col, a)); gr.addColorStop(1, rgb(col, 0));
    ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function drawSky() {
    const gr = ctx.createLinearGradient(0, 0, 0, 300);
    gr.addColorStop(0, rgb(L.top)); gr.addColorStop(1, rgb(L.bot));
    ctx.fillStyle = gr; fillView();
    if (L.stars > 0.01) {
      const tt = G.frame / 60;
      for (const s of SKY.stars) { ctx.fillStyle = `rgba(255,255,240,${(L.stars * (0.55 + 0.45 * Math.sin(tt * s.tw + s.ph))).toFixed(3)})`; ctx.fillRect(s.x, s.y, s.s, s.s); }
    }
    if (L.sunA > 0.01) {
      glow(L.sunX, L.sunY, 90, L.sun, 0.45 * L.sunA);
      ctx.fillStyle = rgb(L.sun, L.sunA); ctx.beginPath(); ctx.arc(L.sunX, L.sunY, 22, 0, 6.283); ctx.fill();
    }
    if (L.moonA > 0.01) {
      const mx = 470 + (W - 640) / 2, my = 58;
      glow(mx, my, 60, [200, 210, 255], 0.25 * L.moonA);
      ctx.fillStyle = `rgba(236,236,220,${L.moonA})`; ctx.beginPath(); ctx.arc(mx, my, 15, 0, 6.283); ctx.fill();
      ctx.fillStyle = rgb(L.top, L.moonA); ctx.beginPath(); ctx.arc(mx + 7, my - 4, 13, 0, 6.283); ctx.fill();
    }
    ctx.fillStyle = rgb(L.cloud, 0.55);
    for (const c of SKY.clouds) {
      ctx.beginPath(); ctx.ellipse(c.x + c.w / 2, c.y, c.w / 2, 7, 0, 0, 6.283); ctx.fill();
      ctx.beginPath(); ctx.ellipse(c.x + c.w * 0.35, c.y - 5, c.w * 0.22, 7, 0, 0, 6.283); ctx.fill();
      ctx.beginPath(); ctx.ellipse(c.x + c.w * 0.62, c.y - 7, c.w * 0.2, 8, 0, 0, 6.283); ctx.fill();
    }
  }
  function snowColors() {
    const lit = clamp(L.lit, 0, 1);
    SNOWC = rgb(mixc(mixc([250, 252, 255], [92, 108, 162], lit), L.tint, L.tintA * 0.6));
    SNOWSH = rgb(mixc(mixc([205, 218, 238], [64, 78, 128], lit), L.tint, L.tintA * 0.6));
  }
  function drawRidge(R, col, capBase, capGrow) {
    const gy = groundY(), pts = R.pts;
    ctx.fillStyle = rgb(col);
    ctx.beginPath(); ctx.moveTo(pts[0].x, gy);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(pts[pts.length - 1].x, gy); ctx.closePath(); ctx.fill();
    // snow caps: they start thin on the peaks at sunrise and creep down the slopes all day
    const depth = capBase + capGrow * SNOW, span = (R.bot - R.top) || 1;
    ctx.fillStyle = SNOWC;
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i], f = clamp((R.bot - p.y) / span, 0.1, 1);
      ctx.lineTo(p.x, p.y + depth * f * f * p.k + 1);
    }
    ctx.closePath(); ctx.fill();
  }
  function drawPine(x, base, h, w) {
    const tiers = h > 50 ? 4 : 3, th = h / tiers;
    const snowF = 0.18 + 0.72 * SNOW;
    for (let i = 0; i < tiers; i++) {
      const ty = base - h + i * th * 0.78, hw = w * (0.38 + 0.62 * (i + 1) / tiers), bot = ty + th * 1.25;
      ctx.fillStyle = sh('#2d5a47'); ctx.beginPath(); ctx.moveTo(x, ty); ctx.lineTo(x + hw, bot); ctx.lineTo(x - hw, bot); ctx.closePath(); ctx.fill();
      ctx.fillStyle = SNOWC; ctx.beginPath(); ctx.moveTo(x, ty);
      ctx.lineTo(x + hw * snowF, ty + (bot - ty) * snowF); ctx.lineTo(x + hw * snowF * 0.4, ty + (bot - ty) * snowF * 0.82);
      ctx.lineTo(x - hw * snowF * 0.4, ty + (bot - ty) * snowF * 0.9); ctx.lineTo(x - hw * snowF, ty + (bot - ty) * snowF); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = sh('#4a3426'); ctx.fillRect(x - 2, base - 3, 4, 5);
  }
  function drawTrees() {
    for (const t of SKY.trees) {
      const w = t.h * 0.34, snowF = 0.15 + 0.7 * SNOW;
      ctx.fillStyle = sh('#27493d');
      ctx.beginPath(); ctx.moveTo(t.x, t.y - t.h); ctx.lineTo(t.x + w, t.y); ctx.lineTo(t.x - w, t.y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = SNOWC;
      ctx.beginPath(); ctx.moveTo(t.x, t.y - t.h); ctx.lineTo(t.x + w * snowF, t.y - t.h + t.h * snowF); ctx.lineTo(t.x - w * snowF, t.y - t.h + t.h * snowF); ctx.closePath(); ctx.fill();
    }
  }
  function drawCrag(b) {
    const gy = groundY();
    ctx.fillStyle = sh(b.col); ctx.fillRect(b.x, b.top, b.w, gy - b.top);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(b.x + b.w - 6, b.top + 2, 6, gy - b.top);
    ctx.fillStyle = sh(b.trim);
    for (let y = b.top + 24; y < gy; y += 26) ctx.fillRect(b.x + 3 + ((y * 7) % 11), y, b.w * 0.45, 2);
    // snow: grows over the day, with little drips down the rock face
    const th = (b.player ? 2 : 3) + (b.player ? 7 : 20) * SNOW;
    ctx.fillStyle = SNOWC; ctx.beginPath();
    const x0 = b.x - 3, x1 = b.x + b.w + 3;
    ctx.moveTo(x0, b.top + th);
    for (let x = x0; x <= x1; x += 4) ctx.lineTo(x, b.top - th * (0.45 + 0.55 * Math.abs(Math.sin(x * 0.21 + b.top))));
    for (let x = x1; x >= x0; x -= 4) ctx.lineTo(x, b.top + 2 + th * (0.35 + 0.75 * Math.abs(Math.sin(x * 0.5 + 1))));
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = SNOWSH; ctx.fillRect(x0, b.top + th * 0.2, b.w + 6, 1.5);
  }
  function drawNear() {
    for (const b of NEAR) drawCrag(b);
    const mid = (W - 640) / 2, S = SNOW;
    // the player's ledge: log cabin, snowman, pines, candy-cane lamps
    const cx = 219 + mid;
    ctx.fillStyle = sh('#7a4f33'); ctx.fillRect(196 + mid, ROOF_Y - 34, 46, 34);
    ctx.fillStyle = sh('#5e3b26'); for (let i = 0; i < 4; i++) ctx.fillRect(196 + mid, ROOF_Y - 28 + i * 8, 46, 1.5);
    ctx.fillStyle = sh('#3b2418'); ctx.fillRect(206 + mid, ROOF_Y - 24, 12, 24);
    ctx.fillStyle = L.lit > 0.25 ? '#ffd77a' : sh('#9fc4e8'); ctx.fillRect(224 + mid, ROOF_Y - 26, 10, 9);
    ctx.fillStyle = sh('#3b2418'); ctx.fillRect(228.5 + mid, ROOF_Y - 26, 1, 9); ctx.fillRect(224 + mid, ROOF_Y - 22, 10, 1);
    ctx.fillStyle = sh('#6e3b2a'); ctx.fillRect(231 + mid, ROOF_Y - 56, 7, 14);
    ctx.fillStyle = sh('#8a3a2e'); ctx.beginPath(); ctx.moveTo(cx - 30, ROOF_Y - 33); ctx.lineTo(cx, ROOF_Y - 58); ctx.lineTo(cx + 30, ROOF_Y - 33); ctx.closePath(); ctx.fill();
    const rf = 0.4 + 0.6 * S;
    ctx.fillStyle = SNOWC; ctx.beginPath(); ctx.moveTo(cx, ROOF_Y - 59);
    ctx.lineTo(cx + 31 * rf, ROOF_Y - 59 + 26 * rf); ctx.lineTo(cx + 24 * rf, ROOF_Y - 59 + 21 * rf); ctx.lineTo(cx, ROOF_Y - 59 + 24 * rf * 0.7);
    ctx.lineTo(cx - 24 * rf, ROOF_Y - 59 + 21 * rf); ctx.lineTo(cx - 31 * rf, ROOF_Y - 59 + 26 * rf); ctx.closePath(); ctx.fill();
    ctx.fillRect(230 + mid, ROOF_Y - 58, 9, 2 + 3 * S);
    // snowman
    const sx = 276 + mid;
    ctx.fillStyle = SNOWC;
    ctx.beginPath(); ctx.arc(sx, ROOF_Y - 10, 11, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(sx, ROOF_Y - 26, 8, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(sx, ROOF_Y - 38, 6, 0, 6.283); ctx.fill();
    ctx.fillStyle = SNOWSH; ctx.beginPath(); ctx.arc(sx + 3, ROOF_Y - 8, 8, -0.6, 1.4); ctx.arc(sx + 3, ROOF_Y - 8, 5, 1.4, -0.6, true); ctx.fill();
    ctx.fillStyle = sh('#1f1f26'); ctx.fillRect(sx - 3, ROOF_Y - 40, 2, 2); ctx.fillRect(sx + 1, ROOF_Y - 40, 2, 2); ctx.fillRect(sx - 1, ROOF_Y - 27, 2, 2); ctx.fillRect(sx - 1, ROOF_Y - 21, 2, 2);
    ctx.fillStyle = sh('#ff8a2a'); ctx.beginPath(); ctx.moveTo(sx, ROOF_Y - 38); ctx.lineTo(sx + 8, ROOF_Y - 37); ctx.lineTo(sx, ROOF_Y - 36); ctx.fill();
    ctx.fillStyle = sh('#c0272d'); ctx.fillRect(sx - 6, ROOF_Y - 33, 12, 3); ctx.fillRect(sx - 6, ROOF_Y - 33, 3, 9);
    ctx.fillStyle = sh('#2a2630'); ctx.fillRect(sx - 5, ROOF_Y - 46, 10, 6); ctx.fillRect(sx - 8, ROOF_Y - 41, 16, 2);
    // pines
    drawPine(420 + mid, ROOF_Y, 70, 19);
    drawPine(458 + mid, ROOF_Y, 48, 14);
    drawPine(176 + mid, ROOF_Y, 38, 12);
    // candy-cane lamp posts
    for (const lx of [ROOF_L + 4, ROOF_R - 4]) {
      for (let i = 0; i < 6; i++) { ctx.fillStyle = sh(i % 2 ? '#ffffff' : '#d42a2a'); ctx.fillRect(lx - 1, ROOF_Y - 40 + i * 6.7, 3, 6.7); }
      ctx.fillStyle = sh('#2c2c36'); ctx.fillRect(lx - 4, ROOF_Y - 44, 9, 5);
      ctx.fillStyle = L.lit > 0.25 ? '#ffe9a8' : sh('#c7d6ea'); ctx.fillRect(lx - 3, ROOF_Y - 43, 7, 3);
      ctx.fillStyle = SNOWC; ctx.fillRect(lx - 5, ROOF_Y - 46 - 2 * S, 11, 2 + 2 * S);
    }
    // ledge lip with a snow shelf
    ctx.fillStyle = SNOWC; ctx.fillRect(ROOF_L - 10, ROOF_Y - (1 + 2.5 * S), ROOF_R - ROOF_L + 20, 1 + 2.5 * S + 5);
    ctx.fillStyle = SNOWSH; ctx.fillRect(ROOF_L - 10, ROOF_Y + 5, ROOF_R - ROOF_L + 20, 3 + 4 * S);
  }
  function drawSnowBank() {   // foreground drift along the bottom edge: grows as the day goes on
    const gy = groundY(), h = 4 + 34 * SNOW, x0 = -OX - 4, x1 = W + OX + 4;
    ctx.fillStyle = SNOWC; ctx.beginPath(); ctx.moveTo(x0, gy);
    for (let x = x0; x <= x1; x += 6) ctx.lineTo(x, gy - h - 3 * Math.sin(x * 0.045) - 2 * Math.sin(x * 0.13 + 1) * (0.4 + SNOW));
    ctx.lineTo(x1, gy); ctx.closePath(); ctx.fill();
    ctx.fillStyle = SNOWSH; ctx.beginPath(); ctx.moveTo(x0, gy);
    for (let x = x0; x <= x1; x += 6) ctx.lineTo(x, gy - h * 0.45 - 2 * Math.sin(x * 0.07 + 2));
    ctx.lineTo(x1, gy); ctx.closePath(); ctx.fill();
  }
  function drawLampLight() {
    const a = clamp((L.lit - 0.3) / 0.6, 0, 1);
    if (a <= 0) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const lx of [ROOF_L + 4, ROOF_R - 4]) {
      const gr = ctx.createRadialGradient(lx, ROOF_Y - 40, 2, lx, ROOF_Y - 10, 150);
      gr.addColorStop(0, `rgba(255,214,140,${(0.38 * a).toFixed(3)})`); gr.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(lx - 4, ROOF_Y - 40); ctx.lineTo(lx + 150, ROOF_Y + 8); ctx.lineTo(lx - 150, ROOF_Y + 8); ctx.fill();
      glow(lx + 0.5, ROOF_Y - 40, 10, [255, 230, 170], a);
    }
    ctx.restore();
  }
  // ---- villains (all drawn in code, facing right at local origin = feet) ----
  const HEAD_TOP = { grinch: 52, yeti: 56, krampus: 68, sleigh: 34 };
  function limb(x0, y0, x1, y1, w, col) {
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.lineCap = 'butt';
  }
  function tufts(cx, cy, rx, ry, n, len, col, a0) {
    ctx.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const a = a0 + i * 6.283 / n, px = cx + Math.cos(a) * rx, py = cy + Math.sin(a) * ry, nx = Math.cos(a), ny = Math.sin(a);
      ctx.beginPath(); ctx.moveTo(px - ny * len * 0.45, py + nx * len * 0.45); ctx.lineTo(px + nx * len, py + ny * len); ctx.lineTo(px + ny * len * 0.45, py - nx * len * 0.45); ctx.closePath(); ctx.fill();
    }
  }
  function grinchHead(x, y, sc) {   // sly green face, Santa hat
    ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
    const fur = sh('#69b43c'), furD = sh('#4a8a2a');
    tufts(2, -30, 9, 8, 9, 3, fur, 0.3);
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(2, -30, 9.5, 8.5, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = furD;   // ears
    ctx.beginPath(); ctx.moveTo(-6, -31); ctx.lineTo(-13, -37); ctx.lineTo(-5, -26); ctx.fill();
    ctx.beginPath(); ctx.moveTo(9, -31); ctx.lineTo(15, -38); ctx.lineTo(10, -25); ctx.fill();
    ctx.fillStyle = sh('#9bd466'); ctx.beginPath(); ctx.ellipse(5, -27, 6, 4.5, 0, 0, 6.283); ctx.fill();   // muzzle
    for (const ex of [-1, 7]) {   // yellow eyes with slit pupils
      ctx.fillStyle = '#ffe14d'; ctx.beginPath(); ctx.ellipse(ex + 1.5, -31, 3, 2.3, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#d83a1a'; ctx.fillRect(ex + 1.2, -33, 1, 4);
      ctx.fillStyle = '#1a1a1a'; ctx.fillRect(ex + 1.6, -32.6, 0.8, 3.6);
    }
    ctx.strokeStyle = '#1e3a12'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-3.5, -34.5); ctx.lineTo(2.5, -32.6); ctx.stroke();      // sly eyebrows
    ctx.beginPath(); ctx.moveTo(5.5, -32.6); ctx.lineTo(11.5, -35.5); ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-1, -25); ctx.quadraticCurveTo(5, -20, 12, -27.5); ctx.stroke();   // huge sly grin
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(1, -23.8); ctx.quadraticCurveTo(5.5, -21.8, 10, -25.6); ctx.stroke();
    ctx.lineCap = 'butt';
    // floppy Santa hat
    ctx.fillStyle = sh('#d42a2a'); ctx.beginPath(); ctx.moveTo(-9, -34); ctx.lineTo(12, -34);
    ctx.quadraticCurveTo(9, -47, -4, -47); ctx.quadraticCurveTo(-13, -44, -17, -34); ctx.quadraticCurveTo(-10, -39, -9, -34); ctx.fill();
    ctx.fillStyle = sh('#ffffff'); rrect(-10, -37, 23, 4.5, 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-17, -33, 3.4, 0, 6.283); ctx.fill();
    ctx.restore();
  }
  function drawGrinch(x, y) {
    const fur = sh('#69b43c'), furD = sh('#4a8a2a');
    ctx.fillStyle = furD; ctx.beginPath(); ctx.ellipse(-5, -2, 5.5, 3, 0, 0, 6.283); ctx.ellipse(6, -2, 5.5, 3, 0, 0, 6.283); ctx.fill();
    limb(-10, -21, -12, -9, 4.5, fur);                                         // idle arm
    tufts(0, -14, 11, 13, 11, 3, fur, 0.2);
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, -14, 11, 13, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = sh('#a9dc72'); ctx.beginPath(); ctx.ellipse(2, -12, 7, 9, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = sh('#c0272d'); ctx.fillRect(-9, -23, 18, 3);               // little scarf
    grinchHead(0, 0, 1);
  }
  function drawYeti(x, y) {
    const fur = sh('#e8f1f9'), furD = sh('#b9cde3'), face = sh('#8fbde6');
    ctx.fillStyle = furD; for (const fx of [-9, 9]) { ctx.beginPath(); ctx.ellipse(fx, -3, 8, 4, 0, 0, 6.283); ctx.fill(); }
    ctx.fillStyle = fur; for (const fx of [-13, -9, -5, 5, 9, 13]) ctx.fillRect(fx - 1, -6, 2.4, 4);
    limb(-13, -32, -18, -14, 7, fur); ctx.fillStyle = furD; ctx.beginPath(); ctx.arc(-18, -12, 4, 0, 6.283); ctx.fill();
    tufts(0, -22, 15, 17, 14, 4, fur, 0.1);
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, -22, 15, 17, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = sh('#f8fcff'); ctx.beginPath(); ctx.ellipse(3, -20, 9, 11, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = furD; ctx.fillRect(-4, -26, 7, 1.5); ctx.fillRect(-2, -17, 8, 1.5); ctx.fillRect(-6, -10, 7, 1.5);
    tufts(3, -43, 11, 9, 10, 3.5, fur, 0.2);
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(3, -43, 11, 9.5, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = face; ctx.beginPath(); ctx.ellipse(7, -42, 7.5, 6.5, 0, 0, 6.283); ctx.fill();
    for (const ex of [3, 10.5]) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(ex, -44, 2.4, 2.2, 0, 0, 6.283); ctx.fill(); ctx.fillStyle = '#10243a'; ctx.fillRect(ex + 0.3, -44.8, 1.6, 2.4); }
    ctx.strokeStyle = fur; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0.5, -48.5); ctx.lineTo(5.5, -46); ctx.stroke(); ctx.beginPath(); ctx.moveTo(8, -46); ctx.lineTo(13.5, -48.5); ctx.stroke(); ctx.lineCap = 'butt';
    ctx.fillStyle = '#10243a'; ctx.beginPath(); ctx.ellipse(8, -41, 1.8, 1.2, 0, 0, 6.283); ctx.fill();       // nose
    ctx.fillStyle = '#2a1830'; ctx.beginPath(); ctx.ellipse(8, -37.6, 4, 2.4, 0, 0, 6.283); ctx.fill();      // mouth
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(5.2, -38.8); ctx.lineTo(6.4, -35.8); ctx.lineTo(7.4, -38.8); ctx.fill();
    ctx.beginPath(); ctx.moveTo(8.8, -38.8); ctx.lineTo(10, -35.8); ctx.lineTo(11, -38.8); ctx.fill();
  }
  function drawKrampus(x, y, t) {
    const fur = sh('#4a352a'), furD = sh('#2d1f19'), horn = sh('#eadfc2');
    limb(-5, -16, -6, -3, 4, furD); limb(5, -16, 6, -3, 4, furD);                     // goat legs
    ctx.fillStyle = '#140d0b'; for (const fx of [-6, 6]) { ctx.beginPath(); ctx.moveTo(fx - 3, 0); ctx.lineTo(fx + 3, 0); ctx.lineTo(fx + 2, -5); ctx.lineTo(fx - 2, -5); ctx.fill(); }
    // chain + birch bundle in the idle hand
    limb(-12, -30, -16, -16, 5, fur);
    ctx.strokeStyle = sh('#9aa3b2'); ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(-16 + (i % 2) * 1.5, -14 + i * 3.6, 2, 1.5, i % 2 ? 0.8 : -0.8, 0, 6.283); ctx.stroke(); }
    ctx.strokeStyle = sh('#8a6a3a'); ctx.lineWidth = 1.2; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-13 + i, -16); ctx.lineTo(-10 + i * 2.4, -28); ctx.stroke(); }
    tufts(0, -28, 13, 16, 13, 4, fur, 0.1);
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, -28, 13, 16, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = furD; ctx.beginPath(); ctx.ellipse(2, -26, 8, 11, 0, 0, 6.283); ctx.fill();
    // curly horns
    ctx.strokeStyle = horn; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-3, -50); ctx.quadraticCurveTo(-11, -52, -10, -62); ctx.quadraticCurveTo(-9, -67, -4, -64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, -50); ctx.quadraticCurveTo(18, -52, 17, -62); ctx.quadraticCurveTo(16, -67, 11, -64); ctx.stroke();
    ctx.lineCap = 'butt';
    tufts(3, -44, 10, 8.5, 9, 3.2, fur, 0.1);
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(3, -44, 10, 9, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = furD; ctx.beginPath(); ctx.ellipse(6, -43, 7, 7, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = fur; ctx.beginPath(); ctx.moveTo(3, -36); ctx.lineTo(8, -36); ctx.lineTo(6, -29); ctx.fill();           // goatee
    for (const ex of [3, 10]) { ctx.fillStyle = '#ff4a3a'; ctx.beginPath(); ctx.ellipse(ex, -45, 2.1, 1.6, 0, 0, 6.283); ctx.fill(); ctx.fillStyle = '#ffd0a0'; ctx.fillRect(ex, -45.4, 1, 1); }
    ctx.strokeStyle = '#140d0b'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -49); ctx.lineTo(5, -46.2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(8, -46.2); ctx.lineTo(13, -49); ctx.stroke(); ctx.lineCap = 'butt';
    ctx.fillStyle = '#140d0b'; ctx.beginPath(); ctx.ellipse(7, -39, 5, 2.6, 0, 0, 6.283); ctx.fill();                     // mouth
    ctx.fillStyle = '#ffffff'; for (const fx of [3.6, 6, 8.4, 10.4]) { ctx.beginPath(); ctx.moveTo(fx - 0.9, -40.4); ctx.lineTo(fx, -37.8); ctx.lineTo(fx + 0.9, -40.4); ctx.fill(); }
    const wag = Math.sin(t * 5) * 1.2;
    ctx.fillStyle = '#e2475f'; ctx.beginPath(); ctx.moveTo(5, -38.6); ctx.quadraticCurveTo(7 + wag, -30, 9 + wag * 1.5, -32.5); ctx.quadraticCurveTo(10.5, -37, 9.5, -38.6); ctx.fill();   // long tongue
  }
  function drawSleigh(x, y, t) {
    ctx.fillStyle = sh('#d9b44a'); ctx.fillRect(-26, 9, 50, 2);                                        // runner
    ctx.strokeStyle = sh('#d9b44a'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(24, 10); ctx.quadraticCurveTo(32, 10, 30, 0); ctx.stroke();
    ctx.fillStyle = sh('#c0392b'); ctx.beginPath(); ctx.moveTo(-26, -6); ctx.lineTo(24, -6); ctx.quadraticCurveTo(30, -4, 26, 4); ctx.lineTo(18, 9); ctx.lineTo(-20, 9); ctx.quadraticCurveTo(-28, 4, -26, -6); ctx.fill();
    ctx.fillStyle = sh('#ffd23a'); ctx.fillRect(-24, -1, 48, 2);
    ctx.fillStyle = sh('#6b8f3a'); ctx.beginPath(); ctx.ellipse(-16, -10, 9, 7, 0, 0, 6.283); ctx.fill();    // sack of stolen presents
    ctx.fillStyle = sh('#d42a2a'); ctx.fillRect(-19, -17, 6, 5); ctx.fillStyle = '#ffffff'; ctx.fillRect(-17, -17, 2, 5);
    grinchHead(4, 4, 0.85);
    ctx.fillStyle = sh('#c0392b'); ctx.fillRect(-4, -4, 18, 4);                                          // sleigh front rail over his chest
  }
  function drawEnemy(e) {
    if (!e.active) return;
    const [px, py] = enemyPivot(e);
    const pulse = 0.6 + 0.4 * Math.sin(G.frame * 0.6);
    const air = e.type === 'sleigh';
    if (e.warn > 0) {   // ~1s red charge-up glow before a super snowball
      const gy = e.y - (air ? 0 : 24), k = 1 - e.warn;
      glow(e.x, gy, 50 + k * 30, [255, 30, 40], 0.9 * pulse);
      ctx.strokeStyle = `rgba(255,80,80,${(0.9 * e.warn).toFixed(3)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, gy, 14 + k * 40, 0, 6.283); ctx.stroke();
    }
    const t = G.frame / 60;
    ctx.save(); ctx.translate(Math.round(e.x), Math.round(e.y)); ctx.scale(e.face < 0 ? -1 : 1, 1);
    // throwing arm first (behind the body), reaching for the snowball
    if (!air) {
      const sx = e.type === 'yeti' ? 10 : e.type === 'krampus' ? 8 : 6, sy = e.type === 'yeti' ? -30 : e.type === 'krampus' ? -34 : -18;
      const hx = (px - e.x) * e.face, hy = py - e.y;
      limb(sx, sy, hx, hy, e.type === 'yeti' ? 7 : 4.5, sh(e.type === 'yeti' ? '#e8f1f9' : e.type === 'krampus' ? '#4a352a' : '#69b43c'));
    }
    if (e.type === 'grinch') drawGrinch(e.x, e.y);
    else if (e.type === 'yeti') drawYeti(e.x, e.y);
    else if (e.type === 'krampus') drawKrampus(e.x, e.y, t);
    else drawSleigh(e.x, e.y, t);
    if (e.warn > 0) {
      ctx.fillStyle = `rgba(255,40,40,${(0.2 + 0.2 * pulse).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(0, air ? 0 : -26, 16, air ? 14 : 30, 0, 0, 6.283); ctx.fill();
    }
    ctx.restore();
    // the snowball in hand
    const rc = -e.recoil * 3, bx = px + Math.cos(e.ang) * rc, by = py + Math.sin(e.ang) * rc;
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(bx, by, e.warn > 0 ? 7 : 4.6, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#7d9cc8'; ctx.lineWidth = 1; ctx.stroke();
  }
  function drawEnemyGlow(e) {        // red warning flash before a super snowball; eyes glow at night
    if (!e.active) return;
    const warn = e.warn > 0, top = HEAD_TOP[e.type];
    if (!warn && L.lit > 0.4 && e.type !== 'yeti') {
      const ex = e.x + e.face * 7, ey = e.y - (e.type === 'krampus' ? 45 : e.type === 'grinch' ? 31 : 6);
      glow(ex, ey, 11, e.type === 'krampus' ? [255, 60, 40] : [255, 225, 80], 0.6 * clamp(L.lit, 0, 1));
    }
    if (warn) txt('!', e.x, e.y - top - 8, 18, '#ff4848', 'center', '#1b1626');
  }
  function drawPlayer() {
    let img = PL.stand;
    if (G.state === 'dying' || G.state === 'over') img = PL.hit;
    else if (!P.ground) img = PL.jump;
    else if (Math.abs(P.vx) > 20) img = (Math.floor(P.anim / 14) % 2) ? PL.run1 : PL.run2;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(P.x, ROOF_Y + 1, 11, 3, 0, 0, 6.283); ctx.fill();
    if ((P.inv > 0 || G.grace > 0) && G.frame % 6 < 3) return;
    drawSprite(img, P.x - 12, P.y - 36, 2, P.face < 0);
    if (P.tpFx > 0) glow(P.x, P.y - 18, 40, [180, 140, 255], P.tpFx * 1.5);
  }
  function drawShield() {
    if (G.shieldT <= 0 || (G.state !== 'play' && G.state !== 'upgrade')) return;
    if (G.shieldT < 0.8 && G.frame % 8 < 4) return;
    const cx = P.x, cy = P.y - HB_H / 2 - 2;
    glow(cx, cy, SHIELD_R + 6, [120, 230, 255], 0.35);
    ctx.strokeStyle = 'rgba(190,245,255,0.95)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, SHIELD_R, 0, 6.283); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, SHIELD_R + 5, -Math.PI / 2, -Math.PI / 2 + 6.283 * (G.shieldT / SHIELD_DUR)); ctx.stroke();
  }
  function drawBullets() {
    const night = clamp(L.lit, 0, 1);
    for (const b of B) {
      const a = b.state === 'drop' ? clamp(1.4 - b.t, 0, 1) : 1;
      if (b.super) {   // giant snowball with a red holly ribbon
        if (b.state === 'fly') glow(b.x, b.y, 26, [255, 40, 90], 0.55);
        ctx.globalAlpha = a;
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#c9dcf4'; ctx.beginPath(); ctx.arc(b.x + 2, b.y + 2, b.r - 2, -0.4, 2.2); ctx.arc(b.x, b.y, b.r - 1, 2.2, -0.4, true); ctx.fill();
        ctx.strokeStyle = '#d42a2a'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 3, b.spin, b.spin + 2.2); ctx.stroke();
        ctx.strokeStyle = '#2f9e4a';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 3, b.spin + 3.14, b.spin + 5.3); ctx.stroke();
        ctx.strokeStyle = '#6f93c4'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.stroke();
        ctx.globalAlpha = 1;
      } else {         // snowball
        if (night > 0.3 && b.state === 'fly') glow(b.x, b.y, 12, [190, 225, 255], 0.35 * night);
        ctx.globalAlpha = a;
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#c9dcf4'; ctx.beginPath(); ctx.arc(b.x + 1, b.y + 1.2, 3.8, -0.3, 2.4); ctx.arc(b.x, b.y, 4.8, 2.4, -0.3, true); ctx.fill();
        ctx.strokeStyle = '#6f93c4'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, 6.283); ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.fillRect(b.x - 2.5, b.y - 2.5, 1.6, 1.6);
        ctx.globalAlpha = 1;
      }
    }
  }
  function drawFlakes() {
    const n = G.state === 'title' ? 80 : Math.round(60 + 95 * progress());
    ctx.fillStyle = '#ffffff';
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = pass ? 0.95 : 0.55;
      for (let i = 0; i < n; i++) {
        const f = FLAKES[i];
        if ((f.z > 0.5) !== (pass === 1)) continue;
        const s = 1 + f.z * 1.8;
        ctx.fillRect(f.x - s / 2, f.y - s / 2, s, s);
      }
    }
    ctx.globalAlpha = 1;
  }
  function stepFlakes(dt) {
    const lo = -OX - 4, hi = W + OX + 4, bot = H + OY + 4, top = -OY - 6;
    const t = G.frame / 60;
    for (const f of FLAKES) {
      f.y += (24 + 46 * f.z) * dt;
      f.x += (Math.sin(t * 0.8 + f.ph) * 9 + 12) * (0.4 + f.z) * dt;
      if (f.y > bot) { f.y = top; f.x = lo + Math.random() * (hi - lo); }
      if (f.x > hi) f.x = lo;
    }
  }
  function drawFx() {
    for (const f of FX) { ctx.globalAlpha = clamp(f.life / f.max, 0, 1); ctx.fillStyle = f.col; ctx.fillRect(f.x - f.s / 2, f.y - f.s / 2, f.s, f.s); }
    ctx.globalAlpha = 1;
    for (const f of FL) { ctx.globalAlpha = clamp(1.4 - f.t * 1.4, 0, 1); txt(f.txt, f.x, f.y - f.t * 28, 12, f.col, 'center', '#1b1626'); }
    ctx.globalAlpha = 1;
  }

  const PHASE_COL = ['#ffb347', '#ffe45c', '#ff9ad0', '#9fb8ff'];
  function phaseIcon(ph, x, y) {
    if (ph === 0) { ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(x, y + 3, 7, Math.PI, 0); ctx.fill(); ctx.fillRect(x - 10, y + 3, 20, 2); }
    else if (ph === 1) { ctx.fillStyle = '#ffe45c'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.283); ctx.fill(); for (let i = 0; i < 8; i++) { const a = i * 0.785; ctx.fillRect(x + Math.cos(a) * 9 - 1, y + Math.sin(a) * 9 - 1, 2, 2); } }
    else if (ph === 2) { ctx.fillStyle = '#ff7aa8'; ctx.beginPath(); ctx.arc(x, y + 4, 7, Math.PI, 0); ctx.fill(); ctx.fillStyle = '#a07aff'; ctx.fillRect(x - 10, y + 4, 20, 2); }
    else { ctx.fillStyle = '#e8e8d8'; ctx.beginPath(); ctx.arc(x, y, 7, 0, 6.283); ctx.fill(); ctx.fillStyle = '#2a2850'; ctx.beginPath(); ctx.arc(x + 4, y - 2, 6, 0, 6.283); ctx.fill(); }
  }
  function drawHUD() {
    ctx.fillStyle = 'rgba(14,10,30,0.55)'; rrect(HUD_PAD, 8, 128, 36, 10); ctx.fill();
    txt('SCORE', HUD_PAD + 8, 17, 9, '#9fe8ff', 'left', null, 700);
    txt('BEST ' + G.hi, HUD_PAD + 128, 17, 9, '#ffe45c', 'right', null, 700);
    txt(String(G.score), HUD_PAD + 8, 32, 16, '#ffffff', 'left', null, 800);
    const chips = [];
    if (G.up.dj) chips.push('2x JUMP');
    if (G.up.speed) chips.push('SPEED+' + G.up.speed);
    if (G.up.shield) chips.push('SHIELD');
    if (G.up.tp) chips.push('TELEPORT');
    let ux = HUD_PAD; font(9, 800);
    for (const c of chips) { const w = ctx.measureText(c).width + 10; ctx.fillStyle = 'rgba(80,40,190,0.7)'; rrect(ux, 48, w, 14, 7); ctx.fill(); txt(c, ux + 5, 55.5, 9, '#ffffff', 'left', null, 800); ux += w + 4; }
    if (available().length) txt('NEXT UPGRADE ' + G.nextUp, HUD_PAD + 2, chips.length ? 72 : 55, 8, 'rgba(255,255,255,0.85)', 'left', '#1b1626', 700);
    const cx = W / 2;
    ctx.fillStyle = 'rgba(14,10,30,0.55)'; rrect(cx - 82, 8, 164, 36, 10); ctx.fill();
    phaseIcon(G.phase, cx - 64, 21);
    txt(clockStr(G.t), cx - 46, 21, 17, '#ffffff', 'left', null, 800);
    txt(PHASE_NAMES[G.phase], cx + 74, 21, 11, PHASE_COL[G.phase], 'right', null, 800);
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(cx - 72, 35, 144, 3);
    ctx.fillStyle = '#ffe45c'; ctx.fillRect(cx - 72, 35, 144 * progress(), 3);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; for (let i = 1; i < 4; i++) ctx.fillRect(cx - 72 + 36 * i - 0.5, 33, 1, 7);
    if (G.bannerT > 0 && G.state === 'play') {
      ctx.globalAlpha = clamp(G.bannerT, 0, 1);
      txt(G.banner, cx, 112, 30, PHASE_COL[G.phase], 'center', '#1b1626');
      txt(['THE MOUNTAINS WAKE UP', 'BRIGHT DAY - SNOWBALLS SPEED UP', 'DUSK - WATCH FOR THE RED GLOW', 'MAKE IT TO MIDNIGHT!'][G.phase], cx, 138, 12, '#ffffff', 'center', '#1b1626');
      ctx.globalAlpha = 1;
    }
    if (FINE && G.hintT > 0 && G.state === 'play') {
      ctx.globalAlpha = clamp(G.hintT, 0, 1);
      ctx.fillStyle = 'rgba(14,10,30,0.65)'; rrect(cx - 205, H - 28, 410, 20, 8); ctx.fill();
      txt('\u2190 \u2192 / A D move   SPACE / W jump   SHIFT dash   S shield   T teleport   P pause', cx, H - 18, 10, '#ffffff', 'center', null, 700);
      ctx.globalAlpha = 1;
    }
  }
  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(14,10,30,0.84)'; rrect(x, y, w, h, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(159,232,255,0.6)'; ctx.lineWidth = 2; rrect(x, y, w, h, 14); ctx.stroke();
  }
  function cardRects() {
    const n = G.cards.length, cw = 150, chh = 176, gap = 18, x0 = (W - (n * cw + (n - 1) * gap)) / 2;
    return G.cards.map((k, i) => ({ k, x: x0 + i * (cw + gap), y: 104, w: cw, h: chh }));
  }
  function cardAt(lx, ly) {
    const rs = cardRects();
    for (let i = 0; i < rs.length; i++) { const r = rs[i]; if (lx >= r.x && lx <= r.x + r.w && ly >= r.y && ly <= r.y + r.h) return i; }
    return -1;
  }
  function cardIcon(k, x, y) {
    ctx.save(); ctx.translate(x, y);
    if (k === 'dj') { ctx.fillStyle = '#7bdc3a'; for (const oy of [6, -10]) { ctx.beginPath(); ctx.moveTo(-16, oy + 8); ctx.lineTo(0, oy - 6); ctx.lineTo(16, oy + 8); ctx.lineTo(10, oy + 8); ctx.lineTo(0, oy); ctx.lineTo(-10, oy + 8); ctx.closePath(); ctx.fill(); } }
    else if (k === 'speed') { ctx.fillStyle = '#ffe45c'; ctx.beginPath(); ctx.moveTo(4, -20); ctx.lineTo(-10, 2); ctx.lineTo(0, 2); ctx.lineTo(-4, 20); ctx.lineTo(12, -4); ctx.lineTo(2, -4); ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillRect(-26, -6, 10, 2); ctx.fillRect(-28, 2, 12, 2); ctx.fillRect(-24, 10, 8, 2); }
    else if (k === 'shield') { glow(0, 0, 26, [120, 230, 255], 0.5); ctx.strokeStyle = '#bff6ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 18, 0, 6.283); ctx.stroke(); ctx.restore(); drawSprite(PL.stand, x - 6, y - 9, 1, false); return; }
    else { for (let i = 0; i < 12; i++) { const a = i * 0.7 + G.frame * 0.05, r = 4 + i * 1.5; ctx.fillStyle = i % 2 ? '#c8a0ff' : '#9fe8ff'; ctx.fillRect(Math.cos(a) * r - 2, Math.sin(a) * r - 2, 4, 4); } }
    ctx.restore();
  }
  function drawUpgrade() {
    ctx.fillStyle = 'rgba(8,6,20,0.6)'; fillView();
    txt('UPGRADE!', W / 2, 62, 30, '#ffe45c', 'center', '#1b1626');
    txt(FINE ? 'Pick one: click it, or press 1 / 2 / 3' : 'Tap a card to pick one', W / 2, 88, 12, '#ffffff', 'center', '#1b1626', 700);
    cardRects().forEach((r, i) => {
      const u = UPGRADES[r.k], selc = FINE && i === G.sel;
      ctx.fillStyle = selc ? 'rgba(80,40,190,0.94)' : 'rgba(30,22,60,0.94)'; rrect(r.x, r.y, r.w, r.h, 12); ctx.fill();
      ctx.strokeStyle = selc ? '#ffe45c' : 'rgba(159,232,255,0.8)'; ctx.lineWidth = selc ? 3 : 2; rrect(r.x, r.y, r.w, r.h, 12); ctx.stroke();
      if (FINE) txt(String(i + 1), r.x + 14, r.y + 16, 12, '#ffe45c', 'center', null, 800);
      cardIcon(r.k, r.x + r.w / 2, r.y + 52);
      txt(u.name, r.x + r.w / 2, r.y + 100, 14, '#ffffff', 'center', null, 800);
      txt(u.desc[0], r.x + r.w / 2, r.y + 124, 10, '#cfe9ff', 'center', null, 600);
      txt(u.desc[1], r.x + r.w / 2, r.y + 139, 10, '#cfe9ff', 'center', null, 600);
      if (u.max > 1) txt('LEVEL ' + (G.up[r.k] + 1) + ' / ' + u.max, r.x + r.w / 2, r.y + 160, 9, '#ffe45c', 'center', null, 800);
    });
  }
  function drawTitle() {
    ctx.fillStyle = 'rgba(8,6,20,0.35)'; fillView();
    ctx.save(); ctx.translate(W / 2, 64); ctx.rotate(-0.035);
    txt('SNOWBALL', 0, -16, 38, '#ffffff', 'center', '#7a1020');
    txt('DODGER', 0, 20, 34, '#ffe45c', 'center', '#7a1020');
    txt('\u2744 HOLIDAY EDITION \u2744', 0, 46, 13, '#9fe8ff', 'center', '#1b1626');
    ctx.restore();
    txt('Santa has to dodge the snowballs from sunrise to midnight!', W / 2, 128, 13, '#ffffff', 'center', '#1b1626', 700);
    panel(W / 2 - 175, 142, 350, 88);
    const lines = FINE
      ? ['\u2190 \u2192 or A / D  move     SHIFT  dash-step', 'SPACE / W / \u2191  jump', 'S / \u2193  shield     T  teleport     P / ESC  pause', 'Every 500 pts: pick an upgrade']
      : ['Drag left / right to run  \u2022  flick to dash', 'Tap anywhere to jump', 'SHIELD & TELEPORT buttons unlock via upgrades', 'Every 500 pts: pick an upgrade'];
    lines.forEach((l, i) => txt(l, W / 2, 158 + i * 19, 11, i === 3 ? '#ffe45c' : '#e6f4ff', 'center', null, 700));
    txt('BEST ' + G.hi, W / 2, 252, 14, '#ffe45c', 'center', '#1b1626');
    if ((G.frame >> 5) % 2 === 0) txt(FINE ? 'PRESS ENTER TO START' : 'TAP TO START', W / 2, 278, 18, '#ffffff', 'center', '#1b1626');
  }
  function drawEnd() {
    const won = G.state === 'win';
    ctx.fillStyle = won ? 'rgba(8,6,20,0.3)' : 'rgba(40,0,10,0.4)'; fillView();
    panel(W / 2 - 165, 70, 330, 196);
    txt(won ? 'YOU MADE IT!' : 'SPLAT! SNOWED OUT!', W / 2, 100, 26, won ? '#ffe45c' : '#ff6b8a', 'center', '#1b1626');
    txt(won ? 'You made it to midnight! Merry dodging!' : 'Nice try! Snowed under at ' + clockStr(G.t) + ' (' + PHASE_NAMES[G.phase].toLowerCase() + ')', W / 2, 130, 12, '#ffffff', 'center', null, 700);
    txt('SCORE ' + G.score, W / 2, 160, 22, '#ffffff', 'center', null, 800);
    txt((G.newBest ? 'NEW BEST! ' : 'BEST ') + G.hi, W / 2, 188, 15, '#ffe45c', 'center', null, 800);
    txt('Snowballs dodged ' + G.dodged + '    Super dodged ' + G.superDodged, W / 2, 212, 11, '#cfe9ff', 'center', null, 600);
    if (G.endT > 0.9 && (G.frame >> 5) % 2 === 0 && !window.DartDodgerBoard) txt(FINE ? 'PRESS ENTER TO PLAY AGAIN' : 'TAP TO PLAY AGAIN', W / 2, 242, 14, '#ffffff', 'center', null, 800);
  }
  function drawPause() {
    ctx.fillStyle = 'rgba(8,6,20,0.55)'; fillView();
    panel(W / 2 - 140, 110, 280, 110);
    txt('PAUSED', W / 2, 140, 28, '#ffe45c', 'center', '#1b1626');
    txt(rotateOn ? 'Rotate to landscape to continue' : (FINE ? 'Press P, Esc or Enter to resume' : 'Tap to resume'), W / 2, 174, 12, '#ffffff', 'center', null, 700);
    txt(clockStr(G.t) + '  \u2022  ' + PHASE_NAMES[G.phase] + '  \u2022  ' + G.score + ' pts', W / 2, 198, 11, '#9fe8ff', 'center', null, 700);
  }

  function render() {
    ctx.setTransform(KX, 0, 0, KY, OX * KX, OY * KY);
    ctx.imageSmoothingEnabled = false;
    drawSky();
    SNOW = G.state === 'title' ? 0.12 : 0.04 + 0.96 * progress();
    snowColors();
    drawRidge(SKY.far, L.far, 6, 80);
    drawRidge(SKY.mid, L.mid, 3, 56);
    drawTrees();
    drawNear();
    drawSnowBank();
    for (const e of E) drawEnemy(e);
    if (G.state !== 'title') drawPlayer();
    drawLampLight();
    for (const e of E) drawEnemyGlow(e);
    drawShield();
    drawBullets();
    drawFx();
    drawFlakes();
    if (window.DartDodgerBoard && window.DartDodgerBoard.onState) window.DartDodgerBoard.onState(G);
    if (G.state === 'title') drawTitle();
    else {
      drawHUD();
      if (G.state === 'upgrade') drawUpgrade();
      if (G.state === 'over' || G.state === 'win') drawEnd();
      if (G.paused) drawPause();
    }
    updateButtons();
  }
  const btnCache = {};
  function setBtn(k, cls, label) {
    const key = cls + '|' + label;
    if (btnCache[k] === key) return;
    btnCache[k] = key;
    const el = BTN[k];
    el.classList.remove('hide', 'locked', 'cool', 'ready', 'active');
    if (cls) el.classList.add(cls);
    BTN_TXT[k].textContent = label;
  }
  function updateButtons() {
    const show = G.state === 'play' || G.state === 'upgrade' || G.state === 'dying';
    BTN.pause.classList.toggle('hide', !show);
    if (!show) { setBtn('tp', 'hide', ''); setBtn('shield', 'hide', ''); return; }
    if (!G.up.tp) setBtn('tp', 'locked', 'LOCKED');
    else if (G.tpCd > 0) setBtn('tp', 'cool', Math.ceil(G.tpCd) + 's');
    else if (G.score < TP_COST) setBtn('tp', 'locked', 'NEED ' + TP_COST);
    else setBtn('tp', 'ready', '-' + TP_COST + ' PTS');
    if (!G.up.shield) setBtn('shield', 'locked', 'LOCKED');
    else if (G.shieldT > 0) setBtn('shield', 'active', 'ON ' + Math.ceil(G.shieldT) + 's');
    else if (G.shieldCd > 0) setBtn('shield', 'cool', Math.ceil(G.shieldCd) + 's');
    else setBtn('shield', 'ready', 'READY');
  }

  // ---------- main loop (fixed 60 Hz step) ----------
  const STEP = 1000 / 60;
  let last = performance.now(), acc = 0;
  function frame(now) {
    acc += Math.min(250, now - last); last = now;
    while (acc >= STEP) { update(DT); acc -= STEP; }
    render();
    requestAnimationFrame(frame);
  }

  computeLook(0.08);
  resize();
  if (DBG.auto) newGame();
  requestAnimationFrame(frame);

  // small hook for automated testing / debugging
  window.Rooftop = {
    G, P, E, B, ptrs, keys, newGame, endGame, useTeleport, useShield, safestX, clockStr, moveDir,
    layout() { return { W, H, OX, OY, KX, KY, hudPad: HUD_PAD, cw: cvs.width, ch: cvs.height, sw: cvs.clientWidth, sh: cvs.clientHeight }; },
    forceSuper(i) { const e = E.filter(x => x.active && x.inT >= 1)[i || 0]; if (e) { e.warn = 1.0; SFX.warn(); } return !!e; }
  };
})();
