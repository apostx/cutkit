import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { journey } from '../src/map/draw';
import { decodeMap, findPlaces, frameFor, fromPixel, readPlaces, toPixel, unwrap } from '../src/map/geo';
import { scriptOf, spokenLines } from '../src/model/script';
import { asHashtag, suggestTags } from '../src/model/suggest';
import { withTracks } from '../src/model/tags';
import { growth, placeTitles, sliceTitles, trackAt, type Title } from '../src/model/titles';
import type { Clip } from '../src/model/types';
import { trackShift } from '../src/picture/titles';

const data = (name: string) => readFileSync(new URL(`../src/map/data/${name}`, import.meta.url));
const places = readPlaces(JSON.parse(data('varosok.json').toString()));
const { world, detail } = decodeMap(new Uint8Array(data('terkep.bin')));

test('térkép: a keresés ékezet nélkül, magyar névvel és kis faluval is megy', () => {
  const first = (query: string) => findPlaces(places, query)[0];
  expect(first('budapest')).toMatchObject({ name: 'Budapest', country: 'Magyarország' });
  expect(first('becs')).toMatchObject({ name: 'Bécs', country: 'Ausztria' });
  expect(first('kolozs').name).toBe('Kolozsvár');
  expect(first('new york').lat).toBeCloseTo(40.7, 1);
  expect(first('tihany').country).toBe('Magyarország');
  expect(findPlaces(places, 'szent')).toHaveLength(6);
  expect(findPlaces(places, '  ')).toEqual([]);
  expect(findPlaces(places, 'xyzq')).toEqual([]);
});

test('térkép: a városok a szárazföldön vannak, a Balaton közepe tóban', () => {
  const inside = (lines: typeof world.land, lat: number, lon: number) => {
    const [x, y] = [lon * 1000, lat * 1000];
    let hit = false;
    for (const { points, box } of lines) {
      if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
        if (points[i + 1] > y !== points[j + 1] > y && x < ((points[j] - points[i]) * (y - points[i + 1])) / (points[j + 1] - points[i + 1]) + points[i]) hit = !hit;
      }
    }
    return hit;
  };
  for (const [lat, lon] of [[47.5, 19.04], [48.2, 16.37], [41.9, 12.48], [51.5, -0.1]]) expect(inside(detail.land, lat, lon)).toBe(true);
  for (const [lat, lon] of [[43.5, 15], [41, 5], [55, 3]]) expect(inside(detail.land, lat, lon)).toBe(false);
  for (const [lat, lon] of [[47.5, 19.04], [35.7, 139.5], [-23.5, -46.6], [40, -100]]) expect(inside(world.land, lat, lon)).toBe(true);
  expect(inside(world.land, 30, -40)).toBe(false);
  expect(inside(detail.lakes, 46.84, 17.73)).toBe(true);
});

test('térkép: minden megálló látszik, a Csendes-óceánon át a rövidebb úton', () => {
  const stops = [{ name: 'Tokió', lat: 35.7, lon: 139.7 }, { name: 'Los Angeles', lat: 34, lon: -118.2 }];
  const far = unwrap(stops);
  expect(far[1].lon).toBeCloseTo(241.8, 1);
  for (const [w, h] of [[1920, 1080], [1080, 1920]]) {
    const frame = frameFor(stops, w, h);
    for (const { lat, lon } of far) {
      const [x, y] = toPixel(frame, lat, lon);
      expect(x).toBeGreaterThan(w * 0.15);
      expect(x).toBeLessThan(w * 0.85);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(h);
      const back = fromPixel(frame, x, y);
      expect(back.lat).toBeCloseTo(lat, 6);
      expect(((back.lon - lon + 540) % 360) - 180).toBeCloseTo(0, 6);
    }
  }
});

test('térkép: az út az elején áll, a megállónál pihen, és a végére odaér', () => {
  expect(journey([100, 100], 6, 0.2)).toEqual({ leg: 0, part: 0 });
  expect(journey([100, 100], 6, 6)).toEqual({ leg: 1, part: 1 });
  const steps = Array.from({ length: 180 }, (_, i) => journey([100, 400], 6, i / 30)).map(({ leg, part }) => leg + part);
  steps.slice(1).forEach((v, i) => expect(v).toBeGreaterThanOrEqual(steps[i] - 1e-9));
  expect(steps.filter((v) => v === 1).length).toBeGreaterThan(5);
});

const clip = (id: string, from: number, to: number, extra: Partial<Clip> = {}): Clip => ({ id, sourceId: 'a', in: from, out: to, muted: false, ...extra });
const tag = (points: NonNullable<Title['points']>, time = 0, length = 4): Title => ({ id: 't', sourceId: 'a', time, length, style: 'tag', text: 'Bodza', sub: '', color: '#ffffff', points });
const size = { width: 1920, height: 1080 };

