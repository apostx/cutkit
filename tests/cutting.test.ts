import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { placeSound, withBridges } from '../src/audio/pcm';
import { findTalkers, steadyPath, twoDelays, type Reader } from '../src/audio/talkers';
import { bridgeRoom, fadeAt, placeBridges, setBridge } from '../src/model/bridges';
import { commandOf } from '../src/model/keys';
import { EMPTY_PROJECT, twoCameras } from '../src/model/project';
import { openMedia, openSong } from '../src/media/open';
import { marksOfTurns } from '../src/model/sort';
import { duplicate, removeRanges, reorder, setFades, split, toSegments, totalDuration } from '../src/model/timeline';
import type { Clip } from '../src/model/types';

const clip = (id: string, from: number, to: number, extra: Partial<Clip> = {}): Clip => ({ id, sourceId: id[0], in: from, out: to, muted: false, ...extra });

test('átnyúló hang: a kép vágása marad, a hang előbb vagy később vált, a hossz nem változik', () => {
  const clips = [clip('a', 0, 4), clip('b', 10, 14, { lead: 1 }), clip('c', 5, 8)];
  const sound = withBridges(placeSound(toSegments(clips)));
  expect(sound.map(({ sourceId, start, end, outStart }) => [sourceId, start, end, outStart])).toEqual([['a', 0, 3, 0], ['b', 9, 14, 3], ['c', 5, 8, 8]]);
  expect(placeBridges(clips)).toMatchObject([{ clipId: 'b', kind: 'lead', cut: 1, from: 3, to: 4, start: 9 }]);

  const late = setBridge(setBridge(clips, 1, null), 2, 'tail', 0.5);
  expect(withBridges(placeSound(toSegments(late))).map(({ start, end, outStart }) => [start, end, outStart])).toEqual([[0, 4, 0], [10, 14.5, 4], [5.5, 8, 8.5]]);
  expect(placeBridges(late)).toMatchObject([{ clipId: 'b', kind: 'tail', cut: 2, from: 8, to: 8.5, start: 14 }]);
});

test('átnyúló hang: csak annyi, amennyi felvétel van, és a szomszéd fele megmarad', () => {
  const clips = [clip('a', 0, 1), clip('b', 0.2, 5, { lead: 2 })];
  expect(placeBridges(clips)[0]).toMatchObject({ from: 0.8, start: 0 });
  expect(placeBridges([clip('a', 0, 1), clip('b', 3, 5, { lead: 2 })])[0].from).toBe(0.5);
  expect(placeBridges([clip('a', 0, 1), clip('b', 3, 5, { lead: 2, muted: true })])).toEqual([]);
  expect(bridgeRoom([clip('a', 0, 4), clip('b', 0, 4)], 1, () => 4.3)).toEqual({ lead: 0, tail: expect.closeTo(0.3, 6) });
  // Álló kép alatt is továbbszólhat az előző hangja.
  const still = [clip('a', 0, 4, { tail: 1 }), { ...clip('s', 0, 0.004), speed: 0.004 / 3, freeze: true as const, muted: true }];
  expect(placeBridges(still)).toMatchObject([{ kind: 'tail', from: 4, to: 5 }]);
});

test('úsztatás: a saját szélén, kettévágás után is a megfelelő félen', () => {
  const faded = setFades([clip('a', 0, 10)], 0, 1, 2);
  expect(fadeAt(faded[0], 0.5)).toBeCloseTo(0.5);
  expect(fadeAt(faded[0], 5)).toBe(1);
  expect(fadeAt(faded[0], 9)).toBeCloseTo(0.5);
  const [first, second] = split(faded, 4);
  expect([first.fadeIn, first.fadeOut, second.fadeIn, second.fadeOut]).toEqual([1, undefined, undefined, 2]);
  // Az exportban újra egyetlen szakasz, mindkét úsztatással.
  expect(toSegments([first, second])).toMatchObject([{ in: 0, out: 10, fadeIn: 1, fadeOut: 2 }]);
  const middle = removeRanges(faded, [{ from: 4, to: 6 }]);
  expect(middle.map((c) => [c.fadeIn, c.fadeOut])).toEqual([[1, undefined], [undefined, 2]]);
  // Átrendezés oda-vissza nem hagy benne vágást.
  expect(reorder(faded, [3, 6], [0, 1, 2])).toHaveLength(1);
  expect(reorder(faded, [3, 6], [0, 1, 2])[0]).toMatchObject({ in: 0, out: 10, fadeIn: 1, fadeOut: 2 });
});

