'use strict';
/*
 * CAMPAIGNUI — the world map screen of the campaign ("Hadjárat", SPEC-v20.md, package B).
 *   const ui = CAMPAIGNUI.mount(hostEl, { onStart(levelId, mode, loadout), onBack });  ui.refresh();  ui.destroy();
 * (CAMPAIGN.show(hostEl, opts) calls this.)
 *
 * Layout: a header (back, title, star and hero chips), chapter tabs (main chapters, then the gold-framed legendary
 * chapters; not built ones greyed "Hamarosan"), the illustrated map of the chosen chapter with banner nodes along an
 * inked route, and the level panel (story, best stars, "új" cards, loadout picker, Start).
 * The map: per-chapter painters draw the real place (PAINT), every level gets a landmark vignette (LANDMARK / LM),
 * legendary chapters are gold parchment with a large creature drawing, locked chapters are fogged. All of that is
 * baked into one canvas per size / chapter / lock state. A second canvas (makeFx) adds light ambient animation at
 * ~30 fps (clouds or fog, birds or bats, window flicker, water glints, the Express in chapter 1, smoke, the wand light
 * on the current node) and runs the one-off animations: the Marauder's-Map reveal on the first open of a chapter and
 * the path drawing itself to a newly unlocked node. Chapters slide when switched (swipe on touch); a hover preview
 * shows the level's stars, gimmick and boss. Everything is sized from the host element; phone rules live under
 * html.mobile in css/campaign.css.
 */
