# Roxfort védelmében — feltöltés, telepítés, mentés

Harry Potter témájú tower defense + roguelike, böngészőben fut. Ez a leírás azt
mutatja meg, hogyan kerül fel a GitHub Pages-re (puxi63), hogyan frissíted, és hogyan
telepíthető appként telefonra vagy gépre.

> **Rajongói játék.** Nem kereskedelmi célú, ingyenes rajongói munka. A Harry Potter
> nevek és szereplők jogai J.K. Rowlingé és a Warner Bros.-é; a játék nem áll
> kapcsolatban velük, és nem kér pénzt semmiért.

---

## 1. A feltöltendő mappa elkészítése

A projekt mappájában (`T:\project\files\roxfort-vedelem`) futtasd:

```
python tools\make-upload.py
```

Ez újra létrehozza a `feltoltes` mappát, és csak azt teszi bele, ami a játékhoz kell:
`index.html`, `manifest.webmanifest`, `sw.js`, `OLVASSEL.md`, és az `icons`, `css`,
`js` mappák. A végén kiírja a fájlok listáját és az összméretet.
**Mindig a `feltoltes` mappa tartalmát töltsd fel**, ne a projekt mappát.

## 2. Első feltöltés a GitHub Pages-re (webes felületen)

1. Lépj be a github.com oldalon (puxi63).
2. Jobb felül **+ → New repository**. Név: `roxfort-vedelem`, legyen **Public**,
   a többi maradhat alapon. **Create repository**.
3. Az üres tároló oldalán kattints az **uploading an existing file** linkre
   (vagy később: **Add file → Upload files**).
4. Nyisd meg a Windows Intézőben a `feltoltes` mappát, jelöld ki **a benne lévő összes
   fájlt és mappát** (Ctrl+A), és húzd be a böngészőablakba. A mappák (`icons`, `css`,
   `js`) a szerkezetükkel együtt feltöltődnek.
5. Lent **Commit changes**.
6. **Settings → Pages**: Source = `Deploy from a branch`, Branch = `main`,
   mappa = `/ (root)` → **Save**.
7. 1–2 perc múlva elérhető: **https://puxi63.github.io/roxfort-vedelem/**

## 3. Frissítés később

1. Nyisd meg az `sw.js` fájlt, és az elején emeld meg a számot:
   `const VERSION = 1;` → `const VERSION = 2;` (minden kiadásnál eggyel több).
2. Futtasd újra: `python tools\make-upload.py`
3. GitHubon a tárolóban **Add file → Upload files**, húzd be újra a `feltoltes`
   mappa teljes tartalmát (a régi fájlokat felülírja), **Commit changes**.
4. Pár perc múlva a játék első indításkor letölti az új változatot a háttérben;
   **a következő indításkor** (vagy egy frissítés után) már az új fut.

Ha elfelejted megemelni a `VERSION` számot, a telepített app és a böngésző a régi,
eltárolt változatot használja tovább.

Ha egy fájlt kitöröltél a játékból, a GitHubon is töröld ki kézzel (a fájlra
kattintva a kuka ikonnal) — a feltöltés csak hozzáad és felülír, nem töröl.

## 4. Telepítés appként

A játék telepíthető webalkalmazás (PWA): saját ikonja van, böngészősáv nélkül,
saját ablakban indul, és az első betöltés után **internet nélkül is működik**.

- **Windows, Chrome vagy Edge:** nyisd meg a címet, a címsor jobb szélén megjelenik
  egy kis telepítés ikon (monitor lefelé mutató nyíllal) → **Telepítés**. Vagy a
  három pont menü → *Mentés és megosztás → Oldal telepítése alkalmazásként* (Chrome),
  illetve *Alkalmazások → Webhely telepítése alkalmazásként* (Edge). Utána a Start
  menüből és az asztalról is indítható.
- **Android, Chrome:** nyisd meg a címet → jobb felül a három pont →
  **Alkalmazás telepítése** (vagy *Hozzáadás a kezdőképernyőhöz*). Fektetett
  (vízszintes) képernyőn a legjobb.
- **iPhone / iPad, Safari:** nyisd meg a címet Safariban → **Megosztás** gomb
  (négyzet felfelé nyíllal) → **Hozzáadás a Főképernyőhöz** → Hozzáadás.

### Telefonon

A játék magától felismeri a telefont/tabletet (érintőképernyő, egér nélkül), és
telefonos nézetre vált; gépen — érintőképernyős laptopon is — minden marad a régi.

- **Fekvő helyzetben** játszható; álló helyzetben a játék kéri, hogy fordítsd el.
- Az első koppintásra teljes képernyőre vált (Androidon). iPhone-on a
  *Hozzáadás a Főképernyőhöz* adja a teljes képernyőt.
- **Építés, fejlesztés:** a körben az első koppintás megmutatja a leírást
  („Koppints újra”), a második végrehajtja. A skillfán ugyanígy: első koppintás =
  leírás, második = vásárlás.
