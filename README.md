# CutKit

Egyszerű videóvágó kezdőknek, ami teljes egészében a böngészőben fut. Nincs szerver: a videó nem hagyja el az eszközt.

- Több videó behozása, kettévágás, a széle levágása, törlés, sorrend, némítás, visszavonás
- **Egyszerű nézet:** alapból csak a vágás gombjai látszanak. Minden más a „Több eszköz” listában van, egymondatos leírással; amit gyakran használsz, kitűzheted az eszköztárra
- **Kereső és javaslatok:** a „Több eszköz” ablakban hétköznapi szavakkal is lehet keresni („halk”, „zajos”, „vízjel”). A program rövid mintákból megnézi a felvételt, és ha rázkódik, sötét, szemcsés, halk vagy zajos, ajánl hozzá eszközt. A küszöböket 21 felvételen állítottam be, köztük 8 valódin
- **Gyors mentés:** a videó adatait újrakódolás nélkül másolja, így nem romlik a minőség, és hosszú 4K anyagnál is gyors. H.264, HEVC és VP9 videónál a vágások körüli pár kockát újrakódolja, így képkockára pontos. Ha ezt az eszköz nem tudja (pl. nincs HEVC-kódolója), a vágás a megelőző kulcskockára kerül; a program kiírja, ez mekkora eltérés
- **Újrakódolás:** képkockára pontos, választható felbontással, a gép saját (hardveres) kódolójával
- **Mentés megadott méretre:** például „férjen bele 100 MB-ba”; a felbontást is ehhez választja, és ha a kódoló túllövi, kisebbel újrapróbálja (legfeljebb négyszer)
- **Csak a hang mentése** M4A fájlba
- **Hangjavítás** (mindkét mentéssel): egyenletes hangerő a YouTube-on megszokott −14 LUFS szinten, és a háttérzaj csökkentése. Az állandó zúgást egy egyszerű szűrő veszi ki, a szelet és az utcazajt egy neurális háló (DeepFilterNet3, kb. 8 MB, első használatkor töltődik le). Saját próbán (magyar felolvasás, 5 dB jel/zaj) a háló szélnél 12,4, utcazajnál 9,4 dB-ig tisztított, az egyszerű szűrő 4,7 és 5,9 dB-ig; más emberek beszéde és a visszhang ellen egyik sem segít érdemben. A „teltebb beszédhang” kicsit mélyíti a hangot, fogja a sziszegést és enyhén kompresszál. Mentés előtt meghallgatható, gyors mentésnél a kép érintetlen marad
- **Képjavítás** (újrakódoláskor): fényerő, kontraszt, fehéregyensúly és színek automatikusan, felvételenként elemezve és időben simítva; mentés előtt előtte-utána csúszkával megnézhető
- **Rendbetétel egy gombbal:** hosszú szünetek, „ööö”-k, hangerő és zaj; előbb megmutatja, mit talált
- **Vezetett mód és bemutató:** a kezdőlapról indítva lépésenként végigvezet egy YouTube-videón vagy egy Shortson, a mintavideón pedig ki is próbálható a vágás
- **Ellenőrzés mentés előtt:** fekete kép, hosszú csend, recsegő hang, felvillanó darab, halk vagy néma videó, megmaradt jegyzet; a fölösleges részek pipával kivághatók. A torz hangot tömörített beszéden mértem ki: téves riasztás nem volt, az erős torzítást megfogja, az enyhét nem
- **Kivágott részek:** minden, ami a felvételekből kimaradt, megnézhető, és egy gombbal visszatehető a helyére
- **Átnyúló hang (J- és L-vágás):** a következő jelenet hangja már a váltás előtt megszólal, vagy az előzőé még tovább szól; a kép vágása és a videó hossza nem változik
- **Hang úsztatása:** darabonként felerősödik az elején, elhalkul a végén (a Hangerő ablakban)
- **Darab másolása:** egy gombbal vagy a `D` billentyűvel
- **Élő közelítések:** hosszú, egy helyből felvett beszédnél a kép lassan közelít és távolodik; kettévágás után sem ugrik
- **Hullámforma az idősávon:** a darabok alján látszik, hol szól a hang; a felvétel hangos részeihez mérve, így a halkan felvett beszéd is látszik
- **Könnyű előnézet:** nagy (jellemzően 4K-s) felvételről kisebb, 960 képpontos másolat készül a háttérben, sűrű kulcskockákkal; a lejátszó azt mutatja, a mentés mindig az eredetiből készül
- **Lépések:** minden módosítás névvel, sorban; bármelyikre vissza lehet ugrani, és onnan előre is
- **Tárhely:** mi mennyi helyet foglal a böngészőben (letöltött modellek, félbehagyott vágások, előnézetek), és onnan törölhető
- **Eszközpróba:** egy koppintással kiderül, mit tud a telefon vagy a gép (formátumok, kódolási sebesség, tárhely, képhatások, felirat), és mi nem fog menni rajta
- **Valami nem ment?** Összeírja egy hiba adatait (változat, böngésző, a videók formátuma, az utolsó hibák), a fájlnevek és a beírt szövegek nélkül. A felhasználó másolja ki és küldi el; a program magától semmit sem küld
- **Rejtett eszközök:** amit valaki sosem nyit meg, azt elrejtheti a listából; a kereső továbbra is megtalálja
- **Nézőpéldány és vélemények:** kis méretű (480p, percenként kb. 7 MB) videó, az idővel a képen. A visszaküldött „1:23 ez hosszú” sorok bemásolva jegyzetté válnak az idősávon, akkor is a jó jelenetnél, ha közben tovább vágtál
- **Mentett változatok:** a vágás korábbi állapotai, névvel; folytatáskor a program magától is eltesz egyet
- **Gyorsbillentyűk:** J-K-L, ugrás vágásról vágásra, szélek levágása; a `?` mutatja a listát
- **Képes áttekintő:** a darabok képpel, húzással átrendezve, több darab egyszerre is kijelölhető (áthelyezés, hangerő, némítás, törlés); **jegyzetek** az idősávon; **beállítás átvitele** a többi darabra
- **Gyors válogatás:** nézés közben (akár 2×-es sebességgel) két gombbal jelölhető, mi kell és mi nem
- **Jelenetekre darabolás:** ott vágja ketté az anyagot, ahol a kép vált. Próbán, 30 valódi felvételből összevágott videóban mind a 29 váltást megtalálta, téves nélkül; a lassú átúszást nem ismeri fel
- **Videó fotókból:** a kiválasztott képekből lassan közelítő-távolodó, átúszó összeállítás készül, fekvő, álló vagy négyzetes alakban; zenével a váltások ütemre esnek. Kész videó végére is tehetők fotók
- **Videó hangból:** podcastból vagy más hangfelvételből egy állóképes videó, előtte a beszédre mozgó hanghullámmal; utána ugyanúgy vágható. Az M4A hang változatlanul kerül bele, 20 percnyi MP3 átalakítása kb. fél perc
- **Mozgó hanghullám:** rendes videóra is rátehető; a videó saját hangjára mozog, a zenére nem
- **Címkártya:** színes lap nagy szöveggel két jelenet között; a színe, a szövege és a hossza később is módosítható
- **Feliratfájl behozása:** kész SRT vagy VTT, telefonon is; a régi, nem UTF-8-as magyar fájlok is jók. Ha a vágatlan felvételhez készült, a sorok a jelenetekkel együtt a helyükre kerülnek
- **Csendek kivágása:** megkeresi a beszéd szüneteit zajos felvételen is, és egy gombnyomásra kiveszi őket
- **Bakik kivágása:** felvétel közben dupla tapssal jelölhető az elrontott mondat. A program megkeresi, hol kezdődött ugyanaz a mondat először, és onnan az újrakezdésig vág
- **Ismételt mondatok (gépen):** a leírt szövegből megkeresi, mit mondtál el többször, és mondatonként kiválasztható, melyik maradjon. Próbán, két különböző beszélő felismert szövegéből összerakva 19 ismétlésből 17–18-at talált meg, 131 különböző mondaton téves riasztás nem volt
- **Célhossz:** a kért időhöz megmutatja, mi maradhat ki: szünetek, „ööö”-k, ismételt mondatok, egy kis gyorsítás, végül (gépen) a legkevésbé fontos mondatok. A mondatokat a visszatérő témaszavakból becsüli; 50 magyar lexikoncikken próbálva a szöveg ötödét kihagyva a téma szavainak 12,5%-a veszett el, találomra választva 20,9%
- **Mondatok átrendezése (gépen):** a leírt mondatokat húzással vagy koppintással lehet máshová tenni, és a videó követi
- **Ízelítő az elejére:** egy jó pillanat másolata a videó legelejére, átmenettel; leírt szövegnél ajánl is részleteket
- **Keresés és kisípolás (gépen):** a leírt szövegben kereshető bármi, ékezet nélkül is; a megjelölt szó helyén sípszó szól, a feliratban csillag áll
- **Tempóellenőrzés:** megmutatja, hol nem történik sokáig semmi a képen (vágás, cím, bevágás, ráközelítés vagy nagyobb mozgás)
- **Vágás szövegből (gépen):** a program leírja, mi hangzik el, és amit a szövegben áthúzol, az a videóból is kikerül. Egész mondatnál a szünetben vág; folyó beszédből kivett egyetlen szónál próbán (61 vágás) kétharmada volt teljesen tiszta. A hezitálást („ööö”) a hangból ismeri fel, a „hát”, „ugye” és társaik egy gombbal jelölhetők
- **Vágások elrejtése** (újrakódoláskor): a kivágott részek helyén váltakozó, 15%-os ráközelítés, így nem ugrik a kép; a helye koppintással állítható, és a lejátszóban is látszik
- **Kimerevített kép** 1–5 másodpercre, mindkét mentéssel kockapontosan
- **Visszafelé:** a darab megfordított másolata készül el, hang nélkül, ezért a lejátszóban is folyamatos
- **Forgatás:** az oldalt vagy fejjel lefelé álló felvétel negyedfordulatonként, azonnal és veszteség nélkül (csak a fájl fejlécében lévő irány változik; MP4 és MOV)
- **Szintezés és körbevágás:** ferde kép kiegyenesítése, közelítés, húzással igazítva; újrakódolással
- **Ráközelítés egy részletre:** a kép lágyan odaúszik, ahová koppintasz, majd vissza; újrakódolással
- **Kép alakja és szélei:** álló videóból fekvő 16:9-es, a fekete sávok helyén a kép elmosott mása; Shortsnál a teljes kép is megtartható ugyanígy
- **Színstílusok:** hat kész stílus; a lejátszó és a mentés ugyanazt a számítást használja. Saját színfájl (LUT, `.cube`) is betölthető: a mentés a pontos kockával számol, a lejátszó egy görbével és egy mátrixszal közelíti (egy jellemző filmes stílusnál átlagosan 3%-on belül)
- **Finom gyorsítás:** 5–20%, változatlan hangmagassággal, akár az egész videóra. Gyors mentésnél a kép kockái érintetlenek, csak sűrűbben követik egymást
- **Sebesség:** egy darab 0,25×-től 8×-ig. Gyorsítva 2×-ig a beszéd hangmagassága megmarad, fölötte és lassítva a darab néma. Gyors mentésnél csak az érintett rész kódolódik újra
- **Sima lassítás:** 2–8×, új képkockákkal a meglévők között. A két szomszédos kocka közti mozgást kis foltokból becsüli (DIS), a köztes képet a videókártya rajzolja; letölteni nem kell hozzá semmit. Hat próbán (öt felvétel kihagyott kockáin) ötször közelebb járt a valódihoz, mint a RIFE 4.9 neurális háló, egy szálon nagyjából tizedannyi idő alatt. Gyors, kusza mozgásnál a kép torzulhat
- **Fokozatos tempó:** a darab lágyan gyorsul vagy lassul (négyféle ív), hang nélkül, új másolatként
- **Átmenetek:** két jelenet egymásba úszik, feketén át vált, oldalra csúszik, közelítve lép át vagy gyorsan elrántja a képet; a videó hossza nem változik, és gyors mentéssel is megy
- **Felvételek összeszínezése:** egy kiválasztott felvételhez igazítja a többi fehéregyensúlyát, élénkségét, kontrasztját és világosságát. Próbán, szándékosan elrontott valódi felvételeken a színeltérés (CIE ΔE) a legrosszabb esetben (túl meleg kép) átlagosan 17,5-ről 3,7-re csökkent
- **Szemcsés kép tisztítása:** az álló részeken több kocka átlagából, a mozgókon térben simítva; a zaj erősségét magától méri. Próbán, két valódi felvételre tett erős zajjal a PSNR 26-ról 30–33 dB-re nőtt
- **Osztott képernyő:** két–négy videó vagy fotó egymás mellett, vagy előtte-utána csúszkával
- **Logó** a sarokban, az intró és az outró kivételével; ehhez a teljes videót újra kell kódolni
- **Címek:** névtábla alul vagy nagy cím középen, beúszva. A jelenethez kötődik, tehát későbbi vágás után is a helyén marad, és álló Shortsban is igazodik a képhez. Gyors mentésnél csak a cím alatti pár másodperc kódolódik újra; 10 bites (HDR) felvételnél teljes újrakódolás kell
- **Szabad elhelyezés:** a cím és a bevágott kép az előnézeten bárhová húzható és átméretezhető
- **Követő felirat:** egy címke, ami együtt mozog egy emberrel vagy tárggyal; egy koppintás után magától követi, és Shortsban, közelítéskor is a helyén mutat
- **Gépelt szöveg:** a cím betűnként jelenik meg, villogó kurzorral
- **Útvonal térképen:** két–hat város között végigfutó vonal pont, repülő vagy autó jellel, világos vagy sötét térképen; a hang közben megy tovább. 24 000 település kereshető (a magyarok ezer lakostól, az ismert külföldi városok magyar nevükön is), a hiányzó hely a térképre koppintva is megadható. A térkép első használatkor töltődik le (kb. 1 MB), utána net nélkül is megvan
- **QR-kód a képen:** beolvasható link, szabadon elhelyezve; a tömörített videóból visszaolvasva is ellenőrizve
- **Animált diagram:** soronként beírt adatokból kinövő oszlopok vagy sávok, vagy végigfutó vonal
- **Lista és visszaszámláló** a címek között, **Tetszik és Feliratkozás gomb**, amit egy kurzor meg is nyom, és **haladásjelző csík**
- **Felirat a teljes videóhoz (gépen):** a leírt beszédből javítható sorok, SRT-fájlként a YouTube-hoz, vagy a képre írva
- **Angol felirat a magyarból (gépen):** a javított magyar sorokból, külön SRT-fájlba. A fordító (118 MB) egyszer, külön gombbal töltődik le, és a gépen fut. Vázlatot ad: 15 mondatos próbán nagyjából háromnegyede lett jó; a számot, mértéket, nevet tartalmazó sorokat megjelöli, mert ott téved a legtöbbet
- **Német felirat (gépen):** az átnézett angolból, mert ahhoz van jó, szabadon használható fordító (112 MB, külön gombbal). Helyes angol mondatokon próbálva 20-ból 18 lett rendben; a nézőt magázza, a „like” gombot gyakran félrefordítja, az ilyen sort megjelöli
- **Angol hangalámondás (gépen):** a kijavított angol sorokat gépi hang olvassa fel a mondatok helyén, és egy a videóval pontosan egyforma hosszú M4A-fájl készül, kérésre a zenével együtt. A felolvasó (93 MB) külön gombbal töltődik le. Próbán a 18 felolvasott mondat szavainak 98%-át ismerte vissza a beszédfelismerő; egy szálon kb. annyi idő alatt készül el, ameddig a beszéd tart
- **Remegés elsimítása:** megméri a kamera mozgását, és kockánként visszaigazítja a képet. A kép méretének ±3%-ánál kisebb rázkódás gyakorlatilag eltűnik, a nagyobbnak csak egy része. A kép széléből 6 vagy 15% marad le; a hullámzó (rolling shutter) torzulást nem javítja
- **Zöld háttér cseréje:** a zöld vagy kék vászon helyére szín vagy saját kép kerül, a beszélőre vetülő zöldet is kiveszi
- **Háttér elmosása vagy cseréje zöld vászon nélkül:** a beszélő éles marad, mögé elmosott háttér, kép vagy szín kerül. A gépen fut (kb. 10 MB, első használatkor töltődik le). A kamerának beszélő, közeli embernél jó; távoli vagy több embernél, zsúfolt képen téved. Videókártya nélküli próbagépen 6 mp 1080p 23 mp alatt készült el
- **Fény a beszélőre:** az ember kicsit világosabb, a háttér tőle távolodva sötétebb; három erősséggel, ugyanazzal a kivágó modellel
- **Szöveg az ember mögött:** nagy felirat, amit a beszélő feje és válla eltakar; ugyanaz a kivágó modell készíti, mint a háttér elmosását
- **Felvétel súgógéppel:** kamerafelvétel a programban, közben a szöveg a kép tetején gördül. A „Rontottam” gombra a szöveg visszaáll a mondat elejére, és a rossz rész magától kimarad; telefonon is megy, ha a böngésző tud a saját tárhelyére írni
- **Két kamera:** a két, egyszerre készült felvételt a hangjuk alapján összeigazítja; lejátszás közben a képre koppintva váltható. Végig az első felvétel hangja szól, megszakítás nélkül Az **„Aki beszél, azt mutassa”** gomb magától vált a beszélőre: abból dönt, hogy a hang melyik mikrofonhoz ért oda előbb. Valódi megbeszélésekből összeállított, szimulált kétkamerás próbán az idő 85–100%-ában a beszélőt mutatta; ahol a két kamera egyforma messze van tőlük, ott szól, hogy nem tudja eldönteni. Valódi kamerapárral még nincs kipróbálva.
- **Képernyőfelvétel (gépen):** képernyő, mikrofon és a gép hangja, mellette külön a kamera képe a sarokban. A kamera a vágásokat is követi, utólag áthelyezhető vagy kivehető
- **Nyíl, karika, keret:** ujjal vagy egérrel rajzolt jel a képre, magyarázáshoz
- **Kép vagy videó a képre:** bevágókép teljes képen, vagy kép a képben valamelyik sarokban, miközben az eredeti hang megy tovább; a bevágott videó hangja is bekeverhető. A fotó lassan közelít
- **Arcok kitakarása:** a program megkeresi az arcokat, emberenként egy bélyegképpel mutatja, és mindenkit kitakar, kivéve akit meghagysz. Amit még nem nézett át, arra mentés előtt figyelmeztet. Próbán (négy videó, 3961 arcos képkocka) szemből és félig oldalról minden arcot fedett; tarkót, teljes profilt és nagyon kicsi arcot nem keres, ezért mentés előtt érdemes végignézni
- **Kitakarás kézzel:** rendszám vagy más részlet elmosva vagy feketén. Koppints rá, és „Innen kövesse magától”: addig kíséri, amíg látja; vagy több pontot adsz meg, és köztük mozog
- **Vágás a zene ütemére:** megkeresi a háttérzene ütemeit, és a darabok hosszát úgy állítja, hogy a kép azokra váltson
- **Hangerő darabonként**, 0 és 300% között
- **Háttérzene:** MP3, M4A, WAV, OGG vagy FLAC. Beszéd alatt magától lehalkul (közepes hangerőnél 20 dB-lel a beszéd alá), a rövid zene átúsztatva ismétlődik, a végén elhalkul. A lejátszóban is hallatszik, és a kép ettől még újrakódolás nélkül menthető. Bármelyik ponttól más zene szólhat, átúsztatva, vagy semmilyen
- **Zene a videó végére igazítva:** a szám eleje és a természetes vége is megmarad; a közepéből egész ütemnyit hagy ki vagy ismétel, ha lehet, beszéd alatt. Későbbi vágás után magától újraszámolja
- **Narráció:** felvétel a programban, a videót nézve; alatta a videó hangja és a zene lehalkul
- **Hangeffektek:** hat beépített, kóddal előállított hang, vagy saját fájl
- **Külön mikrofon:** a diktafonnal vagy telefonnal felvett hang a két hang mintázata alapján a videóhoz igazodik, és annak hangja helyett szól
- **Állandó intró és outró:** egyszer kell beállítani, utána új videónál magától bekerül (kikapcsolható). Ha más a formátuma, mint a felvételé, H.264, HEVC és VP9 esetén gyors mentésnél csak az intró kódolódik újra, a felvétel érintetlen marad. Legfeljebb 200 MB; 10 bites (HDR) felvételnél teljes újrakódolás kell
- **YouTube-hoz** (a Mentés ablak fülein):
  - *Feltöltőcsomag:* a videó, az összegyűjtött Shortsok, a bélyegképek, a feliratfájlok és a leírás egy menetben, gépen egy mappába
  - *Shorts:* álló, 9:16-os videó a kiválasztott részből, állítható kerettel, legfeljebb 3 perc; ugyanitt 4:5-ös és négyzetes is az Instagramhoz
  - *Shorts felirata (gépen):* a program leírja, mi hangzik el, soronként javítható, és a képre kerül. A böngészőben fut, a hang nem hagyja el a gépet. A felismerőt (660 MB) külön gombbal, egyszer kell letölteni, közben tovább lehet dolgozni; kb. 2,5 GB memória kell hozzá. Magyar próbán (FLEURS, 150 felolvasott mondat) a szavak 17,6–18%-a volt hibás; a hibák 60%-át a megjelölt sorokban találni
  - *Kiemelt szó és feliratstílusok:* az épp kimondott szó más színű; a felirat lehet egyszerű, szavanként felpattanó, dobozos vagy színes sávos
  - *Javasolt részletek:* önmagukban is érthető, 15–58 másodperces részek a leírt szöveg alapján
  - *Arckövető keret:* a Shorts kerete magától követi a legnagyobb arcot, vagy akire rákoppintasz; kis mozgásnál áll, nagynál lágyan utánamegy
  - *Mozgó keret:* a megadott pontok között úszik
  - *Bélyegkép:* teljes felbontású JPEG egy képkockából, legfeljebb három húzható felirattal, nyíllal és élénkítéssel; az ember kivágva, körvonallal, elmosott, sötétített vagy egyszínű háttér elé is tehető, 2 MB alatt; három változat hasonlítható össze kicsiben, és a tervek a projektben maradnak
  - *Leírás:* a videóról szóló szöveg, a fejezetek és a minden videónál ugyanaz a rész (linkek) egyben másolható
  - *Segédvonalak Shortshoz:* a Google hirdetési ajánlása szerinti biztosan szabad rész kerete
  - *Záróképernyő:* 10–20 másodperces végkép, üres hellyel az ajánlott videóknak és a feliratkozásnak
  - *Bélyegkép-próba:* a bélyegkép a videó címével együtt, ahogy egy videólistában áll: nagyban és kicsiben, világos és sötét háttéren
  - *Átirat és címkék:* az elhangzott szöveg TXT-fájlban, bekezdésekben, a fejezetcímekkel és ha kell, időpontokkal; a visszatérő szavakból és szópárokból címke- és hashtagjavaslat. Behozott feliratból telefonon is
  - *Fejezetek:* leírásba másolható lista, a YouTube szabályainak ellenőrzésével; a fejezetek későbbi vágás után is a helyükön maradnak, és a címük a képen is megjelenhet. A szövegből javaslatot is ad (Utiyama–Isahara-felosztás); alcímekkel tagolt lexikoncikkeken a javasolt határok fele esett valódi témaváltásra, találomra ez 30% lenne
  - *Több Shorts egyszerre:* a részletek listába gyűjthetők, és egy menetben, külön fájlokba készülnek el
