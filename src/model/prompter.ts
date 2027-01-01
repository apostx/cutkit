/** Beszédtempók, szó percenként. Magyarul a nyugodt beszéd 100 körül van, a pörgős 150. */
export const TEMPOS = [[90, 'Lassú'], [120, 'Közepes'], [150, 'Gyors']] as const;

export const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
/** Nagyjából ennyi idő elmondani, másodperc. */
export const speakingTime = (text: string, tempo: number) => (countWords(text) / tempo) * 60;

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
