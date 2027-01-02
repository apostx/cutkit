import { useState } from 'react';
import type { IconName } from './icons';

export type ToolId =
  | 'check' | 'leftovers' | 'overview' | 'note' | 'opinions' | 'copy' | 'steps' | 'storage' | 'device' | 'report' | 'versions' | 'proxy' | 'keys' | 'tidy' | 'sort' | 'scenes' | 'silence' | 'bloopers' | 'retakes' | 'target' | 'reorder' | 'teaser' | 'pace' | 'text' | 'speed' | 'smooth' | 'warp' | 'freeze' | 'reverse' | 'left' | 'right' | 'dissolve'
  | 'title' | 'chart' | 'sticker' | 'bar' | 'focus' | 'frame' | 'sign' | 'subtitles' | 'turn' | 'level' | 'steady' | 'green' | 'matte' | 'light' | 'grade' | 'grain' | 'split' | 'look' | 'insert' | 'cover' | 'logo'
  | 'cameras' | 'record' | 'prompter' | 'behind' | 'music' | 'beat' | 'volume' | 'mute' | 'narration' | 'effect' | 'mic'
  | 'end' | 'bookends' | 'style' | 'photos' | 'card' | 'wave' | 'duplicate' | 'bridge' | 'live' | 'tag' | 'qr' | 'map';

export interface ToolInfo {
  id: ToolId;
  icon: IconName;
  name: string;
  /** Rövidebb név a keskeny eszköztárra. */
  short?: string;
  /** Egy mondat kezdőknek: mire jó. */
  about: string;
}

