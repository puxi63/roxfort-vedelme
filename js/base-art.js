'use strict';
/*
 * Procedural art for the home base screen "A bázis" (js/base-ui.js): a side-view cross-section of Hogwarts (a cut-open
 * "dollhouse" castle with floors, towers, moving staircases and the potions dungeon), Hagrid's hut on the grounds, and
 * the Hogsmeade high street reached through the secret passage tunnel. Everything is drawn with the canvas API.
 *
 * World space: WORLD (x 0..2720, y -380..1700), ground line y = 1040. Rooms are listed in ROOMS (interior rects).
 *   BASEART.WORLD, BASEART.ROOMS, BASEART.ROOM_IDS
 *   BASEART.drawBackdrop(g, x0, y0, x1, y1)  static scenery (sky, castle shell, ground, tunnel) clipped to a world rect;
 *                                           the caller bakes it into tiles
 *   BASEART.bakeRoom(id, lv, scale, locked) -> { back, front, shade, light, x, y, w, h }  static interior of a room at a
 *                                           level (offscreen canvases: behind and in front of the characters; v2.1 adds
 *                                           the light pass: shade = darkness with soft holes at the room's candles and
 *                                           lamps, light = warm additive glow; both null for a locked room). Levels 2
 *                                           and 3 add a carved / gilded cornice with the Hogwarts crest (castle) or a
 *                                           lantern garland (Hogsmeade). The staircase portraits are alive (drawSky).
 *   BASEART.createSim()                    -> live layer: characters, room animations, staircases, sky effects
 *       sim.setLevel(id, lv, locked, enter)  sim.update(dt)  sim.drawBack(g, view, S)  sim.drawRoom(g, id, which, view, S)
 *       sim.drawFront(g, view, S)  sim.construct(id, dur)  (house-elf building site over a room)
 * Static parts are baked once; the live layer only draws small shapes, culled to the view and simplified when tiny.
 */
