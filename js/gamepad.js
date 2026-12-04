/* Xbox / standard Gamepad API controller support (window.PAD).
 *
 * Polls navigator.getGamepads() in its own requestAnimationFrame loop, only while a pad is connected. The first
 * controller input switches on "controller mode" (html.pad): focus rings, the battle cursor and the pad hints are only
 * shown then; a real mouse move, click or touch switches it off again, so mouse, keyboard and touch play never change.
 *
 * Battle: a cursor snaps between the build spots (free and built), the hero, the wave skulls and the map gimmicks
 * (left stick / D-pad in the pressed direction). A acts on it (build ring, tower ring, hero, wave), B cancels. In a ring
 * the stick / D-pad picks a button, A presses it. X uses the highlighted spell or potion (LB / RB cycle), then the
 * left stick aims a free reticle, A casts. Y selects the hero (aim + A: walk there; LB / RB + X spend a skill point),
 * RS: the hero's Patronus, LS: help, RT: next wave, LT: speed, Menu: pause menu, View: tactical pause.
 *
 * Menus (every DOM layer: #overlay screens, #pmenu, the album / letter layers, the save modal, the wave card, the help
 * panel): spatial focus navigation over the visible clickable elements of the topmost layer; A clicks, B goes back
 * (an Escape key event first, the layer's back / close button if Escape changed nothing), LB / RB switch tabs, range
 * inputs move with left / right, the right stick scrolls. The constellation tree and the base expose their canvas stars
 * / rooms through root._pad (js/tree-ui.js, js/base-ui.js), so they are reachable like buttons; there the right stick
 * pans and LT / RT zoom.
 *
 * Test hooks: PAD.poll(now) runs one step by hand, PAD.manual(true) stops the internal loop (tools/gamepad-test.html),
 * PAD.state() describes the current mode / focus. */