/** Minden, ami az alap vágáson túl van, aszerint csoportosítva, hogy mit szeretne az ember. */
export const TOOL_GROUPS: { name: string; tools: ToolInfo[] }[] = [
  {
    name: 'Áttekintés',
    tools: [
      { id: 'check', icon: 'checkup', name: 'Ellenőrzés mentés előtt', short: 'Ellenőriz', about: 'Megkeresi a fekete képet, a hosszú csendet, a recsegő hangot és az ott maradt morzsákat.' },
      { id: 'pace', icon: 'pace', name: 'Tempóellenőrzés', short: 'Tempó', about: 'Megmutatja, hol nem történik sokáig semmi a képen.' },
      { id: 'leftovers', icon: 'drawer', name: 'Kivágott részek', short: 'Kivágott', about: 'Amit kidobtál, azt itt megnézheted, és visszateheted a helyére.' },
      { id: 'overview', icon: 'cards', name: 'Képes áttekintő', short: 'Áttekint', about: 'Minden darab egymás mellett, képpel; átrendezheted, vagy többet kijelölve egyszerre módosíthatod.' },
      { id: 'note', icon: 'note', name: 'Jegyzet', about: 'Emlékeztető magadnak az idősávon, például „ide kell még egy kép”.' },
      { id: 'opinions', icon: 'opinions', name: 'Vélemények behozása', short: 'Vélemény', about: 'A bemásolt „1:23 ez hosszú” sorokból jegyzet lesz az idősávon.' },
      { id: 'copy', icon: 'copy', name: 'Beállítás átvitele', short: 'Átvitel', about: 'A kijelölt darab hangereje, igazítása vagy tempója a többire is.' },
      { id: 'steps', icon: 'steps', name: 'Lépések', about: 'Mit csináltál sorban; bármelyik lépéshez visszaugorhatsz.' },
      { id: 'versions', icon: 'versions', name: 'Mentett változatok', short: 'Változat', about: 'Eltett korábbi állapotok, amikhez bármikor visszatérhetsz.' },
      { id: 'proxy', icon: 'proxy', name: 'Könnyű előnézet', short: 'Előnézet', about: 'Ha a 4K-s videó akadozik vágás közben, kisebb másolatot játszik le helyette.' },
      { id: 'storage', icon: 'storage', name: 'Tárhely', about: 'Mi mennyi helyet foglal a böngészőben, és mit törölhetsz belőle.' },
      { id: 'device', icon: 'device', name: 'Eszközpróba', short: 'Próba', about: 'Megnézi, mit tud ez a telefon vagy gép, és mi nem fog menni rajta.' },
      { id: 'report', icon: 'report', name: 'Valami nem ment?', short: 'Hiba', about: 'Összeírja egy hiba adatait, hogy elküldhesd. Magától semmit sem küld.' },
      { id: 'keys', icon: 'keys', name: 'Gyorsbillentyűk', short: 'Billentyű', about: 'Melyik gomb mit csinál a billentyűzeten.' },
    ],
  },
  {
    name: 'Gyorsabb vágás',
    tools: [
      { id: 'tidy', icon: 'wand', name: 'Rendbetétel', short: 'Rendbe', about: 'Egy gombbal: szünetek, „ööö”, hangerő és zaj.' },
      { id: 'sort', icon: 'sort', name: 'Gyors válogatás', short: 'Válogat', about: 'Nézés közben két gombbal jelölöd, mi kell és mi nem.' },
      { id: 'scenes', icon: 'scenes', name: 'Jelenetekre darabolás', short: 'Jelenetek', about: 'Ott vágja ketté a hosszú anyagot, ahol vált a kép.' },
      { id: 'silence', icon: 'silence', name: 'Csendek', about: 'Megkeresi és kiveszi a beszéd szüneteit.' },
      { id: 'bloopers', icon: 'clap', name: 'Bakik', about: 'Kivágja, amit felvétel közben dupla tapssal elrontottnak jelöltél.' },
      { id: 'retakes', icon: 'retakes', name: 'Ismételt mondatok', short: 'Ismételt', about: 'Megkeresi, mit mondtál el többször, és te választod ki, melyik maradjon.' },
      { id: 'target', icon: 'goal', name: 'Célhossz', about: 'Megadod, milyen hosszú legyen, és megmutatja, mi maradhat ki.' },
      { id: 'reorder', icon: 'reorder', name: 'Mondatok átrendezése', short: 'Rendez', about: 'A leírt mondatokat máshová húzod, és a videó követi.' },
      { id: 'teaser', icon: 'teaser', name: 'Ízelítő az elejére', short: 'Ízelítő', about: 'Egy jó pillanat a videó legelejére, hogy a néző maradjon.' },
      { id: 'text', icon: 'text', name: 'Szöveg', about: 'Leírja, mit mondasz: kereshetsz benne, és amit áthúzol, azt kivágja vagy kisípolja.' },
      { id: 'speed', icon: 'speed', name: 'Sebesség', about: 'Gyorsítja vagy lassítja a kijelölt darabot, vagy finoman az egész videót.' },
      { id: 'smooth', icon: 'smooth', name: 'Sima lassítás', short: 'Lassít', about: 'Új képkockákat rajzol a meglévők közé, így a lassú felvétel nem akadozik.' },
      { id: 'warp', icon: 'warp', name: 'Fokozatos tempó', short: 'Tempó', about: 'A darab lágyan gyorsul vagy lassul, nem hirtelen.' },
      { id: 'freeze', icon: 'freeze', name: 'Kimerevítés', short: 'Állókép', about: 'Megállítja a képet pár másodpercre, aztán megy tovább.' },
      { id: 'reverse', icon: 'reverse', name: 'Visszafelé', about: 'A kijelölt darab hátulról előre megy, hang nélkül.' },
      { id: 'left', icon: 'left', name: 'Előrébb', about: 'A kijelölt darabot eggyel előrébb teszi.' },
      { id: 'right', icon: 'right', name: 'Hátrébb', about: 'A kijelölt darabot eggyel hátrébb teszi.' },
      { id: 'duplicate', icon: 'copy', name: 'Darab másolása', short: 'Másol', about: 'A kijelölt darab még egyszer, közvetlenül mögé.' },
      { id: 'dissolve', icon: 'dissolve', name: 'Átmenet', about: 'Két jelenet átúszik, átcsúszik vagy közelítve lép át egymásba.' },
    ],
  },
  {
    name: 'A képre',
    tools: [
      { id: 'title', icon: 'title', name: 'Cím', about: 'Névtábla, nagy cím, betűnként gépelt szöveg, lista vagy visszaszámláló.' },
      { id: 'tag', icon: 'tag', name: 'Követő felirat', short: 'Követő', about: 'Egy címke, ami együtt mozog egy emberrel vagy tárggyal.' },
      { id: 'card', icon: 'card', name: 'Címkártya', short: 'Kártya', about: 'Színes lap nagy szöveggel két jelenet között.' },
      { id: 'chart', icon: 'chart', name: 'Animált diagram', short: 'Diagram', about: 'Beírod a számokat, és oszlopok vagy egy vonal nő ki belőlük a képen.' },
      { id: 'map', icon: 'map', name: 'Útvonal térképen', short: 'Térkép', about: 'Térkép, amin egy vonal végigfut két vagy több város között.' },
      { id: 'qr', icon: 'qr', name: 'QR-kód', short: 'QR', about: 'Egy link a képen, amit a néző a telefonjával beolvashat.' },
      { id: 'behind', icon: 'behind', name: 'Szöveg az ember mögött', short: 'Mögé', about: 'Nagy szöveg, amit a beszélő feje és válla eltakar, mintha a szobában volna.' },
      { id: 'sticker', icon: 'sticker', name: 'Tetszik és Feliratkozás', short: 'Tetszik', about: 'Mozgó gomb a képen, amit egy kurzor meg is nyom.' },
      { id: 'focus', icon: 'focus', name: 'Ráközelítés egy részletre', short: 'Ráközelít', about: 'A kép lágyan odaúszik, ahová koppintasz, aztán vissza.' },
      { id: 'live', icon: 'live', name: 'Élő közelítések', short: 'Élő', about: 'Hosszú beszédnél a kép lassan közelít és távolodik, hogy ne legyen merev.' },
      { id: 'sign', icon: 'arrow', name: 'Nyíl és karika', short: 'Nyíl', about: 'Rajzolj a képre, hogy megmutasd, mire figyeljenek.' },
      { id: 'subtitles', icon: 'captions', name: 'Felirat', about: 'Leírja, mit mondasz; fájlba a YouTube-hoz, vagy a képre.' },
      { id: 'turn', icon: 'turn', name: 'Forgatás', about: 'Elfordítja a felvételt, ha oldalt vagy fejjel lefelé áll.' },
      { id: 'level', icon: 'level', name: 'Szintezés és körbevágás', short: 'Szintez', about: 'Kiegyenesíti a ferde képet, vagy közelebb hozza a lényeget.' },
      { id: 'frame', icon: 'frame', name: 'Kép alakja és szélei', short: 'Alak', about: 'Álló videóból fekvő, a fekete sávok helyén elmosott háttérrel.' },
      { id: 'bar', icon: 'bar', name: 'Haladásjelző csík', short: 'Csík', about: 'Vékony csík mutatja, hol tart a videó.' },
      { id: 'wave', icon: 'wave', name: 'Mozgó hanghullám', short: 'Hullám', about: 'A beszéddel együtt mozgó hullám a képen, például podcasthoz.' },
      { id: 'steady', icon: 'steady', name: 'Remegés elsimítása', short: 'Remegés', about: 'Kézből vett, rázkódó felvételt nyugtat meg.' },
      { id: 'matte', icon: 'matte', name: 'Háttér elmosása', short: 'Elmosás', about: 'A beszélő éles marad, mögötte a háttér elmosódik vagy kicserélődik, zöld vászon nélkül.' },
      { id: 'light', icon: 'light', name: 'Fény a beszélőre', short: 'Fény', about: 'Aki a képen beszél, kicsit világosabb lesz, a háttér mögötte sötétebb.' },
      { id: 'green', icon: 'green', name: 'Zöld háttér cseréje', short: 'Háttér', about: 'A zöld vagy kék vászon helyére színt vagy képet tesz.' },
      { id: 'grade', icon: 'grade', name: 'Felvételek összeszínezése', short: 'Színez', about: 'Két kamera vagy két nap képe egyforma színű lesz.' },
      { id: 'grain', icon: 'grain', name: 'Szemcsés kép tisztítása', short: 'Szemcse', about: 'Este, kevés fényben vett felvétel „hangyás” képzaját csökkenti.' },
      { id: 'split', icon: 'splitscreen', name: 'Osztott képernyő', short: 'Osztott', about: 'Két–négy videó egymás mellett, vagy előtte-utána csúszkával.' },
      { id: 'look', icon: 'look', name: 'Színstílus', short: 'Színek', about: 'Meleg, hideg, fakó film, fekete-fehér és társaik.' },
      { id: 'record', icon: 'screen', name: 'Képernyőfelvétel', short: 'Képernyő', about: 'Felveszi, amit a gépeden mutatsz, a kamerád képével a sarokban.' },
      { id: 'prompter', icon: 'prompter', name: 'Felvétel súgógéppel', short: 'Súgógép', about: 'Felveszed magad a kamerával, közben a szöveged gördül a képen.' },
      { id: 'photos', icon: 'photos', name: 'Fotók egymás után', short: 'Fotók', about: 'Több képből lassan mozgó összeállítás, akár a zene ütemére váltva.' },
      { id: 'insert', icon: 'insert', name: 'Kép vagy videó a képre', short: 'Bevágás', about: 'Fotót vagy másik videót mutat, miközben a hangod megy tovább.' },
      { id: 'cover', icon: 'cover', name: 'Kitakarás', about: 'Elmossa az arcokat, a rendszámot vagy amit nem akarsz mutatni.' },
      { id: 'logo', icon: 'logo', name: 'Logó', about: 'A logód végig ott van a kép sarkában.' },
    ],
  },
  {
    name: 'Hang',
    tools: [
      { id: 'music', icon: 'music', name: 'Háttérzene', short: 'Zene', about: 'Zene a videó alá, ami beszéd közben magától lehalkul.' },
      { id: 'beat', icon: 'beat', name: 'Vágás a zene ütemére', short: 'Ütemre', about: 'Úgy állítja a darabok hosszát, hogy a kép a ritmusra váltson.' },
      { id: 'volume', icon: 'volume', name: 'Hangerő', about: 'Halkítja, erősíti, vagy lassan felerősíti és elhalkítja a kijelölt darabot.' },
      { id: 'bridge', icon: 'bridge', name: 'Átnyúló hang', short: 'Átnyúlik', about: 'A következő jelenet hangja már a váltás előtt megszólal, vagy az előzőé még tovább szól.' },
      { id: 'mute', icon: 'mute', name: 'Némítás', short: 'Némít', about: 'Elnémítja a kijelölt darabot.' },
      { id: 'narration', icon: 'mic', name: 'Narráció', about: 'Rámondod a szöveget, miközben nézed a videót.' },
      { id: 'effect', icon: 'effect', name: 'Hangeffekt', short: 'Effekt', about: 'Rövid hang egy pillanathoz: csengő, pukk, taps.' },
      { id: 'cameras', icon: 'cameras', name: 'Két kamera', short: 'Kamerák', about: 'Két géppel felvett jelenet: összeigazítja, és válthatsz a képek között, akár magától arra, aki beszél.' },
      { id: 'mic', icon: 'sync', name: 'Külön mikrofon', short: 'Mikrofon', about: 'Diktafonnal felvett hangot igazít a videóhoz.' },
    ],
  },
  {
    name: 'YouTube és állandó elemek',
    tools: [
      { id: 'end', icon: 'endcard', name: 'Záróképernyő', short: 'Végkép', about: 'Végkép üres hellyel, ahová a YouTube az ajánlott videókat teszi.' },
      { id: 'bookends', icon: 'bookend', name: 'Intró és outró', short: 'Intró', about: 'Egyszer beállítod, és minden új videódba bekerül.' },
      { id: 'style', icon: 'style', name: 'Saját stílus', short: 'Stílus', about: 'A logó, a zene és a címek színe minden videódban ugyanaz.' },
    ],
  },
];

