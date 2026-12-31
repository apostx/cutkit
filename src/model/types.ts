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
}

/** Egy darab az idősávon: a forrás [in, out) szakasza, másodpercben. */
export interface Clip {
  id: string;
  sourceId: string;
  in: number;
  out: number;
  muted: boolean;
}

/** Amit az export kap: ugyanaz, mint a Clip, UI-azonosító nélkül. */
export type Segment = Omit<Clip, 'id'>;
