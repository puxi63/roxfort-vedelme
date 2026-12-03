'use strict';
/*
 * Persistent skill tree "A Roxfort csillagai" (v0.8, v2.0 currency): stars (csillagok) earned in the campaign
 * (level stars), by the Expedition act milestones and by feats buy permanent upgrades. 7 branches x 15 nodes +
 * 7 bridges = 112 nodes, single rank each, 266 stars in total. Stored separately from the run save
 * (localStorage 'roxfort-v2-meta'; v2.0 started fresh, the old v1 keys are ignored). state.points = unspent stars.
 *
 * Contract with the combat code (SPEC-v08.md): every node effect is a [key, value] pair on the modifier registry.
 *   META.mod(key)  -> number   sum of the numeric effects of all owned nodes (fractions: 0.05 = +5 %)
 *   META.list(key) -> string[] union of the list effects (start_allies, start_relics)
 *   META.flag(key) -> boolean  true if any owned node sets the flag (cup, phoenix_rebirth)
 *
 * Node fields: id, branch ('gr' ... 'ka', or 'br' for a bridge with `between`), num (1-15), ring (1-5), kind
 * (small / notable / keystone / capstone / bridge), cost, req (any-of parent ids), min (points needed in the branch),
 * gate (capstones: a victory condition), fx ([key, value] pairs), name, icon (a js/icons.js icon name), flavour,
 * pos ([radius step, lateral]).
 */
