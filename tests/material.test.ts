import { expect, test } from 'vitest';
import { cutToBeats } from '../src/model/beat';
import { BREATH, focusView, placeDrifts } from '../src/model/focus';
import { decodeSubtitles, parseSubtitles, toSrt } from '../src/model/srt';
import { split, stillClip } from '../src/model/timeline';
import { captionsFrom, placeTitles } from '../src/model/titles';
import type { Clip, Source } from '../src/model/types';
import { LEVELS, waveBars, waveLevels } from '../src/model/wave';

const clip = (id: string, from: number, to: number, extra: Partial<Clip> = {}): Clip => ({ id, sourceId: 'a', in: from, out: to, muted: false, ...extra });
const near = (zoom: number) => ({ zoom, x: 0.5, y: 0.5 });

test('fotók: a felváltva közelítő és távolodó képek a váltásnál egyforma nagyok', () => {
  const clips = [stillClip('1', 3), stillClip('2', 3), stillClip('3', 3)].map((c, i): Clip => ({ ...c, drift: { kind: i % 2 ? 'out' : 'in', ...near(1.12) } }));
  const placed = placeDrifts(clips);
  const zoom = (t: number) => focusView(placed, t)?.zoom ?? 1;
  expect(zoom(0)).toBe(1);
  expect(zoom(2.999)).toBeCloseTo(1.12, 3);
  expect(zoom(3.001)).toBeCloseTo(1.12, 3);
  expect(zoom(5.999)).toBeCloseTo(1, 3);
  expect(zoom(1.5)).toBeCloseTo(Math.sqrt(1.12), 4);
});

test('élő közelítés: kettévágás után sem ugrik, és a ráközelítés simán rá tud épülni', () => {
  const whole = [clip('c', 0, 40, { drift: { kind: 'live', ...near(1.08) } })];
  const before = placeDrifts(whole);
  const after = placeDrifts(split(whole, 13));
  for (const t of [1, 5, 12.9, 13.1, 20, 33]) expect(focusView(after, t)?.zoom ?? 1).toBeCloseTo(focusView(before, t)?.zoom ?? 1, 6);
  expect(focusView(before, BREATH / 2)!.zoom).toBeCloseTo(1.08, 5);

  const moves = [{ from: 8, to: 13, focus: { id: 'f', sourceId: 'a', time: 8, length: 5, x: 0.8, y: 0.3, zoom: 2 } }, ...before];
  const zooms = Array.from({ length: 700 }, (_, i) => focusView(moves, 7 + i / 100)?.zoom ?? 1);
  expect(Math.max(...zooms)).toBeCloseTo(2, 3);
  zooms.slice(1).forEach((z, i) => expect(Math.abs(z - zooms[i])).toBeLessThan(0.05));
});

test('ütemre vágás: csak a fotók hossza változik, a felvételé nem', () => {
  const clips = [clip('v', 0, 3.3), stillClip('1', 3), stillClip('2', 3), stillClip('3', 3)];
  const beats = Array.from({ length: 60 }, (_, i) => i * 0.5);
  const own = new Set(clips.slice(1).map((c) => c.id));
  const next = cutToBeats(clips, beats, new Map([['a', { duration: 10 }]]), null, (c) => own.has(c.id));
  expect(next[0]).toBe(clips[0]);
  let at = 3.3;
  for (const c of next.slice(1, 3)) {
    at += (c.out - c.in) / c.speed!;
    expect((at * 2) % 1).toBeCloseTo(0, 5);
  }
});

test('hanghullám: a kivágott rész hangja nincs benne, középen a mostani pillanat áll', () => {
  const source = { id: 'a', hasAudio: true } as Source;
  // A felvétel 2–4 mp között szól.
  const waves = { height: (_: Source, from: number) => (from >= 2 && from < 4 ? 1 : 0) };
  const levels = waveLevels([clip('x', 1, 3), clip('y', 5, 6), clip('z', 3, 3.5, { muted: true })], new Map([['a', source]]), waves);
  const loud = [...levels].map((v, i) => (v > 200 ? i / LEVELS : -1)).filter((t) => t >= 0);
  expect(loud[0]).toBeCloseTo(1, 1);
  expect(loud[loud.length - 1]).toBeCloseTo(2, 1);
  const bars = waveBars(levels, 1.2, 47);
  expect(bars[23]).toBeCloseTo(1, 2);
  expect(bars[22]).toBe(bars[24]);
  expect(bars[0]).toBe(0);
});

test('feliratfájl: SRT és VTT, formázás, két sor, régi magyar kódolás', () => {
  expect(parseSubtitles('\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Első</i> sor\r\nmásodik fele\r\n\r\n2\r\n01:02:03,004 --> 01:02:04,000 X1:10\r\n{\\an8}Vége')).toEqual([
    { from: 1.5, to: 3, text: 'Első sor második fele' }, { from: 3723.004, to: 3724, text: 'Vége' },
  ]);
  expect(parseSubtitles('WEBVTT\n\nNOTE valami\n\n00:02.000 --> 00:04.500 align:start\nSzia &amp; üdv')).toEqual([{ from: 2, to: 4.5, text: 'Szia & üdv' }]);
  expect(parseSubtitles('ez nem felirat')).toEqual([]);
  expect(decodeSubtitles(Uint8Array.from([0xd5, 0x72, 0xfc, 0x6c, 0x74]).buffer)).toBe('Őrült');
  expect(decodeSubtitles(new TextEncoder().encode('Őrült').buffer as ArrayBuffer)).toBe('Őrült');
});

test('behozott felirat: kivitel után ugyanaz jön vissza, és vágás után a jelenetnél marad', () => {
  const clips = [clip('x', 0, 10)];
  const cues = [{ from: 1, to: 2.5, text: 'Egy' }, { from: 6, to: 7, text: 'Kettő' }];
  const lines = captionsFrom(cues.map((c) => ({ ...c, unsure: false, spoken: [] })), clips, 0, 'subtitle');
  expect(parseSubtitles(toSrt(placeTitles(lines, clips)))).toEqual(cues);
  const [only] = placeTitles(lines, [clip('x', 5, 10)]);
  expect(only).toMatchObject({ from: 1, title: { text: 'Kettő' } });
});
