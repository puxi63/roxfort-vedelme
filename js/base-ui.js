'use strict';
/*
 * Home base screen "A bázis": a cut-open cross-section of Hogwarts and the Hogsmeade high street (js/base-art.js),
 * with a free camera (drag to pan, wheel / pinch to zoom, smooth easing), living rooms, and an upgrade panel.
 *   const ui = BASEUI.mount(containerEl, { onClose });  ...  ui.refresh();  ui.destroy();
 * Needs BASE (js/base.js) and BASEART (js/base-art.js); uses ICON (js/icons.js, drawn icons, no emoji) and AUDIO
 * when present.
 * Logical view is 960 x 720, scaled to fit the root element (letterboxed); the canvas is rendered at devicePixelRatio
 * (capped at 2). The static scenery is baked into 512 px tiles per zoom level and each room's static interior into
 * offscreen canvases per level; only the live layer (characters, effects) is drawn every frame.
 */
const BASEUI = (() => {
  const TAU = Math.PI * 2;
  const LW = 960, LH = 720;
  const GOLD = '#e8c46a';
  const TILE = 512;
  const LEVELS = [0.375, 0.75, 1.5, 3, 6];            // canvas px per world unit of the baked scenery
  const ZMAX = 2.6;
  const PANEL_W = 312, HEAD_H = 50, FOOT_H = 54;
  const AREA_NAME = { castle:'A kastély', village:'Roxmorts' };
  const SELECT_SFX = { bagolyhaz:'owl', posta:'owl', szarnyasvadkan:'goat', hagrid:'growl' };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);
  // Drawn icons (js/icons.js); without it the icons are simply left out.
  const HAS_ICON = () => typeof ICON !== 'undefined';
  const IC = (name, size, cls) => (HAS_ICON() ? ICON.html(name, size, cls) : '');
  function drawIcon(g, name, x, y, size) { if (HAS_ICON()) ICON.draw(g, name, x, y, size); }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function mount(container, opts) {
    if (typeof BASE === 'undefined' || typeof BASEART === 'undefined') throw new Error('BASEUI needs BASE (js/base.js) and BASEART (js/base-art.js)');
    const o = opts || {};
    const W = BASEART.WORLD, ROOMS = BASEART.ROOMS, IDS = BASEART.ROOM_IDS;
    const ZMIN = 0.4;
    const root = document.createElement('div');
    root.className = 'bs-root';
    root.innerHTML = `
      <canvas class="bs-cv"></canvas>
      <div class="bs-head">
        <div class="bs-title">${IC('castle', 24)} A bázis<small>Roxfort és Roxmorts</small></div>
        <div class="bs-mats">${BASE.MATS.map(m => `<span class="bs-mat" data-m="${m}" title="${esc(BASE.MAT_INFO[m].short)}"><i>${IC(BASE.MAT_INFO[m].icon, 20)}</i><b>0</b><em>${esc(BASE.MAT_INFO[m].name)}</em></span>`).join('')}</div>
      </div>
      <div class="bs-zoom">
        <button type="button" class="bs-zb" data-z="in" title="Nagyítás (+)">＋</button>
        <button type="button" class="bs-zb" data-z="out" title="Kicsinyítés (−)">－</button>
        <button type="button" class="bs-zb" data-z="all" title="Áttekintés (0)">${IC('home', 16)}</button>
      </div>
      <div class="bs-hover bs-hidden"></div>
      <div class="bs-panel bs-hidden"></div>
      <div class="bs-foot">
        <button type="button" class="bs-btn bs-back">${IC('arrow_left', 14)} Vissza</button>
        <span class="bs-hint">Húzd a képet a mozgatáshoz · görgő vagy csípés: nagyítás · kattints egy helyiségre a fejlesztéshez<br>
          <span class="bs-hint2">Alapanyag csatákból: unikornisszőr minden győzelemért, sárkányszívhúr elit csatákért, főnixtoll főellenségekért</span></span>
        <span class="bs-prog"></span>
      </div>`;
    container.appendChild(root);
    const cv = root.querySelector('.bs-cv'), g = cv.getContext('2d');
    const panel = root.querySelector('.bs-panel'), hoverEl = root.querySelector('.bs-hover'), progEl = root.querySelector('.bs-prog');
    const matEls = {}; root.querySelectorAll('.bs-mat').forEach(el => { matEls[el.dataset.m] = el; });

    let dpr = 1, k = 1, ox = 0, oy = 0, CW = 0, CH = 0;
    let alive = true, raf = 0, last = performance.now();
    const cam = { x:1360, y:700, z:ZMIN }, tgt = { x:1360, y:700, z:ZMIN };
    let anchor = null, inertia = null;
    let selected = null, hover = null;
    const statusMap = {}, levelMap = {}, shown = {};         // shown[id] = { lv, locked } currently displayed
    let lastMats = null;
    const sim = BASEART.createSim();
    const builds = {};                                        // id -> { t, dur, lv, nextHit }
    const texts = [];

    function sfx(name, vol) { try { if (typeof AUDIO !== 'undefined' && AUDIO.sfx) AUDIO.sfx(name, vol ? { vol } : undefined); } catch (e) { /* audio unavailable */ } }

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

    /* ----- room canvases (per displayed level and zoom level) ----- */
    const roomCache = {};                                     // id -> { key, byLi: { li: data } }
    function roomKey(id) { const s = shown[id]; return s.lv + ':' + (s.locked ? 1 : 0); }
    function roomImg(id, li, allowBake) {
      const key = roomKey(id);
      let rc = roomCache[id];
      if (!rc || rc.key !== key) { rc = roomCache[id] = { key, byLi:{} }; }
      if (rc.byLi[li]) return rc.byLi[li];
      if (allowBake && bakeBudget > 0) {
        const t0 = performance.now();
        rc.byLi[li] = BASEART.bakeRoom(id, shown[id].lv, LEVELS[li], shown[id].locked);
        bakeBudget -= Math.max(1, performance.now() - t0);
        return rc.byLi[li];
      }
      for (let i = li - 1; i >= 0; i--) if (rc.byLi[i]) return rc.byLi[i];
      for (let i = li + 1; i < LEVELS.length; i++) if (rc.byLi[i]) return rc.byLi[i];
      rc.byLi[0] = BASEART.bakeRoom(id, shown[id].lv, LEVELS[0], shown[id].locked);
      return rc.byLi[0];
    }
    function trimRoomCache(li) { // keep only the levels around the current one
      for (const id of IDS) { const rc = roomCache[id]; if (!rc) continue; for (const k2 of Object.keys(rc.byLi)) if (Math.abs(k2 - li) > 1 && +k2 !== 0) delete rc.byLi[k2]; }
    }

    /* ----- state -> header, footer, rooms ----- */
    function isLocked(id) { return levelMap[id] === 0 && statusMap[id].state === 'locked'; }
    function refresh() {
      for (const L of BASE.LOCS) { statusMap[L.id] = BASE.status(L.id); levelMap[L.id] = BASE.level(L.id); }
      for (const id of IDS) {
        if (builds[id]) continue;
        const lv = levelMap[id] || 0, lk = isLocked(id);
        if (!shown[id] || shown[id].lv !== lv || shown[id].locked !== lk) {
          const first = !shown[id];
          shown[id] = { lv, locked:lk };
          sim.setLevel(id, lv, lk, !first);
        }
      }
      for (const m of BASE.MATS) {
        const v = BASE.state.mats[m], el = matEls[m];
        el.querySelector('b').textContent = v;
        if (lastMats && lastMats[m] !== v) { el.classList.remove('bs-bump'); void el.offsetWidth; el.classList.add('bs-bump'); }
      }
      lastMats = Object.assign({}, BASE.state.mats);
      const p = BASE.progress();
      progEl.innerHTML = `Kiépítve: <b>${p.built}</b>/${p.total}`;
      labelCache.clear();
      if (selected) renderPanel();
    }
    const unsub = BASE.onChange(() => { if (alive) refresh(); });

    /* ----- geometry ----- */
    function resize() {
      const w = root.clientWidth || LW, h = root.clientHeight || LH;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      CW = w; CH = h;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      k = Math.min(w / LW, h / LH); ox = (w - LW * k) / 2; oy = (h - LH * k) / 2;
      labelCache.clear();
    }
    const toLogical = ev => { const r = cv.getBoundingClientRect(); return { x:(ev.clientX - r.left - ox) / k, y:(ev.clientY - r.top - oy) / k }; };
    const toWorld = (p, c) => { c = c || cam; return { x:c.x + (p.x - LW / 2) / c.z, y:c.y + (p.y - LH / 2) / c.z }; };
    const toScreen = (x, y) => ({ x:(x - cam.x) * cam.z + LW / 2, y:(y - cam.y) * cam.z + LH / 2 });
    function clampCam(c) {
      c.z = clamp(c.z, ZMIN, ZMAX);
      const hw = LW / 2 / c.z, hh = LH / 2 / c.z, padR = selected ? PANEL_W / c.z : 0;
      const x0 = W.x0 + hw, x1 = W.x1 - hw + padR, y0 = W.y0 + hh, y1 = W.y1 - hh;
      c.x = x0 > x1 ? (W.x0 + W.x1) / 2 : clamp(c.x, x0, x1);
      c.y = y0 > y1 ? (W.y0 + W.y1) / 2 : clamp(c.y, y0, y1);
    }
    function overview() { anchor = null; inertia = null; tgt.z = ZMIN; tgt.x = 1400; tgt.y = 640; }
    function focusRoom(id) {
      const r = ROOMS[id];
      let bx0 = r.ax0, by0 = r.ay0, bx1 = r.ax1, by1 = r.ay1;
      if (r.area === 'village') by0 = r.y0 - 110;
      if (id === 'hagrid') { [bx0, by0, bx1, by1] = r.hit; by0 -= 40; }
      const aw = LW - PANEL_W - 40, ah = LH - HEAD_H - FOOT_H - 40;
      const z = clamp(Math.min(aw / (bx1 - bx0), ah / (by1 - by0)), ZMIN, ZMAX);
      anchor = null; inertia = null;
      tgt.z = z;
      tgt.x = (bx0 + bx1) / 2 + (PANEL_W / 2 + 4) / z;
      tgt.y = (by0 + by1) / 2 - ((HEAD_H - FOOT_H) / 2) / z;
    }
    function hitRoom(wp) {
      for (const id of IDS) { const h = ROOMS[id].hit; if (wp.x >= h[0] && wp.x <= h[2] && wp.y >= h[1] && wp.y <= h[3]) return id; }
      return null;
    }

    /* ----- panel ----- */
    function costHtml(cost) {
      return BASE.MATS.filter(m => cost[m] > 0).map(m => {
        const have = BASE.state.mats[m], ok = have >= cost[m];
        return `<span class="bs-c ${ok ? '' : 'bs-short'}" title="${esc(BASE.MAT_INFO[m].short)}">${IC(BASE.MAT_INFO[m].icon, 16)} <b>${cost[m]}</b> ${esc(BASE.MAT_INFO[m].name)} <small>(van ${have})</small></span>`;
      }).join('');
    }
    function renderPanel() {
      const id = selected, L = BASE.byId(id), st = statusMap[id], lv = levelMap[id];
      if (!L || !st) return;
      const building = !!builds[id];
      const rows = L.levels.map((d, i) => {
        const cls = i < lv ? 'bs-done' : i === lv ? 'bs-next' : 'bs-later';
        const mark = i < lv ? IC('check', 12) : i === lv ? IC('play', 11) : '·';
        const gate = d.gate && i >= lv && !BASE.GATES[d.gate].ok() ? ` <span class="bs-lockn">${IC('lock', 12)} ${esc(BASE.GATES[d.gate].text)}</span>` : '';
        return `<li class="${cls}"><i>${mark}</i><span><b>${i + 1}. szint:</b> ${esc(d.text)}${gate}</span></li>`;
      }).join('');
      let foot = '';
      if (building) foot = `<div class="bs-building">${IC('hammer', 15)} A házimanók már dolgoznak…</div>`;
      else if (st.state === 'max') foot = `<div class="bs-max">${IC('check', 14)} Teljesen kiépítve — minden hatás aktív</div>`;
      else {
        foot = `<div class="bs-cost"><span class="bs-cl">A(z) ${lv + 1}. szint ára:</span>${costHtml(st.cost)}</div>`;
        foot += st.reasons.map(r => `<div class="bs-req">${IC('cross', 13)} ${esc(r)}</div>`).join('');
        foot += `<button type="button" class="bs-up" ${st.state === 'ok' ? '' : 'disabled'}>${st.state === 'ok' ? IC('hammer', 15) + ' Fejlesztés' : st.state === 'locked' ? IC('lock', 14) + ' Zárva' : 'Nincs elég alapanyag'}</button>`;
      }
      const pips = [0, 1, 2].map(i => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
      panel.innerHTML = `<button type="button" class="bs-x" title="Bezárás (Esc)">${IC('close', 14)}</button>
        <div class="bs-p-h"><span class="bs-p-ic">${IC(L.icon, 30)}</span>
          <div><b>${esc(L.name)}</b><small>${AREA_NAME[L.area]} · ${lv}/${BASE.MAX_LEVEL}. szint <span class="bs-pips">${pips}</span></small></div></div>
        <div class="bs-flav">${esc(L.flav)}</div><ul class="bs-lv">${rows}</ul>${foot}`;
      panel.classList.remove('bs-hidden');
      const up = panel.querySelector('.bs-up');
      if (up) up.addEventListener('click', () => tryUpgrade(id));
      panel.querySelector('.bs-x').addEventListener('click', () => { sfx('click'); deselect(); });
    }
    function select(id) {
      selected = id; hoverEl.classList.add('bs-hidden');
      sfx(SELECT_SFX[id] || 'select', 0.7);
      renderPanel(); focusRoom(id);
    }
    function deselect() { selected = null; panel.classList.add('bs-hidden'); }

    /* ----- upgrade: house-elf building site, then a reveal ----- */
    const BUILD_DUR = 2.3;
    function tryUpgrade(id) {
      if (builds[id]) return;
      const old = shown[id] ? shown[id].lv : 0;
      builds[id] = { t:0, dur:BUILD_DUR, lv:old + 1, nextHit:0.35, old }; // set first: BASE.upgrade() triggers refresh()
      if (!BASE.upgrade(id)) {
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
      const li = levelFor(dpr * k * tgt.z);
      roomCache['pre:' + id] = { key:lv + ':0', data:BASEART.bakeRoom(id, lv, LEVELS[li], false), li };
      renderPanel();
    }
    function finishBuild(id) {
      const b = builds[id]; delete builds[id];
      shown[id] = { lv:b.lv, locked:false };
      const pre = roomCache['pre:' + id]; delete roomCache['pre:' + id];
      roomCache[id] = { key:roomKey(id), byLi:{} };
      if (pre) roomCache[id].byLi[pre.li] = pre.data;
      sim.setLevel(id, b.lv, false, true);
      const r = ROOMS[id], cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
      sim.burst(cx, cy, 60, [GOLD, '#fff6d0', '#ffd27a'], 160);
      const L = BASE.byId(id);
      let sub = L.levels[b.lv - 1].text; if (sub.length > 70) sub = sub.slice(0, 68) + '…';
      texts.length = 0; texts.push({ id, icon:L.icon, text:`${L.name} · ${b.lv}. szint`, sub, t:0, dur:3 });
      sfx('transform');
      labelCache.clear();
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
        pinch = { d0:Math.hypot(a.x - b.x, a.y - b.y) || 1, z0:cam.z, w:toWorld(mid) };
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
        if (!drag.moved && Math.hypot(dx, dy) > 5) { drag.moved = true; root.classList.add('bs-dragging'); hoverEl.classList.add('bs-hidden'); }
        if (drag.moved) {
          anchor = null;
          cam.x = tgt.x = drag.c0.x - dx / cam.z; cam.y = tgt.y = drag.c0.y - dy / cam.z;
          const now = performance.now(), dt = Math.max(1, now - drag.lt) / 1000;
          drag.vx = (drag.last.x - p.x) / cam.z / dt; drag.vy = (drag.last.y - p.y) / cam.z / dt;
          drag.last = p; drag.lt = now;
          return;
        }
      }
      if (!pointers.size || ev.pointerType === 'mouse') updateHover(p);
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
      anchor = { l:p, w:toWorld(p) }; inertia = null;
    }
    function zoomBy(f) { anchor = { l:{ x:LW / 2, y:LH / 2 }, w:toWorld({ x:LW / 2, y:LH / 2 }) }; tgt.z = clamp(tgt.z * f, ZMIN, ZMAX); }
    function updateHover(p) {
      const id = (p.x >= 0 && p.x <= LW && p.y >= HEAD_H && p.y <= LH - FOOT_H) ? hitRoom(toWorld(p)) : null;
      hover = id;
      cv.style.cursor = id ? 'pointer' : 'grab';
      if (!id || id === selected) { hoverEl.classList.add('bs-hidden'); return; }
      const L = BASE.byId(id), st = statusMap[id], lv = levelMap[id];
      const state = builds[id] ? 'Épül…' : st.state === 'ok' ? '<span class="bs-okc">Fejleszthető!</span>' : st.state === 'max' ? 'Teljesen kiépítve' : st.state === 'locked' ? IC('lock', 12) + ' Zárva' : 'Kevés az alapanyag';
      hoverEl.innerHTML = `<b>${IC(L.icon, 16)} ${esc(L.name)}</b> <small>${lv}/${BASE.MAX_LEVEL}. szint · ${state}</small>`;
      hoverEl.classList.remove('bs-hidden');
      const x = ox + p.x * k, y = oy + p.y * k;
      hoverEl.style.left = Math.min(CW - hoverEl.offsetWidth - 6, x + 14) + 'px';
      hoverEl.style.top = Math.max(HEAD_H, y + 16) + 'px';
    }
    function onLeave() { hover = null; hoverEl.classList.add('bs-hidden'); }
    function onKey(ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); if (selected) { deselect(); overview(); } else close(); return; }
      const step = 120 / cam.z;
      const keys = { ArrowLeft:[-step, 0], ArrowRight:[step, 0], ArrowUp:[0, -step], ArrowDown:[0, step], a:[-step, 0], d:[step, 0], w:[0, -step], s:[0, step] };
      if (keys[ev.key]) { anchor = null; tgt.x += keys[ev.key][0]; tgt.y += keys[ev.key][1]; ev.preventDefault(); return; }
      if (ev.key === '+' || ev.key === '=') zoomBy(1.35);
      else if (ev.key === '-') zoomBy(1 / 1.35);
      else if (ev.key === '0') overview();
      else if (ev.key === 'Enter' && selected) tryUpgrade(selected);
    }
    function close() { if (typeof o.onClose === 'function') o.onClose(); }
    root.querySelector('.bs-back').addEventListener('click', () => { sfx('click'); close(); });
    root.querySelectorAll('.bs-zb').forEach(b => b.addEventListener('click', () => {
      sfx('click');
      if (b.dataset.z === 'in') zoomBy(1.4); else if (b.dataset.z === 'out') zoomBy(1 / 1.4); else { deselect(); overview(); }
    }));
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onCancel);
    cv.addEventListener('pointerleave', onLeave);
    cv.addEventListener('wheel', onWheel, { passive:false });
    window.addEventListener('keydown', onKey, true);
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => resize()); ro.observe(root); }
    else window.addEventListener('resize', resize);

    /* ----- screen-space labels (cached sprites) ----- */
    const labelCache = new Map();
    function labelSprite(id, compact) {
      const st = statusMap[id], lv = shown[id] ? shown[id].lv : 0, b = !!builds[id];
      const key = id + ':' + lv + ':' + st.state + ':' + b + ':' + dpr * k + ':' + (compact ? 1 : 0);
      let c = labelCache.get(key);
      if (c) return c;
      const L = BASE.byId(id), sc = dpr * k;
      const m = document.createElement('canvas').getContext('2d');
      m.font = 'bold 12px Georgia, serif';
      const locked = st.state === 'locked' && lv === 0;
      // compact = the room's icon only; a closed room gets a lock icon in front
      const ISZ = 14, lead = (locked ? ISZ + 2 : 0) + (compact ? ISZ : 0);
      const tw = (compact ? 0 : m.measureText(L.name).width) + lead, w = tw + (compact ? 50 : 54), h = 20;
      c = document.createElement('canvas'); c.width = Math.ceil((w + 4) * sc); c.height = Math.ceil((h + 4) * sc);
      const lg = c.getContext('2d'); lg.scale(sc, sc); lg.translate(2, 2);
      lg.fillStyle = 'rgba(0,0,0,.45)'; rr(lg, 1, 2, w, h, 6); lg.fill();
      lg.fillStyle = locked ? '#24222a' : ROOMS[id].area === 'castle' ? '#1c1a2c' : '#2a1a10'; rr(lg, 0, 0, w, h, 6); lg.fill();
      lg.strokeStyle = st.state === 'ok' ? '#ffe9a0' : lv > 0 ? GOLD : '#7a6a4a'; lg.lineWidth = st.state === 'ok' ? 1.6 : 1; lg.stroke();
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
      c.lw = w + 4; c.lh = h + 4;
      labelCache.set(key, c); return c;
    }
    function rr(cg, x, y, w, h, r) {
      cg.beginPath(); cg.moveTo(x + r, y); cg.lineTo(x + w - r, y); cg.quadraticCurveTo(x + w, y, x + w, y + r); cg.lineTo(x + w, y + h - r);
      cg.quadraticCurveTo(x + w, y + h, x + w - r, y + h); cg.lineTo(x + r, y + h); cg.quadraticCurveTo(x, y + h, x, y + h - r); cg.lineTo(x, y + r);
      cg.quadraticCurveTo(x, y, x + r, y); cg.closePath();
    }

    /* ----- frame ----- */
    let time = 0;
    function update(dt) {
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
      for (let i = texts.length - 1; i >= 0; i--) { texts[i].t += dt; if (texts[i].t >= texts[i].dur) texts.splice(i, 1); }
    }
    function frame(now) {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      render(dt);
    }
    function render(dt) {
      frameNo++;
      bakeBudget = 7; // ms of baking allowed this frame
      update(dt);
      const z = cam.z, S = dpr * k * z;
      const v = { x0:cam.x - LW / 2 / z, y0:cam.y - LH / 2 / z, x1:cam.x + LW / 2 / z, y1:cam.y + LH / 2 / z };
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#03050f'; g.fillRect(0, 0, cv.width, cv.height);
      g.save();
      g.beginPath(); g.rect(dpr * ox, dpr * oy, dpr * LW * k, dpr * LH * k); g.clip();
      g.setTransform(S, 0, 0, S, dpr * (ox + k * (LW / 2 - cam.x * z)), dpr * (oy + k * (LH / 2 - cam.y * z)));
      g.imageSmoothingEnabled = true;
      // scenery tiles (a coarse full set always exists as fallback)
      const li = levelFor(S);
      const fine = drawTileLevel(li, v, false);
      if (fine.missing) { const base = drawTileLevel(0, v, true); for (const [c, x, y] of base.draws) g.drawImage(c, x, y, base.wt + base.ov, base.wt + base.ov); }
      for (const [c, x, y] of fine.draws) g.drawImage(c, x, y, fine.wt + fine.ov, fine.wt + fine.ov);
      sim.drawSky(g, v, S);
      // rooms: static back, live back layer, static front, live front layer
      for (const id of IDS) {
        const r = ROOMS[id];
        if (r.ax1 < v.x0 - 60 || r.ax0 > v.x1 + 60 || r.ay1 < v.y0 - 60 || r.ay0 > v.y1 + 60) continue;
        const img = roomImg(id, li, true);
        g.drawImage(img.back, img.x, img.y, img.w, img.h);
        sim.drawRoom(g, id, false, v, S);
        if (img.front) g.drawImage(img.front, img.x, img.y, img.w, img.h);
        sim.drawRoom(g, id, true, v, S);
      }
      sim.drawFront(g, v, S);
      drawHighlights(S);
      g.restore();
      if (frameNo % 120 === 0) trimRoomCache(li);
      drawLabels();
    }
    function drawHighlights(S) {
      for (const id of [hover, selected]) {
        if (!id) continue;
        const r = ROOMS[id];
        g.save();
        g.strokeStyle = id === selected ? 'rgba(255,233,160,.95)' : 'rgba(255,233,160,.55)'; g.lineWidth = (id === selected ? 2.4 : 1.6) * dpr / S;
        g.setLineDash(id === selected ? [] : [6 * dpr / S, 4 * dpr / S]);
        g.strokeRect(r.x0 - 1, r.y0 - 1, r.w + 2, r.h + 2);
        g.restore();
      }
      // reveal glow after an upgrade
      for (const tx of texts) {
        const r = ROOMS[tx.id], u = tx.t / tx.dur;
        if (u < 0.3) { g.globalAlpha = (1 - u / 0.3) * 0.7; g.fillStyle = '#fff6d8'; g.fillRect(r.x0, r.y0, r.w, r.h); g.globalAlpha = 1; }
      }
    }
    function drawLabels() {
      g.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
      const fade = clamp((1.9 - cam.z) / 0.6, 0, 1);
      for (const id of IDS) {
        const r = ROOMS[id], st = statusMap[id];
        const p = toScreen((r.x0 + r.x1) / 2, r.area === 'village' ? r.y0 + 14 : r.y0 + 4);
        if (p.x < -80 || p.x > LW + 80 || p.y < 30 || p.y > LH + 20) continue;
        if (fade > 0.02 || id === hover) {
          const c = labelSprite(id, cam.z < 0.62 && id !== hover);
          g.globalAlpha = id === hover ? 1 : fade * (selected && selected !== id ? 0.55 : 1);
          g.drawImage(c, p.x - c.lw / 2, p.y - c.lh / 2, c.lw, c.lh);
          g.globalAlpha = 1;
        }
        if (st.state === 'ok' && !builds[id]) { // pulsing "can upgrade" badge
          const q = toScreen(r.x1 - 10, r.y0 + 12), pu = 0.5 + 0.5 * Math.sin(time * 4 + r.x0);
          BASEART.glow(g, q.x, q.y, 15, GOLD, 0.35 + pu * 0.4);
          g.fillStyle = '#2a2008'; g.beginPath(); g.arc(q.x, q.y, 8.5, 0, TAU); g.fill(); g.strokeStyle = GOLD; g.lineWidth = 1.4; g.stroke();
          g.fillStyle = '#ffe9a0'; g.beginPath(); g.moveTo(q.x, q.y - 5.5 - pu); g.lineTo(q.x + 4.6, q.y + 1.5 - pu); g.lineTo(q.x + 1.6, q.y + 1.5 - pu); g.lineTo(q.x + 1.6, q.y + 5); g.lineTo(q.x - 1.6, q.y + 5); g.lineTo(q.x - 1.6, q.y + 1.5 - pu); g.lineTo(q.x - 4.6, q.y + 1.5 - pu); g.closePath(); g.fill();
        }
      }
      for (const tx of texts) {
        const r = ROOMS[tx.id], u = tx.t / tx.dur, a = u < 0.08 ? u / 0.08 : u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1;
        const p = toScreen((r.x0 + r.x1) / 2, r.y0);
        const x = clamp(p.x, 180, LW - (selected ? PANEL_W : 0) - 180), y = clamp(p.y - 44 - 24 * u, HEAD_H + 30, LH - FOOT_H - 40);
        g.globalAlpha = Math.max(0, a); g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = 'bold 20px Georgia, serif';
        const tw = g.measureText(tx.text).width, isz = tx.icon ? 26 : 0, x0 = x - (tw + (isz ? isz + 6 : 0)) / 2;
        g.textAlign = 'left'; g.fillStyle = '#000'; g.fillText(tx.text, x0 + (isz ? isz + 6 : 0) + 1.5, y + 1.5); g.fillStyle = '#ffe39a'; g.fillText(tx.text, x0 + (isz ? isz + 6 : 0), y);
        if (isz) drawIcon(g, tx.icon, x0 + isz / 2, y, isz);
        g.textAlign = 'center';
        g.font = '13px Georgia, serif'; g.fillStyle = '#000'; g.fillText(tx.sub, x + 1, y + 22); g.fillStyle = '#f6efdc'; g.fillText(tx.sub, x, y + 21);
        g.globalAlpha = 1;
      }
    }

    resize(); refresh();
    // warm-up: the coarse scenery level and every room at the coarse level
    for (let iy = 0; iy * TILE / LEVELS[0] < W.y1 - W.y0; iy++) for (let ix = 0; ix * TILE / LEVELS[0] < W.x1 - W.x0; ix++) tileCanvas(0, ix, iy, true);
    for (const id of IDS) roomImg(id, 0, false);
    overview(); cam.x = tgt.x; cam.y = tgt.y; cam.z = tgt.z; clampCam(cam);
    raf = requestAnimationFrame(frame);

    return {
      destroy() {
        alive = false; cancelAnimationFrame(raf); unsub();
        window.removeEventListener('keydown', onKey, true);
        if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
        tiles.clear(); labelCache.clear();
        root.remove();
      },
      refresh,
      // test hooks (tools/base-test.html)
      _debug:{ cam, tgt, focus:id => { selected = id; renderPanel(); focusRoom(id); }, overview, setZoom:(z, x, y) => { anchor = null; tgt.z = cam.z = z; tgt.x = cam.x = x; tgt.y = cam.y = y; },
        // runs n frames synchronously (dt each) and returns the mean JS time per frame in ms
        run:(n, dt) => { const t0 = performance.now(); for (let i = 0; i < n; i++) render(dt == null ? 1 / 60 : dt); return (performance.now() - t0) / n; }, sim, tiles, select, deselect, tryUpgrade },
    };
  }

  return { mount };
})();
