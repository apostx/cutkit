import { describe, expect, it } from 'vitest';
import { ClippingMeter } from '../src/audio/clipping';
import { findings, type Checkup } from '../src/model/check';
import { copySettings, copyTargets } from '../src/model/copy';
import { leftovers, putBack } from '../src/model/leftovers';
import { noteAt, placeNotes } from '../src/model/notes';
import { moveTo, removeRanges, toSegments, totalDuration, trim } from '../src/model/timeline';
import type { Clip, Source } from '../src/model/types';
import { isBlack } from '../src/picture/dark';

const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${more.sourceId ?? 'a'}${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });
const source = (id: string, duration: number, more: Partial<Source> = {}): Source => ({ id, duration, file: new File([], `${id}.mp4`), url: '', name: id, width: 1920, height: 1080, frameRate: 30, hasAudio: true, footage: true, ...more });
const library = (...list: Source[]) => new Map(list.map((s) => [s.id, s]));
const parts = (list: { sourceId: string; from: number; to: number }[]) => list.map((p) => [p.sourceId, +p.from.toFixed(2), +p.to.toFixed(2)]);

describe('kivágott részek', () => {
  it('ami nincs az idősávon, az kimaradt: eleje, közepe, vége és a teljesen kidobott felvétel is', () => {
    const sources = library(source('a', 20), source('b', 5), source('kép', 3, { footage: undefined }), source('hang', 9, { sound: true }));
    expect(parts(leftovers({ clips: [clip(2, 6), clip(8, 18)], dubs: {} }, sources))).toEqual([['a', 0, 2], ['a', 6, 8], ['a', 18, 20], ['b', 0, 5]]);
    // Régi mentésben nincs jelölve, mi a felvétel: ott csak az számít, ami az idősávon van.
    expect(parts(leftovers({ clips: [clip(0, 15)], dubs: {} }, library(source('a', 20, { footage: undefined }))))).toEqual([['a', 15, 20]]);
  });
  it('az átalakított másolat, a második kamera és az elforgatott változat nem számít kivágásnak', () => {
    const made = source('m', 4, { made: true, footage: undefined, origin: { id: 'a', in: 6, out: 10 } });
    const turned = source('f', 5, { turned: { from: 'e', by: 90 } });
    const clips = [clip(0, 6), clip(0, 4, { sourceId: 'm' }), clip(10, 12), clip(9, 17, { sourceId: 'b' }), clip(0, 5, { sourceId: 'f' })];
    const dubs = { b: { mediaId: 'a', offset: 3, camera: { of: 'a', offset: -3 } } };
    expect(leftovers({ clips, dubs }, library(source('a', 20), source('b', 17), made, turned, source('e', 5)))).toEqual([]);
  });
  it('kivágás után visszatéve ugyanaz a videó lesz', () => {
    const whole = [clip(0, 10, { view: { tilt: 2, zoom: 1, x: 0.5, y: 0.5 }, gain: 2 }), clip(0, 5, { sourceId: 'b' })];
    const cut = removeRanges(whole, [{ from: 3, to: 5 }]);
    const [part] = leftovers({ clips: cut, dubs: {} }, library(source('a', 10), source('b', 5)));
    const { clips, at } = putBack(cut, part);
    expect(at).toBe(3);
    expect(toSegments(clips)).toEqual(toSegments(whole));
  });
  it('az elejéről hiányzó az első darab elé, az ismeretlen a végére kerül, de az outró elé', () => {
    const clips = [clip(4, 8), clip(0, 2, { sourceId: 'o', fixed: 'outro' })];
    expect(putBack(clips, { sourceId: 'a', from: 0, to: 4 }).at).toBe(0);
    expect(putBack(clips, { sourceId: 'b', from: 0, to: 4 }).at).toBe(4);
  });
});

describe('átrendezés', () => {
  const ids = (clips: readonly Clip[]) => clips.map((c) => c.sourceId).join('');
  const clips = ['i', 'a', 'b', 'c', 'o'].map((id): Clip => clip(0, 1, { id, sourceId: id, ...(id === 'i' && { fixed: 'intro' as const }), ...(id === 'o' && { fixed: 'outro' as const }) }));
  it('bárhová húzható, de az intró és az outró a helyén marad', () => {
    expect([moveTo(clips, 1, 3), moveTo(clips, 3, 1), moveTo(clips, 2, 0), moveTo(clips, 1, 9), moveTo(clips, 0, 3)].map(ids)).toEqual(['ibcao', 'icabo', 'ibaco', 'ibcao', 'iabco']);
  });
  it('kameraváltásnál a hang csak addig folytatódik, amíg a két darab egymás mellett van', () => {
    const pair: Clip[] = [clip(0, 4), clip(1, 3, { sourceId: 'b', follows: { sourceId: 'a', out: 4 } }), clip(8, 9)];
    expect(toSegments(pair)[1].follows).toBeTruthy();
    expect(toSegments(moveTo(pair, 1, 2)).some((s) => s.follows)).toBe(false);
    expect(toSegments(trim(pair, 0, 'out', 3, 10)).some((s) => s.follows)).toBe(false);
  });
});

