import type { Range } from '../audio/silence';
import { toSentences, type PlacedWord } from './transcript';

interface Sentence extends Range {
  words: string[];
  text: string;
}

const clean = (text: string) => text.toLocaleLowerCase('hu').replace(/[^\p{L}\d-]/gu, '');
/** A magyar a szó végén ragoz, ezért az eleje alapján hasonlítunk. */
const stem = (word: string) => word.slice(0, 5);

/** Gyakori, témát nem jelző szavak. */
const COMMON = new Set(`a az és s is de ha hogy nem ne se sem meg már még csak ez ezt ezek ezeket erre ebben ebből ennek ezzel itt ide innen így ilyen ilyenkor
azt azok azokat arra abban abból annak azzal ott oda onnan úgy olyan olyankor ami amit amik amiket amely amelyek amelyet aki akik akit ahol ahogy amikor akkor mert mivel vagy pedig
hanem ugyan ugye hát na no nos szóval tehát igen egy egyik másik két három én te ő mi ti ők engem téged minket titeket őket nekem neked neki nekünk nektek nekik
van vannak volt voltak lesz lesznek lenne lehet kell kellett tud tudom tudod tudja tudunk tudjuk tudtok tudják vagyok vagy vagyunk vagytok legyen nincs nincsen
nagyon kicsit eléggé elég annyira mindig soha talán persze szerintem igazából tulajdonképpen gyakorlatilag mondjuk mond mondom most majd után utána előtt előtte
közben aztán azután először végül végén elején amúgy egyébként viszont azonban például valami valaki valahogy minden mindenki semmi senki sok több kevés
fogom fogod fogja fogunk fogjuk fog szeretném szeretnék akarok akarom nézzük nézzétek látjátok látható megnézzük csinál csinálni csináljuk dolog dolgot dolgok
jó jól el ki be le fel föl át rá ide oda össze vissza egyszer újra mindkét saját sajnos volna éppen inkább benne legnagyobb különböző összesen rövid sokkal szia sziasztok mai videóban videó`.split(/\s+/));

export const topical = (words: readonly string[]) => words.filter((w) => w.length > 3 && !COMMON.has(w)).map(stem);

function sentences(placed: readonly PlacedWord[]): Sentence[] {
  return toSentences(placed.filter(({ word }) => !word.hum)).map((list) => ({
    from: list[0].at.from, to: list[list.length - 1].at.to,
    words: list.map(({ word }) => clean(word.text)).filter(Boolean),
    text: list.map(({ word }) => word.text).join(' '),
  }));
}

/** Témaváltást jelző mondatkezdetek. */
const TURN = /^(?:(?:na|nos|és|hát|de|akkor|szóval|most|ok|oké|jó)[ ,]+)*(?:első|második|harmadik|negyedik|ötödik|hatodik|következ|végül|végezetül|térjünk|folytassuk|kezdjük|nézzük|lássuk|jöjjön|a másik|utolsó|összefoglal|röviden|most pedig|na most)/i;
/** Minél nagyobb, annál kevesebb fejezet. Lexikoncikkeken hangolva, ahol az alcímek a valódi témahatárok. */
const CAUTION = 2;
const SHORTEST_CHAPTER = 20;
const MOST_CHAPTERS = 15;

export interface ChapterIdea {
  at: number;
  title: string;
}

/**
 * Hol vált témát a beszéd? Azt a felosztást keresi, amiben a részeken belül a legegységesebb a szóhasználat
 * (Utiyama–Isahara, 2001). A hosszú szünet és az olyan kezdés, mint a „nézzük”, olcsóbbá teszi a határt.
 * Alcímekkel tagolt szövegen a javasolt határok fele esik valódi témaváltásra; találomra a negyede esne.
 */
export function suggestChapters(placed: readonly PlacedWord[], total: number): ChapterIdea[] {
  const list = sentences(placed);
  const bags = list.map((s) => topical(s.words));
  const all = bags.flat();
  const variety = new Set(all).size;
  const shortest = Math.max(SHORTEST_CHAPTER, total / MOST_CHAPTERS);
  if (all.length < 60) return [];
  const price = list.map((s, i) => {
    if (i === 0) return 0;
    const pause = Math.min(2, Math.max(0, s.from - list[i - 1].to - 0.5));
    return CAUTION * Math.log(all.length) - 2.5 * pause - (TURN.test(s.text) ? 5 : 0);
  });

  /** best[k]: az első k mondat legolcsóbb felosztása, aminek az utolsó része a start[k]. mondattól tart. */
  const best = new Float64Array(list.length + 1).fill(Infinity);
  const start = new Int32Array(list.length + 1);
  best[0] = 0;
  for (let i = 0; i < list.length; i++) {
    if (best[i] === Infinity) continue;
    const from = i === 0 ? 0 : list[i].from;
    const counts = new Map<string, number>();
    let [size, known] = [0, 0];
    for (let k = i; k < list.length; k++) {
      for (const word of bags[k]) {
        const n = counts.get(word) ?? 0;
        known += (n + 1) * Math.log(n + 2) - n * Math.log(n + 1);
        counts.set(word, n + 1);
        size++;
      }
      const to = k + 1 < list.length ? list[k + 1].from : total;
      if (to - from < shortest) continue;
      const cost = best[i] + size * Math.log(size + variety) - known + price[i];
      if (cost < best[k + 1]) {
        best[k + 1] = cost;
        start[k + 1] = i;
      }
    }
  }
  if (best[list.length] === Infinity) return [];
  const starts: number[] = [];
  for (let k = list.length; k > 0; k = start[k]) starts.unshift(start[k]);

  const spread = new Map<string, number>();
  starts.forEach((from, n) => new Set(bags.slice(from, starts[n + 1]).flat()).forEach((w) => spread.set(w, (spread.get(w) ?? 0) + 1)));
  return starts.map((from, n) => ({
    at: n === 0 ? 0 : list[from].from,
    title: titleFor(list.slice(from, starts[n + 1]), (w) => Math.log((1 + starts.length) / (spread.get(w) ?? 1))),
  }));
}

