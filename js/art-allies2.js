'use strict';
/* =====================================================================================================
 * js/art-allies2.js — ART3: the v2.0 second-half allies, the new player spells and the hero wands
 * (SPEC-v20 "New content for the second half"). Self-contained IIFE, Canvas 2D, no storage, no emoji.
 *
 * Contents
 *   10 allies, each with levels 1-4, spec A / B looks, wind-up / cast / recoil poses, projectiles,
 *   impacts and ability effects: hermione, ginny, lupin, tonks, ron, seamus, lumpsluck, pomfrey,
 *   sellok (merfolk), charlie. Player spell FX: Lumos Maxima, Reducto, Aguamenti, Protego Maxima.
 *   Hero wands: 4 + 1 legendary (drawn in the hand + selector icons). Portraits for UNITUI cards.
 *
 * Performance: every static body is baked per (ally, level, spec, facing, breath frame, hair colour)
 * into a 3x sprite (bodySprite, cleared over 700 entries); projectiles, bats, the wolf, chess pieces,
 * the dome, rays and glows are cached sprites. No per-frame gradients, filters or shadowBlur. Only the
 * wand arm, the glows, the blink and small props are drawn live. Particles go through ART.addP (capped).
 *
 * ---------------------------------------------------------------------------------------------------
 * LOAD ORDER (index.html, tools/*.html):   <script src="js/art-allies2.js"></script>  BEFORE js/art.js
 * (it may sit next to js/art-themes2.js). ART3 calls ART.addP / sparks / smoke / tip / heroPos / quality
 * lazily at run time, so it never needs art.js at load time. Every hook below is guarded:
 *   const A3 = typeof ART3 !== 'undefined' ? ART3 : null;   // once, near the top of the art.js IIFE
 *
 * HOOKS IN js/art.js (one line each)
 *   1. after HOUSE_OF / HOUSE_PAL (~2849), RECOIL (~3534), SHOT_COL (~5048) and HERO_FX (~2407):
 *        if (A3) { Object.assign(HOUSE_OF, A3.HOUSE_OF); Object.assign(HOUSE_PAL, A3.HOUSE_PAL);
 *                  Object.assign(RECOIL, A3.RECOIL); Object.assign(SHOT_COL, A3.SHOT_COL); Object.assign(HERO_FX, A3.FX); }
 *      (RECOIL / SHOT_COL are declared after HERO_FX: put each assign right after its own declaration.)
 *   2. drawTowerBody (~3559), replace `if (f.custom) {` with
 *        if (A3 && A3.has(t.k)) A3.drawFigure(g, t, time, aim, cast, wind, idle, pose); else if (f.custom) {
 *      (the caller has already translated to the feet and scaled by FS * squash, like for wizard()).
 *      Also skip the FIG-only extras after the figure for ART3 allies (f.dog etc. are false anyway).
 *   3. tip(t) (~2835), first line:  if (A3 && A3.has(t.k)) return A3.tip(t, liftOf(t));
 *   4. drawShot (~5086), first line: if (A3 && A3.drawShot(g, s, time)) return;
 *      muzzle (~5535), first line:   if (A3 && A3.muzzle(B, t, at)) return;
 *      impact (~5545), first line:   if (A3 && A3.impact(B, s)) return;
 *   5. drawKnight (~3697), first line: if (A3 && A3.drawKnight(g, k, time)) return;
 *      summonGone (~6328), first line: if (A3 && A3.summonGone(B, k)) return;
 *   6. drawRunners (~6400), at the top of the loop body after `a` is known:
 *        if (A3 && A3.hasRunner(u.look)) { g.save(); g.globalAlpha = a; A3.drawRunner(g, B, u, fc, a, time); g.restore(); continue; }
 *      drawZones (~6453), first line of the loop body (before g.save):
 *        if (A3 && A3.drawZone(g, B, z, time)) continue;
 *   7. abNova (~6184):     if (A3 && A3.abNova(B, t, look, R, hit)) return;
 *      abStrike (~6289):   if (A3 && A3.abStrike(B, t, look, e)) return;
 *      abSummonFx (~6302): if (A3 && A3.abSummonFx(B, t, look, pos)) return;
 *      abZoneFx (~6297):   if (A3 && A3.abZoneFx(B, look, x, y, rad, t)) return;
 *   8. drawGlyph (~3090), the default branch:  default: if (!(A3 && A3.drawGlyph(g, k))) star(g, 0, 0, 8, 0);
 *   9. portrait(k, size) (~6147), first line:  if (A3 && A3.has(k)) return A3.portrait(k, size);
 *  10. nightLayer (~6000), after the tower / shot holes:  if (A3) A3.lightHoles(B, hole);
 *  11. towerTick(B, t, dt, ...) (~5765), first line:  if (A3) A3.towerTick(B, t, dt);
 *  12. wizard() wand (~2731), replace the plain wand stroke
 *        g.strokeStyle = '#3b2615'; g.lineWidth = 1.3; line(g, hx, hyy, tx, ty);
 *      with
 *        if (o.wand && A3) A3.drawWand(g, o.wand, hx, hyy, tx, ty, time); else { ...the old two calls... }
 *      and in heroLook(B) (~1890) add  wand: B.heroWand  (an id of ART3.WANDS; undefined = the old wand).
 *      Reset B.heroLook when the wand changes (it is cached).
 *  13. export nothing new from art.js; index.html talks to ART3 directly (below).
 *
 * CALLS FROM index.html (engine)
 *   - Hermione shot, right after t.shotN++:  shot.spell = ART3.hermioneSpell(t)   ('stupor' | 'incendio' | 'petrificus')
 *   - Lumpsluck shot, after t.shotN++:       shot.potion = ART3.lumpsluckPotion(t) ('eloHalal' | 'zsugorito' | 'puffaszto');
 *                                            spec A crit shots: shot.potion = 'felix'
 *   - shot flags read by the art: s.blind (Ginny's bats hit), s.markT (Tonks), s.big (Seamus lvl 4 / spec B),
 *     s.confundo (Hermione B), s.plate = 'armour' | 'shield' (Reducto), s.arc (lobbed bottles / potions)
 *   - shot looks (s.look): htriple, bats, wolf, tbeam, sblast, potion, trident, cstun, heal, xreducto
 *     (drawShot / impact use s.k for the ally; the look only overrides the shape)
 *   - player spells, on cast:  ART3.spellFx(B, 'lumos' | 'aguamenti' | 'protegomax' | 'reducto', x, y, r, dur)
 *     Reducto's bolt is a shot { k:'hero', look:'xreducto', plate, target } (impact shatters the plate)
 *   - enemy shot / blow stopped by the Protego Maxima dome:  ART3.domeHit(B, x, y)
 *   - ART3.heal(B, fromTower, toTowerOrCastle, big)   Pomfrey's bandage ribbon + green glow
 *     ART3.revive(B, tower)                            a stunned / disabled tower gets back up
 *     ART3.chain(B, [{x, y}, ...])                     Lupin B: Capitulatus arcs from enemy to enemy
 *     ART3.felixLink(B, fromTower, toTower)            Lumpsluck A: golden luck thread to a buffed ally
 *     ART3.tame(B, enemy, dur)                         Charlie: calm / stun ring over a big beast
 *     ART3.confundo(B, x, y, R)                        Hermione B: swirl over a group
 *     ART3.decoyPop(B, x, y)                           Tonks's decoy appears / vanishes
 *     ART3.steam(B, x, y)                              Aguamenti hits a fire / a burning enemy
 *   - summons: makeKnight(...) knights with owner.k === 'ron' are drawn as chess pieces (lvl < 3 pawn, spec A
 *     knight, spec B queen, owner.knight2 = rook); temp knights with look 'pawn' | 'cknight' | 'queen' | 'rook'
 *     or 'decoy' come from abilities. Runner look 'wolf', zone looks 'bluebell' and 'potionpool' (z.col).
 *   - hero wand selector: ART3.WANDS (id -> {n, core, len, wood, handle, tip, glow, legendary}),
 *     ART3.wandIconURL(id, size) -> data URL (cached), ART3.wandIconCanvas(id, size) -> canvas.
 *
 * FUNCTION SIGNATURES (all exported on ART3)
 *   has(k) -> bool                     drawFigure(g, t, time, aim, cast, wind, idle, pose)
 *   tip(t, lift) -> {x, y}             portrait(k, size) -> data URL
 *   drawShot(g, s, time) -> bool       muzzle(B, t, at) -> bool        impact(B, s) -> bool
 *   drawKnight(g, k, time) -> bool     summonGone(B, k) -> bool
 *   hasRunner(look), drawRunner(g, B, u, fc, a, time) -> bool          hasZone(look), drawZone(g, B, z, time) -> bool
 *   abNova(B, t, look, R, hit[]) / abStrike(B, t, look, e) / abSummonFx(B, t, look, pos) / abZoneFx(B, look, x, y, rad, t) -> bool
 *   drawGlyph(g, k) -> bool            lightHoles(B, hole)              towerTick(B, t, dt)
 *   spellFx(B, kind, x, y, r, dur)     domeHit(B, x, y) -> bool
 *   drawWand(g, id, hx, hy, tx, ty, time)    wandIconURL(id, size)    wandIconCanvas(id, size)
 *   hermioneSpell(t), lumpsluckPotion(t), POTIONS, HERM, LOOK, FX (fx renderers fn(g, f, a, B) for drawFx)
 *
 * ---------------------------------------------------------------------------------------------------
 * PROPOSED DATA (index.html TOWERS / SPECS / ABILITIES, existing field names). Balanced by cost against
 * the current allies (diak 50, flitwick 90, weasley 110, hagrid 150, kingsley 160 ...): dps ~ dmg / rate
 * per gold close to the existing curve, utility allies trade damage for control.
 *
 *   hermione:  { name:'Hermione Granger', spell:'Stupor / Incendio / Petrificus Totalus', icon:'hermione', color:'#ff5a4a',
 *                cost:115, range:135, rate:0.9, dmg:20, kind:'spell', type:'shot' }        // rotates stun / burn / freeze
 *   ginny:     { name:'Ginny Weasley', spell:'Denevér-rontás', icon:'bat', color:'#b0e070',
 *                cost:95, range:110, rate:1.4, dmg:10, kind:'spell', type:'shot' }         // hit: blind 1.5 s (misses its attacks)
 *   lupin:     { name:'Remus Lupin', spell:'Expecto Patronum', icon:'wolf', color:'#e8f6ff',
 *                cost:130, range:110, rate:1.3, dmg:14, kind:'patronus', type:'shot' }     // x3 vs dementors / werewolves
 *   tonks:     { name:'Nymphadora Tonks', spell:'Auror-jel', icon:'tonks', color:'#ff7ad0',
 *                cost:120, range:150, rate:1.1, dmg:22, kind:'spell', type:'shot' }        // hit: marked 4 s, +20 % damage taken
 *   ron:       { name:'Ron Weasley', spell:'Varázslósakk', icon:'chess_knight', color:'#f0e6d0',
 *                cost:125, range:100, rate:5, dmg:0, kind:'phys', type:'knight', khp:140, melee:12 } // a stone piece blocks the road
 *   seamus:    { name:'Seamus Finnigan', spell:'Robbanás', icon:'blast', color:'#ffb040',
 *                cost:110, range:105, rate:2.2, dmg:26, kind:'fire', type:'shot', splash:70 }
 *   lumpsluck: { name:'Horatius Lumpsluck', spell:'Bájitalok', icon:'potion', color:'#ffd860',
 *                cost:140, range:120, rate:1.5, dmg:16, kind:'spell', type:'shot', splash:40 } // arc; sleep / armour-down / slow
 *   pomfrey:   { name:'Madam Pomfrey', spell:'Gyógyítás', icon:'healing', color:'#9affc0',
 *                cost:120, range:120, rate:4, dmg:0, kind:'spell', type:'heal' }           // NEW type: heals castle / revives towers
 *   sellok:    { name:'Sellők', spell:'Szigony', icon:'trident', color:'#8ae8d0',
 *                cost:100, range:120, rate:1.2, dmg:18, kind:'phys', type:'shot', water:true } // placeable on water tiles only
 *   charlie:   { name:'Charlie Weasley', spell:'Kábító csapat', icon:'dragon', color:'#ff4a3a',
 *                cost:150, range:140, rate:2.0, dmg:30, kind:'phys', type:'shot' }         // big beasts: stun 1 s, x2 damage
 *
 *   SPECS ([A, B], {n, d}):
 *   hermione:  [{ n:'Gyors pálca', d:'Gyorsabban varázsol (rate -30 %).' }, { n:'Confundo', d:'Minden 3. lövés összezavar egy csoportot.' }]
 *   ginny:     [{ n:'Denevérfelhő', d:'Több denevér, nagyobb vakítás.' }, { n:'Reducto', d:'Páncéltörő lövés.' }]
 *   lupin:     [{ n:'Ezüst farkas', d:'Nagyobb, gyorsabb patrónus.' }, { n:'Capitulatus', d:'Láncvillám 3 ellenségre.' }]
 *   tonks:     [{ n:'Auror-szem', d:'Messzebb lát, a jel tovább tart.' }, { n:'Metamorfmágia', d:'Csalétek-mását küldi az útra.' }]
 *   ron:       [{ n:'Huszár', d:'A huszár átugrik és lesújt.' }, { n:'Királynő', d:'A királynő erősebb, zúz.' }]
 *   seamus:    [{ n:'Égetés', d:'A robbanás égési sebzést hagy.' }, { n:'Bombarda', d:'Nagyobb robbanás, nagyobb kör.' }]
 *   lumpsluck: [{ n:'Felix Felicis', d:'Arany aura: kritikus találat a közeli szövetségeseknek.' }, { n:'Élő halál', d:'Az altató tovább tart.' }]
 *   pomfrey:   [{ n:'Gyengélkedő', d:'Gyorsabban gyógyítja a kastélyt.' }, { n:'Ébresztő', d:'Kábult tornyokat ébreszt.' }]
 *   sellok:    [{ n:'Szigonyzápor', d:'Három szigony egyszerre.' }, { n:'Sellőének', d:'Lassító ének a víz mentén.' }]
 *   charlie:   [{ n:'Sárkányszelídítő', d:'Hosszabb kábítás nagy lényeken.' }, { n:'Tűzálló', d:'Nagyobb sebzés, égésállóság.' }]
 *
 *   ABILITIES (id, n, type, glyph, col, sfx, p, d) — look names are the ART3 ones:
 *   hermione:  { id:'htriple', n:'Hármas átok', type:'volley', glyph:'book', look:'htriple' },
 *              { id:'echo', n:'Időnyerő', type:'passive', glyph:'hourglass' },               // every 5th shot is cast twice
 *              { id:'bluebell', n:'Kék harangláng', type:'zone', glyph:'book', look:'bluebell' },
 *              { id:'bookworm', n:'Könyvmoly', type:'passive', glyph:'book' }
 *   ginny:     { id:'batcloud', n:'Denevérfelhő', type:'volley', glyph:'bat', look:'bats' }, { id:'chaser', n:'Hajtó', type:'passive', glyph:'bat' },
 *              { id:'reducto', n:'Reducto', type:'strike', glyph:'reticle', look:'xreducto' }, { id:'weasleyblood', n:'Weasley-vér', type:'passive', glyph:'bat' }
 *   lupin:     { id:'wolfrun', n:'Ezüst farkas', type:'runner', glyph:'wolfhead', look:'wolf' }, { id:'dada', n:'SVK-tanár', type:'passive', glyph:'wolfhead' },
 *              { id:'chain', n:'Capitulatus-lánc', type:'special', glyph:'wolfhead' }, { id:'choco', n:'Csokoládé', type:'passive', glyph:'cross' }
 *   tonks:     { id:'aurorEye', n:'Auror-szem', type:'passive', glyph:'reticle' },
 *              { id:'decoy', n:'Metamorf-csalétek', type:'summon', glyph:'reticle', look:'decoy' }, { id:'trollfoot', n:'Trollláb-esernyőtartó', type:'passive', glyph:'reticle' }
 *   ron:       { id:'rook', n:'Bástya', type:'summon', glyph:'chess', look:'rook' }, { id:'chessmaster', n:'Sakkmester', type:'passive', glyph:'chess' },
 *              { id:'checkmate', n:'Sakk-matt', type:'strike', glyph:'chess', look:'checkmate' }, { id:'pawnSac', n:'Gyalogáldozat', type:'passive', glyph:'chess' },
 *              { id:'knightleap', n:'Huszárugrás', type:'strike', glyph:'chess', look:'knightleap' }
 *   seamus:    { id:'burn', n:'Perzselés', type:'passive', glyph:'dragon' },
 *              { id:'bombmax', n:'Bombarda Maxima', type:'strike', glyph:'dragon', look:'bombmax' }, { id:'bridge', n:'Hídrobbantó', type:'passive', glyph:'dragon' }
 *   lumpsluck: { id:'auraCrit', n:'Felix Felicis', type:'passive', glyph:'bottle' }, { id:'slugclub', n:'Lump Klub', type:'nova', glyph:'bottle', look:'felixburst' },
 *              { id:'sleep', n:'Élő halál eszenciája', type:'strike', glyph:'bottle', look:'sleepdraught' },
 *              { id:'shrink', n:'Zsugorító oldat', type:'zone', glyph:'bottle', look:'potionpool' }
 *   pomfrey:   { id:'healwave', n:'Gyógyító hullám', type:'nova', glyph:'cross', look:'healwave' },
 *              { id:'wrap', n:'Kötözés', type:'strike', glyph:'bandage', look:'bandagewrap' }, { id:'skelegro', n:'Csontrenövesztő', type:'passive', glyph:'cross' }
 *   sellok:    { id:'mersong', n:'Sellőének', type:'nova', glyph:'trident', look:'mersong' },
 *              { id:'tridents', n:'Szigonyzápor', type:'volley', glyph:'trident', look:'trident' }
 *   charlie:   { id:'tame', n:'Megnyugtató', type:'nova', glyph:'egg', look:'tamewave' },
 *              { id:'stunteam', n:'Kábító csapat', type:'volley', glyph:'dragon', look:'cstun' }
 *   (col = the ally colour; sfx / p / d to be filled by the engine owner; p = proc chance / cooldown as today.)
 *
 * PROPOSED NEW ENGINE BEHAVIOURS
 *   - blind (Ginny): e.blind = 1.5 s -> its melee / ranged attacks miss; the art draws bats while e.blind > 0.
 *   - mark (Tonks): e.markT = 4 s -> +20 % damage from every source; the art draws a reticle (a3mark).
 *   - confuse group (Hermione B, every 3rd shot): enemies within 50 px walk backwards 1.2 s (existing 'confuse' fx).
 *   - type 'heal' (Pomfrey): every rate s heal the castle (+2 hp, spec A +3) or revive the nearest stunned tower
 *     in range; no target needed; calls ART3.heal / ART3.revive.
 *   - decoy (Tonks B): a temp knight { look:'decoy', khp:60, life:6 } that enemies stop at (normal block logic).
 *   - water-only placement (sellok): TOWERS.sellok.water = true -> only on map water slots (or a pond tile).
 *   - echo (Hermione 'Időnyerő'): every 5th shot fires a second identical shot 0.25 s later.
 *   - Felix aura (Lumpsluck A): allies within range get crit 10 % (x2 dmg); show with ART3.felixLink.
 *   - big beasts (Charlie): enemies flagged big / boss take x2 and get stun 1 s (ART3.tame).
 *   - Reducto: removes e.armour / e.shield (sets mpen 1 for that hit); Aguamenti: extinguishes burning enemies
 *     and fire zones (ART3.steam), knockback 20 px; Lumos Maxima: reveals invisible / dark enemies in r for 5 s
 *     and blinds 1 s; Protego Maxima: a dome r 110 for 6 s that blocks enemy projectiles (ART3.domeHit).
 *   - hero wands (proposal): fuz +10 % range; magyal +10 % spell damage; szolo -10 % cooldown;
 *     gyertyan +1 pierce on Stupor; bodza (legendary, end of campaign) +15 % all, glows green.
 * ===================================================================================================== */
