'use strict';
/*
 * Home base screen "A bázis": a cut-open cross-section of Hogwarts and the Hogsmeade high street (js/base-art.js),
 * with a free camera (drag to pan, wheel / pinch to zoom, smooth easing), living candle-lit rooms and an upgrade panel.
 *   const ui = BASEUI.mount(containerEl, { onClose });  ...  ui.refresh();  ui.destroy();
 * Needs BASE (js/base.js) and BASEART (js/base-art.js); uses ICON (js/icons.js, drawn icons, no emoji) and AUDIO
 * when present.
 *
 * v2.1 (base art + usability pass):
 *  - the logical view takes the root's aspect (no letterbox): LH logical px tall (720 on PC, at least 470 on a phone),
 *    LW = width / scale; the canvas is rendered at uiPixelRatio (devicePixelRatio x the PC zoom of #app);
 *  - a phone (html.mobile) fits the root to the visible screen height, so the back button is always on screen;
 *  - rooms get a baked shade + warm light map (BASEART.bakeRoom -> shade / light), flickering candle light, gold motes
 *    over rooms that can be upgraded and over fully built ones, focus dimming around the selected room;
 *  - the upgrade panel shows "now -> next level" previews, the active effects, the next level's benefit, the cost as
 *    progress bars with the material sources, and one big action button (pick a room -> upgrade = 2 clicks / taps);
 *  - a room list ("Helyiségek") and a "next upgradeable room" button for quick navigation on both PC and phone;
 *  - upgrade: house-elf building site, then a sparkling wipe from the old look to the new one, a burst and a banner.
 * v2.1 base rework (SPEC-base.md): the panel shows the campaign effect first and the Expedition line under it, the two
 * level-3 branches (pick one with the upgrade, switch later for a fee), the mastery ranks of a fully built room, the
 * brewing stock (Lumpsluck bájitallabora) and the wand ranks (Pálcaműhely); "Fejleszthető" counts everything that can
 * be bought (BASE.buyables). Three new rooms; the world grew to the east (wand shop, Hagrid's paddock).
 * The static scenery is baked into 512 px tiles per zoom level and each room's static layers into offscreen canvases
 * per level; only the live layer (characters, effects) is drawn every frame. No per-frame gradients or filters.
 */
