import type { MusicVolume, Song } from '../audio/music';
import type { Turn } from '../media/turn';
import type { View } from './view';

/** Az iPhone HLG-t vesz fel, más eszközök és a letöltött filmek inkább PQ-t. */
export type Hdr = 'hlg' | 'pq';

/** Egy behozott videófájl. A fájl a lemezen marad, csak hivatkozunk rá. */
export interface Source {
  id: string;
  file: File;
  /** Tartós hivatkozás a fájlra, ahol a böngésző ad ilyet: ezzel később újra megnyitható. */
  handle?: FileSystemFileHandle;
  /** Object URL az előnézethez. */
  url: string;
  name: string;
  duration: number;
  /** Megjelenített méret, a forgatást már figyelembe véve. */
  width: number;
  height: number;
  frameRate: number;
  hasAudio: boolean;
  /** Nagy fényességtartományú (HDR) felvétel, és a fajtája. */
  hdr?: Hdr;
  /** Fotó; csak a videó fölé tehető, darab nem lehet belőle. */
  still?: boolean;
  /** Csak hang: narráció, effekt vagy külön mikrofon felvétele. */
  sound?: boolean;
  /** Egy másik felvétel elforgatva; a `handle` ilyenkor az eredeti fájlra mutat. */
  turned?: { from: string; by: Turn };
  /** A program készítette (pl. megfordított darab), máshonnan nem szerezhető vissza: mindig tároljuk. */
  made?: true;
  /** Az átalakított darab melyik felvétel melyik részéből készült. */
  origin?: { id: string; in: number; out: number };
  /** Az idősávra hozták be, nem bevágásnak vagy logónak. */
  footage?: true;
  /** Külön mikrofonnal felvett hang, ami a videóé helyett szól; `offset` másodperccel később tart. */
  dub?: { file: File; url: string; offset: number };
}

/** Egy darab az idősávon: a forrás [in, out) szakasza, másodpercben. */
export interface Clip {
  id: string;
  sourceId: string;
  in: number;
  out: number;
  muted: boolean;
  /** Állandó intró vagy outró: ezen nem keresünk csendet, és nem javítunk rajta. */
  fixed?: 'intro' | 'outro';
  /** Hányszoros sebességgel megy; ha nincs megadva, eredeti. */
  speed?: number;
  /** A hang ereje az eredetihez mérve; ha nincs megadva, 1. */
  gain?: number;
  /** A hangja ennyi másodperc alatt erősödik fel az elején, illetve halkul el a végén. */
  fadeIn?: number;
  fadeOut?: number;
  /** A hangja ennyivel a képe előtt már megszólal, az előző darab alatt; illetve ennyivel tovább szól, a következő alatt. */
  lead?: number;
  tail?: number;
  /** A kép igazítása: dőlés és körbevágás. */
  view?: View;
  /** Kimerevített kép: a [in, out) egyetlen kocka, a `speed` nyújtja a kívánt hosszra. */
  freeze?: true;
  /** Lassú mozgás a teljes darabon, hogy egy fotó vagy egy hosszú beszéd ne álljon egy helyben. */
  drift?: Drift;
  /** Címkártya: egyszínű lap, ezzel a színnel. */
  card?: string;
  /** Ízelítő a videó elején: ugyanaz a rész később is elhangzik, ezért a címek, hangok és jegyzetek csak ott jelennek meg. */
  teaser?: true;
  /** Átmenet az előző darabból. */
  dissolve?: Dissolve;
  /** Kameraváltás: a kép vált, de a hang megszakítás nélkül folytatódik az előző darabból, ha az még ott végződik, ahol a váltáskor. */
  follows?: true | { sourceId: string; out: number };
  /** Mentéskor: ennyivel jár a hang a kép előtt, mert a két kamera kockái nem egyszerre készültek. */
  slip?: number;
}

/** Lassan közelít, távolodik, vagy (`live`) a kettő között lélegzik; `x`, `y` a közepe a kép arányában. */
export interface Drift {
  kind: 'in' | 'out' | 'live';
  zoom: number;
  x: number;
  y: number;
}

/** Egymásba úszás, elsötétülés és kivilágosodás, oldalra csúszás, közelítve átlépés, vagy gyors elrántás. */
export interface Dissolve {
  kind: 'cross' | 'black' | 'slide' | 'zoom' | 'whip';
  length: number;
}

/** Amit az export kap: ugyanaz, mint a Clip, UI-azonosító nélkül. */
export type Segment = Omit<Clip, 'id'>;

/** Háttérzene a teljes videó alatt. */
export interface Music extends Song {
  id: string;
  file: File;
  name: string;
  volume: MusicVolume;
}
