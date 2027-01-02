import { describe, expect, it } from 'vitest';
import { MemoryFile } from '../src/export/memory';
import { isSteady } from '../src/export/sound';
import { retimer } from '../src/model/retimer';
import { completeColors, knownColors } from '../src/picture/yuv';

describe('fájl a memóriában, ahol nincs tárhely', () => {
  const bytes = async (file: MemoryFile) => [...new Uint8Array(await file.blob('video/mp4').arrayBuffer())];

  it('bármilyen sorrendben és több lapon át is írható', async () => {
    const file = new MemoryFile(4);
    file.write({ data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), position: 1 });
    file.write({ data: new Uint8Array([99]), position: 0 }); // az MP4 a végén visszanyúl az elejére
    file.write({ data: new Uint8Array([70, 71]), position: 3 });
    expect(await bytes(file)).toEqual([99, 1, 2, 70, 71, 5, 6, 7, 8, 9]);
  });

  it('a kihagyott rész nulla, és az üres fájl üres', async () => {
    const file = new MemoryFile(4);
    expect(await bytes(file)).toEqual([]);
    file.write({ data: new Uint8Array([5]), position: 9 });
    expect(await bytes(file)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 5]);
  });
});

describe('a hangkódoló ideje', () => {
  const packet = (1024 / 48_000) * 1e6;
  it('egyenletes csomagoknál jó, kerekítve is', () => {
    expect(isSteady(Array.from({ length: 12 }, (_, i) => Math.round(i * packet)), 48_000)).toBe(true);
  });
  it('a darab kezdetét ismétlő kódolónál nem jó', () => {
    expect(isSteady(Array.from({ length: 12 }, (_, i) => Math.floor(i / 8) * 8 * packet), 48_000)).toBe(false);
    expect(isSteady([0], 48_000)).toBe(false);
  });
});

describe('a WebKit színleírása', () => {
  it('az „unspecified” ugyanaz, mintha nem lenne ott', () => {
    const given = { matrix: 'smpte170m', primaries: 'unspecified', transfer: 'unspecified', fullRange: false } as unknown as VideoColorSpaceInit;
    expect(knownColors(given)).toEqual({ matrix: 'smpte170m', fullRange: false });
    expect(completeColors(given, 1280, 720)).toEqual({ matrix: 'smpte170m', primaries: 'smpte170m', transfer: 'smpte170m', fullRange: false });
  });
});

describe('az idővonal a képkockákhoz igazított vágások szerint', () => {
  const clip = (from: number, out: number) => ({ sourceId: 'a', in: from, out, muted: false });
  const frame = (t: number) => Math.floor(t * 30 + 1e-6) / 30;
  /** 60 darab, képkockák közé eső vágásokkal, ahogy a csendek kivágása adja. */
  const before = Array.from({ length: 60 }, (_, i) => clip(i * 3.217 + 0.011, i * 3.217 + 2 + (i % 7) * 0.0213));
  const after = before.map((s) => clip(frame(s.in), frame(s.out)));
  const edges = (list: typeof before) => list.reduce((out, s) => [...out, out[out.length - 1] + (s.out - s.in)], [0]);

  it('a vágásra eső idő pontosan a vágáson marad, sok darab után is', () => {
    const at = retimer(before, after);
    const [from, to] = [edges(before), edges(after)];
    expect(Math.abs(from[60] - to[60])).toBeGreaterThan(0.05); // enélkül ennyit csúszna a vége
    from.forEach((t, i) => expect(at(t)).toBe(to[i]));
    from.slice(1).forEach((t, i) => expect(at(t - 1e-9)).toBe(to[i + 1]));
  });

  it('a darabon belül egy kockánál kevesebbet téved, sorrendet nem cserél, a végén túl is megy', () => {
    const at = retimer(before, after);
    const [from, to] = [edges(before), edges(after)];
    before.forEach((s, i) => {
      const middle = (s.out - s.in) / 2;
      // Ugyanannak a forrásidőnek a helye a kész videóban.
      expect(Math.abs(at(from[i] + middle) - (to[i] + s.in + middle - after[i].in))).toBeLessThan(1 / 30);
    });
    const times = Array.from({ length: 2000 }, (_, i) => at(i * 0.065));
    expect(times.every((t, i) => i === 0 || t >= times[i - 1])).toBe(true);
    expect(at(from[60] + 1)).toBeCloseTo(to[60] + 1, 9);
    expect(at(Infinity)).toBe(Infinity);
  });

  it('ahol nincs mit igazítani, semmi sem változik', () => {
    const at = retimer(after, after);
    expect(at(12.345)).toBe(12.345);
  });
});
