'use strict';
/*
 * Skill-tree screen "A Roxfort csillagai": a night sky with 7 branch constellations radiating from the centre, where the
 * animated defender (AVATAR) stands. Canvas for the sky, HTML for the header, footer, star panel and legend
 * (css/tree.css, .tr-*).
 *   const ui = TREEUI.mount(containerEl, { onClose });  ...  ui.refresh();  ui.destroy();
 * Needs META (js/meta.js); uses AVATAR (js/avatar.js), ICON (js/icons.js, drawn icons, no emoji) and AUDIO when present.
 *
 * v2.1 (usability + art pass, matched to the base screen):
 *  - full width: the canvas fills the root (no letterbox); the root is fitted to the visible overlay height, so the
 *    back button and the footer are always on screen; world units are the old 960 x 720 sky layout;
 *  - free camera: drag to pan, wheel / pinch / buttons to zoom, smooth easing, "Áttekintés" frames the whole sky;
 *  - a click / tap selects a star and opens the panel (effects, state, why it is locked, cost, one big buy button);
 *    the buy button or a second click on the same star buys it (2 clicks); on a phone a tap on a sky that is too small
 *    to hit precisely zooms in around the tap first;
 *  - spendable stars in a large wallet chip, a "Megvehető" button that jumps to the next affordable star, cost badges
 *    on affordable stars, a legend with the real node sprites (no information that only appears on hover);
 *  - purchase: a spark flies from the wallet to the star, the star ignites (flash, rays, burst), the path from its
 *    parent lights up, then the beam to the defender, who raises the wand;
 *  - the HTML bars and the panel are counter-zoomed when the game's CSS zoom would make them smaller than their
 *    physical design size (phone, low PC windows), so text stays >= 12 px and targets >= 44 px on screen.
 * Static layers are baked (screen sky gradient, parallax star tiles, world nebula / constellation layer, node
 * sprites per zoom bucket, label sprites); only light vectors, sprites and particles are drawn per frame.
 */
