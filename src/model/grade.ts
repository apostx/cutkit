/** Egy felvétel színeinek átlaga, amihez a többi igazítható. Minden 0–1. */
export interface Tone {
  mean: [red: number, green: number, blue: number];
  /** A csatornák szorzatainak átlaga (3×3): ebből a kontraszt és az élénkség fehéregyensúly után is kiszámolható. */
  moments: readonly number[];
}

/** Három sor, soronként három szorzó és egy eltolás, mint a színstílusoknál. */
export type Matrix34 = readonly number[];

export const IDENTITY: Matrix34 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const LUMA = [0.2126, 0.7152, 0.0722];
const luma = (c: readonly number[]) => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));

/** Több kicsinyített kocka közös tónusa; a fekete sávok és a kiégett részek nem számítanak. Null, ha nincs mit mérni. */
export function measureTone(frames: readonly Uint8ClampedArray[]): Tone | null {
  let count = 0;
  const mean = [0, 0, 0];
  const moments = Array<number>(9).fill(0);
  for (const pixels of frames) {
    for (let i = 0; i < pixels.length; i += 4) {
      const c = [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255];
      if (Math.max(...c) < 0.03 || Math.min(...c) > 0.985) continue;
      for (let a = 0; a < 3; a++) {
        mean[a] += c[a];
        for (let b = 0; b < 3; b++) moments[3 * a + b] += c[a] * c[b];
      }
      count++;
    }
  }
  if (count < 200) return null;
  return { mean: [mean[0] / count, mean[1] / count, mean[2] / count], moments: moments.map((m) => m / count) };
}

/** A világosság szórása és a színek élénksége, csatornánként `gain` szorzó után. */
function character({ mean, moments }: Tone, gain: readonly number[] = [1, 1, 1]) {
  const product = (u: readonly number[], v: readonly number[]) => moments.reduce((sum, m, i) => sum + u[Math.floor(i / 3)] * gain[Math.floor(i / 3)] * m * v[i % 3] * gain[i % 3], 0);
  const middle = luma(mean.map((v, k) => v * gain[k]));
  // Egy csatorna eltérése a világosságtól: ez nulla a szürkénél, és nagy az élénk színeknél.
  const away = [0, 1, 2].reduce((sum, k) => {
    const axis = LUMA.map((l, i) => Number(i === k) - l);
    return sum + product(axis, axis);
  }, 0);
  return { spread: Math.sqrt(Math.max(1e-6, product(LUMA, LUMA) - middle ** 2)), chroma: Math.sqrt(Math.max(1e-6, away)) };
}

/** Előbb `first`, aztán `second`. */
export const combineGrades = (second: Matrix34, first: Matrix34): number[] => [0, 1, 2].flatMap((row) => [
  ...[0, 1, 2].map((column) => second[row * 4] * first[column] + second[row * 4 + 1] * first[4 + column] + second[row * 4 + 2] * first[8 + column]),
  second[row * 4] * first[3] + second[row * 4 + 1] * first[7] + second[row * 4 + 2] * first[11] + second[row * 4 + 3],
]);

/** A felvétel javítása; az elforgatott vagy átalakított másolat az eredetiét örökli. */
export function gradeOf(grades: Readonly<Record<string, Matrix34>>, source: { id: string; origin?: { id: string }; turned?: { from: string } }): Matrix34 | undefined {
  return grades[source.id] ?? (source.origin && grades[source.origin.id]) ?? (source.turned && grades[source.turned.from]);
}

export const applyGrade = (m: Matrix34, c: readonly number[]) => [0, 1, 2].map((row) => clamp(m[row * 4] * c[0] + m[row * 4 + 1] * c[1] + m[row * 4 + 2] * c[2] + m[row * 4 + 3], 0, 1));

/**
 * Az egyik felvétel színei a másikéhoz: fehéregyensúly, élénkség, kontraszt és világosság, ebben a sorrendben. A két
 * felvételen más is látszhat, ezért mindegyik csak korlátok között változik. `strength` 0 és 1 közötti.
 */
export function matchTone(from: Tone, to: Tone, strength = 1): number[] {
  const [a, b] = [luma(from.mean), luma(to.mean)];
  // A szürke arányát igazítjuk, a világosságtól függetlenül.
  const white = [0, 1, 2].map((k) => clamp((to.mean[k] / b) / (from.mean[k] / a), 0.72, 1.4));
  const even = white.map((w) => w / luma(white));
  const [own, wanted] = [character(from, even), character(to)];
  const contrast = clamp(wanted.spread / own.spread, 0.75, 1.4);
  // A kontraszt a színeket is élénkíti, azt itt már nem kell még egyszer hozzátenni.
  const vivid = clamp(wanted.chroma / own.chroma / contrast, 0.65, 1.5);
  const mix = (s: number, k: number, lift: number) => [0, 1, 2].flatMap((row) => [...[0, 1, 2].map((c) => ((1 - s) * LUMA[c] + (row === c ? s : 0)) * k), lift]);
  const balance = [even[0], 0, 0, 0, 0, even[1], 0, 0, 0, 0, even[2], 0];
  const middle = luma(applyGrade(balance, from.mean));
  const lift = clamp(b - middle * contrast, -0.25, 0.25);
  const full = combineGrades(mix(vivid, contrast, lift), balance);
  return full.map((v, i) => IDENTITY[i] + (v - IDENTITY[i]) * clamp(strength, 0, 1));
}

/** Visszafelé: a javított színekből az eredetiek. Az átúszáshoz kell, ahol két másképp javított kép keveredik. */
export function inverseGrade(m: Matrix34): number[] {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const r = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / det);
  return [0, 1, 2].flatMap((row) => [r[row * 3], r[row * 3 + 1], r[row * 3 + 2], -(r[row * 3] * m[3] + r[row * 3 + 1] * m[7] + r[row * 3 + 2] * m[11])]);
}

/** Minden, ami a színeken változtat: az egész videó stílusa, és felvételenként az összeszínezés. */
export interface Tint {
  look: string | null;
  grades: Readonly<Record<string, Matrix34>>;
}
export const PLAIN_TINT: Tint = { look: null, grades: {} };
