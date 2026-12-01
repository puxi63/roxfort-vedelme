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
  function glow(g, x, y, r, color, alpha) {
    if (r <= 0) return;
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

  // sway: horizontal shear of the crown (wind), in pixels at the top
  function drawPine(g, x, y, s, seed, sway) {
    const R = rng(seed);
    shadow(g, x + 4 * s, y + 2, 12 * s, 5 * s);
    g.fillStyle = '#3b2a1a'; g.fillRect(x - 2 * s, y - 8 * s, 4 * s, 9 * s);
    const base = ['#1d3a26', '#204229', '#18331f'][Math.floor(R() * 3)];
    for (let i = 0; i < 3; i++) {
      const w = (13 - i * 3.2) * s, top = y - (14 + i * 9) * s - 10 * s, bot = y - (4 + i * 9) * s;
      const sw = sway * (0.3 + i * 0.35);
      g.fillStyle = shade(base, -0.15 + i * 0.08);
      g.beginPath(); g.moveTo(x + sw * 1.4, top); g.lineTo(x + w + sw * 0.6, bot); g.lineTo(x - w + sw * 0.6, bot); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,.06)';
      g.beginPath(); g.moveTo(x + sw * 1.4, top); g.lineTo(x - w + sw * 0.6, bot); g.lineTo(x - w * 0.3 + sw * 0.6, bot); g.closePath(); g.fill();
    }
  }
  function drawOak(g, x, y, s, seed, sway) {
    const R = rng(seed);
    shadow(g, x + 5 * s, y + 2, 15 * s, 6 * s);
    g.fillStyle = '#3e2c1b'; g.fillRect(x - 2.5 * s, y - 12 * s, 5 * s, 13 * s);
    const base = ['#2c4a22', '#33522a', '#294522'][Math.floor(R() * 3)];
    for (let i = 0; i < 7; i++) {
      g.fillStyle = shade(base, (R() - 0.5) * 0.3);
      const ox = (R() - 0.5) * 18 * s, oy = (R() - 0.5) * 12 * s, rr = (8 + R() * 5) * s;
      circle(g, x + ox + sway * (0.6 - oy / 30), y - 20 * s + oy, rr);
    }
    g.fillStyle = 'rgba(255,255,220,.08)'; circle(g, x - 5 * s + sway * 0.8, y - 25 * s, 7 * s);
  }
  function drawRock(g, x, y, s, R) {
    shadow(g, x + 3, y + 3, 11 * s, 5 * s);
    g.fillStyle = '#6b6a66';
    g.beginPath(); g.moveTo(x - 10 * s, y + 2); g.lineTo(x - 7 * s, y - 7 * s); g.lineTo(x + 1 * s, y - 10 * s);
    g.lineTo(x + 9 * s, y - 5 * s); g.lineTo(x + 10 * s, y + 2); g.closePath(); g.fill();
    g.fillStyle = '#8a8984';
    g.beginPath(); g.moveTo(x - 7 * s, y - 7 * s); g.lineTo(x + 1 * s, y - 10 * s); g.lineTo(x + 3 * s, y - 3 * s); g.lineTo(x - 5 * s, y - 2 * s); g.closePath(); g.fill();
    if (R() < 0.5) { g.fillStyle = '#4f6b35'; ellipse(g, x - 3 * s, y - 6 * s, 4 * s, 2 * s); }
  }
  function drawBush(g, x, y, s, R) {
    shadow(g, x + 2, y + 2, 10 * s, 4 * s);
    const base = '#2e5226';
    for (let i = 0; i < 4; i++) { g.fillStyle = shade(base, (R() - 0.5) * 0.3); circle(g, x + (R() - 0.5) * 12 * s, y - 5 * s + (R() - 0.5) * 5 * s, (5 + R() * 3) * s); }
    if (R() < 0.4) { g.fillStyle = '#b33'; for (let i = 0; i < 4; i++) circle(g, x + (R() - 0.5) * 12 * s, y - 6 * s + (R() - 0.5) * 6 * s, 1.2); }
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
  function torchFlame(g, x, y, ph, time) {
    glow(g, x, y, 34, 'rgba(255,150,60,.9)', 0.22 + Math.sin(time * 11 + ph) * 0.05);
    g.fillStyle = '#ffd27a'; g.globalAlpha = 0.9;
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

  // Builds the static ground once. Trees, hoops, stands and tall decor stay dynamic (they sway or need depth sorting).
  // B.map.theme: missing = park, 'village' (Roxmorts), 'courtyard', 'hall' (inside the castle).
  function buildBackground(B) {
    const m = B.map, theme = m.theme || 'park', grassy = theme === 'park' || theme === 'village';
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
    B.blocked = new Set();
    B.torches = []; B.decor = []; B.lamps = []; B.candles = []; B.fires = []; B.chimneys = []; B.houseGlow = [];

    if (theme === 'courtyard') { // worn flagstones, cracks, scorch marks and debris
      flagstones(g, R, m.grass[0], 26, 20, null, -0.45);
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
      for (let i = 0; i < 160; i++) { const sz = 0.8 + R() * 2.2; g.fillStyle = shade('#8a857a', (R() - 0.5) * 0.4); g.fillRect(R() * CW, R() * CH, sz * 1.4, sz); }
    } else if (theme === 'hall') { // long wooden plank floor with a stone border along the walls
      planks(g, R, m.grass[0], 0, 0, CW, CH, 10, false);
      g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, 0, CW, CH);
      g.save(); g.beginPath(); g.rect(0, 0, CW, 16); g.rect(0, CH - 8, CW, 8); g.clip();
      flagstones(g, R, '#6e6a62', 22, 8, null);
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 16, CW, 2); g.fillRect(0, CH - 9, CW, 1.5);
    } else {
      g.fillStyle = m.grass[0]; g.fillRect(0, 0, CW, CH);
      for (let i = 0; i < 2200; i++) {
        g.globalAlpha = 0.35 + R() * 0.3;
        g.fillStyle = shade(m.grass[0], (R() - 0.5) * 0.32);
        ellipse(g, R() * CW, R() * CH, 3 + R() * 14, 2 + R() * 8);
      }
      g.globalAlpha = 1;
    }

    // Water areas (lake shore map); the shimmer is animated in drawGround.
    B.water = [];
    if (m.water) {
      for (const [wx, wy, ww, wh] of m.water) {
        for (let y = wy; y < wy + wh; y++) for (let x = wx; x < wx + ww; x++) B.blocked.add(x + ',' + y);
        const x0 = wx * TILE, y0 = wy * TILE, w = ww * TILE, h = wh * TILE;
        B.water.push({ x:x0, y:y0, w, h });
        g.fillStyle = '#6f6a4a'; roundRect(g, x0 - 6, y0 - 6, w + 12, h + 12, 22); g.fill();
        const wg = g.createLinearGradient(0, y0, 0, y0 + h);
        wg.addColorStop(0, '#1f4a63'); wg.addColorStop(1, '#0d2636');
        g.fillStyle = wg; roundRect(g, x0, y0, w, h, 18); g.fill();
        g.strokeStyle = '#4c6b2c'; g.lineWidth = 1.5;
        for (let i = 0; i < 40; i++) {
          const side = R() < 0.5, rx = side ? x0 + R() * w : (R() < 0.5 ? x0 + 3 : x0 + w - 3), ry = side ? (R() < 0.5 ? y0 + 3 : y0 + h - 3) : y0 + R() * h;
          line(g, rx, ry, rx + (R() - 0.5) * 4, ry - 8 - R() * 6);
        }
      }
    }

    // Road: dark edge, then the theme's surface
    const strokePath = (w, col) => {
      g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath(); for (const pp of paths) pp.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
    };
    strokePath(TILE + 4, 'rgba(0,0,0,.35)');
    strokePath(TILE - 2, shade(m.road, -0.25));
    if (theme === 'park') {
      strokePath(TILE - 8, m.road);
      for (const pp of paths) for (let d = 0; d < pp.len; d += 5) {
        const p = posAtPath(pp, d);
        for (let k = 0; k < 3; k++) {
          const ox = (R() - 0.5) * (TILE - 12), oy = (R() - 0.5) * (TILE - 12);
          g.fillStyle = shade(m.road, (R() - 0.5) * 0.35);
          g.beginPath(); g.ellipse(p.x + ox, p.y + oy, 3 + R() * 3, 2 + R() * 2.2, R() * 3, 0, TAU); g.fill();
        }
      }
    } else {
      // The surface texture is painted off-screen and masked to the road shape (destination-in).
      const tex = document.createElement('canvas'); tex.width = CW; tex.height = CH;
      const r = tex.getContext('2d');
      if (theme === 'village') cobbles(r, R, m.road, onRoad);
      else if (theme === 'courtyard') {
        flagstones(r, R, m.road, 14, 10, onRoad, -0.2);
        r.fillStyle = 'rgba(175,150,115,.2)'; r.fillRect(0, 0, CW, CH); // trodden dust
        for (let i = 0; i < 90; i++) { const p = pathAt(R()); r.fillStyle = `rgba(40,32,24,${(0.08 + R() * 0.12).toFixed(3)})`; ellipse(r, p.x + (R() - 0.5) * 30, p.y + (R() - 0.5) * 30, 3 + R() * 7, 2 + R() * 4); }
      } else {
        for (const pp of paths) for (const sg of pp.segs) {
          const horiz = Math.abs(sg.b.x - sg.a.x) >= Math.abs(sg.b.y - sg.a.y);
          planks(r, R, m.road, Math.min(sg.a.x, sg.b.x) - TILE / 2, Math.min(sg.a.y, sg.b.y) - TILE / 2, Math.abs(sg.b.x - sg.a.x) + TILE, Math.abs(sg.b.y - sg.a.y) + TILE, 8, !horiz);
        }
      }
      if (theme === 'hall') { r.fillStyle = 'rgba(255,225,170,.1)'; r.fillRect(0, 0, CW, CH); } // polished, lighter aisle
      r.globalCompositeOperation = 'destination-in';
      r.strokeStyle = '#000'; r.lineWidth = TILE - 8;
      r.lineJoin = theme === 'village' ? 'round' : 'miter'; r.lineCap = theme === 'village' ? 'round' : 'square';
      r.beginPath(); for (const pp of paths) pp.pts.forEach((p, i) => i ? r.lineTo(p.x, p.y) : r.moveTo(p.x, p.y)); r.stroke();
      g.drawImage(tex, 0, 0);
    }
    if (grassy) {
      for (const pp of paths) for (let d = 0; d < pp.len; d += 14) {
        const p = posAtPath(pp, d), q = posAtPath(pp, d + 1);
        const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
        for (const sd of [-1, 1]) {
          const bx = p.x + nx * sd * (TILE / 2 - 1), by = p.y + ny * sd * (TILE / 2 - 1);
          if (tiles.has(Math.floor(bx / TILE) + ',' + Math.floor(by / TILE)) && R() < 0.5) continue;
          g.fillStyle = '#7d776b'; ellipse(g, bx, by, 3.2, 2.4);
          g.fillStyle = '#a39d8f'; ellipse(g, bx - 0.8, by - 0.8, 1.6, 1.1);
        }
      }
    } else { // straight stone kerbs
      const kc = theme === 'hall' ? ['#8a857c', '#b4afa4'] : ['#8a857a', '#aaa598'];
      for (const pp of paths) for (let d = 0; d < pp.len; d += 10) {
        const p = posAtPath(pp, d), q = posAtPath(pp, d + 1);
        const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, horiz = Math.abs(dx) >= Math.abs(dy);
        for (const sd of [-1, 1]) {
          const bx = p.x + nx * sd * (TILE / 2 - 3), by = p.y + ny * sd * (TILE / 2 - 3);
          if (onRoad(bx + nx * sd * 6, by + ny * sd * 6)) continue;
          const w = horiz ? 9 : 4.5, h = horiz ? 4.5 : 9;
          g.fillStyle = kc[0]; g.fillRect(bx - w / 2, by - h / 2, w, h);
          g.fillStyle = kc[1]; g.fillRect(bx - w / 2, by - h / 2, w, 1.3);
        }
      }
      if (theme === 'courtyard') for (let i = 0; i < 6; i++) { const p = pathAt(R()), rr = 12 + R() * 10; g.globalAlpha = 0.5; g.drawImage(blobSprite('#120c08'), p.x - rr, p.y - rr * 0.6, rr * 2, rr * 1.2); g.globalAlpha = 1; }
    }

    // Grass tufts and small flowers
    if (grassy) for (let i = 0; i < (theme === 'village' ? 380 : 700); i++) {
      const x = R() * CW, y = R() * CH, key = Math.floor(x / TILE) + ',' + Math.floor(y / TILE);
      if (tiles.has(key) || B.blocked.has(key)) continue;
      g.strokeStyle = shade(m.grass[0], 0.12 + R() * 0.12); g.lineWidth = 1;
      for (let k = -1; k <= 1; k++) line(g, x, y, x + k * 2 + (R() - 0.5), y - 4 - R() * 3);
      if (R() < 0.12) { g.fillStyle = pickOne(['#e8e0a0', '#d9a0c8', '#f0f0f0', '#a8c8f0']); circle(g, x + 1, y - 5, 1.3); }
    }

    // Decorations on tiles not next to the road (keeps the good building spots free)
    const nearRoad = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (tiles.has((x + dx) + ',' + (y + dy))) return true; return false; };
    const baked = [];
    for (let y = 0; y < 15; y++) for (let x = 0; x < 24; x++) {
      const key = x + ',' + y;
      if (tiles.has(key) || B.blocked.has(key) || nearRoad(x, y) || x >= 22) continue;
      const edge = x === 0 || y === 0 || y === 14;
      if (R() < (edge ? m.decorEdge : m.decorRate)) {
        B.blocked.add(key);
        const kind = pickOne(m.decor);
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
      if (d.kind === 'rock') drawRock(g, d.x, d.y, 0.8 + R() * 0.5, R);
      else if (d.kind === 'bush') drawBush(g, d.x, d.y, 1, R);
      else if (d.kind === 'pumpkin') { drawPumpkin(g, d.x - 6, d.y, 0.9); drawPumpkin(g, d.x + 7, d.y - 4, 0.7); }
      else if (d.kind === 'barrel') drawBarrels(g, d.x, d.y, R);
      else if (d.kind === 'fence') drawFence(g, d.x, d.y, R);
      else if (d.kind === 'rubble') drawRubble(g, d.x, d.y, R);
      else if (d.kind === 'table') drawTable(g, d.x, d.y, d.len, R);
      else if (d.kind === 'candle') drawCandleStand(g, d.x, d.y);
    }
    // The Great Hall's enchanted candles float everywhere
    if (theme === 'hall') for (let i = 0; i < 20 && B.candles.length < 64; i++) B.candles.push({ x:20 + R() * (CW - 160), y:30 + R() * (CH - 70), ph:R() * 10 });

    // Torch posts along the road (flames are animated); street lamps in Roxmorts, none inside the Great Hall
    if (theme !== 'hall') for (const pp of paths) for (let d = pp.i ? 50 : 60; d < pp.len - (pp.i ? 260 : 40); d += 150 + R() * 60) {
      const p = posAtPath(pp, d), q = posAtPath(pp, d + 2);
      const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
      const sd = R() < 0.5 ? -1 : 1;
      const tx = p.x - dy / L * sd * (TILE / 2 + 4), ty = p.y + dx / L * sd * (TILE / 2 + 4);
      const key = Math.floor(tx / TILE) + ',' + Math.floor(ty / TILE);
      if (tiles.has(key) || B.blocked.has(key) || tx < 10 || tx > CW - 60 || ty < 20 || ty > CH - 5) continue;
      if (theme === 'village') { B.decor.push({ kind:'sprite', x:tx, y:ty, spr:lampSprite() }); B.lamps.push({ x:tx, y:ty - 41, ph:R() * 10 }); continue; }
      drawTorchPost(g, tx, ty);
      B.torches.push({ x:tx, y:ty - 21, ph:R() * 10 });
    }

    // Entry forest edge on the left (dynamic so it sways)
    if (grassy) for (const pp of paths) {
      const p0 = pp.pts[0];
      if (p0.x > 0 || paths.some(o => o.i < pp.i && o.pts[0].y === p0.y && o.pts[0].x === p0.x)) continue; // left-edge entrances only, once each
      for (let i = 0; i < 9; i++) {
        const y = p0.y + (i - 4) * 18 + (R() - 0.5) * 6;
        if (Math.abs(y - p0.y) < 26) continue;
        B.decor.push({ kind:'pine', x:6 + R() * 10, y:y + 10, s:1.1, seed:Math.floor(R() * 1e9), ph:R() * 10 });
      }
    }
    const vg = g.createRadialGradient(CW / 2, CH / 2, CH * 0.35, CW / 2, CH / 2, CH * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
    g.fillStyle = vg; g.fillRect(0, 0, CW, CH);
    initBattle(B);
    return c;
  }

  // Extra per-battle state used only by the art layer.
  function initBattle(B) {
    B.fog = [];
    for (let i = 0; i < 7; i++) B.fog.push({ x:Math.random() * CW, y:Math.random() * CH, r:120 + Math.random() * 140, v:6 + Math.random() * 10, a:0.05 + Math.random() * 0.05 });
    B.clouds = [];
    for (let i = 0; i < 3; i++) B.clouds.push({ x:Math.random() * CW, y:Math.random() * CH, r:200 + Math.random() * 120, v:10 + Math.random() * 6 });
    B.decals = []; B.spirits = []; B.vines = []; B.bolts = []; B.ripples = [];
    B.banner = null; B.bombT = 2 + Math.random() * 2;
    // Ambient life: grass tufts that sway (outdoors), bats crossing the night sky, fish in the lake
    B.bats = []; B.batT = 3 + Math.random() * 4; B.fishT = 3 + Math.random() * 4;
    B.grass = [];
    const th = B.map.theme;
    if (th !== 'hall' && th !== 'courtyard' && B.path && B.path.tiles) {
      const R = rng(B.map.name.length * 977 + 13);
      for (let i = 0; i < 260 && B.grass.length < 90; i++) {
        const x = R() * (CW - 60) + 6, y = R() * (CH - 20) + 10, cx = Math.floor(x / TILE), cy = Math.floor(y / TILE);
        if (B.path.tiles.has(cx + ',' + cy)) continue;
        if ((B.water || []).some(w => x > w.x - 4 && x < w.x + w.w + 4 && y > w.y - 4 && y < w.y + w.h + 4)) continue;
        B.grass.push({ x, y, h:3 + R() * 4, ph:R() * 6 });
      }
    }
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
    }
    return out;
  }

  // Ground layer drawn right after the background: water shimmer and decals.
  function drawGround(g, B, time) {
    if (Q > 0 && B.grass && B.grass.length) { // all tufts in one path, swaying with the same wind as the trees
      const wind = Math.sin(time * 0.7) * 1.5 + Math.sin(time * 1.9) * 0.8;
      g.strokeStyle = 'rgba(120,150,70,.55)'; g.lineWidth = 1; g.beginPath();
      for (const t of B.grass) {
        const sw = (wind + Math.sin(time * 2.6 + t.ph) * 0.7) * t.h * 0.18;
        for (let i = -1; i <= 1; i++) { g.moveTo(t.x + i * 1.6, t.y); g.quadraticCurveTo(t.x + i * 2, t.y - t.h * 0.6, t.x + i * 2.4 + sw, t.y - t.h * (i ? 0.8 : 1)); }
      }
      g.stroke();
    }
    for (const w of B.water) {
      g.save(); roundRect(g, w.x, w.y, w.w, w.h, 18); g.clip();
      g.strokeStyle = 'rgba(190,225,255,.22)'; g.lineWidth = 1.2;
      for (let i = 0, nr = Q ? 14 : 6; i < nr; i++) {
        const rx = w.x + ((i * 53 + time * 9) % w.w), ry = w.y + ((i * 37) % w.h) + Math.sin(time + i) * 3;
        g.beginPath(); g.ellipse(rx, ry, 5 + (i % 4) * 3, 1.3, 0, 0, TAU); g.stroke();
      }
      // Moon reflection: a broken shimmering column
      const mx = w.x + w.w * 0.6;
      g.globalCompositeOperation = 'lighter';
      for (let y = w.y + 8; y < w.y + w.h - 6; y += 6) {
        const wv = Math.sin(time * 3 + y * 0.2) * 4, len = 6 + Math.sin(time * 2 + y) * 4;
        g.fillStyle = `rgba(200,220,255,${0.18 + Math.sin(time * 4 + y) * 0.08})`;
        g.fillRect(mx + wv - len / 2, y, len, 1.6);
      }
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
      }
    }
  }
  function addDecal(B, d) { d.max = d.t; if (B.decals.length > 220) B.decals.shift(); B.decals.push(d); }

  // Fog banks and cloud shadows drifting over the field.
  function drawAtmosphere(g, B) {
    if (Q === 0) return; // low quality: no fog, cloud shadows or bats
    const dark = blobSprite('#000'), fog = blobSprite('#cfe0ff');
    if (Q === 2) for (const c of B.clouds) { g.globalAlpha = 0.16; g.drawImage(dark, c.x - c.r, c.y - c.r * 0.6, c.r * 2, c.r * 1.2); }
    for (let i = 0; i < B.fog.length; i += Q === 2 ? 1 : 2) { const f = B.fog[i]; g.globalAlpha = f.a; g.drawImage(fog, f.x - f.r, f.y - f.r * 0.6, f.r * 2, f.r * 1.2); }
    g.globalAlpha = 1;
    // Bats fluttering across the night sky
    if (B.bats && B.bats.length) {
      g.fillStyle = '#0c0a10';
      for (const b of B.bats) {
        const fl = Math.sin(b.ph) , s = b.s;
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
  const SPELL_COL = { stupor:'#ff4a3a', protego:'#bfe0ff', patronum:'#e8f6ff', incendio:'#ff8a30', petrificus:'#a8d8ff', leviosa:'#fff0b0', bombarda:'#ffb030' };
  // The hero's look follows the skill tree like js/avatar.js: scarf of the leading house, robe lining of the dominant branch.
  function heroLook(B) {
    if (B.heroLook) return B.heroLook;
    let inv = null;
    try { if (typeof META !== 'undefined' && META.invest) inv = META.invest(); } catch (err) { inv = null; }
    let house = 'gr', best = -1, dom = null, dbest = 0;
    if (inv) for (const k in inv) {
      if (HERO_HOUSE[k] && inv[k] > best) { best = inv[k]; house = k; }
      if (inv[k] > dbest) { dbest = inv[k]; dom = k; }
    }
    const lining = dom && typeof AVATAR !== 'undefined' && AVATAR.PAL && AVATAR.PAL[dom] ? AVATAR.PAL[dom].c1 : '#7a1f1f';
    const sc = HERO_HOUSE[house];
    B.heroLook = { s:HERO_S, robe:'#1d1826', trim:lining, skin:'#f0c9a0', hair:'#4a3020', hairStyle:'short', scarf:[sc[0], house === 'hu' ? '#2a2a2a' : sc[1]], glow:'#fff2c0', ph:0.7,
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
  // The player casts a spell: wand raised, a coloured flash at the hero and a short streak towards (x, y).
  function heroCast(B, kind, x, y) {
    if (!B) return;
    const f = heroFeet(B), col = SPELL_COL[kind] || '#ffffff';
    const tx = x == null ? f.x - 120 : x, ty = y == null ? f.y : y;
    B.hero = { kind, cast:0.45, aim:Math.atan2(ty - (f.y - 18), tx - f.x) };
    const tp = heroPos(B);
    sparks(B, tp.x, tp.y, 10, [col, '#ffffff'], 90, 0.35);
    if (kind === 'protego') {
      const d = domeGeom(B);
      for (let i = 0; i < 5; i++) { const a = Math.PI + 0.3 + i * (Math.PI - 0.6) / 4; B.ripples.push({ x:d.x + Math.cos(a) * d.rx, y:d.y + Math.sin(a) * d.ry, t:0.9, max:0.9, color:'rgba(190,225,255,ALPHA)' }); }
      B.fx.push({ type:'protegoFlash', t:0.6, max:0.6 });
      sfx('protego', { x:d.x });
      return;
    }
    B.fx.push({ type:'heroBeam', x:tp.x, y:tp.y, x2:tx, y2:ty, color:col, kind, t:0.28, max:0.28 });
    if (kind === 'bombarda') {
      sparks(B, tx, ty, 40, ['#ffd060', '#ff8030', '#ffffff'], 220, 0.7, 120); smoke(B, tx, ty, 12, '60,50,45', 7, 18);
      B.fx.push({ type:'ring', x:tx, y:ty, r:6, r2:70, color:'#ffb040', t:0.4, max:0.4, w:4, glow:true });
      addDecal(B, { kind:'scorch', x:tx, y:ty + 6, r:28, t:6 }); B.shake = Math.max(B.shake || 0, 0.3);
      sfx('bombarda', { x:tx });
    } else if (kind === 'incendio') {
      for (let i = 0; i < 16; i++) addP(B, { x:tx + rand(-14, 14), y:ty + rand(-6, 8), vx:rand(-10, 10), vy:-rand(30, 70), g:0, drag:0.8, life:0.7, max:0.7, size:2, color:pickOne(['#ff9a30', '#ffd060', '#ff5020']), kind:'mote' });
      sfx('mollyZap', { x:tx });
    } else if (kind === 'stupor') { B.fx.push({ type:'flash', x:tx, y:ty, t:0.3, max:0.3 }); sparks(B, tx, ty, 12, ['#ff4a3a', '#fff'], 120, 0.35); sfx('stupor', { x:tx }); }
    else if (kind === 'patronum') { B.fx.push({ type:'ring', x:tx, y:ty, r:8, r2:80, color:'#e8f6ff', t:0.55, max:0.55, w:4, glow:true }); sfx('patronus', { x:tx }); }
    else if (kind === 'petrificus') { B.fx.push({ type:'ring', x:tx, y:ty, r:4, r2:40, color:'#a8d8ff', t:0.45, max:0.45, w:3, glow:true }); sparks(B, tx, ty, 10, ['#a8d8ff', '#ffffff'], 70, 0.5); sfx('icy', { x:tx }); }
    else if (kind === 'leviosa') { for (let i = 0; i < 10; i++) addP(B, { x:tx + rand(-10, 10), y:ty + rand(-4, 6), vx:rand(-6, 6), vy:-rand(20, 45), g:0, drag:0.5, life:0.9, max:0.9, size:2.4, color:pickOne(['#fff0b0', '#ffffff']), kind:'star' }); sfx('charm', { x:tx }); }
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
    const glowCol = pcast ? SPELL_COL[B.hero.kind] || '#fff' : c.skillT > 0 ? c.skillCol : o.glow;
    const walking = c.state === 'walk', ph = c.walk || 0;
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
    if (c.hurtT > 0 && Math.sin(time * 60) > 0) g.globalAlpha *= 0.55;
    wizard(g, glowCol === o.glow ? o : Object.assign({}, o, { glow:glowCol }), champAim(B, c), cast, time, false, null, { tier, spec:'a', house:o.house, wind:0 });
    g.restore();
    if (cast > 0.05) { const tp = heroPos(B); g.save(); g.globalCompositeOperation = 'lighter'; glow(g, tp.x, tp.y, 16 * Math.min(1, cast * 3), glowCol, 0.9); g.restore(); }
    if (c.shield > 0) { // Protego on himself: a shimmering bubble
      const a = 0.45 + Math.sin(time * 6) * 0.12;
      g.strokeStyle = `rgba(190,225,255,${a.toFixed(3)})`; g.lineWidth = 2; g.beginPath(); g.ellipse(c.x, c.y - 18, 20, 27, 0, 0, TAU); g.stroke();
      g.fillStyle = 'rgba(160,210,255,.1)'; g.fill();
      g.strokeStyle = 'rgba(230,245,255,.5)'; g.lineWidth = 1; g.beginPath(); g.ellipse(c.x - 5, c.y - 30, 7, 10, -0.4, Math.PI * 1.1, Math.PI * 1.6); g.stroke();
    }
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
    if (kind === 'stupor') { // stunning blast: red rings and a burst of red sparks
      sparks(B, x, y - 8, 30, ['#ff4a3a', '#ff9a7a', '#fff'], 200, 0.5);
      B.fx.push({ type:'ring', x, y, r:6, r2:r, color:'#ff5a4a', t:0.45, max:0.45, w:6, glow:true });
      B.fx.push({ type:'ring', x, y, r:4, r2:r * 0.55, color:'#ffd0c0', t:0.3, max:0.3, w:3, glow:true });
      B.fx.push({ type:'flash', x, y:y - 8, t:0.35, max:0.35 });
      B.shake = Math.max(B.shake || 0, 0.12);
    } else if (kind === 'protego') {
      B.fx.push({ type:'ring', x, y:y - 16, r:8, r2:r + 10, color:'#bfe0ff', t:0.5, max:0.5, w:4, glow:true });
      sparks(B, x, y - 18, 16, ['#bfe0ff', '#fff'], 90, 0.5);
    } else if (kind === 'incendio') {
      sparks(B, x, y, 26, ['#ff7a20', '#ffc040', '#fff2c0'], 150, 0.6, 80); smoke(B, x, y, 6, '60,40,30', 6, 18);
      B.fx.push({ type:'ring', x, y, r:6, r2:r, color:'#ff8a30', t:0.4, max:0.4, w:5, glow:true });
      addDecal(B, { kind:'scorch', x, y:y + 6, r:r * 0.7, t:6 });
    } else if (kind === 'chain') {
      for (const e of targets || []) sparks(B, e.x, e.y - 10, 8, ['#9fd0ff', '#ffffff'], 100, 0.35);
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
    g.fillStyle = o.robe;
    g.beginPath(); g.moveTo(-5, -17 + br); g.quadraticCurveTo(-9, -6, -10, 0); g.quadraticCurveTo(0, 3, 10, 0); g.quadraticCurveTo(9, -6, 5, -17 + br); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.beginPath(); g.moveTo(1, -17 + br); g.quadraticCurveTo(7, -6, 10, 0); g.quadraticCurveTo(5, 2.4, 1, 1.5); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.08)';
    g.beginPath(); g.moveTo(-5, -17 + br); g.quadraticCurveTo(-9, -6, -10, 0); g.lineTo(-7, 0.5); g.quadraticCurveTo(-6, -8, -3, -17 + br); g.closePath(); g.fill();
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
        g.strokeStyle = '#3b2615'; g.lineWidth = 1.3; line(g, hx, hyy, tx, ty);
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
      default: star(g, 0, 0, 8, 0);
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
    if (wings < 0.5) { line(g, -7, -6, -8, 0); line(g, -4, -6, -4, 0); line(g, 4, -7, 5, 0); line(g, 7, -7, 7.5, 0); }
    else { line(g, -7, -7, -11, -3); line(g, -4, -7, -8, -2); line(g, 5, -8, 9, -4); line(g, 7, -8, 11, -5); }
    g.strokeStyle = '#7a6a58'; g.lineWidth = 2; g.beginPath(); g.moveTo(-9, -9); g.quadraticCurveTo(-14, -8 + flap, -15, -3); g.stroke(); // tail
    g.fillStyle = '#8a7a66'; ellipse(g, -2, -9, 9, 4.6); // horse body
    g.fillStyle = '#a8a8ae'; ellipse(g, 5, -11, 5.5, 5); // feathered chest
    // Wings
    g.fillStyle = '#9a9aa2';
    if (wings > 0.5) {
      for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(0, -12); g.lineTo(-10, -12 - sd * 2 - (12 + flap * 8)); g.lineTo(-16, -10 - (6 + flap * 6)); g.lineTo(-3, -9); g.closePath(); g.fill(); }
    } else {
      g.beginPath(); g.moveTo(4, -13); g.quadraticCurveTo(-6, -16, -10, -9); g.quadraticCurveTo(-2, -10, 4, -9); g.closePath(); g.fill();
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
    const hb = alert ? -2 : preen ? 5 : Math.sin(time * 1.2) * 0.8;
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
    g.strokeStyle = '#4a3420'; g.lineWidth = 2.3; g.lineCap = 'round';
    line(g, -7, -6, -7.5 + step, 0); line(g, -4, -6, -4 - step, 0); line(g, 4, -6, 4.5 + step, 0); line(g, 7, -6, 7 - step, 0);
    g.strokeStyle = '#3a2614'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-9, -9); g.quadraticCurveTo(-14, -6 + Math.sin(time * 3), -13, -1); g.stroke();
    g.fillStyle = '#6e4c2c'; ellipse(g, -1, -9, 9.5, 4.4);
    g.fillStyle = 'rgba(255,255,255,.08)'; ellipse(g, -2, -11, 6, 1.6);
    if (tier >= 3) { // spec A: gold star paint on the flank; spec B: red war paint
      if (sp === 'a') { g.fillStyle = '#ffd760'; star(g, -4, -9, 2, 0.3); star(g, 0, -8, 1.3, 0.8); star(g, -7, -8, 1.1, 0.1); }
      else { g.strokeStyle = '#b03020'; g.lineWidth = 1; for (let i = 0; i < 3; i++) line(g, -6 + i * 3, -12, -7 + i * 3, -7); }
    }
    if (tier >= 4 && pose.house) { g.fillStyle = pose.house[0]; poly(g, [[-6, -13.2], [3, -13.2], [2, -9.5], [-5, -9.5]]); g.fillStyle = pose.house[1]; g.fillRect(-6, -10, 8, 0.9); }
    // Human torso
    g.fillStyle = '#c89a74'; g.beginPath(); g.moveTo(5, -11); g.lineTo(9, -11); g.lineTo(8.5, -22); g.lineTo(5.5, -22); g.closePath(); g.fill();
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
      g.strokeStyle = 'rgba(0,0,0,.15)'; g.lineWidth = 0.5; line(g, -3, -6, 3, -5);
      g.fillStyle = '#c8b8a0'; circle(g, 0, -12, 3.4);
      g.beginPath(); g.moveTo(-2.5, -13); g.lineTo(-8, -15 + Math.sin(time * 3 + ph) * 0.8); g.lineTo(-2.5, -11); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(2.5, -13); g.lineTo(8, -15 + Math.sin(time * 3 + ph + 1) * 0.8); g.lineTo(2.5, -11); g.closePath(); g.fill();
      g.fillStyle = '#5a8acc'; circle(g, -1.2, -12.3, 1); circle(g, 1.2, -12.3, 1);
      g.fillStyle = '#111'; circle(g, -1.1, -12.2, 0.45); circle(g, 1.3, -12.2, 0.45);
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
      if (item === 'knife') { g.strokeStyle = '#ccd'; g.lineWidth = 0.9; if (throwArm) line(g, 2, -9, 3 - wind * 2, -13 - wind * 2); else line(g, 3, -7, 5.5 + Math.cos(aim) * 2, -9 + Math.sin(aim) * 2); }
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
    // rough hide tunic
    g.fillStyle = hide; poly(g, [[-12, -36], [12, -36], [13, -12], [7, -10], [0, -13], [-7, -10], [-13, -12]]);
    g.fillStyle = 'rgba(0,0,0,.18)'; poly(g, [[3, -36], [12, -36], [13, -12], [7, -10], [3, -12]]);
    g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.4; line(g, -12, -20, 12, -20);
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
    const busy = t.cast > 0 || t.wind > 0 || t.sq > 0 || t.dive;
    let c = bodyCache.get(t);
    const stale = !c || c.x !== t.x || c.y !== t.y || c.sel !== !!sel || time < c.t || time - c.t >= (busy ? TOWER_REFRESH[Q].busy : TOWER_REFRESH[Q].idle);
    if (stale) {
      if (!c) { c = { cv:document.createElement('canvas') }; c.cv.width = GREY_W; c.cv.height = GREY_H; bodyCache.set(t, c); }
      const s = c.cv.getContext('2d');
      s.setTransform(1, 0, 0, 1, 0, 0); s.clearRect(0, 0, GREY_W, GREY_H);
      s.setTransform(1, 0, 0, 1, GREY_OX - t.x, GREY_OY - t.y);
      drawTowerBody(s, t, time, sel);
      c.t = time; c.x = t.x; c.y = t.y; c.sel = !!sel;
    }
    g.drawImage(c.cv, t.x - GREY_OX, t.y - GREY_OY);
  }
  function drawTower(g, t, time, sel) {
    if (!(t.disabled > 0)) { if (greyCache.has(t)) greyCache.delete(t); drawTowerCached(g, t, time, sel); return; }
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
  }
  function drawTowerBody(g, t, time, sel) {
    const f = FIG[t.k] || FIG.diak;
    const drop = t.drop > 0 ? t.drop : 0;
    const dy = -70 * Math.pow(drop / 0.35, 2);
    let sx = 1, sy = 1;
    if (t.sq > 0) { const k = Math.sin(t.sq / 0.2 * Math.PI); sx = 1 + 0.12 * k; sy = 1 - 0.14 * k; }
    const wind = t.wind > 0 && t.windMax ? 1 - t.wind / t.windMax : 0; // anticipation progress 0..1
    if (wind) { sx *= 1 + 0.05 * wind; sy *= 1 - 0.07 * wind; } // crouch before the strike
    if (drop > 0) g.globalAlpha = 1 - drop / 0.35 * 0.4;
    const lvl = Math.min(4, t.lvl || 1), lift = TOP[lvl].lift;
    g.drawImage(platformSprite(t), t.x - PLAT_OX, t.y + dy - PLAT_OY);
    platformBack(g, t, time, t.x, t.y + dy);
    const fx = t.x, fy = t.y + 8 + dy + lift;
    const aim = t.aim == null ? -0.4 : t.aim, cast = t.cast || 0;
    const pose = { wind, tier:lvl, spec:t.spec, house:HOUSE_PAL[HOUSE_OF[t.k] || 'gr'] };
    const idle = Q > 0 && !t.alert && (t.idle || 0) > 2.5 && !(cast > 0); // no idle extras on low quality
    if (lvl >= 4) { // a soft aura under the master's feet
      g.save(); g.globalCompositeOperation = 'lighter';
      glow(g, fx, fy - 2, 24, t.spec === 'b' ? 'rgba(140,200,255,.7)' : 'rgba(255,200,90,.7)', 0.28 + 0.08 * Math.sin(time * 2.5 + t.x));
      g.restore();
    }
    g.save(); g.translate(fx, fy); g.scale(FS * sx, FS * sy);
    if (f.custom) {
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
      if (lvl >= 2) { g.fillStyle = '#e8c46a'; g.font = 'bold 4px Georgia'; g.textAlign = 'center'; g.fillText('WWW', 0, -1.5 * big); }
      const cols = ['#d33', '#e9b120', '#3a8ad8'];
      if (lvl >= 4) for (let i = 0; i < 4; i++) { g.fillStyle = cols[i % 3]; g.fillRect(-6 + i * 3.2, -16, 1.8, 7); g.fillStyle = '#fff'; poly(g, [[-6 + i * 3.2, -16], [-4.2 + i * 3.2, -16], [-5.1 + i * 3.2, -18.5]]); }
      g.save(); g.translate(0, -9 * big); g.rotate(aim - (wind ? 0.4 * wind : 0));
      for (let i = 0; i < 3; i++) { g.fillStyle = cols[i]; g.fillRect(0, -4 + i * 2.8, 10 - (cast > 0 && i === 1 ? 5 : 0), 2.4); }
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
    } else if (k.look === 'elf') {
      shadow(g, 0, 0, 4, 1.5);
      const bob = walking ? Math.abs(Math.sin(ph)) * 2 : lunge * 1.5;
      g.translate(0, -bob);
      g.fillStyle = '#e8e0d0'; poly(g, [[-3, -9], [3, -9], [3.5, -2.5], [-3.5, -2.5]]);
      g.strokeStyle = '#b8a890'; g.lineWidth = 1.3; line(g, -1.2, -3, -1.4 - (walking ? Math.sin(ph) : 0), 0); line(g, 1.2, -3, 1.4 + (walking ? Math.sin(ph) : 0), 0);
      g.fillStyle = '#c8b8a0'; circle(g, 0, -12, 3.4);
      poly(g, [[-2.5, -13], [-8, -15], [-2.5, -11]]); poly(g, [[2.5, -13], [8, -15], [2.5, -11]]);
      g.fillStyle = '#5a8acc'; circle(g, -1.2, -12.3, 1); circle(g, 1.2, -12.3, 1);
      g.fillStyle = '#a84a3a'; g.beginPath(); g.arc(0, -14, 3.3, Math.PI, TAU); g.fill();
      g.save(); g.translate(3, -8); g.rotate(fight ? -1.2 + lunge * 2 : -0.4);
      g.strokeStyle = '#5a3a20'; g.lineWidth = 1; line(g, 0, 0, 0, -3); g.fillStyle = '#d8dce4'; g.fillRect(-0.5, -7, 3, 4); // a cleaver
      g.restore();
    } else if (k.look === 'stag') {
      drawStag(g, 0, 0, time, 0.7 + 0.3 * lunge, walking, 1.1);
    } else { // an extra suit of armour
      g.restore(); g.save(); g.globalAlpha = Math.min(1, (k.life || 1) / 0.4);
      drawArmour(g, k, time); g.restore(); return;
    }
    g.restore();
  }
  const DA_SCARF = { gr:['#8e1b1b', '#d9a520'], ho:['#1e3a7a', '#b08d57'], hu:['#d9a520', '#1a1a1a'] };
  function drawKnight(g, k, time) {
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
  function legs(g, ph, color, spread) {
    const sw = Math.sin(ph) * 3;
    g.strokeStyle = color; g.lineWidth = 2.3; g.lineCap = 'round';
    line(g, -spread, -7, -spread + sw, 0); line(g, spread, -7, spread - sw, 0);
  }
  function deathEater(g, e, ph, time) {
    legs(g, ph, '#111', 2);
    const bob = -Math.abs(Math.cos(ph)) * 1.2;
    g.fillStyle = '#121217';
    g.beginPath(); g.moveTo(-4, -16 + bob); g.quadraticCurveTo(-12, -12 + Math.sin(time * 7) * 2, -14, -4 + Math.sin(time * 6) * 2); g.lineTo(-8, -3); g.closePath(); g.fill(); // cloak tail
    g.beginPath(); g.moveTo(-4.5, -18 + bob); g.quadraticCurveTo(-8, -8, -9, -2);
    for (let i = 0; i <= 6; i++) g.lineTo(-9 + i * 3, -2 + ((i % 2) ? 2 : 0) + Math.sin(time * 8 + i) * 0.8);
    g.quadraticCurveTo(7, -8, 4.5, -18 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(120,120,140,.25)'; g.beginPath(); g.moveTo(-4.5, -18 + bob); g.quadraticCurveTo(-8, -8, -9, -2); g.lineTo(-6, -2); g.quadraticCurveTo(-5, -10, -2, -18 + bob); g.closePath(); g.fill();
    g.fillStyle = '#0c0c10'; circle(g, 0, -22 + bob, 5.3);
    g.fillStyle = '#c9ccd2'; ellipse(g, 1.8, -21.5 + bob, 3, 3.6);
    g.fillStyle = '#222'; circle(g, 2.6, -22.5 + bob, 0.7); circle(g, 0.6, -22.5 + bob, 0.7);
    g.strokeStyle = '#8a8d94'; g.lineWidth = 0.4; line(g, 1.8, -24.5 + bob, 1.8, -19 + bob);
    g.strokeStyle = '#18181e'; g.lineWidth = 3; line(g, 1, -15 + bob, 7, -12 + bob);
    g.strokeStyle = '#2a1a10'; g.lineWidth = 1.2; line(g, 7, -12 + bob, 13, -14 + bob);
    glow(g, 13, -14 + bob, 4, 'rgba(90,255,120,.6)', 0.5 + Math.sin(time * 6) * 0.3);
  }
  function bellatrix(g, e, ph, time) {
    legs(g, ph, '#111', 2.2);
    const bob = -Math.abs(Math.cos(ph)) * 1.2;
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
    g.strokeStyle = '#e9dcd2'; g.lineWidth = 2.2; line(g, 3, -22 + bob, 9, -27 + bob + raise * 4);
    g.strokeStyle = '#2a1a10'; g.lineWidth = 1.2; line(g, 9, -27 + bob + raise * 4, 14, -32 + bob + raise * 4);
    glow(g, 14, -32 + bob + raise * 4, 8, 'rgba(120,255,140,.75)', 0.75);
  }
  function werewolf(g, e, ph) {
    const gal = Math.sin(ph * 1.3), bob = -Math.abs(Math.cos(ph * 1.3)) * 2;
    g.strokeStyle = '#4b4238'; g.lineWidth = 2.6; g.lineCap = 'round';
    line(g, -7, -8 + bob, -9 + gal * 4, 0); line(g, -5, -8 + bob, -4 - gal * 4, 0);
    line(g, 6, -8 + bob, 4 + gal * 4, 0); line(g, 8, -8 + bob, 10 - gal * 4, 0);
    g.fillStyle = '#5e5446'; ellipse(g, 0, -11 + bob, 11, 5.5);
    g.fillStyle = '#6e6453'; ellipse(g, -1, -13 + bob, 8, 3);
    g.strokeStyle = '#4b4238'; g.lineWidth = 0.8; for (let i = 0; i < 6; i++) line(g, -6 + i * 2.2, -15.5 + bob, -7 + i * 2.2, -17.5 + bob); // bristling fur
    g.strokeStyle = '#5e5446'; g.lineWidth = 3; g.beginPath(); g.moveTo(-10, -12 + bob); g.quadraticCurveTo(-16, -16 + bob + gal * 2, -18, -10 + bob); g.stroke();
    g.fillStyle = '#5e5446'; ellipse(g, 11, -16 + bob, 5, 4.2);
    g.beginPath(); g.moveTo(14, -18 + bob); g.lineTo(20, -15 + bob); g.lineTo(14, -13 + bob); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(8, -19 + bob); g.lineTo(9, -24 + bob); g.lineTo(11, -19.5 + bob); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(11, -19.5 + bob); g.lineTo(13, -24 + bob); g.lineTo(14, -19 + bob); g.closePath(); g.fill();
    glow(g, 13, -17.5 + bob, 3, 'rgba(255,210,60,.9)', 0.9);
    g.fillStyle = '#eee'; g.fillRect(16, -14.6 + bob, 1, 1.3); g.fillRect(18, -14.8 + bob, 1, 1.2);
  }
  function spider(g, e, ph) {
    g.strokeStyle = '#1a1410'; g.lineWidth = 1.4; g.lineCap = 'round';
    for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) {
      const w = Math.sin(ph * 2 + i * 1.6 + (sd > 0 ? Math.PI : 0)) * 2.5;
      const bx = -3 + i * 2.6, kx = bx - 3 + i * 1.5 + w, ky = -9 + sd * 5;
      g.beginPath(); g.moveTo(bx, -5); g.lineTo(kx, ky - 3); g.lineTo(kx + (i - 1.5) * 2.5, -1 + sd * 2); g.stroke();
    }
    g.fillStyle = '#231a14'; ellipse(g, -5, -7, 6.5, 5);
    g.fillStyle = '#3a2a1e'; ellipse(g, -6, -9, 3, 2);
    g.strokeStyle = '#3a2c20'; g.lineWidth = 0.6; for (let i = 0; i < 7; i++) { const a = i * 0.9; line(g, -5 + Math.cos(a) * 6, -7 + Math.sin(a) * 4.6, -5 + Math.cos(a) * 7.8, -7 + Math.sin(a) * 6); }
    g.fillStyle = '#1d1511'; ellipse(g, 3, -6, 4, 3.4);
    g.fillStyle = '#ff3030'; for (let i = 0; i < 4; i++) circle(g, 5 + (i % 2), -7.5 + i * 0.9, 0.6);
    g.strokeStyle = '#1d1511'; g.lineWidth = 1; line(g, 6.5, -5, 8, -3.5);
  }
  function inferus(g, e, ph) {
    const sh = Math.sin(ph * 0.7) * 2;
    g.save(); g.rotate(sh * 0.03);
    legs(g, ph * 0.7, '#8a96a0', 1.8);
    g.fillStyle = '#5a6068'; g.beginPath(); g.moveTo(-4, -17); g.lineTo(-5, -4);
    for (let i = 0; i <= 5; i++) g.lineTo(-5 + i * 2, -4 + ((i % 2) ? 3 : 0));
    g.lineTo(4, -17); g.closePath(); g.fill();
    g.strokeStyle = '#aab6c0'; g.lineWidth = 2; line(g, 2, -15, 10, -14 + sh * 0.3); line(g, -1, -15, 8, -12 - sh * 0.3);
    g.fillStyle = '#b6c2cc'; circle(g, 0.5, -21, 4.2);
    glow(g, 2.4, -21.6, 2.4, 'rgba(220,255,255,.9)', 0.9); glow(g, 0, -21.6, 2.4, 'rgba(220,255,255,.9)', 0.9);
    g.fillStyle = '#2a3036'; g.fillRect(-0.4, -18.6, 3, 0.8);
    g.restore();
  }
  function troll(g, e, ph, time, scale, palette) {
    const p = palette || { skin:'#7d8a66', dark:'#56603f', cloth:'#5a4630' };
    const sw = Math.sin(ph * 0.6) * 3, bob = -Math.abs(Math.cos(ph * 0.6)) * 1.5;
    g.save(); g.scale(scale, scale);
    // Legs and feet
    g.strokeStyle = p.dark; g.lineWidth = 4.6; g.lineCap = 'round';
    line(g, -3, -8, -3 + sw, 0); line(g, 3, -8, 3 - sw, 0);
    g.fillStyle = p.dark; ellipse(g, -2 + sw, 0.4, 2.8, 1.4); ellipse(g, 4 - sw, 0.4, 2.8, 1.4);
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
    const cs = Math.sin(time * 2.4 + (e.seed || 0)) * 0.3;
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
    const fl = Math.sin(time * 2 + e.seed) * 3;
    g.save(); g.translate(0, -8 + fl);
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
    g.fillStyle = '#000'; ellipse(g, 2, -18, 3.5, 4.5);
    g.strokeStyle = '#7a8088'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(5, -10); g.lineTo(11, -12 + Math.sin(time * 3) * 2); g.stroke();
    for (let i = -1; i <= 1; i++) line(g, 11, -12 + Math.sin(time * 3) * 2, 14, -13 + i * 1.6 + Math.sin(time * 3) * 2);
    g.restore();
  }


  // Fenrir Greyback: a huge grey werewolf on two legs, hunched, long clawed arms. howl > 0: head thrown back.
  function fenrir(g, e, ph, time) {
    const howl = e.howl > 0, w = ph * 1.1, sw = Math.sin(w), bob = -Math.abs(Math.cos(w)) * 1.4;
    const fur = '#6e6a62', dark = '#4a4741', light = '#8e8a80';
    g.lineCap = 'round';
    g.strokeStyle = dark; g.lineWidth = 3.4;
    g.beginPath(); g.moveTo(-4, -17 + bob); g.quadraticCurveTo(-12, -16 + bob + sw * 2, -15, -9 + bob); g.stroke(); // tail
    const leg = (s, col) => { // digitigrade: hip - knee - hock - paw
      g.strokeStyle = col; g.lineWidth = 3.4;
      g.beginPath(); g.moveTo(-1, -17 + bob); g.lineTo(2 + s * 3, -10); g.lineTo(-2 + s * 3.5, -4); g.lineTo(1 + s * 4, 0); g.stroke();
      g.fillStyle = col; ellipse(g, 2 + s * 4, 0, 2.6, 1.2);
    };
    const lean = howl ? 0.15 : 0.5;
    const shx = Math.sin(lean) * 16, shy = -17 + bob - Math.cos(lean) * 16;
    const arm = (side, col) => {
      let hx, hy;
      if (howl) { hx = shx + side * 6 + 6; hy = shy + 4 - side * 2; }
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
    g.fillStyle = dark;
    for (let i = 0; i < 6; i++) { const yy = -16 + i * 3; poly(g, [[-6.5, yy], [-10 - (i % 2) * 2, yy + 1 + Math.sin(time * 5 + i) * 0.5], [-6, yy + 2.6]]); }
    g.restore();
    leg(sw, fur);
    // head
    const hx = howl ? shx + 1 : shx + 4, hy = howl ? shy - 5 : shy - 1, ang = howl ? -1.15 : 0.15;
    g.save(); g.translate(hx, hy); g.rotate(ang);
    g.fillStyle = dark; for (let i = 0; i < 6; i++) { const an = Math.PI * 0.55 + i * 0.32; poly(g, [[Math.cos(an) * 3, Math.sin(an) * 3], [Math.cos(an) * 8.5, Math.sin(an) * 7.5], [Math.cos(an + 0.25) * 3, Math.sin(an + 0.25) * 3]]); } // wild mane
    g.fillStyle = fur; ellipse(g, 0, 0, 5, 4.2);
    poly(g, [[2, -2.6], [10, -1], [10, 1.2], [2, 2.6]]);
    if (howl) {
      g.fillStyle = '#3a1010'; poly(g, [[3, 0.6], [10, 0.6], [9.5, 3.6], [3, 2.2]]);
      g.fillStyle = fur; poly(g, [[3, 2.2], [9.5, 3.6], [9, 5], [2.5, 3.6]]);
      g.fillStyle = '#eee'; g.fillRect(8.4, 0.6, 0.7, 1.4); g.fillRect(8, 2.4, 0.7, 1.2);
    } else { g.fillStyle = '#eee'; g.fillRect(6, 1.2, 0.8, 1.4); g.fillRect(8, 1.1, 0.8, 1.3); }
    g.fillStyle = '#1a1414'; circle(g, 10, -0.6, 1);
    g.fillStyle = dark; poly(g, [[-2, -3.5], [-4.5, -8.5], [0.5, -4]]); poly(g, [[0, -3.8], [-1, -8.8], [2.2, -3.6]]);
    glow(g, 2.6, -1.6, 2.8, 'rgba(255,210,60,.95)', 0.95);
    g.fillStyle = '#fff6c0'; circle(g, 2.6, -1.6, 0.6);
    g.restore();
    arm(1, fur);
  }
  // Nagini: a giant snake with green-grey scales; the body slithers in a sine wave behind the raised head.
  const nagPts = [];
  function nagini(g, e, ph, time) {
    const N = 16;
    for (let i = 0; i <= N; i++) {
      const u = i / N, wave = Math.sin(ph * 1.6 - u * 7) * 3.2 * (0.4 + u * 0.6);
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
    const nb = nagPts[N], hx = 7, hy = -13 + Math.sin(time * 2 + (e.seed || 0)) * 1.2;
    for (const [col, lw] of [['#2a3224', 7.4], ['#5e6e4c', 6]]) {
      g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(nb[0], nb[1]); g.quadraticCurveTo(nb[0] + 7, nb[1], hx - 1.5, hy + 1); g.stroke();
    }
    g.strokeStyle = '#a8a878'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(nb[0] + 1.5, nb[1] + 1.5); g.quadraticCurveTo(nb[0] + 8.5, nb[1] + 1, hx, hy + 2.5); g.stroke();
    g.fillStyle = '#56664a'; ellipse(g, hx + 2.5, hy, 5.4, 3.2, 0.1);
    g.fillStyle = '#3a4630'; ellipse(g, hx + 1.5, hy - 1.2, 3, 1.2, 0.1);
    g.fillStyle = '#e8c040'; ellipse(g, hx + 4, hy - 1.2, 1.1, 0.85);
    g.fillStyle = '#000'; g.fillRect(hx + 3.85, hy - 1.9, 0.4, 1.4);
    if (Math.sin(time * 3 + (e.seed || 0)) > 0.4) { // flicking forked tongue
      const tx = hx + 7.6; g.strokeStyle = '#c02030'; g.lineWidth = 0.6;
      line(g, tx, hy + 0.6, tx + 3.5, hy + 0.7); line(g, tx + 3.5, hy + 0.7, tx + 5, hy - 0.3); line(g, tx + 3.5, hy + 0.7, tx + 5, hy + 1.7);
    }
  }
  // Lord Voldemort: pale, noseless, red slit eyes, flowing black robes; glides instead of walking.
  // cast > 0: wand raised; shielded: a shimmering green aura (Nagini protects him).
  const VOLD_S = 1.3;
  function voldemort(g, e, ph, time) {
    const seed = e.seed || 0, hov = -2.5 + Math.sin(time * 2 + seed) * 1.2, tr = Math.sin(time * 3 + seed), cast = e.cast > 0;
    g.save(); g.translate(0, hov);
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
    // arm and the yew wand
    const hx = cast ? 10 : 8, hyy = cast ? -30 : -16, wx = cast ? 16 : 13, wy = cast ? -36 : -17;
    g.strokeStyle = '#0e0c10'; g.lineWidth = 3; g.lineCap = 'round'; line(g, 3, -23, hx, hyy);
    g.fillStyle = '#dfe2dc'; circle(g, hx, hyy, 1.4);
    g.strokeStyle = '#d8ccb0'; g.lineWidth = 1.1; line(g, hx, hyy, wx, wy);
    g.globalCompositeOperation = 'lighter';
    if (cast) { glow(g, wx, wy, 11, 'rgba(90,255,120,.95)', 0.9); g.fillStyle = '#eaffea'; circle(g, wx, wy, 1.3); }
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

  function drawEnemy(g, e, time, frozen) {
    const ph = e.walk || 0;
    const big = e.def.size ? e.def.size / 24 : 1;
    // Death Eaters arrive as streaks of black smoke and materialise.
    if (e.k === 'halalfalo' && e.spawnT > 0.3) {
      g.save(); g.translate(e.x, e.y - 10);
      for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(8,6,12,${0.5 - i * 0.07})`; circle(g, -(e.face || 1) * i * 6, Math.sin(time * 9 + i) * 2, 9 - i); }
      g.restore();
      return;
    }
    g.save(); g.translate(e.x, e.y + 8);
    let sink = 0;
    if (e.dying != null) { // per-type death animation (see death())
      const max = e.dieMax || 0.6, p = clamp01(1 - e.dying / max), fc = e.face || 1, dk = e.deathKind;
      const fadeAt = dk === 'topple' || dk === 'fall' ? 0.55 : 0.4;
      g.globalAlpha = p < fadeAt ? 1 : Math.max(0, (1 - p) / (1 - fadeAt));
      if (dk === 'fall') { const k = easeOut(Math.min(1, p * 3)); g.rotate(-fc * k * 1.45); g.translate(0, -k * 2); }
      else if (dk === 'topple') { const k = Math.min(1, p * 1.7); g.rotate(fc * k * k * 1.35); }
      else if (dk === 'flip') { const k = Math.min(1, p * 4); g.translate(0, -8 * Math.sin(k * Math.PI) - 6 * k); g.scale(1, 1 - 2 * k); g.translate(0, k * 6); }
      else if (dk === 'ash') sink = Math.min(1, p * 1.3);
      else if (dk === 'ecto') { g.translate(0, -p * 34); g.scale(1 + p * 0.4, 1 - p * 0.3); }
      else if (dk === 'collapse') { const k = Math.min(1, p * 2); g.scale(1 + k * 0.15, 1 - k * 0.55); }
      else g.translate(0, p * 4);
    }
    let rise = 0;
    if (sink > 0) rise = sink; // crumbling into the ground
    if (e.k === 'inferus' && e.spawnT > 0) rise = e.spawnT / 0.9; // climbing out of the ground
    if (e.k === 'akromantula' && e.spawnT > 0) { // dropping on a silk thread
      const h = 70 * (e.spawnT / 0.6);
      g.strokeStyle = 'rgba(230,230,230,.5)'; g.lineWidth = 0.6; line(g, 0, -h - 80, 0, -h - 8);
      g.translate(0, -h);
    }
    if (e.k === 'halalfalo' && e.spawnT > 0) g.globalAlpha = 1 - e.spawnT / 0.3;
    if (!e.def.flying) shadow(g, 0, 0, 8 * big, 3 * big);
    else { g.fillStyle = 'rgba(0,0,0,.22)'; ellipse(g, 0, 2, 7, 2.5); }
    if (rise > 0) { g.beginPath(); g.rect(-40, -90, 80, 90); g.clip(); g.translate(0, rise * 36); }
    let sx = 1, sy = 1;
    if (e.hitT > 0) { // hit reaction: squash, pushed away from the hit and tilted back
      const k = e.hitT / 0.12, dir = e.hitDir || -(e.face || 1);
      sx = 1 + 0.12 * k; sy = 1 - 0.1 * k; g.translate(dir * 2.5 * k, 0); g.rotate(dir * 0.12 * k);
    }
    if (e.blocked > 0 && !(e.stun > 0) && e.dying == null) g.translate((e.face || 1) * Math.max(0, Math.sin(time * 12 + (e.seed || 0))) * 3, 0); // striking at the blocker
    if (e.danceT > 0 && e.dying == null) { // Tarantallegra: hopping and twisting on the spot
      g.translate(Math.sin(time * 14 + (e.seed || 0)) * 3, -Math.abs(Math.sin(time * 14 + (e.seed || 0))) * 5);
      g.rotate(Math.sin(time * 7 + (e.seed || 0)) * 0.25);
    }
    g.scale((e.face || 1) * FS * sx, FS * sy);
    switch (e.k) {
      case 'halalfalo': deathEater(g, e, ph, time); break;
      case 'bellatrix': g.scale(1.25, 1.25); bellatrix(g, e, ph, time); break;
      case 'farkas': werewolf(g, e, ph); break;
      case 'akromantula': spider(g, e, ph); break;
      case 'inferus': inferus(g, e, ph); break;
      case 'troll': troll(g, e, ph, time, 1.15); break;
      case 'orias': troll(g, e, ph, time, 1.75, { skin:'#c09a76', dark:'#7a5a40', cloth:'#4a3a2a', hide:'#6e5236', beard:'#4a3020', hair:'#4a3020' }); break;
      case 'dementor': dementor(g, e, ph, time); break;
      case 'fenrir': g.scale(1.45, 1.45); fenrir(g, e, ph, time); break;
      case 'nagini': g.scale(1.35, 1.35); nagini(g, e, ph, time); break;
      case 'voldemort': g.scale(VOLD_S, VOLD_S); voldemort(g, e, ph, time); break;
    }
    // Hit flash / time-turner frost as cheap additive glows (canvas filters are slow)
    if (e.flash > 0 || frozen) {
      g.globalCompositeOperation = 'lighter';
      glow(g, 0, -12, 14 * (FLASH_R[e.k] || 1), frozen ? 'rgba(120,170,255,.7)' : 'rgba(255,255,255,.9)', frozen ? 0.6 : Math.min(1, e.flash / 0.08));
      g.globalCompositeOperation = 'source-over';
    }
    if (e.pigT > 0 && e.dying == null) { // Hagrid's curse: a curly pink pig's tail and a pink shimmer
      g.strokeStyle = '#ff9ac0'; g.lineWidth = 1.3; g.beginPath();
      for (let i = 0; i < 14; i++) { const an = i * 0.7 + time * 6, r = 1 + i * 0.18; g.lineTo(-8 - i * 0.35 + Math.cos(an) * r, -10 + Math.sin(an) * r); }
      g.stroke();
      g.globalCompositeOperation = 'lighter'; glow(g, 0, -12, 14 * (FLASH_R[e.k] || 1), 'rgba(255,120,170,.55)', 0.35 + 0.1 * Math.sin(time * 6)); g.globalCompositeOperation = 'source-over';
    }
    g.restore();
    if (e.petT > 0 && e.dying == null) { // petrified: a grey stone crust with cracks over the figure
      const big2 = e.def.size ? e.def.size / 24 : 1, h = (FIG_H[e.k] || 26) * FS * big2;
      g.save(); g.globalAlpha = Math.min(0.85, e.petT * 2);
      g.fillStyle = 'rgba(150,146,136,.75)'; ellipse(g, e.x, e.y + 6 - h * 0.45, 9 * big2, h * 0.5);
      g.strokeStyle = 'rgba(60,56,50,.8)'; g.lineWidth = 1;
      line(g, e.x - 3, e.y - h * 0.7, e.x + 1, e.y - h * 0.4); line(g, e.x + 1, e.y - h * 0.4, e.x - 2, e.y - h * 0.1);
      g.restore();
    }
    if (e.danceT > 0 && e.dying == null && Math.sin(time * 6 + (e.seed || 0)) > 0.6) { if (typeof ICON !== 'undefined') ICON.draw(g, 'note', e.x + 10, e.y - 30, 13); }
    if (e.stuck && e.stuck.length && e.dying == null) drawStuck(g, e, big);
    if (e.dying != null) return;
    if ((e.stun > 0 || frozen) && !e.def.flying) {
      const top = e.y + 8 - 30 * big * FS;
      g.fillStyle = frozen ? '#9cf' : '#ffe680';
      for (let i = 0; i < 3; i++) { const a = time * 5 + i * TAU / 3; star(g, e.x + Math.cos(a) * 8, top + Math.sin(a) * 2.5, 2.4, a); }
    }
    if (e.k === 'bellatrix' && e.talk > 0) bubble(g, e.x + 18, e.y - 62, 'Hahaha!');
  }
  const FLASH_R = { orias:1.8, troll:1.3, fenrir:1.7, voldemort:1.4, nagini:1.4 };
  // Figure heights (logical units, like FIG_H in index.html) for health bars and status icons of the new enemies.
  const FIG_H = { fenrir:60, nagini:24, voldemort:52 };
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

  function drawShot(g, s, time) {
    if (s.look && drawLookShot(g, s, time)) return;
    const col = SHOT_COL[s.k] || '#fff';
    if (s.k === 'kentaur') {
      const a = Math.atan2(s.vy || 0, s.vx || 1);
      g.save(); g.translate(s.x, s.y); g.rotate(a);
      g.strokeStyle = '#8a6a40'; g.lineWidth = 1.3; line(g, -9, 0, 4, 0);
      g.fillStyle = '#ccc'; g.beginPath(); g.moveTo(4, -1.5); g.lineTo(8, 0); g.lineTo(4, 1.5); g.closePath(); g.fill();
      g.fillStyle = '#ddd'; g.beginPath(); g.moveTo(-9, 0); g.lineTo(-11, -2.2); g.lineTo(-7, 0); g.lineTo(-11, 2.2); g.closePath(); g.fill();
      g.restore();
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
    if (s.k === 'hagrid') {
      const a = Math.atan2(s.vy || 0, s.vx || 1);
      g.save(); g.translate(s.x, s.y); g.rotate(a);
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1; line(g, -24, 0, -12, 0); // speed line
      g.strokeStyle = '#6a4a2a'; g.lineWidth = 2; line(g, -10, 0, 4, 0);
      g.fillStyle = '#bbb'; g.beginPath(); g.moveTo(4, -2); g.lineTo(9, 0); g.lineTo(4, 2); g.closePath(); g.fill();
      g.fillStyle = '#c33'; g.beginPath(); g.moveTo(-10, 0); g.lineTo(-13, -3); g.lineTo(-8, 0); g.lineTo(-13, 3); g.closePath(); g.fill();
      g.restore();
      return;
    }
    if (s.dragon) { drawDragonFirework(g, s, time); return; }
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
    for (const f of B.fx) {
      const a = f.t / f.max;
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
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a;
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
      } else if (f.type === 'chain') {
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a; g.strokeStyle = '#c8a0ff'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(f.x, f.y);
        const n = 6;
        for (let i = 1; i < n; i++) { const p = i / n; g.lineTo(f.x + (f.x2 - f.x) * p + (Math.random() - 0.5) * 10, f.y + (f.y2 - f.y) * p + (Math.random() - 0.5) * 10); }
        g.lineTo(f.x2, f.y2); g.stroke(); g.restore();
      } else if (f.type === 'avada') { // the Killing Curse: a crackling green beam from Voldemort's wand to the tower
        const sE = avadaEnds(f), n = 9;
        g.save(); g.globalCompositeOperation = 'lighter';
        glow(g, sE.x, sE.y, 22, 'rgba(90,255,120,.9)', a);
        glow(g, sE.x2, sE.y2, 40 * (1.6 - a), 'rgba(90,255,120,.9)', a);
        avadaJit[0] = sE.x; avadaJit[1] = sE.y;
        for (let i = 1; i < n; i++) { const q = i / n; avadaJit[i * 2] = sE.x + (sE.x2 - sE.x) * q + rand(-6, 6); avadaJit[i * 2 + 1] = sE.y + (sE.y2 - sE.y) * q + rand(-6, 6); }
        avadaJit[n * 2] = sE.x2; avadaJit[n * 2 + 1] = sE.y2;
        const passes = [['rgba(40,200,70,.6)', 9], ['rgba(110,255,140,.9)', 4], ['rgba(235,255,235,.95)', 1.5]];
        for (const [col, w] of passes) {
          g.strokeStyle = col; g.lineWidth = w * (0.4 + a * 0.6);
          g.beginPath(); g.moveTo(avadaJit[0], avadaJit[1]); for (let i = 1; i <= n; i++) g.lineTo(avadaJit[i * 2], avadaJit[i * 2 + 1]); g.stroke();
        }
        g.restore();
      } else if (f.type === 'heroBeam') { // the player's spell streak
        const p = 1 - a, hx = f.x + (f.x2 - f.x) * Math.min(1, p * 2.2), hy = f.y + (f.y2 - f.y) * Math.min(1, p * 2.2);
        const tx = f.x + (f.x2 - f.x) * Math.max(0, p * 2.2 - 0.6), ty = f.y + (f.y2 - f.y) * Math.max(0, p * 2.2 - 0.6);
        g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
        g.strokeStyle = f.color; g.globalAlpha = Math.min(1, a * 2); g.lineWidth = 4; line(g, tx, ty, hx, hy);
        g.strokeStyle = '#ffffff'; g.lineWidth = 1.4; line(g, tx, ty, hx, hy);
        g.globalAlpha = 1; glow(g, hx, hy, 14, f.color, Math.min(1, a * 2));
        g.restore();
      } else if (f.type === 'protegoFlash') {
        const d = domeGeom(B);
        g.save(); g.globalCompositeOperation = 'lighter';
        g.globalAlpha = a; g.drawImage(glowSprite('rgba(200,230,255,.9)'), d.x - d.rx * 1.3, d.y - d.ry * 1.2, d.rx * 2.6, d.ry * 1.6);
        g.globalAlpha = 1; g.strokeStyle = `rgba(235,248,255,${a.toFixed(3)})`; g.lineWidth = 3 * a + 1;
        g.beginPath(); g.ellipse(d.x, d.y, d.rx * (1 + (1 - a) * 0.08), d.ry * (1 + (1 - a) * 0.08), 0, Math.PI, TAU); g.stroke();
        g.restore();
      } else if (f.type === 'greenFlash') {
        g.fillStyle = `rgba(110,255,140,${(a * 0.2).toFixed(3)})`; g.fillRect(-20, -20, CW + 40, CH + 40);
      } else if (f.type === 'nova') {
        drawNova(g, f, a);
      } else if (f.type === 'sigilRise') { // a bought ability: its sigil rises out of the tower
        const p = 1 - a, y = f.y - easeOut(Math.min(1, p * 1.6)) * 34, sz = 12 + f.r * 3;
        g.save(); g.globalCompositeOperation = 'lighter'; glow(g, f.x, y, sz * 1.6, f.col, Math.min(1, a * 2)); g.restore();
        g.globalAlpha = Math.min(1, a * 2.5); g.drawImage(sigilSprite(f.glyph || 'star', f.col), f.x - sz / 2, y - sz / 2, sz, sz);
        g.font = 'bold 11px Georgia'; g.textAlign = 'center'; g.fillStyle = '#fff3c0'; g.fillText(['I', 'II', 'III'][f.r - 1] || '', f.x, y + sz / 2 + 9); g.globalAlpha = 1;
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
          const x = Math.max(110, Math.min(CW - 110, e.x + 40)), y = Math.max(40, e.y - 100 - p * 10);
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
      if (p.kind === 'leaf') { p.rot += p.spin * dt; p.vx += Math.sin(p.life * 3) * 20 * dt; }
      p.vx *= Math.max(0, 1 - p.drag * dt); p.vy *= Math.max(0, 1 - p.drag * dt);
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    B.parts = B.parts.filter(p => p.life > 0);
  }
  function drawParticles(g, B) {
    for (const p of B.parts) {
      const a = p.life / p.max;
      if (p.kind === 'smoke') { g.fillStyle = `rgba(${p.rgb},${(a * 0.55).toFixed(3)})`; circle(g, p.x, p.y, p.size * (1 + (1 - a) * 1.6)); }
      else if (p.kind === 'leaf') { g.fillStyle = p.color; g.globalAlpha = Math.min(1, a * 3); ellipse(g, p.x, p.y, 2.6, 1.2, p.rot); g.globalAlpha = 1; }
    }
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const p of B.parts) {
      if (p.kind === 'smoke' || p.kind === 'leaf') continue;
      const a = p.life / p.max;
      g.globalAlpha = Math.min(1, a * 1.5);
      if (p.kind === 'spark') { g.strokeStyle = p.color; g.lineWidth = p.size; line(g, p.x, p.y, p.x - p.vx * 0.035, p.y - p.vy * 0.035); }
      else if (p.kind === 'mote') { g.fillStyle = p.color; circle(g, p.x, p.y, p.size * (0.6 + a * 0.4)); }
      else if (p.kind === 'star') { g.fillStyle = p.color; star(g, p.x, p.y, p.size, a * 6); }
      else if (p.kind === 'coin') { g.globalAlpha = 1; glow(g, p.x, p.y, 7, 'rgba(255,210,90,.8)', 0.8); g.fillStyle = '#fff3c0'; circle(g, p.x, p.y, 1.6); }
      else if (p.kind === 'note') { g.fillStyle = p.color; circle(g, p.x, p.y, p.size * 0.5); g.fillRect(p.x + p.size * 0.4, p.y - p.size * 1.8, 0.9, p.size * 1.8); g.fillRect(p.x + p.size * 0.4, p.y - p.size * 1.8, p.size * 0.9, 0.9); }
      else if (p.kind === 'qmark') { g.fillStyle = p.color; g.font = 'bold 12px Georgia'; g.textAlign = 'center'; g.fillText('?', p.x, p.y); }
      else if (p.kind === 'bubble') { g.strokeStyle = p.color; g.lineWidth = 0.8; g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.stroke(); g.fillStyle = '#fff'; circle(g, p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.2); }
    }
    g.restore();
  }

  /* ----- Effect hooks called by the game ----- */
  function muzzle(B, t, at) {
    const c = SHOT_COL[t.k];
    if (c && t.k !== 'hagrid') sparks(B, at.x, at.y, t.k === 'kingsley' ? 9 : 5, [c, '#fff'], t.k === 'kingsley' ? 90 : 60, 0.25);
    if (t.k === 'molly') B.fx.push({ type:'ring', x:at.x, y:at.y, r:2, r2:12, color:'#ff9a50', t:0.2, max:0.2, w:2, glow:true });
    if (t.k === 'kentaur') addP(B, { x:at.x, y:at.y, vx:0, vy:-10, g:0, drag:1, life:0.25, max:0.25, size:2, color:'#fff2c0', kind:'star' });
    if (t.k === 'hagrid') t.reload = 0;
    t.sq = 0.2;
  }
  function impact(B, s) {
    if (s.look && lookImpact(B, s)) return;
    const tg = s.target && !s.target.dead ? s.target : null;
    const ang = Math.atan2(s.vy || 0, s.vx || 1);
    if (s.k === 'diak') {
      sparks(B, s.x, s.y, 10, ['#ff4a3a', '#ff9a7a', '#fff'], 120, 0.35);
      B.fx.push({ type:'flash', x:s.x, y:s.y, t:0.3, max:0.3 });
    } else if (s.k === 'hero') {
      sparks(B, s.x, s.y, 9, ['#ffe9a0', '#fff', '#ffb040'], 110, 0.3);
      B.fx.push({ type:'flash', x:s.x, y:s.y, t:0.22, max:0.22, color:'rgba(255,220,120,.9)' });
    } else if (s.k === 'flitwick') { sparks(B, s.x, s.y, 5, ['#8fd0ff', '#d8f0ff'], 90, 0.3); addP(B, { x:s.x, y:s.y, vx:0, vy:-20, g:0, drag:1, life:0.5, max:0.5, size:3, color:'#d8f0ff', kind:'star' }); }
    else if (s.k === 'hagrid') {
      smoke(B, s.x, s.y + 6, 3, '120,100,70', 3, 8); sparks(B, s.x, s.y, 5, ['#c8a070'], 80, 0.25, 200);
      if (tg) stick(tg, 'hagrid', ang);
    } else if (s.k === 'kingsley') {
      sparks(B, s.x, s.y, 14, ['#b080ff', '#e0c8ff', '#fff'], 140, 0.4); addP(B, { x:s.x, y:s.y, vx:0, vy:-15, g:0, drag:1, life:0.5, max:0.5, size:4, color:'#d0b0ff', kind:'star' });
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
  const DEATH_KIND = { farkas:'fall', fenrir:'fall', akromantula:'flip', inferus:'ash', troll:'topple', orias:'topple', dementor:'ecto', nagini:'collapse', bellatrix:'collapse', voldemort:'collapse' };
  const DEATH_DUR = { fall:1.0, topple:1.2, flip:0.9, ash:1.0, ecto:1.0, collapse:1.5 };
  function death(B, e) {
    const k = e.k;
    coins(B, e.x, e.y - 8, Math.min(6, 1 + Math.round(e.def.gold / 5)));
    if (e.deathKind === 'teacup') { /* the teacup effect is already on the ground */ }
    else if (k === 'halalfalo') {
      smoke(B, e.x, e.y - 8, 14, '15,12,20', 6, 45);
      for (let i = 0; i < 6; i++) addP(B, { x:e.x + rand(-6, 6), y:e.y - rand(4, 20), vx:rand(-20, 20), vy:-rand(30, 70), g:0, drag:1.2, life:1.1, max:1.1, size:5, rgb:'8,6,12', kind:'smoke' });
      addDecal(B, { kind:'mask', x:e.x + rand(-4, 4), y:e.y + 8, r:4, rot:rand(-0.6, 0.6), t:4 });
    } else {
      const dk = DEATH_KIND[k] || 'fall';
      e.deathKind = dk; e.dieMax = DEATH_DUR[dk] || 0.8; e.dying = e.dieMax; e.stuck = null;
      B.corpses.push(e);
      if (dk === 'ecto') { smoke(B, e.x, e.y - 14, 10, '30,30,40', 6, 30); for (let i = 0; i < 12; i++) addP(B, { x:e.x + rand(-8, 8), y:e.y - rand(0, 24), vx:rand(-12, 12), vy:-rand(20, 50), g:0, drag:0.6, life:1.4, max:1.4, size:2.2, color:'#b8f0d8', kind:'mote' }); sparks(B, e.x, e.y - 10, 8, ['#cfe8ff'], 70, 0.5); }
      else if (dk === 'ash') { for (let i = 0; i < 14; i++) addP(B, { x:e.x + rand(-6, 6), y:e.y - rand(0, 20), vx:rand(-14, 14), vy:-rand(4, 20), g:30, drag:1, life:1.2, max:1.2, size:1.6, color:'#8a8478', kind:'mote' }); addDecal(B, { kind:'ash', x:e.x, y:e.y + 9, r:9, t:4 }); smoke(B, e.x, e.y, 6, '110,104,96', 4, 10); }
      else if (dk === 'topple') { e.thudAt = e.dieMax * 0.45; smoke(B, e.x, e.y + 4, 4, '90,80,60', 4, 8); }
      else if (dk === 'collapse') { smoke(B, e.x, e.y - 8, 34, '15,12,20', 6, 40); if (k === 'voldemort') sparks(B, e.x, e.y - 30, 30, ['#60ff80', '#c0ffc8', '#ffffff'], 160, 0.9); }
      else smoke(B, e.x, e.y + 4, 5, '90,80,60', 4, 10);
    }
    if (e.def.boss || e.def.elite) { B.hitStop = 0.12; B.slowmo = 1.1; B.shake = 0.5; sparks(B, e.x, e.y - 10, 40, ['#fff', '#ffd760', '#ff8060'], 200, 0.9); }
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
    if (e.k === 'bellatrix') { e.talkCd = (e.talkCd == null ? 3 : e.talkCd) - dt; if (e.talkCd <= 0) { e.talkCd = 6 + Math.random() * 4; e.talk = 1.4; sfx('cackle', { x:e.x }); } }
    if (e.k === 'dementor') {
      if (Math.random() < dt * 6) addP(B, { x:e.x + rand(-8, 8), y:e.y - 4 + rand(-4, 4), vx:rand(-6, 6), vy:rand(4, 12), g:0, drag:0.5, life:1.2, max:1.2, size:5, rgb:'40,50,70', kind:'smoke' });
      if (Math.random() < dt * 5) addDecal(B, { kind:'frost', x:e.x + rand(-14, 14), y:e.y + 8 + rand(-6, 6), r:rand(3, 6), rot:Math.random() * 3, t:5 });
    }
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
    if (t.drop > 0) { t.drop -= dt; if (t.drop <= 0) { t.drop = 0; placeFx(B, t); sfx('place', { x:t.x }); } }
    if (t.sq > 0) t.sq -= dt;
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
    for (const t of B.torches) if (Math.random() < adt * 5)
      addP(B, { x:t.x + rand(-1.5, 1.5), y:t.y - 2, vx:rand(-4, 4), vy:-rand(15, 30), g:0, drag:0.5, life:0.6, max:0.6, size:1.1, color:'#ffb050', kind:'mote' });
    if (B.map.fireflies && Math.random() < adt * 2.5)
      addP(B, { x:Math.random() * CW, y:Math.random() * CH, vx:rand(-8, 8), vy:rand(-8, 8), g:0, drag:0, life:2.5, max:2.5, size:1.6, color:'#d8ff80', kind:'mote' });
    if (B.map.leaves && Math.random() < adt * 3)
      addP(B, { x:rand(-20, CW), y:-10, vx:rand(10, 30), vy:rand(15, 30), g:0, drag:0, life:9, max:9, size:2, rot:Math.random() * 3, spin:rand(-4, 4), color:pickOne(['#7a5a20', '#5a6a20', '#8a3a18']), kind:'leaf' });
    // more ambient life: fireflies over every grassy map, embers drifting in the courtyard, dust in the candlelit hall
    const th = B.map.theme;
    if (!B.map.fireflies && !th && Math.random() < adt * 1.2)
      addP(B, { x:Math.random() * CW, y:Math.random() * CH, vx:rand(-8, 8), vy:rand(-8, 8), g:0, drag:0, life:2.5, max:2.5, size:1.5, color:'#d8ff80', kind:'mote' });
    if (th === 'courtyard' && Math.random() < adt * 3)
      addP(B, { x:Math.random() * CW, y:CH + 5, vx:rand(-10, 10), vy:-rand(15, 35), g:0, drag:0, life:5, max:5, size:1.4, color:pickOne(['#ff9a30', '#ffcc50', '#ff6020']), kind:'mote' });
    if (th === 'hall' && Math.random() < adt * 2)
      addP(B, { x:Math.random() * CW, y:Math.random() * CH, vx:rand(-4, 4), vy:rand(2, 6), g:0, drag:0, life:4, max:4, size:1.1, color:'#ffe0a0', kind:'mote' });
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
    for (const s of B.spirits) { const p = clamp01(1 - s.t / s.max); hole(s.x + (s.tx - s.x) * easeOut(p), s.y + (s.ty - s.y) * easeOut(p), 70, 0.8); }
    for (const r of B.ripples) hole(r.x, r.y, 60, r.t / r.max);
    for (const b of B.bolts) { const p = b.t / b.dur; hole(b.x + (b.tx - b.x) * p, b.y + (b.ty - b.y) * p, 40, 0.8); }
    for (const e of B.enemies) if (e.k === 'voldemort') hole(e.x, e.y - 30, e.shielded ? 70 : 45, 0.6);
    for (const t of B.towers) if (t.disabled > 0) hole(t.x, t.y - 10, 40, 0.5);
    for (const f of B.fx) if (f.type === 'heroBeam') hole(f.x2, f.y2, 50, f.t / f.max);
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
  // The glowing things drawn over the night: candles, flames, lamps, the Death Eaters' bolts.
  function lightSources(g, B, time) {
    // Floating candles (Great Hall): one pre-rendered sprite each, bobbing; two flicker frames
    const cands = B.candles || [];
    if (cands.length) {
      const fr = candleSprites();
      for (const cd of cands) g.drawImage(fr[(Math.sin(time * 13 + cd.ph * 3) > 0) ? 1 : 0], cd.x - 12, cd.y + Math.sin(time * 1.6 + cd.ph) * 2.5 - 14);
    }
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const t of B.torches) torchFlame(g, t.x, t.y, t.ph, time);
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
    }
  }
  function drawNova(g, f, a) {
    const p = 1 - a, x = f.x, y = f.y;
    g.save();
    if (f.look === 'scream') { // a fully grown mandrake bursts out of its pot, screaming
      const up = Math.min(1, p * 5), sc = 1.8;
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
      glow(g, x, y - 10, 60 * a + 20, 'rgba(220,240,255,.9)', a);
    } else if (f.look === 'roar') { // the lion's head on Luna's hat roars
      const sc = 1 + p * 1.4;
      g.globalAlpha = Math.min(1, a * 2); g.translate(x, y - 46 - p * 10); g.scale(sc, sc);
      g.fillStyle = '#c88a2a'; for (let i = 0; i < 12; i++) { const an = i * TAU / 12; ellipse(g, Math.cos(an) * 8, Math.sin(an) * 8, 4, 3, an); }
      g.fillStyle = '#e8b050'; circle(g, 0, 0, 7);
      g.fillStyle = '#3a1a0a'; ellipse(g, 0, 3, 3, 2.6 + Math.sin(p * 40)); g.fillStyle = '#fff'; g.fillRect(-2, 1, 1, 1.4); g.fillRect(1, 1, 1, 1.4);
      g.fillStyle = '#1a1008'; circle(g, -2.6, -2, 0.9); circle(g, 2.6, -2, 0.9);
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
    B.fx.push({ type:'leap', x:t.x, y:t.y, x2:e.x, y2:e.y, t:0.45, max:0.45 });
    B.fx.push({ type:'slash', x:e.x, y:e.y - 10, r:26, ang:Math.atan2(e.y - t.y, e.x - t.x), t:0.35, max:0.35, c1:'#fff0d0', c2:'#ff3a30' });
    B.fx.push({ type:'slash', x:e.x, y:e.y - 10, r:18, ang:Math.atan2(e.y - t.y, e.x - t.x) + 2.4, t:0.3, max:0.3, c1:'#ffd060', c2:'#ff8030' });
    sparks(B, e.x, e.y - 10, 26, ['#ff3a30', '#ffd060', '#fff'], 220, 0.5);
    B.shake = Math.max(B.shake || 0, 0.22); B.hitStop = Math.max(B.hitStop || 0, 0.05);
  }
  function abZoneFx(B, look, x, y, rad, t) {
    if (look === 'snare') { for (let i = 0; i < 10; i++) addP(B, { x:x + rand(-rad, rad) * 0.7, y:y + rand(-rad, rad) * 0.4, vx:0, vy:-rand(10, 30), g:20, drag:1, life:0.8, max:0.8, size:2, rot:Math.random() * 3, spin:rand(-4, 4), color:'#3a6a2a', kind:'leaf' }); smoke(B, x, y + 6, 6, '70,60,40', 5, 8); }
    else if (look === 'swamp') { B.fx.push({ type:'lob', x:t.x, y:t.y - 20, x2:x, y2:y, t:0.4, max:0.4, col:'#6a8a3a' }); smoke(B, x, y + 4, 8, '60,70,40', 6, 6); }
    else if (look === 'arrows') { /* the arrows fall during the zone */ }
  }
  function abSummonFx(B, t, look, pos) {
    const c = look === 'stag' ? '#e8f6ff' : look === 'student' ? '#ffd060' : look === 'dog' ? '#c8a070' : look === 'elf' ? '#ffe680' : '#a6ffb0';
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
    B.fx.push({ type:'bossIntro', e, name:e.def.name, boss:!!e.def.boss, t:e.def.boss ? 2.4 : 1.6, max:e.def.boss ? 2.4 : 1.6 });
    B.fx.push({ type:'ring', x:e.x, y:e.y + 8, r:10, r2:e.def.boss ? 140 : 90, color:e.def.boss ? 'rgba(255,90,80,.9)' : 'rgba(255,220,160,.8)', t:0.8, max:0.8, w:4, glow:true });
    smoke(B, e.x, e.y, e.def.boss ? 20 : 10, '20,15,20', 8, 30);
    B.shake = Math.max(B.shake || 0, e.def.boss ? 0.45 : 0.25);
  }

  // Runners: the stag, the firework dragon, Sirius's flying motorbike, Aberforth's goats rushing back along the road
  function drawRunners(g, B, time) {
    for (const u of B.runners) {
      if (u.px != null && Math.abs(u.x - u.px) > 0.01) u.fc = u.x > u.px ? 1 : -1;
      u.px = u.x;
      const fc = u.fc || -1, fadeIn = Math.min(1, u.t / 0.15), fadeOut = Math.min(1, (u.d - u.dEnd) / 40);
      const a = Math.max(0, Math.min(fadeIn, fadeOut));
      g.save(); g.globalAlpha = a;
      if (u.look === 'stag') {
        glow(g, u.x, u.y - 14, 40, 'rgba(160,210,255,.6)', 0.45);
        for (let k = 2; k >= 0; k--) { // after-images trailing behind the gallop
          g.save(); g.globalAlpha = a * (k ? 0.25 / k : 1); g.translate(u.x - fc * k * 16, u.y + 6); g.scale(fc, 1);
          drawStag(g, 0, 0, time * 1.4 - k * 0.05, k ? 0 : 0.15, true, FS * 1.8); g.restore();
        }
      } else if (u.look === 'goats') {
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
      g.translate(s.x, s.y); g.scale(dir, 1);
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
      glow(g, s.x, s.y, 16, 'rgba(176,128,255,.95)', 1);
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
      g.fillStyle = '#9a9286'; poly(g, [[-5, -4], [1, -7], [5, -3], [-1, -1]]);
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
  function iconCanvas(name, size) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'); g.scale(size / 64, size / 64);
    try { (ICON_DRAW[name] || ICON_DRAW.magic)(g); } catch (err) { /* a broken icon stays blank */ }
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
    const sc = Math.min(0.9, size / (hgt * FS + 14) * 0.95);
    g.save(); g.translate(size / 2, size - 3); g.scale(sc, sc);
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

  return {
    drawChamp, heroSkillFx, heroLevelFx, heroDeathFx, daArrive, drawWords, drawSkulls, sigilURL, roundRectPath:roundRect,
    iconURL, iconCanvas, enemyIcon, enemyIconURL, drawEShots,
    abilityBuyFx, abilityCastFx, abNova, abStrike, abZoneFx, abSummonFx, summonHit, summonGone, transfig, elfPort, runnerHit, petrifyFx,
    willow, cracks, bossIntro, drawRunners, drawZones, corpseTick,
    buildBackground, decorItems, drawGround, drawAtmosphere, drawCastle, drawTower, drawKnight, drawEnemy, drawShot,
    drawSpirits, drawParticles, drawLights, drawBanner, drawRange, drawFx, drawAuras, addP,
    updateParticles, impact, pulse, vines, death, apparate, enemyTick, towerTick, ambient, muzzle, placeFx, upgradeFx, sellFx,
    banner, tip, portrait, sparks, smoke, glow,
    drawStatus, drawInfoBox, stick, wandFly, claw, hare, swordSparks, poisonPuff,
    fenrirHowl, killCurse, FIG_H, heroCast, heroPos, drawHero, setQuality, quality,
  };
})();