export const ALL_TOOLS = TOOL_GROUPS.flatMap(({ tools }) => tools);

/** Mit tud épp most egy eszköz. */
export interface ToolState {
  run: () => void;
  /** Miért nem használható most; ha használható, nincs. */
  blocked?: string;
  /** Ebben a videóban már használja. */
  used?: boolean;
  /** Más név vagy ikon, ha a dolga is más, pl. némítás helyett „Hang vissza”. */
  name?: string;
  short?: string;
  icon?: IconName;
}

const KEY = 'cutkit-eszkozok';
function savedPins(): ToolId[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? ALL_TOOLS.map(({ id }) => id).filter((id) => saved.includes(id)) : [];
  } catch {
    return [];
  }
}

/** Az eszköztárra kitűzött eszközök, a lista sorrendjében; a böngésző megjegyzi. */
export function usePins(): [readonly ToolId[], (pins: readonly ToolId[]) => void] {
  const [pins, setPins] = useState(savedPins);
  return [pins, (next) => {
    const sorted = ALL_TOOLS.map(({ id }) => id).filter((id) => next.includes(id));
    setPins(sorted);
    try {
      localStorage.setItem(KEY, JSON.stringify(sorted));
    } catch { /* privát ablakban csak erre az alkalomra szól */ }
  }];
}

