'use strict';
/*
 * ART2 — three extra map themes and seven extra enemy figures for "Roxfort védelmében" v2.0 (package B).
 * Procedural Canvas 2D only, no storage, no per-frame allocation in the hot paths (sprites and the goal buildings are
 * cached canvases). Self-contained: it needs nothing from js/art.js, so it can be loaded before it.
 *
 * Themes (map.theme) and their sub-looks (map.sub):
 *   'ministry'  Mágiaügyi Minisztérium   sub 'atrium' (default: dark peacock-blue tiles, gold fireplaces, the golden
 *               fountain), 'office' (lifts, desks, paper memos), 'mysteries' (black glass floor, blue-lit corridors,
 *               prophecy shelves, the veiled arch), 'timeroom' (brass, clocks, the glittering bell jar)
 *   'manor'     Malfoy-kúria             sub 'garden' (default: frosted lawn, hedge-lined gravel drive, white peacocks,
 *               frozen ornamental ponds = map.water), 'hall' (parquet, green runner, portraits, chandeliers),
 *               'cellar' (damp flagstones, cells, chains)
 *   'dragon'    sárkányfészkek           sub 'crags' (default: scorched basalt, pines, crags, lava pools = map.water,
 *               lava rifts = map.chasm), 'nest' (nests with eggs), 'arena' (chained stakes, braziers), 'mine' (rails
 *               along the road, mine carts)
 * Goal buildings (map.goal): 'ministry' (the Atrium's golden gates), 'manor' (the manor's portico), 'dragon' (the
 * dragon keepers' stockade). The hero stands at (CW - 50, pe.y - 28) like on the castle: every goal has a ledge there.
 *
 * Map fields read (all optional): theme, sub, goal, grass[0] (ground base colour), road, decor (list of the kinds
 * below), decorRate, decorEdge, water (pools: polished pool / frozen pond / lava), chasm (lava rift / black void),
 * name (seeds the layout).
 *   decor kinds: ministry: fireplace, lift, gstatue, desk, shelf, clock, belljar, mpillar, arch, memos
 *                manor:    hedge, topiary, peacock, urn, mstatue, lantern, portrait, armchair, candelabra, cell, chains, barrel
 *                dragon:   crag, pine, boulder, nest, bones, tent, brazier, stake, cart
 *
 * ---------------------------------------------------------------------------------------------------------------
 * HOOK POINTS FOR js/art.js (each one line, all guarded; without them nothing changes, and js/campaign.js keeps
 * using the fallback themes / stand-in enemies of its data):
 *  1. right after `const THEME = { ... };`
 *       if (typeof ART2 !== 'undefined') Object.assign(THEME, ART2.THEME);
 *  2. first statement of buildBackground(B):
 *       if (typeof ART2 !== 'undefined' && ART2.hasTheme(B.map.theme)) { treeCache.clear();
 *         const c = ART2.buildBackground(B, { posAtPath }); initBattle(B); ART2.afterInit(B); return c; }
 *     ART2.buildBackground resets and fills exactly the fields buildBackground does (blocked, torches, decor, lamps,
 *     candles, fires, chimneys, houseGlow, puddles, glowSpots, channels, crossings, fountainFx, willowGeo, railY,
 *     torchGreen, water). Decor is { kind:'sprite', x, y, spr:{ c, ox, oy } } or { kind:'pine', x, y, s, seed, ph }.
 *     Lights only use the existing lists (B.lamps, B.fires, B.glowSpots), so the night layer needs no hook.
 *     ART2.afterInit(B) switches off clouds / bats / owls / fish where they make no sense (indoors, lava, ice).
 *  3. ambient(B, dt), right after `const th = B.map.theme;`
 *       if (typeof ART2 !== 'undefined' && ART2.hasTheme(th)) ART2.ambient(B, adt, p => addP(B, p));
 *  4. first statement of drawCastle(g, B, time):
 *       if (typeof ART2 !== 'undefined' && ART2.hasGoal(B.map.goal)) { ART2.drawGoal(g, B, time); drawHero(g, B, time); drawDome(g, B, time); return; }
 *     (the goal reads B.path, B.castleFlash, B.castleHpFrac; the default GOAL_DOME.castle size fits all three)
 *  5. drawFigure(g, e, ph, time), the `default:` branch:
 *       default: if (typeof ART2 !== 'undefined' && ART2.hasEnemy(e.k)) ART2.drawFigure(g, e, ph, time, glow); else genericFoe(g, e, ph);
 *     Same contract as the built-in figures: logical units, feet at (0, 0), facing +x, FS and the facing already
 *     applied by the caller. Passing art.js's glow() lets the atlas record the glows instead of baking them.
 *     Figure state read: e.walk (ph), e.seed, e.castT (Lucius casting, dragon fire), e.breathT (dragon fire, alias),
 *     e.stun (Bolyhoska asleep: eyes shut, heads droop), e.hp / e.maxHp (Aragog limps below half), e.dying.
 *  6. after the FLASH_R / FIG_H declarations (FIG_BOX is declared earlier, so this line works for all three):
 *       if (typeof ART2 !== 'undefined') { Object.assign(FIG_BOX, ART2.FIG_BOX); Object.assign(FIG_H, ART2.FIG_H); Object.assign(FLASH_R, ART2.FLASH_R); }
 *     and in enemyIcon(): const wide = Object.assign({ bazilliszkusz:..., durrfarku:... }, ART2 && ART2.ICON_WIDE)[k];
 *  7. the object returned by ART:   themes2: true      (ART2.ready() — js/campaign.js then uses the real themes)
 * index.html:
 *  - <script src="js/art-themes2.js"></script> BEFORE js/art.js (hooks 1 and 6 run while art.js loads)
 *  - sideScenery(): inside `for (const right of [false, true])`, after the clip, instead of the ground fill and the
 *    decor loop:  if (typeof ART2 !== 'undefined' && ART2.hasTheme(m.theme)) ART2.sideStrip(g, B, x0, OX, H, right); else { ...existing... }
 *    (the mirrored map edge stays as it is; INDOOR_THEMES already lists 'ministry' and 'manor')
 *  - the ENEMIES entries for lucius, mennydorgo, sarkanyfioka, aragog, mosag, squid, bolyhoska (see the report /
 *    ART2.ENEMIES_PROPOSAL below; their keys are what js/campaign.js asks for).
 * ---------------------------------------------------------------------------------------------------------------
 * API: THEME, hasTheme(t), hasGoal(g), hasEnemy(k), ready(), buildBackground(B, api), afterInit(B), ambient(B, dt, add),
 *      drawGoal(g, B, time), sideStrip(g, B, x0, w, h, right), drawFigure(g, e, ph, time, glow), FIG_BOX, FIG_H,
 *      FLASH_R, ICON_WIDE, ENEMIES_PROPOSAL, SUBS (theme -> sub list), ENEMY_KEYS.
 */
