'use strict';
/*
 * CAMPAIGN — the "Hadjárat" mode of "Roxfort védelmében" v2.0 (SPEC-v20.md, package B): chapters of hand-made levels,
 * 3 stars per level (challenge stars later), the unlock schedule, the persistent hero and the save.
 *
 * Storage: its own localStorage key (window.CAMPAIGN_KEY || 'roxfort-v2-campaign'). Missing or corrupt data falls back
 * to a fresh campaign; every field is optional. Other systems are only called, never written: META.award(stars) and
 * BASE.addMats(mats), both guarded.
 *
 * API (index.html calls everything guarded with typeof CAMPAIGN !== 'undefined'):
 *   CAMPAIGN.CHAPTERS            [{ id, n, kind:'main'|'legendary', name, desc, theme, crest, boss, levels:[id], ready,
 *                                   unlockAfter (legendary: main chapter number), creatures (legendary), planned }]
 *   CAMPAIGN.LEVELS              { id: LevelDef } (see SPEC-v20.md section 3; extra optional fields below)
 *   CAMPAIGN.show(hostEl, { onStart(levelId, mode, loadout, diff), onBack })   world map screen (js/campaign-ui.js)
 *   CAMPAIGN.result(levelId, mode, { win, shield, shieldMax, diff })
 *        -> { stars, best, newStars, firstClear, diff, laurel, seal, card, unlocks:[{ kind, key, name }], mats }
 *   CAMPAIGN.DIFFS / DIFF_KEYS (difficulty data), diffUnlocked(id, diff), diffLockText(id, diff), levelBadges(id),
 *           waveCount(id, diff), bossesFor(id, diff), lastDiff() / setDiff(d)
 *   CAMPAIGN.unlockedAllies() / unlockedSpells() / isUnlocked('base' | 'expedition' | 'chapter:N' | 'chapter:L1')
 *   CAMPAIGN.loadoutSlots() / hero() / saveHero(h) / totalStars() / maxStars() / stars(levelId)
 *   Extras: levelUnlocked(id), chapterUnlocked(id), next(id), chapterOf(id), chapterStars(id), lastLoadout(),
 *           setLoadout(keys), ALLY / SPELL / ENEMY info tables, KEY, reset() (tests only).
 *
 * Unlock rule: the allies, spells and the base listed in a level's `unlocks` become available when that level becomes
 * playable (the level panel shows them as "új" cards, so the level that introduces an ally can already use it);
 * `chapter` and `expedition` flags are granted when the level is first won.
 * A level is playable when the previous level of its chapter has at least one star; the first level of a chapter
 * when the chapter is unlocked (main: the previous chapter's boss won; legendary: the boss of main chapter
 * `unlockAfter` won) and the chapter is ready.
 *
 * Optional LevelDef / group fields beyond the spec (index.html may ignore them):
 *   wave.rest      a deliberately small breather wave (only used by tools/map-check.html)
 *   wave.order     spawn the groups in the written order (boss last)
 *   group.hp       extra hp multiplier for this group (an elite troll: 3)
 *   group.name     display name override (stand-in creatures, e.g. Bolyhoska drawn as 'orias' until it has its own type)
 *   group.boss     this group is the level boss (boss bar)
 *   level.ref      equivalent run floor used to calibrate the budgets against genWaves (map-check)
 *   level.creature { name, icon, wish } creature of a legendary level (panel card, node icon) and the engine wish
 *   level.hard / level.legend   { bosses:[{ k, hp?, name? }], withBoss:[...] } boss overrides on Nehéz / Legendás
 *   chapter.midBosses [{ k, hp?, name?, minIdx? }] the chapter's pool of mid-bosses for Nehéz / Legendás
 *
 * FALLBACKS (v2.0 art phase: new enemy types, map themes and gimmick kinds that index.html / js/art.js may not have yet).
 * The data asks for the new thing and names a stand-in; small getters resolve it whenever the engine reads the field,
 * so the level runs either way and switches over by itself once the engine gains the feature:
 *   group  'lucius 1 ?dolohov:4.4 !'  ->  { want:'lucius', fb:'dolohov', fbHp:4.4 }: g.k is 'lucius' if ENEMIES.lucius
 *          exists, else 'dolohov'; g.hp is xHP (default 1) x fbHp on the stand-in; g.name is the explicit =Name or, on the
 *          stand-in, the wanted enemy's display name (ENEMY table). Stand-in hp = wanted hp (see ART2.ENEMIES_PROPOSAL).
 *          The same { k, fb, fbHp } works in chapter.midBosses and level.hard / level.legend boss entries.
 *   map    fb:{ theme, goal }: map.theme / map.goal are the new ones ('ministry', 'manor', 'dragon') only when js/art.js
 *          has the js/art-themes2.js hooks (ART2.ready()), else these old ones. map.sub picks the look inside a theme.
 *   gimmick { kind:'floo', ..., fallback:{ kind:'pipes', ... } }: map.gimmick is the object itself if index.html's
 *          GM_KINDS has its kind, else its fallback (an implemented kind with its own label / desc).
 *          gimmick.k with gimmick.kfb (nest / canopy / pipes): k is the wanted enemy if it exists, else kfb.
 *   skin   gimmick.skin names the look of an implemented kind used for a new idea (gates 'lifts', goats 'peacock',
 *          stairs 'doors', thestrals 'dobby', ...): the engine runs it as is; the art may draw the skin instead.
 */
