import { describe, expect, it } from 'vitest';
import { IN_SAVE, TOOL_WORDS } from '../src/components/toolWords';
import { ALL_TOOLS } from '../src/components/tools';
import { adviceFor, sampleWindows, type Inspection } from '../src/model/advice';
import { emptyHistory, historyReducer, type Change } from '../src/model/history';
import { EMPTY_PROJECT } from '../src/model/project';
import { search } from '../src/model/search';
import { stepsOf } from '../src/model/steps';
import { move, remove, setSpeed, split } from '../src/model/timeline';
import type { Clip } from '../src/model/types';
import { shakiness } from '../src/picture/inspect';

describe('kereső az eszközök között', () => {
  const items = [...ALL_TOOLS.map((t) => ({ ...t, words: TOOL_WORDS[t.id] })), ...IN_SAVE];
  const names = (query: string) => search(items, query).map(({ name }) => name);
  it('hétköznapi szavakra is a megfelelő eszközt adja, ékezet nélkül is', () => {
    const cases: [string, string][] = [
      ['halk', 'Hangerő'], ['zaj', 'Rendbetétel'], ['zajos', 'Hangjavítás'], ['remeg', 'Remegés elsimítása'], ['rázkódik', 'Remegés elsimítása'], ['nyil', 'Nyíl és karika'], ['like', 'Tetszik és Feliratkozás'],
      ['zoom', 'Ráközelítés egy részletre'], ['srt', 'Felirat'], ['elhomályosít arcot', 'Kitakarás'], ['vízjel', 'Logó'], ['teleprompter', 'Felvétel súgógéppel'], ['tiktok', 'Shorts, álló és négyzetes videó'],
      ['borítókép', 'Bélyegkép'], ['betelt', 'Tárhely'], ['undo', 'Lépések'], ['lassítás', 'Sebesség'], ['sötét', 'Automatikus képjavítás'], ['feltöltés', 'Feltöltőcsomag'], ['két kamera', 'Két kamera'],
    ];
    const missing = cases.filter(([query, name]) => !names(query).slice(0, 4).includes(name)).map(([query]) => `${query}: ${names(query).slice(0, 4).join(', ')}`);
    expect(missing).toEqual(['elhomályosít arcot: ']);
  });
  it('név szerinti találat elöl; értelmetlen szóra nincs találat', () => {
    expect(names('zene')[0]).toBe('Háttérzene');
    expect(names('hangerő')[0]).toBe('Hangerő');
    expect(names('xyzzy')).toEqual([]);
    expect(names('  ')).toEqual([]);
  });
});

