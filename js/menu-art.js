'use strict';
/*
 * Animated menu art for "Roxfort védelmében".
 * Three self-contained canvas scenes, all procedural (no images, no external libraries):
 *   MENUART.mountTitle(container)        - night view of Hogwarts under the Protego Maxima dome
 *   MENUART.mountMap(container, opts)    - Marauder's Map style floor track of the run
 *   MENUART.mountFireworks(container)    - transparent overlay of Weasley-style fireworks
 * Every mount returns { destroy() } which stops the animation and removes the canvas.
 * Static parts are pre-rendered once into offscreen layers so each frame stays cheap.
 */
const MENUART = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pickOne = a => a[Math.floor(Math.random() * a.length)];

  // Small deterministic RNG so the static scenery is identical on every mount.
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function getDpr() { return typeof uiPixelRatio === 'function' ? uiPixelRatio(3) : clamp(window.devicePixelRatio || 1, 1, 2); } // includes the PC zoom of #app
  function rgba(c, a) { return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }

  // Offscreen layer in logical (CSS pixel) coordinates, backed at device resolution.
  function makeLayer(w, h, dpr) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * dpr)); c.height = Math.max(1, Math.ceil(h * dpr));
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, g, w, h };
  }

  // Visible canvas; overrides the game's global `canvas { background; border }` rule.
  function makeCanvas(w, h, dpr, cls) {
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.className = cls;
    Object.assign(cv.style, { display: 'block', width: '100%', height: 'auto', background: 'transparent', border: 'none' });
    return cv;
  }

  // Soft round glow with a hot (whitened) core; drawn scaled with drawImage.
  function glowSprite(c, hot) {
    const S = 64, cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const k = hot == null ? 0.55 : hot;
    const core = [Math.round(lerp(c[0], 255, k)), Math.round(lerp(c[1], 255, k)), Math.round(lerp(c[2], 255, k))];
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, rgba(core, 1));
    gr.addColorStop(0.16, rgba(c, 0.9));
    gr.addColorStop(0.42, rgba(c, 0.25));
    gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    return cv;
  }
  function sprite(g, spr, x, y, size) { g.drawImage(spr, x - size / 2, y - size / 2, size, size); }

  // requestAnimationFrame loop with clamped delta time; returns a stop function.
  function startLoop(frame) {
    let raf = 0, alive = true, last = performance.now();
    const t0 = last;
    const tick = now => {
      if (!alive) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      frame(dt, (now - t0) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }

  /* ======================================================================
   * 1. Title scene: Hogwarts at night under the shield
   * ==================================================================== */

  function mountTitle(container) {
    const W = 960, H = 600, HZ = 440, dpr = getDpr();
    const cv = makeCanvas(W, H, dpr, 'menuart-title');
    const g = cv.getContext('2d');
    const R = rng(7341);
    const MOON = { x: 748, y: 118, r: 44 };
    const DOME = { x: 472, rx: 262, ry: 296 };
    const BODY = '#060913';
    const RIM = 'rgba(150,170,235,0.20)';
    const BASE = 412;
    const WARM = [255, 190, 100];
    const sprWarm = glowSprite(WARM, 0.4);
    const sprBlue = glowSprite([150, 200, 255], 0.6);
    const sprWhite = glowSprite([255, 250, 235], 0.8);
    const SPELLS = [
      { rgb: [70, 255, 120], spr: glowSprite([70, 255, 120], 0.55) },
      { rgb: [255, 60, 45], spr: glowSprite([255, 60, 45], 0.5) },
    ];

    /* ---- sky layer: gradient, milky band, dim stars, moon ---- */
    const sky = makeLayer(W, HZ, dpr);
    {
      const s = sky.g;
      let gr = s.createLinearGradient(0, 0, 0, HZ);
      gr.addColorStop(0, '#02040b'); gr.addColorStop(0.35, '#070d24');
      gr.addColorStop(0.75, '#141d40'); gr.addColorStop(1, '#283057');
      s.fillStyle = gr; s.fillRect(0, 0, W, HZ);
      gr = s.createRadialGradient(472, 430, 0, 472, 430, 360);
      gr.addColorStop(0, 'rgba(255,150,80,0.14)'); gr.addColorStop(1, 'rgba(255,150,80,0)');
      s.fillStyle = gr; s.fillRect(0, 0, W, HZ);
      gr = s.createRadialGradient(MOON.x, MOON.y, 0, MOON.x, MOON.y, 320);
      gr.addColorStop(0, 'rgba(190,205,255,0.24)'); gr.addColorStop(0.25, 'rgba(150,170,230,0.10)');
      gr.addColorStop(1, 'rgba(150,170,230,0)');
      s.fillStyle = gr; s.fillRect(0, 0, W, HZ);
      // Milky band from the upper left, behind the castle.
      const bx0 = 30, by0 = -30, bx1 = 560, by1 = 360;
      const blen = Math.hypot(bx1 - bx0, by1 - by0), nx = -(by1 - by0) / blen, ny = (bx1 - bx0) / blen;
      for (let i = 0; i < 16; i++) {
        const u = i / 15, x = lerp(bx0, bx1, u), y = lerp(by0, by1, u);
        const rg = s.createRadialGradient(x, y, 0, x, y, 80);
        rg.addColorStop(0, 'rgba(140,150,215,0.05)'); rg.addColorStop(1, 'rgba(140,150,215,0)');
        s.fillStyle = rg; s.fillRect(x - 80, y - 80, 160, 160);
      }
      for (let i = 0; i < 1300; i++) {
        const u = R(), spread = (R() + R() + R() - 1.5) * 55;
        const x = lerp(bx0, bx1, u) + nx * spread, y = lerp(by0, by1, u) + ny * spread;
        const a = 0.04 + R() * 0.2 * (1 - Math.abs(spread) / 90);
        s.fillStyle = R() < 0.3 ? `rgba(255,235,210,${a})` : `rgba(210,220,255,${a})`;
        const sz = 0.5 + R() * 0.9;
        s.fillRect(x, y, sz, sz);
      }
      for (let i = 0; i < 380; i++) {
        const x = R() * W, y = R() * (HZ - 40);
        if (Math.hypot(x - MOON.x, y - MOON.y) < MOON.r * 2.3) continue;
        s.fillStyle = `rgba(225,230,255,${0.15 + R() * 0.45})`;
        const sz = 0.6 + R() * 0.8;
        s.fillRect(x, y, sz, sz);
      }
      // Moon disc with maria and limb darkening.
      gr = s.createRadialGradient(MOON.x, MOON.y, MOON.r, MOON.x, MOON.y, MOON.r * 1.7);
      gr.addColorStop(0, 'rgba(255,250,225,0.35)'); gr.addColorStop(1, 'rgba(255,250,225,0)');
      s.fillStyle = gr; s.beginPath(); s.arc(MOON.x, MOON.y, MOON.r * 1.7, 0, TAU); s.fill();
      gr = s.createRadialGradient(MOON.x - 12, MOON.y - 14, 4, MOON.x, MOON.y, MOON.r);
      gr.addColorStop(0, '#fffdf2'); gr.addColorStop(0.7, '#f1e8c9'); gr.addColorStop(1, '#d6c9a2');
      s.fillStyle = gr; s.beginPath(); s.arc(MOON.x, MOON.y, MOON.r, 0, TAU); s.fill();
      s.save(); s.beginPath(); s.arc(MOON.x, MOON.y, MOON.r, 0, TAU); s.clip();
      const maria = [[-14, -10, 13, 10, 0.16], [6, -16, 9, 7, 0.12], [12, 4, 15, 11, 0.14], [-6, 14, 10, 7, 0.10], [-22, 6, 7, 9, 0.09], [20, -4, 5, 4, 0.12]];
      maria.forEach(m => {
        s.fillStyle = `rgba(140,130,105,${m[4]})`;
        s.beginPath(); s.ellipse(MOON.x + m[0], MOON.y + m[1], m[2], m[3], 0.4, 0, TAU); s.fill();
      });
      for (let i = 0; i < 14; i++) {
        const a = R() * TAU, d = R() * MOON.r * 0.85, r = 1 + R() * 2.5;
        s.strokeStyle = 'rgba(150,140,115,0.22)'; s.lineWidth = 0.7;
        s.beginPath(); s.arc(MOON.x + Math.cos(a) * d, MOON.y + Math.sin(a) * d, r, 0, TAU); s.stroke();
      }
      gr = s.createRadialGradient(MOON.x + 8, MOON.y + 8, MOON.r * 0.4, MOON.x, MOON.y, MOON.r);
      gr.addColorStop(0, 'rgba(120,110,90,0)'); gr.addColorStop(1, 'rgba(120,110,90,0.28)');
      s.fillStyle = gr; s.fillRect(MOON.x - MOON.r, MOON.y - MOON.r, MOON.r * 2, MOON.r * 2);
      s.restore();
    }

    /* ---- twinkling stars (per frame) ---- */
    const STAR_COLS = ['#ffffff', '#dfe6ff', '#fff1d6'];
    const stars = [];
    while (stars.length < 120) {
      const x = R() * W, y = R() * 360;
      if (Math.hypot(x - MOON.x, y - MOON.y) < MOON.r * 2.6) continue;
      const r = 0.9 + R() * 1.4;
      stars.push({ x, y, r, b: 0.45 + R() * 0.55, sp: 0.8 + R() * 2.6, ph: R() * TAU, col: STAR_COLS[Math.floor(R() * 3)], big: r > 2.0 });
    }

    /* ---- clouds: soft puffs with moonlit tops ---- */
    function makeCloud(seed, w, h) {
      const L = makeLayer(w, h, dpr), c = L.g, r = rng(seed);
      const puffs = [];
      for (let i = 0; i < 18; i++) {
        const u = 0.1 + r() * 0.8, hump = Math.sin(u * Math.PI);
        puffs.push({ x: u * w, y: h * 0.62 - hump * h * 0.22 + (r() - 0.5) * h * 0.18, r: h * (0.16 + r() * 0.18) * (0.55 + 0.6 * hump) });
      }
      puffs.forEach(p => {
        const gr = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        gr.addColorStop(0, 'rgba(26,32,60,0.75)'); gr.addColorStop(0.6, 'rgba(26,32,60,0.45)'); gr.addColorStop(1, 'rgba(26,32,60,0)');
        c.fillStyle = gr; c.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      });
      c.globalCompositeOperation = 'source-atop';
      puffs.forEach(p => {
        const hx = p.x + p.r * 0.3, hy = p.y - p.r * 0.4, hr = p.r * 0.85;
        const gr = c.createRadialGradient(hx, hy, 0, hx, hy, hr);
        gr.addColorStop(0, 'rgba(160,175,225,0.40)'); gr.addColorStop(1, 'rgba(160,175,225,0)');
        c.fillStyle = gr; c.fillRect(hx - hr, hy - hr, hr * 2, hr * 2);
      });
      c.globalCompositeOperation = 'source-over';
      return L;
    }
    const clouds = [
      { L: makeCloud(11, 300, 90), x: 520, y: 70, v: 6, a: 0.85 },
      { L: makeCloud(12, 220, 70), x: 120, y: 150, v: 4, a: 0.7 },
      { L: makeCloud(13, 360, 100), x: -260, y: 30, v: 8, a: 0.8 },
      { L: makeCloud(14, 200, 60), x: 820, y: 210, v: 3.5, a: 0.6 },
      { L: makeCloud(15, 260, 80), x: 300, y: 250, v: 5, a: 0.55 },
    ];

    /* ---- scenery layer: mountains, cliff and the castle with lit windows ---- */
    const sc = makeLayer(W, HZ, dpr);
    const wins = [];
    {
      const c = sc.g;
      const ridge = (baseY, amp, color, seed, rimA) => {
        const r = rng(seed), ph = [r() * 6, r() * 6, r() * 6], pts = [];
        for (let x = 0; x <= W; x += 6) {
          const y = baseY - amp * (0.5 + 0.5 * Math.sin(x * 0.006 + ph[0])) * (0.6 + 0.4 * Math.sin(x * 0.017 + ph[1]))
            - amp * 0.15 * Math.sin(x * 0.05 + ph[2]) - r() * amp * 0.05;
          pts.push([x, y]);
        }
        c.fillStyle = color; c.beginPath(); c.moveTo(0, HZ);
        pts.forEach(p => c.lineTo(p[0], p[1]));
        c.lineTo(W, HZ); c.closePath(); c.fill();
        c.strokeStyle = `rgba(150,170,230,${rimA})`; c.lineWidth = 1; c.beginPath();
        pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
        c.stroke();
      };
      ridge(372, 72, '#121a36', 11, 0.2);
      const hz = c.createLinearGradient(0, 330, 0, HZ);
      hz.addColorStop(0, 'rgba(70,80,130,0)'); hz.addColorStop(1, 'rgba(70,80,130,0.25)');
      c.fillStyle = hz; c.fillRect(0, 330, W, HZ - 330);
      ridge(412, 34, '#0b1128', 23, 0.12);

      // Cliff the castle stands on.
      c.fillStyle = BODY; c.beginPath(); c.moveTo(192, HZ);
      [[212, 428], [230, 415], [246, 409], [262, 404], [300, 402], [360, 400], [440, 398], [520, 399],
        [600, 401], [668, 403], [702, 408], [724, 418], [744, 430], [758, HZ]].forEach(p => c.lineTo(p[0], p[1]));
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(110,130,200,0.12)'; c.lineWidth = 1;
      for (let i = 0; i < 16; i++) {
        const x = 250 + R() * 490, y = 412 + R() * 18;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + 6 + R() * 8, y + 6 + R() * 10); c.stroke();
      }

      const body = (x0, y0, w, h) => {
        c.fillStyle = BODY; c.fillRect(x0, y0, w, h);
        c.fillStyle = RIM; c.fillRect(x0 + w - 1.6, y0, 1.6, h);
      };
      const cone = (x, top, w, rh) => {
        const o = w * 0.14 + 1.5;
        c.fillStyle = BODY; c.beginPath();
        c.moveTo(x - w / 2 - o, top + 1); c.lineTo(x + w / 2 + o, top + 1); c.lineTo(x, top - rh); c.closePath(); c.fill();
        c.fillStyle = 'rgba(150,170,235,0.13)'; c.beginPath();
        c.moveTo(x, top - rh); c.lineTo(x + w / 2 + o, top + 1); c.lineTo(x + 1, top + 1); c.closePath(); c.fill();
        c.strokeStyle = BODY; c.lineWidth = 1;
        c.beginPath(); c.moveTo(x, top - rh); c.lineTo(x, top - rh - 6); c.stroke();
      };
      const crenel = (x0, top, w) => {
        c.fillStyle = BODY;
        for (let mx = x0; mx < x0 + w - 1; mx += 5.5) c.fillRect(mx, top - 3.5, 3, 3.6);
      };
      const tower = (x, h, w, rh) => {
        const top = BASE - h;
        body(x - w / 2, top, w, h + 2);
        if (rh > 0) cone(x, top, w, rh); else crenel(x - w / 2, top, w);
        const rows = Math.floor((h - 14) / 13), n = w > 30 ? 3 : w > 19 ? 2 : 1;
        for (let i = 0; i < rows; i++) {
          for (let k = 0; k < n; k++) {
            if (R() > 0.5) continue;
            const off = n === 1 ? (R() - 0.5) * w * 0.3 : (k / (n - 1) - 0.5) * w * 0.55;
            wins.push({ x: x + off, y: top + 9 + i * 13, w: 2.2, h: 4.4 });
          }
        }
      };

      // Wall and gatehouse on the left end.
      body(250, BASE - 28, 56, 30); crenel(250, BASE - 28, 56);
      tower(246, 58, 13, 30);
      tower(300, 92, 20, 46);
      tower(332, 70, 15, 38);
      // Great Hall with its tall golden windows.
      const hx0 = 352, hx1 = 468, htop = 356;
      body(hx0, htop, hx1 - hx0, BASE - htop);
      c.fillStyle = BODY; c.beginPath();
      c.moveTo(hx0 - 2, htop + 1); c.lineTo(hx0 + 8, htop - 16); c.lineTo(hx1 - 8, htop - 16); c.lineTo(hx1 + 2, htop + 1);
      c.closePath(); c.fill();
      c.fillStyle = 'rgba(150,170,235,0.12)'; c.fillRect(hx0 + 8, htop - 16, hx1 - hx0 - 16, 1.5);
      for (let i = 0; i < 6; i++) wins.push({ x: hx0 + 13 + i * 18.4, y: htop + 9, w: 4, h: 14, big: true });
      tower(372, 82, 12, 30);
      tower(452, 96, 14, 36);
      // Keep with a slim tower on top, then the tall Astronomy Tower.
      tower(500, 162, 20, 46);
      tower(492, 120, 44, 0);
      tower(538, 195, 24, 50);
      c.fillStyle = BODY; c.fillRect(538 - 15, BASE - 195 + 20, 30, 3);
      c.fillStyle = RIM; c.fillRect(538 + 13, BASE - 195 + 20, 2, 3);
      tower(574, 110, 18, 40);
      tower(606, 128, 22, 50);
      tower(612, 60, 70, 0);
      tower(644, 88, 15, 38);
      // Covered bridge on arches to the eastern towers.
      body(650, BASE - 40, 58, 8);
      for (let px = 652; px < 708; px += 14) body(px, BASE - 33, 4, 33);
      tower(676, 62, 13, 32);
      tower(706, 44, 11, 26);

      // Lit windows: soft glow first, then the bright panes.
      c.globalCompositeOperation = 'lighter';
      wins.forEach(w => {
        w.lit = w.big || R() < 0.78;
        if (!w.lit) return;
        c.globalAlpha = w.big ? 0.7 : 0.5;
        sprite(c, sprWarm, w.x, w.y + w.h / 2, w.big ? 30 : 14);
      });
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
      wins.forEach(w => {
        if (!w.lit) return;
        c.fillStyle = w.big ? '#ffc864' : (R() < 0.3 ? '#ffe3a0' : '#ffd27a');
        c.beginPath();
        c.moveTo(w.x - w.w / 2, w.y + w.h); c.lineTo(w.x - w.w / 2, w.y + w.w / 2);
        c.arc(w.x, w.y + w.w / 2, w.w / 2, Math.PI, TAU); c.lineTo(w.x + w.w / 2, w.y + w.h); c.closePath(); c.fill();
      });
      c.globalCompositeOperation = 'lighter';
      const wg = c.createRadialGradient(480, 380, 0, 480, 380, 210);
      wg.addColorStop(0, 'rgba(255,160,70,0.07)'); wg.addColorStop(1, 'rgba(255,160,70,0)');
      c.fillStyle = wg; c.fillRect(260, 170, 440, 270);
      c.globalCompositeOperation = 'source-over';
    }
    const litWins = wins.filter(w => w.lit);
    const flicker = [];
    for (let i = 0; i < 22 && litWins.length; i++) {
      const w = litWins[Math.floor(R() * litWins.length)];
      flicker.push({ w, ph: R() * TAU, sp: 2 + R() * 5 });
    }

    /* ---- dome sprite (Protego Maxima) ---- */
    const domePath = new Path2D();
    domePath.ellipse(DOME.x, HZ, DOME.rx, DOME.ry, 0, Math.PI, TAU);
    domePath.closePath();
    const dm = makeLayer(W, HZ, dpr);
    {
      const d = dm.g;
      d.save(); d.translate(DOME.x, HZ); d.scale(1, DOME.ry / DOME.rx);
      const dg = d.createRadialGradient(0, 0, 0, 0, 0, DOME.rx);
      dg.addColorStop(0, 'rgba(120,170,255,0.015)'); dg.addColorStop(0.7, 'rgba(130,180,255,0.04)');
      dg.addColorStop(0.9, 'rgba(150,200,255,0.12)'); dg.addColorStop(0.975, 'rgba(185,220,255,0.30)');
      dg.addColorStop(1, 'rgba(220,240,255,0.5)');
      d.fillStyle = dg; d.beginPath(); d.arc(0, 0, DOME.rx, Math.PI, TAU); d.closePath(); d.fill();
      d.restore();
      d.lineWidth = 0.8;
      [-0.8, -0.5, -0.2, 0.2, 0.5, 0.8].forEach(k => {
        d.strokeStyle = 'rgba(170,210,255,0.08)';
        d.beginPath();
        if (k < 0) d.ellipse(DOME.x, HZ, DOME.rx * -k, DOME.ry, 0, Math.PI, Math.PI * 1.5);
        else d.ellipse(DOME.x, HZ, DOME.rx * k, DOME.ry, 0, Math.PI * 1.5, TAU);
        d.stroke();
      });
      d.beginPath(); d.moveTo(DOME.x, HZ); d.lineTo(DOME.x, HZ - DOME.ry); d.stroke();
      [0.22, 0.45, 0.66, 0.84].forEach(lat => {
        const phi = lat * Math.PI / 2, yc = HZ - DOME.ry * Math.sin(phi), hw = DOME.rx * Math.cos(phi);
        d.strokeStyle = 'rgba(170,210,255,0.09)';
        d.beginPath(); d.ellipse(DOME.x, yc, hw, hw * 0.15, 0, 0, Math.PI); d.stroke();
        d.strokeStyle = 'rgba(170,210,255,0.035)';
        d.beginPath(); d.ellipse(DOME.x, yc, hw, hw * 0.15, 0, Math.PI, TAU); d.stroke();
      });
      d.strokeStyle = 'rgba(140,190,255,0.07)'; d.lineWidth = 8;
      d.beginPath(); d.ellipse(DOME.x, HZ, DOME.rx, DOME.ry, 0, Math.PI, TAU); d.stroke();
      d.strokeStyle = 'rgba(205,232,255,0.5)'; d.lineWidth = 1.4;
      d.beginPath(); d.ellipse(DOME.x, HZ, DOME.rx, DOME.ry, 0, Math.PI, TAU); d.stroke();
      const bl = d.createLinearGradient(DOME.x - DOME.rx, 0, DOME.x + DOME.rx, 0);
      bl.addColorStop(0, 'rgba(180,220,255,0.35)'); bl.addColorStop(0.5, 'rgba(180,220,255,0.06)'); bl.addColorStop(1, 'rgba(180,220,255,0.35)');
      d.fillStyle = bl; d.fillRect(DOME.x - DOME.rx, HZ - 2, DOME.rx * 2, 2);
    }
    const domeSparks = [];
    for (let i = 0; i < 30; i++) {
      const a = Math.PI + 0.08 + R() * (Math.PI - 0.16), rf = 0.55 + R() * 0.45;
      domeSparks.push({ x: DOME.x + DOME.rx * rf * Math.cos(a), y: HZ + DOME.ry * rf * Math.sin(a), ph: R() * TAU, sp: 0.6 + R() * 1.6 });
    }

    /* ---- lake: static base and the mirrored scenery used for the wavy reflection ---- */
    const LH = H - HZ;
    const lake = makeLayer(W, LH, dpr);
    {
      const l = lake.g;
      const gr = l.createLinearGradient(0, 0, 0, LH);
      gr.addColorStop(0, '#1b2246'); gr.addColorStop(0.5, '#0a0e20'); gr.addColorStop(1, '#03050b');
      l.fillStyle = gr; l.fillRect(0, 0, W, LH);
      l.save(); l.translate(MOON.x, 50); l.scale(1, 0.7);
      const mg = l.createRadialGradient(0, 0, 0, 0, 0, 110);
      mg.addColorStop(0, 'rgba(200,210,255,0.10)'); mg.addColorStop(1, 'rgba(200,210,255,0)');
      l.fillStyle = mg; l.fillRect(-110, -110, 220, 220);
      l.restore();
    }
    const flip = makeLayer(W, LH, dpr);
    flip.g.setTransform(dpr, 0, 0, -dpr, 0, HZ * dpr);
    flip.g.drawImage(sc.c, 0, 0, W, HZ);
    flip.g.globalAlpha = 0.6; flip.g.drawImage(dm.c, 0, 0, W, HZ); flip.g.globalAlpha = 1;
    const lakeShade = g.createLinearGradient(0, HZ, 0, H);
    lakeShade.addColorStop(0, 'rgba(5,8,20,0)'); lakeShade.addColorStop(1, 'rgba(3,5,12,0.75)');

    /* ---- low mist over the water ---- */
    const mist = makeLayer(W, 70, dpr);
    {
      const m = mist.g, r = rng(99);
      for (let i = 0; i < 46; i++) {
        const x = r() * W, y = 25 + r() * 30, rx = 60 + r() * 120;
        m.save(); m.translate(x, y); m.scale(1, 0.18);
        const gr = m.createRadialGradient(0, 0, 0, 0, 0, rx);
        gr.addColorStop(0, 'rgba(160,175,220,0.07)'); gr.addColorStop(1, 'rgba(160,175,220,0)');
        m.fillStyle = gr; m.fillRect(-rx, -rx, rx * 2, rx * 2);
        // Wrap so the strip tiles seamlessly when it scrolls.
        m.translate(x > W / 2 ? -W : W, 0); m.fillRect(-rx, -rx, rx * 2, rx * 2);
        m.restore();
      }
    }

    /* ---- foreground: the dark forest on both shores, plus vignette ---- */
    const fg = makeLayer(W, H, dpr);
    {
      const f = fg.g;
      f.fillStyle = '#03050a'; f.beginPath(); f.moveTo(0, H);
      for (let x = 0; x <= W; x += 10) f.lineTo(x, 578 + Math.sin(x * 0.02) * 5 + Math.sin(x * 0.071) * 3 + R() * 2);
      f.lineTo(W, H); f.closePath(); f.fill();
      const pine = (x, gy, h, w, col) => {
        const tiers = 6 + Math.floor(h / 40), top = gy - h, pts = [];
        for (let k = 1; k <= tiers; k++) {
          const y = top + k * h / tiers * 0.92, ww = w * (0.18 + 0.82 * k / tiers) * (0.85 + R() * 0.3);
          pts.push([ww, y], [ww * 0.42, y - h / tiers * 0.22]);
        }
        f.fillStyle = col; f.beginPath(); f.moveTo(x, top);
        pts.forEach(p => f.lineTo(x + p[0], p[1]));
        f.lineTo(x + w * 0.08, gy); f.lineTo(x - w * 0.08, gy);
        for (let i = pts.length - 1; i >= 0; i--) f.lineTo(x - pts[i][0] * (0.9 + R() * 0.2), pts[i][1]);
        f.closePath(); f.fill();
      };
      const forest = (side, col, hMul) => {
        for (let i = 0; i < 30; i++) {
          const d = -30 + i * 11 + R() * 9;
          if (d > 300) break;
          const h = lerp(240, 70, d / 300) * (0.75 + R() * 0.45) * hMul;
          pine(side < 0 ? d : W - d, H + 8, h, h * 0.2, col);
        }
      };
      forest(-1, '#070a16', 1.12); forest(1, '#070a16', 1.12);
      forest(-1, '#020309', 1); forest(1, '#020309', 1);
      const vg = f.createRadialGradient(W / 2, H * 0.45, H * 0.35, W / 2, H * 0.45, H * 0.98);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
      f.fillStyle = vg; f.fillRect(0, 0, W, H);
    }

    /* ---- dynamic state ---- */
    const bolts = [], sparks = [], ripples = [];
    let nextBolt = 1.2, domeFlash = 0, flashRgb = [200, 230, 255], shooting = null, nextShoot = 6;
    const queued = [];

    function spawnBolt() {
      const left = Math.random() < 0.5;
      const x0 = left ? rand(40, 210) : rand(760, 930), y0 = rand(495, 545);
      const th = left ? rand(0.52, 0.86) * Math.PI : rand(0.14, 0.48) * Math.PI;
      const x1 = DOME.x + DOME.rx * Math.cos(th), y1 = HZ - DOME.ry * Math.sin(th);
      const cx = (x0 + x1) / 2 + (left ? -40 : 40), cy = Math.min(y0, y1) - rand(50, 140);
      const sp = pickOne(SPELLS);
      bolts.push({ x0, y0, cx, cy, x1, y1, th, t: 0, dur: rand(0.75, 1.15), sp, trail: [] });
      sparks.push({ x: x0, y: y0, vx: 0, vy: 0, life: 0.35, max: 0.35, size: 50, spr: sp.spr, grav: 0 });
    }

    function impact(b) {
      const tx = -DOME.rx * Math.sin(b.th), ty = -DOME.ry * Math.cos(b.th);
      ripples.push({ x: b.x1, y: b.y1, age: 0, dur: 2.0, rot: Math.atan2(ty, tx),
        mix: b.sp.rgb.map((v, i) => Math.round(lerp(v, [200, 230, 255][i], 0.3))), rgb: b.sp.rgb });
      domeFlash = Math.min(1.2, domeFlash + 0.8); flashRgb = b.sp.rgb;
      let nx = (b.x1 - DOME.x) / (DOME.rx * DOME.rx), ny = (b.y1 - HZ) / (DOME.ry * DOME.ry);
      const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * TAU, s = rand(50, 250);
        const life = rand(0.45, 1.3);
        sparks.push({ x: b.x1, y: b.y1, vx: Math.cos(a) * s + nx * 90, vy: Math.sin(a) * s + ny * 90,
          life, max: life, size: rand(5, 13), spr: Math.random() < 0.7 ? b.sp.spr : sprWhite, grav: 110 });
      }
      sparks.push({ x: b.x1, y: b.y1, vx: 0, vy: 0, life: 0.6, max: 0.6, size: 230, spr: b.sp.spr, grav: 0 });
      sparks.push({ x: b.x1, y: b.y1, vx: 0, vy: 0, life: 0.25, max: 0.25, size: 60, spr: sprWhite, grav: 0 });
    }

    function frame(dt, t) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.drawImage(sky.c, 0, 0, W, HZ);

      // Twinkling stars.
      for (const s of stars) {
        const a = s.b * (0.55 + 0.45 * Math.sin(t * s.sp + s.ph));
        g.globalAlpha = a; g.fillStyle = s.col;
        g.fillRect(s.x - s.r / 2, s.y - s.r / 2, s.r, s.r);
        if (s.big) {
          g.globalAlpha = a * 0.5;
          g.fillRect(s.x - 4 * a, s.y - 0.3, 8 * a, 0.6); g.fillRect(s.x - 0.3, s.y - 4 * a, 0.6, 8 * a);
        }
      }
      g.globalAlpha = 1;

      // Occasional shooting star.
      nextShoot -= dt;
      if (!shooting && nextShoot <= 0) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        shooting = { x: rand(150, 700), y: rand(25, 150), vx: dir * rand(380, 480), vy: rand(120, 180), life: 0.8 };
        nextShoot = rand(8, 16);
      }
      if (shooting) {
        const s = shooting;
        s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
        const a = clamp(s.life / 0.8, 0, 1) * Math.min(1, (0.8 - s.life) * 8);
        const k = 0.18, gr = g.createLinearGradient(s.x, s.y, s.x - s.vx * k, s.y - s.vy * k);
        gr.addColorStop(0, `rgba(255,255,240,${a})`); gr.addColorStop(1, 'rgba(255,255,240,0)');
        g.strokeStyle = gr; g.lineWidth = 1.3; g.lineCap = 'round';
        g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - s.vx * k, s.y - s.vy * k); g.stroke();
        if (s.life <= 0) shooting = null;
      }

      // Drifting clouds (in front of the moon).
      for (const cl of clouds) {
        cl.x += cl.v * dt;
        if (cl.x > W + 20) cl.x = -cl.L.w - 20;
        g.globalAlpha = cl.a; g.drawImage(cl.L.c, cl.x, cl.y, cl.L.w, cl.L.h);
      }
      g.globalAlpha = 1;

      g.drawImage(sc.c, 0, 0, W, HZ);
      g.globalCompositeOperation = 'lighter';
      for (const f of flicker) {
        const a = 0.35 * Math.max(0, Math.sin(t * f.sp + f.ph) * Math.sin(t * f.sp * 0.37 + f.ph * 2));
        if (a < 0.02) continue;
        g.globalAlpha = a; sprite(g, sprWarm, f.w.x, f.w.y + f.w.h / 2, f.w.big ? 30 : 16);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';

      // Lake with a wavy mirrored castle, moon glitter and depth shading.
      g.drawImage(lake.c, 0, HZ, W, LH);
      for (let r = 0; r < LH; r += 3) {
        const dx = Math.sin(t * 1.6 + r * 0.21) * (0.6 + r * 0.035) + Math.sin(t * 0.9 + r * 0.07) * 0.8;
        g.globalAlpha = 0.55 * (1 - r / 230);
        g.drawImage(flip.c, 0, r * dpr, flip.c.width, 3 * dpr, dx, HZ + r, W, 3);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 26; i++) {
        const y = HZ + 6 + i * 5.3, w = 6 + i * 1.5 + Math.sin(t * 2 + i) * 5;
        const a = 0.16 + 0.13 * Math.sin(t * 3 + i * 1.7);
        if (a <= 0.02) continue;
        g.fillStyle = `rgba(235,232,205,${a})`;
        g.fillRect(MOON.x - w / 2 + Math.sin(t * 1.3 + i * 0.7) * 4, y, w, 1.2);
      }
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = lakeShade; g.fillRect(0, HZ, W, LH);
      const mo = (t * 7) % W;
      g.globalAlpha = 0.9;
      g.drawImage(mist.c, mo - W, HZ - 45, W, 70); g.drawImage(mist.c, mo, HZ - 45, W, 70);
      g.globalAlpha = 1;

      // Protego Maxima: breathing shell, sweeping sheen, sparkles, impact ripples.
      domeFlash = Math.max(0, domeFlash - dt * 1.5);
      g.globalCompositeOperation = 'lighter';
      const da = 0.62 + 0.16 * Math.sin(t * 1.3) + 0.08 * Math.sin(t * 3.7) + domeFlash * 0.9;
      g.globalAlpha = Math.min(1, da); g.drawImage(dm.c, 0, 0, W, HZ);
      if (da > 1) { g.globalAlpha = Math.min(1, da - 1); g.drawImage(dm.c, 0, 0, W, HZ); }
      g.globalAlpha = 1;
      g.save(); g.clip(domePath);
      const span = DOME.rx * 2 + 500, bx = DOME.x - DOME.rx - 250 + ((t * 55) % span);
      const sh = g.createLinearGradient(bx - 90, HZ - DOME.ry, bx + 90, HZ - DOME.ry + 120);
      sh.addColorStop(0, 'rgba(170,210,255,0)'); sh.addColorStop(0.5, 'rgba(170,210,255,0.09)'); sh.addColorStop(1, 'rgba(170,210,255,0)');
      g.fillStyle = sh; g.fillRect(DOME.x - DOME.rx, HZ - DOME.ry, DOME.rx * 2, DOME.ry);
      if (domeFlash > 0.01) {
        g.fillStyle = rgba(flashRgb, domeFlash * 0.11);
        g.fillRect(DOME.x - DOME.rx, HZ - DOME.ry, DOME.rx * 2, DOME.ry);
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.age += dt;
        const a = rp.age / rp.dur;
        if (a >= 1) { ripples.splice(i, 1); continue; }
        const fade = 1 - a, gr0 = 50 + a * 260;
        const gl = g.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, gr0);
        gl.addColorStop(0, rgba(rp.rgb, 0.4 * fade * fade)); gl.addColorStop(1, rgba(rp.rgb, 0));
        g.fillStyle = gl; g.fillRect(rp.x - gr0, rp.y - gr0, gr0 * 2, gr0 * 2);
        for (let j = 0; j < 3; j++) {
          const rr = (a - j * 0.09) * 380;
          if (rr <= 2) continue;
          g.strokeStyle = rgba(rp.mix, fade * (0.75 - j * 0.2)); g.lineWidth = 3.2 - j;
          g.beginPath(); g.ellipse(rp.x, rp.y, rr, rr * 0.62, rp.rot, 0, TAU); g.stroke();
        }
      }
      g.restore();
      for (const s of domeSparks) {
        const a = Math.pow(Math.max(0, Math.sin(t * s.sp + s.ph)), 8);
        if (a < 0.03) continue;
        g.globalAlpha = a * 0.8; sprite(g, sprBlue, s.x, s.y, 10);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';

      g.drawImage(fg.c, 0, 0, W, H);

      // Spells from the forest.
      nextBolt -= dt;
      if (nextBolt <= 0) {
        spawnBolt();
        const extra = Math.random() < 0.3 ? 1 + Math.floor(Math.random() * 2) : 0;
        for (let i = 0; i < extra; i++) queued.push(rand(0.15, 0.6) * (i + 1));
        nextBolt = rand(1.4, 3.6);
      }
      for (let i = queued.length - 1; i >= 0; i--) {
        queued[i] -= dt;
        if (queued[i] <= 0) { queued.splice(i, 1); spawnBolt(); }
      }
      g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.t += dt;
        const u = Math.min(1, b.t / b.dur), iu = 1 - u;
        const x = iu * iu * b.x0 + 2 * iu * u * b.cx + u * u * b.x1, y = iu * iu * b.y0 + 2 * iu * u * b.cy + u * u * b.y1;
        b.trail.push(x, y);
        if (b.trail.length > 36) b.trail.splice(0, 2);
        const n = b.trail.length / 2;
        for (let k = 1; k < n; k++) {
          const f = k / n;
          g.strokeStyle = rgba(b.sp.rgb, f * 0.8); g.lineWidth = 0.8 + f * 3.6;
          g.beginPath(); g.moveTo(b.trail[k * 2 - 2], b.trail[k * 2 - 1]); g.lineTo(b.trail[k * 2], b.trail[k * 2 + 1]); g.stroke();
          if (f > 0.6) {
            g.strokeStyle = `rgba(255,255,255,${(f - 0.6) * 1.6})`; g.lineWidth = 1.1;
            g.beginPath(); g.moveTo(b.trail[k * 2 - 2], b.trail[k * 2 - 1]); g.lineTo(b.trail[k * 2], b.trail[k * 2 + 1]); g.stroke();
          }
        }
        sprite(g, b.sp.spr, x, y, 34); sprite(g, sprWhite, x, y, 9);
        if (Math.random() < 0.6) {
          sparks.push({ x, y, vx: rand(-25, 25), vy: rand(-25, 25), life: 0.4, max: 0.4, size: rand(4, 8), spr: b.sp.spr, grav: 40 });
        }
        if (u >= 1) { impact(b); bolts.splice(i, 1); }
      }
      const drag = Math.pow(0.2, dt);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life -= dt;
        if (s.life <= 0) { sparks[i] = sparks[sparks.length - 1]; sparks.pop(); continue; }
        s.vx *= drag; s.vy = s.vy * drag + s.grav * dt;
        s.x += s.vx * dt; s.y += s.vy * dt;
        const a = s.life / s.max;
        g.globalAlpha = s.grav ? Math.min(1, a * 1.5) : a * a;
        sprite(g, s.spr, s.x, s.y, s.grav ? s.size * (0.5 + 0.5 * a) : s.size);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }

    container.appendChild(cv);
    const stop = startLoop(frame);
    return { destroy() { stop(); cv.remove(); } };
  }

  /* ======================================================================
   * 2. Marauder's Map floor track
   * ==================================================================== */

  function mountMap(container, opts) {
    opts = opts || {};
    const W = 820, H = 170, dpr = getDpr();
    const floors = Math.max(2, Math.round(opts.floors || 8));
    let floor = clamp(Math.round(opts.floor || 1), 1, floors + 1); // floors + 1 = run finished
    const bossLabel = opts.bossLabel == null ? 'Végső csata' : String(opts.bossLabel);
    const title = 'Esküszöm, hogy rosszban sántikálok';
    const cv = makeCanvas(W, H, dpr, 'menuart-map');
    const g = cv.getContext('2d');
    const ink = a => `rgba(58,32,16,${a})`;
    const TITLE_FONT = 'italic 21px "Segoe Script", "Lucida Handwriting", "Brush Script MT", Georgia, serif';
    const LABEL_FONT = 'italic 12px Georgia, "Times New Roman", serif';

    /* ---- aged parchment (static) ---- */
    const pa = makeLayer(W, H, dpr);
    {
      const p = pa.g, r = rng(77), edge = [];
      for (let x = 4; x < W - 4; x += 7) edge.push([x, 3 + r() * 3]);
      for (let y = 4; y < H - 4; y += 7) edge.push([W - 3 - r() * 3, y]);
      for (let x = W - 4; x > 4; x -= 7) edge.push([x, H - 3 - r() * 3]);
      for (let y = H - 4; y > 4; y -= 7) edge.push([3 + r() * 3, y]);
      const outline = new Path2D();
      edge.forEach((e, i) => (i ? outline.lineTo(e[0], e[1]) : outline.moveTo(e[0], e[1])));
      outline.closePath();
      const base = p.createLinearGradient(0, 0, W, H);
      base.addColorStop(0, '#efe0b6'); base.addColorStop(0.5, '#e6d2a0'); base.addColorStop(1, '#ead8aa');
      p.save(); p.shadowColor = 'rgba(0,0,0,0.5)'; p.shadowBlur = 5; p.shadowOffsetY = 1.5;
      p.fillStyle = base; p.fill(outline); p.restore();
      p.save(); p.clip(outline);
      const blob = (x, y, rad, col, a) => {
        const gr = p.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, rgba(col, a)); gr.addColorStop(1, rgba(col, 0));
        p.fillStyle = gr; p.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      };
      for (let i = 0; i < 18; i++) blob(r() * W, r() * H, 40 + r() * 90, [185, 140, 80], 0.09);
      for (let i = 0; i < 8; i++) blob(r() * W, r() * H, 30 + r() * 70, [255, 248, 225], 0.2);
      for (let i = 0; i < 4; i++) {
        const x = r() * W, y = r() * H, rad = 14 + r() * 26;
        blob(x, y, rad, [140, 95, 40], 0.14);
        p.strokeStyle = 'rgba(130,85,35,0.10)'; p.lineWidth = 1.2;
        p.beginPath(); p.arc(x, y, rad * 0.8, r() * TAU, r() * TAU + 4); p.stroke();
      }
      // Coffee-cup ring.
      const cx = W * (0.62 + r() * 0.2), cy = H * (0.55 + r() * 0.2), cr = 24;
      p.strokeStyle = 'rgba(125,80,32,0.15)'; p.lineWidth = 2.6;
      p.beginPath(); p.arc(cx, cy, cr, 0.3, 5.4); p.stroke();
      p.strokeStyle = 'rgba(125,80,32,0.07)'; p.lineWidth = 1;
      p.beginPath(); p.arc(cx + 1, cy, cr - 3.5, 0.8, 5.9); p.stroke();
      for (let i = 0; i < 1800; i++) {
        p.fillStyle = `rgba(110,75,35,${0.03 + r() * 0.07})`;
        const s = 0.6 + r() * 1.3;
        p.fillRect(r() * W, r() * H, s, s);
      }
      p.lineWidth = 0.6;
      for (let i = 0; i < 160; i++) {
        const x = r() * W, y = r() * H, a = r() * TAU, l = 3 + r() * 8;
        p.strokeStyle = 'rgba(120,85,40,0.06)';
        p.beginPath(); p.moveTo(x, y); p.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); p.stroke();
      }
      // Folded panels: alternating shading, crease lines with a highlight edge.
      for (let k = 0; k < 4; k++) {
        const xa = W * k / 4, xb = W * (k + 1) / 4;
        const lg = p.createLinearGradient(k % 2 ? xb : xa, 0, k % 2 ? xa : xb, 0);
        lg.addColorStop(0, 'rgba(255,250,235,0.12)'); lg.addColorStop(0.5, 'rgba(255,250,235,0)'); lg.addColorStop(1, 'rgba(90,60,25,0.09)');
        p.fillStyle = lg; p.fillRect(xa, 0, xb - xa, H);
      }
      for (let k = 1; k < 4; k++) {
        const x = W * k / 4;
        p.strokeStyle = 'rgba(100,68,32,0.24)'; p.lineWidth = 1;
        p.beginPath();
        for (let y = 0; y <= H; y += 10) { const xx = x + Math.sin(y * 0.09 + k) * 0.6; y ? p.lineTo(xx, y) : p.moveTo(xx, y); }
        p.stroke();
        p.strokeStyle = 'rgba(255,252,240,0.45)';
        p.beginPath(); p.moveTo(x + 1.3, 0); p.lineTo(x + 1.3, H); p.stroke();
      }
      p.strokeStyle = 'rgba(100,68,32,0.10)';
      p.beginPath(); p.moveTo(0, H / 2); p.lineTo(W, H / 2); p.stroke();
      p.strokeStyle = 'rgba(255,252,240,0.25)';
      p.beginPath(); p.moveTo(0, H / 2 + 1.2); p.lineTo(W, H / 2 + 1.2); p.stroke();
      // Burnt, darkened edges.
      p.lineJoin = 'round';
      [[28, 0.08], [16, 0.11], [7, 0.15]].forEach(e => { p.strokeStyle = `rgba(130,85,35,${e[1]})`; p.lineWidth = e[0]; p.stroke(outline); });
      p.strokeStyle = 'rgba(90,55,20,0.5)'; p.lineWidth = 2; p.stroke(outline);
      p.restore();
    }

    /* ---- geometry: nodes and hand-drawn path segments ---- */
    const WOB = [0, -14, 10, -9, 14, -12, 7, -3];
    const nodes = [];
    const nx0 = 74, nx1 = W - 96;
    for (let i = 0; i < floors; i++) nodes.push({ x: nx0 + (nx1 - nx0) * i / (floors - 1), y: 100 + WOB[i % 8] });
    const start = { x: 22, y: nodes[0].y + 24 };

    function buildSeg(a, b, bend, seed) {
      const r = rng(seed), n = 40, pts = [], len = [0], ph = r() * 6;
      const c1x = lerp(a.x, b.x, 0.33), c1y = a.y + bend, c2x = lerp(a.x, b.x, 0.67), c2y = b.y - bend;
      for (let i = 0; i <= n; i++) {
        const u = i / n, iu = 1 - u;
        const x = iu * iu * iu * a.x + 3 * iu * iu * u * c1x + 3 * iu * u * u * c2x + u * u * u * b.x;
        const y = iu * iu * iu * a.y + 3 * iu * iu * u * c1y + 3 * iu * u * u * c2y + u * u * u * b.y
          + Math.sin(u * Math.PI * 3 + ph) * 0.7 * Math.sin(u * Math.PI);
        pts.push(x, y);
        if (i) len.push(len[i - 1] + Math.hypot(x - pts[i * 2 - 2], y - pts[i * 2 - 1]));
      }
      return { pts, len, total: len[n] };
    }
    function pointAt(seg, d) {
      const L = seg.len, n = L.length - 1;
      d = clamp(d, 0, seg.total);
      let i = 1;
      while (i < n && L[i] < d) i++;
      const f = (d - L[i - 1]) / ((L[i] - L[i - 1]) || 1);
      const ax = seg.pts[i * 2 - 2], ay = seg.pts[i * 2 - 1], bx = seg.pts[i * 2], by = seg.pts[i * 2 + 1];
      return { x: lerp(ax, bx, f), y: lerp(ay, by, f), ang: Math.atan2(by - ay, bx - ax) };
    }
    const entry = buildSeg(start, nodes[0], -12, 99);
    const segs = [];
    for (let i = 0; i < floors - 1; i++) segs.push(buildSeg(nodes[i], nodes[i + 1], (i % 2 ? 1 : -1) * (15 + (i * 7) % 9), 100 + i));
    const nodeDist = [entry.total];
    for (let i = 0; i < segs.length; i++) nodeDist.push(nodeDist[i] + segs[i].total);
    const totalLen = nodeDist[floors - 1];

    // Draw-in timeline (seconds after mount).
    const T_TITLE = 1.1, T_PATH0 = 0.35, T_PATH1 = 2.1, T_DONE = 2.5;

    function strokePartial(c, seg, upto, dashed, alpha) {
      if (upto <= 0) return;
      const n = seg.len.length - 1;
      c.beginPath(); c.moveTo(seg.pts[0], seg.pts[1]);
      for (let i = 1; i <= n; i++) {
        if (seg.len[i] >= upto) {
          const p = pointAt(seg, upto); c.lineTo(p.x, p.y); break;
        }
        c.lineTo(seg.pts[i * 2], seg.pts[i * 2 + 1]);
      }
      c.setLineDash(dashed ? [4, 5] : []);
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = ink(alpha); c.lineWidth = dashed ? 1.3 : 1.8; c.stroke();
      if (!dashed) {
        c.save(); c.translate(0.6, 0.5); c.strokeStyle = ink(alpha * 0.35); c.lineWidth = 0.8; c.stroke(); c.restore();
      }
      c.setLineDash([]);
    }

    function inkCircle(c, x, y, r, a, lw) {
      c.strokeStyle = ink(a); c.lineWidth = lw;
      c.beginPath(); c.arc(x, y, r, -0.3, TAU - 0.15); c.stroke();
      c.strokeStyle = ink(a * 0.4); c.lineWidth = lw * 0.5;
      c.beginPath(); c.arc(x + 0.5, y - 0.3, r + 0.6, 0.6, TAU + 0.2); c.stroke();
    }

    function castleMark(c, x, y, s, state, a) {
      c.save(); c.translate(x, y); c.scale(s, s);
      const shape = new Path2D();
      const tw = (x0, w, top, tip) => {
        shape.moveTo(x0, 10); shape.lineTo(x0, top); shape.lineTo(x0 - 1, top);
        shape.lineTo(x0 + w / 2, tip); shape.lineTo(x0 + w + 1, top); shape.lineTo(x0 + w, top); shape.lineTo(x0 + w, 10); shape.closePath();
      };
      shape.rect(-11, 0, 22, 10);
      tw(-14, 7, -3, -12); tw(-4.5, 9, -8, -20); tw(7, 7, -3, -12);
      if (state !== 'future') {
        c.fillStyle = ink(0.88 * a); c.fill(shape);
        c.fillStyle = `rgba(240,220,170,${a})`;
        [[-10.5, 1], [0, -3], [10.5, 1]].forEach(w => c.fillRect(w[0] - 0.8, w[1], 1.6, 2.6));
        c.beginPath(); c.moveTo(-2.4, 10); c.lineTo(-2.4, 6); c.arc(0, 6, 2.4, Math.PI, TAU); c.lineTo(2.4, 10); c.closePath(); c.fill();
      } else {
        c.save(); c.clip(shape);
        c.strokeStyle = ink(0.3 * a); c.lineWidth = 0.6;
        for (let k = -30; k < 30; k += 3) { c.beginPath(); c.moveTo(k, 12); c.lineTo(k + 24, -22); c.stroke(); }
        c.restore();
      }
      c.strokeStyle = ink(0.9 * a); c.lineWidth = 1.1; c.lineJoin = 'round'; c.stroke(shape);
      // Crown above the central spire, gilded.
      const crown = new Path2D();
      crown.moveTo(-6, -23); crown.lineTo(-6.5, -29); crown.lineTo(-3, -26); crown.lineTo(0, -31.5);
      crown.lineTo(3, -26); crown.lineTo(6.5, -29); crown.lineTo(6, -23); crown.closePath();
      c.fillStyle = `rgba(201,154,46,${0.9 * a})`; c.fill(crown);
      c.strokeStyle = ink(0.9 * a); c.lineWidth = 0.9; c.stroke(crown);
      c.fillStyle = ink(0.9 * a);
      [[-6.5, -29.6], [0, -32.4], [6.5, -29.6]].forEach(q => { c.beginPath(); c.arc(q[0], q[1], 1, 0, TAU); c.fill(); });
      c.restore();
    }

    function drawNode(c, i, app) {
      if (app <= 0) return;
      const nd = nodes[i], k = Math.min(1, app);
      const s = 1 + 0.25 * Math.sin(k * Math.PI) * (1 - k * 0.5); // small ink "pop"
      const state = i < floor - 1 ? 'done' : i === floor - 1 ? 'cur' : 'future';
      c.save(); c.globalAlpha = k;
      if (i === floors - 1) {
        castleMark(c, nd.x, nd.y, 1.05 * s, state, 1);
      } else if (state === 'done') {
        c.fillStyle = ink(0.85); c.beginPath(); c.arc(nd.x, nd.y, 7 * s, 0, TAU); c.fill();
        inkCircle(c, nd.x, nd.y, 7 * s, 0.9, 1.2);
        c.fillStyle = 'rgba(236,220,175,0.9)'; c.beginPath(); c.arc(nd.x - 2, nd.y - 2, 1.6, 0, TAU); c.fill();
      } else if (state === 'cur') {
        c.fillStyle = 'rgba(236,222,180,1)'; c.beginPath(); c.arc(nd.x, nd.y, 10 * s, 0, TAU); c.fill();
        inkCircle(c, nd.x, nd.y, 10 * s, 0.95, 1.6);
        c.fillStyle = ink(0.9); c.beginPath(); c.arc(nd.x, nd.y, 4.5 * s, 0, TAU); c.fill();
      } else {
        c.fillStyle = 'rgba(234,218,172,1)'; c.beginPath(); c.arc(nd.x, nd.y, 6.5 * s, 0, TAU); c.fill();
        inkCircle(c, nd.x, nd.y, 6.5 * s, 0.6, 1.1);
      }
      const la = clamp((app - 1) / 0.6, 0, 1);
      if (la > 0) {
        c.globalAlpha = la;
        c.font = LABEL_FONT; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
        c.fillStyle = ink(state === 'future' ? 0.6 : 0.9);
        if (i === floors - 1) c.fillText(bossLabel, nd.x, nd.y + 27);
        else c.fillText(String(i + 1), nd.x, nd.y + 24);
      }
      c.restore();
    }

    let titleW = 0;
    function drawInk(c, e) {
      // Double ruled border with corner flourishes.
      const ba = 0.38 * clamp(e / 0.8, 0, 1);
      if (ba > 0) {
        c.strokeStyle = ink(ba); c.lineWidth = 1; c.strokeRect(11, 10, W - 22, H - 20);
        c.strokeStyle = ink(ba * 0.6); c.lineWidth = 0.6; c.strokeRect(14.5, 13.5, W - 29, H - 27);
        c.lineWidth = 0.9; c.strokeStyle = ink(ba);
        [[18, 17, 1, 1], [W - 18, 17, -1, 1], [18, H - 17, 1, -1], [W - 18, H - 17, -1, -1]].forEach(q => {
          c.beginPath(); c.moveTo(q[0], q[1] + q[3] * 10); c.quadraticCurveTo(q[0], q[1], q[0] + q[2] * 10, q[1]); c.stroke();
          c.beginPath(); c.arc(q[0] + q[2] * 4, q[1] + q[3] * 4, 2, 0, TAU); c.stroke();
        });
      }
      // Title written in from left to right with a wet ink front.
      c.font = TITLE_FONT; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      if (!titleW) titleW = c.measureText(title).width;
      const tx = (W - titleW) / 2, ty = 38;
      const ft = clamp(e / T_TITLE, 0, 1);
      if (ft > 0) {
        const fx = tx - 6 + (titleW + 12) * ft;
        c.save(); c.beginPath(); c.rect(0, 0, fx, 56); c.clip();
        c.fillStyle = ink(0.9); c.fillText(title, tx, ty);
        c.restore();
        if (ft < 1) {
          const gr = c.createRadialGradient(fx, ty - 7, 0, fx, ty - 7, 12);
          gr.addColorStop(0, ink(0.35)); gr.addColorStop(1, ink(0));
          c.fillStyle = gr; c.fillRect(fx - 12, ty - 19, 24, 24);
        }
      }
      // Flourish under the title, drawn from the centre outward.
      const fl = clamp((e - 0.8) / 0.6, 0, 1);
      if (fl > 0) {
        const half = titleW * 0.42 * fl, cx = W / 2, y = 49;
        c.strokeStyle = ink(0.7); c.lineWidth = 1;
        c.beginPath();
        for (let x = -half; x <= half; x += 3) { const yy = y + Math.sin(x * 0.09) * 1.6 * (1 - Math.abs(x) / (titleW * 0.45)); x === -half ? c.moveTo(cx + x, yy) : c.lineTo(cx + x, yy); }
        c.stroke();
        c.fillStyle = ink(0.8); c.beginPath();
        c.moveTo(cx, y - 3.5); c.lineTo(cx + 3, y); c.lineTo(cx, y + 3.5); c.lineTo(cx - 3, y); c.closePath(); c.fill();
      }
      // Path, revealed progressively along its length.
      const drawn = totalLen * clamp((e - T_PATH0) / (T_PATH1 - T_PATH0), 0, 1) + (e >= T_PATH1 ? 1e6 : 0);
      strokePartial(c, entry, drawn, true, 0.45);
      for (let i = 0; i < segs.length; i++) strokePartial(c, segs[i], drawn - nodeDist[i], i >= floor - 1, i >= floor - 1 ? 0.5 : 0.85);
      for (let i = 0; i < floors; i++) drawNode(c, i, (drawn - nodeDist[i]) / 26);
    }

    /* ---- footprints walking from the previous node to the current one ---- */
    let steps = [], period = 1;
    const STEP_GAP = 0.5;
    function buildSteps() {
      steps = [];
      if (floor > floors) return;
      const seg = floor === 1 ? entry : segs[floor - 2];
      const dA = floor === 1 ? 5 : 13, dB = seg.total - (floor === floors ? 22 : 16);
      let k = 0;
      for (let d = dA; d <= dB; d += 8.5, k++) {
        const p = pointAt(seg, d), side = k % 2 ? 1 : -1;
        steps.push({ x: p.x - Math.sin(p.ang) * side * 3.2, y: p.y + Math.cos(p.ang) * side * 3.2, ang: p.ang, side,
          at: Math.floor(k / 2) * STEP_GAP + (k % 2) * 0.2 });
      }
      period = (steps.length ? steps[steps.length - 1].at : 0) + 3.6;
    }
    function footprint(c, s, a) {
      c.save(); c.translate(s.x, s.y); c.rotate(s.ang);
      c.fillStyle = ink(0.78 * a);
      c.beginPath(); c.ellipse(1.3, s.side * 0.2, 2.6, 1.55, s.side * 0.12, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(-2.5, 0, 1.35, 1.25, 0, 0, TAU); c.fill();
      c.restore();
    }

    let inkCache = null, t0 = null;
    function bake() {
      inkCache = makeLayer(W, H, dpr);
      drawInk(inkCache.g, 1e3);
    }

    function frame(dt, t) {
      if (t0 === null) t0 = t;
      const e = t - t0;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, W, H);
      g.drawImage(pa.c, 0, 0, W, H);
      // Warm glow under the current node, as if the spot were lit by a wand.
      if (floor <= floors) {
        const nd = nodes[floor - 1], boss = floor === floors;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.6), rad = boss ? 40 : 30;
        const a = clamp((e - T_PATH1 + 0.3) / 0.6, 0, 1) * (0.32 + 0.2 * pulse);
        if (a > 0) {
          const gr = g.createRadialGradient(nd.x, nd.y, 0, nd.x, nd.y, rad);
          gr.addColorStop(0, `rgba(232,196,106,${a})`); gr.addColorStop(0.5, `rgba(232,180,90,${a * 0.45})`); gr.addColorStop(1, 'rgba(232,196,106,0)');
          g.fillStyle = gr; g.fillRect(nd.x - rad, nd.y - rad, rad * 2, rad * 2);
        }
      }
      if (e < T_DONE) drawInk(g, e);
      else { if (!inkCache) bake(); g.drawImage(inkCache.c, 0, 0, W, H); }

      if (floor <= floors && e > T_PATH1) {
        const nd = nodes[floor - 1];
        const ph = ((e - T_PATH1) % 2.4) / 2.4, rr = (floor === floors ? 18 : 11) + ph * 16;
        g.strokeStyle = ink(0.4 * (1 - ph)); g.lineWidth = 1;
        g.beginPath(); g.arc(nd.x, nd.y, rr, 0, TAU); g.stroke();
        const tc = (e - T_PATH1) % period;
        for (const s of steps) {
          const age = tc - s.at;
          if (age <= 0) continue;
          const a = age < 0.25 ? age / 0.25 : age < 2.0 ? 1 : age < 2.8 ? 1 - (age - 2.0) / 0.8 : 0;
          if (a > 0) footprint(g, s, a);
        }
      }
    }

    buildSteps();
    container.appendChild(cv);
    const stop = startLoop(frame);
    return {
      destroy() { stop(); cv.remove(); },
      // Optional: move the marker without remounting (re-inks instantly, no draw-in).
      setFloor(n) {
        floor = clamp(Math.round(n || 1), 1, floors + 1);
        buildSteps(); inkCache = null;
      },
    };
  }

  /* ======================================================================
   * 3. Fireworks overlay (with the Weasleys' fire-breathing dragon)
   * ==================================================================== */

  function mountFireworks(container) {
    const cv = document.createElement('canvas');
    cv.className = 'menuart-fireworks';
    Object.assign(cv.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
      pointerEvents: 'none', display: 'block', background: 'transparent', border: 'none' });
    const g = cv.getContext('2d');
    let W = 1, H = 1, dpr = getDpr();
    function resize() {
      W = Math.max(1, container.clientWidth); H = Math.max(1, container.clientHeight); dpr = getDpr();
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    container.appendChild(cv);
    resize();
    let ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(resize); ro.observe(container); } else window.addEventListener('resize', resize);
    window.addEventListener('uizoom', resize); // the zoom of #app changed: same CSS size, new pixel ratio

    const PAL = {
      gold: [255, 200, 95], red: [255, 70, 60], green: [80, 255, 120], blue: [100, 165, 255], violet: [195, 110, 255],
      silver: [220, 228, 255], orange: [255, 140, 50], pink: [255, 110, 185], white: [255, 250, 240],
    };
    const SPR = {};
    Object.keys(PAL).forEach(k => { SPR[k] = glowSprite(PAL[k], 0.5); });
    const COLS = ['gold', 'red', 'green', 'blue', 'violet', 'pink', 'orange', 'silver'];
    const MAX = 1200;
    const parts = [], rockets = [];

    function add(x, y, vx, vy, life, size, spr, o) {
      if (parts.length >= MAX) return null;
      o = o || {};
      const p = { x, y, vx, vy, life, max: life, size, spr, grav: o.grav == null ? 70 : o.grav, drag: o.drag == null ? 1.2 : o.drag,
        tw: !!o.tw, flash: !!o.flash, tail: o.tail || null, tailSize: o.tailSize || 5, tailLife: o.tailLife || 0.8,
        tailRate: o.tailRate || 0.03, tailT: 0, split: o.split || null, ph: Math.random() * TAU };
      parts.push(p);
      return p;
    }

    function launch() {
      const x = rand(W * 0.12, W * 0.88), y = H + 10, ty = rand(H * 0.12, H * 0.45), G = 150;
      const type = pickOne(['peony', 'peony', 'comet', 'willow', 'ring', 'crossette', 'comet']);
      let c1 = pickOne(COLS), c2 = pickOne(COLS);
      if (type === 'willow') { c1 = 'gold'; c2 = 'orange'; }
      if (type === 'comet') { c1 = 'silver'; c2 = pickOne(['blue', 'violet', 'gold']); }
      rockets.push({ x, y, vx: rand(-25, 25), vy: -Math.sqrt(2 * G * (y - ty)), G, type, c1, c2, tr: 0 });
    }

    function burst(x, y, type, c1, c2) {
      const sc = clamp(Math.min(W, H) / 620, 0.55, 1.6);
      add(x, y, 0, 0, 0.32, clamp(Math.min(W, H) * 0.3, 90, 230), SPR[c1], { grav: 0, drag: 0, flash: true });
      if (type === 'peony') {
        const n = 84;
        for (let i = 0; i < n; i++) {
          const a = i / n * TAU + rand(-0.04, 0.04), s = 155 * sc * rand(0.82, 1);
          add(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(1.2, 1.7), 10, SPR[Math.random() < 0.85 ? c1 : c2], { grav: 55, drag: 1.4, tw: Math.random() < 0.3 });
        }
        for (let i = 0; i < 30; i++) {
          const a = Math.random() * TAU, s = 70 * sc * rand(0.6, 1);
          add(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.9, 1.3), 8, SPR[c2], { grav: 50, drag: 1.5 });
        }
      } else if (type === 'willow') {
        for (let i = 0; i < 64; i++) {
          const a = Math.random() * TAU, s = 115 * sc * Math.sqrt(Math.random() * 0.6 + 0.4);
          add(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(2.2, 2.9), 7, SPR.gold, { grav: 38, drag: 1.7, tail: SPR.orange, tailSize: 4, tailLife: 0.7, tailRate: 0.06 });
        }
      } else if (type === 'comet') {
        // Silver comets trailing long, twinkling star tails.
        const n = 16 + Math.floor(Math.random() * 6);
        for (let i = 0; i < n; i++) {
          const a = i / n * TAU + rand(-0.1, 0.1), s = 185 * sc * rand(0.85, 1.05);
          add(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(1.8, 2.3), 13, SPR.silver, { grav: 55, drag: 1.0, tail: SPR.silver, tailSize: 5, tailLife: 1.0, tailRate: 0.034 });
        }
        for (let i = 0; i < 24; i++) {
          const a = Math.random() * TAU, s = 60 * sc * Math.random();
          add(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.8, 1.3), 7, SPR[c2], { grav: 40, drag: 1.4, tw: true });
        }
      } else if (type === 'ring') {
        const tilt = Math.random() * Math.PI, flat = rand(0.3, 0.8), n = 60, ct = Math.cos(tilt), st = Math.sin(tilt);
        for (let i = 0; i < n; i++) {
          const a = i / n * TAU, ux = Math.cos(a), uy = Math.sin(a) * flat, s = 150 * sc;
          add(x, y, (ux * ct - uy * st) * s, (ux * st + uy * ct) * s, rand(1.3, 1.6), 10, SPR[c1], { grav: 45, drag: 1.3 });
        }
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * TAU, s = 40 * sc * Math.random();
          add(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(1, 1.5), 8, SPR[c2], { grav: 30, drag: 1.5, tw: true });
        }
      } else {
        // Crossette: a dozen stars that each crack into four.
        for (let i = 0; i < 12; i++) {
          const a = i / 12 * TAU, s = 140 * sc;
          add(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.75, 11, SPR[c1], { grav: 60, drag: 1.0, tail: SPR[c1], tailSize: 5, tailLife: 0.35, tailRate: 0.035, split: c2 });
        }
      }
    }

    /* ---- the dragon made of green and gold sparks ---- */
    let dragon = null, nextDragon = rand(5, 8), T = 0;
    function spawnDragon() {
      const dir = Math.random() < 0.5 ? 1 : -1;
      const L = clamp(Math.min(W * 0.42, H * 0.9), 200, 520);
      dragon = { dir, L, t: 0, speed: clamp(W / 5.5, 170, 340), x0: dir > 0 ? -60 : W + 60, y0: H * rand(0.25, 0.45), amp: H * 0.07,
        ph1: rand(0, TAU), ph2: rand(0, TAU) };
    }
    function dragonPt(d, u) {
      return { x: d.x0 + d.dir * u, y: d.y0 + d.amp * Math.sin(u * 0.008 + d.ph1) + d.amp * 0.4 * Math.sin(u * 0.019 + d.ph2) };
    }
    function thick(f) {
      if (f < 0.14) return 0.42 + f / 0.14 * 0.25;
      if (f < 0.42) return 0.67 + 0.33 * Math.sin((f - 0.14) / 0.28 * Math.PI);
      return 0.67 * Math.pow(1 - (f - 0.42) / 0.58, 1.3) + 0.04;
    }
    function dots(ax, ay, bx, by, gap, spr, size) {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / gap));
      for (let k = 0; k <= n; k++) sprite(g, spr, lerp(ax, bx, k / n), lerp(ay, by, k / n), size);
    }
    function dotsQuad(ax, ay, cx, cy, bx, by, gap, spr, size) {
      const n = Math.max(2, Math.ceil((Math.hypot(cx - ax, cy - ay) + Math.hypot(bx - cx, by - cy)) / gap));
      for (let k = 0; k <= n; k++) {
        const u = k / n, iu = 1 - u;
        sprite(g, spr, iu * iu * ax + 2 * iu * u * cx + u * u * bx, iu * iu * ay + 2 * iu * u * cy + u * u * by, size);
      }
    }

    function drawDragon(dt) {
      const d = dragon;
      d.t += dt;
      const N = 44, ds = d.L / N, uh = d.t * d.speed;
      const P = [];
      for (let i = 0; i <= N + 1; i++) P.push(dragonPt(d, uh - i * ds));
      const TH = d.L * 0.05;
      const fadeIn = Math.min(1, d.t / 0.6);
      const sG = SPR.green, sY = SPR.gold;
      // Frame of reference per spine point: forward tangent and an "up" vector.
      const frameAt = i => {
        const a = P[Math.max(0, i - 1)], b = P[i + 1];
        let tx = a.x - b.x, ty = a.y - b.y;
        const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        let ux = ty, uy = -tx;
        if (d.dir < 0) { ux = -ux; uy = -uy; }
        return { tx, ty, ux, uy };
      };
      const loc = (p, f, a, b) => ({ x: p.x + f.tx * a + f.ux * b, y: p.y + f.ty * a + f.uy * b });

      // Wings (far wing first, dimmer).
      const fs = frameAt(9), root = P[9], rear = P[17], S = d.L * 0.42;
      const wing = (phase, mul, alpha, shift) => {
        const up = lerp(-0.55, 1.0, 0.5 + 0.5 * Math.sin(T * 5.5 + phase)) * mul;
        const sw = 0.8 + 0.2 * Math.abs(up);
        const rt = loc(root, fs, shift, 0), rr = loc(rear, fs, shift, 0);
        const E = loc(root, fs, 0.15 * S * sw + shift, (0.55 * up + 0.05) * S);
        const t1 = loc(root, fs, -0.05 * S * sw + shift, 1.0 * up * S);
        const t2 = loc(root, fs, -0.35 * S * sw + shift, 0.88 * up * S);
        const t3 = loc(root, fs, -0.62 * S * sw + shift, 0.6 * up * S);
        g.globalAlpha = alpha * fadeIn;
        dots(rt.x, rt.y, E.x, E.y, 6, sY, 6);
        dots(E.x, E.y, t1.x, t1.y, 7, sY, 5); dots(E.x, E.y, t2.x, t2.y, 7, sY, 5); dots(E.x, E.y, t3.x, t3.y, 7, sY, 5);
        sprite(g, sY, E.x, E.y, 10);
        const memb = (a, b) => {
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          dotsQuad(a.x, a.y, lerp(mx, E.x, 0.28), lerp(my, E.y, 0.28), b.x, b.y, 6, sG, 7);
        };
        memb(t1, t2); memb(t2, t3); memb(t3, rr);
        dots(rt.x, rt.y, t1.x, t1.y, 9, sG, 5);
      };
      wing(0.35, 0.85, 0.45, -0.08 * S);

      // Body: back and belly outlines, glowing volume, golden spine and dorsal spikes.
      for (let i = 1; i < N; i++) {
        const p = P[i], f = frameAt(i), w = TH * thick(i / N);
        const shimmer = 0.7 + 0.3 * Math.sin(T * 8 - i * 0.5);
        g.globalAlpha = fadeIn * shimmer;
        sprite(g, sG, p.x + f.ux * w, p.y + f.uy * w, 7);
        sprite(g, sG, p.x - f.ux * w, p.y - f.uy * w, 6);
        if (i % 2 === 0) sprite(g, sY, p.x, p.y, 4);
        if (i % 3 === 0 && i > 2 && i < N * 0.82) {
          const tip = loc(p, f, -TH * 0.35, w + TH * 0.55 * thick(i / N) + 2);
          dots(p.x + f.ux * w, p.y + f.uy * w, tip.x, tip.y, 4, sY, 4);
        }
        if (i % 3 === 1) { g.globalAlpha = 0.16 * fadeIn; sprite(g, sG, p.x, p.y, w * 3.6); }
      }
      // Spade-shaped tail tip.
      {
        const f = frameAt(N - 1), p = P[N - 1], s = TH * 0.55;
        g.globalAlpha = fadeIn;
        const a = loc(p, f, -s * 1.6, 0), b = loc(p, f, -s * 0.5, s * 0.8), c = loc(p, f, -s * 0.5, -s * 0.8);
        dots(p.x, p.y, b.x, b.y, 4, sY, 5); dots(b.x, b.y, a.x, a.y, 4, sY, 5);
        dots(a.x, a.y, c.x, c.y, 4, sY, 5); dots(c.x, c.y, p.x, p.y, 4, sY, 5);
      }
      // Legs with claws, paddling.
      [12, 25].forEach((li, n) => {
        const p = P[li], f = frameAt(li), w = TH * thick(li / N), sw = Math.sin(T * 6 + n * 2) * 0.3;
        const hip = loc(p, f, 0, -w), knee = loc(p, f, TH * (0.3 + sw), -w - TH * 0.8), foot = loc(p, f, -TH * (0.35 - sw), -w - TH * 1.35);
        g.globalAlpha = fadeIn;
        dots(hip.x, hip.y, knee.x, knee.y, 4, sY, 5); dots(knee.x, knee.y, foot.x, foot.y, 4, sY, 5);
        for (let c = -1; c <= 1; c++) { const cl = loc(foot, f, TH * 0.35, -TH * 0.12 * c - TH * 0.12); sprite(g, sY, cl.x, cl.y, 4); }
      });
      wing(0, 1, 1, 0);

      // Head with horns, glowing eye and a jaw that opens to breathe fire.
      const f0 = frameAt(0), h = P[0], u = TH;
      const breathing = d.t > 1 && (d.t % 3.2) < 0.9;
      const jaw = breathing ? 0.45 : 0.1 + 0.05 * Math.sin(T * 4);
      g.globalAlpha = fadeIn;
      const upper = [[-0.4, 0.62], [0.2, 0.78], [0.75, 0.62], [1.3, 0.38], [2.1, 0.28], [2.4, 0.06], [1.2, -0.05], [0.6, -0.1]];
      for (let k = 0; k < upper.length - 1; k++) {
        const a = loc(h, f0, upper[k][0] * u, upper[k][1] * u), b = loc(h, f0, upper[k + 1][0] * u, upper[k + 1][1] * u);
        dots(a.x, a.y, b.x, b.y, 4.5, sG, 6.5);
      }
      const cj = Math.cos(-jaw), sj = Math.sin(-jaw), hx = 0.6, hy = -0.1;
      const lower = [[2.1, -0.18], [1.3, -0.4], [0.4, -0.55], [-0.4, -0.6]].map(q => {
        const dx = q[0] - hx, dy = q[1] - hy;
        return [hx + dx * cj - dy * sj, hy + dx * sj + dy * cj];
      });
      lower.unshift([hx, hy]);
      for (let k = 0; k < lower.length - 1; k++) {
        const a = loc(h, f0, lower[k][0] * u, lower[k][1] * u), b = loc(h, f0, lower[k + 1][0] * u, lower[k + 1][1] * u);
        dots(a.x, a.y, b.x, b.y, 4.5, sG, 6);
      }
      [[0.3, 0.7, -0.3, 1.25, -0.7, 1.45], [0.65, 0.66, 0.1, 1.1, -0.25, 1.32]].forEach(hn => {
        const a = loc(h, f0, hn[0] * u, hn[1] * u), c = loc(h, f0, hn[2] * u, hn[3] * u), b = loc(h, f0, hn[4] * u, hn[5] * u);
        dotsQuad(a.x, a.y, c.x, c.y, b.x, b.y, 4, sY, 5);
      });
      const eye = loc(h, f0, 1.05 * u, 0.36 * u);
      sprite(g, sY, eye.x, eye.y, 14); sprite(g, SPR.white, eye.x, eye.y, 5);
      const snout = loc(h, f0, 2.3 * u, 0.0);
      if (breathing) {
        for (let k = 0; k < 7; k++) {
          const s = rand(220, 360), spread = rand(-0.28, 0.28) + jaw * -0.5;
          const vx = (f0.tx * Math.cos(spread) - f0.ux * Math.sin(spread)) * s, vy = (f0.ty * Math.cos(spread) - f0.uy * Math.sin(spread)) * s;
          add(snout.x, snout.y, vx, vy, rand(0.4, 0.7), rand(10, 17), SPR[pickOne(['orange', 'gold', 'gold', 'red'])], { grav: -25, drag: 1.6 });
        }
      } else if (Math.random() < 0.3) {
        add(snout.x, snout.y, f0.tx * 40, f0.ty * 40 - 10, 0.4, 6, SPR.orange, { grav: -20, drag: 2 });
      }
      // Sparkles shed by the body, drifting down.
      for (let k = 0; k < 3; k++) {
        const p = P[1 + Math.floor(Math.random() * (N - 2))];
        add(p.x + rand(-4, 4), p.y + rand(-4, 4), rand(-20, 20), rand(0, 20), rand(0.8, 1.4), rand(4, 7), Math.random() < 0.6 ? sG : sY, { grav: 45, drag: 1.2, tw: true });
      }
      g.globalAlpha = 1;
      if (uh - d.L > W + d.L + 160) { dragon = null; nextDragon = rand(22, 40); }
    }

    let nextLaunch = 0.3;
    function frame(dt, t) {
      T = t;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';

      nextLaunch -= dt;
      if (nextLaunch <= 0) {
        launch();
        if (Math.random() < 0.25) launch();
        nextLaunch = rand(0.45, 1.3);
      }
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.vy += r.G * dt; r.x += r.vx * dt; r.y += r.vy * dt;
        r.tr -= dt;
        if (r.tr <= 0) { r.tr = 0.02; add(r.x + rand(-1, 1), r.y + 4, rand(-12, 12), rand(20, 50), rand(0.3, 0.6), 5, SPR.orange, { grav: 30, drag: 2, tw: true }); }
        g.globalAlpha = 1; sprite(g, SPR.gold, r.x, r.y, 12);
        if (r.vy >= -30) { burst(r.x, r.y, r.type, r.c1, r.c2); rockets.splice(i, 1); }
      }

      nextDragon -= dt;
      if (!dragon && nextDragon <= 0) spawnDragon();
      if (dragon) drawDragon(dt);

      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life -= dt;
        if (p.split && p.life <= 0) {
          for (let k = 0; k < 4; k++) {
            const a = k * Math.PI / 2 + Math.PI / 4 + Math.atan2(p.vy, p.vx), s = 85;
            add(p.x, p.y, Math.cos(a) * s + p.vx * 0.3, Math.sin(a) * s + p.vy * 0.3, rand(0.6, 0.9), 8, SPR[p.split], { grav: 70, drag: 1.4, tw: true });
          }
          p.split = null;
        }
        if (p.life <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
        if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; }
        p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.tail) {
          p.tailT -= dt;
          if (p.tailT <= 0) {
            p.tailT = p.tailRate;
            add(p.x, p.y, p.vx * 0.05 + rand(-6, 6), p.vy * 0.05 + rand(-2, 8), p.tailLife * rand(0.6, 1), p.tailSize, p.tail, { grav: 18, drag: 2, tw: true });
          }
        }
        const a = p.life / p.max;
        let alpha, size = p.size;
        if (p.flash) alpha = a * a * 0.55;
        else {
          alpha = Math.min(1, a * 1.6);
          if (p.tw) alpha *= 0.4 + 0.6 * Math.abs(Math.sin(t * 22 + p.ph));
          size = p.size * (0.4 + 0.6 * a);
        }
        if (alpha < 0.02) continue;
        g.globalAlpha = alpha;
        g.drawImage(p.spr, p.x - size / 2, p.y - size / 2, size, size);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }

    const stop = startLoop(frame);
    return {
      destroy() {
        stop();
        if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
        window.removeEventListener('uizoom', resize);
        cv.remove();
      },
    };
  }

  return { mountTitle, mountMap, mountFireworks };
})();
