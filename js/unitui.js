'use strict';
/*
 * UNITUI — information cards for allies and enemies and the bestiary (SPEC-v20.md, "Characters and enemies: detail,
 * UI, lifelike abilities", the UI part). Pure DOM/CSS plus cached portraits; nothing runs per frame and nothing is
 * stored. Game data is read only, from the globals of index.html when present:
 *   TOWERS, SPECS, ABILITIES, DT_NAME, DT_COL, ENEMIES, ENEMY_NOTE, ART (portrait, enemyIcon, sigilURL), ICON,
 *   CAMPAIGN (enemyInfo / allyInfo fallbacks for names), UI_ZOOM (CSS zoom of #app).
 * Styles: css/unitui.css (everything under .uu-*; phone rules under html.mobile).
 *
 * API
 *   UNITUI.allyCard(key, opts) -> HTMLElement
 *     opts: { level:1..4, spec:'a'|'b'|null, ranks:{ abilityId:rank }, stats:{ dmg, range, rate, khp }, cards:n }
 *     Portrait, name and spell, level pips (4. = mester), damage-type badge, DPS / damage / range / rate numbers,
 *     a range-ring hint, the two specialisations with their stat preview (the chosen one marked), the level-4
 *     abilities of the spec (or of both specs before choosing) with rank pips and the text at the shown rank.
 *     Without opts.stats the numbers are the base values for that level and spec (run modifiers not included).
 *   UNITUI.enemyCard(key, opts) -> HTMLElement
 *     opts: { hpMul, name, isNew, icon }
 *     Portrait, name, "ÚJ" badge, hp / armour / magic-resist bars, speed, traits (repül, föld alá bújik, kővé
 *     dermesztő pillantás, láthatatlan, alakváltó, ...), weaknesses (dementor: patrónus ×3, inferus: tűz ...) and
 *     the mechanic note from ENEMY_NOTE.
 *   UNITUI.bestiary(hostEl, opts) -> { el, select(kind, key), destroy() }
 *     opts: { seen:[keys] (omitted: everything is known), allies:[keys], enemies:[keys], tab:'allies'|'enemies',
 *             isNew:[keys] }
 *     Tabbed bestiary (Szövetségesek | Ellenfelek): a grid of portraits (unseen ones as dark silhouettes "???") and
 *     the card of the selected one beside it (below it on narrow hosts).
 *   UNITUI.showCard(el, anchor, opts) / UNITUI.hideCard()
 *     Shows one card floating beside an anchor and keeps it inside the viewport. anchor: an Element, a DOMRect or
 *     { x, y } in client pixels. The card is scaled by UI_ZOOM so it matches the zoomed #app on big PC windows;
 *     on html.mobile it becomes a centred sheet with a close button. opts: { side:'right'|'left', modal:bool }.
 *     A click or tap outside the card, or Esc, hides it.
 *   UNITUI.portraitURL(kind, key, size) -> data URL ('ally' | 'enemy'), cached.
 */
