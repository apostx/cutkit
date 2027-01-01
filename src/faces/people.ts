import { newId } from '../model/timeline';
import { likeness, type Face } from './detector';
import type { FacePoint } from './track';

/** Mennyire jó arckép: nagy, biztos, és szemből látszik. */
export function portrait({ marks, score, width }: Face): number {
  const [right, left, nose] = [marks[0], marks[2], marks[4]];
  const middle = (right + left) / 2;
  const turned = Math.min(1, Math.abs(nose - middle) / Math.max(1e-4, Math.abs(left - right)));
  return score * Math.sqrt(width) * (1 - turned) * (left > right ? 1 : 0.2);
}

/** Ennél jobban kell hasonlítaniuk. A modell szerzői 0,363-at adnak meg; mi szigorúbbak vagyunk, mert ha két embert összevonnánk, kitakaratlan maradhatna valaki. */
export const SAME = 0.5;
const SAME_SMALL = 0.62;

export interface Look {
  prints: readonly Float32Array[];
  /** Kicsi arcképekből készült, ezért bizonytalanabb. */
  small?: boolean;
  /** Akik egyszerre látszanak, biztosan nem ugyanazok. */
  apart: (other: number) => boolean;
}

/** Az utakat emberek szerint csoportosítja; a visszaadott szám a csoport sorszáma. Mindig a leghasonlóbb kettőt vonja össze. */
export function groupPeople(looks: readonly Look[]): number[] {
  let groups = looks.map((_, i) => [i]);
  const alike = (a: readonly number[], b: readonly number[]) => {
    if (a.some((i) => b.some((k) => looks[i].apart(k)))) return -1;
    const values = a.flatMap((i) => b.flatMap((k) => looks[i].prints.flatMap((p) => looks[k].prints.map((q) => likeness(p, q)))));
    const needed = [...a, ...b].some((i) => looks[i].small) ? SAME_SMALL : SAME;
    return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length - needed : -1;
  };
  for (;;) {
    let [best, pair] = [0, null as [number, number] | null];
    for (let a = 0; a < groups.length; a++) {
      for (let b = a + 1; b < groups.length; b++) {
        const value = alike(groups[a], groups[b]);
        if (value > best) [best, pair] = [value, [a, b]];
      }
    }
    if (!pair) break;
    const [a, b] = pair;
    groups[a] = [...groups[a], ...groups[b]];
    groups = groups.filter((_, i) => i !== b);
  }
  const out = new Array<number>(looks.length);
  groups.forEach((group, n) => group.forEach((i) => { out[i] = n; }));
  return out;
}

/** Ennél kisebb arcképnél (képpont) bizonytalan, ki az: ott nagyobb hasonlóság kell. */
const SMALL = 36;

/** Ki kicsoda a már megtalált emberek között; csak keresés közben, a memóriában. */
export interface Known {
  id: string;
  prints: Float32Array[];
  small: boolean;
}

export interface Candidate {
  points: readonly FacePoint[];
  prints: Float32Array[];
  pixels: number;
}

/** Az új arcokat a már ismert emberekhez köti, vagy új embert vesz fel a `known` listára. Az emberek jelét adja vissza. */
export function assign(known: Known[], faces: readonly Candidate[]): string[] {
  const overlap = (a: Candidate, b: Candidate) => Math.min(a.points[a.points.length - 1].time, b.points[b.points.length - 1].time) > Math.max(a.points[0].time, b.points[0].time);
  // A lista lent bővül, a sorszámok viszont a mostani hosszához tartoznak.
  const old = known.length;
  const groups = groupPeople([
    ...known.map(({ prints, small }, i) => ({ prints, small, apart: (k: number) => k < old && k !== i })),
    ...faces.map((face, i) => ({ prints: face.prints, small: face.pixels < SMALL, apart: (k: number) => k >= old && k !== old + i && overlap(face, faces[k - old]) })),
  ]);
  const ids = new Map(known.map(({ id }, i) => [groups[i], id]));
  return faces.map((face, i) => {
    const group = groups[old + i];
    const id = ids.get(group) ?? newId();
    ids.set(group, id);
    const person = known.find((k) => k.id === id);
    if (person) person.prints = [...person.prints, ...face.prints].slice(0, 12);
    else known.push({ id, prints: face.prints, small: face.pixels < SMALL });
    return id;
  });
}
