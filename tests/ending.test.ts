import { describe, expect, it } from 'vitest';
import { layoutEnding, layoutPosition } from '../src/audio/ending';
import { planMusic } from '../src/audio/music';

const beatsOf = (duration: number, tempo: number) => Array.from({ length: Math.floor((duration - 0.5) * tempo / 60) }, (_, i) => 0.5 + (i * 60) / tempo);
const SONG = 180;
const beats = beatsOf(SONG, 120); // fél másodperces ütemek

describe('zene a videó végére igazítva', () => {
  it.each([20, 61.3, 95, 150, 179, 181, 240, 333.3, 700])('%d másodperces videónál a szám eleje és vége is a helyén van', (length) => {
    for (const rhythm of [beats, []]) {
      const { pieces, cross } = layoutEnding(SONG, rhythm, length);
      const last = pieces[pieces.length - 1];
      expect(last.to).toBe(SONG);
      expect(last.at + last.to - last.from).toBeCloseTo(length, 6);
      expect(pieces[0].from).toBe(0);
      expect(pieces[0].at).toBeGreaterThanOrEqual(-1e-9);
      expect(pieces[0].at).toBeLessThanOrEqual(rhythm.length ? 1.2 : 1e-9);
      // A részek hézag nélkül követik egymást, és egyik sem üres.
      pieces.forEach((p, i) => {
        expect(p.to).toBeGreaterThan(p.from);
        if (i) expect(p.at).toBeCloseTo(pieces[i - 1].at + pieces[i - 1].to - pieces[i - 1].from, 6);
      });
      expect(cross).toBe(rhythm.length ? 0.06 : 1.5);
    }
  });
  it('ritmusos zenénél az ugrás egész ütemnyi, és ütemen van', () => {
    for (const length of [61.3, 95, 240, 333.3]) {
      const { pieces } = layoutEnding(SONG, beats, length);
      pieces.slice(1).forEach((p, i) => {
        const jump = (p.from - pieces[i].to) / 0.5;
        expect(Math.abs(jump - Math.round(jump))).toBeLessThan(1e-6);
        expect(Math.abs((pieces[i].to - 0.5) / 0.5 - Math.round((pieces[i].to - 0.5) / 0.5))).toBeLessThan(1e-6);
      });
    }
  });
  it('ha lehet, beszéd alatt ugrik', () => {
    const { pieces } = layoutEnding(SONG, beats, 100, (time) => time > 60 && time < 68);
    expect(pieces[1].at).toBeGreaterThan(60);
    expect(pieces[1].at).toBeLessThan(68);
  });
  it('egészen rövid videónál csak a szám vége szól', () => {
    expect(layoutEnding(SONG, beats, 5).pieces).toEqual([{ at: 0, from: 175, to: 180 }]);
  });
  it('a lejátszó a megfelelő helyre ugrik', () => {
    const layout = { cross: 0.06, pieces: [{ at: 1, from: 0, to: 10 }, { at: 11, from: 50, to: 60 }] };
    expect([0.5, 1, 5, 11, 15, 99].map((t) => layoutPosition(layout, t))).toEqual([null, 0, 4, 50, 54, 60]);
  });
  it('a végén nem halkul el külön, de csak ott igazodik, ahol a zene a videó végéig szól', () => {
    const sound = [{ sourceId: 'a', start: 0, end: 60, outStart: 0, muted: true }];
    const song = { duration: SONG, loudness: -14 };
    const plain = planMusic(sound, new Map(), song, 'medium', false);
    const fitted = planMusic(sound, new Map(), { ...song, ending: { beats } }, 'medium', false);
    expect(plain.layout).toBeUndefined();
    expect(plain.gainAt(59)).toBeLessThan(0.6 * plain.gainAt(30));
    expect(fitted.gainAt(59)).toBeCloseTo(fitted.gainAt(30));
    expect(planMusic(sound, new Map(), { ...song, ending: { beats } }, 'medium', false, [], { from: 0, to: 30 }).layout).toBeUndefined();
  });
});