// Transitional: the drawn icons (js/icons.js) must exist before the UI renders; pages that do not include the file
// yet get it injected right after this script while the document is still parsing.
if (typeof ICON === 'undefined' && typeof document !== 'undefined' && document.readyState === 'loading' && document.currentScript) {
  document.write('<script src="' + document.currentScript.src.replace(/meta\.js(\?[^#]*)?$/, 'icons.js$1') + '"><\/script>');
}
const META = (() => {
  const KEY = 'roxfort-v2-meta';
  // points: unspent stars; earned: all stars ever received; actStars: Expedition act clears that paid their star,
  // as { "<fokozat>": [act1, act2, act3] } (v2.0)
  const state = { points:0, earned:0, nodes:{}, ascUnlocked:0, ascSel:0, ver:2, actStars:{} };
  try { Object.assign(state, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* storage unavailable */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }

  /* ---------- Tree constants ---------- */
  // v2.0 star costs (SPEC-v20): a branch costs 9x1 + 4x3 + 5 + 8 = 34, the whole sky 7 x 34 + 7 x 4 = 266 stars
  const KIND_COST = { small:2, notable:6, keystone:10, capstone:16, bridge:8 }; // stars; full tree 532 of ~540 obtainable
  const KIND_NAME = { small:'Kis csillag', notable:'Fényes csillag', keystone:'Kulcscsillag', capstone:'Csúcscsillag', bridge:'Híd-csillag' };
  // Stars that must already be spent IN THE BRANCH before a ring opens (v1 0/6/16/26/42 rescaled to the v2.0 costs:
  // ring 2 after two small stars, ring 3 after a ring-2 notable, and so on).
  const RING_MIN = { 1:0, 2:2, 3:6, 4:10, 5:16 };
  const BRIDGE_MIN = 6; // a bridge needs this many stars in BOTH neighbouring branches
  const KEYSTONE_CAP = 2;

  // Clockwise from the top of the sky. glow: line / aura colour on the night sky.
  const BRANCHES = [
    { id:'gr', name:'Griffendél', motto:'Bátorság', icon:'lion', c1:'#a8232a', c2:'#e8b84a', glow:'#ff6a4a' },
    { id:'ho', name:'Hollóhát', motto:'Bölcsesség', icon:'eagle', c1:'#2a4fa8', c2:'#c9a25e', glow:'#6aa8ff' },
    { id:'hu', name:'Hugrabug', motto:'Hűség', icon:'badger', c1:'#e0b02a', c2:'#2a2a2a', glow:'#ffd84a' },
    { id:'ma', name:'Mardekár', motto:'Ravaszság', icon:'snake', c1:'#1d7a45', c2:'#c8d0d8', glow:'#4fe08a' },
    { id:'fo', name:'Főnix Rendje', motto:'Tűz és újjászületés', icon:'phoenix', c1:'#d8641a', c2:'#ffd27a', glow:'#ff9a3a' },
    { id:'ds', name:'Dumbledore Serege', motto:'Együtt erősebbek', icon:'stag', c1:'#8fb4e0', c2:'#e8f4ff', glow:'#cfe6ff' },
    { id:'ka', name:'A kastély', motto:'Roxfort szövetségesei', icon:'castle', c1:'#3a9e98', c2:'#b8c6d0', glow:'#5ec8c0' },
  ];
  const branchById = Object.fromEntries(BRANCHES.map(b => [b.id, b]));

  // The shared shape of every branch: kind, any-of parents (by number) and sky position [radius step, lateral offset].
  // Three lanes grow outwards; the keystone (11) is an optional side star, the capstone (15) needs any ring-4 star.
  const SHAPE = {
    1:{ kind:'small', req:[], pos:[1, -1.0] },
    2:{ kind:'small', req:[], pos:[1, 0] },
    3:{ kind:'small', req:[], pos:[1, 1.0] },
    4:{ kind:'notable', req:[1, 2], pos:[2, -1.2] },
    5:{ kind:'small', req:[2], pos:[2, 0] },
    6:{ kind:'small', req:[2, 3], pos:[2, 1.2] },
    7:{ kind:'notable', req:[4], pos:[3, -1.5] },
    9:{ kind:'small', req:[4, 5], pos:[3, -0.5] },
    10:{ kind:'small', req:[5, 6], pos:[3, 0.5] },
    8:{ kind:'notable', req:[6], pos:[3, 1.5] },
    12:{ kind:'notable', req:[7, 9], pos:[4, -1.25] },
    11:{ kind:'keystone', req:[9, 10], pos:[4.05, 0] },
    13:{ kind:'small', req:[8, 10], pos:[4, 1.25] },
    14:{ kind:'small', req:[12, 13], pos:[4.65, 0] },
    15:{ kind:'capstone', req:[12, 13, 14], pos:[5.3, 0] },
  };
  const RING_OF = n => (n <= 3 ? 1 : n <= 6 ? 2 : n <= 10 ? 3 : n <= 14 ? 4 : 5);

  // Capstone gates. ok(s) reads the tracked victories; META.state.ascUnlocked is the fallback for older saves
  // (ascUnlocked = N means a run was won on level N-1, and at least N runs were won).
  const bestWin = () => Math.max(state.bestWin == null ? -1 : state.bestWin, state.ascUnlocked > 0 ? state.ascUnlocked - 1 : -1);
  const totalWins = () => Math.max(state.winsTotal || 0, state.ascUnlocked || 0);
  // v2.0: every capstone gate also opens with enough campaign stars (a player who never plays the Expedition)
  const campStars = () => { try { return typeof CAMPAIGN !== 'undefined' && CAMPAIGN.totalStars ? +CAMPAIGN.totalStars() || 0 : 0; } catch (e) { return 0; } };
  const GATES = {
    bella:{ text:'Nyerj meg egy expedíciót, vagy gyűjts 24 csillagot a Hadjáratban', ok:() => totalWins() >= 1 || campStars() >= 24 },
    win2:{ text:'Nyerj meg egy expedíciót a 2. fokozaton, vagy gyűjts 60 csillagot a Hadjáratban', ok:() => bestWin() >= 2 || campStars() >= 60 },
    wins3:{ text:'Nyerj meg összesen 3 expedíciót, vagy gyűjts 90 csillagot a Hadjáratban', ok:() => totalWins() >= 3 || campStars() >= 90 },
    win3:{ text:'Nyerj meg egy expedíciót a 3. fokozaton, vagy gyűjts 120 csillagot a Hadjáratban', ok:() => bestWin() >= 3 || campStars() >= 120 },
    win4:{ text:'Nyerj meg egy expedíciót a 4. fokozaton, vagy gyűjts 160 csillagot a Hadjáratban', ok:() => bestWin() >= 4 || campStars() >= 160 },
    win5:{ text:'Nyerj meg egy expedíciót az 5. fokozaton, vagy gyűjts 200 csillagot a Hadjáratban', ok:() => bestWin() >= 5 || campStars() >= 200 },
    wins5:{ text:'Nyerj meg összesen 5 expedíciót, vagy gyűjts 240 csillagot a Hadjáratban', ok:() => totalWins() >= 5 || campStars() >= 240 },
  };
  const CAP_GATE = { gr:'bella', ho:'win2', hu:'wins3', ma:'win3', fo:'win4', ds:'win5', ka:'wins5' };

  /*
   * Branch data: [num, name, icon, effects, flavour]. Effects use only the SPEC-v08 modifier keys:
   * numbers are summed (META.mod), strings / string arrays are list entries (META.list), true is a flag (META.flag).
   */
  const DATA = {
    gr:[
      [1, 'Bátorság', 'swords', { dmg_all:0.03 }, 'A bátrak háza.'],
      [2, 'Stupor', 'stupor', { dmg_diak:0.12 }, 'Piros fénycsóva a pálca hegyéről.'],
      [3, 'A Kövér Dáma jelszava', 'portrait', { start_ve:10 }, 'A portré mögött a klubhelyiség melege vár.'],
      [4, 'Griffendél kardja', 'sword', { start_relics:'kard' }, 'Csak igazi griffendéles húzhatja elő a Teszlek Süvegből.'],
      [5, 'Oroszlánszív', 'lion', { dmg_phys:0.06 }, ''],
      [6, 'Vakmerő roham', 'horn', { early_wave_ve:8 }, 'Aki előbb indul, többet kap.'],
      [7, 'Neville bátorsága', 'herb', { start_allies:'neville', dmg_neville:0.10 }, 'Neville kiállt Voldemort elé.'],
      [8, 'Hagrid barátsága', 'crossbow', { start_allies:'hagrid' }, ''],
      [9, 'Piros szikrák', 'spark', { crit_chance:0.03 }, ''],
      [10, 'Agyar', 'dog', { dmg_hagrid:0.12, rate_hagrid:0.06 }, 'Hagrid kutyája fél, de ott van.'],
      [11, 'Griffendél vakmerősége', 'flame', { dmg_all:0.15, crit_mult:0.3, max_hp:-4 }, 'Előre, gondolkodás nélkül — a kastély pajzsa gyengül.'],
      [12, 'Nagini vége', 'snake', { dmg_vs_elite:0.15, execute:0.03 }, 'Egyetlen kardcsapás a kígyó ellen.'],
      [13, 'Kviddicscsapat', 'broom', { rate_all:0.03 }, ''],
      [14, 'Oliver Wood visszatér', 'trophy', { rate_all:0.02, dmg_phys:0.04 }, 'A régi csapatkapitány is eljött a csatára.'],
      [15, 'Griffendél Godrik öröksége', 'lion', { dmg_all:0.08, dmg_phys:0.10, crit_chance:0.04, skill_start:1 }, 'Az alapító bátorsága minden védőben ott ég.'],
    ],
    ho:[
      [1, 'Bölcsesség', 'book_blue', { range_all:0.03 }, ''],
      [2, 'Bűbájtan', 'wand', { dmg_spell:0.05 }, ''],
      [3, 'A könyvtár', 'books', { upgrade_discount:0.04 }, 'Madam Cvikker szigorú, de a könyvek segítenek.'],
      [4, 'Flitwick tanítványa', 'wizard', { start_allies:'flitwick' }, ''],
      [5, 'Éles elme', 'target', { crit_chance:0.03 }, ''],
      [6, 'Capitulatus', 'disarm', { dmg_flitwick:0.12, rate_flitwick:0.06 }, ''],
      [7, 'Luna Lovegood', 'hare', { start_allies:'luna' }, ''],
      [8, 'A sasfejű kopogtató', 'eagle', { magic_pen:0.12, armor_pen:0.04 }, 'Csak az jut be, aki megfejti a talányt.'],
      [9, 'Nyúl patrónus', 'hare', { range_luna:0.10, slow_pct:0.04 }, ''],
      [10, 'Confundo', 'swirl', { confuse_chance:0.04 }, ''],
      [11, 'Hideg ész', 'snowflake', { crit_chance:0.10, crit_mult:0.5, rate_all:-0.08 }, 'Minden lövés kiszámított — de lassabb.'],
      [12, 'Hollóhát diadémja', 'diadem', { reward_choices:1 }, ''],
      [13, 'A Hollóhát-torony', 'tower', { range_all:0.04 }, ''],
      [14, 'Csillagvizsgáló torony', 'telescope', { crit_mult:0.15 }, ''],
      [15, 'Hollóháti Hedvig öröksége', 'eagle', { relic_choices:1, dmg_spell:0.10, magic_pen:0.08, range_all:0.04 }, 'Az alapító bölcsessége.'],
    ],
    hu:[
      [1, 'Szorgalom', 'wheat', { start_ve:10 }, ''],
      [2, 'Hűség', 'shield', { max_hp:2 }, ''],
      [3, 'Gringotts-széf', 'galleon', { start_gold:20 }, ''],
      [4, 'Bimba kertje', 'sprout', { start_allies:'bimba' }, ''],
      [5, 'Mézesfalás törzsvendég', 'sweets', { shop_discount:0.06 }, ''],
      [6, 'Vajsör-utánpótlás', 'butterbeer', { heal_after_battle:1 }, ''],
      [7, 'Mandragóra-sikoly', 'mandrake', { stun_dur:0.15, dmg_bimba:0.10 }, 'Fülvédőt fel!'],
      [8, 'Bőséges zsákmány', 'moneybag', { battle_gold:0.15 }, ''],
      [9, 'Ördöghurok', 'snare', { slow_pct:0.04, dmg_true:0.08 }, 'Minél jobban kapálózol, annál szorosabb.'],
      [10, 'A Kövér Fráter', 'ghost', { kill_ve:0.06 }, ''],
      [11, 'Rendíthetetlen hűség', 'castle', { max_hp:8, heal_after_battle:2, dmg_all:-0.08 }, 'A kastély kitart — a védők kevésbé támadnak.'],
      [12, 'Hugrabug kelyhe', 'trophy', { cup:true }, ''],
      [13, 'Cedric emlékére', 'star_glow', { max_hp:2 }, ''],
      [14, 'Gyógynövénytan', 'mushroom', { poison_dps:3, dot_dur:0.10 }, ''],
      [15, 'Hugrabug Helga öröksége', 'badger', { start_gold:40, heal_after_battle:2, tower_discount:0.06, max_hp:3 }, 'Az alapító mindenkit befogadott.'],
    ],
    ma:[
      [1, 'Ravaszság', 'gem', { kill_ve:0.06 }, ''],
      [2, 'Ambíció', 'scales', { sell_rate:0.08 }, ''],
      [3, 'Hideg számítás', 'ice', { enemy_speed:-0.03 }, ''],
      [4, 'Bájitaltan', 'felix', { start_relics:'felix' }, 'Egy üvegcse Felix Felicis minden menet elején.'],
      [5, 'Lumpsluck professzor', 'pineapple', { battle_gold:0.08 }, ''],
      [6, 'Bezoár', 'bezoar', { poison_dps:2 }, ''],
      [7, 'Időnyerő', 'timeturner', { start_relics:'idonyero' }, ''],
      [8, 'Sectumsempra', 'blood', { bleed_dps:4, dmg_phys:0.04 }, ''],
      [9, 'Petrificus totalus', 'petrify', { stun_dur:0.12 }, ''],
      [10, 'A Félvér Herceg könyve', 'book_red', { upgrade_discount:0.06 }, 'Jegyzetek a margón.'],
      [11, 'Mardekár ravaszsága', 'snake', { enemy_hp:-0.10, enemy_speed:-0.03, shop_discount:-0.15, sell_rate:-0.10 }, 'Gyengébb ellenfelek — drágább bolt, rosszabb eladás.'],
      [12, 'Mardekár medálja', 'locket', { enemy_armor:-0.08, slow_pct:0.05 }, ''],
      [13, 'A Véres Báró', 'ghost', { dot_dur:0.20 }, ''],
      [14, 'A mardekáros pincék', 'candle', { shred:0.02 }, ''],
      [15, 'Mardekár Malazár öröksége', 'snake', { enemy_hp:-0.05, enemy_speed:-0.04, poison_dps:3, kill_ve:0.10 }, 'Az alapító ravaszsága.'],
    ],
    fo:[
      [1, 'Incendio', 'flame', { dmg_fire:0.06 }, ''],
      [2, 'Lankadatlan éberség!', 'eye', { range_all:0.02, crit_chance:0.01 }, 'Rémszem Mordon jelszava.'],
      [3, 'Főnixtoll-pálca', 'phoenix_feather', { dmg_spell:0.04 }, ''],
      [4, 'Kingsley, az auror', 'lightning', { start_allies:'kingsley' }, ''],
      [5, 'Grimmauld tér 12.', 'house', { start_gold:15, start_ve:5 }, 'A Rend főhadiszállása.'],
      [6, 'Fawkes lángja', 'phoenix', { burn_dps:2 }, ''],
      [7, 'Molly Weasley', 'yarn', { start_allies:'molly' }, ''],
      [8, 'Lupin csokoládéja', 'chocolate', { heal_after_battle:1, dmg_vs_dementor:0.15 }, 'Dementorok után csokoládé jár.'],
      [9, 'Tonks alakváltása', 'masks', { confuse_chance:0.03 }, ''],
      [10, 'Mordon varázsszeme', 'moody_eye', { armor_pen:0.06, magic_pen:0.04 }, 'Mindenen átlát.'],
      [11, 'Főnixtűz', 'phoenix_fire', { dmg_fire:0.30, burn_dps:4, dmg_spell:-0.12, dmg_phys:-0.12 }, 'Minden lángba borul — a többi varázslat gyengül.'],
      [12, 'Fawkes könnye', 'tear', { heal_after_battle:2 }, 'A főnix könnye gyógyít.'],
      [13, 'Aberforth alagútja', 'tunnel', { start_ve:10 }, 'Ariana portréja mögött titkos út vezet a kastélyba.'],
      [14, 'Kingsley hiúz-patrónusa', 'cat', { dmg_kingsley:0.12, range_kingsley:0.08 }, ''],
      [15, 'A főnix újjászületése', 'phoenix', { phoenix_rebirth:true, dmg_fire:0.10 }, 'A főnix hamvaiból újjászületik.'],
    ],
    ds:[
      [1, 'Expecto patronum', 'stag', { dmg_patronus:0.08 }, ''],
      [2, 'Közös gyakorlás', 'handshake', { rate_all:0.02 }, ''],
      [3, 'Elvarázsolt galleon', 'da_coin', { early_wave_ve:5, start_gold:10 }, 'Hermione érméi jelzik a következő találkozót.'],
      [4, 'Weasley-ikrek', 'fireworks', { start_allies:'weasley' }, ''],
      [5, 'Stupor-gyakorlat', 'stupor', { dmg_diak:0.08, rate_diak:0.05 }, ''],
      [6, 'Protego', 'shield', { max_hp:2 }, ''],
      [7, 'Ezüst szarvas', 'stag', { dmg_vs_dementor:0.20, range_patronus:0.10 }, ''],
      [8, 'Weasley Varázsvicc Vállalat', 'sparkler', { splash_radius:0.15, dmg_weasley:0.12 }, ''],
      [9, 'Seamus robbantásai', 'blast', { dmg_fire:0.05, splash_radius:0.05 }, ''],
      [10, 'Cho hattyúja', 'swan', { range_patronus:0.10, dmg_patronus:0.04 }, ''],
      [11, 'Dumbledore Serege', 'fist', { rate_all:0.12, skill_start:1, start_ve:-30 }, 'Gyorsabb, képzettebb védők — de kevesebb varázserővel indulsz.'],
      [12, 'A Szükség Szobája', 'door', { tower_discount:0.06, upgrade_discount:0.04 }, 'Megadja, amire szükséged van.'],
      [13, 'Ernie vadkan-patrónusa', 'boar', { knockback:0.15 }, ''],
      [14, 'Hermione vidrája', 'otter', { pierce:1 }, ''],
      [15, 'A kis túlélő', 'lightning', { dmg_all:0.06, rate_all:0.05, skill_start:1, chain_jumps:1 }, 'A Serege vezetője.'],
    ],
    ka:[
      [1, 'Piertotum locomotor', 'armor', { knight_hp:0.10 }, ''],
      [2, 'Protego Maxima', 'protego', { max_hp:2 }, ''],
      [3, 'A konyha manói', 'pan', { dmg_manok:0.10, rate_manok:0.05 }, ''],
      [4, 'McGalagony parancsa', 'cat', { start_allies:'mcgalagony' }, ''],
      [5, 'Páncélos lovagok', 'swords', { knight_dps:0.12 }, ''],
      [6, 'Firenze csillagjóslása', 'star_glow', { dmg_kentaur:0.10, range_kentaur:0.08 }, ''],
      [7, 'Csikócsőr', 'hippogriff', { start_allies:'csikocsor' }, ''],
      [8, 'A kentaurok rohama', 'centaur', { start_allies:'kentaur' }, ''],
      [9, 'Kőfalak', 'wall', { max_hp:2, knight_hp:0.05 }, ''],
      [10, 'Csikócsőr karmai', 'feather', { dmg_csikocsor:0.12, knockback:0.10 }, ''],
      [11, 'Az utolsó bástya', 'bastion', { max_hp:6, knight_hp:0.30, knight_dps:0.20, range_all:-0.08 }, 'Erősebb falak és lovagok — rövidebb hatótáv.'],
      [12, 'Sipor és a házimanók', 'sock', { start_allies:'manok', dmg_manok:0.10 }, ''],
      [13, 'A Fúriafűz', 'willow', { knockback:0.10, stun_dur:0.05 }, ''],
      [14, 'Trelawney kristálygömbjei', 'crystal_ball', { dmg_true:0.10, dmg_vs_elite:0.04 }, ''],
      [15, 'A roxforti csata hősei', 'castle', { knight_hp:0.20, aura_radius:0.10, max_hp:3, tower_discount:0.05 }, 'Az egész kastély harcba száll.'],
    ],
  };

  // Bridges between neighbouring branches (clockwise): [a, b, name, icon, effects, flavour].
  const BRIDGES = [
    ['gr', 'ho', 'Teszlek Süveg', 'sorting_hat', { start_relics:'suveg' }, ''],
    ['ho', 'hu', 'Madam Pomfrey gyengélkedője', 'healing', { heal_after_battle:1, max_hp:1 }, ''],
    ['hu', 'ma', 'Mandragóra-főzet', 'cauldron', { poison_dps:2, stun_dur:0.05 }, ''],
    ['ma', 'fo', 'Piton kettős játéka', 'bat', { armor_pen:0.06, magic_pen:0.06, dmg_vs_elite:0.05 }, ''],
    ['fo', 'ds', 'A Szárnyas Vadkan', 'boar', { start_relics:'vajsor' }, 'Itt alakult meg a Serege, egy kör vajsör mellett.'],
    ['ds', 'ka', 'Tekergők Térképe', 'map', { start_relics:'terkep' }, ''],
    ['ka', 'gr', 'Hagrid kunyhója', 'hut', { rate_hagrid:0.08, dmg_csikocsor:0.08, start_ve:10 }, ''],
  ];

  const fxPairs = obj => Object.entries(obj);
  const NODES = [];
  for (const b of BRANCHES) {
    for (const [num, name, icon, fx, flavour] of DATA[b.id]) {
      const sh = SHAPE[num], ring = RING_OF(num);
      NODES.push({
        id:`${b.id}${String(num).padStart(2, '0')}`, branch:b.id, num, ring, kind:sh.kind, cost:KIND_COST[sh.kind],
        req:sh.req.map(r => `${b.id}${String(r).padStart(2, '0')}`), min:RING_MIN[ring],
        gate:sh.kind === 'capstone' ? CAP_GATE[b.id] : null, fx:fxPairs(fx), name, icon, flavour, pos:sh.pos,
      });
    }
  }
  BRIDGES.forEach(([a, b, name, icon, fx, flavour], i) => {
    NODES.push({ id:`br${i + 1}`, branch:'br', between:[a, b], num:0, ring:3, kind:'bridge', cost:KIND_COST.bridge,
      req:[], min:BRIDGE_MIN, gate:null, fx:fxPairs(fx), name, icon, flavour, pos:[3.6, 0] });
  });
  const byId = Object.fromEntries(NODES.map(n => [n.id, n]));

  if (!state.nodes || typeof state.nodes !== 'object') state.nodes = {};
  if (!state.actStars || typeof state.actStars !== 'object') state.actStars = {};
  if (!state.wins || typeof state.wins !== 'object') state.wins = {};
  if (state.winsTotal == null) state.winsTotal = 0;
  if (state.bestWin == null) state.bestWin = -1;

  /* ---------- Rules ---------- */
  const v = id => (byId[id] && state.nodes[id]) ? 1 : 0;
  const owned = id => v(id) > 0;
  function branchSpent(bid) {
    let s = 0;
    for (const n of NODES) if (n.branch === bid && owned(n.id)) s += n.cost;
    return s;
  }
  function spent() { return NODES.reduce((s, n) => s + (owned(n.id) ? n.cost : 0), 0); }
  function invest() { const o = {}; for (const b of BRANCHES) o[b.id] = branchSpent(b.id); return o; }
  const keystones = () => NODES.filter(n => n.kind === 'keystone' && owned(n.id)).length;
  const gateOk = n => !n.gate || GATES[n.gate].ok();

  /*
   * Full status of a node: state is 'owned', 'buy' (can be bought now), 'poor' (everything met but points),
   * 'locked' (a requirement is missing). reasons: the unmet requirements as Hungarian text.
   */
  function status(id) {
    const n = byId[id]; if (!n) return { state:'locked', reasons:['Ismeretlen csillag.'] };
    if (owned(id)) return { state:'owned', reasons:[] };
    const reasons = [];
    if (n.req.length && !n.req.some(owned)) reasons.push(`Előbb szerezd meg: ${n.req.map(r => byId[r].name).join(' vagy ')}`);
    if (n.kind === 'bridge') {
      for (const b of n.between) {
        const s = branchSpent(b);
        if (s < BRIDGE_MIN) reasons.push(`Legalább ${BRIDGE_MIN} csillag kell ebben az ágban: ${branchById[b].name} (most ${s})`);
      }
    } else if (n.min > 0) {
      const s = branchSpent(n.branch);
      if (s < n.min) reasons.push(`Legalább ${n.min} csillag kell ebben az ágban (most ${s})`);
    }
    if (n.kind === 'keystone' && keystones() >= KEYSTONE_CAP) reasons.push(`Egyszerre legfeljebb ${KEYSTONE_CAP} kulcscsillagod lehet`);
    if (!gateOk(n)) reasons.push(`Feltétel: ${GATES[n.gate].text}`);
    if (reasons.length) return { state:'locked', reasons };
    if (state.points < n.cost) return { state:'poor', reasons:[`Nincs elég csillagod (${state.points}/${n.cost})`] };
    return { state:'buy', reasons:[] };
  }
  const canBuy = id => status(id).state === 'buy';
  function buy(id) {
    if (!canBuy(id)) return false;
    state.points -= byId[id].cost; state.nodes[id] = 1; recompute(); save(); return true;
  }
  // Respec: every spent star comes back, free of charge.
  function reset() { state.points += spent(); state.nodes = {}; recompute(); save(); }
  function award(n) { n = Math.round(+n || 0); if (n <= 0) return; state.points += n; state.earned += n; save(); }
  /* v2.0 Expedition milestones: the first clear of each act on each fokozat pays one star (3 acts x 21 levels = 63).
   * Returns the stars paid now (0 if this act was already cleared on this fokozat). */
  function actClear(asc, act) {
    const a = Math.max(0, Math.min(20, asc | 0)), i = Math.max(1, Math.min(3, act | 0)) - 1;
    const row = Array.isArray(state.actStars[a]) ? state.actStars[a] : [false, false, false];
    if (row[i]) return 0;
    row[i] = true; state.actStars[a] = row;
    award(1);
    return 1;
  }
  const actCleared = (asc, act) => !!(Array.isArray(state.actStars[asc | 0]) && state.actStars[asc | 0][(act | 0) - 1]);
  // Called by index.html after a victory (= Bellatrix defeated) on difficulty `level`; feeds the capstone gates.
  function noteWin(level) {
    const l = Math.max(0, level | 0);
    state.wins[l] = (state.wins[l] || 0) + 1;
    state.winsTotal = (state.winsTotal || 0) + 1;
    state.bestWin = Math.max(state.bestWin == null ? -1 : state.bestWin, l);
    recompute(); save();
  }

  /* ---------- Modifier registry ---------- */
  let modSum = {}, modList = {}, modFlag = {};
  function recompute() {
    modSum = {}; modList = {}; modFlag = {};
    for (const n of NODES) {
      if (!owned(n.id)) continue;
      for (const [k, val] of n.fx) {
        if (typeof val === 'number') modSum[k] = (modSum[k] || 0) + val;
        else if (val === true) modFlag[k] = true;
        else for (const s of [].concat(val)) { (modList[k] = modList[k] || []); if (!modList[k].includes(s)) modList[k].push(s); }
      }
    }
    for (const k of Object.keys(modSum)) modSum[k] = Math.round(modSum[k] * 10000) / 10000; // tidy float sums
  }
  recompute();
  const mod = k => modSum[k] || 0;
  const list = k => (modList[k] || []).slice();
  const flag = k => !!modFlag[k];

  /* ---------- Hungarian effect texts ---------- */
  const TOWER = { diak:'Diák', patronus:'Patrónus', flitwick:'Flitwick professzor', bimba:'Bimba professzor', weasley:'Weasley-ikrek',
    hagrid:'Hagrid', mcgalagony:'McGalagony professzor', neville:'Neville Longbottom', luna:'Luna Lovegood', kingsley:'Kingsley Shacklebolt',
    molly:'Molly Weasley', csikocsor:'Csikócsőr', kentaur:'Kentaurok', manok:'Házimanók' };
  const RELIC = { felix:'Felix Felicis', idonyero:'Időnyerő', suveg:'Teszlek Süveg', kard:'Griffendél kardja', vajsor:'Vajsör',
    csokibeka:'Csokibéka', fonix:'Főnixkönny', terkep:'Tekergők Térképe', bodza:'Bodzapálca' };
  // [label, format]: 'pct' (fraction -> %), 'abs' (absolute fraction shown as %-points), 'flat', 'int'.
  const LABEL = {
    dmg_all:['sebzés minden szövetségesnek', 'pct'], dmg_phys:['fizikai sebzés', 'pct'], dmg_spell:['varázssebzés', 'pct'],
    dmg_fire:['tűzsebzés', 'pct'], dmg_patronus:['patrónus-sebzés', 'pct'], dmg_true:['valódi sebzés', 'pct'],
    dmg_vs_elite:['sebzés elit ellenfelek és a főellenség ellen', 'pct'], dmg_vs_dementor:['sebzés dementorok ellen', 'pct'],
    rate_all:['varázslási sebesség', 'pct'], range_all:['hatótáv', 'pct'], crit_chance:['esély kritikus találatra', 'abs'],
    crit_mult:['kritikus szorzó (alap ×2)', 'mult'], armor_pen:['a páncél ennyi részét figyelmen kívül hagyja', 'abs'],
    magic_pen:['a mágikus ellenállás ennyi részét figyelmen kívül hagyja', 'abs'], stun_dur:['bénítás hossza', 'pct'],
    slow_pct:['lassítás erőssége', 'abs'], burn_dps:['égés-sebzés másodpercenként', 'flat'], poison_dps:['méregsebzés másodpercenként', 'flat'],
    bleed_dps:['vérzés-sebzés másodpercenként', 'flat'], dot_dur:['égés, méreg és vérzés hossza', 'pct'], chain_jumps:['láncugrás', 'int'],
    pierce:['átütött célpont', 'int'], splash_radius:['területi hatás sugara', 'pct'], knockback:['visszalökés ereje', 'pct'],
    confuse_chance:['esély megzavarásra (Confundo)', 'abs'], shred:['páncéltörés találatonként', 'abs'],
    execute:['kivégzés: ennyi életerő alatt a közelharci fizikai találat azonnal legyőz', 'abs'],
    knight_hp:['kőlovagok életereje', 'pct'], knight_dps:['kőlovagok sebzése', 'pct'], aura_radius:['aurák sugara', 'pct'],
    enemy_speed:['ellenfelek sebessége', 'pct'], enemy_hp:['ellenfelek életereje', 'pct'], enemy_armor:['ellenfelek páncélja', 'abs'],
    start_ve:['varázserő minden csata elején', 'flat'], start_gold:['galleon a menet elején', 'flat'], max_hp:['maximális pajzs', 'flat'],
    heal_after_battle:['pajzs minden csata után', 'flat'], wave_heal:['pajzs minden hullám után', 'flat'],
    shop_discount:['kedvezmény a boltban', 'pct'], upgrade_discount:['kedvezmény a fejlesztésekre', 'pct'],
    tower_discount:['kedvezmény a szövetségesek lerakására', 'pct'], sell_rate:['visszakapott varázserő eladáskor', 'abs'],
    kill_ve:['varázserő legyőzött ellenfelekért', 'pct'], battle_gold:['galleon csaták után', 'pct'],
    early_wave_ve:['varázserő korai hullámindításért', 'flat'], reward_choices:['jutalom-választás csata után', 'int'],
    relic_choices:['ereklye-választás', 'int'], skill_start:['képzettségi szint a kezdő szövetségeseknek', 'int'],
  };
  // Keys where a positive value hurts the player.
  const BAD_IF_POSITIVE = new Set(['enemy_speed', 'enemy_hp', 'enemy_armor']);
  const num = x => String(Math.round(x * 100) / 100).replace('.', ',');
  function effectText(k, val) {
    if (k === 'start_allies') return { text:[].concat(val).map(t => `${TOWER[t] || t} már a menet elejétől veled harcol`).join('; '), bad:false };
    if (k === 'start_relics') return { text:`Minden menetet ezzel kezdesz: ${[].concat(val).map(r => RELIC[r] || r).join(', ')}`, bad:false };
    if (k === 'cup') return { text:'Menetenként egyszer: ha a pajzs elfogyna, visszatölt 8-ra', bad:false };
    if (k === 'phoenix_rebirth') return { text:'Menetenként egyszer a kastély a főnix lángjából újjászületik, ha elesne', bad:false };
    let label = '', fmt = 'pct';
    const m = /^(dmg|rate|range)_(\w+)$/.exec(k);
    if (LABEL[k]) [label, fmt] = LABEL[k];
    else if (m && TOWER[m[2]]) label = `${TOWER[m[2]]} ${m[1] === 'dmg' ? 'sebzése' : m[1] === 'rate' ? 'varázslási sebessége' : 'hatótávja'}`;
    else label = k;
    const DEARER = { shop_discount:'drágább a bolt', upgrade_discount:'drágább fejlesztés', tower_discount:'drágább lerakás' };
    if (val < 0 && DEARER[k]) return { text:`+${num(-val * 100)}% ${DEARER[k]}`, bad:true };
    const sign = val < 0 ? '−' : '+', a = Math.abs(val);
    let t;
    if (fmt === 'pct' || fmt === 'abs') t = `${sign}${num(a * 100)}% ${label}`;
    else if (fmt === 'mult') t = `${sign}${num(a)}× ${label}`;
    else t = `${sign}${num(a)} ${label}`;
    const bad = BAD_IF_POSITIVE.has(k) ? val > 0 : val < 0;
    return { text:t, bad };
  }
  const describe = id => (byId[id] ? byId[id].fx.map(([k, val]) => effectText(k, val)) : []);
  // One-line summary of a node's effects (purchase text, fallback list).
  const summary = id => describe(id).map(e => e.text).join(', ');

  /* ---------- Difficulty levels (fokozatok); every level keeps the modifiers of the ones below ---------- */
  const ASC = [
    { name:'Normál', desc:'Az alap nehézség.' },
    { name:'Másodéves', desc:'Az ellenfelek 15%-kal több életerővel indulnak.' },
    { name:'Harmadéves', desc:'Az ellenfelek 10%-kal gyorsabbak.' },
    { name:'Negyedéves', desc:'3-mal kisebb a kastély pajzsa.' },
    { name:'Ötödéves', desc:'Minden csatában eggyel több hullám jön.' },
    { name:'RBF-vizsga', desc:'Aki eléri a kastélyt, eggyel több pajzsot sebez.' },
    { name:'Hatodéves', desc:'A Mézesfalásban minden 20%-kal drágább.' },
    { name:'Hetedéves', desc:'Csaták elején 30-cal kevesebb varázserő.' },
    { name:'RAVASZ-vizsga', desc:'Az ellenfelek további 25% életerőt kapnak.' },
    { name:'Auror-kiképzés', desc:'30%-kal több ellenfél, és dementorok már az 1. szinttől.' },
    { name:'A roxforti csata', desc:'További 25% ellenfél, mind +30% életerővel és 8%-kal gyorsabban; Bellatrix kétszer olyan erős, és gyakrabban hoppanál.' },
  ];
  // Levels 11-20 "Sötét Jegy" (for the big tree). Runs started before v1.5 (no run.rulesV) keep the old step of
  // +12% life / +6% enemies per level and no rules. v1.5 runs (run.rulesV >= 15): +35% / +13% per level (index.html
  // DARK_STEP; the text below must follow it) and every
  // level adds one rule (rname, rule), all rules stack; index.html applies them (asc rule helpers).
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const DARK_RULES = [
    ['Sötét köd', 'minden szövetséges hatótávja 8%-kal kisebb.'],
    ['Fejvadászdíj', '20%-kal kevesebb galleon a csatákért.'],
    ['Inferusok', 'a legyőzött halálfalók 30%-a inferusként kel fel ugyanott.'],
    ['Átkozott tornyok', '35 mp-enként egy véletlen szövetséges 3 mp-re megátkozva (1,5 mp-cel előtte jelölés; a hős vagy a Protego hárítja).'],
    ['Elit kíséret', 'az elit csatákban eggyel több elit ellenfél jön.'],
    ['Gyógyuló sötétség', 'a 3 mp óta nem sebzett ellenfelek másodpercenként 1,5% életerőt gyógyulnak.'],
    ['Protego Diabolica', 'a halálfalók az első találatot teljesen elnyelik (látható pajzs).'],
    ['Lassú pálcák', 'a varázslataid 25%-kal lassabban töltődnek.'],
    ['Dementor-éj', 'dementorok már az I. felvonástól minden csatában, hullámonként eggyel több.'],
    ['Voldemort haragja', 'minden főellenség 80%-nál a 2., 45%-nál a 3. fázisba lép.'],
  ];
  for (let i = 0; i < 10; i++) ASC.push({ name:'Sötét Jegy ' + ROMAN[i], rname:DARK_RULES[i][0], rule:DARK_RULES[i][1], desc:DARK_RULES[i][0] + ': ' + DARK_RULES[i][1] });
  function setAsc(n) { state.ascSel = Math.max(0, Math.min(state.ascUnlocked, n)); save(); }
  function unlockAfterWin(level) {
    if (level >= state.ascUnlocked && level < ASC.length - 1) { state.ascUnlocked = level + 1; state.ascSel = level + 1; save(); return level + 1; }
    return 0;
  }
  // The Expedition star milestones of the chosen fokozat (one star per act, first clear only)
  function ascStarLine(n) {
    const got = [1, 2, 3].map(a => actCleared(n, a)), left = [1, 2, 3].filter((a, i) => !got[i]);
    return (left.length ? `Ezen a fokozaton még ${left.length} csillag jár: a(z) ${left.map(a => ['', 'I.', 'II.', 'III.'][a]).join(', ')} felvonás első teljesítéséért.`
      : 'Ezen a fokozaton mindhárom felvonás csillagát megszerezted.')
      + (state.ascUnlocked ? '' : ' Nyerj meg egy expedíciót, hogy megnyíljon az első fokozat!');
  }
  function ascBox() {
    const n = state.ascSel, li = ASC.slice(1, Math.min(n, 10) + 1).map((a, i) => `<li><b>${i + 1}.</b> ${a.desc}</li>`).join('')
      + (n > 10 ? ASC.slice(11, n + 1).map((a, i) => `<li class="ascrule"><b>${i + 11}.</b> <i>${a.rname}:</i> ${a.rule}</li>`).join('')
        + `<li class="ascrule"><b>11–${n}.</b> Sötét Jegy: +${35 * (n - 10)}% életerő, +${13 * (n - 10)}% ellenfél</li>` : '');
    return `<div class="ascrow"><button data-act="ascdown" ${n <= 0 ? 'disabled' : ''} title="Könnyebb">${IC('arrow_left', 16)}</button>
      <span class="ascname">${n ? n + '. fokozat — ' : ''}${ASC[n].name}</span>
      <button data-act="ascup" ${n >= state.ascUnlocked ? 'disabled' : ''} title="Nehezebb">${IC('arrow_right', 16)}</button></div>
      ${n ? `<ul class="asclist">${li}</ul>` : ''}<div class="ascbonus">${ascStarLine(n)}</div>`;
  }

  /* ---------- Transitional fallback screen (old index.html showTree uses render/info until TREEUI is wired in) ---------- */
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);
  const IC = (name, size) => (typeof ICON !== 'undefined' ? ICON.html(name, size) : '');
  function render() {
    const col = (title, color, nodes, icon) => `<div style="flex:1;min-width:0;border:1px solid ${color}55;border-radius:8px;padding:4px;background:#0c1022cc">
      <div style="color:${color};font-weight:bold;font-size:13px;margin-bottom:3px">${icon ? IC(icon, 16) + ' ' : ''}${esc(title)}</div>
      ${nodes.map(n => { const st = status(n.id).state;
        const bg = st === 'owned' ? color : st === 'buy' ? '#2a3550' : '#151a2a', op = st === 'locked' ? 0.45 : 1;
        return `<span data-act="treebuy" data-arg="${n.id}" data-tip="${n.id}" style="display:inline-block;width:24px;height:24px;line-height:24px;margin:1px;border-radius:50%;cursor:pointer;font-size:13px;background:${bg};opacity:${op};border:1px solid ${color}">${IC(n.icon, 18)}</span>`; }).join('')}</div>`;
    const cols = BRANCHES.map(b => col(`${b.name} (${branchSpent(b.id)})`, b.glow, NODES.filter(n => n.branch === b.id), b.icon)).join('');
    return `<h2 style="margin-bottom:2px">${IC('spark', 26)} A Roxfort csillagai</h2>
      <p style="margin:0 0 6px">Csillagaid: <b class="tpts">${state.points}</b> · A bónuszok a következő csatától érvényesek.</p>
      <div style="display:flex;gap:4px">${cols}</div>
      <div style="margin-top:4px">${col('Híd-csillagok', '#e8c46a', NODES.filter(n => n.kind === 'bridge'))}</div>
      <div id="tinfo" class="tinfo">Vidd az egeret egy csillag fölé, kattintással megveszed.</div>
      <div><button data-act="treeback">Vissza</button> <button data-act="treereset" title="Minden elköltött csillagot visszakapsz">Visszaállítás (${spent()} csillag vissza)</button></div>`;
  }
  function info(id) {
    const n = byId[id]; if (!n) return '';
    const st = status(id), b = n.kind === 'bridge' ? null : branchById[n.branch];
    const where = b ? b.name : n.between.map(x => branchById[x].name).join(' – ');
    const fx = describe(id).map(e => `<div style="color:${e.bad ? '#e88' : '#cfe'}">${esc(e.text)}</div>`).join('');
    const tail = st.state === 'owned' ? '<div style="color:#e8c46a">Megszerezve.</div>'
      : `<div>Ár: <b>${n.cost}</b> csillag</div>${st.reasons.map(r => `<div style="color:#c88">${esc(r)}</div>`).join('')}`;
    return `<b>${IC(n.icon, 18)} ${esc(n.name)}</b> — <i>${KIND_NAME[n.kind]}</i> · ${esc(where)}${fx}${tail}`;
  }

  return {
    // old API (kept alive for the live game)
    v, buy, reset, award, actClear, actCleared, render, info, state, NODES, ASC, setAsc, unlockAfterWin, ascBox,
    // modifier registry
    mod, list, flag,
    // tree data and rules for the UI
    BRANCHES, KIND_COST, KIND_NAME, RING_MIN, BRIDGE_MIN, KEYSTONE_CAP, GATES, byId: id => byId[id] || null,
    status, canBuy, owned, spent, branchSpent, invest, keystones, describe, summary, noteWin,
    ackNotice: () => { state.refundSeen = true; save(); },
    gateInfo: id => { const n = byId[id]; return n && n.gate ? { text:GATES[n.gate].text, ok:GATES[n.gate].ok() } : null; },
    TOWER, RELIC,
  };
})();
