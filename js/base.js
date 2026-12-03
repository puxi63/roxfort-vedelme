'use strict';
/*
 * Persistent home base "A bázis" (v0.9, hero rooms v1.1, v2.1 rework): seventeen locations in Hogwarts, on the grounds
 * and in Hogsmeade, each with three levels, bought with wand-core materials earned in battles (unikornisszőr,
 * sárkányszívhúr, főnixtoll). Stored separately from the run and the star tree in localStorage 'roxfort-v2-base'.
 * Both modes earn materials (campaign levels through CAMPAIGN.result, the Expedition after its battles).
 * index.html reads the effects:
 *   BASE.val(key)  -> number   sum of the numeric effects of all built levels (fractions: 0.1 = +10 %)
 *   BASE.list(key) -> string[] union of the list effects (spells, potions)
 *   BASE.flag(key) -> boolean  true if a built level sets the flag
 * Progress gates: BASE.note('elite' | 'boss' | 'win') feeds the location locks (see GATES). Materials income:
 * BASE.addMats({ unikornis, sarkany, fonix }).
 *
 * v2.1 rework (SPEC-base.md "Base rework proposal"):
 *  - every level has a campaign line (`text`) and, where it differs, an Expedition line (`exp`);
 *  - level 3 of the fourteen original rooms is a branch: `branches:[a, b]` (state.branch[id], default 'a' so old
 *    saves keep their effect); the level's own `fx` (the old Expedition-only keys) apply with either branch;
 *    switching costs half of the level-3 cost (BASE.setBranch);
 *  - mastery ranks 1-5 after level 3 (state.mastery[id]; key 'mastery_<id>' = rank; index.html multiplies the room's
 *    main stat by 1 + 0.02 * rank, damped in the campaign);
 *  - chapter gates ch2 (all level 2 and the level-3 branches; balance: a later level-3 gate left L2l7 unwinnable for the mid bot), ch4 (level 3 of the new rooms), ch5 (mastery 1-3), leg (mastery 4-5);
 *  - three new rooms: Lumpsluck bájitallabora (brewing consumables: state.stock), Pálcaműhely (hero wand ranks paid in
 *    the wand's own core: state.wandRank, key 'wand_rank_<wand>') and Hagrid karámja;
 *  - second chance (Szárnyas Vadkan branch B): state.chance[chapterId] = 1 once used.
 * All new save fields are optional; an old save loads with empty defaults.
 */
