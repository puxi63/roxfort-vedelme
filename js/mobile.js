'use strict';
/*
 * Phone / tablet layer. Active only on touch-first devices (no hover, coarse pointer); a PC — even a laptop with
 * a touch screen, whose primary pointer is the mouse — stays untouched. ?mobile=1 / ?mobile=0 force it for testing.
 * Loaded before the other scripts (it only sets MOBILE and the html class there); the input helpers attach
 * after DOMContentLoaded, when the battle globals of index.html (B, cv, canvasPt, ...) exist.
 *
 * What it adds on a phone:
 *  - a "turn the phone" screen in portrait, fullscreen + landscape lock on the first tap;
 *  - forgiving taps on the battlefield (a tap near a build spot, tower, the hero or a wave skull hits it);
 *  - two-tap ring buttons: the first tap shows the parchment description, the second one acts;
 *  - long press on anything with a title shows that text (there is no hover on a phone);
 *  - a floating cancel button instead of right click / Esc;
 *  - no context menu on long press (it would cancel the selection).
 */
const MOBILE = (() => {
  const q = location.search.match(/[?&]mobile=([01])\b/);
  if (q) return q[1] === '1';
  try { return matchMedia('(hover: none) and (pointer: coarse)').matches; } catch (e) { return false; }
})();
if (MOBILE) document.documentElement.classList.add('mobile');

