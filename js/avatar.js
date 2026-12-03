'use strict';
/*
 * "Roxfort védelmezője": the procedural wizard in the centre of the skill-tree sky.
 * AVATAR.draw(ctx, x, y, scale, time, invest, fx)
 *   (x, y)  the feet; the figure is ~100 * scale px tall, drawn upwards
 *   time    seconds (idle animation: breathing, robe sway, blinking, wand sparkle)
 *   invest  points spent per branch { gr, ho, hu, ma, fo, ds, ka } (META.invest())
 *   fx      optional { raise: 0..1 (wand raised), burst: { t: 0..1, color } (purchase burst) }
 * The look follows the investment: robe lining / aura of the dominant branch, scarf of the leading house, and items at
 * thresholds (T1 6, T2 16, T3 42 points in the branch): Griffendél kardja on the back, Hollóhát diadémja, Hugrabug kelyhe,
 * Mardekár serpent emblem, phoenix feather and fire wings, the Dumbledore Serege coin badge, castle pauldrons.
 */
const AVATAR = (() => {
  const TAU = Math.PI * 2;
  const T1 = 6, T2 = 16, T3 = 42;
  const PAL = {
    gr:{ c1:'#a8232a', c2:'#e8b84a', glow:'#ff6a4a' },
    ho:{ c1:'#2a4fa8', c2:'#c9a25e', glow:'#6aa8ff' },
    hu:{ c1:'#e0b02a', c2:'#2a2a2a', glow:'#ffd84a' },
    ma:{ c1:'#1d7a45', c2:'#c8d0d8', glow:'#4fe08a' },
    fo:{ c1:'#d8641a', c2:'#ffd27a', glow:'#ff9a3a' },
    ds:{ c1:'#8fb4e0', c2:'#e8f4ff', glow:'#cfe6ff' },
    ka:{ c1:'#3a9e98', c2:'#b8c6d0', glow:'#5ec8c0' },
  };
  const HOUSES = ['gr', 'ho', 'hu', 'ma'];

  // Cached soft glow sprite per colour (no per-frame gradients).
  const glowCache = {};
  function glowSprite(color) {
    if (glowCache[color]) return glowCache[color];
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, 128, 128);
    glowCache[color] = c; return c;
  }
  function glow(g, x, y, r, color, a) {
    if (r <= 0 || a <= 0) return;
    g.globalAlpha = Math.min(1, a); g.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2); g.globalAlpha = 1;
  }
  function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, TAU); g.fill(); }
  function star4(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * 0.28 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.fill();
  }
  const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

  function look(invest) {
    const inv = invest || {};
    const get = k => inv[k] || 0;
    let dom = null, best = 0, total = 0;
    for (const k of Object.keys(PAL)) { total += get(k); if (get(k) > best) { best = get(k); dom = k; } }
    let house = null, hb = 2;
    for (const k of HOUSES) if (get(k) > hb) { hb = get(k); house = k; }
    return { get, dom, total, house };
  }

  /* ---------- Parts (unit space: feet at 0,0; head centre at 0,-80) ---------- */
  function drawWings(g, t, lvl) {
    const big = lvl >= T3 ? 1.35 : 1;
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        // feathers fan out from the shoulder blade, from nearly horizontal (i = 0) to steeply upwards (i = 5)
        const ang = 0.15 + i * 0.24, len = (30 + i * 4 + Math.sin(t * 7 + i * 1.7) * 4) * big;
        const bx = side * 6, by = -66;
        const tx = bx + side * Math.cos(ang) * len, ty = by - Math.sin(ang) * len * 0.85 + 10;
        g.fillStyle = i % 2 ? 'rgba(255,140,40,.55)' : 'rgba(255,200,90,.5)';
        g.beginPath(); g.moveTo(bx, by);
        g.quadraticCurveTo((bx + tx) / 2 + side * 4, (by + ty) / 2 - 10, tx, ty);
        g.quadraticCurveTo((bx + tx) / 2 + side * 2, (by + ty) / 2 + 6, bx, by + 8);
        g.fill();
      }
    }
    g.restore();
    glow(g, 0, -62, 60 * big, '#ff8a2a', 0.35 + 0.1 * Math.sin(t * 5));
  }

  function drawBackSword(g, t, lvl) {
    g.save(); g.translate(-15, -86); g.rotate(-0.62);
    if (lvl >= T3) glow(g, 0, 20, 30, '#ff5a3a', 0.35 + 0.1 * Math.sin(t * 3));
    g.fillStyle = '#cfd6de'; g.fillRect(-1.6, 6, 3.2, 52);           // blade
    g.fillStyle = '#9aa4b0'; g.fillRect(-0.4, 6, 0.8, 50);
    g.fillStyle = '#d9a83a'; g.fillRect(-7, 4, 14, 3);               // crossguard
    g.fillStyle = '#6b3d1a'; g.fillRect(-1.6, -6, 3.2, 10);           // grip
    g.fillStyle = '#d9a83a'; circle(g, 0, -7.5, 2.6);                // pommel
    g.fillStyle = '#e0222a'; circle(g, 0, -7.5, 1.4);                // ruby
    g.fillStyle = '#e0222a'; circle(g, -4.5, 5.5, 1); circle(g, 4.5, 5.5, 1);
    g.restore();
  }

  function drawCup(g, t, lvl) {
    const y = -44 + Math.sin(t * 1.8) * 2.5, x = -30;
    glow(g, x, y - 3, lvl >= T3 ? 26 : 18, '#ffd84a', 0.55 + 0.15 * Math.sin(t * 2.4));
    g.fillStyle = '#e8b830';
    g.beginPath(); g.moveTo(x - 6, y - 9); g.lineTo(x + 6, y - 9); g.quadraticCurveTo(x + 6, y - 1, x + 1.5, y); g.lineTo(x - 1.5, y);
    g.quadraticCurveTo(x - 6, y - 1, x - 6, y - 9); g.fill();
    g.fillRect(x - 1, y, 2, 4); g.fillRect(x - 4, y + 4, 8, 1.8);
    g.strokeStyle = '#e8b830'; g.lineWidth = 1.3;
    g.beginPath(); g.arc(x - 6.5, y - 6, 2.5, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
    g.beginPath(); g.arc(x + 6.5, y - 6, 2.5, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
    g.fillStyle = '#7a5410'; circle(g, x, y - 5.5, 1.6); // badger engraving
    if (lvl >= T3) {
      g.fillStyle = '#fff3b0';
      for (let i = 0; i < 3; i++) { const p = (t * 0.7 + i / 3) % 1; g.globalAlpha = 1 - p; star4(g, x + Math.sin(i * 2.1 + t) * 7, y - 10 - p * 14, 1.6); }
      g.globalAlpha = 1;
    }
  }

  function drawRobe(g, t, L) {
    const sway = k => Math.sin(t * 1.6 + k) * 1.8;
    const lining = L.dom ? PAL[L.dom].c1 : '#5a4a3a';
    // back of the robe (darker), then the front panels
    g.fillStyle = '#100d16';
    g.beginPath(); g.moveTo(-13, -66); g.lineTo(13, -66); g.lineTo(23 + sway(1), -3); g.lineTo(-23 + sway(0), -3); g.closePath(); g.fill();
    g.fillStyle = lining; // inner lining / jumper visible in the opening
    g.beginPath(); g.moveTo(-4, -64); g.lineTo(4, -64); g.lineTo(7 + sway(2) * 0.5, -4); g.lineTo(-7 + sway(2) * 0.5, -4); g.closePath(); g.fill();
    g.fillStyle = '#1d1826';
    g.beginPath(); g.moveTo(-13, -66); g.lineTo(-3, -64); g.lineTo(-6 + sway(2) * 0.5, -3);
    g.quadraticCurveTo(-14, -1 + sway(3) * 0.4, -22 + sway(0), -3); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(13, -66); g.lineTo(3, -64); g.lineTo(6 + sway(2) * 0.5, -3);
    g.quadraticCurveTo(14, -1 + sway(4) * 0.4, 22 + sway(1), -3); g.closePath(); g.fill();
    // hem trim in the dominant colour
    g.strokeStyle = L.dom ? PAL[L.dom].c2 : '#6a5a48'; g.lineWidth = 1.2; g.globalAlpha = 0.8;
    g.beginPath(); g.moveTo(-22 + sway(0), -3); g.quadraticCurveTo(-14, -1 + sway(3) * 0.4, -6 + sway(2) * 0.5, -3); g.stroke();
    g.beginPath(); g.moveTo(22 + sway(1), -3); g.quadraticCurveTo(14, -1 + sway(4) * 0.4, 6 + sway(2) * 0.5, -3); g.stroke();
    // v2.1: cloth folds (flat dark strokes), a cool rim light on the lit side and a white collar in the opening
    g.strokeStyle = '#0c0a12'; g.lineWidth = 1; g.globalAlpha = 0.85;
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(s * 8, -58); g.quadraticCurveTo(s * 11, -30, s * 13 + sway(s + 2) * 0.7, -5); g.stroke();
      g.beginPath(); g.moveTo(s * 11, -50); g.quadraticCurveTo(s * 15, -28, s * 18 + sway(s + 3) * 0.8, -5); g.stroke();
    }
    g.strokeStyle = '#6a6488'; g.lineWidth = 1.1; g.globalAlpha = 0.55;
    g.beginPath(); g.moveTo(13, -65); g.lineTo(22.5 + sway(1), -4); g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = '#e8e4da';
    g.beginPath(); g.moveTo(-4.5, -66); g.lineTo(0, -60); g.lineTo(4.5, -66); g.lineTo(2.5, -66); g.lineTo(0, -62.5); g.lineTo(-2.5, -66); g.closePath(); g.fill();
  }

  function drawScarf(g, t, L) {
    const p = L.house ? PAL[L.house] : { c1:'#8a7f70', c2:'#d8cfbf' };
    const s2 = L.house === 'hu' ? '#2a2a2a' : p.c2;
    g.fillStyle = p.c1;
    g.beginPath(); g.ellipse(0, -66, 10, 3.6, 0, 0, TAU); g.fill();
    // hanging tail with stripes, swaying
    const sw = Math.sin(t * 1.9) * 1.6;
    for (let i = 0; i < 6; i++) {
      g.fillStyle = i % 2 ? s2 : p.c1;
      const y0 = -65 + i * 4.5, x0 = -6 + sw * (i / 6);
      g.beginPath(); g.moveTo(x0 - 2.6, y0); g.lineTo(x0 + 2.6, y0); g.lineTo(x0 + 2.6 + sw * 0.15, y0 + 4.6); g.lineTo(x0 - 2.6 + sw * 0.15, y0 + 4.6); g.fill();
    }
    g.fillStyle = s2; g.fillRect(-9 + sw, -38.4, 1, 2.4); g.fillRect(-6.5 + sw, -38.4, 1, 2.4); g.fillRect(-4 + sw, -38.4, 1, 2.4); // fringe
  }

  function drawSerpent(g, t, lvl) {
    const x = 7, y = -52;
    if (lvl >= T3) glow(g, x, y, 12, '#4fe08a', 0.5 + 0.15 * Math.sin(t * 2));
    g.fillStyle = '#c8d0d8'; circle(g, x, y, 4.2);
    g.strokeStyle = '#1d9a55'; g.lineWidth = 1.4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x - 1.6, y + 3); g.bezierCurveTo(x + 3, y + 2, x - 3, y - 1, x + 1.4, y - 2.6); g.stroke();
    g.fillStyle = '#1d9a55'; circle(g, x + 1.6, y - 2.8, 1);
  }

  function drawCoin(g, t, lvl) {
    const x = 7, y = -59;
    g.fillStyle = '#c9962a'; circle(g, x, y, 3.4);
    g.fillStyle = '#f2cc5a'; circle(g, x, y, 2.6);
    g.fillStyle = '#9a6e1a'; g.font = 'bold 3.4px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DS', x, y + 0.2);
    const ph = (t % 2.4) / 2.4; // glint sweep
    if (ph < 0.25) { g.fillStyle = 'rgba(255,255,255,.9)'; star4(g, x - 2 + ph * 16, y - 1.5, 2.2); }
    if (lvl >= T3) { // a little silver patronus wisp circling the defender
      const a = t * 1.3, ox = Math.cos(a) * 30, oy = -50 + Math.sin(a) * 9;
      glow(g, ox, oy, 9, '#cfe6ff', 0.7);
      g.fillStyle = '#ffffff'; circle(g, ox, oy, 1.4);
    }
  }

  function drawPauldron(g, side, lvl) {
    g.save(); g.translate(side * 12, -64); g.scale(side, 1);
    g.fillStyle = '#7d8894';
    for (let i = 2; i >= 0; i--) {
      g.fillStyle = i % 2 ? '#8f9aa6' : '#a8b3bd';
      g.beginPath(); g.ellipse(1 + i * 0.8, 1 + i * 2.6, 7 - i * 0.8, 4.2, 0.35, Math.PI, TAU); g.fill();
    }
    g.fillStyle = '#5ec8c0'; if (lvl >= T3) { circle(g, 1, -1.5, 0.9); circle(g, 4, -0.3, 0.9); }
    g.restore();
  }

  function drawHead(g, t, L, blink) {
    const hx = 0, hy = -80;
    g.fillStyle = '#e5b48a'; g.fillRect(-2.5, -72, 5, 4); // neck
    g.fillStyle = '#e8b890'; circle(g, hx - 9, hy + 1.5, 2); circle(g, hx + 9, hy + 1.5, 2); // ears
    g.fillStyle = '#f0c9a0'; circle(g, hx, hy, 9.2);
    g.fillStyle = 'rgba(160,90,60,.22)'; // jaw shade on the far side
    g.beginPath(); g.arc(hx, hy, 9.2, -0.15 * Math.PI, 0.55 * Math.PI); g.quadraticCurveTo(hx + 5, hy + 3, hx + 8.9, hy - 2.4); g.fill();
    // hair: messy dark cap with tufts
    g.fillStyle = '#3a2516';
    g.beginPath(); g.arc(hx, hy - 1, 9.8, Math.PI * 1.02, Math.PI * 1.98); g.lineTo(hx + 9.6, hy + 2);
    g.quadraticCurveTo(hx + 7, hy - 4, hx + 3, hy - 5); g.quadraticCurveTo(hx - 2, hy - 2, hx - 6, hy - 5);
    g.quadraticCurveTo(hx - 8, hy - 2, hx - 9.6, hy + 2); g.closePath(); g.fill();
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(hx - 6 + i * 4, hy - 9.5); g.lineTo(hx - 4 + i * 4 + Math.sin(t * 2 + i) * 0.6, hy - 13); g.lineTo(hx - 2 + i * 4, hy - 9.8); g.fill(); }
    g.strokeStyle = '#6a4630'; g.lineWidth = 0.9; g.globalAlpha = 0.8; // hair sheen
    g.beginPath(); g.arc(hx - 1, hy - 3, 7.4, Math.PI * 1.2, Math.PI * 1.55); g.stroke(); g.globalAlpha = 1;
    g.strokeStyle = '#3a2516'; g.lineWidth = 0.9; // brows
    g.beginPath(); g.moveTo(hx - 5, hy - 1.6); g.lineTo(hx - 1.9, hy - 2); g.moveTo(hx + 1.9, hy - 2); g.lineTo(hx + 5, hy - 1.6); g.stroke();
    g.fillStyle = '#d99a72'; g.beginPath(); g.moveTo(hx, hy + 0.6); g.lineTo(hx + 1.2, hy + 3); g.lineTo(hx - 0.6, hy + 3); g.closePath(); g.fill(); // nose
    // eyes / blink
    g.fillStyle = '#20160e';
    if (blink) { g.fillRect(hx - 4.6, hy + 0.6, 2.6, 0.8); g.fillRect(hx + 2, hy + 0.6, 2.6, 0.8); }
    else { circle(g, hx - 3.3, hy + 1, 1.15); circle(g, hx + 3.3, hy + 1, 1.15); g.fillStyle = '#fff'; circle(g, hx - 2.9, hy + 0.6, 0.35); circle(g, hx + 3.7, hy + 0.6, 0.35); }
    g.strokeStyle = '#a0603a'; g.lineWidth = 0.8; g.beginPath(); g.arc(hx, hy + 4, 2.2, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
    g.fillStyle = 'rgba(230,120,110,.35)'; circle(g, hx - 5.5, hy + 3.5, 1.6); circle(g, hx + 5.5, hy + 3.5, 1.6);
  }

  function drawDiadem(g, t, lvl) {
    const hy = -80;
    g.strokeStyle = '#d8dde6'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(0, hy + 3, 10.3, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
    // little eagle wings either side of the gem
    g.fillStyle = '#d8dde6';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 1.5, hy - 7.4); g.quadraticCurveTo(s * 5, hy - 11, s * 7, hy - 7.6); g.quadraticCurveTo(s * 4, hy - 8.4, s * 1.5, hy - 6.4); g.fill(); }
    if (lvl >= T3) glow(g, 0, hy - 7.5, 9, '#6aa8ff', 0.7 + 0.2 * Math.sin(t * 3));
    g.fillStyle = '#3a6ae8'; g.beginPath(); g.moveTo(0, hy - 10); g.lineTo(2, hy - 7.4); g.lineTo(0, hy - 5); g.lineTo(-2, hy - 7.4); g.fill();
    g.fillStyle = '#bcd4ff'; circle(g, -0.5, hy - 8.2, 0.5);
  }

  function drawFeather(g, t) {
    g.save(); g.translate(8, -86); g.rotate(0.7 + Math.sin(t * 1.5) * 0.06);
    g.fillStyle = '#e0451c';
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(3, -7, 0, -14); g.quadraticCurveTo(-3, -7, 0, 0); g.fill();
    g.fillStyle = '#ffc23a'; g.beginPath(); g.moveTo(0, -6); g.quadraticCurveTo(1.6, -10, 0, -14); g.quadraticCurveTo(-1.6, -10, 0, -6); g.fill();
    g.strokeStyle = '#7a2a10'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(0, 1); g.lineTo(0, -13); g.stroke();
    g.restore();
  }

  // Arm + wand. raise 0 = wand held forward-down, 1 = wand pointing to the sky.
  function drawWandArm(g, t, raise, L) {
    const sx = 11, sy = -63;
    const r = ease(Math.max(0, Math.min(1, raise)));
    const hx = 19 + r * 3, hy = -40 + (-96 + 40) * r + Math.sin(t * 2.1) * 0.6;
    g.strokeStyle = '#1d1826'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + 9 - r * 4, (sy + hy) / 2 + 4 - r * 4, hx, hy); g.stroke();
    g.fillStyle = L.dom ? PAL[L.dom].c1 : '#5a4a3a'; circle(g, hx - (hx - sx) * 0.12, hy - (hy - sy) * 0.12, 3.6); // cuff
    g.fillStyle = '#f0c9a0'; circle(g, hx, hy, 2.8);
    const ang = -0.35 + (-Math.PI / 2 + 0.15 + 0.35) * r; // forward-down -> up
    const wx = hx + Math.cos(ang) * 17, wy = hy + Math.sin(ang) * 17;
    g.strokeStyle = '#5a3a20'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(hx - Math.cos(ang) * 2, hy - Math.sin(ang) * 2); g.lineTo(wx, wy); g.stroke();
    // tip sparkle
    const tipC = L.dom ? PAL[L.dom].glow : '#fff2c0';
    glow(g, wx, wy, 7 + r * 10 + Math.sin(t * 6) * 1.5, tipC, 0.75);
    g.fillStyle = '#ffffff'; star4(g, wx, wy, 2.2 + r * 2.5 + Math.sin(t * 9) * 0.5);
    for (let i = 0; i < 3; i++) {
      const p = (t * 0.9 + i / 3) % 1;
      g.globalAlpha = (1 - p) * 0.9; g.fillStyle = tipC;
      star4(g, wx + Math.sin(i * 2.3 + t * 2) * 4 * p, wy - p * 10, 1.3);
    }
    g.globalAlpha = 1;
    return { wx, wy };
  }

  function drawOffArm(g, t) {
    g.strokeStyle = '#1d1826'; g.lineWidth = 7; g.lineCap = 'round';
    const sw = Math.sin(t * 1.6) * 1.2;
    g.beginPath(); g.moveTo(-11, -63); g.quadraticCurveTo(-17, -52, -16 + sw, -40); g.stroke();
    g.fillStyle = '#2a2434'; circle(g, -16 + sw, -41, 3.6); // cuff
    g.fillStyle = '#f0c9a0'; circle(g, -16 + sw, -38.5, 2.7);
  }

  function drawBurst(g, b) {
    const t = Math.max(0, Math.min(1, b.t)), c = b.color || '#fff2c0';
    glow(g, 0, -55, 40 + 80 * t, c, (1 - t) * 0.8);
    g.strokeStyle = c; g.globalAlpha = 1 - t; g.lineWidth = 2.5 * (1 - t) + 0.5;
    g.beginPath(); g.ellipse(0, -55, 20 + 70 * t, (20 + 70 * t) * 0.8, 0, 0, TAU); g.stroke();
    g.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * TAU + t, r0 = 18 + 50 * t, r1 = r0 + 14 * (1 - t);
      g.beginPath(); g.moveTo(Math.cos(a) * r0, -55 + Math.sin(a) * r0 * 0.8); g.lineTo(Math.cos(a) * r1, -55 + Math.sin(a) * r1 * 0.8); g.stroke();
    }
    g.globalAlpha = 1;
  }

  function draw(ctx, x, y, scale, time, invest, fx) {
    const g = ctx, t = time || 0, L = look(invest), f = fx || {};
    const lv = L.get;
    g.save(); g.translate(x, y); g.scale(scale, scale);
    // ground glow + shadow
    const auraC = L.dom ? PAL[L.dom].glow : '#c8b88a';
    const power = Math.min(1, L.total / 300);
    glow(g, 0, -50, 52 + 30 * power + Math.sin(t * 1.7) * 3, auraC, 0.18 + 0.32 * power);
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(0, 0, 22, 5, 0, 0, TAU); g.fill();

    if (lv('fo') >= T2) drawWings(g, t, lv('fo'));
    if (lv('gr') >= T2) drawBackSword(g, t, lv('gr'));

    // breathing: gentle vertical scale around the feet
    const br = 1 + Math.sin(t * 2.1) * 0.012;
    g.save(); g.scale(1, br);
    g.fillStyle = '#2a1e14'; g.beginPath(); g.ellipse(-6, -1.5, 4.5, 2.2, 0, 0, TAU); g.fill(); g.beginPath(); g.ellipse(6, -1.5, 4.5, 2.2, 0, 0, TAU); g.fill();
    g.fillStyle = '#5a4430'; g.beginPath(); g.ellipse(-7.5, -2.4, 1.8, 0.7, 0, 0, TAU); g.fill(); g.beginPath(); g.ellipse(7.5, -2.4, 1.8, 0.7, 0, 0, TAU); g.fill(); // toe sheen
    drawRobe(g, t, L);
    drawOffArm(g, t);
    drawScarf(g, t, L);
    if (lv('ma') >= T2) drawSerpent(g, t, lv('ma'));
    if (lv('ds') >= T2) drawCoin(g, t, lv('ds'));
    if (lv('ka') >= T2) { drawPauldron(g, 1, lv('ka')); if (lv('ka') >= T3) drawPauldron(g, -1, lv('ka')); }
    const blink = (t % 3.7) < 0.13 || ((t + 1.1) % 7.9) < 0.1;
    drawHead(g, t, L, blink);
    if (lv('ho') >= T2) drawDiadem(g, t, lv('ho'));
    if (lv('fo') >= T1) drawFeather(g, t);
    drawWandArm(g, t, f.raise || 0, L);
    g.restore();

    if (lv('hu') >= T2) drawCup(g, t, lv('hu'));
    if (f.burst) drawBurst(g, f.burst);
    g.restore();
  }

  // Unit-space point the purchase beam aims at (chest), and where floating text starts (above the head).
  const anchor = (x, y, scale) => ({ chest:{ x, y:y - 55 * scale }, head:{ x, y:y - 105 * scale } });

  /* v2.1 The same look as data for the small battle figure (js/art.js heroLook): the robe, the lining / hem of the
   * dominant branch, the scarf of the leading house (a plain grey one without a house), the messy dark hair, the wand
   * light of the dominant branch and the items at the same thresholds as draw(): sword (gr T2), diadem (ho T2),
   * cup (hu T2), serpent badge (ma T2), coin badge (ds T2), pauldrons (ka T2 one, T3 both), feather (fo T1),
   * fire wings (fo T2); `big` marks the T3 versions (glowing). */
  function battleLook(invest) {
    const L = look(invest), lv = L.get, hp = L.house ? PAL[L.house] : null;
    return {
      robe:'#1d1826', lining:L.dom ? PAL[L.dom].c1 : '#5a4a3a', hem:L.dom ? PAL[L.dom].c2 : '#6a5a48',
      scarf:hp ? [hp.c1, L.house === 'hu' ? '#2a2a2a' : hp.c2] : ['#8a7f70', '#d8cfbf'], house:L.house,
      hair:'#3a2516', hairStyle:'messy', skin:'#f0c9a0', glow:L.dom ? PAL[L.dom].glow : '#fff2c0', aura:L.dom ? PAL[L.dom].glow : null,
      power:Math.min(1, L.total / 300),
      items:{ sword:lv('gr') >= T2 ? (lv('gr') >= T3 ? 2 : 1) : 0, diadem:lv('ho') >= T2 ? (lv('ho') >= T3 ? 2 : 1) : 0,
        cup:lv('hu') >= T2 ? (lv('hu') >= T3 ? 2 : 1) : 0, serpent:lv('ma') >= T2 ? (lv('ma') >= T3 ? 2 : 1) : 0,
        coin:lv('ds') >= T2 ? (lv('ds') >= T3 ? 2 : 1) : 0, pauldrons:lv('ka') >= T3 ? 2 : lv('ka') >= T2 ? 1 : 0,
        feather:lv('fo') >= T1 ? 1 : 0, wings:lv('fo') >= T2 ? (lv('fo') >= T3 ? 2 : 1) : 0 },
    };
  }

  return { draw, anchor, battleLook, T1, T2, T3, PAL };
})();
