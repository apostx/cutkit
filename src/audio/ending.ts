/** A zene egy része: a szám [from, to) szakasza, ami a lejátszás `at` másodpercében kezdődik. */
export interface SongPiece {
  at: number;
  from: number;
  to: number;
}

export interface SongLayout {
  pieces: SongPiece[];
  /** Ennyi idő alatt úszik át egyik részből a másikba. */
  cross: number;
}

/** Ritmusra vágva rövid átmenet is elég; ritmus nélkül hosszabb kell, hogy ne legyen feltűnő. */
const [TIGHT, LOOSE] = [0.06, 1.5];
/** Ennyivel később indulhat a zene, hogy az ugrás ütemre essen; ez fel sem tűnik. */
const LATE = 1.2;
/** A szám elejéhez és végéhez nem nyúlunk, ezek adják a keretét. */
const [HEAD, TAIL] = [0.18, 0.2];

/**
 * Úgy rakja össze a számot, hogy a természetes vége épp a videó végére essen: ha hosszabb, a közepéből kihagy, ha rövidebb,
 * a közepét megismétli. Az ugrás egész ütemnyi, és ha lehet, beszéd alá kerül, ahol a zene úgyis halk.
 */
export function layoutEnding(duration: number, beats: readonly number[], length: number, hidden: (time: number) => boolean = () => false): SongLayout {
  const gap = length - duration;
  if (Math.abs(gap) < 0.05) return { pieces: [{ at: 0, from: 0, to: duration }], cross: TIGHT };
  const beat = beats.length > 8 ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0;
  const cross = beat ? TIGHT : LOOSE;
  const near = (time: number) => (beat ? beats.reduce((best, b) => (Math.abs(b - time) < Math.abs(best - time) ? b : best)) : time);
  /** Ekkorát ugrik, hogy legfeljebb `LATE` maradjon ki a szám előtt; inkább egész (négynegyedes) ütemnyit. */
  const step = (least: number) => {
    if (!beat) return least;
    for (const count of [4, 2, 1]) {
      const size = Math.ceil(least / (count * beat) - 1e-6) * count * beat;
      if (size - least <= LATE) return size;
    }
    return Math.ceil(least / beat - 1e-6) * beat;
  };

  if (gap < 0) {
    // Nagyon rövid videónál csak a szám vége fér bele.
    if (length < 12) return { pieces: [{ at: 0, from: duration - length, to: duration }], cross };
    const skip = step(-gap);
    const late = length - (duration - skip);
    const [low, high] = [Math.max(2, Math.min(duration * HEAD, length * 0.25)), Math.min(length * 0.75, duration * (1 - TAIL) - skip)];
    const cut = place(low, Math.max(low, high), near, (time) => hidden(time + late));
    return { pieces: [{ at: late, from: 0, to: cut }, { at: late + cut, from: cut + skip, to: duration }], cross };
  }

  // Ismétlés: a közepéből egy szakasz többször szól.
  const [a, b] = [near(duration * HEAD), near(duration * (1 - TAIL))];
  const loop = b - a;
  const pieces: SongPiece[] = [];
  let left = gap;
  let [at, from] = [0, 0];
  const jumps: number[] = [];
  while (left > loop) {
    jumps.push(loop);
    left -= loop;
  }
  // Az utolsó, rövidebb ugrás kerekítése miatt a zene egy kicsit később indul.
  const last = beat ? Math.floor(left / beat + 1e-6) * beat : left;
  const late = left - last;
  if (last > 0.05) jumps.push(last);
  at = late;
  for (const back of jumps) {
    pieces.push({ at, from, to: b });
    at += b - from;
    from = b - back;
  }
  pieces.push({ at, from, to: duration });
  return { pieces, cross };
}

/** A legjobb hely két határ között: a közepéhez közel, ütemen, és ha van, beszéd alatt. */
function place(low: number, high: number, near: (time: number) => number, hidden: (time: number) => boolean): number {
  const middle = (low + high) / 2;
  const spots = Array.from({ length: 41 }, (_, i) => near(low + ((high - low) * i) / 40)).filter((t) => t >= low - 0.5 && t <= high + 0.5);
  if (spots.length === 0) return middle;
  const cost = (t: number) => Math.abs(t - middle) + (hidden(t) ? 0 : high - low);
  return spots.reduce((best, t) => (cost(t) < cost(best) ? t : best));
}

/** A szám melyik pontja szól `elapsed` másodperccel az indulás után; null, amíg még nem szól. */
export function layoutPosition({ pieces }: SongLayout, elapsed: number): number | null {
  const piece = pieces.reduce<SongPiece | null>((found, p) => (elapsed >= p.at ? p : found), null);
  return piece ? Math.min(piece.to, piece.from + elapsed - piece.at) : null;
}