(() => {
  if (!MOBILE) return;
  const $ = id => document.getElementById(id);

  function init() {
    /* ----- portrait warning ----- */
    const rot = document.createElement('div');
    rot.id = 'rotateMsg';
    rot.innerHTML = '<div class="rm-phone"><div class="rm-screen"></div></div><div class="rm-t">Fordítsd el a telefont</div><div class="rm-s">A játék fekvő helyzetben játszható.</div>';
    document.body.appendChild(rot);

    /* ----- fullscreen + landscape lock on the first tap (not needed in the installed web app) ----- */
    const standalone = (() => { try { return matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true; } catch (e) { return false; } })();
    let fsTried = false;
    function goFullscreen() {
      if (fsTried || standalone || document.fullscreenElement) return;
      fsTried = true;
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req) return;
      try {
        const p = req.call(el, { navigationUI:'hide' });
        const lock = () => { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* ignore */ } };
        if (p && p.then) p.then(lock).catch(() => {}); else lock();
      } catch (e) { /* ignore */ }
    }
    window.addEventListener('pointerup', goFullscreen, { passive:true });

    /* ----- no context menu on long press ----- */
    window.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopImmediatePropagation(); }, true);

    const cv = document.querySelector('#stage canvas');
    const radial = $('radial');

    /* ----- forgiving taps on the battlefield ----- */
    if (cv) cv.addEventListener('click', ev => {
      if (ev.__snapped || typeof B === 'undefined' || !B || B.over || B.casting || B.heroSel) return;
      const m = canvasPt(ev);
      if (skullAt(m.x, m.y) >= 0 || heroHit(m.x, m.y)) return;
      const cx = Math.floor(m.x / T), cy = Math.floor(m.y / T);
      if (B.towers.some(t => t.cx === cx && t.cy === cy) || (B.spots && B.spots.has(cx + ',' + cy))) return;
      let best = null, bd = 1e9;
      // w < 1 gives the small targets (wave skull, hero) priority over a build spot or tower at the same distance
      const consider = (x, y, lim, w = 1) => { const d = Math.hypot(x - m.x, y - m.y); if (d < lim && d * w < bd) { bd = d * w; best = { x, y }; } };
      try { for (const s of skullList()) consider(s.x, s.y, 46, 0.5); } catch (e) { /* no skulls */ }
      if (heroAlive()) consider(B.champ.x, B.champ.y - 16, 42, 0.5);
      for (const t of B.towers) consider(t.cx * T + T / 2, t.cy * T + T / 2, T * 1.3);
      if (B.spots) for (const key of B.spots) {
        const [sx, sy] = key.split(',').map(Number);
        if (!B.towers.some(t => t.cx === sx && t.cy === sy)) consider(sx * T + T / 2, sy * T + T / 2, T * 1.3);
      }
      if (!best) return;
      ev.stopImmediatePropagation(); ev.preventDefault();
      const r = cv.getBoundingClientRect();
      const e2 = new MouseEvent('click', { bubbles:true, cancelable:true, clientX:r.left + best.x * r.width / W, clientY:r.top + best.y * r.height / H });
      e2.__snapped = true;
      cv.dispatchEvent(e2);
    }, true);

    /* ----- two-tap ring buttons ----- */
    let armed = null; // { key, at }
    const keyOf = b => (b.dataset.k ? 'k:' + b.dataset.k : 'a:' + (b.dataset.a || '')) + '@' + (B && B.selTower ? B.towers.indexOf(B.selTower) : B && B.radial ? B.radial.cx + ',' + B.radial.cy : '');
    if (radial) radial.addEventListener('click', ev => {
      const b = ev.target.closest('.rbtn'); if (!b || !B) return;
      const k = keyOf(b), now = performance.now();
      if (armed && armed.key === k && now - armed.at < 8000) { armed = null; return; } // second tap: let it act
      ev.stopImmediatePropagation();
      armed = { key:k, at:now };
      b.dispatchEvent(new MouseEvent('mouseover', { bubbles:true }));
      try { AUDIO.sfx('click'); } catch (e) { /* ignore */ }
      markArmed();
    }, true);
    function markArmed() {
      if (!radial) return;
      for (const b of radial.querySelectorAll('.rbtn')) b.classList.toggle('armed', !!armed && keyOf(b) === armed.key);
    }

    /* ----- long press: show the title text ----- */
    const toast = document.createElement('div');
    toast.id = 'mTip';
    document.body.appendChild(toast);
    let lpTimer = 0, lpFired = false, lpStart = null, toastTimer = 0;
    function showToast(text, x, y) {
      toast.textContent = text;
      toast.classList.add('show');
      const w = toast.offsetWidth, h = toast.offsetHeight;
      toast.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
      toast.style.top = Math.max(8, y - h - 24) + 'px';
      clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
    }
    window.addEventListener('pointerdown', ev => {
      lpFired = false; clearTimeout(lpTimer);
      const el = ev.target.closest && ev.target.closest('[title]');
      if (!el || !el.getAttribute('title')) return;
      lpStart = { x:ev.clientX, y:ev.clientY };
      lpTimer = setTimeout(() => { lpFired = true; showToast(el.getAttribute('title'), lpStart.x, lpStart.y); }, 450);
    }, { passive:true, capture:true });
    window.addEventListener('pointermove', ev => {
      if (lpStart && Math.hypot(ev.clientX - lpStart.x, ev.clientY - lpStart.y) > 12) clearTimeout(lpTimer);
    }, { passive:true, capture:true });
    window.addEventListener('pointerup', () => { clearTimeout(lpTimer); lpStart = null; }, { passive:true, capture:true });
    window.addEventListener('pointercancel', () => { clearTimeout(lpTimer); lpStart = null; }, { passive:true, capture:true });
    // the click that follows a long press must not act
    window.addEventListener('click', ev => { if (lpFired) { lpFired = false; ev.stopImmediatePropagation(); ev.preventDefault(); } }, true);

    /* ----- cancel button ----- */
    const cancel = document.createElement('button');
    cancel.id = 'mCancel';
    cancel.setAttribute('aria-label', 'Mégse');
    cancel.innerHTML = (typeof ICON !== 'undefined' ? ICON.html('close', 26) : '') + '<span>Mégse</span>';
    cancel.addEventListener('click', ev => { ev.stopPropagation(); armed = null; try { cancelAll(); } catch (e) { /* ignore */ } });
    document.body.appendChild(cancel);

    const ovEl = $('overlay');
    setInterval(() => {
      const busy = typeof B !== 'undefined' && B && !B.over && ovEl && ovEl.classList.contains('hidden') &&
        !!(B.sel || B.casting || B.heroSel || B.selTower || B.radial);
      cancel.classList.toggle('show', busy);
      if (!(B && (B.radial || B.selTower))) armed = null;
      markArmed();
    }, 150);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
