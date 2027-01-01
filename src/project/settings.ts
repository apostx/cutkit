import type { Enhance } from '../audio/enhance';

const SOUND_KEY = 'cutkit-hang';

/** A hangjavítás utoljára választott beállítása; a következő mentésnél is ez lesz. */
export function savedEnhance(): Enhance {
  try {
    const saved = JSON.parse(localStorage.getItem(SOUND_KEY) ?? '{}') as Partial<Enhance>;
    return { level: saved.level === true, denoise: saved.denoise === true };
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