- **Saját stílus:** a logó, a zene és a címek színe elmenthető, és új videónál magától bekerül (kikapcsolható)
- **Projektfájl:** a félkész vágás egy `.cutkit` fájlban átvihető másik gépre vagy telefonra, a videókkal együtt vagy nélkülük
- **Automatikus mentés:** az utolsó öt félkész vágás a kezdőlapról folytatható. Gépen, Chrome-ban a videó magától megnyílik; máshol a 200 MB-nál nagyobb fájlt újra ki kell választani
- **HDR-felvételek:** gyors mentéssel HDR maradnak. Újrakódolva hagyományos színű videó lesz belőlük: a böngésző saját átalakítása a középtónusokat kb. 30%-kal sötétebbre veszi, ezt a program egy próbaábrával megméri, és visszaállítja (ITU-R BT.2408 szerinti fehér, a csúcsfények lágyan simulnak)
- **Megnyitás a galériából:** ha Androidon telepítve van, a telefon Megosztás menüjéből is indítható; gépen a „Megnyitás ezzel” listában is ott van
- Telefonon külön elrendezés, telepíthető az asztalra, net nélkül is elindul

## Fejlesztés

```bash
npm install
npm run dev
```

```bash
npm test        # modell és gyors mentés, valódi H.264/HEVC/VP9 fájlokon
npm run e2e     # teljes folyamat böngészőben, gépen és telefonnézetben
```