const ART2 = (() => {
  const TAU = Math.PI * 2, CW = 960, CH = 600, TILE = 40, FS = 1.3;

  /* ================= small helpers ================= */
  const rng = seed => { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
  const hashStr = str => { let h = 2166136261; for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  function rgbOf(c) {
    if (c[0] === '#') { const n = c.length === 4 ? c.slice(1).split('').map(x => x + x).join('') : c.slice(1, 7); return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)]; }
    const m = c.match(/[\d.]+/g) || [0, 0, 0]; return [+m[0], +m[1], +m[2]];
  }
  const toHex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  function shade(c, amt) { const a = rgbOf(c); return toHex(a.map(v => amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)); }
  function mix(a, b, t) { const x = rgbOf(a), y = rgbOf(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); }
  const rgba = (c, a) => { const x = rgbOf(c); return `rgba(${x[0]},${x[1]},${x[2]},${a})`; };
  function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, TAU); g.fill(); }
  function ellipse(g, x, y, rx, ry, rot) { g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU); g.fill(); }
  function line(g, x1, y1, x2, y2) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  function poly(g, pts) { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); }
  function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function shadow(g, x, y, rx, ry) { g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, x, y, rx, ry); }
  function newCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  const glowCache = new Map();
  function glowSprite(color) {
    let c = glowCache.get(color); if (c) return c;
    c = newCanvas(64, 64); const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    glowCache.set(color, c); return c;
  }
  function glowDirect(g, x, y, r, color, alpha) {
    if (r <= 0) return; const a = alpha == null ? 1 : Math.max(0, Math.min(1, alpha)); if (a <= 0) return;
    const a0 = g.globalAlpha; g.globalAlpha = a0 * a; g.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2); g.globalAlpha = a0;
  }
  const blobCache = {};
  function blob(color) {
    if (blobCache[color]) return blobCache[color];
    const c = newCanvas(128, 128), g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, color); gr.addColorStop(0.6, rgba(color, 0.5)); gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return (blobCache[color] = c);
  }
  // A cached sprite: fn draws around (0, 0) = the sprite's anchor (feet / base centre).
  function makeSprite(w, h, ox, oy, fn) { const c = newCanvas(w, h), g = c.getContext('2d'); g.translate(ox, oy); fn(g); return { c, ox, oy }; }
  const sprCache = new Map();
  function spr(key, w, h, ox, oy, fn) { let s = sprCache.get(key); if (!s) { s = makeSprite(w, h, ox, oy, fn); sprCache.set(key, s); } return s; }
  function posAtPath(path, d) {
    d = Math.max(0, Math.min(d, path.len));
    for (const s of path.segs) if (d <= s.s + s.l) { const t = (d - s.s) / s.l; return { x:s.a.x + (s.b.x - s.a.x) * t, y:s.a.y + (s.b.y - s.a.y) * t }; }
    return path.pts[path.pts.length - 1];
  }

  /* ================= theme table (merged into art.js THEME by hook 1) ================= */
  const THEME = {
    ministry:{ ground:'ministry', road:'gilt', light:'none', indoor:true, sub:'atrium' },
    manor:{ ground:'manor', road:'gravel2', light:'lamp2', sub:'garden' },
    dragon:{ ground:'dragon', road:'ash', light:'fire', sub:'crags' },
  };
  const SUBS = { ministry:['atrium', 'office', 'mysteries', 'timeroom'], manor:['garden', 'hall', 'cellar'], dragon:['crags', 'nest', 'arena', 'mine'] };
  const GOALS = new Set(['ministry', 'manor', 'dragon']);
  const subOf = m => (SUBS[m.theme] && SUBS[m.theme].includes(m.sub) ? m.sub : THEME[m.theme].sub);
  const indoorOf = m => m.theme === 'ministry' || (m.theme === 'manor' && subOf(m) !== 'garden');
  // Ground / road colours per theme and sub (map.grass[0] / map.road override the base)
  const PALS = {
    'ministry/atrium':{ g0:'#141c26', g1:'#0c1118', seam:'#7a6028', road:'#1e2530', edge:'#9a7a34', tint:'#1c3a5a' },
    'ministry/office':{ g0:'#1a1824', g1:'#121019', seam:'#6a5a34', road:'#26222e', edge:'#8a7038', tint:'#2a2a4a' },
    'ministry/mysteries':{ g0:'#090a10', g1:'#050508', seam:'#2a3a6a', road:'#111420', edge:'#3a5a9a', tint:'#14284a' },
    'ministry/timeroom':{ g0:'#2a2218', g1:'#1e1810', seam:'#b08a3a', road:'#352a1c', edge:'#c09a48', tint:'#4a3a1a' },
    'manor/garden':{ g0:'#24342a', g1:'#1e2c24', road:'#8a8476', edge:'#5a564c', hedge:'#183022' },
    'manor/hall':{ g0:'#2c1e16', g1:'#24180f', road:'#1c3a2a', edge:'#a8acb0', tint:'#1a3020' },
    'manor/cellar':{ g0:'#2a2a2a', g1:'#222222', road:'#3a3834', edge:'#1a1a18', tint:'#202a20' },
    'dragon/crags':{ g0:'#2e2a27', g1:'#252220', road:'#4a4038', edge:'#2a221c', lava:'#ff7a1a' },
    'dragon/nest':{ g0:'#332c25', g1:'#29231e', road:'#55483a', edge:'#2e261e', lava:'#ff7a1a' },
    'dragon/arena':{ g0:'#3a3128', g1:'#2f2820', road:'#5e5040', edge:'#30281e', lava:'#ff7a1a' },
    'dragon/mine':{ g0:'#24221f', g1:'#1c1a18', road:'#3e3832', edge:'#1e1a16', lava:'#ff7a1a' },
  };

  /* ================= decor sprites ================= */
  // Each returns { c, ox, oy } (cached per variant) and may add lights through the `L` callback (x, y relative).
  const DECOR = {
    // --- ministry ---
    fireplace:v => spr('fireplace' + v, 48, 58, 24, 52, g => {
      shadow(g, 0, 0, 20, 4);
      g.fillStyle = '#3a2e18'; g.fillRect(-19, -40, 38, 40); // gilded surround
      g.fillStyle = '#b08a3a'; g.fillRect(-18, -39, 36, 38); g.fillStyle = '#d8b45a'; g.fillRect(-18, -39, 36, 3); g.fillRect(-18, -39, 3, 38);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(12, -36, 6, 35);
      g.fillStyle = '#e8c870'; g.fillRect(-21, -44, 42, 5); g.fillStyle = '#7a5e24'; g.fillRect(-21, -40, 42, 1.5); // mantel
      g.fillStyle = '#05080a'; g.beginPath(); g.moveTo(-11, 0); g.lineTo(-11, -22); g.arc(0, -22, 11, Math.PI, 0); g.lineTo(11, 0); g.closePath(); g.fill();
      const fg = g.createLinearGradient(0, -2, 0, -24); fg.addColorStop(0, 'rgba(60,255,120,.95)'); fg.addColorStop(1, 'rgba(20,120,60,0)'); // floo fire
      g.fillStyle = fg; g.beginPath(); g.moveTo(-9, 0); for (let i = 0; i <= 6; i++) g.lineTo(-9 + i * 3, -8 - (i % 2 ? 12 : 5) - (v % 2) * 2); g.lineTo(9, 0); g.closePath(); g.fill();
      g.fillStyle = '#c8ffd8'; ellipse(g, 0, -3, 6, 2);
      g.fillStyle = '#d8b45a'; circle(g, -16, -47, 2); circle(g, 16, -47, 2); // little gold urns on the mantel
    }),
    lift:v => spr('lift' + v, 44, 64, 22, 58, g => {
      shadow(g, 0, 0, 18, 4);
      g.fillStyle = '#1a1610'; g.fillRect(-17, -52, 34, 52);
      const bg = g.createLinearGradient(0, -50, 0, 0); bg.addColorStop(0, '#5a4a2a'); bg.addColorStop(1, '#2a2214'); g.fillStyle = bg; g.fillRect(-15, -48, 30, 48); // lit cabin
      g.strokeStyle = '#d8b45a'; g.lineWidth = 1.4; // the golden grille
      for (let i = -12; i <= 12; i += 4) line(g, i, -48, i, 0);
      g.lineWidth = 0.8; for (let i = -14; i < 14; i += 6) { line(g, i, -48, i + 6, -40); line(g, i + 6, -48, i, -40); }
      g.fillStyle = '#b08a3a'; g.fillRect(-19, -56, 38, 6); g.fillStyle = '#e8c870'; g.fillRect(-19, -56, 38, 1.5);
      g.fillStyle = '#e8c870'; g.beginPath(); g.arc(0, -53, 3, Math.PI, 0); g.fill(); // floor dial
      g.strokeStyle = '#3a2e18'; g.lineWidth = 0.8; line(g, 0, -53, 2, -55);
    }),
    gstatue:v => spr('gstatue' + v, 40, 70, 20, 64, g => { // a small golden figure on a plinth (a wizard with raised wand)
      shadow(g, 0, 0, 14, 3.5);
      g.fillStyle = '#20242c'; g.fillRect(-11, -14, 22, 14); g.fillStyle = '#3a404a'; g.fillRect(-12, -16, 24, 3);
      const gold = g.createLinearGradient(-8, 0, 8, 0); gold.addColorStop(0, '#f0d27a'); gold.addColorStop(1, '#8a6624');
      g.fillStyle = gold; g.beginPath(); g.moveTo(-6, -16); g.quadraticCurveTo(-7, -32, -3, -40); g.lineTo(3, -40); g.quadraticCurveTo(7, -32, 6, -16); g.closePath(); g.fill();
      circle(g, 0, -44, 4.2); poly(g, [[-4.5, -46], [4.5, -46], [0, -56]]); // pointed hat
      g.strokeStyle = '#d8b45a'; g.lineWidth = 2; line(g, 3, -36, 9, -46); g.lineWidth = 1; line(g, 9, -46, 11, -52);
      g.fillStyle = 'rgba(255,250,220,.5)'; ellipse(g, -3, -30, 1.2, 6);
    }),
    desk:v => spr('desk' + v, 48, 40, 24, 34, g => {
      shadow(g, 0, 0, 20, 4);
      g.fillStyle = '#2a1c12'; g.fillRect(-18, -18, 3, 18); g.fillRect(15, -18, 3, 18);
      g.fillStyle = '#4a3222'; g.fillRect(-20, -22, 40, 6); g.fillStyle = '#5e4230'; g.fillRect(-20, -22, 40, 2);
      g.fillStyle = '#d8d0b8'; for (let i = 0; i < 4; i++) g.fillRect(-14 + (v % 2) * 3, -24 - i * 1.6, 11, 1.4); // paper stacks
      g.fillStyle = '#c8c0a8'; for (let i = 0; i < 3; i++) g.fillRect(4, -24 - i * 1.6, 9, 1.4);
      g.fillStyle = '#e8e0c8'; poly(g, [[0, -30], [8, -27], [1, -26]]); // a memo plane resting
      g.strokeStyle = '#1a1a1a'; g.lineWidth = 0.7; line(g, 15, -24, 18, -31); // a quill
    }),
    shelf:v => spr('shelf' + v, 44, 76, 22, 70, g => { // the Hall of Prophecy: tall shelves of glass spheres
      shadow(g, 0, 0, 19, 4);
      g.fillStyle = '#16181e'; g.fillRect(-18, -66, 36, 66); g.fillStyle = '#22262e'; g.fillRect(-18, -66, 4, 66);
      for (let r = 0; r < 5; r++) {
        const y = -58 + r * 12;
        g.fillStyle = '#2e323a'; g.fillRect(-17, y + 7, 34, 2);
        for (let i = 0; i < 4; i++) { const x = -12 + i * 8; g.fillStyle = 'rgba(120,170,255,.25)'; circle(g, x, y + 3, 3.4); g.fillStyle = 'rgba(200,225,255,.7)'; circle(g, x - 1, y + 2, 1); }
      }
    }),
    clock:v => spr('clock' + v, 30, 72, 15, 66, g => { // a tall case clock (Time Room)
      shadow(g, 0, 0, 11, 3);
      g.fillStyle = '#3a2412'; g.fillRect(-8, -56, 16, 56); g.fillStyle = '#4e3220'; g.fillRect(-8, -56, 5, 56);
      g.fillStyle = '#2a180a'; poly(g, [[-10, -56], [10, -56], [0, -64]]);
      g.fillStyle = '#e8dcc0'; circle(g, 0, -46, 6); g.strokeStyle = '#3a2412'; g.lineWidth = 0.8; line(g, 0, -46, 0, -50); line(g, 0, -46, 3, -45);
      g.fillStyle = '#1a1006'; g.fillRect(-4, -36, 8, 26); g.fillStyle = '#d8b45a'; circle(g, (v % 2 ? 1.5 : -1.5), -16, 2.2); g.strokeStyle = '#d8b45a'; line(g, 0, -34, (v % 2 ? 1.5 : -1.5), -16);
    }),
    belljar:v => spr('belljar' + v, 40, 60, 20, 54, g => { // the glittering bell jar (a hummingbird hatching and ageing inside)
      shadow(g, 0, 0, 15, 3.5);
      g.fillStyle = '#3a2a14'; g.fillRect(-13, -6, 26, 6); g.fillStyle = '#b08a3a'; g.fillRect(-14, -8, 28, 2.5);
      const jg = g.createLinearGradient(-12, 0, 12, 0); jg.addColorStop(0, 'rgba(255,240,190,.45)'); jg.addColorStop(1, 'rgba(255,220,140,.12)');
      g.fillStyle = jg; g.beginPath(); g.moveTo(-11, -8); g.lineTo(-11, -34); g.quadraticCurveTo(-11, -48, 0, -48); g.quadraticCurveTo(11, -48, 11, -34); g.lineTo(11, -8); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(255,240,200,.6)'; g.lineWidth = 0.8; g.stroke();
      g.fillStyle = '#fff4c8'; for (let i = 0; i < 9; i++) circle(g, -7 + (i * 37 % 14), -12 - (i * 53 % 32), 0.8);
      g.fillStyle = '#e8c870'; ellipse(g, 1, -28, 2.2, 1.4); poly(g, [[-1, -28], [-5, -31], [-3, -27]]);
    }),
    mpillar:v => spr('mpillar' + v, 36, 84, 18, 78, g => { // a dark peacock-blue pillar with a gilded capital
      shadow(g, 0, 0, 14, 3.5);
      g.fillStyle = '#0a1420'; g.fillRect(-9, -68, 18, 66);
      const pg = g.createLinearGradient(-9, 0, 9, 0); pg.addColorStop(0, '#24486a'); pg.addColorStop(0.5, '#12283e'); pg.addColorStop(1, '#081420');
      g.fillStyle = pg; g.fillRect(-8, -68, 16, 66);
      g.fillStyle = '#b08a3a'; g.fillRect(-12, -74, 24, 6); g.fillRect(-11, -4, 22, 4); g.fillStyle = '#e8c870'; g.fillRect(-12, -74, 24, 1.5);
      g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1; line(g, -4, -66, -4, -6);
    }),
    arch:v => spr('arch' + v, 56, 80, 28, 74, g => { // the stone archway with the tattered black veil (Death Chamber)
      shadow(g, 0, 0, 24, 4);
      g.fillStyle = '#1a1a1e'; g.fillRect(-22, -6, 44, 6); // dais step
      g.fillStyle = '#4a4a50'; g.fillRect(-20, -62, 7, 56); g.fillRect(13, -62, 7, 56);
      g.beginPath(); g.moveTo(-20, -60); g.quadraticCurveTo(0, -78, 20, -60); g.lineTo(13, -58); g.quadraticCurveTo(0, -70, -13, -58); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(16, -60, 4, 54);
      g.fillStyle = 'rgba(8,8,12,.92)'; g.beginPath(); g.moveTo(-13, -58); g.quadraticCurveTo(0, -68, 13, -58);
      for (let i = 0; i <= 6; i++) g.lineTo(13 - i * 26 / 6, -8 - (i % 2 ? 4 : 0) - (v % 2) * 2); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(140,150,190,.18)'; g.lineWidth = 0.7; for (let i = -9; i <= 9; i += 6) line(g, i, -60, i + 1, -12);
    }),
    // --- manor ---
    hedge:v => spr('hedge' + v, 46, 40, 23, 34, g => {
      shadow(g, 0, 0, 20, 4);
      g.fillStyle = '#0c1a10'; rrect(g, -19, -26, 38, 26, 4); g.fill();
      g.fillStyle = '#1a3222'; rrect(g, -18, -26, 36, 22, 4); g.fill();
      g.fillStyle = '#24442c'; rrect(g, -18, -26, 36, 8, 4); g.fill();
      g.fillStyle = 'rgba(230,240,255,.35)'; for (let i = 0; i < 14; i++) circle(g, -16 + (i * 29 + v * 7) % 32, -25 + (i * 13) % 5, 0.9); // frost on top
    }),
    topiary:v => spr('topiary' + v, 34, 64, 17, 58, g => {
      shadow(g, 0, 0, 12, 3);
      g.fillStyle = '#4a4a46'; g.fillRect(-7, -9, 14, 9); g.fillStyle = '#5e5e58'; g.fillRect(-8, -10, 16, 2);
      g.fillStyle = '#112018'; poly(g, [[-11, -10], [11, -10], [0, -52]]);
      g.fillStyle = '#1e3a26'; poly(g, [[-10, -11], [8, -11], [0, -50]]);
      g.strokeStyle = 'rgba(200,220,240,.3)'; g.lineWidth = 1; for (let i = 0; i < 4; i++) { const y = -18 - i * 9, w = 8 - i * 1.8; line(g, -w, y, w, y - 3); }
    }),
    peacock:v => spr('peacock' + v, 46, 40, 20, 34, g => { // a white peacock (Malfoy Manor's albino peacocks)
      shadow(g, 0, 0, 13, 3);
      g.fillStyle = '#c8ccd4'; g.beginPath(); g.moveTo(-2, -10); g.quadraticCurveTo(-14, -8, -20, -2); g.lineTo(-4, -4); g.closePath(); g.fill(); // trailing tail
      g.strokeStyle = '#d8dce4'; g.lineWidth = 0.6; for (let i = 0; i < 5; i++) line(g, -4, -6, -19, -5 + i * 1.2 - 3);
      g.fillStyle = '#eef0f4'; ellipse(g, 0, -10, 6, 4.2);
      g.strokeStyle = '#eef0f4'; g.lineWidth = 2.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(3, -12); g.quadraticCurveTo(6, -16, 5, -22); g.stroke();
      circle(g, 5.4, -23, 2.2);
      g.fillStyle = '#d8b45a'; poly(g, [[7, -23.4], [9.6, -22.6], [7, -22.2]]);
      g.fillStyle = '#222'; circle(g, 6, -23.6, 0.5);
      g.strokeStyle = '#eef0f4'; g.lineWidth = 0.5; for (let i = -1; i <= 1; i++) line(g, 5, -25, 5 + i * 1.4, -28); // crest
      g.strokeStyle = '#8a8a80'; g.lineWidth = 0.9; line(g, -1, -6, -2, 0); line(g, 2, -6, 2.5, 0);
    }),
    urn:v => spr('urn' + v, 30, 50, 15, 44, g => {
      shadow(g, 0, 0, 11, 3);
      g.fillStyle = '#4a4a46'; g.fillRect(-7, -18, 14, 18); g.fillStyle = '#5e5e58'; g.fillRect(-8, -20, 16, 3);
      g.fillStyle = '#6a6a64'; g.beginPath(); g.moveTo(-5, -20); g.quadraticCurveTo(-10, -28, -7, -34); g.lineTo(7, -34); g.quadraticCurveTo(10, -28, 5, -20); g.closePath(); g.fill();
      g.fillStyle = '#7a7a72'; g.fillRect(-8, -36, 16, 2.5); g.fillStyle = 'rgba(230,240,255,.4)'; ellipse(g, 0, -36.5, 7, 1.4);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(2, -33, 4, 12);
    }),
    mstatue:v => spr('mstatue' + v, 36, 76, 18, 70, g => { // a weathered stone figure on a plinth
      shadow(g, 0, 0, 13, 3);
      g.fillStyle = '#3e3e3a'; g.fillRect(-10, -16, 20, 16); g.fillStyle = '#525250'; g.fillRect(-11, -18, 22, 3);
      g.fillStyle = '#7a7a74'; g.beginPath(); g.moveTo(-6, -18); g.quadraticCurveTo(-8, -40, -4, -48); g.lineTo(4, -48); g.quadraticCurveTo(8, -40, 6, -18); g.closePath(); g.fill();
      circle(g, 0, -52, 4.4); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(1, -46, 5, 28);
      g.fillStyle = 'rgba(230,240,255,.35)'; ellipse(g, 0, -56, 4, 1.2); ellipse(g, -6, -18.6, 4, 0.8);
    }),
    lantern:v => spr('lantern' + v, 20, 54, 10, 48, g => {
      shadow(g, 0, 0, 6, 2);
      g.fillStyle = '#141416'; g.fillRect(-1.2, -36, 2.4, 36); g.fillRect(-3, -2, 6, 2);
      g.fillRect(-4, -44, 8, 2); poly(g, [[-4, -44], [4, -44], [0, -48]]);
      g.fillStyle = '#ffd88a'; g.fillRect(-3, -42, 6, 6); g.fillStyle = '#141416'; g.fillRect(-0.4, -42, 0.8, 6); g.fillRect(-3.4, -36.6, 6.8, 1.4);
    }),
    portrait:v => spr('portrait' + v, 34, 54, 17, 48, g => { // a gilt-framed portrait on a stand (a sneering ancestor)
      shadow(g, 0, 0, 12, 3);
      g.strokeStyle = '#2a1c10'; g.lineWidth = 1.6; line(g, -8, 0, -4, -24); line(g, 8, 0, 4, -24); line(g, 0, -2, 0, -20);
      g.fillStyle = '#8a6a2a'; g.fillRect(-12, -46, 24, 30); g.fillStyle = '#d8b45a'; g.fillRect(-12, -46, 24, 2); g.fillRect(-12, -46, 2, 30);
      g.fillStyle = '#1a2018'; g.fillRect(-9, -43, 18, 24);
      g.fillStyle = '#d8ccb8'; circle(g, 0, -35, 3.6); g.fillStyle = '#e8e4d8'; poly(g, [[-4, -37], [-5, -28], [-3, -31]]); poly(g, [[4, -37], [5, -28], [3, -31]]); // pale hair
      g.fillStyle = '#0e140e'; poly(g, [[-7, -20], [-6, -28], [6, -28], [7, -20]]);
    }),
    armchair:v => spr('armchair' + v, 36, 40, 18, 34, g => {
      shadow(g, 0, 0, 14, 3);
      g.fillStyle = '#1a3022'; rrect(g, -12, -30, 24, 22, 5); g.fill(); g.fillStyle = '#244232'; rrect(g, -10, -16, 20, 8, 3); g.fill();
      g.fillStyle = '#163020'; rrect(g, -15, -20, 6, 14, 3); g.fill(); rrect(g, 9, -20, 6, 14, 3); g.fill();
      g.fillStyle = '#c0c4c8'; circle(g, -12, -20, 1); circle(g, 12, -20, 1);
      g.fillStyle = '#2a1c10'; g.fillRect(-12, -6, 2, 6); g.fillRect(10, -6, 2, 6);
    }),
    candelabra:v => spr('candelabra' + v, 30, 60, 15, 54, g => {
      shadow(g, 0, 0, 8, 2);
      g.strokeStyle = '#a8acb0'; g.lineWidth = 1.6; line(g, 0, 0, 0, -36); g.fillStyle = '#a8acb0'; ellipse(g, 0, -1, 6, 1.6);
      g.beginPath(); g.moveTo(-9, -40); g.quadraticCurveTo(-9, -32, 0, -32); g.quadraticCurveTo(9, -32, 9, -40); g.stroke();
      g.fillStyle = '#ece4d0'; for (const x of [-9, 0, 9]) g.fillRect(x - 1.2, x ? -46 : -48, 2.4, 6);
      g.fillStyle = '#fff0c0'; for (const x of [-9, 0, 9]) ellipse(g, x, x ? -48.5 : -50.5, 1, 2);
    }),
    cell:v => spr('cell' + v, 48, 60, 24, 54, g => { // a cellar cell: stone back wall and iron bars
      shadow(g, 0, 0, 21, 4);
      g.fillStyle = '#1c1c1a'; g.fillRect(-20, -48, 40, 48); g.fillStyle = '#26261f'; for (let r = 0; r < 6; r++) for (let i = 0; i < 4; i++) g.fillRect(-19 + i * 10 + (r % 2) * 5, -47 + r * 8, 8.4, 6.4);
      g.fillStyle = '#4a3a20'; ellipse(g, 6, -3, 9, 2.4); // straw
      g.strokeStyle = '#3a3a3e'; g.lineWidth = 2; for (let i = -16; i <= 16; i += 6.4) line(g, i, -48, i, 0);
      g.strokeStyle = '#5a5a60'; g.lineWidth = 0.6; for (let i = -16; i <= 16; i += 6.4) line(g, i - 0.6, -48, i - 0.6, 0);
      g.fillStyle = '#2e2e32'; g.fillRect(-20, -50, 40, 3); g.fillRect(-20, -26, 40, 2);
    }),
    chains:v => spr('chains' + v, 30, 56, 15, 50, g => {
      shadow(g, 0, 0, 9, 2);
      g.fillStyle = '#26261f'; g.fillRect(-8, -48, 16, 48);
      g.strokeStyle = '#6a6a70'; g.lineWidth = 1; for (let k = 0; k < 2; k++) for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(-3 + k * 6, -44 + i * 4.6, 1.2, 2.2, 0, 0, TAU); g.stroke(); }
      g.fillStyle = '#4a4a50'; ellipse(g, -3, -10, 3, 2); ellipse(g, 3, -12, 3, 2);
    }),
    barrel:v => spr('barrel' + v, 28, 34, 14, 30, g => {
      shadow(g, 0, 0, 10, 2.6);
      g.fillStyle = '#3a2614'; rrect(g, -9, -22, 18, 22, 4); g.fill(); g.fillStyle = '#4e3420'; g.fillRect(-9, -20, 6, 18);
      g.fillStyle = '#2a2a2e'; g.fillRect(-9, -18, 18, 1.6); g.fillRect(-9, -6, 18, 1.6);
      g.fillStyle = '#2a1a0c'; ellipse(g, 0, -22, 9, 2.6);
    }),
    // --- dragon ---
    crag:v => spr('crag' + v, 56, 80, 28, 72, g => {
      shadow(g, 2, 0, 22, 5);
      const R = rng(77 + v * 13), h = 46 + R() * 22;
      g.fillStyle = '#1e1b19'; poly(g, [[-22, 0], [-16, -h * 0.55], [-7, -h], [3, -h * 0.82], [12, -h * 0.9], [20, -h * 0.4], [24, 0]]);
      g.fillStyle = '#3a3532'; poly(g, [[-20, 0], [-14, -h * 0.55], [-7, -h + 2], [-2, -h * 0.6], [-6, 0]]);
      g.fillStyle = '#2c2826'; poly(g, [[-6, 0], [-2, -h * 0.6], [3, -h * 0.8], [11, -h * 0.86], [8, 0]]);
      g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 0.8; for (let i = 0; i < 5; i++) { const y = -8 - i * h / 6; line(g, -14 + R() * 8, y, -2 + R() * 14, y - 3); }
      g.fillStyle = 'rgba(255,120,40,.18)'; poly(g, [[-22, 0], [24, 0], [18, -7], [-16, -5]]); // lava light from below
    }),
    boulder:v => spr('boulder' + v, 40, 32, 20, 26, g => {
      shadow(g, 1, 0, 16, 4);
      g.fillStyle = '#26221f'; ellipse(g, 0, -9, 15, 10); g.fillStyle = '#3a3532'; ellipse(g, -3, -12, 10, 6); g.fillStyle = 'rgba(255,255,255,.07)'; ellipse(g, -6, -15, 4, 2);
      g.fillStyle = '#2a2a1a'; ellipse(g, 8, -3, 5, 2); // lichen
    }),
    nest:v => spr('nest' + v, 56, 36, 28, 26, g => { // a dragon's nest: scorched stones, charred sticks, big speckled eggs
      g.fillStyle = 'rgba(0,0,0,.4)'; ellipse(g, 0, -2, 25, 8);
      g.strokeStyle = '#2a1e14'; g.lineWidth = 2; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; line(g, Math.cos(a) * 18, -3 + Math.sin(a) * 6, Math.cos(a + 0.6) * 23, -3 + Math.sin(a + 0.6) * 7.5); }
      g.fillStyle = '#4a4440'; for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + 0.3; ellipse(g, Math.cos(a) * 21, -3 + Math.sin(a) * 7, 3.4, 2.4); }
      const eggs = [['#6a5a3a', -6], ['#4a5a3a', 3], ['#5a4a3a', 10]];
      for (const [col, x] of eggs) { g.fillStyle = col; ellipse(g, x - 2, -8, 4.4, 6); g.fillStyle = 'rgba(255,255,255,.18)'; ellipse(g, x - 3.6, -10, 1.3, 2.4); g.fillStyle = 'rgba(0,0,0,.3)'; for (let k = 0; k < 4; k++) circle(g, x - 3 + (k * 7 % 4), -11 + k * 2, 0.7); }
    }),
    bones:v => spr('bones' + v, 40, 24, 20, 16, g => {
      g.strokeStyle = '#cfc6b0'; g.lineWidth = 2; g.lineCap = 'round';
      line(g, -14, -2, 6, -6); line(g, -6, 2, 12, -1);
      g.fillStyle = '#cfc6b0'; for (const [x, y] of [[-14, -2], [6, -6], [-6, 2], [12, -1]]) circle(g, x, y, 1.8);
      g.fillStyle = '#d8d0b8'; ellipse(g, 14, -8, 4.4, 3.2); g.fillStyle = '#2a2420'; circle(g, 13, -8.5, 1); circle(g, 16, -8.2, 0.8); // a sheep's skull
    }),
    tent:v => spr('tent' + v, 52, 46, 26, 40, g => { // a dragon keeper's canvas tent
      shadow(g, 0, 0, 22, 4);
      g.fillStyle = '#4a4232'; poly(g, [[-22, 0], [0, -32], [22, 0]]);
      g.fillStyle = '#5e5440'; poly(g, [[-22, 0], [0, -32], [-2, 0]]);
      g.fillStyle = '#16120c'; poly(g, [[-5, 0], [0, -16], [5, 0]]);
      g.strokeStyle = '#2a2014'; g.lineWidth = 0.8; line(g, 0, -32, 0, -36); line(g, -22, 0, -26, 3); line(g, 22, 0, 26, 3);
      g.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 4; i++) ellipse(g, -12 + i * 7, -6 - (i % 2) * 6, 2.4, 1.6); // scorch patches
    }),
    brazier:v => spr('brazier' + v, 26, 34, 13, 28, g => {
      shadow(g, 0, 0, 8, 2);
      g.strokeStyle = '#1a1a1c'; g.lineWidth = 1.6; line(g, -6, 0, -3, -12); line(g, 6, 0, 3, -12); line(g, 0, 0, 0, -12);
      g.fillStyle = '#2a2a2e'; g.beginPath(); g.moveTo(-8, -18); g.lineTo(8, -18); g.lineTo(5, -11); g.lineTo(-5, -11); g.closePath(); g.fill();
      g.fillStyle = '#ff9a30'; ellipse(g, 0, -18, 7, 1.8);
    }),
    stake:v => spr('stake' + v, 30, 50, 15, 44, g => { // an iron stake with a heavy chain (dragon arena)
      shadow(g, 0, 0, 9, 2.4);
      g.fillStyle = '#2a2a2e'; g.fillRect(-2.4, -38, 4.8, 38); g.fillStyle = '#4a4a50'; g.fillRect(-2.4, -38, 1.6, 38); g.fillRect(-4, -40, 8, 3);
      g.strokeStyle = '#5a5a60'; g.lineWidth = 1.1; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(4 + i * 2.2, -24 + i * 4 + Math.sin(i) * 1.5, 1.4, 2, 0.6, 0, TAU); g.stroke(); }
    }),
    cart:v => spr('cart' + v, 40, 34, 20, 28, g => { // a Gringotts-style mine cart
      shadow(g, 0, 0, 16, 3);
      g.fillStyle = '#2a2a2e'; circle(g, -9, -3, 3); circle(g, 9, -3, 3);
      g.fillStyle = '#4a3a2a'; poly(g, [[-15, -18], [15, -18], [12, -5], [-12, -5]]); g.fillStyle = '#5e4a36'; g.fillRect(-15, -18, 30, 3);
      g.fillStyle = '#2a2a2e'; g.fillRect(-15, -12, 30, 1.4); g.fillStyle = '#c9a54a'; circle(g, -10, -14, 0.9); circle(g, 10, -14, 0.9);
    }),
  };
  // Lights a decor kind adds (relative to its anchor): kind -> [{ t:'lamp'|'fire'|'spot', dx, dy, r, col }]
  const DECOR_LIGHT = {
    fireplace:[{ t:'spot', dx:0, dy:-12, r:30, col:'rgba(70,255,130,.85)' }], lift:[{ t:'spot', dx:0, dy:-26, r:22, col:'rgba(255,210,120,.7)' }],
    shelf:[{ t:'spot', dx:0, dy:-36, r:24, col:'rgba(110,160,255,.6)' }], belljar:[{ t:'spot', dx:0, dy:-28, r:26, col:'rgba(255,225,150,.8)' }],
    lantern:[{ t:'lamp', dx:0, dy:-39 }], candelabra:[{ t:'spot', dx:0, dy:-48, r:22, col:'rgba(255,200,110,.8)' }],
    brazier:[{ t:'fire', dx:0, dy:-18, s:0.8 }], nest:[{ t:'spot', dx:2, dy:-8, r:16, col:'rgba(255,150,60,.5)' }],
    arch:[{ t:'spot', dx:0, dy:-34, r:26, col:'rgba(150,170,230,.45)' }],
  };

  /* ================= ground painters ================= */
  function groundMinistry(g, R, P, sub) {
    g.fillStyle = P.g1; g.fillRect(0, 0, CW, CH);
    const big = sub === 'office' ? 20 : TILE;
    for (let y = 0; y < CH; y += big) for (let x = 0; x < CW; x += big) { // polished tiles: checker, a sheen toward the top left
      const odd = ((x / big) + (y / big)) % 2;
      const base = odd ? P.g0 : shade(P.g0, -0.25);
      const gr = g.createLinearGradient(x, y, x + big, y + big); gr.addColorStop(0, shade(base, 0.1)); gr.addColorStop(1, shade(base, -0.12));
      g.fillStyle = gr; g.fillRect(x + 0.5, y + 0.5, big - 1, big - 1);
    }
    g.strokeStyle = rgba(P.seam, 0.35); g.lineWidth = 1; g.beginPath(); // gold seams
    for (let x = 0; x <= CW; x += big) { g.moveTo(x, 0); g.lineTo(x, CH); }
    for (let y = 0; y <= CH; y += big) { g.moveTo(0, y); g.lineTo(CW, y); }
    g.stroke();
    if (sub === 'atrium' || sub === 'timeroom') { // small gold diamonds at the tile corners
      g.fillStyle = rgba(P.seam, 0.55);
      for (let y = 0; y <= CH; y += TILE * 2) for (let x = 0; x <= CW; x += TILE * 2) poly(g, [[x, y - 3], [x + 3, y], [x, y + 3], [x - 3, y]]);
    }
    if (sub === 'timeroom') { g.strokeStyle = rgba(P.seam, 0.22); g.lineWidth = 1; for (let i = 0; i < 9; i++) { const x = 40 + R() * (CW - 120), y = 30 + R() * (CH - 60), r = 10 + R() * 16; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; line(g, x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82, x + Math.cos(a) * r, y + Math.sin(a) * r); } } }
    // reflections: soft tinted pools of the ceiling's peacock-blue (atrium) and vertical light streaks
    for (let i = 0; i < 9; i++) { const r = 60 + R() * 110; g.globalAlpha = 0.12 + R() * 0.1; g.drawImage(blob(P.tint), R() * CW - r, R() * CH - r * 0.6, r * 2, r * 1.2); }
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,255,255,.025)'; for (let i = 0; i < 18; i++) g.fillRect(R() * CW, 0, 2 + R() * 5, CH);
    if (sub === 'mysteries') { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 0, CW, CH); }
  }
  function groundManor(g, R, P, sub) {
    if (sub === 'hall') { // dark parquet in herringbone-ish rows
      g.fillStyle = P.g1; g.fillRect(0, 0, CW, CH);
      for (let y = 0; y < CH; y += 10) for (let x = -20 + ((y / 10) % 2) * 10; x < CW; x += 20) { g.fillStyle = shade(P.g0, (R() - 0.5) * 0.2); g.fillRect(x + 0.5, y + 0.5, 19, 9); }
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, CW, CH);
      for (let i = 0; i < 6; i++) { const r = 80 + R() * 80; g.globalAlpha = 0.12; g.drawImage(blob('#ffcf80'), R() * CW - r, R() * CH - r * 0.6, r * 2, r * 1.2); }
      g.globalAlpha = 1;
      return;
    }
    if (sub === 'cellar') { // damp flagstones, moss and puddles
      g.fillStyle = shade(P.g1, -0.2); g.fillRect(0, 0, CW, CH);
      for (let y = 0; y < CH; y += 26) for (let x = -((y / 26) % 2) * 17; x < CW; x += 34) { g.fillStyle = shade(P.g0, (R() - 0.5) * 0.22); rrect(g, x + 1.5, y + 1.5, 31, 23, 3); g.fill(); }
      for (let i = 0; i < 14; i++) { const r = 20 + R() * 40; g.globalAlpha = 0.25; g.drawImage(blob('#203a22'), R() * CW - r, R() * CH - r * 0.6, r * 2, r * 1.2); }
      g.globalAlpha = 1;
      return;
    }
    // garden: a frosted winter lawn
    g.fillStyle = P.g0; g.fillRect(0, 0, CW, CH);
    for (let i = 0; i < 40; i++) { const r = 30 + R() * 70; g.globalAlpha = 0.25 + R() * 0.25; g.drawImage(blob(R() < 0.5 ? P.g1 : shade(P.g0, 0.12)), R() * CW - r, R() * CH - r * 0.6, r * 2, r * 1.2); }
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(225,235,250,.16)'; for (let i = 0; i < 1600; i++) g.fillRect(R() * CW, R() * CH, 1, 1); // hoarfrost
    g.strokeStyle = 'rgba(120,150,120,.25)'; g.lineWidth = 0.8; g.beginPath();
    for (let i = 0; i < 500; i++) { const x = R() * CW, y = R() * CH; g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 2, y - 2 - R() * 2); }
    g.stroke();
  }
  function groundDragon(g, R, P, sub) {
    g.fillStyle = P.g0; g.fillRect(0, 0, CW, CH);
    for (let i = 0; i < 46; i++) { const r = 24 + R() * 70; g.globalAlpha = 0.3 + R() * 0.3; g.drawImage(blob(R() < 0.5 ? P.g1 : shade(P.g0, 0.1)), R() * CW - r, R() * CH - r * 0.6, r * 2, r * 1.2); }
    g.globalAlpha = 1;
    for (let i = 0; i < 16; i++) { const r = 18 + R() * 40; g.globalAlpha = 0.45; g.drawImage(blob('#0c0806'), R() * CW - r, R() * CH - r * 0.6, r * 2, r * 1.2); } // scorch marks
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(10,8,6,.55)'; g.lineWidth = 1; // cracks in the basalt
    for (let i = 0; i < 55; i++) { let x = R() * CW, y = R() * CH; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 22; y += (R() - 0.5) * 14; g.lineTo(x, y); } g.stroke(); }
    g.fillStyle = 'rgba(120,110,100,.35)'; for (let i = 0; i < 900; i++) g.fillRect(R() * CW, R() * CH, 1, 1); // ash
    if (sub === 'arena') { g.fillStyle = 'rgba(160,130,90,.12)'; g.fillRect(0, 0, CW, CH); }
    for (let i = 0; i < 160; i++) { const sz = 0.8 + R() * 2.2; g.fillStyle = shade('#5a524a', (R() - 0.5) * 0.4); g.fillRect(R() * CW, R() * CH, sz * 1.4, sz); }
  }

  /* ================= road painters ================= */
  function strokePaths(g, paths, w, col) {
    g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath(); for (const pp of paths) pp.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
  }
  // Paints `fn` on an off-screen canvas and keeps only the road shape of width w (destination-in), then draws it.
  function masked(g, paths, w, fn) {
    const c = newCanvas(CW, CH), t = c.getContext('2d');
    fn(t); t.globalCompositeOperation = 'destination-in'; strokePaths(t, paths, w, '#000');
    g.drawImage(c, 0, 0);
  }
  function roadMinistry(g, R, P, paths, sub) {
    strokePaths(g, paths, TILE + 8, 'rgba(0,0,0,.4)');
    strokePaths(g, paths, TILE + 2, P.edge); // gilded border
    strokePaths(g, paths, TILE - 3, shade(P.edge, -0.5));
    strokePaths(g, paths, TILE - 5, P.road);
    masked(g, paths, TILE - 6, t => { // a diamond pattern inlaid in the runner
      for (let y = -20; y < CH + 20; y += 20) for (let x = -20 + ((y / 20) % 2) * 10; x < CW + 20; x += 20) { t.fillStyle = shade(P.road, (((x + y) / 10) % 2 ? 0.08 : -0.1)); poly(t, [[x, y - 10], [x + 10, y], [x, y + 10], [x - 10, y]]); }
      t.fillStyle = 'rgba(255,255,255,.04)'; for (let i = 0; i < 30; i++) t.fillRect(R() * CW, 0, 3, CH);
    });
    g.setLineDash([2, 10]); strokePaths(g, paths, 1.4, rgba(P.edge, 0.6)); g.setLineDash([]);
    if (sub === 'mysteries') { g.globalCompositeOperation = 'lighter'; strokePaths(g, paths, TILE + 4, 'rgba(60,100,200,.08)'); g.globalCompositeOperation = 'source-over'; }
  }
  function roadManor(g, R, P, paths, sub, pos) {
    if (sub === 'hall') { // a long green runner with a silver border
      strokePaths(g, paths, TILE + 4, 'rgba(0,0,0,.4)');
      strokePaths(g, paths, TILE - 2, P.edge); strokePaths(g, paths, TILE - 6, '#0e2216'); strokePaths(g, paths, TILE - 9, P.road);
      masked(g, paths, TILE - 10, t => { t.strokeStyle = 'rgba(160,190,170,.12)'; t.lineWidth = 1; for (let i = -CH; i < CW; i += 9) line(t, i, 0, i + CH, CH); for (let i = 0; i < CW + CH; i += 9) line(t, i, 0, i - CH, CH); });
      g.setLineDash([3, 5]); strokePaths(g, paths, 1, 'rgba(200,205,210,.35)'); g.setLineDash([]);
      return;
    }
    if (sub === 'cellar') {
      strokePaths(g, paths, TILE + 4, 'rgba(0,0,0,.35)'); strokePaths(g, paths, TILE - 4, P.road);
      masked(g, paths, TILE - 4, t => { for (let y = 0; y < CH; y += 18) for (let x = -((y / 18) % 2) * 12; x < CW; x += 24) { t.fillStyle = shade(P.road, (R() - 0.5) * 0.3); t.fillRect(x + 1, y + 1, 22, 16); } });
      return;
    }
    // garden: box hedges flank a pale gravel drive with stone kerbs
    strokePaths(g, paths, TILE + 22, 'rgba(0,0,0,.35)');
    strokePaths(g, paths, TILE + 18, '#0a160e');
    strokePaths(g, paths, TILE + 15, P.hedge);
    masked(g, paths, TILE + 15, t => { t.fillStyle = '#244432'; for (let i = 0; i < 1400; i++) circle(t, R() * CW, R() * CH, 1.4 + R()); t.fillStyle = 'rgba(230,240,255,.4)'; for (let i = 0; i < 900; i++) t.fillRect(R() * CW, R() * CH, 1.2, 1.2); });
    strokePaths(g, paths, TILE + 1, P.edge);
    strokePaths(g, paths, TILE - 4, P.road);
    masked(g, paths, TILE - 4, t => { for (let i = 0; i < 5000; i++) { t.fillStyle = shade(P.road, (R() - 0.5) * 0.45); t.fillRect(R() * CW, R() * CH, 1.4, 1.2); } t.fillStyle = 'rgba(235,240,250,.18)'; for (let i = 0; i < 800; i++) t.fillRect(R() * CW, R() * CH, 1, 1); });
    for (const sd of [-1, 1]) { // wheel tracks of the carriages
      g.strokeStyle = 'rgba(40,36,30,.22)'; g.lineWidth = 2; g.beginPath();
      for (const pp of paths) { let first = true; for (let d = 0; d <= pp.len; d += 8) { const p = pos(pp, d), q = pos(pp, Math.min(pp.len, d + 2)), dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1; const x = p.x - dy / L * sd * 7, y = p.y + dx / L * sd * 7; if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y); } }
      g.stroke();
    }
  }
  function roadDragon(g, R, P, paths, sub, pos) {
    strokePaths(g, paths, TILE + 8, 'rgba(0,0,0,.35)');
    strokePaths(g, paths, TILE - 1, P.edge);
    strokePaths(g, paths, TILE - 7, P.road);
    masked(g, paths, TILE - 6, t => {
      for (let i = 0; i < 260; i++) { const r = 3 + R() * 6; t.fillStyle = shade(P.road, (R() - 0.5) * 0.35); ellipse(t, R() * CW, R() * CH, r, r * 0.6, R() * 3); }
      t.fillStyle = 'rgba(15,10,8,.4)'; for (let i = 0; i < 60; i++) { const r = 10 + R() * 18; t.globalAlpha = 0.3; t.drawImage(blob('#0a0604'), R() * CW - r, R() * CH - r * 0.6, r * 2, r * 1.2); }
      t.globalAlpha = 1;
    });
    // claw tracks along the road
    for (const pp of paths) for (let d = 30; d < pp.len - 20; d += 46 + R() * 30) {
      const p = pos(pp, d), q = pos(pp, d + 2), a = Math.atan2(q.y - p.y, q.x - p.x), o = (R() - 0.5) * 16;
      const x = p.x - Math.sin(a) * o, y = p.y + Math.cos(a) * o;
      g.strokeStyle = 'rgba(15,10,6,.5)'; g.lineWidth = 1.2;
      for (let k = -1; k <= 1; k++) line(g, x + Math.cos(a + k * 0.35) * 2, y + Math.sin(a + k * 0.35) * 2, x + Math.cos(a + k * 0.35) * 7, y + Math.sin(a + k * 0.35) * 7);
    }
    if (sub === 'mine') { // mine rails along the road
      for (const sd of [-1, 1]) {
        g.strokeStyle = '#1a1612'; g.lineWidth = 3; g.beginPath();
        for (const pp of paths) { let first = true; for (let d = 0; d <= pp.len; d += 6) { const p = pos(pp, d), q = pos(pp, Math.min(pp.len, d + 2)), dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1; const x = p.x - dy / L * sd * 8, y = p.y + dx / L * sd * 8; if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y); } }
        g.stroke(); g.strokeStyle = 'rgba(190,190,200,.45)'; g.lineWidth = 1; g.stroke();
      }
      for (const pp of paths) for (let d = 0; d < pp.len; d += 12) { const p = pos(pp, d), q = pos(pp, Math.min(pp.len, d + 2)), dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1; g.strokeStyle = 'rgba(60,40,24,.7)'; g.lineWidth = 3; line(g, p.x - dy / L * 11, p.y + dx / L * 11, p.x + dy / L * 11, p.y - dx / L * 11); }
    }
  }

  /* ================= pools (map.water) and rifts (map.chasm) ================= */
  function poolMinistry(g, R, x0, y0, w, h) {
    g.fillStyle = '#2a2414'; rrect(g, x0 - 7, y0 - 7, w + 14, h + 14, 12); g.fill();
    g.fillStyle = '#b08a3a'; rrect(g, x0 - 5, y0 - 5, w + 10, h + 10, 10); g.fill(); g.fillStyle = '#e8c870'; rrect(g, x0 - 5, y0 - 5, w + 10, 3, 2); g.fill();
    const wg = g.createLinearGradient(0, y0, 0, y0 + h); wg.addColorStop(0, '#1a3a52'); wg.addColorStop(1, '#081826');
    g.fillStyle = wg; rrect(g, x0, y0, w, h, 8); g.fill();
    g.fillStyle = 'rgba(255,215,120,.5)'; for (let i = 0; i < w * h / 500; i++) circle(g, x0 + 6 + R() * (w - 12), y0 + 6 + R() * (h - 12), 0.9); // coins thrown in
    return { x:x0, y:y0, w, h, r:8 };
  }
  function pondIce(g, R, x0, y0, w, h) { // a frozen ornamental pond with a stone rim and a dusting of snow
    g.fillStyle = '#3a3a38'; rrect(g, x0 - 7, y0 - 7, w + 14, h + 14, 14); g.fill();
    g.fillStyle = '#6a6a66'; rrect(g, x0 - 5, y0 - 5, w + 10, h + 10, 12); g.fill();
    g.fillStyle = 'rgba(235,240,250,.5)'; rrect(g, x0 - 5, y0 - 5, w + 10, 3, 2); g.fill();
    const ig = g.createLinearGradient(x0, y0, x0 + w, y0 + h); ig.addColorStop(0, '#9ab8cc'); ig.addColorStop(1, '#5a7a90');
    g.fillStyle = ig; rrect(g, x0, y0, w, h, 10); g.fill();
    g.save(); rrect(g, x0, y0, w, h, 10); g.clip();
    g.fillStyle = 'rgba(255,255,255,.25)'; for (let i = 0; i < 5; i++) { const r = 14 + R() * 24; g.drawImage(blob('#ffffff'), x0 + R() * w - r, y0 + R() * h - r * 0.5, r * 2, r); }
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 0.8; // cracks
    for (let i = 0; i < 5; i++) { let x = x0 + R() * w, y = y0 + R() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 30; y += (R() - 0.5) * 16; g.lineTo(x, y); } g.stroke(); }
    g.fillStyle = 'rgba(20,40,60,.3)'; ellipse(g, x0 + w * 0.6, y0 + h * 0.55, w * 0.2, h * 0.16); // dark water under thin ice
    g.restore();
    return { x:x0, y:y0, w, h, r:10 };
  }
  function poolLava(g, R, x0, y0, w, h, B) {
    g.fillStyle = '#16120f'; rrect(g, x0 - 8, y0 - 8, w + 16, h + 16, 16); g.fill();
    for (let i = 0; i < (w + h) / 5; i++) { const a = R() * TAU; g.fillStyle = R() < 0.5 ? '#2a2420' : '#1e1a16'; ellipse(g, x0 + w / 2 + Math.cos(a) * (w / 2 + 6), y0 + h / 2 + Math.sin(a) * (h / 2 + 6), 3 + R() * 4, 2 + R() * 3); }
    const lg = g.createRadialGradient(x0 + w / 2, y0 + h / 2, 4, x0 + w / 2, y0 + h / 2, Math.max(w, h) * 0.65);
    lg.addColorStop(0, '#ffd060'); lg.addColorStop(0.45, '#ff7a1a'); lg.addColorStop(1, '#8a1a06');
    g.fillStyle = lg; rrect(g, x0, y0, w, h, 14); g.fill();
    g.save(); rrect(g, x0, y0, w, h, 14); g.clip();
    for (let i = 0; i < w * h / 380; i++) { g.fillStyle = R() < 0.5 ? 'rgba(40,16,8,.75)' : 'rgba(70,24,8,.6)'; const cx = x0 + R() * w, cy = y0 + R() * h, r = 4 + R() * 9; poly(g, [[cx - r, cy], [cx - r * 0.3, cy - r * 0.6], [cx + r * 0.8, cy - r * 0.4], [cx + r, cy + r * 0.3], [cx, cy + r * 0.6]]); } // crust plates
    g.restore();
    for (let i = 0; i < Math.max(1, Math.round(w * h / 4000)); i++) B.glowSpots.push({ x:x0 + w * (0.25 + R() * 0.5), y:y0 + h * (0.25 + R() * 0.5), r:Math.min(70, 26 + Math.max(w, h) * 0.3), col:'rgba(255,120,30,.85)', ph:R() * 10 });
    return { x:x0, y:y0, w, h, r:14 };
  }
  function rift(g, R, set, lava, B) {
    const c = newCanvas(CW, CH), q = c.getContext('2d');
    for (const k of set) { const [x, y] = k.split(',').map(Number); q.fillStyle = '#000'; q.fillRect(x * TILE - 1, y * TILE - 1, TILE + 2, TILE + 2); for (let i = 0; i < 4; i++) ellipse(q, x * TILE + R() * TILE, y * TILE + (R() < 0.5 ? 0 : TILE), 5 + R() * 6, 3 + R() * 4); }
    q.globalCompositeOperation = 'source-in';
    const dg = q.createLinearGradient(0, 0, 0, CH); dg.addColorStop(0, '#08080c'); dg.addColorStop(1, '#020203'); q.fillStyle = dg; q.fillRect(0, 0, CW, CH);
    q.globalCompositeOperation = 'source-atop';
    if (lava) for (const k of set) { const [x, y] = k.split(',').map(Number); q.globalAlpha = 0.35 + R() * 0.25; q.drawImage(blob('#ff5a10'), x * TILE - 10, y * TILE + 4, TILE + 20, TILE - 8); }
    else for (const k of set) { const [x, y] = k.split(',').map(Number); if (R() < 0.4) { q.globalAlpha = 0.15; q.drawImage(blob('#5a7ad8'), x * TILE - 10, y * TILE, TILE + 20, TILE); } }
    q.globalAlpha = 1; q.globalCompositeOperation = 'source-over';
    g.drawImage(c, 0, 0);
    if (lava) { let n = 0; for (const k of set) { if (n++ % 3) continue; const [x, y] = k.split(',').map(Number); B.glowSpots.push({ x:x * TILE + TILE / 2, y:y * TILE + TILE / 2, r:40, col:'rgba(255,100,20,.8)', ph:R() * 10 }); } }
  }

  /* ================= the background ================= */
  function buildBackground(B, api) {
    const pos = (api && api.posAtPath) || posAtPath;
    const m = B.map, th = m.theme, sub = subOf(m), P = Object.assign({}, PALS[th + '/' + sub]);
    if (m.grass && m.grass[0]) P.g0 = m.grass[0];
    if (m.grass && m.grass[1]) P.g1 = m.grass[1];
    if (m.road) P.road = m.road;
    const c = newCanvas(CW, CH), g = c.getContext('2d');
    const R = rng(hashStr((m.name || '') + '/' + th + '/' + sub) ^ 0x5bd1e995);
    const path = B.path, tiles = path.tiles, paths = B.paths || [path];
    B.blocked = new Set();
    B.torches = []; B.decor = []; B.lamps = []; B.candles = []; B.fires = []; B.chimneys = []; B.houseGlow = [];
    B.puddles = []; B.glowSpots = []; B.channels = []; B.crossings = []; B.fountainFx = null; B.willowGeo = null; B.railY = null;
    B.torchGreen = false; B.water = [];
    const rectTiles = (r, fn) => { for (let y = r[1]; y < r[1] + r[3]; y++) for (let x = r[0]; x < r[0] + r[2]; x++) fn(x, y); };
    const freeTile = key => !tiles.has(key) && !B.blocked.has(key) && !(B.spots && B.spots.has(key));

    // ----- ground -----
    if (th === 'ministry') groundMinistry(g, R, P, sub); else if (th === 'manor') groundManor(g, R, P, sub); else groundDragon(g, R, P, sub);
    if (api && api.snapGround) api.snapGround(B, c); // the bare ground for the wide-stage side strips
    // per-frame life drawn by art.js (medium / high quality): dust motes in the lit halls; snow and embers come from ambient()
    B.lifeKind = th === 'ministry' || (th === 'manor' && sub !== 'garden') ? 'dust' : null;
    B.lifeCol = sub === 'mysteries' ? '#a8c4ff' : sub === 'cellar' ? '#c8d8c0' : '#ffe6b0';

    // ----- pools -----
    for (const r of m.water || []) {
      rectTiles(r, (x, y) => { if (!tiles.has(x + ',' + y)) B.blocked.add(x + ',' + y); });
      const x0 = r[0] * TILE, y0 = r[1] * TILE, w = r[2] * TILE, h = r[3] * TILE;
      if (th === 'ministry') B.water.push(poolMinistry(g, R, x0, y0, w, h)); // real water: art.js animates the shimmer
      else if (th === 'manor') pondIce(g, R, x0, y0, w, h);
      else poolLava(g, R, x0, y0, w, h, B);
    }
    // ----- rifts -----
    if (m.chasm && m.chasm.length) {
      const set = new Set(); for (const r of m.chasm) rectTiles(r, (x, y) => set.add(x + ',' + y));
      for (const k of set) if (!tiles.has(k)) B.blocked.add(k);
      rift(g, R, set, th === 'dragon', B);
    }
    // ----- road -----
    if (th === 'ministry') roadMinistry(g, R, P, paths, sub); else if (th === 'manor') roadManor(g, R, P, paths, sub, pos); else roadDragon(g, R, P, paths, sub, pos);
    if (th === 'manor' && sub === 'cellar') for (let i = 0; i < 9; i++) { // puddles (art.js adds a moving glint)
      const pp = paths[i % paths.length], p = pos(pp, R() * pp.len), rx = 6 + R() * 8, ry = rx * 0.45, x = p.x + (R() - 0.5) * 16, y = p.y + (R() - 0.5) * 12;
      g.fillStyle = 'rgba(20,30,34,.65)'; ellipse(g, x, y, rx, ry); g.fillStyle = 'rgba(140,170,190,.18)'; ellipse(g, x - rx * 0.2, y - ry * 0.2, rx * 0.6, ry * 0.5);
      B.puddles.push({ x, y, rx, ry });
    }

    // ----- lights along the road (never on a build spot) -----
    const along = (step, fn) => {
      for (const pp of paths) for (let d = pp.i ? 50 : 60; d < pp.len - (pp.i ? 260 : 40); d += step + R() * 60) {
        const p = pos(pp, d), q = pos(pp, d + 2), dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1, sd = R() < 0.5 ? -1 : 1;
        const tx = p.x - dy / L * sd * (TILE / 2 + 4), ty = p.y + dx / L * sd * (TILE / 2 + 4), key = Math.floor(tx / TILE) + ',' + Math.floor(ty / TILE);
        if (!freeTile(key) || tx < 10 || tx > CW - 60 || ty < 20 || ty > CH - 5) continue;
        fn(tx, ty);
      }
    };
    if (th === 'ministry' && sub === 'mysteries') along(130, (x, y) => { // blue-flamed sconces on brackets
      const s = spr('sconce', 14, 26, 7, 22, q => { q.fillStyle = '#1a1c24'; q.fillRect(-1, -14, 2, 14); q.fillRect(-4, -16, 8, 2.4); q.fillStyle = '#9ac0ff'; ellipse(q, 0, -19, 1.6, 3); q.fillStyle = '#e8f0ff'; ellipse(q, 0, -18.4, 0.8, 1.4); });
      g.drawImage(s.c, x - s.ox, y - s.oy); B.glowSpots.push({ x, y:y - 19, r:34, col:'rgba(90,140,255,.9)', ph:R() * 10 });
    });
    if (th === 'manor' && sub === 'garden') along(150, (x, y) => { B.decor.push({ kind:'sprite', x, y, spr:DECOR.lantern(0) }); B.lamps.push({ x, y:y - 39, ph:R() * 10 }); });
    if (th === 'manor' && sub !== 'garden') along(160, (x, y) => { const s = DECOR.candelabra(0); g.drawImage(s.c, x - s.ox, y - s.oy); B.glowSpots.push({ x, y:y - 48, r:24, col:'rgba(255,200,110,.85)', ph:R() * 10 }); });
    if (th === 'dragon') along(170, (x, y) => { const s = DECOR.brazier(0); g.drawImage(s.c, x - s.ox, y - s.oy); B.fires.push({ x, y:y - 18, s:0.7, ph:R() * 10 }); });

    // ----- decor on tiles not next to the road -----
    const nearRoad = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (tiles.has((x + dx) + ',' + (y + dy))) return true; return false; };
    const list = (m.decor && m.decor.length ? m.decor : DEFAULT_DECOR[th + '/' + sub] || ['boulder']).filter(k => DECOR[k] || k === 'pine' || k === 'memos');
    const tall = new Set(['fireplace', 'lift', 'gstatue', 'shelf', 'clock', 'belljar', 'mpillar', 'arch', 'topiary', 'mstatue', 'lantern', 'portrait', 'candelabra', 'cell', 'chains', 'crag', 'tent', 'stake']);
    const baked = [];
    for (let y = 0; y < 15; y++) for (let x = 0; x < 24; x++) {
      const key = x + ',' + y;
      if (!freeTile(key) || nearRoad(x, y) || x >= 22) continue;
      const edge = x === 0 || y === 0 || y === 14;
      if (R() >= (edge ? (m.decorEdge || 0) : (m.decorRate || 0))) continue;
      B.blocked.add(key);
      const kind = list[Math.floor(R() * list.length)] || 'boulder';
      const cx = x * TILE + TILE / 2 + (R() - 0.5) * 10, cy = y * TILE + TILE - 6;
      if (kind === 'pine') { B.decor.push({ kind:'pine', x:cx, y:cy, s:0.85 + R() * 0.35, seed:Math.floor(R() * 1e9), ph:R() * 10 }); continue; }
      if (kind === 'memos') { baked.push({ kind, x:cx, y:cy }); continue; }
      const s = DECOR[kind](Math.floor(R() * 3));
      if (tall.has(kind) || kind === 'peacock') B.decor.push({ kind:'sprite', x:cx, y:cy, spr:s }); else baked.push({ kind, x:cx, y:cy, s });
      for (const Lt of DECOR_LIGHT[kind] || []) {
        if (Lt.t === 'lamp') B.lamps.push({ x:cx + Lt.dx, y:cy + Lt.dy, ph:R() * 10 });
        else if (Lt.t === 'fire') B.fires.push({ x:cx + Lt.dx, y:cy + Lt.dy, s:Lt.s || 0.8, ph:R() * 10 });
        else B.glowSpots.push({ x:cx + Lt.dx, y:cy + Lt.dy, r:Lt.r, col:Lt.col, ph:R() * 10 });
      }
    }
    for (const b of baked) {
      if (b.kind === 'memos') { g.fillStyle = '#d8d0b8'; for (let i = 0; i < 4; i++) { const px = b.x + (R() - 0.5) * 26, py = b.y - 4 + (R() - 0.5) * 16, a = R() * TAU; g.save(); g.translate(px, py); g.rotate(a); poly(g, [[-4, 0], [4, -1.5], [-3, 2]]); g.restore(); } continue; }
      g.drawImage(b.s.c, b.x - b.s.ox, b.y - b.s.oy);
    }
    // Scattered small details: bones / scattered eggshells (dragon), fallen leaves in snow (manor garden)
    if (th === 'dragon') for (let i = 0; i < 10; i++) { const x = 20 + R() * (CW - 120), y = 20 + R() * (CH - 40), k = Math.floor(x / TILE) + ',' + Math.floor(y / TILE); if (tiles.has(k)) continue; const s = DECOR.bones(Math.floor(R() * 2)); g.globalAlpha = 0.85; g.drawImage(s.c, x - s.ox, y - s.oy); g.globalAlpha = 1; }
    if (th === 'dragon') for (let i = 0; i < 7; i++) { // glowing ember cracks
      let x = R() * (CW - 100), y = R() * CH; const k = Math.floor(x / TILE) + ',' + Math.floor(y / TILE); if (tiles.has(k)) continue;
      g.strokeStyle = 'rgba(255,110,30,.55)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y); for (let n = 0; n < 5; n++) { x += (R() - 0.5) * 20; y += (R() - 0.5) * 12; g.lineTo(x, y); } g.stroke();
      B.glowSpots.push({ x, y, r:16, col:'rgba(255,110,30,.6)', ph:R() * 10 });
    }

    // ----- lights of the goal building (static: they ride the existing lamp / fire / glow lists) -----
    const pe = path.pts[path.pts.length - 1], gx = CW - 4, gy = pe.y + 22;
    if (m.goal === 'ministry') { B.glowSpots.push({ x:gx - 56, y:gy - 26, r:46, col:'rgba(255,210,120,.8)', ph:1 }, { x:gx - 100, y:gy - 18, r:22, col:'rgba(70,255,130,.8)', ph:2 }, { x:gx - 12, y:gy - 18, r:22, col:'rgba(70,255,130,.8)', ph:3 }); }
    else if (m.goal === 'manor') { B.lamps.push({ x:gx - 84, y:gy - 38, ph:1 }, { x:gx - 28, y:gy - 38, ph:2 }); B.glowSpots.push({ x:gx - 56, y:gy - 70, r:20, col:'rgba(140,230,170,.6)', ph:3 }); }
    else if (m.goal === 'dragon') { B.fires.push({ x:gx - 76, y:gy - 54, s:0.8, ph:1 }, { x:gx - 16, y:gy - 54, s:0.8, ph:2 }); }

    // ----- vignette -----
    const vg = g.createRadialGradient(CW / 2, CH / 2, CH * 0.35, CW / 2, CH / 2, CH * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, sub === 'mysteries' || sub === 'cellar' ? 'rgba(0,0,0,.72)' : 'rgba(0,0,0,.52)');
    g.fillStyle = vg; g.fillRect(0, 0, CW, CH);
    return c;
  }
  const DEFAULT_DECOR = {
    'ministry/atrium':['fireplace', 'gstatue', 'mpillar'], 'ministry/office':['lift', 'desk', 'memos'], 'ministry/mysteries':['shelf', 'arch', 'mpillar'], 'ministry/timeroom':['clock', 'belljar', 'desk'],
    'manor/garden':['hedge', 'topiary', 'peacock', 'urn', 'mstatue'], 'manor/hall':['portrait', 'armchair', 'candelabra'], 'manor/cellar':['cell', 'chains', 'barrel'],
    'dragon/crags':['crag', 'pine', 'boulder'], 'dragon/nest':['nest', 'crag', 'bones'], 'dragon/arena':['stake', 'brazier', 'boulder'], 'dragon/mine':['cart', 'crag', 'boulder'],
  };

  // After art.js initBattle(B): no clouds / bats / owls indoors, no fish in ice or lava, a fog colour per theme.
  function afterInit(B) {
    const m = B.map, sub = subOf(m), indoor = indoorOf(m);
    if (indoor) { B.clouds = []; B.bats = null; B.owlT = null; }
    B.fishT = 1e9;
    B.grass = [];
    B.fogCol = m.theme === 'ministry' ? (sub === 'mysteries' ? '#7090d8' : sub === 'timeroom' ? '#e8d8a8' : '#a8c0e0') : m.theme === 'manor' ? (indoor ? '#a8c8b0' : '#dce8f4') : '#a89a8a';
    if (B.fog) for (const f of B.fog) f.a *= m.theme === 'dragon' ? 1.2 : indoor ? 0.6 : 1;
  }
  // Ambient particles (dt is already scaled by the quality): paper memos, blue motes, glitter, snow, embers and ash.
  function ambient(B, dt, add) {
    const m = B.map, sub = subOf(m), rnd = (a, b) => a + Math.random() * (b - a);
    if (m.theme === 'ministry') {
      if (sub === 'office' && Math.random() < dt * 0.6) add({ x:-10, y:rnd(30, CH - 60), vx:rnd(40, 70), vy:rnd(-6, 6), g:0, drag:0, life:16, max:16, size:2, rot:0, spin:0, color:'#e8e0c8', kind:'leaf' }); // a memo plane
      if (sub === 'mysteries' && Math.random() < dt * 2) add({ x:Math.random() * CW, y:Math.random() * CH, vx:rnd(-3, 3), vy:-rnd(2, 6), g:0, drag:0, life:4, max:4, size:1.2, color:'#8ab0ff', kind:'mote' });
      if (sub === 'timeroom' && Math.random() < dt * 4) add({ x:Math.random() * CW, y:Math.random() * CH, vx:rnd(-2, 2), vy:rnd(-4, 4), g:0, drag:0, life:2.2, max:2.2, size:1.2, color:'#ffe8a0', kind:'mote' });
      if (Math.random() < dt * 1.5) for (const s of B.glowSpots) if (s.col.indexOf('70,255,130') >= 0 && Math.random() < 0.3) add({ x:s.x + rnd(-6, 6), y:s.y + 6, vx:rnd(-4, 4), vy:-rnd(10, 22), g:0, drag:0.4, life:0.9, max:0.9, size:1.3, color:'#80ffb0', kind:'mote' }); // floo sparks
    } else if (m.theme === 'manor') {
      if (!indoorOf(m) && Math.random() < dt * 9) add({ x:rnd(-20, CW), y:-6, vx:rnd(-8, 14), vy:rnd(16, 28), g:0, drag:0, life:22, max:22, size:1.3, color:'#eef4ff', kind:'mote' }); // snow
      if (sub === 'hall' && Math.random() < dt * 1.5) add({ x:Math.random() * CW, y:Math.random() * CH, vx:rnd(-3, 3), vy:rnd(1, 4), g:0, drag:0, life:4, max:4, size:1, color:'#ffe0a0', kind:'mote' });
    } else {
      if (Math.random() < dt * 5) add({ x:Math.random() * CW, y:CH + 4, vx:rnd(-8, 8), vy:-rnd(18, 40), g:0, drag:0, life:6, max:6, size:1.4, color:Math.random() < 0.5 ? '#ff8a30' : '#ffc050', kind:'mote' }); // embers
      if (Math.random() < dt * 3) add({ x:rnd(-20, CW), y:-6, vx:rnd(4, 16), vy:rnd(8, 16), g:0, drag:0, life:14, max:14, size:2, rot:Math.random() * 3, spin:rnd(-2, 2), color:'#5a5450', kind:'leaf' }); // ash flakes
    }
  }

  /* ================= wide-stage side strips ================= */
  function sideStrip(g, B, x0, w, h, right) {
    const m = B.map, th = m.theme, sub = subOf(m), P = PALS[th + '/' + sub], R = rng(right ? 4242 : 2424);
    const base = (m.grass && m.grass[0]) || P.g0;
    // the level's own bare ground continues into the strip (art.js keeps a swatch of it); a flat tone if it is missing
    const swatch = typeof ART !== 'undefined' && ART.stripGround && ART.stripGround(g, B, x0, w, h, right);
    if (!swatch) { g.fillStyle = shade(base, -0.15); g.fillRect(x0, 0, w, h); }
    const foot = (x, y, rx) => { g.globalAlpha = 0.36; g.drawImage(blob('#000000'), x - rx + 4, y - rx * 0.3, rx * 2, rx * 0.6); g.globalAlpha = 1; }; // contact shadow
    if (th === 'ministry') { // the tiled floor continues, then a wall of fireplaces / shelves along the far side
      g.strokeStyle = rgba(P.seam, 0.3); g.lineWidth = 1; g.beginPath();
      for (let x = x0 - (x0 % TILE); x < x0 + w; x += TILE) { g.moveTo(x, 0); g.lineTo(x, h); }
      for (let y = 0; y < h; y += TILE) { g.moveTo(x0, y); g.lineTo(x0 + w, y); }
      if (!swatch) g.stroke();
      for (let y = 30; y < h; y += 110) { const k = sub === 'mysteries' ? 'shelf' : sub === 'office' ? 'lift' : sub === 'timeroom' ? 'clock' : 'fireplace'; const s = DECOR[k](Math.floor(R() * 3)); const x = right ? x0 + w - 30 : x0 + 30; if (x < x0 || x > x0 + w) continue; foot(x, y + 60, s.c.width * 0.35); g.drawImage(s.c, x - s.ox, y + 60 - s.oy); }
    } else {
      if (!swatch) for (let i = 0; i < w * h / 900; i++) { const r = 10 + R() * 26; g.globalAlpha = 0.3; g.drawImage(blob(R() < 0.5 ? shade(base, 0.1) : '#000000'), x0 + R() * w - r, R() * h - r * 0.6, r * 2, r * 1.2); }
      g.globalAlpha = 1;
      const kinds = th === 'manor' ? (sub === 'garden' ? ['hedge', 'topiary', 'urn'] : sub === 'hall' ? ['portrait', 'armchair'] : ['cell', 'barrel']) : ['crag', 'boulder', 'crag'];
      const n = Math.round(w * h / 9000);
      for (let i = 0; i < n; i++) { const x = right ? x0 + 70 + R() * Math.max(0, w - 80) : x0 + 10 + R() * Math.max(0, w - 80), y = 30 + R() * (h - 40); if (x < x0 + 8 || x > x0 + w - 8) continue; const s = DECOR[kinds[i % kinds.length]](i % 3); foot(x, y, s.c.width * 0.35); g.drawImage(s.c, x - s.ox, y - s.oy); }
      if (th === 'manor' && sub === 'garden') { g.fillStyle = 'rgba(225,235,250,.14)'; for (let i = 0; i < w * h / 60; i++) g.fillRect(x0 + R() * w, R() * h, 1, 1); }
    }
    const fade = g.createLinearGradient(right ? x0 : x0 + w, 0, right ? x0 + w : x0, 0); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = fade; g.fillRect(x0, 0, w, h);
  }

  /* ================= goal buildings ================= */
  // Static part cached per goal kind and hit state; the live bits (flames, banner, peacock tail) are drawn per frame.
  const goalCache = {};
  function goalStatic(kind, hit) {
    const key = kind + (hit ? 'H' : '');
    if (goalCache[key]) return goalCache[key];
    const W2 = 140, H2 = 130, ox = 136, oy = 112; // anchor (x, y) = (CW - 4, pe.y + 22)
    const s = makeSprite(W2, H2, ox, oy, g => GOAL_PAINT[kind](g, hit));
    return (goalCache[key] = s);
  }
  const GOAL_PAINT = {
    ministry(g, hit) { // the golden gates of the Atrium in a peacock-blue tiled wall, a gilded balcony above them
      const wall = hit ? '#4a2a30' : '#0e1c2c', tile = hit ? '#5a3238' : '#16304a';
      shadow(g, -56, 4, 62, 10);
      g.fillStyle = wall; g.fillRect(-114, -88, 112, 88);
      for (let r = 0; r < 11; r++) for (let i = 0; i < 14; i++) { g.fillStyle = (r + i) % 2 ? tile : shade(tile, -0.2); g.fillRect(-114 + i * 8 + 0.5, -88 + r * 8 + 0.5, 7, 7); }
      g.fillStyle = '#b08a3a'; g.fillRect(-116, -92, 116, 5); g.fillStyle = '#e8c870'; g.fillRect(-116, -92, 116, 1.5);
      const dx = -56;
      g.fillStyle = '#7a5e24'; g.beginPath(); g.moveTo(dx - 22, 0); g.lineTo(dx - 22, -30); g.arc(dx, -30, 22, Math.PI, 0); g.lineTo(dx + 22, 0); g.closePath(); g.fill();
      const lit = g.createLinearGradient(0, -50, 0, 0); lit.addColorStop(0, '#6a4a1a'); lit.addColorStop(1, '#e8b860'); // warm light behind the gates
      g.fillStyle = lit; g.beginPath(); g.moveTo(dx - 18, 0); g.lineTo(dx - 18, -30); g.arc(dx, -30, 18, Math.PI, 0); g.lineTo(dx + 18, 0); g.closePath(); g.fill();
      g.save(); g.clip();
      g.strokeStyle = '#f0d27a'; g.lineWidth = 1.6; for (let i = -16; i <= 16; i += 4) line(g, dx + i, -50, dx + i, 0);
      g.lineWidth = 0.9; for (let y = -46; y < 0; y += 8) for (let i = -18; i < 18; i += 8) { line(g, dx + i, y, dx + i + 4, y + 4); line(g, dx + i + 8, y, dx + i + 4, y + 4); }
      g.restore();
      g.strokeStyle = '#3a2a10'; g.lineWidth = 1; line(g, dx, -48, dx, 0);
      // the gilded balcony the hero stands on (top at y -50)
      g.fillStyle = '#5a4418'; g.fillRect(-90, -50, 80, 6); g.fillStyle = '#d8b45a'; g.fillRect(-90, -50, 80, 1.6);
      g.fillStyle = '#b08a3a'; for (let x = -88; x <= -12; x += 7) g.fillRect(x, -62, 1.6, 12); g.fillRect(-90, -63, 80, 2);
      g.fillStyle = 'rgba(0,0,0,.35)'; poly(g, [[-90, -44], [-10, -44], [-16, -38], [-84, -38]]);
      // two floo fireplaces in the wall
      for (const fx of [-100, -12]) { g.fillStyle = '#b08a3a'; g.fillRect(fx - 9, -30, 18, 30); g.fillStyle = '#05080a'; g.fillRect(fx - 6, -22, 12, 22); g.fillStyle = '#e8c870'; g.fillRect(fx - 10, -32, 20, 3); }
      // a gold medallion over the arch
      g.fillStyle = '#e8c870'; circle(g, dx, -76, 7); g.fillStyle = '#7a5e24'; circle(g, dx, -76, 5); g.strokeStyle = '#f0d27a'; g.lineWidth = 1.2; line(g, dx - 3, -73, dx + 3, -79);
    },
    manor(g, hit) { // the manor's dark stone front with a pillared portico and a balustraded balcony
      const stone = hit ? '#6a4a48' : '#3a3a40', dark = hit ? '#4a302e' : '#26262c';
      shadow(g, -58, 4, 64, 10);
      g.fillStyle = dark; g.fillRect(-118, -96, 116, 96);
      g.fillStyle = stone; for (let r = 0; r < 12; r++) for (let i = 0; i < 9; i++) { const bx = -118 + i * 13 + (r % 2) * 6.5; const l = Math.max(-118, bx), rr = Math.min(-2, bx + 12); if (rr - l > 2) g.fillRect(l + 0.6, -96 + r * 8 + 0.6, rr - l - 1.2, 7); }
      g.fillStyle = '#1a1a1e'; poly(g, [[-124, -96], [-60, -122], [4, -96]]); // gable roof
      g.fillStyle = 'rgba(255,255,255,.06)'; poly(g, [[-124, -96], [-60, -122], [-60, -96]]);
      for (const wx of [-104, -22]) { g.fillStyle = '#0a0c0a'; g.fillRect(wx - 6, -88, 12, 24); g.fillStyle = 'rgba(110,200,140,.35)'; g.fillRect(wx - 5, -87, 10, 22); g.fillStyle = '#26262c'; g.fillRect(wx - 0.6, -88, 1.2, 24); g.fillRect(wx - 6, -77, 12, 1.2); }
      g.fillStyle = '#0a0c0a'; g.beginPath(); g.arc(-56, -78, 6, 0, TAU); g.fill(); g.fillStyle = 'rgba(110,200,140,.4)'; g.beginPath(); g.arc(-56, -78, 5, 0, TAU); g.fill();
      // portico: four columns, the balcony slab at y -50 with a balustrade
      g.fillStyle = '#5a5a60'; for (const cx of [-92, -74, -38, -20]) { g.fillRect(cx - 3, -44, 6, 44); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(cx + 1, -44, 2, 44); g.fillStyle = '#5a5a60'; }
      g.fillStyle = '#6a6a70'; g.fillRect(-98, -50, 84, 6); g.fillStyle = '#8a8a90'; g.fillRect(-98, -50, 84, 1.5);
      g.fillStyle = '#5a5a60'; for (let x = -96; x <= -18; x += 6) { g.fillRect(x, -60, 2.4, 10); } g.fillRect(-98, -62, 84, 2.5);
      // double door with a silver serpent knocker
      g.fillStyle = hit ? '#4a2418' : '#1e140e'; g.beginPath(); g.moveTo(-68, 0); g.lineTo(-68, -28); g.arc(-56, -28, 12, Math.PI, 0); g.lineTo(-44, 0); g.closePath(); g.fill();
      g.strokeStyle = '#0a0806'; g.lineWidth = 0.8; line(g, -56, -40, -56, 0);
      g.strokeStyle = '#c0c4c8'; g.lineWidth = 1; g.beginPath(); g.arc(-56, -20, 2.4, 0, TAU); g.stroke(); g.beginPath(); g.moveTo(-58, -26); g.quadraticCurveTo(-54, -28, -56, -23); g.stroke();
      g.fillStyle = '#4a4a50'; g.fillRect(-72, -2, 32, 2); g.fillRect(-76, 0, 40, 2); // steps
      for (const lx of [-84, -28]) { g.fillStyle = '#141416'; g.fillRect(lx - 1, -40, 2, 6); g.fillRect(lx - 3.5, -40, 7, 1.6); g.fillStyle = '#ffd88a'; g.fillRect(lx - 2.5, -38, 5, 4); }
    },
    dragon(g, hit) { // the keepers' stockade on a rock: log palisade, a raised platform (hero), a tent and water barrels
      const wood = hit ? '#6a3a2a' : '#4a3422', dark = hit ? '#4a2418' : '#2e2016';
      shadow(g, -56, 4, 64, 10);
      g.fillStyle = '#26221f'; poly(g, [[-122, 0], [-110, -18], [-80, -24], [-30, -22], [-6, -14], [2, 0]]);
      g.fillStyle = '#34302c'; poly(g, [[-122, 0], [-110, -18], [-80, -24], [-70, 0]]);
      for (let i = 0; i < 15; i++) { const x = -116 + i * 7.6, h = 34 + ((i * 7) % 5) * 2; g.fillStyle = i % 2 ? wood : dark; g.fillRect(x, -18 - h, 7, h); g.fillStyle = shade(wood, -0.2); poly(g, [[x, -18 - h], [x + 3.5, -24 - h], [x + 7, -18 - h]]); }
      g.fillStyle = '#1a120c'; g.fillRect(-118, -38, 112, 2); g.fillRect(-118, -26, 112, 2);
      g.fillStyle = 'rgba(0,0,0,.35)'; for (let i = 0; i < 6; i++) ellipse(g, -100 + i * 17, -40 - (i % 2) * 8, 4, 2.4); // scorch on the logs
      // platform at y -50 on posts
      g.fillStyle = '#2a1c12'; for (const px of [-80, -48, -14]) g.fillRect(px - 2, -50, 4, 30);
      g.fillStyle = wood; g.fillRect(-84, -50, 74, 5); g.fillStyle = shade(wood, 0.2); g.fillRect(-84, -50, 74, 1.4);
      g.fillStyle = dark; for (const px of [-82, -46, -12]) g.fillRect(px - 1, -62, 2, 12); g.fillRect(-84, -61, 74, 2);
      // braziers on the platform corners (flames come from B.fires)
      for (const bx of [-76, -16]) { g.fillStyle = '#2a2a2e'; poly(g, [[bx - 5, -56], [bx + 5, -56], [bx + 3, -50], [bx - 3, -50]]); }
      // gate
      g.fillStyle = '#140e08'; g.fillRect(-64, -40, 18, 22);
      g.strokeStyle = '#2a2a2e'; g.lineWidth = 1.2; line(g, -64, -34, -46, -34); line(g, -64, -24, -46, -24);
      // a pennant pole
      g.strokeStyle = '#1a120c'; g.lineWidth = 1.4; line(g, -48, -62, -48, -96);
    },
  };
  function drawGoal(g, B, time) {
    const pe = B.path.pts[B.path.pts.length - 1], x = CW - 4, y = pe.y + 22, kind = B.map.goal, hit = B.castleFlash > 0;
    const s = goalStatic(kind, hit);
    g.drawImage(s.c, x - s.ox, y - s.oy);
    if (kind === 'ministry') { // glitter drifting through the gates
      g.fillStyle = 'rgba(255,230,160,.7)';
      for (let i = 0; i < 5; i++) { const u = (time * 0.3 + i * 0.2) % 1; circle(g, x - 56 + Math.sin(time + i * 2) * 12, y - 4 - u * 44, 0.8); }
    } else if (kind === 'manor') { // a white peacock struts on the steps
      const px = x - 100 + Math.sin(time * 0.4) * 6, py = y + 2, d = DECOR.peacock(0);
      g.save(); if (Math.cos(time * 0.4) < 0) { g.translate(px * 2, 0); g.scale(-1, 1); } g.drawImage(d.c, px - d.ox, py - d.oy); g.restore();
    } else if (kind === 'dragon') { // the pennant snaps in the hot wind
      const fx = x - 48, fy = y - 96;
      g.fillStyle = hit ? '#c84a2a' : '#8a1a1a'; g.beginPath(); g.moveTo(fx, fy);
      for (let i = 0; i <= 6; i++) g.lineTo(fx + i * 3, fy + Math.sin(time * 7 + i) * 1.4 + i * 0.4);
      g.lineTo(fx, fy + 8); g.closePath(); g.fill();
    }
    if ((B.castleHpFrac == null ? 1 : B.castleHpFrac) < 0.5) { g.fillStyle = 'rgba(20,14,10,.35)'; ellipse(g, x - 40, y - 60, 30, 10); }
  }

  /* ================= enemy figures ================= */
  // Each draws in logical units, feet at (0, 0), facing +x. G = glow function (art.js glow while the atlas records).
  // Melee strike pose of a blocked enemy (same timing as art.js meleePhase): wind 0..1 pulling back, hit 0..1 the release
  function strikePose(e, time) {
    if (!(e.blocked > 0) || e.stun > 0 || e.dead) return { wind:0, hit:0 };
    const q = (time * (e.def && e.def.boss ? 1 : 1.3) + (e.seed || 0) * 0.37) % 1;
    return { wind:q < 0.55 ? q / 0.55 : q < 0.68 ? 1 - (q - 0.55) / 0.13 : 0, hit:q >= 0.55 && q < 0.8 ? Math.sin((q - 0.55) / 0.25 * Math.PI) : 0 };
  }
  function legs(g, ph, color, spread) { const sw = Math.sin(ph) * 3; g.strokeStyle = color; g.lineWidth = 2.3; g.lineCap = 'round'; line(g, -spread, -7, -spread + sw, 0); line(g, spread, -7, spread - sw, 0); }

  // Lucius Malfoy: long platinum hair, black robes with a silver clasp, the serpent-headed cane (his wand hides in it).
  function lucius(g, e, ph, time, G) {
    const cast = e.castT > 0, wind = !cast && !!e.cursePend, sp = strikePose(e, time), bob = -Math.abs(Math.cos(ph)) * 1.1, sw = Math.sin(ph), sd = e.seed || 0;
    g.save(); g.scale(1.22, 1.22); g.translate(0, -3); g.rotate(wind ? -0.06 : cast ? 0.06 : -sp.wind * 0.06 + sp.hit * 0.1); g.translate(0, 3); // draws himself up, then leans in
    legs(g, ph, '#0e0e12', 2.2);
    g.fillStyle = '#08080b'; // the cloak behind, billowing
    g.beginPath(); g.moveTo(-5, -23 + bob); g.quadraticCurveTo(-13, -12 + Math.sin(time * 5 + sd) * 1.5, -15, -1);
    for (let i = 0; i <= 8; i++) g.lineTo(-15 + i * 2.6, -1 + (i % 2 ? 1.6 : 0) + Math.sin(time * 7 + i + sd) * 0.7);
    g.lineTo(6, -20 + bob); g.closePath(); g.fill();
    g.strokeStyle = '#0a0a0e'; g.lineWidth = 2.8; g.lineCap = 'round'; line(g, -1, -19 + bob, -4 - sw * 2.2, -11 + bob); // back arm
    g.fillStyle = '#17161d'; // robe
    g.beginPath(); g.moveTo(-5, -23 + bob); g.quadraticCurveTo(-9, -11, -10, -1); g.lineTo(9, -1); g.quadraticCurveTo(8, -11, 5, -23 + bob); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.4)'; poly(g, [[1.5, -22 + bob], [5, -23 + bob], [9, -1], [4, -1]]);
    g.fillStyle = 'rgba(90,120,100,.22)'; poly(g, [[-5, -23 + bob], [-2, -22 + bob], [-6, -1], [-10, -1]]); // dark green lining catching light
    g.strokeStyle = '#b8bcc4'; g.lineWidth = 0.6; line(g, 0.6, -22 + bob, 1.8, -1.5); // silver trim down the front
    g.fillStyle = '#c8ccd4'; circle(g, 0.4, -22.2 + bob, 1.1); // the silver clasp
    const hy = -28.8 + bob;
    g.fillStyle = '#e4dccc'; // long platinum hair falling down the back
    g.beginPath(); g.moveTo(-3.8, hy - 3); g.quadraticCurveTo(-6.4, hy + 6, -5.4, hy + 13); g.lineTo(-1.8, hy + 11); g.quadraticCurveTo(-2, hy + 4, 0, hy - 2); g.closePath(); g.fill();
    g.fillStyle = '#efe8dc'; ellipse(g, 1, hy, 3.4, 4.6); // pale, pointed face
    g.fillStyle = 'rgba(0,0,0,.15)'; g.beginPath(); g.ellipse(1, hy, 3.4, 4.6, 0, Math.PI / 2, Math.PI * 1.5); g.fill();
    g.fillStyle = '#f2ecd8'; g.beginPath(); g.ellipse(0.2, hy - 2.6, 4, 2.6, 0, Math.PI, TAU); g.fill(); g.fillRect(-3.8, hy - 2.6, 2.2, 5); // hair parted, framing the face
    g.fillStyle = '#5a6a7a'; circle(g, 2.7, hy - 0.6, 0.55); circle(g, 0.7, hy - 0.6, 0.55); // cold grey eyes
    g.strokeStyle = '#8a7a6a'; g.lineWidth = 0.5; line(g, 1.2, hy + 2.6, 3.2, hy + 2.3); // thin sneer
    if (wind) { // sliding the wand out of the cane: cane held level in the off-hand, the wand hand pulled back and up
      g.strokeStyle = '#141018'; g.lineWidth = 2.8; line(g, 2.5, -21 + bob, 3, -31 + bob);
      g.fillStyle = '#efe8dc'; circle(g, 3, -31 + bob, 1.2);
      g.strokeStyle = '#1a1210'; g.lineWidth = 1; line(g, 3, -31 + bob, 0, -37 + bob);
      G(g, 0, -37 + bob, 6 + Math.sin(time * 12) * 1.5, 'rgba(120,255,150,.9)', 0.7);
      g.strokeStyle = '#0a0a0c'; g.lineWidth = 1.3; line(g, -3, -16 + bob, 9, -17 + bob); // the empty cane
      g.fillStyle = '#c8ccd4'; ellipse(g, 9.6, -17.2 + bob, 1.8, 1.2); g.fillStyle = '#1a6a3a'; circle(g, 10.4, -17.4 + bob, 0.45);
    } else if (cast) { // drawn the wand from the cane, the cane in the other hand
      g.strokeStyle = '#141018'; g.lineWidth = 2.8; line(g, 2.5, -21 + bob, 9, -32 + bob);
      g.fillStyle = '#efe8dc'; circle(g, 9, -32 + bob, 1.2);
      g.strokeStyle = '#1a1210'; g.lineWidth = 1; line(g, 9, -32 + bob, 14, -39 + bob);
      G(g, 14, -39 + bob, 12, 'rgba(120,255,150,.95)', 0.9);
      g.strokeStyle = '#0a0a0c'; g.lineWidth = 1.2; line(g, -4, -10 + bob, -6, 0);
    } else if (sp.wind + sp.hit > 0) { // the cane swung like a club: raised behind, then the silver serpent head cracks down
      const a = -2.2 * sp.wind + 1.2 * sp.hit, hx = 6 - sp.wind * 3 + sp.hit * 2, hy = -20 + bob - sp.wind * 6;
      g.strokeStyle = '#141018'; g.lineWidth = 2.8; line(g, 2.5, -21 + bob, hx, hy);
      g.fillStyle = '#efe8dc'; circle(g, hx, hy, 1.2);
      const ex = hx + Math.cos(a) * 13, ey = hy + Math.sin(a) * 13;
      g.strokeStyle = '#0a0a0c'; g.lineWidth = 1.3; line(g, hx, hy, ex, ey);
      g.fillStyle = '#c8ccd4'; circle(g, ex, ey, 1.5); g.fillStyle = '#1a6a3a'; circle(g, ex + 0.6, ey - 0.3, 0.45);
      if (sp.hit > 0.3) { g.strokeStyle = 'rgba(220,225,235,' + (sp.hit * 0.5).toFixed(3) + ')'; g.lineWidth = 0.8; g.beginPath(); g.arc(hx, hy, 13, a - 1.1, a); g.stroke(); } // the swing smear
    } else { // walking with the cane planted ahead
      const cx = 9 + sw * 1.2;
      g.strokeStyle = '#141018'; g.lineWidth = 2.8; line(g, 2.5, -21 + bob, 7, -15 + bob);
      g.fillStyle = '#efe8dc'; circle(g, 7.2, -15 + bob, 1.2);
      g.strokeStyle = '#0a0a0c'; g.lineWidth = 1.3; line(g, 7.4, -15 + bob, cx, 0);
      g.fillStyle = '#c8ccd4'; ellipse(g, 7.6, -16.6 + bob, 1.8, 1.2); g.fillStyle = '#1a6a3a'; circle(g, 8.4, -16.8 + bob, 0.45); // silver serpent head
      G(g, 8.4, -16.8 + bob, 3, 'rgba(120,255,150,.8)', 0.3 + Math.sin(time * 4 + sd) * 0.15);
    }
    g.restore();
  }

  // The Hungarian Horntail (Magyar mennydörgő): black scales, bronze horns and tail spikes, yellow eyes; breathes fire
  // while e.castT / e.breathT > 0. Big: about 150 x 80 logical units.
  const hornPts = [];
  function mennydorgo(g, e, ph, time, G) {
    const sd = e.seed || 0, breath = (e.breathT > 0 || e.castT > 0), sp = breath ? { wind:0, hit:0 } : strikePose(e, time), step = ph * 0.9, bob = -Math.abs(Math.sin(step)) * 1.4;
    const scale = '#17161a', scale2 = '#26242a', belly = '#5e4e34', bronze = '#a8824a';
    g.save(); g.scale(1.05, 1.05); g.lineCap = 'round'; g.lineJoin = 'round';
    // tail: a wave from the hips, bronze spikes along it
    const N = 14;
    for (let i = 0; i <= N; i++) { const u = i / N, p = hornPts[i] || (hornPts[i] = [0, 0, 0]); p[0] = -24 - u * 58; p[1] = -26 + u * 18 + Math.sin(time * 2.2 + sd - u * 4) * 5 * u * (1 - sp.wind) - (sp.wind * 40 - sp.hit * 18) * u * u; p[2] = 7 * (1 - u) + 1.2; p[0] += sp.hit * 40 * u * u * u; } // the tail curls up, then lashes over
    for (const [col, add] of [['#08080a', 2], [scale, 0]]) { g.strokeStyle = col; for (let i = 1; i <= N; i++) { g.lineWidth = hornPts[i][2] * 2 + add; line(g, hornPts[i - 1][0], hornPts[i - 1][1] + bob, hornPts[i][0], hornPts[i][1] + bob); } }
    g.fillStyle = bronze; for (let i = 1; i < N; i += 2) { const [x, y, w] = hornPts[i]; poly(g, [[x - 2, y - w + bob], [x + 2.5, y - w - 5 - w * 0.4 + bob], [x + 3, y - w + 1 + bob]]); }
    const tip = hornPts[N]; poly(g, [[tip[0] + 2, tip[1] - 3 + bob], [tip[0] - 7, tip[1] - 1 + bob], [tip[0] + 2, tip[1] + 3 + bob]]);
    // far legs
    const leg = (hx, phase, col, front) => {
      const k = Math.sin(phase), lift = Math.max(0, Math.cos(phase)) * 4;
      g.strokeStyle = col; g.lineWidth = 6; g.beginPath(); g.moveTo(hx, -24 + bob); g.lineTo(hx + k * 4 + (front ? 2 : -3), -12 - lift * 0.5); g.lineTo(hx + k * 7, -lift); g.stroke();
      g.fillStyle = col; ellipse(g, hx + k * 7 + 2, -lift, 4, 1.8); g.fillStyle = '#d8ccb0'; for (let c = 0; c < 3; c++) circle(g, hx + k * 7 + 4 + c * 1.4, -lift + 0.6, 0.6);
    };
    leg(16, step + Math.PI, '#0e0d10', true); leg(-18, step, '#0e0d10', false);
    // far wing (raised)
    const flap = Math.sin(time * 1.6 + sd) * 0.5 + 0.5, wingUp = breath ? 1 : 0.35 + flap * 0.4;
    const wing = (sx, sy, far) => {
      const tx = sx - 40, ty = sy - 22 - wingUp * 26, mx = sx - 10, my = sy - 34 - wingUp * 30;
      g.fillStyle = far ? '#100f12' : '#1e1c22';
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(mx, my); g.lineTo(tx, ty);
      for (let i = 1; i <= 4; i++) { const u = i / 4; g.quadraticCurveTo(tx + (sx - tx) * (u - 0.12) - 2, ty + (sy - ty) * (u - 0.12) + 12, tx + (sx + 6 - tx) * u, ty + (sy + 4 - ty) * u + 2); }
      g.closePath(); g.fill();
      g.strokeStyle = far ? '#08080a' : '#2e2c34'; g.lineWidth = 1.6; line(g, sx, sy, mx, my); line(g, mx, my, tx, ty);
      g.lineWidth = 0.8; for (let i = 1; i <= 3; i++) { const u = i / 4; line(g, mx, my, tx + (sx + 6 - tx) * u, ty + (sy + 4 - ty) * u + 2); }
      g.fillStyle = bronze; poly(g, [[mx, my], [mx - 2, my - 5], [mx + 2, my - 1]]);
    };
    wing(4, -36 + bob, true);
    // body
    g.fillStyle = '#08080a'; ellipse(g, -2, -27 + bob, 29, 14);
    g.fillStyle = scale; ellipse(g, -2, -27 + bob, 28, 13);
    g.fillStyle = belly; ellipse(g, 2, -19 + bob, 20, 5);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 0.7; for (let i = 0; i < 7; i++) line(g, -14 + i * 5, -16 + bob, -13 + i * 5, -22 + bob);
    g.fillStyle = scale2; for (let i = 0; i < 9; i++) ellipse(g, -22 + i * 5.6, -35 + bob + Math.abs(i - 4) * 0.6, 2.4, 1.4); // scale ridges
    g.fillStyle = bronze; for (let i = 0; i < 8; i++) poly(g, [[-22 + i * 6, -39 + bob + Math.abs(i - 4) * 0.5], [-20 + i * 6, -45 + bob + Math.abs(i - 4) * 0.5], [-18 + i * 6, -39 + bob + Math.abs(i - 4) * 0.5]]); // dorsal spikes
    // neck and head
    const hx = 46 - sp.wind * 10 + sp.hit * 10, hy = -46 + bob + Math.sin(time * 1.3 + sd) * 1.5 - (breath ? 2 : 0) - sp.wind * 12 + sp.hit * 16; // rears back, then the bite
    for (const [col, lw] of [['#08080a', 12], [scale, 10]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(18, -30 + bob); g.quadraticCurveTo(34, -32 + bob, hx - 4, hy + 2); g.stroke(); }
    g.strokeStyle = belly; g.lineWidth = 3; g.beginPath(); g.moveTo(20, -24 + bob); g.quadraticCurveTo(34, -26 + bob, hx - 4, hy + 6); g.stroke();
    g.fillStyle = '#08080a'; ellipse(g, hx + 3, hy, 10, 6.4, 0.12);
    g.fillStyle = scale; ellipse(g, hx + 3, hy, 9, 5.6, 0.12);
    const jaw = breath ? 4.5 : Math.max(1 + Math.max(0, Math.sin(time * 1.1 + sd)) * 0.8, sp.wind * 3 + sp.hit * 5);
    g.fillStyle = '#100e10'; poly(g, [[hx + 2, hy + 2], [hx + 17, hy + 1], [hx + 15, hy + 3 + jaw], [hx + 3, hy + 5]]); // lower jaw
    g.fillStyle = scale; poly(g, [[hx + 4, hy - 4], [hx + 18, hy - 1], [hx + 17, hy + 2], [hx + 4, hy + 2]]); // snout
    g.fillStyle = '#e8e0c8'; for (let i = 0; i < 4; i++) poly(g, [[hx + 7 + i * 2.8, hy + 1.6], [hx + 8 + i * 2.8, hy + 3.8], [hx + 9 + i * 2.8, hy + 1.6]]);
    g.fillStyle = bronze; // the horns that give it its name
    poly(g, [[hx - 2, hy - 4], [hx - 14, hy - 13], [hx + 1, hy - 6]]); poly(g, [[hx + 2, hy - 5], [hx - 6, hy - 16], [hx + 5, hy - 6]]);
    poly(g, [[hx - 4, hy + 1], [hx - 12, hy + 3], [hx - 3, hy + 3]]);
    g.fillStyle = '#ffd23a'; ellipse(g, hx + 6, hy - 2.4, 1.9, 1.3); g.fillStyle = '#000'; g.fillRect(hx + 5.8, hy - 3.6, 0.5, 2.4);
    G(g, hx + 6, hy - 2.4, 6, 'rgba(255,210,60,.9)', 0.5);
    g.fillStyle = '#ff7a20'; circle(g, hx + 17, hy - 0.5, 0.8); // nostril ember
    if (breath) { // the fire jet
      const fx = hx + 17, fy = hy + 2;
      for (let i = 0; i < 7; i++) { const u = ((time * 3 + i / 7) % 1), L = 8 + u * 40, r = 2 + u * 8; g.fillStyle = `rgba(255,${Math.round(220 - u * 150)},${Math.round(80 - u * 70)},${(0.85 - u * 0.6).toFixed(3)})`; circle(g, fx + L, fy + Math.sin(time * 20 + i) * u * 3 + u * 6, r); }
      G(g, fx + 22, fy + 6, 30, 'rgba(255,140,40,.9)', 0.9);
    } else if (Math.sin(time * 0.9 + sd) > 0.7) { g.fillStyle = 'rgba(60,56,54,.5)'; circle(g, hx + 19, hy - 3, 1.6); circle(g, hx + 21, hy - 5.5, 2.2); } // smoke puffs
    leg(10, step, scale2, true); leg(-22, step + Math.PI, scale2, false);
    wing(0, -34 + bob, false);
    g.restore();
  }

  // A dragon whelp (Sárkányfióka): small, flying, bronze-green, wings beating fast.
  function sarkanyfioka(g, e, ph, time, G) {
    const sd = e.seed || 0, h = -22 + Math.sin(time * 4 + sd) * 2.5, fl = Math.sin(time * 16 + sd);
    g.save(); g.translate(0, h); g.lineCap = 'round';
    const body = '#3a5a32', dark = '#1e3220', bel = '#a89a5a';
    g.fillStyle = dark; g.beginPath(); g.moveTo(-6, 0); g.quadraticCurveTo(-16, 2 + Math.sin(time * 5 + sd) * 2, -22, -2); g.quadraticCurveTo(-14, 4, -5, 3); g.closePath(); g.fill(); // tail
    g.fillStyle = '#c0a050'; poly(g, [[-22, -2], [-26, -4], [-24, 0]]);
    const wing = (far) => { const up = far ? fl : fl * 0.9; g.fillStyle = far ? '#142414' : '#2a4a2a'; g.beginPath(); g.moveTo(-1, -3); g.lineTo(-4, -10 - up * 9); g.lineTo(-14, -6 - up * 10); g.quadraticCurveTo(-8, -3, -5, 1); g.closePath(); g.fill(); g.strokeStyle = far ? '#0a140a' : '#3a6a3a'; g.lineWidth = 0.8; line(g, -1, -3, -4, -10 - up * 9); line(g, -4, -10 - up * 9, -14, -6 - up * 10); };
    wing(true);
    g.fillStyle = dark; ellipse(g, 0, 0, 8, 4.4); g.fillStyle = body; ellipse(g, 0, -0.4, 7.4, 3.8); g.fillStyle = bel; ellipse(g, 1, 2, 5, 1.6);
    g.strokeStyle = body; g.lineWidth = 3.2; g.beginPath(); g.moveTo(5, -1); g.quadraticCurveTo(8, -5, 10, -6); g.stroke();
    g.fillStyle = body; ellipse(g, 12, -6.4, 3.8, 2.6, 0.15); poly(g, [[13, -8], [18, -6.4], [13, -5]]);
    g.fillStyle = '#c0a050'; poly(g, [[10, -8], [7, -11], [11.5, -8.6]]);
    g.fillStyle = '#ffe23a'; circle(g, 13.2, -7, 0.8);
    G(g, 13.2, -7, 3, 'rgba(255,220,60,.9)', 0.6);
    g.strokeStyle = dark; g.lineWidth = 1.2; line(g, -2, 3, -3, 6); line(g, 3, 3, 3.6, 6);
    wing(false);
    g.restore();
  }

  // Aragog: the ancient, blind acromantula — huge, grey-haired legs, milky white eyes; limps below half health.
  function aragog(g, e, ph, time, G) { bigSpider(g, e, ph, time, G, { s:2.1, body:'#2a2622', hair:'#9a958a', eye:'#e8e8e0', blind:true, limp:e.maxHp && e.hp < e.maxHp * 0.5 }); }
  // Mosag: Aragog's mate, a large glossy black acromantula.
  function mosag(g, e, ph, time, G) { bigSpider(g, e, ph, time, G, { s:1.55, body:'#141012', hair:'#3a3030', eye:'#1a0a0a', gloss:true }); }
  function bigSpider(g, e, ph, time, G, o) {
    const sd = e.seed || 0, lp = o.limp ? Math.sin(ph * 2) * 0.6 : 0, sp = strikePose(e, time);
    g.save(); g.scale(o.s, o.s); g.translate(0, -1); g.rotate(lp * 0.04 - sp.wind * 0.12 + sp.hit * 0.06); g.lineCap = 'round'; g.lineJoin = 'round'; // the body tips back as it rears
    for (const far of [true, false]) for (let i = 0; i < 4; i++) { // eight jointed legs, the far side darker
      const sdn = far ? -1 : 1, w = Math.sin(ph * 2 + i * 1.6 + (far ? Math.PI : 0)) * 2.4;
      const fr = i === 3 ? 1 : i === 2 ? 0.35 : 0; // the front pair rears up and stabs
      const bx = -2 + i * 2.4, kx = bx - 6 + i * 3.6 + w + fr * (sp.hit * 4 - sp.wind * 2), ky = -15 - (far ? 2 : 0) - fr * sp.wind * 9, fx = bx - 9 + i * 6 + w * 1.4 + fr * (sp.hit * 6 - sp.wind * 2), fy = (far ? -1 : 0) - fr * (sp.wind * 14 - sp.hit * 2);
      g.strokeStyle = far ? shade(o.body, -0.4) : o.body; g.lineWidth = 2.2; g.beginPath(); g.moveTo(bx, -8); g.lineTo(kx, ky); g.lineTo(fx, fy); g.stroke();
      if (!far) { g.strokeStyle = o.hair; g.lineWidth = 0.5; for (let k = 0; k < 4; k++) { const u = 0.2 + k * 0.2, x = kx + (fx - kx) * u, y = ky + (fy - ky) * u; line(g, x, y, x + sdn * 1.5, y - 1.2); } }
    }
    const ab = Math.sin(ph * 4) * 0.5;
    g.fillStyle = shade(o.body, -0.3); ellipse(g, -8, -11 + ab, 10, 8); // abdomen
    g.fillStyle = o.body; ellipse(g, -8.5, -11.6 + ab, 9.4, 7.4);
    g.strokeStyle = o.hair; g.lineWidth = 0.6; for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; line(g, -8 + Math.cos(a) * 8.6, -11 + ab + Math.sin(a) * 6.8, -8 + Math.cos(a) * 10.4, -11 + ab + Math.sin(a) * 8.2); }
    if (o.gloss) { g.fillStyle = 'rgba(200,210,230,.22)'; ellipse(g, -11, -15 + ab, 4, 2); }
    else { g.fillStyle = rgba(o.hair, 0.4); for (let i = 0; i < 9; i++) circle(g, -14 + (i * 23 % 12), -16 + (i * 7 % 9), 1.1); } // grey patches of age
    g.fillStyle = shade(o.body, -0.2); ellipse(g, 4, -9.6, 5.6, 4.6); // head-thorax
    g.fillStyle = o.body; ellipse(g, 4, -10, 5, 4);
    for (let i = 0; i < 8; i++) { const x = 6 + (i % 4) * 1.3, y = -12.4 + Math.floor(i / 4) * 1.6; g.fillStyle = o.eye; circle(g, x, y, i < 2 ? 0.9 : 0.6); }
    if (o.blind) G(g, 7, -12, 5, 'rgba(230,235,240,.7)', 0.35);
    else G(g, 7, -12, 3, 'rgba(255,60,60,.6)', 0.25);
    const pin = Math.sin(time * 6 + sd) * 0.7 + sp.wind * 2.2 - sp.hit * 0.6; // clicking pincers, spread wide before the bite
    g.strokeStyle = shade(o.body, 0.25); g.lineWidth = 1.2; line(g, 8.4, -8.4, 11, -5.6 - pin); line(g, 8, -7.8, 10, -4.6 + pin);
    g.restore();
  }

  // The giant squid (Óriáspolip): rises out of its own dark water disc wherever it is; tentacles writhe around it.
  function squid(g, e, ph, time, G) {
    const sd = e.seed || 0;
    g.save(); g.lineCap = 'round';
    g.fillStyle = 'rgba(8,24,40,.9)'; ellipse(g, 0, -2, 38, 11); // water
    g.strokeStyle = 'rgba(150,200,240,.35)'; g.lineWidth = 1; for (let i = 0; i < 3; i++) { const u = (time * 0.7 + i / 3 + sd) % 1; g.globalAlpha = 1 - u; g.beginPath(); g.ellipse(0, -2, 14 + u * 24, 4 + u * 7, 0, 0, TAU); g.stroke(); } g.globalAlpha = 1;
    const skin = '#7a4a5a', dark = '#4a2a38', sucker = '#d8b0b8';
    let sp = strikePose(e, time);
    if (sp.wind + sp.hit === 0 && !(e.stun > 0)) { const q = (time * 0.25 + sd * 0.37) % 1; if (q > 0.75) { const r = (q - 0.75) / 0.25; sp = { wind:r < 0.7 ? r / 0.7 : Math.max(0, 1 - (r - 0.7) / 0.1), hit:r > 0.7 ? Math.sin((r - 0.7) / 0.3 * Math.PI) : 0 }; } } // the periodic slam
    const tentacle = (bx, len, ph0, back, slam) => { // a curling tentacle rising from the water; slam: the striking one
      const pts = []; for (let i = 0; i <= 10; i++) { const u = i / 10, a = slam ? -Math.PI / 2 - 0.5 * sp.wind * u + (sp.hit * 2.6 + 0.3) * u * u : -Math.PI / 2 + Math.sin(time * 1.6 + ph0 + u * 3) * 0.9 * u + (bx < 0 ? -0.3 : 0.3) * u; const p = i ? pts[i - 1] : [bx, -2]; const L = slam ? len * (1.35 + sp.wind * 0.5) : len; pts.push([p[0] + Math.cos(a) * L / 10, p[1] + Math.sin(a) * L / 10]); }
      for (const [col, w0] of [[back ? '#2a1620' : dark, 6], [back ? dark : skin, 4.6]]) { g.strokeStyle = col; for (let i = 1; i <= 10; i++) { g.lineWidth = w0 * (slam ? 1.4 : 1) * (1 - i / 12); line(g, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); } }
      if (!back) { g.fillStyle = sucker; for (let i = 2; i < 9; i += 2) circle(g, pts[i][0] + 1, pts[i][1], 0.7); }
      if (slam && sp.hit > 0.6) { g.fillStyle = 'rgba(190,225,250,.55)'; const t = pts[10]; for (let i = 0; i < 5; i++) circle(g, t[0] - 4 + i * 2, t[1] - 2 - (i % 2) * 2 - sp.hit * 2, 1); } // spray off the slam
    };
    tentacle(-24, 34, sd, true); tentacle(22, 30, sd + 2, true);
    g.fillStyle = dark; ellipse(g, -2, -18, 13, 17, -0.15); // mantle
    g.fillStyle = skin; ellipse(g, -2.6, -19, 11.6, 15.6, -0.15);
    g.fillStyle = 'rgba(255,220,230,.12)'; ellipse(g, -6, -25, 4, 7, -0.2);
    g.fillStyle = dark; for (let i = 0; i < 7; i++) circle(g, -6 + (i * 37 % 10), -28 + (i * 11 % 16), 0.9); // spots
    g.fillStyle = '#e8e0c0'; ellipse(g, 5, -12, 3.6, 3); g.fillStyle = '#1a1010'; ellipse(g, 5.6, -12, 1.6, 2.4); // the great eye
    G(g, 5, -12, 6, 'rgba(255,240,200,.6)', 0.3);
    tentacle(-14, 30, sd + 4, false); tentacle(-4, 24, sd + 1, false); tentacle(10, 28, sd + 3, false, sp.wind + sp.hit > 0); tentacle(28, 22, sd + 5, false);
    g.restore();
  }

  // Fluffy (Bolyhoska): a giant three-headed dog. e.stun > 0 (the harp, or any stun): the heads droop, eyes shut.
  function bolyhoska(g, e, ph, time, G) {
    const sd = e.seed || 0, sleep = e.stun > 0, step = ph * 1.1, bob = sleep ? 0 : -Math.abs(Math.cos(step)) * 1.6;
    const fur = '#6a4a2c', furD = '#4a321c', furL = '#86603a';
    g.save(); g.scale(1.25, 1.25); g.lineCap = 'round';
    const leg = (hx, phase, col) => { const k = sleep ? 0 : Math.sin(phase); g.strokeStyle = col; g.lineWidth = 5.4; g.beginPath(); g.moveTo(hx, -18 + bob); g.lineTo(hx + k * 3, -8); g.lineTo(hx + k * 5, 0); g.stroke(); g.fillStyle = col; ellipse(g, hx + k * 5 + 1.5, -0.6, 3.4, 1.8); };
    leg(12, step + Math.PI, furD); leg(-14, step, furD);
    g.strokeStyle = furD; g.lineWidth = 4; g.beginPath(); g.moveTo(-22, -26 + bob); g.quadraticCurveTo(-32, -34 + Math.sin(time * (sleep ? 1 : 6) + sd) * 4, -34, -24); g.stroke(); // tail
    g.fillStyle = furD; ellipse(g, -2, -24 + bob, 24, 11.5);
    g.fillStyle = fur; ellipse(g, -2, -25 + bob, 23, 10.4);
    g.fillStyle = furL; ellipse(g, -4, -30 + bob, 16, 3.6);
    g.strokeStyle = furD; g.lineWidth = 0.8; for (let i = 0; i < 10; i++) line(g, -18 + i * 3.6, -34 + bob, -19 + i * 3.6, -36.5 + bob);
    // three heads fanned on long necks: back, middle, front
    const heads = [[-1.0, 18, -40, 0.82], [-0.55, 24, -34, 0.92], [-0.15, 28, -26, 1]];
    heads.forEach(([ang, nx, ny, k], i) => {
      const spi = sleep ? { wind:0, hit:0 } : strikePose(e, time - i * 0.12); // staggered: back head first, front head last
      const droop = sleep ? 10 + i * 2 : Math.sin(time * 1.4 + i * 1.7 + sd) * 1.6 * (1 - spi.wind), hx = nx + 6 - spi.wind * 4 + spi.hit * 9, hy = ny + bob + droop - spi.wind * 4 + spi.hit * 6;
      g.strokeStyle = i === 2 ? fur : furD; g.lineWidth = 7 * k; g.beginPath(); g.moveTo(12, -28 + bob); g.quadraticCurveTo(nx - 2, ny - 2 + bob + droop * 0.4, hx - 3, hy + 1); g.stroke();
      g.save(); g.translate(hx, hy); g.scale(k, k); g.rotate(sleep ? 0.35 : 0);
      g.fillStyle = i === 2 ? fur : shade(fur, -0.18); ellipse(g, 0, 0, 7, 5.6);
      g.fillStyle = furD; poly(g, [[-4, -3], [-6, -10], [-1, -5]]); poly(g, [[0, -4], [0, -10], [3, -4]]); // ears
      g.fillStyle = i === 2 ? furL : fur; poly(g, [[3, -2], [13, 0], [12, 4], [3, 4]]); // muzzle
      g.fillStyle = '#1a1210'; circle(g, 13, 0.6, 1.2);
      const jaw = sleep ? 0.4 : Math.max(1.2 + Math.max(0, Math.sin(time * 3 + i * 2 + sd)) * 2.2, spi.wind * 4 + spi.hit * 2);
      g.fillStyle = '#3a1410'; poly(g, [[4, 3.4], [12, 3.6], [11, 3.6 + jaw], [5, 4 + jaw * 0.6]]);
      if (jaw > 1.6) { g.fillStyle = '#f0e8d8'; poly(g, [[8, 3.6], [8.6, 5.6], [9.2, 3.6]]); poly(g, [[11, 3.6], [11.4, 5.2], [11.8, 3.6]]); }
      if (sleep) { g.strokeStyle = '#1a1210'; g.lineWidth = 0.8; line(g, 1.5, -1.4, 4.5, -1.2); }
      else { g.fillStyle = '#ffd040'; circle(g, 3.4, -1.6, 1); g.fillStyle = '#000'; circle(g, 3.7, -1.6, 0.5); }
      if (!sleep && i === 2 && Math.sin(time * 2 + sd) > 0.3) { g.fillStyle = 'rgba(200,220,230,.7)'; ellipse(g, 9, 6 + jaw, 0.7, 2); } // drool
      g.restore();
    });
    leg(16, step, fur); leg(-10, step + Math.PI, fur);
    if (sleep) { g.fillStyle = '#e8f0ff'; g.font = 'bold 7px Georgia'; g.fillText('z', 34, -52 - (time * 6 % 6)); }
    g.restore();
  }

  const FIG = { lucius, mennydorgo, sarkanyfioka, aragog, mosag, squid, bolyhoska };
  function drawFigure(g, e, ph, time, glowFn) { const f = FIG[e.k]; if (f) f(g, e, ph || 0, time || 0, glowFn || glowDirect); }
  // Atlas slots [width, height, originX, originY] in screen px (the figure is drawn at FS around its feet; ox = w/2
  // because the atlas mirrors the figure around its feet for e.face = -1)
  const FIG_BOX = { lucius:[96, 108, 48, 98], mennydorgo:[240, 150, 120, 136], sarkanyfioka:[84, 84, 42, 70], aragog:[180, 104, 90, 94],
    mosag:[132, 84, 66, 76], squid:[160, 120, 80, 104], bolyhoska:[200, 150, 100, 134] };
  const FIG_H = { lucius:40, mennydorgo:76, sarkanyfioka:36, aragog:42, mosag:30, squid:56, bolyhoska:68 };
  const FLASH_R = { lucius:1.15, mennydorgo:2.4, sarkanyfioka:0.9, aragog:2, mosag:1.5, squid:1.9, bolyhoska:2.1 };
  const ICON_WIDE = { mennydorgo:[160, 0.02], aragog:[124, 0], mosag:[92, 0], squid:[96, 0], bolyhoska:[112, 0.04] };

  /* ================= ENEMIES proposal for index.html (existing field names; A decides the mechanics) =================
   * Stats are calibrated so that the stand-in each campaign group falls back to (group ?fallback:mul) has the same hp:
   * lucius 2000 = dolohov 450 x 4.4, mennydorgo 4400 = orias 950 x 4.6, sarkanyfioka 28 ~ tundermano 20 x 1.4,
   * aragog 1710 = orias 950 x 1.8, mosag 400 = akromantula 16 x 25, squid 1900 = orias 950 x 2, bolyhoska 1520 = orias 950 x 1.6. */
  const ENEMIES_PROPOSAL = {
    lucius:{ name:'Lucius Malfoy', icon:'lucius', hp:2000, speed:32, gold:110, castle:10, atk:45, boss:true, wand:true, curser:true, size:34, armor:0.15, mres:0.55 },
    mennydorgo:{ name:'Magyar mennydörgő', icon:'dragon', hp:4400, speed:20, gold:220, castle:20, atk:90, boss:true, size:48, armor:0.5, mres:0.4, fireWeak:false },
    sarkanyfioka:{ name:'Sárkányfióka', icon:'dragon', hp:28, speed:62, gold:3, cost:3.5, castle:1, atk:4, group:4, flying:true, zigzag:true, armor:0.2, mres:0.1 },
    aragog:{ name:'Aragog', icon:'spider', hp:1710, speed:24, gold:140, castle:12, atk:60, boss:true, size:44, armor:0.45, mres:0.3 },
    mosag:{ name:'Mosag', icon:'spider', hp:400, speed:40, gold:40, castle:4, atk:24, elite:true, size:32, armor:0.4, mres:0.2 },
    squid:{ name:'Óriáspolip', icon:'squid', hp:1900, speed:18, gold:120, castle:10, atk:60, boss:true, size:44, armor:0.3, mres:0.4 },
    bolyhoska:{ name:'Bolyhoska', icon:'dog3', hp:1520, speed:26, gold:130, castle:12, atk:70, boss:true, size:46, armor:0.35, mres:0.3 },
  };

  const ENEMY_KEYS = Object.keys(FIG);
  return {
    THEME, SUBS, ENEMY_KEYS, FIG_BOX, FIG_H, FLASH_R, ICON_WIDE, ENEMIES_PROPOSAL,
    hasTheme:t => !!THEME[t], hasGoal:k => GOALS.has(k), hasEnemy:k => !!FIG[k],
    ready:() => typeof ART !== 'undefined' && !!ART.themes2,
    buildBackground, afterInit, ambient, drawGoal, sideStrip, drawFigure,
  };
})();
