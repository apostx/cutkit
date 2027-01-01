import { describe, expect, it } from 'vitest';
import type { Pcm } from '../src/audio/pcm';
import { captionsFrom, placeDrafts, placeTitles } from '../src/model/titles';
import type { Clip } from '../src/model/types';
import { snapWords, toLines } from '../src/speech/lines';
import { Recognizer, readVocabulary, toWords, type Token, type Word } from '../src/speech/recognizer';
import { Thirds, chunks } from '../src/speech/sound';

const word = (text: string, from: number, to: number, sure = 1): Word => ({ text, from, to, sure });

describe('dekódolás', () => {
  const vocabulary = ['<unk>', '▁jó', '▁na', 'p', '.', '▁да', '<blk>'].map((p, i) => `${p} ${i}`).join('\n') + '\n';

  it('a szótárból csak a magyar és angol betűket engedi', () => {
    const { pieces, allowed } = readVocabulary(vocabulary);
    expect(pieces).toHaveLength(7);
    expect([...allowed]).toEqual([1, 1, 1, 1, 1, 0, 1]);
    expect(readVocabulary('ő 0\nß 1\nč 2\n%, 3').allowed).toEqual(Uint8Array.from([1, 0, 0, 1]));
  });

  /** Lépésenként megadott jóslatok: melyik betűcsoport, és mennyit ugorjon előre (0–4). */
  const recognizer = async (steps: Record<number, [piece: number, skip: number][]>, frames: number) => {
    const asked: { frame: number; previous: number }[] = [];
    const used = new Map<number, number>();
    class FakeTensor {
      constructor(public type: string, public data: ArrayLike<number | bigint>, public dims: number[]) {}
    }
    const session = (run: (feeds: Record<string, FakeTensor>) => Record<string, FakeTensor>) => ({ run: async (f: Record<string, FakeTensor>) => run(f), release: async () => {} });
    const sessions = [
      session(({ waveforms_lens }) => ({ features: waveforms_lens, features_lens: waveforms_lens })),
      session(({ encoder_outputs, targets }) => {
        const frame = Number(encoder_outputs.data[0]);
        const turn = used.get(frame) ?? 0;
        used.set(frame, turn + 1);
        asked.push({ frame, previous: Number(targets.data[0]) });
        const [piece, skip] = steps[frame]?.[turn] ?? [6, 1];
        const scores = new Float32Array(7 + 5).fill(0);
        scores[piece] = 10;
        scores[7 + skip] = 10;
        const state = new FakeTensor('float32', [], []);
        return { outputs: new FakeTensor('float32', scores, []), output_states_1: state, output_states_2: state };
      }),
      session(() => ({
        outputs: new FakeTensor('float32', Float32Array.from({ length: 2 * frames }, (_, i) => i % frames), [1, 2, frames]),
        encoded_lengths: new FakeTensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
      })),
    ];
    const empty = new Uint8Array();
    const runtime = { InferenceSession: { create: async () => sessions.shift()! }, Tensor: FakeTensor } as unknown as Parameters<typeof Recognizer.load>[0];
    return { asked, model: await Recognizer.load(runtime, { features: empty, encoder: empty, decoder: empty, vocabulary }) };
  };

  it('a jóslat szerint lépked előre, és az előző betűcsoportot visszaadja a modellnek', async () => {
    const { asked, model } = await recognizer({ 1: [[1, 2]], 3: [[2, 0], [3, 0], [4, 1]] }, 6);
    const tokens = await model.transcribe(new Float32Array(16));
    expect(tokens.map((t) => [t.text, Math.round(t.from / 0.08), Math.round(t.to / 0.08)])).toEqual([['▁jó', 1, 3], ['▁na', 3, 4], ['p', 3, 4], ['.', 3, 4]]);
    expect(asked).toEqual([
      { frame: 0, previous: 6 }, { frame: 1, previous: 6 }, { frame: 3, previous: 1 }, { frame: 3, previous: 2 }, { frame: 3, previous: 3 },
      { frame: 4, previous: 4 }, { frame: 5, previous: 4 },
    ]);
    expect(tokens[0].sure).toBeGreaterThan(0.99);
  });

  it('nem akad el, ha a modell sosem akarna továbblépni', async () => {
    const stuck = Array.from({ length: 50 }, (): [number, number] => [3, 0]);
    const { model } = await recognizer({ 0: stuck, 1: [[6, 0]] }, 3);
    expect(await model.transcribe(new Float32Array(16))).toHaveLength(10);
  });

  it('a tiltott betűk helyett a következő legjobbat választja', async () => {
    const { model } = await recognizer({ 0: [[5, 1]] }, 2);
    expect((await model.transcribe(new Float32Array(16))).map((t) => t.text)).not.toContain('▁да');
  });
});

it('betűcsoportokból szavak: az írásjel nem számít bizonytalanságnak', () => {
  const token = (text: string, from: number, sure: number): Token => ({ text, from, to: from + 0.1, sure });
  const words = toWords([token('▁Jó', 0, 0.9), token('▁na', 1, 0.8), token('pot', 1.2, 0.95), token('!', 1.4, 0.2), token('▁', 2, 1), token('az', 2.1, 0.7)], 10);
  expect(words.map((w) => w.text)).toEqual(['Jó', 'napot!', 'az']);
  expect(words[1]).toMatchObject({ from: 11, sure: 0.8 });
  expect(words[1].to).toBeCloseTo(11.3);
});

