'use strict';
/*
 * Persistent home base "A bázis" (v0.9, hero rooms v1.1): fourteen locations in Hogwarts and Hogsmeade, each with three levels, bought
 * with wand-core materials earned in battles (unikornisszőr, sárkányszívhúr, főnixtoll). Stored separately from the run
 * and the star tree in localStorage 'roxfort-vedelem-base-v1'. The base unlocks content; index.html reads the effects:
 *   BASE.val(key)  -> number   sum of the numeric effects of all built levels (fractions: 0.1 = +10 %)
 *   BASE.list(key) -> string[] union of the list effects (spells, potions)
 *   BASE.flag(key) -> boolean  true if a built level sets the flag
 * Progress gates: BASE.note('elite' | 'boss' | 'win') feeds the location locks (see GATES). Materials income:
 * BASE.addMats({ unikornis, sarkany, fonix }).
 */
const BASE = (() => {
  const KEY = 'roxfort-vedelem-base-v1';
  const VERSION = 1;
  const MATS = ['unikornis', 'sarkany', 'fonix'];
  const MAT_INFO = {
    unikornis:{ name:'unikornisszőr', short:'Unikornisszőr', icon:'unicorn_hair', color:'#e8eefc' },
    sarkany:  { name:'sárkányszívhúr', short:'Sárkányszívhúr', icon:'dragon_heartstring', color:'#ff7a52' },
    fonix:    { name:'főnixtoll', short:'Főnixtoll', icon:'phoenix_feather', color:'#ffb43a' },
  };
  // Active spells (Könyvtár) and potions (Bájitaltan-pince): names for UI text; the gameplay lives in index.html.
  const SPELLS = {
    incendio:  { name:'Incendio', text:'tűzcsóva az ellenfelekre' },
    petrificus:{ name:'Petrificus Totalus', text:'megdermeszti az ellenfeleket' },
    leviosa:   { name:'Wingardium Leviosa', text:'felemeli és visszaejti az ellenfelet' },
  };
  const POTIONS = {
    felix:   { name:'Felix Felicis', text:'10 mp-ig minden találat kritikus' },
    erosito: { name:'Erősítő főzet', text:'+25 % sebzés egy csatára' },      // [ellenőrizendő] Hungarian name
    gyogyito:{ name:'Gyógyító bájital', text:'+6 pajzs' },                   // [ellenőrizendő] Hungarian name
  };

  const C = (u, s, f) => ({ unikornis:u || 0, sarkany:s || 0, fonix:f || 0 });

  /*
   * Location data. area: 'castle' | 'village'. gate: id in GATES that must be met before level 1 (null = open).
   * levels[i] = level i+1: cost, fx ([key, value] pairs: number = summed, true = flag, string[] = list),
   * text (Hungarian, what this level gives), gate (optional extra gate for this level).
   */
  const LOCS = [
    { id:'nagyterem', name:'Nagyterem', area:'castle', icon:'candle', gate:null,
      flav:'Lebegő gyertyák, elvarázsolt mennyezet és a négy ház asztala.',
      levels:[
        { cost:C(8), fx:[['draft', 1], ['draft_cards', 2], ['draft_picks', 1]],
          text:'Menet elején +1 kezdő szövetséges: választás 2 kártyából' },
        { cost:C(14, 3), fx:[['draft', 1], ['draft_cards', 1]],
          text:'A kezdő szövetséges-választás 3 kártyából' },
        { cost:C(24, 5, 3), fx:[['draft', 1], ['draft_picks', 1]], gate:'win',
          text:'Két kezdő szövetséget választhatsz a 3 kártyából' },
      ] },
    { id:'szukseg', name:'Szükség Szobája', area:'castle', icon:'door', gate:'elite',
      flav:'Csak annak nyílik meg, akinek igazán szüksége van rá.',
      levels:[
        { cost:C(7), fx:[['start_star_diak', 1]], text:'A Diák +1 képzettségi szinttel indul' },
        { cost:C(13, 3), fx:[['start_star_all', 1]], text:'Minden kezdő szövetséges +1 képzettségi szinttel indul' },
        { cost:C(22, 4, 2), fx:[['rest_plus', true]], text:'A pihenőhelyeken egy további lehetőség is van' },
      ] },
    { id:'konyvtar', name:'Könyvtár', area:'castle', icon:'books', gate:null,
      flav:'A zárolt részlegben veszélyes varázslatok várnak.',
      levels:[
        { cost:C(8), fx:[['spells', ['incendio']]], text:'Aktív varázslat csatában: Incendio (tűzcsóva)' },
        { cost:C(14, 3), fx:[['spells', ['petrificus']]], text:'Aktív varázslat: Petrificus Totalus (megdermeszt)' },
        { cost:C(24, 5, 3), fx:[['spells', ['leviosa']]], text:'Aktív varázslat: Wingardium Leviosa (felemel és visszaejt)' },
      ] },
    { id:'bajitaltan', name:'Bájitaltan-pince', area:'castle', icon:'cauldron', gate:null,
      flav:'Fortyogó üstök a pincében, polcokon üvegcsék.',
      levels:[
        { cost:C(6), fx:[['potion_slots', 1], ['potions', ['gyogyito', 'erosito']]],
          text:'1 bájital-hely: menet elején egy véletlen főzet (Gyógyító bájital vagy Erősítő főzet)' },
        { cost:C(12, 2), fx:[['potion_choice', true]], text:'A főzetet választhatod, nem véletlen' },
        { cost:C(20, 4, 2), fx:[['potion_slots', 1], ['potions', ['felix']]], text:'2. bájital-hely, és Felix Felicis is főzhető' },
      ] },
    { id:'bagolyhaz', name:'Bagolyház', area:'castle', icon:'owl', gate:null,
      flav:'Baglyok százai a torony gerendáin.',
      levels:[
        { cost:C(6), fx:[['owl_events', true]], text:'Új események: bagolyposta érkezik a térképen' },
        { cost:C(12, 2), fx:[['event_bonus', 0.5]], text:'Az események jutalma +50 %' },
        { cost:C(20, 4, 2), fx:[['scout', true]], text:'Felderítés: a következő szint lehetőségei előre látszanak' },
      ] },
    { id:'gyengelkedo', name:'Gyengélkedő', area:'castle', icon:'bed', gate:null,
      flav:'Madam Pomfrey mindenkit rendbe hoz.',
      levels:[
        { cost:C(6), fx:[['max_hp', 2]], text:'+2 max. pajzs' },
        { cost:C(12, 2), fx:[['rest_heal', 0.3]], text:'A pihenőhelyek +30 %-kal többet gyógyítanak' },
        { cost:C(20, 4, 2), fx:[['act_heal', 5]], text:'Minden felvonás főellensége után +5 pajzs' },
      ] },
    { id:'hagrid', name:'Hagrid kunyhója', area:'castle', icon:'pumpkin', gate:null,
      flav:'A Tiltott Rengeteg szélén, tökök és Agyar társaságában.',
      levels:[
        { cost:C(6), fx:[['creature_discount', 0.15]], text:'A lények (Csikócsőr, kentaurok) 15 %-kal olcsóbbak' },
        { cost:C(12, 2), fx:[['unlock_grop', true]], text:'Új szövetséges: Grop, Hagrid óriás féltestvére' },
        { cost:C(20, 4, 2), fx:[['creature_dmg', 0.15]], text:'A lények +15 % sebzést okoznak' },
      ] },
    { id:'csillagvizsgalo', name:'Csillagvizsgáló torony', area:'castle', icon:'telescope', gate:'boss',
      flav:'A kastély legmagasabb tornya, távcsövekkel.',
      levels:[
        { cost:C(7), fx:[['range_all', 0.04]], text:'+4 % hatótáv minden szövetségesnek' },
        { cost:C(13, 3), fx:[['reveal', true]], text:'Csata előtt látod az ellenfelek hullámait' },
        { cost:C(22, 4, 2), fx:[['crit_chance', 0.03]], text:'+3 % kritikus találati esély' },
      ] },
    // Hero rooms (v1.1): permanent upgrades of the movable hero ("Roxfort védelmezője"); index.html reads hero_* keys.
    { id:'trofeaterem', name:'Trófeaterem', area:'castle', icon:'trophy', gate:null,
      flav:'Kupák, pajzsok és érmek üvegvitrinekben; itt áll a Kviddics-kupa is. Ron büntetésből fényesítette őket.',
      levels:[
        { cost:C(7), fx:[['hero_hp', 0.15], ['hero_dmg', 0.1]], text:'Hős: +15 % életerő és +10 % sebzés' },
        { cost:C(13, 3), fx:[['hero_xp', 0.25], ['hero_start_lv', 1]], text:'Hős: +25 % tapasztalat, és 1 szinttel magasabban kezdi a menetet' },
        { cost:C(22, 4, 2), fx:[['hero_sp', 1], ['hero_start_lv', 1], ['hero_ult_cd', 0.2]], gate:'win',
          text:'Hős: +1 képességpont és +1 kezdő szint; a végső varázslat 20 %-kal hamarabb töltődik' },
      ] },
    { id:'parbajklub', name:'Párbajklub', area:'castle', icon:'duel', gate:'elite',
      flav:'Lockhart párbajszakköre: a hosszú emelvényen két-két diák méri össze a pálcáját.',
      levels:[
        { cost:C(7), fx:[['hero_armor', 0.1]], text:'Hős: +10 % páncél (kevesebb sebzést kap)' },
        { cost:C(13, 3), fx:[['hero_regen', 0.5], ['hero_respawn', 0.25]], text:'Hős: +50 % életerő-visszatöltés, 25 %-kal hamarabb éled újra' },
        { cost:C(22, 5, 3), fx:[['hero_hp', 0.15], ['hero_dmg', 0.1], ['hero_armor', 0.05]], gate:'boss',
          text:'Hős: +15 % életerő, +10 % sebzés és +5 % páncél' },
      ] },
    { id:'mezesfalas', name:'Mézesfalás', area:'village', icon:'sweets', gate:null,
      flav:'Roxmorts édességboltja: csokibéka, cukorpálca, Bertie Bott-féle drazsé.',
      levels:[
        { cost:C(5), fx:[['shop_items', 1]], text:'A boltban +1 árucikk' },
        { cost:C(10, 2), fx:[['shop_discount', 0.1]], text:'10 % kedvezmény a boltban' },
        { cost:C(18, 3, 2), fx:[['act_choco', true]], text:'Minden felvonás elején egy ingyen Csokibéka (+3 pajzs)' },
      ] },
    { id:'haromsepru', name:'Három Seprű', area:'village', icon:'butterbeer', gate:null,
      flav:'Madam Rosmerta fogadója, a vajsör hazája.',
      levels:[
        { cost:C(6), fx:[['act_heal_flat', 3]], text:'Minden felvonás elején +3 pajzs' },
        { cost:C(12, 2), fx:[['vajsor_start', true]], text:'A menet Vajsör ereklyével indul' },
        { cost:C(20, 4, 2), fx:[['rest_more', true]], text:'Gyakrabban jönnek pihenőhelyek a térképen' },
      ] },
    { id:'szarnyasvadkan', name:'Szárnyas Vadkan', area:'village', icon:'boar', gate:'passage',
      flav:'Aberforth kocsmája; Ariana portréja mögött titkos átjáró vezet a kastélyba.',
      levels:[
        { cost:C(7), fx:[['act1_weaken', 0.1]], text:'Az I. felvonás ellenfelei −10 % életerővel jönnek' },
        { cost:C(13, 3), fx:[['unlock_aberforth', true]], text:'Új szövetséges: Aberforth Dumbledore' },
        { cost:C(22, 5, 3), fx:[['passage', true]], text:'Titkos átjáró: menetenként egyszer átugorhatsz egy szintet' },
      ] },
    { id:'posta', name:'Roxmortsi posta', area:'village', icon:'letter', gate:null,
      flav:'Baglyok minden méretben, gyors és lassú kézbesítéshez.',
      levels:[
        { cost:C(5), fx:[['start_gold', 30]], text:'+30 kezdő galleon' },
        { cost:C(10, 2), fx:[['battle_gold', 0.1]], text:'+10 % galleon a csatákból' },
        { cost:C(18, 3, 2), fx:[['relic_choices', 1]], text:'Ereklye-jutalomnál +1 választható ereklye' },
      ] },
  ];
  const byId = Object.fromEntries(LOCS.map(l => [l.id, l]));
  const MAX_LEVEL = 3;

  /* ---------- State + save (robust to missing / old / foreign data) ---------- */
  const state = { version:VERSION, mats:C(), earned:C(), spent:C(), levels:{}, prog:{ elite:0, boss:0, win:0 } };
  const num = v => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && isFinite(n) && n > 0 ? Math.floor(n) : 0; };
  function load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') return;
    // keep unknown top-level fields (forward compatibility), then sanitise the known ones
    for (const k of Object.keys(raw)) if (!(k in state)) state[k] = raw[k];
    for (const part of ['mats', 'earned', 'spent']) {
      const src = raw[part] && typeof raw[part] === 'object' ? raw[part] : {};
      for (const m of MATS) state[part][m] = num(src[m]);
    }
    if (raw.levels && typeof raw.levels === 'object') {
      for (const [id, lv] of Object.entries(raw.levels)) {
        // unknown ids are kept untouched (a later version may know them); known ids are clamped
        state.levels[id] = byId[id] ? Math.max(0, Math.min(MAX_LEVEL, num(lv))) : lv;
      }
    }
    if (raw.prog && typeof raw.prog === 'object') {
      for (const k of Object.keys(raw.prog)) state.prog[k] = num(raw.prog[k]);
    }
    state.version = Math.max(VERSION, num(raw.version));
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ } }
  load();

  /* ---------- Change listeners (UI refresh) ---------- */
  const listeners = [];
  function changed() {
    recompute(); save();
    for (const fn of listeners.slice()) { try { fn(state); } catch (e) { console.error(e); } }
  }
  function onChange(fn) {
    listeners.push(fn);
    return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
  }

  /* ---------- Progress gates ---------- */
  const metaWins = () => {
    try { return (typeof META !== 'undefined' && META.state) ? Math.max(META.state.winsTotal || 0, 0) : 0; } catch (e) { return 0; }
  };
  // Fallbacks keep the gates working even if only addMats is wired: an elite (or boss) win pays sárkányszívhúr,
  // an act boss pays főnixtoll.
  const GATES = {
    elite:{ text:'Nyerj meg egy elit csatát', ok:() => state.prog.elite > 0 || state.prog.boss > 0 || state.earned.sarkany > 0 },
    boss: { text:'Győzd le az I. felvonás főellenségét', ok:() => state.prog.boss > 0 || state.prog.win > 0 || state.earned.fonix > 0 },
    win:  { text:'Nyerj meg egy teljes menetet', ok:() => state.prog.win > 0 || metaWins() > 0 },
    passage:{ text:'Előbb nyisd meg a Szükség Szobáját (onnan vezet az átjáró)', ok:() => level('szukseg') >= 1 },
  };
  function note(ev, n) {
    if (!GATES[ev] && !['elite', 'boss', 'win'].includes(ev)) return;
    state.prog[ev] = (state.prog[ev] || 0) + (n == null ? 1 : Math.max(0, n | 0));
    changed();
  }

  /* ---------- Rules ---------- */
  function level(id) { const v = state.levels[id]; return byId[id] && typeof v === 'number' ? v : 0; }
  const hasMats = cost => MATS.every(m => state.mats[m] >= (cost[m] || 0));
  function nextLevel(id) { const L = byId[id]; const lv = level(id); return L && lv < MAX_LEVEL ? L.levels[lv] : null; }
  function locked(id) {
    const L = byId[id]; if (!L) return null;
    if (L.gate && !GATES[L.gate].ok()) return GATES[L.gate].text;
    return null;
  }
  /*
   * Full status of a location: { level, max, next (level data or null), cost, state, reasons }.
   * state: 'max' (fully built), 'locked' (a gate is unmet), 'poor' (not enough materials), 'ok' (can upgrade now).
   */
  function status(id) {
    const L = byId[id];
    if (!L) return { level:0, max:MAX_LEVEL, next:null, cost:null, state:'locked', reasons:['Ismeretlen helyszín.'] };
    const lv = level(id), nx = nextLevel(id);
    if (!nx) return { level:lv, max:MAX_LEVEL, next:null, cost:null, state:'max', reasons:[] };
    const reasons = [];
    const lk = locked(id); if (lk) reasons.push(lk);
    if (nx.gate && !GATES[nx.gate].ok()) reasons.push(GATES[nx.gate].text);
    if (reasons.length) return { level:lv, max:MAX_LEVEL, next:nx, cost:nx.cost, state:'locked', reasons };
    if (!hasMats(nx.cost)) {
      const miss = MATS.filter(m => state.mats[m] < (nx.cost[m] || 0)).map(m => `${MAT_INFO[m].name} (${state.mats[m]}/${nx.cost[m]})`);
      return { level:lv, max:MAX_LEVEL, next:nx, cost:nx.cost, state:'poor', reasons:[`Nincs elég: ${miss.join(', ')}`] };
    }
    return { level:lv, max:MAX_LEVEL, next:nx, cost:nx.cost, state:'ok', reasons:[] };
  }
  const canUpgrade = id => status(id).state === 'ok';
  function upgrade(id) {
    if (!canUpgrade(id)) return false;
    const nx = nextLevel(id);
    for (const m of MATS) { state.mats[m] -= nx.cost[m] || 0; state.spent[m] += nx.cost[m] || 0; }
    state.levels[id] = level(id) + 1;
    changed();
    return true;
  }
  function addMats(obj) {
    if (!obj || typeof obj !== 'object') return Object.assign({}, state.mats);
    for (const m of MATS) {
      const v = Math.floor(Number(obj[m]) || 0);
      if (!v) continue;
      state.mats[m] = Math.max(0, state.mats[m] + v);
      if (v > 0) state.earned[m] += v;
    }
    changed();
    return Object.assign({}, state.mats);
  }
  // Dev / test only: wipes the base (levels, materials, progress).
  function reset() {
    state.mats = C(); state.earned = C(); state.spent = C(); state.levels = {}; state.prog = { elite:0, boss:0, win:0 };
    changed();
  }

  /* ---------- Effect registry ---------- */
  let sum = {}, lists = {}, flags = {};
  function recompute() {
    sum = {}; lists = {}; flags = {};
    for (const L of LOCS) {
      const lv = level(L.id);
      for (let i = 0; i < lv; i++) {
        for (const [k, v] of L.levels[i].fx) {
          if (typeof v === 'number') sum[k] = (sum[k] || 0) + v;
          else if (v === true) flags[k] = true;
          else for (const s of [].concat(v)) { (lists[k] = lists[k] || []); if (!lists[k].includes(s)) lists[k].push(s); }
        }
      }
    }
    for (const k of Object.keys(sum)) sum[k] = Math.round(sum[k] * 10000) / 10000;
  }
  recompute();
  const val = key => (sum[key] || 0) + (flags[key] ? 1 : 0);
  const list = key => (lists[key] ? lists[key].slice() : []);
  const flag = key => !!flags[key] || (sum[key] || 0) > 0;

  // Built levels / total, for the UI.
  function progress() {
    let built = 0; for (const L of LOCS) built += level(L.id);
    return { built, total:LOCS.length * MAX_LEVEL };
  }

  return {
    state, LOCS, MATS, MAT_INFO, SPELLS, POTIONS, GATES, MAX_LEVEL, KEY,
    byId:id => byId[id] || null,
    level, val, list, flag, addMats, canUpgrade, upgrade, reset, status, locked, note, onChange, progress,
  };
})();