A képkockára pontos ellenőrzésekhez a tesztek `ffmpeg`-et használnak, ha telepítve van; nélküle ezek kimaradnak.
Az okos mentést egy második dekódolóval is ellenőrzik, ha elérhető: a GStreamer `openh264dec` elemével és a
`libde265-dec265` programmal.

### Hogyan működik az okos mentés?

Másolni csak kulcskockától lehet, ezért a vágás és a következő kulcskocka közti kockákat a böngésző újrakódolja.
Ezek más paraméterkészlettel (SPS) készülnek, mint a felvétel. Két SPS egy sávban szabályos, de a váltásnál több
dekódoló kockákat dob el, ezért az újrakódolt szeletek fejlécét az eredeti SPS szerint írjuk újra; a tömörített
képadat nem változik.

A HEVC-nél az SPS a tömörítés eszközeit is megadja, ezért ott az újrakódolt rész megtartja a sajátját, új
azonosítóval, de az eredetivel egyező képtároló-leírással; a szabvány így nem enged kockát eldobni a váltásnál.
A nyílt GOP-ú felvételek kulcskockáját (CRA) illesztésnél BLA-nak jelöljük, mert az kezd új képsorozatot.

A mentőlap megnyitásakor a program ezen az eszközön ki is próbál egy illesztést, és ha
kocka veszne el vagy a színek eltérnének, visszavált a kulcskockás módra.