- A koppintásnak nem kell pontosnak lennie: az építési hely, a torony, a hős és a
  hullámkoponya közelébe bökve is eltalálja.
- **Mégse gomb** jobb oldalt (a jobb klikk / Esc helyett), amíg valami ki van jelölve.
- **Hosszan nyomva** egy ikonon megjelenik a leírása.
- Gyorsbillentyűk telefonon nincsenek, mindenre van gomb.

Teszteléshez gépen is bekapcsolható: a cím végére `?mobile=1` (kikapcsolás: `?mobile=0`).

## 5. Mentés letöltése és betöltése (Mentés gomb)

A haladás (folyamatban lévő menet, házpontok és csillagfa, a bázis, hangbeállítások)
a böngésző tárolójában van, **külön minden böngészőben és eszközön**. A telepített
app és a böngészős változat ugyanazon a gépen ugyanazt a tárolót használja.

A címképernyőn a **Mentés** (ládika ikonos) gomb ablakot nyit:

- **Mentés letöltése** — letölt egy `roxfort-vedelem-mentes-ÉÉÉÉ-HH-NN-ÓÓPP.json`
  fájlt. Ezt érdemes néha elmenteni (pl. a böngészőadatok törlése előtt).
- **Mentés betöltése** — válassz ki egy korábban letöltött mentésfájlt. A játék
  ellenőrzi, majd megkérdezi, biztosan betöltöd-e, mert **felülírja a mostani
  haladást**. Igen esetén a játék újraindul a betöltött állással.

Így viheted át a játékállást egyik gépről a másikra, vagy a telefonra (a fájlt
például e-mailben vagy felhőtárhelyen át).

## 6. Tipp laptopra (GeForce MX150): „Nagy teljesítmény” grafika

Ha a laptopban külön NVIDIA kártya is van (pl. GeForce MX150), a Windows alapból a
gyengébb beépített Intel grafikát adhatja a böngészőnek, és a nagy csatáknál
akadhat a játék. Így állíthatod át:

1. **Gépház → Rendszer → Kijelző → Grafika** (Windows 11; Windows 10-en:
   Gépház → Rendszer → Kijelző → *Grafikus beállítások*).
2. Keresd meg a listában a **Google Chrome**-ot vagy a **Microsoft Edge**-et (ha
   nincs ott: *Alkalmazás hozzáadása / Tallózás*, és válaszd ki a `chrome.exe` /
   `msedge.exe` fájlt).
3. Kattints rá → **Beállítások** →
   **Nagy teljesítmény** (NVIDIA GeForce MX150) → **Mentés**.
4. Zárd be **teljesen** a böngészőt (minden ablakát), és indítsd újra.

A telepített app ugyanazt a böngészőt használja, úgyhogy rá is érvényes. Laptopon
töltőre dugva is gyorsabb a játék. Érdemes ellenőrizni, hogy a böngészőben be van-e
kapcsolva a *Hardveres gyorsítás használata, ha elérhető* (Beállítások → Rendszer).

## 7. Xbox kontroller

A játék Xbox (vagy más szabványos) kontrollerrel is végigjátszható, egér nélkül.
Dugd be (vagy párosítsd Bluetooth-on), és nyomj meg rajta egy gombot: megjelenik a
„Kontroller csatlakoztatva” felirat. Amíg a kontrollert használod, arany keret
mutatja, mi van kijelölve; ha megmozdítod az egeret, a játék visszavált egérre.

**Csatában**

| Gomb | Mit csinál |
| --- | --- |
| Bal kar / D-pad | a jelölő a következő építési helyre, védőre, a védelmezőre vagy a hullám-koponyára ugrik |
| A | kiválasztás: építő kör, fejlesztő gyűrű, hullám indítása |
| A körben: kar / D-pad, A | szövetséges építése, fejlesztés, szakosodás, eladás |
| B | mégse (bezárja a kört, a kijelölést, a célzást) |
| X | a kijelölt varázslat vagy bájital; utána a bal karral célzol, A: varázslás |
| LB / RB | váltás a varázslatok és bájitalok között |
| Y | Roxfort védelmezője: célozz, A: odasétál. Kijelölve LB / RB és X: képességpont |
| Jobb kar gomb (benyomva) | a védelmező patrónusa |
| RT | következő hullám |
| LT | gyorsítás |
| Menü gomb | szünet és menü |
| Nézet gomb | taktikai szünet |
| Bal kar gomb (benyomva) | ellenfelek és irányítás (súgó) |

**Menükben**: kar / D-pad mozgatja a kijelölést, A: kiválasztás, B: vissza,
LB / RB: fülek (pl. a térkép fejezetei, az album), a csúszkák balra / jobbra
állíthatók, a jobb kar görget. A bázison és a csillagfán a kar a helyiségek /
csillagok között ugrál, a jobb kar mozgatja a képet, LT / RT nagyít, X a következő
fejleszthetőre ugrik (a bázison Y: a helyiségek listája).