const TREEUI = (() => {
  const TAU = Math.PI * 2;
  const CX = 480, CY = 382;
  const R0 = 124, DR = 50, LATA = 0.2, SX = 1.2, SY = 0.8;
  const NODE_R = { small:5.5, notable:11, keystone:14, capstone:19, bridge:11 };
  const GOLD = '#e8c46a';
  const SKY = { x0:20, y0:50, x1:940, y1:676 };              // world box framed by the overview (stars + labels)
  const WORLD = { x0:-1040, y0:-380, x1:2000, y1:1120 };      // painted nebula layer
  const NEB_RES = 0.55;                                       // canvas px per world unit of the nebula layer
  const TILE = 512;
  const AV_X = CX, AV_Y = CY + 64, AV_S = 1.3;
  const STATE_TXT = { owned:'Megszerezve', buy:'Megvehető', poor:'Kevés a csillagod', locked:'Zárva' };

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  const glowCache = {};
  function glowSprite(color) {
    if (glowCache[color]) return glowCache[color];
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, 64, 64);
    glowCache[color] = c; return c;
  }
  function glow(g, x, y, r, color, a) {
    if (r <= 0 || a <= 0) return;
    g.globalAlpha = Math.min(1, a); g.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2); g.globalAlpha = 1;
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);
  // Drawn icons (js/icons.js); without it the icons are simply left out.
  const HAS_ICON = () => typeof ICON !== 'undefined';
  const IC = (name, size, cls) => (HAS_ICON() ? ICON.html(name, size, cls) : '');
  function drawIcon(g, name, x, y, size) { if (HAS_ICON()) ICON.draw(g, name, x, y, size); }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ease = u => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
  const isMobile = () => document.documentElement.classList.contains('mobile');
  function shade(hex, f) { // f > 0 lightens towards white, f < 0 darkens towards black
    const n = parseInt(hex.slice(1), 16), r = n >> 16, gg = (n >> 8) & 255, b = n & 255;
    const m = v => Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f));
    return `rgb(${m(r)},${m(gg)},${m(b)})`;
  }

  /* ---------- sky geometry (static) ---------- */
  function branchAngle(i) { return -Math.PI / 2 + i * TAU / 7; }
  function skyPos(theta, rv, lat) {
    const R = R0 + (rv - 1) * DR, phi = theta + lat * LATA;
    return { x:CX + Math.cos(phi) * R * SX, y:CY + Math.sin(phi) * R * SY };
  }
  function layout() {
    const pos = {}, bi = {};
    META.BRANCHES.forEach((b, i) => { bi[b.id] = i; });
    for (const n of META.NODES) {
      if (n.kind === 'bridge') pos[n.id] = skyPos(branchAngle(bi[n.between[0]]) + Math.PI / 7, n.pos[0], 0);
      else pos[n.id] = skyPos(branchAngle(bi[n.branch]), n.pos[0], n.pos[1]);
    }
    // branch labels beside the capstone: outwards for the top / diagonal branches, below it for the side ones
    const lab = {};
    META.BRANCHES.forEach((b, i) => {
      const th = branchAngle(i), cap = pos[`${b.id}15`], cs = Math.cos(th), sn = Math.sin(th);
      let x = cap.x, y = sn < -0.3 ? cap.y - 42 : cap.y + 38;
      if (Math.abs(cs) > 0.9) x = cap.x - cs * 10;
      else if (sn > 0.5) { x = cap.x + Math.sign(cs) * 96; y = cap.y + 4; }
      lab[b.id] = { x:clamp(x, 80, 880), y:clamp(y, 70, 660) };
    });
    return { pos, bi, lab };
  }
  const branchOf = id => META.BRANCHES.find(b => b.id === id);
  const colorOf = n => (n.kind === 'bridge' ? GOLD : branchOf(n.branch).glow);

  /* ---------- baked layers ---------- */
  // Screen-space sky: deep gradient + vignette (re-baked on resize only).
  function bakeSkyGradient(pw, ph) {
    const c = document.createElement('canvas'); c.width = Math.max(1, pw); c.height = Math.max(1, ph);
    const g = c.getContext('2d');
    const bg = g.createRadialGradient(pw * 0.5, ph * 0.52, 10, pw * 0.5, ph * 0.52, Math.max(pw, ph) * 0.75);
    bg.addColorStop(0, '#1b2758'); bg.addColorStop(0.42, '#0c1333'); bg.addColorStop(1, '#03050e');
    g.fillStyle = bg; g.fillRect(0, 0, pw, ph);
    // a faint warm horizon glow at the bottom (like the castle lights below the sky)
    const hz = g.createLinearGradient(0, ph, 0, ph * 0.72);
    hz.addColorStop(0, 'rgba(120,70,40,.22)'); hz.addColorStop(1, 'rgba(120,70,40,0)');
    g.fillStyle = hz; g.fillRect(0, ph * 0.72, pw, ph * 0.28);
    return c;
  }
  // Repeating star tiles (CSS px TILE x TILE, baked at the canvas pixel ratio) for two parallax depths.
  function bakeStarTile(px, seed, count, rMax, colorful) {
    const c = document.createElement('canvas'); c.width = c.height = Math.max(8, Math.round(TILE * px));
    const g = c.getContext('2d'); g.scale(px, px);
    const R = rng(seed);
    for (let i = 0; i < count; i++) {
      const x = R() * TILE, y = R() * TILE, r = 0.35 + Math.pow(R(), 3) * rMax, a = 0.25 + R() * 0.6;
      g.globalAlpha = a;
      g.fillStyle = colorful && R() < 0.2 ? '#ffe2a8' : colorful && R() < 0.3 ? '#bcd0ff' : '#ffffff';
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      if (r > 1.1) { // a little cross glint on the brightest ones
        g.globalAlpha = a * 0.5; g.fillRect(x - r * 3, y - 0.3, r * 6, 0.6); g.fillRect(x - 0.3, y - r * 3, 0.6, r * 6);
      }
    }
    g.globalAlpha = 1;
    return c;
  }
  // World-space nebula layer: the Milky Way band, branch-coloured nebulae and a faint constellation figure of each
  // branch's animal / emblem behind its stars (baked once per mount).
  function bakeNebula(L) {
    const ww = WORLD.x1 - WORLD.x0, wh = WORLD.y1 - WORLD.y0;
    const c = document.createElement('canvas'); c.width = Math.round(ww * NEB_RES); c.height = Math.round(wh * NEB_RES);
    const g = c.getContext('2d'); g.scale(NEB_RES, NEB_RES); g.translate(-WORLD.x0, -WORLD.y0);
    const R = rng(7331);
    for (let i = 0; i < 260; i++) { // Milky Way band, lower left to upper right
      const u = R(), x = WORLD.x0 + u * ww, y = 900 - u * 1050 + (R() - 0.5) * 170;
      glow(g, x, y, 30 + R() * 70, i % 5 ? '#9fb4ff' : '#ffd8b0', 0.04);
    }
    for (let i = 0; i < 26; i++) glow(g, WORLD.x0 + R() * ww, WORLD.y0 + R() * wh, 90 + R() * 160, R() < 0.5 ? '#6a4aa8' : '#2a5aa8', 0.05);
    META.BRANCHES.forEach((b, i) => {
      for (let k = 0; k < 6; k++) {
        const p = skyPos(branchAngle(i) + (R() - 0.5) * 0.5, 2 + R() * 3.8, 0);
        glow(g, p.x, p.y, 55 + R() * 70, b.c1, 0.09);
      }
      // the constellation figure: the branch icon as a faint tinted silhouette, outward of the branch
      if (HAS_ICON()) {
        const p = skyPos(branchAngle(i), 3.3, 0), sz = 190;
        const tmp = document.createElement('canvas'); tmp.width = tmp.height = 256;
        const tg = tmp.getContext('2d');
        ICON.draw(tg, b.icon, 128, 128, 256);
        tg.globalCompositeOperation = 'source-in'; tg.fillStyle = b.glow; tg.fillRect(0, 0, 256, 256);
        g.globalAlpha = 0.075; g.drawImage(tmp, p.x - sz / 2, p.y - sz / 2, sz, sz); g.globalAlpha = 1;
      }
    });
    // fine dust stars in the band (they zoom with the sky; the tiles give the far field)
    for (let i = 0; i < 900; i++) {
      const u = R(), x = WORLD.x0 + u * ww, y = 900 - u * 1050 + (R() - 0.5) * 240;
      g.globalAlpha = 0.15 + R() * 0.35; g.fillStyle = '#e8eeff'; g.fillRect(x, y, 1.6, 1.6);
    }
    g.globalAlpha = 1;
    return c;
  }
  // The centre dais: a stone astrolabe platform under the defender (baked per zoom bucket).
  const daisCache = new Map();
  function daisSprite(px) {
    const key = px.toFixed(2);
    let c = daisCache.get(key);
    if (c) return c;
    const W2 = 190, H2 = 70;
    c = document.createElement('canvas'); c.width = Math.ceil(W2 * px); c.height = Math.ceil(H2 * px);
    const g = c.getContext('2d'); g.scale(px, px); g.translate(W2 / 2, H2 / 2);
    g.save(); g.scale(1, 0.3);
    const st = g.createRadialGradient(-20, -40, 10, 0, 0, 92);
    st.addColorStop(0, '#4a4e66'); st.addColorStop(0.7, '#262a40'); st.addColorStop(1, '#14172a');
    g.fillStyle = '#0a0c18'; g.beginPath(); g.arc(0, 26, 88, 0, TAU); g.fill();      // side of the platform
    g.fillStyle = st; g.beginPath(); g.arc(0, 0, 88, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(232,196,106,.75)'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 86, 0, TAU); g.stroke();
    g.strokeStyle = 'rgba(232,196,106,.35)'; g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, 70, 0, TAU); g.stroke();
    g.beginPath(); g.arc(0, 0, 40, 0, TAU); g.stroke();
    for (let i = 0; i < 7; i++) { // seven spokes towards the branches, each with a small gem in its colour
      const a = branchAngle(i);
      g.strokeStyle = 'rgba(232,196,106,.3)'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(Math.cos(a) * 40, Math.sin(a) * 40); g.lineTo(Math.cos(a) * 70, Math.sin(a) * 70); g.stroke();
      g.fillStyle = META.BRANCHES[i].glow; g.beginPath(); g.arc(Math.cos(a) * 78, Math.sin(a) * 78, 4, 0, TAU); g.fill();
    }
    g.restore();
    daisCache.set(key, c);
    return c;
  }

  /* ---------- node shapes and sprites ---------- */
  function shapePath(g, n, x, y, r) {
    g.beginPath();
    if (n.kind === 'keystone') { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); }
    else if (n.kind === 'capstone') {
      for (let i = 0; i < 16; i++) { const a = -Math.PI / 2 + i * Math.PI / 8, rr = i % 2 ? r * 0.55 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.closePath();
    } else if (n.kind === 'bridge') {
      for (let i = 0; i < 6; i++) { const a = i * TAU / 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      g.closePath();
    } else g.arc(x, y, r, 0, TAU);
  }
  const SPR_PAD = 6;
  // One node's static look for a state, rendered at `px` canvas px per world unit. Gradients are fine here: baked.
  function paintNode(g, n, st, r) {
    const col = colorOf(n), c1 = n.kind === 'bridge' ? '#8a6420' : branchOf(n.branch).c1;
    if (n.kind === 'small') {
      if (st === 'owned') {
        const gr = g.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, shade(col, 0.45)); gr.addColorStop(1, shade(col, -0.25));
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 0.9; g.stroke();
        g.fillStyle = 'rgba(255,255,255,.9)'; // four-point glint
        g.beginPath();
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * 0.18 : r * 1.9; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        g.closePath(); g.fill();
      } else {
        const gr = g.createRadialGradient(-r * 0.3, -r * 0.4, 0, 0, 0, r);
        gr.addColorStop(0, st === 'locked' ? '#1a2034' : '#232c52'); gr.addColorStop(1, '#090c1a');
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
        g.strokeStyle = st === 'locked' ? '#46527a' : col; g.globalAlpha = st === 'poor' ? 0.6 : 1;
        g.lineWidth = st === 'buy' ? 1.6 : 1.1; g.stroke(); g.globalAlpha = 1;
        if (st !== 'locked') { g.fillStyle = col; g.globalAlpha = st === 'buy' ? 0.95 : 0.45; g.beginPath(); g.arc(0, 0, r * 0.36, 0, TAU); g.fill(); g.globalAlpha = 1; }
      }
      return;
    }
    // medallions: notable (round), keystone (diamond), capstone (star), bridge (hexagon)
    shapePath(g, n, 0, 0, r);
    let gr;
    if (st === 'owned') {
      gr = g.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.05, 0, 0, r * 1.05);
      gr.addColorStop(0, shade(c1, 0.55)); gr.addColorStop(0.5, c1); gr.addColorStop(1, shade(c1, -0.55));
    } else {
      gr = g.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.05, 0, 0, r);
      gr.addColorStop(0, st === 'locked' ? '#1c2236' : '#26305a'); gr.addColorStop(1, st === 'locked' ? '#080a14' : '#0b0f22');
    }
    g.fillStyle = gr; g.fill();
    // metal rim: gold for owned, branch colour for affordable, dim otherwise
    if (st === 'owned') {
      const rim = g.createLinearGradient(0, -r, 0, r);
      rim.addColorStop(0, '#fff3c4'); rim.addColorStop(0.5, '#d8a840'); rim.addColorStop(1, '#7a5418');
      g.strokeStyle = rim; g.lineWidth = 2.2; g.stroke();
      g.strokeStyle = col; g.globalAlpha = 0.8; g.lineWidth = 0.9; shapePath(g, n, 0, 0, r - 2); g.stroke(); g.globalAlpha = 1;
    } else {
      g.strokeStyle = st === 'locked' ? '#46527a' : col;
      g.globalAlpha = st === 'poor' ? 0.55 : st === 'locked' ? 0.9 : 1;
      g.lineWidth = st === 'buy' ? 2.2 : 1.3; g.stroke(); g.globalAlpha = 1;
    }
    // bevel highlight on the upper left
    g.save(); shapePath(g, n, 0, 0, r); g.clip();
    g.strokeStyle = 'rgba(255,255,255,' + (st === 'owned' ? 0.4 : 0.12) + ')'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, 0, r * 0.8, Math.PI * 1.05, Math.PI * 1.6); g.stroke();
    g.restore();
    if (n.kind === 'notable' || n.kind === 'capstone') {
      g.strokeStyle = st === 'owned' ? GOLD : st === 'locked' ? '#3a4668' : col;
      g.globalAlpha = st === 'locked' ? 0.35 : 0.65; g.lineWidth = 0.9;
      g.beginPath(); g.arc(0, 0, r + (n.kind === 'capstone' ? 4.5 : 3.2), 0, TAU); g.stroke(); g.globalAlpha = 1;
    }
    if (n.kind === 'bridge') { // the two neighbouring branch colours as half rims
      const ca = branchOf(n.between[0]).glow, cb = branchOf(n.between[1]).glow;
      g.lineWidth = 2; g.globalAlpha = st === 'locked' ? 0.4 : 0.95;
      g.strokeStyle = ca; g.beginPath(); g.arc(0, 0, r + 3, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
      g.strokeStyle = cb; g.beginPath(); g.arc(0, 0, r + 3, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
      g.globalAlpha = 1;
    }
  }
  const spriteCache = new Map();
  function nodeSprite(n, st, px) {
    const key = n.kind + '|' + st + '|' + (n.kind === 'bridge' ? n.id : n.branch) + '|' + px;
    let c = spriteCache.get(key);
    if (c) return c;
    const r = NODE_R[n.kind], half = r + SPR_PAD;
    c = document.createElement('canvas'); c.width = c.height = Math.max(4, Math.ceil(half * 2 * px));
    const g = c.getContext('2d'); g.scale(px, px); g.translate(half, half);
    paintNode(g, n, st, r);
    c.half = half;
    if (spriteCache.size > 1400) spriteCache.clear();
    spriteCache.set(key, c);
    return c;
  }
  const bucketPx = s => Math.pow(2, Math.round(Math.log2(Math.max(0.25, s)) * 2) / 2);

  function mount(container, opts) {
    if (typeof META === 'undefined' || !META.NODES || !META.mod) throw new Error('TREEUI needs the v0.8 META (js/meta.js)');
    const o = opts || {};
    const L = layout();
    const mobile = isMobile();
    const root = document.createElement('div');
    root.className = 'tr-root' + (mobile ? ' tr-mob' : '');
    root.innerHTML = `
      <canvas class="tr-sky"></canvas>
      <div class="tr-head">
        <button type="button" class="tr-btn tr-back" title="Vissza a főmenübe (Esc)">${IC('arrow_left', 16)} Vissza</button>
        <div class="tr-title">${IC('spark', 24)} <span>A Roxfort csillagai<small>Örök bónuszok a csillagaidért</small></span></div>
        <div class="tr-wallet" role="status"><span class="tr-wal-ic">${IC('star4', 26)}</span><b class="tr-pts">0</b><em>csillag<small>elkölthető</small></em></div>
        <button type="button" class="tr-tb tr-nextb" title="Ugrás a következő megvehető csillagra (N)">${IC('spark', 18)} <span>Megvehető</span> <b class="tr-nextn">0</b></button>
        <div class="tr-stats"></div>
      </div>
      <div class="tr-foot">
        <div class="tr-tools">
          <button type="button" class="tr-tb tr-ov" title="Az egész égbolt (0)">${IC('home', 18)} <span>Áttekintés</span></button>
          <button type="button" class="tr-tb tr-zb" data-z="in" title="Nagyítás (+)">+</button>
          <button type="button" class="tr-tb tr-zb" data-z="out" title="Kicsinyítés (−)">−</button>
          <button type="button" class="tr-tb tr-legb" title="Mit jelentenek a csillagok?">${IC('question', 18)} <span>Jelmagyarázat</span></button>
        </div>
        <span class="tr-hint">Kattints egy csillagra: látod, mit ad, mennyibe kerül, és miért zárt · a bónuszok a következő pályától érvényesek<br>
          <span class="tr-hint2">Húzd az eget a mozgatáshoz · görgő vagy csípés: nagyítás</span></span>
        <button type="button" class="tr-tb tr-respec"></button>
      </div>
      <div class="tr-hover tr-hidden"></div>
      <div class="tr-panel tr-hidden"></div>
      <div class="tr-legend tr-hidden"></div>
      <div class="tr-notice tr-hidden"></div>
      <div class="tr-toast tr-hidden"></div>`;
    container.appendChild(root);
    const cv = root.querySelector('.tr-sky'), g = cv.getContext('2d');
    const headEl = root.querySelector('.tr-head'), footEl = root.querySelector('.tr-foot');
    const panel = root.querySelector('.tr-panel'), hoverEl = root.querySelector('.tr-hover'), legendEl = root.querySelector('.tr-legend');
    const toastEl = root.querySelector('.tr-toast'), noticeEl = root.querySelector('.tr-notice');
    const statsEl = root.querySelector('.tr-stats'), ptsEl = root.querySelector('.tr-pts'), walletEl = root.querySelector('.tr-wallet');
    const nextBtn = root.querySelector('.tr-nextb'), nextN = root.querySelector('.tr-nextn');
    const respecBtn = root.querySelector('.tr-respec');
    // phone: one tool row in the header (the screen is short), no footer
    if (mobile) {
      const tools = root.querySelector('.tr-tools');
      headEl.appendChild(tools); tools.appendChild(respecBtn);
    }
    const UI_EL = [headEl, footEl, panel, hoverEl, legendEl, toastEl, noticeEl];

    let dpr = 1, CW = 0, CH = 0, zr = 1, comp = 1;
    let headH = 50, footH = 54, panelW = 0;
    let zFit = 0.8, ZMIN = 0.6, ZMAX = 3.2;
    let alive = true, started = false, userCam = false, raf = 0, last = performance.now(), time = 0;
    const cam = { x:(SKY.x0 + SKY.x1) / 2, y:(SKY.y0 + SKY.y1) / 2, z:0.8 }, tgt = { x:cam.x, y:cam.y, z:0.8 };
    let anchor = null, inertia = null;
    let selected = null, hover = null, legendOpen = false, nextIdx = -1;
    let statusMap = {}, investMap = {}, lastPts = null;
    let respecArmed = 0;
    let skyGrad = null, tileFar = null, tileNear = null, nebula = null;
    const particles = [], beams = [], texts = [], rings = [], sparks = [], shakes = {}, ignite = {}, edgeLit = {}, pending = {};
    let burst = null, raiseT = 0, shooting = null, nextShoot = 3 + Math.random() * 4;
    const R = rng(99);
    const twinkles = Array.from({ length:130 }, () => ({ x:SKY.x0 - 400 + R() * (SKY.x1 - SKY.x0 + 800), y:SKY.y0 - 120 + R() * (SKY.y1 - SKY.y0 + 240), r:0.8 + R() * 1.4, ph:R() * TAU, sp:0.8 + R() * 2.5 }));

    function sfx(name) { try { if (typeof AUDIO !== 'undefined' && AUDIO.sfx) AUDIO.sfx(name); } catch (e) { /* audio unavailable */ } }
    let toastT = 0;
    function toast(html, bad) {
      toastEl.innerHTML = html; toastEl.classList.toggle('tr-bad', !!bad); toastEl.classList.remove('tr-hidden');
      clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.add('tr-hidden'), 2600);
    }
    const shownState = id => (pending[id] ? 'buy' : statusMap[id]);
    const buyable = () => META.NODES.filter(n => statusMap[n.id] === 'buy').sort((a, b) => a.cost - b.cost || a.ring - b.ring);

    /* ----- state -> header, footer, panel ----- */
    function refresh() {
      for (const n of META.NODES) statusMap[n.id] = META.status(n.id).state;
      investMap = META.invest();
      const spent = META.spent(), pts = META.state.points;
      ptsEl.textContent = pts;
      if (lastPts != null && lastPts !== pts) { walletEl.classList.remove('tr-bump'); void walletEl.offsetWidth; walletEl.classList.add('tr-bump'); }
      lastPts = pts;
      walletEl.title = `${pts} elkölthető csillag. Csillagot a Hadjárat pályáin és az Expedíció felvonásaiban szerzel.`;
      statsEl.innerHTML = `<span>Elköltve <b>${spent}</b></span><span title="Egyszerre legfeljebb ${META.KEYSTONE_CAP} kulcscsillagod lehet">Kulcscsillag <b>${META.keystones()}/${META.KEYSTONE_CAP}</b></span>`;
      const nb = buyable().length;
      nextN.textContent = nb; nextBtn.classList.toggle('tr-dim', !nb); nextBtn.classList.toggle('tr-hot', nb > 0);
      if (!respecArmed) respecBtn.innerHTML = `${IC('hourglass', 16)} <span>Visszaállítás${spent ? ` <small>(+${spent})</small>` : ''}</span>`;
      respecBtn.disabled = spent === 0;
      labelCache.clear();
      if (selected) renderPanel();
      if (legendOpen) renderLegend();
    }

    /* ----- geometry ----- */
    // Fit the root into the visible part of the game overlay (below the top bar, above the bottom edge), like the
    // base screen: otherwise the overlay scrolls and the back button can end up off screen. Test pages keep the CSS.
    function fitHeight() {
      const ovl = root.closest('#overlay');
      if (!ovl) return;
      if (ovl.scrollTop) ovl.scrollTop = 0;
      if (mobile && window.scrollY) window.scrollTo(0, 0);
      const r = root.getBoundingClientRect(), z = r.height / (root.offsetHeight || r.height) || 1;
      const vv = window.visualViewport, vh = mobile && vv ? vv.height : innerHeight;
      const bottom = Math.min(vh, ovl.getBoundingClientRect().bottom);
      const h = clamp(Math.floor((bottom - Math.max(0, r.top) - 3) / z), 240, 900);
      if (Math.abs(h - root.offsetHeight) > 1) root.style.height = h + 'px';
    }
    // Physical px of the root's CSS px (the CSS zoom of #app) and the counter zoom of the HTML bars.
    function measureZoom() {
      const r = root.getBoundingClientRect();
      zr = r.width / (root.offsetWidth || r.width) || 1;
      comp = mobile ? clamp(1 / zr, 1, 2.6) : clamp(1 / zr, 1, 1.9);
      const zs = Math.abs(comp - 1) > 0.01 ? comp.toFixed(3) : '';
      for (const el of UI_EL) el.style.zoom = zs;
    }
    const elH = el => (el.offsetParent || el.getClientRects().length ? el.getBoundingClientRect().height / zr : 0);
    function measureBars() {
      headH = elH(headEl); footH = mobile ? 0 : elH(footEl);
      // the panel and the legend sit between the bars (their insets are in their own zoomed px)
      const top = (headH + 6) / comp, bot = ((mobile ? 0 : footH) + 6) / comp;
      panel.style.top = top + 'px'; panel.style.bottom = (mobile ? 6 / comp : bot) + 'px';
      legendEl.style.top = top + 'px'; legendEl.style.bottom = (mobile ? 6 / comp : bot) + 'px';
      toastEl.style.bottom = ((mobile ? 10 : footH + 8) / comp) + 'px';
      panelW = selected && !panel.classList.contains('tr-hidden') ? panel.getBoundingClientRect().width / zr + 12 : 0;
    }
    function resize() {
      fitHeight();
      measureZoom();
      const w = root.clientWidth || 960, h = root.clientHeight || 600;
      dpr = typeof uiPixelRatio === 'function' ? uiPixelRatio(3) : Math.min(2, window.devicePixelRatio || 1); // includes the PC zoom of #app
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr), changed = cv.width !== pw || cv.height !== ph;
      CW = w; CH = h;
      if (changed) {
        cv.width = pw; cv.height = ph; cv.style.width = w + 'px'; cv.style.height = h + 'px';
        skyGrad = bakeSkyGradient(pw, ph);
      }
      if (!tileFar || tileFar.dpr !== dpr) {
        tileFar = bakeStarTile(dpr, 11, 420, 0.9, false); tileFar.dpr = dpr;
        tileNear = bakeStarTile(dpr, 23, 70, 1.6, true); tileNear.dpr = dpr;
      }
      measureBars();
      const aw = Math.max(120, CW - panelW - 24), ah = Math.max(120, CH - headH - footH - 16);
      zFit = Math.min(aw / (SKY.x1 - SKY.x0), ah / (SKY.y1 - SKY.y0));
      ZMIN = zFit * 0.85;
      ZMAX = Math.max(zFit * 1.5, 3.2);
      labelCache.clear();
      if (started && !userCam && !selected) overview();
      if (changed && started && alive) render(0);
    }
    // The rect is in zoomed viewport pixels (CSS zoom of #app); the camera works in the canvas' own CSS pixels
    const toLogical = ev => {
      const r = cv.getBoundingClientRect(), zx = r.width / (cv.offsetWidth || r.width) || 1, zy = r.height / (cv.offsetHeight || r.height) || 1;
      return { x:(ev.clientX - r.left) / zx, y:(ev.clientY - r.top) / zy };
    };
    const toWorld = (p, c) => { c = c || cam; return { x:c.x + (p.x - CW / 2) / c.z, y:c.y + (p.y - CH / 2) / c.z }; };
    const toScreen = (x, y, c) => { c = c || cam; return { x:(x - c.x) * c.z + CW / 2, y:(y - c.y) * c.z + CH / 2 }; };
    function clampCam(c) {
      c.z = clamp(c.z, ZMIN, ZMAX);
      const M = 140, hw = CW / 2 / c.z, hh = CH / 2 / c.z, padR = panelW / c.z;
      const x0 = SKY.x0 + hw - M, x1 = SKY.x1 - hw + M + padR;
      const y0 = SKY.y0 + hh - (headH + M) / c.z, y1 = SKY.y1 - hh + (footH + M) / c.z;
      c.x = x0 > x1 ? (SKY.x0 + SKY.x1 + padR) / 2 : clamp(c.x, x0, x1);
      c.y = y0 > y1 ? (SKY.y0 + SKY.y1) / 2 - (headH - footH) / 2 / c.z : clamp(c.y, y0, y1);
    }
    function overview() {
      anchor = null; inertia = null; userCam = false;
      tgt.z = zFit;
      tgt.x = (SKY.x0 + SKY.x1) / 2 + (panelW / 2) / zFit;
      tgt.y = (SKY.y0 + SKY.y1) / 2 - ((headH - footH) / 2) / zFit;
    }
    // Pan (and optionally zoom) so the star is inside the free area left of the panel, between the bars.
    function ensureVisible(id, zTo) {
      const p = L.pos[id], z = clamp(zTo || tgt.z, ZMIN, ZMAX), m = 60;
      const ax0 = m, ax1 = CW - panelW - m, ay0 = headH + m, ay1 = CH - footH - m;
      const s = toScreen(p.x, p.y, { x:tgt.x, y:tgt.y, z });
      if (!zTo && s.x >= ax0 && s.x <= ax1 && s.y >= ay0 && s.y <= ay1) return;
      anchor = null; inertia = null;
      tgt.z = z;
      tgt.x = p.x - ((ax0 + ax1) / 2 - CW / 2) / z;
      tgt.y = p.y - ((ay0 + ay1) / 2 - CH / 2) / z;
    }
    // Nearest star around a point. A finger gets a 22 physical px radius at least; a mouse a 13 px one.
    function hitNode(p, touch) {
      const w = toWorld(p), minR = touch ? 24 / zr : 13;
      let best = null, bd = 1e9;
      for (const n of META.NODES) {
        const q = L.pos[n.id], ds = Math.hypot(q.x - w.x, q.y - w.y) * cam.z, lim = Math.max(NODE_R[n.kind] * cam.z + 5, minR);
        if (ds < lim && ds < bd) { bd = ds; best = n.id; }
      }
      return best;
    }

    /* ----- panel: what the star gives, its state, why it is locked, cost, one buy button ----- */
    function stateLine(id, st) {
      const n = META.byId(id), pts = META.state.points;
      if (st.state === 'owned') return `<div class="tr-st tr-st-owned">${IC('check', 18)} Megszerezve — a hatás aktív</div>`;
      if (st.state === 'buy') return `<div class="tr-st tr-st-buy">${IC('spark', 18)} Megvehető ${n.cost} csillagért</div>`;
      if (st.state === 'poor') return `<div class="tr-st tr-st-poor">${IC('star4', 18)} Még ${n.cost - pts} csillag kell (${pts}/${n.cost})</div>`;
      return `<div class="tr-st tr-st-locked">${IC('lock', 18)} Zárva — ${st.reasons.length > 1 ? 'feltételek' : 'feltétel'}:</div>`
        + `<ul class="tr-req">${st.reasons.map(r => `<li>${IC('cross', 14)} ${esc(r)}</li>`).join('')}</ul>`;
    }
    function renderPanel() {
      const id = selected, n = META.byId(id); if (!n) return;
      const st = META.status(id), col = colorOf(n);
      const where = n.kind === 'bridge' ? n.between.map(b => branchOf(b).name).join(' – ') : branchOf(n.branch).name;
      const ring = n.kind === 'bridge' ? 'két ág között' : `${n.ring}. gyűrű`;
      const fx = META.describe(id).map(e => `<li class="${e.bad ? 'tr-bad' : 'tr-good'}">${IC(e.bad ? 'cross' : 'check', 14)} <span>${esc(e.text)}</span></li>`).join('');
      const gi = META.gateInfo(id);
      const gate = gi && gi.ok ? `<div class="tr-gate">${IC('check', 14)} Feltétel teljesítve: ${esc(gi.text)}</div>` : '';
      const key = n.kind === 'keystone' ? `<div class="tr-note">Kulcscsillag: komoly előny, valódi hátránnyal. Egyszerre legfeljebb ${META.KEYSTONE_CAP} lehet (most ${META.keystones()}).</div>` : '';
      let act;
      if (st.state === 'owned') act = `<div class="tr-own">${IC('check', 18)} A tiéd. A Visszaállítás minden csillagot visszaad.</div>`;
      else {
        const pts = META.state.points, pct = Math.round(clamp(pts / n.cost, 0, 1) * 100);
        act = `<div class="tr-costrow"><span>Ár: <b>${n.cost}</b> ${IC('star4', 15)}</span><span class="tr-have">van ${pts}</span></div>
          <span class="tr-cbar${pts >= n.cost ? ' tr-ok' : ''}"><i style="width:${pct}%"></i></span>`;
        if (st.state === 'buy') act += `<button type="button" class="tr-buy tr-go">${IC('star4', 20)} Megvásárlás · ${n.cost} csillag</button>`
          + (mobile ? '' : '<div class="tr-buyk">vagy kattints még egyszer a csillagra · Enter</div>');
        else act += `<button type="button" class="tr-buy" disabled>${st.state === 'poor' ? `Még ${n.cost - pts} csillag kell` : `${IC('lock', 16)} Még zárva`}</button>`;
      }
      panel.style.setProperty('--c', col);
      panel.innerHTML = `<button type="button" class="tr-x" title="Bezár (Esc)" aria-label="Bezár">${IC('close', 16)}</button>
        <div class="tr-pscroll">
          <div class="tr-p-h"><span class="tr-p-ic">${n.kind === 'small' ? IC('star4', 26) : IC(n.icon, 34)}</span>
            <div><b>${esc(n.name)}</b><small>${META.KIND_NAME[n.kind]} · ${esc(where)} · ${ring}</small></div></div>
          ${stateLine(id, st)}
          <div class="tr-sec">Hatás</div><ul class="tr-fx">${fx}</ul>
          ${n.flavour ? `<div class="tr-flav">${esc(n.flavour)}</div>` : ''}${key}${gate}
        </div>
        <div class="tr-act">${act}</div>`;
      panel.classList.remove('tr-hidden');
    }
    function select(id, zTo) {
      if (legendOpen) closeLegend();
      selected = id; hideHover();
      renderPanel();
      measureBars();
      ensureVisible(id, zTo);
      sfx('click');
    }
    function deselect() {
      if (!selected) return;
      selected = null; panel.classList.add('tr-hidden'); measureBars();
    }
    function tryBuy(id) {
      const n = META.byId(id);
      if (META.buy(id)) { sfx('coin'); startPurchase(n); refresh(); return true; }
      if (!META.owned(id)) {
        shakes[id] = 0.4; sfx('resist');
        const st = META.status(id);
        toast(st.state === 'poor' ? `${IC('star4', 16)} Még ${n.cost - META.state.points} csillag kell ehhez: ${esc(n.name)}` : `${IC('lock', 16)} ${esc(st.reasons[0] || 'Még zárva')}`, true);
        const b = panel.querySelector('.tr-buy'); if (b) { b.classList.remove('tr-shake'); void b.offsetWidth; b.classList.add('tr-shake'); }
      }
      return false;
    }
    function gotoNext() {
      const list = buyable();
      if (!list.length) { sfx('resist'); toast(META.state.points ? `${IC('lock', 16)} Most nincs megvehető csillag: nézd meg a zárt csillagok feltételeit.` : `${IC('star4', 16)} Nincs elkölthető csillagod. Csillagot a Hadjárat pályáin szerzel.`, true); return; }
      nextIdx = (nextIdx + 1) % list.length;
      select(list[nextIdx].id, Math.max(tgt.z, mobile ? 44 / (40 * zr) * 1.2 : zFit * 1.3));
    }

    /* ----- legend: the real node sprites, states and the rules ----- */
    function spriteUrl(n, st, size) {
      const c = nodeSprite(n, st, bucketPx(size / (2 * (NODE_R[n.kind] + SPR_PAD)) * 2));
      return c.toDataURL();
    }
    function renderLegend() {
      const sample = id => META.byId(id);
      const b0 = META.BRANCHES[0].id;
      const kinds = [['small', `${b0}02`], ['notable', `${b0}04`], ['keystone', `${b0}11`], ['capstone', `${b0}15`], ['bridge', 'br1']];
      const kindRows = kinds.map(([k, id]) => {
        const n = sample(id); if (!n) return '';
        return `<li><img src="${spriteUrl(n, 'owned', 40)}" width="40" height="40" alt=""><span><b>${META.KIND_NAME[k]}</b> · ${META.KIND_COST[k]} csillag${k === 'keystone' ? ` · egyszerre legfeljebb ${META.KEYSTONE_CAP}` : k === 'bridge' ? ` · ${META.BRIDGE_MIN}-${META.BRIDGE_MIN} pont kell mindkét szomszéd ágban` : k === 'capstone' ? ' · az ág csúcsa, feltételhez kötött' : ''}</span></li>`;
      }).join('');
      const nn = sample(`${b0}04`);
      const states = [['owned', 'Megszerezve: a hatás aktív'], ['buy', 'Megvehető most (a szám az ára)'], ['poor', 'Elérhető, de kevés a csillagod'], ['locked', 'Zárva: előbb egy szomszédos csillag vagy egy feltétel kell']];
      const stRows = nn ? states.map(([s, t]) => `<li><img src="${spriteUrl(nn, s, 40)}" width="40" height="40" alt=""><span>${t}</span></li>`).join('') : '';
      legendEl.innerHTML = `<button type="button" class="tr-x" title="Bezár (Esc)" aria-label="Bezár">${IC('close', 16)}</button>
        <div class="tr-pscroll"><h3>${IC('question', 22)} Jelmagyarázat</h3>
        <div class="tr-sec">Csillagok állapota</div><ul class="tr-lg">${stRows}</ul>
        <div class="tr-sec">Csillagfajták</div><ul class="tr-lg">${kindRows}</ul>
        <div class="tr-sec">Szabályok</div>
        <ul class="tr-rules"><li>Egy csillagot akkor vehetsz meg, ha egy vonallal hozzá kötött csillag már a tiéd. A belső gyűrű csillagai szabadon vehetők.</li>
          <li>A külső gyűrűkhöz előbb el kell költened néhány csillagot az ágban.</li>
          <li>A bónuszok a következő pályától (expedíciós menettől) érvényesek.</li>
          <li>A Visszaállítás ingyenes: minden elköltött csillag visszajár.</li>
          <li>Csillagot a Hadjárat pályáin (pályánként legfeljebb 3, a nehezebb fokozatokon több) és az Expedíció felvonásaiban kapsz.</li></ul></div>`;
    }
    function openLegend() { deselect(); legendOpen = true; renderLegend(); legendEl.classList.remove('tr-hidden'); sfx('click'); }
    function closeLegend() { legendOpen = false; legendEl.classList.add('tr-hidden'); }

    /* ----- hover card (PC mouse only; the panel shows the same and more on click) ----- */
    function hideHover() { hoverEl.classList.add('tr-hidden'); }
    function updateHover(p) {
      const id = p.y > headH && p.y < CH - footH ? hitNode(p, false) : null;
      hover = id;
      cv.style.cursor = id ? 'pointer' : 'grab';
      if (!id || id === selected || legendOpen) { hideHover(); return; }
      const n = META.byId(id), st = statusMap[id];
      const sc = st === 'buy' ? `<span class="tr-okc">Megvehető · ${n.cost} csillag</span>` : st === 'owned' ? 'Megszerezve' : st === 'poor' ? `<span class="tr-poorc">${n.cost} csillag kell</span>` : `${IC('lock', 12)} Zárva`;
      let sum = META.summary(id); if (sum.length > 90) sum = sum.slice(0, 88) + '…';
      hoverEl.innerHTML = `<b>${esc(n.name)}</b> <small>${sc}</small><div class="tr-h-nx">${esc(sum)}</div><div class="tr-h-k">Kattints a részletekért${st === 'buy' ? ' és a vásárláshoz' : ''}</div>`;
      hoverEl.classList.remove('tr-hidden');
      const hw = hoverEl.getBoundingClientRect().width / zr, hh = hoverEl.getBoundingClientRect().height / zr;
      const x = Math.max(6, Math.min(CW - hw - 6, p.x + 16)), y = Math.min(CH - footH - hh - 4, Math.max(headH, p.y + 16));
      hoverEl.style.left = x / comp + 'px'; hoverEl.style.top = y / comp + 'px';
    }

    /* ----- input: drag / wheel / pinch / click ----- */
    const pointers = new Map();
    let drag = null, pinch = null;
    function onDown(ev) {
      if (ev.button != null && ev.button > 0 && ev.pointerType === 'mouse') return;
      try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      const p = toLogical(ev);
      pointers.set(ev.pointerId, p);
      inertia = null;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const mid = { x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 };
        pinch = { d0:Math.hypot(a.x - b.x, a.y - b.y) || 1, z0:cam.z, w:toWorld(mid) }; userCam = true;
        drag = null;
      } else if (pointers.size === 1) {
        drag = { p0:p, c0:{ x:cam.x, y:cam.y }, moved:false, last:p, lt:performance.now(), vx:0, vy:0 };
      }
    }
    function onMove(ev) {
      const p = toLogical(ev);
      if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, p);
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const mid = { x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 };
        const z = clamp(pinch.z0 * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0, ZMIN, ZMAX);
        cam.z = tgt.z = z;
        cam.x = tgt.x = pinch.w.x - (mid.x - CW / 2) / z; cam.y = tgt.y = pinch.w.y - (mid.y - CH / 2) / z;
        anchor = null; return;
      }
      if (drag) {
        const dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
        // a finger wobbles more than a mouse: a larger threshold keeps taps as taps
        if (!drag.moved && Math.hypot(dx, dy) > (ev.pointerType === 'mouse' ? 5 : 10 / zr)) { drag.moved = true; userCam = true; root.classList.add('tr-dragging'); hideHover(); }
        if (drag.moved) {
          anchor = null;
          cam.x = tgt.x = drag.c0.x - dx / cam.z; cam.y = tgt.y = drag.c0.y - dy / cam.z;
          const now = performance.now(), dt = Math.max(1, now - drag.lt) / 1000;
          drag.vx = (drag.last.x - p.x) / cam.z / dt; drag.vy = (drag.last.y - p.y) / cam.z / dt;
          drag.last = p; drag.lt = now;
          return;
        }
      }
      if (!pointers.size && ev.pointerType === 'mouse') updateHover(p);
    }
    function onUp(ev) {
      const p = toLogical(ev);
      pointers.delete(ev.pointerId);
      if (pinch) { if (pointers.size < 2) pinch = null; drag = null; return; }
      if (!drag) return;
      const d = drag; drag = null; root.classList.remove('tr-dragging');
      if (d.moved) {
        if (performance.now() - d.lt < 80 && Math.hypot(d.vx, d.vy) > 60) inertia = { vx:clamp(d.vx, -4000, 4000), vy:clamp(d.vy, -4000, 4000) };
        return;
      }
      if (legendOpen) { closeLegend(); return; }
      const touch = ev.pointerType !== 'mouse';
      const id = hitNode(p, touch);
      // a finger on a sky too small to hit one star precisely: zoom in around the tap first (and select the nearest)
      const zTap = 44 / (40 * zr) * 1.2;
      if (touch && cam.z < zTap * 0.85) {
        userCam = true;
        if (id) select(id, zTap);
        else { const w = toWorld(p); anchor = { l:p, w }; tgt.z = clamp(zTap, ZMIN, ZMAX); }
        return;
      }
      if (!id) { deselect(); return; }
      if (id === selected) { if (statusMap[id] !== 'owned') tryBuy(id); return; }
      select(id);
    }
    function onCancel(ev) { pointers.delete(ev.pointerId); drag = null; pinch = null; root.classList.remove('tr-dragging'); }
    function onWheel(ev) {
      ev.preventDefault();
      const p = toLogical(ev);
      const dy = ev.deltaMode === 1 ? ev.deltaY * 30 : ev.deltaY;
      tgt.z = clamp(tgt.z * Math.exp(-dy * 0.0016), ZMIN, ZMAX);
      anchor = { l:p, w:toWorld(p) }; inertia = null; userCam = true; hideHover();
    }
    function zoomBy(f) {
      userCam = true;
      const c = selected ? toScreen(L.pos[selected].x, L.pos[selected].y) : { x:(CW - panelW) / 2, y:(headH + CH - footH) / 2 };
      anchor = { l:c, w:toWorld(c) }; tgt.z = clamp(tgt.z * f, ZMIN, ZMAX);
    }
    function onLeave() { hover = null; hideHover(); }
    function onKey(ev) {
      if (ev.target && ev.target.closest && ev.target.closest('input, textarea, select')) return;
      if (ev.key === 'Escape') {
        ev.stopPropagation(); ev.preventDefault();
        if (legendOpen) closeLegend(); else if (selected) deselect(); else close();
        return;
      }
      const step = 110 / cam.z;
      const keys = { ArrowLeft:[-step, 0], ArrowRight:[step, 0], ArrowUp:[0, -step], ArrowDown:[0, step] };
      if (keys[ev.key]) { userCam = true; anchor = null; tgt.x += keys[ev.key][0]; tgt.y += keys[ev.key][1]; ev.preventDefault(); return; }
      if (ev.key === '+' || ev.key === '=') zoomBy(1.35);
      else if (ev.key === '-') zoomBy(1 / 1.35);
      else if (ev.key === '0') { deselect(); overview(); }
      else if (ev.key === 'n' || ev.key === 'N') gotoNext();
      else if (ev.key === 'Enter' && selected) { ev.preventDefault(); tryBuy(selected); }
    }
    function close() { if (typeof o.onClose === 'function') o.onClose(); }

    root.querySelector('.tr-back').addEventListener('click', () => { sfx('click'); close(); });
    nextBtn.addEventListener('click', () => gotoNext());
    root.querySelector('.tr-ov').addEventListener('click', () => { sfx('click'); closeLegend(); deselect(); overview(); });
    root.querySelectorAll('.tr-zb').forEach(b => b.addEventListener('click', () => { sfx('click'); zoomBy(b.dataset.z === 'in' ? 1.4 : 1 / 1.4); }));
    root.querySelector('.tr-legb').addEventListener('click', () => { if (legendOpen) closeLegend(); else openLegend(); });
    legendEl.addEventListener('click', ev => { if (ev.target.closest('.tr-x')) closeLegend(); });
    panel.addEventListener('click', ev => {
      if (ev.target.closest('.tr-x')) { deselect(); return; }
      if (ev.target.closest('.tr-buy') && selected) tryBuy(selected);
    });
    respecBtn.addEventListener('click', () => {
      if (!respecArmed) {
        respecArmed = setTimeout(() => { respecArmed = 0; respecBtn.classList.remove('tr-armed'); refresh(); }, 3500);
        respecBtn.innerHTML = `${IC('hourglass', 16)} <span>Biztosan? Kattints újra</span>`;
        respecBtn.classList.add('tr-armed');
        return;
      }
      clearTimeout(respecArmed); respecArmed = 0; respecBtn.classList.remove('tr-armed');
      const back = META.spent(); META.reset(); sfx('upgrade');
      texts.length = 0;
      const h = AVATAR_ANCHOR().head;
      texts.push({ text:'A csillagok visszaszálltak', sub:`+${back} csillag vissza`, color:GOLD, x:h.x, y:h.y, t:0, dur:2.4 });
      burst = { t:0, color:'#cfd8ff' };
      for (const nn of META.NODES) rings.push({ x:L.pos[nn.id].x, y:L.pos[nn.id].y, t:-Math.random() * 0.3, dur:0.7, color:'#cfd8ff' });
      refresh();
      toast(`${IC('hourglass', 16)} Visszaállítva: +${back} csillag`);
    });
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onCancel);
    cv.addEventListener('pointerleave', onLeave);
    cv.addEventListener('wheel', onWheel, { passive:false });
    window.addEventListener('keydown', onKey, true);
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => resize()); ro.observe(root); }
    // window resize: fitApp() of index.html re-zooms #app in its own listener, so measure again on the next frame
    const onWinResize = () => { resize(); requestAnimationFrame(() => { if (alive) resize(); }); };
    window.addEventListener('resize', onWinResize);
    window.addEventListener('uizoom', onWinResize); // the zoom of #app changed: same CSS size, new pixel ratio
    if (window.visualViewport && mobile) visualViewport.addEventListener('resize', onWinResize);

    /* ----- purchase animation ----- */
    const AVATAR_ANCHOR = () => (typeof AVATAR !== 'undefined' ? AVATAR.anchor(AV_X, AV_Y, AV_S)
      : { chest:{ x:AV_X, y:AV_Y - 65 }, head:{ x:AV_X, y:AV_Y - 124 } });
    function startPurchase(n) {
      // 1) a spark flies from the wallet chip to the star
      const wr = walletEl.getBoundingClientRect(), rr2 = cv.getBoundingClientRect();
      const from = toWorld({ x:(wr.left + wr.width * 0.2 - rr2.left) / zr, y:(wr.top + wr.height / 2 - rr2.top) / zr });
      const to = L.pos[n.id];
      sparks.push({ from, to, ctrl:{ x:(from.x + to.x) / 2, y:Math.min(from.y, to.y) - 80 / cam.z }, t:0, dur:0.38, node:n });
      pending[n.id] = 1;
    }
    function igniteNode(n) {
      const p = L.pos[n.id], col = colorOf(n);
      delete pending[n.id];
      ignite[n.id] = 0;
      for (const r of n.req) if (META.owned(r)) edgeLit[r + '>' + n.id] = 0;
      rings.push({ x:p.x, y:p.y, t:0, dur:0.55, color:'#ffffff', r0:NODE_R[n.kind], r1:NODE_R[n.kind] + 34 });
      rings.push({ x:p.x, y:p.y, t:-0.1, dur:0.7, color:col, r0:NODE_R[n.kind], r1:NODE_R[n.kind] + 56 });
      for (let j = 0; j < 36 && particles.length < 450; j++) {
        const a = Math.random() * TAU, s = 50 + Math.random() * 110;
        particles.push({ x:p.x, y:p.y, vx:Math.cos(a) * s, vy:Math.sin(a) * s, life:0.5 + Math.random() * 0.5, t:0, color:j % 3 ? col : '#fff6d0', r:1 + Math.random() * 2 });
      }
      sfx('upgrade');
      // 2) the beam to the defender
      const to = AVATAR_ANCHOR().chest;
      const mx = (p.x + to.x) / 2, my = (p.y + to.y) / 2, dx = to.x - p.x, dy = to.y - p.y, len = Math.hypot(dx, dy) || 1;
      const side = (n.num || 1) % 2 ? 1 : -1;
      beams.push({ from:p, to, ctrl:{ x:mx - dy / len * 60 * side, y:my + dx / len * 60 * side - 30 }, t:-0.15, dur:0.55, color:col, node:n });
      raiseT = 1.7;
    }
    const bez = (b, u) => {
      const a = 1 - u;
      return { x:a * a * b.from.x + 2 * a * u * b.ctrl.x + u * u * b.to.x, y:a * a * b.from.y + 2 * a * u * b.ctrl.y + u * u * b.to.y };
    };

    /* ----- frame ----- */
    function update(dt) {
      time += dt;
      // camera easing (zoom in log space, anchored under the cursor while wheel-zooming)
      const f = 1 - Math.exp(-dt * 8);
      if (inertia) { tgt.x += inertia.vx * dt; tgt.y += inertia.vy * dt; cam.x = tgt.x; cam.y = tgt.y; const d = Math.exp(-dt * 4.5); inertia.vx *= d; inertia.vy *= d; if (Math.hypot(inertia.vx, inertia.vy) < 8) inertia = null; }
      cam.z = Math.exp(Math.log(cam.z) + (Math.log(tgt.z) - Math.log(cam.z)) * f);
      if (anchor) {
        cam.x = anchor.w.x - (anchor.l.x - CW / 2) / cam.z; cam.y = anchor.w.y - (anchor.l.y - CH / 2) / cam.z;
        tgt.x = anchor.w.x - (anchor.l.x - CW / 2) / tgt.z; tgt.y = anchor.w.y - (anchor.l.y - CH / 2) / tgt.z;
        if (Math.abs(Math.log(tgt.z / cam.z)) < 0.002) anchor = null;
      } else if (!drag && !pinch && !inertia) { cam.x += (tgt.x - cam.x) * f; cam.y += (tgt.y - cam.y) * f; }
      if (!drag && !pinch) {
        const bx = tgt.x, by = tgt.y;
        clampCam(tgt);
        if (anchor && Math.hypot(bx - tgt.x, by - tgt.y) > 0.5) anchor = null; // the edge wins over the cursor anchor
        if (inertia) { cam.x = tgt.x; cam.y = tgt.y; if (bx !== tgt.x) inertia.vx = 0; if (by !== tgt.y) inertia.vy = 0; }
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]; s.t += dt;
        const u = Math.min(1, s.t / s.dur), p = bez(s, ease(u));
        for (let j = 0; j < 3 && particles.length < 400; j++) particles.push({ x:p.x, y:p.y, vx:(Math.random() - 0.5) * 40, vy:(Math.random() - 0.5) * 40, life:0.35 + Math.random() * 0.25, t:0, color:'#ffe9a0', r:0.8 + Math.random() * 1.4 });
        if (u >= 1) { sparks.splice(i, 1); igniteNode(s.node); }
      }
      for (let i = beams.length - 1; i >= 0; i--) {
        const b = beams[i]; b.t += dt;
        if (b.t < 0) continue;
        const u = Math.min(1, b.t / b.dur), p = bez(b, u);
        for (let j = 0; j < 3 && particles.length < 400; j++) {
          particles.push({ x:p.x, y:p.y, vx:(Math.random() - 0.5) * 50, vy:(Math.random() - 0.5) * 50, life:0.5 + Math.random() * 0.3, t:0, color:b.color, r:1 + Math.random() * 1.8 });
        }
        if (u >= 1) {
          beams.splice(i, 1);
          burst = { t:0, color:b.color };
          const h = AVATAR_ANCHOR().head;
          let sub = META.summary(b.node.id); if (sub.length > 70) sub = sub.slice(0, 68) + '…';
          texts.length = 0; // the newest purchase replaces the previous floating text
          texts.push({ icon:b.node.kind === 'small' ? 'star4' : b.node.icon, text:b.node.name, sub, color:b.color, x:h.x, y:h.y, t:0, dur:2.4 });
          for (let j = 0; j < 30 && particles.length < 450; j++) {
            const a = Math.random() * TAU, s = 60 + Math.random() * 120;
            particles.push({ x:b.to.x, y:b.to.y, vx:Math.cos(a) * s, vy:Math.sin(a) * s * 0.8, life:0.6 + Math.random() * 0.5, t:0, color:b.color, r:1 + Math.random() * 2 });
          }
        }
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]; p.t += dt;
        if (p.t >= p.life) { particles.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94;
      }
      for (let i = texts.length - 1; i >= 0; i--) { texts[i].t += dt; if (texts[i].t >= texts[i].dur) texts.splice(i, 1); }
      for (let i = rings.length - 1; i >= 0; i--) { rings[i].t += dt; if (rings[i].t >= rings[i].dur) rings.splice(i, 1); }
      for (const id of Object.keys(shakes)) { shakes[id] -= dt; if (shakes[id] <= 0) delete shakes[id]; }
      for (const id of Object.keys(ignite)) { ignite[id] += dt; if (ignite[id] >= 0.9) delete ignite[id]; }
      for (const k of Object.keys(edgeLit)) { edgeLit[k] += dt; if (edgeLit[k] >= 0.45) delete edgeLit[k]; }
      if (burst) { burst.t += dt / 0.9; if (burst.t >= 1) burst = null; }
      if (raiseT > 0) raiseT = Math.max(0, raiseT - dt);
      nextShoot -= dt;
      if (nextShoot <= 0 && !shooting) {
        shooting = { x:CW * (0.1 + Math.random() * 0.8), y:headH + Math.random() * CH * 0.3, vx:260 + Math.random() * 160, vy:90 + Math.random() * 60, t:0, life:0.9 };
        if (Math.random() < 0.5) shooting.vx *= -1;
        nextShoot = 6 + Math.random() * 7;
      }
      if (shooting) { shooting.t += dt; shooting.x += shooting.vx * dt; shooting.y += shooting.vy * dt; if (shooting.t > shooting.life) shooting = null; }
    }

    function edgeState(a, b) {
      const sa = shownState(a), sb = shownState(b), oa = sa === 'owned', ob = sb === 'owned';
      if (oa && ob) return 2;
      if (oa && sb !== 'locked') return 1;
      return 0;
    }
    function drawLines(px) {
      g.lineCap = 'round';
      const dim = new Path2D(), lit = {}, avail = {};
      const add = (map, col, a, b) => { (map[col] || (map[col] = new Path2D())).moveTo(a.x, a.y); map[col].lineTo(b.x, b.y); };
      const grow = [];
      for (const n of META.NODES) {
        const col = colorOf(n), b = L.pos[n.id];
        const reqs = n.kind === 'bridge' ? [`${n.between[0]}08`, `${n.between[1]}07`] : n.req;
        for (const r of reqs) {
          const a = L.pos[r]; if (!a) continue;
          const key = r + '>' + n.id;
          if (edgeLit[key] != null) { grow.push({ a, b, col, u:edgeLit[key] / 0.45 }); continue; }
          const s = n.kind === 'bridge' ? (shownState(n.id) === 'owned' ? 2 : shownState(n.id) === 'locked' ? 0 : 1) : edgeState(r, n.id);
          if (s === 2) add(lit, col, a, b); else if (s === 1) add(avail, col, a, b); else { dim.moveTo(a.x, a.y); dim.lineTo(b.x, b.y); }
        }
      }
      g.setLineDash([3 / px * 1.6, 5 / px * 1.6]); g.strokeStyle = '#6a7aa8'; g.globalAlpha = 0.3; g.lineWidth = Math.max(1, 1.1 / px); g.stroke(dim); g.setLineDash([]);
      g.globalAlpha = 0.45 + 0.25 * Math.sin(time * 3);
      g.lineWidth = Math.max(1.4, 1.5 / px);
      for (const c in avail) { g.strokeStyle = c; g.stroke(avail[c]); }
      for (const c in lit) {
        g.strokeStyle = c; g.globalAlpha = 0.22; g.lineWidth = Math.max(5, 4 / px); g.stroke(lit[c]);
        g.globalAlpha = 0.95; g.lineWidth = Math.max(1.8, 1.7 / px); g.stroke(lit[c]);
      }
      for (const e of grow) { // the path from the parent lights up towards the newly bought star
        const u = ease(Math.min(1, e.u)), x = e.a.x + (e.b.x - e.a.x) * u, y = e.a.y + (e.b.y - e.a.y) * u;
        g.strokeStyle = e.col; g.globalAlpha = 0.25; g.lineWidth = Math.max(6, 5 / px);
        g.beginPath(); g.moveTo(e.a.x, e.a.y); g.lineTo(x, y); g.stroke();
        g.globalAlpha = 1; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(2, 2 / px); g.stroke();
        glow(g, x, y, 14, e.col, 0.9);
      }
      g.globalAlpha = 1;
    }
    function drawNodes(spx) {
      const pb = bucketPx(spx * dpr);
      for (const n of META.NODES) {
        const st = shownState(n.id), p = L.pos[n.id], col = colorOf(n);
        let x = p.x, y = p.y;
        if (shakes[n.id]) x += Math.sin(shakes[n.id] * 60) * 3 * (shakes[n.id] / 0.4);
        const ig = ignite[n.id], pop = ig != null ? 1 + 0.6 * Math.sin(Math.min(1, ig / 0.45) * Math.PI) : 1;
        const hov = hover === n.id || selected === n.id, r = NODE_R[n.kind] * (hov ? 1.15 : 1) * pop;
        if (st === 'owned') glow(g, x, y, r * 3.2 + Math.sin(time * 2 + x) * 1.5, col, 0.55);
        else if (st === 'buy') glow(g, x, y, r * 3, col, 0.28 + 0.2 * Math.sin(time * 4 + x * 0.01));
        if (ig != null) glow(g, x, y, r * 6, '#ffffff', 0.8 * (1 - ig / 0.9));
        if (hov) glow(g, x, y, r * 4, '#ffffff', 0.16);
        const spr = nodeSprite(n, st, pb), s = spr.half * (r / NODE_R[n.kind]);
        g.drawImage(spr, x - s, y - s, s * 2, s * 2);
        if (st === 'buy') { // a pulsing ring calls for attention
          const u = (time * 0.9 + (x + y) * 0.002) % 1;
          g.strokeStyle = col; g.globalAlpha = 0.7 * (1 - u); g.lineWidth = Math.max(1.2, 1.5 / spx);
          g.beginPath(); g.arc(x, y, r + 3 + u * 10, 0, TAU); g.stroke(); g.globalAlpha = 1;
        }
        if (ig != null) { // ignition rays
          const u = ig / 0.9; g.strokeStyle = '#fff6d0'; g.globalAlpha = 1 - u; g.lineWidth = Math.max(1.2, 1.5 / spx);
          g.beginPath();
          for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + u * 1.2, r0 = r + 4 + u * 10, r1 = r0 + 10 * (1 - u) + 4; g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); }
          g.stroke(); g.globalAlpha = 1;
        }
        if (n.kind !== 'small') {
          g.globalAlpha = st === 'owned' || st === 'buy' ? 1 : st === 'poor' ? 0.75 : 0.38;
          drawIcon(g, n.icon, x, y, r * (n.kind === 'capstone' ? 1.15 : 1.45));
          g.globalAlpha = 1;
          if (n.gate && st === 'locked' && !META.gateInfo(n.id).ok) drawIcon(g, 'lock', x + r * 0.85, y - r * 0.85, Math.max(11, 12 / spx));
        }
        if (selected === n.id) { // rotating selection ring, at least 8 px outside the star on screen
          const rr2 = r + Math.max(6, 9 / spx);
          g.strokeStyle = '#fff3c0'; g.lineWidth = Math.max(1.6, 2 / spx); g.setLineDash([5 / spx * 1.4, 4 / spx * 1.4]); g.lineDashOffset = -time * 12 / spx;
          g.beginPath(); g.arc(x, y, rr2, 0, TAU); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
        }
      }
    }
    // Screen-space sprites (fixed on-screen size): branch labels and cost badges.
    const labelCache = new Map();
    function labelSprite(b) {
      const pts = investMap[b.id] || 0, sc = dpr * comp, key = b.id + ':' + pts + ':' + sc.toFixed(2);
      let c = labelCache.get(key);
      if (c) return c;
      const m = document.createElement('canvas').getContext('2d');
      m.font = 'bold 15px Georgia, serif'; const w1 = m.measureText(b.name).width + 24;
      m.font = '12px Georgia, serif'; const sub = `${b.motto} · ${pts} pont`, w2 = m.measureText(sub).width;
      const w = Math.ceil(Math.max(w1, w2) + 16), h = 38;
      c = document.createElement('canvas'); c.width = Math.ceil(w * sc); c.height = Math.ceil(h * sc);
      const lg = c.getContext('2d'); lg.scale(sc, sc);
      lg.fillStyle = 'rgba(3,5,14,.55)'; rrect(lg, 0, 0, w, h, 9); lg.fill();
      lg.textAlign = 'left'; lg.textBaseline = 'middle';
      lg.font = 'bold 15px Georgia, serif';
      const x0 = (w - w1) / 2;
      drawIcon(lg, b.icon, x0 + 9, 12, 18);
      lg.fillStyle = '#000'; lg.fillText(b.name, x0 + 22 + 1, 13); lg.fillStyle = b.glow; lg.fillText(b.name, x0 + 22, 12);
      lg.textAlign = 'center'; lg.font = '12px Georgia, serif'; lg.fillStyle = '#d4dbf2'; lg.fillText(sub, w / 2, 28);
      c.lw = w * comp; c.lh = h * comp;
      labelCache.set(key, c);
      return c;
    }
    function badgeSprite(cost) {
      const sc = dpr * comp, key = 'b' + cost + ':' + sc.toFixed(2);
      let c = labelCache.get(key);
      if (c) return c;
      const w = cost > 9 ? 34 : 28, h = 17;
      c = document.createElement('canvas'); c.width = Math.ceil(w * sc); c.height = Math.ceil(h * sc);
      const lg = c.getContext('2d'); lg.scale(sc, sc);
      lg.fillStyle = '#e8c46a'; rrect(lg, 0.5, 0.5, w - 1, h - 1, 8); lg.fill();
      lg.strokeStyle = '#fff3c4'; lg.lineWidth = 1; lg.stroke();
      lg.fillStyle = '#2a1a04'; lg.font = 'bold 12px Georgia, serif'; lg.textAlign = 'left'; lg.textBaseline = 'middle';
      lg.fillText(String(cost), 5, h / 2 + 0.5);
      drawIcon(lg, 'star4', w - 8, h / 2, 12);
      c.lw = w * comp; c.lh = h * comp;
      labelCache.set(key, c);
      return c;
    }
    function rrect(cg, x, y, w, h, r) {
      cg.beginPath(); cg.moveTo(x + r, y); cg.arcTo(x + w, y, x + w, y + h, r); cg.arcTo(x + w, y + h, x, y + h, r); cg.arcTo(x, y + h, x, y, r); cg.arcTo(x, y, x + w, y, r); cg.closePath();
    }

    function render(dt) {
      const z = cam.z, spx = z;               // CSS px per world unit
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (skyGrad) g.drawImage(skyGrad, 0, 0); else { g.fillStyle = '#03050e'; g.fillRect(0, 0, cv.width, cv.height); }
      // parallax star tiles (screen space)
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const [tile, par] of [[tileFar, 0.18], [tileNear, 0.4]]) {
        if (!tile) continue;
        const offX = (((-cam.x * z * par) % TILE) + TILE) % TILE - TILE, offY = (((-cam.y * z * par) % TILE) + TILE) % TILE - TILE;
        for (let ty = offY; ty < CH; ty += TILE) for (let tx = offX; tx < CW; tx += TILE) g.drawImage(tile, tx, ty, TILE, TILE);
      }
      // world space
      g.setTransform(dpr * z, 0, 0, dpr * z, dpr * (CW / 2 - cam.x * z), dpr * (CH / 2 - cam.y * z));
      if (nebula) g.drawImage(nebula, WORLD.x0, WORLD.y0, WORLD.x1 - WORLD.x0, WORLD.y1 - WORLD.y0);
      // ring guides and spokes
      g.strokeStyle = 'rgba(160,180,230,.12)'; g.lineWidth = 1 / z; g.setLineDash([2 / z, 6 / z]);
      g.beginPath();
      for (const rv of [1, 2, 3, 4, 5.3]) { const Rr = R0 + (rv - 1) * DR; g.moveTo(CX + Rr * SX, CY); g.ellipse(CX, CY, Rr * SX, Rr * SY, 0, 0, TAU); }
      g.stroke(); g.setLineDash([]);
      META.BRANCHES.forEach((b, i) => {
        const a = skyPos(branchAngle(i), 0.45, 0), e = skyPos(branchAngle(i), 1, 0);
        g.strokeStyle = b.glow; g.globalAlpha = 0.22; g.lineWidth = Math.max(1.2, 1.2 / z);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(e.x, e.y); g.stroke();
      });
      g.globalAlpha = 1;
      g.fillStyle = '#ffffff';
      for (const s of twinkles) {
        g.globalAlpha = 0.2 + 0.7 * (0.5 + 0.5 * Math.sin(time * s.sp + s.ph));
        const r = Math.max(s.r, 1.2 / z); g.fillRect(s.x - r / 2, s.y - r / 2, r, r);
      }
      g.globalAlpha = 1;
      // centre: glow, the baked dais, turning tick ring
      glow(g, CX, AV_Y - 50, 130, '#3a4a9a', 0.4);
      const dp = bucketPx(dpr * z), ds = daisSprite(dp);
      g.drawImage(ds, CX - 95, AV_Y + 2 - 35, 190, 70);
      g.save(); g.translate(CX, AV_Y + 2); g.scale(1, 0.3);
      g.strokeStyle = GOLD; g.globalAlpha = 0.5; g.lineWidth = Math.max(1.2, 1.4 / z);
      g.beginPath();
      for (let i = 0; i < 28; i++) { const a = i / 28 * TAU + time * 0.15, r1 = i % 4 ? 52 : 58; g.moveTo(Math.cos(a) * 46, Math.sin(a) * 46); g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); }
      g.stroke(); g.restore(); g.globalAlpha = 1;
      drawLines(spx);
      drawNodes(spx);
      const raise = raiseT > 0 ? Math.min(1, (1.7 - raiseT) / 0.25, raiseT / 0.4) : 0;
      if (typeof AVATAR !== 'undefined') AVATAR.draw(g, AV_X, AV_Y, AV_S, time, investMap, { raise, burst });
      // effects
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const b of beams) {
        if (b.t < 0) continue;
        const u = Math.min(1, b.t / b.dur), h = bez(b, u);
        g.strokeStyle = b.color; g.lineWidth = Math.max(2.5, 2.5 / z); g.globalAlpha = 0.85; g.beginPath();
        for (let s = Math.max(0, u - 0.35); s <= u + 0.001; s += 0.03) { const q = bez(b, Math.min(u, s)); g.lineTo(q.x, q.y); }
        g.stroke(); g.globalAlpha = 1;
        glow(g, h.x, h.y, 16, b.color, 0.9);
      }
      for (const s of sparks) {
        const u = Math.min(1, s.t / s.dur), h = bez(s, ease(u));
        glow(g, h.x, h.y, 22 / Math.max(0.5, z) * 0.7, '#ffd870', 1);
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(h.x, h.y, 2.6 / Math.max(0.5, z), 0, TAU); g.fill();
      }
      for (const p of particles) {
        g.globalAlpha = 1 - p.t / p.life; g.fillStyle = p.color;
        const r = Math.max(p.r, 1.4 / z); g.fillRect(p.x - r / 2, p.y - r / 2, r, r);
      }
      for (const r of rings) {
        if (r.t < 0) continue;
        const u = r.t / r.dur; g.strokeStyle = r.color; g.globalAlpha = 1 - u; g.lineWidth = Math.max(2, 2 / z);
        const r0 = r.r0 != null ? r.r0 : 6, r1 = r.r1 != null ? r.r1 : 32;
        g.beginPath(); g.arc(r.x, r.y, r0 + (r1 - r0) * ease(u), 0, TAU); g.stroke();
      }
      g.restore(); g.globalAlpha = 1;

      // screen space: labels, cost badges, floating texts, shooting star
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const b of META.BRANCHES) {
        const a = L.lab[b.id], s = toScreen(a.x, a.y), c = labelSprite(b);
        if (s.x < -c.lw || s.x > CW + c.lw || s.y < -c.lh || s.y > CH + c.lh) continue;
        g.drawImage(c, Math.round(s.x - c.lw / 2), Math.round(s.y - c.lh / 2), c.lw, c.lh);
      }
      if (z >= 1.15) { // cost badges once the stars are far enough apart on screen
        for (const n of META.NODES) {
          if (shownState(n.id) !== 'buy') continue;
          const p = L.pos[n.id], s = toScreen(p.x, p.y), c = badgeSprite(n.cost), off = NODE_R[n.kind] * z * 0.75 + 2;
          g.drawImage(c, Math.round(s.x + off), Math.round(s.y - off - c.lh * 0.8), c.lw, c.lh);
        }
      }
      for (const tx of texts) {
        const u = tx.t / tx.dur, a = u < 0.1 ? u / 0.1 : u > 0.65 ? 1 - (u - 0.65) / 0.35 : 1, s = toScreen(tx.x, tx.y), y = s.y - 50 * u * comp;
        g.globalAlpha = Math.max(0, a); g.textAlign = 'center'; g.textBaseline = 'middle';
        const fs = Math.round(19 * comp), fs2 = Math.round(13 * comp);
        g.font = `bold ${fs}px Georgia, serif`;
        const tw = g.measureText(tx.text).width, isz = tx.icon ? fs * 1.25 : 0, w = tw + (isz ? isz + 6 : 0), x0 = s.x - w / 2;
        g.textAlign = 'left';
        g.fillStyle = '#000'; g.fillText(tx.text, x0 + (isz ? isz + 6 : 0) + 1.3, y + 1.3);
        g.fillStyle = tx.color; g.fillText(tx.text, x0 + (isz ? isz + 6 : 0), y);
        if (isz) drawIcon(g, tx.icon, x0 + isz / 2, y, isz);
        g.textAlign = 'center';
        if (tx.sub) { g.font = `${fs2}px Georgia, serif`; g.fillStyle = '#000'; g.fillText(tx.sub, s.x + 1, y + fs + 1); g.fillStyle = '#f6eedc'; g.fillText(tx.sub, s.x, y + fs); }
      }
      g.globalAlpha = 1;
      if (shooting) {
        const u = shooting.t / shooting.life, len = 0.12;
        g.strokeStyle = '#ffffff'; g.globalAlpha = Math.sin(u * Math.PI) * 0.8; g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(shooting.x, shooting.y); g.lineTo(shooting.x - shooting.vx * len, shooting.y - shooting.vy * len); g.stroke();
        g.globalAlpha = 1;
      }
    }
    function frame(now) {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      update(dt);
      render(dt);
    }

    // one-off notice about the refund of the old tree
    if (META.state.oldRefund > 0 && !META.state.refundSeen) {
      noticeEl.innerHTML = `A régi „A házak fája” helyett itt az új égbolt! Minden korábban elköltött pontodat visszakaptad: <b>+${META.state.oldRefund}</b> csillag.`;
      noticeEl.classList.remove('tr-hidden');
      if (META.ackNotice) META.ackNotice();
      setTimeout(() => noticeEl.classList.add('tr-hidden'), 9000);
    }

    nebula = bakeNebula(L);
    refresh();
    resize();
    overview();
    Object.assign(cam, tgt); clampCam(cam);
    started = true;
    // the root may get its final size a frame later (overlay layout): fit again then
    requestAnimationFrame(() => { if (alive) { resize(); if (!userCam && !selected) { overview(); Object.assign(cam, tgt); } } });
    raf = requestAnimationFrame(frame);
    // read-only probe for the test pages (tools/tree-game.html): camera, sizes and a star's position on the canvas
    root._probe = id => ({ cam:Object.assign({}, cam), CW, CH, zr, comp, headH, footH, panelW, zFit, selected, at:id && L.pos[id] ? toScreen(L.pos[id].x, L.pos[id].y) : null });
    // controller hook (js/gamepad.js): every star as a client point, and the same action as a click on it
    root._pad = {
      nodes:() => {
        const r = cv.getBoundingClientRect(), zx = r.width / (cv.offsetWidth || r.width) || 1, zy = r.height / (cv.offsetHeight || r.height) || 1;
        return Object.keys(L.pos).map(id => { const p = toScreen(L.pos[id].x, L.pos[id].y); return { id, x:r.left + p.x * zx, y:r.top + p.y * zy }; });
      },
      activate:id => { if (!L.pos[id]) return; if (id === selected) { if (statusMap[id] !== 'owned') tryBuy(id); } else select(id); },
      selected:() => selected,
    };

    return {
      destroy() {
        alive = false; cancelAnimationFrame(raf);
        if (respecArmed) clearTimeout(respecArmed);
        clearTimeout(toastT);
        window.removeEventListener('keydown', onKey, true);
        if (ro) ro.disconnect();
        window.removeEventListener('resize', onWinResize);
        window.removeEventListener('uizoom', onWinResize);
        if (window.visualViewport && mobile) visualViewport.removeEventListener('resize', onWinResize);
        root.remove();
      },
      refresh,
    };
  }

  return { mount };
})();