## Közzététel

A `main` ágra kerülő kódot a `.github/workflows/deploy.yml` teszteli, buildeli és teszi ki GitHub Pagesre.
Egyszer be kell állítani: **Settings → Pages → Source: GitHub Actions**.

## Felépítés

| Hely | Mit csinál |
| --- | --- |
| `src/map` | Térkép: a csomagolt adatok olvasása, vetület, keresés, az útvonal kirajzolása. Az adatokat a `scripts/terkep.mjs` készíti |
| `src/model` | Idősáv-műveletek és visszavonás, tiszta függvények |
| `src/player` | Előnézet két `<video>` elemmel, hogy a vágásnál ne akadjon |
| `src/media` | Fájl megnyitása darabonkénti olvasással, filmszalag-képek |
| `src/speech` | Beszédfelismerés: letöltés, dekódolás, hezitálás keresése, a felirat tördelése |
| `src/speak` | Angol felolvasás: számok kiírása, kiejtés, időzítés |
| `src/module` | Nagy, külön letöltendő modellek: folytatható, ujjlenyomattal ellenőrzött letöltés, állapot, törlés |
| `src/translate` | Magyar–angol fordítás: darabolás, mondatok, időzítés |
| `src/matte` | Az ember kivágása a háttérből, több szálon |
| `src/project` | Automatikus mentés IndexedDB-be, fájlok újbóli megnyitása |
| `src/faces` | Arckeresés és -követés a böngészőben, emberek szerint csoportosítva |
| `src/picture` | Képjavítás: elemzés mintakockákon, javítás WebGL-lel |
| `src/bitstream` | H.264 és HEVC fejlécek átírása, hogy az újrakódolt kockák az eredeti folyamba illeszkedjenek |
| `src/audio` | Szünet- és bakikeresés (tapsfelismerés, mondatkezdetek összevetése), hangjavítás: zajtanulás és -szűrés, DeepFilterNet3 jelfeldolgozás, BS.1770 hangerőmérés, egyenlítés, csúcsfogó |
| `src/export` | Mentés Web Workerben: `smart` (okos), `fastPlan` (kulcskockás) vagy teljes újrakódolás; a kimenet közvetlenül lemezre megy |