/** Igék és ragozott alakok vége: ezekből ritkán lesz jó cím. */
const INFLECTED = /(?:ni|ott|ett|ött|tak|tek|ták|ték|tam|tem|tuk|tük|nak|nek|ban|ben|ból|ből|ba|be|ra|re|ról|ről|val|vel|tól|től|hoz|hez|höz|ként|ért|unk|ünk|juk|jük|hat|het|ják|ik|va|ve|ig)$/;

/** A részre legjellemzőbb, többször előkerülő szó. Kettő már többet ront, mint segít. Üres, ha nincs ilyen. */
function titleFor(part: readonly Sentence[], weight: (stem: string) => number): string {
  const found = new Map<string, { score: number; count: number; forms: Map<string, number> }>();
  part.forEach((s, i) => s.words.forEach((word) => {
    if (word.length <= 3 || /\d/.test(word) || COMMON.has(word)) return;
    const entry = found.get(stem(word)) ?? { score: 0, count: 0, forms: new Map<string, number>() };
    // Ami a rész elején hangzik el, az többnyire a témája.
    entry.score += weight(stem(word)) * (i < 2 ? 1.6 : 1);
    entry.count++;
    entry.forms.set(word, (entry.forms.get(word) ?? 0) + 1);
    found.set(stem(word), entry);
  }));
  const names = [...found.values()].flatMap(({ score, count, forms }) => {
    // A legrövidebb alak áll legközelebb a szótárihoz.
    const name = [...forms.keys()].filter((w) => !INFLECTED.test(w)).sort((a, b) => a.length - b.length)[0];
    return name && count > 1 ? [{ name, score }] : [];
  }).sort((a, b) => b.score - a.score);
  const title = names[0]?.name ?? '';
  return title.charAt(0).toLocaleUpperCase('hu') + title.slice(1);
}

export interface ShortIdea extends Range {
  /** Az első mondat, hogy fel lehessen ismerni. */
  text: string;
  why: string;
}

/** Ezzel kezdve az előző mondat nélkül nem érthető. */
const LEANING = /^(?:és|de|mert|hogy|ezért|azért|tehát|így|úgy|ez|az|ezt|azt|ennek|annak|ezzel|azzal|ott|itt|akkor|aztán|viszont|illetve|vagyis|pedig|vagy|hanem|ami|amit|aki)[ ,]/i;
export const HOOK = /(?:\?|!)|\b(?:soha|senki|titok|titk|legjobb|legrosszabb|legnagyobb|hiba|hibát|trükk|tipp|ingyen|azonnal|meglep|hihetetlen|képzeld|figyelj|tudtad|miért|hogyan)/i;
const [SHORTEST, BEST, LONGEST] = [15, 35, 58];

/** Önmagában is érthető, pörgős részek: mondat elején indulnak, mondat végén érnek véget. */
export function suggestShorts(placed: readonly PlacedWord[], count = 5): ShortIdea[] {
  const list = sentences(placed);
  if (list.length === 0) return [];
  const spoken = list.reduce((sum, s) => sum + s.to - s.from, 0);
  const pace = list.reduce((sum, s) => sum + s.words.length, 0) / Math.max(1, spoken);
  const ideas: (ShortIdea & { score: number })[] = [];
  list.forEach((first, i) => {
    let words = 0;
    let silence = 0;
    for (let k = i; k < list.length; k++) {
      words += list[k].words.length;
      if (k > i) silence += list[k].from - list[k - 1].to;
      const length = list[k].to - first.from;
      if (length > LONGEST) break;
      if (length < SHORTEST) continue;
      const question = first.text.includes('?');
      const hook = HOOK.test(first.text);
      const quick = words / length / pace - 1;
      const before = i === 0 ? 1 : first.from - list[i - 1].to;
      const after = k === list.length - 1 ? 1 : list[k + 1].from - list[k].to;
      const numbers = list.slice(i, k + 1).filter((s) => /\d/.test(s.text)).length;
      ideas.push({
        from: first.from, to: list[k].to, text: first.text,
        why: question ? 'kérdéssel indul' : hook ? 'figyelemfelkeltő kezdés' : quick > 0.12 ? 'pörgős rész' : 'kerek egész',
        score: (question ? 0.5 : hook ? 0.4 : 0) - (LEANING.test(`${first.text} `) ? 0.7 : 0) + 1.2 * Math.max(-0.5, Math.min(0.5, quick))
          + 0.3 * Math.min(1, before) + 0.4 * Math.min(1, after) + 0.1 * Math.min(2, numbers) - silence / length - Math.abs(length - BEST) / 60,
      });
    }
  });
  const chosen: typeof ideas = [];
  for (const idea of ideas.sort((a, b) => b.score - a.score)) {
    if (chosen.every((c) => idea.to <= c.from || idea.from >= c.to)) chosen.push(idea);
    if (chosen.length === count) break;
  }
  return chosen.map(({ score: _, ...idea }) => idea);
}

