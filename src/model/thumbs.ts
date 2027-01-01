import { newId } from './timeline';
import type { Sign } from './titles';

/** Felirat a bélyegképen. A helye a szabad területen belül: 0;0 a bal felső, 1;1 a jobb alsó sarok, így sosem lóg ki. */
export interface ThumbText {
  id: string;
  text: string;
  x: number;
  y: number;
  size: 'big' | 'small';
  color: string;
}

/** Egy bélyegkép terve; a képkocka a felvételhez kötődik, ezért későbbi vágás után is ugyanaz. */
export interface ThumbDesign {
  id: string;
  sourceId: string;
  time: number;
  /** Világosabb, kontrasztosabb, színesebb. */
  vivid: boolean;
  texts: ThumbText[];
  sign: (Sign & { color: string }) | null;
  /** Az ember kivágva, más háttér előtt. */
  person?: ThumbPerson;
}

export interface ThumbPerson {
  /** A saját háttér elmosva vagy sötétítve, vagy egy szín. */
  back: 'blur' | 'dark' | `#${string}`;
  outline: string | null;
  /** Ennyiszer nagyobb az eredetinél. */
  scale: number;
}
export const PERSON: ThumbPerson = { back: 'blur', outline: '#ffffff', scale: 1 };

/** Ennyi változatot érdemes egymás mellé tenni; a YouTube is legfeljebb hármat hasonlít össze. */
export const MOST_THUMBS = 3;
export const MOST_TEXTS = 3;
export const THUMB_COLORS = [['#ffffff', 'Fehér'], ['#ffd23f', 'Sárga'], ['#ff5a36', 'Piros'], ['#2fc7a1', 'Zöld'], ['#4aa8ff', 'Kék']] as const;

/** A többi felirattól távolabb eső helyre kerül az új. */
export const newText = (texts: readonly ThumbText[]): ThumbText => ({ id: newId(), text: '', x: 0, y: texts.some((t) => t.y > 0.5) ? 0 : 1, size: 'big', color: '#ffffff' });

export const newDesign = (sourceId: string, time: number): ThumbDesign => ({ id: newId(), sourceId, time, vivid: false, texts: [newText([])], sign: null });
export const copyDesign = (design: ThumbDesign): ThumbDesign => ({ ...design, id: newId(), texts: design.texts.map((t) => ({ ...t, id: newId() })) });
/** Nincs rajta semmi, ami a képkockán változtatna. */
export const isPlain = ({ vivid, texts, sign, person }: ThumbDesign) => !vivid && !sign && !person && texts.every((t) => !t.text.trim());
