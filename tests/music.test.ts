import { describe, expect, it } from 'vitest';
import { planMusic, songPosition, speechFrom, type Song, type Speech } from '../src/audio/music';
import { mixMusic } from '../src/audio/song';
import { RATE } from '../src/audio/loudness';
import { silence, type Pcm, type PlacedSegment } from '../src/audio/pcm';
import { STEP } from '../src/audio/silence';

const song: Song = { duration: 60, loudness: -14 };
const part = (start: number, end: number, outStart: number, more: Partial<PlacedSegment> = {}): PlacedSegment => ({ sourceId: 'a', start, end, outStart, muted: false, ...more });
const speech = (...ranges: [number, number][]): Map<string, Speech> => new Map([['a', { ranges: ranges.map(([from, to]) => ({ from, to })), loudness: -24 }]]);
const db = (gain: number) => 20 * Math.log10(gain);

describe('a zene hangerőgörbéje', () => {
  it('beszéd alatt 20 dB-lel a beszéd alatt szól, szünetben hangosabb', () => {
    const plan = planMusic([part(0, 60, 0)], speech([10, 20], [40, 50]), song, 'medium', false);
    // A zene -14 LUFS, a beszéd -24: -30 dB erősítéssel lesz -44, vagyis 20-szal alatta.
    for (const t of [10, 15, 20]) expect(db(plan.gainAt(t))).toBeCloseTo(-30);
    for (const t of [5, 30]) expect(db(plan.gainAt(t))).toBeCloseTo(-21);
  });

  it('már az első szó előtt lehalkul, és csak utána hangosodik vissza', () => {
    const plan = planMusic([part(0, 60, 0)], speech([10, 20]), song, 'medium', false);
    expect(db(plan.gainAt(9.5))).toBeCloseTo(-21);
    expect(db(plan.gainAt(9.96))).toBeCloseTo(-30);
    expect(db(plan.gainAt(20.25))).toBeCloseTo(-30);
    expect(db(plan.gainAt(21.6))).toBeCloseTo(-21);
    // Ugrás sehol nincs: 10 ms alatt legfeljebb fél dB-t változik.
    for (let t = 1; t < 55; t += 0.01) expect(Math.abs(db(plan.gainAt(t + 0.01)) - db(plan.gainAt(t)))).toBeLessThan(0.5);
  });

  it('rövid szünetekben nem hullámzik', () => {
    const plan = planMusic([part(0, 60, 0)], speech([10, 12], [13.5, 16], [18, 20]), song, 'medium', false);
    for (let t = 10; t < 20; t += 0.1) expect(db(plan.gainAt(t))).toBeCloseTo(-30);
  });

  it('kivágott, gyorsított és néma részeknél is a beszédhez igazodik', () => {
    // 0–10 egyben, 20–40 kétszeres sebességgel, 40–60 némán.
    const sound = [part(0, 10, 0), part(20, 40, 10, { speed: 2 }), part(40, 60, 20, { muted: true })];
    const plan = planMusic(sound, speech([12, 18], [30, 34], [45, 55]), song, 'medium', false);
    expect(db(plan.gainAt(16))).toBeCloseTo(-30); // 30–34 → 15–17
    for (const t of [5, 13, 25, 30]) expect(db(plan.gainAt(t))).toBeCloseTo(-21);
  });

  it('az intró és az outró alatt nem szól, köztük a végén elhalkul', () => {
    const jingle = { sourceId: 'i', fixed: true };
    const plan = planMusic([part(0, 5, 0, jingle), part(0, 30, 5), part(0, 5, 35, jingle)], new Map(), song, 'medium', false);
    expect(plan.start).toBe(5);
    for (const t of [0, 4.9, 35, 39]) expect(plan.gainAt(t)).toBe(0);
    expect(db(plan.gainAt(20))).toBeCloseTo(-2); // beszéd nélkül -16 LUFS
    expect(plan.gainAt(34)).toBeLessThan(plan.gainAt(32.4) * 0.6);
  });

  it('hangerő-kiegyenlítéssel a felhangosított beszédhez mér; a fokozatok sorban követik egymást', () => {
    const at = (volume: 'soft' | 'medium' | 'loud', leveled: boolean) => db(planMusic([part(0, 60, 0)], speech([10, 50]), song, volume, leveled).gainAt(30));
    expect(at('medium', true)).toBeCloseTo(-20);
    expect(at('soft', false)).toBeLessThan(at('medium', false));
    expect(at('loud', false)).toBeGreaterThan(at('medium', false));
  });
});

describe('beszéd keresése', () => {
  const energies = (level: (t: number) => number) => Array.from({ length: 30 / STEP }, (_, i) => level(i * STEP) * (0.9 + 0.2 * ((i * 7919) % 13) / 13));
  it('szünetekkel tagolt hangban megtalálja a mondatokat', () => {
    const { ranges, loudness } = speechFrom(energies((t) => (t % 10 < 6 ? 1e-2 : 1e-6)));
    expect(ranges.map((r) => [Math.round(r.from), Math.round(r.to)])).toEqual([[0, 6], [10, 16], [20, 26]]);
    expect(loudness).toBeCloseTo(-20.7, 0);
  });
  it('az egyenletes szél vagy zúgás nem beszéd, ott a zene nem halkul le', () => {
    expect(speechFrom(energies(() => 1e-3)).ranges).toEqual([]);
    expect(speechFrom(energies(() => 0)).ranges).toEqual([]);
  });
});

describe('keverés', () => {
  async function* blocks(x: Pcm, size: number): AsyncGenerator<Pcm, void, void> {
    for (let i = 0; i < x[0].length; i += size) yield [x[0].slice(i, i + size), x[1].slice(i, i + size)];
  }
  const collect = async (stream: AsyncIterable<Pcm>, total: number) => {
    const out = silence(total);
    let at = 0;
    for await (const [left, right] of stream) {
      out[0].set(left, at);
      out[1].set(right, at);
      at += left.length;
    }
    expect(at).toBe(total);
    return out;
  };
  const wave = (length: number, level: number, hz: number): Pcm => {
    const x = Float32Array.from({ length }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / RATE));
    return [x, x.slice()];
  };

  it('a beszéd változatlan, a zene a helyén és a kért erősítéssel kerül alá', async () => {
    const total = 4 * RATE;
    const voice = wave(total, 0.3, 200);
    const music = wave(total, 0.5, 330);
    const plan = { start: 1, end: Infinity, gainAt: (t: number) => (t < 1 ? 0 : 0.1) };
    const out = await collect(mixMusic(blocks(voice, 1024), blocks(music, 700), plan, RATE), total);
    let worst = 0;
    for (let i = 0; i < total; i++) worst = Math.max(worst, Math.abs(out[0][i] - voice[0][i] - (i < RATE ? 0 : 0.1 * music[0][i - RATE])));
    expect(worst).toBeLessThan(1e-3);
  });

  it('hangos beszéd és zene együtt sem torzul', async () => {
    const total = 2 * RATE;
    const out = await collect(mixMusic(blocks(wave(total, 0.9, 200), 1024), blocks(wave(total, 0.9, 330), 1024), { start: 0, end: Infinity, gainAt: () => 1 }, RATE), total);
    expect(out[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThanOrEqual(10 ** (-1.5 / 20) + 1e-6);
  });

  it('az ismétlés átfedéssel, két másodperccel a vége előtt indul', () => {
    expect(songPosition(song, 57)).toBe(57);
    expect(songPosition(song, 59)).toBeCloseTo(1);
    expect(songPosition({ ...song, duration: 4 }, 3.5)).toBeCloseTo(0.5);
  });
});