const ART3 = (() => {
  const TAU = Math.PI * 2;
  const FS = 1.3;  // the global figure scale of js/art.js (the caller applies it before drawFigure)
  const R = 3;     // bake resolution: sprite pixels per figure unit (FS x devicePixelRatio up to ~2.3 stays sharp)
  const rand = (a, b) => a + Math.random() * (b - a);
  const pickOne = a => a[Math.floor(Math.random() * a.length)];
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const easeOut = t => 1 - (1 - t) * (1 - t);
  const A = () => (typeof ART !== 'undefined' ? ART : null); // js/art.js at run time (particles, hero position)
  const quality = () => { const a = A(); return a && a.quality ? a.quality() : 2; };
  const qn = n => (quality() === 0 ? Math.ceil(n / 2) : n);

  /* ================= drawing helpers (same conventions as js/art.js) ================= */
  function shade(hex, amt) {
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const n = parseInt(c, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round(r + (f - r) * p); g = Math.round(g + (f - g) * p); b = Math.round(b + (f - b) * p);
    return `rgb(${r},${g},${b})`;
  }
  function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, TAU); g.fill(); }
  function ellipse(g, x, y, rx, ry, rot) { g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU); g.fill(); }
  function ringE(g, x, y, rx, ry) { g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU); g.stroke(); }
  function line(g, x1, y1, x2, y2) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  function poly(g, pts) { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); }
  function star(g, x, y, r, rot) {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = (rot || 0) + i * Math.PI / 4, rr = i % 2 ? r * 0.4 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.fill();
  }
  function plus(g, x, y, s) { g.fillRect(x - s, y - s * 0.32, s * 2, s * 0.64); g.fillRect(x - s * 0.32, y - s, s * 0.64, s * 2); }
  function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  // Radial glow sprites rendered once per colour and scaled (no gradient per frame)
  const glowCache = new Map();
  function glowSprite(color) {
    let c = glowCache.get(color);
    if (c) return c;
    if (glowCache.size > 200) glowCache.clear();
    c = mk(96, 96);
    const g = c.getContext('2d'), gr = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 96, 96);
    glowCache.set(color, c);
    return c;
  }
  function glow(g, x, y, r, color, alpha) {
    if (r <= 0) return;
    const a = alpha == null ? 1 : alpha;
    if (a <= 0) return;
    const ga = g.globalAlpha;
    g.globalAlpha = Math.min(1, a) * ga; g.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2); g.globalAlpha = ga;
  }
  // Baked sprites by key (projectiles, pieces, bats, the wolf, splash crowns)
  const sprCache = new Map();
  function spr(key, w, h, fn) {
    let c = sprCache.get(key);
    if (c) return c;
    c = mk(w, h); fn(c.getContext('2d'), c.width, c.height);
    sprCache.set(key, c);
    return c;
  }
  // Particles and decals go through js/art.js (its caps, its renderer); fx through B.fx (index.html counts f.t down)
  function addP(B, p) { const a = A(); if (a && a.addP) a.addP(B, p); }
  function sparks(B, x, y, n, cols, sp, life, grav) { const a = A(); if (a && a.sparks) a.sparks(B, x, y, n, cols, sp, life, grav); }
  function smoke(B, x, y, n, rgb, size, rise) { const a = A(); if (a && a.smoke) a.smoke(B, x, y, n, rgb, size, rise); }
  function fx(B, f) { if (B && B.fx) { if (f.max == null) f.max = f.t; B.fx.push(f); } return f; }
  function decal(B, d) { if (!B || !B.decals) return; d.max = d.t; if (B.decals.length > 220) B.decals.shift(); B.decals.push(d); }
  function shake(B, v) { if (B) B.shake = Math.max(B.shake || 0, v); }
  function flashK() { return 1; }
  function shotAng(s) {
    const tr = s.trail;
    if (tr && tr.length > 1) { const a = tr[Math.max(0, tr.length - 3)]; if (Math.abs(s.x - a.x) + Math.abs(s.y - a.y) > 0.5) return Math.atan2(s.y - a.y, s.x - a.x); }
    return s.vx || s.vy ? Math.atan2(s.vy || 0, s.vx || 1) : (s.tx != null ? Math.atan2(s.ty - s.y, s.tx - s.x) : 0);
  }
  const alive = e => e && !e.dead && !(e.hp <= 0);

  /* ================= the new allies: looks ================= */
  // Same fields as js/art.js FIG plus: hairStyle bushy | pony | spiky | tuft | balding | bun | short, freckles, scars,
  // soot, patches, coat, jumper, waistcoat, moustache, apron, jerkin, bareArms, hat 'nurse', custom 'merfolk'
  const LOOK = {
    hermione:  { s:0.94, robe:'#1c1b24', trim:'#7a1f1f', skin:'#f2cfae', hair:'#7a4a26', hairStyle:'bushy', scarf:['#8e1b1b', '#d9a520'], glow:'#ff5a4a', ph:0.4 },
    ginny:     { s:0.9, robe:'#1c1b24', trim:'#7a1f1f', skin:'#f6d8bc', hair:'#c8401a', hairStyle:'pony', freckles:true, scarf:['#8e1b1b', '#d9a520'], glow:'#b0e070', ph:1.3 },
    lupin:     { s:1.02, robe:'#5a5046', trim:'#3a322a', skin:'#e6c6a6', hair:'#8a7a62', hairStyle:'short', patches:true, scars:true, glow:'#e8f6ff', ph:2.1 },
    tonks:     { s:0.92, robe:'#3a2448', trim:'#ff5ab0', skin:'#f4dccb', hair:'#ff5ab0', hairStyle:'spiky', coat:true, glow:'#ff7ad0', ph:0.9 },
    ron:       { s:1.08, robe:'#1c1b24', trim:'#7a1f1f', skin:'#f6d2b2', hair:'#d2541c', hairStyle:'short', freckles:true, jumper:'#7a1f2a', scarf:['#8e1b1b', '#d9a520'], glow:'#f0e6d0', ph:2.7 },
    seamus:    { s:0.95, robe:'#1c1b24', trim:'#7a1f1f', skin:'#f2d0b2', hair:'#b8925a', hairStyle:'tuft', soot:true, scarf:['#8e1b1b', '#d9a520'], glow:'#ffb040', ph:1.9 },
    lumpsluck: { s:1.0, wide:1.28, robe:'#3e1f3e', trim:'#d8b050', skin:'#f0c8a8', hair:'#d8c890', hairStyle:'balding', moustache:'#d8c890', waistcoat:'#1e5a32', glow:'#ffd860', ph:0.2 },
    pomfrey:   { s:0.95, robe:'#2a2a3a', trim:'#e8e4dc', skin:'#f0d2b8', hair:'#a09a92', hairStyle:'bun', hat:'nurse', apron:true, glow:'#9affc0', ph:3.1 },
    sellok:    { custom:'merfolk', s:1.0, skin:'#7f9c8c', hair:'#24432e', glow:'#8ae8d0', ph:1.1 },
    charlie:   { s:1.0, wide:1.12, robe:'#6a4426', trim:'#3a2414', skin:'#e8b890', hair:'#c8501c', hairStyle:'short', freckles:true, jerkin:true, bareArms:true, glow:'#ff4a3a', ph:2.4 },
  };
  const has = k => Object.prototype.hasOwnProperty.call(LOOK, k);
  // Banner / cape palettes (merged into js/art.js HOUSE_OF / HOUSE_PAL): [field, trim, emblem]
  const HOUSE_OF = { hermione:'gr', ginny:'gr', lupin:'or', tonks:'or', ron:'gr', seamus:'gr', lumpsluck:'sl', pomfrey:'hw', sellok:'la', charlie:'dr' };
  const HOUSE_PAL = { sl:['#1e5a32', '#c0c4c8', '#c8d0d8'], hw:['#e4ded2', '#a82a2a', '#ffffff'], la:['#1e4a5a', '#8ac0b0', '#c8f0e0'], dr:['#6a2a14', '#e8a040', '#ffb040'] };
  const RECOIL = { hermione:1.6, ginny:1.4, lupin:1.8, tonks:2.2, ron:0.8, seamus:2.8, lumpsluck:1.2, pomfrey:0.6, sellok:2.4, charlie:2.6 };
  const SHOT_COL = { hermione:'#ff5a4a', ginny:'#b0e070', lupin:'#e8f6ff', tonks:'#ff7ad0', ron:'#f0e6d0', seamus:'#ffb040', lumpsluck:'#ffd860', pomfrey:'#9affc0', sellok:'#8ae8d0', charlie:'#ff4a3a' };
  // Hermione rotates three spells: the engine stamps shot.spell = hermioneSpell(t) right after t.shotN++
  const HERM = [{ k:'stupor', c:'#ff4a3a' }, { k:'incendio', c:'#ff8a30' }, { k:'petrificus', c:'#a8d8ff' }];
  const HERM_COL = { stupor:'#ff4a3a', incendio:'#ff8a30', petrificus:'#a8d8ff', confundo:'#d6a8ff' };
  function hermioneSpell(t) { return HERM[(((t.shotN || 1) - 1) % 3 + 3) % 3].k; }
  function hermNext(t) { return HERM[((t.shotN || 0) % 3 + 3) % 3]; }
  // Horace Lumpsluck's thrown potions (named in the books): the engine stamps shot.potion = lumpsluckPotion(t)
  const POTIONS = {
    eloHalal:   { n:'Élő halál eszenciája', c:'#b8a8e8', glow:'rgba(190,170,255,.85)' },   // sleep
    zsugorito:  { n:'Zsugorító oldat', c:'#7ae04a', glow:'rgba(130,230,80,.85)' },          // armour down [ellenőrizendő]
    puffaszto:  { n:'Puffasztó oldat', c:'#ff9a3a', glow:'rgba(255,160,60,.85)' },          // swelling = slow [ellenőrizendő]
    felix:      { n:'Felix Felicis', c:'#ffd860', glow:'rgba(255,220,90,.9)' },
  };
  const POT_ROT = ['eloHalal', 'zsugorito', 'puffaszto'];
  function lumpsluckPotion(t) { return POT_ROT[(((t.shotN || 1) - 1) % 3 + 3) % 3]; }

  /* ================= figure bodies: baked per (ally, level, spec, facing, breath frame, hair colour) ================= */
  const BOX_W = 44, BOX_H = 62, BOX_OX = 22, BOX_OY = 54;
  const BR4 = [0, 0.5, 0, -0.5];                                   // breath offset per frame
  const W1 = [0, 1.3, 0, -1.3], W2 = [1.43, 0.73, -1.43, -0.73];   // cape / scarf / ponytail sway per frame
  const bodyCache = new Map();
  function bodySprite(k, o, lvl, spec, facing, fi, hairCol, pal) {
    const key = k + '|' + lvl + '|' + spec + '|' + facing + '|' + fi + '|' + hairCol;
    let c = bodyCache.get(key);
    if (c) return c;
    if (bodyCache.size > 700) bodyCache.clear();
    c = mk(BOX_W * R, BOX_H * R);
    const g = c.getContext('2d');
    g.scale(R, R); g.translate(BOX_OX, BOX_OY);
    paintBody(g, k, o, facing, fi, lvl, spec, pal, hairCol);
    bodyCache.set(key, c);
    return c;
  }
  function paintBody(g, k, o, facing, fi, tier, spec, pal, hairCol) {
    const br = BR4[fi], w1 = W1[fi], w2 = W2[fi];
    g.save(); g.scale(o.s, o.s);
    if (o.custom === 'merfolk') { merBody(g, o, facing, br, tier, spec); g.restore(); return; }
    if (tier >= 3) cape(g, tier, spec, pal, facing, br, w1, w2);
    // boots under the hem (Tonks: heavy laced boots)
    g.fillStyle = '#16110c';
    if (o.coat) { ellipse(g, -2.8 + facing * 1.4, 1.2, 2.8, 1.5); ellipse(g, 3.2 + facing * 1.4, 1.2, 2.8, 1.5); g.fillStyle = '#ff5ab0'; g.fillRect(-3.4 + facing * 1.4, -0.6, 1.2, 0.5); g.fillRect(2.6 + facing * 1.4, -0.6, 1.2, 0.5); }
    else { ellipse(g, -2.6 + facing * 1.2, 1.4, 2.3, 1.05); ellipse(g, 3 + facing * 1.2, 1.4, 2.3, 1.05); }
    robe(g, o, facing, br, k);
    if (o.scarf) scarf(g, o.scarf, facing, br, w1);
    head(g, o, facing, br, hairCol || o.hair, w1, w2);
    if (tier >= 2) gear(g, tier, spec, pal, facing, br, o);
    g.restore();
  }
  // Level 3+: cape (A: house colour, gold hem; B: midnight blue, silver hem); level 4 longer with the emblem
  function cape(g, tier, spec, pal, facing, br, wv, wv2) {
    const b = spec === 'b', c1 = b ? '#1f2c55' : (pal ? pal[0] : '#7a1f1f'), hem = b ? '#c8dcff' : '#e8c46a';
    const L = tier >= 4 ? 3.5 : 1, w = tier >= 4 ? 2 : 0, bx = -facing * 2.5;
    g.fillStyle = c1;
    g.beginPath(); g.moveTo(-5.6, -17.5 + br);
    g.quadraticCurveTo(-10 - w + bx, -9, -11.5 - w + bx + wv2, 1 + L);
    g.lineTo(-4 + bx + wv, 2.2 + L); g.lineTo(3 + bx + wv2 * 0.6, 1.6 + L); g.lineTo(10 + w + bx + wv * 0.7, 1 + L);
    g.quadraticCurveTo(9.5 + w + bx, -9, 5.6, -17.5 + br); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.moveTo(0, -17 + br); g.quadraticCurveTo(6 + bx, -8, 10 + w + bx + wv * 0.7, 1 + L); g.lineTo(3 + bx + wv2 * 0.6, 1.6 + L); g.closePath(); g.fill();
    g.strokeStyle = hem; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-11.5 - w + bx + wv2, 1 + L); g.lineTo(-4 + bx + wv, 2.2 + L); g.lineTo(3 + bx + wv2 * 0.6, 1.6 + L); g.lineTo(10 + w + bx + wv * 0.7, 1 + L); g.stroke();
    if (tier >= 4 && pal) { g.fillStyle = pal[2]; circle(g, -1 + bx + wv * 0.5, -5 + L * 0.5, 2.2); g.strokeStyle = hem; g.lineWidth = 0.5; g.beginPath(); g.arc(-1 + bx + wv * 0.5, -5 + L * 0.5, 2.2, 0, TAU); g.stroke(); }
  }
  // Level 2+: belt and pin; level 3 metal buckle; level 4 shoulder guards and a clasp
  function gear(g, tier, spec, pal, facing, br, o) {
    pal = pal || ['#8e1b1b', '#d9a520', '#e8c46a'];
    const metal = spec === 'b' ? '#c8d4e0' : '#d8b050';
    if (!o.waistcoat) { g.fillStyle = 'rgba(30,20,12,.85)'; g.fillRect(-7.6, -8.2, 15.2, 1.6); g.fillStyle = tier >= 3 ? metal : pal[1]; g.fillRect(-1, -8.6, 2, 2.4); }
    if (tier >= 3) { g.fillStyle = pal[0]; circle(g, -2.6 * facing, -13.5 + br, 1.3); g.fillStyle = metal; circle(g, -2.6 * facing, -13.5 + br, 0.55); }
    if (tier >= 4) {
      for (const sd of [-1, 1]) {
        g.fillStyle = metal; ellipse(g, sd * 5, -16.4 + br, 3, 1.8, sd * 0.3);
        g.fillStyle = 'rgba(255,255,255,.35)'; ellipse(g, sd * 5 - 0.8, -17 + br, 1.4, 0.6, sd * 0.3);
      }
      g.fillStyle = pal[2]; circle(g, 0, -17 + br, 1);
    }
  }
  function robe(g, o, facing, br, k) {
    const col = o.robe;
    g.fillStyle = col;
    g.beginPath(); g.moveTo(-5, -17 + br); g.quadraticCurveTo(-9, -6, -10, 0); g.quadraticCurveTo(0, 3, 10, 0); g.quadraticCurveTo(9, -6, 5, -17 + br); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.beginPath(); g.moveTo(1, -17 + br); g.quadraticCurveTo(7, -6, 10, 0); g.quadraticCurveTo(5, 2.4, 1, 1.5); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.08)';
    g.beginPath(); g.moveTo(-5, -17 + br); g.quadraticCurveTo(-9, -6, -10, 0); g.lineTo(-7, 0.5); g.quadraticCurveTo(-6, -8, -3, -17 + br); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 0.6;
    line(g, -2.6, -12 + br, -5.2 + br * 0.4, -0.6); line(g, 2.4, -11 + br, 4.6 - br * 0.4, -0.2); line(g, -0.4, -7 + br, -1, 1.2);
    g.strokeStyle = 'rgba(255,255,255,.1)'; line(g, -3.4, -12 + br, -6, -0.8);
    if (o.patches) { // Lupin's shabby, much-mended robes: two patches with stitches and a frayed hem
      g.fillStyle = shade(col, 0.14); g.fillRect(-7.2, -6.4, 3.6, 3.2); g.fillStyle = shade(col, -0.2); g.fillRect(3.2, -12 + br, 2.9, 2.7);
      g.strokeStyle = 'rgba(230,220,200,.45)'; g.lineWidth = 0.35;
      for (let i = 0; i < 4; i++) { line(g, -7.2 + i * 1.1, -6.8, -7 + i * 1.1, -6); line(g, 3.2 + i * 0.9, -12.4 + br, 3.4 + i * 0.9, -11.6 + br); }
      g.fillStyle = col; for (let i = 0; i < 7; i++) poly(g, [[-9 + i * 2.8, 0.4 + (i % 2) * 0.4], [-7.6 + i * 2.8, 2.4], [-6.4 + i * 2.8, 0.6]]);
    }
    if (o.coat) { // Tonks: a dark purple coat with pink lapels, a band T-shirt and studded shoulders
      g.fillStyle = '#1a1420'; poly(g, [[-2.6, -17 + br], [2.6, -17 + br], [1.4, -8], [-1.4, -8]]);
      g.fillStyle = '#ff5ab0'; g.fillRect(-0.9, -14 + br, 1.8, 1.2);
      g.strokeStyle = o.trim; g.lineWidth = 0.9; line(g, -2.8, -17 + br, -4.4, -6); line(g, 2.8, -17 + br, 4.4, -6);
      g.fillStyle = '#d8d0e0'; for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) circle(g, sd * (3.6 + i * 0.9), -16.4 + br + i * 0.3, 0.38);
    }
    if (o.jumper) { // Ron: a maroon Weasley jumper under the open robe
      g.fillStyle = o.jumper; poly(g, [[-3.4, -17 + br], [3.4, -17 + br], [2, -7.5], [-2, -7.5]]);
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 0.4; for (let i = 0; i < 4; i++) line(g, -2.6 + i * 0.4, -15 + br + i * 2, 2.6 - i * 0.4, -15 + br + i * 2);
      g.fillStyle = shade(o.jumper, 0.15); poly(g, [[-2.2, -17.4 + br], [2.2, -17.4 + br], [0, -15.6 + br]]);
    }
    if (o.waistcoat) { // Lumpsluck: an emerald velvet waistcoat straining over the belly, gold buttons and a watch chain
      const bx = 0.8 * facing;
      g.fillStyle = o.waistcoat; ellipse(g, bx, -8.6, 6.8, 7.2);
      g.fillStyle = 'rgba(255,255,255,.12)'; ellipse(g, bx - 2.2 * facing, -10.6, 2.6, 3.4);
      g.fillStyle = 'rgba(0,0,0,.22)'; g.beginPath(); g.ellipse(bx, -8.6, 6.8, 7.2, 0, -0.9, 1.4); g.fill();
      g.fillStyle = '#e8c860'; for (let i = 0; i < 4; i++) circle(g, bx + facing * 0.6, -13.4 + i * 2.8, 0.55);
      g.strokeStyle = '#e8c860'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(bx + facing * 0.6, -7.8); g.quadraticCurveTo(bx + facing * 3, -5.6, bx + facing * 5.4, -7.4); g.stroke();
      g.fillStyle = '#f2f0e8'; poly(g, [[-1.6, -17 + br], [1.6, -17 + br], [0, -14.8 + br]]); // shirt collar and a cravat
      g.fillStyle = '#8a1a2a'; poly(g, [[-0.9, -16.4 + br], [0.9, -16.4 + br], [0, -14 + br]]);
    }
    if (o.apron) { // Madam Pomfrey: a starched white apron with a bib
      g.fillStyle = '#f2eee6'; poly(g, [[-3.4, -12.6], [3.4, -12.6], [5.4, -0.8], [-5.4, -0.8]]);
      g.fillRect(-2.6, -16.4 + br, 5.2, 4.2);
      g.fillStyle = 'rgba(120,110,100,.25)'; poly(g, [[0.6, -12.6], [3.4, -12.6], [5.4, -0.8], [1.2, -0.8]]);
      g.strokeStyle = '#d8d0c4'; g.lineWidth = 0.4; line(g, -1.8, -11, -2.6, -1.4); line(g, 1.4, -11, 2.4, -1.4);
    }
    if (o.jerkin) { // Charlie: a dragon-hide jerkin over a rough shirt, belt with a heavy buckle
      g.fillStyle = '#ddd0b0'; poly(g, [[-2.8, -17 + br], [2.8, -17 + br], [1, -9], [-1, -9]]);
      g.fillStyle = '#4a2e16'; poly(g, [[-5.6, -16.8 + br], [-2.4, -16.8 + br], [-0.8, -7], [-7.6, -6.6]]); poly(g, [[5.6, -16.8 + br], [2.4, -16.8 + br], [0.8, -7], [7.6, -6.6]]);
      g.fillStyle = 'rgba(255,220,170,.12)'; for (let i = 0; i < 6; i++) ellipse(g, -5.2 + (i % 3) * 1.4, -14 + Math.floor(i / 3) * 3 + br * 0.5, 0.7, 0.5);
      g.fillStyle = '#2a1a0e'; g.fillRect(-7.8, -7.6, 15.6, 1.8); g.fillStyle = '#c8a050'; g.fillRect(-1.3, -7.9, 2.6, 2.4); g.fillStyle = '#2a1a0e'; g.fillRect(-0.6, -7.2, 1.2, 1);
    }
    g.strokeStyle = o.trim || shade(col, 0.2); g.lineWidth = 1.1; g.beginPath(); g.moveTo(-9.6, -0.6); g.quadraticCurveTo(0, 2.6, 9.6, -0.6); g.stroke(); // hem band
    g.fillStyle = 'rgba(0,0,0,.18)'; ellipse(g, 0, -17.6 + br, 3.4, 1.2);
    if (o.trim && !o.jumper && !o.waistcoat && !o.apron && !o.jerkin && !o.coat) { g.strokeStyle = o.trim; g.lineWidth = 1.2; line(g, 0, -16 + br, 0, 1.5); }
  }
  function scarf(g, sc, facing, br, flap) {
    g.fillStyle = sc[0]; g.fillRect(-5, -18 + br, 10, 3);
    g.fillStyle = sc[1]; g.fillRect(-3, -18 + br, 1.6, 3); g.fillRect(1, -18 + br, 1.6, 3);
    g.fillStyle = sc[0];
    g.beginPath(); g.moveTo(2 * facing - 1, -15 + br); g.lineTo(2 * facing + 1.6, -15 + br); g.lineTo(2 * facing + 1.6 - flap * 0.9, -8 + br); g.lineTo(2 * facing - 1 - flap * 0.9, -8 + br); g.closePath(); g.fill();
    g.fillStyle = sc[1]; g.fillRect(2 * facing - 1 - flap * 0.55, -11.5 + br, 2.6, 1.3);
  }
  function head(g, o, facing, br, hair, w1, w2) {
    const hy = -22 + br, hs = o.hairStyle;
    // hair behind the head
    if (hs === 'bushy') { // Hermione's famously bushy brown hair, down to the shoulders
      g.fillStyle = shade(hair, -0.18); ellipse(g, -facing * 0.6, hy + 4.4, 7.6, 6.2);
      g.fillStyle = hair;
      for (let i = 0; i <= 12; i++) { const a = Math.PI * 0.7 + i / 12 * Math.PI * 1.6; circle(g, Math.cos(a) * 6 - facing * 0.4, hy + 0.6 + Math.sin(a) * 5.4, 3 + (i % 3) * 0.6); }
      for (let i = 0; i < 5; i++) circle(g, -6 + i * 3, hy + 7 + (i % 2) * 1.2, 2.6);
    } else if (hs === 'pony') { // Ginny: long red hair in a swinging ponytail
      g.fillStyle = shade(hair, -0.12); ellipse(g, -facing * 1.2, hy + 1, 5.4, 5.4);
      g.fillStyle = hair; g.beginPath(); g.moveTo(-facing * 4, hy - 2.6); g.quadraticCurveTo(-facing * (9 + w2 * 0.4), hy + 1, -facing * (7.4 + w1 * 0.8), hy + 9.6);
      g.quadraticCurveTo(-facing * (6.4 + w1 * 0.5), hy + 4, -facing * 3, hy + 0.6); g.closePath(); g.fill();
      g.fillStyle = '#e8c46a'; circle(g, -facing * 4.6, hy - 1.4, 0.9);
    } else if (hs === 'bun') { g.fillStyle = hair; circle(g, -facing * 3.6, hy - 1.6, 2.6); }
    // the head
    g.fillStyle = o.skin; circle(g, 0, hy, 4.5);
    g.fillStyle = 'rgba(0,0,0,.12)'; g.beginPath(); g.arc(0, hy, 4.5, -Math.PI / 2, Math.PI / 2); g.fill();
    g.fillStyle = shade(o.skin, -0.08); circle(g, -3.6 * facing, hy + 0.6, 1.1);
    g.strokeStyle = 'rgba(255,240,215,.3)'; g.lineWidth = 0.7; g.beginPath(); g.arc(0, hy, 4.1, Math.PI * 1.08, Math.PI * 1.45); g.stroke();
    g.fillStyle = 'rgba(225,120,110,.2)'; circle(g, 2.3 * facing, hy + 1.5, 1.1);
    if (o.freckles) { g.fillStyle = 'rgba(170,90,50,.55)'; for (const [fx, fy] of [[1.4, 1], [2.4, 1.6], [3, 0.8], [-0.2, 1.4], [0.6, 2]]) circle(g, fx * facing, hy + fy, 0.28); }
    if (o.scars) { g.strokeStyle = 'rgba(160,90,80,.6)'; g.lineWidth = 0.35; line(g, -0.6 * facing, hy - 3.2, 2.8 * facing, hy + 0.6); line(g, 0.8 * facing, hy - 3.6, 3.6 * facing, hy - 0.8); }
    if (o.soot) { g.fillStyle = 'rgba(28,22,18,.5)'; ellipse(g, 2.4 * facing, hy + 1.2, 1.6, 1); ellipse(g, -0.4 * facing, hy - 2.6, 2, 0.8); ellipse(g, 3.4 * facing, hy - 1, 0.8, 1.2); }
    if (o.moustache) { // a walrus moustache
      g.fillStyle = o.moustache; g.beginPath(); g.moveTo(facing * 0.2, hy + 1.2); g.quadraticCurveTo(facing * 3.8, hy + 1.2, facing * 4.2, hy + 3.6);
      g.quadraticCurveTo(facing * 2.6, hy + 2.6, facing * 0.8, hy + 2.8); g.quadraticCurveTo(-facing * 1.4, hy + 3.4, -facing * 2.2, hy + 3.2); g.quadraticCurveTo(-facing * 1.4, hy + 1.4, facing * 0.2, hy + 1.2); g.fill();
    } else { g.fillStyle = shade(o.skin, -0.38); g.fillRect(facing > 0 ? 0.9 : -2.3, hy + 2.4, 1.4, 0.45); }
    // hair in front
    g.fillStyle = hair;
    if (hs === 'short') { g.beginPath(); g.arc(0, hy - 0.8, 4.8, Math.PI * 1.05, TAU * 0.99); g.fill(); }
    else if (hs === 'bushy') { g.beginPath(); g.arc(0, hy - 0.9, 5.3, Math.PI * 0.98, TAU * 1.0); g.fill(); for (let i = 0; i < 5; i++) circle(g, -4 + i * 2, hy - 4.6 - (i % 2) * 0.8, 1.9); circle(g, 4.4 * facing, hy + 0.6, 1.8); }
    else if (hs === 'pony') { g.beginPath(); g.arc(0, hy - 0.8, 5, Math.PI, TAU); g.fill(); g.fillRect(3.4 * facing - 1, hy - 1, 2, 3.4); }
    else if (hs === 'spiky') { // Tonks: short spikes in the colour of the moment
      g.beginPath(); g.arc(0, hy - 0.8, 4.9, Math.PI * 1.02, TAU * 0.99); g.fill();
      for (let i = 0; i < 7; i++) { const a = Math.PI * 1.05 + i / 6 * Math.PI * 0.9, bx = Math.cos(a) * 4.4, by = hy - 0.8 + Math.sin(a) * 4.4; poly(g, [[bx - 1.3, by + 0.6], [bx + Math.cos(a) * 3.2, by + Math.sin(a) * 3.2], [bx + 1.3, by + 0.6]]); }
      g.fillStyle = 'rgba(255,255,255,.25)'; circle(g, -1.4, hy - 4.2, 1.1);
    } else if (hs === 'tuft') { // Seamus: sandy hair, the fringe singed dark at the tips
      g.beginPath(); g.arc(0, hy - 0.8, 4.8, Math.PI * 1.05, TAU * 0.99); g.fill();
      poly(g, [[facing * 0.4, hy - 5], [facing * 4.6, hy - 7.2], [facing * 3.4, hy - 3.6]]);
      g.fillStyle = 'rgba(30,20,12,.6)'; poly(g, [[facing * 3.4, hy - 6.4], [facing * 4.6, hy - 7.2], [facing * 4, hy - 5.4]]); circle(g, -2 * facing, hy - 4.8, 0.9);
    } else if (hs === 'balding') { // a fringe of straw-coloured hair round a shiny dome
      circle(g, -4.2 * facing, hy - 0.2, 1.9); circle(g, 4.1 * facing, hy - 0.6, 1.5); circle(g, -3 * facing, hy + 2, 1.2);
      g.fillStyle = 'rgba(255,250,235,.45)'; ellipse(g, -0.8, hy - 3.2, 1.8, 0.9);
    } else if (hs === 'bun') { g.beginPath(); g.arc(0, hy - 0.8, 4.8, Math.PI, TAU); g.fill(); }
    if (hs && hs !== 'balding' && !o.hat) { g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 0.8; g.beginPath(); g.arc(0, hy - 0.8, 3.7, Math.PI * 1.18, Math.PI * 1.5); g.stroke(); }
    // eyes (the live layer blinks over them)
    const ey = hy + 0.3;
    g.fillStyle = '#1a1a1a'; circle(g, 1.5 * facing + 0.2, ey, 0.75); circle(g, -0.7 * facing, ey, 0.75);
    if (o.hat === 'nurse') { // a starched white cap
      g.fillStyle = '#f4f0ea'; g.beginPath(); g.ellipse(0, hy - 3.4, 5.6, 2.6, 0, Math.PI, TAU); g.fill();
      g.fillRect(-5.2, hy - 3.6, 10.4, 1.4); poly(g, [[-facing * 4, hy - 4], [-facing * 7.4, hy - 1.2], [-facing * 4.6, hy - 2]]);
      g.fillStyle = 'rgba(120,110,100,.3)'; g.fillRect(-5.2, hy - 2.4, 10.4, 0.4);
      g.fillStyle = '#a82a2a'; plus(g, 0, hy - 4.9, 0.9);
    }
  }
  // The merfolk body: grey-green skin, long wild dark-green hair, yellow eyes, ropes of pebbles round the neck
  function merBody(g, o, facing, br, tier, spec) {
    const hy = -22 + br, sk = o.skin;
    g.fillStyle = o.hair; // hair streaming down the back
    g.beginPath(); g.moveTo(-5, hy - 1); g.quadraticCurveTo(-facing * 9, hy + 6, -facing * 8, hy + 14); g.lineTo(-facing * 3, hy + 10); g.lineTo(facing * 4.6, hy - 1); g.closePath(); g.fill();
    // torso (the water line sits at y = -3; the live layer draws the water over it)
    g.fillStyle = sk; g.beginPath(); g.moveTo(-5.6, -17 + br); g.quadraticCurveTo(-7, -9, -5.4, -1); g.lineTo(5.4, -1); g.quadraticCurveTo(7, -9, 5.6, -17 + br); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.moveTo(1, -17 + br); g.quadraticCurveTo(7, -9, 5.4, -1); g.lineTo(1.6, -1); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(30,50,40,.35)'; g.lineWidth = 0.4; for (let i = 0; i < 3; i++) { line(g, -3.6, -13 + i * 1.6 + br, -1, -12.6 + i * 1.6 + br); line(g, 1, -12.6 + i * 1.6 + br, 3.6, -13 + i * 1.6 + br); }
    g.fillStyle = shade(sk, -0.22); for (let r = 0; r < 3; r++) for (let i = -2; i <= 2; i++) { g.beginPath(); g.arc(i * 2.2 + (r % 2), -6 + r * 1.8, 1.2, 0, Math.PI); g.fill(); } // scales where the tail begins
    // necklace: a rope of pebbles (level 2+: with shells)
    g.strokeStyle = '#5a5248'; g.lineWidth = 0.4; g.beginPath(); g.arc(0, -17.4 + br, 4.6, 0.25, Math.PI - 0.25); g.stroke();
    for (let i = 0; i < 7; i++) { const a = 0.3 + i / 6 * (Math.PI - 0.6); g.fillStyle = i % 2 ? '#8a8478' : '#6a6458'; circle(g, Math.cos(a) * 4.6, -17.4 + br + Math.sin(a) * 4.6, 0.7); }
    if (tier >= 2) { g.fillStyle = '#f0d8c8'; poly(g, [[-0.9, -12.6 + br], [0.9, -12.6 + br], [0, -10.8 + br]]); }
    if (tier >= 4) for (const sd of [-1, 1]) { g.fillStyle = spec === 'b' ? '#d8e8f0' : '#e8a080'; ellipse(g, sd * 5.4, -16.4 + br, 3, 1.9, sd * 0.3); g.strokeStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 3; i++) line(g, sd * 4.2 + i * sd * 0.9, -17.6 + br, sd * 4.8 + i * sd * 0.9, -15.4 + br); }
    // head
    g.fillStyle = sk; circle(g, 0, hy, 4.5);
    g.fillStyle = 'rgba(0,0,0,.14)'; g.beginPath(); g.arc(0, hy, 4.5, -Math.PI / 2, Math.PI / 2); g.fill();
    g.fillStyle = shade(sk, -0.12); poly(g, [[-3.4 * facing, hy - 0.6], [-6.4 * facing, hy - 2.4], [-3.8 * facing, hy + 1.6]]); // finned ear
    g.fillStyle = '#ffe23a'; circle(g, 1.5 * facing + 0.2, hy + 0.2, 0.9); circle(g, -0.7 * facing, hy + 0.2, 0.9);
    g.fillStyle = '#1a1a1a'; g.fillRect(1.5 * facing, hy - 0.4, 0.4, 1.2); g.fillRect(-0.7 * facing - 0.2, hy - 0.4, 0.4, 1.2);
    g.fillStyle = '#2a3a30'; g.fillRect(facing > 0 ? 0.4 : -3, hy + 2.4, 2.6, 0.6); g.fillStyle = '#d8d0b8'; g.fillRect(facing > 0 ? 0.9 : -2.4, hy + 2.4, 0.5, 0.5); g.fillRect(facing > 0 ? 1.9 : -1.4, hy + 2.4, 0.5, 0.5); // broken teeth
    g.fillStyle = o.hair; g.beginPath(); g.arc(0, hy - 0.8, 5, Math.PI * 0.95, TAU * 1.0); g.fill();
    for (let i = 0; i < 6; i++) { const a = Math.PI * 1.05 + i / 5 * Math.PI * 0.9; poly(g, [[Math.cos(a) * 4.6 - 1, hy - 0.8 + Math.sin(a) * 4.6], [Math.cos(a) * 7, hy - 0.4 + Math.sin(a) * 6.4], [Math.cos(a) * 4.6 + 1, hy - 0.8 + Math.sin(a) * 4.6]]); }
    g.strokeStyle = 'rgba(120,200,150,.3)'; g.lineWidth = 0.6; g.beginPath(); g.arc(0, hy - 0.8, 3.7, Math.PI * 1.18, Math.PI * 1.5); g.stroke();
    if (tier >= 3) { // a coral crown (A, gold-tipped) or a pearl circlet (B)
      g.fillStyle = spec === 'b' ? '#e8f0f8' : '#e86a50';
      for (let i = 0; i < (tier >= 4 ? 5 : 3); i++) { const x = -3 + i * (tier >= 4 ? 1.5 : 3); if (spec === 'b') circle(g, x, hy - 5.4, 0.9); else poly(g, [[x - 0.8, hy - 4.6], [x, hy - 7.6 - (i % 2)], [x + 0.8, hy - 4.6]]); }
      if (spec !== 'b') { g.fillStyle = '#ffd860'; circle(g, 0, hy - 7.4, 0.6); }
    }
  }

  /* ================= live layer: arms, wands, props, per-ally details ================= */
  // Blink over the baked eyes
  function blink(g, o, facing, br, time) {
    if (Math.sin(time * 0.9 + o.ph * 3) <= 0.985) return;
    const hy = -22 + br, ey = hy + 0.3;
    g.fillStyle = o.skin; circle(g, 1.5 * facing + 0.2, ey, 0.95); circle(g, -0.7 * facing, ey, 0.95);
    g.fillStyle = '#1a1a1a'; g.fillRect(1.5 * facing - 0.5, ey - 0.1, 1.4, 0.4); g.fillRect(-0.7 * facing - 0.7, ey - 0.1, 1.4, 0.4);
  }
  const ARM_OUT = { hx:0, hy:0, tx:0, ty:0, ox:0, oy:0 };
  function offArm(g, o, facing, br, wind, lunge, raise) {
    const ox = -2 * facing, oy = -14 + br;
    let hx2 = ox + facing * (1.5 + 4.5 * wind - 3.5 * lunge), hy2 = oy + 8.5 - 3.5 * wind + lunge;
    if (raise) { hx2 = ox + facing * 4.5; hy2 = oy + 3; }
    g.strokeStyle = o.bareArms ? o.skin : shade(o.robe, -0.18); g.lineWidth = 3.2; g.lineCap = 'round'; line(g, ox, oy, hx2, hy2);
    if (o.bareArms) burnScars(g, ox, oy, hx2, hy2);
    g.fillStyle = shade(o.skin, -0.1); circle(g, hx2, hy2, 1.5);
    ARM_OUT.ox = hx2; ARM_OUT.oy = hy2;
  }
  function burnScars(g, x1, y1, x2, y2) { // Charlie's burn-scarred forearms
    g.strokeStyle = 'rgba(200,110,90,.75)'; g.lineWidth = 0.7;
    for (let i = 0; i < 3; i++) { const p = 0.35 + i * 0.2, x = x1 + (x2 - x1) * p, y = y1 + (y2 - y1) * p; line(g, x - 0.8, y - 0.6, x + 0.6, y + 0.8); }
    g.fillStyle = 'rgba(230,150,130,.5)'; circle(g, x1 + (x2 - x1) * 0.6, y1 + (y2 - y1) * 0.6 + 0.4, 0.8);
  }
  function wandArm(g, k, o, t, lvl, spec, aim, cast, wind, lunge, br, facing, time, glowCol) {
    const ext = cast > 0 ? 11 + 2.5 * lunge : 9 - 2 * wind, sx = 2 * facing, sy = -14 + br;
    const aa = wind ? aim - facing * 1.6 * wind : aim;
    const hx = sx + Math.cos(aa) * ext, hy = sy + Math.sin(aa) * ext * 0.8 - 2 * wind;
    g.strokeStyle = o.bareArms ? o.skin : shade(o.robe, 0.08); g.lineWidth = 3.6; g.lineCap = 'round'; line(g, sx, sy, hx, hy);
    if (o.bareArms) { burnScars(g, sx, sy, hx, hy); if (lvl >= 3 && spec === 'a') { g.strokeStyle = '#2e5a2a'; g.lineWidth = 3.9; line(g, sx + (hx - sx) * 0.55, sy + (hy - sy) * 0.55, hx, hy); g.strokeStyle = 'rgba(160,220,140,.4)'; g.lineWidth = 0.6; line(g, sx + (hx - sx) * 0.6, sy + (hy - sy) * 0.6 - 0.8, hx, hy - 0.8); } } // dragon-hide gauntlet
    g.fillStyle = o.skin; circle(g, hx, hy, 1.7);
    const tx = hx + Math.cos(aa) * 8, ty = hy + Math.sin(aa) * 8 * 0.8;
    g.strokeStyle = '#3b2615'; g.lineWidth = 1.3; line(g, hx, hy, tx, ty);
    if (k === 'ron' && lvl < 3) { g.strokeStyle = '#f0ece0'; g.lineWidth = 1.9; const mx = hx + (tx - hx) * 0.55, my = hy + (ty - hy) * 0.55; line(g, mx - Math.cos(aa) * 0.7, my - Math.sin(aa) * 0.6, mx + Math.cos(aa) * 0.7, my + Math.sin(aa) * 0.6); } // the Spellotaped wand
    if (cast > 0 && glowCol) { glow(g, tx, ty, 10 + 3 * lunge, glowCol, Math.min(1, cast * 4)); g.fillStyle = '#fff'; circle(g, tx, ty, 1.5); }
    else if (wind > 0 && glowCol) {
      glow(g, tx, ty, 4 + wind * 9, glowCol, 0.4 + wind * 0.6);
      g.strokeStyle = glowCol; g.lineWidth = 0.7; g.globalAlpha = wind;
      for (let i = 0; i < 3; i++) { const an = time * 9 + i * 2.1, rr = 7 * (1 - wind) + 2; line(g, tx + Math.cos(an) * rr, ty + Math.sin(an) * rr, tx + Math.cos(an) * (rr - 2), ty + Math.sin(an) * (rr - 2)); }
      g.globalAlpha = 1;
    } else if (glowCol) glow(g, tx, ty, 3.5 + (lvl >= 4 ? 1.5 : 0), glowCol, 0.35 + Math.sin(time * 3 + o.ph) * 0.15 + (lvl >= 4 ? 0.2 : 0));
    ARM_OUT.hx = hx; ARM_OUT.hy = hy; ARM_OUT.tx = tx; ARM_OUT.ty = ty;
  }
  // Tiny bat: 4 baked wing frames (sprite 24x14 px = 12x7 world units)
  function batSprite(f) {
    return spr('a3bat' + f, 24, 14, g => {
      g.scale(2, 2); g.translate(6, 3.5);
      const up = [-3, -1, 1.6, -0.5][f];
      g.fillStyle = '#2a2034';
      for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(sd * 1, -0.2); g.lineTo(sd * 3.4, up - 0.4); g.lineTo(sd * 5.6, up + 0.6); g.lineTo(sd * 4.4, up * 0.3 + 1.6); g.lineTo(sd * 3, up * 0.2 + 0.9); g.lineTo(sd * 1.8, 1.4); g.closePath(); g.fill(); }
      g.fillStyle = '#3a2e48'; ellipse(g, 0, 0.4, 1.3, 1.6); poly(g, [[-1, -0.8], [-0.7, -2.2], [-0.2, -0.9]]); poly(g, [[1, -0.8], [0.7, -2.2], [0.2, -0.9]]);
      g.fillStyle = '#ff5a4a'; g.fillRect(-0.7, -0.2, 0.5, 0.5); g.fillRect(0.2, -0.2, 0.5, 0.5);
    });
  }
  function drawBat(g, x, y, s, time, seed) { const f = Math.floor(time * 22 + seed * 3) & 3; g.drawImage(batSprite(f), x - 6 * s, y - 3.5 * s, 12 * s, 7 * s); }
  // The silver wolf (Lupin's Patronus): 4 baked run frames, 1 sit frame (sprite 30x20 units at 3 px)
  function wolfSprite(f) {
    return spr('a3wolf' + f, 30 * R, 20 * R, g => {
      g.scale(R, R); g.translate(14, 17);
      const run = f < 4, ph = f * Math.PI / 2, st = run ? Math.sin(ph) : 0;
      g.fillStyle = 'rgba(214,234,255,.9)'; g.strokeStyle = 'rgba(214,234,255,.9)'; g.lineCap = 'round';
      if (run) {
        g.lineWidth = 1.6; line(g, -5, -6, -7 - st * 3.5, -1 + Math.abs(st) * -0.5); line(g, -3.4, -6, -2 + st * 3, -0.6); line(g, 4.6, -6.4, 7 + st * 3, -1); line(g, 3, -6.4, 1.8 - st * 3, -0.6);
        ellipse(g, 0, -8.4 + Math.abs(st) * 0.8, 7.4, 3.3, -0.04);
        g.beginPath(); g.moveTo(-6.6, -9); g.quadraticCurveTo(-11, -10 - st, -13.4, -8 + st); g.quadraticCurveTo(-10, -8, -6.4, -7.4); g.fill(); // tail streaming
        g.beginPath(); g.moveTo(5, -10.4); g.lineTo(8.6, -13); g.lineTo(12.6, -11.6); g.lineTo(13.4, -10); g.lineTo(9.6, -9.2); g.lineTo(6, -7.4); g.closePath(); g.fill(); // head and snout
        poly(g, [[8.4, -12.4], [8.8, -15.2], [10, -12.6]]);
      } else { // sitting, head raised (beside Lupin)
        g.lineWidth = 1.6; line(g, 3, -6, 3.4, 0); line(g, 4.6, -6, 5.2, 0);
        ellipse(g, 0, -4, 5.4, 3.6); ellipse(g, 3.4, -8, 2.6, 4.6, 0.3);
        g.beginPath(); g.moveTo(-4.8, -3); g.quadraticCurveTo(-9, -1, -8, 0.6); g.quadraticCurveTo(-6, -0.4, -4.2, -1.6); g.fill();
        g.beginPath(); g.moveTo(3, -11); g.lineTo(5.4, -14.4); g.lineTo(9.6, -13.8); g.lineTo(10.4, -12.6); g.lineTo(6.6, -11.4); g.lineTo(5.6, -9); g.closePath(); g.fill();
        poly(g, [[4.6, -14], [4.8, -16.8], [6, -14.4]]);
      }
      g.fillStyle = '#ffffff'; if (run) circle(g, 10.4, -11.6, 0.45); else circle(g, 7.2, -13.4, 0.45);
    });
  }
  function drawWolf(g, x, y, s, frame, power, time) {
    const k = 0.6 + power * 0.4;
    g.save(); g.globalCompositeOperation = 'lighter';
    glow(g, x, y - 8 * s, 14 * s * (0.8 + power * 0.5), 'rgba(170,215,255,.7)', 0.35 + power * 0.4);
    g.globalAlpha *= 0.55 + 0.25 * k + 0.08 * Math.sin(time * 3);
    g.drawImage(wolfSprite(frame), x - 14 * s, y - 17 * s, 30 * s, 20 * s);
    g.restore();
  }
  // Chess pieces (Ron's wizard chess): black polished stone; baked per (type, crack level)
  const PIECE_H = { pawn:22, cknight:28, queen:34, rook:28 };
  function pieceSprite(type, crack) {
    return spr('a3pc' + type + crack, 28 * R, 42 * R, g => {
      g.scale(R, R); g.translate(14, 38);
      const D = '#26232c', M = '#3c3846', L = '#6a6478', H = 'rgba(210,205,230,.55)';
      g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, 0.6, 0.6, 9, 2.8);
      g.fillStyle = D; ellipse(g, 0, -0.6, 8.2, 2.8); g.fillRect(-8.2, -3, 16.4, 2.4); g.fillStyle = M; ellipse(g, 0, -3, 8.2, 2.8);
      g.fillStyle = D; ellipse(g, 0, -4.2, 6.4, 2.2); g.fillStyle = M; ellipse(g, 0, -5, 6, 2);
      if (type === 'pawn') {
        g.fillStyle = M; poly(g, [[-4.2, -5], [4.2, -5], [2, -14], [-2, -14]]);
        g.fillStyle = D; ellipse(g, 0, -14.2, 4, 1.4); g.fillStyle = M; circle(g, 0, -18.4, 4.2);
        g.fillStyle = H; ellipse(g, -1.6, -19.8, 1.4, 1); g.fillRect(-3, -12, 0.8, 6);
      } else if (type === 'rook') {
        g.fillStyle = M; poly(g, [[-5, -5], [5, -5], [4.2, -20], [-4.2, -20]]);
        g.fillStyle = D; g.fillRect(-5.4, -23, 10.8, 3.4);
        for (let i = 0; i < 3; i++) g.fillRect(-5.4 + i * 4, -26, 2.8, 3.2);
        g.fillStyle = H; g.fillRect(-3.6, -19, 0.9, 13); g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(-1, -16, 2, 3);
      } else if (type === 'queen') {
        g.fillStyle = M; poly(g, [[-5, -5], [5, -5], [2.6, -22], [-2.6, -22]]);
        g.fillStyle = D; ellipse(g, 0, -22, 4.4, 1.5); g.fillStyle = M; poly(g, [[-4.6, -22], [4.6, -22], [3.4, -27], [-3.4, -27]]);
        g.fillStyle = D; for (let i = 0; i < 5; i++) { const x = -3.6 + i * 1.8; poly(g, [[x - 0.8, -27], [x, -30.4], [x + 0.8, -27]]); circle(g, x, -30.6, 0.6); }
        g.fillStyle = M; circle(g, 0, -32, 1.4);
        g.fillStyle = H; g.fillRect(-3.4, -20, 0.8, 14); ellipse(g, -1.4, -25.6, 1, 0.6);
      } else { // the knight: a horse's head
        g.fillStyle = M; poly(g, [[-4.6, -5], [4.6, -5], [3.4, -10], [-3.4, -10]]);
        g.beginPath(); g.moveTo(-3.6, -10); g.quadraticCurveTo(-5.4, -18, -2.4, -24); g.lineTo(0, -26.4); g.lineTo(1.4, -24.2); g.quadraticCurveTo(5.4, -22, 7.6, -17);
        g.lineTo(6.8, -14.4); g.lineTo(3, -15.6); g.quadraticCurveTo(2, -13, 3.6, -10); g.closePath(); g.fill();
        g.fillStyle = D; for (let i = 0; i < 5; i++) poly(g, [[-3.4 - i * 0.2, -12 - i * 2.6], [-5.6 - i * 0.2, -13 - i * 2.6], [-3.6 - i * 0.2, -14.4 - i * 2.6]]);
        g.fillStyle = H; g.beginPath(); g.moveTo(-1.6, -23); g.quadraticCurveTo(2.6, -21.6, 5.4, -17.6); g.lineTo(4.8, -17.2); g.quadraticCurveTo(2, -20.6, -1.6, -22); g.fill();
        g.fillStyle = '#ffd860'; circle(g, 2, -20, 0.7); // a glinting eye: the pieces are alive
      }
      g.strokeStyle = 'rgba(180,170,210,.35)'; g.lineWidth = 0.5; g.beginPath(); g.ellipse(0, -3, 8.2, 2.8, 0, 0.2, Math.PI - 0.2); g.stroke();
      if (crack) { // cracks in a lighter grey as the piece takes damage
        g.strokeStyle = 'rgba(200,195,215,.8)'; g.lineWidth = 0.45; const h = PIECE_H[type];
        line(g, -1, -h * 0.85, 1, -h * 0.6); line(g, 1, -h * 0.6, -0.6, -h * 0.4); line(g, 1, -h * 0.6, 2.6, -h * 0.5);
        if (crack > 1) { line(g, -3, -h * 0.35, -1, -h * 0.2); line(g, -1, -h * 0.2, -2, -4); line(g, 2.4, -h * 0.3, 3.6, -h * 0.15); g.fillStyle = 'rgba(0,0,0,.6)'; poly(g, [[2, -h * 0.75], [3.4, -h * 0.7], [2.6, -h * 0.6]]); }
      }
    });
  }
  function drawPieceAt(g, type, crack, x, y, s, rot) {
    g.save(); g.translate(x, y); if (rot) g.rotate(rot); g.drawImage(pieceSprite(type, crack), -14 * s, -38 * s, 28 * s, 42 * s); g.restore();
  }
  function potionBottle(g, x, y, col, s) { // a small round flask with a cork
    g.fillStyle = 'rgba(210,230,250,.5)'; circle(g, x, y, 1.9 * s); g.fillRect(x - 0.6 * s, y - 3.4 * s, 1.2 * s, 1.8 * s);
    g.fillStyle = col; g.beginPath(); g.arc(x, y + 0.2 * s, 1.6 * s, -0.2, Math.PI + 0.2); g.fill();
    g.fillStyle = '#8a5a30'; g.fillRect(x - 0.7 * s, y - 4 * s, 1.4 * s, 0.9 * s);
    g.fillStyle = 'rgba(255,255,255,.6)'; circle(g, x - 0.7 * s, y - 0.6 * s, 0.45 * s);
  }

  // The tower figure. Called by js/art.js drawTowerBody inside its transform (feet at 0,0, FS applied, facing via aim).
  // pose = { wind, tier, spec, house } exactly as drawTowerBody builds it.
  function drawFigure(g, t, time, aim, cast, wind, idle, pose) {
    const k = t.k, o = LOOK[k]; if (!o) return;
    const lvl = Math.min(4, pose && pose.tier || t.lvl || 1), spec = lvl >= 3 ? (t.spec || '') : '';
    const pal = pose && pose.house, facing = Math.cos(aim) >= 0 ? 1 : -1;
    const ph = o.ph + (t.x || 0) * 0.013;
    const fi = ((Math.floor((time * 2.2 + ph) / TAU * 4) % 4) + 4) % 4, br = BR4[fi];
    const lunge = cast > 0 ? Math.max(0, (cast - 0.18) / 0.12) : 0;
    let hairCol = o.hair;
    if (k === 'tonks') hairCol = tonksHair(t, time, cast, wind);
    let glowCol = o.glow;
    if (k === 'hermione') glowCol = cast > 0 ? HERM_COL[hermioneSpell(t)] : hermNext(t).c;
    else if (k === 'ginny' && spec === 'b') glowCol = '#9fd8ff';
    else if (k === 'lupin' && spec === 'b') glowCol = '#ff6a4a';
    else if (k === 'pomfrey' && spec === 'b') glowCol = '#cfe8ff';
    g.save();
    if (o.wide) g.scale(o.wide, 1);
    if (wind || lunge) g.rotate(facing * (-0.08 * wind + 0.07 * lunge));
    const power = Math.min(1, cast * 3 + wind);
    if (o.custom === 'merfolk') { drawMerfolk(g, t, o, lvl, spec, pal, facing, fi, br, aim, cast, wind, lunge, time, idle); g.restore(); return; }
    // behind the figure
    if (k === 'lupin') drawWolf(g, -13, 2, spec === 'a' ? 0.82 : 0.68, 4, power, time);
    if (k === 'lumpsluck' && (spec === 'a' || lvl >= 4)) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 0, -1, 15, 'rgba(255,215,90,.75)', 0.32 + 0.1 * Math.sin(time * 2.4 + ph)); g.restore(); }
    g.save(); g.scale(o.s, o.s);
    offArm(g, o, facing, br, wind, lunge, false);
    g.restore();
    const bs = bodySprite(k, o, lvl, spec, facing, fi, hairCol, pal);
    if (k === 'tonks' && spec === 'b') { g.save(); g.globalAlpha *= 0.22; g.drawImage(bs, -BOX_OX - 2.2 + Math.sin(time * 3) * 1.4, -BOX_OY, BOX_W, BOX_H); g.restore(); } // the disguise shimmer
    g.drawImage(bs, -BOX_OX, -BOX_OY, BOX_W, BOX_H);
    g.save(); g.scale(o.s, o.s);
    blink(g, o, facing, br, time);
    // off-hand props (drawn over the body, at the hand)
    const ox = ARM_OUT.ox, oy = ARM_OUT.oy;
    if (k === 'hermione' && (idle || !t.alert)) { g.fillStyle = '#7a1f1f'; g.fillRect(ox - 2.4, oy - 3, 4.4, 5.4); g.fillStyle = '#efe4cf'; g.fillRect(ox + 1.8 * facing - (facing > 0 ? 0 : 0.6), oy - 2.6, 0.6, 4.6); g.fillStyle = '#d9a520'; g.fillRect(ox - 2.4, oy - 1, 4.4, 0.5); }
    else if (k === 'lumpsluck') { if (idle) { g.fillStyle = '#ffd860'; g.fillRect(ox - 1.2, oy - 2.6, 2.4, 2.4); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(ox - 1, oy - 2.4, 0.8, 0.8); } else potionBottle(g, ox, oy - 1.4, POTIONS[POT_ROT[((t.shotN || 0) % 3 + 3) % 3]].c, 0.9); }
    else if (k === 'pomfrey') { g.fillStyle = '#f4f0ea'; ellipse(g, ox, oy - 1, 1.6, 1.9); g.strokeStyle = '#f4f0ea'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(ox + 0.6, oy); g.quadraticCurveTo(ox + 2, oy + 3, ox + 1 + Math.sin(time * 4) * 1.4, oy + 5); g.stroke(); }
    else if (k === 'lupin' && idle) { g.fillStyle = '#5a3418'; g.fillRect(ox - 1.6, oy - 2.6, 3.2, 3.8); g.fillStyle = '#d8d8e0'; g.fillRect(ox - 1.6, oy - 0.2, 3.2, 1.4); } // a bar of Honeydukes chocolate
    else if (k === 'charlie' && idle) { g.fillStyle = '#6a5a48'; ellipse(g, ox, oy - 1.6, 1.9, 2.5); g.fillStyle = '#3a3026'; for (let i = 0; i < 4; i++) circle(g, ox - 0.8 + (i % 2) * 1.4, oy - 2.6 + i * 0.7, 0.35); g.save(); g.globalCompositeOperation = 'lighter'; glow(g, ox, oy - 1.6, 4, 'rgba(255,120,40,.8)', 0.3 + 0.2 * Math.sin(time * 5)); g.restore(); } // a dragon egg
    else if (k === 'ron' && lvl >= 3 && !idle) { g.save(); g.scale(1 / o.s, 1 / o.s); drawPieceAt(g, spec === 'b' ? 'queen' : 'cknight', 0, ox * o.s, (oy + 1.2) * o.s, 0.24, 0); g.restore(); }
    else if (k === 'ron' && idle) { g.fillStyle = '#8a7a6a'; ellipse(g, 3.6 * facing, -9.4 + br, 1.6, 1.1); g.fillStyle = '#e8b0a8'; circle(g, 4.8 * facing, -9.8 + br, 0.5); g.fillStyle = '#111'; circle(g, 4.2 * facing, -10 + br, 0.3); } // Scabbers peeking out of a pocket
    // chest details by level / spec
    if (k === 'hermione' && spec === 'a') { g.fillStyle = '#e8c46a'; circle(g, 0.4 * facing, -13.8 + br, 1); g.fillStyle = '#fff6d0'; g.fillRect(0.4 * facing - 0.3, -14.4 + br, 0.6, 1.2); if (Math.sin(time * 2 + ph) > 0.8) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 0.4 * facing, -13.8 + br, 3.4, 'rgba(255,230,140,.9)', 0.8); g.restore(); } } // the Time-Turner
    if (k === 'tonks' && spec === 'a') { g.fillStyle = '#e8c46a'; star(g, -2.6 * facing, -13.2 + br, 1, 0); }
    if (k === 'lumpsluck' && spec === 'b') potionBottle(g, -4 * facing, -7.2, POTIONS.eloHalal.c, 0.7);
    if (k === 'charlie' && spec === 'b') { g.strokeStyle = '#a88a5a'; g.lineWidth = 0.8; for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(-2.4 * facing, -12 + br, 3 - i * 0.4, 1.4, facing * 0.6, 0, TAU); g.stroke(); } }
    wandArm(g, k, o, t, lvl, spec, aim, cast, wind, lunge, br, facing, time, glowCol);
    g.restore();
    // live extras over everything
    if (k === 'ginny') { // bats on the wing round her head
      const n = lvl >= 3 && spec === 'a' ? 3 : lvl >= 2 ? 2 : 1;
      for (let i = 0; i < n; i++) { const a = time * (2.2 + i * 0.3) + i * TAU / n + ph, r = 9 + i * 1.5; drawBat(g, Math.cos(a) * r, -27 + Math.sin(a * 1.3) * 3 - (cast > 0 ? 4 : 0), 0.62, time, i + ph); }
    }
    if (k === 'hermione' && spec === 'b') { g.save(); g.globalCompositeOperation = 'lighter'; const a = time * 2.4 + ph; g.strokeStyle = 'rgba(214,168,255,.7)'; g.lineWidth = 0.7; g.beginPath(); for (let i = 0; i < 14; i++) { const an = a + i * 0.45, rr = 1 + i * 0.22; g.lineTo(Math.cos(a) * 9 + Math.cos(an) * rr, -28 + Math.sin(an) * rr * 0.7); } g.stroke(); g.restore(); } // a Confundo swirl
    if (k === 'tonks' && ((time * 0.3125 + (t.x || 0) * 0.01) % 1) < 0.05 && !(cast > 0)) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = '#fff'; for (let i = 0; i < 3; i++) star(g, -3 + i * 3, -30 - (i % 2) * 2, 1.1, time * 8 + i); g.restore(); } // the hair just changed
    if (k === 'seamus' && cast > 0 && cast < 0.22) { const p = 1 - cast / 0.22, tx = ARM_OUT.tx * o.s, ty = ARM_OUT.ty * o.s; g.fillStyle = `rgba(70,62,58,${(0.5 * (1 - p)).toFixed(3)})`; circle(g, tx + p * 2, ty - p * 6, 1.5 + p * 3); circle(g, tx - p * 2, ty - p * 9, 1 + p * 2.4); }
    if (k === 'seamus' && idle && Math.sin(time * 5 + ph) > 0.93) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = '#ffb040'; star(g, ARM_OUT.tx * o.s, ARM_OUT.ty * o.s, 1.4, time * 10); g.restore(); } // the wand sputters
    if (k === 'lumpsluck' && (spec === 'a' || lvl >= 4)) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = '#ffe9a0'; for (let i = 0; i < 3; i++) { const a = time * 1.4 + i * TAU / 3; star(g, Math.cos(a) * 12, -4 + Math.sin(a) * 4, 1.2, a); } g.restore(); }
    g.restore();
  }
  // Tonks's hair: a new colour every few seconds, fiery orange-red while she fights
  const TONKS_HAIR = ['#ff5ab0', '#a05aff', '#3ac8ff', '#7ae05a', '#ffd23a'];
  function tonksHair(t, time, cast, wind) {
    if (cast > 0 || wind > 0) return '#ff5a2a';
    return TONKS_HAIR[Math.floor(time * 0.3125 + (t.x || 0) * 0.01) % TONKS_HAIR.length];
  }
  // The merfolk tower: a stone basin of lake water, the merperson rising out of it with a trident
  function drawMerfolk(g, t, o, lvl, spec, pal, facing, fi, br, aim, cast, wind, lunge, time, idle) {
    // the tail flicks out of the water behind
    const fl = Math.sin(time * 2.6 + o.ph) * 0.35 + (cast > 0 ? 0.4 : 0);
    g.save(); g.translate(-facing * 7, -1); g.rotate(-facing * (0.5 + fl));
    g.fillStyle = shade(o.skin, -0.25); g.beginPath(); g.moveTo(-1.6, 0); g.quadraticCurveTo(-2, -6, 0, -9); g.lineTo(1.4, -9); g.quadraticCurveTo(2.2, -5, 1.6, 0); g.closePath(); g.fill();
    g.fillStyle = shade(o.skin, -0.1); poly(g, [[0.6, -8.6], [-3.6, -13.4], [0.8, -10.4], [4.8, -13.2]]);
    g.restore();
    // water: dark pool, live ripples
    g.fillStyle = '#16404a'; ellipse(g, 0, -2, 11.6, 3.6);
    g.strokeStyle = 'rgba(160,230,240,.45)'; g.lineWidth = 0.6;
    for (let i = 0; i < 2; i++) { const p = (time * 0.6 + i * 0.5) % 1; g.globalAlpha = 1 - p; ringE(g, 0, -2, 4 + p * 7, 1.3 + p * 2.2); }
    g.globalAlpha = 1;
    const bob = Math.sin(time * 1.8 + o.ph) * 0.6;
    g.save(); g.translate(0, bob);
    g.save(); g.scale(o.s, o.s);
    // the off arm rests on the rim / balances
    const ox = -2 * facing, oy = -14 + br, hx2 = ox - facing * 3.6, hy2 = oy + 9 - 2 * wind;
    g.strokeStyle = shade(o.skin, -0.12); g.lineWidth = 3; g.lineCap = 'round'; line(g, ox, oy, hx2, hy2);
    g.restore();
    g.drawImage(bodySprite('sellok', o, lvl, spec, facing, fi, o.hair, pal), -BOX_OX, -BOX_OY, BOX_W, BOX_H);
    g.save(); g.scale(o.s, o.s);
    // the trident arm: drawn back over the shoulder in the wind-up, thrown forward on the cast
    const sx = 2 * facing, sy = -14 + br, aa = wind ? aim - facing * 1.9 * wind : aim, ext = cast > 0 ? 9 + 3 * lunge : 7 - 2 * wind;
    const hx = sx + Math.cos(aa) * ext, hy = sy + Math.sin(aa) * ext * 0.8 - 3 * wind;
    g.strokeStyle = o.skin; g.lineWidth = 3.4; line(g, sx, sy, hx, hy);
    g.fillStyle = o.skin; circle(g, hx, hy, 1.6);
    const thrown = cast > 0.05 && cast < 0.26; // the trident has just left the hand (the shot carries it)
    if (!thrown) {
      const ca = Math.cos(aa), sa = Math.sin(aa) * 0.8, bx = hx - ca * 9, by = hy - sa * 9, tx2 = hx + ca * 11, ty2 = hy + sa * 11;
      g.strokeStyle = spec === 'a' ? '#c8a050' : '#8a8478'; g.lineWidth = 1.1; line(g, bx, by, tx2, ty2);
      const px = -sa, py = ca; g.strokeStyle = spec === 'b' ? '#e8f0f8' : '#c8c0b0'; g.lineWidth = 0.8;
      line(g, tx2 - px * 2.2, ty2 - py * 2.2, tx2 + px * 2.2, ty2 + py * 2.2);
      for (const sd of [-1, 0, 1]) line(g, tx2 + px * 2.2 * sd, ty2 + py * 2.2 * sd, tx2 + px * 2.2 * sd + ca * 3, ty2 + py * 2.2 * sd + sa * 3);
      if (wind > 0 || lvl >= 4) glow(g, tx2 + ca * 2, ty2 + sa * 2, 3 + wind * 7, 'rgba(140,230,210,.8)', 0.3 + wind * 0.6);
    }
    g.restore();
    g.restore();
    // the water line in front submerges the lower body
    g.fillStyle = 'rgba(22,64,74,.92)'; g.beginPath(); g.ellipse(0, -2, 11.6, 3.6, 0, 0, Math.PI); g.lineTo(-11.6, -2.6); g.quadraticCurveTo(0, -4.4 + Math.sin(time * 3) * 0.4, 11.6, -2.6); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(190,240,250,.55)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-6, -3.2); g.quadraticCurveTo(0, -4.4 + Math.sin(time * 3) * 0.4, 6, -3.2); g.stroke();
    if (cast > 0) { g.fillStyle = 'rgba(200,245,255,.8)'; for (let i = 0; i < 4; i++) circle(g, -4 + i * 2.6, -4 - Math.sin(cast * 10 + i) * 2.4, 0.6); }
  }

  // World position of the wand tip / trident head (projectiles start there); lift = js/art.js liftOf(t)
  function tip(t, lift) {
    const o = LOOK[t.k] || LOOK.hermione, s = o.s, a = t.aim == null ? -0.4 : t.aim, facing = Math.cos(a) >= 0 ? 1 : -1, w = o.wide || 1;
    const ext = o.custom === 'merfolk' ? 18 : 19;
    return { x:t.x + (2 * facing + Math.cos(a) * ext) * s * w * FS, y:t.y + 8 + (lift || 0) + (-14 + Math.sin(a) * ext * 0.8) * s * FS };
  }

  /* ================= portraits (UNITUI cards, the "új" card, the bestiary): same contract as ART.portrait ================= */
  const portraits = {};
  function portrait(k, size) {
    size = size || 64;
    const key = k + size;
    if (portraits[key]) return portraits[key];
    const c = mk(size, size), g = c.getContext('2d');
    const bg = g.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2); // once per portrait
    bg.addColorStop(0, '#3a2e20'); bg.addColorStop(1, '#1a140d');
    g.fillStyle = bg; g.fillRect(0, 0, size, size);
    const L = k === 'lumpsluck' || k === 'ron' || k === 'charlie' ? 68 : 64, sc = size / L;
    g.save(); g.scale(sc, sc);
    const x = L / 2, y = L - 26;
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, x + 2, y + 13, 20, 7); // the level-1 stone disc
    g.fillStyle = '#4c4840'; ellipse(g, x, y + 11, 18, 8); g.fillStyle = '#6e695e'; ellipse(g, x, y + 9, 18, 8); g.fillStyle = '#857f72'; ellipse(g, x, y + 8, 15, 6);
    const t = { k, x, y, lvl:1, aim:-0.5, cast:0.15, shotN:0, alert:true };
    g.translate(x, y + 8); g.scale(FS, FS);
    drawFigure(g, t, 0.4, -0.5, 0.15, 0, false, { wind:0, tier:1, spec:'', house:HOUSE_PAL[HOUSE_OF[k]] || null });
    g.restore();
    portraits[key] = c.toDataURL();
    return portraits[key];
  }

  /* ================= projectiles ================= */
  const sprStupor = () => spr('a3stup', 30, 12, g => {
    g.fillStyle = 'rgba(255,70,50,.35)'; ellipse(g, 15, 6, 14, 5);
    g.fillStyle = 'rgba(255,130,110,.75)'; ellipse(g, 19, 6, 9, 3);
    g.fillStyle = '#fff'; ellipse(g, 23, 6, 4.4, 1.9);
  });
  const sprHeavy = () => spr('a3heavy', 40, 18, g => { // Charlie's dragon-stunning spell: thicker, with a white-hot head
    g.fillStyle = 'rgba(255,60,40,.3)'; ellipse(g, 20, 9, 19, 8);
    g.fillStyle = 'rgba(255,110,80,.7)'; ellipse(g, 26, 9, 12, 5);
    g.fillStyle = '#ffe8e0'; ellipse(g, 31, 9, 6.4, 3); g.fillStyle = '#fff'; circle(g, 33, 9, 2);
  });
  const sprFire = () => spr('a3fire', 26, 16, g => {
    g.fillStyle = 'rgba(255,90,30,.5)'; g.beginPath(); g.moveTo(0, 8); g.quadraticCurveTo(10, 0, 18, 3); g.quadraticCurveTo(26, 8, 18, 13); g.quadraticCurveTo(10, 16, 0, 8); g.fill();
    g.fillStyle = 'rgba(255,180,60,.95)'; g.beginPath(); g.moveTo(7, 8); g.quadraticCurveTo(12, 4, 18, 5); g.quadraticCurveTo(22, 8, 18, 11); g.quadraticCurveTo(12, 12, 7, 8); g.fill();
    g.fillStyle = '#fff4d0'; circle(g, 17.5, 8, 2.6);
  });
  const sprIce = () => spr('a3ice', 22, 12, g => { // Petrificus: a faceted shard of blue ice
    g.fillStyle = 'rgba(160,210,255,.45)'; ellipse(g, 9, 6, 9, 4);
    g.fillStyle = '#cfe9ff'; poly(g, [[2, 6], [11, 1.6], [21, 6], [11, 10.4]]);
    g.fillStyle = '#ffffff'; poly(g, [[6, 5.4], [11, 2.4], [17, 5.4]]);
    g.fillStyle = '#8ac0ec'; poly(g, [[6, 6.6], [17, 6.6], [11, 9.6]]);
  });
  const sprTrident = () => spr('a3tri', 38, 14, g => {
    g.fillStyle = '#8a8478'; g.fillRect(0, 6.2, 28, 1.6);
    g.fillStyle = '#d8d0c0'; g.fillRect(26, 2, 1.6, 10);
    for (const y of [2, 7, 12]) poly(g, [[27, y - 0.9], [37, y], [27, y + 0.9]]);
    g.fillStyle = '#5a5248'; g.fillRect(2, 5.6, 4, 2.8);
  });
  const bottleSpr = key => spr('a3bot' + key, 16, 22, g => { g.scale(2, 2); potionBottle(g, 4, 6.4, (POTIONS[key] || POTIONS.eloHalal).c, 1); });
  const LOOK_SHOT = { htriple:'hermione', bats:'ginny', wolf:'lupin', tbeam:'tonks', sblast:'seamus', potion:'lumpsluck', trident:'sellok', cstun:'charlie', heal:'pomfrey', xreducto:'xreducto' };
  function trailGlow(g, s, col, base, k) { const tr = s.trail || []; for (let i = 1; i < tr.length; i++) glow(g, tr[i].x, tr[i].y, base + i * 0.7, col, i / tr.length * k); }
  const SHOT_DRAW = {
    hermione(g, s, time) {
      const sp = s.spell || 'stupor', ang = shotAng(s);
      const col = sp === 'incendio' ? 'rgba(255,140,50,.85)' : sp === 'petrificus' ? 'rgba(170,215,255,.85)' : 'rgba(255,80,60,.85)';
      g.save(); g.globalCompositeOperation = 'lighter';
      trailGlow(g, s, col, 2.5, 0.55); glow(g, s.x, s.y, 12, col, 0.9);
      if (sp === 'stupor') {
        g.save(); g.translate(s.x, s.y); g.rotate(ang); g.drawImage(sprStupor(), -24, -6); g.restore();
        g.strokeStyle = 'rgba(255,170,160,.9)'; g.lineWidth = 0.9;
        for (let k = 0; k < 2; k++) { let px = s.x, py = s.y; const a0 = Math.random() * TAU; g.beginPath(); g.moveTo(px, py); for (let j = 0; j < 3; j++) { px += Math.cos(a0 + (Math.random() - 0.5) * 1.6) * 3; py += Math.sin(a0 + (Math.random() - 0.5) * 1.6) * 3; g.lineTo(px, py); } g.stroke(); }
      } else if (sp === 'incendio') {
        g.translate(s.x, s.y); g.rotate(ang + Math.sin(time * 40) * 0.05); g.drawImage(sprFire(), -18, -8);
      }
      g.restore();
      if (sp === 'petrificus') {
        g.save(); g.translate(s.x, s.y); g.rotate(ang); g.drawImage(sprIce(), -13, -6); g.restore();
        g.fillStyle = 'rgba(230,245,255,.9)'; for (let i = 0; i < 3; i++) { const a = time * 9 + i * 2.1; star(g, s.x + Math.cos(a) * 6, s.y + Math.sin(a) * 4, 1.2, a); }
      }
    },
    ginny(g, s, time) { // the Bat-Bogey Hex: a flock of bats with a sickly green glow
      const ang = shotAng(s), ca = Math.cos(ang), sa = Math.sin(ang), n = s.n || 4;
      if (s.seed == null) s.seed = Math.random() * 10;
      g.save(); g.globalCompositeOperation = 'lighter'; glow(g, s.x, s.y, 11, 'rgba(160,230,90,.7)', 0.55); g.restore();
      for (let i = 0; i < n; i++) {
        const lag = i * 5, w = Math.sin(time * 10 + i * 2.2 + s.seed) * (2 + i * 0.8);
        drawBat(g, s.x - ca * lag - sa * w, s.y - sa * lag + ca * w - Math.abs(Math.sin(time * 7 + i)) * 2, 0.8 - i * 0.05, time, i + s.seed);
      }
    },
    lupin(g, s, time) { // the silver wolf bounding at the target
      const ang = shotAng(s), dir = Math.cos(ang) >= 0 ? 1 : -1;
      g.save(); g.globalCompositeOperation = 'lighter'; trailGlow(g, s, 'rgba(200,230,255,.8)', 3, 0.45); g.restore();
      g.save(); g.translate(s.x, s.y + 6); g.scale(dir, 1); drawWolf(g, 0, 0, 0.8, Math.floor(time * 14 + (s.seed || 0)) & 3, 0.8, time); g.restore();
    },
    tonks(g, s) { // the marking curse: a fast pink-violet lance
      const tr = s.trail || [], t0 = tr.length ? tr[0] : s, ang = shotAng(s);
      g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      g.strokeStyle = 'rgba(255,110,210,.55)'; g.lineWidth = 4; line(g, t0.x, t0.y, s.x, s.y);
      g.strokeStyle = 'rgba(255,230,250,.95)'; g.lineWidth = 1.3; line(g, t0.x, t0.y, s.x, s.y);
      glow(g, s.x, s.y, 12, 'rgba(255,120,210,.9)', 0.9);
      g.translate(s.x, s.y); g.rotate(ang); g.fillStyle = '#fff'; poly(g, [[5, 0], [0, -2.2], [-3, 0], [0, 2.2]]);
      g.restore();
    },
    seamus(g, s, time) { // an unstable fizzing charm that wobbles on its way
      const big = s.big ? 1.5 : 1, j = Math.sin(time * 37 + (s.seed || 0)) * 1.6;
      g.save(); g.globalCompositeOperation = 'lighter';
      trailGlow(g, s, 'rgba(255,150,50,.85)', 2, 0.6);
      glow(g, s.x + j, s.y - j * 0.5, 11 * big, 'rgba(255,140,40,.9)', 0.95);
      glow(g, s.x, s.y, 5 * big, 'rgba(255,240,200,.95)', 1);
      g.fillStyle = '#ffe080'; for (let i = 0; i < 3; i++) star(g, s.x + Math.cos(time * 30 + i * 2) * 5 * big, s.y + Math.sin(time * 26 + i * 2) * 4 * big, 1.3, time * 20);
      g.restore();
    },
    lumpsluck(g, s, time) { // a potion flask turning end over end
      const pot = POTIONS[s.potion] || POTIONS.eloHalal, tr = s.trail || [];
      g.save(); g.globalCompositeOperation = 'lighter'; glow(g, s.x, s.y, 9, pot.glow, 0.6); for (let i = 1; i < tr.length; i += 2) glow(g, tr[i].x, tr[i].y, 2, pot.glow, i / tr.length * 0.5); g.restore();
      g.save(); g.translate(s.x, s.y); g.rotate(time * 12 + (s.seed || 0)); g.drawImage(bottleSpr(s.potion || 'eloHalal'), -4, -6.4, 8, 11); g.restore();
    },
    pomfrey(g, s, time) { // a healing mote with a trailing strip of bandage
      const tr = s.trail || [];
      g.save(); g.globalCompositeOperation = 'lighter'; trailGlow(g, s, 'rgba(150,255,190,.8)', 2, 0.5); glow(g, s.x, s.y, 10, 'rgba(160,255,200,.9)', 0.9); g.restore();
      if (tr.length > 2) { g.strokeStyle = 'rgba(244,240,234,.85)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(tr[0].x, tr[0].y + Math.sin(time * 12) * 2); for (let i = 1; i < tr.length; i++) g.lineTo(tr[i].x, tr[i].y + Math.sin(time * 12 + i) * 2); g.lineTo(s.x, s.y); g.stroke(); }
      g.fillStyle = '#fff'; plus(g, s.x, s.y, 2.2);
    },
    sellok(g, s) { // a thrown trident, water streaming off it
      const ang = shotAng(s);
      g.save(); g.globalCompositeOperation = 'lighter'; trailGlow(g, s, 'rgba(120,220,230,.7)', 1.5, 0.5); g.restore();
      g.save(); g.translate(s.x, s.y); g.rotate(ang); g.drawImage(sprTrident(), -36, -7); g.restore();
    },
    charlie(g, s, time) {
      const ang = shotAng(s);
      g.save(); g.globalCompositeOperation = 'lighter';
      trailGlow(g, s, 'rgba(255,70,50,.85)', 3, 0.6); glow(g, s.x, s.y, 16, 'rgba(255,70,50,.9)', 0.95);
      g.translate(s.x, s.y); g.rotate(ang); g.drawImage(sprHeavy(), -34, -9);
      g.strokeStyle = 'rgba(255,200,180,.8)'; g.lineWidth = 1; g.beginPath(); g.ellipse(-4, 0, 2.6, 7, 0, 0, TAU); g.stroke(); // a harness of light round the bolt
      g.globalAlpha = 0.5 + 0.5 * Math.sin(time * 30); g.beginPath(); g.ellipse(-12, 0, 2, 5, 0, 0, TAU); g.stroke();
      g.restore();
    },
    xreducto(g, s, time) { // the player's Reducto: a dense blue-white bolt in two spinning rings
      const tr = s.trail || [], t0 = tr.length ? tr[0] : s;
      g.save(); g.globalCompositeOperation = 'lighter';
      g.strokeStyle = 'rgba(150,210,255,.45)'; g.lineWidth = 5; g.lineCap = 'round'; line(g, t0.x, t0.y, s.x, s.y);
      glow(g, s.x, s.y, 22, 'rgba(150,210,255,.95)', 1);
      g.strokeStyle = 'rgba(225,245,255,.95)'; g.lineWidth = 1.4;
      for (let i = 0; i < 2; i++) { g.beginPath(); g.ellipse(s.x, s.y, 9, 3.4, time * 11 + i * 1.6, 0, TAU); g.stroke(); }
      g.fillStyle = '#fff'; circle(g, s.x, s.y, 3.4);
      g.restore();
    },
  };
  // drawShot hook: true when this file drew the shot (an ally of this file, or one of its looks)
  function drawShot(g, s, time) {
    const L = s.look; let kind = L ? LOOK_SHOT[L] : null;
    if (!kind) { if (L || !has(s.k)) return false; kind = s.k; }
    const fn = SHOT_DRAW[kind]; if (!fn) return false;
    fn(g, s, time); return true;
  }
  // Muzzle flash when an ally of this file fires (js/art.js muzzle hook). Always sets the recoil timer t.sq.
  function muzzle(B, t, at) {
    if (!has(t.k)) return false;
    const k = t.k;
    if (k === 'hermione') { const sp = hermioneSpell(t), hc = HERM_COL[sp]; fx(B, { type:'ring', x:at.x, y:at.y, r:1, r2:10, color:hc, t:0.18, max:0.18, w:2, glow:true }); sparks(B, at.x, at.y, 5, [hc, '#fff'], 60, 0.25); if (sp === 'incendio') smoke(B, at.x, at.y, 2, '90,60,40', 2, 10); }
    else if (k === 'ginny') { sparks(B, at.x, at.y, 5, ['#b0e070', '#e8ffd0'], 55, 0.3); fx(B, { type:'ring', x:at.x, y:at.y, r:1, r2:9, color:'#a8e060', t:0.2, max:0.2, w:1.5, glow:true }); }
    else if (k === 'lupin') { fx(B, { type:'ring', x:at.x, y:at.y, r:2, r2:12, color:'#e8f6ff', t:0.25, max:0.25, w:2, glow:true }); for (let i = 0; i < 3; i++) addP(B, { x:at.x, y:at.y, vx:rand(-10, 10), vy:-rand(5, 15), g:0, drag:1.2, life:0.6, max:0.6, size:rand(5, 8), color:'rgba(215,235,255,.7)', kind:'mist' }); }
    else if (k === 'tonks') { fx(B, { type:'ring', x:at.x, y:at.y, r:1, r2:11, color:'#ff7ad0', t:0.16, max:0.16, w:2, glow:true }); sparks(B, at.x, at.y, 4, ['#ff9ae0', '#fff'], 70, 0.2); }
    else if (k === 'seamus') { smoke(B, at.x, at.y, 3, '80,70,64', 3, 14); sparks(B, at.x, at.y, 7, ['#ffd040', '#ff8030', '#fff'], 90, 0.3, 80); fx(B, { type:'ring', x:at.x, y:at.y, r:1, r2:12, color:'#ffb040', t:0.15, max:0.15, w:2.5, glow:true }); }
    else if (k === 'lumpsluck') { smoke(B, at.x, at.y - 2, 1, '220,210,200', 2, 12); addP(B, { x:at.x, y:at.y, vx:0, vy:-14, g:0, drag:1, life:0.4, max:0.4, size:2.2, color:'#ffe9a0', kind:'star' }); }
    else if (k === 'pomfrey') fx(B, { type:'ring', x:at.x, y:at.y, r:1, r2:10, color:'#9affc0', t:0.25, max:0.25, w:1.5, glow:true });
    else if (k === 'sellok') { for (let i = 0; i < 5; i++) addP(B, { x:at.x, y:at.y, vx:rand(-40, 40), vy:-rand(20, 60), g:200, drag:1, life:0.5, max:0.5, size:1.6, color:'#bfefff', kind:'mote' }); }
    else if (k === 'charlie') { fx(B, { type:'ring', x:at.x, y:at.y, r:2, r2:15, color:'#ff5a3a', t:0.2, max:0.2, w:2.5, glow:true }); sparks(B, at.x, at.y, 8, ['#ff5a3a', '#ffc0a0', '#fff'], 100, 0.3); }
    else sparks(B, at.x, at.y, 4, [SHOT_COL[k] || '#fff', '#fff'], 60, 0.25);
    t.sq = 0.2;
    return true;
  }
  // Head height of an enemy figure (for swarms, marks, halos)
  function headY(e) { const a = A(), h = a && a.FIG_H && a.FIG_H[e.k] ? a.FIG_H[e.k] : 26; return e.y - Math.min(52, h * FS * 0.85); }
  const IMPACT = {
    hermione(B, s) {
      const sp = s.spell || 'stupor', x = s.x, y = s.y;
      if (sp === 'incendio') { fx(B, { type:'a3flame', x, y, r:20, rot:Math.random() * TAU, t:0.6, max:0.6 }); sparks(B, x, y, qn(10), ['#ff8030', '#ffd060', '#fff'], 110, 0.4, 60); decal(B, { kind:'scorch', x, y:y + 6, r:10, t:4 }); }
      else if (sp === 'petrificus') { fx(B, { type:'a3frost', x, y, r:18, rot:Math.random() * TAU, t:0.7, max:0.7 }); sparks(B, x, y, qn(8), ['#a8d8ff', '#e8f6ff', '#fff'], 90, 0.35); }
      else { fx(B, { type:'stunBurst', x, y, r:22, rot:Math.random() * TAU, t:0.7, max:0.7 }); sparks(B, x, y, qn(10), ['#ff4a3a', '#ff9a7a', '#fff'], 120, 0.3); }
      if (s.confundo) confundo(B, x, y, s.confR || 55);
    },
    ginny(B, s) {
      fx(B, { type:'a3bats', e:s.target || null, x:s.x, y:s.y, n:s.n || 4, seed:Math.random() * 10, t:s.blind || 1.6, max:s.blind || 1.6 });
      sparks(B, s.x, s.y, 5, ['#b0e070', '#40302a'], 70, 0.3);
    },
    lupin(B, s) {
      sparks(B, s.x, s.y, qn(10), ['#e8f6ff', '#fff', '#bfe0ff'], 110, 0.35);
      fx(B, { type:'ring', x:s.x, y:s.y, r:3, r2:20, color:'#e8f6ff', t:0.3, max:0.3, w:2.5, glow:true });
      for (let i = 0; i < 3; i++) addP(B, { x:s.x + rand(-6, 6), y:s.y - rand(0, 10), vx:rand(-10, 10), vy:-rand(5, 15), g:0, drag:1.2, life:0.7, max:0.7, size:rand(6, 9), color:'rgba(215,235,255,.7)', kind:'mist' });
    },
    tonks(B, s) {
      const a = A(), o = s.src && a && a.tip ? a.tip(s.src) : { x:s.x, y:s.y };
      fx(B, { type:'a3beam', x:o.x, y:o.y, x2:s.x, y2:s.y, e:s.target || null, t:0.22, max:0.22 });
      if (s.target) fx(B, { type:'a3mark', e:s.target, x:s.x, y:s.y, t:s.markT || 3, max:s.markT || 3 });
      sparks(B, s.x, s.y, 6, ['#ff7ad0', '#fff'], 80, 0.25);
    },
    seamus(B, s) {
      const r = Math.max(30, s.splash || 60) * (s.big ? 1.3 : 1);
      fx(B, { type:'a3blast', x:s.x, y:s.y, r, big:!!s.big, rot:Math.random() * TAU, t:s.big ? 0.8 : 0.6, max:s.big ? 0.8 : 0.6 });
      sparks(B, s.x, s.y, qn(s.big ? 30 : 18), ['#ff8030', '#ffd060', '#fff'], 160 * (s.big ? 1.3 : 1), 0.5, 120);
      smoke(B, s.x, s.y, s.big ? 10 : 6, '60,50,46', s.big ? 8 : 6, 18);
      for (let i = 0; i < (s.big ? 8 : 4); i++) addP(B, { x:s.x, y:s.y, vx:rand(-90, 90), vy:-rand(40, 120), g:300, drag:0.6, life:0.7, max:0.7, size:1.6, rot:Math.random() * 3, spin:rand(-8, 8), color:pickOne(['#4a3c30', '#6a5a48', '#2a2420']), kind:'debris', floor:s.y + 8 });
      decal(B, { kind:'scorch', x:s.x, y:s.y + 6, r:r * 0.45, t:7 });
      shake(B, s.big ? 0.22 : 0.1);
    },
    lumpsluck(B, s) {
      const pot = POTIONS[s.potion] || POTIONS.eloHalal;
      fx(B, { type:'a3splash', x:s.x, y:s.y, r:Math.max(26, s.splash || 40), col:pot.c, glow:pot.glow, rot:Math.random() * TAU, t:0.7, max:0.7 });
      for (let i = 0; i < 4; i++) addP(B, { x:s.x + rand(-10, 10), y:s.y + rand(-4, 4), vx:rand(-6, 6), vy:-rand(6, 18), g:0, drag:1, life:1, max:1, size:rand(6, 10), color:pot.glow, kind:'mist' });
      smoke(B, s.x, s.y, 1, '230,225,240', 3, 6);
    },
    pomfrey(B, s) { fx(B, { type:'ring', x:s.x, y:s.y, r:2, r2:16, color:'#9affc0', t:0.35, max:0.35, w:2, glow:true }); for (let i = 0; i < 4; i++) addP(B, { x:s.x + rand(-6, 6), y:s.y, vx:0, vy:-rand(20, 40), g:0, drag:1, life:0.8, max:0.8, size:2.4, color:'#c8ffd8', kind:'star' }); },
    sellok(B, s) {
      fx(B, { type:'a3splash', x:s.x, y:s.y, r:24, col:'#8ad8e8', glow:'rgba(140,220,240,.8)', water:true, rot:Math.random() * TAU, t:0.55, max:0.55 });
      for (let i = 0; i < 8; i++) addP(B, { x:s.x, y:s.y, vx:rand(-60, 60), vy:-rand(40, 100), g:260, drag:0.8, life:0.6, max:0.6, size:1.6, color:'#cff4ff', kind:'mote' });
    },
    charlie(B, s) {
      fx(B, { type:'stunBurst', x:s.x, y:s.y, r:30, rot:Math.random() * TAU, t:0.8, max:0.8 });
      sparks(B, s.x, s.y, qn(14), ['#ff4a3a', '#ffb0a0', '#fff'], 140, 0.4);
      if (s.big && s.target) tame(B, s.target, s.stun || 1.2);
    },
    xreducto(B, s) {
      fx(B, { type:'a3shatter', x:s.x, y:s.y, plate:s.plate || 'plate', rot:Math.random() * TAU, r:s.splash || 50, t:0.9, max:0.9 });
      fx(B, { type:'ring', x:s.x, y:s.y, r:6, r2:s.splash || 50, color:'#9fd8ff', t:0.4, max:0.4, w:5, glow:true });
      sparks(B, s.x, s.y, qn(26), ['#9fd8ff', '#fff', '#b8b4ac'], 220, 0.55, 200);
      smoke(B, s.x, s.y + 4, 8, '130,125,118', 6, 14);
      shake(B, 0.18);
    },
  };
  // impact hook: true when this file handled the hit
  function impact(B, s) {
    const L = s.look; let kind = L ? LOOK_SHOT[L] : null;
    if (!kind) { if (L || !has(s.k)) return false; kind = s.k; }
    const fn = IMPACT[kind]; if (!fn) return false;
    fn(B, s); return true;
  }
  /* ----- effect calls for the new engine behaviours (index.html calls these directly) ----- */
  function confundo(B, x, y, R) { fx(B, { type:'a3confundo', x, y, R:R || 55, rot:Math.random() * TAU, t:1.1, max:1.1 }); sparks(B, x, y - 10, 8, ['#d6a8ff', '#8fe0ff', '#fff'], 80, 0.5); }
  function chain(B, pts) { if (pts && pts.length > 1) { fx(B, { type:'a3chain', pts:pts.map(p => ({ x:p.x, y:p.y - 10 })), t:0.3, max:0.3 }); for (const p of pts) sparks(B, p.x, p.y - 10, 4, ['#ff6a4a', '#ffd0a0', '#fff'], 80, 0.25); } }
  function heal(B, from, to, big) { fx(B, { type:'a3heal', x:from.x, y:from.y - 14, x2:to.x, y2:to.y - (to.h || 10), big:!!big, t:0.9, max:0.9 }); }
  function revive(B, t) { fx(B, { type:'a3revive', x:t.x, y:t.y, t:1.3, max:1.3 }); sparks(B, t.x, t.y - 14, 16, ['#bfffd0', '#fff', '#f4f0ea'], 90, 0.6); }
  function felixLink(B, from, to) { fx(B, { type:'a3link', x:from.x, y:from.y - 16, x2:to.x, y2:to.y - 16, t:0.8, max:0.8 }); addP(B, { x:to.x, y:to.y - 20, vx:0, vy:-16, g:0, drag:1, life:0.7, max:0.7, size:2.6, color:'#ffe9a0', kind:'star' }); }
  function tame(B, e, dur) { fx(B, { type:'a3tame', e, x:e.x, y:e.y, t:Math.max(0.8, dur || 1.2), max:Math.max(0.8, dur || 1.2) }); }
  function decoyPop(B, x, y) { fx(B, { type:'ring', x, y:y - 8, r:3, r2:24, color:'#ff7ad0', t:0.3, max:0.3, w:3, glow:true }); smoke(B, x, y - 8, 8, '230,150,210', 5, 16); sparks(B, x, y - 12, 8, ['#ff9ae0', '#fff'], 80, 0.4); }
  function steam(B, x, y) { smoke(B, x, y, 10, '225,230,235', 6, 30); }

  /* ================= fx renderers (merged into js/art.js HERO_FX: fn(g, f, a, B), a = remaining life 0..1) ================= */
  const FX = {
    a3flame(g, f, a) { // Incendio hit: a flash and tongues of flame that shrink away
      const p = 1 - a, x = f.x, y = f.y, r = f.r;
      g.globalCompositeOperation = 'lighter';
      glow(g, x, y - 4, r * (0.9 + p * 0.5), 'rgba(255,120,40,.85)', a * 0.8);
      if (p < 0.25) glow(g, x, y - 4, r * 0.8, 'rgba(255,240,200,.95)', 1 - p / 0.25);
      for (let i = 0; i < 7; i++) {
        const an = f.rot + i * TAU / 7, fx2 = x + Math.cos(an) * r * 0.5 * (0.4 + p), fy = y + 4 + Math.sin(an) * r * 0.22;
        const h = r * (0.95 - p * 0.7) * (0.7 + 0.3 * Math.sin(i * 1.7 + p * 22));
        g.fillStyle = i % 2 ? `rgba(255,160,50,${a.toFixed(3)})` : `rgba(255,90,30,${a.toFixed(3)})`;
        g.beginPath(); g.moveTo(fx2 - 3, fy); g.quadraticCurveTo(fx2 - 2, fy - h * 0.6, fx2 + Math.sin(p * 30 + i) * 2, fy - h); g.quadraticCurveTo(fx2 + 2, fy - h * 0.6, fx2 + 3, fy); g.closePath(); g.fill();
      }
    },
    a3frost(g, f, a) { // Petrificus hit: ice shards burst out of the ground
      const p = 1 - a, x = f.x, y = f.y + 6, grow = Math.min(1, p * 6);
      g.globalCompositeOperation = 'lighter'; glow(g, x, y - 6, f.r * 1.3, 'rgba(160,210,255,.8)', a * 0.6);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, a * 2);
      for (let i = 0; i < 7; i++) {
        const an = f.rot + i * TAU / 7, len = f.r * (0.55 + (i % 3) * 0.2) * grow, bx = x + Math.cos(an) * 4, by = y + Math.sin(an) * 2;
        const tx = x + Math.cos(an) * len * 0.8, ty = y + Math.sin(an) * len * 0.35 - len * 0.6, px = -Math.sin(an) * 2, py = Math.cos(an);
        g.fillStyle = '#cfe9ff'; poly(g, [[bx - px, by - py], [tx, ty], [bx + px, by + py]]);
        g.fillStyle = 'rgba(255,255,255,.8)'; poly(g, [[bx - px * 0.3, by - py * 0.3], [tx, ty], [bx + px * 0.4, by]]);
      }
      g.strokeStyle = 'rgba(220,240,255,.8)'; g.lineWidth = 1.2; ringE(g, x, y, f.r * (0.6 + p * 0.5), f.r * 0.3 * (0.6 + p * 0.5));
    },
    a3confundo(g, f, a) { // Confundo: purple and teal spirals and question marks over a group
      const p = 1 - a, x = f.x, y = f.y - 14, R = f.R * (0.5 + 0.5 * Math.min(1, p * 3));
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, a * 2.5);
      glow(g, x, y, R, 'rgba(190,150,255,.6)', 0.35);
      for (let s = 0; s < 2; s++) {
        g.strokeStyle = s ? 'rgba(143,224,255,.85)' : 'rgba(214,168,255,.85)'; g.lineWidth = 1.6;
        g.beginPath();
        for (let i = 0; i < 40; i++) { const an = f.rot + p * 7 * (s ? -1 : 1) + i * 0.32, rr = R * i / 40; g.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.55); }
        g.stroke();
      }
      g.fillStyle = '#fff0b0'; g.font = 'bold 11px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i < 4; i++) { const an = f.rot - p * 4 + i * TAU / 4; g.fillText('?', x + Math.cos(an) * R * 0.8, y - 6 + Math.sin(an) * R * 0.4); }
    },
    a3bats(g, f, a) { // the hex: bats flap round the victim's head and blind it
      const e = alive(f.e) ? f.e : null;
      if (e) { f.x = e.x; f.hy = headY(e); }
      const x = f.x, y = f.hy != null ? f.hy : f.y - 22, k = Math.min(1, a * 5, (1 - a) * 10 + 0.2), n = f.n || 4;
      g.globalAlpha = k;
      g.fillStyle = 'rgba(20,12,28,.45)'; ellipse(g, x, y + 2, 6, 2.6);
      const t = (1 - a) * f.max;
      for (let i = 0; i < n; i++) { const an = t * (5 + i * 0.6) + i * TAU / n, r = 7 + (i % 2) * 3; drawBat(g, x + Math.cos(an) * r, y - 2 + Math.sin(an) * r * 0.45, 0.75, t * 1.3, i + (f.seed || 0)); }
    },
    a3chain(g, f, a) { // Capitulatus jumping from enemy to enemy in scarlet arcs
      const P = f.pts;
      g.globalCompositeOperation = 'lighter';
      for (let pass = 0; pass < 2; pass++) {
        g.strokeStyle = pass ? `rgba(255,240,220,${a.toFixed(3)})` : `rgba(255,80,50,${(0.85 * a).toFixed(3)})`; g.lineWidth = pass ? 1 : 3;
        g.beginPath(); g.moveTo(P[0].x, P[0].y);
        for (let i = 1; i < P.length; i++) { const p0 = P[i - 1], p1 = P[i]; for (let j = 1; j <= 4; j++) { const q = j / 4; g.lineTo(p0.x + (p1.x - p0.x) * q + (j < 4 ? rand(-5, 5) : 0), p0.y + (p1.y - p0.y) * q + (j < 4 ? rand(-5, 5) : 0)); } }
        g.stroke();
      }
      for (const p of P) glow(g, p.x, p.y, 12, 'rgba(255,90,60,.9)', a);
    },
    a3beam(g, f, a) { // Tonks's marking beam
      const e = alive(f.e) ? f.e : null, x2 = e ? e.x : f.x2, y2 = e ? e.y - 12 : f.y2;
      g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      g.strokeStyle = `rgba(255,110,210,${(0.6 * a).toFixed(3)})`; g.lineWidth = 5 * a + 1; line(g, f.x, f.y, x2, y2);
      g.strokeStyle = `rgba(255,240,252,${a.toFixed(3)})`; g.lineWidth = 1.4; line(g, f.x, f.y, x2, y2);
      for (let i = 0; i < 3; i++) { const q = ((1 - a) * 3 + i / 3) % 1; glow(g, f.x + (x2 - f.x) * q, f.y + (y2 - f.y) * q, 6, 'rgba(255,170,230,.9)', a); }
      glow(g, x2, y2, 14, 'rgba(255,120,210,.9)', a);
    },
    a3mark(g, f, a, B) { // the auror's mark: a turning reticle on the target and an eye over its head
      const e = f.e; if (!alive(e)) return;
      const x = e.x, y = e.y - 10, time = B ? B.time || 0 : 0, k = Math.min(1, a * 6, (1 - a) * 12 + 0.3);
      g.globalAlpha = k; g.strokeStyle = '#ff7ad0'; g.lineWidth = 1.2;
      g.save(); g.translate(x, y); g.scale(1, 0.55); g.rotate(time * 2);
      for (let i = 0; i < 4; i++) { const a0 = i * Math.PI / 2; g.beginPath(); g.arc(0, 0, 11, a0 + 0.2, a0 + Math.PI / 2 - 0.2); g.stroke(); line(g, Math.cos(a0) * 8, Math.sin(a0) * 8, Math.cos(a0) * 14, Math.sin(a0) * 14); }
      g.restore();
      const hy = headY(e) - 8;
      g.globalCompositeOperation = 'lighter'; glow(g, x, hy, 7, 'rgba(255,120,210,.8)', 0.6 * k);
      g.globalCompositeOperation = 'source-over'; g.fillStyle = '#ffd0f0'; g.beginPath(); g.moveTo(x - 4, hy); g.quadraticCurveTo(x, hy - 3.2, x + 4, hy); g.quadraticCurveTo(x, hy + 3.2, x - 4, hy); g.fill();
      g.fillStyle = '#a0207a'; circle(g, x, hy, 1.3);
    },
    a3blast(g, f, a) { // Seamus's explosion: flash, fireball, shock ring, a column of fire on the big one
      const p = 1 - a, x = f.x, y = f.y, r = f.r;
      g.globalCompositeOperation = 'lighter';
      if (p < 0.18) glow(g, x, y - 4, r * 1.3 * (0.4 + p / 0.18 * 0.6), 'rgba(255,245,210,.95)', 1);
      glow(g, x, y - 6, r * (0.45 + p * 0.7), 'rgba(255,110,30,.9)', a * 0.9);
      glow(g, x, y - 6, r * (0.25 + p * 0.35), 'rgba(255,220,120,.95)', a * a);
      if (f.big) { glow(g, x, y - 10 - p * r * 1.1, r * 0.55, 'rgba(255,130,40,.85)', a * 0.7); glow(g, x, y - 14 - p * r * 1.4, r * 0.4, 'rgba(255,200,100,.8)', a * 0.5); }
      g.strokeStyle = `rgba(255,200,120,${a.toFixed(3)})`; g.lineWidth = 3 * a + 0.5; ringE(g, x, y + 2, r * (0.3 + p), r * 0.55 * (0.3 + p));
      g.globalCompositeOperation = 'source-over'; g.strokeStyle = `rgba(40,30,26,${(0.45 * a).toFixed(3)})`; g.lineWidth = 6 * a; ringE(g, x, y + 4, r * (0.4 + p * 0.8), r * 0.45 * (0.4 + p * 0.8));
    },
    a3splash(g, f, a) { // a potion (or lake water) splashing: puddle, crown, droplets, vapour
      const p = 1 - a, x = f.x, y = f.y + 6, r = f.r, cr = Math.min(1, p * 4), k = Math.min(1, a * 2);
      g.fillStyle = f.col;
      g.globalAlpha = k * 0.4; ellipse(g, x, y, r * (0.35 + cr * 0.55), r * 0.38 * (0.35 + cr * 0.55)); g.globalAlpha = k;
      for (let i = 0; i < 9; i++) { const an = f.rot + i * TAU / 9, d = r * 0.75 * p, h = Math.sin(Math.min(1, p * 1.6) * Math.PI) * r * 0.55; circle(g, x + Math.cos(an) * d, y + Math.sin(an) * d * 0.4 - h * (0.6 + (i % 3) * 0.2), 1.6 + (i % 2)); }
      g.strokeStyle = f.water ? 'rgba(235,250,255,.85)' : f.col; g.lineWidth = 1.4; ringE(g, x, y, r * 0.3 * (1 + p), r * 0.12 * (1 + p));
      g.globalCompositeOperation = 'lighter'; glow(g, x, y - 6, r * 0.9, f.glow, a * 0.5);
    },
    a3link(g, f, a) { // Felix Felicis: a golden ribbon of luck to a nearby ally
      const p = 1 - a, mx = (f.x + f.x2) / 2, my = Math.min(f.y, f.y2) - 26;
      g.globalCompositeOperation = 'lighter'; g.strokeStyle = `rgba(255,215,90,${(0.6 * Math.min(1, a * 2)).toFixed(3)})`; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(f.x, f.y); g.quadraticCurveTo(mx, my, f.x2, f.y2); g.stroke();
      const q = Math.min(1, p * 1.4), u = 1 - q, sx = u * u * f.x + 2 * u * q * mx + q * q * f.x2, sy = u * u * f.y + 2 * u * q * my + q * q * f.y2;
      glow(g, sx, sy, 8, 'rgba(255,225,120,.95)', 0.9); g.fillStyle = '#fff6d0'; star(g, sx, sy, 2.4, p * 9);
    },
    a3heal(g, f, a) { // Madam Pomfrey's healing: a green-gold ribbon carrying a strip of bandage, crosses where it lands
      const p = 1 - a, mx = (f.x + f.x2) / 2, my = Math.min(f.y, f.y2) - 30 - (f.big ? 20 : 0);
      g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      g.strokeStyle = `rgba(150,255,190,${(0.55 * Math.min(1, a * 2)).toFixed(3)})`; g.lineWidth = f.big ? 4 : 2.4;
      g.beginPath(); g.moveTo(f.x, f.y); g.quadraticCurveTo(mx, my, f.x2, f.y2); g.stroke();
      const q = Math.min(1, p * 1.6), u = 1 - q, sx = u * u * f.x + 2 * u * q * mx + q * q * f.x2, sy = u * u * f.y + 2 * u * q * my + q * q * f.y2;
      const dx = 2 * u * (mx - f.x) + 2 * q * (f.x2 - mx), dy = 2 * u * (my - f.y) + 2 * q * (f.y2 - my);
      glow(g, sx, sy, 10, 'rgba(170,255,200,.9)', 0.9);
      g.globalCompositeOperation = 'source-over';
      if (q < 1) { g.save(); g.translate(sx, sy); g.rotate(Math.atan2(dy, dx)); g.fillStyle = '#f4f0ea'; g.fillRect(-7, -1.2, 9, 2.4); g.fillStyle = 'rgba(160,150,140,.6)'; g.fillRect(-6, -1.2, 0.6, 2.4); g.fillRect(-3, -1.2, 0.6, 2.4); g.restore(); }
      if (p > 0.55) { const k = (p - 0.55) / 0.45; g.globalAlpha = 1 - k; g.fillStyle = '#c8ffd8'; for (let i = 0; i < 3; i++) plus(g, f.x2 - 8 + i * 8, f.y2 - 4 - k * 18 - (i % 2) * 4, 2.2); }
    },
    a3revive(g, f, a) { // a disabled tower brought back: bandages wind round it, a cross rises
      const p = 1 - a, x = f.x, y = f.y;
      g.globalCompositeOperation = 'lighter'; glow(g, x, y - 14, 34, 'rgba(150,255,190,.7)', a * 0.6);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, a * 2.5);
      for (let i = 0; i < 3; i++) {
        const cy = y - 4 - i * 9, rx = 16 - i * 2, rot = p * 9 + i * 1.3;
        g.strokeStyle = '#f4f0ea'; g.lineWidth = 2.2; g.beginPath(); g.ellipse(x, cy, rx, rx * 0.32, 0, rot % TAU, rot % TAU + Math.PI * 0.9); g.stroke();
      }
      g.fillStyle = '#c8ffd8'; plus(g, x, y - 36 - p * 18, 4);
    },
    a3song(g, f, a) { // the merfolk song: wavering teal rings and notes
      const p = 1 - a, x = f.x, y = f.y;
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const q = (p * 1.3 + i / 3) % 1, rr = f.R * q;
        g.strokeStyle = `rgba(130,230,210,${(0.7 * (1 - q) * Math.min(1, a * 3)).toFixed(3)})`; g.lineWidth = 2;
        g.beginPath(); for (let j = 0; j <= 28; j++) { const an = j / 28 * TAU, w = Math.sin(an * 8 + p * 20) * 2; g.lineTo(x + Math.cos(an) * (rr + w), y + 4 + Math.sin(an) * (rr + w) * 0.45); } g.stroke();
      }
      g.fillStyle = `rgba(200,255,240,${a.toFixed(3)})`;
      for (let i = 0; i < 5; i++) { const an = f.rot + i * 1.26 + p * 2, nx = x + Math.cos(an) * f.R * 0.6 * p, ny = y - 10 - p * 20 + Math.sin(an) * 6; circle(g, nx, ny, 1.8); g.fillRect(nx + 1.2, ny - 6, 0.9, 6); g.fillRect(nx + 1.2, ny - 6, 3, 0.9); }
    },
    a3tame(g, f, a, B) { // calmed / stunned big beast: a slow gold halo, drifting z's and a few red stars
      const e = alive(f.e) ? f.e : null; if (e) { f.x = e.x; f.hy = headY(e); }
      const x = f.x, y = (f.hy != null ? f.hy : f.y - 30) - 4, time = B ? B.time || 0 : 0, k = Math.min(1, a * 5);
      g.globalAlpha = k; g.strokeStyle = 'rgba(255,215,110,.9)'; g.lineWidth = 1.6; ringE(g, x, y, 12, 4);
      g.globalCompositeOperation = 'lighter'; glow(g, x, y, 14, 'rgba(255,200,90,.7)', 0.4 * k);
      g.fillStyle = '#ff7a5a'; for (let i = 0; i < 3; i++) { const an = time * 3 + i * TAU / 3; star(g, x + Math.cos(an) * 12, y + Math.sin(an) * 4, 1.8, an); }
      g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff3c8'; g.font = 'bold 10px Georgia'; g.textAlign = 'center';
      for (let i = 0; i < 3; i++) { const q = (time * 0.6 + i / 3) % 1; g.globalAlpha = k * (1 - q); g.fillText('z', x + 6 + q * 8 + i * 2, y - 6 - q * 16); }
    },
    a3leap(g, f, a) { // Ron's knight leaps onto the target in a high arc
      const p = 1 - a, q = Math.min(1, p / 0.6), bx = f.x + (f.x2 - f.x) * q, by = f.y + (f.y2 - f.y) * q, y = by - Math.sin(q * Math.PI) * 46, dir = f.x2 >= f.x ? 1 : -1;
      if (q < 1) { g.fillStyle = 'rgba(0,0,0,.25)'; ellipse(g, bx, by + 8, 9, 3); }
      g.globalAlpha = p < 0.6 ? 1 : Math.max(0, 1 - (p - 0.6) / 0.4);
      g.save(); g.translate(bx, y + 8); g.scale(dir, 1); drawPieceAt(g, 'cknight', 0, 0, 0, FS * 0.85, q < 1 ? (q - 0.5) * 0.9 : 0); g.restore();
      if (p >= 0.6) { const k = (p - 0.6) / 0.4; g.globalAlpha = 1 - k; g.strokeStyle = 'rgba(200,190,170,.8)'; g.lineWidth = 4 * (1 - k); ringE(g, f.x2, f.y2 + 8, 10 + k * 30, 4 + k * 12); }
    },
    a3queen(g, f, a) { // the queen slams down: falls from above, shock ring, crown flare
      const p = 1 - a, q = Math.min(1, p / 0.3), x = f.x, y = f.y + 8 - (1 - q * q) * 110;
      g.globalAlpha = Math.min(1, a * 3);
      if (q < 1) { g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, x, f.y + 8, 8 + q * 6, 3 + q * 2); }
      drawPieceAt(g, 'queen', 0, x, y, FS * 1.15, 0);
      if (q >= 1) {
        const k = (p - 0.3) / 0.7;
        g.globalCompositeOperation = 'lighter'; glow(g, x, f.y - 38, 20 * (1 - k) + 6, 'rgba(255,225,140,.9)', 1 - k);
        g.strokeStyle = `rgba(230,220,200,${(1 - k).toFixed(3)})`; g.lineWidth = 5 * (1 - k) + 0.5; ringE(g, x, f.y + 8, 8 + k * f.R, 3 + k * f.R * 0.42);
      }
    },
    a3sleep(g, f, a) { // the Draught of Living Death: a lobbed flask, then a lilac cloud full of z's
      const p = 1 - a, q = Math.min(1, p / 0.28);
      if (q < 1) { const x = f.sx + (f.x - f.sx) * q, y = f.sy + (f.y - f.sy) * q - Math.sin(q * Math.PI) * 50; g.translate(x, y); g.rotate(q * 14); g.drawImage(bottleSpr('eloHalal'), -4, -6.4, 8, 11); return; }
      const k = (p - 0.28) / 0.72, R = f.R * (0.5 + Math.min(1, k * 4) * 0.5);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 5; i++) { const an = f.rot + i * TAU / 5 + k * 1.2; glow(g, f.x + Math.cos(an) * R * 0.45, f.y - 4 + Math.sin(an) * R * 0.2, R * 0.55, 'rgba(180,160,255,.7)', (1 - k) * 0.55); }
      g.globalCompositeOperation = 'source-over'; g.fillStyle = `rgba(240,235,255,${(1 - k).toFixed(3)})`; g.font = 'bold 11px Georgia'; g.textAlign = 'center';
      for (let i = 0; i < 4; i++) { const qq = (k * 1.6 + i / 4) % 1; g.fillText('z', f.x - R * 0.5 + i * R * 0.33, f.y - 8 - qq * 24); }
    },
    a3wrap(g, f, a) { // bandages bind an enemy
      const e = alive(f.e) ? f.e : null; if (e) { f.x = e.x; f.y = e.y; }
      const p = 1 - a, tight = Math.min(1, p * 4), k = Math.min(1, a * 4);
      g.globalAlpha = k; g.strokeStyle = '#f4f0ea'; g.lineWidth = 2;
      for (let i = 0; i < 3; i++) { const cy = f.y - 4 - i * 7, rx = 14 - tight * 6, rot = p * 6 + i; g.beginPath(); g.ellipse(f.x, cy, rx, rx * 0.35, -0.2, rot % TAU, rot % TAU + Math.PI); g.stroke(); }
      g.strokeStyle = 'rgba(160,150,140,.7)'; g.lineWidth = 0.6; for (let i = 0; i < 3; i++) line(g, f.x - 4 + i * 4, f.y - 2 - i * 7, f.x - 3 + i * 4, f.y - 4 - i * 7);
    },
    a3nova(g, f, a) { // the ability novas of this file: felixburst | healwave | tamewave
      const p = 1 - a, x = f.x, y = f.y;
      const col = f.look === 'felixburst' ? 'rgba(255,215,90,' : f.look === 'healwave' ? 'rgba(150,255,190,' : 'rgba(255,180,90,';
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 2; i++) { const q = Math.min(1, p * 1.4 - i * 0.15); if (q <= 0) continue; g.strokeStyle = col + ((1 - q) * 0.9).toFixed(3) + ')'; g.lineWidth = 4 - i * 1.5; ringE(g, x, y + 4, 8 + q * f.R, (8 + q * f.R) * 0.45); }
      glow(g, x, y - 8, 30 + p * 20, col + '.8)', a * 0.5);
      if (f.look === 'felixburst') { g.fillStyle = '#fff3c0'; for (let i = 0; i < 10; i++) { const an = f.rot + i * TAU / 10, d = f.R * p * 0.9; star(g, x + Math.cos(an) * d, y - 6 + Math.sin(an) * d * 0.45 - p * 10, 2.4 * a + 0.6, an + p * 5); } }
      else if (f.look === 'healwave') { g.fillStyle = `rgba(210,255,220,${a.toFixed(3)})`; for (let i = 0; i < 8; i++) { const an = f.rot + i * TAU / 8, d = f.R * p * 0.8; plus(g, x + Math.cos(an) * d, y - 6 + Math.sin(an) * d * 0.45 - p * 12, 2.4); } }
      else { g.strokeStyle = `rgba(255,220,150,${a.toFixed(3)})`; g.lineWidth = 1.2; for (let i = 0; i < 6; i++) { const an = f.rot + i * TAU / 6 + p, d = f.R * 0.55; ringE(g, x + Math.cos(an) * d, y + Math.sin(an) * d * 0.45 - 6, 4, 1.6); } }
    },
