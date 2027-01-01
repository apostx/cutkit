import { describe, expect, it } from 'vitest';
import { say, spellOut } from '../src/speak/numbers';
import { Pronouncer, magyar } from '../src/speak/phonemes';
import { FASTEST, layOut, levelGain, speedFor, toTrack, trimQuiet, withRoom } from '../src/speak/plan';

describe('számok kiírva', () => {
  it('egész számok', () => {
    expect([0, 13, 42, 100, 999, 1500, 20_018, 3_000_000].map(say)).toEqual(['zero', 'thirteen', 'forty two', 'one hundred', 'nine hundred ninety nine', 'one thousand five hundred', 'twenty thousand eighteen', 'three million']);
  });
  it('pénz, százalék, mérték, sorszám, idő, évszám', () => {
    const cases = {
      'It costs $12.50.': 'It costs twelve point five zero dollars.',
      '25% off': 'twenty five percent off',
      'We drove 120 km': 'We drove one hundred twenty kilometers',
      'the 3rd and 21st': 'the third and twenty first',
      'at 7:30 and 9:05': 'at seven thirty and nine oh five',
      'in 1999, 2005 and 2026': 'in nineteen ninety nine, two thousand five and twenty twenty six',
      '1,500 views': 'one thousand five hundred views',
      'salt & pepper': 'salt  and  pepper',
    };
    for (const [text, wanted] of Object.entries(cases)) expect(spellOut(text)).toBe(wanted);
  });
});

describe('kiejtés', () => {
  const p = new Pronouncer(['bread\tbɹˈɛd', 'bake\tbˈAk', 'walk\twˈɔk', 'box\tbˈɑks', 'sun\tsˈʌn', 'flower\tflˈWəɹ', 'need\tnˈid', 'P\tpˈi', 'D\tdˈi', 'F\tˈɛf', 'apple\tˈæpᵊl', 'try\ttɹˈI'].join('\n'));
  it('szótárból, ragozva és összetételként', () => {
    expect(p.read('Bread, bread!')).toBe('bɹˈɛd, bɹˈɛd!');
    expect(p.read('bakes boxes walked baked baking needed tries')).toBe('bˈAks bˈɑksᵻz wˈɔkt bˈAkt bˈAkɪŋ nˈidᵻd tɹˈIz');
    expect(p.read('sunflower')).toBe('sˈʌnflˌWəɹ');
    expect(p.read('PDF')).toBe('pˌidˌiˈɛf');
  });
  it('a névelő a következő szóhoz igazodik', () => {
    expect(p.read('the bread, the apple, a bread')).toBe('ðə bɹˈɛd, ði ˈæpᵊl, ɐ bɹˈɛd');
  });
  it('a magyar név magyarosan, az első szótagon hangsúlyozva hangzik', () => {
    expect(magyar('szeged')).toBe('sˈɛɡɛd');
    expect(magyar('zsuzsa')).toBe('ʒˈuʒɔ');
    expect(magyar('nagy')).toBe('nˈɔdj');
    expect(p.read('Szeged')).toBe('sˈɛɡɛd');
  });
});

describe('felolvasás időzítése', () => {
  it('a mondat a következő kezdetéig ráér, és csak annyira gyorsul, amennyire kell', () => {
    const [a, b] = withRoom([{ from: 1, to: 2, text: 'x' }, { from: 4, to: 5, text: 'y' }], 10);
    expect(a.room).toBeCloseTo(2.88);
    expect(b.room).toBeCloseTo(5.88);
    expect(speedFor('a'.repeat(20), 3)).toBe(1);
    expect(speedFor('a'.repeat(156), 8)).toBeCloseTo(1.25);
    expect(speedFor('a'.repeat(500), 2)).toBe(FASTEST);
  });
  it('ami nem fér el, az kitolja a következőt, de a szünetnél visszaáll', () => {
    expect(layOut([{ from: 1, length: 3 }, { from: 3, length: 1 }, { from: 9, length: 1 }]).map((v) => Number(v.toFixed(2)))).toEqual([1, 4.12, 9]);
  });
  it('a csendet levágja, a hangerőt beállítja, és a fájl a videó hosszáig tart', async () => {
    const sound = new Float32Array(2400);
    sound.fill(0.1, 1000, 1400);
    expect(trimQuiet(sound, 1000).length).toBe(400 + 30 + 60);
    expect(levelGain([new Float32Array(4800).fill(0.05)]) * 0.05).toBeCloseTo(10 ** (-19 / 20));
    const file = toTrack([{ at: 0.5, sound: new Float32Array(500).fill(0.5) }], 2, 1000);
    const data = new DataView(await file.arrayBuffer());
    expect(data.byteLength).toBe(44 + 4000);
    expect([data.getInt16(44 + 2 * 499, true), data.getInt16(44 + 2 * 500, true), data.getInt16(44 + 2 * 1000, true)]).toEqual([0, 16384, 0]);
  });
});