const UNITUI = (() => {
  // index.html declares its tables with const (not window properties), so they are read through typeof
  const G = n => {
    switch (n) {
      case 'TOWERS': return typeof TOWERS !== 'undefined' ? TOWERS : undefined;
      case 'SPECS': return typeof SPECS !== 'undefined' ? SPECS : undefined;
      case 'ABILITIES': return typeof ABILITIES !== 'undefined' ? ABILITIES : undefined;
      case 'ENEMIES': return typeof ENEMIES !== 'undefined' ? ENEMIES : undefined;
      case 'ENEMY_NOTE': return typeof ENEMY_NOTE !== 'undefined' ? ENEMY_NOTE : undefined;
      case 'DT_NAME': return typeof DT_NAME !== 'undefined' ? DT_NAME : undefined;
      case 'DT_COL': return typeof DT_COL !== 'undefined' ? DT_COL : undefined;
      case 'abDesc': return typeof abDesc !== 'undefined' ? abDesc : undefined;
      case 'ART': return typeof ART !== 'undefined' ? ART : undefined;
      case 'CAMPAIGN': return typeof CAMPAIGN !== 'undefined' ? CAMPAIGN : undefined;
      case 'UI_ZOOM': return typeof UI_ZOOM !== 'undefined' ? UI_ZOOM : undefined;
      default: return undefined;
    }
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);
  const IC = (n, s, cls) => (typeof ICON !== 'undefined' && ICON.html ? ICON.html(n, s, cls) : '');
  const num = (v, d) => { const p = Math.pow(10, d || 0); return String(Math.round(v * p) / p).replace('.', ','); };
  const pct = v => Math.round(v * 100) + '%';
  const data = () => ({
    T:G('TOWERS') || {}, SP:G('SPECS') || {}, AB:G('ABILITIES') || {}, E:G('ENEMIES') || {}, NOTE:G('ENEMY_NOTE') || {},
    DTN:G('DT_NAME') || { phys:'fizikai', spell:'varázs', fire:'tűz', patronus:'patrónus', true:'valódi' },
    DTC:G('DT_COL') || { phys:'#f4e6cc', spell:'#9fd0ff', fire:'#ffa040', patronus:'#e8f6ff', true:'#ff8af0' },
  });
  const ART_ = () => G('ART');

  /* ================= portraits (cached data URLs) ================= */
  const cache = new Map();
  function iconPortrait(icon, size, tint) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'), bg = g.createRadialGradient(size / 2, size * 0.42, 2, size / 2, size / 2, size * 0.7);
    bg.addColorStop(0, tint || '#4a3a28'); bg.addColorStop(1, '#16100a');
    g.fillStyle = bg; g.fillRect(0, 0, size, size);
    if (typeof ICON !== 'undefined' && ICON.draw) ICON.draw(g, icon, size / 2, size / 2, size * 0.78);
    return c.toDataURL();
  }
  function portraitURL(kind, key, size) {
    size = size || 96;
    const ck = kind + ':' + key + '@' + size;
    if (cache.has(ck)) return cache.get(ck);
    const D = data(), A = ART_();
    let u = null;
    try {
      if (kind === 'ally' && A && A.portrait && D.T[key]) u = A.portrait(key, size);
      else if (kind === 'enemy' && A && (A.drawEnemy || A.enemyIcon) && D.E[key]) {
        const c = document.createElement('canvas'); c.width = c.height = size;
        const g = c.getContext('2d'), bg = g.createRadialGradient(size / 2, size * 0.45, 2, size / 2, size / 2, size * 0.72);
        bg.addColorStop(0, '#8a7a7a'); bg.addColorStop(0.55, '#4a3a40'); bg.addColorStop(1, '#1a1216'); g.fillStyle = bg; g.fillRect(0, 0, size, size);
        if (A.drawEnemy) {
          // the figure filling the frame (ART.enemyIcon caps its scale for small tooltips)
          const hgt = (A.FIG_H && A.FIG_H[key]) || { troll:40, orias:60, bellatrix:46, dementor:42, akromantula:16, farkas:26 }[key] || 30;
          const wide = { bazilliszkusz:118, durrfarku:62 }[key], sc = Math.min(size * 0.8 / (hgt * 1.35 + 10), wide ? size * 0.9 / wide : 99);
          g.save(); g.translate(size / 2 + (wide ? size * 0.1 : 0), size - size * 0.08); g.scale(sc, sc);
          A.drawEnemy(g, { k:key, def:D.E[key], x:0, y:-8, hp:1, maxHp:1, d:0, walk:1, face:1, flash:0, hitT:0, seed:2, stun:0, spawnT:0, appT:5 }, 0.5, false);
          g.restore();
        } else g.drawImage(A.enemyIcon(key, D.E[key], size), 0, 0, size, size);
        u = c.toDataURL();
      }
    } catch (e) { u = null; }
    if (!u) {
      const icon = kind === 'ally' ? (D.T[key] && D.T[key].icon) || allyFallback(key).icon : (D.E[key] && D.E[key].icon) || enemyFallback(key).icon;
      u = iconPortrait(icon || 'question', size, kind === 'ally' ? '#4a3a28' : '#3e2a2e');
    }
    cache.set(ck, u);
    return u;
  }
  function allyFallback(k) { const C = G('CAMPAIGN'); return C && C.allyInfo ? C.allyInfo(k) : { name:k, icon:'question', desc:'' }; }
  function enemyFallback(k) { const C = G('CAMPAIGN'); return C && C.enemyInfo ? C.enemyInfo(k) : { name:k, icon:'skull', desc:'' }; }
  const portrait = (kind, key, size, cls) => `<img class="uu-por${cls ? ' ' + cls : ''}" src="${portraitURL(kind, key, size * 2)}" width="${size}" height="${size}" alt="" draggable="false">`;

  /* ================= ally card ================= */
  const TYPE_NAME = { shot:'egy célpont', volley:'sorozat', pulse:'terület', stomp:'terület', goat:'terület, hátralökés', melee:'közelharc', aura:'aura (lassít)', dive:'lecsapás', knight:'útzár (kőlovag)', heal:'gyógyítás' };
  const AB_TYPE = { passive:'Passzív', volley:'Sorozat', nova:'Körhullám', strike:'Csapás', runner:'Roham', zone:'Terület', summon:'Idézés', special:'Különleges' };
  const LV_NAME = ['', 'Tanonc', 'Haladó', 'Szakértő', 'Mester'];
  // Base stats of an ally at a level and spec (towerStats of index.html without the run modifiers)
  function baseStats(k, lvl, spec) {
    const d = data().T[k] || {}, lv = Math.max(0, (lvl || 1) - 1), S = (kk, sp) => k === kk && spec === sp;
    const dmg = (d.dmg || 0) * (1 + 0.5 * lv) * (S('grop', 'b') ? 2 : 1) * (S('aberforth', 'b') ? 1.5 : 1) * (S('patronus', 'b') ? 2 : 1) * (S('molly', 'a') ? 1.2 : 1)
      * (S('ginny', 'b') ? 1.6 : 1) * (S('lupin', 'a') ? 1.4 : 1) * (S('seamus', 'b') ? 1.3 : 1) * (S('charlie', 'b') ? 1.4 : 1); // v2.0 second-half allies
    const range = (d.range || 0) * (1 + 0.08 * lv) * (S('patronus', 'a') ? 1.2 : 1) * (S('bimba', 'a') ? 1.15 : 1) * (S('grop', 'a') ? 1.25 : 1) * (S('aberforth', 'b') ? 1.15 : 1)
      * (S('lupin', 'a') ? 1.15 : 1) * (S('tonks', 'a') ? 1.25 : 1);
    const rate = (d.rate || 1) * (1 - 0.1 * lv) * (S('diak', 'a') ? 0.6 : 1) * (S('kingsley', 'a') ? 0.55 : 1) * (S('manok', 'a') ? 0.5 : 1) * (S('csikocsor', 'a') ? 0.6 : 1) * (S('grop', 'b') ? 1.4 : 1)
      * (S('hermione', 'a') ? 0.7 : 1) * (S('pomfrey', 'b') ? 0.75 : 1);
    const khp = (d.khp || 0) * (1 + 0.5 * lv) * (S('mcgalagony', 'b') ? 2.5 : 1) * (S('ron', 'b') ? 2 : 1);
    return { dmg, range, rate, khp };
  }
  // projectiles per attack (for the DPS figure)
  function shotsPer(k, spec) {
    const d = data().T[k] || {};
    if (k === 'kentaur') return spec === 'b' ? 5 : d.arrows || 3;
    if (k === 'flitwick' && spec === 'a') return 2;
    if (k === 'weasley' && spec === 'b') return 3;
    if (k === 'ginny' && spec === 'a') return 3;
    if (k === 'sellok' && spec === 'a') return 3;
    return 1;
  }
  function abText(ab, r) {
    const f = G('abDesc');
    if (typeof f === 'function') { try { return f(ab, r); } catch (e) { /* own copy below */ } }
    const val = v => (Array.isArray(v) ? v[Math.max(0, Math.min(v.length - 1, r - 1))] : v);
    return String(ab.d || '').replace(/\{(\w+)(%?)\}/g, (m0, key, pc) => { const v = val((ab.p || {})[key]); return v == null ? m0 : pc ? Math.round(v * 100) + '%' : num(v, 2); });
  }
  function abIcon(ab) {
    const A = ART_();
    if (A && A.sigilURL && ab.glyph) { try { return `<img class="uu-sig" src="${A.sigilURL(ab.glyph, ab.col || '#ffe9a0')}" width="30" height="30" alt="">`; } catch (e) { /* fall through */ } }
    return `<span class="uu-sig uu-sigx" style="--c:${esc(ab.col || '#ffe9a0')}">${IC('spark', 20)}</span>`;
  }
  function ringHint(range) {
    // the ally's reach against a reference of 200 px (the longest reach in the game is 190)
    const r = Math.max(6, Math.min(34, range / 200 * 34));
    return `<svg class="uu-ring" viewBox="0 0 80 80" width="64" height="64" aria-hidden="true">
      <circle cx="40" cy="40" r="36" class="uu-ring-ref"/><circle cx="40" cy="40" r="${r.toFixed(1)}" class="uu-ring-r"/>
      <circle cx="40" cy="40" r="3.5" class="uu-ring-c"/></svg>`;
  }
  function allyCard(key, opts) {
    const o = opts || {}, D = data(), t = D.T[key] || {}, fb = t.name ? null : allyFallback(key);
    const lvl = Math.max(1, Math.min(4, o.level || 1)), spec = lvl >= 3 && (o.spec === 'a' || o.spec === 'b') ? o.spec : null;
    const st = Object.assign(baseStats(key, lvl, spec), o.stats || {});
    const knight = t.type === 'knight', kind = t.kind || 'phys', dps = st.rate > 0 ? st.dmg * shotsPer(key, spec) / st.rate : 0;
    const el = document.createElement('div');
    el.className = 'uu-card uu-ally';
    const pips = [1, 2, 3, 4].map(i => `<i class="uu-pip${i <= lvl ? ' on' : ''}${i === 4 ? ' m' : ''}" title="${i}. szint: ${LV_NAME[i]}"></i>`).join('');
    const stats = t.type === 'heal' // Madam Pomfrey: no damage, a healing pulse
      ? `<div class="uu-num big"><b>${num(st.rate, 2)} mp</b><span>gyógyítás ütem</span></div><div class="uu-num"><b>${num(st.range)}</b><span>hatótáv</span></div>`
      : knight
      ? `<div class="uu-num"><b>${num(st.khp)}</b><span>${key === 'ron' ? 'sakkfigura élet' : 'kőlovag élet'}</span></div><div class="uu-num"><b>${num(st.range)}</b><span>hatótáv</span></div><div class="uu-num"><b>${num(st.rate, 1)} mp</b><span>új lovag</span></div>`
      : `<div class="uu-num big"><b>${num(dps, 1)}</b><span>sebzés / mp</span></div><div class="uu-num"><b>${num(st.dmg)}${shotsPer(key, spec) > 1 ? ' ×' + shotsPer(key, spec) : ''}</b><span>sebzés</span></div>
         <div class="uu-num"><b>${num(st.range)}</b><span>hatótáv</span></div><div class="uu-num"><b>${num(st.rate, 2)} mp</b><span>ütem</span></div>`;
    const extras = [];
    if (t.splash) extras.push(`Robbanás ${t.splash} px körben`);
    if (t.stun) extras.push(`Bénítás ${num(t.stun, 1)} mp`);
    if (t.mpen) extras.push(`Mágikus védelem ${pct(t.mpen)} átütése`);
    if (t.melee) extras.push('Közelharcos');
    if (t.water) extras.push('Csak víz mellé építhető');
    // specialisations with their stat preview at level 3
    const sp = D.SP[key] || [];
    const prevOf = s => { const a = baseStats(key, 3, null), b = baseStats(key, 3, s), parts = [];
      if (Math.abs(b.dmg - a.dmg) > 0.01) parts.push(`sebzés ${num(a.dmg)} → ${num(b.dmg)}`);
      if (Math.abs(b.range - a.range) > 0.01) parts.push(`táv ${num(a.range)} → ${num(b.range)}`);
      if (Math.abs(b.rate - a.rate) > 0.001) parts.push(`ütem ${num(a.rate, 2)} → ${num(b.rate, 2)} mp`);
      if (Math.abs(b.khp - a.khp) > 0.01) parts.push(`lovag ${num(a.khp)} → ${num(b.khp)} élet`);
      if (shotsPer(key, s) !== shotsPer(key, null)) parts.push(`${shotsPer(key, null)} → ${shotsPer(key, s)} lövedék`);
      return parts.join(' · '); };
    const specHtml = sp.length ? `<div class="uu-sec"><h4>Szakosodás <small>(3. szint)</small></h4><div class="uu-specs">${sp.map((s, i) => { const id = i ? 'b' : 'a', pv = prevOf(id);
      return `<div class="uu-spec${spec === id ? ' on' : spec ? ' off' : ''}"><b><em>${id.toUpperCase()}</em>${esc(s.n)}</b><span>${esc(s.d)}</span>${pv ? `<small>${esc(pv)}</small>` : ''}</div>`; }).join('')}</div></div>` : '';
    // level-4 abilities
    const AB = D.AB[key] || {}, ranks = o.ranks || {};
    const abGroups = spec ? [[spec, AB[spec] || []]] : [['a', AB.a || []], ['b', AB.b || []]].filter(x => x[1].length);
    const abHtml = abGroups.length ? `<div class="uu-sec"><h4>Mester-képességek <small>(4. szint${spec ? '' : ', a szakosodástól függ'})</small></h4>${abGroups.map(([sid, list]) => `
      ${spec ? '' : `<div class="uu-abg">${esc((sp[sid === 'a' ? 0 : 1] || {}).n || sid.toUpperCase())}</div>`}
      ${list.map(ab => { const r = Math.max(0, Math.min(3, ranks[ab.id] || 0)), shown = Math.max(1, r);
        return `<div class="uu-ab${lvl >= 4 && spec ? '' : ' dim'}">${abIcon(ab)}<div><b>${esc(ab.n)} <em>${AB_TYPE[ab.type || 'passive'] || ''}</em></b>
          <span class="uu-rk">${[1, 2, 3].map(i => `<i class="${i <= r ? 'on' : ''}"></i>`).join('')}<small>${r ? r + '. fok' : 'még nincs'}</small></span>
          <span class="uu-abd">${esc(abText(ab, shown))}</span></div></div>`; }).join('')}`).join('')}</div>` : '';
    el.innerHTML = `
      <div class="uu-head">${portrait('ally', key, 76)}
        <div class="uu-ht"><b class="uu-name">${esc(t.name || fb.name)}</b><i class="uu-spell">${esc(t.spell || '')}</i>
          <span class="uu-pips">${pips}<small>${lvl}. szint · ${LV_NAME[lvl]}</small></span>
          <span class="uu-tags"><span class="uu-dt" style="--c:${esc(D.DTC[kind] || '#fff')}">${esc(D.DTN[kind] || kind)} sebzés</span>${t.type ? `<span class="uu-tag">${esc(TYPE_NAME[t.type] || t.type)}</span>` : ''}${t.cost ? `<span class="uu-tag">${IC('spark', 12)}${t.cost}</span>` : ''}</span></div></div>
      <div class="uu-stats">${stats}<div class="uu-rh">${ringHint(st.range)}<small>hatótáv</small></div></div>
      ${extras.length ? `<p class="uu-extra">${extras.map(esc).join(' · ')}</p>` : ''}
      <p class="uu-desc">${esc(t.desc || (fb && fb.desc) || '')}</p>
      ${specHtml}${abHtml}`;
    return el;
  }

  /* ================= enemy card ================= */
  // Trait chips from the ENEMIES flags: [flag test, icon, label, help]
  const TRAITS = [
    [d => d.boss, 'boss_skull', 'Főellenség', 'Különleges képességei vannak; sok pajzsot visz el.'],
    [d => d.elite, 'crown', 'Elit', 'Erős, ritka ellenfél.'],
    [d => d.flying, 'feather', 'Repül', 'Átrepül a kőlovagok fölött; a közelharcosok nem érik el.'],
    [d => d.burrower, 'tunnel', 'Föld alá bújik', 'Időnként nem célozható, a lovagok alatt is átjut.'],
    [d => d.gazer, 'eye', 'Kővé dermesztő pillantás', 'A kúp alakú pillantás megbénítja a tornyokat és a hőst.'],
    [d => d.stealth, 'cloak', 'Láthatatlan', 'Terület-sebzés vagy egy torony közelsége fedi fel.'],
    [d => d.shifter, 'masks', 'Alakváltó', 'Hol a fizikai, hol a varázssebzés nem hat rá.'],
    [d => d.dasher, 'speed', 'Előrerobban', 'Rövid gyorsításokkal tör előre.'],
    [d => d.zigzag, 'swirl', 'Cikázik', 'Nehezen eltalálható raj.'],
    [d => d.waterOnly, 'grindylow', 'Vízi lény', 'Csak vizes pályán jön; a víz mellett gyors.'],
    [d => d.curser, 'lightning', 'Bénító átok', 'Időnként megbénít egy tornyot.'],
    [d => d.apparate, 'swirl', 'Hoppanál', 'Időnként előreugrik az úton.'],
    [d => d.regen, 'heart', 'Gyógyul', 'Visszanyeri az életét, ha nem sebzik.'],
    [d => d.shield || d.shielded, 'protego', 'Pajzsos', 'Pajzs védi, amíg le nem törik.'],
    [d => d.undead, 'skull', 'Élőhalott', 'A méreg nem hat rá.'],
    [d => d.wand, 'wand', 'Pálcás', 'Lefegyverezhető (Flitwick Capitulatusa).'],
    [d => d.steal, 'galleon', 'Tolvaj', 'Ha beér, galleont lop.'],
    [d => d.group > 1, 'swords', 'Csoportban jön', d => `${d.group} fős csoportokban érkezik.`],
  ];
  function weaknesses(k, d) {
    const w = [];
    if (d.dementor) w.push(['stag', 'Patrónus ×3', 'Csak a patrónus-sebzés hat rá igazán (Patrónus, Luna, Aberforth).']);
    if (d.fireWeak) w.push(['flame', 'Fél a tűztől', 'A Weasley-ikrek tűzijátéka különösen hatásos.']);
    if (d.stealth) w.push(['blast', 'Terület-sebzés', 'A területre ható támadás felfedi.']);
    if ((d.armor || 0) >= 0.3 && (d.mres || 0) < 0.3) w.push(['wand', 'Varázssebzés', 'Vastag páncél: a varázslat átüti.']);
    if ((d.mres || 0) >= 0.4 && (d.armor || 0) < 0.3) w.push(['sword', 'Fizikai sebzés', 'Mágiaálló: fegyverrel könnyebb.']);
    if (d.boss || d.elite) w.push(['yarn', 'Molly ×3', 'Molly Weasley háromszoros sebzést okoz neki (Neville a Kígyóölővel szintén).']);
    if (k === 'troll' || k === 'orias') w.push(['hippogriff', 'Csikócsőr ×2', 'Csikócsőr dupla sebzéssel csap le rá.']);
    if (d.wand) w.push(['disarm', 'Lefegyverezhető', 'Flitwick Capitulatusa után lassabb.']);
    if (d.undead && !d.dementor) w.push(['flame', 'Tűz', 'Az élőhalottak nem bírják a lángot.']);
    // de-duplicate by label
    const seen = new Set(); return w.filter(x => !seen.has(x[1]) && seen.add(x[1]));
  }
  const bar = (label, icon, frac, txt, cls) => `<div class="uu-bar ${cls}"><span class="uu-bl">${IC(icon, 14)}${label}</span><span class="uu-bt"><i style="width:${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%"></i></span><b>${txt}</b></div>`;
  function enemyCard(key, opts) {
    const o = opts || {}, D = data(), d = D.E[key] || {}, fb = d.name ? null : enemyFallback(key);
    const hp = Math.round((d.hp || 0) * (o.hpMul || 1)), speed = d.speed || 0;
    const sp = speed >= 70 ? 'gyors' : speed >= 40 ? 'közepes' : speed >= 25 ? 'lassú' : 'nagyon lassú';
    const traits = TRAITS.filter(x => { try { return x[0](d); } catch (e) { return false; } });
    const weak = weaknesses(key, d), note = D.NOTE[key] || (fb && fb.desc) || '';
    const el = document.createElement('div');
    el.className = 'uu-card uu-enemy' + (d.boss ? ' boss' : d.elite ? ' elite' : '');
    el.innerHTML = `
      <div class="uu-head">${portrait('enemy', key, 76)}
        <div class="uu-ht"><b class="uu-name">${esc(o.name || d.name || fb.name)}${o.isNew ? '<span class="uu-new">ÚJ</span>' : ''}</b>
          ${o.name && d.name && o.name !== d.name ? `<i class="uu-spell">${esc(d.name)}</i>` : ''}
          <span class="uu-tags">${d.boss ? `<span class="uu-tag boss">${IC('boss_skull', 12)}Főellenség</span>` : d.elite ? `<span class="uu-tag elite">${IC('crown', 12)}Elit</span>` : ''}
            ${d.castle ? `<span class="uu-tag" title="Ennyi pajzsot visz el, ha beér">${IC('shield', 12)}−${d.castle}</span>` : ''}${d.gold ? `<span class="uu-tag" title="Jutalom">${IC('spark', 12)}${d.gold}</span>` : ''}</span></div></div>
      <div class="uu-bars">
        ${bar('Élet', 'heart', Math.log10(Math.max(10, hp)) / Math.log10(6000), num(hp), 'hp')}
        ${bar('Páncél', 'armor', (d.armor || 0) / 0.6, pct(d.armor || 0), 'ar')}
        ${bar('Mágiaállóság', 'protego', (d.mres || 0) / 0.6, pct(d.mres || 0), 'mr')}
        ${bar('Sebesség', 'speed', speed / 90, `${speed} · ${sp}`, 'sp')}
      </div>
      ${note ? `<p class="uu-desc">${esc(note)}</p>` : ''}
      ${traits.length ? `<div class="uu-sec"><h4>Tulajdonságok</h4><div class="uu-chips">${traits.map(x => `<span class="uu-chip" title="${esc(typeof x[3] === 'function' ? x[3](d) : x[3])}">${IC(x[1], 16)}${esc(x[2])}</span>`).join('')}</div></div>` : ''}
      ${weak.length ? `<div class="uu-sec"><h4>Gyenge pontok</h4><div class="uu-chips">${weak.map(x => `<span class="uu-chip weak" title="${esc(x[2])}">${IC(x[0], 16)}${esc(x[1])}</span>`).join('')}</div></div>` : ''}`;
    return el;
  }

  /* ================= floating card ================= */
  let cur = null;
  function zoom() { const z = G('UI_ZOOM'); return typeof z === 'number' && z > 0 ? z : 1; }
  function hideCard() {
    if (!cur) return;
    removeEventListener('pointerdown', cur.out, true); removeEventListener('keydown', cur.key, true);
    cur.wrap.remove(); cur = null;
  }
  function showCard(el, anchor, opts) {
    hideCard();
    const o = opts || {}, mobile = document.documentElement.classList.contains('mobile');
    const wrap = document.createElement('div');
    wrap.className = 'uu-float' + (mobile ? ' sheet' : '');
    wrap.appendChild(el);
    if (mobile || o.modal) { const x = document.createElement('button'); x.type = 'button'; x.className = 'uu-x'; x.title = 'Bezárás'; x.innerHTML = IC('close', 18); x.onclick = hideCard; wrap.appendChild(x); }
    document.body.appendChild(wrap);
    const vw = innerWidth, vh = innerHeight, m = 8;
    let z = mobile ? 1 : zoom();
    // The card is scaled with the PC zoom: its CSS max-height (100vh - 16px) is in unscaled pixels, so a tall card
    // (an ally with abilities) came out taller than the window. Cap the height in scaled pixels and shrink the zoom
    // when the card would be wider than the window.
    if (!mobile) {
      z = Math.max(0.6, Math.min(z, (vw - 2 * m) / Math.max(1, wrap.offsetWidth)));
      const card = wrap.firstElementChild; if (card) card.style.maxHeight = Math.floor((vh - 2 * m) / z) + 'px';
    }
    wrap.style.transform = z !== 1 ? `scale(${z})` : '';
    const w = wrap.offsetWidth * z, h = wrap.offsetHeight * z;
    let ax, ay, aw = 0, ah = 0;
    if (anchor && anchor.getBoundingClientRect) { const r = anchor.getBoundingClientRect(); ax = r.left; ay = r.top; aw = r.width; ah = r.height; }
    else if (anchor && anchor.width != null && anchor.left != null) { ax = anchor.left; ay = anchor.top; aw = anchor.width; ah = anchor.height; }
    else if (anchor) { ax = anchor.x; ay = anchor.y; } else { ax = vw / 2; ay = vh / 2; }
    let x, y;
    if (mobile) { x = (vw - w) / 2; y = Math.max(m, (vh - h) / 2); }
    else {
      const gap = 12, right = ax + aw + gap, left = ax - gap - w;
      x = o.side === 'left' ? (left >= m ? left : right) : (right + w <= vw - m ? right : left >= m ? left : vw - m - w);
      y = ay + ah / 2 - h / 2;
    }
    x = Math.max(m, Math.min(vw - m - w, x)); y = Math.max(m, Math.min(vh - m - h, y));
    wrap.style.left = Math.round(x) + 'px'; wrap.style.top = Math.round(y) + 'px';
    const out = ev => { if (!wrap.contains(ev.target) && !(anchor && anchor.contains && anchor.contains(ev.target))) hideCard(); };
    const key = ev => { if (ev.key === 'Escape') { hideCard(); ev.stopImmediatePropagation(); } };
    addEventListener('pointerdown', out, true); addEventListener('keydown', key, true);
    cur = { wrap, out, key };
    return wrap;
  }

  /* ================= bestiary ================= */
  function bestiary(host, opts) {
    const o = opts || {}, D = data();
    const allies = o.allies || Object.keys(D.T), enemies = o.enemies || Object.keys(D.E);
    const known = k => !o.seen || o.seen.includes(k), isNew = k => !!(o.isNew && o.isNew.includes(k));
    let tab = o.tab === 'enemies' ? 'enemies' : 'allies', sel = null;
    const root = document.createElement('div');
    root.className = 'uu-best';
    root.innerHTML = `<nav class="uu-tabs" role="tablist"><button type="button" role="tab" data-t="allies">${IC('grp_order', 18)}Szövetségesek <small></small></button><button type="button" role="tab" data-t="enemies">${IC('skull', 18)}Ellenfelek <small></small></button></nav>
      <div class="uu-bbody"><div class="uu-grid"></div><div class="uu-detail"></div></div>`;
    host.appendChild(root);
    const grid = root.querySelector('.uu-grid'), detail = root.querySelector('.uu-detail');
    function render() {
      const list = tab === 'allies' ? allies : enemies, kind = tab === 'allies' ? 'ally' : 'enemy';
      root.querySelectorAll('.uu-tabs button').forEach(b => { const on = b.dataset.t === tab, l = b.dataset.t === 'allies' ? allies : enemies;
        b.classList.toggle('on', on); b.setAttribute('aria-selected', on); b.querySelector('small').textContent = `${l.filter(known).length} / ${l.length}`; });
      grid.innerHTML = list.map(k => { const kn = known(k), nm = kn ? (kind === 'ally' ? (D.T[k] || allyFallback(k)).name : (D.E[k] || enemyFallback(k)).name) : '???';
        const big = kind === 'enemy' && D.E[k] && (D.E[k].boss || D.E[k].elite);
        return `<button type="button" class="uu-tile${kn ? '' : ' unseen'}${big ? ' big' : ''}${k === sel ? ' on' : ''}" data-k="${esc(k)}" ${kn ? '' : 'disabled'} title="${esc(nm)}">
          ${portrait(kind, k, 56, kn ? '' : 'sil')}<span>${esc(nm)}</span>${kn && isNew(k) ? '<i class="uu-new">ÚJ</i>' : ''}</button>`; }).join('');
      if (!sel || !list.includes(sel) || !known(sel)) sel = list.find(known) || null;
      grid.querySelectorAll('.uu-tile').forEach(b => b.classList.toggle('on', b.dataset.k === sel));
      detail.innerHTML = '';
      if (sel) detail.appendChild(kind === 'ally' ? allyCard(sel, { level:1 }) : enemyCard(sel, { isNew:isNew(sel) }));
      else detail.innerHTML = `<p class="uu-empty">Még senkivel sem találkoztál.</p>`;
    }
    function onClick(ev) {
      const t = ev.target.closest('[data-t]'); if (t && root.contains(t)) { tab = t.dataset.t; sel = null; render(); return; }
      const b = ev.target.closest('.uu-tile'); if (b && !b.disabled) { sel = b.dataset.k; render(); detail.scrollTop = 0; }
    }
    root.addEventListener('click', onClick);
    render();
    return {
      el:root,
      select(kind, key) { tab = kind === 'enemy' || kind === 'enemies' ? 'enemies' : 'allies'; sel = key; render(); },
      destroy() { root.removeEventListener('click', onClick); root.remove(); },
    };
  }

  return { allyCard, enemyCard, bestiary, showCard, hideCard, portraitURL, baseStats };
})();