const CAMPAIGNUI = (() => {
  const TAU = Math.PI * 2;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);
  const IC = (n, s, cls) => (typeof ICON !== 'undefined' ? ICON.html(n, s, cls) : '');
  const BOSS_ICON = { fenrir:'wolf', dolohov:'dolohov', bellatrix:'bellatrix', bazilliszkusz:'basilisk', lucius:'deatheater', voldemort:'skull',
    bolyhoska:'dog3', aragog:'spider', squid:'squid', mennydorgo:'dragon' };
  const BOSS_NAME = { fenrir:'Fenrir Greyback', dolohov:'Antonin Dolohov', bellatrix:'Bellatrix Lestrange', bazilliszkusz:'a Baziliszkusz', lucius:'Lucius Malfoy',
    voldemort:'Voldemort', bolyhoska:'Bolyhoska', aragog:'Aragog', squid:'az óriáspolip', mennydorgo:'a Magyar mennydörgő' };
  // Node positions (0..1 inside the node area) per chapter; other chapters get a generic winding route
  const LAYOUT = {
    1:[[0.03, 0.72], [0.17, 0.42], [0.31, 0.70], [0.44, 0.38], [0.56, 0.66], [0.68, 0.30], [0.82, 0.58], [0.97, 0.36]],
    2:[[0.03, 0.40], [0.16, 0.70], [0.29, 0.38], [0.42, 0.66], [0.55, 0.34], [0.68, 0.64], [0.82, 0.36], [0.97, 0.62]],
    L2:[[0.03, 0.66], [0.16, 0.38], [0.30, 0.68], [0.43, 0.40], [0.57, 0.70], [0.70, 0.42], [0.83, 0.70], [0.97, 0.44]],
    3:[[0.03, 0.62], [0.16, 0.36], [0.29, 0.66], [0.42, 0.40], [0.55, 0.70], [0.68, 0.40], [0.82, 0.66], [0.97, 0.40]],
    L3:[[0.03, 0.42], [0.16, 0.70], [0.30, 0.44], [0.43, 0.72], [0.57, 0.42], [0.70, 0.70], [0.83, 0.42], [0.97, 0.66]],
    4:[[0.03, 0.40], [0.16, 0.68], [0.29, 0.40], [0.42, 0.70], [0.55, 0.42], [0.68, 0.72], [0.82, 0.44], [0.97, 0.66]],
    7:[[0.03, 0.64], [0.16, 0.38], [0.29, 0.66], [0.42, 0.36], [0.55, 0.64], [0.68, 0.36], [0.82, 0.62], [0.97, 0.40]],
    L1:[[0.03, 0.36], [0.16, 0.66], [0.30, 0.40], [0.43, 0.70], [0.56, 0.42], [0.69, 0.72], [0.83, 0.46], [0.97, 0.68]],
    5:[[0.03, 0.66], [0.16, 0.40], [0.29, 0.68], [0.42, 0.42], [0.55, 0.70], [0.68, 0.40], [0.82, 0.66], [0.97, 0.42]],
    6:[[0.03, 0.42], [0.16, 0.70], [0.29, 0.44], [0.42, 0.72], [0.55, 0.44], [0.68, 0.70], [0.82, 0.40], [0.97, 0.64]],
    L4:[[0.03, 0.64], [0.16, 0.38], [0.30, 0.66], [0.43, 0.40], [0.57, 0.70], [0.70, 0.44], [0.83, 0.70], [0.97, 0.46]],
  };
  function layout(ch, n) {
    if (LAYOUT[ch.id] && LAYOUT[ch.id].length === n) return LAYOUT[ch.id];
    const out = [], seed = typeof ch.id === 'number' ? ch.id : 10 + ch.n;
    for (let i = 0; i < n; i++) out.push([0.03 + 0.94 * i / Math.max(1, n - 1), 0.52 + Math.sin(i * 1.9 + seed) * 0.2 + (i % 2 ? 0.08 : -0.08)]);
    return out;
  }
  function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  const dprOf = () => (typeof uiPixelRatio === 'function' ? uiPixelRatio(3) : Math.max(1, Math.min(3, window.devicePixelRatio || 1)));
  const ink = a => `rgba(58,32,16,${a})`;
  const SCRIPT = '"Segoe Script", "Lucida Handwriting", "Brush Script MT", Georgia, serif';

  /* ================= baked parchment + illustrated chapter maps (cached per size, chapter and lock state) ================= */
  const bgCache = new Map();
  const hh = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  /* ----- painted terrain kit (only used while baking, so gradients, sprites and composite modes are fine here) ----- */
  const hexRgb = h => { let c = h.replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join(''); const n = parseInt(c, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  // lightens (amt > 0) or darkens (amt < 0) a #hex colour; returns 'r,g,b' for rgba() strings
  const tone = (h, amt) => hexRgb(h).map(v => Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)).join(',');
  const rgbOf = (h, amt) => `rgb(${tone(h, amt || 0)})`;
  const softCache = new Map();
  // a soft round dab (radial falloff) in one colour, drawn scaled: the brush of the painted map
  function soft(rgb) {
    let c = softCache.get(rgb); if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.5, `rgba(${rgb},.6)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    if (softCache.size > 80) softCache.clear();
    softCache.set(rgb, c); return c;
  }
  function dab(g, rgb, x, y, rx, ry, a) { if (a <= 0) return; g.globalAlpha = Math.min(1, a); g.drawImage(soft(rgb), x - rx, y - ry, rx * 2, ry * 2); g.globalAlpha = 1; }
  let GRAIN = null;
  function grain() { // a 128 px tile of canvas grain for an overlay pattern
    if (GRAIN) return GRAIN;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), r = rng(9173), id = g.createImageData(128, 128);
    for (let i = 0; i < id.data.length; i += 4) { const v = 128 + (r() - 0.5) * 90 | 0; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    g.putImageData(id, 0, 0); GRAIN = c; return c;
  }
  // Ground palettes per chapter: g = [base, light, dark], soil = paths and bare patches; flags pick the brushwork
  const PAL = {
    1:{ g:['#768a56', '#93a26a', '#556a40'], soil:'#8c7752', grass:true, snow:true },
    2:{ g:['#3d5c33', '#557440', '#283f24'], soil:'#5e4a32', grass:true },
    3:{ g:['#6a9650', '#88b062', '#4a7638'], soil:'#94805a', grass:true },
    4:{ g:['#47564c', '#5c6c5e', '#2e3a33'], soil:'#3e463e', stone:[30, 22] },
    5:{ g:['#6a6862', '#84827a', '#4e4c48'], soil:'#57534c', stone:[18, 12] },
    6:{ g:['#70876c', '#8ca286', '#52654c'], soil:'#837b68', grass:true, frost:true },
    7:{ g:['#666644', '#7c7850', '#46462e'], soil:'#5e4a34', grass:true, scorch:true },
    L1:{ g:['#688a4c', '#82a45c', '#4a6a3a'], soil:'#867152', grass:true },
    L2:{ g:['#334a2b', '#486236', '#21341d'], soil:'#4c3c2a', grass:true },
    L3:{ g:['#356473', '#4b7f8c', '#22495a'], soil:'#7a7458', water:true },
    L4:{ g:['#665646', '#7e6c58', '#463a30'], soil:'#5a4836', scorch:true },
  };
  const palOf = ch => PAL[ch.id] || PAL[1];
  // The painted ground of a chapter: base light, smooth colour variation, dabs of light and shade, brushwork, grain
  function terrainBase(g, W, H, ch, seed) {
    const P = palOf(ch), r = rng(seed), area = W * H / 140000;
    const lg = g.createLinearGradient(0, 0, W, H);
    lg.addColorStop(0, P.g[1]); lg.addColorStop(0.55, P.g[0]); lg.addColorStop(1, P.g[2]);
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
    // low-frequency variation: a tiny random canvas scaled up smoothly reads as natural patches of growth
    const nw = Math.max(8, Math.round(W / 36)), nh = Math.max(6, Math.round(H / 36)), n = document.createElement('canvas');
    n.width = nw; n.height = nh;
    const ng = n.getContext('2d'), cols = [P.g[0], P.g[1], P.g[2], P.soil];
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { ng.fillStyle = cols[r() < 0.1 ? 3 : Math.floor(r() * 3)]; ng.fillRect(x, y, 1, 1); }
    g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.globalAlpha = 0.55; g.drawImage(n, 0, 0, W, H); g.restore();
    for (let i = 0; i < 24 * area; i++) dab(g, tone(P.g[1], 0.2), r() * W, r() * H, 30 + r() * 80, 18 + r() * 44, 0.2);
    for (let i = 0; i < 20 * area; i++) dab(g, tone(P.g[2], -0.3), r() * W, r() * H, 30 + r() * 90, 18 + r() * 50, 0.22);
    if (P.grass) { // short brush strokes of grass in three tones, batched per tone
      const tones = [tone(P.g[2], -0.2), tone(P.g[1], 0.12), tone(P.g[1], 0.3)];
      for (let b = 0; b < 3; b++) {
        g.strokeStyle = `rgba(${tones[b]},${b === 2 ? 0.35 : 0.45})`; g.lineWidth = b === 2 ? 0.8 : 1; g.beginPath();
        for (let i = 0, nn = W * H / 160; i < nn; i++) { const x = r() * W, y = r() * H, h = 1.6 + r() * 3.4; g.moveTo(x, y); g.lineTo(x + (r() - 0.6) * 2, y - h); }
        g.stroke();
      }
    }
    if (P.stone) { // big worn slabs: a mortar grid with each slab shaded a little differently
      const [sw, sh] = P.stone;
      for (let y = 0, row = 0; y < H; y += sh, row++) for (let x = -(row % 2) * sw / 2; x < W; x += sw) {
        g.fillStyle = `rgba(${tone(P.g[0], (r() - 0.5) * 0.3)},.55)`; g.fillRect(x + 1, y + 1, sw - 2, sh - 2);
        g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x + 1, y + 1, sw - 2, 1);
      }
      g.strokeStyle = 'rgba(15,18,16,.35)'; g.lineWidth = 0.8; g.beginPath();
      for (let y = 0, row = 0; y < H; y += sh, row++) { g.moveTo(0, y); g.lineTo(W, y); for (let x = -(row % 2) * sw / 2; x < W; x += sw) { g.moveTo(x, y); g.lineTo(x, y + sh); } }
      g.stroke();
    }
    if (P.water) { // the lake bed: light caustic veins and dark weed beds
      for (let i = 0; i < 14 * area; i++) dab(g, '20,40,46', r() * W, r() * H, 30 + r() * 60, 14 + r() * 30, 0.3);
      g.strokeStyle = 'rgba(170,220,230,.12)'; g.lineWidth = 1.2; g.beginPath();
      for (let i = 0; i < 120 * area; i++) { const x = r() * W, y = r() * H; g.moveTo(x, y); g.quadraticCurveTo(x + 8, y - 6 + r() * 12, x + 14 + r() * 10, y + (r() - 0.5) * 8); }
      g.stroke();
    }
    if (P.frost) { g.fillStyle = 'rgba(235,242,250,.35)'; for (let i = 0; i < W * H / 90; i++) g.fillRect(r() * W, r() * H, 1, 1); for (let i = 0; i < 10 * area; i++) dab(g, '235,240,248', r() * W, r() * H, 30 + r() * 60, 14 + r() * 26, 0.16); }
    if (P.scorch) for (let i = 0; i < 14 * area; i++) dab(g, '30,22,16', r() * W, r() * H, 18 + r() * 40, 10 + r() * 22, 0.32);
    g.save(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.2; g.fillStyle = g.createPattern(grain(), 'repeat'); g.fillRect(0, 0, W, H); g.restore();
  }
  // Light from the upper left, shade toward the lower right, a soft vignette: drawn over everything painted
  function sceneLight(g, W, H, dark) {
    const lg = g.createLinearGradient(0, 0, W, H);
    lg.addColorStop(0, 'rgba(255,236,190,.14)'); lg.addColorStop(0.45, 'rgba(255,236,190,0)'); lg.addColorStop(1, `rgba(16,20,40,${dark ? 0.34 : 0.24})`);
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
    const vg = g.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.35, W / 2, H * 0.55, Math.max(W, H) * 0.72);
    vg.addColorStop(0, 'rgba(10,8,14,0)'); vg.addColorStop(1, `rgba(10,8,14,${dark ? 0.55 : 0.4})`);
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
  }
  // The frame: dark carved wood with a gilt inner line (legendary chapters: a broad gold frame with corner gems)
  function mapFrame(g, W, H, leg) {
    g.save();
    const wood = g.createLinearGradient(0, 0, 0, H);
    if (leg) { wood.addColorStop(0, '#f2d27a'); wood.addColorStop(0.5, '#b8862a'); wood.addColorStop(1, '#7a5210'); }
    else { wood.addColorStop(0, '#5a3c22'); wood.addColorStop(0.5, '#3a2414'); wood.addColorStop(1, '#24160a'); }
    g.strokeStyle = wood; g.lineWidth = leg ? 12 : 10; g.strokeRect(5, 5, W - 10, H - 10);
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 2; g.strokeRect(11, 11, W - 22, H - 22);
    g.strokeStyle = leg ? 'rgba(255,240,170,.9)' : 'rgba(214,176,96,.85)'; g.lineWidth = 1.2; g.strokeRect(12.5, 12.5, W - 25, H - 25);
    g.strokeStyle = leg ? 'rgba(120,80,10,.7)' : 'rgba(255,230,170,.18)'; g.lineWidth = 1; g.strokeRect(1.5, 1.5, W - 3, H - 3);
    for (const [x, y] of [[8, 8], [W - 8, 8], [8, H - 8], [W - 8, H - 8]]) {
      g.fillStyle = leg ? '#fff0b0' : '#d6b060'; g.beginPath(); g.arc(x, y, leg ? 6 : 4.5, 0, TAU); g.fill();
      g.fillStyle = leg ? '#a01818' : '#5a3c22'; g.beginPath(); g.arc(x, y, leg ? 3.2 : 2, 0, TAU); g.fill();
    }
    g.restore();
  }
  // Painted clouds (the fog of war over a locked chapter and the cover the reveal opens): white puffs, grey undersides
  function cloudBank(g, W, H, r, n, a) {
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = r() * H, s = 40 + r() * 70;
      dab(g, '70,72,86', x + s * 0.25, y + s * 0.3, s * 1.3, s * 0.6, a * 0.35);
      for (let k = 0; k < 5; k++) { const ox = (r() - 0.5) * s * 1.6, oy = (r() - 0.6) * s * 0.5; dab(g, '200,204,214', x + ox, y + oy + s * 0.12, s * 0.7, s * 0.5, a * 0.8); dab(g, '250,250,252', x + ox - s * 0.12, y + oy - s * 0.08, s * 0.55, s * 0.42, a); }
    }
  }

  /* ----- drawing helpers ----- */
  const PAPER = '#d9cca9'; // the plaster / stone base colour of every drawn object; tints colour it
  let AMB = null; // the ambient record of the map being baked (windows, water, chimneys ...)
  let BAKE = { soil:'#8c7752', snow:false }; // style switches of the chapter being baked (snow on the roofs ...)
  function wash(g, x, y, rx, ry, rgb, a, r) {
    // several soft offset blobs make an irregular watercolour patch
    for (let i = 0; i < 5; i++) {
      const ox = (r() - 0.5) * rx * 0.5, oy = (r() - 0.5) * ry * 0.5, k = 0.6 + r() * 0.5;
      g.save(); g.translate(x + ox, y + oy); g.scale(1, ry / rx);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx * k);
      gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(0.7, `rgba(${rgb},${a * 0.55})`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx * k, 0, TAU); g.fill(); g.restore();
    }
  }
  function blobPath(x, y, rx, ry, r, n) {
    const p = new Path2D(), q = [];
    for (let i = 0; i < n; i++) { const a = i / n * TAU, k = 0.82 + r() * 0.3; q.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k]); }
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let m = mid(q[n - 1], q[0]); p.moveTo(m[0], m[1]);
    for (let i = 0; i < n; i++) { const b = q[i], c = mid(q[i], q[(i + 1) % n]); p.quadraticCurveTo(b[0], b[1], c[0], c[1]); }
    p.closePath(); return p;
  }
  const fillStroke = (g, p, fill) => { g.fillStyle = fill || PAPER; g.fill(p); g.stroke(p); };
  // the ink-era tints are painted at full strength now (a tint of .3 over the plaster base becomes a real colour)
  const tintP = (g, p, rgb, a) => { g.fillStyle = `rgba(${rgb},${Math.min(0.9, a * 2.5)})`; g.fill(p); };
  // the ground a landmark stands on: a soft contact shadow and a patch of trodden soil
  function groundPatch(g, x, y, w) { dab(g, '20,16,10', x + w * 0.15, y + 2, w * 1.25, w * 0.42, 0.32); dab(g, tone(BAKE.soil, 0.05), x, y, w * 1.05, w * 0.34, 0.45); }
  const win = (x, y, warm) => { if (AMB) AMB.win.push([x, y, warm ? 1 : 0]); };
  const line = (g, pts) => { g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke(); };

  // Small ink glyphs scattered as scenery
  const glyph = {
    house(g, x, y, s, r) { // a gabled cottage in three-quarter view: lit gable end, shaded side wall, roof plane, a lit window
      const w = 11 * s, h = 7.5 * s, ph = 6.5 * s, dx = 5 * s, dy = -2.8 * s;
      const roofs = BAKE.snow ? ['#eef2f6', '#dfe6ee'] : r() < 0.5 ? ['#9a4a32', '#7a3624'] : ['#5a5a6e', '#44465a'];
      const walls = r() < 0.6 ? '#d8c8a4' : '#b8a888';
      const L = x - w / 2, R = x + w / 2, top = y - h;
      const side = new Path2D(); side.moveTo(R, y); side.lineTo(R + dx, y + dy); side.lineTo(R + dx, top + dy); side.lineTo(R, top); side.closePath();
      g.fillStyle = rgbOf(walls, -0.38); g.fill(side); g.stroke(side);
      const roof = new Path2D(); roof.moveTo(R + 1 * s, top + 0.6 * s); roof.lineTo(x, top - ph); roof.lineTo(x + dx, top - ph + dy); roof.lineTo(R + dx + 1 * s, top + dy + 0.6 * s); roof.closePath();
      g.fillStyle = roofs[1]; g.fill(roof); g.stroke(roof);
      const front = new Path2D(); front.moveTo(L, y); front.lineTo(R, y); front.lineTo(R, top); front.lineTo(x, top - ph); front.lineTo(L, top); front.closePath();
      g.fillStyle = walls; g.fill(front); g.stroke(front);
      const eave = new Path2D(); eave.moveTo(L - 1.2 * s, top + 0.6 * s); eave.lineTo(x, top - ph - 0.8 * s); eave.lineTo(R + 1.2 * s, top + 0.6 * s); eave.lineTo(x, top - ph + 1.2 * s); eave.closePath();
      g.fillStyle = roofs[0]; g.fill(eave);
      if (BAKE.snow) { g.fillStyle = 'rgba(255,255,255,.85)'; g.fill(roof); }
      g.fillStyle = 'rgba(60,40,24,.85)'; g.fillRect(x - 1.4 * s, y - 4.5 * s, 2.8 * s, 4.5 * s);
      g.fillStyle = 'rgba(255,196,90,.95)'; g.fillRect(x + w * 0.18, y - h * 0.7, 2.2 * s, 2.2 * s); win(x + w * 0.18 + 1.1 * s, y - h * 0.7 + 1.1 * s, 1);
      if (r() < 0.6) { const cx = x + dx * 0.6, cy = top - ph * 0.55 + dy * 0.6; g.fillStyle = '#6a5446'; g.fillRect(cx - 1 * s, cy - 4 * s, 2.2 * s, 4.5 * s); g.strokeRect(cx - 1 * s, cy - 4 * s, 2.2 * s, 4.5 * s); if (AMB && r() < 0.4) AMB.chim.push([cx, cy - 4 * s]); }
    },
    pine(g, x, y, s) { // a conifer in three tiers, lit from the left
      g.fillStyle = '#3a2a1a'; g.fillRect(x - 1 * s, y - 2 * s, 2 * s, 4 * s);
      for (let i = 0; i < 3; i++) {
        const bw = (7.5 - i * 1.8) * s, by = y - i * 4.6 * s, ty = by - (9 - i * 0.8) * s;
        const t = new Path2D(); t.moveTo(x, ty); t.lineTo(x - bw, by); t.quadraticCurveTo(x, by + 1.6 * s, x + bw, by); t.closePath();
        g.fillStyle = BAKE.pine || '#2c5232'; g.fill(t); g.stroke(t);
        const lit = new Path2D(); lit.moveTo(x, ty); lit.lineTo(x - bw * 0.92, by - 0.3 * s); lit.quadraticCurveTo(x - bw * 0.4, by + 0.8 * s, x - 0.2 * s, by + 0.8 * s); lit.closePath();
        g.fillStyle = 'rgba(150,200,120,.28)'; g.fill(lit);
      }
      if (BAKE.snow) { g.fillStyle = 'rgba(250,252,255,.8)'; g.beginPath(); g.moveTo(x, y - 17.5 * s); g.lineTo(x - 2.4 * s, y - 13.6 * s); g.lineTo(x + 2.2 * s, y - 13.8 * s); g.closePath(); g.fill(); }
    },
    oak(g, x, y, s) { // a broadleaf tree: dark rim, body, lit crown
      g.fillStyle = '#4a3420'; g.fillRect(x - 1.2 * s, y - 6 * s, 2.4 * s, 7 * s);
      const C = [[-4, -9, 5.2], [4, -9, 5], [0, -13.5, 5.6], [-1.5, -7, 4.6]];
      const base = BAKE.leaf || '#47702e';
      g.fillStyle = 'rgba(20,30,12,.9)'; for (const [dx, dy, rr] of C) { g.beginPath(); g.arc(x + dx * s + 0.5, y + dy * s + 0.8, rr * s + 0.9, 0, TAU); g.fill(); }
      g.fillStyle = base; for (const [dx, dy, rr] of C) { g.beginPath(); g.arc(x + dx * s, y + dy * s, rr * s, 0, TAU); g.fill(); }
      g.fillStyle = 'rgba(190,220,130,.32)'; for (const [dx, dy, rr] of C) { g.beginPath(); g.arc(x + (dx - rr * 0.3) * s, y + (dy - rr * 0.35) * s, rr * 0.5 * s, 0, TAU); g.fill(); }
    },
    canopy(g, x, y, s, r) { // a forest treetop cluster seen from above
      const n = 3 + (r() * 3 | 0), C = [], base = r() < 0.5 ? (BAKE.leaf || '#3c6a32') : (BAKE.leaf2 || '#4c7a36');
      for (let i = 0; i < n; i++) { const a = i / n * TAU + r(), d = 5 * s; C.push([x + Math.cos(a) * d, y - 9 * s + Math.sin(a) * d * 0.6, (5.2 + r() * 1.8) * s]); }
      C.sort((p, q) => p[1] - q[1]);
      g.fillStyle = 'rgba(14,24,10,.92)'; for (const [cx, cy, rr] of C) { g.beginPath(); g.arc(cx + 0.6, cy + 1, rr + 1, 0, TAU); g.fill(); }
      for (const [cx, cy, rr] of C) { g.fillStyle = base; g.beginPath(); g.arc(cx, cy, rr, 0, TAU); g.fill(); g.fillStyle = 'rgba(0,10,0,.22)'; g.beginPath(); g.arc(cx + rr * 0.3, cy + rr * 0.35, rr * 0.62, 0, TAU); g.fill(); g.fillStyle = 'rgba(200,230,140,.3)'; g.beginPath(); g.arc(cx - rr * 0.32, cy - rr * 0.36, rr * 0.48, 0, TAU); g.fill(); }
    },
    rock(g, x, y, s) { // a boulder with a lit top-left face
      const p = new Path2D(); p.moveTo(x - 7 * s, y); p.lineTo(x - 5 * s, y - 4.5 * s); p.lineTo(x - 1 * s, y - 6.4 * s); p.lineTo(x + 4 * s, y - 5 * s); p.lineTo(x + 7 * s, y); p.closePath();
      g.fillStyle = '#7a7468'; g.fill(p); g.stroke(p);
      g.fillStyle = 'rgba(235,230,215,.35)'; g.beginPath(); g.moveTo(x - 6 * s, y - 0.6 * s); g.lineTo(x - 4.6 * s, y - 4.2 * s); g.lineTo(x - 1 * s, y - 6 * s); g.lineTo(x - 0.4 * s, y - 2 * s); g.closePath(); g.fill();
      g.fillStyle = 'rgba(20,16,12,.3)'; g.beginPath(); g.moveTo(x + 1 * s, y); g.lineTo(x + 3.6 * s, y - 4.6 * s); g.lineTo(x + 7 * s, y); g.closePath(); g.fill();
    },
    pillar(g, x, y, s) { const p = new Path2D(); p.rect(x - 3 * s, y - 16 * s, 6 * s, 16 * s); fillStroke(g, p); tintP(g, p, '110,120,105', 0.18); g.beginPath(); g.moveTo(x - 5 * s, y - 16 * s); g.lineTo(x + 5 * s, y - 16 * s); g.moveTo(x - 5 * s, y); g.lineTo(x + 5 * s, y); g.stroke(); },
    serpent(g, x, y, s) { // a pillar with a carved snake
      glyph.pillar(g, x, y, s); g.save(); g.strokeStyle = 'rgba(40,90,50,.6)'; g.beginPath(); g.moveTo(x - 3 * s, y - 2 * s); g.bezierCurveTo(x + 5 * s, y - 5 * s, x - 5 * s, y - 9 * s, x + 3 * s, y - 13 * s); g.stroke(); g.restore();
    },
    wave(g, x, y, s) { g.beginPath(); g.moveTo(x - 9 * s, y); g.quadraticCurveTo(x - 4.5 * s, y - 4 * s, x, y); g.quadraticCurveTo(x + 4.5 * s, y + 4 * s, x + 9 * s, y); g.stroke(); },
    web(g, x, y, s) { g.save(); g.strokeStyle = ink(0.4); g.beginPath(); for (let i = 0; i < 7; i++) { const a = i * TAU / 7; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 10 * s, y + Math.sin(a) * 10 * s); } g.stroke(); g.beginPath(); for (const rr of [3.5, 6.5, 9]) { for (let i = 0; i <= 7; i++) { const a = i * TAU / 7, px = x + Math.cos(a) * rr * s, py = y + Math.sin(a) * rr * s; i ? g.lineTo(px, py) : g.moveTo(px, py); } } g.stroke(); g.restore(); },
    torch(g, x, y, s) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 9 * s); g.stroke(); g.fillStyle = 'rgba(240,150,40,.7)'; g.beginPath(); g.ellipse(x, y - 11 * s, 2 * s, 3 * s, 0, 0, TAU); g.fill(); win(x, y - 11 * s, 1); },
    crater(g, x, y, s) { const p = new Path2D(); p.ellipse(x, y - 3 * s, 10 * s, 4 * s, 0, 0, TAU); tintP(g, p, '50,40,32', 0.3); g.save(); g.strokeStyle = ink(0.35); g.stroke(p); g.restore(); glyph.rock(g, x + 9 * s, y, s * 0.5); glyph.rock(g, x - 10 * s, y - 1, s * 0.4); if (AMB && AMB.smoke.length < 7) AMB.smoke.push([x, y - 6 * s]); },
    puddle(g, x, y, s) { const p = new Path2D(); p.ellipse(x, y - 2 * s, 9 * s, 3 * s, 0, 0, TAU); tintP(g, p, '70,110,110', 0.35); g.save(); g.strokeStyle = ink(0.3); g.stroke(p); g.restore(); if (AMB) AMB.water.push([x, y - 2 * s, 7 * s, 2 * s]); },
    tile(g, x, y, s) { g.save(); g.strokeStyle = ink(0.16); g.strokeRect(x - 8 * s, y - 5 * s, 16 * s, 10 * s); g.restore(); },
    hedge(g, x, y, s) { const p = new Path2D(); p.rect(x - 10 * s, y - 6 * s, 20 * s, 6 * s); fillStroke(g, p); tintP(g, p, '60,100,55', 0.35); },
    flame(g, x, y, s) { const p = new Path2D(); p.moveTo(x, y - 12 * s); p.quadraticCurveTo(x + 6 * s, y - 4 * s, x + 3 * s, y); p.lineTo(x - 3 * s, y); p.quadraticCurveTo(x - 6 * s, y - 4 * s, x, y - 12 * s); tintP(g, p, '230,110,40', 0.45); g.stroke(p); if (AMB) AMB.fire.push([x, y - 5 * s]); },
  };

  /* ----- per-level landmarks: one small ink vignette next to every node (keyed by level id) ----- */
  const LM = {
    hogshead(g, x, y, s) { glyph.house(g, x - 4 * s, y, s * 1.25, () => 0.3); g.beginPath(); g.moveTo(x + 4 * s, y - 9 * s); g.lineTo(x + 13 * s, y - 9 * s); g.moveTo(x + 11 * s, y - 9 * s); g.lineTo(x + 11 * s, y - 7 * s); g.stroke(); const p = new Path2D(); p.rect(x + 7.5 * s, y - 7 * s, 7 * s, 6 * s); fillStroke(g, p); g.beginPath(); g.arc(x + 11 * s, y - 4 * s, 1.8 * s, 0, TAU); g.moveTo(x + 9 * s, y - 3 * s); g.lineTo(x + 8.5 * s, y - 1.5 * s); g.moveTo(x + 13 * s, y - 3 * s); g.lineTo(x + 13.5 * s, y - 1.5 * s); g.stroke(); },
    lamp(g, x, y, s) { wash(g, x, y - 22 * s, 12 * s, 12 * s, '255,210,110', 0.35, () => 0.5); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 20 * s); g.moveTo(x - 3 * s, y); g.lineTo(x + 3 * s, y); g.stroke(); const p = new Path2D(); p.moveTo(x - 3 * s, y - 20 * s); p.lineTo(x + 3 * s, y - 20 * s); p.lineTo(x + 4 * s, y - 26 * s); p.lineTo(x - 4 * s, y - 26 * s); p.closePath(); fillStroke(g, p, 'rgba(255,220,130,.9)'); win(x, y - 23 * s, 1); },
    fountain(g, x, y, s) { const b = new Path2D(); b.ellipse(x, y - 3 * s, 14 * s, 4.5 * s, 0, 0, TAU); fillStroke(g, b); tintP(g, b, '110,160,190', 0.35); g.beginPath(); g.moveTo(x, y - 4 * s); g.lineTo(x, y - 14 * s); g.stroke(); const t = new Path2D(); t.ellipse(x, y - 14 * s, 5 * s, 1.8 * s, 0, 0, TAU); fillStroke(g, t); g.save(); g.strokeStyle = 'rgba(70,120,160,.6)'; g.beginPath(); g.moveTo(x, y - 15 * s); g.quadraticCurveTo(x - 7 * s, y - 22 * s, x - 10 * s, y - 5 * s); g.moveTo(x, y - 15 * s); g.quadraticCurveTo(x + 7 * s, y - 22 * s, x + 10 * s, y - 5 * s); g.stroke(); g.restore(); if (AMB) AMB.water.push([x, y - 3 * s, 11 * s, 3 * s]); },
    station(g, x, y, s) { const p = new Path2D(); p.rect(x - 16 * s, y - 11 * s, 32 * s, 11 * s); fillStroke(g, p); const roof = new Path2D(); roof.moveTo(x - 19 * s, y - 11 * s); roof.lineTo(x - 6 * s, y - 19 * s); roof.lineTo(x + 6 * s, y - 19 * s); roof.lineTo(x + 19 * s, y - 11 * s); roof.closePath(); fillStroke(g, roof); tintP(g, roof, '150,60,40', 0.28); g.beginPath(); g.arc(x, y - 15 * s, 2.4 * s, 0, TAU); g.stroke(); for (const dx of [-11, -5, 5, 11]) { g.fillStyle = 'rgba(230,170,60,.75)'; g.fillRect(x + dx * s - 1.2 * s, y - 8 * s, 2.4 * s, 3 * s); win(x + dx * s, y - 6.5 * s, 1); } g.beginPath(); g.moveTo(x - 26 * s, y + 2 * s); g.lineTo(x + 26 * s, y + 2 * s); g.stroke(); },
    inn(g, x, y, s) { glyph.house(g, x - 3 * s, y, s * 1.4, () => 0.2); g.beginPath(); g.moveTo(x + 7 * s, y - 10 * s); g.lineTo(x + 15 * s, y - 10 * s); g.stroke(); const p = new Path2D(); p.rect(x + 10 * s, y - 9.5 * s, 7 * s, 6 * s); fillStroke(g, p); g.beginPath(); for (const o of [-1.5, 0, 1.5]) { g.moveTo(x + 11 * s, y - 4.5 * s + o * s); g.lineTo(x + 16 * s, y - 8.5 * s + o * s); } g.stroke(); },
    shack(g, x, y, s) { const hill = new Path2D(); hill.moveTo(x - 22 * s, y + 2 * s); hill.quadraticCurveTo(x, y - 12 * s, x + 22 * s, y + 2 * s); tintP(g, hill, '120,110,70', 0.25); g.stroke(hill); const p = new Path2D(); p.moveTo(x - 8 * s, y - 6 * s); p.lineTo(x + 8 * s, y - 8 * s); p.lineTo(x + 9 * s, y - 18 * s); p.lineTo(x - 7 * s, y - 17 * s); p.closePath(); fillStroke(g, p); const r = new Path2D(); r.moveTo(x - 10 * s, y - 17 * s); r.lineTo(x, y - 26 * s); r.lineTo(x + 11 * s, y - 18 * s); r.closePath(); fillStroke(g, r); tintP(g, r, '60,50,45', 0.3); g.beginPath(); g.moveTo(x - 5 * s, y - 15 * s); g.lineTo(x - 1 * s, y - 11 * s); g.moveTo(x - 1 * s, y - 15 * s); g.lineTo(x - 5 * s, y - 11 * s); g.moveTo(x + 3 * s, y - 16 * s); g.lineTo(x + 7 * s, y - 12 * s); g.moveTo(x + 7 * s, y - 16 * s); g.lineTo(x + 3 * s, y - 12 * s); g.moveTo(x + 5 * s, y - 22 * s); g.lineTo(x + 7 * s, y - 28 * s); g.stroke(); },
    gate(g, x, y, s) { for (const dx of [-12, 12]) { const p = new Path2D(); p.rect(x + dx * s - 3 * s, y - 20 * s, 6 * s, 20 * s); fillStroke(g, p); tintP(g, p, '120,110,95', 0.2); g.beginPath(); g.arc(x + dx * s, y - 23 * s, 3 * s, 0, TAU); g.stroke(); } g.beginPath(); g.moveTo(x - 9 * s, y - 14 * s); g.quadraticCurveTo(x, y - 20 * s, x + 9 * s, y - 14 * s); for (let k = -7; k <= 7; k += 3.5) { g.moveTo(x + k * s, y); g.lineTo(x + k * s, y - 15 * s + Math.abs(k) * 0.3 * s); } g.stroke(); },
    moon(g, x, y, s) { const m = new Path2D(); m.arc(x + 4 * s, y - 24 * s, 9 * s, 0, TAU); fillStroke(g, m, 'rgba(250,244,220,.95)'); g.fillStyle = ink(0.15); for (const [a, b, c] of [[2, -26, 2], [7, -22, 1.5], [1, -20, 1.2]]) { g.beginPath(); g.arc(x + a * s, y + b * s, c * s, 0, TAU); g.fill(); } glyph.pine(g, x - 8 * s, y, s * 1.1); glyph.pine(g, x + 10 * s, y + 1, s * 0.9); },
    hut(g, x, y, s) { const b = new Path2D(); b.moveTo(x - 10 * s, y); b.lineTo(x - 10 * s, y - 10 * s); b.quadraticCurveTo(x, y - 13 * s, x + 10 * s, y - 10 * s); b.lineTo(x + 10 * s, y); b.closePath(); fillStroke(g, b); tintP(g, b, '140,120,95', 0.22); const r = new Path2D(); r.moveTo(x - 13 * s, y - 10 * s); r.lineTo(x, y - 24 * s); r.lineTo(x + 13 * s, y - 10 * s); r.closePath(); fillStroke(g, r); tintP(g, r, '120,90,50', 0.3); const c = new Path2D(); c.rect(x + 4 * s, y - 24 * s, 4 * s, 8 * s); fillStroke(g, c); g.fillStyle = ink(0.55); g.beginPath(); g.moveTo(x - 3 * s, y); g.lineTo(x - 3 * s, y - 6 * s); g.arc(x, y - 6 * s, 3 * s, Math.PI, 0); g.lineTo(x + 3 * s, y); g.fill(); g.fillStyle = 'rgba(230,170,60,.8)'; g.fillRect(x + 5 * s, y - 8 * s, 3 * s, 3 * s); win(x + 6.5 * s, y - 6.5 * s, 1); if (AMB) AMB.chim.push([x + 6 * s, y - 25 * s]); LM.pumpkins(g, x + 19 * s, y + 1, s * 0.8); },
    pumpkins(g, x, y, s) { for (const [dx, rr] of [[-6, 4], [1, 5], [8, 3.5]]) { const p = new Path2D(); p.ellipse(x + dx * s, y - rr * s, rr * 1.2 * s, rr * s, 0, 0, TAU); fillStroke(g, p); tintP(g, p, '230,130,40', 0.5); g.beginPath(); g.moveTo(x + dx * s, y - 2 * rr * s); g.lineTo(x + dx * s, y); g.moveTo(x + dx * s, y - 2 * rr * s); g.lineTo(x + dx * s + 1.5 * s, y - 2 * rr * s - 2 * s); g.stroke(); } },
    bigtrees(g, x, y, s) { glyph.pine(g, x - 9 * s, y, s * 1.5); glyph.oak(g, x + 8 * s, y, s * 1.3); glyph.pine(g, x + 1 * s, y + 3, s * 1.1); },
    web(g, x, y, s) { glyph.web(g, x, y - 14 * s, s * 1.6); g.beginPath(); g.moveTo(x, y - 14 * s); g.lineTo(x + 3 * s, y - 4 * s); g.stroke(); const sp = new Path2D(); sp.ellipse(x + 3 * s, y - 3 * s, 2.5 * s, 3 * s, 0, 0, TAU); g.fillStyle = ink(0.75); g.fill(sp); g.beginPath(); for (const k of [-1, 1]) for (let l = 0; l < 4; l++) { g.moveTo(x + 3 * s, y - 3.5 * s + l * 1.2 * s); g.lineTo(x + 3 * s + k * 6 * s, y - 6 * s + l * 2.4 * s); } g.stroke(); },
    willow(g, x, y, s) { const t = new Path2D(); t.moveTo(x - 5 * s, y); t.bezierCurveTo(x - 7 * s, y - 8 * s, x + 2 * s, y - 12 * s, x - 2 * s, y - 20 * s); t.lineTo(x + 3 * s, y - 20 * s); t.bezierCurveTo(x + 6 * s, y - 12 * s, x - 1 * s, y - 8 * s, x + 5 * s, y); t.closePath(); fillStroke(g, t); tintP(g, t, '110,85,55', 0.4); wash(g, x, y - 20 * s, 18 * s, 9 * s, '90,120,60', 0.2, () => 0.5); g.save(); g.lineWidth = 1.2; g.beginPath(); for (const k of [-1, -0.62, -0.28, 0.28, 0.62, 1]) { g.moveTo(x + k * 2 * s, y - 20 * s); g.bezierCurveTo(x + k * 8 * s, y - 34 * s, x + k * 18 * s, y - 30 * s, x + k * 19 * s, y - (10 + Math.abs(k) * 4) * s); g.lineTo(x + k * 21 * s, y - (6 + Math.abs(k) * 3) * s); } g.moveTo(x, y - 20 * s); g.quadraticCurveTo(x + 1 * s, y - 30 * s, x - 3 * s, y - 33 * s); g.stroke(); g.restore(); },
    boulders(g, x, y, s) { glyph.rock(g, x - 9 * s, y, s * 1.4); glyph.rock(g, x + 8 * s, y + 1, s * 1.1); glyph.rock(g, x, y - 6 * s, s * 0.9); const f = new Path2D(); f.ellipse(x + 2 * s, y + 8 * s, 6 * s, 3 * s, 0.2, 0, TAU); g.save(); g.setLineDash([2, 2]); g.stroke(f); g.restore(); },
    reeds(g, x, y, s) { const w = new Path2D(); w.ellipse(x, y, 16 * s, 4 * s, 0, 0, TAU); tintP(g, w, '90,120,110', 0.3); g.stroke(w); g.beginPath(); for (let k = -3; k <= 3; k++) { const rx = x + k * 4 * s, h = 12 + (k * 7 + 3) % 6; g.moveTo(rx, y); g.quadraticCurveTo(rx + 1 * s, y - h * 0.5 * s, rx + (k % 2) * 2 * s, y - h * s); } g.stroke(); g.fillStyle = ink(0.6); for (let k = -3; k <= 3; k += 2) { g.beginPath(); g.ellipse(x + k * 4 * s + (k % 2) * 2 * s, y - (12 + (k * 7 + 3) % 6) * s, 1.3 * s, 3 * s, 0, 0, TAU); g.fill(); } if (AMB) { AMB.flies.push([x, y - 14 * s]); AMB.water.push([x, y, 13 * s, 3 * s]); } },
    thestral(g, x, y, s) { g.save(); g.lineWidth = 1.2; const b = new Path2D(); b.ellipse(x, y - 12 * s, 9 * s, 4 * s, 0, 0, TAU); g.fillStyle = 'rgba(40,30,25,.75)'; g.fill(b); g.beginPath(); for (const dx of [-6, -3, 4, 7]) { g.moveTo(x + dx * s, y - 10 * s); g.lineTo(x + dx * s + (dx > 0 ? 1 : -1) * s, y); } g.moveTo(x + 8 * s, y - 14 * s); g.lineTo(x + 13 * s, y - 22 * s); g.lineTo(x + 18 * s, y - 20 * s); g.moveTo(x - 9 * s, y - 12 * s); g.quadraticCurveTo(x - 14 * s, y - 10 * s, x - 15 * s, y - 4 * s); g.stroke(); const w = new Path2D(); w.moveTo(x - 2 * s, y - 15 * s); w.quadraticCurveTo(x - 10 * s, y - 32 * s, x - 22 * s, y - 28 * s); w.lineTo(x - 16 * s, y - 24 * s); w.lineTo(x - 18 * s, y - 20 * s); w.lineTo(x - 10 * s, y - 19 * s); w.closePath(); g.fillStyle = 'rgba(40,30,25,.45)'; g.fill(w); g.stroke(w); g.restore(); },
    boathouse(g, x, y, s) { const wtr = new Path2D(); wtr.ellipse(x, y + 2 * s, 22 * s, 5 * s, 0, 0, TAU); tintP(g, wtr, '90,130,170', 0.32); g.beginPath(); for (const dx of [-10, -4, 4, 10]) { g.moveTo(x + dx * s, y - 4 * s); g.lineTo(x + dx * s, y + 4 * s); } g.stroke(); const p = new Path2D(); p.rect(x - 12 * s, y - 15 * s, 24 * s, 11 * s); fillStroke(g, p); tintP(g, p, '140,110,80', 0.2); const r = new Path2D(); r.moveTo(x - 15 * s, y - 15 * s); r.lineTo(x, y - 25 * s); r.lineTo(x + 15 * s, y - 15 * s); r.closePath(); fillStroke(g, r); tintP(g, r, '90,80,110', 0.28); g.fillStyle = ink(0.5); g.beginPath(); g.moveTo(x - 5 * s, y - 4 * s); g.lineTo(x - 5 * s, y - 9 * s); g.arc(x, y - 9 * s, 5 * s, Math.PI, 0); g.lineTo(x + 5 * s, y - 4 * s); g.fill(); win(x + 9 * s, y - 11 * s, 1); if (AMB) AMB.water.push([x, y + 2 * s, 18 * s, 3.5 * s]); },
    hoops(g, x, y, s) { const f = new Path2D(); f.ellipse(x, y, 24 * s, 6 * s, 0, 0, TAU); tintP(g, f, '120,160,80', 0.28); g.stroke(f); for (const [dx, h] of [[-9, 20], [0, 28], [9, 20]]) { g.beginPath(); g.moveTo(x + dx * s, y); g.lineTo(x + dx * s, y - h * s); g.stroke(); const r = new Path2D(); r.ellipse(x + dx * s, y - h * s - 3.5 * s, 3 * s, 3.5 * s, 0, 0, TAU); g.lineWidth = 1.6; g.stroke(r); g.lineWidth = 1.1; } },
    coveredbridge(g, x, y, s) { const ch = new Path2D(); ch.rect(x - 18 * s, y - 2 * s, 36 * s, 8 * s); tintP(g, ch, '70,60,50', 0.25); g.beginPath(); for (let k = -16; k <= 16; k += 3) { g.moveTo(x + k * s, y + 6 * s); g.lineTo(x + (k + 2) * s, y - 1 * s); } g.save(); g.strokeStyle = ink(0.25); g.stroke(); g.restore(); const d = new Path2D(); d.rect(x - 24 * s, y - 10 * s, 48 * s, 8 * s); fillStroke(g, d); tintP(g, d, '140,105,70', 0.25); const r = new Path2D(); r.moveTo(x - 26 * s, y - 10 * s); r.lineTo(x - 20 * s, y - 17 * s); r.lineTo(x + 20 * s, y - 17 * s); r.lineTo(x + 26 * s, y - 10 * s); r.closePath(); fillStroke(g, r); tintP(g, r, '90,80,110', 0.3); g.beginPath(); for (let k = -18; k <= 18; k += 6) { g.moveTo(x + k * s, y - 10 * s); g.lineTo(x + k * s, y - 3 * s); } g.stroke(); },
    shore(g, x, y, s) { const w = new Path2D(); w.moveTo(x - 22 * s, y); w.quadraticCurveTo(x, y - 6 * s, x + 22 * s, y); w.lineTo(x + 22 * s, y + 6 * s); w.lineTo(x - 22 * s, y + 6 * s); w.closePath(); tintP(g, w, '90,130,170', 0.3); g.beginPath(); g.moveTo(x - 22 * s, y); g.quadraticCurveTo(x, y - 6 * s, x + 22 * s, y); g.stroke(); glyph.wave(g, x - 8 * s, y + 3 * s, s * 0.7); glyph.wave(g, x + 10 * s, y + 3 * s, s * 0.7); LM.reeds(g, x - 14 * s, y - 2 * s, s * 0.6); glyph.oak(g, x + 12 * s, y - 4 * s, s); if (AMB) AMB.water.push([x, y + 3 * s, 18 * s, 2.5 * s]); },
    stands(g, x, y, s) { const cols = ['180,50,40', '50,110,60', '60,80,160', '220,180,60']; [-14, -4, 6, 16].forEach((dx, i) => { const h = 22 + (i % 2) * 6, p = new Path2D(); p.rect(x + dx * s - 3.5 * s, y - h * s, 7 * s, h * s); fillStroke(g, p); const c = new Path2D(); c.moveTo(x + dx * s - 4.5 * s, y - h * s); c.lineTo(x + dx * s, y - (h + 8) * s); c.lineTo(x + dx * s + 4.5 * s, y - h * s); c.closePath(); fillStroke(g, c); tintP(g, c, cols[i], 0.6); tintP(g, p, cols[i], 0.15); }); },
    antlers(g, x, y, s) { wash(g, x, y - 14 * s, 18 * s, 16 * s, '200,225,255', 0.55, () => 0.5); g.save(); g.strokeStyle = 'rgba(60,90,140,.75)'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(x - 2 * s, y - 4 * s); g.quadraticCurveTo(x, y - 14 * s, x + 3 * s, y - 10 * s); g.moveTo(x - 2 * s, y - 4 * s); g.lineTo(x + 4 * s, y - 2 * s); g.lineTo(x + 3 * s, y - 10 * s); for (const k of [-1, 1]) { g.moveTo(x, y - 12 * s); g.quadraticCurveTo(x + k * 8 * s, y - 16 * s, x + k * 9 * s, y - 28 * s); g.moveTo(x + k * 5 * s, y - 16 * s); g.lineTo(x + k * 11 * s, y - 20 * s); g.moveTo(x + k * 7.5 * s, y - 22 * s); g.lineTo(x + k * 13 * s, y - 25 * s); g.moveTo(x + k * 8.5 * s, y - 26 * s); g.lineTo(x + k * 5 * s, y - 31 * s); } g.stroke(); g.restore(); if (AMB) AMB.glow.push([x, y - 14 * s, '190,220,255']); },
    pier(g, x, y, s) { const w = new Path2D(); w.ellipse(x + 4 * s, y + 2 * s, 22 * s, 6 * s, 0, 0, TAU); tintP(g, w, '90,130,170', 0.32); const p = new Path2D(); p.rect(x - 18 * s, y - 3 * s, 26 * s, 4 * s); fillStroke(g, p); g.beginPath(); for (let k = -16; k <= 6; k += 4) { g.moveTo(x + k * s, y - 3 * s); g.lineTo(x + k * s, y + 1 * s); } for (const k of [-14, -2, 6]) { g.moveTo(x + k * s, y + 1 * s); g.lineTo(x + k * s, y + 5 * s); } g.stroke(); const b = new Path2D(); b.moveTo(x + 10 * s, y + 1 * s); b.quadraticCurveTo(x + 17 * s, y + 6 * s, x + 24 * s, y + 1 * s); b.closePath(); fillStroke(g, b); tintP(g, b, '140,100,60', 0.35); g.beginPath(); g.moveTo(x + 17 * s, y + 2 * s); g.lineTo(x + 17 * s, y - 6 * s); g.stroke(); g.fillStyle = 'rgba(255,210,110,.9)'; g.fillRect(x + 16 * s, y - 8 * s, 2 * s, 2 * s); win(x + 17 * s, y - 7 * s, 1); if (AMB) AMB.water.push([x + 4 * s, y + 3 * s, 18 * s, 3 * s]); },
    rocket(g, x, y, s) { const cols = ['220,80,60', '240,190,60', '90,170,90', '120,140,230']; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, c = cols[i % 4]; g.save(); g.strokeStyle = `rgba(${c},.75)`; g.beginPath(); g.moveTo(x + Math.cos(a) * 4 * s, y - 22 * s + Math.sin(a) * 4 * s); g.lineTo(x + Math.cos(a) * 11 * s, y - 22 * s + Math.sin(a) * 11 * s); g.stroke(); g.restore(); } g.save(); g.setLineDash([2, 2]); g.beginPath(); g.moveTo(x - 6 * s, y); g.quadraticCurveTo(x - 4 * s, y - 12 * s, x, y - 18 * s); g.stroke(); g.restore(); if (AMB) AMB.glow.push([x, y - 22 * s, '255,200,110']); },
    wall(g, x, y, s) { const p = new Path2D(); p.rect(x - 18 * s, y - 20 * s, 36 * s, 20 * s); fillStroke(g, p); tintP(g, p, '150,130,110', 0.2); g.save(); g.strokeStyle = ink(0.25); g.beginPath(); for (let row = 0; row < 4; row++) { const yy = y - 5 * s * (row + 1); g.moveTo(x - 18 * s, yy); g.lineTo(x + 18 * s, yy); for (let k = -18 + (row % 2) * 4; k < 18; k += 8) { g.moveTo(x + k * s, yy); g.lineTo(x + k * s, yy + 5 * s); } } g.stroke(); g.strokeStyle = 'rgba(170,30,20,.8)'; g.lineWidth = 1.4; g.beginPath(); for (let k = 0; k < 2; k++) { const yy = y - (14 - k * 6) * s; g.moveTo(x - 14 * s, yy); for (let i = 0; i < 9; i++) g.lineTo(x + (-12 + i * 3) * s, yy + ((i % 2) ? -2 : 1.5) * s); } g.stroke(); g.restore(); },
    sinks(g, x, y, s) { for (const dx of [-8, 8]) { const p = new Path2D(); p.rect(x + dx * s - 2 * s, y - 10 * s, 4 * s, 10 * s); fillStroke(g, p); const b = new Path2D(); b.ellipse(x + dx * s, y - 12 * s, 7 * s, 2.6 * s, 0, 0, TAU); fillStroke(g, b, 'rgba(235,240,240,.95)'); g.beginPath(); g.moveTo(x + dx * s, y - 14 * s); g.lineTo(x + dx * s, y - 18 * s); g.lineTo(x + dx * s + 3 * s, y - 18 * s); g.stroke(); } g.save(); g.strokeStyle = 'rgba(40,110,60,.8)'; g.beginPath(); g.moveTo(x + 6 * s, y - 18 * s); g.bezierCurveTo(x + 9 * s, y - 22 * s, x + 12 * s, y - 16 * s, x + 11 * s, y - 20 * s); g.stroke(); g.restore(); const w = new Path2D(); w.ellipse(x, y + 1 * s, 16 * s, 2.5 * s, 0, 0, TAU); tintP(g, w, '90,140,160', 0.3); if (AMB) AMB.water.push([x, y + 1 * s, 13 * s, 2 * s]); },
    arcade(g, x, y, s) { const p = new Path2D(); p.rect(x - 20 * s, y - 18 * s, 40 * s, 18 * s); fillStroke(g, p); tintP(g, p, '140,125,105', 0.18); g.fillStyle = 'rgba(60,45,35,.45)'; for (const dx of [-13, 0, 13]) { g.beginPath(); g.moveTo(x + dx * s - 4.5 * s, y); g.lineTo(x + dx * s - 4.5 * s, y - 9 * s); g.arc(x + dx * s, y - 9 * s, 4.5 * s, Math.PI, 0); g.lineTo(x + dx * s + 4.5 * s, y); g.fill(); } g.beginPath(); g.moveTo(x - 20 * s, y - 18 * s); for (let k = -20; k < 20; k += 5) { g.lineTo(x + k * s, y - 21 * s); g.lineTo(x + (k + 2.5) * s, y - 21 * s); g.lineTo(x + (k + 2.5) * s, y - 18 * s); g.lineTo(x + (k + 5) * s, y - 18 * s); } g.stroke(); g.fillStyle = ink(0.6); for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(x + (8 + i * 3) * s, y + (2 + (i % 2)) * s, 0.9 * s, 0, TAU); g.fill(); } },
    stairs(g, x, y, s) { g.beginPath(); let px = x - 16 * s, py = y; g.moveTo(px, py); for (let i = 0; i < 6; i++) { py -= 4 * s; g.lineTo(px, py); px += 5 * s; g.lineTo(px, py); } g.lineTo(px, y); g.closePath(); g.fillStyle = PAPER; g.fill(); g.stroke(); g.beginPath(); g.moveTo(x - 16 * s, y - 8 * s); g.lineTo(x + 14 * s, y - 32 * s); g.stroke(); const f = new Path2D(); f.rect(x - 18 * s, y - 32 * s, 9 * s, 11 * s); fillStroke(g, f, 'rgba(225,195,130,.95)'); g.strokeRect(x - 16.5 * s, y - 30.5 * s, 6 * s, 8 * s); },
    pipes(g, x, y, s) { g.save(); g.lineCap = 'round'; for (const [w, c] of [[9 * s, ink(0.55)], [6.6 * s, 'rgba(150,160,140,.95)']]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(x - 20 * s, y - 4 * s); g.lineTo(x - 2 * s, y - 4 * s); g.quadraticCurveTo(x + 6 * s, y - 4 * s, x + 6 * s, y - 12 * s); g.lineTo(x + 6 * s, y - 28 * s); g.stroke(); } g.restore(); for (const [a, b, c, d] of [[-12, -9, -12, 1], [6 - 5, -20, 6 + 5, -20]]) { g.beginPath(); g.moveTo(x + a * s, y + b * s); g.lineTo(x + c * s, y + d * s); g.stroke(); } g.fillStyle = 'rgba(60,110,90,.5)'; g.beginPath(); g.arc(x - 20 * s, y - 4 * s, 3 * s, 0, TAU); g.fill(); },
    mirror(g, x, y, s) { const f = new Path2D(); f.ellipse(x, y - 17 * s, 8 * s, 12 * s, 0, 0, TAU); fillStroke(g, f, 'rgba(210,180,110,.95)'); const m = new Path2D(); m.ellipse(x, y - 17 * s, 5.5 * s, 9.5 * s, 0, 0, TAU); fillStroke(g, m, 'rgba(225,235,240,.95)'); g.beginPath(); g.moveTo(x - 2 * s, y - 22 * s); g.lineTo(x + 2 * s, y - 25 * s); g.moveTo(x - 3 * s, y - 16 * s); g.lineTo(x + 2 * s, y - 20 * s); g.moveTo(x - 4 * s, y - 4 * s); g.lineTo(x - 7 * s, y); g.moveTo(x + 4 * s, y - 4 * s); g.lineTo(x + 7 * s, y); g.stroke(); if (AMB) AMB.glow.push([x, y - 17 * s, '220,240,255']); },
    statue(g, x, y, s) { const b = new Path2D(); b.rect(x - 14 * s, y - 6 * s, 28 * s, 6 * s); fillStroke(g, b); const h = new Path2D(); h.moveTo(x - 11 * s, y - 6 * s); h.lineTo(x - 11 * s, y - 30 * s); h.quadraticCurveTo(x, y - 40 * s, x + 11 * s, y - 30 * s); h.lineTo(x + 11 * s, y - 6 * s); h.closePath(); fillStroke(g, h); tintP(g, h, '110,125,110', 0.3); g.fillStyle = ink(0.7); g.fillRect(x - 7 * s, y - 28 * s, 4 * s, 1.6 * s); g.fillRect(x + 3 * s, y - 28 * s, 4 * s, 1.6 * s); g.beginPath(); g.ellipse(x, y - 17 * s, 3.5 * s, 4 * s, 0, 0, TAU); g.fill(); g.beginPath(); for (let k = -8; k <= 8; k += 3) { g.moveTo(x + k * s, y - 22 * s); g.quadraticCurveTo(x + k * 1.1 * s, y - 14 * s, x + k * 0.6 * s, y - 7 * s); } g.stroke(); if (AMB) AMB.glow.push([x, y - 17 * s, '120,200,120']); },
    snakecoil(g, x, y, s) { g.save(); g.lineCap = 'round'; const path = () => { g.beginPath(); g.moveTo(x - 22 * s, y - 2 * s); g.bezierCurveTo(x - 10 * s, y - 14 * s, x - 2 * s, y + 6 * s, x + 8 * s, y - 6 * s); g.bezierCurveTo(x + 14 * s, y - 14 * s, x + 10 * s, y - 24 * s, x + 2 * s, y - 26 * s); }; g.lineWidth = 7 * s; g.strokeStyle = ink(0.6); path(); g.stroke(); g.lineWidth = 5 * s; g.strokeStyle = 'rgba(80,130,70,.95)'; path(); g.stroke(); g.restore(); const hd = new Path2D(); hd.ellipse(x - 1 * s, y - 27 * s, 5 * s, 3.2 * s, -0.3, 0, TAU); fillStroke(g, hd, 'rgba(90,140,75,.95)'); g.fillStyle = 'rgba(240,210,60,.95)'; g.beginPath(); g.arc(x - 2.5 * s, y - 28 * s, 1.2 * s, 0, TAU); g.fill(); if (AMB) AMB.glow.push([x - 2.5 * s, y - 28 * s, '240,220,80']); },
    dome(g, x, y, s) { LM.tower(g, x, y, s * 0.85, true); g.save(); g.strokeStyle = 'rgba(80,130,220,.7)'; g.setLineDash([3, 3]); g.lineWidth = 1.4; g.beginPath(); g.arc(x, y, 24 * s, Math.PI, 0); g.stroke(); g.restore(); wash(g, x, y - 12 * s, 22 * s, 14 * s, '150,190,255', 0.25, () => 0.5); if (AMB) AMB.glow.push([x, y - 18 * s, '160,200,255']); },
    knight(g, x, y, s) { const body = new Path2D(); body.moveTo(x - 6 * s, y - 12 * s); body.lineTo(x + 6 * s, y - 12 * s); body.lineTo(x + 5 * s, y - 22 * s); body.lineTo(x - 5 * s, y - 22 * s); body.closePath(); fillStroke(g, body); tintP(g, body, '140,150,165', 0.4); const hd = new Path2D(); hd.rect(x - 3.5 * s, y - 30 * s, 7 * s, 8 * s); fillStroke(g, hd); tintP(g, hd, '140,150,165', 0.4); g.beginPath(); g.moveTo(x - 2.5 * s, y - 27 * s); g.lineTo(x + 2.5 * s, y - 27 * s); g.moveTo(x - 4 * s, y - 12 * s); g.lineTo(x - 4 * s, y); g.moveTo(x + 4 * s, y - 12 * s); g.lineTo(x + 4 * s, y); g.moveTo(x + 9 * s, y - 2 * s); g.lineTo(x + 9 * s, y - 30 * s); g.moveTo(x + 6 * s, y - 10 * s); g.lineTo(x + 12 * s, y - 10 * s); g.stroke(); g.save(); g.strokeStyle = 'rgba(170,40,30,.8)'; g.beginPath(); g.moveTo(x, y - 30 * s); g.quadraticCurveTo(x - 6 * s, y - 36 * s, x - 9 * s, y - 31 * s); g.stroke(); g.restore(); },
    greathall(g, x, y, s) { const p = new Path2D(); p.rect(x - 22 * s, y - 14 * s, 44 * s, 14 * s); fillStroke(g, p); tintP(g, p, '150,135,110', 0.18); const r = new Path2D(); r.moveTo(x - 24 * s, y - 14 * s); r.lineTo(x - 18 * s, y - 24 * s); r.lineTo(x + 18 * s, y - 24 * s); r.lineTo(x + 24 * s, y - 14 * s); r.closePath(); fillStroke(g, r); tintP(g, r, '80,80,110', 0.3); g.beginPath(); g.moveTo(x, y - 24 * s); g.lineTo(x, y - 32 * s); g.stroke(); for (let k = -16; k <= 16; k += 8) { g.fillStyle = 'rgba(230,170,60,.8)'; g.beginPath(); g.moveTo(x + k * s - 2 * s, y - 3 * s); g.lineTo(x + k * s - 2 * s, y - 9 * s); g.arc(x + k * s, y - 9 * s, 2 * s, Math.PI, 0); g.lineTo(x + k * s + 2 * s, y - 3 * s); g.fill(); g.stroke(); win(x + k * s, y - 7 * s, 1); } },
    viaduct(g, x, y, s) { const ch = new Path2D(); ch.rect(x - 26 * s, y - 2 * s, 52 * s, 10 * s); tintP(g, ch, '70,60,50', 0.22); const p = new Path2D(); p.rect(x - 28 * s, y - 16 * s, 56 * s, 4 * s); for (let k = -28; k < 28; k += 14) { p.moveTo(x + k * s, y - 12 * s); p.lineTo(x + k * s, y + 6 * s); p.lineTo(x + (k + 2) * s, y + 6 * s); p.lineTo(x + (k + 2) * s, y - 4 * s); p.arc(x + (k + 8) * s, y - 4 * s, 6 * s, Math.PI, 0); p.lineTo(x + (k + 14) * s, y + 6 * s); p.lineTo(x + (k + 14) * s, y - 12 * s); } fillStroke(g, p); tintP(g, p, '150,135,115', 0.2); },
    giant(g, x, y, s) { const f = new Path2D(); f.ellipse(x - 4 * s, y - 4 * s, 9 * s, 5 * s, -0.2, 0, TAU); g.save(); g.setLineDash([2.5, 2]); g.stroke(f); g.restore(); g.fillStyle = ink(0.4); for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(x + (4 + i * 0.4) * s, y - (10 - i * 2.6) * s, 1.6 * s, 0, TAU); g.fill(); } g.beginPath(); g.moveTo(x + 10 * s, y + 2 * s); g.lineTo(x + 16 * s, y - 14 * s); g.lineTo(x + 18 * s, y - 13 * s); g.lineTo(x + 13 * s, y + 2 * s); g.stroke(); glyph.pine(g, x + 20 * s, y + 2, s * 0.9); g.beginPath(); g.moveTo(x + 26 * s, y); g.lineTo(x + 32 * s, y - 4 * s); g.stroke(); },
    door(g, x, y, s) { const wl = new Path2D(); wl.rect(x - 16 * s, y - 24 * s, 32 * s, 24 * s); fillStroke(g, wl); tintP(g, wl, '150,135,115', 0.18); const d = new Path2D(); d.moveTo(x - 6 * s, y); d.lineTo(x - 6 * s, y - 14 * s); d.arc(x, y - 14 * s, 6 * s, Math.PI, 0); d.lineTo(x + 6 * s, y); d.closePath(); fillStroke(g, d, 'rgba(150,100,55,.9)'); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 20 * s); g.stroke(); g.fillStyle = 'rgba(255,220,130,.9)'; g.fillRect(x - 0.6 * s, y - 16 * s, 1.2 * s, 14 * s); win(x, y - 9 * s, 1); g.fillStyle = 'rgba(240,200,80,.95)'; g.beginPath(); g.arc(x + 3 * s, y - 8 * s, 1 * s, 0, TAU); g.fill(); },
    tower(g, x, y, s, plain) { const p = new Path2D(); p.rect(x - 6 * s, y - 30 * s, 12 * s, 30 * s); fillStroke(g, p); tintP(g, p, '150,135,115', 0.2); const r = new Path2D(); r.moveTo(x - 8 * s, y - 30 * s); r.lineTo(x, y - 44 * s); r.lineTo(x + 8 * s, y - 30 * s); r.closePath(); fillStroke(g, r); tintP(g, r, '80,80,110', 0.32); for (const yy of [-24, -14]) { g.fillStyle = 'rgba(230,170,60,.8)'; g.fillRect(x - 1.3 * s, y + yy * s, 2.6 * s, 4 * s); win(x, y + (yy + 2) * s, 1); } if (!plain) { wash(g, x + 14 * s, y - 52 * s, 16 * s, 12 * s, '90,200,110', 0.35, () => 0.5); LM.mark(g, x + 14 * s, y - 52 * s, s); } },
    mark(g, x, y, s) { g.save(); g.strokeStyle = 'rgba(30,110,50,.85)'; g.lineWidth = 1.3; g.beginPath(); g.arc(x, y - 2 * s, 5 * s, 0, TAU); g.stroke(); g.fillStyle = 'rgba(30,110,50,.85)'; g.fillRect(x - 3 * s, y - 3 * s, 2 * s, 2 * s); g.fillRect(x + 1 * s, y - 3 * s, 2 * s, 2 * s); g.beginPath(); g.moveTo(x, y + 3 * s); g.bezierCurveTo(x + 6 * s, y + 6 * s, x - 6 * s, y + 9 * s, x + 2 * s, y + 13 * s); g.stroke(); g.restore(); if (AMB) AMB.glow.push([x, y + 2 * s, '110,230,130']); },
    darkmark(g, x, y, s) { glyph.pine(g, x - 8 * s, y, s * 1.3); glyph.pine(g, x + 8 * s, y + 1, s * 1.1); wash(g, x, y - 34 * s, 16 * s, 12 * s, '90,200,110', 0.35, () => 0.5); LM.mark(g, x, y - 36 * s, s * 1.1); },
    vines(g, x, y, s) { g.save(); g.strokeStyle = 'rgba(50,90,40,.8)'; g.lineWidth = 1.4; g.beginPath(); for (const k of [-12, -4, 4, 12]) { g.moveTo(x + k * s, y); g.bezierCurveTo(x + (k - 6) * s, y - 10 * s, x + (k + 6) * s, y - 16 * s, x + k * s, y - 22 * s); g.arc(x + (k + 2) * s, y - 22 * s, 2 * s, Math.PI, Math.PI * 2.6); } g.stroke(); g.restore(); wash(g, x, y - 10 * s, 18 * s, 10 * s, '70,110,50', 0.25, () => 0.5); },
    harp(g, x, y, s) { const p = new Path2D(); p.moveTo(x - 8 * s, y); p.lineTo(x - 8 * s, y - 26 * s); p.quadraticCurveTo(x + 4 * s, y - 30 * s, x + 10 * s, y - 18 * s); p.lineTo(x - 8 * s, y); g.fillStyle = 'rgba(220,180,90,.35)'; g.fill(p); g.lineWidth = 1.6; g.stroke(p); g.lineWidth = 0.8; g.beginPath(); for (let k = 1; k < 6; k++) { const xx = x - 8 * s + k * 3 * s; g.moveTo(xx, y - 26.5 * s + k * 0.2 * s); g.lineTo(xx, y - k * 3 * s); } g.stroke(); g.lineWidth = 1.1; g.fillStyle = ink(0.7); g.beginPath(); g.ellipse(x + 14 * s, y - 26 * s, 1.8 * s, 1.3 * s, -0.4, 0, TAU); g.fill(); g.beginPath(); g.moveTo(x + 15.6 * s, y - 26 * s); g.lineTo(x + 15.6 * s, y - 33 * s); g.stroke(); },
    trident(g, x, y, s) { LM.shore(g, x, y, s * 0.8); g.save(); g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 4 * s, y - 2 * s); g.lineTo(x - 4 * s, y - 32 * s); g.moveTo(x - 10 * s, y - 26 * s); g.quadraticCurveTo(x - 10 * s, y - 22 * s, x - 4 * s, y - 22 * s); g.quadraticCurveTo(x + 2 * s, y - 22 * s, x + 2 * s, y - 26 * s); g.moveTo(x - 10 * s, y - 26 * s); g.lineTo(x - 10 * s, y - 30 * s); g.moveTo(x + 2 * s, y - 26 * s); g.lineTo(x + 2 * s, y - 30 * s); g.stroke(); g.restore(); },
    spiral(g, x, y, s) { const w = new Path2D(); w.ellipse(x, y - 6 * s, 20 * s, 9 * s, 0, 0, TAU); tintP(g, w, '70,110,160', 0.32); g.save(); g.strokeStyle = 'rgba(40,70,110,.7)'; g.beginPath(); for (let a = 0; a < TAU * 3; a += 0.2) { const rr = 1 + a * 0.9, px = x + Math.cos(a) * rr * s, py = y - 6 * s + Math.sin(a) * rr * 0.45 * s; a ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke(); g.restore(); if (AMB) AMB.water.push([x, y - 6 * s, 16 * s, 6 * s]); },
    ice(g, x, y, s) { const p = new Path2D(); p.moveTo(x - 20 * s, y); p.lineTo(x - 14 * s, y - 8 * s); p.lineTo(x + 6 * s, y - 10 * s); p.lineTo(x + 20 * s, y - 2 * s); p.lineTo(x + 8 * s, y + 4 * s); p.closePath(); fillStroke(g, p, 'rgba(225,240,250,.95)'); tintP(g, p, '150,190,220', 0.3); g.beginPath(); g.moveTo(x - 6 * s, y - 9 * s); g.lineTo(x - 2 * s, y - 3 * s); g.lineTo(x - 7 * s, y + 1 * s); g.moveTo(x - 2 * s, y - 3 * s); g.lineTo(x + 8 * s, y - 2 * s); g.lineTo(x + 12 * s, y - 6 * s); g.stroke(); },
    tentacle(g, x, y, s) { const w = new Path2D(); w.ellipse(x, y, 20 * s, 5 * s, 0, 0, TAU); tintP(g, w, '70,110,160', 0.32); g.save(); g.lineCap = 'round'; const path = () => { g.beginPath(); g.moveTo(x - 4 * s, y); g.bezierCurveTo(x - 10 * s, y - 16 * s, x + 12 * s, y - 20 * s, x + 6 * s, y - 32 * s); g.quadraticCurveTo(x + 2 * s, y - 36 * s, x, y - 31 * s); }; g.lineWidth = 6 * s; g.strokeStyle = ink(0.55); path(); g.stroke(); g.lineWidth = 4 * s; g.strokeStyle = 'rgba(170,90,100,.95)'; path(); g.stroke(); g.restore(); g.fillStyle = 'rgba(250,220,210,.95)'; for (const [a, b] of [[-5, -8], [-3, -14], [1, -19], [5, -24]]) { g.beginPath(); g.arc(x + a * s, y + b * s, 1 * s, 0, TAU); g.fill(); } if (AMB) AMB.water.push([x, y, 16 * s, 3.5 * s]); },
    trollprints(g, x, y, s) { g.save(); g.setLineDash([2.5, 2]); for (const [dx, dy, a] of [[-14, 4, -0.3], [-2, -4, -0.2], [11, 2, -0.3]]) { const f = new Path2D(); f.ellipse(x + dx * s, y + dy * s, 6 * s, 3.5 * s, a, 0, TAU); g.stroke(f); } g.restore(); g.fillStyle = ink(0.4); for (const [dx, dy] of [[-14, 4], [-2, -4], [11, 2]]) for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x + (dx + 6.5) * s, y + (dy - 3 + i * 2.6) * s, 1.1 * s, 0, TAU); g.fill(); } const c = new Path2D(); c.moveTo(x + 16 * s, y - 2 * s); c.lineTo(x + 22 * s, y - 20 * s); c.quadraticCurveTo(x + 27 * s, y - 22 * s, x + 25 * s, y - 16 * s); c.lineTo(x + 18 * s, y - 1 * s); c.closePath(); fillStroke(g, c); tintP(g, c, '130,95,60', 0.35); },
    dungeon(g, x, y, s) { const wl = new Path2D(); wl.rect(x - 16 * s, y - 22 * s, 32 * s, 22 * s); fillStroke(g, wl); tintP(g, wl, '120,115,105', 0.25); g.fillStyle = 'rgba(40,30,25,.6)'; g.beginPath(); g.moveTo(x - 6 * s, y); g.lineTo(x - 6 * s, y - 12 * s); g.arc(x, y - 12 * s, 6 * s, Math.PI, 0); g.lineTo(x + 6 * s, y); g.fill(); g.beginPath(); for (let k = -4; k <= 4; k += 2.6) { g.moveTo(x + k * s, y); g.lineTo(x + k * s, y - 16 * s); } g.stroke(); glyph.torch(g, x - 11 * s, y - 8 * s, s); glyph.torch(g, x + 11 * s, y - 8 * s, s); },
    bow(g, x, y, s) { glyph.oak(g, x - 12 * s, y, s * 1.1); g.save(); g.lineWidth = 1.4; g.beginPath(); g.moveTo(x + 2 * s, y - 2 * s); g.quadraticCurveTo(x + 16 * s, y - 16 * s, x + 6 * s, y - 30 * s); g.stroke(); g.lineWidth = 0.8; g.beginPath(); g.moveTo(x + 2 * s, y - 2 * s); g.lineTo(x + 6 * s, y - 30 * s); g.moveTo(x - 2 * s, y - 20 * s); g.lineTo(x + 18 * s, y - 12 * s); g.stroke(); g.restore(); },
    nest(g, x, y, s) { glyph.web(g, x, y - 10 * s, s * 1.5); for (const [dx, dy] of [[-4, -6], [2, -5], [-1, -10], [5, -9]]) { const e = new Path2D(); e.ellipse(x + dx * s, y + dy * s, 2.6 * s, 3.4 * s, 0, 0, TAU); fillStroke(g, e, 'rgba(245,240,225,.95)'); } },
    hollow(g, x, y, s) { const p = new Path2D(); p.ellipse(x, y - 4 * s, 22 * s, 9 * s, 0, 0, TAU); tintP(g, p, '50,40,35', 0.3); g.stroke(p); glyph.web(g, x - 12 * s, y - 18 * s, s * 1.4); glyph.web(g, x + 13 * s, y - 16 * s, s * 1.2); glyph.canopy(g, x - 24 * s, y - 2 * s, s, () => 0.4); glyph.canopy(g, x + 24 * s, y - 2 * s, s, () => 0.6); },
  };
  // level id -> [landmark, scale]
  const LANDMARK = {
    c1l1:['hogshead'], c1l2:['lamp'], c1l3:['fountain'], c1l4:['station'], c1l5:['inn'], c1l6:['shack'], c1l7:['gate'], c1l8:['moon'],
    c2l1:['hut'], c2l2:['bigtrees'], c2l3:['web'], c2l4:['willow'], c2l5:['boulders'], c2l6:['reeds'], c2l7:['thestral'], c2l8:['darkmark'],
    c3l1:['boathouse'], c3l2:['hoops'], c3l3:['coveredbridge'], c3l4:['shore'], c3l5:['stands'], c3l6:['antlers'], c3l7:['pier'], c3l8:['rocket'],
    c4l1:['wall'], c4l2:['sinks'], c4l3:['arcade'], c4l4:['stairs'], c4l5:['pipes'], c4l6:['mirror'], c4l7:['statue'], c4l8:['snakecoil'],
    c7l1:['dome'], c7l2:['coveredbridge'], c7l3:['knight'], c7l4:['greathall'], c7l5:['viaduct'], c7l6:['giant'], c7l7:['door'], c7l8:['tower'],
    L1l1:['trollprints'], L1l2:['coveredbridge'], L1l3:['knight'], L1l4:['dungeon'], L1l5:['willow'], L1l6:['vines'], L1l7:['door'], L1l8:['harp'],
    L2l1:['web'], L2l2:['bow'], L2l3:['nest'], L2l4:['pumpkins', 1.3], L2l5:['reeds'], L2l6:['willow'], L2l7:['web', 1.2], L2l8:['hollow'],
    L3l1:['shore'], L3l2:['trident'], L3l3:['pier'], L3l4:['reeds'], L3l5:['spiral'], L3l6:['reeds', 1.2], L3l7:['ice'], L3l8:['tentacle'],
    c5l1:['fountain'], c5l2:['door'], c5l3:['stairs'], c5l4:['dungeon'], c5l5:['door', 1.2], c5l6:['spiral'], c5l7:['arcade'], c5l8:['gate'],
    c6l1:['gate'], c6l2:['statue'], c6l3:['ice'], c6l4:['greathall'], c6l5:['dungeon'], c6l6:['bigtrees'], c6l7:['door'], c6l8:['darkmark'],
    L4l1:['stands'], L4l2:['nest'], L4l3:['viaduct'], L4l4:['thestral'], L4l5:['rocket'], L4l6:['shore'], L4l7:['boulders'], L4l8:['tower'],
  };

  // every drawn object casts a soft shadow to the lower right (the light comes from the upper left)
  const NO_SHADOW = new Set(['wave', 'tile', 'web', 'puddle', 'mark', 'crater', 'flame', 'darkmark', 'rocket', 'antlers']);
  function withShadow(set, w, h, a) {
    for (const k of Object.keys(set)) {
      if (NO_SHADOW.has(k)) continue;
      const f = set[k];
      set[k] = function (g, x, y, s, ...rest) { dab(g, '18,14,10', x + 4 * s, y + 0.6 * s, w * s, h * s, a); return f.call(this, g, x, y, s, ...rest); };
    }
  }
  withShadow(glyph, 10, 3.4, 0.42); withShadow(LM, 21, 6.5, 0.34);

  /* ----- big set pieces ----- */
  // Two painted ranges along the top band: a pale far range and a darker near one, every peak lit from the left,
  // snow caps (snow) or glowing lava seams (lava)
  function mountains(g, W, y0, r, snow, lava) {
    g.save(); g.beginPath(); g.rect(12, 12, W - 24, y0 + 30); g.clip();
    for (const far of [true, false]) {
      const base = far ? y0 - 4 : y0 + 8, col = far ? (lava ? '#6a5a58' : '#8a94a2') : (lava ? '#4a3c34' : '#6c665c');
      let x = 4 - r() * 30;
      while (x < W - 4) {
        const w = (far ? 60 : 46) + r() * 70, h = (far ? 30 : 20) + r() * (far ? 36 : 26), px = x + w * (0.38 + r() * 0.24), py = base - h;
        const body = new Path2D(); body.moveTo(x, base + 6); body.lineTo(px, py); body.lineTo(x + w, base + 6); body.closePath();
        g.fillStyle = col; g.fill(body);
        const fx = px + (r() - 0.5) * w * 0.12;
        g.fillStyle = far ? 'rgba(235,240,250,.22)' : 'rgba(255,240,215,.2)'; g.beginPath(); g.moveTo(x, base + 6); g.lineTo(px, py); g.lineTo(fx, base + 6); g.closePath(); g.fill();
        g.fillStyle = 'rgba(20,22,40,.22)'; g.beginPath(); g.moveTo(px, py); g.lineTo(x + w, base + 6); g.lineTo(fx + w * 0.1, base + 6); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(20,18,24,.25)'; g.lineWidth = 0.8; g.beginPath();
        for (let k = 0; k < 3; k++) { const t = 0.3 + k * 0.2, gx = px + (x + w - px) * t * 0.6; g.moveTo(gx, py + (base - py) * t * 0.7); g.lineTo(gx + w * 0.06, base); }
        g.stroke();
        if (snow) {
          const cap = new Path2D(), ch = h * (far ? 0.4 : 0.32); cap.moveTo(px, py);
          cap.lineTo(px - w * 0.2, py + ch); cap.lineTo(px - w * 0.1, py + ch * 0.8); cap.lineTo(px - w * 0.02, py + ch * 1.08); cap.lineTo(px + w * 0.08, py + ch * 0.82); cap.lineTo(px + w * 0.2, py + ch * 1.02); cap.closePath();
          g.fillStyle = '#f4f7fb'; g.fill(cap);
          g.fillStyle = 'rgba(150,170,205,.55)'; g.beginPath(); g.moveTo(px, py); g.lineTo(px + w * 0.2, py + ch * 1.02); g.lineTo(px + w * 0.08, py + ch * 0.82); g.lineTo(fx, py + ch); g.closePath(); g.fill();
        }
        if (lava && !far && r() < 0.55) { g.strokeStyle = 'rgba(255,120,40,.75)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(px, py + 3); g.quadraticCurveTo(px + w * 0.06, py + h * 0.5, px - w * 0.04, base + 4); g.stroke(); if (AMB) AMB.fire.push([px, py + 4]); }
        x += w * (0.5 + r() * 0.3);
      }
    }
    g.restore();
    for (let x = 20; x < W - 20; x += 50) dab(g, tone(BAKE.ground, 0), x + r() * 30, y0 + 22, 60, 16, 0.65); // foothills melt into the land
  }
  // The castle silhouette (x, y = ground centre); windows go to the ambient record, burning adds fires and smoke
  function castleBig(g, x, y, s, burning) {
    const T = [[-74, 12, 40, 16], [-56, 9, 30, 12], [-38, 16, 54, 20], [-16, 11, 38, 14], [4, 20, 70, 30], [28, 11, 42, 15], [48, 15, 50, 19], [70, 9, 30, 12], [86, 12, 64, 26]];
    const X = dx => x + dx * s, Y = dy => y + dy * s;
    dab(g, '14,12,10', X(18), Y(8), 130 * s, 18 * s, 0.45);
    g.save(); g.lineWidth = 0.9; g.strokeStyle = 'rgba(30,22,16,.75)';
    const cliff = new Path2D(); cliff.moveTo(X(-96), Y(0)); cliff.quadraticCurveTo(X(0), Y(-6), X(104), Y(0)); cliff.lineTo(X(112), Y(14)); cliff.lineTo(X(-104), Y(14)); cliff.closePath();
    g.fillStyle = '#6e6658'; g.fill(cliff); g.save(); g.strokeStyle = 'rgba(20,16,12,.3)'; g.beginPath(); for (let k = -100; k < 108; k += 5) { g.moveTo(X(k), Y(1)); g.lineTo(X(k - 4), Y(12)); } g.stroke(); g.restore();
    g.fillStyle = 'rgba(240,230,210,.2)'; g.fill(cliff);
    const stone = burning ? '#8a7a6a' : '#a69c8a';
    for (const [dx, w, h, rh] of T) {
      const p = new Path2D(); p.rect(X(dx - w / 2), Y(-h), w * s, h * s); fillStroke(g, p, stone);
      g.fillStyle = 'rgba(20,18,34,.32)'; g.fillRect(X(dx), Y(-h), w * s / 2, h * s); // the right half in shade
      const r = new Path2D(); r.moveTo(X(dx - w / 2 - 2), Y(-h)); r.lineTo(X(dx), Y(-h - rh)); r.lineTo(X(dx + w / 2 + 2), Y(-h)); r.closePath(); fillStroke(g, r, '#4a5274');
      g.fillStyle = 'rgba(10,10,24,.35)'; g.beginPath(); g.moveTo(X(dx), Y(-h - rh)); g.lineTo(X(dx + w / 2 + 2), Y(-h)); g.lineTo(X(dx), Y(-h)); g.closePath(); g.fill();
      for (let k = 0; k < Math.floor(h / 13); k++) { const wx = X(dx), wy = Y(-h + 7 + k * 12); g.fillStyle = 'rgba(255,196,90,.95)'; g.fillRect(wx - 1.3 * s, wy, 2.6 * s, 3.6 * s); win(wx, wy + 1.8 * s, 1); }
      if (burning && (dx === -38 || dx === 48)) { glyph.flame(g, X(dx + 3), Y(-h + 2), s * 0.9); if (AMB) AMB.smoke.push([X(dx + 3), Y(-h - 4)]); }
    }
    const wall = new Path2D(); wall.moveTo(X(-90), Y(0)); wall.lineTo(X(-90), Y(-16));
    for (let k = -90; k < 96; k += 8) { wall.lineTo(X(k), Y(-16)); wall.lineTo(X(k), Y(-20)); wall.lineTo(X(k + 4), Y(-20)); wall.lineTo(X(k + 4), Y(-16)); }
    wall.lineTo(X(98), Y(-16)); wall.lineTo(X(98), Y(0)); wall.closePath(); fillStroke(g, wall, rgbOf(stone, -0.08));
    g.fillStyle = 'rgba(255,240,210,.12)'; g.fillRect(X(-90), Y(-16), 188 * s, 3 * s);
    g.fillStyle = 'rgba(30,20,14,.9)'; g.beginPath(); g.moveTo(X(-6), Y(0)); g.lineTo(X(-6), Y(-8)); g.arc(X(0), Y(-8), 6 * s, Math.PI, 0); g.lineTo(X(6), Y(0)); g.fill();
    for (const [dx, f] of [[-52, 1], [36, 0]]) { g.beginPath(); g.moveTo(X(dx), Y(-T[f ? 1 : 5][2] - T[f ? 1 : 5][3])); g.lineTo(X(dx), Y(-T[f ? 1 : 5][2] - T[f ? 1 : 5][3] - 9)); g.stroke(); g.fillStyle = burning ? '#8a1c14' : '#b8941e'; g.fillRect(X(dx), Y(-T[f ? 1 : 5][2] - T[f ? 1 : 5][3] - 9), 5 * s, 3 * s); }
    if (burning) { glyph.flame(g, X(-70), Y(-2), s); glyph.flame(g, X(60), Y(-2), s * 1.1); if (AMB) { AMB.smoke.push([X(-70), Y(-12)]); AMB.smoke.push([X(60), Y(-12)]); } }
    g.restore();
  }
  // A painted lake: sandy shore, a wet dark band, deep water in the middle, sky reflections and ripples
  function lakeBody(g, r, x, y, rx, ry, deep) {
    const p = blobPath(x, y, rx, ry, r, 22);
    g.save(); g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20,16,10,.25)'; g.lineWidth = 16; g.stroke(p);
    g.strokeStyle = '#b8a77a'; g.lineWidth = 11; g.stroke(p);
    g.strokeStyle = '#7a6c4c'; g.lineWidth = 4; g.stroke(p);
    const gr = g.createRadialGradient(x, y + ry * 0.2, 0, x, y, Math.max(rx, ry));
    gr.addColorStop(0, deep ? '#123a52' : '#1c4c66'); gr.addColorStop(0.7, deep ? '#1e5470' : '#2c6684'); gr.addColorStop(1, '#4a8aa0');
    g.fillStyle = gr; g.fill(p);
    g.clip(p);
    g.strokeStyle = 'rgba(10,24,34,.45)'; g.lineWidth = 9; g.stroke(p); // the bank shades the water near the shore
    for (let i = 0; i < Math.max(4, rx / 22); i++) { const yy = y - ry * 0.7 + r() * ry * 1.4, xx = x + (r() - 0.5) * rx * 1.2; dab(g, '170,210,235', xx, yy, 30 + r() * rx * 0.3, 2.2 + r() * 2, 0.35); } // sky reflections
    g.strokeStyle = 'rgba(200,230,245,.3)'; g.lineWidth = 0.9;
    for (let i = 0; i < rx * ry / 700; i++) glyph.wave(g, x + (r() - 0.5) * rx * 1.6, y + (r() - 0.5) * ry * 1.6, 0.7 + r() * 0.5);
    g.restore();
    if (AMB) AMB.water.push([x, y, rx * 0.75, ry * 0.7]);
  }
  // a painted brook or channel; cols = [bank, water, highlight]
  function stream(g, r, pts, w, cols) {
    const C = cols || ['#6e6044', '#2c6480', 'rgba(140,200,225,.55)'];
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20,16,10,.3)'; g.lineWidth = w + 7; line(g, pts.map(q => [q[0] + 1.5, q[1] + 2]));
    g.strokeStyle = C[0]; g.lineWidth = w + 5; line(g, pts);
    g.strokeStyle = C[1]; g.lineWidth = w; line(g, pts);
    g.strokeStyle = C[2]; g.lineWidth = Math.max(1, w * 0.22); line(g, pts.map(q => [q[0] - w * 0.18, q[1] - w * 0.12]));
    g.restore();
    if (AMB) for (let i = 2; i < pts.length - 1; i += 3) AMB.water.push([pts[i][0], pts[i][1], w * 0.6, w * 0.3]);
  }
  function rail(M) {
    const { g, W, H } = M, y0 = H * 0.88, path = [];
    for (let x = 14; x <= W - 14; x += 6) path.push([x, y0 + Math.sin(x / W * 5 + 1) * 9]);
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20,16,10,.3)'; g.lineWidth = 15; line(g, path.map(q => [q[0] + 1, q[1] + 2]));
    g.strokeStyle = '#7a7266'; g.lineWidth = 13; line(g, path); // ballast
    g.strokeStyle = '#4a3624'; g.lineWidth = 1.6; g.beginPath();
    for (const q of path) { g.moveTo(q[0], q[1] - 5); g.lineTo(q[0], q[1] + 5); }
    g.stroke();
    g.strokeStyle = '#c8ccd2'; g.lineWidth = 1.2; [-3, 3].forEach(o => line(g, path.map(q => [q[0], q[1] + o])));
    g.restore();
    M.label('a Roxfort Expressz vonala', 12, null, [W - 40 - 90, y0 - 26]);
    M.amb.rail = path;
    M.block(0, y0 - 14, W, 40);
  }

  /* ----- legendary creatures: one large ink illustration on the gold parchment ----- */
  const CREATURE = {
    spider(g, s) {
      g.save(); g.lineCap = 'round';
      for (const k of [-1, 1]) for (let i = 0; i < 4; i++) {
        const a0 = (-0.9 + i * 0.55) , kx = k;
        const p1 = [kx * 22 * s, (-8 + i * 7) * s], p2 = [kx * (48 + i * 4) * s, (-36 + i * 16) * s + a0], p3 = [kx * (76 + i * 6) * s, (14 + i * 16) * s];
        g.lineWidth = 3.2 * s; g.strokeStyle = ink(0.55); line(g, [p1, p2, p3]);
        g.lineWidth = 0.8; g.strokeStyle = ink(0.35); g.beginPath();
        for (let t = 0.15; t < 1; t += 0.15) { const q = [p2[0] + (p3[0] - p2[0]) * t, p2[1] + (p3[1] - p2[1]) * t]; g.moveTo(q[0], q[1]); g.lineTo(q[0] + kx * 3 * s, q[1] - 4 * s); } g.stroke();
      }
      g.restore();
      const ab = new Path2D(); ab.ellipse(0, 34 * s, 30 * s, 36 * s, 0, 0, TAU);
      const th = new Path2D(); th.ellipse(0, -6 * s, 21 * s, 18 * s, 0, 0, TAU);
      for (const p of [ab, th]) { g.fillStyle = 'rgba(60,45,30,.55)'; g.fill(p); g.strokeStyle = ink(0.7); g.lineWidth = 1.4; g.stroke(p); }
      g.strokeStyle = 'rgba(240,215,150,.4)'; g.lineWidth = 0.9; g.beginPath();
      for (let k = 0; k < 7; k++) { const yy = 10 * s + k * 8 * s; const half = Math.sqrt(Math.max(0, 1 - Math.pow((yy - 34 * s) / (36 * s), 2))) * 30 * s; g.moveTo(-half * 0.8, yy); g.quadraticCurveTo(0, yy + 4 * s, half * 0.8, yy); } g.stroke();
      g.fillStyle = 'rgba(255,240,200,.85)'; for (const [a, b, c] of [[-6, -14, 2.4], [6, -14, 2.4], [-11, -11, 1.6], [11, -11, 1.6], [-3, -19, 1.4], [3, -19, 1.4]]) { g.beginPath(); g.arc(a * s, b * s, c * s, 0, TAU); g.fill(); }
      g.strokeStyle = ink(0.7); g.lineWidth = 2 * s; g.beginPath(); g.moveTo(-5 * s, -24 * s); g.quadraticCurveTo(-9 * s, -32 * s, -4 * s, -36 * s); g.moveTo(5 * s, -24 * s); g.quadraticCurveTo(9 * s, -32 * s, 4 * s, -36 * s); g.stroke();
    },
    squid(g, s) {
      g.save(); g.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        const a = -0.2 + i * 0.32, len = 70 + (i % 3) * 14, ex = Math.cos(a + 1.2) * len * s, ey = 40 * s + Math.sin(a + 1.2) * len * s * 0.9;
        const cx = Math.cos(a + 1.2) * len * 0.5 * s + (i % 2 ? 18 : -18) * s, cy = 40 * s + Math.sin(a + 1.2) * len * 0.55 * s;
        g.lineWidth = (7 - i * 0.3) * s; g.strokeStyle = ink(0.55); g.beginPath(); g.moveTo(Math.cos(a + 1.2) * 14 * s, 30 * s); g.quadraticCurveTo(cx, cy, ex, ey); g.stroke();
        g.lineWidth = (5 - i * 0.3) * s; g.strokeStyle = 'rgba(170,95,95,.75)'; g.stroke();
        g.fillStyle = 'rgba(255,225,210,.8)'; for (let t = 0.3; t < 0.95; t += 0.13) { const u = 1 - t; const px = u * u * Math.cos(a + 1.2) * 14 * s + 2 * u * t * cx + t * t * ex, py = u * u * 30 * s + 2 * u * t * cy + t * t * ey; g.beginPath(); g.arc(px, py, 1.3 * s, 0, TAU); g.fill(); }
      }
      g.restore();
      const m = new Path2D(); m.moveTo(0, -70 * s); m.bezierCurveTo(30 * s, -50 * s, 30 * s, 10 * s, 18 * s, 34 * s); m.lineTo(-18 * s, 34 * s); m.bezierCurveTo(-30 * s, 10 * s, -30 * s, -50 * s, 0, -70 * s);
      const fin = new Path2D(); fin.moveTo(0, -70 * s); fin.lineTo(-26 * s, -48 * s); fin.lineTo(0, -40 * s); fin.lineTo(26 * s, -48 * s); fin.closePath();
      for (const p of [fin, m]) { g.fillStyle = 'rgba(170,95,95,.6)'; g.fill(p); g.strokeStyle = ink(0.7); g.lineWidth = 1.4; g.stroke(p); }
      g.strokeStyle = 'rgba(255,230,210,.45)'; g.lineWidth = 0.9; g.beginPath(); for (let k = 0; k < 6; k++) { g.moveTo(-12 * s + k * 2 * s, -40 * s + k * 10 * s); g.quadraticCurveTo(0, -36 * s + k * 10 * s, 12 * s - k * 2 * s, -40 * s + k * 10 * s); } g.stroke();
      g.fillStyle = 'rgba(255,245,215,.95)'; g.beginPath(); g.ellipse(-9 * s, 18 * s, 6 * s, 7 * s, 0, 0, TAU); g.ellipse(9 * s, 18 * s, 6 * s, 7 * s, 0, 0, TAU); g.fill(); g.stroke();
      g.fillStyle = ink(0.85); g.beginPath(); g.arc(-8 * s, 19 * s, 2.6 * s, 0, TAU); g.arc(10 * s, 19 * s, 2.6 * s, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(40,70,100,.5)'; g.lineWidth = 1; for (let i = -3; i <= 3; i++) glyph.wave(g, i * 26 * s, 104 * s + (i % 2) * 6 * s, 1.2);
    },
    dog3(g, s) { // side view facing right, three heads fanned up from the chest
      const fur = 'rgba(120,85,45,.9)';
      g.save(); g.lineCap = 'round'; g.strokeStyle = ink(0.6); g.lineWidth = 10 * s;
      line(g, [[-36 * s, 22 * s], [-42 * s, 44 * s], [-38 * s, 62 * s]]); line(g, [[-16 * s, 26 * s], [-14 * s, 62 * s]]); line(g, [[24 * s, 26 * s], [30 * s, 44 * s], [26 * s, 62 * s]]); line(g, [[40 * s, 20 * s], [44 * s, 62 * s]]);
      g.lineWidth = 5 * s; g.beginPath(); g.moveTo(-50 * s, 2 * s); g.quadraticCurveTo(-74 * s, -6 * s, -72 * s, -28 * s); g.stroke(); g.restore();
      const body = new Path2D(); body.ellipse(0, 10 * s, 52 * s, 26 * s, -0.05, 0, TAU);
      g.fillStyle = fur; g.fill(body); g.strokeStyle = ink(0.7); g.lineWidth = 1.4; g.stroke(body);
      g.strokeStyle = 'rgba(60,40,20,.35)'; g.lineWidth = 0.8; g.beginPath(); for (let k = -42; k < 44; k += 6) { g.moveTo(k * s, 0); g.lineTo((k - 3) * s, 14 * s); } g.stroke();
      [[-1.75, -8, 28, 46], [-1.05, 0, 36, 44], [-0.35, 6, 42, 36]].forEach(([th, oy, bx, len]) => {
        g.save(); g.translate(bx * s, (oy - 4) * s); g.rotate(th);
        g.lineCap = 'round'; g.strokeStyle = ink(0.6); g.lineWidth = 17 * s; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * s, 0); g.stroke(); g.strokeStyle = fur; g.lineWidth = 14 * s; g.stroke();
        g.translate((len + 4) * s, 0); g.rotate(-th * 0.8);
        const hd = new Path2D(); hd.ellipse(0, 0, 15 * s, 12 * s, 0, 0, TAU); hd.moveTo(8 * s, -7 * s); hd.lineTo(30 * s, -3 * s); hd.lineTo(31 * s, 4 * s); hd.lineTo(10 * s, 9 * s); hd.closePath();
        g.fillStyle = fur; g.fill(hd); g.strokeStyle = ink(0.75); g.lineWidth = 1.3; g.stroke(hd);
        g.beginPath(); g.moveTo(-5 * s, -9 * s); g.lineTo(-13 * s, -22 * s); g.lineTo(1 * s, -11 * s); g.closePath(); g.fillStyle = 'rgba(80,52,25,.95)'; g.fill(); g.stroke();
        g.fillStyle = 'rgba(255,244,210,.95)'; for (let t = 13; t < 30; t += 4) { g.beginPath(); g.moveTo(t * s, 3 * s); g.lineTo((t + 1.5) * s, 6.5 * s); g.lineTo((t + 3) * s, 3 * s); g.fill(); }
        g.fillStyle = 'rgba(220,60,30,.95)'; g.beginPath(); g.arc(5 * s, -3 * s, 2.3 * s, 0, TAU); g.fill();
        g.fillStyle = ink(0.9); g.beginPath(); g.arc(30 * s, -1 * s, 2 * s, 0, TAU); g.fill();
        g.restore();
      });
      g.strokeStyle = 'rgba(160,110,30,.95)'; g.lineWidth = 3 * s; g.beginPath(); g.arc(40 * s, -6 * s, 14 * s, -2.2, 0.6); g.stroke();
    },
    dragon(g, s) {
      const w = new Path2D(); w.moveTo(-10 * s, -10 * s); w.quadraticCurveTo(-30 * s, -80 * s, -90 * s, -70 * s); w.lineTo(-74 * s, -50 * s); w.lineTo(-84 * s, -36 * s); w.lineTo(-62 * s, -30 * s); w.lineTo(-66 * s, -14 * s); w.lineTo(-30 * s, -6 * s); w.closePath();
      g.fillStyle = 'rgba(70,60,50,.45)'; g.fill(w); g.strokeStyle = ink(0.7); g.lineWidth = 1.3; g.stroke(w);
      const b = new Path2D(); b.ellipse(0, 0, 40 * s, 18 * s, -0.1, 0, TAU);
      g.save(); g.lineCap = 'round'; g.strokeStyle = ink(0.6); g.lineWidth = 12 * s; line(g, [[30 * s, -6 * s], [50 * s, -30 * s], [64 * s, -44 * s]]); g.strokeStyle = 'rgba(70,60,50,.85)'; g.lineWidth = 9 * s; line(g, [[30 * s, -6 * s], [50 * s, -30 * s], [64 * s, -44 * s]]);
      g.strokeStyle = ink(0.6); g.lineWidth = 8 * s; g.beginPath(); g.moveTo(-36 * s, 6 * s); g.quadraticCurveTo(-80 * s, 30 * s, -110 * s, 10 * s); g.stroke(); g.restore();
      g.fillStyle = 'rgba(70,60,50,.75)'; g.fill(b); g.strokeStyle = ink(0.7); g.stroke(b);
      g.fillStyle = 'rgba(200,150,60,.9)'; for (let k = 0; k < 7; k++) { const t = k / 7, x = -36 * s - t * 70 * s, y = 6 * s + Math.sin(t * Math.PI) * 14 * s - 6 * s; g.beginPath(); g.moveTo(x - 3 * s, y); g.lineTo(x, y - 8 * s); g.lineTo(x + 3 * s, y); g.fill(); }
      const hd = new Path2D(); hd.moveTo(60 * s, -52 * s); hd.lineTo(86 * s, -48 * s); hd.lineTo(84 * s, -40 * s); hd.lineTo(62 * s, -38 * s); hd.closePath(); g.fillStyle = 'rgba(70,60,50,.9)'; g.fill(hd); g.stroke(hd);
      g.strokeStyle = 'rgba(200,150,60,.95)'; g.lineWidth = 2; g.beginPath(); g.moveTo(62 * s, -50 * s); g.lineTo(54 * s, -64 * s); g.moveTo(68 * s, -51 * s); g.lineTo(64 * s, -66 * s); g.stroke();
      const f = new Path2D(); f.moveTo(86 * s, -44 * s); f.quadraticCurveTo(110 * s, -56 * s, 130 * s, -40 * s); f.quadraticCurveTo(112 * s, -38 * s, 124 * s, -26 * s); f.quadraticCurveTo(104 * s, -34 * s, 86 * s, -42 * s); g.fillStyle = 'rgba(240,120,40,.55)'; g.fill(f);
      g.save(); g.lineCap = 'round'; g.strokeStyle = ink(0.6); g.lineWidth = 6 * s; line(g, [[-20 * s, 12 * s], [-24 * s, 34 * s]]); line(g, [[20 * s, 12 * s], [24 * s, 34 * s]]); g.restore();
    },
  };

  /* ----- extra painted glyphs for the later chapters (London, the manor) ----- */
  const EXTRA = {
    hedge(g, x, y, s) { // a clipped box hedge, frosted on top in the manor's winter
      const p = new Path2D(); p.moveTo(x - 10 * s, y); p.lineTo(x - 10 * s, y - 5 * s); p.quadraticCurveTo(x - 10 * s, y - 7.5 * s, x - 7 * s, y - 7.5 * s); p.lineTo(x + 7 * s, y - 7.5 * s); p.quadraticCurveTo(x + 10 * s, y - 7.5 * s, x + 10 * s, y - 5 * s); p.lineTo(x + 10 * s, y); p.closePath();
      g.fillStyle = '#2c4e30'; g.fill(p); g.stroke(p);
      g.fillStyle = 'rgba(170,210,140,.3)'; g.fillRect(x - 9 * s, y - 7 * s, 18 * s, 2.4 * s);
      g.fillStyle = 'rgba(0,10,0,.25)'; g.fillRect(x + 3 * s, y - 5 * s, 7 * s, 5 * s);
      if (BAKE.frost) { g.fillStyle = 'rgba(240,245,252,.6)'; g.fillRect(x - 9 * s, y - 7.4 * s, 18 * s, 1.4 * s); }
    },
    topiary(g, x, y, s) { // a clipped yew cone in a stone urn
      g.fillStyle = '#9a9488'; g.fillRect(x - 3 * s, y - 4 * s, 6 * s, 4 * s); g.strokeRect(x - 3 * s, y - 4 * s, 6 * s, 4 * s);
      const c = new Path2D(); c.moveTo(x, y - 18 * s); c.quadraticCurveTo(x + 6 * s, y - 8 * s, x + 4 * s, y - 4 * s); c.lineTo(x - 4 * s, y - 4 * s); c.quadraticCurveTo(x - 6 * s, y - 8 * s, x, y - 18 * s);
      g.fillStyle = '#2a4a2c'; g.fill(c); g.stroke(c); g.fillStyle = 'rgba(170,210,140,.3)'; g.beginPath(); g.moveTo(x, y - 17 * s); g.quadraticCurveTo(x - 5 * s, y - 9 * s, x - 3 * s, y - 5 * s); g.lineTo(x - 0.5 * s, y - 5 * s); g.closePath(); g.fill();
      if (BAKE.frost) { g.fillStyle = 'rgba(240,245,252,.6)'; g.beginPath(); g.moveTo(x, y - 18 * s); g.lineTo(x - 2 * s, y - 13 * s); g.lineTo(x + 2 * s, y - 13 * s); g.closePath(); g.fill(); }
    },
    peacock(g, x, y, s) { // one of the manor's white peacocks, tail fanned
      const t = new Path2D(); t.moveTo(x, y - 4 * s); t.arc(x, y - 4 * s, 9 * s, Math.PI * 1.05, Math.PI * 1.95); t.closePath();
      g.fillStyle = '#eef0f2'; g.fill(t); g.stroke(t);
      g.strokeStyle = 'rgba(150,160,175,.6)'; g.beginPath(); for (let k = 0; k < 7; k++) { const a = Math.PI * (1.1 + k * 0.12); g.moveTo(x, y - 4 * s); g.lineTo(x + Math.cos(a) * 8 * s, y - 4 * s + Math.sin(a) * 8 * s); } g.stroke();
      g.strokeStyle = 'rgba(30,22,16,.75)';
      const b = new Path2D(); b.ellipse(x + 1 * s, y - 3 * s, 2.6 * s, 2 * s, 0, 0, TAU); g.fillStyle = '#ffffff'; g.fill(b); g.stroke(b);
      g.beginPath(); g.moveTo(x + 2.4 * s, y - 4.4 * s); g.lineTo(x + 3.4 * s, y - 8 * s); g.stroke(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x + 3.5 * s, y - 8.4 * s, 1.1 * s, 0, TAU); g.fill(); g.stroke();
    },
    terrace(g, x, y, s, r) { // a row of three London terraced houses: brick or stucco fronts, one slate roof, chimney stacks
      const w = 8 * s, h = 10 * s, n = 3, L = x - w * n / 2, top = y - h, dx = 4 * s, dy = -2.4 * s;
      const side = new Path2D(); side.moveTo(L + w * n, y); side.lineTo(L + w * n + dx, y + dy); side.lineTo(L + w * n + dx, top + dy); side.lineTo(L + w * n, top); side.closePath();
      g.fillStyle = '#5a3a2c'; g.fill(side); g.stroke(side);
      const roof = new Path2D(); roof.moveTo(L - 0.6 * s, top); roof.lineTo(L + 1.5 * s, top - 4 * s); roof.lineTo(L + w * n + dx - 1 * s, top - 4 * s + dy); roof.lineTo(L + w * n + dx + 0.6 * s, top + dy); roof.lineTo(L + w * n, top); roof.closePath();
      g.fillStyle = '#4a4c5c'; g.fill(roof); g.stroke(roof);
      for (let i = 0; i < n; i++) {
        const fx = L + i * w, col = r() < 0.65 ? '#9a5a40' : '#d8ceb8';
        g.fillStyle = col; g.fillRect(fx, top, w, h); g.strokeRect(fx, top, w, h);
        g.fillStyle = 'rgba(40,30,26,.85)'; g.fillRect(fx + 1.2 * s, y - 4.6 * s, 2 * s, 4.6 * s);
        g.fillStyle = r() < 0.55 ? 'rgba(255,200,100,.95)' : 'rgba(60,70,90,.9)'; g.fillRect(fx + 4.2 * s, top + 2 * s, 2.4 * s, 2.6 * s); g.fillRect(fx + 4.2 * s, top + 5.6 * s, 2.4 * s, 2.4 * s);
        if (r() < 0.5) win(fx + 5.4 * s, top + 3.3 * s, 1);
        if (i % 2 === 0) { g.fillStyle = '#7a4a36'; g.fillRect(fx + w - 1.5 * s, top - 6.5 * s, 3 * s, 4 * s); g.strokeRect(fx + w - 1.5 * s, top - 6.5 * s, 3 * s, 4 * s); if (AMB && r() < 0.3) AMB.chim.push([fx + w, top - 6.5 * s]); }
      }
    },
    phonebox(g, x, y, s) { // the red telephone box: the Ministry's visitors' entrance
      const p = new Path2D(); p.rect(x - 3.4 * s, y - 15 * s, 6.8 * s, 15 * s); g.fillStyle = '#c0281e'; g.fill(p); g.stroke(p);
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x + 0.6 * s, y - 15 * s, 2.8 * s, 15 * s);
      const cap = new Path2D(); cap.moveTo(x - 4 * s, y - 15 * s); cap.quadraticCurveTo(x, y - 19 * s, x + 4 * s, y - 15 * s); cap.closePath(); g.fillStyle = '#a81e16'; g.fill(cap); g.stroke(cap);
      g.fillStyle = 'rgba(255,224,150,.95)'; for (let k = 0; k < 3; k++) g.fillRect(x - 2.2 * s, y - 12.5 * s + k * 3.2 * s, 2.4 * s, 2.4 * s);
      win(x - 1, y - 9 * s, 1);
    },
  };
  withShadow(EXTRA, 10, 3.4, 0.42); Object.assign(glyph, EXTRA);

  /* ----- chapter painters: the real place of each chapter, under the route and the landmarks ----- */
  // a painted lane or street: shadow, a darker kerb, the surface
  function lane(g, pts, w, col) {
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20,16,10,.22)'; g.lineWidth = w + 5; line(g, pts.map(q => [q[0] + 1, q[1] + 1.5]));
    g.strokeStyle = rgbOf(col, -0.3); g.lineWidth = w + 2; line(g, pts);
    g.strokeStyle = col; g.lineWidth = w; line(g, pts);
    g.strokeStyle = 'rgba(255,245,220,.12)'; g.lineWidth = w * 0.35; line(g, pts);
    g.restore();
  }
  const wave = (W, y0, amp, k, ph) => { const out = []; for (let x = 0; x <= W; x += 16) out.push([x, y0 + Math.sin(x / W * k + ph) * amp]); return out; };
  const PAINT = {
    1(M) { // Roxmorts in winter: snowy peaks, snow-capped roofs along the high street and its lanes, the railway with the Express
      const { g, W, H, r } = M;
      BAKE.snow = true;
      mountains(g, W, 92, r, true);
      for (let i = 0; i < 18; i++) dab(g, '244,247,250', r() * W, 110 + r() * 60, 40 + r() * 70, 10 + r() * 14, 0.35); // drifts below the hills
      for (let i = 0; i < 10; i++) dab(g, '244,247,250', r() * W, 160 + r() * (H - 220), 20 + r() * 40, 6 + r() * 10, 0.28);
      lane(g, wave(W, H * 0.53, 26, 7, 0.6), 9, '#a89a7c');
      lane(g, [[W * 0.3, H * 0.53], [W * 0.34, H * 0.3], [W * 0.38, 120]], 6, '#a89a7c');
      lane(g, [[W * 0.62, H * 0.56], [W * 0.66, H * 0.78]], 6, '#a89a7c');
      rail(M);
      M.cluster(['house', 'house', 'house', 'pine'], W * 0.5, H * 0.52, W * 0.42, H * 0.3, W * H / 4200);
      M.scatter(['pine', 'pine', 'house', 'rock'], W * H / 11000);
      M.label('Roxmorts', 22);
      M.amb.flyer = 'birds'; M.amb.cloud = 'cloud';
    },
    2(M) { // the Forbidden Forest: dense canopy, a brook, Hagrid's side, the castle far away
      const { g, W, H, r } = M;
      BAKE.leaf = '#2e5a2a'; BAKE.leaf2 = '#3e6a30'; BAKE.pine = '#1e4226';
      for (let i = 0; i < 30; i++) dab(g, '14,24,12', r() * W, 120 + r() * (H - 140), 40 + r() * 70, 24 + r() * 40, 0.35);
      M.castle('left', 0.55);
      const sx = W * 0.09, brook = []; for (let y = 90; y <= H - 14; y += 10) brook.push([sx + Math.sin(y / 46) * 16 + (y / H) * 30, y]);
      stream(g, r, brook, 10);
      M.scatter(['canopy', 'canopy', 'canopy', 'canopy', 'canopy', 'pine', 'pine', 'oak'], W * H / 2100, 0.95);
      M.label('Tiltott Rengeteg', 22);
      M.amb.flyer = 'bats'; M.amb.cloud = 'fog';
    },
    3(M) { // the Black Lake and the grounds: the castle on the far shore, the lake below
      const { g, W, H, r } = M;
      mountains(g, W, 86, r, true);
      M.castle('right', 0.75);
      lakeBody(g, r, W * 0.6, H * 0.97, W * 0.42, H * 0.2);
      lane(g, [[W * 0.06, H * 0.42], [W * 0.3, H * 0.36], [W * 0.62, 118], [W - 120, 112]], 5, '#b0a080');
      M.scatter(['oak', 'oak', 'oak', 'pine', 'rock'], W * H / 6500);
      M.label('Fekete-tó', 22, null, [W * 0.6, H * 0.93]);
      M.amb.flyer = 'birds'; M.amb.cloud = 'cloud';
    },
    4(M) { // the Chamber of Secrets: dark flagstones, big pipes, a channel, serpent pillars, torches and puddles
      const { g, W, H, r } = M;
      for (let i = 0; i < 24; i++) dab(g, '8,14,10', r() * W, r() * H, 60 + r() * 90, 40 + r() * 60, 0.35);
      for (let i = 0; i < 10; i++) dab(g, '60,110,80', r() * W, r() * H, 30 + r() * 50, 14 + r() * 20, 0.18); // damp, mossy patches
      const cy = H * 0.9, chn = []; for (let x = 14; x <= W - 14; x += 12) chn.push([x, cy + Math.sin(x / 70) * 6]);
      stream(g, r, chn, 16, ['#5a6458', '#1e3a2e', 'rgba(120,190,150,.4)']); M.block(0, cy - 16, W, 34);
      g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
      const pipes = [[[[14, 98], [W * 0.3, 98], [W * 0.3, 128]], 12], [[[W - 14, 112], [W * 0.7, 112], [W * 0.7, 88]], 11], [[[30, H - 30], [30, H * 0.55], [14, H * 0.55]], 10], [[[W - 34, H * 0.42], [W - 34, H * 0.78]], 10]];
      for (const [pts, w] of pipes) {
        g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = w + 4; line(g, pts.map(q => [q[0] + 2, q[1] + 3]));
        g.strokeStyle = '#2a302a'; g.lineWidth = w; line(g, pts); g.strokeStyle = '#6e7a68'; g.lineWidth = w - 3; line(g, pts);
        g.strokeStyle = 'rgba(230,240,220,.35)'; g.lineWidth = 1.4; line(g, pts.map(q => [q[0] - w * 0.18, q[1] - w * 0.18]));
        g.strokeStyle = '#2a302a'; g.lineWidth = 1.4;
        for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
          for (let d = 30; d < L - 10; d += 46) { const px = a[0] + ux * d, py = a[1] + uy * d; g.beginPath(); g.moveTo(px - uy * (w / 2 + 2), py + ux * (w / 2 + 2)); g.lineTo(px + uy * (w / 2 + 2), py - ux * (w / 2 + 2)); g.stroke(); } }
        M.block(Math.min(...pts.map(q => q[0])) - w, Math.min(...pts.map(q => q[1])) - w, Math.max(...pts.map(q => q[0])) - Math.min(...pts.map(q => q[0])) + 2 * w, Math.max(...pts.map(q => q[1])) - Math.min(...pts.map(q => q[1])) + 2 * w);
      }
      g.restore();
      M.scatter(['serpent', 'serpent', 'pillar', 'rock', 'torch', 'torch', 'puddle', 'puddle'], W * H / 6000);
      M.label('Mardekár Malazár kamrája', 15);
      M.amb.flyer = 'bats'; M.amb.cloud = 'fog'; M.dark = true;
    },
    5(M) { // the Ministry of Magic is under London: terraced streets, the red telephone box of the visitors' entrance, the Thames
      const { g, W, H, r } = M;
      const ry = H * 0.92, river = wave(W, ry, 8, 4, 1.2);
      lane(g, wave(W, H * 0.5, 18, 5, 0.3), 14, '#4a4a4e');
      lane(g, [[W * 0.24, 110], [W * 0.27, H * 0.5], [W * 0.22, ry - 20]], 11, '#4a4a4e');
      lane(g, [[W * 0.72, 112], [W * 0.7, H * 0.5], [W * 0.76, ry - 20]], 11, '#4a4a4e');
      stream(g, r, river, 30, ['#5a5850', '#3e5a6a', 'rgba(180,210,225,.45)']); M.block(0, ry - 22, W, 44);
      const bx = W * 0.5; g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(bx - 16, ry - 22, 36, 46); g.fillStyle = '#8a8478'; g.fillRect(bx - 18, ry - 24, 36, 46); g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(bx - 18, ry - 24, 4, 46); // a bridge over the river
      M.feature('phonebox', 1.6);
      M.cluster(['terrace', 'terrace', 'terrace', 'oak'], W * 0.5, H * 0.52, W * 0.44, H * 0.32, W * H / 4600);
      M.label('London', 22); M.label('Temze', 14, null, [W * 0.2, ry + 5]);
      M.amb.flyer = 'birds'; M.amb.cloud = 'cloud';
    },
    6(M) { // Malfoy Manor in Wiltshire: frosted lawns, the hedged drive, the manor house, white peacocks, a frozen pond
      const { g, W, H, r } = M;
      BAKE.frost = true;
      M.building(manorHouse, 'right', 0.8);
      lane(g, [[30, 128], [W * 0.4, 122], [W - 230, 116]], 10, '#c8c2b0');
      for (const x0 of [40, W * 0.22, W * 0.4]) for (const sd of [-1, 1]) { g.save(); g.translate(0, 0); glyph.hedge(g, x0 + 26, 128 + sd * 11 + (sd > 0 ? 8 : 0), 1.2); g.restore(); }
      lakeBody(g, r, W * 0.3, H * 0.96, W * 0.2, H * 0.12, false);
      g.save(); g.globalAlpha = 0.6; g.fillStyle = '#dce8f0'; g.fill(blobPath(W * 0.3, H * 0.96, W * 0.19, H * 0.11, rng(66), 22)); g.restore(); // the pond is frozen
      M.scatter(['hedge', 'hedge', 'topiary', 'topiary', 'peacock', 'oak'], W * H / 7000);
      M.label('Wiltshire', 22);
      M.amb.cloud = 'fog'; M.amb.flyer = 'birds';
    },
    7(M) { // the Battle of Hogwarts: the burning castle, smoke, scorched grounds
      const { g, W, H, r } = M;
      for (let i = 0; i < 5; i++) dab(g, '255,120,50', W * 0.7 + r() * W * 0.3, 60 + r() * 50, 90, 40, 0.18);
      M.castle('right', 0.85, true);
      M.scatter(['rock', 'rock', 'oak', 'pine', 'flame', 'flame', 'crater'], W * H / 8000);
      M.amb.flyer = null; M.amb.cloud = 'smoke'; M.amb.spells = true; M.dark = true;
    },
    L1(M) { // Fluffy and the mountain trolls: castle corridors and grounds
      const { g, W, H, r } = M;
      mountains(g, W, 88, r, true);
      M.castle('right', 0.6);
      M.creature('dog3');
      M.scatter(['rock', 'pine', 'oak', 'oak', 'torch'], W * H / 9000);
      M.amb.flyer = 'birds'; M.amb.cloud = 'cloud';
    },
    L2(M) { // Aragog's realm: the deep forest full of webs
      const { g, W, H, r } = M;
      BAKE.leaf = '#264a26'; BAKE.leaf2 = '#34562a'; BAKE.pine = '#183a20';
      for (let i = 0; i < 30; i++) dab(g, '10,18,10', r() * W, r() * H, 50 + r() * 70, 30 + r() * 40, 0.4);
      M.creature('spider');
      M.scatter(['canopy', 'canopy', 'canopy', 'web', 'pine'], W * H / 2600, 0.9);
      M.amb.flyer = 'bats'; M.amb.cloud = 'fog'; M.dark = true;
    },
    L3(M) { // the depths of the Black Lake: water everywhere, weed beds and rocks on the bottom
      const { g, W, H, r } = M;
      for (let i = 0; i < 26; i++) { const x = r() * W, y = 100 + r() * (H - 120); dab(g, '40,90,50', x, y, 20 + r() * 30, 8 + r() * 10, 0.5); }
      M.creature('squid');
      M.scatter(['wave', 'wave', 'rock', 'rock'], W * H / 12000);
      M.amb.water.push([W * 0.5, H * 0.55, W * 0.45, H * 0.35]);
      M.amb.flyer = null; M.amb.cloud = 'fog';
    },
    L4(M) { // the dragons' mountains: volcanic peaks with glowing seams, scorched crags
      const { g, W, H, r } = M;
      mountains(g, W, 98, r, false, true);
      M.creature('dragon');
      M.scatter(['rock', 'rock', 'rock', 'flame', 'pine', 'crater'], W * H / 8000);
      M.amb.cloud = 'smoke'; M.dark = true;
    },
  };
  // Malfoy Manor: a long stone house with two wings and towers, dark slate roofs, many lit windows (x, y = ground centre)
  function manorHouse(g, x, y, s) {
    const X = dx => x + dx * s, Y = dy => y + dy * s;
    dab(g, '14,12,10', X(14), Y(6), 120 * s, 16 * s, 0.45);
    g.save(); g.lineWidth = 0.9; g.strokeStyle = 'rgba(30,22,16,.8)';
    const parts = [[-86, 36, 30, 12], [-50, 40, 40, 16], [0, 64, 46, 20], [50, 40, 40, 16], [86, 36, 30, 12]];
    for (const [dx, w, h, rh] of parts) {
      const p = new Path2D(); p.rect(X(dx - w / 2), Y(-h), w * s, h * s); fillStroke(g, p, '#b8b2a4');
      g.fillStyle = 'rgba(20,18,34,.3)'; g.fillRect(X(dx), Y(-h), w * s / 2, h * s);
      const r = new Path2D(); r.moveTo(X(dx - w / 2 - 2), Y(-h)); r.lineTo(X(dx - w / 2 + 6), Y(-h - rh)); r.lineTo(X(dx + w / 2 - 6), Y(-h - rh)); r.lineTo(X(dx + w / 2 + 2), Y(-h)); r.closePath(); fillStroke(g, r, '#3a3e4a');
      if (BAKE.frost) { g.fillStyle = 'rgba(240,245,252,.45)'; g.fill(r); }
      for (let k = 0; k < Math.floor(w / 9); k++) for (let j = 0; j < Math.floor(h / 13); j++) { const wx = X(dx - w / 2 + 5 + k * 9), wy = Y(-h + 5 + j * 12); g.fillStyle = (k + j) % 3 ? 'rgba(255,200,110,.95)' : 'rgba(70,90,110,.9)'; g.fillRect(wx, wy, 3 * s, 5 * s); if ((k + j) % 3 && (k + j) % 2) win(wx + 1.5 * s, wy + 2.5 * s, 1); }
    }
    for (const dx of [-30, 30]) { g.fillStyle = '#6a5446'; g.fillRect(X(dx), Y(-58), 5 * s, 10 * s); if (AMB) AMB.chim.push([X(dx + 2), Y(-58)]); }
    g.fillStyle = 'rgba(30,20,14,.9)'; g.beginPath(); g.moveTo(X(-7), Y(0)); g.lineTo(X(-7), Y(-12)); g.arc(X(0), Y(-12), 7 * s, Math.PI, 0); g.lineTo(X(7), Y(0)); g.fill();
    g.strokeStyle = '#1a1612'; g.lineWidth = 1.4; for (let k = -110; k <= 110; k += 5) { if (Math.abs(k) < 14) continue; g.beginPath(); g.moveTo(X(k), Y(14)); g.lineTo(X(k), Y(4)); g.stroke(); } // the wrought-iron railings
    g.beginPath(); g.moveTo(X(-110), Y(6)); g.lineTo(X(-14), Y(6)); g.moveTo(X(14), Y(6)); g.lineTo(X(110), Y(6)); g.stroke();
    g.restore();
  }

  /* ----- baking one chapter map ----- */
  const seedOf = ch => (typeof ch.id === 'number' ? 77 + ch.id : 300 + ch.n);
  function bake(ch, W, H, dpr, pts, route, open) {
    const key = ch.id + '|' + W + 'x' + H + '@' + dpr + (open ? '' : '|fog');
    let B = bgCache.get(key);
    if (B) return B;
    const c = document.createElement('canvas'); c.width = Math.ceil(W * dpr); c.height = Math.ceil(H * dpr);
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const amb = { win:[], water:[], chim:[], smoke:[], fire:[], flies:[], glow:[], rail:null, flyer:null, cloud:null, spells:false };
    AMB = amb;
    const leg = ch.kind === 'legendary', P = palOf(ch);
    BAKE = { soil:P.soil, ground:P.g[0], snow:false, frost:false, leaf:null, leaf2:null, pine:null };
    terrainBase(g, W, H, ch, seedOf(ch));
    const r = rng(typeof ch.id === 'number' ? 101 + ch.id * 31 : 777 + ch.n * 53);
    const occ = [], blocks = [], later = [];
    // a spot is clear when it keeps away from the nodes (and the labels under them), the route, the title and other props
    function clear(x, y, rad) {
      if (x < 24 + rad || x > W - 24 - rad || y < 26 + rad * 0.5 || y > H - 16) return false;
      if (Math.abs(x - W / 2) < 150 + rad && y < 84) return false;
      for (const p of pts) { const dx = x - p[0], dy = y - p[1]; if (dx * dx + dy * dy < (rad + 40) * (rad + 40)) return false; if (Math.abs(dx) < 78 + rad && dy > 0 && dy < 66 + rad) return false; }
      for (const q of route) { const dx = q[0] - x, dy = q[1] - y; if (dx * dx + dy * dy < (rad + 12) * (rad + 12)) return false; }
      for (const o of occ) if (Math.hypot(o[0] - x, o[1] - y) < rad + o[2]) return false;
      for (const b of blocks) if (x > b[0] - rad && x < b[0] + b[2] + rad && y > b[1] - rad && y < b[1] + b[3] + rad) return false;
      return true;
    }
    const pen = () => { g.strokeStyle = 'rgba(34,22,12,.78)'; g.lineWidth = 0.85; g.setLineDash([]); g.lineJoin = 'round'; };
    const put = (k, x, y, s) => { pen(); glyph[k](g, x, y, s, r); occ.push([x, y - 8 * s, 6 * s]); };
    // label text on the painted ground: dark script with a pale halo, as on an illustrated map
    const inkText = (text, x, y, size, a) => {
      g.font = `italic ${size}px ${SCRIPT}`; g.textAlign = 'center'; g.lineJoin = 'round';
      g.strokeStyle = 'rgba(250,240,214,.72)'; g.lineWidth = size > 16 ? 4 : 3; g.strokeText(text, x, y);
      g.fillStyle = `rgba(46,26,10,${a})`; g.fillText(text, x, y);
    };
    const M = {
      g, W, H, r, pts, route, amb, ch, dark:false,
      block(x, y, w, h) { blocks.push([x, y, w, h]); },
      scatter(kinds, n, sMul) { later.push(() => {
        for (let i = 0, placed = 0; i < n * 6 && placed < n; i++) {
          const x = 30 + r() * (W - 60), y = 96 + r() * (H - 112), s = (0.8 + r() * 0.5) * (sMul || 1), k = kinds[Math.floor(r() * kinds.length)];
          if (!clear(x, y - 8 * s, 9 * s)) continue;
          put(k, x, y, s); placed++;
          if (k === 'house' && r() < 0.6 && clear(x + 13 * s, y - 5, 7 * s)) put('house', x + 13 * s, y + 3, s * 0.9);
        }
      }); },
      // a denser group (a village, a city block) inside an ellipse, drawn back to front
      cluster(kinds, cx, cy, rx, ry, n, sMul) { later.push(() => {
        const out = [];
        for (let i = 0; i < n * 8 && out.length < n; i++) {
          const a = r() * TAU, d = Math.sqrt(r()), x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d, s = (0.85 + r() * 0.4) * (sMul || 1), k = kinds[Math.floor(r() * kinds.length)];
          if (!clear(x, y - 8 * s, 8 * s) || out.some(o => Math.abs(o[0] - x) < 15 * s && Math.abs(o[1] - y) < 11 * s)) continue;
          out.push([x, y, s, k]); occ.push([x, y - 8 * s, 5 * s]);
        }
        out.sort((p, q) => p[1] - q[1]).forEach(([x, y, s, k]) => { pen(); glyph[k](g, x, y, s, r); });
      }); },
      // one glyph at the free spot nearest the middle of the map
      feature(kind, s) { later.push(() => {
        let best = null, bd = 1e9;
        for (let i = 0; i < 260; i++) { const x = 60 + r() * (W - 120), y = 150 + r() * (H - 200); if (!clear(x, y - 10 * s, 12 * s)) continue; const d = Math.hypot(x - W / 2, (y - H / 2) * 1.6); if (d < bd) { bd = d; best = [x, y]; } }
        if (best) put(kind, best[0], best[1], s);
      }); },
      label(text, size, _near, at) { later.push(() => {
        g.font = `italic ${size}px ${SCRIPT}`; const w = g.measureText(text).width;
        const ok = (x, y) => [-0.5, -0.25, 0, 0.25, 0.5].every(f => clear(x + f * w, y - size * 0.35, size * 0.55));
        let spot = at || null;
        for (let i = 0; i < 80 && !spot; i++) { const x = 40 + w / 2 + r() * (W - 80 - w), y = 110 + r() * (H - 150); if (ok(x, y)) spot = [x, y]; }
        if (!spot) return;
        inkText(text, spot[0], spot[1], size, size > 16 ? 0.85 : 0.78);
        for (const f of [-0.5, 0, 0.5]) occ.push([spot[0] + f * w, spot[1] - size * 0.35, size * 0.6]);
      }); },
      // a large building in the top band, kept clear of the title (the castle, the manor)
      building(fn, side, sMax, arg, name) {
        g.font = `italic ${Math.round(Math.min(30, W / 28))}px ${SCRIPT}`;
        const th = g.measureText(ch.name).width / 2 + 40, room = (W - 24 - (W / 2 + th)) / 224;
        const s = Math.max(0.34, Math.min(sMax, W / 1150, room)), half = 112 * s, x = side === 'right' ? W - 24 - half : 24 + half, y = 100;
        fn(g, x, y, s, arg); blocks.push([x - half, 16, half * 2, y - 6]);
        if (name) M.label(name, 13, null, [x, y + 19]);
      },
      castle(side, sMax, burning) { M.building(castleBig, side, sMax, burning, 'Roxfort'); },
      // a legendary creature drawn in ink on a parchment cartouche, the way old maps showed their monsters
      creature(kind) {
        const s = Math.min(W, H) / 420;
        let best = null, bs = -1e9;
        for (const fx of [0.16, 0.3, 0.5, 0.7, 0.84]) for (const fy of [0.4, 0.58, 0.76]) {
          const x = W * fx, y = H * fy;
          let d = Math.min(...pts.map(p => Math.hypot((p[0] - x) * 0.8, p[1] + 24 - y)));
          d = Math.min(d, ...route.map(q => Math.hypot(q[0] - x, q[1] - y) + 30));
          if (d > bs) { bs = d; best = [x, y]; }
        }
        dab(g, '20,14,8', best[0] + 8 * s, best[1] + 10 * s, 120 * s, 84 * s, 0.35);
        dab(g, '240,222,170', best[0], best[1], 118 * s, 82 * s, 0.85); dab(g, '250,236,190', best[0], best[1], 90 * s, 62 * s, 0.7);
        g.save(); g.translate(best[0], best[1]); g.globalAlpha = 0.8; CREATURE[kind](g, s); g.restore();
        occ.push([best[0], best[1], 55 * s]);
      },
    };
    (PAINT[ch.id] || PAINT[1])(M);
    // every node stands in a small trodden clearing (under the route and the banner)
    for (const p of pts) { dab(g, '20,16,10', p[0] + 4, p[1] + 10, 40, 16, 0.3); dab(g, tone(P.soil, 0.12), p[0], p[1] + 6, 34, 13, 0.55); }
    // the landmark of every level: the free spot around its node farthest from the route and the other nodes
    const ls = W < 700 ? 0.8 : 1;
    (ch.levels || []).forEach((id, i) => {
      const lm = LANDMARK[id]; if (!lm || !LM[lm[0]] || !pts[i]) return;
      const p = pts[i], s = ls * (lm[1] || 1);
      let best = null, bs = -1e9;
      for (const [ox, oy] of [[0, -62], [-56, -48], [56, -48], [-68, -6], [68, -6]]) {
        const x = p[0] + ox, y = p[1] + oy;
        let d = 1e9;
        for (const q of route) d = Math.min(d, Math.hypot(q[0] - x, q[1] - y));
        pts.forEach((o, j) => { if (j !== i) { d = Math.min(d, Math.hypot(o[0] - x, o[1] - y) - 30); if (Math.abs(o[0] - x) < 90 && y > o[1] && y < o[1] + 70) d -= 40; } });
        for (const o of occ) d = Math.min(d, Math.hypot(o[0] - x, o[1] - y) - o[2]);
        if (x < 40 || x > W - 40) d -= 60;
        if (y < 40 || (Math.abs(x - W / 2) < 160 && y < 90)) d -= 50;
        if (d > bs) { bs = d; best = [x, y]; }
      }
      groundPatch(g, best[0], best[1] + 14, 16 * s); pen(); LM[lm[0]](g, best[0], best[1] + 14, s, r);
      occ.push([best[0], best[1], 26 * s]);
    });
    later.forEach(f => f());
    // compass rose in a free corner (the bottom left one holds the Bestiárium button): gilt points on a dark disc
    const cc = [[W - 56, H - 54], [56, 92], [W - 56, 92]].find(q => clear(q[0], q[1], 26));
    if (cc) {
      const [cx, cy] = cc;
      dab(g, '10,8,6', cx + 3, cy + 4, 30, 30, 0.4);
      g.fillStyle = 'rgba(40,28,16,.55)'; g.beginPath(); g.arc(cx, cy, 19, 0, TAU); g.fill();
      g.strokeStyle = '#d6b060'; g.lineWidth = 1.2; g.beginPath(); g.arc(cx, cy, 18, 0, TAU); g.stroke();
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 - Math.PI / 2;
        g.fillStyle = i ? '#b89448' : '#f2d27a'; g.beginPath(); g.moveTo(cx + Math.cos(a) * 24, cy + Math.sin(a) * 24); g.lineTo(cx + Math.cos(a + 0.5) * 6, cy + Math.sin(a + 0.5) * 6); g.lineTo(cx + Math.cos(a - 0.5) * 6, cy + Math.sin(a - 0.5) * 6); g.closePath(); g.fill();
        g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.moveTo(cx + Math.cos(a) * 24, cy + Math.sin(a) * 24); g.lineTo(cx, cy); g.lineTo(cx + Math.cos(a - 0.5) * 6, cy + Math.sin(a - 0.5) * 6); g.closePath(); g.fill();
      }
      g.font = 'bold 12px Georgia, serif'; g.textAlign = 'center'; g.lineJoin = 'round'; g.strokeStyle = 'rgba(20,12,6,.8)'; g.lineWidth = 3; g.strokeText('É', cx, cy - 28); g.fillStyle = '#f2d27a'; g.fillText('É', cx, cy - 28);
    }
    sceneLight(g, W, H, M.dark);
    if (!open) { // a locked chapter: drained of colour under drifting banks of cloud (the fog of war)
      g.save(); g.globalCompositeOperation = 'saturation'; g.fillStyle = 'rgba(128,128,128,.65)'; g.fillRect(0, 0, W, H); g.restore();
      g.fillStyle = 'rgba(214,214,222,.22)'; g.fillRect(0, 0, W, H);
      cloudBank(g, W, H, r, Math.round(W * H / 26000), 0.62);
      amb.win.length = 0; amb.fire.length = 0; amb.glow.length = 0; amb.flies.length = 0; amb.spells = false;
    }
    mapFrame(g, W, H, leg);
    // the chapter title on a parchment ribbon at the top
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const tf = Math.round(Math.min(30, W / 28)), sub = leg ? 'Legendás lények' : ch.n + '. fejezet';
    g.font = `italic ${tf}px ${SCRIPT}`;
    const tw = Math.max(170, g.measureText(ch.name).width + 56), ty = 16, th = tf + 34;
    const rib = new Path2D(); rib.moveTo(W / 2 - tw / 2 - 18, ty + 8); rib.lineTo(W / 2 - tw / 2, ty); rib.lineTo(W / 2 + tw / 2, ty); rib.lineTo(W / 2 + tw / 2 + 18, ty + 8);
    rib.lineTo(W / 2 + tw / 2 + 8, ty + th / 2 + 4); rib.lineTo(W / 2 + tw / 2 + 18, ty + th); rib.lineTo(W / 2 - tw / 2 - 18, ty + th); rib.lineTo(W / 2 - tw / 2 - 8, ty + th / 2 + 4); rib.closePath();
    g.save(); g.translate(2, 3); g.fillStyle = 'rgba(10,6,2,.4)'; g.fill(rib); g.restore();
    const rg = g.createLinearGradient(0, ty, 0, ty + th);
    if (leg) { rg.addColorStop(0, '#fbe7a8'); rg.addColorStop(1, '#e0b860'); } else { rg.addColorStop(0, '#f4e6c2'); rg.addColorStop(1, '#d8c294'); }
    g.fillStyle = rg; g.fill(rib); g.strokeStyle = leg ? '#8a5a10' : '#6a4a26'; g.lineWidth = 1.2; g.stroke(rib);
    g.fillStyle = leg ? 'rgba(110,62,6,.95)' : 'rgba(46,26,10,.92)'; g.fillText(ch.name, W / 2, ty + tf + 4);
    g.font = 'italic 12px Georgia, serif'; g.fillStyle = leg ? 'rgba(110,62,6,.8)' : 'rgba(70,44,20,.8)'; g.fillText(sub, W / 2, ty + tf + 22);
    AMB = null;
    B = { c, amb };
    if (bgCache.size > 12) bgCache.delete(bgCache.keys().next().value);
    bgCache.set(key, B);
    return B;
  }
  // the cloud cover of a chapter (the first-open reveal parts it like the fog of war lifting)
  function blankOf(ch, W, H, dpr) {
    const key = 'blank|' + ch.id + '|' + W + 'x' + H + '@' + dpr;
    let B = bgCache.get(key);
    if (B) return B.c;
    const c = document.createElement('canvas'); c.width = Math.ceil(W * dpr); c.height = Math.ceil(H * dpr);
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lg = g.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, '#e8eaf0'); lg.addColorStop(1, '#b8bcc8');
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
    cloudBank(g, W, H, rng(seedOf(ch) * 3 + 1), Math.round(W * H / 14000), 0.9);
    mapFrame(g, W, H, ch.kind === 'legendary');
    bgCache.set(key, { c });
    return c;
  }
  // Catmull-Rom route through the points, sampled
  function routeSamples(P) {
    const out = [];
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || P[i + 1];
      const seg = [];
      for (let k = 0; k <= 24; k++) {
        const t = k / 24, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        seg.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
      }
      out.push(seg);
    }
    return out;
  }
  // one route segment: walked = a trodden dirt path with footprints, else a faint dashed trail; frac draws only the first part
  function strokeSeg(g, seg, walked, leg, frac) {
    const n = frac == null ? seg.length : Math.max(2, Math.round(seg.length * frac));
    const line = () => { g.beginPath(); for (let k = 0; k < n; k++) (k ? g.lineTo(seg[k][0], seg[k][1]) : g.moveTo(seg[k][0], seg[k][1])); g.stroke(); };
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (!walked) {
      g.setLineDash([5, 8]); g.strokeStyle = 'rgba(30,20,10,.35)'; g.lineWidth = 3.2; line();
      g.strokeStyle = 'rgba(250,238,204,.55)'; g.lineWidth = 1.6; line(); g.setLineDash([]);
      return;
    }
    g.setLineDash([]);
    g.strokeStyle = 'rgba(24,14,6,.42)'; g.lineWidth = 8.5; line();
    g.strokeStyle = leg ? 'rgba(206,160,72,.95)' : 'rgba(170,140,96,.95)'; g.lineWidth = 6; line();
    g.strokeStyle = leg ? 'rgba(250,222,140,.8)' : 'rgba(226,204,158,.75)'; g.lineWidth = 2.2; line();
    g.fillStyle = 'rgba(70,44,20,.5)';
    for (let k = 3; k < n - 2; k += 3) {
      const q = seg[k], q2 = seg[k + 1], ang = Math.atan2(q2[1] - q[1], q2[0] - q[0]), sd = (k / 3) % 2 ? 1 : -1;
      g.save(); g.translate(q[0] - Math.sin(ang) * sd * 1.6, q[1] + Math.cos(ang) * sd * 1.6); g.rotate(ang); g.beginPath(); g.ellipse(0, 0, 1.9, 1.05, 0, 0, TAU); g.fill(); g.restore();
    }
  }

  /* ================= ambient layer: light animation over the baked map (cheap, ~30 fps, paused while hidden) ================= */
  let SPR = null;
  function sprites() {
    if (SPR) return SPR;
    const mk = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); return c; };
    const glow = rgb => mk(64, 64, g => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.35, `rgba(${rgb},.42)`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
    const soft = (rgb, a) => mk(128, 128, g => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(0.6, `rgba(${rgb},${a * 0.5})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
    const glows = {};
    SPR = {
      warm:glow('255,190,90'), wand:glow('255,236,170'), green:glow('150,255,140'),
      glowOf:rgb => glows[rgb] || (glows[rgb] = glow(rgb)),
      fog:soft('246,242,232', 0.8), smoke:soft('120,112,104', 0.7), smokeDark:soft('60,52,48', 0.75),
      // a painted cumulus: soft white puffs, lit from the upper left, greyer underneath
      cloud:mk(200, 100, g => {
        const C = [[46, 62, 26], [76, 46, 30], [112, 40, 32], [146, 54, 26], [94, 66, 26], [128, 68, 22], [168, 66, 18]];
        const puff = (x, y, rr, rgb, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(0.7, `rgba(${rgb},${a * 0.8})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill(); };
        for (const [x, y, rr] of C) puff(x + 3, y + 6, rr + 4, '150,156,176', 0.55);
        for (const [x, y, rr] of C) puff(x, y, rr, '250,250,252', 0.95);
        for (const [x, y, rr] of C) puff(x - rr * 0.3, y - rr * 0.35, rr * 0.55, '255,255,255', 0.8);
      }),
      cloudShade:soft('18,22,34', 0.5),
    };
    return SPR;
  }
  function makeFx(fcv, root, hooks) {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const S = sprites(), fx = { trail:null, amb:null, W:0, H:0, d:1, cur:null, reveal:null, route:null, locked:false, leg:false, raf:0, last:0, vis:true, visT:0, alive:true };
    const g = fcv.getContext('2d');
    function size(W, H) {
      fx.W = W; fx.H = H; fx.d = Math.min(1.5, dprOf());
      fcv.width = Math.ceil(W * fx.d); fcv.height = Math.ceil(H * fx.d); fcv.style.width = W + 'px'; fcv.style.height = H + 'px';
    }
    const img = (c, x, y, w, h, a) => { if (a <= 0.01) return; g.globalAlpha = Math.min(1, a); g.drawImage(c, x, y, w, h); };
    function trainAt(path, idx) { // a point and angle on the rail at a fractional sample index
      const i = Math.max(0, Math.min(path.length - 2, Math.floor(idx))), f = idx - i, a = path[i], b = path[i + 1];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0]), idx >= 0 && idx <= path.length - 1];
    }
    function drawTrain(path, t) {
      const per = 26, ph = t % per, head = (ph / 16) * (path.length + 40) - 20;
      if (ph > 16.5) return;
      for (let k = 0; k < 6; k++) { // smoke puffs left behind the chimney
        const age = ((t * 1.4 + k / 6) % 1), q = trainAt(path, head - age * 9);
        if (!q[3]) continue;
        img(S.smoke, q[0] - 3 - age * 9 + 4, q[1] - 14 - age * 24 - (3 + age * 9), 6 + age * 18, 6 + age * 18, (1 - age) * 0.55);
      }
      g.globalAlpha = 1;
      for (let car = 3; car >= 0; car--) {
        const q = trainAt(path, head - car * 4.3); if (!q[3]) continue;
        g.save(); g.translate(q[0], q[1] - 4); g.rotate(q[2]);
        g.strokeStyle = 'rgba(40,22,10,.8)'; g.lineWidth = 1;
        if (car === 0) { g.fillStyle = 'rgba(160,30,24,.95)'; g.fillRect(-10, -6, 20, 8); g.strokeRect(-10, -6, 20, 8); g.fillStyle = 'rgba(40,22,10,.85)'; g.fillRect(4, -12, 4, 6); g.fillRect(-10, -10, 7, 4); }
        else { g.fillStyle = 'rgba(170,36,28,.92)'; g.fillRect(-11, -8, 21, 10); g.strokeRect(-11, -8, 21, 10); g.fillStyle = 'rgba(255,215,120,.95)'; for (let w = -8; w < 8; w += 5) g.fillRect(w, -6, 3, 3); }
        g.fillStyle = 'rgba(40,22,10,.85)'; g.beginPath(); g.arc(-6, 2.5, 2, 0, TAU); g.arc(6, 2.5, 2, 0, TAU); g.fill();
        g.restore();
      }
    }
    function flyer(kind, x, y, t, k) {
      const f = Math.sin(t * (kind === 'bats' ? 14 : 7) + k * 2), w = kind === 'bats' ? 6 : 7;
      g.globalAlpha = 0.7; g.strokeStyle = kind === 'bats' ? 'rgba(30,20,20,.9)' : 'rgba(58,32,16,.75)'; g.lineWidth = kind === 'bats' ? 1.6 : 1.2;
      g.beginPath(); g.moveTo(x - w, y - f * 4); g.quadraticCurveTo(x - w * 0.4, y - 2 - f * 2, x, y); g.quadraticCurveTo(x + w * 0.4, y - 2 - f * 2, x + w, y - f * 4); g.stroke();
    }
    function draw(t, now) {
      const A = fx.amb, W = fx.W, H = fx.H; if (!A || !W) return;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, fcv.width, fcv.height); g.setTransform(fx.d, 0, 0, fx.d, 0, 0);
      g.globalAlpha = 1;
      // water glints
      g.strokeStyle = 'rgb(255,255,246)'; g.lineWidth = 1.2;
      A.water.forEach((w, wi) => {
        const n = Math.min(7, 1 + (w[2] * w[3] / 260) | 0);
        for (let k = 0; k < n; k++) {
          const ph = t * 0.45 + k * 0.37 + wi * 0.13, cyc = Math.floor(ph), life = ph - cyc, ang = hh(cyc * 7.1 + k * 3.3 + wi * 11.7) * TAU, rad = Math.sqrt(hh(cyc * 3.7 + k * 5.1 + wi * 2.3));
          const px = w[0] + Math.cos(ang) * w[2] * rad, py = w[1] + Math.sin(ang) * w[3] * rad;
          if (px < 16 || px > W - 16 || py > H - 14) continue;
          g.globalAlpha = Math.sin(life * Math.PI) * 0.8; g.beginPath(); g.moveTo(px - 4, py); g.lineTo(px + 4, py); g.stroke();
        }
      });
      // flickering windows, torches and fires
      const nw = Math.min(48, A.win.length);
      for (let i = 0; i < nw; i++) { const q = A.win[i], f = 0.6 + 0.22 * Math.sin(t * 2.1 + i * 1.7) + (i % 3 ? 0 : 0.18 * Math.sin(t * 6.3 + i)); img(S.warm, q[0] - 7, q[1] - 7, 14, 14, 0.55 * f); }
      A.fire.forEach((q, i) => { const f = 0.7 + 0.3 * Math.sin(t * 9 + i * 2.3) * Math.sin(t * 3.1 + i); img(S.warm, q[0] - 15, q[1] - 15, 30, 30, 0.6 * f); });
      A.glow.forEach((q, i) => { const f = 0.6 + 0.4 * Math.sin(t * 1.7 + i * 1.3); img(S.glowOf(q[2]), q[0] - 22, q[1] - 22, 44, 44, 0.5 * f); });
      A.flies.forEach((q, i) => { for (let k = 0; k < 3; k++) img(S.green, q[0] + Math.sin(t * 0.9 + k * 2.1 + i) * 16 - 4, q[1] + Math.cos(t * 1.3 + k + i) * 9 - 4, 8, 8, 0.5 + 0.5 * Math.sin(t * 3 + k * 1.7 + i)); });
      // chimney smoke and battle smoke
      A.chim.forEach((q, i) => { for (let k = 0; k < 3; k++) { const age = (t * 0.32 + k / 3 + i * 0.21) % 1, rr = 3 + age * 8; img(S.smoke, q[0] + age * 9 - rr, q[1] - age * 28 - rr, rr * 2, rr * 2, (1 - age) * 0.4); } });
      A.smoke.forEach((q, i) => { for (let k = 0; k < 4; k++) { const age = (t * 0.22 + k / 4 + i * 0.17) % 1, rr = 8 + age * 26; img(S.smokeDark, q[0] + age * 22 - rr, q[1] - age * 70 - rr, rr * 2, rr * 2, (1 - age) * 0.5); } });
      if (A.rail) drawTrain(A.rail, t);
      // spell streaks over the battle
      if (A.spells) {
        const win = Math.floor(t / 1.7), lt = t - win * 1.7;
        if (lt < 0.5) {
          const x1 = 60 + hh(win * 1.3) * (W - 120), y1 = 120 + hh(win * 2.9) * (H - 180), x2 = x1 + (hh(win * 4.1) - 0.5) * 260, y2 = y1 + (hh(win * 5.3) - 0.5) * 120;
          const p = Math.min(1, lt / 0.25), col = hh(win * 7.7) < 0.5 ? '90,230,110' : '255,90,60';
          g.globalAlpha = lt < 0.25 ? 0.9 : (0.5 - lt) / 0.25 * 0.9; g.strokeStyle = `rgb(${col})`; g.lineWidth = 2;
          g.beginPath(); g.moveTo(x1, y1); g.lineTo(x1 + (x2 - x1) * p, y1 + (y2 - y1) * p); g.stroke();
          img(S.glowOf(col), x1 + (x2 - x1) * p - 12, y1 + (y2 - y1) * p - 12, 24, 24, 0.9);
        }
      }
      // birds or bats
      if (A.flyer) for (let k = 0; k < 4; k++) {
        const sp = 18 + k * 5, span = W + 160, x = ((t * sp + k * 377) % span) - 80, y = 70 + k * 26 + Math.sin(t * 0.7 + k) * 14;
        flyer(A.flyer, A.flyer === 'bats' ? W - x : x, y, t, k);
      }
      // drifting clouds / fog / smoke banks
      if (A.cloud === 'cloud') for (let k = 0; k < 3; k++) { // the shadow falls down-right of its cloud and drifts with it
        const span = W + 300, x = ((t * (7 + k * 3) + k * 431) % span) - 220, y = [70, H * 0.42, H * 0.7][k], cw = 170 - k * 20, chh = 84 - k * 10;
        img(S.cloudShade, x + 30, y + chh * 0.9, cw, chh * 0.8, 0.5); img(S.cloud, x, y, cw, chh, 0.62);
      }
      else if (A.cloud === 'fog') for (let k = 0; k < 4; k++) { const span = W + 360, x = ((t * (5 + k * 2) + k * 523) % span) - 300, y = H * (0.25 + k * 0.18); img(S.fog, x, y - 60, 300, 120, 0.4); }
      else if (A.cloud === 'smoke') for (let k = 0; k < 3; k++) { const span = W + 360, x = ((t * (8 + k * 3) + k * 389) % span) - 300, y = 40 + k * H * 0.25; img(S.smokeDark, x, y - 50, 300, 100, 0.22); }
      if (fx.locked) for (let k = 0; k < 5; k++) { const span = W + 400, x = ((t * (6 + k * 2) + k * 611) % span) - 340, y = H * (0.15 + k * 0.18); img(S.fog, x, y - 80, 360, 160, 0.55); }
      // footsteps walking along the trodden path, appearing ahead and fading behind
      if (fx.trail && fx.trail.length > 8 && !fx.locked) {
        const T = fx.trail, L = T.length, head = (t * 9) % (L + 24);
        g.fillStyle = 'rgb(54,32,14)';
        for (let k = 0; k < 8; k++) {
          const i = Math.floor(head) - k * 3; if (i < 1 || i >= L - 1) continue;
          const q = T[i], q2 = T[i + 1], ang = Math.atan2(q2[1] - q[1], q2[0] - q[0]), sd = (Math.floor(head / 3) - k) % 2 ? 1 : -1;
          g.globalAlpha = 0.55 * (1 - k / 8);
          g.save(); g.translate(q[0] - Math.sin(ang) * sd * 2.4, q[1] + Math.cos(ang) * sd * 2.4); g.rotate(ang); g.beginPath(); g.ellipse(0, 0, 2.6, 1.4, 0, 0, TAU); g.fill(); g.restore();
        }
      }
      // the wand light on the current node, with a ring of light spreading on the ground around it
      if (fx.cur) {
        const [x, y] = fx.cur, s = 1 + 0.14 * Math.sin(t * 3);
        for (let k = 0; k < 2; k++) { const ph = (t * 0.6 + k * 0.5) % 1; g.globalAlpha = (1 - ph) * 0.6; g.strokeStyle = 'rgb(255,236,160)'; g.lineWidth = 2; g.beginPath(); g.ellipse(x, y + 16, 22 + ph * 30, 7 + ph * 10, 0, 0, TAU); g.stroke(); }
        img(S.wand, x - 62 * s, y - 66 * s, 124 * s, 124 * s, 1); img(S.warm, x - 30, y - 34, 60, 60, 0.35 + 0.25 * Math.sin(t * 3));
        g.fillStyle = 'rgb(255,248,210)';
        for (let k = 0; k < 3; k++) { const a = t * 1.6 + k * TAU / 3, px = x + Math.cos(a) * 34, py = y - 6 + Math.sin(a) * 20, tw = 0.5 + 0.5 * Math.sin(t * 5 + k * 2); g.globalAlpha = 0.5 + 0.5 * tw; g.beginPath(); g.moveTo(px, py - 4); g.lineTo(px + 1.2, py - 1.2); g.lineTo(px + 4, py); g.lineTo(px + 1.2, py + 1.2); g.lineTo(px, py + 4); g.lineTo(px - 1.2, py + 1.2); g.lineTo(px - 4, py); g.lineTo(px - 1.2, py - 1.2); g.closePath(); g.fill(); }
      }
      g.globalAlpha = 1;
      // the route segment drawing itself after a win
      if (fx.route) {
        const R = fx.route, p = Math.min(1, (now - R.t0) / R.dur);
        strokeSeg(g, R.seg, true, fx.leg, p * p * (3 - 2 * p));
        const q = R.seg[Math.max(0, Math.round((R.seg.length - 1) * p * p * (3 - 2 * p)))];
        img(S.wand, q[0] - 14, q[1] - 14, 28, 28, 0.9);
        if (p >= 1) { fx.route = null; hooks.routeDone(R); }
      }
      // the Marauder's-Map reveal: the drawn map spreads out of the bare parchment like ink
      if (fx.reveal) {
        const R = fx.reveal, tt = (now - R.t0) / 1000;
        g.globalAlpha = 1; g.drawImage(R.blank, 0, 0, W, H);
        g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
        for (const b of R.blots) {
          const rr = (tt - b.d) * b.v; if (rr <= 0) continue;
          g.beginPath(); b.k.forEach((k, i) => { const a = i / b.k.length * TAU, px = b.x + Math.cos(a) * rr * k, py = b.y + Math.sin(a) * rr * k; i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.closePath(); g.fill();
        }
        g.globalCompositeOperation = 'source-over';
        if (tt < 2.3) {
          const a = tt < 1.5 ? 1 : 1 - (tt - 1.5) / 0.8, fs = Math.round(Math.min(30, W / 24));
          g.save(); g.font = `italic ${fs}px ${SCRIPT}`; g.textAlign = 'center';
          const txt = 'Esküszöm, hogy rosszban sántikálok.', tw = g.measureText(txt).width, x0 = W / 2 - tw / 2;
          g.beginPath(); g.rect(x0 - 4, 0, (tw + 8) * Math.min(1, tt / 1.1), H); g.clip();
          g.globalAlpha = Math.max(0, a); g.fillStyle = 'rgba(58,32,16,.9)'; g.fillText(txt, W / 2, H * 0.46);
          g.restore();
        }
        if (tt > 2.7) { fx.reveal = null; hooks.revealDone(); }
      }
      g.globalAlpha = 1;
    }
    function visible() { return !document.hidden && root.isConnected && root.offsetParent !== null; }
    function loop(now) {
      if (!fx.alive) return;
      fx.raf = requestAnimationFrame(loop);
      const busy = fx.reveal || fx.route;
      if (!busy && now - fx.last < 32) return;
      if (now - fx.visT > 500) { fx.visT = now; fx.vis = visible(); }
      if (!fx.vis) return;
      fx.last = now; draw(now / 1000, now);
    }
    return {
      reduced,
      set(o) { Object.assign(fx, o); if (reduced) { fx.reveal = null; fx.route = null; draw(0, performance.now()); } },
      size,
      get:k => fx[k],
      start() { if (!reduced && !fx.raf) fx.raf = requestAnimationFrame(loop); },
      skip() { if (fx.reveal) { fx.reveal = null; hooks.revealDone(); } if (fx.route) { const R = fx.route; fx.route = null; hooks.routeDone(R); } },
      destroy() { fx.alive = false; cancelAnimationFrame(fx.raf); },
    };
  }

  /* ================= the screen ================= */
  function mount(host, opts) {
    const C = CAMPAIGN, o = opts || {};
    const root = document.createElement('div');
    root.className = 'cp-root';
    root.innerHTML = `
      <header class="cp-head">
        <button type="button" class="cp-back" data-act="back" title="Vissza a főmenübe (Esc)">${IC('arrow_left', 18)}<span>Vissza</span></button>
        <div class="cp-title"><b>Hadjárat</b><small></small></div>
        <div class="cp-chips"><span class="cp-chip cp-chip-stars" title="Összegyűjtött csillagok"></span><span class="cp-chip cp-chip-hero" title="A Roxfort védelmezője a hadjárat során végig fejlődik"></span></div>
      </header>
      <nav class="cp-tabs" role="tablist"></nav>
      <div class="cp-body">
        <div class="cp-map"><div class="cp-stage"><canvas class="cp-cv"></canvas><canvas class="cp-fx"></canvas><div class="cp-nodes"></div><div class="cp-stamp"></div></div><div class="cp-tip" hidden></div></div>
        <aside class="cp-panel"></aside>
      </div>`;
    host.appendChild(root);
    const $ = s => root.querySelector(s);
    const mapEl = $('.cp-map'), stage = $('.cp-stage'), cv = $('.cp-cv'), fcv = $('.cp-fx'), nodesEl = $('.cp-nodes'), tip = $('.cp-tip'), panel = $('.cp-panel'), tabsEl = $('.cp-tabs');
    let tab = C.tab(), sel = C.sel(), loadout = null, sheet = false, alive = true, diff = C.lastDiff ? C.lastDiff() : 'normal';
    // the chosen difficulty if this level allows it, else Normál
    const diffFor = id => (C.diffUnlocked && C.diffUnlocked(id, diff) ? diff : 'normal');
    if (!C.chapterById(tab) || !C.chapterUnlocked(tab)) tab = 1;
    // a level counts as won with stars or with a Könnyű win (no stars, but it opened the next level)
    const wonL = id => C.stars(id) > 0 || !!(C.levelBadges && C.levelBadges(id).easy);
    // the default level of a chapter: the stored selection, else the first open level not won yet, else the last open
    function defaultSel(chId) {
      const ch = C.chapterById(chId); if (!ch || !ch.levels.length) return null;
      if (sel && C.LEVELS[sel] && String(C.LEVELS[sel].chapter) === String(chId) && C.levelUnlocked(sel)) return sel;
      const open = ch.levels.filter(id => C.levelUnlocked(id));
      return open.find(id => !wonL(id)) || open[open.length - 1] || ch.levels[0];
    }
    sel = defaultSel(tab);

    /* ----- header + tabs ----- */
    function renderHead() {
      const ch = C.chapterById(tab);
      $('.cp-title small').textContent = ch ? (ch.kind === 'legendary' ? 'Legendás lények: ' : ch.n + '. fejezet: ') + ch.name : '';
      $('.cp-chip-stars').innerHTML = `${IC('star', 18)}<b>${C.totalStars()}</b><i>/ ${C.maxStars()}</i>`;
      $('.cp-chip-hero').innerHTML = `${IC('wand', 18)}Hős: <b>${C.hero().lv}.</b> szint`;
    }
    function renderTabs() {
      const parts = [];
      let legHead = false;
      for (const ch of C.CHAPTERS) {
        if (ch.kind === 'legendary' && !legHead) { legHead = true; parts.push('<span class="cp-tabsep">Legendás lények</span>'); }
        const open = C.chapterUnlocked(ch.id), st = C.chapterStars(ch.id);
        const sub = !ch.ready ? 'Hamarosan' : open ? `${st.got} / ${st.max}` : 'Zárva';
        const label = ch.kind === 'legendary' ? ch.name : ch.n + '. ' + ch.name;
        parts.push(`<button type="button" role="tab" class="cp-tab${ch.kind === 'legendary' ? ' leg' : ''}${open ? '' : ' locked'}${!ch.ready ? ' soon' : ''}${String(ch.id) === String(tab) ? ' on' : ''}"
          data-act="tab" data-tab="${ch.id}" title="${esc(label + (open ? '' : ' — ' + sub))}" aria-selected="${String(ch.id) === String(tab)}">
          <span class="cp-crest">${IC(ch.crest, 30)}${open ? '' : `<i class="cp-tlock">${IC('lock', 14)}</i>`}</span>
          <span class="cp-tname">${esc(label)}</span><span class="cp-tsub">${open ? IC('star', 12) : ''}${sub}</span></button>`);
      }
      tabsEl.innerHTML = parts.join('');
      const on = tabsEl.querySelector('.cp-tab.on');
      if (on && on.scrollIntoView) { try { on.scrollIntoView({ block:'nearest', inline:'nearest' }); } catch (e) { /* old browsers */ } }
    }

    /* ----- map: baked canvas + ambient layer + nodes ----- */
    let geo = null; // { W, H, pts, segs, flat, ch }
    const fx = makeFx(fcv, root, {
      revealDone() { nodesEl.classList.remove('veil'); popNodes(null); fx.set({ cur:curPoint() }); },
      routeDone(R) { if (geo && geo.ch.id === R.ch) { drawCanvas(geo.ch, null); popNodes(R.node); fx.set({ cur:curPoint(), trail:geo.walked }); } },
    });
    function nodePoints(ch, W, H) {
      const n = ch.levels.length || ch.planned || 8, L = layout(ch, n);
      const padL = 70, padR = 70, padT = Math.min(132, Math.max(104, H * 0.2)), padB = 70;
      return L.map(q => [padL + q[0] * (W - padL - padR), padT + q[1] * (H - padT - padB)]);
    }
    // the first level of the chapter not yet won (= the frontier node), or the level count when all are won
    function frontier(ch) { const i = ch.levels.findIndex(id => !wonL(id)); return i < 0 ? ch.levels.length : i; }
    function curPoint() {
      if (!geo) return null;
      const ch = geo.ch, f = frontier(ch);
      return C.chapterUnlocked(ch.id) && f < ch.levels.length && C.levelUnlocked(ch.levels[f]) ? geo.pts[f] : null;
    }
    function drawCanvas(ch, pend) {
      const { W, H, pts, segs, flat } = geo, dpr = dprOf(), open = C.chapterUnlocked(ch.id);
      const B = bake(ch, W, H, dpr, pts, flat, open);
      cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px';
      const g = cv.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
      g.drawImage(B.c, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      // walked segments (up to the frontier node) solid with footprints, the rest a faint dashed track
      geo.walked = [];
      segs.forEach((seg, i) => {
        const walked = open && i !== pend && (i === 0 || (!!ch.levels[i - 1] && wonL(ch.levels[i - 1])));
        strokeSeg(g, seg, walked, ch.kind === 'legendary');
        if (walked) geo.walked.push(...seg);
      });
      return B;
    }
    function renderMap(dir) {
      const ch = C.chapterById(tab); if (!ch) return;
      const W = Math.max(320, Math.round(mapEl.clientWidth)), H = Math.max(300, Math.round(mapEl.clientHeight));
      const pts = nodePoints(ch, W, H), start = [26, pts[0][1] + 34], segs = routeSamples([start].concat(pts));
      const ghost = dir && geo && !fx.reduced ? snapshot() : null;
      const sameCh = geo && geo.ch.id === ch.id;
      geo = { W, H, pts, segs, flat:[].concat(...segs), ch };
      const open = C.chapterUnlocked(ch.id), n = ch.levels.length, f = frontier(ch);
      // first open: the Marauder's-Map reveal; a new frontier since the last visit: the path draws itself
      let reveal = null, route = sameCh ? fx.get('route') : null;
      if (sameCh && fx.get('reveal')) reveal = fx.get('reveal');
      if (open && n) {
        const rk = 'route:' + ch.id + ':' + f;
        if (!C.isSeen('map:' + ch.id)) {
          C.markSeen('map:' + ch.id); if (!C.isSeen(rk)) C.markSeen(rk);
          if (!fx.reduced) reveal = { t0:performance.now(), blank:null, blots:null };
        } else if (!C.isSeen(rk)) {
          C.markSeen(rk);
          if (!fx.reduced && f > 0 && f < n) route = { ch:ch.id, node:f, t0:performance.now() + 350, dur:1100 };
        }
      }
      fx.size(W, H);
      const B = drawCanvas(ch, route ? route.node : null);
      renderNodes(ch, route ? route.node : -1);
      if (reveal) {
        reveal.blank = blankOf(ch, W, H, dprOf());
        const r = rng(seedOf(ch) * 7 + 3), blot = (x, y, d) => ({ x, y, d, v:Math.max(W, H) * (0.36 + r() * 0.18), k:Array.from({ length:16 }, () => 0.78 + r() * 0.4) });
        reveal.blots = [blot(start[0], start[1], 0.55)].concat(pts.map((p, i) => blot(p[0], p[1], 0.75 + i * 0.1)));
        for (let i = 0; i < 6; i++) reveal.blots.push(blot(r() * W, r() * H, 0.9 + r() * 0.5));
        nodesEl.classList.add('veil');
      } else nodesEl.classList.remove('veil');
      if (route) route.seg = segs[route.node];
      fx.set({ amb:B.amb, trail:geo.walked, locked:!open, leg:ch.kind === 'legendary', reveal, route, cur:reveal || route ? null : curPoint() });
      fx.start();
      const stamp = $('.cp-stamp');
      stamp.className = 'cp-stamp' + (open ? '' : ' on');
      stamp.innerHTML = open ? '' : `<span>${!ch.ready ? 'Hamarosan' : 'Zárva'}</span>`;
      hideTip();
      if (ghost) slide(ghost, dir, W);
    }
    // smooth pan between chapters: the old map slides out as a snapshot while the new one slides in
    function snapshot() {
      const gh = document.createElement('div'); gh.className = 'cp-ghost';
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; c.style.width = cv.style.width; c.style.height = cv.style.height;
      const g = c.getContext('2d'); g.drawImage(cv, 0, 0); if (fcv.width) g.drawImage(fcv, 0, 0, c.width, c.height);
      gh.appendChild(c); gh.appendChild(nodesEl.cloneNode(true)); gh.appendChild($('.cp-stamp').cloneNode(true));
      mapEl.appendChild(gh); return gh;
    }
    function slide(gh, dir, W) {
      stage.style.transition = 'none'; stage.style.transform = `translateX(${dir * W}px)`; void stage.offsetWidth;
      const tr = 'transform .46s cubic-bezier(.3,.75,.25,1)';
      stage.style.transition = tr; gh.style.transition = tr;
      stage.style.transform = 'translateX(0)'; gh.style.transform = `translateX(${-dir * W}px)`;
      setTimeout(() => { gh.remove(); stage.style.transition = ''; stage.style.transform = ''; }, 520);
    }
    function popNodes(idx) {
      nodesEl.querySelectorAll('.cp-node').forEach((b, i) => {
        if (idx != null && i !== idx) return;
        b.classList.remove('hid', 'pop'); void b.offsetWidth;
        b.style.animationDelay = idx == null ? i * 70 + 'ms' : '0ms'; b.classList.add('pop');
      });
    }
    function renderNodes(ch, hideIdx) {
      const open = C.chapterUnlocked(ch.id), leg = ch.kind === 'legendary';
      const ids = ch.levels.length ? ch.levels : Array.from({ length:ch.planned || 8 }, () => null);
      nodesEl.innerHTML = ids.map((id, i) => {
        const p = geo.pts[i], lv = id && C.LEVELS[id];
        const boss = lv ? !!lv.boss : i === ids.length - 1;
        const un = !!id && C.levelUnlocked(id), st = id ? C.stars(id) : 0;
        const cls = ['cp-node', boss ? 'boss' : '', leg ? 'leg' : '', un ? 'open' : 'locked', st ? 'won' : '', un && !wonL(id) ? 'cur' : '', id && id === sel ? 'sel' : '', i === hideIdx ? 'hid' : ''].join(' ');
        let med;
        if (!un) med = IC('lock', boss ? 26 : 20);
        else if (boss) med = IC(BOSS_ICON[(lv && lv.boss) || ch.boss] || 'boss_skull', 40);
        else if (leg && lv && lv.creature) med = `${IC(lv.creature.icon, 28)}<em>${i + 1}</em>`;
        else med = `<b>${i + 1}</b>`;
        const bd = id && C.levelBadges ? C.levelBadges(id) : {};
        const stars = id && open && un ? `<span class="cp-st">${[0, 1, 2].map(k => IC(k < st ? 'star' : 'star_off', 15)).join('')}${bd.laurel ? `<i class="cp-bdg" title="Babérkoszorú (Nehéz)">${IC('laurel', 17)}</i>` : ''}${bd.seal ? `<i class="cp-bdg" title="Sötét Jegy pecsét (Legendás)">${IC('dark_seal', 17)}</i>` : ''}</span>` : '';
        const label = lv ? `<span class="cp-lbl">${esc(lv.name)}</span>` : '';
        return `<button type="button" class="${cls}" data-act="node" data-id="${id || ''}" style="left:${Math.round(p[0])}px;top:${Math.round(p[1])}px"
          ${id ? '' : 'disabled'} aria-label="${esc(lv ? lv.idx + '. pálya: ' + lv.name : 'Hamarosan')}"><span class="cp-med">${med}</span>${stars}${label}</button>`;
      }).join('');
    }
    /* ----- hover preview (mouse only) ----- */
    function showTip(b) {
      const id = b.dataset.id, lv = C.LEVELS[id]; if (!lv || !geo) return;
      const i = geo.ch.levels.indexOf(id), p = geo.pts[i]; if (!p) return;
      const un = C.levelUnlocked(id), st = C.stars(id), bd = C.levelBadges ? C.levelBadges(id) : {}, gim = C.gimmickInfo ? C.gimmickInfo(id) : null;
      const bossName = lv.boss ? (BOSS_NAME[lv.boss] || (C.enemyInfo(lv.boss) || {}).name || (lv.creature && lv.creature.name)) : '';
      tip.innerHTML = `<i>${lv.idx}. pálya · ${C.waveCount(id, 'normal')} hullám</i><b>${esc(lv.name)}</b>
        <span class="cp-tst">${[0, 1, 2].map(k => IC(k < st ? 'star' : 'star_off', 14)).join('')}${IC('laurel', 15, bd.laurel ? '' : 'off')}${IC('dark_seal', 15, bd.seal ? '' : 'off')}</span>
        ${gim ? `<span class="cp-tgim">${IC(gim.icon, 18)}${esc(gim.label)}</span>` : ''}
        ${bossName ? `<span class="cp-tboss">${IC(BOSS_ICON[lv.boss] || 'boss_skull', 16)}Főellenség: ${esc(bossName)}</span>` : ''}
        ${un ? '' : `<span class="cp-tlockd">${IC('lock', 12)}Zárva</span>`}`;
      tip.hidden = false; tip.classList.remove('below');
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let top = p[1] - 40 - th;
      if (top < 4) { top = p[1] + 34 + (b.querySelector('.cp-st') ? 18 : 0); tip.classList.add('below'); }
      tip.style.left = Math.round(Math.max(4 + tw / 2, Math.min(geo.W - 4 - tw / 2, p[0]))) + 'px';
      tip.style.top = Math.round(top) + 'px';
    }
    function hideTip() { tip.hidden = true; }
    nodesEl.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const b = e.target.closest('.cp-node'); if (b && b.dataset.id) showTip(b); });
    nodesEl.addEventListener('pointerout', e => { const b = e.target.closest('.cp-node'); if (b && !(e.relatedTarget && b.contains(e.relatedTarget))) hideTip(); });
    /* ----- swipe between chapters (touch) and skipping the animations ----- */
    let sw = null;
    mapEl.addEventListener('pointerdown', e => { fx.skip(); if (e.pointerType === 'touch') sw = { x:e.clientX, y:e.clientY, t:performance.now() }; });
    mapEl.addEventListener('pointerup', e => {
      if (!sw) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y, dt = performance.now() - sw.t; sw = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 800) stepTab(dx < 0 ? 1 : -1);
    });
    mapEl.addEventListener('pointercancel', () => { sw = null; });
    function stepTab(d) {
      const i = C.CHAPTERS.findIndex(c => String(c.id) === String(tab)), nx = C.CHAPTERS[i + d];
      if (nx) selectTab(nx.id);
    }

    /* ----- panel ----- */
    const newCard = (icon, kick, name, desc, cls) => `<div class="cp-card${cls ? ' ' + cls : ''}">${icon.indexOf('<') === 0 ? icon : IC(icon, 40)}<div><i>${esc(kick)}</i><b>${esc(name)}</b>${desc ? `<span>${esc(desc)}</span>` : ''}</div></div>`;
    // v2.0 hero wands: icons from js/art-allies2.js (ART3), a drawn wand icon without it
    const wandImg = (id, size) => { try { if (typeof ART3 !== 'undefined' && ART3.wandIconURL) return `<img class="cp-wimg" src="${ART3.wandIconURL(id, 64)}" width="${size}" height="${size}" alt="">`; } catch (e) { /* fall back */ } return IC('wand', size); };
    function wandPicker() {
      const ids = C.wands ? C.wands() : [];
      if (!ids.length) return '';
      const cur = C.wand(), list = [null].concat(ids);
      const btn = id => {
        const w = id ? C.wandInfo(id) : null, on = (id || null) === cur, nw = id && !C.isSeen('wand:' + id);
        const name = w ? w.name : 'Saját pálca', tip = w ? `${w.name} (${w.core}): ${w.stats}. ${w.passive}` : 'Az első pálcád: nincs külön bónusza.';
        return `<button type="button" class="cp-wand${on ? ' on' : ''}${w && w.legendary ? ' leg' : ''}" data-act="wand" data-w="${id || ''}" title="${esc(tip)}" aria-pressed="${on}">
          ${id ? wandImg(id, 34) : IC('wand', 34)}<span>${esc(name)}</span>${nw ? '<i class="cp-newb">új</i>' : ''}</button>`;
      };
      const w = cur ? C.wandInfo(cur) : null;
      return `<div class="cp-wands"><div class="cp-lohead">A védelmező pálcája<small>${w ? `<b>${esc(w.name)}</b> (${esc(w.core)}): ${esc(w.stats)}. ${esc(w.passive)}` : 'Válassz pálcát: mindegyik más erősséget és egy különleges képességet ad.'}</small></div>
        <div class="cp-wlist" role="radiogroup" aria-label="A védelmező pálcája">${list.map(btn).join('')}</div></div>`;
    }
    function ensureLoadout(lv) {
      const all = C.unlockedAllies(), slots = C.loadoutSlots();
      if (!loadout) loadout = C.lastLoadout();
      loadout = loadout.filter(k => all.includes(k));
      // fill empty slots with the allies in unlock order, and bring in the ally this level introduces
      for (const k of all) { if (loadout.length >= slots) break; if (!loadout.includes(k)) loadout.push(k); }
      for (const k of (lv && lv.unlocks && lv.unlocks.allies) || []) if (all.includes(k) && !loadout.includes(k)) { if (loadout.length >= slots) loadout.pop(); loadout.push(k); }
      loadout = loadout.slice(0, slots);
    }
    function chapterPanel(ch) {
      const prevName = ch.kind === 'legendary' ? (C.chapterById(ch.unlockAfter) || {}) : (C.chapterById(ch.n - 1) || {});
      const why = !ch.ready ? 'Ez a fejezet még készül.' :
        `Nyisd meg: győzd le ${esc(BOSS_NAME[prevName.boss] || 'a főellenséget')} a(z) ${prevName.n}. fejezetben (${esc(prevName.name || '')}).`;
      return `<div class="cp-pan cp-chpan${ch.kind === 'legendary' ? ' leg' : ''}">
        <div class="cp-kick">${ch.kind === 'legendary' ? 'Legendás lények' : ch.n + '. fejezet'}</div>
        <div class="cp-bigcrest">${IC(ch.crest, 84)}</div>
        <h2>${esc(ch.name)}</h2>
        <p class="cp-story">${esc(ch.desc)}</p>
        ${ch.creatures ? `<p class="cp-creat">${IC('star4', 16)} Lények: ${esc(ch.creatures)}</p>` : ''}
        ${ch.boss && BOSS_NAME[ch.boss] ? `<p class="cp-creat">${IC(BOSS_ICON[ch.boss] || 'boss_skull', 18)} Főellenség: ${esc(BOSS_NAME[ch.boss])}</p>` : ''}
        <div class="cp-soon">${IC('lock', 20)} <span>${!ch.ready ? '<b>Hamarosan</b> — ' : ''}${why}</span></div>
      </div>`;
    }
    function renderPanel() {
      const ch = C.chapterById(tab);
      if (!ch) { panel.innerHTML = ''; return; }
      if (!C.chapterUnlocked(ch.id) || !sel || !C.LEVELS[sel]) { panel.innerHTML = chapterPanel(ch); return; }
      const lv = C.LEVELS[sel], un = C.levelUnlocked(sel), st = C.stars(sel), rec = C.record(sel);
      ensureLoadout(lv);
      const slots = C.loadoutSlots(), all = C.unlockedAllies();
      const kick = (ch.kind === 'legendary' ? 'Legendás lények' : ch.n + '. fejezet') + ' · ' + lv.idx + '. pálya';
      const dk = diffFor(sel), D = C.DIFFS[dk], bd = C.levelBadges(sel), sh = D.shield;
      const gim = C.gimmickInfo ? C.gimmickInfo(sel) : null;
      const diffBtns = C.DIFF_KEYS.map(k => { const ok = C.diffUnlocked(sel, k), why = C.diffLockText(sel, k);
        return `<button type="button" class="cp-diff d-${k}${k === dk ? ' on' : ''}${ok ? '' : ' locked'}" data-act="diff" data-d="${k}" ${ok ? '' : 'disabled'} title="${esc(ok ? C.DIFFS[k].name : why)}">${ok ? '' : IC('lock', 12)}${esc(C.DIFFS[k].name)}</button>`; }).join('');
      const bosses = C.bossesFor(sel, dk), bossNames = bosses.mid.concat(bosses.withBoss).map(b => b.name || C.enemyInfo(b.k).name);
      const lockWhy = C.DIFF_KEYS.filter(k => !C.diffUnlocked(sel, k)).map(k => C.DIFFS[k].name + ': ' + C.diffLockText(sel, k)).join(' ');
      const cards = [];
      for (const k of lv.unlocks.allies || []) { const a = C.allyInfo(k); cards.push(newCard(a.icon, 'Új szövetséges', a.name, a.desc, 'ally')); }
      for (const k of lv.unlocks.spells || []) { const s = C.spellInfo(k); cards.push(newCard(s.icon, 'Új varázslat', s.name, s.desc, 'spell')); }
      if (lv.unlocks.wand && C.wandInfo && C.wandInfo(lv.unlocks.wand)) { const w = C.wandInfo(lv.unlocks.wand); cards.push(newCard(wandImg(w.key, 40), w.legendary ? 'Legendás pálca' : 'Új pálca', w.name, `${w.core} · ${w.stats}. ${w.passive}`, 'wand')); }
      if (lv.unlocks.base) cards.push(newCard('castle', 'Megnyílt', 'A bázis', 'A főmenüből fejlesztheted a kastély és Roxmorts helyszíneit a csatákban szerzett varázspálca-magokkal.', 'base'));
      for (const k of lv.intro || []) { const e = C.enemyInfo(k); cards.push(newCard(e.icon, lv.boss === k ? 'Főellenség' : 'Új ellenfél', e.name, e.desc, 'enemy')); }
      if (lv.creature && lv.boss) cards.push(newCard(lv.creature.icon, 'Főellenség', lv.creature.name, '', 'enemy'));
      const prev = !un && lv.idx > 1 ? C.LEVELS[ch.levels[lv.idx - 2]] : null;
      const allyChips = all.map(k => {
        const a = C.allyInfo(k), on = loadout.includes(k), nw = !C.isSeen('ally:' + k);
        return `<button type="button" class="cp-ally${on ? ' on' : ''}" data-act="ally" data-k="${k}" title="${esc(a.name + (a.desc ? ' — ' + a.desc : ''))}" aria-pressed="${on}">
          ${IC(a.icon, 34)}<span>${esc(a.name)}</span>${nw ? '<i class="cp-newb">új</i>' : ''}</button>`;
      }).join('');
      panel.innerHTML = `<div class="cp-pan${ch.kind === 'legendary' ? ' leg' : ''}${lv.boss ? ' boss' : ''}">
        <div class="cp-kick">${esc(kick)}${lv.boss ? ` <em>${IC('boss_skull', 14)} Főellenség</em>` : ''}</div>
        <h2>${esc(lv.name)}</h2>
        <div class="cp-best">${[0, 1, 2].map(k => IC(k < st ? 'star' : 'star_off', 26)).join('')}<i class="cp-bdg big${bd.laurel ? '' : ' off'}" title="Babérkoszorú: nyerd meg Nehéz fokozaton (+1 csillag)">${IC('laurel', 26)}</i><i class="cp-bdg big${bd.seal ? '' : ' off'}" title="Sötét Jegy pecsét: nyerd meg Legendás fokozaton (+2 csillag)">${IC('dark_seal', 26)}</i><span>${st ? `Legjobb: ${st} / 3` : un ? 'Még nem teljesítetted' : 'Zárva'}${rec.tries ? ` · ${rec.wins || 0} győzelem / ${rec.tries} próba` : ''}</span></div>
        <p class="cp-story">${esc(lv.story)}</p>
        ${gim ? `<p class="cp-gim">${IC(gim.icon, 18)}<span><b>${esc(gim.label)}.</b> ${esc(gim.desc)}</span></p>` : ''}
        ${un ? `<div class="cp-diffs" role="radiogroup" aria-label="Nehézségi fokozat">${diffBtns}</div>
        <p class="cp-ddesc d-${dk}">${esc(D.desc)}${bossNames.length ? ` <b>Főellenség: ${esc(bossNames.join(', '))}.</b>` : ''}</p>
        ${lockWhy ? `<p class="cp-dlock">${IC('lock', 12)} ${esc(lockWhy)}</p>` : ''}` : ''}
        <div class="cp-facts"><span>${IC('skull', 16)} ${C.waveCount(sel, dk)} hullám</span><span>${IC('spark', 16)} ${Math.round(lv.startGold * D.goldMul)} varázserő</span><span>${IC('shield', 16)} ${sh} pajzs</span></div>
        <p class="cp-rule">${D.stars ? `${IC('star', 13)}${IC('star', 13)}${IC('star', 13)} legalább ${Math.ceil(sh * 0.9)} pajzs · ${IC('star', 13)}${IC('star', 13)} legalább ${Math.ceil(sh * 0.3)} · ${IC('star', 13)} győzelem` : 'Könnyű fokozaton nem jár csillag, de továbbjutsz.'}</p>
        ${cards.length ? `<div class="cp-cards">${cards.join('')}</div>` : ''}
        ${un ? `<div class="cp-lo"><div class="cp-lohead">Csapat <b class="cp-locount">${loadout.length} / ${slots}</b><small>Csak a kiválasztott szövetségeseket építheted ezen a pályán.</small></div>
          <div class="cp-allies">${allyChips || '<i>Még nincs szövetségesed.</i>'}</div></div>${wandPicker()}` :
          `<div class="cp-soon">${IC('lock', 20)} <span>Előbb nyerd meg: <b>${esc(prev ? prev.name : 'az előző pályát')}</b></span></div>`}
        <div class="cp-go"><button type="button" class="cp-start" data-act="start" ${un && loadout.length ? '' : 'disabled'}>${IC('play', 20)}<span>Indulás</span></button></div>
      </div>`;
    }
    function updateLoadoutUi() {
      const slots = C.loadoutSlots();
      panel.querySelectorAll('.cp-ally').forEach(b => { const on = loadout.includes(b.dataset.k); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      const cnt = panel.querySelector('.cp-locount'); if (cnt) cnt.textContent = loadout.length + ' / ' + slots;
      const s = panel.querySelector('.cp-start'); if (s) s.disabled = !loadout.length;
    }

    /* ----- actions ----- */
    function selectLevel(id) {
      if (!id || !C.LEVELS[id]) return;
      sel = id; C.setSel(id, tab);
      nodesEl.querySelectorAll('.cp-node').forEach(n => n.classList.toggle('sel', n.dataset.id === id));
      renderPanel();
      if (root.classList.contains('narrow')) { sheet = true; root.classList.add('sheet'); }
      panel.scrollTop = 0;
    }
    function selectTab(t) {
      const ch = C.chapterById(t); if (!ch) return;
      if (String(ch.id) === String(tab)) return;
      const ia = C.CHAPTERS.findIndex(c => String(c.id) === String(tab)), ib = C.CHAPTERS.indexOf(ch);
      tab = ch.id; sel = defaultSel(tab);
      if (C.chapterUnlocked(tab)) C.setSel(sel, tab);
      renderHead(); renderTabs(); renderMap(ib > ia ? 1 : -1); renderPanel();
    }
    function start() {
      if (!sel || !C.levelUnlocked(sel) || !loadout || !loadout.length) return;
      const lo = loadout.slice();
      C.setLoadout(lo); C.setSel(sel, tab);
      for (const k of lo) C.markSeen('ally:' + k);
      if (C.wands) for (const w of C.wands()) C.markSeen('wand:' + w); // the picker has been seen
      try { if (typeof AUDIO !== 'undefined' && AUDIO.sfx) AUDIO.sfx('click'); } catch (e) { /* ignore */ }
      const dk = diffFor(sel); diff = dk; if (C.setDiff) C.setDiff(dk);
      if (o.onStart) o.onStart(sel, 'normal', lo, dk);
    }
    function back() { if (o.onBack) o.onBack(); }
    function onClick(ev) {
      const b = ev.target.closest('[data-act]'); if (!b || !root.contains(b)) return;
      const act = b.dataset.act;
      if (act === 'back') back();
      else if (act === 'tab') selectTab(b.dataset.tab);
      else if (act === 'node') selectLevel(b.dataset.id);
      else if (act === 'start') start();
      else if (act === 'close') { sheet = false; root.classList.remove('sheet'); }
      else if (act === 'diff') { if (C.diffUnlocked(sel, b.dataset.d)) { diff = b.dataset.d; C.setDiff(diff); const top = panel.scrollTop; renderPanel(); panel.scrollTop = top; } }
      else if (act === 'ally') {
        const k = b.dataset.k, i = loadout.indexOf(k);
        if (i >= 0) loadout.splice(i, 1);
        else if (loadout.length < C.loadoutSlots()) loadout.push(k);
        else { const cnt = panel.querySelector('.cp-locount'); if (cnt) { cnt.classList.remove('full'); void cnt.offsetWidth; cnt.classList.add('full'); } return; }
        updateLoadoutUi();
      } else if (act === 'wand') { // v2.0 hero wand
        C.setWand(b.dataset.w || null); if (b.dataset.w) C.markSeen('wand:' + b.dataset.w);
        try { if (typeof AUDIO !== 'undefined' && AUDIO.sfx) AUDIO.sfx('select'); } catch (e) { /* ignore */ }
        const top = panel.scrollTop; renderPanel(); panel.scrollTop = top;
      }
    }
    function onKey(ev) {
      if (!alive || !root.isConnected || root.offsetParent === null) return;
      const k = ev.key;
      if (k === 'Escape') { if (sheet) { sheet = false; root.classList.remove('sheet'); } else back(); }
      else if (k === 'Enter' && !(ev.target && /^(BUTTON|INPUT|TEXTAREA)$/.test(ev.target.nodeName))) start();
      else if (k === 'ArrowRight' || k === 'ArrowLeft') {
        const ch = C.chapterById(tab); if (!ch || !sel) return;
        const i = ch.levels.indexOf(sel) + (k === 'ArrowRight' ? 1 : -1);
        if (i >= 0 && i < ch.levels.length) selectLevel(ch.levels[i]);
      } else if (k === 'PageDown' || k === 'PageUp') stepTab(k === 'PageDown' ? 1 : -1);
      else return;
      ev.preventDefault(); ev.stopImmediatePropagation();
    }
    root.addEventListener('click', onClick);
    addEventListener('keydown', onKey, true);

    /* ----- sizing ----- */
    let rzT = 0, lastW = 0, lastH = 0;
    function layoutNow() {
      if (!alive) return;
      const w = root.clientWidth, h = mapEl.clientHeight;
      root.classList.toggle('narrow', w > 0 && w < 760);
      if (!root.classList.contains('narrow')) { sheet = false; root.classList.remove('sheet'); }
      if (Math.abs(mapEl.clientWidth - lastW) < 2 && Math.abs(h - lastH) < 2 && geo) return;
      lastW = mapEl.clientWidth; lastH = h;
      renderMap();
    }
    const onResize = () => { clearTimeout(rzT); rzT = setTimeout(layoutNow, 60); };
    const onZoom = () => { lastW = 0; onResize(); };
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(onResize); ro.observe(root); ro.observe(mapEl); }
    addEventListener('resize', onResize);
    addEventListener('uizoom', onZoom);

    function refresh() {
      if (C.reload) C.reload();
      const s = C.sel(); // a result() moves the selection to the next level
      if (s && C.LEVELS[s] && C.levelUnlocked(s)) { sel = s; tab = C.LEVELS[s].chapter; }
      sel = defaultSel(tab); renderHead(); renderTabs(); lastW = 0; layoutNow(); renderPanel(); }
    renderHead(); renderTabs(); renderPanel();
    layoutNow();
    // the sheet close handle (narrow screens)
    root.insertAdjacentHTML('beforeend', '<button type="button" class="cp-sheetx" data-act="close" title="Bezárás">' + IC('close', 18) + '</button>');

    return {
      refresh,
      select:id => { if (C.LEVELS[id]) { C.setSel(id, C.LEVELS[id].chapter); tab = C.LEVELS[id].chapter; sel = id; refresh(); } },
      destroy() {
        alive = false; clearTimeout(rzT); fx.destroy();
        if (ro) ro.disconnect();
        removeEventListener('resize', onResize); removeEventListener('uizoom', onZoom); removeEventListener('keydown', onKey, true);
        root.removeEventListener('click', onClick);
        root.remove();
      },
    };
  }
  return { mount };
})();