const OPENED = 'cutkit-hasznalt';
const HIDDEN = 'cutkit-rejtett';
const SAVES = 'cutkit-mentesek';
const readIds = (key: string): string[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};
const keep = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Privát ablakban csak most érvényes.
  }
};

/** Ennyi elkészült videó után már látszik, mit használ valaki, és mit nem. */
const ENOUGH = 3;

export function countSave() {
  keep(SAVES, Number(localStorage.getItem(SAVES) ?? 0) + 1);
}

/** Mit nyitott már meg valaha, és mit rejtett el. A később érkező új eszközök nem lesznek rejtve. */
export function useHabits() {
  const [opened, setOpened] = useState<readonly string[]>(() => readIds(OPENED));
  const [hidden, setHidden] = useState<readonly string[]>(() => readIds(HIDDEN));
  const hide = (ids: readonly string[]) => {
    setHidden(ids);
    keep(HIDDEN, ids);
  };
  return {
    opened,
    hidden,
    hide,
    /** Amit megnyit, az onnantól a használt eszközei közé tartozik, és előkerül, ha rejtve volt. */
    open: (id: ToolId) => {
      if (!opened.includes(id)) {
        setOpened([...opened, id]);
        keep(OPENED, [...opened, id]);
      }
      if (hidden.includes(id)) hide(hidden.filter((h) => h !== id));
    },
    /** Ideje felajánlani a rendrakást. */
    settled: () => Number(localStorage.getItem(SAVES) ?? 0) >= ENOUGH,
  };
}
export type Habits = ReturnType<typeof useHabits>;
