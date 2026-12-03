'use strict';
/*
 * PROG — long-term progress for "Roxfort védelmében" v1.5 (SPEC-v15.md, package B):
 * Chocolate Frog cards (collection, sets with small permanent bonuses), feats that unlock the new relics,
 * short letters between runs, the notice popups and the album screen.
 *
 * Storage: its own localStorage key (window.PROG_KEY || 'roxfort-v2-prog', v2.0 fresh start). Missing or corrupt
 * data falls back to defaults; every field is optional. Rewards (v2.0, house points are gone): feats pay stars of the
 * tree through META.award, duplicate cards pay materials of the base through BASE.addMats (a star without BASE).
 *
 * API (the game calls everything guarded with typeof PROG !== 'undefined'):
 *   PROG.event(name, data)            run_start / battle_win / battle_loss / run_end / asc_unlock; never throws
 *   PROG.hasNotices()                 -> boolean
 *   PROG.showNotices(hostEl, onDone)  queued notices one by one (card drop, feat, letter); more than 3 queued: one
 *                                     summary dialog (v2.1); onDone after the last / after the summary is dismissed
 *   PROG.showAlbum(hostEl, onClose)   album: Kártyák | Teljesítmények | Levelek
 *   PROG.relicUnlocked(key)           false only for a feat relic whose feat is not done yet
 *   PROG.relicLockText(key)           the unlocking feat ('' if unlocked)
 *   PROG.isNew(kind, key) / PROG.markSeen(kind, key)   "ÚJ" badges (kinds 'relic', 'card')
 *   PROG.mod(key)                     small permanent bonuses of the completed card sets (META.mod key names)
 *   PROG.cardCount()                  -> { owned, total }
 *   PROG.houseWins()                  -> { gr, ho, hu, ma }
 *
 * Layers are mounted on document.body (position:fixed, above the HUD bar) and take the CSS zoom of hostEl's
 * ancestors (#app), so they match the game's scale on a big PC window; on a phone (html.mobile) they use zoom 1.
 * Card art is drawn once per card on a canvas and cached as a data URL; nothing runs per frame.
 */
