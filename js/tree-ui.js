'use strict';
/*
 * Skill-tree screen "A Roxfort csillagai": a night sky with 7 branch constellations radiating from the centre, where the
 * animated defender (AVATAR) stands. Canvas for the sky, HTML for the header, tooltip and buttons (css/tree.css, .tr-*).
 *   const ui = TREEUI.mount(containerEl, { onClose });  ...  ui.destroy();
 * Needs META (js/meta.js); uses AVATAR (js/avatar.js), ICON (js/icons.js, drawn icons, no emoji) and AUDIO when present.
 * Logical canvas space is 960 x 720, scaled to fit the root element (letterboxed).
 */
const TREEUI = (() => {
  const TAU = Math.PI * 2;
  const LW = 960, LH = 720, CX = 480, CY = 382;
  const R0 = 124, DR = 50, LATA = 0.2, SX = 1.2, SY = 0.8;
  const NODE_R = { small:5.5, notable:11, keystone:14, capstone:19, bridge:11 };
  const GOLD = '#e8c46a';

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
  /** Centred text with an icon in front of it (canvas). */
  function iconText(g, icon, str, x, y, isz, shadow, color) {
    const tw = g.measureText(str).width, w = icon ? isz + 5 + tw : tw, x0 = x - w / 2;
    g.textAlign = 'left';
    if (shadow) { g.fillStyle = shadow; g.fillText(str, x0 + (icon ? isz + 5 : 0) + 1.2, y + 1.2); }
    g.fillStyle = color; g.fillText(str, x0 + (icon ? isz + 5 : 0), y);
    if (icon) drawIcon(g, icon, x0 + isz / 2, y, isz);
    g.textAlign = 'center';
  }

  /* ---------- Sky geometry (static) ---------- */
  function branchAngle(i) { return -Math.PI / 2 + i * TAU / 7; }
  function skyPos(theta, rv, lat) {
    const R = R0 + (rv - 1) * DR, phi = theta + lat * LATA;
    return { x:CX + Math.cos(phi) * R * SX, y:CY + Math.sin(phi) * R * SY };
  }
  function layout() {
    const pos = {}, bi = {};
    META.BRANCHES.forEach((b, i) => { bi[b.id] = i; });
    for (const n of META.NODES) {
      if (n.kind === 'bridge') {
        const i = bi[n.between[0]];
        pos[n.id] = skyPos(branchAngle(i) + Math.PI / 7, n.pos[0], 0);
      } else pos[n.id] = skyPos(branchAngle(bi[n.branch]), n.pos[0], n.pos[1]);
    }
    return { pos, bi };
  }
  const colorOf = n => (n.kind === 'bridge' ? GOLD : META.BRANCHES.find(b => b.id === n.branch).glow);

  /* ---------- Static background (re-rendered on resize only) ---------- */
  function renderBackground(scale, L) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(LW * scale)); c.height = Math.max(1, Math.round(LH * scale));
    const g = c.getContext('2d'); g.scale(scale, scale);
    const bg = g.createRadialGradient(CX, CY, 20, CX, CY, 620);
    bg.addColorStop(0, '#1a2554'); bg.addColorStop(0.45, '#0b1230'); bg.addColorStop(1, '#03050e');
    g.fillStyle = bg; g.fillRect(0, 0, LW, LH);
    const R = rng(7331);
    // Milky Way band
    for (let i = 0; i < 160; i++) {
      const u = R(), x = -40 + u * (LW + 80), y = 640 - u * 600 + (R() - 0.5) * 120;
      glow(g, x, y, 20 + R() * 50, '#9fb4ff', 0.035);
    }
    // faint nebulae in each branch's colour along its direction
    META.BRANCHES.forEach((b, i) => {
      for (let k = 0; k < 5; k++) {
        const p = skyPos(branchAngle(i) + (R() - 0.5) * 0.5, 2 + R() * 3.5, 0);
        glow(g, p.x, p.y, 50 + R() * 60, b.c1, 0.07);
      }
    });
    // static stars
    for (let i = 0; i < 520; i++) {
      const x = R() * LW, y = R() * LH, r = 0.3 + Math.pow(R(), 3) * 1.4, a = 0.25 + R() * 0.65;
      g.globalAlpha = a; g.fillStyle = R() < 0.15 ? '#ffe6b0' : R() < 0.3 ? '#bcd0ff' : '#ffffff';
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    // ring guides
    g.strokeStyle = 'rgba(160,180,230,.09)'; g.lineWidth = 1; g.setLineDash([2, 6]);
    for (const rv of [1, 2, 3, 4, 5.3]) {
      const Rr = R0 + (rv - 1) * DR;
      g.beginPath(); g.ellipse(CX, CY, Rr * SX, Rr * SY, 0, 0, TAU); g.stroke();
    }
    g.setLineDash([]);
    // spokes from the centre to each branch
    META.BRANCHES.forEach((b, i) => {
      const a = skyPos(branchAngle(i), 0.35, 0), e = skyPos(branchAngle(i), 1, 0);
      const gr = g.createLinearGradient(a.x, a.y, e.x, e.y);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, b.glow);
      g.strokeStyle = gr; g.globalAlpha = 0.25; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(e.x, e.y); g.stroke(); g.globalAlpha = 1;
    });
    // bridge hint lines (to the outer stars of both neighbours)
    g.strokeStyle = 'rgba(232,196,106,.18)'; g.setLineDash([1, 4]);
    for (const n of META.NODES) if (n.kind === 'bridge') {
      const p = L.pos[n.id], a = L.pos[`${n.between[0]}08`], b = L.pos[`${n.between[1]}07`];
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(p.x, p.y); g.lineTo(b.x, b.y); g.stroke();
    }
    g.setLineDash([]);
    return c;
  }

  /* ---------- Node shapes ---------- */
  function shapePath(g, n, x, y, r) {
    g.beginPath();
    if (n.kind === 'keystone') { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); }
    else if (n.kind === 'capstone') {
      for (let i = 0; i < 16; i++) { const a = -Math.PI / 2 + i * Math.PI / 8, rr = i % 2 ? r * 0.48 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.closePath();
    } else if (n.kind === 'bridge') {
      for (let i = 0; i < 6; i++) { const a = i * TAU / 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      g.closePath();
    } else g.arc(x, y, r, 0, TAU);
  }

  function mount(container, opts) {
    if (typeof META === 'undefined' || !META.NODES || !META.mod) throw new Error('TREEUI needs the v0.8 META (js/meta.js)');
    const o = opts || {};
    const L = layout();
    const branchOf = id => META.BRANCHES.find(b => b.id === id);
    const root = document.createElement('div');
    root.className = 'tr-root';
    root.innerHTML = `
      <canvas class="tr-sky"></canvas>
      <div class="tr-head">
        <div class="tr-title">${IC('spark', 22)} A Roxfort csillagai<small>Roxfort védelmezőjének csillagképei</small></div>
        <div class="tr-stats"></div>
      </div>
      <div class="tr-notice tr-hidden"></div>
      <div class="tr-tip tr-hidden"></div>
      <div class="tr-foot">
        <button type="button" class="tr-btn tr-back">${IC('arrow_left', 14)} Vissza</button>
        <span class="tr-hint">Kattints egy csillagra a megvásárláshoz · a bónuszok a következő menettől érvényesek<br>
          <span class="tr-leg"><i class="k-s"></i>kis <i class="k-n"></i>fényes <i class="k-k"></i>kulcs (max. ${META.KEYSTONE_CAP}) <i class="k-c"></i>csúcs <i class="k-b"></i>híd</span></span>
        <button type="button" class="tr-btn tr-respec"></button>
      </div>`;
    container.appendChild(root);
    const cv = root.querySelector('.tr-sky'), g = cv.getContext('2d');
    const tip = root.querySelector('.tr-tip'), statsEl = root.querySelector('.tr-stats'), respecBtn = root.querySelector('.tr-respec');
    const noticeEl = root.querySelector('.tr-notice');

    let dpr = 1, k = 1, ox = 0, oy = 0, bgCanvas = null, W = 0, H = 0;
    let hover = null, statusMap = {}, investMap = {};
    let raf = 0, last = performance.now(), time = 0, alive = true;
    let respecArmed = 0;
    const particles = [], beams = [], texts = [], rings = [], shakes = {};
    let burst = null, raiseT = 0, shooting = null, nextShoot = 3 + Math.random() * 4;
    const R = rng(99);
    const twinkles = Array.from({ length:90 }, () => ({ x:R() * LW, y:R() * LH, r:0.6 + R() * 1.2, ph:R() * TAU, sp:0.8 + R() * 2.5 }));

    function sfx(name) { try { if (typeof AUDIO !== 'undefined' && AUDIO.sfx) AUDIO.sfx(name); } catch (e) { /* audio unavailable */ } }

    function refresh() {
      for (const n of META.NODES) statusMap[n.id] = META.status(n.id).state;
      investMap = META.invest();
      const spent = META.spent(), wins = Math.max(META.state.winsTotal || 0, META.state.ascUnlocked || 0);
      statsEl.innerHTML = `<span class="tr-pts">${IC('star4', 15)} <b>${META.state.points}</b> házpont</span>
        <span>Elköltve: <b>${spent}</b></span><span>Kulcscsillag: <b>${META.keystones()}/${META.KEYSTONE_CAP}</b></span>
        <span>Győzelmek: <b>${wins}</b></span>`;
      if (!respecArmed) respecBtn.textContent = `Visszaállítás (${spent} pont vissza)`;
      respecBtn.disabled = spent === 0;
      if (hover) showTip(hover);
    }

    function resize() {
      const w = root.clientWidth || LW, h = root.clientHeight || LH;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = w; H = h;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      k = Math.min(w / LW, h / LH); ox = (w - LW * k) / 2; oy = (h - LH * k) / 2;
      bgCanvas = renderBackground(k * dpr, L);
    }

    /* ----- tooltip ----- */
    function showTip(id) {
      const n = META.byId(id); if (!n) return;
      const st = META.status(id), col = colorOf(n);
      const where = n.kind === 'bridge' ? n.between.map(b => branchOf(b).name).join(' – ') : branchOf(n.branch).name;
      const ring = n.kind === 'bridge' ? 'két ág között' : `${n.ring}. gyűrű`;
      const fx = META.describe(id).map(e => `<li class="${e.bad ? 'tr-bad' : 'tr-good'}">${esc(e.text)}</li>`).join('');
      let foot;
      if (st.state === 'owned') foot = `<div class="tr-own">${IC('check', 14)} Megszerezve — a hatás aktív</div>`;
      else {
        foot = `<div class="tr-cost">Ár: <b>${n.cost}</b> házpont <span>(van ${META.state.points})</span></div>`;
        foot += st.reasons.map(r => `<div class="tr-req">${IC('cross', 13)} ${esc(r)}</div>`).join('');
        if (st.state === 'buy') foot += '<div class="tr-go">Kattints a megvásárláshoz!</div>';
      }
      const gi = META.gateInfo(id);
      const gate = gi && gi.ok ? `<div class="tr-gate">${IC('check', 13)} ${esc(gi.text)}</div>` : '';
      const key = n.kind === 'keystone' ? `<div class="tr-note">Kulcscsillag: komoly előny, valódi hátránnyal. Egyszerre legfeljebb ${META.KEYSTONE_CAP} lehet (most ${META.keystones()}).</div>` : '';
      tip.innerHTML = `<div class="tr-tip-h" style="--c:${col}"><span class="tr-tip-ic">${IC(n.icon, 30)}</span>
          <div><b>${esc(n.name)}</b><small>${META.KIND_NAME[n.kind]} · ${esc(where)} · ${ring}</small></div></div>
        <ul class="tr-fx">${fx}</ul>${n.flavour ? `<div class="tr-flav">${esc(n.flavour)}</div>` : ''}${key}${gate}${foot}`;
      tip.style.setProperty('--c', col);
      tip.classList.remove('tr-hidden');
      // place beside the star, flipped to stay inside the root
      const p = L.pos[id], sx = ox + p.x * k, sy = oy + p.y * k;
      const tw = tip.offsetWidth, th = tip.offsetHeight, gap = 18 * k + 8;
      let x = sx + gap; if (x + tw > W - 6) x = sx - gap - tw;
      let y = sy - th / 2; y = Math.max(54, Math.min(H - th - 54, y));
      tip.style.left = Math.max(6, x) + 'px'; tip.style.top = y + 'px';
    }
    function hideTip() { tip.classList.add('tr-hidden'); }

    /* ----- input ----- */
    function toLogical(ev) {
      const r = cv.getBoundingClientRect();
      return { x:(ev.clientX - r.left - ox) / k, y:(ev.clientY - r.top - oy) / k };
    }
    function hit(p) {
      let best = null, bd = 1e9;
      for (const n of META.NODES) {
        const q = L.pos[n.id], d = Math.hypot(q.x - p.x, q.y - p.y), lim = NODE_R[n.kind] + 6;
        if (d < lim && d < bd) { bd = d; best = n.id; }
      }
      return best;
    }
    function onMove(ev) {
      const id = hit(toLogical(ev));
      if (id !== hover) { hover = id; if (id) showTip(id); else hideTip(); }
      cv.style.cursor = id ? 'pointer' : 'default';
    }
    function onLeave() { hover = null; hideTip(); }
    let tapArmed = null; // phone: the first tap on a star shows its description, the second one buys it
    function onClick(ev) {
      const id = hit(toLogical(ev)); if (!id) { tapArmed = null; return; }
      if (document.documentElement.classList.contains('mobile') && tapArmed !== id) {
        tapArmed = id; hover = id; showTip(id); sfx('click'); return;
      }
      tapArmed = null;
      const n = META.byId(id);
      if (META.buy(id)) { sfx('upgrade'); startPurchase(n); refresh(); }
      else if (!META.owned(id)) { shakes[id] = 0.4; sfx('click'); showTip(id); }
    }
    function onKey(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } }
    function close() { if (typeof o.onClose === 'function') o.onClose(); }

    root.querySelector('.tr-back').addEventListener('click', close);
    respecBtn.addEventListener('click', () => {
      if (!respecArmed) {
        respecArmed = setTimeout(() => { respecArmed = 0; refresh(); }, 3500);
        respecBtn.textContent = 'Biztosan? Kattints újra a visszaállításhoz';
        respecBtn.classList.add('tr-armed');
        return;
      }
      clearTimeout(respecArmed); respecArmed = 0; respecBtn.classList.remove('tr-armed');
      const back = META.spent(); META.reset(); sfx('upgrade');
      const h = AVATAR_ANCHOR().head;
      texts.length = 0;
      texts.push({ text:'A csillagok visszaszálltak', sub:`+${back} házpont vissza`, color:GOLD, x:h.x, y:h.y, t:0, dur:2.2 });
      burst = { t:0, color:'#cfd8ff' };
      for (const nn of META.NODES) rings.push({ x:L.pos[nn.id].x, y:L.pos[nn.id].y, t:-Math.random() * 0.3, dur:0.7, color:'#cfd8ff' });
      refresh();
    });
    cv.addEventListener('mousemove', onMove);
    cv.addEventListener('mouseleave', onLeave);
    cv.addEventListener('click', onClick);
    window.addEventListener('keydown', onKey, true);
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => { resize(); }); ro.observe(root); }
    else window.addEventListener('resize', resize);

    /* ----- purchase animation ----- */
    const AV_X = CX, AV_Y = CY + 64, AV_S = 1.3;
    const AVATAR_ANCHOR = () => (typeof AVATAR !== 'undefined' ? AVATAR.anchor(AV_X, AV_Y, AV_S)
      : { chest:{ x:AV_X, y:AV_Y - 65 }, head:{ x:AV_X, y:AV_Y - 124 } });
    function startPurchase(n) {
      const from = L.pos[n.id], to = AVATAR_ANCHOR().chest, col = colorOf(n);
      const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2, dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1;
      const side = (n.num || 1) % 2 ? 1 : -1;
      beams.push({ from, to, ctrl:{ x:mx - dy / len * 60 * side, y:my + dx / len * 60 * side - 30 }, t:0, dur:0.55, color:col, node:n });
      rings.push({ x:from.x, y:from.y, t:0, dur:0.6, color:col });
      raiseT = 1.5;
    }
    const bez = (b, u) => {
      const a = 1 - u;
      return { x:a * a * b.from.x + 2 * a * u * b.ctrl.x + u * u * b.to.x, y:a * a * b.from.y + 2 * a * u * b.ctrl.y + u * u * b.to.y };
    };
    function update(dt) {
      time += dt;
      for (let i = beams.length - 1; i >= 0; i--) {
        const b = beams[i]; b.t += dt;
        const u = Math.min(1, b.t / b.dur), p = bez(b, u);
        for (let j = 0; j < 4 && particles.length < 400; j++) {
          particles.push({ x:p.x, y:p.y, vx:(Math.random() - 0.5) * 50, vy:(Math.random() - 0.5) * 50, life:0.5 + Math.random() * 0.3, t:0, color:b.color, r:1 + Math.random() * 1.8 });
        }
        if (u >= 1) {
          beams.splice(i, 1);
          burst = { t:0, color:b.color };
          const h = AVATAR_ANCHOR().head;
          let sub = META.summary(b.node.id); if (sub.length > 70) sub = sub.slice(0, 68) + '…';
          texts.length = 0; // the newest purchase replaces the previous floating text
          texts.push({ icon:b.node.icon, text:b.node.name, sub, color:b.color, x:h.x, y:h.y, t:0, dur:2.2 });
          for (let j = 0; j < 40 && particles.length < 450; j++) {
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
      if (burst) { burst.t += dt / 0.9; if (burst.t >= 1) burst = null; }
      if (raiseT > 0) raiseT = Math.max(0, raiseT - dt);
      nextShoot -= dt;
      if (nextShoot <= 0 && !shooting) {
        shooting = { x:100 + Math.random() * 760, y:30 + Math.random() * 160, vx:260 + Math.random() * 160, vy:90 + Math.random() * 60, t:0, life:0.9 };
        if (Math.random() < 0.5) shooting.vx *= -1;
        nextShoot = 6 + Math.random() * 7;
      }
      if (shooting) { shooting.t += dt; shooting.x += shooting.vx * dt; shooting.y += shooting.vy * dt; if (shooting.t > shooting.life) shooting = null; }
    }

    /* ----- drawing ----- */
    function edgeState(a, b) {
      const oa = statusMap[a] === 'owned', ob = statusMap[b] === 'owned';
      if (oa && ob) return 2;
      if (oa && statusMap[b] !== 'locked') return 1;
      return 0;
    }
    function drawLines() {
      g.lineCap = 'round';
      for (const n of META.NODES) {
        if (!n.req.length) continue;
        const col = colorOf(n), b = L.pos[n.id];
        for (const r of n.req) {
          const a = L.pos[r], s = edgeState(r, n.id);
          if (s === 2) {
            g.strokeStyle = col; g.globalAlpha = 0.22; g.lineWidth = 5;
            g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
            g.globalAlpha = 0.95; g.lineWidth = 1.7; g.stroke();
          } else if (s === 1) {
            g.strokeStyle = col; g.globalAlpha = 0.35 + 0.2 * Math.sin(time * 3); g.lineWidth = 1.4;
            g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
          } else {
            g.strokeStyle = '#6a7aa8'; g.globalAlpha = 0.22; g.lineWidth = 1; g.setLineDash([3, 4]);
            g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
          }
        }
      }
      g.globalAlpha = 1;
    }
    function drawNode(n) {
      const st = statusMap[n.id], p = L.pos[n.id], col = colorOf(n);
      let x = p.x, y = p.y;
      if (shakes[n.id]) x += Math.sin(shakes[n.id] * 60) * 3 * (shakes[n.id] / 0.4);
      const hov = hover === n.id, r = NODE_R[n.kind] * (hov ? 1.18 : 1);
      if (st === 'owned') glow(g, x, y, r * 3.4 + Math.sin(time * 2 + x) * 1.5, col, 0.6);
      else if (st === 'buy') glow(g, x, y, r * 2.6, col, 0.22 + 0.18 * Math.sin(time * 4));
      if (hov) glow(g, x, y, r * 4, '#ffffff', 0.18);
      shapePath(g, n, x, y, r);
      if (st === 'owned') {
        g.fillStyle = n.kind === 'small' ? col : (n.kind === 'bridge' ? '#5a4416' : (branchOf(n.branch).c1));
        g.fill(); g.strokeStyle = n.kind === 'small' ? '#ffffff' : col; g.lineWidth = n.kind === 'small' ? 1 : 2; g.stroke();
      } else {
        g.fillStyle = st === 'locked' ? '#0d1120' : '#141b34'; g.fill();
        g.strokeStyle = st === 'locked' ? '#3a4668' : col;
        g.globalAlpha = st === 'buy' ? 0.75 + 0.25 * Math.sin(time * 4) : st === 'poor' ? 0.55 : 0.8;
        g.lineWidth = st === 'buy' ? 2 : 1.2; g.stroke(); g.globalAlpha = 1;
      }
      // bridge: the two neighbour colours as half rims
      if (n.kind === 'bridge') {
        const ca = branchOf(n.between[0]).glow, cb = branchOf(n.between[1]).glow;
        g.lineWidth = 2; g.globalAlpha = st === 'locked' ? 0.35 : 0.9;
        g.strokeStyle = ca; g.beginPath(); g.arc(x, y, r + 3, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
        g.strokeStyle = cb; g.beginPath(); g.arc(x, y, r + 3, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
        g.globalAlpha = 1;
      }
      if (n.kind === 'notable' || n.kind === 'capstone') {
        g.strokeStyle = col; g.globalAlpha = st === 'locked' ? 0.25 : 0.6; g.lineWidth = 0.8;
        g.beginPath(); g.arc(x, y, r + (n.kind === 'capstone' ? 5 : 3.5), 0, TAU); g.stroke(); g.globalAlpha = 1;
      }
      if (n.kind === 'small') {
        if (st === 'owned') { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y, 2, 0, TAU); g.fill(); }
      } else {
        g.globalAlpha = st === 'owned' || st === 'buy' ? 1 : st === 'poor' ? 0.75 : 0.4;
        drawIcon(g, n.icon, x, y, r * (n.kind === 'capstone' ? 1.3 : 1.5));
        g.globalAlpha = 1;
        if (n.gate && st === 'locked' && !META.gateInfo(n.id).ok) drawIcon(g, 'lock', x + r * 0.8, y - r * 0.8, 11);
      }
    }
    function drawLabels() {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      META.BRANCHES.forEach((b, i) => {
        // beside the capstone: outwards for the top / diagonal branches, below it for the side ones
        const th = branchAngle(i), cap = L.pos[`${b.id}15`], cs = Math.cos(th), sn = Math.sin(th);
        let x = cap.x, y = sn < -0.3 ? cap.y - 40 : cap.y + 36;
        if (Math.abs(cs) > 0.9) x = cap.x - cs * 10;
        else if (sn > 0.5) { x = cap.x + Math.sign(cs) * 92; y = cap.y + 4; }
        x = Math.max(80, Math.min(LW - 80, x)); y = Math.max(72, Math.min(LH - 66, y));
        g.font = 'bold 15px Georgia, serif';
        iconText(g, b.icon, b.name, x, y, 20, 'rgba(0,0,0,.6)', b.glow);
        g.font = '11px Georgia, serif'; g.fillStyle = '#c8cfe8';
        g.fillText(`${b.motto} · ${investMap[b.id] || 0} pont`, x, y + 15);
      });
    }
    function drawCentre() {
      const y = AV_Y + 2;
      glow(g, CX, y - 50, 120, '#3a4a9a', 0.35);
      g.save(); g.translate(CX, y); g.scale(1, 0.28);
      g.strokeStyle = GOLD; g.globalAlpha = 0.35; g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 70, 0, TAU); g.stroke();
      g.globalAlpha = 0.22; g.beginPath(); g.arc(0, 0, 58, 0, TAU); g.stroke();
      g.globalAlpha = 0.5;
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * TAU + time * 0.15;
        g.beginPath(); g.moveTo(Math.cos(a) * 60, Math.sin(a) * 60); g.lineTo(Math.cos(a) * (i % 3 ? 66 : 70), Math.sin(a) * (i % 3 ? 66 : 70)); g.stroke();
      }
      g.restore(); g.globalAlpha = 1;
    }
    function drawAvatar() {
      const raise = raiseT > 0 ? Math.min(1, (1.5 - raiseT) / 0.25, raiseT / 0.4) : 0;
      if (typeof AVATAR !== 'undefined') AVATAR.draw(g, AV_X, AV_Y, AV_S, time, investMap, { raise, burst });
    }
    function drawFx() {
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const b of beams) {
        const u = Math.min(1, b.t / b.dur), h = bez(b, u);
        g.strokeStyle = b.color; g.lineWidth = 2.5; g.globalAlpha = 0.85; g.beginPath();
        for (let s = Math.max(0, u - 0.35); s <= u + 0.001; s += 0.03) { const q = bez(b, Math.min(u, s)); g.lineTo(q.x, q.y); }
        g.stroke(); g.globalAlpha = 1;
        glow(g, h.x, h.y, 16, b.color, 0.9);
      }
      for (const p of particles) {
        const a = 1 - p.t / p.life;
        g.globalAlpha = a; g.fillStyle = p.color; g.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r);
      }
      for (const r of rings) {
        if (r.t < 0) continue;
        const u = r.t / r.dur; g.strokeStyle = r.color; g.globalAlpha = 1 - u; g.lineWidth = 2;
        g.beginPath(); g.arc(r.x, r.y, 6 + u * 26, 0, TAU); g.stroke();
      }
      g.restore(); g.globalAlpha = 1;
      for (const tx of texts) {
        const u = tx.t / tx.dur, a = u < 0.1 ? u / 0.1 : u > 0.65 ? 1 - (u - 0.65) / 0.35 : 1, y = tx.y - 46 * u;
        g.globalAlpha = Math.max(0, a); g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = 'bold 19px Georgia, serif';
        iconText(g, tx.icon, tx.text, tx.x, y, 24, '#000', tx.color);
        if (tx.sub) { g.font = '12px Georgia, serif'; g.fillStyle = '#000'; g.fillText(tx.sub, tx.x + 1, y + 19); g.fillStyle = '#f2ead6'; g.fillText(tx.sub, tx.x, y + 18); }
      }
      g.globalAlpha = 1;
    }
    function frame(now) {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      update(dt);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#03050e'; g.fillRect(0, 0, cv.width, cv.height);
      g.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
      if (bgCanvas) g.drawImage(bgCanvas, 0, 0, LW, LH);
      for (const s of twinkles) {
        g.globalAlpha = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(time * s.sp + s.ph));
        g.fillStyle = '#ffffff'; g.fillRect(s.x - s.r / 2, s.y - s.r / 2, s.r, s.r);
      }
      g.globalAlpha = 1;
      if (shooting) {
        const u = shooting.t / shooting.life, len = 0.12;
        g.strokeStyle = '#ffffff'; g.globalAlpha = Math.sin(u * Math.PI) * 0.8; g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(shooting.x, shooting.y); g.lineTo(shooting.x - shooting.vx * len, shooting.y - shooting.vy * len); g.stroke();
        g.globalAlpha = 1;
      }
      drawCentre();
      drawLines();
      for (const n of META.NODES) drawNode(n);
      drawLabels();
      drawAvatar();
      drawFx();
    }

    // one-off notice about the refund of the old tree
    if (META.state.oldRefund > 0 && !META.state.refundSeen) {
      noticeEl.innerHTML = `A régi „A házak fája” helyett itt az új égbolt! Minden korábban elköltött pontodat visszakaptad: <b>+${META.state.oldRefund}</b> házpont.`;
      noticeEl.classList.remove('tr-hidden');
      if (META.ackNotice) META.ackNotice();
      setTimeout(() => noticeEl.classList.add('tr-hidden'), 9000);
    }

    resize(); refresh();
    raf = requestAnimationFrame(frame);

    return {
      destroy() {
        alive = false; cancelAnimationFrame(raf);
        if (respecArmed) clearTimeout(respecArmed);
        window.removeEventListener('keydown', onKey, true);
        if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
        root.remove();
      },
      refresh,
    };
  }

  return { mount };
})();