const CAMPAIGN = (() => {
  const KEY = (typeof window !== 'undefined' && window.CAMPAIGN_KEY) || 'roxfort-v2-campaign';
  const VERSION = 1;
  const HERO_CAP = 20;
  const BASE_SLOTS = 4, MAX_SLOTS = 6;
  const CHALLENGES = false; // phase 2: Hősi próba / Vas-próba (+1 star each)
  const CH_MODES = ['hero', 'iron'];

  /* ================= difficulty levels (SPEC-v20.md "Campaign difficulty levels") =================
   * The engine reads every number from here. hpMul: enemy hp; waveMul / waveCap: generated wave count
   * (min(cap, round(level waves x waveMul))); bosses: extra mid-boss waves (about 1/3 and 2/3 of the level);
   * withBoss: further bosses next to the chapter boss on boss levels; shield: castle shield; goldMul: starting
   * varázserő; stars: whether the level pays 1-3 stars; extraStars / badge / card: the one-time extras of the first
   * win on that difficulty; matMul: materials multiplier of every win on it. */
  /* Normál balance (user 2026-12-04: "Legyen nehezebb"): the star tree and the base count at this rate in campaign
   * levels (index.html campDamp; the Expedition always uses them in full). Bot check: with full progression the mid
   * bot took 3 stars on 88 of 88 levels, mostly without losing a single shield. hero: the share of the hero's per-level
   * damage growth kept in the campaign (index.html heroStats, which also drops the floor factor there). */
  const PROG_DAMP = { tree:0.5, base:0.5, hero:0.6 };
  const DIFFS = {
    konnyu:{ key:'konnyu', name:'Könnyű', hpMul:0.7, waveMul:1, waveCap:20, bosses:0, withBoss:0, shield:20, goldMul:1.3, stars:false, extraStars:0, matMul:1, badge:null, card:null,
      desc:'Gyengébb ellenfelek (70% életerő), +30% kezdő varázserő. Csillagot nem ad, de a hadjáratban továbbjutsz.' },
    normal:{ key:'normal', name:'Normál', hpMul:1, waveMul:1, waveCap:20, bosses:0, withBoss:0, shield:20, goldMul:1, stars:true, extraStars:0, matMul:1, badge:null, card:null,
      desc:'A pálya eredeti hullámai. 1–3 csillag a megmaradt pajzs szerint.' },
    nehez:{ key:'nehez', name:'Nehéz', hpMul:1.3, waveMul:1.5, waveCap:24, bosses:1, withBoss:0, shield:20, goldMul:1, stars:true, extraStars:1, matMul:2, badge:'laurel', card:null,
      desc:'Másfélszer annyi hullám (legfeljebb 24), 130% életerő és egy extra főellenség. Az első győzelemért babérkoszorú és +1 csillag jár; dupla varázspálca-mag.' },
    legendas:{ key:'legendas', name:'Legendás', hpMul:1.6, waveMul:2, waveCap:30, bosses:2, withBoss:1, shield:10, goldMul:1, stars:true, extraStars:2, matMul:2, badge:'seal', card:'rare',
      desc:'Akár 30 hullám, 160% életerő, két-három főellenség, és csak 10 pajzs. Az első győzelemért Sötét Jegy pecsét, +2 csillag és egy ritka csokibéka-kártya jár.' },
  };
  const DIFF_KEYS = ['konnyu', 'normal', 'nehez', 'legendas'];
  const DIFF_EXTRA = 3; // extra stars per level from the difficulty badges (laurel 1 + seal 2)

  /* ================= map gimmicks (SPEC-v20.md "Map gimmicks — every level an idea") =================
   * GIMMICKS: every level has map.gimmick = { kind, ...params } (one memorable idea per level). Tiles are grid
   * coordinates (24 x 15). A "seg" is two road tiles on one straight stretch of the same path ([[x0,y0],[x1,y1]],
   * every tile between them is road). Times are seconds. An optional label / desc on the object overrides the
   * Hungarian texts of GIMMICK_INFO (CAMPAIGN.gimmickInfo(levelId) returns the merged { kind, label, icon, desc }).
   * A kind the engine does not implement yet is simply ignored: every level stays fully playable without it.
   *
   *  existing engine features (the flag only names them):
   *   train      { }                                   the Hogwarts Express on map.rail sweeps the crossings
   *   fountain   { }                                   map.fountain splits the road
   *   willow     { }                                   the Whomping Willow on map.willow hits whoever comes near
   *   chasm      { }                                   map.chasm, crossed only on covered bridges
   *  new (gimmick phase):
   *   ford       { seg, every:25, warn:3, push:3, dmg:0.2 }   the flying Ford Anglia drives along seg (telegraphed by
   *              headlights warn s before): enemies on it take dmg x max hp and are pushed back push tiles (bosses: no push)
   *   webs       { spots:[[x,y]], burn:2 }             the build spots at / next to these tiles start covered in web:
   *              no building until burn fire hits land on it (Incendio, Weasley fireworks, burning)
   *   centaur    { seg, every:20, warn:2, dmg:60 }      a volley of arrows on seg (dmg x level hpMul, physical)
   *   fog        { pts:[[x,y]], r:2.5, speed:0.25, range:0.6 }   a fog patch of radius r tiles drifts around the
   *              closed loop pts at speed tiles/s; towers inside have range x range
   *   lamps      { spots:[[x,y]], r:2, dmg:1.25, dementorSlow:0.5, style? }   light pools (off-road tiles): enemies
   *              inside take dmg x damage, dementors move x dementorSlow; style:'pumpkin' = floating jack-o'-lanterns
   *   goats      { seg, every:30, dur:3 }               goats cross the road: non-boss enemies on seg wait dur s
   *   caterwaul  { at:[x,y], r:2, cd:15, stun:1.5 }    the first enemy entering r tiles of at sets off the scream:
   *              everyone within r is stunned stun s and stealth is revealed; recharges in cd s
   *   shriek     { at:[x,y], r:3, every:22, fear:2 }    the Shack shrieks: enemies within r walk backwards fear s
   *   gates      { at:[[x,y]], dur:8, uses:1 }          a gate on each road tile; the player clicks one to shut it
   *              for dur s (enemies wait at it), uses times per level
   *   fang       { seg, every:25, dur:3, slow:0.5 }     Hagrid's dog barks at seg: enemies on it move x slow dur s
   *   armour     { at:[[x,y]], hp:300, every:35 }       a suit of armour steps onto each road tile and blocks like a
   *              knight until destroyed (hp x level hpMul), returns every s
   *   peeves     { seg, every:18, dmg:40, towerChance:0.15 }   Peeves drops junk on a random point of seg (area dmg);
   *              with towerChance it hits the nearest tower instead (stun 2 s)
   *   snare      { tiles:[[x,y]], hold:1.5, every:6 }   Devil's Snare road tiles grab one passing enemy for hold s;
   *              fire damage on the tile clears it for 10 s
   *   harp       { at:[x,y], r:3.5, every:20, dur:4, slow:0.5 }   the enchanted harp plays: enemies within r move
   *              x slow for dur s; a 'bolyhoska' boss falls asleep instead
   *   boulder    { seg, every:28, warn:3, dmg:120 }     a boulder rolls along seg from its first tile (telegraphed),
   *              dmg x level hpMul to every enemy it passes
   *   thestrals  { seg, every:24, lift:1 }              thestrals swoop on seg and carry the lift strongest non-boss
   *              enemies back to the start of their path
   *   nest       { spots:[[x,y]], hp:200, every:18, n:4 }   egg sacs on off-road tiles (targetable, hp x level hpMul);
   *              each hatches n akromantula onto the nearest road tile every s until destroyed
   *   mire       { segs:[seg], slow:0.6 }               boggy road stretches: walking enemies move x slow, and
   *              stealthy enemies on them stay hidden even next to towers
   *   canopy     { drops:[[x,y]], every:16, n:4, k:'akromantula', from:4 }   from wave from, n enemies of key k drop
   *              onto a random drop tile (road) every s while a wave is running
   *   hollow     { path:2, openWave:9 }                 path is closed (no portal drawn) before wave openWave; groups
   *              sent to a closed path use path 0 instead
   *   tentacle   { at:[x,y], reach:3, every:20, hold:3, target:'enemy'|'tower' }   the giant squid's tentacle rises at
   *              the water tile at: 'enemy' holds the strongest non-boss enemy within reach tiles for hold s (a helper);
   *              'tower' grabs the nearest tower within reach and disables it hold s (hostile squid)
   *   bludger    { area:[x,y,w,h], n:2, speed:5, dmg:30, towerStun:1 }   n bludgers bounce in straight lines inside the
   *              area (tiles/s); an enemy hit takes dmg x level hpMul, a tower hit is stunned towerStun s
   *   snitch     { every:40, life:6, gold:40 }          the Golden Snitch flits somewhere over the map for life s; a
   *              click (tap) on it pays gold galleons
   *   stag       { seg, every:30, dmg:250, dementorMul:3 }   a silver stag gallops along seg: dmg x level hpMul to
   *              every enemy on it, x dementorMul to dementors
   *   boats      { path:1, openWave:4, dock:[x,y] }     like hollow (path closed before openWave, its groups use path 0),
   *              drawn as boats rowing in and landing at the dock road tile
   *   fireworks  { seg, uses:2, dmg:150 }               a crate of Weasley fireworks beside seg; the player clicks it to
   *              set off a barrage along seg (dmg x level hpMul, sets on fire), uses times per level
   *   tide       { tiles:[[x,y]], every:30, dur:12, speed:1.5 }   the lake floods these road tiles for dur s every s:
   *              walkers there are slowed to x0.7, waterOnly enemies (grindylow) move x speed
   *   merfolk    { at:[x,y], r:3, every:20, dur:5, slow:0.5 }   the merpeople sing: enemies within r move x slow dur s
   *   whirlpool  { at:[x,y], r:2.5, every:18, pull:2 }  enemies within r are dragged back pull tiles along their path
   *              (bosses not); nest / canopy / pipes also take k:'grindylow' etc. (default akromantula)
   *   channels   { }                                   map.channels (the Chamber's water): road tiles crossing them are
   *              flooded and enemies wade slower (existing engine feature)
   *   portraits  { spots:[[x,y]], r:2.5, mark:0.2 }    talking portraits on off-road tiles shout when an enemy passes
   *              within r: stealth is revealed and the enemy takes +mark damage for 4 s
   *   pipes      { drops:[[x,y]], every:18, n:3, k:'akromantula', from:3 }   like canopy, drawn as pipe mouths opening
   *              on these road tiles
   *   stairs     { a:0, b:1, every:30, warn:3 }        the moving staircase: every s (telegraphed warn s before) it swings,
   *              and while swung new spawns sent to path a use path b and vice versa (both paths share the entrance)
   *   gaze       { seg, every:22, warn:1.5, width:1.5, stun:3 }   the basilisk's glance through a mirror sweeps seg
   *              (cone shown warn s before): towers within width tiles of seg are petrified stun s; the hero / Protego blocks
   *   fawkes     { every:45, heal:1, blind:3 }         Fawkes flies over: the boss / elites on the map are blinded (stunned)
   *              blind s and the castle shield regains heal (never above its maximum)
   *   wards      { charges:3 }                         the protective enchantments: the first charges enemies that reach
   *              the castle cost no shield (each breaks one layer of the dome)
   *   bridge_blow { bridge:[x,y], path:0, detour:1 }   a one-shot button on the bridge tile: non-boss enemies on the bridge
   *              fall, path is closed for the rest of the level and its groups use detour
   *   mandrakes  { spots:[[x,y]], every:22, r:2, stun:2 }   students throw mandrakes from these off-road tiles at the
   *              nearest group: everyone within r of the impact is stunned stun s
   *   fiendfyre  { pts:[[x,y]], r:2, speed:0.4, dmg:40, towerStun:2 }   a roaming cursed fire (like fog): enemies inside
   *              burn (dmg x level hpMul per s), towers inside are stunned towerStun s
   *   elves      { every:35, n:4, dur:8 }              the house-elves charge: n elf blockers stand on the road in front of
   *              the leading enemies for dur s (bosses walk through)
   *  v2.0 art phase, NOT in the engine yet (each level carries an implemented fallback, see FALLBACKS at the top):
   *   floo       { pairs:[[[x,y],[x,y]]], every:20, n:3 }   floo fireplaces on off-road tiles: every s the n leading non-boss
   *              enemies within 1.5 tiles of a pair's first fireplace vanish in green flame and step out on the road tile
   *              nearest the second one (only if that is further along their path). Fallback: pipes (c5l1)
   *   dementor_pit { at:[x,y], every:24, n:2, from:3 }  from wave from, n dementors rise from the pit (off-road tile) onto
   *              the nearest road tile every s while a wave runs. Fallback: lamps (c5l4)
   *   timeroom   { at:[x,y], r:3, every:20, dur:5, slow:0.5, fast:1.3 }   inside r tiles enemies move x slow for dur s,
   *              then x fast for dur s, then normal until the next cycle. Fallback: harp (c5l6)
   *   knife      { seg, every:22, warn:1.5, width:1.5, stun:2.5 }   Bellatrix (alive or not) throws her knife along seg:
   *              towers within width tiles are stunned stun s (telegraphed warn s; hero / Protego block). Fallback: gaze (c6l8)
   *   fire_breath { seg, every:24, warn:3, dmg:150 }  a chained dragon breathes fire along seg (telegraphed): dmg x level
   *              hpMul to every enemy on it and sets them burning. Fallback: boulder (L4l1)
   *  skins of implemented kinds (the engine runs the kind; art may draw the skin): gates 'lifts' (c5l2) / 'gate' (c6l1),
   *   portraits 'memos' (c5l3), stairs 'doors' (c5l5), bridge_blow 'shelves' (c5l7), whirlpool 'veil' (c5l8),
   *   goats 'peacock' (c6l2), tide 'ice' (c6l3), fireworks 'chandelier' (c6l4), elves 'cells' (c6l5), thestrals 'dobby'
   *   (c6l7), ford 'minecart' (L4l3), peeves 'rockfall' (L4l7); nest with k:'sarkanyfioka' / kfb:'tundermano' (L4l2)
   */
  /* Chapters 5, 6 and L4 (v2.0 art phase) are built below with fallbacks: they run on the old themes / stand-in enemies
   * until index.html and js/art.js gain js/art-themes2.js and the new ENEMIES entries. */
  const GIMMICK_INFO = {
    train:{ label:'A Roxfort Expressz', icon:'speed', desc:'A vonat időnként végigszáguld a síneken, és elsodorja, aki épp az átjáróban áll.' },
    fountain:{ label:'A szökőkút', icon:'swirl', desc:'Az út kettéválik a szökőkút körül: mindkét ágat védeni kell.' },
    willow:{ label:'A Fúriafűz', icon:'willow', desc:'A fa lecsap mindenkire, aki túl közel megy hozzá.' },
    chasm:{ label:'A szakadék', icon:'arrow_down', desc:'Csak a fedett hidakon lehet átkelni: a hidak szűk torkok.' },
    ford:{ label:'A repülő Ford Anglia', icon:'speed', desc:'Az elvadult autó időnként végigszáguld egy útszakaszon, és elsodorja az ellenfeleket. Figyeld a fényszórókat!' },
    webs:{ label:'Akromantula-hálók', icon:'spider', desc:'Néhány építési helyet háló borít: előbb tűzzel ki kell égetni (Incendio, tűzijáték).' },
    centaur:{ label:'Kentaur-íjászok', icon:'centaur', desc:'A fák közül időnként nyílzápor hull egy útszakaszra.' },
    fog:{ label:'Vándorló köd', icon:'ghost', desc:'Egy ködfolt lassan körbejár: a benne álló tornyok rövidebbre látnak.' },
    lamps:{ label:'Utcai lámpák', icon:'candle', desc:'A lámpák fényében az ellenfelek több sebzést kapnak, a dementorok pedig lelassulnak.' },
    goats:{ label:'Aberforth kecskéi', icon:'goat', desc:'A kecskék időnként átvonulnak az úton, és pár másodpercre feltartják az ellenfeleket.' },
    caterwaul:{ label:'Riasztóbűbáj', icon:'horn', desc:'Aki belép a bűbáj körébe, sikoltást vált ki: a közelben mindenki megtorpan, a láthatatlanok is előbukkannak.' },
    shriek:{ label:'A Szellemszállás sikolya', icon:'ghost', desc:'A ház időnként felsikolt: a közelben járó ellenfelek rémülten hátrálnak.' },
    gates:{ label:'A falu kapui', icon:'door', desc:'A mellékutak kapuját egyszer bezárhatod néhány másodpercre: kattints a kapura.' },
    fang:{ label:'Agyar', icon:'dog', desc:'Hagrid vadkankutyája időnként ráugat egy útszakaszra: az ott járók lelassulnak.' },
    armour:{ label:'Piertotum Locomotor', icon:'armor', desc:'A kastély páncélos lovagjai időnként az útra lépnek, és feltartják az ellenfeleket, amíg össze nem törnek.' },
    peeves:{ label:'Hóborc', icon:'masks', desc:'A kopogószellem tárgyakat dobál az útra, de néha egy tornyot talál el.' },
    snare:{ label:'Ördöghurok', icon:'snare', desc:'Az indák megragadják az arra járókat; a tűz egy időre elűzi őket.' },
    harp:{ label:'Az elvarázsolt hárfa', icon:'note', desc:'A hárfa zenéje időnként lelassít mindenkit a közelben; Bolyhoska el is szunyókál tőle.' },
    boulder:{ label:'Gördülő sziklák', icon:'giant', desc:'A jelzés után szikla gördül végig egy útszakaszon, és mindenkit elsodor.' },
    thestrals:{ label:'Thesztrálok', icon:'bat', desc:'A thesztrálok időnként lecsapnak egy útszakaszra, és a legerősebb támadót visszaviszik az út elejére (a főellenséget nem).' },
    nest:{ label:'Pókfészek', icon:'spider', desc:'A tojászsákokból újabb akromantulák kelnek ki, amíg a tornyok szét nem lövik őket.' },
    mire:{ label:'Ingovány', icon:'potion', desc:'Az ingoványos szakaszokon minden ellenfél lassabban halad, de a lidércfények ott rejtve maradnak.' },
    canopy:{ label:'Pókok a lombok közül', icon:'spider', desc:'A fák koronájából pókok ereszkednek az út közepére.' },
    hollow:{ label:'Aragog odúja', icon:'spider', desc:'A harmadik bejárat, Aragog odúja, csak a {openWave}. hullámtól nyílik meg.' },
    tentacle:{ label:'Az óriáspolip csápja', icon:'squid', desc:'A csáp időnként kinyúlik a tóból, és megragadja a part közelében járó legerősebb ellenfelet.' },
    bludger:{ label:'Gurkók', icon:'target', desc:'Elszabadult gurkók cikáznak a pálya fölött: ellenfelet és tornyot egyaránt eltalálnak.' },
    snitch:{ label:'Az aranycikesz', icon:'snitch', desc:'Időnként felvillan a cikesz a pálya fölött: kattints rá, és galleont kapsz.' },
    stag:{ label:'Az ezüst szarvas', icon:'stag', desc:'A túlpartról időnként ezüst szarvas vágtat végig az úton: a dementorokat különösen megsebzi.' },
    boats:{ label:'Csónakok a tavon', icon:'swirl', desc:'A {openWave}. hullámtól csónakok hoznak ellenfeleket a tavon át egy második partra.' },
    fireworks:{ label:'Weasley-tűzijáték', icon:'fireworks', desc:'Két láda tűzijáték az út mellett: kattints rá, és tűzeső zúdul az útszakaszra.' },
    tide:{ label:'Áradás', icon:'swirl', desc:'A víz időnként elönti a parti útszakaszokat: ott mindenki lassabb, csak a vízidémonok gyorsabbak.' },
    merfolk:{ label:'A sellők dala', icon:'note', desc:'A sellők dala időnként lelassít mindenkit az öböl körül.' },
    whirlpool:{ label:'Az örvény', icon:'swirl', desc:'Az örvény időnként visszarántja a közelében járó ellenfeleket.' },
    channels:{ label:'A csatornák', icon:'swirl', desc:'Ahol az út keresztezi a csatornákat, az ellenfelek csak gázolva, lassan haladnak.' },
    portraits:{ label:'Beszélő festmények', icon:'portrait', desc:'A festmények alakjai kiabálnak, ha valaki elhalad előttük: a láthatatlanok előbukkannak, és több sebzést kapnak.' },
    pipes:{ label:'A csövek', icon:'snake', desc:'A pálya közepén nyíló csövekből ellenfelek másznak elő.' },
    stairs:{ label:'Mozgó lépcsők', icon:'arrow_up', desc:'A lépcső időnként átfordul: a támadók hol az egyik, hol a másik folyosón jönnek. Figyeld a jelzést!' },
    gaze:{ label:'A Baziliszkusz pillantása', icon:'eye', desc:'A tükrökön át végigsöpör a pillantás: a közelben álló tornyok kővé dermednek. A kúp egy pillanattal előbb látszik.' },
    fawkes:{ label:'Fawkes, a főnix', icon:'phoenix', desc:'A főnix időnként lecsap: megvakítja a főellenséget, és könnyei visszaadnak egy pajzsot.' },
    wards:{ label:'Védőbűbájok', icon:'protego', desc:'A kastély védőkupolája az első {charges} betörőt még felfogja: azok nem visznek el pajzsot.' },
    bridge_blow:{ label:'A híd felrobbantása', icon:'blast', desc:'Egyszer felrobbanthatod a hidat (kattints rá): aki rajta van, lezuhan, a többiek kerülőre kényszerülnek.' },
    mandrakes:{ label:'Mandragórák', icon:'mandrake', desc:'A diákok mandragórákat hajigálnak a támadók közé: a sikolyuk megbénítja őket.' },
    fiendfyre:{ label:'Elátkozott tűz', icon:'flame', desc:'Elszabadult lángok vándorolnak a teremben: égetik az ellenfeleket, de a tornyokat is megbénítják.' },
    elves:{ label:'A házimanók rohama', icon:'sock', desc:'A házimanók időnként az útra rohannak, és pár másodpercre feltartják a támadókat.' },
    floo:{ label:'A hop-hálózat', icon:'flame', desc:'Aki egy kandalló mellett halad el, a zöld lángokba lép, és egy másik kandallóból bukkan elő, jóval előrébb az úton.' },
    dementor_pit:{ label:'A dementorok gödre', icon:'dementor', desc:'A tárgyalóterem gödréből időnként dementorok emelkednek fel a pálya közepén.' },
    timeroom:{ label:'Az Időterem', icon:'hourglass', desc:'A terem közepén az idő hullámzik: a körön belül mindenki hol lelassul, hol felgyorsul.' },
    knife:{ label:'Bellatrix kése', icon:'eye', desc:'Bellatrix ezüst kése végigsüvít egy útszakasz mentén: a közelben álló tornyok megbénulnak. A villanás egy pillanattal előbb látszik.' },
    fire_breath:{ label:'Sárkánytűz', icon:'flame', desc:'A jelzés után a sárkány végigfújja tűzzel az útszakaszt: mindenki megég, aki ott jár.' },
  };
  function gimmickInfo(id) {
    const lv = LEVELS[id], g = lv && lv.map && lv.map.gimmick; if (!g) return null;
    const base = GIMMICK_INFO[g.kind] || { label:g.kind, icon:'spark', desc:'' };
    const desc = String(g.desc || base.desc).replace(/\{(\w+)\}/g, (m, k) => (g[k] != null ? g[k] : m));
    return { kind:g.kind, label:g.label || base.label, icon:g.icon || base.icon, desc };
  }

  /* ================= info tables (names + icons, also usable without index.html) ================= */
  const ALLY = {
    diak:{ name:'Diák', icon:'student' }, patronus:{ name:'Patrónus', icon:'stag' }, flitwick:{ name:'Flitwick professzor', icon:'wizard' },
    bimba:{ name:'Bimba professzor', icon:'mandrake' }, weasley:{ name:'Weasley-ikrek', icon:'fireworks' }, hagrid:{ name:'Hagrid', icon:'crossbow' },
    grop:{ name:'Grop', icon:'foot' }, aberforth:{ name:'Aberforth Dumbledore', icon:'goat' }, neville:{ name:'Neville Longbottom', icon:'sword' },
    luna:{ name:'Luna Lovegood', icon:'hare' }, kingsley:{ name:'Kingsley Shacklebolt', icon:'lightning' }, molly:{ name:'Molly Weasley', icon:'yarn' },
    csikocsor:{ name:'Csikócsőr', icon:'hippogriff' }, kentaur:{ name:'Kentaurok', icon:'centaur' }, manok:{ name:'Házimanók', icon:'sock' },
    mcgalagony:{ name:'McGalagony professzor', icon:'cat' },
    // v2.0 second half (chapters 4-7, L3, L4)
    hermione:{ name:'Hermione Granger', icon:'hermione' }, ginny:{ name:'Ginny Weasley', icon:'bat' }, lupin:{ name:'Remus Lupin', icon:'wolf' },
    tonks:{ name:'Nymphadora Tonks', icon:'tonks' }, ron:{ name:'Ron Weasley', icon:'chess_knight' }, seamus:{ name:'Seamus Finnigan', icon:'blast' },
    lumpsluck:{ name:'Horatius Lumpsluck', icon:'potion' }, pomfrey:{ name:'Madam Pomfrey', icon:'healing' }, sellok:{ name:'Sellők', icon:'trident' },
    charlie:{ name:'Charlie Weasley', icon:'dragon' },
  };
  const ALLY_SHORT = {
    diak:'Kábító átok egy célpontra. Megbízható alapvédő.', patronus:'Ezüst fény a közelben; a dementorokat háromszorosan sebzi.',
    weasley:'Robbanó tűzijáték: területre sebez és felgyújt.', hagrid:'Lassú, de hatalmas fizikai sebzés, messzire lő.',
    flitwick:'Villámgyors bűbájok; a halálfalók pálcáját kiütheti.', bimba:'A mandragóra sikolya a közelben mindenkit megbénít.',
    neville:'Közelharcos: Griffendél kardjával nagyot sújt.', manok:'Olcsó, szorgalmas védők; a kések páncélt hasítanak.',
    mcgalagony:'Kőlovagot kelt életre, aki elállja az utat.', luna:'Ezüst nyúl patrónusa lelassítja a közeli ellenfeleket.',
    csikocsor:'Lecsap a legerősebb ellenfélre; trollok és óriások ellen dupla sebzés.', kingsley:'Auror: nagyon messzire lő, átkai átütik a mágikus védelmet.',
    grop:'Óriási dobbantás: a közelben mindenkit megsebez és megbénít.', aberforth:'Kecske patrónusa visszalöki a közeli ellenfeleket.',
    kentaur:'Három nyílvessző egyszerre, nagyon messzire; a találat megjelöli a célt.', molly:'Párbaj-átkai Bellatrix és az óriások ellen különösen erősek.',
    hermione:'Három varázslatot vált: Stupor, Incendio, Petrificus Totalus.', ginny:'Denevér-rontása megvakítja a célt: nem sebez, nem átkoz.',
    lupin:'Farkas patrónusa a dementorokat és a vérfarkasokat különösen sebzi.', tonks:'Auror-jele megjelöli a célt: mindenkitől több sebzést kap.',
    ron:'Varázslósakk: kő sakkfigura állja el az utat, és lesújt.', seamus:'Nagy robbanások: tűz, hátralökés, lassítás.',
    lumpsluck:'Bájitalok: altató, zsugorító, puffasztó; szerencse-aura a társaknak.', pomfrey:'Gyógyítja a lovagokat és a védelmezőt; időnként +1 pajzs.',
    sellok:'Csak víz mellé építhetők; a szigony átdöf és lassít.', charlie:'Sárkányszelídítő: a nagy lényeket kábítja és kétszeresen sebzi.',
  };
  const SPELL = {
    q:{ key:'stupor', name:'Stupor', icon:'stupor', desc:'Kábító átok a kattintott ellenfélre (Q).' },
    w:{ key:'protego', name:'Protego', icon:'protego', desc:'5 másodpercig semmi nem sebzi a pajzsot (W).' },
    e:{ key:'patronum', name:'Expecto Patronum', icon:'stag', desc:'Ezüst szarvas vágtat végig az úton; a dementorokat súlyosan sebzi (E).' },
    r:{ key:'incendio', name:'Incendio', icon:'flame', desc:'Tűzcsóva egy területre (R).' },
    a:{ key:'petrificus', name:'Petrificus Totalus', icon:'ice', desc:'Egy területen mindenki megdermed (A).' },
    d:{ key:'leviosa', name:'Wingardium Leviosa', icon:'feather', desc:'A legközelebbi ellenfelet a levegőbe emeli és visszadobja az úton (D).' },
    g:{ key:'bombarda', name:'Bombarda', icon:'blast', desc:'Hatalmas robbanás nagy területen (G).' },
    h:{ key:'serege', name:'Dumbledore Serege', icon:'da_coin', desc:'2–3 DS-diák érkezik a kattintott útszakaszra, és elállja az utat (H).' },
    // v2.0 (chapters 4-7): the unlock id is the engine's spell key itself
    lumos:{ key:'lumos', name:'Lumos Maxima', icon:'lumos', desc:'Vakító fénygömb: előcsalja a láthatatlanokat, lassít, megvakít, és több sebzést kapnak (L).' },
    reducto:{ key:'reducto', name:'Reducto', icon:'reducto', desc:'Robbantó átok: egy időre szétveri az ellenfél páncélját (C).' },
    aguamenti:{ key:'aguamenti', name:'Aguamenti', icon:'aguamenti', desc:'Vízsugár: visszalök, lassít, eloltja az elátkozott tüzet (K).' },
    protegomax:{ key:'protegomax', name:'Protego Maxima', icon:'protego_max', desc:'A Protego helyett: védi a pajzsot, és nagy védőkupolát emel a kattintott helyre (W).' },
  };
  /* v2.0 hero wands (picked on the world map before a level; the numbers live in index.html WAND_FX, the art in
   * js/art-allies2.js ART3.WANDS). Unlocked through unlocks.wand of a level; null = the plain starting wand. */
  const WANDS = {
    fuz:{ name:'Fűzfa pálca', core:'unikornisszőr', stats:'+12% életerő és hatótáv', passive:'Kétszer olyan gyorsan gyógyul harcon kívül.' },
    magyal:{ name:'Magyalfa pálca', core:'főnixtoll', stats:'+10% sebzés és varázslaterő', passive:'30%-kal hamarabb éled újra.' },
    szolo:{ name:'Szőlőtő pálca', core:'sárkányszívhúr', stats:'A varázslatok 10%-kal hamarabb töltődnek', passive:'Minden varázslatnál életerőt nyer vissza (10%).' },
    gyertyan:{ name:'Gyertyánfa pálca', core:'sárkányszívhúr', stats:'+20% sebzés, +10% támadási sebesség', passive:'A Stupor még két közeli ellenfelet eltalál, és tovább bénít.' },
    bodza:{ name:'Bodzapálca', core:'thesztrálszőr', stats:'+15% minden: életerő, sebzés, varázslaterő', passive:'A végső varázslat 25%-kal hamarabb töltődik.', legendary:true },
  };
  const WAND_KEYS = Object.keys(WANDS);
  const ENEMY = {
    halalfalo:{ name:'Halálfaló', icon:'deatheater', note:'A Sötét Nagyúr szolgája; a varázslatok ellen kissé védett.' },
    farkas:{ name:'Vérfarkas', icon:'wolf', note:'Gyors, falkában támad.' },
    akromantula:{ name:'Akromantula', icon:'spider', note:'Óriáspók, nagy csapatokban jön.' },
    inferus:{ name:'Inferus', icon:'inferius', note:'Lassú, szívós élőhalott; fél a tűztől.' },
    troll:{ name:'Hegyi troll', icon:'troll', note:'Lassú, hatalmas életerejű, páncélos óriás. Három pajzsot visz el.' },
    dementor:{ name:'Dementor', icon:'dementor', note:'Repül, átsuhan a lovagok felett; csak a patrónus sebzi igazán.' },
    orias:{ name:'Óriás', icon:'giant', note:'Elit ellenfél, rengeteg életerővel.' },
    fenrir:{ name:'Fenrir Greyback', icon:'wolf', note:'Üvöltése vérfarkasokat hív és gyorsítja őket.' },
    fejvadasz:{ name:'Fejvadász', icon:'snatcher', note:'Párban jön; ha beér, galleont is lop.' },
    vorossapkas:{ name:'Vörössapkás', icon:'redcap', note:'Csapatban jön, időnként a föld alá bújik.' },
    tundermano:{ name:'Cornwalli tündérmanó', icon:'pixie', note:'Repülő raj, cikázik; nagyon kevés élete van.' },
    durrfarku:{ name:'Durrfarkú szurcsók', icon:'skrewt', note:'Vastag páncél; időnként előrerobban.' },
    mumus:{ name:'Mumus', icon:'boggart', note:'Alakot vált: hol a fizikai, hol a varázssebzés nem hat rá.' },
    hinkypunk:{ name:'Lidércfény', icon:'hinkypunk', note:'Láthatatlan, amíg terület-sebzés nem éri vagy torony közelébe nem ér.' },
    grindylow:{ name:'Bundás vízidémon', icon:'grindylow', note:'Csak vizes pályán; a víz mellett gyors.' },
    dolohov:{ name:'Antonin Dolohov', icon:'dolohov', note:'Elit halálfaló: lila átka megbénítja a tornyokat.' },
    bazilliszkusz:{ name:'Baziliszkusz', icon:'basilisk', note:'Pillantása kővé dermeszti a tornyokat.' },
    bellatrix:{ name:'Bellatrix Lestrange', icon:'bellatrix', note:'Előrehoppanál, fél életnél dühbe gurul.' },
    nagini:{ name:'Nagini', icon:'snake', note:'Voldemort kígyója.' }, voldemort:{ name:'Voldemort', icon:'skull', note:'A Sötét Nagyúr.' },
    lucius:{ name:'Lucius Malfoy', icon:'deatheater', note:'A halálfalók vezére a Minisztériumban; botjába rejtett pálcájának átka megbénítja a tornyokat.' },
    mennydorgo:{ name:'Magyar mennydörgő', icon:'dragon', note:'A legvadabb sárkány: pikkelyei a legtöbb átkot lepattintják, tüze felperzseli az utat.' },
    sarkanyfioka:{ name:'Sárkányfióka', icon:'dragon', note:'Kis repülő sárkány, rajokban jön; gyors és cikázik.' },
    aragog:{ name:'Aragog', icon:'spider', note:'Az ősöreg, vak akromantula, a pókok ura.' },
    mosag:{ name:'Mosag', icon:'spider', note:'Aragog párja, hatalmas fekete akromantula.' },
    squid:{ name:'Óriáspolip', icon:'squid', note:'A Fekete-tó óriáspolipja; csápjai a vízből törnek elő.' },
    bolyhoska:{ name:'Bolyhoska', icon:'dog3', note:'Háromfejű óriáskutya; a zenétől elalszik.' },
  };
  // index.html's own tables win when present (fresher texts)
  function allyInfo(k) {
    const t = typeof TOWERS !== 'undefined' && TOWERS[k];
    const a = ALLY[k] || { name:k, icon:'spark' };
    return { key:k, name:(t && t.name) || a.name, icon:(t && t.icon) || a.icon, desc:ALLY_SHORT[k] || (t && t.desc) || '' };
  }
  function enemyInfo(k) {
    const t = typeof ENEMIES !== 'undefined' && ENEMIES[k];
    const a = ENEMY[k] || { name:k, icon:'skull', note:'' };
    return { key:k, name:(t && t.name) || a.name, icon:(t && t.icon) || a.icon, desc:a.note };
  }
  const spellInfo = k => Object.assign({ letter:k }, SPELL[k] || { name:k, icon:'wand', desc:'' });

  /* ================= wave notation =================
   * A wave is written as 'halalfalo 4 @1 x2 =Név !, farkas 3': groups separated by commas; in a group the enemy key,
   * the count, @path (default 0), xHP (extra hp multiplier), =Name (display name override), ! (boss group),
   * ?key:mul (stand-in enemy key and its hp multiplier while the wanted type does not exist, see FALLBACKS).
   * Wave flags in front: '~' rest wave, '>' ordered (spawn in the written order). */
  function W(s) {
    const w = { groups:[] };
    s = s.trim();
    for (;;) {
      if (s[0] === '~') { w.rest = true; s = s.slice(1).trim(); } else if (s[0] === '>') { w.order = true; s = s.slice(1).trim(); } else break;
    }
    for (const part of s.split(',')) {
      const tk = part.trim().split(/\s+/); if (!tk[0]) continue;
      const g = { k:tk[0], n:Math.max(1, parseInt(tk[1], 10) || 1), path:0 };
      for (const t of tk.slice(2)) {
        if (t[0] === '@') g.path = parseInt(t.slice(1), 10) || 0;
        else if (t[0] === 'x') g.hp = parseFloat(t.slice(1)) || 1;
        else if (t[0] === '=') g.name = t.slice(1).replace(/_/g, ' ');
        else if (t === '!') g.boss = true;
        else if (t[0] === '?') { const f = t.slice(1).split(':'); g.fb = f[0]; g.fbHp = parseFloat(f[1]) || 1; }
      }
      w.groups.push(g);
    }
    return w;
  }

  /* ================= map palettes (same look as the run maps of these themes) ================= */
  const PAL = {
    village:{ grass:['#3a3f2e', '#363a2b'], road:'#6e665a', night:'rgba(10,12,32,.48)' },
    village2:{ grass:['#34452c', '#30402a'], road:'#6b5a44', night:'rgba(8,10,30,.5)' },
    square:{ grass:['#4e4a40', '#4a463c'], road:'#7a7262', night:'rgba(10,12,32,.46)' },
    station:{ grass:['#46443a', '#424036'], road:'#6e6656', night:'rgba(10,12,32,.46)' },
    hut:{ grass:['#3a5a2a', '#365426'], road:'#6e5a3a', night:'rgba(8,12,32,.42)' },
    bridge:{ grass:['#4a4a46', '#464642'], road:'#6e6050', night:'rgba(10,10,30,.48)' },
    courtyard:{ grass:['#5a564e', '#545048'], road:'#7a7064', night:'rgba(10,10,28,.46)' },
    hall:{ grass:['#4a3424', '#45301f'], road:'#6a5038', night:'rgba(12,10,26,.4)' },
    willow:{ grass:['#35522a', '#314c26'], road:'#6a5636', night:'rgba(8,12,32,.44)' },
    deepforest:{ grass:['#24381e', '#21341b'], road:'#5a4a32', night:'rgba(4,8,22,.55)' },
    boathouse:{ grass:['#2e4a34', '#2a4530'], road:'#5e5a4a', night:'rgba(6,12,34,.44)' },
    lake:{ grass:['#2d4a33', '#29452f'], road:'#5d5a4c', night:'rgba(6,12,34,.42)' },
    quidditch:{ grass:['#3b5c2a', '#365527'], road:'#80704f', night:'rgba(8,12,34,.38)' },
    ministry:{ grass:['#141c26', '#0c1118'], road:'#1e2530', night:'rgba(6,10,30,.40)' },
    manor:{ grass:['#24342a', '#1e2c24'], road:'#8a8476', night:'rgba(8,12,34,.46)' },
    dragon:{ grass:['#2e2a27', '#252220'], road:'#4a4038', night:'rgba(20,8,12,.42)' },
  };
  const M = (pal, o) => Object.assign({}, PAL[pal], o);

  /* ================= chapters ================= */
  const CHAPTERS = [
    { id:1, n:1, midBosses:[{ k:'orias' }, { k:'fenrir', minIdx:5 }], kind:'main', name:'Roxmorts', theme:'village', crest:'crest_hogsmeade', boss:'fenrir', ready:true,
      desc:'A halálfalók Roxmortson át akarnak a kastélyba jutni: a Szárnyas Vadkan pincéjéből titkos alagút vezet a Roxfortba. Aberforth Dumbledore fogadóját és a falut kell megvédened, amíg a kastély felkészül.' },
    { id:2, n:2, midBosses:[{ k:'dolohov' }, { k:'orias' }], kind:'main', name:'A Tiltott Rengeteg', theme:'deepforest', crest:'crest_forest', boss:'dolohov', ready:true,
      desc:'A Rengeteg ösvényein vérfarkasok, óriáspókok és halálfalók lopakodnak a park felé. Antonin Dolohov vezeti őket Hagrid kunyhója és a Fúriafűz mellett.' },
    { id:3, n:3, midBosses:[{ k:'dolohov' }, { k:'orias' }], kind:'main', name:'A Fekete-tó és a park', theme:'boathouse', crest:'crest_lake', boss:'bellatrix', ready:true,
      desc:'A csónakháztól a kviddicspályáig ég a park. Bellatrix Lestrange maga vezeti a rohamot a kastély hídjai felé.' },
    { id:4, n:4, midBosses:[{ k:'dolohov' }, { k:'orias' }, { k:'bazilliszkusz', minIdx:5 }], kind:'main', name:'A Titkok Kamrája', theme:'chamber', crest:'crest_chamber', boss:'bazilliszkusz', ready:true,
      desc:'A kastély alatti csatornákban valami ősi ébred. A Kamra mélyén a Baziliszkusz vár.' },
    { id:5, n:5, midBosses:[{ k:'dolohov' }, { k:'bellatrix', minIdx:5 }], kind:'main', name:'A Mágiaügyi Minisztérium', theme:'ministry', crest:'crest_ministry', boss:'lucius', ready:true,
      desc:'A Minisztérium elesett. Az Átrium és a Misztériumügyi Főosztály folyosóin Lucius Malfoy emberei uralkodnak.' },
    { id:6, n:6, midBosses:[{ k:'dolohov' }, { k:'bellatrix' }], kind:'main', name:'A Malfoy-kúria', theme:'manor', crest:'crest_manor', boss:'bellatrix', ready:true,
      desc:'A Sötét Nagyúr főhadiszállása. A kúria termeiben Bellatrix Lestrange minden eddiginél veszélyesebb.' },
    { id:7, n:7, midBosses:[{ k:'nagini' }, { k:'bellatrix' }, { k:'dolohov' }], kind:'main', name:'A roxforti csata', theme:'courtyard', crest:'crest_battle', boss:'voldemort', ready:true,
      desc:'Az utolsó éjszaka. A kastélyudvar, a Nagyterem és a viadukt a végső összecsapás színhelye: Voldemort maga jön, oldalán Naginivel.' },
    // Legendary creature chapters: separate tabs with a gold frame, unlocked by a main chapter's boss
    { id:'L1', n:1, midBosses:[{ k:'troll', hp:3, name:'Trollvezér' }], kind:'legendary', name:'Bolyhoska és a hegyi trollok', theme:'courtyard', crest:'crest_dog', boss:'bolyhoska', ready:true, unlockAfter:1,
      creatures:'Bolyhoska, hegyi trollok, ördöghurok',
      desc:'A halálfalók hegyi trollokat bérelnek, és elvarázsolják a háromfejű Bolyhoskát is. Hagrid kunyhójától a harmadik emeleti folyosóig mindenhol trollnyomok vezetnek a kastély felé.' },
    { id:'L2', n:2, midBosses:[{ k:'mosag', fb:'akromantula', fbHp:25 }, { k:'orias' }], kind:'legendary', name:'Aragog birodalma', theme:'deepforest', crest:'crest_spider', boss:'aragog', ready:true, unlockAfter:2,
      creatures:'akromantulák, Aragog, kentaurok',
      desc:'A Rengeteg legmélyén az akromantulák fészke. Aragog népe éhes, és a kentaurok csak akkor segítenek, ha méltónak bizonyulsz.' },
    { id:'L3', n:3, midBosses:[{ k:'grindylow', hp:12 }, { k:'dementor', hp:8 }], kind:'legendary', name:'A Fekete-tó mélye', theme:'boathouse', crest:'crest_lake', boss:'squid', ready:true, unlockAfter:3,
      creatures:'sellők, bundás vízidémonok, óriáspolip',
      desc:'A tó vize alatt sellők és bundás vízidémonok élnek. Az óriáspolip ébredése mindent eldönthet.' },
    { id:'L4', n:4, midBosses:[{ k:'orias' }], kind:'legendary', name:'Sárkányok', theme:'dragon', crest:'crest_dragon', boss:'mennydorgo', ready:true, unlockAfter:5,
      creatures:'Magyar mennydörgő, sárkányfiókák, thesztrálok, Fawkes',
      desc:'A halálfalók sárkányokat szabadítanak el. A Magyar mennydörgő tüze ellen csak a thesztrálok és Fawkes, a főnix segíthet.' },
  ];

  /* ================= levels ================= */
  const LV = [];
  const L = o => { LV.push(o); return o; };

  /* ----- Chapter 1: Roxmorts ----- */
  L({ id:'c1l1', chapter:1, idx:1, name:'A Szárnyas Vadkan', ref:1, startGold:160, hpMul:1, boss:null,
    story:'Aberforth Dumbledore bezárja a fogadó spalettáit: halálfalók tűntek fel a falu nyugati végén. A kocsma pincéjéből nyílik a titkos alagút a kastélyba, ezért ide senki nem juthat be. Állíts diákokat az út mellé, és kábítsd el, aki közel jön!',
    map:M('village', { theme:'village', goal:'pub', name:'A Szárnyas Vadkan', decor:['house', 'house', 'house', 'lamp', 'barrel'], decorRate:0.2, decorEdge:0.55,
      gimmick:{ kind:'goats', seg:[[6,10],[10,10]], every:30, dur:3 },
      pts:[[-1,5],[5,5],[5,10],[11,10],[11,4],[17,4],[17,9],[24,9]] }),
    waves:['halalfalo 4', 'halalfalo 6', 'halalfalo 7', '~halalfalo 4', 'halalfalo 9', 'halalfalo 12'].map(W),
    unlocks:{ allies:['diak'], spells:['q'], base:false, expedition:false }, intro:['halalfalo'] });

  L({ id:'c1l2', chapter:1, idx:2, name:'Dementorok a főutcán', ref:1.5, startGold:180, hpMul:1, boss:null,
    story:'A Minisztérium dementorai elhagyták az őrhelyüket, és most a halálfalók oldalán suhannak a főutcán. A hideg köd két felé ágazik a házsor körül. Csak a patrónus fénye űzi el őket igazán.',
    map:M('village', { theme:'village', goal:'pub', name:'Dementorok a főutcán', decor:['house', 'house', 'lamp', 'barrel', 'fence'], decorRate:0.18, decorEdge:0.55,
      gimmick:{ kind:'lamps', spots:[[8,5],[14,10],[18,9]], r:2, dmg:1.25, dementorSlow:0.5 },
      pts:[[-1,8],[4,8],[4,3],[12,3],[12,8],[16,8],[16,12],[20,12],[20,7],[24,7]],
      alt:[[[-1,8],[4,8],[4,12],[12,12],[12,8],[16,8],[16,12],[20,12],[20,7],[24,7]]] }),
    waves:['halalfalo 5', 'halalfalo 4 @1, halalfalo 3', 'dementor 1, halalfalo 4', 'halalfalo 6 @1, halalfalo 4', '~dementor 2, halalfalo 3',
      'halalfalo 6, halalfalo 5 @1, dementor 1 @1', 'halalfalo 8, halalfalo 6 @1, dementor 3'].map(W),
    unlocks:{ allies:['patronus'], spells:[], base:false, expedition:false }, intro:['dementor'] });

  L({ id:'c1l3', chapter:1, idx:3, name:'Roxmorts főtere', ref:2, startGold:200, hpMul:1.05, boss:null,
    story:'A szökőkút körül felborult standok és szétszórt cukorkák a Mézesfalásból. Vörössapkások bújnak elő a pincékből, és egy második csapat már az északi sikátorban jár. Fred és George Weasley egy láda tűzijátékkal érkezik segíteni.',
    map:M('square', { theme:'square', goal:'pub', name:'Roxmorts főtere', decor:['cart', 'stall', 'lamp', 'barrel', 'house'], decorRate:0.16, decorEdge:0.55, fountain:[10, 6, 3, 3],
      gimmick:{ kind:'fountain' },
      pts:[[-1,11],[6,11],[6,4],[15,4],[15,10],[19,10],[19,6],[24,6]],
      alt:[[[13,-1],[13,4],[15,4],[15,10],[19,10],[19,6],[24,6]]] }),
    waves:['halalfalo 5', 'vorossapkas 8', 'halalfalo 4 @1, halalfalo 4', 'vorossapkas 8 @1, dementor 1', '~halalfalo 3',
      'vorossapkas 8, halalfalo 5 @1', 'dementor 2 @1, vorossapkas 12, halalfalo 4', 'halalfalo 8, vorossapkas 8 @1, vorossapkas 8, dementor 2'].map(W),
    unlocks:{ allies:['weasley'], spells:[], base:true, expedition:false }, intro:['vorossapkas'] });

  L({ id:'c1l4', chapter:1, idx:4, name:'A roxmortsi vasútállomás', ref:2.5, startGold:220, hpMul:1.45, boss:null,
    story:'Vérfarkasok érkeztek a hegyek felől, és az állomáson át rohannak a falu felé. Az út négyszer is keresztezi a síneket, a Roxfort Expressz pedig nem áll meg senkiért. Hagrid a számszeríjával jön, és megtanulod a Protegót is.',
    map:M('station', { theme:'station', goal:'pub', name:'A roxmortsi vasútállomás', decor:['bench', 'crate', 'luggage', 'sign', 'lamp'], decorRate:0.12, decorEdge:0.5,
      rail:{ y:7, x0:0, x1:23 },
      gimmick:{ kind:'train' },
      pts:[[-1,3],[4,3],[4,11],[10,11],[10,2],[16,2],[16,11],[20,11],[20,5],[24,5]] }),
    waves:['halalfalo 6', 'farkas 3', 'halalfalo 5, farkas 4', 'vorossapkas 8, farkas 3', 'dementor 2, halalfalo 5', 'farkas 8', '~halalfalo 4',
      'halalfalo 10, farkas 7, vorossapkas 6, dementor 1, farkas 6, inferus 1 x2',
      '>farkas 6, halalfalo 10, dementor 3, vorossapkas 10, farkas 8, farkas 8, troll 1 x2'].map(W),
    unlocks:{ allies:['hagrid'], spells:['w'], base:false, expedition:false }, intro:['farkas'] });

  L({ id:'c1l5', chapter:1, idx:5, name:'A Három Seprű', ref:3, startGold:200, hpMul:1.8, boss:null,
    story:'Madam Rosmerta kocsmája előtt hosszan kanyarog az út a falu körül. Fejvadászok portyáznak párban: ha beérnek, a galleonodat is elviszik. Flitwick professzor gyors bűbájai jól jönnek a pálcás ellenfelek ellen.',
    map:M('village', { theme:'village', goal:'pub', name:'A Három Seprű', decor:['house', 'house', 'lamp', 'barrel', 'fence'], decorRate:0.17, decorEdge:0.5,
      gimmick:{ kind:'caterwaul', at:[12,5], r:2, cd:15, stun:1.5 },
      pts:[[-1,3],[20,3],[20,7],[3,7],[3,11],[24,11]] }),
    waves:['halalfalo 6', 'fejvadasz 4', 'halalfalo 6, fejvadasz 2', 'farkas 5, vorossapkas 8', 'fejvadasz 6, dementor 1', '~halalfalo 4',
      'halalfalo 12, fejvadasz 6', 'farkas 8, vorossapkas 14, dementor 1, tundermano 10, inferus 1 x2',
      'dementor 4, halalfalo 10, fejvadasz 6, farkas 8', 'halalfalo 16, farkas 9, fejvadasz 8, dementor 3, tundermano 10, troll 1 x2'].map(W),
    unlocks:{ allies:['flitwick'], spells:[], base:false, expedition:false }, intro:['fejvadasz'] });

  L({ id:'c1l6', chapter:1, idx:6, name:'A Szellemszállás', ref:3.5, startGold:265, hpMul:1.86, boss:null,
    story:'A falu szélén, a Szellemszállás alatt két ösvény fut össze: egy nyugat felől, egy a déli dombokról. Valaki Cornwalli tündérmanók ketreceit nyitotta ki, és a raj most a halálfalók előtt cikázik. Bimba professzor mandragórákat hozott.',
    map:M('village2', { theme:'village', goal:'pub', name:'A Szellemszállás', decor:['house', 'pine', 'fence', 'rock'], decorRate:0.14, decorEdge:0.5,
      gimmick:{ kind:'shriek', at:[16,6], r:3, every:22, fear:2 },
      pts:[[-1,4],[7,4],[7,9],[13,9],[13,4],[19,4],[19,8],[24,8]],
      alt:[[[10,15],[10,9],[13,9],[13,4],[19,4],[19,8],[24,8]]] }),
    waves:['halalfalo 6', 'tundermano 12', 'halalfalo 5 @1, farkas 3', 'tundermano 12 @1, vorossapkas 8', '~halalfalo 3, dementor 1 @1',
      'farkas 6 @1, halalfalo 6', 'tundermano 18, fejvadasz 6 @1, farkas 4 @1', 'halalfalo 10, vorossapkas 10 @1, dementor 3 @1, farkas 8 @1',
      'farkas 10 @1, tundermano 18, inferus 1 x2',
      'halalfalo 12, halalfalo 8 @1, farkas 8 @1, tundermano 18, dementor 3 @1, tundermano 10 @1, troll 1 x2'].map(W),
    unlocks:{ allies:['bimba'], spells:[], base:false, expedition:false }, intro:['tundermano'] });

  L({ id:'c1l7', chapter:1, idx:7, name:'Roxmorts kapui', ref:4, startGold:275, hpMul:1.92, boss:null,
    story:'Három irányból zárják körbe a falut: nyugatról, a hegyi ösvényről és a déli rétekről. A halálfalók inferusokat is hoztak, akik csak a tűztől félnek. Neville Longbottom kardot ragad, és melletted áll.',
    map:M('square', { theme:'square', goal:'pub', name:'Roxmorts kapui', decor:['cart', 'stall', 'lamp', 'barrel', 'house'], decorRate:0.15, decorEdge:0.55, fountain:[8, 6, 3, 3],
      gimmick:{ kind:'gates', at:[[8,2],[14,12]], dur:8, uses:1 },
      pts:[[-1,10],[6,10],[6,4],[12,4],[12,10],[17,10],[17,7],[24,7]],
      alt:[[[3,-1],[3,2],[15,2],[15,7],[17,7],[24,7]], [[9,15],[9,12],[20,12],[20,7],[24,7]]] }),
    waves:['halalfalo 6', 'halalfalo 4 @1, halalfalo 4 @2', 'inferus 2, halalfalo 4', 'farkas 5 @2, vorossapkas 8 @1', 'inferus 3 @1, tundermano 12',
      '~halalfalo 4 @2', 'inferus 4, fejvadasz 6 @2, dementor 2 @1', 'halalfalo 10, farkas 6 @1',
      'inferus 5 @2, vorossapkas 14, tundermano 18 @1, farkas 8 @2', 'dementor 4 @1, farkas 10 @2, halalfalo 10 @1, tundermano 10 @1, inferus 1 x3',
      'inferus 7, halalfalo 12 @1, farkas 9 @2, fejvadasz 8 @2, dementor 4 @1, farkas 8 @1, troll 1 x2'].map(W),
    unlocks:{ allies:['neville'], spells:[], base:false, expedition:false }, intro:['inferus'] });

  L({ id:'c1l8', chapter:1, idx:8, name:'Fenrir Greyback', ref:5, startGold:245, hpMul:2.0, boss:'fenrir',
    story:'Telihold van. Fenrir Greyback a falkájával az állomás felől tör be Roxmortsba, és az út kétfelé ágazik a sínek mentén. Ha Fenrir eléri a Szárnyas Vadkant, az alagút elveszett. Az Expecto Patronum ezüst szarvasa most a te kezedben van.',
    map:M('station', { theme:'station', goal:'pub', name:'Fenrir Greyback', decor:['bench', 'crate', 'luggage', 'sign', 'lamp'], decorRate:0.12, decorEdge:0.5,
      rail:{ y:10, x0:0, x1:23 },
      gimmick:{ kind:'train' },
      pts:[[-1,4],[5,4],[5,12],[11,12],[11,7],[17,7],[17,12],[21,12],[21,6],[24,6]],
      alt:[[[-1,4],[14,4],[14,7],[17,7],[17,12],[21,12],[21,6],[24,6]]] }),
    waves:['farkas 4', 'halalfalo 6 @1, halalfalo 4', 'farkas 6, vorossapkas 8 @1', 'inferus 3, dementor 2 @1', 'fejvadasz 6, farkas 4 @1',
      '~halalfalo 4', 'farkas 8, tundermano 12 @1', 'inferus 4 @1, halalfalo 10', 'farkas 12, dementor 4 @1', '~farkas 4 @1, fejvadasz 4',
      'halalfalo 14, inferus 5 @1, farkas 10, vorossapkas 10 @1, dementor 2 @1',
      '>farkas 8 @1, farkas 6, halalfalo 8 @1, dementor 3 @1, fenrir 1 !, farkas 8 @1'].map(W),
    unlocks:{ allies:[], spells:['e'], base:false, expedition:false, chapter:2 }, intro:['fenrir'] });

  /* ----- Legendary chapter L1: Bolyhoska és a hegyi trollok ----- */
  L({ id:'L1l1', chapter:'L1', idx:1, name:'Trollnyomok', ref:4, startGold:230, hpMul:1.92, boss:null,
    story:'Hagrid kunyhója körül hatalmas lábnyomok vezetnek a tökágyásokon át. A halálfalók hegyi trollokat béreltek, és a trollok egyenesen a kastély felé tartanak. Lassúak, de egyetlen troll három pajzsot is elvisz.',
    map:M('hut', { theme:'hut', name:'Trollnyomok', decor:['pumpkin', 'pumpkin', 'woodpile', 'fence', 'pine', 'bush'], decorRate:0.14, decorEdge:0.5, fireflies:true, hut:[8, 6],
      gimmick:{ kind:'fang', seg:[[6,3],[12,3]], every:25, dur:3, slow:0.5 },
      pts:[[-1,9],[5,9],[5,3],[13,3],[13,11],[19,11],[19,6],[24,6]] }),
    waves:['halalfalo 6', 'troll 1', 'halalfalo 6, vorossapkas 8', 'troll 1, halalfalo 4', 'farkas 8, halalfalo 4', '~vorossapkas 4',
      'troll 2, vorossapkas 8', 'halalfalo 8, farkas 4, tundermano 12', 'troll 2, inferus 4, halalfalo 6',
      'troll 3, halalfalo 10, farkas 6, farkas 6, dementor 2, troll 1 x3, farkas 8'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:['troll'],
    creature:{ name:'Hegyi trollok', icon:'troll' } });

  L({ id:'L1l2', chapter:'L1', idx:2, name:'A fedett híd', ref:4.3, startGold:235, hpMul:1.98, boss:null,
    story:'A szakadék fölött két fedett híd visz a kastély felé, és mindkettőn trollok dübörögnek. Hagrid szökött durrfarkú szurcsókjai is előkerültek, páncéljukról lepattannak a kések. A Roxfort házimanói konyhakésekkel sietnek a segítségedre.',
    map:M('bridge', { theme:'bridge', goal:'hall', name:'A fedett híd', decor:['rock', 'rubble', 'pine'], decorRate:0.1, decorEdge:0.4, chasm:[[10, 0, 4, 15]],
      gimmick:{ kind:'chasm' },
      pts:[[-1,4],[6,4],[6,7],[17,7],[17,3],[21,3],[21,9],[24,9]],
      alt:[[[-1,11],[15,11],[15,7],[17,7],[17,3],[21,3],[21,9],[24,9]]] }),
    waves:['halalfalo 6, halalfalo 4 @1', 'troll 1 @1', 'vorossapkas 12, farkas 4 @1', 'durrfarku 2', 'troll 1, troll 1 @1', '~tundermano 12 @1',
      'inferus 4, durrfarku 2 @1', 'troll 2 @1, fejvadasz 6', '~halalfalo 4', 'farkas 8, troll 2, dementor 2 @1',
      'troll 3, troll 2 @1, halalfalo 10, durrfarku 2 @1, farkas 6 @1, dementor 3 @1, troll 1 x3, tundermano 10 @1'].map(W),
    unlocks:{ allies:['manok'], spells:[], base:false, expedition:false }, intro:['durrfarku'],
    creature:{ name:'Durrfarkú szurcsókok', icon:'skrewt' } });

  L({ id:'L1l3', chapter:'L1', idx:3, name:'A kastélyudvar', ref:4.6, startGold:245, hpMul:2.04, boss:null,
    story:'A trollok betörték az udvar északi kapuját. McGalagony professzor megidézi a kastély kőlovagjait, hogy elállják az utat. A sarkokban mumusok lesnek: hol a varázslat, hol a fegyver nem fog rajtuk.',
    map:M('courtyard', { theme:'courtyard', goal:'hall', name:'A kastélyudvar', decor:['pillar', 'rubble', 'statue', 'rubble'], decorRate:0.14, decorEdge:0.5,
      gimmick:{ kind:'armour', at:[[4,6],[12,11],[18,3]], hp:300, every:35 },
      pts:[[-1,6],[8,6],[8,11],[15,11],[15,3],[20,3],[20,8],[24,8]],
      alt:[[[11,-1],[11,3],[15,3],[20,3],[20,8],[24,8]]] }),
    waves:['halalfalo 6', 'mumus 3', 'troll 1, halalfalo 4 @1', 'mumus 4 @1, vorossapkas 8', 'durrfarku 2, farkas 4 @1', '~halalfalo 4',
      'troll 2, mumus 3 @1', 'tundermano 18 @1, inferus 4', 'durrfarku 2 @1, troll 1, halalfalo 6', 'mumus 6, farkas 6 @1',
      'troll 2 @1, inferus 4, vorossapkas 12',
      'troll 3, mumus 4 @1, durrfarku 2, halalfalo 10, fejvadasz 6 @1, dementor 2 @1, troll 1 x3, farkas 8 @1'].map(W),
    unlocks:{ allies:['mcgalagony'], spells:[], base:false, expedition:false }, intro:['mumus'],
    creature:{ name:'Mumusok', icon:'boggart' } });

  L({ id:'L1l4', chapter:'L1', idx:4, name:'Troll a pincében', ref:5, startGold:245, hpMul:1.7, boss:null,
    story:'Mint egy régi halloweenen: troll szabadult el a pincében, és a lépcsőkön tör felfelé. Ezúttal egy egész csapat jön, élükön egy hatalmas vezértrollal. Egy jól időzített Wingardium Leviosa csodákra képes.',
    map:M('hall', { theme:'hall', goal:'hall', name:'Troll a pincében', decor:['table', 'candle', 'banner'], decorRate:0.16, decorEdge:0.6,
      gimmick:{ kind:'lamps', style:'pumpkin', spots:[[6,7],[11,7],[16,9]], r:2, dmg:1.25, dementorSlow:0.5, label:'Halloweeni töklámpások', desc:'A lebegő töklámpások fényében az ellenfelek több sebzést kapnak.' },
      pts:[[-1,2],[4,2],[4,12],[9,12],[9,2],[14,2],[14,12],[19,12],[19,6],[24,6]] }),
    waves:['troll 1', 'halalfalo 8', 'troll 1, vorossapkas 8', 'mumus 4, farkas 4', 'troll 2', '~tundermano 12', 'durrfarku 3, halalfalo 6',
      'troll 1 x3', 'inferus 5, mumus 4', '~halalfalo 4', 'troll 3, farkas 6', 'troll 1 x3, troll 2, halalfalo 10, mumus 4, dementor 3, farkas 6'].map(W),
    unlocks:{ allies:[], spells:['d'], base:false, expedition:false }, intro:[],
    creature:{ name:'A vezértroll', icon:'troll' } });

  L({ id:'L1l5', chapter:'L1', idx:5, name:'A Fúriafűz', ref:5.3, startGold:255, hpMul:2.16, boss:null,
    story:'A trollok a Fúriafűz mellett próbálnak átvágni a parkon. A fa mindenkit lecsap, aki túl közel megy hozzá, ellenfelet és barátot egyaránt. A ködben lidércfények imbolyognak: csak a terület-sebzés vagy egy közeli torony leplezi le őket.',
    map:M('willow', { theme:'willow', name:'A Fúriafűz', decor:['oak', 'bush', 'rock', 'pine'], decorRate:0.1, decorEdge:0.45, leaves:true, willow:[11, 6],
      gimmick:{ kind:'willow' },
      pts:[[-1,4],[9,4],[9,10],[16,10],[16,5],[24,5]],
      alt:[[[13,15],[13,10],[16,10],[16,5],[24,5]]] }),
    waves:['halalfalo 6', 'hinkypunk 4', 'troll 1, halalfalo 4 @1', 'hinkypunk 4 @1, vorossapkas 8', 'farkas 6, durrfarku 1 @1', '~tundermano 12',
      'troll 2 @1, hinkypunk 4', 'mumus 4, inferus 4 @1', 'halalfalo 10, farkas 6 @1', '~halalfalo 4 @1', 'troll 2, hinkypunk 6 @1, durrfarku 2',
      'inferus 6, tundermano 18 @1', 'farkas 8 @1, hinkypunk 6, troll 1 x2',
      'troll 3, troll 1 @1, hinkypunk 6, halalfalo 10 @1, farkas 6, farkas 6 @1, dementor 3 @1, troll 1 x3, tundermano 10 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:['hinkypunk'],
    creature:{ name:'A Fúriafűz', icon:'willow' } });

  L({ id:'L1l6', chapter:'L1', idx:6, name:'Az ördöghurok', ref:5.6, startGold:265, hpMul:2.16, boss:null,
    story:'A Rengeteg szélén elburjánzott az ördöghurok, és az ösvény szűk kanyarokban tekereg az indák között. A trollok vakon csörtetnek előre a sötétben. Ne feledd: az ördöghurok a fényt és a meleget nem szereti.',
    map:M('deepforest', { theme:'deepforest', name:'Az ördöghurok', decor:['pine', 'pine', 'web', 'mushroom', 'log', 'oak'], decorRate:0.2, decorEdge:0.6, fireflies:true,
      gimmick:{ kind:'snare', tiles:[[8,7],[13,8],[17,7],[21,9]], hold:1.5, every:6 },
      pts:[[-1,7],[3,7],[3,2],[8,2],[8,12],[13,12],[13,4],[17,4],[17,10],[21,10],[21,7],[24,7]] }),
    waves:['halalfalo 8', 'farkas 6', 'troll 1, vorossapkas 8', 'hinkypunk 6', 'durrfarku 2, mumus 3', '~tundermano 12', 'troll 2, farkas 6',
      'inferus 6', 'halalfalo 12, hinkypunk 4', '~vorossapkas 4', 'troll 1 x3, durrfarku 2', 'farkas 10, tundermano 18',
      'troll 3, inferus 4, mumus 4', 'troll 1 x3, troll 2, halalfalo 12, farkas 8, hinkypunk 4, dementor 3, tundermano 12, troll 1 x3, farkas 8'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Ördöghurok', icon:'snare', wish:'map gimmick "snare": vine patches on the road that hold enemies for a moment (fire or light frees them)' } });

  L({ id:'L1l7', chapter:'L1', idx:7, name:'A harmadik emeleti folyosó', ref:5.8, startGold:280, hpMul:1.7, boss:null,
    story:'A tiltott folyosó ajtaja mögül mély morgás hallatszik. A trollok két irányból nyomulnak a folyosón, hogy kiszabadítsák, ami odabent vár. Tartsd őket távol az ajtótól!',
    map:M('hall', { theme:'hall', goal:'hall', name:'A harmadik emeleti folyosó', decor:['table', 'candle', 'banner'], decorRate:0.14, decorEdge:0.6,
      gimmick:{ kind:'peeves', seg:[[12,11],[16,11]], every:18, dmg:40, towerChance:0.15 },
      pts:[[-1,11],[5,11],[5,5],[11,5],[11,11],[17,11],[17,5],[24,5]],
      alt:[[[8,-1],[8,2],[20,2],[20,5],[24,5]]] }),
    waves:['halalfalo 6, halalfalo 4 @1', 'troll 1 @1', 'mumus 4, vorossapkas 8 @1', 'troll 2', 'hinkypunk 4 @1, farkas 6', '~halalfalo 4',
      'durrfarku 2 @1, inferus 4', 'troll 2 @1, tundermano 12', 'mumus 6, halalfalo 8 @1', 'troll 1 x3', 'farkas 8 @1, hinkypunk 6', '~tundermano 6',
      'troll 3, troll 2 @1, inferus 4',
      'troll 1 x3 @1, troll 2, durrfarku 2, halalfalo 12, mumus 4 @1, farkas 6 @1, dementor 2 @1, troll 1 x3, tundermano 10 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Hegyi trollok', icon:'troll' },
    // Legendás: Bolyhoska itself guards its corridor as the second boss
    legend:{ bosses:[{ k:'troll', hp:3, name:'Trollvezér' }, { k:'orias', hp:1.3, name:'Bolyhoska' }] } });

  L({ id:'L1l8', chapter:'L1', idx:8, name:'Bolyhoska', ref:6, startGold:300, hpMul:2.0, boss:'bolyhoska',
    story:'A halálfalók elvarázsolták Bolyhoskát, Hagrid háromfejű kutyáját, és most a kastélyudvaron át hajtják a Nagyterem felé. Három kapun özönlenek be a trollok. Bolyhoskát nem kell legyőzni, csak megállítani, mielőtt az ajtóhoz ér.',
    map:M('courtyard', { theme:'courtyard', goal:'hall', name:'Bolyhoska', decor:['pillar', 'rubble', 'statue', 'rubble'], decorRate:0.13, decorEdge:0.5,
      gimmick:{ kind:'harp', at:[9,7], r:3.5, every:20, dur:4, slow:0.5 },
      pts:[[-1,7],[6,7],[6,3],[12,3],[12,11],[18,11],[18,7],[24,7]],
      alt:[[[15,-1],[15,8],[18,8],[18,7],[24,7]], [[9,15],[9,11],[12,11],[18,11],[18,7],[24,7]]] }),
    waves:['halalfalo 6', 'troll 1 @2', 'halalfalo 4 @1, vorossapkas 8 @2', 'troll 2', 'mumus 4 @1, farkas 6 @2', '~tundermano 12',
      'troll 2 @2, hinkypunk 4 @1', 'durrfarku 3, inferus 4 @1', 'troll 1 x3', '~halalfalo 4 @2', 'farkas 8 @1, mumus 6 @2, troll 1',
      'troll 3, tundermano 18 @1', 'inferus 6 @2, hinkypunk 6, durrfarku 2 @1', 'troll 2 @1, troll 2 @2, halalfalo 12', '~halalfalo 6 @1',
      '>troll 2 @1, troll 2 @2, halalfalo 8, dementor 3 @1, farkas 6 @2, bolyhoska 1 ?orias:1.6 !, farkas 8 @1, tundermano 10 @2, troll 1 x3 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Bolyhoska', icon:'dog3', wish:'own enemy type "bolyhoska" (three-headed dog boss; music from a helper lulls it to sleep for a few seconds); stand-in now: orias x1.6 named Bolyhoska' },
    legend:{ bosses:[{ k:'troll', hp:3, name:'Trollvezér' }, { k:'troll', hp:3, name:'Trollvezér' }], withBoss:[{ k:'troll', hp:4, name:'Trollvezér' }] } });


  /* ----- Chapter 2: A Tiltott Rengeteg ----- */
  L({ id:'c2l1', chapter:2, idx:1, name:'Hagrid kunyhója', ref:5, startGold:220, hpMul:2.0, boss:null,
    story:'A Rengeteg széléről óriáspókok özönlenek Hagrid kunyhója felé, egész rajokban. Csikócsőr, a hippogriff, kitépte magát a kötélből, és melletted harcol. A fák közül néha egy gazdátlan, repülő Ford Anglia fényszórója villan.',
    map:M('hut', { theme:'hut', name:'Hagrid kunyhója', decor:['pumpkin', 'pumpkin', 'woodpile', 'fence', 'pine', 'bush'], decorRate:0.14, decorEdge:0.5, fireflies:true, hut:[9, 6],
      pts:[[-1,6],[6,6],[6,11],[13,11],[13,4],[19,4],[19,9],[24,9]],
      gimmick:{ kind:'ford', seg:[[6,11],[13,11]], every:25, warn:3, push:3, dmg:0.2 } }),
    waves:['akromantula 18', 'halalfalo 8', 'akromantula 24, farkas 4', 'halalfalo 6, akromantula 18', '~akromantula 10',
      'farkas 8, akromantula 24', 'dementor 2, halalfalo 8, akromantula 18', 'inferus 4, akromantula 30',
      'farkas 10, halalfalo 10, akromantula 25',
      'akromantula 35, halalfalo 10, farkas 8, dementor 2, akromantula 15 x2, troll 1 x1.5'].map(W),
    unlocks:{ allies:['csikocsor'], spells:[], base:false, expedition:false }, intro:['akromantula'] });

  L({ id:'c2l2', chapter:2, idx:2, name:'A Rengeteg széle', ref:5.4, startGold:225, hpMul:2.05, boss:null,
    story:'Hideg köd kúszik ki a fák közül, és vele jönnek a dementorok. Az erdei ösvény mellett egy rövid csapás is fut északról: azon a vérfarkasok érnek ide elsőként. Luna Lovegood ezüst nyúl patrónusa lassítja, ami a ködből előbukkan.',
    map:M('deepforest', { theme:'deepforest', name:'A Rengeteg széle', decor:['pine', 'pine', 'mushroom', 'log', 'oak'], decorRate:0.18, decorEdge:0.6,
      pts:[[-1,10],[5,10],[5,4],[11,4],[11,9],[16,9],[16,5],[20,5],[20,8],[24,8]],
      alt:[[[14,-1],[14,2],[18,2],[18,5],[20,5],[20,8],[24,8]]],
      gimmick:{ kind:'fog', pts:[[8,7],[14,7],[14,11],[8,11]], r:2.5, speed:0.25, range:0.6 } }),
    waves:['halalfalo 7', 'dementor 2, akromantula 9', 'farkas 4 @1, halalfalo 6', 'dementor 3, halalfalo 4', 'akromantula 18, farkas 5 @1',
      '~dementor 2 @1', 'dementor 4, halalfalo 6, farkas 5 @1', 'inferus 3, akromantula 16 @1, dementor 2', 'halalfalo 12, dementor 4 @1, farkas 8 @1',
      'dementor 5, akromantula 25, farkas 8 @1, halalfalo 8',
      'dementor 6, halalfalo 12, farkas 10 @1, akromantula 25 @1, dementor 2 x2.5 @1, halalfalo 4 x2.5'].map(W),
    unlocks:{ allies:['luna'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c2l3', chapter:2, idx:3, name:'A pókok ösvénye', ref:5.8, startGold:230, hpMul:2.1, boss:null,
    story:'Az ösvény kígyózva vezet a fák között, és a bokrokat vastag pókháló borítja. Inferusok csoszognak a pókok nyomában. Az Incendio lángja mindkettő ellen jó, és a hálókat is felégeti.',
    map:M('deepforest', { theme:'deepforest', name:'A pókok ösvénye', decor:['pine', 'web', 'web', 'mushroom', 'log'], decorRate:0.2, decorEdge:0.6, fireflies:true,
      pts:[[-1,5],[4,5],[4,11],[8,11],[8,3],[12,3],[12,11],[16,11],[16,3],[20,3],[20,8],[24,8]],
      gimmick:{ kind:'webs', spots:[[6,8],[10,6],[14,8],[18,5]], burn:2 } }),
    waves:['akromantula 20', 'inferus 3, halalfalo 4', 'akromantula 25, farkas 4', 'inferus 4, akromantula 15', 'halalfalo 10, dementor 2',
      '~akromantula 12', 'inferus 6, vorossapkas 12', 'akromantula 35, farkas 6', 'inferus 6, halalfalo 10, dementor 2', '~inferus 3',
      'akromantula 40, inferus 6, farkas 8, troll 1',
      'inferus 9, akromantula 40, halalfalo 12, dementor 3, inferus 2 x3, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:['r'], base:false, expedition:false }, intro:[] });

  L({ id:'c2l4', chapter:2, idx:4, name:'A Fúriafűz', ref:6.2, startGold:235, hpMul:2.15, boss:null,
    story:'Dolohov válogatott halálfalói a Fúriafűz mellett vágnak át a parkon, egy csapat a déli lejtőn is. Pajzsbűbájaik a gyengébb átkokat lepattintják. Kingsley Shacklebolt auror-átkai viszont átütik a védelmüket.',
    map:M('willow', { theme:'willow', name:'A Fúriafűz', decor:['oak', 'bush', 'rock', 'pine'], decorRate:0.1, decorEdge:0.45, leaves:true, willow:[9, 9],
      pts:[[-1,8],[6,8],[6,3],[14,3],[14,9],[19,9],[19,5],[24,5]],
      alt:[[[11,15],[11,12],[17,12],[17,9],[19,9],[19,5],[24,5]]],
      gimmick:{ kind:'willow' } }),
    waves:['halalfalo 8', 'halalfalo 6 @1, akromantula 12', 'halalfalo 3 x2.5 @1', 'farkas 6, halalfalo 6 @1', 'dementor 3, halalfalo 4 x2 @1',
      '~akromantula 15', 'halalfalo 12, fejvadasz 6 @1', 'halalfalo 5 x2.5, akromantula 20 @1', 'inferus 4, farkas 8 @1, dementor 2', '~halalfalo 4 @1',
      'halalfalo 10 @1, halalfalo 6 x2, akromantula 25', 'halalfalo 6 x2.5 @1, farkas 10, dementor 4, fejvadasz 6',
      'halalfalo 14, halalfalo 8 x2.5 @1, farkas 10 @1, dementor 4, akromantula 30, troll 1 x2'].map(W),
    unlocks:{ allies:['kingsley'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c2l5', chapter:2, idx:5, name:'Grop tisztása', ref:6.6, startGold:240, hpMul:2.2, boss:null,
    story:'A halálfalók trollokat és szurcsókokat hajtanak a tisztáson át, ahol Hagrid óriás öccse, Grop él. Grop most a mi oldalunkon áll, és a lejtőn sziklák gördülnek az útra. A páncélos ellenfelek ellen nehéz ütés kell.',
    map:M('deepforest', { theme:'deepforest', name:'Grop tisztása', decor:['oak', 'pine', 'rock', 'log'], decorRate:0.16, decorEdge:0.55,
      pts:[[-1,7],[3,7],[3,11],[9,11],[9,4],[15,4],[15,11],[21,11],[21,6],[24,6]],
      gimmick:{ kind:'boulder', seg:[[15,4],[15,11]], every:28, warn:3, dmg:120 } }),
    waves:['halalfalo 8', 'troll 1, akromantula 12', 'durrfarku 2, halalfalo 6', 'farkas 8, troll 1', 'durrfarku 3, akromantula 20', '~halalfalo 5',
      'troll 2, halalfalo 8', 'durrfarku 3, farkas 8, dementor 2', 'troll 2, akromantula 25, inferus 3', '~durrfarku 1', 'troll 3, durrfarku 2, halalfalo 8',
      'orias 1, akromantula 20', 'troll 2 x2, durrfarku 4, farkas 10, dementor 3',
      'troll 3, durrfarku 4, halalfalo 14, farkas 10, dementor 3, orias 1 x1.3, troll 1 x2'].map(W),
    unlocks:{ allies:['grop'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c2l6', chapter:2, idx:6, name:'A lidércláp', ref:7, startGold:245, hpMul:2.25, boss:null,
    story:'A Rengeteg mocsaras szélén lidércfények imbolyognak, és lápi köd úszik a víz fölött. Két irányból érkeznek, és a ködben a tornyok sem látnak messzire. A Petrificus Totalus egyszerre dermeszti meg az egész csapatot.',
    map:M('hut', { theme:'hut', name:'A lidércláp', decor:['bush', 'pine', 'rock', 'log'], decorRate:0.12, decorEdge:0.5, fireflies:true,
      water:[[19, 2, 4, 6], [1, 7, 4, 3]],
      pts:[[-1,4],[7,4],[7,10],[12,10],[12,5],[17,5],[17,11],[24,11]],
      alt:[[[14,15],[14,8],[17,8],[17,11],[24,11]]],
      gimmick:{ kind:'fog', pts:[[9,7],[15,7],[15,12],[9,12]], r:2.5, speed:0.3, range:0.6 } }),
    waves:['halalfalo 8', 'hinkypunk 4', 'akromantula 15, hinkypunk 3 @1', 'farkas 6 @1, halalfalo 6', 'hinkypunk 6, dementor 2 @1', '~akromantula 15 @1',
      'hinkypunk 6 @1, halalfalo 10', 'inferus 4, hinkypunk 4, farkas 6 @1', 'akromantula 30 @1, dementor 3', '~hinkypunk 3',
      'hinkypunk 8, halalfalo 10 @1, durrfarku 2', 'farkas 10 @1, hinkypunk 6 @1, inferus 5', 'troll 2, hinkypunk 8, akromantula 30 @1',
      'hinkypunk 10, hinkypunk 6 @1, halalfalo 14, farkas 10 @1, dementor 4, hinkypunk 3 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:['a'], base:false, expedition:false }, intro:[] });

  L({ id:'c2l7', chapter:2, idx:7, name:'A thesztrálok tisztása', ref:7.4, startGold:255, hpMul:2.3, boss:null,
    story:'Három csapáson rohannak a vérfarkasfalkák a tisztás felé, ahol a thesztrálok legelnek. A kentaurok nem állnak senki oldalára, de a fák közül nyílzáport lőnek arra, aki a földjükre lép. Aberforth Dumbledore kecske patrónusa visszalöki a túl közel érőket.',
    map:M('deepforest', { theme:'deepforest', name:'A thesztrálok tisztása', decor:['pine', 'oak', 'mushroom', 'log'], decorRate:0.16, decorEdge:0.55,
      pts:[[-1,5],[5,5],[5,10],[11,10],[11,6],[17,6],[17,10],[24,10]],
      alt:[[[8,-1],[8,2],[14,2],[14,6],[17,6],[17,10],[24,10]], [[13,15],[13,12],[20,12],[20,10],[24,10]]],
      gimmick:{ kind:'centaur', seg:[[11,6],[17,6]], every:20, warn:2, dmg:60 } }),
    waves:['halalfalo 8', 'farkas 5 @2', 'akromantula 20 @1, halalfalo 4', 'farkas 6 @1, farkas 4 @2', 'dementor 3, halalfalo 6 @1', '~halalfalo 4 @2',
      'farkas 10 @2, akromantula 20', 'inferus 4 @1, halalfalo 8', 'farkas 8 @1, farkas 6 @2, dementor 2', 'troll 2, akromantula 25 @1', '~farkas 4 @2',
      'halalfalo 12, farkas 10 @2, hinkypunk 4 @1', 'durrfarku 3, farkas 10 @1, dementor 3 @2', 'farkas 4 x2.5 @2, halalfalo 12 @1, akromantula 30',
      'troll 3, farkas 12 @2, inferus 5 @1, dementor 3',
      'halalfalo 14, farkas 12 @1, farkas 12 @2, dementor 4 @1, akromantula 30, farkas 4 x3 @2, troll 1 x2'].map(W),
    unlocks:{ allies:['aberforth'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c2l8', chapter:2, idx:8, name:'Antonin Dolohov', ref:8, startGold:270, hpMul:2.4, boss:'dolohov',
    story:'Antonin Dolohov maga vezeti a rohamot Hagrid kunyhója mellett, lila lángú átka megbénítja a tornyokat. Az ösvény mellett északról is jönnek a halálfalók. A thesztrálok a mi oldalunkon vannak: időnként lecsapnak, és elragadják a legerősebb támadót.',
    map:M('hut', { theme:'hut', name:'Antonin Dolohov', decor:['pumpkin', 'woodpile', 'fence', 'pine', 'bush'], decorRate:0.13, decorEdge:0.5, fireflies:true, hut:[6, 7],
      pts:[[-1,9],[4,9],[4,4],[10,4],[10,11],[16,11],[16,6],[24,6]],
      alt:[[[13,-1],[13,3],[19,3],[19,6],[24,6]]],
      gimmick:{ kind:'thestrals', seg:[[16,6],[23,6]], every:24, lift:1 } }),
    waves:['halalfalo 8', 'halalfalo 6 @1, akromantula 12', 'farkas 8, dementor 2 @1', 'halalfalo 3 x2 @1, inferus 3', 'akromantula 25, farkas 5 @1',
      '~halalfalo 4', 'troll 2, halalfalo 6 @1', 'dementor 4, hinkypunk 3 @1', 'halalfalo 12, farkas 8 @1, durrfarku 2', '~akromantula 15 @1',
      'halalfalo 6 x2.5, akromantula 25 @1, dementor 3', 'troll 2 @1, farkas 10, inferus 5', 'halalfalo 14 @1, hinkypunk 6, durrfarku 3',
      'orias 1, farkas 10 @1, dementor 4', '~halalfalo 6 @1', 'troll 3, halalfalo 14, farkas 10 @1, akromantula 30 @1, dementor 4',
      '>halalfalo 10 @1, farkas 10, dementor 4 @1, halalfalo 6 x2.5, dolohov 1 x3 !, farkas 12 @1, akromantula 30, troll 1 x3 @1'].map(W),
    unlocks:{ allies:[], spells:['g'], base:false, expedition:true, chapter:3 }, intro:['dolohov'] });

  /* ----- Legendary chapter L2: Aragog birodalma ----- */
  L({ id:'L2l1', chapter:'L2', idx:1, name:'Pókhálós ösvény', ref:7, startGold:250, hpMul:2.2, boss:null,
    story:'A Rengeteg mélyén minden fát háló sző be. Az akromantulák nem egyesével jönnek, hanem százával, mint egy fekete áradat. A hálóval borított helyeken csak tűz után lehet tornyot építeni.',
    map:M('deepforest', { theme:'deepforest', name:'Pókhálós ösvény', decor:['pine', 'web', 'web', 'mushroom', 'log'], decorRate:0.22, decorEdge:0.6, fireflies:true,
      pts:[[-1,9],[3,9],[3,4],[9,4],[9,11],[14,11],[14,6],[19,6],[19,10],[24,10]],
      gimmick:{ kind:'webs', spots:[[6,6],[11,8],[16,8],[21,8]], burn:2 } }),
    waves:['akromantula 25', 'akromantula 30, halalfalo 4', 'farkas 6, akromantula 25', 'akromantula 40', 'dementor 2, akromantula 30', '~akromantula 15',
      'akromantula 50, farkas 6', 'inferus 4, akromantula 35', 'akromantula 60', '~halalfalo 6',
      'akromantula 50, farkas 10, dementor 3, akromantula 10 x3',
      'akromantula 80, halalfalo 12, farkas 10, akromantula 15 x3, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Akromantulák', icon:'spider' } });

  L({ id:'L2l2', chapter:'L2', idx:2, name:'A kentaurok tisztása', ref:7.3, startGold:255, hpMul:2.25, boss:null,
    story:'A pókok a kentaurok földjén át vágnak a kastély felé, három csapáson. Firenze rábeszélte a ménest, hogy ezúttal segítsenek: íjászaik messzire lőnek, és a fák közül nyílzápor hull az útra.',
    map:M('deepforest', { theme:'deepforest', name:'A kentaurok tisztása', decor:['oak', 'pine', 'rock', 'log'], decorRate:0.15, decorEdge:0.55,
      pts:[[-1,6],[5,6],[5,11],[12,11],[12,7],[18,7],[18,4],[24,4]],
      alt:[[[9,-1],[9,3],[15,3],[15,7],[18,7],[18,4],[24,4]], [[14,15],[14,9],[21,9],[21,4],[24,4]]],
      gimmick:{ kind:'centaur', seg:[[5,11],[12,11]], every:20, warn:2, dmg:60 } }),
    waves:['akromantula 20', 'akromantula 15 @1, halalfalo 4', 'farkas 6 @2, akromantula 15', 'akromantula 25 @1, dementor 2', 'halalfalo 8, akromantula 20 @2',
      '~akromantula 12 @1', 'farkas 8 @2, akromantula 30, inferus 3 @1', 'akromantula 30 @1, halalfalo 10', 'dementor 3 @2, akromantula 35, farkas 6 @1',
      '~akromantula 12 @2', 'troll 2, akromantula 30 @1, farkas 8 @2', 'akromantula 40, akromantula 30 @1, dementor 3 @2, halalfalo 10',
      'akromantula 50, akromantula 35 @1, farkas 10 @2, dementor 4, akromantula 12 x3 @2, troll 1 x2 @1'].map(W),
    unlocks:{ allies:['kentaur'], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Kentaurok', icon:'centaur' } });

  L({ id:'L2l3', chapter:'L2', idx:3, name:'Mosag fészke', ref:7.6, startGold:260, hpMul:2.3, boss:null,
    story:'Aragog párja, Mosag őrzi a fészket, és a fák között tojászsákok lógnak. Ha nem lövöd szét őket, újabb és újabb pókok kelnek ki belőlük. A Szükség Szobájából Dumbledore Serege is érkezik segíteni.',
    map:M('deepforest', { theme:'deepforest', name:'Mosag fészke', decor:['pine', 'web', 'web', 'mushroom'], decorRate:0.2, decorEdge:0.6, fireflies:true,
      pts:[[-1,11],[6,11],[6,5],[12,5],[12,10],[18,10],[18,5],[24,5]],
      alt:[[[15,-1],[15,7],[18,7],[18,5],[24,5]]],
      gimmick:{ kind:'nest', spots:[[9,8],[21,8]], hp:200, every:18, n:4 } }),
    waves:['akromantula 20', 'halalfalo 8 @1', 'akromantula 25, farkas 5 @1', '>akromantula 10, mosag 1 x0.6 ?akromantula:25, akromantula 15', 'dementor 3 @1, akromantula 20',
      '~akromantula 15 @1', 'inferus 4, akromantula 30 @1', '>akromantula 15 @1, akromantula 2 x12, akromantula 20 @1', 'halalfalo 12, farkas 8 @1', '~akromantula 15',
      'akromantula 40 @1, dementor 3, troll 1', 'farkas 10, hinkypunk 4 @1, akromantula 30', 'troll 2 @1, akromantula 40, inferus 5',
      '>akromantula 30, akromantula 30 @1, halalfalo 12, mosag 1 ?akromantula:25, farkas 10 @1, akromantula 15 x3, troll 1 x2 @1'].map(W),
    unlocks:{ allies:[], spells:['h'], base:false, expedition:false }, intro:[],
    creature:{ name:'Mosag', icon:'spider', wish:'own elite type "mosag" (big brood mother that lays akromantula eggs on the road); stand-in now: akromantula x15-x25 named Mosag' } });

  L({ id:'L2l4', chapter:'L2', idx:4, name:'Hagrid tökföldje', ref:7.9, startGold:265, hpMul:2.35, boss:null,
    story:'A pókok és a vérfarkasok együtt törnek ki a fák közül Hagrid tökföldje felé, egy falka a déli csapáson. A Weasleyék elvadult Ford Angliája még mindig az erdőben él, és most is a pókok közé hajt.',
    map:M('hut', { theme:'hut', name:'Hagrid tökföldje', decor:['pumpkin', 'pumpkin', 'woodpile', 'fence', 'bush'], decorRate:0.14, decorEdge:0.5, fireflies:true, hut:[9, 6],
      pts:[[-1,5],[6,5],[6,11],[14,11],[14,5],[19,5],[19,9],[24,9]],
      alt:[[[11,15],[11,11],[14,11],[14,5],[19,5],[19,9],[24,9]]],
      gimmick:{ kind:'ford', seg:[[14,11],[14,5]], every:22, warn:3, push:3, dmg:0.2 } }),
    waves:['akromantula 25', 'farkas 6 @1', 'halalfalo 8, akromantula 15 @1', 'farkas 8 @1, akromantula 20', 'dementor 3, akromantula 20 @1', '~halalfalo 5',
      'farkas 10 @1, akromantula 30', 'inferus 4, halalfalo 8 @1', 'akromantula 40, farkas 8 @1', '~farkas 4 @1', 'troll 2, akromantula 30 @1, dementor 3',
      'farkas 12 @1, halalfalo 12', 'durrfarku 3, akromantula 40 @1', 'farkas 4 x2.5 @1, akromantula 40, inferus 5',
      'akromantula 50, farkas 12 @1, halalfalo 14, dementor 4, farkas 4 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'A repülő Ford Anglia', icon:'speed', wish:'gimmick "ford": the wild Ford Anglia sweeps a road stretch' } });

  L({ id:'L2l5', chapter:'L2', idx:5, name:'Az ingovány', ref:8.2, startGold:270, hpMul:2.4, boss:null,
    story:'Az ösvény ingoványon át vezet, ahol minden lépés lassú, és a lidércfények a mocsárgázban rejtőznek. A pókok a lápon is átkelnek, északról egy rövidebb úton is.',
    map:M('deepforest', { theme:'deepforest', name:'Az ingovány', decor:['mushroom', 'log', 'pine', 'rock'], decorRate:0.14, decorEdge:0.55, fireflies:true,
      water:[[7, 6, 3, 4], [19, 9, 4, 3]],
      pts:[[-1,8],[5,8],[5,3],[11,3],[11,12],[17,12],[17,6],[24,6]],
      alt:[[[14,-1],[14,9],[17,9],[17,6],[24,6]]],
      gimmick:{ kind:'mire', segs:[[[11,5],[11,11]], [[17,12],[17,10]]], slow:0.6 } }),
    waves:['akromantula 25', 'hinkypunk 4', 'akromantula 20 @1, hinkypunk 3', 'halalfalo 8, hinkypunk 4 @1', 'akromantula 30, dementor 2 @1', '~hinkypunk 3',
      'hinkypunk 6 @1, farkas 8', 'akromantula 35 @1, inferus 4', 'hinkypunk 8, halalfalo 10', '~akromantula 15 @1', 'troll 2, hinkypunk 6 @1, akromantula 25',
      'dementor 4, farkas 10 @1', 'hinkypunk 10, akromantula 40', 'durrfarku 3 @1, hinkypunk 6, inferus 5', 'akromantula 45, hinkypunk 8 @1, farkas 10',
      'hinkypunk 12, akromantula 50 @1, halalfalo 14, dementor 4, hinkypunk 4 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Lidércfények', icon:'hinkypunk' } });

  L({ id:'L2l6', chapter:'L2', idx:6, name:'A Fúriafűz árnyéka', ref:8.5, startGold:280, hpMul:2.45, boss:null,
    story:'A halálfalók óriásokat hoztak a hegyekből, és a pókok az óriások árnyékában osonnak a park felé. A Fúriafűz senkit nem kímél, aki a gyökereihez ér, az óriásokat sem.',
    map:M('willow', { theme:'willow', name:'A Fúriafűz árnyéka', decor:['oak', 'bush', 'rock', 'pine'], decorRate:0.1, decorEdge:0.45, leaves:true, willow:[9, 6],
      pts:[[-1,10],[7,10],[7,4],[13,4],[13,9],[20,9],[20,5],[24,5]],
      alt:[[[16,15],[16,9],[20,9],[20,5],[24,5]]],
      gimmick:{ kind:'willow' } }),
    waves:['akromantula 25', 'halalfalo 8 @1', 'troll 1, akromantula 20', 'farkas 8 @1, akromantula 20', 'orias 1', '~akromantula 15 @1', 'troll 2, halalfalo 8 @1',
      'akromantula 35, dementor 3 @1', 'orias 1, farkas 8 @1', '~halalfalo 6', 'durrfarku 3, akromantula 35 @1', 'troll 2 @1, inferus 5',
      'orias 1, akromantula 40, farkas 8 @1', 'hinkypunk 6 @1, halalfalo 12', '~akromantula 15', 'orias 1 @1, troll 2, dementor 4',
      'orias 1, orias 1 @1, akromantula 50, farkas 12 @1, halalfalo 12, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Óriások', icon:'giant' } });

  L({ id:'L2l7', chapter:'L2', idx:7, name:'Sötét hálók', ref:8.8, startGold:290, hpMul:2.5, boss:null,
    story:'Itt a lombkorona olyan sűrű, hogy nappal is éjszaka van. A pókok nem csak az ösvényen jönnek: a fák tetejéről ereszkednek le, bárhol az út mentén. Nincs megállás, hullám hullámot követ.',
    map:M('deepforest', { theme:'deepforest', name:'Sötét hálók', decor:['pine', 'web', 'web', 'log'], decorRate:0.22, decorEdge:0.6,
      pts:[[-1,4],[5,4],[5,10],[10,10],[10,5],[15,5],[15,11],[21,11],[21,7],[24,7]],
      alt:[[[17,-1],[17,8],[21,8],[21,7],[24,7]]],
      gimmick:{ kind:'canopy', drops:[[10,7],[15,8],[19,11]], every:16, n:4, k:'akromantula', from:4 } }),
    waves:['akromantula 25', 'halalfalo 6 @1, akromantula 10', 'farkas 8', 'akromantula 25 @1, dementor 2', 'inferus 4, akromantula 15', 'farkas 8 @1, halalfalo 6',
      'akromantula 35', 'hinkypunk 6 @1, dementor 2', 'troll 2, akromantula 20 @1', 'farkas 10, halalfalo 8 @1', 'akromantula 40 @1, inferus 4',
      'durrfarku 3, dementor 3 @1', 'halalfalo 14, akromantula 30 @1', 'farkas 12 @1, hinkypunk 6', 'troll 3, akromantula 40',
      'akromantula 45 @1, dementor 4, farkas 10', 'halalfalo 6 x2.5 @1, inferus 6, akromantula 40',
      'akromantula 60, akromantula 40 @1, farkas 12 @1, halalfalo 14, dementor 4, akromantula 15 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Akromantulák', icon:'spider' } });

  L({ id:'L2l8', chapter:'L2', idx:8, name:'Aragog', ref:9.2, startGold:300, hpMul:2.6, boss:'aragog',
    story:'Aragog, a vén akromantula, előjön az odújából, és egész népét a kastély ellen küldi. Két csapáson özönlenek a pókok, és a harci zaj közepén megnyílik az odú harmadik kijárata is. Aragogot nem kell legyőzni, csak megállítani.',
    map:M('deepforest', { theme:'deepforest', name:'Aragog', decor:['pine', 'web', 'web', 'mushroom', 'log'], decorRate:0.22, decorEdge:0.6, fireflies:true,
      pts:[[-1,7],[4,7],[4,11],[10,11],[10,4],[16,4],[16,9],[24,9]],
      alt:[[[13,-1],[13,4],[16,4],[16,9],[24,9]], [[19,15],[19,9],[24,9]]],
      gimmick:{ kind:'hollow', path:2, openWave:9 } }),
    waves:['akromantula 25', 'akromantula 15 @1, halalfalo 4', 'farkas 6 @1', 'akromantula 30, dementor 2 @1', 'akromantula 25', '~akromantula 15',
      'akromantula 35 @1, farkas 8', 'inferus 4 @1, akromantula 25', '>akromantula 15 @2, mosag 1 ?akromantula:25, akromantula 20 @1', '~halalfalo 6 @1',
      'troll 2, akromantula 35 @2', 'hinkypunk 6 @1, farkas 10', 'akromantula 45, dementor 4 @2', 'orias 1, akromantula 30 @1', '~akromantula 15 @2',
      'farkas 12 @1, akromantula 40, durrfarku 3', 'troll 3 @1, akromantula 40 @2, inferus 5', 'akromantula 50, akromantula 40 @1, dementor 4 @2, halalfalo 12',
      '~akromantula 20 @1',
      '>akromantula 40, akromantula 30 @1, farkas 10 @2, mosag 1 ?akromantula:25, aragog 1 ?orias:1.8 !, akromantula 40 @2, akromantula 15 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Aragog', icon:'spider', wish:'own boss type "aragog" (huge old akromantula: summons broods, its webs slow towers); stand-in now: orias x1.8 named Aragog' } });


  /* ----- Chapter 3: A Fekete-tó és a park ----- */
  L({ id:'c3l1', chapter:3, idx:1, name:'A csónakház', ref:8.4, startGold:270, hpMul:2.5, boss:null,
    story:'A halálfalók a tó felől közelítenek, és bundás vízidémonokat uszítanak a partra: a víz mellett villámgyorsak. A csónakház mögül a házimanók sietnek segíteni. A tó mélyén pedig felébredt valami: az óriáspolip csápja a mi oldalunkon nyúl ki a vízből.',
    map:M('boathouse', { theme:'boathouse', name:'A csónakház', decor:['boat', 'reed', 'reed', 'oak', 'rock'], decorRate:0.1, decorEdge:0.4,
      water:[[0, 8, 9, 7], [12, 0, 12, 2], [19, 5, 5, 4]],
      pts:[[-1,7],[10,7],[10,3],[17,3],[17,10],[13,10],[13,12],[24,12]],
      alt:[[[7,-1],[7,7],[10,7],[10,3],[17,3],[17,10],[13,10],[13,12],[24,12]]],
      gimmick:{ kind:'tentacle', at:[4,10], reach:3.5, every:20, hold:3, target:'enemy' } }),
    waves:['halalfalo 12', 'grindylow 8, halalfalo 4', 'dementor 4, grindylow 6 @1', 'halalfalo 10 @1, farkas 8', 'grindylow 11, tundermano 15',
      '~grindylow 6 @1', 'dementor 5, halalfalo 12', 'grindylow 13 @1, inferus 4', 'farkas 12, grindylow 10, dementor 3 @1', '~halalfalo 6',
      'grindylow 16, halalfalo 14 @1, dementor 5, troll 1 x2',
      'grindylow 19, grindylow 10 @1, halalfalo 16, dementor 6 @1, farkas 10, halalfalo 6 x2.5 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:['manok'], spells:[], base:false, expedition:false }, intro:['grindylow'] });

  L({ id:'c3l2', chapter:3, idx:2, name:'A kviddicspálya', ref:8.8, startGold:275, hpMul:2.55, boss:null,
    story:'A kviddicspálya fölött tündérmanó-rajok és dementorok köröznek, a földön vérfarkasok rohannak a karikák között. Valaki kiengedte a gurkókat is: vakon cikáznak a pálya fölött. McGalagony professzor kőlovagjai elállják az utat.',
    map:M('quidditch', { theme:'park', name:'A kviddicspálya', decor:['bush', 'rock', 'oak'], decorRate:0.05, decorEdge:0.15, stands:true, hoops:[[13, 5], [13, 7], [13, 9]],
      pts:[[-1,10],[5,10],[5,3],[10,3],[10,11],[16,11],[16,4],[20,4],[20,8],[24,8]],
      gimmick:{ kind:'bludger', area:[2, 2, 20, 11], n:2, speed:5, dmg:30, towerStun:1 } }),
    waves:['tundermano 20', 'halalfalo 12', 'dementor 4, tundermano 15', 'farkas 12', 'halalfalo 10, tundermano 20', '~dementor 3', 'farkas 12, halalfalo 8',
      'tundermano 30, dementor 4', 'inferus 5, halalfalo 10', '~tundermano 15', 'dementor 6, farkas 12, tundermano 20', 'halalfalo 16, durrfarku 3, dementor 4',
      'tundermano 40, dementor 8, halalfalo 16, farkas 12, dementor 3 x3, troll 1 x2'].map(W),
    unlocks:{ allies:['mcgalagony'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c3l3', chapter:3, idx:3, name:'A fedett híd', ref:9.2, startGold:280, hpMul:2.6, boss:null,
    story:'A kastélyba vezető fedett hidak a szakadék fölött az utolsó átjárók a park felől. Két hídon rohamoznak egyszerre, élükön Dolohov legjobb párbajozóival. Egy jól irányzott Wingardium Leviosa visszadobja a legelsőt.',
    map:M('bridge', { theme:'bridge', goal:'hall', name:'A fedett híd', decor:['rock', 'rubble', 'pine'], decorRate:0.1, decorEdge:0.4, chasm:[[10, 0, 4, 15]],
      pts:[[-1,9],[5,9],[5,5],[17,5],[17,11],[24,11]],
      alt:[[[-1,12],[15,12],[15,8],[17,8],[17,11],[24,11]]],
      gimmick:{ kind:'chasm' } }),
    waves:['halalfalo 10, halalfalo 6 @1', 'troll 1 @1, halalfalo 6', 'fejvadasz 8, farkas 6 @1', 'halalfalo 5 x2.5 @1', 'mumus 5, halalfalo 8 @1', '~halalfalo 6',
      'troll 2, dementor 4 @1', 'durrfarku 3 @1, halalfalo 12', 'halalfalo 6 x2.5, farkas 10 @1', '~fejvadasz 6 @1', 'troll 2 @1, mumus 6, dementor 4',
      'halalfalo 16 @1, farkas 12, inferus 4', 'halalfalo 8 x2.5, troll 2 @1, tundermano 20',
      'halalfalo 18, halalfalo 8 x2.5 @1, farkas 12 @1, dementor 6, troll 2 x2, mumus 6 @1'].map(W),
    unlocks:{ allies:[], spells:['d'], base:false, expedition:false }, intro:[] });

  L({ id:'c3l4', chapter:3, idx:4, name:'A tó partja', ref:9.6, startGold:285, hpMul:2.65, boss:null,
    story:'A part mentén ködpamacsok úsznak, és a vízidémonok a sekély vízben loholnak a halálfalók előtt. Az út kettéválik: a rövidebb ág a part mellett fut. Molly Weasley megérkezett, és senkit nem enged a gyerekei közelébe.',
    map:M('lake', { theme:'park', name:'A tó partja', decor:['oak', 'bush', 'rock', 'reed'], decorRate:0.1, decorEdge:0.3,
      water:[[0, 8, 7, 7], [19, 8, 5, 7]],
      pts:[[-1,6],[7,6],[7,11],[13,11],[13,3],[18,3],[18,7],[24,7]],
      alt:[[[-1,6],[10,6],[10,11],[13,11],[13,3],[18,3],[18,7],[24,7]]],
      gimmick:{ kind:'fog', pts:[[9,3],[16,3],[16,9],[9,9]], r:2.5, speed:0.3, range:0.6 } }),
    waves:['grindylow 10', 'halalfalo 10 @1', 'dementor 4, grindylow 8', 'farkas 10 @1, halalfalo 6', 'grindylow 13 @1, tundermano 15', '~grindylow 6',
      'halalfalo 12, dementor 5 @1', 'inferus 5, grindylow 11 @1', 'farkas 12 @1, halalfalo 10', '~dementor 3', 'grindylow 16, halalfalo 12 @1, troll 1',
      'dementor 6, farkas 12 @1, grindylow 10', 'durrfarku 3, grindylow 16 @1, inferus 5', 'halalfalo 6 x2.5 @1, grindylow 19, dementor 5',
      'grindylow 24, grindylow 13 @1, halalfalo 16, dementor 6 @1, farkas 12 @1, grindylow 5 x3, troll 1 x2'].map(W),
    unlocks:{ allies:['molly'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c3l5', chapter:3, idx:5, name:'A lelátók alatt', ref:10, startGold:290, hpMul:2.7, boss:null,
    story:'A lelátók alatt két út visz a kastély felé, a déli kapun át egy rövid is. A tündérmanók a zászlók között cikáznak. A pálya fölött néha felvillan egy aranycikesz: aki elkapja, galleont kap a Szükség Szobájától.',
    map:M('quidditch', { theme:'park', name:'A lelátók alatt', decor:['bush', 'rock', 'oak'], decorRate:0.05, decorEdge:0.15, stands:true, hoops:[[9, 7], [15, 7], [21, 6]],
      pts:[[-1,4],[6,4],[6,10],[12,10],[12,4],[18,4],[18,10],[24,10]],
      alt:[[[15,15],[15,12],[21,12],[21,10],[24,10]]],
      gimmick:{ kind:'snitch', every:40, life:6, gold:40 } }),
    waves:['halalfalo 12', 'tundermano 14 @1', 'farkas 10, halalfalo 6 @1', 'dementor 4, tundermano 11 @1', 'halalfalo 12, fejvadasz 6 @1', '~tundermano 15',
      'farkas 10 @1, halalfalo 10', 'troll 2, tundermano 18 @1', 'dementor 4, halalfalo 12 @1', '~farkas 6 @1', 'mumus 6, tundermano 30',
      'halalfalo 16, farkas 10 @1, dementor 3', 'durrfarku 3, tundermano 22 @1, inferus 5', 'farkas 4 x2.5 @1, halalfalo 16, dementor 4',
      'troll 3, tundermano 22 @1, halalfalo 12',
      'halalfalo 18, farkas 14 @1, tundermano 40, dementor 6 @1, farkas 5 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c3l6', chapter:3, idx:6, name:'Dementorok a tónál', ref:10.4, startGold:295, hpMul:2.75, boss:null,
    story:'A tó fölött dementorok százai gyűlnek, mint egy hideg felhő, és a part menti ösvényen ereszkednek le. A túlpartról időnként egy ezüst szarvas vágtat végig az úton, és szétszórja őket. Ennyi dementor ellen minden patrónus kell.',
    map:M('lake', { theme:'park', name:'Dementorok a tónál', decor:['oak', 'bush', 'reed', 'rock'], decorRate:0.1, decorEdge:0.3,
      water:[[6, 6, 3, 5], [13, 11, 6, 4]],
      pts:[[-1,9],[4,9],[4,4],[11,4],[11,10],[19,10],[19,5],[24,5]],
      alt:[[[15,-1],[15,7],[19,7],[19,5],[24,5]]],
      gimmick:{ kind:'stag', seg:[[11,10],[19,10]], every:30, dmg:250, dementorMul:3 } }),
    waves:['dementor 3', 'halalfalo 12 @1', 'grindylow 10, dementor 2', 'dementor 4 @1, halalfalo 6', 'grindylow 13, farkas 8 @1', '~dementor 2',
      'dementor 4, halalfalo 12 @1', 'inferus 5, grindylow 11', 'dementor 4 @1, tundermano 16', '~halalfalo 6 @1', 'troll 2, dementor 4, grindylow 13',
      'farkas 12 @1, dementor 4', 'halalfalo 16, grindylow 16 @1', 'dementor 6, inferus 5 @1', '~grindylow 8', 'dementor 2 x3 @1, halalfalo 16, grindylow 16',
      'dementor 8, dementor 4 @1, halalfalo 18, grindylow 19, farkas 12 @1, dementor 2 x3, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c3l7', chapter:3, idx:7, name:'A csónakház mólója', ref:10.8, startGold:300, hpMul:2.8, boss:null,
    story:'A halálfalók csónakokat foglaltak le a csónakházban, és a tavon át egy második partszakaszon is kikötnek. Eleinte csak a parti úton jönnek, aztán megérkeznek az első csónakok is. Készülj fel, mielőtt a móló megtelik!',
    map:M('boathouse', { theme:'boathouse', name:'A csónakház mólója', decor:['boat', 'reed', 'oak', 'rock'], decorRate:0.1, decorEdge:0.4,
      water:[[0, 8, 10, 7], [14, 0, 10, 2]],
      pts:[[-1,6],[12,6],[12,3],[19,3],[19,9],[24,9]],
      alt:[[[10,15],[10,11],[19,11],[19,9],[24,9]]],
      gimmick:{ kind:'boats', path:1, openWave:4, dock:[10,13] } }),
    waves:['halalfalo 12', 'grindylow 10', 'farkas 10, dementor 2', 'grindylow 11 @1, halalfalo 6', 'halalfalo 10 @1, tundermano 20', '~grindylow 6 @1',
      'dementor 4, farkas 10 @1', 'grindylow 16, inferus 5 @1', 'halalfalo 14 @1, mumus 5', '~halalfalo 6', 'troll 2 @1, grindylow 16',
      'farkas 12 @1, dementor 4, tundermano 20', 'grindylow 19 @1, halalfalo 14', 'durrfarku 3, dementor 4 @1, inferus 5', '~grindylow 8 @1',
      'halalfalo 6 x2.5 @1, grindylow 19, farkas 12', 'troll 3, grindylow 19 @1, dementor 6',
      'grindylow 24, grindylow 19 @1, halalfalo 18, farkas 14 @1, dementor 6, halalfalo 6 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c3l8', chapter:3, idx:8, name:'Bellatrix Lestrange', ref:11.2, startGold:310, hpMul:2.9, boss:'bellatrix',
    story:'Bellatrix Lestrange maga vezeti a rohamot a tóparton, és előre-előre hoppanál a csapatai előtt. Fél életnél dühbe gurul, és halálfalókat hív maga mellé. A Weasley-ikrek két láda tűzijátékot rejtettek az út mellé: időzítsd jól!',
    map:M('boathouse', { theme:'boathouse', name:'Bellatrix Lestrange', decor:['boat', 'reed', 'oak', 'rock'], decorRate:0.1, decorEdge:0.4,
      water:[[7, 7, 3, 3], [13, 7, 3, 3]],
      pts:[[-1,4],[5,4],[5,11],[11,11],[11,5],[17,5],[17,11],[21,11],[21,7],[24,7]],
      alt:[[[14,-1],[14,2],[20,2],[20,7],[24,7]]],
      gimmick:{ kind:'fireworks', seg:[[11,5],[17,5]], uses:2, dmg:150 } }),
    waves:['halalfalo 12', 'grindylow 10 @1', 'dementor 3, halalfalo 8 @1', 'farkas 10, grindylow 8 @1', 'halalfalo 5 x2.5', '~grindylow 6',
      'tundermano 25 @1, halalfalo 10', 'troll 2, dementor 4', 'grindylow 16, farkas 10 @1', '~halalfalo 6 @1', 'dolohov 1 x2, halalfalo 12',
      'mumus 6 @1, grindylow 16', 'halalfalo 16, dementor 4', 'durrfarku 3 @1, farkas 12, inferus 5', '~grindylow 8 @1',
      'halalfalo 6 x2.5 @1, grindylow 19, dementor 4', 'troll 3, farkas 14 @1, tundermano 24', 'halalfalo 18 @1, grindylow 19, dementor 4', '~halalfalo 8',
      '>halalfalo 12 @1, grindylow 19, dementor 4, halalfalo 8 x2.5, bellatrix 1 x1.2 !, farkas 14 @1, grindylow 16, troll 1 x3 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false, chapter:4 }, intro:['bellatrix'] });

  /* ----- Legendary chapter L3: A Fekete-tó mélye ----- */
  L({ id:'L3l1', chapter:'L3', idx:1, name:'A sekély part', ref:9.6, startGold:290, hpMul:2.7, boss:null,
    story:'A halálfalók felkavarták a tavat, és a bundás vízidémonok rajokban jönnek ki a partra. A vízszint időnként megemelkedik, és elönti az út partközeli szakaszait: ott a vízidémonok még gyorsabbak.',
    map:M('boathouse', { theme:'boathouse', name:'A sekély part', decor:['reed', 'reed', 'boat', 'rock'], decorRate:0.1, decorEdge:0.4,
      water:[[0, 6, 8, 9], [11, 11, 10, 4], [18, 6, 6, 4]],
      pts:[[-1,5],[9,5],[9,10],[16,10],[16,4],[24,4]],
      alt:[[[12,-1],[12,7],[16,7],[16,4],[24,4]]],
      gimmick:{ kind:'tide', tiles:[[3,5],[6,5],[12,10],[14,10]], every:30, dur:12, speed:1.5 } }),
    waves:['grindylow 9', 'grindylow 7 @1, halalfalo 6', 'grindylow 11', 'dementor 4, grindylow 7 @1', 'grindylow 15', '~grindylow 6 @1', 'inferus 5, grindylow 10',
      'grindylow 12 @1, farkas 8', 'grindylow 19', '~halalfalo 6', 'dementor 6, grindylow 15 @1', 'grindylow 19, inferus 6', 'grindylow 15 @1, grindylow 15, dementor 5',
      'grindylow 25, grindylow 15 @1, halalfalo 16, dementor 6, grindylow 5 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Bundás vízidémonok', icon:'grindylow' } });

  L({ id:'L3l2', chapter:'L3', idx:2, name:'A sellők dala', ref:9.9, startGold:295, hpMul:2.75, boss:null,
    story:'A tó sellői a víz alól figyelik a csatát, és nem szeretik a halálfalókat. Időnként felhangzik a daluk a parti öböl fölött: aki hallja, lelassul, és a vízidémonok sem kivételek.',
    map:M('boathouse', { theme:'boathouse', name:'A sellők dala', decor:['reed', 'rock', 'oak'], decorRate:0.1, decorEdge:0.4,
      water:[[7, 5, 5, 6], [16, 5, 3, 5]],
      pts:[[-1,10],[6,10],[6,3],[14,3],[14,11],[20,11],[20,6],[24,6]],
      alt:[[[17,15],[17,11],[20,11],[20,6],[24,6]]],
      gimmick:{ kind:'merfolk', at:[9,7], r:3, every:20, dur:5, slow:0.5 } }),
    waves:['grindylow 10', 'halalfalo 10 @1', 'grindylow 10, tundermano 15 @1', 'dementor 5, grindylow 7', 'inferus 5 @1, grindylow 10', '~grindylow 6',
      'grindylow 15 @1, farkas 10', 'dementor 6, halalfalo 12', 'grindylow 19, inferus 5 @1', '~tundermano 15 @1', 'troll 2, grindylow 15',
      'grindylow 15 @1, dementor 6', 'inferus 8, grindylow 19', 'farkas 5 x2.5 @1, grindylow 19, dementor 5',
      'grindylow 25, grindylow 19 @1, inferus 8, dementor 8 @1, grindylow 5 x3, troll 1 x2'].map(W),
    unlocks:{ allies:['sellok'], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Sellők', icon:'note', wish:'gimmick "merfolk": the merpeople sing from the lake (slow zone); later maybe merfolk as a helper ally' } });

  L({ id:'L3l3', chapter:'L3', idx:3, name:'A túlsó part', ref:10.2, startGold:300, hpMul:2.8, boss:null,
    story:'A halálfalók a tó túlsó partjáról csónakokkal hozzák át a vízidémonokat. Az első hullámok még a part mentén érkeznek, aztán megtelik a kikötő is.',
    map:M('boathouse', { theme:'boathouse', name:'A túlsó part', decor:['boat', 'reed', 'oak'], decorRate:0.1, decorEdge:0.4,
      water:[[0, 6, 6, 9], [16, 6, 3, 3], [11, 13, 8, 2]],
      pts:[[-1,4],[7,4],[7,9],[14,9],[14,4],[20,4],[20,10],[24,10]],
      alt:[[[10,15],[10,12],[22,12],[22,10],[24,10]]],
      gimmick:{ kind:'boats', path:1, openWave:4, dock:[10,13] } }),
    waves:['grindylow 10', 'halalfalo 12', 'grindylow 12, dementor 3', 'grindylow 10 @1, farkas 8', 'grindylow 12, inferus 4 @1', '~grindylow 6 @1',
      'dementor 6, grindylow 12 @1', 'halalfalo 14, grindylow 10', 'grindylow 19 @1, tundermano 20', '~halalfalo 6 @1', 'troll 2, grindylow 15',
      'grindylow 19 @1, dementor 6', 'inferus 8, grindylow 15', 'grindylow 19, farkas 12 @1', 'halalfalo 6 x2.5 @1, grindylow 19, dementor 6',
      'grindylow 25, grindylow 19 @1, halalfalo 16, dementor 8 @1, grindylow 5 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Bundás vízidémonok', icon:'grindylow' } });

  L({ id:'L3l4', chapter:'L3', idx:4, name:'Ködös öböl', ref:10.5, startGold:305, hpMul:2.85, boss:null,
    story:'Sűrű köd ül az öböl fölött, és lassan körbevándorol a part mentén. A ködben álló tornyok alig látnak, a dementorok pedig éppen ott a legerősebbek.',
    map:M('boathouse', { theme:'boathouse', name:'Ködös öböl', decor:['reed', 'boat', 'rock'], decorRate:0.1, decorEdge:0.4,
      water:[[6, 5, 3, 5], [12, 0, 8, 4]],
      pts:[[-1,8],[4,8],[4,3],[10,3],[10,12],[15,12],[15,6],[20,6],[20,10],[24,10]],
      alt:[[[18,15],[18,8],[20,8],[20,10],[24,10]]],
      gimmick:{ kind:'fog', pts:[[6,11],[13,11],[13,5],[6,5]], r:2.8, speed:0.3, range:0.55 } }),
    waves:['grindylow 10', 'dementor 4 @1', 'grindylow 12, halalfalo 6', 'grindylow 10 @1, tundermano 15', 'inferus 5, grindylow 10', '~dementor 3 @1',
      'grindylow 15, farkas 10 @1', 'halalfalo 14, grindylow 10 @1', 'dementor 6, grindylow 15', '~grindylow 7', 'troll 2 @1, grindylow 15', 'grindylow 19, inferus 6',
      'dementor 8 @1, grindylow 15', 'mumus 6, grindylow 19 @1', '~grindylow 7 @1', 'grindylow 5 x2.5 @1, grindylow 19, dementor 6',
      'grindylow 27, grindylow 19 @1, halalfalo 16, dementor 8 @1, inferus 6, grindylow 5 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Dementorok', icon:'dementor' } });

  L({ id:'L3l5', chapter:'L3', idx:5, name:'Az örvény', ref:10.8, startGold:310, hpMul:2.9, boss:null,
    story:'A tó közepén örvény kavarog, a parti út egészen a széléig kanyarodik. Az örvény időnként magába húzza és visszalöki a közelben járókat, de a vízidémonokat csak felgyorsítja a víz.',
    map:M('boathouse', { theme:'boathouse', name:'Az örvény', decor:['reed', 'rock', 'oak'], decorRate:0.1, decorEdge:0.4,
      water:[[10, 7, 5, 4], [1, 8, 5, 4]],
      pts:[[-1,6],[8,6],[8,11],[16,11],[16,5],[24,5]],
      alt:[[[12,-1],[12,3],[19,3],[19,5],[24,5]]],
      gimmick:{ kind:'whirlpool', at:[12,8], r:2.5, every:18, pull:2 } }),
    waves:['grindylow 11', 'halalfalo 12 @1', 'grindylow 12, dementor 4', 'grindylow 12 @1, farkas 8', 'inferus 6, grindylow 10', '~grindylow 7 @1',
      'grindylow 19, tundermano 20 @1', 'dementor 6, halalfalo 12', 'grindylow 19 @1, inferus 5', '~halalfalo 6', 'troll 2, grindylow 19', 'grindylow 15 @1, dementor 8',
      'durrfarku 3, grindylow 19', 'grindylow 22 @1, farkas 12', '~grindylow 7', 'inferus 8 @1, grindylow 22', 'grindylow 5 x2.5, grindylow 19 @1, dementor 8',
      'grindylow 30, grindylow 19 @1, halalfalo 18, dementor 8, inferus 6 @1, grindylow 6 x3, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Az örvény', icon:'swirl' } });

  L({ id:'L3l6', chapter:'L3', idx:6, name:'Vízidémon-fészek', ref:11.1, startGold:315, hpMul:2.95, boss:null,
    story:'A sásban és a vízben vízidémon-fészkek rejtőznek: amíg ép, mindegyikből újabb és újabb démonok kelnek ki. Lődd szét őket, mielőtt elárasztják a partot!',
    map:M('boathouse', { theme:'boathouse', name:'Vízidémon-fészek', decor:['reed', 'reed', 'rock'], decorRate:0.1, decorEdge:0.4,
      water:[[7, 6, 3, 7], [14, 2, 3, 6]],
      pts:[[-1,11],[5,11],[5,4],[12,4],[12,10],[18,10],[18,4],[24,4]],
      alt:[[[15,15],[15,10],[18,10],[18,4],[24,4]]],
      gimmick:{ kind:'nest', spots:[[8,9],[15,5]], hp:220, every:16, n:4, k:'grindylow', label:'Vízidémon-fészkek', desc:'A fészkekből újabb vízidémonok kelnek ki, amíg a tornyok szét nem lövik őket.' } }),
    waves:['grindylow 11', 'grindylow 9 @1', 'halalfalo 12, grindylow 7', 'dementor 5 @1, grindylow 10', 'grindylow 15', '~grindylow 7 @1',
      'inferus 6, grindylow 12 @1', 'grindylow 19, farkas 10', 'dementor 6 @1, grindylow 15', '~halalfalo 8', 'troll 2, grindylow 19 @1', 'grindylow 22, tundermano 20',
      'inferus 8 @1, grindylow 19', 'dementor 8, grindylow 19', '~grindylow 9 @1', 'grindylow 25, halalfalo 16 @1', 'troll 3 @1, grindylow 22, dementor 6',
      'grindylow 5 x2.5 @1, grindylow 25, inferus 8',
      'grindylow 31, grindylow 22 @1, halalfalo 18, dementor 10 @1, grindylow 6 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Bundás vízidémonok', icon:'grindylow' } });

  L({ id:'L3l7', chapter:'L3', idx:7, name:'A befagyott tó', ref:11.4, startGold:320, hpMul:3.0, boss:null,
    story:'Dermesztő hideg ereszkedik a tóra, és a víz lassan befagy. Eleinte csak a parti úton jönnek, de amikor a jég elég vastag, egy második csapat is átkel rajta észak felől.',
    map:M('boathouse', { theme:'boathouse', name:'A befagyott tó', decor:['reed', 'rock', 'pine'], decorRate:0.1, decorEdge:0.4,
      water:[[15, 6, 3, 7], [1, 7, 4, 6]],
      pts:[[-1,5],[6,5],[6,11],[13,11],[13,4],[20,4],[20,9],[24,9]],
      alt:[[[9,-1],[9,8],[13,8],[13,4],[20,4],[20,9],[24,9]]],
      gimmick:{ kind:'hollow', path:1, openWave:8, label:'A befagyott tó', desc:'A tó jege a {openWave}. hullámra elég vastag lesz: onnan észak felől egy második csapat is átkel rajta.' } }),
    waves:['grindylow 11', 'halalfalo 12', 'dementor 5, grindylow 9', 'grindylow 15', 'inferus 6, farkas 8', '~grindylow 7', 'dementor 6, grindylow 12',
      'grindylow 15 @1, halalfalo 10', 'farkas 12 @1, grindylow 15', '~dementor 4 @1', 'troll 2, grindylow 19 @1', 'grindylow 22, dementor 6',
      'inferus 8 @1, grindylow 19', 'farkas 14 @1, grindylow 19', '~grindylow 9', 'dementor 10, grindylow 22 @1', 'troll 3, grindylow 22',
      'grindylow 25 @1, inferus 8, dementor 6', 'grindylow 5 x2.5 @1, grindylow 25, farkas 14',
      'grindylow 31, grindylow 25 @1, halalfalo 18, dementor 10 @1, inferus 8, grindylow 6 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'A befagyott tó', icon:'snowflake' } });

  L({ id:'L3l8', chapter:'L3', idx:8, name:'Az óriáspolip', ref:12, startGold:330, hpMul:3.1, boss:'squid',
    story:'A halálfalók megátkozták az óriáspolipot, és most a tó maga fordul a kastély ellen. Három irányból özönlenek a vízidémonok, a polip csápja pedig a part menti tornyokat ragadja meg. A polipot nem kell legyőzni, csak megállítani, amíg az átok megtörik.',
    map:M('boathouse', { theme:'boathouse', name:'Az óriáspolip', decor:['reed', 'boat', 'rock'], decorRate:0.1, decorEdge:0.4,
      water:[[7, 5, 3, 8], [13, 2, 3, 6], [19, 8, 5, 7]],
      pts:[[-1,9],[5,9],[5,3],[11,3],[11,11],[17,11],[17,6],[24,6]],
      alt:[[[17,-1],[17,6],[24,6]], [[13,15],[13,11],[17,11],[17,6],[24,6]]],
      gimmick:{ kind:'tentacle', at:[8,8], reach:3, every:15, hold:3, target:'tower' } }),
    waves:['grindylow 11', 'grindylow 7 @1', 'dementor 5 @2, grindylow 9', 'grindylow 12 @1, halalfalo 8', 'inferus 6 @2, grindylow 10', '~grindylow 7',
      'grindylow 15 @1, dementor 6', 'farkas 12 @2, grindylow 12', 'troll 2, grindylow 15 @1', '~halalfalo 8 @2', 'grindylow 19, dementor 8 @1',
      'inferus 8 @2, grindylow 19', 'grindylow 19 @1, farkas 12', 'orias 1, grindylow 19 @2', '~grindylow 9 @1', 'dementor 10 @2, grindylow 22',
      'troll 3 @1, grindylow 22 @2, inferus 6', 'grindylow 25, grindylow 19 @1, dementor 8 @2', '~grindylow 10',
      '>grindylow 25, grindylow 19 @1, dementor 8 @2, squid 1 ?orias:2 !, grindylow 25 @2, grindylow 6 x3 @1, troll 1 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Az óriáspolip', icon:'squid', wish:'own boss type "squid" (cursed giant squid: tentacles grab towers along the shore, ink cloud blinds them); stand-in now: orias x2 named Óriáspolip' } });


  /* ----- Chapter 4: A Titkok Kamrája ----- */
  L({ id:'c4l1', chapter:4, idx:1, name:'Írás a falon', ref:12.5, startGold:320, hpMul:3.0, boss:null,
    story:'A második emeleti folyosó falán vérvörös betűk: a Kamrát ismét kinyitották. A sötétben lidércfények és mumusok lopakodnak. A festmények alakjai kiabálva figyelmeztetnek, ha valaki elhalad előttük.',
    map:M('hall', { theme:'hall', goal:'hall', name:'Írás a falon', decor:['table', 'candle', 'banner'], decorRate:0.14, decorEdge:0.6,
      pts:[[-1,10],[5,10],[5,3],[11,3],[11,11],[17,11],[17,5],[24,5]],
      alt:[[[14,-1],[14,8],[17,8],[17,5],[24,5]]],
      gimmick:{ kind:'portraits', spots:[[8,7],[20,8],[3,6]], r:2.5, mark:0.2 } }),
    waves:['halalfalo 18', 'hinkypunk 8 @1', 'mumus 8, halalfalo 8', 'akromantula 40 @1, hinkypunk 5', 'dementor 7, halalfalo 11', '~mumus 5 @1',
      'hinkypunk 11, halalfalo 16 @1', 'inferus 8, mumus 8', 'farkas 16 @1, hinkypunk 8', '~halalfalo 11', 'troll 2, mumus 11 @1',
      'hinkypunk 13, dementor 8, halalfalo 13 @1', 'halalfalo 11 x2.5 @1, mumus 11, hinkypunk 11',
      'halalfalo 26, hinkypunk 16 @1, mumus 13, dementor 11, farkas 16 @1, mumus 5 x3, troll 1 x2.5'].map(W),
    unlocks:{ allies:['hermione'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c4l2', chapter:4, idx:2, name:'Hisztis Myrtle mosdója', ref:12.9, startGold:325, hpMul:3.05, boss:null,
    story:'A lányvécében elárasztotta a vizet Hisztis Myrtle, és a mosdó alatt kinyílt a Kamra bejárata. A csövekből pókok és mumusok másznak elő, a pálya kellős közepén. A csatornák vizén mindenki csak gázolva halad.',
    map:M('chamber', { theme:'chamber', goal:'hall', name:'Hisztis Myrtle mosdója', decor:['serpent', 'puddle', 'pillar', 'rubble'], decorRate:0.12, decorEdge:0.5,
      channels:[[8, 0, 1, 15], [16, 0, 1, 15]],
      pts:[[-1,6],[12,6],[12,11],[20,11],[20,4],[24,4]],
      gimmick:{ kind:'pipes', drops:[[12,9],[18,11],[20,7]], every:18, n:3, k:'akromantula', from:3 } }),
    waves:['akromantula 35', 'halalfalo 16', 'mumus 9, akromantula 23, hinkypunk 5', 'inferus 7, halalfalo 9', 'akromantula 47, dementor 5', '~mumus 6', 'halalfalo 16, durrfarku 4',
      'akromantula 60, hinkypunk 7', 'inferus 9, mumus 9', '~akromantula 23', 'troll 2, halalfalo 16, dementor 6', 'akromantula 71, mumus 9',
      'durrfarku 5, inferus 9, hinkypunk 9', 'halalfalo 9 x2.5, akromantula 60, dementor 7',
      'akromantula 95, halalfalo 23, mumus 12, inferus 9, dementor 9, halalfalo 7 x3, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:['lumos'], base:false, expedition:false }, intro:[] });

  L({ id:'c4l3', chapter:4, idx:3, name:'Pókok a kastélyudvaron', ref:13.3, startGold:330, hpMul:3.1, boss:null,
    story:'A pókok menekülnek a kastélyból, mert valami ősi, rettenetes ébredt a mélyben, és a halálfalók az udvaron át terelik őket. A kastély páncélos lovagjai időnként leszállnak a talapzatukról, és elállják az utat.',
    map:M('courtyard', { theme:'courtyard', goal:'hall', name:'Pókok a kastélyudvaron', decor:['pillar', 'rubble', 'statue', 'rubble'], decorRate:0.14, decorEdge:0.5,
      pts:[[-1,5],[7,5],[7,11],[14,11],[14,4],[20,4],[20,9],[24,9]],
      alt:[[[10,15],[10,11],[14,11],[14,4],[20,4],[20,9],[24,9]]],
      gimmick:{ kind:'armour', at:[[4,5],[14,7],[20,6]], hp:300, every:35 } }),
    waves:['akromantula 46', 'akromantula 33 @1, halalfalo 8', 'farkas 13, akromantula 26 @1', 'halalfalo 16 @1, mumus 7', 'akromantula 60, dementor 5 @1',
      '~akromantula 26 @1', 'troll 2, akromantula 39', 'halalfalo 18 @1, farkas 13', 'akromantula 66 @1, inferus 8', '~halalfalo 10',
      'durrfarku 4, akromantula 60 @1, dementor 7', 'farkas 18 @1, mumus 10, halalfalo 13', 'troll 4, akromantula 66 @1',
      'akromantula 20 x2.5 @1, halalfalo 21, dementor 8', '~akromantula 33',
      'akromantula 105, akromantula 66 @1, halalfalo 26, farkas 18 @1, dementor 10, akromantula 20 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:['ginny'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c4l4', chapter:4, idx:4, name:'A mozgó lépcsők', ref:13.7, startGold:335, hpMul:3.15, boss:null,
    story:'A Roxfort lépcsői szeszélyesek: időnként átfordulnak, és a támadók hol az egyik, hol a másik folyosón törnek előre. Figyeld a jelzést, és mindkét ágat tartsd!',
    map:M('hall', { theme:'hall', goal:'hall', name:'A mozgó lépcsők', decor:['table', 'candle', 'banner'], decorRate:0.14, decorEdge:0.6,
      pts:[[-1,7],[4,7],[4,3],[12,3],[12,7],[17,7],[17,3],[21,3],[21,9],[24,9]],
      alt:[[[-1,7],[4,7],[4,11],[12,11],[12,7],[17,7],[17,3],[21,3],[21,9],[24,9]]],
      gimmick:{ kind:'stairs', a:0, b:1, every:30, warn:3 } }),
    waves:['halalfalo 19', 'halalfalo 14 @1, mumus 5', 'dementor 7, akromantula 34 @1', 'farkas 16, halalfalo 11 @1', 'mumus 11 @1, inferus 7', '~halalfalo 11 @1',
      'hinkypunk 11, akromantula 40', 'halalfalo 19 @1, dementor 7', 'troll 2, farkas 16 @1', '~mumus 8', 'inferus 11 @1, halalfalo 19',
      'akromantula 68, hinkypunk 11 @1', 'durrfarku 5, dementor 8 @1, halalfalo 14', 'halalfalo 11 x2.5, farkas 19 @1', 'troll 4 @1, mumus 14, akromantula 54',
      '~halalfalo 14', 'halalfalo 30, halalfalo 22 @1, mumus 14, dementor 11 @1, farkas 19, halalfalo 8 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c4l5', chapter:4, idx:5, name:'A csatornák', ref:14.1, startGold:340, hpMul:3.2, boss:null,
    story:'A kastély alatt a csatornák vize mindenkit lelassít, aki átgázol rajta. Inferusok bukkannak fel a sötét vízből, és egy második csapat a felső aknán ereszkedik le.',
    map:M('chamber', { theme:'chamber', goal:'hall', name:'A csatornák', decor:['serpent', 'puddle', 'pillar', 'rubble'], decorRate:0.12, decorEdge:0.5,
      channels:[[7, 0, 1, 15], [15, 0, 1, 15], [8, 7, 7, 1], [16, 7, 6, 1]],
      pts:[[-1,4],[11,4],[11,11],[19,11],[19,3],[24,3]],
      alt:[[[13,-1],[13,9],[11,9],[11,11],[19,11],[19,3],[24,3]]],
      gimmick:{ kind:'channels' } }),
    waves:['inferus 8', 'akromantula 40 @1', 'halalfalo 16, inferus 5', 'mumus 11 @1, akromantula 27', 'dementor 8, halalfalo 14', '~inferus 5 @1',
      'durrfarku 4, akromantula 47', 'halalfalo 19 @1, hinkypunk 8', 'inferus 11, mumus 11 @1', '~akromantula 27', 'troll 2 @1, halalfalo 19',
      'akromantula 68, dementor 8 @1', 'inferus 14, farkas 16 @1', 'mumus 14, durrfarku 5', '~halalfalo 14 @1', 'halalfalo 11 x2.5 @1, inferus 14, akromantula 54',
      'troll 4, hinkypunk 14 @1, dementor 11',
      'inferus 19, akromantula 94 @1, halalfalo 27, mumus 14, dementor 11 @1, inferus 5 x3, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:[], wand:'fuz', base:false, expedition:false }, intro:[] });

  L({ id:'c4l6', chapter:4, idx:6, name:'Tükrök a folyosón', ref:14.5, startGold:345, hpMul:3.25, boss:null,
    story:'Valaki tükröket állított a folyosó sarkaiba, és a mélyből néha a Baziliszkusz pillantása villan végig rajtuk. Akit telibe talál, kővé dermed: a kúp egy pillanattal előbb látszik, építs oldalra!',
    map:M('hall', { theme:'hall', goal:'hall', name:'Tükrök a folyosón', decor:['table', 'candle', 'banner'], decorRate:0.14, decorEdge:0.6,
      pts:[[-1,11],[6,11],[6,4],[13,4],[13,10],[19,10],[19,4],[24,4]],
      alt:[[[9,-1],[9,4],[13,4],[13,10],[19,10],[19,4],[24,4]]],
      gimmick:{ kind:'gaze', seg:[[13,4],[13,10]], every:22, warn:1.5, width:1.5, stun:3 } }),
    waves:['halalfalo 18', 'mumus 8 @1', 'akromantula 38, dementor 5', 'halalfalo 15 @1, inferus 6', 'farkas 15, hinkypunk 8 @1', '~halalfalo 10', 'troll 2, mumus 10 @1',
      'akromantula 58, dementor 8', 'halalfalo 20 @1, durrfarku 4', '~mumus 8 @1', 'inferus 10, farkas 18 @1', 'hinkypunk 13, halalfalo 18',
      'troll 2 @1, akromantula 65, dementor 8', 'mumus 13 @1, inferus 10', '~akromantula 32', 'halalfalo 10 x2.5 @1, durrfarku 5, dementor 10',
      'troll 4, farkas 20 @1, mumus 13', 'akromantula 77, halalfalo 23 @1, hinkypunk 13',
      'halalfalo 30, halalfalo 20 @1, mumus 15, dementor 13 @1, farkas 20, mumus 5 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c4l7', chapter:4, idx:7, name:'Mardekár szobra', ref:14.9, startGold:350, hpMul:3.3, boss:null,
    story:'A Kamra csarnokában kígyós oszlopok között vezet az út. Egy ideig csak a csatornák felől jönnek, aztán Mardekár Malazár óriási szobrának szája kinyílik, és onnan is ellenfelek özönlenek.',
    map:M('chamber', { theme:'chamber', goal:'hall', name:'Mardekár szobra', decor:['serpent', 'serpent', 'pillar', 'puddle'], decorRate:0.12, decorEdge:0.5,
      channels:[[8, 0, 1, 15]],
      pts:[[-1,9],[4,9],[4,4],[12,4],[12,11],[18,11],[18,6],[24,6]],
      alt:[[[15,-1],[15,8],[18,8],[18,6],[24,6]]],
      gimmick:{ kind:'hollow', path:1, openWave:10, label:'Mardekár szobra', desc:'A szobor szája a {openWave}. hullámra kinyílik, és onnan egy második csapat is előtör.' } }),
    waves:['halalfalo 18', 'akromantula 44', 'inferus 8, mumus 8', 'dementor 8, halalfalo 13', 'akromantula 58, farkas 13', '~inferus 6', 'troll 2, halalfalo 18',
      'mumus 13, hinkypunk 10', 'durrfarku 5, akromantula 51', 'inferus 10 @1, halalfalo 18', '~mumus 8 @1', 'akromantula 65 @1, dementor 10', 'troll 4, inferus 10 @1',
      'halalfalo 23 @1, mumus 13', 'farkas 20, hinkypunk 13 @1', '~akromantula 32 @1', 'durrfarku 5 @1, inferus 13, dementor 10', 'halalfalo 10 x2.5 @1, akromantula 77',
      'troll 4 @1, mumus 15, halalfalo 23',
      'inferus 18, akromantula 90 @1, halalfalo 30, mumus 15, dementor 13 @1, inferus 5 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c4l8', chapter:4, idx:8, name:'A Baziliszkusz', ref:15.3, startGold:355, hpMul:3.4, boss:'bazilliszkusz',
    story:'A Kamra mélyén felébredt a Baziliszkusz, és a halálfalók a kastély felé terelik. Pillantása kővé dermeszti a tornyokat. Fawkes, a főnix időnként lecsap rá, megvakítja, és könnyei erőt adnak a kastély pajzsának.',
    map:M('chamber', { theme:'chamber', goal:'hall', name:'A Baziliszkusz', decor:['serpent', 'serpent', 'pillar', 'puddle', 'rubble'], decorRate:0.12, decorEdge:0.5,
      channels:[[7, 0, 1, 15], [16, 0, 1, 15]],
      pts:[[-1,6],[4,6],[4,11],[11,11],[11,3],[19,3],[19,9],[24,9]],
      alt:[[[13,15],[13,7],[11,7],[11,3],[19,3],[19,9],[24,9]]],
      gimmick:{ kind:'fawkes', every:45, heal:1, blind:3 } }),
    waves:['halalfalo 18', 'akromantula 38 @1', 'mumus 10, inferus 6', 'dementor 8 @1, halalfalo 13', 'akromantula 58, farkas 13 @1', '~inferus 6', 'troll 2 @1, halalfalo 18',
      'mumus 13, hinkypunk 10 @1', 'durrfarku 5, akromantula 58', '~halalfalo 10 @1', 'dolohov 1 x2, akromantula 38', 'inferus 13 @1, dementor 10',
      'halalfalo 23, mumus 13 @1', 'troll 4, farkas 20 @1', '~akromantula 32', 'halalfalo 10 x2.5 @1, hinkypunk 13, inferus 13', 'troll 4 @1, akromantula 77, dementor 10',
      'halalfalo 28 @1, mumus 15, durrfarku 5', '~halalfalo 13',
      '>halalfalo 20 @1, akromantula 77, dementor 13 @1, mumus 8 x2.5, bazilliszkusz 1 x1.2 !, inferus 15 @1, akromantula 65, troll 1 x3 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false, chapter:5 }, intro:['bazilliszkusz'] });

  /* ----- Chapter 5: A Mágiaügyi Minisztérium (theme 'ministry', falls back to 'hall' / 'chamber' without js/art-themes2.js) ----- */
  L({ id:'c5l1', chapter:5, idx:1, name:'Az Átrium', ref:16, startGold:360, hpMul:3.4, boss:null,
    story:'A Minisztérium Átriumában a Mágikus Testvériség aranyszökőkútja mellett halálfalók őrködnek. A kandallók hop-hálózata nyitva maradt: a támadók a terem közepén lépnek ki a zöld lángokból.',
    map:M('ministry', { theme:'ministry', sub:'atrium', goal:'ministry', fb:{ theme:'hall', goal:'hall' }, name:'Az Átrium', decor:['fireplace', 'gstatue', 'mpillar'], decorRate:0.12, decorEdge:0.5,
      water:[[9, 5, 3, 3]],
      pts:[[-1,4],[6,4],[6,10],[13,10],[13,4],[19,4],[19,9],[24,9]],
      alt:[[[-1,4],[3,4],[3,12],[16,12],[16,7],[19,7],[19,9],[24,9]]],
      gimmick:{ kind:'floo', pairs:[[[4,7],[17,9]], [[8,2],[15,6]]], every:20, n:3,
        fallback:{ kind:'pipes', drops:[[13,7],[16,10],[19,6]], every:18, n:3, k:'halalfalo', from:3, label:'A hop-hálózat', icon:'flame', desc:'A kandallók zöld lángjaiból halálfalók lépnek ki a terem közepén.' } } }),
    waves:['halalfalo 19', 'fejvadasz 14 @1', 'halalfalo 15, hinkypunk 7 @1', 'mumus 14, fejvadasz 14 @1', 'dementor 5, dementor 5, halalfalo 17', '~fejvadasz 11 @1',
      'inferus 11, halalfalo 19 @1', 'troll 3, hinkypunk 9', 'halalfalo 25 @1, mumus 14', '~halalfalo 14', 'dolohov 1, fejvadasz 19 @1', 'dementor 12, inferus 11 @1',
      'troll 4 @1, halalfalo 25', 'mumus 17, hinkypunk 14 @1', 'halalfalo 14 x2.5 @1, fejvadasz 22',
      'halalfalo 42, fejvadasz 25 @1, mumus 17, dementor 14 @1, inferus 11, halalfalo 8 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:['reducto'], base:false, expedition:false }, intro:[] });

  L({ id:'c5l2', chapter:5, idx:2, name:'A liftek', ref:16.3, startGold:362, hpMul:3.45, boss:null,
    story:'A liftek aranyrácsai csikorogva nyílnak és zárulnak a szintek között. Kétszer bezárhatod a rácsot a támadók orra előtt: kattints a rácsra, és pár másodpercig várakozni kényszerülnek.',
    map:M('ministry', { theme:'ministry', sub:'office', goal:'ministry', fb:{ theme:'hall', goal:'hall' }, name:'A liftek', decor:['lift', 'desk', 'memos', 'lift'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,11],[4,11],[4,3],[9,3],[9,11],[14,11],[14,3],[19,3],[19,8],[24,8]],
      gimmick:{ kind:'gates', skin:'lifts', at:[[4,7],[14,7]], dur:8, uses:2, label:'A liftek rácsa', icon:'door', desc:'A lift aranyrácsát kétszer bezárhatod (kattints rá): mögötte a támadók néhány másodpercig várakoznak.' } }),
    waves:['halalfalo 19', 'fejvadasz 16', 'halalfalo 16, mumus 9', 'akromantula 66, hinkypunk 8', 'dementor 5, dementor 5, halalfalo 16', '~fejvadasz 13',
      'troll 2, halalfalo 18', 'mumus 16, inferus 9', 'farkas 21, fejvadasz 13', '~halalfalo 16', 'dolohov 1 x1.2, akromantula 66', 'dementor 13, mumus 13',
      'troll 4, halalfalo 26', 'hinkypunk 16, inferus 12', 'fejvadasz 13 x2.5, halalfalo 21',
      'halalfalo 42, akromantula 92, mumus 16, dementor 13, inferus 10, halalfalo 8 x3, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c5l3', chapter:5, idx:3, name:'A papírrepülők', ref:16.6, startGold:365, hpMul:3.5, boss:null,
    story:'A belső feljegyzések halványlila papírrepülőként cikáznak a folyosókon. Ahol egy csapat elhalad alattuk, lebuknak: a láthatatlanok előbukkannak, és a tornyok könnyebben sebzik őket.',
    map:M('ministry', { theme:'ministry', sub:'office', goal:'ministry', fb:{ theme:'hall', goal:'hall' }, name:'A papírrepülők', decor:['desk', 'memos', 'lift'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,6],[5,6],[5,11],[11,11],[11,4],[18,4],[18,10],[24,10]],
      alt:[[[15,-1],[15,4],[18,4],[18,10],[24,10]]],
      gimmick:{ kind:'portraits', skin:'memos', spots:[[8,8],[14,7],[21,8]], r:2.5, mark:0.2, label:'Papírrepülő-feljegyzések', icon:'feather', desc:'A papírrepülők jelentik, ki jár alattuk: a láthatatlanok előbukkannak, és több sebzést kapnak.' } }),
    waves:['halalfalo 20', 'hinkypunk 9 @1', 'fejvadasz 17, mumus 7 @1', 'halalfalo 19 @1, hinkypunk 10', 'dementor 6, dementor 5, fejvadasz 14 @1', '~hinkypunk 8',
      'mumus 16 @1, halalfalo 19', 'inferus 11, hinkypunk 14 @1', 'troll 2, fejvadasz 19', '~halalfalo 16 @1', 'dolohov 1 x1.2, hinkypunk 16', 'dementor 14 @1, mumus 14',
      'halalfalo 31, hinkypunk 16 @1', 'troll 4 @1, inferus 12', 'fejvadasz 25, mumus 8 x2.5 @1', '~hinkypunk 11',
      'halalfalo 45, hinkypunk 25 @1, mumus 19, dementor 14, fejvadasz 22 @1, hinkypunk 8 x3, troll 1 x2.5'].map(W),
    unlocks:{ allies:['tonks'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c5l4', chapter:5, idx:4, name:'A tárgyalóterem', ref:16.9, startGold:368, hpMul:3.55, boss:null,
    story:'A tízes tárgyalóterem mélyén dementorok várják a vádlottakat. Most kiszabadultak, és a gödörből egyre többen emelkednek fel. A teremőrök patrónus-lámpái mellett lelassulnak, és több sebzést kapnak.',
    map:M('ministry', { theme:'ministry', sub:'mysteries', goal:'ministry', fb:{ theme:'chamber', goal:'hall' }, name:'A tárgyalóterem', decor:['mpillar', 'desk', 'mpillar'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,9],[6,9],[6,3],[12,3],[12,11],[18,11],[18,5],[24,5]],
      alt:[[[9,15],[9,11],[12,11],[18,11],[18,5],[24,5]]],
      gimmick:{ kind:'dementor_pit', at:[15,8], every:24, n:2, from:3,
        fallback:{ kind:'lamps', spots:[[9,6],[15,8],[21,8]], r:2, dmg:1.25, dementorSlow:0.5, label:'Patrónus-lámpák', icon:'stag', desc:'A teremőrök ezüst lámpái mellett a dementorok lelassulnak, és mindenki több sebzést kap.' } } }),
    waves:['halalfalo 18', 'dementor 6 @1', 'halalfalo 16, dementor 5 @1', 'fejvadasz 20 @1, mumus 9', 'dementor 4, dementor 4, dementor 6 @1, halalfalo 13', '~halalfalo 15',
      'inferus 11 @1, dementor 8, farkas 10', 'troll 2, fejvadasz 18 @1', 'dementor 8, dementor 8 @1, mumus 10', '~dementor 6 @1', 'dolohov 1 x1.2, halalfalo 23', 'inferus 13, dementor 8 @1, hinkypunk 10',
      'troll 4 @1, dementor 10', 'halalfalo 28, dementor 8 @1, dementor 8', 'mumus 8 x2.5 @1, inferus 13, fejvadasz 18', '~halalfalo 15',
      'halalfalo 43, dementor 10 @1, dementor 10, inferus 13 @1, mumus 15, dementor 5 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:['lupin'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c5l5', chapter:5, idx:5, name:'A forgó ajtók', ref:17.2, startGold:370, hpMul:3.6, boss:null,
    story:'A Misztériumügyi Főosztály kerek, fekete termében az ajtók forogni kezdenek, valahányszor bezárul egy. A támadók hol az egyik, hol a másik folyosón törnek elő: figyeld a jelzést, és oszd meg a védelmet.',
    map:M('ministry', { theme:'ministry', sub:'mysteries', goal:'ministry', fb:{ theme:'chamber', goal:'hall' }, name:'A forgó ajtók', decor:['mpillar', 'shelf', 'mpillar'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,7],[4,7],[4,3],[12,3],[12,8],[17,8],[17,4],[24,4]],
      alt:[[[-1,7],[4,7],[4,11],[12,11],[12,8],[17,8],[17,4],[24,4]]],
      gimmick:{ kind:'stairs', skin:'doors', a:0, b:1, every:28, warn:3, label:'A forgó ajtók', icon:'door', desc:'A kerek terem időnként megfordul: a támadók hol az egyik, hol a másik folyosón jönnek. Figyeld a jelzést!' } }),
    waves:['halalfalo 20', 'fejvadasz 15 @1', 'mumus 12, halalfalo 16 @1', 'akromantula 70, hinkypunk 9 @1', 'dementor 5 @1, dementor 5 @1, inferus 10', '~halalfalo 15 @1',
      'troll 2, fejvadasz 20 @1', 'mumus 15 @1, dementor 10', 'farkas 23, halalfalo 18 @1', '~fejvadasz 15', 'dolohov 1 x1.3 @1, akromantula 70', 'inferus 13, hinkypunk 15 @1',
      'troll 4, halalfalo 28 @1', 'dementor 13 @1, mumus 15', 'halalfalo 13 x2.5, farkas 23 @1', '~mumus 10 @1', 'orias 1, inferus 13 @1, fejvadasz 20',
      'halalfalo 43 @1, akromantula 100, mumus 18 @1, dementor 13, inferus 13 @1, halalfalo 9 x3, troll 1 x2.5 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c5l6', chapter:5, idx:6, name:'Az Időterem', ref:17.5, startGold:372, hpMul:3.65, boss:null,
    story:'Az Időteremben ezernyi óra ketyeg, a harangbúra alatt egy kolibri újra és újra kikel a tojásból. Az idő hullámzik: a terem közepén időnként mindenki lelassul, aztán felgyorsul.',
    map:M('ministry', { theme:'ministry', sub:'timeroom', goal:'ministry', fb:{ theme:'hall', goal:'hall' }, name:'Az Időterem', decor:['clock', 'belljar', 'desk', 'clock'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,4],[7,4],[7,10],[15,10],[15,4],[20,4],[20,10],[24,10]],
      alt:[[[11,15],[11,10],[15,10],[15,4],[20,4],[20,10],[24,10]]],
      gimmick:{ kind:'timeroom', at:[11,7], r:3, every:20, dur:5, slow:0.5, fast:1.3,
        fallback:{ kind:'harp', at:[11,7], r:3.5, every:20, dur:4, slow:0.5, label:'Az Időterem órái', icon:'hourglass', desc:'A terem közepén az idő időnként lelassul: aki a körön belül jár, csak vánszorog.' } } }),
    waves:['halalfalo 20', 'fejvadasz 15 @1', 'mumus 11, hinkypunk 8 @1', 'halalfalo 20 @1, inferus 9', 'dementor 6, dementor 5, fejvadasz 12 @1', '~halalfalo 15',
      'troll 2 @1, mumus 15', 'akromantula 75, dementor 10 @1', 'durrfarku 5, halalfalo 20', '~hinkypunk 10 @1', 'dolohov 1 x1.3, inferus 12 @1', 'fejvadasz 22, mumus 15 @1',
      'troll 4, akromantula 75 @1', 'halalfalo 31 @1, durrfarku 6', 'dementor 12, hinkypunk 15 @1, mumus 7 x2.5', '~fejvadasz 15', 'orias 1 @1, halalfalo 25, inferus 12',
      'halalfalo 46, fejvadasz 25 @1, mumus 17, dementor 12 @1, durrfarku 6, halalfalo 9 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:[], wand:'magyal', base:false, expedition:false }, intro:[] });

  L({ id:'c5l7', chapter:5, idx:7, name:'A Jóslatok Terme', ref:17.9, startGold:375, hpMul:3.7, boss:null,
    story:'A Jóslatok Termében a polcok a mennyezetig érnek, rajtuk ezernyi poros üveggömb. Egyszer ledöntheted a polcsort: aki alatta jár, maga alá temeti, és a többieknek a hosszú kerülőt kell választaniuk.',
    map:M('ministry', { theme:'ministry', sub:'mysteries', goal:'ministry', fb:{ theme:'chamber', goal:'hall' }, name:'A Jóslatok Terme', decor:['shelf', 'shelf', 'mpillar'], decorRate:0.14, decorEdge:0.5,
      pts:[[-1,6],[16,6],[16,10],[24,10]],
      alt:[[[-1,6],[5,6],[5,12],[19,12],[19,10],[24,10]]],
      gimmick:{ kind:'bridge_blow', skin:'shelves', bridge:[11,6], path:0, detour:1, label:'A polcok ledöntése', icon:'blast', desc:'Egyszer ledöntheted a jóslatok polcait (kattints rájuk): aki alattuk jár, odavész, a többiek kerülőre kényszerülnek.' } }),
    waves:['halalfalo 19', 'fejvadasz 15 @1, mumus 4', 'troll 2, hinkypunk 10', 'akromantula 70 @1, halalfalo 15', 'dementor 6, dementor 5, inferus 10 @1', '~halalfalo 15',
      'dolohov 1 @1, halalfalo 22', 'mumus 15, dementor 10 @1', 'troll 3 @1, akromantula 70', '~hinkypunk 9 @1', 'halalfalo 13 x2.5, inferus 13 @1',
      'orias 1, mumus 15 @1, dementor 10', 'halalfalo 31 @1, troll 3', 'akromantula 100, dementor 13 @1', '~halalfalo 17 @1', 'halalfalo 13 x2.5 @1, orias 1, fejvadasz 22',
      'dolohov 1 x1.3, mumus 17 @1, inferus 13, hinkypunk 13', '~fejvadasz 13',
      'halalfalo 42, halalfalo 31 @1, dementor 15, mumus 17 @1, orias 1 x1.5, troll 2 x2 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c5l8', chapter:5, idx:8, name:'Lucius Malfoy', ref:18.4, startGold:380, hpMul:3.8, boss:'lucius',
    story:'A Halálkamrában a régi kőboltív alatt suttogó fekete fátyol lebeg. Lucius Malfoy maga vezeti a halálfalókat; botjában rejtett pálcájának átka megbénítja a tornyokat. Aki túl közel jár a fátyolhoz, azt visszarántja.',
    map:M('ministry', { theme:'ministry', sub:'mysteries', goal:'ministry', fb:{ theme:'chamber', goal:'hall' }, name:'Lucius Malfoy', decor:['arch', 'mpillar', 'shelf'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,5],[4,5],[4,11],[10,11],[10,3],[16,3],[16,9],[24,9]],
      alt:[[[13,15],[13,7],[10,7],[10,3],[16,3],[16,9],[24,9]]],
      gimmick:{ kind:'whirlpool', skin:'veil', at:[13,5], r:2.5, every:18, pull:2, label:'A fátyol', icon:'ghost', desc:'A boltív fátyla időnként visszarántja a közelében járó támadókat (a főellenséget nem).' } }),
    waves:['halalfalo 19', 'fejvadasz 14 @1', 'mumus 12, halalfalo 14 @1', 'dementor 6 @1, dementor 5, inferus 9', 'troll 2, hinkypunk 11 @1', '~halalfalo 15 @1',
      'akromantula 72, mumus 11 @1', 'dolohov 1, fejvadasz 19 @1', 'dementor 6, dementor 6 @1, inferus 11', '~fejvadasz 13', 'troll 3 @1, halalfalo 24',
      'bellatrix 1 x0.7, mumus 15 @1', 'hinkypunk 15, akromantula 72 @1', 'orias 1, dementor 13 @1, halalfalo 17', '~mumus 11 @1',
      'halalfalo 15 x2.5 @1, inferus 13, fejvadasz 19', 'troll 4, dementor 13 @1, mumus 15', 'dolohov 1 x1.3 @1, halalfalo 29, hinkypunk 13', '~halalfalo 17',
      '>halalfalo 33 @1, mumus 17, dementor 13 @1, inferus 13, lucius 1 ?dolohov:4.4 !, halalfalo 17 x2.5 @1, fejvadasz 21, troll 2 x2 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false, chapter:6 }, intro:['lucius'],
    hard:{ bosses:[{ k:'bellatrix' }] },
    legend:{ bosses:[{ k:'dolohov', hp:1.3 }, { k:'bellatrix' }], withBoss:[{ k:'dolohov', hp:1.5 }] } });

  /* ----- Chapter 6: A Malfoy-kúria (theme 'manor', falls back to 'park' / 'hall' / 'chamber') ----- */
  L({ id:'c6l1', chapter:6, idx:1, name:'A kovácsoltvas kapu', ref:18.6, startGold:382, hpMul:3.8, boss:null,
    story:'A Malfoy-kúria kovácsoltvas kapuja csak a halálfalókat engedi át, de ma éjjel tárva-nyitva áll. Fejvadászok vonszolják be a foglyaikat. Kétszer bezárhatod előttük a kaput.',
    map:M('manor', { theme:'manor', sub:'garden', goal:'manor', fb:{ theme:'park', goal:'hall' }, name:'A kovácsoltvas kapu', decor:['hedge', 'topiary', 'peacock', 'urn', 'mstatue'], decorRate:0.14, decorEdge:0.55,
      water:[[8, 6, 3, 2]],
      pts:[[-1,10],[6,10],[6,4],[13,4],[13,10],[19,10],[19,5],[24,5]],
      alt:[[[10,15],[10,12],[13,12],[13,10],[19,10],[19,5],[24,5]]],
      gimmick:{ kind:'gates', skin:'gate', at:[[16,10]], dur:8, uses:2, label:'A kovácsoltvas kapu', icon:'door', desc:'A kúria kapuját kétszer bezárhatod (kattints rá): mögötte a támadók néhány másodpercig várakoznak.' } }),
    waves:['fejvadasz 20', 'halalfalo 17 @1', 'farkas 18, fejvadasz 13 @1', 'mumus 14 @1, halalfalo 17', 'dementor 5, dementor 4, dementor 4 @1, dementor 3 @1, inferus 9', '~fejvadasz 17',
      'troll 2 @1, halalfalo 23', 'farkas 23, hinkypunk 12 @1', 'fejvadasz 27 @1, mumus 14', '~halalfalo 17', 'dolohov 1 x1.3, farkas 23 @1', 'inferus 14, dementor 12 @1',
      'troll 4, fejvadasz 30 @1', 'halalfalo 33 @1, mumus 17', 'farkas 12 x2.5, hinkypunk 17 @1',
      'fejvadasz 44, halalfalo 36 @1, farkas 27, dementor 14 @1, inferus 14, farkas 9 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:['ron'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c6l2', chapter:6, idx:2, name:'A sövényes kocsiút', ref:18.9, startGold:384, hpMul:3.85, boss:null,
    story:'A nyírt sövények közt kanyargó kocsiúton fehér pávák sétálnak. Időnként méltóságteljesen átvonulnak az úton, és a támadók kénytelenek kivárni, míg elhaladnak.',
    map:M('manor', { theme:'manor', sub:'garden', goal:'manor', fb:{ theme:'park', goal:'hall' }, name:'A sövényes kocsiút', decor:['hedge', 'topiary', 'peacock', 'hedge', 'urn'], decorRate:0.15, decorEdge:0.55,
      pts:[[-1,4],[5,4],[5,11],[12,11],[12,3],[18,3],[18,9],[24,9]],
      alt:[[[15,15],[15,9],[18,9],[24,9]]],
      gimmick:{ kind:'goats', skin:'peacock', seg:[[12,5],[12,9]], every:28, dur:3, label:'Fehér pávák', icon:'feather', desc:'A kúria fehér pávái időnként átvonulnak az úton, és pár másodpercre feltartják a támadókat.' } }),
    waves:['halalfalo 20', 'farkas 16 @1', 'fejvadasz 19, mumus 8 @1', 'akromantula 79, halalfalo 16 @1', 'dementor 6, dementor 6, inferus 9', '~farkas 13 @1',
      'troll 2, fejvadasz 21', 'mumus 16 @1, hinkypunk 12', 'farkas 23, halalfalo 18 @1', '~halalfalo 16', 'dolohov 1 x1.3 @1, akromantula 79', 'dementor 13, inferus 13 @1',
      'troll 4 @1, farkas 23', 'halalfalo 31, mumus 16 @1', 'fejvadasz 13 x2.5 @1, hinkypunk 16, dementor 10',
      'halalfalo 47, farkas 26 @1, mumus 18, dementor 13, akromantula 92 @1, farkas 8 x3, troll 1 x2.5 @1'].map(W),
    unlocks:{ allies:[], spells:['aguamenti'], base:false, expedition:false }, intro:[] });

  L({ id:'c6l3', chapter:6, idx:3, name:'A befagyott medencék', ref:19.2, startGold:386, hpMul:3.9, boss:null,
    story:'A díszmedencék jege megreped a halálfalók átkai alatt. Időnként jeges víz önti el a mellettük futó utat, és ott mindenki csak csúszkálva, lassan halad.',
    map:M('manor', { theme:'manor', sub:'garden', goal:'manor', fb:{ theme:'park', goal:'hall' }, name:'A befagyott medencék', decor:['hedge', 'urn', 'mstatue', 'peacock'], decorRate:0.12, decorEdge:0.55,
      water:[[7, 5, 3, 4], [13, 7, 3, 3]],
      pts:[[-1,7],[5,7],[5,3],[11,3],[11,11],[17,11],[17,6],[24,6]],
      alt:[[[-1,7],[5,7],[5,11],[11,11],[17,11],[17,6],[24,6]]],
      gimmick:{ kind:'tide', skin:'ice', tiles:[[11,6],[11,7],[11,8],[12,11],[13,11],[14,11]], every:30, dur:12, speed:1.5, label:'Olvadó jég', icon:'snowflake', desc:'A medencék jege időnként megreped, és elönti a mellettük futó utat: ott mindenki lassabban halad.' } }),
    waves:['halalfalo 23', 'fejvadasz 16 @1', 'farkas 18, mumus 10 @1', 'dementor 4, dementor 4, dementor 4 @1, dementor 3 @1, halalfalo 14', 'inferus 13 @1, fejvadasz 17', '~halalfalo 17 @1',
      'troll 2 @1, farkas 22', 'mumus 17, hinkypunk 14 @1', 'akromantula 92 @1, dementor 11', '~fejvadasz 17', 'dolohov 1 x1.3, halalfalo 29 @1', 'farkas 25, inferus 14 @1',
      'troll 4, mumus 20 @1', 'halalfalo 35 @1, dementor 14', 'farkas 11 x2.5, fejvadasz 25 @1', '~mumus 11', 'orias 1 @1, akromantula 92',
      'halalfalo 52 @1, farkas 29, mumus 20 @1, dementor 14, inferus 14, halalfalo 10 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c6l4', chapter:6, idx:4, name:'A szalon', ref:19.5, startGold:388, hpMul:3.95, boss:null,
    story:'A kúria szalonjában Voldemort tanácsa ülésezik a hosszú asztalnál, felettük kristálycsillár lóg. Dobby egyszer lecsavarhatja: kattints rá, és a csillár azokra zuhan, akik épp alatta járnak.',
    map:M('manor', { theme:'manor', sub:'hall', goal:'manor', fb:{ theme:'hall', goal:'hall' }, name:'A szalon', decor:['portrait', 'armchair', 'candelabra', 'portrait'], decorRate:0.13, decorEdge:0.55,
      pts:[[-1,9],[6,9],[6,4],[14,4],[14,10],[20,10],[20,5],[24,5]],
      alt:[[[10,-1],[10,4],[14,4],[14,10],[20,10],[20,5],[24,5]]],
      gimmick:{ kind:'fireworks', skin:'chandelier', seg:[[14,5],[14,9]], uses:1, dmg:220, label:'A kristálycsillár', icon:'blast', desc:'Egyszer leejtheted a csillárt (kattints rá): aki alatta jár, súlyos sebzést kap.' } }),
    waves:['halalfalo 23', 'mumus 9 @1', 'fejvadasz 22, halalfalo 12 @1', 'dementor 6 @1, dementor 6 @1, inferus 11', 'troll 2, hinkypunk 12 @1', '~halalfalo 18',
      'farkas 24 @1, mumus 13', 'akromantula 89, dementor 11 @1', 'dolohov 1, halalfalo 21 @1', '~fejvadasz 16 @1', 'troll 4, mumus 18 @1', 'inferus 16, hinkypunk 16 @1',
      'halalfalo 35, farkas 24 @1', 'orias 1 @1, dementor 13', 'halalfalo 16 x2.5, mumus 18 @1', '~hinkypunk 11', 'dolohov 1 x1.3 @1, fejvadasz 30, inferus 13',
      'halalfalo 51, mumus 21 @1, farkas 27, dementor 16 @1, akromantula 94, halalfalo 9 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:['seamus'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c6l5', chapter:6, idx:5, name:'A pince', ref:19.8, startGold:390, hpMul:4.0, boss:null,
    story:'A kúria pincéjében raboskodik Ollivander, Luna Lovegood és Dean Thomas. Időnként kitörnek a cellákból, és néhány másodpercre elállják a támadók útját.',
    map:M('manor', { theme:'manor', sub:'cellar', goal:'manor', fb:{ theme:'chamber', goal:'hall' }, name:'A pince', decor:['cell', 'chains', 'barrel', 'cell'], decorRate:0.14, decorEdge:0.55,
      pts:[[-1,3],[8,3],[8,11],[15,11],[15,4],[21,4],[21,9],[24,9]],
      alt:[[[-1,12],[5,12],[5,11],[8,11],[15,11],[15,4],[21,4],[21,9],[24,9]]],
      gimmick:{ kind:'elves', skin:'cells', every:35, n:3, dur:8, label:'A foglyok', icon:'door', desc:'A pince foglyai időnként kitörnek a cellákból, és néhány másodpercre elállják a támadók útját (a főellenség átgázol rajtuk).' } }),
    waves:['halalfalo 22', 'inferus 8 @1', 'fejvadasz 21, mumus 9 @1', 'akromantula 87 @1, halalfalo 16', 'dementor 4, dementor 4, dementor 6 @1, inferus 8', '~halalfalo 18 @1',
      'troll 2, farkas 23 @1', 'mumus 18, hinkypunk 13 @1', 'inferus 16, fejvadasz 21 @1', '~mumus 10', 'dolohov 1 x1.3 @1, halalfalo 29', 'dementor 13, akromantula 87 @1',
      'troll 4 @1, inferus 16', 'halalfalo 34, mumus 18 @1', 'farkas 12 x2.5 @1, hinkypunk 18', '~fejvadasz 18 @1', 'orias 1, dementor 16 @1, inferus 16', '~halalfalo 18',
      'halalfalo 49 @1, inferus 18, mumus 21 @1, dementor 16, farkas 26 @1, inferus 8 x3, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c6l6', chapter:6, idx:6, name:'A kúria kertje', ref:20.1, startGold:392, hpMul:4.05, boss:null,
    story:'A téli kertben sűrű köd ül a sövények között. A ködfolt lassan körbejár a kerten: a benne álló tornyok alig látnak valamit.',
    map:M('manor', { theme:'manor', sub:'garden', goal:'manor', fb:{ theme:'park', goal:'hall' }, name:'A kúria kertje', decor:['hedge', 'topiary', 'mstatue', 'peacock', 'urn'], decorRate:0.15, decorEdge:0.55,
      pts:[[-1,5],[6,5],[6,11],[13,11],[13,3],[19,3],[19,10],[24,10]],
      alt:[[[16,15],[16,10],[19,10],[24,10]]],
      gimmick:{ kind:'fog', pts:[[9,8],[16,6],[16,9],[9,5]], r:2.5, speed:0.25, range:0.6, label:'Téli köd', desc:'Egy ködfolt lassan körbejár a kertben: a benne álló tornyok rövidebbre látnak.' } }),
    waves:['halalfalo 22', 'farkas 18 @1', 'fejvadasz 22, hinkypunk 8 @1', 'mumus 16 @1, dementor 6, dementor 5', 'akromantula 92, inferus 11 @1', '~farkas 16',
      'troll 2 @1, halalfalo 24', 'hinkypunk 16, fejvadasz 21 @1', 'dementor 13, mumus 16 @1', '~halalfalo 19 @1', 'dolohov 1 x1.4, farkas 27 @1', 'inferus 16, akromantula 92 @1',
      'troll 4, hinkypunk 19 @1', 'halalfalo 35 @1, dementor 16', 'farkas 12 x2.5, mumus 19 @1', '~fejvadasz 19', 'orias 1 @1, halalfalo 29, hinkypunk 16', '~mumus 11 @1',
      'halalfalo 54, farkas 29 @1, mumus 21, dementor 16 @1, hinkypunk 19, farkas 9 x3 @1, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:[], wand:'szolo', base:false, expedition:false }, intro:[] });

  L({ id:'c6l7', chapter:6, idx:7, name:'Dobby', ref:20.4, startGold:395, hpMul:4.1, boss:null,
    story:'Dobby, a szabad házimanó visszatért, hogy kimentse a foglyokat. Időnként megragadja a legerősebb támadót, és egy pukkanással visszahoppanál vele az út elejére.',
    map:M('manor', { theme:'manor', sub:'hall', goal:'manor', fb:{ theme:'hall', goal:'hall' }, name:'Dobby', decor:['portrait', 'candelabra', 'armchair'], decorRate:0.13, decorEdge:0.55,
      pts:[[-1,11],[5,11],[5,4],[11,4],[11,10],[17,10],[17,3],[24,3]],
      alt:[[[14,15],[14,10],[17,10],[17,3],[24,3]]],
      gimmick:{ kind:'thestrals', skin:'dobby', seg:[[11,5],[11,9]], every:24, lift:1, label:'Dobby hoppanál', icon:'sock', desc:'Dobby időnként megragadja a legerősebb támadót, és visszahoppanál vele az út elejére (a főellenséget nem).' } }),
    waves:['halalfalo 24', 'mumus 10 @1', 'farkas 22, fejvadasz 14 @1', 'troll 2 @1, halalfalo 19', 'dementor 7, dementor 6, inferus 12 @1', '~halalfalo 19',
      'orias 1, mumus 15 @1', 'akromantula 93 @1, hinkypunk 13', 'dolohov 1, farkas 27 @1', '~fejvadasz 19', 'troll 4 @1, dementor 13', 'halalfalo 34, inferus 15 @1',
      'orias 1 @1, mumus 19, hinkypunk 15', 'halalfalo 19 x2.5, farkas 27 @1', 'troll 5, dementor 15 @1', '~mumus 13', 'dolohov 1 x1.4 @1, akromantula 98, fejvadasz 24', '~halalfalo 22 @1',
      '>halalfalo 53 @1, mumus 22, farkas 29 @1, dementor 15, orias 1 x1.5 @1, inferus 19, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c6l8', chapter:6, idx:8, name:'Bellatrix Lestrange', ref:20.8, startGold:400, hpMul:4.2, boss:'bellatrix',
    story:'A kúria nagytermében Bellatrix Lestrange vár, minden eddiginél dühösebben. Ezüst kését időnként a legközelebbi tornyok felé hajítja, és megbénítja őket: a villanás egy pillanattal előbb látszik. Fenrir is előkerül.',
    map:M('manor', { theme:'manor', sub:'hall', goal:'manor', fb:{ theme:'hall', goal:'hall' }, name:'Bellatrix Lestrange', decor:['portrait', 'candelabra', 'armchair', 'portrait'], decorRate:0.13, decorEdge:0.55,
      pts:[[-1,4],[6,4],[6,11],[12,11],[12,4],[18,4],[18,10],[24,10]],
      alt:[[[15,-1],[15,4],[18,4],[18,10],[24,10]], [[-1,13],[10,13],[10,11],[12,11],[12,4],[18,4],[18,10],[24,10]]],
      gimmick:{ kind:'knife', seg:[[18,5],[18,9]], every:22, warn:1.5, width:1.5, stun:2.5,
        fallback:{ kind:'gaze', seg:[[18,5],[18,9]], every:22, warn:1.5, width:1.5, stun:2.5, label:'Bellatrix kése', icon:'eye', desc:'Bellatrix ezüst kése végigsüvít egy útszakasz mentén: a közelben álló tornyok megbénulnak. A villanás egy pillanattal előbb látszik; a hős vagy a Protego hárítja.' } } }),
    waves:['halalfalo 20', 'farkas 17 @1', 'fejvadasz 19 @2, mumus 8', 'dementor 4 @1, dementor 3 @1, dementor 6, inferus 9 @2', 'troll 2, halalfalo 18 @1', '~farkas 14 @2',
      'akromantula 83 @1, mumus 11', 'dolohov 1 @2, halalfalo 23', 'dementor 7, dementor 7 @1, inferus 11 @2', '~halalfalo 16', 'troll 3 @2, farkas 23',
      'fenrir 1 x0.7 @1, farkas 16', 'mumus 16 @2, hinkypunk 14, halalfalo 21 @1', 'orias 1, dementor 14 @2', '~fejvadasz 16 @1',
      'halalfalo 16 x2.5 @2, inferus 16, farkas 23 @1', 'troll 5, mumus 18 @1, dementor 14 @2', 'dolohov 1 x1.4, halalfalo 32 @2, akromantula 83 @1', '~halalfalo 18 @2',
      '>halalfalo 39 @1, farkas 25 @2, dementor 14, mumus 18 @1, bellatrix 1 x1.6 !, halalfalo 18 x2.5 @2, inferus 16 @1, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false, chapter:7 }, intro:[],
    hard:{ bosses:[{ k:'fenrir' }] },
    legend:{ bosses:[{ k:'fenrir' }, { k:'dolohov', hp:1.4 }], withBoss:[{ k:'fenrir', hp:1.3 }] } });

  /* ----- Legendary L4: Sárkányok (theme 'dragon', falls back to 'bridge') ----- */
  L({ id:'L4l1', chapter:'L4', idx:1, name:'A sárkányaréna', ref:16.6, startGold:365, hpMul:3.6, boss:null,
    story:'A halálfalók egy elhagyott sárkányarénában gyűjtik a seregüket. A láncra vert öreg sárkány időnként végigfújja tűzzel az egyik útszakaszt: figyeld a parázsló jelzést, és ne állj az útjába.',
    map:M('dragon', { theme:'dragon', sub:'arena', goal:'dragon', fb:{ theme:'bridge', goal:'castle' }, name:'A sárkányaréna', decor:['stake', 'boulder', 'bones', 'crag'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,7],[6,7],[6,3],[13,3],[13,11],[19,11],[19,6],[24,6]],
      alt:[[[-1,7],[6,7],[6,11],[13,11],[19,11],[19,6],[24,6]]],
      gimmick:{ kind:'fire_breath', seg:[[7,3],[12,3]], every:24, warn:3, dmg:150,
        fallback:{ kind:'boulder', seg:[[7,3],[12,3]], every:24, warn:3, dmg:150, label:'Sárkánytűz', icon:'flame', desc:'A jelzés után a láncra vert sárkány végigfújja tűzzel az útszakaszt: mindenki megég, aki ott jár.' } } }),
    waves:['halalfalo 19', 'sarkanyfioka 17 ?tundermano:1.4 @1', 'durrfarku 4, halalfalo 14', 'farkas 20 @1, sarkanyfioka 16 ?tundermano:1.4', 'troll 2, fejvadasz 16 @1', '~halalfalo 14',
      'vorossapkas 34 @1, durrfarku 5', 'sarkanyfioka 28 ?tundermano:1.4, inferus 10 @1', 'dementor 11, halalfalo 20', '~farkas 14 @1', 'orias 1, sarkanyfioka 23 ?tundermano:1.4 @1', 'durrfarku 8, vorossapkas 34',
      'troll 4 @1, halalfalo 26', 'sarkanyfioka 37 ?tundermano:1.4, farkas 23 @1', 'durrfarku 4 x2.5, fejvadasz 23 @1',
      'halalfalo 39, sarkanyfioka 39 ?tundermano:1.4 @1, durrfarku 8, farkas 23 @1, vorossapkas 34, durrfarku 2 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:['charlie'], spells:[], base:false, expedition:false }, intro:['sarkanyfioka'],
    creature:{ name:'Sárkányfiókák', icon:'dragon' } });

  L({ id:'L4l2', chapter:'L4', idx:2, name:'A tojások', ref:16.9, startGold:368, hpMul:3.7, boss:null,
    story:'A szirtek közt sárkányfészkek rejtőznek, bennük forró, pettyes tojások. A halálfalók kikeltetik őket: amíg a tornyok szét nem lövik a fészkeket, újabb és újabb fiókák repülnek elő.',
    map:M('dragon', { theme:'dragon', sub:'nest', goal:'dragon', fb:{ theme:'bridge', goal:'castle' }, name:'A tojások', decor:['nest', 'crag', 'bones', 'boulder'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,10],[5,10],[5,4],[11,4],[11,11],[17,11],[17,5],[24,5]],
      alt:[[[14,15],[14,11],[17,11],[17,5],[24,5]]],
      gimmick:{ kind:'nest', spots:[[8,7],[14,8],[20,8]], hp:200, every:20, n:3, k:'sarkanyfioka', kfb:'tundermano', label:'Sárkánytojások', icon:'dragon', desc:'A fészkekből újabb sárkányfiókák kelnek ki, amíg a tornyok szét nem lövik a tojásokat.' } }),
    waves:['halalfalo 19', 'sarkanyfioka 16 ?tundermano:1.4 @1', 'vorossapkas 26, durrfarku 4 @1', 'farkas 22, halalfalo 13 @1', 'inferus 10 @1, sarkanyfioka 19 ?tundermano:1.4', '~halalfalo 15',
      'troll 2 @1, fejvadasz 19', 'durrfarku 6, sarkanyfioka 24 ?tundermano:1.4 @1', 'dementor 12 @1, halalfalo 19', '~sarkanyfioka 15 ?tundermano:1.4 @1', 'orias 1, vorossapkas 34 @1', 'farkas 24 @1, durrfarku 6',
      'troll 4, sarkanyfioka 32 ?tundermano:1.4 @1', 'halalfalo 29 @1, inferus 13', 'durrfarku 4 x2.5 @1, farkas 24',
      'halalfalo 40, sarkanyfioka 40 ?tundermano:1.4 @1, durrfarku 8, farkas 24, vorossapkas 34 @1, durrfarku 2 x3, troll 1 x2.5 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Sárkányfészkek', icon:'dragon' } });

  L({ id:'L4l3', chapter:'L4', idx:3, name:'A bányasínek', ref:17.2, startGold:370, hpMul:3.8, boss:null,
    story:'A sziklák mélyén régi bányasínek futnak. Időnként egy elszabadult csille száguld végig a hosszú egyenesen, és elsodorja, aki épp a sínen áll. Figyeld a fényt!',
    map:M('dragon', { theme:'dragon', sub:'mine', goal:'dragon', fb:{ theme:'bridge', goal:'castle' }, name:'A bányasínek', decor:['cart', 'crag', 'boulder'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,4],[18,4],[18,10],[24,10]],
      alt:[[[-1,4],[4,4],[4,12],[21,12],[21,10],[24,10]]],
      gimmick:{ kind:'ford', skin:'minecart', seg:[[5,4],[16,4]], every:25, warn:3, push:3, dmg:0.2, label:'Az elszabadult csille', icon:'speed', desc:'A bányacsille időnként végigszáguld a hosszú egyenesen, és elsodorja a támadókat. Figyeld a lámpáját!' } }),
    waves:['halalfalo 22', 'vorossapkas 22 @1', 'sarkanyfioka 19 ?tundermano:1.4, durrfarku 4 @1', 'farkas 21, fejvadasz 13 @1', 'troll 2 @1, halalfalo 16', '~sarkanyfioka 16 ?tundermano:1.4',
      'inferus 12, vorossapkas 30 @1', 'durrfarku 7 @1, farkas 21', 'dementor 12, sarkanyfioka 24 ?tundermano:1.4 @1', '~halalfalo 16 @1', 'orias 1 @1, halalfalo 24', 'troll 4, vorossapkas 38 @1',
      'sarkanyfioka 36 ?tundermano:1.4, durrfarku 8 @1', 'farkas 28 @1, inferus 13', 'halalfalo 13 x2.5, sarkanyfioka 24 ?tundermano:1.4 @1', '~durrfarku 4',
      'halalfalo 44 @1, sarkanyfioka 41 ?tundermano:1.4, durrfarku 8 @1, farkas 28, vorossapkas 36, durrfarku 2 x3 @1, troll 1 x2.5'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'A bányacsille', icon:'speed' } });

  L({ id:'L4l4', chapter:'L4', idx:4, name:'A thesztrálok', ref:17.6, startGold:373, hpMul:3.9, boss:null,
    story:'A szirtek fölött thesztrálok köröznek. Csak az látja őket, aki már látott halált, de most a mi oldalunkon állnak: időnként lecsapnak, és a legerősebb támadót visszaviszik az út elejére.',
    map:M('dragon', { theme:'dragon', sub:'crags', goal:'dragon', fb:{ theme:'bridge', goal:'castle' }, name:'A thesztrálok', decor:['crag', 'pine', 'boulder', 'pine'], decorRate:0.13, decorEdge:0.5,
      pts:[[-1,5],[5,5],[5,11],[11,11],[11,3],[17,3],[17,9],[24,9]],
      alt:[[[-1,13],[8,13],[8,11],[11,11],[11,3],[17,3],[17,9],[24,9]]],
      gimmick:{ kind:'thestrals', seg:[[11,4],[11,10]], every:24, lift:1 } }),
    waves:['halalfalo 20', 'farkas 16 @1', 'sarkanyfioka 22 ?tundermano:1.4, durrfarku 4 @1', 'troll 2, vorossapkas 24 @1', 'dementor 6 @1, dementor 6 @1, halalfalo 16', '~farkas 14',
      'orias 1, sarkanyfioka 22 ?tundermano:1.4 @1', 'durrfarku 6, inferus 12 @1', 'halalfalo 24 @1, fejvadasz 22', '~sarkanyfioka 16 ?tundermano:1.4 @1', 'troll 4 @1, farkas 24', 'orias 1, dementor 14 @1',
      'sarkanyfioka 34 ?tundermano:1.4, durrfarku 8 @1', 'halalfalo 32, vorossapkas 34 @1', 'troll 2 x2, farkas 24 @1', '~halalfalo 16', 'orias 1 x1.3 @1, sarkanyfioka 29 ?tundermano:1.4, inferus 14',
      'halalfalo 46, farkas 27 @1, sarkanyfioka 41 ?tundermano:1.4, durrfarku 8 @1, orias 1 x1.4, troll 2 x2 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Thesztrálok', icon:'bat' } });

  L({ id:'L4l5', chapter:'L4', idx:5, name:'Tűzgolyók a szirteken', ref:18, startGold:376, hpMul:4.0, boss:null,
    story:'Egy megvadult sárkány tűzgolyókat köp a szirtek közé, és a lángok vándorolnak a sziklák között. Égetik a támadókat, de a tornyokat is megbénítják, ha túl közel érnek.',
    map:M('dragon', { theme:'dragon', sub:'crags', goal:'dragon', fb:{ theme:'bridge', goal:'castle' }, name:'Tűzgolyók a szirteken', decor:['crag', 'boulder', 'pine', 'bones'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,8],[4,8],[4,3],[12,3],[12,12],[19,12],[19,6],[24,6]],
      alt:[[[16,-1],[16,6],[19,6],[24,6]]],
      gimmick:{ kind:'fiendfyre', pts:[[8,7],[15,7],[15,10],[8,10]], r:2, speed:0.4, dmg:40, towerStun:2, label:'Vándorló lángok', icon:'flame', desc:'A sárkány lángjai vándorolnak a sziklák között: égetik a támadókat, de a tornyokat is megbénítják.' } }),
    waves:['halalfalo 20', 'sarkanyfioka 16 ?tundermano:1.4 @1', 'inferus 8, vorossapkas 19 @1', 'farkas 21, durrfarku 3 @1', 'troll 2 @1, halalfalo 16', '~sarkanyfioka 14 ?tundermano:1.4 @1',
      'dementor 11, fejvadasz 18 @1', 'durrfarku 7 @1, inferus 11', 'orias 1, sarkanyfioka 23 ?tundermano:1.4 @1', '~halalfalo 16', 'troll 3, farkas 23 @1', 'inferus 14 @1, vorossapkas 33',
      'sarkanyfioka 33 ?tundermano:1.4 @1, durrfarku 7', 'halalfalo 31, dementor 11 @1', 'orias 1 @1, inferus 14, farkas 23', '~durrfarku 5 @1', 'troll 5, sarkanyfioka 28 ?tundermano:1.4 @1, halalfalo 21',
      'halalfalo 42 @1, sarkanyfioka 38 ?tundermano:1.4, durrfarku 8 @1, inferus 16, farkas 23 @1, durrfarku 2 x3, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Vándorló lángok', icon:'flame' } });

  L({ id:'L4l6', chapter:'L4', idx:6, name:'A lávafolyam', ref:18.5, startGold:380, hpMul:4.1, boss:null,
    story:'A völgy alján izzó láva bugyog, az utat forró hamu borítja. A hamuban minden támadó lassabban halad, de a lidércfények is ott rejtőzködnek a legkönnyebben.',
    map:M('dragon', { theme:'dragon', sub:'crags', goal:'dragon', fb:{ theme:'bridge', goal:'castle' }, name:'A lávafolyam', decor:['crag', 'boulder', 'bones'], decorRate:0.1, decorEdge:0.5,
      water:[[8, 6, 3, 3], [14, 5, 3, 3], [20, 6, 3, 3]],
      pts:[[-1,11],[6,11],[6,4],[12,4],[12,10],[18,10],[18,3],[24,3]],
      alt:[[[9,15],[9,10],[12,10],[18,10],[18,3],[24,3]]],
      gimmick:{ kind:'mire', segs:[[[6,5],[6,10]], [[13,10],[17,10]]], slow:0.6, label:'Izzó hamu', icon:'flame', desc:'A forró hamuval borított szakaszokon minden támadó lassabban halad, de a lidércfények ott rejtve maradnak.' } }),
    waves:['halalfalo 22', 'hinkypunk 9 @1', 'sarkanyfioka 22 ?tundermano:1.4, farkas 12 @1', 'durrfarku 5 @1, vorossapkas 27', 'troll 2, hinkypunk 12 @1', '~halalfalo 19',
      'inferus 13 @1, sarkanyfioka 27 ?tundermano:1.4', 'orias 1, farkas 24 @1', 'dementor 13, durrfarku 6 @1', '~hinkypunk 10 @1', 'troll 4 @1, halalfalo 29', 'sarkanyfioka 34 ?tundermano:1.4, hinkypunk 15 @1',
      'durrfarku 8, inferus 15 @1', 'orias 1 @1, vorossapkas 40', 'halalfalo 15 x2.5, farkas 27 @1', '~sarkanyfioka 19 ?tundermano:1.4', 'troll 5 @1, hinkypunk 19, durrfarku 6', '~halalfalo 19 @1',
      'halalfalo 50, sarkanyfioka 42 ?tundermano:1.4 @1, hinkypunk 22, durrfarku 9 @1, orias 1 x1.4, troll 2 x2 @1'].map(W),
    unlocks:{ allies:[], spells:[], wand:'bodza', base:false, expedition:false }, intro:[],
    creature:{ name:'A lávafolyam', icon:'flame' } });

  L({ id:'L4l7', chapter:'L4', idx:7, name:'Kőomlás', ref:19, startGold:385, hpMul:4.2, boss:null,
    story:'A hasadék két partját csak keskeny kőhidak kötik össze. A sárkányok szárnycsapásai köveket görgetnek le a szirtekről: többnyire a támadókra hullanak, de néha egy tornyot is eltalálnak.',
    map:M('dragon', { theme:'dragon', sub:'crags', goal:'dragon', fb:{ theme:'bridge', goal:'castle' }, name:'Kőomlás', decor:['crag', 'pine', 'boulder', 'crag'], decorRate:0.12, decorEdge:0.5,
      chasm:[[9, 0, 2, 15]],
      pts:[[-1,9],[4,9],[4,3],[14,3],[14,11],[20,11],[20,5],[24,5]],
      alt:[[[-1,9],[4,9],[4,12],[14,12],[14,11],[20,11],[20,5],[24,5]]],
      gimmick:{ kind:'peeves', skin:'rockfall', seg:[[15,11],[19,11]], every:18, dmg:40, towerChance:0.15, label:'Kőomlás', icon:'giant', desc:'Kövek zuhannak le a szirtekről az útra: többnyire a támadókat találják el, de néha egy tornyot is megbénítanak.' } }),
    waves:['halalfalo 22', 'sarkanyfioka 18 ?tundermano:1.4 @1', 'troll 2, vorossapkas 20 @1', 'farkas 22 @1, durrfarku 5', 'dementor 6, dementor 6, halalfalo 17 @1', '~sarkanyfioka 17 ?tundermano:1.4',
      'orias 1 @1, inferus 12', 'durrfarku 7, farkas 22 @1', 'troll 4, sarkanyfioka 26 ?tundermano:1.4 @1', '~halalfalo 17 @1', 'orias 1, vorossapkas 36 @1', 'dementor 14 @1, durrfarku 7',
      'halalfalo 33, sarkanyfioka 33 ?tundermano:1.4 @1', 'troll 5 @1, farkas 26', 'orias 1 x1.3, inferus 17 @1', '~durrfarku 5', 'halalfalo 17 x2.5 @1, sarkanyfioka 31 ?tundermano:1.4, durrfarku 7', '~farkas 17 @1',
      'halalfalo 48 @1, sarkanyfioka 41 ?tundermano:1.4, durrfarku 10 @1, farkas 26, orias 1 x1.5 @1, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[],
    creature:{ name:'Kőomlás', icon:'giant' } });

  L({ id:'L4l8', chapter:'L4', idx:8, name:'A Magyar mennydörgő', ref:19.6, startGold:390, hpMul:4.4, boss:'mennydorgo',
    story:'A halálfalók elszabadították a legvadabb sárkányt, a Magyar mennydörgőt. Fekete pikkelyei a legtöbb átkot lepattintják, tüze mindent felperzsel. Fawkes, a főnix időnként lecsap rá, megvakítja, és könnyei erőt adnak a pajzsnak.',
    map:M('dragon', { theme:'dragon', sub:'arena', goal:'dragon', fb:{ theme:'bridge', goal:'castle' }, name:'A Magyar mennydörgő', decor:['stake', 'crag', 'bones', 'brazier'], decorRate:0.12, decorEdge:0.5,
      pts:[[-1,6],[5,6],[5,11],[12,11],[12,3],[18,3],[18,9],[24,9]],
      alt:[[[15,15],[15,9],[18,9],[24,9]], [[-1,13],[9,13],[9,11],[12,11],[12,3],[18,3],[18,9],[24,9]]],
      gimmick:{ kind:'fawkes', every:45, heal:1, blind:3 } }),
    waves:['halalfalo 20', 'sarkanyfioka 16 ?tundermano:1.4 @1', 'durrfarku 4 @2, farkas 14', 'troll 2, vorossapkas 21 @1', 'dementor 6 @2, dementor 5, inferus 8', '~sarkanyfioka 15 ?tundermano:1.4 @1',
      'orias 1 @2, halalfalo 21', 'durrfarku 6, farkas 19 @1', 'troll 3 @2, sarkanyfioka 23 ?tundermano:1.4', '~halalfalo 15 @1', 'orias 1, vorossapkas 33 @2',
      'dementor 13 @1, durrfarku 6 @2', 'halalfalo 30, sarkanyfioka 30 ?tundermano:1.4 @1', 'troll 4 @2, farkas 23', '~durrfarku 4 @1',
      'orias 1 x1.3 @1, inferus 15 @2, halalfalo 21', 'sarkanyfioka 33 ?tundermano:1.4 @2, durrfarku 7, farkas 21 @1', 'troll 2 x2 @1, halalfalo 33 @2, vorossapkas 28', '~sarkanyfioka 17 ?tundermano:1.4 @2',
      '>halalfalo 37 @1, sarkanyfioka 33 ?tundermano:1.4 @2, durrfarku 7, farkas 23 @1, mennydorgo 1 ?orias:4.6 !, sarkanyfioka 21 ?tundermano:1.4 @2, orias 1 x1.4 @1, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:['mennydorgo'],
    hard:{ bosses:[{ k:'orias', hp:1.4 }] },
    legend:{ bosses:[{ k:'orias', hp:1.4 }, { k:'troll', hp:4, name:'Trollvezér' }], withBoss:[{ k:'orias', hp:1.8 }] },
    creature:{ name:'A Magyar mennydörgő', icon:'dragon' } });

  /* ----- Chapter 7: A roxforti csata ----- */
  L({ id:'c7l1', chapter:7, idx:1, name:'A kastély védőbűbájai', ref:21, startGold:420, hpMul:4.0, boss:null,
    story:'Elkezdődött az utolsó éjszaka. A tanárok védőbűbájai kupolaként borulnak a kastélyra, és az első néhány betörőt még visszaverik. Három irányból rohamoznak, a bűbájok nem tartanak örökké.',
    map:M('courtyard', { theme:'courtyard', goal:'hall', name:'A kastély védőbűbájai', decor:['pillar', 'rubble', 'statue', 'rubble'], decorRate:0.14, decorEdge:0.5,
      pts:[[-1,6],[6,6],[6,11],[13,11],[13,4],[19,4],[19,9],[24,9]],
      alt:[[[10,-1],[10,2],[16,2],[16,4],[19,4],[19,9],[24,9]], [[16,15],[16,12],[21,12],[21,9],[24,9]]],
      gimmick:{ kind:'wards', charges:3 } }),
    waves:['halalfalo 18', 'halalfalo 12, dementor 5 @1', 'farkas 14 @2, halalfalo 12', 'akromantula 64 @1, dementor 6', 'halalfalo 24 @2, inferus 12', '~halalfalo 16 @1',
      'troll 4, farkas 21 @2', 'dementor 16 @1, halalfalo 24', 'orias 1, akromantula 76 @2', '~farkas 16 @2', 'halalfalo 16 x2.5 @1, dementor 16',
      'troll 4 @2, inferus 19, farkas 21 @1', 'akromantula 122, halalfalo 30 @1, dementor 16 @2', 'farkas 9 x2.5 @2, orias 1, halalfalo 30', '~halalfalo 21',
      'halalfalo 46, halalfalo 30 @1, farkas 27 @2, dementor 21 @1, akromantula 91, orias 1 x1.5 @2, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:['protegomax'], base:false, expedition:false }, intro:[] });

  L({ id:'c7l2', chapter:7, idx:2, name:'A fedett híd', ref:21.5, startGold:425, hpMul:4.1, boss:null,
    story:'A fedett híd a legrövidebb út a kastélyba, ezért Neville és Seamus robbanóbűbájt rejtett a pillérei közé. Egyszer felrobbanthatod: aki épp rajta van, a mélybe zuhan, a többiek pedig kénytelenek a hosszú kerülőt választani.',
    map:M('bridge', { theme:'bridge', goal:'hall', name:'A fedett híd', decor:['rock', 'rubble', 'pine'], decorRate:0.1, decorEdge:0.4, chasm:[[10, 0, 4, 15]],
      pts:[[-1,4],[17,4],[17,10],[24,10]],
      alt:[[[-1,4],[6,4],[6,12],[20,12],[20,10],[24,10]]],
      gimmick:{ kind:'bridge_blow', bridge:[11,4], path:0, detour:1 } }),
    waves:['halalfalo 18', 'halalfalo 16 @1, dementor 4', 'troll 1, farkas 16', 'akromantula 70 @1, halalfalo 14', 'dementor 16, inferus 13 @1', '~halalfalo 16',
      'orias 1 @1, halalfalo 26', 'farkas 26, dementor 13 @1', 'troll 5 @1, akromantula 81', '~dementor 9 @1', 'halalfalo 16 x2.5, inferus 20 @1',
      'orias 1, farkas 26 @1, dementor 13', 'halalfalo 39 @1, troll 5', 'akromantula 129, dementor 20 @1', '~halalfalo 23 @1', 'halalfalo 16 x2.5 @1, orias 1, farkas 26',
      'halalfalo 48, halalfalo 39 @1, dementor 23, farkas 29 @1, orias 1 x1.5, troll 2 x2 @1'].map(W),
    unlocks:{ allies:['lumpsluck'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c7l3', chapter:7, idx:3, name:'Piertotum Locomotor', ref:22, startGold:390, hpMul:4.2, boss:null,
    story:'McGalagony professzor életre kelti a kastély szobrait és páncéljait: „Piertotum Locomotor!” A kőlovagok és a páncélosok az udvarra vonulnak, és ahol csak tudják, elállják az óriások és a halálfalók útját.',
    map:M('courtyard', { theme:'courtyard', goal:'hall', name:'Piertotum Locomotor', decor:['statue', 'pillar', 'rubble', 'statue'], decorRate:0.14, decorEdge:0.5,
      pts:[[-1,9],[5,9],[5,3],[12,3],[12,11],[18,11],[18,5],[24,5]],
      alt:[[[15,-1],[15,8],[18,8],[18,5],[24,5]]],
      gimmick:{ kind:'armour', at:[[3,9],[12,7],[18,6]], hp:400, every:30 } }),
    waves:['halalfalo 31', 'dementor 13 @1', 'farkas 22, akromantula 46 @1', 'halalfalo 25, inferus 9 @1', 'troll 4, dementor 9', '~halalfalo 16 @1', 'orias 1, akromantula 78',
      'halalfalo 28 @1, farkas 22', 'dementor 19, inferus 16 @1', '~farkas 16', 'troll 4 @1, halalfalo 28', 'akromantula 124, dementor 16 @1',
      'orias 1 @1, farkas 25, inferus 16', 'halalfalo 16 x2.5, dementor 16 @1', '~akromantula 46 @1', 'troll 6, halalfalo 38 @1', 'orias 2, farkas 9 x2.5 @1, dementor 19',
      'halalfalo 46, halalfalo 38 @1, dementor 25, farkas 28 @1, akromantula 109, orias 1 x1.5 @1, troll 2 x2'].map(W),
    unlocks:{ allies:['pomfrey'], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c7l4', chapter:7, idx:4, name:'A Nagyterem', ref:22.5, startGold:395, hpMul:4.3, boss:null,
    story:'A Nagyteremben felborult asztalok között folyik a harc. Hóborc, a kopogószellem most az egyszer a mi oldalunkon áll: hagymagumókat és csilláros szilánkokat zúdít a halálfalókra, bár néha a tornyokat is eltalálja.',
    map:M('hall', { theme:'hall', goal:'hall', name:'A Nagyterem', decor:['table', 'candle', 'banner'], decorRate:0.16, decorEdge:0.6,
      pts:[[-1,5],[5,5],[5,11],[11,11],[11,3],[17,3],[17,11],[21,11],[21,7],[24,7]],
      alt:[[[14,15],[14,8],[17,8],[17,11],[21,11],[21,7],[24,7]]],
      gimmick:{ kind:'peeves', seg:[[11,4],[11,10]], every:16, dmg:60, towerChance:0.1 } }),
    waves:['halalfalo 30', 'mumus 16 @1', 'dementor 12, halalfalo 19', 'farkas 21 @1, hinkypunk 12', 'troll 4, inferus 12 @1', '~halalfalo 16', 'orias 1, mumus 16 @1',
      'halalfalo 30, dementor 16 @1', 'akromantula 91 @1, farkas 21', '~hinkypunk 12 @1', 'troll 4, halalfalo 27 @1', 'dementor 19, inferus 19 @1',
      'orias 1 @1, mumus 19, farkas 24', 'halalfalo 16 x2.5 @1, hinkypunk 19', '~halalfalo 21', 'troll 6 @1, dementor 19, akromantula 91',
      'orias 2 @1, halalfalo 36, farkas 9 x2.5',
      'halalfalo 46, halalfalo 36 @1, mumus 21, dementor 24 @1, farkas 27, orias 1 x1.5 @1, troll 2 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c7l5', chapter:7, idx:5, name:'A viadukt', ref:23, startGold:400, hpMul:4.4, boss:null,
    story:'A kőviadukt háromszor is átível a szakadék fölött, és a halálfalók mindhárom ponton átkelnek. Bimba professzor diákjai a mellvédről mandragórákat hajigálnak a támadók közé: a sikolyuk mindenkit megbénít.',
    map:M('bridge', { theme:'bridge', goal:'hall', name:'A viadukt', decor:['rock', 'rubble', 'pine'], decorRate:0.1, decorEdge:0.4, chasm:[[0, 7, 24, 1]],
      pts:[[-1,4],[6,4],[6,11],[14,11],[14,4],[20,4],[20,11],[24,11]],
      gimmick:{ kind:'mandrakes', spots:[[10,5],[17,9],[3,10]], every:22, r:2, stun:2 } }),
    waves:['halalfalo 30', 'dementor 13', 'farkas 23, halalfalo 13', 'akromantula 89', 'troll 4, inferus 13', '~halalfalo 15', 'orias 1, dementor 13',
      'halalfalo 30, farkas 20', 'akromantula 101, inferus 13', '~dementor 10', 'troll 5, halalfalo 25', 'orias 1, farkas 23, dementor 13', 'halalfalo 15 x2.5, akromantula 76',
      'inferus 20, dementor 18', '~farkas 15', 'troll 5, orias 1, halalfalo 30', 'farkas 10 x2.5, dementor 18, akromantula 101', 'orias 2, halalfalo 38, inferus 15',
      'halalfalo 50, farkas 30, dementor 23, akromantula 127, inferus 18, orias 1 x1.5, troll 4 x2'].map(W),
    unlocks:{ allies:[], spells:[], wand:'gyertyan', base:false, expedition:false }, intro:[] });

  L({ id:'c7l6', chapter:7, idx:6, name:'Óriások a Rengetegből', ref:23.5, startGold:405, hpMul:4.5, boss:null,
    story:'Óriások és Aragog népe tör elő a Tiltott Rengetegből, három irányból. Most a kentaurok is beszállnak a harcba: Firenze ménese a fák közül lövi a támadókat.',
    map:M('courtyard', { theme:'courtyard', goal:'hall', name:'Óriások a Rengetegből', decor:['pine', 'rubble', 'statue', 'pillar'], decorRate:0.14, decorEdge:0.5,
      pts:[[-1,10],[4,10],[4,4],[10,4],[10,11],[16,11],[16,6],[24,6]],
      alt:[[[13,-1],[13,8],[16,8],[16,6],[24,6]], [[20,15],[20,6],[24,6]]],
      gimmick:{ kind:'centaur', seg:[[10,4],[10,11]], every:18, warn:2, dmg:90 } }),
    waves:['akromantula 88', 'halalfalo 24 @1', 'orias 1 @2', 'akromantula 74 @1, farkas 18', 'dementor 15 @2, halalfalo 21', '~akromantula 45 @1', 'orias 1, akromantula 74 @2',
      'troll 4 @1, farkas 24', 'halalfalo 29 @2, dementor 15', '~halalfalo 18 @1', 'orias 1 @1, akromantula 103', 'farkas 27 @2, inferus 18', 'troll 6, dementor 18 @1',
      'akromantula 118 @2, halalfalo 29', '~farkas 18 @2', 'orias 2, akromantula 88 @1, dementor 18', 'halalfalo 18 x2.5 @2, troll 6 @1, farkas 27',
      'akromantula 147, orias 1 @2, dementor 21 @1', '~akromantula 59',
      'akromantula 147, akromantula 103 @1, orias 1 @2, halalfalo 45, farkas 29 @2, dementor 24 @1, orias 1 x1.5, troll 4 x2 @1'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c7l7', chapter:7, idx:7, name:'A Szükség Szobája', ref:24, startGold:410, hpMul:4.6, boss:null,
    story:'A Szükség Szobájában elszabadult az elátkozott tűz: lángoló kígyók és kimérák vándorolnak a rejtett tárgyak hegyei között. Ami a tűzbe kerül, ellenfél és torony egyaránt, megperzselődik.',
    map:M('hall', { theme:'hall', goal:'hall', name:'A Szükség Szobája', decor:['table', 'candle', 'rubble'], decorRate:0.16, decorEdge:0.6,
      pts:[[-1,7],[3,7],[3,11],[9,11],[9,3],[15,3],[15,11],[21,11],[21,6],[24,6]],
      alt:[[[12,15],[12,7],[15,7],[15,11],[21,11],[21,6],[24,6]]],
      gimmick:{ kind:'fiendfyre', pts:[[6,5],[12,5],[12,9],[6,9]], r:2, speed:0.4, dmg:40, towerStun:2 } }),
    waves:['halalfalo 32', 'inferus 13 @1', 'dementor 13, halalfalo 16', 'farkas 23 @1, mumus 13', 'troll 4, akromantula 79 @1', '~halalfalo 16', 'orias 1 @1, inferus 16',
      'halalfalo 32, dementor 16 @1', 'mumus 18, farkas 21', '~inferus 10 @1', 'troll 5, halalfalo 26 @1', 'akromantula 106, dementor 18', 'orias 1 @1, halalfalo 32, inferus 16',
      'farkas 10 x2.5 @1, mumus 18', '~halalfalo 18 @1', 'troll 5 @1, dementor 21, akromantula 93', 'orias 2, halalfalo 40 @1', 'halalfalo 16 x2.5 @1, inferus 21, farkas 26',
      '~dementor 13', 'halalfalo 53, halalfalo 40 @1, inferus 21, dementor 23 @1, farkas 30, orias 1 x1.5 @1, troll 4 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:[] });

  L({ id:'c7l8', chapter:7, idx:8, name:'Voldemort', ref:25, startGold:460, hpMul:4.8, boss:'voldemort',
    story:'Voldemort maga jön, oldalán Naginivel, és amíg a kígyó él, semmi nem sebzi igazán. Bellatrix és Fenrir is előkerül a harc közepén. Sipor vezetésével a Roxfort házimanói konyhakésekkel rohamoznak: ez az utolsó védvonal.',
    map:M('courtyard', { theme:'courtyard', goal:'hall', name:'Voldemort', decor:['pillar', 'rubble', 'statue', 'rubble'], decorRate:0.14, decorEdge:0.5,
      pts:[[-1,8],[5,8],[5,3],[11,3],[11,11],[17,11],[17,5],[24,5]],
      alt:[[[14,-1],[14,8],[17,8],[17,5],[24,5]], [[-1,12],[9,12],[9,11],[11,11],[17,11],[17,5],[24,5]]],
      gimmick:{ kind:'elves', every:35, n:4, dur:8 } }),
    waves:['halalfalo 18', 'dementor 5 @1, halalfalo 10', 'farkas 16 @2, halalfalo 12', 'akromantula 70 @1, inferus 10', 'troll 3 @2, dementor 6, dementor 5 @1', '~halalfalo 15 @1',
      'orias 1, halalfalo 26 @2', 'dementor 6 @1, dementor 6, dementor 5 @2, farkas 21', 'bellatrix 1, halalfalo 26 @1', '~farkas 15 @2', 'troll 5 @1, akromantula 101',
      'orias 1 @2, dementor 17, inferus 15 @1', 'halalfalo 15 x2.5, farkas 26 @2', 'fenrir 1, farkas 26 @1, dementor 15', '~halalfalo 21 @2',
      'orias 2 @1, halalfalo 38, akromantula 101 @2', 'troll 6, dementor 23 @1, inferus 17 @2', 'halalfalo 15 x2.5 @1, orias 1, farkas 28 @2', '~dementor 15 @1',
      '>halalfalo 38 @1, dementor 23 @2, farkas 26, nagini 1, halalfalo 17 x2.5 @2, voldemort 1 x0.8 !, orias 1 x1.5 @1, troll 4 x2'].map(W),
    unlocks:{ allies:[], spells:[], base:false, expedition:false }, intro:['nagini', 'voldemort'],
    hard:{ bosses:[{ k:'bellatrix' }] },
    legend:{ bosses:[{ k:'bellatrix' }, { k:'fenrir' }], withBoss:[{ k:'bellatrix', hp:1.3 }] } });

  /* ----- fallbacks (see FALLBACKS at the top): getters resolve the wanted feature or its stand-in on every read ----- */
  const hasEnemy = k => typeof ENEMIES !== 'undefined' && !!ENEMIES[k];
  const hasGimmick = k => typeof GM_KINDS !== 'undefined' && !!GM_KINDS.has && GM_KINDS.has(k);
  const artReady = () => typeof ART2 !== 'undefined' && !!ART2.ready && ART2.ready();
  const def = (o, key, get) => Object.defineProperty(o, key, { get, enumerable:true, configurable:true });
  function wireFoe(o) {
    if (!o || !o.fb || o.want) return;
    const want = o.k, xh = +o.hp > 0 ? +o.hp : 1, nm = o.name;
    o.want = want;
    def(o, 'k', () => (hasEnemy(want) ? want : o.fb));
    def(o, 'hp', () => xh * (hasEnemy(want) ? 1 : (+o.fbHp || 1)));
    def(o, 'name', () => (nm || (hasEnemy(want) ? undefined : (ENEMY[want] && ENEMY[want].name) || undefined)));
  }
  function wireMap(m) {
    if (m.fb && !m.themeWant) {
      const tw = m.theme, gw = m.goal;
      m.themeWant = tw; m.goalWant = gw;
      def(m, 'theme', () => (artReady() && ART2.hasTheme(tw) ? tw : m.fb.theme));
      def(m, 'goal', () => (artReady() && gw && ART2.hasGoal(gw) ? gw : m.fb.goal));
    }
    const gm = m.gimmick;
    if (gm && gm.kfb && !gm.kWant) { const kw = gm.k; gm.kWant = kw; def(gm, 'k', () => (hasEnemy(kw) ? kw : gm.kfb)); }
    if (gm && gm.fallback) { def(m, 'gimmick', () => (hasGimmick(gm.kind) ? gm : gm.fallback)); m.gimmickWant = gm; }
  }
  for (const l of LV) {
    for (const w of l.waves) for (const g of w.groups) wireFoe(g);
    for (const o of [l.hard, l.legend]) if (o) for (const b of (o.bosses || []).concat(o.withBoss || [])) wireFoe(b);
    if (l.map) wireMap(l.map);
  }
  for (const ch of CHAPTERS) for (const b of ch.midBosses || []) wireFoe(b);

  /* ----- Normál balance (user 2026-12-04: "Legyen nehezebb") -----
   * hpTune of every level = [first, last, special, boss] (index.html levelWaves, Normál and harder, not Könnyű): the
   * hp of the plain enemies rises linearly from the first-wave to the last-wave factor; the fast runners and the
   * dementors get the `special` share of that extra; bosses the flat `boss` factor. HP_TUNE gives the last-wave factor
   * per level (idx 1..8); the first wave gets 1 + 25% of the extra, and in chapters 6-7 it starts below the written
   * waves (FIRST_LOW), so a new player is not crushed by the early waves and the later waves carry the difficulty.
   * SPECIAL: the share per chapter (low in chapters 1-3 and L1, where the side entrances and the dementors already
   * decide a casual player's result). BOSS: the boss factor of single boss levels (above 1 where the mid bot killed
   * the boss with ease; c3l8 below 1, where the casual bot lost Bellatrix and the closing dementors). A level may set
   * its own hpTune. Chapter 3 also got per-level wave edits for the casual bot (c3l5: fewer runners on the short side
   * path; c3l5-c3l8: a quarter fewer dementors, c3l8's dementors on the main path). Tuned with the QA bots on chain snapshots (SPEC-v20.md "Normál balance"): the mid bot (6 allies up to
   * rank 3, no spells) keeps 3 stars on about 3 in 5 levels, the chapter bosses and the late levels of a chapter
   * cost it shield; the casual bot still wins chapters 1-3 and L1. */
  // 2026-12-04 (user: one maxed ally cleared the early levels): c1l3-c1l8 and c2l1-c2l3 raised. Solo bot (one ally
  // at rank 4, chain snapshots, all 26 allies): before, nearly every ally won chapter 1 alone (c1l3: 24 of 26 with
  // 3 stars); now one ally costs shield or loses there, while the mid bot keeps 3 stars on most of them. c1l3 needs
  // the big factor: its two roads merge right before the goal, so one ally there overkills everything up to about 4.5x.
  const HP_TUNE = {
    1:[1, 1, 4.8, 2.1, 2.4, 2.7, 2.9, 2.3],
    L1:[2.2, 2.4, 2.4, 4.0, 2.6, 3.6, 3.0, 2.6],
    2:[5.0, 5.2, 4.4, 3.5, 5.0, 9.0, 9.0, 3.5],
    L2:[3.5, 3.7, 6.5, 5.5, 6.0, 8.0, 11, 5.2],
    3:[4.0, 4.2, 4.4, 4.6, 2.6, 2.6, 4.0, 3.0],
    L3:[3.9, 4.0, 6.0, 5.5, 6.0, 11, 8.3, 10.5],
    4:[3.2, 3.4, 3.7, 5.0, 5.8, 7.3, 5.3, 7.0],
    5:[3.4, 3.2, 3.7, 3.5, 6.0, 6.5, 2.9, 2.4],
    L4:[3.4, 3.2, 2.2, 3.2, 5.3, 4.9, 4.1, 2.4],
    6:[3.2, 3.4, 3.5, 6.5, 8.5, 6.5, 7.8, 3.6],
    7:[3.2, 2.8, 3.5, 7.0, 5.5, 4.8, 5.8, 2.4],
  };
  const SPECIAL = { 1:0, L1:0, 2:0, 3:0, L2:0.5, L3:0.5, 4:0.6, 5:0.6, L4:0.6, 6:0.8, 7:0.8 };
  // per-level share: c1l3 is mostly Vörössapkások (fast) and dementors, which a chapter share of 0 left untouched
  const SPECIAL_LV = { c1l3:0.6 };
  // c1l8 1.5 -> 1.0 (2026-12-04): every bot lost exactly the 9 shields of a Fenrir leak, so a full defence scored like
  // one ally; at 1.0 the mid bot kills him (3 stars) and no single ally does
  const BOSS = { c1l8:1.0, L1l8:2.0, L2l8:1.3, c3l8:0.7, L3l8:2.6, c4l8:2.6 };
  // first-wave factor by chapter or by level id (c1l3: one ally is weakest in the first waves, the tune bites there)
  const FIRST_LOW = { 6:0.85, 7:0.85, c1l3:3.5 };
  // Enemy speed of the later chapters (LevelDef.spdTune, Normál and harder): a little more pressure on the cover and
  // shorter levels than the same difficulty from hp alone (bot check: hp alone made some late levels twice as long).
  const SPEED = { L2:1.1, L3:1.1, 4:1.12, 5:1.12, L4:1.12, 6:1.12, 7:1.12 };
  for (const l of LV) {
    if (SPEED[l.chapter] && !(l.spdTune > 0)) l.spdTune = SPEED[l.chapter];
    const row = HP_TUNE[l.chapter], b = row && row[(l.idx | 0) - 1];
    if (l.hpTune || !(b > 0)) continue;
    const a = FIRST_LOW[l.id] || FIRST_LOW[l.chapter] || Math.round((1 + (b - 1) * 0.25) * 100) / 100;
    if (b !== 1 || BOSS[l.id]) l.hpTune = [a, b, SPECIAL_LV[l.id] != null ? SPECIAL_LV[l.id] : SPECIAL[l.chapter] || 0, BOSS[l.id] || 1];
  }
  const LEVELS = {};
  for (const l of LV) LEVELS[l.id] = l;
  for (const ch of CHAPTERS) ch.levels = LV.filter(l => l.chapter === ch.id).map(l => l.id);
  for (const ch of CHAPTERS) ch.planned = ch.levels.length || (ch.kind === 'legendary' ? 8 : 8);
  const chapterById = id => CHAPTERS.find(c => String(c.id) === String(id)) || null;
  const EXPEDITION_AFTER = 'c2l8'; // the chapter 2 boss (Antonin Dolohov)

  /* ================= save ================= */
  function fresh() { return { v:VERSION, stars:{}, dw:{}, diff:'normal', ch:{}, rec:{}, hero:{ lv:1, xp:0, sk:{}, sp:0 }, loadout:[], seen:{}, sel:null, tab:1, wand:null }; }
  let state = fresh();
  function load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
    state = fresh();
    if (!d || typeof d !== 'object') return;
    if (d.stars && typeof d.stars === 'object') for (const k in d.stars) { const n = Math.floor(+d.stars[k]); if (LEVELS[k] && n > 0) state.stars[k] = Math.min(3, n); }
    // dw: best result per difficulty { konnyu:1, normal:0..3, nehez:0..3, legendas:0..3 }; older saves only had stars (Normál)
    if (d.dw && typeof d.dw === 'object') for (const k in d.dw) if (LEVELS[k] && d.dw[k] && typeof d.dw[k] === 'object') {
      const o = {}; for (const dk of DIFF_KEYS) { const n = Math.floor(+d.dw[k][dk]); if (n > 0) o[dk] = Math.min(dk === 'konnyu' ? 1 : 3, n); }
      state.dw[k] = o;
    }
    for (const k in state.stars) { const o = state.dw[k] || (state.dw[k] = {}); if (!(o.normal || o.nehez || o.legendas)) o.normal = state.stars[k]; }
    for (const k in state.dw) state.stars[k] = bestOf(state.dw[k]);
    for (const k in state.stars) if (!state.stars[k]) delete state.stars[k];
    if (DIFFS[d.diff]) state.diff = d.diff;
    if (d.ch && typeof d.ch === 'object') for (const k in d.ch) if (LEVELS[k] && d.ch[k] && typeof d.ch[k] === 'object') state.ch[k] = Object.assign({}, d.ch[k]);
    if (d.rec && typeof d.rec === 'object') state.rec = d.rec;
    if (d.hero && typeof d.hero === 'object') state.hero = cleanHero(d.hero);
    if (Array.isArray(d.loadout)) state.loadout = d.loadout.filter(k => ALLY[k]);
    if (d.seen && typeof d.seen === 'object') state.seen = d.seen;
    if (typeof d.sel === 'string' && LEVELS[d.sel]) state.sel = d.sel;
    if (d.tab != null && chapterById(d.tab)) state.tab = d.tab;
    if (typeof d.wand === 'string' && WANDS[d.wand]) state.wand = d.wand; // v2.0, optional
  }
  function bestOf(o) { return Math.max(o.normal || 0, o.nehez || 0, o.legendas || 0); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage full or unavailable */ } }
  function cleanHero(h) {
    const o = { lv:Math.max(1, Math.min(HERO_CAP, Math.floor(+h.lv) || 1)), xp:Math.max(0, +h.xp || 0), sk:{}, sp:Math.max(0, Math.floor(+h.sp) || 0) };
    if (h.sk && typeof h.sk === 'object') for (const k in h.sk) { const v = +h.sk[k]; if (isFinite(v) && v > 0) o.sk[k] = v; }
    for (const k in h) if (!(k in o) && h[k] != null && typeof h[k] !== 'function') { try { o[k] = JSON.parse(JSON.stringify(h[k])); } catch (e) { /* skip */ } }
    return o;
  }
  load();

  /* ================= progress queries ================= */
  const stars = id => state.stars[id] || 0;
  const dwOf = id => state.dw[id] || {};
  // a win on any difficulty (Könnyű too) opens the way forward
  const won = id => stars(id) > 0 || !!dwOf(id).konnyu;
  const levelBadges = id => ({ laurel:!!dwOf(id).nehez, seal:!!dwOf(id).legendas, easy:!!dwOf(id).konnyu });
  const badgeStars = id => (dwOf(id).nehez ? DIFFS.nehez.extraStars : 0) + (dwOf(id).legendas ? DIFFS.legendas.extraStars : 0);
  // Könnyű / Normál: whenever the level is open; Nehéz after a win on Normál (or harder); Legendás after a win on Nehéz
  function diffUnlocked(id, diff) {
    if (!levelUnlocked(id) || !DIFFS[diff]) return false;
    const o = dwOf(id);
    if (diff === 'nehez') return !!(o.normal || o.nehez || o.legendas);
    if (diff === 'legendas') return !!(o.nehez || o.legendas);
    return true;
  }
  function diffLockText(id, diff) {
    if (diffUnlocked(id, diff)) return '';
    if (!levelUnlocked(id)) return 'A pálya még zárva van.';
    return diff === 'nehez' ? 'Nyerd meg a pályát Normál fokozaton.' : diff === 'legendas' ? 'Nyerd meg a pályát Nehéz fokozaton.' : '';
  }
  // Generated wave count of a level on a difficulty (the engine builds the extra waves)
  function waveCount(id, diff) {
    const lv = LEVELS[id], D = DIFFS[diff] || DIFFS.normal; if (!lv) return 0;
    return Math.max(lv.waves.length, Math.min(D.waveCap, Math.round(lv.waves.length * D.waveMul)));
  }
  // Bosses the engine adds on a difficulty: { mid:[{ k, hp?, name? }], withBoss:[...] } (mid-boss waves at about 1/3
  // and 2/3; withBoss joins the chapter boss on boss levels). Level overrides: hard:{ bosses, withBoss } (Nehéz),
  // legend:{ bosses, withBoss } (Legendás); otherwise the chapter's midBosses, skipping the level's own boss and
  // entries whose minIdx is above the level index.
  function bossesFor(id, diff) {
    const lv = LEVELS[id], D = DIFFS[diff] || DIFFS.normal, out = { mid:[], withBoss:[] };
    if (!lv || !(D.bosses || D.withBoss)) return out;
    const ov = diff === 'nehez' ? lv.hard : diff === 'legendas' ? lv.legend : null;
    const ch = chapterById(lv.chapter) || {};
    const pool = (ch.midBosses || []).filter(b => !(b.minIdx > lv.idx) && b.k !== lv.boss).map(b => { const o = Object.assign({}, b); delete o.minIdx; return o; });
    const fill = (n, list) => { const r = []; for (let i = 0; i < n && list.length; i++) r.push(Object.assign({}, list[i % list.length])); return r; };
    out.mid = ov && ov.bosses ? ov.bosses.map(b => Object.assign({}, b)) : fill(D.bosses, pool);
    if (lv.boss) out.withBoss = ov && ov.withBoss ? ov.withBoss.map(b => Object.assign({}, b)) : fill(D.withBoss, pool.slice().reverse());
    return out;
  }
  function chapterUnlocked(id) {
    const ch = chapterById(id);
    if (!ch || !ch.ready) return false;
    if (typeof window !== 'undefined' && window.CAMPAIGN_OPEN_ALL) return true; // test pages only
    if (ch.kind === 'legendary') { const m = chapterById(ch.unlockAfter); return !!(m && m.levels.length && won(m.levels[m.levels.length - 1])); }
    if (ch.n === 1) return true;
    const prev = chapterById(ch.n - 1);
    return !!(prev && prev.levels.length && won(prev.levels[prev.levels.length - 1]));
  }
  function levelUnlocked(id) {
    const lv = LEVELS[id]; if (!lv) return false;
    if (!chapterUnlocked(lv.chapter)) return false;
    if (lv.idx === 1) return true;
    const ch = chapterById(lv.chapter), prev = ch.levels[ch.levels.indexOf(id) - 1];
    return !!prev && won(prev);
  }
  // Everything that is available now: allies, spells, base (from playable levels), chapters, expedition
  function avail() {
    const a = { allies:[], spells:[], base:false, wands:[] };
    for (const l of LV) {
      if (!levelUnlocked(l.id)) continue;
      const u = l.unlocks || {};
      for (const k of u.allies || []) if (!a.allies.includes(k)) a.allies.push(k);
      for (const k of u.spells || []) if (!a.spells.includes(k)) a.spells.push(k);
      if (u.wand && WANDS[u.wand] && !a.wands.includes(u.wand)) a.wands.push(u.wand);
      if (u.base) a.base = true;
    }
    return a;
  }
  function isUnlocked(what) {
    what = String(what || '');
    if (what === 'base') return avail().base;
    if (what === 'expedition') return won(EXPEDITION_AFTER);
    if (what.indexOf('chapter:') === 0) return chapterUnlocked(what.slice(8));
    if (what.indexOf('level:') === 0) return levelUnlocked(what.slice(6));
    return false;
  }
  const unlockedAllies = () => avail().allies;
  const unlockedSpells = () => avail().spells;
  function loadoutSlots() {
    let b = 0;
    try { if (typeof BASE !== 'undefined' && BASE.val) b = Math.floor(+BASE.val('loadout') || 0); } catch (e) { b = 0; }
    return Math.max(1, Math.min(MAX_SLOTS, BASE_SLOTS + b));
  }
  const chStars = id => (state.ch[id] ? CH_MODES.filter(m => state.ch[id][m]).length : 0);
  function totalStars() { let s = 0; for (const id in LEVELS) s += stars(id) + badgeStars(id) + chStars(id); return s; }
  // Stars of the levels that exist now: 3 + laurel 1 + seal 2 each (+2 per level once the challenges are on)
  function maxStars() { let s = 0; for (const ch of CHAPTERS) if (ch.ready) s += ch.levels.length * (3 + DIFF_EXTRA + (CHALLENGES ? CH_MODES.length : 0)); return s; }
  function chapterStars(id) {
    const ch = chapterById(id); if (!ch) return { got:0, max:0 };
    let got = 0; for (const l of ch.levels) got += stars(l) + badgeStars(l) + chStars(l);
    return { got, max:ch.levels.length * (3 + DIFF_EXTRA + (CHALLENGES ? CH_MODES.length : 0)) };
  }
  function next(id) {
    const lv = LEVELS[id]; if (!lv) return null;
    const ch = chapterById(lv.chapter), i = ch.levels.indexOf(id);
    if (i >= 0 && i < ch.levels.length - 1) return ch.levels[i + 1];
    if (ch.kind === 'main') { const n = chapterById(ch.n + 1); if (n && n.ready && n.levels.length) return n.levels[0]; }
    return null;
  }
  const chapterOf = id => (LEVELS[id] ? chapterById(LEVELS[id].chapter) : null);
  // Star rule: win with shield >= 90 % of max -> 3, >= 30 % -> 2, else 1 (with 20: 18 and 6)
  function starsFor(shield, shieldMax) {
    const mx = Math.max(1, +shieldMax || 20), s = Math.max(0, +shield || 0);
    return s >= Math.ceil(mx * 0.9) ? 3 : s >= Math.ceil(mx * 0.3) ? 2 : 1;
  }

  /* ================= result ================= */
  function matKeys() {
    try { if (typeof BASE !== 'undefined' && Array.isArray(BASE.MATS) && BASE.MATS.length >= 3) return BASE.MATS.slice(0, 3); } catch (e) { /* default */ }
    return ['unikornis', 'sarkany', 'fonix'];
  }
  function unlockName(kind, key) {
    if (kind === 'ally') return allyInfo(key).name;
    if (kind === 'spell') return spellInfo(key).name;
    if (kind === 'base') return 'A bázis';
    if (kind === 'expedition') return 'Expedíció';
    if (kind === 'chapter') { const c = chapterById(key); return c ? (c.kind === 'legendary' ? 'Legendás lények: ' : c.n + '. fejezet: ') + c.name : String(key); }
    if (kind === 'level') return LEVELS[key] ? LEVELS[key].name : String(key);
    if (kind === 'wand') return WANDS[key] ? WANDS[key].name : String(key);
    return String(key);
  }
  /* result(levelId, mode, { win, shield, shieldMax, diff })
   * -> { stars, best, newStars, firstClear, diff, laurel, seal, card, unlocks, mats }
   * stars: 1-3 on Normál or harder (0 on Könnyű); best: best stars of the level; newStars: everything newly paid
   * (star improvement + the laurel's / seal's extra stars); laurel / seal: earned now; card: 'rare' on the first
   * Legendás win (the engine / PROG grants it). */
  function result(levelId, mode, res) {
    const lv = LEVELS[levelId];
    res = res || {}; mode = mode || 'normal';
    const diff = DIFFS[res.diff] ? res.diff : 'normal', D = DIFFS[diff];
    const out = { stars:0, best:stars(levelId), newStars:0, firstClear:false, diff, laurel:false, seal:false, card:null, unlocks:[], mats:{} };
    if (!lv) return out;
    const r = state.rec[levelId] || (state.rec[levelId] = { tries:0, wins:0, bestShield:0 });
    r.tries++;
    const before = avail(), chBefore = CHAPTERS.filter(c => chapterUnlocked(c.id)).map(c => c.id), lvBefore = LV.filter(l => levelUnlocked(l.id)).map(l => l.id);
    const expBefore = isUnlocked('expedition');
    if (res.win) {
      r.wins++;
      if (diff !== 'konnyu') r.bestShield = Math.max(r.bestShield || 0, Math.floor(+res.shield || 0));
      const prev = stars(levelId), o = state.dw[levelId] || (state.dw[levelId] = {});
      out.firstClear = !won(levelId);
      if (mode !== 'normal' && CH_MODES.includes(mode)) {
        // challenge (phase 2): +1 star the first time
        const c = state.ch[levelId] || (state.ch[levelId] = {});
        if (!c[mode]) { c[mode] = 1; out.newStars = 1; }
        out.stars = 1; out.best = prev;
      } else if (!D.stars) {
        o[diff] = 1;
      } else {
        out.stars = starsFor(res.shield, res.shieldMax || D.shield);
        if (diff === 'nehez' && !o.nehez) { out.laurel = true; out.newStars += D.extraStars; }
        if (diff === 'legendas' && !o.legendas) { out.seal = true; out.newStars += D.extraStars; out.card = D.card; }
        o[diff] = Math.max(o[diff] || 0, out.stars);
        out.best = bestOf(o);
        out.newStars += out.best - prev;
        state.stars[levelId] = out.best;
      }
      // materials: a first clear pays well (Könnyű: half), new stars a little more, replays a token amount;
      // Nehéz and Legendás wins pay double (matMul)
      const [m0, m1, m2] = matKeys(), big = !!lv.boss, leg = lv.chapter && String(lv.chapter)[0] === 'L';
      const m = {}; m[m0] = 0; m[m1] = 0; m[m2] = 0;
      // v2.0: főnixtoll for the base (its upgrades need 32): a main boss pays 2, a legendary boss 3, the legendary levels 4 and 7 one each
      if (out.firstClear) {
        m[m0] += 4 + Math.ceil(lv.idx / 2) + (leg ? 2 : 0); if (lv.idx >= 4 || leg) m[m1] += 1;
        if (big) { m[m1] += 2; m[m2] += leg ? 3 : 2; }
        if (leg && (lv.idx === 4 || lv.idx === 7)) m[m2] += 1;
      }
      else m[m0] += 1;
      m[m0] += out.newStars; if (out.best === 3 && out.newStars) m[m1] += 1; if (out.seal) m[m2] += 1;
      if (diff === 'konnyu' && out.firstClear) for (const k in m) m[k] = Math.ceil(m[k] / 2);
      for (const k in m) m[k] *= D.matMul;
      // v2.1 base hooks: Lump Klub (bájitallabor L3) +50 % on boss levels; Posta branch A +1 unikornisszőr per won level
      const bv = k => { try { return typeof BASE !== 'undefined' && BASE.val ? +BASE.val(k) || 0 : 0; } catch (e) { return 0; } };
      if (big && bv('slug_club') > 0) for (const k in m) m[k] = Math.ceil(m[k] * 1.5);
      m[m0] += Math.max(0, Math.round(bv('level_mats')));
      for (const k in m) if (m[k] > 0) out.mats[k] = m[k];
      // unlocks: newly playable levels bring their allies/spells/base; chapter and expedition flags; the badges
      const after = avail();
      for (const k of after.allies) if (!before.allies.includes(k)) out.unlocks.push({ kind:'ally', key:k, name:unlockName('ally', k) });
      for (const k of after.spells) if (!before.spells.includes(k)) out.unlocks.push({ kind:'spell', key:k, name:unlockName('spell', k) });
      for (const k of after.wands) if (!before.wands.includes(k)) out.unlocks.push({ kind:'wand', key:k, name:unlockName('wand', k) });
      if (after.base && !before.base) out.unlocks.push({ kind:'base', key:'base', name:unlockName('base') });
      for (const c of CHAPTERS) if (chapterUnlocked(c.id) && !chBefore.includes(c.id)) out.unlocks.push({ kind:'chapter', key:c.id, name:unlockName('chapter', c.id) });
      if (isUnlocked('expedition') && !expBefore) out.unlocks.push({ kind:'expedition', key:'expedition', name:unlockName('expedition') });
      for (const l of LV) if (levelUnlocked(l.id) && !lvBefore.includes(l.id)) out.unlocks.push({ kind:'level', key:l.id, name:unlockName('level', l.id) });
      if (out.laurel) out.unlocks.push({ kind:'laurel', key:levelId, name:'Babérkoszorú' });
      if (out.seal) out.unlocks.push({ kind:'seal', key:levelId, name:'Sötét Jegy pecsét' });
      // the world map selects the next level after a first clear
      const nx = next(levelId);
      if (out.firstClear && nx && levelUnlocked(nx)) { state.sel = nx; state.tab = LEVELS[nx].chapter; }
    }
    save();
    if (out.newStars > 0) { try { if (typeof META !== 'undefined' && META.award) META.award(out.newStars); } catch (e) { /* ignore */ } }
    if (Object.keys(out.mats).length) { try { if (typeof BASE !== 'undefined' && BASE.addMats) BASE.addMats(out.mats); } catch (e) { /* ignore */ } }
    return out;
  }

  /* ================= hero, loadout, misc ================= */
  const hero = () => cleanHero(state.hero);
  function saveHero(h) { if (h && typeof h === 'object') { state.hero = cleanHero(h); save(); } return hero(); }
  const lastLoadout = () => state.loadout.filter(k => unlockedAllies().includes(k)).slice(0, loadoutSlots());
  function setLoadout(keys) { state.loadout = (keys || []).filter(k => ALLY[k]); save(); }
  function setSel(id, tab) { if (id && LEVELS[id]) state.sel = id; if (tab != null && chapterById(tab)) state.tab = tab; save(); }
  const isSeen = k => !!state.seen[k];
  function markSeen(k) { if (!state.seen[k]) { state.seen[k] = 1; save(); } }
  const lastDiff = () => state.diff;
  // v2.0 hero wands: the unlocked ones (unlock order), the chosen one (null = the starting wand) and the setter
  const wands = () => avail().wands;
  const wand = () => (state.wand && wands().includes(state.wand) ? state.wand : null);
  function setWand(id) { const v = id && WANDS[id] && wands().includes(id) ? id : null; if (state.wand !== v) { state.wand = v; save(); } return wand(); }
  const wandInfo = id => (WANDS[id] ? Object.assign({ key:id }, WANDS[id]) : null);
  function setDiff(d) { if (DIFFS[d] && state.diff !== d) { state.diff = d; save(); } }
  function reset() { state = fresh(); save(); }
  // Tests: set the stars of a level directly (tools/campaign-test.html)
  function debugSet(id, n, diff) {
    if (!LEVELS[id]) return;
    const o = state.dw[id] || (state.dw[id] = {}), d = DIFFS[diff] ? diff : 'normal';
    if (n > 0) o[d] = d === 'konnyu' ? 1 : Math.min(3, n); else delete o[d];
    const b = bestOf(o); if (b) state.stars[id] = b; else delete state.stars[id];
    save();
  }

  function show(hostEl, opts) {
    if (typeof CAMPAIGNUI === 'undefined' || !CAMPAIGNUI.mount) { try { console.error('CAMPAIGN.show: js/campaign-ui.js is missing'); } catch (e) { /* ignore */ } return null; }
    return CAMPAIGNUI.mount(hostEl, opts || {});
  }

  return {
    KEY, VERSION, CHAPTERS, LEVELS, ALLY, SPELL, ENEMY, HERO_CAP, CHALLENGES, DIFFS, DIFF_KEYS, PROG_DAMP,
    GIMMICK_INFO, gimmickInfo, diffUnlocked, diffLockText, levelBadges, waveCount, bossesFor, lastDiff, setDiff, diffStars:id => Object.assign({}, dwOf(id)),
    show, result, unlockedAllies, unlockedSpells, isUnlocked, loadoutSlots, hero, saveHero, totalStars, maxStars, stars,
    levelUnlocked, chapterUnlocked, chapterById, chapterOf, chapterStars, next, starsFor, allyInfo, enemyInfo, spellInfo,
    lastLoadout, setLoadout, setSel, sel:() => state.sel, tab:() => state.tab, isSeen, markSeen, record:id => Object.assign({}, state.rec[id] || {}),
    reset, debugSet, reload:load, W, WANDS, WAND_KEYS, wands, wand, setWand, wandInfo,
  };
})();
