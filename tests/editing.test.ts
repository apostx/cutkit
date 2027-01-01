import { describe, expect, it } from 'vitest';
import { loudPart } from '../src/media/waves';
import { wantsProxy } from '../src/media/proxy';
import { commandOf, fasterPace } from '../src/model/keys';
import { moveMany } from '../src/model/timeline';
import type { Clip, Source } from '../src/model/types';

describe('több darab együtt', () => {
  const clip = (id: string, fixed?: Clip['fixed']): Clip => ({ id, sourceId: 's', in: 0, out: 1, muted: false, ...(fixed && { fixed }) });
  const clips = [clip('be', 'intro'), ...'abcde'.split('').map((id) => clip(id)), clip('ki', 'outro')];
  const order = (ids: string, where: Parameters<typeof moveMany>[2]) => moveMany(clips, new Set(ids), where).map((c) => c.id).join(' ');

  it('a legelejére és a legvégére az intró után, az outró elé kerül, a sorrendje marad', () => {
    expect(order('db', 'first')).toBe('be b d a c e ki');
    expect(order('db', 'last')).toBe('be a c e b d ki');
  });
  it('eggyel arrébb a szomszédos darabot ugorja át', () => {
    expect(order('bc', 1)).toBe('be a d b c e ki');
    expect(order('bc', -1)).toBe('be b c a d e ki');
    expect(order('ab', -1)).toBe('be a b c d e ki');
    expect(order('de', 1)).toBe('be a b c d e ki');
  });
  it('a szétszórt kijelölés is együtt mozdul, az állandó részek nem', () => {
    expect(order('ad', 1)).toBe('be b c e a d ki');
    expect(moveMany(clips, new Set(['be', 'ki']), 'last')).toEqual(clips);
  });
});

describe('gyorsbillentyűk', () => {
  const press = (key: string, more: Partial<KeyboardEvent> = {}) => commandOf({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });
  it('a megszokott billentyűket ismeri, a böngészőét nem veszi el', () => {
    expect(press('L')).toBe('faster');
    expect(press('ArrowLeft')).toBe('stepBack');
    expect(press('ArrowLeft', { shiftKey: true })).toBe('secondBack');
    expect(press('z', { ctrlKey: true })).toBe('undo');
    expect(press('Z', { metaKey: true, shiftKey: true })).toBe('redo');
    expect(press('s', { ctrlKey: true })).toBe('save');
    expect(press('l', { ctrlKey: true })).toBeNull();
    expect(press('ArrowLeft', { altKey: true })).toBeNull();
    expect(press('x')).toBeNull();
  });
  it('az L kétszer gyorsít, aztán ott marad', () => {
    expect([1, 1.5, 2].map(fasterPace)).toEqual([1.5, 2, 2]);
  });
});

describe('hullámforma és könnyű előnézet', () => {
  it('a hangos rész szintjét egyetlen koccanás nem viszi el', () => {
    const peaks = new Uint8Array(1000).fill(20);
    peaks.fill(90, 0, 300);
    peaks[500] = 255;
    expect(loudPart(peaks)).toBeCloseTo(90 / 255);
    expect(loudPart(new Uint8Array(100))).toBe(0);
  });
  it('csak a nagy felvételhez ajánl másolatot', () => {
    const source = (width: number, height: number, frameRate = 30, more: Partial<Source> = {}) => ({ width, height, frameRate, ...more }) as Source;
    expect(wantsProxy(source(3840, 2160))).toBe(true);
    expect(wantsProxy(source(1920, 1080, 60))).toBe(true);
    expect(wantsProxy(source(1920, 1080))).toBe(false);
    expect(wantsProxy(source(3840, 2160, 30, { still: true }))).toBe(false);
  });
});