const BASEART = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, u) => a + (b - a) * u;

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
    if (amt >= 0) { r += (255 - r) * amt; gg += (255 - gg) * amt; b += (255 - b) * amt; } else { r *= 1 + amt; gg *= 1 + amt; b *= 1 + amt; }
    return '#' + ((1 << 24) | (Math.round(r) << 16) | (Math.round(gg) << 8) | Math.round(b)).toString(16).slice(1);
  }

  /* ---------- Cached sprites (no per-frame gradients) ---------- */
  const glowCache = {};
  function glowSpr(color) {
    let c = glowCache[color];
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, 64, 64);
    glowCache[color] = c; return c;
  }
  /*
   * Light recorder (v2.1 lighting pass): while REC is set, every glow() / lightPool() call stores its position, radius
   * and colour in room-local coordinates. bakeLights() runs a room's bake and live effects once against a tiny
   * scratch canvas to learn where its candles, fires and lamps are, then bakes a shade + warm light map from them.
   */
  let REC = null;
  function recLight(g, x, y, r, color, a) {
    const m = g.getTransform();
    REC.push({ x:m.a * x + m.c * y + m.e, y:m.b * x + m.d * y + m.f, r:r * Math.hypot(m.a, m.b), color, a });
  }
  function glow(g, x, y, r, color, a) {
    if (r <= 0 || a <= 0) return;
    if (REC) recLight(g, x, y, r, color, a);
    const o = g.globalAlpha; g.globalAlpha = o * Math.min(1, a);
    g.drawImage(glowSpr(color), x - r, y - r, r * 2, r * 2); g.globalAlpha = o;
  }
  // Soft puff (steam, smoke, dust): a blurred disc sprite per colour.
  const puffCache = {};
  function puffSpr(color) {
    let c = puffCache[color];
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 48;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(24, 24, 2, 24, 24, 24);
    gr.addColorStop(0, color); gr.addColorStop(0.55, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.9; g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
    puffCache[color] = c; return c;
  }
  function puff(g, x, y, r, color, a) {
    if (r <= 0 || a <= 0) return;
    const o = g.globalAlpha; g.globalAlpha = o * Math.min(1, a);
    g.drawImage(puffSpr(color), x - r, y - r, r * 2, r * 2); g.globalAlpha = o;
  }

  /* ---------- Small drawing helpers ---------- */
  function lin(g, x0, y0, x1, y1, stops) {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((s, i) => gr.addColorStop(i / (stops.length - 1), s));
    return gr;
  }
  function rad(g, x, y, r0, r1, stops) {
    const gr = g.createRadialGradient(x, y, r0, x, y, r1);
    stops.forEach((s, i) => gr.addColorStop(i / (stops.length - 1), s));
    return gr;
  }
  function poly(g, pts, fill, stroke, lw) {
    g.beginPath(); g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1; g.stroke(); }
  }
  function rect(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
  function ell(g, x, y, rx, ry, c, rot) { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, Math.max(0.05, rx), Math.max(0.05, ry), rot || 0, 0, TAU); g.fill(); }
  function circ(g, x, y, r, c) { g.fillStyle = c; g.beginPath(); g.arc(x, y, Math.max(0.05, r), 0, TAU); g.fill(); }
  function line(g, x1, y1, x2, y2, c, w) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  function rrect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r); g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }
  function archPath(g, x, y, w, h) { // round-topped opening, (x, y) top-left of the bounding box
    const r = w / 2; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + r); g.arc(x + r, y + r, r, Math.PI, 0); g.lineTo(x + w, y + h); g.closePath();
  }
  function lancetPath(g, x, y, w, h) { // pointed gothic arch
    const r = w * 0.8; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w * 0.55);
    g.arcTo(x, y, x + w / 2, y, r); g.lineTo(x + w / 2, y);
    g.arcTo(x + w, y, x + w, y + w * 0.55, r); g.lineTo(x + w, y + h); g.closePath();
  }
  function star4(g, x, y, r, c) {
    g.fillStyle = c; g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * 0.3 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.fill();
  }
  function flame(g, x, y, w, h, t, ph) {
    const f = 1 + 0.18 * Math.sin(t * 13 + ph) + 0.1 * Math.sin(t * 21 + ph * 2);
    const hh = h * f, sway = Math.sin(t * 7 + ph) * w * 0.25;
    g.fillStyle = '#ff8a2a';
    g.beginPath(); g.moveTo(x - w / 2, y); g.quadraticCurveTo(x - w / 2, y - hh * 0.5, x + sway, y - hh); g.quadraticCurveTo(x + w / 2, y - hh * 0.5, x + w / 2, y); g.closePath(); g.fill();
    g.fillStyle = '#ffe07a';
    g.beginPath(); g.moveTo(x - w / 4, y); g.quadraticCurveTo(x - w / 4, y - hh * 0.35, x + sway * 0.6, y - hh * 0.62); g.quadraticCurveTo(x + w / 4, y - hh * 0.35, x + w / 4, y); g.closePath(); g.fill();
  }

  /* ---------- Masonry, planks and other baked textures ---------- */
  // Visible world rect while baking scenery tiles (blocks outside it are skipped); null = draw everything.
  let CLIP = null;
  // Stone blocks. The pattern is seeded by the wall's own rect (and per row), so every tile that shows a piece of the
  // wall draws the identical pattern: no seams between tiles. (The R argument is kept for call compatibility.)
  function masonry(g, x, y, w, h, R, base, o) {
    o = o || {};
    const bh = o.bh || 9, bw0 = o.bw || 18, var_ = o.v == null ? 0.07 : o.v;
    const seed = ((Math.round(x * 8) * 73856093) ^ (Math.round(y * 8) * 19349663) ^ (Math.round(w * 8) * 83492791) ^ (Math.round(h * 8) * 2654435)) >>> 0;
    const cx0 = CLIP ? CLIP[0] - bw0 * 2 : -1e9, cx1 = CLIP ? CLIP[2] + 2 : 1e9, cy0 = CLIP ? CLIP[1] - bh : -1e9, cy1 = CLIP ? CLIP[3] + 1 : 1e9;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    rect(g, x, y, w, h, base);
    const mortar = o.mortar || 'rgba(0,0,0,.33)';
    for (let yy = y, row = 0; yy < y + h; yy += bh, row++) {
      if (yy < cy0 || yy > cy1) continue;
      const Rr = rng(seed + row * 7919 + 1);
      let xx = x - (row % 2 ? bw0 / 2 : 0) - Rr() * 4;
      while (xx < x + w) {
        const bw = bw0 * (0.7 + Rr() * 0.6);
        const d = (Rr() - 0.5) * 2 * var_;
        if (xx + bw >= cx0 && xx <= cx1) {
          g.fillStyle = d > 0 ? `rgba(255,255,255,${d.toFixed(3)})` : `rgba(0,0,0,${(-d * 1.4).toFixed(3)})`;
          g.fillRect(xx + 0.6, yy + 0.6, bw - 1.2, bh - 1.2);
          g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(xx + 0.6, yy + 0.6, bw - 1.2, 1);
          g.fillStyle = mortar; g.fillRect(xx, yy, 0.8, bh);
        }
        xx += bw;
      }
      g.fillStyle = mortar; g.fillRect(x, yy, w, 0.8);
    }
    if (o.moss) {
      const Rm = rng(seed + 99991);
      for (let i = 0; i < w * h / 400; i++) {
        const mx = x + Rm() * w, my = y + h - Math.pow(Rm(), 2) * h * 0.5, mr = 1 + Rm() * 3, ma = 0.18 + Rm() * 0.2;
        if (mx < cx0 || mx > cx1 || my < cy0 || my > cy1 + bh) continue;
        g.globalAlpha = ma; circ(g, mx, my, mr, '#3a5a2a');
      }
    }
    g.globalAlpha = 1;
    g.restore();
  }
  function plankWall(g, x, y, w, h, R, base, vertical) {
    rect(g, x, y, w, h, base);
    const n = vertical ? Math.ceil(w / 9) : Math.ceil(h / 7);
    for (let i = 0; i < n; i++) {
      const d = (R() - 0.5) * 0.16;
      g.fillStyle = d > 0 ? `rgba(255,230,190,${d})` : `rgba(0,0,0,${-d * 1.3})`;
      if (vertical) g.fillRect(x + i * 9, y, 9, h); else g.fillRect(x, y + i * 7, w, 7);
      g.fillStyle = 'rgba(0,0,0,.32)';
      if (vertical) g.fillRect(x + i * 9, y, 0.8, h); else g.fillRect(x, y + i * 7, w, 0.8);
    }
    g.fillStyle = 'rgba(0,0,0,.18)';
    for (let i = 0; i < w * h / 160; i++) g.fillRect(x + R() * w, y + R() * h, 2 + R() * 6, 0.5); // grain
  }
  function floorBoards(g, x, y, w, h, R, base) {
    rect(g, x, y, w, h, base);
    g.fillStyle = 'rgba(255,240,210,.08)'; g.fillRect(x, y, w, 1.2);
    for (let r = 0; r < 3; r++) {
      const yy = y + 1.5 + r * (h - 1.5) / 3;
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x, yy, w, 0.6);
      let xx = x - R() * 30;
      while (xx < x + w) { xx += 24 + R() * 22; g.fillRect(xx, yy, 0.6, (h - 1.5) / 3); }
    }
  }
  function flagstones(g, x, y, w, h, R, base) {
    rect(g, x, y, w, h, base);
    g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x, y, w, 1);
    for (let r = 0; r < 2; r++) {
      const yy = y + 1 + r * (h - 1) / 2;
      g.fillStyle = 'rgba(0,0,0,.32)'; g.fillRect(x, yy, w, 0.7);
      let xx = x - R() * 20;
      while (xx < x + w) {
        const sw = 14 + R() * 12;
        const d = (R() - 0.5) * 0.12; g.fillStyle = d > 0 ? `rgba(255,255,255,${d})` : `rgba(0,0,0,${-d})`;
        g.fillRect(xx + 0.7, yy + 0.7, sw - 0.7, (h - 1) / 2 - 0.7);
        g.fillStyle = 'rgba(0,0,0,.32)'; g.fillRect(xx, yy, 0.7, (h - 1) / 2); xx += sw;
      }
    }
  }
  function cobweb(g, cx, cy, sx, sy, L, a) {
    g.save(); g.globalAlpha = a == null ? 0.5 : a; g.strokeStyle = '#d8d4cc'; g.lineWidth = 0.45;
    for (let k = 0; k <= 5; k++) { const an = k / 5 * Math.PI / 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + sx * Math.cos(an) * L, cy + sy * Math.sin(an) * L); g.stroke(); }
    for (let r = 5; r <= L; r += 5) {
      g.beginPath();
      for (let k = 0; k <= 5; k++) { const an = k / 5 * Math.PI / 2, rr = r - (k % 2) * 1.6; const px = cx + sx * Math.cos(an) * rr, py = cy + sy * Math.sin(an) * rr; if (k) g.lineTo(px, py); else g.moveTo(px, py); }
      g.stroke();
    }
    g.restore();
  }
  // Level-0 look: darkness, dust, cobwebs and debris over an empty room (local coords, w x h).
  function dusty(g, w, h, R, dark) {
    g.save();
    g.fillStyle = `rgba(6,7,14,${dark == null ? 0.58 : dark})`; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(200,190,170,.10)';
    for (let i = 0; i < w * 0.5; i++) g.fillRect(R() * w, h - 14 + R() * 12, 1 + R() * 4, 0.8); // dust on the floor
    cobweb(g, 0, 0, 1, 1, 26 + R() * 12, 0.55); cobweb(g, w, 0, -1, 1, 22 + R() * 14, 0.5);
    if (R() < 0.7) cobweb(g, w * (0.3 + R() * 0.4), 0, 1, 1, 12, 0.35);
    g.restore();
  }
  // Light pool baked into a room (warm glow from a lamp / window).
  function lightPool(g, x, y, r, color, a) {
    if (REC) recLight(g, x, y, r * 0.5, color, a);
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a;
    g.fillStyle = rad(g, x, y, 0, r, [color, 'rgba(0,0,0,0)']); g.fillRect(x - r, y - r, r * 2, r * 2);
    g.restore();
  }
  // Vignette darkening of a room's edges (ambient occlusion).
  function roomShade(g, w, h, a) {
    g.fillStyle = lin(g, 0, 0, 0, h, [`rgba(0,0,0,${a})`, 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', `rgba(0,0,0,${a * 0.6})`]); g.fillRect(0, 0, w, h);
    g.fillStyle = lin(g, 0, 0, w, 0, [`rgba(0,0,0,${a * 0.8})`, 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', `rgba(0,0,0,${a * 0.8})`]); g.fillRect(0, 0, w, h);
  }
  function beams(g, w, R, col, n) { // ceiling beams seen end-on
    rect(g, 0, 0, w, 5, shade(col, -0.25));
    for (let i = 0; i < n; i++) { const x = (i + 0.5) * w / n - 4; rect(g, x, 0, 8, 9, col); rect(g, x, 0, 8, 1.5, shade(col, 0.2)); rect(g, x + 6.5, 0, 1.5, 9, shade(col, -0.35)); }
  }
  function torchBracket(g, x, y) { // wall torch holder (flame is animated)
    poly(g, [x - 2, y, x + 2, y, x + 1, y + 9, x - 1, y + 9], '#4a3420');
    rect(g, x - 3, y - 1, 6, 2, '#2a2018'); line(g, x, y + 9, x, y + 13, '#2a2018', 1.4);
  }
  function window_(g, x, y, w, h, o) { // lancet window with a night sky behind (o.lit = moonlight, o.dark = shuttered)
    o = o || {};
    g.save(); lancetPath(g, x, y, w, h); g.clip();
    g.fillStyle = o.dark ? '#14141c' : lin(g, 0, y, 0, y + h, ['#16244e', '#2c3e74']); g.fillRect(x, y, w, h);
    if (!o.dark) { const R = rng(x * 31 + y); for (let i = 0; i < w * h / 30; i++) { g.globalAlpha = 0.4 + R() * 0.6; rect(g, x + R() * w, y + R() * h, 0.7, 0.7, '#fff'); } g.globalAlpha = 1; }
    g.restore();
    lancetPath(g, x, y, w, h); g.strokeStyle = o.frame || '#2a2630'; g.lineWidth = 2; g.stroke();
    line(g, x + w / 2, y + 2, x + w / 2, y + h, o.frame || '#2a2630', 1);
    line(g, x, y + h * 0.55, x + w, y + h * 0.55, o.frame || '#2a2630', 1);
    rect(g, x - 2, y + h, w + 4, 2.5, '#5a5664');
  }

  /* =====================================================================================================
   * Characters. A figure is drawn in unit space: feet at (0, 0), ~28 units tall at scale 1, facing +x
   * (the caller mirrors with face = -1). Poses set the arm angles (0 = hanging down, + = rotated forward).
   * ===================================================================================================== */
  const HOUSE = { gr:['#9c1c22', '#d9a520'], ho:['#1f3f8f', '#b08d57'], hu:['#e0b02a', '#2a2a2a'], ma:['#1d6a3f', '#c0c8d0'] };
  const HOUSES = ['gr', 'ho', 'hu', 'ma'];
  const SKINS = ['#f2cfa8', '#e8b98e', '#c98e62', '#8d5a3a', '#f6dcc4', '#dcae84'];
  const HAIRS = ['#2a1a10', '#5a3a1e', '#8a5a2a', '#d8b060', '#b8451c', '#151515', '#6a4a2a'];
  const ease = u => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);

  function studentLook(seed, house) {
    const R = rng(seed * 7919 + 13);
    const h = house || HOUSES[Math.floor(R() * 4)];
    const girl = R() < 0.5;
    const r1 = R();
    return { robe:'#1e1d27', lining:HOUSE[h][0], scarf:R() < 0.75 ? HOUSE[h] : null, tie:HOUSE[h], skin:SKINS[Math.floor(R() * SKINS.length)],
      hair:HAIRS[Math.floor(R() * HAIRS.length)], hs:girl ? (r1 < 0.45 ? 'long' : r1 < 0.75 ? 'bun' : 'pony') : (r1 < 0.6 ? 'short' : 'messy'),
      s:0.9 + R() * 0.14, legs:girl ? '#3a3a44' : '#2a2a30', glasses:R() < 0.15, house:h };
  }
  // Named grown-ups and shop keepers (canon characters; looks are our own).
  const LOOKS = {
    pomfrey:  { robe:'#d8d4cc', apron:'#f6f4ee', skin:'#f0d0b0', hair:'#7a7068', hs:'bun', cap:'#ffffff', s:1.04, legs:'#3a3436' },
    pince:    { robe:'#3a2e3a', skin:'#e8d0b8', hair:'#5a5258', hs:'bun', s:1.06, thin:true, legs:'#2a2228' },
    snape:    { robe:'#121216', lining:'#26262c', skin:'#efe2cc', hair:'#121212', hs:'long', s:1.1, legs:'#121216', nose:true },
    sinistra: { robe:'#24264e', lining:'#8a90d8', skin:'#7a4e34', hair:'#1a1410', hs:'bun', hat:'#1c1e40', s:1.04, legs:'#1c1c2c' },
    mcgonagall:{ robe:'#1f5a3a', lining:'#0f3320', skin:'#efd0b0', hair:'#3a3a3a', hs:'bun', hat:'#173f2a', glasses:true, s:1.06, legs:'#1a2a20' },
    dumbledore:{ robe:'#5a3a8a', lining:'#c9a54a', skin:'#efd0b0', hair:'#e8e8ee', hs:'longgrey', beard:'#e8e8ee', beardLong:true, hat:'#4a2a7a', glasses:true, s:1.1, legs:'#2a2040' },
    flume:    { robe:'#7a3050', apron:'#f0e0c8', skin:'#f2cda6', hair:'#8a6a4a', hs:'short', s:1, wide:1.25, legs:'#2a2228' },
    rosmerta: { robe:'#2a8a8a', apron:'#f4ecdc', skin:'#f2cfa8', hair:'#b8862a', hs:'bun', s:1, legs:'#2a6a6a', dress:true },
    aberforth:{ robe:'#3a342e', lining:'#5a4a3a', skin:'#e8c8a8', hair:'#a8a8a0', hs:'longgrey', beard:'#a8a8a0', glasses:true, s:1.08, legs:'#2a2622' },
    hagrid:   { robe:'#5a3d22', lining:'#3a2614', skin:'#e2b48c', hair:'#1b1410', hs:'wild', beard:'#1b1410', s:1.6, wide:1.35, legs:'#2a2018', coat:true },
    clerk:    { robe:'#2a3a5a', lining:'#c9a54a', skin:'#e8c4a0', hair:'#6a6a6a', hs:'short', hat:null, cap:'#1a2a4a', s:1, legs:'#1a1a22', glasses:true },
    patron:   { robe:'#4a3a2a', skin:'#e8c4a0', hair:'#5a3a1e', hs:'short', s:1.02, legs:'#2a2420' },
    hooded:   { robe:'#2a2622', skin:'#c8a888', hair:'#2a2622', hs:'hood', s:1.04, legs:'#1a1816' },
    witch:    { robe:'#5a2a4a', lining:'#d8a8c8', skin:'#f0d0b0', hair:'#2a1a10', hs:'long', hat:'#3a1a30', s:1, legs:'#2a1a24' },
    wizard:   { robe:'#3a4a2a', lining:'#a8b870', skin:'#e2b48c', hair:'#8a8a80', hs:'short', hat:'#2a3a1e', beard:'#8a8a80', s:1.04, legs:'#2a2a1e' },
    nick:     { ghost:true, robe:'#e8eef8', lining:'#ffffff', skin:'#f4f8ff', hair:'#e0e8f4', hs:'short', ruff:true, s:1.05, beard:'#e0e8f4' },
    friar:    { ghost:true, robe:'#e8eef4', skin:'#f4f8ff', hair:'#e0e8f4', hs:'bald', s:1.02, wide:1.3 },
    greylady: { ghost:true, robe:'#e4ecf8', skin:'#f4f8ff', hair:'#e0e8f8', hs:'long', s:1.04 },
    filch:    { robe:'#4a3e32', lining:'#2e261e', skin:'#e2c8a8', hair:'#6a645c', hs:'long', s:1.04, thin:true, legs:'#2a2420', coat:true },
    lockhart: { robe:'#5e2a6e', lining:'#d8b0e8', skin:'#f4d8bc', hair:'#e8c35a', hs:'short', s:1.06, legs:'#2a1a30' },
    slughorn: { robe:'#1f5a36', lining:'#c9a03a', skin:'#f2cfae', hair:'#c8b8a0', hs:'bald', beard:'#c8b8a0', s:1.04, wide:1.4, legs:'#2a2420' },
    wandsmith:{ robe:'#3a3448', lining:'#8a80a8', skin:'#e8d0b8', hair:'#e0e0e8', hs:'longgrey', glasses:true, s:1.02, thin:true, legs:'#2a2630' },
  };

  // Arm angles and body offsets per pose: [backUpper, backFore, frontUpper, frontFore, bob (down), lean]
  function poseArms(pose, t, ph) {
    switch (pose) {
      case 'walk': { const s = Math.sin(ph); return [-s * 0.45, -s * 0.45 + 0.35, s * 0.45, s * 0.45 + 0.35, -Math.abs(Math.cos(ph)) * 0.6, 0.05]; }
      case 'carry': return [1.0, 1.7, 1.05, 1.75, -Math.abs(Math.cos(ph)) * 0.5, 0];
      case 'read': return [0.45, 1.9, 0.55, 2.0, 0, 0.05];
      case 'stir': { const c = Math.sin(t * 3), s = Math.cos(t * 3); return [0.3, 0.7, 0.85 + c * 0.22, 1.35 + s * 0.3, 0, 0.12]; }
      case 'cast': { const u = (t * 0.55) % 1, f = u < 0.15 ? Math.sin(u / 0.15 * Math.PI) : 0; return [0.15, 0.5, 1.35 + f * 0.6, 1.55 + f * 0.9, 0, 0.06 - f * 0.05]; }
      case 'chop': {
        const u = (t * 0.9) % 1;
        const a = u < 0.62 ? lerp(0.7, 3.05, ease(u / 0.62)) : lerp(3.05, 0.75, Math.min(1, Math.pow((u - 0.62) / 0.16, 1.5)));
        return [a - 0.15, a + 0.05, a, a + 0.1, 0, u < 0.62 ? -0.06 : 0.16];
      }
      case 'hammer': { const u = (t * 2.1) % 1, a = u < 0.55 ? lerp(1.0, 2.7, u / 0.55) : lerp(2.7, 1.0, Math.min(1, (u - 0.55) / 0.12)); return [0.4, 1.2, a, a + 0.7, 0, 0.12]; }
      case 'wipe': return [0.95, 1.9, 1.05 + Math.sin(t * 6) * 0.15, 2.0 + Math.cos(t * 6) * 0.35, 0, 0];
      case 'pour': return [0.15, 0.35, 1.25, 2.25 + Math.sin(t * 2) * 0.08, 0, 0.05];
      case 'serve': return [0.95, 1.75, 1.45, 1.65, 0, 0.02];
      case 'tend': return [0.2, 0.45, 1.25 + Math.sin(t * 1.5) * 0.08, 1.6, 0, 0.18];
      case 'look': return [1.55, 2.5, 1.65, 2.6, 0, 0.14];
      case 'point': return [0.1, 0.3, 2.1 + Math.sin(t * 2) * 0.1, 2.2 + Math.sin(t * 2) * 0.1, 0, -0.03];
      case 'talk': return [0.15 + Math.sin(t * 2.3) * 0.15, 0.6, 0.6 + Math.sin(t * 3.1) * 0.35, 1.4 + Math.sin(t * 2.7) * 0.4, 0, 0];
      case 'wave': return [0.1, 0.3, 2.6, 3.0 + Math.sin(t * 9) * 0.4, 0, 0];
      case 'reach': return [0.2, 0.4, 2.5, 2.8, -0.6, 0];
      case 'sit': return [0.35, 1.0, 0.4, 1.1, 3, 0];
      case 'sitread': return [0.45, 1.9, 0.55, 2.0, 3, 0.06];
      case 'eat': { const u = (Math.sin(t * 1.6) + 1) / 2; return [0.55, 1.4, 0.6 + u * 0.5, 1.4 + u * 1.5, 3, 0.05]; }
      case 'drink': { const u = Math.max(0, Math.sin(t * 0.9)); return [0.55, 1.4, 0.7 + u * 0.6, 1.5 + u * 1.5, 3, -u * 0.08]; }
      case 'write': return [0.5, 1.5, 0.75 + Math.sin(t * 9) * 0.05, 1.5 + Math.sin(t * 7) * 0.12, 3, 0.16];
      case 'sittalk': return [0.4, 1.1, 0.6 + Math.sin(t * 3.1) * 0.3, 1.5 + Math.sin(t * 2.7) * 0.4, 3, 0];
      default: { const b = Math.sin(t * 2) * 0.15; return [0.06, 0.18, -0.04, 0.12, b, 0]; }
    }
  }
  const SIT = { sit:1, sitread:1, eat:1, drink:1, write:1, sittalk:1 };
  const WALK = { walk:1, carry:1 };
  const armPt = (x, y, a, l) => [x + Math.sin(a) * l, y + Math.cos(a) * l];

  function hairBack(g, L, hx, hy, t) {
    if (L.hs === 'long') poly(g, [hx - 3.2, hy - 3, hx - 5.4, hy + 7.5 + Math.sin(t * 2) * 0.4, hx + 0.6, hy + 7, hx + 1.2, hy - 2], L.hair);
    else if (L.hs === 'longgrey') poly(g, [hx - 3.4, hy - 3, hx - 5.2, hy + 8, hx, hy + 8, hx + 1, hy - 2], L.hair);
    else if (L.hs === 'pony') { g.strokeStyle = L.hair; g.lineWidth = 2.2; g.beginPath(); g.moveTo(hx - 4, hy - 2); g.quadraticCurveTo(hx - 8, hy + 1, hx - 6.5 + Math.sin(t * 3) * 0.6, hy + 6); g.stroke(); }
    else if (L.hs === 'wild') { g.fillStyle = L.hair; for (let i = 0; i < 9; i++) { const a = Math.PI * 0.55 + i / 8 * Math.PI * 1.35; g.beginPath(); g.arc(hx + Math.cos(a) * 5.2 - 0.6, hy - 0.6 + Math.sin(a) * 5, 2.8 + (i % 3) * 0.5, 0, TAU); g.fill(); } }
  }
  function hairTop(g, L, hx, hy) {
    const c = L.hair;
    switch (L.hs) {
      case 'bald': g.fillStyle = 'rgba(0,0,0,.08)'; g.beginPath(); g.arc(hx, hy, 4.7, Math.PI * 0.7, Math.PI * 1.1); g.fill(); return;
      case 'hood':
        g.fillStyle = L.robe; g.beginPath(); g.arc(hx - 0.3, hy - 0.4, 5.6, Math.PI * 0.45, Math.PI * 2.05); g.lineTo(hx + 2, hy + 4); g.closePath(); g.fill();
        g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(hx + 1.6, hy + 0.5, 3.4, -Math.PI * 0.5, Math.PI * 0.5); g.fill(); return;
      case 'wild':
        g.fillStyle = c; g.beginPath(); g.arc(hx, hy - 0.8, 5.3, Math.PI * 0.9, Math.PI * 2.02); g.fill(); return;
      default: {
        g.fillStyle = c; g.beginPath(); g.arc(hx, hy - 0.2, 5, Math.PI * 0.62, Math.PI * 1.93); g.quadraticCurveTo(hx + 1.6, hy - 2.6, hx - 1.2, hy + 0.2); g.closePath(); g.fill();
        if (L.hs === 'messy') poly(g, [hx - 3, hy - 4, hx - 1.6, hy - 6.6, hx - 0.4, hy - 4.6, hx + 0.8, hy - 6.4, hx + 2, hy - 4.4], c);
        if (L.hs === 'bun') { g.beginPath(); g.arc(hx - 4, hy - 3.6, 2.3, 0, TAU); g.fill(); }
        if (L.hs === 'long' || L.hs === 'longgrey') { g.beginPath(); g.moveTo(hx + 3.6, hy - 2.6); g.quadraticCurveTo(hx + 4.6, hy + 1, hx + 3.2, hy + 3.4); g.lineTo(hx + 2.6, hy - 1); g.fill(); }
      }
    }
  }
  function drawProp(g, prop, x, y, a, t, L) {
    switch (prop) {
      case 'book': g.save(); g.translate(x, y); g.rotate(-a + 0.3); rect(g, -1.6, -2.4, 3.6, 4.8, '#7a2a2a'); rect(g, 1.6, -2.2, 0.6, 4.4, '#e8dcc0'); g.restore(); return;
      case 'openbook':
        g.save(); g.translate(x + 0.6, y - 0.6);
        poly(g, [-3.4, -1.4, 0, -0.4, 0, 1.6, -3.4, 0.6], '#f2ead6'); poly(g, [0, -0.4, 3.4, -1.4, 3.4, 0.6, 0, 1.6], '#e6dcc4');
        line(g, -3.6, 0.8, 3.6, 0.8, '#6a2a2a', 0.8); g.restore(); return;
      case 'wand': case 'wandglow': {
        const tx = x + Math.sin(a) * 6, ty = y + Math.cos(a) * 6;
        line(g, x, y, tx, ty, '#3b2615', 0.8);
        if (prop === 'wandglow') { glow(g, tx, ty, 4, L && L.spell || '#cfe6ff', 0.6 + 0.3 * Math.sin(t * 8)); circ(g, tx, ty, 0.6, '#fff'); }
        return;
      }
      case 'ladle': { const tx = x + Math.sin(a + 0.7) * 11, ty = y + Math.cos(a + 0.7) * 11; line(g, x - Math.sin(a + 0.7) * 2, y - Math.cos(a + 0.7) * 2, tx, ty, '#6a4a2a', 1); return; }
      case 'mug': rect(g, x - 1, y - 3.2, 2.8, 3.6, '#c8882a'); rect(g, x - 1.2, y - 3.8, 3.2, 1.1, '#fff6e0'); line(g, x + 1.8, y - 2.6, x + 2.6, y - 1.2, '#a8682a', 0.6); return;
      case 'tray':
        rect(g, x - 2, y - 0.6, 10, 1.1, '#8a6a3a');
        for (let i = 0; i < 2; i++) { rect(g, x - 0.6 + i * 4.2, y - 4, 2.6, 3.4, '#c8882a'); rect(g, x - 0.8 + i * 4.2, y - 4.6, 3, 1.1, '#fff6e0'); }
        return;
      case 'axe': {
        const ex = x + Math.sin(a) * 10, ey = y + Math.cos(a) * 10;
        line(g, x - Math.sin(a) * 2, y - Math.cos(a) * 2, ex, ey, '#7a5a32', 1.4);
        g.save(); g.translate(ex, ey); g.rotate(-a); poly(g, [-0.5, -1, 3.6, -2.6, 3.6, 2.4, -0.5, 1], '#9aa0a8'); g.restore(); return;
      }
      case 'hammer': {
        const ex = x + Math.sin(a) * 5, ey = y + Math.cos(a) * 5;
        line(g, x, y, ex, ey, '#7a5a32', 0.9); g.save(); g.translate(ex, ey); g.rotate(-a); rect(g, -1.8, -0.4, 3.6, 2, '#5a5a60'); g.restore(); return;
      }
      case 'plank': g.save(); g.translate(x, y - 1); g.rotate(-0.08); rect(g, -16, -1.4, 26, 2.8, '#b08a52'); rect(g, -16, -1.4, 26, 0.7, '#d0aa72'); g.restore(); return;
      case 'letter': g.save(); g.translate(x, y); g.rotate(0.2); rect(g, -1.6, -1.1, 3.4, 2.3, '#f4ecd8'); line(g, -1.6, -1.1, 0.1, 0.1, '#b8a888', 0.4); line(g, 1.8, -1.1, 0.1, 0.1, '#b8a888', 0.4); circ(g, 0.1, 0.2, 0.5, '#a8232a'); g.restore(); return;
      case 'rag': rect(g, x - 1.4, y - 3.4, 2.8, 3.6, 'rgba(210,230,240,.8)'); ell(g, x, y - 0.4, 2.4, 1.6, '#8a8070'); return;
      case 'potion': rect(g, x - 0.9, y - 3.6, 1.8, 3.4, L && L.potion || '#8a3ad8'); rect(g, x - 0.5, y - 4.6, 1, 1.2, '#d8d0c0'); return;
      case 'quill': line(g, x, y, x + 2.4, y - 5, '#f0ece0', 1); return;
      case 'sweets': rect(g, x - 2, y - 3, 4.6, 3.4, '#d8408a'); rect(g, x - 2, y - 3, 4.6, 0.9, '#ffd8f0'); return;
      case 'parcel': rect(g, x - 2.6, y - 4.6, 5.6, 4.8, '#a8865a'); line(g, x + 0.2, y - 4.6, x + 0.2, y + 0.2, '#6a4a2a', 0.6); line(g, x - 2.6, y - 2.2, x + 3, y - 2.2, '#6a4a2a', 0.6); return;
      case 'rockcake': ell(g, x + 1, y - 1, 2.2, 1.6, '#8a6a3a'); return;
      case 'lantern': line(g, x, y, x, y + 2, '#2a2a2a', 0.6); rect(g, x - 1.4, y + 2, 2.8, 3.4, '#ffd27a'); glow(g, x, y + 3.6, 8, '#ffb050', 0.5); return;
      default:
    }
  }
  // Draws a person. a = { x, y, face, pose, ph, prop, t } ; L = look ; S = canvas px per world unit (for LOD).
  function drawPerson(g, a, L, t, S) {
    const sc = L.s || 1, px = 28 * sc * S, wide = L.wide || 1;
    const pose = a.pose || 'stand', sit = SIT[pose], walk = WALK[pose];
    g.save(); g.translate(a.x, a.y); g.scale(sc * (a.face < 0 ? -1 : 1), sc);
    const ghost = L.ghost;
    if (ghost) g.globalAlpha *= 0.55;
    if (px < 13) { // tiny: silhouette with a coloured hint
      const bob = sit ? 3 : 0;
      poly(g, [-3.6 * wide, -17 + bob, 3.6 * wide, -17 + bob, 5.8 * wide, ghost ? -4 : -3, -5.8 * wide, ghost ? -4 : -3], L.robe);
      if (!ghost && !sit) { rect(g, -3, -3, 2, 3, L.legs || '#222'); rect(g, 1, -3, 2, 3, L.legs || '#222'); }
      circ(g, 0.6, -21.5 + bob, 4.6, L.skin);
      g.fillStyle = L.hs === 'hood' ? L.robe : L.hair; g.beginPath(); g.arc(0.4, -22 + bob, 5, Math.PI * 0.8, Math.PI * 1.95); g.fill();
      if (L.scarf) rect(g, -3.2, -18.6 + bob, 6.4, 2.2, L.scarf[0]);
      else if (L.apron) rect(g, -1, -15 + bob, 5.4 * wide, 10, L.apron);
      if (L.hat) poly(g, [-5, -24.5 + bob, 5, -24.5 + bob, -2.5, -35 + bob], L.hat);
      g.restore(); return;
    }
    const A = poseArms(pose, t + (a.t0 || 0), a.ph || 0);
    if (px < 26) { // medium detail: one path per body part
      const bob = A[4], bot = sit ? -6 : ghost ? -1 : -4.6;
      if (!ghost) {
        g.strokeStyle = L.legs || '#2a2a30'; g.lineWidth = 2.2; g.beginPath();
        if (sit) { g.moveTo(-0.5, -6); g.lineTo(5.2, -6.2); g.lineTo(5.6, -0.6); }
        else { const sw = walk ? Math.sin(a.ph || 0) * 0.5 : 0.08; g.moveTo(-Math.sin(sw) * 6.2, -6.2 + Math.cos(sw) * 6.2); g.lineTo(0, -6.2); g.lineTo(Math.sin(sw) * 6.2, -6.2 + Math.cos(sw) * 6.2); }
        g.stroke();
      }
      g.translate(0, bob);
      poly(g, [-2.6 * wide, -18.8, 2.8 * wide, -18.8, 4.4 * wide, -12, (sit ? 7 : 5.8) * wide, bot, -6.2 * wide, bot + (ghost ? 3 : 0), -4.2 * wide, -15.5], L.robe);
      if (L.apron) poly(g, [0.6, -16, 4 * wide, -16, (sit ? 6 : 5.4) * wide, bot - 0.3, 0.6, bot - 0.3], L.apron);
      else if (L.lining) rect(g, 2.6 * wide, -17.6, 1, 12, L.lining);
      if (L.scarf) rect(g, -3, -19.6, 6.4, 2.6, L.scarf[0]);
      if (L.hs === 'long' || L.hs === 'longgrey') poly(g, [-2.6, -25.4, -4.8, -15, 1.2, -15.4, 1.8, -24.4], L.hair);
      circ(g, 0.6, -22.4, 4.6, L.skin);
      if (L.hs !== 'bald') { g.fillStyle = L.hs === 'hood' ? L.robe : L.hair; g.beginPath(); g.arc(0.6, -22.6, L.hs === 'wild' ? 6 : 5, Math.PI * 0.62, Math.PI * 1.93); g.fill(); }
      if (L.beard) poly(g, [-0.8, -21.4, 5.4, -21.2, 1.8, L.beardLong ? -9.4 : -13.8], L.beard);
      g.fillStyle = ghost ? '#8aa0c8' : '#1a1a1a'; g.fillRect(1.3, -23.2, 0.9, 1); g.fillRect(3.3, -23.2, 0.8, 1);
      if (L.hat) poly(g, [-6.4, -26, 6.6, -26, -4.4, -38], L.hat);
      else if (L.cap) rect(g, -2.8, -28.8, 6.6, 2.4, L.cap);
      const e2 = armPt(0.8, -16.4, A[2], 4.2), h2 = armPt(e2[0], e2[1], A[3], 4.2);
      g.strokeStyle = L.robe; g.lineWidth = 2.6; g.beginPath(); g.moveTo(0.8, -16.4); g.lineTo(e2[0], e2[1]); g.lineTo(h2[0], h2[1]); g.stroke();
      circ(g, h2[0], h2[1], 1.25, L.skin);
      if (a.prop) drawProp(g, a.prop, h2[0], h2[1], A[3], t, L);
      g.restore();
      if (ghost) glow(g, a.x, a.y - 14 * sc, 16 * sc, '#cfe0ff', 0.25);
      return;
    }
    const bob = A[4], lean = A[5];
    const C = L._c || (L._c = { leg:shade(L.legs || '#2a2a30', -0.3), robeD:shade(L.robe, -0.35), robeL:shade(L.robe, 0.06), skinD:shade(L.skin, -0.15), nose:shade(L.skin, -0.08) });
    // shadow
    if (!ghost) ell(g, 0.5, 0, 7 * wide, 1.5, 'rgba(0,0,0,.28)');
    // legs
    const legC = L.legs || '#2a2a30';
    g.lineCap = 'round';
    if (sit) {
      line(g, -0.5, -6, 5.2, -6.2, legC, 2.4); line(g, 5.2, -6.2, 5.6, -0.6, legC, 2.2);
      ell(g, 6.6, -0.5, 1.9, 0.9, '#141414');
    } else if (!ghost) {
      const sw = walk ? Math.sin(a.ph || 0) * 0.5 : 0.08;
      const lg = (ang, c) => { const fx = Math.sin(ang) * 6.2, fy = -6.2 + Math.cos(ang) * 6.2; line(g, 0, -6.2, fx, fy, c, 2.2); ell(g, fx + 1.1, fy + 0.1, 1.8, 0.9, '#141414'); };
      lg(-sw, C.leg); lg(sw, legC);
    }
    g.translate(0, bob);
    g.rotate(lean);
    // back arm
    const sx = 0.2, sy = -16.4;
    const e1 = armPt(sx - 0.8, sy, A[0], 4.2), h1 = armPt(e1[0], e1[1], A[1], 4.2);
    g.strokeStyle = C.robeD; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(sx - 0.8, sy); g.lineTo(e1[0], e1[1]); g.lineTo(h1[0], h1[1]); g.stroke();
    circ(g, h1[0], h1[1], 1.2, C.skinD);
    hairBack(g, L, 0.6, -22, t);
    // robe
    const hem = walk ? Math.sin(a.ph || 0) * 0.8 : Math.sin(t * 1.3 + (a.t0 || 0)) * 0.25;
    const bot = sit ? -6 : ghost ? -1 : -4.6;
    g.fillStyle = L.robe;
    g.beginPath(); g.moveTo(-2.6 * wide, -18.8); g.lineTo(2.8 * wide, -18.8); g.quadraticCurveTo(4.2 * wide, -16, 4.4 * wide, -12);
    g.lineTo((sit ? 7 : 5.8) * wide + hem, bot); g.lineTo(-6.2 * wide + hem, bot + (ghost ? 3 : 0)); g.lineTo(-4.2 * wide, -15.5); g.closePath(); g.fill();
    if (ghost) { // wispy tail
      g.beginPath(); g.moveTo(-6 * wide + hem, bot + 2); g.quadraticCurveTo(-2, bot + 9 + Math.sin(t * 3) * 1.5, -9 + Math.sin(t * 2.2) * 2, bot + 7); g.lineTo(5 * wide + hem, bot); g.closePath(); g.fill();
    }
    g.fillStyle = 'rgba(0,0,0,.22)'; // back shading
    g.beginPath(); g.moveTo(-2.6 * wide, -18.8); g.lineTo(-0.6, -18.8); g.lineTo(-1.6 * wide + hem * 0.5, bot); g.lineTo(-6.2 * wide + hem, bot); g.lineTo(-4.2 * wide, -15.5); g.closePath(); g.fill();
    if (sit) rect(g, -1, -9, 8.4 * wide, 3.4, L.robe);
    if (L.lining && !L.apron) { g.fillStyle = L.lining; g.beginPath(); g.moveTo(2.4 * wide, -17.6); g.lineTo(3.3 * wide, -17.6); g.lineTo((sit ? 4.6 : 5.6) * wide + hem, bot); g.lineTo((sit ? 3.6 : 4.4) * wide + hem, bot); g.closePath(); g.fill(); }
    if (L.coat) { rect(g, -4.4 * wide, -11, 9.4 * wide, 1.4, '#3a2614'); circ(g, 3.6 * wide, -14, 0.6, '#c9a54a'); circ(g, 3.8 * wide, -9, 0.6, '#c9a54a'); }
    if (L.apron) poly(g, [0.6, -16, 4 * wide, -16, (sit ? 6 : 5.4) * wide + hem, bot - 0.3, 0.6 + hem * 0.5, bot - 0.3], L.apron);
    if (L.dress) rect(g, -3.2 * wide, -12.6, 7.6 * wide, 1, shade(L.robe, -0.3));
    if (L.tie && !L.scarf) { line(g, 2.9, -18, 3.4, -13.5, L.tie[0], 1); }
    // scarf / ruff
    if (L.scarf) {
      rect(g, -3, -19.6, 6.4, 2.6, L.scarf[0]); rect(g, -1.4, -19.6, 1.1, 2.6, L.scarf[1]); rect(g, 1.2, -19.6, 1.1, 2.6, L.scarf[1]);
      const fl = walk ? Math.sin((a.ph || 0) * 1.3) * 0.8 : 0;
      poly(g, [2.4, -18, 4, -18, 4.4 + fl, -12, 2.8 + fl, -12], L.scarf[0]); rect(g, 2.9 + fl * 0.7, -15.6, 1.4, 0.9, L.scarf[1]); rect(g, 3.1 + fl, -13.4, 1.4, 0.9, L.scarf[1]);
    }
    if (L.ruff) ell(g, 0.6, -18.6, 5, 1.8, '#ffffff');
    // head
    const hx = 0.6, hy = -22.4;
    if (L.nod) g.translate(0, Math.sin(t * 2) * 0.3);
    let tilt = 0;
    if (L.ruff) { const u = ((t + (a.t0 || 0)) % 11) / 11; if (u > 0.86) tilt = Math.sin((u - 0.86) / 0.14 * Math.PI) * 1.3; } // Nick's head flops aside
    g.save(); g.translate(hx, hy + 3); g.rotate(tilt); g.translate(-hx, -hy - 3);
    circ(g, hx, hy, 4.6, L.skin);
    g.fillStyle = 'rgba(0,0,0,.1)'; g.beginPath(); g.arc(hx, hy, 4.6, Math.PI * 0.5, Math.PI * 1.5); g.fill();
    circ(g, hx + 4.4, hy + 0.7, L.nose ? 1.4 : 0.9, C.nose); // nose
    if (L.beard) {
      g.fillStyle = L.beard; g.beginPath(); g.moveTo(hx - 1.4, hy + 1); g.quadraticCurveTo(hx + 2, hy + 2.6, hx + 4.8, hy + 1.2);
      g.quadraticCurveTo(hx + 4.4, hy + (L.beardLong ? 12 : 8), hx + 1.2, hy + (L.beardLong ? 13 : 8.5)); g.quadraticCurveTo(hx - 1, hy + 6, hx - 1.4, hy + 1); g.fill();
    }
    const blink = ((t * 0.37 + (a.t0 || 0)) % 3.3) < 0.12;
    const eyeC = ghost ? '#8aa0c8' : '#1a1a1a';
    if (blink) { rect(g, hx + 1, hy - 0.6, 1.5, 0.45, eyeC); rect(g, hx + 3.1, hy - 0.6, 1.2, 0.45, eyeC); }
    else { circ(g, hx + 1.7, hy - 0.4, 0.62, eyeC); circ(g, hx + 3.7, hy - 0.4, 0.55, eyeC); }
    if (L.hs !== 'hood') hairTop(g, L, hx, hy);
    if (L.glasses) { g.strokeStyle = '#2a2a2a'; g.lineWidth = 0.45; g.beginPath(); g.arc(hx + 1.7, hy - 0.4, 1.2, 0, TAU); g.moveTo(hx + 4.8, hy - 0.4); g.arc(hx + 3.8, hy - 0.4, 1, 0, TAU); g.stroke(); }
    if (L.cap) { rect(g, hx - 3.4, hy - 6.4, 6.6, 2.4, L.cap); }
    if (L.hat) {
      ell(g, hx, hy - 3.8, 7, 1.5, L.hat);
      g.fillStyle = L.hat; g.beginPath(); g.moveTo(hx - 3.8, hy - 4); g.quadraticCurveTo(hx - 1, hy - 10, hx - 5 + Math.sin(t * 1.4) * 0.5, hy - 15.5); g.quadraticCurveTo(hx + 1.5, hy - 9, hx + 3.8, hy - 4); g.closePath(); g.fill();
    }
    if (L.hs === 'hood') hairTop(g, L, hx, hy);
    g.restore();
    // front arm + prop
    const e2 = armPt(sx + 0.6, sy, A[2], 4.2), h2 = armPt(e2[0], e2[1], A[3], 4.2);
    g.strokeStyle = C.robeL; g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(sx + 0.6, sy); g.lineTo(e2[0], e2[1]); g.lineTo(h2[0], h2[1]); g.stroke();
    if (L.lining) { g.strokeStyle = L.lining; g.lineWidth = 1; g.beginPath(); const c = armPt(e2[0], e2[1], A[3], 3.3); g.moveTo(c[0], c[1]); g.lineTo(h2[0], h2[1]); g.stroke(); }
    circ(g, h2[0], h2[1], 1.25, L.skin);
    if (a.prop) drawProp(g, a.prop, h2[0], h2[1], A[3], t, L);
    g.restore();
    if (ghost) glow(g, a.x, a.y - 14 * sc, 16 * sc, '#cfe0ff', 0.25);
  }
  // Wand-tip position of a casting figure (world), for spell sparks.
  function wandTip(a, L) {
    const sc = (L && L.s) || 1;
    return [a.x + (a.face < 0 ? -1 : 1) * 12.5 * sc, a.y - 15.5 * sc];
  }

  // House-elf: big ears, tennis-ball eyes, tea-towel toga. ~17 units tall.
  function drawElf(g, a, t, S) {
    const px = 17 * S;
    g.save(); g.translate(a.x, a.y); g.scale(a.face < 0 ? -1 : 1, 1);
    const skin = a.skin || '#b8b494', towel = a.towel || '#e4dcc4';
    if (px < 9) { poly(g, [-3, -9, 3, -9, 4, -2, -4, -2], towel); circ(g, 0.5, -11.5, 3.4, skin); poly(g, [-2, -13, -7, -15, -2.5, -11], skin); poly(g, [3, -13, 7.5, -15, 3, -11], skin); g.restore(); return; }
    const pose = a.pose || 'stand', walk = WALK[pose];
    const A = poseArms(pose, t + (a.t0 || 0), a.ph || 0);
    ell(g, 0.3, 0, 4.6, 1.1, 'rgba(0,0,0,.28)');
    g.lineCap = 'round';
    const sw = walk ? Math.sin(a.ph || 0) * 0.55 : 0.1;
    for (const [an, c] of [[-sw, shade(skin, -0.25)], [sw, skin]]) { const fx = Math.sin(an) * 3.6, fy = -3.6 + Math.cos(an) * 3.6; line(g, 0, -3.6, fx, fy, c, 1.1); ell(g, fx + 1, fy, 1.6, 0.6, shade(skin, -0.2)); }
    g.translate(0, A[4] * 0.6);
    const sx = 0, sy = -9.2;
    const e1 = armPt(sx, sy, A[0], 2.6), h1 = armPt(e1[0], e1[1], A[1], 2.6);
    g.strokeStyle = shade(skin, -0.25); g.lineWidth = 1.1; g.beginPath(); g.moveTo(sx, sy); g.lineTo(e1[0], e1[1]); g.lineTo(h1[0], h1[1]); g.stroke();
    poly(g, [-2.6, -9.8, 2.8, -9.8, 4, -2.8, -3.8, -2.8], towel); // toga
    line(g, -3, -6, 3.6, -6.4, 'rgba(160,60,60,.6)', 0.6); line(g, -3.4, -4.4, 3.8, -4.8, 'rgba(160,60,60,.6)', 0.6);
    const hx = 0.8, hy = -12.6;
    poly(g, [hx - 2.4, hy - 1.4, hx - 8.6, hy - 3.8 + Math.sin(t * 1.7 + (a.t0 || 0)) * 0.4, hx - 2.2, hy + 1.2], shade(skin, -0.08)); // ears
    poly(g, [hx + 2.2, hy - 1.6, hx + 8, hy - 4.4 + Math.sin(t * 1.9 + (a.t0 || 0)) * 0.4, hx + 2.4, hy + 0.8], skin);
    circ(g, hx, hy, 3.6, skin);
    poly(g, [hx + 3, hy - 0.2, hx + 6.2, hy + 1.2, hx + 3, hy + 1.2], shade(skin, -0.1)); // long nose
    const blink = ((t * 0.4 + (a.t0 || 0)) % 2.9) < 0.12;
    if (!blink) { circ(g, hx + 0.4, hy - 0.8, 1.35, '#fff'); circ(g, hx + 2.6, hy - 0.8, 1.2, '#fff'); circ(g, hx + 0.8, hy - 0.7, 0.7, '#3a8a5a'); circ(g, hx + 2.9, hy - 0.7, 0.62, '#3a8a5a'); }
    else { rect(g, hx - 0.8, hy - 0.9, 2.4, 0.5, '#3a3a2a'); rect(g, hx + 1.6, hy - 0.9, 2, 0.5, '#3a3a2a'); }
    const e2 = armPt(sx + 0.4, sy, A[2], 2.6), h2 = armPt(e2[0], e2[1], A[3], 2.6);
    g.strokeStyle = skin; g.lineWidth = 1.2; g.beginPath(); g.moveTo(sx + 0.4, sy); g.lineTo(e2[0], e2[1]); g.lineTo(h2[0], h2[1]); g.stroke();
    if (a.prop) { g.save(); g.translate(h2[0], h2[1]); g.scale(0.75, 0.75); drawProp(g, a.prop, 0, 0, A[3], t); g.restore(); }
    g.restore();
  }

  // Owls. Perched: feet at (x, y). kind: brown, barn, snowy, grey, tiny (Pigwidgeon), tawny.
  const OWL = {
    brown:{ body:'#7a5a3a', face:'#c8a878', s:1 }, barn:{ body:'#c8a070', face:'#f4ece0', s:1 }, snowy:{ body:'#f4f4f0', face:'#ffffff', s:1.1, spots:true },
    grey:{ body:'#7a7a80', face:'#b8b8b8', s:0.95, tufts:true }, tiny:{ body:'#8a7a5a', face:'#c8b890', s:0.55 }, tawny:{ body:'#9a6a3a', face:'#d8b088', s:1.05, tufts:true },
  };
  function drawOwl(g, x, y, kind, t, ph, S, face) {
    const o = OWL[kind] || OWL.brown, s = o.s, h = 10 * s;
    if (h * S < 5) { ell(g, x, y - h * 0.45, h * 0.32, h * 0.48, o.body); return; }
    const look = Math.sin(t * 0.5 + ph * 3) > 0.6 ? 1 : Math.sin(t * 0.5 + ph * 3) < -0.7 ? -1 : 0;
    const blink = ((t * 0.31 + ph) % 4.1) < 0.15;
    ell(g, x, y - h * 0.44, h * 0.33, h * 0.48, o.body);
    ell(g, x + (face || 0) * h * 0.1, y - h * 0.35, h * 0.2, h * 0.3, shade(o.body, 0.25));
    ell(g, x - h * 0.27, y - h * 0.42, h * 0.11, h * 0.3, shade(o.body, -0.25));
    ell(g, x + h * 0.27, y - h * 0.42, h * 0.11, h * 0.3, shade(o.body, -0.25));
    if (o.spots) { g.fillStyle = '#555'; for (let i = 0; i < 5; i++) g.fillRect(x - h * 0.2 + (i * 7 % 5) * h * 0.09, y - h * 0.5 + (i * 3 % 4) * h * 0.1, 0.6, 0.5); }
    const fx = x + look * h * 0.08;
    ell(g, fx, y - h * 0.72, h * 0.28, h * 0.21, o.face);
    if (o.tufts) { poly(g, [fx - h * 0.25, y - h * 0.84, fx - h * 0.12, y - h * 0.88, fx - h * 0.22, y - h * 1.05], o.body); poly(g, [fx + h * 0.25, y - h * 0.84, fx + h * 0.12, y - h * 0.88, fx + h * 0.22, y - h * 1.05], o.body); }
    const ey = y - h * 0.73, er = h * 0.085;
    if (blink) { g.fillStyle = '#2a1a10'; g.fillRect(fx - h * 0.19, ey, h * 0.14, 0.5); g.fillRect(fx + h * 0.05, ey, h * 0.14, 0.5); }
    else { circ(g, fx - h * 0.11, ey, er, kind === 'snowy' ? '#f5c23a' : '#f0b030'); circ(g, fx + h * 0.11, ey, er, kind === 'snowy' ? '#f5c23a' : '#f0b030'); circ(g, fx - h * 0.11 + look * 0.3, ey, er * 0.5, '#120a04'); circ(g, fx + h * 0.11 + look * 0.3, ey, er * 0.5, '#120a04'); }
    poly(g, [fx - h * 0.03, ey + h * 0.05, fx + h * 0.03, ey + h * 0.05, fx, ey + h * 0.14], '#5a4a3a');
    rect(g, x - h * 0.15, y - 0.6, h * 0.1, 0.8, '#a88a3a'); rect(g, x + h * 0.06, y - 0.6, h * 0.1, 0.8, '#a88a3a');
  }
  function drawFlyingOwl(g, x, y, kind, f, dir, S, letter) {
    const o = OWL[kind] || OWL.brown, s = o.s;
    const w = Math.sin(f) * 7 * s;
    if (10 * s * S < 5) { rect(g, x - 3 * s, y - 1, 6 * s, 2, o.body); return; }
    g.fillStyle = shade(o.body, -0.15);
    g.beginPath(); g.moveTo(x - 1.5 * s * dir, y); g.quadraticCurveTo(x - 3 * dir * s, y - w * 1.3, x - dir * 3 * s - dir * 6 * s, y - w); g.lineTo(x + dir * 2 * s, y - 0.5); g.fill();
    ell(g, x, y, 5 * s, 2.8 * s, o.body);
    circ(g, x + dir * 4.6 * s, y - 1.4 * s, 2.5 * s, o.body); circ(g, x + dir * 5.4 * s, y - 1.6 * s, 1.5 * s, o.face);
    circ(g, x + dir * 5.8 * s, y - 1.9 * s, 0.5 * s, '#120a04');
    g.fillStyle = o.body;
    g.beginPath(); g.moveTo(x + 1 * s * dir, y); g.quadraticCurveTo(x + dir * 1 * s, y - w * 1.5, x - dir * 7 * s, y - w * 1.1); g.lineTo(x - dir * 2 * s, y + 0.5); g.fill();
    if (letter) { rect(g, x - 1.4, y + 2.2 * s, 3.4, 2.2, '#f4ecd8'); circ(g, x + 0.3, y + 3.3 * s, 0.45, '#a8232a'); }
  }
  // Fang the boarhound (black, droopy). x, y = between the paws; length ~22.
  function drawDog(g, a, t, S) {
    g.save(); g.translate(a.x, a.y); g.scale(a.face < 0 ? -1 : 1, 1);
    const c = '#1e1a18', walk = a.pose === 'walk', sitd = a.pose === 'sit';
    ell(g, 0, 0, 11, 1.6, 'rgba(0,0,0,.28)');
    if (S * 14 < 6) { ell(g, 0, -8, 10, 4, c); circ(g, 9, -11, 3.5, c); g.restore(); return; }
    const sw = walk ? Math.sin(a.ph || 0) * 0.5 : 0;
    const leg = (x, an) => { line(g, x, -7, x + Math.sin(an) * 7, -7 + Math.cos(an) * 7, c, 2.3); };
    if (sitd) { ell(g, -2, -6, 6, 5, c); leg(5, 0.1); leg(7, -0.05); ell(g, 2, -11, 6, 5.5, c, -0.6); }
    else { leg(-6, -sw); leg(6, sw); leg(-4.5, sw); leg(7.5, -sw); ell(g, 0, -10, 10, 4.6, c); }
    const wag = Math.sin(t * (walk ? 9 : 6)) * 0.5;
    g.strokeStyle = c; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-9, -12); g.quadraticCurveTo(-13, -16 + wag * 3, -15, -18 + wag * 5); g.stroke();
    const hy = sitd ? -17 : -14 + Math.sin(t * 1.3) * 0.5;
    ell(g, 10, hy, 4.6, 4, c); ell(g, 14, hy + 1.6, 3, 2.2, c);
    ell(g, 8.4, hy + 2, 1.6, 3.4, '#2e2826', 0.3); // floppy ear
    circ(g, 11.2, hy - 1, 0.7, '#e8d8a0'); circ(g, 16.6, hy + 1, 0.9, '#3a2a2a');
    if (((t * 0.6) % 4) < 1.2) { ell(g, 15, hy + 4, 1, 1.8, '#c86a7a'); } // tongue out
    g.restore();
  }
  // Aberforth's goat (white with grey patches).
  function drawGoat(g, a, t, S) {
    g.save(); g.translate(a.x, a.y); g.scale(a.face < 0 ? -1 : 1, 1);
    const c = '#e8e4d8', walk = a.pose === 'walk';
    ell(g, 0, 0, 8, 1.3, 'rgba(0,0,0,.28)');
    const sw = walk ? Math.sin(a.ph || 0) * 0.5 : 0;
    for (const [x, an] of [[-5, -sw], [4.5, sw], [-3.5, sw], [6, -sw]]) line(g, x, -6, x + Math.sin(an) * 5.5, -6 + Math.cos(an) * 5.5, '#c8c4b8', 1.3);
    ell(g, 0, -8, 7.6, 3.6, c); ell(g, -2, -8.4, 3, 2.2, '#a8a49a');
    const eat = !walk && Math.sin(t * 0.7) > 0.3;
    const hx = eat ? 9 : 8, hy = eat ? -4 : -12;
    line(g, 5, -9, hx, hy + 1, c, 3);
    ell(g, hx + 1.4, hy, 3, 2, c, eat ? 0.9 : 0.3);
    poly(g, [hx - 0.5, hy - 1.4, hx - 3, hy - 4.8, hx + 0.6, hy - 1.8], '#8a8070');
    poly(g, [hx + 2.6, hy + 1.6, hx + 2.2, hy + 4, hx + 3.4, hy + 1.6], '#c8c0b0'); // beard
    circ(g, hx + 1.4, hy - 0.6, 0.45, '#2a2a2a');
    line(g, -7.4, -9.5, -9, -11 + Math.sin(t * 5) * 0.8, c, 1.2);
    g.restore();
  }
  // Buckbeak the hippogriff (grey), standing, ~30 long.
  function drawHippogriff(g, a, t) {
    g.save(); g.translate(a.x, a.y); g.scale(a.face < 0 ? -1 : 1, 1);
    const c = '#8a8a90', d = '#6a6a72';
    ell(g, 0, 0, 15, 2, 'rgba(0,0,0,.28)');
    for (const [x, c2] of [[-10, d], [-6, c], [7, d], [10, c]]) line(g, x, -12, x + 0.5, -0.5, c2, 2.4);
    ell(g, -1, -15, 13, 6, c);
    const sw = Math.sin(t * 2.2) * 0.25;
    g.strokeStyle = d; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-13, -16); g.quadraticCurveTo(-18, -12 + sw * 6, -17, -6); g.stroke(); // tail
    ell(g, -2, -18, 9, 4.2, '#9a9aa2', -0.15); // folded wing
    for (let i = 0; i < 4; i++) line(g, -9 + i * 3, -16.5, -12 + i * 3, -12.5, '#76767e', 0.7);
    const bob = Math.sin(t * 0.8) > 0.6 ? 3 : 0;
    line(g, 9, -17, 13, -24 + bob, c, 5);
    ell(g, 14.5, -26 + bob, 4, 3.4, '#a8a8ae');
    poly(g, [17.5, -27 + bob, 22, -25 + bob, 17.5, -23.5 + bob], '#d8c890'); // beak
    circ(g, 15.4, -27 + bob, 0.8, '#f0a030'); circ(g, 15.5, -27 + bob, 0.4, '#111');
    poly(g, [12, -28 + bob, 10, -32 + bob, 13.5, -29 + bob], '#a8a8ae');
    g.restore();
  }
  // Silver Patronus hare bounding (Dumbledore's Army practice).
  function drawPatronus(g, x, y, t, dir) {
    g.save(); g.globalCompositeOperation = 'lighter';
    glow(g, x, y - 6, 22, '#bfe4ff', 0.6);
    g.translate(x, y); g.scale(dir, 1);
    const hop = Math.abs(Math.sin(t * 5)) * 5;
    g.translate(0, -hop);
    g.fillStyle = 'rgba(210,236,255,.85)';
    g.beginPath(); g.ellipse(0, -5, 6.5, 3.6, -0.2, 0, TAU); g.fill();
    g.beginPath(); g.arc(6, -8, 2.6, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(5, -14, 1, 4.5, -0.25, 0, TAU); g.ellipse(6.6, -14, 1, 4.5, 0.1, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(-4, -2, 3.4, 2, 0.5, 0, TAU); g.fill();
    g.restore();
  }

  /* =====================================================================================================
   * Layout (world units). Ground line y = 1040. The castle: owlery tower (west), main block with three floors
   * and the moving-staircase hall (the Trophy Room on the top floor of the west wing), the Astronomy Tower on the east
   * side, the potions dungeon and the Duelling Club below; Hagrid's hut on the grounds; the Hogsmeade high street to the
   * east, linked by the secret passage tunnel (a stairwell in the staircase-hall floor) under the grounds.
   * ===================================================================================================== */
  const GROUND = 1040;
  const WORLD = { x0:-160, y0:-300, x1:3300, y1:1500 };   // camera bounds; the scenery spans x 0..3240 (v2.1: wand shop + paddock in the east)
  const FLOORS = [1222, 1040, 852, 664];          // staircase landings: dungeon, ground floor, 1st, 2nd floor
  const SHAFT = { x0:962, x1:1158, lx:986, rx:1134, top:470 };
  const TUN = { x0:1034, x1:1096 };                // stairwell from the staircase-hall floor down into the secret passage
  // Interior rects; art = extra margins [left, top, right, bottom] baked with the room (facades, roofs, yards).
  const ROOMS = {
    bagolyhaz:      { x0:366, y0:330, x1:534, y1:470, area:'castle', art:[0, 0, 0, 0] },
    csillagvizsgalo:{ x0:1196, y0:282, x1:1398, y1:420, area:'castle', art:[0, 130, 0, 0] },
    konyvtar:       { x0:556, y0:684, x1:950, y1:852, area:'castle', fl:2, side:'L' },
    szukseg:        { x0:1170, y0:684, x1:1424, y1:852, area:'castle', fl:2, side:'R' },
    nagyterem:      { x0:556, y0:872, x1:950, y1:1040, area:'castle', fl:1, side:'L' },
    gyengelkedo:    { x0:1170, y0:872, x1:1424, y1:1040, area:'castle', fl:1, side:'R' },
    bajitaltan:     { x0:590, y0:1062, x1:950, y1:1222, area:'castle', fl:0, side:'L' },
    trofeaterem:    { x0:556, y0:496, x1:950, y1:664, area:'castle', fl:3, side:'L' },
    parbajklub:     { x0:1170, y0:1062, x1:1424, y1:1222, area:'castle', fl:0, side:'R' },
    hagrid:         { x0:1560, y0:936, x1:1712, y1:1040, area:'castle', art:[70, 150, 170, 8], hit:[1520, 860, 1870, 1046] },
    mezesfalas:     { x0:1906, y0:884, x1:2082, y1:1040, area:'village', art:[14, 214, 14, 8] },
    haromsepru:     { x0:2110, y0:884, x1:2286, y1:1040, area:'village', art:[14, 214, 14, 8] },
    posta:          { x0:2314, y0:884, x1:2490, y1:1040, area:'village', art:[14, 214, 14, 8] },
    szarnyasvadkan: { x0:2518, y0:884, x1:2694, y1:1040, area:'village', art:[14, 214, 14, 8] },
    // v2.1 rooms: Slughorn's study replaces the Astronomy Tower stairwell on the 2nd floor; the wand shop closes the
    // high street; Hagrid's paddock (a barn with two yards) stands at the forest edge east of the village
    lumpsluck:      { x0:1170, y0:496, x1:1424, y1:664, area:'castle', fl:3, side:'R' },
    palcamuhely:    { x0:2722, y0:884, x1:2898, y1:1040, area:'village', art:[14, 214, 14, 8] },
    karam:          { x0:2990, y0:930, x1:3140, y1:1040, area:'grounds', art:[70, 112, 90, 8], hit:[2920, 860, 3230, 1046] },
  };
  const ROOM_IDS = Object.keys(ROOMS);
  for (const id of ROOM_IDS) {
    const r = ROOMS[id]; r.id = id; r.w = r.x1 - r.x0; r.h = r.y1 - r.y0; r.art = r.art || [0, 0, 0, 0];
    r.ax0 = r.x0 - r.art[0]; r.ay0 = r.y0 - r.art[1]; r.ax1 = r.x1 + r.art[2]; r.ay1 = r.y1 + r.art[3];
    if (!r.hit) r.hit = [r.x0, r.y0, r.x1, r.y1];
  }
  const locName = id => { try { return (typeof BASE !== 'undefined' && BASE.byId(id)) ? BASE.byId(id).name : id; } catch (e) { return id; } };

  /* ---------- Shared room shells ---------- */
  function stoneShell(g, w, h, R, o) {
    masonry(g, 0, 0, w, h, R, o.wall, { bh:o.bh || 10, bw:o.bw || 20, v:0.08, moss:o.moss });
    if (o.floor === 'wood') floorBoards(g, 0, h - 12, w, 12, R, o.floorC || '#5a3e26');
    else flagstones(g, 0, h - 12, w, 12, R, o.floorC || '#4a4650');
    rect(g, 0, h - 13, w, 1.4, 'rgba(0,0,0,.35)');
  }
  // Back-layer actors stand a little behind the front ones.
  const FYB = 8, FYF = 5;

  /* ---------- Actor spec helpers ---------- */
  const S_ = (seed, house) => studentLook(seed, house);
  // route stop: [x, pose, minDur, maxDur, face, prop]
  function P(look, o) { return Object.assign({ k:'p', look }, o); }

  const DEF = {};

  /* ----- Nagyterem: enchanted ceiling, floating candles, house tables, ghosts ----- */
  DEF.nagyterem = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      stoneShell(g, w, h, R, { wall:lit ? '#6a5a4c' : '#4a4440', floorC:lit ? '#5a5048' : '#3a3836' });
      // enchanted ceiling (night sky) or a plain vault
      if (lit) {
        g.fillStyle = lin(g, 0, 0, 0, 46, ['#0a1236', '#1e2c62', '#34447a']); g.fillRect(0, 0, w, 46);
        for (let i = 0; i < 110; i++) { g.globalAlpha = 0.35 + R() * 0.65; rect(g, R() * w, R() * 40, 0.8 + R() * 0.6, 0.8 + R() * 0.6, R() < 0.2 ? '#ffe9b8' : '#fff'); }
        g.globalAlpha = 1;
        for (let i = 0; i < 4; i++) { const cx = 40 + i * 100 + R() * 30; puff(g, cx, 18 + R() * 12, 22, 'rgba(150,160,200,.5)', 0.35); puff(g, cx + 18, 22, 16, 'rgba(150,160,200,.5)', 0.3); }
        if (lv >= 3) { circ(g, w - 50, 16, 7, '#f4f0dc'); glow(g, w - 50, 16, 26, '#c8d8ff', 0.35); }
        rect(g, 0, 44, w, 4, '#3a3038');
      } else {
        masonry(g, 0, 0, w, 46, R, '#3a3638', { bh:8, bw:16 });
        for (let i = 0; i < 6; i++) { g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 3; g.beginPath(); g.arc(i * 80 + 40, 46, 40, Math.PI, 0); g.stroke(); }
      }
      // tall windows
      for (let i = 0; i < 5; i++) window_(g, 30 + i * 80, 58, 18, 58, { dark:!lit });
      // house-point hourglasses (level 3) and banners
      const ban = lv === 1 ? ['gr', 'hu'] : lv >= 2 ? ['gr', 'ho', 'hu', 'ma'] : [];
      ban.forEach((hk, i) => {
        const bx = (lv === 1 ? 108 + i * 160 : 68 + i * 80) + 2, c = HOUSE[hk];
        rect(g, bx - 9, 54, 18, 1.6, '#c9a54a');
        poly(g, [bx - 8, 55, bx + 8, 55, bx + 8, 92, bx, 99, bx - 8, 92], c[0]);
        poly(g, [bx - 8, 55, bx - 5, 55, bx - 5, 94, bx - 8, 92], 'rgba(0,0,0,.2)');
        circ(g, bx, 72, 4.6, c[1]); circ(g, bx, 72, 3, c[0]); rect(g, bx - 8, 86, 16, 1.4, c[1]);
      });
      if (lv >= 2) { // staff table dais at the back
        rect(g, 120, h - 40, 154, 6, '#4a3a30'); rect(g, 120, h - 40, 154, 1.4, '#7a6a58'); masonry(g, 120, h - 34, 154, 22, R, '#4e4440', { bh:7, bw:14 });
        for (let i = 0; i < 5; i++) { const cx = 140 + i * 28; rect(g, cx - 5, h - 66, 10, 26, i === 2 ? '#c9a54a' : '#5a3a24'); rect(g, cx - 4, h - 64, 8, 14, i === 2 ? '#e8c46a' : '#6a4a2e'); }
      }
      if (lv >= 3) {
        [['#a8232a', 24], ['#2a4fa8', 44], ['#e0b02a', w - 44], ['#1d7a45', w - 24]].forEach(([c, x], i) => {
          const y0 = h - 74;
          rect(g, x - 7, y0, 14, 3, '#c9a54a'); rect(g, x - 7, y0 + 57, 14, 3, '#c9a54a');
          poly(g, [x - 6, y0 + 3, x + 6, y0 + 3, x + 1, y0 + 30, x + 6, y0 + 57, x - 6, y0 + 57, x - 1, y0 + 30], 'rgba(220,230,255,.25)');
          const fill = [0.5, 0.3, 0.7, 0.45][i];
          poly(g, [x - 5, y0 + 57, x + 5, y0 + 57, x + 5 - fill * 3, y0 + 57 - fill * 22, x - 5 + fill * 3, y0 + 57 - fill * 22], c);
          poly(g, [x - 3, y0 + 4, x + 3, y0 + 4, x + 1, y0 + 4 + (1 - fill) * 18, x - 1, y0 + 4 + (1 - fill) * 18], c);
        });
      }
      if (lit) lightPool(g, w / 2, h - 40, w * 0.55, 'rgba(255,190,110,.35)', lv / 3 * 0.8 + 0.2);
      roomShade(g, w, h, 0.45);
      if (!lit) { // broken bench, torn banner
        g.save(); g.translate(90, h - 10); g.rotate(-0.25); rect(g, 0, -6, 70, 4, '#4a3a2a'); rect(g, 8, -2, 3, 8, '#3a2a1a'); g.restore();
        poly(g, [260, 60, 274, 60, 272, 84, 266, 78, 262, 88], '#4a2a2a');
        dusty(g, w, h, R);
      }
    },
    front(g, lv, w, h, R) {
      if (lv < 1) return;
      const tables = lv === 1 ? [[24, 190]] : [[20, 186], [208, 374]];
      for (const [x0, x1] of tables) {
        const ty = h - FYB - 12;
        rect(g, x0, ty, x1 - x0, 2.6, '#7a5232'); rect(g, x0, ty, x1 - x0, 0.8, '#a07040');
        rect(g, x0 + 2, ty + 2.6, x1 - x0 - 4, 4, lv >= 3 ? '#e8dcc0' : '#6a4428');
        rect(g, x0 + 4, ty + 6, 3, h - ty - 8, '#5a3a22'); rect(g, x1 - 7, ty + 6, 3, h - ty - 8, '#5a3a22');
        rect(g, x0 - 4, h - 9, x1 - x0 + 8, 3, '#5a3a22'); // front bench
        for (let x = x0 + 10; x < x1 - 6; x += 18) {
          circ(g, x, ty - 0.4, 2.6, lv >= 3 ? '#e8c46a' : '#c8c0b0'); // plates
          if (lv >= 2) { rect(g, x + 5, ty - 5, 2, 4.6, '#d8b850'); rect(g, x + 4.6, ty - 5.8, 2.8, 1.4, '#e8c86a'); } // goblets
          if (lv >= 3) {
            const k = Math.floor(R() * 4);
            if (k === 0) { ell(g, x + 10, ty - 2.6, 5, 2.8, '#b8682a'); ell(g, x + 9, ty - 3.6, 2.4, 1.2, '#d8904a'); } // roast
            else if (k === 1) { ell(g, x + 10, ty - 2, 4, 2, '#c89040'); ell(g, x + 10, ty - 3, 3.4, 1.2, '#e8c070'); } // pie
            else if (k === 2) { for (let j = 0; j < 3; j++) circ(g, x + 8 + j * 2.2, ty - 1.8, 1.4, ['#c83a2a', '#e8a030', '#6aa83a'][j]); } // fruit
            else { ell(g, x + 10, ty - 2.4, 3.2, 2.6, '#6a3a1a'); circ(g, x + 10, ty - 4.8, 0.9, '#c8202a'); } // pudding
          }
        }
      }
      if (lv >= 2) { // staff table top
        rect(g, 126, h - 50, 142, 2.4, '#7a5232'); rect(g, 128, h - 47.6, 138, 7, lv >= 3 ? '#5a2a7a' : '#4a2e1e');
        if (lv >= 3) for (let i = 0; i < 6; i++) { circ(g, 136 + i * 24, h - 50.4, 2.2, '#e8c46a'); rect(g, 141 + i * 24, h - 55, 1.8, 4.6, '#d8b850'); }
      }
    },
    fx(g, lv, t, w, h) {
      if (lv < 1) return;
      // twinkling ceiling stars + drifting cloud
      for (let i = 0; i < 10; i++) { const x = (i * 97.3) % w, y = 6 + (i * 13.7) % 34; const a = 0.5 + 0.5 * Math.sin(t * 2 + i * 1.7); if (a > 0.7) star4(g, x, y, 1.6 * a, '#fff8e0'); }
      puff(g, (t * 6 + 60) % (w + 80) - 40, 20, 18, 'rgba(170,180,220,.5)', 0.25);
      // floating candles
      const n = [0, 7, 14, 22][lv];
      for (let i = 0; i < n; i++) {
        const x = 14 + (i * 211.7 % (w - 28)), y = 56 + (i * 37.3 % 30) + Math.sin(t * 1.1 + i) * 2.2;
        rect(g, x - 1, y, 2, 7, '#f4ecd6');
        glow(g, x, y - 2, 8, '#ffc070', 0.5); flame(g, x, y, 2.2, 4.4, t, i);
      }
      if (lv >= 3) { // sand trickles in the hourglasses
        for (const x of [24, 44, w - 44, w - 24]) { g.globalAlpha = 0.8; rect(g, x - 0.4, h - 46, 0.8, 14 + Math.sin(t * 7 + x) * 2, x < 50 ? '#e0606a' : '#f0e070'); }
        g.globalAlpha = 1;
      }
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      const seats = lv === 1 ? [40, 100, 160] : lv === 2 ? [40, 120, 230, 300, 350] : [36, 80, 130, 168, 226, 270, 316, 356];
      const poses = ['eat', 'sittalk', 'drink', 'eat', 'sittalk'];
      seats.forEach((x, i) => out.push(P(S_(i * 3 + 1), { x, back:true, beh:'fix', pose:poses[i % 5], face:i % 2 ? -1 : 1, prop:poses[i % 5] === 'drink' ? 'mug' : null, dy:-2 })));
      out.push(P(S_(40), { x:200, beh:'wander', xa:20, xb:w0('nagyterem') - 20, idle:['stand', 'talk', 'wave'] }));
      if (lv >= 2) out.push(P(LOOKS.nick, { x:120, beh:'float', xa:40, xb:350, y:-26, amp:6, speed:9 }));
      if (lv >= 3) {
        out.push(P(LOOKS.dumbledore, { x:196, back:true, beh:'fix', pose:'sittalk', face:1, dy:-34 }));
        out.push(P(LOOKS.mcgonagall, { x:168, back:true, beh:'fix', pose:'drink', prop:'mug', face:1, dy:-34 }));
        out.push(P(LOOKS.friar, { x:300, beh:'float', xa:200, xb:380, y:-40, amp:5, speed:7 }));
        out.push(P(S_(77, 'gr'), { x:300, beh:'wander', xa:20, xb:370, idle:['talk', 'stand'] }));
      }
      return out;
    },
  };
  function w0(id) { return ROOMS[id].w; }

  /* ----- Könyvtár: towering shelves, reading tables, flying books, the Restricted Section ----- */
  const BOOKC = ['#7a2a2a', '#2a4a7a', '#2a5a3a', '#6a4a2a', '#5a2a5a', '#8a6a2a', '#3a3a4a', '#9a3a22', '#2a6a6a'];
  function bookcase(g, x, y, w, h, R, fill, restricted) {
    rect(g, x - 3, y - 4, w + 6, h + 4, '#3a2416'); rect(g, x - 3, y - 4, w + 6, 2, '#5a3a22');
    rect(g, x, y, w, h, '#1e140c');
    const n = Math.floor(h / 17);
    for (let s = 0; s < n; s++) {
      const sy = y + (s + 1) * h / n;
      let bx = x + 1;
      while (bx < x + w - 2) {
        const bw = 2 + R() * 3.2, bh = 9 + R() * 5;
        if (R() < fill) {
          const c = restricted ? ['#3a1a1a', '#1a1a22', '#2a1a2a', '#3a2a1a'][Math.floor(R() * 4)] : BOOKC[Math.floor(R() * BOOKC.length)];
          if (R() < 0.08 && bw > 3) { g.save(); g.translate(bx, sy - 2); g.rotate(-0.35); rect(g, 0, -bh, bw, bh, c); g.restore(); bx += bw + 3; continue; }
          rect(g, bx, sy - 2 - bh, bw, bh, c); rect(g, bx, sy - 2 - bh + 2, bw, 0.6, 'rgba(255,220,150,.35)');
        } else if (fill < 0.3 && R() < 0.05) { g.save(); g.translate(bx, sy - 2); g.rotate(-1.4); rect(g, 0, -3, 10, 3, BOOKC[Math.floor(R() * 9)]); g.restore(); }
        bx += bw + 0.4;
      }
      rect(g, x, sy - 2, w, 2.4, '#4a2e1a'); rect(g, x, sy - 2, w, 0.7, '#6a4a2a');
    }
    rect(g, x - 3, y + h - 2, w + 6, 3, '#2a1a0e');
  }
  DEF.konyvtar = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      stoneShell(g, w, h, R, { wall:lit ? '#5a4c40' : '#3e3a36', floor:'wood', floorC:lit ? '#6a4a2e' : '#3e3226' });
      plankWall(g, 0, h - 52, w, 40, R, lit ? '#4a2e1c' : '#33261c', true);
      beams(g, w, R, lit ? '#4a301c' : '#2e241a', 6);
      // big arched window in the middle
      window_(g, 180, 22, 34, 78, { dark:!lit });
      const fill = [0.12, 0.55, 0.9, 0.96][lv];
      const cases = [[12, 50], [70, 50], [128, 44], [222, 44], [274, 50], [332, 50]];
      cases.forEach(([x, cw], i) => { if (lv === 1 && (i === 1 || i === 4)) return; bookcase(g, x, 22, cw, 118, R, lv === 1 ? fill * (i % 2 ? 0.8 : 1) : fill, lv >= 3 && i >= 4); });
      if (lv >= 3) { // Restricted Section gate with chain
        g.strokeStyle = '#2a2a2e'; g.lineWidth = 1.6;
        for (let x = 272; x <= 384; x += 8) { g.beginPath(); g.moveTo(x, 14); g.lineTo(x, h - 12); g.stroke(); poly(g, [x - 2, 14, x, 9, x + 2, 14], '#2a2a2e'); }
        line(g, 270, 30, 386, 30, '#2a2a2e', 2); line(g, 270, h - 34, 386, h - 34, '#2a2a2e', 2);
        g.strokeStyle = '#8a8a90'; g.lineWidth = 1.2;
        for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(300 + i * 5, 84 + Math.sin(i) * 1.5, 2.6, 1.6, 0.3, 0, TAU); g.stroke(); }
        rect(g, 318, 80, 9, 9, '#8a7a3a'); circ(g, 322.5, 86, 1.2, '#2a2a2a');
        rect(g, 300, 60, 46, 10, '#2a1a10'); g.fillStyle = '#d8c690'; g.font = 'bold 5.6px Georgia, serif'; g.textAlign = 'center'; g.fillText('Zárolt részleg', 323, 67);
      }
      if (lv >= 2) { // library ladder
        g.save(); g.translate(76, h - 12); g.rotate(-0.16); rect(g, 0, -112, 2.4, 112, '#7a5a32'); rect(g, 14, -112, 2.4, 112, '#7a5a32');
        for (let y = -8; y > -110; y -= 12) rect(g, 0, y, 16, 1.8, '#8a6a3a'); g.restore();
      }
      if (lv >= 3) { // globe
        rect(g, 248, h - 24, 2, 12, '#5a3a22'); circ(g, 249, h - 32, 8, '#3a6a8a'); g.fillStyle = '#5a8a4a'; g.beginPath(); g.ellipse(247, h - 34, 4, 2.6, 0.5, 0, TAU); g.fill();
        g.strokeStyle = '#c9a54a'; g.lineWidth = 1; g.beginPath(); g.arc(249, h - 32, 9.5, -2.4, 0.8); g.stroke();
      }
      if (lit) { lightPool(g, 197, 60, 120, 'rgba(140,170,255,.3)', 0.4); if (lv >= 2) { lightPool(g, 110, h - 30, 80, 'rgba(255,200,120,.5)', 0.6); lightPool(g, 300, h - 30, 80, 'rgba(255,200,120,.5)', 0.6); } }
      roomShade(g, w, h, 0.45);
      if (!lit) { for (let i = 0; i < 9; i++) { g.save(); g.translate(30 + R() * 330, h - 12); g.rotate((R() - 0.5) * 0.6); rect(g, -5, -3, 10, 3, BOOKC[i % 9]); g.restore(); } dusty(g, w, h, R); }
    },
    front(g, lv, w, h) {
      if (lv < 1) return;
      const tables = lv === 1 ? [[60, 160]] : [[60, 160], [250, 350]];
      for (const [x0, x1] of tables) {
        const ty = h - FYB - 12;
        rect(g, x0, ty, x1 - x0, 3, '#6a4426'); rect(g, x0, ty, x1 - x0, 0.9, '#8a6038');
        rect(g, x0 + 4, ty + 3, 3, h - ty - 6, '#4a2e1a'); rect(g, x1 - 7, ty + 3, 3, h - ty - 6, '#4a2e1a');
        // lamp, books, parchment
        const lx = (x0 + x1) / 2;
        rect(g, lx - 0.6, ty - 9, 1.2, 9, '#c9a54a'); poly(g, [lx - 4, ty - 9, lx + 4, ty - 9, lx + 2.4, ty - 13, lx - 2.4, ty - 13], lv >= 2 ? '#2a7a4a' : '#3a5a3a');
        rect(g, x0 + 10, ty - 4, 9, 4, '#7a2a2a'); rect(g, x0 + 11, ty - 7, 8, 3, '#2a4a7a');
        poly(g, [x1 - 30, ty - 0.4, x1 - 18, ty - 0.4, x1 - 19, ty - 2, x1 - 29, ty - 2], '#f0e6cc');
      }
    },
    fx(g, lv, t, w, h) {
      if (lv < 1) return;
      for (const lx of (lv === 1 ? [110] : [110, 300])) glow(g, lx, h - FYB - 22, 16, '#ffd890', 0.55 + 0.08 * Math.sin(t * 7 + lx));
      // books flying back to the shelves
      const n = lv >= 3 ? 3 : lv === 2 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const per = 4.2 + i * 0.9, u = ((t + i * 1.7) % per) / per;
        if (u > 0.82) continue;
        const v = u / 0.82;
        const sx = [100, 290, 140][i], sy = h - FYB - 18, ex = [36, 360, 230][i], ey = [56, 74, 40][i];
        const x = lerp(sx, ex, v), y = lerp(sy, ey, v) - Math.sin(v * Math.PI) * 30;
        const f = Math.sin(t * 22 + i) * 0.9;
        g.save(); g.translate(x, y); g.rotate((ex > sx ? 1 : -1) * 0.2);
        const c = BOOKC[i * 3 % 9];
        poly(g, [0, 0, -5, -2 - f * 3, -5, 1 - f * 3, 0, 3], c); poly(g, [0, 0, 5, -2 - f * 3, 5, 1 - f * 3, 0, 3], shade(c, 0.2));
        rect(g, -0.6, -0.2, 1.2, 3.4, '#f0e6cc'); g.restore();
        if (v > 0.9) glow(g, ex, ey, 6, '#fff0c0', (v - 0.9) * 8);
      }
      if (lv >= 3) { // a chained book rattles in the Restricted Section
        const k = Math.sin(t * 17) * (Math.sin(t * 0.9) > 0.4 ? 1.2 : 0.1);
        g.save(); g.translate(352 + k, 98); g.rotate(k * 0.05); rect(g, -4, -7, 8, 9, '#3a1a1a'); circ(g, 0, -3, 1.4, '#e8c46a'); g.restore();
        glow(g, 352, 96, 10, '#ff6a4a', 0.25 + 0.15 * Math.sin(t * 3));
      }
      // dust motes in the moonlight
      for (let i = 0; i < 12; i++) { const x = 180 + ((i * 7.3 + t * 3 * (1 + i % 3)) % 40), y = 30 + ((i * 23.1 + t * 2) % 90); g.globalAlpha = 0.25 + 0.25 * Math.sin(t + i); rect(g, x, y, 0.9, 0.9, '#e8e0c8'); }
      g.globalAlpha = 1;
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      out.push(P(S_(11, 'ho'), { x:92, back:true, beh:'fix', pose:'sitread', face:1, prop:'openbook' }));
      out.push(P(S_(12), { x:40, beh:'route', rnd:true, route:[[30, 'reach', 2, 4, -1], [140, 'read', 3, 6, 1, 'book'], [250, 'reach', 2, 4, 1], [330, 'stand', 1, 3, -1]] }));
      if (lv >= 2) {
        out.push(P(S_(13), { x:128, back:true, beh:'fix', pose:'write', face:-1, prop:'quill' }));
        out.push(P(S_(14, 'hu'), { x:290, back:true, beh:'fix', pose:'sitread', face:1, prop:'openbook' }));
        out.push(P(S_(15), { x:84, beh:'fix', pose:'reach', face:1, dy:-62 })); // up on the ladder
      }
      if (lv >= 3) {
        out.push(P(LOOKS.pince, { x:200, beh:'route', rnd:true, speed:14, route:[[60, 'stand', 2, 4, 1], [200, 'point', 1.5, 3, -1], [330, 'stand', 2, 4, 1], [250, 'stand', 2, 3, -1]] }));
        out.push(P(S_(16, 'ma'), { x:320, back:true, beh:'fix', pose:'sittalk', face:-1 }));
      }
      return out;
    },
  };

  /* ----- Bájitaltan-pince: dungeon vaults, bubbling cauldrons, coloured fumes ----- */
  const CAUL = { 1:[[140, '#5ad86a']], 2:[[70, '#5ad86a'], [180, '#b86ae8'], [290, '#ff8a5a']], 3:[[60, '#5ad86a'], [160, '#b86ae8'], [258, '#ff8a5a'], [330, '#ffd24a', 0.7]] };
  DEF.bajitaltan = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      stoneShell(g, w, h, R, { wall:lit ? '#3e4a44' : '#2e3432', floorC:lit ? '#3a3e3c' : '#2a2c2c', moss:true, bh:11, bw:22 });
      // vaulted ribs
      for (let i = 0; i <= 4; i++) { const x = i * w / 4; rect(g, x - 6, 0, 12, h - 12, lit ? '#4a564e' : '#343a38'); rect(g, x - 6, 0, 2, h - 12, 'rgba(255,255,255,.06)'); }
      for (let i = 0; i < 4; i++) { g.strokeStyle = lit ? '#4e5a52' : '#363c3a'; g.lineWidth = 7; g.beginPath(); g.arc((i + 0.5) * w / 4, 36, w / 8, Math.PI, 0); g.stroke(); }
      // shelves of jars
      const jarC = ['#6a8a3a', '#8a3a5a', '#3a6a8a', '#a8883a', '#5a3a2a', '#7a7a5a'];
      const shelf = (x, y, n, fill) => {
        rect(g, x, y, n * 9, 2.2, '#4a3420');
        for (let i = 0; i < n; i++) if (R() < fill) { const jh = 6 + R() * 5, c = jarC[Math.floor(R() * 6)]; rect(g, x + i * 9 + 1.5, y - jh, 6, jh, c); rect(g, x + i * 9 + 1.5, y - jh, 6, 1.4, 'rgba(255,255,255,.25)'); rect(g, x + i * 9 + 2, y - jh - 1.6, 5, 1.6, '#3a2a1a'); if (R() < 0.4) circ(g, x + i * 9 + 4.5, y - jh / 2, 1.4, 'rgba(230,220,190,.6)'); }
      };
      const f = [0.15, 0.5, 0.85, 1][lv];
      shelf(14, 50, 7, f); shelf(14, 74, 7, f); shelf(w - 80, 50, 7, f); shelf(w - 80, 74, 7, f);
      if (lv >= 2) { // blackboard with today's recipe + store cupboard
        rect(g, 128, 34, 86, 50, '#4a3420'); rect(g, 131, 37, 80, 44, '#1e2a24');
        g.strokeStyle = 'rgba(230,230,220,.7)'; g.lineWidth = 0.6;
        for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(136, 44 + i * 6); for (let x = 136; x < 200 - (i % 3) * 14; x += 4) g.lineTo(x, 44 + i * 6 + (R() - 0.5) * 1.6); g.stroke(); }
        rect(g, w - 30, h - 62, 24, 50, '#3a2a1a'); rect(g, w - 28, h - 60, 9, 46, '#4a3420'); rect(g, w - 17, h - 60, 9, 46, '#4a3420'); circ(g, w - 19, h - 38, 1, '#c9a54a');
      }
      for (const x of [34, w - 34]) torchBracket(g, x, 26);
      if (lv >= 1) for (let i = 0; i < (lv >= 2 ? 7 : 3); i++) { // drying herbs and a chain from the vault
        const x = 70 + i * 40 + R() * 10, L = 8 + R() * 10; line(g, x, 0, x, L, '#2a2420', 0.7);
        for (let k = -2; k <= 2; k++) line(g, x, L, x + k * 1.6, L + 9 + Math.abs(k) * -1, ['#5a7a3a', '#7a6a3a', '#4a6a4a'][i % 3], 1.1);
      }
      if (lv >= 2) { for (let i = 0; i < 9; i++) { g.strokeStyle = '#4a4a50'; g.lineWidth = 0.9; g.beginPath(); g.ellipse(w - 120, 2 + i * 4, 1.4, 2.2, 0, 0, TAU); g.stroke(); } ell(g, w - 120, 42, 6, 2, '#4a4a50'); }
      if (lit) { lightPool(g, 34, 24, 70, 'rgba(255,170,90,.5)', 0.5); lightPool(g, w - 34, 24, 70, 'rgba(255,170,90,.5)', 0.5); }
      if (lv >= 1) for (const [x, c] of CAUL[lv]) lightPool(g, x, h - 24, 60, c, 0.18);
      roomShade(g, w, h, 0.55);
      if (!lit) { // overturned cauldron, broken jars
        ell(g, 120, h - 16, 14, 9, '#1e1e20'); ell(g, 108, h - 16, 4, 8, '#2a2a2c');
        for (let i = 0; i < 6; i++) rect(g, 200 + R() * 60, h - 13 - R() * 2, 2 + R() * 3, 1.4, 'rgba(120,150,120,.5)');
        dusty(g, w, h, R, 0.66);
      }
    },
    front(g, lv, w, h) {
      if (lv < 1) return;
      for (const [x, , sc] of CAUL[lv]) {
        const s = sc || 1, y = h - 7;
        rect(g, x - 2, y - 2, 4, 3, '#2a2420'); // fire grate
        g.fillStyle = '#1a1a1e'; g.beginPath(); g.ellipse(x, y - 13 * s, 15 * s, 12 * s, 0, 0, Math.PI); g.lineTo(x - 15 * s, y - 13 * s); g.fill();
        ell(g, x, y - 13 * s, 15 * s, 3.2 * s, '#2a2a30');
        g.fillStyle = 'rgba(255,255,255,.09)'; g.beginPath(); g.ellipse(x - 6 * s, y - 8 * s, 4 * s, 6 * s, 0.3, 0, TAU); g.fill();
        for (const dx of [-10, 10]) line(g, x + dx * s, y - 4 * s, x + dx * 1.2 * s, y, '#1a1a1e', 1.6);
      }
      if (lv >= 3) { rect(g, 312, h - 40, 40, 3, '#5a3a22'); rect(g, 314, h - 37, 3, 30, '#4a2e1a'); rect(g, 347, h - 37, 3, 30, '#4a2e1a'); }
    },
    fx(g, lv, t, w, h) {
      // torches
      if (lv >= 1) for (const x of [34, w - 34]) { glow(g, x, 20, 18, '#ff9a40', 0.5 + 0.08 * Math.sin(t * 9 + x)); flame(g, x, 26, 5, 9, t, x); }
      if (lv === 0) { // a rat scurries along the floor, water drips
        const u = (t * 0.12) % 1, x = u < 0.5 ? lerp(20, w - 20, u * 2) : lerp(w - 20, 20, (u - 0.5) * 2), d = u < 0.5 ? 1 : -1;
        if (Math.sin(t * 0.7) > -0.2) { ell(g, x, h - 7, 4, 2, '#3a3230'); circ(g, x + d * 4, h - 8, 1.6, '#3a3230'); line(g, x - d * 4, h - 7, x - d * 9, h - 6 + Math.sin(t * 9), '#4a3a38', 0.6); }
        const dy = (t * 40) % 80; if (dy < 70) circ(g, 200, 12 + dy, 0.9, 'rgba(160,200,220,.6)');
      }
    },
    fxf(g, lv, t, w, h) {
      if (lv < 1) return;
      CAUL[lv].forEach(([x, c, sc], i) => {
        const s = sc || 1, y = h - 7;
        flame(g, x - 4, y - 1, 4, 6, t, i); flame(g, x + 3, y - 1, 4, 7, t, i + 2); glow(g, x, y - 2, 12, '#ff8a30', 0.4);
        ell(g, x, y - 13.4 * s, 13 * s, 2.4 * s, c);
        glow(g, x, y - 15 * s, 18 * s, c, 0.35 + 0.1 * Math.sin(t * 3 + i));
        for (let b = 0; b < 4; b++) { // bubbles
          const u = ((t * 1.3 + b * 0.27 + i * 0.13) % 1), bx = x + Math.sin(b * 2.1 + i) * 8 * s, r = (1 + b % 2) * (u < 0.85 ? u : (1 - u) * 6) * s;
          g.strokeStyle = shade(c, 0.4); g.lineWidth = 0.6; g.beginPath(); g.arc(bx, y - 14 * s - u * 1.5, Math.max(0.2, r * 1.4), Math.PI, 0); g.stroke();
        }
        for (let p = 0; p < 5; p++) { // coloured fumes
          const u = ((t * 0.32 + p / 5 + i * 0.21) % 1);
          puff(g, x + Math.sin(u * 6 + p + t) * 5 * s, y - 16 * s - u * 70, (5 + u * 14) * s, c, (1 - u) * (lv >= 3 ? 0.5 : 0.35));
        }
        if (sc) for (let p = 0; p < 3; p++) { const u = (t * 0.7 + p / 3) % 1; star4(g, x + Math.sin(p * 2 + t) * 6, y - 16 - u * 30, 1.8 * (1 - u), '#fff3b0'); }
      });
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      CAUL[lv].forEach(([x, , sc], i) => { if (!sc) out.push(P(S_(20 + i, i === 1 ? 'ma' : null), { x:x - 20, back:true, beh:'fix', pose:'stir', face:1, prop:'ladle', dy:-1 })); });
      if (lv >= 2) out.push(P(LOOKS.snape, { x:200, beh:'route', rnd:true, speed:12, route:[[110, 'stand', 2, 4, 1], [215, 'point', 1.5, 3, 1], [320, 'stand', 2, 3, -1], [40, 'talk', 2, 3, 1]] }));
      if (lv >= 3) out.push(P(S_(26, 'hu'), { x:316, back:true, beh:'fix', pose:'stir', face:1, prop:'ladle', dy:-1 }));
      return out;
    },
  };

  /* ----- Gyengélkedő: white beds, screens, Madam Pomfrey ----- */
  const BEDS = { 0:[40, 150], 1:[30, 92], 2:[20, 78, 136, 194], 3:[20, 78, 136, 194] };
  const PATIENTS = { 1:[0], 2:[0, 2], 3:[0, 1, 3] };
  function bedFrame(g, x, y, made, R) {
    line(g, x, y - 22, x, y, '#5a5a62', 1.6); line(g, x + 44, y - 16, x + 44, y, '#5a5a62', 1.6);
    g.strokeStyle = '#6a6a72'; g.lineWidth = 1; g.beginPath(); g.arc(x, y - 22, 3, Math.PI, 0); g.stroke();
    rect(g, x, y - 10, 44, 2, '#4a4a52');
    if (made) {
      rect(g, x + 1, y - 14, 42, 4.6, '#eeeae2'); ell(g, x + 7, y - 15.5, 6, 2.6, '#ffffff');
      rect(g, x + 14, y - 14.2, 29, 6, made === 2 ? '#c8d4e8' : '#dcd8d0'); rect(g, x + 14, y - 14.2, 29, 1, 'rgba(255,255,255,.6)');
    }
  }
  DEF.gyengelkedo = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      masonry(g, 0, 0, w, h, R, lit ? '#d8d0c0' : '#7a766e', { bh:12, bw:26, v:0.04, mortar:'rgba(120,100,80,.25)' });
      for (let i = 0; i < 4; i++) { const x = 8 + i * 80; rect(g, x, 0, 10, h - 12, lit ? '#b8ac98' : '#6a665e'); rect(g, x, 0, 2, h - 12, 'rgba(255,255,255,.15)'); }
      for (let i = 0; i < 3; i++) {
        window_(g, 38 + i * 80, 22, 22, 64, { dark:!lit, frame:'#6a6058' });
        if (lv >= 2) { const x = 38 + i * 80; rect(g, x - 6, 16, 34, 3, '#8a6a4a'); poly(g, [x - 5, 19, x + 4, 19, x + 1, 74, x - 6, 80], '#c8d4e0'); poly(g, [x + 27, 19, x + 18, 19, x + 21, 74, x + 28, 80], '#c8d4e0'); }
      }
      if (lv >= 1) for (const x of [78, 158]) { line(g, x, 0, x, 18, '#3a3438', 0.8); g.strokeStyle = '#3a3438'; g.lineWidth = 1.4; g.beginPath(); g.ellipse(x, 20, 10, 2.4, 0, 0, TAU); g.stroke(); for (const dx of [-8, 0, 8]) rect(g, x + dx - 0.8, 15, 1.6, 4, '#f4ecd6'); }
      flagstones(g, 0, h - 12, w, 12, R, lit ? '#a89e90' : '#5a5650');
      if (lv >= 2) { // potion cabinet
        rect(g, w - 34, h - 74, 28, 62, '#6a4a2e'); rect(g, w - 32, h - 72, 24, 56, '#2a2420');
        for (let s = 0; s < 4; s++) { rect(g, w - 32, h - 58 + s * 13, 24, 1.6, '#6a4a2e'); for (let i = 0; i < 4; i++) rect(g, w - 30 + i * 5.6, h - 66 + s * 13, 3.4, 7, ['#8a3ad8', '#3ad88a', '#d83a5a', '#3a8ad8', '#d8b83a'][(s + i) % 5]); }
        rect(g, w - 32, h - 72, 24, 56, 'rgba(200,230,255,.12)');
      }
      for (const x of BEDS[lv]) bedFrame(g, x, h - 6, lv >= 1 ? (lv >= 3 ? 2 : 1) : 0, R);
      if (lv >= 2) { // folding screens
        for (const x of [64, 180]) { for (let p = 0; p < 3; p++) { rect(g, x + p * 5, h - 40, 4.6, 32, p % 2 ? '#e8e4dc' : '#d8d4cc'); } rect(g, x, h - 41, 15, 1.4, '#8a8078'); }
      }
      if (lv >= 3) { // flowers, sweets, cards on bedside tables
        for (const x of [70, 128, 186]) {
          rect(g, x - 4, h - 24, 9, 18, '#7a5a3a'); rect(g, x - 5, h - 25, 11, 2, '#8a6a4a');
          rect(g, x - 2, h - 31, 3, 6, '#9ac8e8'); for (let i = 0; i < 4; i++) circ(g, x - 2 + i * 1.4, h - 33 - (i % 2) * 2, 1.4, ['#e8586a', '#f0c040', '#e870c0', '#f4f0e8'][i]);
          rect(g, x + 2, h - 28, 3.6, 3, '#7a3aa8');
        }
      }
      if (lit) { lightPool(g, w / 2, 40, 150, 'rgba(255,240,210,.35)', 0.25 + lv * 0.12); }
      roomShade(g, w, h, 0.35);
      if (!lit) dusty(g, w, h, R, 0.5);
    },
    fx(g, lv, t, w, h) {
      if (lv < 1) return;
      for (const x of [78, 158]) for (const dx of [-8, 0, 8]) { glow(g, x + dx, 13, 7, '#ffc070', 0.45); flame(g, x + dx, 15, 2, 4, t, x + dx); }
      (PATIENTS[lv] || []).forEach((bi, i) => {
        const x = BEDS[lv][bi], y = h - 6, br = Math.sin(t * 1.6 + i * 2) * 0.5;
        const sk = SKINS[(i * 2 + 1) % SKINS.length];
        circ(g, x + 8, y - 18.4, 3.8, sk);
        g.fillStyle = HAIRS[(i * 3) % 7]; g.beginPath(); g.arc(x + 7.4, y - 18.6, 4, Math.PI * 0.6, Math.PI * 1.6); g.fill();
        if (((t * 0.3 + i) % 4) > 0.15) { circ(g, x + 10, y - 19.4, 0.5, '#1a1a1a'); }
        g.fillStyle = lv >= 3 ? '#c8d4e8' : '#dcd8d0';
        g.beginPath(); g.moveTo(x + 11, y - 14); g.quadraticCurveTo(x + 18, y - 19 - br, x + 26, y - 17 - br); g.quadraticCurveTo(x + 36, y - 16, x + 43, y - 16.5); g.lineTo(x + 43, y - 9); g.lineTo(x + 11, y - 9); g.fill();
        if (lv >= 3 && i === 1) { // Skele-Gro steam
          for (let p = 0; p < 3; p++) { const u = (t * 0.4 + p / 3) % 1; puff(g, x + 30, y - 24 - u * 30, 3 + u * 6, '#d8f0e0', (1 - u) * 0.4); }
        }
      });
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      const b = BEDS[lv];
      const route = [[b[0] + 26, 'tend', 2.5, 4, -1, 'potion'], [b[1] + 26, 'tend', 2, 4, -1, 'potion'], [w0('gyengelkedo') - 46, 'reach', 1.5, 2.5, 1]];
      if (lv >= 2) route.push([b[3] + 26, 'tend', 2, 4, -1, 'potion']);
      out.push(P(LOOKS.pomfrey, { x:b[0] + 30, beh:'route', route, speed:16 }));
      if (lv >= 3) out.push(P(S_(31, 'gr'), { x:100, beh:'fix', pose:'talk', face:-1 }));
      return out;
    },
  };

  /* ----- Bagolyház: perches, straw, owls coming and going through the open windows ----- */
  // perched owls per level: [x, y (feet, local), kind]
  const OWLS_BH = [[24, 52, 'brown'], [62, 52, 'barn'], [110, 52, 'tawny'], [140, 52, 'grey'], [40, 86, 'brown'], [86, 86, 'snowy'], [128, 86, 'barn'],
    [18, 118, 'tawny'], [150, 118, 'brown'], [96, 52, 'tiny'], [52, 86, 'grey'], [104, 86, 'brown']];
  const OWLN_BH = [0, 3, 7, 12];
  DEF.bagolyhaz = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      masonry(g, 0, 0, w, h, R, lit ? '#6a625a' : '#45403c', { bh:9, bw:16 });
      // open arched windows to the sky
      for (const x of [30, 106]) {
        g.save(); archPath(g, x, 14, 30, 46); g.clip();
        g.fillStyle = lin(g, 0, 14, 0, 60, ['#101a40', '#26386c']); g.fillRect(x, 14, 30, 46);
        for (let i = 0; i < 14; i++) rect(g, x + R() * 30, 14 + R() * 46, 0.8, 0.8, '#fff');
        g.restore(); archPath(g, x, 14, 30, 46); g.strokeStyle = '#2e2a28'; g.lineWidth = 2.5; g.stroke();
      }
      // perch beams
      const beam = y => { rect(g, 2, y, w - 4, 4, lit ? '#6a4a2a' : '#4a3a2a'); rect(g, 2, y, w - 4, 1, 'rgba(255,230,180,.2)'); for (let x = 14; x < w; x += 46) rect(g, x, y + 4, 3, 6, '#4a3220'); };
      beam(52); beam(86); if (lv === 0) { g.save(); g.translate(20, 118); g.rotate(0.2); rect(g, 0, 0, 60, 4, '#4a3a2a'); g.restore(); } else beam(118);
      // straw floor, droppings, mouse bones
      rect(g, 0, h - 12, w, 12, lit ? '#8a7a4a' : '#4a4436');
      g.strokeStyle = lit ? '#c8b060' : '#6a6450'; g.lineWidth = 0.6;
      for (let i = 0; i < 90; i++) { const x = R() * w, y = h - 12 + R() * 11; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 8, y - R() * 3); g.stroke(); }
      for (let i = 0; i < 30; i++) circ(g, R() * w, h - 1 - R() * 10, 0.6, 'rgba(235,235,225,.7)');
      for (let i = 0; i < 4; i++) { const x = 10 + R() * (w - 20); line(g, x, h - 4, x + 4, h - 5, '#e8e0d0', 0.7); circ(g, x - 1, h - 4, 0.9, '#e8e0d0'); }
      for (let i = 0; i < 12; i++) { g.save(); g.translate(R() * w, h - 2 - R() * 8); g.rotate(R() * 3); ell(g, 0, 0, 2.4, 0.7, 'rgba(230,220,200,.6)'); g.restore(); }
      if (lv >= 2) { rect(g, w - 30, h - 30, 20, 18, '#5a3a22'); rect(g, w - 30, h - 30, 20, 2, '#7a5a32'); for (let i = 0; i < 4; i++) rect(g, w - 28 + i * 4.6, h - 36, 3.6, 6, '#f0e6cc'); } // letter desk
      if (lit) lightPool(g, w / 2, 40, 90, 'rgba(160,180,255,.35)', 0.4);
      roomShade(g, w, h, 0.4);
      if (!lit) dusty(g, w, h, R, 0.5);
    },
    fx(g, lv, t, w, h, sim) {
      for (let i = 0; i < OWLN_BH[lv]; i++) {
        const [x, y, k] = OWLS_BH[i];
        if (lv >= 2 && i === 2 && ((t % 14) / 14) > 0.18) continue; // this one is out flying
        drawOwl(g, x, y, k, t, i * 0.7, sim.S, 0);
      }
      if (lv >= 2) { // an owl flies out through the window, loops around the tower and comes back to its perch
        const u = (t % 14) / 14;
        if (u > 0.18) {
          const v = (u - 0.18) / 0.82, ang = v * TAU;
          let x, y, dir;
          if (v < 0.1) { const k = v / 0.1; x = lerp(110, 120, k); y = lerp(48, 34, k); dir = 1; }
          else if (v > 0.9) { const k = (v - 0.9) / 0.1; x = lerp(120, 110, k); y = lerp(34, 48, k); dir = -1; }
          else { x = 84 + Math.cos(ang - Math.PI / 2) * 150; y = -30 + Math.sin(ang * 2) * 40; dir = Math.cos(ang) > 0 ? -1 : 1; dir = -Math.sign(Math.sin(ang - Math.PI / 2)) || 1; }
          drawFlyingOwl(g, x, y, 'tawny', t * 14, dir, sim.S, v > 0.5);
        }
      }
      if (lv >= 3) { // Pigwidgeon zooms about excitedly + Hedwig-like snowy owl flight
        const x = 84 + Math.sin(t * 1.7) * 60, y = 30 + Math.sin(t * 3.1) * 14;
        drawFlyingOwl(g, x, y, 'tiny', t * 30, Math.cos(t * 1.7) > 0 ? 1 : -1, sim.S, false);
        for (let i = 0; i < 3; i++) { const u = (t * 0.25 + i / 3) % 1; g.save(); g.translate(20 + i * 50 + Math.sin(t + i) * 8, 30 + u * 90); g.rotate(Math.sin(t * 2 + i)); ell(g, 0, 0, 2.2, 0.7, 'rgba(240,235,220,.7)'); g.restore(); }
      }
    },
    actors(lv) {
      const out = [];
      if (lv >= 1) out.push(P(S_(41), { x:60, beh:'route', route:[[60, 'reach', 3, 5, 1, 'letter'], [124, 'stand', 2, 3, 1], [36, 'stand', 2, 3, -1]] }));
      if (lv >= 3) out.push(P(S_(42, 'gr'), { x:130, beh:'fix', pose:'write', face:1, prop:'quill', back:true }));
      return out;
    },
  };

  /* ----- Csillagvizsgáló torony: rooftop telescope, orrery, star charts ----- */
  function telescope(g, x, y, s, brass) { // (x, y) = top of the tripod; legs are 26 * s long
    line(g, x, y, x - 12 * s, y + 26 * s, '#3a2a1a', 1.4 * s); line(g, x, y, x + 12 * s, y + 26 * s, '#3a2a1a', 1.4 * s); line(g, x, y, x + 2 * s, y + 26 * s, '#3a2a1a', 1.4 * s);
    g.save(); g.translate(x, y); g.rotate(-0.55);
    rect(g, -12 * s, -2.4 * s, 34 * s, 4.8 * s, brass ? '#b8902a' : '#5a5a62'); rect(g, 18 * s, -3.2 * s, 6 * s, 6.4 * s, brass ? '#d8b04a' : '#6a6a72');
    rect(g, -12 * s, -2.4 * s, 34 * s, 1.2 * s, 'rgba(255,255,255,.3)'); rect(g, -15 * s, -1.4 * s, 3 * s, 2.8 * s, '#2a2a2a');
    g.restore();
  }
  function starChart(g, x, y, w, h, R, glowy) {
    rect(g, x - 2, y - 2, w + 4, h + 4, '#5a3a22'); rect(g, x, y, w, h, '#1a2450');
    const pts = []; for (let i = 0; i < 9; i++) pts.push([x + 4 + R() * (w - 8), y + 4 + R() * (h - 8)]);
    g.strokeStyle = glowy ? 'rgba(190,210,255,.8)' : 'rgba(170,180,220,.55)'; g.lineWidth = 0.5;
    g.beginPath(); pts.slice(0, 5).forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
    for (const p of pts) circ(g, p[0], p[1], 0.9, '#fff4c0');
    g.strokeStyle = 'rgba(200,180,120,.5)'; g.beginPath(); g.arc(x + w / 2, y + h / 2, Math.min(w, h) * 0.42, 0, TAU); g.stroke();
  }
  DEF.csillagvizsgalo = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      masonry(g, 0, 0, w, h, R, lit ? '#4e4a5a' : '#3a3842', { bh:10, bw:18 });
      flagstones(g, 0, h - 12, w, 12, R, lit ? '#4a4652' : '#34323a');
      window_(g, 86, 18, 28, 60, { dark:!lit });
      if (lv >= 1) starChart(g, 14, 24, 52, 40, R, lv >= 3);
      if (lv >= 2) starChart(g, w - 66, 24, 52, 40, R, lv >= 3);
      if (lv >= 1) { rect(g, 20, h - 34, 50, 3, '#5a3a22'); rect(g, 22, h - 31, 3, 19, '#4a2e1a'); rect(g, 65, h - 31, 3, 19, '#4a2e1a'); for (let i = 0; i < 3; i++) poly(g, [26 + i * 13, h - 34, 36 + i * 13, h - 34, 35 + i * 13, h - 36, 27 + i * 13, h - 36], '#e8dcb8'); }
      if (lv >= 3) { telescope(g, w - 40, h - 12 - 15.6, 0.6, true); }
      if (lit) lightPool(g, 100, 50, 100, 'rgba(150,170,255,.3)', 0.35 + lv * 0.08);
      // the roof platform above: battlements (local y < 0)
      masonry(g, -4, -12, w + 8, 12, R, '#5a5664', { bh:6, bw:14 });
      for (let x = -4; x < w + 4; x += 22) { masonry(g, x, -28, 12, 16, R, '#5e5a68', { bh:8, bw:12 }); rect(g, x, -28, 12, 1.4, 'rgba(255,255,255,.12)'); }
      if (lv >= 1) telescope(g, 70, -12 - 26 * (lv >= 3 ? 1.25 : 1), lv >= 3 ? 1.25 : 1, lv >= 2);
      if (lv >= 3) telescope(g, 150, -12 - 18.2, 0.7, true);
      if (lv === 0) { line(g, 70, -14, 82, -30, '#3a2a1a', 1.4); line(g, 82, -30, 94, -14, '#3a2a1a', 1.4); rect(g, 60, -18, 22, 4, '#4a4a52'); }
      roomShade(g, w, h, 0.4);
      if (!lit) { g.save(); g.translate(30, h - 14); g.rotate(0.3); line(g, 0, 0, 14, -20, '#3a2a1a', 1.4); g.restore(); dusty(g, w, h, R, 0.55); }
    },
    fx(g, lv, t, w, h) {
      if (lv >= 2) { // orrery: brass sun with planets on rings
        const cx = 140, cy = h - 50;
        rect(g, cx - 1, cy, 2, 38, '#8a6a2a'); rect(g, cx - 8, h - 14, 16, 3, '#6a4a22');
        glow(g, cx, cy, 10, '#ffd070', 0.6); circ(g, cx, cy, 3.2, '#ffd24a');
        g.strokeStyle = 'rgba(200,170,90,.6)'; g.lineWidth = 0.5;
        [[9, 1.1, '#9ab8e8', 1.2], [15, 0.6, '#e88a5a', 1.6], [21, 0.35, '#d8c08a', 2.2], [26, 0.22, '#8ac8a8', 1.4]].forEach(([r, sp, c, pr]) => {
          g.beginPath(); g.ellipse(cx, cy, r, r * 0.35, 0, 0, TAU); g.stroke();
          const a = t * sp; circ(g, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.35, pr, c);
        });
      }
      if (lv >= 3) { // the star charts twinkle; shooting stars over the tower
        for (let i = 0; i < 5; i++) { const a = 0.5 + 0.5 * Math.sin(t * 3 + i * 2); star4(g, 18 + (i * 37 % 48), 28 + (i * 19 % 34), 1.8 * a, '#fff8d0'); }
        const u = (t % 6) / 6; if (u < 0.25) { const v = u / 0.25, x = 260 - v * 180, y = -150 + v * 60; g.globalAlpha = 1 - v; line(g, x, y, x + 22, y - 7, '#fff8e0', 1.2); glow(g, x, y, 6, '#ffffff', 0.8); g.globalAlpha = 1; }
      }
    },
    actors(lv) {
      const out = [];
      if (lv >= 1) out.push(P(S_(51, 'ho'), { x:54, beh:'fix', pose:'look', face:1, fy:-12 }));
      if (lv >= 2) {
        out.push(P(LOOKS.sinistra, { x:110, beh:'route', rnd:true, speed:12, route:[[110, 'point', 2, 4, 1], [60, 'talk', 2, 4, -1], [160, 'stand', 2, 3, 1]] }));
        out.push(P(S_(52), { x:46, back:true, beh:'fix', pose:'write', face:1, prop:'quill' }));
      }
      if (lv >= 3) {
        out.push(P(S_(53, 'hu'), { x:138, beh:'fix', pose:'look', face:1, fy:-12 }));
        out.push(P(S_(54, 'ma'), { x:180, beh:'route', route:[[180, 'stand', 2, 4, -1], [10, 'point', 2, 3, -1]], fy:-12 }));
        out.push(P(S_(55, 'gr'), { x:120, back:true, beh:'fix', pose:'talk', face:-1 }));
      }
      return out;
    },
  };

  /* ----- Szükség Szobája: hidden junk at level 0; Dumbledore's Army practice room when built ----- */
  DEF.szukseg = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      masonry(g, 0, 0, w, h, R, lit ? '#5c4a44' : '#3a3434', { bh:10, bw:20 });
      if (lv === 0) { // the Room of Hidden Things: towering junk
        flagstones(g, 0, h - 12, w, 12, R, '#2e2a2a');
        const junk = ['#3a2e26', '#2e2a2e', '#4a3a2a', '#26262a', '#3a3230'];
        for (let i = 0; i < 70; i++) {
          const x = R() * w, y = h - 12 - Math.pow(R(), 0.7) * 110 * (0.5 + 0.5 * Math.sin(x / w * Math.PI)), s = 4 + R() * 12;
          g.save(); g.translate(x, y); g.rotate((R() - 0.5) * 0.8); rect(g, -s / 2, -s / 2, s, s * (0.5 + R()), junk[i % 5]); if (R() < 0.3) rect(g, -s / 2, -s / 2, s, 1, 'rgba(255,255,255,.08)'); g.restore();
        }
        // a stuffed troll in the gloom, an old chair, a tiara glint
        ell(g, 196, h - 50, 16, 28, '#2e3228'); circ(g, 198, h - 84, 9, '#2e3228'); circ(g, 202, h - 85, 1.2, '#6a6a4a');
        g.save(); g.translate(60, h - 20); g.rotate(-0.4); rect(g, 0, -14, 3, 22, '#4a3020'); rect(g, 0, -2, 16, 3, '#4a3020'); g.restore();
        dusty(g, w, h, R, 0.5);
        return;
      }
      flagstones(g, 0, h - 12, w, 12, R, '#4a3e3a');
      // bookshelves with jinx books, the DA roster, dark detectors
      bookcase(g, 10, 30, 40, 70, R, 0.5 + lv * 0.15);
      if (lv >= 2) bookcase(g, w - 50, 30, 40, 70, R, 0.8);
      rect(g, 70, 26, 34, 44, '#e8dcb8'); g.strokeStyle = 'rgba(60,40,20,.6)'; g.lineWidth = 0.5;
      for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(74, 34 + i * 4); g.lineTo(74 + 14 + R() * 12, 34 + i * 4); g.stroke(); }
      g.fillStyle = '#5a2a1a'; g.font = 'bold 4.4px Georgia, serif'; g.textAlign = 'center'; g.fillText('DUMBLEDORE', 87, 31); g.fillText('SEREGE', 87, 69);
      if (lv >= 2) { // Foe-Glass mirror
        rect(g, 150, 22, 30, 44, '#6a4a2a'); rect(g, 153, 25, 24, 38, '#3a4250');
        for (let i = 0; i < 3; i++) circ(g, 160 + i * 5, 40 + (i % 2) * 8, 2, 'rgba(20,20,30,.5)');
      }
      // cushions on the floor
      const cush = ['#8a2a3a', '#2a4a8a', '#c8a02a', '#2a6a4a', '#7a3a7a'];
      for (let i = 0; i < (lv >= 3 ? 7 : lv * 2 + 1); i++) { const x = 16 + i * 34 + R() * 6; ell(g, x, h - 10, 12, 4, cush[i % 5]); ell(g, x - 2, h - 11.5, 7, 1.6, 'rgba(255,255,255,.18)'); }
      // training dummy
      rect(g, 210, h - 40, 3, 30, '#5a3a22'); ell(g, 211.5, h - 46, 7, 9, '#a88a5a'); circ(g, 211.5, h - 58, 5, '#b89a6a'); line(g, 203, h - 46, 220, h - 46, '#5a3a22', 2);
      if (lv >= 3) { rect(g, 110, 14, 40, 10, '#8a2a2a'); poly(g, [110, 24, 130, 30, 150, 24], '#8a2a2a'); circ(g, 130, 19, 3, '#d9a520'); }
      lightPool(g, w / 2, 50, 140, lv >= 3 ? 'rgba(200,220,255,.4)' : 'rgba(255,200,130,.4)', 0.2 + lv * 0.12);
      for (const x of [62, 190]) torchBracket(g, x, 24);
      roomShade(g, w, h, 0.4);
    },
    fx(g, lv, t, w, h) {
      if (lv === 0) { const a = 0.5 + 0.5 * Math.sin(t * 2.3); star4(g, 120, h - 70, 2 * a, '#cfe6ff'); return; }
      for (const x of [62, 190]) { glow(g, x, 18, 16, '#ff9a40', 0.45); flame(g, x, 24, 4.6, 8, t, x); }
      if (lv >= 2) { // spinning Sneakoscope on the shelf
        const sx = w - 30, sy = 44, a = t * 9;
        line(g, sx, sy, sx, sy + 7, '#8a8a90', 0.8); ell(g, sx, sy, 3.6 * Math.abs(Math.cos(a)) + 0.6, 3.6, 'rgba(200,220,255,.7)');
        if (Math.sin(t * 0.8) > 0.8) glow(g, sx, sy, 8, '#ff6a4a', 0.6);
      }
      if (lv >= 3) { // silver Patronus hare bounds across the room
        const u = (t % 9) / 9;
        if (u < 0.6) { const v = u / 0.6, x = lerp(60, w - 20, v); drawPatronus(g, x, h - 10, t, 1); }
      }
    },
    fxf(g, lv, t, w, h, sim) {
      // spell beams between duelling pairs (actors tagged duel: [a, b, colour])
      const acts = sim.roomActors('szukseg');
      for (const a of acts) {
        if (a.pose !== 'cast' || !a.spec.spell) continue;
        const u = ((t + (a.t0 || 0)) * 0.55) % 1;
        if (u > 0.22) continue;
        const [x0, y0] = wandTip(a, a.look), tx = a.spec.target != null ? a.spec.target : x0 + a.face * 60;
        const v = u / 0.22, x1 = lerp(x0, tx, Math.min(1, v * 1.6));
        g.save(); g.globalCompositeOperation = 'lighter';
        line(g, x0, y0, x1, y0 + Math.sin(v * 9) * 1.2, a.spec.spell, 1.6); glow(g, x1, y0, 9, a.spec.spell, 0.9 - v * 0.5);
        if (v > 0.6) for (let k = 0; k < 5; k++) star4(g, tx + Math.cos(k * 1.3 + t) * 6 * v, y0 + Math.sin(k * 1.9 + t) * 6 * v, 1.4, a.spec.spell);
        g.restore();
      }
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      out.push(P(S_(61, 'gr'), { x:150, beh:'fix', pose:'cast', face:1, prop:'wand', spell:'#ff5a4a', target:208 }));
      if (lv >= 2) {
        out.push(P(S_(62, 'ho'), { x:40, beh:'fix', pose:'cast', face:1, prop:'wand', spell:'#7ab8ff', target:104, t0:0.9 }));
        out.push(P(S_(63, 'hu'), { x:110, beh:'fix', pose:'cast', face:-1, prop:'wand', spell:'#ff5a4a', target:46, t0:0.1 }));
        out.push(P(S_(64), { x:80, beh:'wander', xa:20, xb:230, idle:['talk', 'stand'], back:true }));
      }
      if (lv >= 3) {
        out.push(P(S_(65, 'gr'), { x:30, beh:'fix', pose:'cast', face:1, prop:'wandglow', back:true }));
        out.push(P(S_(66, 'ma'), { x:180, beh:'fix', pose:'sit', face:-1, back:true }));
        out.push(P(S_(67, 'ho'), { x:236, beh:'fix', pose:'talk', face:-1, back:true }));
      }
      return out;
    },
  };

  /* ----- Trófeaterem: glass cabinets of cups and medals, house shields, plaques, the Quidditch Cup ----- */
  // A small cup (feet at y): base, stem, bowl, two handles; s = scale.
  function cup(g, x, y, s, col) {
    const d = shade(col, -0.35), l = shade(col, 0.35);
    rect(g, x - 2.6 * s, y - 1.4 * s, 5.2 * s, 1.4 * s, d); rect(g, x - 0.7 * s, y - 3.6 * s, 1.4 * s, 2.3 * s, col);
    poly(g, [x - 3 * s, y - 8.6 * s, x + 3 * s, y - 8.6 * s, x + 2 * s, y - 4.6 * s, x, y - 3.6 * s, x - 2 * s, y - 4.6 * s], col);
    g.strokeStyle = col; g.lineWidth = 0.7 * s;
    g.beginPath(); g.arc(x - 3.1 * s, y - 6.8 * s, 1.3 * s, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
    g.beginPath(); g.arc(x + 3.1 * s, y - 6.8 * s, 1.3 * s, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
    rect(g, x - 2.2 * s, y - 8.2 * s, 0.9 * s, 3 * s, l);
  }
  function medal(g, x, y, col) { // ribbon + disc hanging from (x, y)
    poly(g, [x - 1.6, y, x + 1.6, y, x + 0.8, y + 4, x - 0.8, y + 4], col === '#c8ccd6' ? '#2a4a8a' : '#8a1c22');
    circ(g, x, y + 5.6, 2.1, col); circ(g, x - 0.5, y + 5.1, 0.7, 'rgba(255,255,255,.55)');
  }
  // Glass display cabinet; fill 0..1 = how many trophies stand on its shelves; dusty = level-0 look.
  function trophyCase(g, x, y, w, h, R, fill, dusty_) {
    rect(g, x - 3, y - 6, w + 6, h + 6, '#4a2e1a'); rect(g, x - 5, y - 9, w + 10, 4, '#5a3a22'); rect(g, x - 5, y - 9, w + 10, 1, '#7a5432');
    rect(g, x, y, w, h, dusty_ ? '#1a1410' : '#2a1c14');
    const n = 3;
    for (let s = 0; s < n; s++) {
      const sy = y + (s + 1) * h / n - 2;
      rect(g, x, sy, w, 2.2, '#5a3a22'); rect(g, x, sy, w, 0.6, '#8a6038');
      for (let k = 0; k < Math.floor(w / 9); k++) {
        if (R() > fill) continue;
        const ix = x + 5 + k * 9 + R() * 2, kind = R();
        const col = R() < 0.6 ? '#d9b040' : '#c8ccd6';
        if (kind < 0.5) cup(g, ix, sy, 0.75 + R() * 0.5, dusty_ ? '#6a6050' : col);
        else if (kind < 0.75) { rect(g, ix - 3, sy - 7, 6, 7, '#5a3a22'); rect(g, ix - 2, sy - 6, 4, 3, dusty_ ? '#6a6050' : '#d9b040'); } // plaque on a stand
        else medal(g, ix, sy - h / n + 6, dusty_ ? '#6a6050' : col);
      }
    }
    // glass with reflections
    g.fillStyle = dusty_ ? 'rgba(160,150,130,.22)' : 'rgba(190,215,255,.10)'; g.fillRect(x, y, w, h);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    for (const k of [0.2, 0.62]) poly(g, [x + w * k, y, x + w * k + 8, y, x + w * k - 22, y + h, x + w * k - 30, y + h], dusty_ ? 'rgba(200,190,170,.06)' : 'rgba(230,240,255,.12)');
    if (dusty_) { g.strokeStyle = 'rgba(220,220,230,.35)'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(x + w * 0.7, y + h * 0.3); g.lineTo(x + w * 0.5, y + h * 0.45); g.lineTo(x + w * 0.62, y + h * 0.6); g.moveTo(x + w * 0.5, y + h * 0.45); g.lineTo(x + w * 0.3, y + h * 0.42); g.stroke(); }
    g.restore();
    line(g, x + w / 2, y, x + w / 2, y + h, '#4a2e1a', 1.4);
    rect(g, x - 3, y + h, w + 6, 3, '#3a2414');
  }
  function houseShield(g, x, y, s, hk) {
    const c = HOUSE[hk];
    poly(g, [x - 8 * s, y, x + 8 * s, y, x + 8 * s, y + 8 * s, x, y + 16 * s, x - 8 * s, y + 8 * s], '#c9a54a');
    poly(g, [x - 6.6 * s, y + 1.4 * s, x + 6.6 * s, y + 1.4 * s, x + 6.6 * s, y + 7.6 * s, x, y + 14 * s, x - 6.6 * s, y + 7.6 * s], c[0]);
    rect(g, x - 6.6 * s, y + 5 * s, 13.2 * s, 2 * s, c[1]);
    poly(g, [x - 6.6 * s, y + 1.4 * s, x - 3 * s, y + 1.4 * s, x - 3 * s, y + 11 * s, x - 6.6 * s, y + 7.6 * s], 'rgba(0,0,0,.18)');
  }
  const TCASES = [[14, 58], [80, 58], [256, 58], [322, 58]];
  const TFILL = [0.04, 0.42, 0.72, 0.98];
  // honour plaque slots, filled in this order as the room grows
  const PLAQUES = [146, 158, 170, 214, 226, 238].flatMap(x => [[x, 10], [x, 20]]).concat([16, 60, 82, 126, 258, 302, 324, 368].map(x => [x - 5, 16]));
  DEF.trofeaterem = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      stoneShell(g, w, h, R, { wall:lit ? '#5e5048' : '#3c3836', floor:'wood', floorC:lit ? '#6a4a30' : '#3e3226' });
      plankWall(g, 0, h - 46, w, 34, R, lit ? '#4e3220' : '#33261c', true);
      beams(g, w, R, lit ? '#4a301c' : '#2e241a', 5);
      // honour plaques on the wall above the cabinets (more per level)
      const np = [3, 8, 14, 20][lv];
      for (let i = 0; i < np; i++) {
        const [px, py] = PLAQUES[i];
        rect(g, px, py, 10, 7, lit ? '#3a2416' : '#2a2018'); rect(g, px + 1, py + 1, 8, 5, lit ? '#d9b040' : '#5a5040');
        line(g, px + 2, py + 3, px + 8, py + 3, 'rgba(60,40,10,.6)', 0.5);
      }
      // house shields over the cabinets (level 2+), a large Hogwarts crest in the middle (level 3)
      if (lv >= 2) TCASES.forEach(([x, cw], i) => houseShield(g, x + cw / 2, 12, 1, HOUSES[i]));
      if (lv >= 3) {
        const cx = w / 2, y = 6;
        poly(g, [cx - 15, y, cx + 15, y, cx + 15, y + 14, cx, y + 30, cx - 15, y + 14], '#c9a54a');
        const q = [[-13, 2, 'gr'], [0, 2, 'ma'], [-13, 14, 'hu'], [0, 14, 'ho']];
        g.save(); g.beginPath(); g.moveTo(cx - 13, y + 2); g.lineTo(cx + 13, y + 2); g.lineTo(cx + 13, y + 14); g.lineTo(cx, y + 27); g.lineTo(cx - 13, y + 14); g.closePath(); g.clip();
        for (const [dx, dy, hk] of q) rect(g, cx + dx, y + dy, 13, 13, HOUSE[hk][0]);
        g.restore();
        rect(g, cx - 1, y + 2, 2, 25, '#c9a54a'); rect(g, cx - 13, y + 14, 26, 1.6, '#c9a54a');
      }
      // cabinets
      TCASES.forEach(([x, cw], i) => {
        const inner = i === 1 || i === 2;
        const f = lv === 0 ? TFILL[0] : lv === 1 ? (inner ? TFILL[1] : 0.08) : TFILL[lv];
        trophyCase(g, x, 44, cw, h - 12 - 44, R, f, lv === 0);
      });
      // central pedestal with the Quidditch Cup (level 1+); the House Cup beside it (level 3)
      const cx = w / 2;
      rect(g, cx - 20, h - 40, 40, 28, lit ? '#6a6070' : '#45404a'); rect(g, cx - 23, h - 43, 46, 4, lit ? '#8a8090' : '#55505a'); rect(g, cx - 23, h - 16, 46, 4, lit ? '#5a5060' : '#3a3640');
      if (lit) {
        cup(g, cx, h - 43, 3.2, '#c8ccd6');
        poly(g, [cx - 12, h - 30, cx + 12, h - 30, cx + 10, h - 24, cx - 10, h - 24], '#3a2416'); rect(g, cx - 8, h - 28.6, 16, 2.6, '#d9b040'); // the engraved plate
        lightPool(g, cx, h - 60, 70, 'rgba(255,230,170,.55)', 0.25 + lv * 0.12);
      } else { // dust sheet thrown over the empty pedestal
        poly(g, [cx - 24, h - 12, cx - 22, h - 46, cx - 6, h - 58, cx + 10, h - 52, cx + 24, h - 40, cx + 26, h - 12], '#8a8478');
        line(g, cx - 10, h - 50, cx - 14, h - 14, 'rgba(0,0,0,.2)', 2); line(g, cx + 8, h - 48, cx + 12, h - 14, 'rgba(0,0,0,.2)', 2);
      }
      if (lv >= 3) { // the House Cup on a side table
        for (const sx of [152, 242]) { rect(g, sx - 9, h - 30, 18, 3, '#5a3a22'); rect(g, sx - 7, h - 27, 3, 15, '#4a2e1a'); rect(g, sx + 4, h - 27, 3, 15, '#4a2e1a'); }
        cup(g, 152, h - 30, 1.8, '#d9b040'); cup(g, 242, h - 30, 1.6, '#d9b040');
      }
      if (lit) for (const x of [150, 244]) torchBracket(g, x, 40);
      if (lit) lightPool(g, w / 2, h / 2, w * 0.6, 'rgba(255,200,120,.35)', 0.15 + lv * 0.12);
      roomShade(g, w, h, 0.45);
      if (!lit) { // a few tarnished cups on the floor
        for (let i = 0; i < 4; i++) { g.save(); g.translate(40 + i * 95 + R() * 20, h - 13); g.rotate(1.3 + R() * 0.4); cup(g, 0, 0, 1, '#6a6050'); g.restore(); }
        dusty(g, w, h, R);
      }
    },
    front(g, lv, w, h) {
      if (lv < 1) return;
      const cx = w / 2;
      if (lv >= 2) { // velvet rope around the Quidditch Cup
        for (const x of [cx - 46, cx + 46]) { rect(g, x - 1.2, h - 26, 2.4, 20, '#c9a54a'); circ(g, x, h - 27, 2, '#e8c46a'); rect(g, x - 3, h - 7, 6, 2, '#a8862a'); }
        g.strokeStyle = '#a8232a'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(cx - 46, h - 25); g.quadraticCurveTo(cx, h - 12, cx + 46, h - 25); g.stroke();
      }
      // polishing bucket and a tin of silver polish
      rect(g, 222, h - 12, 9, 8, '#6a6a72'); rect(g, 222, h - 12, 9, 1.2, '#9a9aa2'); g.strokeStyle = '#4a4a52'; g.lineWidth = 0.7; g.beginPath(); g.arc(226.5, h - 12, 4, Math.PI, 0); g.stroke();
      rect(g, 234, h - 9, 5, 4, '#b8a060');
      if (lv >= 3) { rect(g, 40, h - 10, 8, 6, '#6a6a72'); rect(g, 40, h - 10, 8, 1, '#9a9aa2'); }
    },
    fx(g, lv, t, w, h) {
      if (lv < 1) { const a = 0.5 + 0.5 * Math.sin(t * 1.7); if (a > 0.8) star4(g, w / 2 - 4, h - 52, 1.6 * a, '#d8d0c0'); return; }
      for (const x of [150, 244]) { glow(g, x, 34, 16, '#ff9a40', 0.45 + 0.06 * Math.sin(t * 8 + x)); flame(g, x, 40, 4.6, 8, t, x); }
      // glints running over the trophies (more cabinets light up per level)
      const n = [0, 4, 7, 10][lv];
      for (let i = 0; i < n; i++) {
        const u = ((t * 0.35 + i * 0.37) % 1);
        if (u > 0.12) continue;
        const ci = lv === 1 ? 1 + (i % 2) : i % 4, [x, cw] = TCASES[ci];
        const gx = x + 6 + (i * 23.7) % (cw - 12), gy = 44 + ((i * 41.3) % 3 + 1) * (h - 56) / 3 - 9;
        star4(g, gx, gy, 2.6 * Math.sin(u / 0.12 * Math.PI), '#fff8d8');
      }
      // the Quidditch Cup gleams
      const cx = w / 2, k = (t * 0.25) % 1;
      if (k < 0.15) star4(g, cx - 5 + k * 40, h - 64, 3.4 * Math.sin(k / 0.15 * Math.PI), '#ffffff');
      glow(g, cx, h - 58, 18, '#dfe8ff', 0.18 + 0.06 * Math.sin(t * 2));
      if (lv >= 3) { // floating candles
        for (let i = 0; i < 6; i++) { const x = 30 + i * 67, y = 22 + (i % 2) * 6 + Math.sin(t * 1.2 + i) * 2; rect(g, x - 1, y, 2, 6, '#f4ecd6'); glow(g, x, y - 2, 7, '#ffc070', 0.5); flame(g, x, y, 2, 4, t, i); }
      }
    },
    fxf(g, lv, t, w, h, sim) {
      // sparkles where a trophy is being polished
      for (const a of sim.roomActors('trofeaterem')) {
        if (a.pose !== 'wipe') continue;
        const u = ((t + (a.t0 || 0)) * 1.3) % 1;
        if (u < 0.3) star4(g, a.x + a.face * 9, a.y - 17 + Math.sin(u * 20) * 2, 2.2 * Math.sin(u / 0.3 * Math.PI), '#fffbe0');
      }
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      // Ron's detention: polishing the trophies, with Filch watching (Chamber of Secrets)
      out.push(P(Object.assign(S_(81, 'gr'), { hair:'#c0501e', hs:'short' }), { x:218, beh:'fix', pose:'wipe', face:-1, prop:'rag' }));
      out.push(P(LOOKS.filch, { x:262, beh:'route', rnd:true, speed:12, route:[[262, 'stand', 3, 6, -1], [300, 'point', 1.5, 3, -1], [236, 'stand', 2, 4, -1]] }));
      if (lv >= 2) {
        out.push(P(S_(82, 'hu'), { x:100, beh:'route', rnd:true, route:[[60, 'stand', 2, 4, -1], [104, 'point', 1.5, 3, 1], [150, 'talk', 2, 4, 1], [300, 'stand', 2, 4, 1]] }));
        out.push(P(S_(83, 'ho'), { x:140, back:true, beh:'fix', pose:'talk', face:1 }));
      }
      if (lv >= 3) {
        out.push(P(S_(84, 'gr'), { x:264, back:true, beh:'fix', pose:'point', face:-1 }));
        out.push(P(S_(85, 'ma'), { x:52, beh:'fix', pose:'wipe', face:-1, prop:'rag', t0:0.6 }));
        out.push(P(S_(86), { x:330, beh:'wander', xa:250, xb:380, idle:['stand', 'talk', 'point'] }));
      }
      return out;
    },
  };

  /* ----- Párbajklub: a hall with a long raised duelling stage, duelling pairs, a referee and the audience ----- */
  const STAGE = { x0:20, x1:234, top:26 };   // stage top = h - STAGE.top
  // Spell bolts of casting actors (spec.spell = colour, spec.target = local x) with a Protego flash at the target.
  function spellBolts(g, acts, t, shield) {
    for (const a of acts) {
      if (a.pose !== 'cast' || !a.spec.spell) continue;
      const u = ((t + (a.t0 || 0)) * 0.55) % 1;
      if (u > 0.24) continue;
      const [x0, y0] = wandTip(a, a.look), tx = a.spec.target != null ? a.spec.target : x0 + a.face * 60;
      const v = u / 0.24, x1 = lerp(x0, tx, Math.min(1, v * 1.5));
      g.save(); g.globalCompositeOperation = 'lighter';
      line(g, lerp(x0, x1, 0.55), y0, x1, y0 + Math.sin(v * 9) * 1.2, a.spec.spell, 1.8); glow(g, x1, y0, 9, a.spec.spell, 0.9 - v * 0.4);
      if (v > 0.66) {
        const k = (v - 0.66) / 0.34;
        if (shield) { // Protego on the side the bolt comes from
          const a0 = a.face > 0 ? Math.PI * 0.6 : -Math.PI * 0.4;
          g.globalAlpha = 1 - k; g.strokeStyle = '#cfe6ff'; g.lineWidth = 1.2;
          g.beginPath(); g.arc(tx + a.face * 6, y0 + 2, 9 + k * 4, a0, a0 + Math.PI * 0.8); g.stroke(); g.globalAlpha = 1;
        }
        for (let i = 0; i < 4; i++) star4(g, tx + Math.cos(i * 1.6 + t * 3) * 7 * k, y0 + Math.sin(i * 2.1 + t * 3) * 7 * k, 1.5, a.spec.spell);
      }
      g.restore();
    }
  }
  DEF.parbajklub = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      stoneShell(g, w, h, R, { wall:lit ? '#4e4654' : '#302c32', floor:'wood', floorC:lit ? '#5a3e2a' : '#352a22', bh:11, bw:22 });
      // vaulted arches along the back wall
      for (let i = 0; i < 4; i++) {
        const ax = 14 + i * 60;
        g.fillStyle = lit ? 'rgba(20,16,30,.35)' : 'rgba(10,8,14,.4)'; archPath(g, ax, 20, 46, h - 60); g.fill();
        g.strokeStyle = lit ? '#625a6a' : '#3a363c'; g.lineWidth = 3; archPath(g, ax, 20, 46, h - 60); g.stroke();
      }
      // house banners (1: two, 2+: four) and the club banner (3)
      const ban = lv === 1 ? ['gr', 'ma'] : lv >= 2 ? ['gr', 'ho', 'hu', 'ma'] : [];
      ban.forEach((hk, i) => {
        const bx = lv === 1 ? 37 + i * 180 : 37 + i * 60, c = HOUSE[hk];
        rect(g, bx - 9, 24, 18, 1.6, '#c9a54a');
        poly(g, [bx - 8, 25, bx + 8, 25, bx + 8, 62, bx, 69, bx - 8, 62], c[0]);
        circ(g, bx, 42, 4.4, c[1]); circ(g, bx, 42, 2.8, c[0]); rect(g, bx - 8, 56, 16, 1.4, c[1]);
      });
      if (lv >= 3) {
        rect(g, w / 2 - 44, 4, 88, 14, '#5e2a6e'); rect(g, w / 2 - 44, 4, 88, 1.4, '#e8c46a'); rect(g, w / 2 - 44, 16.6, 88, 1.4, '#e8c46a');
        g.fillStyle = '#f3dc9a'; g.font = 'bold 7px Georgia, serif'; g.textAlign = 'center'; g.fillText('Párbajklub', w / 2, 13.4);
      }
      // the long raised stage
      const sx0 = STAGE.x0, sx1 = STAGE.x1, sy = h - STAGE.top;
      if (lit) {
        rect(g, sx0, sy, sx1 - sx0, STAGE.top - 12, '#5a3a22');
        for (let x = sx0 + 6; x < sx1; x += 22) rect(g, x, sy + 3, 1, STAGE.top - 15, 'rgba(0,0,0,.25)');
        rect(g, sx0 - 2, sy - 2, sx1 - sx0 + 4, 3, lv >= 3 ? '#e8c46a' : '#8a6038');
        if (lv >= 2) rect(g, sx0 + 4, sy - 2.6, sx1 - sx0 - 8, 1.4, '#7a2a8a'); // runner on the stage
        if (lv >= 3) { rect(g, sx0, sy + 4, sx1 - sx0, 1.2, '#c9a54a'); for (let k = 0; k < 3; k++) rect(g, sx1 + 2 + k * 5, sy + 4 + k * 4, 6, h - 12 - sy - 4 - k * 4, '#4a2e1a'); }
        lightPool(g, (sx0 + sx1) / 2, sy - 30, 120, 'rgba(255,210,140,.5)', 0.2 + lv * 0.1);
      } else { // old stage: grey planks, one broken, stacked chairs beside it
        rect(g, sx0, sy, sx1 - sx0, STAGE.top - 12, '#3a3028'); rect(g, sx0 - 2, sy - 2, sx1 - sx0 + 4, 3, '#4a3e32');
        g.save(); g.translate(130, sy); g.rotate(0.3); rect(g, 0, -2, 30, 3, '#4a3e32'); g.restore(); rect(g, 128, sy - 2, 34, 6, '#1a1410');
        for (let k = 0; k < 4; k++) { const cy = h - 14 - k * 7; rect(g, 200, cy - 6, 14, 2, '#3e3026'); rect(g, 201, cy - 4, 2, 6, '#3e3026'); rect(g, 211, cy - 4, 2, 6, '#3e3026'); }
      }
      for (const x of [8, w - 8]) torchBracket(g, x, 30);
      roomShade(g, w, h, 0.45);
      if (!lit) dusty(g, w, h, R);
    },
    front(g, lv, w, h) {
      if (lv < 2) return;
      // audience bench in the foreground
      rect(g, 40, h - 10, 70, 2.6, '#6a4426'); rect(g, 150, h - 10, 70, 2.6, '#6a4426');
      for (const x of [44, 104, 154, 214]) rect(g, x, h - 8, 2.4, 6, '#4a2e1a');
    },
    fx(g, lv, t, w, h) {
      if (lv < 1) { const a = 0.5 + 0.5 * Math.sin(t * 2.1); if (a > 0.85) star4(g, 70, h - 40, 1.4 * a, '#ff9a8a'); return; }
      for (const x of [8, w - 8]) { glow(g, x, 24, 16, '#ff9a40', 0.45 + 0.06 * Math.sin(t * 8 + x)); flame(g, x, 30, 4.4, 8, t, x); }
      if (lv >= 2) { // hanging chandeliers
        for (const cx of [70, 184]) {
          line(g, cx, 0, cx, 20, '#2a2630', 0.8); rect(g, cx - 12, 20, 24, 2, '#6a5a3a');
          for (let k = 0; k < 4; k++) { const x = cx - 10 + k * 6.6; rect(g, x - 0.8, 16, 1.6, 4, '#f4ecd6'); flame(g, x, 16, 2, 4, t, k + cx); }
          glow(g, cx, 16, 22, '#ffc070', 0.32);
        }
      }
    },
    fxf(g, lv, t, w, h, sim) {
      if (lv < 1) return;
      spellBolts(g, sim.roomActors('parbajklub'), t, true);
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      const dy = -(STAGE.top - FYB);  // duellers stand on the stage
      const pairs = lv >= 3 ? [[34, 108], [146, 220]] : [[46, 208]];
      const cols = [['#ff5a4a', '#7ab8ff'], ['#c87aff', '#ffd24a']];
      const hs = [['gr', 'ma'], ['ho', 'hu']];
      pairs.forEach(([xa, xb], i) => {
        out.push(P(S_(90 + i * 2, hs[i][0]), { x:xa, back:true, beh:'fix', pose:'cast', face:1, prop:'wand', spell:cols[i][0], target:xb - 6, dy, t0:i * 0.4 }));
        out.push(P(S_(91 + i * 2, hs[i][1]), { x:xb, back:true, beh:'fix', pose:'cast', face:-1, prop:'wand', spell:cols[i][1], target:xa + 6, dy, t0:0.9 + i * 0.4 }));
      });
      // referee on the floor in front of the stage (Lockhart ran the club)
      out.push(P(LOOKS.lockhart, { x:127, beh:'route', rnd:true, speed:10, route:[[127, 'talk', 2, 4, 1], [118, 'wave', 1, 2, -1], [136, 'point', 1.5, 3, 1]] }));
      if (lv >= 2) {
        out.push(P(LOOKS.snape, { x:242, beh:'fix', pose:'stand', face:-1 }));
        out.push(P(S_(95, 'gr'), { x:62, beh:'fix', pose:'wave', face:1 }));
        out.push(P(S_(96, 'hu'), { x:186, beh:'fix', pose:'talk', face:-1, t0:1.1 }));
      }
      if (lv >= 3) {
        out.push(P(S_(97, 'ho'), { x:88, beh:'fix', pose:'point', face:1, t0:0.5 }));
        out.push(P(S_(98, 'ma'), { x:164, beh:'fix', pose:'wave', face:-1, t0:1.7 }));
        out.push(P(S_(99), { x:14, beh:'wander', xa:8, xb:30, idle:['stand', 'talk'] }));
      }
      return out;
    },
  };

  /* ----- Hagrid kunyhója: stone hut, fire and kettle, pumpkin patch, woodpile; Fang, Buckbeak, Grawp ----- */
  DEF.hagrid = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      // yard ground (to the right) and forest-side grass
      const yx0 = w + 8, yx1 = w + 168;
      rect(g, -70, h, w + 240, 8, '#2a3a1e');
      // pumpkin patch
      g.strokeStyle = lit ? '#3a6a2a' : '#2a4a22'; g.lineWidth = 1.2;
      for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(yx0 + 6 + i * 16, h - 1); g.quadraticCurveTo(yx0 + 14 + i * 16, h - 8, yx0 + 22 + i * 16, h - 2); g.stroke(); ell(g, yx0 + 14 + i * 16, h - 6, 3, 1.6, lit ? '#3a7a2a' : '#2a4a20'); }
      if (lv === 0) for (let i = 0; i < 14; i++) { const x = yx0 + R() * 150; line(g, x, h, x + (R() - 0.5) * 6, h - 6 - R() * 10, '#3a4a2a', 1); } // weeds
      const pump = [0, 5, 8, 12][lv];
      for (let i = 0; i < (lv ? 5 : 0); i++) {
        const x = yx0 + 16 + i * 20, s = pump * (i === 2 && lv >= 3 ? 1.35 : 0.7 + (i % 2) * 0.25), y = h - s * 0.8;
        ell(g, x, y, s * 1.2, s * 0.85, '#d8701a'); for (const d of [-0.5, 0, 0.5]) ell(g, x + d * s, y, s * 0.35, s * 0.82, 'rgba(160,70,10,.45)');
        ell(g, x - s * 0.4, y - s * 0.3, s * 0.3, s * 0.2, 'rgba(255,220,150,.35)'); rect(g, x - 0.8, y - s * 0.95, 1.8, 2.4, '#4a6a2a');
      }
      // woodpile + chopping block
      if (lv >= 1) { for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) { circ(g, yx0 + 120 + i * 7 + r * 3.5, h - 3 - r * 6, 3.2, '#8a6a3a'); circ(g, yx0 + 120 + i * 7 + r * 3.5, h - 3 - r * 6, 1.6, '#c8a06a'); } }
      if (lv >= 2) { rect(g, yx0 + 100, h - 8, 9, 8, '#6a4a2a'); ell(g, yx0 + 104.5, h - 8, 4.5, 1.4, '#c8a06a'); }
      // fence
      g.fillStyle = lit ? '#6a4a2a' : '#4a3a2a';
      for (let x = yx1 - 6; x > yx0 + 50; x -= 14) { if (lv === 0 && x % 3 === 0) continue; g.fillRect(x, h - 16, 2.4, 16); }
      if (lv >= 1) { rect(g, yx0 + 50, h - 13, yx1 - yx0 - 52, 1.6, '#7a5a32'); rect(g, yx0 + 50, h - 7, yx1 - yx0 - 52, 1.6, '#7a5a32'); }
      if (lv >= 2) { rect(g, yx0 + 70, h - 40, 2, 40, '#3a2a1a'); rect(g, yx0 + 66, h - 46, 10, 8, '#2a2a2a'); rect(g, yx0 + 67, h - 45, 8, 6, '#ffd27a'); } // lantern post
      // the hut: thick stone wall, cone roof with chimney
      const wallC = lit ? '#7a7468' : '#5a5650';
      masonry(g, -14, -20, 14, h + 20, R, wallC, { bh:9, bw:14, v:0.12 }); masonry(g, w, -20, 14, h + 20, R, wallC, { bh:9, bw:14, v:0.12 });
      masonry(g, 0, 0, w, h, R, lit ? '#6a5a48' : '#3e3a36', { bh:11, bw:18, v:0.1 });
      floorBoards(g, 0, h - 10, w, 10, R, lit ? '#5a3e26' : '#3a2e22');
      // door on the right wall (to the yard)
      rect(g, w + 1, h - 46, 12, 46, lit ? '#5a3a1e' : '#3a2a1a'); rect(g, w + 1, h - 46, 12, 2, '#2a1a0e'); circ(g, w + 4, h - 22, 1.2, '#8a7a5a');
      // roof
      poly(g, [-34, -14, w / 2, -122, w + 34, -14], lit ? '#5a3a2a' : '#3e2e26');
      g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.8;
      for (let i = 1; i < 9; i++) { const y = -14 - i * 12, k = (y + 122) / 108; g.beginPath(); g.moveTo(w / 2 - (w / 2 + 34) * k, y); g.lineTo(w / 2 + (w / 2 + 34) * k, y); g.stroke(); }
      rect(g, -36, -18, w + 72, 5, lit ? '#4a2e20' : '#2e2220');
      masonry(g, 18, -110, 18, 50, R, '#6a6660', { bh:7, bw:9 }); rect(g, 15, -114, 24, 5, '#5a5650');
      // interior: fireplace, kettle, bed with patchwork quilt, table, hanging hams, crossbow, pink umbrella
      masonry(g, 6, h - 58, 44, 48, R, '#6a6258', { bh:7, bw:10 }); rect(g, 14, h - 40, 28, 30, '#141010'); rect(g, 4, h - 60, 48, 5, '#4a3a2a');
      if (lv >= 1) { line(g, 28, h - 40, 28, h - 30, '#2a2a2a', 0.8); ell(g, 28, h - 27, 6, 4.6, '#b8682a'); rect(g, 24, h - 33, 8, 2, '#8a4a1a'); }
      const bedC = lit ? ['#a83a2a', '#3a6a9a', '#c8a02a', '#5a8a3a', '#8a3a7a'] : ['#4a3a3a', '#3a3a4a', '#4a4a3a', '#3a4a3a', '#4a3a4a'];
      rect(g, w - 64, h - 30, 60, 6, '#4a2e1a'); rect(g, w - 66, h - 44, 5, 34, '#4a2e1a');
      for (let i = 0; i < 10; i++) rect(g, w - 60 + (i % 5) * 11, h - 40 + Math.floor(i / 5) * 5, 11, 5, bedC[(i * 3) % 5]);
      rect(g, w - 62, h - 41, 16, 5, '#e8e0d0');
      if (lv >= 1) { rect(g, 60, h - 30, 36, 3, '#6a4426'); rect(g, 62, h - 27, 3, 17, '#4a2e1a'); rect(g, 91, h - 27, 3, 17, '#4a2e1a'); rect(g, 72, h - 35, 6, 5, '#d8d0c0'); ell(g, 86, h - 31, 3, 1.6, '#8a6a3a'); }
      if (lv >= 1) { for (const [x, c] of [[64, '#9a5a3a'], [80, '#a8683a'], [100, '#7a5a3a']]) { line(g, x, 0, x, 14, '#3a2a1a', 0.6); ell(g, x, 19, 3.6, 6, c); } }
      if (lv >= 2) { line(g, 60, 34, 92, 30, '#5a3a22', 2); line(g, 64, 28, 64, 38, '#3a2a1a', 1); line(g, 74, 40, 80, 46, '#e080b0', 1.6); poly(g, [80, 46, 86, 44, 84, 50], '#e080b0'); }
      if (lit) lightPool(g, 28, h - 30, 70, 'rgba(255,150,70,.6)', 0.55);
      roomShade(g, w, h, 0.4);
      if (!lit) { cobweb(g, 0, 0, 1, 1, 20, 0.5); cobweb(g, w, 0, -1, 1, 18, 0.5); g.fillStyle = 'rgba(6,8,14,.55)'; g.fillRect(0, 0, w, h); }
    },
    fx(g, lv, t, w, h) {
      if (lv >= 1) { // fire, chimney smoke
        glow(g, 28, h - 18, 20, '#ff8a30', 0.55); flame(g, 22, h - 11, 6, 10, t, 1); flame(g, 32, h - 11, 6, 12, t, 2);
        if (Math.sin(t * 1.4) > 0.3) for (let i = 0; i < 2; i++) { const u = (t * 0.8 + i / 2) % 1; puff(g, 30 + u * 6, h - 34 - u * 10, 1.6 + u * 2, '#e8e8f0', (1 - u) * 0.5); } // kettle steam
        for (let i = 0; i < 6; i++) { const u = (t * 0.12 + i / 6) % 1; puff(g, 27 + u * 20 + Math.sin(u * 5 + t) * 4, -116 - u * 110, 5 + u * 18, '#8a8a96', (1 - u) * 0.45); }
      }
      if (lv >= 2) { // Grawp peeks out of the Forbidden Forest behind the yard
        const x = w + 112, peek = Math.max(0, Math.sin(t * 0.25)) * 14, y = -50 - peek;
        ell(g, x, y + 26, 15, 18, '#4a3e30'); circ(g, x, y, 11, '#8a7658'); g.fillStyle = '#2a2016'; g.beginPath(); g.arc(x, y - 3, 11.4, Math.PI * 1.05, Math.PI * 1.95); g.fill();
        circ(g, x - 3.6, y + 1, 1.2, '#1a1a1a'); circ(g, x + 3.6, y + 1, 1.2, '#1a1a1a'); ell(g, x, y + 5, 2.2, 1.5, '#8a7050'); line(g, x - 3, y + 8, x + 3, y + 8, '#5a3a2a', 0.8);
        ell(g, x - 12, y + 2, 2, 3.2, '#7a6448'); ell(g, x + 12, y + 2, 2, 3.2, '#7a6448');
        for (const [dx, s] of [[-18, 104], [22, 112], [0, 96], [38, 92]]) { const b = 40; poly(g, [x + dx - s * 0.24, b, x + dx, b - s, x + dx + s * 0.24, b], '#0c1814'); poly(g, [x + dx - s * 0.18, b - s * 0.4, x + dx, b - s * 1.04, x + dx + s * 0.16, b - s * 0.4], '#10201a'); }
      }
    },
    actors(lv) {
      const out = [];
      if (lv === 1) {
        out.push(P(LOOKS.hagrid, { x:66, beh:'fix', pose:'drink', prop:'mug', face:1 }));
        out.push({ k:'dog', x:44, beh:'fix', pose:'sit', face:1 });
      }
      if (lv >= 2) {
        const yard = w0('hagrid') + 8;
        out.push(P(LOOKS.hagrid, { x:yard + 92, beh:'route', speed:20, route:[[yard + 92, 'chop', 4, 6, 1, 'axe'], [70, 'drink', 3, 5, 1, 'mug'], [yard + 30, 'stand', 2, 3, 1]].concat(lv >= 3 ? [[yard + 130, 'reach', 2, 3, 1]] : []) }));
        out.push({ k:'dog', x:yard + 40, beh:'wander', xa:30, xb:yard + 110, idle:['sit', 'stand'], speed:24 });
      }
      if (lv >= 3) {
        out.push({ k:'hippo', x:w0('hagrid') + 152, beh:'fix', face:-1 });
        out.push(P(S_(71, 'gr'), { x:w0('hagrid') + 60, beh:'fix', pose:'wave', face:1 }));
      }
      return out;
    },
  };

  /* ----- Hogsmeade shops: a two-storey building with a snowy gable roof, hanging sign and a cut-open shop floor ----- */
  function shopShell(g, id, lv, w, h, R, o) {
    const lit = lv >= 1;
    // roof
    poly(g, [-26, -94, w / 2, -206, w + 26, -94], o.roof || '#3a3a4a');
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 0.8;
    for (let i = 1; i < 9; i++) { const y = -94 - i * 12, k = (y + 206) / 112; g.beginPath(); g.moveTo(w / 2 - (w / 2 + 26) * k, y); g.lineTo(w / 2 + (w / 2 + 26) * k, y); g.stroke(); }
    // snow on the roof
    g.fillStyle = '#eef2fa'; g.beginPath(); g.moveTo(-28, -92);
    for (let i = 0; i <= 12; i++) { const k = i / 12, x = -28 + k * (w / 2 + 28), y = -92 - k * 114; g.lineTo(x, y - 4 - R() * 2); }
    for (let i = 0; i <= 12; i++) { const k = i / 12, x = w / 2 + k * (w / 2 + 28), y = -206 + k * 114; g.lineTo(x, y - 4 - R() * 2); }
    g.lineTo(w + 28, -88); for (let i = 12; i >= 0; i--) { const k = i / 12; g.lineTo(w / 2 + k * (w / 2 + 28), -200 + k * 112 + 3); }
    for (let i = 12; i >= 0; i--) { const k = i / 12; g.lineTo(-28 + k * (w / 2 + 28), -88 - k * 112 + 3); }
    g.closePath(); g.fill();
    for (let i = 0; i < 6; i++) { const x = -20 + i * 8; poly(g, [x, -90, x + 2, -90, x + 1, -84 - R() * 5], 'rgba(220,235,255,.8)'); } // icicles
    if (o.chimney != null) { masonry(g, o.chimney, -196, 16, 46, R, '#6a5a52', { bh:6, bw:8 }); rect(g, o.chimney - 2, -200, 20, 5, '#4a4240'); rect(g, o.chimney - 2, -203, 20, 3, '#eef2fa'); }
    // upper storey facade (timber frame)
    rect(g, -14, -96, w + 28, 86, o.facade);
    for (let i = 0; i < 60; i++) { g.globalAlpha = 0.08; rect(g, -14 + R() * (w + 28), -96 + R() * 86, 4 + R() * 8, 2, R() < 0.5 ? '#fff' : '#000'); }
    g.globalAlpha = 1;
    const tb = o.timber || '#3a2818';
    rect(g, -14, -96, w + 28, 4, tb); rect(g, -14, -14, w + 28, 4, tb);
    for (const x of [-14, w / 2 - 3, w + 8]) rect(g, x, -96, 6, 86, tb);
    line(g, -8, -92, w / 2 - 3, -14, tb, 3); line(g, w + 8, -92, w / 2 + 3, -14, tb, 3);
    for (const wx of [w * 0.25 - 13, w * 0.75 - 13]) {
      rect(g, wx - 3, -80, 32, 46, tb);
      rect(g, wx, -77, 26, 40, lit ? '#ffcf7a' : '#1a1c26');
      if (lit) { rect(g, wx, -77, 26, 40, 'rgba(255,170,70,.45)'); poly(g, [wx, -77, wx + 8, -77, wx + 3, -40, wx, -37], o.curtain || '#8a2a3a'); poly(g, [wx + 26, -77, wx + 18, -77, wx + 23, -40, wx + 26, -37], o.curtain || '#8a2a3a'); if (o.upper) o.upper(g, wx, -77); }
      line(g, wx + 13, -77, wx + 13, -37, tb, 1.4); line(g, wx, -58, wx + 26, -58, tb, 1.4);
      rect(g, wx - 4, -36, 34, 3, '#eef2fa');
    }
    // floor slab between the storeys
    rect(g, -14, -10, w + 28, 10, '#3a2a1c'); rect(g, -14, -10, w + 28, 1.4, '#5a4030');
    for (let x = 4; x < w; x += 24) rect(g, x, -10, 8, 8, '#4a3424');
    // cut side walls (left has the doorway)
    const sideC = o.side || '#6a6058';
    masonry(g, -14, 0, 14, h, R, sideC, { bh:8, bw:12 }); masonry(g, w, 0, 14, h, R, sideC, { bh:8, bw:12 });
    rect(g, -14, h - 48, 14, 48, o.inner ? shade(o.inner, -0.5) : '#2a2018'); rect(g, -14, h - 50, 14, 3, tb);
    // name board across the facade, under the windows
    const bx = 16, by = -31, bw = w - 32, bh = 17;
    rect(g, bx - 2, by + 2, bw + 4, bh, 'rgba(0,0,0,.35)');
    rrect(g, bx, by, bw, bh, 3); g.fillStyle = o.signBg || '#2a1a10'; g.fill(); g.strokeStyle = '#c9a54a'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = lit ? (o.signFg || '#f0d890') : '#8a7a60'; g.font = 'bold 9px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(locName(id), bx + bw / 2, by + bh / 2 + 0.5);
    rect(g, bx - 1, by - 2, bw + 2, 2.4, '#eef2fa');
    for (const x of [bx + 5, bx + bw - 5]) circ(g, x, by + bh / 2, 1.2, '#c9a54a');
  }
  // Shelf of sweet jars (Honeydukes).
  function sweetShelf(g, x, y, n, fill, R) {
    rect(g, x, y, n * 11, 2.2, '#8a5a3a');
    const cols = ['#e8506a', '#f0c040', '#6ac8e8', '#9a5ad8', '#5ad88a', '#f08a3a', '#ffffff', '#c83a8a'];
    for (let i = 0; i < n; i++) {
      if (R() > fill) continue;
      const jx = x + i * 11 + 1.5, jh = 7 + R() * 3, c = cols[Math.floor(R() * cols.length)];
      if (R() < 0.3) { rect(g, jx, y - 6, 8, 6, c); rect(g, jx, y - 6, 8, 1.4, '#fff8e0'); continue; } // box (Bertie Bott's / Chocolate Frogs)
      rect(g, jx, y - jh, 8, jh, 'rgba(220,240,255,.35)');
      for (let k = 0; k < 7; k++) circ(g, jx + 1.5 + R() * 5, y - 1.5 - R() * (jh - 3), 1.1, cols[(k + i) % cols.length]);
      rect(g, jx + 1, y - jh - 1.6, 6, 1.8, c);
    }
  }
  DEF.mezesfalas = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      // striped wallpaper
      rect(g, 0, 0, w, h, lit ? '#e8b8c8' : '#7a6a6e');
      for (let x = 0; x < w; x += 10) rect(g, x, 0, 4, h, lit ? '#f4d0dc' : '#86767a');
      if (!lit) for (let i = 0; i < 5; i++) poly(g, [20 + i * 34, 0, 30 + i * 34, 0, 26 + i * 34, 10 + R() * 20], '#5a4e50'); // peeling
      floorBoards(g, 0, h - 10, w, 10, R, lit ? '#7a4a2e' : '#4a3a2e');
      rect(g, 0, h - 44, w, 34, lit ? '#a8507a' : '#5a4a50'); rect(g, 0, h - 44, w, 2, lit ? '#d878a0' : '#6a5a60');
      const fill = [0.1, 0.55, 0.95, 1][lv];
      for (let r = 0; r < 4; r++) sweetShelf(g, 8, 30 + r * 24, 15, fill, R);
      if (lv >= 2) { // sugar quills, lollipops
        for (let i = 0; i < 5; i++) { line(g, w - 30 + i * 3, h - 58, w - 31 + i * 3, h - 72, '#f4ecd8', 1.2); }
        for (let i = 0; i < 3; i++) { const x = 20 + i * 16; line(g, x, 4, x, 14, '#e8e0d0', 0.6); circ(g, x, 17, 4, ['#e8506a', '#6ac8e8', '#f0c040'][i]); g.strokeStyle = '#fff'; g.lineWidth = 0.8; g.beginPath(); g.arc(x, 17, 2.4, 0, 4.5); g.stroke(); }
      }
      if (lv >= 3) { g.strokeStyle = '#e8506a'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(0, 4); for (let x = 0; x <= w; x += 10) g.lineTo(x, 4 + (x / 10 % 2) * 5); g.stroke(); for (let x = 5; x < w; x += 20) circ(g, x, 9, 2, '#f0c040'); }
      if (lit) lightPool(g, w / 2, 30, 110, 'rgba(255,210,170,.5)', 0.3 + lv * 0.1);
      roomShade(g, w, h, 0.32);
      if (!lit) dusty(g, w, h, R, 0.5);
      shopShell(g, 'mezesfalas', lv, w, h, R, { facade:lit ? '#d8a0a8' : '#8a7276', roof:'#4a3a4a', chimney:w - 40, curtain:'#c83a6a', signBg:'#6a1a3a', signFg:'#ffd8e8', inner:'#e8b8c8',
        upper:(g2, x, y) => { for (let i = 0; i < 4; i++) circ(g2, x + 6 + i * 5, y + 30, 2.4, ['#e8506a', '#f0c040', '#6ac8e8', '#9a5ad8'][i]); } });
    },
    front(g, lv, w, h) {
      if (lv < 1) return;
      const x0 = 96, x1 = 168, ty = h - FYB - 14;
      rect(g, x0, ty, x1 - x0, 3, '#7a4a2a'); rect(g, x0 + 2, ty + 3, x1 - x0 - 4, h - ty - 4, '#a8507a');
      rect(g, x0 + 6, ty + 6, x1 - x0 - 12, 10, 'rgba(220,240,255,.4)');
      for (let i = 0; i < 9; i++) circ(g, x0 + 10 + i * 6.5, ty + 12, 1.8, ['#e8506a', '#f0c040', '#6ac8e8', '#5ad88a', '#9a5ad8'][i % 5]);
      if (lv >= 2) { rect(g, x0 + 4, ty - 7, 10, 7, '#7a3aa8'); rect(g, x0 + 4, ty - 7, 10, 1.6, '#e8c46a'); rect(g, x1 - 18, ty - 9, 7, 9, 'rgba(220,240,255,.5)'); }
    },
    fx(g, lv, t, w, h) {
      if (lv >= 2) for (let i = 0; i < 4; i++) { const a = 0.5 + 0.5 * Math.sin(t * 2 + i * 1.7); if (a > 0.6) star4(g, 20 + i * 40, 22 + (i % 2) * 24, 2 * a, '#fff6d0'); }
      if (lv >= 3) { // Chocolate Frogs hop along the counter
        const ty = h - FYB - 14;
        for (let i = 0; i < 2; i++) {
          const u = ((t * 0.35 + i * 0.5) % 1), x = 100 + u * 64, hop = Math.abs(Math.sin(u * Math.PI * 5)) * 7;
          ell(g, x, ty - 2 - hop, 2.6, 1.8, '#5a3018'); circ(g, x + 1.8, ty - 3.4 - hop, 1.2, '#6a3a1e'); circ(g, x + 2.2, ty - 4 - hop, 0.4, '#f0e0b0');
        }
      }
    },
    fxf(g, lv, t) {
      if (lv >= 1) for (let i = 0; i < 6; i++) { const u = ((t * 0.08 + i / 6) % 1); puff(g, 146 + u * 14 + Math.sin(u * 6 + i) * 4, -196 - u * 90, 4 + u * 14, '#9a9aa8', (1 - u) * 0.35); }
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      out.push(P(LOOKS.flume, { x:132, back:true, beh:'route', speed:10, route:[[132, 'talk', 3, 5, -1], [150, 'reach', 1.5, 2.5, 1, 'sweets'], [112, 'stand', 2, 3, -1]] }));
      if (lv >= 2) {
        out.push(P(S_(81), { x:30, beh:'route', rnd:true, enterFrom:'L', route:[[30, 'reach', 2, 3, -1], [60, 'stand', 1.5, 3, 1, 'sweets'], [86, 'talk', 2, 3, 1]] }));
        out.push(P(S_(82, 'hu'), { x:70, beh:'wander', xa:16, xb:90, idle:['stand', 'reach'] }));
      }
      if (lv >= 3) out.push(P(S_(83, 'gr'), { x:50, beh:'fix', pose:'wave', face:1, levitate:true, prop:'sweets' })); // Fizzing Whizzbees
      return out;
    },
  };

  DEF.haromsepru = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      rect(g, 0, 0, w, h, lit ? '#c8a878' : '#6a6050');
      for (let i = 0; i < 40; i++) { g.globalAlpha = 0.08; rect(g, R() * w, R() * h * 0.6, 6, 3, '#5a3a1a'); }
      g.globalAlpha = 1;
      beams(g, w, R, lit ? '#4a2e1a' : '#3a2e22', 4);
      plankWall(g, 0, h - 54, w, 44, R, lit ? '#6a4024' : '#3e3024', true);
      floorBoards(g, 0, h - 10, w, 10, R, lit ? '#6a4228' : '#3e3226');
      // bottle shelves behind the bar, barrels with taps
      for (let r = 0; r < 2; r++) {
        rect(g, 6, 34 + r * 20, 64, 2, '#4a2e1a');
        for (let i = 0; i < 9; i++) if (lit || R() < 0.2) { const c = ['#3a6a3a', '#7a2a2a', '#c8a04a', '#3a3a6a'][(i + r) % 4]; rect(g, 9 + i * 7, 22 + r * 20, 3.6, 12, c); rect(g, 9.8 + i * 7, 19 + r * 20, 2, 3, c); }
      }
      for (const x of [14, 36]) { ell(g, x, h - 64, 9, 11, lit ? '#7a4a22' : '#4a3a2a'); rect(g, x - 9, h - 68, 18, 1.4, '#3a3a3a'); rect(g, x - 9, h - 60, 18, 1.4, '#3a3a3a'); }
      // fireplace (right)
      masonry(g, w - 46, h - 64, 40, 54, R, '#7a6a5a', { bh:7, bw:10 }); rect(g, w - 38, h - 44, 24, 34, '#1a1210'); rect(g, w - 50, h - 66, 48, 5, '#5a3a22');
      if (lv >= 3) { // holly garland, Christmas tree with baubles
        g.strokeStyle = '#2a6a2a'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 12); for (let x = 0; x <= w; x += 22) g.quadraticCurveTo(x + 11, 22, x + 22, 12); g.stroke();
        for (let x = 11; x < w; x += 22) circ(g, x, 17, 1.6, '#d82a2a');
        poly(g, [w - 70, h - 12, w - 58, h - 62, w - 46, h - 12], '#1e5a2a'); poly(g, [w - 66, h - 30, w - 58, h - 70, w - 50, h - 30], '#2a6a32');
        for (let i = 0; i < 7; i++) circ(g, w - 64 + (i * 5) % 12, h - 20 - i * 6, 1.6, ['#d82a2a', '#e8c46a', '#3a8ad8'][i % 3]);
        star4(g, w - 58, h - 70, 3, '#ffe070');
      }
      if (lit) { lightPool(g, w - 26, h - 30, 80, 'rgba(255,150,70,.6)', 0.5); lightPool(g, w / 2, 40, 110, 'rgba(255,200,130,.5)', 0.3 + lv * 0.1); }
      roomShade(g, w, h, 0.35);
      if (!lit) { // chairs upside down on the tables
        for (const x of [100, 146]) { rect(g, x - 12, h - 30, 24, 2.4, '#4a3424'); rect(g, x - 1, h - 28, 2.4, 18, '#3a2a1e'); rect(g, x - 8, h - 42, 2, 12, '#4a3424'); rect(g, x + 6, h - 42, 2, 12, '#4a3424'); rect(g, x - 9, h - 32, 18, 2, '#4a3424'); }
        dusty(g, w, h, R, 0.5);
      }
      shopShell(g, 'haromsepru', lv, w, h, R, { facade:lit ? '#a89070' : '#5e544a', roof:'#3a3440', chimney:30, curtain:'#2a6a3a', signBg:'#3a2010', inner:'#c8a878',
        upper:(g2, x, y) => { line(g2, x + 4, y + 26, x + 22, y + 8, '#5a3a1a', 1.4); line(g2, x + 8, y + 28, x + 24, y + 12, '#5a3a1a', 1.4); } });
    },
    front(g, lv, w, h) {
      // bar counter (left) and the tables
      const ty = h - FYB - 15;
      rect(g, 4, ty, 70, 3, '#5a3418'); plankWall(g, 6, ty + 3, 66, h - ty - 4, rng(5), '#6a3e1e', true);
      if (lv >= 1) { rect(g, 44, ty - 12, 2, 12, '#b8902a'); rect(g, 41, ty - 13, 8, 2, '#d8b04a'); rect(g, 56, ty - 12, 2, 12, '#b8902a'); rect(g, 53, ty - 13, 8, 2, '#d8b04a'); }
      if (lv >= 1) for (const x of [100, 146]) {
        rect(g, x - 14, ty + 3, 28, 2.6, '#6a4022'); rect(g, x - 1.5, ty + 5.6, 3, h - ty - 7, '#4a2e1a'); rect(g, x - 7, h - 3, 14, 2, '#4a2e1a');
        rect(g, x - 6, ty - 1, 3.4, 4, '#c8882a'); rect(g, x - 6.2, ty - 1.8, 3.8, 1.4, '#fff6e0');
        if (lv >= 2) { rect(g, x + 4, ty - 1, 3.4, 4, '#c8882a'); rect(g, x + 3.8, ty - 1.8, 3.8, 1.4, '#fff6e0'); }
      }
    },
    fx(g, lv, t, w, h) {
      if (lv < 1) return;
      glow(g, w - 26, h - 22, 20, '#ff8a30', 0.55); flame(g, w - 32, h - 11, 6, 11, t, 3); flame(g, w - 22, h - 11, 6, 13, t, 5);
      if (lv >= 1) for (let i = 0; i < 6; i++) { const u = ((t * 0.09 + i / 6) % 1); puff(g, 38 + u * 12 + Math.sin(u * 5 + t) * 4, -196 - u * 100, 4 + u * 16, '#9a9aa8', (1 - u) * 0.4); }
    },
    fxf(g, lv, t, w, h) {
      if (lv < 2) return;
      const ty = h - FYB - 15;
      for (const x of [94, 140, 104, 150].slice(0, lv >= 3 ? 4 : 2)) for (let p = 0; p < 2; p++) { const u = (t * 0.5 + p / 2 + x * 0.01) % 1; puff(g, x - 4.4 + Math.sin(u * 5) * 1.5, ty - 4 - u * 12, 1.4 + u * 2.6, '#f4f0e8', (1 - u) * 0.45); }
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      if (lv === 1) out.push(P(LOOKS.rosmerta, { x:34, back:true, beh:'route', speed:12, route:[[34, 'wipe', 3, 5, 1, 'rag'], [50, 'pour', 2, 3, 1, 'mug']] }));
      else out.push(P(LOOKS.rosmerta, { x:34, back:true, beh:'route', speed:16, route:[[50, 'pour', 2, 3, 1, 'mug'], [88, 'serve', 2, 3, 1, 'tray'], [134, 'serve', 2, 3, 1, 'tray'], [30, 'wipe', 2, 4, 1, 'rag']] }));
      out.push(P(LOOKS.patron, { x:108, back:true, beh:'fix', pose:'drink', prop:'mug', face:-1 }));
      if (lv >= 2) {
        out.push(P(S_(91, 'gr'), { x:154, back:true, beh:'fix', pose:'sittalk', face:-1 }));
        out.push(P(LOOKS.witch, { x:136, back:true, beh:'fix', pose:'drink', prop:'mug', face:1 }));
      }
      if (lv >= 3) {
        out.push(P(S_(92, 'ho'), { x:92, back:true, beh:'fix', pose:'eat', face:1 }));
        out.push(P(LOOKS.wizard, { x:86, beh:'wander', xa:84, xb:170, idle:['talk', 'stand'], prop:'mug' }));
      }
      return out;
    },
  };

  // Post office: owls on colour-coded perches (by delivery speed), parcels, scales.
  const POST_OWLS = [];
  { const kinds = ['tiny', 'brown', 'barn', 'tawny', 'grey', 'snowy'];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 7; i++) POST_OWLS.push([92 + i * 12 + (r % 2) * 5, 36 + r * 26, kinds[(r * 2 + Math.floor(i / 3)) % 6]]); }
  const POST_N = [0, 5, 12, 20];
  DEF.posta = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      rect(g, 0, 0, w, h, lit ? '#8a96a8' : '#545a64');
      for (let x = 0; x < w; x += 16) rect(g, x, 0, 1, h, 'rgba(0,0,0,.1)');
      floorBoards(g, 0, h - 10, w, 10, R, lit ? '#6a4a30' : '#40342a');
      // pigeonholes with letters (left)
      rect(g, 8, 20, 54, 52, '#4a3220');
      for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) { rect(g, 10 + c * 10.4, 22 + r * 10, 9, 8.6, '#2a1c12'); if (lit && R() < 0.6) rect(g, 11 + c * 10.4, 25 + r * 10, 7, 5, R() < 0.5 ? '#f4ecd8' : '#d8c8a0'); }
      // perches (colour-coded tags)
      const tags = ['#d83a3a', '#e8a83a', '#3a9a5a'];
      for (let r = 0; r < 3; r++) { rect(g, 84, 36 + r * 26, 92, 2.4, lv ? '#6a4a2a' : '#4a3a2a'); rect(g, 80, 30 + r * 26, 4, 10, tags[r]); }
      if (lv >= 2) for (let i = 0; i < 6; i++) { const s = 6 + R() * 6; rect(g, 10 + (i % 3) * 14, h - 10 - s - Math.floor(i / 3) * 9, s + 4, s, '#a8865a'); }
      if (lit) lightPool(g, w / 2, 30, 110, 'rgba(255,230,180,.45)', 0.3 + lv * 0.08);
      roomShade(g, w, h, 0.32);
      if (!lit) { for (let i = 0; i < 16; i++) { g.save(); g.translate(R() * w, h - 3 - R() * 6); g.rotate(R() * 3); ell(g, 0, 0, 2.4, 0.7, 'rgba(220,210,190,.6)'); g.restore(); } dusty(g, w, h, R, 0.5); }
      shopShell(g, 'posta', lv, w, h, R, { facade:lit ? '#7a8aa0' : '#4e5460', roof:'#2e3442', chimney:null, curtain:'#2a3a6a', signBg:'#1a2a4a', signFg:'#d8e4ff', inner:'#8a96a8',
        upper:(g2, x, y) => { circ(g2, x + 13, y + 26, 5, '#4a3a2a'); circ(g2, x + 13, y + 19, 4, '#4a3a2a'); } });
    },
    front(g, lv, w, h) {
      if (lv < 1) return;
      const ty = h - FYB - 15, x0 = 78, x1 = 150;
      rect(g, x0, ty, x1 - x0, 3, '#5a3a22'); plankWall(g, x0 + 2, ty + 3, x1 - x0 - 4, h - ty - 4, rng(9), '#4a3424', true);
      // brass scales and a parcel
      line(g, 100, ty, 100, ty - 10, '#b8902a', 1); line(g, 92, ty - 10, 108, ty - 10, '#b8902a', 1);
      line(g, 92, ty - 10, 92, ty - 6, '#b8902a', 0.5); line(g, 108, ty - 10, 108, ty - 7, '#b8902a', 0.5);
      ell(g, 92, ty - 5.6, 3.4, 0.9, '#b8902a'); ell(g, 108, ty - 6.6, 3.4, 0.9, '#b8902a');
      rect(g, 105, ty - 10.4, 6, 3.6, '#a8865a');
      if (lv >= 2) { rect(g, 124, ty - 8, 12, 8, '#a8865a'); line(g, 130, ty - 8, 130, ty, '#6a4a2a', 0.6); }
    },
    fx(g, lv, t, w, h, sim) {
      for (let i = 0; i < POST_N[lv]; i++) { const [x, y, k] = POST_OWLS[i]; if (lv >= 2 && i === 3 && (t % 11) / 11 > 0.25) continue; drawOwl(g, x, y, k, t, i * 0.9, sim.S, 0); }
      if (lv >= 2) { // owls fly out of the door with letters and come back
        for (let j = 0; j < (lv >= 3 ? 2 : 1); j++) {
          const u = ((t + j * 5.5) % 11) / 11;
          if (u < 0.25) continue;
          const v = (u - 0.25) / 0.75;
          let x, y;
          if (v < 0.5) { const k = v / 0.5; x = lerp(126, -160, k); y = lerp(36, -40, k) - Math.sin(k * Math.PI) * 30; }
          else { const k = (v - 0.5) / 0.5; x = lerp(-160, 126, k); y = lerp(-40, 36, k) - Math.sin(k * Math.PI) * 50 - 60 * (1 - Math.abs(k - 0.5) * 2); }
          drawFlyingOwl(g, x, y, j ? 'barn' : 'brown', t * 15, v < 0.5 ? -1 : 1, sim.S, v < 0.5);
        }
      }
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      out.push(P(LOOKS.clerk, { x:114, back:true, beh:'route', speed:10, route:[[114, 'talk', 3, 5, -1], [92, 'reach', 1.5, 2.5, -1, 'letter'], [130, 'stand', 2, 3, 1, 'parcel']] }));
      if (lv >= 2) out.push(P(S_(101), { x:40, beh:'route', enterFrom:'L', route:[[64, 'talk', 3, 5, 1, 'parcel'], [30, 'reach', 2, 3, -1, 'letter'], [50, 'stand', 1.5, 2.5, 1]] }));
      if (lv >= 3) out.push(P(LOOKS.witch, { x:20, beh:'wander', xa:14, xb:70, idle:['stand', 'talk'], prop:'letter' }));
      return out;
    },
  };

  // Hog's Head: dim and grimy, Aberforth behind the bar, goats, hooded customers, Ariana's portrait over the mantel.
  DEF.szarnyasvadkan = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      plankWall(g, 0, 0, w, h, R, lit ? '#4a3a2a' : '#2e2620', true);
      for (let i = 0; i < 50; i++) { g.globalAlpha = 0.12; circ(g, R() * w, R() * h, 2 + R() * 6, '#1a1208'); }
      g.globalAlpha = 1;
      beams(g, w, R, '#2a1e14', 3);
      // dirty floor with sawdust
      rect(g, 0, h - 10, w, 10, lit ? '#4a3a28' : '#2e2820');
      for (let i = 0; i < 60; i++) rect(g, R() * w, h - 10 + R() * 9, 1.4, 0.6, 'rgba(200,170,110,.35)');
      // grimy little window
      rect(g, 66, 26, 30, 26, '#2a1e14'); rect(g, 68, 28, 26, 22, lit ? '#4a5a5a' : '#1e2228'); rect(g, 68, 28, 26, 22, 'rgba(90,80,50,.45)'); line(g, 81, 28, 81, 50, '#2a1e14', 1.2); line(g, 68, 39, 94, 39, '#2a1e14', 1.2);
      // fireplace (left) with Ariana's portrait above
      masonry(g, 6, h - 56, 42, 46, R, '#4e4840', { bh:7, bw:10 }); rect(g, 14, h - 40, 26, 30, '#100c0a'); rect(g, 2, h - 60, 50, 5, '#3a2a1a');
      if (lv >= 1) {
        const px = 12, py = h - 118, pg = lv >= 3;
        rect(g, px - 3, py - 3, 36, 50, '#8a6a2a'); rect(g, px, py, 30, 44, pg ? '#3a4a3a' : '#2a342a');
        circ(g, px + 15, py + 16, 6, '#f0d8c0'); g.fillStyle = '#b89a6a'; g.beginPath(); g.arc(px + 15, py + 15, 6.6, Math.PI * 0.9, Math.PI * 2.1); g.fill();
        rect(g, px + 13, py + 18, 4, 3, '#f0d8c0'); poly(g, [px + 8, py + 44, px + 10, py + 24, px + 20, py + 24, px + 22, py + 44], '#5a7aa8');
        circ(g, px + 13.4, py + 16, 0.6, '#2a2a2a'); circ(g, px + 16.6, py + 16, 0.6, '#2a2a2a');
      }
      // bar (right) shelves with dusty bottles
      rect(g, w - 70, 30, 64, 2, '#2a1e14'); rect(g, w - 70, 52, 64, 2, '#2a1e14');
      for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) if (R() < (lit ? 0.8 : 0.3)) rect(g, w - 66 + i * 7.6, 18 + r * 22, 3.4, 12, ['#3a4a2a', '#4a2a2a', '#5a4a2a'][(i + r) % 3]);
      if (lv >= 2) { // boar's head trophy
        ell(g, w / 2 + 10, 20, 9, 7, '#4a3020'); poly(g, [w / 2 + 17, 18, w / 2 + 24, 22, w / 2 + 16, 24], '#5a3a26'); line(g, w / 2 + 18, 23, w / 2 + 21, 19, '#e8e0c8', 1); circ(g, w / 2 + 12, 17, 0.8, '#c82a2a');
      }
      if (lit) lightPool(g, w / 2, h - 30, 70, 'rgba(255,170,90,.45)', 0.15 + lv * 0.1);
      roomShade(g, w, h, 0.5);
      g.fillStyle = `rgba(10,8,6,${lit ? 0.22 : 0.62})`; g.fillRect(0, 0, w, h);
      if (!lit) { cobweb(g, 0, 0, 1, 1, 30, 0.6); cobweb(g, w, 0, -1, 1, 34, 0.6); cobweb(g, 66, 26, 1, 1, 12, 0.5); }
      shopShell(g, 'szarnyasvadkan', lv, w, h, R, { facade:lit ? '#5a5248' : '#3a3632', roof:'#2a2a30', chimney:w - 44, curtain:'#3a3020', signBg:'#1a1410', signFg:'#d8c8a8', side:'#4a4640', inner:'#3a2e22',
        upper:(g2, x, y) => { rect(g2, x, y, 26, 40, 'rgba(40,30,20,.55)'); } });
      // the boar's head sign hangs over the name board
      rect(g, w / 2 - 9, -52, 18, 16, '#e8e0d0'); ell(g, w / 2 - 1, -44, 6, 4.8, '#5a3a26'); poly(g, [w / 2 + 4, -46, w / 2 + 9, -43, w / 2 + 4, -41], '#5a3a26'); line(g, w / 2 + 5, -42, w / 2 + 7, -46, '#e8e0c8', 0.8); circ(g, w / 2 - 2, -45, 0.6, '#c82a2a'); line(g, w / 2 - 6, -36, w / 2 - 6, -33, '#8a1a1a', 0.8);
    },
    front(g, lv, w, h) {
      const ty = h - FYB - 15;
      rect(g, w - 76, ty, 72, 3, '#2a1e14'); plankWall(g, w - 74, ty + 3, 68, h - ty - 4, rng(17), '#3a2a1c', true);
      if (lv >= 2) for (const x of [70, 106]) {
        rect(g, x - 12, ty + 3, 24, 2.4, '#3a2a1a'); rect(g, x - 1.4, ty + 5.4, 2.8, h - ty - 7, '#2a1e14');
        rect(g, x - 2, ty - 2, 3, 5, '#e8dcc0');
      }
    },
    fx(g, lv, t, w, h) {
      if (lv >= 1) { glow(g, 27, h - 20, 16, '#ff7a30', 0.4); flame(g, 24, h - 11, 5, 8, t, 2); flame(g, 31, h - 11, 5, 9, t, 4); }
      if (lv >= 2) for (const x of [70, 106]) { glow(g, x - 0.5, h - FYB - 20, 8, '#ffb050', 0.5); flame(g, x - 0.5, h - FYB - 17, 1.8, 4, t, x); }
      if (lv >= 3) { // the portrait glows: the passage to the castle is open
        glow(g, 27, h - 96, 34, '#ffe8a0', 0.3 + 0.12 * Math.sin(t * 2));
        for (let i = 0; i < 4; i++) { const u = (t * 0.3 + i / 4) % 1; star4(g, 14 + i * 8, h - 70 - u * 50, 1.6 * (1 - u), '#fff4c0'); }
      }
      if (lv >= 1) for (let i = 0; i < 5; i++) { const u = ((t * 0.07 + i / 5) % 1); puff(g, w - 36 + u * 10, -196 - u * 90, 4 + u * 14, '#7a7a84', (1 - u) * 0.35); }
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      out.push(P(LOOKS.aberforth, { x:w0('szarnyasvadkan') - 40, back:true, beh:'route', speed:9, route:[[w0('szarnyasvadkan') - 40, 'wipe', 4, 7, -1, 'rag'], [w0('szarnyasvadkan') - 60, 'stand', 2, 3, -1], [w0('szarnyasvadkan') - 24, 'reach', 1.5, 2.5, 1]] }));
      out.push({ k:'goat', x:60, beh:'wander', xa:20, xb:110, idle:['stand', 'stand'], speed:9 });
      if (lv >= 2) {
        out.push(P(LOOKS.hooded, { x:60, back:true, beh:'fix', pose:'drink', prop:'mug', face:1 }));
        out.push(P(LOOKS.hooded, { x:116, back:true, beh:'fix', pose:'sit', face:-1 }));
      }
      if (lv >= 3) out.push({ k:'goat', x:90, beh:'wander', xa:40, xb:100, idle:['stand'], speed:7 });
      return out;
    },
  };

  /* ----- v2.1 rooms: Lumpsluck bájitallabora (Astronomy Tower, 2nd floor), Pálcaműhely (Hogsmeade), Hagrid karámja ----- */
  // Slughorn's potions study: brass cauldrons, velvet drapes, photographs of famous former students, Francis the goldfish.
  const SLUG_CAUL = { 1:[[120, '#7ad86a']], 2:[[104, '#7ad86a'], [190, '#b86ae8', 0.8]], 3:[[104, '#ffd24a', 1.1, true], [190, '#b86ae8', 0.8]] };
  function jarShelf(g, x, y, n, fill, R, lit) {
    const jarC = ['#6a8a3a', '#8a3a5a', '#3a6a8a', '#a8883a', '#5a3a2a', '#c8a03a', '#3a8a7a'];
    rect(g, x, y, n * 9, 2.2, lit ? '#5a3a22' : '#3a2a1e');
    for (let i = 0; i < n; i++) if (R() < fill) {
      const jh = 6 + R() * 5, c = jarC[Math.floor(R() * jarC.length)];
      rect(g, x + i * 9 + 1.5, y - jh, 6, jh, c); rect(g, x + i * 9 + 1.5, y - jh, 6, 1.4, 'rgba(255,255,255,.25)'); rect(g, x + i * 9 + 2, y - jh - 1.6, 5, 1.6, '#3a2a1a');
    }
  }
  DEF.lumpsluck = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      stoneShell(g, w, h, R, { wall:lit ? '#4a4050' : '#2e2a32', floor:'wood', floorC:lit ? '#5a3a24' : '#3a2e24', bh:10, bw:20 });
      if (lit) { // green damask panel and a dark oak wainscot
        rect(g, 8, 12, w - 16, h - 60, lv >= 2 ? '#24402e' : '#2a3a30');
        for (let y = 18; y < h - 52; y += 12) for (let x = 14 + ((y / 12) % 2) * 6; x < w - 12; x += 12) poly(g, [x, y - 3, x + 3, y, x, y + 3, x - 3, y], 'rgba(200,180,110,.13)');
        rect(g, 0, h - 48, w, 36, '#3a2418'); rect(g, 0, h - 48, w, 2.4, '#6a4428');
        for (let x = 10; x < w; x += 30) { rect(g, x, h - 44, 24, 28, '#432a1c'); rect(g, x, h - 44, 24, 1, 'rgba(255,220,160,.12)'); }
      }
      // ingredient shelves (left) and the store cupboard (right)
      const f = [0.12, 0.55, 0.85, 1][lv];
      jarShelf(g, 14, 42, 7, f, R, lit); jarShelf(g, 14, 66, 7, f, R, lit); jarShelf(g, 14, 90, 7, f * 0.8, R, lit);
      rect(g, w - 44, 26, 34, h - 40, lit ? '#4a2e1c' : '#33261e'); rect(g, w - 42, 28, 14, h - 46, lit ? '#5a3a24' : '#3a2c22'); rect(g, w - 26, 28, 14, h - 46, lit ? '#5a3a24' : '#3a2c22');
      circ(g, w - 29, 80, 1.1, '#c9a54a'); circ(g, w - 25, 80, 1.1, '#c9a54a');
      if (lv >= 2) { // photographs of famous former students over the shelves, the fish bowl on its stand
        for (let i = 0; i < 5; i++) { const x = 84 + i * 22, y = 18 + (i % 2) * 6; rect(g, x - 1.5, y - 1.5, 15, 19, '#b8902a'); rect(g, x, y, 12, 16, ['#3a3424', '#2a3a3a', '#3a2a2a'][i % 3]); circ(g, x + 6, y + 6, 2.6, '#d8b898'); rect(g, x + 3, y + 9, 6, 7, '#2a2a3a'); }
        const fx = w - 64, fy = h - 46;
        rect(g, fx - 1.2, fy, 2.4, 34, '#5a3a22'); rect(g, fx - 7, h - 13, 14, 2, '#5a3a22');
        circ(g, fx, fy - 8, 9, 'rgba(170,210,235,.32)'); rect(g, fx - 9, fy - 8, 18, 8, 'rgba(90,150,200,.35)');
        g.strokeStyle = 'rgba(220,240,255,.6)'; g.lineWidth = 0.8; g.beginPath(); g.arc(fx, fy - 8, 9, 0, TAU); g.stroke();
      }
      if (lv >= 2) { // the armchair by the fire (left) and its velvet cushion
        const ax = 34, ay = h - 12;
        rect(g, ax - 14, ay - 30, 28, 22, '#5a1e2a'); rect(g, ax - 18, ay - 18, 6, 16, '#4a1822'); rect(g, ax + 12, ay - 18, 6, 16, '#4a1822');
        rect(g, ax - 12, ay - 14, 24, 8, '#6a2432'); rect(g, ax - 14, ay - 30, 28, 2, 'rgba(255,200,200,.12)');
      }
      if (lv >= 3) { // velvet drapes with gold fringe, a chandelier and a box of crystallised pineapple
        for (const [x, s] of [[0, 1], [w, -1]]) {
          poly(g, [x, 0, x + s * 30, 0, x + s * 18, 40, x + s * 10, h - 40, x, h - 36], '#1f5a36');
          poly(g, [x + s * 4, 0, x + s * 12, 0, x + s * 9, h - 42, x + s * 5, h - 40], 'rgba(255,255,255,.07)');
          line(g, x + s * 18, 40, x + s * 30, 0, '#c9a03a', 1.4);
        }
        line(g, w / 2, 0, w / 2, 30, '#8a6a2a', 1); // the chandelier hangs below the crest
        rect(g, w / 2 - 22, 30, 44, 2.4, '#b8902a');
        for (let i = 0; i < 5; i++) { const x = w / 2 - 20 + i * 10; rect(g, x - 1, 24, 2, 6, '#f4ecd8'); }
        rect(g, 154, h - 52, 18, 7, '#e8c04a'); rect(g, 154, h - 52, 18, 1.4, '#fff4c0');
      }
      if (lit) { lightPool(g, 22, 34, 66, 'rgba(255,190,110,.5)', 0.45); lightPool(g, w - 22, 34, 66, 'rgba(255,190,110,.5)', 0.45); }
      if (lv >= 3) lightPool(g, w / 2, 26, 90, 'rgba(255,215,140,.55)', 0.4);
      if (lit) for (const [x, c] of SLUG_CAUL[lv]) lightPool(g, x, h - 26, 58, c, 0.2);
      roomShade(g, w, h, 0.5);
      if (!lit) { // a cold, empty room: a dented cauldron on its side and broken jars
        ell(g, 120, h - 17, 14, 9, '#5a4a2a'); ell(g, 108, h - 17, 4, 8, '#3a301e');
        for (let i = 0; i < 7; i++) rect(g, 160 + R() * 50, h - 13 - R() * 2, 2 + R() * 3, 1.4, 'rgba(150,170,130,.5)');
        cobweb(g, 0, 0, 1, 1, 26, 0.6); cobweb(g, w, 0, -1, 1, 22, 0.55);
        dusty(g, w, h, R, 0.66);
      }
    },
    front(g, lv, w, h) {
      if (lv < 1) return;
      for (const [x, , sc, felix] of SLUG_CAUL[lv]) { // brass cauldrons (the Felix Felicis one is gilded)
        const s = sc || 1, y = h - 7, body = felix ? '#c9a03a' : '#9a7a3a', rim = felix ? '#ffe9a0' : '#c8a050';
        rect(g, x - 2, y - 2, 4, 3, '#2a2420');
        g.fillStyle = body; g.beginPath(); g.ellipse(x, y - 13 * s, 15 * s, 12 * s, 0, 0, Math.PI); g.lineTo(x - 15 * s, y - 13 * s); g.fill();
        ell(g, x, y - 13 * s, 15 * s, 3.2 * s, rim);
        g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.ellipse(x - 6 * s, y - 8 * s, 4 * s, 6 * s, 0.3, 0, TAU); g.fill();
        for (const dx of [-10, 10]) line(g, x + dx * s, y - 4 * s, x + dx * 1.2 * s, y, '#5a4420', 1.6);
      }
      // the work table with scales and a stoppered flask
      const ty = h - FYF - 18, tx = 146;
      rect(g, tx, ty, 34, 3, '#5a3a22'); rect(g, tx + 2, ty + 3, 3, h - ty - 4, '#4a2e1a'); rect(g, tx + 29, ty + 3, 3, h - ty - 4, '#4a2e1a');
      line(g, tx + 10, ty, tx + 10, ty - 8, '#b8902a', 0.9); line(g, tx + 4, ty - 8, tx + 16, ty - 8, '#b8902a', 0.9);
      ell(g, tx + 4, ty - 4.4, 2.6, 0.8, '#b8902a'); ell(g, tx + 16, ty - 4.4, 2.6, 0.8, '#b8902a');
      if (lv >= 2) { rect(g, tx + 23, ty - 7, 4, 7, 'rgba(255,210,80,.75)'); rect(g, tx + 24, ty - 9, 2, 2, '#d8d0c0'); }
    },
    fx(g, lv, t, w, h) {
      if (lv >= 1) for (const x of [22, w - 22]) { // candle sconces
        rect(g, x - 3, 30, 6, 2, '#b8902a'); rect(g, x - 1, 24, 2, 6, '#f4ecd8');
        glow(g, x, 22, 16, '#ffb050', 0.5 + 0.08 * Math.sin(t * 8 + x)); flame(g, x, 24, 2.4, 5, t, x);
      }
      if (lv >= 2) { // Francis, the goldfish
        const fx = w - 64 + Math.sin(t * 0.9) * 5, fy = h - 56 + Math.sin(t * 1.7) * 1.5, d = Math.cos(t * 0.9) >= 0 ? 1 : -1;
        ell(g, fx, fy, 2.4, 1.4, '#ff8a2a'); poly(g, [fx - d * 2, fy, fx - d * 4.4, fy - 1.6, fx - d * 4.4, fy + 1.6], '#ffb04a');
      }
      if (lv >= 3) for (let i = 0; i < 5; i++) { const x = w / 2 - 20 + i * 10; glow(g, x, 22, 9, '#ffcf6a', 0.5 + 0.1 * Math.sin(t * 7 + i)); flame(g, x, 24, 1.6, 3.4, t, i); }
    },
    fxf(g, lv, t, w, h) {
      if (lv < 1) return;
      SLUG_CAUL[lv].forEach(([x, c, sc, felix], i) => {
        const s = sc || 1, y = h - 7;
        flame(g, x - 4, y - 1, 4, 6, t, i); flame(g, x + 3, y - 1, 4, 7, t, i + 2); glow(g, x, y - 2, 12, '#ff8a30', 0.4);
        ell(g, x, y - 13.4 * s, 13 * s, 2.4 * s, c);
        glow(g, x, y - 15 * s, 18 * s, c, 0.35 + 0.1 * Math.sin(t * 3 + i));
        for (let p = 0; p < 4; p++) { const u = ((t * 0.3 + p / 4 + i * 0.21) % 1); puff(g, x + Math.sin(u * 6 + p + t) * 5 * s, y - 16 * s - u * 60, (5 + u * 12) * s, c, (1 - u) * 0.35); }
        if (felix) for (let p = 0; p < 4; p++) { const u = (t * 0.6 + p / 4) % 1; star4(g, x + Math.sin(p * 2 + t) * 8, y - 18 - u * 36, 2 * (1 - u), '#fff3b0'); }
      });
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      out.push(P(LOOKS.slughorn, { x:120, back:true, beh:'route', rnd:true, speed:10, route:[[96, 'stir', 3, 5, 1, 'ladle'], [40, 'reach', 2, 3, -1, 'potion'], [158, 'talk', 2, 4, 1], [34, 'drink', 2, 4, 1, 'mug']] }));
      if (lv >= 2) out.push(P(S_(121, 'ma'), { x:174, back:true, beh:'fix', pose:'stir', face:1, prop:'ladle', dy:-1 }));
      if (lv >= 3) { // the Slug Club gathers
        out.push(P(S_(122, 'gr'), { x:60, beh:'fix', pose:'drink', prop:'mug', face:1 }));
        out.push(P(S_(123, 'ho'), { x:76, beh:'fix', pose:'talk', face:-1 }));
        out.push(P(S_(124, 'hu'), { x:214, beh:'route', rnd:true, speed:12, route:[[214, 'talk', 2, 4, -1], [140, 'stand', 2, 3, 1], [206, 'drink', 2, 3, -1, 'mug']] }));
      }
      return out;
    },
  };

  // Wand shop: narrow boxes stacked to the ceiling, the counter, a bench with wand cores, test sparks.
  const CORE_C = ['#e8eef8', '#ff8a3a', '#d84a3a'];   // unicorn hair, phoenix feather, dragon heartstring
  DEF.palcamuhely = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      plankWall(g, 0, 0, w, h, R, lit ? '#3e2c22' : '#2a221c', true);
      floorBoards(g, 0, h - 10, w, 10, R, lit ? '#5a3e28' : '#3a2e24');
      // box shelves from floor to ceiling (back wall, left two thirds)
      const fill = [0.25, 0.6, 0.9, 1][lv], boxC = ['#6a4a3a', '#8a7a6a', '#4a3a3a', '#5a4a5a', '#7a6a4a', '#3a3a4a'];
      for (let col = 0; col < 2; col++) {
        const x0 = 8 + col * 50;
        rect(g, x0 - 2, 8, 46, h - 22, lit ? '#2a1c14' : '#221a14');
        for (let r = 0; r < 22; r++) for (let i = 0; i < 4; i++) {
          if (R() > fill) continue;
          const bx = x0 + i * 10.5, by = 10 + r * 6;
          if (by > h - 18) continue;
          rect(g, bx, by, 9.6, 5, boxC[Math.floor(R() * boxC.length)]); rect(g, bx, by, 1.4, 5, 'rgba(255,240,210,.2)');
        }
        if (!lit) for (let i = 0; i < 6; i++) { const bx = x0 + R() * 36, by = h - 14 - R() * 4; rect(g, bx, by, 9.6, 4, '#3a2e26'); } // fallen boxes
      }
      if (lv >= 2) { // a rolling ladder and the wandmaker's bench with cores (unicorn hair, phoenix feather, dragon heartstring)
        line(g, 4, 6, 110, 6, '#8a6a3a', 1.4);
        line(g, 76, 6, 66, h - 12, '#7a5a32', 1.6); line(g, 86, 6, 76, h - 12, '#7a5a32', 1.6);
        for (let i = 1; i < 14; i++) { const u = i / 14; line(g, 76 - u * 10, 6 + u * (h - 18), 86 - u * 10, 6 + u * (h - 18), '#7a5a32', 1); }
        rect(g, 116, 46, 52, 2.4, '#5a3a22');
        CORE_C.forEach((c, i) => { const x = 122 + i * 16; rect(g, x - 4, 34, 8, 12, 'rgba(200,220,240,.3)'); rect(g, x - 4, 33, 8, 1.6, '#3a2a1a');
          if (i === 0) for (let k = 0; k < 3; k++) line(g, x - 2 + k * 2, 44, x - 1 + k * 2, 36, c, 0.6);
          else if (i === 1) { line(g, x, 45, x + 1, 36, c, 1); ell(g, x + 1, 38, 1.6, 3, c); } else { line(g, x - 2, 42, x + 2, 38, c, 1.2); line(g, x - 2, 38, x + 2, 42, c, 1); } });
      }
      if (lit) lightPool(g, w / 2, 26, 96, 'rgba(255,215,150,.5)', 0.3 + lv * 0.08);
      if (lv >= 2) lightPool(g, 138, 40, 44, 'rgba(255,170,90,.6)', 0.35);
      roomShade(g, w, h, 0.42);
      if (!lit) { cobweb(g, 0, 0, 1, 1, 22, 0.55); cobweb(g, w, 0, -1, 1, 20, 0.5); dusty(g, w, h, R, 0.6); }
      shopShell(g, 'palcamuhely', lv, w, h, R, { facade:lit ? '#6a5a7a' : '#46404e', roof:'#2e2a3a', chimney:30, curtain:'#4a2a6a', signBg:'#1e1430', signFg:'#e8dcff', inner:'#3e2c22',
        upper:(g2, x, y) => { line(g2, x + 6, y + 30, x + 20, y + 10, '#3b2615', 1.2); circ(g2, x + 20, y + 10, 1.4, '#fff6d0'); } });
      // a wand crossed over the name board
      line(g, 26, -40, 52, -46, '#3b2615', 1.6); circ(g, 52, -46, 1.2, '#fff6d0');
    },
    front(g, lv, w, h) {
      if (lv < 1) return;
      const ty = h - FYB - 15, x0 = 104, x1 = 170;
      rect(g, x0, ty, x1 - x0, 3, '#5a3a22'); plankWall(g, x0 + 2, ty + 3, x1 - x0 - 4, h - ty - 4, rng(21), '#4a3024', true);
      // an open wand box on the counter
      rect(g, 116, ty - 3, 16, 3, '#7a5a4a'); rect(g, 117, ty - 2.4, 14, 1.4, '#c8b8d8'); line(g, 118, ty - 2, 130, ty - 2.6, '#3b2615', 0.9);
      if (lv >= 2) { rect(g, 140, ty - 6, 10, 6, '#5a4a5a'); rect(g, 140, ty - 6, 10, 1.2, '#c9a54a'); rect(g, 152, ty - 4, 10, 4, '#6a4a3a'); }
    },
    fx(g, lv, t, w, h) {
      if (lv >= 1) for (let i = 0; i < 5; i++) { const u = ((t * 0.08 + i / 5) % 1); puff(g, 38 + u * 12 + Math.sin(u * 5 + t) * 4, -196 - u * 90, 4 + u * 14, '#8a8a98', (1 - u) * 0.35); }
      if (lv >= 2) glow(g, 138, 40, 12, '#ffb070', 0.3 + 0.08 * Math.sin(t * 3));
      if (lv >= 1) { const a = 0.5 + 0.5 * Math.sin(t * 1.3); if (a > 0.7) star4(g, 30 + Math.sin(t * 0.4) * 20, 30 + Math.cos(t * 0.3) * 30, 1.6 * a, '#fff6d0'); }
    },
    fxf(g, lv, t, w, h) {
      if (lv < 3) return;
      // a customer tries a wand: a burst of sparks every few seconds
      const u = (t % 3.2) / 3.2, x = 70, y = h - 40;
      if (u < 0.45) for (let i = 0; i < 9; i++) {
        const a = i * 0.7 + t, r = u * 70;
        star4(g, x + Math.cos(a) * r * 0.5 + 12, y - 8 + Math.sin(a) * r * 0.3 - u * 12, 2.2 * (1 - u / 0.45), ['#fff3b0', '#ffb070', '#c8e0ff'][i % 3]);
      }
      if (u < 0.45) glow(g, x + 12, y - 8, 22, '#ffd27a', 0.5 * (1 - u / 0.45));
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      out.push(P(LOOKS.wandsmith, { x:140, back:true, beh:'route', rnd:true, speed:11, route:[[140, 'talk', 3, 5, -1, 'wand'], [40, 'reach', 2, 3, -1], [96, 'look', 1.5, 3, -1], [130, 'stand', 2, 3, -1]] }));
      if (lv >= 2) out.push(P(S_(131, 'hu'), { x:96, beh:'route', enterFrom:'L', route:[[96, 'talk', 3, 5, 1], [60, 'stand', 2, 3, -1], [104, 'look', 2, 3, 1]] }));
      if (lv >= 3) out.push(P(S_(132, 'gr'), { x:70, beh:'fix', pose:'cast', face:1, prop:'wandglow' }));
      return out;
    },
  };

  // Hagrid's paddock: an open-fronted timber barn with a hay loft, the yard fence, Buckbeak, later a dragon egg.
  DEF.karam = {
    bake(g, lv, w, h, R) {
      const lit = lv >= 1;
      // the Forbidden Forest behind the barn
      for (const [dx, s] of [[-50, 112], [-14, 126], [30, 104], [96, 132], [146, 110], [190, 122], [226, 100]]) {
        poly(g, [dx - s * 0.26, h, dx, h - s - 20, dx + s * 0.26, h], '#0b1712'); poly(g, [dx - s * 0.19, h - s * 0.45, dx, h - s - 24, dx + s * 0.18, h - s * 0.45], '#0f1f18');
      }
      // left yard: drinking trough and fence; right yard: paddock fence
      rect(g, -70, h - 1, w + 160, 9, '#2a3a1e'); rect(g, -70, h - 1, w + 160, 2, '#3a5a2a');
      for (let x = -66; x < w + 88; x += 5) if (x < -2 || x > w + 2) line(g, x, h, x + 1, h - 3 - (Math.abs(x * 7) % 4), '#3a5a2a', 0.8);
      g.fillStyle = lit ? '#6a4a2a' : '#4a3a2a';
      for (let x = -64; x < -6; x += 13) { if (!lit && Math.abs(x) % 3 === 1) continue; g.fillRect(x, h - 18, 2.6, 18); }
      for (let x = w + 10; x < w + 88; x += 13) { if (!lit && x % 3 === 0) continue; g.fillRect(x, h - 18, 2.6, 18); }
      if (lit) { for (const y of [h - 15, h - 8]) { rect(g, -64, y, 58, 1.8, '#7a5a32'); rect(g, w + 10, y, 78, 1.8, '#7a5a32'); } }
      else { line(g, -64, h - 14, -30, h - 6, '#5a4a32', 1.6); line(g, w + 20, h - 12, w + 60, h - 3, '#5a4a32', 1.6); }
      // barn: plank walls, posts, hay loft
      plankWall(g, 0, 0, w, h, R, lit ? '#5a3e26' : '#3a3028', true);
      for (const x of [0, w / 2 - 3, w - 6]) { rect(g, x, 0, 6, h, lit ? '#3e2a18' : '#2e241c'); rect(g, x, 0, 1.4, h, 'rgba(255,230,180,.12)'); }
      rect(g, 0, 30, w, 5, '#3e2a18'); rect(g, 0, 30, w, 1.2, 'rgba(255,230,180,.15)');
      if (lit) for (let i = 0; i < (lv >= 2 ? 6 : 3); i++) { const x = 8 + i * 22; rect(g, x, 14, 20, 16, '#c8a84a'); rect(g, x, 14, 20, 1.6, '#e8cc6a'); line(g, x, 22, x + 20, 22, '#9a7a2a', 0.8); }
      // straw floor, stall partitions
      rect(g, 0, h - 10, w, 10, lit ? '#8a7a3a' : '#4a4030');
      for (let i = 0; i < 70; i++) { const x = R() * w; line(g, x, h - 1 - R() * 8, x + (R() - 0.5) * 6, h - 2 - R() * 8, lit ? '#c8aa5a' : '#6a5a3a', 0.6); }
      for (const x of [w / 3, 2 * w / 3]) { rect(g, x - 2, h - 40, 4, 30, lit ? '#4a3220' : '#33281e'); rect(g, x - 12, h - 40, 24, 3, lit ? '#5a3a22' : '#3a2e22'); }
      // tack on the wall: rope coil, bucket of dead ferrets (Buckbeak's favourite), a saddle-less bridle
      if (lit) {
        g.strokeStyle = '#b8a070'; g.lineWidth = 1.2; for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(24, 52, 6 - k, 8 - k, 0, 0, TAU); g.stroke(); }
        rect(g, 120, h - 22, 12, 12, '#6a6a70'); rect(g, 119, h - 23, 14, 2, '#8a8a90'); line(g, 124, h - 23, 122, h - 28, '#6a5a4a', 1.2);
      }
      // roof (gable) over the barn
      poly(g, [-22, 0, w / 2, -66, w + 22, 0], lit ? '#4a3626' : '#33281e');
      g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.8;
      for (let i = 1; i < 6; i++) { const y = -i * 11, k = (y + 66) / 66; g.beginPath(); g.moveTo(w / 2 - (w / 2 + 22) * k, y); g.lineTo(w / 2 + (w / 2 + 22) * k, y); g.stroke(); }
      rect(g, -24, -3, w + 48, 4, '#3a2618');
      // the name board under the gable
      rrect(g, w / 2 - 40, -28, 80, 14, 3); g.fillStyle = '#2a1a10'; g.fill(); g.strokeStyle = lv >= 3 ? '#e8c46a' : '#8a6a3a'; g.lineWidth = 1; g.stroke();
      g.fillStyle = lit ? '#f0d890' : '#8a7a60'; g.font = 'bold 8px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(locName('karam'), w / 2, -20.5);
      if (lv >= 2) { // a hippogriff weathervane and a lantern post in the right yard
        line(g, w / 2, -66, w / 2, -84, '#2a2a2a', 1.2); poly(g, [w / 2 - 8, -84, w / 2 + 6, -88, w / 2 + 10, -84, w / 2 - 2, -82], '#2a2a2a');
        rect(g, w + 50, h - 44, 2.4, 44, '#2a2018'); rect(g, w + 46, h - 52, 10, 9, '#2a2a2a'); rect(g, w + 47.4, h - 50.6, 7.2, 6, '#ffd27a');
      }
      if (lv >= 3) { // a dragon egg kept warm in a fire basket (right yard), bunting over the barn front
        rect(g, w + 66, h - 12, 16, 3, '#3a3a3a'); line(g, w + 68, h - 9, w + 66, h, '#3a3a3a', 1.2); line(g, w + 80, h - 9, w + 82, h, '#3a3a3a', 1.2);
        g.strokeStyle = '#c9a03a'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 4); for (let x = 0; x <= w; x += 25) g.quadraticCurveTo(x + 12.5, 12, x + 25, 4); g.stroke();
        for (let x = 6; x < w; x += 12.5) poly(g, [x - 3, 6 + Math.sin(x) * 1.5, x + 3, 6 + Math.sin(x) * 1.5, x, 12], ['#c83a2a', '#e8c04a', '#2a6a3a'][Math.floor(x / 12.5) % 3]);
      }
      if (lit) { lightPool(g, 40, 44, 60, 'rgba(255,180,100,.5)', 0.4); lightPool(g, w - 40, 44, 60, 'rgba(255,180,100,.5)', 0.4); }
      roomShade(g, w, h, 0.42);
      if (!lit) { cobweb(g, 6, 35, 1, 1, 18, 0.55); cobweb(g, w - 6, 35, -1, 1, 16, 0.5); g.fillStyle = 'rgba(6,8,14,.45)'; g.fillRect(0, 0, w, h); }
    },
    front(g, lv, w, h) {
      // drinking trough in the left yard (in front of the actors) and the low gate boards of the stalls
      rect(g, -54, h - 9, 30, 9, lv ? '#5a3e22' : '#3e3024'); rect(g, -52, h - 8, 26, 2.4, lv ? '#4a7aa0' : '#2a3038');
      if (lv >= 1) for (const x of [6, w - 30]) { rect(g, x, h - 16, 24, 2.4, '#5a3a22'); rect(g, x, h - 9, 24, 2.4, '#5a3a22'); }
    },
    fx(g, lv, t, w, h) {
      if (lv >= 1) for (const x of [40, w - 40]) { // lanterns on the posts inside
        line(g, x, 35, x, 40, '#2a2a2a', 0.8); rect(g, x - 3, 40, 6, 7, '#2a2a2a'); rect(g, x - 2, 41, 4, 5, '#ffd27a');
        glow(g, x, 44, 15, '#ffb050', 0.5 + 0.07 * Math.sin(t * 6 + x));
      }
      if (lv >= 2) glow(g, w + 51, h - 47, 22, '#ffb85a', 0.45 + 0.05 * Math.sin(t * 5));
      if (lv >= 3) { // the fire basket and the glowing egg
        flame(g, w + 71, h - 12, 4, 8, t, 1); flame(g, w + 77, h - 12, 4, 9, t, 3); glow(g, w + 74, h - 16, 20, '#ff7a30', 0.55);
        const wob = Math.sin(t * 5) * (Math.sin(t * 0.7) > 0.6 ? 0.25 : 0.02);
        ell(g, w + 74, h - 18, 5, 6.6, '#3a5a3a', wob); ell(g, w + 72.6, h - 20, 1.4, 2.2, 'rgba(200,255,200,.35)', wob);
      }
    },
    actors(lv) {
      const out = [];
      if (lv < 1) return out;
      out.push({ k:'hippo', x:w0('karam') / 2 + 4, beh:'fix', face:-1 });
      if (lv >= 2) {
        out.push(P(LOOKS.hagrid, { x:-30, beh:'route', speed:18, route:[[-30, 'tend', 3, 5, 1], [w0('karam') + 40, 'stand', 2, 4, -1], [40, 'carry', 2, 3, 1]] }));
        out.push({ k:'dog', x:-40, beh:'wander', xa:-60, xb:w0('karam') + 70, idle:['sit', 'stand'], speed:22 });
      }
      if (lv >= 3) {
        out.push({ k:'hippo', x:w0('karam') + 30, beh:'fix', face:1 });
        out.push(P(S_(141, 'gr'), { x:w0('karam') - 26, beh:'fix', pose:'wave', face:-1 })); // bowing to the hippogriff first
      }
      return out;
    },
  };

  /* =====================================================================================================
   * Backdrop: sky, mountains, lake, ground cross-section, castle shell, staircase hall, corridor, tunnel,
   * Hogsmeade back rows. Drawn in world coords; the caller clips to a tile and bakes it.
   * ===================================================================================================== */
  const STARS = (() => { const R = rng(4242), a = []; for (let i = 0; i < 900; i++) a.push([-160 + R() * 3040, -300 + R() * 1200 * Math.pow(R(), 0.6), 0.5 + Math.pow(R(), 4) * 1.8, 0.3 + R() * 0.7, R() < 0.15]);
    const R2 = rng(4343); for (let i = 0; i < 125; i++) a.push([2880 + R2() * 420, -300 + R2() * 1200 * Math.pow(R2(), 0.6), 0.5 + Math.pow(R2(), 4) * 1.8, 0.3 + R2() * 0.7, R2() < 0.15]); return a; })();
  const MOON = { x:210, y:40, r:42 };
  function ridge(seed, x0, x1, base, amp, step) { const R = rng(seed), pts = []; let y = base; for (let x = x0; x <= x1 + step; x += step) { y = clamp(y + (R() - 0.5) * amp, base - amp * 2.2, base + amp * 0.6); pts.push(x, y); } return pts; }
  const RIDGE1 = ridge(11, -160, 3300, 840, 34, 40), RIDGE2 = ridge(23, -160, 3300, 930, 22, 30);
  const PINES = (() => { const R = rng(77), a = []; for (let x = 1440; x < 1900; x += 9 + R() * 10) a.push([x, 60 + R() * 70]); for (let x = 330; x < 350; x += 12) a.push([x, 40]);
    const R2 = rng(78); for (let x = 2930; x < 3300; x += 8 + R2() * 9) a.push([x, 70 + R2() * 80]); return a; })();
  const BGHOUSES = (() => { const R = rng(91), a = []; for (let x = 1860; x < 2900; x += 46 + R() * 40) a.push([x, 40 + R() * 34, 150 + R() * 90]); return a; })();
  const DISTANT = [[470, 300, 60], [640, 250, 46], [820, 200, 40], [1080, 230, 54], [1260, 180, 36], [760, 330, 90], [1150, 330, 80]];

  function slateRoof(g, pts, col) {
    const R = rng(Math.round(pts[0] * 31 + pts[1] * 17 + pts[2] * 7));
    poly(g, pts, col);
    g.save(); g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.clip();
    let minY = 1e9, maxY = -1e9, minX = 1e9, maxX = -1e9;
    for (let i = 0; i < pts.length; i += 2) { minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]); minY = Math.min(minY, pts[i + 1]); maxY = Math.max(maxY, pts[i + 1]); }
    for (let y = minY; y < maxY; y += 6) {
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(minX, y, maxX - minX, 0.7);
      for (let x = minX + ((y / 6) % 2) * 4; x < maxX; x += 8) { g.fillStyle = R() < 0.5 ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.08)'; g.fillRect(x, y + 0.7, 7.2, 5.3); }
    }
    g.fillStyle = lin(g, minX, 0, maxX, 0, ['rgba(120,140,200,.18)', 'rgba(0,0,0,0)', 'rgba(0,0,0,.3)']); g.fillRect(minX, minY, maxX - minX, maxY - minY);
    g.restore();
  }
  function castleWindow(g, x, y, w, h, lit) {
    archPath(g, x, y, w, h); g.fillStyle = lit ? '#ffcf6a' : '#1a1a28'; g.fill();
    if (lit) { glow(g, x + w / 2, y + h / 2, w * 2.4, '#ffb050', 0.35); line(g, x + w / 2, y + 2, x + w / 2, y + h, 'rgba(90,60,20,.6)', 0.8); }
    archPath(g, x - 1.5, y - 1.5, w + 3, h + 1.5); g.strokeStyle = '#3a3846'; g.lineWidth = 1.4; g.stroke();
  }
  function turret(g, x, y, w, h, roofH, R0, lit) { // round tower with a cone roof
    const R = rng(Math.round(x * 13 + y * 7));
    masonry(g, x, y, w, h, R, '#5a5668', { bh:9, bw:14 });
    g.fillStyle = lin(g, x, 0, x + w, 0, ['rgba(140,160,220,.12)', 'rgba(0,0,0,0)', 'rgba(0,0,0,.35)']); g.fillRect(x, y, w, h);
    slateRoof(g, [x - 5, y + 2, x + w / 2, y - roofH, x + w + 5, y + 2], '#363a56', R);
    line(g, x + w / 2, y - roofH, x + w / 2, y - roofH - 12, '#8a8070', 1.2);
    if (lit) for (let i = 0; i < Math.floor(h / 60); i++) castleWindow(g, x + w / 2 - 4, y + 20 + i * 60, 8, 14, R() < 0.7);
  }
  function cutWall(g, x, y, w, h, R) { // a cut stone wall seen in section (lighter, with block pattern)
    masonry(g, x, y, w, h, R, '#7a7484', { bh:8, bw:12, v:0.1, mortar:'rgba(30,26,40,.45)' });
    rect(g, x, y, 1.2, h, 'rgba(255,255,255,.12)'); rect(g, x + w - 1.2, y, 1.2, h, 'rgba(0,0,0,.3)');
  }
  function slab(g, x, y, w, h, R) { // floor slab in section: stone with beam ends
    masonry(g, x, y, w, h, R, '#6e687a', { bh:h / 2, bw:16, v:0.08 });
    for (let xx = x + 12; xx < x + w - 6; xx += 34) { rect(g, xx, y + 3, 9, h - 6, '#4a3424'); rect(g, xx + 2, y + 5, 5, h - 10, '#5a4030'); }
    rect(g, x, y, w, 1.2, 'rgba(255,255,255,.12)'); rect(g, x, y + h - 1.2, w, 1.2, 'rgba(0,0,0,.35)');
  }
  function portrait(g, x, y, w, h, R) {
    rect(g, x - 2, y - 2, w + 4, h + 4, R() < 0.5 ? '#b8902a' : '#8a6a2a'); rect(g, x, y, w, h, ['#2a3a2a', '#3a2a2a', '#2a2a3a', '#3a3424'][Math.floor(R() * 4)]);
    const cx = x + w / 2 + (R() - 0.5) * w * 0.3, hy = y + h * 0.38;
    poly(g, [cx - w * 0.3, y + h, cx - w * 0.22, hy + h * 0.16, cx + w * 0.22, hy + h * 0.16, cx + w * 0.3, y + h], ['#5a2a3a', '#2a3a5a', '#4a4a2a', '#1a1a1a'][Math.floor(R() * 4)]);
    circ(g, cx, hy, Math.min(w, h) * 0.17, '#d8b898');
    g.fillStyle = HAIRS[Math.floor(R() * HAIRS.length)]; g.beginPath(); g.arc(cx, hy - 1, Math.min(w, h) * 0.19, Math.PI, TAU); g.fill();
  }
  function armour(g, x, y) { // suit of armour on a plinth (feet at y)
    rect(g, x - 7, y - 4, 14, 4, '#4a4650');
    for (const dx of [-3, 2]) rect(g, x + dx, y - 16, 2.6, 12, '#9aa0ac');
    poly(g, [x - 5, y - 30, x + 5, y - 30, x + 4, y - 16, x - 4, y - 16], '#a8aeb8'); rect(g, x - 5, y - 30, 10, 1.4, '#c8ced8');
    circ(g, x, y - 34, 4, '#9aa0ac'); rect(g, x - 2.5, y - 35, 5, 1, '#2a2a30');
    line(g, x + 7, y - 40, x + 7, y - 4, '#8a8a90', 1); poly(g, [x + 5.6, y - 40, x + 8.4, y - 40, x + 7, y - 46], '#c8ced8');
  }

  function drawBackdrop(g, vx0, vy0, vx1, vy1) {
    CLIP = [vx0, vy0, vx1, vy1];
    try { drawBackdropInner(g, vx0, vy0, vx1, vy1); } finally { CLIP = null; }
  }
  function drawBackdropInner(g, vx0, vy0, vx1, vy1) {
    const vis = (x0, y0, x1, y1) => x1 >= vx0 && x0 <= vx1 && y1 >= vy0 && y0 <= vy1;
    const R = rng(Math.floor(vx0 * 3 + vy0 * 7) + 99);
    // sky
    if (vy0 < GROUND) {
      g.fillStyle = lin(g, 0, WORLD.y0, 0, GROUND, ['#03050f', '#081028', '#121c44', '#2a2a5c', '#4a3a6a']);
      g.fillRect(vx0, vy0, vx1 - vx0, Math.min(vy1, GROUND) - vy0);
      if (vis(-160, 0, WORLD.x1, 900)) { // the Milky Way: a faint band
        for (let i = 0; i < 40; i++) { const u = i / 40, x = u * 2720, y = -300 + u * 700 + Math.sin(u * 9) * 60; if (vis(x - 120, y - 120, x + 120, y + 120)) puff(g, x, y, 120, 'rgba(120,130,190,.5)', 0.08); }
      }
      for (const s of STARS) { if (s[0] < vx0 || s[0] > vx1 || s[1] < vy0 || s[1] > vy1) continue; g.globalAlpha = s[3]; rect(g, s[0], s[1], s[2], s[2], s[4] ? '#ffe9b8' : '#ffffff'); }
      g.globalAlpha = 1;
      if (vis(MOON.x - 200, MOON.y - 200, MOON.x + 200, MOON.y + 200)) {
        glow(g, MOON.x, MOON.y, MOON.r * 5, '#9ab0ff', 0.3); glow(g, MOON.x, MOON.y, MOON.r * 2.2, '#e8f0ff', 0.4);
        circ(g, MOON.x, MOON.y, MOON.r, '#f6f2de');
        for (const [dx, dy, r] of [[-12, -10, 9], [14, 12, 7], [8, -18, 5], [-16, 16, 6], [20, -4, 4]]) circ(g, MOON.x + dx, MOON.y + dy, r, 'rgba(190,180,150,.35)');
        g.fillStyle = 'rgba(0,0,0,.12)'; g.beginPath(); g.arc(MOON.x + 8, MOON.y, MOON.r, -Math.PI / 2, Math.PI / 2); g.fill();
      }
      // mountains
      const mt = (pts, col) => { g.beginPath(); g.moveTo(-160, GROUND); for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.lineTo(WORLD.x1, GROUND); g.closePath(); g.fillStyle = col; g.fill(); };
      if (vy1 > 760) { mt(RIDGE1, '#161c3a'); mt(RIDGE2, '#10152c'); }
      // the Shrieking Shack on the hill above Hogsmeade
      if (vis(2380, 860, 2480, 940)) { poly(g, [2400, 930, 2400, 900, 2420, 884, 2446, 900, 2446, 930], '#0c0e1c'); poly(g, [2396, 902, 2421, 878, 2450, 902], '#0a0c18'); rect(g, 2432, 872, 4, 14, '#0a0c18'); }
      // distant towers of the castle (depth)
      if (vis(400, 100, 1560, 1040)) {
        for (const [x, y, w] of DISTANT) {
          rect(g, x, y, w, 1040 - y, '#1c2038'); poly(g, [x - 4, y + 2, x + w / 2, y - w * 1.6, x + w + 4, y + 2], '#181a30');
          const R2 = rng(x); for (let i = 0; i < 6; i++) if (R2() < 0.6) rect(g, x + 6 + R2() * (w - 12), y + 20 + R2() * 200, 3, 5, 'rgba(255,200,110,.55)');
        }
      }
      // Forbidden Forest
      for (const [x, ht] of PINES) { if (x < vx0 - 40 || x > vx1 + 40) continue; poly(g, [x - ht * 0.3, GROUND, x, GROUND - ht, x + ht * 0.3, GROUND], '#0a1612'); poly(g, [x - ht * 0.22, GROUND - ht * 0.35, x, GROUND - ht * 1.08, x + ht * 0.2, GROUND - ht * 0.35], '#0e1c16'); }
      // Hogsmeade back rows
      for (const [x, hw, hh] of BGHOUSES) {
        if (!vis(x - 30, GROUND - hh - 60, x + hw + 30, GROUND)) continue;
        rect(g, x, GROUND - hh, hw, hh, '#1e1e34'); poly(g, [x - 6, GROUND - hh + 2, x + hw / 2, GROUND - hh - hw * 0.6, x + hw + 6, GROUND - hh + 2], '#16162a');
        poly(g, [x - 6, GROUND - hh + 2, x + hw / 2, GROUND - hh - hw * 0.6, x + hw / 2, GROUND - hh - hw * 0.6 + 5, x - 2, GROUND - hh + 5], '#c8d0e4');
        const R2 = rng(x | 0); for (let i = 0; i < 4; i++) if (R2() < 0.7) rect(g, x + 6 + R2() * (hw - 14), GROUND - hh + 14 + R2() * (hh - 30), 5, 7, 'rgba(255,200,110,.7)');
        rect(g, x + hw * 0.7, GROUND - hh - hw * 0.5, 6, 16, '#16162a');
      }
    }
    // lake (left) and the ground in section
    if (vis(-160, 1000, 380, 1200)) {
      g.fillStyle = lin(g, 0, GROUND, 0, 1160, ['#1a2a52', '#0c1630', '#060a18']); g.beginPath(); g.moveTo(-160, GROUND); g.lineTo(330, GROUND); g.quadraticCurveTo(340, 1120, 250, 1160); g.lineTo(-160, 1170); g.fill();
      for (let i = 0; i < 18; i++) { g.globalAlpha = 0.5 - i * 0.025; rect(g, MOON.x - 14 + Math.sin(i * 1.7) * 6, GROUND + 3 + i * 3.2, 28 - i, 1.2, '#e8ecff'); }
      g.globalAlpha = 1;
      for (let i = 0; i < 10; i++) ell(g, 40 + i * 30, 1150 - (i % 3) * 6, 6, 2, 'rgba(40,90,60,.5)'); // lake weed
    }
    if (vy1 > GROUND) {
      g.fillStyle = lin(g, 0, GROUND, 0, WORLD.y1, ['#3a2c1e', '#2a2016', '#1a140e', '#0e0a08']);
      g.beginPath(); g.moveTo(330, GROUND); g.quadraticCurveTo(340, 1120, 250, 1160); g.lineTo(-160, 1170); g.lineTo(-160, WORLD.y1); g.lineTo(WORLD.x1, WORLD.y1); g.lineTo(WORLD.x1, GROUND); g.closePath(); g.fill();
      for (let i = 0; i < 9; i++) { const y = 1090 + i * 64; if (y < vy0 - 10 || y > vy1 + 10) continue; g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 2; g.beginPath(); for (let x = Math.max(300, vx0 - 20); x < vx1 + 20; x += 40) g.lineTo(x, y + Math.sin(x * 0.01 + i) * 8); g.stroke(); }
      const Rr = rng(5150);
      for (let i = 0; i < 260; i++) { const x = Rr() * 2720, y = 1060 + Rr() * 600, r = 3 + Rr() * 9; if (vis(x - r, y - r, x + r, y + r)) { ell(g, x, y, r, r * 0.65, Rr() < 0.5 ? '#4a4038' : '#3a322a'); ell(g, x - r * 0.2, y - r * 0.25, r * 0.5, r * 0.25, 'rgba(255,255,255,.06)'); } }
      const Re = rng(5151); // stones under the v2.1 east end
      for (let i = 0; i < 60; i++) { const x = 2720 + Re() * 580, y = 1060 + Re() * 600, r = 3 + Re() * 9; if (vis(x - r, y - r, x + r, y + r)) { ell(g, x, y, r, r * 0.65, Re() < 0.5 ? '#4a4038' : '#3a322a'); ell(g, x - r * 0.2, y - r * 0.25, r * 0.5, r * 0.25, 'rgba(255,255,255,.06)'); } }
      for (let i = 0; i < 40; i++) { const x = 360 + Rr() * 2300, L = 20 + Rr() * 40; if (!vis(x - 30, GROUND, x + 30, GROUND + L)) continue; g.strokeStyle = 'rgba(90,70,50,.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, GROUND + 4); g.quadraticCurveTo(x + (Rr() - 0.5) * 30, GROUND + L * 0.6, x + (Rr() - 0.5) * 30, GROUND + L); g.stroke(); }
      // grass (castle grounds) and snow (Hogsmeade)
      rect(g, 330, GROUND - 2, 1530, 8, '#2a3a1e'); rect(g, 330, GROUND - 2, 1530, 2, '#3a5a2a');
      for (let x = Math.max(330, vx0); x < Math.min(1860, vx1); x += 5) line(g, x, GROUND - 1, x + 1, GROUND - 4 - (x * 7 % 4), '#3a5a2a', 0.8);
      rect(g, 1440, GROUND - 1, 470, 4, '#5a4a36'); // path to Hogsmeade
      rect(g, 1860, GROUND - 3, 1070, 9, '#4a4a54'); for (let x = 1860; x < 2930; x += 7) rect(g, x, GROUND - 2, 6, 3, '#5a5a66');
      rect(g, 1860, GROUND - 5, 1070, 3, '#e8eef8');
      // past the high street: the forest-edge meadow of Hagrid's paddock, a dusting of snow
      rect(g, 2930, GROUND - 2, WORLD.x1 - 2930, 8, '#2a3a1e'); rect(g, 2930, GROUND - 2, WORLD.x1 - 2930, 2, '#3a5a2a');
      for (let x = Math.max(2930, vx0); x < Math.min(WORLD.x1, vx1); x += 5) line(g, x, GROUND - 1, x + 1, GROUND - 4 - (x * 7 % 4), '#3a5a2a', 0.8);
      for (let x = 2936; x < WORLD.x1; x += 23) rect(g, x, GROUND - 3, 9 + (x % 5) * 2, 1.6, 'rgba(232,238,248,.7)');
    }
    // castle
    drawCastle(g, vis, R);
  }

  function drawCastle(g, vis, R) {
    // owlery tower (west)
    if (vis(330, 150, 570, 1062)) {
      masonry(g, 350, 486, 200, 554, R, '#5e5a6c', { bh:10, bw:18 });
      g.fillStyle = lin(g, 350, 0, 550, 0, ['rgba(150,170,230,.16)', 'rgba(0,0,0,0)', 'rgba(0,0,0,.35)']); g.fillRect(350, 486, 200, 554);
      for (let i = 0; i < 6; i++) castleWindow(g, 440, 520 + i * 84, 14, 26, i % 2 === 0);
      cutWall(g, 350, 300, 16, 186, R); cutWall(g, 534, 300, 16, 186, R); slab(g, 350, 470, 200, 16, R); slab(g, 350, 300, 200, 30, R);
      rect(g, 342, 296, 216, 10, '#4a4658'); for (let x = 344; x < 556; x += 14) rect(g, x, 288, 9, 9, '#56526a');
      slateRoof(g, [338, 300, 450, 150, 562, 300], '#343854', R);
      line(g, 450, 150, 450, 120, '#8a8070', 1.6); poly(g, [450, 120, 476, 126, 450, 132], '#9c1c22');
    }
    // main block: outer section walls, slabs, roof
    if (vis(530, 300, 1450, 1250)) {
      cutWall(g, 540, 496, 16, 566, R); cutWall(g, 1424, 470, 16, 592, R);
      cutWall(g, 950, 496, 12, 726, R); cutWall(g, 1158, 470, 12, 752, R); // shaft walls (doorways painted below)
      slab(g, 540, 852, 422, 20, R); slab(g, 540, 664, 422, 20, R); slab(g, 1158, 852, 282, 20, R); slab(g, 1158, 664, 282, 20, R);
      slab(g, 540, 1040, 900, 22, R); slab(g, 540, 480, 422, 16, R);
      // doorways from the rooms into the staircase hall
      for (const y of [1040, 852, 664, 1222]) for (const x of [950, 1158]) { rect(g, x, y - 46, 12, 46, '#1a1622'); rect(g, x - 1, y - 50, 14, 5, '#4a4458'); }
      // roof over the west wing
      slateRoof(g, [530, 482, 756, 342, 972, 482], '#383c5a', R);
      for (const x of [640, 860]) { rect(g, x - 12, 430, 24, 30, '#5e5a6c'); poly(g, [x - 16, 432, x, 410, x + 16, 432], '#343854'); castleWindow(g, x - 5, 438, 10, 16, true); }
      turret(g, 950, 360, 24, 120, 60, R, false);
      // lantern tower over the staircase hall
      cutWall(g, 950, 400, 12, 96, R); cutWall(g, 1158, 400, 12, 70, R);
      rect(g, 962, 400, 196, 70, '#1a1826');
      slateRoof(g, [940, 404, 1060, 270, 1180, 404], '#363a5a', R);
      line(g, 1060, 270, 1060, 240, '#8a8070', 1.6); poly(g, [1060, 240, 1088, 246, 1060, 252], '#1f3f8f');
    }
    // staircase hall interior (moving flights are drawn live)
    if (vis(962, 400, 1158, 1222)) {
      masonry(g, 962, 470, 196, 752, R, '#3e3a4a', { bh:12, bw:22 });
      g.fillStyle = 'rgba(10,8,20,.35)'; g.fillRect(962, 470, 196, 752);
      const Rp = rng(321);
      for (let i = 0; i < 26; i++) { const x = 972 + Rp() * 160, y = 490 + Rp() * 700, w = 12 + Rp() * 12, h = 16 + Rp() * 12; portrait(g, x, y, w, h, Rp); }
      for (const y of FLOORS) { // ledges with railings
        for (const [x0, x1] of [[962, 996], [1124, 1158]]) { slab(g, x0, y, x1 - x0, 9, R); for (let x = x0 + 3; x < x1; x += 6) line(g, x, y, x, y - 9, '#5a5468', 1); line(g, x0, y - 9, x1, y - 9, '#6a6478', 1.4); }
      }
      slab(g, 962, 1222, 196, 18, R);
    }
    // (the 2nd-floor west wing is the Trophy Room: ROOMS.trofeaterem)
    // Astronomy Tower body: walls, spiral stair in section
    if (vis(1170, 250, 1440, 684)) {
      cutWall(g, 1180, 282, 16, 402, R); cutWall(g, 1398, 282, 16, 402, R);
      masonry(g, 1196, 436, 202, 228, R, '#3e3a4c', { bh:10, bw:18 });
      g.fillStyle = 'rgba(10,8,20,.3)'; g.fillRect(1196, 436, 202, 228);
      slab(g, 1180, 420, 234, 16, R);
      // (v2.1) the stairwell below is Slughorn's study (ROOMS.lumpsluck); a slab carries the observatory floor
      for (let i = 0; i < 3; i++) castleWindow(g, 1236 + i * 54, 446, 8, 16, i !== 1);
      slab(g, 1170, 480, 254, 16, R);
      // gap between the main roof and the tower
      cutWall(g, 1170, 496, 10, 168, R); cutWall(g, 1414, 496, 10, 168, R);
      rect(g, 1414, 470, 26, 26, '#5a5668'); rect(g, 1170, 470, 10, 26, '#5a5668');
    }
    // dungeon vault around the potions classroom, the Duelling Club and the bottom of the staircase hall
    if (vis(560, 1040, 1450, 1250)) {
      cutWall(g, 570, 1062, 20, 178, R); cutWall(g, 950, 1062, 12, 160, R); cutWall(g, 1158, 1062, 12, 160, R); cutWall(g, 1424, 1062, 16, 178, R);
      slab(g, 570, 1222, 392, 18, R); slab(g, 1158, 1222, 282, 18, R);
      for (const x of [950, 1158]) { rect(g, x, 1176, 12, 46, '#1a1622'); rect(g, x - 1, 1172, 14, 5, '#4a4458'); }
    }
    // secret passage tunnel: a stairwell in the floor of the staircase hall leads down under the Duelling Club to the
    // Hog's Head cellar
    if (vis(1020, 1040, 2720, 1320)) {
      const top = 1252, bot = 1290;
      g.fillStyle = '#140e0a';
      g.beginPath(); g.moveTo(TUN.x0, 1222); g.lineTo(TUN.x1, 1222); g.lineTo(TUN.x1, top);
      for (let x = 1120; x <= 2590; x += 30) g.lineTo(x, top + Math.sin(x * 0.05) * 3);
      g.lineTo(2590, 1062); g.lineTo(2620, 1062); g.lineTo(2620, bot);
      for (let x = 2620; x >= 1120; x -= 30) g.lineTo(x, bot + Math.cos(x * 0.04) * 3);
      g.lineTo(TUN.x0, bot); g.closePath(); g.fill();
      g.strokeStyle = '#3a2a1e'; g.lineWidth = 3; g.stroke();
      line(g, TUN.x0, 1224, TUN.x1, 1292, '#3a3028', 2.4); // stair stringer
      for (let i = 0; i < 9; i++) { const x = TUN.x0 + 2 + i * (TUN.x1 - TUN.x0 - 4) / 9, y = 1222 + (i + 1) * (bot - 1222) / 9; rect(g, x, y - 2.4, (TUN.x1 - TUN.x0) / 9 + 2, 3, '#4a3e34'); rect(g, x, y - 2.4, (TUN.x1 - TUN.x0) / 9 + 2, 0.8, '#6a5a4a'); }
      rect(g, TUN.x0 - 3, 1219, 4, 6, '#5a5468'); rect(g, TUN.x1 - 1, 1219, 4, 6, '#5a5468'); // trapdoor frame
      for (let x = 1300; x < 2580; x += 90) { rect(g, x, top - 2, 4, bot - top + 2, '#4a3424'); rect(g, x - 6, top - 2, 16, 4, '#5a4030'); }
      for (let y = 1070; y < 1286; y += 10) rect(g, 2594, y, 22, 1.6, '#5a4030'); // ladder up into the cellar
      line(g, 2596, 1062, 2596, 1290, '#4a3424', 1.6); line(g, 2614, 1062, 2614, 1290, '#4a3424', 1.6);
      const Rr = rng(808); for (let i = 0; i < 60; i++) { const x = 1270 + Rr() * 1320; circ(g, x, bot - 1 - Rr() * 3, 1 + Rr() * 2.4, '#2e241c'); }
    }
    // the castle gate steps and a few lamps on the grounds
    if (vis(1430, 990, 1560, 1046)) { rect(g, 1440, 1030, 30, 10, '#5a5668'); rect(g, 1440, 1020, 20, 10, '#5e5a6c'); }
  }

  /* ---------- Room bake (static interior + foreground), boarded-up look for locked places ---------- */
  function boarded(g, w, h, R) {
    g.fillStyle = 'rgba(4,4,8,.6)'; g.fillRect(0, 0, w, h);
    const n = Math.max(4, Math.round(h / 26));
    for (let i = 0; i < n; i++) {
      const y = (i + 0.5) * h / n + (R() - 0.5) * 6, ang = (R() - 0.5) * 0.16;
      g.save(); g.translate(w / 2, y); g.rotate(ang);
      const bw = w + 14, bh = 11 + R() * 4;
      rect(g, -bw / 2, -bh / 2, bw, bh, ['#6a4a2a', '#5a3e24', '#7a5632'][i % 3]);
      rect(g, -bw / 2, -bh / 2, bw, 1.4, 'rgba(255,230,180,.2)'); rect(g, -bw / 2, bh / 2 - 1.4, bw, 1.4, 'rgba(0,0,0,.35)');
      for (let k = 0; k < 10; k++) rect(g, -bw / 2 + R() * bw, -bh / 2 + R() * bh, 6 + R() * 12, 0.6, 'rgba(0,0,0,.25)');
      for (const x of [-w / 2 + 6, w / 2 - 6]) { circ(g, x, -2, 1.3, '#9a9aa0'); circ(g, x, 2.5, 1.3, '#9a9aa0'); }
      g.restore();
    }
    // chain and padlock
    const cx = w / 2, cy = h / 2, s = clamp(Math.min(w, h) / 120, 0.7, 1.4);
    g.strokeStyle = '#8a8a92'; g.lineWidth = 2 * s;
    for (let i = -6; i <= 6; i++) { g.beginPath(); g.ellipse(cx + i * 6 * s, cy - 8 * s + Math.abs(i) * 1.2 * s, 3.4 * s, 2 * s, 0.3, 0, TAU); g.stroke(); }
    g.lineWidth = 4 * s; g.strokeStyle = '#b8b0a0'; g.beginPath(); g.arc(cx, cy - 2 * s, 9 * s, Math.PI, 0); g.stroke();
    rrect(g, cx - 14 * s, cy - 2 * s, 28 * s, 22 * s, 3 * s); g.fillStyle = '#c9a03a'; g.fill(); g.strokeStyle = '#7a5a1a'; g.lineWidth = 1.4; g.stroke();
    rect(g, cx - 14 * s, cy - 2 * s, 28 * s, 3 * s, 'rgba(255,240,180,.35)');
    circ(g, cx, cy + 7 * s, 3 * s, '#4a3010'); rect(g, cx - 1.2 * s, cy + 7 * s, 2.4 * s, 7 * s, '#4a3010');
  }
  /* ---------- Level grandeur (v2.1): every room looks visibly grander at levels 2 and 3 ---------- */
  function crest(g, x, y, s) { // Hogwarts shield (four house quarters), top centre at (x, y)
    g.save(); g.translate(x, y); g.scale(s, s);
    const shield = () => { g.beginPath(); g.moveTo(-7, 0); g.lineTo(7, 0); g.lineTo(7, 7); g.quadraticCurveTo(7, 13, 0, 16); g.quadraticCurveTo(-7, 13, -7, 7); g.closePath(); };
    shield(); g.fillStyle = '#c9a03a'; g.fill();
    g.save(); g.translate(0, 1.4); g.scale(0.8, 0.8); shield(); g.clip();
    rect(g, -8, 0, 8, 8, HOUSE.gr[0]); rect(g, 0, 0, 8, 8, HOUSE.ma[0]); rect(g, -8, 8, 8, 9, HOUSE.hu[0]); rect(g, 0, 8, 8, 9, HOUSE.ho[0]);
    g.restore();
    line(g, 0, 1.5, 0, 14.5, '#c9a03a', 1); line(g, -6.5, 8, 6.5, 8, '#c9a03a', 1);
    shield(); g.strokeStyle = '#fff0b0'; g.lineWidth = 0.8; g.stroke();
    g.restore();
  }
  function curl(g, x, y, sx, col) { // small gilded filigree scroll in a top corner
    g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath();
    g.moveTo(x, y); g.quadraticCurveTo(x + 10 * sx, y, x + 12 * sx, y + 6); g.quadraticCurveTo(x + 13 * sx, y + 11, x + 8 * sx, y + 10);
    g.quadraticCurveTo(x + 5 * sx, y + 9, x + 7 * sx, y + 6); g.stroke();
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x, y + 10, x + 6 * sx, y + 12); g.stroke();
  }
  // Mastery (v2.1): a hanging pennant with one star per rank; rank 5 = a gold banner.
  function masteryBanner(g, m, w) {
    if (!m) return;
    const x = w - 18, y = 12, gold = m >= 5, bh = 14 + m * 5;
    line(g, x - 7, y, x + 7, y, '#8a6a2a', 1.4);
    poly(g, [x - 6, y, x + 6, y, x + 6, y + bh, x, y + bh - 5, x - 6, y + bh], gold ? '#c9a03a' : '#7a1e2a');
    rect(g, x - 6, y, 1.2, bh, gold ? '#fff0b0' : 'rgba(255,255,255,.15)');
    for (let i = 0; i < m; i++) star4(g, x, y + 5 + i * 5, 2, gold ? '#fff8d8' : '#e8c46a');
  }
  function grandeur(g, id, L, w, h, o) {
    const r = ROOMS[id], br = o && o.br, m = (o && o.m) | 0;
    if (r.area === 'grounds' || id === 'hagrid') { if (m) masteryBanner(g, m, w); return; }
    if (L < 2) return;
    if (r.area === 'village') {
      // a garland of enchanted lanterns across the shop ceiling (denser and gilded at level 3)
      const n = L >= 3 ? 8 : 5, y0 = 8, sag = 7, cols = ['#ffd27a', '#ff8a6a', '#a8f0a0', '#ffe9a0'];
      g.strokeStyle = L >= 3 ? '#b8902a' : '#3a4a2a'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(4, y0);
      for (let i = 0; i < n; i++) { const xa = 4 + i * (w - 8) / n, xb = 4 + (i + 1) * (w - 8) / n; g.quadraticCurveTo((xa + xb) / 2, y0 + sag * 2, xb, y0); }
      g.stroke();
      for (let i = 0; i < n; i++) {
        const x = 4 + (i + 0.5) * (w - 8) / n, y = y0 + sag + 1, c = cols[i % cols.length];
        line(g, x, y - 2, x, y, '#2a2a22', 0.8); rrect(g, x - 2.2, y, 4.4, 5.5, 1.5); g.fillStyle = c; g.fill();
        rect(g, x - 2.6, y - 0.6, 5.2, 1.2, '#2a2a22'); glow(g, x, y + 3, 9, c, 0.55);
      }
      if (L >= 3) { const c = br === 'b' ? '#a8b8d8' : '#c9a03a'; rect(g, 0, h - 14, w, 1.4, c); rect(g, 0, h - 14, w, 0.5, br === 'b' ? '#eef4ff' : '#fff0b0'); }
      masteryBanner(g, m, w);
      return;
    }
    // level 3: branch A = warm gold trim, branch B = silver-blue trim
    const gold = L >= 3, silver = gold && br === 'b';
    const base = silver ? '#8a98b8' : gold ? '#b8902a' : '#6e6678', hi = silver ? '#eef4ff' : gold ? '#ffe9a0' : 'rgba(255,255,255,.18)', dent = silver ? '#5a6888' : gold ? '#8a6a1a' : '#575062';
    rect(g, 0, 0, w, 5, base); rect(g, 0, 0, w, 1, hi); rect(g, 0, 5, w, 1, 'rgba(0,0,0,.35)');
    for (let x = 3; x < w - 3; x += 9) { rect(g, x, 6, 4.5, 3, dent); rect(g, x, 6, 4.5, 0.8, hi); }
    rect(g, 0, 9, w, 2, 'rgba(0,0,0,.22)');
    if (gold) {
      const cc = silver ? '#b8c8e8' : '#d8b04a';
      curl(g, 2, 11, 1, cc); curl(g, w - 2, 11, -1, cc);
      crest(g, w / 2, 2, 0.95);
      rect(g, 0, h - 14, w, 1.4, silver ? '#a8b8d8' : '#c9a03a'); rect(g, 0, h - 14, w, 0.5, silver ? '#eef4ff' : '#fff0b0');
    }
    masteryBanner(g, m, w);
  }

  /* ---------- Lighting (v2.1): a baked shade map and a warm light map per room and level ---------- */
  let scratchC = null;
  function scratch() {
    if (!scratchC) { scratchC = document.createElement('canvas'); scratchC.width = scratchC.height = 4; }
    const g = scratchC.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); return g;
  }
  const STUB_SIM = { S:1, t:0, rooms:{}, particles:[], roomActors:() => [] };
  const lightCache = {};
  // Light sources of a room at a level, in room-local coordinates (recorded from its bake and live effects).
  function roomLights(id, L) {
    const key = id + ':' + L;
    if (lightCache[key]) return lightCache[key];
    const r = ROOMS[id], d = DEF[id], out = [];
    REC = out;
    try {
      d.bake(scratch(), L, r.w, r.h, rng(hash(id) + L * 977));
      grandeur(scratch(), id, L, r.w, r.h);
      for (const t of [0.4, 2.3]) { if (d.fx) d.fx(scratch(), L, t, r.w, r.h, STUB_SIM); if (d.fxf) d.fxf(scratch(), L, t, r.w, r.h, STUB_SIM); }
    } catch (e) { /* an effect needs the real sim: keep what was recorded so far */ }
    REC = null;
    const lights = [];
    for (const l of out) {
      if (l.r < 3 || l.x < -20 || l.x > r.w + 20 || l.y < -24 || l.y > r.h + 8) continue;
      const m = lights.find(o => Math.abs(o.x - l.x) < 14 && Math.abs(o.y - l.y) < 14);
      if (m) { m.r = Math.max(m.r, l.r); continue; }
      lights.push({ x:l.x, y:l.y, r:l.r, color:typeof l.color === 'string' && l.color[0] === '#' ? l.color : '#ffc070' });
      if (lights.length >= 24) break;
    }
    return (lightCache[key] = lights);
  }
  function hexA(hex, a) {
    let h = hex.slice(1); if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const SHADE_A = [0.3, 0.34, 0.28, 0.22];      // darkness of a room by level (level 0 art is already dim and dusty)
  function bakeLightMaps(id, L, mk) {
    const r = ROOMS[id], w = r.w, h = r.h, lights = roomLights(id, L), A = SHADE_A[L], boost = 0.8 + L * 0.12;
    const [sc, sg] = mk();
    sg.save(); sg.beginPath(); sg.rect(0, 0, w, h); sg.clip();
    sg.fillStyle = `rgba(6,8,24,${A})`; sg.fillRect(0, 0, w, h);
    sg.fillStyle = lin(sg, 0, 0, 0, h, [`rgba(2,3,10,${A * 0.85})`, 'rgba(2,3,10,0)', 'rgba(2,3,10,0)', `rgba(2,3,10,${A * 0.5})`]); sg.fillRect(0, 0, w, h);
    sg.fillStyle = lin(sg, 0, 0, w, 0, [`rgba(2,3,10,${A * 0.6})`, 'rgba(2,3,10,0)', 'rgba(2,3,10,0)', `rgba(2,3,10,${A * 0.6})`]); sg.fillRect(0, 0, w, h);
    sg.globalCompositeOperation = 'destination-out';
    const amb = Math.max(w, h) * 0.5;
    sg.fillStyle = rad(sg, w / 2, h * 0.64, 0, amb, ['rgba(0,0,0,.45)', 'rgba(0,0,0,.2)', 'rgba(0,0,0,0)']); sg.fillRect(w / 2 - amb, h * 0.64 - amb, amb * 2, amb * 2);
    for (const l of lights) {
      const R = clamp(l.r * 2.6, 24, 120) * boost;
      sg.fillStyle = rad(sg, l.x, l.y, 0, R, ['rgba(0,0,0,.9)', 'rgba(0,0,0,.42)', 'rgba(0,0,0,0)']); sg.fillRect(l.x - R, l.y - R, R * 2, R * 2);
    }
    sg.restore();
    if (!lights.length) return { shade:sc, light:null };
    const [lc, lg] = mk();
    lg.save(); lg.beginPath(); lg.rect(0, 0, w, h); lg.clip(); lg.globalCompositeOperation = 'lighter';
    const la = 0.1 + L * 0.035;
    for (const l of lights) {
      const R = clamp(l.r * 3, 26, 130) * boost;
      lg.fillStyle = rad(lg, l.x, l.y, 0, R, [hexA(l.color, la), hexA(l.color, la * 0.35), hexA(l.color, 0)]); lg.fillRect(l.x - R, l.y - R, R * 2, R * 2);
      // warm bounce on the floor under the source
      const fy = h - 12, fr = R * 0.7;
      if (l.y < fy) { lg.fillStyle = rad(lg, l.x, fy, 0, fr, [hexA(l.color, la * 0.6), hexA(l.color, 0)]); lg.fillRect(l.x - fr, fy - fr, fr * 2, fr * 2); }
    }
    lg.restore();
    return { shade:sc, light:lc };
  }

  /*
   * Static interior of a room at a level: back (behind the characters), front (in front of them), and the light pass
   * (shade = darkness with soft holes at the light sources, drawn over the characters; light = warm additive glow).
   */
  // o (v2.1, optional) = { br: active L3 branch 'a' | 'b', m: mastery rank 0..5 }: trim colour and the mastery banner.
  function bakeRoom(id, lv, scale, locked, o) {
    const r = ROOMS[id], d = DEF[id];
    const aw = r.ax1 - r.ax0, ah = r.ay1 - r.ay0;
    const mk = () => {
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(aw * scale)); c.height = Math.max(1, Math.ceil(ah * scale));
      const g = c.getContext('2d'); g.setTransform(scale, 0, 0, scale, r.art[0] * scale, r.art[1] * scale); g.lineCap = 'butt'; return [c, g];
    };
    const L = locked ? 0 : clamp(lv | 0, 0, 3);
    const [bc, bg] = mk();
    d.bake(bg, L, r.w, r.h, rng(hash(id) + L * 977));
    if (!locked) grandeur(bg, id, L, r.w, r.h, o);
    if (locked) { bg.save(); bg.beginPath(); bg.rect(0, 0, r.w, r.h); bg.clip(); boarded(bg, r.w, r.h, rng(hash(id) + 5)); bg.restore(); }
    let fc = null;
    if (d.front && !locked) { const [c, g] = mk(); d.front(g, L, r.w, r.h, rng(hash(id) + L * 131)); fc = c; }
    const lm = locked ? { shade:null, light:null } : bakeLightMaps(id, L, mk);
    return { back:bc, front:fc, shade:lm.shade, light:lm.light, x:r.ax0, y:r.ay0, w:aw, h:ah };
  }

  /* ---------- Living portraits on the staircase walls (same layout as drawCastle's rng(321) sequence) ---------- */
  const PORTRAITS = (() => {
    const R = rng(321), a = [];
    for (let i = 0; i < 26; i++) {
      const x = 972 + R() * 160, y = 490 + R() * 700, w = 12 + R() * 12, h = 16 + R() * 12;
      R(); // frame colour
      const bg = ['#2a3a2a', '#3a2a2a', '#2a2a3a', '#3a3424'][Math.floor(R() * 4)];
      const cx = x + w / 2 + (R() - 0.5) * w * 0.3;
      const robe = ['#5a2a3a', '#2a3a5a', '#4a4a2a', '#1a1a1a'][Math.floor(R() * 4)];
      const hair = HAIRS[Math.floor(R() * HAIRS.length)];
      a.push({ x, y, w, h, bg, cx, robe, hair });
    }
    return a;
  })();
  function sitter(g, p, cx, t, i, s) {
    const w = p.w * s, h = p.h, y = p.y, hy = y + h * (1 - 0.62 * s) + Math.sin(t * 1.3 + i) * 0.35, hr = Math.min(p.w, p.h) * 0.17 * s;
    poly(g, [cx - w * 0.3, y + h, cx - w * 0.22, hy + h * 0.16 * s, cx + w * 0.22, hy + h * 0.16 * s, cx + w * 0.3, y + h], p.robe);
    circ(g, cx, hy, hr, '#d8b898');
    g.fillStyle = p.hair; g.beginPath(); g.arc(cx, hy - 1, hr * 1.12, Math.PI, TAU); g.fill();
  }
  // Portrait sitters sway, and every third one walks out of its frame to visit the next portrait, then comes back.
  function drawPortraits(g, v, t) {
    const cyc = i => { const T = 15 + (i % 5) * 3; return ((t + i * 3.7) % T) / T; };
    for (let i = 0; i < PORTRAITS.length; i++) {
      const p = PORTRAITS[i];
      if (p.x + p.w < v.x0 || p.x > v.x1 || p.y + p.h < v.y0 || p.y > v.y1) continue;
      g.save(); g.beginPath(); g.rect(p.x, p.y, p.w, p.h); g.clip();
      rect(g, p.x, p.y, p.w, p.h, p.bg);
      let dx = Math.sin(t * 0.9 + i) * p.w * 0.05, away = false;
      if (i % 3 === 0) {
        const u = cyc(i);
        if (u > 0.55 && u < 0.65) dx += (u - 0.55) / 0.1 * p.w;
        else if (u >= 0.65 && u < 0.88) away = true;
        else if (u >= 0.88 && u < 0.98) dx -= (1 - (u - 0.88) / 0.1) * p.w;
      }
      if (!away) sitter(g, p, p.cx + dx, t, i, 1);
      const j = i - 1; // a visitor from the previous frame, standing at the side
      if (j >= 0 && j % 3 === 0) { const u = cyc(j); if (u >= 0.67 && u < 0.86) sitter(g, PORTRAITS[j], p.x + p.w * 0.78, t, j, 0.8); }
      g.restore();
    }
  }

  /* =====================================================================================================
   * Live layer: characters in the rooms, travellers on the moving staircases, the tunnel, the road,
   * sky effects, snow, lamps, the house-elf building site and particles.
   * ===================================================================================================== */
  const PLACES = [
    { id:'bajitaltan', fl:0, side:'L', xa:620, xb:930 },
    { id:'nagyterem', fl:1, side:'L', xa:600, xb:930 },
    { id:'gyengelkedo', fl:1, side:'R', xa:1190, xb:1400 },
    { id:'konyvtar', fl:2, side:'L', xa:600, xb:930 },
    { id:'szukseg', fl:2, side:'R', xa:1190, xb:1400 },
    { id:'trofeaterem', fl:3, side:'L', xa:600, xb:930 },
    { id:'parbajklub', fl:0, side:'R', xa:1190, xb:1400 },
    { id:'lumpsluck', fl:3, side:'R', xa:1190, xb:1400 },
  ];
  const LEDGE = { L:979, R:1141 };
  const TORCHES = [[1000, 560], [1120, 760], [1000, 940], [1120, 1130], [1340, 1262], [1560, 1262], [1780, 1262], [2000, 1262], [2220, 1262], [2440, 1262]];
  const LAMPS = [1454, 1876, 2096, 2300, 2504, 2706, 2916];
  const rand = (a, b) => a + Math.random() * (b - a);

  let cloudSpr = null;
  function cloudSprite() {
    if (cloudSpr) return cloudSpr;
    const c = document.createElement('canvas'); c.width = 320; c.height = 110;
    const g = c.getContext('2d'); const R = rng(17);
    for (let i = 0; i < 22; i++) puff(g, 40 + R() * 240, 40 + R() * 40 - Math.sin(i / 22 * Math.PI) * 14, 22 + R() * 26, 'rgba(120,130,175,.9)', 0.5);
    for (let i = 0; i < 10; i++) puff(g, 60 + R() * 200, 34 + R() * 20, 16 + R() * 18, 'rgba(190,200,235,.9)', 0.35);
    cloudSpr = c; return c;
  }
  const CLOUDS = [[0, -220, 1.0, 9], [900, -60, 1.3, 6], [1700, -280, 0.8, 11], [2300, 120, 1.1, 7], [500, 200, 0.9, 5]];

  function createSim() {
    const sim = { t:0, S:1, rooms:{}, cons:{}, particles:[], travellers:[], tunnel:[], road:[] };
    for (const id of ROOM_IDS) sim.rooms[id] = { lv:0, locked:false, actors:[] };
    const level = id => (sim.rooms[id] && !sim.rooms[id].locked ? sim.rooms[id].lv : 0);

    /* ----- room actors ----- */
    function arrive(a) {
      const sp = a.spec;
      a.entering = false;
      if (sp.beh === 'route') { const st = sp.route[a.idx]; a.pose = st[1]; a.face = st[4] || a.face; a.prop = st[5] || null; a.timer = rand(st[2], st[3]); return; }
      if (sp.beh === 'wander') { const idle = sp.idle || ['stand']; a.pose = idle[Math.floor(Math.random() * idle.length)]; a.timer = rand(1.5, 4.5); a.prop = sp.prop || null; return; }
      a.pose = sp.pose || 'stand'; if (sp.face) a.face = sp.face; a.prop = sp.prop || null; a.timer = 1e9;
    }
    function nextGoal(a) {
      const sp = a.spec;
      if (sp.beh === 'route') {
        const n = sp.route.length;
        if (sp.rnd && n > 1) { let k = a.idx; while (k === a.idx) k = Math.floor(Math.random() * n); a.idx = k; } else a.idx = (a.idx + 1) % n;
        const st = sp.route[a.idx]; a.tgt = st[0]; a.prop = st[5] || null; return;
      }
      if (sp.beh === 'wander') { a.tgt = rand(sp.xa, sp.xb); return; }
      a.timer = 1e9;
    }
    function mkActor(id, spec, i, enter) {
      const r = ROOMS[id];
      const fy = spec.fy != null ? spec.fy : r.h - (spec.back ? FYB : FYF) + (spec.dy || 0);
      const a = { spec, look:spec.look || null, k:spec.k || 'p', x:spec.x, y:fy, face:spec.face || 1, pose:'stand', ph:0, prop:null,
        t0:spec.t0 != null ? spec.t0 : (i * 1.37) % 5, tgt:null, timer:0, idx:0, speed:spec.speed || (spec.k === 'dog' ? 24 : 18), u:Math.random() * 100, entering:false };
      if (spec.beh === 'float') { a.y = r.h - FYF + (spec.y || -20); return a; }
      if (spec.beh === 'route') a.x = spec.route[0][0];
      if (enter) {
        const fromL = spec.enterFrom ? spec.enterFrom === 'L' : r.side === 'L' ? false : true;
        const tx = a.x; a.x = fromL ? -8 : r.w + 8; a.tgt = tx; a.entering = true; a.prop = null;
      } else arrive(a);
      return a;
    }
    function stepActor(a, dt, r) {
      a.u += dt;
      const sp = a.spec;
      if (sp.beh === 'float') {
        const span = (sp.xb - sp.xa) / 2, mid = (sp.xa + sp.xb) / 2, ph = a.u * (sp.speed || 8) / span;
        a.x = mid + Math.sin(ph) * span; a.face = Math.cos(ph) >= 0 ? 1 : -1;
        a.y = r.h - FYF + (sp.y || -20) + Math.sin(a.u * 1.3) * (sp.amp || 4); a.pose = 'stand'; return;
      }
      if (a.tgt != null) {
        const spd = a.entering ? Math.max(a.speed, 36) : a.speed, dx = a.tgt - a.x, step = spd * dt;
        if (Math.abs(dx) <= step) { a.x = a.tgt; a.tgt = null; arrive(a); }
        else { a.x += Math.sign(dx) * step; a.face = Math.sign(dx); a.pose = (a.prop === 'tray' || a.prop === 'plank') ? 'carry' : 'walk'; a.ph += dt * spd * 0.36; }
        return;
      }
      a.timer -= dt;
      if (a.timer <= 0) nextGoal(a);
    }
    function drawActor(g, a, t, S, dx, dy) {
      let y = a.y + (dy || 0);
      if (a.spec && a.spec.levitate) y -= 6 + Math.sin(t * 2) * 3;
      const o = { x:a.x + (dx || 0), y, face:a.face, pose:a.pose, ph:a.ph, prop:a.prop, t0:a.t0 };
      if (a.k === 'dog') drawDog(g, o, t, S);
      else if (a.k === 'goat') drawGoat(g, o, t, S);
      else if (a.k === 'hippo') drawHippogriff(g, o, t);
      else if (a.k === 'elf') drawElf(g, o, t, S);
      else drawPerson(g, o, a.look, t, S);
    }

    sim.setLevel = (id, lv, locked, enter) => {
      const st = sim.rooms[id]; if (!st) return;
      const L = locked ? 0 : clamp(lv | 0, 0, 3);
      if (st.lv === L && st.locked === !!locked && st.actors.length) return;
      st.lv = L; st.locked = !!locked;
      st.actors = locked ? [] : DEF[id].actors(L).map((s, i) => mkActor(id, s, i, enter));
      syncCrowd();
    };
    sim.roomActors = id => (sim.rooms[id] ? sim.rooms[id].actors : []);

    /* ----- moving staircases and castle travellers ----- */
    const flights = [0, 1, 2].map(i => {
      const yl = FLOORS[i], yu = FLOORS[i + 1], vx = (SHAFT.rx - SHAFT.lx) / 2, vy = (yu - yl) / 2;
      const f = { i, cx:(SHAFT.lx + SHAFT.rx) / 2, cy:(yl + yu) / 2, L:Math.hypot(vx, vy), angP:Math.atan2(vy, vx), angN:Math.atan2(vy, -vx), o:i === 1 ? -1 : 1, state:'hold', timer:rand(2, 6), busy:0, su:0 };
      f.ang = f.o > 0 ? f.angP : f.angN; return f;
    });
    const fEnd = (f, upper) => { const k = upper ? 1 : -1; return [f.cx + k * Math.cos(f.ang) * f.L, f.cy + k * Math.sin(f.ang) * f.L]; };
    const lowerSide = f => (f.o > 0 ? 'L' : 'R'), upperSide = f => (f.o > 0 ? 'R' : 'L');
    function stepFlights(dt) {
      for (const f of flights) {
        if (f.state === 'hold') { f.timer -= dt; if (f.timer <= 0 && f.busy === 0) { f.state = 'swing'; f.su = 0; f.from = f.ang; f.o = -f.o; f.to = f.o > 0 ? f.angP : f.angN; } }
        else { f.su += dt / 1.9; f.ang = lerp(f.from, f.to, ease(Math.min(1, f.su))); if (f.su >= 1) { f.state = 'hold'; f.timer = rand(4.5, 9); } }
      }
    }
    let stairSpr = null;
    function flightSprite() { // one flight of stone steps, horizontal, 2 units per px
      if (stairSpr) return stairSpr;
      const L = 120, c = document.createElement('canvas'); c.width = L * 2 * 3; c.height = 28 * 3;
      const g = c.getContext('2d'); g.scale(3, 3);
      const cy = 18;
      rect(g, 0, cy - 2, L * 2, 8, '#5e586c'); rect(g, 0, cy + 4, L * 2, 2, '#3a3646'); rect(g, 0, cy - 2, L * 2, 1, '#8a8498');
      for (let i = 0; i < 16; i++) { const x = i * L * 2 / 16; poly(g, [x, cy - 2, x + L * 2 / 16, cy - 2, x + L * 2 / 16, cy - 7], '#6e687c'); line(g, x + L * 2 / 16, cy - 7, x + L * 2 / 16, cy - 2, '#4a4658', 0.7); }
      line(g, 0, cy - 14, L * 2, cy - 14, '#8a6a3a', 1.2); for (let x = 6; x < L * 2; x += 12) line(g, x, cy - 14, x, cy - 3, '#6a5a4a', 0.7);
      stairSpr = c; return c;
    }
    function drawFlights(g) {
      const spr = flightSprite();
      for (const f of flights) {
        g.save(); g.translate(f.cx, f.cy); g.rotate(f.ang);
        if (Math.cos(f.ang) < 0) g.scale(1, -1);
        g.drawImage(spr, -f.L, -18 * (Math.cos(f.ang) < 0 ? 1 : 1) + 3, f.L * 2, 28);
        g.restore();
        if (f.state === 'swing') { const e = fEnd(f, true); for (let k = 0; k < 2; k++) puff(g, e[0] + rand(-6, 6), e[1] + rand(-4, 4), 6, 'rgba(160,150,140,.6)', 0.3); }
      }
    }
    // the Great Hall is the fallback when nothing is built yet (v2.1: the Astronomy stair foot became Slughorn's study)
    function availPlaces() { const a = PLACES.filter(p => !p.id || level(p.id) >= 1); return a.length ? a : [PLACES[1]]; }
    function mkTraveller(i) {
      const ps = availPlaces(), p = ps[Math.floor(Math.random() * ps.length)];
      return { look:studentLook(500 + i * 17), x:rand(p.xa, p.xb), y:FLOORS[p.fl] - 5, face:1, pose:'stand', ph:0, t0:i, place:p, fl:p.fl, side:p.side, st:'room', tgt:null, timer:rand(1, 4), wanders:Math.floor(rand(1, 4)), dest:null, wait:0, climb:null, prop:Math.random() < 0.4 ? 'book' : null };
    }
    function pickDest(tr) {
      const ps = availPlaces().filter(p => p !== tr.place);
      tr.dest = ps.length ? ps[Math.floor(Math.random() * ps.length)] : tr.place;
    }
    function stepTraveller(tr, dt) {
      const walkTo = (x, spd) => { const dx = x - tr.x, s = (spd || 20) * dt; if (Math.abs(dx) <= s) { tr.x = x; return true; } tr.x += Math.sign(dx) * s; tr.face = Math.sign(dx); tr.pose = 'walk'; tr.ph += dt * 20 * 0.36; return false; };
      if (tr.st === 'room') {
        if (tr.tgt != null) { if (walkTo(tr.tgt)) { tr.tgt = null; tr.pose = Math.random() < 0.5 ? 'stand' : 'talk'; tr.timer = rand(1.5, 4); } return; }
        tr.timer -= dt; if (tr.timer > 0) return;
        if (tr.wanders-- > 0) { tr.tgt = rand(tr.place.xa, tr.place.xb); return; }
        pickDest(tr); tr.st = 'exit'; return;
      }
      if (tr.st === 'exit') { if (walkTo(LEDGE[tr.side])) { tr.st = 'ledge'; tr.wait = 0; } return; }
      if (tr.st === 'enter') { if (walkTo(tr.tgt)) { tr.st = 'room'; tr.tgt = null; tr.timer = rand(2, 5); tr.wanders = Math.floor(rand(1, 4)); tr.pose = 'stand'; } return; }
      if (tr.st === 'ledge') {
        const d = tr.dest;
        if (tr.fl === d.fl && tr.side === d.side) { tr.place = d; tr.st = 'enter'; tr.tgt = rand(d.xa, d.xb); return; }
        const up = tr.fl < 3 ? flights[tr.fl] : null, dn = tr.fl > 0 ? flights[tr.fl - 1] : null;
        const okUp = up && up.state === 'hold' && lowerSide(up) === tr.side, okDn = dn && dn.state === 'hold' && upperSide(dn) === tr.side;
        let use = null;
        if (d.fl > tr.fl) use = okUp ? [up, true] : null; else if (d.fl < tr.fl) use = okDn ? [dn, false] : null;
        else use = okUp ? [up, true] : okDn ? [dn, false] : null;
        if (!use && tr.wait > 6) use = okUp ? [up, true] : okDn ? [dn, false] : null; // any flight will do after a while
        if (use) {
          const [f, goUp] = use; f.busy++;
          const s = fEnd(f, !goUp), e = fEnd(f, goUp);
          tr.climb = { f, goUp, sx:s[0], sy:s[1], ex:e[0], ey:e[1], u:0 }; tr.st = 'toStair'; return;
        }
        tr.wait += dt; tr.pose = tr.wait > 3 ? 'talk' : 'stand'; tr.face = tr.side === 'L' ? 1 : -1;
        if (tr.wait > 16) { pickDest(tr); tr.wait = 0; }
        return;
      }
      if (tr.st === 'toStair') { if (walkTo(tr.climb.sx)) tr.st = 'climb'; return; }
      if (tr.st === 'climb') {
        const c = tr.climb, len = Math.hypot(c.ex - c.sx, c.ey - c.sy);
        c.u += dt * 18 / len;
        const u = Math.min(1, c.u);
        tr.x = lerp(c.sx, c.ex, u); tr.y = lerp(c.sy, c.ey, u) - 5; tr.face = c.ex > c.sx ? 1 : -1; tr.pose = 'walk'; tr.ph += dt * 18 * 0.4;
        if (u >= 1) { c.f.busy--; tr.fl += c.goUp ? 1 : -1; tr.side = c.ex < 1060 ? 'L' : 'R'; tr.y = FLOORS[tr.fl] - 5; tr.climb = null; tr.st = 'ledge'; tr.wait = 0; }
      }
    }
    // Crowd sizes follow the built levels.
    function syncCrowd() {
      let castle = 0; for (const id of ['nagyterem', 'konyvtar', 'bajitaltan', 'gyengelkedo', 'szukseg', 'trofeaterem', 'parbajklub']) castle += level(id);
      const want = Math.min(7, 2 + Math.floor(castle / 2));
      while (sim.travellers.length < want) sim.travellers.push(mkTraveller(sim.travellers.length));
      while (sim.travellers.length > want) { const tr = sim.travellers.pop(); if (tr.climb) tr.climb.f.busy--; }
      const tun = level('szarnyasvadkan') >= 3 ? 2 : level('szarnyasvadkan') >= 1 ? 1 : 0;
      while (sim.tunnel.length < tun) sim.tunnel.push({ look:studentLook(900 + sim.tunnel.length * 7), x:rand(1300, 2500), dir:sim.tunnel.length ? -1 : 1, pause:0, ph:0, t0:sim.tunnel.length * 2 });
      sim.tunnel.length = Math.min(sim.tunnel.length, tun);
      const vill = ['mezesfalas', 'haromsepru', 'posta', 'szarnyasvadkan'].reduce((s, id) => s + level(id), 0);
      const rd = 1 + Math.min(3, Math.floor(vill / 3));
      while (sim.road.length < rd) sim.road.push({ look:Object.assign(studentLook(700 + sim.road.length * 11), { s:0.74 }), x:rand(1460, 1880), dir:Math.random() < 0.5 ? 1 : -1, pause:0, ph:0, t0:sim.road.length });
      sim.road.length = Math.min(sim.road.length, rd);
    }
    syncCrowd();
    function stepWalker(w, dt, xa, xb, spd) {
      if (w.pause > 0) { w.pause -= dt; return; }
      w.x += w.dir * spd * dt; w.ph += dt * spd * 0.36;
      if (w.x > xb) { w.x = xb; w.dir = -1; w.pause = rand(1, 4); } else if (w.x < xa) { w.x = xa; w.dir = 1; w.pause = rand(1, 4); }
    }
    const tunnelY = x => (x < TUN.x1 ? lerp(1222, 1290, clamp((x - TUN.x0) / (TUN.x1 - TUN.x0), 0, 1)) : 1290) - 2;

    /* ----- construction site and particles ----- */
    sim.construct = (id, dur) => { sim.cons[id] = { t:0, dur:dur || 2.2, hits:0 }; };
    sim.burst = (x, y, n, cols, sp) => {
      for (let i = 0; i < n && sim.particles.length < 500; i++) {
        const a = Math.random() * TAU, v = (sp || 120) * (0.3 + Math.random() * 0.7);
        sim.particles.push({ x, y, vx:Math.cos(a) * v, vy:Math.sin(a) * v - 40, life:0.7 + Math.random() * 0.8, t:0, c:cols[i % cols.length], r:1 + Math.random() * 2.2, k:'spark' });
      }
    };
    sim.dust = (x, y, n) => { for (let i = 0; i < n && sim.particles.length < 500; i++) sim.particles.push({ x:x + rand(-10, 10), y:y + rand(-6, 6), vx:rand(-14, 14), vy:rand(-22, -6), life:rand(0.8, 1.6), t:0, c:'rgba(180,160,130,.8)', r:rand(5, 11), k:'dust' }); };
    function drawCons(g, id, c, t, S) {
      const r = ROOMS[id], w = r.w, h = r.h, u = c.t / c.dur, grow = Math.min(1, u / 0.18);
      g.fillStyle = 'rgba(24,18,12,.42)'; g.fillRect(0, 0, w, h);
      const poles = [8, w / 3, (2 * w) / 3, w - 8];
      for (const x of poles) { rect(g, x - 1.6, h - (h - 4) * grow, 3.2, (h - 4) * grow, '#a8865a'); rect(g, x - 1.6, h - (h - 4) * grow, 1, (h - 4) * grow, '#c8a67a'); }
      if (grow >= 1) {
        for (const yy of [h * 0.62, h * 0.3]) { rect(g, 2, yy, w - 4, 4, '#b8925a'); rect(g, 2, yy, w - 4, 1.2, '#d8b27a'); }
        g.strokeStyle = '#8a6a42'; g.lineWidth = 1.4;
        for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(poles[i], h * 0.62); g.lineTo(poles[i + 1], h * 0.3); g.moveTo(poles[i], h - 2); g.lineTo(poles[i + 1], h * 0.62 + 4); g.stroke(); }
      }
      // house-elves at work
      const S2 = S;
      drawElf(g, { x:lerp(-10, w + 10, (c.t * 0.42) % 1), y:h - 4, face:1, pose:'carry', ph:c.t * 12, prop:'plank', t0:0 }, t, S2);
      drawElf(g, { x:w / 3 + 16, y:h * 0.62, face:1, pose:'hammer', prop:'hammer', t0:0 }, t, S2);
      drawElf(g, { x:(2 * w) / 3 - 14, y:h - 4, face:-1, pose:'hammer', prop:'hammer', t0:0.24 }, t, S2);
      if (grow >= 1) drawElf(g, { x:w - 30, y:h * 0.3, face:-1, pose:'carry', prop:'plank', t0:0.5 }, t, S2);
      const hu = (t * 2.1) % 1;
      if (hu > 0.55 && hu < 0.7) { star4(g, w / 3 + 16 + 8, h * 0.62 - 12, 3, '#fff2b0'); star4(g, (2 * w) / 3 - 14 - 8, h - 15, 2.4, '#fff2b0'); }
      for (let i = 0; i < 6; i++) { const k = (c.t * 0.7 + i / 6) % 1, x = (i * 97.3) % w; puff(g, x, h - 10 - k * 40, 8 + k * 16, 'rgba(170,150,120,.8)', (1 - k) * 0.45); }
      if (u > 0.8) { g.fillStyle = `rgba(255,248,220,${(u - 0.8) / 0.2 * 0.85})`; g.fillRect(0, 0, w, h); }
    }

    /* ----- update ----- */
    sim.update = dt => {
      sim.t += dt;
      for (const id of ROOM_IDS) {
        const st = sim.rooms[id], r = ROOMS[id];
        for (const a of st.actors) stepActor(a, dt, r);
        const c = sim.cons[id];
        if (c) { c.t += dt; if (c.t >= c.dur) delete sim.cons[id]; }
      }
      stepFlights(dt);
      for (const tr of sim.travellers) stepTraveller(tr, dt);
      for (const w of sim.tunnel) stepWalker(w, dt, TUN.x0 + 6, 2585, 16);
      for (const w of sim.road) stepWalker(w, dt, 1452, 1890, 18);
      for (let i = sim.particles.length - 1; i >= 0; i--) {
        const p = sim.particles[i]; p.t += dt;
        if (p.t >= p.life) { sim.particles.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.k === 'spark') { p.vx *= 0.96; p.vy = p.vy * 0.96 + 60 * dt; } else { p.vx *= 0.98; p.vy *= 0.98; }
      }
    };

    /* ----- drawing ----- */
    const inView = (v, x0, y0, x1, y1) => x1 >= v.x0 && x0 <= v.x1 && y1 >= v.y0 && y0 <= v.y1;
    sim.drawSky = (g, v, S) => {
      sim.S = S; const t = sim.t;
      // clouds
      const cs = cloudSprite();
      for (const [x0, y, s, sp] of CLOUDS) {
        const x = ((x0 + t * sp) % 3320) - 300;
        if (!inView(v, x, y, x + 320 * s, y + 110 * s)) continue;
        g.globalAlpha = 0.32; g.drawImage(cs, x, y, 320 * s, 110 * s); g.globalAlpha = 1;
      }
      // twinkling bright stars
      for (let i = 0; i < STARS.length; i += 9) {
        const s = STARS[i]; if (s[2] < 0.9 || s[0] < v.x0 || s[0] > v.x1 || s[1] < v.y0 || s[1] > v.y1) continue;
        const a = 0.5 + 0.5 * Math.sin(t * (1 + (i % 5) * 0.4) + i);
        if (a > 0.75) star4(g, s[0] + s[2] / 2, s[1] + s[2] / 2, (1.5 + s[2]) * a, '#fff8e8');
      }
      if (inView(v, MOON.x - 200, MOON.y - 200, MOON.x + 200, MOON.y + 200)) glow(g, MOON.x, MOON.y, MOON.r * 3.2, '#c8d8ff', 0.12 + 0.05 * Math.sin(t * 0.7));
      // lake: shimmer and, now and then, a tentacle of the Giant Squid
      if (inView(v, 0, 1000, 340, 1080)) {
        for (let i = 0; i < 8; i++) { const x = 20 + ((i * 47 + t * 6) % 300); g.globalAlpha = 0.25 + 0.2 * Math.sin(t * 2 + i); rect(g, x, GROUND + 1 + (i % 3) * 2, 10 + (i % 4) * 4, 0.8, '#c8d4ff'); }
        g.globalAlpha = 1;
        const u = (t % 32) / 32;
        if (u < 0.2) {
          const k = Math.sin(u / 0.2 * Math.PI), x = 110;
          g.strokeStyle = '#3a4a3a'; g.lineWidth = 5; g.lineCap = 'round';
          g.beginPath(); g.moveTo(x, GROUND + 6); g.quadraticCurveTo(x - 10, GROUND - 30 * k, x + 8 + Math.sin(t * 3) * 6, GROUND - 46 * k); g.stroke();
          g.lineWidth = 3; g.beginPath(); g.moveTo(x + 26, GROUND + 6); g.quadraticCurveTo(x + 20, GROUND - 18 * k, x + 34 + Math.sin(t * 2.6) * 4, GROUND - 28 * k); g.stroke(); g.lineCap = 'butt';
        }
      }
      // smoke from the Hogsmeade back rows
      for (const [x, hw, hh] of BGHOUSES) {
        const cx = x + hw * 0.7 + 3, cy = GROUND - hh - hw * 0.5;
        if (!inView(v, cx - 40, cy - 120, cx + 40, cy)) continue;
        for (let i = 0; i < 3; i++) { const u = (t * 0.1 + i / 3 + x * 0.001) % 1; puff(g, cx + u * 14, cy - u * 90, 4 + u * 14, '#5a5a70', (1 - u) * 0.3); }
      }
      // living portraits on the staircase walls (only when they are big enough to see)
      if (S > 0.9 && inView(v, 962, 470, 1158, 1222)) drawPortraits(g, v, t);
      // students on the path to Hogsmeade, behind Hagrid's hut (smaller: further away)
      for (const w of sim.road) if (inView(v, w.x - 20, GROUND - 40, w.x + 20, GROUND + 4)) drawPerson(g, { x:w.x, y:GROUND - 3, face:w.dir, pose:w.pause > 0 ? 'talk' : 'walk', ph:w.ph, prop:null, t0:w.t0 }, w.look, t, S);
    };
    sim.drawRoom = (g, id, front, v, S) => {
      const r = ROOMS[id], st = sim.rooms[id], d = DEF[id], t = sim.t, c = sim.cons[id];
      sim.S = S;
      g.save(); g.translate(r.x0, r.y0);
      if (!front) {
        if (!st.locked && d.fx) d.fx(g, st.lv, t, r.w, r.h, sim);
        if (!c) for (const a of st.actors) if (a.spec.back) drawActor(g, a, t, S);
      } else {
        if (!c) for (const a of st.actors) if (!a.spec.back) drawActor(g, a, t, S);
        if (!st.locked && d.fxf) d.fxf(g, st.lv, t, r.w, r.h, sim);
        if (c) { g.save(); g.beginPath(); g.rect(0, 0, r.w, r.h); g.clip(); drawCons(g, id, c, t, S); g.restore(); }
      }
      g.restore();
    };
    sim.drawFront = (g, v, S) => {
      sim.S = S; const t = sim.t;
      // torches (corridor, staircase hall, tunnel)
      const tunLit = level('szarnyasvadkan');
      for (let i = 0; i < TORCHES.length; i++) {
        const [x, y] = TORCHES[i];
        if (!inView(v, x - 30, y - 40, x + 30, y + 20)) continue;
        if (y > 1240 && !tunLit) continue;
        if (y > 1240) torchBracket(g, x, y);
        glow(g, x, y - 5, 24, '#ff9a40', 0.42 + 0.08 * Math.sin(t * 9 + i)); flame(g, x, y, 5, 9, t, i);
      }
      if (inView(v, SHAFT.x0 - 40, FLOORS[3] - 200, SHAFT.x1 + 40, FLOORS[0] + 20)) drawFlights(g);
      for (const tr of sim.travellers) if (inView(v, tr.x - 20, tr.y - 40, tr.x + 20, tr.y + 5)) drawPerson(g, tr, tr.look, t, S);
      for (const w of sim.tunnel) {
        const y = tunnelY(w.x);
        if (!inView(v, w.x - 30, y - 40, w.x + 30, y + 5)) continue;
        drawPerson(g, { x:w.x, y, face:w.dir, pose:w.pause > 0 ? 'stand' : 'walk', ph:w.ph, prop:'lantern', t0:w.t0 }, w.look, t, S);
        glow(g, w.x + w.dir * 10, y - 12, 26, '#ffc070', 0.4);
      }
      // lamp posts on the road and the high street
      for (const x of LAMPS) {
        if (!inView(v, x - 30, GROUND - 70, x + 30, GROUND)) continue;
        rect(g, x - 1.4, GROUND - 52, 2.8, 52, '#1e1e24'); rect(g, x - 4, GROUND - 4, 8, 4, '#1e1e24');
        rect(g, x - 4.6, GROUND - 64, 9.2, 12, '#2a2a30'); rect(g, x - 3.4, GROUND - 62, 6.8, 9, '#ffd27a'); poly(g, [x - 6, GROUND - 64, x, GROUND - 70, x + 6, GROUND - 64], '#2a2a30');
        rect(g, x - 6, GROUND - 71, 12, 2, '#eef2fa');
        glow(g, x, GROUND - 57, 30, '#ffb85a', 0.45 + 0.05 * Math.sin(t * 5 + x));
      }
      // snowfall outside (skips the castle and the cut-open rooms)
      const vw = v.x1 - v.x0, vh = v.y1 - v.y0, fs = Math.max(1.1, 1.6 / S);
      g.fillStyle = 'rgba(240,244,255,.85)';
      for (let i = 0; i < 110; i++) {
        const x = v.x0 + ((i * 197.3 + t * (6 + (i % 5) * 3) + Math.sin(t * 0.8 + i) * 12) % vw + vw) % vw;
        const y = v.y0 + ((i * 89.7 + t * (16 + (i % 7) * 4)) % vh);
        if (y > GROUND || (x > 330 && x < 1450 && y > 240) || (y > 860 && x > 1500 && x < 1740)) continue;
        if (x > 1880 && x < 2930 && y > 660) continue;
        if (x > 2990 && x < 3140 && y > 930) continue; // inside the paddock barn
        g.fillRect(x, y, fs, fs);
      }
      // particles
      for (const p of sim.particles) {
        const a = 1 - p.t / p.life;
        if (p.k === 'dust') puff(g, p.x, p.y, p.r * (1 + p.t), p.c, a * 0.5);
        else { g.globalAlpha = a; g.fillStyle = p.c; g.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r); }
      }
      g.globalAlpha = 1;
    };
    return sim;
  }

  return { WORLD, ROOMS, ROOM_IDS, GROUND, drawBackdrop, bakeRoom, createSim, glow, puff, star4, flame, crest, rng, drawPerson, drawElf, drawOwl, studentLook, LOOKS };
})();
