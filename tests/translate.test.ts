import { describe, expect, it } from 'vitest';
import { steadyAlpha } from '../src/matte/steady';
import { packMatte, unpackMatte } from '../src/matte/pack';
import { risky, timed, toSentences } from '../src/translate/sentences';
import { Tokens, readPieces } from '../src/translate/tokens';

/** Apró SentencePiece-fájl, a valódival azonos felépítéssel. */
function spm(pieces: [string, number, number?][]): Uint8Array {
  const bytes: number[] = [];
  for (const [piece, score, kind] of pieces) {
    const text = [...new TextEncoder().encode(piece)];
    const body = [0x0a, text.length, ...text, 0x15, ...new Uint8Array(new Float32Array([score]).buffer), ...(kind ? [0x18, kind] : [])];
    bytes.push(0x0a, body.length, ...body);
  }
  return Uint8Array.from([...bytes, 0x12, 3, 1, 2, 3, 0x20, 0xac, 0x02]); // a végén más mezők, azokat át kell lépni
}

describe('fordító', () => {
  const list: [string, number, number?][] = [['<unk>', 0, 2], ['</s>', 0, 3], ['▁jó', -2], ['▁', -3], ['j', -5], ['ó', -5], ['▁nap', -3], ['ot', -2.5], ['o', -4], ['t', -4], ['▁na', -3.5], ['pot', -1], ['!', -2]];
  const tokens = new Tokens(JSON.stringify({ model: { vocab: [...list.map(([p, s]) => [p, s]), ['▁good', -1], ['▁day', -1]] } }), spm(list));
  const pieces = (ids: number[]) => ids.map((id) => [...list.map(([p]) => p), '▁good', '▁day'][id]);

  it('beolvassa a szótárat, és átlépi, amit nem ismer', () => {
    const read = readPieces(spm(list));
    expect(read.map(({ piece }) => piece)).toEqual(list.map(([p]) => p));
    expect(read[7]).toEqual({ piece: 'ot', score: -2.5, kind: 1 });
    expect(read[1].kind).toBe(3);
  });

  it('a legvalószínűbb felosztást választja, nem a leghosszabb darabot', () => {
    expect(pieces(tokens.encode('jó napot!'))).toEqual(['▁jó', '▁na', 'pot', '!', '</s>']); // −4,5 jobb, mint ▁nap+ot −5,5
  });

  it('az ismeretlen betűk sora egy darab, és visszafelé szöveg lesz belőle', () => {
    expect(pieces(tokens.encode('jóxyz'))).toEqual(['▁jó', '<unk>', '</s>']);
    expect(tokens.decode([13, 14, 12, 1])).toBe('good day!');
  });

  it('a sorokat mondatokká fűzi, hosszú szünetnél új mondatot kezd', () => {
    const line = (from: number, to: number, text: string) => ({ from, to, text });
    expect(toSentences([line(0, 2, 'Ma megmutatom,'), line(2, 4, 'hogyan kell.'), line(4.1, 5, 'Gyertek'), line(8, 9, 'velem!'), line(9, 9.5, ' ')])).toEqual([
      line(0, 4, 'Ma megmutatom, hogyan kell.'), line(4.1, 5, 'Gyertek'), line(8, 9, 'velem!'),
    ]);
  });

  it('a számot, mértéket és nevet átnézésre jelöli, mást nem', () => {
    for (const text of ['Ez 1299 forint volt.', 'Kell bele három deci víz.', 'Felmentünk a Kékestetőre.', 'Fél kiló liszt.']) expect(risky(text), text).toBe(true);
    for (const text of ['Ma megmutatom, hogyan kell kenyeret sütni.', 'Jó. Kezdjük el!', 'Ez nem is volt nehéz.']) expect(risky(text), text).toBe(false);
  });

  it('a fordítás a mondat idejében, sorokra törve jelenik meg', () => {
    const sentence = { from: 10, to: 20, text: 'Hosszú mondat egy hegyről, a Kékestetőről.' };
    const lines = timed(sentence, 'This is a rather long sentence about a mountain, which certainly does not fit into one single line of subtitles.', 60);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0].from).toBe(10);
    expect(lines[lines.length - 1].to).toBeLessThanOrEqual(20);
    lines.slice(1).forEach((line, i) => expect(line.from).toBeGreaterThanOrEqual(lines[i].to));
    expect(lines.every(({ unsure, text }) => unsure && text.length <= 76)).toBe(true);
    expect(timed(sentence, '', 60)).toEqual([]);
  });
});

describe('háttér maszkja', () => {
  const grey = (...v: number[]) => Uint8ClampedArray.from(v.flatMap((x) => [x, x, x, 255]));

  it('ahol a kép áll, ott a maszk nyugodt; ahol mozdul, ott azonnal követi', () => {
    const out = steadyAlpha(Uint8Array.of(200, 200), Uint8Array.of(100, 100), grey(50, 200), grey(50, 50));
    expect(out[0]).toBe(130);
    expect(out[1]).toBe(200);
  });

  it('tömörítve is pontosan megmarad', async () => {
    const alpha = Uint8Array.from({ length: 5000 }, (_, i) => (i < 2000 ? 0 : i > 3000 ? 255 : i % 256));
    const data = await packMatte(alpha);
    expect(data.length).toBeLessThan(600);
    expect(await unpackMatte({ time: 0, data })).toEqual(alpha);
  });
});