a3lumos(g, f, a) { // Lumos Maxima: a ball of light flies up from the wand and bursts into a blinding white-gold flare
      const p = 1 - a, q = Math.min(1, p / 0.22), cx = f.x, cy = f.y - 22;
      g.globalCompositeOperation = 'lighter';
      if (q < 1) {
        const x = f.sx + (cx - f.sx) * q, y = f.sy + (cy - f.sy) * q - Math.sin(q * Math.PI) * 30;
        glow(g, x, y, 16, 'rgba(255,248,220,.95)', 1); g.fillStyle = '#fff'; circle(g, x, y, 3.4);
        return;
      }
      const k = (p - 0.22) / 0.78, fl = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
      g.globalAlpha = fl * 0.5; g.drawImage(glowSprite('rgba(255,246,216,.8)'), cx - f.r * 1.6, f.y + 6 - f.r * 0.6, f.r * 3.2, f.r * 1.2); g.globalAlpha = 1; // soft light pool on the ground
      glow(g, cx, cy, f.r * 2.3 * (0.6 + 0.4 * fl), 'rgba(255,248,215,.9)', fl * 0.85);
      glow(g, cx, cy, 20 + fl * 26, 'rgba(255,255,255,1)', fl);
      const rs = f.r * 3 * (0.55 + fl * 0.45);
      g.save(); g.translate(cx, cy); g.rotate(k * 0.7); g.globalAlpha = fl * 0.75; g.drawImage(raysSprite(), -rs / 2, -rs / 2, rs, rs); g.restore();
      g.strokeStyle = `rgba(255,240,190,${(fl * 0.5).toFixed(3)})`; g.lineWidth = 2; ringE(g, cx, cy, f.r * (0.4 + k * 0.9), f.r * (0.4 + k * 0.9));
    },
    a3shatter(g, f, a) { // Reducto breaks the target's armour plate / shield: cracks, then shards fly
      const p = 1 - a, x = f.x, y = f.y - 12, shield = f.plate === 'shield';
      const fill = shield ? '#6a8ac8' : '#a8acb4', edge = shield ? '#c8d8ff' : '#e8ecf0';
      g.globalCompositeOperation = 'lighter'; if (p < 0.35) glow(g, x, y, 34, 'rgba(160,215,255,.95)', 1 - p / 0.35);
      g.globalCompositeOperation = 'source-over';
      if (p < 0.16) {
        const k = p / 0.16;
        g.fillStyle = fill; g.beginPath(); g.moveTo(x - 8, y - 9); g.lineTo(x + 8, y - 9); g.lineTo(x + 8, y + 1); g.quadraticCurveTo(x + 8, y + 8, x, y + 11); g.quadraticCurveTo(x - 8, y + 8, x - 8, y + 1); g.closePath(); g.fill();
        g.strokeStyle = edge; g.lineWidth = 1.2; g.stroke();
        g.strokeStyle = '#fff'; g.lineWidth = 1; line(g, x, y - 9, x - 1 * k, y - 2 * k); line(g, x - 1 * k, y - 2 * k, x + 3 * k, y + 4 * k); line(g, x - 1 * k, y - 2 * k, x - 6 * k, y + 2 * k);
        return;
      }
      const k = (p - 0.16) / 0.84;
      g.globalAlpha = Math.min(1, a * 2.5);
      for (let i = 0; i < SHARDS.length; i++) {
        const an = f.rot + i * TAU / SHARDS.length, d = k * 70, sx = x + Math.cos(an) * d, sy = y + Math.sin(an) * d * 0.6 + k * k * 60;
        g.save(); g.translate(sx, sy); g.rotate(an + k * (i % 2 ? 9 : -7));
        g.fillStyle = i % 3 ? fill : edge; poly(g, SHARDS[i]);
        g.restore();
      }
    },
    a3jet(g, f, a, B) { // Aguamenti: a sagging jet of water from the wand, spray and foam where it lands
      const ap = A(), o = f.follow && ap && ap.heroPos && B ? ap.heroPos(B) : f;
      const p = 1 - a, reach = Math.min(1, p * 5), x0 = o.x, y0 = o.y;
      const x1 = x0 + (f.x2 - x0) * reach, y1 = y0 + (f.y2 - y0) * reach, len = Math.hypot(x1 - x0, y1 - y0);
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 - 10 + len * 0.06, k = Math.min(1, a * 5), time = B ? B.time || 0 : p * 3;
      g.lineCap = 'round';
      const path = () => { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1); g.stroke(); };
      g.globalAlpha = k;
      g.strokeStyle = 'rgba(60,150,240,.55)'; g.lineWidth = 7 + Math.sin(time * 30) * 0.8; path();
      g.strokeStyle = 'rgba(150,215,255,.85)'; g.lineWidth = 4; path();
      g.setLineDash(JET_DASH); g.lineDashOffset = -time * 140; g.strokeStyle = 'rgba(240,252,255,.95)'; g.lineWidth = 1.5; path(); g.setLineDash(NO_DASH);
      g.globalCompositeOperation = 'lighter'; glow(g, x1, y1, 16, 'rgba(150,215,255,.8)', 0.6 * k);
      g.globalCompositeOperation = 'source-over'; g.strokeStyle = 'rgba(235,250,255,.8)'; g.lineWidth = 1.2; ringE(g, x1, y1 + 6, 8 + Math.sin(time * 20) * 2, 3);
      if (B && reach >= 1 && Math.random() < 0.7) addP(B, { x:x1 + rand(-4, 4), y:y1, vx:rand(-70, 70), vy:-rand(30, 90), g:260, drag:0.8, life:0.5, max:0.5, size:1.6, color:pickOne(['#cff0ff', '#9fd8ff', '#ffffff']), kind:'mote' });
    },
    a3dome(g, f, a, B) { // Protego Maxima: a great hexagon-lattice dome over an area
      const age = f.max - f.t, grow = easeOut(Math.min(1, age / 0.35)), k = Math.min(1, f.t / 0.5), time = B ? B.time || 0 : age;
      const r = f.r * grow, rb = Math.max(20, Math.round(f.r / 20) * 20), sp = domeSprite(rb), sc = r / rb;
      g.globalAlpha = k * (0.75 + 0.12 * Math.sin(time * 3));
      g.drawImage(sp, f.x - (rb + 4) * sc, f.y - (rb * 0.85 + 4) * sc, sp.width * sc, sp.height * sc);
      g.globalCompositeOperation = 'lighter';
      const hh = r * 0.85, bandH = ((time * 0.6) % 1) * hh, bw = r * Math.sqrt(Math.max(0, 1 - (bandH / hh) * (bandH / hh)));
      g.globalAlpha = k * 0.45; g.drawImage(glowSprite('rgba(220,240,255,.9)'), f.x - bw, f.y - bandH - 8, bw * 2, 16);
      g.globalAlpha = k;
      for (let i = f.hits ? f.hits.length - 1 : -1; i >= 0; i--) {
        const h = f.hits[i], ha = (h.t0 - f.t) / 0.5;
        if (ha >= 1 || ha < 0) { f.hits.splice(i, 1); continue; }
        g.strokeStyle = `rgba(230,245,255,${(1 - ha).toFixed(3)})`; g.lineWidth = 2.5 * (1 - ha) + 0.5; ringE(g, h.x, h.y, 4 + ha * 26, 3 + ha * 18);
        glow(g, h.x, h.y, 16, 'rgba(200,230,255,.9)', 1 - ha);
      }
      g.strokeStyle = `rgba(220,240,255,${(0.5 * k).toFixed(3)})`; g.lineWidth = 2; g.beginPath(); g.ellipse(f.x, f.y, r, r * 0.42, 0, 0, TAU); g.stroke();
    },
  };
  const SHARDS = [[[0, -4], [3, 2], [-2, 3]], [[-3, -3], [3, -2], [0, 4]], [[0, -3], [4, 1], [-3, 1]], [[-2, -4], [2, -1], [1, 4], [-3, 2]], [[0, -5], [2, 3], [-2, 2]], [[-3, -2], [4, -3], [2, 3]], [[-1, -3], [3, 0], [-1, 3]], [[-2, -2], [2, -3], [3, 2], [-2, 3]]];
  const JET_DASH = [8, 6], NO_DASH = [];
  const raysSprite = () => spr('a3rays', 128, 128, g => {
    g.translate(64, 64); g.fillStyle = 'rgba(255,250,225,.6)';
    for (let i = 0; i < 16; i++) { const a = i * TAU / 16, w = i % 2 ? 0.05 : 0.09, L = i % 2 ? 46 : 62; poly(g, [[0, 0], [Math.cos(a - w) * L, Math.sin(a - w) * L], [Math.cos(a + w) * L, Math.sin(a + w) * L]]); }
    g.globalCompositeOperation = 'destination-in';
    const gr = g.createRadialGradient(0, 0, 4, 0, 0, 64); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(-64, -64, 128, 128);
  });
  // The dome, baked per radius bucket: tinted shell, clipped hexagon lattice, bright rim
  function domeSprite(rb) {
    return spr('a3dome' + rb, rb * 2 + 8, rb * 0.85 + rb * 0.42 + 8, g => {
      const ox = rb + 4, oy = rb * 0.85 + 4, ry = rb * 0.85, gy = rb * 0.42;
      g.translate(ox, oy);
      const shell = () => { g.beginPath(); g.ellipse(0, 0, rb, ry, 0, Math.PI, TAU); g.ellipse(0, 0, rb, gy, 0, 0, Math.PI); g.closePath(); };
      shell(); g.fillStyle = 'rgba(150,200,255,.13)'; g.fill();
      g.save(); shell(); g.clip();
      const s = 10, hh = s * Math.sqrt(3);
      g.strokeStyle = 'rgba(210,235,255,.42)'; g.lineWidth = 1;
      for (let row = 0; row * hh * 0.5 < ry + gy + hh; row++) for (let col = 0; col * s * 1.5 < rb * 2 + s * 2; col++) {
        const cx = -rb + col * s * 1.5, cy = gy - row * hh * 0.5 - (col % 2 ? hh * 0.25 : 0);
        g.beginPath(); for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3; g.lineTo(cx + Math.cos(an) * s * 0.55, cy + Math.sin(an) * s * 0.55); } g.closePath(); g.stroke();
      }
      const gr = g.createLinearGradient(0, -ry, 0, gy); gr.addColorStop(0, 'rgba(230,245,255,.28)'); gr.addColorStop(1, 'rgba(230,245,255,0)');
      g.fillStyle = gr; g.fillRect(-rb, -ry, rb * 2, ry + gy);
      g.restore();
      g.strokeStyle = 'rgba(225,242,255,.9)'; g.lineWidth = 2.2; g.beginPath(); g.ellipse(0, 0, rb, ry, 0, Math.PI, TAU); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1; g.beginPath(); g.ellipse(0, 0, rb * 0.92, ry * 0.92, 0, Math.PI * 1.12, Math.PI * 1.4); g.stroke();
    });
  }

  /* ================= the player's new spells ================= */
  const SPELL_COL = { lumos:'#fff6d0', reducto:'#9fd8ff', aguamenti:'#6ac8ff', protegomax:'#cfe8ff' };
  // Called by index.html when the spell is cast: (x, y) = the clicked point (or the dome centre), r = radius,
  // dur = duration (Protego Maxima). The Reducto bolt itself is a shot { k:'hero', look:'xreducto', plate } (impact hook).
  function spellFx(B, kind, x, y, r, dur) {
    const ap = A(), tp = ap && ap.heroPos ? ap.heroPos(B) : { x, y:y - 40 }, col = SPELL_COL[kind] || '#fff';
    fx(B, { type:'castBurst', x:tp.x, y:tp.y, col, rot:Math.random() * TAU, big:kind === 'protegomax' || kind === 'lumos', t:0.35, max:0.35 });
    if (kind === 'lumos') {
      fx(B, { type:'a3lumos', x, y, r:r || 90, sx:tp.x, sy:tp.y, t:1.7, max:1.7 });
      for (let i = 0; i < qn(18); i++) { const an = Math.random() * TAU, v = rand(40, 140); addP(B, { x, y:y - 22, vx:Math.cos(an) * v, vy:Math.sin(an) * v * 0.6, g:0, drag:2, life:1.1, max:1.1, size:2.6, color:pickOne(['#fff6d0', '#ffffff', '#ffe9a0']), kind:'star' }); }
    } else if (kind === 'aguamenti') {
      fx(B, { type:'a3jet', x:tp.x, y:tp.y, x2:x, y2:y, follow:true, t:dur || 1.2, max:dur || 1.2 });
    } else if (kind === 'protegomax') {
      fx(B, { type:'a3dome', x, y, r:r || 110, hits:[], t:dur || 6, max:dur || 6 });
      fx(B, { type:'ring', x, y, r:10, r2:r || 110, color:'#cfe8ff', t:0.6, max:0.6, w:4, glow:true });
      sparks(B, x, y - 20, qn(24), ['#cfe8ff', '#ffffff'], 140, 0.6);
    } else if (kind === 'reducto') {
      sparks(B, tp.x, tp.y, 8, ['#9fd8ff', '#fff'], 90, 0.3);
    }
  }
  // An enemy shot / blow hits the Protego Maxima dome at (x, y): a ripple on the lattice
  function domeHit(B, x, y) {
    for (const f of B.fx) if (f.type === 'a3dome' && Math.hypot(x - f.x, (y - f.y) / 0.6) <= f.r * 1.05) { if (f.hits.length < 12) f.hits.push({ x, y, t0:f.t }); return true; }
    return false;
  }
  // Night layer: punches light holes (js/art.js nightLayer passes its hole(x, y, r, a))
  function lightHoles(B, hole) {
    for (const f of B.fx) {
      const a = f.max ? f.t / f.max : 0;
      if (f.type === 'a3lumos') { const p = 1 - a; if (p > 0.22) { const k = (p - 0.22) / 0.78, fl = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88; hole(f.x, f.y - 22, f.r * 2.8 * (0.5 + fl * 0.5), Math.min(1, fl * 1.2)); } }
      else if (f.type === 'a3dome') hole(f.x, f.y - f.r * 0.35, f.r * 1.1, 0.35 * Math.min(1, f.t / 0.5));
      else if (f.type === 'a3blast') hole(f.x, f.y, f.r * 1.6, a);
      else if (f.type === 'a3flame') hole(f.x, f.y, f.r * 2.2, a * 0.8);
      else if (f.type === 'a3revive' || f.type === 'a3nova') hole(f.x, f.y - 10, 50, a * 0.6);
    }
    for (const t of B.towers || []) if (t.k === 'lumpsluck' && (t.spec === 'a' || t.lvl >= 4)) hole(t.x, t.y, 34, 0.3); else if (t.k === 'lupin') hole(t.x - 13, t.y, 30, 0.4);
  }

  /* ================= road pieces: Ron's chess pieces, Tonks's decoy ================= */
  const PIECES = { pawn:0.9, cknight:1, queen:1, rook:1.05 };
  function pieceLook(k) {
    if (k.look && PIECES[k.look]) return k.look;
    if (k.look === 'decoy') return 'decoy';
    const o = k.owner; if (!o || o.k !== 'ron') return null;
    if (o.knight2 === k) return 'rook';
    if ((o.lvl || 1) < 3) return 'pawn';
    return o.spec === 'b' ? 'queen' : 'cknight';
  }
  // drawKnight hook: true when the blocker is one of this file's (chess piece or decoy)
  function drawKnight(g, k, time) {
    const look = pieceLook(k); if (!look) return false;
    if (look === 'decoy') { drawDecoy(g, k, time); return true; }
    if (k.hp <= 0) { // broken: black rubble and a fallen crown / head
      if (k.temp) return true;
      g.fillStyle = '#26232c'; for (let i = 0; i < 5; i++) ellipse(g, k.x - 8 + i * 4, k.y + 7 - (i % 2) * 2, 3, 2);
      g.fillStyle = '#4a4656'; ellipse(g, k.x + 3, k.y + 3, 4, 3); g.fillStyle = 'rgba(210,205,230,.4)'; ellipse(g, k.x + 2, k.y + 2, 1.6, 0.8);
      return true;
    }
    const m = k.march == null ? 1 : easeOut(clamp01(k.march));
    const x = k.hx != null ? k.hx + (k.x - k.hx) * m : k.x, y = k.hy != null ? k.hy + (k.y - k.hy) * m : k.y;
    const walking = m < 1, ph = k.ph != null ? k.ph : k.x * 0.07;
    const hop = walking ? Math.abs(Math.sin(time * 9 + ph)) * 6 : 0;
    const dir = walking ? (k.x >= (k.hx != null ? k.hx : k.x) ? 1 : -1) : (k.face || -1);
    const fight = k.fight > 0, strike = fight ? Math.max(0, Math.sin(time * 12 + ph)) : 0;
    const rise = k.rise == null ? 1 : clamp01(k.rise), f = k.maxHp ? k.hp / k.maxHp : 1;
    const crack = f < 0.34 ? 2 : f < 0.67 ? 1 : 0;
    g.save();
    if (k.temp) g.globalAlpha = Math.min(1, (k.life == null ? 1 : k.life) / 0.4, 0.3 + m * 3);
    g.fillStyle = 'rgba(0,0,0,.35)'; ellipse(g, x, y + 8, 9 * (1 - hop * 0.04), 3);
    g.translate(x, y + 8 - hop); g.scale(dir, 0.3 + 0.7 * rise);
    const rot = look === 'cknight' ? -strike * 0.35 : strike * 0.16 + (walking ? Math.sin(time * 9 + ph) * 0.06 : 0);
    drawPieceAt(g, look, crack, strike * 3, 0, FS * PIECES[look], rot);
    if (fight && strike > 0.85) { g.globalCompositeOperation = 'lighter'; glow(g, 10, -PIECE_H[look] * FS * 0.6, 8, look === 'queen' ? 'rgba(255,225,140,.9)' : 'rgba(230,225,255,.8)', 0.7); }
    g.restore();
    if (rise < 1) { g.strokeStyle = `rgba(150,140,125,${(1 - rise).toFixed(3)})`; g.lineWidth = 2; ringE(g, x, y + 8, 10 + rise * 8, 3 + rise * 3); }
    return true;
  }
  function drawDecoy(g, k, time) { // Tonks in disguise: a shimmering copy of her that waves the enemies on
    if (k.hp <= 0) return;
    const o = LOOK.tonks, m = k.march == null ? 1 : easeOut(clamp01(k.march));
    const x = k.hx != null ? k.hx + (k.x - k.hx) * m : k.x, y = k.hy != null ? k.hy + (k.y - k.hy) * m : k.y;
    const ph = k.ph || 0, facing = k.face || -1, fi = ((Math.floor((time * 2.2 + ph) / TAU * 4) % 4) + 4) % 4, br = BR4[fi];
    g.save();
    g.globalAlpha = Math.min(1, (k.life == null ? 1 : k.life) / 0.4, 0.3 + m * 3) * (Math.sin(time * 23 + ph) > 0.86 ? 0.45 : 0.85);
    g.translate(x, y + 8); g.scale(FS, FS);
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 0, -10, 18, 'rgba(255,120,210,.6)', 0.35 + 0.1 * Math.sin(time * 5)); g.restore();
    g.fillStyle = 'rgba(0,0,0,.3)'; ellipse(g, 0, 0, 6, 2.2);
    const bs = bodySprite('tonks', o, 1, '', facing, fi, TONKS_HAIR[Math.floor(time * 0.7 + ph) % TONKS_HAIR.length], null);
    g.save(); g.globalAlpha *= 0.3; g.drawImage(bs, -BOX_OX + Math.sin(time * 7) * 1.5, -BOX_OY, BOX_W, BOX_H); g.restore();
    g.save(); g.scale(o.s, o.s);
    const sx = -2 * facing, sy = -14 + br, wv = Math.sin(time * 9 + ph) * 2.5; // the beckoning arm, waving over the head
    g.strokeStyle = shade(o.robe, -0.1); g.lineWidth = 3.2; g.lineCap = 'round'; line(g, sx, sy, sx - facing * 2 + wv, sy - 11);
    g.fillStyle = o.skin; circle(g, sx - facing * 2 + wv, sy - 11, 1.5);
    g.restore();
    g.drawImage(bs, -BOX_OX, -BOX_OY, BOX_W, BOX_H);
    g.save(); g.scale(o.s, o.s); g.strokeStyle = shade(o.robe, 0.08); g.lineWidth = 3.4; line(g, 2 * facing, sy, 2 * facing + facing * 4, sy + 7); g.restore();
    g.restore();
  }
  function summonGone(B, k) {
    const look = pieceLook(k); if (!look) return false;
    if (look === 'decoy') { decoyPop(B, k.x, k.y); return true; }
    smoke(B, k.x, k.y + 4, 8, '60,56,70', 5, 14);
    for (let i = 0; i < 8; i++) addP(B, { x:k.x + rand(-6, 6), y:k.y - rand(4, 20), vx:rand(-60, 60), vy:-rand(30, 90), g:300, drag:0.5, life:0.7, max:0.7, size:2, rot:Math.random() * 3, spin:rand(-8, 8), color:pickOne(['#26232c', '#3c3846', '#6a6478']), kind:'debris', floor:k.y + 8 });
    return true;
  }

  /* ================= runners and zones ================= */
  const hasRunner = look => look === 'wolf';
  function drawRunner(g, B, u, fc, a, time) { // Lupin's silver wolf racing along the road
    if (u.look !== 'wolf') return false;
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * 0.5;
    g.drawImage(glowSprite('rgba(180,220,255,.8)'), u.x - fc * 36 - 46, u.y - 2, 92, 16); g.restore();
    glow(g, u.x, u.y - 14, 40, 'rgba(160,210,255,.6)', 0.45 * a);
    for (let k = 2; k >= 0; k--) {
      g.save(); g.globalAlpha = a * (k ? 0.25 / k : 1); g.translate(u.x - fc * k * 16, u.y + 6); g.scale(fc, 1);
      drawWolf(g, 0, 0, FS * 1.5, Math.floor(time * 13 - k * 0.6) & 3, k ? 0.2 : 0.9, time); g.restore();
    }
    if (B && Math.random() < (quality() === 0 ? 0.2 : 0.5)) addP(B, { x:u.x - fc * 22 + rand(-6, 6), y:u.y - rand(2, 20), vx:-fc * rand(10, 30), vy:-rand(2, 10), g:0, drag:1.2, life:0.9, max:0.9, size:rand(8, 12), color:'rgba(215,235,255,.75)', kind:'mist' });
    return true;
  }
  const hasZone = look => look === 'bluebell' || look === 'potionpool';
  function drawZone(g, B, z, time) {
    if (!hasZone(z.look)) return false;
    const life = z.t / z.max, grow = Math.min(1, (1 - life) * 6), fade = Math.min(1, life * 4), r = z.rad * grow;
    g.save(); g.globalAlpha = fade;
    if (z.look === 'bluebell') { // Hermione's bluebell flames: cold blue fire on the road
      g.fillStyle = 'rgba(10,20,50,.45)'; ellipse(g, z.x, z.y + 8, r, r * 0.45);
      g.globalCompositeOperation = 'lighter';
      glow(g, z.x, z.y + 2, r * 1.1, 'rgba(70,130,255,.8)', 0.45 + Math.sin(time * 9) * 0.08);
      for (let i = 0; i < 9; i++) {
        const an = i * 2.4 + (z.rot || 0), rr = r * (0.15 + ((i * 0.31) % 0.75)), fx2 = z.x + Math.cos(an) * rr, fy = z.y + 8 + Math.sin(an) * rr * 0.42;
        const h = (9 + (i % 3) * 4) * grow * (0.8 + 0.2 * Math.sin(time * 14 + i * 1.7));
        g.fillStyle = i % 2 ? 'rgba(120,180,255,.85)' : 'rgba(60,110,255,.8)';
        g.beginPath(); g.moveTo(fx2 - 3.5, fy); g.quadraticCurveTo(fx2 - 2, fy - h * 0.6, fx2 + Math.sin(time * 11 + i) * 2, fy - h); g.quadraticCurveTo(fx2 + 2, fy - h * 0.6, fx2 + 3.5, fy); g.closePath(); g.fill();
      }
    } else { // a spilled potion: a coloured pool that bubbles
      const col = z.col || '#b8a8e8';
      g.globalAlpha = fade * 0.55; g.fillStyle = col; ellipse(g, z.x, z.y + 8, r, r * 0.42);
      g.globalAlpha = fade * 0.35; g.fillStyle = '#fff'; ellipse(g, z.x - r * 0.25, z.y + 6, r * 0.35, r * 0.1);
      g.globalAlpha = fade; g.strokeStyle = col; g.lineWidth = 1;
      for (let i = 0; i < 5; i++) { const q = (time * 0.9 + i * 0.37) % 1, bx = z.x + Math.cos(i * 2.3) * r * 0.6, by = z.y + 8 + Math.sin(i * 2.3) * r * 0.25; g.globalAlpha = fade * (1 - q); g.beginPath(); g.arc(bx, by - q * 4, 1 + q * 3, 0, TAU); g.stroke(); }
    }
    g.restore();
    return true;
  }

  /* ================= ability effects (js/art.js abNova / abStrike / abSummonFx / abZoneFx hooks) ================= */
  function abNova(B, t, look, R, hit) {
    if (look === 'confundo') { confundo(B, t.x, t.y, R); for (const e of hit || []) fx(B, { type:'confuse', e, t:1.4, max:1.4 }); return true; }
    if (look === 'mersong') { fx(B, { type:'a3song', x:t.x, y:t.y, R, rot:Math.random() * TAU, t:1.2, max:1.2 }); return true; }
    if (look === 'felixburst' || look === 'healwave' || look === 'tamewave') {
      fx(B, { type:'a3nova', look, x:t.x, y:t.y, R, rot:Math.random() * TAU, t:0.9, max:0.9 });
      const c = look === 'felixburst' ? ['#ffe9a0', '#fff'] : look === 'healwave' ? ['#c8ffd8', '#fff'] : ['#ffc080', '#fff'];
      for (let i = 0; i < qn(16); i++) { const an = Math.random() * TAU; addP(B, { x:t.x + Math.cos(an) * 10, y:t.y - 8, vx:Math.cos(an) * R, vy:Math.sin(an) * R * 0.5 - 20, g:0, drag:2, life:0.9, max:0.9, size:2.4, color:pickOne(c), kind:look === 'healwave' ? 'mote' : 'star' }); }
      if (look === 'tamewave') for (const e of hit || []) tame(B, e, 1.4);
      return true;
    }
    return false;
  }
  function abStrike(B, t, look, e) {
    if (!e) return false;
    if (look === 'checkmate') { fx(B, { type:'a3queen', x:e.x, y:e.y, R:60, t:1.0, max:1.0 }); for (let i = 0; i < 3; i++) decal(B, { kind:'crack', x:e.x, y:e.y + 9, r:16 + Math.random() * 12, rot:Math.random() * TAU, t:1.8 }); smoke(B, e.x, e.y + 6, 8, '90,84,96', 6, 12); shake(B, 0.2); return true; }
    if (look === 'bombmax') { fx(B, { type:'a3blast', x:e.x, y:e.y, r:90, big:true, rot:Math.random() * TAU, t:0.9, max:0.9 }); sparks(B, e.x, e.y, qn(40), ['#ff8030', '#ffd060', '#fff'], 220, 0.7, 100); smoke(B, e.x, e.y, 14, '60,50,46', 9, 24); decal(B, { kind:'scorch', x:e.x, y:e.y + 6, r:40, t:8 }); shake(B, 0.3); if (B) B.hitStop = Math.max(B.hitStop || 0, 0.05); return true; }
    if (look === 'sleepdraught') { const ap = A(), o = ap && ap.tip ? ap.tip(t) : t; fx(B, { type:'a3sleep', x:e.x, y:e.y, sx:o.x, sy:o.y, R:60, rot:Math.random() * TAU, t:1.6, max:1.6 }); return true; }
    if (look === 'bandagewrap') { fx(B, { type:'a3wrap', e, x:e.x, y:e.y, t:2, max:2 }); heal(B, t, { x:e.x, y:e.y, h:14 }); return true; }
    if (look === 'knightleap') { fx(B, { type:'a3leap', x:t.x, y:t.y, x2:e.x, y2:e.y, t:0.7, max:0.7 }); return true; }
    return false;
  }
  function abSummonFx(B, t, look, pos) {
    if (PIECES[look]) {
      smoke(B, pos.x, pos.y + 6, 10, '80,76,90', 6, 16);
      for (let i = 0; i < 3; i++) decal(B, { kind:'crack', x:pos.x, y:pos.y + 9, r:14 + Math.random() * 10, rot:Math.random() * TAU, t:1.6 });
      fx(B, { type:'ring', x:pos.x, y:pos.y + 8, r:4, r2:34, color:'#e8c46a', t:0.5, max:0.5, w:2.5, glow:true });
      sparks(B, t.x, t.y - 10, 10, ['#e8c46a', '#fff'], 90, 0.5);
      return true;
    }
    if (look === 'decoy') { decoyPop(B, pos.x, pos.y); return true; }
    return false;
  }
  function abZoneFx(B, look, x, y, rad, t) {
    if (look === 'bluebell') { fx(B, { type:'lob', x:t.x, y:t.y - 20, x2:x, y2:y, t:0.4, max:0.4, col:'#5a8aff' }); sparks(B, x, y, 10, ['#6a9aff', '#c8dcff'], 90, 0.5); return true; }
    if (look === 'potionpool') { fx(B, { type:'lob', x:t.x, y:t.y - 20, x2:x, y2:y, t:0.4, max:0.4, col:'#b8a8e8' }); smoke(B, x, y + 4, 6, '190,180,230', 5, 8); return true; }
    return false;
  }
  // Sigil glyphs for the abilities of this file (js/art.js drawGlyph default branch); ±10 units, colours already set
  function drawGlyph(g, k) {
    switch (k) {
      case 'book': g.fillRect(-7, -8, 13, 16); g.fillStyle = '#2a2018'; g.fillRect(-5, -8, 1.4, 16); g.fillRect(-2, -3, 6, 1.4); return true;
      case 'bat': poly(g, [[0, -2], [-9, -6], [-7, 2], [-4, 0], [-2, 4], [0, 1], [2, 4], [4, 0], [7, 2], [9, -6]]); circle(g, 0, -1, 2.6); return true;
      case 'wolfhead': poly(g, [[0, 9], [-6, 2], [-8, -9], [-3, -4], [3, -4], [8, -9], [6, 2]]); return true;
      case 'chess': circle(g, 0, -5, 3.4); poly(g, [[-3, -2], [3, -2], [5, 6], [-5, 6]]); g.fillRect(-7, 6, 14, 3); return true;
      case 'bottle': circle(g, 0, 3, 6); g.fillRect(-2, -8, 4, 6); g.fillStyle = '#2a2018'; g.fillRect(-2.6, -9, 5.2, 2); return true;
      case 'trident': line(g, 0, 10, 0, -6); line(g, -6, -4, 6, -4); line(g, -6, -4, -6, -9); line(g, 6, -4, 6, -9); line(g, 0, -6, 0, -10); return true;
      case 'cross': plus(g, 0, 0, 8); return true;
      case 'hourglass': poly(g, [[-6, -9], [6, -9], [0, 0]]); poly(g, [[-6, 9], [6, 9], [0, 0]]); return true;
      case 'reticle': g.beginPath(); g.arc(0, 0, 7, 0, TAU); g.stroke(); line(g, 0, -10, 0, -4); line(g, 0, 4, 0, 10); line(g, -10, 0, -4, 0); line(g, 4, 0, 10, 0); return true;
      case 'bandage': g.save(); g.rotate(-0.7); g.fillRect(-9, -3, 18, 6); g.fillStyle = '#2a2018'; circle(g, -2, 0, 0.8); circle(g, 2, 0, 0.8); g.restore(); return true;
      case 'egg': ellipse(g, 0, 1, 6, 8); g.fillStyle = '#2a2018'; circle(g, -2, -1, 1); circle(g, 2, 3, 1); return true;
      case 'dragon': poly(g, [[-9, 4], [-2, -2], [6, -6], [9, -3], [5, 0], [8, 4], [2, 2], [-4, 7]]); return true;
      default: return false;
    }
  }

  /* ================= ambient life (js/art.js towerTick hook) ================= */
  function towerTick(B, t, dt) {
    if (!has(t.k) || !B || quality() === 0) return;
    if (t.k === 'lumpsluck' && (t.spec === 'a' || t.lvl >= 4) && Math.random() < dt * 2) addP(B, { x:t.x + rand(-14, 14), y:t.y + rand(-4, 8), vx:0, vy:-rand(12, 24), g:0, drag:0.6, life:1, max:1, size:1.8, color:'#ffe9a0', kind:'star' });
    else if (t.k === 'sellok' && Math.random() < dt * 1.5) addP(B, { x:t.x + rand(-10, 10), y:t.y + 6, vx:0, vy:-rand(6, 14), g:0, drag:1, life:0.8, max:0.8, size:1.4, color:'#bfefff', kind:'mote' });
    else if (t.k === 'lupin' && t.alert && Math.random() < dt * 2) addP(B, { x:t.x - 16 + rand(-5, 5), y:t.y - rand(0, 10), vx:rand(-6, 6), vy:-rand(4, 10), g:0, drag:1.2, life:0.8, max:0.8, size:rand(5, 8), color:'rgba(215,235,255,.6)', kind:'mist' });
    else if (t.k === 'seamus' && t.sq > 0.15 && Math.random() < dt * 20) smoke(B, t.x + rand(-6, 6), t.y - 26, 1, '70,62,58', 3, 18);
  }

  /* ================= hero wands (Ollivander-style, canon woods and cores) ================= */
  // wood: [light, mid, dark]; handle: plain | ring | vine | carved | knobs; tip / glow: the core's colour
  const WANDS = {
    fuz:      { n:'Fűzfa pálca', core:'egyszarvúszőr', len:'14 hüvelyk', wood:['#e0d2aa', '#bca674', '#8a744a'], handle:'plain', tip:'#e8f4ff', glow:'rgba(220,240,255,.9)' },
    magyal:   { n:'Magyalfa pálca', core:'főnixtoll', len:'11 hüvelyk', wood:['#b8784a', '#8a4e26', '#4a2810'], handle:'ring', tip:'#ffd070', glow:'rgba(255,200,90,.9)' },
    szolo:    { n:'Szőlőtő pálca', core:'sárkányszívhúr', len:'10 3/4 hüvelyk', wood:['#d0a468', '#9a6a38', '#6a4420'], handle:'vine', tip:'#ff8a50', glow:'rgba(255,130,70,.9)' },
    gyertyan: { n:'Gyertyánfa pálca', core:'sárkányszívhúr', len:'10 1/4 hüvelyk', wood:['#6a5040', '#3e2a1c', '#1e140c'], handle:'carved', tip:'#ff5a3a', glow:'rgba(255,90,60,.9)' },
    bodza:    { n:'Bodzapálca', core:'thesztrálszőr', len:'15 hüvelyk', wood:['#ddd4c2', '#aa9e88', '#6a604e'], handle:'knobs', tip:'#c8ffd8', glow:'rgba(190,255,210,.9)', legendary:true },
  };
  // The wand along +x from 0 (pommel) to L (tip); det = icon-size detail (grain, highlights)
  function wandShape(g, w, L, det) {
    const th = L * 0.075, tt = L * 0.03, h0 = L * 0.3;
    g.lineJoin = 'round';
    g.fillStyle = w.wood[1]; // the tapered shaft
    g.beginPath(); g.moveTo(h0, -th * 0.6); g.lineTo(L, -tt * 0.5); g.lineTo(L, tt * 0.5); g.lineTo(h0, th * 0.6); g.closePath(); g.fill();
    g.fillStyle = w.wood[0]; g.beginPath(); g.moveTo(h0, -th * 0.6); g.lineTo(L, -tt * 0.5); g.lineTo(L, -tt * 0.1); g.lineTo(h0, -th * 0.2); g.closePath(); g.fill();
    // the handle
    const H = w.handle;
    g.fillStyle = H === 'carved' ? w.wood[2] : w.wood[1];
    if (H === 'carved') { g.beginPath(); g.moveTo(0, -th * 1.15); g.lineTo(h0, -th * 0.75); g.lineTo(h0, th * 0.75); g.lineTo(0, th * 1.15); g.closePath(); g.fill(); }
    else { g.beginPath(); g.moveTo(0, -th * 0.95); g.quadraticCurveTo(h0 * 0.5, -th * 0.7, h0, -th * 0.7); g.lineTo(h0, th * 0.7); g.quadraticCurveTo(h0 * 0.5, th * 0.7, 0, th * 0.95); g.closePath(); g.fill(); }
    g.fillStyle = w.wood[2]; ellipse(g, 0, 0, th * 0.55, th * 1.1); // pommel
    if (H === 'ring') { g.fillStyle = w.wood[2]; g.fillRect(h0 * 0.35, -th * 0.85, th * 0.5, th * 1.7); g.fillRect(h0 * 0.95, -th * 0.75, th * 0.45, th * 1.5); g.fillStyle = w.wood[0]; g.fillRect(h0 * 0.35, -th * 0.85, th * 0.5, th * 0.4); }
    else if (H === 'vine') { g.strokeStyle = w.wood[2]; g.lineWidth = th * 0.28; g.beginPath(); for (let i = 0; i <= 16; i++) { const x = i / 16 * h0 * 1.05, y = Math.sin(i / 16 * Math.PI * 4) * th * 0.6; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); if (det) { g.fillStyle = '#6a8a3a'; for (let i = 0; i < 3; i++) ellipse(g, h0 * (0.2 + i * 0.3), (i % 2 ? 1 : -1) * th * 0.9, th * 0.45, th * 0.22, i % 2 ? 0.5 : -0.5); } }
    else if (H === 'carved') { g.strokeStyle = w.wood[0]; g.lineWidth = th * 0.2; for (let i = 1; i < 4; i++) line(g, h0 * i / 4, -th * 0.9, h0 * i / 4 - th * 0.3, th * 0.9); g.fillStyle = '#b08a4a'; g.fillRect(h0 - th * 0.2, -th * 0.8, th * 0.4, th * 1.6); }
    else if (H === 'knobs') { g.fillStyle = w.wood[2]; for (let i = 0; i < 6; i++) { const x = L * (0.08 + i * 0.15), r = (i < 2 ? th : th * (0.85 - i * 0.08)) * 0.75; ellipse(g, x, 0, r * 0.9, r * 1.25); } g.fillStyle = w.wood[0]; for (let i = 0; i < 6; i++) ellipse(g, L * (0.08 + i * 0.15) - th * 0.15, -th * 0.35, th * 0.28, th * 0.2); }
    if (det) { g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = Math.max(0.5, th * 0.08); line(g, h0 + 2, th * 0.25, L * 0.92, tt * 0.15); }
  }
  // drawWand(g, id, hx, hy, tx, ty, time): js/art.js wizard() hook for the hero's wand (hand -> tip, figure units)
  function drawWand(g, id, hx, hy, tx, ty, time) {
    const w = WANDS[id] || WANDS.magyal, dx = tx - hx, dy = ty - hy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const bx = hx - ux * 2.2, by = hy - uy * 2.2, L = len + 2.2;
    g.save(); g.translate(bx, by); g.rotate(Math.atan2(dy, dx));
    g.scale(1, L * 0.075 < 0.7 ? 0.7 / (L * 0.075) : 1); // keep a readable thickness at figure scale
    wandShape(g, w, L, false);
    g.restore();
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, tx, ty, 2.6 + (w.legendary ? 1.6 : 0), w.glow, 0.35 + 0.15 * Math.sin(time * 3)); g.restore();
    g.fillStyle = w.tip; circle(g, tx, ty, 0.45);
  }
  // Selector icons (cached canvases / data URLs): the wand on a diagonal with its core glowing at the tip
  const wandIcons = {};
  function wandIconCanvas(id, size) {
    size = size || 64;
    const key = id + '@' + size; if (wandIcons[key]) return wandIcons[key];
    const w = WANDS[id] || WANDS.magyal, c = mk(size, size), g = c.getContext('2d'), art = mk(size, size), a = art.getContext('2d');
    const s = size / 64;
    a.scale(s, s); a.translate(10, 54); a.rotate(-Math.PI / 4);
    wandShape(a, w, 62, true);
    const sil = mk(size, size), sg = sil.getContext('2d'); // dark outline halo like js/icons.js
    sg.drawImage(art, 0, 0); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = '#1a1326'; sg.fillRect(0, 0, size, size);
    const tx = (10 + Math.cos(-Math.PI / 4) * 62) * s, ty = (54 + Math.sin(-Math.PI / 4) * 62) * s;
    g.globalCompositeOperation = 'lighter'; g.drawImage(glowSprite(w.glow), tx - 14 * s, ty - 14 * s, 28 * s, 28 * s); g.globalCompositeOperation = 'source-over';
    const o = Math.max(0.8, size / 40);
    for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4; g.drawImage(sil, Math.cos(an) * o, Math.sin(an) * o); }
    g.drawImage(art, 0, 0);
    g.fillStyle = '#ffffff'; star(g, tx, ty, 4 * s, 0);
    if (w.legendary) { g.fillStyle = '#ffe9a0'; star(g, 14 * s, 14 * s, 4 * s, 0.4); star(g, 22 * s, 7 * s, 2.4 * s, 0.4); }
    wandIcons[key] = c;
    return c;
  }
  const wandUrls = {};
  function wandIconURL(id, size) { const key = id + '@' + (size || 64); if (!wandUrls[key]) wandUrls[key] = wandIconCanvas(id, size).toDataURL(); return wandUrls[key]; }

  return {
    has, ready:() => true, LOOK, HOUSE_OF, HOUSE_PAL, RECOIL, SHOT_COL, SPELL_COL, FX, POTIONS, WANDS, HERM,
    drawFigure, tip, portrait, towerTick, drawShot, muzzle, impact,
    hermioneSpell, lumpsluckPotion, confundo, chain, heal, revive, felixLink, tame, decoyPop, steam,
    drawKnight, summonGone, hasRunner, drawRunner, hasZone, drawZone, abNova, abStrike, abSummonFx, abZoneFx, drawGlyph,
    spellFx, domeHit, lightHoles, drawWand, wandIconCanvas, wandIconURL,
    drawPiece:drawPieceAt, drawWolf, drawBat, // for tools/allies2-test.html
  };


})();