const PROG = (() => {
  const KEY = (typeof window !== 'undefined' && window.PROG_KEY) || 'roxfort-v2-prog';
  const HOUSES = ['gr', 'ho', 'hu', 'ma'];
  const ACT_FLOORS = 6;

  /* ================= data ================= */
  const RARITY = {
    k:{ name:'Közönséges', col:'#d2b07a', col2:'#6a4a24', gems:1 },
    r:{ name:'Ritka', col:'#9cc8ff', col2:'#2a4a8a', gems:2 },
    l:{ name:'Legendás', col:'#ffd760', col2:'#9a6a10', gems:3 },
  };
  // Sets: completing one gives a small permanent bonus (summed by PROG.mod). All five together stay well below one
  // keystone star of the skill tree (e.g. "Griffendél vakmerősége": +15 % damage, +30 % crit damage).
  const SETS = [
    { id:'alapitok', name:'Az alapítók', icon:'sorting_hat', col:'#b8862a', fx:{ max_hp:1 }, fxText:'+1 maximális pajzs' },
    { id:'okori', name:'Ókori varázslók', icon:'scroll', col:'#7a5ab8', fx:{ dmg_all:0.02 }, fxText:'+2% sebzés minden szövetségesnek' },
    { id:'gyogyitok', name:'Gyógyítók és alkimisták', icon:'cauldron', col:'#3a9a6a', fx:{ start_ve:8 }, fxText:'+8 kezdő varázserő' },
    { id:'kviddics', name:'Kviddics és kalandorok', icon:'snitch', col:'#c8502a', fx:{ range_all:0.02 }, fxText:'+2% hatótáv minden szövetségesnek' },
    { id:'feltalalok', name:'Különcök és feltalálók', icon:'hammer', col:'#2a7aa8', fx:{ start_gold:15 }, fxText:'+15 kezdő galleon' },
  ];
  const setById = Object.fromEntries(SETS.map(s => [s.id, s]));
  // Canon Chocolate Frog card figures. look: h = pointed hat, b = beard, w = long hair. Texts are our own.
  const CARDS = [
    { id:'griffendel', set:'alapitok', r:'r', name:'Griffendél Godrik', icon:'lion', look:'b', text:'A bátrak házának alapítója. A kardja ma is előkerül, ha egy igaz griffendéles bajba jut.' },
    { id:'hollohati', set:'alapitok', r:'r', name:'Hollóháti Hedvig', icon:'eagle', look:'w', text:'A bölcsek házának alapítója. Úgy tartják, a diadémja élesebbé tette viselője elméjét.' },
    { id:'hugrabugi', set:'alapitok', r:'r', name:'Hugrabugi Helga', icon:'badger', look:'w', text:'Minden tanulót szívesen fogadott. A kastély konyhájának sok receptje tőle maradt ránk.' },
    { id:'mardekar', set:'alapitok', r:'r', name:'Mardekár Malazár', icon:'snake', look:'b', text:'Párszaszájú alapító, aki a legenda szerint titkos kamrát rejtett a kastély mélyén.' },
    { id:'merlin', set:'okori', r:'l', name:'Merlin', icon:'star_glow', look:'hb', text:'Minden idők leghíresebb varázslója. A régi krónikák szerint a Mardekár házba járt.' },
    { id:'morgana', set:'okori', r:'l', name:'Morgana', icon:'feather', look:'w', text:'Merlin legendás ellenfele. Animágusként madár alakjában is szállt.' },
    { id:'kirke', set:'okori', r:'r', name:'Kirké', icon:'boar', look:'w', text:'Ókori varázslónő, aki egy szigeten élt, és a hozzá tévedő hajósokat disznóvá változtatta.' },
    { id:'ptolemaiosz', set:'okori', r:'k', name:'Ptolemaiosz', icon:'telescope', look:'b', text:'Ókori tudós, aki a csillagok járásából olvasott. A kártyája az egyik leggyakoribb.' },
    { id:'agrippa', set:'okori', r:'k', name:'Agrippa', icon:'book_red', look:'hb', text:'Varázsló és író, akit a könyvei miatt a mugli hatóságok is üldöztek.' },
    { id:'cliodna', set:'okori', r:'k', name:'Cliodna', icon:'swan', look:'w', text:'Ír druida boszorkány, aki tengeri madárrá változva járta a partokat.' },
    { id:'dumbledore', set:'gyogyitok', r:'l', name:'Albus Dumbledore', icon:'phoenix', look:'hb', text:'A Roxfort igazgatója és Nicolas Flamel társa az alkímiában. A citromos cukrot mindennél jobban szereti.' },
    { id:'paracelsus', set:'gyogyitok', r:'l', name:'Paracelsus', icon:'cauldron', look:'b', text:'Híres alkimista és gyógyító. A mellszobra a kastély egyik folyosóját díszíti.' },
    { id:'mungo', set:'gyogyitok', r:'k', name:'Mungo Bonham', icon:'healing', look:'b', text:'Gyógyító, aki kórházat alapított a varázslények okozta sérülések és a mágikus betegségek gyógyítására.' },
    { id:'gunhilda', set:'gyogyitok', r:'k', name:'Gorsemoori Gunhilda', icon:'potion_pink', look:'hw', text:'Félszemű, púpos boszorkány, aki gyógymódot talált a sárkányhimlőre.' },
    { id:'starkey', set:'gyogyitok', r:'k', name:'Hesper Starkey', icon:'potion', look:'w', text:'Bájitalkutató, aki kimutatta, hogy a hold állása befolyásolja a főzetek erejét.' },
    { id:'gwenog', set:'kviddics', r:'k', name:'Gwenog Jones', icon:'trophy', look:'w', text:'A Holyheadi Hárpiák kapitánya és terelője, a kviddicspálya egyik legkeményebb játékosa.' },
    { id:'plumpton', set:'kviddics', r:'k', name:'Roderick Plumpton', icon:'snitch', look:'', text:'Fogó, aki hihetetlenül rövid idő alatt kapta el a cikeszt egy angliai mérkőzésen.' },
    { id:'wadcock', set:'kviddics', r:'k', name:'Joscelind Wadcock', icon:'broom', look:'w', text:'Hajtó, aki egyetlen mérkőzésen annyi gólt szerzett, hogy a nézők számolni is elfelejtettek.' },
    { id:'salmander', set:'kviddics', r:'r', name:'Göthe Salmander', icon:'hippogriff', look:'', text:'Magizoológus, a Legendás állatok és megfigyelésük szerzője. Bejárta a világot a lényekért.' },
    { id:'andros', set:'kviddics', r:'r', name:'Legyőzhetetlen Andros', icon:'stag', look:'b', text:'Ókori görög varázsló, akinek a patrónusa állítólag óriás termetű volt.' },
    { id:'bott', set:'feltalalok', r:'k', name:'Bertie Bott', icon:'sweets', look:'', text:'Egy balul sikerült kísérletből született a mindenízű drazsé, és vele a hírneve is.' },
    { id:'ulrik', set:'feltalalok', r:'k', name:'Különc Ulrik', icon:'masks', look:'hb', text:'Különc varázsló, aki egy időben medúzát viselt kalap helyett.' },
    { id:'hengist', set:'feltalalok', r:'k', name:'Woodcrofti Hengist', icon:'house', look:'b', text:'Az üldözés elől menekülve ő alapította Roxmortsot, a varázslófalut.' },
    { id:'wright', set:'feltalalok', r:'r', name:'Bowman Wright', icon:'hammer', look:'', text:'Fémbűvölő mester, aki a fürge aranymadarat utánozva feltalálta az aranycikeszt.' },
  ];
  const cardById = Object.fromEntries(CARDS.map(c => [c.id, c]));

  // The six relics of the spec that feats unlock (A owns their effects; names here for the notices only).
  const RELIC_INFO = {
    tuzvillam:{ name:'Tűzvillám', icon:'firebolt' },
    gringotts:{ name:'Gringotts-kulcs', icon:'gringotts_key' },
    kopeny:{ name:'Láthatatlanná tévő köpeny', icon:'cloak' },
    fenyolto:{ name:'Fényoltó', icon:'deluminator' },
    ko:{ name:'Feltámadás köve', icon:'res_stone' },
    merengo:{ name:'Merengő', icon:'pensieve' },
  };

  /*
   * Feats. ok(st) reads the stored statistics only (contextual conditions are recorded as flags in event()).
   * prog(st) -> [current, goal] for a progress bar. Rewards: relic (unlocks it) and/or stars (tree stars) / letter.
   */
  const owned = () => CARDS.filter(c => (state.cards[c.id] || 0) > 0).length;
  const setDone = s => CARDS.every(c => c.set !== s.id || (state.cards[c.id] || 0) > 0);
  const housesWon = st => HOUSES.filter(h => (st.houseWins[h] || 0) > 0).length;
  const FEATS = [
    { id:'act1', name:'Roxmorts felszabadult', icon:'wolf', desc:'Győzd le Fenrir Greybacket, és nyerd meg az I. felvonást.', relic:'tuzvillam', ok:st => !!st.flags.act1 },
    { id:'cards8', name:'Gyűjtőszenvedély', icon:'chocofrog', desc:'Gyűjts 8 különböző csokibéka-kártyát.', relic:'gringotts', ok:() => owned() >= 8, prog:() => [owned(), 8] },
    { id:'bellaClean', name:'Érintetlen pajzs', icon:'bellatrix', desc:'Győzd le Bellatrix Lestrange-et úgy, hogy abban a csatában a kastély pajzsa nem sérül.', relic:'kopeny', ok:st => !!st.flags.bellaClean },
    { id:'win3', name:'A Sötét Jegy árnyékában', icon:'deatheater', desc:'Nyerj meg egy expedíciót a 3. nehézségi fokozaton vagy nehezebben.', relic:'fenyolto', ok:st => st.bestWin >= 3 },
    { id:'houses2', name:'Két ház barátja', icon:'sorting_hat', desc:'Nyerj meg egy-egy expedíciót két különböző házzal.', relic:'ko', ok:st => housesWon(st) >= 2, prog:st => [housesWon(st), 2] },
    { id:'set1', name:'Teljes sorozat', icon:'card_set', desc:'Gyűjts össze egy teljes kártyasorozatot.', relic:'merengo', ok:() => SETS.some(setDone) },
    { id:'firstWin', name:'Az első győzelem', icon:'swords', desc:'Nyerd meg az első csatádat.', stars:1, ok:st => st.battlesWon >= 1 },
    { id:'flawless', name:'Hibátlan védelem', icon:'protego', desc:'Nyerj meg egy elit csatát úgy, hogy egyetlen ellenség sem jut át.', stars:1, ok:st => !!st.flags.flawlessElite },
    { id:'heroBoss', name:'A védelmező állja a sarat', icon:'shield', desc:'Győzz le egy főellenséget úgy, hogy a hősöd egyszer sem esik el.', stars:2, ok:st => !!st.flags.heroBoss },
    { id:'runWin', name:'A kastély megmenekült', icon:'castle', desc:'Győzd le Voldemortot, és nyerj meg egy expedíciót.', stars:2, ok:st => st.runsWon >= 1 },
    { id:'cards12', name:'Fél album', icon:'books', desc:'Gyűjts 12 különböző csokibéka-kártyát.', stars:2, ok:() => owned() >= 12, prog:() => [owned(), 12] },
    { id:'runs10', name:'Kitartás', icon:'hourglass', desc:'Fejezz be 10 expedíciót, győzelemmel vagy vereséggel.', stars:2, ok:st => st.runsEnded >= 10, prog:st => [st.runsEnded, 10] },
    { id:'dementor', name:'Expecto Patronum!', icon:'stag', desc:'Győzz le összesen 300 dementort.', stars:2, ok:st => (st.kills.dementor || 0) >= 300, prog:st => [st.kills.dementor || 0, 300] },
    { id:'halalfalo', name:'Halálfaló-vadász', icon:'wand', desc:'Győzz le összesen 1000 halálfalót.', stars:2, ok:st => (st.kills.halalfalo || 0) >= 1000, prog:st => [st.kills.halalfalo || 0, 1000] },
    { id:'win5', name:'A Sötét Jegy ellenében', icon:'lightning', desc:'Nyerj meg egy expedíciót az 5. nehézségi fokozaton vagy nehezebben.', stars:3, ok:st => st.bestWin >= 5 },
    { id:'battles100', name:'Száz csata', icon:'trophy', desc:'Nyerj meg összesen 100 csatát.', stars:3, ok:st => st.battlesWon >= 100, prog:st => [st.battlesWon, 100] },
    { id:'houses4', name:'A négy ház bajnoka', icon:'crown', desc:'Nyerj meg egy-egy expedíciót mind a négy házzal.', stars:4, ok:st => housesWon(st) >= 4, prog:st => [housesWon(st), 4] },
    { id:'album', name:'Teljes album', icon:'frogbox', desc:'Gyűjtsd össze mind a 24 csokibéka-kártyát.', stars:5, ok:() => owned() >= CARDS.length, prog:() => [owned(), CARDS.length] },
  ];
  const featById = Object.fromEntries(FEATS.map(f => [f.id, f]));
  const RELIC_FEAT = Object.fromEntries(FEATS.filter(f => f.relic).map(f => [f.relic, f]));

  // Letters: [id, from, seal icon, title, text, signature]. Each arrives once; the album keeps them.
  const LETTERS = [
    { id:'mcgalagony', when:'Az első expedíció kezdetén', from:'Minerva McGalagony', seal:'lion', title:'A kastély számít rád',
      text:'Kedves Védelmező! A Roxfort kapui előtt sötét felhők gyűlnek, és a tanári kar úgy döntött, rád bízza a kastély védelmét. Válaszd meg bölcsen a szövetségeseidet: egy jól elhelyezett védő többet ér tíz kapkodó varázslatnál. A diákok biztonsága most a te kezedben van.',
      sign:'Minerva McGalagony, igazgatóhelyettes' },
    { id:'aberforth', when:'Az I. felvonás első megnyerése után', from:'Aberforth Dumbledore', seal:'goat', title:'Roxmortsból',
      text:'Hallom, kitessékelted Greybacket Roxmortsból. Nem szokásom leveleket írni, úgyhogy ezt becsüld meg. A Szárnyas Vadkan ajtaja nyitva áll, ha egy pohár vajsörre vágysz, csak a kecskéimet ne zavard. Vigyázz magadra odafent a kastélynál.',
      sign:'Aberforth' },
    { id:'kingsley', when:'Bellatrix Lestrange első legyőzése után', from:'Kingsley Shacklebolt', seal:'phoenix', title:'A Rend nevében',
      text:'A Főnix Rendje nevében gratulálok: Bellatrix Lestrange ma nem jutott át a kastély parkján. Ő nem felejt és nem bocsát meg, ezért a következő találkozásnál is légy résen. A Minisztériumban még sokan félnek kimondani, mi történik, de a tetteid magukért beszélnek. Számíthatsz ránk.',
      sign:'Kingsley Shacklebolt' },
    { id:'dumbledore', when:'Az első megnyert expedíció után', from:'Albus Dumbledore portréja', seal:'castle', title:'Az igazgatói iroda faláról',
      text:'Egy portré sok mindent lát a falról, de ennyi bátorságot ritkán. Voldemort ma vereséget szenvedett, ám ne feledd: nem a győzelem tesz valakit naggyá, hanem az, amit vállalt érte. Pihenj meg, és ha akad egy citromos cukor, edd meg az egészségemre. A kastély hálás neked.',
      sign:'A. D. (portré)' },
    { id:'hagrid', when:'Az első vereség a III. felvonásban', from:'Rubeus Hagrid', seal:'dog', title:'Ne lógasd az orrod!',
      text:'Ne lógasd az orrod! Láttam, hogyan véded a kastélyt, és mondhatom, kevesen jutottak el idáig. Agyar egész éjjel a küszöbön ült és vonyított, úgy aggódott érted. Gyere át a kunyhóba egy teára meg egy kis házi süteményre, aztán próbáld újra.',
      sign:'Hagrid' },
    { id:'mordon', when:'Az 5. nehézségi fokozat megnyílásakor', from:'Alastor Mordon', seal:'moody_eye', title:'Éberség!',
      text:'Szóval most már nehezebben is mered? Helyes. A halálfalók nem lesznek kíméletesebbek csak azért, mert te fáradt vagy. Figyelj minden útra és minden bejáratra, és sose hidd, hogy egy csata már eldőlt. Éberség, kölyök, mindig éberség!',
      sign:'Mordon' },
    { id:'neville', when:'A 10. nehézségi fokozat megnyílásakor', from:'Neville Longbottom', seal:'herb', title:'Az üvegházból',
      text:'Tudom, milyen az, amikor mindenki azt hiszi, nem leszel elég jó, aztán mégis kiállsz. A Sötét Jegy alatt a csaták keményebbek, de te már bebizonyítottad, hogy bírod. Bimba professzor engedélyével felneveltem neked egy szerencsehozó palántát. Ha legközelebb erre jársz, odaadom.',
      sign:'Neville' },
    { id:'lupin', when:'A 15. nehézségi fokozat megnyílásakor', from:'Remus Lupin', seal:'wolf', title:'Csokoládé a csaták után',
      text:'A sötétség legerősebb fegyvere a félelem, és látom, rajtad nem fog. Ilyen mélyre a Sötét Jegy alá kevés auror merészkedett. Egyél csokoládét a csaták után, tényleg segít. És ha egyszer túl nehéz lenne a teher, oszd meg a barátaiddal.',
      sign:'Remus Lupin' },
    { id:'trelawney', when:'A 20. nehézségi fokozat megnyílásakor', from:'Sybill Trelawney', seal:'crystal_ball', title:'A tealevelek üzenete',
      text:'Már a tealevelekben láttam, hogy eljön ez a nap. A Sötét Jegy legmélyebb fokára léptél, ahol még a csillagok is aggódva figyelnek. A kristálygömb homályos, de egyet tisztán mutat: a sorsodat te magad írod. És kerüld a fekete kutyákat kedden.',
      sign:'Sybill Trelawney, jóslástan' },
    { id:'bimba', when:'Ha mind a négy házzal nyertél', from:'Pomona Bimba', seal:'badger', title:'Mind a négy ház színeiben',
      text:'A tanáriban hosszú vita folyt arról, melyik ház a legjobb, te pedig mind a négy színeiben győztél. Ez ritkább, mint egy jókedvű mandragóra. Bátorság, bölcsesség, hűség és ravaszság: úgy látszik, mindegyikből jutott neked. Ma este a tanáriban rád emeljük a poharunkat.',
      sign:'Bimba professzor' },
    { id:'ron', when:'Ha az album félig megtelt', from:'Ron Weasley', seal:'chocofrog', title:'Kártyacsere?',
      text:'Haver, a gyűjteményed már majdnem olyan jó, mint az enyém! Nekem Agrippa sosem volt meg, pedig rengeteg csokibékát megettem érte. Ha lesz egy dupla Ptolemaioszod, cseréljünk. És ne ijedj meg, ha valaki kisétál a képéből: mindig visszajön.',
      sign:'Ron' },
    { id:'luna', when:'Ha az album betelt', from:'Luna Lovegood', seal:'hare', title:'Minden kártya megvan',
      text:'Minden kártyád megvan, ez csodálatos! Apám szerint a csokibékák valójában nagyon félénkek, ezért ugranak el olyan gyorsan. Talán ezért becsülik annyira azt, aki mindet összegyűjti. Ha szeretnéd, apám a lapjában írhatna rólad egy cikket.',
      sign:'Luna' },
  ];
  const letterById = Object.fromEntries(LETTERS.map(l => [l.id, l]));

  /* ================= state ================= */
  function defaults() {
    return {
      v:1, cards:{}, newCards:{}, feats:{}, letters:{}, seen:{ relic:{}, card:{} }, queue:[],
      st:{ battlesWon:0, battlesLost:0, runsStarted:0, runsEnded:0, runsWon:0, bestWin:-1, ascMax:0, cardDrops:0,
        kills:{}, houseWins:{}, flags:{} },
      backfilled:false,
    };
  }
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  function load() {
    const s = defaults();
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (!isObj(raw)) return s;
    for (const k of ['cards', 'newCards', 'feats', 'letters']) if (isObj(raw[k])) s[k] = raw[k];
    if (isObj(raw.seen)) { if (isObj(raw.seen.relic)) s.seen.relic = raw.seen.relic; if (isObj(raw.seen.card)) s.seen.card = raw.seen.card; }
    if (Array.isArray(raw.queue)) s.queue = raw.queue.filter(n => isObj(n) && typeof n.kind === 'string').slice(0, 60);
    if (isObj(raw.st)) {
      for (const k of Object.keys(s.st)) if (typeof s.st[k] === 'number') s.st[k] = num(raw.st[k], s.st[k]);
      for (const k of ['kills', 'houseWins', 'flags']) if (isObj(raw.st[k])) s.st[k] = raw.st[k];
    }
    s.backfilled = !!raw.backfilled;
    return s;
  }
  const state = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage full or unavailable */ } }
  const hasMeta = () => typeof META !== 'undefined' && META && typeof META.award === 'function';
  function award(n) { if (n > 0 && hasMeta()) { try { META.award(n); } catch (e) { /* ignore */ } } }
  // A duplicate card: DUP_MATS of the base (unikornisszőr); without the base one star instead
  const DUP_MATS = 2;
  function dupReward() {
    try { if (typeof BASE !== 'undefined' && BASE && BASE.addMats) { BASE.addMats({ unikornis:DUP_MATS }); return; } } catch (e) { /* fall through */ }
    award(1);
  }

  /* ================= helpers ================= */
  const HOUSE_ALIAS = { griffendel:'gr', 'griffendél':'gr', hollohat:'ho', 'hollóhát':'ho', hugrabug:'hu', mardekar:'ma', 'mardekár':'ma' };
  function houseKey(h) {
    if (typeof h !== 'string') return null;
    const s = h.toLowerCase().trim();
    if (HOUSES.includes(s)) return s;
    return HOUSE_ALIAS[s] || null;
  }
  function actOf(d) {
    const a = num(d.act, 0);
    if (a >= 1) return a;
    const f = num(d.floor, 0);
    return f > 0 ? Math.ceil(f / ACT_FLOORS) : 0;
  }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const hasIcon = () => typeof ICON !== 'undefined';
  const IH = (n, s, cls) => (hasIcon() ? ICON.html(n, s, cls) : '');
  const isPhone = () => typeof document !== 'undefined' && document.documentElement.classList.contains('mobile');
  const queued = (kind, id) => state.queue.some(n => n.kind === kind && n.id === id);

  function sendLetter(id) {
    if (!letterById[id] || state.letters[id] || queued('letter', id)) return;
    state.letters[id] = Date.now();
    state.queue.push({ kind:'letter', id });
  }
  /** Marks every feat whose condition holds; queues its notice and pays its reward. */
  function checkFeats() {
    for (const f of FEATS) {
      if (state.feats[f.id]) continue;
      let ok = false;
      try { ok = !!f.ok(state.st); } catch (e) { ok = false; }
      if (!ok) continue;
      state.feats[f.id] = Date.now();
      state.queue.push({ kind:'feat', id:f.id });
      if (f.stars) award(f.stars);
    }
    if (owned() * 2 >= CARDS.length) sendLetter('ron');
    if (owned() >= CARDS.length) sendLetter('luna');
    if (housesWon(state.st) >= 4) sendLetter('bimba');
  }
  /** Older saves: wins recorded by META before v1.5 count for the feats (read-only). Runs once. */
  function backfill() {
    if (state.backfilled || !hasMeta()) return;
    state.backfilled = true;
    try {
      const ms = META.state || {};
      const wins = Math.max(num(ms.winsTotal, 0), num(ms.ascUnlocked, 0));
      const best = Math.max(num(ms.bestWin, -1), num(ms.ascUnlocked, 0) > 0 ? ms.ascUnlocked - 1 : -1);
      const st = state.st;
      if (wins > st.runsWon) { st.runsWon = wins; st.runsEnded = Math.max(st.runsEnded, wins); st.flags.act1 = true; }
      st.bestWin = Math.max(st.bestWin, best);
      st.ascMax = Math.max(st.ascMax, num(ms.ascUnlocked, 0));
      if (wins > 0) state.letters.mcgalagony = state.letters.mcgalagony || Date.now(); // veterans skip the welcome
      checkFeats();
    } catch (e) { /* ignore */ }
    save();
  }

  /* ---------- card drops ---------- */
  function rollRarity(asc, minR) {
    const a = Math.max(0, Math.min(20, asc));
    const leg = 0.05 + a * 0.005, rare = 0.25 + a * 0.01;
    const x = Math.random();
    let r = x < leg ? 'l' : x < leg + rare ? 'r' : 'k';
    if (minR === 'r' && r === 'k') r = 'r';
    return r;
  }
  function pickCard(r) {
    const pool = CARDS.filter(c => c.r === r);
    // unowned cards are three times as likely, so the album fills without a long duplicate grind
    const w = pool.map(c => ((state.cards[c.id] || 0) > 0 ? 1 : 3));
    let t = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { t -= w[i]; if (t < 0) return pool[i]; }
    return pool[pool.length - 1];
  }
  // v2.0: a guaranteed card (the first Legendás win of a campaign level pays a rare-or-better one)
  function giveCard(minR) {
    const card = pickCard(rollRarity(0, minR === 'r' || minR === 'rare' ? 'r' : null));
    const before = state.cards[card.id] || 0;
    const setsBefore = SETS.filter(setDone).map(s => s.id);
    state.cards[card.id] = before + 1;
    state.st.cardDrops++;
    const n = { kind:'card', id:card.id, dup:before > 0, count:before + 1 };
    if (before > 0) dupReward();
    else { state.newCards[card.id] = 1; const s = setById[card.set]; if (s && setDone(s) && !setsBefore.includes(s.id)) n.set = s.id; }
    state.queue.push(n);
  }
  function dropCard(d, type, act) {
    const asc = num(d.asc, 0);
    let chance = type === 'boss' ? 1 : type === 'elit' ? 0.45 : 0.20;
    chance += Math.min(0.06, asc * 0.003);
    const tutorial = state.st.battlesWon === 1 && state.st.cardDrops === 0 && owned() === 0;
    if (!tutorial && Math.random() >= chance) return;
    const r = tutorial ? 'k' : rollRarity(asc, type === 'boss' && act >= 3 ? 'r' : null);
    const card = pickCard(r);
    const before = state.cards[card.id] || 0;
    const setsBefore = SETS.filter(setDone).map(s => s.id);
    state.cards[card.id] = before + 1;
    state.st.cardDrops++;
    const n = { kind:'card', id:card.id, dup:before > 0, count:before + 1 };
    if (before > 0) dupReward();
    else { state.newCards[card.id] = 1; const s = setById[card.set]; if (s && setDone(s) && !setsBefore.includes(s.id)) n.set = s.id; }
    state.queue.push(n);
  }

  /* ================= events ================= */
  function onEvent(name, d) {
    const st = state.st;
    if (name === 'run_start') {
      st.runsStarted++;
      sendLetter('mcgalagony');
    } else if (name === 'battle_win' || name === 'battle_loss') {
      const win = name === 'battle_win', type = d.type === 'elit' || d.type === 'boss' ? d.type : 'harc', act = actOf(d);
      if (isObj(d.kills)) for (const k in d.kills) { const v = num(d.kills[k], 0); if (v > 0 && v < 1e5) st.kills[k] = (st.kills[k] || 0) + v; }
      if (!win) {
        st.battlesLost++;
        if (act >= 3) sendLetter('hagrid');
      } else {
        st.battlesWon++;
        const leaks = num(d.leaks, -1), hpLost = num(d.hpLost, leaks), deaths = num(d.heroDeaths, -1);
        if (type === 'boss') {
          if (act === 1 || d.boss === 'fenrir') { st.flags.act1 = true; sendLetter('aberforth'); }
          if (d.boss === 'bellatrix') { sendLetter('kingsley'); if (hpLost === 0) st.flags.bellaClean = true; }
          if (deaths === 0) st.flags.heroBoss = true;
        }
        if (type === 'elit' && leaks === 0) st.flags.flawlessElite = true;
        dropCard(d, type, act);
      }
    } else if (name === 'run_end') {
      st.runsEnded++;
      const h = houseKey(d.house);
      if (d.win) {
        st.runsWon++;
        st.bestWin = Math.max(st.bestWin, num(d.asc, 0));
        if (h) st.houseWins[h] = (st.houseWins[h] || 0) + 1;
        sendLetter('dumbledore');
      } else if (actOf(d) >= 3) sendLetter('hagrid');
    } else if (name === 'grant_card') {
      giveCard(d.rarity);
    } else if (name === 'asc_unlock') {
      const lv = num(d.level, 0);
      st.ascMax = Math.max(st.ascMax, lv);
      if (lv >= 5) sendLetter('mordon');
      if (lv >= 10) sendLetter('neville');
      if (lv >= 15) sendLetter('lupin');
      if (lv >= 20) sendLetter('trelawney');
    } else return;
    checkFeats();
    // order: card drops first, then feats, then letters
    const rank = { card:0, feat:1, letter:2 };
    state.queue.sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3));
    save();
  }
  function event(name, data) {
    try {
      backfill();
      onEvent(String(name || ''), isObj(data) ? data : {});
    } catch (e) {
      try { console.error('PROG.event', name, e); } catch (e2) { /* no console */ }
    }
  }

  /* ================= card art (cached data URLs) ================= */
  const CW = 120, CH = 168, CS = 3; // card units and the render scale (360 x 504 px)
  const artCache = new Map();
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function newCanvas() { const cv = document.createElement('canvas'); cv.width = CW * CS; cv.height = CH * CS; const g = cv.getContext('2d'); g.scale(CS, CS); return [cv, g]; }
  function frame(g, col, col2) {
    rr(g, 1, 1, CW - 2, CH - 2, 9);
    const fg = g.createLinearGradient(0, 0, CW, CH);
    fg.addColorStop(0, '#fff6d8'); fg.addColorStop(0.25, col); fg.addColorStop(0.6, col2); fg.addColorStop(1, col);
    g.fillStyle = fg; g.fill();
    g.lineWidth = 1.2; g.strokeStyle = '#1a1326'; g.stroke();
  }
  function fitText(g, str, maxW, px) {
    let s = px;
    do { g.font = `bold ${s}px Georgia, serif`; s -= 0.5; } while (g.measureText(str).width > maxW && s > 6);
  }
  // v2.1: a painted portrait instead of a silhouette: skin tone, face, hair / beard / hat by the card's look, a robe
  // in the set colour with a collar and clasp, a frame with corner ornaments. Drawn once per card (cached data URL).
  const SKIN = ['#f2cfa8', '#e6b78e', '#cf9a72', '#a87452'];
  const HAIR_YOUNG = ['#2a1a12', '#4a2e1a', '#7a4a22', '#b8864a', '#8a2e18', '#1c1416'];
  const HAIR_OLD = ['#e4e0d8', '#c8c2b8', '#a8a29a', '#8a8070'];
  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = s => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  }
  function drawCard(card) {
    const [cv, g] = newCanvas();
    const R = RARITY[card.r], set = setById[card.set] || SETS[0], rnd = rng(hash(card.id));
    const look = card.look || '';
    const old = look.includes('b') || look.includes('h');
    const skin = SKIN[Math.floor(rnd() * SKIN.length)];
    const hair = old ? HAIR_OLD[Math.floor(rnd() * HAIR_OLD.length)] : HAIR_YOUNG[Math.floor(rnd() * HAIR_YOUNG.length)];
    const robe = mix(set.col, '#140c1c', 0.55), robeHi = mix(set.col, '#ffffff', 0.15);
    frame(g, R.col, R.col2);
    // inner picture: a painted night backdrop tinted by the set colour
    rr(g, 7, 7, CW - 14, CH - 14, 6);
    g.save(); g.clip();
    const bg = g.createRadialGradient(60, 58, 4, 60, 72, 104);
    bg.addColorStop(0, mix(set.col, '#fff2d0', 0.35)); bg.addColorStop(0.45, mix(set.col, '#241838', 0.55)); bg.addColorStop(1, '#0c0816');
    g.fillStyle = bg; g.fillRect(0, 0, CW, CH);
    for (let i = 0; i < 22; i++) { g.globalAlpha = 0.25 + rnd() * 0.55; g.fillStyle = '#fff6d8'; g.fillRect(9 + rnd() * 102, 9 + rnd() * 70, 0.9, 0.9); }
    g.globalAlpha = 0.18; g.strokeStyle = '#fff2d0'; g.lineWidth = 6; // soft brush strokes
    for (let i = 0; i < 5; i++) { const y = 20 + rnd() * 60; g.beginPath(); g.moveTo(4, y); g.quadraticCurveTo(60, y - 14 + rnd() * 28, 116, y + rnd() * 10); g.stroke(); }
    g.globalAlpha = 1;
    // halo behind the head
    const hg = g.createRadialGradient(60, 62, 4, 60, 62, 40);
    hg.addColorStop(0, 'rgba(255,240,200,.55)'); hg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = hg; g.fillRect(16, 18, 88, 90);
    // long hair behind the shoulders
    if (look.includes('w')) {
      const hb = g.createLinearGradient(0, 44, 0, 112);
      hb.addColorStop(0, hair); hb.addColorStop(1, mix(hair.startsWith('#') ? hair : '#3a2a1a', '#000000', 0.45));
      g.fillStyle = hb;
      g.beginPath(); g.moveTo(43, 60); g.quadraticCurveTo(40, 40, 60, 39); g.quadraticCurveTo(80, 40, 77, 60);
      g.quadraticCurveTo(82, 88, 90, 110); g.lineTo(30, 110); g.quadraticCurveTo(38, 88, 43, 60); g.fill();
    }
    // robe: shoulders, folds, collar, clasp
    const rg = g.createLinearGradient(14, 0, 106, 0);
    rg.addColorStop(0, mix(robe, '#000000', 0.35)); rg.addColorStop(0.42, robeHi); rg.addColorStop(1, mix(robe, '#000000', 0.5));
    g.fillStyle = rg;
    g.beginPath(); g.moveTo(10, 162); g.quadraticCurveTo(12, 116, 38, 104); g.quadraticCurveTo(60, 96, 82, 104); g.quadraticCurveTo(108, 116, 110, 162); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1.2;
    for (const [x0, x1] of [[34, 30], [46, 44], [74, 76], [86, 90]]) { g.beginPath(); g.moveTo(x0, 112); g.quadraticCurveTo((x0 + x1) / 2 + 2, 136, x1, 160); g.stroke(); }
    g.fillStyle = mix(robe, '#000000', 0.55); // inner collar (V)
    g.beginPath(); g.moveTo(48, 101); g.lineTo(60, 124); g.lineTo(72, 101); g.closePath(); g.fill();
    g.fillStyle = '#e8dcc0'; g.beginPath(); g.moveTo(51, 101); g.lineTo(60, 116); g.lineTo(69, 101); g.closePath(); g.fill(); // shirt
    g.strokeStyle = R.col; g.lineWidth = 1.6; // collar trim
    g.beginPath(); g.moveTo(40, 104); g.quadraticCurveTo(50, 104, 60, 126); g.quadraticCurveTo(70, 104, 80, 104); g.stroke();
    // neck and head
    g.fillStyle = mix(skin, '#000000', 0.18); g.fillRect(54, 80, 12, 22);
    const fg = g.createRadialGradient(55, 60, 2, 60, 66, 19);
    fg.addColorStop(0, mix(skin, '#ffffff', 0.25)); fg.addColorStop(0.7, skin); fg.addColorStop(1, mix(skin, '#000000', 0.3));
    g.fillStyle = fg; g.beginPath(); g.ellipse(60, 66, 14, 17, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = mix(skin, '#000000', 0.12); g.beginPath(); g.ellipse(46.5, 68, 2.4, 4, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(73.5, 68, 2.4, 4, 0, 0, Math.PI * 2); g.fill(); // ears
    // hair on top (short cut, or the front of long hair)
    if (!look.includes('h')) {
      g.fillStyle = hair;
      g.beginPath(); g.moveTo(45, 66); g.quadraticCurveTo(43, 46, 60, 46); g.quadraticCurveTo(77, 46, 75, 66);
      g.quadraticCurveTo(72, 55, 62, 54); g.quadraticCurveTo(52, 53, 48, 58); g.quadraticCurveTo(46, 62, 45, 66); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(52, 50); g.quadraticCurveTo(60, 47, 68, 50); g.stroke();
    }
    // face: brows, eyes, nose, mouth, cheeks
    const browC = old ? mix(hair.startsWith('#') ? hair : '#a8a29a', '#000000', 0.25) : mix(hair, '#000000', 0.2);
    g.strokeStyle = browC; g.lineWidth = 1.3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(51, 61); g.quadraticCurveTo(54.5, 59, 57.5, 61); g.moveTo(62.5, 61); g.quadraticCurveTo(65.5, 59, 69, 61); g.stroke();
    g.fillStyle = '#fbf6ee'; g.beginPath(); g.ellipse(54.5, 65, 2.6, 1.6, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(65.5, 65, 2.6, 1.6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rnd() < 0.5 ? '#3a5a8a' : '#4a3020';
    g.beginPath(); g.arc(54.8, 65.1, 1.25, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(65.8, 65.1, 1.25, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#120a08'; g.beginPath(); g.arc(54.8, 65.1, 0.6, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(65.8, 65.1, 0.6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = mix(skin, '#000000', 0.35); g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(60.5, 66); g.quadraticCurveTo(62.5, 71, 59.5, 72.5); g.stroke(); // nose
    g.fillStyle = 'rgba(210,90,80,.22)'; g.beginPath(); g.arc(51.5, 71, 2.6, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(68.5, 71, 2.6, 0, Math.PI * 2); g.fill();
    if (!look.includes('b')) { g.strokeStyle = '#8a3a30'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(56, 76); g.quadraticCurveTo(60, 78.5, 64, 76); g.stroke(); }
    // beard and moustache
    if (look.includes('b')) {
      const bg2 = g.createLinearGradient(0, 70, 0, 118);
      bg2.addColorStop(0, hair); bg2.addColorStop(1, mix(hair.startsWith('#') ? hair : '#a8a29a', '#000000', 0.3));
      g.fillStyle = bg2;
      g.beginPath(); g.moveTo(46, 68); g.quadraticCurveTo(44, 98, 60, 116); g.quadraticCurveTo(76, 98, 74, 68);
      g.quadraticCurveTo(70, 80, 64, 77); g.quadraticCurveTo(60, 79, 56, 77); g.quadraticCurveTo(50, 80, 46, 68); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.7;
      for (let i = 0; i < 5; i++) { const x = 52 + i * 4; g.beginPath(); g.moveTo(x, 84); g.quadraticCurveTo(x + 1, 98, 60 + (x - 60) * 0.4, 110); g.stroke(); }
    }
    // pointed wizard hat
    if (look.includes('h')) {
      const hc = mix(set.col, '#1a1030', 0.45);
      const hatG = g.createLinearGradient(40, 0, 84, 0);
      hatG.addColorStop(0, mix(hc, '#000000', 0.3)); hatG.addColorStop(0.45, mix(hc, '#ffffff', 0.12)); hatG.addColorStop(1, mix(hc, '#000000', 0.45));
      g.fillStyle = hatG;
      g.beginPath(); g.moveTo(42, 56); g.quadraticCurveTo(52, 40, 56, 22); g.quadraticCurveTo(60, 10, 74, 8); g.quadraticCurveTo(66, 18, 68, 30); g.quadraticCurveTo(70, 44, 78, 56); g.closePath(); g.fill();
      g.fillStyle = mix(hc, '#000000', 0.25);
      g.beginPath(); g.ellipse(60, 57, 25, 4.5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = R.col; g.fillRect(43.5, 50, 33, 3); // hat band
      g.fillStyle = '#fff2c0'; g.beginPath(); g.arc(66, 30, 1.2, 0, Math.PI * 2); g.arc(58, 42, 0.9, 0, Math.PI * 2); g.fill();
      if (look.includes('w') || look.includes('b')) { // hair below the brim
        g.fillStyle = hair; g.beginPath(); g.moveTo(45, 58); g.quadraticCurveTo(43, 70, 46, 76); g.lineTo(48, 60); g.moveTo(75, 58); g.quadraticCurveTo(77, 70, 74, 76); g.lineTo(72, 60); g.fill();
      }
    }
    // soft vignette over the portrait
    const vg = g.createRadialGradient(60, 80, 40, 60, 84, 96);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
    g.fillStyle = vg; g.fillRect(0, 0, CW, CH);
    g.restore();
    // symbol medallion (brooch) on the chest
    const mx = 60, my = 128;
    g.beginPath(); g.arc(mx, my, 11.5, 0, Math.PI * 2);
    const mg = g.createRadialGradient(mx - 3, my - 4, 1, mx, my, 12);
    mg.addColorStop(0, '#3a2e52'); mg.addColorStop(1, '#120c1c');
    g.fillStyle = mg; g.fill(); g.lineWidth = 2; g.strokeStyle = R.col; g.stroke();
    if (hasIcon()) ICON.draw(g, card.icon, mx, my, 18);
    // inner border and corner ornaments
    g.strokeStyle = R.col2; g.lineWidth = 1; rr(g, 7, 7, CW - 14, CH - 14, 6); g.stroke();
    g.fillStyle = R.col;
    for (const [x, y] of [[9, 9], [CW - 9, 9], [9, CH - 9], [CW - 9, CH - 9]]) { g.beginPath(); g.moveTo(x, y - 3.5); g.lineTo(x + 3.5, y); g.lineTo(x, y + 3.5); g.lineTo(x - 3.5, y); g.closePath(); g.fill(); }
    // set icon (top left) and rarity gems (top right)
    if (hasIcon()) {
      g.beginPath(); g.arc(18, 18, 8.5, 0, Math.PI * 2); g.fillStyle = 'rgba(12,8,20,.75)'; g.fill(); g.strokeStyle = set.col; g.lineWidth = 1; g.stroke();
      ICON.draw(g, set.icon, 18, 18, 13);
    }
    for (let i = 0; i < R.gems; i++) {
      const gx = CW - 15 - i * 8, gy = 15;
      g.beginPath(); g.moveTo(gx, gy - 4); g.lineTo(gx + 3.2, gy); g.lineTo(gx, gy + 4); g.lineTo(gx - 3.2, gy); g.closePath();
      g.fillStyle = R.col; g.fill(); g.lineWidth = 0.8; g.strokeStyle = '#1a1326'; g.stroke();
      g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(gx - 1, gy - 2, 1, 1.4);
    }
    // name plate
    rr(g, 10, 143, CW - 20, 18, 4);
    const pg = g.createLinearGradient(0, 143, 0, 161);
    pg.addColorStop(0, '#fbf0d0'); pg.addColorStop(1, '#d8c08a');
    g.fillStyle = pg; g.fill(); g.lineWidth = 1; g.strokeStyle = R.col2; g.stroke();
    g.fillStyle = '#2a1a0a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fitText(g, card.name, CW - 28, 10);
    g.fillText(card.name, 60, 152.5);
    return cv.toDataURL();
  }
  function drawBack() {
    const [cv, g] = newCanvas();
    frame(g, '#c8a0e8', '#4a1e70');
    rr(g, 7, 7, CW - 14, CH - 14, 6);
    const bg = g.createLinearGradient(0, 0, 0, CH);
    bg.addColorStop(0, '#3a1a5a'); bg.addColorStop(1, '#160a26');
    g.fillStyle = bg; g.fill();
    g.save(); g.clip();
    g.strokeStyle = 'rgba(232,196,106,.18)'; g.lineWidth = 0.8;
    for (let i = -CH; i < CW + CH; i += 9) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + CH, CH); g.stroke(); g.beginPath(); g.moveTo(i + CH, 0); g.lineTo(i, CH); g.stroke(); }
    g.restore();
    if (hasIcon()) ICON.draw(g, 'frogbox', 60, 76, 84);
    g.fillStyle = '#e8c46a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 9px Georgia, serif'; g.fillText('CSOKIBÉKA', 60, 136);
    g.font = 'bold 7px Georgia, serif'; g.fillStyle = 'rgba(232,196,106,.75)'; g.fillText('Híres boszorkányok és varázslók', 60, 148);
    return cv.toDataURL();
  }
  function art(id) {
    let u = artCache.get(id);
    if (!u) {
      try { u = id === '_back' ? drawBack() : drawCard(cardById[id]); } catch (e) { u = ''; }
      artCache.set(id, u);
    }
    return u;
  }

  /* ================= layers (notices, album) ================= */
  let layer = null, layerKeys = null, layerResize = null;
  function hostZoom(el) {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('mobile')) return 1;
    let z = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      let v = NaN;
      try { v = parseFloat(e.style.zoom || getComputedStyle(e).zoom); } catch (err) { v = NaN; }
      if (v > 0 && isFinite(v) && Math.abs(v - 1) > 0.001) z *= v;
    }
    return Math.max(0.4, Math.min(3, z));
  }
  function closeLayer() {
    if (layerKeys) removeEventListener('keydown', layerKeys, true);
    if (layerResize) removeEventListener('resize', layerResize);
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    layer = layerKeys = layerResize = null;
  }
  function openLayer(hostEl, cls, onKey) {
    closeLayer();
    const L = document.createElement('div');
    L.className = 'prog-layer ' + cls;
    const panel = document.createElement('div');
    panel.className = 'prog-zoom';
    L.appendChild(panel);
    document.body.appendChild(L);
    const fit = () => {
      // v2.1: never below zoom 1 on PC either: a wide, low window zooms the game below 1 (e.g. 0.58 at 927 x 391), which
      // would shrink the text under 12 px; such a short layer gets the compact layout (.prog-short) instead
      const z = Math.max(1, hostZoom(hostEl || document.getElementById('app')));
      panel.style.zoom = Math.abs(z - 1) > 0.001 ? z.toFixed(3) : '';
      const de = document.documentElement, vw = Math.min(innerWidth, de.clientWidth || innerWidth), vh = Math.min(innerHeight, de.clientHeight || innerHeight);
      panel.style.setProperty('--vh', Math.floor(vh / z) + 'px');
      panel.style.setProperty('--vw', Math.floor(vw / z) + 'px');
      L.classList.toggle('prog-short', vh / z < 520);
    };
    fit();
    layer = L;
    layerResize = fit; addEventListener('resize', fit);
    // while a layer is open the game must not see the keys (Space would start a wave, Esc open a menu)
    layerKeys = e => { e.stopImmediatePropagation(); if (e.key === 'Tab') return; e.preventDefault(); onKey(e); };
    addEventListener('keydown', layerKeys, true);
    return panel;
  }
  const btn = (act, label, cls) => `<button type="button" class="prog-btn${cls ? ' ' + cls : ''}" data-pact="${act}">${label}</button>`;

  function cardFace(card, big) {
    return `<img class="prog-cardimg${big ? ' big' : ''}" src="${art(card.id)}" alt="${esc(card.name)}" draggable="false">`;
  }
  function setBonusLine(s) { return `${IH(s.icon, 18)} <b>${esc(s.name)}</b> sorozat teljes: ${esc(s.fxText)}`; }
  function letterHtml(l) {
    return `<div class="prog-letter">
      <div class="prog-lt-head">${IH('owl', 34)}<div><div class="prog-lt-from">${esc(l.from)}</div><div class="prog-lt-title">${esc(l.title)}</div></div></div>
      <p class="prog-lt-text">${esc(l.text)}</p>
      <div class="prog-lt-sign">${esc(l.sign)}</div>
      <div class="prog-seal">${IH('seal', 64)}<span>${IH(l.seal, 30)}</span></div>
    </div>`;
  }
  function featRewardHtml(f) {
    const out = [];
    if (f.relic && RELIC_INFO[f.relic]) out.push(`${IH(RELIC_INFO[f.relic].icon, 26)} Új ereklye a jutalmak között: <b>${esc(RELIC_INFO[f.relic].name)}</b>`);
    if (f.stars) out.push(`${IH('star', 20)} +${f.stars} csillag a Roxfort csillagaihoz`);
    return out.join('<br>');
  }
  function noticeHtml(n) {
    if (n.kind === 'card') {
      const c = cardById[n.id]; if (!c) return null;
      const R = RARITY[c.r], s = setById[c.set];
      const extra = n.dup
        ? `<div class="prog-dup">${IH('star', 18)} Ez a kártya már megvolt (${n.count}. példány): +${DUP_MATS} unikornisszőr a bázisnak</div>`
        : (n.set && setById[n.set] ? `<div class="prog-setdone">${setBonusLine(setById[n.set])}</div>` : `<div class="prog-newcard">${IH('newmark', 30)} Új kártya az albumban</div>`);
      return `<div class="prog-notice prog-n-card r-${c.r}">
        <div class="prog-kicker">Csokibéka-kártya</div>
        <div class="prog-ncard-row">
          <div class="prog-flip" data-pact="flip"><div class="prog-flip-in">
            <div class="prog-face prog-back"><img class="prog-cardimg big" src="${art('_back')}" alt="" draggable="false"></div>
            <div class="prog-face prog-front">${cardFace(c, true)}</div>
          </div></div>
          <div class="prog-ncard-info">
            <h3>${esc(c.name)}</h3>
            <div class="prog-rar" style="--rc:${R.col}">${R.name} · ${esc(s ? s.name : '')}</div>
            <p>${esc(c.text)}</p>
            ${extra}
            ${btn('next', 'Tovább', 'big')}
          </div>
        </div>
      </div>`;
    }
    if (n.kind === 'feat') {
      const f = featById[n.id]; if (!f) return null;
      return `<div class="prog-notice prog-n-feat">
        <div class="prog-kicker">Teljesítmény</div>
        <div class="prog-medal">${IH(f.icon, 72)}</div>
        <h3>${esc(f.name)}</h3>
        <p>${esc(f.desc)}</p>
        <div class="prog-reward">${featRewardHtml(f)}</div>
        ${btn('next', 'Tovább', 'big')}
      </div>`;
    }
    if (n.kind === 'letter') {
      const l = letterById[n.id]; if (!l) return null;
      return `<div class="prog-notice prog-n-letter">
        <div class="prog-kicker">${IH('owl', 22)} Bagolyposta érkezett</div>
        ${letterHtml(l)}
        ${btn('next', 'Összehajtom', 'big')}
      </div>`;
    }
    return null;
  }

  /*
   * v2.1 notice summary: more than SUMMARY_MIN queued notices (e.g. 59 after a long session) are shown in ONE dialog:
   * "N új kártya, M teljesítmény, K levél", mini cards (new / duplicate marks, completed sets), the feats with their
   * rewards, the letters listed and openable, and two buttons: "Mindet láttam" and "Album". Either clears the queue
   * and calls onDone; "Album" then opens the album (the game's showAlbum() when it exists, else PROG's own layer).
   */
  const SUMMARY_MIN = 3;
  function showSummary(hostEl, done) {
    const q = state.queue.slice();
    const cardsN = q.filter(n => n.kind === 'card'), feats = [], letters = [];
    for (const n of q) {
      if (n.kind === 'feat' && featById[n.id] && !feats.includes(n.id)) feats.push(n.id);
      if (n.kind === 'letter' && letterById[n.id] && !letters.includes(n.id)) letters.push(n.id);
    }
    const groups = new Map(); // card id -> { c, drops, fresh, set }
    for (const n of cardsN) {
      const c = cardById[n.id]; if (!c) continue;
      const gr = groups.get(c.id) || { c, drops:0, fresh:false };
      gr.drops++; if (!n.dup) gr.fresh = true;
      groups.set(c.id, gr);
    }
    const sets = [...new Set(cardsN.filter(n => n.set && setById[n.set]).map(n => n.set))];
    const freshN = [...groups.values()].filter(x => x.fresh).length, dupN = cardsN.filter(n => n.dup).length;
    const parts = [];
    if (cardsN.length) parts.push(`${cardsN.length} új kártya`);
    if (feats.length) parts.push(`${feats.length} teljesítmény`);
    if (letters.length) parts.push(`${letters.length} levél`);
    const order = [...groups.values()].sort((a, b) => (b.fresh - a.fresh) || ('lrk'.indexOf(a.c.r) - 'lrk'.indexOf(b.c.r)));
    const mini = order.map(x => `<div class="prog-mini r-${x.c.r}"><span class="prog-mini-p"><img src="${art(x.c.id)}" alt="" draggable="false">${x.fresh ? '<span class="prog-mini-b new">ÚJ</span>' : `<span class="prog-mini-b">dupla${x.drops > 1 ? ' ×' + x.drops : ''}</span>`}</span><span class="prog-mini-n">${esc(x.c.name)}</span></div>`).join('');
    let featStars = 0;
    const featRows = feats.map(id => { const f = featById[id]; featStars += f.stars || 0; return `<div class="prog-srow"><span class="prog-sic">${IH(f.icon, 30)}</span><span><b>${esc(f.name)}</b><small>${featRewardHtml(f).replace(/<br>/g, ' · ')}</small></span></div>`; }).join('');
    const letterRows = letters.map(id => { const l = letterById[id]; return `<button type="button" class="prog-lrow" data-pact="sumletter" data-id="${l.id}"><span class="prog-lseal">${IH('seal', 40)}<i>${IH(l.seal, 20)}</i></span><span><b>${esc(l.title)}</b><small>${esc(l.from)} · koppints az elolvasáshoz</small></span></button>`; }).join('');
    const body = `
      ${cardsN.length ? `<section class="prog-ssec"><h4>${IH('chocofrog', 22)} Csokibéka-kártyák <small>${freshN} új${dupN ? ` · ${dupN} dupla: +${dupN * DUP_MATS} unikornisszőr a bázisnak` : ''}</small></h4>
        ${sets.map(s => `<div class="prog-setdone">${setBonusLine(setById[s])}</div>`).join('')}
        <div class="prog-minis">${mini}</div></section>` : ''}
      ${feats.length ? `<section class="prog-ssec"><h4>${IH('trophy', 22)} Teljesítmények${featStars ? ` <small>+${featStars} csillag a Roxfort csillagaihoz</small>` : ''}</h4>${featRows}</section>` : ''}
      ${letters.length ? `<section class="prog-ssec"><h4>${IH('owl', 22)} Bagolyposta</h4><div class="prog-letters">${letterRows}</div></section>` : ''}`;
    let panel = null, letterOpen = false;
    const finish = toAlbum => {
      state.queue = []; save(); closeLayer(); done();
      if (!toAlbum) return;
      setTimeout(() => {
        try {
          if (typeof window !== 'undefined' && typeof window.showAlbum === 'function') window.showAlbum();
          else showAlbum(hostEl, null);
        } catch (e) { console.error(e); }
      }, 0);
    };
    const render = () => {
      panel.innerHTML = `<div class="prog-notice prog-n-sum">
        <div class="prog-kicker">${IH('owl', 22)} Amíg távol voltál</div>
        <h3>${esc(parts.join(', '))}</h3>
        <div class="prog-sbody">${body}</div>
        <div class="prog-sbtns">${btn('album', `${IH('frogbox', 20)} Album`)}${btn('allseen', `${IH('check', 18)} Mindet láttam`, 'big prime')}</div>
      </div>`;
      const b = panel.querySelector('[data-pact="allseen"]'); if (b) try { b.focus({ preventScroll:true }); } catch (e) { /* ignore */ }
    };
    const openLetter = id => {
      const l = letterById[id]; if (!l) return;
      letterOpen = true;
      panel.innerHTML = `<div class="prog-notice prog-n-letter">${letterHtml(l)}${btn('sumback', `${IH('arrow_left', 16)} Vissza az összesítőhöz`, 'big')}</div>`;
      const b = panel.querySelector('[data-pact="sumback"]'); if (b) try { b.focus({ preventScroll:true }); } catch (e) { /* ignore */ }
    };
    panel = openLayer(hostEl, 'prog-notices prog-sumlayer', e => {
      if (letterOpen) { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { letterOpen = false; render(); } return; }
      if (e.key === 'Enter' || e.key === ' ') {
        const a = document.activeElement;
        if (a && panel.contains(a) && a.dataset.pact) a.click(); else finish(false);
      } else if (e.key === 'Escape') finish(false);
    });
    panel.addEventListener('click', e => {
      const t = e.target.closest('[data-pact]'); if (!t) return;
      const a = t.dataset.pact;
      if (a === 'allseen') finish(false);
      else if (a === 'album') finish(true);
      else if (a === 'sumletter') openLetter(t.dataset.id);
      else if (a === 'sumback') { letterOpen = false; render(); }
    });
    render();
  }

  function showNotices(hostEl, onDone) {
    const done = () => { if (typeof onDone === 'function') { try { onDone(); } catch (e) { console.error(e); } } };
    let panel = null;
    try {
      backfill();
      // drop entries that point at nothing (e.g. data from a newer version)
      state.queue = state.queue.filter(n => noticeHtml(n) !== null);
      if (!state.queue.length) { save(); done(); return; }
      // v2.1: a long queue is one summary dialog instead of a chain of modals
      if (state.queue.length > SUMMARY_MIN) { showSummary(hostEl, done); return; }
      let flipTimer = 0;
      const next = () => {
        clearTimeout(flipTimer);
        state.queue.shift(); save();
        show();
      };
      const flip = () => { const f = panel && panel.querySelector('.prog-flip'); if (f) f.classList.add('flipped'); };
      const show = () => {
        if (!state.queue.length) { closeLayer(); done(); return; }
        const n = state.queue[0];
        panel.innerHTML = noticeHtml(n) + `<div class="prog-count">${state.queue.length > 1 ? 'Még ' + (state.queue.length - 1) + ' értesítés' : ''}</div>`;
        if (n.kind === 'card') {
          flipTimer = setTimeout(flip, 550);
          const cc = cardById[n.id];
          try { if (typeof AUDIO !== 'undefined' && cc) AUDIO.sfx('cardDrop', { r:cc.r }); } catch (e) { /* audio is optional */ }
        }
        const b = panel.querySelector('[data-pact="next"]'); if (b) try { b.focus({ preventScroll:true }); } catch (e) { /* ignore */ }
      };
      panel = openLayer(hostEl, 'prog-notices', e => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
          const f = panel.querySelector('.prog-flip');
          if (f && !f.classList.contains('flipped')) flip(); else next();
        }
      });
      panel.addEventListener('click', e => {
        const t = e.target.closest('[data-pact]'); if (!t) return;
        if (t.dataset.pact === 'next') next(); else if (t.dataset.pact === 'flip') flip();
      });
      show();
    } catch (e) {
      try { console.error('PROG.showNotices', e); } catch (e2) { /* ignore */ }
      closeLayer(); done();
    }
  }

  /* ---------- album ---------- */
  // v2.1: readable captions under every card, a progress bar and an explicit bonus state per set, and the active set
  // bonuses at the top. ×N = copies owned (every copy after the first paid DUP_MATS unikornisszőr).
  function albumCards() {
    const own = owned(), done = SETS.filter(setDone);
    const act = done.length ? done.map(s => `<span class="prog-actfx">${IH('check', 14)} ${esc(s.fxText)}</span>`).join('') : '<span class="prog-nofx">még nincs — gyűjts össze egy teljes sorozatot</span>';
    let h = `<div class="prog-top">
      <div class="prog-tot">${IH('chocofrog', 26)} <b>${own} / ${CARDS.length}</b> kártya
        <span class="prog-pbar"><i style="width:${Math.round(own / CARDS.length * 100)}%"></i></span></div>
      <div class="prog-acts"><span class="prog-acts-l">Aktív sorozatbónuszok (${done.length} / ${SETS.length}):</span> ${act}</div>
      <div class="prog-hint">${isPhone() ? 'Koppints' : 'Kattints'} egy kártyára a nagy nézethez. <b>×3</b> = ennyi példányod van; minden dupla +${DUP_MATS} unikornisszőrt adott a bázisnak.</div>
    </div>`;
    for (const s of SETS) {
      const cs = CARDS.filter(c => c.set === s.id), have = cs.filter(c => state.cards[c.id] > 0).length, full = have === cs.length;
      h += `<section class="prog-set${full ? ' done' : ''}" style="--sc:${s.col}">
        <div class="prog-set-head"><span class="prog-set-ic">${IH(s.icon, 26)}</span><span class="prog-set-t"><b>${esc(s.name)}</b>
          <span class="prog-set-prog"><span class="prog-pbar"><i style="width:${Math.round(have / cs.length * 100)}%"></i></span> <span class="prog-set-n">${have} / ${cs.length}</span></span></span>
          <span class="prog-set-fx">${full ? `${IH('check', 15)} Aktív bónusz: ${esc(s.fxText)}` : `${IH('lock', 14)} Ha teljes: ${esc(s.fxText)}`}</span></div>
        <div class="prog-grid">`;
      for (const c of cs) {
        const n = state.cards[c.id] || 0;
        if (n > 0) {
          h += `<button type="button" class="prog-thumb r-${c.r}" data-pact="card" data-id="${c.id}" aria-label="${esc(c.name)}"><span class="prog-tpic">${cardFace(c)}${n > 1 ? `<span class="prog-cnt">×${n}</span>` : ''}${state.newCards[c.id] ? '<span class="prog-new">ÚJ</span>' : ''}</span><span class="prog-cap">${esc(c.name)}</span></button>`;
        } else {
          h += `<div class="prog-thumb locked"><span class="prog-tpic"><img class="prog-cardimg" src="${art('_back')}" alt="" draggable="false"><span class="prog-q">?</span></span><span class="prog-cap">${RARITY[c.r].name} · hiányzik</span></div>`;
        }
      }
      h += '</div></section>';
    }
    return h;
  }
  // The big card view: the card, its text, copies and set; previous / next among the owned cards.
  function cardDetail(id) {
    const c = cardById[id]; if (!c) return '';
    const R = RARITY[c.r], s = setById[c.set], n = state.cards[c.id] || 0;
    const ownedIds = CARDS.filter(k => (state.cards[k.id] || 0) > 0).map(k => k.id), i = ownedIds.indexOf(id);
    const prev = ownedIds[(i - 1 + ownedIds.length) % ownedIds.length], next = ownedIds[(i + 1) % ownedIds.length];
    const cs = s ? CARDS.filter(k => k.set === s.id) : [], have = cs.filter(k => state.cards[k.id] > 0).length;
    const dupTxt = n > 1 ? `${n} példány — ${n - 1} dupla, összesen +${(n - 1) * DUP_MATS} unikornisszőr a bázisnak` : '1 példány (még nincs duplád)';
    return `<div class="prog-detail r-${c.r}" data-pact="noop">
      <button type="button" class="prog-x" data-pact="subclose" aria-label="Bezár" title="Bezár (Esc)">${IH('close', 18)}</button>
      <div class="prog-dcard">${cardFace(c, true)}</div>
      <div class="prog-ncard-info"><h3>${esc(c.name)}</h3>
        <div class="prog-rar" style="--rc:${R.col}">${R.name} · ${esc(s ? s.name : '')}</div><p>${esc(c.text)}</p>
        <div class="prog-dup">${IH('chocofrog', 18)} ${dupTxt}</div>
        ${s ? `<div class="prog-dset${have === cs.length ? ' done' : ''}">${IH(s.icon, 18)} Sorozat: ${have} / ${cs.length} · ${have === cs.length ? 'aktív bónusz' : 'ha teljes'}: ${esc(s.fxText)}</div>` : ''}
        <div class="prog-dnav">${ownedIds.length > 1 ? `<button type="button" class="prog-btn" data-pact="card" data-id="${prev}" title="Előző (←)">${IH('arrow_left', 16)} Előző</button>` : ''}
          ${btn('subclose', 'Vissza', 'prime')}
          ${ownedIds.length > 1 ? `<button type="button" class="prog-btn" data-pact="card" data-id="${next}" title="Következő (→)">Következő ${IH('arrow_right', 16)}</button>` : ''}</div>
      </div></div>`;
  }
  function albumFeats() {
    const doneN = FEATS.filter(f => state.feats[f.id]).length;
    let h = `<div class="prog-sum">${IH('trophy', 22)} ${doneN} / ${FEATS.length} teljesítmény</div><div class="prog-feats">`;
    for (const f of FEATS) {
      const ok = !!state.feats[f.id];
      let bar = '';
      if (!ok && f.prog) {
        let p = [0, 1]; try { p = f.prog(state.st); } catch (e) { /* ignore */ }
        const cur = Math.min(p[0], p[1]);
        bar = `<div class="prog-bar"><i style="width:${Math.round(cur / p[1] * 100)}%"></i><span>${cur} / ${p[1]}</span></div>`;
      }
      h += `<div class="prog-feat${ok ? ' ok' : ''}">
        <div class="prog-fic">${IH(ok ? f.icon : 'lock', 40)}</div>
        <div class="prog-ftx"><b>${esc(f.name)}</b><span>${esc(f.desc)}</span>${bar}</div>
        <div class="prog-frw">${featRewardHtml(f)}</div>
      </div>`;
    }
    return h + '</div>';
  }
  function albumLetters() {
    const got = LETTERS.filter(l => state.letters[l.id] && !queued('letter', l.id));
    let h = `<div class="prog-sum">${IH('letter', 22)} ${got.length} / ${LETTERS.length} levél</div><div class="prog-letters">`;
    for (const l of LETTERS) {
      if (got.includes(l)) h += `<button type="button" class="prog-lrow" data-pact="letter" data-id="${l.id}"><span class="prog-lseal">${IH('seal', 40)}<i>${IH(l.seal, 20)}</i></span><span><b>${esc(l.title)}</b><small>${esc(l.from)}</small></span></button>`;
      else h += `<div class="prog-lrow locked"><span class="prog-lseal">${IH('letter', 40)}</span><span><b>Lepecsételt levél</b><small>${esc(l.when)}</small></span></div>`;
    }
    return h + '</div>';
  }
  function showAlbum(hostEl, onClose) {
    let tab = 'cards', panel = null, sub = null, subCard = null, bodyScroll = 0;
    const close = () => {
      if (tab === 'cards') state.newCards = {}; // the "ÚJ" marks were seen
      save(); closeLayer();
      if (typeof onClose === 'function') { try { onClose(); } catch (e) { console.error(e); } }
    };
    const render = () => {
      const body = tab === 'cards' ? albumCards() : tab === 'feats' ? albumFeats() : albumLetters();
      const T = (id, label) => `<button type="button" class="prog-tab${tab === id ? ' on' : ''}" data-pact="tab" data-id="${id}">${label}</button>`;
      panel.innerHTML = `<div class="prog-album">
        <div class="prog-ahead"><h2>${IH('frogbox', 30)} Csokibéka-album</h2>${btn('close', IH('close', 18) + ' Bezár', 'close')}</div>
        <div class="prog-tabs">${T('cards', 'Kártyák')}${T('feats', 'Teljesítmények')}${T('letters', 'Levelek')}</div>
        <div class="prog-abody">${body}</div>
        ${sub ? `<div class="prog-sub" data-pact="subclose">${sub}</div>` : ''}
      </div>`;
      // keep the list where it was when a card / letter opens or closes on top of it
      const b = panel.querySelector('.prog-abody'); if (b && bodyScroll) b.scrollTop = bodyScroll;
      const f = panel.querySelector(sub ? '.prog-sub [data-pact="subclose"].big, .prog-sub [data-pact="subclose"].prime' : null);
      if (f) try { f.focus({ preventScroll:true }); } catch (e) { /* ignore */ }
    };
    const keepScroll = () => { const b = panel.querySelector('.prog-abody'); if (b) bodyScroll = b.scrollTop; };
    const openSub = html => { keepScroll(); sub = html; render(); };
    const closeSub = () => { sub = null; subCard = null; render(); };
    try {
      backfill();
      panel = openLayer(hostEl, 'prog-albumlayer', e => {
        if (e.key === 'Escape') { if (sub) closeSub(); else close(); }
        else if (subCard && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          const b = panel.querySelector(`.prog-dnav [data-pact="card"]:${e.key === 'ArrowLeft' ? 'first' : 'last'}-child`);
          if (b) b.click();
        } else if ((e.key === 'Enter' || e.key === ' ') && document.activeElement && panel.contains(document.activeElement)) document.activeElement.click();
      });
      panel.addEventListener('click', e => {
        const t = e.target.closest('[data-pact]'); if (!t) return;
        const a = t.dataset.pact;
        if (a === 'close') close();
        else if (a === 'tab') {
          if (tab === 'cards') state.newCards = {};
          tab = t.dataset.id; sub = null; subCard = null; bodyScroll = 0; render();
          const b = panel.querySelector('.prog-abody'); if (b) b.scrollTop = 0;
        } else if (a === 'card') {
          if (!cardById[t.dataset.id]) return;
          subCard = t.dataset.id;
          if (state.newCards[subCard]) delete state.newCards[subCard];
          openSub(cardDetail(subCard));
        } else if (a === 'letter') {
          const l = letterById[t.dataset.id]; if (!l) return;
          subCard = null;
          openSub(`<div class="prog-n-letter" data-pact="noop"><button type="button" class="prog-x" data-pact="subclose" aria-label="Bezár" title="Bezár (Esc)">${IH('close', 18)}</button>${letterHtml(l)}${btn('subclose', 'Vissza', 'big')}</div>`);
        } else if (a === 'subclose') closeSub();
      });
      render();
    } catch (e) {
      try { console.error('PROG.showAlbum', e); } catch (e2) { /* ignore */ }
      closeLayer();
      if (typeof onClose === 'function') onClose();
    }
  }

  /* ================= small queries ================= */
  function relicUnlocked(key) { const f = RELIC_FEAT[key]; return !f || !!state.feats[f.id]; }
  function relicLockText(key) {
    const f = RELIC_FEAT[key];
    if (!f || state.feats[f.id]) return '';
    return `Teljesítmény kell hozzá: ${f.name} — ${f.desc}`;
  }
  function isNew(kind, key) {
    if (kind === 'relic') return !!RELIC_FEAT[key] && relicUnlocked(key) && !state.seen.relic[key];
    if (kind === 'card') return !!state.newCards[key];
    return false;
  }
  function markSeen(kind, key) {
    try {
      if (kind === 'relic') { if (!state.seen.relic[key]) { state.seen.relic[key] = 1; save(); } }
      else if (kind === 'card') { if (state.newCards[key]) { delete state.newCards[key]; save(); } }
    } catch (e) { /* ignore */ }
  }
  function mod(key) {
    let s = 0;
    for (const set of SETS) if (set.fx[key] && setDone(set)) s += set.fx[key];
    return s;
  }
  const safe = (fn, d) => (...a) => { try { return fn(...a); } catch (e) { return d; } };

  return {
    event,
    hasNotices: safe(() => { backfill(); return state.queue.some(n => noticeHtml(n) !== null); }, false),
    showNotices, showAlbum,
    relicUnlocked: safe(relicUnlocked, true),
    relicLockText: safe(relicLockText, ''),
    isNew: safe(isNew, false),
    markSeen,
    mod: safe(mod, 0),
    cardCount: safe(() => ({ owned:owned(), total:CARDS.length }), { owned:0, total:CARDS.length }),
    houseWins: safe(() => { const o = {}; for (const h of HOUSES) o[h] = state.st.houseWins[h] || 0; return o; }, { gr:0, ho:0, hu:0, ma:0 }),
    // read-only data for the test page and the lead's name list
    CARDS, SETS, FEATS, LETTERS, RARITY, KEY, cardArt:art,
  };
})();
