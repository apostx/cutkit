import { describe, expect, it } from 'vitest';
import { parseOpinions, toNotes } from '../src/model/review';
import { removeRanges } from '../src/model/timeline';
import type { Clip } from '../src/model/types';
import { riskyEnglish } from '../src/translate/sentences';

const read = (text: string) => parseOpinions(text).found.map(({ time, text: words }) => [time, words]);

describe('bemásolt vélemények', () => {
  it('sokféle írásmódot megért', () => {
    expect(read('1:23 ez hosszú\n01:02:03 - vége\n[0:45] halk\n• 2:05–2:10: túl gyors\nKati: 3:00 szuper\n0:07,5 itt\n10:00')).toEqual([
      [83, 'ez hosszú'], [3723, 'vége'], [45, 'halk'], [125, 'túl gyors'], [180, 'Kati: szuper'], [7.5, 'itt'], [600, 'Megjegyzés'],
    ]);
  });
  it('az idő nélküli sor az előzőhöz tartozik, az elején lévő kimarad', () => {
    expect(parseOpinions('Szia, megnéztem.\n0:10 itt elvesztettem a fonalat\nvalahogy rövidíteném')).toEqual({ found: [{ time: 10, text: 'itt elvesztettem a fonalat valahogy rövidíteném' }], loose: ['Szia, megnéztem.'] });
  });
  it('ami nem időkód, azt nem nézi annak', () => {
    expect(parseOpinions('Az arány 16:9 legyen\n1:75 nem idő\nár: 1200:-').found).toEqual([]);
  });
});

describe('vélemények helye', () => {
  const clip: Clip = { id: 'a', sourceId: 's', in: 0, out: 60, muted: false };
  const now = removeRanges([clip], [{ from: 10, to: 30 }]);
  it('a nézőpéldány óta kivágott részek ellenére a jó jelenethez kerül', () => {
    const { notes, gone } = toNotes([{ time: 5, text: 'a' }, { time: 20, text: 'b' }, { time: 40, text: 'c' }, { time: 99, text: 'd' }], [clip], now, 60);
    expect(notes.map(({ time, text }) => [time, text])).toEqual([[5, 'a'], [40, 'c']]);
    expect(gone).toBe(2);
  });
  it('a mostani vágás idejével is működik', () => {
    expect(toNotes([{ time: 20, text: 'b' }], now, now, 40).notes[0].time).toBe(40);
  });
});

it('a „like” gombról szóló angol mondatot megjelöli a némethez', () => {
  expect(['Hit the like button!', 'Please leave a like.', 'If you like it, click subscribe'].map(riskyEnglish)).toEqual([true, true, true]);
  expect(['I like bread.', 'It looks like rain.', 'Click the left button.'].map(riskyEnglish)).toEqual([false, false, false]);
});