describe('időzítés és tördelés', () => {
  it('szünet után a beszéd valódi kezdetére ugrik, akár korán, akár későn jelezte a felismerő', () => {
    const silences = [{ from: 2, to: 3 }, { from: 6, to: 7 }, { from: 8.1, to: 8.2 }];
    const words = [word('első.', 0.2, 1.6), word('Második', 2.7, 3.5), word('vége.', 5, 5.5), word('Harmadik', 7.8, 8.4)];
    expect(snapWords(words, silences).map((w) => [w.from, w.to])).toEqual([[0.2, 2], [3, 3.5], [5, 6], [7, 8.4]]);
    expect(words[1].from).toBe(2.7); // az eredetihez nem nyúl
  });
  it('messzire nem ránt el szót', () => {
    expect(snapWords([word('késő', 9, 9.5)], [{ from: 2, to: 3 }])[0].from).toBe(9);
  });

  const talk = (text: string, start = 0, each = 0.35) => text.split(' ').map((t, i) => word(t, start + i * each, start + (i + 1) * each - 0.02));

  it('pár szavas sorok, mondathatáron törve, és folyamatosan követik egymást', () => {
    const lines = toLines(talk('Sziasztok, ma egy nagyon jó helyre viszlek el titeket. Kezdjük is el a túrát most!'), 20);
    expect(lines).toHaveLength(3);
    lines.forEach((l) => expect(l.text.length).toBeLessThanOrEqual(28));
    expect(lines.some((l) => l.text.endsWith('titeket.'))).toBe(true);
    expect(lines.map((l) => l.text).join(' ')).toBe('Sziasztok, ma egy nagyon jó helyre viszlek el titeket. Kezdjük is el a túrát most!');
    lines.slice(1).forEach((l, i) => expect(l.from).toBe(lines[i].to));
  });
  it('hosszú szünetben eltűnik, és a részlet végén nem lóg túl', () => {
    const lines = toLines([...talk('Ez volt az.'), ...talk('Most jön más.', 5)], 6);
    expect(lines[0].to).toBeLessThan(1.5);
    expect(lines[1]).toMatchObject({ from: 5, to: 6 });
  });
  it('a bizonytalan szót tartalmazó sort megjelöli', () => {
    expect(toLines([word('biztos.', 0, 1), word('talán', 1.2, 2, 0.5)], 3).map((l) => l.unsure)).toEqual([false, true]);
  });
  it('a hosszú hangot szünetnél vágja részekre, szünet nélkül is legfeljebb 25 másodpercre', () => {
    expect(chunks(20, [])).toEqual([{ from: 0, to: 20 }]);
    expect(chunks(60, [{ from: 5, to: 7 }, { from: 14, to: 14.4 }, { from: 21, to: 22 }, { from: 40, to: 41 }]).map((c) => c.to)).toEqual([21.5, 40.5, 60]);
    expect(chunks(60, []).map((c) => c.to)).toEqual([25, 50, 60]);
  });
});

describe('16 kHz-re alakítás', () => {
  const run = (hz: number, block: number) => {
    const n = 48000;
    const x = Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * hz * i) / 48000));
    const thirds = new Thirds();
    const out: number[] = [];
    for (let i = 0; i < n; i += block) out.push(...thirds.push([x.slice(i, i + block), x.slice(i, i + block)] as Pcm));
    out.push(...thirds.flush());
    return out;
  };
  const level = (x: number[]) => Math.sqrt(x.slice(1000, 15000).reduce((s, v) => s + v * v, 0) / 14000) * Math.SQRT2;
  it('a beszéd átmegy, a fölötte lévő hang nem hajlik vissza, és semmi sem csúszik el', () => {
    const out = run(1000, 1024);
    expect(Math.abs(out.length - 16000)).toBeLessThanOrEqual(1);
    let worst = 0;
    for (let i = 1000; i < 15000; i++) worst = Math.max(worst, Math.abs(out[i] - Math.sin((2 * Math.PI * 1000 * i) / 16000)));
    expect(worst).toBeLessThan(0.01);
    expect(level(run(6000, 777))).toBeGreaterThan(0.95);
    expect(level(run(10000, 1024))).toBeLessThan(0.01);
  });
});

it('a felirat a felvételhez kötődik, és a kiürített sor szerkeszthető marad', () => {
  const clip = (from: number, to: number): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false });
  const captions = captionsFrom([{ from: 1, to: 2, text: 'egy', unsure: true, spoken: [] }, { from: 2, to: 4, text: 'kettő', unsure: false, spoken: [] }], [clip(0, 60)], 30);
  expect(captions.map((c) => [c.time, c.length, c.style, c.unsure])).toEqual([[31, 1, 'caption', true], [32, 2, 'caption', undefined]]);
  expect(placeTitles(captions, [clip(20, 60)]).map((p) => p.from)).toEqual([11, 12]);
  captions[1].text = '';
  expect(placeTitles(captions, [clip(0, 60)])).toHaveLength(1);
  expect(placeDrafts(captions, [clip(0, 60)]).map((p) => p.title.text)).toEqual(['egy', '']);
});