const BASE = (() => {
  const KEY = 'roxfort-v2-base';
  const VERSION = 2;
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
    gyogyito:{ name:'Gyógyító főzet', text:'+6 pajzs' },                     // [ellenőrizendő] Hungarian name
  };

  const C = (u, s, f) => ({ unikornis:u || 0, sarkany:s || 0, fonix:f || 0 });

  /*
   * Location data. area: 'castle' | 'village' | 'grounds'. gate: id in GATES that must be met before level 1.
   * levels[i] = level i+1: cost, fx ([key, value] pairs: number = summed, true = flag, string[] = list),
   * text (Hungarian campaign line), exp (optional Expedition line), gate (extra gate for this level),
   * branches (level 3 only): [{ key:'a'|'b', name, fx, text, exp? }].
   * stat: the main stat that the mastery ranks raise (Hungarian, for the panel).
   */
  const LOCS = [
    { id:'nagyterem', name:'Nagyterem', area:'castle', icon:'candle', gate:null, stat:'kezdő varázserő',
      flav:'Lebegő gyertyák, elvarázsolt mennyezet és a négy ház asztala.',
      levels:[
        { cost:C(8), fx:[['draft', 1], ['draft_cards', 2], ['draft_picks', 1], ['loadout', 1]],
          text:'+1 szövetséges-hely a pálya előtti választásnál', exp:'+1 kezdő szövetséges (2 kártyából)' },
        { cost:C(14, 3), fx:[['draft', 1], ['draft_cards', 1], ['hall_upgrade', 1]], gate:'ch2',
          text:'A konyha házimanói segítenek: minden pályán az első szövetséges-fejlesztés ingyenes', exp:'A kezdő szövetséges-választás 3 kártyából' },
        { cost:C(24, 5, 3), fx:[['draft', 1], ['draft_picks', 1]], gate:'ch2', exp:'Két kezdő szövetséges a 3 kártyából',
          branches:[
            { key:'a', name:'Hosszú asztalok', fx:[['loadout', 1]], text:'Még +1 szövetséges-hely (összesen 6)' },
            { key:'b', name:'Ünnepi lakoma', fx:[['start_mana', 0.15]], text:'+15 % kezdő varázserő minden pályán' },
          ] },
      ] },
    { id:'szukseg', name:'Szükség Szobája', area:'castle', icon:'door', gate:'elite', stat:'eladási érték',
      flav:'Csak annak nyílik meg, akinek igazán szüksége van rá.',
      levels:[
        { cost:C(7), fx:[['start_star_diak', 1], ['sell_rate', 0.15]],
          text:'Eladáskor 15 %-kal több varázserő jár vissza', exp:'A Diák +1 képzettségi szinttel indul' },
        { cost:C(13, 3), fx:[['start_star_all', 1], ['extra_spot', 1]], gate:'ch2',
          text:'+1 építési hely minden pályán', exp:'Minden kezdő szövetséges +1 képzettségi szinttel indul' },
        { cost:C(22, 4, 2), fx:[['rest_plus', true]], gate:'ch2', exp:'A pihenőhelyeken egy további lehetőség is van',
          branches:[
            // [ellenőrizendő] "DS" = Dumbledore Serege (Dumbledore's Army) abbreviation in the Hungarian books
            { key:'a', name:'DS-gyakorlás', fx:[['da_drill', 1]], text:'A szövetségesek fele (a legkisebb szintűek) +1 képzettségi szinttel indul a pályákon' },
            { key:'b', name:'Amire szükséged van', fx:[['refund_full', true]], text:'Pályánként az első eladás a teljes árat visszaadja' },
          ] },
      ] },
    { id:'konyvtar', name:'Könyvtár', area:'castle', icon:'books', gate:null, stat:'a varázslatok sebzése',
      flav:'A zárolt részlegben veszélyes varázslatok várnak.',
      levels:[
        { cost:C(8), fx:[['spells', ['incendio']]], text:'Aktív varázslat csatában: Incendio (tűzcsóva)' },
        { cost:C(14, 3), fx:[['spells', ['petrificus']]], gate:'ch2', text:'Aktív varázslat: Petrificus Totalus (megdermeszt)' },
        { cost:C(24, 5, 3), fx:[], gate:'ch2',
          branches:[
            { key:'a', name:'Zárolt részleg', fx:[['spells', ['leviosa']]], text:'Aktív varázslat: Wingardium Leviosa (felemel és visszaejt)' },
            { key:'b', name:'Bűbájtan-jegyzetek', fx:[['spell_cd', 0.2]], text:'Minden varázslat 20 %-kal hamarabb töltődik újra' },
          ] },
      ] },
    { id:'bajitaltan', name:'Bájitaltan-pince', area:'castle', icon:'cauldron', gate:null, stat:'a főzetek ereje',
      flav:'Fortyogó üstök a pincében, polcokon üvegcsék.',
      levels:[
        { cost:C(6), fx:[['potion_slots', 1], ['potions', ['gyogyito', 'erosito']]],
          text:'1 bájital-hely: minden pályára visz egy főzetet (Gyógyító főzet vagy Erősítő főzet)' },
        { cost:C(12, 2), fx:[['potion_choice', true]], gate:'ch2',
          text:'Nem véletlen: a pályákra mindig Gyógyító főzet is jut', exp:'A főzetet választhatod, nem véletlen' },
        { cost:C(20, 4, 2), fx:[], gate:'ch2',
          branches:[
            { key:'a', name:'Felix Felicis', fx:[['potion_slots', 1], ['potions', ['felix']]], text:'2. bájital-hely, és Felix Felicis is kerülhet bele' },
            { key:'b', name:'Mesterfőzetek', fx:[['potion_power', 0.5]], text:'A főzetek 50 %-kal erősebbek (gyógyítás, sebzés, időtartam)' },
          ] },
      ] },
    { id:'bagolyhaz', name:'Bagolyház', area:'castle', icon:'owl', gate:null, stat:'a korai hívás jutalma',
      flav:'Baglyok százai a torony gerendáin.',
      levels:[
        { cost:C(6), fx:[['owl_events', true], ['early_call_bonus', 0.25]],
          text:'+25 % varázserő a hullámok korai hívásáért', exp:'Új események: bagolyposta érkezik a térképen' },
        { cost:C(12, 2), fx:[['event_bonus', 0.5], ['supply_drop', 40]], gate:'ch2',
          text:'Bagolyszállítmány: minden pályán az 5. hullámnál +40 varázserő', exp:'Az események jutalma +50 %' },
        { cost:C(20, 4, 2), fx:[['scout', true]], gate:'ch2', exp:'Felderítés: a következő szint lehetőségei előre látszanak',
          branches:[
            { key:'a', name:'Baglyok szeme', fx:[['owl_mark', 0.1]], text:'A baglyok megjelölik a legerősebb ellenfelet: 10 %-kal több sebzést kap' },
            { key:'b', name:'Éjszakai őrszem', fx:[['reveal_plus', true]], text:'Minden hullám előtt látod, mi jön, és figyelmeztetést kapsz a repülő ellenfelekre' },
          ] },
      ] },
    { id:'gyengelkedo', name:'Gyengélkedő', area:'castle', icon:'bed', gate:null, stat:'max. pajzs',
      flav:'Madam Pomfrey mindenkit rendbe hoz.',
      levels:[
        { cost:C(6), fx:[['max_hp', 2]], text:'+2 max. pajzs' },
        { cost:C(12, 2), fx:[['rest_heal', 0.3], ['camp_regen', 1]], gate:'ch2',
          text:'Madam Pomfrey ápol: minden 3. hullám után +1 pajzs', exp:'A pihenőhelyek +30 %-kal többet gyógyítanak' },
        { cost:C(20, 4, 2), fx:[['act_heal', 5]], gate:'ch2', exp:'Minden felvonás főellensége után +5 pajzs',
          branches:[
            { key:'a', name:'Második lélegzet', fx:[['second_wind', 3]], text:'Pályánként egyszer, ha elfogy a pajzs, 3 visszatér, és a csata folytatódik' },
            { key:'b', name:'Bővített kórterem', fx:[['max_hp', 3]], text:'+3 max. pajzs' },
          ] },
      ] },
    { id:'hagrid', name:'Hagrid kunyhója', area:'castle', icon:'pumpkin', gate:null, stat:'a lények sebzése',
      flav:'A Tiltott Rengeteg szélén, tökök és Agyar társaságában.',
      levels:[
        { cost:C(6), fx:[['creature_discount', 0.15]], text:'A lények (Csikócsőr, kentaurok, Grop) 15 %-kal olcsóbbak' },
        { cost:C(12, 2), fx:[['unlock_grop', true]], gate:'ch2', text:'Új szövetséges: Grop, Hagrid óriás féltestvére' },
        { cost:C(20, 4, 2), fx:[], gate:'ch2',
          branches:[
            { key:'a', name:'Lényismeret', fx:[['creature_dmg', 0.15]], text:'A lények +15 % sebzést okoznak' },
            { key:'b', name:'Csikócsőr patái', fx:[['creature_stun', true]], text:'Csikócsőr és Grop csapásai 0,6 mp-re megbénítják a nagy ellenfeleket' },
          ] },
      ] },
    { id:'csillagvizsgalo', name:'Csillagvizsgáló torony', area:'castle', icon:'telescope', gate:'boss', stat:'hatótáv',
      flav:'A kastély legmagasabb tornya, távcsövekkel.',
      levels:[
        { cost:C(7), fx:[['range_all', 0.04]], text:'+4 % hatótáv minden szövetségesnek' },
        { cost:C(13, 3), fx:[['reveal', true]], gate:'ch2', text:'Csata előtt látod az ellenfelek hullámait' },
        { cost:C(22, 4, 2), fx:[], gate:'ch2',
          branches:[
            { key:'a', name:'Csillagjóslás', fx:[['crit_chance', 0.03]], text:'+3 % kritikus találati esély' },
            { key:'b', name:'Holdfény', fx:[['night_bonus', 0.12]], text:'+12 % sebzés az éjszakai és sötét pályákon' },
          ] },
      ] },
    // Hero rooms (v1.1): permanent upgrades of the movable hero ("Roxfort védelmezője"); index.html reads hero_* keys.
    { id:'trofeaterem', name:'Trófeaterem', area:'castle', icon:'trophy', gate:null, stat:'a hős sebzése',
      flav:'Kupák, pajzsok és érmek üvegvitrinekben; itt áll a Kviddics-kupa is. Ron büntetésből fényesítette őket.',
      levels:[
        { cost:C(7), fx:[['hero_hp', 0.15], ['hero_dmg', 0.1]], text:'Hős: +15 % életerő és +10 % sebzés' },
        { cost:C(13, 3), fx:[['hero_xp', 0.25], ['hero_start_lv', 1]], gate:'ch2', text:'Hős: +25 % tapasztalat, és minden pályát 1 szinttel magasabban kezd' },
        { cost:C(22, 4, 2), fx:[], gate:'ch2',
          branches:[
            { key:'a', name:'Kviddics-kupa', fx:[['hero_sp', 1], ['hero_start_lv', 1], ['hero_ult_cd', 0.2]],
              text:'Hős: +1 képességpont és +1 kezdő szint; a végső varázslat 20 %-kal hamarabb töltődik' },
            // [ellenőrizendő] Hungarian name of the "Special Award for Services to the School"
            { key:'b', name:'Különleges érdemrend', fx:[['hero_aura', 0.06]], text:'A hős hatótávján belül a szövetségesek +6 % sebzést okoznak' },
          ] },
      ] },
    { id:'parbajklub', name:'Párbajklub', area:'castle', icon:'duel', gate:'elite', stat:'a hős páncélja',
      flav:'Lockhart párbajszakköre: a hosszú emelvényen két-két diák méri össze a pálcáját.',
      levels:[
        { cost:C(7), fx:[['hero_armor', 0.1]], text:'Hős: +10 % páncél (kevesebb sebzést kap)' },
        { cost:C(13, 3), fx:[['hero_regen', 0.5], ['hero_respawn', 0.25]], gate:'ch2', text:'Hős: +50 % életerő-visszatöltés, 25 %-kal hamarabb éled újra' },
        { cost:C(22, 5, 3), fx:[], gate:'ch2',
          branches:[
            { key:'a', name:'Párbajmester', fx:[['hero_hp', 0.15], ['hero_dmg', 0.1], ['hero_armor', 0.05]], text:'Hős: +15 % életerő, +10 % sebzés és +5 % páncél' },
            { key:'b', name:'Visszavágás', fx:[['duel_reflect', 0.15]], text:'A hős a közelharcban kapott sebzés 15 %-át visszaveri a támadóra' },
          ] },
      ] },
    { id:'mezesfalas', name:'Mézesfalás', area:'village', icon:'sweets', gate:null, stat:'a Csokibékák varázsereje',
      flav:'Roxmorts édességboltja: csokibéka, cukorpálca, Bertie Bott-féle drazsé.',
      levels:[
        { cost:C(5), fx:[['shop_items', 1], ['camp_choco', 1]], text:'1 Csokibéka minden pályára: koppintásra +1 pajzs', exp:'A boltban +1 árucikk' },
        { cost:C(10, 2), fx:[['shop_discount', 0.1], ['camp_choco', 1]], gate:'ch2', text:'Még +1 Csokibéka (pályánként 2)', exp:'10 % kedvezmény a boltban' },
        { cost:C(18, 3, 2), fx:[['act_choco', true]], gate:'ch2', exp:'Minden felvonás elején egy ingyen Csokibéka (+3 pajzs)',
          branches:[
            { key:'a', name:'Csokoládé-energia', fx:[['choco_mana', 25]], text:'Minden Csokibéka +25 varázserőt is ad' },
            // [ellenőrizendő] Hungarian name of the Peppermint Toads / mint sweets of Honeydukes
            { key:'b', name:'Borsmentás cukor', fx:[['sweet_slow', 0.15]], text:'Az első hullám ellenfelei 15 %-kal lassabbak' },
          ] },
      ] },
    { id:'haromsepru', name:'Három Seprű', area:'village', icon:'butterbeer', gate:null, stat:'a korai támadási sebesség',
      flav:'Madam Rosmerta fogadója, a vajsör hazája.',
      levels:[
        { cost:C(6), fx:[['act_heal_flat', 3], ['camp_shield', 1]], text:'+1 pajzs (és max. pajzs) minden pálya elején', exp:'Minden felvonás elején +3 pajzs' },
        { cost:C(12, 2), fx:[['vajsor_start', true], ['butterbeer_refill', 2]], gate:'ch2',
          text:'Vajsör: pályánként egyszer, az első főellenség vagy elit legyőzése után +2 pajzs', exp:'A menet Vajsör ereklyével indul' },
        { cost:C(20, 4, 2), fx:[['rest_more', true]], gate:'ch2', exp:'Gyakrabban jönnek pihenőhelyek a térképen',
          branches:[
            { key:'a', name:'Rosmerta vendégszeretete', fx:[['rosmerta', 0.08]], text:'Az első 3 hullámban +8 % támadási sebesség minden szövetségesnek' },
            { key:'b', name:'Kandallós különterem', fx:[['max_hp', 1]], text:'+1 max. pajzs' },
          ] },
      ] },
    { id:'szarnyasvadkan', name:'Szárnyas Vadkan', area:'village', icon:'boar', gate:'passage', stat:'az ellenfelek gyengítése',
      flav:'Aberforth kocsmája; Ariana portréja mögött titkos átjáró vezet a kastélyba.',
      levels:[
        { cost:C(7), fx:[['act1_weaken', 0.1], ['chapter_weaken', 0.06]],
          text:'Minden fejezet első 3 pályáján az ellenfelek −6 % életerővel jönnek', exp:'Az I. felvonás ellenfelei −10 % életerővel jönnek' },
        { cost:C(13, 3), fx:[['unlock_aberforth', true]], gate:'ch2', text:'Új szövetséges: Aberforth Dumbledore' },
        { cost:C(22, 5, 3), fx:[['passage', true]], gate:'ch2', exp:'Titkos átjáró: menetenként egyszer átugorhatsz egy szintet',
          branches:[
            { key:'a', name:'Kecskeőrjárat', fx:[['goat_patrol', 0.1]], text:'Aberforth kecskéi 10 %-kal lassítják a kapuhoz közeli földi ellenfeleket' },
            { key:'b', name:'Második esély', fx:[['second_chance', true]], text:'Fejezetenként egyszer egy elvesztett pálya folytatódik fél pajzzsal' },
          ] },
      ] },
    { id:'posta', name:'Roxmortsi posta', area:'village', icon:'letter', gate:null, stat:'a pályánkénti plusz varázserő',
      flav:'Baglyok minden méretben, gyors és lassú kézbesítéshez.',
      levels:[
        { cost:C(5), fx:[['start_gold', 30], ['level_gold', 20]], text:'+20 kezdő varázserő a pályákon', exp:'+30 kezdő galleon' },
        { cost:C(10, 2), fx:[['battle_gold', 0.1], ['kill_ve', 0.1]], gate:'ch2', text:'+10 % varázserő a legyőzött ellenfelekért', exp:'+10 % galleon a csatákból' },
        { cost:C(18, 3, 2), fx:[['relic_choices', 1]], gate:'ch2', exp:'Ereklye-jutalomnál +1 választható ereklye',
          branches:[
            { key:'a', name:'Gyorsbagoly', fx:[['level_mats', 1]], text:'Minden megnyert pálya után +1 unikornisszőr érkezik' },
            { key:'b', name:'Gringotts-kamat', fx:[['interest', 0.05]], text:'Minden hullámnál a meg nem költött varázserő 5 %-a (legfeljebb 30) kamatként' },
          ] },
      ] },
    // v2.1 new rooms (no branches, no mastery): brewing, wand ranks, creatures
    { id:'lumpsluck', name:'Lumpsluck bájitallabora', area:'castle', icon:'potion', gate:'slug', isNew:true,
      flav:'Horatius Lumpsluck kristályüvegcséi és kandírozott ananásza; itt főzöd a pályákra vihető főzeteket.',
      levels:[
        { cost:C(10, 2), fx:[['brew_unlock', 1]], text:'Főzés: Gyógyító főzet (+3 pajzs egy pályán) 8 unikornisszőrért' },
        { cost:C(16, 4), fx:[['brew_unlock', 1], ['slug_aura', 0.05]], gate:'ch2',
          text:'Főzés: Erősítő főzet (+20 % sebzés 20 mp-ig) 2 sárkányszívhúrért; Lumpsluck Felix-aurája +5 % kritikus esélyt ad' },
        // [ellenőrizendő] "Lump Klub" = the Slug Club in the Hungarian translation
        { cost:C(26, 6, 3), fx:[['brew_unlock', 1], ['slug_club', true]], gate:'ch4',
          text:'Főzés: Felix Felicis (3 hullámig +15 % kritikus esély); Lump Klub: a főellenség-pályák 50 %-kal több alapanyagot adnak' },
      ] },
    // [ellenőrizendő] Ollivander's shop is in the Abszol út; the Hogsmeade shop "Dervish és Durrogó" may be the canon name
    { id:'palcamuhely', name:'Pálcaműhely', area:'village', icon:'wand', gate:'wand', isNew:true,
      flav:'Pálcafák, magok és finom szerszámok: itt hangolják a védelmező pálcáit a saját magjuk anyagából.',
      levels:[
        { cost:C(12, 2), fx:[['wand_cap', 1]], text:'A pálcák 1. fokozata megvehető (a pálca saját magjának anyagából)' },
        { cost:C(20, 4), fx:[['wand_cap', 1]], gate:'ch2', text:'A pálcák 2. fokozata megvehető' },
        { cost:C(30, 6, 2), fx:[['wand_cap', 1]], gate:'ch4', text:'A pálcák 3. fokozata megvehető (különleges képességgel)' },
      ] },
    { id:'karam', name:'Hagrid karámja', area:'grounds', icon:'hippogriff', gate:'hagrid2', isNew:true,
      flav:'Kerítéssel körbevett tisztás a Rengeteg szélén: itt pihennek a hippogriffek és a Hagrid által gondozott lények.',
      levels:[
        { cost:C(10, 3), fx:[['buckbeak_cd', 0.15]], text:'Csikócsőr 15 %-kal gyakrabban támad' },
        { cost:C(16, 5), fx:[['centaur_range', 0.1], ['charlie_dmg', 0.1]], gate:'ch2', text:'A kentaurok +10 % hatótávot kapnak, Charlie Weasley +10 % sebzést' },
        { cost:C(26, 8, 3), fx:[['creature_stun_big', true]], gate:'ch4', text:'A lények 12 mp-enként 0,8 mp-re megbénítanak egy nagy ellenfelet' },
      ] },
  ];
  const byId = Object.fromEntries(LOCS.map(l => [l.id, l]));
  const MAX_LEVEL = 3;
  const BRANCH_IDS = LOCS.filter(L => L.levels[2].branches).map(L => L.id);

  /* Mastery ranks (after level 3 of a branch room): cost per rank, gate per rank. */
  const MASTERY = [
    { cost:C(20, 3), gate:'ch5' }, { cost:C(30, 5), gate:'ch5' }, { cost:C(45, 8), gate:'ch5' },
    { cost:C(65, 12), gate:'leg' }, { cost:C(90, 16), gate:'leg' },
  ];
  const MASTERY_MAX = MASTERY.length;
  /* Brewing (Lumpsluck bájitallabora): consumables carried into campaign levels, at most STOCK_MAX of each. */
  const BREW = {
    gyogyito:{ name:'Gyógyító főzet', icon:'gyogyito', lv:1, cost:C(8), text:'+3 pajzs' },
    erosito: { name:'Erősítő főzet', icon:'erosito', lv:2, cost:C(0, 2), text:'+20 % sebzés 20 mp-ig' },
    felix:   { name:'Felix Felicis', icon:'felix', lv:3, cost:C(0, 4, 1), text:'3 hullámig +15 % kritikus esély' },
  };
  const STOCK_MAX = 3;
  /* Wand ranks (Pálcaműhely): paid in the wand's own core; the room level is the rank cap. Bodza stays legendary. */
  const WAND_RANK = {
    fuz:     { mat:'unikornis', cost:[30, 60, 100], r3:'a Stupor még egy ellenfelet eltalál' },
    magyal:  { mat:'fonix', cost:[2, 4, 6], r3:'10 % esély, hogy a varázslat azonnal újra töltődik' },
    szolo:   { mat:'sarkany', cost:[8, 16, 24], r3:'+8 % támadási sebesség' },
    gyertyan:{ mat:'sarkany', cost:[8, 16, 24], r3:'+6 % hatótáv' },
  };
  const WAND_MAX = 3;

  /* ---------- State + save (robust to missing / old / foreign data) ---------- */
  const state = { version:VERSION, mats:C(), earned:C(), spent:C(), levels:{}, prog:{ elite:0, boss:0, win:0 },
    branch:{}, mastery:{}, stock:{}, wandRank:{}, chance:{} };
  const num = v => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && isFinite(n) && n > 0 ? Math.floor(n) : 0; };
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  function load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') return;
    // keep unknown top-level fields (forward compatibility), then sanitise the known ones
    for (const k of Object.keys(raw)) if (!(k in state)) state[k] = raw[k];
    for (const part of ['mats', 'earned', 'spent']) {
      const src = obj(raw[part]);
      for (const m of MATS) state[part][m] = num(src[m]);
    }
    for (const [id, lv] of Object.entries(obj(raw.levels))) {
      // unknown ids are kept untouched (a later version may know them); known ids are clamped
      state.levels[id] = byId[id] ? Math.max(0, Math.min(MAX_LEVEL, num(lv))) : lv;
    }
    for (const k of Object.keys(obj(raw.prog))) state.prog[k] = num(raw.prog[k]);
    // v2.1 optional fields: an old level-3 room keeps branch A (the old campaign key)
    for (const [id, b] of Object.entries(obj(raw.branch))) state.branch[id] = b === 'b' ? 'b' : 'a';
    for (const [id, r] of Object.entries(obj(raw.mastery))) state.mastery[id] = Math.min(MASTERY_MAX, num(r));
    for (const [k, n] of Object.entries(obj(raw.stock))) state.stock[k] = Math.min(STOCK_MAX, num(n));
    for (const [k, n] of Object.entries(obj(raw.wandRank))) state.wandRank[k] = Math.min(WAND_MAX, num(n));
    for (const [k, n] of Object.entries(obj(raw.chance))) state.chance[k] = num(n) ? 1 : 0;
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
  // v2.0: the campaign opens the same gates (a player may never play the Expedition). CAMPAIGN is read guarded at call
  // time (js/campaign.js loads after this file), so base.js has no load-order dependency.
  const camp = fn => { try { return typeof CAMPAIGN !== 'undefined' && !!fn(CAMPAIGN); } catch (e) { return false; } };
  // a main chapter n is cleared when chapter n + 1 is unlocked (its boss was won)
  const chCleared = n => camp(C => C.isUnlocked('chapter:' + (n + 1)));
  const legendWin = () => camp(C => Object.keys(C.LEVELS).some(id => { const d = C.diffStars(id); return d && d.legendas > 0; }));
  // Fallbacks keep the gates working even if only addMats is wired: an elite (or boss) win pays sárkányszívhúr,
  // an act boss pays főnixtoll.
  const GATES = {
    elite:{ text:'Gyűjts 12 csillagot a Hadjáratban, vagy nyerj meg egy elit csatát az Expedícióban',
      ok:() => state.prog.elite > 0 || state.prog.boss > 0 || state.earned.sarkany > 0 || camp(C => C.totalStars() >= 12) },
    boss: { text:'Győzd le Fenrir Greybacket (a Hadjárat 1. fejezetének vége)',
      ok:() => state.prog.boss > 0 || state.prog.win > 0 || state.earned.fonix > 0 || camp(C => C.isUnlocked('chapter:2')) },
    win:  { text:'Nyisd meg az Expedíciót (a Hadjárat 2. fejezetének vége), vagy nyerj meg egy expedíciót',
      ok:() => state.prog.win > 0 || metaWins() > 0 || camp(C => C.isUnlocked('expedition')) },
    passage:{ text:'Előbb nyisd meg a Szükség Szobáját (onnan vezet az átjáró)', ok:() => level('szukseg') >= 1 },
    // v2.1 chapter gates (Expedition fallbacks in brackets of the proposal)
    ch2:{ text:'Teljesítsd a Hadjárat 2. fejezetét (A Tiltott Rengeteg)', ok:() => chCleared(2) || (state.prog.win || 0) >= 3 },
    ch4:{ text:'Teljesítsd a Hadjárat 4. fejezetét (A Titkok Kamrája)', ok:() => chCleared(4) || (state.prog.boss || 0) >= 2 },
    ch5:{ text:'Teljesítsd a Hadjárat 5. fejezetét (A Mágiaügyi Minisztérium)', ok:() => chCleared(5) || (state.prog.boss || 0) >= 4 },
    leg:{ text:'Nyerj meg egy pályát Legendás fokozaton', ok:() => legendWin() },
    slug:{ text:'Szerezd meg Horatius Lumpsluckot szövetségesnek (Hadjárat, 7. fejezet)', ok:() => camp(C => C.unlockedAllies().includes('lumpsluck')) },
    wand:{ text:'Szerezd meg az első pálcát a Hadjáratban (4. fejezet)', ok:() => camp(C => C.wands && C.wands().length > 0) },
    hagrid2:{ text:'Előbb fejleszd Hagrid kunyhóját a 2. szintre', ok:() => level('hagrid') >= 2 },
  };
  function note(ev, n) {
    if (!['elite', 'boss', 'win'].includes(ev)) return;
    state.prog[ev] = (state.prog[ev] || 0) + (n == null ? 1 : Math.max(0, n | 0));
    changed();
  }

  /* ---------- Rules ---------- */
  function level(id) { const v = state.levels[id]; return byId[id] && typeof v === 'number' ? v : 0; }
  const hasMats = cost => MATS.every(m => state.mats[m] >= (cost[m] || 0));
  const missText = cost => MATS.filter(m => state.mats[m] < (cost[m] || 0)).map(m => `${MAT_INFO[m].name} (${state.mats[m]}/${cost[m]})`);
  function pay(cost) { for (const m of MATS) { state.mats[m] -= cost[m] || 0; state.spent[m] += cost[m] || 0; } }
  function nextLevel(id) { const L = byId[id]; const lv = level(id); return L && lv < MAX_LEVEL ? L.levels[lv] : null; }
  const hasBranches = id => !!(byId[id] && byId[id].levels[2].branches);
  const branchOf = id => (hasBranches(id) ? (state.branch[id] === 'b' ? 'b' : 'a') : null);
  function branch(id, key) { const L = byId[id]; return L && L.levels[2].branches ? L.levels[2].branches.find(b => b.key === key) || null : null; }
  function locked(id) {
    const L = byId[id]; if (!L) return null;
    if (L.gate && !GATES[L.gate].ok()) return GATES[L.gate].text;
    return null;
  }
  // Campaign line of a built / planned level i (0-based); a branch level uses the chosen (or given) branch.
  function levelText(id, i, key) {
    const L = byId[id]; if (!L || !L.levels[i]) return '';
    const d = L.levels[i];
    if (!d.branches) return d.text;
    const b = branch(id, key || branchOf(id));
    return b ? `${b.name}: ${b.text}` : d.text;
  }
  /*
   * Full status of a location: { level, max, next (level data or null), cost, state, reasons, branches, branch,
   * mastery }. state: 'max' (fully built), 'locked' (a gate is unmet), 'poor' (not enough materials), 'ok'.
   * branches: the level-3 options (when the next level or the built level 3 has them); branch: the active one.
   */
  function status(id) {
    const L = byId[id];
    if (!L) return { level:0, max:MAX_LEVEL, next:null, cost:null, state:'locked', reasons:['Ismeretlen helyszín.'] };
    const lv = level(id), nx = nextLevel(id);
    const extra = { branches:hasBranches(id) ? L.levels[2].branches : null, branch:lv >= 3 ? branchOf(id) : null, mastery:masteryStatus(id) };
    if (!nx) return Object.assign({ level:lv, max:MAX_LEVEL, next:null, cost:null, state:'max', reasons:[] }, extra);
    const reasons = [];
    const lk = locked(id); if (lk) reasons.push(lk);
    if (nx.gate && !GATES[nx.gate].ok()) reasons.push(GATES[nx.gate].text);
    if (reasons.length) return Object.assign({ level:lv, max:MAX_LEVEL, next:nx, cost:nx.cost, state:'locked', reasons }, extra);
    if (!hasMats(nx.cost)) return Object.assign({ level:lv, max:MAX_LEVEL, next:nx, cost:nx.cost, state:'poor', reasons:[`Nincs elég: ${missText(nx.cost).join(', ')}`] }, extra);
    return Object.assign({ level:lv, max:MAX_LEVEL, next:nx, cost:nx.cost, state:'ok', reasons:[] }, extra);
  }
  const canUpgrade = id => status(id).state === 'ok';
  // key: the branch to take when the next level is the branch level ('a' when omitted)
  function upgrade(id, key) {
    if (!canUpgrade(id)) return false;
    const nx = nextLevel(id);
    pay(nx.cost);
    state.levels[id] = level(id) + 1;
    if (nx.branches) state.branch[id] = key === 'b' ? 'b' : 'a';
    changed();
    return true;
  }
  /* ----- branch switch: half of the level-3 cost, rounded up ----- */
  function branchCost(id) {
    const L = byId[id]; if (!L || !hasBranches(id)) return null;
    const c = L.levels[2].cost; return C(Math.ceil(c.unikornis / 2), Math.ceil(c.sarkany / 2), Math.ceil(c.fonix / 2));
  }
  function branchStatus(id, key) {
    if (!hasBranches(id) || level(id) < 3) return { state:'locked', reasons:['Előbb építsd ki a 3. szintet.'] };
    if (branchOf(id) === key) return { state:'active', reasons:[] };
    const cost = branchCost(id);
    if (!hasMats(cost)) return { state:'poor', cost, reasons:[`Nincs elég: ${missText(cost).join(', ')}`] };
    return { state:'ok', cost, reasons:[] };
  }
  function setBranch(id, key) {
    key = key === 'b' ? 'b' : 'a';
    if (branchStatus(id, key).state !== 'ok') return false;
    pay(branchCost(id)); state.branch[id] = key;
    changed();
    return true;
  }
  /* ----- mastery ----- */
  const masteryRank = id => Math.max(0, Math.min(MASTERY_MAX, num(state.mastery[id])));
  function masteryStatus(id) {
    if (!hasBranches(id)) return null;
    const rank = masteryRank(id), nx = MASTERY[rank] || null;
    if (!nx) return { rank, max:MASTERY_MAX, cost:null, state:'max', reasons:[] };
    const reasons = [];
    if (level(id) < MAX_LEVEL) reasons.push('Előbb építsd ki a 3. szintet');
    if (!GATES[nx.gate].ok()) reasons.push(GATES[nx.gate].text);
    if (reasons.length) return { rank, max:MASTERY_MAX, cost:nx.cost, state:'locked', reasons };
    if (!hasMats(nx.cost)) return { rank, max:MASTERY_MAX, cost:nx.cost, state:'poor', reasons:[`Nincs elég: ${missText(nx.cost).join(', ')}`] };
    return { rank, max:MASTERY_MAX, cost:nx.cost, state:'ok', reasons:[] };
  }
  function upgradeMastery(id) {
    const st = masteryStatus(id); if (!st || st.state !== 'ok') return false;
    pay(st.cost); state.mastery[id] = st.rank + 1;
    changed();
    return true;
  }
  /* ----- brewing ----- */
  const stock = k => Math.max(0, Math.min(STOCK_MAX, num(state.stock[k])));
  function brewStatus(k) {
    const b = BREW[k]; if (!b) return { state:'locked', reasons:['Ismeretlen főzet.'] };
    if (level('lumpsluck') < b.lv) return { state:'locked', cost:b.cost, reasons:[`Lumpsluck bájitallabora ${b.lv}. szint kell`] };
    if (stock(k) >= STOCK_MAX) return { state:'max', cost:b.cost, reasons:[`Legfeljebb ${STOCK_MAX} lehet raktáron`] };
    if (!hasMats(b.cost)) return { state:'poor', cost:b.cost, reasons:[`Nincs elég: ${missText(b.cost).join(', ')}`] };
    return { state:'ok', cost:b.cost, reasons:[] };
  }
  function brew(k) {
    if (brewStatus(k).state !== 'ok') return false;
    pay(BREW[k].cost); state.stock[k] = stock(k) + 1;
    changed();
    return true;
  }
  // index.html: a brewed potion was drunk in a level
  function useStock(k) {
    if (!stock(k)) return false;
    state.stock[k] = stock(k) - 1;
    changed();
    return true;
  }
  /* ----- wand ranks ----- */
  const wandRank = w => Math.max(0, Math.min(WAND_MAX, num(state.wandRank[w])));
  function wandStatus(w) {
    const d = WAND_RANK[w]; if (!d) return { state:'locked', rank:0, reasons:['Ez a pálca nem fejleszthető.'] };
    const rank = wandRank(w);
    if (rank >= WAND_MAX) return { state:'max', rank, cost:null, reasons:[] };
    const cost = C(); cost[d.mat] = d.cost[rank];
    const reasons = [];
    if (!camp(C2 => C2.wands && C2.wands().includes(w))) reasons.push('A pálcát a Hadjáratban kell megszerezni');
    if (level('palcamuhely') <= rank) reasons.push(`Pálcaműhely ${rank + 1}. szint kell`);
    if (reasons.length) return { state:'locked', rank, cost, reasons };
    if (!hasMats(cost)) return { state:'poor', rank, cost, reasons:[`Nincs elég: ${missText(cost).join(', ')}`] };
    return { state:'ok', rank, cost, reasons:[] };
  }
  function upgradeWand(w) {
    const st = wandStatus(w); if (st.state !== 'ok') return false;
    pay(st.cost); state.wandRank[w] = st.rank + 1;
    changed();
    return true;
  }
  /* ----- second chance (Szárnyas Vadkan branch B): once per chapter ----- */
  const chanceUsed = ch => !!state.chance[String(ch)];
  function useChance(ch) { if (chanceUsed(ch)) return false; state.chance[String(ch)] = 1; changed(); return true; }

  function addMats(obj2) {
    if (!obj2 || typeof obj2 !== 'object') return Object.assign({}, state.mats);
    for (const m of MATS) {
      const v = Math.floor(Number(obj2[m]) || 0);
      if (!v) continue;
      state.mats[m] = Math.max(0, state.mats[m] + v);
      if (v > 0) state.earned[m] += v;
    }
    changed();
    return Object.assign({}, state.mats);
  }
  /*
   * v2.0 material sink: surplus unikornisszőr / sárkányszívhúr can be traded for főnixtoll (the scarce one).
   * TRADE[m] = how many of m buy one feather. Traded feathers do not count as earned (gates stay battle-based).
   */
  const TRADE = { unikornis:10, sarkany:5 };
  const canTrade = m => !!TRADE[m] && state.mats[m] >= TRADE[m];
  function trade(m) {
    if (!m) m = ['sarkany', 'unikornis'].find(canTrade); // the rarer material first
    if (!m || !canTrade(m)) return false;
    state.mats[m] -= TRADE[m]; state.spent[m] += TRADE[m]; state.mats.fonix += 1;
    changed();
    return m;
  }
  // Dev / test only: wipes the base (levels, materials, progress).
  function reset() {
    state.mats = C(); state.earned = C(); state.spent = C(); state.levels = {}; state.prog = { elite:0, boss:0, win:0 };
    state.branch = {}; state.mastery = {}; state.stock = {}; state.wandRank = {}; state.chance = {};
    changed();
  }

  /* ---------- Effect registry ---------- */
  let sum = {}, lists = {}, flags = {};
  function addFx(fx) {
    for (const [k, v] of fx) {
      if (typeof v === 'number') sum[k] = (sum[k] || 0) + v;
      else if (v === true) flags[k] = true;
      else for (const s of [].concat(v)) { (lists[k] = lists[k] || []); if (!lists[k].includes(s)) lists[k].push(s); }
    }
  }
  function recompute() {
    sum = {}; lists = {}; flags = {};
    for (const L of LOCS) {
      const lv = level(L.id);
      for (let i = 0; i < lv; i++) {
        const d = L.levels[i];
        addFx(d.fx || []);
        if (d.branches) { const b = branch(L.id, branchOf(L.id)); if (b) addFx(b.fx); } // only the active branch
      }
      const r = masteryRank(L.id); if (r && hasBranches(L.id)) sum['mastery_' + L.id] = r;
    }
    for (const w of Object.keys(WAND_RANK)) { const r = wandRank(w); if (r) sum['wand_rank_' + w] = r; }
    for (const k of Object.keys(sum)) sum[k] = Math.round(sum[k] * 10000) / 10000;
  }
  recompute();
  const val = key => (sum[key] || 0) + (flags[key] ? 1 : 0);
  const list = key => (lists[key] ? lists[key].slice() : []);
  const flag = key => !!flags[key] || (sum[key] || 0) > 0;

  // Built levels / total (51 = 17 rooms x 3), and the mastery ranks bought (shown separately, "Mesterfok").
  function progress() {
    let built = 0, mastery = 0; for (const L of LOCS) { built += level(L.id); mastery += masteryRank(L.id); }
    return { built, total:LOCS.length * MAX_LEVEL, mastery, masteryTotal:BRANCH_IDS.length * MASTERY_MAX };
  }
  // Everything that can be bought now (the "Fejleszthető" counter): room levels, mastery ranks, brews, wand ranks.
  function buyables() {
    const out = [];
    for (const L of LOCS) {
      if (status(L.id).state === 'ok') out.push({ kind:'level', id:L.id });
      const ms = masteryStatus(L.id); if (ms && ms.state === 'ok') out.push({ kind:'mastery', id:L.id });
    }
    for (const k of Object.keys(BREW)) if (brewStatus(k).state === 'ok') out.push({ kind:'brew', id:'lumpsluck', key:k });
    for (const w of Object.keys(WAND_RANK)) if (wandStatus(w).state === 'ok') out.push({ kind:'wand', id:'palcamuhely', key:w });
    return out;
  }

  return {
    state, LOCS, MATS, MAT_INFO, SPELLS, POTIONS, GATES, MAX_LEVEL, KEY, MASTERY, MASTERY_MAX, BREW, STOCK_MAX, WAND_RANK, WAND_MAX,
    byId:id => byId[id] || null,
    level, val, list, flag, addMats, canUpgrade, upgrade, reset, TRADE, canTrade, trade, status, locked, note, onChange, progress,
    levelText, hasBranches, branchOf, branch, branchCost, branchStatus, setBranch,
    masteryRank, masteryStatus, upgradeMastery, stock, brewStatus, brew, useStock, wandRank, wandStatus, upgradeWand,
    chanceUsed, useChance, buyables,
  };
})();