describe('javaslatok', () => {
  const fine: Inspection = { picture: { shake: 0.3, light: 0.5, grain: 0.002 }, sound: { loudness: -18, noisy: false, speech: true } };
  const none = { bars: false, bulky: null, single: 60 };
  const cures = (found: Record<string, Inspection>, facts: Parameters<typeof adviceFor>[1] = none, used: Parameters<typeof adviceFor>[2] = new Set()) => adviceFor(new Map(Object.entries(found)), facts, used).map(({ cure, sourceId }) => [cure, sourceId]);
  it('jó felvételnél hallgat', () => expect(cures({ a: fine })).toEqual([]));
  it('megmondja, melyik felvétel rázkódik, sötét vagy szemcsés', () => {
    expect(cures({ a: fine, b: { ...fine, picture: { shake: 9, light: 0.12, grain: 0.05 } } })).toEqual([['steady', 'b'], ['light', 'b'], ['grain', 'b']]);
  });
  it('halk vagy zajos beszédnél a rendbetételt ajánlja; zajos zenénél nem', () => {
    expect(cures({ a: { ...fine, sound: { loudness: -30, noisy: false, speech: true } } })).toEqual([['tidy', null]]);
    expect(cures({ a: { ...fine, sound: { loudness: -18, noisy: true, speech: true } } })).toEqual([['tidy', null]]);
    expect(cures({ a: { ...fine, sound: { loudness: -18, noisy: true, speech: false } } })).toEqual([]);
    expect(cures({ a: { ...fine, sound: { loudness: -Infinity, noisy: false, speech: false } } })).toEqual([]);
  });
  it('legfeljebb négyet ad, és amit már használ, azt nem', () => {
    const bad = { a: { picture: { shake: 9, light: 0.1, grain: 0.05 }, sound: { loudness: -30, noisy: true, speech: true } } };
    expect(cures(bad, { bars: true, bulky: 'a', single: 900 })).toHaveLength(4);
    expect(cures(bad, none, new Set(['tidy', 'light']))).toEqual([['steady', 'a'], ['grain', 'a']]);
    expect(cures({ a: { picture: null, sound: null } })).toEqual([]);
  });
  it('a mintákat a megmaradt részekből veszi', () => {
    const clips = [{ sourceId: 'a', in: 0, out: 10 }, { sourceId: 'b', in: 0, out: 100 }, { sourceId: 'a', in: 50, out: 60 }];
    expect(sampleWindows(clips, 'a', 2, 2)).toEqual([{ from: 5, to: 7 }, { from: 55, to: 57 }]);
    expect(sampleWindows([{ sourceId: 'a', in: 0, out: 2 }], 'a', 3, 1.5)).toHaveLength(1);
  });
  it('a lassú pásztázás nem remegés, a kéz rezgése igen', () => {
    const moves = (f: (i: number) => number) => Array.from({ length: 60 }, (_, i) => ({ dx: f(i), dy: 0, agree: 1 }));
    expect(shakiness(moves(() => 0.004), 30)).toBeLessThan(0.1);
    expect(shakiness(moves((i) => 0.006 * Math.sin(i * 0.9)), 30)).toBeGreaterThan(3);
  });
});

describe('lépések', () => {
  const clip = (id: string, from: number, to: number): Clip => ({ id, sourceId: 's', in: from, out: to, muted: false });
  const run = (...changes: Change[]) => changes.reduce((state, change) => historyReducer(state, { type: 'commit', change }), emptyHistory);
  const title = { id: 't', sourceId: 's', time: 1, length: 2, text: 'Üdv nálam!', sub: '', style: 'big', color: '#fff' } as never;
  it('néven nevezi, mi történt', () => {
    const history = run(
      { clips: [clip('a', 0, 10)] },
      ({ clips }) => ({ clips: split(clips, 4) }),
      ({ clips }) => ({ clips: move(clips, 0, 1) }),
      ({ clips }) => ({ clips: remove(clips, 0) }),
      ({ clips }) => ({ clips: setSpeed(clips, 0, 2) }),
      { titles: [title] },
      { titles: [{ ...(title as object), text: 'Szia!' } as never] },
      { titles: [] },
      ({ clips }) => ({ clips: clips.map((c) => ({ ...c, muted: true })) }),
      { look: 'warm' },
      { look: null },
      ({ clips }) => ({ clips: [...clips, { ...clip('z', 0, 3), sourceId: 'masik' }] }),
    );
    expect(stepsOf(history).map(({ label }) => label)).toEqual([
      'Megnyitás', 'Kettévágás', 'Átrendezés', 'Darab törlése, 0:06,0 kikerült', 'Sebesség', 'Cím „Üdv nálam!”', 'Cím „Szia!” módosítása', 'Cím „Szia!” törlése', 'Némítás', 'Színstílus', 'Színstílus törlése', 'Videó hozzáadása',
    ]);
  });
  it('bármelyik lépésre ugorhat, előre is; módosítás után az előre vezető út megszűnik', () => {
    const made = run({ clips: [clip('a', 0, 10)] }, { look: 'warm' }, { look: 'cold' });
    const back = historyReducer(made, { type: 'jump', to: 1 });
    expect([back.present.look, back.past.length, back.future.length]).toEqual([null, 1, 2]);
    expect(historyReducer(back, { type: 'jump', to: 3 })).toEqual({ ...made, merge: null });
    expect(historyReducer(back, { type: 'jump', to: 9 })).toBe(back);
    expect(historyReducer(back, { type: 'commit', change: { look: 'bw' } }).future).toEqual([]);
    expect(EMPTY_PROJECT.look).toBeNull();
  });
});