window.PAD = (() => {
  'use strict';
  const BTN = { A:0, B:1, X:2, Y:3, LB:4, RB:5, LT:6, RT:7, VIEW:8, START:9, LS:10, RS:11, UP:12, DOWN:13, LEFT:14, RIGHT:15 };
  const DEAD = 0.4, REP_DELAY = 350, REP_RATE = 110, REP_RATE_BATTLE = 170, AIM_SPEED = 520, NUDGE = 20;
  const html = document.documentElement;
  const elCache = {};
  // cached lookups: the battle sync reads a few fixed HUD elements every frame
  const $ = id => { const e = elCache[id]; if (e && e.isConnected) return e; return (elCache[id] = document.getElementById(id)); };
  const st = {
    padMode:false, raf:0, manual:false, prev:[], rep:null, rrep:null, lastT:0, ctxT:0, maintT:0, toastShown:false,
    ctx:null, layer:null, layerKey:null, focus:null, focusSig:'', focusRect:null,
    // battle
    battle:null, cur:null, aim:null, mode:'', ringFirst:null, ringKey:null, spellKey:null, spellFirst:null, skillKey:null, skillFirst:null,
  };

  /* ---------- small helpers ---------- */
  const has = name => { try { return typeof window[name] === 'function'; } catch (e) { return false; } };
  const call = (fn, ...a) => { try { return fn(...a); } catch (e) { console.error(e); return undefined; } };
  const battleObj = () => { try { return typeof B !== 'undefined' && B && !B.over ? B : null; } catch (e) { return null; } };
  const pmOpen = () => { try { return typeof PM !== 'undefined' && PM.open; } catch (e) { return false; } };
  const ovEl = () => $('overlay');
  const shown = el => !!el && !el.classList.contains('hidden') && el.getClientRects().length > 0;
  const sfx = k => { try { if (typeof AUDIO !== 'undefined') AUDIO.sfx(k); } catch (e) { /* ignore */ } };
  const quant4 = (dx, dy) => (Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]);

  /* ---------- controller mode ---------- */
  function setPadMode(on) {
    if (st.padMode === on) return;
    st.padMode = on;
    html.classList.toggle('pad', on);
    if (!on) {
      hideRing();
      st.layer = null; st.layerKey = null;
      const b = battleObj(); if (b) { b.hover = null; b.mouse = null; b.skullHot = -1; }
    }
    st.ctxT = 0; st.maintT = 0;
    if (battleObj() && has('renderInfo')) call(window.renderInfo);
  }
  // only real input leaves controller mode (the pad code itself dispatches synthetic mouseover / click events)
  addEventListener('mousemove', e => { if (e.isTrusted && (e.movementX || e.movementY)) setPadMode(false); }, true);
  addEventListener('pointerdown', e => { if (e.isTrusted && e.pointerType !== 'touch') setPadMode(false); }, true);
  addEventListener('touchstart', e => { if (e.isTrusted) setPadMode(false); }, { capture:true, passive:true });

  function toast(text) {
    let el = $('padToast');
    if (!el) { el = document.createElement('div'); el.id = 'padToast'; document.body.appendChild(el); }
    el.textContent = text;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* ---------- polling ---------- */
  function padList() { try { return navigator.getGamepads ? Array.from(navigator.getGamepads()) : []; } catch (e) { return []; } }
  function activePad() { const l = padList(); return l.find(p => p && p.connected && p.mapping === 'standard') || l.find(p => p && p.connected) || null; }
  function start() { if (!st.raf && !st.manual) { st.lastT = performance.now(); st.raf = requestAnimationFrame(loop); } }
  function stop() { if (st.raf) cancelAnimationFrame(st.raf); st.raf = 0; st.prev = []; st.rep = null; st.rrep = null; }
  function loop(now) {
    st.raf = 0;
    if (st.manual) return;
    const gp = activePad();
    if (!gp) { stop(); return; }
    step(gp, now);
    st.raf = requestAnimationFrame(loop);
  }
  addEventListener('gamepadconnected', () => {
    if (!st.toastShown) { st.toastShown = true; toast('Kontroller csatlakoztatva'); }
    start();
  });
  addEventListener('gamepaddisconnected', () => { if (!activePad()) stop(); });
  if (activePad()) start(); // already connected (e.g. after a reload)

  function step(gp, now) {
    const dt = Math.min(0.05, Math.max(0, (now - st.lastT) / 1000)); st.lastT = now;
    const bs = gp.buttons || [], cur = [];
    for (let i = 0; i < 17; i++) { const b = bs[i]; cur[i] = !!(b && (b.pressed || b.value > 0.5)); }
    const ax = gp.axes || [], lx = ax[0] || 0, ly = ax[1] || 0, rx = ax[2] || 0, ry = ax[3] || 0;
    const lm = Math.hypot(lx, ly), rm = Math.hypot(rx, ry);
    const downs = [];
    for (let i = 0; i < 17; i++) if (cur[i] && !st.prev[i]) downs.push(i);
    st.prev = cur;
    if (downs.length || lm > DEAD || rm > DEAD) setPadMode(true);
    if (!st.padMode) return;
    if (downs.length || now - st.ctxT > 400) refreshCtx(now);

    // directions: the D-pad wins over the left stick
    let dx = (cur[BTN.RIGHT] ? 1 : 0) - (cur[BTN.LEFT] ? 1 : 0), dy = (cur[BTN.DOWN] ? 1 : 0) - (cur[BTN.UP] ? 1 : 0), src = 'd';
    if (!dx && !dy && lm > DEAD) { dx = lx; dy = ly; src = 's'; }
    const bmode = st.ctx === 'battle' ? battleMode() : '';
    if (src === 's' && (bmode === 'aim' || bmode === 'hero')) { moveAim(lx, ly, lm, dt); st.rep = null; }
    else if (dx || dy) {
      let qx = dx, qy = dy;
      if (st.ctx !== 'battle') [qx, qy] = quant4(dx, dy);
      const nk = src + Math.round(Math.atan2(qy, qx) / (Math.PI / 4));
      const rate = st.ctx === 'battle' ? REP_RATE_BATTLE : REP_RATE;
      if (!st.rep || st.rep.key !== nk) { st.rep = { key:nk, t:now + REP_DELAY }; nav(qx, qy, src); }
      else if (now >= st.rep.t) { st.rep.t = now + rate; nav(qx, qy, src); }
    } else st.rep = null;

    for (const i of downs) button(i);
    rightStick(rx, ry, rm, dt, now);
    if (st.ctx === 'battle') syncBattle();
    else if (now - st.maintT > 150) { st.maintT = now; maintainMenu(); }
    if (st.focus && st.focus.v) placeRing(st.focus);
  }

  /* ---------- context: which layer gets the input ---------- */
  function topLayer() {
    const sio = document.querySelector('.sio-back'); if (sio) return sio;
    const pl = document.querySelectorAll('.prog-layer'); if (pl.length) return pl[pl.length - 1];
    const uf = document.querySelector('.uu-float'); if (uf && uf.querySelector('.uu-x')) return uf; // modal unit card / wave card
    if (pmOpen()) return $('pmenu');
    const ov = ovEl(); if (ov && !ov.classList.contains('hidden')) return ov;
    if (battleObj() && shown($('hHelpPanel'))) return $('hHelpPanel');
    return null;
  }
  function refreshCtx(now) {
    st.ctxT = now;
    const L = topLayer();
    st.ctx = L ? 'menu' : battleObj() ? 'battle' : '';
    if (st.ctx !== 'battle') st.battle = null;
  }
  function layerKey(L) {
    if (!L) return null;
    if (L.id === 'pmenu') { const b = $('pmBox'); return 'pm:' + (b ? b.className : ''); }
    if (L.id === 'overlay') return L.querySelector(':scope > .scr') || L;
    return L;
  }

  /* ---------- buttons ---------- */
  function button(i) {
    if (st.ctx === 'battle') battleButton(i);
    else if (st.ctx === 'menu') menuButton(i);
  }

  function nav(dx, dy, src) {
    if (st.ctx === 'battle') battleNav(dx, dy, src);
    else if (st.ctx === 'menu') menuNav(dx, dy);
  }

  /* =====================================================================
   * Battle
   * ===================================================================== */
  function battleMode() {
    const b = battleObj(); if (!b) return '';
    const r = $('radial');
    if (r && r.firstElementChild && (b.radial || b.selTower)) return 'ring';
    if (b.casting) return 'aim';
    if (b.heroSel) return 'hero';
    return 'cursor';
  }
  function heroUp() { try { return heroAlive(); } catch (e) { return false; } }
  function battleTargets() {
    const b = battleObj(), out = []; if (!b) return out;
    if (b.spots) for (const key of b.spots) { const [cx, cy] = key.split(',').map(Number); out.push({ kind:'spot', id:key, x:cx * T + T / 2, y:cy * T + T / 2 }); }
    if (heroUp()) out.push({ kind:'hero', id:'hero', x:b.champ.x, y:b.champ.y - 14 });
    try { for (const s of skullList()) out.push({ kind:'skull', id:'s' + s.i, i:s.i, x:s.x, y:s.y }); } catch (e) { /* no skulls */ }
    const G = b.gm;
    if (G) {
      if (G.kind === 'gates' && G.uses > 0 && G.gates) G.gates.forEach((g, i) => { if (!(g.shut > 0)) out.push({ kind:'gm', id:'gate' + i, x:g.x, y:g.y }); });
      if (G.kind === 'fireworks' && G.uses > 0 && G.crate) out.push({ kind:'gm', id:'crate', x:G.crate.x, y:G.crate.y });
      if (G.kind === 'bridge_blow' && !G.blown && G.br) out.push({ kind:'gm', id:'bridge', x:G.br.x, y:G.br.y });
      if (G.kind === 'snitch' && G.snitch) out.push({ kind:'gm', id:'snitch', x:G.snitch.x, y:G.snitch.y });
    }
    return out;
  }
  // The current position of the cursor's target (moving targets: the hero, the Snitch); null = it is gone
  function resolveCur() {
    const c = st.cur, b = battleObj(); if (!c || !b) return null;
    if (c.kind === 'spot') return b.spots && b.spots.has(c.id) ? c : null;
    if (c.kind === 'hero') return heroUp() ? Object.assign(c, { x:b.champ.x, y:b.champ.y - 14 }) : null;
    const t = battleTargets().find(o => o.id === c.id);
    return t ? Object.assign(c, t) : null;
  }
  function nearestTarget(x, y, pred) {
    let best = null, bd = Infinity;
    for (const t of battleTargets()) { if (pred && !pred(t)) continue; const d = Math.hypot(t.x - x, t.y - y); if (d < bd) { bd = d; best = t; } }
    return best;
  }
  function initCursor(b) {
    // the free build spot nearest to the middle of the road, else the hero
    let mid = { x:W / 2, y:H / 2 };
    try { const pts = b.path.pts; mid = pts[Math.floor(pts.length / 2)]; } catch (e) { /* no path */ }
    st.cur = nearestTarget(mid.x, mid.y, t => t.kind === 'spot' && !b.towers.some(w => w.cx * T + T / 2 === t.x && w.cy * T + T / 2 === t.y)) || nearestTarget(mid.x, mid.y);
    st.aim = null; st.ringFirst = null; st.ringKey = null; st.spellKey = null; st.spellFirst = null; st.skillKey = null; st.skillFirst = null;
  }
  function snapCursor(dx, dy) {
    const p = resolveCur() || { x:W / 2, y:H / 2 }, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
    let best = null, bs = Infinity;
    for (const t of battleTargets()) {
      if (st.cur && t.id === st.cur.id) continue;
      const vx = t.x - p.x, vy = t.y - p.y, d = Math.hypot(vx, vy);
      if (d < 4) continue;
      const along = vx * ux + vy * uy;
      if (along / d < 0.5) continue; // a 60 degree cone around the pressed direction
      const s = along + Math.abs(vx * uy - vy * ux) * 2;
      if (s < bs) { bs = s; best = t; }
    }
    if (best) st.cur = best;
  }

  function battleNav(dx, dy, src) {
    const m = battleMode();
    if (m === 'ring') ringNav(dx, dy, src);
    else if (m === 'aim' || m === 'hero') { if (src === 'd') nudgeAim(dx, dy); }
    else snapCursor(dx, dy);
  }

  /* ----- the free aim reticle (spell target, hero move order) ----- */
  function clampAim() { st.aim.x = Math.max(4, Math.min(W - 4, st.aim.x)); st.aim.y = Math.max(4, Math.min(H - 4, st.aim.y)); }
  function moveAim(lx, ly, lm, dt) {
    if (!st.aim) return;
    const k = Math.min(1, (lm - DEAD) / (1 - DEAD)), v = AIM_SPEED * (0.25 + 0.75 * k * k) * dt / (lm || 1);
    st.aim.x += lx * v; st.aim.y += ly * v; clampAim();
  }
  function nudgeAim(dx, dy) { if (!st.aim) return; st.aim.x += Math.sign(dx) * NUDGE; st.aim.y += Math.sign(dy) * NUDGE; clampAim(); }
  function startAim(m) {
    const b = battleObj(), p = resolveCur() || { x:W / 2, y:H / 2 };
    if (m === 'hero' && heroUp()) { st.aim = { x:b.champ.x, y:b.champ.y - 14 }; return; }
    // a spell starts on the live enemy nearest to the cursor (else on the cursor)
    let best = null, bd = Infinity;
    for (const e of b.enemies) { if (e.dead || e.hidden || e.burrow) continue; const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < bd) { bd = d; best = e; } }
    st.aim = best ? { x:best.x, y:best.y - 10 } : { x:p.x, y:p.y };
    clampAim();
  }

  /* ----- ring menus (#radial: the build ring and the tower ring) ----- */
  const ringBtns = () => Array.from($('radial').getElementsByClassName('rbtn'));
  const ringKeyOf = el => el.dataset.k || el.dataset.a || (el.classList.contains('max') ? 'max' : '');
  const ringPos = el => ({ x:parseFloat(el.style.left) || 0, y:parseFloat(el.style.top) || 0 });
  function ringFocusEl() { return st.ringKey ? ringBtns().find(el => ringKeyOf(el) === st.ringKey) || null : null; }
  function setRingFocus(el, hover) {
    const old = ringFocusEl();
    if (old && old !== el) { old.classList.remove('pad-f'); if (hover) old.dispatchEvent(new MouseEvent('mouseout', { bubbles:true })); }
    st.ringKey = el ? ringKeyOf(el) : null;
    if (!el) return;
    el.classList.add('pad-f');
    if (hover && old !== el) el.dispatchEvent(new MouseEvent('mouseover', { bubbles:true })); // the parchment bubble / ally card
  }
  function ringNav(dx, dy, src) {
    const bs = ringBtns(); if (!bs.length) return;
    const ps = bs.map(ringPos), c = ps.reduce((a, p) => ({ x:a.x + p.x / ps.length, y:a.y + p.y / ps.length }), { x:0, y:0 });
    const cur = ringFocusEl(), ci = bs.indexOf(cur);
    let pick = null;
    if (src === 'd' && dx && !dy && ci >= 0 && bs.length > 2) { // left / right walk around the ring in angle order
      const ang = p => { let a = Math.atan2(p.y - c.y, p.x - c.x) + Math.PI / 2; while (a < 0) a += Math.PI * 2; return a; };
      const order = bs.map((el, i) => ({ el, a:ang(ps[i]) })).sort((u, v) => u.a - v.a), oi = order.findIndex(o => o.el === cur);
      pick = order[(oi + (dx > 0 ? 1 : -1) + order.length) % order.length].el;
    } else { // the button lying most in the pressed direction from the ring centre
      const l = Math.hypot(dx, dy) || 1; let bc = -2;
      bs.forEach((el, i) => { const vx = ps[i].x - c.x, vy = ps[i].y - c.y, d = Math.hypot(vx, vy) || 1, cs = (vx * dx + vy * dy) / (d * l); if (cs > bc) { bc = cs; pick = el; } });
    }
    if (pick) setRingFocus(pick, true);
  }
  function syncRing() {
    const r = $('radial'), first = r.firstElementChild;
    if (first === st.ringFirst) return;
    const fresh = !st.ringFirst;
    st.ringFirst = first;
    if (!first) { st.ringKey = null; if (has('uuHide')) call(window.uuHide, 'build'); return; } // the hovered ally card goes with the ring
    let el = ringFocusEl();
    if (!el || fresh) el = ringBtns()[0] || null;
    if (el) { st.ringKey = null; setRingFocus(el, fresh); }
  }

  /* ----- spells, potions, the Time-Turner (X, LB / RB) and the hero's skills ----- */
  function spellBtns() {
    const out = Array.from($('hSpells').querySelectorAll('.sb'));
    const tt = $('hTurner'); if (tt && tt.style.display !== 'none' && !tt.disabled) out.push(tt);
    return out;
  }
  const spellKeyOf = el => (el.dataset.spell ? 's:' + el.dataset.spell : el.dataset.potion != null ? 'p:' + el.dataset.potion : el.id);
  function markSpell() {
    const bs = spellBtns(); let el = bs.find(b => spellKeyOf(b) === st.spellKey);
    if (!el) { el = bs[0] || null; st.spellKey = el ? spellKeyOf(el) : null; }
    for (const b of $('hud').querySelectorAll('.pad-sel')) if (b !== el && !b.closest('#hPanel')) b.classList.remove('pad-sel');
    if (el) el.classList.add('pad-sel');
    return el;
  }
  function cycleSpell(d) {
    const bs = spellBtns(); if (!bs.length) return;
    const i = bs.findIndex(b => spellKeyOf(b) === st.spellKey);
    st.spellKey = spellKeyOf(bs[(Math.max(0, i) + d + bs.length) % bs.length]);
    markSpell(); sfx('click');
  }
  const skillBtns = () => Array.from($('hPanel').querySelectorAll('[data-learn]'));
  function markSkill() {
    const bs = skillBtns(); let el = bs.find(b => b.dataset.learn === st.skillKey);
    if (!el) { el = bs[0] || null; st.skillKey = el ? el.dataset.learn : null; }
    for (const b of $('hPanel').querySelectorAll('.pad-sel')) if (b !== el) b.classList.remove('pad-sel');
    if (el) el.classList.add('pad-sel');
    return el;
  }
  function cycleSkill(d) {
    const bs = skillBtns(); if (!bs.length) return false;
    const i = bs.findIndex(b => b.dataset.learn === st.skillKey);
    st.skillKey = bs[(Math.max(0, i) + d + bs.length) % bs.length].dataset.learn;
    markSkill(); sfx('click');
    return true;
  }

  /* ----- per-frame battle state (no DOM queries unless something was re-rendered) ----- */
  function syncBattle() {
    const b = battleObj();
    if (!b) { st.battle = null; return; }
    if (st.battle !== b) { st.battle = b; initCursor(b); }
    const m = battleMode();
    if ((m === 'aim' || m === 'hero') && st.mode !== m) startAim(m);
    if (m !== 'aim' && m !== 'hero') st.aim = null;
    st.mode = m;
    if (!resolveCur()) { const p = st.cur || { x:W / 2, y:H / 2 }; st.cur = nearestTarget(p.x, p.y); }
    const p = st.aim || st.cur;
    if (p) {
      b.mouse = { x:p.x, y:p.y };
      b.hover = st.aim ? null : { cx:Math.floor(p.x / T), cy:Math.floor(p.y / T) };
      b.skullHot = !st.aim && st.cur && st.cur.kind === 'skull' ? st.cur.i : -1;
    }
    if (m === 'ring' || st.ringFirst) syncRing();
    const sp = $('hSpells').firstElementChild;
    if (sp !== st.spellFirst) { st.spellFirst = sp; markSpell(); }
    if (b.heroSel) { const hk = $('hPanel').firstElementChild; if (hk !== st.skillFirst) { st.skillFirst = hk; markSkill(); } }
    else st.skillFirst = null;
  }

  function battleA() {
    const b = battleObj(); if (!b) return;
    const m = battleMode();
    if (m === 'ring') { const el = ringFocusEl(); if (el) el.click(); return; }
    if (m === 'aim' && st.aim) { castSpell(b.casting, st.aim.x, st.aim.y); renderBar(); renderInfo(); return; }
    if (m === 'hero' && st.aim) {
      const x = st.aim.x, y = st.aim.y;
      b.heroSel = false;
      if (!(heroHit(x, y) || heroOrder(x, y))) floatText(x, y - 10, 'Oda nem mehet!', '#ffd8a0', 0.9, 13);
      renderInfo(); updateHud(); return;
    }
    const t = resolveCur(); if (!t) return;
    if (t.kind === 'skull') { closeRadial(); if (callWave()) sfx('skull'); }
    else if (t.kind === 'hero') selectHero(true);
    else if (t.kind === 'gm') gimmickTap(t.x, t.y);
    else if (t.kind === 'spot') {
      const [cx, cy] = t.id.split(',').map(Number), tw = b.towers.find(w => w.cx === cx && w.cy === cy);
      if (tw) { closeRadial(); b.selTower = b.selTower === tw ? null : tw; b.sel = null; if (b.selTower) sfx('select'); }
      else if (b.spotBlock && b.spotBlock.get(t.id)) gimmickTap(t.x, t.y); // a web / rubble on the spot
      else if (b.sel) { closeRadial(); placeTower(cx, cy); }
      else { closeRadial(); b.selTower = null; openRadial(cx, cy); }
    }
    renderBar(); renderInfo(); updateHud();
  }
  function battleButton(i) {
    const b = battleObj(); if (!b) return;
    switch (i) {
      case BTN.A: call(battleA); break;
      case BTN.B: call(cancelAll); break;
      case BTN.X: {
        if (b.heroSel) { const sk = markSkill(); if (sk) { sk.click(); break; } }
        const el = markSpell(); if (el) el.click();
        break;
      }
      case BTN.Y: if (heroUp()) call(selectHero); break;
      case BTN.LB: case BTN.RB: if (!(b.heroSel && cycleSkill(i === BTN.RB ? 1 : -1))) cycleSpell(i === BTN.RB ? 1 : -1); break;
      case BTN.RT: call(() => { closeRadial(); if (callWave()) sfx('skull'); renderInfo(); }); break;
      case BTN.LT: call(setSpeed); break;
      case BTN.START: call(togglePause); break;
      case BTN.VIEW: call(toggleTacPause); break;
      case BTN.RS: call(heroUlt); break;
      case BTN.LS: call(toggleHelp); break;
      default: return;
    }
    st.ctxT = 0; // a layer may have opened (pause menu, help)
  }

  // Drawn by render() in game coordinates (map space), after the tutorial marks
  function draw(g) {
    if (!st.padMode || st.ctx !== 'battle' || !st.battle || !battleObj()) return;
    const t = performance.now() / 1000, k = 0.5 + 0.5 * Math.sin(t * 6);
    g.save();
    g.shadowColor = '#ffd760'; g.shadowBlur = 10;
    if (st.aim) { // crosshair; the spell range itself is drawn by the game from B.mouse
      const { x, y } = st.aim;
      g.strokeStyle = '#fff2b8'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(x, y, 9 + k * 2, 0, Math.PI * 2); g.stroke();
      g.beginPath();
      for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(x + ux * 6, y + uy * 6); g.lineTo(x + ux * 18, y + uy * 18); }
      g.stroke();
    } else if (st.cur) {
      const { x, y } = st.cur, r = (st.cur.kind === 'hero' ? 22 : 25) + k * 3, a0 = t * 1.2;
      g.strokeStyle = `rgba(255,220,120,${0.65 + 0.35 * k})`; g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 4; g.strokeStyle = '#fff2b8';
      for (let i = 0; i < 4; i++) { const a = a0 + i * Math.PI / 2; g.beginPath(); g.arc(x, y, r + 5, a - 0.32, a + 0.32); g.stroke(); }
    }
    g.restore();
  }

  /* =====================================================================
   * Menus: spatial focus navigation
   * ===================================================================== */
  const FOC = 'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"]), [data-act], [data-pact], .opt';
  const SIG_ATTRS = ['id', 'data-act', 'data-arg', 'data-id', 'data-k', 'data-tab', 'data-pm', 'data-set', 'data-v', 'data-pact', 'data-t', 'data-d', 'data-w', 'data-vol', 'data-z'];
  function sigOf(el) { return el.tagName + '|' + SIG_ATTRS.map(a => el.getAttribute(a) || '').join('|') + '|' + (el.textContent || '').trim().slice(0, 40); }
  // true when the point is outside a clipping (scrolling) ancestor: such an element is scrolled away, not covered
  function clippedAt(el, x, y) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const r = p.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return true;
    }
    return false;
  }
  function covered(el, r) {
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false; // off-screen: cannot test, keep it
    const h = document.elementFromPoint(x, y);
    if (!h || el === h || el.contains(h) || h.contains(el)) return false;
    return !clippedAt(el, x, y);
  }
  function usable(el) {
    if (el.disabled || el.dataset.pact === 'noop' || el.getAttribute('aria-hidden') === 'true') return false;
    if (!el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.pointerEvents !== 'none';
  }
  function candidates(L) {
    let els = Array.from(L.querySelectorAll(FOC)).filter(usable);
    els = els.filter(el => !els.some(o => o !== el && el.contains(o))); // containers (e.g. a clickable backdrop) give way to their buttons
    const out = [];
    for (const el of els) { const r = el.getBoundingClientRect(); if (r.width > 1 && r.height > 1 && !covered(el, r)) out.push({ el, r }); }
    for (const root of L.querySelectorAll('.tr-root, .bs-root')) { // canvas stars / rooms
      const P = root._pad; if (!P || !root.getClientRects().length) continue;
      for (const n of P.nodes()) {
        const vis = n.x >= 0 && n.y >= 0 && n.x < innerWidth && n.y < innerHeight;
        if (vis) { const h = document.elementFromPoint(n.x, n.y); if (!h || h.tagName !== 'CANVAS' || !root.contains(h)) continue; }
        out.push({ v:{ root, id:n.id }, r:{ left:n.x - 14, top:n.y - 14, right:n.x + 14, bottom:n.y + 14, width:28, height:28 } });
      }
    }
    return out;
  }
  function vNode(v) { const P = v.root._pad; if (!P || !v.root.isConnected) return null; return P.nodes().find(n => n.id === v.id) || null; }
  function rectOf(f) {
    if (f.el) return f.el.getBoundingClientRect();
    const n = vNode(f.v); return n ? { left:n.x - 14, top:n.y - 14, right:n.x + 14, bottom:n.y + 14, width:28, height:28 } : null;
  }
  function alive(f, L) {
    if (!f) return false;
    if (f.v) {
      const n = f.v.root.isConnected && L.contains(f.v.root) ? vNode(f.v) : null; if (!n) return false;
      if (n.x < 0 || n.y < 0 || n.x >= innerWidth || n.y >= innerHeight) return true;
      const h = document.elementFromPoint(n.x, n.y); return !!h && h.tagName === 'CANVAS' && f.v.root.contains(h); // e.g. the base's room list covers it
    }
    return f.el.isConnected && L.contains(f.el) && usable(f.el);
  }
  function setFocus(f, scroll) {
    const old = st.focus;
    if (old && old.el && (!f || old.el !== f.el)) old.el.classList.remove('pad-focus');
    st.focus = f || null;
    if (!f) { hideRing(); return; }
    if (f.el) {
      hideRing();
      f.el.classList.add('pad-focus');
      try { f.el.focus({ preventScroll:true }); } catch (e) { /* not focusable */ }
      if (scroll) try { f.el.scrollIntoView({ block:'nearest', inline:'nearest' }); } catch (e) { /* old browser */ }
      st.focusSig = sigOf(f.el);
    } else {
      if (document.activeElement && document.activeElement !== document.body) try { document.activeElement.blur(); } catch (e) { /* ignore */ }
      st.focusSig = 'v|' + f.v.id;
      placeRing(f);
    }
    st.focusRect = rectOf(f);
  }
  function defaultFocus(L) {
    const cs = candidates(L); if (!cs.length) return null;
    const ae = document.activeElement, a = cs.find(c => c.el && c.el === ae);
    if (a) return a;
    const pri = L.id === 'pmenu' ? ['[data-pm="resume"]'] : ['.mm-cont', '.cp-start', '.lv-go', '.prog-btn.big', '.big', '.prog-btn']; // settings start at the top
    for (const sel of pri) {
      const c = cs.find(o => o.el && o.el.matches(sel)); if (c) return c;
    }
    const v = cs.find(c => c.v && c.v.root._pad.selected && c.v.root._pad.selected() === c.v.id); if (v) return v;
    // the first candidate in reading order, real elements before canvas nodes
    return cs.slice().sort((p, q) => (!!p.v - !!q.v) || (Math.round(p.r.top / 8) - Math.round(q.r.top / 8)) || (p.r.left - q.r.left))[0];
  }
  function reresolve(L) {
    const cs = candidates(L); if (!cs.length) return null;
    const same = cs.find(c => (c.el ? sigOf(c.el) : 'v|' + c.v.id) === st.focusSig);
    if (same) return same;
    const r = st.focusRect; if (!r) return defaultFocus(L);
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bd = Infinity;
    for (const c of cs) { const d = Math.hypot(c.r.left + c.r.width / 2 - cx, c.r.top + c.r.height / 2 - cy); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  // A new topmost layer (or screen): its focus comes back where it was when the player returns to it (e.g. the title
  // after the settings, the pause menu after a sub-page), else the layer's default
  const memo = new Map();
  function enterLayer(L, scroll) {
    if (st.layerKey && st.focus) { memo.set(st.layerKey, st.focusSig); if (memo.size > 24) memo.delete(memo.keys().next().value); }
    setFocus(null);
    st.layer = L; st.layerKey = layerKey(L);
    const sig = memo.get(st.layerKey);
    const f = sig ? candidates(L).find(c => (c.el ? sigOf(c.el) : 'v|' + c.v.id) === sig) : null;
    setFocus(f || defaultFocus(L), scroll);
  }
  function maintainMenu() {
    const L = topLayer();
    if (!L) { if (st.layer) { setFocus(null); st.layer = null; st.layerKey = null; } return; }
    const key = layerKey(L);
    if (L !== st.layer || key !== st.layerKey) { enterLayer(L, false); return; }
    if (!alive(st.focus, L)) setFocus(st.focus ? reresolve(L) : defaultFocus(L), false);
  }
  function pickDir(cs, cur, dx, dy) {
    const ccx = cur.left + cur.width / 2, ccy = cur.top + cur.height / 2;
    let best = null, bs = Infinity;
    for (const c of cs) {
      const r = c.r, qx = r.left + r.width / 2, qy = r.top + r.height / 2;
      // W3C spatial-navigation style: the distance between the nearest edges, the sideways offset counted twice,
      // a bonus for overlapping in the other axis; the centre offset only breaks ties
      let gap, ortho, ov, perp;
      if (dx) {
        if (dx > 0 ? qx < cur.right - 6 : qx > cur.left + 6) continue; // the centre must lie beyond the current edge
        gap = Math.max(0, dx > 0 ? r.left - cur.right : cur.left - r.right);
        ortho = Math.max(0, r.top - cur.bottom, cur.top - r.bottom); ov = Math.max(0, Math.min(r.bottom, cur.bottom) - Math.max(r.top, cur.top)); perp = Math.abs(qy - ccy);
      } else {
        if (dy > 0 ? qy < cur.bottom - 6 : qy > cur.top + 6) continue;
        gap = Math.max(0, dy > 0 ? r.top - cur.bottom : cur.top - r.bottom);
        ortho = Math.max(0, r.left - cur.right, cur.left - r.right); ov = Math.max(0, Math.min(r.right, cur.right) - Math.max(r.left, cur.left)); perp = Math.abs(qx - ccx);
      }
      const s = Math.hypot(gap, ortho) + ortho * 2 - Math.sqrt(ov) + perp * 0.02;
      if (s < bs) { bs = s; best = c; }
    }
    return best;
  }
  function scrollerOf(el, L) {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight + 4) { const o = getComputedStyle(p).overflowY; if (o === 'auto' || o === 'scroll') return p; }
      if (p === L) break;
    }
    return null;
  }
  // the focus' own scrolling ancestor, else the largest scrolling box of the layer (a list without buttons)
  function findScroller(L, el) {
    const own = el && scrollerOf(el, L); if (own) return own;
    if (st.scrollFor === st.layerKey && st.scroller && st.scroller.isConnected && st.scroller.scrollHeight > st.scroller.clientHeight + 4) return st.scroller;
    let best = null, bh = 0;
    for (const e of L.querySelectorAll('*')) {
      if (e.scrollHeight <= e.clientHeight + 4 || e.clientHeight <= bh) continue;
      const o = getComputedStyle(e).overflowY; if (o === 'auto' || o === 'scroll') { best = e; bh = e.clientHeight; }
    }
    if (!best && L.scrollHeight > L.clientHeight + 4) best = L;
    st.scrollFor = st.layerKey; st.scroller = best;
    return best;
  }
  function menuNav(dx, dy) {
    const L = topLayer(); if (!L) return;
    if (L !== st.layer || layerKey(L) !== st.layerKey) { enterLayer(L, true); return; }
    let f = alive(st.focus, L) ? st.focus : null;
    if (!f) { setFocus(st.focus ? reresolve(L) : defaultFocus(L), true); return; } // the first press only shows the focus
    if (f.el && f.el.matches('input[type="range"]') && dx) { stepRange(f.el, dx); return; }
    const cur = rectOf(f); if (!cur) return;
    const best = pickDir(candidates(L).filter(c => (c.el ? c.el !== f.el : !(f.v && c.v.id === f.v.id && c.v.root === f.v.root))), cur, dx, dy);
    if (best) { setFocus(best, true); sfx('click'); return; }
    if (dy) { const sc = findScroller(L, f.el); if (sc) sc.scrollBy({ top:dy * 90 }); } // nothing further: scroll the list
  }
  function stepRange(el, d) {
    const min = +el.min || 0, max = el.max === '' ? 100 : +el.max, stp = Math.max(+el.step || 1, (max - min) / 20);
    const v = Math.max(min, Math.min(max, +el.value + Math.sign(d) * stp));
    if (v === +el.value) return;
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles:true })); el.dispatchEvent(new Event('change', { bubbles:true }));
  }
  function key(k) {
    const t = document.body;
    t.dispatchEvent(new KeyboardEvent('keydown', { key:k, code:k, bubbles:true, cancelable:true }));
    t.dispatchEvent(new KeyboardEvent('keyup', { key:k, code:k, bubbles:true, cancelable:true }));
  }
  const BACK_SEL = '.prog-x, .uu-x, .bs-x, .tr-x, .cp-sheetx, [data-close], [data-pm="close"], [data-pm="main"], [data-pm="resume"], [data-pact="subclose"]:not(.prog-sub), [data-pact="sumback"], '
    + '[data-act="back"], .cp-back, .bs-back, .tr-back, #bestBack, [data-act="title"], [data-act="treeback"]';
  function layerSig() { const L = topLayer(); return L ? (L.id || L.className) + '#' + L.innerHTML.length + '#' + (layerKey(L) && layerKey(L).className) : ''; }
  function menuBack(L) {
    const before = layerSig();
    key('Escape');
    if (layerSig() !== before) return;
    const b = Array.from(L.querySelectorAll(BACK_SEL)).find(usable);
    if (b) b.click();
  }
  function menuTabs(L, d) {
    if (L.querySelector('.cp-root')) { key(d > 0 ? 'PageDown' : 'PageUp'); return; } // the world map's chapter tabs
    const tabs = Array.from(L.querySelectorAll('[role="tab"], .prog-tab')).filter(usable);
    if (tabs.length < 2) return;
    const i = tabs.findIndex(t => t.classList.contains('on') || t.getAttribute('aria-selected') === 'true');
    const n = Math.max(0, Math.min(tabs.length - 1, (i < 0 ? 0 : i) + d));
    if (n !== i) tabs[n].click();
  }
  function activate(f) {
    if (!f) return;
    if (f.v) { const P = f.v.root._pad; if (P) P.activate(f.v.id); return; }
    if (f.el.matches('input[type="range"]')) return;
    f.el.click();
  }
  function menuButton(i) {
    const L = topLayer(); if (!L) return;
    if (L !== st.layer || layerKey(L) !== st.layerKey) { enterLayer(L, true); if (i === BTN.A) return; }
    const canvasRoot = L.querySelector('.tr-root, .bs-root');
    switch (i) {
      case BTN.A: {
        let f = alive(st.focus, L) ? st.focus : null;
        if (!f) { setFocus(defaultFocus(L), true); break; }
        activate(f);
        break;
      }
      case BTN.B: menuBack(L); break;
      case BTN.LB: case BTN.RB: menuTabs(L, i === BTN.RB ? 1 : -1); break;
      case BTN.LT: case BTN.RT: if (canvasRoot) key(i === BTN.RT ? '+' : '-'); break;
      case BTN.X: if (canvasRoot) key('n'); break; // base / tree: the next room / star that can be bought
      case BTN.Y: if (canvasRoot && canvasRoot.classList.contains('bs-root')) key('l'); break; // base: the room list
      case BTN.START: if (pmOpen()) call(closePause); break;
      default: return;
    }
    st.ctxT = 0; st.maintT = 0; // the screen may have changed: check the layer and the focus on the next frame
  }
  function rightStick(rx, ry, rm, dt, now) {
    if (st.ctx !== 'menu' || rm <= DEAD) { st.rrep = null; return; }
    const L = topLayer(); if (!L) return;
    if (L.querySelector('.tr-root, .bs-root')) { // pan the canvas with the arrow keys of the screen
      const [qx, qy] = quant4(rx, ry), k = qx > 0 ? 'ArrowRight' : qx < 0 ? 'ArrowLeft' : qy > 0 ? 'ArrowDown' : 'ArrowUp';
      if (!st.rrep || st.rrep.k !== k || now >= st.rrep.t) { st.rrep = { k, t:now + (st.rrep && st.rrep.k === k ? 120 : 250) }; key(k); }
      return;
    }
    const sc = findScroller(L, st.focus && st.focus.el);
    if (sc) sc.scrollBy(rx * 900 * dt, ry * 900 * dt);
  }

  /* ----- the focus ring of a canvas node ----- */
  function placeRing(f) {
    const n = f && f.v ? vNode(f.v) : null;
    let el = $('padRing');
    if (!n) { if (el) el.classList.remove('show'); return; }
    if (!el) { el = document.createElement('div'); el.id = 'padRing'; document.body.appendChild(el); }
    el.style.left = Math.round(n.x) + 'px'; el.style.top = Math.round(n.y) + 'px';
    el.classList.add('show');
  }
  function hideRing() { const el = $('padRing'); if (el) el.classList.remove('show'); }

  /* ---------- the hint line in controller mode ---------- */
  const origHint = has('renderHint') ? window.renderHint : null;
  if (origHint) {
    window.renderHint = function () {
      const b = battleObj();
      if (!st.padMode || !b) return origHint.apply(this, arguments);
      const el = $('hHint'); let h = '';
      try {
        if (b.casting) { const sp = SPELLS[b.casting]; h = `${ICO(b.casting, 'hi')} <b>${sp.name}</b>: célozz a bal karral, <b>A</b>: varázslás — <b>B</b>: mégse`; }
        else if (b.heroSel) h = `${ICO('hero', 'hi')} <b>Roxfort védelmezője</b>: célozz a bal karral, <b>A</b>: odasétál${skillBtns().length ? ' · <b>LB / RB</b>, <b>X</b>: képességpont' : ''} — <b>B</b>: mégse`;
        else if (b.radial || b.selTower) h = 'Válassz a körből (kar / D-pad), <b>A</b>: kiválasztás — <b>B</b>: bezárás';
        else return origHint.apply(this, arguments);
      } catch (e) { return origHint.apply(this, arguments); }
      setHtml(el, h); el.classList.toggle('show', !!h);
    };
  }

  /* ---------- public API ---------- */
  function poll(now) {
    const gp = activePad(); if (!gp) return false;
    step(gp, now == null ? performance.now() : now);
    return true;
  }
  function state() {
    const f = st.focus;
    return {
      padMode:st.padMode, ctx:st.ctx, battleMode:st.ctx === 'battle' ? battleMode() : '',
      focus:f ? (f.v ? 'node:' + f.v.id : sigOf(f.el)) : null,
      layer:st.layer ? (st.layer.id || st.layer.className) : null,
      cursor:st.cur ? { kind:st.cur.kind, id:st.cur.id, x:Math.round(st.cur.x), y:Math.round(st.cur.y) } : null,
      aim:st.aim ? { x:Math.round(st.aim.x), y:Math.round(st.aim.y) } : null,
      ring:st.ringKey, spell:st.spellKey, skill:st.skillKey, polling:!!st.raf,
    };
  }
  return {
    BTN, draw, poll, state, setPadMode,
    // test hook: the focus candidates of the topmost layer
    debugCandidates:() => { const L = topLayer(); return L ? candidates(L).map(c => ({ id:c.v ? 'node:' + c.v.id : sigOf(c.el).slice(0, 50), x:Math.round(c.r.left + c.r.width / 2), y:Math.round(c.r.top + c.r.height / 2) })) : []; },
    manual(on) { st.manual = !!on; if (on) stop(); else start(); },
    get active() { return st.padMode; },
  };
})();