test('követő felirat: vágás, igazítás és más alakú kép után is a helyén mutat', () => {
  const points = [{ sourceId: 'a', time: 2, x: 0.2, y: 0.5 }, { sourceId: 'a', time: 6, x: 0.6, y: 0.5 }];
  const sources = new Map([['a', { width: 1920, height: 1080 }], ['allo', { width: 1080, height: 1920 }]]);
  const at = (clips: Clip[], title: Title, time: number, from = sources) => trackAt(withTracks(placeTitles([title], clips), clips, from, [], size)[0].track!, time);
  expect(at([clip('x', 0, 10)], tag(points, 2), 4).x).toBeCloseTo(0.4, 2);
  // Az elejéből levágva a jelenettel együtt jön előbbre.
  expect(at([clip('x', 2, 10)], tag(points, 2), 2).x).toBeCloseTo(0.4, 2);
  // Kétszeres közelítés a kép közepére: minden kétszer olyan messze van a középtől.
  expect(at([clip('x', 0, 10, { view: { tilt: 0, zoom: 2, x: 0.5, y: 0.5 } })], tag(points, 2), 4).x).toBeCloseTo(0.3, 2);
  // Álló felvétel fekvő videóban: a közepén, keskeny sávban.
  const portrait = new Map([['a', sources.get('allo')!]]);
  expect(at([clip('x', 0, 10)], tag(points, 2), 4, portrait).x).toBeCloseTo(0.5 - 0.1 * (1080 / 1920) ** 2, 2);
  const [cut] = sliceTitles(withTracks(placeTitles([tag(points, 2)], [clip('x', 0, 10)]), [clip('x', 0, 10)], sources, [], size), 3, 8);
  expect(trackAt(cut.track!, 1).x).toBeCloseTo(0.4, 2);
});

test('mozgó kép: páros képponton áll, és a kép szélén belül marad', () => {
  const box = { x: 900, y: 500, width: 120, height: 40 };
  const track = [{ at: 0, x: 0.5, y: 0.5 }, { at: 1, x: 0.6, y: 0.5 }, { at: 2, x: 2, y: -1 }];
  expect(trackShift(track, 0, box, 1920, 1080)).toEqual([0, 0]);
  expect(trackShift(track, 1, box, 1920, 1080)).toEqual([192, 0]);
  const [dx, dy] = trackShift(track, 5, box, 1920, 1080);
  expect([box.x + dx, box.y + dy]).toEqual([1800, 0]);
});

test('gépelés: lépésenként nő, nem csúszik', () => {
  const grow = { way: 'type' as const, length: 1, stops: [0.25, 0.5, 0.75, 1] };
  expect([0, 0.2, 0.26, 0.49, 0.51, 0.99].map((t) => growth(grow, t)?.visible)).toEqual([0, 0, 0.25, 0.25, 0.5, 0.75]);
  expect(growth(grow, 1)).toBeNull();
});

test('átirat: bekezdések szünetnél, fejezetcímek, időpontok', () => {
  const lines = [{ from: 0, to: 2, text: 'Sziasztok!' }, { from: 2.1, to: 4, text: 'Ma kenyeret sütünk.' }, { from: 7, to: 9, text: 'Kell hozzá liszt.' }, { from: 65, to: 67, text: 'Ennyi volt.' }];
  expect(scriptOf(lines, [], false)).toBe('Sziasztok! Ma kenyeret sütünk.\n\nKell hozzá liszt.\n\nEnnyi volt.');
  expect(scriptOf(lines, [{ at: 0, title: 'Bevezető' }, { at: 6.8, title: 'Hozzávalók' }], true)).toBe('## Bevezető\n\n[0:00] Sziasztok! Ma kenyeret sütünk.\n\n## Hozzávalók\n\n[0:07] Kell hozzá liszt.\n\n[1:05] Ennyi volt.');
  const subtitle = { from: 1, to: 2, title: { text: ' Javított sor ' } };
  expect(spokenLines([], [subtitle as never])).toEqual([{ from: 1, to: 2, text: 'Javított sor' }]);
});

test('címkék: visszatérő témaszavak és szópárok, a töltelékszavak nélkül', () => {
  const tags = suggestTags(['Ma kovászos kenyeret sütünk.', 'A kovászos kenyérhez jó liszt kell, nagyon jó liszt.', 'A kovászos kenyér hosszan kel.', 'Nagyon fontos a liszt.', 'Nagyon kell figyelni.'].map((text) => ({ text })));
  expect(tags[0]).toBe('kovászos kenyér');
  expect(tags).toContain('liszt');
  expect(tags).not.toContain('nagyon');
  expect(tags.join(', ').length).toBeLessThan(500);
  expect(asHashtag('kovászos kenyér')).toBe('#kovászoskenyér');
  expect(suggestTags([{ text: 'Egyszer elhangzó szavak csupán.' }])).toEqual([]);
});
