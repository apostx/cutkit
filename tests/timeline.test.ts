import { describe, expect, it } from 'vitest';
import { formatRemaining, formatTime, formatWhen, resolutionLabel } from '../src/model/format';
import { emptyHistory, historyReducer, type HistoryAction } from '../src/model/history';
import { EMPTY_PROJECT } from '../src/model/project';
import type { Title } from '../src/model/titles';
import { append, canSplit, clipStart, locate, mainSourceId, move, remove, removeRanges, split, toSegments, totalDuration, trim } from '../src/model/timeline';
import type { Clip, Music } from '../src/model/types';
import { countJumps, zoomPlan, zoomWindow } from '../src/model/zoom';

const clip = (id: string, sourceId: string, from: number, to: number): Clip => ({ id, sourceId, in: from, out: to, muted: false });
const clips = [clip('a', 's1', 2, 6), clip('b', 's2', 0, 3)];

describe('idősáv', () => {
  it('megtalálja az aktuális darabot, határon a későbbit, a végén az utolsót', () => {
    expect(locate(clips, 0)).toEqual({ index: 0, start: 0, sourceTime: 2 });
    expect(locate(clips, 4)).toEqual({ index: 1, start: 4, sourceTime: 0 });
    expect(locate(clips, 7)).toEqual({ index: 1, start: 4, sourceTime: 3 });
    expect(locate([], 0)).toBeNull();
  });

  it('kettévágáskor nem vész el és nem duplázódik semmi', () => {
    const next = split(clips, 1.5);
    expect(next.map((c) => [c.in, c.out])).toEqual([[2, 3.5], [3.5, 6], [0, 3]]);
    expect(new Set(next.map((c) => c.id)).size).toBe(3);
    expect(totalDuration(next)).toBeCloseTo(totalDuration(clips));
    expect(clipStart(next, 2)).toBeCloseTo(4);
  });

  it('a darab szélén nem enged vágni', () => {
    expect(canSplit(clips, 0.05)).toBe(false);
    expect(canSplit(clips, 4)).toBe(false);
    expect(split(clips, 4)).toEqual(clips);
  });

  it('a vágás szélei a forráson belül maradnak', () => {
    expect(trim(clips, 0, 'in', -5, 10)[0].in).toBe(0);
    expect(trim(clips, 0, 'in', 9, 10)[0].in).toBeCloseTo(5.9);
    expect(trim(clips, 0, 'out', 99, 10)[0].out).toBe(10);
    expect(trim(clips, 0, 'out', 0, 10)[0].out).toBeCloseTo(2.1);
  });

  it('mozgat és töröl', () => {
    expect(move(clips, 0, 1).map((c) => c.id)).toEqual(['b', 'a']);
    expect(move(clips, 0, -1).map((c) => c.id)).toEqual(['a', 'b']);
    expect(remove(clips, 0).map((c) => c.id)).toEqual(['b']);
  });

  it('kivesz több részt, darabhatáron át is', () => {
    const cut = removeRanges(clips, [{ from: 0, to: 0.5 }, { from: 1, to: 2 }, { from: 3.5, to: 4.5 }]);
    expect(cut.map((c) => [c.sourceId, c.in, c.out])).toEqual([['s1', 2.5, 3], ['s1', 4, 5.5], ['s2', 0.5, 3]]);
    expect(totalDuration(cut)).toBeCloseTo(totalDuration(clips) - 2.5);
    expect(new Set(cut.map((c) => c.id)).size).toBe(3);
    expect(removeRanges(clips, [])).toEqual(clips);
    expect(removeRanges(clips, [{ from: 0, to: 99 }])).toEqual([]);
  });

  it('exporthoz összeolvasztja az összeérő darabokat', () => {
    expect(toSegments(split(clips, 1.5))).toEqual(toSegments(clips));
    const cut = split(clips, 1.5);
    cut[1] = { ...cut[1], muted: true };
    expect(toSegments(cut)).toHaveLength(3);
  });
});

describe('vágások elrejtése', () => {
  const part = (sourceId: string, from: number, to: number) => clip(`${sourceId}${from}`, sourceId, from, to);

  it('minden ugrásnál vált, összeérő daraboknál és új felvételnél nem', () => {
    const list = [part('a', 0, 2), part('a', 3, 4), part('a', 4, 5), part('a', 6, 7), part('b', 0, 2), part('b', 5, 6)];
    expect(zoomPlan(list)).toEqual([false, true, true, false, false, true]);
    expect(countJumps(list)).toBe(3);
    expect(zoomPlan([])).toEqual([]);
  });

  it('a közelített rész a képen belül marad, és a megadott pont a helyén', () => {
    for (const [x, y] of [[0, 0], [1, 1], [0.5, 0.4]]) {
      const { left, top, size } = zoomWindow({ x, y });
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + size).toBeLessThanOrEqual(1 + 1e-9);
      expect((x - left) / size).toBeCloseTo(x);
      expect((y - top) / size).toBeCloseTo(y);
    }
  });
});

