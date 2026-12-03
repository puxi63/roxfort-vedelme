/*
 * ICON — procedural icon painter for "Roxfort védelmében" (no emoji anywhere in the game).
 *
 * Every icon is drawn in code on a 64-unit square (night/gold palette, small shapes with highlights),
 * then a dark outline halo is added so the icon reads on any background at 16–64 px.
 * Rendered sprites are cached per pixel size; data URLs are cached per (name, size).
 *
 * API (classic script, global ICON):
 *   ICON.draw(ctx, name, x, y, size)      draws the icon centred on (x, y), `size` in the ctx's current units
 *   ICON.url(name, size)                  cached data URL (rendered at 2x for devicePixelRatio <= 2)
 *   ICON.html(name, size, extraClass?)    '<img class="icx …" …>' for innerHTML
 *   ICON.has(name), ICON.names()
 *   ICON.EMOJI                            map: every emoji/pictograph used in the project -> icon name
 *   ICON.fromEmoji(str)                   icon name for an emoji (variation selectors ignored) or null
 *   ICON.scrubDom(root)                   safety net: replaces leftover emoji text inside `root` with icon images
 */
const ICON = (() => {
  'use strict';
  const TAU = Math.PI * 2;
  const INK = '#1a1326';
  let c = null;   // art layer (gets the outline halo)
  let gl = null;  // glow layer (soft light under the art, no halo)

  /* ================= drawing helpers (64-unit space) ================= */
  const P = d => (typeof d === 'string' ? new Path2D(d) : d);
  function grad(x0, y0, x1, y1, cols) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    cols.forEach((col, i) => g.addColorStop(cols.length === 1 ? 0 : i / (cols.length - 1), col));
    return g;
  }
  const vg = (y0, y1, ...cols) => grad(0, y0, 0, y1, cols);
  const dg = (x0, y0, x1, y1, ...cols) => grad(x0, y0, x1, y1, cols);
  function rg(cx, cy, r, ...cols) {
    const g = c.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.05, cx, cy, r);
    cols.forEach((col, i) => g.addColorStop(i / (cols.length - 1), col));
    return g;
  }
  /** Filled shape with a thin ink rim (lw 0 = no rim). */
  function S(d, fill, lw, stroke) {
    const p = P(d);
    if (fill) { c.fillStyle = fill; c.fill(p); }
    if (lw !== 0) { c.strokeStyle = stroke || INK; c.lineWidth = lw || 2; c.lineJoin = 'round'; c.stroke(p); }
    return p;
  }
  /** Stroked line (round caps). */
  function L(d, col, lw) {
    c.strokeStyle = col; c.lineWidth = lw || 2; c.lineCap = 'round'; c.lineJoin = 'round';
    c.stroke(P(d));
  }
  function circleP(cx, cy, r) { const p = new Path2D(); p.arc(cx, cy, r, 0, TAU); return p; }
  function ellP(cx, cy, rx, ry, rot) { const p = new Path2D(); p.ellipse(cx, cy, rx, ry, rot || 0, 0, TAU); return p; }
  const O = (cx, cy, r, fill, lw, stroke) => S(circleP(cx, cy, r), fill, lw, stroke);
  const E = (cx, cy, rx, ry, rot, fill, lw, stroke) => S(ellP(cx, cy, rx, ry, rot), fill, lw, stroke);
  /** White highlight (no rim). */
  function HL(cx, cy, rx, ry, rot, a) {
    c.save(); c.globalAlpha = a == null ? 0.55 : a; c.fillStyle = '#ffffff'; c.fill(ellP(cx, cy, rx, ry, rot)); c.restore();
  }
  /** Soft glow on the glow layer. */
  function G(cx, cy, r, col, a) {
    const g = gl.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    gl.save(); gl.globalAlpha = a == null ? 0.7 : a; gl.fillStyle = g; gl.fillRect(cx - r, cy - r, r * 2, r * 2); gl.restore();
  }
  /** Runs fn with the art layer rotated around (cx, cy). */
  function R(cx, cy, ang, fn) { c.save(); c.translate(cx, cy); c.rotate(ang); c.translate(-cx, -cy); fn(); c.restore(); }
  function starP(cx, cy, R1, r1, n, rot) {
    const p = new Path2D();
    for (let i = 0; i < n * 2; i++) {
      const a = (rot || 0) - Math.PI / 2 + i * Math.PI / n, r = i % 2 ? r1 : R1;
      if (i) p.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); else p.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    p.closePath(); return p;
  }
  /** Wavy closed blob (manes, bushes, explosions). */
  function blobP(cx, cy, R1, amp, n, ph, sy) {
    const p = new Path2D(), N = n * 10;
    for (let i = 0; i <= N; i++) {
      const a = i / N * TAU, r = R1 + amp * Math.cos(a * n + (ph || 0));
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * (sy || 1);
      if (i) p.lineTo(x, y); else p.moveTo(x, y);
    }
    p.closePath(); return p;
  }
  function rrP(x, y, w, h, r) {
    return `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;
  }
  function sparkle(cx, cy, r, col) { S(starP(cx, cy, r, r * 0.28, 4, 0), col || '#ffffff', 0); }
  function text(str, x, y, px, col) {
    c.fillStyle = col; c.font = `bold ${px}px Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(str, x, y);
  }
  const GOLD = () => vg(6, 58, '#fff4c0', '#f0c850', '#a8761c');
  const SILVER = () => vg(6, 58, '#ffffff', '#d6deea', '#8090a8');
  const PATRONUS = () => vg(4, 60, '#ffffff', '#cfe6ff', '#7aa8e8');

  /* ---------- shared pieces ---------- */
  function coin(cx, cy, r, face, edge) {
    E(cx, cy + r * 0.14, r, r * 0.96, 0, edge || '#8a5e14', 2);
    O(cx, cy, r, face || rg(cx, cy, r * 1.2, '#fff6c8', '#f2c94e', '#b8861e'), 2);
    O(cx, cy, r * 0.74, null, 1.6, 'rgba(120,80,10,.85)');
  }
  function vial(liquid, glowC, extra) {
    if (glowC) G(32, 42, 26, glowC, 0.8);
    const body = 'M26 8H38V22Q52 28 52 42Q52 58 32 58Q12 58 12 42Q12 28 26 22Z';
    S(body, 'rgba(205,225,250,.35)', 2.4);
    c.save(); c.clip(P(body)); c.fillStyle = liquid; c.fillRect(8, 36, 48, 26);
    c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(8, 36, 48, 2.5); c.restore();
    S(body, null, 2.4, '#e8f0fa');
    S(body, null, 1, INK);
    S(rrP(24, 3, 16, 8, 2), vg(3, 11, '#c08850', '#6a4020'), 1.6);
    HL(21, 40, 3, 8, 0.3, 0.6);
    if (extra) extra();
  }
  function book(x, y, w, h, cover, band) {
    S(rrP(x + 3, y + 2, w, h, 2), '#efe4cf', 1.6);
    S(rrP(x, y, w, h, 3), cover, 2);
    L(`M${x + 6} ${y + 2}V${y + h - 2}`, 'rgba(0,0,0,.35)', 2);
    if (band) { L(`M${x + 12} ${y + h * 0.3}H${x + w - 6}M${x + 12} ${y + h * 0.7}H${x + w - 6}`, band, 2.4); }
  }
  function speaker() { S('M6 24H18L34 10V54L18 40H6Z', vg(10, 54, '#fff6dc', '#e2cc96'), 2); }
  function hood(fill) { return S('M32 4Q52 6 54 30L58 60H6L10 30Q12 6 32 4Z', fill, 2); }

  /* ================= the icons ================= */
  const D = {};

  /* ---------- UI glyphs ---------- */
  D.check = () => L('M10 34L26 50L54 14', vg(14, 50, '#d8ffc0', '#58c050', '#2a8a30'), 10);
  D.cross = () => L('M14 14L50 50M50 14L14 50', vg(10, 54, '#ffb0a0', '#e04a3a', '#9a1a12'), 10);
  D.close = () => L('M15 15L49 49M49 15L15 49', vg(10, 54, '#ffffff', '#efe4cf', '#c8b48a'), 9);
  D.play = () => { S('M16 8L56 32L16 56Z', GOLD(), 2.4); HL(24, 24, 3, 9, 0.2, 0.5); };
  D.pause = () => { S(rrP(13, 9, 14, 46, 3), GOLD(), 2.4); S(rrP(37, 9, 14, 46, 3), GOLD(), 2.4); };
  D.speed = () => { S('M4 12L30 32L4 52Z', GOLD(), 2.2); S('M30 12L58 32L30 52Z', GOLD(), 2.2); };
  D.sound_on = () => { speaker(); L('M40 22Q46 32 40 42', '#fff6dc', 4.5); L('M46 14Q58 32 46 50', '#fff6dc', 4.5); };
  D.sound_off = () => { speaker(); L('M40 22L58 42M58 22L40 42', '#ff6a5a', 6); };
  D.arrow_right = () => { S('M6 25H32V12L58 32L32 52V39H6Z', GOLD(), 2.4); HL(16, 28, 8, 1.5, 0, 0.5); };
  D.arrow_left = () => R(32, 32, Math.PI, D.arrow_right);
  D.arrow_up = () => R(32, 32, -Math.PI / 2, D.arrow_right);
  D.arrow_down = () => R(32, 32, Math.PI / 2, D.arrow_right);
  D.question = () => {
    G(32, 32, 30, 'rgba(120,170,255,.9)', 0.5);
    L('M20 21Q20 7 32 7Q45 7 45 20Q45 29 36 33Q32 36 32 43', '#2a3a7a', 12);
    L('M20 21Q20 7 32 7Q45 7 45 20Q45 29 36 33Q32 36 32 43', vg(6, 44, '#ffffff', '#a8c8ff', '#5a7ad8'), 7);
    O(32, 54, 5.5, '#c8dcff', 2);
  };
  D.lock = () => {
    L('M21 30V20Q21 8 32 8Q43 8 43 20V30', '#4a5468', 9); L('M21 30V20Q21 8 32 8Q43 8 43 20V30', vg(8, 30, '#ffffff', '#a8b4c8'), 5);
    S(rrP(11, 28, 42, 30, 5), GOLD(), 2.4); O(32, 39, 4.5, INK, 0); S('M30 40H34L35 50H29Z', INK, 0);
    HL(17, 34, 2, 5, 0, 0.5);
  };
  D.unlock = () => {
    L('M21 30V18Q21 6 32 6Q43 6 43 18V20', '#4a5468', 9); L('M21 30V18Q21 6 32 6Q43 6 43 18V20', vg(8, 30, '#ffffff', '#a8b4c8'), 5);
    S(rrP(11, 28, 42, 30, 5), vg(28, 58, '#e0ffd0', '#8ad070', '#3a8a3a'), 2.4); O(32, 39, 4.5, INK, 0); S('M30 40H34L35 50H29Z', INK, 0);
  };
  D.hammer = () => R(32, 32, -0.65, () => {
    S(rrP(28, 18, 8, 42, 3), vg(18, 60, '#c89a60', '#7a5028'), 2);
    S(rrP(12, 6, 40, 15, 3), vg(6, 21, '#e8eef6', '#8a96a8', '#4a5468'), 2.2);
    HL(24, 10, 9, 1.8, 0, 0.6);
  });
  D.home = () => { S('M6 32L32 8L58 32H50V57H14V32Z', GOLD(), 2.4); S('M27 57V42H37V57Z', '#3a2a1a', 1.6); };
  D.note = () => { L('M24 46V10L50 6V40', '#ffd0f0', 5); O(18, 47, 7, '#ffd0f0', 2); O(44, 41, 7, '#ffd0f0', 2); L('M24 16L50 12', '#ffd0f0', 6); };

  /* ---------- stars, sparks, currencies ---------- */
  D.star = () => { S(starP(32, 34, 28, 12, 5), GOLD(), 2.4); HL(25, 26, 4, 2.2, -0.6, 0.6); };
  D.star_off = () => S(starP(32, 34, 28, 12, 5), vg(6, 60, '#5a6280', '#2a3048'), 2.4, '#0c0f1a');
  D.star4 = () => { G(32, 32, 28, 'rgba(255,220,140,.9)', 0.5); S(starP(32, 32, 28, 7, 4), GOLD(), 2); };
  D.star_glow = () => {
    G(32, 32, 32, 'rgba(255,230,150,1)', 0.8);
    for (let i = 0; i < 8; i++) R(32, 32, i * Math.PI / 4 + 0.39, () => L('M32 4V9', '#fff0b0', 2.5));
    S(starP(32, 33, 22, 9.5, 5), vg(10, 56, '#ffffff', '#ffe27a', '#d8a02a'), 2.2);
  };
  D.spark = () => { // varázserő
    G(30, 32, 30, 'rgba(255,214,120,1)', 0.75);
    S(starP(29, 33, 26, 6.5, 4, 0), vg(6, 60, '#ffffff', '#ffe68a', '#e0a020'), 2);
    S(starP(50, 13, 10, 3, 4, 0), '#fff6d0', 1.4);
    S(starP(13, 52, 7, 2, 4, 0), '#fff6d0', 1.2);
  };
  D.galleon = () => { coin(32, 31, 25); text('G', 32, 33, 26, '#8a5e14'); HL(22, 19, 6, 3, -0.6, 0.6); };
  D.da_coin = () => {
    G(32, 32, 32, 'rgba(255,220,120,1)', 0.7);
    coin(32, 31, 25); text('DS', 32, 33, 19, '#7a5010'); HL(22, 19, 6, 3, -0.6, 0.6);
    sparkle(54, 10, 7, '#fffbe0');
  };
  D.moneybag = () => {
    S('M24 16Q14 24 10 40Q8 58 32 58Q56 58 54 40Q50 24 40 16Z', vg(14, 58, '#c89a60', '#8a5a2c', '#5a3818'), 2.2);
    S('M22 8L30 16H34L42 8Q32 12 22 8Z', '#b8864a', 2);
    L('M22 17H42', '#e8c46a', 3.5);
    coin(32, 40, 10); HL(20, 30, 3, 7, 0.4, 0.4);
  };

  /* ---------- defence, castle, buildings ---------- */
  D.shield = () => {
    const sh = 'M32 4L56 12Q57 42 32 60Q7 42 8 12Z';
    S(sh, vg(4, 60, '#8ac0ff', '#2a5ab8', '#14306a'), 0);
    c.save(); c.clip(P(sh)); c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(0, 0, 32, 64); c.restore();
    S(sh, null, 4, '#e8c46a'); S(sh, null, 1.4, INK);
    S(starP(32, 30, 11, 4.6, 5), '#ffe6a0', 1.4);
  };
  D.protego = () => {
    G(32, 40, 32, 'rgba(150,200,255,1)', 0.7);
    const dome = 'M6 50A26 26 0 0 1 58 50Z';
    S(dome, 'rgba(160,205,255,.4)', 0);
    c.save(); c.clip(P(dome));
    for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++) {
      const cx = 8 + i * 10 + (row % 2) * 5, cy = 48 - row * 9, p = new Path2D();
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; p.lineTo(cx + Math.cos(a) * 5, cy + Math.sin(a) * 5); }
      p.closePath(); c.strokeStyle = 'rgba(230,245,255,.85)'; c.lineWidth = 1.2; c.stroke(p);
    }
    c.restore();
    L('M6 50A26 26 0 0 1 58 50', '#e8f4ff', 3.5);
    S(rrP(3, 49, 58, 6, 3), vg(49, 55, '#cfe6ff', '#6a9ad8'), 1.6);
  };
  D.castle = () => {
    const stone = vg(14, 60, '#dcd6c8', '#a8a090', '#6a6458');
    S('M14 30H50V58H14Z', stone, 2);
    S('M4 22H18V58H4Z', stone, 2); S('M46 22H60V58H46Z', stone, 2); S('M24 18H40V58H24Z', stone, 2);
    const roof = vg(2, 22, '#5a6a9a', '#2a3458');
    S('M2 23L11 4L20 23Z', roof, 2); S('M44 23L53 4L62 23Z', roof, 2); S('M22 19L32 0L42 19Z', roof, 2);
    S('M27 58V48Q32 41 37 48V58Z', '#3a2a1a', 1.6);
    for (const [x, y] of [[9, 30], [51, 30], [30, 26], [9, 42], [51, 42]]) S(rrP(x, y, 4, 6, 2), '#ffd060', 0);
  };
  D.tower = () => {
    S('M22 22H42L44 60H20Z', vg(22, 60, '#dcd6c8', '#8a8478'), 2);
    S('M18 24L32 2L46 24Z', vg(2, 24, '#6a7ab0', '#2a3458'), 2);
    L('M32 2V-2', INK, 2); S('M32 1L42 4L32 7Z', '#2a4fa8', 1);
    S(rrP(29, 30, 6, 9, 3), '#ffd060', 0); S(rrP(29, 45, 6, 9, 3), '#ffd060', 0);
  };
  D.bastion = () => {
    const stone = vg(10, 60, '#dcd6c8', '#a8a090', '#6a6458');
    S('M4 26H20V60H4Z M44 26H60V60H44Z', stone, 2);
    S('M4 26V18H8V22H12V18H16V22H20V26Z M44 26V18H48V22H52V18H56V22H60V26Z', stone, 1.6);
    S('M18 34H46V60H18Z', stone, 2);
    S('M18 34V28H22V31H26V28H30V31H34V28H38V31H42V28H46V34Z', stone, 1.6);
    S('M27 60V50Q32 44 37 50V60Z', '#3a2a1a', 1.6);
    L('M4 40H20M44 40H60M4 50H20M44 50H60', 'rgba(60,50,40,.6)', 1);
  };
  D.wall = () => {
    S('M6 12H58V54H6Z', '#a8583a', 2);
    c.strokeStyle = '#e8d8c0'; c.lineWidth = 2;
    for (let r = 0; r < 4; r++) {
      const y = 12 + r * 10.5; L(`M6 ${y}H58`, '#e8d8c0', 2);
      for (let x = (r % 2 ? 12 : 22); x < 58; x += 20) L(`M${x} ${y}V${y + 10.5}`, '#e8d8c0', 2);
    }
    S('M6 12H58V54H6Z', null, 2);
    HL(18, 16, 8, 1.5, 0, 0.35);
  };
  D.house = () => { // Grimmauld Place: a tall, dark, crooked town house
    S('M16 22L32 6L48 22V60H16Z', vg(6, 60, '#6a6a7a', '#34343e'), 2);
    S('M12 24L32 4L52 24', null, 3);
    for (const [x, y] of [[21, 26], [37, 26], [21, 40], [37, 40]]) S(rrP(x, y, 6, 8, 1), '#c8a050', 1.2);
    S('M28 60V50H36V60Z', '#2a1a12', 1.4); S('M42 8V16L46 18V8Z', '#4a4a56', 1.4);
  };
  D.hut = () => { // Hagrid's hut: round stone hut, thatched cone roof, smoke
    L('M44 12Q40 6 46 2', 'rgba(220,220,230,.8)', 3);
    S('M12 34H52V58H12Z', vg(34, 58, '#c8b8a0', '#7a6a58'), 2);
    S('M6 36L32 10L58 36Z', vg(10, 36, '#e8c070', '#9a7030'), 2);
    L('M14 30L32 14M20 34L34 20M44 26L50 32', 'rgba(110,80,30,.7)', 1.4);
    S('M26 58V44Q32 38 38 44V58Z', '#5a3a1a', 1.6); S(rrP(41, 42, 7, 7, 1), '#ffd060', 1.2);
    S('M40 12H46V22L40 18Z', '#7a6a58', 1.4);
  };
  D.door = () => {
    G(32, 34, 30, 'rgba(255,210,120,1)', 0.5);
    S('M12 60V26Q12 6 32 6Q52 6 52 26V60Z', vg(6, 60, '#b8804a', '#6a4020'), 2.4);
    L('M22 10V60M32 6V60M42 10V60', 'rgba(50,30,10,.55)', 1.4);
    L('M12 22H52M12 46H52', '#4a4a56', 3.5);
    O(44, 36, 3, '#e8c46a', 1.4);
  };
  D.tunnel = () => {
    S('M4 58Q4 14 32 12Q60 14 60 58Z', vg(12, 58, '#a8a090', '#5a5448'), 2);
    S('M14 58Q14 26 32 24Q50 26 50 58Z', '#07060c', 1.6);
    L('M10 30L16 34M8 44L14 46M54 32L48 36M56 46L50 48M24 16L26 22M40 16L38 22', 'rgba(40,34,28,.7)', 1.6);
    G(32, 50, 12, 'rgba(255,200,110,1)', 0.4);
  };

  /* ---------- weapons, tools ---------- */
  function swordAt(ang, cx, cy) {
    R(cx, cy, ang, () => {
      S('M29 4L35 4L35 40L32 44L29 40Z', vg(4, 44, '#ffffff', '#c8d0dc', '#7a8698'), 1.8);
      L('M32 7V38', 'rgba(255,255,255,.75)', 1.2);
      S(rrP(18, 40, 28, 6, 2.5), GOLD(), 1.8);
      S(rrP(29, 45, 6, 12, 2), vg(45, 57, '#8a5a2a', '#5a3818'), 1.6);
      O(32, 59, 3.4, '#d01a30', 1.4); O(32, 43, 2.4, '#d01a30', 1);
    });
  }
  D.sword = () => swordAt(Math.PI / 4, 32, 32);
  D.swords = () => { swordAt(Math.PI / 4.2, 32, 32); swordAt(-Math.PI / 4.2, 32, 32); };
  D.bow = () => {
    L('M18 6Q50 32 18 58', vg(6, 58, '#c89a60', '#7a5028'), 5);
    L('M18 6L18 58', '#efe4cf', 1.4);
    L('M8 32H52', '#8a6a3a', 2.6);
    S('M50 27L60 32L50 37Z', '#c8d0dc', 1.4);
    S('M6 28L12 32L6 36L10 32Z', '#d84a3a', 1.2);
  };
  D.crossbow = () => R(32, 32, -Math.PI / 4, () => {
    S(rrP(28, 10, 8, 50, 3), vg(10, 60, '#a87a48', '#5a3818'), 1.8);
    L('M8 22Q32 8 56 22', '#6a7080', 5);
    L('M8 22L32 30L56 22', '#efe4cf', 1.2);
    L('M32 30V4', '#c8a070', 2.6); S('M28 6L32 -2L36 6Z', '#c8d0dc', 1.2);
  });
  D.wand = () => {
    G(50, 13, 16, 'rgba(255,240,180,1)', 0.8);
    R(32, 32, Math.PI / 4, () => {
      S('M30 10H34L36 52Q32 56 28 52Z', vg(10, 56, '#c08a50', '#6a4020'), 1.8);
      S(rrP(27, 40, 10, 14, 3), vg(40, 54, '#7a4a24', '#4a2a10'), 1.6);
    });
    sparkle(50, 13, 10, '#fffbe0');
  };
  D.elder_wand = () => { // knobbly elder wand
    R(32, 32, Math.PI / 4, () => {
      S('M30 4H34L36 56Q32 60 28 56Z', vg(4, 60, '#e8dcc4', '#a8987a'), 1.8);
      for (let i = 0; i < 6; i++) E(32, 10 + i * 8, 4.6, 2.4, 0, '#c8b898', 1.4);
      S(rrP(27, 46, 10, 14, 3), '#8a7a5a', 1.6);
    });
    sparkle(52, 10, 8, '#ffffff');
  };
  D.disarm = () => { // Capitulatus: a wand spinning away
    L('M10 40A22 22 0 0 1 40 10', 'rgba(140,190,255,.9)', 3);
    L('M54 24A22 22 0 0 1 24 54', 'rgba(140,190,255,.9)', 3);
    R(32, 32, -0.4, () => { S('M30 12H34L35 50Q32 53 29 50Z', vg(12, 53, '#c08a50', '#6a4020'), 1.8); });
    sparkle(12, 12, 7, '#cfe6ff'); sparkle(52, 52, 6, '#cfe6ff');
  };
  D.duel = () => { // the Duelling Club: two wands whose spells clash in the middle
    G(32, 16, 18, 'rgba(255,230,170,1)', 0.9);
    L('M27 34Q12 20 32 16', '#ff5a4a', 5); L('M37 34Q52 20 32 16', '#7ab8ff', 5);
    L('M27 34Q15 21 32 16', '#ffd0c8', 1.6); L('M37 34Q49 21 32 16', '#e0f0ff', 1.6);
    R(12, 58, 0.6, () => { S('M9 30H15L16 60Q12 63 8 60Z', vg(30, 62, '#c08a50', '#6a4020'), 2); S(rrP(7, 48, 10, 13, 3), '#4a2a10', 1.6); });
    R(52, 58, -0.6, () => { S('M49 30H55L56 60Q52 63 48 60Z', vg(30, 62, '#6a4a34', '#24180c'), 2); S(rrP(47, 48, 10, 13, 3), '#2a1a0a', 1.6); });
    sparkle(32, 16, 13, '#fffbe0');
  };
  D.broom = () => R(32, 32, Math.PI / 4, () => {
    S(rrP(30, 2, 5, 40, 2), vg(2, 42, '#c89a60', '#7a5028'), 1.6);
    S('M24 40H40L48 62Q32 66 16 62Z', vg(40, 62, '#e8c880', '#a8803a'), 1.8);
    L('M26 44L22 60M32 44V62M38 44L42 60', 'rgba(110,80,30,.8)', 1.2);
    S(rrP(25, 38, 15, 5, 2), '#6a4020', 1.4);
  });
  D.pan = () => { // the house-elves' frying pan
    R(32, 32, -0.5, () => {
      S(rrP(44, 28, 20, 7, 3), vg(28, 35, '#5a3a20', '#2a1a0c'), 1.6);
      E(26, 32, 22, 20, 0, vg(12, 52, '#8a96a8', '#3a4250', '#1a1e26'), 2.2);
      E(26, 32, 16, 14, 0, '#2a2e38', 1.2);
      HL(18, 24, 6, 3, -0.6, 0.35);
    });
  };
  D.armor = () => { // Piertotum: a suit of armour's helmet
    S('M14 30Q14 6 32 6Q50 6 50 30V50Q50 58 32 60Q14 58 14 50Z', SILVER(), 2.2);
    S('M18 26H46V32H18Z', '#1a1e28', 1.4);
    L('M32 8V60', 'rgba(70,80,100,.7)', 1.6);
    for (let i = 0; i < 4; i++) O(24 + (i % 2) * 16, 40 + Math.floor(i / 2) * 8, 1.6, '#4a5468', 0);
    S('M28 6Q32 -2 40 2Q36 4 34 8Z', '#c8343a', 1.2);
    HL(22, 16, 3, 7, 0.2, 0.6);
  };

  /* ---------- spells and elements ---------- */
  D.flame = () => {
    G(32, 40, 30, 'rgba(255,140,40,1)', 0.7);
    S('M32 2C52 22 56 38 48 50Q40 62 32 60Q20 60 14 50Q8 38 20 22Q20 34 28 34Q22 18 32 2Z', vg(2, 60, '#ffd060', '#ff7a1a', '#c83a10'), 2);
    S('M33 24C44 38 44 48 38 54Q32 58 26 54Q20 46 26 38Q28 44 32 42Q30 34 33 24Z', vg(24, 58, '#fff6c0', '#ffc040'), 0);
  };
  D.lightning = () => {
    G(32, 32, 30, 'rgba(255,230,90,1)', 0.6);
    S('M38 2L12 36H28L22 62L52 24H36L44 2Z', vg(2, 62, '#fffbe0', '#ffe04a', '#e0a010'), 2.2);
  };
  D.stupor = () => {
    G(32, 32, 32, 'rgba(255,70,50,1)', 0.8);
    S('M38 2L12 36H28L22 62L52 24H36L44 2Z', vg(2, 62, '#fff0d8', '#ff5a3a', '#b01a10'), 2.2);
    HL(30, 22, 2, 7, 0.6, 0.6);
  };
  D.blast = () => {
    G(32, 32, 32, 'rgba(255,170,60,1)', 0.7);
    S(starP(32, 32, 30, 14, 12, 0.1), vg(2, 62, '#ffe080', '#ff8a2a', '#c83a10'), 2);
    S(starP(32, 32, 18, 9, 8, 0.3), '#fff3c0', 0);
  };
  D.fireworks = () => {
    G(32, 28, 30, 'rgba(255,150,80,1)', 0.5);
    const cols = ['#ff6a4a', '#ffd04a', '#6ac8ff', '#ff8ad8', '#8aff8a', '#ffd04a', '#ff6a4a', '#6ac8ff'];
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU, r0 = 7, r1 = i % 2 ? 22 : 28;
      L(`M${32 + Math.cos(a) * r0} ${28 + Math.sin(a) * r0}L${32 + Math.cos(a) * r1} ${28 + Math.sin(a) * r1}`, cols[i % 8], 3.4);
      O(32 + Math.cos(a) * (r1 + 2), 28 + Math.sin(a) * (r1 + 2), 2.2, cols[(i + 3) % 8], 0);
    }
    O(32, 28, 5, '#fffbe0', 1.4);
  };
  D.sparkler = () => {
    G(22, 22, 24, 'rgba(255,220,120,1)', 0.8);
    L('M24 24L56 58', '#7a8090', 3);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU, r = i % 2 ? 12 : 19;
      L(`M22 22L${22 + Math.cos(a) * r} ${22 + Math.sin(a) * r}`, i % 3 ? '#ffe08a' : '#ffffff', 2);
    }
    sparkle(22, 22, 8, '#ffffff');
  };
  D.ice = () => {
    G(32, 34, 30, 'rgba(150,210,255,1)', 0.5);
    S('M32 4L52 18L48 52L32 60L16 52L12 18Z', vg(4, 60, '#f4fbff', '#a8d8ff', '#4a8ad8'), 2.2);
    L('M32 4V60M12 18L32 30L52 18M32 30L16 52M32 30L48 52', 'rgba(255,255,255,.8)', 1.4);
    HL(22, 20, 3, 8, 0.4, 0.6);
  };
  D.snowflake = () => {
    G(32, 32, 30, 'rgba(170,220,255,1)', 0.5);
    for (let i = 0; i < 6; i++) R(32, 32, i * Math.PI / 3, () => {
      L('M32 32V5M32 13L25 7M32 13L39 7M32 22L26 17M32 22L38 17', '#2a4a8a', 6);
      L('M32 32V5M32 13L25 7M32 13L39 7M32 22L26 17M32 22L38 17', '#e8f6ff', 3);
    });
    O(32, 32, 4, '#ffffff', 1.4);
  };
  D.petrify = () => { // Petrificus / stone: a stone bust with cracks
    S('M18 30Q16 8 32 8Q48 8 46 30Q46 44 40 50H24Q18 44 18 30Z', vg(8, 50, '#c8c4bc', '#8a867c', '#5a5650'), 2);
    S('M10 60Q12 50 24 48H40Q52 50 54 60Z', vg(48, 60, '#a8a49a', '#6a665e'), 2);
    E(26, 28, 3.5, 2, 0, '#4a4640', 0); E(38, 28, 3.5, 2, 0, '#4a4640', 0);
    L('M32 30V38M27 42H37', '#4a4640', 2);
    L('M40 10L36 18L40 22L36 28M14 56L20 52', 'rgba(40,36,30,.8)', 1.4);
  };
  D.feather = () => {
    G(32, 32, 28, 'rgba(255,250,220,1)', 0.4);
    R(32, 32, -0.75, () => {
      S('M32 2Q48 22 34 58L30 58Q16 22 32 2Z', vg(2, 58, '#ffffff', '#f2ead6', '#c8b898'), 1.8);
      L('M32 6V62', '#a8885a', 1.8);
      for (let y = 14; y < 50; y += 6) L(`M32 ${y}L40 ${y - 5}M32 ${y}L24 ${y - 5}`, 'rgba(160,130,80,.6)', 1);
    });
    sparkle(52, 48, 5, '#ffffff'); sparkle(12, 14, 4, '#ffffff');
  };
  D.phoenix_feather = () => {
    G(32, 32, 30, 'rgba(255,150,60,1)', 0.6);
    R(32, 32, -0.75, () => {
      S('M32 2Q50 22 34 58L30 58Q14 22 32 2Z', vg(2, 58, '#ffe070', '#ff8a2a', '#c8281a'), 1.8);
      S('M32 8Q40 18 33 30L31 30Q24 18 32 8Z', '#ffe8a0', 0);
      L('M32 6V62', '#7a2a10', 1.8);
      for (let y = 20; y < 52; y += 6) L(`M32 ${y}L40 ${y - 5}M32 ${y}L24 ${y - 5}`, 'rgba(120,30,10,.55)', 1);
    });
  };
  D.unicorn_hair = () => {
    G(32, 32, 30, 'rgba(230,240,255,1)', 0.7);
    for (let i = 0; i < 4; i++) {
      const o = i * 4 - 6;
      L(`M${14 + o} 58Q${4 + o} 40 ${22 + o} 30Q${40 + o} 20 ${30 + o} 6`, '#6a7aa0', 4.5);
      L(`M${14 + o} 58Q${4 + o} 40 ${22 + o} 30Q${40 + o} 20 ${30 + o} 6`, i % 2 ? '#ffffff' : '#dce6f8', 2.6);
    }
    S(rrP(12, 34, 22, 6, 3), GOLD(), 1.4);
    sparkle(48, 14, 8, '#ffffff'); sparkle(50, 44, 5, '#ffffff');
  };
  D.dragon_heartstring = () => {
    G(32, 34, 30, 'rgba(255,110,60,1)', 0.6);
    S('M32 58Q6 40 8 24Q10 10 22 10Q30 10 32 20Q34 10 42 10Q54 10 56 24Q58 40 32 58Z', vg(8, 58, '#ff8a6a', '#c8281a', '#7a1010'), 2.2);
    L('M6 46Q20 30 32 36Q46 42 58 20', '#5a1a0a', 5); L('M6 46Q20 30 32 36Q46 42 58 20', '#ffc04a', 2.6);
    HL(20, 20, 5, 3, -0.6, 0.5);
  };
  D.swirl = () => { // Confundo
    G(32, 32, 30, 'rgba(200,140,255,1)', 0.5);
    L('M32 32Q38 30 36 25Q32 20 26 26Q20 34 30 40Q42 46 46 32Q48 16 32 12Q14 10 12 30Q12 50 32 54Q48 56 56 44', '#3a1a6a', 8);
    L('M32 32Q38 30 36 25Q32 20 26 26Q20 34 30 40Q42 46 46 32Q48 16 32 12Q14 10 12 30Q12 50 32 54Q48 56 56 44', vg(8, 56, '#f0d8ff', '#b07ae8'), 4.5);
  };
  D.target = () => {
    O(30, 34, 26, '#f2ead6', 2); O(30, 34, 19, '#c8343a', 1.4); O(30, 34, 12, '#f2ead6', 1.4); O(30, 34, 5.5, '#c8343a', 1.2);
    L('M30 34L56 8', '#7a5028', 3); S('M50 6L58 2L62 10L56 12Z', '#e8c46a', 1.2);
  };
  D.eye = () => {
    S('M4 32Q32 6 60 32Q32 58 4 32Z', '#f8f4ec', 2.2);
    O(32, 32, 11, rg(32, 32, 12, '#a8d8ff', '#3a7ad0', '#1a3a7a'), 1.6); O(32, 32, 4.5, '#0a0a14', 0);
    HL(28, 28, 2.6, 2, 0, 0.9);
  };
  D.moody_eye = () => { // Mad-Eye Moody's magical eye
    G(32, 32, 30, 'rgba(120,200,255,1)', 0.6);
    O(32, 32, 26, vg(6, 58, '#e8eef6', '#8a96a8', '#4a5468'), 2.2);
    O(32, 32, 19, '#ffffff', 1.4);
    O(36, 30, 11, rg(36, 30, 12, '#d0f0ff', '#2a8aff', '#0a2a8a'), 1.4); O(36, 30, 4.5, '#06060c', 0);
    HL(32, 26, 2.6, 2, 0, 0.9);
  };
  D.crystal_ball = () => {
    G(32, 28, 26, 'rgba(200,150,255,1)', 0.6);
    S('M18 58L22 46H42L46 58Z', vg(46, 58, '#e8c46a', '#8a5e14'), 1.8);
    O(32, 28, 21, rg(32, 28, 24, '#ffffff', '#c8a0ff', '#5a2a9a'), 2);
    L('M22 30Q32 22 42 30', 'rgba(255,255,255,.6)', 1.6);
    HL(24, 20, 5, 3, -0.6, 0.8);
  };
  D.masks = () => { // Tonks the Metamorphmagus: two masks
    R(24, 30, -0.25, () => { S('M8 14Q24 8 40 14Q42 36 24 46Q6 36 8 14Z', vg(8, 46, '#ffd0e8', '#e070a8'), 2); E(18, 24, 3.5, 2.5, 0, INK, 0); E(30, 24, 3.5, 2.5, 0, INK, 0); L('M16 34Q24 40 32 34', INK, 2.2); });
    R(40, 34, 0.25, () => { S('M24 20Q40 14 56 20Q58 42 40 52Q22 42 24 20Z', vg(14, 52, '#e0d8f8', '#8a7ac8'), 2); E(34, 30, 3.5, 2.5, 0, INK, 0); E(46, 30, 3.5, 2.5, 0, INK, 0); L('M32 44Q40 38 48 44', INK, 2.2); });
  };

  /* ---------- relics, potions, objects ---------- */
  D.potion = () => vial('#3ac060', 'rgba(90,255,140,.9)', () => { O(26, 46, 2, 'rgba(255,255,255,.7)', 0); O(36, 50, 1.5, 'rgba(255,255,255,.7)', 0); });
  D.felix = () => vial(vg(36, 58, '#ffe878', '#e0a010'), 'rgba(255,220,80,1)', () => sparkle(46, 14, 6, '#fffbe0'));
  D.potion_red = () => vial(vg(36, 58, '#ff6a4a', '#a81a10'), 'rgba(255,90,60,.9)');
  D.potion_pink = () => vial(vg(36, 58, '#ff9ad0', '#c03a80'), 'rgba(255,140,200,.9)');
  D.healing = () => vial(vg(36, 58, '#ff9ad0', '#c03a80'), 'rgba(255,140,200,.8)', () => { S('M28 38H36V42H40V50H36V54H28V50H24V42H28Z', '#ffffff', 1.4); });
  D.cauldron = () => {
    G(32, 20, 22, 'rgba(90,255,140,1)', 0.6);
    O(24, 14, 4, 'rgba(140,255,170,.9)', 1.2); O(36, 8, 3, 'rgba(140,255,170,.9)', 1.2);
    L('M14 58L18 52M50 58L46 52', INK, 3);
    S('M8 26H56Q58 54 32 56Q6 54 8 26Z', vg(26, 56, '#5a5a6a', '#26262e', '#0c0c12'), 2.2);
    E(32, 26, 24, 5, 0, vg(21, 31, '#8affb0', '#2a9a4a'), 2);
    HL(16, 36, 2.5, 7, 0.2, 0.3);
  };
  D.hourglass = () => {
    S(rrP(12, 4, 40, 7, 2), vg(4, 11, '#c89a60', '#6a4020'), 1.8); S(rrP(12, 53, 40, 7, 2), vg(53, 60, '#c89a60', '#6a4020'), 1.8);
    const glass = 'M17 11H47Q47 26 35 32Q47 38 47 53H17Q17 38 29 32Q17 26 17 11Z';
    S(glass, 'rgba(210,230,255,.35)', 0);
    S('M21 15H43Q40 24 32 29Q24 24 21 15Z', '#f0c850', 0); S('M20 50H44Q42 42 32 39Q22 42 20 50Z', '#f0c850', 0);
    L('M32 29V40', '#f0c850', 1.6);
    S(glass, null, 2, '#e8eef8'); S(glass, null, 0.8, INK);
  };
  D.timeturner = () => {
    G(32, 34, 30, 'rgba(255,220,120,1)', 0.6);
    L('M32 4V10', '#e8c46a', 2.4); O(32, 4, 3, null, 2, '#e8c46a');
    E(32, 36, 24, 24, 0, null, 7, INK); E(32, 36, 24, 24, 0, null, 4.5, '#e8c46a');
    E(32, 36, 9, 24, 0, null, 6, INK); E(32, 36, 9, 24, 0, null, 3.5, '#f8dc8a');
    const glass = 'M25 22H39Q39 30 33 36Q39 42 39 50H25Q25 42 31 36Q25 30 25 22Z';
    S(glass, 'rgba(220,235,255,.7)', 1.4);
    S('M27 46H37Q36 42 32 40Q28 42 27 46Z', '#f0c850', 0); S('M27 25H37Q35 31 32 33Q29 31 27 25Z', '#f0c850', 0);
  };
  D.sorting_hat = () => {
    S('M4 52Q32 40 60 52Q60 60 32 60Q4 60 4 52Z', vg(44, 60, '#8a6a3a', '#4a3418'), 2);
    S('M14 50Q24 32 28 8Q34 6 42 16Q38 20 40 26Q44 30 42 36Q48 44 52 50Q32 44 14 50Z', vg(6, 50, '#a8844a', '#6a4c22', '#4a3418'), 2);
    L('M22 40Q32 46 40 39', '#2a1a08', 2.4);
    L('M24 30Q28 28 31 31M35 29Q38 27 41 30', '#2a1a08', 2);
    S('M30 14L36 18L33 22L28 19Z', '#8a7a5a', 1.2);
    L('M42 16Q48 18 50 24', '#4a3418', 2.6);
  };
  D.gradcap = () => {
    S('M12 32V42Q32 52 52 42V32Z', vg(32, 50, '#3a3a4a', '#14141c'), 2);
    S('M2 24L32 12L62 24L32 36Z', vg(12, 36, '#4a4a5a', '#1a1a22'), 2);
    L('M32 24L52 30V46', '#e8c46a', 2.4); S('M49 44H55L56 54H48Z', '#e8c46a', 1.4);
  };
  D.butterbeer = () => {
    S('M14 18H42V58H14Z', vg(18, 58, '#e8a040', '#b86a18'), 2);
    L('M42 26Q56 28 54 40Q52 48 42 48', '#8a5a2a', 6); L('M42 26Q56 28 54 40Q52 48 42 48', '#c8a070', 3);
    S(blobP(28, 16, 15, 2, 6, 0, 0.5), '#fff8e8', 1.8); O(18, 14, 5, '#fff8e8', 1.6); O(36, 12, 5.5, '#fff8e8', 1.6);
    L('M14 28H42M14 48H42', 'rgba(90,50,10,.55)', 2); HL(19, 38, 2, 7, 0, 0.4);
  };
  D.chocolate = () => {
    R(32, 32, -0.35, () => {
      S(rrP(10, 10, 44, 44, 4), vg(10, 54, '#8a5a3a', '#4a2a14'), 2);
      for (let i = 1; i < 3; i++) L(`M${10 + i * 14.7} 12V30M12 ${10 + i * 14.7}H52`, '#3a1e0c', 1.6);
      S('M10 30H54V54H10Z', vg(30, 54, '#7a3a9a', '#4a1a6a'), 2);
      L('M10 36H54', '#e8c46a', 2);
    });
  };
  D.chocofrog = () => {
    S('M10 6H50L56 12V58H10Z', vg(6, 58, '#7a3a9a', '#3a1a5a'), 2);
    L('M10 14H56', '#e8c46a', 2);
    E(32, 40, 18, 12, 0, vg(28, 52, '#a8683a', '#5a3014'), 2);
    O(23, 28, 6, '#8a5028', 1.6); O(41, 28, 6, '#8a5028', 1.6);
    O(23, 27, 2.6, '#fff', 0); O(41, 27, 2.6, '#fff', 0); O(23, 27, 1.2, INK, 0); O(41, 27, 1.2, INK, 0);
    L('M24 42Q32 48 40 42', '#3a1e0c', 1.8);
    E(14, 50, 6, 3, 0, '#7a4420', 1.4); E(50, 50, 6, 3, 0, '#7a4420', 1.4);
  };
  D.sweets = () => { // a wrapped Honeydukes sweet
    S('M18 32L4 20V44Z', vg(20, 44, '#ff9ad0', '#c03a80'), 1.8); S('M46 32L60 20V44Z', vg(20, 44, '#ff9ad0', '#c03a80'), 1.8);
    E(32, 32, 16, 13, 0, vg(19, 45, '#ffd0ec', '#e05aa0', '#a01a60'), 2);
    L('M22 24Q32 36 42 24M22 40Q32 28 42 40', 'rgba(255,255,255,.8)', 2);
    HL(26, 26, 4, 2, -0.5, 0.7);
  };
  D.pineapple = () => {
    S('M32 22Q26 10 20 6Q30 8 32 16Q34 8 44 6Q38 10 32 22Z', '#3a9a4a', 1.6);
    E(32, 40, 16, 20, 0, vg(20, 60, '#ffd860', '#d89020', '#8a5810'), 2);
    for (let i = -2; i <= 2; i++) { L(`M${22 + i * 7} 24L${42 + i * 7} 56`, 'rgba(110,70,10,.55)', 1.2); L(`M${42 + i * 7} 24L${22 + i * 7} 56`, 'rgba(110,70,10,.55)', 1.2); }
    S(ellP(32, 40, 16, 20), null, 2);
  };
  D.mushroom = () => {
    S('M26 34H38L40 58H24Z', vg(34, 58, '#fff6e8', '#d8ccb4'), 2);
    S('M4 36Q6 8 32 8Q58 8 60 36Q32 30 4 36Z', vg(8, 36, '#ff6a5a', '#c01a1a'), 2);
    O(20, 22, 4, '#ffffff', 1); O(36, 16, 3.5, '#ffffff', 1); O(46, 26, 3, '#ffffff', 1); O(28, 28, 2.5, '#ffffff', 1);
  };
  D.bezoar = () => {
    S(blobP(32, 34, 22, 3, 5, 0.6, 0.85), vg(14, 56, '#a88a6a', '#6a5038', '#3a2a1a'), 2.2);
    L('M20 30Q26 26 30 32M34 42Q40 38 44 42M24 44L28 46', 'rgba(40,26,14,.7)', 1.6);
    HL(24, 24, 5, 2.5, -0.5, 0.4);
  };
  D.gem = () => { // Slytherin emerald
    G(32, 32, 28, 'rgba(90,255,150,1)', 0.5);
    S('M14 8H50L60 24L32 58L4 24Z', vg(8, 58, '#a8ffcc', '#2ac06a', '#0a5a2a'), 2.2);
    L('M4 24H60M14 8L22 24L32 58L42 24L50 8M22 24L32 8L42 24', 'rgba(220,255,235,.7)', 1.2);
  };
  D.scales = () => {
    L('M32 8V54', '#c89a3a', 3.5); S(rrP(20, 52, 24, 6, 2), GOLD(), 1.8);
    L('M8 16H56', '#c89a3a', 3.5); O(32, 8, 3.5, '#e8c46a', 1.4);
    L('M12 16L6 34M12 16L18 34M52 16L46 34M52 16L58 34', '#8a6a2a', 1.4);
    S('M4 34H20Q18 42 12 42Q6 42 4 34Z', GOLD(), 1.8); S('M44 34H60Q58 42 52 42Q46 42 44 34Z', GOLD(), 1.8);
  };
  D.locket = () => { // Slytherin's locket
    L('M18 6Q32 18 46 6', '#c89a3a', 2.4);
    O(32, 14, 3, null, 2, '#e8c46a');
    E(32, 38, 18, 21, 0, GOLD(), 2.2);
    E(32, 38, 13, 16, 0, null, 1.4, 'rgba(120,80,10,.8)');
    L('M38 28Q28 26 28 33Q28 38 33 39Q38 41 37 46Q34 50 26 48', '#1d7a45', 3.4);
    O(26, 30, 1.6, '#2ac06a', 0);
  };
  D.crown = () => {
    S('M6 50L10 18L22 34L32 10L42 34L54 18L58 50Z', GOLD(), 2.2);
    S(rrP(6, 48, 52, 9, 2), vg(48, 57, '#f0c850', '#a8761c'), 1.8);
    O(32, 40, 3.5, '#d01a30', 1.2); O(18, 42, 2.5, '#2a6ad0', 1); O(46, 42, 2.5, '#2a6ad0', 1);
    O(10, 17, 3, '#fff4c0', 1.2); O(32, 9, 3, '#fff4c0', 1.2); O(54, 17, 3, '#fff4c0', 1.2);
  };
  D.diadem = () => { // Ravenclaw's lost diadem: silver with a blue stone and eagle wings
    G(32, 30, 26, 'rgba(140,190,255,1)', 0.5);
    S('M4 44Q32 30 60 44L56 50Q32 38 8 50Z', SILVER(), 1.8);
    S('M32 40Q20 30 10 32Q18 22 32 26Q46 22 54 32Q44 30 32 40Z', SILVER(), 1.8);
    S('M32 8L40 22L32 34L24 22Z', vg(8, 34, '#cfe6ff', '#2a6ad0', '#14306a'), 1.8);
    HL(29, 18, 2, 4, 0.3, 0.8);
  };
  D.trophy = () => { // the House Cup / Hufflepuff's cup
    L('M16 16Q4 16 6 28Q8 36 18 36M48 16Q60 16 58 28Q56 36 46 36', '#a8761c', 4.5);
    S('M14 8H50Q50 36 32 42Q14 36 14 8Z', GOLD(), 2.2);
    S('M28 42H36V50H28Z', '#c8961e', 1.6); S(rrP(16, 50, 32, 8, 2), vg(50, 58, '#f0c850', '#8a5e14'), 1.8);
    HL(21, 18, 2.5, 7, 0, 0.6);
  };
  D.map = () => { // the Marauder's Map
    S('M4 12L22 6L42 12L60 6V52L42 58L22 52L4 58Z', vg(6, 58, '#f6ead0', '#e0cc9a', '#b89a5a'), 2);
    L('M22 6V52M42 12V58', 'rgba(120,90,40,.55)', 1.4);
    for (let i = 0; i < 4; i++) { E(12 + i * 11, 44 - i * 8, 2.2, 3.4, 0.6, '#4a2a10', 0); E(17 + i * 11, 47 - i * 8, 2.2, 3.4, 0.6, '#4a2a10', 0); }
    L('M8 18H18M26 18H38', 'rgba(90,60,20,.6)', 1.2);
  };
  D.scroll = () => {
    S('M14 10H50V50H14Z', vg(10, 50, '#f6ead0', '#d8c08a'), 2);
    S(rrP(8, 4, 48, 10, 5), vg(4, 14, '#e8d4a0', '#a8884a'), 1.8);
    S(rrP(8, 48, 48, 10, 5), vg(48, 58, '#e8d4a0', '#a8884a'), 1.8);
    L('M20 22H44M20 29H44M20 36H38', 'rgba(90,60,20,.7)', 1.6);
    O(44, 42, 3.5, '#c8343a', 1);
  };
  D.book_blue = () => book(12, 6, 40, 52, vg(6, 58, '#5a8ae0', '#2a4fa8', '#14306a'), '#c9a25e');
  D.book_red = () => { book(12, 6, 40, 52, vg(6, 58, '#d05a4a', '#8a1a1a', '#4a0a0a'), '#c9a25e'); };
  D.books = () => {
    S(rrP(6, 44, 52, 12, 2), vg(44, 56, '#5aa070', '#1d5a35'), 1.8); L('M10 50H54', '#e8c46a', 1.6);
    S(rrP(10, 30, 46, 14, 2), vg(30, 44, '#d05a4a', '#7a1a1a'), 1.8); L('M14 37H52', '#e8c46a', 1.6);
    R(30, 22, -0.18, () => { S(rrP(8, 14, 44, 14, 2), vg(14, 28, '#5a8ae0', '#1d3f8a'), 1.8); L('M12 21H48', '#e8c46a', 1.6); });
  };
  D.portrait = () => { // the Fat Lady in her gilded frame
    S(rrP(6, 4, 52, 56, 4), GOLD(), 2.2);
    S('M14 12H50V52H14Z', vg(12, 52, '#3a5a3a', '#1a2a1a'), 1.6);
    S('M18 52Q20 36 32 36Q44 36 46 52Z', vg(36, 52, '#ff9ad0', '#c03a80'), 1.4);
    O(32, 27, 7, '#f6d8c0', 1.4); S('M24 24Q26 14 32 15Q40 14 40 24Q36 20 32 20Q28 20 24 24Z', '#8a4a20', 1.2);
  };
  D.letter = () => { // owl post: an envelope with a wax seal
    S('M4 16H60V52H4Z', vg(16, 52, '#fffaf0', '#e8dcc0'), 2);
    L('M4 16L32 38L60 16', 'rgba(120,90,40,.7)', 2); L('M4 52L24 32M60 52L40 32', 'rgba(120,90,40,.45)', 1.4);
    O(32, 37, 6.5, vg(30, 44, '#e05a4a', '#8a1a12'), 1.6);
  };
  D.horn = () => {
    S('M6 30Q20 26 34 14L46 6L52 30L44 32Q30 34 22 42L8 40Z', vg(6, 42, '#ffe08a', '#d8a030', '#8a5e14'), 2);
    E(50, 18, 5, 13, 0.2, vg(6, 30, '#fff4c0', '#c8961e'), 2);
    E(50, 18, 2.6, 9, 0.2, '#5a3a10', 0);
    L('M14 44Q22 56 34 48', '#c8343a', 2.4);
  };
  D.candle = () => {
    G(32, 12, 20, 'rgba(255,200,90,1)', 0.8);
    S('M32 2Q40 12 32 20Q24 12 32 2Z', vg(2, 20, '#fff6c0', '#ff9a2a'), 1.4);
    S(rrP(24, 20, 16, 34, 3), vg(20, 54, '#fffaf0', '#e8dcc0'), 1.8);
    S('M40 26Q44 30 41 34', null, 1.6, '#fffaf0');
    S('M14 54H50Q50 60 32 60Q14 60 14 54Z', GOLD(), 1.8);
  };
  D.telescope = () => {
    L('M22 60L32 42L42 60M32 42V60', '#6a4020', 3);
    R(32, 32, -0.5, () => {
      S(rrP(6, 26, 34, 12, 3), vg(26, 38, '#e8c46a', '#8a5e14'), 1.8);
      S(rrP(38, 23, 20, 18, 3), vg(23, 41, '#5a6a9a', '#2a3458'), 1.8);
      S(rrP(2, 28, 6, 8, 2), '#c8d0dc', 1.4);
    });
    sparkle(52, 8, 5, '#fffbe0');
  };
  D.pumpkin = () => {
    S('M32 14Q30 6 36 4', null, 3.5, '#3a7a2a');
    S(blobP(32, 36, 24, 2.2, 5, 0, 0.82), vg(14, 58, '#ffb04a', '#e8701a', '#9a3a08'), 2.2);
    L('M32 18Q22 36 32 56M32 18Q42 36 32 56M32 18Q12 30 14 52M32 18Q52 30 50 52', 'rgba(120,40,0,.55)', 1.4);
    HL(22, 28, 3, 6, 0.3, 0.4);
  };
  D.bed = () => {
    S(rrP(4, 18, 8, 40, 2), vg(18, 58, '#a87a48', '#5a3818'), 1.8);
    S(rrP(52, 30, 8, 28, 2), vg(30, 58, '#a87a48', '#5a3818'), 1.8);
    S(rrP(8, 34, 48, 14, 3), vg(34, 48, '#c8343a', '#7a1a1a'), 1.8);
    S(rrP(12, 26, 16, 10, 4), '#fffaf0', 1.6);
    L('M30 36H54', 'rgba(255,220,140,.7)', 2);
  };
  D.feast = () => { // the Great Hall: a gold plate with fork and knife
    L('M8 8V22Q8 28 12 28V58M4 8V22M12 8V22', '#c8d0dc', 3);
    O(32, 34, 17, vg(16, 52, '#fff4c0', '#e8c46a', '#a8761c'), 2); O(32, 34, 11, '#fffaf0', 1.4);
    S('M54 6Q60 18 56 30H54V58H52V6Z', '#c8d0dc', 1.6);
  };
  D.yarn = () => { // Molly Weasley's knitting: a ball of wool with needles
    L('M34 6L58 50M50 4L40 54', '#8a6a3a', 3.4); O(34, 6, 2.6, '#e8c46a', 1); O(50, 4, 2.6, '#e8c46a', 1);
    O(28, 36, 22, vg(14, 58, '#e06a8a', '#a8284a', '#5a1028'), 2.2);
    c.save(); c.clip(circleP(28, 36, 22));
    for (let i = -3; i <= 3; i++) L(`M${4 + i * 7} 14Q${28 + i * 5} 34 ${12 + i * 7} 62`, 'rgba(255,200,215,.55)', 1.6);
    for (let i = -2; i <= 2; i++) L(`M4 ${30 + i * 8}Q28 ${22 + i * 8} 52 ${38 + i * 8}`, 'rgba(90,10,30,.5)', 1.4);
    c.restore();
    S(circleP(28, 36, 22), null, 2.2);
    L('M14 54Q6 60 2 54', '#a8284a', 2.6);
  };
  D.sock = () => { // the house-elves' freedom sock
    S('M20 4H40V36Q40 42 46 46Q56 52 52 58Q48 62 38 58L22 50Q16 46 18 38Z', vg(4, 60, '#e8e0d0', '#b8a888'), 2);
    L('M20 12H40M20 20H40', '#c8343a', 3.5);
    S('M38 58L48 60Q56 58 52 50Z', '#8a7a5a', 1.4);
  };
  D.tree = () => {
    S('M28 60L30 38H34L36 60Z', vg(38, 60, '#8a5a2a', '#4a2a10'), 1.8);
    S(blobP(32, 26, 22, 3, 7, 0.5, 0.9), vg(4, 48, '#8ad070', '#3a8a3a', '#1d5a25'), 2);
    HL(24, 18, 6, 3, -0.5, 0.3);
  };
  D.willow = () => { // the Whomping Willow
    L('M32 60Q30 42 34 30Q38 20 52 12M33 34Q24 24 10 22M34 30Q36 16 30 6M48 16Q56 18 58 26M14 22Q8 28 10 36', '#4a2a10', 7);
    L('M32 60Q30 42 34 30Q38 20 52 12M33 34Q24 24 10 22M34 30Q36 16 30 6M48 16Q56 18 58 26M14 22Q8 28 10 36', vg(6, 60, '#a8784a', '#6a4020'), 4);
    for (const [x, y] of [[52, 12], [10, 22], [30, 6], [58, 26], [10, 36]]) O(x, y, 4, '#4a8a3a', 1.2);
    S('M18 60H46Q40 54 32 54Q24 54 18 60Z', '#5a3a1a', 1.4);
  };
  D.herb = () => {
    L('M32 60Q30 40 34 8', '#2a6a2a', 3.4);
    const leaf = (x, y, a, len, w) => R(x, y, a, () => S(`M${x} ${y}Q${x + len / 2} ${y - w} ${x + len} ${y}Q${x + len / 2} ${y + w} ${x} ${y}Z`, vg(y - w, y + w, '#b8f08a', '#3a9a3a', '#1d5a25'), 1.6));
    for (let i = 0; i < 3; i++) { const y = 48 - i * 13; leaf(32, y, -0.55, 24 - i * 3, 7); leaf(32, y - 3, Math.PI + 0.55, 22 - i * 3, 7); }
    leaf(34, 10, -Math.PI / 2, 10, 4.5);
  };
  D.sprout = () => {
    S('M10 52Q32 44 54 52L50 60H14Z', vg(44, 60, '#8a5a2a', '#4a2a10'), 1.8);
    L('M32 50Q30 34 32 24', '#2a6a2a', 3.4);
    S('M32 28Q18 30 10 16Q26 12 32 28Z', vg(12, 30, '#b8f08a', '#3a9a3a'), 1.8);
    S('M32 24Q42 8 56 10Q52 26 32 24Z', vg(8, 26, '#b8f08a', '#3a9a3a'), 1.8);
  };
  D.mandrake = () => { // a mandrake root-baby pulled from the pot
    S('M32 22Q20 4 14 8Q22 14 30 22Z', vg(4, 22, '#9ae07a', '#3a8a3a'), 1.4); S('M32 22Q44 4 52 8Q42 14 34 22Z', vg(4, 22, '#9ae07a', '#3a8a3a'), 1.4);
    S('M32 22Q30 6 34 2Q38 10 33 22Z', vg(2, 22, '#9ae07a', '#3a8a3a'), 1.4);
    S('M20 36Q20 22 32 22Q44 22 44 36Q46 50 38 54L40 62H34L32 56L30 62H24L26 54Q18 50 20 36Z', vg(22, 62, '#e8c8a0', '#a8784a'), 2);
    E(27, 34, 2, 2.4, 0, INK, 0); E(37, 34, 2, 2.4, 0, INK, 0);
    E(32, 43, 4, 5, 0, '#5a2a14', 1.2);
    L('M20 38L12 34M44 38L52 34', '#a8784a', 3.4);
  };
  D.wheat = () => {
    L('M32 60V14M32 60Q24 40 18 28M32 60Q40 40 46 28', '#a8803a', 2.4);
    for (const [x, y, a] of [[32, 14, 0], [18, 26, -0.45], [46, 26, 0.45]]) R(x, y, a, () => {
      for (let i = 0; i < 4; i++) { E(x - 4, y - 4 + i * 6, 3.4, 5, -0.4, vg(0, 64, '#ffe08a', '#c8961e'), 1.2); E(x + 4, y - 4 + i * 6, 3.4, 5, 0.4, vg(0, 64, '#ffe08a', '#c8961e'), 1.2); }
      E(x, y - 8, 3, 5, 0, '#ffe08a', 1.2);
    });
  };
  D.snare = () => { // Devil's Snare tendrils
    for (const [d, w] of [['M6 60Q4 34 22 30Q36 28 30 14Q26 6 34 4', 7], ['M30 60Q34 44 46 40Q58 36 54 22Q52 14 58 10', 6], ['M18 60Q24 50 18 42Q12 36 14 26', 5]]) {
      L(d, '#0e2a12', w + 3); L(d, vg(4, 60, '#7ad05a', '#2a6a2a'), w);
    }
    O(22, 30, 2.4, '#b8ff9a', 0); O(46, 40, 2.4, '#b8ff9a', 0);
  };

  /* ---------- people, creatures, enemies ---------- */
  D.lion = () => {
    S(blobP(32, 33, 25, 3.2, 12), rg(32, 33, 28, '#f0a040', '#c86a20', '#7a3a10'), 2);
    O(20, 17, 6, '#d89a3a', 1.6); O(44, 17, 6, '#d89a3a', 1.6);
    S('M18 30Q18 15 32 15Q46 15 46 30Q46 46 32 52Q18 46 18 30Z', vg(15, 52, '#ffe08a', '#d8a040'), 1.8);
    E(32, 43, 9, 7, 0, '#fff0c0', 1.2);
    S('M27 36H37L32 41Z', '#5a2a10', 1);
    E(25.5, 29, 2.6, 2, 0, INK, 0); E(38.5, 29, 2.6, 2, 0, INK, 0);
    L('M21 25L29 26M43 25L35 26', '#8a5010', 1.6); L('M32 41V45M27 46Q32 49 37 46', INK, 1.4);
  };
  function birdHead(face, dark, beak, eye) {
    S('M10 60Q6 38 16 26Q26 12 40 12Q52 12 56 20L62 30Q56 32 50 30Q44 34 40 38Q34 46 36 60Z', vg(12, 60, face, dark), 2);
    S('M48 16Q62 16 62 30Q58 26 50 28Z', vg(16, 30, '#ffe08a', beak), 1.8);
    O(42, 22, 4, eye, 1.4); O(43, 22, 1.8, INK, 0);
    L('M18 34Q24 40 22 50M26 30Q32 36 30 46', 'rgba(0,0,0,.3)', 1.6);
    L('M32 18Q38 14 46 15', 'rgba(255,255,255,.5)', 1.6);
  }
  D.eagle = () => birdHead('#e0b060', '#7a4a1a', '#c8961e', '#ffffff');
  D.hippogriff = () => birdHead('#e8ecf2', '#7a8090', '#d89a3a', '#ff9a2a');
  D.badger = () => {
    O(14, 20, 6, '#2a2a2a', 1.6); O(50, 20, 6, '#2a2a2a', 1.6);
    S('M8 34Q8 14 32 12Q56 14 56 34Q54 50 32 58Q10 50 8 34Z', vg(12, 58, '#f2eee4', '#c8c0b0'), 2);
    S('M20 16Q24 30 28 48L30 50Q28 30 28 14Z', '#22222a', 0); S('M44 16Q40 30 36 48L34 50Q36 30 36 14Z', '#22222a', 0);
    S('M8 34Q8 20 16 16Q16 30 22 50Q10 46 8 34Z M56 34Q56 20 48 16Q48 30 42 50Q54 46 56 34Z', '#3a3a42', 0);
    S('M8 34Q8 14 32 12Q56 14 56 34Q54 50 32 58Q10 50 8 34Z', null, 2);
    O(25, 32, 1.8, '#ffffff', 0); O(39, 32, 1.8, '#ffffff', 0);
    E(32, 52, 4.4, 3.2, 0, '#14141a', 1);
  };
  D.snake = () => {
    const body = 'M10 56Q8 44 24 44Q42 44 44 34Q46 24 30 24Q18 24 18 16';
    L(body, INK, 13); L(body, vg(14, 58, '#5ae08a', '#1d7a45', '#0a4a24'), 9.5);
    L(body, 'rgba(220,255,230,.45)', 2.6);
    E(24, 12, 11, 7.5, -0.2, vg(4, 20, '#5ae08a', '#1d7a45'), 2);
    O(25, 9, 2, '#ffe04a', 0.8); O(31, 9.5, 2, '#ffe04a', 0.8);
    L('M34 14L42 16M42 16L46 13M42 16L46 19', '#e02a2a', 1.6);
  };
  D.stag = () => {
    G(32, 34, 32, 'rgba(200,235,255,1)', 0.8);
    const ant = 'M27 22Q20 12 12 8M20 15Q14 17 8 16M17 11Q16 4 20 2M37 22Q44 12 52 8M44 15Q50 17 56 16M47 11Q48 4 44 2';
    L(ant, '#3a5a9a', 6); L(ant, '#e8f4ff', 3.4);
    E(20, 30, 7, 3.5, -0.5, PATRONUS(), 1.6); E(44, 30, 7, 3.5, 0.5, PATRONUS(), 1.6);
    S('M23 26Q32 20 41 26L38 48Q35 58 32 58Q29 58 26 48Z', PATRONUS(), 2);
    E(27, 34, 2, 2.6, 0, '#2a4a8a', 0); E(37, 34, 2, 2.6, 0, '#2a4a8a', 0);
    E(32, 54, 3.4, 2.4, 0, '#5a7ab8', 0);
  };
  D.hare = () => {
    G(32, 34, 30, 'rgba(200,235,255,1)', 0.8);
    E(22, 12, 4, 11, -0.4, PATRONUS(), 1.6); E(30, 12, 4, 11, -0.05, PATRONUS(), 1.6);
    S('M8 46Q8 34 20 32Q26 20 32 26Q36 32 46 34Q58 36 58 48Q58 56 48 56H20Q8 56 8 46Z', PATRONUS(), 2);
    O(25, 26, 8, PATRONUS(), 1.8); O(23, 25, 1.8, '#2a4a8a', 0);
    O(58, 46, 4, '#ffffff', 1.4);
  };
  D.cat = () => { // McGonagall's tabby with spectacle markings
    L('M46 54Q60 52 56 38', '#6a645a', 5);
    S('M16 60Q12 40 22 34L42 34Q52 40 48 60Z', vg(34, 60, '#b0aa9c', '#6a645a'), 2);
    S('M20 20L20 6L30 14Z M44 20L44 6L34 14Z', '#9a9488', 1.6);
    O(32, 24, 13, vg(11, 37, '#c8c2b4', '#8a8478'), 2);
    L('M26 14L28 18M32 12V17M38 14L36 18', '#5a544a', 1.6);
    O(26.5, 24, 4.5, null, 1.4); O(37.5, 24, 4.5, null, 1.4); L('M31 24H33', INK, 1.4);
    E(26.5, 24, 1.6, 2.4, 0, '#3a9a3a', 0); E(37.5, 24, 1.6, 2.4, 0, '#3a9a3a', 0);
    S('M30 29H34L32 31Z', '#c87a7a', 0.8);
  };
  D.owl = () => { // Hedwig
    S('M32 4Q52 6 54 30Q54 56 32 60Q10 56 10 30Q12 6 32 4Z', vg(4, 60, '#ffffff', '#e8ecf4', '#a8b0c0'), 2);
    O(23, 24, 8, '#ffffff', 1.2); O(41, 24, 8, '#ffffff', 1.2);
    O(23, 24, 5, '#f8d040', 1.2); O(41, 24, 5, '#f8d040', 1.2); O(23, 24, 2.4, INK, 0); O(41, 24, 2.4, INK, 0);
    S('M29 30H35L32 37Z', '#3a3a3a', 1);
    for (const [x, y] of [[20, 42], [28, 46], [36, 42], [44, 46], [24, 52], [40, 52], [32, 54]]) L(`M${x - 2} ${y}L${x} ${y + 2}L${x + 2} ${y}`, '#4a4a58', 1.6);
  };
  D.wolf = () => {
    S('M32 60L20 46Q12 36 14 24L8 4L24 16Q32 13 40 16L56 4L50 24Q52 36 44 46Z', vg(4, 60, '#b8b8c4', '#6a6a78', '#3a3a48'), 2);
    S('M14 10L22 18L16 22Z M50 10L42 18L48 22Z', '#e8b0a0', 0);
    S('M24 40Q32 36 40 40L36 54Q32 58 28 54Z', '#d8d8e0', 1.4);
    O(32, 50, 3.6, INK, 0);
    S('M19 28L28 31L21 33Z', '#ffd040', 1); S('M45 28L36 31L43 33Z', '#ffd040', 1);
    S('M28 56L29 60L30 56Z M34 56L35 60L36 56Z', '#ffffff', 0.8);
  };
  D.boar = () => { // the Hog's Head boar
    S('M22 10L26 18L18 22Z M42 10L38 18L46 22Z', '#5a3a22', 1.6);
    S('M12 28Q12 12 32 12Q52 12 52 28Q54 44 44 52H20Q10 44 12 28Z', vg(12, 52, '#a87050', '#6a4028'), 2);
    L('M24 12L26 6M32 11V4M40 12L38 6', '#3a2214', 2);
    E(32, 44, 11, 8, 0, vg(36, 52, '#e8a890', '#a86a58'), 1.8);
    O(28, 44, 2, '#3a1a10', 0); O(36, 44, 2, '#3a1a10', 0);
    L('M21 46Q14 44 14 36M43 46Q50 44 50 36', '#fff6e0', 3.4);
    O(24, 30, 2.2, '#d01a10', 0); O(40, 30, 2.2, '#d01a10', 0);
  };
  D.dog = () => { // Fang, Hagrid's boarhound
    E(14, 30, 7, 14, 0.3, vg(16, 44, '#6a5a52', '#3a3036'), 1.8); E(50, 30, 7, 14, -0.3, vg(16, 44, '#6a5a52', '#3a3036'), 1.8);
    S('M18 22Q20 8 32 8Q44 8 46 22Q48 38 42 46Q38 56 32 56Q26 56 22 46Q16 38 18 22Z', vg(8, 56, '#9a8a7e', '#5a4c48'), 2);
    E(32, 44, 9, 8, 0, '#b8a898', 1.4);
    E(32, 40, 4.5, 3.2, 0, '#0c0a10', 0);
    O(25, 26, 2.8, '#e8c070', 0.8); O(39, 26, 2.8, '#e8c070', 0.8); O(25, 26, 1.3, INK, 0); O(39, 26, 1.3, INK, 0);
    L('M21 21Q25 18 29 21M35 21Q39 18 43 21', '#3a3036', 1.6);
    L('M28 48Q32 51 36 48', '#0c0a10', 1.4);
    S('M30 51Q32 58 34 51Z', '#e87a8a', 0.8);
  };
  D.bat = () => {
    S('M32 24Q28 18 25 22L4 14Q10 26 6 40Q14 34 18 42Q22 34 26 40Q28 34 32 38Q36 34 38 40Q42 34 46 42Q50 34 58 40Q54 26 60 14L39 22Q36 18 32 24Z', vg(14, 42, '#5a4a6a', '#24182e'), 2);
    O(32, 28, 7, '#3a2e44', 1.6); S('M27 23L26 16L30 21Z M37 23L38 16L34 21Z', '#3a2e44', 1.4);
    O(29.5, 27, 1.4, '#ff4a4a', 0); O(34.5, 27, 1.4, '#ff4a4a', 0);
  };
  D.swan = () => {
    G(32, 36, 30, 'rgba(200,235,255,1)', 0.8);
    L('M34 42Q24 30 30 16Q34 8 40 10', '#3a5a9a', 9); L('M34 42Q24 30 30 16Q34 8 40 10', '#eef6ff', 6);
    S('M8 42Q16 58 38 56Q56 54 60 38Q48 46 40 42Q34 38 28 42Q18 46 8 42Z', PATRONUS(), 2);
    E(40, 11, 5, 4, 0, '#eef6ff', 1.6); S('M44 10L52 13L44 14Z', '#a8c8f0', 1.2);
    O(40, 10, 1.2, '#2a4a8a', 0);
  };
  D.otter = () => { // Hermione's otter Patronus
    G(32, 36, 30, 'rgba(200,235,255,1)', 0.8);
    S('M60 56Q48 56 40 50Q30 46 20 44Q10 42 10 32Q12 22 22 22Q30 24 34 30Q44 36 52 44Q58 50 60 56Z', PATRONUS(), 2);
    O(15, 22, 3, PATRONUS(), 1.4);
    O(16, 29, 1.6, '#2a4a8a', 0); E(9, 33, 2, 1.5, 0, '#2a4a8a', 0);
    L('M10 36L2 34M10 37L3 39', '#cfe6ff', 1.2);
    L('M24 44L22 52M36 48L36 56', '#7aa8e8', 3);
  };
  D.goat = () => { // Aberforth's goat Patronus
    G(32, 34, 30, 'rgba(200,235,255,1)', 0.8);
    L('M24 20Q14 14 12 24Q12 30 18 30M40 20Q50 14 52 24Q52 30 46 30', '#3a5a9a', 6); L('M24 20Q14 14 12 24Q12 30 18 30M40 20Q50 14 52 24Q52 30 46 30', '#eef6ff', 3.4);
    S('M22 22Q32 14 42 22L40 44Q36 50 32 50Q28 50 24 44Z', PATRONUS(), 2);
    S('M28 48Q32 62 36 48Z', '#eef6ff', 1.4);
    E(27, 30, 2.2, 1.6, 0, '#2a4a8a', 0); E(37, 30, 2.2, 1.6, 0, '#2a4a8a', 0);
    E(18, 26, 6, 2.6, 0.3, PATRONUS(), 1.4); E(46, 26, 6, 2.6, -0.3, PATRONUS(), 1.4);
  };
  D.phoenix = () => {
    G(32, 34, 32, 'rgba(255,140,40,1)', 0.8);
    S('M28 40Q20 52 24 62Q30 54 32 62Q34 54 40 62Q44 52 36 40Z', vg(40, 62, '#ffd060', '#ff7a1a'), 1.6);
    S('M30 28Q16 8 2 12Q12 18 8 24Q16 24 14 30Q22 28 30 36Z', vg(8, 36, '#ffd060', '#e8501a', '#a81a10'), 1.8);
    S('M34 28Q48 8 62 12Q52 18 56 24Q48 24 50 30Q42 28 34 36Z', vg(8, 36, '#ffd060', '#e8501a', '#a81a10'), 1.8);
    E(32, 32, 6, 11, 0, vg(20, 44, '#ff8a3a', '#c8281a'), 1.8);
    O(32, 18, 5.5, '#e8501a', 1.6); S('M36 17L42 19L36 21Z', '#ffd060', 1);
    S('M30 13Q28 6 32 4Q31 9 33 12Z', '#ffd060', 1);
    O(33, 17, 1.2, INK, 0);
  };
  D.phoenix_fire = () => { // a comet of phoenix fire
    G(36, 30, 30, 'rgba(255,140,40,1)', 0.8);
    S('M4 60Q20 44 30 24L38 32Q24 44 4 60Z', vg(24, 60, '#ffd060', 'rgba(255,90,20,.4)'), 0);
    S('M10 50Q24 36 34 22L40 30Q26 40 10 50Z', '#ffe8a0', 0);
    O(42, 22, 13, rg(42, 22, 14, '#ffffff', '#ffd060', '#ff6a1a'), 2);
  };
  D.unicorn = () => {
    G(32, 32, 28, 'rgba(230,240,255,1)', 0.6);
    S('M14 58Q16 34 26 24L22 4L32 20Q46 18 54 30Q58 36 54 40Q48 42 42 36Q38 46 40 58Z', vg(4, 58, '#ffffff', '#dce6f8', '#9aa8c8'), 2);
    L('M22 4L30 20', '#e8c46a', 3);
    O(40, 28, 1.8, INK, 0);
    L('M24 26Q16 32 14 44M28 28Q22 36 22 48', '#c8d8f8', 3);
  };
  D.spider = () => {
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const y = 28 + i * 6, x1 = 32 + s * 18, x2 = 32 + s * 28;
      L(`M32 ${y}L${x1} ${y - 10 + i * 4}L${x2} ${y + 8 + i * 4}`, '#14101a', 4.5);
      L(`M32 ${y}L${x1} ${y - 10 + i * 4}L${x2} ${y + 8 + i * 4}`, '#5a4a40', 2.2);
    }
    E(32, 42, 11, 13, 0, vg(28, 56, '#5a4a40', '#1a1418'), 2);
    O(32, 24, 8, vg(16, 32, '#4a3a34', '#1a1418'), 2);
    for (const [x, y] of [[28, 22], [36, 22], [30, 26], [34, 26]]) O(x, y, 1.6, '#ff3a2a', 0);
    S('M28 31L30 35M36 31L34 35', null, 1.8, '#e8e0d0');
  };
  D.skull = () => {
    S('M10 28Q10 6 32 6Q54 6 54 28Q54 40 46 44V52H18V44Q10 40 10 28Z', vg(6, 52, '#fffaf0', '#e8dcc4', '#a89a80'), 2.2);
    E(22, 28, 6, 7, 0, INK, 0); E(42, 28, 6, 7, 0, INK, 0);
    S('M32 34L36 42H28Z', INK, 0);
    S(rrP(20, 50, 24, 10, 3), vg(50, 60, '#f2ead6', '#a89a80'), 2);
    L('M26 50V60M32 50V60M38 50V60', INK, 1.6);
    HL(20, 14, 6, 3, -0.4, 0.6);
  };
  D.deatheater = () => {
    hood(vg(4, 60, '#3a3a48', '#121218', '#060608'));
    S('M20 18Q32 10 44 18Q46 36 32 48Q18 36 20 18Z', vg(10, 48, '#ffffff', '#c8d0dc', '#7a8698'), 1.8);
    E(26, 26, 3.6, 2.4, 0.2, INK, 0); E(38, 26, 3.6, 2.4, -0.2, INK, 0);
    L('M32 18V24M24 34Q32 38 40 34M22 20Q26 16 30 20M42 20Q38 16 34 20', 'rgba(60,70,90,.8)', 1.2);
  };
  D.dementor = () => {
    G(32, 34, 34, 'rgba(170,200,255,1)', 0.85);
    S('M32 4Q50 6 52 28Q54 44 60 58L52 54L48 60L40 54L34 60L28 54L22 60L16 54L4 58Q10 44 12 28Q14 6 32 4Z', vg(4, 60, '#7a7e8e', '#34343e', '#16161e'), 2);
    L('M32 6Q48 8 50 28M14 30Q16 10 30 6', 'rgba(220,230,255,.35)', 2);
    E(32, 24, 9, 11, 0, '#000000', 1.4, '#9aa0b4');
    L('M14 40L8 48M50 40L56 46', '#b8b0a0', 2.2);
    L('M22 40V56M42 40V56', 'rgba(0,0,0,.35)', 2);
  };
  D.ghost = () => {
    G(32, 32, 30, 'rgba(220,235,255,1)', 0.6);
    S('M14 30Q14 6 32 6Q50 6 50 30V58L44 52L38 58L32 52L26 58L20 52L14 58Z', vg(6, 58, 'rgba(255,255,255,.95)', 'rgba(200,215,240,.8)'), 2);
    E(25, 26, 3.4, 4.6, 0, '#2a3048', 0); E(39, 26, 3.4, 4.6, 0, '#2a3048', 0);
    E(32, 38, 3.4, 4, 0, '#2a3048', 0);
  };
  D.inferius = () => {
    L('M14 60Q10 50 16 44M50 60Q54 50 48 44', '#7a8a78', 5);
    S('M20 22Q20 8 32 8Q44 8 44 22Q46 36 40 46Q36 54 32 54Q28 54 24 46Q18 36 20 22Z', vg(8, 54, '#c8d4c0', '#8a9a88', '#5a6a58'), 2);
    E(26, 26, 4, 5, 0, '#1a2018', 0); E(38, 26, 4, 5, 0, '#1a2018', 0);
    O(26, 26, 1.6, '#e8fff0', 0); O(38, 26, 1.6, '#e8fff0', 0);
    E(32, 42, 4, 5.5, 0, '#1a2018', 1);
    L('M22 12Q16 24 18 34M42 12Q48 24 46 34M30 8Q24 14 24 20', '#2a3028', 2);
    O(48, 14, 2, '#8ac0ff', 0); O(14, 20, 1.6, '#8ac0ff', 0);
  };
  D.troll = () => {
    O(8, 30, 6, '#7a8a6a', 1.6); O(56, 30, 6, '#7a8a6a', 1.6);
    S('M10 34Q8 12 32 10Q56 12 54 34Q54 54 32 58Q10 54 10 34Z', vg(10, 58, '#a8b494', '#6a7a58', '#3a4a30'), 2);
    O(24, 26, 2.6, '#ffe04a', 0.8); O(40, 26, 2.6, '#ffe04a', 0.8);
    L('M18 22L28 24M46 22L36 24', '#2a3420', 2.4);
    E(32, 36, 7, 9, 0, vg(28, 46, '#8a9a78', '#5a6a48'), 1.6);
    S('M20 46Q32 54 44 46Q42 52 32 54Q22 52 20 46Z', '#2a1a14', 1.2);
    S('M23 47L25 42L27 48Z M37 48L39 42L41 47Z', '#f6f0d8', 0.8);
  };
  D.giant = () => {
    S(blobP(32, 18, 22, 2.5, 9, 0, 0.6), '#4a3020', 1.8);
    S('M12 32Q10 12 32 12Q54 12 52 32Q52 54 32 58Q12 54 12 32Z', vg(12, 58, '#c89a70', '#9a6a44', '#6a4428'), 2);
    L('M18 24Q32 20 46 24', '#3a2014', 3.4);
    O(25, 28, 2.4, '#1a1008', 0); O(39, 28, 2.4, '#1a1008', 0);
    E(32, 38, 5, 6, 0, '#a8744a', 1.4);
    L('M24 48Q32 44 40 48', '#3a2014', 2.4);
    S(blobP(32, 52, 12, 1.6, 6, 0, 0.5), '#5a3a24', 1.4);
  };
  D.bellatrix = () => {
    S(blobP(32, 30, 26, 3.2, 11, 0.4), vg(2, 58, '#3a2e36', '#14101a'), 2);
    S('M22 26Q22 12 32 12Q42 12 42 26Q42 42 32 50Q22 42 22 26Z', vg(12, 50, '#f8eae2', '#d8c0b8'), 1.8);
    S('M22 24Q26 14 34 14Q30 20 22 24Z M42 24Q38 14 30 16Q36 18 42 24Z', '#1a1418', 0);
    E(27.5, 28, 2.6, 1.6, 0.1, INK, 0); E(36.5, 28, 2.6, 1.6, -0.1, INK, 0);
    L('M24 25L30 26M40 25L34 26', '#1a1418', 1.4);
    S('M28 41Q32 39 36 41Q32 44 28 41Z', '#8a1a2a', 0.8);
    L('M30 33L31 37', 'rgba(120,80,80,.7)', 1);
    S('M14 60Q18 50 32 50Q46 50 50 60Z', '#1a1418', 1.6);
  };
  D.student = () => { // a Hogwarts student with a Gryffindor scarf
    S('M10 60Q12 44 32 42Q52 44 54 60Z', vg(42, 60, '#2a2a34', '#0c0c12'), 2);
    O(32, 26, 13, vg(13, 39, '#f6d8c0', '#d8a888'), 2);
    S('M19 24Q18 10 32 10Q46 10 45 24Q40 16 32 17Q24 16 19 24Z', '#3a2414', 1.6);
    E(27, 27, 1.8, 2.2, 0, INK, 0); E(37, 27, 1.8, 2.2, 0, INK, 0);
    L('M28 33Q32 36 36 33', '#8a4a3a', 1.4);
    S('M18 42Q32 50 46 42L48 48Q32 56 16 48Z', '#a8232a', 1.6);
    L('M22 46L22 50M30 48V53M38 48V53M44 46V50', '#e8b84a', 2.6);
    S('M40 50L44 62H50L46 48Z', '#a8232a', 1.4);
  };
  D.wizard = () => { // Professor Flitwick: pointed hat, white moustache
    S('M8 30Q32 24 56 30Q56 36 32 36Q8 36 8 30Z', vg(24, 36, '#3a5ad0', '#1a2a7a'), 1.8);
    S('M16 30L30 2Q36 14 46 30Z', vg(2, 30, '#4a6ae0', '#1a2a7a'), 1.8);
    sparkle(31, 16, 3.5, '#ffe08a'); sparkle(38, 24, 2.6, '#ffe08a');
    S('M18 36Q18 52 32 54Q46 52 46 36Z', vg(36, 54, '#f6d8c0', '#d8a888'), 1.8);
    E(26, 40, 1.8, 2, 0, INK, 0); E(38, 40, 1.8, 2, 0, INK, 0);
    S('M20 46Q26 42 32 46Q38 42 44 46Q40 54 32 54Q24 54 20 46Z', '#f2f2f6', 1.4);
  };
  D.foot = () => { // Grawp's giant foot
    S('M18 30Q16 10 30 10Q46 10 48 26Q50 40 44 52Q38 62 28 60Q18 56 18 46Z', vg(10, 62, '#c89a70', '#8a6040'), 2);
    for (const [x, y, r] of [[18, 10, 5.5], [28, 5, 5], [38, 5, 4.5], [46, 9, 4], [52, 16, 3.5]]) O(x, y + 2, r, vg(0, 24, '#d8aa80', '#9a6a44'), 1.6);
    L('M24 40Q32 44 40 38', 'rgba(90,50,20,.5)', 1.6);
  };
  D.centaur = () => { // the centaurs' bow with a horse head
    L('M50 4Q62 32 50 60', vg(4, 60, '#c89a60', '#6a4020'), 4.5); L('M50 4V60', '#efe4cf', 1.2);
    S('M8 60Q6 40 16 28Q22 12 36 10L42 4L42 14Q48 20 46 30Q44 36 38 34Q32 30 30 36Q28 48 34 60Z', vg(4, 60, '#a8784a', '#6a4424', '#3a2414'), 2);
    L('M16 28Q20 16 34 12M12 38Q16 26 26 20', '#2a1a10', 3);
    O(36, 18, 1.8, INK, 0); O(43, 30, 1.4, INK, 0);
  };
  D.handshake = () => {
    S('M2 26L16 18L30 24L40 22L54 30L62 26V40L50 50L38 54L22 48L2 40Z', vg(18, 54, '#f6d8c0', '#c8906a'), 2);
    L('M30 24L22 32Q26 36 32 32L40 30M34 40L42 46M30 44L36 50M38 36L46 42', 'rgba(110,60,30,.7)', 1.6);
    S('M2 24L12 18V44L2 40Z', '#a8232a', 1.6); S('M62 24L52 18V44L62 40Z', '#2a4fa8', 1.6);
  };
  D.fist = () => { // Dumbledore's Army: a raised fist
    S('M18 30Q18 22 24 22H44Q50 22 50 30V42Q50 52 40 54V62H24V54Q16 50 18 40Z', vg(22, 62, '#f6d8c0', '#c8906a'), 2);
    L('M26 22V32M34 22V32M42 22V32', 'rgba(110,60,30,.7)', 1.6);
    S('M14 36Q14 30 20 30H30Q32 36 26 38H18Z', vg(30, 38, '#f6d8c0', '#d8a07a'), 1.6);
    L('M28 4L28 12M16 8L20 14M40 8L36 14', '#ffe08a', 2.4);
  };
  D.strength = () => { // a flexed arm
    S('M8 52Q8 40 18 36L26 34Q22 24 28 12Q36 6 42 14Q44 20 38 24Q46 22 52 28Q60 36 54 48Q48 58 32 58H14Q8 58 8 52Z', vg(6, 58, '#f6d8c0', '#c8906a'), 2);
    L('M26 34Q32 30 38 24', 'rgba(110,60,30,.6)', 1.6);
    HL(44, 34, 5, 3, -0.5, 0.5);
  };
  D.heart = () => {
    S('M32 58Q4 40 6 22Q8 8 20 8Q28 8 32 18Q36 8 44 8Q56 8 58 22Q60 40 32 58Z', vg(8, 58, '#ff8a8a', '#e02a3a', '#8a0a1a'), 2.2);
    HL(18, 20, 5, 3, -0.6, 0.6);
  };
  D.heart_broken = () => {
    S('M30 56Q4 40 6 22Q8 8 20 8Q28 8 30 16L26 28L34 36L28 46Z', vg(8, 58, '#ff8a8a', '#c02a3a', '#6a0a1a'), 2);
    S('M36 56Q60 40 58 22Q56 8 44 8Q36 8 34 16L30 28L38 36L32 46Z', vg(8, 58, '#ff8a8a', '#c02a3a', '#6a0a1a'), 2);
  };

  /* ---------- v1.3 enemies (keys match the ENEMIES icon fields) ---------- */
  D.snatcher = () => { // a scruffy Snatcher with a loot sack and a red scarf
    S('M40 30Q56 28 58 42Q60 56 46 58Q36 58 34 48Q32 36 40 30Z', vg(28, 58, '#b89a60', '#7a6440', '#4a3a22'), 2);
    O(46, 32, 2.4, '#f0c850', 1.2);
    S('M10 62Q12 44 26 40Q40 42 42 62Z', vg(40, 62, '#7a6040', '#4a3a28'), 2);
    O(26, 28, 12, vg(16, 40, '#f0c8a0', '#c8946a'), 2);
    S('M14 26Q12 12 26 12Q40 12 39 24Q36 18 30 19Q24 15 20 20Q16 20 14 26Z', '#2a1e14', 1.6);
    S('M17 32Q26 42 36 32Q34 40 26 41Q18 40 17 32Z', 'rgba(70,45,30,.55)', 0);
    E(22, 28, 1.6, 2, 0, INK, 0); E(31, 28, 1.6, 2, 0, INK, 0);
    S('M14 40Q26 46 38 40L40 46Q26 52 12 46Z', '#9a2a1e', 1.6);
    S('M14 44L4 52L8 56L18 48Z', '#9a2a1e', 1.4);
  };
  D.redcap = () => { // a squat Red Cap goblin in its blood-red cap
    S('M18 30Q14 6 34 6Q46 8 52 20L58 14L56 30Q46 26 34 28Q24 28 18 30Z', vg(4, 30, '#ff5a50', '#b0141c', '#6a0a10'), 2);
    O(57, 13, 3.4, '#7a0c12', 1.4);
    HL(30, 14, 6, 2.4, -0.3, 0.45);
    S('M14 36Q14 26 32 26Q50 26 50 36Q50 54 32 56Q14 54 14 36Z', vg(26, 56, '#a8b490', '#6e7a5a', '#4a5440'), 2);
    S('M14 34L4 28L12 40Z M50 34L60 28L52 40Z', '#7e8a6a', 1.4);
    S('M30 38Q34 46 42 46Q36 50 30 46Z', '#5e6a4c', 1.4);
    O(24, 36, 2.6, '#ffdd40', 0.8); O(40, 36, 2.6, '#ffdd40', 0.8);
    O(24.6, 36, 1.1, INK, 0); O(40.6, 36, 1.1, INK, 0);
    S('M22 50Q32 54 42 50L40 52Q32 56 24 52Z', '#2a1a10', 1);
    S('M26 50L28 54L30 50Z M36 50L38 54L40 50Z', '#f0e8d0', 0);
  };
  D.pixie = () => { // an electric-blue Cornish pixie on buzzing wings
    G(32, 34, 30, 'rgba(90,170,255,1)', 0.8);
    E(16, 22, 13, 7, -0.6, 'rgba(210,235,255,.55)', 1.4, '#9ac8f0'); E(48, 22, 13, 7, 0.6, 'rgba(210,235,255,.55)', 1.4, '#9ac8f0');
    S('M20 40Q18 30 32 28Q46 30 44 40Q44 56 32 58Q20 56 20 40Z', vg(28, 58, '#5aa8ff', '#2a6ad8', '#163c90'), 2);
    O(32, 22, 11, vg(11, 33, '#7ac0ff', '#2a7ae0'), 2);
    S('M22 18L8 6L20 26Z M42 18L56 6L44 26Z', vg(6, 26, '#7ac0ff', '#2a6ad8'), 1.6);
    O(27, 20, 2.2, '#ffe860', 0.8); O(37, 20, 2.2, '#ffe860', 0.8);
    S('M24 26Q32 33 40 26Q36 30 32 30Q28 30 24 26Z', '#ffffff', 1);
    L('M20 44L10 36M44 44L54 36', '#2a6ad8', 3.4);
  };
  D.skrewt = () => { // a Blast-Ended Skrewt: armoured, many-legged, a sting and a sparking tail
    G(10, 40, 16, 'rgba(255,150,40,1)', 0.9);
    L('M14 52L10 60M22 52L20 60M30 52L30 60M38 52L40 60M46 52L50 60', '#4a4436', 3.2);
    for (let i = 0; i < 5; i++) E(16 + i * 8.5, 42 - Math.sin(i / 4 * Math.PI) * 4, 7, 10 + Math.sin(i / 4 * Math.PI) * 3, 0, vg(28, 54, '#e8e0cc', '#b8ae98', '#7a7262'), 1.8);
    HL(30, 32, 10, 2.4, 0, 0.5);
    L('M16 34Q6 12 26 8', INK, 6); L('M16 34Q6 12 26 8', '#c8bea8', 3.4);
    S('M24 4L34 8L25 12Z', '#5a4a3a', 1.4);
    L('M56 40L62 34M56 44L62 46', '#8a8270', 2);
    S('M2 34L10 40L2 46L6 40Z', '#ffcf50', 1, '#c06010');
    sparkle(4, 30, 3.2, '#fff0a0'); sparkle(6, 50, 2.6, '#ffb040');
  };
  D.boggart = () => { // a Boggart: a shapeless shadow, half stony and half violet ghost
    S(blobP(32, 54, 18, 2.4, 6, 0.4, 0.4), 'rgba(40,34,48,.9)', 1.6);
    S('M14 56Q10 30 20 16Q32 2 44 16Q54 30 50 56Z', vg(4, 56, '#6a6058', '#3a342e', '#1e1a18'), 2);
    c.save(); c.clip(P('M32 4L64 4L64 64L32 64Z')); S('M14 56Q10 30 20 16Q32 2 44 16Q54 30 50 56Z', vg(4, 56, 'rgba(190,160,255,.95)', 'rgba(110,70,200,.9)', 'rgba(50,20,110,.9)'), 0); c.restore();
    S('M14 56Q10 30 20 16Q32 2 44 16Q54 30 50 56Z', null, 2);
    L('M20 28L28 32L24 40M22 46L30 44', 'rgba(20,16,14,.8)', 1.6);
    sparkle(42, 30, 3, '#f0e8ff'); sparkle(46, 44, 2.2, '#f0e8ff');
    O(26, 22, 2.6, '#ffb040', 0.8); O(38, 22, 2.6, '#b8e0ff', 0.8);
    G(26, 22, 8, 'rgba(255,170,60,1)', 0.8); G(38, 22, 8, 'rgba(160,210,255,1)', 0.8);
  };
  D.hinkypunk = () => { // a one-legged Hinkypunk wisp with its lantern
    G(48, 30, 20, 'rgba(190,240,170,1)', 0.95);
    L('M26 44L27 60', '#8a96a8', 3); E(29, 60, 4, 2, 0, '#6a7486', 1.2);
    S('M16 44Q10 24 22 12Q34 4 38 18Q42 32 36 44Q26 50 16 44Z', vg(6, 48, 'rgba(225,235,250,.95)', 'rgba(160,175,200,.9)'), 2);
    O(24, 20, 2.2, '#1a2030', 0); O(32, 20, 2.2, '#1a2030', 0);
    L('M34 30L46 18', '#5a4a36', 2.6);
    L('M46 18V22', '#3a3026', 1.4);
    S(rrP(40, 22, 12, 14, 2), vg(22, 36, '#fff6c0', '#d8f0a0'), 1.8);
    L('M40 24H52M40 34H52', '#2a241c', 2);
  };
  D.grindylow = () => { // a pale green Grindylow with little horns and long fingers
    S('M14 30Q14 12 32 12Q50 12 50 30Q50 46 32 48Q14 46 14 30Z', vg(12, 48, '#a8d0a0', '#7aa078', '#4e7454'), 2);
    S('M20 16L14 2L26 12Z M44 16L50 2L38 12Z', vg(2, 16, '#f0e8d0', '#c8c0a0'), 1.6);
    O(24, 26, 3.4, '#ffee80', 1); O(40, 26, 3.4, '#ffee80', 1);
    S('M23.4 23V29H24.6V23Z M39.4 23V29H40.6V23Z', INK, 0);
    S('M20 36Q32 44 44 36Q40 44 32 44Q24 44 20 36Z', '#1a2a1a', 1.2);
    S('M23 37L25 41L27 38Z M29 39L31 43L33 39Z M37 37L39 41L41 38Z', '#9ad060', 0);
    L('M14 40Q6 46 4 58M4 58L2 62M4 58L6 62M50 40Q58 46 60 58M60 58L58 62M60 58L62 62', '#7aa078', 2.6);
    O(52, 18, 1.6, 'rgba(180,220,255,.9)', 0);
  };
  D.dolohov = () => { // Antonin Dolohov: long pale face, black robes, purple curse at the wand
    G(52, 14, 16, 'rgba(190,80,255,1)', 1);
    S('M8 62Q10 42 32 40Q54 42 56 62Z', vg(40, 62, '#2a2632', '#0c0a10'), 2);
    L('M30 42L32 62', '#8a8a96', 1.6);
    E(30, 24, 10, 15, 0, vg(9, 39, '#f2ece2', '#c8bfb2'), 2);
    S('M19 20Q18 6 30 6Q42 6 41 20Q38 12 30 12Q22 12 19 20Z', '#1a1414', 1.6);
    E(26, 24, 1.8, 1.4, 0, INK, 0); E(34, 24, 1.8, 1.4, 0, INK, 0);
    L('M25 33Q30 31 35 34', '#6a5a52', 1.4);
    L('M44 46L52 14', '#2a1a10', 2.6);
    sparkle(52, 14, 6, '#f0d8ff');
  };
  D.basilisk = () => { // the Basilisk: an emerald serpent head with a scarlet crest and yellow eyes
    G(40, 26, 22, 'rgba(255,230,60,1)', 0.7);
    const body = 'M4 60Q6 46 20 46Q34 46 34 38';
    L(body, INK, 15); L(body, vg(30, 60, '#4ac06a', '#1e6a32', '#0c3a1a'), 11);
    S('M16 18L8 2L20 12L22 0L26 12L32 2L30 16Z', vg(0, 18, '#ff4a40', '#b01818'), 1.6);
    S('M14 28Q14 14 32 14Q52 14 60 26Q58 34 46 36Q28 40 18 36Q14 34 14 28Z', vg(14, 38, '#4ac06a', '#1e6a32'), 2);
    S('M26 32Q42 38 58 28Q52 38 40 38Q30 38 26 32Z', '#0a1a0e', 1.2);
    S('M44 32L46 40L48 32Z M52 30L53.6 36L55 30Z', '#f0ead0', 0.8);
    E(40, 23, 4.2, 3, 0, '#ffe23a', 1.2); S('M39.4 20.4V25.6H40.6V20.4Z', INK, 0);
    HL(28, 18, 6, 2, -0.2, 0.4);
  };

  /* ================= v2.0 second-half allies and spells (js/art-allies2.js) ================= */
  D.hermione = () => { // bushy brown hair, an open book and a red spell spark
    S('M10 40Q4 22 18 12Q32 2 46 12Q60 22 54 40Q56 50 48 54H16Q8 50 10 40Z', vg(6, 54, '#a06a3a', '#6a4020', '#3a2210'), 2);
    E(32, 32, 12, 14, 0, vg(18, 46, '#f6d4b0', '#d8a880'), 1.8);
    S('M20 26Q24 14 34 16Q44 16 46 28Q40 20 32 22Q24 22 20 26Z', '#7a4a24', 1.2);
    O(27, 32, 1.6, INK, 0); O(37, 32, 1.6, INK, 0);
    L('M28 40Q32 42 36 40', '#8a4a3a', 1.6);
    S('M14 50L32 46L50 50V62L32 58L14 62Z', vg(46, 62, '#8e1b1b', '#5a0e0e'), 1.8);
    S('M17 51L31 48V57L17 60Z M47 51L33 48V57L47 60Z', '#f2e8d4', 0);
    G(52, 14, 14, 'rgba(255,90,70,1)', 0.8); sparkle(52, 14, 6, '#ffd0c8');
  };
  D.tonks = () => { // bubblegum-pink spiky hair, a heart-shaped face and an auror's dark coat
    S('M8 60Q10 46 20 44H44Q54 46 56 60Z', vg(44, 60, '#3a2e44', '#1e1828'), 2);
    S('M14 30L8 14L20 20L22 6L30 16L36 4L40 16L50 8L48 22L58 20L50 32Z', vg(4, 32, '#ff8ad0', '#e0389a'), 2);
    S('M18 30Q18 50 32 54Q46 50 46 30Q40 24 32 24Q24 24 18 30Z', vg(24, 54, '#f8dcc4', '#e0b090'), 1.8);
    O(26, 36, 1.8, INK, 0); O(38, 36, 1.8, INK, 0);
    L('M27 45Q32 48 37 44', '#a8505a', 1.8);
    HL(24, 12, 4, 2, -0.6, 0.45);
  };
  D.chess_knight = () => { // a black stone wizard-chess knight
    S('M16 58H48V52H16Z', vg(52, 58, '#5a5664', '#2a2830'), 2);
    S('M20 52Q18 44 24 38L18 34Q14 26 22 16L26 6L30 12Q44 12 48 26Q50 40 44 52Z', vg(6, 52, '#5a5664', '#2c2a32', '#16141a'), 2);
    O(32, 20, 2.2, '#e8c46a', 0);
    L('M26 10Q34 14 40 20', 'rgba(220,215,240,.5)', 1.6);
    L('M38 30L33 38L36 44', 'rgba(220,215,240,.45)', 1.2);
    HL(26, 22, 3, 6, 0.4, 0.3);
  };
  D.trident = () => { // a merfolk trident over a wave
    G(32, 16, 20, 'rgba(130,230,210,1)', 0.6);
    L('M32 60V18', INK, 6); L('M32 60V18', vg(18, 60, '#e0d8a8', '#a89858'), 3.4);
    S('M16 8L20 24H44L48 8L42 20H35L32 4L29 20H22Z', vg(4, 24, '#e8f4f0', '#8ac0b0'), 1.8);
    S('M4 58Q12 50 20 56Q28 62 36 56Q44 50 52 56Q58 60 62 56V64H4Z', vg(50, 64, '#4ab0d0', '#1e5a7a'), 1.6);
  };
  D.lumos = () => { // Lumos Maxima: a blinding white-gold light ball with rays
    G(32, 32, 32, 'rgba(255,245,200,1)', 1);
    S(starP(32, 32, 30, 8, 8, 0), 'rgba(255,240,180,.75)', 0);
    S(starP(32, 32, 22, 6, 8, Math.PI / 8), 'rgba(255,255,240,.6)', 0);
    O(32, 32, 11, rg(32, 32, 11, '#ffffff', '#fff2b0', '#ffd860'), 1.6, '#c8a040');
    HL(28, 28, 4, 2.4, -0.6, 0.8);
  };
  D.reducto = () => { // Reducto: a blue bolt shattering an armour plate
    G(34, 30, 20, 'rgba(150,210,255,1)', 0.8);
    S('M14 14H42V34Q42 46 28 54Q14 46 14 34Z', vg(14, 54, '#c8ccd4', '#7a808a'), 2);
    L('M28 14L26 26L32 32L24 40M26 26L18 30M32 32L38 30', INK, 1.8);
    S('M46 30L52 24L54 32Z M44 42L52 44L46 48Z M40 10L46 6L46 14Z', '#a8acb4', 1.4);
    S('M60 4L40 22L46 24L30 38L52 20L46 18Z', vg(4, 38, '#ffffff', '#9fd8ff'), 1.4);
  };
  D.aguamenti = () => { // Aguamenti: a water jet arcing from a wand into spray
    L('M6 58L20 44', INK, 5); L('M6 58L20 44', vg(44, 58, '#a06a3a', '#5a3418'), 3);
    const jet = 'M20 44Q34 18 54 30';
    L(jet, INK, 9); L(jet, vg(18, 44, '#bfe8ff', '#3a9ae0'), 6.4); L(jet, 'rgba(255,255,255,.8)', 2);
    O(54, 36, 3, '#9fd8ff', 1.2); O(58, 44, 2.4, '#9fd8ff', 1.2); O(48, 42, 2, '#9fd8ff', 1.2); O(60, 32, 1.8, '#cfeeff', 1);
    G(54, 32, 12, 'rgba(120,200,255,1)', 0.6);
  };
  D.protego_max = () => { // Protego Maxima: a great dome with a bright crown over the castle line
    G(32, 36, 32, 'rgba(170,215,255,1)', 0.8);
    const dome = 'M2 54A30 30 0 0 1 62 54Z';
    S(dome, 'rgba(170,210,255,.38)', 0);
    c.save(); c.clip(P(dome));
    for (let row = 0; row < 5; row++) for (let i = 0; i < 7; i++) {
      const cx = 4 + i * 9.5 + (row % 2) * 4.7, cy = 52 - row * 8.2, p = new Path2D();
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; p.lineTo(cx + Math.cos(a) * 4.6, cy + Math.sin(a) * 4.6); }
      p.closePath(); c.strokeStyle = 'rgba(235,248,255,.85)'; c.lineWidth = 1.1; c.stroke(p);
    }
    c.restore();
    L('M2 54A30 30 0 0 1 62 54', '#f0f8ff', 3.6);
    S(rrP(1, 53, 62, 6, 3), vg(53, 59, '#dcecff', '#6a9ad8'), 1.6);
    sparkle(32, 22, 6, '#ffffff'); sparkle(14, 34, 3.4, '#ffffff'); sparkle(50, 32, 3.4, '#ffffff');
  };

  /* ================= emoji -> icon names ================= */
  // Keys are written as escapes so the source itself contains no emoji characters.
  const EMOJI = {
    '\u2728':'spark', '\u{1F6E1}\uFE0F':'shield', '\u{1FA99}':'galleon', '\u{1F3F0}':'castle', '\u2605':'star', '\u2B50':'star', '\u{1F31F}':'star_glow', '\u2726':'star4',
    '\u{1F525}':'flame', '\u{1F50A}':'sound_on', '\u{1F507}':'sound_off', '\u23F3':'hourglass', '\u23F8':'pause', '\u25B6':'play', '\u25C0':'arrow_left', '\u2192':'arrow_right',
    '\u{1F98C}':'stag', '\u{1F40D}':'snake', '\u{1F989}':'owl', '\u26A1':'lightning', '\u{1FAB6}':'feather', '\u{1F512}':'lock', '\u{1F513}':'unlock', '\u{1F480}':'skull', '\u2620':'skull',
    '\u{1F985}':'eagle', '\u2694\uFE0F':'swords', '\u{1F5E1}\uFE0F':'sword', '\u{1F37A}':'butterbeer', '\u{1F36C}':'sweets', '\u{1F6AA}':'door', '\u{1F333}':'tree', '\u{1F3F9}':'bow',
    '\u{1F3A9}':'sorting_hat', '\u{1F408}':'cat', '\u{1F43A}':'wolf', '\u{1F47B}':'ghost', '\u{1F5FF}':'petrify', '\u{1F9EA}':'potion', '\u{1F4A7}':'tear', '\u{1FA84}':'wand',
    '\u2697\uFE0F':'cauldron', '\u{1F3C6}':'trophy', '\u2713':'check', '\u2714':'check', '\u2715':'close', '\u2718':'cross', '\u{1F417}':'boar', '\u{1F981}':'lion', '\u{1F9A1}':'badger',
    '\u{1F9D9}':'wizard', '\u{1F9D1}\u200D\u{1F393}':'student', '\u{1F331}':'sprout', '\u{1F33F}':'herb', '\u{1F386}':'fireworks', '\u{1F387}':'sparkler', '\u{1F407}':'hare', '\u{1F430}':'hare',
    '\u{1F9F6}':'yarn', '\u{1F9B9}\u200D\u2640\uFE0F':'bellatrix', '\u{1F5FA}\uFE0F':'map', '\u{1F451}':'crown', '\u{1F573}\uFE0F':'tunnel', '\u{1F36B}':'chocolate', '\u{1F438}':'chocofrog', '\u{1F393}':'gradcap',
    '\u{1F6D6}':'hut', '\u{1F9CA}':'ice', '\u2744\uFE0F':'snowflake', '\u{1F4A5}':'blast', '\u270A':'fist', '\u{1F56F}\uFE0F':'candle', '\u{1F4DA}':'books', '\u{1F52D}':'telescope',
    '\u{1F373}':'pan', '\u{1F9B6}':'foot', '\u{1F410}':'goat', '\u{1F40E}':'centaur', '\u{1F9E6}':'sock', '\u{1F577}\uFE0F':'spider', '\u{1F9DF}':'inferius', '\u{1F9CC}':'troll',
    '\u2753':'question', '\u{1F37D}\uFE0F':'feast', '\u{1F6CC}':'bed', '\u{1F6CF}\uFE0F':'bed', '\u{1F494}':'heart_broken', '\u{1F4AA}':'strength', '\u2764\uFE0F':'heart', '\u266A':'note',
    '\u2302':'home', '\u{1F528}':'hammer', '\u2692':'hammer', '\u{1F984}':'unicorn_hair', '\u{1F409}':'dragon_heartstring', '\u{1F383}':'pumpkin', '\u{1F4EE}':'letter',
    '\u{1F5BC}\uFE0F':'portrait', '\u{1F4EF}':'horn', '\u{1F415}':'dog', '\u{1F9F9}':'broom', '\u{1F4D8}':'book_blue', '\u{1F4D5}':'book_red', '\u{1F3AF}':'target', '\u{1F4AB}':'disarm',
    '\u{1F300}':'swirl', '\u{1F5FC}':'tower', '\u{1F4DC}':'scroll', '\u{1F33E}':'wheat', '\u{1F4B0}':'moneybag', '\u{1FAA2}':'snare', '\u{1F344}':'mushroom', '\u{1F48E}':'gem',
    '\u2696\uFE0F':'scales', '\u{1F34D}':'pineapple', '\u{1FAA8}':'bezoar', '\u{1FA78}':'blood', '\u{1F4FF}':'locket', '\u{1F441}\uFE0F':'eye', '\u{1F3DA}\uFE0F':'house', '\u{1F3AD}':'masks',
    '\u{1F9FF}':'moody_eye', '\u2604\uFE0F':'phoenix_fire', '\u{1F91D}':'handshake', '\u{1F9A2}':'swan', '\u{1F9A6}':'otter', '\u265F\uFE0F':'armor', '\u{1F530}':'protego',
    '\u{1F9F1}':'wall', '\u{1F3EF}':'bastion', '\u{1F52E}':'crystal_ball', '\u2695\uFE0F':'healing', '\u{1F987}':'bat',
  };
  D.tear = () => { // a phoenix tear
    G(32, 36, 30, 'rgba(170,210,255,1)', 0.6);
    S('M32 4Q52 32 50 42Q48 58 32 58Q16 58 14 42Q12 32 32 4Z', vg(4, 58, '#f4fbff', '#8ac0ff', '#2a6ad0'), 2.2);
    HL(25, 40, 3, 8, 0.3, 0.7);
    sparkle(48, 12, 8, '#ffd060');
  };
  D.blood = () => {
    S('M32 4Q52 32 50 42Q48 58 32 58Q16 58 14 42Q12 32 32 4Z', vg(4, 58, '#ff7a7a', '#c01a2a', '#6a0a14'), 2.2);
    HL(25, 40, 3, 8, 0.3, 0.55);
  };

  /* ---------- v1.4: synergy groups and battle report glyphs (SPEC-v14.md) ---------- */
  /** Runs fn with the art layer scaled by k around (cx, cy) (the glow layer is not scaled). */
  function Z(cx, cy, k, fn) { c.save(); c.translate(cx, cy); c.scale(k, k); c.translate(-cx, -cy); fn(); c.restore(); }
  D.grp_weasley = () => { // a hand-knitted Weasley jumper with a big "W"
    const body = 'M20 8Q32 14 44 8L58 16L62 34L52 36L50 28V58H14V28L12 36L2 34L6 16Z';
    S(body, vg(8, 58, '#c8323a', '#8a1a22', '#5a0e14'), 2.2);
    c.save(); c.clip(P(body));
    for (let y = 14; y < 58; y += 5) L(`M0 ${y}Q8 ${y + 2} 16 ${y}T32 ${y}T48 ${y}T64 ${y}`, 'rgba(0,0,0,.16)', 1.2); // knit rows
    c.restore();
    L('M15 54H49', '#6a1018', 4); L('M3 31L11 33M61 31L53 33', '#6a1018', 3.5); // ribbed hem and cuffs
    S('M20 8Q32 16 44 8Q40 14 32 14Q24 14 20 8Z', '#6a1018', 1.4); // neckband
    S('M17 22L23 22L27 36L31 24H33L37 36L41 22H47L40 44H35L32 34L29 44H24Z', vg(22, 44, '#fff0b0', '#f0c850', '#b8861e'), 1.6);
    HL(18, 18, 4, 2, -0.4, 0.35);
  };
  D.grp_teachers = () => { // a Hogwarts professor's pointed hat and a wand
    G(52, 44, 14, 'rgba(255,240,180,1)', 0.7);
    S('M8 46Q32 54 56 46Q60 42 52 40Q32 46 12 40Q4 42 8 46Z', vg(38, 52, '#2e5a3a', '#14301e'), 2);
    S('M14 41Q22 30 26 16Q28 6 40 4Q34 10 36 20Q40 32 50 41Q32 46 14 41Z', vg(4, 44, '#3e7a4c', '#1e4a2a', '#0e2a16'), 2);
    S('M16 38Q32 43 48 38L49 41Q32 46 15 41Z', '#c8a040', 1.2); // hat band
    L('M30 14Q32 24 30 34', 'rgba(255,255,255,.18)', 2.4);
    R(46, 50, -0.5, () => { S('M30 49H58L60 51.5L58 54H30Z', vg(48, 54, '#c08a50', '#6a4020'), 1.4); S(rrP(28, 48, 9, 7, 2), '#4a2a10', 1.2); });
    sparkle(56, 40, 7, '#fffbe0');
  };
  D.grp_order = () => { // the Order of the Phoenix: the phoenix on a dark red medallion
    O(32, 33, 28, rg(32, 33, 30, '#7a2018', '#4a0e0c', '#24060a'), 2.2);
    O(32, 33, 24.5, null, 1.6, 'rgba(240,200,80,.9)');
    Z(32, 34, 0.82, D.phoenix);
  };
  D.grp_da = () => { // Dumbledore's Army: the enchanted fake Galleon, warm and glowing at its edge
    G(32, 32, 32, 'rgba(255,190,80,1)', 0.85);
    coin(32, 31, 26);
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, r0 = 21.5, r1 = 24.5; L(`M${32 + Math.cos(a) * r0} ${31 + Math.sin(a) * r0}L${32 + Math.cos(a) * r1} ${31 + Math.sin(a) * r1}`, 'rgba(255,250,210,.95)', 1.6); }
    text('DS', 32, 32, 18, '#7a5010');
    HL(22, 19, 6, 3, -0.6, 0.6);
    sparkle(54, 9, 7, '#fffbe0'); sparkle(9, 50, 5, '#fff2c0');
  };
  D.grp_creatures = () => { // the creatures of Hogwarts: a hippogriff head before a centaur's bow
    L('M14 4Q2 32 14 60', vg(4, 60, '#c89a60', '#6a4020'), 4.5); L('M14 4V60', '#efe4cf', 1.2);
    Z(36, 34, 0.86, D.hippogriff);
    S('M10 34L22 30L22 38Z', '#d0c8b0', 1.2); L('M6 34H24', '#8a5a2a', 2);
  };
  D.leak = () => { // an enemy slipping past an open gate
    S(rrP(4, 14, 10, 46, 2), vg(14, 60, '#a8a090', '#6a6458'), 2); S(rrP(2, 10, 14, 7, 2), '#c8c0b0', 1.6);
    S(rrP(50, 14, 10, 46, 2), vg(14, 60, '#a8a090', '#6a6458'), 2); S(rrP(48, 10, 14, 7, 2), '#c8c0b0', 1.6);
    L('M14 22L24 28M14 52L24 50M24 28V50M19 25V51', '#3a3440', 2.6); // the gate leaf swung open
    S('M30 58Q28 40 34 30Q36 22 42 22Q48 24 48 32Q52 44 50 58Z', vg(22, 58, '#3a3448', '#14101c'), 2); // hooded figure
    E(41, 30, 3.5, 2.5, 0, '#0a0810', 0); O(39.5, 30, 1, '#ff5a3a', 0); O(43, 30, 1, '#ff5a3a', 0);
    S('M34 6H52V0L64 10L52 20V14H34Z', vg(0, 20, '#ff9a8a', '#e04a3a', '#9a1a12'), 1.8); // the way it went
  };
  D.meter = () => { // a damage gauge: a dial with a red-gold scale and a needle
    S('M4 46A28 28 0 0 1 60 46Z', vg(18, 46, '#3a3048', '#1a1426'), 2);
    c.lineCap = 'butt';
    const seg = [['#58c050', Math.PI, Math.PI * 1.33], ['#f0c850', Math.PI * 1.33, Math.PI * 1.67], ['#e04a3a', Math.PI * 1.67, TAU]];
    for (const [col, a0, a1] of seg) { c.strokeStyle = col; c.lineWidth = 6; c.beginPath(); c.arc(32, 46, 22, a0 + 0.04, a1 - 0.04); c.stroke(); }
    for (let i = 0; i <= 6; i++) { const a = Math.PI + i * Math.PI / 6; L(`M${32 + Math.cos(a) * 14} ${46 + Math.sin(a) * 14}L${32 + Math.cos(a) * 17} ${46 + Math.sin(a) * 17}`, '#efe4cf', 1.4); }
    const na = Math.PI * 1.78;
    L(`M32 46L${32 + Math.cos(na) * 24} ${46 + Math.sin(na) * 24}`, INK, 5); L(`M32 46L${32 + Math.cos(na) * 24} ${46 + Math.sin(na) * 24}`, '#fff4c0', 2.4);
    O(32, 46, 5, GOLD(), 1.6);
    S(rrP(10, 50, 44, 8, 3), vg(50, 58, '#f0c850', '#a8761c'), 1.6);
  };
  D.newmark = () => { // an "ÚJ" ribbon badge
    S('M2 22H14L10 32L14 42H2Z', '#8a1a22', 1.6); S('M62 22H50L54 32L50 42H62Z', '#8a1a22', 1.6); // ribbon tails
    S(rrP(8, 16, 48, 32, 5), vg(16, 48, '#ff6a5a', '#d02a2a', '#8a1018'), 2.2);
    L('M12 20H52', 'rgba(255,255,255,.35)', 1.6);
    c.save(); c.font = 'bold 25px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = '#5a0a10'; c.lineJoin = 'round'; c.strokeText('ÚJ', 32, 34); c.fillStyle = '#fff6dc'; c.fillText('ÚJ', 32, 34);
    c.restore();
    sparkle(55, 12, 6, '#fffbe0');
  };

  /* ---------- v1.5: feat relics, letters and the Chocolate Frog album (SPEC-v15.md) ---------- */
  function pentaP(cx, cy, r) { // a regular pentagon, point up (the Chocolate Frog box)
    const p = new Path2D();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + i * TAU / 5, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i) p.lineTo(x, y); else p.moveTo(x, y);
    }
    p.closePath(); return p;
  }
  D.cloak = () => { // the Invisibility Cloak: silvery folds that fade into the air
    G(32, 34, 30, 'rgba(190,220,255,1)', 0.55);
    const body = 'M32 4Q45 4 47 16Q49 27 56 40Q62 52 58 60Q46 55 40 60Q34 55 28 60Q20 55 12 60Q3 53 8 41Q16 28 17 16Q19 4 32 4Z';
    S(body, vg(4, 60, '#f4f8ff', '#b4c4e0', '#5a6a90'), 2);
    c.save(); c.clip(P(body));
    c.globalAlpha = 0.45;
    for (let i = 0; i < 5; i++) L(`M${-6 + i * 16} 64L${22 + i * 16} 0`, '#ffffff', 3); // shimmer bands
    c.globalAlpha = 0.5; c.fillStyle = '#0d1226'; c.fillRect(0, 50, 64, 14); // the lower edge vanishes
    c.restore();
    S('M24 17Q32 9 40 17Q39 27 32 30Q25 27 24 17Z', vg(10, 30, '#2a3050', '#0c1020'), 1.4); // hood opening
    L('M24 34Q21 46 19 57M40 34Q43 46 45 57M32 32V58', 'rgba(60,70,110,.55)', 1.8);
    HL(22, 22, 3, 8, 0.3, 0.55);
    sparkle(51, 11, 6, '#ffffff'); sparkle(10, 30, 4, '#e8f4ff'); sparkle(54, 46, 4, '#e8f4ff');
  };
  D.res_stone = () => { // the Resurrection Stone set in Marvolo Gaunt's ring
    G(32, 26, 26, 'rgba(150,180,255,1)', 0.45);
    S(ellP(32, 46, 20, 11, 0), null, 7, INK);
    S(ellP(32, 46, 20, 11, 0), null, 4, vg(35, 57, '#fff4c0', '#d8a83a', '#8a5e14'));
    S(rrP(23, 34, 18, 8, 3), GOLD(), 1.6); // the setting
    E(32, 23, 14, 16, 0, rg(32, 23, 18, '#6a6a7a', '#262630', '#08080e'), 2.2);
    const m = 'rgba(215,228,255,.85)';
    L('M32 11L43 31H21Z', m, 1.6); O(32, 24.5, 5.6, null, 1.4, m); L('M32 11V31', m, 1.6); // the sign, faintly scratched
    HL(26, 16, 2.6, 5, 0.4, 0.5);
  };
  D.pensieve = () => { // a shallow stone basin of silvery memories
    G(32, 18, 24, 'rgba(200,230,255,1)', 0.75);
    S('M8 28H56Q54 43 40 47L43 58H21L24 47Q10 43 8 28Z', vg(28, 58, '#d0c8b8', '#7a7466', '#454034'), 2);
    L('M14 35L18 39M22 38L25 42M50 35L46 39M42 38L39 42', 'rgba(40,34,26,.6)', 1.4); // carved runes
    S(rrP(18, 56, 28, 5, 2), vg(56, 61, '#a8a090', '#5a5448'), 1.6);
    E(32, 28, 24, 7, 0, vg(21, 35, '#b8b0a0', '#7a7466'), 2);
    E(32, 28, 20, 4.6, 0, rg(32, 28, 20, '#ffffff', '#c4e2ff', '#6a90c8'), 1);
    L('M20 28Q30 24 40 27Q36 31 27 29', 'rgba(255,255,255,.9)', 1.4);
    L('M31 25Q26 17 32 12Q38 7 34 2', 'rgba(232,246,255,.9)', 2.4); // a memory rising
    sparkle(44, 12, 5, '#ffffff');
  };
  D.deluminator = () => { // a silver lighter-like device; a captured light floats above it
    G(45, 11, 18, 'rgba(255,236,160,1)', 0.95);
    S(rrP(21, 18, 22, 42, 6), vg(18, 60, '#ffffff', '#c8d0dc', '#646e84'), 2);
    S(rrP(19, 12, 26, 10, 4), SILVER(), 2);
    L('M21 22H43', '#4a5468', 1.6);
    L('M26 32H38M26 38H38M26 44H38', 'rgba(70,80,104,.55)', 1.4);
    O(32, 52, 3, '#8a94a8', 1.2);
    HL(26, 34, 2, 11, 0, 0.6);
    O(46, 9, 5, rg(46, 9, 6, '#ffffff', '#fff2b0', '#f0c850'), 0);
    sparkle(54, 4, 5, '#fffbe0');
  };
  D.firebolt = () => R(32, 32, -0.55, () => { // a racing broom with a streamlined tail
    G(50, 32, 18, 'rgba(255,150,60,1)', 0.55);
    L('M50 22H62M48 42H60', 'rgba(255,190,100,.9)', 2.2); // speed streaks behind the tail
    S('M40 25L60 19Q55 32 60 45L40 39Z', vg(19, 45, '#f0c070', '#b06a28', '#6a3a14'), 1.8);
    L('M42 28L58 23M42 32L57 32M42 36L58 41', 'rgba(90,50,16,.75)', 1.2);
    S('M3 29.5H41Q45 29.5 45 32Q45 34.5 41 34.5H3Q1 32 3 29.5Z', vg(29, 35, '#c07040', '#6a2a12', '#3a140a'), 1.6);
    S(rrP(37, 26.5, 6, 11, 2), GOLD(), 1.3); // gold band
    L('M8 31H28', 'rgba(255,240,200,.55)', 1.2);
    text('7', 18, 32.6, 6, '#f0c850');
  });
  D.gringotts_key = () => R(32, 32, -0.75, () => { // a small golden vault key
    G(18, 32, 18, 'rgba(255,220,120,1)', 0.5);
    O(16, 32, 12, GOLD(), 2.2);
    O(16, 32, 5, '#3a2a10', 1.4);
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6; O(16 + Math.cos(a) * 9, 32 + Math.sin(a) * 9, 1.3, '#fff4c0', 0); }
    S(rrP(27, 29, 32, 6, 2), GOLD(), 2);
    S('M47 34H52V45H47Z M54 34H59V41H54Z', GOLD(), 1.8);
    HL(12, 26, 4, 2, -0.6, 0.6);
  });
  D.seal = () => { // a red wax seal (the letter screen lays a crest over it)
    S(blobP(32, 32, 26, 2.4, 9, 0.4), rg(32, 32, 30, '#ee6a5a', '#b0161e', '#5a0a10'), 2);
    O(32, 32, 18, null, 2.2, 'rgba(70,0,10,.6)');
    O(32, 32, 18, rg(32, 32, 20, '#d8323a', '#9a1018'), 0);
    HL(23, 21, 6, 3, -0.6, 0.4);
  };
  D.frogbox = () => { // the pentagonal Chocolate Frog box
    G(32, 34, 30, 'rgba(200,140,255,1)', 0.4);
    S(pentaP(32, 35, 29), vg(6, 62, '#8a4ab0', '#4a1e70', '#2a0e44'), 2.2);
    S(pentaP(32, 35, 23), null, 1.6, '#e8c46a');
    E(32, 41, 12, 8, 0, vg(33, 49, '#a8683a', '#5a3014'), 1.6); // the frog
    O(26, 33, 4, '#8a5028', 1.2); O(38, 33, 4, '#8a5028', 1.2);
    O(26, 32.4, 1.7, '#fff', 0); O(38, 32.4, 1.7, '#fff', 0);
    L('M27 43Q32 46 37 43', '#3a1e0c', 1.4);
    sparkle(32, 15, 5, '#ffe9a0');
    HL(18, 26, 3, 7, 0.6, 0.35);
  };
  D.snitch = () => { // the Golden Snitch
    G(32, 34, 24, 'rgba(255,220,90,1)', 0.6);
    const wing = 'M22 31Q10 16 2 21Q7 27 4 32Q8 30 9 35Q15 33 22 35Z';
    S(wing, vg(16, 36, '#ffffff', '#d6deea', '#8090a8'), 1.4);
    R(32, 32, 0, () => { c.save(); c.translate(64, 0); c.scale(-1, 1); S(wing, vg(16, 36, '#ffffff', '#d6deea', '#8090a8'), 1.4); c.restore(); });
    L('M6 24L19 31M5 29L19 33', 'rgba(110,120,150,.7)', 1);
    O(32, 35, 12, rg(32, 35, 14, '#fff6c8', '#f2c94e', '#a8761c'), 2);
    L('M22 33Q32 29 42 33', 'rgba(120,80,10,.8)', 1.2);
    HL(27, 30, 3.5, 2.2, -0.5, 0.65);
  };
  D.card_set = () => { // a fanned stack of three collector cards
    R(32, 34, -0.35, () => S(rrP(14, 10, 26, 38, 3), vg(10, 48, '#8fc0ff', '#3a5a9a'), 1.8));
    R(32, 34, 0.35, () => S(rrP(24, 10, 26, 38, 3), vg(10, 48, '#c8a878', '#6a4a24'), 1.8));
    S(rrP(19, 14, 26, 40, 3), vg(14, 54, '#fff4c0', '#f0c850', '#a8761c'), 2);
    S(rrP(23, 18, 18, 24, 2), vg(18, 42, '#4a2a6a', '#1a0e2a'), 1.2);
    O(32, 27, 4, '#f3e6c4', 0); S('M25 42Q32 31 39 42Z', '#f3e6c4', 0);
    S(rrP(22, 45, 20, 5, 1.5), '#f3e6c4', 1);
  };

  /* ---------- v2.0 campaign (js/campaign-ui.js): boss marker, creatures, chapter crests ---------- */
  /** Runs an icon painter scaled by s around the centre, shifted by (dx, dy). */
  function emb(fn, s, dx, dy) { c.save(); c.translate(32 + (dx || 0), 32 + (dy || 0)); c.scale(s, s); c.translate(-32, -32); fn(); c.restore(); }
  D.boss_skull = () => { // the boss level marker: a horned skull in a red glow
    G(32, 34, 32, 'rgba(255,70,40,1)', 0.75);
    S('M14 22Q6 14 6 2Q14 10 22 14Z', vg(2, 22, '#fff0d0', '#c8b088', '#6a5a40'), 2);
    S('M50 22Q58 14 58 2Q50 10 42 14Z', vg(2, 22, '#fff0d0', '#c8b088', '#6a5a40'), 2);
    emb(D.skull, 0.86, 0, 4);
    O(23, 32.5, 2.2, '#ff5a3a', 0); O(41, 32.5, 2.2, '#ff5a3a', 0);
  };
  function dogHead(cx, cy, s, flip) {
    c.save(); c.translate(cx, cy); c.scale(flip ? -s : s, s);
    S('M-11 -6L-14 -20L-4 -12Z', vg(-20, -6, '#8a5a30', '#4a2c14'), 1.6); // ear
    S('M4 -12L12 -20L11 -6Z', vg(-20, -6, '#8a5a30', '#4a2c14'), 1.6);
    E(0, 0, 13, 12, 0, rg(0, 0, 14, '#c88a50', '#9a6030', '#5a3414'), 1.8);
    E(3, 7, 8.5, 6, 0.15, vg(1, 13, '#d8a070', '#8a5a30'), 1.6); // snout
    E(6, 4.5, 3, 2.2, 0, INK, 0); // nose
    S('M-2 11Q4 14 10 10L8 13Q3 15 -1 13Z', '#f4f0e0', 1); // teeth
    O(-4, -3, 2.4, '#ffd040', 1.2); O(-4, -3, 1, INK, 0);
    HL(-6, -7, 3, 1.6, -0.5, 0.45);
    c.restore();
  }
  D.dog3 = () => { // Bolyhoska, the three-headed dog
    G(32, 36, 30, 'rgba(255,190,90,1)', 0.35);
    S('M10 60Q8 40 20 34H44Q56 40 54 60Z', vg(34, 60, '#a86e3a', '#6a4020', '#3a2010'), 2);
    dogHead(15, 28, 0.82, false);
    dogHead(49, 28, 0.82, true);
    dogHead(32, 22, 0.95, false);
  };
  D.dragon = () => { // a horned dragon head breathing fire (Magyar mennydörgő)
    G(54, 48, 18, 'rgba(255,140,40,1)', 0.8);
    S('M50 44Q58 40 62 46Q58 50 62 56Q54 52 50 54Z', vg(40, 56, '#fff4a0', '#ff9a30', '#d03a10'), 1.4);
    S('M6 58Q4 34 16 22L14 8L24 18Q30 14 36 16L40 6L42 20Q52 26 54 38L50 46Q44 50 36 48L30 58Z', vg(6, 58, '#5a6a3a', '#2e3a1e', '#141a0c'), 2.2);
    S('M36 48Q44 50 50 46L48 52Q42 56 34 54Z', '#2a1a10', 1.4);
    L('M24 24L30 30M18 32L24 36', 'rgba(150,170,110,.6)', 2);
    S('M36 28Q42 26 44 32Q40 34 36 31Z', '#ffd040', 1.4); O(40, 30, 1.2, INK, 0);
    S('M38 50L40 54L42 50Z M44 49L46 53L47 48Z', '#f4f0e0', 0.8);
    HL(20, 30, 4, 2, -0.8, 0.3);
  };
  D.squid = () => { // the giant squid of the Black Lake
    G(32, 30, 30, 'rgba(120,200,255,1)', 0.35);
    const arm = (d, col) => L(d, col, 6);
    for (const d of ['M22 38Q10 48 14 58', 'M28 40Q24 52 30 60', 'M36 40Q40 52 34 60', 'M42 38Q54 48 50 58', 'M18 34Q4 38 6 50', 'M46 34Q60 38 58 50']) { arm(d, '#3a1420'); }
    for (const d of ['M22 38Q10 48 14 58', 'M28 40Q24 52 30 60', 'M36 40Q40 52 34 60', 'M42 38Q54 48 50 58', 'M18 34Q4 38 6 50', 'M46 34Q60 38 58 50']) L(d, '#c05a6a', 3.6);
    S('M32 4Q48 10 46 30Q44 40 32 42Q20 40 18 30Q16 10 32 4Z', vg(4, 42, '#e88a90', '#b04a5a', '#5a1a2a'), 2.2);
    O(26, 30, 4, '#fff6d0', 1.4); O(38, 30, 4, '#fff6d0', 1.4); O(26, 30, 1.8, INK, 0); O(38, 30, 1.8, INK, 0);
    HL(26, 14, 4, 2, -0.6, 0.45);
  };
  // Chapter crest: a heraldic shield in the chapter colours with a gold rim and an emblem
  function crest(top, bot, emblem, s, dy) {
    const sh = 'M32 3L57 11Q58 42 32 61Q6 42 7 11Z';
    S(sh, vg(3, 61, top, bot), 0);
    c.save(); c.clip(P(sh)); c.fillStyle = 'rgba(255,255,255,.13)'; c.fillRect(0, 0, 32, 64);
    emb(emblem, s || 0.6, 0, dy == null ? 1 : dy); c.restore();
    S(sh, null, 3.6, '#e8c46a'); S(sh, null, 1.3, INK);
  }
  const waves = () => { // lake emblem: moon and rolling waves
    O(42, 18, 7, vg(11, 25, '#ffffff', '#d8e4f0'), 1.4);
    for (let i = 0; i < 3; i++) { L(`M6 ${34 + i * 9}Q14 ${29 + i * 9} 22 ${34 + i * 9}T38 ${34 + i * 9}T54 ${34 + i * 9}T62 ${34 + i * 9}`, i ? '#7ab8e8' : '#cfe8ff', 4); }
  };
  const monogram = () => { text('M', 32, 34, 38, '#e8eef6'); L('M14 52H50', '#c8d0dc', 3); };
  D.crest_hogsmeade = () => crest('#7a3a2a', '#3a1610', D.home, 0.62);
  D.crest_forest = () => crest('#2e5a2a', '#122a10', D.tree, 0.66);
  D.crest_lake = () => crest('#2a4a7a', '#0e1e3a', waves, 0.8, 2);
  D.crest_chamber = () => crest('#2a5a4a', '#0c2a20', D.snake, 0.66);
  D.crest_ministry = () => crest('#3a3a6a', '#16162e', D.scales, 0.62);
  D.crest_manor = () => crest('#2a4a3a', '#0e1a14', monogram, 0.9, 2);
  D.crest_battle = () => crest('#7a2a2a', '#2a0c0c', D.castle, 0.62);
  D.crest_dog = () => crest('#8a6a2a', '#3a2610', D.dog3, 0.66);
  D.crest_spider = () => crest('#3a3a3a', '#121212', D.spider, 0.66);
  D.crest_dragon = () => crest('#8a3a1a', '#2a0e06', D.dragon, 0.66);
  // Difficulty badges: the laurel wreath (Nehéz win) and the Dark Mark wax seal (Legendás win)
  D.laurel = () => {
    G(32, 34, 28, 'rgba(255,215,90,1)', 0.45);
    const leaf = (x, y, a) => R(x, y, a, () => S(ellP(x, y, 6, 2.7, 0), vg(y - 3, y + 3, '#fff2b0', '#e0b440', '#8a6018'), 1.2));
    for (const side of [-1, 1]) {
      // branch: an arc around (32, 33), from the bottom knot up to the top; leaves follow its tangent
      const pt = a => [32 + side * Math.cos(a) * 22, 33 + Math.sin(a) * 22];
      const p = new Path2D(); for (let i = 0; i <= 12; i++) { const q = pt(1.35 - i / 12 * 2.55); if (i) p.lineTo(q[0], q[1]); else p.moveTo(q[0], q[1]); }
      L(p, '#8a6018', 2.4);
      for (let i = 0; i < 7; i++) {
        const a = 1.15 - i / 6 * 2.3, q = pt(a), tang = side > 0 ? a - Math.PI / 2 : Math.PI / 2 - a + Math.PI;
        leaf(q[0] + side * Math.cos(a) * 3.2, q[1] + Math.sin(a) * 3.2, tang + side * 0.45);
        leaf(q[0] - side * Math.cos(a) * 3, q[1] - Math.sin(a) * 3, tang - side * 0.45);
      }
    }
    S('M26 55L32 51L38 55L36 61L32 58L28 61Z', vg(51, 61, '#e05050', '#8a1a1a'), 1.3); // ribbon knot
    HL(18, 22, 3, 1.4, -0.8, 0.5);
  };
  D.dark_seal = () => {
    G(32, 34, 30, 'rgba(120,255,140,1)', 0.35);
    S(blobP(32, 33, 25, 2.2, 11, 0.4), rg(32, 33, 27, '#5a5a62', '#26262c', '#0c0c10'), 2.2); // wax
    O(32, 33, 18.5, null, 1.4, 'rgba(140,140,150,.55)');
    emb(D.skull, 0.5, 0, -3);
    const snake = 'M32 37C40 39 39 44 32 45C25 46 25 50 30 51.5';
    L(snake, '#0c1a10', 5.4); L(snake, '#8ae09a', 3.2); // the snake coming out of the skull's mouth
    E(32, 51.5, 3.4, 2.3, 0.1, '#8ae09a', 1.2); O(33, 51, 0.7, INK, 0);
    HL(22, 20, 4, 2, -0.7, 0.3);
  };

  /* ================= rendering and caches ================= */
  const BUCKETS = [12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 128, 160, 192, 256];
  const sprites = new Map(), urls = new Map(), warned = {};
  const mk = n => { const cv = document.createElement('canvas'); cv.width = cv.height = n; return cv; };
  function resolve(name) {
    if (D[name]) return name;
    const n = fromEmoji(name);
    if (n) return n;
    if (!warned[name]) { warned[name] = 1; try { console.warn('ICON: unknown icon', name); } catch (e) { /* no console */ } }
    return 'spark';
  }
  function render(name, px) {
    const art = mk(px), glow = mk(px), out = mk(px);
    c = art.getContext('2d'); gl = glow.getContext('2d');
    const s = px / 64;
    c.scale(s, s); gl.scale(s, s);
    // a little inset so the outline halo never touches the sprite edge
    c.translate(32, 32); c.scale(0.92, 0.92); c.translate(-32, -32);
    gl.translate(32, 32); gl.scale(0.92, 0.92); gl.translate(-32, -32);
    try { D[name](); } catch (err) { try { console.error('ICON draw failed', name, err); } catch (e) { /* ignore */ } }
    c = gl = null;
    // dark silhouette of the art layer -> outline halo
    const sil = mk(px), sg = sil.getContext('2d');
    sg.drawImage(art, 0, 0); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = INK; sg.fillRect(0, 0, px, px);
    const g = out.getContext('2d'), o = Math.max(0.8, px / 40);
    g.drawImage(glow, 0, 0);
    g.globalAlpha = 0.95;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.drawImage(sil, Math.cos(a) * o, Math.sin(a) * o); }
    g.globalAlpha = 1;
    g.drawImage(art, 0, 0);
    return out;
  }
  function sprite(name, px) {
    const key = name + '@' + px;
    let s = sprites.get(key);
    if (!s) { s = render(name, px); sprites.set(key, s); }
    return s;
  }
  function bucket(px) { for (const b of BUCKETS) if (px <= b) return b; return 256; }

  /** Draws the icon centred on (x, y); `size` is in the context's current user units. */
  function draw(ctx, name, x, y, size) {
    const n = resolve(name);
    let sc = 1;
    try { const t = ctx.getTransform(); sc = Math.hypot(t.a, t.b) || 1; } catch (e) { /* old browsers: assume 1 */ }
    const px = bucket(Math.ceil(size * sc));
    ctx.drawImage(sprite(n, px), x - size / 2, y - size / 2, size, size);
  }
  function url(name, size) {
    const n = resolve(name), sz = Math.round(size || 32), key = n + '@' + sz;
    let u = urls.get(key);
    if (!u) { u = sprite(n, Math.min(256, sz * 2)).toDataURL(); urls.set(key, u); }
    return u;
  }
  function html(name, size, extraClass) {
    const sz = Math.round(size || 18);
    return `<img class="icx${extraClass ? ' ' + extraClass : ''}" src="${url(name, sz)}" width="${sz}" height="${sz}" alt="" draggable="false">`;
  }
  function fromEmoji(str) {
    if (str == null) return null;
    const s = String(str).trim();
    if (EMOJI[s]) return EMOJI[s];
    const bare = s.replace(/️/g, '');
    for (const k in EMOJI) if (k.replace(/️/g, '') === bare) return EMOJI[k];
    return null;
  }

  /* ---------- safety net for leftover emoji in HTML ---------- */
  let scrubRe = null;
  function scrubRegex() {
    if (scrubRe) return scrubRe;
    const keys = Object.keys(EMOJI).map(k => k.replace(/️/g, '')).sort((a, b) => b.length - a.length);
    const esc = k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    scrubRe = new RegExp('(?:' + keys.map(esc).join('|') + ')\\uFE0F?', 'gu');
    return scrubRe;
  }
  /** Replaces emoji characters in the text nodes under `root` with icon images (for leftovers only). */
  function scrubDom(root) {
    if (!root || typeof document === 'undefined') return 0;
    const re = scrubRegex(), nodes = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentNode && /^(SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(n.parentNode.nodeName)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    while (w.nextNode()) { re.lastIndex = 0; if (re.test(w.currentNode.nodeValue)) nodes.push(w.currentNode); }
    let count = 0;
    for (const tn of nodes) {
      const s = tn.nodeValue, frag = document.createDocumentFragment();
      let last = 0, m;
      const fs = parseFloat(getComputedStyle(tn.parentNode).fontSize) || 16, sz = Math.round(fs * 1.1);
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        if (m.index > last) frag.appendChild(document.createTextNode(s.slice(last, m.index)));
        const img = document.createElement('img');
        img.className = 'icx'; img.alt = ''; img.width = img.height = sz; img.src = url(fromEmoji(m[0]) || 'spark', sz);
        frag.appendChild(img); last = m.index + m[0].length; count++;
      }
      if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
      tn.parentNode.replaceChild(frag, tn);
    }
    return count;
  }

  // Inline icons sit on the text baseline like a glyph.
  try {
    const st = document.createElement('style');
    st.textContent = 'img.icx{display:inline-block;vertical-align:-0.2em;object-fit:contain;pointer-events:none;-webkit-user-drag:none;user-select:none}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) { /* no DOM */ }

  return {
    draw, url, html, fromEmoji, scrubDom, EMOJI,
    has: name => !!D[name],
    names: () => Object.keys(D),
  };
})();
