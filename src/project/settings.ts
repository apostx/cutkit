import type { Enhance } from '../audio/enhance';

const SOUND_KEY = 'cutkit-hang';
const STANDING_KEY = 'cutkit-leiras';

/** A YouTube-leírás minden videónál ugyanaz a része. */
export const savedStanding = (): string => {
  try {
    return localStorage.getItem(STANDING_KEY) ?? '';
  } catch {
    return '';
  }
};

export function saveStanding(text: string) {
  try {
    localStorage.setItem(STANDING_KEY, text);
  } catch {
    // Privát ablakban csak most érvényes.
  }
}

/** A hangjavítás utoljára választott beállítása; a következő mentésnél is ez lesz. */
export function savedEnhance(): Enhance {
  try {
    const saved = JSON.parse(localStorage.getItem(SOUND_KEY) ?? '{}') as Partial<Enhance>;
    return { level: saved.level === true, denoise: saved.denoise === true, ...(saved.strong === true && { strong: true }), ...(saved.voice === true && { voice: true }) };
  } catch {
    return { level: false, denoise: false };
  }
}

export function saveEnhance(enhance: Enhance) {
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify(enhance));
  } catch {
    // Privát ablakban nem baj, ha nem jegyzi meg.
  }
}
