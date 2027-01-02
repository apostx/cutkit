import { describe, expect, it } from 'vitest';
import { MemoryFile } from '../src/export/memory';
import { isSteady } from '../src/export/sound';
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
