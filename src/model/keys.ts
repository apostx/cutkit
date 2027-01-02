export type Command =
  | 'play' | 'faster' | 'back' | 'split' | 'remove' | 'duplicate' | 'trimStart' | 'trimEnd' | 'stepBack' | 'stepForward' | 'secondBack' | 'secondForward'
  | 'previousCut' | 'nextCut' | 'start' | 'end' | 'undo' | 'redo' | 'save' | 'note' | 'zoomIn' | 'zoomOut' | 'fit' | 'help';

type Press = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

const PLAIN: Record<string, Command> = {
  ' ': 'play', k: 'play', l: 'faster', j: 'back', s: 'split', d: 'duplicate', delete: 'remove', backspace: 'remove', q: 'trimStart', w: 'trimEnd',
  arrowleft: 'stepBack', arrowright: 'stepForward', arrowup: 'previousCut', arrowdown: 'nextCut', home: 'start', end: 'end',
  m: 'note', '+': 'zoomIn', '=': 'zoomIn', '-': 'zoomOut', 0: 'fit', '?': 'help',
};
const CONTROL: Record<string, Command> = { z: 'undo', y: 'redo', s: 'save' };

/** Melyik parancsot kéri a leütés; null, ha egyiket sem. */
export function commandOf({ key: raw, ctrlKey, metaKey, altKey, shiftKey }: Press): Command | null {
  const key = raw.toLowerCase();
  if (ctrlKey || metaKey) return altKey ? null : key === 'z' && shiftKey ? 'redo' : CONTROL[key] ?? null;
  if (altKey) return null;
  if (shiftKey && (key === 'arrowleft' || key === 'arrowright')) return key === 'arrowleft' ? 'secondBack' : 'secondForward';
  return PLAIN[key] ?? null;
}

/** A nézés sebessége az „L” egymás utáni lenyomásaival. */
export const PACES = [1, 1.5, 2] as const;
export const fasterPace = (pace: number) => PACES[Math.min(PACES.length - 1, PACES.indexOf(pace as 1) + 1)];

/** A súgóban, csoportonként. */
export const SHORTCUTS: { name: string; keys: [string, string][] }[] = [
  { name: 'Lejátszás', keys: [['Szóköz vagy K', 'Lejátszás, megállítás'], ['L', 'Lejátszás, újra megnyomva gyorsabban: 1,5× és 2×'], ['J', '5 másodperccel vissza']] },
  { name: 'Mozgás', keys: [['← →', 'Egy képkocka vissza vagy előre'], ['Shift + ← →', 'Egy másodperc vissza vagy előre'], ['↑ ↓', 'Az előző vagy a következő vágáshoz'], ['Home, End', 'A videó elejére vagy végére']] },
  { name: 'Vágás', keys: [['S', 'Kettévágás a lejátszófejnél'], ['Q', 'A darab eleje a lejátszófejig lekerül'], ['W', 'A darab vége a lejátszófejtől lekerül'], ['Delete', 'A darab törlése'], ['D', 'A darab másolása'], ['M', 'Jegyzet erre a pontra']] },
  { name: 'Egyéb', keys: [['Ctrl + Z', 'Visszavonás'], ['Ctrl + Y', 'Mégis'], ['Ctrl + S', 'Mentés'], ['+ és −', 'Az idősáv nagyítása, kicsinyítése'], ['0', 'A teljes hossz látszik'], ['?', 'Ez a lista']] },
];
