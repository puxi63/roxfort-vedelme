'use strict';
/*
 * Save export / import for "Roxfort védelmében".
 * Self-contained: injects a "Mentés" button (with a drawn chest icon) into the title screen (watches #overlay like
 * js/cards.js does) and opens its own modal. Export downloads every v2.0 key ('roxfort-v2-': campaign, meta,
 * base, run, prog, settings, gfx, tut) plus the audio settings ('roxfort-vedelem-audio', owned by js/audio.js)
 * as one JSON file; import validates such a file, asks for confirmation, replaces the game keys and reloads.
 * The old v1 keys ('roxfort-vedelem-*' except audio) are neither exported nor touched (v2.0 started fresh).
 * It never touches keys of other games on the same origin, nor the test keys of the tools pages.
 */
(() => {
  const PREFIX = 'roxfort-v2-';
  const AUDIO_KEY = 'roxfort-vedelem-audio';
  const KEY_RE = /^roxfort-v2-[A-Za-z0-9_.-]{1,64}$/;
  const PLAIN_KEYS = [PREFIX + 'tut'];
  const PROG_KEY = PREFIX + 'prog';
  // test keys of the tools pages never travel with a save
  const SKIP_KEYS = [PREFIX + 'campaign-test', PREFIX + 'prog-test', 'roxfort-vedelem-prog-test'];
  const isGameKey = k => !!k && !SKIP_KEYS.includes(k) && (k === AUDIO_KEY || (k.startsWith(PREFIX) && KEY_RE.test(k)));
  const FORMAT = 2;
  const MAX_FILE = 5 * 1024 * 1024;

  const CSS = `
  .sio-back { position:fixed; inset:0; background:rgba(8,6,4,.78); display:flex; align-items:center; justify-content:center; z-index:1000; font-family:Georgia,'Times New Roman',serif; }
  .sio-box { background:#231c14; color:#efe4cf; border:1px solid #7a5d34; border-radius:10px; box-shadow:0 10px 40px #000c; padding:18px 22px; width:min(440px, calc(100vw - 32px)); max-height:calc(100vh - 32px); overflow:auto; }
  .sio-box h2 { margin:0 0 6px; color:#e8c46a; font-size:22px; font-weight:normal; }
  .sio-box p { margin:6px 0; font-size:14px; line-height:1.4; color:#d8cbb2; }
  .sio-box .sio-row { display:flex; flex-wrap:wrap; gap:8px; margin:12px 0 4px; }
  .sio-box button { font-family:inherit; font-size:15px; background:#3a2c1b; color:#efe4cf; border:1px solid #7a5d34; border-radius:6px; padding:8px 14px; cursor:pointer; }
  .sio-box button:hover { background:#4d3a22; border-color:#e8c46a; }
  .sio-box button.sio-danger { border-color:#a44; }
  .sio-box button.sio-danger:hover { background:#5a2418; border-color:#e66; }
  .sio-box .sio-msg { min-height:20px; font-size:14px; margin-top:8px; }
  .sio-box .sio-msg.err { color:#f08a7a; }
  .sio-box .sio-msg.ok { color:#9fd68a; }
  .sio-box ul { margin:6px 0; padding-left:20px; font-size:13px; color:#d8cbb2; }
  .sio-box .sio-close { float:right; padding:3px 6px; line-height:0; }
  .sio-ic { width:1.1em; height:1.1em; vertical-align:-0.18em; margin-right:.4em; }
  .sio-close .sio-ic { margin:0; width:14px; height:14px; vertical-align:middle; }
  `;

  function injectCss() {
    if (document.getElementById('sio-css')) return;
    const st = document.createElement('style');
    st.id = 'sio-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /** Returns { key: rawString } of every game key in localStorage. */
  function collect() {
    const out = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (isGameKey(k)) out[k] = localStorage.getItem(k);
      }
    } catch (e) { /* storage unavailable */ }
    return out;
  }

  /** Human-readable label of a key for the summary lists. */
  function label(k) {
    if (k === PREFIX + 'campaign') return 'a Hadjárat (pályák, csillagok, a hős)';
    if (k === PREFIX + 'run') return 'folyamatban lévő expedíció';
    if (k === PREFIX + 'meta') return 'csillagok és A Roxfort csillagai';
    if (k === PREFIX + 'base') return 'a bázis';
    if (k === PREFIX + 'settings') return 'beállítások';
    if (k === AUDIO_KEY) return 'hangbeállítások';
    if (k === PROG_KEY) return 'Csokibéka-album, teljesítmények és levelek';
    return k.startsWith(PREFIX) ? k.slice(PREFIX.length) : k;
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function exportSave() {
    const keys = collect();
    if (!Object.keys(keys).length) return { ok:false, msg:'Még nincs mit menteni: ebben a böngészőben nincs játékállás.' };
    const now = new Date();
    const data = { game:'roxfort-vedelem', format:FORMAT, exported:now.toISOString(), keys };
    const blob = new Blob([JSON.stringify(data, null, 1)], { type:'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roxfort-vedelem-mentes-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok:true, msg:`Letöltve: ${a.download}` };
  }

  /**
   * Validates the text of a save file. Accepts the exported wrapper ({ game, format, keys })
   * or a plain { key: value } map. Values may be strings (raw localStorage text) or already
   * parsed JSON (re-stringified). Returns { ok, keys?, msg? }.
   */
  function parseSave(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { ok:false, msg:'A fájl nem érvényes JSON.' }; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok:false, msg:'A fájl nem Roxfort-mentés.' };
    if (data.game !== undefined && data.game !== 'roxfort-vedelem') return { ok:false, msg:'Ez egy másik játék mentése.' };
    if (data.format !== undefined && data.format > FORMAT) return { ok:false, msg:'Ezt a mentést a játék egy újabb változata készítette.' };
    if (data.format !== undefined && data.format < 2) return { ok:false, msg:'Ez a 2.0 előtti változat mentése; az új változat tiszta lappal indul, ezt nem tudja betölteni.' };
    const src = data.keys && typeof data.keys === 'object' && !Array.isArray(data.keys) ? data.keys : data;
    const keys = {};
    for (const [k, v] of Object.entries(src)) {
      if (src === data && (k === 'game' || k === 'format' || k === 'exported')) continue;
      if (SKIP_KEYS.includes(k)) continue;
      if (k.startsWith('roxfort-vedelem-') && k !== AUDIO_KEY) continue; // an old v1 key: ignored
      if (!isGameKey(k)) return { ok:false, msg:`Ismeretlen kulcs a fájlban: ${String(k).slice(0, 60)}` };
      const raw = typeof v === 'string' ? v : JSON.stringify(v);
      if (raw === undefined) return { ok:false, msg:`Hibás érték: ${k}` };
      // every key holds JSON except the tutorial flag, which is plain text ('done', 'old', ...)
      if (!PLAIN_KEYS.includes(k)) { try { JSON.parse(raw); } catch (e) { return { ok:false, msg:`Sérült érték a fájlban: ${k}` }; } }
      keys[k] = raw;
    }
    if (!Object.keys(keys).length) return { ok:false, msg:'A fájlban nincs játékállás.' };
    return { ok:true, keys, exported:typeof data.exported === 'string' ? data.exported : null };
  }

  /** Replaces every game key with the imported ones. Rolls back if storage fails midway. */
  function applySave(keys) {
    const before = collect();
    try {
      for (const k of Object.keys(before)) localStorage.removeItem(k);
      for (const [k, v] of Object.entries(keys)) localStorage.setItem(k, v);
      return true;
    } catch (e) {
      try {
        for (const k of Object.keys(collect())) localStorage.removeItem(k);
        for (const [k, v] of Object.entries(before)) localStorage.setItem(k, v);
      } catch (e2) { /* nothing more to do */ }
      return false;
    }
  }

  /* Small procedural icons (canvas -> dataURL), no emoji in the UI. */
  const iconCache = {};
  function iconUrl(kind) {
    if (iconCache[kind]) return iconCache[kind];
    const S = 32, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.lineCap = 'round'; g.lineJoin = 'round';
    const gold = '#e8c46a', dark = '#3a2c1b';
    if (kind === 'chest') {
      // small treasure chest: lid, body, gold bands and lock
      g.fillStyle = '#7a4a24'; g.strokeStyle = gold; g.lineWidth = 2;
      g.beginPath(); g.moveTo(5, 14); g.quadraticCurveTo(16, 3, 27, 14); g.closePath(); g.fill(); g.stroke();
      g.fillRect(5, 14, 22, 13); g.strokeRect(5, 14, 22, 13);
      g.fillStyle = gold; g.fillRect(12, 12, 8, 7);
      g.fillStyle = dark; g.fillRect(15, 15, 2, 3);
    } else if (kind === 'down' || kind === 'up') {
      // arrow over a tray
      g.strokeStyle = gold; g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(6, 22); g.lineTo(6, 27); g.lineTo(26, 27); g.lineTo(26, 22); g.stroke();
      g.beginPath();
      if (kind === 'down') { g.moveTo(16, 4); g.lineTo(16, 20); g.moveTo(9, 13); g.lineTo(16, 20); g.lineTo(23, 13); }
      else { g.moveTo(16, 20); g.lineTo(16, 4); g.moveTo(9, 11); g.lineTo(16, 4); g.lineTo(23, 11); }
      g.stroke();
    } else if (kind === 'close') {
      g.strokeStyle = '#efe4cf'; g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(8, 8); g.lineTo(24, 24); g.moveTo(24, 8); g.lineTo(8, 24); g.stroke();
    }
    iconCache[kind] = c.toDataURL();
    return iconCache[kind];
  }

  /** Puts a drawn icon in front of the element's text. */
  function withIcon(node, kind) {
    const img = document.createElement('img');
    img.className = 'sio-ic';
    img.alt = '';
    img.src = iconUrl(kind);
    node.insertBefore(img, node.firstChild);
    return node;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  let modal = null;

  function closeModal() {
    if (modal) { modal.remove(); modal = null; document.removeEventListener('keydown', onKey, true); }
  }

  function onKey(ev) {
    if (ev.key === 'Escape') { ev.stopPropagation(); closeModal(); }
  }

  function openModal() {
    closeModal();
    injectCss();
    const back = el('div', 'sio-back');
    const box = el('div', 'sio-box');
    back.appendChild(box);
    back.addEventListener('click', ev => { if (ev.target === back) closeModal(); });
    // Keep game handlers (overlay delegation, hotkeys) away from the modal
    box.addEventListener('click', ev => ev.stopPropagation());
    modal = back;
    document.addEventListener('keydown', onKey, true);
    showMain(box);
    document.body.appendChild(back);
  }

  function showMain(box) {
    box.textContent = '';
    const x = withIcon(el('button', 'sio-close'), 'close');
    x.title = 'Bezárás';
    x.addEventListener('click', closeModal);
    box.appendChild(x);
    box.appendChild(withIcon(el('h2', '', 'Mentés'), 'chest'));
    box.appendChild(el('p', '', 'A játékállás ebben a böngészőben tárolódik. Letöltheted egy fájlba, és egy másik gépen, böngészőben vagy telepített appban betöltheted.'));
    const have = collect();
    const names = Object.keys(have);
    if (names.length) {
      box.appendChild(el('p', '', 'Jelenleg mentett adatok:'));
      const ul = el('ul');
      for (const k of names) ul.appendChild(el('li', '', label(k)));
      box.appendChild(ul);
    }
    const row = el('div', 'sio-row');
    const bDown = withIcon(el('button', '', 'Mentés letöltése'), 'down');
    const bUp = withIcon(el('button', '', 'Mentés betöltése'), 'up');
    row.append(bDown, bUp);
    box.appendChild(row);
    const msg = el('div', 'sio-msg');
    box.appendChild(msg);
    const input = el('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';
    box.appendChild(input);

    bDown.addEventListener('click', () => {
      const r = exportSave();
      msg.className = 'sio-msg ' + (r.ok ? 'ok' : 'err');
      msg.textContent = r.msg;
    });
    bUp.addEventListener('click', () => { input.value = ''; input.click(); });
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      if (!f) return;
      if (f.size > MAX_FILE) { msg.className = 'sio-msg err'; msg.textContent = 'A fájl túl nagy, ez nem Roxfort-mentés.'; return; }
      const rd = new FileReader();
      rd.onerror = () => { msg.className = 'sio-msg err'; msg.textContent = 'A fájlt nem sikerült beolvasni.'; };
      rd.onload = () => {
        const r = parseSave(String(rd.result));
        if (!r.ok) { msg.className = 'sio-msg err'; msg.textContent = r.msg; return; }
        showConfirm(box, r, f.name);
      };
      rd.readAsText(f);
    });
  }

  function showConfirm(box, parsed, fileName) {
    box.textContent = '';
    box.appendChild(el('h2', '', 'Biztosan betöltöd?'));
    let when = '';
    if (parsed.exported) {
      const d = new Date(parsed.exported);
      if (!isNaN(d)) when = ` (készült: ${d.toLocaleString('hu-HU')})`;
    }
    box.appendChild(el('p', '', `Fájl: ${fileName}${when}`));
    box.appendChild(el('p', '', 'A fájl tartalma:'));
    const ul = el('ul');
    for (const k of Object.keys(parsed.keys)) ul.appendChild(el('li', '', label(k)));
    box.appendChild(ul);
    const warn = el('p', '', 'Figyelem: ez felülírja a jelenlegi haladást (Hadjárat, expedíció, csillagok, bázis, album, beállítások). Ha meg akarod tartani, előbb töltsd le a mostani mentést!');
    warn.style.color = '#f0b27a';
    box.appendChild(warn);
    const row = el('div', 'sio-row');
    const bYes = el('button', 'sio-danger', 'Igen, betöltöm');
    const bNo = el('button', '', 'Mégse');
    row.append(bYes, bNo);
    box.appendChild(row);
    const msg = el('div', 'sio-msg');
    box.appendChild(msg);
    bNo.addEventListener('click', () => showMain(box));
    bYes.addEventListener('click', () => {
      if (!applySave(parsed.keys)) {
        msg.className = 'sio-msg err';
        msg.textContent = 'Nem sikerült menteni a böngészőbe (betelt a tárhely?). A régi állás megmaradt.';
        return;
      }
      msg.className = 'sio-msg ok';
      msg.textContent = 'Betöltve, a játék újraindul…';
      setTimeout(() => location.reload(), 400);
    });
  }

  /** Adds the button to the title screen (the screen with data-act="campaign"). */
  function scan(ov) {
    const newBtn = ov.querySelector('button[data-act="campaign"]');
    if (!newBtn || ov.querySelector('.sio-btn')) return;
    injectCss(); // the chest icon of the button needs the .sio-ic size before the dialog is ever opened
    const b = document.createElement('button');
    const sec = ov.querySelector('.mm-sec'); // v2.0 main menu: the secondary row
    b.className = sec ? 'mm2 sio-btn' : 'big sio-btn';
    b.type = 'button';
    b.textContent = 'Mentés';
    withIcon(b, 'chest');
    b.title = 'Játékállás letöltése / betöltése';
    b.addEventListener('click', ev => { ev.stopPropagation(); openModal(); });
    if (sec) sec.insertBefore(b, sec.lastElementChild); else newBtn.parentElement.appendChild(b);
  }

  function start() {
    const ov = document.getElementById('overlay');
    if (!ov) return;
    scan(ov);
    new MutationObserver(() => scan(ov)).observe(ov, { childList:true, subtree:true });
  }

  // Small API for tests and the console
  window.SAVEIO = { collect, parseSave, applySave, exportSave, open:openModal };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