const [TEASER_SHORTEST, TEASER_LONGEST] = [3, 12];

/** Ízelítőnek való pár másodperc: egy-három mondat, ami kíváncsivá tesz. A videó elejéről nem választ: az úgyis ott van. */
export function suggestTeasers(placed: readonly PlacedWord[], count = 4): ShortIdea[] {
  const list = sentences(placed);
  const end = list[list.length - 1]?.to ?? 0;
  const ideas = list.flatMap((first, i): (ShortIdea & { score: number })[] => {
    if (first.from < end * 0.15 || LEANING.test(`${first.text} `)) return [];
    const out: (ShortIdea & { score: number })[] = [];
    for (let k = i; k < Math.min(list.length, i + 3); k++) {
      const length = list[k].to - first.from;
      if (length > TEASER_LONGEST) break;
      if (length < TEASER_SHORTEST) continue;
      const text = list.slice(i, k + 1).map((s) => s.text).join(' ');
      const [question, hook, number] = [text.includes('?'), HOOK.test(text), /\d/.test(text)];
      if (!question && !hook && !number) continue;
      const words = list.slice(i, k + 1).reduce((sum, s) => sum + s.words.length, 0);
      out.push({ from: first.from, to: list[k].to, text, why: question ? 'kérdés' : hook ? 'figyelemfelkeltő' : 'konkrét szám', score: (question ? 1 : 0) + (hook ? 1 : 0) + (number ? 0.4 : 0) + Math.min(0.5, words / length / 8) - Math.abs(length - 6) / 12 });
    }
    return out;
  });
  const chosen: typeof ideas = [];
  for (const idea of ideas.sort((a, b) => b.score - a.score)) {
    if (chosen.every((c) => idea.to <= c.from || idea.from >= c.to)) chosen.push(idea);
    if (chosen.length === count) break;
  }
  return chosen.map(({ score: _, ...idea }) => idea);
}

/** A YouTube ennyi karaktert enged a címkéknek összesen. */
export const MOST_TAG_LETTERS = 500;
const MOST_TAGS = 12;

/**
 * Címkejavaslatok: a beszéd visszatérő témaszavai és szópárjai, a gyakoribb elöl. A szavak ragozva hangzanak el, ezért a
 * leggyakoribb alakok közül a legrövidebbet írja ki; ez nem mindig a szótári alak.
 */
export function suggestTags(lines: readonly { text: string }[]): string[] {
  const forms = new Map<string, Map<string, number>>();
  const note = (key: string, form: string) => {
    const own = forms.get(key) ?? new Map<string, number>();
    forms.set(key, own.set(form, (own.get(form) ?? 0) + 1));
  };
  for (const { text } of lines) {
    // Írásjelen át nem állhat össze szópár.
    for (const part of text.split(/[.,;:!?…–()„”"]+/)) {
      const words = part.split(/\s+/).map(clean).filter(Boolean);
      const keys = words.map((w) => topical([w])[0] ?? null);
      words.forEach((word, i) => {
        if (keys[i] && !/^\d+$/.test(word)) note(keys[i]!, word);
        if (keys[i] && keys[i + 1]) note(`${keys[i]} ${keys[i + 1]}`, `${word} ${words[i + 1]}`);
      });
    }
  }
  const all = [...forms].map(([key, own]) => {
    const count = [...own.values()].reduce((a, b) => a + b, 0);
    const most = Math.max(...own.values());
    const form = [...own].filter(([, n]) => n * 2 >= most).map(([f]) => f).sort((a, b) => a.length - b.length)[0];
    const pair = key.includes(' ');
    return { key, form, count, score: count * (pair ? 1.7 : 1) };
  }).filter(({ count }) => count > 1).sort((a, b) => b.score - a.score || a.form.localeCompare(b.form, 'hu'));
  const tags: string[] = [];
  for (const { form } of all) {
    if (tags.length >= MOST_TAGS || [...tags, form].join(', ').length > MOST_TAG_LETTERS) break;
    tags.push(form);
  }
  return tags;
}

/** #kovászoskenyér: egybeírva, ékezettel, ahogy a YouTube is elfogadja. */
export const asHashtag = (tag: string) => `#${tag.replace(/[^\p{L}\d]/gu, '')}`;
