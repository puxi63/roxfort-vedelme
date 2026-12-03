'use strict';
/*
 * Procedural art for "Roxfort védelmében".
 * Every sprite, terrain tile and effect is drawn with canvas paths; there are no image files.
 * Coordinate convention: a figure is drawn around its feet at (0, 0), y grows downward.
 */
const ART = (() => {
  const TAU = Math.PI * 2;
  const TILE = 40, CW = 960, CH = 600;
  const FS = 1.3; // global figure scale (towers, enemies, knights)
  // v2.0 second-half allies, new player spells and hero wands (js/art-allies2.js, loaded before this file)
  const A3 = typeof ART3 !== 'undefined' ? ART3 : null;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pickOne = a => a[Math.floor(Math.random() * a.length)];
  /* Graphics quality, set from index.html through ART.setQuality: 0 = low, 1 = medium, 2 = high.
   * Low: flat night tint instead of the light layer, no fog / clouds / grass / ambient life, half the spark counts,
   * a small particle cap, no tower idle extras and half-rate tower sprite refresh. Medium: half the ambient life,
   * no cloud shadows, half the fog banks. High: everything. */
  let Q = 2;
  const PART_CAP = [380, 900, 1400];
  const AMB_RATE = [0, 0.5, 1];
  const TOWER_REFRESH = [{ idle:1 / 6, busy:1 / 15 }, { idle:1 / 12, busy:1 / 30 }, { idle:1 / 12, busy:1 / 30 }];
  function setQuality(q) { Q = Math.max(0, Math.min(2, Math.round(+q) || 0)); }
  function quality() { return Q; }
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const easeOut = t => 1 - (1 - t) * (1 - t);
  const sfx = (n, o) => { if (typeof AUDIO !== 'undefined') AUDIO.sfx(n, o); };

  // Small deterministic RNG so shapes (trees, background) stay stable between frames.
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  // Lightens (amt > 0) or darkens (amt < 0) a #rgb / #rrggbb colour.
  function shade(hex, amt) {
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const n = parseInt(c, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round(r + (f - r) * p); g = Math.round(g + (f - g) * p); b = Math.round(b + (f - b) * p);
    return `rgb(${r},${g},${b})`;
  }
  function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, TAU); g.fill(); }
  function ellipse(g, x, y, rx, ry, rot) { g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU); g.fill(); }
  function line(g, x1, y1, x2, y2) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  function shadow(g, x, y, rx, ry) { g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, x, y, rx, ry); }
  // Radial glow sprites are rendered once per colour and then scaled (a gradient per call is slow).
  const glowCache = new Map();
  function glowSprite(color) {
    let c = glowCache.get(color);
    if (c) return c;
    if (glowCache.size > 300) glowCache.clear();
    c = document.createElement('canvas'); c.width = c.height = 96;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 96, 96);
    glowCache.set(color, c);
    return c;
  }
  // While an enemy figure is rendered into its sprite cache, glows are recorded here (canvas-pixel coordinates)
  // instead of being baked, so they get no outline and can be replayed additively on every frame.
  let glowSink = null;
  function glow(g, x, y, r, color, alpha) {
    if (r <= 0) return;
    if (glowSink && g === glowSink.g) {
      const m = g.getTransform();
      glowSink.list.push({ x:m.a * x + m.c * y + m.e, y:m.b * x + m.d * y + m.f, r:r * Math.hypot(m.a, m.b), color, a:alpha == null ? 1 : alpha });
      return;
    }
    const a = alpha == null ? 1 : Math.max(0, alpha);
    if (a > 0) { g.globalAlpha = Math.min(1, a); g.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2); }
    g.globalAlpha = 1;
  }
  function star(g, x, y, r, rot) {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = (rot || 0) + i * Math.PI / 4, rr = i % 2 ? r * 0.4 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.fill();
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function posAtPath(path, d) {
    d = Math.max(0, Math.min(d, path.len));
    for (const s of path.segs) if (d <= s.s + s.l) { const t = (d - s.s) / s.l; return { x:s.a.x + (s.b.x - s.a.x) * t, y:s.a.y + (s.b.y - s.a.y) * t }; }
    return path.pts[path.pts.length - 1];
  }

  // Soft blob sprite used for fog and cloud shadows (pre-rendered once per colour for speed).
  const tinted = {};
  function blobSprite(color) {
    if (tinted[color]) return tinted[color];
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, 256, 256);
    tinted[color] = c; return c;
  }

  /* ================= Terrain pieces ================= */
  // Trees (drawPine / drawOak) are cached sprites, see the battle background section.
  function drawRock(g, x, y, s, R) {
    shadow(g, x + 3, y + 3, 11 * s, 5 * s);
    const P = [[x - 10 * s, y + 2], [x - 7 * s, y - 7 * s], [x + 1 * s, y - 10 * s], [x + 9 * s, y - 5 * s], [x + 10 * s, y + 2]];
    g.fillStyle = 'rgba(12,12,14,.75)'; poly(g, P.map(([a, b]) => [a + (a - x) * 0.1 + 0.4, b + (b - y) * 0.1 + 0.6]));
    g.fillStyle = '#6b6a66'; poly(g, P);
    g.fillStyle = '#4e4d4a'; poly(g, [[x + 1 * s, y - 10 * s], [x + 9 * s, y - 5 * s], [x + 10 * s, y + 2], [x + 3 * s, y + 2], [x + 3 * s, y - 3 * s]]);
    g.fillStyle = '#8f8e88'; poly(g, [[x - 7 * s, y - 7 * s], [x + 1 * s, y - 10 * s], [x + 3 * s, y - 3 * s], [x - 5 * s, y - 2 * s]]);
    g.strokeStyle = 'rgba(220,225,235,.35)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x - 9 * s, y); g.lineTo(x - 7 * s, y - 7 * s); g.lineTo(x + 1 * s, y - 10 * s); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.6; line(g, x - 2 * s, y - 2 * s, x + 2 * s, y + 1);
    if (R() < 0.5) { g.fillStyle = '#4f6b35'; ellipse(g, x - 3 * s, y - 6 * s, 4 * s, 2 * s); g.fillStyle = '#6a8a45'; ellipse(g, x - 4 * s, y - 6.6 * s, 2 * s, 1 * s); }
  }
  function drawBush(g, x, y, s, R) {
    shadow(g, x + 2, y + 2, 10 * s, 4 * s);
    const base = '#2e5226', B = [];
    for (let i = 0; i < 5; i++) B.push([x + (R() - 0.5) * 12 * s, y - 5 * s + (R() - 0.5) * 5 * s, (4.5 + R() * 3) * s]);
    g.fillStyle = 'rgba(8,16,8,.8)'; for (const [bx, by, r] of B) circle(g, bx + 0.4, by + 0.8, r + 1);
    for (const [bx, by, r] of B) { g.fillStyle = shade(base, (R() - 0.5) * 0.25); circle(g, bx, by, r); }
    for (const [bx, by, r] of B) { g.fillStyle = shade(base, 0.18); circle(g, bx - r * 0.3, by - r * 0.35, r * 0.45); }
    if (R() < 0.4) { g.fillStyle = '#b33'; for (let i = 0; i < 5; i++) circle(g, x + (R() - 0.5) * 12 * s, y - 6 * s + (R() - 0.5) * 6 * s, 1.2); }
  }
  // Hagrid's pumpkin patch is a book detail, used as decoration.
  function drawPumpkin(g, x, y, s) {
    shadow(g, x + 2, y + 2, 8 * s, 3 * s);
    g.fillStyle = '#c8661c'; ellipse(g, x, y - 4 * s, 8 * s, 6 * s);
    g.strokeStyle = '#8a4310'; g.lineWidth = 1;
    g.beginPath(); g.ellipse(x, y - 4 * s, 3 * s, 6 * s, 0, 0, TAU); g.stroke();
    g.fillStyle = '#3d5a1c'; g.fillRect(x - 1, y - 12 * s, 2, 3 * s);
  }
  function drawStand(g, x, y, w, color, time) {
    // Quidditch spectator stand: a wooden tower with a house-coloured canopy and a waving pennant.
    g.fillStyle = '#4b3724'; g.fillRect(x, y - 30, w, 30);
    g.fillStyle = '#5d4630'; for (let i = 0; i < 4; i++) g.fillRect(x + 2, y - 28 + i * 7, w - 4, 3);
    g.fillStyle = color; g.beginPath(); g.moveTo(x - 3, y - 30); g.lineTo(x + w / 2, y - 44); g.lineTo(x + w + 3, y - 30); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.15)'; g.beginPath(); g.moveTo(x - 3, y - 30); g.lineTo(x + w / 2, y - 44); g.lineTo(x + w / 2, y - 30); g.closePath(); g.fill();
    const px = x + w / 2, py = y - 44;
    g.strokeStyle = '#222'; g.lineWidth = 1; line(g, px, py, px, py - 9);
    g.fillStyle = color; g.beginPath(); g.moveTo(px, py - 9);
    for (let i = 1; i <= 5; i++) g.lineTo(px + i * 2.4, py - 9 + i * 0.5 + Math.sin(time * 7 + i + x) * 1.2);
    g.lineTo(px, py - 4); g.closePath(); g.fill();
  }
  function drawHoop(g, x, y, h, sway) {
    shadow(g, x + 4, y + 2, 6, 3);
    g.strokeStyle = '#c9a54a'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + sway * 0.3, y - h / 2, x + sway, y - h); g.stroke();
    g.lineWidth = 3; g.beginPath(); g.ellipse(x + sway, y - h - 9, 8, 9, 0, 0, TAU); g.stroke();
    g.strokeStyle = 'rgba(255,240,180,.5)'; g.lineWidth = 1; g.beginPath(); g.ellipse(x + sway - 1, y - h - 10, 6, 7, 0, 0, TAU); g.stroke();
  }
  function drawTorchPost(g, x, y) {
    shadow(g, x + 2, y + 1, 4, 2);
    g.fillStyle = '#3a2a1a'; g.fillRect(x - 1.5, y - 18, 3, 18);
    g.fillStyle = '#2a2a2a'; g.fillRect(x - 3, y - 20, 6, 3);
  }


  /* ================= Theme pieces (three-act maps) ================= */
  const HOUSE_COLS = { gryffindor:['#8e1b1b', '#d9a520'], slytherin:['#1e5a32', '#c0c4c8'], ravenclaw:['#1e3a7a', '#b08d57'], hufflepuff:['#d9a520', '#1a1a1a'] };
  const HOUSE_LIST = ['gryffindor', 'slytherin', 'ravenclaw', 'hufflepuff'];
  const pickR = (R, a) => a[Math.floor(R() * a.length)];
  function poly(g, pts) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill(); }
  // Off-screen sprite: fn(g) draws around the anchor (ox, oy); the extra info it returns is merged into the sprite.
  function makeSprite(w, h, ox, oy, fn) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.translate(ox, oy);
    const info = fn(g) || {};
    return Object.assign({ c, ox, oy }, info);
  }

  // Hogsmeade-style crooked house: leaning walls, a steep roof, warm lit windows and a chimney.
  function houseSprite(seed) {
    return makeSprite(84, 116, 42, 108, g => {
      const R = rng(seed);
      const w = 28 + R() * 10, h = 20 + R() * 9, lean = (R() - 0.5) * 5, roofH = 26 + R() * 12, apex = (R() - 0.5) * 7;
      const wall = pickR(R, ['#8a7f70', '#a89a80', '#7a6e60', '#b0a48c', '#6e6458', '#9a8a74']);
      const roof = pickR(R, ['#3a3e4c', '#46404a', '#4a3a30', '#343a40', '#3e3430']);
      const L = -w / 2, Rt = w / 2, top = -h;
      const xAt = (x, y) => x + lean * (-y / h); // follows the lean of the walls
      shadow(g, 5, 1, w * 0.65, 5);
      g.fillStyle = wall; poly(g, [[L, 0], [Rt, 0], [Rt + lean, top], [L + lean, top]]);
      g.fillStyle = 'rgba(0,0,0,.2)'; poly(g, [[Rt - w * 0.28, 0], [Rt, 0], [Rt + lean, top], [Rt - w * 0.28 + lean, top]]);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(L, -2, w, 2);
      if (R() < 0.5) { // timber framing
        g.strokeStyle = '#3a2a1c'; g.lineWidth = 1.6;
        for (const fx of [L + 1.5, 0, Rt - 1.5]) line(g, fx, 0, xAt(fx, top), top);
        const my = -h * 0.55;
        line(g, xAt(L, my), my, xAt(Rt, my), my);
        g.lineWidth = 1.1; line(g, xAt(L + 1.5, my), my, xAt(L + w * 0.3, top), top); line(g, xAt(Rt - 1.5, my), my, xAt(Rt - w * 0.3, top), top);
      } else { // stone courses
        g.fillStyle = 'rgba(0,0,0,.14)';
        let row = 0;
        for (let y = -5; y > top; y -= 5, row++) for (let x = L + (row % 2 ? 0 : 4); x < Rt - 2; x += 8) g.fillRect(xAt(x, y), y, 7, 1);
      }
      const dx = (R() - 0.5) * w * 0.35;
      g.fillStyle = '#2e1e12'; g.beginPath(); g.moveTo(dx - 4, 0); g.lineTo(dx - 4, -9); g.arc(dx, -9, 4, Math.PI, 0); g.lineTo(dx + 4, 0); g.closePath(); g.fill();
      g.fillStyle = '#d8b050'; circle(g, dx + 2, -5, 0.7);
      const win = (x, y, ww, wh) => {
        x = xAt(x, y);
        g.fillStyle = '#2a1e14'; g.fillRect(x - ww / 2 - 1, y - wh - 1, ww + 2, wh + 2);
        g.fillStyle = '#ffc860'; g.fillRect(x - ww / 2, y - wh, ww, wh);
        g.fillStyle = '#fff0b8'; g.fillRect(x - ww / 2 + 0.5, y - wh + 0.5, ww / 2 - 1, wh / 2 - 1);
        g.fillStyle = '#2a1e14'; g.fillRect(x - 0.5, y - wh, 1, wh); g.fillRect(x - ww / 2, y - wh / 2 - 0.5, ww, 1);
      };
      const side = dx > 0 ? -1 : 1, gx = dx + side * w * 0.3;
      win(gx, -8, 6, 6);
      if (h > 24) { win(-w * 0.22, top + 10, 5, 5); win(w * 0.22, top + 10, 5, 5); }
      // Chimney (drawn first, the roof covers its foot)
      const ax = apex + lean, ay = top - roofH;
      const roofY = x => { const bx = x < ax ? L - 4 + lean : Rt + 4 + lean; return top - roofH * (1 - Math.abs(x - ax) / Math.abs(bx - ax)); };
      const cx = ax + (R() < 0.5 ? -1 : 1) * w * (0.22 + R() * 0.1);
      const ctop = roofY(cx) - 9 - R() * 6, ctl = (R() - 0.5) * 1.5;
      g.fillStyle = '#5a4a3e'; poly(g, [[cx - 3.5, roofY(cx) + 5], [cx + 3.5, roofY(cx) + 5], [cx + 3.5 + ctl, ctop], [cx - 3.5 + ctl, ctop]]);
      g.fillStyle = '#3e322a'; g.fillRect(cx - 4.5 + ctl, ctop - 2, 9, 2.5);
      // Steep, slightly sagging roof with shingle rows
      g.fillStyle = roof;
      g.beginPath(); g.moveTo(L - 4 + lean, top + 1); g.quadraticCurveTo((L + ax) / 2 + 1.5, (top + ay) / 2 + 2, ax, ay);
      g.quadraticCurveTo((Rt + ax) / 2 - 1.5, (top + ay) / 2 + 2, Rt + 4 + lean, top + 1); g.closePath(); g.fill();
      g.save(); g.clip();
      g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 0.8;
      for (let y = top - 2; y > ay; y -= 3.4) line(g, L - 6 + lean, y, Rt + 6 + lean, y);
      g.fillStyle = 'rgba(0,0,0,.22)'; poly(g, [[ax, ay], [Rt + 6 + lean, top + 2], [ax + 2, top + 2]]);
      g.fillStyle = 'rgba(255,255,255,.07)'; poly(g, [[ax, ay], [L - 6 + lean, top + 2], [ax - 4, top + 2]]);
      g.restore();
      if (roofH > 30 && R() < 0.7) { // dormer window
        const wx = ax + (cx < ax ? 4 : -4), wy = top - roofH * 0.3;
        g.fillStyle = roof; poly(g, [[wx - 5, wy + 1], [wx + 5, wy + 1], [wx, wy - 10]]);
        g.fillStyle = '#2a1e14'; g.fillRect(wx - 3, wy - 5, 6, 6); g.fillStyle = '#ffc860'; g.fillRect(wx - 2, wy - 4, 4, 4);
      }
      return { chimney:{ x:cx + ctl, y:ctop - 3 }, glow:{ x:xAt(gx, -11), y:-11 } };
    });
  }

  let lampSpr = null;
  // Hogsmeade street lamp (iron post with a lantern); the light itself is drawn in the light pass.
  function lampSprite() {
    if (lampSpr) return lampSpr;
    lampSpr = makeSprite(26, 56, 13, 52, g => {
      shadow(g, 2, 1, 5, 2);
      g.fillStyle = '#24242a'; g.fillRect(-3, -3, 6, 3); g.fillRect(-1.2, -35, 2.4, 33); g.fillRect(-2, -37, 4, 2);
      g.fillStyle = '#1c1c22'; poly(g, [[-4.5, -37], [4.5, -37], [3, -46], [-3, -46]]);
      g.fillStyle = '#ffd27a'; poly(g, [[-3.4, -38], [3.4, -38], [2.2, -45], [-2.2, -45]]);
      g.fillStyle = '#fff2c0'; g.fillRect(-1, -44, 2, 5);
      g.fillStyle = '#1c1c22'; g.fillRect(-0.4, -45, 0.8, 7); poly(g, [[-5, -46], [5, -46], [0, -50]]);
    });
    return lampSpr;
  }

  // Courtyard column, intact or broken (with a fallen drum beside it).
  function pillarSprite(seed) {
    return makeSprite(60, 92, 26, 86, g => {
      const R = rng(seed), broken = R() < 0.5, H = broken ? 26 + R() * 10 : 54;
      shadow(g, 4, 1, 12, 4);
      if (broken) {
        g.save(); g.translate(15, -3); g.rotate(0.15);
        g.fillStyle = '#7e7a72'; g.fillRect(-8, -5, 16, 10); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(-8, 2, 16, 3);
        g.fillStyle = '#a29e94'; ellipse(g, 8, 0, 2.5, 5);
        g.restore();
      }
      g.fillStyle = '#7a766e'; g.fillRect(-10, -6, 20, 6); g.fillStyle = '#9c988e'; g.fillRect(-10, -7, 20, 2);
      g.fillStyle = '#8e8a80'; g.fillRect(-6.5, -6 - H, 13, H);
      g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(1.5, -6 - H, 5, H);
      g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(-5.5, -6 - H, 2, H);
      g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.7; for (const fx of [-3, 0, 3]) line(g, fx, -6, fx, -6 - H);
      if (broken) {
        g.fillStyle = '#8e8a80'; poly(g, [[-6.5, -6 - H], [-3, -10 - H], [0, -7 - H], [2.5, -12 - H], [6.5, -8 - H], [6.5, -6 - H]]);
        g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 0.8; line(g, -2, -6 - H, 1, -H + 4);
      } else {
        g.fillStyle = '#9c988e'; g.fillRect(-9, -64, 18, 5); g.fillStyle = '#7a766e'; g.fillRect(-8, -59, 16, 2);
        g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(-9, -61, 18, 1);
      }
      g.fillStyle = 'rgba(70,100,50,.45)'; ellipse(g, -4, -8, 3, 1.5);
    });
  }

  // A stone suit of armour on a plinth, hands resting on a sword.
  function statueSprite(seed) {
    return makeSprite(48, 100, 24, 94, g => {
      const R = rng(seed), st = '#8f8b82', dk = '#6c6962', lt = '#b0aca2';
      shadow(g, 4, 1, 14, 4);
      g.fillStyle = dk; g.fillRect(-12, -12, 24, 12); g.fillStyle = st; g.fillRect(-12, -11, 12, 11); g.fillStyle = lt; g.fillRect(-13, -14, 26, 3);
      g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.7; g.strokeRect(-9, -9, 18, 6);
      g.translate(0, -14);
      g.fillStyle = dk; g.fillRect(-5, -14, 4, 14); g.fillRect(1, -14, 4, 14);
      g.fillStyle = st; g.fillRect(-6, -1.5, 5.5, 2); g.fillRect(0.5, -1.5, 5.5, 2);
      g.fillStyle = st; poly(g, [[-7, -30], [7, -30], [6, -14], [-6, -14]]);
      g.fillStyle = 'rgba(0,0,0,.2)'; poly(g, [[1, -30], [7, -30], [6, -14], [1, -14]]);
      g.fillStyle = lt; g.fillRect(-5, -28, 2.5, 10);
      g.strokeStyle = 'rgba(0,0,0,.25)'; line(g, -6.5, -18, 6.5, -18); line(g, -6.5, -16, 6.5, -16);
      g.fillStyle = lt; ellipse(g, -8, -29, 3.6, 2.6); ellipse(g, 8, -29, 3.6, 2.6);
      g.fillStyle = st; g.beginPath(); g.arc(0, -36, 5, Math.PI, TAU); g.lineTo(5, -31); g.lineTo(-5, -31); g.closePath(); g.fill();
      g.fillStyle = '#2a2826'; g.fillRect(-3.5, -36, 7, 1.2);
      g.fillStyle = lt; g.fillRect(-0.6, -43, 1.2, 4);
      g.fillStyle = '#a8a49a'; g.fillRect(-1, -24, 2, 22); g.fillStyle = dk; g.fillRect(-4.5, -25, 9, 2); g.fillStyle = st; circle(g, 0, -27, 2.4);
      g.strokeStyle = st; g.lineWidth = 2.6; g.lineCap = 'round'; line(g, -7, -28, -2, -26); line(g, 7, -28, 2, -26);
      g.strokeStyle = 'rgba(30,25,20,.45)'; g.lineWidth = 0.6; line(g, 3, -22, 5, -17); line(g, 5, -17, 4, -15);
      if (R() < 0.6) { g.fillStyle = 'rgba(80,110,55,.5)'; ellipse(g, -3, -1, 3, 1.4); }
    });
  }

  // A house banner on an iron stand, waving gently.
  function drawHouseBanner(g, x, y, house, time, ph) {
    const cols = HOUSE_COLS[house], top = y - 45, len = 28, w = 15, sw = Math.sin(time * 1.8 + ph) * 1.6;
    shadow(g, x + 2, y + 1, 8, 2.5);
    g.fillStyle = '#26262c'; g.fillRect(x - 5, y - 2, 10, 2); g.fillRect(x - 0.9, y - 46, 1.8, 45); g.fillRect(x - 9, y - 47, 18, 1.8);
    g.fillStyle = '#c9a54a'; circle(g, x - 9, y - 46, 1.2); circle(g, x + 9, y - 46, 1.2); circle(g, x, y - 48, 1.4);
    g.fillStyle = cols[0];
    g.beginPath(); g.moveTo(x - w / 2, top); g.lineTo(x + w / 2, top);
    g.quadraticCurveTo(x + w / 2 + sw * 0.5, top + len * 0.6, x + w / 2 + sw, top + len);
    g.lineTo(x + sw, top + len - 5); g.lineTo(x - w / 2 + sw, top + len);
    g.quadraticCurveTo(x - w / 2 + sw * 0.5, top + len * 0.6, x - w / 2, top); g.fill();
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + 2, top, w / 2 - 2, len - 6);
    g.fillStyle = cols[1]; g.fillRect(x - w / 2, top, w, 2.2);
    const cx = x + sw * 0.45, cy = top + 11;
    g.beginPath(); g.moveTo(cx - 4, cy - 4); g.lineTo(cx + 4, cy - 4); g.lineTo(cx + 4, cy + 1); g.quadraticCurveTo(cx + 3, cy + 4, cx, cy + 6); g.quadraticCurveTo(cx - 3, cy + 4, cx - 4, cy + 1); g.closePath(); g.fill();
    g.fillStyle = cols[0]; circle(g, cx, cy, 1.4);
  }

  // Baked low decor
  function drawBarrels(g, x, y, R) {
    const one = (bx, by, s) => {
      shadow(g, bx + 2, by + 1, 6 * s, 2.5 * s);
      g.fillStyle = '#6a4626'; g.beginPath(); g.moveTo(bx - 5 * s, by); g.quadraticCurveTo(bx - 6.5 * s, by - 6 * s, bx - 5 * s, by - 12 * s);
      g.lineTo(bx + 5 * s, by - 12 * s); g.quadraticCurveTo(bx + 6.5 * s, by - 6 * s, bx + 5 * s, by); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(bx + 1.5 * s, by - 12 * s, 3.5 * s, 12 * s);
      g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.6; for (const sx of [-2.5, 0, 2.5]) line(g, bx + sx * s, by - 12 * s, bx + sx * s, by);
      g.fillStyle = '#2e2e30'; g.fillRect(bx - 5.8 * s, by - 3.5 * s, 11.6 * s, 1.3 * s); g.fillRect(bx - 5.8 * s, by - 9.5 * s, 11.6 * s, 1.3 * s);
      g.fillStyle = '#8a6038'; ellipse(g, bx, by - 12 * s, 5 * s, 1.8 * s);
      g.fillStyle = '#5a3a1e'; ellipse(g, bx, by - 12 * s, 3.6 * s, 1.1 * s);
    };
    one(x - 6, y - 2, 1); one(x + 6, y, 1.05);
    if (R() < 0.5) one(x, y - 12, 0.9);
  }
  function drawFence(g, x, y, R) {
    const w = 34, x0 = x - w / 2;
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x0, y, w, 2);
    g.strokeStyle = '#4e3a26'; g.lineWidth = 1.8;
    line(g, x0, y - 4, x0 + w, y - 5 + (R() - 0.5) * 2); line(g, x0, y - 10, x0 + w, y - 10 + (R() - 0.5) * 3);
    for (let i = 0; i < 5; i++) {
      const px = x0 + i * w / 4, lean = (R() - 0.5) * 2.4, h = 13 + R() * 3;
      g.fillStyle = '#5e4630'; poly(g, [[px - 1.6, y + 1], [px + 1.6, y + 1], [px + 1.6 + lean, y - h], [px + lean, y - h - 2], [px - 1.6 + lean, y - h]]);
      g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(px - 1.4 + lean * 0.5, y - h + 1, 0.8, h - 2);
    }
  }
  function drawRubble(g, x, y, R) {
    g.globalAlpha = 0.5; g.drawImage(blobSprite('#2a2620'), x - 20, y - 10, 40, 16); g.globalAlpha = 1;
    if (R() < 0.6) { g.save(); g.translate(x + (R() - 0.5) * 8, y - 4); g.rotate((R() - 0.5) * 1.2); g.fillStyle = '#4a3220'; g.fillRect(-13, -2, 26, 4); g.fillStyle = '#1e140c'; g.fillRect(8, -2, 5, 4); g.restore(); }
    for (let i = 0; i < 8; i++) {
      const bx = x + (R() - 0.5) * 24, by = y - R() * 8, sz = 2.5 + R() * 4.5;
      g.save(); g.translate(bx, by); g.rotate((R() - 0.5) * 0.8);
      g.fillStyle = shade('#7d7870', (R() - 0.5) * 0.3); g.fillRect(-sz, -sz * 0.8, sz * 2, sz * 1.6);
      g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(-sz, -sz * 0.8, sz * 2, sz * 0.45);
      g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(-sz, sz * 0.4, sz * 2, sz * 0.4);
      g.restore();
    }
    g.fillStyle = 'rgba(160,150,135,.5)'; for (let i = 0; i < 10; i++) circle(g, x + (R() - 0.5) * 30, y + (R() - 0.5) * 8, 0.8 + R());
  }
  // A long house table with benches, golden plates and goblets (book: the Great Hall's golden plates).
  function drawTable(g, x, y, len, R) {
    const x0 = x - len / 2;
    g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x0 + 2, y - 2, len, 5);
    g.fillStyle = '#3e2a18'; g.fillRect(x0 + 2, y - 23, len - 4, 4);
    g.fillStyle = '#5a3c22'; g.fillRect(x0, y - 18, len, 11);
    g.fillStyle = '#6e4c2c'; g.fillRect(x0, y - 18, len, 2);
    g.fillStyle = '#3a2614'; g.fillRect(x0, y - 7, len, 2.5);
    g.fillStyle = '#2a1c10'; g.fillRect(x0 + 3, y - 4.5, 2, 4); g.fillRect(x0 + len - 5, y - 4.5, 2, 4);
    g.fillStyle = '#4a321c'; g.fillRect(x0 + 2, y - 2.5, len - 4, 3);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.6; for (let yy = y - 15; yy < y - 7; yy += 3) line(g, x0, yy, x0 + len, yy);
    for (let px = x0 + 5; px < x0 + len - 3; px += 8) {
      for (const row of [-15.5, -10.5]) {
        const py = y + row + (R() - 0.5);
        if (R() < 0.75) { g.fillStyle = '#d8c070'; ellipse(g, px, py, 2.6, 1.3); g.fillStyle = '#f0e0a0'; ellipse(g, px - 0.4, py - 0.2, 1.5, 0.7); }
        if (R() < 0.35) { g.fillStyle = '#e8c050'; g.fillRect(px + 2.5, py - 3, 1.6, 3); g.fillStyle = '#fff4c0'; g.fillRect(px + 2.6, py - 3, 0.6, 1.2); }
      }
      if (R() < 0.12) { g.fillStyle = '#c86a20'; ellipse(g, px, y - 13, 2.6, 1.8); }
    }
  }
  // Floor under a cluster of floating candles: a warm light pool and a few wax drips.
  function drawCandleStand(g, x, y) {
    g.globalAlpha = 0.3; g.drawImage(glowSprite('rgba(255,190,100,.9)'), x - 22, y - 12, 44, 22); g.globalAlpha = 1;
    g.fillStyle = '#e8dcc0'; for (let i = 0; i < 4; i++) ellipse(g, x - 6 + i * 4, y - 1 + (i % 2), 1.6, 0.9);
  }
  // Animated fire (courtyard debris); drawn in the additive light pass.
  function drawFireFx(g, f, time) {
    const fl = Math.sin(time * 12 + f.ph) * 0.5 + Math.sin(time * 19 + f.ph * 2) * 0.5;
    glow(g, f.x, f.y - 4, 26 * f.s, 'rgba(255,130,40,.9)', 0.35 + fl * 0.06);
    for (let i = -1; i <= 1; i++) {
      const h = (10 + Math.sin(time * 9 + f.ph + i * 2) * 3) * f.s * (i ? 0.7 : 1), bx = f.x + i * 3.2 * f.s;
      g.fillStyle = i ? 'rgba(255,120,30,.75)' : 'rgba(255,200,90,.85)';
      g.beginPath(); g.moveTo(bx - 2.6 * f.s, f.y); g.quadraticCurveTo(bx + Math.sin(time * 11 + i + f.ph) * 2, f.y - h * 0.6, bx + Math.sin(time * 7 + i) * 1.5, f.y - h);
      g.quadraticCurveTo(bx + 1, f.y - h * 0.4, bx + 2.6 * f.s, f.y); g.fill();
    }
  }
  // Torch flame with a soft glow (additive pass).
  function torchFlame(g, x, y, ph, time, green) {
    glow(g, x, y, 34, green ? 'rgba(80,255,140,.9)' : 'rgba(255,150,60,.9)', 0.22 + Math.sin(time * 11 + ph) * 0.05);
    g.fillStyle = green ? '#b0ffc8' : '#ffd27a'; g.globalAlpha = 0.9;
    g.beginPath(); g.moveTo(x - 2.5, y + 1); g.quadraticCurveTo(x + Math.sin(time * 13 + ph) * 1.5, y - 9, x + 2.5, y + 1); g.fill();
    g.globalAlpha = 1;
  }

  // Ground textures for the themed maps (baked once). keep(x, y) limits the work to the road tiles.
  function flagstones(g, R, base, sw, sh, keep, gap) {
    g.fillStyle = shade(base, gap == null ? -0.35 : gap); g.fillRect(0, 0, CW, CH);
    for (let y = 0, row = 0; y < CH; y += sh, row++) {
      let x = -(row % 2 ? sw * 0.5 : 0) - R() * sw * 0.3;
      while (x < CW) {
        const ww = sw * (0.7 + R() * 0.6);
        if (!keep || keep(x + ww / 2, y + sh / 2)) {
          g.fillStyle = shade(base, (R() - 0.5) * 0.2); g.fillRect(x + 1, y + 1, ww - 2, sh - 2);
          g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x + 1, y + 1, ww - 2, 1.5);
        }
        x += ww;
      }
    }
  }
  function cobbles(g, R, base, keep) {
    g.fillStyle = shade(base, -0.35); g.fillRect(0, 0, CW, CH);
    for (let y = 0, row = 0; y < CH; y += 6.5, row++) {
      let x = -(row % 2 ? 4 : 0);
      while (x < CW) {
        const ww = 6 + R() * 3.5;
        if (keep(x, y)) {
          g.fillStyle = shade(base, (R() - 0.5) * 0.3); roundRect(g, x + 0.6, y + 0.6, ww - 1.2, 5.3, 2.2); g.fill();
          g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x + 1.6, y + 1.2, ww - 3.5, 1);
        }
        x += ww;
      }
    }
  }
  // Wooden planks inside a rectangle, running horizontally or vertically (ph = plank width).
  function planks(g, R, base, x0, y0, w, h, ph, vertical) {
    const L = vertical ? h : w, W = vertical ? w : h, a0 = vertical ? y0 : x0, b0 = vertical ? x0 : y0;
    const rect = (a, b, la, lb) => vertical ? g.fillRect(b, a, lb, la) : g.fillRect(a, b, la, lb);
    g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
    g.fillStyle = shade(base, -0.45); rect(a0, b0, L, W);
    for (let b = b0; b < b0 + W; b += ph) {
      let a = a0 - R() * 120;
      while (a < a0 + L) {
        const len = 70 + R() * 110;
        g.fillStyle = shade(base, (R() - 0.5) * 0.22); rect(a + 0.5, b + 0.6, len - 1, ph - 1.2);
        g.fillStyle = 'rgba(0,0,0,.12)'; for (let k = 0; k < 2; k++) rect(a + 4 + R() * 10, b + 2 + R() * (ph - 4), len * (0.4 + R() * 0.4), 0.6);
        g.fillStyle = 'rgba(255,255,255,.05)'; rect(a + 0.5, b + 0.6, len - 1, 1);
        g.fillStyle = 'rgba(20,12,6,.6)'; rect(a + 2, b + 2, 1, 1); rect(a + 2, b + ph - 3, 1, 1);
        a += len;
      }
    }
    g.restore();
  }

  /* ================= Battle background ================= */
  // Map themes (B.map.theme; missing = park). ground / road: the texture styles; grassy: tufts, flowers and the entry
  // forest edge; light: torch posts, street lamps, green torches (Chamber) or none along the road.
  const THEME = {
    park:      { ground:'grass', road:'dirt', grassy:true, light:'torch' },
    village:   { ground:'grass', road:'cobbles', grassy:true, light:'lamp' },
    courtyard: { ground:'court', road:'flag', light:'torch' },
    hall:      { ground:'hall', road:'planks', light:'none' },
    station:   { ground:'grass', road:'cobbles', grassy:true, light:'lamp', gravel:true },
    square:    { ground:'plaza', road:'flag', light:'lamp' },
    hut:       { ground:'grass', road:'dirt', grassy:true, light:'torch', wild:true },
    willow:    { ground:'grass', road:'dirt', grassy:true, light:'torch', wild:true },
    deepforest:{ ground:'forest', road:'dirt', forest:true, light:'torch' },
    boathouse: { ground:'grass', road:'gravel', grassy:true, light:'lamp' },
    bridge:    { ground:'rock', road:'dirt', light:'torch' },
    chamber:   { ground:'slate', road:'slab', light:'green' },
  };
  if (typeof ART2 !== 'undefined') Object.assign(THEME, ART2.THEME); // the js/art-themes2.js themes (ministry, manor, dragon)
  const themeOf = B => THEME[B.map.theme || 'park'] || THEME.park;
  // Mixes two #rrggbb colours (t = 0..1 toward b) into an rgb() string.
  function mix(a, b, t) {
    const p = h => { let c = h.replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join(''); const n = parseInt(c, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const A = p(a), C = p(b);
    return `rgb(${Math.round(A[0] + (C[0] - A[0]) * t)},${Math.round(A[1] + (C[1] - A[1]) * t)},${Math.round(A[2] + (C[2] - A[2]) * t)})`;
  }
  // Soft tonal patches (blob sprites) over the whole ground.
  function tonalPatches(g, R, cols, n, rMin, rMax, aMin, aMax) {
    for (let i = 0; i < n; i++) {
      const r = rMin + R() * (rMax - rMin);
      g.globalAlpha = aMin + R() * (aMax - aMin);
      g.drawImage(blobSprite(cols[Math.floor(R() * cols.length)]), R() * CW - r, R() * CH - r * 0.7, r * 2, r * 1.4);
    }
    g.globalAlpha = 1;
  }
  // Grass: broad light/dark/dry patches, clumps and thousands of short blades (batched strokes), moonlit from the upper left.
  function grassGround(g, R, base, wild) {
    g.fillStyle = base; g.fillRect(0, 0, CW, CH);
    tonalPatches(g, R, [shade(base, 0.14), shade(base, -0.2), shade(base, -0.28), mix(base, '#8a8040', 0.35)], 28, 60, 170, 0.2, 0.45);
    for (let i = 0; i < 1300; i++) {
      g.globalAlpha = 0.3 + R() * 0.3; g.fillStyle = shade(base, (R() - 0.5) * 0.34);
      ellipse(g, R() * CW, R() * CH, 3 + R() * 12, 2 + R() * 6);
    }
    const cols = [shade(base, -0.32), shade(base, 0.1), shade(base, 0.28)];
    for (let b = 0; b < 3; b++) {
      g.strokeStyle = cols[b]; g.lineWidth = b === 2 ? 0.8 : 1; g.globalAlpha = b === 2 ? 0.45 : 0.6; g.beginPath();
      for (let i = 0, n = wild ? 1700 : 1300; i < n; i++) { const x = R() * CW, y = R() * CH, h = 2 + R() * (wild ? 6 : 4); g.moveTo(x, y); g.lineTo(x + (R() - 0.6) * 2.5, y - h); }
      g.stroke();
    }
    g.globalAlpha = 1;
  }
  // Forest floor: dark loam, moss patches, a litter of fallen leaves and twigs.
  function forestGround(g, R, base) {
    g.fillStyle = base; g.fillRect(0, 0, CW, CH);
    tonalPatches(g, R, [shade(base, -0.3), mix(base, '#3a5a26', 0.4), mix(base, '#4a3a20', 0.4)], 30, 50, 150, 0.3, 0.55);
    const leaf = ['#4a3418', '#5e4420', '#6e4a1c', '#3e4a1e', '#7a5a24', '#2e2414'];
    for (let i = 0; i < 2600; i++) {
      g.globalAlpha = 0.45 + R() * 0.4; g.fillStyle = leaf[Math.floor(R() * leaf.length)];
      ellipse(g, R() * CW, R() * CH, 1.2 + R() * 2.2, 0.7 + R() * 1, R() * 3);
    }
    g.globalAlpha = 0.5; g.strokeStyle = '#2a1e10'; g.lineWidth = 0.8; g.beginPath();
    for (let i = 0; i < 220; i++) { const x = R() * CW, y = R() * CH, a = R() * 3, l = 4 + R() * 8; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.5); }
    g.stroke(); g.globalAlpha = 1;
  }
  // Rocky clifftop: grey-green stone slabs with lit upper edges, cracks and sparse grass.
  function rockGround(g, R, base) {
    g.fillStyle = base; g.fillRect(0, 0, CW, CH);
    tonalPatches(g, R, [shade(base, 0.12), shade(base, -0.25), mix(base, '#4a5a30', 0.4)], 24, 60, 150, 0.25, 0.45);
    for (let i = 0; i < 190; i++) {
      const cx = R() * CW, cy = R() * CH, r = 6 + R() * 16, n = 5 + Math.floor(R() * 3), pts = [];
      for (let k = 0; k < n; k++) { const a = k / n * TAU + R() * 0.5; pts.push([cx + Math.cos(a) * r * (0.7 + R() * 0.4), cy + Math.sin(a) * r * 0.6 * (0.7 + R() * 0.4)]); }
      g.fillStyle = shade(base, (R() - 0.4) * 0.3); poly(g, pts);
      g.strokeStyle = 'rgba(255,255,255,.09)'; g.lineWidth = 1; g.beginPath(); g.moveTo(pts[n - 1][0], pts[n - 1][1]); for (let k = 0; k < Math.ceil(n / 2); k++) g.lineTo(pts[k][0], pts[k][1]); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.moveTo(pts[Math.ceil(n / 2)][0], pts[Math.ceil(n / 2)][1]); for (let k = Math.ceil(n / 2) + 1; k < n; k++) g.lineTo(pts[k][0], pts[k][1]); g.stroke();
    }
    g.strokeStyle = 'rgba(70,95,45,.6)'; g.lineWidth = 1; g.beginPath();
    for (let i = 0; i < 600; i++) { const x = R() * CW, y = R() * CH; g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 2, y - 2 - R() * 3); }
    g.stroke();
  }
  // A worn earth patch with a few pebbles.
  function dirtPatch(g, R, x, y, r, col) {
    g.globalAlpha = 0.55; g.drawImage(blobSprite(col), x - r, y - r * 0.6, r * 2, r * 1.2);
    g.globalAlpha = 0.35; g.drawImage(blobSprite(shade(col, -0.3)), x - r * 0.5, y - r * 0.3, r, r * 0.6); g.globalAlpha = 1;
    for (let i = 0; i < 5; i++) { const px = x + (R() - 0.5) * r, py = y + (R() - 0.5) * r * 0.5; g.fillStyle = '#6e6a60'; ellipse(g, px, py, 1.4, 1); g.fillStyle = '#9a968a'; ellipse(g, px - 0.3, py - 0.3, 0.7, 0.45); }
  }
  // A small puddle; its moon glint shimmers in drawGround.
  function drawPuddle(g, B, x, y, rx, ry) {
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, x, y + 0.8, rx + 1.5, ry + 1);
    g.fillStyle = '#1c2a36'; ellipse(g, x, y, rx, ry);
    g.fillStyle = '#2c4252'; ellipse(g, x - rx * 0.2, y - ry * 0.25, rx * 0.7, ry * 0.5);
    g.strokeStyle = 'rgba(190,215,235,.25)'; g.lineWidth = 0.8; g.beginPath(); g.ellipse(x, y, rx, ry, 0, Math.PI * 1.05, Math.PI * 1.75); g.stroke();
    if (B.puddles) B.puddles.push({ x, y, rx, ry });
  }

  /* ----- Trees: rendered once into sprites, drawn every frame with a wind shear (cheaper and richer than paths) ----- */
  const treeCache = new Map();
  function pineArt(g, s, R) {
    g.fillStyle = 'rgba(0,0,0,.32)'; ellipse(g, 5 * s, 1, 13 * s, 4.5 * s);
    g.fillStyle = '#2e2014'; g.fillRect(-2.2 * s, -9 * s, 4.4 * s, 10 * s); g.fillStyle = '#4a3420'; g.fillRect(-2.2 * s, -9 * s, 1.6 * s, 10 * s);
    const base = ['#1d3a26', '#204229', '#18331f', '#1f3d2c'][Math.floor(R() * 4)];
    for (let i = 0; i < 4; i++) {
      const w = (14 - i * 3) * s, bot = -(5 + i * 8.5) * s, top = bot - (14 - i * 1.5) * s;
      const pts = [[0, top]];
      for (let k = 1; k <= 3; k++) pts.push([w * k / 3 + (k === 3 ? 0 : 1.5 * s), top + (bot - top) * k / 3 + (k === 3 ? 0 : 1.6 * s)], [w * k / 3 - 2 * s, top + (bot - top) * k / 3 - 0.4 * s]);
      pts.pop(); pts.push([w, bot], [0, bot - 2 * s], [-w, bot]);
      for (let k = 3; k >= 1; k--) pts.push([-w * k / 3 + 2 * s, top + (bot - top) * k / 3 - 0.4 * s], [-w * k / 3 - (k === 3 ? 0 : 1.5 * s), top + (bot - top) * k / 3 + (k === 3 ? 0 : 1.6 * s)]);
      g.fillStyle = 'rgba(6,14,8,.75)'; g.save(); g.translate(0, 1); poly(g, pts); g.restore(); // dark rim below each tier
      g.fillStyle = shade(base, -0.12 + i * 0.07); poly(g, pts);
      g.fillStyle = shade(base, 0.12 + i * 0.05); poly(g, [[0, top], [-w * 0.9, bot - 1 * s], [-w * 0.2, bot - 1.6 * s], [0, top + 3 * s]]); // moonlit left side
      g.fillStyle = 'rgba(0,0,0,.22)'; poly(g, [[0, top + 2 * s], [w * 0.95, bot], [w * 0.25, bot - 1.5 * s]]);
    }
    g.fillStyle = 'rgba(200,230,210,.25)'; circle(g, -0.6 * s, -(5 + 3 * 8.5 + 12.5) * s, 0.9 * s);
  }
  function oakArt(g, s, R) {
    g.fillStyle = 'rgba(0,0,0,.32)'; ellipse(g, 6 * s, 1, 16 * s, 5.5 * s);
    g.fillStyle = '#2e2216'; poly(g, [[-4 * s, 1], [4 * s, 1], [2.4 * s, -10 * s], [5 * s, -17 * s], [1 * s, -14 * s], [-1 * s, -18 * s], [-2.6 * s, -10 * s]]);
    g.fillStyle = '#4a3622'; poly(g, [[-4 * s, 1], [-1.2 * s, 1], [-1 * s, -12 * s], [-2.6 * s, -10 * s]]);
    const base = ['#2c4a22', '#33522a', '#294522', '#2f4a2a'][Math.floor(R() * 4)], blobs = [];
    for (let i = 0; i < 9; i++) blobs.push([(R() - 0.5) * 20 * s, -22 * s + (R() - 0.5) * 13 * s, (7 + R() * 5) * s]);
    blobs.sort((a, b) => a[1] - b[1]);
    g.fillStyle = 'rgba(6,14,6,.8)'; for (const [x, y, r] of blobs) circle(g, x + 0.6, y + 1, r + 1.2);
    for (const [x, y, r] of blobs) { g.fillStyle = shade(base, (R() - 0.5) * 0.2); circle(g, x, y, r); }
    for (const [x, y, r] of blobs) { g.fillStyle = 'rgba(0,0,0,.2)'; circle(g, x + r * 0.3, y + r * 0.35, r * 0.6); }
    for (const [x, y, r] of blobs) { g.fillStyle = shade(base, 0.16); circle(g, x - r * 0.3, y - r * 0.35, r * 0.5); }
    g.fillStyle = shade(base, 0.3); for (let i = 0; i < 14; i++) circle(g, (R() - 0.65) * 18 * s, -26 * s + (R() - 0.5) * 12 * s, 0.9 * s);
  }
  function treeSprite(kind, seed, s) {
    const q = Math.round(s * 20) / 20, key = kind + seed + '|' + q;
    let t = treeCache.get(key);
    if (t) return t;
    const R = rng(seed);
    t = kind === 'oak' ? makeSprite(Math.ceil(60 * q), Math.ceil(52 * q), Math.ceil(28 * q), Math.ceil(44 * q), g => { oakArt(g, q, R); })
      : makeSprite(Math.ceil(48 * q), Math.ceil(62 * q), Math.ceil(22 * q), Math.ceil(56 * q), g => { pineArt(g, q, R); });
    t.h = kind === 'oak' ? 34 * q : 52 * q;
    treeCache.set(key, t);
    return t;
  }
  // sway: horizontal shift of the crown (wind), in pixels at the top
  function drawTree(g, kind, x, y, s, seed, sway) {
    const t = treeSprite(kind, seed, s);
    g.save(); g.translate(x, y); g.transform(1, 0, -sway / t.h, 1, 0, 0);
    g.drawImage(t.c, -t.ox, -t.oy);
    g.restore();
  }
  function drawPine(g, x, y, s, seed, sway) { drawTree(g, 'pine', x, y, s, seed, sway); }
  function drawOak(g, x, y, s, seed, sway) { drawTree(g, 'oak', x, y, s, seed, sway); }

  /* ----- New theme decor (v1.3) ----- */
  function outlineRect(g, x, y, w, h, fill, edge) { g.fillStyle = edge || 'rgba(10,8,6,.7)'; g.fillRect(x - 0.8, y - 0.8, w + 1.6, h + 1.6); g.fillStyle = fill; g.fillRect(x, y, w, h); }
  function drawBench(g, x, y) {
    shadow(g, x + 2, y + 1, 15, 3);
    g.fillStyle = '#26262a'; g.fillRect(x - 12, y - 6, 1.6, 6); g.fillRect(x + 10.4, y - 6, 1.6, 6);
    outlineRect(g, x - 14, y - 8, 28, 3, '#6a4a2c'); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x - 14, y - 8, 28, 1);
    outlineRect(g, x - 14, y - 15, 28, 2.4, '#5a3e24'); outlineRect(g, x - 14, y - 11.6, 28, 2.2, '#5a3e24');
    g.fillStyle = '#26262a'; g.fillRect(x - 13, y - 15, 1.4, 8); g.fillRect(x + 11.6, y - 15, 1.4, 8);
  }
  function drawCrates(g, x, y, R) {
    const crate = (cx, cy, w) => {
      shadow(g, cx + 2, cy + 1, w * 0.6, 2.5);
      outlineRect(g, cx - w / 2, cy - w * 0.8, w, w * 0.8, '#8a6a40');
      g.fillStyle = '#a07e4c'; g.fillRect(cx - w / 2, cy - w * 0.8 - 3, w, 3); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(cx + w * 0.15, cy - w * 0.8, w * 0.35, w * 0.8);
      g.strokeStyle = '#5a4024'; g.lineWidth = 1; g.strokeRect(cx - w / 2 + 1.5, cy - w * 0.8 + 1.5, w - 3, w * 0.8 - 3); line(g, cx - w / 2 + 1.5, cy - 1.5, cx + w / 2 - 1.5, cy - w * 0.8 + 1.5);
    };
    crate(x - 6, y, 13); crate(x + 7, y + 1, 12);
    if (R() < 0.6) crate(x - 2, y - 11, 11);
  }
  // School trunks and an owl cage on the platform (the Hogwarts Express luggage).
  function drawLuggage(g, x, y, R) {
    const trunk = (cx, cy, w, h, col) => {
      shadow(g, cx + 2, cy + 1, w * 0.6, 2.5);
      outlineRect(g, cx - w / 2, cy - h, w, h, col);
      g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(cx - w / 2, cy - h, w, 1.5); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(cx - w / 2, cy - h * 0.45, w, 1);
      g.fillStyle = '#c9a54a'; for (const [ox, oy] of [[-w / 2, -h], [w / 2 - 2, -h], [-w / 2, -2], [w / 2 - 2, -2]]) g.fillRect(cx + ox, cy + oy, 2, 2);
      g.fillStyle = '#3a2a1a'; g.fillRect(cx - 1.5, cy - h * 0.5 - 1, 3, 2.5);
    };
    trunk(x - 4, y, 20, 9, pickR(R, ['#5a2a20', '#3a3020', '#2a3a4a']));
    trunk(x - 3, y - 9, 16, 7, pickR(R, ['#6a4a2a', '#4a2a3a']));
    const cx = x + 10, cy = y - 1; // the owl cage
    shadow(g, cx + 1, cy + 1, 5, 1.8);
    g.strokeStyle = '#b8a060'; g.lineWidth = 0.7;
    for (let i = -2; i <= 2; i++) line(g, cx + i * 2, cy, cx + i * 1.4, cy - 11);
    g.beginPath(); g.ellipse(cx, cy - 11, 3, 2, 0, Math.PI, TAU); g.stroke(); line(g, cx - 4, cy, cx + 4, cy);
    g.fillStyle = '#e8e4dc'; ellipse(g, cx, cy - 5, 2.4, 3.2); g.fillStyle = '#c8a040'; circle(g, cx - 0.8, cy - 6.5, 0.5); circle(g, cx + 0.8, cy - 6.5, 0.5);
  }
  // A small cart with spoked wheels.
  function drawCart(g, x, y, R) {
    shadow(g, x + 2, y + 1, 16, 3.5);
    g.strokeStyle = '#4a3420'; g.lineWidth = 1.6; line(g, x + 10, y - 7, x + 20, y - 3); line(g, x + 10, y - 9, x + 20, y - 5);
    outlineRect(g, x - 13, y - 14, 24, 8, '#7a5a34'); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x - 13, y - 9, 24, 3);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x - 13, y - 14, 24, 1.2);
    const load = pickR(R, ['#c8661c', '#8a7a50', '#5a7a30']); // pumpkins, sacks or cabbages
    for (let i = 0; i < 4; i++) { g.fillStyle = shade(load, (R() - 0.5) * 0.2); circle(g, x - 9 + i * 5.5, y - 15.5, 3.2); }
    for (const wx of [-8, 5]) {
      g.fillStyle = '#2a1e12'; circle(g, x + wx, y - 3.5, 4.2); g.fillStyle = '#6a4a2a'; circle(g, x + wx, y - 3.5, 3.2); g.fillStyle = '#2a1e12'; circle(g, x + wx, y - 3.5, 1);
      g.strokeStyle = '#2a1e12'; g.lineWidth = 0.6; for (let a = 0; a < 4; a++) line(g, x + wx - Math.cos(a * 0.785) * 3, y - 3.5 - Math.sin(a * 0.785) * 3, x + wx + Math.cos(a * 0.785) * 3, y - 3.5 + Math.sin(a * 0.785) * 3);
    }
  }
  function drawWoodpile(g, x, y, R) {
    shadow(g, x + 2, y + 1, 15, 3.5);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) {
      const lx = x - 10 + i * 6.4 + row * 3.2, ly = y - 3 - row * 5.4;
      g.fillStyle = '#2a1c10'; circle(g, lx, ly, 3.3); g.fillStyle = '#8a6a44'; circle(g, lx, ly, 2.7);
      g.strokeStyle = 'rgba(70,45,20,.7)'; g.lineWidth = 0.5; g.beginPath(); g.arc(lx, ly, 1.4, 0, TAU); g.stroke();
    }
    if (R() < 0.7) { // a chopping stump with an axe in it
      const sx = x + 14, sy = y;
      g.fillStyle = '#3a2a18'; g.fillRect(sx - 4, sy - 6, 8, 6); g.fillStyle = '#9a7a50'; ellipse(g, sx, sy - 6, 4, 1.6);
      g.strokeStyle = '#5a3e24'; g.lineWidth = 1.2; line(g, sx - 1, sy - 6, sx - 6, sy - 14);
      g.fillStyle = '#8a8c90'; poly(g, [[sx - 1.5, sy - 7.5], [sx + 2.5, sy - 8.5], [sx + 1.5, sy - 5], [sx - 1, sy - 5.5]]);
    }
  }
  function drawMushrooms(g, B, x, y, R) {
    const glowy = R() < 0.5;
    for (let i = 0; i < 4; i++) {
      const mx = x + (R() - 0.5) * 20, my = y - (R() * 6), s = 0.6 + R() * 0.7;
      g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, mx + 1, my + 0.6, 4 * s, 1.4 * s);
      g.fillStyle = '#d8ccb0'; g.fillRect(mx - 0.9 * s, my - 5 * s, 1.8 * s, 5 * s);
      const cap = glowy ? '#7ac8a0' : pickR(R, ['#a8281e', '#b86a2a', '#8a6a4a']);
      g.fillStyle = '#1a120c'; g.beginPath(); g.ellipse(mx, my - 5 * s, 4.4 * s, 3.2 * s, 0, Math.PI, TAU); g.fill();
      g.fillStyle = cap; g.beginPath(); g.ellipse(mx, my - 5 * s, 3.8 * s, 2.8 * s, 0, Math.PI, TAU); g.fill();
      g.fillStyle = glowy ? '#d0fff0' : '#f0e8d8'; circle(g, mx - 1.2 * s, my - 6.3 * s, 0.6 * s); circle(g, mx + 1 * s, my - 6.8 * s, 0.5 * s);
    }
    if (glowy && B.glowSpots) B.glowSpots.push({ x, y:y - 5, r:26, col:'rgba(110,255,190,.8)', ph:R() * 10 });
  }
  function drawLog(g, x, y, R) {
    const L = 30, a = (R() - 0.5) * 0.4;
    g.save(); g.translate(x, y - 4); g.rotate(a);
    g.fillStyle = 'rgba(0,0,0,.32)'; ellipse(g, 2, 4, L * 0.55, 3.5);
    g.fillStyle = '#1e140c'; roundRect(g, -L / 2 - 0.8, -4.8, L + 1.6, 9.6, 4.6); g.fill();
    g.fillStyle = '#5a4026'; roundRect(g, -L / 2, -4, L, 8, 4); g.fill();
    g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(-L / 2 + 3, -3.4, L - 6, 1.6);
    g.strokeStyle = 'rgba(30,20,10,.6)'; g.lineWidth = 0.6; for (let i = 0; i < 4; i++) line(g, -L / 2 + 5 + i * 6, -3, -L / 2 + 8 + i * 6, 3);
    g.fillStyle = '#8a6a44'; ellipse(g, L / 2, 0, 2.6, 4); g.strokeStyle = '#5a4026'; g.beginPath(); g.ellipse(L / 2, 0, 1.4, 2.2, 0, 0, TAU); g.stroke();
    g.fillStyle = 'rgba(80,120,50,.75)'; for (let i = 0; i < 6; i++) ellipse(g, -L / 2 + 4 + R() * (L - 8), -3.5 + R() * 2, 2.4, 1.2); // moss
    g.restore();
  }
  function drawBoat(g, x, y, R) {
    const a = (R() - 0.5) * 0.3;
    g.save(); g.translate(x, y - 4); g.rotate(a);
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 2, 4, 17, 4.5);
    g.fillStyle = '#1e140c'; g.beginPath(); g.moveTo(-17, -1); g.quadraticCurveTo(0, 8, 17, -1); g.lineTo(14, -5); g.lineTo(-14, -5); g.closePath(); g.fill();
    g.fillStyle = '#6a4a2a'; g.beginPath(); g.moveTo(-16, -1.5); g.quadraticCurveTo(0, 6.5, 16, -1.5); g.lineTo(13.5, -4.5); g.lineTo(-13.5, -4.5); g.closePath(); g.fill();
    g.fillStyle = '#3a2814'; g.beginPath(); g.ellipse(0, -4.5, 13, 2.4, 0, 0, TAU); g.fill();
    g.fillStyle = '#7a5a34'; g.fillRect(-3, -6, 2, 3); g.fillRect(-10, -5.5, 20, 1.3);
    g.strokeStyle = '#8a6a44'; g.lineWidth = 1; line(g, 4, -4, 16, -8); g.fillStyle = '#8a6a44'; ellipse(g, 16.5, -8.3, 2, 0.9, -0.3); // an oar
    g.restore();
  }
  function drawReeds(g, x, y, R) {
    for (let i = 0; i < 9; i++) {
      const rx = x + (R() - 0.5) * 18, h = 10 + R() * 12, lean = (R() - 0.5) * 4;
      g.strokeStyle = R() < 0.5 ? '#3e5a26' : '#5a6a30'; g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(rx, y); g.quadraticCurveTo(rx + lean * 0.3, y - h * 0.6, rx + lean, y - h); g.stroke();
      if (R() < 0.45) { g.fillStyle = '#5a3a1e'; ellipse(g, rx + lean * 0.95, y - h + 2.5, 1.2, 3); }
    }
  }
  // Serpent-head statue (the Chamber of Secrets): a carved stone snake rising from a plinth.
  function serpentSprite(seed) {
    return makeSprite(56, 84, 28, 78, g => {
      const R = rng(seed), st = '#5a6a5e', dk = '#3a463e', lt = '#7e8e80';
      shadow(g, 4, 1, 15, 4);
      g.fillStyle = dk; g.fillRect(-13, -10, 26, 10); g.fillStyle = st; g.fillRect(-13, -10, 13, 10); g.fillStyle = lt; g.fillRect(-14, -12, 28, 2.6);
      g.lineCap = 'round';
      g.strokeStyle = '#1a201c'; g.lineWidth = 9.4; g.beginPath(); g.moveTo(-4, -12); g.quadraticCurveTo(-10, -30, 0, -40); g.quadraticCurveTo(8, -48, 2, -56); g.stroke();
      g.strokeStyle = st; g.lineWidth = 8; g.stroke();
      g.strokeStyle = lt; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-6, -14); g.quadraticCurveTo(-11, -30, -2, -40); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 0.7; for (let i = 0; i < 8; i++) line(g, -6 + Math.sin(i) * 2, -16 - i * 5, 0 + Math.sin(i) * 2, -14 - i * 5);
      g.fillStyle = '#1a201c'; ellipse(g, 4, -60, 9.6, 6.4, 0.2);
      g.fillStyle = st; ellipse(g, 4, -60, 8.6, 5.6, 0.2);
      g.fillStyle = lt; ellipse(g, 2, -62, 4.6, 2, 0.2);
      g.fillStyle = '#0e140f'; poly(g, [[6, -57], [13, -58], [12, -55], [6, -55]]);
      g.fillStyle = R() < 0.5 ? '#3a9a5a' : '#9adf6a'; ellipse(g, 7, -62, 1.5, 1);
      g.fillStyle = 'rgba(60,110,70,.5)'; ellipse(g, -6, -3, 4, 1.4);
    });
  }
  // A signpost on the station platform.
  let signSpr = null;
  function signSprite() {
    if (signSpr) return signSpr;
    signSpr = makeSprite(60, 56, 30, 50, g => {
      shadow(g, 3, 1, 16, 3);
      g.fillStyle = '#2a1c10'; g.fillRect(-15, -26, 3, 26); g.fillRect(12, -26, 3, 26);
      g.fillStyle = '#1a120a'; g.fillRect(-21, -41, 42, 16);
      g.fillStyle = '#5a3e24'; g.fillRect(-20, -40, 40, 14);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(-20, -40, 40, 2);
      g.fillStyle = '#e8d8a8'; g.font = 'bold 7px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ROXMORTS', 0, -32.5);
    });
    return signSpr;
  }
  // A market stall with a striped awning (Roxmorts square).
  function stallSprite(seed) {
    return makeSprite(64, 70, 32, 62, g => {
      const R = rng(seed), stripe = pickR(R, ['#8e1b1b', '#1e3a7a', '#1e5a32', '#7a4a1a']);
      shadow(g, 3, 1, 22, 4);
      g.fillStyle = '#2a1c10'; g.fillRect(-20, -34, 2.4, 34); g.fillRect(17.6, -34, 2.4, 34);
      g.fillStyle = '#1a120a'; g.fillRect(-21, -15, 42, 13); g.fillStyle = '#6a4a2a'; g.fillRect(-20, -14, 40, 11);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(-20, -7, 40, 4);
      for (let i = 0; i < 6; i++) { g.fillStyle = pickR(R, ['#c8661c', '#e8c050', '#a8281e', '#8aa040', '#e8e0c8']); circle(g, -15 + i * 6, -16, 2.4); }
      g.fillStyle = '#1a120a'; poly(g, [[-25, -32], [25, -32], [21, -45], [-21, -45]]);
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#e8e0c8' : stripe; poly(g, [[-24 + i * 6, -33], [-18 + i * 6, -33], [-15.25 + i * 5.25, -44], [-21 + i * 5.25 + 0.75, -44]]); }
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#e8e0c8' : stripe; g.beginPath(); g.arc(-21 + i * 6, -33, 3, 0, Math.PI); g.fill(); }
      g.fillStyle = 'rgba(0,0,0,.25)'; poly(g, [[0, -33], [25, -32], [21, -45], [0, -45]]);
    });
  }
  // A torn spider web strung between two dead sticks (the Forbidden Forest).
  function webSprite(seed) {
    return makeSprite(52, 60, 26, 54, g => {
      const R = rng(seed);
      shadow(g, 2, 1, 14, 3);
      g.strokeStyle = '#2a1e12'; g.lineWidth = 2; g.lineCap = 'round';
      line(g, -14, 0, -16, -40); line(g, -16, -30, -22, -38); line(g, 14, 0, 17, -44); line(g, 16, -26, 21, -32);
      const cx = 0, cy = -24, rr = 14;
      g.strokeStyle = 'rgba(230,235,240,.55)'; g.lineWidth = 0.5;
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; line(g, cx, cy, cx + Math.cos(a) * rr * 1.2, cy + Math.sin(a) * rr); }
      for (let k = 1; k <= 4; k++) { g.beginPath(); for (let i = 0; i <= 8; i++) { const a = i / 8 * TAU, r = rr * k / 4 * (0.9 + R() * 0.15); g.lineTo(cx + Math.cos(a) * r * 1.2, cy + Math.sin(a) * r); } g.stroke(); }
      line(g, -16, -36, cx - rr, cy - 4); line(g, 17, -40, cx + rr, cy - 6); line(g, -14, -6, cx - 8, cy + 10);
      g.fillStyle = '#1a1210'; circle(g, cx + 3, cy - 3, 1.6); circle(g, cx + 4.6, cy - 3.6, 1);
    });
  }
  // Static map features of the v1.3 maps and their sprites.
  function hutSprite() {
    return makeSprite(96, 104, 48, 92, g => {
      const R = rng(77);
      shadow(g, 6, 2, 40, 9);
      // round stone wall
      g.fillStyle = '#1a1612'; g.beginPath(); g.ellipse(0, -2, 33, 9, 0, 0, Math.PI); g.lineTo(-33, -32); g.lineTo(33, -32); g.closePath(); g.fill();
      g.fillStyle = '#6e665a'; g.fillRect(-32, -32, 64, 30); g.beginPath(); g.ellipse(0, -2, 32, 8, 0, 0, Math.PI); g.fill();
      for (let r = 0; r < 5; r++) for (let i = 0; i < 9; i++) {
        const bx = -32 + i * 7.4 + (r % 2) * 3.7, by = -31 + r * 6;
        if (bx > 28) continue;
        g.fillStyle = shade('#7a7266', (R() - 0.5) * 0.3); roundRect(g, bx + 0.5, by + 0.5, 6.4, 5, 1.6); g.fill();
      }
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(10, -32, 22, 32); // the shaded side
      // door and a lit window
      g.fillStyle = '#2a1a0e'; g.beginPath(); g.moveTo(-10, 6); g.lineTo(-10, -16); g.arc(-4, -16, 6, Math.PI, 0); g.lineTo(2, 6); g.closePath(); g.fill();
      g.strokeStyle = '#1a1008'; g.lineWidth = 0.8; line(g, -7, -20, -7, 5); line(g, -4, -22, -4, 5); line(g, -1, -20, -1, 5);
      g.fillStyle = '#c9a54a'; circle(g, 0, -6, 0.9);
      g.fillStyle = '#2a1e14'; g.fillRect(12, -24, 11, 10); g.fillStyle = '#ffc860'; g.fillRect(13, -23, 9, 8);
      g.fillStyle = '#fff0b8'; g.fillRect(13.5, -22.5, 4, 3.5); g.fillStyle = '#2a1e14'; g.fillRect(17, -23, 1, 8); g.fillRect(13, -19.5, 9, 1);
      // chimney, then the conical thatched roof
      g.fillStyle = '#4a4038'; g.fillRect(14, -66, 8, 24); g.fillStyle = '#2e2620'; g.fillRect(13, -68, 10, 3);
      g.fillStyle = '#1a140a'; poly(g, [[-40, -30], [40, -30], [3, -78]]);
      g.fillStyle = '#7a6a3a'; poly(g, [[-38, -31], [38, -31], [3, -76]]);
      g.save(); g.beginPath(); g.moveTo(-38, -31); g.lineTo(38, -31); g.lineTo(3, -76); g.closePath(); g.clip();
      g.strokeStyle = 'rgba(40,30,10,.45)'; g.lineWidth = 0.8;
      for (let i = 0; i < 26; i++) { const bx = -38 + i * 3; line(g, bx, -31, 3 + (bx - 3) * 0.15, -74); }
      for (let y = -36; y > -74; y -= 7) { g.strokeStyle = 'rgba(30,20,8,.5)'; g.lineWidth = 1.2; line(g, -40, y, 40, y + 1); }
      g.fillStyle = 'rgba(0,0,0,.28)'; poly(g, [[3, -76], [40, -31], [8, -31]]);
      g.fillStyle = 'rgba(255,240,180,.08)'; poly(g, [[3, -76], [-38, -31], [-20, -31]]);
      g.restore();
      // Hagrid's big boots by the door, a crossbow leaning on the wall
      g.fillStyle = '#2a1a10'; ellipse(g, -16, 4, 3.4, 1.8); ellipse(g, -21, 5, 3.4, 1.8); g.fillRect(-18, -2, 3, 6); g.fillRect(-23, -1, 3, 6);
      g.strokeStyle = '#4a3420'; g.lineWidth = 1.2; line(g, 26, 2, 30, -16); g.strokeStyle = '#6a5a40'; g.lineWidth = 0.8; g.beginPath(); g.arc(30, -14, 4, Math.PI * 0.2, Math.PI * 1.1); g.stroke();
      return { chimney:{ x:18, y:-68 }, glow:{ x:17.5, y:-19 } };
    });
  }
  // The Whomping Willow's gnarled trunk (static sprite; the branches are drawn live in drawWillow).
  let willowSpr = null;
  function willowTrunkSprite() {
    if (willowSpr) return willowSpr;
    willowSpr = makeSprite(110, 100, 55, 84, g => {
      g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 6, 2, 38, 10);
      g.lineCap = 'round';
      for (const [x2, y2, w] of [[-34, 8, 5], [-24, 12, 4], [30, 9, 5], [20, 13, 3.6], [-6, 14, 3.4]]) { // roots
        g.strokeStyle = '#1a120a'; g.lineWidth = w + 1.6; g.beginPath(); g.moveTo(0, -6); g.quadraticCurveTo(x2 * 0.5, -2, x2, y2); g.stroke();
        g.strokeStyle = '#4a3a28'; g.lineWidth = w; g.stroke();
      }
      g.fillStyle = '#1a120a'; poly(g, [[-15, 2], [15, 2], [11, -30], [16, -52], [6, -64], [-4, -60], [-14, -66], [-12, -46], [-10, -30]]);
      g.fillStyle = '#4e3e2c'; poly(g, [[-14, 1], [14, 1], [10, -30], [14.5, -51], [6, -62], [-4, -58], [-13, -64], [-11, -46], [-9, -30]]);
      g.fillStyle = '#6a5640'; poly(g, [[-14, 1], [-5, 1], [-4, -30], [-6, -56], [-13, -64], [-11, -46], [-9, -30]]); // moonlit side
      g.fillStyle = 'rgba(0,0,0,.3)'; poly(g, [[5, 1], [14, 1], [10, -30], [14.5, -51], [8, -56], [6, -30]]);
      g.strokeStyle = 'rgba(20,14,8,.7)'; g.lineWidth = 0.9;
      for (let i = 0; i < 7; i++) { const x = -9 + i * 3; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + Math.sin(i) * 3, -25, x + Math.sin(i * 2) * 2, -48); g.stroke(); }
      g.fillStyle = '#1a120a'; ellipse(g, -2, -34, 3, 4.2); ellipse(g, 5, -20, 2, 2.6); // knots
      g.fillStyle = '#2e2216'; ellipse(g, -2, -34, 1.8, 2.8);
    });
    return willowSpr;
  }

  // Builds the static ground once. Trees, tall decor and the live gimmicks stay dynamic (they sway or need depth sorting).
  /* ----- v2.2 lifelike pass: baked once per level into the background (no per-frame cost) ----- */
  let grainC = null;
  function grainTile() { // 128 px of fine paint grain (overlay: lighter and darker specks)
    if (grainC) return grainC;
    grainC = document.createElement('canvas'); grainC.width = grainC.height = 128;
    const q = grainC.getContext('2d'), im = q.createImageData(128, 128), R = rng(90210);
    for (let i = 0; i < im.data.length; i += 4) { const v = 128 + (R() - 0.5) * 120; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    q.putImageData(im, 0, 0);
    return grainC;
  }
  // A strip of the bare ground (before roads and props) for the wide-stage side strips.
  function snapGround(B, c) {
    const s = document.createElement('canvas'); s.width = 320; s.height = CH;
    s.getContext('2d').drawImage(c, 320, 0, 320, CH, 0, 0, 320, CH);
    B.groundSwatch = s;
  }
  // o.indoor: softer daylight. Order: broad tonal variation, light from the upper left, worn road middles,
  // a soft shadow along the road edges (keeps the path readable), warm light pools under every light, paint grain.
  function lifePass(g, B, R, o) {
    const paths = B.paths || [B.path], tiles = B.path.tiles;
    g.save();
    // broad light and colour variation: a 24 x 15 noise field, upscaled twice so it stays smooth
    const nw = 24, nh = 15, n1 = document.createElement('canvas'), n2 = document.createElement('canvas');
    n1.width = nw; n1.height = nh; n2.width = nw * 4; n2.height = nh * 4;
    const q1 = n1.getContext('2d');
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { const v = R(); q1.fillStyle = v < 0.5 ? `rgba(0,0,0,${((0.5 - v) * 1.1).toFixed(3)})` : `rgba(255,236,200,${((v - 0.5) * 0.8).toFixed(3)})`; q1.fillRect(x, y, 1, 1); }
    const q2 = n2.getContext('2d'); q2.imageSmoothingEnabled = true; q2.drawImage(n1, 0, 0, nw * 4, nh * 4);
    g.imageSmoothingEnabled = true; g.globalCompositeOperation = 'soft-light'; g.globalAlpha = o.indoor ? 0.45 : 0.6;
    g.drawImage(n2, -CW / nw / 2, -CH / nh / 2, CW + CW / nw, CH + CH / nh);
    // daylight from the upper left, cool shade toward the lower right
    const lg = g.createLinearGradient(0, 0, CW * 0.8, CH * 1.2);
    lg.addColorStop(0, o.indoor ? 'rgba(255,224,170,.4)' : 'rgba(255,238,196,.55)'); lg.addColorStop(0.5, 'rgba(128,128,128,0)'); lg.addColorStop(1, 'rgba(16,26,56,.5)');
    g.globalAlpha = 1; g.fillStyle = lg; g.fillRect(0, 0, CW, CH);
    // the trodden middle of every road: lighter, worn smooth by many feet
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,240,214,.5)'; g.lineWidth = TILE * 0.32;
    for (const p of paths) { if (!p.pts || p.pts.length < 2) continue; g.beginPath(); p.pts.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.stroke(); }
    g.restore();
    // a soft shadow just outside the road: the tile mask at 1/8, spread by offset up-scaled copies, minus the road itself
    const k = 8, mk = document.createElement('canvas'); mk.width = Math.ceil(CW / k); mk.height = Math.ceil(CH / k);
    const mq = mk.getContext('2d'); mq.fillStyle = '#000';
    const cells = []; for (const key of tiles) { const i = key.indexOf(','); cells.push([+key.slice(0, i), +key.slice(i + 1)]); }
    for (const [x, y] of cells) mq.fillRect(x * TILE / k, y * TILE / k, TILE / k, TILE / k);
    const bl = document.createElement('canvas'); bl.width = CW; bl.height = CH;
    const bq = bl.getContext('2d'); bq.imageSmoothingEnabled = true; bq.globalAlpha = 0.3;
    for (const [dx, dy] of [[-6, -4], [6, -4], [-6, 8], [6, 8], [0, 3]]) bq.drawImage(mk, dx, dy, CW, CH);
    bq.globalAlpha = 1; bq.globalCompositeOperation = 'destination-out';
    for (const [x, y] of cells) bq.fillRect(x * TILE, y * TILE, TILE, TILE);
    g.globalAlpha = o.indoor ? 0.32 : 0.42; g.drawImage(bl, 0, 0); g.globalAlpha = 1;
    // warm light pools on the ground under every lamp, torch, fire, lit window and glowing spot
    g.save(); g.globalCompositeOperation = 'lighter';
    const pool = (x, y, r, col, a) => { g.globalAlpha = a; g.drawImage(glowSprite(col), x - r, y - r * 0.55, r * 2, r * 1.1); };
    const tc = B.torchGreen ? 'rgba(120,255,140,.9)' : 'rgba(255,170,80,.9)';
    for (const t of B.torches || []) pool(t.x, t.y + 22, 58, tc, 0.17);
    for (const t of B.lamps || []) pool(t.x, t.y + 42, 64, 'rgba(255,204,124,.9)', 0.16);
    for (const f of B.fires || []) pool(f.x, f.y + 4, 62, 'rgba(255,140,50,.9)', 0.2);
    for (const h of B.houseGlow || []) pool(h.x, h.y + 18, 32, 'rgba(255,190,100,.9)', 0.14);
    for (const s of B.glowSpots || []) pool(s.x, s.y + 6, s.r * 1.4, s.col, 0.12);
    g.restore();
    // fine paint grain over everything
    g.save(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.08; g.fillStyle = g.createPattern(grainTile(), 'repeat'); g.fillRect(0, 0, CW, CH); g.restore();
  }
  // Per frame (quality medium / high): fireflies blinking over the grass, or dust motes drifting in the light indoors.
  // A few dozen glow sprites at most, positions from the time (no state, no allocation).
  function drawLife(g, B, time) {
    const kind = B.lifeKind; if (!kind) return;
    const n = kind === 'flies' ? (Q === 2 ? 16 : 8) : (Q === 2 ? 22 : 11);
    g.save(); g.globalCompositeOperation = 'lighter';
    if (kind === 'flies') {
      const spr = glowSprite('rgba(214,255,130,.95)');
      for (let i = 0; i < n; i++) {
        const h1 = Math.sin(i * 127.1 + 1) * 43758.55, h2 = Math.sin(i * 311.7 + 2) * 24634.63, fx = h1 - Math.floor(h1), fy = h2 - Math.floor(h2);
        const bl = Math.sin(time * (1.1 + fx * 0.8) + i * 2.3); if (bl <= 0.15) continue;
        const a = (bl - 0.15) / 0.85, x = 20 + fx * (CW - 120) + Math.sin(time * 0.37 + i * 1.7) * 26, y = 20 + fy * (CH - 40) + Math.sin(time * 0.53 + i * 2.9) * 14;
        g.globalAlpha = a * 0.55; g.drawImage(spr, x - 9, y - 9, 18, 18);
        g.globalAlpha = a; g.fillStyle = '#f2ffc0'; g.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
      }
    } else {
      g.fillStyle = B.lifeCol || '#ffe6b0';
      for (let i = 0; i < n; i++) {
        const h1 = Math.sin(i * 91.3 + 3) * 43758.55, h2 = Math.sin(i * 47.9 + 4) * 24634.63, fx = h1 - Math.floor(h1), fy = h2 - Math.floor(h2);
        const y = ((fy * CH - time * (4 + fx * 5)) % CH + CH) % CH, x = fx * (CW - 80) + Math.sin(time * 0.4 + i) * 12;
        g.globalAlpha = 0.18 + 0.22 * (0.5 + 0.5 * Math.sin(time * 1.3 + i * 1.9)); g.fillRect(x, y, 1.6, 1.6);
      }
    }
    g.restore();
  }
  // Ground of the wide-stage side strips: the bare-ground swatch tiled outward, every other copy mirrored (no seams).
  function stripGround(g, B, x0, w, h, right) {
    const s = B.groundSwatch; if (!s) return false;
    for (let i = 0; i * 320 < w + 320; i++) {
      const xx = right ? x0 + i * 320 : x0 + w - (i + 1) * 320;
      if (i % 2 === 0) { g.save(); g.translate(xx + 320, 0); g.scale(-1, 1); g.drawImage(s, 0, 0, 320, h); g.restore(); } else g.drawImage(s, xx, 0, 320, h);
    }
    return true;
  }
  // Side strips of the base themes (index.html sideScenery calls this when present; true = drawn, skip the generic strip).
  function sideStrip(g, B, x0, w, h, right) {
    if (!stripGround(g, B, x0, w, h, right)) return false;
    const m = B.map, TH = THEME[m.theme || 'park'] || THEME.park, R = rng(right ? 7171 : 1717), gr = TH.ground;
    const out = [], n = Math.round(w * h / (TH.forest ? 4200 : 7000));
    for (let i = 0; i < n; i++) {
      const x = right ? x0 + 60 + R() * Math.max(0, w - 70) : x0 + 10 + R() * Math.max(0, w - 70), y = 24 + R() * (h - 30);
      if (x < x0 + 8 || x > x0 + w - 8) continue;
      if (m.rail && m.rail.y != null && Math.abs(y - (m.rail.y * TILE + TILE / 2)) < 34) continue;
      out.push([x, y, R()]);
    }
    out.sort((a, b) => a[1] - b[1]);
    const shadowAt = (x, y, rx) => { g.globalAlpha = 0.38; g.drawImage(blobSprite('#000'), x - rx + 4, y - rx * 0.3, rx * 2, rx * 0.6); g.globalAlpha = 1; };
    const spr = (s, x, y) => { shadowAt(x, y, s.c.width * 0.35); g.drawImage(s.c, x - s.ox, y - s.oy); };
    for (const [x, y, v] of out) {
      const seed = Math.floor(v * 1e9);
      if (gr === 'grass' || gr === 'forest') {
        if (m.theme === 'village' && v < 0.35) spr(houseSprite(seed), x, y);
        else if (v < 0.82 || TH.forest) { shadowAt(x, y, 18); drawTree(g, v < 0.6 || TH.forest ? 'pine' : 'oak', x, y, 1 + v * 0.4, seed, 0); }
        else if (v < 0.92) drawBush(g, x, y, 1, R); else drawRock(g, x, y, 1, R);
      } else if (gr === 'rock') { if (v < 0.5) drawRock(g, x, y, 1.2 + v, R); else { shadowAt(x, y, 18); drawTree(g, 'pine', x, y, 1.1, seed, 0); } }
      else if (gr === 'court') { if (v < 0.55) drawRubble(g, x, y, R); else spr(pillarSprite(seed), x, y); }
      else if (gr === 'hall') { if (v < 0.5) drawCandleStand(g, x, y); else spr(pillarSprite(seed), x, y); }
      else if (gr === 'plaza') { if (v < 0.35) spr(lampSprite(), x, y); else if (v < 0.7) spr(stallSprite(seed), x, y); else spr(pillarSprite(seed), x, y); }
      else if (gr === 'slate') { if (v < 0.4) spr(serpentSprite(seed), x, y); else spr(pillarSprite(seed), x, y); }
      else drawRock(g, x, y, 1, R);
    }
    return true;
  }
  function buildBackground(B) {
    if (typeof ART2 !== 'undefined' && ART2.hasTheme(B.map.theme)) { // js/art-themes2.js builds its own themes
      treeCache.clear();
      const c2 = ART2.buildBackground(B, { posAtPath, snapGround }); initBattle(B); ART2.afterInit(B);
      lifePass(c2.getContext('2d'), B, rng(4217 + String(B.map.name || B.map.theme).length * 977), { indoor:!B.clouds || !B.clouds.length });
      return c2;
    }
    const m = B.map, theme = m.theme || 'park', TH = THEME[theme] || THEME.park, grassy = !!TH.grassy;
    const c = document.createElement('canvas'); c.width = CW; c.height = CH;
    const g = c.getContext('2d');
    const R = rng(Math.floor(Math.random() * 1e9));
    const path = B.path, tiles = path.tiles, paths = B.paths || [path];
    const pathAt = u => { // a point at fraction u of the total road length (all paths)
      let tot = 0; for (const p of paths) tot += p.len;
      let d = u * tot; for (const p of paths) { if (d <= p.len) return posAtPath(p, d); d -= p.len; }
      return posAtPath(path, 0);
    };
    const onRoad = (x, y) => tiles.has(Math.floor(x / TILE) + ',' + Math.floor(y / TILE));
    const grassC = (m.grass && m.grass[0]) || '#2f4d26', roadC = m.road || '#6b5638';
    B.blocked = new Set();
    B.torches = []; B.decor = []; B.lamps = []; B.candles = []; B.fires = []; B.chimneys = []; B.houseGlow = [];
    B.puddles = []; B.glowSpots = []; B.channels = []; B.crossings = []; B.fountainFx = null; B.willowGeo = null; B.railY = null;
    B.torchGreen = TH.light === 'green';
    treeCache.clear();
    const rectTiles = (r, fn) => { for (let y = r[1]; y < r[1] + r[3]; y++) for (let x = r[0]; x < r[0] + r[2]; x++) fn(x, y); };

    // ----- Ground -----
    if (TH.ground === 'court') { // worn flagstones, cracks, scorch marks and debris
      flagstones(g, R, grassC, 26, 20, null, -0.45);
      g.fillStyle = 'rgba(0,0,0,.1)'; g.fillRect(0, 0, CW, CH);
      g.strokeStyle = 'rgba(25,22,18,.5)'; g.lineWidth = 0.9;
      for (let i = 0; i < 45; i++) {
        let x = R() * CW, y = R() * CH;
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 18; y += (R() - 0.5) * 12; g.lineTo(x, y); }
        g.stroke();
      }
      for (let i = 0; i < 12; i++) { const r = 14 + R() * 26; g.globalAlpha = 0.4 + R() * 0.3; g.drawImage(blobSprite('#120c08'), R() * CW - r, R() * CH - r * 0.6, r * 2, r * 1.2); }
      g.globalAlpha = 1;
      tonalPatches(g, R, ['#3a4a2a'], 8, 20, 50, 0.15, 0.3); // moss in the corners
      for (let i = 0; i < 160; i++) { const sz = 0.8 + R() * 2.2; g.fillStyle = shade('#8a857a', (R() - 0.5) * 0.4); g.fillRect(R() * CW, R() * CH, sz * 1.4, sz); }
    } else if (TH.ground === 'hall') { // long wooden plank floor with a stone border along the walls
      planks(g, R, grassC, 0, 0, CW, CH, 10, false);
      g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, 0, CW, CH);
      g.save(); g.beginPath(); g.rect(0, 0, CW, 16); g.rect(0, CH - 8, CW, 8); g.clip();
      flagstones(g, R, '#6e6a62', 22, 8, null);
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 16, CW, 2); g.fillRect(0, CH - 9, CW, 1.5);
    } else if (TH.ground === 'plaza') { // the whole square is cobbled, with worn darker rings
      cobbles(g, R, grassC, () => true);
      tonalPatches(g, R, ['#000', shade(grassC, 0.2)], 16, 50, 140, 0.08, 0.18);
    } else if (TH.ground === 'slate') { // the Chamber: huge dark slabs, moss in the joints, a wet sheen
      flagstones(g, R, grassC, 44, 32, null, -0.5);
      g.strokeStyle = 'rgba(70,110,70,.35)'; g.lineWidth = 1.4; g.beginPath();
      for (let i = 0; i < 160; i++) { const x = R() * CW, y = Math.round(R() * CH / 32) * 32; g.moveTo(x, y); g.lineTo(x + 4 + R() * 10, y + (R() - 0.5)); }
      g.stroke();
      tonalPatches(g, R, ['#000', '#1a3020'], 18, 40, 120, 0.15, 0.3);
      g.globalCompositeOperation = 'lighter'; tonalPatches(g, R, ['rgba(90,140,120,1)'], 10, 30, 70, 0.04, 0.08); g.globalCompositeOperation = 'source-over';
      g.strokeStyle = 'rgba(20,30,24,.6)'; g.lineWidth = 0.8; // carved serpent coils on some slabs
      for (let i = 0; i < 6; i++) { const x = R() * CW, y = R() * CH; g.beginPath(); for (let k = 0; k < 30; k++) { const a = k * 0.5; g.lineTo(x + Math.cos(a) * (2 + k * 0.4), y + Math.sin(a) * (2 + k * 0.4) * 0.6); } g.stroke(); }
    } else if (TH.ground === 'forest') forestGround(g, R, grassC);
    else if (TH.ground === 'rock') rockGround(g, R, grassC);
    else {
      grassGround(g, R, grassC, TH.wild);
      if (TH.gravel) tonalPatches(g, R, ['#6a665a', '#7a7466'], 10, 30, 70, 0.25, 0.4); // station: trodden gravel
    }
    // Earth patches and clover on grass (off the road)
    if (grassy || TH.ground === 'forest') for (let i = 0; i < 10; i++) {
      const x = R() * CW, y = R() * CH;
      if (onRoad(x, y)) continue;
      dirtPatch(g, R, x, y, 14 + R() * 18, TH.ground === 'forest' ? '#2a2014' : mix(grassC, '#5a4a30', 0.7));
    }

    snapGround(B, c);
    B.lifeKind = grassy || TH.ground === 'forest' ? 'flies' : theme === 'hall' || theme === 'chamber' ? 'dust' : null;
    B.lifeCol = theme === 'chamber' ? '#a8f0c0' : '#ffe6b0';

    // ----- Willow: the scarred, bare earth around the trunk (it smashes everything that grows there) -----
    if (m.willow) {
      const wx = (m.willow[0] + 1) * TILE, wy = (m.willow[1] + 2) * TILE - 8;
      rectTiles([m.willow[0], m.willow[1], 2, 2], (x, y) => B.blocked.add(x + ',' + y));
      g.globalAlpha = 0.85; g.drawImage(blobSprite('#3a2c1c'), wx - 100, wy - 64, 200, 120);
      g.globalAlpha = 0.6; g.drawImage(blobSprite('#2a1e12'), wx - 60, wy - 36, 120, 70); g.globalAlpha = 1;
      g.strokeStyle = 'rgba(20,14,8,.55)'; g.lineWidth = 1.2;
      for (let i = 0; i < 16; i++) { const a = R() * TAU, r1 = 30 + R() * 30, r2 = r1 + 10 + R() * 22; line(g, wx + Math.cos(a) * r1, wy + Math.sin(a) * r1 * 0.55, wx + Math.cos(a + 0.1) * r2, wy + Math.sin(a + 0.1) * r2 * 0.55); } // gouges
      g.strokeStyle = '#3a2a18'; g.lineWidth = 1.4;
      for (let i = 0; i < 9; i++) { const a = R() * TAU, r = 40 + R() * 50, x = wx + Math.cos(a) * r, y = wy + Math.sin(a) * r * 0.55; line(g, x, y, x + (R() - 0.5) * 14, y + (R() - 0.5) * 5); } // snapped twigs
      B.willowGeo = { x:wx, y:wy, top:wy - 60 };
      B.decor.push({ kind:'willow', x:wx, y:wy });
    }

    // ----- Water (lakes) and the Chamber's channels; the shimmer is animated in drawGround -----
    B.water = [];
    const waterBody = (wx, wy, ww, wh, chan) => {
      const x0 = wx * TILE, y0 = wy * TILE, w = ww * TILE, h = wh * TILE, rr = chan ? 6 : 18;
      if (!chan) { // muddy shore with an irregular edge and pebbles
        g.fillStyle = '#5e5638'; roundRect(g, x0 - 8, y0 - 8, w + 16, h + 16, rr + 6); g.fill();
        for (let i = 0; i < (w + h) / 6; i++) { const t = R(), side = Math.floor(R() * 4); const px = side < 2 ? x0 + t * w : side === 2 ? x0 - 7 : x0 + w + 7, py = side >= 2 ? y0 + t * h : side === 0 ? y0 - 7 : y0 + h + 7; g.fillStyle = R() < 0.5 ? '#6a6244' : '#4e4a32'; ellipse(g, px, py, 3 + R() * 5, 2 + R() * 3); }
        g.fillStyle = '#3a3a2a'; roundRect(g, x0 - 3, y0 - 3, w + 6, h + 6, rr + 2); g.fill();
        for (let i = 0; i < 18; i++) { const t = R(), side = Math.floor(R() * 4); const px = side < 2 ? x0 + t * w : side === 2 ? x0 - 9 : x0 + w + 9, py = side >= 2 ? y0 + t * h : side === 0 ? y0 - 9 : y0 + h + 9; g.fillStyle = '#7a776c'; ellipse(g, px, py, 2.6, 1.8); g.fillStyle = '#a19e92'; ellipse(g, px - 0.6, py - 0.6, 1.3, 0.9); }
      } else { // stone channel walls
        g.fillStyle = '#2a302a'; roundRect(g, x0 - 4, y0 - 4, w + 8, h + 8, rr + 2); g.fill();
        g.fillStyle = '#4a544a'; roundRect(g, x0 - 3, y0 - 3, w + 6, h + 6, rr + 1); g.fill();
      }
      const wg = g.createLinearGradient(0, y0, 0, y0 + h);
      if (chan) { wg.addColorStop(0, '#1e3a2c'); wg.addColorStop(1, '#0a1a12'); } else { wg.addColorStop(0, '#1f4a63'); wg.addColorStop(1, '#0b2232'); }
      g.fillStyle = wg; roundRect(g, x0, y0, w, h, rr); g.fill();
      g.save(); roundRect(g, x0, y0, w, h, rr); g.clip();
      g.globalAlpha = 0.45; g.drawImage(blobSprite(chan ? '#04100a' : '#061520'), x0 + w * 0.1, y0 + h * 0.15, w * 0.8, h * 0.7); g.globalAlpha = 1; // depth
      g.strokeStyle = chan ? 'rgba(120,170,130,.25)' : 'rgba(160,200,225,.28)'; g.lineWidth = 2; roundRect(g, x0 + 1.5, y0 + 1.5, w - 3, h - 3, rr); g.stroke(); // shallow rim
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x0, y0, w, 4); // the bank's shadow on the water
      if (!chan) for (let i = 0; i < Math.round(w * h / 2200); i++) { // lily pads
        const px = x0 + 10 + R() * (w - 20), py = y0 + 10 + R() * (h - 20), r = 3 + R() * 3.5, a = R() * TAU;
        g.fillStyle = '#1e3a1a'; g.beginPath(); g.moveTo(px, py); g.arc(px, py, r + 0.6, a + 0.4, a + TAU - 0.1); g.closePath(); g.fill();
        g.fillStyle = '#3a6a2a'; g.beginPath(); g.moveTo(px, py); g.arc(px, py, r, a + 0.4, a + TAU - 0.1); g.closePath(); g.fill();
        if (R() < 0.25) { g.fillStyle = '#e8b0c8'; circle(g, px + 1, py - 1, 1.3); g.fillStyle = '#fff4c0'; circle(g, px + 1, py - 1, 0.5); }
      } else { // slime and floating scum
        for (let i = 0; i < 6; i++) { g.globalAlpha = 0.25; g.drawImage(blobSprite('#4a7a3a'), x0 + R() * w - 10, y0 + R() * h - 5, 20, 10); }
        g.globalAlpha = 1;
      }
      g.restore();
      if (!chan) for (let i = 0; i < 5; i++) { // reed clumps on the banks
        const side = R() < 0.5, t = R();
        const px = side ? x0 + t * w : (R() < 0.5 ? x0 - 2 : x0 + w + 2), py = side ? (R() < 0.5 ? y0 - 1 : y0 + h + 3) : y0 + t * h;
        drawReeds(g, px, py, R);
      }
      return { x:x0, y:y0, w, h, r:rr };
    };
    if (m.water) for (const r of m.water) {
      rectTiles(r, (x, y) => { if (!tiles.has(x + ',' + y)) B.blocked.add(x + ',' + y); });
      B.water.push(waterBody(r[0], r[1], r[2], r[3], false));
    }

    // ----- The chasm (bridge map): a sheer drop into darkness with mist at the bottom -----
    const chasmSet = new Set();
    if (m.chasm) for (const r of m.chasm) rectTiles(r, (x, y) => chasmSet.add(x + ',' + y));
    if (chasmSet.size) {
      for (const k of chasmSet) if (!tiles.has(k)) B.blocked.add(k);
      const cv2 = document.createElement('canvas'); cv2.width = CW; cv2.height = CH;
      const q = cv2.getContext('2d');
      for (const k of chasmSet) { const [x, y] = k.split(',').map(Number); q.fillStyle = '#000'; q.fillRect(x * TILE - 1, y * TILE - 1, TILE + 2, TILE + 2); }
      for (const k of chasmSet) { // ragged lips: bites out of the neighbouring ground along every open edge
        const [x, y] = k.split(',').map(Number);
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          if (chasmSet.has((x + dx) + ',' + (y + dy)) || tiles.has((x + dx) + ',' + (y + dy))) continue;
          for (let i = 0; i < 3; i++) {
            const u = R(), ex = dx ? x * TILE + (dx > 0 ? TILE : 0) : x * TILE + u * TILE, ey = dy ? y * TILE + (dy > 0 ? TILE : 0) : y * TILE + u * TILE;
            q.fillStyle = '#000'; ellipse(q, ex, ey, dx ? 3 + R() * 6 : 6 + R() * 9, dy ? 2.5 + R() * 4 : 6 + R() * 9);
          }
        }
      }
      q.globalCompositeOperation = 'source-in';
      const dg = q.createLinearGradient(0, 0, 0, CH); dg.addColorStop(0, '#0a0c10'); dg.addColorStop(1, '#030305');
      q.fillStyle = dg; q.fillRect(0, 0, CW, CH);
      q.globalCompositeOperation = 'source-atop';
      for (const k of chasmSet) { // the far (north) cliff face is visible: rock strata fading into the dark
        const [x, y] = k.split(',').map(Number);
        if (chasmSet.has(x + ',' + (y - 1))) continue;
        const fy = y * TILE - 4, fg = q.createLinearGradient(0, fy, 0, fy + 34);
        fg.addColorStop(0, '#5a5448'); fg.addColorStop(0.35, '#3a362e'); fg.addColorStop(1, 'rgba(10,10,12,0)');
        q.fillStyle = fg; q.fillRect(x * TILE - 2, fy, TILE + 4, 34);
        q.strokeStyle = 'rgba(0,0,0,.4)'; q.lineWidth = 0.8;
        for (let i = 0; i < 4; i++) line(q, x * TILE, fy + 5 + i * 5 + R() * 2, x * TILE + TILE, fy + 5 + i * 5 + R() * 2);
        for (let i = 0; i < 3; i++) line(q, x * TILE + R() * TILE, fy, x * TILE + R() * TILE, fy + 14 + R() * 10);
      }
      for (const k of chasmSet) { // the side walls fall away into the dark (the west face catches a little moonlight)
        const [x, y] = k.split(',').map(Number);
        for (const sd of [-1, 1]) {
          if (chasmSet.has((x + sd) + ',' + y)) continue;
          const ex = x * TILE + (sd > 0 ? TILE : 0), sg = q.createLinearGradient(ex, 0, ex - sd * 22, 0);
          sg.addColorStop(0, sd < 0 ? 'rgba(80,76,66,.9)' : 'rgba(40,38,34,.9)'); sg.addColorStop(1, 'rgba(10,10,12,0)');
          q.fillStyle = sg; q.fillRect(Math.min(ex, ex - sd * 22) - (sd < 0 ? 10 : 0), y * TILE - 1, 32, TILE + 2);
          q.strokeStyle = 'rgba(0,0,0,.35)'; q.lineWidth = 0.8;
          for (let i = 0; i < 3; i++) { const yy = y * TILE + R() * TILE; line(q, ex - sd * 2, yy, ex - sd * (8 + R() * 10), yy + 6 + R() * 6); }
        }
      }
      q.strokeStyle = 'rgba(120,150,190,.12)'; q.lineWidth = 1.4; // a thread of river far below
      { const xs = [...chasmSet].map(k => +k.split(',')[0]), mx = (Math.min(...xs) + Math.max(...xs) + 1) / 2 * TILE; q.beginPath(); for (let y = 0; y <= CH; y += 10) q.lineTo(mx + Math.sin(y * 0.03) * 10, y); q.stroke(); }
      q.globalCompositeOperation = 'lighter';
      for (const k of chasmSet) { const [x, y] = k.split(',').map(Number); if (R() < 0.6) { q.globalAlpha = 0.07 + R() * 0.06; q.drawImage(blobSprite('#8aa0c0'), x * TILE - 20, y * TILE + 10, TILE + 40, TILE); } }
      q.globalAlpha = 1; q.globalCompositeOperation = 'source-over';
      g.drawImage(cv2, 0, 0);
      B.chasmTiles = chasmSet;
    }

    // ----- Road: dark edge, then the theme's surface -----
    const strokePath = (w, col) => {
      g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath(); for (const pp of paths) pp.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
    };
    const along = (step, fn) => { for (const pp of paths) for (let d = 0; d < pp.len; d += step) { const p = posAtPath(pp, d), q2 = posAtPath(pp, Math.min(pp.len, d + 2)); const dx = q2.x - p.x, dy = q2.y - p.y, L = Math.hypot(dx, dy) || 1; fn(p, -dy / L, dx / L, pp, d); } };
    strokePath(TILE + 6, 'rgba(0,0,0,.3)');
    if (TH.road === 'dirt') {
      along(6, (p, nx, ny) => { // worn, irregular edges: trodden earth spilling over the verge (in the border colour)
        for (const sd of [-1, 1]) {
          const ex = p.x + nx * sd * (TILE / 2 - 1), ey = p.y + ny * sd * (TILE / 2 - 1);
          if (onRoad(ex + nx * sd * 8, ey + ny * sd * 8)) continue;
          if (R() < 0.55) { g.fillStyle = shade(roadC, -0.3 + R() * 0.08); ellipse(g, ex + nx * sd * (R() * 3), ey + ny * sd * (R() * 3), 2.5 + R() * 4, 1.8 + R() * 2.4); }
        }
      });
      strokePath(TILE - 2, shade(roadC, -0.25));
      strokePath(TILE - 8, roadC);
      along(5, p => { // mottled earth
        for (let k = 0; k < 3; k++) {
          const ox = (R() - 0.5) * (TILE - 12), oy = (R() - 0.5) * (TILE - 12);
          g.fillStyle = shade(roadC, (R() - 0.5) * 0.35);
          g.beginPath(); g.ellipse(p.x + ox, p.y + oy, 3 + R() * 3, 2 + R() * 2.2, R() * 3, 0, TAU); g.fill();
        }
      });
      for (const sd of [-1, 1]) { // wheel ruts
        g.strokeStyle = 'rgba(25,16,8,.26)'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath();
        for (const pp of paths) { let first = true; for (let d = 0; d <= pp.len; d += 6) { const p = posAtPath(pp, d), q2 = posAtPath(pp, Math.min(pp.len, d + 2)); const dx = q2.x - p.x, dy = q2.y - p.y, L = Math.hypot(dx, dy) || 1; const w = Math.sin(d * 0.05 + sd) * 0.8; const x = p.x - dy / L * (sd * 7 + w), y = p.y + dx / L * (sd * 7 + w); if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y); } }
        g.stroke();
        g.strokeStyle = 'rgba(255,235,190,.06)'; g.lineWidth = 1; g.stroke();
      }
      for (let i = 0; i < 90; i++) { const p = pathAt(R()), x = p.x + (R() - 0.5) * (TILE - 10), y = p.y + (R() - 0.5) * (TILE - 10); g.fillStyle = '#5e5a50'; ellipse(g, x, y, 1.3 + R() * 1.2, 0.9 + R() * 0.7); g.fillStyle = 'rgba(200,195,180,.5)'; ellipse(g, x - 0.4, y - 0.4, 0.6, 0.4); }
    } else {
      strokePath(TILE - 2, shade(roadC, -0.25));
      // The surface texture is painted off-screen and masked to the road shape (destination-in).
      const tex = document.createElement('canvas'); tex.width = CW; tex.height = CH;
      const r = tex.getContext('2d');
      if (TH.road === 'cobbles') {
        cobbles(r, R, roadC, onRoad);
        r.strokeStyle = 'rgba(255,240,210,.07)'; r.lineWidth = TILE * 0.4; r.lineJoin = 'round'; r.lineCap = 'round'; // worn centre
        r.beginPath(); for (const pp of paths) pp.pts.forEach((p, i) => i ? r.lineTo(p.x, p.y) : r.moveTo(p.x, p.y)); r.stroke();
      } else if (TH.road === 'flag') {
        flagstones(r, R, roadC, 14, 10, onRoad, -0.2);
        r.fillStyle = 'rgba(175,150,115,.2)'; r.fillRect(0, 0, CW, CH); // trodden dust
        for (let i = 0; i < 90; i++) { const p = pathAt(R()); r.fillStyle = `rgba(40,32,24,${(0.08 + R() * 0.12).toFixed(3)})`; ellipse(r, p.x + (R() - 0.5) * 30, p.y + (R() - 0.5) * 30, 3 + R() * 7, 2 + R() * 4); }
      } else if (TH.road === 'slab') {
        flagstones(r, R, roadC, 20, 14, onRoad, -0.35);
        r.strokeStyle = 'rgba(60,100,60,.4)'; r.lineWidth = 1; r.beginPath();
        for (let i = 0; i < 60; i++) { const p = pathAt(R()), x = p.x + (R() - 0.5) * 30, y = p.y + (R() - 0.5) * 30; r.moveTo(x, y); r.lineTo(x + (R() - 0.5) * 10, y + (R() - 0.5) * 4); }
        r.stroke();
      } else if (TH.road === 'gravel') {
        r.fillStyle = roadC; r.fillRect(0, 0, CW, CH);
        for (let i = 0; i < 5000; i++) { const p = pathAt(R()), x = p.x + (R() - 0.5) * TILE, y = p.y + (R() - 0.5) * TILE; r.fillStyle = shade(roadC, (R() - 0.5) * 0.5); ellipse(r, x, y, 0.8 + R() * 1.2, 0.6 + R() * 0.8); }
      } else {
        for (const pp of paths) for (const sg of pp.segs) {
          const horiz = Math.abs(sg.b.x - sg.a.x) >= Math.abs(sg.b.y - sg.a.y);
          planks(r, R, roadC, Math.min(sg.a.x, sg.b.x) - TILE / 2, Math.min(sg.a.y, sg.b.y) - TILE / 2, Math.abs(sg.b.x - sg.a.x) + TILE, Math.abs(sg.b.y - sg.a.y) + TILE, 8, !horiz);
        }
      }
      if (theme === 'hall') { r.fillStyle = 'rgba(255,225,170,.1)'; r.fillRect(0, 0, CW, CH); } // polished, lighter aisle
      r.globalCompositeOperation = 'destination-in';
      r.strokeStyle = '#000'; r.lineWidth = TILE - 8;
      const roundy = TH.road === 'cobbles' || TH.road === 'gravel';
      r.lineJoin = roundy ? 'round' : 'miter'; r.lineCap = roundy ? 'round' : 'square';
      r.beginPath(); for (const pp of paths) pp.pts.forEach((p, i) => i ? r.lineTo(p.x, p.y) : r.moveTo(p.x, p.y)); r.stroke();
      g.drawImage(tex, 0, 0);
    }
    // Puddles on outdoor roads
    if (theme !== 'hall' && theme !== 'courtyard') for (let i = 0; i < 3; i++) {
      const p = pathAt(0.12 + R() * 0.76);
      if (chasmSet.has(Math.floor(p.x / TILE) + ',' + Math.floor(p.y / TILE))) continue;
      drawPuddle(g, B, p.x + (R() - 0.5) * 12, p.y + (R() - 0.5) * 10, 5 + R() * 5, 2.4 + R() * 2);
    }
    // Edging: pebbles and overhanging grass on grassy maps, roots in the forest, stone kerbs elsewhere
    if (grassy || TH.ground === 'forest' || TH.ground === 'rock') {
      along(14, (p, nx, ny) => {
        for (const sd of [-1, 1]) {
          const bx = p.x + nx * sd * (TILE / 2 - 1), by = p.y + ny * sd * (TILE / 2 - 1);
          if (tiles.has(Math.floor(bx / TILE) + ',' + Math.floor(by / TILE)) && R() < 0.5) continue;
          if (TH.ground === 'forest') continue;
          g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, bx + 0.6, by + 0.8, 3.4, 2.4);
          g.fillStyle = '#7d776b'; ellipse(g, bx, by, 3.2, 2.4);
          g.fillStyle = '#a39d8f'; ellipse(g, bx - 0.8, by - 0.8, 1.6, 1.1);
        }
      });
      if (grassy) { // grass tufts leaning over the road edge
        g.strokeStyle = shade(grassC, 0.15); g.lineWidth = 1; g.beginPath();
        along(4, (p, nx, ny) => {
          for (const sd of [-1, 1]) {
            if (R() < 0.45) continue;
            const bx = p.x + nx * sd * (TILE / 2 - 2), by = p.y + ny * sd * (TILE / 2 - 2);
            if (onRoad(bx + nx * sd * 6, by + ny * sd * 6)) continue;
            g.moveTo(bx + nx * sd * 3, by + ny * sd * 3); g.lineTo(bx - nx * sd * (2 + R() * 3) + (R() - 0.5) * 2, by - ny * sd * (2 + R() * 3) - 2);
          }
        });
        g.stroke();
      }
      if (TH.ground === 'forest') { // gnarled roots crossing the path
        for (let i = 0; i < 14; i++) {
          const p = pathAt(R()), a = R() * TAU, l = 14 + R() * 14;
          g.strokeStyle = '#1e140a'; g.lineWidth = 3.4; g.lineCap = 'round';
          g.beginPath(); g.moveTo(p.x - Math.cos(a) * l, p.y - Math.sin(a) * l * 0.6); g.quadraticCurveTo(p.x + (R() - 0.5) * 8, p.y + (R() - 0.5) * 8, p.x + Math.cos(a) * l, p.y + Math.sin(a) * l * 0.6); g.stroke();
          g.strokeStyle = '#4a3622'; g.lineWidth = 2; g.stroke();
        }
      }
    } else { // straight stone kerbs
      const kc = theme === 'hall' ? ['#8a857c', '#b4afa4'] : theme === 'chamber' ? ['#3e4a42', '#5e6e62'] : ['#8a857a', '#aaa598'];
      along(10, (p, nx, ny) => {
        const horiz = Math.abs(ny) > Math.abs(nx);
        for (const sd of [-1, 1]) {
          const bx = p.x + nx * sd * (TILE / 2 - 3), by = p.y + ny * sd * (TILE / 2 - 3);
          if (onRoad(bx + nx * sd * 6, by + ny * sd * 6)) continue;
          if (chasmSet.has(Math.floor(bx / TILE) + ',' + Math.floor(by / TILE))) continue;
          const w = horiz ? 9 : 4.5, h = horiz ? 4.5 : 9;
          g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(bx - w / 2 + 0.8, by - h / 2 + 1, w, h);
          g.fillStyle = kc[0]; g.fillRect(bx - w / 2, by - h / 2, w, h);
          g.fillStyle = kc[1]; g.fillRect(bx - w / 2, by - h / 2, w, 1.3);
        }
      });
      if (theme === 'courtyard') for (let i = 0; i < 6; i++) { const p = pathAt(R()), rr = 12 + R() * 10; g.globalAlpha = 0.5; g.drawImage(blobSprite('#120c08'), p.x - rr, p.y - rr * 0.6, rr * 2, rr * 1.2); g.globalAlpha = 1; }
    }

    // ----- Road tiles over the chasm: a covered wooden bridge; over a lake: a boardwalk -----
    const roadDir = (x, y) => (tiles.has((x - 1) + ',' + y) || tiles.has((x + 1) + ',' + y)) ? 'h' : 'v';
    const bridgeTile = (x, y, covered) => {
      const x0 = x * TILE, y0 = y * TILE, h = roadDir(x, y) === 'h';
      g.fillStyle = '#1a120a'; g.fillRect(x0 - (h ? 0 : 2), y0 - (h ? 2 : 0), TILE + (h ? 0 : 4), TILE + (h ? 4 : 0));
      planks(g, R, '#6a4e30', x0 + (h ? 0 : 5), y0 + (h ? 5 : 0), TILE - (h ? 0 : 10), TILE - (h ? 10 : 0), 6, h);
      if (!covered) return;
      for (const sd of [0, 1]) { // side walls with posts and a strip of the roof's eaves
        if (h) {
          const wy = sd ? y0 + TILE - 6 : y0;
          g.fillStyle = '#3e2a18'; g.fillRect(x0, wy, TILE, 6); g.fillStyle = '#5a3e24'; g.fillRect(x0, wy, TILE, 2);
          g.fillStyle = '#2a1c10'; for (let i = 0; i < 2; i++) g.fillRect(x0 + 2 + i * 20, wy - 1, 3, 8);
          g.fillStyle = 'rgba(40,30,30,.85)'; g.fillRect(x0, sd ? wy + 5 : wy - 3, TILE, 3);
        } else {
          const wx = sd ? x0 + TILE - 6 : x0;
          g.fillStyle = '#3e2a18'; g.fillRect(wx, y0, 6, TILE); g.fillStyle = '#5a3e24'; g.fillRect(wx, y0, 2, TILE);
          g.fillStyle = '#2a1c10'; for (let i = 0; i < 2; i++) g.fillRect(wx - 1, y0 + 2 + i * 20, 8, 3);
          g.fillStyle = 'rgba(40,30,30,.85)'; g.fillRect(sd ? wx + 5 : wx - 3, y0, 3, TILE);
        }
      }
      if (h && !tiles.has(x + ',' + (y - 1))) { // the north slope of the roof, seen leaning back over the dark
        g.fillStyle = '#1a100c'; g.fillRect(x0, y0 - 13, TILE, 12);
        g.fillStyle = '#5a2e22'; g.fillRect(x0, y0 - 12, TILE, 10);
        g.fillStyle = 'rgba(0,0,0,.35)'; for (let r = 0; r < 3; r++) g.fillRect(x0, y0 - 12 + r * 3.4, TILE, 0.9);
        g.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 8; i++) g.fillRect(x0 + i * 5 + (y0 % 2) * 2, y0 - 12, 0.8, 10);
        g.fillStyle = '#7a4232'; g.fillRect(x0, y0 - 13, TILE, 1.6); // ridge
      }
      g.strokeStyle = 'rgba(20,12,6,.5)'; g.lineWidth = 2; // roof trusses overhead
      if (h) line(g, x0 + TILE / 2, y0 + 3, x0 + TILE / 2, y0 + TILE - 3); else line(g, x0 + 3, y0 + TILE / 2, x0 + TILE - 3, y0 + TILE / 2);
    };
    for (const k of tiles) {
      const [x, y] = k.split(',').map(Number);
      if (chasmSet.has(k)) bridgeTile(x, y, true);
      else if (m.water && m.water.some(r => x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3])) bridgeTile(x, y, false);
    }
    if (chasmSet.size) for (const k of tiles) { // bridge portals where the road meets the chasm edge
      if (!chasmSet.has(k)) continue;
      const [x, y] = k.split(',').map(Number);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nk = (x + dx) + ',' + (y + dy);
        if (!tiles.has(nk) || chasmSet.has(nk)) continue;
        const px = x * TILE + (dx > 0 ? TILE : 0), py = y * TILE + (dy > 0 ? TILE : 0);
        g.fillStyle = '#2a1c10';
        if (dx) { g.fillRect(px - 3, y * TILE - 4, 6, 10); g.fillRect(px - 3, y * TILE + TILE - 6, 6, 10); }
        else { g.fillRect(x * TILE - 4, py - 3, 10, 6); g.fillRect(x * TILE + TILE - 6, py - 3, 10, 6); }
      }
    }

    // ----- Chamber channels: murky water; road tiles crossing them are flooded (enemies wade through) -----
    if (m.channels) for (const r of m.channels) {
      rectTiles(r, (x, y) => { if (!tiles.has(x + ',' + y)) B.blocked.add(x + ',' + y); });
      const wb = waterBody(r[0], r[1], r[2], r[3], true);
      B.channels.push(wb);
      rectTiles(r, (x, y) => { // re-draw the flooded road on top, half under water
        if (!tiles.has(x + ',' + y)) return;
        g.fillStyle = 'rgba(20,50,36,.62)'; g.fillRect(x * TILE, y * TILE, TILE, TILE);
        g.fillStyle = 'rgba(90,120,100,.6)'; for (let i = 0; i < 3; i++) ellipse(g, x * TILE + 8 + R() * 24, y * TILE + 8 + R() * 24, 4 + R() * 3, 2.4 + R() * 1.5); // stepping stones
      });
    }

    // ----- Station: the railway with sleepers, two rails, level crossings with warning signals, a platform edge -----
    if (m.rail) {
      const ry = m.rail.y, x0 = Math.max(0, m.rail.x0 == null ? 0 : m.rail.x0), x1 = Math.min(23, m.rail.x1 == null ? 23 : m.rail.x1);
      const cy = ry * TILE + TILE / 2, px0 = x0 * TILE - (x0 === 0 ? 20 : 0), px1 = (x1 + 1) * TILE + (x1 >= 23 ? 20 : 0);
      B.railY = cy;
      for (let x = x0; x <= x1; x++) if (!tiles.has(x + ',' + ry)) B.blocked.add(x + ',' + ry);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(px0, cy - 15, px1 - px0, 31);
      g.fillStyle = '#5a554c'; g.fillRect(px0, cy - 14, px1 - px0, 28); // ballast
      for (let i = 0; i < (px1 - px0) * 1.6; i++) { g.fillStyle = shade('#6a655a', (R() - 0.5) * 0.5); ellipse(g, px0 + R() * (px1 - px0), cy - 13 + R() * 26, 1 + R() * 1.2, 0.8 + R() * 0.6); }
      for (let x = px0 + 3; x < px1; x += 9) { g.fillStyle = '#1e140c'; g.fillRect(x - 0.5, cy - 11.5, 5, 24); g.fillStyle = '#4a3622'; g.fillRect(x, cy - 11, 4, 22); g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x, cy - 11, 1.2, 22); }
      for (let x = x0; x <= x1; x++) if (tiles.has(x + ',' + ry)) { // level crossing: planks between and around the rails
        planks(g, R, '#6a5236', x * TILE + 1, cy - 13, TILE - 2, 26, 5, false);
        B.crossings.push({ x:x * TILE + TILE / 2, y:cy });
      }
      for (const oy of [-6, 6]) {
        g.fillStyle = '#1a1a1e'; g.fillRect(px0, cy + oy - 1.5, px1 - px0, 3.4);
        g.fillStyle = '#9aa0a8'; g.fillRect(px0, cy + oy - 1.5, px1 - px0, 1.2);
      }
      // the platform edge along the north side of the line (outside the road)
      for (let x = x0; x <= x1; x++) {
        if (tiles.has(x + ',' + (ry - 1)) || tiles.has(x + ',' + ry)) continue;
        const bx = x * TILE, by = ry * TILE - 7;
        g.fillStyle = '#1e1c1a'; g.fillRect(bx, by + 5, TILE, 3);
        g.fillStyle = '#8a857a'; g.fillRect(bx, by, TILE, 5); g.fillStyle = '#a8a294'; g.fillRect(bx, by, TILE, 1.3);
        g.fillStyle = '#c9a54a'; g.fillRect(bx, by + 2, TILE, 1); // the painted safety line
      }
      for (const cr of B.crossings) for (const sd of [-1, 1]) { // crossing signals (crossbuck, bell and lamps)
        const sx = cr.x + sd * (TILE / 2 + 5), sy = sd < 0 ? cr.y - 13 : cr.y + 17;
        if (sx < 6 || sx > CW - 6) continue;
        B.decor.push({ kind:'sprite', x:sx, y:sy, spr:crossingSprite() });
        cr.lamps = cr.lamps || []; cr.lamps.push({ x:sx, y:sy - 27 });
      }
    }

    // ----- Square: the fountain basin (the column with its stone owl is a depth-sorted sprite) -----
    if (m.fountain) {
      const [fx, fy, fw, fh] = m.fountain;
      rectTiles(m.fountain, (x, y) => B.blocked.add(x + ',' + y));
      const cx = (fx + fw / 2) * TILE, cy = (fy + fh / 2) * TILE + 4, rx = fw * TILE / 2 - 4, ry = fh * TILE / 2 - 6;
      g.fillStyle = 'rgba(0,0,0,.4)'; ellipse(g, cx + 3, cy + 5, rx + 3, ry + 3);
      g.fillStyle = '#5e5a52'; ellipse(g, cx, cy + 2, rx, ry);
      g.fillStyle = '#8a857a'; ellipse(g, cx, cy, rx, ry);
      g.fillStyle = '#a8a294'; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, Math.PI, TAU); g.ellipse(cx, cy, rx - 3, ry - 3, 0, TAU, Math.PI, true); g.fill();
      const wg = g.createLinearGradient(0, cy - ry, 0, cy + ry); wg.addColorStop(0, '#2a5a74'); wg.addColorStop(1, '#123242');
      g.fillStyle = wg; ellipse(g, cx, cy + 1, rx - 5, ry - 5);
      g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(cx, cy + 1, rx - 5, ry - 5, 0, Math.PI, TAU); g.ellipse(cx, cy + 4, rx - 5, ry - 6, 0, TAU, Math.PI, true); g.fill();
      g.fillStyle = 'rgba(232,200,90,.8)'; for (let i = 0; i < 6; i++) { const a = R() * TAU, r = 0.3 + R() * 0.5; ellipse(g, cx + Math.cos(a) * (rx - 8) * r, cy + 1 + Math.sin(a) * (ry - 8) * r, 1.2, 0.7); } // wished-upon coins
      B.fountainFx = { x:cx, y:cy + 1, rx:rx - 5, ry:ry - 5, top:cy - 40 };
      B.decor.push({ kind:'sprite', x:cx, y:cy + 2, spr:fountainSprite() });
    }

    // ----- Hagrid's hut (2 x 2 tiles) -----
    if (m.hut) {
      const [hx, hy] = m.hut;
      rectTiles([hx, hy, 2, 2], (x, y) => B.blocked.add(x + ',' + y));
      const spr = hutSprite(), x = (hx + 1) * TILE, y = (hy + 2) * TILE - 6;
      g.globalAlpha = 0.6; g.drawImage(blobSprite('#3a2c1c'), x - 60, y - 30, 120, 50); g.globalAlpha = 1; // trodden yard
      B.decor.push({ kind:'sprite', x, y, spr });
      B.chimneys.push({ x:x + spr.chimney.x, y:y + spr.chimney.y });
      B.houseGlow.push({ x:x + spr.glow.x, y:y + spr.glow.y, ph:R() * 10 });
      for (let i = 0; i < 4; i++) { const px = x - 50 + R() * 100, py = y + 6 + R() * 22; if (!onRoad(px, py) && !B.blocked.has(Math.floor(px / TILE) + ',' + Math.floor(py / TILE))) drawPumpkin(g, px, py, 0.7 + R() * 0.5); } // the pumpkin patch
    }

    // ----- Grass tufts and small flowers -----
    if (grassy) for (let i = 0; i < (theme === 'village' || theme === 'station' ? 380 : 700); i++) {
      const x = R() * CW, y = R() * CH, key = Math.floor(x / TILE) + ',' + Math.floor(y / TILE);
      if (tiles.has(key) || B.blocked.has(key)) continue;
      g.strokeStyle = shade(grassC, 0.12 + R() * 0.12); g.lineWidth = 1;
      for (let k = -1; k <= 1; k++) line(g, x, y, x + k * 2 + (R() - 0.5), y - 4 - R() * 3);
      if (R() < 0.14) { // a small cluster of flowers
        const col = pickOne(['#e8e0a0', '#d9a0c8', '#f0f0f0', '#a8c8f0', '#f0b878']);
        for (let k = 0; k < 3; k++) { g.fillStyle = col; circle(g, x + (R() - 0.5) * 6, y - 4 - R() * 3, 1.2); }
        g.fillStyle = '#fff6c0'; circle(g, x, y - 5, 0.5);
      }
    }

    // ----- Decorations on tiles not next to the road (keeps the good building spots free) -----
    const nearRoad = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (tiles.has((x + dx) + ',' + (y + dy))) return true; return false; };
    const baked = [];
    const decorList = m.decor && m.decor.length ? m.decor : ['rock'];
    for (let y = 0; y < 15; y++) for (let x = 0; x < 24; x++) {
      const key = x + ',' + y;
      if (tiles.has(key) || B.blocked.has(key) || nearRoad(x, y) || x >= 22) continue;
      const edge = x === 0 || y === 0 || y === 14;
      if (R() < (edge ? (m.decorEdge || 0) : (m.decorRate || 0))) {
        B.blocked.add(key);
        const kind = pickOne(decorList);
        const cx = x * TILE + TILE / 2 + (R() - 0.5) * 10, cy = y * TILE + TILE - 6;
        if (kind === 'pine' || kind === 'oak') B.decor.push({ kind, x:cx, y:cy, s:0.9 + R() * 0.4, seed:Math.floor(R() * 1e9), ph:R() * 10 });
        else if (kind === 'house') {
          const spr = houseSprite(Math.floor(R() * 1e9));
          B.decor.push({ kind:'sprite', x:cx, y:cy, spr });
          B.chimneys.push({ x:cx + spr.chimney.x, y:cy + spr.chimney.y });
          B.houseGlow.push({ x:cx + spr.glow.x, y:cy + spr.glow.y, ph:R() * 10 });
        } else if (kind === 'lamp') { B.decor.push({ kind:'sprite', x:cx, y:cy, spr:lampSprite() }); B.lamps.push({ x:cx, y:cy - 41, ph:R() * 10 }); }
        else if (kind === 'pillar') B.decor.push({ kind:'sprite', x:cx, y:cy, spr:pillarSprite(Math.floor(R() * 1e9)) });
        else if (kind === 'statue') B.decor.push({ kind:'sprite', x:cx, y:cy, spr:statueSprite(Math.floor(R() * 1e9)) });
        else if (kind === 'serpent') B.decor.push({ kind:'sprite', x:cx, y:cy, spr:serpentSprite(Math.floor(R() * 1e9)) });
        else if (kind === 'stall') B.decor.push({ kind:'sprite', x:cx, y:cy, spr:stallSprite(Math.floor(R() * 1e9)) });
        else if (kind === 'web') B.decor.push({ kind:'sprite', x:cx, y:cy, spr:webSprite(Math.floor(R() * 1e9)) });
        else if (kind === 'sign') B.decor.push({ kind:'sprite', x:cx, y:cy, spr:signSprite() });
        else if (kind === 'banner') B.decor.push({ kind:'hbanner', x:cx, y:cy, house:pickR(R, HOUSE_LIST), ph:R() * 10 });
        else if (kind === 'candle') {
          baked.push({ kind, x:cx, y:cy });
          const n = 2 + Math.floor(R() * 2);
          for (let k = 0; k < n; k++) B.candles.push({ x:cx + (R() - 0.5) * 26, y:cy - 44 - R() * 20, ph:R() * 10 });
        } else if (kind === 'table') { // spans two tiles when the right neighbour is free too
          const k2 = (x + 1) + ',' + y;
          let len = TILE - 6;
          if (x + 1 < 22 && !tiles.has(k2) && !B.blocked.has(k2) && !nearRoad(x + 1, y)) { B.blocked.add(k2); len = TILE * 2 - 6; }
          baked.push({ kind, x:x * TILE + 3 + len / 2, y:cy, len });
        } else if (kind === 'rubble') {
          baked.push({ kind, x:cx, y:cy });
          if (R() < 0.35) B.fires.push({ x:cx + (R() - 0.5) * 10, y:cy - 3, s:0.8 + R() * 0.4, ph:R() * 10 });
        } else baked.push({ kind, x:cx, y:cy });
      }
    }
    if (m.stands) for (let x = 0; x < 22; x += 3) {
      if (tiles.has(x + ',0') || tiles.has((x + 1) + ',0')) continue;
      B.blocked.add(x + ',0'); B.blocked.add((x + 1) + ',0');
      B.decor.push({ kind:'stand', x:x * TILE + 6, y:TILE - 2, w:TILE * 2 - 12, color:pickOne(['#7a1e1e', '#1e3a7a', '#1e6a3a', '#c9a227']) });
    }
    if (m.hoops) for (const [hx, hy] of m.hoops) { B.blocked.add(hx + ',' + hy); B.decor.push({ kind:'hoop', x:hx * TILE + TILE / 2, y:hy * TILE + TILE - 6, h:34 + R() * 14, ph:R() * 10 }); }
    baked.sort((a, b) => a.y - b.y);
    for (const d of baked) {
      const k = d.kind;
      if (k === 'rock') drawRock(g, d.x, d.y, 0.8 + R() * 0.5, R);
      else if (k === 'bush') drawBush(g, d.x, d.y, 1, R);
      else if (k === 'pumpkin') { drawPumpkin(g, d.x - 6, d.y, 0.9); drawPumpkin(g, d.x + 7, d.y - 4, 0.7); }
      else if (k === 'barrel') drawBarrels(g, d.x, d.y, R);
      else if (k === 'fence') drawFence(g, d.x, d.y, R);
      else if (k === 'rubble') drawRubble(g, d.x, d.y, R);
      else if (k === 'table') drawTable(g, d.x, d.y, d.len, R);
      else if (k === 'candle') drawCandleStand(g, d.x, d.y);
      else if (k === 'bench') drawBench(g, d.x, d.y);
      else if (k === 'crate') drawCrates(g, d.x, d.y, R);
      else if (k === 'luggage') drawLuggage(g, d.x, d.y, R);
      else if (k === 'cart') drawCart(g, d.x, d.y, R);
      else if (k === 'woodpile') drawWoodpile(g, d.x, d.y, R);
      else if (k === 'mushroom') drawMushrooms(g, B, d.x, d.y, R);
      else if (k === 'log') drawLog(g, d.x, d.y, R);
      else if (k === 'boat') drawBoat(g, d.x, d.y, R);
      else if (k === 'reed') drawReeds(g, d.x, d.y, R);
      else if (k === 'puddle') drawPuddle(g, B, d.x, d.y - 6, 9 + R() * 5, 4 + R() * 2);
      else drawRock(g, d.x, d.y, 0.8 + R() * 0.5, R); // unknown decor keys fall back to a rock
    }
    // The Great Hall's enchanted candles float everywhere
    if (theme === 'hall') for (let i = 0; i < 20 && B.candles.length < 64; i++) B.candles.push({ x:20 + R() * (CW - 160), y:30 + R() * (CH - 70), ph:R() * 10 });

    // ----- Torch posts / street lamps along the road (flames are animated); none inside the Great Hall -----
    if (TH.light !== 'none') for (const pp of paths) for (let d = pp.i ? 50 : 60; d < pp.len - (pp.i ? 260 : 40); d += 150 + R() * 60) {
      const p = posAtPath(pp, d), q = posAtPath(pp, d + 2);
      const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
      const sd = R() < 0.5 ? -1 : 1;
      const tx = p.x - dy / L * sd * (TILE / 2 + 4), ty = p.y + dx / L * sd * (TILE / 2 + 4);
      const key = Math.floor(tx / TILE) + ',' + Math.floor(ty / TILE);
      if (tiles.has(key) || B.blocked.has(key) || (B.spots && B.spots.has(key)) || tx < 10 || tx > CW - 60 || ty < 20 || ty > CH - 5) continue; // never on a build spot
      if (TH.light === 'lamp') { B.decor.push({ kind:'sprite', x:tx, y:ty, spr:lampSprite() }); B.lamps.push({ x:tx, y:ty - 41, ph:R() * 10 }); continue; }
      drawTorchPost(g, tx, ty);
      B.torches.push({ x:tx, y:ty - 21, ph:R() * 10 });
    }

    // ----- Entry forest edge on the left (dynamic so it sways) -----
    if (grassy || TH.ground === 'forest') for (const pp of paths) {
      const p0 = pp.pts[0];
      if (p0.x > 0 || paths.some(o => o.i < pp.i && o.pts[0].y === p0.y && o.pts[0].x === p0.x)) continue; // left-edge entrances only, once each
      for (let i = 0; i < 9; i++) {
        const y = p0.y + (i - 4) * 18 + (R() - 0.5) * 6;
        if (Math.abs(y - p0.y) < 26) continue;
        B.decor.push({ kind:R() < 0.25 && TH.ground !== 'forest' ? 'oak' : 'pine', x:6 + R() * 10, y:y + 10, s:1.1, seed:Math.floor(R() * 1e9), ph:R() * 10 });
      }
    }
    // Deep forest: the canopy closes in along the top and bottom edges
    if (TH.forest) for (let x = -10; x < CW - 90; x += 26 + R() * 18) for (const yy of [22, CH + 8]) {
      if (onRoad(x, yy < 100 ? 10 : CH - 10)) continue;
      B.decor.push({ kind:R() < 0.7 ? 'pine' : 'oak', x, y:yy + R() * 6, s:1.2 + R() * 0.4, seed:Math.floor(R() * 1e9), ph:R() * 10 });
    }

    lifePass(g, B, R, { indoor:theme === 'hall' || theme === 'chamber' || theme === 'courtyard' || theme === 'square' });
    // ----- Final light: vignette (stronger in the forest and the Chamber) -----
    const vg = g.createRadialGradient(CW / 2, CH / 2, CH * 0.35, CW / 2, CH / 2, CH * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, TH.forest || theme === 'chamber' ? 'rgba(0,0,0,.68)' : 'rgba(0,0,0,.5)');
    g.fillStyle = vg; g.fillRect(0, 0, CW, CH);
    initBattle(B);
    return c;
  }
  // Level-crossing signal: a post with a crossbuck, a bell and two lamps (the lamps flash in lightSources).
  let crossSpr = null;
  function crossingSprite() {
    if (crossSpr) return crossSpr;
    crossSpr = makeSprite(30, 44, 15, 40, g => {
      shadow(g, 2, 1, 5, 2);
      g.fillStyle = '#1e1e22'; g.fillRect(-1.2, -30, 2.4, 30); g.fillRect(-3, -2, 6, 2);
      g.save(); g.translate(0, -22);
      for (const a of [0.6, -0.6]) { g.save(); g.rotate(a); g.fillStyle = '#1a1a1a'; g.fillRect(-9, -1.8, 18, 3.6); g.fillStyle = '#e8e0d0'; g.fillRect(-8.6, -1.4, 17.2, 2.8); g.fillStyle = '#a81e1e'; g.fillRect(-3, -1.4, 2, 2.8); g.fillRect(2, -1.4, 2, 2.8); g.restore(); }
      g.restore();
      g.fillStyle = '#1a1a1e'; g.fillRect(-6, -29, 12, 3); circle(g, -5, -27.5, 2.4); circle(g, 5, -27.5, 2.4);
      g.fillStyle = '#4a1010'; circle(g, -5, -27.5, 1.6); circle(g, 5, -27.5, 1.6);
      g.fillStyle = '#c9a54a'; g.beginPath(); g.arc(0, -32, 2.6, Math.PI, TAU); g.lineTo(2.6, -31); g.lineTo(-2.6, -31); g.fill(); // the bell
    });
    return crossSpr;
  }
  // The fountain's central column with a stone owl on top.
  let fountainSpr = null;
  function fountainSprite() {
    if (fountainSpr) return fountainSpr;
    fountainSpr = makeSprite(40, 66, 20, 60, g => {
      g.fillStyle = '#5e5a52'; ellipse(g, 0, -1, 8, 3);
      g.fillStyle = '#1a1816'; g.fillRect(-4.6, -32, 9.2, 31);
      g.fillStyle = '#8a857a'; g.fillRect(-4, -32, 8, 31); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(1, -32, 3, 31); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(-3.4, -32, 1.4, 31);
      g.fillStyle = '#a8a294'; ellipse(g, 0, -32, 9, 3); g.fillStyle = '#5e5a52'; ellipse(g, 0, -31.5, 7, 2);
      g.fillStyle = '#1a1816'; ellipse(g, 0, -40, 5.2, 7.2); // the owl
      g.fillStyle = '#9a958a'; ellipse(g, 0, -40, 4.6, 6.6); g.fillStyle = 'rgba(0,0,0,.25)'; ellipse(g, 1.6, -39, 2.4, 5.6);
      g.fillStyle = '#9a958a'; poly(g, [[-4, -45], [-3, -49], [-1.5, -45.5]]); poly(g, [[4, -45], [3, -49], [1.5, -45.5]]);
      g.fillStyle = '#4a4740'; circle(g, -1.6, -43, 1.2); circle(g, 1.6, -43, 1.2); g.fillStyle = '#c9a54a'; poly(g, [[-0.6, -41.5], [0.6, -41.5], [0, -40]]);
    });
    return fountainSpr;
  }

  // Extra per-battle state used only by the art layer.
  function initBattle(B) {
    const TH = themeOf(B), th = B.map.theme;
    const fogN = TH.forest || th === 'bridge' || th === 'boathouse' ? 11 : th === 'chamber' ? 9 : 7;
    B.fog = [];
    for (let i = 0; i < fogN; i++) B.fog.push({ x:Math.random() * CW, y:Math.random() * CH, r:120 + Math.random() * 140, v:6 + Math.random() * 10, a:(0.05 + Math.random() * 0.05) * (th === 'chamber' ? 0.8 : 1) });
    B.fogCol = th === 'chamber' ? '#a8e0c0' : TH.forest ? '#b8d0c8' : '#cfe0ff';
    B.chasmMist = null;
    if (B.chasmTiles && B.chasmTiles.size) { // mist rising out of the chasm
      const xs = [...B.chasmTiles].map(k => +k.split(',')[0]), x0 = Math.min(...xs) * TILE, x1 = (Math.max(...xs) + 1) * TILE;
      B.chasmMist = [];
      for (let i = 0; i < 9; i++) B.chasmMist.push({ x:x0 + Math.random() * (x1 - x0), y:Math.random() * CH, r:30 + Math.random() * 30, v:6 + Math.random() * 8, ph:Math.random() * 6 });
    }
    B.clouds = [];
    if (th !== 'chamber') for (let i = 0; i < 3; i++) B.clouds.push({ x:Math.random() * CW, y:Math.random() * CH, r:200 + Math.random() * 120, v:10 + Math.random() * 6 });
    B.decals = []; B.spirits = []; B.vines = []; B.bolts = []; B.ripples = [];
    B.banner = null; B.bombT = 2 + Math.random() * 2;
    // Ambient life: grass tufts that sway (outdoors), bats and owls crossing the night sky, fish in the lake
    B.bats = []; B.batT = 3 + Math.random() * 4; B.fishT = 3 + Math.random() * 4; B.owlT = 8 + Math.random() * 10; B.dripT = 1;
    B.grass = [];
    if (TH.grassy && B.path && B.path.tiles) {
      const R = rng(B.map.name.length * 977 + 13);
      for (let i = 0; i < 260 && B.grass.length < 90; i++) {
        const x = R() * (CW - 60) + 6, y = R() * (CH - 20) + 10, cx = Math.floor(x / TILE), cy = Math.floor(y / TILE);
        if (B.path.tiles.has(cx + ',' + cy) || (B.blocked && B.blocked.has(cx + ',' + cy))) continue;
        if ((B.water || []).some(w => x > w.x - 4 && x < w.x + w.w + 4 && y > w.y - 4 && y < w.y + w.h + 4)) continue;
        B.grass.push({ x, y, h:3 + R() * 4, ph:R() * 6 });
      }
    }
  }

  // The Whomping Willow: trunk sprite plus seven long whip-like branches with drooping leaf strands. Idle: a slow creak;
  // B.willow.swing (0..1) whips the branches toward B.willowAng and down to the ground.
  const WILLOW_BR = [-2.6, -2.1, -1.55, -1.0, -0.5, 0.05, 0.6];
  function drawWillow(g, B, time) {
    const G = B.willowGeo; if (!G) return;
    const spr = willowTrunkSprite();
    g.drawImage(spr.c, G.x - spr.ox, G.y - spr.oy);
    const w = B.willow || {}, sw = w.swing > 0 ? Math.sin(Math.min(1, w.swing) * Math.PI) : 0, aim = B.willowAng == null ? 0 : B.willowAng;
    const cx = G.x - 2, cy = G.y - 58;
    g.lineCap = 'round';
    const strands = [], clumps = [];
    for (let i = 0; i < WILLOW_BR.length; i++) {
      let a = WILLOW_BR[i] + Math.sin(time * 1.1 + i * 1.7) * 0.07;
      let d = aim - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
      const pull = sw * Math.max(0, 1 - Math.abs(d) / 1.6);
      a += d * pull * 0.85;
      const len = 46 + (i % 3) * 8 + pull * 26, droop = 10 + pull * 52;
      const tx = cx + Math.cos(a) * len, ty = cy + Math.sin(a) * len * 0.6 + droop;
      const mx = cx + Math.cos(a) * len * 0.5, my = cy + Math.sin(a) * len * 0.3 - 14 + pull * 10;
      g.strokeStyle = '#1a120a'; g.lineWidth = 6.4; g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(mx, my, tx, ty); g.stroke();
      g.strokeStyle = '#4e3e2c'; g.lineWidth = 4.4; g.stroke();
      g.strokeStyle = '#6a5640'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx, cy - 1.5); g.quadraticCurveTo(mx, my - 1.5, tx, ty - 1); g.stroke();
      for (let k = 1; k <= 6; k++) { const u = 0.2 + k * 0.13, px = (1 - u) * (1 - u) * cx + 2 * (1 - u) * u * mx + u * u * tx, py = (1 - u) * (1 - u) * cy + 2 * (1 - u) * u * my + u * u * ty; strands.push(px, py, Math.sin(time * 2 + i + k) * 2 + pull * Math.cos(a) * 6); }
      for (const u of [0.5, 0.75, 1]) { const px = (1 - u) * (1 - u) * cx + 2 * (1 - u) * u * mx + u * u * tx, py = (1 - u) * (1 - u) * cy + 2 * (1 - u) * u * my + u * u * ty; clumps.push(px, py, 5 + u * 4); }
      if (pull > 0.6 && Q > 0) { g.fillStyle = 'rgba(120,100,70,.5)'; ellipse(g, tx, ty + 2, 8 * pull, 2.6 * pull); } // dust where it slams down
    }
    g.strokeStyle = '#2e4a22'; g.lineWidth = 1.6; g.beginPath(); // drooping leaf strands, one batched path
    for (let i = 0; i < strands.length; i += 3) { g.moveTo(strands[i], strands[i + 1]); g.quadraticCurveTo(strands[i] + strands[i + 2] * 0.5, strands[i + 1] + 7, strands[i] + strands[i + 2], strands[i + 1] + 14); }
    g.stroke();
    g.strokeStyle = '#4a7a34'; g.lineWidth = 0.9; g.stroke();
    g.fillStyle = '#3a5a28'; for (let i = 0; i < strands.length; i += 3) ellipse(g, strands[i] + strands[i + 2], strands[i + 1] + 14, 1.6, 2.6);
    // leafy clumps along the branches (dark rim, body, moonlit top)
    g.fillStyle = '#12200e'; for (let i = 0; i < clumps.length; i += 3) circle(g, clumps[i] + 0.6, clumps[i + 1] + 1, clumps[i + 2] + 1.2);
    g.fillStyle = '#2c4a22'; for (let i = 0; i < clumps.length; i += 3) circle(g, clumps[i], clumps[i + 1], clumps[i + 2]);
    g.fillStyle = '#44702e'; for (let i = 0; i < clumps.length; i += 3) circle(g, clumps[i] - clumps[i + 2] * 0.3, clumps[i + 1] - clumps[i + 2] * 0.35, clumps[i + 2] * 0.5);
  }
  // The Hogwarts Express on the station's rail: B.train.x is the front of the locomotive in canvas px.
  function drawTrain(g, B, time) {
    const tr = B.train; if (!tr || tr.x == null || B.railY == null) return;
    if (B.trLastX != null && Math.abs(tr.x - B.trLastX) > 0.3) B.trDir = tr.x > B.trLastX ? 1 : -1;
    B.trLastX = tr.x;
    const dir = B.trDir || 1, y = B.railY + 8, front = tr.x;
    const LOCO = 70, TEND = 26, CAR = 62, GAP = 4, NCAR = 2, total = LOCO + TEND + GAP + NCAR * (CAR + GAP); // about TRAIN_LEN (230) of the game
    const back = front - dir * total;
    if (Math.max(front, back) < -20 || Math.min(front, back) > CW + 20) return;
    g.save(); g.translate(front, y); g.scale(dir, 1); // drawn facing right, the front at 0
    const wheel = (x, r) => {
      g.fillStyle = '#0e0e10'; circle(g, x, -r, r); g.fillStyle = '#7a1010'; circle(g, x, -r, r - 1.4);
      g.strokeStyle = '#0e0e10'; g.lineWidth = 0.8; const a = (tr.x * dir) / r;
      for (let k = 0; k < 3; k++) line(g, x + Math.cos(a + k * 1.05) * (r - 1.4), -r + Math.sin(a + k * 1.05) * (r - 1.4), x - Math.cos(a + k * 1.05) * (r - 1.4), -r - Math.sin(a + k * 1.05) * (r - 1.4));
      g.fillStyle = '#c9a54a'; circle(g, x, -r, 0.9);
    };
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-total, -2, total, 4);
    let x = -LOCO - TEND - GAP;
    for (let c = 0; c < NCAR; c++) { // carriages: scarlet, a black roof, warmly lit windows
      const x0 = x - CAR;
      g.fillStyle = '#0e0a0a'; g.fillRect(x0 - 0.8, -31, CAR + 1.6, 26);
      g.fillStyle = '#9a1414'; g.fillRect(x0, -30, CAR, 24);
      g.fillStyle = '#2a2a30'; roundRect(g, x0 - 1, -34, CAR + 2, 5, 2.5); g.fill();
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x0, -29, CAR, 2);
      g.fillStyle = '#c9a54a'; g.fillRect(x0, -11, CAR, 1);
      for (let i = 0; i < 5; i++) { g.fillStyle = '#2a1a10'; g.fillRect(x0 + 4 + i * 11.6, -26, 8, 9); g.fillStyle = '#ffd27a'; g.fillRect(x0 + 5 + i * 11.6, -25, 6, 7); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x0 + 5 + i * 11.6, -25, 2.5, 3); }
      wheel(x0 + 9, 4); wheel(x0 + 19, 4); wheel(x0 + CAR - 19, 4); wheel(x0 + CAR - 9, 4);
      g.fillStyle = '#1a1a1e'; g.fillRect(x0 + CAR, -12, GAP, 2);
      x = x0 - GAP;
    }
    const t0 = -LOCO - TEND; // the tender with coal
    g.fillStyle = '#0e0a0a'; g.fillRect(t0 - 0.8, -27, TEND + 1.6, 22); g.fillStyle = '#9a1414'; g.fillRect(t0, -26, TEND, 20);
    g.fillStyle = '#1a1a1c'; for (let i = 0; i < 6; i++) circle(g, t0 + 4 + i * 4.4, -27, 2.4);
    g.fillStyle = '#c9a54a'; g.fillRect(t0, -11, TEND, 1);
    wheel(t0 + 8, 4.5); wheel(t0 + TEND - 8, 4.5);
    // locomotive: cab, boiler, smokestack, dome, cowcatcher, big driving wheels and the rod
    const L0 = -LOCO;
    g.fillStyle = '#0e0a0a'; g.fillRect(L0 - 0.8, -40, 24, 35); g.fillStyle = '#9a1414'; g.fillRect(L0, -39, 22.4, 33);
    g.fillStyle = '#1a1a1e'; g.fillRect(L0 - 2, -43, 27, 5);
    g.fillStyle = '#2a1a10'; g.fillRect(L0 + 5, -34, 12, 10); g.fillStyle = '#ffc860'; g.fillRect(L0 + 6, -33, 10, 8);
    g.fillStyle = '#0e0a0a'; roundRect(g, L0 + 20, -31, LOCO - 26, 21, 9); g.fill();
    g.fillStyle = '#8a1212'; roundRect(g, L0 + 21, -30, LOCO - 28, 19, 8.5); g.fill();
    g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(L0 + 24, -28, LOCO - 34, 3);
    g.fillStyle = '#c9a54a'; for (let i = 0; i < 4; i++) g.fillRect(L0 + 30 + i * 10, -30, 1.4, 19); // brass bands
    g.fillStyle = '#1a1a1e'; ellipse(g, -6, -20.5, 3, 9.5); // smokebox door
    g.fillStyle = '#0e0e10'; g.fillRect(-16, -44, 7, 14); g.fillRect(-17.5, -46, 10, 3); // smokestack
    g.fillStyle = '#c9a54a'; ellipse(g, L0 + 46, -32, 4, 3.4); // steam dome
    g.fillStyle = '#1a1a1e'; poly(g, [[-4, -8], [6, -2], [-4, -2]]); // cowcatcher
    wheel(L0 + 30, 7); wheel(L0 + 47, 7); wheel(-12, 4.5);
    const ra = (tr.x * dir) / 7;
    g.strokeStyle = '#b8b8c0'; g.lineWidth = 1.4; line(g, L0 + 30 + Math.cos(ra) * 4, -7 + Math.sin(ra) * 4, L0 + 47 + Math.cos(ra) * 4, -7 + Math.sin(ra) * 4);
    g.fillStyle = '#ffe9a0'; circle(g, -3, -30, 2.2); // headlamp (its glow is in the light pass)
    g.fillStyle = '#e8d8a8'; g.font = 'bold 5px Georgia'; g.textAlign = 'center'; g.fillText('5972', L0 + 11, -8);
    g.restore();
  }
  // Dynamic decor as depth-sortable draw items.
  function decorItems(B, time) {
    const out = [];
    const wind = Math.sin(time * 0.7) * 1.5 + Math.sin(time * 1.9) * 0.8;
    for (const d of B.decor) {
      if (d.kind === 'pine') out.push({ y:d.y, f:g => drawPine(g, d.x, d.y, d.s, d.seed, wind * d.s + Math.sin(time * 2.3 + d.ph) * 0.6) });
      else if (d.kind === 'oak') out.push({ y:d.y, f:g => drawOak(g, d.x, d.y, d.s, d.seed, wind * 0.8 + Math.sin(time * 2 + d.ph) * 0.6) });
      else if (d.kind === 'stand') out.push({ y:d.y, f:g => drawStand(g, d.x, d.y, d.w, d.color, time) });
      else if (d.kind === 'hoop') out.push({ y:d.y, f:g => drawHoop(g, d.x, d.y, d.h, Math.sin(time * 1.3 + d.ph) * 1.2) });
      else if (d.kind === 'sprite') out.push({ y:d.y, f:g => g.drawImage(d.spr.c, d.x - d.spr.ox, d.y - d.spr.oy) });
      else if (d.kind === 'hbanner') out.push({ y:d.y, f:g => drawHouseBanner(g, d.x, d.y, d.house, time, d.ph) });
      else if (d.kind === 'willow') out.push({ y:d.y, f:g => drawWillow(g, B, time) });
    }
    if (B.train && B.railY != null) out.push({ y:B.railY + 8, f:g => drawTrain(g, B, time) });
    return out;
  }

  // Live map gimmicks, drawn by the game right after the ground layers (before towers and enemies). No-op on other maps.
  function drawMapLive(g, B, time) {
    const dt = B.mlT == null ? 0 : Math.max(0, Math.min(0.1, time - B.mlT)); B.mlT = time;
    if (B.train && B.railY != null && B.train.x != null) { // locomotive steam
      const dir = B.trDir || 1, sx = B.train.x - dir * 12.5, sy = B.railY + 8 - 46;
      if (sx > -30 && sx < CW + 30 && Math.random() < dt * (Q ? 22 : 8)) addP(B, { x:sx + rand(-2, 2), y:sy, vx:-dir * rand(10, 30), vy:-rand(25, 45), g:0, drag:0.4, life:1.6, max:1.6, size:4.5, rgb:'200,200,205', kind:'smoke' });
      if (sx > -30 && sx < CW + 30) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(Math.min(B.train.x, B.train.x - dir * 400), B.railY + 4, 400, 10); }
    }
    if (B.willowGeo) { // the swinging canopy's shadow on the ground
      const G = B.willowGeo, sw = B.willow && B.willow.swing > 0 ? Math.sin(Math.min(1, B.willow.swing) * Math.PI) : 0;
      g.globalAlpha = 0.28 + sw * 0.1; g.drawImage(blobSprite('#000'), G.x - 70 + Math.cos(B.willowAng || 0) * sw * 30, G.y - 26 + Math.sin(B.willowAng || 0) * sw * 16, 140, 52); g.globalAlpha = 1;
      if (sw > 0.85 && !B.willowDust) { B.willowDust = true; const a = B.willowAng || 0; smoke(B, G.x + Math.cos(a) * 70, G.y + Math.sin(a) * 40, 8, '110,95,70', 6, 10); }
      if (sw < 0.3) B.willowDust = false;
    }
  }

  // Ground layer drawn right after the background: swaying grass, water shimmer, puddles, the fountain and decals.
  function drawGround(g, B, time) {
    phaseB = B; // boss phase bursts spawn their particles into this battle
    prepareEnemies(B, time); // the enemy figure atlas of this frame (see drawEnemy)
    if (Q > 0 && B.grass && B.grass.length) { // all tufts in one path, swaying with the same wind as the trees
      const wind = Math.sin(time * 0.7) * 1.5 + Math.sin(time * 1.9) * 0.8;
      g.strokeStyle = 'rgba(120,150,70,.55)'; g.lineWidth = 1; g.beginPath();
      for (const t of B.grass) {
        const sw = (wind + Math.sin(time * 2.6 + t.ph) * 0.7) * t.h * 0.18;
        for (let i = -1; i <= 1; i++) { g.moveTo(t.x + i * 1.6, t.y); g.quadraticCurveTo(t.x + i * 2, t.y - t.h * 0.6, t.x + i * 2.4 + sw, t.y - t.h * (i ? 0.8 : 1)); }
      }
      g.stroke();
    }
    const waters = B.channels && B.channels.length ? B.water.concat(B.channels) : B.water;
    for (const w of waters) {
      const chan = B.channels && B.channels.includes(w);
      g.save(); roundRect(g, w.x, w.y, w.w, w.h, w.r || 18); g.clip();
      g.strokeStyle = chan ? 'rgba(160,220,180,.18)' : 'rgba(190,225,255,.22)'; g.lineWidth = 1.2;
      const nr = Math.max(3, Math.round((Q ? 14 : 6) * Math.min(1, w.w * w.h / 24000)));
      for (let i = 0; i < nr; i++) {
        const rx = w.x + ((i * 53 + time * 9) % w.w), ry = w.y + ((i * 37) % w.h) + Math.sin(time + i) * 3;
        g.beginPath(); g.ellipse(rx, ry, 5 + (i % 4) * 3, 1.3, 0, 0, TAU); g.stroke();
      }
      if (Q > 0) { // the shallow edge laps against the bank
        g.strokeStyle = `rgba(200,230,255,${(0.08 + 0.06 * Math.sin(time * 1.7 + w.x)).toFixed(3)})`; g.lineWidth = 1.4;
        const ins = 3 + Math.sin(time * 1.7 + w.x) * 1.5; roundRect(g, w.x + ins, w.y + ins, w.w - ins * 2, w.h - ins * 2, Math.max(2, (w.r || 18) - ins)); g.stroke();
      }
      if (!chan) { // moon reflection: a broken shimmering column
        const mx = w.x + w.w * 0.6;
        g.globalCompositeOperation = 'lighter';
        for (let y = w.y + 8; y < w.y + w.h - 6; y += 6) {
          const wv = Math.sin(time * 3 + y * 0.2) * 4, len = 6 + Math.sin(time * 2 + y) * 4;
          g.fillStyle = `rgba(200,220,255,${(0.18 + Math.sin(time * 4 + y) * 0.08).toFixed(3)})`;
          g.fillRect(mx + wv - len / 2, y, len, 1.6);
        }
      }
      g.restore();
    }
    if (B.puddles && B.puddles.length && Q > 0) { // a moon glint in each puddle
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const p of B.puddles) { g.fillStyle = `rgba(190,215,240,${(0.12 + 0.08 * Math.sin(time * 1.3 + p.x)).toFixed(3)})`; ellipse(g, p.x + p.rx * 0.25 + Math.sin(time * 0.9 + p.y) * 0.8, p.y - p.ry * 0.2, p.rx * 0.35, p.ry * 0.25); }
      g.restore();
    }
    if (B.fountainFx) { // the fountain: water arcing from the column into the basin, rings on the surface
      const F = B.fountainFx;
      g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      g.strokeStyle = 'rgba(170,210,240,.35)'; g.lineWidth = 1.2; g.beginPath();
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + time * 0.2, ex = F.x + Math.cos(a) * F.rx * 0.6, ey = F.y + Math.sin(a) * F.ry * 0.6; g.moveTo(F.x, F.top); g.quadraticCurveTo(F.x + Math.cos(a) * F.rx * 0.35, F.top - 8, ex, ey); }
      g.stroke();
      g.fillStyle = 'rgba(210,235,255,.6)';
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU + time * 0.2, u = (time * 1.4 + i * 0.37) % 1, ex = Math.cos(a) * F.rx * 0.6, ey = Math.sin(a) * F.ry * 0.6; const px = F.x + ex * u, py = F.top + (F.y + ey - F.top) * u - Math.sin(u * Math.PI) * 10; circle(g, px, py, 0.9); }
      g.strokeStyle = 'rgba(190,220,255,.25)'; g.lineWidth = 0.8;
      for (let i = 0; i < 3; i++) { const u = (time * 0.6 + i / 3) % 1; g.globalAlpha = 1 - u; g.beginPath(); g.ellipse(F.x, F.y + 2, 8 + u * F.rx * 0.8, 3 + u * F.ry * 0.8, 0, 0, TAU); g.stroke(); }
      g.restore();
    }
    for (const d of B.decals) {
      const a = clamp01(d.t / d.max) * (d.a || 1);
      if (d.kind === 'frost') {
        g.strokeStyle = `rgba(200,230,255,${a * 0.7})`; g.lineWidth = 1;
        for (let i = 0; i < 3; i++) { const an = d.rot + i * Math.PI / 3; line(g, d.x - Math.cos(an) * d.r, d.y - Math.sin(an) * d.r * 0.6, d.x + Math.cos(an) * d.r, d.y + Math.sin(an) * d.r * 0.6); }
        g.fillStyle = `rgba(220,240,255,${a * 0.25})`; ellipse(g, d.x, d.y, d.r * 1.3, d.r * 0.7);
      } else if (d.kind === 'foot') {
        g.fillStyle = `rgba(20,15,10,${a * 0.35})`; ellipse(g, d.x, d.y, d.r, d.r * 0.55, d.rot);
      } else if (d.kind === 'scorch') {
        g.globalAlpha = a * 0.55; g.drawImage(blobSprite('#0f0a05'), d.x - d.r, d.y - d.r * 0.6, d.r * 2, d.r * 1.2); g.globalAlpha = 1;
      } else if (d.kind === 'crack') { // Grop's stomp: jagged cracks in the ground
        g.strokeStyle = `rgba(25,18,10,${(a * 0.7).toFixed(3)})`; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(d.x, d.y);
        for (let i = 1; i <= 4; i++) { const rr = d.r * i / 4, an = d.rot + Math.sin(i * 2.7 + d.rot) * 0.25; g.lineTo(d.x + Math.cos(an) * rr, d.y + Math.sin(an) * rr * 0.45); }
        g.stroke();
      } else if (d.kind === 'mask') { // a Death Eater's silver mask left on the ground
        g.save(); g.globalAlpha = a; g.translate(d.x, d.y); g.rotate(d.rot);
        g.fillStyle = '#c9ccd2'; ellipse(g, 0, 0, 4.2, 3); g.fillStyle = '#222'; circle(g, -1.4, -0.4, 0.8); circle(g, 1.4, -0.4, 0.8);
        g.restore();
      } else if (d.kind === 'ash') {
        g.fillStyle = `rgba(70,66,60,${(a * 0.6).toFixed(3)})`; ellipse(g, d.x, d.y, d.r, d.r * 0.4);
      } else if (d.kind === 'rune') {
        g.save(); g.globalCompositeOperation = 'lighter';
        g.strokeStyle = `rgba(255,220,120,${a * 0.8})`; g.lineWidth = 1.3;
        g.beginPath(); g.ellipse(d.x, d.y, d.r, d.r * 0.45, 0, 0, TAU); g.stroke();
        g.beginPath(); g.ellipse(d.x, d.y, d.r * 0.75, d.r * 0.34, 0, 0, TAU); g.stroke();
        g.fillStyle = `rgba(255,220,120,${a})`;
        for (let i = 0; i < 8; i++) { const an = i / 8 * TAU + time; star(g, d.x + Math.cos(an) * d.r * 0.88, d.y + Math.sin(an) * d.r * 0.4, 1.6, an); }
        g.restore();
      } else if (d.kind === 'splash') { // a drip landing in the Chamber
        g.strokeStyle = `rgba(170,220,190,${(a * 0.5).toFixed(3)})`; g.lineWidth = 0.8;
        g.beginPath(); g.ellipse(d.x, d.y, d.r * (1.4 - a), d.r * (1.4 - a) * 0.45, 0, 0, TAU); g.stroke();
      } else if (d.kind === 'crater') { // v2.1 Bombarda: a blackened pit with a raised rim and cracks running out
        g.globalAlpha = a * 0.7; g.drawImage(blobSprite('#0c0805'), d.x - d.r, d.y - d.r * 0.55, d.r * 2, d.r * 1.1); g.globalAlpha = 1;
        g.strokeStyle = `rgba(120,100,78,${(a * 0.55).toFixed(3)})`; g.lineWidth = 1.6; ringE(g, d.x, d.y, d.r * 0.55, d.r * 0.24);
        g.strokeStyle = `rgba(18,12,8,${(a * 0.75).toFixed(3)})`; g.lineWidth = 1.1;
        for (let i = 0; i < 7; i++) {
          const an = (d.rot || 0) + i * TAU / 7, r1 = d.r * 0.5, r2 = d.r * (0.85 + 0.3 * Math.sin(i * 3.1 + (d.rot || 0)));
          g.beginPath(); g.moveTo(d.x + Math.cos(an) * r1, d.y + Math.sin(an) * r1 * 0.45);
          g.lineTo(d.x + Math.cos(an + 0.12) * (r1 + r2) / 2, d.y + Math.sin(an + 0.12) * (r1 + r2) / 2 * 0.45); g.lineTo(d.x + Math.cos(an - 0.05) * r2, d.y + Math.sin(an - 0.05) * r2 * 0.45); g.stroke();
        }
      } else if (d.kind === 'frostpatch') { // v2.1 Petrificus: a frosted patch with ice veins, melting away
        g.fillStyle = `rgba(205,232,255,${(a * 0.3).toFixed(3)})`; ellipse(g, d.x, d.y, d.r, d.r * 0.45);
        g.strokeStyle = `rgba(230,246,255,${(a * 0.6).toFixed(3)})`; g.lineWidth = 0.9;
        for (let i = 0; i < 6; i++) { const an = (d.rot || 0) + i * TAU / 6, rr = d.r * (0.6 + 0.35 * ((i * 7) % 3) / 2); line(g, d.x + Math.cos(an) * rr * 0.2, d.y + Math.sin(an) * rr * 0.09, d.x + Math.cos(an) * rr, d.y + Math.sin(an) * rr * 0.45); }
        g.fillStyle = `rgba(255,255,255,${(a * 0.7).toFixed(3)})`; for (let i = 0; i < 4; i++) { const an = (d.rot || 0) * 2 + i * 1.7; star(g, d.x + Math.cos(an) * d.r * 0.6, d.y + Math.sin(an) * d.r * 0.26, 1.3, an); }
      } else if (d.kind === 'puddle') { // v2.1 Aguamenti / a fallen Inferius: standing water drying up
        g.fillStyle = `rgba(70,110,150,${(a * 0.35).toFixed(3)})`; ellipse(g, d.x, d.y, d.r, d.r * 0.4);
        g.strokeStyle = `rgba(190,225,255,${(a * 0.4).toFixed(3)})`; g.lineWidth = 0.8; g.beginPath(); g.ellipse(d.x - d.r * 0.2, d.y - d.r * 0.08, d.r * 0.5, d.r * 0.16, 0, Math.PI * 1.1, Math.PI * 1.8); g.stroke();
      } else if (d.kind === 'soot') { // v2.1 a Death Eater disapparated here: a ring of soot
        g.globalAlpha = a * 0.45; g.drawImage(blobSprite('#08060a'), d.x - d.r, d.y - d.r * 0.45, d.r * 2, d.r * 0.9); g.globalAlpha = 1;
      } else if (d.kind === 'glowmark') { // v2.1 Lumos: the ground keeps a warm glow a moment
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * 0.35; g.drawImage(glowSprite('rgba(255,240,190,.9)'), d.x - d.r, d.y - d.r * 0.45, d.r * 2, d.r * 0.9); g.restore();
      } else if (d.kind === 'shards') { // v2.1 Reducto: bits of the broken plate glinting on the ground
        g.fillStyle = `rgba(190,200,215,${(a * 0.85).toFixed(3)})`;
        for (let i = 0; i < 5; i++) { const an = (d.rot || 0) + i * 1.3, rr = d.r * (0.3 + (i % 3) * 0.3), x = d.x + Math.cos(an) * rr, y = d.y + Math.sin(an) * rr * 0.45; poly(g, [[x - 1.6, y], [x, y - 1.2], [x + 1.8, y + 0.4], [x, y + 0.9]]); }
      }
    }
  }
  function addDecal(B, d) { d.max = d.t; if (B.decals.length > 220) B.decals.shift(); B.decals.push(d); }

  // Fog banks and cloud shadows drifting over the field; bats and owls in the night sky.
  function drawAtmosphere(g, B) {
    if (Q === 0) return; // low quality: no fog, cloud shadows or bats
    drawLife(g, B, B.time || 0);
    const dark = blobSprite('#000'), fog = blobSprite(B.fogCol || '#cfe0ff');
    if (Q === 2) for (const c of B.clouds) { g.globalAlpha = 0.16; g.drawImage(dark, c.x - c.r, c.y - c.r * 0.6, c.r * 2, c.r * 1.2); }
    for (let i = 0; i < B.fog.length; i += Q === 2 ? 1 : 2) { const f = B.fog[i]; g.globalAlpha = f.a; g.drawImage(fog, f.x - f.r, f.y - f.r * 0.6, f.r * 2, f.r * 1.2); }
    if (B.chasmMist) { const mist = blobSprite('#9aaac8'); for (const f of B.chasmMist) { g.globalAlpha = 0.1; g.drawImage(mist, f.x - f.r, f.y - f.r * 0.7, f.r * 2, f.r * 1.4); } }
    g.globalAlpha = 1;
    if (B.bats && B.bats.length) {
      g.fillStyle = '#0c0a10';
      for (const b of B.bats) {
        const fl = Math.sin(b.ph), s = b.s;
        if (b.owl) { // a barn owl gliding with slow wingbeats
          const w = Math.sin(b.ph * 0.35) * 0.6, d = b.vx > 0 ? 1 : -1;
          g.fillStyle = '#2a241e';
          g.beginPath(); g.moveTo(b.x - 11 * s, b.y - 4 * s * w); g.quadraticCurveTo(b.x - 4 * s, b.y - 3 * s, b.x, b.y); g.quadraticCurveTo(b.x + 4 * s, b.y - 3 * s, b.x + 11 * s, b.y - 4 * s * w); g.quadraticCurveTo(b.x + 4 * s, b.y + 1 * s, b.x, b.y + 2 * s); g.quadraticCurveTo(b.x - 4 * s, b.y + 1 * s, b.x - 11 * s, b.y - 4 * s * w); g.fill();
          g.fillStyle = '#d8ccb0'; ellipse(g, b.x + d * 1.5 * s, b.y - 0.5 * s, 2.2 * s, 1.8 * s);
          g.fillStyle = '#0c0a10';
          continue;
        }
        g.beginPath();
        g.moveTo(b.x, b.y); g.lineTo(b.x - 7 * s, b.y - 5 * s * fl); g.lineTo(b.x - 4 * s, b.y + 0.5 * s); g.lineTo(b.x - 2 * s, b.y - 1.5 * s * fl);
        g.lineTo(b.x, b.y + 1.5 * s);
        g.lineTo(b.x + 2 * s, b.y - 1.5 * s * fl); g.lineTo(b.x + 4 * s, b.y + 0.5 * s); g.lineTo(b.x + 7 * s, b.y - 5 * s * fl); g.closePath(); g.fill();
      }
    }
  }

  /* ================= Castle and protective dome ================= */
  // Protective dome size per goal building (B.map.goal: 'castle' default, 'pub', 'hall').
  const GOAL_DOME = { castle:{ dx:54, rx:72, ry:112 }, pub:{ dx:52, rx:70, ry:100 }, hall:{ dx:58, rx:78, ry:118 } };
  function domeGeom(B) {
    const pe = B.path.pts[B.path.pts.length - 1], k = GOAL_DOME[B.map.goal] || GOAL_DOME.castle;
    return { x:CW - k.dx, y:pe.y + 22, rx:k.rx, ry:k.ry };
  }
  // Static light points of the goal building (cached per battle).
  function goalLights(B) {
    if (B.goalLightList) return B.goalLightList;
    const pe = B.path.pts[B.path.pts.length - 1], x = CW - 4, y = pe.y + 22, L = [];
    if (B.map.goal === 'pub') L.push({ x:x - 79, y:y - 21, k:'dim' }, { x:x - 25, y:y - 21, k:'dim' }, { x:x - 78.5, y:y - 52, k:'dim' }, { x:x - 22.5, y:y - 52, k:'dim' });
    else if (B.map.goal === 'hall') { const dx = x - 56; L.push({ x:dx - 30, y:y - 45, k:'torch', ph:1 }, { x:dx + 30, y:y - 45, k:'torch', ph:2.5 }, { x:dx, y:y - 24, k:'door' }); }
    B.goalLightList = L;
    return L;
  }

  // Act I goal: the Hog's Head (Szárnyas Vadkan) — an old stone pub, grimy windows and a swinging boar's-head sign.
  function drawPub(g, B, time) {
    const pe = B.path.pts[B.path.pts.length - 1];
    const x = CW - 4, y = pe.y + 22, hit = B.castleFlash > 0;
    const stone = hit ? '#8a5e58' : '#5e574e', dark = hit ? '#6a423c' : '#47423b', plaster = hit ? '#a07a70' : '#7e7464', timber = '#2e2218';
    g.save();
    shadow(g, x - 46, y + 4, 56, 10);
    g.fillStyle = dark; g.fillRect(x - 94, y - 34, 92, 34);
    g.fillStyle = stone;
    for (let r = 0; r < 5; r++) for (let i = 0; i < 10; i++) {
      const bx = x - 94 + i * 9.4 + (r % 2) * 4.5, by = y - 34 + r * 6.8;
      if (bx + 7 > x - 2) continue;
      g.fillRect(bx + 0.6, by + 0.6, 6.6 + ((i * 7 + r * 3) % 3), 5.6);
    }
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x - 94, y - 34, 92, 3);
    // Upper floor: timber and old plaster, leaning
    g.fillStyle = plaster; poly(g, [[x - 98, y - 34], [x + 1, y - 34], [x + 2, y - 62], [x - 96, y - 63]]);
    g.fillStyle = 'rgba(40,30,20,.25)'; ellipse(g, x - 70, y - 44, 9, 4); ellipse(g, x - 20, y - 52, 7, 3);
    g.strokeStyle = timber; g.lineWidth = 2.2; line(g, x - 98, y - 34, x + 1, y - 34); line(g, x - 96, y - 62.5, x + 2, y - 62);
    g.lineWidth = 1.6; for (const bx of [-96, -66, -36, -4]) line(g, x + bx, y - 34, x + bx + 1, y - 62);
    line(g, x - 96, y - 48, x - 66, y - 62); line(g, x - 36, y - 62, x - 4, y - 48);
    // Crooked chimney, then the steep sagging roof with missing slates
    g.fillStyle = '#4a4038'; poly(g, [[x - 26, y - 72], [x - 18, y - 70], [x - 17, y - 98], [x - 25, y - 99]]);
    g.fillStyle = '#2e2620'; g.fillRect(x - 27, y - 102, 11, 3);
    g.fillStyle = '#2b2d33';
    g.beginPath(); g.moveTo(x - 102, y - 61); g.quadraticCurveTo(x - 76, y - 74, x - 52, y - 96); g.quadraticCurveTo(x - 26, y - 76, x + 6, y - 60); g.closePath(); g.fill();
    g.save(); g.clip();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 0.8; for (let yy = y - 62; yy > y - 98; yy -= 3.6) line(g, x - 104, yy, x + 8, yy);
    g.fillStyle = 'rgba(0,0,0,.25)'; poly(g, [[x - 52, y - 96], [x + 8, y - 60], [x - 48, y - 60]]);
    g.fillStyle = '#4a4440'; g.fillRect(x - 80, y - 70, 6, 3); g.fillRect(x - 34, y - 78, 5, 3); g.fillRect(x - 62, y - 82, 4, 2.5);
    g.restore();
    // Door with a worn step
    g.fillStyle = '#5a5248'; g.fillRect(x - 60, y - 2, 18, 3);
    g.fillStyle = '#2a1c12'; g.beginPath(); g.moveTo(x - 58, y - 1); g.lineTo(x - 58, y - 20); g.arc(x - 51, y - 20, 7, Math.PI, 0); g.lineTo(x - 44, y - 1); g.closePath(); g.fill();
    g.strokeStyle = '#1a120a'; g.lineWidth = 0.8; for (const d2 of [-55, -51, -47]) line(g, x + d2, y - 25, x + d2, y - 1);
    g.fillStyle = '#8a7a50'; circle(g, x - 46.5, y - 11, 0.9);
    // Grimy, dim windows
    const win = (wx, wy, ww, wh, broken) => {
      g.fillStyle = timber; g.fillRect(wx - 1.2, wy - 1.2, ww + 2.4, wh + 2.4);
      g.fillStyle = '#7a6a34'; g.fillRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(40,34,20,.5)'; g.fillRect(wx, wy + wh * 0.5, ww, wh * 0.5); g.fillRect(wx + ww * 0.6, wy, ww * 0.4, wh * 0.5);
      if (broken) { g.fillStyle = '#141008'; g.fillRect(wx + 0.5, wy + 0.5, ww / 2 - 1, wh / 2 - 1); }
      g.fillStyle = timber; g.fillRect(wx + ww / 2 - 0.5, wy, 1, wh); g.fillRect(wx, wy + wh / 2 - 0.5, ww, 1);
    };
    win(x - 86, y - 27, 14, 11, false); win(x - 32, y - 27, 14, 11, true);
    win(x - 84, y - 57, 11, 9, false); win(x - 28, y - 57, 11, 9, false);
    // Hanging sign on a rusty bracket: a boar's head on a white cloth (book detail)
    const sw = Math.sin(time * 1.4) * 0.12 + (hit ? Math.sin(time * 30) * 0.12 : 0);
    g.strokeStyle = '#3a2e26'; g.lineWidth = 1.6; line(g, x - 96, y - 44, x - 113, y - 44); line(g, x - 96, y - 37, x - 105, y - 44);
    g.save(); g.translate(x - 108, y - 44); g.rotate(sw);
    g.strokeStyle = '#4a4038'; g.lineWidth = 0.6; line(g, -6, 0, -6, 4); line(g, 6, 0, 6, 4);
    g.fillStyle = '#4a3420'; g.fillRect(-9, 4, 18, 15); g.strokeStyle = '#2a1c10'; g.lineWidth = 1; g.strokeRect(-9, 4, 18, 15);
    g.fillStyle = '#d4ccb8'; poly(g, [[-6, 17.5], [6, 17.5], [4, 12], [-4, 12]]);
    g.fillStyle = '#7a1414'; g.fillRect(-2, 15, 1.2, 3); g.fillRect(1.5, 14.5, 1, 3.5);
    g.fillStyle = '#5a4a3e'; ellipse(g, -0.5, 10.5, 5, 3.8);
    g.fillStyle = '#7a5e50'; ellipse(g, 4, 11.5, 2.4, 1.8);
    g.fillStyle = '#2a1a14'; circle(g, 5, 11.5, 0.5);
    g.fillStyle = '#e8e0d0'; g.beginPath(); g.moveTo(2.5, 13); g.quadraticCurveTo(4.5, 13.5, 4.8, 10.5); g.lineTo(3.8, 12.6); g.closePath(); g.fill();
    g.fillStyle = '#4a3a30'; poly(g, [[-3.5, 7.5], [-1.5, 4.8], [-0.5, 7.5]]);
    g.fillStyle = '#1a0a08'; circle(g, 0.8, 9.6, 0.6);
    g.fillStyle = '#6a5040'; for (let i = 0; i < 5; i++) g.fillRect(-5 + i * 1.5, 7, 0.6, 2);
    g.restore();
    g.restore();
  }

  // One of the four house-point hourglasses (rubies, emeralds, sapphires, yellow diamonds).
  function drawHourglass(g, x, y, col, fill, time) {
    shadow(g, x + 1, y + 1, 5, 1.6);
    g.fillStyle = 'rgba(190,210,240,.2)';
    g.beginPath(); g.moveTo(x - 3.4, y - 21.5); g.lineTo(x + 3.4, y - 21.5); g.quadraticCurveTo(x + 3.4, y - 14, x + 0.6, y - 12); g.quadraticCurveTo(x + 3.4, y - 10, x + 3.4, y - 2.5);
    g.lineTo(x - 3.4, y - 2.5); g.quadraticCurveTo(x - 3.4, y - 10, x - 0.6, y - 12); g.quadraticCurveTo(x - 3.4, y - 14, x - 3.4, y - 21.5); g.closePath(); g.fill();
    const lh = 9 * fill, uh = 7 * (1 - fill);
    g.fillStyle = col;
    g.beginPath(); g.moveTo(x - 3.2, y - 2.6); g.lineTo(x + 3.2, y - 2.6); g.lineTo(x + 2.8, y - 2.6 - lh * 0.7); g.quadraticCurveTo(x, y - 2.6 - lh * 1.1, x - 2.8, y - 2.6 - lh * 0.7); g.closePath(); g.fill();
    poly(g, [[x - 2.4, y - 12.5 - uh], [x + 2.4, y - 12.5 - uh], [x + 0.5, y - 12.5], [x - 0.5, y - 12.5]]);
    g.fillRect(x - 0.3, y - 12.5, 0.6, Math.max(0, 9.8 - lh * 0.95));
    g.fillStyle = 'rgba(255,255,255,.75)'; circle(g, x - 1 + Math.sin(time * 5) * 1.4, y - 3.2 - lh * 0.5, 0.6);
    g.strokeStyle = 'rgba(230,240,255,.45)'; g.lineWidth = 0.5; line(g, x - 2.6, y - 20, x - 2.6, y - 15);
    g.fillStyle = '#5a3e22'; g.fillRect(x - 5, y - 2.5, 10, 2.5); g.fillRect(x - 5, y - 24, 10, 2.5);
    g.fillStyle = '#3a2814'; g.fillRect(x - 4.5, y - 22, 1, 20); g.fillRect(x + 3.5, y - 22, 1, 20);
  }
  // Act III goal: the great oak doors of the Great Hall in a stone wall, house banners and hourglasses beside them.
  function drawHallDoors(g, B, time) {
    const pe = B.path.pts[B.path.pts.length - 1];
    const x = CW - 4, y = pe.y + 22, hit = B.castleFlash > 0;
    const stone = hit ? '#9a6e66' : '#77726a', dark = hit ? '#6e4a44' : '#57534c', dx = x - 56;
    g.save();
    shadow(g, x - 56, y + 4, 62, 10);
    g.fillStyle = dark; g.fillRect(x - 114, y - 84, 112, 84);
    g.fillStyle = stone;
    for (let r = 0; r < 10; r++) for (let i = 0; i < 10; i++) {
      const bx = x - 114 + i * 13 - (r % 2) * 6.5, by = y - 84 + r * 8.4;
      const l = Math.max(x - 114, bx), rr = Math.min(x - 2, bx + 12.2);
      if (rr - l < 2) continue;
      g.fillRect(l + 0.6, by + 0.6, rr - l - 1.2, 7.2);
    }
    g.fillStyle = '#8e897f'; g.fillRect(x - 116, y - 88, 116, 5);
    g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - 114, y - 83, 112, 1.5);
    // Arch surround with a keystone
    g.fillStyle = '#8e897f'; g.beginPath(); g.moveTo(dx - 23, y); g.lineTo(dx - 23, y - 34); g.arc(dx, y - 34, 23, Math.PI, 0); g.lineTo(dx + 23, y); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.8;
    for (let i = 1; i < 8; i++) { const a = Math.PI + i * Math.PI / 8; line(g, dx + Math.cos(a) * 18.5, y - 34 + Math.sin(a) * 18.5, dx + Math.cos(a) * 23, y - 34 + Math.sin(a) * 23); }
    g.fillStyle = '#a29d92'; poly(g, [[dx - 4, y - 58], [dx + 4, y - 58], [dx + 3, y - 51], [dx - 3, y - 51]]);
    // Oak double doors with iron bands and ring handles
    g.fillStyle = hit ? '#6a3a28' : '#4a2e18'; g.beginPath(); g.moveTo(dx - 18.5, y); g.lineTo(dx - 18.5, y - 34); g.arc(dx, y - 34, 18.5, Math.PI, 0); g.lineTo(dx + 18.5, y); g.closePath(); g.fill();
    g.save(); g.clip();
    g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.7; for (let i = -15; i <= 15; i += 5) line(g, dx + i, y, dx + i, y - 56);
    g.fillStyle = '#26262a'; for (const by of [-8, -24, -40]) g.fillRect(dx - 19, y + by, 38, 2);
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(dx, y - 56, 18.5, 56);
    g.restore();
    g.fillStyle = '#ffcf70'; g.fillRect(dx - 0.5, y - 50, 1, 50);
    g.strokeStyle = '#c9a54a'; g.lineWidth = 1; g.beginPath(); g.arc(dx - 4, y - 17, 2, 0, TAU); g.stroke(); g.beginPath(); g.arc(dx + 4, y - 17, 2, 0, TAU); g.stroke();
    // Torch brackets (flames in the light pass)
    g.fillStyle = '#2a2a2e'; for (const tx of [dx - 30, dx + 30]) { g.fillRect(tx - 1, y - 41, 2, 8); g.fillRect(tx - 2.5, y - 43, 5, 2.5); }
    // House banners on the wall and the house-point hourglasses on the floor
    const sway = Math.sin(time * 1.2) * 0.8, spots = [x - 106, x - 94, x - 18, x - 7], fills = [0.75, 0.55, 0.62, 0.5];
    const gems = ['#d0202a', '#1aa050', '#3060e0', '#f0c820'];
    spots.forEach((bx, i) => {
      const cols = HOUSE_COLS[HOUSE_LIST[i]], b = bx + sway * 0.3;
      g.fillStyle = '#2a2a2e'; g.fillRect(bx - 6, y - 81, 12, 1.2);
      g.fillStyle = cols[0]; poly(g, [[bx - 4.5, y - 80], [bx + 4.5, y - 80], [b + 4.5, y - 52], [b, y - 56], [b - 4.5, y - 52]]);
      g.fillStyle = cols[1]; g.fillRect(bx - 4.5, y - 80, 9, 1.6); circle(g, bx + sway * 0.15, y - 69, 2);
      drawHourglass(g, bx, y + 1, gems[i], fills[i], time + i * 1.7);
    });
    g.restore();
  }

  function drawCastle(g, B, time) {
    if (typeof ART2 !== 'undefined' && ART2.hasGoal(B.map.goal)) { ART2.drawGoal(g, B, time); drawHero(g, B, time); drawDome(g, B, time); return; }
    if (B.map.goal === 'pub') { drawPub(g, B, time); drawHero(g, B, time); drawDome(g, B, time); return; }
    if (B.map.goal === 'hall') { drawHallDoors(g, B, time); drawHero(g, B, time); drawDome(g, B, time); return; }
    const pe = B.path.pts[B.path.pts.length - 1];
    const x = CW - 4, y = pe.y + 22;
    const hit = B.castleFlash > 0;
    g.save();
    shadow(g, x - 40, y + 4, 52, 10);
    const stone = hit ? '#a77' : '#8d8a80', dark = hit ? '#744' : '#6b6860';
    const tower = (tx, ty, w, h, roof) => {
      g.fillStyle = dark; g.fillRect(tx - w / 2, ty - h, w, h);
      g.fillStyle = stone; g.fillRect(tx - w / 2, ty - h, w * 0.55, h);
      g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 1; i < h / 7; i++) g.fillRect(tx - w / 2, ty - h + i * 7, w, 1);
      g.fillStyle = roof; g.beginPath(); g.moveTo(tx - w / 2 - 3, ty - h); g.lineTo(tx, ty - h - w * 1.3); g.lineTo(tx + w / 2 + 3, ty - h); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(tx - w / 2 - 3, ty - h); g.lineTo(tx, ty - h - w * 1.3); g.lineTo(tx - 1, ty - h); g.closePath(); g.fill();
      const fx = tx, fy = ty - h - w * 1.3;
      g.strokeStyle = '#222'; g.lineWidth = 1; line(g, fx, fy, fx, fy - 10);
      g.fillStyle = '#9b1c1c'; g.beginPath(); g.moveTo(fx, fy - 10);
      for (let i = 0; i <= 6; i++) g.lineTo(fx - i * 2.2, fy - 10 + Math.sin(time * 6 + i * 0.9 + tx) * 1.3 + i * 0.1);
      for (let i = 6; i >= 0; i--) g.lineTo(fx - i * 2.2, fy - 5 + Math.sin(time * 6 + i * 0.9 + tx) * 1.3);
      g.closePath(); g.fill();
      for (let i = 0; i < Math.floor(h / 18); i++) {
        const fl = 0.75 + Math.sin(time * 3 + i + tx) * 0.15;
        g.fillStyle = `rgba(255,200,90,${fl})`; g.fillRect(tx - 2, ty - h + 8 + i * 18, 4, 6);
      }
    };
    tower(x - 62, y - 30, 16, 50, '#2c3550');
    tower(x - 10, y - 34, 18, 62, '#2c3550');
    g.fillStyle = dark; g.fillRect(x - 78, y - 44, 78, 44);
    g.fillStyle = stone; g.fillRect(x - 78, y - 44, 78, 8);
    g.fillStyle = 'rgba(0,0,0,.15)'; for (let i = 1; i < 6; i++) g.fillRect(x - 78, y - 44 + i * 7, 78, 1);
    for (let i = 0; i < 8; i++) { g.fillStyle = stone; g.fillRect(x - 78 + i * 10, y - 50, 6, 6); }
    // Tiny defenders on the battlements, casting now and then
    for (let i = 0; i < 3; i++) {
      const dx = x - 70 + i * 22, dy = y - 50;
      g.fillStyle = '#15141a'; g.fillRect(dx - 1.5, dy - 6, 3, 6); g.fillStyle = '#f0c9a0'; circle(g, dx, dy - 7.5, 1.6);
      if (Math.sin(time * 1.7 + i * 2.1) > 0.93) glow(g, dx + 3, dy - 9, 6, 'rgba(255,90,70,.9)', 0.9);
    }
    g.fillStyle = '#1a120c'; g.beginPath(); g.moveTo(x - 50, y); g.lineTo(x - 50, y - 22); g.arc(x - 40, y - 22, 10, Math.PI, 0); g.lineTo(x - 30, y); g.closePath(); g.fill();
    g.strokeStyle = '#3a2a1a'; g.lineWidth = 1; for (let i = 0; i < 4; i++) line(g, x - 48 + i * 6, y - 28, x - 48 + i * 6, y);
    tower(x - 88, y + 2, 20, 70, '#2a3048');
    g.restore();
    drawHero(g, B, time);
    drawDome(g, B, time);
  }

  /* ================= The player's hero ("Roxfort védelmezője") on the goal building ================= */
  const HERO_S = 0.95;
  const HERO_HOUSE = { gr:['#a8232a', '#e8b84a'], ho:['#2a4fa8', '#c9a25e'], hu:['#e0b02a', '#2a2a2a'], ma:['#1d7a45', '#c8d0d8'] };
  const SPELL_COL = { stupor:'#ff4a3a', protego:'#bfe0ff', patronum:'#e8f6ff', incendio:'#ff8a30', petrificus:'#a8d8ff', leviosa:'#fff0b0', bombarda:'#ffb030',
    lumos:'#fff6d0', reducto:'#9fd8ff', aguamenti:'#6ac8ff', protegomax:'#cfe8ff', serege:'#ffd760' };
  // v2.1 impact helpers of the player's spells (visual only): a held pose + flinch on the enemies hit (hit-stop),
  // a screen shake through B.shake (index.html applies it only with the Képrázkódás option on), a flash at the impact
  function spellHit(B, x, y, r, hs) {
    const t = B.time + (hs || 0.07);
    for (const e of B.enemies) if (!e.dead && Math.hypot(e.x - x, e.y - y) <= r) { e._hs = t; e.hitT = 0.12; e.hitDir = e.x < x ? -1 : 1; }
  }
  function spellShake(B, v) { B.shake = Math.max(B.shake || 0, v); }
  function impactFx(B, x, y, r, col, white) {
    B.fx.push({ type:'impact', x, y, r, col, t:0.45, max:0.45 });
    if (white) B.fx.push({ type:'whiteout', k:white, col:'#fff8e8', t:0.14, max:0.14 });
  }
  // The hero's look follows the skill tree like js/avatar.js: scarf of the leading house, robe lining of the dominant branch.
  function heroLook(B) {
    if (B.heroLook) return B.heroLook;
    let inv = null;
    try { if (typeof META !== 'undefined' && META.invest) inv = META.invest(); } catch (err) { inv = null; }
    // v2.1: the battle hero wears the skill-tree avatar's look (js/avatar.js battleLook): robe lining and hem of the
    // dominant branch, the leading house's scarf, the messy dark hair, the branch's wand light and the earned items
    const AL = typeof AVATAR !== 'undefined' && AVATAR.battleLook ? AVATAR.battleLook(inv || {}) : null;
    if (AL) {
      B.heroLook = { s:HERO_S, robe:AL.robe, trim:AL.lining, hem:AL.hem, skin:AL.skin, hair:AL.hair, hairStyle:AL.hairStyle, scarf:AL.scarf, glow:AL.glow,
        ph:0.7, wand:B.heroWand || undefined, items:AL.items, aura:AL.aura, power:AL.power, hero:true,
        house:{ gr:HOUSE_PAL.gr, ho:HOUSE_PAL.ra, hu:HOUSE_PAL.hu, ma:['#1e5a32', '#c0c4c8', '#c8d0d8'] }[AL.house] || ['#4a3f36', '#b8a888', '#d8cfbf'] };
      return B.heroLook;
    }
    let house = 'gr', best = -1, dom = null, dbest = 0;
    if (inv) for (const k in inv) {
      if (HERO_HOUSE[k] && inv[k] > best) { best = inv[k]; house = k; }
      if (inv[k] > dbest) { dbest = inv[k]; dom = k; }
    }
    const lining = dom && typeof AVATAR !== 'undefined' && AVATAR.PAL && AVATAR.PAL[dom] ? AVATAR.PAL[dom].c1 : '#7a1f1f';
    const sc = HERO_HOUSE[house];
    B.heroLook = { s:HERO_S, robe:'#1d1826', trim:lining, skin:'#f0c9a0', hair:'#4a3020', hairStyle:'short', scarf:[sc[0], house === 'hu' ? '#2a2a2a' : sc[1]], glow:'#fff2c0', ph:0.7, wand:B.heroWand || undefined,
      house:{ gr:HOUSE_PAL.gr, ho:HOUSE_PAL.ra, hu:HOUSE_PAL.hu, ma:['#1e5a32', '#c0c4c8', '#c8d0d8'] }[house] };
    return B.heroLook;
  }
  // Feet of the hero: on the castle battlements, in the pub doorway or before the Great Hall doors.
  function heroFeet(B) {
    const c = B.champ;
    if (c && c.state !== 'dead') return { x:c.x, y:c.y }; // the movable hero casts the player's spells himself
    const pe = B.path.pts[B.path.pts.length - 1], x = CW - 4, y = pe.y + 22;
    if (B.map.goal === 'pub') return { x:x - 51, y:y + 1 };
    if (B.map.goal === 'hall') return { x:x - 56, y:y + 2 };
    return { x:x - 46, y:y - 50 };
  }
  function heroAim(B) { const h = B.hero; return h && h.cast > 0 ? h.aim : Math.PI - 0.35 + Math.sin(B.time * 0.7) * 0.15; }
  // World position of the hero's wand tip (index.html spawns the player's projectiles there).
  function heroPos(B) {
    const c = B.champ, f = heroFeet(B), a = c && c.state !== 'dead' && !(B.hero && B.hero.cast > 0) ? champAim(B, c) : heroAim(B), k = FS * HERO_S, facing = Math.cos(a) >= 0 ? 1 : -1;
    return { x:f.x + (2 * facing + Math.cos(a) * 19) * k, y:f.y + (-14 + Math.sin(a) * 19 * 0.8) * k };
  }
  function drawHero(g, B, time) {
    if (B.champ) return; // the hero walks the battlefield (drawChamp)
    const f = heroFeet(B), h = B.hero, cast = h && h.cast > 0 ? h.cast : 0, o = heroLook(B);
    const glowCol = cast ? SPELL_COL[h.kind] || '#fff' : o.glow;
    g.save(); g.translate(f.x, f.y); g.scale(FS, FS);
    shadow(g, 0, 0, 7, 2.2);
    wizard(g, glowCol === o.glow ? o : Object.assign({}, o, { glow:glowCol }), heroAim(B), cast, time, false);
    g.restore();
    if (cast) { const tp = heroPos(B); g.save(); g.globalCompositeOperation = 'lighter'; glow(g, tp.x, tp.y, 18 * Math.min(1, cast * 3), glowCol, 0.9); g.restore(); }
  }
  // The player casts a spell: a wand flourish with a burst at the tip, then a spell shape of its own per kind
  // (v2.0 C): Stupor's bolt is the shot itself, Protego sweeps the dome, the Patronus blooms silver with mist,
  // Incendio pours a flame cone, Petrificus cracks frost over the ground, Leviosa lifts with feathers of light,
  // Bombarda blasts with a shock ring and debris. Instant spells come with (0, 0): they aim at the dome or upwards.
  function heroCast(B, kind, x, y) {
    if (!B) return;
    const f = heroFeet(B), col = SPELL_COL[kind] || '#ffffff', c = B.champ;
    const instant = x == null || y == null || (x === 0 && y === 0);
    let tx = x, ty = y;
    if (instant) {
      if (kind === 'protego') { const d = domeGeom(B); tx = d.x - d.rx * 0.6; ty = d.y - d.ry * 0.55; }
      else { tx = f.x + (c && c.face > 0 ? 30 : -30); ty = f.y - 140; } // the Patronus: wand raised high
    }
    B.hero = { kind, cast:kind === 'patronum' ? 0.6 : 0.45, aim:Math.atan2(ty - (f.y - 18), tx - f.x) };
    const tp = heroPos(B);
    sparks(B, tp.x, tp.y, qn(10), [col, '#ffffff'], 90, 0.35);
    B.fx.push({ type:'castBurst', x:tp.x, y:tp.y, col, rot:Math.random() * TAU, big:kind === 'patronum' || kind === 'bombarda', t:0.38, max:0.38 });
    if (kind === 'protego') {
      const d = domeGeom(B);
      for (let i = 0; i < 5; i++) { const a = Math.PI + 0.3 + i * (Math.PI - 0.6) / 4; B.ripples.push({ x:d.x + Math.cos(a) * d.rx, y:d.y + Math.sin(a) * d.ry, t:0.9, max:0.9, color:'rgba(190,225,255,ALPHA)' }); }
      B.fx.push({ type:'protegoFlash', t:0.6, max:0.6 });
      B.fx.push({ type:'protegoRise', t:0.9, max:0.9 });
      B.fx.push({ type:'heroBeam', x:tp.x, y:tp.y, x2:tx, y2:ty, color:col, kind, t:0.3, max:0.3 });
      spellShake(B, 0.12);
      sfx('protego', { x:d.x });
      return;
    }
    if (kind === 'stupor') { sfx('stupor', { x:tx }); return; } // the red bolt is the shot index.html fires (drawStuporBolt)
    if (kind === 'patronum') {
      B.fx.push({ type:'patronusBurst', x:tp.x, y:tp.y, rot:Math.random() * TAU, t:1, max:1 });
      B.fx.push({ type:'screenTint', rgb:'200,230,255', k:0.22, t:0.9, max:0.9 });
      mistPuff(B, tp.x, tp.y + 6, qn(10), 26);
      spellShake(B, 0.2); B.fx.push({ type:'whiteout', k:0.22, col:'#e8f6ff', t:0.2, max:0.2 });
      const pe = B.path && B.path.pts[B.path.pts.length - 1];
      if (pe) mistPuff(B, pe.x - 40, pe.y, qn(10), 34); // where the stags leap out
      for (let i = 0; i < qn(14); i++) addP(B, { x:tp.x + rand(-8, 8), y:tp.y + rand(-8, 8), vx:rand(-30, 30), vy:-rand(20, 70), g:0, drag:1, life:1.1, max:1.1, size:2.2, color:pickOne(['#e8f6ff', '#ffffff', '#bfe0ff']), kind:'star' });
      sfx('patronus', { x:tp.x });
      return;
    }
    if (kind === 'incendio') {
      B.fx.push({ type:'fireStream', x:tp.x, y:tp.y, x2:tx, y2:ty, t:0.34, max:0.34 });
      B.fx.push({ type:'flameBurst', x:tx, y:ty, r:54, seed:Math.random() * 50, t:1.1, max:1.1 });
      embers(B, tx, ty, qn(18), 40);
      addDecal(B, { kind:'scorch', x:tx, y:ty + 6, r:44, t:9 });
      impactFx(B, tx, ty - 4, 46, 'rgba(255,140,40,.95)', 0.12); spellHit(B, tx, ty, 70); spellShake(B, 0.2);
      smoke(B, tx, ty - 6, 6, '50,36,28', 7, 30);
      sfx('mollyZap', { x:tx }); sfx('incendioRoar', { x:tx });
    } else if (kind === 'petrificus') {
      B.fx.push({ type:'heroBeam', x:tp.x, y:tp.y, x2:tx, y2:ty, color:col, kind, seed:Math.random() * 50, t:0.28, max:0.28 });
      B.fx.push(frostFx(tx, ty, 64));
      for (let i = 0; i < qn(14); i++) addP(B, { x:tx + rand(-24, 24), y:ty + rand(-6, 6), vx:rand(-50, 50), vy:-rand(60, 140), g:320, drag:1, life:0.6, max:0.6, size:1.6, color:pickOne(['#e8f6ff', '#a8d8ff', '#ffffff']), kind:'spark' });
      mistPuff(B, tx, ty + 2, qn(6), 30, 'rgba(190,225,255,.8)');
      addDecal(B, { kind:'frostpatch', x:tx, y:ty + 6, r:56, rot:Math.random() * 3, t:6 });
      for (const e of B.enemies) if (!e.dead && !(e.def && e.def.flying) && Math.hypot(e.x - tx, e.y - ty) <= 70) { e._iceS = B.time; e._iceE = B.time + 3; }
      impactFx(B, tx, ty - 6, 40, 'rgba(170,215,255,.95)', 0); spellHit(B, tx, ty, 70, 0.09); spellShake(B, 0.1);
      sfx('icy', { x:tx }); sfx('freezeCrack', { x:tx });
    } else if (kind === 'leviosa') {
      let e = null, bd = 120;
      for (const o of B.enemies) if (!o.dead && !(o.def && o.def.boss) && !o.burrow && !o.hidden) { const dd = Math.hypot(o.x - tx, o.y - ty); if (dd <= bd) { bd = dd; e = o; } }
      const ex = e ? e.x : tx, ey = e ? e.y : ty;
      B.fx.push({ type:'heroBeam', x:tp.x, y:tp.y, x2:ex, y2:ey - 12, color:col, kind, t:0.34, max:0.34 });
      B.fx.push({ type:'lift', x:ex, y:ey, e, t:1.3, max:1.3 });
      if (e) { e._liftE = B.time + 1.2; e._liftD = 1.2; }
      for (let i = 0; i < qn(12); i++) addP(B, { x:ex + rand(-10, 10), y:ey - rand(0, 20), vx:rand(-15, 15), vy:-rand(40, 90), g:45, drag:1.2, life:rand(1.1, 1.6), max:1.6, size:rand(2, 3), color:pickOne(['#fff6d0', '#ffffff', '#ffe9a0']), kind:'feather', rot:rand(0, TAU), spin:rand(-4, 4) });
      sfx('charm', { x:tx });
    } else if (kind === 'bombarda') {
      B.fx.push({ type:'heroBeam', x:tp.x, y:tp.y, x2:tx, y2:ty, color:col, kind, t:0.22, max:0.22 });
      B.fx.push({ type:'blast', x:tx, y:ty, r:80, rot:Math.random() * TAU, t:0.85, max:0.85 });
      B.fx.push({ type:'screenTint', rgb:'255,170,80', k:0.2, t:0.5, max:0.5 });
      for (let i = 0; i < qn(14); i++) {
        const a = Math.random() * TAU, v = rand(60, 170);
        addP(B, { x:tx + rand(-8, 8), y:ty + rand(-6, 2), vx:Math.cos(a) * v, vy:-rand(80, 210), g:520, drag:0.6, life:rand(0.7, 1.1), max:1.1, size:rand(1.6, 3), color:pickOne(['#4a3a2c', '#6a5440', '#2e2620']), kind:'debris', rot:rand(0, TAU), spin:rand(-12, 12), floor:ty + rand(2, 14) });
      }
      for (let i = 0; i < qn(12); i++) { // a dust ring rolling out along the ground
        const a = i / 12 * TAU, v = rand(90, 140);
        addP(B, { x:tx + Math.cos(a) * 10, y:ty + 4 + Math.sin(a) * 4, vx:Math.cos(a) * v, vy:Math.sin(a) * v * 0.38, g:0, drag:2.4, life:rand(0.7, 1.1), max:1.1, size:rand(6, 9), rgb:'90,78,64', kind:'smoke' });
      }
      embers(B, tx, ty, qn(10), 60);
      addDecal(B, { kind:'crater', x:tx, y:ty + 6, r:40, rot:Math.random() * 3, t:10 }); spellShake(B, 0.42);
      impactFx(B, tx, ty - 6, 62, 'rgba(255,190,90,.95)', 0.32); spellHit(B, tx, ty, 90, 0.1);
      for (let i = 0; i < qn(8); i++) { const a = -Math.PI / 2 + rand(-1, 1), v = rand(160, 260); addP(B, { x:tx, y:ty - 4, vx:Math.cos(a) * v, vy:Math.sin(a) * v, g:520, drag:0.4, life:rand(0.8, 1.2), max:1.2, size:rand(2.4, 3.6), color:pickOne(['#5a4636', '#3a2e24']), kind:'debris', rot:rand(0, TAU), spin:rand(-14, 14), floor:ty + rand(4, 16) }); }
      sfx('bombarda', { x:tx });
    } else {
      B.fx.push({ type:'heroBeam', x:tp.x, y:tp.y, x2:tx, y2:ty, color:col, kind:kind === 'aguamenti' ? 'leviosa' : kind === 'reducto' ? 'stupor' : 'petrificus', t:0.28, max:0.28 });
      if (kind === 'lumos') { // a blinding burst: white flash, a warm glow left on the ground
        impactFx(B, tx, ty - 8, 70, 'rgba(255,248,215,.95)', 0.28); spellShake(B, 0.1);
        addDecal(B, { kind:'glowmark', x:tx, y:ty + 6, r:70, t:3 });
        for (let i = 0; i < qn(16); i++) { const a = Math.random() * TAU, v = rand(60, 150); addP(B, { x:tx, y:ty - 8, vx:Math.cos(a) * v, vy:Math.sin(a) * v * 0.6, g:0, drag:2, life:0.7, max:0.7, size:2.2, color:pickOne(['#fffbe8', '#fff0b0']), kind:'star' }); }
      } else if (kind === 'reducto') { // the blasting curse: a blue-white snap at the wand
        sparks(B, tp.x, tp.y, qn(8), ['#9fd8ff', '#ffffff'], 120, 0.3);
      } else if (kind === 'aguamenti') { // a jet of water: spray, a puddle, the enemies flinch back
        for (let i = 0; i < qn(18); i++) { const a = -Math.PI / 2 + rand(-1.3, 1.3), v = rand(70, 170); addP(B, { x:tx + rand(-14, 14), y:ty - 4, vx:Math.cos(a) * v, vy:Math.sin(a) * v, g:380, drag:0.6, life:rand(0.5, 0.9), max:0.9, size:rand(1, 1.8), color:pickOne(['#bfe6ff', '#6ac8ff', '#ffffff']), kind:'spark' }); }
        mistPuff(B, tx, ty, qn(6), 30, 'rgba(200,230,255,.6)');
        addDecal(B, { kind:'puddle', x:tx, y:ty + 6, r:42, t:7 });
        spellHit(B, tx, ty, 80, 0.06); spellShake(B, 0.12);
      } else if (kind === 'protegomax') { // the dome rises: a shock ring and a silver flash
        B.fx.push({ type:'ring', x:tx, y:ty + 4, r:10, r2:120, color:'#cfe8ff', t:0.6, max:0.6, w:5, glow:true });
        impactFx(B, tx, ty - 10, 60, 'rgba(200,230,255,.9)', 0.25); spellShake(B, 0.25);
        addDecal(B, { kind:'rune', x:tx, y:ty + 6, r:60, t:2 });
      }
    }
  }

  /* v2.1 The avatar's items on the battle hero, in wizard() units (feet at 0, 0; head at (0, -22 + br)); o.items from
   * AVATAR.battleLook. Behind the figure: fire wings, Gryffindor's sword on the back. In front: pauldrons, the serpent
   * and Dumbledore's Army badges, the Ravenclaw diadem, the phoenix feather in the hair; beside: Hufflepuff's cup. */
  function heroItemsBack(g, o, facing, time) {
    const it = o.items; if (!it) return;
    const s = o.s || 1, br = Math.sin(time * 2.2 + (o.ph || 0)) * 0.5;
    g.save(); g.scale(s, s);
    if (it.wings) {
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const sd of [-1, 1]) for (let i = 0; i < 5; i++) {
        const an = 0.25 + i * 0.28, len = (9 + i * 1.4 + Math.sin(time * 7 + i * 1.7) * 1.2) * (it.wings > 1 ? 1.3 : 1), bx = sd * 2, by = -16 + br;
        g.fillStyle = i % 2 ? 'rgba(255,140,40,.55)' : 'rgba(255,205,90,.5)';
        g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(bx + sd * Math.cos(an) * len * 0.6, by - Math.sin(an) * len * 0.5 - 3, bx + sd * Math.cos(an) * len, by - Math.sin(an) * len * 0.8 + 3);
        g.quadraticCurveTo(bx + sd * Math.cos(an) * len * 0.5, by - Math.sin(an) * len * 0.3 + 2, bx, by + 2.5); g.fill();
      }
      glow(g, 0, -15 + br, 16 * (it.wings > 1 ? 1.3 : 1), 'rgba(255,138,42,.8)', 0.3 + 0.08 * Math.sin(time * 5));
      g.restore();
    }
    if (it.sword) { // the sword slung across the back: hilt over the shoulder away from the wand hand
      g.save(); g.translate(-facing * 3.5, -21 + br); g.rotate(facing * -2.45);
      if (it.sword > 1) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 0, 8, 8, 'rgba(255,90,60,.8)', 0.3 + 0.1 * Math.sin(time * 3)); g.restore(); }
      g.fillStyle = '#cfd6de'; g.fillRect(-0.6, 2, 1.2, 15); g.fillStyle = '#9aa4b0'; g.fillRect(-0.15, 2, 0.3, 14);
      g.fillStyle = '#d9a83a'; g.fillRect(-2.4, 1.2, 4.8, 1); g.fillStyle = '#6b3d1a'; g.fillRect(-0.6, -1.8, 1.2, 3);
      g.fillStyle = '#d9a83a'; circle(g, 0, -2.3, 0.9); g.fillStyle = '#e0222a'; circle(g, 0, -2.3, 0.5);
      g.restore();
    }
    g.restore();
  }
  function heroItemsFront(g, o, facing, time) {
    const it = o.items; if (!it) return;
    const s = o.s || 1, br = Math.sin(time * 2.2 + (o.ph || 0)) * 0.5, hy = -22 + br;
    g.save(); g.scale(s, s);
    if (it.pauldrons) for (const sd of it.pauldrons > 1 ? [-1, 1] : [-facing]) {
      g.fillStyle = '#8f9aa6'; ellipse(g, sd * 4.8, -16.2 + br, 3.1, 1.9, sd * 0.35);
      g.fillStyle = '#a8b3bd'; ellipse(g, sd * 4.8, -16.9 + br, 2.4, 1.1, sd * 0.35);
      g.fillStyle = 'rgba(255,255,255,.5)'; ellipse(g, sd * 4.2, -17.2 + br, 1, 0.4, sd * 0.35);
      if (it.pauldrons > 1) { g.fillStyle = '#5ec8c0'; circle(g, sd * 5.2, -16.4 + br, 0.45); }
    }
    if (it.serpent) { // the Slytherin serpent badge on the chest
      const bx = facing * 2.6, by = -12.6 + br;
      if (it.serpent > 1) glow(g, bx, by, 4, 'rgba(79,224,138,.9)', 0.5 + 0.15 * Math.sin(time * 2));
      g.fillStyle = '#c8d0d8'; circle(g, bx, by, 1.4); g.strokeStyle = '#1d9a55'; g.lineWidth = 0.55;
      g.beginPath(); g.moveTo(bx - 0.6, by + 1); g.quadraticCurveTo(bx + 1, by + 0.2, bx - 0.5, by - 0.4); g.quadraticCurveTo(bx - 1.2, by - 1, bx + 0.6, by - 0.9); g.stroke();
    }
    if (it.coin) { // Dumbledore's Army's enchanted coin pinned on the robe, a glint running over it
      const bx = -facing * 2.4, by = -14.4 + br;
      g.fillStyle = '#c9962a'; circle(g, bx, by, 1.2); g.fillStyle = '#f2cc5a'; circle(g, bx, by, 0.85);
      if ((time % 2.4) < 0.3) { g.fillStyle = '#fff'; star(g, bx - 0.6 + (time % 2.4) * 4, by - 0.4, 1, 0); }
    }
    if (it.diadem) { // Ravenclaw's diadem: a silver band and the blue stone
      g.strokeStyle = '#d8dde6'; g.lineWidth = 0.7; g.beginPath(); g.arc(0, hy + 1, 5, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      if (it.diadem > 1) glow(g, facing * 0.6, hy - 4.2, 4, 'rgba(106,168,255,.9)', 0.6 + 0.2 * Math.sin(time * 3));
      g.fillStyle = '#3a6ae8'; poly(g, [[facing * 0.6, hy - 5.4], [facing * 0.6 + 0.9, hy - 4.2], [facing * 0.6, hy - 3.1], [facing * 0.6 - 0.9, hy - 4.2]]);
    }
    if (it.feather) { // the phoenix feather tucked in the hair
      g.save(); g.translate(-facing * 3, hy - 3.6); g.rotate(-facing * (0.6 + Math.sin(time * 1.5) * 0.06));
      g.fillStyle = '#e0451c'; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(1.3, -2.8, 0, -5.6); g.quadraticCurveTo(-1.3, -2.8, 0, 0); g.fill();
      g.fillStyle = '#ffc23a'; g.beginPath(); g.moveTo(0, -2.4); g.quadraticCurveTo(0.7, -4, 0, -5.6); g.quadraticCurveTo(-0.7, -4, 0, -2.4); g.fill();
      g.restore();
    }
    if (it.cup) { // Hufflepuff's cup hovering at the hero's side
      const cx = -facing * 11, cy = -18 + Math.sin(time * 1.8) * 1.2;
      glow(g, cx, cy - 1, it.cup > 1 ? 8 : 6, 'rgba(255,216,74,.9)', 0.45 + 0.12 * Math.sin(time * 2.4));
      g.fillStyle = '#e8b830'; g.beginPath(); g.moveTo(cx - 2.2, cy - 3); g.lineTo(cx + 2.2, cy - 3); g.quadraticCurveTo(cx + 2.2, cy - 0.4, cx + 0.5, cy); g.lineTo(cx - 0.5, cy); g.quadraticCurveTo(cx - 2.2, cy - 0.4, cx - 2.2, cy - 3); g.fill();
      g.fillRect(cx - 0.35, cy, 0.7, 1.3); g.fillRect(cx - 1.4, cy + 1.3, 2.8, 0.6);
    }
    g.restore();
  }

  /* ================= The movable hero on the battlefield (B.champ, index.html) ================= */
  // Aim of the walking hero's wand: the player's cast, his own attack, the walking swing or an idle sway
  function champAim(B, c) {
    if (B.hero && B.hero.cast > 0) return B.hero.aim;
    if (c.cast > 0 || c.state === 'fight') return c.aim == null ? Math.PI : c.aim;
    if (c.state === 'walk') return (c.face > 0 ? 0.45 : Math.PI - 0.45) + Math.sin(c.walk || 0) * 0.3;
    return (c.face > 0 ? -0.25 : Math.PI + 0.25) + Math.sin(B.time * 0.7) * 0.15;
  }
  // The hero: walk cycle (stride, bob, lean), gear by level (belt at 3, cape at 6, pauldrons at 9), selection ring,
  // move-target flag, health bar with a level badge. While dead: a wisp of light at the respawn point with a countdown.
  function drawChamp(g, B, time) {
    const c = B.champ; if (!c) return;
    if (c.state === 'dead') {
      const k = clamp01(1 - c.respawn / (c.respawnMax || 12));
      g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, c.sx, c.sy - 14, 16 + Math.sin(time * 4) * 2, 'rgba(255,230,160,.8)', 0.35 + k * 0.4);
      g.restore();
      g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 4; g.beginPath(); g.arc(c.sx, c.sy - 14, 11, 0, TAU); g.stroke();
      g.strokeStyle = '#ffd760'; g.lineWidth = 2.5; g.beginPath(); g.arc(c.sx, c.sy - 14, 11, -Math.PI / 2, -Math.PI / 2 + k * TAU); g.stroke();
      g.font = 'bold 11px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff3c8'; g.fillText(Math.ceil(c.respawn), c.sx, c.sy - 14);
      return;
    }
    if (c.state === 'dying') { // collapses and fades away
      const k = clamp01(1 - c.dieT / 0.9), o = heroLook(B);
      g.save(); g.translate(c.x, c.y); g.scale(FS, FS); g.globalAlpha = 1 - k * 0.85;
      shadow(g, 0, 0, 8, 2.6); g.rotate(-c.face * k * 1.45); g.translate(0, k * 3);
      wizard(g, o, c.face > 0 ? 0.3 : Math.PI - 0.3, 0, time, false, null, { tier:1, wind:0 });
      g.restore();
      return;
    }
    const o = heroLook(B), lv = c.lv || 1, tier = lv >= 9 ? 4 : lv >= 6 ? 3 : lv >= 3 ? 2 : 1;
    const pcast = B.hero && B.hero.cast > 0 ? B.hero.cast : 0, cast = Math.max(c.cast || 0, pcast);
    // v2.1 anticipation: while the player aims a spell (B.casting) the hero raises the wand and gathers its light
    const aiming = B.casting && B.casting !== 'serege' && !(cast > 0) && c.state !== 'dying';
    if (aiming) { if (B._aimK !== B.casting) { B._aimK = B.casting; B._aimAt = time; } } else B._aimK = null;
    const charge = aiming ? Math.min(1, (time - B._aimAt) * 2.5) : 0;
    const glowCol = pcast ? SPELL_COL[B.hero.kind] || '#fff' : charge > 0 ? SPELL_COL[B.casting] || o.glow : c.skillT > 0 ? c.skillCol : o.glow;
    if (o.aura && Q > 0) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, c.x, c.y - 2, 16 + 8 * (o.power || 0), o.aura, 0.12 + 0.18 * (o.power || 0) + 0.04 * Math.sin(time * 1.7)); g.restore(); }
    if (c.app > 0) { // v2.1 respawn: a column of warm light the hero steps out of
      const k = c.app / 0.6;
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, k * 1.6);
      g.drawImage(columnSprite('255,232,170'), c.x - 14, c.y - 90, 28, 92); glow(g, c.x, c.y, 26, 'rgba(255,225,150,.8)', k);
      g.restore();
    }
    if (charge > 0) { // the gathering ring under the feet
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = charge * 0.7; g.strokeStyle = glowCol; g.lineWidth = 1.2;
      const R = 14 + 3 * Math.sin(time * 6); ringE(g, c.x, c.y + 1, R, R * 0.38);
      for (let i = 0; i < 6; i++) { const an = time * 3 + i * TAU / 6, u = (time * 1.5 + i / 6) % 1, rr = R * (1 - u); star(g, c.x + Math.cos(an) * rr, c.y + 1 + Math.sin(an) * rr * 0.38 - u * 16, 1.4, an); }
      g.restore();
    }
    const walking = c.state === 'walk', ph = c.walk || 0;
    const hc = castTrack(B, c, cast, pcast, glowCol);
    // the target of a move order: a little gold pennant on the road
    if (walking && c.tx != null) {
      g.strokeStyle = '#3a2a14'; g.lineWidth = 1.4; line(g, c.tx, c.ty + 4, c.tx, c.ty - 14);
      g.fillStyle = '#e8c46a'; poly(g, [[c.tx, c.ty - 14], [c.tx + 9, c.ty - 11 + Math.sin(time * 6)], [c.tx, c.ty - 8]]);
      g.strokeStyle = 'rgba(255,225,140,.55)'; g.lineWidth = 1; g.beginPath(); g.ellipse(c.tx, c.ty + 4, 7, 3, 0, 0, TAU); g.stroke();
    }
    if (B.heroSel) {
      g.save(); g.strokeStyle = 'rgba(255,225,120,.95)'; g.lineWidth = 2; g.setLineDash([6, 4]); g.lineDashOffset = -time * 18;
      g.beginPath(); g.ellipse(c.x, c.y + 1, 17, 7, 0, 0, TAU); g.stroke(); g.restore();
    } else { g.strokeStyle = 'rgba(232,196,106,.45)'; g.lineWidth = 1.2; g.beginPath(); g.ellipse(c.x, c.y + 1, 13, 5, 0, 0, TAU); g.stroke(); }
    if (cast > 0 && hc.kind !== 'basic') castRune(g, c, cast, hc, glowCol, time);
    const bob = walking ? -Math.abs(Math.sin(ph)) * 1.8 : 0, appear = c.app > 0 ? 1 - c.app / 0.6 : 1;
    g.save(); g.translate(c.x, c.y); g.scale(FS * (0.6 + 0.4 * appear), FS * Math.max(0.05, appear));
    if (c.app > 0) g.globalAlpha = Math.max(0.05, appear);
    shadow(g, 0, 0, 8, 2.6);
    // the feet step out from under the robe
    const sw = walking ? Math.sin(ph) * 3.2 : 0;
    g.fillStyle = '#17131c';
    ellipse(g, -2.2 + sw, 1.2 - (walking ? Math.max(0, Math.cos(ph)) * 1.4 : 0), 2.2, 1.2);
    ellipse(g, 2.2 - sw, 1.2 - (walking ? Math.max(0, -Math.cos(ph)) * 1.4 : 0), 2.2, 1.2);
    g.translate(0, bob);
    if (walking) g.rotate(c.face * 0.07);
    if (c.hurtT > 0) { const hk = Math.min(1, c.hurtT / 0.12); g.translate(-c.face * 1.6 * hk, 0); g.rotate(-c.face * 0.16 * hk); } // v2.1 a flinch away from the blow
    if (c.hurtT > 0 && Math.sin(time * 60) > 0) g.globalAlpha *= 0.55;
    const aim = charge > 0 ? (c.face > 0 ? -0.5 : Math.PI + 0.5) + Math.sin(time * 5) * 0.06 : flourishAim(champAim(B, c), cast, hc);
    if (walking && tier < 3) { // the robe's back hem flaps behind the walking hero
      g.fillStyle = shade(o.robe, -0.22); const fl = Math.sin(ph * 2) * 1.2;
      g.beginPath(); g.moveTo(-c.face * 6, -8); g.quadraticCurveTo(-c.face * 11, -3 + fl, -c.face * 10.5, 0.5 + fl); g.lineTo(-c.face * 7, 0.6); g.closePath(); g.fill();
    }
    const fcg = Math.cos(aim) >= 0 ? 1 : -1;
    heroItemsBack(g, o, fcg, time);
    wizard(g, glowCol === o.glow ? o : Object.assign({}, o, { glow:glowCol }), aim, cast, time, false, null, { tier, spec:'a', house:o.house, wind:charge * 0.85, feet:true });
    heroItemsFront(g, o, fcg, time);
    g.restore();
    const tp = champTip(c, aim, cast, bob, walking, o, time);

    B._tip = B._tip || { x:0, y:0 }; B._tip.x = tp.x; B._tip.y = tp.y;
    if (cast > 0) wandTrailRec(B, tp.x, tp.y, glowCol);
    if (cast > 0.05) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, tp.x, tp.y, (hc.kind === 'basic' ? 14 : 20) * Math.min(1, cast * 3), glowCol, 0.9); g.restore(); }
    shieldTrack(B, c);
    if (c.shield > 0) drawShieldBubble(g, c, time); // Protego on himself: a shimmering bubble
    // health bar with a gold level badge
    const by = c.y - 50 + bob, f = clamp01(c.hp / c.maxHp);
    g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(c.x - 15, by - 1, 32, 6);
    g.fillStyle = f > 0.5 ? '#5fd04a' : f > 0.25 ? '#e0b830' : '#e04030'; g.fillRect(c.x - 14, by, 30 * f, 4);
    g.fillStyle = '#2a1c0e'; circle(g, c.x - 18, by + 2, 6.5);
    g.strokeStyle = '#e8c46a'; g.lineWidth = 1.5; g.beginPath(); g.arc(c.x - 18, by + 2, 6.5, 0, TAU); g.stroke();
    g.font = 'bold 9px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffe9a0'; g.fillText(lv, c.x - 18, by + 2.5);
  }
  // The hero's auto-cast skills (levels 3/6/9): Confringo (blasting curse), Arresto Momentum (slowing wave), Incarcerous (ropes)
  function heroSkillFx(B, kind, x, y, r, targets) {
    if (kind === 'stupor') { // stunning blast: red rings, a shock burst with rays, circling stars and red sparks
      sparks(B, x, y - 8, qn(22), ['#ff4a3a', '#ff9a7a', '#fff'], 200, 0.5);
      B.fx.push({ type:'stunBurst', x, y:y - 8, r:r || 50, rot:Math.random() * TAU, t:0.9, max:0.9 });
      B.fx.push({ type:'ring', x, y, r:6, r2:r, color:'#ff5a4a', t:0.45, max:0.45, w:6, glow:true });
      B.fx.push({ type:'ring', x, y, r:4, r2:r * 0.55, color:'#ffd0c0', t:0.3, max:0.3, w:3, glow:true });
      B.fx.push({ type:'flash', x, y:y - 8, t:0.35, max:0.35 });
      B.shake = Math.max(B.shake || 0, 0.12);
    } else if (kind === 'protego') { // hex panels fly together into the bubble
      B.fx.push({ type:'ring', x, y:y - 16, r:8, r2:r + 10, color:'#bfe0ff', t:0.5, max:0.5, w:4, glow:true });
      if (B.champ) B.fx.push({ type:'shieldForm', e:B.champ, t:0.5, max:0.5 });
      sparks(B, x, y - 18, qn(16), ['#bfe0ff', '#fff'], 90, 0.5);
    } else if (kind === 'incendio') { // flames leap up where the bolt lands, embers rise
      sparks(B, x, y, qn(20), ['#ff7a20', '#ffc040', '#fff2c0'], 150, 0.6, 80); smoke(B, x, y, 6, '60,40,30', 6, 18);
      B.fx.push({ type:'flameBurst', x, y, r:(r || 50) * 0.9, seed:Math.random() * 50, t:0.9, max:0.9 });
      embers(B, x, y, qn(12), 36);
      B.fx.push({ type:'ring', x, y, r:6, r2:r, color:'#ff8a30', t:0.4, max:0.4, w:5, glow:true });
      addDecal(B, { kind:'scorch', x, y:y + 6, r:r * 0.7, t:6 });
    } else if (kind === 'chain') { // Capitulatus: a blue-white flash on every enemy the curse jumps to
      for (const e of targets || []) {
        sparks(B, e.x, e.y - 10, qn(8), ['#9fd0ff', '#ffffff'], 100, 0.35);
        B.fx.push({ type:'castBurst', x:e.x, y:e.y - 10, col:'#9fd0ff', rot:Math.random() * TAU, t:0.3, max:0.3 });
      }
    } else if (kind === 'confringo') {
      sparks(B, x, y, 44, ['#ff5a20', '#ffb040', '#fff2c0'], 240, 0.7, 160); smoke(B, x, y, 12, '50,35,30', 8, 26);
      B.fx.push({ type:'ring', x, y, r:6, r2:r, color:'#ff7a30', t:0.45, max:0.45, w:7, glow:true });
      B.fx.push({ type:'ring', x, y, r:4, r2:r * 0.6, color:'#fff0c0', t:0.3, max:0.3, w:3, glow:true });
      B.fx.push({ type:'flash', x, y, t:0.35, max:0.35, color:'rgba(255,140,40,.95)' });
      addDecal(B, { kind:'scorch', x, y:y + 6, r:r * 0.55, t:7 });
      B.shake = Math.max(B.shake || 0, 0.25);
    } else if (kind === 'arresto') {
      B.fx.push({ type:'arresto', x, y, r, t:1, max:1 });
      for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; addP(B, { x:x + Math.cos(a) * r * 0.5, y:y + Math.sin(a) * r * 0.3, vx:Math.cos(a) * 20, vy:Math.sin(a) * 12 - 10, g:0, drag:1, life:1, max:1, size:2.2, color:pickOne(['#bfe0ff', '#ffffff', '#8ab8ff']), kind:'star' }); }
    } else if (kind === 'incarcerous') {
      for (const e of targets || []) { B.fx.push({ type:'ropes', e, t:2.4, max:2.4, ph:Math.random() * 6 }); sparks(B, e.x, e.y - 10, 6, ['#c8a070', '#fff2c0'], 60, 0.3); }
    }
  }
  // Curses of wand users flying at the hero
  function drawEShots(g, B) {
    const L = B.eshots; if (!L || !L.length) return;
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const s of L) {
      const dx = s.tx - s.x, dy = s.ty - s.y, l = Math.hypot(dx, dy) || 1;
      g.strokeStyle = `rgba(${s.col},.7)`; g.lineWidth = 3; line(g, s.x - dx / l * 12, s.y - dy / l * 12, s.x, s.y);
      glow(g, s.x, s.y, 9, `rgba(${s.col},.95)`, 0.9);
    }
    g.restore();
  }
  // Level up: a golden column, a ring and rising stars around the hero
  function heroLevelFx(B, c) {
    // heroUlt() calls this right after it sent its stags down the roads: the ultimate gets its own silver effect
    if (B.runners && B.runners.some(u => u.look === 'stag' && u.owner === c && !(u.t > 0))) { ultFx(B, c); return; }
    B.fx.push({ type:'pillar', x:c.x, y:c.y + 4, t:1.1, max:1.1 });
    B.fx.push({ type:'ring', x:c.x, y:c.y + 2, r:6, r2:60, color:'#ffe9a0', t:0.7, max:0.7, w:4, glow:true });
    for (let i = 0; i < 26; i++) addP(B, { x:c.x + rand(-14, 14), y:c.y + rand(-8, 6), vx:rand(-20, 20), vy:-rand(60, 130), g:0, drag:0.6, life:1.2, max:1.2, size:2.6, color:pickOne(['#ffd97a', '#fff1c0', '#ffffff']), kind:'star' });
  }
  function heroDeathFx(B, c) {
    smoke(B, c.x, c.y - 8, 14, '200,190,170', 6, 26);
    sparks(B, c.x, c.y - 14, 22, ['#ffe9a0', '#fff'], 120, 0.7);
  }
  // Dumbledore's Army arrives: the enchanted coin glints, a silver flash and a ring on the road
  function daArrive(B, x, y) {
    B.fx.push({ type:'ring', x, y:y + 4, r:4, r2:46, color:'#cfe6ff', t:0.5, max:0.5, w:4, glow:true });
    B.fx.push({ type:'flash', x, y:y - 10, t:0.4, max:0.4, color:'rgba(190,220,255,.95)' });
    addDecal(B, { kind:'rune', x, y:y + 8, r:26, t:1.4 });
    for (let i = 0; i < 14; i++) addP(B, { x:x + rand(-18, 18), y:y + rand(-6, 6), vx:rand(-12, 12), vy:-rand(40, 100), g:0, drag:0.7, life:0.9, max:0.9, size:2.4, color:pickOne(['#ffd760', '#fff2c0', '#cfe6ff']), kind:'star' });
  }

  /* ================= v2.0 C: hero spell animations =================
   * All of it runs through the existing hooks: heroCast / heroSkillFx / heroLevelFx push the fx entries below into
   * B.fx (index.html ages and removes them), drawChamp adds the cast pose (wand flourish, rune circle, wand-light
   * trail, afterglow, Protego bubble), drawFx draws the entries, drawShot / impact the player's Stupor bolt,
   * drawRunners / drawSpirits the Patronus stags. Particles go through addP (capped by PART_CAP); gradients exist
   * only in cached sprites; counts shrink with the quality setting (qn). Strong flashes are scaled by flashK. */
  const qn = n => Q === 0 ? Math.ceil(n * 0.45) : Q === 1 ? Math.ceil(n * 0.75) : n;
  function ringE(g, x, y, rx, ry) { g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU); g.stroke(); }
  function hexPath(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3 + Math.PI / 6; g.lineTo(x + Math.cos(an) * r, y + Math.sin(an) * r); }
    g.closePath();
  }
  function flameTongue(g, x, y, w, h, lean) {
    g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x - w * 0.6, y - h * 0.6, x + lean, y - h);
    g.quadraticCurveTo(x + w * 0.6, y - h * 0.6, x + w, y); g.closePath(); g.fill();
  }
  // A vertical light column (bright at the bottom, fading upwards), one 32 x 128 sprite per colour
  const columnCache = {};
  function columnSprite(rgb) {
    if (columnCache[rgb]) return columnCache[rgb];
    const c = newCanvas(32, 128), g = c.getContext('2d');
    const hg = g.createLinearGradient(0, 0, 32, 0);
    hg.addColorStop(0, `rgba(${rgb},0)`); hg.addColorStop(0.5, `rgba(${rgb},1)`); hg.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = hg; g.fillRect(0, 0, 32, 128);
    g.globalCompositeOperation = 'destination-in';
    const vg = g.createLinearGradient(0, 0, 0, 128);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(0.65, 'rgba(0,0,0,.75)'); vg.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = vg; g.fillRect(0, 0, 32, 128);
    columnCache[rgb] = c; return c;
  }
  // Screen-edge glow for the big spells (transparent middle, coloured rim), one 160 x 100 sprite per colour
  const vignCache = {};
  function vignetteSprite(rgb) {
    if (vignCache[rgb]) return vignCache[rgb];
    const c = newCanvas(160, 100), g = c.getContext('2d');
    const gr = g.createRadialGradient(80, 50, 28, 80, 50, 96);
    gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(1, `rgba(${rgb},1)`);
    g.fillStyle = gr; g.fillRect(0, 0, 160, 100);
    vignCache[rgb] = c; return c;
  }
  function mistPuff(B, x, y, n, spread, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = rand(0.3, 1) * spread;
      addP(B, { x:x + Math.cos(a) * 4, y:y + Math.sin(a) * 2, vx:Math.cos(a) * v, vy:Math.sin(a) * v * 0.45 - 6, g:0, drag:1.6, life:rand(0.8, 1.3), max:1.3, size:rand(8, 13), color:color || 'rgba(215,235,255,.75)', kind:'mist' });
    }
  }
  function embers(B, x, y, n, spread) {
    for (let i = 0; i < n; i++) addP(B, { x:x + rand(-spread, spread) * 0.5, y:y + rand(-6, 8), vx:rand(-14, 14), vy:-rand(30, 80), g:-10, drag:0.9, life:rand(0.6, 1.1), max:1.1, size:rand(1.4, 2.4), color:pickOne(['#ff9a30', '#ffd060', '#ff5020', '#fff0c0']), kind:'mote' });
  }
  // Petrificus Totalus: frost cracks spreading over the ground, pre-computed once per cast (ground ellipse, y * 0.45)
  function frostFx(x, y, r) {
    const cracks = [], n = Q === 0 ? 5 : 8;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * TAU + rand(-0.25, 0.25), len = r * rand(0.6, 1), pts = [0, 0];
      let px = 0, py = 0, an = a0;
      for (let j = 1; j <= 4; j++) { an += rand(-0.5, 0.5); px += Math.cos(an) * len / 4; py += Math.sin(an) * len / 4 * 0.45; pts.push(px, py); }
      const bj = 2 + (i % 2) * 2, side = i % 2 ? 1 : -1;
      cracks.push({ pts, b:[pts[bj], pts[bj + 1], pts[bj] + Math.cos(a0 + side * 0.9) * len * 0.3, pts[bj + 1] + Math.sin(a0 + side * 0.9) * len * 0.3 * 0.45] });
    }
    return { type:'frost', x, y, r, cracks, t:1.3, max:1.3 };
  }
  // The ultimate (A védelmező patrónusa): a silver column over the hero, a mist ring on the ground, rising stars
  function ultFx(B, c) {
    B._ultAt = B.time;
    B.fx.push({ type:'ultColumn', x:c.x, y:c.y + 2, t:1.4, max:1.4 });
    B.fx.push({ type:'whiteout', k:0.35, col:'#eef8ff', t:0.22, max:0.22 }); spellShake(B, 0.32);
    addDecal(B, { kind:'rune', x:c.x, y:c.y + 4, r:46, t:2.5 }); sfx('ultBoom', { x:c.x });
    B.fx.push({ type:'screenTint', rgb:'200,230,255', k:0.3, t:1.1, max:1.1 });
    B.fx.push({ type:'ring', x:c.x, y:c.y + 2, r:6, r2:70, color:'#e8f6ff', t:0.7, max:0.7, w:3, glow:true });
    mistPuff(B, c.x, c.y, qn(16), 90);
    for (let i = 0; i < qn(22); i++) addP(B, { x:c.x + rand(-16, 16), y:c.y + rand(-8, 6), vx:rand(-20, 20), vy:-rand(60, 140), g:0, drag:0.6, life:1.3, max:1.3, size:2.6, color:pickOne(['#e8f6ff', '#ffffff', '#bfe0ff']), kind:'star' });
  }

  // Cast tracking of the walking hero: the start value of the current cast (for the flourish), its kind and the
  // afterglow when a spell / skill cast ends. Kinds: 'spell' (player Q W E R A D G), 'skill' (auto skill, parry,
  // ultimate), 'basic' (wand strike / bolt).
  function castTrack(B, c, cast, pcast, col) {
    let h = B._hcs;
    if (!h) h = B._hcs = { prev:0, max:0.45, kind:'basic', ult:false, col:'#fff' };
    if (cast > h.prev + 0.02) {
      h.max = cast; h.ult = B._ultAt != null && B.time - B._ultAt < 0.15;
      h.kind = pcast > 0 ? 'spell' : h.ult || (c.skillT > 0 && (c.cast || 0) >= 0.44) ? 'skill' : 'basic';
    }
    if (cast > 0) h.col = col;
    else if (h.prev > 0 && h.kind !== 'basic') B._ag = { t:B.time, col:h.col };
    h.prev = Math.max(0, cast);
    return h;
  }
  // Wand flourish (follow-through, so the burst sits where the wand pointed at release): spells hold the thrust,
  // then swish up and back down onto the aim, basic attacks recoil a little, the ultimate holds the wand high
  // overhead. Mirrored so the hero never flips sides mid-swing.
  function flourishAim(aim, cast, h) {
    if (!(cast > 0) || !(h.max > 0)) return aim;
    const p = clamp01(1 - cast / h.max), f = Math.cos(aim) >= 0 ? 1 : -1;
    let la = f > 0 ? aim : Math.PI - aim;
    la = Math.atan2(Math.sin(la), Math.cos(la));
    if (h.ult) { const k = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3; la += (-1.4 - la) * k; }
    else if (h.kind === 'basic') la -= p < 0.5 ? 0.35 * Math.sin(p / 0.5 * Math.PI) : 0;
    else if (p > 0.15 && p < 0.75) { const q = (p - 0.15) / 0.6; la -= 0.95 * Math.sin(q * Math.PI) * (1 - q * 0.3); }
    la = Math.max(-1.45, Math.min(1.45, la));
    return f > 0 ? la : Math.PI - la;
  }
  // World position of the drawn wand tip of the walking hero (mirrors wizard(): arm, lunge tilt, walk tilt)
  const TIP_OUT = { x:0, y:0 };
  function champTip(c, aim, cast, bob, walking, o, time) {
    const s = o.s || 1, f = Math.cos(aim) >= 0 ? 1 : -1, br = Math.sin(time * 2.2 + (o.ph || 0)) * 0.5;
    const lunge = cast > 0 ? Math.max(0, (cast - 0.18) / 0.12) : 0, ext = (cast > 0 ? 11 + 2.5 * lunge : 9) + 8;
    const px = (2 * f + Math.cos(aim) * ext) * s, py = (-14 + br + Math.sin(aim) * ext * 0.8) * s;
    const r = f * 0.07 * lunge + (walking ? c.face * 0.07 : 0), cr = Math.cos(r), sr = Math.sin(r);
    TIP_OUT.x = c.x + FS * (px * cr - py * sr); TIP_OUT.y = c.y + FS * (bob + px * sr + py * cr);
    return TIP_OUT;
  }
  // A glowing rune circle under the hero while a spell / skill is cast (bigger for the ultimate)
  function castRune(g, c, cast, h, col, time) {
    const p = clamp01(1 - cast / h.max), a = Math.min(1, cast / h.max * 2.5), R = (h.ult ? 28 : 19) * (0.7 + 0.3 * easeOut(Math.min(1, p * 3)));
    const x = c.x, y = c.y + 1;
    g.save(); g.globalCompositeOperation = 'lighter';
    glow(g, x, y, R * 1.3, col, a * 0.3);
    g.globalAlpha = a * 0.85; g.strokeStyle = col; g.lineWidth = 1.4;
    ringE(g, x, y, R, R * 0.38); g.lineWidth = 0.9; ringE(g, x, y, R * 0.72, R * 0.27);
    g.lineWidth = 1.2;
    for (let i = 0; i < 8; i++) { // rune ticks turning between the two rings
      const an = time * 2 + i * TAU / 8, ca = Math.cos(an), sa = Math.sin(an);
      line(g, x + ca * R * 0.76, y + sa * R * 0.29, x + ca * R * 0.95, y + sa * R * 0.36);
    }
    g.restore();
  }
  // Wand-light trail: a ring of recent wand tip positions (no allocation per frame), drawn by drawFx
  const WT_N = 14;
  function wandTrailRec(B, x, y, col) {
    let w = B._wt;
    if (!w) { w = B._wt = { pts:[], i:0, col }; for (let k = 0; k < WT_N; k++) w.pts.push({ x:0, y:0, t:-9 }); }
    if (w.pts[(w.i + WT_N - 1) % WT_N].t === B.time) return;
    const p = w.pts[w.i]; p.x = x; p.y = y; p.t = B.time; w.i = (w.i + 1) % WT_N; w.col = col;
  }
  function drawWandTrail(g, B) {
    const w = B._wt, ag = B._ag, now = B.time;
    if (!w && !ag) return;
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    if (w) {
      const life = 0.18; let prev = null;
      for (let k = 0; k < WT_N; k++) { // oldest first
        const p = w.pts[(w.i + k) % WT_N], age = now - p.t;
        if (age > life || age < 0) { prev = null; continue; }
        if (prev) {
          const a = 1 - age / life;
          g.globalAlpha = a * 0.8; g.strokeStyle = w.col; g.lineWidth = 1 + a * 4.5; line(g, prev.x, prev.y, p.x, p.y);
          g.globalAlpha = a; g.strokeStyle = '#ffffff'; g.lineWidth = 0.4 + a * 1.4; line(g, prev.x, prev.y, p.x, p.y);
        }
        prev = p;
      }
    }
    if (ag && B._tip) { // afterglow: the wand tip keeps glowing a moment and sheds a few motes
      const age = now - ag.t;
      if (age >= 0 && age < 0.7) {
        const a = 1 - age / 0.7;
        g.globalAlpha = 1; glow(g, B._tip.x, B._tip.y, 7 + a * 5, ag.col, a * 0.75);
        if (Math.random() < 0.35 * a) addP(B, { x:B._tip.x, y:B._tip.y, vx:rand(-8, 8), vy:-rand(10, 25), g:0, drag:1, life:0.5, max:0.5, size:1.4, color:ag.col, kind:'mote' });
      } else B._ag = null;
    }
    g.restore();
  }
  // Protego bubble: hit ripples while it absorbs damage, glass shards when it breaks
  function shieldTrack(B, c) {
    const sh = c.shield > 0 ? c.shield : 0, ps = B._shPrev || 0;
    if (sh > 0 && sh < ps - 0.001 && B.time - (B._shRip == null ? -9 : B._shRip) > 0.2) {
      B._shRip = B.time;
      let e = null, bd = 80;
      for (const o of B.enemies) if (!o.dead) { const d = Math.hypot(o.x - c.x, o.y - c.y); if (d < bd && (o.heroLock || d < 45)) { bd = d; e = o; } }
      const ang = e ? Math.atan2((e.y - 12 - (c.y - 18)) / 27, (e.x - c.x) / 20) : rand(0, TAU);
      B.fx.push({ type:'shieldRipple', e:c, ang, t:0.4, max:0.4 });
    }
    if (sh <= 0 && ps > 0 && c.state !== 'dead') {
      for (let i = 0; i < qn(14); i++) { const an = Math.random() * TAU; addP(B, { x:c.x + Math.cos(an) * 20, y:c.y - 18 + Math.sin(an) * 27, vx:Math.cos(an) * rand(30, 80), vy:Math.sin(an) * rand(30, 80), g:160, drag:1.5, life:0.5, max:0.5, size:1.4, color:pickOne(['#bfe0ff', '#ffffff']), kind:'spark' }); }
    }
    B._shPrev = sh;
  }
  function drawShieldBubble(g, c, time) {
    const cx = c.x, cy = c.y - 18, rx = 20, ry = 27, k = c.shieldT < 1 ? 0.55 + 0.45 * Math.sin(time * 22) : 1;
    g.save(); g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.22 * k; g.drawImage(glowSprite('rgba(150,200,255,.9)'), cx - rx * 1.25, cy - ry * 1.25, rx * 2.5, ry * 2.5);
    g.strokeStyle = '#d8eeff'; g.lineWidth = 0.8;
    for (let i = 0; i < 7; i++) { // hex cells of the weave light up and fade
      const s = Math.sin(time * 3 + i * 1.7); if (s < 0.2) continue;
      const an = time * 0.8 + i * 0.9;
      g.globalAlpha = (s - 0.2) * 0.7 * k; hexPath(g, cx + Math.sin(an) * rx * 0.65, cy + Math.cos(i * 2.1 + time * 0.5) * ry * 0.6, 4); g.stroke();
    }
    g.globalAlpha = (0.55 + Math.sin(time * 6) * 0.12) * k; g.strokeStyle = '#bfe0ff'; g.lineWidth = 1.8; ringE(g, cx, cy, rx, ry);
    const a0 = time * 1.6; // a highlight running round the rim
    g.globalAlpha = 0.65 * k; g.strokeStyle = '#ffffff'; g.lineWidth = 1.3; g.beginPath(); g.ellipse(cx, cy, rx - 1.5, ry - 1.5, 0, a0, a0 + 0.9); g.stroke();
    g.globalAlpha = 0.5 * k; g.lineWidth = 1; g.beginPath(); g.ellipse(cx - 5, cy - 12, 7, 10, -0.4, Math.PI * 1.1, Math.PI * 1.6); g.stroke();
    g.restore();
  }

  // Shared point on a quadratic curve from (f.x, f.y) to (f.x2, f.y2) with the control point (cx, cy)
  const BZ = { x:0, y:0 };
  function bezAt(f, cx, cy, u) {
    const v = 1 - u;
    BZ.x = v * v * f.x + 2 * v * u * cx + u * u * f.x2; BZ.y = v * v * f.y + 2 * v * u * cy + u * u * f.y2;
    return BZ;
  }
  const BEAM_W = { stupor:5, incendio:5, petrificus:3, bombarda:6.5, protego:3, leviosa:2.5 };
  // The spell streak from the wand to the target, shaped per spell
  function drawHeroBeam(g, f, a, time) {
    const p = 1 - a, k = f.kind, uh = Math.min(1, p * 2.4), ut = Math.max(0, p * 2.4 - (k === 'stupor' || k === 'bombarda' ? 0.45 : 0.6));
    const L = Math.hypot(f.x2 - f.x, f.y2 - f.y) || 1;
    const bulge = k === 'protego' ? 0.25 : k === 'leviosa' ? 0.4 : 0;
    const cx = (f.x + f.x2) / 2, cy = (f.y + f.y2) / 2 - Math.max(bulge ? 30 : 0, L * bulge);
    const N = 10, fade = Math.min(1, a * 2);
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
    if (k === 'incendio') { // a tongue of fire: overlapping glows widening towards the head
      for (let i = 0; i <= 7; i++) {
        const u = ut + (uh - ut) * i / 7, q = bezAt(f, cx, cy, u);
        glow(g, q.x + Math.sin(time * 31 + i * 2) * 2, q.y + Math.cos(time * 27 + i) * 2, 5 + 6 * i / 7, i % 2 ? 'rgba(255,150,40,.9)' : 'rgba(255,90,20,.9)', fade);
      }
    } else {
      const w = BEAM_W[k] || 4, jit = k === 'petrificus' ? 5 : 0, seed = f.seed || 0;
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const u = ut + (uh - ut) * i / N, q = bezAt(f, cx, cy, u), j = jit && i > 0 && i < N ? Math.sin(i * 12.9898 + seed) * jit : 0;
        if (i) g.lineTo(q.x + j, q.y - j * 0.6); else g.moveTo(q.x, q.y);
      }
      g.globalAlpha = fade * 0.75; g.strokeStyle = f.color; g.lineWidth = w; g.stroke();
      g.globalAlpha = fade; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, w * 0.3); g.stroke();
      if (k === 'leviosa' || k === 'petrificus') { // little stars / ice glints along the swish
        g.fillStyle = k === 'leviosa' ? '#fff3c0' : '#e8f6ff';
        for (let i = 1; i < N; i += 3) { const q = bezAt(f, cx, cy, ut + (uh - ut) * i / N); star(g, q.x, q.y, 2.4, time * 8 + i); }
      }
    }
    const hd = bezAt(f, cx, cy, uh), hx = hd.x, hy = hd.y;
    g.globalAlpha = 1;
    glow(g, hx, hy, k === 'bombarda' ? 20 : k === 'stupor' ? 17 : 14, f.color, fade);
    if (k === 'stupor' || k === 'bombarda') {
      g.fillStyle = '#ffffff'; g.globalAlpha = fade; circle(g, hx, hy, 2.6);
      g.strokeStyle = k === 'stupor' ? 'rgba(255,180,170,.9)' : 'rgba(255,220,150,.9)'; g.lineWidth = 0.9;
      for (let i = 0; i < 3; i++) { const an = Math.random() * TAU, r1 = rand(5, 10); line(g, hx, hy, hx + Math.cos(an) * r1, hy + Math.sin(an) * r1); }
    }
  }
  // Player Stupor: a red comet with a white-hot spark core, orbiting sparks and crackling arcs
  function drawStuporBolt(g, s, time) {
    const tr = s.trail || [];
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (let i = 1; i <= tr.length; i++) {
      const p0 = tr[i - 1], p1 = i < tr.length ? tr[i] : s, a = i / tr.length;
      g.globalAlpha = a * 0.5; g.strokeStyle = '#ff3a2a'; g.lineWidth = 9 * a; line(g, p0.x, p0.y, p1.x, p1.y);
      g.globalAlpha = a * 0.9; g.strokeStyle = '#ffd0c0'; g.lineWidth = 2.6 * a; line(g, p0.x, p0.y, p1.x, p1.y);
    }
    g.globalAlpha = 1;
    glow(g, s.x, s.y, 22, 'rgba(255,60,40,.95)', 0.95);
    glow(g, s.x, s.y, 9, 'rgba(255,230,220,.95)', 1);
    g.fillStyle = '#ffffff'; circle(g, s.x, s.y, 3.2);
    g.fillStyle = '#ffb0a0';
    for (let i = 0; i < 3; i++) { const an = time * 25 + i * 2.1; circle(g, s.x + Math.cos(an) * 6.5, s.y + Math.sin(an) * 6.5, 1.2); }
    g.strokeStyle = 'rgba(255,170,160,.9)'; g.lineWidth = 0.9;
    for (let k = 0; k < 3; k++) {
      let px = s.x, py = s.y; const a0 = Math.random() * TAU;
      g.beginPath(); g.moveTo(px, py);
      for (let j = 0; j < 3; j++) { px += Math.cos(a0 + (Math.random() - 0.5) * 1.6) * 4; py += Math.sin(a0 + (Math.random() - 0.5) * 1.6) * 4; g.lineTo(px, py); }
      g.stroke();
    }
    g.restore();
  }
  // Light holes in the night layer for the spell fx (radius per type)
  const HFX_HOLE = { castBurst:40, blast:130, flameBurst:85, frost:75, lift:60, ultColumn:120, patronusBurst:90, stunBurst:60, fireStream:60 };

  // fx renderers by type; a = remaining life 0..1. drawFx wraps each call in save / restore.
  const HERO_FX = {
    heroBeam(g, f, a, B) { drawHeroBeam(g, f, a, B.time); },
    castBurst(g, f, a) { // the burst at the wand tip when a spell leaves it
      const p = 1 - a, big = f.big ? 1.5 : 1;
      g.globalCompositeOperation = 'lighter';
      glow(g, f.x, f.y, 22 * big * (0.6 + p), f.col, a);
      g.globalAlpha = a; g.strokeStyle = f.col; g.lineWidth = 2 * a + 0.5; ringE(g, f.x, f.y, (3 + p * 16) * big, (3 + p * 16) * big);
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.2 * a + 0.2;
      for (let i = 0; i < 6; i++) { const an = f.rot + i * TAU / 6, r1 = (4 + p * 10) * big, r2 = (8 + p * 22) * big; line(g, f.x + Math.cos(an) * r1, f.y + Math.sin(an) * r1, f.x + Math.cos(an) * r2, f.y + Math.sin(an) * r2); }
      g.fillStyle = '#ffffff'; circle(g, f.x, f.y, 2.5 * a * big);
    },
    stunBurst(g, f, a, B) { // the stun: red shock burst with rays, then dizzy stars circling
      const p = 1 - a, b = clamp01(1 - p / 0.45), x = f.x, y = f.y;
      g.globalCompositeOperation = 'lighter';
      if (b > 0) {
        glow(g, x, y, f.r * (1.1 - b * 0.4), 'rgba(255,70,50,.9)', b * 0.8);
        glow(g, x, y, 16 * (0.5 + b), 'rgba(255,235,225,.95)', b * flashK(0.4));
        g.globalAlpha = b; g.strokeStyle = '#ffb0a0'; g.lineWidth = 2 * b;
        for (let i = 0; i < 10; i++) { const an = f.rot + i * TAU / 10, r1 = f.r * 0.2 + (1 - b) * f.r * 0.45, r2 = r1 + 14 * b + 5; line(g, x + Math.cos(an) * r1, y + Math.sin(an) * r1 * 0.7, x + Math.cos(an) * r2, y + Math.sin(an) * r2 * 0.7); }
        const rr = f.r * (0.3 + 0.9 * (1 - b));
        g.strokeStyle = '#ff7864'; g.lineWidth = 3 * b + 0.3; ringE(g, x, y + 8, rr, rr * 0.45);
      }
      g.globalAlpha = Math.min(1, a * 2.5); g.fillStyle = '#ffe080';
      for (let i = 0; i < 4; i++) { const an = B.time * 6 + i * TAU / 4; star(g, x + Math.cos(an) * 12, y - 16 + Math.sin(an) * 4, 2.4, B.time * 5 + i); }
    },
    fireStream(g, f, a, B) { // Incendio: a widening cone of flame pours from the wand onto the target
      const p = 1 - a, uh = Math.min(1, p / 0.5), ut = Math.max(0, uh - 0.5), fade = Math.min(1, a * 2.2);
      const dx = f.x2 - f.x, dy = f.y2 - f.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
      g.globalCompositeOperation = 'lighter';
      const n = Q === 0 ? 8 : 14, spread = Math.min(1, L / 160); // the cone widens over its first 160 px
      for (let i = 0; i <= n; i++) {
        const u = ut + (uh - ut) * i / n, w = 4 + 16 * Math.min(1, u / spread * 0.6 + u * 0.4), j = Math.sin(B.time * 37 + i * 2.3) * w * 0.4;
        const x = f.x + dx * u + nx * j, y = f.y + dy * u + ny * j;
        glow(g, x, y, w * 1.5, 'rgba(255,90,20,.85)', fade * 0.8);
        glow(g, x, y, w * 0.8, i % 3 ? 'rgba(255,170,50,.9)' : 'rgba(255,225,130,.9)', fade);
      }
      glow(g, f.x + dx * uh, f.y + dy * uh, 14, 'rgba(255,240,190,.95)', fade);
    },
    flameBurst(g, f, a, B) { // flames leap up from the ground and die down
      const p = 1 - a, life = p < 0.15 ? p / 0.15 : Math.min(1, a / 0.6), time = B.time, r = f.r;
      g.globalCompositeOperation = 'lighter';
      glow(g, f.x, f.y - 6, r * 1.2, 'rgba(255,110,30,.8)', 0.6 * life);
      if (p < 0.25) glow(g, f.x, f.y - 10, r * 0.8 * (0.6 + p * 2), 'rgba(255,230,160,.95)', (1 - p / 0.25) * flashK(0.5));
      const n = Q === 0 ? 7 : 12;
      g.globalAlpha = 1;
      for (let i = 0; i < n; i++) {
        const an = i * 2.39 + f.seed, rr = r * (0.1 + ((i * 0.37) % 0.8)), fx = f.x + Math.cos(an) * rr, fy = f.y + 4 + Math.sin(an) * rr * 0.42;
        const h = (14 + (i % 4) * 6) * life * (0.75 + 0.25 * Math.sin(time * 15 + i * 1.9)), w = 4 + (i % 3), lean = Math.sin(time * 11 + i) * 3;
        g.fillStyle = 'rgba(255,90,20,.75)'; flameTongue(g, fx, fy, w, h, lean);
        g.fillStyle = 'rgba(255,200,80,.8)'; flameTongue(g, fx, fy, w * 0.5, h * 0.6, lean * 0.6);
      }
    },
    frost(g, f, a) { // Petrificus: frost cracks race outwards, ice crystals pop up, the cracks crackle
      const p = 1 - a, grow = easeOut(Math.min(1, p / 0.22)), x = f.x, y = f.y + 4;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = a * 0.55 * grow; g.drawImage(glowSprite('rgba(170,215,255,.85)'), x - f.r, y - f.r * 0.45, f.r * 2, f.r * 0.9);
      g.lineCap = 'round'; g.lineJoin = 'round';
      const segs = grow * 4;
      for (let pass = 0; pass < 2; pass++) {
        g.strokeStyle = pass ? '#ffffff' : '#78beff'; g.lineWidth = pass ? 0.9 : 2.4; g.globalAlpha = a * (pass ? 1 : 0.7);
        g.beginPath();
        for (const ck of f.cracks) {
          const P = ck.pts; g.moveTo(x, y);
          for (let j = 1; j <= 4 && j - 1 < segs; j++) {
            const q = Math.min(1, segs - (j - 1)), px = P[j * 2 - 2] + (P[j * 2] - P[j * 2 - 2]) * q, py = P[j * 2 - 1] + (P[j * 2 + 1] - P[j * 2 - 1]) * q;
            g.lineTo(x + px, y + py);
          }
          if (grow > 0.6) { g.moveTo(x + ck.b[0], y + ck.b[1]); g.lineTo(x + ck.b[2], y + ck.b[3]); }
        }
        g.stroke();
      }
      const sh = Math.min(1, p / 0.2); // ice crystals at the crack ends
      g.fillStyle = 'rgba(200,235,255,.85)'; g.globalAlpha = a;
      for (const ck of f.cracks) {
        const P = ck.pts, sx = x + P[8], sy = y + P[9], h = 9 * sh * grow;
        poly(g, [[sx - 2.2, sy], [sx, sy - h], [sx + 2.2, sy], [sx, sy + 1.5]]);
      }
      if (Math.random() < 0.5 * a) { // crackle: a bright glint somewhere on a crack
        const ck = f.cracks[Math.floor(Math.random() * f.cracks.length)], j = 1 + Math.floor(Math.random() * 4);
        glow(g, x + ck.pts[j * 2], y + ck.pts[j * 2 + 1], 7, 'rgba(230,245,255,.95)', a);
      }
    },
    lift(g, f, a) { // Wingardium Leviosa: a golden column lifts the enemy away; a halo where it is set down
      const p = 1 - a, k = Math.min(1, p * 6) * Math.min(1, a * 2);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = k * 0.7; g.drawImage(columnSprite('255,235,170'), f.x - 14, f.y - 92, 28, 96);
      g.strokeStyle = '#fff3c0'; g.lineWidth = 1.3;
      for (let i = 0; i < 3; i++) { // rings floating up the column
        const q = (p * 1.4 + i / 3) % 1, rx = 13 * (1 - q * 0.5);
        g.globalAlpha = k * (1 - q); ringE(g, f.x, f.y - q * 80, rx, rx * 0.35);
      }
      const e = f.e;
      if (e && !e.dead && (Math.abs(e.x - f.x) > 4 || Math.abs(e.y - f.y) > 4)) {
        const d = Math.max(0, 1 - p / 0.35); // a streak of light drops onto its new spot
        if (d > 0) { g.globalAlpha = d; g.strokeStyle = '#fff3c0'; g.lineWidth = 3 * d; line(g, e.x, e.y - 20 - d * 70, e.x, e.y - 20); }
        g.globalAlpha = a; g.strokeStyle = '#ffe9a0'; g.lineWidth = 1.5; ringE(g, e.x, e.y + 4, 12 + p * 6, (12 + p * 6) * 0.38);
        glow(g, e.x, e.y - 10, 18, 'rgba(255,235,160,.85)', a * 0.6);
      }
    },
    blast(g, f, a) { // Bombarda: white-hot core, a fireball, a double shock ring on the ground, rays
      const p = 1 - a, x = f.x, y = f.y, r = f.r;
      g.globalCompositeOperation = 'lighter';
      if (p < 0.25) glow(g, x, y - 6, r * 0.55 * (0.5 + p * 4), 'rgba(255,245,210,.95)', (1 - p / 0.25) * flashK(0.4));
      glow(g, x, y - 8, r * (0.4 + 0.6 * easeOut(p)), 'rgba(255,140,40,.9)', a * 0.8);
      glow(g, x, y - 4, r * (0.6 + 0.7 * easeOut(p)), 'rgba(255,70,20,.8)', a * 0.45);
      for (let i = 0; i < 2; i++) {
        const q = clamp01(p * 1.7 - i * 0.22); if (q <= 0) continue;
        const rx = r * 1.3 * easeOut(q), al = (1 - q) * (i ? 0.6 : 1);
        g.globalAlpha = al; g.strokeStyle = i ? '#ffd080' : '#fff4d8'; g.lineWidth = (i ? 2.5 : 5) * (1 - q) + 0.5; ringE(g, x, y + 4, rx, rx * 0.48);
      }
      if (p < 0.4) {
        const b = 1 - p / 0.4; g.globalAlpha = b; g.strokeStyle = '#ffe0a0'; g.lineWidth = 2 * b;
        for (let i = 0; i < 12; i++) { const an = f.rot + i * TAU / 12, r1 = r * (0.15 + p), r2 = r1 + r * 0.45 * b; line(g, x + Math.cos(an) * r1, y - 6 + Math.sin(an) * r1 * 0.7, x + Math.cos(an) * r2, y - 6 + Math.sin(an) * r2 * 0.7); }
      }
    },
    protegoRise(g, f, a, B) { // the player's Protego: a band of light with hex panels sweeps up over the dome
      const d = domeGeom(B), p = 1 - a, by = d.y - d.ry * easeOut(p), fade = Math.min(1, a * 2.5);
      g.beginPath(); g.ellipse(d.x, d.y, d.rx, d.ry, 0, Math.PI, TAU); g.closePath(); g.clip();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = fade * 0.8; g.drawImage(glowSprite('rgba(220,240,255,.9)'), d.x - d.rx * 1.1, by - 18, d.rx * 2.2, 36);
      g.strokeStyle = '#e8f6ff'; g.lineWidth = 1;
      for (let i = 0; i < 9; i++) { const hx = d.x - d.rx + (i + 0.5) * d.rx * 2 / 9; g.globalAlpha = fade * (0.4 + 0.4 * Math.sin(i * 1.7 + p * 9)); hexPath(g, hx, by + Math.sin(i * 2.3) * 5, 5.5); g.stroke(); }
    },
    patronusBurst(g, f, a) { // Expecto Patronum: silver bloom with slowly turning rays at the wand
      const p = 1 - a;
      g.globalCompositeOperation = 'lighter';
      glow(g, f.x, f.y, 34 * (0.6 + p * 0.8), 'rgba(225,242,255,.95)', a * flashK(0.5));
      g.globalAlpha = a * 0.7; g.strokeStyle = '#e6f5ff'; g.lineWidth = 1.6 * a + 0.3;
      for (let i = 0; i < 10; i++) { const an = f.rot + i * TAU / 10 + p * 0.6, r1 = 6 + p * 10, r2 = 22 + p * 38; line(g, f.x + Math.cos(an) * r1, f.y + Math.sin(an) * r1, f.x + Math.cos(an) * r2, f.y + Math.sin(an) * r2); }
    },
    ultColumn(g, f, a) { // the ultimate: a silver column, rings rising through it, a mist ring rolling out
      const p = 1 - a, k = Math.min(1, p / 0.12) * Math.min(1, a / 0.5), x = f.x, y = f.y;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = k * 0.85; g.drawImage(columnSprite('210,235,255'), x - 22, y - 170, 44, 172);
      g.globalAlpha = k * flashK(0.6); g.drawImage(columnSprite('255,255,255'), x - 6, y - 170, 12, 172);
      g.globalAlpha = k * 0.6; g.drawImage(glowSprite('rgba(200,230,255,.8)'), x - 60, y - 14, 120, 28);
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) { const q = (p * 1.6 + i / 3) % 1, rx = 16 * (1 - q * 0.5); g.globalAlpha = k * (1 - q); ringE(g, x, y - q * 150, rx, rx * 0.35); }
      const n = Q === 0 ? 6 : 10, rad = 14 + easeOut(p) * 80;
      for (let i = 0; i < n; i++) { const an = i / n * TAU + p; glow(g, x + Math.cos(an) * rad, y + Math.sin(an) * rad * 0.38, 16 + p * 10, 'rgba(200,225,255,.7)', a * 0.45); }
    },
    whiteout(g, f, a) { // v2.1 the brief full-screen flash of a big impact (weaker with the flash option off)
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * a * f.k * flashK(0.25);
      g.fillStyle = f.col || '#ffffff'; g.fillRect(-200, -120, CW + 400, CH + 240);
    },
    impact(g, f, a) { // v2.1 an impact flash: a hot core, a coloured bloom and a shock ring rolling out on the ground
      const p = 1 - a;
      g.globalCompositeOperation = 'lighter';
      glow(g, f.x, f.y, f.r * (0.6 + p * 0.9), f.col, a * 0.9);
      glow(g, f.x, f.y, f.r * 0.4 * (1 - p * 0.6), 'rgba(255,255,255,.95)', Math.max(0, 1 - p * 2.2));
      g.globalAlpha = a; g.strokeStyle = f.col; g.lineWidth = 1 + 4 * a; ringE(g, f.x, f.y + 6, f.r * (0.3 + p * 1.3), f.r * (0.3 + p * 1.3) * 0.42);
    },
    screenTint(g, f, a) { // a soft coloured glow on the screen edges for the big spells
      const p = 1 - a, k = (p < 0.15 ? p / 0.15 : Math.min(1, a / 0.85)) * f.k * flashK(0.35);
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = k;
      g.drawImage(vignetteSprite(f.rgb), -200, -120, CW + 400, CH + 240);
    },
    shieldForm(g, f, a) { // hex panels fly in and lock into the hero's bubble
      const c = f.e; if (!c) return;
      const cx = c.x, cy = c.y - 18, p = 1 - a, u = easeOut(Math.min(1, p / 0.7));
      g.globalCompositeOperation = 'lighter'; g.strokeStyle = '#d8eeff'; g.fillStyle = 'rgba(170,215,255,.25)'; g.lineWidth = 1.2;
      g.globalAlpha = Math.min(1, p * 4);
      for (let i = 0; i < 6; i++) { const an = i / 6 * TAU + 0.3, m = 1.9 - 0.9 * u; hexPath(g, cx + Math.cos(an) * 20 * m, cy + Math.sin(an) * 27 * m, 5 * (1.4 - 0.4 * u)); g.fill(); g.stroke(); }
      if (p > 0.6) { g.globalAlpha = 1 - (p - 0.6) / 0.4; g.strokeStyle = '#ffffff'; g.lineWidth = 3; ringE(g, cx, cy, 20, 27); }
    },
    shieldRipple(g, f, a) { // a hit on the bubble: a bright spot with rings spreading over the surface
      const c = f.e; if (!c) return;
      const cx = c.x, cy = c.y - 18, px = cx + Math.cos(f.ang) * 20, py = cy + Math.sin(f.ang) * 27, p = 1 - a;
      g.globalCompositeOperation = 'lighter';
      glow(g, px, py, 12 * (1 + p), 'rgba(200,230,255,.9)', a);
      g.globalAlpha = a; g.strokeStyle = '#e1f2ff'; g.lineWidth = 1.5 * a + 0.3; ringE(g, px, py, 3 + p * 12, (3 + p * 12) * 1.2);
      if (p > 0.25) { const q = (p - 0.25) / 0.75; ringE(g, px, py, 2 + q * 7, (2 + q * 7) * 1.2); }
      g.globalAlpha = a * 0.5; g.lineWidth = 2; ringE(g, cx, cy, 20, 27);
    },
    chain(g, f, a) { // Capitulatus: a jagged blue-white arc with a glow and a white core
      g.globalCompositeOperation = 'lighter'; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath(); g.moveTo(f.x, f.y);
      const n = 6;
      for (let i = 1; i < n; i++) { const q = i / n; g.lineTo(f.x + (f.x2 - f.x) * q + (Math.random() - 0.5) * 10, f.y + (f.y2 - f.y) * q + (Math.random() - 0.5) * 10); }
      g.lineTo(f.x2, f.y2);
      g.globalAlpha = a * 0.45; g.strokeStyle = '#7fb8ff'; g.lineWidth = 6; g.stroke();
      g.globalAlpha = a; g.strokeStyle = '#bfe0ff'; g.lineWidth = 2; g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = 0.8; g.stroke();
      glow(g, f.x2, f.y2, 12, 'rgba(160,210,255,.9)', a);
    },
  };
  if (A3) Object.assign(HERO_FX, A3.FX);

  // Protego Maxima: a shimmering dome with a hexagonal weave; spells hitting it make ripples.
  function drawDome(g, B, time) {
    const d = domeGeom(B), hit = B.castleFlash > 0, hpf = B.castleHpFrac == null ? 1 : B.castleHpFrac;
    g.save();
    g.beginPath(); g.ellipse(d.x, d.y, d.rx, d.ry, 0, Math.PI, TAU); g.closePath(); g.clip();
    g.globalCompositeOperation = 'lighter';
    const base = hit ? 'rgba(255,80,80,' : 'rgba(120,170,255,';
    g.fillStyle = base + (0.05 + hpf * 0.05) + ')'; g.fillRect(d.x - d.rx, d.y - d.ry, d.rx * 2, d.ry);
    const pro = B.protegoT > 0; // the player's Protego: a bright, fast shimmer over the whole dome
    if (pro) {
      g.fillStyle = `rgba(190,225,255,${(0.12 + Math.sin(time * 9) * 0.04).toFixed(3)})`; g.fillRect(d.x - d.rx, d.y - d.ry, d.rx * 2, d.ry);
      const band = d.y - d.ry + ((time * 140) % (d.ry * 1.3));
      g.drawImage(glowSprite('rgba(220,240,255,.9)'), d.x - d.rx, band - 14, d.rx * 2, 28);
    }
    const s = 9, hh = s * Math.sqrt(3);
    g.lineWidth = 0.8;
    for (let row = 0; row * hh * 0.5 < d.ry + hh; row++) for (let col = 0; col * s * 1.5 < d.rx * 2 + s * 2; col++) {
      const cx = d.x - d.rx + col * s * 1.5, cy = d.y - row * hh * 0.5 - (col % 2 ? hh * 0.25 : 0);
      const wave = Math.sin(time * 2 - (cx * 0.03 + cy * 0.05));
      if (wave < (pro ? 0.1 : 0.55)) continue;
      g.strokeStyle = pro ? `rgba(210,235,255,${((wave + 0.2) * 0.5).toFixed(3)})` : base + ((wave - 0.55) * 0.6 * (0.4 + hpf * 0.6)).toFixed(3) + ')';
      g.beginPath();
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.lineTo(cx + Math.cos(a) * s * 0.55, cy + Math.sin(a) * s * 0.55); }
      g.closePath(); g.stroke();
    }
    for (const r of B.ripples) {
      const a = r.t / r.max, rad = (1 - a) * 60 + 4;
      g.strokeStyle = r.color.replace('ALPHA', (a * 0.9).toFixed(2)); g.lineWidth = 2.5 * a + 0.5;
      g.beginPath(); g.ellipse(r.x, r.y, rad, rad * 0.8, 0, 0, TAU); g.stroke();
      glow(g, r.x, r.y, 26 * a + 6, r.color.replace('ALPHA', '0.8'), a);
    }
    g.restore();
    g.strokeStyle = B.protegoT > 0 ? 'rgba(230,245,255,.95)' : hit ? 'rgba(255,110,110,.7)' : `rgba(150,200,255,${(0.25 + Math.sin(time * 2) * 0.08 + hpf * 0.15).toFixed(3)})`; g.lineWidth = 2;
    g.beginPath(); g.ellipse(d.x, d.y, d.rx, d.ry, 0, Math.PI, TAU); g.stroke();
  }

  /* ================= Figures ================= */

  // Generic robed figure. o: s, robe, trim, skin, hair, hairStyle, beard, hat, hatColor, scarf, glasses, glow, weapon
  // pose (optional): { wind 0..1 anticipation, tier 1..4, spec 'a'|'b', house colours } — towers only
  function wizard(g, o, aim, cast, time, noArm, reload, pose) {
    const s = o.s || 1;
    g.save(); g.scale(s, s);
    const br = Math.sin(time * 2.2 + (o.ph || 0)) * 0.5;
    const facing = Math.cos(aim) >= 0 ? 1 : -1;
    const wind = pose ? pose.wind || 0 : 0, tier = pose ? pose.tier || 1 : 1;
    // Lean back while winding up, lunge forward right after the cast (follow-through)
    const lunge = cast > 0 ? Math.max(0, (cast - 0.18) / 0.12) : 0;
    if (wind || lunge) g.rotate(facing * (-0.08 * wind + 0.07 * lunge));
    if (tier >= 3) drawCape(g, pose, facing, br, time, o);
    if (pose && !pose.feet) { g.fillStyle = '#16110c'; ellipse(g, -2.6 + facing * 1.2, 1.4, 2.3, 1.05); ellipse(g, 3 + facing * 1.2, 1.4, 2.3, 1.05); } // boot tips under the hem
    if (!noArm) { // the off hand: reaches forward for balance in the wind-up, swings back on the release
      const ox = -2 * facing, oy = -14 + br, hx2 = ox + facing * (1.5 + 4.5 * wind - 3.5 * lunge), hy2 = oy + 8.5 - 3.5 * wind + lunge;
      g.strokeStyle = shade(o.robe, -0.18); g.lineWidth = 3.2; g.lineCap = 'round'; line(g, ox, oy, hx2, hy2);
      g.fillStyle = shade(o.skin, -0.1); circle(g, hx2, hy2, 1.5);
    }
    g.fillStyle = o.robe;
    g.beginPath(); g.moveTo(-5, -17 + br); g.quadraticCurveTo(-9, -6, -10, 0); g.quadraticCurveTo(0, 3, 10, 0); g.quadraticCurveTo(9, -6, 5, -17 + br); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.beginPath(); g.moveTo(1, -17 + br); g.quadraticCurveTo(7, -6, 10, 0); g.quadraticCurveTo(5, 2.4, 1, 1.5); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.08)';
    g.beginPath(); g.moveTo(-5, -17 + br); g.quadraticCurveTo(-9, -6, -10, 0); g.lineTo(-7, 0.5); g.quadraticCurveTo(-6, -8, -3, -17 + br); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 0.6; // robe folds swinging a little with the breath
    line(g, -2.6, -12 + br, -5.2 + br * 0.4, -0.6); line(g, 2.4, -11 + br, 4.6 - br * 0.4, -0.2); line(g, -0.4, -7 + br, -1, 1.2);
    g.strokeStyle = 'rgba(255,255,255,.1)'; line(g, -3.4, -12 + br, -6, -0.8);
    g.strokeStyle = o.hem || o.trim || shade(o.robe, 0.2); g.lineWidth = 1.1; g.beginPath(); g.moveTo(-9.6, -0.6); g.quadraticCurveTo(0, 2.6, 9.6, -0.6); g.stroke(); // hem band
    g.fillStyle = 'rgba(0,0,0,.18)'; ellipse(g, 0, -17.6 + br, 3.4, 1.2); // shadow under the chin
    if (o.trim) { g.strokeStyle = o.trim; g.lineWidth = 1.2; line(g, 0, -16 + br, 0, 1.5); }
    if (o.scarf) {
      const flap = Math.sin(time * 4 + (o.ph || 0)) * 1.2;
      g.fillStyle = o.scarf[0]; g.fillRect(-5, -18 + br, 10, 3);
      g.fillStyle = o.scarf[1]; g.fillRect(-3, -18 + br, 1.6, 3); g.fillRect(1, -18 + br, 1.6, 3);
      g.fillStyle = o.scarf[0];
      g.beginPath(); g.moveTo(2 * facing - 1, -15 + br); g.lineTo(2 * facing + 1.6, -15 + br); g.lineTo(2 * facing + 1.6 - flap, -8 + br); g.lineTo(2 * facing - 1 - flap, -8 + br); g.closePath(); g.fill();
      g.fillStyle = o.scarf[1]; g.fillRect(2 * facing - 1 - flap * 0.6, -11.5 + br, 2.6, 1.3);
    }
    const hy = -22 + br;
    if (o.hairStyle === 'long') { // long straight hair falling to the shoulders (drawn behind the head)
      g.fillStyle = o.hair; g.beginPath(); g.moveTo(-5.2, hy - 2); g.lineTo(-6, hy + 9 + Math.sin(time * 2) * 0.6); g.lineTo(6, hy + 9 + Math.sin(time * 2 + 1) * 0.6); g.lineTo(5.2, hy - 2); g.closePath(); g.fill();
    }
    if (o.hairStyle === 'wild') {
      g.fillStyle = o.hair;
      for (let i = 0; i <= 9; i++) { const a = Math.PI * 0.85 + i / 9 * Math.PI * 1.3; circle(g, Math.cos(a) * 5.2, hy - 0.5 + Math.sin(a) * 4.6, 2.9 + (i % 3) * 0.5); }
    }
    g.fillStyle = o.skin; circle(g, 0, hy, 4.5);
    g.fillStyle = 'rgba(0,0,0,.12)'; g.beginPath(); g.arc(0, hy, 4.5, -Math.PI / 2, Math.PI / 2); g.fill();
    g.fillStyle = shade(o.skin, -0.08); circle(g, -3.6 * facing, hy + 0.6, 1.1); // the ear
    g.strokeStyle = 'rgba(255,240,215,.3)'; g.lineWidth = 0.7; g.beginPath(); g.arc(0, hy, 4.1, Math.PI * 1.08, Math.PI * 1.45); g.stroke(); // rim light from the moon
    g.fillStyle = 'rgba(225,120,110,.2)'; circle(g, 2.3 * facing, hy + 1.5, 1.1); // cheek
    if (!o.beard) { g.fillStyle = shade(o.skin, -0.38); g.fillRect(facing > 0 ? 0.9 : -2.3, hy + 2.4, 1.4, 0.45); } // mouth
    if (o.beard) {
      const wild = o.hairStyle === 'wild', top = wild ? hy + 1.2 : hy;
      g.fillStyle = o.beard; g.beginPath(); g.moveTo(-4.8, top - 1); g.quadraticCurveTo(-5, top + (wild ? 9 : 8), 0, top + (wild ? 11 : 9));
      g.quadraticCurveTo(5, top + (wild ? 9 : 8), 4.8, top - 1); g.quadraticCurveTo(0, top + 2.5, -4.8, top - 1); g.fill();
      if (wild) { g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 0.5; for (let i = -2; i <= 2; i++) line(g, i * 1.4, top + 3, i * 1.6, top + 9); }
    }
    g.fillStyle = o.hair;
    if (o.hairStyle === 'short') { g.beginPath(); g.arc(0, hy - 0.8, 4.8, Math.PI * 1.05, TAU * 0.99); g.fill(); }
    else if (o.hairStyle === 'bun') { g.beginPath(); g.arc(0, hy - 0.8, 4.8, Math.PI, TAU); g.fill(); circle(g, -2 * facing, hy - 5, 2.4); }
    else if (o.hairStyle === 'white') { g.beginPath(); g.arc(0, hy - 0.5, 4.9, Math.PI * 0.9, TAU * 1.02); g.fill(); }
    else if (o.hairStyle === 'long') { g.beginPath(); g.arc(0, hy - 0.8, 5, Math.PI * 1.02, TAU * 0.99); g.fill(); }
    else if (o.hairStyle === 'redbun') { g.beginPath(); g.arc(0, hy - 0.8, 4.9, Math.PI, TAU); g.fill(); circle(g, 0, hy - 5.2, 2.6); }
    else if (o.hairStyle === 'red') { g.beginPath(); g.arc(0, hy - 0.8, 5, Math.PI * 1.0, TAU); g.fill(); g.fillRect(-5, hy - 1, 2, 4); g.fillRect(3, hy - 1, 2, 4); }
    else if (o.hairStyle === 'messy') { // v2.1 the hero: an untidy dark mop with tufts sticking up and a fringe over the brow
      g.beginPath(); g.arc(0, hy - 0.8, 5, Math.PI * 1.02, TAU * 0.99); g.fill();
      for (let i = 0; i < 4; i++) { const bx = -4 + i * 2.6; poly(g, [[bx - 1.3, hy - 4], [bx + 0.3 + Math.sin(time * 2 + i) * 0.3, hy - 7.2 + (i % 2) * 0.8], [bx + 1.5, hy - 4.2]]); }
      poly(g, [[facing * 0.5 - 2.5, hy - 3.6], [facing * 3.6, hy - 1.6], [facing * 1.2, hy - 4.4]]);
      g.fillRect(-5 * facing - (facing > 0 ? 0 : 1.6), hy - 1.5, 1.6, 3);
    }
    if (o.hairStyle && o.hairStyle !== 'wild' && !o.hat) { g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 0.8; g.beginPath(); g.arc(0, hy - 0.8, 3.7, Math.PI * 1.18, Math.PI * 1.5); g.stroke(); } // sheen on the hair
    // Eyes with an occasional blink
    const blink = Math.sin(time * 0.9 + (o.ph || 0) * 3) > 0.985;
    const ey = o.hairStyle === 'wild' ? hy - 1 : hy + 0.3;
    g.fillStyle = '#1a1a1a';
    if (blink) { g.fillRect(1.5 * facing - 0.5, ey - 0.1, 1.4, 0.4); g.fillRect(-0.7 * facing - 0.7, ey - 0.1, 1.4, 0.4); }
    else { circle(g, 1.5 * facing + 0.2, ey, 0.75); circle(g, -0.7 * facing, ey, 0.75); }
    if (o.hairStyle === 'wild') { g.fillStyle = shade(o.skin, -0.12); circle(g, 1.2 * facing, hy + 1, 1.2); } // nose above the beard
    if (o.glasses) { g.strokeStyle = '#222'; g.lineWidth = 0.6; g.strokeRect(1.5 * facing - 1.1, hy - 0.8, 2.2, 2); g.strokeRect(-0.7 * facing - 1.1, hy - 0.8, 2.2, 2); }
    if (o.earrings) { g.fillStyle = o.earrings; circle(g, -4.6, hy + 2.6, 1); circle(g, 4.6, hy + 2.6, 1); g.fillStyle = '#4c8a2c'; g.fillRect(-5, hy + 1, 0.8, 1); g.fillRect(4.2, hy + 1, 0.8, 1); }
    if (o.earring) { g.fillStyle = '#e8c46a'; circle(g, -4.4 * facing, hy + 1.8, 0.8); }
    if (o.hat === 'pillbox') {
      g.fillStyle = o.hatColor; g.fillRect(-4.2, hy - 7.2, 8.4, 4.2);
      g.fillStyle = 'rgba(255,215,120,.6)'; for (let i = 0; i < 4; i++) g.fillRect(-3.6 + i * 2.2, hy - 6, 1.2, 1.2);
    } else if (o.hat === 'point') {
      g.fillStyle = o.hatColor; ellipse(g, 0, hy - 3, 8, 2.2);
      g.beginPath(); g.moveTo(-4.5, hy - 3.5); g.quadraticCurveTo(-1, hy - 10, -3 * facing + Math.sin(time * 1.5) * 0.6, hy - 16); g.quadraticCurveTo(2, hy - 9, 4.5, hy - 3.5); g.closePath(); g.fill();
    } else if (o.hat === 'patch') {
      g.fillStyle = o.hatColor; ellipse(g, 0, hy - 3, 7.5, 2.4);
      g.beginPath(); g.moveTo(-4.5, hy - 3); g.lineTo(-3.5, hy - 9); g.lineTo(3.5, hy - 9.5); g.lineTo(4.5, hy - 3); g.closePath(); g.fill();
      g.fillStyle = shade(o.hatColor, 0.25); g.fillRect(-1, hy - 8, 3, 3);
    }
    if (tier >= 2) drawRobeGear(g, pose, facing, br, time, o);
    if (!noArm) {
      // Wind-up: the wand arm is drawn back and up; cast: thrust out past the aim line, then settles
      const ext = cast > 0 ? 11 + 2.5 * lunge : 9 - 2 * wind, sx = 2 * facing, sy = -14 + br;
      const aa = wind && o.weapon !== 'crossbow' ? aim - facing * 1.6 * wind : aim;
      const hx = sx + Math.cos(aa) * ext, hyy = sy + Math.sin(aa) * ext * 0.8 - 2 * wind;
      g.strokeStyle = shade(o.robe, 0.08); g.lineWidth = 3.6; g.lineCap = 'round'; line(g, sx, sy, hx, hyy);
      g.fillStyle = o.skin; circle(g, hx, hyy, 1.7);
      if (o.weapon === 'sword') {
        // Gryffindor's sword: silver blade, ruby-studded hilt; raised behind the head in the wind-up, swings through when attacking
        const swing = cast > 0 ? Math.sin(cast / 0.3 * Math.PI) * 1.9 - 0.9 : -1.2 * wind;
        g.save(); g.translate(hx, hyy); g.rotate(aim - 0.9 + swing * facing);
        if (tier >= 4 || wind > 0.5) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 10, 0, 9, 'rgba(255,90,60,.8)', 0.25 + wind * 0.5 + (cast > 0 ? 0.4 : 0)); g.restore(); }
        g.strokeStyle = '#d8dde4'; g.lineWidth = 1.8; line(g, 2, 0, 16, 0);
        g.strokeStyle = '#fff'; g.lineWidth = 0.5; line(g, 3, -0.4, 15, -0.4);
        g.strokeStyle = '#c9a54a'; g.lineWidth = 2; line(g, 2, -2.6, 2, 2.6);
        g.fillStyle = '#c0142a'; circle(g, 0.5, 0, 1.1);
        g.restore();
      } else if (o.weapon === 'crossbow') {
        g.save(); g.translate(hx, hyy); g.rotate(aim);
        g.strokeStyle = '#4a3020'; g.lineWidth = 2.4; line(g, -4, 0, 10, 0);
        g.strokeStyle = '#2a2a2a'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(8, -6); g.quadraticCurveTo(12, 0, 8, 6); g.stroke();
        const pull = reload == null ? 1 : reload; // 0 = just fired, 1 = fully drawn
        const sx2 = 8 - pull * 6;
        g.strokeStyle = '#ddd'; g.lineWidth = 0.5; line(g, 8, -6, sx2, 0); line(g, 8, 6, sx2, 0);
        if (pull > 0.95) { g.strokeStyle = '#6a4a2a'; g.lineWidth = 1.2; line(g, sx2, 0, 12, 0); }
        g.restore();
      } else {
        const tx = hx + Math.cos(aa) * 8, ty = hyy + Math.sin(aa) * 8 * 0.8;
        if (o.wand && A3) A3.drawWand(g, o.wand, hx, hyy, tx, ty, time); else { g.strokeStyle = '#3b2615'; g.lineWidth = 1.3; line(g, hx, hyy, tx, ty); }
        if (cast > 0 && o.glow) { glow(g, tx, ty, 10 + 3 * lunge, o.glow, Math.min(1, cast * 4)); g.fillStyle = '#fff'; circle(g, tx, ty, 1.5); }
        else if (wind > 0 && o.glow) { // gathering power at the wand tip
          glow(g, tx, ty, 4 + wind * 9, o.glow, 0.4 + wind * 0.6);
          g.strokeStyle = o.glow; g.lineWidth = 0.7; g.globalAlpha = wind;
          for (let i = 0; i < 3; i++) { const an = time * 9 + i * 2.1, rr = 7 * (1 - wind) + 2; line(g, tx + Math.cos(an) * rr, ty + Math.sin(an) * rr, tx + Math.cos(an) * (rr - 2), ty + Math.sin(an) * (rr - 2)); }
          g.globalAlpha = 1;
        } else if (o.glow) { glow(g, tx, ty, 3.5 + (tier >= 4 ? 1.5 : 0), o.glow, 0.35 + Math.sin(time * 3 + (o.ph || 0)) * 0.15 + (tier >= 4 ? 0.2 : 0)); }
      }
    }
    g.restore();
  }

  // Level 3+: a cape behind the robe — spec A in the house colour with a gold hem, spec B midnight blue with silver.
  // Level 4: longer, fuller and with the house emblem.
  function drawCape(g, pose, facing, br, time, o) {
    const b = pose.spec === 'b', c1 = b ? '#1f2c55' : (pose.house ? pose.house[0] : '#7a1f1f'), hem = b ? '#c8dcff' : '#e8c46a';
    const L = pose.tier >= 4 ? 3.5 : 1, w = pose.tier >= 4 ? 2 : 0;
    const wv = Math.sin(time * 2.6 + (o.ph || 0)) * 1.3, wv2 = Math.sin(time * 2.6 + (o.ph || 0) + 1.1) * 1.6;
    const bx = -facing * 2.5;
    g.fillStyle = c1;
    g.beginPath(); g.moveTo(-5.6, -17.5 + br);
    g.quadraticCurveTo(-10 - w + bx, -9, -11.5 - w + bx + wv2, 1 + L);
    g.lineTo(-4 + bx + wv, 2.2 + L); g.lineTo(3 + bx + wv2 * 0.6, 1.6 + L); g.lineTo(10 + w + bx + wv * 0.7, 1 + L);
    g.quadraticCurveTo(9.5 + w + bx, -9, 5.6, -17.5 + br); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.moveTo(0, -17 + br); g.quadraticCurveTo(6 + bx, -8, 10 + w + bx + wv * 0.7, 1 + L); g.lineTo(3 + bx + wv2 * 0.6, 1.6 + L); g.closePath(); g.fill();
    g.strokeStyle = hem; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-11.5 - w + bx + wv2, 1 + L); g.lineTo(-4 + bx + wv, 2.2 + L); g.lineTo(3 + bx + wv2 * 0.6, 1.6 + L); g.lineTo(10 + w + bx + wv * 0.7, 1 + L); g.stroke();
    if (pose.tier >= 4 && pose.house) { g.fillStyle = pose.house[2]; circle(g, -1 + bx + wv * 0.5, -5 + L * 0.5, 2.2); g.strokeStyle = hem; g.lineWidth = 0.5; g.beginPath(); g.arc(-1 + bx + wv * 0.5, -5 + L * 0.5, 2.2, 0, TAU); g.stroke(); }
  }
  // Level 2+: belt and house pin; level 4: shoulder guards and a clasp
  function drawRobeGear(g, pose, facing, br, time, o) {
    const pal = pose.house || HOUSE_PAL.gr, metal = pose.spec === 'b' ? '#c8d4e0' : '#d8b050';
    g.fillStyle = 'rgba(30,20,12,.85)'; g.fillRect(-7.6, -8.2, 15.2, 1.6);
    g.fillStyle = pose.tier >= 3 ? metal : pal[1]; g.fillRect(-1, -8.6, 2, 2.4);
    if (pose.tier >= 3) { g.fillStyle = pal[0]; circle(g, -2.6 * facing, -13.5 + br, 1.3); g.fillStyle = metal; circle(g, -2.6 * facing, -13.5 + br, 0.55); }
    if (pose.tier >= 4) {
      for (const sd of [-1, 1]) {
        g.fillStyle = metal; ellipse(g, sd * 5, -16.4 + br, 3, 1.8, sd * 0.3);
        g.fillStyle = 'rgba(255,255,255,.35)'; ellipse(g, sd * 5 - 0.8, -17 + br, 1.4, 0.6, sd * 0.3);
      }
      g.fillStyle = pal[2]; circle(g, 0, -17 + br, 1);
    }
  }
  // Idle personalities: arm poses and props while no enemy is near
  const IDLE_ARM = {
    luna: () => Math.PI / 2 + 0.5,           // holds The Quibbler (upside down) at her chest
    molly: time => 0.9 + Math.sin(time * 9) * 0.15, // knitting
    neville: time => -0.3 + Math.sin(time * 0.8) * 0.1,
    bimba: () => 0.6,                        // watering can over the mandrake pot
    diak: time => -1.2 + Math.sin(time * 6) * 0.9, // twirls the wand
    kingsley: time => Math.sin(time * 0.5) > 0 ? 0.2 : Math.PI - 0.2,
  };
  function idleProp(g, t, f, time) {
    const s = f.s || 1;
    g.save(); g.scale(s, s);
    if (t.k === 'luna') { // The Quibbler, upside down, with a tiny title strip
      g.fillStyle = '#e8e0c8'; g.fillRect(-3, -15, 7, 8.5); g.fillStyle = '#c03030'; g.fillRect(-3, -8.5, 7, 1.6); g.fillStyle = '#555'; for (let i = 0; i < 3; i++) g.fillRect(-2, -13.5 + i * 1.6, 5, 0.6);
    } else if (t.k === 'molly') { // knitting needles and a ball of wool
      const k = Math.sin(time * 9);
      g.strokeStyle = '#c8c0a8'; g.lineWidth = 0.6; line(g, -3, -12, 3 + k, -9); line(g, -2, -9 + k * 0.4, 4, -12);
      g.fillStyle = '#7a3a8a'; circle(g, 0, -9.5, 1.6); g.fillStyle = '#9a4aa8'; circle(g, 7, -1, 2.2);
    } else if (t.k === 'neville') { // the Remembrall: the smoke inside turns red now and then
      const red = Math.sin(time * 0.7) > 0.3;
      g.fillStyle = red ? '#e03030' : '#d8e4f0'; circle(g, 4, -12, 1.8); g.fillStyle = 'rgba(255,255,255,.6)'; circle(g, 3.4, -12.6, 0.6);
    } else if (t.k === 'bimba') { // watering can
      g.fillStyle = '#7a8a8a'; g.fillRect(6, -12, 5, 4); g.strokeStyle = '#7a8a8a'; g.lineWidth = 0.8; line(g, 11, -11, 14, -13);
      g.fillStyle = 'rgba(140,200,255,.8)'; for (let i = 0; i < 3; i++) circle(g, 14 + i * 0.3, -11 + ((time * 30 + i * 4) % 10), 0.5);
    } else if (t.k === 'diak') { // wand twirl sparkles
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = '#ffb0a0';
      for (let i = 0; i < 3; i++) { const a = time * 6 + i * 2.1; star(g, 6 + Math.cos(a) * 4, -24 + Math.sin(a) * 3, 1, a); }
      g.restore();
    } else if (t.k === 'hagrid' && Math.sin(time * 0.6) > 0.55) { // a tankard
      g.fillStyle = '#8a6a3a'; g.fillRect(-9, -26, 4, 5); g.fillStyle = '#f0e8d0'; g.fillRect(-9, -26.5, 4, 1.2);
    }
    g.restore();
  }

  const FIG = {
    grop:       { custom:'giant' },
    aberforth:  { s:1, robe:'#2e2a26', trim:'#5a4a3a', skin:'#efcfae', hair:'#bdbdb4', hairStyle:'white', beard:'#bdbdb4', glow:'#e8f6ff', goat:true },
    diak:       { s:1, robe:'#1c1b24', trim:'#7a1f1f', skin:'#f0c9a0', hair:'#5a3a1e', hairStyle:'short', scarf:['#8e1b1b', '#d9a520'], glow:'#ff4a3a' },
    flitwick:   { s:0.72, oy:-10, books:true, robe:'#27407a', trim:'#c9a54a', skin:'#efc8a0', hair:'#e8e8e8', hairStyle:'white', beard:'#e8e8e8', glow:'#8fd0ff' },
    hagrid:     { s:1.45, robe:'#5a3d22', skin:'#e2b48c', hair:'#1b1410', hairStyle:'wild', beard:'#1b1410', weapon:'crossbow', dog:true },
    bimba:      { s:1, robe:'#56662b', skin:'#f0c9a0', hair:'#8a8a80', hairStyle:'short', hat:'patch', hatColor:'#6b5434', glow:'#c8e060', pot:true },
    patronus:   { s:1, robe:'#1c1b24', trim:'#7a1f1f', skin:'#f0c9a0', hair:'#14110f', hairStyle:'short', glasses:true, scarf:['#8e1b1b', '#d9a520'], glow:'#e8f6ff', stag:true },
    weasley:    { s:0.85, robe:'#6b1f2a', skin:'#f3cfa8', hair:'#d2541c', hairStyle:'red', twins:true },
    neville:    { s:1.02, robe:'#1c1b24', trim:'#7a1f1f', skin:'#f2cda6', hair:'#6a4a2a', hairStyle:'short', scarf:['#8e1b1b', '#d9a520'], weapon:'sword' },
    luna:       { s:0.95, robe:'#22305a', trim:'#b08d57', skin:'#f4dcc4', hair:'#ecdca0', hairStyle:'long', scarf:['#23468f', '#b08d57'], earrings:'#e07a2a', glow:'#e8f6ff', hare:true },
    kingsley:   { s:1.15, robe:'#3a2a6a', trim:'#c9a54a', skin:'#6b4630', hair:'#6b4630', hairStyle:'bald', hat:'pillbox', hatColor:'#4a2a7a', earring:true, glow:'#c49aff' },
    molly:      { s:0.95, wide:1.18, robe:'#7a4a3a', trim:'#e8d8b0', skin:'#f2cda6', hair:'#c8501c', hairStyle:'redbun', glow:'#ff8a50', apron:true },
    csikocsor:  { custom:'hippogriff' },
    kentaur:    { custom:'centaur' },
    manok:      { custom:'elves' },
    mcgalagony: { s:1.05, robe:'#1f5a3a', trim:'#0f3320', skin:'#efd0b0', hair:'#3a3a3a', hairStyle:'bun', hat:'point', hatColor:'#173f2a', glasses:true, glow:'#a6ffb0' },
  };

  // World position of a tower's wand tip (projectiles start there).
  function tip(t) {
    if (A3 && A3.has(t.k)) return A3.tip(t, liftOf(t));
    const f = FIG[t.k] || FIG.diak, s = f.s || 1, a = t.aim || 0, L = liftOf(t);
    if (f.twins) return { x:t.x + Math.cos(a) * 12 * FS, y:t.y + 8 + L - 9 * FS + Math.sin(a) * 8 };
    if (f.custom === 'centaur') return { x:t.x + Math.cos(a) * 14 * FS, y:t.y + 8 + L - 22 * FS + Math.sin(a) * 8 };
    if (f.custom === 'elves') return { x:t.x + Math.cos(a) * 8, y:t.y - 2 + L };
    if (f.custom === 'giant') return { x:t.x + Math.cos(a) * 14 * FS, y:t.y + 8 + L - 22 * FS + Math.sin(a) * 6 };
    const facing = Math.cos(a) >= 0 ? 1 : -1;
    const ext = 11 + 8;
    return { x:t.x + (2 * facing + Math.cos(a) * ext) * s * FS, y:t.y + 8 + L + ((f.oy || 0) + (-14 + Math.sin(a) * ext * 0.8) * s) * FS };
  }

  /* ----- Tower tiers: 1 stone disc, 2 stepped pedestal, 3 pavilion with pillars, banners and braziers,
   * 4 ("mester") a crenellated tower drum with tall house banners, torches, glowing runes and ability sigils.
   * The static stonework is one cached sprite per (level, spec, house, colour); flames, banners and runes are live. ----- */
  const HOUSE_OF = { diak:'gr', patronus:'gr', flitwick:'ra', bimba:'hu', weasley:'gr', hagrid:'gr', neville:'gr', luna:'ra', mcgalagony:'gr',
    molly:'gr', kingsley:'or', aberforth:'hh', grop:'fo', csikocsor:'fo', kentaur:'fo', manok:'ki' };
  // [field, trim, emblem] — Order of the Phoenix, the Hog's Head, the Forbidden Forest, the Hogwarts kitchens
  const HOUSE_PAL = { gr:['#8e1b1b', '#d9a520', '#e8c46a'], ra:['#1e3a7a', '#b08d57', '#c9d4e8'], hu:['#c8961a', '#1a1a1a', '#2a2a2a'],
    or:['#9a2a14', '#f0c040', '#ffb040'], hh:['#3a4a5a', '#a8a8a0', '#c8c8c0'], fo:['#244424', '#c8b070', '#d8e8c0'], ki:['#d8d0c0', '#8a6a3a', '#8e1b1b'] };
  if (A3) { Object.assign(HOUSE_OF, A3.HOUSE_OF); Object.assign(HOUSE_PAL, A3.HOUSE_PAL); }
  const SPEC_COL = { a:'#e8c46a', b:'#a8d8ff' };
  // Top surface (where the figure stands) per level: y offset of the ellipse centre, radii, lift of the figure
  const TOP = [null, { y:9, rx:18, ry:8, lift:0 }, { y:8, rx:18, ry:7.5, lift:-2 }, { y:6, rx:21, ry:9, lift:-4 }, { y:-1, rx:22, ry:9, lift:-8 }];
  const liftOf = t => (TOP[Math.min(4, t.lvl || 1)] || TOP[1]).lift;
  const PLAT_W = 100, PLAT_H = 120, PLAT_OX = 50, PLAT_OY = 76;
  const RUNE_ANG = [0.12, 0.42, Math.PI - 0.42, Math.PI - 0.12];
  const platCache = new Map();
  function stoneBand(g, rx, ry, y0, y1, c1, c2) { // front face of a round stone tier between y0 (top) and y1 (bottom)
    g.fillStyle = c1;
    g.beginPath(); g.ellipse(0, y1, rx, ry, 0, 0, Math.PI); g.lineTo(-rx, y0); g.ellipse(0, y0, rx, ry, 0, Math.PI, 0, true); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.22)'; // shading on the right side
    g.beginPath(); g.ellipse(0, y1, rx, ry, 0, 0, Math.PI * 0.42); g.lineTo(rx * Math.cos(Math.PI * 0.42), y0 + ry * Math.sin(Math.PI * 0.42)); g.ellipse(0, y0, rx, ry, 0, Math.PI * 0.42, 0, true); g.closePath(); g.fill();
    g.strokeStyle = c2; g.lineWidth = 0.7;
    const rows = Math.max(1, Math.round((y1 - y0) / 4));
    for (let r = 1; r < rows; r++) { const yy = y0 + (y1 - y0) * r / rows; g.beginPath(); g.ellipse(0, yy, rx, ry, 0, 0.05, Math.PI - 0.05); g.stroke(); }
    for (let r = 0; r < rows; r++) for (let i = 0; i < 7; i++) {
      const a = 0.25 + (i + (r % 2) * 0.5) / 7 * (Math.PI - 0.5), xx = Math.cos(a) * rx, yy = y0 + (y1 - y0) * r / rows + Math.sin(a) * ry;
      line(g, xx, yy, xx, yy + (y1 - y0) / rows);
    }
  }
  function pillar(g, x, y0, y1, w) {
    g.fillStyle = '#7a756a'; g.fillRect(x - w / 2, y1, w, y0 - y1);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x - w / 2, y1, w * 0.35, y0 - y1);
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x + w * 0.15, y1, w * 0.35, y0 - y1);
    g.fillStyle = '#8e887c'; g.fillRect(x - w / 2 - 1.2, y1 - 2, w + 2.4, 2.6); g.fillRect(x - w / 2 - 1, y0 - 1.5, w + 2, 2);
  }
  function platformSprite(t) {
    const lvl = Math.min(4, t.lvl || 1), house = HOUSE_OF[t.k] || 'gr', spec = t.spec || '';
    const key = lvl + '|' + spec + '|' + house + '|' + (t.def && t.def.color);
    let c = platCache.get(key);
    if (c) return c;
    c = document.createElement('canvas'); c.width = PLAT_W; c.height = PLAT_H;
    const g = c.getContext('2d');
    g.translate(PLAT_OX, PLAT_OY);
    const pal = HOUSE_PAL[house], sc = SPEC_COL[spec] || '#e8c46a', col = (t.def && t.def.color) || '#888';
    if (lvl === 1) {
      shadow(g, 2, 13, 20, 7);
      g.fillStyle = '#4c4840'; ellipse(g, 0, 11, 18, 8);
      g.fillStyle = '#6e695e'; ellipse(g, 0, 9, 18, 8);
      g.fillStyle = '#857f72'; ellipse(g, 0, 8, 15, 6);
      g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 1;
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; line(g, Math.cos(a) * 15, 8 + Math.sin(a) * 6, Math.cos(a) * 18, 9.5 + Math.sin(a) * 8); }
      g.fillStyle = 'rgba(60,90,40,.5)'; for (let i = 0; i < 5; i++) { const a = 0.4 + i * 0.5; ellipse(g, Math.cos(a) * 17, 10 + Math.sin(a) * 7, 2.2, 1); } // moss
    } else if (lvl === 2) {
      shadow(g, 2, 15, 25, 8);
      stoneBand(g, 22, 9, 11, 14, '#5a564c', 'rgba(0,0,0,.25)');
      g.fillStyle = '#6e695e'; ellipse(g, 0, 11, 22, 9);
      stoneBand(g, 18, 7.5, 8, 11, '#4c4840', 'rgba(0,0,0,.25)');
      g.fillStyle = '#878174'; ellipse(g, 0, 8, 18, 7.5);
      g.fillStyle = '#958f82'; ellipse(g, 0, 7.6, 14, 5.6);
      g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.ellipse(0, 8, 18, 7.5, 0, 0.12, Math.PI - 0.12); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 0.8; g.beginPath(); g.ellipse(0, 11, 22, 9, 0, Math.PI + 0.2, TAU - 0.2); g.stroke();
    } else if (lvl === 3) {
      shadow(g, 2, 16, 27, 9);
      // back pillars and the lintel (behind the figure)
      pillar(g, -18, 4, -33, 5); pillar(g, 18, 4, -33, 5);
      g.fillStyle = '#857f72'; g.fillRect(-23, -38, 46, 5);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(-23, -34, 46, 1.4);
      g.fillStyle = '#9a9488'; poly(g, [[-16, -38], [16, -38], [0, -45]]); // small pediment
      g.fillStyle = sc; circle(g, 0, -40.5, 1.8);
      // plinth
      stoneBand(g, 21, 9, 6, 13, '#5e594f', 'rgba(0,0,0,.28)');
      g.fillStyle = '#8a8478'; ellipse(g, 0, 6, 21, 9);
      g.fillStyle = shade(col, -0.35); ellipse(g, 0, 6, 14.5, 6); // mosaic inlay in the ally's colour
      g.strokeStyle = sc; g.lineWidth = 1.3; g.beginPath(); g.ellipse(0, 6, 14.5, 6, 0, 0, TAU); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 0.6;
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; line(g, Math.cos(a) * 5, 6 + Math.sin(a) * 2, Math.cos(a) * 14, 6 + Math.sin(a) * 5.8); }
      // front step
      g.fillStyle = '#6a655a'; ellipse(g, 0, 15, 11, 3.6); g.fillStyle = '#7e786c'; ellipse(g, 0, 14.2, 10, 3);
      // braziers on tripods
      for (const sx of [-21, 21]) {
        g.strokeStyle = '#3a2e22'; g.lineWidth = 1.2; line(g, sx - 3, 15, sx, 8); line(g, sx + 3, 15, sx, 8); line(g, sx, 16, sx, 8);
        g.fillStyle = '#4a3c2c'; g.beginPath(); g.ellipse(sx, 7, 4.4, 1.8, 0, 0, Math.PI); g.lineTo(sx - 4.4, 7); g.fill();
        g.fillStyle = '#2a1a10'; ellipse(g, sx, 6.6, 3.8, 1.3);
      }
    } else {
      shadow(g, 2, 19, 31, 11);
      // a wide stepped plinth under the drum
      stoneBand(g, 27, 11, 13, 17, '#4e4a42', 'rgba(0,0,0,.3)');
      g.fillStyle = '#6a655a'; ellipse(g, 0, 13, 27, 11);
      g.fillStyle = 'rgba(255,255,255,.08)'; ellipse(g, -4, 12, 18, 6);
      // banner poles (banners themselves are live)
      for (const sx of [-19, 19]) {
        g.fillStyle = '#3a2a1a'; g.fillRect(sx - 1, -58, 2, 56);
        g.fillStyle = sc; circle(g, sx, -59, 2);
      }
      // back merlons along the rim
      for (let i = 0; i < 7; i++) {
        const a = Math.PI + 0.25 + i / 6 * (Math.PI - 0.5), mx = Math.cos(a) * 21, my = -1 + Math.sin(a) * 8.6;
        g.fillStyle = '#6a655a'; g.fillRect(mx - 3, my - 6, 6, 6); g.fillStyle = '#8a8478'; g.fillRect(mx - 3, my - 7, 6, 1.6);
      }
      stoneBand(g, 22, 9, -1, 13, '#5c574d', 'rgba(0,0,0,.3)');
      // arched door
      g.fillStyle = '#1a120c'; g.beginPath(); g.moveTo(-4.2, 15.5); g.lineTo(-4.2, 9); g.arc(0, 9, 4.2, Math.PI, 0); g.lineTo(4.2, 15.5); g.closePath(); g.fill();
      g.strokeStyle = sc; g.lineWidth = 1.1; g.beginPath(); g.moveTo(-4.8, 15.8); g.lineTo(-4.8, 9); g.arc(0, 9, 4.8, Math.PI, 0); g.lineTo(4.8, 15.8); g.stroke();
      g.fillStyle = '#5a3a20'; g.fillRect(-3.4, 9, 6.8, 6.4); g.strokeStyle = '#2a1a10'; g.lineWidth = 0.5; line(g, 0, 7, 0, 15.4); line(g, -3.4, 12, 3.4, 12);
      // floor of the top and its rune circle
      g.fillStyle = '#8e887c'; ellipse(g, 0, -1, 22, 9);
      g.fillStyle = shade(col, -0.4); ellipse(g, 0, -1, 15, 6.2);
      g.strokeStyle = sc; g.lineWidth = 1.2; g.beginPath(); g.ellipse(0, -1, 15, 6.2, 0, 0, TAU); g.stroke();
      g.beginPath(); g.ellipse(0, -1, 18.5, 7.6, 0, 0, TAU); g.lineWidth = 0.6; g.stroke();
      // torch brackets on both sides
      for (const sx of [-22.5, 22.5]) { g.fillStyle = '#3a2e22'; g.fillRect(sx - 1, 1, 2, 6); g.fillStyle = '#4a3c2c'; g.fillRect(sx - 2.2, 0, 4.4, 1.8); }
      // rune slots (lit live)
      g.fillStyle = 'rgba(0,0,0,.35)';
      for (const an of RUNE_ANG) circle(g, Math.cos(an) * 20.5, 7 + Math.sin(an) * 9, 1.5);
    }
    platCache.set(key, c);
    return c;
  }
  // Rune slot positions on the level-4 drum (the four outside the door)
  const RUNE_SLOTS = [];
  for (const an of RUNE_ANG) RUNE_SLOTS.push([Math.cos(an) * 20.5, 7 + Math.sin(an) * 9]);
  function brazierFlame(g, x, y, time, ph, k) {
    const f = Math.sin(time * 13 + ph) * 0.8 + Math.sin(time * 7 + ph * 2) * 0.6;
    glow(g, x, y - 3, 11 * k, 'rgba(255,170,60,.85)', 0.55);
    g.fillStyle = '#ff8a20'; g.beginPath(); g.moveTo(x - 3 * k, y); g.quadraticCurveTo(x - 2.5 * k, y - 5 * k, x + f * 0.6, y - (8 + f) * k); g.quadraticCurveTo(x + 2.5 * k, y - 5 * k, x + 3 * k, y); g.closePath(); g.fill();
  }
  function houseBanner(g, x, y, len, w, pal, sc, time, ph, flip) {
    const wv = Math.sin(time * 2.4 + ph), wv2 = Math.sin(time * 2.4 + ph + 1.3);
    g.fillStyle = pal[0];
    g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y);
    g.quadraticCurveTo(x + w / 2 + wv * 1.2, y + len * 0.5, x + w / 2 + wv2 * 1.8, y + len);
    g.lineTo(x + wv2 * 1.8, y + len - 4); g.lineTo(x - w / 2 + wv2 * 1.8, y + len);
    g.quadraticCurveTo(x - w / 2 + wv * 1.2, y + len * 0.5, x - w / 2, y); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x + (flip ? -w / 2 : w / 2 - 1.6), y, 1.6, len * 0.8);
    g.fillStyle = pal[1]; g.fillRect(x - w / 2, y + 1.5, w, 1.6); g.fillRect(x - w / 2, y + len * 0.72 + wv2 * 0.5, w, 1.2);
    g.fillStyle = pal[2]; circle(g, x + wv * 0.6, y + len * 0.42, w * 0.26); // emblem
    g.fillStyle = sc; g.fillRect(x - w / 2 - 0.6, y - 1.2, w + 1.2, 1.6); // rod
  }
  // Animated parts of the platform drawn behind the figure
  function platformBack(g, t, time, x, y) {
    const lvl = Math.min(4, t.lvl || 1);
    if (lvl < 3) return;
    const pal = HOUSE_PAL[HOUSE_OF[t.k] || 'gr'], sc = SPEC_COL[t.spec] || '#e8c46a', ph = t.x * 0.05;
    if (lvl === 3) { houseBanner(g, x - 11, y - 33, 15, 7, pal, sc, time, ph, false); houseBanner(g, x + 11, y - 33, 15, 7, pal, sc, time, ph + 2, true); }
    else {
      houseBanner(g, x - 19 + 4.5, y - 55, 26, 8, pal, sc, time, ph, false); houseBanner(g, x + 19 - 4.5, y - 55, 26, 8, pal, sc, time, ph + 2, true);
      // spec pennants on the pole tops
      for (const [sx, k] of [[-19, 0], [19, 1]]) {
        const w = Math.sin(time * 5 + ph + k) * 1.5;
        g.fillStyle = sc; g.beginPath(); g.moveTo(x + sx, y - 58); g.lineTo(x + sx + (k ? 9 : -9) + w, y - 55.5); g.lineTo(x + sx, y - 53); g.closePath(); g.fill();
      }
    }
  }
  // Animated parts in front: flames, runes, sigils, stars, selection and frost
  function platformFront(g, t, time, x, y, sel) {
    const lvl = Math.min(4, t.lvl || 1), T0 = TOP[lvl], sc = SPEC_COL[t.spec] || '#e8c46a', ph = t.x * 0.07;
    g.save(); g.globalCompositeOperation = 'lighter';
    if (lvl === 3) { brazierFlame(g, x - 21, y + 6.5, time, ph, 0.8); brazierFlame(g, x + 21, y + 6.5, time, ph + 2, 0.8); }
    if (lvl === 4) {
      brazierFlame(g, x - 22.5, y, time, ph, 0.75); brazierFlame(g, x + 22.5, y, time, ph + 2, 0.75);
      // runes light up with the bought ability ranks
      let lit = 0; if (t.ab) for (const k in t.ab) lit += t.ab[k];
      for (let i = 0; i < RUNE_SLOTS.length; i++) {
        const on = i < Math.ceil(lit * RUNE_SLOTS.length / 6), [rx, ry] = RUNE_SLOTS[i];
        if (on) { g.fillStyle = sc; g.globalAlpha = 0.6 + Math.sin(time * 3 + i) * 0.25; circle(g, x + rx, y + ry, 1.9); g.globalAlpha = 1; g.fillStyle = '#fff6d8'; circle(g, x + rx, y + ry, 0.9); }
      }
    }
    if (lvl >= 3) { // orbiting motes
      g.fillStyle = t.spec === 'b' ? '#a8d8ff' : '#ffd97a';
      const n = 2;
      for (let i = 0; i < n; i++) { const a = time * (lvl === 4 ? 1.2 : 1.6) + i * TAU / n; star(g, x + Math.cos(a) * (T0.rx + 1), y + T0.y + Math.sin(a) * (T0.ry + 0.5), lvl === 4 ? 2 : 1.6, a); }
    }
    g.restore();
    if (lvl === 4) drawSigils(g, t, time, x, y);
    if (t.chilled) {
      g.fillStyle = 'rgba(200,230,255,.35)'; ellipse(g, x, y + T0.y, T0.rx, T0.ry);
      g.strokeStyle = 'rgba(230,245,255,.8)'; g.lineWidth = 0.8;
      for (let i = 0; i < 5; i++) { const a = i * 1.3; line(g, x + Math.cos(a) * 6, y + T0.y + Math.sin(a) * 3, x + Math.cos(a) * (T0.rx - 3), y + T0.y + Math.sin(a) * (T0.ry - 2)); }
    }
    if (sel) { g.strokeStyle = '#ffd94a'; g.lineWidth = 2; g.beginPath(); g.ellipse(x, y + T0.y, T0.rx + 3, T0.ry + 2, 0, 0, TAU); g.stroke(); }
  }
  // Ability sigils: one small plaque per ability next to the door; lit and pipped by rank, flashes when it fires
  const sigilCache = new Map();
  function sigilSprite(glyph, col) {
    const key = glyph + col;
    let c = sigilCache.get(key);
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d');
    g.translate(16, 16);
    g.fillStyle = '#2a2018'; circle(g, 0, 0, 14);
    g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 13, 0, TAU); g.stroke();
    g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round';
    drawGlyph(g, glyph);
    sigilCache.set(key, c);
    return c;
  }
  function drawGlyph(g, k) {
    switch (k) {
      case 'bolt': poly(g, [[2, -10], [-6, 1], [-1, 1], [-3, 10], [6, -2], [1, -2]]); break;
      case 'wave': for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(-8, i * 5); g.quadraticCurveTo(-4, i * 5 - 4, 0, i * 5); g.quadraticCurveTo(4, i * 5 + 4, 8, i * 5); g.stroke(); } break;
      case 'burst': for (let i = 0; i < 8; i++) { const a = i * TAU / 8; line(g, Math.cos(a) * 3, Math.sin(a) * 3, Math.cos(a) * 9, Math.sin(a) * 9); } circle(g, 0, 0, 3); break;
      case 'stone': poly(g, [[-7, 5], [-5, -5], [2, -8], [8, -2], [6, 7], [-2, 8]]); g.strokeStyle = '#2a2018'; g.lineWidth = 1.2; line(g, -2, -5, 1, 1); line(g, 1, 1, -1, 6); break;
      case 'antler': line(g, 0, 9, 0, -2); line(g, 0, -2, -6, -9); line(g, 0, -2, 6, -9); line(g, -3, -5, -8, -4); line(g, 3, -5, 8, -4); break;
      case 'sun': circle(g, 0, 0, 4); for (let i = 0; i < 8; i++) { const a = i * TAU / 8; line(g, Math.cos(a) * 6, Math.sin(a) * 6, Math.cos(a) * 9, Math.sin(a) * 9); } break;
      case 'shield': g.beginPath(); g.moveTo(-7, -8); g.lineTo(7, -8); g.lineTo(7, 0); g.quadraticCurveTo(7, 7, 0, 10); g.quadraticCurveTo(-7, 7, -7, 0); g.closePath(); g.fill(); break;
      case 'triad': circle(g, 0, -5, 3); circle(g, -5, 4, 3); circle(g, 5, 4, 3); break;
      case 'star': star(g, 0, 0, 10, -Math.PI / 2); break;
      case 'wand': line(g, -8, 8, 6, -6); circle(g, 7, -7, 2.4); break;
      case 'note': circle(g, -3, 6, 3); line(g, -0.5, 6, -0.5, -8); line(g, -0.5, -8, 6, -5); break;
      case 'feather': g.beginPath(); g.moveTo(-6, 9); g.quadraticCurveTo(-4, -6, 7, -9); g.quadraticCurveTo(4, 2, -6, 9); g.fill(); break;
      case 'leaf': g.beginPath(); g.moveTo(0, 9); g.quadraticCurveTo(-9, 0, 0, -9); g.quadraticCurveTo(9, 0, 0, 9); g.fill(); g.strokeStyle = '#2a2018'; g.lineWidth = 1; line(g, 0, 8, 0, -7); break;
      case 'vine': g.beginPath(); g.moveTo(-8, 8); g.bezierCurveTo(-8, -4, 6, 4, 6, -8); g.stroke(); g.beginPath(); g.moveTo(-2, 9); g.bezierCurveTo(4, 2, -6, -2, 0, -7); g.stroke(); break;
      case 'branch': line(g, -7, 8, 6, -8); line(g, 0, 0, 7, 1); line(g, -3, 4, -8, -1); break;
      case 'flame': g.beginPath(); g.moveTo(0, -10); g.bezierCurveTo(8, -2, 7, 8, 0, 9); g.bezierCurveTo(-7, 8, -7, 0, -2, -3); g.bezierCurveTo(-2, 0, 0, 1, 0, -10); g.fill(); break;
      case 'spark': star(g, 0, 0, 9, 0); break;
      case 'curl': g.beginPath(); for (let i = 0; i < 40; i++) { const a = i * 0.35, r = 1 + i * 0.2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); break;
      case 'arrow': line(g, -8, 8, 7, -7); poly(g, [[8, -8], [2, -7], [7, -2]]); line(g, -8, 8, -8, 3); line(g, -8, 8, -3, 8); break;
      case 'paw': circle(g, 0, 3, 4); circle(g, -5, -3, 2); circle(g, -1.6, -6, 2); circle(g, 2.6, -6, 2); circle(g, 5.6, -2.4, 2); break;
      case 'wheel': g.beginPath(); g.arc(0, 0, 8, 0, TAU); g.stroke(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; line(g, Math.cos(a) * -8, Math.sin(a) * -8, Math.cos(a) * 8, Math.sin(a) * 8); } break;
      case 'helm': g.beginPath(); g.arc(0, 1, 8, Math.PI, TAU); g.lineTo(8, 8); g.lineTo(-8, 8); g.closePath(); g.fill(); g.fillStyle = '#2a2018'; g.fillRect(-5, 1, 10, 2); break;
      case 'cup': g.beginPath(); g.moveTo(-7, -4); g.lineTo(7, -4); g.quadraticCurveTo(7, 6, 0, 6); g.quadraticCurveTo(-7, 6, -7, -4); g.fill(); g.beginPath(); g.arc(8, 0, 3, -1.4, 1.4); g.stroke(); line(g, -6, 9, 6, 9); break;
      case 'rock': poly(g, [[-9, 6], [-6, -4], [0, -8], [7, -5], [9, 5], [2, 8]]); break;
      case 'crack': line(g, 0, -10, -2, -3); line(g, -2, -3, 3, 2); line(g, 3, 2, -1, 9); line(g, 3, 2, 8, 4); break;
      case 'tree': line(g, 0, 10, 0, -2); circle(g, 0, -4, 6); circle(g, -5, 0, 4); circle(g, 5, 0, 4); break;
      case 'fist': g.beginPath(); g.ellipse(0, 1, 8, 7, 0, 0, TAU); g.fill(); g.strokeStyle = '#2a2018'; g.lineWidth = 1; for (let i = -1; i <= 1; i++) line(g, i * 3.5, -5, i * 3.5, 0); break;
      case 'horn': g.beginPath(); g.moveTo(-6, 8); g.quadraticCurveTo(-8, -6, 6, -9); g.stroke(); g.beginPath(); g.moveTo(1, 8); g.quadraticCurveTo(-1, -2, 8, -3); g.stroke(); break;
      case 'coin': g.beginPath(); g.arc(0, 0, 8, 0, TAU); g.stroke(); g.font = 'bold 9px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DS', 0, 1); break;
      case 'heart': g.beginPath(); g.moveTo(0, 8); g.bezierCurveTo(-11, 0, -6, -10, 0, -4); g.bezierCurveTo(6, -10, 11, 0, 0, 8); g.fill(); break;
      case 'sword': line(g, -7, 7, 7, -7); line(g, -6, 1, 1, 7); circle(g, -8, 8, 1.8); break;
      case 'hare': ellipse(g, -1, 3, 6, 4); circle(g, 5, -1, 3); g.beginPath(); g.ellipse(4, -7, 1.4, 4, -0.2, 0, TAU); g.fill(); g.beginPath(); g.ellipse(7, -6, 1.4, 4, 0.3, 0, TAU); g.fill(); break;
      case 'eye': g.beginPath(); g.moveTo(-9, 0); g.quadraticCurveTo(0, -9, 9, 0); g.quadraticCurveTo(0, 9, -9, 0); g.stroke(); circle(g, 0, 0, 3); break;
      case 'lion': circle(g, 0, 0, 8); g.fillStyle = '#2a2018'; circle(g, -2.6, -1.5, 1.2); circle(g, 2.6, -1.5, 1.2); g.fillRect(-2.5, 3, 5, 1.4); break;
      case 'cork': g.fillRect(-4, -6, 8, 12); g.fillStyle = '#2a2018'; for (let i = 0; i < 3; i++) circle(g, -1.5 + i * 1.5, -2 + i * 3, 0.9); break;
      case 'cloud': circle(g, -4, 0, 4.5); circle(g, 3, -2, 5); circle(g, 6, 2, 3.5); g.fillRect(-6, 1, 13, 4); line(g, 0, 6, -2, 10); break;
      case 'needle': line(g, -8, 8, 8, -8); line(g, -4, 8, 8, -4); g.beginPath(); g.arc(-4, 4, 4, 0, TAU); g.stroke(); break;
      case 'pot': g.beginPath(); g.arc(0, 1, 8, 0, Math.PI); g.lineTo(-8, 1); g.fill(); g.fillRect(-9, -1, 18, 2.4); line(g, -3, -4, -2, -8); line(g, 2, -4, 3, -8); break;
      case 'bubble': g.beginPath(); g.arc(-3, 2, 5, 0, TAU); g.stroke(); g.beginPath(); g.arc(4, -4, 3.5, 0, TAU); g.stroke(); circle(g, 5, 5, 1.6); break;
      case 'wing': g.beginPath(); g.moveTo(-8, 6); g.quadraticCurveTo(-2, -10, 9, -8); g.lineTo(4, -3); g.lineTo(7, -1); g.lineTo(1, 2); g.lineTo(3, 5); g.closePath(); g.fill(); break;
      case 'claw': for (let i = -1; i <= 1; i++) line(g, -6 + i * 4, 8, 4 + i * 4, -8); break;
      case 'bow': g.beginPath(); g.arc(-2, 0, 9, -1.2, 1.2); g.stroke(); line(g, 1.5, -8.3, 1.5, 8.3); break;
      case 'pan': circle(g, -2, 2, 6); line(g, 3, -3, 9, -9); break;
      case 'locket': g.beginPath(); g.arc(0, 2, 6, 0, TAU); g.stroke(); g.font = 'bold 8px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('S', 0, 2.5); line(g, -3, -6, 0, -4); line(g, 3, -6, 0, -4); break;
      case 'swirl': g.beginPath(); for (let i = 0; i < 46; i++) { const a = i * 0.3, r = 9 - i * 0.18; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); break;
      default: if (!(A3 && A3.drawGlyph(g, k))) star(g, 0, 0, 8, 0);
    }
  }
  function drawSigils(g, t, time, x, y) {
    const list = t.abList || [];
    for (let i = 0; i < list.length && i < 2; i++) {
      const ab = list[i], r = (t.ab && t.ab[ab.id]) || 0, sx = x + (i ? 10.5 : -10.5), sy = y + 13.5;
      g.globalAlpha = r ? 1 : 0.45;
      g.drawImage(sigilSprite(ab.glyph || 'star', r ? (ab.col || '#e8c46a') : '#6a5a48'), sx - 5, sy - 5, 10, 10);
      g.globalAlpha = 1;
      if (r) {
        g.save(); g.globalCompositeOperation = 'lighter';
        const fl = t.abFlash && t.abFlash.n === ab.n ? t.abFlash.t / 1.2 : 0;
        if (fl > 0) glow(g, sx, sy, 7 + fl * 10, ab.col || '#e8c46a', fl * 0.9);
        g.restore();
        g.fillStyle = ab.col || '#e8c46a';
        for (let k = 0; k < r; k++) g.fillRect(sx - 3.2 + k * 2.4, sy + 5.8, 1.6, 1.6);
      }
    }
  }
  // Ability-driven extras on the figure: one visible element per owned ability
  function abilityProps(g, t, time, x, y) {
    if (!(t.lvl >= 4) || !t.ab) return;
    const list = t.abList || [];
    for (let i = 0; i < list.length; i++) {
      const ab = list[i], r = t.ab[ab.id] || 0;
      if (!r) continue;
      // a wisp of the ability's colour circling the master, brighter and with more sparks per rank
      const a = time * 1.3 + i * Math.PI, ox = Math.cos(a) * 15, oy = -22 + Math.sin(a) * 5 + liftOf(t);
      g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, x + ox, y + oy, 4 + r * 1.5, ab.col || '#e8c46a', 0.5 + 0.15 * Math.sin(time * 4 + i));
      g.fillStyle = '#fff'; circle(g, x + ox, y + oy, 0.8 + r * 0.3);
      g.fillStyle = ab.col || '#e8c46a';
      for (let k = 1; k <= r; k++) { const b = a - k * 0.25; circle(g, x + Math.cos(b) * 15, y - 22 + liftOf(t) + Math.sin(b) * 5, 1.4 - k * 0.3); }
      g.restore();
    }
  }

  // Silver stag patronus; gallop = running pose
  function drawStag(g, x, y, time, power, gallop, scale) {
    const a = 0.45 + power * 0.5 + Math.sin(time * 3) * 0.08;
    g.save(); g.translate(x, y + (gallop ? 0 : Math.sin(time * 2) * 1.2)); if (scale) g.scale(scale, scale);
    g.globalCompositeOperation = 'lighter';
    glow(g, 0, -10, 22, 'rgba(190,230,255,.6)', a * 0.8);
    g.globalAlpha = Math.min(1, a); g.strokeStyle = '#dff4ff'; g.fillStyle = 'rgba(210,240,255,.8)'; g.lineWidth = 1.6; g.lineCap = 'round';
    ellipse(g, 0, -10, 8, 4);
    const graze = gallop ? 0 : Math.max(0, Math.sin(time * 0.6)) * 6;
    if (gallop) {
      const p = time * 14;
      line(g, -6, -8, -10 + Math.sin(p) * 4, -1); line(g, -3, -8, -5 + Math.sin(p + 0.6) * 4, -1);
      line(g, 4, -8, 8 + Math.sin(p + 3) * 4, -2); line(g, 6, -8, 10 + Math.sin(p + 3.6) * 4, -2);
    } else {
      const lg = Math.sin(time * 5) * 0.3;
      line(g, -6, -8, -7 + lg, 0); line(g, -3, -8, -2 - lg, 0); line(g, 4, -8, 5 + lg, 0); line(g, 6, -8, 7 - lg, 0);
    }
    const hx = 10.5, hy = -20 + graze;
    line(g, 6, -12, hx - 1.5, hy + 1); ellipse(g, hx, hy, 3, 2);
    g.lineWidth = 1; line(g, hx - 1, hy - 1.5, hx - 3.5, hy - 8); line(g, hx - 2.5, hy - 5, hx - 5.5, hy - 7); line(g, hx + 0.5, hy - 1.5, hx + 2.5, hy - 8); line(g, hx + 1.8, hy - 5, hx + 5, hy - 7);
    g.restore();
  }

  function drawPot(g, x, y, cast, time, lvl) {
    shadow(g, x + 1, y + 1, 6, 2);
    if (cast > 0) { // Mandrake pops up and screams
      const up = Math.min(1, cast * 5) * 9;
      g.fillStyle = '#8a6a44'; ellipse(g, x, y - 7 - up, 4, 5);
      g.fillStyle = '#2a1a10'; ellipse(g, x, y - 7 - up, 1.5, 2.2 + Math.sin(time * 40) * 0.6);
      g.fillStyle = '#1a1008'; circle(g, x - 1.5, y - 9.5 - up, 0.6); circle(g, x + 1.5, y - 9.5 - up, 0.6);
      g.fillStyle = '#4c8a2c';
      for (let i = -1; i <= 1; i++) { g.beginPath(); g.ellipse(x + i * 2.5, y - 14 - up, 1.5, 4, i * 0.5 + Math.sin(time * 30) * 0.2, 0, TAU); g.fill(); }
    } else {
      g.fillStyle = '#4c8a2c';
      for (let i = -1; i <= 1; i++) { g.beginPath(); g.ellipse(x + i * 2.5, y - 9, 1.5, 4.5, i * 0.5 + Math.sin(time * 2 + i) * 0.15, 0, TAU); g.fill(); }
    }
    g.fillStyle = '#a0522d'; g.beginPath(); g.moveTo(x - 6, y - 7); g.lineTo(x + 6, y - 7); g.lineTo(x + 4.5, y); g.lineTo(x - 4.5, y); g.closePath(); g.fill();
    g.fillStyle = lvl >= 3 ? '#d8a040' : '#b8653a'; g.fillRect(x - 6.5, y - 8, 13, 2.2);
    if (lvl >= 4) { // a second pot with a Venomous Tentacula shoot
      g.fillStyle = '#8a4a2a'; g.fillRect(x + 6, y - 4, 6, 4);
      g.strokeStyle = '#3a6a2a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x + 9, y - 4); g.quadraticCurveTo(x + 13 + Math.sin(time * 2) * 2, y - 10, x + 9 + Math.sin(time * 3) * 2, y - 14); g.stroke();
      g.fillStyle = '#8a2a6a'; circle(g, x + 9 + Math.sin(time * 3) * 2, y - 14, 1.3);
    }
  }

  function drawBooks(g, x, y, time) {
    const cols = ['#7a1e1e', '#1e4a7a', '#5a3a1a'];
    for (let i = 0; i < 3; i++) {
      const wob = Math.sin(time * 2.5 + i) * 0.6 * i;
      g.fillStyle = cols[i]; g.fillRect(x - 8 + i * 0.8 + wob, y - 3.4 * (i + 1), 16 - i * 1.6, 3.2);
      g.fillStyle = '#e8dcc0'; g.fillRect(x + 6.5 - i * 0.8 + wob, y - 3.4 * (i + 1) + 0.6, 1.2, 2);
    }
  }

  // Hagrid's boarhound. Cowardly as in the books: hides behind Hagrid and shivers when enemies come close.
  function drawDog(g, x, y, time, alert) {
    const shiver = alert ? Math.sin(time * 50) * 0.5 : 0;
    g.save(); g.translate(x + shiver, y);
    shadow(g, 0, 0, 7, 2.5);
    g.fillStyle = '#1c1a18';
    ellipse(g, 0, -5, 6, 4);
    g.fillRect(-4.5, -4, 2, 4); g.fillRect(3, -4, 2, 4);
    ellipse(g, 5, -10, 3.4, 3); ellipse(g, 7.5, -9, 2.4, 1.6);
    g.fillStyle = '#2c2925'; ellipse(g, 4, -12, 1.4, 2.4, 0.4);
    g.fillStyle = '#e8d8b0'; circle(g, 6, -10.6, 0.6);
    const wag = alert ? Math.sin(time * 4) * 0.2 - 0.6 : Math.sin(time * 12) * 0.6;
    g.strokeStyle = '#1c1a18'; g.lineWidth = 1.5; g.lineCap = 'round';
    line(g, -5.5, -6, -5.5 - Math.cos(wag) * 5, -6 - Math.sin(wag + 0.8) * 5);
    if (!alert && Math.sin(time * 0.8) > 0.9) { g.fillStyle = '#d66'; g.fillRect(7.5, -8.4, 1.5, 2.4); } // panting tongue
    g.restore();
  }

  // McGalagony's animagus form: a tabby cat with square spectacle markings around the eyes.
  function drawCat(g, time) {
    shadow(g, 0, 0, 8, 2.5);
    g.fillStyle = '#7a6a55';
    ellipse(g, 0, -6, 6, 6);
    ellipse(g, 0, -14, 4.6, 4.2);
    g.beginPath(); g.moveTo(-4, -16); g.lineTo(-3.5, -21); g.lineTo(-1, -17); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(4, -16); g.lineTo(3.5, -21); g.lineTo(1, -17); g.closePath(); g.fill();
    g.strokeStyle = '#4a3e30'; g.lineWidth = 1;
    for (let i = 0; i < 3; i++) line(g, -4 + i * 0.5, -9 + i * 2.5, 4 - i * 0.5, -9 + i * 2.5);
    g.strokeStyle = '#2a2218'; g.lineWidth = 0.7; g.strokeRect(-3.2, -15.4, 2.6, 2.2); g.strokeRect(0.6, -15.4, 2.6, 2.2);
    g.fillStyle = '#c8d860'; circle(g, -1.9, -14.3, 0.7); circle(g, 1.9, -14.3, 0.7);
    const sw = Math.sin(time * 2.4);
    g.strokeStyle = '#7a6a55'; g.lineWidth = 2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(5, -2); g.quadraticCurveTo(11, -4 + sw * 2, 9 + sw * 3, -11); g.stroke();
  }

  // Buckbeak the hippogriff: eagle front, horse hindquarters. wings: 0 folded .. 1 spread
  function drawHippogriff(g, time, wings, alert, pose, idle) {
    const flap = Math.sin(time * (wings > 0.5 ? 16 : 1.5));
    const tier = pose ? pose.tier : 1, sp = pose && pose.spec;
    shadow(g, 0, 0, 12, 3.5);
    if (wings > 0 && wings < 0.5) { g.translate(0, wings * 4); g.rotate(-0.12 * wings); } // crouching before the dive
    g.strokeStyle = '#6a5a4a'; g.lineWidth = 2.2; g.lineCap = 'round';
    if (wings < 0.5) {
      line(g, -7, -6, -8, 0); line(g, -4, -6, -4, 0); line(g, 4, -7, 5, 0); line(g, 7, -7, 7.5, 0);
      g.fillStyle = '#2a2420'; ellipse(g, -8, 0.2, 1.4, 0.7); ellipse(g, -4, 0.2, 1.4, 0.7); // hooves behind
      g.strokeStyle = '#d8a030'; g.lineWidth = 0.6; for (const fx2 of [5, 7.5]) { line(g, fx2, 0, fx2 + 1.4, 0.4); line(g, fx2, 0, fx2 + 0.6, 1); } // eagle talons in front
    }
    else { line(g, -7, -7, -11, -3); line(g, -4, -7, -8, -2); line(g, 5, -8, 9, -4); line(g, 7, -8, 11, -5); }
    g.strokeStyle = '#7a6a58'; g.lineWidth = 2; g.beginPath(); g.moveTo(-9, -9); g.quadraticCurveTo(-14, -8 + flap, -15, -3); g.stroke(); // tail
    g.fillStyle = '#8a7a66'; ellipse(g, -2, -9, 9, 4.6); // horse body
    g.fillStyle = 'rgba(0,0,0,.2)'; ellipse(g, -2, -6.4, 8, 2); // the belly in shadow
    g.fillStyle = 'rgba(255,240,220,.12)'; ellipse(g, -3, -12, 6, 1.4); // moonlit back
    g.fillStyle = '#a8a8ae'; ellipse(g, 5, -11, 5.5, 5); // feathered chest
    g.strokeStyle = 'rgba(70,70,80,.35)'; g.lineWidth = 0.5; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(4 + i * 1.6, -9 + (i % 2), 1.4, 0, Math.PI); g.stroke(); } // feather scallops
    // Wings
    g.fillStyle = '#9a9aa2';
    if (wings > 0.5) {
      for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(0, -12); g.lineTo(-10, -12 - sd * 2 - (12 + flap * 8)); g.lineTo(-16, -10 - (6 + flap * 6)); g.lineTo(-3, -9); g.closePath(); g.fill(); }
    } else {
      const lift = wings * 14; // wind-up: the folded wing starts to rise before the dive
      g.beginPath(); g.moveTo(4, -13); g.quadraticCurveTo(-6, -16 - lift, -10, -9 - lift * 0.6); g.quadraticCurveTo(-2, -10, 4, -9); g.closePath(); g.fill();
      g.fillStyle = '#7a7a84'; g.beginPath(); g.moveTo(-10, -9 - lift * 0.6); g.lineTo(-8, -7.5 - lift * 0.4); g.lineTo(-5, -9 - lift * 0.3); g.closePath(); g.fill(); // dark flight feathers
      g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 0.6; for (let i = 0; i < 3; i++) line(g, -1 - i * 3, -14 + i * 0.6, -4 - i * 3, -10);
    }
    if (tier >= 2 && wings < 0.5) { // leather collar; level 4: a saddle blanket in house colours and a breastplate
      g.fillStyle = '#5a3a20'; g.fillRect(6, -15.5, 4.5, 1.4);
      if (tier >= 4 && pose.house) {
        g.fillStyle = pose.house[0]; poly(g, [[-7, -12.5], [2, -12.5], [3, -7], [-8, -7]]);
        g.fillStyle = pose.house[1]; g.fillRect(-8, -7.6, 11, 1);
        g.fillStyle = sp === 'b' ? '#c8d4e0' : '#d8b050'; ellipse(g, 7, -10, 3.2, 3.6);
        g.fillStyle = 'rgba(255,255,255,.4)'; ellipse(g, 6.2, -11, 1.2, 1.4);
      }
    }
    if (tier >= 3 && sp === 'b') { g.strokeStyle = '#4a7ad8'; g.lineWidth = 0.9; for (let i = 0; i < 3; i++) line(g, -5 + i * 2.5, -11, -7 + i * 2.5, -8); } // war paint
    // Head and beak (idle: preens its wing now and then)
    const preen = idle && Math.sin(time * 0.7) > 0.4;
    const hb = (alert ? -2 : preen ? 5 : Math.sin(time * 1.2) * 0.8) + wings * 5; // the head drops as it crouches
    g.fillStyle = '#b8b8be'; ellipse(g, 9 - (preen ? 4 : 0), -18 + hb, 3.6, 3.4);
    if (preen) g.translate(-4, 0);
    g.fillStyle = '#e09a30'; g.beginPath(); g.moveTo(11.5, -19 + hb); g.lineTo(16, -17 + hb); g.lineTo(11.5, -16 + hb); g.closePath(); g.fill();
    g.fillStyle = '#e8a020'; circle(g, 10, -19 + hb, 0.9); g.fillStyle = '#111'; circle(g, 10.2, -19 + hb, 0.4);
    g.fillStyle = tier >= 3 && sp === 'a' ? '#e8c46a' : '#a0a0a8'; g.beginPath(); g.moveTo(7, -20 + hb); g.lineTo(5.5, -23 + hb); g.lineTo(8.5, -21 + hb); g.closePath(); g.fill(); // crest
    if (tier >= 3 && sp === 'a') { g.beginPath(); g.moveTo(6, -19.5 + hb); g.lineTo(3, -24 + hb + Math.sin(time * 4) * 0.6); g.lineTo(7, -21 + hb); g.closePath(); g.fill(); }
  }
  function drawCentaur(g, time, aim, cast, pose, idle) {
    shadow(g, 0, 0, 12, 3.5);
    const tier = pose ? pose.tier : 1, sp = pose && pose.spec, wind = pose ? pose.wind : 0;
    const step = Math.sin(time * 2) * 0.6;
    if (idle) aim = -1.2 + Math.sin(time * 0.4) * 0.2; // gazing at the stars
    const rel = cast > 0 ? Math.min(1, cast / 0.3) : 0; // release: the body pitches forward, then settles
    g.translate(-6, 0); g.rotate(-0.1 * wind + 0.06 * rel); g.translate(6, 0); // rears back on the hind legs while drawing
    g.strokeStyle = '#4a3420'; g.lineWidth = 2.3; g.lineCap = 'round';
    line(g, -7, -6, -7.5 + step, 0); line(g, -4, -6, -4 - step, 0); line(g, 4, -6, 4.5 + step, 0); line(g, 7, -6, 7 - step, 0);
    g.strokeStyle = '#3a2614'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-9, -9); g.quadraticCurveTo(-14, -6 + Math.sin(time * 3), -13, -1); g.stroke();
    g.fillStyle = '#1e140c'; for (const hx of [-7.5 + step, -4 - step, 4.5 + step, 7 - step]) ellipse(g, hx, 0.2, 1.3, 0.7); // hooves
    g.fillStyle = '#6e4c2c'; ellipse(g, -1, -9, 9.5, 4.4);
    g.fillStyle = 'rgba(0,0,0,.22)'; ellipse(g, -1, -6.4, 8.5, 1.9); // belly shadow
    g.fillStyle = 'rgba(255,255,255,.08)'; ellipse(g, -2, -11, 6, 1.6);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.6; g.beginPath(); g.arc(-7, -8, 2.6, -0.6, 1.4); g.stroke(); g.beginPath(); g.arc(5, -8.5, 2.2, 1.6, 3.6); g.stroke(); // haunch and shoulder
    if (tier >= 3) { // spec A: gold star paint on the flank; spec B: red war paint
      if (sp === 'a') { g.fillStyle = '#ffd760'; star(g, -4, -9, 2, 0.3); star(g, 0, -8, 1.3, 0.8); star(g, -7, -8, 1.1, 0.1); }
      else { g.strokeStyle = '#b03020'; g.lineWidth = 1; for (let i = 0; i < 3; i++) line(g, -6 + i * 3, -12, -7 + i * 3, -7); }
    }
    if (tier >= 4 && pose.house) { g.fillStyle = pose.house[0]; poly(g, [[-6, -13.2], [3, -13.2], [2, -9.5], [-5, -9.5]]); g.fillStyle = pose.house[1]; g.fillRect(-6, -10, 8, 0.9); }
    // Human torso
    g.fillStyle = '#c89a74'; g.beginPath(); g.moveTo(5, -11); g.lineTo(9, -11); g.lineTo(8.5, -22); g.lineTo(5.5, -22); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.16)'; g.beginPath(); g.moveTo(7.4, -11); g.lineTo(9, -11); g.lineTo(8.5, -22); g.lineTo(7.4, -22); g.closePath(); g.fill(); // torso shading
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.5; line(g, 6, -18.5, 8, -18.6); line(g, 6.2, -15, 7.8, -15.2); // chest and stomach
    g.fillStyle = '#5a4a3a'; g.fillRect(4.6, -17, 4.8, 2.4); // strap
    g.fillStyle = '#c89a74'; circle(g, 7, -25, 3.2);
    g.fillStyle = '#2a1a10'; g.beginPath(); g.arc(7, -25.5, 3.4, Math.PI, TAU); g.fill(); g.fillRect(4, -25.5, 2, 6); // long dark hair
    if (tier >= 2) { g.fillStyle = tier >= 4 ? '#6a9a3a' : '#8a5a2a'; g.fillRect(3.8, -27.4, 6.4, 1.1); } // headband / laurel
    if (tier >= 4) { g.fillStyle = '#8aba4a'; for (let i = 0; i < 4; i++) ellipse(g, 4.5 + i * 1.6, -28, 1, 0.6, 0.5); }
    g.fillStyle = '#5a3a20'; g.fillRect(2.5, -23, 2.4, 9); // quiver
    g.fillStyle = '#ddd'; for (let i = 0; i < (tier >= 3 ? 5 : 3); i++) g.fillRect(2.7 + i * 0.55, -25, 0.5, 2.5);
    // Bow aimed at the target; the wind-up draws the string back
    g.save(); g.translate(8, -19); g.rotate(aim);
    g.strokeStyle = tier >= 4 ? '#c8a050' : '#6a4a2a'; g.lineWidth = 1.6; g.beginPath(); g.arc(6, 0, 7, -1.2, 1.2); g.stroke();
    if (tier >= 4) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 10, 0, 7, sp === 'b' ? 'rgba(150,210,255,.7)' : 'rgba(255,210,110,.7)', 0.4); g.restore(); }
    const pull = cast > 0 ? 1 : 1 + wind * 4;
    g.strokeStyle = '#eee'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(6 + Math.cos(-1.2) * 7, Math.sin(-1.2) * 7); g.lineTo(6 - pull, 0); g.lineTo(6 + Math.cos(1.2) * 7, Math.sin(1.2) * 7); g.stroke();
    if (!(cast > 0.15)) { g.strokeStyle = '#c8b08a'; g.lineWidth = 0.9; line(g, 6 - pull, 0, 13, 0); } // the next arrow is nocked after the shot
    else { g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 0.5; line(g, 6 - 1, -1.5 + Math.sin(time * 60) * 0.8, 6 - 1, 1.5); } // string still quivering
    g.restore();
    if (idle && Math.sin(time * 0.4) > 0) { // the stars answer the centaur's gaze
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = '#ffe9a0';
      for (let i = 0; i < 3; i++) star(g, 10 + i * 5, -40 - (i % 2) * 5, 1.2 + 0.5 * Math.sin(time * 5 + i), time + i);
      g.restore();
    }
  }
  // House-elves led by the old elf: big ears, tea-towel togas, kitchen knives and a pan
  function drawElves(g, time, aim, cast, pose, idle) {
    const tier = pose ? pose.tier : 1, sp = pose && pose.spec, wind = pose ? pose.wind : 0;
    const elf = (x, ph, old, item) => {
      const bob = Math.abs(Math.sin(time * 4 + ph)) * (cast > 0 ? 2 : 0.6) - wind * 1.2;
      g.save(); g.translate(x, -bob);
      shadow(g, 0, bob, 4, 1.5);
      g.strokeStyle = '#b8a890'; g.lineWidth = 1.3; line(g, -1.2, -3, -1.4, 0); line(g, 1.2, -3, 1.4, 0);
      g.fillStyle = old ? '#d8d0c0' : '#e8e0d0'; g.beginPath(); g.moveTo(-3, -9); g.lineTo(3, -9); g.lineTo(3.5, -2.5); g.lineTo(-3.5, -2.5); g.closePath(); g.fill();
      g.fillStyle = 'rgba(90,70,40,.22)'; g.beginPath(); g.moveTo(0.6, -9); g.lineTo(3, -9); g.lineTo(3.5, -2.5); g.lineTo(1, -2.5); g.closePath(); g.fill(); // toga in shadow
      g.strokeStyle = 'rgba(0,0,0,.15)'; g.lineWidth = 0.5; line(g, -3, -6, 3, -5);
      g.fillStyle = '#c8b8a0'; circle(g, 0, -12, 3.4);
      g.beginPath(); g.moveTo(-2.5, -13); g.lineTo(-8, -15 + Math.sin(time * 3 + ph) * 0.8); g.lineTo(-2.5, -11); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(2.5, -13); g.lineTo(8, -15 + Math.sin(time * 3 + ph + 1) * 0.8); g.lineTo(2.5, -11); g.closePath(); g.fill();
      g.fillStyle = 'rgba(220,140,130,.45)'; poly(g, [[-3, -12.6], [-6.6, -14.2], [-3, -11.6]]); poly(g, [[3, -12.6], [6.6, -14.2], [3, -11.6]]); // ear insides
      g.fillStyle = '#5a8acc'; circle(g, -1.2, -12.3, 1); circle(g, 1.2, -12.3, 1);
      g.fillStyle = '#111'; circle(g, -1.1, -12.2, 0.45); circle(g, 1.3, -12.2, 0.45);
      g.fillStyle = 'rgba(255,255,255,.8)'; circle(g, -1.4, -12.6, 0.25); circle(g, 1, -12.6, 0.25);
      g.fillStyle = '#b09880'; ellipse(g, 0, -10.5, 0.9, 1.4); // long nose
      if (old) { g.fillStyle = '#f4f4f4'; circle(g, -2.4, -14, 1); circle(g, 2.4, -14, 1); circle(g, 0, -15.2, 0.9); }
      if (tier >= 2 && !old) { // tea-cosy hats
        g.fillStyle = tier >= 4 && pose.house ? pose.house[0] : '#a84a3a'; g.beginPath(); g.arc(0, -14, 3.3, Math.PI, TAU); g.fill();
        g.fillStyle = '#e8e0d0'; circle(g, 0, -17.4, 0.9);
      }
      if (tier >= 4 && pose.house) { g.fillStyle = pose.house[1]; g.fillRect(-3.2, -6.5, 6.4, 1); } // tea towels stamped with the crest
      if (old && tier >= 3 && sp === 'b') { // Regulus's locket around Kreacher's neck
        g.strokeStyle = '#c8a040'; g.lineWidth = 0.4; g.beginPath(); g.arc(0, -9.5, 2, 0.2, Math.PI - 0.2); g.stroke();
        g.fillStyle = '#e8c46a'; circle(g, 0, -7.4, 1.1); g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 0, -7.4, 4, 'rgba(255,220,120,.8)', 0.4 + 0.2 * Math.sin(time * 3)); g.restore();
      }
      const throwArm = item === 'knife' && wind > 0;
      if (item === 'knife') {
        g.strokeStyle = '#ccd'; g.lineWidth = 0.9;
        if (throwArm) line(g, 2, -9, 3 - wind * 2, -13 - wind * 2); // wound back over the head
        else if (cast > 0) { g.strokeStyle = '#b8a890'; g.lineWidth = 1.1; line(g, 2, -8, 2 + Math.cos(aim) * 5, -8 + Math.sin(aim) * 4); } // the empty hand follows through
        else line(g, 3, -7, 5.5 + Math.cos(aim) * 2, -9 + Math.sin(aim) * 2);
      }
      if (item === 'pan') { g.fillStyle = '#333'; ellipse(g, -5, -8, 2.4, 1.6); g.strokeStyle = '#333'; g.lineWidth = 0.9; line(g, -3.5, -7.5, -2.5, -6.5); }
      if (item === 'duster') { const sw = Math.sin(time * 10) * 2; g.strokeStyle = '#8a6a3a'; g.lineWidth = 0.8; line(g, 2, -7, 5 + sw, -2); g.fillStyle = '#e8e0e0'; circle(g, 5 + sw, -1.5, 1.6); }
      g.restore();
    };
    elf(-8, 0, false, 'pan'); elf(8, 2, false, idle ? 'duster' : 'knife');
    if (tier >= 3 && sp === 'a') elf(15, 3.1, false, 'knife'); // the kitchen army grows
    elf(0, 1, true, 'knife');
  }
  function drawHare(g, time, power) {
    const a = time * 1.4, hop = Math.abs(Math.sin(time * 6)) * 4;
    const x = Math.cos(a) * 15, y = Math.sin(a) * 6 + 3;
    g.save(); g.translate(x, y - hop); g.scale(Math.sin(a) > 0 ? -1 : 1, 1);
    g.globalCompositeOperation = 'lighter';
    glow(g, 0, -3, 9, 'rgba(200,235,255,.6)', 0.6 + power * 0.3);
    g.fillStyle = 'rgba(220,240,255,.85)'; ellipse(g, 0, -3, 3.4, 2.4); circle(g, 2.8, -5, 1.8);
    g.beginPath(); g.ellipse(2.2, -8.5, 0.7, 2.6, -0.2, 0, TAU); g.fill(); g.beginPath(); g.ellipse(3.4, -8.2, 0.7, 2.6, 0.2, 0, TAU); g.fill();
    g.restore();
  }


  // Aberforth Dumbledore's Patronus: a silver goat. charge 0..1 = lunging forward.
  function drawGoat(g, x, y, time, power, charge, scale) {
    const a = 0.45 + power * 0.5 + Math.sin(time * 3) * 0.08;
    g.save(); g.translate(x + charge * 12, y + (charge ? 0 : Math.sin(time * 2.2) * 0.8)); if (scale) g.scale(scale, scale);
    g.globalCompositeOperation = 'lighter';
    glow(g, 0, -8, 18, 'rgba(190,230,255,.6)', a * 0.8);
    g.globalAlpha = Math.min(1, a); g.strokeStyle = '#dff4ff'; g.fillStyle = 'rgba(210,240,255,.8)'; g.lineWidth = 1.5; g.lineCap = 'round';
    ellipse(g, 0, -8, 6.5, 3.4);
    const p = charge ? time * 16 : 0, lg = charge ? 0 : Math.sin(time * 4) * 0.2;
    line(g, -4.5, -6, -5 + Math.sin(p) * 3 + lg, 0); line(g, -2.5, -6, -2 - Math.sin(p) * 3 - lg, 0);
    line(g, 3, -6, 3.5 + Math.sin(p + 3) * 3 + lg, 0); line(g, 4.5, -6, 5 - Math.sin(p + 3) * 3 - lg, 0);
    line(g, -6, -9, -8, -11); // tail
    const graze = charge ? 2 : Math.max(0, Math.sin(time * 0.7)) * 5, hx = 8.5, hy = -13 + graze;
    line(g, 5, -9, hx - 1, hy + 1); ellipse(g, hx, hy, 2.6, 1.8, 0.3);
    g.lineWidth = 1.1; g.beginPath(); g.moveTo(hx - 1, hy - 1); g.quadraticCurveTo(hx - 4, hy - 6, hx - 6.5, hy - 3.5); g.stroke(); // curved horns
    g.beginPath(); g.moveTo(hx, hy - 1.2); g.quadraticCurveTo(hx - 2.5, hy - 6.5, hx - 5, hy - 5); g.stroke();
    line(g, hx + 1.2, hy + 1.5, hx + 0.8, hy + 4); // beard
    g.restore();
  }
  // Grop (Grawp), Hagrid's giant half-brother: huge, clumsy and friendly; cast > 0 = both fists smash the ground.
  function drawGrop(g, time, aim, cast, pose, idle) {
    const face = Math.cos(aim) >= 0 ? 1 : -1;
    const tier = pose ? pose.tier : 1, sp = pose && pose.spec, wind = pose ? pose.wind : 0;
    const up = wind > 0.3, smash = cast > 0;
    const sway = cast > 0 || wind ? 0 : Math.sin(time * 1.3) * 1.2, bob = smash ? 2 : 0;
    const skin = '#b89878', dk = '#8a6e54', hide = '#6a5032';
    shadow(g, 0, 1, 16, 4.5);
    if (tier >= 3 && sp === 'a') { g.fillStyle = '#7a7268'; ellipse(g, -16, -2, 5, 3.6); g.fillStyle = '#8e867a'; ellipse(g, -13, -5, 3.6, 2.8); ellipse(g, -18, -6, 2.6, 2.2); } // a pile of boulders
    g.save(); g.scale(face, 1);
    if (tier >= 3 && sp === 'b') { // an uprooted tree leaning on his shoulder
      g.strokeStyle = '#5a3a20'; g.lineWidth = 3.2; line(g, -6, 0, -14, -52);
      g.fillStyle = '#3a5a2a'; circle(g, -15, -56, 7); circle(g, -10, -58, 5); circle(g, -19, -51, 5);
      g.strokeStyle = '#4a3020'; g.lineWidth = 1; line(g, -6, 0, -3, 3); line(g, -6, 0, -9, 3);
    }
    // legs and feet
    g.fillStyle = dk; g.fillRect(-8, -14, 6, 14); g.fillRect(2, -14, 6, 14);
    ellipse(g, -5, 0, 5, 2.2); ellipse(g, 5.5, 0, 5, 2.2);
    g.translate(sway * 0.5, bob);
    if (up) { g.translate(0, -14); g.rotate(-0.08); g.translate(0, 14); } // leans back with the fists overhead
    // rough hide tunic
    g.fillStyle = hide; poly(g, [[-12, -36], [12, -36], [13, -12], [7, -10], [0, -13], [-7, -10], [-13, -12]]);
    g.fillStyle = 'rgba(0,0,0,.18)'; poly(g, [[3, -36], [12, -36], [13, -12], [7, -10], [3, -12]]);
    g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.4; line(g, -12, -20, 12, -20);
    g.strokeStyle = 'rgba(30,20,10,.5)'; g.lineWidth = 0.6; g.setLineDash([1.4, 1.4]); line(g, -4, -35, -6, -21); line(g, 6, -35, 7, -21); g.setLineDash([]); // crude stitches
    g.fillStyle = 'rgba(255,255,255,.07)'; poly(g, [[-12, -36], [-6, -36], [-9, -13], [-13, -12]]);
    if (tier >= 2) { g.fillStyle = '#4a3420'; for (let i = 0; i < 4; i++) g.fillRect(-11 + i * 6, -21, 3, 2.6); } // a rope belt with knots
    if (tier >= 4 && pose.house) { g.fillStyle = pose.house[0]; poly(g, [[-13, -37], [13, -37], [10, -31], [-10, -31]]); g.fillStyle = pose.house[1]; g.fillRect(-12, -32, 24, 1.2); } // a huge scarf    // arms: raised overhead before the smash, slammed to the ground after it, dangling at rest
    const arm = (sx, side) => {
      let hx, hy;
      if (up) { hx = sx * 0.6 + side * 2; hy = -58; }
      else if (smash) { hx = 14 + side * 4; hy = -2; }
      else if (idle && side > 0 && Math.sin(time * 0.5) > 0.6) { hx = 7; hy = -52 + Math.sin(time * 12) * 1.5; } // scratching his head
      else { hx = sx + side * 2 + Math.sin(time * 1.3 + side) * 1.2; hy = -12; }
      g.strokeStyle = skin; g.lineWidth = 5.5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(sx, -33); g.quadraticCurveTo(sx + side * 4, (hy - 33) / 2 - 6, hx, hy); g.stroke();
      g.strokeStyle = 'rgba(255,235,210,.25)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(sx - side * 1.2, -33); g.quadraticCurveTo(sx + side * 4 - side * 1.5, (hy - 33) / 2 - 6, hx - side * 1.2, hy); g.stroke(); // muscle highlight
      g.fillStyle = skin; circle(g, hx, hy, 4.2); // big hands
      g.fillStyle = dk; for (let i = 0; i < 3; i++) circle(g, hx - 2 + i * 2, hy - 3, 1.1);
    };
    arm(-11, -1);
    // big lopsided head with matted hair
    const hy = -44 + (smash ? 3 : 0);
    g.fillStyle = skin; ellipse(g, 1, hy, 8.5, 9);
    g.fillStyle = '#4a3420';
    for (let i = 0; i < 9; i++) { const an = Math.PI * 0.9 + i / 8 * Math.PI * 1.25; circle(g, 1 + Math.cos(an) * 8, hy - 2 + Math.sin(an) * 7.5, 2.8); }
    g.fillStyle = dk; ellipse(g, 4, hy - 2, 4.6, 1.2); // heavy brow
    g.fillStyle = '#2a1a10'; circle(g, 5, hy - 0.6, 0.9); circle(g, 1.2, hy - 0.4, 0.8); // small eyes
    g.fillStyle = shade(skin, -0.08); ellipse(g, 7, hy + 1.6, 2.4, 2); // nose
    g.strokeStyle = '#5a3a28'; g.lineWidth = 0.9;
    g.beginPath(); if (cast > 0) g.arc(3.5, hy + 5, 2.2, 0, Math.PI); else g.arc(3.5, hy + 3.8, 2.6, 0.3, Math.PI - 0.3); g.stroke(); // grin or roar
    g.fillStyle = shade(skin, -0.12); ellipse(g, -7, hy, 1.8, 3); // ear
    arm(11, 1);
    g.restore();
  }

  // A tower knocked out by the Killing Curse (t.disabled > 0): rendered once off-screen in a frozen pose, washed grey
  // with a source-atop overlay (no ctx.filter), cached per tower while it stays disabled, and wrapped in green wisps.
  const greyCache = new WeakMap();
  const GREY_W = 170, GREY_H = 175, GREY_OX = 85, GREY_OY = 128;
  // Each tower is redrawn into its own sprite at a reduced rate (12 fps idle, 30 fps while attacking; half on low quality)
  // and blitted every frame: level-4 towers are expensive and 20-30 of them would not fit the frame budget.
  const bodyCache = new WeakMap();
  function drawTowerCached(g, t, time, sel) {
    if (!t.def || !t.def.type || t.drop > 0) { drawTowerBody(g, t, time, sel); return; } // portraits, dropping towers
    const busy = t.cast > 0 || t.wind > 0 || t.sq > 0 || t.dive || t.lvUp > 0 || t.hurtT > 0;
    let c = bodyCache.get(t);
    const stale = !c || c.x !== t.x || c.y !== t.y || c.sel !== !!sel || time < c.t || time - c.t >= (busy ? TOWER_REFRESH[Q].busy : TOWER_REFRESH[Q].idle);
    if (stale) {
      if (!c) { c = { cv:document.createElement('canvas') }; c.cv.width = GREY_W; c.cv.height = GREY_H; bodyCache.set(t, c); }
      const s = c.cv.getContext('2d');
      s.setTransform(1, 0, 0, 1, 0, 0); s.clearRect(0, 0, GREY_W, GREY_H);
      s.setTransform(1, 0, 0, 1, GREY_OX - t.x, GREY_OY - t.y);
      drawTowerBody(s, t, time, sel);
      if (Q > 0) towerRim(s);
      c.t = time; c.x = t.x; c.y = t.y; c.sel = !!sel;
    }
    g.drawImage(c.cv, t.x - GREY_OX, t.y - GREY_OY);
  }
  // v2.1 a cool rim light on the upper-left edges of an ally's refreshed sprite (moonlight from the top left), done on
  // the cached body sprite with two composite blits instead of per-shape shading
  let rimWork = null;
  function towerRim(s) {
    if (!rimWork) rimWork = newCanvas(GREY_W, GREY_H);
    const w = rimWork.getContext('2d');
    w.setTransform(1, 0, 0, 1, 0, 0); w.globalCompositeOperation = 'copy'; w.drawImage(s.canvas, 0, 0);
    w.globalCompositeOperation = 'source-in'; w.fillStyle = 'rgb(200,222,255)'; w.fillRect(0, 0, GREY_W, GREY_OY - 6); w.clearRect(0, GREY_OY - 6, GREY_W, GREY_H);
    w.globalCompositeOperation = 'destination-out'; w.drawImage(s.canvas, 1.5, 1.5);
    w.globalCompositeOperation = 'source-over';
    s.setTransform(1, 0, 0, 1, 0, 0); s.globalCompositeOperation = 'source-atop'; s.globalAlpha = 0.38; s.drawImage(rimWork, 0, 0);
    s.globalAlpha = 1; s.globalCompositeOperation = 'source-over';
  }
  function drawTower(g, t, time, sel) {
    if (!(t.disabled > 0)) { if (greyCache.has(t)) greyCache.delete(t); drawTowerCached(g, t, time, sel); towerOverlays(g, t, time); return; }
    let gc = greyCache.get(t);
    if (!gc || gc.lvl !== t.lvl || gc.spec !== t.spec || gc.x !== t.x || gc.y !== t.y) {
      const c = gc ? gc.c : document.createElement('canvas');
      c.width = GREY_W; c.height = GREY_H;
      const s = c.getContext('2d');
      s.setTransform(1, 0, 0, 1, GREY_OX - t.x, GREY_OY - t.y);
      drawTowerBody(s, t, time, false);
      s.setTransform(1, 0, 0, 1, 0, 0);
      s.globalCompositeOperation = 'source-atop';
      s.fillStyle = 'rgba(118,126,120,.66)'; s.fillRect(0, 0, GREY_W, GREY_H);
      s.fillStyle = 'rgba(50,150,80,.12)'; s.fillRect(0, 0, GREY_W, GREY_H);
      gc = { c, lvl:t.lvl, spec:t.spec, x:t.x, y:t.y };
      greyCache.set(t, gc);
    }
    g.drawImage(gc.c, t.x - GREY_OX, t.y - GREY_OY);
    if (sel) { g.strokeStyle = '#ffd94a'; g.lineWidth = 2; g.beginPath(); g.ellipse(t.x, t.y + 9, 21, 10, 0, 0, TAU); g.stroke(); }
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    glow(g, t.x, t.y + 4, 26, 'rgba(80,255,120,.5)', 0.35 + Math.sin(time * 4 + t.x) * 0.1);
    for (let i = 0; i < 3; i++) {
      const ph = time * 1.7 + i * 2.1 + t.x * 0.05;
      g.strokeStyle = `rgba(120,255,150,${(0.35 + 0.2 * Math.sin(ph * 1.3)).toFixed(3)})`; g.lineWidth = 1.6;
      g.beginPath();
      for (let k = 0; k <= 8; k++) { const yy = t.y + 10 - k * 6.5, xx = t.x + (i - 1) * 7 + Math.sin(ph + k * 0.7) * (3 + k * 0.8); if (k) g.lineTo(xx, yy); else g.moveTo(xx, yy); }
      g.stroke();
    }
    g.restore();
    towerOverlays(g, t, time);
  }
  // State overlays on top of the (cached) tower sprite: t.stone > 0 — petrified by the basilisk's gaze (a stone-grey
  // silhouette tint with cracks); t.cursed > 0 — Dolohov's curse (purple chains around the platform and a dark glow).
  const LINKS = 16;
  function towerOverlays(g, t, time) {
    if (t.lvUp > 0) { // v2.1 the level-up flourish: a golden ring rising around the ally, sparkles on it
      const p = 1 - t.lvUp / LVUP_DUR, a = Math.sin(p * Math.PI);
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * 0.9; g.strokeStyle = '#ffd97a'; g.lineWidth = 1.6;
      const ry = t.y + 8 - p * 34;
      g.beginPath(); g.ellipse(t.x, ry, 16 - p * 4, 6 - p * 1.5, 0, 0, TAU); g.stroke();
      g.fillStyle = '#fff4c8'; for (let i = 0; i < 5; i++) { const an = time * 4 + i * 1.257; star(g, t.x + Math.cos(an) * (16 - p * 4), ry + Math.sin(an) * (6 - p * 1.5), 1.5, an); }
      g.restore();
    }
    if (t.stone > 0) {
      const c = bodyCache.get(t), k = Math.min(1, t.stone * 3);
      if (c) {
        if (!c.stone) c.stone = newCanvas(GREY_W, GREY_H);
        if (c.stoneT !== c.t) { // re-tint only when the body sprite was redrawn
          const s = c.stone.getContext('2d');
          s.globalCompositeOperation = 'copy'; s.drawImage(c.cv, 0, 0);
          s.globalCompositeOperation = 'source-atop'; s.fillStyle = 'rgba(132,128,120,.82)'; s.fillRect(0, 0, GREY_W, GREY_H);
          s.fillStyle = 'rgba(255,255,255,.08)'; s.fillRect(0, 0, GREY_W, GREY_OY - 40);
          s.globalCompositeOperation = 'source-over';
          c.stoneT = c.t;
        }
        g.globalAlpha = k; g.drawImage(c.stone, t.x - GREY_OX, t.y - GREY_OY); g.globalAlpha = 1;
      }
      g.strokeStyle = `rgba(50,46,40,${(0.8 * k).toFixed(3)})`; g.lineWidth = 1;
      line(g, t.x - 3, t.y - 30, t.x + 1, t.y - 18); line(g, t.x + 1, t.y - 18, t.x - 2, t.y - 8); line(g, t.x + 1, t.y - 18, t.x + 5, t.y - 14);
      g.save(); g.globalCompositeOperation = 'lighter'; glow(g, t.x, t.y - 14, 26, 'rgba(255,230,90,.6)', 0.12 * k); g.restore();
    }
    if (t.cursed > 0) {
      const k = Math.min(1, t.cursed * 2), sp = time * 0.8;
      g.save();
      g.globalCompositeOperation = 'lighter'; glow(g, t.x, t.y - 8, 34, 'rgba(150,50,230,.75)', (0.35 + 0.12 * Math.sin(time * 6)) * k);
      g.globalCompositeOperation = 'source-over'; g.lineWidth = 1.3;
      for (const [cy, rx, ry, dir] of [[t.y + 2, 22, 9, 1], [t.y - 14, 18, 7, -1]]) { // two chain rings, links alternating flat / edge-on
        for (let i = 0; i < LINKS; i++) {
          const a = i / LINKS * TAU + sp * dir, x = t.x + Math.cos(a) * rx, y = cy + Math.sin(a) * ry, front = Math.sin(a) > 0;
          g.strokeStyle = front ? `rgba(190,150,230,${k.toFixed(3)})` : `rgba(90,60,120,${(0.8 * k).toFixed(3)})`;
          g.beginPath(); g.ellipse(x, y, i % 2 ? 2.6 : 1, 1.6, a + Math.PI / 2, 0, TAU); g.stroke();
        }
      }
      g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(210,150,255,${(0.7 * k).toFixed(3)})`;
      for (let i = 0; i < 4; i++) { const a = time * 2 + i * 1.57, r = 16; star(g, t.x + Math.cos(a) * r, t.y - 22 + Math.sin(a * 1.3) * 6, 1.6, a); }
      g.restore();
    }
  }
  const LVUP_DUR = 0.7;
  const RECOIL = { hagrid:3.2, kentaur:2.6, weasley:2.4, kingsley:2, molly:2, grop:0.6, csikocsor:0.4 }; // px of the kick-back per ally
  if (A3) Object.assign(RECOIL, A3.RECOIL);
  function drawTowerBody(g, t, time, sel) {
    const f = FIG[t.k] || FIG.diak;
    const drop = t.drop > 0 ? t.drop : 0;
    const dy = -70 * Math.pow(drop / 0.35, 2);
    let sx = 1, sy = 1;
    if (t.sq > 0) { const k = Math.sin(t.sq / 0.2 * Math.PI); sx = 1 + 0.12 * k; sy = 1 - 0.14 * k; }
    let wind = t.wind > 0 && t.windMax ? 1 - t.wind / t.windMax : 0; // anticipation progress 0..1
    const lu = t.lvUp > 0 ? 1 - t.lvUp / LVUP_DUR : -1; // v2.1 level-up flourish progress 0..1
    let hop = 0;
    if (lu >= 0) { hop = Math.sin(Math.min(1, lu / 0.6) * Math.PI) * 7; if (lu < 0.15) { sx *= 1 + 0.1 * Math.sin(lu / 0.15 * Math.PI); sy *= 1 - 0.12 * Math.sin(lu / 0.15 * Math.PI); } else if (!wind) wind = Math.max(0, Math.sin((lu - 0.15) / 0.85 * Math.PI)) * 0.9; }
    const flinch = t.hurtT > 0 ? Math.sin(t.hurtT / 0.35 * Math.PI * 3) * (t.hurtT / 0.35) * 2.2 : 0; // v2.1 hit reaction: a shudder
    if (wind) { sx *= 1 + 0.05 * wind; sy *= 1 - 0.07 * wind; } // crouch before the strike
    if (drop > 0) g.globalAlpha = 1 - drop / 0.35 * 0.4;
    const lvl = Math.min(4, t.lvl || 1), lift = TOP[lvl].lift;
    g.drawImage(platformSprite(t), t.x - PLAT_OX, t.y + dy - PLAT_OY);
    platformBack(g, t, time, t.x, t.y + dy);
    const aim = t.aim == null ? -0.4 : t.aim, cast = t.cast || 0;
    // release -> recover: right after a shot the figure kicks back against the aim and settles (t.sq runs 0.2 -> 0)
    const rk = t.sq > 0 ? Math.min(1, t.sq / 0.2) * (RECOIL[t.k] || 1.6) : 0;
    const fx = t.x - Math.cos(aim) * rk + flinch, fy = t.y + 8 + dy + lift - Math.min(0, Math.sin(aim)) * rk * 0.4 - hop;
    const pose = { wind, tier:lvl, spec:t.spec, house:HOUSE_PAL[HOUSE_OF[t.k] || 'gr'] };
    const idle = Q > 0 && !t.alert && (t.idle || 0) > 2.5 && !(cast > 0); // no idle extras on low quality
    if (lvl >= 4) { // a soft aura under the master's feet
      g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, fx, fy - 2, 24, t.spec === 'b' ? 'rgba(140,200,255,.7)' : 'rgba(255,200,90,.7)', 0.28 + 0.08 * Math.sin(time * 2.5 + t.x));
      g.restore();
    }
    g.save(); g.translate(fx, fy); g.scale(FS * sx, FS * sy);
    if (A3 && A3.has(t.k)) A3.drawFigure(g, t, time, aim, cast, wind, idle, pose);
    else if (f.custom) {
      if (f.custom === 'hippogriff') {
        if (!t.dive) drawHippogriff(g, time, wind * 0.45, t.alert, pose, idle);
        else { g.fillStyle = 'rgba(160,150,140,.6)'; for (let i = 0; i < 3; i++) ellipse(g, -4 + i * 4, -2, 1.6, 0.8); } // feathers left behind
      } else if (f.custom === 'centaur') drawCentaur(g, time, aim, cast, pose, idle);
      else if (f.custom === 'elves') drawElves(g, time, aim, cast, pose, idle);
      else if (f.custom === 'giant') drawGrop(g, time, aim, cast, pose, idle);
    } else if (f.twins) {
      const tw = lvl >= 3 ? { ...f, robe:t.spec === 'b' ? '#a0206a' : '#3e5a2c', trim:t.spec === 'b' ? '#ffd0f0' : '#a8c878' } : f;
      shadow(g, 0, 1, 9, 3);
      const big = lvl >= 4 ? 1.25 : 1;
      g.fillStyle = '#7a5230'; g.fillRect(-7 * big, -9 * big, 14 * big, 9 * big);
      g.strokeStyle = '#4a3020'; g.lineWidth = 1; g.strokeRect(-7 * big, -9 * big, 14 * big, 9 * big); line(g, -7 * big, -4.5 * big, 7 * big, -4.5 * big);
      g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(2 * big, -9 * big, 5 * big, 9 * big); g.fillStyle = 'rgba(255,220,170,.12)'; g.fillRect(-7 * big, -9 * big, 14 * big, 1.2);
      g.fillStyle = '#c8a060'; for (const nx of [-6, 6]) for (const ny of [-8, -1]) circle(g, nx * big, ny * big, 0.45); // nail heads
      if (lvl >= 2) { g.fillStyle = '#e8c46a'; g.font = 'bold 4px Georgia'; g.textAlign = 'center'; g.fillText('WWW', 0, -1.5 * big); }
      const cols = ['#d33', '#e9b120', '#3a8ad8'];
      if (lvl >= 4) for (let i = 0; i < 4; i++) { g.fillStyle = cols[i % 3]; g.fillRect(-6 + i * 3.2, -16, 1.8, 7); g.fillStyle = '#fff'; poly(g, [[-6 + i * 3.2, -16], [-4.2 + i * 3.2, -16], [-5.1 + i * 3.2, -18.5]]); }
      g.save(); g.translate(0, -9 * big); g.rotate(aim - (wind ? 0.4 * wind : 0));
      for (let i = 0; i < 3; i++) { g.fillStyle = cols[i]; g.fillRect(0, -4 + i * 2.8, 10 - (cast > 0 && i === 1 ? 5 : 0), 2.4); }
      if (wind > 0) { g.globalCompositeOperation = 'lighter'; glow(g, -1, -1.4 + Math.sin(time * 40) * 0.6, 2 + wind * 4, 'rgba(255,200,80,.95)', 0.6 + wind * 0.4); g.globalCompositeOperation = 'source-over'; } // the fuse fizzing
      if (cast > 0) { g.fillStyle = 'rgba(200,195,190,' + (0.5 * Math.min(1, cast * 3)).toFixed(3) + ')'; circle(g, -3 - (0.3 - cast) * 12, -1, 2 + (0.3 - Math.min(0.3, cast)) * 10); } // launch smoke
      g.restore();
      g.save(); g.translate(-11, 0); wizard(g, { ...tw, ph:0 }, aim, cast, time, true, null, pose); g.restore();
      g.save(); g.translate(11, 0); wizard(g, { ...tw, ph:1.7 }, Math.PI - 0.6, 0, time, true, null, { ...pose, wind:0 }); g.restore();
      if (!t.alert) { // one twin juggles three little fireworks while waiting
        for (let i = 0; i < 3; i++) {
          const p = time * 3.2 + i * TAU / 3;
          g.fillStyle = cols[i]; circle(g, 11 + Math.cos(p) * 4, -26 - Math.abs(Math.sin(p)) * 8, 1.4);
        }
      }
    } else {
      if (f.wide) g.scale(f.wide, 1);
      if (f.hare) drawHare(g, time, Math.min(1, cast * 3 + wind));
      if (f.stag) drawStag(g, -13, 2, time, Math.min(1, cast * 3 + wind * 0.6), false);
      if (f.goat) drawGoat(g, -13, 2, time, Math.min(1, cast * 3 + wind * 0.6), cast > 0 ? Math.sin(Math.min(1, cast / 0.4) * Math.PI) : -0.25 * wind);
      if ((f.stag || f.goat || f.hare) && (cast > 0 || wind > 0)) { // silver gathers (wind-up) and bursts (release) round the Patronus
        g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = 'rgba(210,235,255,.7)'; g.lineWidth = 1;
        const r = cast > 0 ? 6 + (1 - Math.min(1, cast / 0.3)) * 16 : 16 - wind * 10; g.globalAlpha = cast > 0 ? Math.min(1, cast * 3) : wind;
        g.beginPath(); g.ellipse(f.hare ? 0 : -13, -6, r, r * 0.45, 0, 0, TAU); g.stroke(); g.restore();
      }
      if (f.books) drawBooks(g, 0, 0, time);
      if (f.pot) drawPot(g, 12, 1, cast, time, lvl);
      if (f.dog && t.alert) drawDog(g, -9, -3, time, true);
      if (t.form === 'cat') drawCat(g, time);
      else {
        g.translate(0, (f.oy || 0) - (f.books && cast > 0 ? Math.sin(cast / 0.3 * Math.PI) * 3 : 0) - (f.books && idle ? Math.abs(Math.sin(time * 4)) * 2 : 0));
        wizard(g, f, idle && IDLE_ARM[t.k] ? IDLE_ARM[t.k](time, aim) : aim, cast, time, false, t.reload, pose);
        if (f.apron) { g.fillStyle = 'rgba(232,216,176,.85)'; g.beginPath(); g.moveTo(-3.2 * f.s, -12 * f.s); g.lineTo(3.2 * f.s, -12 * f.s); g.lineTo(4.4 * f.s, -1 * f.s); g.lineTo(-4.4 * f.s, -1 * f.s); g.closePath(); g.fill(); }
        if (idle) idleProp(g, t, f, time);
      }
    }
    g.restore();
    if (f.dog && !t.alert && !f.custom) { g.save(); g.translate(fx + 15, fy + 3 - lift); g.scale(FS, FS); drawDog(g, 0, 0, time, false); g.restore(); }
    g.globalAlpha = 1;
    platformFront(g, t, time, t.x, t.y + dy, sel);
    if (drop <= 0) abilityProps(g, t, time, t.x, t.y);
    if (f.custom === 'hippogriff' && t.dive) { // flying to / from the target (a fury chain starts where the last strike was)
      const d = t.dive, p = d.phase === 0 ? d.t / (d.fury ? 0.24 : 0.35) : 1 - d.t / 0.45, e = d.e;
      const ox = d.phase === 0 && d.sx != null ? d.sx : t.x, oy = d.phase === 0 && d.sy != null ? d.sy : t.y;
      const tx = e ? e.x : d.tx, ty = e ? e.y : d.ty;
      const x = ox + (tx - ox) * p, y = oy + (ty - oy) * p - Math.sin(p * Math.PI) * 40;
      g.save(); g.translate(x, y); g.scale(FS * (tx < ox ? -1 : 1), FS); drawHippogriff(g, time, 1, true, pose); g.restore();
      if (d.fury) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, x, y - 14, 22, 'rgba(255,120,80,.7)', 0.5); g.restore(); }
      const dx = tx - ox, dy2 = ty - oy, dl = Math.hypot(dx, dy2) || 1, ux = dx / dl * (d.phase === 0 ? 1 : -1), uy = dy2 / dl * (d.phase === 0 ? 1 : -1);
      g.strokeStyle = d.fury ? 'rgba(255,190,150,.55)' : 'rgba(235,235,240,.5)'; g.lineWidth = 1.2; g.lineCap = 'round';
      for (let i = 0; i < 3; i++) { const o = (i - 1) * 7, px = x - uy * o, py = y - 12 + ux * o; line(g, px - ux * 10, py - uy * 10, px - ux * (26 + i * 5), py - uy * (26 + i * 5)); }
    }
  }

  // Animated suits of armour (Piertotum locomotor). Half of them carry a spiked ball on a chain.
  // Summoned allies of the level-4 abilities: a DA student, Fang, a house-elf, a silver stag (and extra armours)
  function drawSummon(g, k, time) {
    const m = easeOut(k.march || 0), x = k.hx + (k.x - k.hx) * m, y = k.hy + (k.y - k.hy) * m;
    const walking = m < 1, fight = k.fight > 0, ph = time * 11 + (k.ph || 0);
    const face = walking ? (k.x >= k.hx ? 1 : -1) : (k.face || -1);
    g.save();
    g.globalAlpha = Math.min(1, (k.life || 1) / 0.4, 0.3 + m * 3);
    g.translate(x, y + 8); g.scale(FS * face, FS);
    const lunge = fight ? Math.max(0, Math.sin(time * 14 + (k.ph || 0))) : 0;
    if (k.look === 'da') { // Dumbledore's Army: students of three houses, the enchanted coin glinting at the chest
      const ap = k.app > 0 ? 1 - k.app / 0.5 : 1;
      if (ap < 1) { g.globalAlpha *= ap; g.scale(0.5 + ap * 0.5, ap); }
      shadow(g, 0, 0, 6, 2.2);
      const lg = walking ? Math.sin(ph) * 2.4 : 0;
      g.strokeStyle = '#1c1b24'; g.lineWidth = 2.2; g.lineCap = 'round'; line(g, -1.5, -6, -1.5 + lg, 0); line(g, 1.5, -6, 1.5 - lg, 0);
      g.translate(lunge * 1.5, 0);
      const sc = DA_SCARF[k.house] || DA_SCARF.gr;
      wizard(g, { s:0.84, robe:'#1c1b24', trim:sc[0], skin:k.ph > 3 ? '#e8c0a0' : '#c89a74', hair:k.ph > 2 ? '#5a3a1e' : k.ph > 1 ? '#c86a2a' : '#2a1a10', hairStyle:k.ph > 4.5 ? 'long' : 'short', scarf:sc, glow:'#bfe0ff', ph:k.ph }, fight ? -0.2 : -0.6, fight ? 0.2 * lunge : 0, time);
      g.fillStyle = '#ffd760'; circle(g, 0.5, -12, 1.1);
      if (Math.sin(time * 3 + k.ph * 2) > 0.92) { g.globalCompositeOperation = 'lighter'; glow(g, 0.5, -12, 5, 'rgba(255,220,120,.9)', 0.9); g.globalCompositeOperation = 'source-over'; }
      if (fight && lunge > 0.8) { g.globalCompositeOperation = 'lighter'; glow(g, 16, -14, 7, 'rgba(160,210,255,.9)', 0.8); }
    } else if (k.look === 'student') {
      shadow(g, 0, 0, 6, 2.2);
      const lg = walking ? Math.sin(ph) * 2.4 : 0;
      g.strokeStyle = '#1c1b24'; g.lineWidth = 2.2; g.lineCap = 'round'; line(g, -1.5, -6, -1.5 + lg, 0); line(g, 1.5, -6, 1.5 - lg, 0);
      g.translate(lunge * 1.5, 0);
      wizard(g, { s:0.82, robe:'#1c1b24', trim:'#7a1f1f', skin:k.ph > 3 ? '#e8c0a0' : '#c89a74', hair:k.ph > 2 ? '#5a3a1e' : '#2a1a10', hairStyle:k.ph > 4 ? 'long' : 'short', scarf:['#8e1b1b', '#d9a520'], glow:'#ff4a3a', ph:k.ph }, fight ? -0.2 : -0.6, fight ? 0.2 * lunge : 0, time);
      if (fight && lunge > 0.8) { g.globalCompositeOperation = 'lighter'; glow(g, 16, -14, 7, 'rgba(255,80,60,.9)', 0.8); }
    } else if (k.look === 'dog') { // Fang lunges and bites
      g.translate(lunge * 4, 0); drawDog(g, 0, 0, walking ? time * 1.2 : time, false);
      if (fight) { g.fillStyle = '#eee'; g.fillRect(8, -9, 1, 1.4); g.fillRect(9.4, -9, 1, 1.4); }
      if (walking) { g.strokeStyle = '#1c1a18'; g.lineWidth = 1.6; const lg = Math.sin(ph) * 2; line(g, -4, -2, -4 + lg, 0); line(g, 4, -2, 4 - lg, 0); }
    } else if (k.look === 'elf' && k.prisoner) { // a prisoner of the manor cellar in rags, a broken chain at the wrist
      shadow(g, 0, 0, 6, 2.2);
      const lg = walking ? Math.sin(ph) * 2.4 : 0;
      g.strokeStyle = '#3a342c'; g.lineWidth = 2.2; g.lineCap = 'round'; line(g, -1.5, -6, -1.5 + lg, 0); line(g, 1.5, -6, 1.5 - lg, 0);
      g.translate(lunge * 1.5, 0);
      wizard(g, { s:0.84, robe:'#5a5448', trim:'#3a342c', skin:(k.ph || 0) > 3 ? '#d8b898' : '#c8a07c', hair:'#6a6058', hairStyle:'long', beard:(k.ph || 0) > 2 ? '#6a6058' : null, ph:k.ph }, fight ? -0.2 : -0.6, fight ? 0.2 * lunge : 0, time);
      g.strokeStyle = '#8a8a90'; g.lineWidth = 1.1; g.setLineDash([2, 1.5]); line(g, 5, -12, 9, -9 + lunge * 2); g.setLineDash([]);
    } else if (k.look === 'elf') {
      shadow(g, 0, 0, 4, 1.5);
      const bob = walking ? Math.abs(Math.sin(ph)) * 2 : lunge * 1.5;
      g.translate(0, -bob);
      g.fillStyle = '#e8e0d0'; poly(g, [[-3, -9], [3, -9], [3.5, -2.5], [-3.5, -2.5]]);
      g.fillStyle = 'rgba(90,70,40,.25)'; poly(g, [[0.5, -9], [3, -9], [3.5, -2.5], [1, -2.5]]); // the pillowcase in shadow
      g.strokeStyle = '#b8a890'; g.lineWidth = 0.6; line(g, -2.6, -6, 2.8, -6.4);
      g.strokeStyle = '#b8a890'; g.lineWidth = 1.3; line(g, -1.2, -3, -1.4 - (walking ? Math.sin(ph) : 0), 0); line(g, 1.2, -3, 1.4 + (walking ? Math.sin(ph) : 0), 0);
      g.fillStyle = '#c8b8a0'; circle(g, 0, -12, 3.4);
      poly(g, [[-2.5, -13], [-8, -15], [-2.5, -11]]); poly(g, [[2.5, -13], [8, -15], [2.5, -11]]);
      g.fillStyle = '#5a8acc'; circle(g, -1.2, -12.3, 1); circle(g, 1.2, -12.3, 1);
      g.fillStyle = '#a84a3a'; g.beginPath(); g.arc(0, -14, 3.3, Math.PI, TAU); g.fill();
      g.save(); g.translate(3, -8); g.rotate(fight ? -1.2 + lunge * 2 : -0.4);
      if ((k.ph || 0) % 2 > 1) { g.strokeStyle = '#3a3a40'; g.lineWidth = 1.2; line(g, 0, 0, 0, -4); g.fillStyle = '#2a2a30'; circle(g, 0, -7, 3.2); g.fillStyle = '#4a4a54'; circle(g, -0.6, -7.6, 1.8); } // a frying pan
      else { g.strokeStyle = '#5a3a20'; g.lineWidth = 1; line(g, 0, 0, 0, -3); g.fillStyle = '#d8dce4'; g.fillRect(-0.5, -7, 3, 4); g.fillStyle = '#9aa0ac'; g.fillRect(1.6, -7, 0.9, 4); } // a cleaver
      g.restore();
      if (fight && lunge > 0.85) { g.globalCompositeOperation = 'lighter'; glow(g, 6, -12, 5, 'rgba(255,240,200,.9)', 0.7); g.globalCompositeOperation = 'source-over'; }
    } else if (k.look === 'stag') {
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha *= 0.5 + 0.15 * Math.sin(time * 3);
      g.drawImage(glowSprite('rgba(180,220,255,.8)'), -22, -6, 44, 12); g.restore();
      drawStag(g, 0, 0, time, 0.7 + 0.3 * lunge, walking, 1.1);
    } else { // an extra suit of armour
      g.restore(); g.save(); g.globalAlpha = Math.min(1, (k.life || 1) / 0.4);
      drawArmour(g, k, time); g.restore(); return;
    }
    g.restore();
  }
  const DA_SCARF = { gr:['#8e1b1b', '#d9a520'], ho:['#1e3a7a', '#b08d57'], hu:['#d9a520', '#1a1a1a'] };
  function drawKnight(g, k, time) {
    if (A3 && A3.drawKnight(g, k, time)) return;
    if (k.temp) { drawSummon(g, k, time); return; }
    drawArmour(g, k, time);
  }
  function drawArmour(g, k, time) {
    if (k.hp <= 0) {
      g.fillStyle = '#6e6a62'; for (let i = 0; i < 5; i++) ellipse(g, k.x - 8 + i * 4, k.y + 7 - (i % 2) * 2, 3, 2);
      g.fillStyle = '#8a867c'; ellipse(g, k.x + 3, k.y + 3, 4, 3);
      return;
    }
    const m = k.march == null ? 1 : easeOut(k.march);
    const x = k.hx != null ? k.hx + (k.x - k.hx) * m : k.x, y = k.hy != null ? k.hy + (k.y - k.hy) * m : k.y;
    const walking = m < 1;
    const ph = time * 10;
    const swing = k.fight > 0 ? Math.sin(time * 18) : 0;
    g.save(); g.translate(x, y + 8); g.scale(FS * (x < k.x - 1 ? 1 : x > k.x + 1 ? -1 : 1), FS * Math.min(1, k.rise == null ? 1 : 0.3 + k.rise * 0.7));
    shadow(g, 0, 0, 9, 3);
    g.fillStyle = '#7d7a72';
    const lg = walking ? Math.sin(ph) * 2.5 : 0;
    g.fillRect(-4 + lg, -8, 3, 8); g.fillRect(1 - lg, -8, 3, 8);
    g.fillStyle = '#9a968c'; g.beginPath(); g.moveTo(-6, -20); g.lineTo(6, -20); g.lineTo(5, -8); g.lineTo(-5, -8); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(-5, -19, 3, 10);
    g.fillStyle = '#b5b1a6'; g.fillRect(-6, -21, 12, 2);
    g.fillStyle = '#8a867c'; g.beginPath(); g.arc(0, -25, 5, Math.PI, TAU); g.lineTo(5, -22); g.lineTo(-5, -22); g.closePath(); g.fill();
    g.fillStyle = '#222'; g.fillRect(-3, -25, 6, 1.2);
    g.fillStyle = '#c33'; g.beginPath(); g.moveTo(0, -30); g.quadraticCurveTo(-4 + Math.sin(time * 6) * 1.5, -34, -7, -31); g.lineTo(0, -29); g.fill(); // plume
    g.fillStyle = '#8b1c1c'; g.beginPath(); g.moveTo(-10, -18); g.lineTo(-4, -18); g.lineTo(-4, -11); g.lineTo(-7, -8); g.lineTo(-10, -11); g.closePath(); g.fill();
    g.fillStyle = '#d9a520'; g.fillRect(-7.6, -16, 1.2, 6);
    if (k.flail) {
      const a = time * (k.fight > 0 ? 12 : 3);
      const bx = 7 + Math.cos(a) * 8, by = -18 + Math.sin(a) * 4;
      g.strokeStyle = '#555'; g.lineWidth = 0.8; line(g, 6, -16, bx, by);
      g.fillStyle = '#4a4a4a'; circle(g, bx, by, 2.6);
      g.strokeStyle = '#4a4a4a'; for (let i = 0; i < 6; i++) { const s2 = i * Math.PI / 3; line(g, bx, by, bx + Math.cos(s2) * 4, by + Math.sin(s2) * 4); }
    } else {
      g.save(); g.translate(6, -16); g.rotate(-0.6 + swing * 0.9);
      g.strokeStyle = '#cfd3d8'; g.lineWidth = 2; line(g, 0, 0, 0, -12);
      g.strokeStyle = '#6a4a20'; g.lineWidth = 2.5; line(g, -3, 0, 3, 0);
      g.restore();
    }
    g.restore();
  }

  /* ----- Enemies ----- */
  // Two-segment legs with a walk cycle that has weight: the swinging leg bends at the knee and lifts its foot,
  // the planted one stays straight; dark boots with a lighter sole edge
  function legs(g, ph, color, spread) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 0; i < 2; i++) {
      const p = ph + i * Math.PI, sw = Math.sin(p) * 3.4, lift = Math.max(0, Math.cos(p)) * 1.8, hx = (i ? spread : -spread);
      const fx = hx + sw, fy = -lift, kx = hx + sw * 0.45 + (lift > 0.2 ? 1.1 : 0), ky = -3.8 - lift * 0.5;
      g.strokeStyle = color; g.lineWidth = 2.4; g.beginPath(); g.moveTo(hx, -7.5); g.lineTo(kx, ky); g.lineTo(fx, fy - 0.6); g.stroke();
      g.fillStyle = '#0c0a0a'; ellipse(g, fx + 0.9, fy - 0.3, 1.9, 1.05);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(fx - 0.6, fy + 0.3, 2.8, 0.45);
    }
  }
  function deathEater(g, e, ph, time) {
    legs(g, ph, '#111', 2);
    const sp = strikePose(e, time), bob = -Math.abs(Math.cos(ph)) * 1.2, sw = Math.sin(ph);
    g.save(); g.translate(0, -2); g.rotate(-sp.wind * 0.08 + sp.hit * 0.12); g.translate(0, 2); // leans back, then into the curse
    // back arm swinging against the stride
    g.strokeStyle = '#0a0a0e'; g.lineWidth = 2.6; g.lineCap = 'round'; line(g, -1, -15 + bob, -4 - sw * 2.5, -8 + bob);
    // v2.1 a long flowing cloak streaming behind the stride, its ragged hem fluttering (two layers for depth)
    const fl = Math.sin(ph * 2) * 1.5, fw = Math.sin(time * 7) * 2;
    g.fillStyle = '#08080b';
    g.beginPath(); g.moveTo(-3, -19 + bob); g.quadraticCurveTo(-13, -15 + fw, -18 - fl, -6 + Math.sin(time * 5) * 2);
    for (let i = 1; i <= 4; i++) g.lineTo(-18 - fl + i * 2.6, -6 + Math.sin(time * 5) * 2 + ((i % 2) ? 3.2 : 0.4) + i * 0.9);
    g.lineTo(-7, 0); g.closePath(); g.fill();
    g.fillStyle = '#121217';
    g.beginPath(); g.moveTo(-4, -16 + bob); g.quadraticCurveTo(-12, -12 + Math.sin(time * 7) * 2, -14, -4 + Math.sin(time * 6) * 2); g.lineTo(-8, -3); g.closePath(); g.fill(); // cloak tail
    g.strokeStyle = 'rgba(150,150,175,.16)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-4, -17 + bob); g.quadraticCurveTo(-11, -12 + fw * 0.6, -15 - fl, -5); g.stroke(); // a fold catching the light
    g.beginPath(); g.moveTo(-4.5, -18 + bob); g.quadraticCurveTo(-8, -8, -9.5, -0.5);
    for (let i = 0; i <= 7; i++) g.lineTo(-9.5 + i * 2.7, -0.5 + ((i % 2) ? 2.2 : 0) + Math.sin(time * 8 + i) * 0.8);
    g.quadraticCurveTo(7, -8, 4.5, -18 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(120,120,140,.25)'; g.beginPath(); g.moveTo(-4.5, -18 + bob); g.quadraticCurveTo(-8, -8, -9, -2); g.lineTo(-6, -2); g.quadraticCurveTo(-5, -10, -2, -18 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.moveTo(1.5, -17 + bob); g.quadraticCurveTo(5.5, -9, 6.5, -2); g.lineTo(9, -2); g.quadraticCurveTo(7, -8, 4.5, -18 + bob); g.closePath(); g.fill(); // robe folds in shadow
    g.strokeStyle = 'rgba(150,150,170,.18)'; g.lineWidth = 0.6; line(g, -2, -14 + bob, -4, -3); line(g, 1, -14 + bob, 1.5, -3);
    g.fillStyle = '#0c0c10'; circle(g, 0, -22 + bob, 5.3);
    // v2.1 the pointed hood: its peak droops back, a deep shadow inside around the mask
    g.beginPath(); g.moveTo(-5.2, -21 + bob); g.quadraticCurveTo(-5, -28 + bob, -2.5, -30 + bob); g.quadraticCurveTo(-5.5, -29.5 + bob, -6.5, -26 + bob); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(-4.5, -24 + bob); g.quadraticCurveTo(-1, -30.5 + bob, 4.5, -25 + bob); g.lineTo(5.3, -22 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(140,140,170,.22)'; g.beginPath(); g.arc(0, -22 + bob, 5.3, Math.PI * 1.05, Math.PI * 1.6); g.lineTo(0, -22 + bob); g.fill(); // hood rim
    g.fillStyle = '#030305'; ellipse(g, 2, -21.6 + bob, 3.7, 4.3);
    g.fillStyle = '#c9ccd2'; ellipse(g, 1.8, -21.5 + bob, 3, 3.6);
    g.fillStyle = 'rgba(255,255,255,.55)'; ellipse(g, 1, -23 + bob, 1, 1.4);
    g.fillStyle = 'rgba(40,40,52,.35)'; ellipse(g, 2.6, -20.4 + bob, 1.6, 2.2); // the mask's shaded cheek
    g.fillStyle = '#222'; circle(g, 2.6, -22.5 + bob, 0.7); circle(g, 0.6, -22.5 + bob, 0.7);
    g.strokeStyle = '#8a8d94'; g.lineWidth = 0.4; line(g, 1.8, -24.5 + bob, 1.8, -19 + bob);
    // the silver filigree of the mask: curls over the brow and down the cheeks
    g.strokeStyle = 'rgba(120,124,136,.9)'; g.lineWidth = 0.35;
    g.beginPath(); g.arc(0.4, -23.6 + bob, 1.2, Math.PI, Math.PI * 1.9); g.stroke();
    g.beginPath(); g.arc(3.2, -23.6 + bob, 1.2, Math.PI * 1.1, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(0, -21 + bob); g.quadraticCurveTo(-0.6, -19.6 + bob, 0.6, -19 + bob); g.stroke();
    g.beginPath(); g.moveTo(3.6, -21 + bob); g.quadraticCurveTo(4.2, -19.6 + bob, 3, -19 + bob); g.stroke();
    const ax = 7 - sp.wind * 3 + sp.hit * 3, ay = -12 + bob - sp.wind * 9 + sp.hit * 2; // the wand hand: up over the shoulder, then thrust
    const wx = ax + 6 - sp.wind * 3 + sp.hit * 1.5, wy = ay - 2 - sp.wind * 4 + sp.hit * 1.5;
    g.strokeStyle = '#18181e'; g.lineWidth = 3; line(g, 1, -15 + bob, ax, ay);
    g.fillStyle = '#c9ccd2'; circle(g, ax, ay, 1); // the pale hand
    g.strokeStyle = '#2a1a10'; g.lineWidth = 1.2; line(g, ax, ay, wx, wy);
    glow(g, wx, wy, 4 + sp.hit * 6, 'rgba(90,255,120,.6)', 0.5 + Math.sin(time * 6) * 0.3 + sp.hit * 0.4);
    g.restore();
  }
  function bellatrix(g, e, ph, time) {
    const sp = strikePose(e, time), duel = e.blocked > 0 && !(e.stun > 0);
    legs(g, duel ? Math.PI / 2 : ph, '#111', duel ? 3 : 2.2); // planted wide in the duel
    const bob = duel ? 1 : -Math.abs(Math.cos(ph)) * 1.2;
    g.save(); if (duel) { g.translate(0, -3); g.rotate(0.12 - sp.wind * 0.16 + sp.hit * 0.2); g.translate(0, 3); } // crouched forward, rocks back, lunges
    g.fillStyle = '#16121a';
    g.beginPath(); g.moveTo(-4, -16 + bob); g.lineTo(-11, -1);
    for (let i = 0; i <= 8; i++) g.lineTo(-11 + i * 2.75, -1 + ((i % 2) ? 2.2 : 0) + Math.sin(time * 9 + i) * 0.7);
    g.lineTo(4, -16 + bob); g.closePath(); g.fill();
    g.fillStyle = '#2a2030'; g.beginPath(); g.moveTo(-4.5, -24 + bob); g.lineTo(4.5, -24 + bob); g.lineTo(3.5, -15 + bob); g.lineTo(-3.5, -15 + bob); g.closePath(); g.fill();
    g.strokeStyle = '#4a3a56'; g.lineWidth = 0.6; for (let i = 0; i < 4; i++) line(g, -3, -22 + i * 2 + bob, 3, -22 + i * 2 + bob);
    // Wild, long curly hair: a cloud around the back of the head falling to the shoulders
    g.fillStyle = '#0d0a0a';
    for (let i = 0; i < 16; i++) {
      const an = Math.PI * 0.55 + i / 15 * Math.PI * 1.45;
      circle(g, 0.3 + Math.cos(an) * 5.4 + Math.sin(time * 3 + i) * 0.4, -29.5 + bob + Math.sin(an) * 5, 2.2);
    }
    for (let i = 0; i < 6; i++) circle(g, -4.2 - (i % 2) * 1.6 + Math.sin(time * 2.5 + i) * 0.5, -27 + bob + i * 1.9, 2);
    for (let i = 0; i < 4; i++) circle(g, 4.6 + (i % 2) * 0.8, -26.5 + bob + i * 1.6, 1.6);
    g.fillStyle = '#e9dcd2'; circle(g, 0.8, -29 + bob, 4.3);
    g.fillStyle = '#1a1a1a'; circle(g, 2.6, -29.5 + bob, 0.7); circle(g, 0.2, -29.5 + bob, 0.7);
    g.fillStyle = '#5a1020';
    if (e.talk > 0) ellipse(g, 1.8, -26.4 + bob, 1.4, 1 + Math.abs(Math.sin(time * 20)) * 0.8); else g.fillRect(0.5, -26.6 + bob, 2.5, 0.8);
    const raise = Math.sin(time * 4) * 0.3;
    if (duel) { // off-hand flung back for balance, wand arm levelled at the defender
      g.strokeStyle = '#e9dcd2'; g.lineWidth = 2; g.beginPath(); g.moveTo(-3, -22 + bob); g.quadraticCurveTo(-8, -25 + bob, -9 - sp.hit * 2, -30 + bob + sp.wind * 2); g.stroke();
      const hx = 10 - sp.wind * 4 + sp.hit * 4, hy = -23 + bob - sp.wind * 8 + sp.hit * 2, wx = hx + 6 - sp.wind * 4 + sp.hit * 2, wy = hy - 1 - sp.wind * 4 + sp.hit;
      g.strokeStyle = '#e9dcd2'; g.lineWidth = 2.2; line(g, 3, -22 + bob, hx, hy);
      g.strokeStyle = '#2a1a10'; g.lineWidth = 1.2; line(g, hx, hy, wx, wy);
      glow(g, wx, wy, 8 + sp.hit * 8, 'rgba(120,255,140,.75)', 0.75 + sp.hit * 0.25);
      if (sp.hit > 0.3) { g.strokeStyle = 'rgba(170,255,180,' + (sp.hit * 0.7).toFixed(3) + ')'; g.lineWidth = 0.8; line(g, wx, wy, wx + 6, wy + 0.5); } // the jet leaving the wand
    } else {
      g.strokeStyle = '#e9dcd2'; g.lineWidth = 2.2; line(g, 3, -22 + bob, 9, -27 + bob + raise * 4);
      g.strokeStyle = '#2a1a10'; g.lineWidth = 1.2; line(g, 9, -27 + bob + raise * 4, 14, -32 + bob + raise * 4);
      glow(g, 14, -32 + bob + raise * 4, 8, 'rgba(120,255,140,.75)', 0.75);
    }
    g.restore();
  }
  // Strike pose of a blocked enemy for the figure itself: wind 0..1 (pulling back), hit 0..1 (the release), 0 when walking
  function strikePose(e, time) {
    if (!(e.blocked > 0) || e.stun > 0 || e.dead) return { wind:0, hit:0 };
    const q = meleePhase(e, time);
    return { wind:q < 0.55 ? q / 0.55 : q < 0.68 ? 1 - (q - 0.55) / 0.13 : 0, hit:q >= 0.55 && q < 0.8 ? Math.sin((q - 0.55) / 0.25 * Math.PI) : 0 };
  }
  function werewolf(g, e, ph, time) {
    const gal = Math.sin(ph * 1.3), bob = -Math.abs(Math.cos(ph * 1.3)) * 2, sp = strikePose(e, time || 0);
    g.save(); g.translate(0, -9); g.rotate(gal * 0.07 - sp.wind * 0.22 + sp.hit * 0.12); g.translate(0, 9); // rocks with the gallop; rears up before the bite
    g.translate(0, -9); g.scale(1 + gal * 0.05, 1 - gal * 0.04); g.translate(0, 9); // the spine stretches and gathers
    g.lineCap = 'round';
    // far legs darker, near legs lighter; each leg bends at the hock
    const leg = (hx, ph2, col) => { const k = Math.sin(ph2); g.strokeStyle = col; g.lineWidth = 2.6; g.beginPath(); g.moveTo(hx, -8 + bob); g.lineTo(hx + k * 2.5 - 1, -4 + bob * 0.4); g.lineTo(hx + k * 4.5, -Math.max(0, Math.cos(ph2)) * 1.6); g.stroke(); };
    leg(-6, ph * 1.3 + Math.PI, '#3e362e'); leg(7, ph * 1.3 + 0.6, '#3e362e');
    leg(-5, ph * 1.3, '#4b4238'); leg(8, ph * 1.3 + Math.PI + 0.6, '#4b4238');
    g.fillStyle = '#5e5446'; ellipse(g, 0, -11 + bob, 11, 5.5);
    g.fillStyle = '#8a7e6a'; ellipse(g, 2, -8.5 + bob, 6, 2); // paler belly
    g.fillStyle = '#6e6453'; ellipse(g, -1, -13 + bob, 8, 3);
    g.fillStyle = 'rgba(0,0,0,.18)'; ellipse(g, -6, -10 + bob, 3.6, 3.4); ellipse(g, 7, -10.5 + bob, 3, 3.2); // haunch and shoulder muscles
    g.fillStyle = '#4b4238'; poly(g, [[3, -16 + bob], [9, -21 + bob], [12, -15 + bob], [7, -12 + bob]]); // the shaggy mane over the shoulders
    g.strokeStyle = 'rgba(160,150,130,.35)'; g.lineWidth = 0.5; for (let i = 0; i < 4; i++) line(g, 4 + i * 1.6, -15.5 + bob, 5 + i * 1.8, -19.5 + bob);
    g.strokeStyle = '#4b4238'; g.lineWidth = 0.8; for (let i = 0; i < 6; i++) line(g, -6 + i * 2.2, -15.5 + bob, -7 + i * 2.2, -17.5 + bob); // bristling fur
    g.strokeStyle = '#5e5446'; g.lineWidth = 3; g.beginPath(); g.moveTo(-10, -12 + bob); g.quadraticCurveTo(-16, -16 + bob + gal * 2, -18, -10 + bob); g.stroke();
    const jaw = 1 + sp.hit * 2.6; // the jaw gapes on the bite
    g.translate(sp.hit * 3, 0);
    g.fillStyle = '#5e5446'; ellipse(g, 11, -16 + bob, 5, 4.2);
    g.beginPath(); g.moveTo(14, -18 + bob); g.lineTo(20, -15 + bob); g.lineTo(14, -13 + bob); g.closePath(); g.fill();
    g.fillStyle = '#4b4238'; g.beginPath(); g.moveTo(14, -14 + bob); g.lineTo(19, -14 + bob + jaw); g.lineTo(14, -12 + bob + jaw * 0.5); g.closePath(); g.fill(); // lower jaw
    if (sp.hit > 0.2) { g.fillStyle = '#5a1010'; poly(g, [[14.5, -14 + bob], [19, -14.6 + bob], [18.6, -14 + bob + jaw * 0.9]]); }
    g.fillStyle = '#5e5446'; g.beginPath(); g.moveTo(8, -19 + bob); g.lineTo(9, -24 + bob); g.lineTo(11, -19.5 + bob); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(11, -19.5 + bob); g.lineTo(13, -24 + bob); g.lineTo(14, -19 + bob); g.closePath(); g.fill();
    g.fillStyle = '#1a1210'; circle(g, 19.6, -15.2 + bob, 0.9); // nose
    g.fillStyle = '#fff0a0'; circle(g, 13, -17.5 + bob, 0.8);
    glow(g, 13, -17.5 + bob, 3, 'rgba(255,210,60,.9)', 0.9);
    g.fillStyle = '#eee'; g.fillRect(16, -14.6 + bob, 1, 1.3); g.fillRect(18, -14.8 + bob, 1, 1.2);
    g.restore();
  }
  function spider(g, e, ph, time) {
    const sp = strikePose(e, time || 0);
    g.lineCap = 'round';
    for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) {
      // v2.1 an alternating tetrapod gait: L1 R2 L3 R4 swing together while the other four push, each leg lifted on its swing
      const lp = ph * 2 + (((i + (sd > 0 ? 1 : 0)) & 1) ? Math.PI : 0) + i * 0.3;
      const w = Math.sin(lp) * 2.6, lift = Math.max(0, Math.cos(lp)) * 2;
      const bx = -3 + i * 2.6, kx = bx - 3 + i * 1.5 + w, ky = -9 + sd * 5;
      let fx = kx + (i - 1.5) * 2.5, fy = -1 + sd * 2 - lift;
      if (i === 3 && sp.wind + sp.hit > 0) { fx += 3 * sp.hit; fy -= 7 * sp.wind + 3 * sp.hit; } // the front legs rear up, then stab
      g.strokeStyle = sd > 0 ? '#1a1410' : '#120e0b'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(bx, -5); g.lineTo(kx, ky - 3); g.stroke();
      g.lineWidth = 1.1; g.beginPath(); g.moveTo(kx, ky - 3); g.lineTo(fx, fy); g.stroke();
      g.fillStyle = '#2e241c'; circle(g, kx, ky - 3, 0.8); // the knee joint
      g.strokeStyle = 'rgba(120,100,80,.5)'; g.lineWidth = 0.4; line(g, (bx + kx) / 2, (ky - 8) / 2, (bx + kx) / 2 - 0.6, (ky - 8) / 2 - 1.2); // a bristle
      for (let j = 1; j <= 2; j++) { const tx = kx + (fx - kx) * j / 3, ty = ky - 3 + (fy - ky + 3) * j / 3; line(g, tx, ty, tx - 0.9, ty - 0.7); } // hairs on the shin
    }
    const ab = Math.sin(ph * 4) * 0.6; // the abdomen pulses with the scuttle
    g.fillStyle = '#231a14'; ellipse(g, -5, -7 + ab, 6.5, 5);
    g.fillStyle = '#3a2a1e'; ellipse(g, -6, -9 + ab, 3, 2);
    g.fillStyle = 'rgba(150,120,90,.35)'; for (let i = 0; i < 3; i++) ellipse(g, -8 + i * 2.6, -6 + ab + (i % 2), 0.9, 0.6); // hourglass-like markings
    g.strokeStyle = '#3a2c20'; g.lineWidth = 0.6; for (let i = 0; i < 7; i++) { const a = i * 0.9; line(g, -5 + Math.cos(a) * 6, -7 + Math.sin(a) * 4.6, -5 + Math.cos(a) * 7.8, -7 + Math.sin(a) * 6); }
    g.strokeStyle = 'rgba(90,72,56,.7)'; g.lineWidth = 0.4; // v2.1 a coarse hairy coat over the abdomen, bristling with the scuttle
    for (let i = 0; i < 14; i++) { const a = Math.PI * 0.9 + i / 13 * Math.PI * 1.25, r = 6.3 + (i % 2) * 0.6; line(g, -5 + Math.cos(a) * r, -7 + ab + Math.sin(a) * r * 0.77, -5 + Math.cos(a) * (r + 1.4), -7 + ab + Math.sin(a) * (r + 1.4) * 0.77 - 0.3); }
    g.fillStyle = '#1d1511'; ellipse(g, 3, -6, 4, 3.4);
    g.fillStyle = '#ff3030'; for (let i = 0; i < 4; i++) circle(g, 5 + (i % 2), -7.5 + i * 0.9, 0.6);
    g.fillStyle = '#c01818'; circle(g, 3.6, -8.3, 0.45); circle(g, 4, -6, 0.45); // the smaller side eyes
    g.fillStyle = 'rgba(255,255,255,.6)'; circle(g, 4.8, -7.8, 0.2); circle(g, 5.8, -6.9, 0.2);
    const pin = Math.sin(ph * 3) * 0.6; // clicking pincers
    g.strokeStyle = '#3a2a1e'; g.lineWidth = 1; line(g, 6.5, -5, 8.4, -3.2 - pin); line(g, 6, -4.6, 7.4, -2.4 + pin);
    g.fillStyle = 'rgba(255,255,255,.25)'; ellipse(g, 2, -7.6, 1.4, 0.8);
  }
  function inferus(g, e, ph) {
    const sh = Math.sin(ph * 0.7) * 2;
    g.save(); g.rotate(sh * 0.03);
    legs(g, ph * 0.7, '#8a96a0', 1.8);
    g.fillStyle = '#5a6068'; g.beginPath(); g.moveTo(-4, -17); g.lineTo(-5, -4);
    for (let i = 0; i <= 5; i++) g.lineTo(-5 + i * 2, -4 + ((i % 2) ? 3 : 0));
    g.lineTo(4, -17); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.3)'; poly(g, [[1, -17], [4, -17], [5, -4], [1, -2]]);
    g.strokeStyle = '#3e444c'; g.lineWidth = 0.7; line(g, -3, -12, -4, -3); line(g, 0, -10, 1, -1); // wet rags
    g.fillStyle = '#9aa6b0'; poly(g, [[-2.6, -16.6], [1.6, -16.6], [1, -12.6], [-2, -12.6]]); // the chest showing through the torn rags
    g.strokeStyle = 'rgba(60,70,80,.55)'; g.lineWidth = 0.5; for (let i = 0; i < 3; i++) line(g, -2.2, -15.8 + i * 1.1, 1.2, -15.6 + i * 1.1); // ribs
    g.fillStyle = 'rgba(160,200,220,.55)'; const dr = (ph * 0.35) % 1; circle(g, -4.6, -4 + dr * 4, 0.5); circle(g, 3.6, -3 + ((dr + 0.5) % 1) * 3, 0.45); // dripping lake water
    circle(g, -1, -2 + ((dr + 0.25) % 1) * 3, 0.4); circle(g, 9, -12 + ((dr + 0.7) % 1) * 5, 0.4); // v2.1 more drips: off the rags and the fingers
    g.strokeStyle = 'rgba(200,230,245,.35)'; g.lineWidth = 0.5; line(g, -3.6, -15, -4.3, -6); line(g, 3, -15.5, 3.6, -8); // the wet sheen on the rags
    // arms stretched forward, groping; bony fingers
    const spI = strikePose(e, e._t || 0), ra = Math.sin(ph * 0.9) * 1.2 - spI.wind * 4 + spI.hit * 3; // arms rise, then claw down
    g.strokeStyle = '#8a96a0'; g.lineWidth = 1.8; line(g, -1, -15, 8, -12 - sh * 0.3 + ra);
    g.strokeStyle = '#aab6c0'; g.lineWidth = 2; line(g, 2, -15, 10, -14 + sh * 0.3 - ra);
    g.lineWidth = 0.6; for (let i = -1; i <= 1; i++) line(g, 10, -14 + sh * 0.3 - ra, 12.4, -14.4 + i * 1.1 + sh * 0.3 - ra);
    g.save(); g.translate(0.5, -19); g.rotate(Math.sin(ph * 0.35) * 0.18); g.translate(-0.5, 19); // lolling head
    g.fillStyle = '#b6c2cc'; circle(g, 0.5, -21, 4.2);
    g.fillStyle = 'rgba(40,50,60,.35)'; g.beginPath(); g.arc(0.5, -21, 4.2, -0.2, Math.PI * 0.9); g.fill();
    g.strokeStyle = '#3a4048'; g.lineWidth = 0.8; for (let i = 0; i < 4; i++) line(g, -3 + i * 1.2, -24.6, -3.6 + i * 1.3, -19.5 + (i % 2)); // lank wet hair
    g.fillStyle = 'rgba(235,250,255,.45)'; ellipse(g, -0.6, -23.2, 1.6, 0.9); // the clammy shine of the pale skin
    glow(g, 2.4, -21.6, 2.4, 'rgba(220,255,255,.9)', 0.9); glow(g, 0, -21.6, 2.4, 'rgba(220,255,255,.9)', 0.9);
    g.fillStyle = '#2a3036'; g.fillRect(-0.4, -18.6, 3, 0.8);
    g.restore();
    g.restore();
  }
  function troll(g, e, ph, time, scale, palette) {
    const p = palette || { skin:'#7d8a66', dark:'#56603f', cloth:'#5a4630' };
    const sw = Math.sin(ph * 0.6) * 3, bob = -Math.abs(Math.cos(ph * 0.6)) * 1.5;
    g.save(); g.scale(scale, scale);
    g.rotate(Math.sin(ph * 0.6) * 0.045); // heavy side-to-side lumber
    // Legs and feet
    g.strokeStyle = p.dark; g.lineWidth = 4.6; g.lineCap = 'round';
    line(g, -3, -8, -3 + sw, 0); line(g, 3, -8, 3 - sw, 0);
    g.fillStyle = p.dark; ellipse(g, -2 + sw, 0.4, 2.8, 1.4); ellipse(g, 4 - sw, 0.4, 2.8, 1.4);
    g.fillStyle = '#d8ccb0'; for (const fx of [-2 + sw, 4 - sw]) { circle(g, fx + 2, 0.2, 0.45); circle(g, fx + 1, 0.8, 0.4); } // horny toenails
    // Back arm swinging
    g.strokeStyle = shade(p.skin, -0.2); g.lineWidth = 3.6;
    line(g, -5, -20 + bob, -8 - sw * 0.7, -10 + bob);
    g.fillStyle = shade(p.skin, -0.2); circle(g, -8 - sw * 0.7, -9.5 + bob, 1.9);
    // Pear-shaped body
    g.fillStyle = p.skin;
    g.beginPath(); g.moveTo(-5, -25 + bob); g.quadraticCurveTo(-12, -15 + bob, -8, -7 + bob); g.quadraticCurveTo(0, -4 + bob, 8, -7 + bob); g.quadraticCurveTo(12, -15 + bob, 5, -25 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.1)'; ellipse(g, -3, -16 + bob, 3.5, 5);
    g.fillStyle = 'rgba(0,0,0,.2)'; ellipse(g, 5, -14 + bob, 3.5, 7);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.6; g.beginPath(); g.arc(1, -13 + bob, 3, 0.2, Math.PI - 0.2); g.stroke(); // belly fold
    g.fillStyle = shade(p.skin, -0.14); for (const [wx, wy] of [[-5, -18], [-2, -21], [4, -19], [-6, -12]]) circle(g, wx, wy + bob, 0.7); // warts
    g.fillStyle = 'rgba(255,255,255,.1)'; for (const [wx, wy] of [[-5.2, -18.3], [-2.2, -21.3]]) circle(g, wx, wy + bob, 0.3);
    if (p.hide) { // giant: animal hide over one shoulder
      g.fillStyle = p.hide; g.beginPath(); g.moveTo(-6, -24 + bob); g.lineTo(3, -25 + bob); g.lineTo(-2, -14 + bob); g.lineTo(-8, -12 + bob); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 4; i++) circle(g, -5 + i * 2, -21 + bob + i * 2, 0.7);
    }
    // Loincloth
    g.fillStyle = p.cloth;
    g.beginPath(); g.moveTo(-8, -10 + bob); g.lineTo(8, -10 + bob); g.lineTo(6, -4 + bob); g.lineTo(3, -6 + bob); g.lineTo(0, -3 + bob); g.lineTo(-4, -6 + bob); g.lineTo(-7, -4 + bob); g.closePath(); g.fill();
    g.fillStyle = '#3a2a1a'; g.fillRect(-8, -11 + bob, 16, 1.6);
    // Small head sunk between the shoulders
    const hy = -27 + bob;
    g.fillStyle = p.skin; ellipse(g, 2, hy, 4.4, 4);
    g.fillStyle = shade(p.skin, -0.15); ellipse(g, -1.8, hy - 0.5, 1.3, 2.1); // ear
    g.fillStyle = p.dark; ellipse(g, 3.4, hy - 2, 3.4, 1.1); // heavy brow
    g.fillStyle = '#f0d050'; circle(g, 4.2, hy - 0.6, 0.9);
    g.fillStyle = '#111'; circle(g, 4.6, hy - 0.6, 0.45);
    g.fillStyle = shade(p.skin, -0.1); ellipse(g, 6.2, hy + 0.8, 2.1, 1.5); // nose
    g.fillStyle = '#efe6cc'; g.beginPath(); g.moveTo(3.4, hy + 2.6); g.lineTo(3.9, hy + 1.2); g.lineTo(4.4, hy + 2.6); g.fill(); // tusk
    if (p.beard) { g.fillStyle = p.beard; g.beginPath(); g.moveTo(-0.5, hy + 1.8); g.quadraticCurveTo(2.5, hy + 9, 6, hy + 2.4); g.quadraticCurveTo(3, hy + 4, -0.5, hy + 1.8); g.fill(); }
    if (p.hair) { g.fillStyle = p.hair; for (let i = 0; i < 5; i++) circle(g, -1 + i * 1.6, hy - 3.4 + Math.abs(i - 2) * 0.5, 1.8); }
    // Front arm with a knotted club
    const spT = strikePose(e, time), cs = spT.wind + spT.hit > 0 ? -1.7 * spT.wind + 1.1 * spT.hit : Math.sin(time * 2.4 + (e.seed || 0)) * 0.3; // club overhead, then the slam
    g.save(); g.translate(6, -21 + bob); g.rotate(-0.3 + cs);
    g.strokeStyle = p.skin; g.lineWidth = 3.8; line(g, 0, 0, 6, 5);
    g.fillStyle = p.skin; circle(g, 6.5, 5.5, 2.1);
    g.translate(6.5, 5.5); g.rotate(-1.4);
    g.fillStyle = '#5a3d22'; g.beginPath(); g.moveTo(-1.4, 0); g.lineTo(1.4, 0); g.lineTo(3.6, 15); g.quadraticCurveTo(0, 17.5, -3.6, 15); g.closePath(); g.fill();
    g.fillStyle = '#3e2a16'; circle(g, -1.6, 9, 1); circle(g, 1.8, 12.5, 1.1); circle(g, 0, 6, 0.8);
    g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(-1.2, 2, 1, 11);
    g.restore();
    g.restore();
  }
  function dementor(g, e, ph, time) {
    const fl = Math.sin(time * 2 + e.seed) * 3, sp = strikePose(e, time);
    g.save(); g.translate(0, -8 + fl); g.rotate(sp.hit * 0.14 - sp.wind * 0.05); // leans in to feed
    g.fillStyle = 'rgba(10,10,14,.92)';
    g.beginPath(); g.moveTo(0, -24);
    g.quadraticCurveTo(8, -22, 8, -10);
    for (let i = 0; i <= 8; i++) {
      const x = 8 - i * 2, y = 2 + Math.sin(time * 6 + i * 1.3 + e.seed) * 3 + (i % 2 ? 4 : 0);
      g.lineTo(x - 4 * Math.sin(time * 2 + i) * 0.4, y);
    }
    g.quadraticCurveTo(-8, -22, 0, -24); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(15,15,20,.7)'; g.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-6, -14 + i * 5); g.quadraticCurveTo(-12, -12 + i * 5 + Math.sin(time * 5 + i) * 3, -17, -10 + i * 6 + Math.sin(time * 4 + i) * 4); g.stroke(); }
    g.fillStyle = 'rgba(70,74,90,.35)'; g.beginPath(); g.moveTo(0, -24); g.quadraticCurveTo(-8, -22, -7, -6); g.lineTo(-4, -6); g.quadraticCurveTo(-5, -19, 0, -23); g.closePath(); g.fill(); // moonlit fold
    g.fillStyle = '#000'; ellipse(g, 2, -18, 3.5, 4.5);
    g.strokeStyle = 'rgba(90,96,115,.55)'; g.lineWidth = 0.8; g.beginPath(); g.ellipse(2, -18, 3.5, 4.5, 0, Math.PI * 0.9, Math.PI * 2.1); g.stroke(); // hood edge
    g.fillStyle = 'rgba(30,32,40,.8)'; for (let i = 0; i < 3; i++) { const hx = -5 + i * 4, sw = Math.sin(time * 5 + i * 2 + e.seed) * 1.6; poly(g, [[hx, 2], [hx + 1.6, 2], [hx + 0.6 + sw, 8 + i % 2 * 2]]); } // trailing rags
    const rx = 11 + sp.hit * 5 - sp.wind * 2, ry = -12 + Math.sin(time * 3) * 2 - sp.wind * 3; // the hand reaches out on the strike
    g.strokeStyle = 'rgba(12,12,16,.95)'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(3, -12); g.quadraticCurveTo(7, -13, rx - 2, ry + 0.5); g.stroke(); // the sleeve
    g.strokeStyle = '#7a8088'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(rx - 3, ry + 0.6); g.lineTo(rx, ry); g.stroke();
    for (let i = -1; i <= 1; i++) line(g, rx, ry, rx + 3 + sp.hit, ry - 1 + i * (1.6 + sp.hit * 0.6));
    g.fillStyle = 'rgba(60,70,60,.7)'; circle(g, rx - 1.6, ry + 0.4, 0.5); // scabbed, rotting skin
    g.restore();
  }


  // Fenrir Greyback: a huge grey werewolf on two legs, hunched, long clawed arms. howl > 0: head thrown back.
  function fenrir(g, e, ph, time) {
    const howl = e.howl > 0, sp = howl ? { wind:0, hit:0 } : strikePose(e, time), w = ph * 1.1, sw = Math.sin(w), bob = -Math.abs(Math.cos(w)) * 1.4;
    const fur = '#6e6a62', dark = '#4a4741', light = '#8e8a80';
    g.save(); g.translate(sp.hit * 7 - sp.wind * 2, -sp.hit * 8); g.scale(1, 1 - sp.wind * 0.1); // gathers low, then leaps at the defender
    g.lineCap = 'round';
    g.strokeStyle = dark; g.lineWidth = 3.4;
    g.beginPath(); g.moveTo(-4, -17 + bob); g.quadraticCurveTo(-12, -16 + bob + sw * 2, -15, -9 + bob); g.stroke(); // tail
    const leg = (s, col) => { // digitigrade: hip - knee - hock - paw
      g.strokeStyle = col; g.lineWidth = 3.4;
      g.beginPath(); g.moveTo(-1, -17 + bob); g.lineTo(2 + s * 3, -10); g.lineTo(-2 + s * 3.5, -4); g.lineTo(1 + s * 4, 0); g.stroke();
      g.fillStyle = col; ellipse(g, 2 + s * 4, 0, 2.6, 1.2);
    };
    const lean = howl ? -0.12 : 0.5 + sp.wind * 0.25 + sp.hit * 0.35; // the howl arches him back; the pounce lays him flat
    const shx = Math.sin(lean) * 16, shy = -17 + bob - Math.cos(lean) * 16;
    const arm = (side, col) => {
      let hx, hy;
      if (howl) { hx = shx + side * 7 + 2; hy = shy - 3 - side * 3; } // arms flung wide and high
      else if (sp.wind + sp.hit > 0) { hx = shx + 7 + side * 1.5 + sp.hit * 5; hy = shy + 6 - sp.hit * 4 + side; } // claws thrown forward
      else { hx = shx + 5 + side * 2 + sw * side * 3; hy = shy + 15; }
      g.strokeStyle = col; g.lineWidth = 3;
      g.beginPath(); g.moveTo(shx - 1, shy + 3); g.quadraticCurveTo(shx + 4, (shy + hy) / 2 + 2, hx, hy); g.stroke();
      g.strokeStyle = '#e8e0cc'; g.lineWidth = 0.7;
      for (let i = -1; i <= 1; i++) line(g, hx, hy, hx + 3 + Math.abs(i) * 0.3, hy + i * 1.6 + (howl ? -1 : 1.5));
    };
    leg(-sw, dark);
    arm(-1, dark);
    g.save(); g.translate(0, -17 + bob); g.rotate(lean);
    g.fillStyle = fur; ellipse(g, 0, -8, 7.5, 10);
    g.fillStyle = light; ellipse(g, 3, -6, 3.6, 6.5);
    g.strokeStyle = 'rgba(60,56,50,.5)'; g.lineWidth = 0.6; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(2.6, -9 + i * 2.4, 3, 0.2, 1.4); g.stroke(); } // ribs under the pale chest fur
    g.fillStyle = 'rgba(0,0,0,.2)'; ellipse(g, -3.5, -6, 3, 7); // the shadowed flank
    g.fillStyle = dark;
    for (let i = 0; i < 6; i++) { const yy = -16 + i * 3; poly(g, [[-6.5, yy], [-10 - (i % 2) * 2, yy + 1 + Math.sin(time * 5 + i) * 0.5], [-6, yy + 2.6]]); }
    g.restore();
    leg(sw, fur);
    // head
    const hx = howl ? shx : shx + 4 + sp.hit * 2, hy = howl ? shy - 6 : shy - 1, ang = howl ? -1.3 : 0.15 + sp.hit * 0.15;
    g.save(); g.translate(hx, hy); g.rotate(ang);
    g.fillStyle = dark; for (let i = 0; i < 6; i++) { const an = Math.PI * 0.55 + i * 0.32; poly(g, [[Math.cos(an) * 3, Math.sin(an) * 3], [Math.cos(an) * 8.5, Math.sin(an) * 7.5], [Math.cos(an + 0.25) * 3, Math.sin(an + 0.25) * 3]]); } // wild mane
    g.fillStyle = fur; ellipse(g, 0, 0, 5, 4.2);
    poly(g, [[2, -2.6], [10, -1], [10, 1.2], [2, 2.6]]);
    if (howl) {
      g.fillStyle = '#3a1010'; poly(g, [[3, 0.6], [10, 0.6], [9.5, 3.6], [3, 2.2]]);
      g.fillStyle = fur; poly(g, [[3, 2.2], [9.5, 3.6], [9, 5], [2.5, 3.6]]);
      g.fillStyle = '#eee'; g.fillRect(8.4, 0.6, 0.7, 1.4); g.fillRect(8, 2.4, 0.7, 1.2);
    } else if (sp.wind + sp.hit > 0.3) { // snarling: the jaws part
      const o = 1 + sp.hit * 2.4;
      g.fillStyle = '#3a1010'; poly(g, [[3, 1], [10, 1], [9.5, 1 + o], [3, 2]]);
      g.fillStyle = fur; poly(g, [[3, 2], [9.5, 1 + o], [9, 2.4 + o], [2.5, 3.4]]);
      g.fillStyle = '#eee'; g.fillRect(8.4, 1, 0.7, 1.4); g.fillRect(6, 1, 0.7, 1.2); g.fillRect(8, 0.2 + o, 0.7, 1.2);
    } else { g.fillStyle = '#eee'; g.fillRect(6, 1.2, 0.8, 1.4); g.fillRect(8, 1.1, 0.8, 1.3); }
    g.fillStyle = '#1a1414'; circle(g, 10, -0.6, 1);
    g.fillStyle = dark; poly(g, [[-2, -3.5], [-4.5, -8.5], [0.5, -4]]); poly(g, [[0, -3.8], [-1, -8.8], [2.2, -3.6]]);
    glow(g, 2.6, -1.6, 2.8, 'rgba(255,210,60,.95)', 0.95);
    g.fillStyle = '#fff6c0'; circle(g, 2.6, -1.6, 0.6);
    g.restore();
    arm(1, fur);
    g.restore();
  }
  // Nagini: a giant snake with green-grey scales; the body slithers in a sine wave behind the raised head.
  const nagPts = [];
  function nagini(g, e, ph, time) {
    const N = 16;
    for (let i = 0; i <= N; i++) {
      const u = i / N, cb = e.blocked > 0 ? 1.6 : 1, wave = Math.sin(ph * 1.6 - u * 7 * cb) * 3.2 * cb * (0.4 + u * 0.6); // tighter coils while blocked
      const pt = nagPts[i] || (nagPts[i] = [0, 0, 0]);
      pt[0] = -30 + u * 30 + Math.cos(ph * 1.6 - u * 7) * 0.8; pt[1] = -2.5 + wave * 0.55; pt[2] = 1 + Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.85) * 3.4;
    }
    g.lineCap = 'round';
    for (const [col, add] of [['#2a3224', 1.4], ['#5e6e4c', 0]]) {
      g.strokeStyle = col;
      for (let i = 1; i <= N; i++) { g.lineWidth = nagPts[i][2] * 2 + add; line(g, nagPts[i - 1][0], nagPts[i - 1][1], nagPts[i][0], nagPts[i][1]); }
    }
    g.fillStyle = '#3a4630';
    for (let i = 2; i < N; i += 2) { const [x, y, w] = nagPts[i], d = w * 0.55; poly(g, [[x - d, y - w * 0.3], [x, y - w * 0.3 - d * 0.6], [x + d, y - w * 0.3], [x, y - w * 0.3 + d * 0.6]]); }
    g.strokeStyle = 'rgba(210,210,160,.35)'; g.lineWidth = 1;
    for (let i = 3; i <= N; i++) line(g, nagPts[i - 1][0], nagPts[i - 1][1] + nagPts[i - 1][2] * 0.6, nagPts[i][0], nagPts[i][1] + nagPts[i][2] * 0.6);
    // raised neck and head
    const spN = strikePose(e, time), nb = nagPts[N], hx = 7 - spN.wind * 6 + spN.hit * 11, hy = -13 + Math.sin(time * 2 + (e.seed || 0)) * 1.2 * (1 - spN.wind) - spN.wind * 5 + spN.hit * 6; // coils back, then strikes
    for (const [col, lw] of [['#2a3224', 7.4], ['#5e6e4c', 6]]) {
      g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(nb[0], nb[1]); g.quadraticCurveTo(nb[0] + 7, nb[1], hx - 1.5, hy + 1); g.stroke();
    }
    g.strokeStyle = '#a8a878'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(nb[0] + 1.5, nb[1] + 1.5); g.quadraticCurveTo(nb[0] + 8.5, nb[1] + 1, hx, hy + 2.5); g.stroke();
    g.fillStyle = '#56664a'; ellipse(g, hx + 2.5, hy, 5.4, 3.2, 0.1);
    g.fillStyle = '#3a4630'; ellipse(g, hx + 1.5, hy - 1.2, 3, 1.2, 0.1);
    g.fillStyle = '#e8c040'; ellipse(g, hx + 4, hy - 1.2, 1.1, 0.85);
    g.fillStyle = '#000'; g.fillRect(hx + 3.85, hy - 1.9, 0.4, 1.4);
    const gape = Math.max(spN.wind > 0.5 ? (spN.wind - 0.5) * 2 : 0, spN.hit) * 3.2; // the jaws open as she strikes
    if (gape > 0.2) {
      g.fillStyle = '#6a1a24'; poly(g, [[hx + 2, hy + 1.2], [hx + 7.8, hy + 0.6], [hx + 7.4, hy + 1 + gape], [hx + 2, hy + 1.8]]);
      g.fillStyle = '#4a5840'; poly(g, [[hx + 2, hy + 1.8], [hx + 7.4, hy + 1 + gape], [hx + 6.8, hy + 2.2 + gape], [hx + 1.6, hy + 2.8]]); // lower jaw
      g.fillStyle = '#f4eedc'; poly(g, [[hx + 6.4, hy + 0.7], [hx + 6.8, hy + 0.7 + gape * 0.5], [hx + 7.2, hy + 0.7]]); // fangs
    }
    if (gape <= 0.2 && Math.sin(time * 3 + (e.seed || 0)) > 0.4) { // flicking forked tongue
      const tx = hx + 7.6; g.strokeStyle = '#c02030'; g.lineWidth = 0.6;
      line(g, tx, hy + 0.6, tx + 3.5, hy + 0.7); line(g, tx + 3.5, hy + 0.7, tx + 5, hy - 0.3); line(g, tx + 3.5, hy + 0.7, tx + 5, hy + 1.7);
    }
  }
  // Lord Voldemort: pale, noseless, red slit eyes, flowing black robes; glides instead of walking.
  // cast > 0: wand raised; shielded: a shimmering green aura (Nagini protects him).
  const VOLD_S = 1.3;
  function voldemort(g, e, ph, time) {
    const seed = e.seed || 0, cast = e.cast > 0, wind = !cast && !!e.avadaPend, hov = -2.5 + Math.sin(time * 2 + seed) * 1.2 - (wind ? 2 : 0), tr = Math.sin(time * 3 + seed);
    g.save(); g.translate(0, hov); g.rotate(wind ? -0.08 : cast ? 0.1 : 0); // rises and draws back, then leans into the curse
    // trailing sleeve wisps
    g.strokeStyle = 'rgba(12,10,14,.7)'; g.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-5, -18 + i * 5); g.quadraticCurveTo(-11, -16 + i * 5 + Math.sin(time * 5 + i) * 2, -17 - i, -13 + i * 6 + Math.sin(time * 4 + i) * 3); g.stroke(); }
    // flowing robe with a waving hem that trails behind
    g.fillStyle = '#0c0a0e';
    g.beginPath(); g.moveTo(4.5, -26); g.quadraticCurveTo(7.5, -12, 6.5, 0);
    for (let i = 1; i <= 8; i++) g.lineTo(6.5 - i * 2.9, 0.5 - i * 0.2 + Math.sin(time * 6 + i * 1.1 + seed) * 1.2);
    g.quadraticCurveTo(-10, -12 + tr, -4.5, -26); g.closePath(); g.fill();
    g.fillStyle = 'rgba(90,80,110,.18)'; poly(g, [[2.5, -25], [5.5, -12], [5, -1], [2.5, -1]]);
    g.fillStyle = '#16121a'; poly(g, [[-5, -27], [5, -27], [3.5, -23], [-3.5, -23]]); // high collar
    // head: bald and chalk-white, slit nostrils, scarlet slit eyes
    const hy = -31;
    g.fillStyle = '#dfe2dc'; ellipse(g, 1, hy, 4.3, 5.2);
    g.fillStyle = 'rgba(0,0,0,.14)'; g.beginPath(); g.ellipse(1, hy, 4.3, 5.2, 0, Math.PI / 2, Math.PI * 1.5); g.fill();
    g.fillStyle = '#d01818'; ellipse(g, 3, hy - 1, 0.95, 0.45); ellipse(g, 0.6, hy - 1, 0.85, 0.45);
    g.fillStyle = '#000'; g.fillRect(2.85, hy - 1.45, 0.3, 0.9); g.fillRect(0.45, hy - 1.45, 0.3, 0.9);
    g.fillStyle = '#6a6c66'; ellipse(g, 4.1, hy + 1, 0.25, 0.55); ellipse(g, 3.3, hy + 1, 0.25, 0.55);
    g.strokeStyle = '#8a8a86'; g.lineWidth = 0.4; line(g, 1.6, hy + 3, 4, hy + 2.8);
    if (wind || cast) { // the off-hand: long white fingers spread toward the target
      const ox = wind ? 8 : 4, oy = wind ? -21 : -18;
      g.strokeStyle = '#0e0c10'; g.lineWidth = 2.6; g.lineCap = 'round'; line(g, -1, -23, ox, oy);
      g.strokeStyle = '#dfe2dc'; g.lineWidth = 0.45; for (let i = -1; i <= 1; i++) line(g, ox, oy, ox + 2.6, oy + i * 1.1);
    }
    // arm and the yew wand: raised high behind the head on the wind-up, thrust forward on the cast
    const hx = wind ? 2 : cast ? 12 : 8, hyy = wind ? -37 : cast ? -26 : -16, wx = wind ? -2 : cast ? 19 : 13, wy = wind ? -42 : cast ? -28 : -17;
    g.strokeStyle = '#0e0c10'; g.lineWidth = 3; g.lineCap = 'round'; line(g, 3, -23, hx, hyy);
    g.fillStyle = '#dfe2dc'; circle(g, hx, hyy, 1.4);
    g.strokeStyle = '#d8ccb0'; g.lineWidth = 1.1; line(g, hx, hyy, wx, wy);
    g.globalCompositeOperation = 'lighter';
    if (cast) { glow(g, wx, wy, 11, 'rgba(90,255,120,.95)', 0.9); g.fillStyle = '#eaffea'; circle(g, wx, wy, 1.3); }
    else if (wind) { glow(g, wx, wy, 6 + Math.sin(time * 14) * 1.5, 'rgba(90,255,120,.9)', 0.75); g.strokeStyle = 'rgba(140,255,160,.5)'; g.lineWidth = 0.6; for (let i = 0; i < 3; i++) { const a = time * 6 + i * 2.1; line(g, wx + Math.cos(a) * 5, wy + Math.sin(a) * 5, wx + Math.cos(a) * 2, wy + Math.sin(a) * 2); } } // power gathering at the tip
    else glow(g, wx, wy, 4, 'rgba(90,255,120,.8)', 0.4 + Math.sin(time * 4) * 0.2);
    if (e.shielded) {
      const sh = Math.sin(time * 5 + seed);
      glow(g, 0, -18, 30, 'rgba(70,255,110,.55)', 0.3 + sh * 0.08);
      g.strokeStyle = `rgba(140,255,160,${(0.4 + 0.15 * sh).toFixed(3)})`; g.lineWidth = 0.9;
      g.beginPath(); g.ellipse(0, -18, 15, 24, 0, 0, TAU); g.stroke();
      g.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a0 = time * 2.2 + i * TAU / 4;
        g.strokeStyle = `rgba(170,255,185,${(0.35 + 0.25 * Math.sin(time * 7 + i)).toFixed(3)})`;
        g.beginPath(); g.ellipse(0, -18, 15, 24, 0, a0, a0 + 0.7); g.stroke();
      }
      g.fillStyle = 'rgba(220,255,225,.8)';
      for (let i = 0; i < 5; i++) { const a = -time * 1.3 + i * 1.256; star(g, Math.cos(a) * 15, -18 + Math.sin(a) * 24, 1.6, a); }
    }
    g.restore();
  }
  // World position of Voldemort's wand tip (the Killing Curse starts there).
  function voldWandTip(e) {
    const f = e.face || 1, k = FS * VOLD_S, cast = e.cast > 0;
    return { x:e.x + f * (cast ? 16 : 13) * k, y:e.y + 8 + ((cast ? -36 : -17) - 2.5) * k };
  }

  /* ----- v1.3 enemies (all from the books / films) ----- */
  // Snatcher (Fejvadász): a scruffy bounty hunter running bent forward, a loot sack on his back, wand in hand.
  function snatcher(g, e, ph, time) {
    const w = ph * 1.3, sw = Math.sin(w), bob = -Math.abs(Math.cos(w)) * 1.8;
    g.lineCap = 'round'; g.lineJoin = 'round';
    const leg = (p, col) => {
      const k = Math.sin(p), lift = Math.max(0, Math.cos(p)) * 2.4;
      g.strokeStyle = col; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(0, -11 + bob); g.lineTo(1.5 + k * 3.2, -5.6 - lift * 0.5); g.lineTo(k * 5.5, -lift); g.stroke();
      g.fillStyle = '#20160e'; ellipse(g, k * 5.5 + 1.3, -lift + 0.1, 2.2, 1.1);
    };
    leg(w + Math.PI, '#2e2a26');
    const sb = bob * 1.4; // the sack bounces a little more than the body
    g.fillStyle = '#7a6440'; ellipse(g, -6.5, -19 + sb, 4.6, 5.2, -0.3);
    g.fillStyle = 'rgba(0,0,0,.25)'; ellipse(g, -5, -17 + sb, 2.6, 3.6, -0.3);
    g.strokeStyle = '#4a3a22'; g.lineWidth = 0.8; line(g, -8.5, -24 + sb, -5.5, -23 + sb);
    g.fillStyle = '#e8c050'; circle(g, -7.8, -23.6 + sb, 0.9); // a stolen galleon peeking out
    g.strokeStyle = '#3a2e22'; g.lineWidth = 2.4; line(g, -1, -19 + bob, -4 - sw * 3, -13 + bob); // back arm
    g.save(); g.translate(0, -11 + bob); g.rotate(0.28); // torso leaning into the run
    g.fillStyle = '#5a4630'; poly(g, [[-4, 0.5], [4, 0.5], [3.6, -10], [-3.4, -10]]);
    g.fillStyle = '#4a3a28'; poly(g, [[-4.6, 1], [-1, 1], [-1.6, 4], [-5, 3]]); // coat tail
    g.fillStyle = '#6e5a3c'; g.fillRect(-2.6, -7, 2.6, 2.4); // patch
    g.fillStyle = 'rgba(0,0,0,.28)'; poly(g, [[1, 0.5], [4, 0.5], [3.6, -10], [1, -10]]);
    g.strokeStyle = '#2a1e12'; g.lineWidth = 0.6; line(g, 0, -9.5, 0.2, 0);
    const fl = Math.sin(time * 14 + (e.seed || 0)); // ragged scarf flapping behind
    g.fillStyle = '#8a2a1e'; poly(g, [[-3, -10.5], [3.4, -10.5], [2.6, -8.6], [-3, -8.6]]);
    poly(g, [[-2.8, -10], [-8, -9 + fl], [-9.5, -7 + fl * 1.4], [-7.5, -7.6 + fl], [-2.6, -8.8]]);
    g.fillStyle = '#d8b08c'; circle(g, 0.6, -13.4, 3.4);
    g.fillStyle = 'rgba(60,40,30,.45)'; g.beginPath(); g.arc(0.8, -13, 3.2, 0.1, Math.PI * 0.95); g.fill(); // stubble
    g.fillStyle = '#2a1e14'; for (let i = 0; i < 6; i++) circle(g, -2.4 + i * 1.1, -16.4 + Math.abs(i - 2.5) * 0.4, 1.4); // scruffy hair
    g.fillStyle = '#1a1210'; circle(g, 2.6, -13.8, 0.55);
    g.restore();
    leg(w, '#3a342e');
    const spS = strikePose(e, time), hx = 8 + sw * 1.2 - spS.wind * 3 + spS.hit * 3, hy = -16 + bob - spS.wind * 5 + spS.hit * 2; // the wand pointing ahead; drawn back, then jabbed
    g.strokeStyle = '#4a3a28'; g.lineWidth = 2.4; line(g, 2.5, -19 + bob, hx, hy);
    g.fillStyle = '#d8b08c'; circle(g, hx, hy, 1.1);
    g.strokeStyle = '#3a2614'; g.lineWidth = 0.9; line(g, hx, hy, hx + 5, hy - 2);
    glow(g, hx + 5, hy - 2, 3, 'rgba(255,200,120,.7)', 0.5);
  }
  // Red Cap (Vörössapkás): a squat goblin-like creature in a blood-red cap, swinging a cudgel as it waddles.
  function redcap(g, e, ph, time) {
    const w = ph * 1.6, sw = Math.sin(w), bob = -Math.abs(Math.cos(w)) * 1.2, sd = e.seed || 0;
    g.save(); g.rotate(sw * 0.08);
    g.lineCap = 'round';
    g.strokeStyle = '#4a5240'; g.lineWidth = 2.4; line(g, -1.5, -5, -1.5 + sw * 2, 0); line(g, 1.5, -5, 1.5 - sw * 2, 0);
    g.fillStyle = '#2a2018'; ellipse(g, -0.5 + sw * 2, 0.2, 1.8, 0.9); ellipse(g, 2.5 - sw * 2, 0.2, 1.8, 0.9);
    g.fillStyle = '#5a4a36'; poly(g, [[-4.5, -4 + bob], [4.5, -4 + bob], [3.5, -11 + bob], [-3.5, -11 + bob]]);
    g.fillStyle = 'rgba(0,0,0,.25)'; poly(g, [[1, -4 + bob], [4.5, -4 + bob], [3.5, -11 + bob], [1, -11 + bob]]);
    g.fillStyle = '#3a2a1a'; g.fillRect(-4.2, -6.4 + bob, 8.4, 1.1);
    const hy = -14.5 + bob;
    g.fillStyle = '#7e8a6a'; ellipse(g, 0.5, hy, 4.2, 3.8);
    poly(g, [[-3, hy - 0.5], [-7, hy - 2.6], [-3.4, hy + 1.2]]); // pointed ear
    g.fillStyle = '#6a7658'; poly(g, [[3.6, hy - 0.6], [7.4, hy + 1.6], [3.8, hy + 1.6]]); // hooked nose
    g.fillStyle = '#ffdd40'; circle(g, 2.4, hy - 0.8, 0.8); g.fillStyle = '#100'; circle(g, 2.7, hy - 0.8, 0.4);
    g.fillStyle = '#2a1a10'; g.fillRect(1.2, hy + 2, 2.6, 0.6);
    g.fillStyle = '#f0e8d0'; poly(g, [[1.6, hy + 2], [2, hy + 3], [2.4, hy + 2]]);
    const fl = Math.sin(time * 6 + sd); // the floppy blood-red cap
    g.fillStyle = '#a8141a'; g.beginPath(); g.moveTo(-4, hy - 1.6); g.quadraticCurveTo(0, hy - 6.5, 4.2, hy - 1.8); g.quadraticCurveTo(0, hy - 3, -4, hy - 1.6); g.fill();
    g.beginPath(); g.moveTo(-3.4, hy - 2.4); g.quadraticCurveTo(-1, hy - 10, -6 + fl, hy - 9 + fl * 0.5); g.quadraticCurveTo(-1.6, hy - 6.5, 3, hy - 3); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.2)'; ellipse(g, -1.6, hy - 5, 1, 2, 0.5);
    g.fillStyle = '#6a0c10'; ellipse(g, -6 + fl, hy - 9 + fl * 0.5, 1.2, 1);
    const spR = strikePose(e, time), cs = spR.wind + spR.hit > 0 ? -1.4 * spR.wind + 1.5 * spR.hit : Math.sin(time * 5 + sd) * 0.25;
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.moveTo(-3.4, hy - 2.4); g.quadraticCurveTo(-0.5, hy - 7, 3, hy - 3); g.quadraticCurveTo(-0.5, hy - 4.5, -3.4, hy - 2.4); g.fill(); // the cap's shaded crown
    g.fillStyle = '#b09a50'; g.fillRect(-0.9 + sw * 2, -0.6, 0.9, 0.7); g.fillRect(2.1 - sw * 2, -0.6, 0.9, 0.7); // iron boot buckles
    g.save(); g.translate(3.5, -9 + bob); g.rotate(-0.9 + cs);
    g.strokeStyle = '#7e8a6a'; g.lineWidth = 2; line(g, 0, 0, 3, 0);
    g.fillStyle = '#5a3d22'; poly(g, [[2.6, -0.8], [2.6, 0.8], [10, 1.6], [10.6, -1.8]]);
    g.fillStyle = '#3e2a16'; circle(g, 8, -0.4, 0.7); circle(g, 9.6, 0.6, 0.6);
    g.restore();
    g.restore();
  }
  // Cornish pixie (Cornwalli tündérmanó): a tiny electric-blue imp on buzzing wings; it banks with its zig-zag (e.zig).
  function pixie(g, e, ph, time) {
    const sd = e.seed || 0, hov = -16 + Math.sin(time * 9 + sd) * 2.5, bank = Math.max(-1, Math.min(1, (e.zig || 0) / 18)) * 0.45;
    const spP = strikePose(e, time);
    g.save(); g.translate(spP.hit * 4 - spP.wind * 2, hov - spP.wind * 3 + spP.hit * 3); g.rotate(bank + Math.sin(time * 13 + sd) * 0.12 + spP.hit * 0.5 - spP.wind * 0.3); // rears, then darts in
    const fl = Math.sin(time * 55 + sd);
    g.fillStyle = 'rgba(200,230,255,.45)';
    ellipse(g, -2.5, -7 - fl * 1.5, 5, 2 + fl * 1.2, -0.6); ellipse(g, -2, -5.5 + fl, 3.6, 1.4, 0.3);
    g.strokeStyle = 'rgba(230,245,255,.6)'; g.lineWidth = 0.4; g.beginPath(); g.ellipse(-2.5, -7 - fl * 1.5, 5, Math.max(0.1, 2 + fl * 1.2), -0.6, 0, TAU); g.stroke();
    g.fillStyle = '#2a7ae0'; ellipse(g, 0, -3.5, 2.4, 3.6);
    g.fillStyle = '#1a4ea8'; ellipse(g, 0.8, -3, 1.4, 3);
    g.strokeStyle = '#2a7ae0'; g.lineWidth = 1.1; g.lineCap = 'round';
    const k = Math.sin(time * 18 + sd);
    line(g, -1, 0, -2 - k, 3); line(g, 1, 0, 1.6 + k, 3); // dangling legs
    line(g, -1.5, -5, -4.5, -7 + k * 2); line(g, 1.6, -5, 5, -8 - k * 2); // flailing arms
    g.fillStyle = '#3a8af0'; ellipse(g, 0.6, -9, 2.8, 2.6);
    poly(g, [[-1.6, -10], [-5, -12.4], [-1.4, -8.6]]); poly(g, [[2.4, -10.4], [4.8, -13.2], [3.4, -9.4]]);
    g.fillStyle = '#fff'; g.fillRect(0.8, -8, 2.2, 0.8); // shrill grin
    g.fillStyle = '#ffe860'; circle(g, 1.4, -9.6, 0.55); circle(g, 2.8, -9.6, 0.55);
    glow(g, 0.4, -6, 7, 'rgba(90,170,255,.8)', 0.35);
    g.restore();
  }
  // Blast-Ended Skrewt (Durrfarkú szurcsók): a pale armoured crawler on many legs with a sting curled over its back;
  // the tail end blasts fire. e.dashT > 0 while it rockets forward.
  function skrewt(g, e, ph, time) {
    const dash = e.dashT > 0, w = ph * 2.2, str = dash ? 1.12 : 1, sd = e.seed || 0;
    g.save(); g.scale(str, 1 / Math.sqrt(str));
    g.lineCap = 'round';
    for (let i = 0; i < 6; i++) { // short legs scuttling in a wave
      const lx = -12 + i * 4.2, k = Math.sin(w + i * 1.1) * (dash ? 0.4 : 1.6);
      g.strokeStyle = i % 2 ? '#8a8270' : '#6e6858'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(lx, -4); g.lineTo(lx + 1.5 + k, -2); g.lineTo(lx + 2 + k * 1.4, 0); g.stroke();
    }
    for (let i = 0; i < 6; i++) { // segmented shell plates
      const sx = -12 + i * 4.4, sh = 5.2 + Math.sin(i / 5 * Math.PI) * 2.4;
      g.fillStyle = shade('#b8ae98', -0.08 * (i % 2)); ellipse(g, sx, -5 - sh * 0.4, 3.4, sh * 0.75);
      g.fillStyle = 'rgba(0,0,0,.18)'; ellipse(g, sx + 1, -3.5 - sh * 0.2, 2.6, sh * 0.4);
      g.fillStyle = 'rgba(255,255,240,.35)'; ellipse(g, sx - 0.8, -6.5 - sh * 0.5, 1.6, 0.8);
    }
    const fe = Math.sin(time * 4 + sd); // no visible head: feelers and a sucker
    g.strokeStyle = '#8a8270'; g.lineWidth = 0.8; line(g, 13, -6, 18, -9 + fe); line(g, 13, -5, 18.5, -4 - fe);
    g.fillStyle = '#c8a0a0'; circle(g, 13.6, -5.4, 1.2);
    const spK = strikePose(e, time), st = Math.sin(time * 3 + sd) * 1.2 - spK.wind * 3 + spK.hit * 4, sx = spK.hit * 9 - spK.wind * 3; // the sting: cocked, then stabbed forward
    const cx = -14 + sx * 0.4, cy = -20 + st - spK.wind * 2, tx = -4 + sx, ty = -19 + st;
    g.strokeStyle = '#a89e88'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(-10, -9); g.quadraticCurveTo(cx, cy, tx, ty); g.stroke();
    g.strokeStyle = 'rgba(80,70,55,.6)'; g.lineWidth = 0.6; // sting segments
    for (let i = 0; i < 3; i++) { const u = 0.3 + i * 0.22, v = 1 - u, qx = v * v * -10 + 2 * u * v * cx + u * u * tx, qy = v * v * -9 + 2 * u * v * cy + u * u * ty; line(g, qx - 1, qy - 0.8, qx + 1, qy + 0.8); }
    g.fillStyle = '#5a4a3a'; poly(g, [[tx - 0.5, ty - 1.5], [tx + 3.5 + spK.hit * 2, ty + 0.5 + spK.hit * 1.5], [tx, ty + 1.5]]);
    g.fillStyle = '#6a5a48'; ellipse(g, -15, -5, 2.2, 2.6); // the blast end
    if (dash) {
      const f = 0.8 + Math.sin(time * 40) * 0.2;
      g.fillStyle = 'rgba(255,170,60,.9)'; poly(g, [[-16, -7.5], [-16 - 11 * f, -5 + Math.sin(time * 30) * 1.5], [-16, -2.5]]);
      g.fillStyle = 'rgba(255,240,170,.95)'; poly(g, [[-16, -6.3], [-16 - 5 * f, -5], [-16, -3.7]]);
      glow(g, -19, -5, 12, 'rgba(255,150,40,.9)', 0.8);
    } else if (Math.sin(time * 2.3 + sd) > 0.85) glow(g, -16, -5, 5, 'rgba(255,170,60,.8)', 0.6); // sputtering sparks
    g.restore();
  }
  // Boggart (Mumus): a churning shadow that never holds one shape. form 'phys': hard and stony (blades bounce off);
  // form 'spell': a translucent violet ghost-shape (spells pass through). formT: seconds since the last swap.
  function boggart(g, e, ph, time) {
    const sd = e.seed || 0, spell = e.form === 'spell', m = clamp01((e.formT == null ? 9 : e.formT) / 0.4);
    const sq = 1 + (1 - m) * Math.sin(time * 30) * 0.15;
    g.save(); g.scale(1 / sq, sq);
    for (let i = 0; i < 6; i++) { // churning base of smoke
      const a = time * 3 + i * 1.05 + sd;
      g.fillStyle = spell ? 'rgba(70,40,110,.55)' : 'rgba(30,26,24,.85)';
      circle(g, Math.cos(a) * 5, -3 + Math.sin(a * 1.3) * 1.5, 4 - (i % 3) * 0.6);
    }
    g.save(); g.rotate(Math.sin(time * 2.1 + sd) * 0.12);
    const body = spell ? 'rgba(120,80,200,.62)' : '#4a443e', dark = spell ? 'rgba(60,30,120,.6)' : '#2e2a26';
    g.fillStyle = body;
    g.beginPath(); g.moveTo(-7, -2); g.quadraticCurveTo(-9, -16, -3, -26); g.quadraticCurveTo(3, -31, 7, -24);
    g.quadraticCurveTo(10, -14, 7, -2); g.closePath(); g.fill();
    g.fillStyle = dark; poly(g, [[2, -24], [7, -24], [8, -3], [3, -3]]);
    if (spell) { // ghostly: silver flecks swirling inside
      g.fillStyle = 'rgba(220,210,255,.8)';
      for (let i = 0; i < 6; i++) { const a = time * 2 + i * 1.3; star(g, Math.cos(a) * 4, -14 + Math.sin(a * 1.4) * 8, 1.1, a); }
    } else { // stony: cracked plates
      g.strokeStyle = 'rgba(20,18,16,.8)'; g.lineWidth = 0.8;
      line(g, -5, -18, 1, -15); line(g, 1, -15, 6, -19); line(g, -4, -9, 4, -8); line(g, 0, -27, 1, -15);
      g.fillStyle = 'rgba(200,190,170,.18)'; poly(g, [[-6, -16], [-2, -25], [0, -16]]);
    }
    g.strokeStyle = body; g.lineWidth = 2; // grasping tendrils for arms
    const spB = strikePose(e, time);
    for (const s of [-1, 1]) { const lash = s > 0 ? spB.hit * 7 - spB.wind * 3 : 0, up = s > 0 ? -spB.wind * 8 + spB.hit * 3 : 0; g.beginPath(); g.moveTo(s * 5, -18); g.quadraticCurveTo(s * 11 + lash * 0.5, -16 + Math.sin(time * 4 + s) * 3 + up, s * 12 + 2 + lash, -9 + Math.sin(time * 5 + s) * 3 + up * 0.6); g.stroke(); }
    g.fillStyle = spell ? '#e0f4ff' : '#ffe0a0'; circle(g, 1.5, -22, 0.9); circle(g, 4.5, -22, 0.9);
    glow(g, 3, -22, 5, spell ? 'rgba(170,220,255,.95)' : 'rgba(255,170,60,.95)', 0.8);
    g.restore();
    if (m < 1) glow(g, 0, -14, 22, 'rgba(255,255,255,.9)', (1 - m) * 0.9); // morph flash
    g.restore();
  }
  // Hinkypunk (Lidércfény): a frail one-legged wisp hopping along with a lantern, luring travellers off the path.
  function hinkypunk(g, e, ph, time) {
    const sd = e.seed || 0, hop = Math.abs(Math.sin(ph * 1.4)), y0 = -hop * 4;
    g.lineCap = 'round';
    g.strokeStyle = '#8a96a8'; g.lineWidth = 1.4; line(g, 0, y0 - 8, 0.5, y0); // the one leg
    g.fillStyle = '#6a7486'; ellipse(g, 1.2, y0, 1.6, 0.7);
    g.fillStyle = 'rgba(170,185,205,.75)'; // wispy smoke body
    g.beginPath(); g.moveTo(-3.5, y0 - 8); g.quadraticCurveTo(-5, y0 - 16, -1, y0 - 21); g.quadraticCurveTo(3, y0 - 24, 4, y0 - 18);
    g.quadraticCurveTo(5, y0 - 12, 3, y0 - 8); g.quadraticCurveTo(0, y0 - 6, -3.5, y0 - 8); g.fill();
    g.fillStyle = 'rgba(120,135,160,.6)'; ellipse(g, 2, y0 - 13, 1.8, 4);
    for (let i = 0; i < 3; i++) { const a = time * 3 + i * 2 + sd; g.fillStyle = 'rgba(190,200,220,.4)'; circle(g, -4 - i * 2 + Math.sin(a), y0 - 12 - i * 3 + Math.cos(a), 1.8 - i * 0.4); }
    g.fillStyle = '#1a2030'; circle(g, 1, y0 - 19, 0.8); circle(g, 3, y0 - 19, 0.8); // hollow eyes
    g.strokeStyle = '#5a4a36'; g.lineWidth = 1; line(g, 3, y0 - 14, 9, y0 - 22); // lantern on a crooked stick
    const spH = strikePose(e, time);
    g.save(); g.translate(9, y0 - 22); g.rotate(Math.sin(time * 3 + sd) * 0.25 + spH.wind * 0.6 - spH.hit * 1.1); // swings the lantern out at the defender
    g.strokeStyle = '#3a3026'; g.lineWidth = 0.5; line(g, 0, 0, 0, 3);
    g.fillStyle = '#2a241c'; g.fillRect(-2, 3, 4, 1); g.fillRect(-2, 8, 4, 1);
    g.fillStyle = '#ffe9a0'; g.fillRect(-1.6, 4, 3.2, 4);
    glow(g, 0, 6, 12, 'rgba(180,230,160,.9)', 0.7 + Math.sin(time * 7 + sd) * 0.15);
    g.restore();
  }
  // Grindylow: a pale green water demon with little horns, spindly fingers and green teeth; it glistens when wet (e.wet).
  function grindylow(g, e, ph, time) {
    const w = ph * 1.5, sw = Math.sin(w), bob = -Math.abs(Math.cos(w)) * 1.3, sd = e.seed || 0;
    const skin = '#7aa078', dk = '#4e7454';
    g.lineCap = 'round';
    g.strokeStyle = dk; g.lineWidth = 2; // crouched, splayed legs
    g.beginPath(); g.moveTo(-1, -8 + bob); g.lineTo(-3 + sw * 2, -4); g.lineTo(-2 + sw * 3.4, 0); g.stroke();
    g.beginPath(); g.moveTo(1, -8 + bob); g.lineTo(3 - sw * 2, -4); g.lineTo(4 - sw * 3.4, 0); g.stroke();
    g.lineWidth = 1.5; g.beginPath(); g.moveTo(-1, -14 + bob); g.quadraticCurveTo(-5, -10, -6 - sw * 2, -5 + bob); g.stroke(); // back arm
    g.lineWidth = 0.5; for (let i = -1; i <= 1; i++) line(g, -6 - sw * 2, -5 + bob, -8 - sw * 2 + i, -2.5 + bob);
    g.fillStyle = skin; g.beginPath(); g.moveTo(-4, -7 + bob); g.quadraticCurveTo(-6, -15 + bob, 0, -17 + bob); g.quadraticCurveTo(5, -16 + bob, 4, -7 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.2)'; poly(g, [[1.5, -16 + bob], [4.5, -14 + bob], [4, -7 + bob], [1.5, -7 + bob]]);
    g.strokeStyle = 'rgba(40,70,50,.6)'; g.lineWidth = 0.5; for (let i = 0; i < 3; i++) line(g, -3.5, -9 - i * 2 + bob, -1, -9.5 - i * 2 + bob); // ribs
    const hx = 3, hy = -18.5 + bob;
    g.fillStyle = skin; ellipse(g, hx, hy, 3.8, 3.2);
    g.fillStyle = '#d8d0b0'; poly(g, [[hx - 2, hy - 2.4], [hx - 3, hy - 5.5], [hx - 0.8, hy - 2.8]]); poly(g, [[hx + 1, hy - 2.8], [hx + 1.4, hy - 6], [hx + 2.4, hy - 2.6]]); // horns
    g.fillStyle = '#ffee80'; circle(g, hx + 1.4, hy - 0.8, 0.85); g.fillStyle = '#000'; g.fillRect(hx + 1.25, hy - 1.5, 0.35, 1.4);
    g.fillStyle = '#1a2a1a'; poly(g, [[hx - 0.5, hy + 1], [hx + 4, hy + 0.8], [hx + 3.2, hy + 2.4], [hx, hy + 2.2]]);
    g.fillStyle = '#9ad060'; for (let i = 0; i < 3; i++) poly(g, [[hx + 0.4 + i * 1.2, hy + 1], [hx + 0.9 + i * 1.2, hy + 2], [hx + 1.4 + i * 1.2, hy + 1]]); // green teeth
    const spG = strikePose(e, time), ra = Math.sin(time * 4 + sd) * 1.5 - spG.wind * 6 + spG.hit * 2, rx = 9 + spG.hit * 4 - spG.wind; // the front arm reaching; grabs on the strike
    g.strokeStyle = skin; g.lineWidth = 1.6; g.beginPath(); g.moveTo(2, -14 + bob); g.quadraticCurveTo(7, -14 + bob - spG.wind * 3, rx, -10 + bob + ra); g.stroke();
    g.lineWidth = 0.5; g.strokeStyle = '#a0c098'; for (let i = -1; i <= 1; i++) line(g, rx, -10 + bob + ra, rx + 2.6 + spG.hit, -10.5 + i * (1.3 + spG.wind * 0.8) + bob + ra);
    g.fillStyle = 'rgba(200,230,200,.25)'; ellipse(g, -1.6, -14.5 + bob, 1, 2.2); // the slick sheen on the shoulder
    if (e.wet) {
      g.fillStyle = 'rgba(220,255,240,.6)'; ellipse(g, -2, -14 + bob, 0.8, 1.6); ellipse(g, hx - 1.4, hy - 1.2, 0.7, 0.5);
      g.fillStyle = 'rgba(160,210,255,.7)'; circle(g, -3, -6 + (time * 20 + sd * 5) % 8, 0.6); // dripping
    }
  }
  // Antonin Dolohov: a tall Death Eater without a mask, long pale twisted face; e.castT > 0 while casting his curse.
  function dolohov(g, e, ph, time) {
    const cast = e.castT > 0, wind = !cast && !!e.cursePend, bob = -Math.abs(Math.cos(ph)) * 1.1, sw = Math.sin(ph), sd = e.seed || 0;
    legs(g, ph, '#0e0e12', 2.2);
    g.strokeStyle = '#0a0a0e'; g.lineWidth = 2.8; g.lineCap = 'round'; line(g, -1, -18 + bob, -4 - sw * 2.5, -10 + bob); // back arm
    g.fillStyle = '#121016'; // long black robe, billowing
    g.beginPath(); g.moveTo(-5, -22 + bob); g.quadraticCurveTo(-10, -10, -11, -1);
    for (let i = 0; i <= 7; i++) g.lineTo(-11 + i * 3, -1 + (i % 2 ? 1.8 : 0) + Math.sin(time * 8 + i + sd) * 0.8);
    g.quadraticCurveTo(8, -10, 5, -22 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.moveTo(1.5, -21 + bob); g.quadraticCurveTo(6, -10, 7, -1); g.lineTo(10, -1); g.quadraticCurveTo(8, -10, 5, -22 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(130,120,160,.18)'; g.beginPath(); g.moveTo(-5, -22 + bob); g.quadraticCurveTo(-10, -10, -11, -1); g.lineTo(-8, -1); g.quadraticCurveTo(-6, -12, -2.5, -21 + bob); g.closePath(); g.fill();
    g.strokeStyle = '#8a8a96'; g.lineWidth = 0.6; line(g, 0.5, -21 + bob, 1.5, -1.5); // silver trim
    g.fillStyle = '#1c1820'; poly(g, [[-5.5, -24 + bob], [5.5, -24 + bob], [4, -20 + bob], [-4, -20 + bob]]);
    const hy = -28.5 + bob;
    g.fillStyle = '#d8d0c4'; ellipse(g, 1, hy, 3.4, 4.8);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(1, hy, 3.4, 4.8, 0, Math.PI / 2, Math.PI * 1.5); g.fill();
    g.fillStyle = '#1a1414'; g.beginPath(); g.ellipse(0, hy - 2.6, 3.8, 2.6, 0, Math.PI, TAU); g.fill(); g.fillRect(-3.6, hy - 2.6, 1.6, 6);
    g.fillStyle = '#1a1010'; circle(g, 2.6, hy - 0.8, 0.55); circle(g, 0.6, hy - 0.8, 0.55);
    g.strokeStyle = '#6a5a52'; g.lineWidth = 0.5; line(g, 0.8, hy + 2.6, 3.2, hy + 2); // a cruel twisted mouth
    const hx = wind ? 3 : cast ? 9 : 7, hyy = wind ? -34 + bob : cast ? -32 + bob : -17 + bob, wx = wind ? -1 : cast ? 14 : 12.5, wy = wind ? -39 + bob : cast ? -39 + bob : -19 + bob; // the curse wind-up: wand drawn back over the head
    g.strokeStyle = '#141018'; g.lineWidth = 2.8; line(g, 2.5, -21 + bob, hx, hyy);
    g.fillStyle = '#d8d0c4'; circle(g, hx, hyy, 1.2);
    g.strokeStyle = '#2a1a10'; g.lineWidth = 1; line(g, hx, hyy, wx, wy);
    glow(g, wx, wy, cast ? 12 : wind ? 7 : 4, 'rgba(190,80,255,.95)', cast ? 0.95 : wind ? 0.75 : 0.4 + Math.sin(time * 5 + sd) * 0.2);
  }
  // The Basilisk (Baziliszkusz): a gigantic emerald serpent with a scarlet plume and great yellow eyes. e.gazeT > 0:
  // the head rears and the eyes blaze (the petrifying cone itself is drawn in world space by drawEnemy).
  const basPts = [];
  function basilisk(g, e, ph, time) {
    const N = 22, gaze = e.gazeT > 0, sd = e.seed || 0, spB = strikePose(e, time), rear = e.gazePend ? 1 : gaze ? 0.75 : spB.wind * 0.5;
    for (let i = 0; i <= N; i++) {
      const u = i / N, wave = Math.sin(ph * 1.2 - u * 8) * 4.2 * (0.35 + u * 0.65);
      const pt = basPts[i] || (basPts[i] = [0, 0, 0]);
      const lift = u > 0.6 ? ((u - 0.6) / 0.4) ** 2 : 0; // the front of the body rises off the ground when rearing
      pt[0] = -46 + u * 46 - lift * rear * 5; pt[1] = -3 + wave * 0.5 * (1 - lift * rear) - lift * rear * 16; pt[2] = 1.5 + Math.sin(Math.min(1, u * 1.1) * Math.PI * 0.85) * 5.2;
    }
    g.lineCap = 'round';
    for (const [col, add] of [['#0e2a14', 1.8], ['#226a32', 0]]) {
      g.strokeStyle = col;
      for (let i = 1; i <= N; i++) { g.lineWidth = basPts[i][2] * 2 + add; line(g, basPts[i - 1][0], basPts[i - 1][1], basPts[i][0], basPts[i][1]); }
    }
    g.strokeStyle = 'rgba(160,220,120,.35)'; g.lineWidth = 1.4; // belly sheen
    for (let i = 3; i <= N; i++) line(g, basPts[i - 1][0], basPts[i - 1][1] + basPts[i - 1][2] * 0.55, basPts[i][0], basPts[i][1] + basPts[i][2] * 0.55);
    g.fillStyle = '#145022'; // dorsal scale diamonds
    for (let i = 2; i < N; i += 2) { const [x, y, w] = basPts[i], d = w * 0.5; poly(g, [[x - d, y - w * 0.35], [x, y - w * 0.35 - d * 0.6], [x + d, y - w * 0.35], [x, y - w * 0.35 + d * 0.6]]); }
    g.fillStyle = 'rgba(200,255,180,.25)'; for (let i = 2; i < N; i += 3) ellipse(g, basPts[i][0], basPts[i][1] - basPts[i][2] * 0.5, 1.4, 0.6);
    const nb = basPts[N], hx = 10 - rear * 4 + spB.hit * 9, hy = -20 - rear * 19 + spB.hit * 8 + Math.sin(time * 1.6 + sd) * 1.4;
    for (const [col, lw] of [['#0e2a14', 11.5], ['#226a32', 9.6]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(nb[0], nb[1]); g.quadraticCurveTo(nb[0] + 10, nb[1], hx - 2, hy + 2); g.stroke(); }
    g.strokeStyle = '#b8d890'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(nb[0] + 2, nb[1] + 2.5); g.quadraticCurveTo(nb[0] + 12, nb[1] + 1.5, hx, hy + 4.5); g.stroke();
    g.fillStyle = '#b01818'; // scarlet plume (the crest of the male basilisk)
    for (let i = 0; i < 5; i++) { const a = -2.4 + i * 0.22 + Math.sin(time * 3 + i) * 0.05; poly(g, [[hx - 1 + i, hy - 3], [hx - 2 + i + Math.cos(a) * 9, hy - 3 + Math.sin(a) * 9], [hx + 1 + i, hy - 3.5]]); }
    g.fillStyle = '#1e5e2c'; ellipse(g, hx + 4, hy, 8, 4.6, 0.08);
    g.fillStyle = '#123e1c'; ellipse(g, hx + 2.6, hy - 1.8, 4.6, 1.8, 0.08);
    g.fillStyle = 'rgba(200,255,180,.25)'; ellipse(g, hx + 1, hy - 2.6, 3, 0.8, 0.08);
    const gp = Math.max(rear > 0.9 ? 1.5 : 0, spB.hit * 4); // the mouth gapes when rearing or biting
    g.fillStyle = '#0a1a0e'; poly(g, [[hx + 3, hy + 2], [hx + 12, hy + 1.2 + gp * 0.4], [hx + 11, hy + 3.4 + gp], [hx + 3, hy + 3.4]]); // jaw with bared fangs
    if (gp > 0) { g.fillStyle = '#6a1418'; poly(g, [[hx + 4, hy + 2.4], [hx + 11, hy + 1.8 + gp * 0.4], [hx + 10.4, hy + 2.8 + gp * 0.8]]); }
    g.fillStyle = '#f0ead0'; poly(g, [[hx + 9, hy + 1.4], [hx + 9.6, hy + 4.6 + gp * 0.4], [hx + 10.2, hy + 1.3]]); poly(g, [[hx + 6, hy + 1.8], [hx + 6.5, hy + 4.2 + gp * 0.3], [hx + 7, hy + 1.7]]);
    g.fillStyle = '#ffe23a'; ellipse(g, hx + 6.5, hy - 1.6, 1.8, 1.3); // the deadly yellow eyes
    g.fillStyle = '#000'; g.fillRect(hx + 6.3, hy - 2.7, 0.5, 2.2);
    glow(g, hx + 6.5, hy - 1.6, gaze ? 16 : 6, 'rgba(255,230,60,.95)', gaze ? 0.95 : 0.45);
    if (!gaze && Math.sin(time * 2.5 + sd) > 0.5) { const tx = hx + 12; g.strokeStyle = '#c02030'; g.lineWidth = 0.8; line(g, tx, hy + 1.8, tx + 4, hy + 1.9); line(g, tx + 4, hy + 1.9, tx + 6, hy + 0.8); line(g, tx + 4, hy + 1.9, tx + 6, hy + 3); }
  }
  // Unknown enemy key: a generic hooded figure, so new data never draws nothing.
  function genericFoe(g, e, ph) {
    legs(g, ph, '#1a1a1e', 2);
    const bob = -Math.abs(Math.cos(ph)) * 1.2;
    g.fillStyle = '#3a3640';
    g.beginPath(); g.moveTo(-4.5, -18 + bob); g.quadraticCurveTo(-8, -8, -8.5, -2); g.lineTo(8.5, -2); g.quadraticCurveTo(8, -8, 4.5, -18 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.3)'; poly(g, [[1, -18 + bob], [4.5, -18 + bob], [8.5, -2], [3, -2]]);
    g.fillStyle = '#2a2630'; circle(g, 0.5, -22 + bob, 5);
    g.fillStyle = '#0a080c'; ellipse(g, 2.2, -21.5 + bob, 2.6, 3.2);
    g.fillStyle = '#e0d0a0'; circle(g, 2.6, -22 + bob, 0.6); circle(g, 1.2, -22 + bob, 0.6);
  }
  // One enemy figure, facing right, feet at (0, 0), in figure units (the caller applies FS).
  function drawFigure(g, e, ph, time) {
    switch (e.k) {
      case 'halalfalo': deathEater(g, e, ph, time); break;
      case 'bellatrix': g.scale(1.25, 1.25); bellatrix(g, e, ph, time); break;
      case 'farkas': werewolf(g, e, ph, time); break;
      case 'akromantula': spider(g, e, ph, time); break;
      case 'inferus': e._t = time; inferus(g, e, ph); break;
      case 'troll': troll(g, e, ph, time, 1.15); break;
      case 'orias': troll(g, e, ph, time, 1.75, { skin:'#c09a76', dark:'#7a5a40', cloth:'#4a3a2a', hide:'#6e5236', beard:'#4a3020', hair:'#4a3020' }); break;
      case 'dementor': dementor(g, e, ph, time); break;
      case 'fenrir': g.scale(1.45, 1.45); fenrir(g, e, ph, time); break;
      case 'nagini': g.scale(1.35, 1.35); nagini(g, e, ph, time); break;
      case 'voldemort': g.scale(VOLD_S, VOLD_S); voldemort(g, e, ph, time); break;
      case 'fejvadasz': snatcher(g, e, ph, time); break;
      case 'vorossapkas': redcap(g, e, ph, time); break;
      case 'tundermano': pixie(g, e, ph, time); break;
      case 'durrfarku': g.scale(1.15, 1.15); skrewt(g, e, ph, time); break;
      case 'mumus': boggart(g, e, ph, time); break;
      case 'hinkypunk': hinkypunk(g, e, ph, time); break;
      case 'grindylow': grindylow(g, e, ph, time); break;
      case 'dolohov': g.scale(DOLO_S, DOLO_S); dolohov(g, e, ph, time); break;
      case 'bazilliszkusz': g.scale(BAS_S, BAS_S); basilisk(g, e, ph, time); break;
      default: if (typeof ART2 !== 'undefined' && ART2.hasEnemy(e.k)) ART2.drawFigure(g, e, ph, time, glow); else genericFoe(g, e, ph);
    }
  }
  const DOLO_S = 1.12, BAS_S = 1.15;

  /* ----- Enemy figure frame cache (v2.1) -----
   * Every enemy figure is baked ONCE per (kind, facing, animation mode, frame, figure state) into a cell of a few shared
   * 1024 x 1024 page canvases, already post-processed (dark outline, a moonlit rim light on the upper-left edges and
   * ground occlusion toward the feet), and blitted every frame with the enemy's live transforms (gait, hit flinch,
   * knock-back, deaths, burrowing). Animation modes: 'w' walk cycle (the walk phase quantized to FC_NW frames per loop;
   * the figure's time terms follow the stride), 's' melee strike (the strike cycle quantized), 'i' standing (stunned,
   * rooted, waiting: a slow breathing loop), 'f' floating (dementors, pixies...: time quantized over a ~2 pi s loop).
   * The figure state (wounded, casting, howling, talking, the boggart's form...) is part of the key, so the art can
   * show it. New cells are baked within a per-frame budget; until then the last cell of the same kind is used.
   * Tints (hit flash, frost, stone, death fade, boss phase) are whole-page silhouettes, rebuilt only when their page
   * gained cells. Glows drawn by the figures are recorded per cell and replayed additively (no outline). The whole
   * cache is dropped when it would outgrow its page budget (it refills within a few frames). */
  const FC_PAGE = 1024, ATL_PAD = 2;
  const FC_PAGES = [4, 6, 8], FC_BUDGET = [5, 8, 10], FC_NW = [10, 12, 16], FC_NS = 8, FC_NI = 4, FC_FPS = [6, 8, 10];
  // [width, height, originX, originY] of a cell in screen pixels (the figure is drawn at FS around its feet)
  const FIG_BOX = { _:[76, 84, 38, 74], troll:[96, 104, 48, 94], orias:[140, 150, 70, 140], bellatrix:[92, 104, 46, 94],
    fenrir:[124, 132, 62, 122], nagini:[150, 76, 75, 66], voldemort:[112, 124, 56, 114], dementor:[92, 96, 46, 82],
    durrfarku:[100, 64, 50, 54], bazilliszkusz:[200, 104, 100, 90], dolohov:[92, 100, 46, 90], tundermano:[56, 66, 28, 56],
    vorossapkas:[56, 58, 28, 50], hinkypunk:[64, 76, 32, 68], mumus:[92, 86, 46, 74], akromantula:[64, 54, 32, 44], farkas:[84, 66, 42, 56] };
  // Walk loop length per kind as a multiple of 2 pi of the walk phase (the figure's slowest ph term repeats over it)
  const FC_LOOP = { troll:1 / 0.6, orias:1 / 0.6, farkas:1 / 1.3, inferus:1 / 0.7 };
  // Kinds animated by time rather than by the walk phase (they hover or glide)
  const FC_FLOAT = { dementor:1, tundermano:1, hinkypunk:1, mumus:1 };
  // Kinds whose figure itself changes when badly hurt (the others limp through the blit transform only)
  const FC_WOUND = { aragog:1, troll:1, orias:1, farkas:1, halalfalo:1, inferus:1, bolyhoska:2 }; // 2: its figure also shows the stun (asleep)
  const OUTLINE_OFF = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const FC = { pages:[], map:new Map(), last:new Map(), x:0, y:0, rowH:0, pi:0, frame:0, scratch:null, work:null, ao:null, battle:null };
  // Tinted copies of cells (hit flash, frost, stone, death fade, boss phase), baked on first use into their own pages
  const TC = { pages:[], map:new Map(), x:0, y:0, rowH:0, pi:0 };
  const TC_PAGES = [2, 2, 3];
  const DBG = { noPost:false, noAtlas:false };
  function newCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function fcInit() {
    if (FC.scratch) return;
    FC.scratch = newCanvas(256, 256); FC.work = newCanvas(256, 256);
    FC.ao = newCanvas(1, 32);
    const a = FC.ao.getContext('2d'), gr = a.createLinearGradient(0, 0, 0, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.4)');
    a.fillStyle = gr; a.fillRect(0, 0, 1, 32);
  }
  function poolReset(P) {
    P.map.clear();
    for (const p of P.pages) { p.g.setTransform(1, 0, 0, 1, 0, 0); p.g.clearRect(0, 0, FC_PAGE, FC_PAGE); }
    P.x = 0; P.y = 0; P.rowH = 0; P.pi = 0;
  }
  function fcReset() { FC.resets = (FC.resets || 0) + 1; poolReset(FC); FC.last.clear(); poolReset(TC); }
  // A free w x h rectangle in the pool's pages (row packing), or null when its page budget is used up
  function fcAlloc(P, w, h, max) {
    for (let guard = 0; guard < 16; guard++) {
      if (P.x + w > FC_PAGE) { P.x = 0; P.y += P.rowH; P.rowH = 0; }
      if (P.y + h > FC_PAGE) { P.pi++; P.x = 0; P.y = 0; P.rowH = 0; }
      if (P.pi >= max) return null;
      let p = P.pages[P.pi];
      if (!p) { const c = newCanvas(FC_PAGE, FC_PAGE); p = P.pages[P.pi] = { c, g:c.getContext('2d') }; }
      const r = { pg:P.pi, x:P.x + ATL_PAD, y:P.y + ATL_PAD };
      P.x += w; P.rowH = Math.max(P.rowH, h);
      return r;
    }
    return null;
  }
  // A one-colour silhouette of `src` (0, 0, w, h) into the work canvas at (0, 0)
  function silhouette(src, w, h, color) {
    const s = FC.work.getContext('2d');
    s.setTransform(1, 0, 0, 1, 0, 0); s.globalAlpha = 1; s.globalCompositeOperation = 'source-over';
    s.clearRect(0, 0, w + 4, h + 4); s.drawImage(src, 0, 0, w, h, 0, 0, w, h);
    s.globalCompositeOperation = 'source-in'; s.fillStyle = color; s.fillRect(0, 0, w, h);
    s.globalCompositeOperation = 'source-over';
    return FC.work;
  }
  // Is the enemy drawn as a regular figure this frame (not smoke, a dirt mound or an invisible wisp)?
  function figureVisible(e) {
    if (e.k === 'halalfalo' && e.spawnT > 0.3) return false;
    if (e.dying == null && e.k === 'vorossapkas' && e.burrow && !(e.burrowT < 0.3)) return false;
    if (e.dying == null && e.k === 'hinkypunk' && e.hidden) return false;
    return true;
  }
  const fract = v => v - Math.floor(v);
  // The cache key of the enemy's figure this frame; also stores the quantized walk phase / time to bake it with
  function fcKey(e, time, frozen) {
    if (e._fk && (e.dying != null || frozen || e.petT > 0 || (e._hs && time < e._hs))) return e._fk; // a held pose
    const face = (e.face || 1) > 0 ? 1 : -1, k = e.k;
    let mode, fr, phq, tq;
    if (e.blocked > 0 && !(e.stun > 0)) { // melee strike: quantize the strike cycle, solve for the time that shows it
      const rate = e.def && e.def.boss ? 1 : 1.3;
      fr = Math.floor(meleePhase(e, time) * FC_NS) % FC_NS; mode = 's';
      tq = ((fr + 0.5) / FC_NS - fract((e.seed || 0) * 0.37) + 2) / rate; phq = Math.PI * 0.5;
    } else if (FC_FLOAT[k] || (e.def && e.def.flying)) {
      const fps = FC_FPS[Q], n = Math.round(3 * fps); // a 3 s hover loop
      fr = Math.floor(time * fps) % n; mode = 'f'; tq = fr / fps; phq = tq * 5;
    } else if (e.stun > 0 || e.rootT > 0 || e.gmWait > 0 || e.blocked > 0) {
      fr = Math.floor(time * 2.5) % FC_NI; mode = 'i'; tq = fr / 2.5; phq = 0;
    } else {
      const lm = FC_LOOP[k] || 1, L = TAU * lm, n = Math.min(22, Math.round(FC_NW[Q] * lm)), ph = e.walk || 0;
      fr = Math.floor((((ph % L) + L) % L) / L * n) % n; mode = 'w'; phq = fr / n * L; tq = phq / 5;
    }
    const sig = (FC_WOUND[k] && e.hp < e.maxHp * 0.5 ? 1 : 0) | (e.talk > 0 ? 2 : 0) | (e.howl > 0 ? 4 : 0) | (e.castT > 0 ? 8 : 0) | (e.cast > 0 ? 16 : 0)
      | (e.shielded ? 32 : 0) | (e.gazeT > 0 ? 64 : 0) | (e.dashT > 0 ? 128 : 0) | (e.wet ? 256 : 0) | (e.breathT > 0 ? 512 : 0)
      | (e.cursePend ? 1024 : 0) | (FC_WOUND[k] === 2 && e.stun > 0 ? 2048 : 0) | (e.gazePend ? 4096 : 0) | (e.avadaPend ? 8192 : 0);
    let ext = '';
    if (e.form != null) ext += e.form + (e.formT < 0.4 ? Math.round(e.formT * 10) : '');
    if (e.zig != null) ext += 'z' + Math.round(Math.max(-1, Math.min(1, e.zig / 18)) * 2);
    e._fph = phq; e._ftm = tq;
    e._fk = k + face + mode + fr + '.' + sig + ext;
    return e._fk;
  }
  // Bakes one cell: the figure into the scratch canvas, then outline, figure, rim light and occlusion into a page
  function fcBake(e, key) {
    const bx = FIG_BOX[e.k] || FIG_BOX._, w = bx[0], h = bx[1], ox = bx[2], oy = bx[3];
    const at = fcAlloc(FC, w + ATL_PAD * 2, h + ATL_PAD * 2, FC_PAGES[Q]);
    if (!at) { fcReset(); return null; }
    const S = FC.scratch, sg = S.getContext('2d'), face = (e.face || 1) > 0 ? 1 : -1;
    sg.setTransform(1, 0, 0, 1, 0, 0); sg.globalAlpha = 1; sg.globalCompositeOperation = 'source-over'; sg.clearRect(0, 0, w + 4, h + 4);
    sg.save(); sg.beginPath(); sg.rect(0, 0, w, h); sg.clip();
    sg.setTransform(face * FS, 0, 0, FS, ox, oy);
    const glows = [];
    glowSink = { g:sg, list:glows };
    try { drawFigure(sg, e, e._fph || 0, e._ftm || 0); } catch (err) { /* a broken figure stays blank */ }
    glowSink = null;
    sg.restore();
    for (const q of glows) { q.x -= ox; q.y -= oy; }
    const p = FC.pages[at.pg], pg = p.g;
    pg.setTransform(1, 0, 0, 1, 0, 0); pg.globalAlpha = 1; pg.globalCompositeOperation = 'source-over';
    if (DBG.noPost) pg.drawImage(S, 0, 0, w, h, at.x, at.y, w, h);
    else {
      const sil = silhouette(S, w, h, 'rgba(10,6,14,.82)');
      for (const o of OUTLINE_OFF) pg.drawImage(sil, 0, 0, w, h, at.x + o[0], at.y + o[1], w, h);
      pg.drawImage(S, 0, 0, w, h, at.x, at.y, w, h);
      if (Q > 0) {
        const rim = silhouette(S, w, h, 'rgb(190,215,255)'), wg = rim.getContext('2d');
        wg.globalCompositeOperation = 'destination-out'; wg.drawImage(S, 0, 0, w, h, 1.5, 1.5, w, h); wg.globalCompositeOperation = 'source-over';
        pg.save(); pg.beginPath(); pg.rect(at.x - 1, at.y - 1, w + 2, h + 2); pg.clip();
        pg.globalCompositeOperation = 'source-atop'; pg.globalAlpha = 0.42; pg.drawImage(rim, 0, 0, w, h, at.x, at.y, w, h);
        pg.globalAlpha = 1; pg.drawImage(FC.ao, at.x, at.y + oy - 26, w, 30);
        pg.restore();
      }
    }
    FC.bakes = (FC.bakes || 0) + 1;
    const cell = { pg:at.pg, x:at.x, y:at.y, w, h, ox, oy, glows, tint:null };
    FC.map.set(key, cell);
    return cell;
  }
  // Resolves every enemy's cell for this frame (called from drawGround before the depth-sorted scene)
  let BOSS_LIST = null; // the live enemy list of this frame (Voldemort's link to Nagini)
  function prepareEnemies(B, time) {
    BOSS_LIST = B.enemies;
    FC.frame++;
    if (DBG.noAtlas) return;
    fcInit();
    if (FC.battle !== B || FC.q !== Q) { FC.battle = B; FC.q = Q; fcReset(); }
    let budget = FC_BUDGET[Q];
    const frozen = B.freeze > 0;
    const one = e => {
      if (!figureVisible(e)) return;
      const key = fcKey(e, time, frozen && e.dying == null), pre = e.k + ((e.face || 1) > 0 ? 1 : -1);
      let c = FC.map.get(key);
      if (!c && budget > 0) { budget--; c = fcBake(e, key); }
      if (!c) c = FC.last.get(pre); // not baked yet: the last cell of the same kind and facing
      if (c) { FC.last.set(pre, c); e.atl = c; e.atlF = FC.frame; }
    };
    for (const e of B.enemies) one(e);
    if (B.corpses) for (const e of B.corpses) one(e);
  }
  // Recorded glows of a cell, replayed additively (in the blit's transform, origin at the feet)
  function replayGlows(g, s) {
    if (!s.glows.length) return;
    const op = g.globalCompositeOperation, a0 = g.globalAlpha, add = op === 'source-over';
    if (add) g.globalCompositeOperation = 'lighter';
    for (const q of s.glows) {
      const a = q.a * a0 * (add ? 0.8 : 1);
      if (a <= 0.01) continue;
      g.globalAlpha = Math.min(1, a); g.drawImage(glowSprite(q.color), q.x - q.r, q.y - q.r, q.r * 2, q.r * 2);
    }
    g.globalAlpha = a0; g.globalCompositeOperation = op;
  }
  // A tinted copy of a cell in one colour, baked on first use into the tint pages (or null when they are full)
  function cellTint(s, color) {
    const m = s.tint || (s.tint = {});
    let t = m[color];
    if (t) return t;
    const p = FC.pages[s.pg]; if (!p) return null;
    const at = fcAlloc(TC, s.w + ATL_PAD * 2, s.h + ATL_PAD * 2, TC_PAGES[Q]);
    if (!at) { // full: start the tint pages over (every cell forgets its tints)
      poolReset(TC); for (const c of FC.map.values()) c.tint = null;
      return null;
    }
    const pg = TC.pages[at.pg].g, w = s.w + 2, h = s.h + 2;
    pg.save(); pg.setTransform(1, 0, 0, 1, 0, 0); pg.beginPath(); pg.rect(at.x - 1, at.y - 1, w, h); pg.clip();
    pg.globalAlpha = 1; pg.globalCompositeOperation = 'source-over'; pg.drawImage(p.c, s.x - 1, s.y - 1, w, h, at.x - 1, at.y - 1, w, h);
    pg.globalCompositeOperation = 'source-in'; pg.fillStyle = color; pg.fillRect(at.x - 1, at.y - 1, w, h);
    pg.restore();
    t = m[color] = at;
    return t;
  }
  function slotTint(g, s, color, alpha) {
    if (alpha <= 0.01) return;
    const t = cellTint(s, color); if (!t) return;
    const a0 = g.globalAlpha;
    g.globalAlpha = a0 * Math.min(1, alpha);
    g.drawImage(TC.pages[t.pg].c, t.x, t.y, s.w, s.h, -s.ox, -s.oy, s.w, s.h);
    g.globalAlpha = a0;
  }
  // A Red Cap moving underground: a travelling dirt mound, the tip of its cap poking out now and then.
  function drawBurrow(g, e, time) {
    const x = e.x, y = e.y + 8, sd = e.seed || 0, wob = Math.sin(time * 14 + sd) * 0.6;
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, x, y + 1, 9, 3.2);
    g.fillStyle = '#5a4630'; ellipse(g, x, y - 1.5 + wob * 0.3, 7.5, 3.6);
    g.fillStyle = '#7a6244'; ellipse(g, x - 1.5, y - 2.8 + wob * 0.3, 4.6, 2);
    g.fillStyle = '#3e3020'; for (let i = 0; i < 4; i++) circle(g, x - 5 + i * 3.4 + wob, y + 1 + (i % 2), 0.9);
    if (Math.sin(time * 2 + sd) > 0.6) { g.fillStyle = '#a8141a'; poly(g, [[x - 1.5, y - 4], [x + 1.5, y - 4], [x + (e.face || 1) * 2, y - 8]]); }
  }
  // A hidden Hinkypunk: only a faint shimmer in the air.
  function drawHiddenWisp(g, e, time) {
    const x = e.x, y = e.y - 10, sd = e.seed || 0;
    g.save(); g.globalCompositeOperation = 'lighter';
    glow(g, x, y, 12, 'rgba(160,220,170,.6)', 0.1 + Math.sin(time * 4 + sd) * 0.05);
    g.fillStyle = 'rgba(200,240,210,.3)';
    for (let i = 0; i < 3; i++) { const a = time * 2.4 + i * 2.1 + sd; star(g, x + Math.cos(a) * 6, y + Math.sin(a * 1.3) * 8, 1 + 0.6 * Math.sin(time * 6 + i), a); }
    g.restore();
  }
  // Dolohov's purple curse: a crackling beam from his wand to the tower (world space, additive).
  function curseBeam(g, x1, y1, x2, y2, time, k) {
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
    const n = 9, dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    for (const [w, col] of [[5, `rgba(150,50,230,${(0.35 * k).toFixed(3)})`], [1.8, `rgba(235,190,255,${(0.9 * k).toFixed(3)})`]]) {
      g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1);
      for (let i = 1; i < n; i++) { const u = i / n, j = Math.sin(time * 47 + i * 2.3) * 4 * Math.sin(u * Math.PI); g.lineTo(x1 + dx * u + nx * j, y1 + dy * u + ny * j); }
      g.lineTo(x2, y2); g.stroke();
    }
    glow(g, x2, y2, 22, 'rgba(180,80,255,.9)', 0.7 * k); glow(g, x1, y1, 10, 'rgba(220,160,255,.9)', 0.8 * k);
    g.restore();
  }
  // The basilisk's petrifying gaze: a pale yellow 70-degree cone (range 180) from its eyes (world space, additive).
  function gazeCone(g, x, y, dir, time, k) {
    const R = 180, half = 35 * Math.PI / 180;
    g.save(); g.globalCompositeOperation = 'lighter';
    const gr = g.createRadialGradient(x, y, 4, x, y, R);
    gr.addColorStop(0, `rgba(255,235,90,${(0.45 * k).toFixed(3)})`); gr.addColorStop(0.7, `rgba(255,220,60,${(0.16 * k).toFixed(3)})`); gr.addColorStop(1, 'rgba(255,210,40,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x, y); g.arc(x, y, R, dir - half, dir + half); g.closePath(); g.fill();
    g.strokeStyle = `rgba(255,240,150,${(0.25 * k).toFixed(3)})`; g.lineWidth = 1;
    for (let i = 0; i < 3; i++) { const rr = ((time * 120 + i * 60) % R); g.beginPath(); g.arc(x, y, rr, dir - half, dir + half); g.stroke(); }
    g.restore();
  }

  function drawEnemy(g, e, time, frozen) {
    const ph = e.walk || 0;
    const big = e.def && e.def.size ? e.def.size / 24 : 1, flying = !!(e.def && e.def.flying), alive = e.dying == null;
    // Death Eaters arrive as streaks of black smoke and materialise.
    if (e.k === 'halalfalo' && e.spawnT > 0.3) {
      g.save(); g.translate(e.x, e.y - 10);
      for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(8,6,12,${0.5 - i * 0.07})`; circle(g, -(e.face || 1) * i * 6, Math.sin(time * 9 + i) * 2, 9 - i); }
      g.restore();
      return;
    }
    if (e.k === 'vorossapkas' && e.burrow && alive && !(e.burrowT < 0.3)) { drawBurrow(g, e, time); return; }
    if (e.k === 'hinkypunk' && e.hidden && alive) { drawHiddenWisp(g, e, time); return; }
    const phased = e.phase != null && hasPhase(e);
    if (phased) bossPhaseUnder(g, e, time); // boss phase >= 2: ground aura and body glow
    g.save(); g.translate(e.x, e.y + 8);
    let sink = 0, dieP = -1;
    if (!alive) { // per-type death animation (see death())
      const max = e.dieMax || 0.6, p = clamp01(1 - e.dying / max), fc = e.face || 1, dk = e.deathKind;
      dieP = p;
      const fadeAt = dk === 'topple' || dk === 'fall' ? 0.55 : 0.4;
      g.globalAlpha = p < fadeAt ? 1 : Math.max(0, (1 - p) / (1 - fadeAt));
      if (dk === 'fall') { const k = easeOut(Math.min(1, p * 3)); g.rotate(-fc * k * 1.45); g.translate(0, -k * 2); }
      else if (dk === 'topple') { const k = Math.min(1, p * 1.7); g.rotate(fc * k * k * 1.35); }
      else if (dk === 'flip') { const k = Math.min(1, p * 4); g.translate(0, -8 * Math.sin(k * Math.PI) - 6 * k); g.scale(1, 1 - 2 * k); g.translate(0, k * 6); }
      else if (dk === 'ash') sink = Math.min(1, p * 1.3);
      else if (dk === 'ecto') { g.translate(0, -p * 34); g.scale(1 + p * 0.4, 1 - p * 0.3); }
      else if (dk === 'collapse') { const k = Math.min(1, p * 2); g.scale(1 + k * 0.15, 1 - k * 0.55); }
      else if (dk === 'pop') { const k = easeOut(p); g.translate(0, -10 - k * 6); g.scale(1 + k * 0.9, 1 + k * 0.9); g.translate(0, 10); g.globalAlpha = 1 - p; }
      else if (dk === 'disapp') { // v2.1 disapparition: a sharp twist on the spot, the figure wrung into a thin dark streak
        const k = easeOut(Math.min(1, p * 1.25)), sp = Math.sin(p * 30) * (1 - p) * 0.12;
        g.translate(0, -k * 6); g.rotate(sp); g.scale(Math.max(0.04, 1 - k * 0.96), 1 + k * 0.5);
        g.globalAlpha = p < 0.55 ? 1 : Math.max(0, (1 - p) / 0.45);
      } else if (dk === 'slump') { // v2.1 an Inferius: the knees go, it folds forward into a heap
        const k = Math.min(1, p * 1.6), fc2 = e.face || 1;
        g.rotate(fc2 * k * 0.5); g.scale(1 + k * 0.3, 1 - k * 0.7);
        g.globalAlpha = p < 0.6 ? 1 : Math.max(0, (1 - p) / 0.4);
      } else if (dk === 'dissolve') { // v2.1 a dementor: rises, its rags spread and it thins into mist
        g.translate(0, -p * 26); g.scale(1 + p * 0.55, 1 + p * 0.25);
        g.globalAlpha = Math.max(0, 1 - p * 1.15);
      }
      else g.translate(0, p * 4);
    }
    let rise = 0;
    if (sink > 0) rise = sink; // crumbling into the ground
    if (e.k === 'inferus' && e.spawnT > 0) rise = e.spawnT / 0.9; // climbing out of the ground
    if (e.k === 'vorossapkas' && alive && e.burrowT < 0.3) rise = e.burrow ? e.burrowT / 0.3 : 1 - e.burrowT / 0.3; // diving in / popping out
    if (e.k === 'akromantula' && e.spawnT > 0) { // dropping on a silk thread
      const h = 70 * (e.spawnT / 0.6);
      g.strokeStyle = 'rgba(230,230,230,.5)'; g.lineWidth = 0.6; line(g, 0, -h - 80, 0, -h - 8);
      g.translate(0, -h);
    }
    if (e.k === 'halalfalo' && e.spawnT > 0) g.globalAlpha = 1 - e.spawnT / 0.3;
    if (e.k === 'hinkypunk' && alive && e.revealT > 0 && e.revealT < 0.6) g.globalAlpha *= 0.4 + 0.6 * (Math.sin(time * 40) * 0.5 + 0.5); // flickering out
    // v2.1 Wingardium Leviosa: the figure floats up, bobbing (visual only; the spell's knock-back and stun are the game's)
    const lift = alive && e._liftE > time ? Math.sin(clamp01(1 - (e._liftE - time) / (e._liftD || 1.2)) * Math.PI) : 0;
    if (!flying) shadow(g, 0, 0, 8 * big * (1 - lift * 0.4), 3 * big * (1 - lift * 0.4));
    else { g.fillStyle = 'rgba(0,0,0,.22)'; ellipse(g, 0, 2, 7, 2.5); }
    if (lift > 0) { g.translate(Math.sin(time * 5 + (e.seed || 0)) * 1.5 * lift, -lift * (18 + Math.sin(time * 4) * 2)); g.rotate(Math.sin(time * 3 + (e.seed || 0)) * 0.18 * lift); }
    if (rise > 0) { g.beginPath(); g.rect(-120, -200, 240, 200); g.clip(); g.translate(0, rise * 36 * Math.max(1, big)); }
    let sx = 1, sy = 1;
    if (e.hitT > 0) { // hit reaction: squash, pushed away from the hit and tilted back
      const k = e.hitT / 0.12, dir = e.hitDir || -(e.face || 1);
      sx = 1 + 0.12 * k; sy = 1 - 0.1 * k; g.translate(dir * 2.5 * k, 0); g.rotate(dir * 0.12 * k);
    }
    if (alive && e.kbT > 0) { // knocked back: a stagger, leaning away from the push
      const k = Math.sin(Math.min(1, e.kbT / 0.35) * Math.PI), f = e.face || 1;
      g.translate(-f * 3 * k, 0); g.rotate(-f * 0.22 * k);
    }
    if (alive && !flying && !(e.spawnT > 0)) { // weight: a squash at each footfall; standing figures breathe
      const still = e.blocked > 0 || e.stun > 0 || e.gmWait > 0 || e.rootT > 0 || frozen || e.petT > 0;
      if (!still) {
        const f = 1 - Math.abs(Math.cos(ph)), k = f * f * (BODY_HEAVY[e.k] != null ? BODY_HEAVY[e.k] : 0.035); sx *= 1 + k * 0.7; sy *= 1 - k;
        // v2.1 gait per kind: heavy walkers roll from foot to foot and lean into the stride, runners lean forward
        const gt = GAIT[e.k], fc = e.face || 1;
        if (gt) { const gp = ph * (gt.m || 1); g.rotate(Math.sin(gp) * (gt.roll || 0) + fc * (gt.lean || 0)); if (gt.bob) g.translate(0, -Math.abs(Math.sin(gp)) * gt.bob); }
        // wounded (below 35 %): a limp - the body drops onto the bad leg every other step and hunches forward
        if (e.hp < e.maxHp * 0.35 && !(e.def && e.def.boss && !e.def.limp)) {
          const lp = Math.max(0, Math.sin(ph * ((gt && gt.m) || 1))), lb = Math.min(1.6, big);
          g.translate(0, lp * 2.2 * lb); g.rotate(fc * 0.09 - fc * lp * 0.07);
        }
      } else if (!frozen && !(e.petT > 0)) sy *= 1 + 0.022 * Math.sin(time * 2.4 + (e.seed || 0));
    }
    if (alive && e._hs > time) { sx *= 1.06; sy *= 0.94; } // v2.1 visual hit-stop of a big spell: the pose holds, squashed
    if (e.blocked > 0 && !(e.stun > 0) && alive) { // striking at the blocker: wind-up, release, recover
      const q = meleePhase(e, time), f = e.face || 1, k = big > 1.4 ? 1.6 : 1;
      const off = q < 0.55 ? -2.2 * (q / 0.55) * (q / 0.55) : q < 0.68 ? -2.2 + 7.2 * ((q - 0.55) / 0.13) : 5 * (1 - (q - 0.68) / 0.32) * (1 - (q - 0.68) / 0.32);
      g.translate(f * off * k, 0); g.rotate(f * (q < 0.55 ? -0.08 * q / 0.55 : q < 0.68 ? 0.1 : 0.1 * (1 - (q - 0.68) / 0.32)));
    }
    if (e.danceT > 0 && alive) { // Tarantallegra: hopping and twisting on the spot
      g.translate(Math.sin(time * 14 + (e.seed || 0)) * 3, -Math.abs(Math.sin(time * 14 + (e.seed || 0))) * 5);
      g.rotate(Math.sin(time * 7 + (e.seed || 0)) * 0.25);
    }
    const s = e.atl;
    if (s && e.atlF === FC.frame && FC.pages[s.pg]) { // the figure's cached cell (already facing its way)
      g.scale(sx, sy);
      g.drawImage(FC.pages[s.pg].c, s.x, s.y, s.w, s.h, -s.ox, -s.oy, s.w, s.h);
      // Hit flash / time-turner frost / petrified stone / death fade: silhouette tints over the sprite
      if (e.flash > 0) slotTint(g, s, '#ffffff', Math.min(1, e.flash / 0.08) * 0.85);
      if (frozen) slotTint(g, s, 'rgb(150,195,255)', 0.45);
      if (e.petT > 0 && alive) slotTint(g, s, 'rgb(150,146,136)', Math.min(0.85, e.petT * 2));
      if (dieP >= 0) {
        if (dieP < 0.14) slotTint(g, s, '#ffffff', (1 - dieP / 0.14) * 0.8 * flashK(0.35)); // death white flash
        slotTint(g, s, e.deathKind === 'ecto' || e.deathKind === 'pop' || e.deathKind === 'dissolve' ? 'rgb(200,235,255)' : '#08060a', dieP * 0.65);
      }
      if (phased) bossPhaseTint(g, e, s);
      replayGlows(g, s);
      g.scale(e.face || 1, 1);
    } else { // no atlas slot (portraits, an overfull atlas): draw the figure directly
      g.scale((e.face || 1) * sx, sy);
      g.save(); g.scale(FS, FS); drawFigure(g, e, ph, time); g.restore();
    }
    if ((e.flash > 0 || frozen) && Q > 0) {
      g.globalCompositeOperation = 'lighter';
      glow(g, 0, -12 * FS, 12 * FS * (FLASH_R[e.k] || 1), frozen ? 'rgba(120,170,255,.6)' : 'rgba(255,255,255,.8)', frozen ? 0.35 : Math.min(1, e.flash / 0.08) * 0.5);
      g.globalCompositeOperation = 'source-over';
    }
    if (e.petT > 0 && alive) { // stone cracks over the tint
      const h = (FIG_H[e.k] || 26) * FS;
      g.strokeStyle = 'rgba(60,56,50,.8)'; g.lineWidth = 1;
      line(g, -3, -h * 0.8, 1, -h * 0.5); line(g, 1, -h * 0.5, -2, -h * 0.2); line(g, 1, -h * 0.5, 4, -h * 0.4);
    }
    if (e.pigT > 0 && alive) { // Hagrid's curse: a curly pink pig's tail and a pink shimmer
      g.scale(FS, FS);
      g.strokeStyle = '#ff9ac0'; g.lineWidth = 1.3; g.beginPath();
      for (let i = 0; i < 14; i++) { const an = i * 0.7 + time * 6, r = 1 + i * 0.18; g.lineTo(-8 - i * 0.35 + Math.cos(an) * r, -10 + Math.sin(an) * r); }
      g.stroke();
      g.globalCompositeOperation = 'lighter'; glow(g, 0, -12, 14 * (FLASH_R[e.k] || 1), 'rgba(255,120,170,.55)', 0.35 + 0.1 * Math.sin(time * 6)); g.globalCompositeOperation = 'source-over';
    }
    g.restore();
    // Live world-space extras of the new enemies
    if (alive) {
      if (e.k === 'dolohov' && e.castT > 0 && e.castAt) {
        const f = e.face || 1, k = FS * DOLO_S;
        curseBeam(g, e.x + f * 14 * k, e.y + 8 - 39 * k, e.castAt.x, e.castAt.y - 12, time, Math.min(1, e.castT * 3));
      }
      if (e.k === 'bazilliszkusz' && e.gazeT > 0) {
        const f = e.face || 1, k = FS * BAS_S;
        gazeCone(g, e.x + f * 16.5 * k, e.y + 8 - 29.6 * k, e.gazeDir == null ? (f > 0 ? 0 : Math.PI) : e.gazeDir, time, Math.min(1, e.gazeT * 3));
      }
      if (e.k === 'grindylow' && e.wet) { // ripples around its feet
        g.strokeStyle = 'rgba(190,225,255,.35)'; g.lineWidth = 0.8;
        for (let i = 0; i < 2; i++) { const p = (time * 1.6 + i * 0.5 + (e.seed || 0)) % 1; g.globalAlpha = 1 - p; g.beginPath(); g.ellipse(e.x, e.y + 9, 4 + p * 9, 1.5 + p * 3, 0, 0, TAU); g.stroke(); }
        g.globalAlpha = 1;
      }
    }
    if (alive && !e.hidden) bodyStatus(g, e, big, flying, time, frozen);
    if (alive && e.blocked > 0 && !(e.stun > 0)) { // the slash of the release
      const q = meleePhase(e, time);
      if (q > 0.56 && q < 0.8) {
        const a = (q - 0.56) / 0.24, f = e.face || 1, r = 12 * Math.max(1, big), cx = e.x + f * (8 + 6 * big), cy = e.y - 6 * big;
        g.strokeStyle = 'rgba(255,245,225,' + (0.85 * (1 - a)).toFixed(3) + ')'; g.lineWidth = 2.2 * (1 - a) + 0.6;
        g.beginPath(); g.arc(cx, cy, r, f > 0 ? -1.4 + a * 0.6 : Math.PI + 1.4 - a * 0.6, f > 0 ? 0.2 + a * 0.9 : Math.PI - 0.2 - a * 0.9, f < 0); g.stroke();
      }
    }
    if (alive && BOSS_FX[e.k]) BOSS_FX[e.k](g, e, time);
    if (phased) bossPhaseOver(g, e, time); // boss phase motes and the phase-change burst
    if (e.danceT > 0 && alive && Math.sin(time * 6 + (e.seed || 0)) > 0.6) { if (typeof ICON !== 'undefined') ICON.draw(g, 'note', e.x + 10, e.y - 30, 13); }
    if (e.stuck && e.stuck.length && alive) drawStuck(g, e, big);
    if (!alive) return;
    if ((e.stun > 0 || frozen) && !flying) {
      const top = e.y + 8 - 30 * big * FS, R = 8 * Math.min(1.6, Math.max(1, big * 0.8));
      if (!frozen && Q > 0) { g.strokeStyle = 'rgba(255,230,128,.45)'; g.lineWidth = 0.8; ringE(g, e.x, top, R, R * 0.32); } // v2.1 the orbit of the circling stars
      g.fillStyle = frozen ? '#9cf' : '#ffe680';
      for (let i = 0; i < 3; i++) { const a = time * 5 + i * TAU / 3, d = 0.75 + 0.25 * Math.sin(a); star(g, e.x + Math.cos(a) * R, top + Math.sin(a) * R * 0.32, 2.4 * d, a); }
    }
    if (e.k === 'bellatrix' && e.talk > 0) bubble(g, e.x + 18, e.y - 62, 'Hahaha!');
  }
  // Melee cycle 0..1 of a blocked enemy (about 1.3 strikes a second, desynchronised by the seed)
  const meleePhase = (e, time) => (time * (e.def.boss ? 1 : 1.3) + (e.seed || 0) * 0.37) % 1;
  // Boss signatures, in world space over the figure (cheap: cached glows, a few strokes)
  const BOSS_FX = {
    fenrir(g, e, time) { // breath steaming from the muzzle, red eyes; howling: shock rings
      const f = e.face || 1, k = FS * 1.45, hx = e.x + f * 17 * k, hy = e.y + 8 - 30 * k;
      g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, hx - f * 3, hy - 3, 5, 'rgba(255,40,30,.9)', 0.6 + 0.3 * Math.sin(time * 5));
      g.restore();
      const p = (time * 0.7 + (e.seed || 0)) % 1;
      g.fillStyle = 'rgba(220,225,235,' + (0.35 * (1 - p)).toFixed(3) + ')'; circle(g, hx + f * (4 + p * 12), hy + 2 - p * 8, 2 + p * 5);
      if (e.howl > 0) { for (let i = 0; i < 2; i++) { const q = (time * 2.2 + i * 0.5) % 1; g.strokeStyle = 'rgba(255,200,170,' + (0.6 * (1 - q)).toFixed(3) + ')'; g.lineWidth = 2; g.beginPath(); g.arc(hx, hy, 8 + q * 40, f > 0 ? -0.9 : Math.PI - 0.9, f > 0 ? 0.9 : Math.PI + 0.9); g.stroke(); } }
    },
    bellatrix(g, e, time) { // wild wand sparks spiralling round her, a trail of black smoke
      const f = e.face || 1, k = FS * 1.25, wx = e.x + f * 14 * k, wy = e.y + 8 - 22 * k;
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) { const a = time * 6 + i * 2.1, r = 6 + 3 * Math.sin(time * 3 + i); glow(g, wx + Math.cos(a) * r, wy + Math.sin(a) * r * 0.6, 4, 'rgba(200,120,255,.9)', 0.6); }
      g.restore();
      for (let i = 0; i < 3; i++) { const p = (time * 1.2 + i / 3) % 1; g.fillStyle = 'rgba(14,10,18,' + (0.35 * (1 - p)).toFixed(3) + ')'; circle(g, e.x - f * (6 + p * 18), e.y + 2 - p * 10, 3 + p * 4); }
    },
    dolohov(g, e, time) { // purple flame on the casting hand
      const f = e.face || 1, k = FS * DOLO_S, hx = e.x + f * 12 * k, hy = e.y + 8 - 24 * k;
      g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, hx, hy, 9 + 2 * Math.sin(time * 11), 'rgba(170,80,255,.9)', e.castT > 0 ? 1 : 0.55);
      for (let i = 0; i < 2; i++) { const p = (time * 2.4 + i * 0.5) % 1; glow(g, hx + Math.sin(time * 7 + i) * 2, hy - p * 12, 4 * (1 - p) + 1, 'rgba(210,150,255,.9)', 0.8 * (1 - p)); }
      g.restore();
    },
    voldemort(g, e, time) { // a ribbon of green light from Nagini while she shields him; dark smoke at the hem
      if (e.shielded) {
        let n = null; for (const o of (BOSS_LIST || [])) if (o.k === 'nagini' && !o.dead) { n = o; break; }
        if (n) {
          const x1 = n.x, y1 = n.y - 6, x2 = e.x, y2 = e.y - 30;
          g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = 'rgba(90,255,130,.35)'; g.lineWidth = 3; g.setLineDash([6, 8]); g.lineDashOffset = -time * 40;
          g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo((x1 + x2) / 2, Math.min(y1, y2) - 30, x2, y2); g.stroke(); g.setLineDash([]);
          const p = (time * 0.8) % 1, mx = (1 - p) * (1 - p) * x1 + 2 * (1 - p) * p * (x1 + x2) / 2 + p * p * x2, my = (1 - p) * (1 - p) * y1 + 2 * (1 - p) * p * (Math.min(y1, y2) - 30) + p * p * y2;
          glow(g, mx, my, 7, 'rgba(120,255,150,.9)', 0.8); g.restore();
        }
      }
      for (let i = 0; i < 3; i++) { const p = (time * 0.9 + i / 3) % 1; g.fillStyle = 'rgba(8,10,8,' + (0.3 * (1 - p)).toFixed(3) + ')'; circle(g, e.x + Math.sin(i * 2 + time) * 8, e.y + 6 - p * 8, 4 + p * 5); }
    },
    nagini(g, e, time) { // flicking tongue glint and a dust wake
      const f = e.face || 1, p = (time * 1.1 + (e.seed || 0)) % 1;
      g.fillStyle = 'rgba(120,110,90,' + (0.3 * (1 - p)).toFixed(3) + ')'; ellipse(g, e.x - f * (14 + p * 16), e.y + 8, 3 + p * 5, 1.5 + p * 1.5);
    },
    bazilliszkusz(g, e, time) { // glinting yellow eyes, a dust wake behind the coils
      const f = e.face || 1, k = FS * BAS_S, hx = e.x + f * 16.5 * k, hy = e.y + 8 - 29.6 * k;
      g.save(); g.globalCompositeOperation = 'lighter'; glow(g, hx, hy, 6 + 2 * Math.sin(time * 4), 'rgba(255,226,60,.9)', e.gazeT > 0 ? 1 : 0.5); g.restore();
      for (let i = 0; i < 2; i++) { const p = (time * 0.9 + i * 0.5 + (e.seed || 0)) % 1; g.fillStyle = 'rgba(70,90,60,' + (0.3 * (1 - p)).toFixed(3) + ')'; ellipse(g, e.x - f * (20 + p * 22), e.y + 8, 4 + p * 7, 2 + p * 2); }
    },
  };
  // Footfall squash strength per kind (heavy walkers sink more); the default is 0.035
  // v2.1 gait per kind (in the blit transform): roll = side-to-side sway, lean = forward lean, bob = extra lift, m = the
  // walk-phase multiplier of the figure's own stride
  const GAIT = { troll:{ roll:0.05, lean:0.03, m:0.6 }, orias:{ roll:0.06, lean:0.04, m:0.6 }, inferus:{ roll:0.07, lean:0.08, m:0.7 },
    farkas:{ lean:0.07, bob:1.2, m:1.3 }, fenrir:{ lean:0.05, m:1.1 }, halalfalo:{ lean:0.04 }, fejvadasz:{ lean:0.06, bob:0.6 },
    vorossapkas:{ lean:0.1, bob:1 }, akromantula:{ bob:0.5, m:2 }, bellatrix:{ lean:0.03 }, dolohov:{ lean:0.03 } };
  const BODY_HEAVY = { troll:0.09, orias:0.11, fenrir:0.05, durrfarku:0.05, inferus:0.05, akromantula:0.02, tundermano:0, mumus:0.02 };
  // Body heights (logical units) for the status props, beside the art's FIG_H below
  const BODY_H = { halalfalo:30, bellatrix:46, farkas:26, akromantula:16, inferus:28, troll:40, orias:60, dementor:42, fenrir:52, nagini:22, voldemort:48 };
  // Baked status props: four flame frames, a frost crystal cluster, a poison bubble
  const flameFrame = i => gmSpr('stflame' + i, 12, 18, g => {
    const sw = [0, 1.2, -0.8, 0.6][i], h = [15, 13, 16, 14][i];
    g.fillStyle = 'rgba(255,90,20,.85)'; g.beginPath(); g.moveTo(1.5, 17); g.quadraticCurveTo(1, 9, 6 + sw, 17 - h); g.quadraticCurveTo(11, 9, 10.5, 17); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,200,60,.95)'; g.beginPath(); g.moveTo(3.4, 17); g.quadraticCurveTo(3.2, 12, 6 + sw * 0.6, 17 - h * 0.62); g.quadraticCurveTo(8.8, 12, 8.6, 17); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,250,210,.9)'; ellipse(g, 6, 15.5, 1.4, 1.6);
  });
  const frostSpr = () => gmSpr('stfrost', 26, 12, g => {
    g.fillStyle = 'rgba(200,230,255,.5)'; ellipse(g, 13, 8, 12, 3.6);
    g.fillStyle = 'rgba(235,248,255,.95)';
    for (const [x, h, w] of [[4, 6, 2], [8, 9, 2.4], [12, 5, 2], [16, 8, 2.4], [21, 6, 2]]) poly(g, [[x - w, 9], [x, 9 - h], [x + w, 9]]);
    g.fillStyle = 'rgba(150,200,255,.55)'; for (const x of [8, 16]) poly(g, [[x, 9], [x, 1], [x + 2.4, 9]]);
  });
  const hazeSpr = k => gmSpr('sthaze' + k, 48, 48, g => {
    const gr = g.createRadialGradient(24, 24, 0, 24, 24, 24), c = k === 'burn' ? '255,120,40' : '110,210,70';
    gr.addColorStop(0, 'rgba(' + c + ',.55)'); gr.addColorStop(0.6, 'rgba(' + c + ',.2)'); gr.addColorStop(1, 'rgba(' + c + ',0)');
    g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
  });
  const bubbleSpr = () => gmSpr('stbubble', 8, 8, g => {
    g.fillStyle = 'rgba(120,220,80,.75)'; circle(g, 4, 4, 3.4); g.fillStyle = 'rgba(230,255,200,.85)'; circle(g, 2.8, 2.8, 1.1);
  });
  // v2.1 an ice crust: jagged translucent shards growing up the legs and body (frozen / Petrificus)
  const iceSpr = () => gmSpr('stice', 34, 40, g => {
    g.fillStyle = 'rgba(170,215,255,.42)'; poly(g, [[3, 39], [1, 24], [6, 14], [11, 6], [17, 2], [24, 7], [29, 15], [33, 26], [31, 39]]);
    g.fillStyle = 'rgba(225,244,255,.75)';
    for (const [x, b, hh, w] of [[5, 39, 18, 3], [10, 39, 27, 3.5], [16, 39, 36, 3], [22, 39, 30, 3.5], [28, 39, 20, 3]]) poly(g, [[x - w, b], [x - w * 0.3, b - hh], [x + w, b - hh * 0.6], [x + w * 0.8, b]]);
    g.fillStyle = 'rgba(120,175,240,.5)'; for (const x of [8, 19, 26]) poly(g, [[x, 39], [x + 1, 16], [x + 3, 39]]);
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(9, 30); g.lineTo(12, 14); g.moveTo(20, 28); g.lineTo(18, 8); g.stroke();
  });
  // Status visuals on an enemy's body, in world space (baked sprites, no gradients)
  function bodyStatus(g, e, big, flying, time, frozen) {
    const h = (BODY_H[e.k] || FIG_H[e.k] || 26) * FS, y0 = e.y + 8 - (flying ? 10 : 0), sd = e.seed || 0;
    if (frozen || e._iceE > time) { // v2.1 ice crust up the body, a glint running over it
      const k = frozen ? 1 : Math.min(1, (e._iceE - time) * 3, (time - (e._iceS || 0)) * 6), w = 26 * Math.min(2, Math.max(0.8, big)), hh = Math.min(h * 0.8, w * 1.4);
      g.globalAlpha = k; g.drawImage(iceSpr(), e.x - w / 2, y0 - hh, w, hh);
      if (Q > 0) { g.globalCompositeOperation = 'lighter'; const gl = (time * 0.8 + sd) % 1.6; if (gl < 1) star(g, e.x - w * 0.3 + gl * w * 0.6, y0 - hh * (0.3 + gl * 0.5), 2, time * 3); g.globalCompositeOperation = 'source-over'; }
      g.globalAlpha = 1;
    }
    if (e.blindT > 0) { // v2.1 dazzled: a white glare over the eyes, little stars blinking round the head
      const hy = y0 - h * 0.92;
      g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, e.x + (e.face || 1) * 2, hy, 9 * Math.min(1.5, big), 'rgba(255,250,215,.9)', 0.55 + 0.2 * Math.sin(time * 12 + sd));
      g.fillStyle = '#fffbe0';
      for (let i = 0; i < 3; i++) { const a = time * 3 + i * 2.1 + sd, tw = Math.abs(Math.sin(time * 7 + i)); star(g, e.x + Math.cos(a) * 9, hy - 3 + Math.sin(a) * 3, 1 + tw * 1.2, a); }
      g.restore();
    }
    if (e.plateT > 0 && Q > 0) { // v2.1 Reducto: the broken plate - shards spinning off the body and glinting
      g.fillStyle = 'rgba(200,210,225,.9)';
      for (let i = 0; i < 3; i++) {
        const p = (time * 0.9 + i / 3 + sd * 0.1) % 1, x = e.x + (i - 1) * 6 * big + Math.sin(i * 2 + p * 3) * 3, y = y0 - h * (0.75 - p * 0.75), a = time * 6 + i;
        g.globalAlpha = 1 - p; g.save(); g.translate(x, y); g.rotate(a); poly(g, [[-2.2, 0], [0, -1.6], [2.4, 0.4], [0, 1.2]]); g.restore();
      }
      g.globalAlpha = 1;
    }
    if (e.burnT > 0 || e.poiT > 0) { // a baked haze over the body (no atlas tint: a silhouette pass per colour is too dear)
      const r = h * 0.62 * Math.max(1, big * 0.8), cy = y0 - h * 0.5;
      g.save();
      if (e.burnT > 0) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.5 + 0.2 * Math.sin(time * 17 + sd); g.drawImage(hazeSpr('burn'), e.x - r, cy - r, r * 2, r * 2); }
      if (e.poiT > 0) { g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.55 + 0.15 * Math.sin(time * 5 + sd); g.drawImage(hazeSpr('poison'), e.x - r, cy - r, r * 2, r * 2); }
      g.restore();
    }
    if (e.burnT > 0 && Q > 0) { // tongues of fire licking up the body
      const n = big > 1.4 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const fr = Math.floor(time * 12 + i * 1.7 + sd) & 3, ox = (i - (n - 1) / 2) * 7 * big, oy = -h * (0.25 + 0.3 * (i % 2));
        const sc = (0.8 + 0.25 * Math.sin(time * 9 + i)) * Math.min(1.6, big);
        g.drawImage(flameFrame(fr), e.x + ox - 6 * sc, y0 + oy - 17 * sc, 12 * sc, 18 * sc);
      }
    }
    if (e.poiT > 0) { // bubbles rising off the body
      const sp = bubbleSpr();
      for (let i = 0; i < 3; i++) {
        const p = (time * 0.9 + i / 3 + sd * 0.13) % 1, x = e.x + Math.sin(sd + i * 2.3 + p * 4) * 6 * big, y = y0 - h * (0.3 + p * 0.9);
        g.globalAlpha = Math.sin(p * Math.PI); g.drawImage(sp, x - 3 - p * 1.5, y - 3 - p * 1.5, 6 + p * 3, 6 + p * 3);
      }
      g.globalAlpha = 1;
    }
    if ((e.slowT > 0 || frozen) && !flying) { const w = 26 * Math.min(1.8, big); g.drawImage(frostSpr(), e.x - w / 2, y0 - 9 * (w / 26), w, 12 * (w / 26)); }
    if (e.confuse > 0) { // a dizzy swirl over the head
      g.strokeStyle = 'rgba(214,168,255,.85)'; g.lineWidth = 1.4; g.beginPath();
      for (let i = 0; i <= 10; i++) { const a = time * 7 + i * 0.6, r = 2 + i * 0.5, x = e.x + Math.cos(a) * r, y = y0 - h - 6 + Math.sin(a) * r * 0.4; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    }
  }
  /* Floating health bar of an enemy (index.html calls it): a dark frame, the fill with a highlight, a pale chip that
   * trails the lost health, an armour cap (steel, left) and a magic-resist cap (blue, right), a cyan shield band while
   * a shield holds (Protego Diabolica, Nagini's protection), quarter notches on the wide bars, a gold frame on elites
   * and a red one with the phase ticks on bosses. Only rectangles. */
  function drawHpBar(g, e, x, y, w, time, ticks) {
    const big = e.def.boss || e.def.elite, h = big ? 6 : 4, fr = Math.max(0, Math.min(1, e.hp / e.maxHp));
    if (e.hpLag == null || e.hpLag < fr) e.hpLag = fr;
    if (e.hpSeen !== fr) { if (e.hpSeen != null && fr < e.hpSeen) e.hpHold = time; e.hpSeen = fr; } // a new hit: the chip waits a moment
    const dt = Math.max(0, Math.min(0.1, time - (e.hpAt == null ? time : e.hpAt))); e.hpAt = time;
    if (time - (e.hpHold || 0) > 0.35) e.hpLag = Math.max(fr, e.hpLag - dt * 0.9);
    const x0 = Math.round(x - w / 2), y0 = Math.round(y);
    g.fillStyle = e.def.boss ? '#7a1c10' : e.def.elite ? '#8a6a20' : 'rgba(0,0,0,.85)'; g.fillRect(x0 - 1, y0 - 1, w + 2, h + 2);
    g.fillStyle = '#140c08'; g.fillRect(x0, y0, w, h);
    if (e.hpLag > fr) { g.fillStyle = 'rgba(255,236,190,.85)'; g.fillRect(x0 + w * fr, y0, w * (e.hpLag - fr), h); }
    g.fillStyle = e.def.boss ? (fr > 0.25 ? '#e0402a' : '#ff3a2a') : fr > 0.5 ? '#62c43c' : fr > 0.25 ? '#d8b030' : '#d8402e';
    g.fillRect(x0, y0, w * fr, h);
    g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(x0, y0, w * fr, 1);
    if (big && w >= 30) { g.fillStyle = 'rgba(0,0,0,.55)'; for (let q = 1; q < 4; q++) g.fillRect(x0 + Math.round(w * q / 4), y0, 1, h); }
    if (ticks) for (const p of ticks) { g.fillStyle = fr > p ? '#ffe9a0' : 'rgba(255,233,160,.35)'; g.fillRect(x0 + Math.round(w * p) - 1, y0 - 2, 2, h + 4); }
    const ar = e.def.armor || 0, mr = e.def.mres || 0;
    if (ar > 0.05) { g.fillStyle = '#20242a'; g.fillRect(x0 - 5, y0 - 2, 4, h + 4); g.fillStyle = ar >= 0.4 ? '#e8eef4' : ar >= 0.2 ? '#b8c2cc' : '#8a949e'; g.fillRect(x0 - 4, y0 - 1, 2, h + 2); }
    if (mr > 0.05) { g.fillStyle = '#141a30'; g.fillRect(x0 + w + 1, y0 - 2, 4, h + 4); g.fillStyle = mr >= 0.5 ? '#c8d8ff' : mr >= 0.25 ? '#8aa8ff' : '#5a74c8'; g.fillRect(x0 + w + 2, y0 - 1, 2, h + 2); }
    if (e.pshield || e.shielded) { // the shield: a cyan band over the bar, pulsing
      g.fillStyle = 'rgba(150,220,255,' + (0.75 + 0.2 * Math.sin(time * 6)).toFixed(2) + ')'; g.fillRect(x0 - 1, y0 - 3, w + 2, 2);
      g.fillStyle = 'rgba(150,220,255,.25)'; g.fillRect(x0, y0, w * fr, h);
    }
  }
  const FLASH_R = { orias:1.8, troll:1.3, fenrir:1.7, voldemort:1.4, nagini:1.4, bazilliszkusz:1.8, durrfarku:1.3, dolohov:1.1 };
  // Figure heights (logical units, like FIG_H in index.html) for health bars and status icons; merged into the game's table.
  const FIG_H = { fenrir:60, nagini:24, voldemort:52, fejvadasz:28, vorossapkas:18, tundermano:22, durrfarku:20, mumus:30, hinkypunk:26,
    grindylow:22, dolohov:36, bazilliszkusz:40 };
  if (typeof ART2 !== 'undefined') { Object.assign(FIG_BOX, ART2.FIG_BOX); Object.assign(FIG_H, ART2.FIG_H); Object.assign(FLASH_R, ART2.FLASH_R); }
  function bubble(g, x, y, text) {
    g.save();
    g.font = 'italic bold 13px Georgia'; const w = g.measureText(text).width + 14;
    g.fillStyle = 'rgba(245,235,215,.95)'; roundRect(g, x - w / 2, y - 11, w, 22, 9); g.fill();
    g.beginPath(); g.moveTo(x - 8, y + 10); g.lineTo(x - 14, y + 18); g.lineTo(x - 2, y + 10); g.fill();
    g.fillStyle = '#3a0d1a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 1);
    g.restore();
  }

  /* ================= Status effects on enemies ================= */
  // Bolts and arrows that stay stuck in an enemy for a while (Hagrid, the centaurs).
  function stick(e, k, ang) {
    if (!e || e.dead) return;
    if (!e.stuck) e.stuck = [];
    if (e.stuck.length >= 4) e.stuck.shift();
    const big = e.def.size ? e.def.size / 24 : 1;
    e.stuck.push({ k, a:ang + rand(-0.35, 0.35), ox:rand(-4, 4) * big, oy:-rand(8, 18) * big, t:2.6 });
  }
  function drawStuck(g, e, big) {
    for (const s of e.stuck) {
      const a = Math.min(1, s.t / 0.5);
      g.save(); g.globalAlpha = a; g.translate(e.x + s.ox, e.y + 8 + s.oy * FS); g.rotate(s.a);
      if (s.k === 'hagrid') {
        g.strokeStyle = '#6a4a2a'; g.lineWidth = 2; line(g, -11, 0, 0, 0);
        g.fillStyle = '#c33'; g.beginPath(); g.moveTo(-11, 0); g.lineTo(-14, -3); g.lineTo(-9, 0); g.lineTo(-14, 3); g.closePath(); g.fill();
      } else {
        g.strokeStyle = '#8a6a40'; g.lineWidth = 1.2; line(g, -9, 0, 0, 0);
        g.fillStyle = '#ddd'; g.beginPath(); g.moveTo(-9, 0); g.lineTo(-11, -2.2); g.lineTo(-7, 0); g.lineTo(-11, 2.2); g.closePath(); g.fill();
      }
      g.restore();
    }
  }

  // Small procedural status icons, each pre-rendered once into a 24 px sprite (drawn at 12 px).
  const STATUS_ICONS = {};
  function statusIcon(kind) {
    if (STATUS_ICONS[kind]) return STATUS_ICONS[kind];
    const c = document.createElement('canvas'); c.width = c.height = 24;
    const g = c.getContext('2d');
    g.translate(12, 12);
    g.fillStyle = 'rgba(14,10,8,.82)'; circle(g, 0, 0, 11.5);
    g.lineCap = 'round'; g.lineJoin = 'round';
    switch (kind) {
      case 'burn':
        g.fillStyle = '#ff6a20'; g.beginPath(); g.moveTo(0, -9); g.bezierCurveTo(7, -2, 7, 7, 0, 8); g.bezierCurveTo(-7, 7, -7, -1, -2, -4); g.bezierCurveTo(-2, -1, 0, 0, 0, -9); g.fill();
        g.fillStyle = '#ffd060'; g.beginPath(); g.moveTo(0, -2); g.bezierCurveTo(4, 2, 3, 7, 0, 7); g.bezierCurveTo(-3, 7, -4, 3, 0, -2); g.fill();
        break;
      case 'poison':
        g.fillStyle = '#6fd040'; g.beginPath(); g.moveTo(0, -9); g.bezierCurveTo(7, 0, 6, 8, 0, 8); g.bezierCurveTo(-6, 8, -7, 0, 0, -9); g.fill();
        g.fillStyle = '#d8ffb0'; circle(g, -2, 3, 1.8); circle(g, 2, -1, 1.1);
        break;
      case 'bleed':
        g.fillStyle = '#d42020'; g.beginPath(); g.moveTo(0, -9); g.bezierCurveTo(7, 0, 6, 8, 0, 8); g.bezierCurveTo(-6, 8, -7, 0, 0, -9); g.fill();
        g.fillStyle = '#ff9a9a'; circle(g, -2, 3, 1.4);
        break;
      case 'slow':
        g.strokeStyle = '#a8d8ff'; g.lineWidth = 2;
        for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; line(g, Math.cos(a) * -8, Math.sin(a) * -8, Math.cos(a) * 8, Math.sin(a) * 8); }
        g.fillStyle = '#e8f6ff'; circle(g, 0, 0, 2.2);
        break;
      case 'root':
        g.strokeStyle = '#5aa030'; g.lineWidth = 2.4;
        g.beginPath(); g.moveTo(-7, 8); g.bezierCurveTo(-8, -2, 4, -2, 2, -8); g.stroke();
        g.beginPath(); g.moveTo(6, 8); g.bezierCurveTo(7, 0, -3, 2, -4, -5); g.stroke();
        g.fillStyle = '#8ad050'; ellipse(g, 3, -8, 2.6, 1.5, -0.6);
        break;
      case 'shred':
        g.fillStyle = '#9aa0a8'; g.beginPath(); g.moveTo(0, -9); g.lineTo(8, -5); g.lineTo(6, 4); g.lineTo(0, 9); g.lineTo(-6, 4); g.lineTo(-8, -5); g.closePath(); g.fill();
        g.strokeStyle = '#1a1210'; g.lineWidth = 2; g.beginPath(); g.moveTo(1, -9); g.lineTo(-2, -2); g.lineTo(2, 2); g.lineTo(-1, 9); g.stroke();
        break;
      case 'vuln':
        g.fillStyle = '#c070ff'; g.beginPath(); g.moveTo(-6, -7); g.lineTo(6, -7); g.lineTo(6, 0); g.lineTo(10, 0); g.lineTo(0, 9); g.lineTo(-10, 0); g.lineTo(-6, 0); g.closePath(); g.fill();
        break;
      case 'disarm':
        g.strokeStyle = '#8a5a30'; g.lineWidth = 2.4; line(g, -7, 7, 6, -6);
        g.fillStyle = '#fff4c0'; star(g, 7, -7, 3.2, 0.3);
        g.strokeStyle = '#ff5050'; g.lineWidth = 1.6; line(g, -8, -8, 8, 8);
        break;
      case 'mark':
        g.strokeStyle = '#ffd760'; g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, 7.5, 0, TAU); g.stroke();
        g.beginPath(); g.arc(0, 0, 3.5, 0, TAU); g.stroke();
        line(g, 0, -10, 0, -5); line(g, 0, 5, 0, 10); line(g, -10, 0, -5, 0); line(g, 5, 0, 10, 0);
        break;
      case 'confuse':
        g.fillStyle = '#fff08a'; g.font = 'bold 17px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', 0, 1);
        break;
    }
    STATUS_ICONS[kind] = c;
    return c;
  }
  const STATUS_ORDER = ['burn', 'poison', 'bleed', 'slow', 'root', 'shred', 'vuln', 'disarm', 'mark', 'confuse'];
  const statusBuf = [];
  // Returns the remaining time of one status on an enemy (0 if inactive).
  function statusTime(e, kind) {
    switch (kind) {
      case 'burn': return e.burnT || 0;
      case 'poison': return e.poiT || 0;
      case 'bleed': return e.bleT || 0;
      case 'slow': return e.slowT || 0;
      case 'root': return e.rootT || 0;
      case 'shred': return e.shred > 0 ? (e.shredT || 0) : 0;
      case 'vuln': return e.vulnT || 0;
      case 'disarm': return e.disT || 0;
      case 'mark': return e.markT || 0;
      case 'confuse': return e.confuse || 0;
    }
    return 0;
  }
  function drawStatus(g, e, y, time) {
    statusBuf.length = 0;
    for (const k of STATUS_ORDER) if (statusTime(e, k) > 0) statusBuf.push(k);
    if (!statusBuf.length) return;
    const n = Math.min(6, statusBuf.length), w = 11;
    let x = e.x - (n - 1) * w / 2;
    for (let i = 0; i < n; i++) {
      const k = statusBuf[i], left = statusTime(e, k);
      g.globalAlpha = left < 0.5 ? 0.45 + 0.55 * Math.abs(Math.sin(time * 14)) : 1;
      g.drawImage(statusIcon(k), x - 6, y - 6, 12, 12);
      const stacks = k === 'poison' ? e.poiN : k === 'bleed' ? e.bleN : 0;
      if (stacks > 1) { g.fillStyle = '#fff'; for (let s = 0; s < Math.min(5, stacks); s++) g.fillRect(x - 5 + s * 2.4, y + 6.5, 1.6, 1.6); }
      x += w;
    }
    g.globalAlpha = 1;
  }

  // Small dark panel with coloured text lines (enemy info on hover).
  function drawInfoBox(g, x, y, lines) {
    g.save();
    g.font = '12px Georgia';
    let w = 0;
    for (const l of lines) w = Math.max(w, g.measureText(l.t).width);
    w += 16;
    const h = lines.length * 15 + 8;
    x = Math.max(4, Math.min(CW - w - 4, x - w / 2));
    y = Math.max(4, Math.min(CH - h - 4, y - h));
    g.fillStyle = 'rgba(20,14,8,.9)'; roundRect(g, x, y, w, h, 6); g.fill();
    g.strokeStyle = '#7a5d34'; g.lineWidth = 1; g.stroke();
    g.textAlign = 'left'; g.textBaseline = 'middle';
    lines.forEach((l, i) => { g.font = (l.b ? 'bold ' : '') + '12px Georgia'; g.fillStyle = l.c || '#efe4cf'; g.fillText(l.t, x + 8, y + 11 + i * 15); });
    g.restore();
  }

  /* ================= Projectiles ================= */
  const SHOT_COL = { hero:'#ffe9a0', diak:'#ff4a3a', flitwick:'#8fd0ff', hagrid:'#c8a070', weasley:'#ffb030', kingsley:'#b080ff', molly:'#ff7a40', kentaur:'#c8b08a', manok:'#dde' };
  if (A3) Object.assign(SHOT_COL, A3.SHOT_COL);

  // Flight angle of a shot from its trail (most shots carry no velocity)
  function shotAng(s) {
    const tr = s.trail; if (tr && tr.length > 1) { const a = tr[Math.max(0, tr.length - 3)]; if (Math.abs(s.x - a.x) + Math.abs(s.y - a.y) > 0.5) return Math.atan2(s.y - a.y, s.x - a.x); }
    return s.vx || s.vy ? Math.atan2(s.vy || 0, s.vx || 1) : (s.tx != null ? Math.atan2(s.ty - s.y, s.tx - s.x) : 0);
  }
  // Baked projectile sprites (pointing right, centred on the head)
  const shotSpr = {
    bolt: () => gmSpr('shbolt', 34, 10, g => { // Hagrid's crossbow bolt: oak shaft, iron head, red fletching
      g.fillStyle = '#5a3a1e'; g.fillRect(6, 4, 20, 2.4); g.fillStyle = '#8a6038'; g.fillRect(6, 4, 20, 1);
      g.fillStyle = '#9aa0a8'; g.beginPath(); g.moveTo(26, 2); g.lineTo(33, 5.2); g.lineTo(26, 8.4); g.closePath(); g.fill();
      g.fillStyle = '#e8eef4'; g.beginPath(); g.moveTo(26, 2); g.lineTo(33, 5.2); g.lineTo(27, 4.6); g.closePath(); g.fill();
      g.fillStyle = '#b02a22'; g.beginPath(); g.moveTo(1, 0.5); g.lineTo(9, 4.2); g.lineTo(3, 4.4); g.closePath(); g.fill(); g.beginPath(); g.moveTo(1, 9.9); g.lineTo(9, 6.2); g.lineTo(3, 6); g.closePath(); g.fill();
    }),
    arrow: () => gmSpr('sharrow', 30, 8, g => { // a centaur arrow: long ash shaft, grey goose fletching
      g.fillStyle = '#8a6a40'; g.fillRect(4, 3.4, 20, 1.4);
      g.fillStyle = '#c8ccd0'; g.beginPath(); g.moveTo(24, 1.6); g.lineTo(29.5, 4.1); g.lineTo(24, 6.6); g.closePath(); g.fill();
      g.fillStyle = '#e4e0d8'; g.beginPath(); g.moveTo(0, 0.8); g.lineTo(8, 3.6); g.lineTo(2, 3.8); g.closePath(); g.fill(); g.beginPath(); g.moveTo(0, 7.4); g.lineTo(8, 4.6); g.lineTo(2, 4.4); g.closePath(); g.fill();
    }),
    rocket: () => gmSpr('shrocket', 26, 12, g => { // a Weasleys' Wildfire Whiz-bang: striped tube, cone, stick
      g.fillStyle = '#6a4a2a'; g.fillRect(0, 5.4, 9, 1.2);
      g.fillStyle = '#c8202a'; g.fillRect(8, 2.5, 12, 7); g.fillStyle = '#ffd040'; g.fillRect(11, 2.5, 2.4, 7); g.fillRect(16, 2.5, 2.4, 7);
      g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(8, 3, 12, 1.4);
      g.fillStyle = '#ffd040'; g.beginPath(); g.moveTo(20, 2); g.lineTo(26, 6); g.lineTo(20, 10); g.closePath(); g.fill();
    }),
    charm: () => gmSpr('shcharm', 20, 20, g => { // Flitwick's charm: a bright four-point star with a ring
      g.fillStyle = 'rgba(160,215,255,.35)'; circle(g, 10, 10, 9);
      g.fillStyle = '#e8f6ff'; g.beginPath();
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, r = i % 2 ? 2.2 : 9; g.lineTo(10 + Math.cos(a) * r, 10 + Math.sin(a) * r); }
      g.closePath(); g.fill(); g.fillStyle = '#8fd0ff'; circle(g, 10, 10, 2.6);
    }),
    fireball: () => gmSpr('shfire', 24, 16, g => { // Molly's hex: an orange comet with a white-hot core
      g.fillStyle = 'rgba(255,90,30,.5)'; g.beginPath(); g.moveTo(0, 8); g.quadraticCurveTo(10, 1, 17, 3); g.quadraticCurveTo(24, 8, 17, 13); g.quadraticCurveTo(10, 15, 0, 8); g.fill();
      g.fillStyle = 'rgba(255,170,60,.9)'; g.beginPath(); g.moveTo(7, 8); g.quadraticCurveTo(12, 4, 17, 5); g.quadraticCurveTo(21, 8, 17, 11); g.quadraticCurveTo(12, 12, 7, 8); g.fill();
      g.fillStyle = '#fff4d0'; circle(g, 16.5, 8, 2.6);
    }),
  };
  function drawShot(g, s, time) {
    if (A3 && A3.drawShot(g, s, time)) return;
    if (s.look && drawLookShot(g, s, time)) return;
    if (s.k === 'diak' && !s.src) { drawStuporBolt(g, s, time); return; } // the player's Stupor (v2.0 C)
    const col = SHOT_COL[s.k] || '#fff';
    if (s.k === 'kentaur') {
      g.save(); g.translate(s.x, s.y); g.rotate(shotAng(s));
      g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1; line(g, -30, 0, -16, 0);
      g.drawImage(shotSpr.arrow(), -26, -4); g.restore();
      return;
    }
    if (s.k === 'manok' && s.pan) { // a spinning frying pan
      g.save(); g.translate(s.x, s.y); g.rotate(time * 22);
      g.strokeStyle = '#4a3020'; g.lineWidth = 2.2; line(g, 3, 0, 10, 0);
      g.fillStyle = '#2a2a30'; circle(g, 0, 0, 4.6);
      g.fillStyle = '#5a5a66'; circle(g, -0.8, -0.8, 2.6);
      g.restore();
      return;
    }
    if (s.k === 'kingsley') { // a crackling purple lightning bolt
      const tr = s.trail || [];
      g.save(); g.globalCompositeOperation = 'lighter';
      if (tr.length > 1) {
        const t0 = tr[0];
        g.strokeStyle = 'rgba(176,128,255,.85)'; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(t0.x, t0.y);
        for (let i = 1; i <= 5; i++) { const p = i / 5; g.lineTo(t0.x + (s.x - t0.x) * p + (i < 5 ? rand(-5, 5) : 0), t0.y + (s.y - t0.y) * p + (i < 5 ? rand(-5, 5) : 0)); }
        g.stroke();
        g.strokeStyle = 'rgba(240,225,255,.9)'; g.lineWidth = 0.9; g.stroke();
      }
      glow(g, s.x, s.y, 13, 'rgba(176,128,255,.95)', 1);
      g.fillStyle = '#fff'; circle(g, s.x, s.y, 2.4);
      g.restore();
      return;
    }
    if (s.k === 'manok') { // spinning kitchen knife
      g.save(); g.translate(s.x, s.y); g.rotate(time * 30);
      g.strokeStyle = '#e8e8f0'; g.lineWidth = 1.4; line(g, -3, 0, 4, 0);
      g.strokeStyle = '#5a3a20'; g.lineWidth = 1.8; line(g, -5, 0, -3, 0);
      g.restore();
      return;
    }
    if (s.k === 'hagrid') { // a heavy bolt with two speed lines
      g.save(); g.translate(s.x, s.y); g.rotate(shotAng(s));
      g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 1; line(g, -40, -2, -24, -2); line(g, -36, 2.5, -26, 2.5);
      g.drawImage(shotSpr.bolt(), -30, -5); g.restore();
      return;
    }
    if (s.dragon) { drawDragonFirework(g, s, time); return; }
    if (s.k === 'weasley') { // the rocket: a spark-and-smoke trail behind a striped tube
      const tr = s.trail || [];
      for (let i = 0; i < tr.length; i++) { const a = i / tr.length; g.fillStyle = 'rgba(90,80,80,' + (a * 0.35).toFixed(3) + ')'; circle(g, tr[i].x, tr[i].y, 1.5 + (1 - a) * 3.5); }
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = Math.max(1, tr.length - 4); i < tr.length; i++) glow(g, tr[i].x, tr[i].y, 6 + (i - tr.length + 4) * 1.5, 'rgba(255,170,60,.85)', 0.7);
      g.restore();
      g.save(); g.translate(s.x, s.y); g.rotate(shotAng(s) + Math.sin(time * 30 + (s.seed || 0)) * 0.08); g.drawImage(shotSpr.rocket(), -24, -6); g.restore();
      return;
    }
    if (s.k === 'flitwick' || s.k === 'molly') { // a spinning charm star / a hex comet, with a short glowing trail
      const tr = s.trail || [], col2 = s.k === 'flitwick' ? 'rgba(143,208,255,.8)' : 'rgba(255,122,64,.8)';
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = 1; i < tr.length; i++) glow(g, tr[i].x, tr[i].y, 3 + i * 0.8, col2, i / tr.length * 0.6);
      glow(g, s.x, s.y, 13, col2, 0.9);
      g.translate(s.x, s.y);
      if (s.k === 'flitwick') { g.rotate(time * 9); g.drawImage(shotSpr.charm(), -10, -10); }
      else { g.rotate(shotAng(s)); g.drawImage(shotSpr.fireball(), -17, -8); }
      g.restore();
      return;
    }
    g.save(); g.globalCompositeOperation = 'lighter';
    if (s.trail && s.trail.length > 1) {
      for (let i = 1; i < s.trail.length; i++) {
        const a = i / s.trail.length;
        g.strokeStyle = col; g.globalAlpha = a * 0.7; g.lineWidth = (s.k === 'weasley' ? 2.5 : 3.4) * a;
        line(g, s.trail[i - 1].x, s.trail[i - 1].y, s.trail[i].x, s.trail[i].y);
        if (s.k === 'flitwick' && i % 2 === 0) { g.fillStyle = '#e0f4ff'; star(g, s.trail[i].x, s.trail[i].y, 2.5 * a, time * 10 + i); }
      }
      g.globalAlpha = 1;
    }
    if (s.k === 'weasley') {
      glow(g, s.x, s.y, 14, 'rgba(255,170,60,.85)', 0.9);
      g.fillStyle = '#fff6d0'; circle(g, s.x, s.y, 2.6);
    } else if (s.k === 'diak') {
      glow(g, s.x, s.y, 15, col, 0.95);
      g.fillStyle = '#fff'; circle(g, s.x, s.y, 2.8);
      // Crackling arcs around the stunning bolt
      g.strokeStyle = 'rgba(255,170,160,.9)'; g.lineWidth = 0.9;
      for (let k = 0; k < 3; k++) {
        let px = s.x, py = s.y; const a0 = Math.random() * TAU;
        g.beginPath(); g.moveTo(px, py);
        for (let j = 0; j < 3; j++) { px += Math.cos(a0 + (Math.random() - 0.5) * 1.6) * 3.5; py += Math.sin(a0 + (Math.random() - 0.5) * 1.6) * 3.5; g.lineTo(px, py); }
        g.stroke();
      }
    } else {
      glow(g, s.x, s.y, 10, col, 0.95);
      g.fillStyle = '#fff'; star(g, s.x, s.y, 3.2, time * 12);
    }
    g.restore();
  }
  // A dragon made of green and gold sparks (the Weasley twins' famous firework).
  function drawDragonFirework(g, s, time) {
    const tr = s.trail || [];
    const last = tr.length > 1 ? tr[tr.length - 2] : { x:s.x - 1, y:s.y };
    const a = Math.atan2(s.y - last.y, s.x - last.x);
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < tr.length; i++) {
      const k = i / tr.length;
      glow(g, tr[i].x, tr[i].y, 5 + k * 5, i % 2 ? 'rgba(120,255,120,.9)' : 'rgba(255,215,80,.9)', k);
    }
    g.translate(s.x, s.y); g.rotate(a);
    const flap = Math.sin(time * 18) * 0.9;
    g.fillStyle = 'rgba(140,255,120,.55)';
    for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(-4, 0); g.lineTo(-14, sd * (12 + flap * 6)); g.lineTo(-2, sd * 5); g.lineTo(4, sd * (10 + flap * 4)); g.closePath(); g.fill(); }
    g.fillStyle = 'rgba(255,220,90,.95)'; ellipse(g, 2, 0, 7, 3.6);
    g.beginPath(); g.moveTo(7, -2.5); g.lineTo(13, -3.5 - Math.abs(flap)); g.lineTo(11, 0); g.lineTo(13, 3.5 + Math.abs(flap)); g.lineTo(7, 2.5); g.closePath(); g.fill();
    glow(g, 15, 0, 9, 'rgba(255,140,40,.9)', 0.8 + Math.random() * 0.2); // fire breath
    g.fillStyle = '#fff'; circle(g, 6, -1.4, 0.8);
    g.restore();
  }

  /* ================= Spirits (patronus charge) and Devil's Snare vines ================= */
  function drawSpirits(g, B, time) {
    for (const s of B.spirits) {
      const p = clamp01(1 - s.t / s.max);
      const x = s.x + (s.tx - s.x) * easeOut(p), y = s.y + (s.ty - s.y) * easeOut(p);
      spiritTrail(g, B, x, y, s.tx < s.x ? -1 : 1, 1 - p);
      g.save(); g.translate(x, y + 8); g.scale(s.tx < s.x ? -1 : 1, 1);
      if (s.goat) drawGoat(g, 0, 0, time, 1 - p * 0.6, 1, FS * 1.4); else drawStag(g, 0, 0, time, 1 - p * 0.6, true, FS * 1.4);
      g.restore();
    }
    for (const v of B.vines) {
      const life = v.t / v.max, grow = life > 0.75 ? (1 - life) / 0.25 : life < 0.3 ? life / 0.3 : 1;
      const tg = v.e && !v.e.dead ? v.e : v;
      for (let i = 0; i < 4; i++) {
        const a = v.rot + i * TAU / 4, bx = tg.x + Math.cos(a) * 12, by = tg.y + 8 + Math.sin(a) * 5;
        const h = 22 * grow;
        g.strokeStyle = '#1f3a17'; g.lineWidth = 3 * grow + 0.5; g.lineCap = 'round';
        g.beginPath(); g.moveTo(bx, by);
        g.bezierCurveTo(bx + Math.cos(a) * 6, by - h * 0.4, tg.x - Math.cos(a) * 8 + Math.sin(time * 4 + i) * 2, tg.y + 8 - h * 0.7, tg.x + Math.cos(a + 1) * 4, tg.y + 8 - h);
        g.stroke();
        g.strokeStyle = '#4c7a2c'; g.lineWidth = 1; g.stroke();
      }
    }
  }

  function drawFx(g, B) {
    drawWandTrail(g, B);
    for (const f of B.fx) {
      const a = f.t / f.max;
      const hf = HERO_FX[f.type];
      if (hf) { g.save(); hf(g, f, a, B); g.restore(); continue; } // v2.0 C hero spell fx
      if (f.type === 'slash') {
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a;
        g.strokeStyle = f.c1 || '#fff4d8'; g.lineWidth = 4 * a + 1; g.lineCap = 'round';
        g.beginPath(); g.arc(f.x, f.y, f.r, f.ang - 1.1 + (1 - a) * 0.6, f.ang + 1.1 - (1 - a) * 0.2); g.stroke();
        g.strokeStyle = f.c2 || '#ffd060'; g.lineWidth = 1.5; g.beginPath(); g.arc(f.x, f.y, f.r - 4, f.ang - 0.9, f.ang + 0.9); g.stroke();
        g.restore();
      } else if (f.type === 'flash') { // Stupor: a red flash on the target
        g.save(); g.globalCompositeOperation = 'lighter';
        glow(g, f.x, f.y, 26 * (1.4 - a * 0.4), f.color || 'rgba(255,60,40,.9)', a);
        g.globalAlpha = a; g.strokeStyle = '#ffb0a0'; g.lineWidth = 2;
        g.beginPath(); g.arc(f.x, f.y, 6 + (1 - a) * 18, 0, TAU); g.stroke();
        g.restore();
      } else if (f.type === 'wand') { // Capitulatus: the wand spins away in an arc and falls
        const el = f.max - f.t;
        const x = f.x + f.vx * el, y = f.y + f.vy * el + 260 * el * el;
        g.save(); g.globalAlpha = Math.min(1, a * 2); g.translate(x, y); g.rotate(el * 17 * f.dir);
        g.strokeStyle = '#5a3a1a'; g.lineWidth = 2; line(g, -6, 0, 6, 0);
        g.strokeStyle = '#c8a070'; g.lineWidth = 0.8; line(g, -5, -0.6, 4, -0.6);
        g.globalCompositeOperation = 'lighter'; glow(g, 6, 0, 6, 'rgba(160,210,255,.9)', a);
        g.restore();
      } else if (f.type === 'claw') { // Buckbeak: three claw marks
        g.save(); g.translate(f.x, f.y); g.rotate(f.ang);
        const grow = Math.min(1, (1 - a) * 5);
        g.globalAlpha = a; g.lineCap = 'round';
        for (let i = -1; i <= 1; i++) {
          g.strokeStyle = 'rgba(120,0,0,.8)'; g.lineWidth = 3.2; line(g, -10 * grow, i * 5 - 4, 10 * grow, i * 5 + 4);
          g.strokeStyle = '#fff2e0'; g.lineWidth = 1.4; line(g, -10 * grow, i * 5 - 4, 10 * grow, i * 5 + 4);
        }
        g.restore();
      } else if (f.type === 'bonk') { // house-elf frying pan
        const p = 1 - a, sc = p < 0.15 ? 0.6 + p / 0.15 * 0.7 : 1.3 - Math.min(0.3, (p - 0.15));
        g.save(); g.translate(f.x, f.y - 22 - p * 10); g.scale(sc, sc); g.rotate(-0.12);
        g.globalAlpha = Math.min(1, a * 2.5);
        g.fillStyle = '#fff2a0';
        g.beginPath(); for (let i = 0; i < 16; i++) { const an = i * TAU / 16, r = i % 2 ? 11 : 19; g.lineTo(Math.cos(an) * r * 1.5, Math.sin(an) * r * 0.85); } g.closePath(); g.fill();
        g.font = 'bold 13px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 3; g.strokeStyle = '#5a1a0a'; g.strokeText('BONK!', 0, 1);
        g.fillStyle = '#ff5a20'; g.fillText('BONK!', 0, 1);
        g.restore();
      } else if (f.type === 'zap') { // Kingsley: purple lightning from the wand to the target
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * flashK(0.6);
        for (let pass = 0; pass < 2; pass++) {
          g.strokeStyle = pass ? '#f4e8ff' : '#a070ff'; g.lineWidth = pass ? 1 : 3;
          g.beginPath(); g.moveTo(f.x, f.y);
          const n = 7;
          for (let i = 1; i < n; i++) { const p = i / n; g.lineTo(f.x + (f.x2 - f.x) * p + rand(-7, 7), f.y + (f.y2 - f.y) * p + rand(-7, 7)); }
          g.lineTo(f.x2, f.y2); g.stroke();
        }
        g.strokeStyle = '#c8a0ff'; g.lineWidth = 1.2;
        for (let i = 0; i < 3; i++) { const an = rand(0, TAU); line(g, f.x2, f.y2, f.x2 + Math.cos(an) * 12, f.y2 + Math.sin(an) * 12); }
        g.restore();
      } else if (f.type === 'burst') { // Molly: an orange burst with rays
        g.save(); g.globalCompositeOperation = 'lighter';
        glow(g, f.x, f.y, 22, 'rgba(255,130,50,.9)', a);
        g.globalAlpha = a; g.strokeStyle = '#ffb060'; g.lineWidth = 2;
        const r1 = 6 + (1 - a) * 10, r2 = 12 + (1 - a) * 22;
        for (let i = 0; i < 8; i++) { const an = f.rot + i * TAU / 8; line(g, f.x + Math.cos(an) * r1, f.y + Math.sin(an) * r1, f.x + Math.cos(an) * r2, f.y + Math.sin(an) * r2); }
        g.beginPath(); g.arc(f.x, f.y, r2, 0, TAU); g.stroke();
        g.restore();
      } else if (f.type === 'hare') { // Luna's silver hare hops onto an enemy
        const p = 1 - a, x = f.x + (f.x2 - f.x) * p, y = f.y + (f.y2 - f.y) * p - Math.abs(Math.sin(p * Math.PI * 2)) * 16;
        g.save(); g.globalCompositeOperation = 'lighter'; g.translate(x, y); g.scale(f.x2 < f.x ? -1 : 1, 1);
        glow(g, 0, -3, 12, 'rgba(200,225,255,.8)', 0.8);
        g.fillStyle = 'rgba(225,240,255,.9)';
        ellipse(g, 0, -3, 5, 3.2); circle(g, 4, -6, 2.4);
        ellipse(g, 3.4, -11, 0.9, 3.2, -0.3); ellipse(g, 5.2, -11, 0.9, 3.2, 0.2);
        g.restore();
      } else if (f.type === 'avada') { // the Killing Curse: a crackling green beam from Voldemort's wand to the tower
        const sE = avadaEnds(f), n = 9;
        g.save(); g.globalCompositeOperation = 'lighter';
        glow(g, sE.x, sE.y, 22, 'rgba(90,255,120,.9)', a);
        glow(g, sE.x2, sE.y2, 40 * (1.6 - a), 'rgba(90,255,120,.9)', a * flashK(0.4));
        avadaJit[0] = sE.x; avadaJit[1] = sE.y;
        for (let i = 1; i < n; i++) { const q = i / n; avadaJit[i * 2] = sE.x + (sE.x2 - sE.x) * q + rand(-6, 6); avadaJit[i * 2 + 1] = sE.y + (sE.y2 - sE.y) * q + rand(-6, 6); }
        avadaJit[n * 2] = sE.x2; avadaJit[n * 2 + 1] = sE.y2;
        const passes = [['rgba(40,200,70,.6)', 9], ['rgba(110,255,140,.9)', 4], ['rgba(235,255,235,.95)', 1.5]];
        for (const [col, w] of passes) {
          g.strokeStyle = col; g.lineWidth = w * (0.4 + a * 0.6);
          g.beginPath(); g.moveTo(avadaJit[0], avadaJit[1]); for (let i = 1; i <= n; i++) g.lineTo(avadaJit[i * 2], avadaJit[i * 2 + 1]); g.stroke();
        }
        g.restore();
      } else if (f.type === 'protegoFlash') {
        const d = domeGeom(B);
        g.save(); g.globalCompositeOperation = 'lighter';
        g.globalAlpha = a * flashK(0.4); g.drawImage(glowSprite('rgba(200,230,255,.9)'), d.x - d.rx * 1.3, d.y - d.ry * 1.2, d.rx * 2.6, d.ry * 1.6);
        g.globalAlpha = 1; g.strokeStyle = `rgba(235,248,255,${a.toFixed(3)})`; g.lineWidth = 3 * a + 1;
        g.beginPath(); g.ellipse(d.x, d.y, d.rx * (1 + (1 - a) * 0.08), d.ry * (1 + (1 - a) * 0.08), 0, Math.PI, TAU); g.stroke();
        g.restore();
      } else if (f.type === 'greenFlash') {
        g.fillStyle = `rgba(110,255,140,${(a * 0.2 * flashK(0.25)).toFixed(3)})`; g.fillRect(-20, -20, CW + 40, CH + 40);
      } else if (f.type === 'nova') {
        drawNova(g, f, a);
      } else if (f.type === 'sigilRise') { // a bought ability: its sigil rises out of the tower
        const p = 1 - a, y = f.y - easeOut(Math.min(1, p * 1.6)) * 34, sz = 12 + f.r * 3;
        g.save(); g.globalCompositeOperation = 'lighter'; glow(g, f.x, y, sz * 1.6, f.col, Math.min(1, a * 2)); g.restore();
        g.globalAlpha = Math.min(1, a * 2.5); g.drawImage(sigilSprite(f.glyph || 'star', f.col), f.x - sz / 2, y - sz / 2, sz, sz);
        g.font = 'bold 11px Georgia'; g.textAlign = 'center'; g.fillStyle = '#fff3c0'; g.fillText(['I', 'II', 'III'][f.r - 1] || '', f.x, y + sz / 2 + 9); g.globalAlpha = 1;
      } else if (f.type === 'gsword') { // the Sword of Gryffindor: raised (wind-up), a fast downward arc (release), a fading gleam (recover)
        const p = 1 - a, sw = p < 0.3 ? -0.25 * (p / 0.3) : p < 0.5 ? -0.25 + 2.65 * ((p - 0.3) / 0.2) : 2.4;
        g.save(); g.globalAlpha = Math.min(1, a * 3); g.translate(f.x - f.dir * 4, f.y - 4); g.scale(f.dir * 1.35, 1.35); g.rotate(-1.9 + sw);
        if (p > 0.3 && p < 0.62) { g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = 'rgba(255,230,190,' + (0.7 * (1 - (p - 0.3) / 0.32)).toFixed(3) + ')'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 22, -Math.min(2.4, sw + 0.25), 0.05); g.stroke(); g.restore(); }
        g.fillStyle = '#e8ecf4'; poly(g, [[4, -1.3], [27, -0.6], [30, 0], [27, 0.6], [4, 1.3]]); // blade
        g.fillStyle = '#9aa2b4'; poly(g, [[4, 0], [27, 0], [30, 0], [27, 0.6], [4, 1.3]]); // blade shadow side
        g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 0.4; line(g, 6, -0.5, 24, -0.3);
        g.fillStyle = '#d8a530'; g.fillRect(2.4, -4, 1.8, 8); // cross-guard
        g.fillStyle = '#c01828'; circle(g, 3.3, -3.2, 0.9); circle(g, 3.3, 3.2, 0.9); circle(g, -1.6, 0, 1.3); // rubies
        g.fillStyle = '#8a6a30'; g.fillRect(-1, -0.9, 3.4, 1.8); // grip
        if (p > 0.5) { g.globalCompositeOperation = 'lighter'; glow(g, 28, 0, 7, 'rgba(255,240,210,.9)', 1 - (p - 0.5) / 0.5); }
        g.restore();
      } else if (f.type === 'leap') { // Neville's leap: an afterimage streak
        g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
        const p = 1 - a, mx = (f.x + f.x2) / 2, my = Math.min(f.y, f.y2) - 40;
        g.strokeStyle = `rgba(255,120,80,${(a * 0.8).toFixed(3)})`; g.lineWidth = 6 * a;
        g.beginPath(); g.moveTo(f.x, f.y - 10); g.quadraticCurveTo(mx, my, f.x + (f.x2 - f.x) * Math.min(1, p * 2), f.y2 - 10); g.stroke();
        g.strokeStyle = `rgba(255,240,200,${a.toFixed(3)})`; g.lineWidth = 2 * a; g.stroke();
        g.restore();
      } else if (f.type === 'lob') { // a lobbed bundle (the portable swamp)
        const p = 1 - a, x = f.x + (f.x2 - f.x) * p, y = f.y + (f.y2 - f.y) * p - Math.sin(p * Math.PI) * 50;
        g.fillStyle = f.col; ellipse(g, x, y, 5, 4); g.fillStyle = '#3a4a20'; ellipse(g, x - 1, y - 1, 2, 1.5);
      } else if (f.type === 'teacup') { // McGonagall's transfiguration: a china teacup where the enemy stood
        const p = 1 - a, bounce = p < 0.25 ? Math.sin(p / 0.25 * Math.PI) * 10 : 0;
        g.save(); g.globalAlpha = Math.min(1, a * 3); g.translate(f.x, f.y - bounce); g.scale(1.5, 1.5);
        shadow(g, 0, 2, 9, 2.5);
        g.fillStyle = '#f4f0e8'; g.beginPath(); g.moveTo(-8, -10); g.lineTo(8, -10); g.quadraticCurveTo(8, 1, 0, 1); g.quadraticCurveTo(-8, 1, -8, -10); g.fill();
        g.strokeStyle = '#f4f0e8'; g.lineWidth = 1.8; g.beginPath(); g.arc(9, -6, 3, -1.3, 1.3); g.stroke();
        g.fillStyle = '#6a8ad8'; g.fillRect(-7.5, -8, 15, 1.4); g.fillStyle = '#e8c46a'; g.fillRect(-7.8, -10.4, 15.6, 1);
        g.fillStyle = '#e8e0d0'; ellipse(g, 0, 1.5, 9, 2.2);
        g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1;
        for (let i = 0; i < 2; i++) { g.beginPath(); g.moveTo(-2 + i * 4, -12); g.quadraticCurveTo(-5 + i * 4 + Math.sin(f.t * 6 + i) * 2, -17, -1 + i * 4, -22); g.stroke(); }
        g.restore();
      } else if (f.type === 'elfGrab') { // a house-elf holding on to the enemy as they reappear
        g.save(); g.globalAlpha = Math.min(1, a * 2); g.translate(f.x + 10, f.y + 8); g.scale(FS * 0.9, FS * 0.9);
        g.fillStyle = '#e8e0d0'; poly(g, [[-3, -9], [3, -9], [3.5, -2.5], [-3.5, -2.5]]);
        g.fillStyle = '#c8b8a0'; circle(g, 0, -12, 3.4); poly(g, [[-2.5, -13], [-8, -15], [-2.5, -11]]); poly(g, [[2.5, -13], [8, -15], [2.5, -11]]);
        g.fillStyle = '#5a8acc'; circle(g, -1.2, -12.3, 1); circle(g, 1.2, -12.3, 1);
        g.globalCompositeOperation = 'lighter'; glow(g, 0, -8, 14, 'rgba(200,160,255,.8)', a);
        g.restore();
      } else if (f.type === 'willow') { // a Whomping Willow branch whips down
        const p = 1 - a, sw = Math.min(1, p * 3), tipx = f.x + (f.x2 - f.x) * sw, tipy = f.y - 40 + (f.y2 - f.y + 40) * sw;
        g.save(); g.globalAlpha = Math.min(1, a * 3); g.lineCap = 'round';
        g.strokeStyle = '#4a3420'; g.lineWidth = 5; g.beginPath(); g.moveTo(f.x, f.y); g.quadraticCurveTo(f.x + f.side * 6, f.y - 34, tipx, tipy); g.stroke();
        g.strokeStyle = '#6a4a2a'; g.lineWidth = 2; g.stroke();
        g.fillStyle = '#4c6a2a'; for (let i = 0; i < 4; i++) ellipse(g, tipx + Math.cos(i * 1.7) * 4, tipy + Math.sin(i * 1.7) * 3, 2.4, 1.2, i);
        g.fillStyle = '#3a2a1a'; ellipse(g, f.x, f.y, 7, 3);
        g.restore();
      } else if (f.type === 'fish') {
        const p = 1 - a, x = f.x + f.dir * p * 16, y = f.y - Math.sin(p * Math.PI) * 15;
        g.save(); g.translate(x, y); g.rotate(f.dir * (p - 0.5) * 2.4); g.scale(f.dir, 1);
        g.fillStyle = '#a8b8c8'; ellipse(g, 0, 0, 4, 1.6); poly(g, [[-3.5, 0], [-6.5, -2], [-6.5, 2]]);
        g.restore();
      } else if (f.type === 'bossIntro') { // spotlight on the boss and its name
        const e = f.e, p = 1 - a, k = Math.min(1, p * 5) * Math.min(1, a * 3);
        if (f.boss && e && !e.dead) {
          g.save(); g.fillStyle = `rgba(0,0,0,${(k * 0.45).toFixed(3)})`;
          g.beginPath(); g.rect(-20, -20, CW + 40, CH + 40); g.arc(e.x, e.y - 20, 80, 0, TAU, true); g.fill('evenodd');
          g.strokeStyle = `rgba(255,120,90,${(k * 0.5).toFixed(3)})`; g.lineWidth = 2; g.beginPath(); g.arc(e.x, e.y - 20, 80, 0, TAU); g.stroke();
          g.restore();
        }
        if (e) {
          g.save(); g.globalAlpha = k; g.textAlign = 'center'; g.textBaseline = 'middle';
          // keep the name card below the boss health bar of index.html (B.barBox), if one is shown
          const row = f.row || 0, bb = B.barBox, top = bb ? Math.max(40, bb.y + Math.round(34 * (bb.k || 1)) + 24) : 40;
          const x = Math.max(110, Math.min(CW - 110, e.x + 40)), y = Math.max(top + row * 42, e.y - 100 - p * 10 - row * 42);
          g.font = (f.boss ? 'bold 22px' : 'bold 16px') + ' Georgia';
          g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(f.name, x, y);
          g.fillStyle = f.boss ? '#ffb0a0' : '#ffe0b0'; g.fillText(f.name, x, y);
          g.font = 'italic 12px Georgia'; g.strokeText(f.boss ? 'főellenség' : 'elit ellenfél', x, y + 18); g.fillStyle = '#efe4cf'; g.fillText(f.boss ? 'főellenség' : 'elit ellenfél', x, y + 18);
          g.restore();
        }
      } else if (f.type === 'arresto') { // Arresto Momentum: rings of slowed time with clock ticks
        g.save(); g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const p = clamp01((1 - a) * 1.4 - i * 0.18); if (p <= 0) continue;
          const rr = f.r * p, al = a * (1 - i * 0.25);
          g.strokeStyle = `rgba(170,210,255,${(al * 0.8).toFixed(3)})`; g.lineWidth = 3 - i;
          g.beginPath(); g.ellipse(f.x, f.y, rr, rr * 0.5, 0, 0, TAU); g.stroke();
          g.strokeStyle = `rgba(230,245,255,${(al * 0.7).toFixed(3)})`; g.lineWidth = 1.2;
          for (let k = 0; k < 12; k++) { const an = k / 12 * TAU + i * 0.2; line(g, f.x + Math.cos(an) * rr * 0.9, f.y + Math.sin(an) * rr * 0.45, f.x + Math.cos(an) * rr, f.y + Math.sin(an) * rr * 0.5); }
        }
        const hand = (1 - a) * TAU * 0.5;
        g.strokeStyle = `rgba(230,245,255,${a.toFixed(3)})`; g.lineWidth = 2;
        line(g, f.x, f.y - 20, f.x + Math.cos(hand - Math.PI / 2) * 12, f.y - 20 + Math.sin(hand - Math.PI / 2) * 12);
        g.restore();
      } else if (f.type === 'ropes') { // Incarcerous: ropes coil around the enemy
        const e = f.e; if (!e || e.dead) continue;
        const grow = clamp01((1 - a) * 6), h = (FIG_H[e.k] || { troll:40, orias:60, bellatrix:46, dementor:42 }[e.k] || 28) * 0.9;
        g.save(); g.globalAlpha = Math.min(1, a * 4);
        for (let i = 0; i < 4; i++) {
          const yy = e.y - 4 - i * h / 4.5, w = 9 + (e.def.size || 0) * 0.15;
          g.strokeStyle = '#5a3c1c'; g.lineWidth = 3;
          g.beginPath(); g.ellipse(e.x, yy, w * grow, 3, 0.15 * Math.sin(f.ph + i), 0, TAU * grow); g.stroke();
          g.strokeStyle = '#c8a070'; g.lineWidth = 1.4; g.stroke();
        }
        g.restore();
      } else if (f.type === 'confuse') {
        g.save(); g.fillStyle = `rgba(255,240,140,${a})`; g.font = 'bold 13px Georgia'; g.textAlign = 'center';
        g.fillText('?', f.e.x + Math.sin(f.t * 12) * 4, f.e.y - 30); g.restore();
      }
    }
  }
  const avadaJit = new Array(20).fill(0);
  function avadaEnds(f) {
    const e = f.e;
    if (e && !e.dead && e.dying == null) { const tp = voldWandTip(e); f.sx = tp.x; f.sy = tp.y; }
    const t = f.tw;
    return { x:f.sx, y:f.sy, x2:t ? t.x : f.tx, y2:t ? t.y - 12 : f.ty };
  }
  // Ground glow of Luna's slowing aura
  // Ground glow of Luna's slowing aura (and of the level-4 aura passives): one cached ring sprite per colour
  const auraCache = {};
  function auraSprite(rgb) {
    if (auraCache[rgb]) return auraCache[rgb];
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 64 * 0.3, 64, 64, 64);
    gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(0.85, `rgba(${rgb},1)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    auraCache[rgb] = c; return c;
  }
  function drawAuras(g, B, time) {
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const t of B.towers) {
      if (t.drop > 0 || !(t.k === 'luna' || (t.ap && t.ap.auraVuln))) continue;
      const r = t.auraR || 90;
      g.globalAlpha = 0.07 + Math.sin(time * 2 + t.x) * 0.02;
      g.drawImage(auraSprite(t.k === 'luna' ? '160,200,255' : '230,245,255'), t.x - r, t.y - r, r * 2, r * 2);
    }
    g.restore();
  }

  /* ================= Particles ================= */
  function addP(B, p) { if (B.parts.length < PART_CAP[Q]) B.parts.push(p); }
  function sparks(B, x, y, n, colors, speed, life, grav) {
    if (Q === 0) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = speed * (0.35 + Math.random() * 0.8), l = life * (0.6 + Math.random() * 0.6);
      addP(B, { x, y, vx:Math.cos(a) * v, vy:Math.sin(a) * v, g:grav || 0, drag:2.2, life:l, max:l, size:1 + Math.random() * 1.8, color:pickOne(colors), kind:'spark' });
    }
  }
  function smoke(B, x, y, n, rgb, size, rise) {
    if (Q === 0) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const l = 0.6 + Math.random() * 0.7;
      addP(B, { x:x + rand(-6, 6), y:y + rand(-6, 4), vx:rand(-14, 14), vy:-(rise || 18) * (0.5 + Math.random()), g:0, drag:1.2, life:l, max:l, size:(size || 5) * (0.7 + Math.random() * 0.6), rgb:rgb || '25,22,30', kind:'smoke' });
    }
  }
  // Sparkles that burst out of a defeated enemy and then fly to the varázserő counter in the HUD.
  function coins(B, x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + rand(-1.2, 1.2), v = rand(60, 120);
      addP(B, { x, y, vx:Math.cos(a) * v, vy:Math.sin(a) * v, g:180, drag:1.5, life:1.6, max:1.6, size:2.4, color:'#ffd760', kind:'coin', home:0.35 + Math.random() * 0.2, tx:200, ty:-14 });
    }
  }
  function updateParticles(B, dt) {
    for (const p of B.parts) {
      p.life -= dt;
      if (p.kind === 'coin' && p.max - p.life > p.home) {
        const dx = p.tx - p.x, dy = p.ty - p.y, L = Math.hypot(dx, dy) || 1;
        p.vx += dx / L * 2200 * dt; p.vy += dy / L * 2200 * dt; p.g = 0; p.drag = 4;
        if (L < 18) p.life = 0;
      }
      if (p.kind === 'leaf' || p.kind === 'feather') { p.rot += p.spin * dt; p.vx += Math.sin(p.life * 3) * 20 * dt; }
      else if (p.kind === 'debris') { p.rot += p.spin * dt; if (p.y > p.floor && p.vy > 0) { p.y = p.floor; p.vy *= -0.3; p.vx *= 0.5; p.spin *= 0.5; } }
      p.vx *= Math.max(0, 1 - p.drag * dt); p.vy *= Math.max(0, 1 - p.drag * dt);
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    const L = B.parts; let n = 0; // compact in place (no new array per frame)
    for (let i = 0; i < L.length; i++) if (L[i].life > 0) L[n++] = L[i];
    L.length = n;
  }
  function drawParticles(g, B) {
    for (const p of B.parts) {
      const a = p.life / p.max;
      if (p.kind === 'smoke') { g.fillStyle = `rgba(${p.rgb},${(a * 0.55).toFixed(3)})`; circle(g, p.x, p.y, p.size * (1 + (1 - a) * 1.6)); }
      else if (p.kind === 'leaf') { g.fillStyle = p.color; g.globalAlpha = Math.min(1, a * 3); ellipse(g, p.x, p.y, 2.6, 1.2, p.rot); g.globalAlpha = 1; }
      else if (p.kind === 'debris') { g.fillStyle = p.color; g.globalAlpha = Math.min(1, a * 3); ellipse(g, p.x, p.y, p.size, p.size * 0.7, p.rot); g.globalAlpha = 1; }
    }
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const p of B.parts) {
      if (p.kind === 'smoke' || p.kind === 'leaf' || p.kind === 'debris') continue;
      const a = p.life / p.max;
      g.globalAlpha = Math.min(1, a * 1.5);
      if (p.kind === 'spark') { g.strokeStyle = p.color; g.lineWidth = p.size; line(g, p.x, p.y, p.x - p.vx * 0.035, p.y - p.vy * 0.035); }
      else if (p.kind === 'mote') { g.fillStyle = p.color; circle(g, p.x, p.y, p.size * (0.6 + a * 0.4)); }
      else if (p.kind === 'star') { g.fillStyle = p.color; star(g, p.x, p.y, p.size, a * 6); }
      else if (p.kind === 'mist') { const sz = p.size * (1 + (1 - a) * 1.5); g.globalAlpha = a * 0.4; g.drawImage(glowSprite(p.color), p.x - sz, p.y - sz, sz * 2, sz * 2); }
      else if (p.kind === 'feather') { // a feather of light: a soft glow and a tilted quill
        g.globalAlpha = a * 0.4; g.drawImage(glowSprite('rgba(255,240,180,.8)'), p.x - p.size * 2.5, p.y - p.size * 2.5, p.size * 5, p.size * 5);
        g.globalAlpha = Math.min(1, a * 1.5); g.fillStyle = p.color; ellipse(g, p.x, p.y, p.size * 1.6, p.size * 0.5, p.rot);
      }
      else if (p.kind === 'coin') { g.globalAlpha = 1; glow(g, p.x, p.y, 7, 'rgba(255,210,90,.8)', 0.8); g.fillStyle = '#fff3c0'; circle(g, p.x, p.y, 1.6); }
      else if (p.kind === 'note') { g.fillStyle = p.color; circle(g, p.x, p.y, p.size * 0.5); g.fillRect(p.x + p.size * 0.4, p.y - p.size * 1.8, 0.9, p.size * 1.8); g.fillRect(p.x + p.size * 0.4, p.y - p.size * 1.8, p.size * 0.9, 0.9); }
      else if (p.kind === 'qmark') { g.fillStyle = p.color; g.font = 'bold 12px Georgia'; g.textAlign = 'center'; g.fillText('?', p.x, p.y); }
      else if (p.kind === 'bubble') { g.strokeStyle = p.color; g.lineWidth = 0.8; g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.stroke(); g.fillStyle = '#fff'; circle(g, p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.2); }
    }
    g.restore();
  }

  /* ----- Effect hooks called by the game ----- */
  function muzzle(B, t, at) {
    if (A3 && A3.muzzle(B, t, at)) return;
    const c = SHOT_COL[t.k];
    if (c && t.k !== 'hagrid') sparks(B, at.x, at.y, t.k === 'kingsley' ? 9 : 5, [c, '#fff'], t.k === 'kingsley' ? 90 : 60, 0.25);
    if (t.k === 'molly') B.fx.push({ type:'ring', x:at.x, y:at.y, r:2, r2:12, color:'#ff9a50', t:0.2, max:0.2, w:2, glow:true });
    if (t.k === 'kentaur') addP(B, { x:at.x, y:at.y, vx:0, vy:-10, g:0, drag:1, life:0.25, max:0.25, size:2, color:'#fff2c0', kind:'star' });
    if (t.k === 'hagrid') { t.reload = 0; smoke(B, at.x, at.y, 2, '200,190,170', 2, 6); }
    if (t.k === 'diak' || t.k === 'flitwick' || t.k === 'kingsley') B.fx.push({ type:'ring', x:at.x, y:at.y, r:1, r2:t.k === 'kingsley' ? 14 : 9, color:SHOT_COL[t.k], t:0.18, max:0.18, w:2, glow:true }); // the wand flares
    if (t.k === 'weasley') { smoke(B, at.x, at.y, 4, '120,110,100', 3, 10); sparks(B, at.x, at.y, 6, ['#ffd040', '#ff8030'], 70, 0.3, 60); }
    t.sq = 0.2;
  }
  function impact(B, s) {
    if (A3 && A3.impact(B, s)) return;
    if (s.look && lookImpact(B, s)) return;
    const tg = s.target && !s.target.dead ? s.target : null;
    const ang = Math.atan2(s.vy || 0, s.vx || 1);
    if (s.k === 'diak') {
      sparks(B, s.x, s.y, s.src ? 10 : qn(18), ['#ff4a3a', '#ff9a7a', '#fff'], s.src ? 120 : 170, 0.35);
      B.fx.push({ type:'flash', x:s.x, y:s.y, t:0.3, max:0.3 });
      if (!s.src) B.fx.push({ type:'stunBurst', x:s.x, y:s.y, r:32, rot:Math.random() * TAU, t:0.9, max:0.9 }); // the player's Stupor
    } else if (s.k === 'hero') {
      sparks(B, s.x, s.y, 9, ['#ffe9a0', '#fff', '#ffb040'], 110, 0.3);
      B.fx.push({ type:'flash', x:s.x, y:s.y, t:0.22, max:0.22, color:'rgba(255,220,120,.9)' });
    } else if (s.k === 'flitwick') {
      sparks(B, s.x, s.y, 7, ['#8fd0ff', '#d8f0ff', '#fff'], 100, 0.3);
      for (let i = 0; i < 3; i++) addP(B, { x:s.x, y:s.y, vx:rand(-30, 30), vy:-rand(15, 35), g:0, drag:1.5, life:0.6, max:0.6, size:2.6, color:'#d8f0ff', kind:'star' });
      B.fx.push({ type:'ring', x:s.x, y:s.y, r:2, r2:14, color:'#bfe6ff', t:0.25, max:0.25, w:1.5, glow:true });
    }
    else if (s.k === 'hagrid') {
      smoke(B, s.x, s.y + 6, 3, '120,100,70', 3, 8); sparks(B, s.x, s.y, 5, ['#c8a070'], 80, 0.25, 200);
      for (let i = 0; i < 4; i++) addP(B, { x:s.x, y:s.y, vx:rand(-70, 70), vy:-rand(30, 90), g:260, drag:1, life:0.5, max:0.5, size:1.6, rot:Math.random() * 3, color:pickOne(['#8a6038', '#5a3a1e', '#c8a070']), kind:'debris' }); // splinters
      if (tg) stick(tg, 'hagrid', ang);
    } else if (s.k === 'kingsley') {
      sparks(B, s.x, s.y, 14, ['#b080ff', '#e0c8ff', '#fff'], 140, 0.4); addP(B, { x:s.x, y:s.y, vx:0, vy:-15, g:0, drag:1, life:0.5, max:0.5, size:4, color:'#d0b0ff', kind:'star' });
      B.fx.push({ type:'ring', x:s.x, y:s.y, r:3, r2:18, color:'#c8a0ff', t:0.22, max:0.22, w:2, glow:true });
      if (s.src) { const o = tip(s.src); B.fx.push({ type:'zap', x:o.x, y:o.y, x2:s.x, y2:s.y, t:0.16, max:0.16 }); }
    } else if (s.k === 'molly') {
      sparks(B, s.x, s.y, 12, ['#ff7a40', '#ffc080', '#fff'], 130, 0.4);
      B.fx.push({ type:'burst', x:s.x, y:s.y, rot:Math.random() * TAU, t:0.32, max:0.32 });
    } else if (s.k === 'kentaur') {
      sparks(B, s.x, s.y, 4, ['#c8b08a'], 70, 0.2, 200);
      if (tg) stick(tg, 'kentaur', ang);
    } else if (s.k === 'manok') {
      if (s.pan) {
        B.fx.push({ type:'bonk', x:s.x, y:s.y, t:0.75, max:0.75 });
        for (let i = 0; i < 5; i++) addP(B, { x:s.x, y:s.y - 6, vx:rand(-60, 60), vy:-rand(40, 90), g:200, drag:1, life:0.6, max:0.6, size:2.6, color:'#ffe680', kind:'star' });
      } else sparks(B, s.x, s.y, 4, ['#ffffff', '#ccd'], 80, 0.2);
    } else if (s.k === 'weasley') {
      const big = s.dragon ? 1.8 : 1;
      const cols = s.dragon ? ['#80ff80', '#ffd040', '#fff'] : pickOne([['#ff4060', '#ffd040', '#fff'], ['#40c0ff', '#a0ff60', '#fff'], ['#ff8020', '#ff40d0', '#ffe080']]);
      sparks(B, s.x, s.y, Math.round(34 * big), cols, 170 * big, 0.8, 120);
      for (let i = 0; i < 6 * big; i++) addP(B, { x:s.x + rand(-20, 20) * big, y:s.y + rand(-20, 10) * big, vx:0, vy:10, g:20, drag:1, life:0.9, max:0.9, size:3, color:pickOne(cols), kind:'star' });
      smoke(B, s.x, s.y, 4, '60,50,50', 6, 10);
      addDecal(B, { kind:'scorch', x:s.x, y:s.y + 6, r:18 * big, t:6 });
      if (s.dragon) B.shake = Math.max(B.shake || 0, 0.15);
    }
  }
  function pulse(B, t, range, dementorTarget, big) {
    if (t.k === 'patronus' || t.k === 'aberforth') {
      B.fx.push({ type:'ring', x:t.x, y:t.y + 6, r:10, r2:range, color:'#e8f6ff', t:0.55, max:0.55, w:4, glow:true });
      if (big) { // Hármas fény: three nested rings and a burst of light
        B.fx.push({ type:'ring', x:t.x, y:t.y + 6, r:6, r2:range * 0.7, color:'#ffffff', t:0.7, max:0.7, w:6, glow:true });
        B.fx.push({ type:'ring', x:t.x, y:t.y + 6, r:4, r2:range * 1.1, color:'#bfe0ff', t:0.85, max:0.85, w:3, glow:true });
        B.fx.push({ type:'flash', x:t.x, y:t.y - 10, t:0.4, max:0.4, color:'rgba(220,240,255,.95)' });
      }
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * TAU, v = range * (1.2 + Math.random());
        addP(B, { x:t.x, y:t.y, vx:Math.cos(a) * v, vy:Math.sin(a) * v * 0.7, g:0, drag:3, life:0.6, max:0.6, size:2.2, color:'#dff4ff', kind:'mote' });
      }
      if (dementorTarget) B.spirits.push({ x:t.x - 13, y:t.y, tx:dementorTarget.x, ty:dementorTarget.y, t:0.75, max:0.75, goat:t.k === 'aberforth' });
    } else {
      for (let i = 0; i < 3; i++) B.fx.push({ type:'ring', x:t.x + 12, y:t.y, r:6 + i * 10, r2:range + i * 6, color:'#c8e060', t:0.45 + i * 0.12, max:0.45 + i * 0.12, w:2 });
    }
  }
  // Devil's Snare tendrils hold a stunned enemy for the duration of the stun.
  function vines(B, e, dur) {
    if (B.vines.length > 40 || B.vines.some(v => v.e === e)) return;
    B.vines.push({ e, x:e.x, y:e.y, rot:Math.random() * TAU, t:dur + 0.3, max:dur + 0.3 });
  }
  // Capitulatus: the enemy's wand spins away
  function wandFly(B, e) {
    const dir = Math.random() < 0.5 ? -1 : 1;
    B.fx.push({ type:'wand', x:e.x + 6 * dir, y:e.y - 16, vx:dir * rand(40, 70), vy:-rand(110, 150), dir, t:0.9, max:0.9 });
    sparks(B, e.x, e.y - 14, 8, ['#8fd0ff', '#ffffff'], 90, 0.35);
  }
  // Buckbeak's strike: claw marks and a few drifting feathers
  function claw(B, x, y) {
    B.fx.push({ type:'claw', x, y:y - 10, ang:rand(-0.9, -0.4), t:0.5, max:0.5 });
    for (let i = 0; i < 5; i++) addP(B, { x:x + rand(-8, 8), y:y - rand(6, 20), vx:rand(-40, 40), vy:-rand(10, 50), g:30, drag:2.5, life:1.4, max:1.4, size:2, rot:Math.random() * 3, spin:rand(-5, 5), color:pickOne(['#e8e4dc', '#c8c0b4', '#a8a098']), kind:'leaf' });
  }
  // Luna: a silver hare hops from her to an enemy
  function hare(B, t, e) {
    B.fx.push({ type:'hare', x:t.x, y:t.y + 4, x2:e.x, y2:e.y + 4, t:0.45, max:0.45 });
    for (let i = 0; i < 3; i++) addP(B, { x:e.x + rand(-8, 8), y:e.y - rand(0, 18), vx:rand(-10, 10), vy:-rand(10, 30), g:0, drag:1, life:0.6, max:0.6, size:2, color:'#e4f0ff', kind:'star' });
  }
  // Neville: red sparks along the sword stroke
  function swordSparks(B, x, y) { sparks(B, x, y - 8, 9, ['#ff3a30', '#ffb060', '#fff0d0'], 130, 0.35); }
  // Mandrake pulse with poisonous plants: a green puff on an enemy
  function poisonPuff(B, e) { for (let i = 0; i < 3; i++) addP(B, { x:e.x + rand(-6, 6), y:e.y - rand(0, 10), vx:rand(-8, 8), vy:-rand(8, 20), g:0, drag:1, life:0.8, max:0.8, size:2.4, color:'#8ae050', kind:'mote' }); }
  // Particles that show an active damage-over-time status
  function statusTick(B, e, dt) {
    if (e.burnT > 0 && Math.random() < dt * 9)
      addP(B, { x:e.x + rand(-6, 6), y:e.y - rand(2, 20), vx:rand(-8, 8), vy:-rand(25, 50), g:0, drag:0.8, life:0.5, max:0.5, size:1.7, color:pickOne(['#ff9a30', '#ffd060', '#ff5020']), kind:'mote' });
    if (e.poiT > 0 && Math.random() < dt * 4)
      addP(B, { x:e.x + rand(-5, 5), y:e.y - rand(0, 14), vx:rand(-4, 4), vy:-rand(8, 16), g:0, drag:0.5, life:0.7, max:0.7, size:1.8, color:'#7fe060', kind:'mote' });
    if (e.bleT > 0 && Math.random() < dt * 5)
      addP(B, { x:e.x + rand(-4, 4), y:e.y - rand(6, 16), vx:rand(-10, 10), vy:rand(0, 20), g:260, drag:1, life:0.35, max:0.35, size:1.4, color:'#c01818', kind:'spark' });
    if (e.stuck) {
      for (const s of e.stuck) s.t -= dt;
      if (e.stuck.length && e.stuck[0].t <= 0) e.stuck.shift();
    }
  }
  // Per-type deaths: Death Eaters dissolve into black smoke and drop their mask, werewolves fall on their side,
  // spiders flip over, Inferi crumble to ash, trolls and giants topple, dementors melt into rising ectoplasm,
  // the act bosses collapse. A transfigured enemy leaves only a teacup.
  const DEATH_KIND = { farkas:'fall', fenrir:'fall', akromantula:'flip', inferus:'slump', troll:'topple', orias:'topple', dementor:'dissolve', nagini:'collapse', bellatrix:'collapse', voldemort:'collapse',
    fejvadasz:'fall', vorossapkas:'ash', tundermano:'pop', durrfarku:'flip', mumus:'ecto', hinkypunk:'ecto', grindylow:'fall', dolohov:'collapse', bazilliszkusz:'collapse' };
  const DEATH_DUR = { fall:1.0, topple:1.2, flip:0.9, ash:1.0, ecto:1.0, collapse:1.5, pop:0.35, slump:1.1, dissolve:1.2, disapp:0.7 };
  function death(B, e) {
    const k = e.k;
    coins(B, e.x, e.y - 8, Math.min(6, 1 + Math.round(e.def.gold / 5)));
    if (e.deathKind === 'teacup') { /* the teacup effect is already on the ground */ }
    else if (k === 'halalfalo') { // v2.1: disapparates - twists into a black streak, a smoke spiral, the mask drops
      e.deathKind = 'disapp'; e.dieMax = 0.7; e.dying = e.dieMax; e.stuck = null;
      B.corpses.push(e);
      for (let i = 0; i < qn(14); i++) { // the smoke spirals up round the vanishing figure
        const an = i / 14 * TAU, r = rand(4, 9);
        addP(B, { x:e.x + Math.cos(an) * r, y:e.y - 4 - i * 1.6, vx:-Math.sin(an) * 46, vy:-rand(40, 80), g:0, drag:1.6, life:rand(0.7, 1.1), max:1.1, size:rand(4, 6), rgb:'10,8,14', kind:'smoke' });
      }
      sparks(B, e.x, e.y - 18, qn(6), ['#5aff7a', '#c8ffd0'], 60, 0.35);
      addDecal(B, { kind:'mask', x:e.x + rand(-4, 4), y:e.y + 8, r:4, rot:rand(-0.6, 0.6), t:4 });
      addDecal(B, { kind:'soot', x:e.x, y:e.y + 8, r:12, t:3 });
      sfx('disapparate', { x:e.x });
    } else {
      const dk = DEATH_KIND[k] || (typeof ART2 !== 'undefined' && ART2.hasEnemy(k) ? 'collapse' : 'fall');
      e.deathKind = dk; e.dieMax = DEATH_DUR[dk] || 0.8; e.dying = e.dieMax; e.stuck = null;
      B.corpses.push(e);
      if (dk === 'ecto' && k === 'hinkypunk') { sparks(B, e.x + 10, e.y - 26, 10, ['#d8ffb0', '#ffffff'], 70, 0.5); smoke(B, e.x, e.y - 14, 6, '150,165,185', 5, 20); } // the lantern goes out
      else if (dk === 'ecto' && k === 'mumus') { smoke(B, e.x, e.y - 14, 18, '40,34,50', 7, 26); sparks(B, e.x, e.y - 16, 10, ['#d0c0ff', '#ffffff'], 90, 0.5); } // Riddikulus: it bursts into wisps of smoke
      else if (dk === 'ecto') { smoke(B, e.x, e.y - 14, 10, '30,30,40', 6, 30); for (let i = 0; i < 12; i++) addP(B, { x:e.x + rand(-8, 8), y:e.y - rand(0, 24), vx:rand(-12, 12), vy:-rand(20, 50), g:0, drag:0.6, life:1.4, max:1.4, size:2.2, color:'#b8f0d8', kind:'mote' }); sparks(B, e.x, e.y - 10, 8, ['#cfe8ff'], 70, 0.5); }
      else if (dk === 'dissolve') { // v2.1 the dementor: its rags tear away and flutter up, cold mist spreads
        for (let i = 0; i < qn(10); i++) addP(B, { x:e.x + rand(-10, 10), y:e.y - rand(6, 30), vx:rand(-25, 25), vy:-rand(15, 45), g:-6, drag:0.8, life:rand(1, 1.6), max:1.6, size:2, rot:rand(0, TAU), spin:rand(-5, 5), color:pickOne(['#16161c', '#24242e', '#0c0c10']), kind:'leaf' });
        mistPuff(B, e.x, e.y - 6, qn(8), 30, 'rgba(190,215,240,.7)');
        for (let i = 0; i < 8; i++) addP(B, { x:e.x + rand(-8, 8), y:e.y - rand(0, 24), vx:rand(-12, 12), vy:-rand(20, 50), g:0, drag:0.6, life:1.4, max:1.4, size:2, color:'#cfe8ff', kind:'mote' });
        addDecal(B, { kind:'frostpatch', x:e.x, y:e.y + 8, r:16, rot:Math.random() * 3, t:4 });
        sfx('dementorFade', { x:e.x });
      } else if (dk === 'slump') { // v2.1 the Inferius: lake water gushes out, it folds into a heap that crumbles
        for (let i = 0; i < qn(10); i++) addP(B, { x:e.x + rand(-5, 5), y:e.y - rand(4, 18), vx:rand(-40, 40), vy:-rand(20, 70), g:260, drag:0.5, life:0.6, max:0.6, size:1.3, color:pickOne(['#9fc8e0', '#cfe8ff']), kind:'spark' });
        addDecal(B, { kind:'puddle', x:e.x, y:e.y + 9, r:13, t:5 });
        addDecal(B, { kind:'ash', x:e.x + (e.face || 1) * 4, y:e.y + 9, r:8, t:4 });
        smoke(B, e.x, e.y, 4, '110,118,126', 4, 8);
      } else if (dk === 'ash') { for (let i = 0; i < 14; i++) addP(B, { x:e.x + rand(-6, 6), y:e.y - rand(0, 20), vx:rand(-14, 14), vy:-rand(4, 20), g:30, drag:1, life:1.2, max:1.2, size:1.6, color:'#8a8478', kind:'mote' }); addDecal(B, { kind:'ash', x:e.x, y:e.y + 9, r:9, t:4 }); smoke(B, e.x, e.y, 6, '110,104,96', 4, 10); }
      else if (dk === 'topple') { e.thudAt = e.dieMax * 0.45; smoke(B, e.x, e.y + 4, 4, '90,80,60', 4, 8); }
      else if (dk === 'collapse') { smoke(B, e.x, e.y - 8, 34, '15,12,20', 6, 40); if (k === 'voldemort') sparks(B, e.x, e.y - 30, 30, ['#60ff80', '#c0ffc8', '#ffffff'], 160, 0.9); if (k === 'dolohov') sparks(B, e.x, e.y - 30, 18, ['#c070ff', '#f0d8ff'], 120, 0.7); if (k === 'bazilliszkusz') { sparks(B, e.x, e.y - 20, 24, ['#ffe23a', '#a8ff90'], 140, 0.8); smoke(B, e.x - 20, e.y, 12, '30,60,30', 7, 12); } }
      else if (dk === 'pop') sparks(B, e.x, e.y - 20, 12, ['#5aa8ff', '#cfe8ff', '#ffffff'], 110, 0.4);
      else smoke(B, e.x, e.y + 4, 5, '90,80,60', 4, 10);
    }
    if (e.def.boss || e.def.elite) { B.hitStop = 0.12; B.slowmo = Math.max(B.slowmo || 0, e.def.boss ? 1.1 : 0.6); B.shake = 0.5; sparks(B, e.x, e.y - 10, 40, ['#fff', '#ffd760', '#ff8060'], 200, 0.9); }
  }
  // Death animation events (a toppling troll hits the ground)
  function corpseTick(B, c) {
    if (c.thudAt != null && c.dying <= c.dieMax - c.thudAt) {
      c.thudAt = null;
      const big = c.k === 'orias';
      smoke(B, c.x + (c.face || 1) * (big ? 30 : 18), c.y + 6, big ? 16 : 9, '110,95,70', big ? 8 : 5, 10);
      B.shake = Math.max(B.shake || 0, big ? 0.3 : 0.15);
      sfx(big ? 'stomp' : 'stompSmall', { x:c.x });
    }
  }
  function apparate(B, x, y) { smoke(B, x, y - 10, 18, '10,8,14', 7, 50); }
  function placeFx(B, t) {
    smoke(B, t.x, t.y + 12, 10, '140,130,110', 5, 8);
    addDecal(B, { kind:'rune', x:t.x, y:t.y + 9, r:24, t:1.2 });
    sparks(B, t.x, t.y + 6, 12, ['#ffe9a0', '#fff'], 90, 0.4);
    t.sq = 0.2;
  }
  function upgradeFx(B, t) {
    B.fx.push({ type:'pillar', x:t.x, y:t.y + 8, t:0.8, max:0.8 });
    for (let i = 0; i < 14; i++) addP(B, { x:t.x + rand(-12, 12), y:t.y + rand(-4, 10), vx:rand(-6, 6), vy:-rand(40, 90), g:0, drag:0.5, life:1, max:1, size:2.6, color:pickOne(['#ffd97a', '#fff1c0']), kind:'star' });
    t.sq = 0.2;
    t.lvUp = LVUP_DUR; // v2.1 the level-up flourish: a hop with the wand raised and a golden ring (drawTowerBody, towerOverlays)
    B.fx.push({ type:'ring', x:t.x, y:t.y + 9, r:8, r2:34, color:'#ffd97a', t:0.5, max:0.5, w:3, glow:true });
    sfx('levelUpFlourish', { x:t.x });
  }
  function sellFx(B, t) {
    sparks(B, t.x, t.y, 18, ['#ffd97a', '#fff'], 110, 0.5);
    smoke(B, t.x, t.y + 6, 8, '120,110,100', 5, 20);
  }
  function enemyTick(B, e, dt) {
    statusTick(B, e, dt);
    if (e.spawnT > 0) {
      e.spawnT -= dt;
      if (e.k === 'halalfalo') { smoke(B, e.x, e.y - 10, 1, '8,6,12', 6, 6); if (e.spawnT <= 0.3 && !e.landed) { e.landed = true; smoke(B, e.x, e.y - 8, 10, '10,8,14', 6, 25); } }
      if (e.k === 'inferus' && Math.random() < 0.6) smoke(B, e.x + rand(-6, 6), e.y + 8, 1, '70,60,45', 3, 10);
    }
    if (e.hitT > 0) e.hitT -= dt;
    if (e.talk > 0) e.talk -= dt;
    // v1.3 enemies: state changes and trails (all purely visual)
    const f = e.face || 1;
    if (e.k === 'vorossapkas') {
      if (e.lastBurrow != null && e.lastBurrow !== !!e.burrow) { smoke(B, e.x, e.y + 6, 7, '110,90,60', 4, 10); sparks(B, e.x, e.y + 4, 8, ['#7a6244', '#a08060'], 60, 0.4, 260); }
      e.lastBurrow = !!e.burrow;
      if (e.burrow && Math.random() < dt * 12) addP(B, { x:e.x - f * 6 + rand(-3, 3), y:e.y + 6, vx:-f * rand(5, 25), vy:-rand(20, 50), g:240, drag:0.5, life:0.5, max:0.5, size:1.4, color:'#6a5236', kind:'spark' });
    } else if (e.k === 'tundermano') {
      if (Math.random() < dt * 4 * AMB_RATE[Q]) addP(B, { x:e.x + rand(-4, 4), y:e.y - 16 + rand(-4, 4), vx:rand(-6, 6), vy:rand(-6, 6), g:0, drag:1, life:0.5, max:0.5, size:1.2, color:'#8ac8ff', kind:'mote' });
    } else if (e.k === 'durrfarku') {
      const dash = e.dashT > 0;
      if (dash && !e.wasDash) { smoke(B, e.x - f * 22, e.y + 2, 6, '60,50,40', 5, 16); sparks(B, e.x - f * 22, e.y - 4, 14, ['#ffb040', '#ffe0a0', '#ff6020'], 120, 0.4); }
      e.wasDash = dash;
      if (dash && Math.random() < dt * 40) addP(B, { x:e.x - f * 22, y:e.y - 2 + rand(-2, 2), vx:-f * rand(40, 90), vy:rand(-15, 15), g:0, drag:2, life:0.35, max:0.35, size:1.6, color:pickOne(['#ffb040', '#ffe0a0']), kind:'spark' });
    } else if (e.k === 'mumus') {
      if (e.lastForm != null && e.lastForm !== e.form) { smoke(B, e.x, e.y - 10, 10, e.form === 'spell' ? '70,40,110' : '40,36,32', 6, 18); sparks(B, e.x, e.y - 14, 10, e.form === 'spell' ? ['#c0a0ff', '#ffffff'] : ['#d8c8a8', '#ffffff'], 90, 0.4); }
      e.lastForm = e.form;
    } else if (e.k === 'hinkypunk') {
      if (!e.hidden && Math.random() < dt * 3 * AMB_RATE[Q]) addP(B, { x:e.x + f * 12 + rand(-2, 2), y:e.y - 22, vx:rand(-4, 4), vy:-rand(4, 10), g:0, drag:0.5, life:0.9, max:0.9, size:1.2, color:'#d0ffb0', kind:'mote' });
    } else if (e.k === 'grindylow') {
      if (e.wet && Math.random() < dt * 6) addP(B, { x:e.x + rand(-5, 5), y:e.y + 8, vx:rand(-20, 20), vy:-rand(20, 45), g:220, drag:0.5, life:0.45, max:0.45, size:1, color:'#cfe8ff', kind:'spark' });
    } else if (e.k === 'dolohov') {
      if (e.castT > 0 && Math.random() < dt * 25) { const k = FS * DOLO_S; addP(B, { x:e.x + f * 14 * k, y:e.y + 8 - 39 * k, vx:rand(-25, 25), vy:rand(-25, 25), g:0, drag:2, life:0.4, max:0.4, size:1.6, color:'#d8a0ff', kind:'mote' }); }
    } else if (e.k === 'bazilliszkusz') {
      if (e.gazeT > 0 && Math.random() < dt * 20) { const k = FS * BAS_S; addP(B, { x:e.x + f * 16.5 * k, y:e.y + 8 - 29.6 * k, vx:rand(-10, 10), vy:rand(-10, 10), g:0, drag:1, life:0.5, max:0.5, size:1.6, color:'#ffe860', kind:'mote' }); }
    }
    if (e.k === 'bellatrix') { e.talkCd = (e.talkCd == null ? 3 : e.talkCd) - dt; if (e.talkCd <= 0) { e.talkCd = 6 + Math.random() * 4; e.talk = 1.4; sfx('cackle', { x:e.x }); } }
    if (e.k === 'dementor') {
      if (Math.random() < dt * 6) addP(B, { x:e.x + rand(-8, 8), y:e.y - 4 + rand(-4, 4), vx:rand(-6, 6), vy:rand(4, 12), g:0, drag:0.5, life:1.2, max:1.2, size:5, rgb:'40,50,70', kind:'smoke' });
      if (Math.random() < dt * 5) addDecal(B, { kind:'frost', x:e.x + rand(-14, 14), y:e.y + 8 + rand(-6, 6), r:rand(3, 6), rot:Math.random() * 3, t:5 });
      // v2.1 a cold, pale mist trailing low behind the rags
      if (Math.random() < dt * 3 * AMB_RATE[Q]) addP(B, { x:e.x - f * rand(4, 12), y:e.y + 2 + rand(-3, 3), vx:-f * rand(4, 12), vy:rand(-2, 3), g:0, drag:1.2, life:rand(1, 1.6), max:1.6, size:rand(7, 11), color:'rgba(190,215,240,.32)', kind:'mist' });
    }
    if ((e.k === 'farkas' || e.k === 'fenrir') && Q > 0 && Math.random() < dt * 4 * AMB_RATE[Q]) // v2.1 dust kicked up by the running paws
      addP(B, { x:e.x - f * 6 + rand(-3, 3), y:e.y + 9, vx:-f * rand(10, 30), vy:-rand(6, 16), g:60, drag:1.5, life:0.5, max:0.5, size:rand(3, 5), rgb:'110,95,70', kind:'smoke' });
    if (e.k === 'voldemort') {
      if (Math.random() < dt * 7) addP(B, { x:e.x + rand(-8, 8), y:e.y + 4, vx:-(e.face || 1) * rand(6, 16), vy:-rand(2, 8), g:0, drag:0.8, life:1, max:1, size:4, rgb:'8,10,8', kind:'smoke' });
      if (e.shielded && Math.random() < dt * 10) { const a = Math.random() * TAU; addP(B, { x:e.x + Math.cos(a) * 22, y:e.y - 16 + Math.sin(a) * 34, vx:0, vy:-rand(6, 14), g:0, drag:0.5, life:0.7, max:0.7, size:1.8, color:'#90ffa0', kind:'mote' }); }
      if (e.cast > 0 && Math.random() < dt * 20) { const tp = voldWandTip(e); addP(B, { x:tp.x, y:tp.y, vx:rand(-20, 20), vy:rand(-20, 20), g:0, drag:2, life:0.4, max:0.4, size:1.6, color:'#a0ffb0', kind:'mote' }); }
    }
    if (e.k === 'nagini') { e.hissCd = (e.hissCd == null ? 2 : e.hissCd) - dt; if (e.hissCd <= 0) { e.hissCd = 5 + Math.random() * 5; sfx('hiss', { x:e.x }); } }
    if (e.k === 'fenrir') {
      e.growlCd = (e.growlCd == null ? 3 : e.growlCd) - dt; if (e.growlCd <= 0) { e.growlCd = 4 + Math.random() * 4; sfx('growl', { x:e.x }); }
      const step = Math.floor((e.walk || 0) * 1.1 / Math.PI);
      if (e.lastStep != null && step !== e.lastStep) addDecal(B, { kind:'foot', x:e.x + (step % 2 ? 3 : -3), y:e.y + 10, r:3.5, rot:0, t:3 });
      e.lastStep = step;
    }
    if (e.k === 'inferus' && Math.random() < dt * 1.5)
      addP(B, { x:e.x + rand(-4, 4), y:e.y + 4, vx:0, vy:-6, g:0, drag:0, life:0.8, max:0.8, size:1.5, color:'#8fb8d0', kind:'mote' });
    if (e.k === 'troll' || e.k === 'orias') {
      const step = Math.floor((e.walk || 0) * 0.6 / Math.PI);
      if (e.lastStep != null && step !== e.lastStep) {
        const isBig = e.k === 'orias';
        smoke(B, e.x + rand(-6, 6), e.y + 10, isBig ? 5 : 2, '110,95,70', isBig ? 6 : 4, 6);
        addDecal(B, { kind:'foot', x:e.x + (step % 2 ? 4 : -4), y:e.y + 10, r:isBig ? 6 : 4, rot:0, t:4 });
        if (isBig) B.shake = Math.max(B.shake || 0, 0.12);
        sfx(isBig ? 'stomp' : 'stompSmall', { x:e.x });
      }
      e.lastStep = step;
    }
  }
  function towerTick(B, t, dt, enemiesInRange) {
    if (A3) A3.towerTick(B, t, dt);
    if (t.drop > 0) { t.drop -= dt; if (t.drop <= 0) { t.drop = 0; placeFx(B, t); sfx('place', { x:t.x }); } }
    if (t.sq > 0) t.sq -= dt;
    if (t.lvUp > 0) t.lvUp -= dt;
    // v2.1 hit reaction: the moment a curse lands (petrified, Dolohov's curse, the Killing Curse) the ally flinches
    const hurt = t.stone > 0 || t.cursed > 0 || t.disabled > 0;
    if (hurt && !t._wasHurt) { t.hurtT = 0.35; sparks(B, t.x, t.y - 14, qn(8), t.stone > 0 ? ['#d8d0c0', '#ffffff'] : t.cursed > 0 ? ['#c890ff', '#ffffff'] : ['#80ff90', '#ffffff'], 70, 0.35); }
    t._wasHurt = hurt;
    if (t.hurtT > 0) t.hurtT -= dt;
    t.alert = enemiesInRange > 0;
    t.idle = t.alert ? 0 : (t.idle || 0) + dt;
    if (t.k === 'mcgalagony') {
      if (t.form !== 'cat' && t.idle > 3) { t.form = 'cat'; smoke(B, t.x, t.y, 8, '200,200,210', 4, 20); sfx('transform', { x:t.x, vol:0.6 }); }
      else if (t.form === 'cat' && t.alert) { t.form = 'human'; smoke(B, t.x, t.y, 8, '200,200,210', 4, 20); sparks(B, t.x, t.y - 10, 8, ['#a6ffb0'], 60, 0.4); sfx('transform', { x:t.x }); }
    }
    if (t.k === 'hagrid') t.reload = Math.min(1, (t.reload == null ? 1 : t.reload) + dt / 1.2);
    if (t.k === 'grop') { // the fists hit the ground: dust and cracks
      if (!(t.cast > 0)) t.smashed = false;
      else if (!t.smashed) {
        t.smashed = true;
        const f = Math.cos(t.aim || 0) >= 0 ? 1 : -1, x = t.x + f * 18, y = t.y + 10;
        smoke(B, x, y, 8, '120,105,80', 5, 10);
        addDecal(B, { kind:'foot', x, y, r:7, rot:0, t:3 });
        B.shake = Math.max(B.shake || 0, 0.12);
      }
    }
    if (t.disabled > 0 && Math.random() < dt * 6)
      addP(B, { x:t.x + rand(-10, 10), y:t.y + rand(-4, 8), vx:rand(-4, 4), vy:-rand(14, 28), g:0, drag:0.5, life:0.9, max:0.9, size:1.8, color:'#80ff90', kind:'mote' });
  }
  // Fenrir's howl: a shockwave ring, a dust wave and a floating "Auuu!". Plays the 'howl' sound.
  function fenrirHowl(B, e) {
    if (!B || !e) return;
    const x = e.x, y = e.y + 8;
    B.fx.push({ type:'ring', x, y, r:10, r2:150, color:'rgba(225,225,255,.9)', t:0.7, max:0.7, w:4, glow:true });
    B.fx.push({ type:'ring', x, y, r:4, r2:95, color:'rgba(200,190,170,.8)', t:0.5, max:0.5, w:2.5 });
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * TAU;
      addP(B, { x:x + Math.cos(a) * 10, y:y + Math.sin(a) * 5, vx:Math.cos(a) * rand(50, 90), vy:Math.sin(a) * rand(20, 40) - 6, g:0, drag:2, life:0.9, max:0.9, size:4 + Math.random() * 3, rgb:'120,105,85', kind:'smoke' });
    }
    B.fx.push({ type:'text', x, y:e.y - 70, text:'Auuu!', color:'#e6e2ff', t:1.5, max:1.5, size:20 });
    B.shake = Math.max(B.shake || 0, 0.35);
    sfx('howl', { x });
  }
  // Avada Kedavra: a green beam from Voldemort's wand to the tower, a green flash and smoke. Plays the 'avada' sound.
  function killCurse(B, e, tower) {
    if (!B || !e) return;
    const tp = voldWandTip(e);
    B.fx.push({ type:'avada', e, tw:tower || null, sx:tp.x, sy:tp.y, tx:tower ? tower.x : tp.x + 80 * (e.face || 1), ty:tower ? tower.y - 12 : tp.y, t:0.6, max:0.6 });
    B.fx.push({ type:'greenFlash', t:0.35, max:0.35 });
    sparks(B, tp.x, tp.y, 12, ['#80ff90', '#e0ffe0'], 110, 0.35);
    if (tower) {
      sparks(B, tower.x, tower.y - 12, 30, ['#60ff80', '#c0ffc8', '#ffffff'], 190, 0.6);
      smoke(B, tower.x, tower.y - 4, 14, '40,120,60', 6, 26);
      B.fx.push({ type:'ring', x:tower.x, y:tower.y + 6, r:6, r2:46, color:'#80ff90', t:0.45, max:0.45, w:3, glow:true });
    }
    B.shake = Math.max(B.shake || 0, 0.3);
    sfx('avada', { x:tower ? tower.x : e.x });
  }
  function banner(B, text, sub, boss) { B.banner = { text, sub, boss, t:2.6, max:2.6 }; }
  function ambient(B, dt) {
    const adt = dt * AMB_RATE[Q]; // decorative spawns scale with the graphics quality
    // v2.0 C: an enemy reaching the goal while the player's Protego is up makes the dome ripple where it struck
    const lk = B.leakN || 0;
    if (B.protegoT > 0 && lk > (B._lkSeen || 0) && B.ripples) {
      const d = domeGeom(B), pe = B.path && B.path.pts[B.path.pts.length - 1], yy = pe ? Math.max(d.y - d.ry * 0.9, Math.min(d.y - 4, pe.y - 10)) : d.y - d.ry * 0.4;
      const xx = d.x - d.rx * Math.sqrt(Math.max(0, 1 - ((yy - d.y) / d.ry) ** 2));
      B.ripples.push({ x:xx, y:yy, t:0.9, max:0.9, color:'rgba(200,230,255,ALPHA)' });
      sparks(B, xx, yy, qn(12), ['#bfe0ff', '#ffffff'], 120, 0.4);
    }
    B._lkSeen = lk;
    for (const t of B.torches) if (Math.random() < adt * 5)
      addP(B, { x:t.x + rand(-1.5, 1.5), y:t.y - 2, vx:rand(-4, 4), vy:-rand(15, 30), g:0, drag:0.5, life:0.6, max:0.6, size:1.1, color:'#ffb050', kind:'mote' });
    if (B.map.fireflies && Math.random() < adt * 2.5)
      addP(B, { x:Math.random() * CW, y:Math.random() * CH, vx:rand(-8, 8), vy:rand(-8, 8), g:0, drag:0, life:2.5, max:2.5, size:1.6, color:'#d8ff80', kind:'mote' });
    if (B.map.leaves && Math.random() < adt * 3)
      addP(B, { x:rand(-20, CW), y:-10, vx:rand(10, 30), vy:rand(15, 30), g:0, drag:0, life:9, max:9, size:2, rot:Math.random() * 3, spin:rand(-4, 4), color:pickOne(['#7a5a20', '#5a6a20', '#8a3a18']), kind:'leaf' });
    // more ambient life: fireflies over every grassy map, embers drifting in the courtyard, dust in the candlelit hall
    const th = B.map.theme;
    if (typeof ART2 !== 'undefined' && ART2.hasTheme(th)) ART2.ambient(B, adt, p => addP(B, p));
    if (!B.map.fireflies && !th && Math.random() < adt * 1.2)
      addP(B, { x:Math.random() * CW, y:Math.random() * CH, vx:rand(-8, 8), vy:rand(-8, 8), g:0, drag:0, life:2.5, max:2.5, size:1.5, color:'#d8ff80', kind:'mote' });
    if (th === 'courtyard' && Math.random() < adt * 3)
      addP(B, { x:Math.random() * CW, y:CH + 5, vx:rand(-10, 10), vy:-rand(15, 35), g:0, drag:0, life:5, max:5, size:1.4, color:pickOne(['#ff9a30', '#ffcc50', '#ff6020']), kind:'mote' });
    if (th === 'hall' && Math.random() < adt * 2)
      addP(B, { x:Math.random() * CW, y:Math.random() * CH, vx:rand(-4, 4), vy:rand(2, 6), g:0, drag:0, life:4, max:4, size:1.1, color:'#ffe0a0', kind:'mote' });
    // v1.3 themes: their own ambient life
    if (!B.map.fireflies && (th === 'deepforest' || th === 'hut' || th === 'willow' || th === 'boathouse') && Math.random() < adt * (th === 'deepforest' ? 3 : 1.5))
      addP(B, { x:Math.random() * CW, y:Math.random() * CH, vx:rand(-8, 8), vy:rand(-8, 8), g:0, drag:0, life:2.5, max:2.5, size:1.5, color:th === 'deepforest' ? '#b8ffd0' : '#d8ff80', kind:'mote' });
    if (!B.map.leaves && (th === 'deepforest' || th === 'willow' || th === 'hut' || th === 'square' || th === 'bridge') && Math.random() < adt * (th === 'bridge' ? 2 : 1.4))
      addP(B, { x:rand(-20, CW), y:-10, vx:rand(10, th === 'bridge' ? 50 : 30), vy:rand(15, 30), g:0, drag:0, life:9, max:9, size:2, rot:Math.random() * 3, spin:rand(-4, 4), color:pickOne(th === 'willow' ? ['#4a6a20', '#6a7a28', '#3a5a1c'] : ['#7a5a20', '#5a6a20', '#8a3a18']), kind:'leaf' });
    if (B.chasmMist) for (const f of B.chasmMist) { f.y -= f.v * dt; f.x += Math.sin(B.time * 0.3 + f.ph) * 3 * dt; if (f.y < -f.r) { f.y = CH + f.r; } }
    if (th === 'chamber') { // water dripping from the ceiling, faint green motes
      B.dripT -= adt;
      if (B.dripT <= 0) { B.dripT = 0.5 + Math.random() * 1.2; addDecal(B, { kind:'splash', x:Math.random() * (CW - 80), y:20 + Math.random() * (CH - 30), r:6, t:0.9 }); }
      if (Math.random() < adt * 1.5) addP(B, { x:Math.random() * CW, y:Math.random() * CH, vx:rand(-3, 3), vy:-rand(2, 6), g:0, drag:0, life:4, max:4, size:1.2, color:'#90e0a8', kind:'mote' });
    }
    if (B.owlT != null && Q > 0 && th !== 'hall' && th !== 'chamber') { // now and then an owl glides across
      B.owlT -= dt;
      if (B.owlT <= 0) { B.owlT = 14 + Math.random() * 16; const left = Math.random() < 0.5; B.bats.push({ owl:true, x:left ? -30 : CW + 30, y:40 + Math.random() * CH * 0.4, vx:(left ? 1 : -1) * rand(60, 80), vy:rand(-6, 6), ph:Math.random() * 6, s:rand(0.9, 1.15) }); }
    }
    if (B.bats && Q > 0) {
      B.batT -= dt;
      if (B.batT <= 0 && th !== 'hall') {
        B.batT = 7 + Math.random() * 9;
        const left = Math.random() < 0.5, y0 = 30 + Math.random() * CH * 0.45, n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) B.bats.push({ x:left ? -20 - i * 25 : CW + 20 + i * 25, y:y0 + rand(-20, 20), vx:(left ? 1 : -1) * rand(90, 130), vy:rand(-10, 10), ph:Math.random() * 6, s:rand(0.8, 1.2) });
      }
      for (const b of B.bats) { b.x += b.vx * dt; b.y += b.vy * dt + Math.sin(b.ph * 0.3) * 20 * dt; b.ph += dt * 22; }
      if (B.bats.length) B.bats = B.bats.filter(b => b.x > -80 && b.x < CW + 80);
    }
    if (B.water && B.water.length && Q > 0) { // a fish jumps in the lake now and then
      B.fishT -= dt;
      if (B.fishT <= 0) {
        B.fishT = 4 + Math.random() * 6;
        const w = pickOne(B.water), x = w.x + 14 + Math.random() * (w.w - 28), y = w.y + 14 + Math.random() * (w.h - 28);
        B.fx.push({ type:'ring', x, y, r:2, r2:16, color:'rgba(200,230,255,.55)', t:1, max:1, w:1.2 });
        B.fx.push({ type:'fish', x, y, t:0.6, max:0.6, dir:Math.random() < 0.5 ? -1 : 1 });
        for (let i = 0; i < 6; i++) addP(B, { x, y, vx:rand(-30, 30), vy:-rand(30, 70), g:200, drag:0.5, life:0.6, max:0.6, size:1.2, color:'#cfe8ff', kind:'spark' });
      }
    }
    for (const ch of B.chimneys || []) if (Math.random() < adt * 2.2)
      addP(B, { x:ch.x + rand(-1, 1), y:ch.y, vx:rand(2, 8), vy:-rand(10, 18), g:0, drag:0.3, life:1.6, max:1.6, size:2.6, rgb:'70,66,64', kind:'smoke' });
    for (const fi of B.fires || []) {
      if (Math.random() < adt * 5) addP(B, { x:fi.x + rand(-3, 3), y:fi.y - 6, vx:rand(-5, 5), vy:-rand(20, 40), g:0, drag:0.5, life:0.6, max:0.6, size:1.4, color:pickOne(['#ff9a30', '#ffcc50']), kind:'mote' });
      if (Math.random() < adt * 1.5) smoke(B, fi.x, fi.y - 10, 1, '30,25,25', 5, 22);
    }
    if (B.map.goal === 'pub' && Math.random() < adt * 2) {
      const pe = B.path.pts[B.path.pts.length - 1];
      addP(B, { x:CW - 25 + rand(-1, 1), y:pe.y + 22 - 103, vx:rand(-6, 2), vy:-rand(10, 18), g:0, drag:0.3, life:1.8, max:1.8, size:3, rgb:'70,66,64', kind:'smoke' });
    }
    for (const f of B.fog) { f.x += f.v * dt; if (f.x - f.r > CW) { f.x = -f.r; f.y = Math.random() * CH; } }
    for (const c of B.clouds) { c.x += c.v * dt; c.y += c.v * 0.3 * dt; if (c.x - c.r > CW || c.y - c.r > CH) { c.x = -c.r; c.y = Math.random() * CH * 0.7; } }
    for (const d of B.decals) d.t -= dt;
    B.decals = B.decals.filter(d => d.t > 0);
    for (const s of B.spirits) {
      s.t -= dt;
      const p = clamp01(1 - s.t / s.max), x = s.x + (s.tx - s.x) * easeOut(p), y = s.y + (s.ty - s.y) * easeOut(p);
      if (Math.random() < (Q ? 0.8 : 0.3)) addP(B, { x:x + rand(-8, 8), y:y - rand(0, 16), vx:rand(-10, 10), vy:-rand(5, 15), g:0, drag:1, life:0.6, max:0.6, size:2, color:'#dff4ff', kind:'mote' });
    }
    B.spirits = B.spirits.filter(s => s.t > 0);
    for (const v of B.vines) v.t -= dt;
    B.vines = B.vines.filter(v => v.t > 0);
    for (const r of B.ripples) r.t -= dt;
    B.ripples = B.ripples.filter(r => r.t > 0);
    if (B.banner) { B.banner.t -= dt; if (B.banner.t <= 0) B.banner = null; }
    if (B.hero && B.hero.cast > 0) B.hero.cast -= dt;
    // Death Eaters bombard the protective dome from beyond the map (visual only).
    B.bombT -= dt;
    if (B.bombT <= 0) {
      B.bombT = 1.8 + Math.random() * 3.5;
      const d = domeGeom(B), a = Math.PI + 0.25 + Math.random() * (Math.PI - 0.5);
      const tx = d.x + Math.cos(a) * d.rx, ty = d.y + Math.sin(a) * d.ry;
      const green = Math.random() < 0.6;
      B.bolts.push({ x:tx - 260 - Math.random() * 120, y:-30 - Math.random() * 60, tx, ty, t:0, dur:0.6 + Math.random() * 0.3, color:green ? '120,255,140' : '255,90,80' });
    }
    for (const b of B.bolts) {
      b.t += dt;
      if (b.t >= b.dur && !b.done) {
        b.done = true;
        B.ripples.push({ x:b.tx, y:b.ty, t:0.9, max:0.9, color:`rgba(${b.color},ALPHA)` });
        sparks(B, b.tx, b.ty, 16, [`rgb(${b.color})`, '#fff'], 120, 0.5);
        sfx('domeHit', { x:b.tx });
      }
    }
    B.bolts = B.bolts.filter(b => !b.done);
    // A burning castle when the shield is weak
    if ((B.castleHpFrac == null ? 1 : B.castleHpFrac) < 0.5 && Math.random() < dt * 8) {
      const d = domeGeom(B), fx = d.x + rand(-40, 30), fy = d.y - rand(40, 90);
      addP(B, { x:fx, y:fy, vx:rand(-5, 5), vy:-rand(20, 40), g:0, drag:0.5, life:0.7, max:0.7, size:2.2, color:pickOne(['#ff8a30', '#ffcc50']), kind:'mote' });
      if (Math.random() < 0.4) smoke(B, fx, fy - 6, 1, '30,25,25', 6, 25);
    }
  }

  /* ================= Lighting ================= */
  let lightCanvas = null, holeSpr = null, candleSpr = null;
  const LIGHT_DIV = 2; // the night layer is rendered at half resolution and scaled up
  // Floating candle (wax body, flame and halo) as two flicker frames, 24 x 24, the wick at (12, 12).
  function candleSprites() {
    if (candleSpr) return candleSpr;
    candleSpr = [0, 1].map(k => {
      const c = document.createElement('canvas'); c.width = 24; c.height = 24;
      const g = c.getContext('2d');
      g.globalAlpha = 0.5 + k * 0.08; g.drawImage(glowSprite('rgba(255,180,80,.9)'), 12 - 9 - k, 12 - 9 - k, 18 + 2 * k, 18 + 2 * k); g.globalAlpha = 1;
      g.fillStyle = '#efe6d0'; g.fillRect(10.8, 14, 2.4, 8);
      g.fillStyle = '#b8ae98'; g.fillRect(12.4, 14, 0.8, 8);
      g.fillStyle = '#fff0c0'; ellipse(g, 12 + (k ? 0.3 : -0.3), 12, 0.9, 1.9);
      return c;
    });
    return candleSpr;
  }
  // Soft black disc used to cut light holes into the night layer (destination-out).
  function holeSprite() {
    if (holeSpr) return holeSpr;
    holeSpr = document.createElement('canvas'); holeSpr.width = holeSpr.height = 128;
    const g = holeSpr.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return holeSpr;
  }
  // The static part of the night layer (torches, castle, centre) is built once per battle.
  function lightBase(B) {
    if (B.lightBase) return B.lightBase;
    const c = document.createElement('canvas'); c.width = CW / LIGHT_DIV; c.height = CH / LIGHT_DIV;
    const l = c.getContext('2d');
    l.setTransform(1 / LIGHT_DIV, 0, 0, 1 / LIGHT_DIV, 0, 0);
    l.fillStyle = B.map.night; l.fillRect(0, 0, CW, CH);
    l.globalCompositeOperation = 'destination-out';
    const spr = holeSprite();
    const hole = (x, y, r, a) => { l.globalAlpha = a; l.drawImage(spr, x - r, y - r, r * 2, r * 2); };
    for (const t of B.torches) hole(t.x, t.y, 75, 0.9);
    for (const t of B.lamps || []) hole(t.x, t.y, 85, 0.9);
    for (const h of B.houseGlow || []) hole(h.x, h.y, 38, 0.6);
    for (const cd of B.candles || []) hole(cd.x, cd.y + 10, 42, 0.35);
    for (const f of B.fires || []) hole(f.x, f.y - 4, 80, 0.9);
    for (const sp of B.glowSpots || []) hole(sp.x, sp.y, sp.r * 1.6, 0.5);
    if (B.fountainFx) hole(B.fountainFx.x, B.fountainFx.y, 70, 0.35);
    for (const L of goalLights(B)) hole(L.x, L.y, L.k === 'dim' ? 22 : L.k === 'door' ? 50 : 60, L.k === 'dim' ? 0.4 : 0.8);
    const d = domeGeom(B);
    hole(d.x + 10, d.y - 40, 130, 0.85);
    hole(CW / 2, CH / 2, 560, 0.5);
    l.globalAlpha = 1;
    B.lightBase = c;
    return c;
  }
  function drawLights(g, B, time) {
    if (Q === 0) { // low quality: a cheap flat night tint instead of the light layer
      g.save(); g.globalAlpha = 0.7; g.fillStyle = B.map.night; g.fillRect(0, 0, CW, CH); g.restore();
    } else nightLayer(g, B);
    lightSources(g, B, time);
  }
  // The half-resolution night layer with light holes cut around every light source.
  function nightLayer(g, B) {
    if (!lightCanvas) { lightCanvas = document.createElement('canvas'); lightCanvas.width = CW / LIGHT_DIV; lightCanvas.height = CH / LIGHT_DIV; }
    const l = lightCanvas.getContext('2d');
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'copy';
    l.drawImage(lightBase(B), 0, 0);
    l.setTransform(1 / LIGHT_DIV, 0, 0, 1 / LIGHT_DIV, 0, 0);
    l.globalCompositeOperation = 'destination-out';
    const spr = holeSprite();
    const hole = (x, y, r, a) => {
      if (r <= 0 || a <= 0) return;
      l.globalAlpha = Math.min(1, a); l.drawImage(spr, x - r, y - r, r * 2, r * 2);
    };
    for (const t of B.towers) hole(t.x, t.y, 36 + (t.cast > 0 ? 34 : 0), 0.65);
    for (const s of B.shots) if (s.k !== 'hagrid') hole(s.x, s.y, s.dragon ? 80 : 40, 0.8);
    for (const f of B.fx) if (f.type === 'ring' && f.glow) hole(f.x, f.y, f.r2 * 1.1, 0.7 * f.t / f.max);
    for (const f of B.fx) if (f.type === 'pillar') hole(f.x, f.y - 30, 70, f.t / f.max);
    for (const t of B.towers) if (t.k === 'patronus') hole(t.x - 13, t.y, 40, 0.6);
    if (A3) A3.lightHoles(B, hole);
    for (const s of B.spirits) { const p = clamp01(1 - s.t / s.max); hole(s.x + (s.tx - s.x) * easeOut(p), s.y + (s.ty - s.y) * easeOut(p), 70, 0.8); }
    for (const r of B.ripples) hole(r.x, r.y, 60, r.t / r.max);
    for (const b of B.bolts) { const p = b.t / b.dur; hole(b.x + (b.tx - b.x) * p, b.y + (b.ty - b.y) * p, 40, 0.8); }
    for (const e of B.enemies) if (e.k === 'voldemort') hole(e.x, e.y - 30, e.shielded ? 70 : 45, 0.6);
    for (const e of B.enemies) { if (e.k === 'hinkypunk' && !e.hidden) hole(e.x + (e.face || 1) * 12, e.y - 22, 36, 0.55); else if (e.k === 'dolohov' && e.castT > 0) hole(e.x, e.y - 30, 60, 0.6); else if (e.k === 'bazilliszkusz' && e.gazeT > 0) hole(e.x + (e.face || 1) * 26, e.y - 30, 110, 0.6); }
    if (B.train && B.train.x != null && B.railY != null) { const d = B.trDir || 1; hole(B.train.x + d * 30, B.railY - 10, 90, 0.75); hole(B.train.x - d * 180, B.railY - 14, 150, 0.4); }
    if (B.train && B.train.warn > 0) for (const cr of B.crossings || []) hole(cr.x, cr.y - 10, 70, 0.5 + 0.3 * Math.sin(B.time * 12));
    for (const t of B.towers) if (t.disabled > 0) hole(t.x, t.y - 10, 40, 0.5);
    for (const e of B.enemies) if (e.phase >= 2 && e.dying == null) hole(e.x, e.y - 10, 70 + (e.phaseT < 1.1 ? 60 * (1 - e.phaseT / 1.1) : 0), e.phase >= 3 ? 0.65 : 0.5); // boss phase aura
    if (B.telegraphs) for (const m of B.telegraphs) { // ability markers stay readable through the night (see drawTelegraphs)
      if (!m || m.x == null || (m.t || 0) > (m.dur || 1) + 0.25) continue;
      const kind = m.kind || 'circle', L = m.len || 120, a = m.ang || 0;
      if (kind === 'circle') hole(m.x, m.y, (m.r || 40) * 1.6 + 20, 0.75);
      else for (let i = 1; i <= 3; i++) hole(m.x + Math.cos(a) * L * i / 4, m.y + Math.sin(a) * L * i / 4, kind === 'cone' ? L * 0.45 * i / 3 + 30 : (m.r || 20) + 40, 0.7);
    }
    for (const f of B.fx) if (f.type === 'heroBeam') hole(f.x2, f.y2, 50, f.t / f.max);
    for (const f of B.fx) { const hr = HFX_HOLE[f.type]; if (hr) hole(f.x2 != null ? f.x2 : f.x, f.y2 != null ? f.y2 : f.y - 8, hr, f.t / f.max); } // v2.0 C spell fx
    if (B.hero && B.hero.cast > 0) { const hp = heroPos(B); hole(hp.x, hp.y, 50, B.hero.cast * 2); }
    const ch = B.champ;
    if (ch && ch.state !== 'dead') hole(ch.x, ch.y - 14, 44 + (ch.cast > 0 ? 20 : 0), 0.55); // the hero carries a little light
    for (const k of B.knights) if (k.look === 'da' && k.hp > 0) hole(k.x, k.y - 12, 30, 0.4);
    for (const f of B.fx) if (f.type === 'avada') {
      const sE = avadaEnds(f), k = f.t / f.max;
      hole(sE.x, sE.y, 50, k); hole(sE.x2, sE.y2, 75, k); hole((sE.x + sE.x2) / 2, (sE.y + sE.y2) / 2, 60, k * 0.8);
    }
    for (const f of B.fx) if (f.type === 'zap' || f.type === 'burst' || f.type === 'flash') hole(f.x2 != null ? f.x2 : f.x, f.y2 != null ? f.y2 : f.y, 46, f.t / f.max);
    l.globalAlpha = 1;
    g.drawImage(lightCanvas, 0, 0, CW, CH);
  }
  // Station lights over the night layer (additive): the crossing signals flash red while the bell rings (B.train.warn)
  // or the train is close; the locomotive's headlamp throws a beam and the carriage windows glow.
  function trainLights(g, B, time) {
    const tr = B.train;
    if (!tr || B.railY == null) return;
    const near = cr => tr.x != null && Math.abs(tr.x - cr.x) < 260;
    for (const cr of B.crossings || []) {
      if (!(tr.warn > 0) && !near(cr)) continue;
      const on = Math.sin(time * 9) > 0;
      for (const L of cr.lamps || []) for (const sd of [-1, 1]) {
        if ((sd > 0) !== on) continue;
        glow(g, L.x + sd * 5, L.y, 16, 'rgba(255,60,40,.95)', 0.85); g.fillStyle = '#ffd0c0'; circle(g, L.x + sd * 5, L.y, 1.3);
      }
      glow(g, cr.x, cr.y, 34, 'rgba(255,60,40,.8)', on ? 0.22 : 0.1); // red light on the road
      if (tr.warn > 0) glow(g, (cr.lamps && cr.lamps[0] ? cr.lamps[0].x : cr.x), (cr.lamps && cr.lamps[0] ? cr.lamps[0].y : cr.y) - 5, 10, 'rgba(255,220,120,.9)', 0.4 + 0.3 * Math.sin(time * 30)); // the ringing bell
    }
    if (tr.x == null) return;
    const d = B.trDir || 1, hx = tr.x - d * 3, hy = B.railY + 8 - 30;
    if (hx > -200 && hx < CW + 200) {
      const hk = flashK(0.45); // headlamp glare
      glow(g, hx, hy, 18, 'rgba(255,240,190,.95)', 0.9 * hk);
      const gr = g.createLinearGradient(hx, hy, hx + d * 140, hy);
      gr.addColorStop(0, `rgba(255,240,190,${(0.32 * hk).toFixed(3)})`); gr.addColorStop(1, 'rgba(255,240,190,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(hx, hy - 3); g.lineTo(hx + d * 140, hy - 26); g.lineTo(hx + d * 140, hy + 30); g.lineTo(hx, hy + 3); g.closePath(); g.fill();
    }
    for (let c = 0; c < 2; c++) { // window glow along each carriage
      const cx = tr.x - d * (70 + 26 + 4 + c * 66 + 31);
      if (cx < -60 || cx > CW + 60) continue;
      glow(g, cx, B.railY + 8 - 21, 40, 'rgba(255,200,110,.8)', 0.14);
    }
  }
  // The glowing things drawn over the night: candles, flames, lamps, the Death Eaters' bolts.
  function lightSources(g, B, time) {
    // Floating candles (Great Hall): one pre-rendered sprite each, bobbing; two flicker frames
    const cands = B.candles || [];
    if (cands.length) {
      const fr = candleSprites();
      for (const cd of cands) g.drawImage(fr[(Math.sin(time * 13 + cd.ph * 3) > 0) ? 1 : 0], cd.x - 12, cd.y + Math.sin(time * 1.6 + cd.ph) * 2.5 - 14);
    }
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const t of B.torches) torchFlame(g, t.x, t.y, t.ph, time, B.torchGreen);
    for (const sp of B.glowSpots || []) glow(g, sp.x, sp.y, sp.r, sp.col, 0.22 + Math.sin(time * 1.5 + sp.ph) * 0.06); // glowing toadstools
    trainLights(g, B, time);
    for (const t of B.lamps || []) glow(g, t.x, t.y, 32, 'rgba(255,190,90,.9)', 0.3 + Math.sin(time * 7 + t.ph) * 0.04);
    for (const h of B.houseGlow || []) glow(g, h.x, h.y, 20, 'rgba(255,170,70,.9)', 0.16 + Math.sin(time * 3 + h.ph) * 0.04 + Math.sin(time * 11 + h.ph) * 0.02);
    for (const f of B.fires || []) drawFireFx(g, f, time);
    for (const L of goalLights(B)) {
      if (L.k === 'torch') torchFlame(g, L.x, L.y, L.ph, time);
      else if (L.k === 'dim') glow(g, L.x, L.y, 14, 'rgba(200,160,70,.8)', 0.18 + Math.sin(time * 2 + L.x) * 0.04);
      else glow(g, L.x, L.y, 26, 'rgba(255,190,90,.9)', 0.22);
    }
    for (const e of B.enemies) if (e.k === 'voldemort' && e.shielded) glow(g, e.x, e.y - 26, 44, 'rgba(90,255,120,.6)', 0.16 + Math.sin(time * 5) * 0.05);
    for (const b of B.bolts) {
      const p = b.t / b.dur, x = b.x + (b.tx - b.x) * p, y = b.y + (b.ty - b.y) * p;
      const px = b.x + (b.tx - b.x) * Math.max(0, p - 0.12), py = b.y + (b.ty - b.y) * Math.max(0, p - 0.12);
      g.strokeStyle = `rgba(${b.color},.8)`; g.lineWidth = 3; line(g, px, py, x, y);
      glow(g, x, y, 12, `rgba(${b.color},.9)`, 1);
    }
    for (const f of B.fx) if (f.type === 'pillar') {
      const a = f.t / f.max, w = 22 * (0.5 + a * 0.5);
      const gr = g.createLinearGradient(0, f.y - 120, 0, f.y);
      gr.addColorStop(0, 'rgba(255,220,120,0)'); gr.addColorStop(1, `rgba(255,220,120,${(a * 0.7).toFixed(3)})`);
      g.fillStyle = gr; g.fillRect(f.x - w / 2, f.y - 120, w, 120);
    }
    g.restore();
  }

  /* ================= Banner ================= */
  function drawBanner(g, B) {
    const b = B.banner; if (!b) return;
    const life = 1 - b.t / b.max;
    const inT = clamp01(life / 0.15), outT = clamp01(b.t / 0.4);
    const k = easeOut(inT) * outT;
    g.save(); g.globalAlpha = k;
    g.translate(CW / 2, CH * 0.32); const sc = 0.7 + 0.3 * easeOut(inT); g.scale(sc, sc);
    const w = 420, h = 64;
    g.fillStyle = b.boss ? 'rgba(70,8,16,.92)' : 'rgba(40,28,14,.92)';
    g.beginPath(); g.moveTo(-w / 2 - 30, -h / 2 + 8); g.lineTo(-w / 2, -h / 2); g.lineTo(w / 2, -h / 2); g.lineTo(w / 2 + 30, -h / 2 + 8);
    g.lineTo(w / 2 + 14, 0); g.lineTo(w / 2 + 30, h / 2 - 8); g.lineTo(w / 2, h / 2); g.lineTo(-w / 2, h / 2); g.lineTo(-w / 2 - 30, h / 2 - 8); g.lineTo(-w / 2 - 14, 0); g.closePath(); g.fill();
    g.strokeStyle = b.boss ? '#ff6a6a' : '#e8c46a'; g.lineWidth = 2; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 30px Georgia'; g.fillStyle = b.boss ? '#ffd0d0' : '#f3d98a';
    g.shadowColor = b.boss ? '#f33' : '#fc6'; g.shadowBlur = 12;
    g.fillText(b.text, 0, b.sub ? -8 : 0);
    g.shadowBlur = 0;
    if (b.sub) { g.font = 'italic 15px Georgia'; g.fillStyle = '#efe4cf'; g.fillText(b.sub, 0, 18); }
    const shine = -w / 2 + ((life * 2.2) % 1) * w;
    g.globalCompositeOperation = 'lighter';
    const gr = g.createLinearGradient(shine - 40, 0, shine + 40, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,240,200,.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(-w / 2, -h / 2, w, h);
    g.restore();
  }

  // Rotating runic range circle
  function drawRange(g, x, y, r, time, ok) {
    g.save();
    g.fillStyle = ok ? 'rgba(255,240,200,.05)' : 'rgba(255,60,60,.06)';
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.strokeStyle = ok ? 'rgba(255,225,150,.6)' : 'rgba(255,90,90,.6)'; g.lineWidth = 1.5;
    g.setLineDash([10, 7]); g.lineDashOffset = -time * 20;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); g.setLineDash([]);
    g.fillStyle = ok ? 'rgba(255,225,150,.75)' : 'rgba(255,90,90,.75)';
    for (let i = 0; i < 6; i++) { const a = time * 0.5 + i * TAU / 6; star(g, x + Math.cos(a) * r, y + Math.sin(a) * r, 3, a); }
    g.restore();
  }

  /* ================= Card portraits ================= */
  const portraits = {};
  function portrait(k, size) {
    if (A3 && A3.has(k)) return A3.portrait(k, size);
    size = size || 64;
    const key = k + size;
    if (portraits[key]) return portraits[key];
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const g = c.getContext('2d');
    const bg = g.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    bg.addColorStop(0, '#3a2e20'); bg.addColorStop(1, '#1a140d');
    g.fillStyle = bg; g.fillRect(0, 0, size, size);
    // Logical frame size per figure so tall characters (Hagrid) fit in the card.
    const L = k === 'grop' ? 104 : k === 'hagrid' ? 84 : k === 'flitwick' ? 58 : (k === 'kentaur' || k === 'csikocsor' || k === 'kingsley') ? 72 : 64, sc = size / L;
    g.save(); g.scale(sc, sc);
    drawTower(g, { k, x:L / 2, y:L - 26, lvl:1, def:{ color:'#888' }, aim:-0.5, cast:0.15 }, 0.4, false);
    g.restore();
    portraits[key] = c.toDataURL();
    return portraits[key];
  }

  /* ================= Level-4 abilities: effects ================= */
  const ABFX_COL = { stupor:'#ff5a4a', charm:'#8fd0ff', bird:'#ffe060', rocket:'#ff5aa0', hare:'#e4f0ff', lynx:'#e8f6ff', storm:'#c8a0ff', star:'#ff9040',
    reducto:'#9fd8ff', pink:'#ff8ab0', boulder:'#b8a080', duel:'#ff7a40', needle:'#e8d8b0' };
  // Purchase: a column of light in the ability colour, the sigil rises out of the tower
  function abilityBuyFx(B, t, ab, r) {
    B.fx.push({ type:'pillar', x:t.x, y:t.y + 8, t:0.9, max:0.9 });
    B.fx.push({ type:'sigilRise', x:t.x, y:t.y - 10, glyph:ab.glyph, col:ab.col || '#e8c46a', r, t:1.3, max:1.3 });
    B.fx.push({ type:'ring', x:t.x, y:t.y + 6, r:6, r2:46, color:ab.col || '#ffe9a0', t:0.6, max:0.6, w:3, glow:true });
    for (let i = 0; i < 18; i++) addP(B, { x:t.x + rand(-14, 14), y:t.y + rand(-6, 10), vx:rand(-10, 10), vy:-rand(50, 110), g:0, drag:0.6, life:1.1, max:1.1, size:2.4, color:pickOne([ab.col || '#ffd97a', '#fff1c0']), kind:'star' });
    t.sq = 0.2;
  }
  // Every ability cast: a flare of its colour around the master
  function abilityCastFx(B, t, ab) {
    const c = ab.col || '#ffe9a0';
    B.fx.push({ type:'ring', x:t.x, y:t.y + 4, r:4, r2:30, color:c, t:0.35, max:0.35, w:2.5, glow:true });
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; addP(B, { x:t.x + Math.cos(a) * 10, y:t.y - 10 + Math.sin(a) * 6, vx:Math.cos(a) * 30, vy:-rand(30, 60), g:0, drag:1.5, life:0.6, max:0.6, size:2, color:c, kind:'mote' }); }
    t.sq = 0.2;
  }
  // Nova-type abilities around the ally
  function abNova(B, t, look, R, hit) {
    if (A3 && A3.abNova(B, t, look, R, hit)) return;
    const x = t.x, y = t.y;
    B.fx.push({ type:'nova', look, x, y, R, t:look === 'tree' ? 0.55 : 0.9, max:look === 'tree' ? 0.55 : 0.9, ang:t.aim || 0, rot:Math.random() * TAU });
    if (look === 'scream') {
      for (let i = 0; i < 3; i++) B.fx.push({ type:'ring', x:x + 12, y, r:8 + i * 12, r2:R + i * 10, color:'#c8e060', t:0.5 + i * 0.15, max:0.5 + i * 0.15, w:3, glow:true });
      for (let i = 0; i < 14; i++) addP(B, { x:x + 12, y:y - 10, vx:rand(-90, 90), vy:-rand(40, 120), g:160, drag:1, life:1.1, max:1.1, size:2.4, rot:Math.random() * 3, spin:rand(-6, 6), color:pickOne(['#4c8a2c', '#6aa03a', '#8a6a44']), kind:'leaf' });
      B.shake = Math.max(B.shake || 0, 0.2);
    } else if (look === 'dance') {
      for (const e of hit) for (let i = 0; i < 2; i++) addP(B, { x:e.x + rand(-8, 8), y:e.y - 20, vx:rand(-15, 15), vy:-rand(20, 40), g:0, drag:0.5, life:1.2, max:1.2, size:4, color:pickOne(['#ffd0f0', '#ffe9a0', '#a8d8ff']), kind:'note' });
    } else if (look === 'tree') {
      smoke(B, x, y + 8, 16, '120,100,70', 7, 14);
      for (let i = 0; i < 5; i++) addDecal(B, { kind:'crack', x, y:y + 10, r:R * (0.45 + Math.random() * 0.35), rot:Math.random() * TAU, t:2 });
      B.fx.push({ type:'ring', x, y:y + 8, r:10, r2:R, color:'rgba(200,170,120,.85)', t:0.45, max:0.45, w:5 });
      for (let i = 0; i < 18; i++) { const a = Math.random() * TAU; addP(B, { x:x + Math.cos(a) * R * 0.7, y:y + Math.sin(a) * R * 0.5, vx:Math.cos(a) * 60, vy:-rand(20, 60), g:60, drag:1.5, life:1.4, max:1.4, size:2.4, rot:Math.random() * 3, spin:rand(-6, 6), color:pickOne(['#3a5a2a', '#4c7a2c', '#6a8a3a']), kind:'leaf' }); }
      B.shake = Math.max(B.shake || 0, 0.25);
    } else if (look === 'bigpatronus') {
      B.fx.push({ type:'ring', x, y:y + 4, r:10, r2:R, color:'#e8f6ff', t:0.8, max:0.8, w:7, glow:true });
      for (let i = 0; i < 40; i++) { const a = Math.random() * TAU, v = R * (1 + Math.random()); addP(B, { x, y, vx:Math.cos(a) * v, vy:Math.sin(a) * v * 0.7, g:0, drag:2.5, life:0.9, max:0.9, size:2.6, color:'#dff4ff', kind:'mote' }); }
      for (const e of hit) B.spirits.push({ x:x - 13, y, tx:e.x, ty:e.y, t:0.5, max:0.5, goat:true });
      if (B.spirits.length > 30) B.spirits.splice(0, B.spirits.length - 30);
    } else if (look === 'roar') {
      for (let i = 0; i < 2; i++) B.fx.push({ type:'ring', x, y:y - 10, r:10 + i * 8, r2:R, color:'#ffd760', t:0.55 + i * 0.12, max:0.55 + i * 0.12, w:4 - i, glow:true });
      for (const e of hit) addP(B, { x:e.x, y:e.y - 26, vx:0, vy:-18, g:0, drag:0.5, life:1, max:1, size:5, color:'#fff08a', kind:'qmark' });
      B.shake = Math.max(B.shake || 0, 0.22);
    } else if (look === 'soap') {
      for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, v = R * (0.6 + Math.random() * 0.8); addP(B, { x, y:y - 6, vx:Math.cos(a) * v, vy:Math.sin(a) * v * 0.7 - 10, g:-10, drag:2, life:1.4, max:1.4, size:2 + Math.random() * 4, color:'#cfefff', kind:'bubble' }); }
      B.fx.push({ type:'ring', x, y:y + 6, r:10, r2:R, color:'#bfe8ff', t:0.7, max:0.7, w:6 });
    } else if (look === 'feathers') {
      for (let i = 0; i < 22; i++) { const a = Math.random() * TAU; addP(B, { x:x + Math.cos(a) * 8, y:y - 8, vx:Math.cos(a) * rand(80, 160), vy:Math.sin(a) * rand(40, 80) - 20, g:40, drag:2.2, life:1.5, max:1.5, size:2.2, rot:Math.random() * 3, spin:rand(-6, 6), color:pickOne(['#e8e4dc', '#c8c0b4', '#a8a098']), kind:'leaf' }); }
      for (let i = 0; i < 3; i++) B.fx.push({ type:'ring', x, y:y - 4, r:6, r2:R * (0.6 + i * 0.2), color:'rgba(230,230,240,.8)', t:0.4 + i * 0.1, max:0.4 + i * 0.1, w:2 });
      B.fx.push({ type:'ring', x, y:y + 9, r:8, r2:R * 0.9, color:'rgba(190,170,130,.8)', t:0.5, max:0.5, w:6 });
      smoke(B, x, y + 8, 10, '150,135,110', 6, 22);
    }
  }
  function drawNova(g, f, a) {
    const p = 1 - a, x = f.x, y = f.y;
    g.save();
    if (f.look === 'scream') { // a fully grown mandrake bursts out of its pot, screaming
      const up = Math.min(1, p * 5), sc = 1.8;
      g.save(); g.globalAlpha = Math.min(1, a * 3); // the clay pot it climbs out of
      g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, x + 15, y + 10, 9, 2.6);
      g.fillStyle = '#9a4a2a'; poly(g, [[x + 8, y - 4], [x + 22, y - 4], [x + 20, y + 9], [x + 10, y + 9]]);
      g.fillStyle = '#b8603a'; g.fillRect(x + 7, y - 6, 16, 3);
      g.fillStyle = 'rgba(0,0,0,.25)'; poly(g, [[x + 17, y - 3], [x + 22, y - 3], [x + 20, y + 9], [x + 17, y + 9]]);
      g.fillStyle = '#3a2416'; ellipse(g, x + 15, y - 5, 7, 1.4);
      g.globalCompositeOperation = 'lighter'; g.strokeStyle = 'rgba(214,240,120,' + (0.8 * a).toFixed(3) + ')'; g.lineWidth = 2; g.lineJoin = 'round';
      for (let i = 0; i < 3; i++) { // jagged scream arcs leaving the open mouth
        const r = 10 + ((p * 2.4 + i / 3) % 1) * f.R * 0.6, cx = x + 15, cy = y - 24;
        g.beginPath(); for (let j = 0; j <= 10; j++) { const an = -0.9 + j * 0.18, rr = r + (j % 2 ? 4 : -2); g.lineTo(cx + Math.cos(an) * rr, cy + Math.sin(an) * rr * 0.7); } g.stroke();
        g.beginPath(); for (let j = 0; j <= 10; j++) { const an = Math.PI + 0.9 - j * 0.18, rr = r + (j % 2 ? 4 : -2); g.lineTo(cx + Math.cos(an) * rr, cy + Math.sin(an) * rr * 0.7); } g.stroke();
      }
      g.restore();
      g.translate(x + 15, y + 9 - up * 18); g.scale(sc, sc);
      g.globalAlpha = Math.min(1, a * 3);
      g.fillStyle = '#8a6a44'; ellipse(g, 0, -6, 5, 6.5);
      g.fillStyle = '#2a1a10'; ellipse(g, 0, -5, 2, 3 + Math.sin(p * 80) * 0.8);
      g.fillStyle = '#1a1008'; circle(g, -2, -9, 0.8); circle(g, 2, -9, 0.8);
      g.strokeStyle = '#8a6a44'; g.lineWidth = 1.6; g.lineCap = 'round'; line(g, -4, -5, -8, -9 + Math.sin(p * 60) * 2); line(g, 4, -5, 8, -9 - Math.sin(p * 60) * 2);
      g.fillStyle = '#4c8a2c'; for (let i = -2; i <= 2; i++) { g.beginPath(); g.ellipse(i * 2.2, -14, 1.6, 5, i * 0.4 + Math.sin(p * 50) * 0.3, 0, TAU); g.fill(); }
    } else if (f.look === 'dance') { // a swirl of pink and gold around the dancers' circle
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = a; g.lineWidth = 2;
      for (let i = 0; i < 12; i++) { const an = f.rot + p * 4 + i * TAU / 12; g.fillStyle = i % 2 ? '#ffd0f0' : '#ffe9a0'; star(g, x + Math.cos(an) * f.R * (0.5 + p * 0.5), y + Math.sin(an) * f.R * 0.5 * (0.5 + p * 0.5), 2.6, an); }
    } else if (f.look === 'tree') { // Grop swings an uprooted tree in a full circle
      const an = f.ang - 2 + p * 4.4, R = f.R * 0.85, ex = x + Math.cos(an) * R, ey = y - 8 + Math.sin(an) * R * 0.55;
      g.globalAlpha = Math.min(1, a * 4); g.lineCap = 'round';
      g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 22;
      g.beginPath(); g.ellipse(x, y - 8, R * 0.9, R * 0.5, 0, an - 1, an); g.stroke(); // motion smear
      g.strokeStyle = '#4a3018'; g.lineWidth = 9; line(g, x, y - 30, ex, ey);
      g.strokeStyle = '#6a4a28'; g.lineWidth = 4; line(g, x, y - 30, ex, ey);
      g.strokeStyle = '#4a3018'; g.lineWidth = 2; line(g, x, y - 30, x - Math.cos(an) * 8, y - 36); line(g, x, y - 30, x - Math.cos(an + 0.6) * 8, y - 24); // roots
      g.fillStyle = '#2f4a22'; circle(g, ex, ey, 15); circle(g, ex - Math.cos(an) * 10, ey - 7, 10);
      g.fillStyle = '#3e6a2a'; circle(g, ex + 4, ey - 5, 9); circle(g, ex - 6, ey + 4, 7);
      g.fillStyle = '#5a8a3a'; circle(g, ex + 6, ey - 8, 4);
    } else if (f.look === 'bigpatronus') { // silver rays
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * 0.8; g.strokeStyle = '#e8f6ff'; g.lineCap = 'round';
      for (let i = 0; i < 14; i++) { const an = f.rot + i * TAU / 14; g.lineWidth = 3 * a + 1; line(g, x + Math.cos(an) * 12, y - 8 + Math.sin(an) * 8, x + Math.cos(an) * f.R * (0.4 + p * 0.6), y - 8 + Math.sin(an) * f.R * 0.6 * (0.4 + p * 0.6)); }
      glow(g, x, y - 10, 60 * a + 20, 'rgba(220,240,255,.9)', a * flashK(0.4));
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, a * 2.5) * 0.45;
      const rise = easeOut(Math.min(1, p * 3));
      drawGoat(g, x - 4, y + 2 - rise * 8, p * 6, 0, 0, FS * (1.2 + rise * 0.6));
    } else if (f.look === 'roar') { // the lion's head on Luna's hat roars
      const sc = 1 + p * 1.4;
      g.globalAlpha = Math.min(1, a * 2); g.translate(x, y - 46 - p * 10); g.scale(sc, sc);
      g.fillStyle = '#c88a2a'; for (let i = 0; i < 12; i++) { const an = i * TAU / 12; ellipse(g, Math.cos(an) * 8, Math.sin(an) * 8, 4, 3, an); }
      g.fillStyle = '#e8b050'; circle(g, 0, 0, 7);
      g.fillStyle = '#3a1a0a'; ellipse(g, 0, 3, 3, 2.6 + Math.sin(p * 40)); g.fillStyle = '#fff'; g.fillRect(-2, 1, 1, 1.4); g.fillRect(1, 1, 1, 1.4);
      g.fillStyle = '#1a1008'; circle(g, -2.6, -2, 0.9); circle(g, 2.6, -2, 0.9);
      g.strokeStyle = 'rgba(255,230,140,' + (0.7 * a).toFixed(3) + ')'; g.lineWidth = 1.2 / sc; g.lineCap = 'round';
      for (let i = 0; i < 3; i++) { const r = 10 + ((p * 3 + i / 3) % 1) * 14; g.beginPath(); g.arc(0, 3, r, 0.35, Math.PI - 0.35); g.stroke(); }
    } else if (f.look === 'soap') { // a ring of foam
      g.globalAlpha = a; g.fillStyle = 'rgba(235,248,255,.85)';
      const R = f.R * (0.3 + p * 0.7);
      for (let i = 0; i < 22; i++) { const an = f.rot + i * TAU / 22; circle(g, x + Math.cos(an) * R, y + 6 + Math.sin(an) * R * 0.5, 3 + (i % 3)); }
    } else if (f.look === 'feathers') { // two great wing sweeps
      g.globalAlpha = a * 0.8; g.fillStyle = 'rgba(230,228,220,.8)';
      for (const sd of [-1, 1]) {
        const an = sd * (0.6 + p * 1.6);
        g.save(); g.translate(x, y - 14); g.rotate(an); g.scale(sd, 1);
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(18, -20, 46, -8); g.lineTo(34, -2); g.lineTo(40, 3); g.lineTo(26, 4); g.lineTo(28, 9); g.closePath(); g.fill();
        g.restore();
      }
    }
    g.restore();
  }
  // Neville's leap: a huge red-gold slash at the target
  function abStrike(B, t, look, e) {
    if (A3 && A3.abStrike(B, t, look, e)) return;
    B.fx.push({ type:'leap', x:t.x, y:t.y, x2:e.x, y2:e.y, t:0.45, max:0.45 });
    if (look === 'snakeslay') B.fx.push({ type:'gsword', x:e.x, y:e.y - 10, dir:e.x >= t.x ? 1 : -1, t:0.5, max:0.5 });
    B.fx.push({ type:'slash', x:e.x, y:e.y - 10, r:26, ang:Math.atan2(e.y - t.y, e.x - t.x), t:0.35, max:0.35, c1:'#fff0d0', c2:'#ff3a30' });
    B.fx.push({ type:'slash', x:e.x, y:e.y - 10, r:18, ang:Math.atan2(e.y - t.y, e.x - t.x) + 2.4, t:0.3, max:0.3, c1:'#ffd060', c2:'#ff8030' });
    sparks(B, e.x, e.y - 10, 26, ['#ff3a30', '#ffd060', '#fff'], 220, 0.5);
    B.shake = Math.max(B.shake || 0, 0.22); B.hitStop = Math.max(B.hitStop || 0, 0.05);
  }
  function abZoneFx(B, look, x, y, rad, t) {
    if (A3 && A3.abZoneFx(B, look, x, y, rad, t)) return;
    if (look === 'snare') { for (let i = 0; i < 10; i++) addP(B, { x:x + rand(-rad, rad) * 0.7, y:y + rand(-rad, rad) * 0.4, vx:0, vy:-rand(10, 30), g:20, drag:1, life:0.8, max:0.8, size:2, rot:Math.random() * 3, spin:rand(-4, 4), color:'#3a6a2a', kind:'leaf' }); smoke(B, x, y + 6, 6, '70,60,40', 5, 8); }
    else if (look === 'swamp') { B.fx.push({ type:'lob', x:t.x, y:t.y - 20, x2:x, y2:y, t:0.4, max:0.4, col:'#6a8a3a' }); smoke(B, x, y + 4, 8, '60,70,40', 6, 6); }
    else if (look === 'arrows') { /* the arrows fall during the zone */ }
  }
  function abSummonFx(B, t, look, pos) {
    if (A3 && A3.abSummonFx(B, t, look, pos)) return;
    const c = look === 'stag' ? '#e8f6ff' : look === 'student' ? '#ffd060' : look === 'dog' ? '#c8a070' : look === 'elf' ? '#ffe680' : '#a6ffb0';
    if (look === 'armor') { // Piertotum locomotor: stone chips and dust where the statues step down
      smoke(B, pos.x, pos.y + 6, 10, '140,135,125', 6, 16);
      for (let i = 0; i < 12; i++) addP(B, { x:pos.x + rand(-10, 10), y:pos.y, vx:rand(-70, 70), vy:-rand(40, 110), g:300, drag:0.5, life:0.7, max:0.7, size:2, rot:Math.random() * 3, spin:rand(-8, 8), color:pickOne(['#8a867c', '#b5b1a6', '#6e6a62']), kind:'leaf' });
      for (let i = 0; i < 3; i++) addDecal(B, { kind:'crack', x:pos.x, y:pos.y + 9, r:14 + Math.random() * 10, rot:Math.random() * TAU, t:1.6 });
      B.fx.push({ type:'ring', x:t.x, y:t.y - 6, r:4, r2:22, color:'#a6ffb0', t:0.4, max:0.4, w:2, glow:true });
    } else if (look === 'elf') { // house-elf apparition: a sharp crack, a purple ring and a puff
      B.fx.push({ type:'ring', x:pos.x, y:pos.y, r:2, r2:20, color:'#c8a0ff', t:0.25, max:0.25, w:3, glow:true });
      smoke(B, pos.x, pos.y - 6, 6, '150,120,190', 4, 18);
    } else if (look === 'stag') { // the guardian stag: a silver pool spreads under it
      B.fx.push({ type:'ring', x:pos.x, y:pos.y + 8, r:6, r2:44, color:'#dff4ff', t:0.7, max:0.7, w:4, glow:true });
      for (let i = 0; i < 16; i++) { const an = Math.random() * TAU; addP(B, { x:pos.x + Math.cos(an) * 20, y:pos.y + 6 + Math.sin(an) * 8, vx:0, vy:-rand(20, 60), g:0, drag:1, life:0.9, max:0.9, size:2, color:'#dff4ff', kind:'mote' }); }
    }
    sparks(B, t.x, t.y - 10, 12, [c, '#fff'], 90, 0.5);
    B.fx.push({ type:'ring', x:pos.x, y:pos.y + 8, r:4, r2:34, color:c, t:0.5, max:0.5, w:2.5, glow:true });
    addDecal(B, { kind:'rune', x:pos.x, y:pos.y + 9, r:22, t:1.2 });
  }
  function summonHit(B, k, e) {
    if (k.look === 'student') { B.fx.push({ type:'flash', x:e.x, y:e.y - 10, t:0.2, max:0.2 }); sparks(B, e.x, e.y - 10, 4, ['#ff4a3a', '#fff'], 70, 0.25); }
    else if (k.look === 'da') { B.fx.push({ type:'flash', x:e.x, y:e.y - 10, t:0.2, max:0.2, color:'rgba(150,200,255,.9)' }); sparks(B, e.x, e.y - 10, 4, ['#9fd0ff', '#fff'], 70, 0.25); }
    else if (k.look === 'dog') { sparks(B, e.x, e.y - 8, 4, ['#fff', '#c01818'], 60, 0.25, 200); }
    else if (k.look === 'elf') { sparks(B, e.x, e.y - 8, 4, ['#dde', '#fff'], 80, 0.2); }
    else if (k.look === 'stag') { addP(B, { x:e.x, y:e.y - 12, vx:0, vy:-15, g:0, drag:1, life:0.4, max:0.4, size:3, color:'#e8f6ff', kind:'star' }); }
    else sparks(B, e.x, e.y - 8, 3, ['#cfd3d8', '#fff'], 70, 0.2);
  }
  function summonGone(B, k) {
    if (A3 && A3.summonGone(B, k)) return;
    if (k.look === 'stag') for (let i = 0; i < 12; i++) addP(B, { x:k.x + rand(-8, 8), y:k.y - rand(0, 20), vx:rand(-15, 15), vy:-rand(10, 40), g:0, drag:1, life:0.8, max:0.8, size:2, color:'#dff4ff', kind:'mote' });
    else if (k.look === 'elf') { smoke(B, k.x, k.y - 6, 6, '160,140,200', 4, 20); sfx('abElfPop', { x:k.x, vol:0.5 }); } // house-elves disapparate
    else if (k.look === 'da') { // back through the Room of Requirement: a silver shimmer
      sparks(B, k.x, k.y - 12, 8, ['#cfe6ff', '#fff', '#ffd760'], 70, 0.5);
      for (let i = 0; i < 5; i++) addP(B, { x:k.x + rand(-6, 6), y:k.y - rand(0, 20), vx:0, vy:-rand(20, 40), g:0, drag:1, life:0.7, max:0.7, size:2, color:'#dff0ff', kind:'mote' });
    }
    else smoke(B, k.x, k.y - 4, 7, k.look === 'armor' ? '120,115,105' : '150,140,130', 4, 14);
  }
  function transfig(B, t, e, fail) {
    const tp = tip(t);
    B.fx.push({ type:'heroBeam', x:tp.x, y:tp.y, x2:e.x, y2:e.y - 10, color:'#a6ffb0', t:0.35, max:0.35 });
    sparks(B, e.x, e.y - 10, 16, ['#a6ffb0', '#fff', '#e8ffe8'], 110, 0.5);
    for (let i = 0; i < 12; i++) { const an = i / 12 * TAU; addP(B, { x:e.x + Math.cos(an) * 16, y:e.y - 8 + Math.sin(an) * 7, vx:-Math.sin(an) * 50, vy:Math.cos(an) * 22 - 25, g:0, drag:1.5, life:0.7, max:0.7, size:2.2, color:i % 2 ? '#a6ffb0' : '#ffffff', kind:'star' }); } // a swirl of the spell
    B.fx.push({ type:'ring', x:e.x, y:e.y + 4, r:20, r2:4, color:'#a6ffb0', t:0.35, max:0.35, w:3, glow:true });
    if (!fail) {
      B.fx.push({ type:'teacup', x:e.x, y:e.y + 6, t:1.8, max:1.8 });
      smoke(B, e.x, e.y - 4, 10, '200,200,210', 5, 18);
    } else petrifyFx(B, e);
  }
  function elfPort(B, from, e) {
    for (const p of [from, e]) {
      B.fx.push({ type:'ring', x:p.x, y:p.y, r:2, r2:24, color:'#c8a0ff', t:0.3, max:0.3, w:2.5, glow:true });
      smoke(B, p.x, p.y - 8, 6, '120,90,160', 4, 16);
      sparks(B, p.x, p.y - 8, 8, ['#c8a0ff', '#fff'], 90, 0.3);
    }
    B.fx.push({ type:'elfGrab', x:e.x, y:e.y, t:0.6, max:0.6 });
  }
  function runnerHit(B, u, e) {
    if (u.look === 'stag' || u.look === 'goats') sparks(B, e.x, e.y - 10, 6, ['#e8f6ff', '#fff'], 100, 0.35);
    else { sparks(B, e.x, e.y - 10, 7, ['#ff8030', '#ffd060', '#fff'], 120, 0.4); if (u.look === 'dragon') addDecal(B, { kind:'scorch', x:e.x, y:e.y + 6, r:14, t:5 }); }
  }
  function petrifyFx(B, e) { sparks(B, e.x, e.y - 10, 8, ['#c8c4b8', '#fff'], 70, 0.4); smoke(B, e.x, e.y - 6, 4, '160,155,145', 4, 8); }
  function willow(B, t, e) {
    const side = e.x < t.x ? 1 : -1;
    B.fx.push({ type:'willow', x:e.x + side * 26, y:e.y + 10, x2:e.x, y2:e.y - 8, side, t:0.5, max:0.5 });
    sparks(B, e.x, e.y - 8, 8, ['#c8a070', '#fff'], 120, 0.3); smoke(B, e.x, e.y + 6, 4, '110,90,60', 4, 8);
  }
  function cracks(B, t, R) {
    for (let i = 0; i < 6; i++) addDecal(B, { kind:'crack', x:t.x, y:t.y + 10, r:R * (0.5 + Math.random() * 0.4), rot:Math.random() * TAU, t:2.2 });
  }
  // A boss walks in: spotlight, its name, a shockwave and dust
  function bossIntro(B, e) {
    // row: intros that overlap in time (Nagini + Voldemort, giant + Dolohov) stack their name labels instead of overprinting
    const row = B.fx.filter(f => f.type === 'bossIntro' && f.t > 0).length;
    B.fx.push({ type:'bossIntro', e, name:e.def.name, boss:!!e.def.boss, t:e.def.boss ? 2.4 : 1.6, max:e.def.boss ? 2.4 : 1.6, row });
    B.fx.push({ type:'ring', x:e.x, y:e.y + 8, r:10, r2:e.def.boss ? 140 : 90, color:e.def.boss ? 'rgba(255,90,80,.9)' : 'rgba(255,220,160,.8)', t:0.8, max:0.8, w:4, glow:FX.flash });
    smoke(B, e.x, e.y, e.def.boss ? 20 : 10, '20,15,20', 8, 30);
    B.shake = Math.max(B.shake || 0, e.def.boss ? 0.45 : 0.25);
  }

  // Runners: the stag, the firework dragon, Sirius's flying motorbike, Aberforth's goats rushing back along the road
  // A charging Patronus stag (the ultimate and the stag abilities): a light streak on the road, a bow wave of
  // silver ahead, silver mist rolling off behind and sparkles where the hooves strike (v2.0 C)
  function stagCharge(g, B, u, fc, a, time) {
    const big = u.owner && u.owner === B.champ ? 1.25 : 1;
    g.save(); g.globalCompositeOperation = 'lighter';
    g.globalAlpha = a * 0.5; g.drawImage(glowSprite('rgba(180,220,255,.8)'), u.x - fc * 40 - 50 * big, u.y - 2, 100 * big, 16);
    g.globalAlpha = a * (0.45 + 0.15 * Math.sin(time * 20)); g.strokeStyle = '#e8f6ff'; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(u.x + fc * 16 * big, u.y - 12, 9 * big, 22 * big, 0, fc > 0 ? -1.2 : Math.PI - 1.2, fc > 0 ? 1.2 : Math.PI + 1.2); g.stroke();
    g.globalAlpha = a * 0.6; g.beginPath(); g.ellipse(u.x + fc * 10 * big, u.y - 12, 7 * big, 17 * big, 0, fc > 0 ? -1 : Math.PI - 1, fc > 0 ? 1 : Math.PI + 1); g.stroke();
    g.restore();
    if (Math.random() < (Q === 0 ? 0.2 : Q === 1 ? 0.4 : 0.6)) addP(B, { x:u.x - fc * 22 + rand(-6, 6), y:u.y - rand(2, 22), vx:-fc * rand(10, 30), vy:-rand(2, 10), g:0, drag:1.2, life:0.9, max:0.9, size:rand(8, 12) * big, color:'rgba(215,235,255,.75)', kind:'mist' });
    if (Math.random() < 0.25) addP(B, { x:u.x + rand(-8, 8), y:u.y + 4, vx:rand(-20, 20), vy:-rand(20, 50), g:60, drag:1, life:0.45, max:0.45, size:1.8, color:pickOne(['#ffffff', '#cfe8ff']), kind:'star' });
  }
  // The Patronus (spell E, the patronus tower) racing to its target: a light streak and silver mist behind it
  function spiritTrail(g, B, x, y, dir, k) {
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.45 * k;
    g.drawImage(glowSprite('rgba(180,220,255,.8)'), x - dir * 30 - 40, y + 2, 80, 14);
    g.restore();
    if (Math.random() < (Q === 0 ? 0.2 : 0.5)) addP(B, { x:x - dir * 16 + rand(-5, 5), y:y - rand(0, 18), vx:-dir * rand(8, 24), vy:-rand(2, 10), g:0, drag:1.2, life:0.8, max:0.8, size:rand(7, 11), color:'rgba(215,235,255,.75)', kind:'mist' });
  }
  function drawRunners(g, B, time) {
    for (const u of B.runners) {
      if (u.px != null && Math.abs(u.x - u.px) > 0.01) u.fc = u.x > u.px ? 1 : -1;
      u.px = u.x;
      const fc = u.fc || -1, fadeIn = Math.min(1, u.t / 0.15), fadeOut = Math.min(1, (u.d - u.dEnd) / 40);
      const a = Math.max(0, Math.min(fadeIn, fadeOut));
      if (A3 && A3.hasRunner(u.look)) { g.save(); g.globalAlpha = a; A3.drawRunner(g, B, u, fc, a, time); g.restore(); continue; }
      g.save(); g.globalAlpha = a;
      if (u.look === 'stag') {
        stagCharge(g, B, u, fc, a, time);
        glow(g, u.x, u.y - 14, 40, 'rgba(160,210,255,.6)', 0.45);
        for (let k = 2; k >= 0; k--) { // after-images trailing behind the gallop
          g.save(); g.globalAlpha = a * (k ? 0.25 / k : 1); g.translate(u.x - fc * k * 16, u.y + 6); g.scale(fc, 1);
          drawStag(g, 0, 0, time * 1.4 - k * 0.05, k ? 0 : 0.15, true, FS * 1.8); g.restore();
        }
      } else if (u.look === 'goats') {
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * 0.45; g.drawImage(glowSprite('rgba(180,220,255,.8)'), u.x - fc * 34 - 44, u.y, 88, 14); g.restore();
        if (Math.random() < (Q === 0 ? 0.2 : 0.5)) addP(B, { x:u.x - fc * 30 + rand(-6, 6), y:u.y + rand(-4, 10), vx:-fc * rand(8, 24), vy:-rand(2, 10), g:0, drag:1.2, life:0.8, max:0.8, size:rand(7, 11), color:'rgba(215,235,255,.7)', kind:'mist' });
        glow(g, u.x, u.y - 10, 40, 'rgba(160,210,255,.55)', 0.45);
        for (let i = 0; i < 3; i++) { g.save(); g.translate(u.x - fc * i * 14, u.y + 6 + (i - 1) * 7); g.scale(fc, 1); drawGoat(g, 0, 0, time * 1.3 + i, 0.1, 1, FS * 1.25); g.restore(); }
      } else if (u.look === 'dragon') {
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 8; i++) glow(g, u.x - fc * (8 + i * 7), u.y - 22 + Math.sin(time * 9 + i) * 3, 9 - i * 0.6, i % 2 ? 'rgba(120,255,120,.9)' : 'rgba(255,215,80,.9)', 0.9 - i * 0.08);
        g.translate(u.x, u.y - 22); g.scale(fc * 2.2, 2.2);
        const flap = Math.sin(time * 14) * 0.9;
        g.fillStyle = 'rgba(140,255,120,.6)';
        for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(-4, 0); g.lineTo(-14, sd * (12 + flap * 6)); g.lineTo(-2, sd * 5); g.lineTo(4, sd * (10 + flap * 4)); g.closePath(); g.fill(); }
        g.fillStyle = 'rgba(255,220,90,.95)'; ellipse(g, 2, 0, 7, 3.6);
        g.beginPath(); g.moveTo(7, -2.5); g.lineTo(13, -3.5 - Math.abs(flap)); g.lineTo(11, 0); g.lineTo(13, 3.5 + Math.abs(flap)); g.lineTo(7, 2.5); g.closePath(); g.fill();
        glow(g, 17, 0, 12, 'rgba(255,140,40,.95)', 0.9);
        g.fillStyle = '#fff'; circle(g, 6, -1.4, 0.8);
      } else if (u.look === 'bike') { // Hagrid on Sirius's flying motorbike, dragon fire from the exhaust
        g.translate(u.x, u.y - 16 + Math.sin(time * 6) * 1.5); g.scale(fc * FS, FS);
        g.save(); g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 4; i++) glow(g, -14 - i * 7, 2 + Math.sin(time * 20 + i) * 1.5, 8 - i, 'rgba(255,140,40,.95)', 0.9 - i * 0.15);
        g.restore();
        g.fillStyle = '#1a1a1e'; circle(g, -8, 4, 4); circle(g, 9, 4, 4);
        g.fillStyle = '#888'; circle(g, -8, 4, 1.4); circle(g, 9, 4, 1.4);
        g.fillStyle = '#3a3a44'; poly(g, [[-10, 0], [8, -2], [12, 2], [-6, 3]]);
        g.fillStyle = '#9a9aa8'; g.fillRect(-12, 1, 6, 2);
        g.strokeStyle = '#aaa'; g.lineWidth = 1; line(g, 8, -2, 11, -8);
        g.save(); g.translate(-1, -2); g.scale(1.2, 1.2);
        wizard(g, { s:1, robe:'#5a3d22', skin:'#e2b48c', hair:'#1b1410', hairStyle:'wild', beard:'#1b1410', ph:0 }, 0.1, 0, time, true);
        g.restore();
        g.fillStyle = '#e2b48c'; circle(g, 10, -8, 1.6); // hand on the handlebar
      }
      g.restore();
      if (Math.random() < 0.6) {
        if (u.look === 'stag' || u.look === 'goats') addP(B, { x:u.x + rand(-10, 10), y:u.y - rand(0, 20), vx:rand(-10, 10), vy:-rand(5, 20), g:0, drag:1, life:0.6, max:0.6, size:2, color:'#dff4ff', kind:'mote' });
        else addP(B, { x:u.x - fc * 20 + rand(-6, 6), y:u.y - rand(10, 24), vx:-fc * rand(10, 40), vy:rand(-10, 10), g:0, drag:1, life:0.5, max:0.5, size:2, color:pickOne(['#ff9a30', '#ffd060', '#80ff80']), kind:'mote' });
      }
    }
  }
  // Zones on the road: Devil's Snare, the portable swamp, a cloud of arrows
  function drawZones(g, B, time) {
    for (const z of B.zones) {
      if (A3 && A3.drawZone(g, B, z, time)) continue;
      const life = z.t / z.max, grow = Math.min(1, (1 - life) * 6), fade = Math.min(1, life * 4), r = z.rad * grow;
      g.save(); g.globalAlpha = fade;
      if (z.look === 'snare') {
        g.fillStyle = 'rgba(30,50,20,.55)'; ellipse(g, z.x, z.y + 8, r, r * 0.45);
        g.strokeStyle = '#1f3a17'; g.lineCap = 'round';
        for (let i = 0; i < 9; i++) {
          const a = i * 0.7 + (z.rot || 0), bx = z.x + Math.cos(a) * r * 0.7, by = z.y + 8 + Math.sin(a) * r * 0.32, h = (14 + (i % 3) * 6) * grow;
          g.lineWidth = 2.6; g.beginPath(); g.moveTo(bx, by);
          g.bezierCurveTo(bx + Math.sin(time * 3 + i) * 6, by - h * 0.5, bx - Math.cos(time * 2 + i) * 7, by - h * 0.8, bx + Math.sin(time * 4 + i * 2) * 5, by - h); g.stroke();
          g.strokeStyle = '#4c7a2c'; g.lineWidth = 1; g.stroke(); g.strokeStyle = '#1f3a17';
        }
      } else if (z.look === 'swamp') {
        g.fillStyle = 'rgba(50,60,30,.75)'; ellipse(g, z.x, z.y + 8, r, r * 0.45);
        g.fillStyle = 'rgba(90,110,50,.6)'; ellipse(g, z.x - r * 0.2, z.y + 6, r * 0.6, r * 0.25);
        g.strokeStyle = 'rgba(160,190,110,.5)'; g.lineWidth = 1;
        for (let i = 0; i < 5; i++) { const p = ((time * 0.8 + i * 0.37) % 1), bx = z.x + Math.cos(i * 2.3) * r * 0.6, by = z.y + 8 + Math.sin(i * 2.3) * r * 0.25; g.beginPath(); g.arc(bx, by, 1 + p * 4, 0, TAU); g.globalAlpha = fade * (1 - p); g.stroke(); }
        g.globalAlpha = fade; g.strokeStyle = '#4a6a2a'; g.lineWidth = 1.2;
        for (let i = 0; i < 6; i++) { const bx = z.x + Math.cos(i * 1.1 + 0.4) * r * 0.85, by = z.y + 8 + Math.sin(i * 1.1 + 0.4) * r * 0.38; line(g, bx, by, bx + Math.sin(time * 2 + i) * 1.5, by - 8 * grow); }
      } else if (z.look === 'flames') { // Incendio: a burning patch of ground
        g.fillStyle = 'rgba(40,16,6,.5)'; ellipse(g, z.x, z.y + 8, r, r * 0.45);
        g.globalCompositeOperation = 'lighter';
        glow(g, z.x, z.y + 2, r * 1.1, 'rgba(255,110,30,.8)', 0.45 + Math.sin(time * 9) * 0.08);
        for (let i = 0; i < 9; i++) {
          const a = i * 2.4 + (z.rot || 0), rr = r * (0.15 + ((i * 0.31) % 0.75)), fx = z.x + Math.cos(a) * rr, fy = z.y + 8 + Math.sin(a) * rr * 0.42;
          const h = (9 + (i % 3) * 4) * grow * (0.8 + 0.2 * Math.sin(time * 14 + i * 1.7));
          g.fillStyle = i % 2 ? 'rgba(255,150,40,.85)' : 'rgba(255,90,20,.8)';
          g.beginPath(); g.moveTo(fx - 3.5, fy); g.quadraticCurveTo(fx - 2, fy - h * 0.6, fx + Math.sin(time * 11 + i) * 2, fy - h); g.quadraticCurveTo(fx + 2, fy - h * 0.6, fx + 3.5, fy); g.closePath(); g.fill();
        }
        g.globalCompositeOperation = 'source-over';
      } else if (z.look === 'arrows') {
        g.fillStyle = 'rgba(0,0,0,.18)'; ellipse(g, z.x, z.y + 8, z.rad, z.rad * 0.42);
        g.strokeStyle = '#8a6a40'; g.lineWidth = 1.1;
        const n = Math.floor((1 - life) * 26);
        for (let i = 0; i < n; i++) { // arrows already stuck in the ground
          const a = i * 2.39, rr = z.rad * (0.2 + ((i * 0.37) % 0.8)), ax = z.x + Math.cos(a) * rr, ay = z.y + 8 + Math.sin(a) * rr * 0.42;
          line(g, ax, ay, ax - 3, ay - 9); g.fillStyle = '#ddd'; g.fillRect(ax - 4, ay - 10, 2, 1.5);
        }
        g.strokeStyle = 'rgba(240,230,210,.8)';
        for (let i = 0; i < 7; i++) { // arrows still falling
          const p = (time * 3 + i * 0.37) % 1, a = i * 1.7 + Math.floor(time * 3 + i * 0.37), rr = z.rad * ((i * 0.29) % 0.9), ax = z.x + Math.cos(a) * rr, ay = z.y + 8 + Math.sin(a) * rr * 0.42;
          line(g, ax - 18 * (1 - p) - 4, ay - 60 * (1 - p) - 12, ax - 18 * (1 - p), ay - 60 * (1 - p));
        }
      }
      g.restore();
    }
  }
  // Ability projectiles with their own look
  function drawLookShot(g, s, time) {
    const L = s.look;
    if (L === 'stupor' || L === 'charm' || L === 'duel' || L === 'rocket') return false; // drawn as the ally's normal shot
    const ang = s.arc ? 0 : Math.atan2(s.vy || 0, s.vx || 1);
    g.save();
    if (L === 'bird') { // an enchanted canary (Avis – Oppugno)
      const wob = Math.sin(time * 14 + (s.wob || 0)) * 3;
      g.translate(s.x, s.y + wob); g.rotate(ang);
      const flap = Math.sin(time * 30 + (s.wob || 0));
      g.fillStyle = '#ffe060'; ellipse(g, 0, 0, 4, 2.4); circle(g, 3.5, -0.8, 2);
      g.fillStyle = '#f0c030'; poly(g, [[-1, 0], [-4, -5 * flap - 1], [2, -1]]);
      g.fillStyle = '#e08020'; poly(g, [[5.3, -1.2], [7.5, -0.6], [5.3, 0]]);
      g.fillStyle = '#111'; circle(g, 4, -1.4, 0.5);
      g.fillStyle = '#e8c040'; poly(g, [[-4, 0], [-7, -1.5], [-7, 1.5]]);
    } else if (L === 'hare' || L === 'lynx') {
      g.globalCompositeOperation = 'lighter';
      glow(g, s.x, s.y - 3, 16, 'rgba(200,230,255,.8)', 0.85);
      const dir = s.vx != null ? (s.vx >= 0 ? 1 : -1) : (s.tx >= s.sx ? 1 : -1);
      const hop = Math.abs(Math.sin(time * (L === 'hare' ? 13 : 10) + (s.wob || 0))) * (L === 'hare' ? 7 : 4);
      if (s.trail) for (let i = 0; i < s.trail.length; i += 3) { const tp = s.trail[i]; glow(g, tp.x, tp.y - 4, 5, 'rgba(210,235,255,.8)', 0.25 + 0.06 * i); }
      g.translate(s.x, s.y - hop); g.scale(dir, 1);
      g.fillStyle = 'rgba(225,240,255,.92)';
      if (L === 'hare') { ellipse(g, 0, -3, 5, 3.2); circle(g, 4, -6, 2.4); ellipse(g, 3.4, -11, 0.9, 3.2, -0.3); ellipse(g, 5.2, -11, 0.9, 3.2, 0.2); }
      else { // lynx: long legs, short tail, tufted ears
        const st = Math.sin(time * 22);
        ellipse(g, 0, -5, 7, 3.4); circle(g, 7, -7, 3);
        poly(g, [[5.5, -9.5], [6, -13.5], [7.5, -10]]); poly(g, [[8, -10], [9.2, -13.8], [9.6, -9.6]]);
        g.strokeStyle = 'rgba(225,240,255,.92)'; g.lineWidth = 1.6; g.lineCap = 'round';
        line(g, -4, -3, -6 + st * 3, 1); line(g, 4, -3, 6 - st * 3, 1); line(g, -6, -6, -9, -8);
      }
    } else if (L === 'storm') { // a purple bolt straight down from the clouds
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = 'rgba(190,140,255,.9)'; g.lineWidth = 3; g.beginPath(); g.moveTo(s.x + rand(-6, 6), -20);
      for (let i = 1; i <= 6; i++) g.lineTo(s.x + rand(-7, 7), -20 + (s.y + 20) * i / 6);
      g.stroke(); g.strokeStyle = '#f4e8ff'; g.lineWidth = 1; g.stroke();
      glow(g, s.x, s.y, 16, 'rgba(176,128,255,.95)', flashK(0.55));
    } else if (L === 'star') { // a falling star with a fiery tail
      g.globalCompositeOperation = 'lighter';
      const tx = -Math.cos(ang), ty = -Math.sin(ang);
      for (let i = 0; i < 9; i++) glow(g, s.x + tx * i * 6, s.y + ty * i * 6, 11 - i, i < 3 ? 'rgba(255,240,200,.95)' : 'rgba(255,120,40,.9)', 1 - i * 0.1);
      g.fillStyle = '#fff'; star(g, s.x, s.y, 5, time * 8);
    } else if (L === 'reducto') {
      g.globalCompositeOperation = 'lighter';
      glow(g, s.x, s.y, 18, 'rgba(150,210,255,.95)', 1);
      g.strokeStyle = 'rgba(220,240,255,.9)'; g.lineWidth = 1.2;
      for (let i = 0; i < 2; i++) { g.beginPath(); g.ellipse(s.x, s.y, 7, 3, time * 9 + i * 1.6, 0, TAU); g.stroke(); }
      g.fillStyle = '#fff'; circle(g, s.x, s.y, 3);
    } else if (L === 'pink') { // the pink umbrella's curse: a spiralling pink spark
      g.globalCompositeOperation = 'lighter';
      glow(g, s.x, s.y, 12, 'rgba(255,130,180,.95)', 1);
      g.fillStyle = '#ffd0e0';
      for (let i = 0; i < 4; i++) { const a = time * 14 + i * Math.PI / 2; circle(g, s.x + Math.cos(a) * 5, s.y + Math.sin(a) * 5, 1.3); }
    } else if (L === 'boulder') {
      g.fillStyle = 'rgba(0,0,0,.25)'; ellipse(g, s.tx + (s.x - s.tx) * 0.2, s.ty + 8, 9, 3);
      g.translate(s.x, s.y); g.rotate(time * 7);
      g.fillStyle = '#7a7268'; poly(g, [[-8, 4], [-6, -6], [1, -9], [8, -4], [7, 6], [-1, 8]]);
      g.fillStyle = '#5a544c'; poly(g, [[-8, 4], [7, 6], [-1, 8]]); g.fillStyle = 'rgba(0,0,0,.18)'; poly(g, [[8, -4], [7, 6], [2, 2]]);
      g.fillStyle = '#9a9286'; poly(g, [[-5, -4], [1, -7], [5, -3], [-1, -1]]);
      g.fillStyle = '#4a6a2a'; circle(g, -4, 3, 1.4); // a clump of moss
      g.strokeStyle = '#4a443c'; g.lineWidth = 0.8; line(g, -2, 0, 3, 4);
    } else if (L === 'needle') {
      g.translate(s.x, s.y); g.rotate(ang);
      g.strokeStyle = '#d8dce4'; g.lineWidth = 1.1; line(g, -6, 0, 5, 0);
      g.strokeStyle = 'rgba(160,80,180,.8)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-6, 0); g.quadraticCurveTo(-11, Math.sin(time * 20) * 3, -16, 0); g.stroke();
    } else { g.restore(); return false; }
    g.restore();
    return true;
  }
  function lookImpact(B, s) {
    const L = s.look, x = s.x, y = s.y;
    if (L === 'bird') { for (let i = 0; i < 4; i++) addP(B, { x, y, vx:rand(-50, 50), vy:-rand(20, 60), g:60, drag:2, life:0.8, max:0.8, size:1.8, rot:Math.random() * 3, spin:rand(-6, 6), color:'#ffe060', kind:'leaf' }); sparks(B, x, y, 4, ['#fff', '#ffe060'], 70, 0.2); }
    else if (L === 'hare' || L === 'lynx') { sparks(B, x, y, 8, ['#e8f6ff', '#fff'], 100, 0.35); addP(B, { x, y:y - 6, vx:0, vy:-20, g:0, drag:1, life:0.5, max:0.5, size:4, color:'#e8f6ff', kind:'star' }); }
    else if (L === 'storm') { B.fx.push({ type:'ring', x, y:y + 6, r:4, r2:26, color:'#c8a0ff', t:0.3, max:0.3, w:3, glow:true }); sparks(B, x, y, 12, ['#c8a0ff', '#fff'], 140, 0.35); addDecal(B, { kind:'scorch', x, y:y + 8, r:10, t:3 }); }
    else if (L === 'star') { B.fx.push({ type:'ring', x, y:y + 4, r:6, r2:34, color:'#ff9040', t:0.4, max:0.4, w:4, glow:true }); sparks(B, x, y, 22, ['#ff7040', '#ffd060', '#fff'], 180, 0.6, 120); smoke(B, x, y, 5, '60,40,30', 6, 16); addDecal(B, { kind:'scorch', x, y:y + 8, r:16, t:5 }); B.shake = Math.max(B.shake || 0, 0.1); }
    else if (L === 'reducto') { B.fx.push({ type:'ring', x, y, r:6, r2:s.splash || 50, color:'#9fd8ff', t:0.4, max:0.4, w:5, glow:true }); sparks(B, x, y, 22, ['#9fd8ff', '#fff', '#8a8478'], 200, 0.5, 200); smoke(B, x, y + 4, 8, '120,115,105', 6, 14); B.shake = Math.max(B.shake || 0, 0.15); }
    else if (L === 'pink') { sparks(B, x, y, 14, ['#ff8ab0', '#ffd0e0', '#fff'], 110, 0.5); B.fx.push({ type:'text', x, y:y - 22, text:'Röf!', color:'#ff9ac0', t:0.9, max:0.9, size:13 }); }
    else if (L === 'boulder') { B.fx.push({ type:'ring', x, y:y + 8, r:6, r2:s.splash || 50, color:'#c8a070', t:0.4, max:0.4, w:5 }); smoke(B, x, y + 6, 14, '120,100,70', 7, 14); sparks(B, x, y, 12, ['#8a8478', '#b8a080'], 160, 0.5, 300); addDecal(B, { kind:'scorch', x, y:y + 10, r:18, t:6 }); B.shake = Math.max(B.shake || 0, 0.22); }
    else if (L === 'needle') sparks(B, x, y, 3, ['#e8d8b0', '#fff'], 60, 0.2);
    else return false;
    return true;
  }

  /* ================= Comic hit words ("Bumm!", "Csatt!", "KRITIKUS!") ================= */
  // B.words: { x, y, text, col, rot, t, max, size, burst }; pop in with an overshoot, drift up, fade out
  function drawWords(g, B) {
    const ws = B.words; if (!ws || !ws.length) return;
    g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (const w of ws) {
      const life = 1 - w.t / w.max, pin = clamp01(life / 0.14);
      const ob = pin - 1, pop = pin < 1 ? (1 + 2.70158 * ob * ob * ob + 1.70158 * ob * ob) * 1.15 : 1.15 - 0.15 * clamp01((life - 0.14) / 0.15);
      g.save(); g.globalAlpha = Math.min(1, w.t / 0.22);
      g.translate(w.x, w.y - life * 16); g.rotate(w.rot); g.scale(pop, pop);
      if (w.burst) { // a jagged starburst behind the big words
        const n = 14, R = w.size * (w.text.length * 0.32 + 0.6), r2 = R * 0.62;
        g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n, rr = i % 2 ? r2 : R; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.55); } g.closePath();
        g.fillStyle = w.burst; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#3a1406'; g.stroke();
      }
      g.font = `900 ${w.size}px "Arial Black", Impact, Georgia, sans-serif`;
      g.lineWidth = Math.max(4, w.size * 0.28); g.strokeStyle = '#2a0c04'; g.strokeText(w.text, 0, 0);
      g.fillStyle = w.col; g.fillText(w.text, 0, 0);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillText(w.text, -0.8, -1.4); // shine
      g.fillStyle = w.col; g.globalAlpha *= 0.6; g.fillText(w.text, 0, 0.6);
      g.restore();
    }
    g.restore();
  }

  /* ================= Wave-call skulls at the entrances ================= */
  // sk: { x, y, ring (0..1 countdown, or -1), hot (hovered), first (before the first wave) }
  function drawSkull(g, x, y, s, col) {
    g.save(); g.translate(x, y); g.scale(s, s);
    g.fillStyle = col; g.beginPath(); g.arc(0, -2, 7.5, Math.PI * 0.88, Math.PI * 2.12); g.lineTo(4.5, 6); g.lineTo(-4.5, 6); g.closePath(); g.fill();
    g.fillStyle = '#1a0c08'; ellipse(g, -3, -1.5, 2.3, 2.6); ellipse(g, 3, -1.5, 2.3, 2.6);
    poly(g, [[0, 1.5], [-1.2, 3.6], [1.2, 3.6]]);
    g.fillRect(-3, 5, 1, 2); g.fillRect(-0.5, 5, 1, 2); g.fillRect(2, 5, 1, 2);
    g.restore();
  }
  function drawSkulls(g, B, time, list) {
    for (const sk of list) {
      const pul = 1 + Math.sin(time * (sk.first ? 5 : 3.5)) * 0.08 + (sk.hot ? 0.12 : 0);
      const R = 17 * pul;
      g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, sk.x, sk.y, 34 * pul, 'rgba(255,70,50,.8)', 0.35 + Math.sin(time * 4) * 0.12);
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.45)'; ellipse(g, sk.x + 2, sk.y + R * 0.9, R * 0.9, R * 0.3);
      g.fillStyle = '#2a120c'; circle(g, sk.x, sk.y, R);
      g.lineWidth = 3; g.strokeStyle = sk.hot ? '#ffd760' : '#b8862a'; g.beginPath(); g.arc(sk.x, sk.y, R, 0, TAU); g.stroke();
      g.lineWidth = 1; g.strokeStyle = '#5a1a10'; g.beginPath(); g.arc(sk.x, sk.y, R - 3, 0, TAU); g.stroke();
      if (sk.ring >= 0) { // countdown to the automatic wave
        g.lineWidth = 3.5; g.strokeStyle = '#ff5a3a'; g.lineCap = 'round';
        g.beginPath(); g.arc(sk.x, sk.y, R + 4, -Math.PI / 2, -Math.PI / 2 + TAU * sk.ring); g.stroke(); g.lineCap = 'butt';
      }
      drawSkull(g, sk.x, sk.y + 0.5, 1.15 * pul, sk.hot ? '#fff6dc' : '#e8dcc0');
    }
  }
  /* ================= UI icons (no emoji): drawn on a 64-unit canvas, cached as data URLs ================= */
  function icoGrad(g, y0, y1, c0, c1) { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, c0); gr.addColorStop(1, c1); return gr; }
  function icoVial(g, liquid, glowC) { // a round potion flask with a cork
    g.fillStyle = 'rgba(210,230,255,.25)'; g.strokeStyle = '#d8e4f0'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(26, 10); g.lineTo(38, 10); g.lineTo(38, 24); g.arc(32, 40, 16, -Math.PI / 2 + 0.38, Math.PI * 1.5 - 0.38); g.closePath(); g.fill();
    g.save(); g.clip(); g.fillStyle = liquid; g.fillRect(10, 34, 44, 30); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(10, 34, 44, 3); g.restore();
    g.stroke();
    g.fillStyle = '#8a6038'; g.fillRect(25, 5, 14, 7);
    g.fillStyle = 'rgba(255,255,255,.6)'; ellipse(g, 24, 36, 2.5, 6, 0.3);
    if (glowC) { g.globalCompositeOperation = 'lighter'; glow(g, 32, 44, 18, glowC, 0.6); g.globalCompositeOperation = 'source-over'; }
  }
  function icoHourglass(g) {
    g.fillStyle = '#7a5226'; g.fillRect(14, 6, 36, 6); g.fillRect(14, 52, 36, 6);
    g.fillStyle = 'rgba(210,230,255,.35)'; g.strokeStyle = '#e8eef8'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(19, 12); g.lineTo(45, 12); g.quadraticCurveTo(45, 26, 34, 32); g.quadraticCurveTo(45, 38, 45, 52); g.lineTo(19, 52); g.quadraticCurveTo(19, 38, 30, 32); g.quadraticCurveTo(19, 26, 19, 12); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#f0c850'; poly(g, [[23, 16], [41, 16], [32, 28]]); poly(g, [[22, 50], [42, 50], [32, 41]]); g.fillRect(31, 28, 2, 14);
  }
  const ICON_DRAW = {
    shield: g => { g.fillStyle = icoGrad(g, 6, 58, '#6aa8ff', '#1d3f8a'); g.strokeStyle = '#e8c46a'; g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(32, 5); g.lineTo(55, 13); g.quadraticCurveTo(55, 44, 32, 59); g.quadraticCurveTo(9, 44, 9, 13); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.25)'; poly(g, [[32, 9], [32, 54], [13, 40], [13, 16]]);
      g.strokeStyle = '#e8c46a'; g.lineWidth = 2; line(g, 32, 14, 32, 48); line(g, 20, 26, 44, 26); },
    coin: g => { g.fillStyle = '#8a6418'; ellipse(g, 32, 37, 24, 20); g.fillStyle = icoGrad(g, 10, 52, '#ffe48a', '#c8921e'); ellipse(g, 32, 31, 24, 20);
      g.strokeStyle = '#7a5410'; g.lineWidth = 2.5; g.beginPath(); g.ellipse(32, 31, 24, 20, 0, 0, TAU); g.stroke(); g.beginPath(); g.ellipse(32, 31, 16, 13, 0, 0, TAU); g.stroke();
      g.fillStyle = '#9a6e18'; poly(g, [[32, 20], [36, 31], [32, 42], [28, 31]]); },
    magic: g => { g.globalCompositeOperation = 'lighter'; glow(g, 32, 32, 30, 'rgba(255,220,120,.9)', 0.7); g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#fff2b0'; star(g, 32, 32, 22, 0); g.fillStyle = '#ffd040'; star(g, 32, 32, 13, 0.4); g.fillStyle = '#fff'; star(g, 50, 13, 6, 0.2); star(g, 14, 50, 4, 0.5); },
    skull: g => { drawSkull(g, 32, 30, 3.2, '#efe6d0'); },
    castle: g => { g.fillStyle = '#b8b2a4'; g.fillRect(10, 26, 44, 30); g.fillRect(6, 16, 14, 40); g.fillRect(44, 16, 14, 40);
      g.fillStyle = '#2c3550'; poly(g, [[4, 16], [13, 2], [22, 16]]); poly(g, [[42, 16], [51, 2], [60, 16]]);
      g.fillStyle = '#b8b2a4'; for (let i = 0; i < 4; i++) g.fillRect(22 + i * 6, 21, 4, 5);
      g.fillStyle = '#3a2a1a'; g.beginPath(); g.moveTo(26, 56); g.lineTo(26, 42); g.arc(32, 42, 6, Math.PI, 0); g.lineTo(38, 56); g.closePath(); g.fill();
      g.fillStyle = '#ffd060'; g.fillRect(11, 28, 4, 6); g.fillRect(49, 28, 4, 6); },
    mark: g => { drawSkull(g, 32, 24, 2.4, '#d8f0d0'); g.strokeStyle = '#3ad070'; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(32, 40); g.bezierCurveTo(50, 44, 50, 56, 32, 54); g.bezierCurveTo(16, 52, 16, 62, 30, 62); g.stroke(); },
    hourglass: icoHourglass,
    sound: g => { g.fillStyle = '#f3e6c4'; poly(g, [[8, 24], [20, 24], [34, 10], [34, 54], [20, 40], [8, 40]]);
      g.strokeStyle = '#f3e6c4'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.arc(34, 32, 12, -0.8, 0.8); g.stroke(); g.beginPath(); g.arc(34, 32, 22, -0.8, 0.8); g.stroke(); },
    mute: g => { g.fillStyle = '#f3e6c4'; poly(g, [[8, 24], [20, 24], [34, 10], [34, 54], [20, 40], [8, 40]]);
      g.strokeStyle = '#ff7a6a'; g.lineWidth = 5; g.lineCap = 'round'; line(g, 42, 22, 58, 42); line(g, 58, 22, 42, 42); },
    pause: g => { g.fillStyle = '#f3e6c4'; g.fillRect(16, 12, 11, 40); g.fillRect(37, 12, 11, 40); },
    play: g => { g.fillStyle = '#f3e6c4'; poly(g, [[18, 10], [52, 32], [18, 54]]); },
    help: g => { g.strokeStyle = '#f3e6c4'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(32, 22, 12, Math.PI * 1.05, Math.PI * 2.35); g.quadraticCurveTo(32, 34, 32, 40); g.stroke(); g.fillStyle = '#f3e6c4'; circle(g, 32, 52, 4.5); },
    close: g => { g.strokeStyle = '#f3e6c4'; g.lineWidth = 8; g.lineCap = 'round'; line(g, 16, 16, 48, 48); line(g, 48, 16, 16, 48); },
    hero: g => { const o = { s:2.3, robe:'#1d1826', trim:'#7a1f1f', skin:'#f0c9a0', hair:'#4a3020', hairStyle:'short', scarf:['#a8232a', '#e8b84a'], glow:'#fff2c0', ph:0 };
      g.save(); g.translate(30, 62); wizard(g, o, -0.6, 0, 0.5, false); g.restore(); },
    // action spells
    stupor: g => { g.globalCompositeOperation = 'lighter'; glow(g, 32, 32, 28, 'rgba(255,70,50,.9)', 0.7); g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#ff5a3a'; g.strokeStyle = '#fff0d0'; g.lineWidth = 2; poly(g, [[38, 4], [16, 36], [30, 36], [24, 60], [48, 26], [34, 26]]); g.stroke(); },
    protego: g => { g.globalCompositeOperation = 'lighter'; glow(g, 32, 40, 30, 'rgba(150,200,255,.8)', 0.6); g.globalCompositeOperation = 'source-over';
      g.strokeStyle = '#cfe6ff'; g.lineWidth = 4; g.beginPath(); g.arc(32, 50, 26, Math.PI, TAU); g.stroke();
      g.lineWidth = 1.5; g.strokeStyle = 'rgba(200,230,255,.8)';
      for (let i = 0; i < 6; i++) { const cx = 14 + i * 7, cy = 36 + (i % 2) * 6; g.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g.lineTo(cx + Math.cos(a) * 4, cy + Math.sin(a) * 4); } g.closePath(); g.stroke(); }
      g.fillStyle = '#cfe6ff'; g.fillRect(4, 50, 56, 3); },
    patronum: g => { g.globalCompositeOperation = 'lighter'; glow(g, 32, 34, 30, 'rgba(200,235,255,.9)', 0.8);
      g.save(); g.translate(30, 52); g.scale(2.6, 2.6); drawStag(g, 0, 0, 0.3, 0.6, false, 1); g.restore(); g.globalCompositeOperation = 'source-over'; },
    incendio: g => { g.fillStyle = '#ff5a1a'; g.beginPath(); g.moveTo(32, 4); g.bezierCurveTo(52, 26, 54, 40, 46, 52); g.quadraticCurveTo(32, 64, 18, 52); g.bezierCurveTo(10, 40, 14, 28, 22, 20); g.quadraticCurveTo(24, 32, 30, 32); g.quadraticCurveTo(26, 18, 32, 4); g.fill();
      g.fillStyle = '#ffc040'; g.beginPath(); g.moveTo(33, 24); g.bezierCurveTo(44, 38, 44, 48, 38, 54); g.quadraticCurveTo(32, 58, 26, 54); g.bezierCurveTo(22, 46, 26, 38, 33, 24); g.fill();
      g.fillStyle = '#fff3c0'; ellipse(g, 32, 50, 4, 6); },
    petrificus: g => { g.fillStyle = icoGrad(g, 4, 60, '#e8f6ff', '#5aa0e0'); g.strokeStyle = '#ffffff'; g.lineWidth = 2;
      poly(g, [[32, 4], [50, 22], [44, 56], [20, 56], [14, 22]]); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.5; line(g, 32, 4, 32, 56); line(g, 14, 22, 44, 56); line(g, 50, 22, 20, 56); },
    leviosa: g => { g.save(); g.translate(32, 32); g.rotate(-0.7);
      g.fillStyle = '#fff6dc'; g.beginPath(); g.moveTo(0, -28); g.quadraticCurveTo(14, -6, 0, 24); g.quadraticCurveTo(-14, -6, 0, -28); g.fill();
      g.strokeStyle = '#b89a5a'; g.lineWidth = 2; line(g, 0, -24, 0, 30);
      g.strokeStyle = 'rgba(160,130,80,.6)'; g.lineWidth = 1; for (let i = -18; i < 18; i += 5) { line(g, 0, i, 8, i - 5); line(g, 0, i, -8, i - 5); }
      g.restore(); g.fillStyle = '#fff'; star(g, 50, 46, 5, 0.3); star(g, 12, 16, 4, 0); },
    bombarda: g => { g.fillStyle = '#ffb030'; g.strokeStyle = '#7a2a08'; g.lineWidth = 2.5;
      g.beginPath(); for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12, r = i % 2 ? 14 : 28; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#fff3c0'; circle(g, 32, 32, 9); },
    serege: g => { // the enchanted DA coin (a false Galleon) with "DS"
      g.globalCompositeOperation = 'lighter'; glow(g, 32, 32, 30, 'rgba(255,220,120,.8)', 0.5); g.globalCompositeOperation = 'source-over';
      g.fillStyle = icoGrad(g, 8, 56, '#ffe48a', '#c8921e'); circle(g, 32, 32, 24);
      g.strokeStyle = '#7a5410'; g.lineWidth = 3; g.beginPath(); g.arc(32, 32, 24, 0, TAU); g.stroke(); g.lineWidth = 1.5; g.beginPath(); g.arc(32, 32, 18, 0, TAU); g.stroke();
      g.fillStyle = '#6a4410'; g.font = 'bold 19px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DS', 32, 33); },
    chain: g => { g.globalCompositeOperation = 'lighter'; glow(g, 32, 32, 30, 'rgba(140,200,255,.8)', 0.5); g.globalCompositeOperation = 'source-over';
      g.strokeStyle = '#4a2a14'; g.lineWidth = 5; g.lineCap = 'round'; line(g, 8, 56, 26, 38);
      g.strokeStyle = '#cfe8ff'; g.lineWidth = 3; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(26, 38); g.lineTo(36, 30); g.lineTo(32, 24); g.lineTo(44, 16); g.lineTo(40, 10); g.lineTo(56, 6); g.stroke();
      g.fillStyle = '#ffffff'; circle(g, 44, 16, 4); circle(g, 56, 6, 3.5); circle(g, 36, 30, 3.5); },
    regen: g => { g.globalCompositeOperation = 'lighter'; glow(g, 32, 32, 28, 'rgba(120,255,140,.7)', 0.5); g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#e04a5a'; g.beginPath(); g.moveTo(32, 56); g.bezierCurveTo(4, 36, 10, 8, 32, 22); g.bezierCurveTo(54, 8, 60, 36, 32, 56); g.fill();
      g.fillStyle = '#ffffff'; g.fillRect(28, 22, 8, 22); g.fillRect(21, 29, 22, 8); },
    // potions
    felix: g => icoVial(g, '#f0c020', 'rgba(255,220,80,.9)'),
    erosito: g => icoVial(g, '#d0302a', 'rgba(255,90,60,.8)'),
    gyogyito: g => icoVial(g, '#e060a0', 'rgba(255,140,200,.8)'),
    // relics
    idonyero: g => { icoHourglass(g); g.strokeStyle = '#e8c46a'; g.lineWidth = 2; g.beginPath(); g.arc(32, 32, 28, 0, TAU); g.stroke(); },
    suveg: g => { g.fillStyle = '#5a4428'; ellipse(g, 32, 52, 28, 8); g.beginPath(); g.moveTo(14, 50); g.quadraticCurveTo(26, 30, 30, 8); g.quadraticCurveTo(40, 14, 44, 24); g.quadraticCurveTo(38, 30, 50, 50); g.closePath(); g.fill();
      g.strokeStyle = '#2a1c0e'; g.lineWidth = 2; g.beginPath(); g.moveTo(24, 38); g.quadraticCurveTo(30, 42, 36, 38); g.stroke(); line(g, 26, 30, 30, 31); line(g, 36, 30, 40, 29); },
    kard: g => { g.save(); g.translate(32, 32); g.rotate(-0.78);
      g.fillStyle = '#d8dde4'; poly(g, [[-3, -28], [3, -28], [3, 12], [0, 16], [-3, 12]].map(([x, y]) => [x, y + 2]));
      g.fillStyle = '#c9a54a'; g.fillRect(-12, 13, 24, 4); g.fillRect(-2.5, 17, 5, 12); g.fillStyle = '#c0142a'; circle(g, 0, 15, 2.5); circle(g, 0, 30, 3);
      g.restore(); },
    vajsor: g => { g.fillStyle = '#c8a070'; g.fillRect(16, 16, 26, 40); g.fillStyle = '#e8a030'; g.fillRect(18, 24, 22, 30);
      g.fillStyle = '#fff6e0'; ellipse(g, 29, 18, 15, 7); circle(g, 20, 16, 5); circle(g, 38, 15, 5);
      g.strokeStyle = '#c8a070'; g.lineWidth = 5; g.beginPath(); g.arc(44, 36, 9, -Math.PI / 2, Math.PI / 2); g.stroke(); },
    csokibeka: g => { g.fillStyle = '#6a3e1e'; ellipse(g, 32, 40, 22, 14); circle(g, 22, 24, 8); circle(g, 42, 24, 8);
      g.fillStyle = '#fff'; circle(g, 22, 22, 4); circle(g, 42, 22, 4); g.fillStyle = '#111'; circle(g, 22, 22, 2); circle(g, 42, 22, 2);
      g.fillStyle = '#4a2a12'; ellipse(g, 12, 52, 8, 4); ellipse(g, 52, 52, 8, 4); g.strokeStyle = '#3a200c'; g.lineWidth = 2; g.beginPath(); g.arc(32, 38, 9, 0.3, Math.PI - 0.3); g.stroke(); },
    fonix: g => { g.fillStyle = icoGrad(g, 6, 58, '#e8f6ff', '#4a90e0'); g.beginPath(); g.moveTo(32, 6); g.quadraticCurveTo(52, 34, 46, 46); g.arc(32, 44, 14, 0.2, Math.PI - 0.2); g.quadraticCurveTo(12, 34, 32, 6); g.fill();
      g.fillStyle = 'rgba(255,255,255,.7)'; ellipse(g, 26, 40, 3, 7, 0.3); g.fillStyle = '#ff9a3a'; star(g, 50, 12, 5, 0); },
    terkep: g => { g.fillStyle = '#e8d8a8'; poly(g, [[6, 12], [22, 8], [42, 14], [58, 8], [58, 52], [42, 58], [22, 52], [6, 56]]);
      g.strokeStyle = '#8a6a3a'; g.lineWidth = 1.5; line(g, 22, 8, 22, 52); line(g, 42, 14, 42, 58);
      g.fillStyle = '#5a3a1a'; for (let i = 0; i < 4; i++) { ellipse(g, 14 + i * 11, 40 - i * 7, 2.2, 3.2, 0.5); ellipse(g, 18 + i * 11, 44 - i * 7, 2.2, 3.2, 0.5); } },
    bodza: g => { g.save(); g.translate(32, 32); g.rotate(-0.8);
      g.fillStyle = '#d8ccb4'; g.fillRect(-2.5, -28, 5, 46); g.fillStyle = '#b8a888'; for (let i = 0; i < 5; i++) ellipse(g, 0, -20 + i * 9, 4.5, 2.6);
      g.fillStyle = '#8a7a5a'; g.fillRect(-4, 16, 8, 14); g.restore(); g.fillStyle = '#fff'; star(g, 52, 12, 5, 0); },
  };
  const iconUrls = {};
  // v2.0 spells drawn by js/icons.js (no ICON_DRAW entry): spell key -> icons.js name
  const ICON_ALIAS = { lumos:'lumos', reducto:'reducto', aguamenti:'aguamenti', protegomax:'protego_max' };
  function iconCanvas(name, size) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'); g.scale(size / 64, size / 64);
    const ic = ICON_ALIAS[name] || name;
    try {
      if (!ICON_DRAW[name] && typeof ICON !== 'undefined' && ICON.has && ICON.has(ic)) { g.setTransform(1, 0, 0, 1, 0, 0); ICON.draw(g, ic, size / 2, size / 2, size); }
      else (ICON_DRAW[name] || ICON_DRAW.magic)(g);
    } catch (err) { /* a broken icon stays blank */ }
    return c;
  }
  function iconURL(name, size) {
    size = size || 48; const k = name + size;
    if (!iconUrls[k]) iconUrls[k] = iconCanvas(name, size).toDataURL();
    return iconUrls[k];
  }
  // A small portrait of an enemy figure (wave tooltips, help table)
  const enemyIcons = {};
  function enemyIcon(k, def, size) {
    size = size || 32; const key = k + size;
    if (enemyIcons[key]) return enemyIcons[key];
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'), hgt = FIG_H[k] || { troll:40, orias:60, bellatrix:46, dementor:42, akromantula:16, farkas:26 }[k] || 30;
    const wide = Object.assign({ bazilliszkusz:[118, 0.16], durrfarku:[62, 0.04] }, typeof ART2 !== 'undefined' ? ART2.ICON_WIDE : null)[k]; // long figures fit by width and shift right
    const sc = Math.min(0.9, size / (hgt * FS + 14) * 0.95, wide ? size / wide[0] : 9);
    g.save(); g.translate(size / 2 + (wide ? wide[1] * size : 0), size - 3); g.scale(sc, sc);
    try { drawEnemy(g, { k, def, x:0, y:-8, hp:1, maxHp:1, d:0, walk:1, face:1, flash:0, hitT:0, seed:2, stun:0, spawnT:0, appT:5 }, 0.5, false); } catch (err) { /* blank */ }
    g.restore();
    enemyIcons[key] = c;
    return c;
  }
  const enemyUrls = {};
  function enemyIconURL(k, def, size) { const key = k + (size || 32); if (!enemyUrls[key]) enemyUrls[key] = enemyIcon(k, def, size).toDataURL(); return enemyUrls[key]; }

  // A sigil image (data URL) for the HTML ring menu
  const sigilUrls = {};
  function sigilURL(glyph, col) {
    const k = glyph + col;
    if (!sigilUrls[k]) sigilUrls[k] = sigilSprite(glyph, col).toDataURL();
    return sigilUrls[k];
  }

  /* ================= v1.4 hooks (SPEC-v14.md, package B) =================
   * setFx / shakeOffset (comfort settings), drawTelegraphs (boss / elite ability markers), drawRangeDashed
   * (next-level range preview), mapThumbURL (map node previews). Boss phase visuals are called from drawEnemy
   * (bossPhaseUnder / bossPhaseTint / bossPhaseOver below). */
  // Comfort settings: both default to on. flash = false tones the strong full-screen / glare flashes down to soft ones.
  const FX = { shake:true, flash:true };
  function setFx(o) {
    if (!o) return;
    if (o.shake != null) FX.shake = !!o.shake;
    if (o.flash != null) FX.flash = !!o.flash;
  }
  // Strength multiplier for a strong flash: 1 normally, `soft` (default 0.3) with reduced flashes.
  function flashK(soft) { return FX.flash ? 1 : (soft == null ? 0.3 : soft); }
  // Camera shake offset from B.shake (seconds left, decayed by the game). Same amplitude as the old random
  // translate (+-8 px per 1.0 of shake) but a smooth deterministic wobble. Returns a shared object: read it at once.
  const SHAKE_OUT = { x:0, y:0 };
  function shakeOffset(B, time) {
    const s = B && B.shake > 0 ? Math.min(1.2, B.shake) : 0;
    if (!FX.shake || !s) { SHAKE_OUT.x = 0; SHAKE_OUT.y = 0; return SHAKE_OUT; }
    const t = time == null ? (B.time || 0) : time, a = 8 * s;
    SHAKE_OUT.x = a * (Math.sin(t * 83.1) * 0.6 + Math.sin(t * 47.3 + 1.7) * 0.4);
    SHAKE_OUT.y = a * (Math.sin(t * 71.7 + 0.6) * 0.6 + Math.sin(t * 39.1 + 2.9) * 0.4);
    return SHAKE_OUT;
  }

  // A dashed range circle (next-level range preview). col: CSS colour (default warm gold).
  function drawRangeDashed(g, x, y, r, col) {
    if (!(r > 0)) return;
    g.save();
    g.lineWidth = 4; g.strokeStyle = 'rgba(10,6,14,.45)';
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
    g.setLineDash([12, 8]); g.lineWidth = 2; g.strokeStyle = col || 'rgba(255,225,150,.9)';
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
    g.restore();
  }

  /* ----- Telegraphs: ground markers for boss / elite abilities -----
   * B.telegraphs (owned by the game): { kind:'circle'|'cone'|'line', x, y, r, ang, spread, len, t, dur, col, label }.
   * A faint area, an inner fill that grows with t / dur, a dark + coloured pulsing outline with marching white dashes,
   * converging chevrons on circles, and a bright flash in the last 15 % (and for 0.25 s after t >= dur if the game
   * keeps the item). Line widths are large enough to read at phone scale (~0.6). */
  function telePath(g, m, k) { // k = 0..1 portion of the shape (the growing fill), 1 = the whole marker
    const kind = m.kind || 'circle';
    g.beginPath();
    if (kind === 'cone') {
      const L = (m.len || m.r || 120) * k, half = (m.spread == null ? 1.2 : m.spread) / 2, a = m.ang || 0;
      g.moveTo(m.x, m.y); g.arc(m.x, m.y, Math.max(0.1, L), a - half, a + half); g.closePath();
    } else if (kind === 'line') {
      const L = (m.len || 200) * k, w = (m.r || 20) / 2, a = m.ang || 0, c = Math.cos(a), s = Math.sin(a);
      g.moveTo(m.x - s * w, m.y + c * w); g.lineTo(m.x + c * L - s * w, m.y + s * L + c * w);
      g.lineTo(m.x + c * L + s * w, m.y + s * L - c * w); g.lineTo(m.x + s * w, m.y - c * w); g.closePath();
    } else g.arc(m.x, m.y, Math.max(0.1, (m.r || 40) * k), 0, TAU);
  }
  function drawTelegraphs(g, B, time) {
    const list = B && B.telegraphs;
    if (!list || !list.length) return;
    g.save();
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const m of list) {
      if (!m || m.x == null) continue;
      const dur = m.dur > 0 ? m.dur : 1, t = m.t || 0, p = clamp01(t / dur), over = t - dur;
      if (over > 0.25) continue;
      const col = m.col || '#ff4a3a', kind = m.kind || 'circle';
      const pulse = 0.5 + 0.5 * Math.sin(time * (9 + p * 14) + m.x * 0.01); // speeds up as it fills
      const fl = (over > 0 ? 1 - over / 0.25 : (p > 0.85 ? (p - 0.85) / 0.15 : 0)) * flashK(0.35);
      const fade = over > 0 ? 1 - over / 0.25 : Math.min(1, 0.35 + t * 8); // quick fade-in, fade-out after the end
      // faint whole area
      g.fillStyle = col; g.globalAlpha = fade * (0.1 + 0.06 * pulse); telePath(g, m, 1); g.fill();
      // growing inner fill
      g.globalAlpha = fade * (0.28 + 0.12 * p); telePath(g, m, Math.max(0.04, easeOut(p))); g.fill();
      // outline: dark under-stroke for contrast, the colour pulsing on top
      telePath(g, m, 1);
      g.globalAlpha = fade * 0.7; g.strokeStyle = 'rgba(10,6,14,.85)'; g.lineWidth = 7; g.stroke();
      g.globalAlpha = fade * (0.65 + 0.35 * pulse); g.strokeStyle = col; g.lineWidth = 3.5; g.stroke();
      if (Q > 0) { // marching white dashes
        g.globalAlpha = fade * (0.45 + 0.4 * pulse); g.strokeStyle = '#ffffff'; g.lineWidth = 1.6;
        g.setLineDash([9, 9]); g.lineDashOffset = -time * 40; g.stroke(); g.setLineDash([]);
      }
      // the leading edge of the fill (a bright rim that sweeps outwards)
      if (p > 0.02 && p < 1) {
        telePath(g, m, easeOut(p)); g.globalAlpha = fade * 0.8; g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.stroke();
      }
      if (kind === 'circle' && Q > 0) { // four chevrons closing in on the target
        const R = (m.r || 40) * (1.45 - 0.35 * easeOut(p)) + 6, rot = time * 0.8;
        g.globalAlpha = fade * (0.6 + 0.4 * pulse); g.fillStyle = col; g.strokeStyle = 'rgba(10,6,14,.8)'; g.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          const a = rot + i * TAU / 4, c = Math.cos(a), s = Math.sin(a), cx = m.x + c * R, cy = m.y + s * R;
          g.beginPath(); g.moveTo(cx - c * 9, cy - s * 9); g.lineTo(cx + c * 4 - s * 8, cy + s * 4 + c * 8); g.lineTo(cx + c * 4 + s * 8, cy + s * 4 - c * 8); g.closePath();
          g.stroke(); g.fill();
        }
      }
      if (fl > 0) { // end flash: the whole marker lights up
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = fl * 0.55; g.fillStyle = col; telePath(g, m, 1); g.fill();
        g.globalAlpha = fl * 0.45; g.fillStyle = '#ffffff'; g.fill();
        g.globalCompositeOperation = 'source-over';
      }
      if (m.label) {
        let lx = m.x, ly = m.y;
        if (kind === 'circle') ly = m.y - (m.r || 40) - 18;
        else { const a = m.ang || 0, L = (m.len || 120) * 0.5; lx = m.x + Math.cos(a) * L; ly = m.y + Math.sin(a) * L - 24; }
        lx = Math.max(60, Math.min(CW - 60, lx)); ly = Math.max(18, Math.min(CH - 10, ly));
        g.globalAlpha = fade; g.font = 'bold 17px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 4.5; g.strokeStyle = 'rgba(10,6,14,.9)'; g.strokeText(m.label, lx, ly);
        g.fillStyle = '#fff6e0'; g.fillText(m.label, lx, ly);
      }
    }
    g.restore();
  }

  /* ----- Boss phases: e.phase (1..3) and e.phaseT (seconds since the last change), set by the game -----
   * Phase >= 2: a stronger ground aura and body glow in the boss colour (phase 3 adds orbiting motes); a burst for
   * about 1.1 s after every change (expanding rings, rays, a colour flash over the figure, a one-off particle shower). */
  const PHASE_COL = { bellatrix:['rgba(230,80,255,.95)', '#e650ff', '#ffd0ff'], fenrir:['rgba(255,70,40,.95)', '#ff4628', '#ffd0a0'],
    voldemort:['rgba(90,255,120,.95)', '#5aff78', '#e0ffe0'], _:['rgba(255,90,70,.95)', '#ff5a46', '#ffe0c0'] };
  const PHASE_H = { bellatrix:46, troll:40, orias:60, dementor:42 };
  let phaseB = null; // the battle being drawn (set in drawGround) so a phase change can spawn its particle shower once
  function phaseCols(e) { return PHASE_COL[e.k] || PHASE_COL._; }
  function figH(e) { return (FIG_H[e.k] || PHASE_H[e.k] || 30) * FS; }
  function hasPhase(e) { return e.phase != null && e.dying == null && !!e.def && (!!e.def.boss || e.phase > 1); }
  // Under the figure (world space): ground aura + body glow
  function bossPhaseUnder(g, e, time) {
    const ph = e.phase || 1;
    if (ph < 2) return;
    const cols = phaseCols(e), big = e.def.size ? e.def.size / 24 : 1, h = figH(e);
    const k = ph >= 3 ? 1 : 0.7, pulse = 0.5 + 0.5 * Math.sin(time * (ph >= 3 ? 7 : 4.5));
    g.save(); g.globalCompositeOperation = 'lighter';
    const rx = 30 * big * (1 + 0.08 * pulse), ry = rx * 0.42;
    g.globalAlpha = k * (0.55 + 0.25 * pulse); g.drawImage(glowSprite(cols[0]), e.x - rx, e.y + 8 - ry, rx * 2, ry * 2);
    glow(g, e.x, e.y + 8 - h * 0.5, h * 1.1, cols[0], k * (0.35 + 0.12 * pulse));
    g.globalAlpha = k * (0.5 + 0.3 * pulse); g.strokeStyle = cols[1]; g.lineWidth = ph >= 3 ? 3 : 2.2; // a pulsing ring on the ground
    g.beginPath(); g.ellipse(e.x, e.y + 8, rx * 0.95, ry * 0.95, 0, 0, TAU); g.stroke();
    if (Q > 0) { // flickering aura tongues rising around the body
      g.fillStyle = cols[1];
      const n = ph >= 3 ? 7 : 5, sd = e.seed || 0;
      for (let i = 0; i < n; i++) {
        const u = (time * 0.9 + i / n + sd * 0.13) % 1, a = i * 2.4 + sd;
        const x = e.x + Math.cos(a) * rx * 0.75, y = e.y + 8 + Math.sin(a) * ry * 0.6 - u * h * 0.9;
        g.globalAlpha = k * (1 - u) * 0.7; ellipse(g, x, y, 2.2 * (1 - u) + 0.8, 4.5 * (1 - u) + 1);
      }
    }
    g.restore();
  }
  // Over the figure (world space): phase 3 orbiting motes and the phase-change burst
  function bossPhaseOver(g, e, time) {
    const ph = e.phase || 1, cols = phaseCols(e), big = e.def.size ? e.def.size / 24 : 1, h = figH(e), cy = e.y + 8 - h * 0.5;
    if (e._artPhase !== ph) { // a new phase: a one-off particle shower (only when the change is fresh)
      const fresh = e._artPhase != null && ph > e._artPhase && !(e.phaseT > 0.5);
      e._artPhase = ph;
      if (fresh && phaseB) {
        sparks(phaseB, e.x, cy, 30, [cols[1], cols[2], '#ffffff'], 210, 0.8);
        smoke(phaseB, e.x, e.y + 4, 10, e.k === 'voldemort' ? '20,60,30' : e.k === 'fenrir' ? '70,40,30' : '30,15,40', 7, 26);
        if (e.k === 'bellatrix') smoke(phaseB, e.x, cy, 12, '12,8,16', 6, 40); // a puff of black smoke
      }
    }
    const pt = e.phaseT, burst = ph >= 2 && pt != null && pt >= 0 && pt < 1.1;
    if (!(ph >= 3 && Q > 0) && !burst) return;
    g.save(); g.globalCompositeOperation = 'lighter';
    if (ph >= 3 && Q > 0) {
      g.fillStyle = cols[2];
      for (let i = 0; i < 6; i++) {
        const a = time * 2.2 + i * TAU / 6, x = e.x + Math.cos(a) * 22 * big, y = cy + Math.sin(a) * 9 * big;
        g.globalAlpha = 0.55 + 0.35 * Math.sin(a); star(g, x, y, 2.4, a);
      }
    }
    if (burst) {
      const p = pt / 1.1, inv = 1 - p, fk = flashK(0.35);
      for (let i = 0; i < 2; i++) { // expanding ground rings
        const q = clamp01(p * 1.4 - i * 0.2); if (q <= 0 || q >= 1) continue;
        const r = (16 + q * 120) * big;
        g.globalAlpha = (1 - q) * 0.9; g.strokeStyle = i ? cols[2] : cols[1]; g.lineWidth = (6 - i * 2) * (1 - q) + 1;
        g.beginPath(); g.ellipse(e.x, e.y + 8, r, r * 0.42, 0, 0, TAU); g.stroke();
      }
      g.strokeStyle = cols[2]; g.lineWidth = 3 * inv + 0.5; g.globalAlpha = inv * 0.8; // rays from the body
      const r1 = h * 0.35, r2 = h * (0.6 + p * 1.4), sd = e.seed || 0;
      for (let i = 0; i < 12; i++) { const a = i * TAU / 12 + sd; line(g, e.x + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.8, e.x + Math.cos(a) * r2, cy + Math.sin(a) * r2 * 0.8); }
      glow(g, e.x, cy, h * (1.2 + p), cols[0], inv * inv * 0.9 * fk); // a colour flash around the figure
      if (pt < 0.25) glow(g, e.x, cy, h * 0.9, 'rgba(255,255,255,.95)', (1 - pt / 0.25) * 0.7 * fk);
    }
    g.restore();
  }
  // Colour tint of the boss figure right after a phase change (inside drawEnemy, atlas transform)
  function bossPhaseTint(g, e, s) {
    const pt = e.phaseT;
    if (!(e.phase >= 2) || pt == null || pt < 0 || pt >= 0.6) return;
    slotTint(g, s, phaseCols(e)[1], (1 - pt / 0.6) * 0.75 * flashK(0.4));
  }

  /* ----- Map thumbnails for the map nodes: a cached data URL per (map index, width, height) -----
   * Drawn in world coordinates (24 x 15 tiles of 40 px) scaled to the requested size: theme ground, water, channels,
   * chasm (with the covered bridges where the road crosses), rail and train, fountain, hut, willow, hoops, roads (all
   * branches), enemy entries (red dots) and the goal (castle / Hog's Head / Great Hall doors) with a gold halo, plus a
   * small gimmick badge (willow, basilisk) when the size allows. The image is exactly w x h pixels (pass 2x sizes for
   * crisp HiDPI). Unknown index: an empty string. */
  const thumbUrls = {};
  function mapThumbURL(mapIndex, w, h) {
    w = Math.max(16, Math.round(w || 120)); h = Math.max(10, Math.round(h || 75));
    const key = mapIndex + ':' + w + 'x' + h;
    if (thumbUrls[key] != null) return thumbUrls[key];
    const m = typeof MAPS !== 'undefined' ? MAPS[mapIndex] : null;
    let url = '';
    if (m && m.pts) { try { url = mapThumbCanvas(m, mapIndex, w, h).toDataURL(); } catch (err) { url = ''; } }
    thumbUrls[key] = url;
    return url;
  }
  function mapThumbCanvas(m, mi, w, h) {
    const c = newCanvas(w, h), g = c.getContext('2d'), T = TILE, R = rng(9001 + mi * 7919);
    const theme = m.theme || 'park', TH = THEME[theme] || THEME.park;
    const g0 = (m.grass && m.grass[0]) || '#2f4d26', g1 = (m.grass && m.grass[1]) || shade(g0, -0.08), road = m.road || '#6b5638';
    const tc = (x, y) => [x * T + T / 2, y * T + T / 2];
    const rects = (list, fn) => { for (const r of list || []) fn(r[0] * T, r[1] * T, r[2] * T, r[3] * T); };
    g.scale(w / CW, h / CH);
    // ground: base colour, tonal patches, theme texture hints
    g.fillStyle = g0; g.fillRect(0, 0, CW, CH);
    g.fillStyle = shade(g1, -0.06);
    for (let i = 0; i < 26; i++) { g.globalAlpha = 0.4 + R() * 0.5; circle(g, R() * CW, R() * CH, 30 + R() * 70); }
    g.globalAlpha = 1;
    if (TH.ground === 'court' || TH.ground === 'plaza' || TH.ground === 'slate' || TH.ground === 'hall') { // flagstone / plank grid
      g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 4;
      for (let x = 0; x <= CW; x += T * (TH.ground === 'hall' ? 1 : 2)) line(g, x, 0, x, CH);
      if (TH.ground !== 'hall') for (let y = 0; y <= CH; y += T * 2) line(g, 0, y, CW, y);
    } else if (TH.forest || TH.wild || theme === 'park') { // tree clumps along the edges
      g.fillStyle = shade(g0, -0.3);
      for (let i = 0; i < (TH.forest ? 34 : 16); i++) {
        const ex = R() < 0.5, x = ex ? (R() < 0.5 ? R() * 120 : CW - R() * 120) : R() * CW, y = ex ? R() * CH : (R() < 0.5 ? R() * 70 : CH - R() * 70);
        circle(g, x, y, 24 + R() * 26);
      }
    }
    if (m.stands) { g.fillStyle = 'rgba(150,40,40,.7)'; g.fillRect(0, 0, CW, 26); g.fillStyle = 'rgba(40,70,160,.7)'; g.fillRect(0, CH - 26, CW, 26); }
    // water, channels, chasm, fountain, rail
    rects(m.water, (x, y, rw, rh) => { g.fillStyle = '#1e4a6a'; g.fillRect(x, y, rw, rh); g.fillStyle = 'rgba(150,200,240,.35)'; for (let i = 0; i < rw * rh / 4000; i++) g.fillRect(x + R() * (rw - 26), y + R() * rh, 26, 5); });
    rects(m.channels, (x, y, rw, rh) => { g.fillStyle = '#1f4a42'; g.fillRect(x, y, rw, rh); g.fillStyle = 'rgba(140,220,190,.3)'; g.fillRect(x + 8, y + 8, Math.max(4, rw - 16), Math.max(4, rh - 16)); });
    rects(m.chasm, (x, y, rw, rh) => { g.fillStyle = '#07060a'; g.fillRect(x, y, rw, rh); g.fillStyle = 'rgba(140,130,120,.55)'; g.fillRect(x, y, 7, rh); g.fillRect(x + rw - 7, y, 7, rh); });
    if (m.fountain) { const [fx, fy, fw, fh] = m.fountain, x = (fx + fw / 2) * T, y = (fy + fh / 2) * T; g.fillStyle = '#a8a298'; circle(g, x, y, fw * T * 0.5); g.fillStyle = '#3a7aa0'; circle(g, x, y, fw * T * 0.36); g.fillStyle = '#c8e8ff'; circle(g, x, y, 8); }
    if (m.rail) { // sleepers and two rails
      const y = m.rail.y * T + T / 2, x0 = m.rail.x0 * T, x1 = (m.rail.x1 + 1) * T;
      g.fillStyle = '#4a3a2a'; for (let x = x0; x < x1; x += 16) g.fillRect(x, y - 15, 8, 30);
      g.strokeStyle = '#c0c0c8'; g.lineWidth = 5; line(g, x0, y - 8, x1, y - 8); line(g, x0, y + 8, x1, y + 8);
    }
    // roads: every branch, a dark edge, the surface and a lighter crown
    const paths = [m.pts].concat(m.alt || []);
    const strokePath = pts => { g.beginPath(); pts.forEach((p, i) => { const q = tc(p[0], p[1]); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.stroke(); };
    g.lineJoin = 'miter'; g.lineCap = 'square';
    g.strokeStyle = shade(road, -0.45); g.lineWidth = T * 0.95; for (const p of paths) strokePath(p);
    g.strokeStyle = shade(road, 0.16); g.lineWidth = T * 0.74; for (const p of paths) strokePath(p);
    g.strokeStyle = shade(road, 0.32); g.lineWidth = T * 0.2; for (const p of paths) strokePath(p);
    if (m.chasm) { // covered bridges where the road crosses the chasm
      g.save(); g.beginPath(); rects(m.chasm, (x, y, rw, rh) => g.rect(x, y, rw, rh)); g.clip();
      g.strokeStyle = '#3a2a1a'; g.lineWidth = T * 1.05; for (const p of paths) strokePath(p);
      g.strokeStyle = '#9a7444'; g.lineWidth = T * 0.78; for (const p of paths) strokePath(p);
      g.restore();
    }
    if (m.hoops) { g.strokeStyle = '#f0c850'; g.lineWidth = 6; for (const hp of m.hoops) { const q = tc(hp[0], hp[1]); g.beginPath(); g.arc(q[0], q[1] - 6, 12, 0, TAU); g.stroke(); line(g, q[0], q[1] + 6, q[0], q[1] + 22); } }
    if (m.hut) { // Hagrid's hut: stone walls, a dark roof, a lit window
      const x = m.hut[0] * T, y = m.hut[1] * T;
      g.fillStyle = '#7a6a54'; g.fillRect(x + 8, y + 26, 64, 48); g.fillStyle = '#3a3030'; poly(g, [[x, y + 30], [x + 40, y + 2], [x + 80, y + 30]]);
      g.fillStyle = '#ffcf6a'; g.fillRect(x + 32, y + 46, 14, 14);
    }
    if (m.willow) { // the Whomping Willow: trunk and canopy
      const x = (m.willow[0] + 1) * T, y = (m.willow[1] + 1) * T;
      g.fillStyle = '#4a3420'; g.fillRect(x - 10, y - 4, 20, 34); g.fillStyle = '#2a4a1e'; circle(g, x, y - 10, 46);
      g.fillStyle = '#3e6a2a'; circle(g, x - 12, y - 18, 24); circle(g, x + 16, y - 6, 20);
    }
    if (m.rail) { // the scarlet Hogwarts Express waiting at the left end of the line
      const y = m.rail.y * T + T / 2, x = Math.max(m.rail.x0 * T + 50, 60);
      g.fillStyle = '#1a1a1a'; roundRect(g, x - 44, y - 26, 104, 42, 8); g.fill();
      g.fillStyle = '#b81c1c'; roundRect(g, x - 40, y - 22, 96, 34, 6); g.fill();
      g.fillStyle = '#1a1a1a'; g.fillRect(x + 34, y - 36, 12, 16); g.fillStyle = '#ffe9a0'; circle(g, x + 58, y - 6, 6);
    }
    // a soft night wash in the map's own tint, then the enemy entries and the goal
    if (m.night) { g.globalAlpha = 0.3; g.fillStyle = m.night; g.fillRect(0, 0, CW, CH); g.globalAlpha = 1; }
    const inside = p => [Math.max(0, Math.min(23, p[0])), Math.max(0, Math.min(14, p[1]))];
    const starts = {};
    for (const p of paths) {
      const s = inside(p[0]), k = s.join(',');
      if (starts[k]) continue;
      starts[k] = 1;
      const q = tc(s[0], s[1]);
      g.fillStyle = 'rgba(10,6,14,.85)'; circle(g, q[0], q[1], 34); g.fillStyle = '#e83a2a'; circle(g, q[0], q[1], 25); g.fillStyle = '#ffb0a0'; circle(g, q[0] - 7, q[1] - 7, 7);
    }
    const GS = 1.7, end = inside(m.pts[m.pts.length - 1]), gq = tc(end[0], end[1]), gx = Math.min(CW - 48 * GS, gq[0]), gy = Math.max(80 * GS, Math.min(CH - 40 * GS, gq[1]));
    g.globalCompositeOperation = 'lighter'; glow(g, gx, gy, 110 * GS, 'rgba(255,215,110,.95)', 0.85); g.globalCompositeOperation = 'source-over';
    g.save(); g.translate(gx, gy); g.scale(GS, GS); g.translate(-gx, -gy); // the goal is drawn big so it reads at node size
    g.fillStyle = 'rgba(10,6,14,.9)';
    const goal = m.goal || 'castle';
    if (goal === 'pub') { // the Hog's Head: a house with lit windows
      g.fillRect(gx - 34, gy - 22, 68, 54); poly(g, [[gx - 46, gy - 16], [gx, gy - 54], [gx + 46, gy - 16]]);
      g.fillStyle = '#7a5a3a'; g.fillRect(gx - 28, gy - 18, 56, 44); g.fillStyle = '#4a3020'; poly(g, [[gx - 37, gy - 18], [gx, gy - 47], [gx + 37, gy - 18]]);
      g.fillStyle = '#ffd070'; g.fillRect(gx - 18, gy - 8, 12, 12); g.fillRect(gx + 6, gy - 8, 12, 12);
    } else if (goal === 'hall') { // the Great Hall doors
      roundRect(g, gx - 34, gy - 42, 68, 78, 30); g.fill();
      g.fillStyle = '#8a5a2a'; roundRect(g, gx - 28, gy - 36, 56, 68, 26); g.fill();
      g.fillStyle = '#ffd070'; g.fillRect(gx - 2, gy - 32, 4, 64); circle(g, gx - 8, gy + 4, 4); circle(g, gx + 8, gy + 4, 4);
    } else { // the castle: two towers and a keep
      g.fillRect(gx - 42, gy - 30, 84, 62); g.fillRect(gx - 46, gy - 56, 26, 88); g.fillRect(gx + 20, gy - 56, 26, 88);
      g.fillStyle = '#b8b0a0'; g.fillRect(gx - 36, gy - 24, 72, 52); g.fillRect(gx - 40, gy - 50, 18, 78); g.fillRect(gx + 22, gy - 50, 18, 78);
      g.fillStyle = '#8a2a2a'; poly(g, [[gx - 44, gy - 50], [gx - 31, gy - 78], [gx - 18, gy - 50]]); poly(g, [[gx + 18, gy - 50], [gx + 31, gy - 78], [gx + 44, gy - 50]]);
      g.fillStyle = '#ffd070'; g.fillRect(gx - 8, gy - 2, 16, 30);
    }
    g.restore();
    g.setTransform(1, 0, 0, 1, 0, 0);
    // gimmick badge (bottom-left), only where the map has a live gimmick and the thumbnail is big enough
    const badge = m.willow ? 'willow' : theme === 'chamber' ? 'basilisk' : null;
    if (badge && h >= 40 && typeof ICON !== 'undefined' && ICON.has && ICON.has(badge)) {
      const s = Math.round(Math.min(w, h) * 0.32);
      g.fillStyle = 'rgba(10,6,14,.6)'; circle(g, s * 0.62 + 2, h - s * 0.62 - 2, s * 0.58);
      ICON.draw(g, badge, s * 0.62 + 2, h - s * 0.62 - 2, s * 0.9);
    }
    // frame
    g.strokeStyle = 'rgba(10,6,14,.9)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
    g.strokeStyle = 'rgba(232,196,106,.55)'; g.lineWidth = 1; g.strokeRect(2.5, 2.5, w - 5, h - 5);
    return c;
  }

  /* ---------- v2.0 map gimmicks (state: B.gm and B.nests, built by gimmickInit / tickGimmick in index.html) ----------
   * drawGimmickUnder: the ground layer (telegraph strips and rings, light pools, bog, flood, vines, gates, nests, boats),
   * drawn before the depth-sorted scene; drawGimmickOver: things in the air (fog, car, boulder, stag, goats, thestrals,
   * bludgers, Snitch, tentacle, bursts), drawn after it. Sprites are built once (gmSpr); a frame is drawImage + strokes.
   * Colours: gold = helps the player, cyan = holds / slows the enemies, red = hurts the player. */
  const gmCache = {};
  function gmSpr(key, w, h, fn) {
    let c = gmCache[key]; if (c) return c;
    c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); fn(c.getContext('2d'), c.width, c.height);
    gmCache[key] = c; return c;
  }
  const GM_GOLD = '#ffd36a', GM_CYAN = '#8fe0ff', GM_RED = '#ff5a4a', GM_VIOLET = '#d6a8ff';
  function gmIcon(g, name, x, y, s, ring) {
    g.fillStyle = 'rgba(14,10,20,.72)'; circle(g, x, y, s * 0.62);
    if (ring) { g.strokeStyle = ring; g.lineWidth = 2; g.beginPath(); g.arc(x, y, s * 0.62, 0, TAU); g.stroke(); }
    if (typeof ICON !== 'undefined' && ICON.has && ICON.has(name)) ICON.draw(g, name, x, y, s * 0.82);
  }
  // A road stretch telegraph: tinted strip with a marching dashed border
  function gmStrip(g, s, col, a, time) {
    if (!(a > 0)) return;
    g.save(); g.globalAlpha = Math.min(0.5, a); g.fillStyle = col; g.fillRect(s.x0 + 3, s.y0 + 3, s.x1 - s.x0 - 6, s.y1 - s.y0 - 6);
    g.globalAlpha = Math.min(1, a * 2.4); g.strokeStyle = col; g.lineWidth = 3; g.setLineDash([10, 7]); g.lineDashOffset = -time * 40;
    g.strokeRect(s.x0 + 3, s.y0 + 3, s.x1 - s.x0 - 6, s.y1 - s.y0 - 6); g.restore();
  }
  function gmRing(g, x, y, r, col, a, time, fill) {
    if (!(a > 0)) return;
    g.save(); g.globalAlpha = Math.min(1, a);
    if (fill) { g.fillStyle = col; g.globalAlpha = Math.min(0.35, a * 0.4); circle(g, x, y, r); g.globalAlpha = Math.min(1, a); }
    g.strokeStyle = col; g.lineWidth = 2.5; g.setLineDash([9, 7]); g.lineDashOffset = -time * 30;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); g.restore();
  }
  // Warning strength: pulses faster and stronger as the warning runs out
  const gmWarnA = (G, time) => G.warn > 0 ? 0.22 + 0.14 * Math.sin(time * (10 + 10 * (1 - G.warn / G.warnMax))) + 0.3 * (1 - G.warn / G.warnMax) : 0;
  function gmPool(r, style) {
    return gmSpr('pool' + r + style, r * 2, r * 2, (g, w) => {
      const gr = g.createRadialGradient(r, r, 0, r, r, r);
      const c = style === 'pumpkin' ? '255,150,40' : '255,220,140';
      gr.addColorStop(0, `rgba(${c},.55)`); gr.addColorStop(0.6, `rgba(${c},.22)`); gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    });
  }
  function gmFog(r) {
    return gmSpr('fog' + r, r * 2.6, r * 2.6, (g, w) => {
      const c = w / 2;
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * TAU, d = i ? r * 0.55 : 0, x = c + Math.cos(a) * d, y = c + Math.sin(a) * d * 0.7, rr = r * (i ? 0.75 : 1.05);
        const gr = g.createRadialGradient(x, y, 0, x, y, rr);
        gr.addColorStop(0, 'rgba(214,222,232,.42)'); gr.addColorStop(0.7, 'rgba(190,200,215,.2)'); gr.addColorStop(1, 'rgba(190,200,215,0)');
        g.fillStyle = gr; g.fillRect(0, 0, w, w);
      }
    });
  }
  const gmWeb = () => gmSpr('web', 46, 42, g => {
    g.translate(23, 21); g.strokeStyle = 'rgba(236,236,240,.9)'; g.lineWidth = 1.2;
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + 0.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 22, Math.sin(a) * 19); g.stroke(); }
    for (let r = 5; r <= 20; r += 5) {
      g.beginPath();
      for (let i = 0; i <= 8; i++) { const a = i / 8 * TAU + 0.2, x = Math.cos(a) * r, y = Math.sin(a) * r * 0.86; i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.fillStyle = 'rgba(240,240,245,.25)'; ellipse(g, 0, 0, 20, 17);
  });
  const gmRubble = () => gmSpr('rubble', 46, 40, g => {
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 23, 27, 20, 9);
    const st = [[12, 24, 8, 6, '#77706a'], [30, 25, 9, 7, '#6a645e'], [21, 18, 9, 7, '#8a837a'], [36, 18, 5, 4, '#7d766e'], [9, 16, 5, 4, '#857e75'], [22, 29, 6, 4, '#605a54']];
    for (const [x, y, rx, ry, c] of st) { g.fillStyle = c; ellipse(g, x, y, rx, ry); g.fillStyle = 'rgba(255,255,255,.14)'; ellipse(g, x - rx * 0.3, y - ry * 0.35, rx * 0.45, ry * 0.35); }
    g.strokeStyle = '#4a3420'; g.lineWidth = 2; g.beginPath(); g.moveTo(14, 12); g.lineTo(32, 30); g.stroke(); // a broken plank
  });
  const gmNest = () => gmSpr('nest', 40, 36, g => {
    g.fillStyle = 'rgba(0,0,0,.32)'; ellipse(g, 20, 29, 17, 6);
    g.strokeStyle = 'rgba(230,230,235,.55)'; g.lineWidth = 1;
    for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(20, 18); g.lineTo(4 + i * 5.3, 30 - (i % 2) * 6); g.stroke(); }
    for (const [x, y, r] of [[13, 22, 7], [26, 22, 7], [20, 15, 8], [18, 25, 6]]) {
      g.fillStyle = '#d8d2bc'; circle(g, x, y, r); g.fillStyle = 'rgba(120,110,80,.35)'; circle(g, x + 2, y + 2, r * 0.55); g.fillStyle = 'rgba(255,255,255,.45)'; circle(g, x - 2, y - 2, r * 0.3);
    }
  });
  const gmGoat = () => gmSpr('goat', 26, 22, g => {
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 13, 19, 9, 3);
    g.fillStyle = '#efe9dc'; ellipse(g, 12, 11, 8, 5); g.fillRect(6, 13, 2, 6); g.fillRect(16, 13, 2, 6);
    g.fillStyle = '#e4dccb'; ellipse(g, 20, 8, 4, 3.4);
    g.strokeStyle = '#8a7a60'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(19, 5); g.quadraticCurveTo(17, 1, 14, 3); g.stroke();
    g.fillStyle = '#3a3026'; circle(g, 21.5, 7.5, 0.9); g.fillStyle = '#c8bca4'; g.beginPath(); g.moveTo(22, 10); g.lineTo(23, 13); g.lineTo(21, 11); g.fill();
  });
  const gmCar = () => gmSpr('car', 66, 34, g => {
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 33, 29, 28, 5);
    g.fillStyle = '#1e1e22'; circle(g, 16, 24, 5); circle(g, 50, 24, 5);
    g.fillStyle = '#5fb7c8'; roundRect(g, 4, 12, 58, 13, 5); g.fill();
    g.fillStyle = '#4c9fb0'; roundRect(g, 16, 3, 32, 12, 5); g.fill();
    g.fillStyle = '#cfefff'; g.fillRect(19, 6, 12, 7); g.fillRect(33, 6, 12, 7);
    g.fillStyle = '#fff6b0'; circle(g, 60, 16, 2.6);
    g.fillStyle = '#e8e8e8'; g.fillRect(2, 18, 4, 3); g.fillRect(60, 19, 4, 2);
  });
  const gmBoulder = () => gmSpr('boulder', 36, 36, g => {
    g.fillStyle = '#7b736a'; circle(g, 18, 18, 15); g.fillStyle = '#958c80'; circle(g, 14, 14, 9);
    g.strokeStyle = '#4f4943'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(8, 20); g.lineTo(16, 17); g.lineTo(20, 26); g.moveTo(22, 8); g.lineTo(26, 16); g.stroke();
  });
  const gmStag = () => gmSpr('stag', 50, 44, g => {
    g.fillStyle = 'rgba(220,240,255,.95)';
    ellipse(g, 22, 26, 13, 6.5); g.fillRect(12, 28, 2.4, 13); g.fillRect(17, 29, 2.4, 12); g.fillRect(27, 29, 2.4, 12); g.fillRect(32, 28, 2.4, 13);
    poly(g, [[31, 23], [38, 12], [43, 13], [36, 26]]); ellipse(g, 42, 12, 5, 3.4);
    g.strokeStyle = 'rgba(220,240,255,.95)'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(40, 9); g.lineTo(36, 1); g.moveTo(38, 5); g.lineTo(33, 4); g.moveTo(43, 9); g.lineTo(46, 1); g.moveTo(45, 5); g.lineTo(49, 3); g.stroke();
  });
  const gmThestral = () => gmSpr('thestral', 56, 36, g => {
    g.fillStyle = '#1a1820';
    poly(g, [[22, 18], [6, 2], [16, 16], [2, 14], [18, 22]]); poly(g, [[30, 18], [48, 3], [38, 17], [54, 16], [34, 23]]); // leathery wings
    ellipse(g, 27, 22, 11, 5); poly(g, [[35, 20], [44, 13], [47, 15], [38, 24]]); ellipse(g, 46, 14, 4, 2.6);
    g.fillRect(20, 24, 1.8, 9); g.fillRect(32, 24, 1.8, 9);
    g.fillStyle = '#e8f4ff'; circle(g, 47, 13.4, 0.9);
  });
  const gmCrate = () => gmSpr('crate', 34, 32, g => {
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 17, 28, 15, 4);
    g.fillStyle = '#8a5a2a'; g.fillRect(4, 12, 26, 16); g.strokeStyle = '#5a3a1a'; g.lineWidth = 1.5; g.strokeRect(4, 12, 26, 16);
    g.beginPath(); g.moveTo(4, 12); g.lineTo(30, 28); g.stroke();
    const rk = [['#ff5a5a', 9], ['#ffd040', 15], ['#60d0ff', 21], ['#a0ff70', 26]];
    for (const [c, x] of rk) { g.fillStyle = c; g.fillRect(x - 2, 3, 4, 10); poly(g, [[x - 2.5, 3], [x, -1], [x + 2.5, 3]]); }
  });
  const gmBoat = () => gmSpr('boat', 46, 22, g => {
    g.fillStyle = 'rgba(20,40,60,.35)'; ellipse(g, 23, 17, 22, 5);
    g.fillStyle = '#6a4424'; g.beginPath(); g.moveTo(2, 9); g.lineTo(44, 9); g.quadraticCurveTo(40, 19, 30, 19); g.lineTo(14, 19); g.quadraticCurveTo(5, 18, 2, 9); g.fill();
    g.fillStyle = '#8a5c34'; g.fillRect(4, 8, 38, 3); g.fillStyle = '#ffd070'; circle(g, 40, 5, 2.2); g.fillRect(39.4, 5, 1.2, 4); // a lantern on the bow
  });
  const gmGrate = () => gmSpr('grate', 34, 22, g => { // a drain mouth in the floor (the Chamber's pipes)
    g.fillStyle = '#3a3630'; ellipse(g, 17, 11, 16, 10); g.fillStyle = '#0c0a0e'; ellipse(g, 17, 11, 12, 7);
    g.strokeStyle = '#6e665a'; g.lineWidth = 2; g.beginPath();
    for (let i = -2; i <= 2; i++) { g.moveTo(17 + i * 4.5, 5); g.lineTo(17 + i * 4.5, 17); }
    g.stroke(); g.strokeStyle = 'rgba(140,200,120,.35)'; g.lineWidth = 1; g.beginPath(); g.ellipse(17, 11, 13, 8, 0, 0, TAU); g.stroke();
  });
  const gmFrame = () => gmSpr('frame', 30, 38, g => { // a gilded portrait frame with a painted sitter
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 15, 35, 11, 3);
    g.fillStyle = '#b8862e'; g.fillRect(1, 1, 28, 32); g.fillStyle = '#ffd36a'; g.fillRect(2, 2, 26, 2); g.fillRect(2, 2, 2, 30);
    g.fillStyle = '#2a3a2a'; g.fillRect(5, 5, 20, 24);
    g.fillStyle = '#6a2a3a'; g.beginPath(); g.moveTo(7, 29); g.quadraticCurveTo(15, 17, 23, 29); g.fill();
    g.fillStyle = '#e8c8a0'; circle(g, 15, 15, 4.2); g.fillStyle = '#4a3020'; g.fillRect(10.8, 10, 8.4, 3);
    g.strokeStyle = '#7a5418'; g.lineWidth = 1; g.strokeRect(1.5, 1.5, 27, 31);
  });
  const gmSteps = () => gmSpr('steps', 28, 30, g => { // a short flight of the moving stairs
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 14, 27, 12, 3);
    for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#8a8276' : '#a39a8c'; g.fillRect(3 + i * 3, 22 - i * 6, 22 - i * 3, 6); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(3 + i * 3, 22 - i * 6, 22 - i * 3, 1.5); }
    g.strokeStyle = '#5a4a32'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(3, 27); g.lineTo(12, 3); g.stroke();
  });
  const gmPot = () => gmSpr('pot', 34, 40, g => { // a greenhouse pot with a mandrake's tufted leaves
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 17, 36, 13, 4);
    g.fillStyle = '#4f9a2e';
    for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i - 2) * 0.42; g.beginPath(); g.ellipse(17 + Math.cos(a) * 7, 13 + Math.sin(a) * 7, 3.4, 8, a + Math.PI / 2, 0, TAU); g.fill(); }
    g.fillStyle = '#7ccf48'; g.beginPath(); g.ellipse(17, 7, 2.4, 6, 0, 0, TAU); g.fill();
    g.fillStyle = '#b4582c'; g.beginPath(); g.moveTo(5, 18); g.lineTo(29, 18); g.lineTo(25, 36); g.lineTo(9, 36); g.closePath(); g.fill();
    g.fillStyle = '#d0703a'; g.fillRect(3, 16, 28, 5); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(8, 22, 3, 12);
    g.fillStyle = '#5a3a20'; ellipse(g, 17, 17, 11, 2);
  });
  /* v2.0 art phase: props of the new kinds (floo, dementor_pit, timeroom, knife, fire_breath) and of the skins */
  const gmHearth = () => gmSpr('hearth', 40, 44, g => { // a Ministry floo fireplace: dark marble, gold trim
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 20, 41, 18, 3.5);
    g.fillStyle = '#20262e'; g.fillRect(3, 6, 34, 35); g.fillStyle = '#2e3842'; g.fillRect(3, 6, 4, 35);
    g.fillStyle = '#c9a24a'; g.fillRect(1, 3, 38, 4); g.fillRect(1, 38, 38, 3);
    g.fillStyle = '#07080a'; g.beginPath(); g.moveTo(10, 38); g.lineTo(10, 18); g.quadraticCurveTo(20, 9, 30, 18); g.lineTo(30, 38); g.closePath(); g.fill();
    g.fillStyle = '#3a2a1a'; g.fillRect(12, 34, 16, 3);
  });
  const gmPit = () => gmSpr('pit', 52, 34, g => { // the dementor pit: a black shaft with a frosted rim
    g.fillStyle = '#3a3e46'; ellipse(g, 26, 17, 24, 14); g.fillStyle = '#5a606a'; ellipse(g, 24, 15, 22, 12);
    g.fillStyle = '#05060a'; ellipse(g, 26, 18, 17, 9.5);
    g.strokeStyle = 'rgba(200,225,255,.45)'; g.lineWidth = 1.2; g.beginPath(); g.ellipse(26, 18, 18, 10.5, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.fillStyle = 'rgba(220,235,255,.5)'; for (let i = 0; i < 7; i++) { const a = Math.PI * (1.05 + i * 0.13); circle(g, 26 + Math.cos(a) * 21, 17 + Math.sin(a) * 12, 1.2); }
  });
  const gmBellJar = () => gmSpr('belljar', 34, 46, g => { // the Time Room's bell jar on a brass stand
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 17, 43, 14, 3);
    g.fillStyle = '#8a6a2a'; g.fillRect(6, 36, 22, 6); g.fillStyle = '#c9a24a'; g.fillRect(4, 34, 26, 3);
    g.fillStyle = 'rgba(200,230,255,.22)'; g.beginPath(); g.moveTo(7, 34); g.lineTo(7, 14); g.quadraticCurveTo(17, 0, 27, 14); g.lineTo(27, 34); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(230,245,255,.6)'; g.lineWidth = 1; g.stroke();
    g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(10, 14, 1.6, 16);
    g.fillStyle = '#e8d8a0'; circle(g, 17, 24, 3); // the hummingbird's egg
  });
  const gmDragonHead = () => gmSpr('dhead', 48, 40, g => { // a chained Hungarian Horntail's head at the roadside
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 24, 37, 20, 3.5);
    g.fillStyle = '#2a2a24'; poly(g, [[6, 36], [10, 18], [22, 12], [40, 16], [46, 22], [40, 28], [24, 30], [14, 36]]);
    g.fillStyle = '#3c3a30'; poly(g, [[10, 18], [22, 12], [40, 16], [24, 20]]);
    g.fillStyle = '#1a1a14'; poly(g, [[26, 24], [46, 22], [40, 28]]); // the jaw
    g.fillStyle = '#c8a050'; poly(g, [[18, 13], [14, 2], [22, 12]]); poly(g, [[26, 12], [26, 1], [30, 13]]); // horns
    g.fillStyle = '#ffcc30'; circle(g, 32, 17, 1.6); g.fillStyle = '#000'; g.fillRect(31.6, 15.8, 0.8, 2.4);
    g.strokeStyle = '#8a8a90'; g.lineWidth = 2; g.setLineDash([3, 2]); g.beginPath(); g.moveTo(12, 30); g.lineTo(2, 38); g.stroke(); g.setLineDash([]); // the chain
  });
  const gmDagger = () => gmSpr('dagger', 30, 10, g => { // Bellatrix's silver knife
    g.fillStyle = '#e8ecf4'; poly(g, [[10, 3], [27, 4.5], [30, 5], [27, 5.5], [10, 7]]);
    g.fillStyle = '#9aa2b4'; poly(g, [[10, 5], [30, 5], [27, 5.5], [10, 7]]);
    g.fillStyle = '#3a2a3a'; g.fillRect(2, 3.6, 7, 2.8); g.fillStyle = '#8a7a9a'; g.fillRect(8, 1.5, 2, 7);
  });
  const gmLift = () => gmSpr('lift', 46, 46, g => { // a Ministry lift cage: gilded grille
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 23, 43, 20, 3.5);
    g.fillStyle = '#3a2a14'; g.fillRect(3, 4, 40, 38); g.fillStyle = '#c9a24a'; g.fillRect(1, 2, 44, 4); g.fillRect(1, 40, 44, 3);
    g.strokeStyle = '#e8c46a'; g.lineWidth = 1.6; g.beginPath();
    for (let x = 6; x <= 40; x += 5) { g.moveTo(x, 6); g.lineTo(x, 40); }
    for (let x = 6; x < 40; x += 10) { g.moveTo(x, 23); g.lineTo(x + 5, 18); g.lineTo(x + 10, 23); g.lineTo(x + 5, 28); g.closePath(); }
    g.stroke();
  });
  const gmIronGate = () => gmSpr('irongate', 46, 46, g => { // the manor's wrought-iron gate leaf
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 23, 43, 20, 3.5);
    g.strokeStyle = '#141418'; g.lineWidth = 2; g.beginPath();
    for (let x = 5; x <= 41; x += 6) { g.moveTo(x, 42); g.lineTo(x, 8); }
    g.moveTo(3, 38); g.lineTo(43, 38); g.moveTo(3, 16); g.lineTo(43, 16); g.stroke();
    g.fillStyle = '#141418'; for (let x = 5; x <= 41; x += 6) poly(g, [[x - 2, 9], [x, 3], [x + 2, 9]]);
    g.strokeStyle = '#2a2a30'; g.lineWidth = 1.4; g.beginPath(); g.arc(23, 27, 6, 0, TAU); g.stroke();
    g.fillStyle = '#4a7a4a'; circle(g, 23, 27, 1.6); // a small serpent boss
  });
  const gmMemo = () => gmSpr('memo', 22, 14, g => { // a lilac paper aeroplane memo
    g.fillStyle = '#d8c8f0'; poly(g, [[1, 7], [21, 2], [8, 9]]); g.fillStyle = '#b8a4dc'; poly(g, [[8, 9], [21, 2], [10, 13]]);
    g.strokeStyle = '#8a74b0'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(8, 9); g.lineTo(21, 2); g.stroke();
  });
  const gmRoundDoor = () => gmSpr('rdoor', 30, 38, g => { // a door of the Department of Mysteries' round room
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 15, 35, 12, 3);
    g.fillStyle = '#0c0e14'; g.fillRect(3, 4, 24, 31); g.fillStyle = '#1c2230'; g.fillRect(5, 6, 20, 27);
    g.strokeStyle = '#4a6aa8'; g.lineWidth = 1.2; g.strokeRect(5, 6, 20, 27);
    g.fillStyle = '#9ab8ff'; circle(g, 21, 20, 1.4);
  });
  const gmShelf = () => gmSpr('shelf', 44, 46, g => { // a towering shelf of prophecy orbs
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 22, 43, 20, 3.5);
    g.fillStyle = '#1a1c24'; g.fillRect(4, 2, 36, 40); g.fillStyle = '#2c3040';
    for (let y = 10; y < 42; y += 10) g.fillRect(4, y, 36, 2);
    for (let y = 8; y < 42; y += 10) for (let x = 9; x < 40; x += 7) { g.fillStyle = 'rgba(150,190,255,.75)'; circle(g, x, y - 1, 2.4); g.fillStyle = 'rgba(255,255,255,.7)'; circle(g, x - 0.8, y - 1.8, 0.7); }
  });
  const gmVeilArch = () => gmSpr('veil', 56, 64, g => { // the archway with the veil, on its stone dais
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 28, 60, 26, 4);
    g.fillStyle = '#4a4a50'; g.fillRect(4, 54, 48, 6); g.fillStyle = '#5c5c62'; g.fillRect(8, 50, 40, 5);
    g.fillStyle = '#3a3a40'; g.fillRect(9, 10, 6, 41); g.fillRect(41, 10, 6, 41);
    g.beginPath(); g.moveTo(9, 12); g.quadraticCurveTo(28, -4, 47, 12); g.lineTo(41, 14); g.quadraticCurveTo(28, 3, 15, 14); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(10, 14, 2, 36);
  });
  const gmPeacock = () => gmSpr('peacock', 30, 24, g => { // a white peacock of the manor garden
    g.fillStyle = 'rgba(0,0,0,.25)'; ellipse(g, 14, 22, 11, 2.5);
    g.fillStyle = '#e8ecf0'; g.beginPath(); g.moveTo(2, 18); g.quadraticCurveTo(0, 8, 8, 6); g.lineTo(14, 16); g.closePath(); g.fill(); // the train
    g.fillStyle = '#f8fafc'; ellipse(g, 16, 15, 6, 4); g.fillRect(19, 6, 2.4, 9); circle(g, 21, 6, 2.4);
    g.fillStyle = '#c8ccd4'; for (let i = 0; i < 3; i++) circle(g, 4 + i * 3, 12 - i * 2, 1);
    g.strokeStyle = '#f8fafc'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(21, 4); g.lineTo(20, 1); g.moveTo(21.6, 4); g.lineTo(23, 1.4); g.stroke();
    g.fillStyle = '#d8a040'; poly(g, [[23, 6], [26, 6.6], [23, 7.4]]); g.fillStyle = '#c8a070'; g.fillRect(14, 18, 1, 4); g.fillRect(17, 18, 1, 4);
  });
  const gmChandelier = () => gmSpr('chand', 46, 44, g => { // the Malfoys' crystal chandelier
    g.strokeStyle = '#c9a24a'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(23, 0); g.lineTo(23, 14); g.stroke();
    g.fillStyle = '#c9a24a'; ellipse(g, 23, 20, 18, 4); g.fillStyle = '#e8c46a'; ellipse(g, 23, 18.5, 16, 2.5);
    g.fillStyle = 'rgba(210,235,255,.85)'; for (let i = 0; i < 9; i++) { const x = 7 + i * 4; poly(g, [[x - 1.2, 22], [x, 30 + (i % 2) * 4], [x + 1.2, 22]]); }
    g.fillStyle = '#f4ecd8'; for (let i = 0; i < 5; i++) g.fillRect(8 + i * 7, 10, 2, 7);
    g.fillStyle = '#ffd770'; for (let i = 0; i < 5; i++) circle(g, 9 + i * 7, 8.6, 1.3);
  });
  const gmCart = () => gmSpr('minecart', 50, 30, g => { // a runaway mine cart with a lamp
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 25, 27, 22, 3.5);
    g.fillStyle = '#4a3a2a'; poly(g, [[4, 6], [46, 6], [42, 22], [8, 22]]); g.fillStyle = '#6a5038'; g.fillRect(4, 6, 42, 3);
    g.strokeStyle = '#2a2018'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(18, 7); g.lineTo(17, 22); g.moveTo(32, 7); g.lineTo(33, 22); g.stroke();
    g.fillStyle = '#1a1a1e'; circle(g, 14, 24, 4); circle(g, 36, 24, 4); g.fillStyle = '#888'; circle(g, 14, 24, 1.3); circle(g, 36, 24, 1.3);
    g.fillStyle = '#5a5a60'; ellipse(g, 20, 6, 7, 3); ellipse(g, 31, 5, 6, 3); // ore heaped in it
    g.fillStyle = '#ffe680'; circle(g, 46, 9, 2.4);
  });
  const gmDobby = () => gmSpr('dobby', 30, 34, g => { // Dobby, in his pillowcase, with a sock
    g.fillStyle = '#e8e0d0'; poly(g, [[10, 16], [20, 16], [21, 28], [9, 28]]); g.fillStyle = 'rgba(90,70,40,.25)'; poly(g, [[15, 16], [20, 16], [21, 28], [16, 28]]);
    g.fillStyle = '#c8b8a0'; circle(g, 15, 11, 5); poly(g, [[11, 10], [1, 6], [11, 13]]); poly(g, [[19, 10], [29, 6], [19, 13]]);
    g.fillStyle = '#7ab0e0'; circle(g, 13, 10.5, 1.8); circle(g, 17.4, 10.5, 1.8); g.fillStyle = '#102030'; circle(g, 13.3, 10.8, 0.8); circle(g, 17.6, 10.8, 0.8);
    g.strokeStyle = '#b8a890'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(12, 28); g.lineTo(11, 33); g.moveTo(18, 28); g.lineTo(19, 33); g.stroke();
    g.fillStyle = '#c83a3a'; poly(g, [[21, 18], [27, 17], [27, 22], [24, 23]]); g.fillStyle = '#f0f0f0'; g.fillRect(21, 17, 6, 1.6); // the sock
  });
  // A Time Room clock face whose hand runs slow (blue), fast (red) or normal
  function gmClock(g, x, y, r, rate, time) {
    g.fillStyle = 'rgba(14,10,20,.75)'; circle(g, x, y, r + 2);
    g.fillStyle = '#f2e6c4'; circle(g, x, y, r); g.strokeStyle = '#c9a24a'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
    g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.6; g.lineCap = 'round';
    const a = time * rate; line(g, x, y, x + Math.sin(a) * r * 0.8, y - Math.cos(a) * r * 0.8); line(g, x, y, x + Math.sin(a / 12) * r * 0.5, y - Math.cos(a / 12) * r * 0.5);
    g.lineCap = 'butt';
  }
  // A short arrow from the fork towards a point on one of the roads
  function gmArrow(g, a, b, col, alpha, time, dash) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x), L = Math.min(72, Math.hypot(b.x - a.x, b.y - a.y)), ex = a.x + Math.cos(ang) * L, ey = a.y + Math.sin(ang) * L;
    g.save(); g.globalAlpha = alpha; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 5; g.lineCap = 'round';
    if (dash) { g.setLineDash([8, 6]); g.lineDashOffset = -time * 30; }
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(ex - Math.cos(ang) * 8, ey - Math.sin(ang) * 8); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.moveTo(ex + Math.cos(ang) * 4, ey + Math.sin(ang) * 4); g.lineTo(ex - Math.cos(ang - 0.6) * 12, ey - Math.sin(ang - 0.6) * 12); g.lineTo(ex - Math.cos(ang + 0.6) * 12, ey - Math.sin(ang + 0.6) * 12); g.closePath(); g.fill();
    g.restore();
  }
  function gmFlame(r) { // the Fiendfyre blob: a hot core inside a ring of soft flame
    return gmSpr('flame' + r, r * 2.4, r * 2.4, (g, w) => {
      const c = w / 2;
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU, d = i ? r * 0.5 : 0, x = c + Math.cos(a) * d, y = c + Math.sin(a) * d * 0.6, rr = r * (i ? 0.7 : 1);
        const gr = g.createRadialGradient(x, y, 0, x, y, rr);
        gr.addColorStop(0, 'rgba(255,220,120,.5)'); gr.addColorStop(0.45, 'rgba(255,110,30,.32)'); gr.addColorStop(1, 'rgba(160,30,10,0)');
        g.fillStyle = gr; g.fillRect(0, 0, w, w);
      }
    });
  }
  // The bog of a mire level, once into one transparent layer (tiles at G.tiles)
  function gmTileLayer(G, key, fill, deco) {
    if (G[key]) return G[key];
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    for (const p of G.tiles) { g.fillStyle = fill; roundRect(g, p.x - 19, p.y - 19, 38, 38, 8); g.fill(); if (deco) deco(g, p); }
    G[key] = c; return c;
  }
  function gmGate(g, gt, time, uses) {
    const x = gt.x, y = gt.y, v = gt.vert, a = gt.shut > 0;
    const px = v ? 0 : 21, py = v ? 21 : 0; // v: the gate crosses a horizontal road (posts above and below it)
    if (a) { // shut: a plank gate across the road
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(v ? x - 3 : x - 21, v ? y - 19 : y + 2, v ? 10 : 42, v ? 40 : 6);
      g.fillStyle = '#7a5430'; g.fillRect(v ? x - 5 : x - 21, v ? y - 21 : y - 14, v ? 10 : 42, v ? 40 : 16);
      g.strokeStyle = '#4a3018'; g.lineWidth = 1.5; g.beginPath();
      if (v) for (let i = 1; i < 5; i++) { g.moveTo(x - 5, y - 21 + i * 8); g.lineTo(x + 5, y - 21 + i * 8); }
      else for (let i = 1; i < 6; i++) { g.moveTo(x - 21 + i * 7, y - 14); g.lineTo(x - 21 + i * 7, y + 2); }
      g.stroke();
      g.strokeStyle = '#c8a060'; g.lineWidth = 2; g.beginPath(); // the diagonal brace
      if (v) { g.moveTo(x, y - 20); g.lineTo(x, y + 18); } else { g.moveTo(x - 20, y + 1); g.lineTo(x + 20, y - 13); }
      g.stroke();
    } else { // open: the two leaves swung back beside the road
      g.strokeStyle = '#8a6a44'; g.lineWidth = 3; g.beginPath();
      g.moveTo(x - px, y - py - 6); g.lineTo(x - px + (v ? 12 : 4), y - py - 6 + (v ? 3 : -8));
      g.moveTo(x + px, y + py - 6); g.lineTo(x + px + (v ? 12 : -4), y + py - 6 + (v ? -3 : -8));
      g.stroke();
    }
    g.fillStyle = '#3b2a1a';
    g.fillRect(x - px - 3, y - py - 14, 6, 18); g.fillRect(x + px - 3, y + py - 14, 6, 18);
    g.fillStyle = '#c8a060'; g.fillRect(x - px - 3, y - py - 16, 6, 3); g.fillRect(x + px - 3, y + py - 16, 6, 3);
    if (a) { g.strokeStyle = GM_CYAN; g.lineWidth = 3; g.beginPath(); g.arc(x, y - 4, 24, -Math.PI / 2, -Math.PI / 2 + TAU * gt.shut / gt.max); g.stroke(); }
    else if (uses > 0) { gmRing(g, x, y - 2, 22 + Math.sin(time * 5) * 2, GM_GOLD, 0.75, time); gmIcon(g, 'door', x, y - 34, 18, GM_GOLD); }
  }
  function drawGimmickUnder(g, B, time) {
    const G = B.gm; if (!G) return;
    const k = G.kind, wa = gmWarnA(G, time), s = G.seg;
    if (k === 'lamps') {
      for (const L of G.lamps) {
        const pool = gmPool(G.r, G.style || ''), fl = 0.85 + 0.15 * Math.sin(time * 7 + L.x);
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = fl; g.drawImage(pool, L.x - G.r, L.y - G.r); g.restore();
        if (G.style === 'pumpkin') { const by = L.y - 20 + Math.sin(time * 2 + L.x) * 3; gmIcon(g, 'pumpkin', L.x, by, 22); }
        else { g.fillStyle = '#2a2420'; g.fillRect(L.x - 1.5, L.y - 26, 3, 26); g.fillStyle = '#ffe2a0'; roundRect(g, L.x - 4, L.y - 32, 8, 8, 2); g.fill(); }
      }
    } else if (k === 'mire') {
      g.drawImage(gmTileLayer(G, 'layer', 'rgba(64,92,34,.78)', (q, p) => {
        q.fillStyle = 'rgba(28,44,22,.8)'; ellipse(q, p.x - 6, p.y + 4, 10, 5.5); ellipse(q, p.x + 8, p.y - 7, 7, 4);
        q.fillStyle = 'rgba(150,180,120,.35)'; ellipse(q, p.x - 8, p.y + 2, 4, 1.5);
        q.strokeStyle = '#6a7a30'; q.lineWidth = 1.5; q.beginPath(); // reeds on the edge
        for (let i = 0; i < 3; i++) { const rx = p.x + 12 - i * 4, ry = p.y + 16; q.moveTo(rx, ry); q.lineTo(rx + (i - 1) * 2, ry - 10 - i * 2); }
        q.stroke();
      }), 0, 0);
      g.fillStyle = 'rgba(160,190,110,.6)';
      for (let i = 0; i < G.tiles.length; i += 2) { const p = G.tiles[i], ph = (time * 0.7 + i * 0.37) % 1; circle(g, p.x + ((i * 13) % 20) - 10, p.y + ((i * 7) % 16) - 8, 1 + ph * 3); }
    } else if (k === 'tide') {
      if (G.flood && G.g.skin === 'ice') { // meltwater over cracked ice
        g.drawImage(gmTileLayer(G, 'layer', 'rgba(170,215,240,.45)', (q, p) => {
          q.strokeStyle = 'rgba(255,255,255,.7)'; q.lineWidth = 1; q.beginPath();
          q.moveTo(p.x - 14, p.y - 6); q.lineTo(p.x - 2, p.y + 1); q.lineTo(p.x + 6, p.y - 9); q.moveTo(p.x - 2, p.y + 1); q.lineTo(p.x + 4, p.y + 13); q.moveTo(p.x + 6, p.y - 9); q.lineTo(p.x + 15, p.y - 4); q.stroke();
        }), 0, 0);
        g.fillStyle = 'rgba(255,255,255,.55)';
        for (let i = 0; i < G.tiles.length; i++) { const p = G.tiles[i], ph = (time * 0.8 + i * 0.31) % 1; if (ph < 0.25) circle(g, p.x - 8 + (i * 7) % 16, p.y - 6 + (i * 5) % 12, 1.4); }
      } else if (G.flood) {
        g.drawImage(gmTileLayer(G, 'layer', 'rgba(50,110,170,.5)', null), 0, 0);
        g.strokeStyle = 'rgba(200,235,255,.5)'; g.lineWidth = 1.5;
        for (const p of G.tiles) { const o = Math.sin(time * 3 + p.x) * 4; g.beginPath(); g.moveTo(p.x - 14, p.y + o); g.quadraticCurveTo(p.x, p.y + o - 5, p.x + 14, p.y + o); g.stroke(); }
      } else if (wa) for (const p of G.tiles) { g.save(); g.globalAlpha = Math.min(1, wa * 2); g.strokeStyle = GM_CYAN; g.lineWidth = 3; g.setLineDash([8, 6]); g.strokeRect(p.x - 18, p.y - 18, 36, 36); g.restore(); }
    } else if (k === 'snare') {
      for (const n of G.sn) {
        if (n.clear > 0) { g.fillStyle = 'rgba(30,20,10,.45)'; ellipse(g, n.x, n.y + 4, 15, 8); continue; }
        const rdy = n.cd <= 0;
        g.strokeStyle = rdy ? '#3f8a2c' : '#2c5a20'; g.lineWidth = 3;
        for (let i = 0; i < 5; i++) {
          const a = i / 5 * TAU + Math.sin(time * 2 + i) * 0.3, r = rdy ? 16 : 11;
          g.beginPath(); g.moveTo(n.x, n.y + 4); g.quadraticCurveTo(n.x + Math.cos(a + 0.8) * r, n.y + 4 + Math.sin(a + 0.8) * r * 0.6, n.x + Math.cos(a) * r, n.y + 4 + Math.sin(a) * r * 0.55); g.stroke();
        }
      }
    } else if (k === 'gates') {
      const sk = G.g.skin;
      for (const gt of G.gates) {
        if (sk === 'lifts' || sk === 'gate') { // a lift's golden grille / the manor's iron gate: slides across when shut
          const shut = gt.shut > 0, x = gt.x, y = gt.y, spr = sk === 'lifts' ? gmLift() : gmIronGate();
          if (shut) g.drawImage(spr, x - (gt.vert ? 10 : 23), y - 34, gt.vert ? 20 : 46, 46);
          else { g.save(); g.globalAlpha = 0.8; if (gt.vert) g.drawImage(spr, x - 5, y - 60, 10, 30); else g.drawImage(spr, x - 36, y - 34, 12, 46); g.restore(); } // folded back beside the road
          if (shut) { g.strokeStyle = GM_CYAN; g.lineWidth = 3; g.beginPath(); g.arc(x, y - 4, 26, -Math.PI / 2, -Math.PI / 2 + TAU * gt.shut / gt.max); g.stroke(); }
          else if (G.uses > 0) { gmRing(g, x, y - 2, 22 + Math.sin(time * 5) * 2, GM_GOLD, 0.75, time); gmIcon(g, 'door', x, y - 44, 18, GM_GOLD); }
        } else gmGate(g, gt, time, G.uses);
      }
    } else if (k === 'caterwaul') {
      const rdy = !(G.cd > 0);
      gmRing(g, G.at.x, G.at.y, G.r, GM_VIOLET, rdy ? 0.35 + 0.1 * Math.sin(time * 3) : 0.15, time, rdy);
      gmIcon(g, 'horn', G.at.x, G.at.y, 20, rdy ? GM_VIOLET : null);
      if (!rdy) { g.strokeStyle = GM_VIOLET; g.lineWidth = 3; g.beginPath(); g.arc(G.at.x, G.at.y, 15, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - G.cd / G.cdMax)); g.stroke(); }
    } else if (k === 'shriek' || k === 'harp' || k === 'merfolk' || k === 'whirlpool' || k === 'tentacle') {
      const col = k === 'tentacle' && G.g.target === 'tower' ? GM_RED : k === 'shriek' ? GM_VIOLET : GM_CYAN;
      gmRing(g, G.at.x, G.at.y, G.r, col, 0.14 + wa, time, wa > 0);
      if (k === 'whirlpool' && G.g.skin === 'veil') { // the veiled arch instead of the water
        g.drawImage(gmVeilArch(), G.at.x - 28, G.at.y - 58);
        g.fillStyle = 'rgba(20,18,26,.82)'; g.beginPath(); g.moveTo(G.at.x - 13, G.at.y - 44);
        for (let i = 0; i <= 8; i++) g.lineTo(G.at.x - 13 + i * 3.25, G.at.y - 44 + Math.sin(time * 2 + i * 0.8) * 1.5);
        for (let i = 8; i >= 0; i--) g.lineTo(G.at.x - 13 + i * 3.25 + Math.sin(time * 1.6 + i) * (2 + (G.act > 0 ? 4 : 0)), G.at.y - 9);
        g.closePath(); g.fill();
      } else if (k === 'whirlpool' || k === 'tentacle' || k === 'merfolk') { // water rings
        g.strokeStyle = 'rgba(200,235,255,.45)'; g.lineWidth = 1.5;
        for (let i = 0; i < 3; i++) { const ph = (time * 0.6 + i / 3) % 1; g.globalAlpha = 1 - ph; g.beginPath(); g.ellipse(G.at.x, G.at.y, 6 + ph * 22, 3 + ph * 11, 0, 0, TAU); g.stroke(); }
        g.globalAlpha = 1;
      }
      if (!(k === 'whirlpool' && G.g.skin === 'veil')) gmIcon(g, { shriek:'ghost', harp:'note', merfolk:'note', whirlpool:'swirl', tentacle:'squid' }[k], G.at.x, G.at.y - (k === 'shriek' ? 0 : 0), 20, wa ? col : null);
      if (k === 'tentacle' && G.tw && G.warn > 0) gmRing(g, G.tw.x, G.tw.y, 26, GM_RED, 0.5 + wa, time, true);
    } else if (s && (k === 'ford' || k === 'boulder' || k === 'centaur' || k === 'stag' || k === 'goats' || k === 'fang' || k === 'thestrals' || k === 'fireworks')) {
      const col = k === 'goats' || k === 'fang' || k === 'thestrals' ? GM_CYAN : GM_GOLD;
      gmStrip(g, s, col, wa, time);
      if (k === 'fang' && G.act > 0) gmStrip(g, s, GM_CYAN, 0.16, time);
      if (wa && k === 'ford') { // headlights at the start of the stretch
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, wa * 1.6);
        const ang = Math.atan2(s.by - s.ay, s.bx - s.ax), gr = g.createRadialGradient(s.ax, s.ay, 0, s.ax, s.ay, 120);
        gr.addColorStop(0, 'rgba(255,250,200,.7)'); gr.addColorStop(1, 'rgba(255,250,200,0)'); g.fillStyle = gr;
        g.beginPath(); g.moveTo(s.ax, s.ay); g.arc(s.ax, s.ay, 120, ang - 0.32, ang + 0.32); g.closePath(); g.fill(); g.restore();
      }
      const ic = { ford:'speed', boulder:'giant', centaur:'centaur', stag:'stag', goats:'goat', fang:'dog', thestrals:'bat', fireworks:'fireworks' }[k];
      if (wa) gmIcon(g, ic, s.ax, s.ay - 30, 22, col);
      if (k === 'fang') { gmIcon(g, 'dog', G.dog.x, G.dog.y, 22, G.act > 0 || wa ? GM_CYAN : null); if (G.act > 0) { const ph = (time * 2) % 1; g.strokeStyle = GM_CYAN; g.globalAlpha = 1 - ph; g.lineWidth = 2; g.beginPath(); g.arc(G.dog.x, G.dog.y, 14 + ph * 30, 0, TAU); g.stroke(); g.globalAlpha = 1; } }
      if (k === 'fireworks') {
        const c = G.crate;
        if (G.g.skin === 'chandelier') { // hanging over the stretch until it is dropped
          if (G.uses > 0) { const sw = Math.sin(time * 1.4) * 2; g.drawImage(gmChandelier(), (s.ax + s.bx) / 2 - 23 + sw, (s.ay + s.by) / 2 - 70); g.save(); g.globalCompositeOperation = 'lighter'; glow(g, (s.ax + s.bx) / 2 + sw, (s.ay + s.by) / 2 - 58, 24, 'rgba(255,220,140,.8)', 0.5); g.restore(); }
          else { g.fillStyle = 'rgba(210,235,255,.6)'; for (let i = 0; i < 9; i++) circle(g, (s.ax + s.bx) / 2 - 16 + (i * 7) % 32, (s.ay + s.by) / 2 - 4 + (i * 5) % 10, 1.4); }
        } else g.drawImage(gmCrate(), c.x - 17, c.y - 20);
        if (G.uses > 0) { gmRing(g, c.x, c.y - 4, 22 + Math.sin(time * 5) * 2, GM_GOLD, 0.8, time); g.fillStyle = '#fff2c0'; g.font = 'bold 13px Georgia'; g.textAlign = 'center'; g.fillText('×' + G.uses, c.x + 20, c.y - 18); }
      }
    } else if (k === 'timeroom') {
      const fast = G.fast, on = G.act > 0, col = !on ? GM_GOLD : fast ? GM_RED : GM_CYAN;
      gmRing(g, G.at.x, G.at.y, G.r, col, on ? 0.45 : 0.14, time, on);
      g.drawImage(gmBellJar(), G.at.x - 17, G.at.y - 40);
      if (on) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, G.at.x, G.at.y - 18, 22, fast ? 'rgba(255,150,120,.8)' : 'rgba(160,220,255,.8)', 0.5 + 0.2 * Math.sin(time * (fast ? 14 : 3))); g.restore(); }
      gmClock(g, G.at.x + 22, G.at.y - 34, 9, !on ? 1.5 : fast ? 9 : 0.4, time);
    } else if (k === 'floo') {
      for (const q of G.pairs) {
        g.save(); g.strokeStyle = 'rgba(120,255,150,' + (q.fl > 0 ? 0.6 : 0.18).toFixed(2) + ')'; g.lineWidth = 2; g.setLineDash([4, 8]); g.lineDashOffset = -time * 30;
        g.beginPath(); g.moveTo(q.a.x, q.a.y - 14); g.quadraticCurveTo((q.a.x + q.b.x) / 2, Math.min(q.a.y, q.b.y) - 70, q.b.x, q.b.y - 14); g.stroke(); g.restore();
        for (const f of [q.a, q.b]) {
          g.drawImage(gmHearth(), f.x - 20, f.y - 34);
          const hot = q.fl > 0 || G.warn > 0;
          g.save(); g.globalCompositeOperation = 'lighter';
          glow(g, f.x, f.y - 6, hot ? 18 : 10, hot ? 'rgba(90,255,120,.9)' : 'rgba(255,150,60,.8)', hot ? 0.9 : 0.55 + 0.1 * Math.sin(time * 9 + f.x));
          g.restore();
        }
        if (G.warn > 0) gmRing(g, q.a.x, q.a.y, T * 1.5, '#8affa0', 0.3 + wa, time, true);
      }
    } else if (k === 'dementor_pit') {
      g.drawImage(gmPit(), G.pit.x - 26, G.pit.y - 17);
      if (G.warn > 0) gmRing(g, G.pit.x, G.pit.y, 30, GM_RED, 0.45 + wa, time, true);
      g.fillStyle = 'rgba(200,215,235,.18)';
      for (let i = 0; i < 3; i++) { const ph = (time * 0.4 + i / 3) % 1; circle(g, G.pit.x + Math.sin(i * 2 + time) * 8, G.pit.y - ph * 22, 6 + ph * 8); }
    } else if (k === 'knife' && s) {
      if (wa || G.act > 0) {
        g.save(); g.lineCap = 'round';
        g.strokeStyle = G.act > 0 ? 'rgba(220,225,240,1)' : GM_RED; g.globalAlpha = G.act > 0 ? 0.25 * G.act / G.actMax : Math.min(0.4, wa * 0.8);
        g.lineWidth = G.w * 2; g.beginPath(); g.moveTo(s.ax, s.ay); g.lineTo(s.bx, s.by); g.stroke();
        g.globalAlpha = G.act > 0 ? 0.8 : Math.min(1, wa * 2.2); g.lineWidth = 2.5; g.setLineDash([10, 7]); g.lineDashOffset = -time * 40;
        const nx = -(s.by - s.ay), ny = s.bx - s.ax, nl = Math.hypot(nx, ny) || 1, ox = nx / nl * G.w, oy = ny / nl * G.w;
        g.beginPath(); g.moveTo(s.ax + ox, s.ay + oy); g.lineTo(s.bx + ox, s.by + oy); g.moveTo(s.ax - ox, s.ay - oy); g.lineTo(s.bx - ox, s.by - oy); g.stroke();
        g.restore();
      }
      if (G.thrower) { gmIcon(g, 'bellatrix', G.thrower.x, G.thrower.y, 22, wa ? GM_RED : null); g.drawImage(gmDagger(), G.thrower.x - 6, G.thrower.y + 8); }
    } else if (k === 'fire_breath' && s) {
      gmStrip(g, s, GM_RED, wa, time);
      const d = G.dragon; if (d) {
        g.save(); const flip = s.ax < d.x; g.translate(d.x, d.y); if (flip) g.scale(-1, 1); g.drawImage(gmDragonHead(), -24, -34); g.restore();
        if (wa) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, d.x + (s.ax < d.x ? -20 : 20), d.y - 14, 10 + wa * 14, 'rgba(255,140,40,.9)', Math.min(1, wa * 2)); g.restore(); }
      }
    } else if (k === 'peeves' && G.pt && G.warn > 0) {
      gmRing(g, G.pt.x, G.pt.y, G.tw ? 26 : 34, G.tw ? GM_RED : GM_GOLD, 0.45 + wa, time, true);
    } else if ((k === 'canopy' || k === 'pipes') && G.pt && G.warn > 0) {
      gmRing(g, G.pt.x, G.pt.y, 30, GM_RED, 0.4 + wa, time, true);
    } else if (k === 'hollow' || k === 'boats') {
      if (!G.open && G.plug) {
        const p = G.plug;
        if (k === 'hollow') { g.drawImage(gmRubble(), p.x - 23, p.y - 22); g.globalAlpha = 0.8; g.drawImage(gmWeb(), p.x - 23, p.y - 26); g.globalAlpha = 1; }
        if (G.g.openWave) { g.fillStyle = 'rgba(14,10,20,.72)'; roundRect(g, p.x - 20, p.y + 12, 40, 16, 6); g.fill(); g.fillStyle = '#ffe2a0'; g.font = 'bold 11px Georgia'; g.textAlign = 'center'; g.fillText(G.g.openWave + '.', p.x, p.y + 24); }
      }
      if (k === 'boats') {
        if (G.dock) g.drawImage(gmBoat(), G.dock.x - 23, G.dock.y + 6);
        for (const e of B.enemies) if (!e.dead && (e.pi || 0) === G.path && e.d < G.dockD && !e.def.flying) g.drawImage(gmBoat(), e.x - 23, e.y - 4);
      }
    }
    if (k === 'pipes') for (const m of G.mouths) g.drawImage(gmGrate(), m.x - 22, m.y - 14, 44, 28);
    else if (k === 'portraits') for (const p of G.pics) {
      const sh = p.shout > 2 ? (p.shout - 2) : 0; // the first second of a shout
      gmRing(g, p.x, p.y, G.r, GM_GOLD, 0.12 + sh * 0.35, time, sh > 0);
      if (G.g.skin === 'memos') { // paper memos circling above the corridor
        for (let i = 0; i < 3; i++) { const a = time * (1.2 + i * 0.2) + i * 2.1 + p.x, mx = p.x + Math.cos(a) * 14, my = p.y - 40 + Math.sin(a) * 6 - sh * 8; g.save(); g.translate(mx, my); if (Math.sin(a) < 0) g.scale(-1, 1); g.drawImage(gmMemo(), -11, -7); g.restore(); }
      } else g.drawImage(gmFrame(), p.x - 18, p.y - 46 - sh * 3, 36, 46);
    } else if (k === 'stairs' && G.fork) {
      const f = G.fork, on = G.swung ? G.pb : G.pa, off = G.swung ? G.pa : G.pb;
      if (wa) gmArrow(g, f, off, GM_RED, Math.min(1, wa * 2), time, true);
      gmArrow(g, f, on, GM_GOLD, G.act > 0 ? 1 : 0.75, time, false);
      if (G.g.skin === 'doors') { // the round room spins: the doors whirl round the fork
        const sp = G.act > 0 ? time * 9 : 0;
        for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + sp; g.drawImage(gmRoundDoor(), f.x + Math.cos(a) * 18 - 9, f.y - 30 + Math.sin(a) * 6, 18, 23); }
      } else g.drawImage(gmSteps(), f.x - 14, f.y - 30 + (G.act > 0 ? Math.sin(time * 30) * 2 : 0));
    } else if (k === 'gaze' && s) {
      if (wa || G.act > 0) {
        g.save(); g.lineCap = 'round';
        g.strokeStyle = G.act > 0 ? 'rgba(170,240,120,1)' : GM_RED; g.globalAlpha = G.act > 0 ? 0.3 * G.act / G.actMax : Math.min(0.4, wa * 0.8);
        g.lineWidth = G.w * 2; g.beginPath(); g.moveTo(s.ax, s.ay); g.lineTo(s.bx, s.by); g.stroke();
        g.globalAlpha = G.act > 0 ? 0.8 : Math.min(1, wa * 2.2); g.lineWidth = 2.5; g.setLineDash([10, 7]); g.lineDashOffset = -time * 40;
        const nx = -(s.by - s.ay), ny = s.bx - s.ax, nl = Math.hypot(nx, ny) || 1, ox = nx / nl * G.w, oy = ny / nl * G.w;
        g.beginPath(); g.moveTo(s.ax + ox, s.ay + oy); g.lineTo(s.bx + ox, s.by + oy); g.moveTo(s.ax - ox, s.ay - oy); g.lineTo(s.bx - ox, s.by - oy); g.stroke();
        g.restore();
      }
      if (G.mirror) gmIcon(g, 'eye', G.mirror.x, G.mirror.y, 22, wa ? GM_RED : null);
    } else if (k === 'wards') {
      const P = B.path.pts[B.path.pts.length - 1], gx = Math.min(W - 24, P.x), fl = G.act > 0 ? G.act / G.actMax : 0;
      g.save(); g.lineWidth = 4;
      for (let i = 0; i < G.max; i++) {
        const live = i < G.charges, r = 34 + i * 10;
        g.strokeStyle = live ? GM_CYAN : 'rgba(140,160,180,.3)'; g.globalAlpha = live ? 0.75 + 0.2 * Math.sin(time * 2 + i) : 0.45;
        if (!live) g.setLineDash([4, 6]); else g.setLineDash([]);
        g.beginPath(); g.arc(gx, P.y, r, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
      }
      if (fl) { g.setLineDash([]); g.globalAlpha = fl; g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.arc(gx, P.y, 34 + G.charges * 10, Math.PI * 0.5, Math.PI * 1.5); g.stroke(); }
      g.restore();
      gmIcon(g, 'protego', gx - 24, P.y - 44, 18, GM_CYAN);
      g.fillStyle = '#d8f4ff'; g.font = 'bold 12px Georgia'; g.textAlign = 'center'; g.fillText('×' + G.charges, gx - 6, P.y - 40);
    } else if (k === 'bridge_blow') {
      const b = G.br;
      const shelves = G.g.skin === 'shelves';
      if (!G.blown) {
        if (shelves) { g.drawImage(gmShelf(), b.x - 44, b.y - 44); g.drawImage(gmShelf(), b.x, b.y - 44); }
        gmRing(g, b.x, b.y, 24 + Math.sin(time * 5) * 2, GM_GOLD, 0.8, time, true);
        gmIcon(g, 'blast', b.x, b.y - 34, 22, GM_GOLD);
      } else if (shelves) { // smashed orbs and splintered shelving
        g.fillStyle = 'rgba(8,6,10,.6)'; g.fillRect(b.x - 22, b.y - 18, 44, 36); g.drawImage(gmRubble(), b.x - 23, b.y - 26);
        g.fillStyle = 'rgba(150,190,255,.7)'; for (let i = 0; i < 8; i++) circle(g, b.x - 18 + (i * 11) % 36, b.y - 10 + (i * 7) % 20, 1.6);
      } else { g.fillStyle = 'rgba(8,6,10,.75)'; g.fillRect(b.x - 22, b.y - 18, 44, 36); g.drawImage(gmRubble(), b.x - 23, b.y - 26); }
    } else if (k === 'mandrakes') {
      for (const p of G.pots) {
        const sh = G.warn > 0 ? Math.sin(time * 40) * 1.5 : 0;
        if (G.warn > 0) gmRing(g, p.x, p.y, 22, GM_CYAN, 0.5 + wa, time);
        g.drawImage(gmPot(), p.x - 17 + sh, p.y - 30);
      }
      if (G.tg && G.warn > 0 && !G.tg.dead) gmRing(g, G.tg.x, G.tg.y, G.r, GM_CYAN, 0.4 + wa, time, true);
      if (G.act > 0 && G.at) for (let i = 0; i < 3; i++) { const ph = (1 - G.act / G.actMax + i / 3) % 1; g.strokeStyle = GM_CYAN; g.globalAlpha = 1 - ph; g.lineWidth = 3; g.beginPath(); g.arc(G.at.x, G.at.y, ph * G.r, 0, TAU); g.stroke(); g.globalAlpha = 1; }
    } else if (k === 'fiendfyre' && G.pts.length > 1) { // the loop it follows, faintly
      g.save(); g.strokeStyle = 'rgba(255,110,50,.22)'; g.lineWidth = 2; g.setLineDash([3, 9]); g.beginPath();
      G.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.stroke(); g.restore();
    }
    if (k === 'armour') for (const kn of B.knights) if (kn.gm && kn.hp <= 0 && kn.respawn < 3) { g.strokeStyle = GM_GOLD; g.lineWidth = 3; g.beginPath(); g.arc(kn.x, kn.y, 18, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - kn.respawn / 3)); g.stroke(); }
    if (B.nests) for (const n of B.nests) {
      if (n.dead) continue;
      const wob = n.hatchT < 1.5 ? Math.sin(time * 30) * 1.5 : 0;
      if (n.flash > 0) { g.save(); g.globalAlpha = 0.6; glow(g, n.x, n.y - 6, 30, 'rgba(255,255,255,.8)', 0.6); g.restore(); }
      g.drawImage(gmNest(), n.x - 26 + wob, n.y - 30, 52, 47);
      const f = Math.max(0, n.hp / n.maxHp);
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(n.x - 18, n.y - 36, 36, 5); g.fillStyle = f > 0.5 ? '#9be070' : '#e0a040'; g.fillRect(n.x - 18, n.y - 36, 36 * f, 5);
    }
  }
  function drawGimmickOver(g, B, time) {
    const G = B.gm; if (!G) return;
    const k = G.kind, s = G.seg;
    if (k === 'fog' && G.fog) {
      const spr = gmFog(G.r), w = spr.width;
      g.save(); g.globalAlpha = 0.85 + 0.1 * Math.sin(time * 0.8); g.drawImage(spr, G.fog.x - w / 2 + Math.sin(time * 0.5) * 4, G.fog.y - w / 2); g.restore();
    }
    const mv = G.mv;
    if (mv && s) {
      const ang = Math.atan2(s.by - s.ay, s.bx - s.ax) * (mv.dir || 1);
      if (k === 'ford') {
        g.save(); g.translate(mv.x, mv.y - 6); const flip = Math.cos(ang) < -0.2; g.rotate(flip ? ang + Math.PI : ang); if (flip) g.scale(-1, 1);
        if (G.g.skin === 'minecart') g.drawImage(gmCart(), -25, -20 + Math.sin(time * 40) * 0.8); else g.drawImage(gmCar(), -33, -20);
        g.restore();
        glow(g, mv.x + Math.cos(ang) * 30, mv.y - 6 + Math.sin(ang) * 30, 26, 'rgba(255,250,200,.8)', 0.8);
      } else if (k === 'boulder') {
        g.save(); g.translate(mv.x, mv.y - 4); g.rotate(mv.p / 15); g.drawImage(gmBoulder(), -18, -18); g.restore();
      } else if (k === 'fire_breath') { // a jet of dragon fire from the head to the front of the blast
        const d = G.dragon || { x:s.ax, y:s.ay }, n = 10;
        g.save(); g.globalCompositeOperation = 'lighter';
        for (let i = 0; i <= n; i++) { const u = i / n, x = d.x + (mv.x - d.x) * u, y = d.y - 14 + (mv.y - 6 - d.y + 14) * u + Math.sin(time * 20 + i) * 3; glow(g, x, y, 10 + u * 14, i % 2 ? 'rgba(255,170,50,.9)' : 'rgba(255,90,20,.9)', 0.75); }
        glow(g, mv.x, mv.y - 6, 34, 'rgba(255,200,90,.9)', 0.9); g.restore();
      } else if (k === 'stag') {
        glow(g, mv.x, mv.y - 14, 46, 'rgba(190,225,255,.9)', 0.9);
        g.save(); g.translate(mv.x, mv.y - 4); if (Math.cos(ang) < 0) g.scale(-1, 1); g.globalCompositeOperation = 'lighter'; g.drawImage(gmStag(), -25, -40); g.restore();
      }
    }
    if (k === 'goats' && G.act > 0 && s) {
      const p = 1 - G.act / G.actMax, hor = Math.abs(s.bx - s.ax) >= Math.abs(s.by - s.ay), spr = G.g.skin === 'peacock' ? gmPeacock() : gmGoat();
      for (let i = 0; i < 5; i++) {
        const u = (i + 0.5) / 5, bx = s.ax + (s.bx - s.ax) * u, by = s.ay + (s.by - s.ay) * u, off = (p * 2 - 1) * 26 + ((i * 11) % 9) - 4, bob = Math.abs(Math.sin(time * 9 + i)) * 2;
        g.drawImage(spr, (hor ? bx : bx + off) - 13, (hor ? by + off : by) - 18 - bob);
      }
    }
    if (k === 'centaur' && G.act > 0 && s) {
      const p = 1 - G.act / G.actMax; g.strokeStyle = '#3a2a1a'; g.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const u = ((i * 0.618) % 1), v = ((i * 0.377) % 1), x = s.x0 + 6 + u * (s.x1 - s.x0 - 12), y = s.y0 + 6 + v * (s.y1 - s.y0 - 12);
        const f = Math.min(1, p * 1.6 + v * 0.3), yy = y - 70 * (1 - f);
        g.beginPath(); g.moveTo(x - 6, yy - 14); g.lineTo(x, yy); g.stroke(); g.fillStyle = '#ddd'; poly(g, [[x, yy], [x - 3, yy - 3], [x - 1, yy - 5]]);
      }
    }
    if (G.lifts) for (const L of G.lifts) {
      const p = 1 - L.t / L.max; g.save(); g.globalAlpha = Math.min(1, L.t * 2);
      if (G.g.skin === 'dobby') { // Dobby grabs the attacker and disapparates: a crack of light, no flight
        g.globalAlpha = Math.min(1, L.t * 3) * (p < 0.5 ? 1 : 1 - (p - 0.5) * 2); g.drawImage(gmDobby(), L.x - 22, L.y - 34);
        g.globalCompositeOperation = 'lighter'; glow(g, L.x - 6, L.y - 16, 20 + p * 20, 'rgba(255,240,200,.9)', p > 0.4 ? 1 - p : p * 2);
      } else g.drawImage(gmThestral(), L.x - 28 - p * 60, L.y - 40 - p * 120);
      g.restore();
    }
    if (k === 'peeves' && G.pt && G.warn > 0) {
      const bob = Math.sin(time * 4) * 4, p = 1 - G.warn / G.warnMax;
      if (G.g.skin === 'rockfall') { // pebbles trickle, then the rocks come down
        g.fillStyle = '#6a625a'; for (let i = 0; i < 4; i++) { const q = (p * 1.6 + i * 0.23) % 1; circle(g, G.pt.x - 10 + i * 7, G.pt.y - 90 + q * 84, 2); }
        if (p > 0.6) { g.fillStyle = '#5a524a'; const y = G.pt.y - 70 + (p - 0.6) / 0.4 * 64; poly(g, [[G.pt.x - 8, y], [G.pt.x - 2, y - 8], [G.pt.x + 7, y - 4], [G.pt.x + 6, y + 6], [G.pt.x - 4, y + 7]]); }
      } else {
        gmIcon(g, 'masks', G.pt.x + Math.sin(time * 2) * 8, G.pt.y - 64 + bob, 26, G.tw ? GM_RED : GM_GOLD);
        if (p > 0.6) { g.fillStyle = '#6a5040'; circle(g, G.pt.x, G.pt.y - 50 + (p - 0.6) / 0.4 * 46, 5); }
      }
    }
    if (k === 'canopy' && G.pt && G.warn > 0) {
      const p = 1 - G.warn / G.warnMax, y = G.pt.y - 90 + p * 80;
      g.strokeStyle = 'rgba(230,230,235,.7)'; g.lineWidth = 1; g.beginPath(); g.moveTo(G.pt.x, G.pt.y - 120); g.lineTo(G.pt.x, y); g.stroke();
      g.fillStyle = '#18141c'; ellipse(g, G.pt.x, y, 5, 4); gmIcon(g, 'spider', G.pt.x, G.pt.y - 34, 18, GM_RED);
    }
    if (k === 'pipes' && G.pt && G.warn > 0) gmIcon(g, 'spider', G.pt.x, G.pt.y - 34 - Math.abs(Math.sin(time * 6)) * 4, 18, GM_RED);
    if (k === 'floo' && G.puffs) for (const f of G.puffs) { // green floo flames where someone vanishes / steps out
      const p = 1 - f.t / f.max; g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, f.x, f.y - 12, 16 + p * 14, 'rgba(90,255,120,.9)', 1 - p);
      for (let i = 0; i < 4; i++) glow(g, f.x - 8 + i * 5, f.y - 6 - p * 30 - (i % 2) * 6, 6, 'rgba(170,255,180,.9)', 1 - p);
      g.restore();
    }
    if (k === 'dementor_pit' && G.puff > 0) { const p = 1 - G.puff / 1.2; g.fillStyle = 'rgba(190,205,225,' + (0.35 * (1 - p)).toFixed(3) + ')'; circle(g, G.pit.x, G.pit.y - 10 - p * 30, 14 + p * 20); }
    if (k === 'knife' && G.act > 0 && s && !G.parried) { // the knife spins down the stretch
      const p = 1 - G.act / G.actMax, x = s.ax + (s.bx - s.ax) * p, y = s.ay + (s.by - s.ay) * p - 10;
      g.save(); g.translate(x, y); g.rotate(time * 30); g.drawImage(gmDagger(), -15, -5); g.restore();
      g.strokeStyle = 'rgba(230,235,250,.5)'; g.lineWidth = 2; line(g, s.ax + (s.bx - s.ax) * Math.max(0, p - 0.2), s.ay + (s.by - s.ay) * Math.max(0, p - 0.2) - 10, x, y);
    }
    if (k === 'fiendfyre' && G.fog) {
      const f = G.fog, spr = gmFlame(G.r), w = spr.width;
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = (0.85 + 0.15 * Math.sin(time * 9)) * (G.doused > 0 ? 0.25 : 1); // doused by Aguamenti (v2.0)
      g.drawImage(spr, f.x - w / 2, f.y - w / 2 - 6);
      for (let i = 0; i < 5; i++) { // licking tongues: a beast's head flickers in and out of the fire
        const a = i / 5 * TAU + time * 1.7, ph = (time * 1.6 + i * 0.37) % 1, x = f.x + Math.cos(a) * G.r * 0.45, y = f.y + Math.sin(a) * G.r * 0.3 - ph * 34;
        glow(g, x, y, 14 * (1 - ph) + 4, 'rgba(255,140,40,.9)', 0.7 * (1 - ph));
      }
      g.restore();
      gmRing(g, f.x, f.y, G.r, GM_RED, 0.45, time);
    }
    if (k === 'mandrakes' && G.throwFx) {
      const q = G.throwFx, p = 1 - q.t / q.max, x = q.x0 + (q.x1 - q.x0) * p, y = q.y0 + (q.y1 - q.y0) * p - Math.sin(p * Math.PI) * 70;
      gmIcon(g, 'mandrake', x, y, 20, GM_CYAN);
    }
    if (k === 'fawkes' && (G.act > 0 || G.warn > 0)) {
      const p = G.act > 0 ? 1 - G.act / G.actMax : 0, x = G.act > 0 ? -40 + p * (W + 80) : 24, y = 110 + Math.sin(p * TAU) * 30;
      g.save(); g.globalCompositeOperation = 'lighter';
      if (G.act > 0) for (let i = 1; i <= 6; i++) glow(g, x - i * 22, y + Math.sin((p - i * 0.02) * TAU) * 30, 18 - i * 2, 'rgba(255,150,50,.9)', 0.6 - i * 0.08);
      glow(g, x, y, G.act > 0 ? 44 : 30 + Math.sin(time * 8) * 6, 'rgba(255,190,90,.9)', G.act > 0 ? 0.9 : 0.5);
      g.restore();
      if (G.act > 0) gmIcon(g, 'phoenix', x, y, 40, GM_GOLD);
    }
    if ((k === 'shriek' || k === 'harp' || k === 'merfolk' || k === 'caterwaul' || k === 'whirlpool') && G.act > 0) {
      const col = k === 'shriek' || k === 'caterwaul' ? GM_VIOLET : GM_CYAN;
      if (k === 'whirlpool' && G.g.skin === 'veil') { // grey wisps drawn into the veil
        g.save(); g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 7; i++) { const ph = (time * 0.9 + i / 7) % 1, a = i * 0.9, r = G.r * (1 - ph); glow(g, G.at.x + Math.cos(a) * r, G.at.y - 24 + Math.sin(a) * r * 0.5, 9, 'rgba(200,205,225,.8)', 0.45 * ph); }
        g.restore();
      } else if (k === 'whirlpool') {
        g.strokeStyle = 'rgba(190,230,255,.7)'; g.lineWidth = 2.5;
        for (let i = 0; i < 3; i++) { g.beginPath(); for (let a = 0; a < TAU * 1.5; a += 0.3) { const r = 4 + a * G.r / (TAU * 1.5); const x = G.at.x + Math.cos(a + time * 5 + i * 2.1) * r, y = G.at.y + Math.sin(a + time * 5 + i * 2.1) * r * 0.6; a ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
      } else if (k === 'harp' || k === 'merfolk') {
        for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + time * 0.6, r = G.r * (0.35 + 0.5 * ((time * 0.4 + i / 6) % 1)); gmIcon(g, 'note', G.at.x + Math.cos(a) * r, G.at.y + Math.sin(a) * r * 0.7 - 10, 14); }
      } else for (let i = 0; i < 3; i++) { const ph = (time * 1.6 + i / 3) % 1; g.strokeStyle = col; g.globalAlpha = 1 - ph; g.lineWidth = 3; g.beginPath(); g.arc(G.at.x, G.at.y, ph * G.r, 0, TAU); g.stroke(); g.globalAlpha = 1; }
    }
    if (k === 'tentacle' && G.grab) {
      const q = G.grab, f = Math.min(1, (q.max - q.t) * 4, q.t * 3), tx = G.at.x + (q.x - G.at.x) * f, ty = G.at.y + (q.y - G.at.y) * f;
      g.strokeStyle = '#6a4a6a'; g.lineWidth = 9; g.lineCap = 'round';
      g.beginPath(); g.moveTo(G.at.x, G.at.y); g.quadraticCurveTo((G.at.x + tx) / 2 + Math.sin(time * 4) * 18, Math.min(G.at.y, ty) - 40, tx, ty - 6); g.stroke();
      g.strokeStyle = '#a07aa0'; g.lineWidth = 3; g.stroke(); g.lineCap = 'butt';
    }
    if (k === 'bludger' && G.balls) for (const b of G.balls) {
      const sp = Math.hypot(b.vx, b.vy) || 1, tx = -b.vx / sp, ty = -b.vy / sp; // a short streak behind it
      g.strokeStyle = 'rgba(255,120,90,.45)'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(b.x + tx * 6, b.y - 8 + ty * 6); g.lineTo(b.x + tx * 26, b.y - 8 + ty * 26); g.stroke(); g.lineCap = 'butt';
      g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, b.x, b.y + 12, 9, 3.5);
      g.fillStyle = '#1e1a18'; circle(g, b.x, b.y - 8, 9); g.strokeStyle = '#ff7a5a'; g.lineWidth = 2; g.beginPath(); g.arc(b.x, b.y - 8, 9, 0, TAU); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.3)'; circle(g, b.x - 3, b.y - 11, 2.6);
    }
    if (k === 'snitch' && G.snitch) {
      const sn = G.snitch, fl = Math.sin(time * 40) * 6;
      glow(g, sn.x, sn.y, 30, 'rgba(255,220,120,.9)', 0.7);
      g.fillStyle = 'rgba(240,240,255,.85)'; ellipse(g, sn.x - 7, sn.y - 3, 7, 2 + Math.abs(fl) * 0.4, -0.4); ellipse(g, sn.x + 7, sn.y - 3, 7, 2 + Math.abs(fl) * 0.4, 0.4);
      g.fillStyle = '#ffcf3a'; circle(g, sn.x, sn.y, 4.5);
      if (sn.life > 0) gmRing(g, sn.x, sn.y, 22, GM_GOLD, 0.5, time);
    }
    if (G.bursts) for (const b of G.bursts) {
      const p = 1 - b.t / b.max, cols = ['#ff6a6a', '#ffd040', '#70d8ff', '#b0ff80'];
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - p;
      for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + b.x, r = 6 + p * 34; g.strokeStyle = cols[i % 4]; g.lineWidth = 2; g.beginPath(); g.moveTo(b.x + Math.cos(a) * r * 0.5, b.y - 10 + Math.sin(a) * r * 0.5); g.lineTo(b.x + Math.cos(a) * r, b.y - 10 + Math.sin(a) * r); g.stroke(); }
      g.restore();
    }
  }
  // A build spot that cannot be used yet: 'web' (burn it: fire hits or a paid tap) or 'rubble' (Nehéz / Legendás cap)
  function drawBlockedSpot(g, kind, x, y, info, time) {
    if (kind === 'web') {
      g.drawImage(gmWeb(), x - 23, y - 19);
      if (info && info.hp > 0) for (let i = 0; i < info.max; i++) { g.fillStyle = i < info.hp ? '#f0f0f4' : 'rgba(255,140,60,.9)'; circle(g, x - (info.max - 1) * 4 + i * 8, y + 17, 2.4); }
      if (info && info.cost) { g.fillStyle = 'rgba(14,10,20,.72)'; roundRect(g, x + 4, y - 26, 30, 15, 6); g.fill(); if (typeof ICON !== 'undefined' && ICON.has('flame')) ICON.draw(g, 'flame', x + 11, y - 18.5, 11); g.fillStyle = '#ffe2a0'; g.font = 'bold 10px Georgia'; g.textAlign = 'left'; g.fillText(info.cost, x + 17, y - 15); }
    } else g.drawImage(gmRubble(), x - 23, y - 18);
  }

  return {
    fcStats:() => ({ cells:FC.map.size, pages:FC.pages.length, page:FC.pi, tintPage:TC.pi, keys:(() => { const o = {}; for (const k of FC.map.keys()) { const m = k.replace(/[0-9.\-]+.*$/, '') + k.match(/-?1([wsif])/)[1]; o[m] = (o[m] || 0) + 1; } return o; })(), bakes:FC.bakes || 0, resets:FC.resets || 0 }),
    DBG, drawChamp, heroSkillFx, heroLevelFx, heroDeathFx, daArrive, drawWords, drawSkulls, sigilURL, roundRectPath:roundRect,
    iconURL, iconCanvas, enemyIcon, enemyIconURL, drawEShots,
    abilityBuyFx, abilityCastFx, abNova, abStrike, abZoneFx, abSummonFx, summonHit, summonGone, transfig, elfPort, runnerHit, petrifyFx,
    willow, cracks, bossIntro, drawRunners, drawZones, corpseTick,
    buildBackground, sideStrip, stripGround, decorItems, drawGround, drawMapLive, drawAtmosphere, drawCastle, drawTower, drawKnight, drawEnemy, drawShot,
    drawSpirits, drawParticles, drawLights, drawBanner, drawRange, drawFx, drawAuras, addP,
    updateParticles, impact, pulse, vines, death, apparate, enemyTick, towerTick, ambient, muzzle, placeFx, upgradeFx, sellFx,
    banner, tip, portrait, sparks, smoke, glow,
    drawStatus, drawHpBar, drawInfoBox, stick, wandFly, claw, hare, swordSparks, poisonPuff,
    fenrirHowl, killCurse, FIG_H, heroCast, heroPos, drawHero, setQuality, quality,
    setFx, shakeOffset, drawTelegraphs, drawRangeDashed, mapThumbURL,
    drawGimmickUnder, drawGimmickOver, drawBlockedSpot,
    themes2: typeof ART2 !== 'undefined', // ART2.ready(): js/campaign.js switches to the real themes / goals
  };
})();