test('darab másolása: mögé kerül, az átmenet és az átnyúlás az eredetin marad', () => {
  const clips = [clip('a', 0, 3), clip('b', 2, 4, { dissolve: { kind: 'cross', length: 0.5 }, lead: 0.5, gain: 0.5, speed: 2 }), clip('c', 0, 1)];
  const next = duplicate(clips, 1);
  expect(next.map((c) => c.sourceId)).toEqual(['a', 'b', 'b', 'c']);
  expect(next[1]).toBe(clips[1]);
  expect(next[2]).toMatchObject({ in: 2, out: 4, gain: 0.5, speed: 2 });
  expect(next[2].dissolve ?? next[2].lead).toBeUndefined();
  expect(next[2].id).not.toBe('b');
  expect(totalDuration(next)).toBe(totalDuration(clips) + 1);
  expect(commandOf({ key: 'd', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })).toBe('duplicate');
});

test('két kamera: a fő darab úsztatása a szélső daraboké lesz, nem mindegyiké', () => {
  const project = { ...EMPTY_PROJECT, clips: [clip('a', 0, 10, { fadeIn: 1, tail: 0.5 })] };
  const { clips } = twoCameras(project, 'a', { id: 'z', offset: 0, duration: 20 }, [{ from: 3, to: 6 }]);
  expect(clips.map((c) => [c.sourceId, c.fadeIn, c.tail])).toEqual([['a', 1, undefined], ['z', undefined, undefined], ['a', undefined, 0.5]]);
});

test('ki beszél: a váltások a kész videó idejében, vágás után is', () => {
  const turns = [{ time: 0, camera: 1 as const }, { time: 4, camera: 2 as const }, { time: 9, camera: 1 as const }];
  const clips = [clip('a', 2, 6), clip('x', 0, 2), clip('a', 8, 12)];
  expect(marksOfTurns(turns, clips, 'a', false)).toEqual([{ time: 2, keep: false }, { time: 4, keep: true }, { time: 6, keep: false }, { time: 7, keep: true }]);
  expect(marksOfTurns(turns, clips, 'a', true)[0]).toEqual({ time: 0, keep: false });
});

/** Beszédszerű zaj: szótagonként fel-le, a két „ember” felváltva beszél; `later`: a 2. mikrofonhoz ennyi mintával később ér az 1. beszélő, és fordítva. */
function room(seconds: number, later: [number, number], turn: number): [Reader, Reader] {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const voice = Float32Array.from({ length: seconds * 16_000 + 200 }, (_, i) => random() * Math.max(0, Math.sin(i / 1600)) * 0.2);
  const who = (i: number) => (Math.floor(i / 16_000 / turn) % 2) as 0 | 1;
  const mic = (own: 0 | 1): Reader => async (start, count) => Float32Array.from({ length: count }, (_, k) => {
    const i = start + k;
    if (i < 0) return 0;
    return (voice[i - (own === 0 ? 0 : later[who(i)])] ?? 0) + Math.sin(i * 12.9898 + own) * 0.0005;
  });
  return [mic(0), mic(1)];
}

test('ki beszél: a hang útkülönbségéből, a két beszélő váltásánál vált', async () => {
  // Az első beszélő hangja 30 mintával (2 ms) később ér a második kamerához, a másodiké ennyivel előbb.
  const [one, two] = room(40, [30, -30], 10);
  const turns = (await findTalkers(one, two, 40))!;
  expect(turns.map((t) => t.camera)).toEqual([1, 2, 1, 2]);
  turns.slice(1).forEach((t, i) => expect(Math.abs(t.time - 10 * (i + 1))).toBeLessThan(0.5));
}, 30_000);

test('ki beszél: ha mindenki egyforma messze van, nem találgat', async () => {
  const [one, two] = room(30, [0, 0], 10);
  expect(await findTalkers(one, two, 30)).toBeNull();
}, 30_000);

test('ki beszél: egy közbeszólás nem vált kamerát, a két óra csúszása nem zavar', () => {
  const favors = Float32Array.from({ length: 200 }, (_, n) => (n > 90 && n < 96 ? -5 : 4));
  expect(new Set(steadyPath(favors))).toEqual(new Set([1]));
  // 5 perc, a késés 20 ppm-mel csúszik: a végére 96 mintányi.
  const count = 3000;
  const tops = Int32Array.from({ length: count }, (_, n) => Math.round((n % 60 < 30 ? -20 : 25) + 20e-6 * 1600 * n));
  const delays = twoDelays(tops, new Float32Array(count).fill(9), new Float32Array(count).fill(20))!;
  expect(delays.slope / 1600).toBeCloseTo(20e-6, 6);
  expect(delays.far - delays.near).toBeGreaterThanOrEqual(44);
});

test('sérült hangsáv: a videó hang nélkül nyílik meg, és nem akad el rajta a program', async () => {
  const file = new Blob([readFileSync(new URL('./fixtures/serult-hang.mp4', import.meta.url))]);
  expect((await openMedia(file)).audio).toBeNull();
  await expect(openSong(file)).rejects.toThrow('sérült');
});