const BASEUI = (() => {
  const TAU = Math.PI * 2;
  const GOLD = '#e8c46a';
  const TILE = 512;
  const LEVELS = [0.375, 0.75, 1.5, 3, 6];            // canvas px per world unit of the baked scenery
  const ZMAX = 2.6;
  const AREA_NAME = { castle:'A kastély', village:'Roxmorts', grounds:'A birtok' };
  const OV = { x:1745, w:3000 };                       // overview: centre x and the world width it frames
  const SELECT_SFX = { bagolyhaz:'owl', posta:'owl', szarnyasvadkan:'goat', hagrid:'growl', karam:'growl' };
  // Where each material comes from (shown when it is missing).
  const MAT_SRC = { unikornis:'csatagyőzelmekből', sarkany:'elit csatákból, főellenségektől', fonix:'főellenségektől vagy beváltással' };
  const BUILD_DUR = 2.3, REVEAL_DUR = 1.1;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);
  // Drawn icons (js/icons.js); without it the icons are simply left out.
  const HAS_ICON = () => typeof ICON !== 'undefined';
  const IC = (name, size, cls) => (HAS_ICON() ? ICON.html(name, size, cls) : '');
  function drawIcon(g, name, x, y, size) { if (HAS_ICON()) ICON.draw(g, name, x, y, size); }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ease = u => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
  const isMobile = () => document.documentElement.classList.contains('mobile');

  function mount(container, opts) {
    if (typeof BASE === 'undefined' || typeof BASEART === 'undefined') throw new Error('BASEUI needs BASE (js/base.js) and BASEART (js/base-art.js)');
    const o = opts || {};
    const W = BASEART.WORLD, ROOMS = BASEART.ROOMS, IDS = BASEART.ROOM_IDS;
    const mobile = isMobile();
    const UIS = mobile ? 1.45 : 1;                           // size of the canvas-drawn labels and badges
    let LW = 960, LH = 720, ZMIN = 0.4, zFit = 0.46;        // logical view size and zoom range (set by resize)
    let headL = 50, footL = 54, panelL = 0;                  // logical size of the HTML bars over the canvas
    const root = document.createElement('div');
    root.className = 'bs-root' + (mobile ? ' bs-mob' : '');
    const tradeTitle = BASE.TRADE ? `${BASE.TRADE.sarkany} sárkányszívhúr vagy ${BASE.TRADE.unikornis} unikornisszőr = 1 főnixtoll` : '';
    root.innerHTML = `
      <canvas class="bs-cv"></canvas>
      <div class="bs-head">
        <button type="button" class="bs-btn bs-back" title="Vissza a főmenübe (Esc)">${IC('arrow_left', 16)} Vissza</button>
        <div class="bs-title">${IC('castle', 24)} <span>A bázis<small>Roxfort és Roxmorts</small></span></div>
        <div class="bs-mats">${BASE.MATS.map(m => `<span class="bs-mat" data-m="${m}" title="${esc(BASE.MAT_INFO[m].short)}: ${esc(MAT_SRC[m])}"><i>${IC(BASE.MAT_INFO[m].icon, 20)}</i><b>0</b><em>${esc(BASE.MAT_INFO[m].name)}</em></span>`).join('')}${BASE.trade ? `<button type="button" class="bs-mat bs-trade" title="Beváltás: ${esc(tradeTitle)}"><i>${IC(BASE.MAT_INFO.fonix.icon, 18)}</i><em>Beváltás<small>${BASE.TRADE.sarkany} sárkány / ${BASE.TRADE.unikornis} unikornis → 1 főnix</small></em></button>` : ''}</div>
      </div>
      <div class="bs-foot">
        <div class="bs-tools">
          <button type="button" class="bs-tb bs-listb" title="Az összes helyiség listája (L)">${IC('map', 18)} <span>Helyiségek</span> <b class="bs-prog">0/51</b></button>
          <button type="button" class="bs-tb bs-nextb" title="Ugrás a következő fejleszthető helyiségre (N)">${IC('hammer', 18)} <span>Fejleszthető</span> <b class="bs-nextn">0</b></button>
          <button type="button" class="bs-tb bs-ov" title="Áttekintés (0)">${IC('home', 18)} <span>Áttekintés</span></button>
          <button type="button" class="bs-tb bs-zb" data-z="in" title="Nagyítás (+)">+</button>
          <button type="button" class="bs-tb bs-zb" data-z="out" title="Kicsinyítés (−)">−</button>
        </div>
        <span class="bs-hint">Kattints egy helyiségre: látod, mit ad a következő szint és mennyibe kerül<br>
          <span class="bs-hint2">Húzd a képet a mozgatáshoz · görgő vagy csípés: nagyítás</span></span>
      </div>
      <div class="bs-hover bs-hidden"></div>
      <div class="bs-panel bs-hidden"></div>
      <div class="bs-list bs-hidden"></div>
      <div class="bs-toast bs-hidden"></div>`;
    container.appendChild(root);
    const cv = root.querySelector('.bs-cv'), g = cv.getContext('2d');
    const headEl = root.querySelector('.bs-head'), footEl = root.querySelector('.bs-foot');
    const panel = root.querySelector('.bs-panel'), hoverEl = root.querySelector('.bs-hover'), listEl = root.querySelector('.bs-list');
    const toastEl = root.querySelector('.bs-toast'), progEl = root.querySelector('.bs-prog'), nextN = root.querySelector('.bs-nextn');
    const nextBtn = root.querySelector('.bs-nextb');
    const matEls = {}; root.querySelectorAll('.bs-mat[data-m]').forEach(el => { matEls[el.dataset.m] = el; });

    let dpr = 1, k = 1, CW = 0, CH = 0;
    const ox = 0, oy = 0;                                     // the logical view fills the canvas (no letterbox)
    let alive = true, started = false, userCam = false, raf = 0, last = performance.now();
    const cam = { x:OV.x, y:735, z:0.4 }, tgt = { x:OV.x, y:735, z:0.4 };
    let anchor = null, inertia = null;
    let selected = null, hover = null, listOpen = false, nextIdx = -1;
    const statusMap = {}, levelMap = {}, shown = {};         // shown[id] = { lv, locked } currently displayed
    let lastMats = null;
    let buyIds = new Set();                                   // rooms with something to buy now (level, mastery, brew, wand)
    const sim = BASEART.createSim();
    const builds = {};                                        // id -> { t, dur, lv, nextHit, old, oldImg }
    const reveals = {};                                       // id -> { t, dur, img (the old look) }
    const texts = [];
    const motes = [];                                         // gold sparkles (upgradeable / fully built rooms)

    function sfx(name, vol) { try { if (typeof AUDIO !== 'undefined' && AUDIO.sfx) AUDIO.sfx(name, vol ? { vol } : undefined); } catch (e) { /* audio unavailable */ } }
    let toastT = 0;
    function toast(html, bad) {
      toastEl.innerHTML = html; toastEl.classList.toggle('bs-bad', !!bad); toastEl.classList.remove('bs-hidden');
      clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.add('bs-hidden'), 2600);
    }

    /* ----- scenery tiles ----- */
    const tiles = new Map();                                  // key -> { c, used }
    let frameNo = 0, bakeBudget = 0;
    function levelFor(S) { for (let i = 0; i < LEVELS.length; i++) if (LEVELS[i] >= S * 0.92) return i; return LEVELS.length - 1; }
    function tileCanvas(li, ix, iy, force) {
      const key = li + ':' + ix + ':' + iy;
      let e = tiles.get(key);
      if (e) { e.used = frameNo; return e.c; }
      if (!force && bakeBudget <= 0) return null;
      const t0 = performance.now();
      const L = LEVELS[li], wt = TILE / L, x0 = W.x0 + ix * wt, y0 = W.y0 + iy * wt;
      const c = document.createElement('canvas'); c.width = c.height = TILE;
      const tg = c.getContext('2d');
      tg.setTransform(L, 0, 0, L, -x0 * L, -y0 * L);
      tg.beginPath(); tg.rect(x0, y0, wt, wt); tg.clip();
      BASEART.drawBackdrop(tg, x0, y0, x0 + wt, y0 + wt);
      e = { c, used:frameNo, li }; tiles.set(key, e);
      bakeBudget -= Math.max(1, performance.now() - t0);
      if (tiles.size > 90) { // evict the least recently used detail tiles
        const arr = [...tiles.entries()].filter(([, v]) => v.li !== 0).sort((a, b) => a[1].used - b[1].used);
        for (let i = 0; i < arr.length && tiles.size > 70; i++) tiles.delete(arr[i][0]);
      }
      return c;
    }
    function drawTileLevel(li, v, force) {
      const L = LEVELS[li], wt = TILE / L, ov = 1 / L;
      const ix0 = Math.max(0, Math.floor((v.x0 - W.x0) / wt)), iy0 = Math.max(0, Math.floor((v.y0 - W.y0) / wt));
      const ix1 = Math.min(Math.ceil((W.x1 - W.x0) / wt) - 1, Math.floor((v.x1 - W.x0) / wt)), iy1 = Math.min(Math.ceil((W.y1 - W.y0) / wt) - 1, Math.floor((v.y1 - W.y0) / wt));
      let missing = 0;
      const draws = [];
      for (let iy = iy0; iy <= iy1; iy++) for (let ix = ix0; ix <= ix1; ix++) {
        const c = tileCanvas(li, ix, iy, force);
        if (c) draws.push([c, W.x0 + ix * wt, W.y0 + iy * wt]); else missing++;
      }
      return { draws, missing, wt, ov };
    }

    // A wide screen at the overview zoom sees past the world's left and right edges: continue the scenery there with
    // a 1-unit column of the edge (sky gradient, hills, ground) stretched sideways (baked once).
    const edges = {};
    function edgeStrip(side) {
      if (edges[side]) return edges[side];
      const sc = 0.5, x0 = side === 'L' ? W.x0 : W.x1 - 2, hgt = Math.ceil((W.y1 - W.y0) * sc);
      const c = document.createElement('canvas'); c.width = 1; c.height = hgt;
      const tg = c.getContext('2d');
      tg.setTransform(sc, 0, 0, sc, -x0 * sc, -W.y0 * sc);
      BASEART.drawBackdrop(tg, x0, W.y0, x0 + 2, W.y1);
      return (edges[side] = c);
    }
    function drawEdges(v) {
      const hgt = W.y1 - W.y0;
      if (v.x0 < W.x0) g.drawImage(edgeStrip('L'), v.x0 - 2, W.y0, W.x0 - v.x0 + 4, hgt);
      if (v.x1 > W.x1) g.drawImage(edgeStrip('R'), W.x1 - 2, W.y0, v.x1 - W.x1 + 4, hgt);
      if (v.y1 > W.y1) { g.fillStyle = '#0c0907'; g.fillRect(v.x0, W.y1 - 1, v.x1 - v.x0, v.y1 - W.y1 + 1); }
    }

    /* ----- room canvases (per displayed level and zoom level) ----- */
    const roomCache = {};                                     // id -> { key, byLi: { li: data } }
    function roomKey(id) { const s = shown[id]; return s.lv + ':' + (s.locked ? 1 : 0) + ':' + (s.br || '') + ':' + (s.m || 0); }
    const bakeOpt = id => ({ br:shown[id] ? shown[id].br : null, m:shown[id] ? shown[id].m : 0 });
    function roomImg(id, li, allowBake) {
      const key = roomKey(id);
      let rc = roomCache[id];
      if (!rc || rc.key !== key) { rc = roomCache[id] = { key, byLi:{} }; }
      if (rc.byLi[li]) return rc.byLi[li];
      if (allowBake && bakeBudget > 0) {
        const t0 = performance.now();
        rc.byLi[li] = BASEART.bakeRoom(id, shown[id].lv, LEVELS[li], shown[id].locked, bakeOpt(id));
        bakeBudget -= Math.max(1, performance.now() - t0);
        return rc.byLi[li];
      }
      for (let i = li - 1; i >= 0; i--) if (rc.byLi[i]) return rc.byLi[i];
      for (let i = li + 1; i < LEVELS.length; i++) if (rc.byLi[i]) return rc.byLi[i];
      rc.byLi[0] = BASEART.bakeRoom(id, shown[id].lv, LEVELS[0], shown[id].locked, bakeOpt(id));
      return rc.byLi[0];
    }
    function trimRoomCache(li) { // keep only the levels around the current one
      for (const id of IDS) { const rc = roomCache[id]; if (!rc) continue; for (const k2 of Object.keys(rc.byLi)) if (Math.abs(k2 - li) > 1 && +k2 !== 0) delete rc.byLi[k2]; }
    }
    // Small "how it looks" previews for the panel: the static layers of a room at a level (cached).
    const thumbCache = new Map();
    function thumb(id, lv, locked, o) {
      const key = id + ':' + lv + ':' + (locked ? 1 : 0) + ':' + (o ? (o.br || '') + (o.m || 0) : '');
      let c = thumbCache.get(key);
      if (c) return c;
      const r = ROOMS[id], aw = r.ax1 - r.ax0, sc = Math.min(300 / aw, 200 / (r.ay1 - r.ay0));
      const d = BASEART.bakeRoom(id, lv, sc, locked, o);
      c = document.createElement('canvas'); c.width = d.back.width; c.height = d.back.height;
      const tg = c.getContext('2d');
      tg.drawImage(d.back, 0, 0); if (d.front) tg.drawImage(d.front, 0, 0); if (d.shade) tg.drawImage(d.shade, 0, 0);
      if (d.light) { tg.globalCompositeOperation = 'lighter'; tg.drawImage(d.light, 0, 0); tg.globalCompositeOperation = 'source-over'; }
      thumbCache.set(key, c);
      return c;
    }

    /* ----- state -> header, footer, rooms ----- */
    function isLocked(id) { return levelMap[id] === 0 && statusMap[id].state === 'locked'; }
    // rooms with anything to buy now (a level, a mastery rank, a brew, a wand rank), in the room order
    const upgradeable = () => IDS.filter(id => buyIds.has(id) && !builds[id]);
    function refresh() {
      for (const L of BASE.LOCS) { statusMap[L.id] = BASE.status(L.id); levelMap[L.id] = BASE.level(L.id); }
      buyIds = new Set((BASE.buyables ? BASE.buyables() : IDS.filter(id => statusMap[id] && statusMap[id].state === 'ok').map(id => ({ id }))).map(b => b.id));
      for (const id of IDS) {
        if (builds[id]) continue;
        const lv = levelMap[id] || 0, lk = isLocked(id), br = BASE.branchOf ? BASE.branchOf(id) : null, m = BASE.masteryRank ? BASE.masteryRank(id) : 0;
        if (!shown[id] || shown[id].lv !== lv || shown[id].locked !== lk) {
          const first = !shown[id];
          shown[id] = { lv, locked:lk, br, m };
          sim.setLevel(id, lv, lk, !first);
        } else if (shown[id].br !== br || shown[id].m !== m) shown[id] = { lv, locked:lk, br, m }; // new trim / banner: rebaked by roomKey
      }
      for (const m of BASE.MATS) {
        const v = BASE.state.mats[m], el = matEls[m];
        el.querySelector('b').textContent = v;
        if (lastMats && lastMats[m] !== v) { el.classList.remove('bs-bump'); void el.offsetWidth; el.classList.add('bs-bump'); }
      }
      lastMats = Object.assign({}, BASE.state.mats);
      if (tradeBtn) tradeBtn.classList.toggle('bs-dim', !(BASE.canTrade('sarkany') || BASE.canTrade('unikornis')));
      const p = BASE.progress();
      progEl.textContent = `${p.built}/${p.total}`;
      progEl.title = `Kiépített szintek: ${p.built}/${p.total} · Mesterfok: ${p.mastery}/${p.masteryTotal}`;
      const n = upgradeable().length;
      nextN.textContent = n; nextBtn.classList.toggle('bs-dim', !n); nextBtn.classList.toggle('bs-hot', n > 0);
      labelCache.clear();
      if (selected) renderPanel();
      if (listOpen) renderList();
    }
    const unsub = BASE.onChange(() => { if (alive) refresh(); });

    /* ----- geometry ----- */
    // Fit the root into the visible part of the game overlay (below the game's top bar, above the overlay's and the
    // screen's bottom edge): otherwise the overlay scrolls and the footer / back button can end up off screen.
    // Outside the game (test pages) the CSS height is kept.
    function fitHeight() {
      const ovl = root.closest('#overlay');
      if (!ovl) return;
      if (ovl.scrollTop) ovl.scrollTop = 0;
      if (mobile && window.scrollY) window.scrollTo(0, 0);
      const r = root.getBoundingClientRect(), zr = r.height / (root.offsetHeight || r.height) || 1;
      const vv = window.visualViewport, vh = mobile && vv ? vv.height : innerHeight;
      const bottom = Math.min(vh, ovl.getBoundingClientRect().bottom);
      const h = clamp(Math.floor((bottom - Math.max(0, r.top) - 3) / zr), 240, 720);
      if (Math.abs(h - root.offsetHeight) > 1) root.style.height = h + 'px';
    }
    function resize() {
      fitHeight();
      const w = root.clientWidth || 960, h = root.clientHeight || 720;
      dpr = typeof uiPixelRatio === 'function' ? uiPixelRatio(3) : Math.min(2, window.devicePixelRatio || 1); // includes the PC zoom of #app
      CW = w; CH = h;
      // assigning the canvas size clears it even when unchanged: only on a real change, then redraw at once
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr), changed = cv.width !== pw || cv.height !== ph;
      if (changed) { cv.width = pw; cv.height = ph; cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
      LH = clamp(h, mobile ? 470 : 600, 720); k = h / LH; LW = w / k;
      headL = headEl.offsetHeight / k; footL = footEl.offsetHeight / k;
      if (selected && !panel.classList.contains('bs-hidden')) panelL = (panel.offsetWidth + 16) / k;
      zFit = Math.min(LW / OV.w, (LH - headL - footL) / 1120);
      ZMIN = zFit * 0.9;
      labelCache.clear();
      if (started && !userCam && !selected) overview(); // untouched camera: keep the whole base framed
      if (changed && started && alive) render(0);
    }
    // The rect is in zoomed viewport pixels (CSS zoom of #app); k is in the canvas' own CSS pixels
    const toLogical = ev => {
      const r = cv.getBoundingClientRect(), zx = r.width / (cv.offsetWidth || r.width) || 1, zy = r.height / (cv.offsetHeight || r.height) || 1;
      return { x:((ev.clientX - r.left) / zx - ox) / k, y:((ev.clientY - r.top) / zy - oy) / k };
    };
    const toWorld = (p, c) => { c = c || cam; return { x:c.x + (p.x - LW / 2) / c.z, y:c.y + (p.y - LH / 2) / c.z }; };
    const toScreen = (x, y) => ({ x:(x - cam.x) * cam.z + LW / 2, y:(y - cam.y) * cam.z + LH / 2 });
    function clampCam(c) {
      c.z = clamp(c.z, ZMIN, ZMAX);
      const hw = LW / 2 / c.z, hh = LH / 2 / c.z, padR = selected ? panelL / c.z : 0;
      const x0 = W.x0 + hw, x1 = W.x1 - hw + padR, y0 = W.y0 + hh - headL / c.z, y1 = W.y1 - hh + footL / c.z;
      c.x = x0 > x1 ? (W.x0 + W.x1) / 2 : clamp(c.x, x0, x1);
      c.y = y0 > y1 ? (W.y0 + W.y1) / 2 : clamp(c.y, y0, y1);
    }
    function overview() { anchor = null; inertia = null; tgt.z = zFit; tgt.x = OV.x; tgt.y = 735 - (headL - footL) / 2 / zFit; }
    function focusRoom(id) {
      const r = ROOMS[id];
      let bx0 = r.ax0, by0 = r.ay0, bx1 = r.ax1, by1 = r.ay1;
      if (r.area === 'village') by0 = r.y0 - 110;
      if (id === 'hagrid' || id === 'karam') { [bx0, by0, bx1, by1] = r.hit; by0 -= 40; }
      const aw = LW - panelL - 40, ah = LH - headL - footL - 30;
      const z = clamp(Math.min(aw / (bx1 - bx0), ah / (by1 - by0)), ZMIN, ZMAX);
      anchor = null; inertia = null;
      tgt.z = z;
      tgt.x = (bx0 + bx1) / 2 + (panelL / 2) / z;
      tgt.y = (by0 + by1) / 2 - ((headL - footL) / 2) / z;
    }
    function hitRoom(wp) {
      for (const id of IDS) { const h = ROOMS[id].hit; if (wp.x >= h[0] && wp.x <= h[2] && wp.y >= h[1] && wp.y <= h[3]) return id; }
      return null;
    }

    /* ----- panel: now -> next preview, effects, next benefit, cost bars, one action button ----- */
    function costHtml(cost) {
      return BASE.MATS.filter(m => cost[m] > 0).map(m => {
        const have = BASE.state.mats[m], need = cost[m], ok = have >= need, pct = Math.round(clamp(have / need, 0, 1) * 100);
        return `<div class="bs-c ${ok ? 'bs-ok' : 'bs-short'}"><span class="bs-ci">${IC(BASE.MAT_INFO[m].icon, 20)}</span>
          <span class="bs-cn"><b>${Math.min(have, 9999)}/${need}</b> ${esc(BASE.MAT_INFO[m].name)}${ok ? ` ${IC('check', 12)}` : ` <small>még ${need - have} kell — ${esc(MAT_SRC[m])}</small>`}</span>
          <span class="bs-bar"><i style="width:${pct}%"></i></span></div>`;
      }).join('');
    }
    // Campaign line first, the Expedition line (when different) under it.
    function effLine(id, i, key) {
      const L = BASE.byId(id), d = L.levels[i], b = d.branches ? BASE.branch(id, key || BASE.branchOf(id)) : null;
      const exp = (b && b.exp) || d.exp;
      return `${esc(BASE.levelText(id, i, key))}${exp ? `<small class="bs-exp">Expedíció: ${esc(exp)}</small>` : ''}`;
    }
    const DAMP_NOTE = 'A Hadjárat-pályákon a százalékos hatások fele érvényes.';
    function costInline(cost) {
      return BASE.MATS.filter(m => cost && cost[m] > 0).map(m => `<span class="bs-ci2 ${BASE.state.mats[m] >= cost[m] ? '' : 'bs-short2'}">${IC(BASE.MAT_INFO[m].icon, 14)}${cost[m]}</span>`).join('');
    }
    const missLabel = cost => BASE.MATS.filter(m => BASE.state.mats[m] < (cost[m] || 0)).map(m => `${cost[m] - BASE.state.mats[m]} ${BASE.MAT_INFO[m].name}`).join(', ');
    // Level-3 branch cards: choose (with the upgrade) or switch (built level 3).
    function branchCards(id, lv, st) {
      const brs = st.branches; if (!brs) return '';
      if (lv < 2) return '';
      const choose = lv === 2;
      const cards = brs.map(b => {
        let foot = '';
        if (!choose) {
          const bs = BASE.branchStatus(id, b.key);
          if (bs.state === 'active') foot = `<span class="bs-chip bs-ch-max">${IC('check', 12)} Aktív</span>`;
          else foot = `<button type="button" class="bs-mini bs-brsw" data-k="${b.key}" ${bs.state === 'ok' ? '' : 'disabled'}>Váltás erre <span class="bs-cinl">${costInline(bs.cost)}</span></button>`
            + (bs.state === 'poor' ? `<small class="bs-miss">Hiányzik: ${esc(missLabel(bs.cost))}</small>` : '');
        }
        const on = !choose && BASE.branchOf(id) === b.key;
        return `<div class="bs-br ${on ? 'bs-br-on' : ''} bs-br-${b.key}"><b>${b.key === 'a' ? 'A' : 'B'} · ${esc(b.name)}</b><p>${esc(b.text)}</p>${b.exp ? `<small class="bs-exp">Expedíció: ${esc(b.exp)}</small>` : ''}${foot}</div>`;
      }).join('');
      const h = choose ? `${IC('star4', 14)} A 3. szinten két ág közül választasz` : `${IC('swirl', 14)} A 3. szint ága`;
      const note = choose ? 'Az ágat később díj ellenében átválthatod.' : `Váltás: a 3. szint árának fele (${costInline(BASE.branchCost(id))}).`;
      return `<div class="bs-brs"><h4>${h}</h4><div class="bs-brg">${cards}</div><div class="bs-brn">${note}</div></div>`;
    }
    function masteryBlock(id, ms) {
      if (!ms) return '';
      const L = BASE.byId(id), pips = Array.from({ length:ms.max }, (_, i) => `<i class="${i < ms.rank ? 'on' : ''}"></i>`).join('');
      const why = ms.state === 'locked' ? ms.reasons.map(r => `<div class="bs-req">${IC('lock', 13)} <span>${esc(r)}</span></div>`).join('') : '';
      const cost = ms.cost && ms.state !== 'max' ? `<div class="bs-cl">A ${ms.rank + 1}. fokozat ára</div><div class="bs-cost">${costHtml(ms.cost)}</div>` : '';
      return `<div class="bs-ms"><h4>${IC('laurel', 14)} Mesterfok <span class="bs-mpips">${pips}</span> <em>${ms.rank}/${ms.max}</em></h4>
        <p>Fokozatonként +1 % ${esc(L.stat || '')} a Hadjárat-pályákon${ms.rank ? ` (most: +${ms.rank} %)` : ''}.</p>${ms.state === 'max' ? `<p class="bs-okc">${IC('check', 12)} Elérted a legmagasabb fokozatot.</p>` : ''}${cost}${why}</div>`;
    }
    function brewBlock() {
      const rows = Object.keys(BASE.BREW).map(k => {
        const b = BASE.BREW[k], bs = BASE.brewStatus(k), n = BASE.stock(k);
        const btn = bs.state === 'locked' ? `<span class="bs-chip bs-ch-lk">${IC('lock', 12)} ${b.lv}. szint</span>`
          : `<button type="button" class="bs-mini bs-brew" data-k="${k}" ${bs.state === 'ok' ? '' : 'disabled'}>${bs.state === 'max' ? 'Tele' : 'Főzés'} <span class="bs-cinl">${costInline(b.cost)}</span></button>`;
        return `<div class="bs-row"><span class="bs-ri">${IC(b.icon, 24)}</span><span class="bs-rt"><b>${esc(b.name)}</b> <em>Raktár: ${n}/${BASE.STOCK_MAX}</em><small>${esc(b.text)}</small></span>${btn}</div>`;
      }).join('');
      return `<div class="bs-sub2"><h4>${IC('cauldron', 14)} Főzés</h4>${rows}<div class="bs-brn">A raktárban lévő főzetek pályánként egyszer automatikusan veled tartanak (a csatában a főzetgombokkal iszod meg őket); csak a megivott fogy el.</div></div>`;
    }
    function wandBlock() {
      const C = typeof CAMPAIGN !== 'undefined' ? CAMPAIGN : null, have = C && C.wands ? C.wands() : [];
      const rows = Object.keys(BASE.WAND_RANK).map(w => {
        const d = BASE.WAND_RANK[w], ws = BASE.wandStatus(w), info = C && C.WANDS && C.WANDS[w];
        const pips = Array.from({ length:BASE.WAND_MAX }, (_, i) => `<i class="${i < ws.rank ? 'on' : ''}"></i>`).join('');
        const owned = have.includes(w);
        const btn = ws.state === 'max' ? `<span class="bs-chip bs-ch-max">${IC('check', 12)} Kész</span>`
          : !owned ? `<span class="bs-chip bs-ch-lk">${IC('lock', 12)} Nincs még</span>`
          : `<button type="button" class="bs-mini bs-wand" data-k="${w}" ${ws.state === 'ok' ? '' : 'disabled'}>${ws.rank + 1}. fokozat <span class="bs-cinl">${costInline(ws.cost)}</span></button>`;
        const why = owned && ws.state === 'locked' ? `<small class="bs-miss">${esc(ws.reasons.join('; '))}</small>` : '';
        return `<div class="bs-row"><span class="bs-ri">${IC('wand', 22)}</span><span class="bs-rt"><b>${esc(info ? info.name : w)}</b> <span class="bs-pips">${pips}</span><small>+5 % pálcasebzés fokozatonként; 3.: ${esc(d.r3)}</small>${why}</span>${btn}</div>`;
      }).join('');
      return `<div class="bs-sub2"><h4>${IC('wand', 14)} A pálcák fokozatai</h4>${rows}<div class="bs-brn">A fokozatot a pálca saját magjának anyagával fizeted; a Pálcaműhely szintje a felső határ.</div></div>`;
    }
    function renderPanel() {
      const id = selected, L = BASE.byId(id), st = statusMap[id], lv = levelMap[id];
      if (!L || !st) return;
      const keep = panel.querySelector('.bs-pscroll'), sTop = keep ? keep.scrollTop : 0;
      const building = !!builds[id], lockedNow = isLocked(id), max = BASE.MAX_LEVEL, ms = st.mastery || null;
      const pips = [0, 1, 2].map(i => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
      const o = bakeOpt(id), thArg = (l, k2) => `${l}:${k2}`;
      // previews
      let prev;
      if (st.state === 'max') prev = `<figure class="bs-th bs-th1"><canvas data-th="${thArg(lv, 0)}"></canvas><figcaption>${IC('check', 12)} ${lv}. szint — teljesen kiépítve</figcaption></figure>`;
      else {
        prev = `<figure class="bs-th"><canvas data-th="${thArg(lv, lockedNow ? 1 : 0)}"></canvas><figcaption>Most: ${lockedNow ? 'zárva' : lv ? lv + '. szint' : 'kiépítetlen'}</figcaption></figure>
          <span class="bs-arrow">${IC('arrow_right', 18)}</span>
          <figure class="bs-th bs-th-next"><canvas data-th="${thArg(lv + 1, 2)}"></canvas><figcaption>${lv + 1}. szint</figcaption></figure>`;
      }
      // effects: campaign line first, Expedition line under it
      const now = lv ? L.levels.slice(0, lv).map((d, i) => `<li>${IC('check', 12)}<span><b>${i + 1}.</b> ${effLine(id, i)}</span></li>`).join('')
        : `<li class="bs-none"><span>Még nincs kiépítve, ezért nem ad hatást.</span></li>`;
      let nextCard = '';
      const branchNext = st.next && st.next.branches;
      if (st.next && !branchNext) {
        const gate = st.next.gate && !BASE.GATES[st.next.gate].ok() ? `<div class="bs-lockn">${IC('lock', 13)} ${esc(BASE.GATES[st.next.gate].text)}</div>` : '';
        nextCard = `<div class="bs-nextc"><h4>${IC('star4', 14)} A ${lv + 1}. szint ezt adja:</h4><p>${esc(st.next.text)}</p>${st.next.exp ? `<small class="bs-exp">Expedíció: ${esc(st.next.exp)}</small>` : ''}${gate}</div>`;
      } else if (branchNext && st.next.gate && !BASE.GATES[st.next.gate].ok()) {
        nextCard = `<div class="bs-nextc"><h4>${IC('star4', 14)} A 3. szint</h4><div class="bs-lockn">${IC('lock', 13)} ${esc(BASE.GATES[st.next.gate].text)}</div></div>`;
      }
      const later = L.levels.slice(lv + 1).map((d, i) => `<li><span><b>${lv + 2 + i}.</b> ${d.branches ? `Választható ág: ${d.branches.map(b => esc(b.name)).join(' vagy ')}` : esc(d.text)}</span></li>`).join('');
      // cost (with the material sources when short) in the scrolling part; the action button(s) stay visible at the bottom
      let act = '', costBlock = '';
      if (building) act = `<div class="bs-building">${IC('hammer', 16)} A házimanók már dolgoznak…</div>`;
      else if (st.state === 'max') {
        if (ms && ms.state !== 'max') {
          const lab = ms.state === 'ok' ? `${IC('laurel', 18)} Mesterfok: ${ms.rank + 1}. fokozat` : ms.state === 'locked' ? `${IC('lock', 16)} Mesterfok zárva — lásd fent` : `Hiányzik: ${esc(missLabel(ms.cost))}`;
          act = `<button type="button" class="bs-up bs-mup ${ms.state === 'ok' ? 'bs-go' : ''}" ${ms.state === 'ok' ? '' : 'disabled'}>${lab}</button>`;
        } else act = `<div class="bs-max">${IC('check', 15)} Teljesen kiépítve — minden hatás aktív</div>`;
      } else {
        const lockR = st.state === 'locked' ? st.reasons.map(r => `<div class="bs-req">${IC('lock', 14)} <span>${esc(r)}</span></div>`).join('') : '';
        const missing = st.state === 'poor' ? missLabel(st.cost) : '';
        costBlock = `<div class="bs-costb"><div class="bs-cl">A ${lv + 1}. szint ára</div><div class="bs-cost">${costHtml(st.cost)}</div>${lockR}</div>`;
        if (branchNext && st.state === 'ok') { // the upgrade button is the branch choice: still one tap after picking the room
          act = `<div class="bs-two">${st.next.branches.map(b => `<button type="button" class="bs-up bs-go bs-brup" data-k="${b.key}">${IC('hammer', 16)} <span>3. szint: <b>${esc(b.name)}</b></span></button>`).join('')}</div>`;
        } else {
          const label = st.state === 'ok' ? `${IC('hammer', 18)} Fejlesztés: ${lv + 1}. szint`
            : st.state === 'locked' ? `${IC('lock', 16)} Zárva — lásd fent` : `Hiányzik: ${esc(missing)}`;
          act = `<button type="button" class="bs-up ${st.state === 'ok' ? 'bs-go' : ''}" ${st.state === 'ok' ? '' : 'disabled'}>${label}</button>`;
        }
      }
      const extra = (id === 'lumpsluck' && lv >= 1 ? brewBlock() : '') + (id === 'palcamuhely' && lv >= 1 ? wandBlock() : '');
      panel.innerHTML = `<button type="button" class="bs-x" title="Bezárás (Esc)" aria-label="Bezárás">${IC('close', 16)}</button>
        <div class="bs-pscroll">
          <div class="bs-p-h"><span class="bs-p-ic">${IC(L.icon, 30)}</span>
            <div><b>${esc(L.name)}</b><small>${AREA_NAME[L.area] || ''} · ${lv}/${max}. szint <span class="bs-pips">${pips}</span></small></div></div>
          ${extra}${nextCard}${branchCards(id, lv, st)}${costBlock}${st.state === 'max' ? masteryBlock(id, ms) : ''}
          <div class="bs-prev">${prev}</div>
          <div class="bs-flav">${esc(L.flav)}</div>
          <div class="bs-effs"><div class="bs-sec">Jelenlegi hatások</div><ul class="bs-lv bs-now">${now}</ul>
          ${later ? `<div class="bs-sec">Később</div><ul class="bs-lv bs-later">${later}</ul>` : ''}
          ${lv < 3 && ms ? masteryBlock(id, ms) : ''}
          <div class="bs-damp">${esc(DAMP_NOTE)}</div></div>
        </div>
        <div class="bs-act">${act}</div>`;
      panel.classList.remove('bs-hidden');
      panel.querySelectorAll('canvas[data-th]').forEach(c => {
        const [tl, tk] = c.dataset.th.split(':').map(Number);
        // tk: 0 = as built, 1 = locked, 2 = the next level (branch A trim when the next level is the branch level)
        const src = thumb(id, tl, tk === 1, tk === 2 ? { br:o.br || 'a', m:o.m } : o);
        c.width = src.width; c.height = src.height;
        c.getContext('2d').drawImage(src, 0, 0);
      });
      const sc = panel.querySelector('.bs-pscroll'); if (sc && sTop) sc.scrollTop = sTop;
      const up = panel.querySelector('.bs-up:not(.bs-brup):not(.bs-mup)');
      if (up) up.addEventListener('click', () => tryUpgrade(id));
      panel.querySelectorAll('.bs-brup').forEach(b => b.addEventListener('click', () => tryUpgrade(id, b.dataset.k)));
      const mup = panel.querySelector('.bs-mup'); if (mup) mup.addEventListener('click', () => buyMastery(id));
      panel.querySelectorAll('.bs-brsw').forEach(b => b.addEventListener('click', () => switchBranch(id, b.dataset.k)));
      panel.querySelectorAll('.bs-brew').forEach(b => b.addEventListener('click', () => doBrew(b.dataset.k)));
      panel.querySelectorAll('.bs-wand').forEach(b => b.addEventListener('click', () => buyWand(b.dataset.k)));
      panel.querySelector('.bs-x').addEventListener('click', () => { sfx('click'); deselect(); });
    }
    /* ----- v2.1 purchases without a building site: branch switch, mastery rank, brew, wand rank ----- */
    function sparkle(id, n) { const r = ROOMS[id]; sim.burst((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, n || 40, [GOLD, '#fff6d0', '#ffd27a'], 140); }
    function shakeBtn(sel) { const b = panel.querySelector(sel); if (b) { b.classList.remove('bs-shake'); void b.offsetWidth; b.classList.add('bs-shake'); } sfx('resist'); }
    function switchBranch(id, key) {
      if (!BASE.setBranch(id, key)) { shakeBtn(`.bs-brsw[data-k="${key}"]`); return; }
      const b = BASE.branch(id, key);
      sfx('transform'); sparkle(id, 50);
      toast(`${IC('swirl', 16)} ${esc(BASE.byId(id).name)}: új ág — ${esc(b ? b.name : key)}`);
    }
    function buyMastery(id) {
      if (!BASE.upgradeMastery(id)) { shakeBtn('.bs-mup'); return; }
      sfx('synergy'); sparkle(id, 60);
      toast(`${IC('laurel', 16)} ${esc(BASE.byId(id).name)}: Mesterfok ${BASE.masteryRank(id)}/${BASE.MASTERY_MAX}`);
    }
    function doBrew(k) {
      if (!BASE.brew(k)) { shakeBtn(`.bs-brew[data-k="${k}"]`); return; }
      sfx('upgrade', 0.7); sparkle('lumpsluck', 24);
      toast(`${IC(BASE.BREW[k].icon, 16)} Elkészült: ${esc(BASE.BREW[k].name)} (raktár: ${BASE.stock(k)}/${BASE.STOCK_MAX})`);
    }
    function buyWand(w) {
      if (!BASE.upgradeWand(w)) { shakeBtn(`.bs-wand[data-k="${w}"]`); return; }
      const C = typeof CAMPAIGN !== 'undefined' ? CAMPAIGN : null, info = C && C.WANDS && C.WANDS[w];
      sfx('synergy'); sparkle('palcamuhely', 40);
      toast(`${IC('wand', 16)} ${esc(info ? info.name : w)}: ${BASE.wandRank(w)}. fokozat`);
    }
    function select(id) {
      selected = id; hoverEl.classList.add('bs-hidden'); closeList();
      sfx(SELECT_SFX[id] || 'select', 0.7);
      renderPanel();
      panelL = (panel.offsetWidth + 16) / k;
      focusRoom(id);
    }
    function deselect() { selected = null; panelL = 0; panel.classList.add('bs-hidden'); }

    /* ----- room list (every room with its level and state; one tap opens it) ----- */
    function stateChip(id) {
      const st = statusMap[id];
      if (builds[id]) return `<span class="bs-chip bs-ch-b">Épül…</span>`;
      if (st.state === 'ok' || buyIds.has(id)) return `<span class="bs-chip bs-ch-ok">${IC('hammer', 12)} Fejleszthető</span>`;
      if (st.state === 'max') return `<span class="bs-chip bs-ch-max">${IC('check', 12)} Kész</span>`;
      if (st.state === 'locked') return `<span class="bs-chip bs-ch-lk">${IC('lock', 12)} Zárva</span>`;
      return `<span class="bs-chip bs-ch-poor">Kevés alapanyag</span>`;
    }
    function renderList() {
      const p = BASE.progress();
      const areaOf = id => (id === 'hagrid' || ROOMS[id].area === 'grounds' ? 'grounds' : ROOMS[id].area);
      const group = area => IDS.filter(id => areaOf(id) === area).map(id => {
        const L = BASE.byId(id), lv = levelMap[id], pips = [0, 1, 2].map(i => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
        const mr = BASE.masteryRank ? BASE.masteryRank(id) : 0, br = lv >= 3 && BASE.hasBranches && BASE.hasBranches(id) ? BASE.branch(id, BASE.branchOf(id)) : null;
        const sub = (br ? `<span class="bs-li-s">${esc(br.name)}</span>` : '') + (mr ? `<span class="bs-li-s">${IC('laurel', 12)} ${mr}/${BASE.MASTERY_MAX}</span>` : '');
        return `<button type="button" class="bs-li ${buyIds.has(id) ? 'bs-li-ok' : ''}" data-id="${id}">
          <span class="bs-li-ic">${IC(L.icon, 26)}</span><span class="bs-li-t"><b>${esc(L.name)}</b><span class="bs-pips">${pips}</span> ${stateChip(id)}${sub}</span></button>`;
      }).join('');
      listEl.innerHTML = `<div class="bs-l-h"><b>${IC('map', 20)} Helyiségek</b><span>Kiépítve: <b>${p.built}</b>/${p.total}${p.masteryTotal ? ` · Mesterfok: <b>${p.mastery}</b>/${p.masteryTotal}` : ''}</span>
          <button type="button" class="bs-x" title="Bezárás (Esc)" aria-label="Bezárás">${IC('close', 16)}</button></div>
        <div class="bs-l-body"><div class="bs-l-g">${AREA_NAME.castle}</div><div class="bs-l-grid">${group('castle')}</div>
          <div class="bs-l-g">${AREA_NAME.grounds}</div><div class="bs-l-grid">${group('grounds')}</div>
          <div class="bs-l-g">${AREA_NAME.village}</div><div class="bs-l-grid">${group('village')}</div>
          <div class="bs-l-src">Alapanyag: unikornisszőr ${esc(MAT_SRC.unikornis)}, sárkányszívhúr ${esc(MAT_SRC.sarkany)}, főnixtoll ${esc(MAT_SRC.fonix)}.</div></div>`;
      listEl.querySelectorAll('.bs-li').forEach(b => b.addEventListener('click', () => select(b.dataset.id)));
      listEl.querySelector('.bs-x').addEventListener('click', () => { sfx('click'); closeList(); });
    }
    function openList() { listOpen = true; deselect(); renderList(); listEl.classList.remove('bs-hidden'); hoverEl.classList.add('bs-hidden'); }
    function closeList() { listOpen = false; listEl.classList.add('bs-hidden'); }
    function gotoNext() {
      const ids = upgradeable();
      if (!ids.length) { sfx('resist'); toast('Most nincs mit fejleszteni. Gyűjts alapanyagot a csatákban, vagy válts be fent.', true); return; }
      nextIdx = (Math.max(0, ids.indexOf(selected) + 1)) % ids.length;
      select(ids[nextIdx]);
    }

    /* ----- upgrade: house-elf building site, then a sparkling reveal of the new look ----- */
    function tryUpgrade(id, key) {
      if (builds[id]) return;
      const st0 = statusMap[id];
      if (st0 && st0.state === 'max') { if (st0.mastery && st0.mastery.state !== 'max') buyMastery(id); return; } // Enter on a built room
      if (st0 && st0.next && st0.next.branches && !key) { shakeBtn('.bs-brup'); return; } // the branch has to be picked
      const old = shown[id] ? shown[id].lv : 0;
      const li = levelFor(dpr * k * tgt.z);
      const oldImg = shown[id] ? roomImg(id, li, false) : null;
      builds[id] = { t:0, dur:BUILD_DUR, lv:old + 1, nextHit:0.35, old, oldImg }; // set first: BASE.upgrade() triggers refresh()
      if (!BASE.upgrade(id, key)) {
        delete builds[id];
        const b = panel.querySelector('.bs-up'); if (b) { b.classList.remove('bs-shake'); void b.offsetWidth; b.classList.add('bs-shake'); }
        sfx('resist'); return;
      }
      const lv = BASE.level(id);
      builds[id].lv = lv;
      sim.construct(id, BUILD_DUR);
      const r = ROOMS[id];
      sim.dust((r.x0 + r.x1) / 2, r.y1 - 20, 10);
      sfx('upgrade');
      // pre-bake the new look so the reveal does not hitch
      const po = { br:BASE.branchOf ? BASE.branchOf(id) : null, m:BASE.masteryRank ? BASE.masteryRank(id) : 0 };
      roomCache['pre:' + id] = { data:BASEART.bakeRoom(id, lv, LEVELS[li], false, po), li, po };
      renderPanel();
    }
    function finishBuild(id) {
      const b = builds[id]; delete builds[id];
      const pre = roomCache['pre:' + id]; delete roomCache['pre:' + id];
      shown[id] = { lv:b.lv, locked:false, br:pre ? pre.po.br : null, m:pre ? pre.po.m : 0 };
      roomCache[id] = { key:roomKey(id), byLi:{} };
      if (pre) roomCache[id].byLi[pre.li] = pre.data;
      sim.setLevel(id, b.lv, false, true);
      if (b.oldImg) reveals[id] = { t:0, dur:REVEAL_DUR, img:b.oldImg, lv:b.lv };
      else revealDone(id, b.lv);
      sfx('transform');
      labelCache.clear();
      refresh();
    }
    function revealDone(id, lv) {
      const r = ROOMS[id], cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
      sim.burst(cx, cy, 70, [GOLD, '#fff6d0', '#ffd27a'], 170);
      const L = BASE.byId(id);
      let sub = BASE.levelText ? BASE.levelText(id, lv - 1) : L.levels[lv - 1].text; if (sub.length > 74) sub = sub.slice(0, 72) + '…';
      texts.length = 0; texts.push({ id, icon:L.icon, text:`${L.name} · ${lv}. szint`, sub, lv, t:0, dur:3.2 });
      sfx('synergy');
      if (selected === id) renderPanel();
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
        cam.x = tgt.x = pinch.w.x - (mid.x - LW / 2) / z; cam.y = tgt.y = pinch.w.y - (mid.y - LH / 2) / z;
        anchor = null; return;
      }
      if (drag) {
        const dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
        // a finger wobbles more than a mouse: a larger threshold keeps taps as taps
        if (!drag.moved && Math.hypot(dx, dy) > (ev.pointerType === 'mouse' ? 5 : 10 / k)) { drag.moved = true; userCam = true; root.classList.add('bs-dragging'); hoverEl.classList.add('bs-hidden'); }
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
      const d = drag; drag = null; root.classList.remove('bs-dragging');
      if (d.moved) {
        if (performance.now() - d.lt < 80 && Math.hypot(d.vx, d.vy) > 60) inertia = { vx:clamp(d.vx, -4000, 4000), vy:clamp(d.vy, -4000, 4000) };
        return;
      }
      if (listOpen) closeList();
      const id = hitRoom(toWorld(p));
      if (id) { if (id === selected) focusRoom(id); else select(id); }
      else if (selected) deselect();
    }
    function onCancel(ev) { pointers.delete(ev.pointerId); drag = null; pinch = null; root.classList.remove('bs-dragging'); }
    function onWheel(ev) {
      ev.preventDefault();
      const p = toLogical(ev);
      const dy = ev.deltaMode === 1 ? ev.deltaY * 30 : ev.deltaY;
      tgt.z = clamp(tgt.z * Math.exp(-dy * 0.0016), ZMIN, ZMAX);
      anchor = { l:p, w:toWorld(p) }; inertia = null; userCam = true;
    }
    function zoomBy(f) { userCam = true; anchor = { l:{ x:LW / 2, y:LH / 2 }, w:toWorld({ x:LW / 2, y:LH / 2 }) }; tgt.z = clamp(tgt.z * f, ZMIN, ZMAX); }
    // PC hover card: name, level, state, and what the next level gives (the panel shows the same after a click).
    function updateHover(p) {
      const id = (p.x >= 0 && p.x <= LW && p.y >= headL && p.y <= LH - footL) ? hitRoom(toWorld(p)) : null;
      hover = id;
      cv.style.cursor = id ? 'pointer' : 'grab';
      if (!id || id === selected || listOpen) { hoverEl.classList.add('bs-hidden'); return; }
      const L = BASE.byId(id), st = statusMap[id], lv = levelMap[id];
      const state = builds[id] ? 'Épül…' : (st.state === 'ok' || buyIds.has(id)) ? '<span class="bs-okc">Fejleszthető!</span>' : st.state === 'max' ? 'Teljesen kiépítve'
        : st.state === 'locked' ? IC('lock', 12) + ' Zárva' : '<span class="bs-poorc">Kevés az alapanyag</span>';
      const nt = st.next ? (st.next.branches ? `választható ág: ${st.next.branches.map(b => b.name).join(' vagy ')}` : st.next.text) : '';
      const ms = st.mastery, mx = !st.next && ms ? `<div class="bs-h-nx">Mesterfok: ${ms.rank}/${ms.max}</div>` : '';
      const nx = st.next ? `<div class="bs-h-nx">${lv + 1}. szint: ${esc(nt.length > 90 ? nt.slice(0, 88) + '…' : nt)}</div>` : mx;
      hoverEl.innerHTML = `<b>${IC(L.icon, 16)} ${esc(L.name)}</b> <small>${lv}/${BASE.MAX_LEVEL}. szint · ${state}</small>${nx}<div class="bs-h-k">Kattints a részletekért</div>`;
      hoverEl.classList.remove('bs-hidden');
      const x = ox + p.x * k, y = oy + p.y * k;
      hoverEl.style.left = Math.max(6, Math.min(CW - hoverEl.offsetWidth - 6, x + 14)) + 'px';
      hoverEl.style.top = Math.min(CH - footEl.offsetHeight - hoverEl.offsetHeight - 4, Math.max(headEl.offsetHeight, y + 16)) + 'px';
    }
    function onLeave() { hover = null; hoverEl.classList.add('bs-hidden'); }
    function onKey(ev) {
      if (ev.target && ev.target.closest && ev.target.closest('input, textarea, select')) return;
      if (ev.key === 'Escape') {
        ev.stopPropagation(); ev.preventDefault();
        if (listOpen) closeList(); else if (selected) { deselect(); overview(); } else close();
        return;
      }
      const step = 120 / cam.z;
      const keys = { ArrowLeft:[-step, 0], ArrowRight:[step, 0], ArrowUp:[0, -step], ArrowDown:[0, step], a:[-step, 0], d:[step, 0], w:[0, -step], s:[0, step] };
      if (keys[ev.key]) { userCam = true; anchor = null; tgt.x += keys[ev.key][0]; tgt.y += keys[ev.key][1]; ev.preventDefault(); return; }
      if (ev.key === '+' || ev.key === '=') zoomBy(1.35);
      else if (ev.key === '-') zoomBy(1 / 1.35);
      else if (ev.key === '0') { deselect(); overview(); }
      else if (ev.key === 'l' || ev.key === 'L') { if (listOpen) closeList(); else openList(); }
      else if (ev.key === 'n' || ev.key === 'N') gotoNext();
      else if (ev.key === 'Enter' && selected) tryUpgrade(selected);
    }
    function close() { if (typeof o.onClose === 'function') o.onClose(); }
    root.querySelector('.bs-back').addEventListener('click', () => { sfx('click'); close(); });
    const tradeBtn = root.querySelector('.bs-trade'); // v2.0 material sink
    if (tradeBtn) tradeBtn.addEventListener('click', () => {
      const m = BASE.trade();
      if (m) { sfx('coin'); toast(`${IC(BASE.MAT_INFO.fonix.icon, 16)} Beváltva: ${BASE.TRADE[m]} ${esc(BASE.MAT_INFO[m].name)} → 1 főnixtoll`); }
      else { sfx('resist'); toast(`Beváltáshoz ${esc(tradeTitle.replace(' = 1 főnixtoll', ''))} kell (1 főnixtollért).`, true); tradeBtn.classList.remove('bs-bump'); void tradeBtn.offsetWidth; tradeBtn.classList.add('bs-bump'); }
    });
    root.querySelector('.bs-listb').addEventListener('click', () => { sfx('click'); if (listOpen) closeList(); else openList(); });
    nextBtn.addEventListener('click', () => gotoNext());
    root.querySelector('.bs-ov').addEventListener('click', () => { sfx('click'); closeList(); deselect(); overview(); });
    root.querySelectorAll('.bs-zb').forEach(b => b.addEventListener('click', () => { sfx('click'); zoomBy(b.dataset.z === 'in' ? 1.4 : 1 / 1.4); }));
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
    window.addEventListener('uizoom', resize); // the zoom of #app changed: same CSS size, new pixel ratio
    if (window.visualViewport && mobile) visualViewport.addEventListener('resize', onWinResize);

    /* ----- screen-space labels (cached sprites) ----- */
    const labelCache = new Map();
    // mode 0 = name + level pips, 1 = icon + pips (compact), 2 = mini chip: icon over three dots (crowded overview)
    function labelSprite(id, mode) {
      const st = statusMap[id], lv = shown[id] ? shown[id].lv : 0, b = !!builds[id];
      const key = id + ':' + lv + ':' + st.state + ':' + buyIds.has(id) + ':' + b + ':' + dpr * k + ':' + mode;
      let c = labelCache.get(key);
      if (c) return c;
      const L = BASE.byId(id), sc = dpr * k * UIS;
      const locked = st.state === 'locked' && lv === 0;
      if (mode === 2) {
        const w = 22, h = 26;
        c = document.createElement('canvas'); c.width = Math.ceil((w + 4) * sc); c.height = Math.ceil((h + 4) * sc);
        const lg = c.getContext('2d'); lg.scale(sc, sc); lg.translate(2, 2);
        lg.fillStyle = 'rgba(0,0,0,.45)'; rr(lg, 1, 2, w, h, 6); lg.fill();
        lg.fillStyle = locked ? '#24222a' : ROOMS[id].area === 'castle' ? '#1c1a2c' : '#2a1a10'; rr(lg, 0, 0, w, h, 6); lg.fill();
        lg.strokeStyle = buyIds.has(id) ? '#ffe9a0' : lv > 0 ? GOLD : '#7a6a4a'; lg.lineWidth = buyIds.has(id) ? 1.6 : 1; lg.stroke();
        drawIcon(lg, locked ? 'lock' : L.icon, w / 2, 10, 14);
        for (let i = 0; i < 3; i++) { lg.fillStyle = i < lv ? GOLD : '#4a4234'; lg.beginPath(); lg.arc(w / 2 + (i - 1) * 6, 21, 2, 0, TAU); lg.fill(); }
        c.lw = (w + 4) * UIS; c.lh = (h + 4) * UIS;
        labelCache.set(key, c); return c;
      }
      const compact = mode === 1;
      const m = document.createElement('canvas').getContext('2d');
      m.font = 'bold 12px Georgia, serif';
      // compact = the room's icon only; a closed room gets a lock icon in front
      const ISZ = 14, lead = (locked ? ISZ + 2 : 0) + (compact ? ISZ : 0);
      const tw = (compact ? 0 : m.measureText(L.name).width) + lead, w = tw + (compact ? 50 : 54), h = 20;
      c = document.createElement('canvas'); c.width = Math.ceil((w + 4) * sc); c.height = Math.ceil((h + 4) * sc);
      const lg = c.getContext('2d'); lg.scale(sc, sc); lg.translate(2, 2);
      lg.fillStyle = 'rgba(0,0,0,.45)'; rr(lg, 1, 2, w, h, 6); lg.fill();
      lg.fillStyle = locked ? '#24222a' : ROOMS[id].area === 'castle' ? '#1c1a2c' : '#2a1a10'; rr(lg, 0, 0, w, h, 6); lg.fill();
      lg.strokeStyle = buyIds.has(id) ? '#ffe9a0' : lv > 0 ? GOLD : '#7a6a4a'; lg.lineWidth = buyIds.has(id) ? 1.6 : 1; lg.stroke();
      lg.font = 'bold 12px Georgia, serif'; lg.textBaseline = 'middle'; lg.textAlign = 'left';
      lg.fillStyle = locked ? '#9a9088' : lv > 0 ? '#f3dc9a' : '#c8b898';
      let tx = compact ? 6 : 8;
      if (locked) { drawIcon(lg, 'lock', tx + ISZ / 2, h / 2, ISZ); tx += ISZ + 2; }
      if (compact) drawIcon(lg, L.icon, tx + ISZ / 2, h / 2, ISZ);
      else lg.fillText(L.name, tx, h / 2 + 0.5);
      for (let i = 0; i < 3; i++) {
        const cx = w - 36 + i * 11, cy = h / 2;
        lg.beginPath(); lg.moveTo(cx, cy - 4); lg.lineTo(cx + 4, cy); lg.lineTo(cx, cy + 4); lg.lineTo(cx - 4, cy); lg.closePath();
        lg.fillStyle = i < lv ? GOLD : '#2a2620'; lg.fill(); lg.strokeStyle = i < lv ? '#fff2c0' : '#6a5a40'; lg.lineWidth = 0.8; lg.stroke();
      }
      c.lw = (w + 4) * UIS; c.lh = (h + 4) * UIS;
      labelCache.set(key, c); return c;
    }
    function rr(cg, x, y, w, h, r) {
      cg.beginPath(); cg.moveTo(x + r, y); cg.lineTo(x + w - r, y); cg.quadraticCurveTo(x + w, y, x + w, y + r); cg.lineTo(x + w, y + h - r);
      cg.quadraticCurveTo(x + w, y + h, x + w - r, y + h); cg.lineTo(x + r, y + h); cg.quadraticCurveTo(x, y + h, x, y + h - r); cg.lineTo(x, y + r);
      cg.quadraticCurveTo(x, y, x + r, y); cg.closePath();
    }

    /* ----- frame ----- */
    let time = 0;
    function spawnMote(x, y, c, s) { if (motes.length < 160) motes.push({ x, y, vx:(Math.random() - 0.5) * 10, vy:-6 - Math.random() * 14, t:0, life:1.1 + Math.random() * 1.3, c, s }); }
    function update(dt, v) {
      time += dt;
      // camera easing (zoom in log space, anchored under the cursor while wheel-zooming)
      const f = 1 - Math.exp(-dt * 8);
      if (inertia) { tgt.x += inertia.vx * dt; tgt.y += inertia.vy * dt; cam.x = tgt.x; cam.y = tgt.y; const d = Math.exp(-dt * 4.5); inertia.vx *= d; inertia.vy *= d; if (Math.hypot(inertia.vx, inertia.vy) < 8) inertia = null; }
      cam.z = Math.exp(Math.log(cam.z) + (Math.log(tgt.z) - Math.log(cam.z)) * f);
      if (anchor) {
        cam.x = anchor.w.x - (anchor.l.x - LW / 2) / cam.z; cam.y = anchor.w.y - (anchor.l.y - LH / 2) / cam.z;
        tgt.x = anchor.w.x - (anchor.l.x - LW / 2) / tgt.z; tgt.y = anchor.w.y - (anchor.l.y - LH / 2) / tgt.z;
        if (Math.abs(Math.log(tgt.z / cam.z)) < 0.002) anchor = null;
      } else { cam.x += (tgt.x - cam.x) * f; cam.y += (tgt.y - cam.y) * f; }
      clampCam(tgt); clampCam(cam);
      sim.update(dt);
      for (const id of Object.keys(builds)) {
        const b = builds[id]; b.t += dt;
        if (b.t >= b.nextHit && b.t < b.dur - 0.3) { b.nextHit += 0.48; sfx(b.nextHit % 0.96 < 0.48 ? 'thunk' : 'clank', 0.45); const r = ROOMS[id]; sim.dust(r.x0 + Math.random() * r.w, r.y1 - 10, 2); }
        if (b.t >= b.dur) finishBuild(id);
      }
      for (const id of Object.keys(reveals)) {
        const rv = reveals[id]; rv.t += dt;
        const r = ROOMS[id], xw = r.ax0 + (r.ax1 - r.ax0) * ease(Math.min(1, rv.t / rv.dur));
        for (let i = 0; i < 3; i++) spawnMote(xw + (Math.random() - 0.5) * 6, r.y0 + Math.random() * r.h, Math.random() < 0.5 ? '#fff6d0' : GOLD, 2.6);
        if (rv.t >= rv.dur) { delete reveals[id]; revealDone(id, rv.lv); }
      }
      // ambient sparkles: rooms that can be upgraded now (gold), fully built rooms (rarer, white-gold)
      for (const id of IDS) {
        const r = ROOMS[id];
        if (r.x1 < v.x0 || r.x0 > v.x1 || r.y1 < v.y0 || r.y0 > v.y1 || builds[id]) continue;
        const can = buyIds.has(id), rate = can ? 2.4 : (shown[id] && shown[id].lv >= 3) ? 0.7 : 0;
        if (rate && Math.random() < rate * dt) spawnMote(r.x0 + 6 + Math.random() * (r.w - 12), r.y0 + r.h * (0.3 + Math.random() * 0.6), can ? GOLD : '#fff2c8', can ? 2.4 : 1.8);
      }
      for (let i = motes.length - 1; i >= 0; i--) { const m = motes[i]; m.t += dt; m.x += m.vx * dt; m.y += m.vy * dt; if (m.t >= m.life) motes.splice(i, 1); }
      for (let i = texts.length - 1; i >= 0; i--) { texts[i].t += dt; if (texts[i].t >= texts[i].dur) texts.splice(i, 1); }
    }
    function frame(now) {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      render(dt);
    }
    // candle flicker of a room's light map: two slow sines and a fast one, different per room
    const flick = (i, t) => 0.82 + 0.1 * Math.sin(t * 2.3 + i * 1.7) + 0.05 * Math.sin(t * 7.1 + i * 3.1) + 0.03 * Math.sin(t * 13 + i);
    function render(dt) {
      frameNo++;
      bakeBudget = 7; // ms of baking allowed this frame
      const vz = cam.z, v0 = { x0:cam.x - LW / 2 / vz, y0:cam.y - LH / 2 / vz, x1:cam.x + LW / 2 / vz, y1:cam.y + LH / 2 / vz };
      update(dt, v0);
      const z = cam.z, S = dpr * k * z;
      const v = { x0:cam.x - LW / 2 / z, y0:cam.y - LH / 2 / z, x1:cam.x + LW / 2 / z, y1:cam.y + LH / 2 / z };
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#03050f'; g.fillRect(0, 0, cv.width, cv.height);
      g.save();
      g.setTransform(S, 0, 0, S, dpr * (ox + k * (LW / 2 - cam.x * z)), dpr * (oy + k * (LH / 2 - cam.y * z)));
      g.imageSmoothingEnabled = true;
      // scenery tiles (a coarse full set always exists as fallback)
      const li = levelFor(S);
      drawEdges(v);
      const fine = drawTileLevel(li, v, false);
      if (fine.missing) { const base = drawTileLevel(0, v, true); for (const [c, x, y] of base.draws) g.drawImage(c, x, y, base.wt + base.ov, base.wt + base.ov); }
      for (const [c, x, y] of fine.draws) g.drawImage(c, x, y, fine.wt + fine.ov, fine.wt + fine.ov);
      sim.drawSky(g, v, S);
      // rooms: static back, live back layer, static front, live front layer, then the light pass (shade, warm glow)
      for (let i = 0; i < IDS.length; i++) {
        const id = IDS[i], r = ROOMS[id];
        if (r.ax1 < v.x0 - 60 || r.ax0 > v.x1 + 60 || r.ay1 < v.y0 - 60 || r.ay0 > v.y1 + 60) continue;
        const img = roomImg(id, li, true);
        g.drawImage(img.back, img.x, img.y, img.w, img.h);
        sim.drawRoom(g, id, false, v, S);
        if (img.front) g.drawImage(img.front, img.x, img.y, img.w, img.h);
        sim.drawRoom(g, id, true, v, S);
        if (img.shade) g.drawImage(img.shade, img.x, img.y, img.w, img.h);
        if (img.light) {
          g.globalCompositeOperation = 'lighter'; g.globalAlpha = flick(i, time);
          g.drawImage(img.light, img.x, img.y, img.w, img.h);
          g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
        }
        const rv = reveals[id];
        if (rv) { // the old look slides away behind a line of sparkles
          const u = ease(Math.min(1, rv.t / rv.dur)), xw = r.ax0 + (r.ax1 - r.ax0) * u, o2 = rv.img;
          g.save(); g.beginPath(); g.rect(xw, r.ay0 - 2, r.ax1 - xw + 2, r.ay1 - r.ay0 + 4); g.clip();
          g.drawImage(o2.back, o2.x, o2.y, o2.w, o2.h); if (o2.front) g.drawImage(o2.front, o2.x, o2.y, o2.w, o2.h); if (o2.shade) g.drawImage(o2.shade, o2.x, o2.y, o2.w, o2.h);
          g.restore();
          g.fillStyle = 'rgba(255,240,190,.85)'; g.fillRect(xw - 1.2, r.y0, 2.4, r.h);
          for (let j = 0; j < 5; j++) BASEART.glow(g, xw, r.y0 + (j + 0.5) * r.h / 5, 26, '#ffe9a0', 0.45);
        }
      }
      sim.drawFront(g, v, S);
      for (const m of motes) {
        const u = m.t / m.life, a = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
        g.globalAlpha = Math.max(0, a); BASEART.star4(g, m.x, m.y, m.s * (0.6 + 0.4 * Math.sin(m.t * 9 + m.x)), m.c);
      }
      g.globalAlpha = 1;
      drawHighlights(S, v);
      g.restore();
      if (frameNo % 120 === 0) trimRoomCache(li);
      drawLabels();
    }
    function drawHighlights(S, v) {
      if (selected && !listOpen) { // dim everything around the selected room
        const r = ROOMS[selected], m = 6;
        g.fillStyle = 'rgba(2,3,10,.42)';
        const x0 = r.x0 - m, y0 = r.y0 - m, x1 = r.x1 + m, y1 = r.y1 + m;
        g.fillRect(v.x0, v.y0, v.x1 - v.x0, y0 - v.y0); g.fillRect(v.x0, y1, v.x1 - v.x0, v.y1 - y1);
        g.fillRect(v.x0, y0, x0 - v.x0, y1 - y0); g.fillRect(x1, y0, v.x1 - x1, y1 - y0);
      }
      for (const id of [hover, selected]) {
        if (!id) continue;
        const r = ROOMS[id], px = dpr / S;
        g.save();
        if (id === selected) {
          g.strokeStyle = 'rgba(255,233,160,.9)'; g.lineWidth = 1.6 * px; g.strokeRect(r.x0 - 1, r.y0 - 1, r.w + 2, r.h + 2);
          // gilded corner brackets
          const L = Math.min(22, r.w * 0.2) , pu = 1 + 0.25 * Math.sin(time * 4);
          g.strokeStyle = '#ffe9a0'; g.lineWidth = 3.2 * px * pu; g.lineCap = 'round';
          for (const [cx, cy, sx, sy] of [[r.x0 - 3, r.y0 - 3, 1, 1], [r.x1 + 3, r.y0 - 3, -1, 1], [r.x0 - 3, r.y1 + 3, 1, -1], [r.x1 + 3, r.y1 + 3, -1, -1]]) {
            g.beginPath(); g.moveTo(cx, cy + sy * L); g.lineTo(cx, cy); g.lineTo(cx + sx * L, cy); g.stroke();
          }
        } else {
          g.strokeStyle = 'rgba(255,233,160,.75)'; g.lineWidth = 1.8 * px;
          g.setLineDash([6 * px, 4 * px]); g.strokeRect(r.x0 - 1, r.y0 - 1, r.w + 2, r.h + 2);
          g.globalAlpha = 0.08; g.fillStyle = '#ffe9a0'; g.fillRect(r.x0, r.y0, r.w, r.h);
        }
        g.restore();
      }
      // reveal flash after an upgrade
      for (const tx of texts) {
        const r = ROOMS[tx.id], u = tx.t / tx.dur;
        if (u < 0.25) { g.globalAlpha = (1 - u / 0.25) * 0.6; g.fillStyle = '#fff6d8'; g.fillRect(r.x0, r.y0, r.w, r.h); g.globalAlpha = 1; }
      }
    }
    function drawLabels() {
      g.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
      const fade = clamp((1.9 - cam.z) / 0.6, 0, 1);
      const compactZ = mobile ? 0.75 : 0.62;
      for (const id of IDS) {
        const r = ROOMS[id], st = statusMap[id];
        const p = toScreen((r.x0 + r.x1) / 2, r.area === 'village' ? r.y0 + 14 : r.y0 + 4);
        if (p.x < -80 || p.x > LW + 80 || p.y < 30 || p.y > LH + 20) continue;
        if (fade > 0.02 || id === hover) {
          const mode = id === hover ? 0 : r.w * cam.z < 74 * UIS ? 2 : cam.z < compactZ ? 1 : 0;
          const c = labelSprite(id, mode);
          g.globalAlpha = id === hover ? 1 : fade * (selected && selected !== id ? 0.45 : 1);
          g.drawImage(c, p.x - c.lw / 2, p.y - c.lh / 2, c.lw, c.lh);
          g.globalAlpha = 1;
        }
        if (buyIds.has(id) && !builds[id]) { // pulsing "can upgrade" badge (a level, a mastery rank, a brew or a wand rank)
          const q = toScreen(r.x1 - 10, r.y0 + 12), pu = 0.5 + 0.5 * Math.sin(time * 4 + r.x0), s = UIS;
          BASEART.glow(g, q.x, q.y, 15 * s, GOLD, 0.35 + pu * 0.4);
          g.fillStyle = '#2a2008'; g.beginPath(); g.arc(q.x, q.y, 8.5 * s, 0, TAU); g.fill(); g.strokeStyle = GOLD; g.lineWidth = 1.4; g.stroke();
          g.save(); g.translate(q.x, q.y); g.scale(s, s);
          g.fillStyle = '#ffe9a0'; g.beginPath(); g.moveTo(0, -5.5 - pu); g.lineTo(4.6, 1.5 - pu); g.lineTo(1.6, 1.5 - pu); g.lineTo(1.6, 5); g.lineTo(-1.6, 5); g.lineTo(-1.6, 1.5 - pu); g.lineTo(-4.6, 1.5 - pu); g.closePath(); g.fill();
          g.restore();
        }
      }
      for (const tx of texts) { // level-up banner: name, level pips, what the new level gives
        const r = ROOMS[tx.id], u = tx.t / tx.dur, a = u < 0.08 ? u / 0.08 : u > 0.72 ? 1 - (u - 0.72) / 0.28 : 1;
        const p = toScreen((r.x0 + r.x1) / 2, r.y0), s = UIS;
        const x = clamp(p.x, 200 * s, LW - (selected ? panelL : 0) - 200 * s), y = clamp(p.y - 56 * s - 20 * u, headL + 34 * s, LH - footL - 60 * s);
        g.globalAlpha = Math.max(0, a); g.textBaseline = 'middle';
        g.font = `bold ${Math.round(20 * s)}px Georgia, serif`;
        const tw = g.measureText(tx.text).width, isz = 26 * s;
        g.font = `${Math.round(13 * s)}px Georgia, serif`;
        const sw = g.measureText(tx.sub).width, bw = Math.max(tw + isz + 30 * s, sw + 30 * s), bh = 64 * s;
        g.fillStyle = 'rgba(16,11,4,.88)'; rr(g, x - bw / 2, y - 22 * s, bw, bh, 10 * s); g.fill();
        g.strokeStyle = GOLD; g.lineWidth = 1.5; g.stroke();
        g.font = `bold ${Math.round(20 * s)}px Georgia, serif`; g.textAlign = 'left';
        const x0 = x - (tw + isz + 6 * s) / 2;
        drawIcon(g, tx.icon, x0 + isz / 2, y - 2 * s, isz);
        g.fillStyle = '#ffe39a'; g.fillText(tx.text, x0 + isz + 6 * s, y - 2 * s);
        g.textAlign = 'center'; g.font = `${Math.round(13 * s)}px Georgia, serif`; g.fillStyle = '#f6efdc'; g.fillText(tx.sub, x, y + 22 * s);
        for (let i = 0; i < 3; i++) { // level pips under the banner, the new one pops in
          const cx = x + (i - 1) * 14 * s, cy = y + 42 * s, on = i < tx.lv, pop = i === tx.lv - 1 ? 1 + 0.5 * Math.max(0, 1 - u * 6) : 1, d = 5 * s * pop;
          g.beginPath(); g.moveTo(cx, cy - d); g.lineTo(cx + d, cy); g.lineTo(cx, cy + d); g.lineTo(cx - d, cy); g.closePath();
          g.fillStyle = on ? GOLD : '#2a2620'; g.fill(); g.strokeStyle = on ? '#fff2c0' : '#6a5a40'; g.lineWidth = 1; g.stroke();
        }
        g.globalAlpha = 1;
      }
    }

    resize(); refresh();
    // warm-up: the coarse scenery level and every room at the coarse level
    for (let iy = 0; iy * TILE / LEVELS[0] < W.y1 - W.y0; iy++) for (let ix = 0; ix * TILE / LEVELS[0] < W.x1 - W.x0; ix++) tileCanvas(0, ix, iy, true);
    for (const id of IDS) roomImg(id, 0, false);
    overview(); cam.x = tgt.x; cam.y = tgt.y; cam.z = tgt.z; clampCam(cam);
    started = true; raf = requestAnimationFrame(frame);
    // index.html re-fits #app on the next frame after a screen change: measure again, then frame the overview
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!alive) return; resize(); if (!selected && !drag && !pinch) overview(); }));
    // controller hook (js/gamepad.js): every room as a client point (the middle of its hit box), and the click action on it
    root._pad = {
      nodes:() => {
        const r = cv.getBoundingClientRect(), zx = r.width / (cv.offsetWidth || r.width) || 1;
        return IDS.map(id => { const h = ROOMS[id].hit, p = toScreen((h[0] + h[2]) / 2, (h[1] + h[3]) / 2); return { id, x:r.left + p.x * k * zx, y:r.top + p.y * k * zx }; });
      },
      activate:id => { if (!ROOMS[id]) return; if (listOpen) closeList(); if (id === selected) focusRoom(id); else select(id); },
      selected:() => selected,
    };

    return {
      destroy() {
        alive = false; cancelAnimationFrame(raf); unsub(); clearTimeout(toastT);
        window.removeEventListener('keydown', onKey, true);
        if (ro) ro.disconnect();
        window.removeEventListener('resize', onWinResize);
        window.removeEventListener('uizoom', resize);
        if (window.visualViewport && mobile) visualViewport.removeEventListener('resize', onWinResize);
        tiles.clear(); labelCache.clear(); thumbCache.clear();
        root.remove();
      },
      refresh,
      // test hooks (tools/base-test.html, tools/base-game.html)
      _debug:{ cam, tgt, focus:id => select(id), overview, setZoom:(z, x, y) => { userCam = true; anchor = null; tgt.z = cam.z = z; tgt.x = cam.x = x; tgt.y = cam.y = y; },
        // runs n frames synchronously (dt each) and returns the mean JS time per frame in ms
        run:(n, dt) => { const t0 = performance.now(); for (let i = 0; i < n; i++) render(dt == null ? 1 / 60 : dt); return (performance.now() - t0) / n; },
        sim, tiles, select, deselect, tryUpgrade, openList, closeList, gotoNext, switchBranch, buyMastery, doBrew, buyWand,
        view:() => ({ LW, LH, k, headL, footL, panelL, zFit }), toScreen, worldToClient:(x, y) => { const p = toScreen(x, y), r = cv.getBoundingClientRect(), zx = r.width / (cv.offsetWidth || r.width) || 1; return { x:r.left + p.x * k * zx, y:r.top + p.y * k * zx }; } },
    };
  }

  return { mount };
})();