A fájlformátumokat a [Mediabunny](https://mediabunny.dev) kezeli, a kódolást a böngésző WebCodecs API-ja végzi.

Az arckeresés modelljei: [YuNet](https://huggingface.co/opencv/face_detection_yunet) (Shiqi Yu, MIT) és
[SFace](https://huggingface.co/opencv/face_recognition_sface) (Yaoyao Zhong, Apache 2.0); részletek:
`src/faces/models/LICENC.md`. A két arcos tesztvideó az Intel
[sample-videos](https://github.com/intel-iot-devkit/sample-videos) gyűjteményéből való (CC BY 4.0), rövidítve és átméretezve.

## Térképadatok

Partok, határok, tavak, folyók: [Natural Earth](https://www.naturalearthdata.com) 5.1.2, közkincs. Települések:
[GeoNames](https://www.geonames.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), kiválogatva és részben magyar névvel.

## Egyéb modellek

| Mire | Modell | Licenc |
| --- | --- | --- |
| Erős zajszűrés | [DeepFilterNet3](https://github.com/Rikorose/DeepFilterNet) (Hendrik Schröter), [soniqo ONNX-változata](https://huggingface.co/soniqo/DeepFilterNet3-ONNX) | MIT |
| Háttér elmosása | [Longpipe](https://huggingface.co/Longpipe/longpipe) „medium” (Sam Bhattacharyya) | MIT, a súlyokra is |
| Angol felirat | [OPUS-MT hu-en](https://huggingface.co/Helsinki-NLP/opus-mt-hu-en) (Helsinki-NLP), [Xenova ONNX-változata](https://huggingface.co/Xenova/opus-mt-hu-en) | Apache 2.0 |
| Német felirat | [OPUS-MT en-de](https://huggingface.co/Helsinki-NLP/opus-mt-en-de) (Helsinki-NLP), [Xenova ONNX-változata](https://huggingface.co/Xenova/opus-mt-en-de) | CC BY 4.0 |
| Angol hang | [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (hexgrad), [onnx-community ONNX-változata](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | Apache 2.0 |
| Angol kiejtés | a [misaki](https://pypi.org/project/misaki/) szótára (hexgrad) | Apache 2.0 |

Az első kettő és a szótár ennek a tárolónak a része, 16 bites súlyokkal (`src/audio/models`, `src/matte/models`, `src/speak/data`); a fordítókat és a felolvasót a böngésző a Hugging Face-ről tölti le.

## Böngészők

| | Gyors mentés | Újrakódolás |
| --- | --- | --- |
| Chrome, Edge (gép, Android) | igen | igen |
| Safari 26+ (Mac, iPhone) | igen | igen |
| Safari 16.4–18 | igen | csak hang nélküli vagy teljesen némított videónál |
| Firefox (gép) | igen | igen, ha a videó formátumát ismeri |

Kipróbálva, a teljes körrel (megnyitás, vágás, mindkét mentés, megfordítás, cím, zene, térkép, folytatás):

- Chrome, gépen és Android-méretű nézetben; erre fut minden teszt.
- Firefox 162, Linuxon.
- A Safari motorja (WebKitGTK 2.52), Linuxon. Ez nem maga a Safari: a videót ott az Apple saját kódolója dolgozza fel. Valódi iPhone-on, Macen és androidos telefonon még nincs tesztelve; a kezdőlap „Eszközpróba” gombja megmutatja, ott mi megy.

Hosszú anyaggal: egy 12 perces, 2,5 GB-os 4K felvétel 53 szünetének kivágása 12, a gyors mentése 82 másodperc egy négymagos gépen, videókártya nélkül. Full HD-ban a teljes újrakódolása 111 másodperc. A memória közben végig 1 GB körül marad, a kép és a hang a végén is kb. egy ezredmásodpercre együtt van.

Ahol a böngésző eltér a szabványtól, a program nem a nevét nézi, hanem megméri: a vászon színeit (`src/export/colors.ts`), a hangkódoló idejét (`src/export/sound.ts`), a HDR-kép fényerejét (`src/picture/hdr.ts`). Ha a gyors mentés menet közben elakad, magától újrakódolva készül el.

Privát ablakban nincs tárhely: ott a kész videó a memóriában készül, gépen legfeljebb 1,2 GB, telefonon 400 MB (a Chrome-nál van tárhely, de kb. 0,8 GB-nál betelik), és a félbehagyott vágás az ablak bezárásával elvész.

A HEVC okos mentést önálló dekódolók igazolják, böngészőben még nem futott: a tesztkörnyezet Chrome-ja nem kezel HEVC-t.

## Felhasznált beszédfelismerő

A Shorts felirata az [NVIDIA Parakeet TDT 0.6b v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) modellel készül ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), [istupakov ONNX-változatában](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx), ONNX Runtime Web-bel (MIT). A modell nem része ennek a tárolónak: a böngésző a Hugging Face-ről tölti le, rögzített kiadásból, ujjlenyomat-ellenőrzéssel.