it('jegyzet: a jelenettel együtt mozog, és kivágás után sem vész el', () => {
  const clips = [clip(0, 10), clip(0, 5, { sourceId: 'b' })];
  const notes = [noteAt(clips, 11, 'második')!, noteAt(clips, 4, 'első')!];
  expect(placeNotes(notes, clips).map(({ at, note }) => [at, note.text])).toEqual([[4, 'első'], [11, 'második']]);
  expect(placeNotes(notes, [clip(0, 2), clip(7, 10)]).map(({ at }) => at)).toEqual([0, 2]);
});

it('beállítás átvitele: csak a kért dolog, az intró és az álló kép kimarad', () => {
  const view = { tilt: 3, zoom: 1.2, x: 0.5, y: 0.5 };
  const clips = [clip(0, 4, { view, gain: 1.5, speed: 2 }), clip(0, 1, { fixed: 'intro' }), clip(5, 9, { muted: true }), clip(5, 5.004, { freeze: true }), clip(0, 0.15, { sourceId: 'b' })];
  expect(copyTargets(clips, 0, false)).toEqual([2, 4]);
  expect(copyTargets(clips, 0, true)).toEqual([2]);
  const next = copySettings(clips, 0, ['view', 'gain', 'speed'], false);
  expect(next[2]).toEqual({ ...clips[2], view, gain: 1.5, speed: 2 });
  expect(next[4]).toEqual({ ...clips[4], view, gain: 1.5 }); // gyorsítva túl rövid lenne
  expect([next[1], next[3]]).toEqual([clips[1], clips[3]]);
  expect(copySettings(next, 4, ['muted'], false)[2]).toEqual({ ...next[2], muted: false });
});

describe('ellenőrzés', () => {
  const fine: Checkup = { black: [], silence: [], distorted: [], loudness: -15 };
  const kinds = (checkup: Checkup, clips: Clip[], sources: Map<string, Source>, notes = placeNotes([], clips), enhancing = false) => findings(checkup, clips, sources, notes, enhancing).map((f) => f.kind);
  it('rendes videónál hallgat', () => {
    expect(kinds(fine, [clip(0, 10)], library(source('a', 10)))).toEqual([]);
  });
  it('időrendben sorolja, amit talált', () => {
    const clips = [clip(0, 10), clip(11, 11.2), clip(12, 20), clip(0, 5, { sourceId: 'b' })];
    const note = placeNotes([noteAt(clips, 15, 'kép ide')!], clips);
    const checkup = { ...fine, black: [{ from: 2, to: 3 }], silence: [{ from: 12, to: 17 }], distorted: [{ from: 5, to: 6 }], loudness: -30 };
    expect(kinds(checkup, clips, library(source('a', 20), source('b', 5, { width: 1080, height: 1920 })), note)).toEqual(['quiet', 'black', 'distorted', 'crumb', 'silence', 'note', 'bars']);
    expect(kinds(checkup, clips, library(source('a', 20), source('b', 5)), [], true)).not.toContain('quiet');
  });
  it('a kameraváltás rövid darabja nem morzsa', () => {
    expect(kinds(fine, [clip(0, 4), clip(4, 4.2, { follows: true })], library(source('a', 10)))).toEqual([]);
    expect(totalDuration([clip(4, 4.2)])).toBeLessThan(0.4);
  });
  it('a torz hangot a hangostól megkülönbözteti', () => {
    let seed = 3;
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    // Beszédszerű: sok halk és kevés hangos minta.
    const voice = Float32Array.from({ length: 48_000 }, (_, i) => 0.9 * noise() ** 3 * Math.abs(Math.sin(i / 3000)));
    const meter = new ClippingMeter();
    meter.add([voice, voice]);
    const torn = voice.map((v) => Math.max(-0.9, Math.min(0.9, v * 4)));
    meter.add([torn, torn]);
    const tone = Float32Array.from({ length: 48_000 }, (_, i) => 0.95 * Math.sin(i / 20));
    meter.add([tone, tone]);
    expect(meter.bad).toEqual([1]);
  });
  it('a fekete kép fekete, az éjszakai felvétel nem az', () => {
    const picture = (light: (i: number) => number) => new Uint8ClampedArray(Array.from({ length: 48 * 27 * 4 }, (_, i) => light(i >> 2)));
    expect(isBlack(picture(() => 4))).toBe(true);
    expect(isBlack(picture((i) => (i % 50 === 0 ? 120 : 6)))).toBe(false);
  });
});
