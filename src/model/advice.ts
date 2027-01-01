import type { Look } from '../picture/inspect';

/** Egy felvételről, pár rövid minta alapján. */
export interface Inspection {
  /** Null, ha a képet ez a böngésző nem tudja kicsomagolni. */
  picture: Look | null;
  /** Null, ha nincs hangja, vagy nem beszéd szól benne. */
  sound: { loudness: number; noisy: boolean; speech: boolean } | null;
}

export type Cure = 'tidy' | 'steady' | 'grain' | 'light' | 'frame' | 'proxy' | 'scenes';

export interface Advice {
  cure: Cure;
  /** Miért ajánlja. */
  why: string;
  /** Melyik felvételről szól; null, ha az egész videóról. */
  sourceId: string | null;
}

/** Ezrelékben: állványról 0,3 alatt, nyugodt kézből 1–2, sétálva 5 fölött van. */
const SHAKY = 2.5;
const DARK = 0.2;
const GRAINY = 0.022;
/** Ennél halkabbat a YouTube sem hangosít fel. */
const QUIET = -24;
/** Ennél több ajánlás már nem segítség. */
const MOST = 4;

/** Mi segítene ezen a videón? A legfontosabb elöl; amit már használ, azt nem ajánlja újra. */
export function adviceFor(found: ReadonlyMap<string, Inspection>, facts: { bars: boolean; bulky: string | null; single: number }, used: ReadonlySet<Cure>): Advice[] {
  const out: Advice[] = [];
  const all = [...found];
  const worst = (score: (i: Inspection) => number | undefined) => all.flatMap(([sourceId, i]) => {
    const value = score(i);
    return value === undefined ? [] : [{ sourceId, value }];
  }).sort((a, b) => b.value - a.value)[0];
  const sounds = all.flatMap(([, { sound }]) => sound ?? []);
  const [noisy, quiet] = [sounds.some((s) => s.noisy && s.speech), sounds.some((s) => s.loudness < QUIET && Number.isFinite(s.loudness))];
  if (noisy || quiet) {
    out.push({ cure: 'tidy', sourceId: null, why: noisy && quiet ? 'Halk a hang, és zaj van a beszéd alatt.' : noisy ? 'Háttérzajt hallok a beszéd alatt.' : 'Halk a hang, telefonon alig hallanák.' });
  }
  const shaky = worst(({ picture }) => picture?.shake);
  if (shaky && shaky.value > SHAKY) out.push({ cure: 'steady', sourceId: shaky.sourceId, why: 'Rázkódik a kép, mintha kézből vetted volna.' });
  const dark = worst(({ picture }) => picture && 1 - picture.light || undefined);
  if (dark && 1 - dark.value < DARK) out.push({ cure: 'light', sourceId: dark.sourceId, why: 'Sötét a kép. Mentéskor magától világosabb lehet.' });
  const grainy = worst(({ picture }) => picture?.grain);
  if (grainy && grainy.value > GRAINY) out.push({ cure: 'grain', sourceId: grainy.sourceId, why: 'Szemcsés a kép, kevés volt a fény.' });
  if (facts.bars) out.push({ cure: 'frame', sourceId: null, why: 'Van benne más alakú felvétel, mellette fekete sáv maradna.' });
  if (facts.bulky) out.push({ cure: 'proxy', sourceId: facts.bulky, why: 'Nagy felbontású a felvétel. Ha akadozik vágás közben, ez segít.' });
  if (facts.single > 600) out.push({ cure: 'scenes', sourceId: null, why: 'Hosszú, egybefüggő felvétel: jelenetekre bontva könnyebb átnézni.' });
  return out.filter(({ cure }) => !used.has(cure)).slice(0, MOST);
}

/** Honnan vegyen mintát: a videóban tényleg használt részekről, egyenletesen elosztva. */
export function sampleWindows(clips: readonly { sourceId: string; in: number; out: number; fixed?: unknown; freeze?: unknown }[], sourceId: string, count: number, length: number): { from: number; to: number }[] {
  const used = clips.filter((c) => c.sourceId === sourceId && !c.fixed && !c.freeze);
  const total = used.reduce((sum, c) => sum + c.out - c.in, 0);
  const windows = Array.from({ length: count }, (_, i) => {
    let at = ((i + 0.5) / count) * total;
    for (const c of used) {
      if (at < c.out - c.in) {
        const from = Math.max(c.in, Math.min(c.in + at, c.out - length));
        return { from, to: Math.min(c.out, from + length) };
      }
      at -= c.out - c.in;
    }
    return null;
  }).filter((w) => w !== null);
  // Rövid felvételnél a minták egymásra esnének.
  return windows.filter((w, i) => i === 0 || w.from > windows[i - 1].from + length / 2);
}
