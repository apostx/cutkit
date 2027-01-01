import type { Range } from '../audio/silence';

/** Beszédtempók, szó percenként. Magyarul a nyugodt beszéd 100 körül van, a pörgős 150. */
export const TEMPOS = [[90, 'Lassú'], [120, 'Közepes'], [150, 'Gyors']] as const;

export const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
/** Nagyjából ennyi idő elmondani, másodperc. */
export const speakingTime = (text: string, tempo: number) => (countWords(text) / tempo) * 60;

/** A szöveg mondatokra bontva; a szóközök és a sortörések a mondatuknál maradnak. */
export const promptParts = (text: string): string[] => text.trim().match(/[^.!?…\n]+(?:[.!?…]+["”’)]*)?\s*|[.!?…]+\s*|\s+/g) ?? [];

/** Egy elrontott mondat a felvétel idejében: mikor kezdte, a gördülő szöveg szerint, és mikor nyomta meg a gombot. */
export interface Mistake {
  from: number;
  at: number;
}

const REACH = 3;
/** Ennyi levegő marad a jó mondat előtt. */
const BREATH = 0.2;

/**
 * Mi maradjon ki a felvételből? A gördítés nem pontosan ott tart, ahol a beszélő, ezért a közeli szünetekhez igazítjuk:
 * a rossz mondat előtti szünettől addig, amíg a gombnyomás után újra megszólal.
 */
export function mistakeCuts(mistakes: readonly Mistake[], silences: readonly Range[], total: number): Range[] {
  const out: Range[] = [];
  for (const { from, at } of mistakes) {
    const near = silences.filter((s) => Math.abs(s.to - from) < REACH && s.to < at - 0.3).sort((a, b) => Math.abs(a.to - from) - Math.abs(b.to - from))[0];
    const next = silences.find((s) => s.to > at + 0.1 && s.from < at + 2 * REACH);
    const cut = {
      from: near ? (near.from < 0.05 ? 0 : Math.min(near.from + BREATH, near.to)) : from < 1 ? 0 : from,
      to: next ? (next.to > total - 0.05 ? total : Math.max(at, next.to - BREATH)) : Math.min(total, at + 0.5),
    };
    const last = out[out.length - 1];
    if (last && cut.from <= last.to + 0.5) last.to = Math.max(last.to, cut.to);
    else if (cut.to - cut.from > 0.1) out.push(cut);
  }
  return out;
}

const KEY = 'cutkit-sugo';
export interface PrompterSettings {
  text: string;
  tempo: number;
  /** A betű mérete, a kép szélességének százalékában. */
  letters: number;
  facing: 'user' | 'environment';
}
const USUAL: PrompterSettings = { text: '', tempo: 120, letters: 6, facing: 'user' };

export function savedPrompter(): PrompterSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PrompterSettings>;
    return {
      text: typeof saved.text === 'string' ? saved.text : '',
      tempo: TEMPOS.some(([t]) => t === saved.tempo) ? saved.tempo! : USUAL.tempo,
      letters: typeof saved.letters === 'number' && saved.letters >= 3 && saved.letters <= 12 ? saved.letters : USUAL.letters,
      facing: saved.facing === 'environment' ? 'environment' : 'user',
    };
  } catch {
    return USUAL;
  }
}

export function savePrompter(settings: PrompterSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Privát ablakban csak most érvényes.
  }
}