describe('intró és outró', () => {
  const part = (sourceId: string, length: number, fixed?: 'intro' | 'outro') => ({ id: sourceId, sourceId, in: 0, out: length, muted: false, ...(fixed && { fixed }) });

  it('az új videó az outró elé kerül', () => {
    const list = [part('i', 5, 'intro'), part('a', 10), part('o', 5, 'outro')];
    expect(append(list, [part('b', 3)]).map((c) => c.sourceId)).toEqual(['i', 'a', 'b', 'o']);
    expect(append([part('a', 10)], [part('b', 3)]).map((c) => c.sourceId)).toEqual(['a', 'b']);
    expect(append([], [part('b', 3)]).map((c) => c.sourceId)).toEqual(['b']);
  });

  it('a kész videó mérete a felvételhez igazodik, nem a hosszabb intróhoz', () => {
    expect(mainSourceId([part('i', 60, 'intro'), part('a', 10), part('b', 4)])).toBe('a');
    expect(mainSourceId([part('i', 60, 'intro')])).toBe('i');
  });

  it('a mentéshez is átmegy, hogy melyik darab az intró', () => {
    expect(toSegments([part('i', 5, 'intro'), part('a', 10)]).map((s) => s.fixed)).toEqual(['intro', undefined]);
  });
});

describe('visszavonás', () => {
  const run = (...actions: HistoryAction[]) => actions.reduce(historyReducer, emptyHistory);
  const cut: HistoryAction = { type: 'commit', change: { clips } };

  it('visszavonás és mégis', () => {
    let h = run(cut, { type: 'commit', change: { clips: [clips[0]] } }, { type: 'undo' });
    expect(h.present.clips).toBe(clips);
    h = historyReducer(h, { type: 'redo' });
    expect(h.present.clips).toEqual([clips[0]]);
    expect(historyReducer(h, { type: 'redo' })).toBe(h);
  });

  it('a címek, a zene és a többi is visszavonható, egymás után', () => {
    const title = { id: 't' } as Title;
    let h = run(cut, { type: 'commit', change: ({ titles }) => ({ titles: [...titles, title] }) }, { type: 'commit', change: { music: { name: 'dal' } as Music } });
    h = historyReducer(h, { type: 'undo' });
    expect([h.present.music, h.present.titles]).toEqual([null, [title]]);
    h = historyReducer(h, { type: 'undo' });
    expect([h.present.titles, h.present.clips]).toEqual([[], clips]);
  });

  it('a gépelés egy lépés, de másik mező vagy visszavonás után újat kezd', () => {
    const write = (intro: string, merge = 'bevezető'): HistoryAction => ({ type: 'commit', change: { chapters: { intro, items: [] } }, merge });
    let h = run(cut, write('E'), write('El'), write('Eleje'), write('Más', 'másik'));
    expect(h.past).toHaveLength(3);
    h = historyReducer(historyReducer(h, { type: 'undo' }), { type: 'undo' });
    expect(h.present.chapters.intro).toBe('Bevezető');
    expect(run(cut, write('E'), { type: 'undo' }, write('F')).past).toHaveLength(2);
  });

  it('a változatlan módosítás nem lépés', () => {
    const h = run(cut);
    expect(historyReducer(h, cut)).toBe(h);
  });

  it('a megnyitott projekt az első lépés, azon túl nincs visszavonás a kezdőlapig', () => {
    const h = run({ type: 'open', project: { ...EMPTY_PROJECT, clips } });
    expect(h.past).toHaveLength(1);
    expect(historyReducer(historyReducer(h, { type: 'commit', change: { clips: [] } }), { type: 'undo' }).present.clips).toBe(clips);
    expect(historyReducer(h, { type: 'open', project: null })).toBe(emptyHistory);
  });
});

it('formázás', () => {
  expect(formatTime(21.43)).toBe('0:21,4');
  expect(formatTime(3723, false)).toBe('1:02:03');
  expect(formatRemaining(95)).toBe('kb. 2 perc');
  const now = new Date(2026, 11, 31, 18, 0).getTime();
  expect(formatWhen(new Date(2026, 11, 31, 9, 5).getTime(), now)).toBe('ma 9:05');
  expect(formatWhen(new Date(2026, 11, 30, 23, 59).getTime(), now)).toBe('tegnap 23:59');
  expect(resolutionLabel(3840, 2160)).toBe('4K');
  expect(resolutionLabel(1080, 1920)).toBe('1080p');
});
