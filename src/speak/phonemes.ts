import { spellOut } from './numbers';

/**
 * Angol szöveg kiejtése a misaki szótára (Apache 2.0) szerint. Ami nincs benne, annak a ragozott alakját, összetételét,
 * végül a betűit nézzük; az ismeretlen nevet magyarosan olvassuk, mert itt többnyire magyar nevek fordulnak elő.
 */
export class Pronouncer {
  private readonly words = new Map<string, string>();

  /** A szótár soronként egy szó, tabulátor, kiejtés. */
  constructor(dictionary: string) {
    for (const line of dictionary.split('\n')) {
      const at = line.indexOf('\t');
      if (at > 0) this.words.set(line.slice(0, at), line.slice(at + 1));
    }
  }

  /** A teljes szöveg kiejtése, az írásjelekkel, amikből a hanglejtés lesz. */
  read(text: string): string {
    const parts = spellOut(text.normalize('NFC').replace(/[‘’]/g, "'").replace(/…/g, '...')).match(/[\p{L}'][\p{L}'-]*|[.,!?;:—–"“”()]+/gu) ?? [];
    let out = '';
    parts.forEach((part, i) => {
      if (!/\p{L}/u.test(part)) {
        const sign = /[.!?]/.exec(part)?.[0] ?? (/[—–]/.test(part) ? '—' : part[0]);
        if (!/["“”()']/.test(sign)) out += sign;
        return;
      }
      const next = parts.slice(i + 1).find((p) => /\p{L}/u.test(p));
      const sound = this.word(part, next);
      if (sound) out += `${out ? ' ' : ''}${sound}`;
    });
    return out.trim();
  }

  private word(raw: string, next?: string): string {
    const word = raw.replace(/^['-]+|['-]+$/g, '');
    if (!word) return '';
    const low = word.toLowerCase();
    const vowel = next ? /^(?:[aeio]|u(?!ni|se|k))/i.test(next) : false;
    if (low === 'the') return vowel ? 'ði' : 'ðə';
    if (word === 'a' || word === 'A') return 'ɐ';
    if (low === 'an') return 'ɐn';
    if (low === 'to' && next) return vowel ? 'tʊ' : 'tə';
    if (word === 'I') return 'ˌI';
    return this.find(word) ?? this.find(low) ?? this.stem(low) ?? this.compound(word) ?? this.letters(word) ?? magyar(low);
  }

  private find(word: string): string | undefined {
    return this.words.get(word) ?? this.words.get(word.toLowerCase());
  }

  /** Többes szám, birtokos, múlt idő, -ing. */
  private stem(word: string): string | undefined {
    const ends = (stem: string | undefined, kind: 's' | 'ed' | 'ing') => {
      if (!stem) return undefined;
      const last = stem[stem.length - 1];
      if (kind === 's') return stem + ('ptkfθ'.includes(last) ? 's' : 'szʃʒʧʤ'.includes(last) ? 'ᵻz' : 'z');
      if (kind === 'ed') return stem + ('pkfθʃsʧ'.includes(last) ? 't' : 'td'.includes(last) ? 'ᵻd' : 'd');
      return `${stem}ɪŋ`;
    };
    if (/[^s]s$/.test(word)) {
      const found = this.find(word.slice(0, -1)) ?? (/'s$|es$/.test(word) ? this.find(word.slice(0, -2)) : undefined) ?? (word.endsWith('ies') ? this.find(`${word.slice(0, -3)}y`) : undefined);
      if (found) return ends(found, 's');
    }
    if (word.endsWith('ed')) return ends(this.find(word.slice(0, -1)) ?? this.find(word.slice(0, -2)) ?? this.find(word.slice(0, -3)) ?? this.find(`${word.slice(0, -3)}y`), 'ed');
    if (word.endsWith('ing')) return ends(this.find(word.slice(0, -3)) ?? this.find(`${word.slice(0, -3)}e`) ?? this.find(word.slice(0, -4)), 'ing');
    return undefined;
  }

  /** Kötőjeles vagy egybeírt összetétel. */
  private compound(word: string): string | undefined {
    if (word.includes('-')) return word.split('-').filter(Boolean).map((part) => this.word(part)).join(' ');
    const low = word.toLowerCase();
    for (let at = low.length - 3; at >= 3; at--) {
      const [a, b] = [this.words.get(low.slice(0, at)), this.words.get(low.slice(at))];
      if (a && b) return a + b.replace('ˈ', 'ˌ');
    }
    return undefined;
  }

  /** Csupa nagybetűs rövidítés betűzve. */
  private letters(word: string): string | undefined {
    if (word.length > 5 || word !== word.toUpperCase() || !/^[A-Z]+$/.test(word)) return undefined;
    return [...word].map((c) => this.words.get(c)).join('').replace(/ˈ(?=.*ˈ)/gu, 'ˌ');
  }
}

const SOUNDS: [string, string][] = [
  ['dzs', 'ʤ'], ['cs', 'ʧ'], ['gy', 'dj'], ['ly', 'j'], ['ny', 'nj'], ['sz', 's'], ['ty', 'tj'], ['zs', 'ʒ'], ['dz', 'dz'],
  ['a', 'ɔ'], ['á', 'ɑ'], ['b', 'b'], ['c', 'ts'], ['d', 'd'], ['e', 'ɛ'], ['é', 'A'], ['f', 'f'], ['g', 'ɡ'], ['h', 'h'], ['i', 'i'], ['í', 'i'], ['j', 'j'], ['k', 'k'], ['l', 'l'], ['m', 'm'],
  ['n', 'n'], ['o', 'O'], ['ó', 'O'], ['ö', 'ɜ'], ['ő', 'ɜ'], ['p', 'p'], ['q', 'k'], ['r', 'ɹ'], ['s', 'ʃ'], ['t', 't'], ['u', 'u'], ['ú', 'u'], ['ü', 'u'], ['ű', 'u'], ['v', 'v'], ['w', 'v'], ['x', 'ks'], ['y', 'i'], ['z', 'z'],
];

/** Magyar név, angol hangokkal közelítve; a hangsúly az első szótagon van. */
export function magyar(word: string): string {
  let out = '';
  let stressed = false;
  for (let i = 0; i < word.length;) {
    const found = SOUNDS.find(([letters]) => word.startsWith(letters, i));
    if (!found) {
      i++;
      continue;
    }
    const [letters, sound] = found;
    if (!stressed && /[ɔɑɛAiOɜu]/.test(sound) && letters !== 'y') {
      out += 'ˈ';
      stressed = true;
    }
    // A kettőzött mássalhangzó angolul egy hang.
    if (sound !== out[out.length - 1]) out += sound;
    i += letters.length;
  }
  return out;
}
