'use strict';
/*
 * Turns the plain choice cards (.opt) of the overlay screens into styled collectible cards:
 * a type ribbon, a type colour class, a separate price tag and a staggered deal-in index.
 * Pure decoration: it only re-arranges the markup index.html already produced.
 * Uses ICON (js/icons.js) for the galleon mark and, as a safety net, to replace any leftover emoji in the overlay.
 */
(() => {
  const TYPES = [
    // [prefix in the card title, class, ribbon text]
    ['Új szövetséges:', 'k-ally', 'Új szövetséges'],
    ['Varázslat-gyakorlás:', 'k-spell', 'Varázslat'],
    ['Gyakorlás:', 'k-skill', 'Gyakorlás'],
  ];
  // The galleon emoji of the old markup (U+1FA99), written as an escape so no emoji sits in the source.
  const COIN = '\u{1FA99}';
  function enhance(opt, index) {
    if (opt.dataset.enh) return;
    opt.dataset.enh = '1';
    opt.style.setProperty('--i', index);
    const nm = opt.querySelector('.nm'), ic = opt.querySelector('.ic');
    if (!nm) return;
    let title = nm.textContent.trim(), cls = '', badge = '';
    // Shop prices are appended as " — 110 <galleon>" (an emoji in old markup, a drawn <img> in new markup, which
    // textContent drops): move them into a tag
    const coinImg = !!nm.querySelector('img.icx');
    const pm = title.match(new RegExp('\\s+—\\s+(\\d+)\\s*' + (coinImg ? '(?:' + COIN + '\\s*)?' : COIN + '\\s*') + '$', 'u'));
    let price = null;
    if (pm) { price = pm[1]; title = title.slice(0, pm.index).trim(); }
    for (const [pre, c, b] of TYPES) if (title.startsWith(pre)) { cls = c; badge = b; title = title.slice(pre.length).trim(); break; }
    const act = opt.dataset.act || '';
    if (!cls) {
      if (/galleon/i.test(title)) { cls = 'k-gold'; badge = 'Galleon'; }
      else if (/pajzs/i.test(title) && /^\+/.test(title)) { cls = 'k-heal'; badge = 'Gyógyulás'; }
      else if (act === 'node') {
        const boss = /Lestrange|Voldemort|Greyback/.test(title);
        cls = boss ? 'k-boss' : 'k-node'; badge = boss ? 'Főellenség' : 'Helyszín';
      } else if (act === 'draftpick') { cls = 'k-ally'; badge = 'Csatlakozik'; }
      else if (act === 'potionpick') { cls = 'k-heal'; badge = 'Bájital'; }
      else if (act === 'relicpick' || act === 'buy' || act === 'reward') { cls = 'k-relic'; badge = 'Ereklye'; }
      else { cls = 'k-node'; badge = ''; }
    }
    opt.classList.add(cls);
    nm.textContent = title;
    if (badge) {
      const r = document.createElement('div'); r.className = 'opt-badge'; r.textContent = badge;
      opt.insertBefore(r, opt.firstChild);
    }
    if (price) {
      const p = document.createElement('div'); p.className = 'opt-price';
      p.innerHTML = price + ' ' + (typeof ICON !== 'undefined' ? ICON.html('galleon', 15) : 'galleon');
      opt.appendChild(p);
    }
    if (ic && !ic.querySelector('img')) ic.classList.add('emoji');
  }
  function scan(root) {
    // Safety net only: leftover emoji text in the overlay becomes a drawn icon (the main paths use ICON directly).
    if (typeof ICON !== 'undefined' && ICON.scrubDom) { try { ICON.scrubDom(root); } catch (e) { /* ignore */ } }
    root.querySelectorAll('.opts').forEach(box => box.querySelectorAll('.opt').forEach((o, i) => enhance(o, i)));
  }
  function start() {
    const ov = document.getElementById('overlay');
    if (!ov) return;
    scan(ov);
    new MutationObserver(() => scan(ov)).observe(ov, { childList:true, subtree:true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
