/** Oszlopok, vízszintes sávok vagy vonal. */
export type ChartKind = 'column' | 'bar' | 'line';
export const CHART_KINDS: [ChartKind, string][] = [['column', 'Oszlopok'], ['bar', 'Sávok'], ['line', 'Vonal']];

export interface ChartRow {
  label: string;
  value: number;
  /** A szám úgy, ahogy beírták, mértékegységgel. */
  shown: string;
}

export const MOST_BARS = 8;
export const MOST_POINTS = 16;

/** Soronként egy adat: a végén lévő szám az érték, előtte a neve. A magyar tizedesvesszőt és az ezres szóközt is érti. */
export function parseChart(text: string): { rows: ChartRow[]; bad: string[] } {
  const rows: ChartRow[] = [];
  const bad: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const found = /^(.*?)[\s:;=–-]*?((?:^|[\s:;=(])[-−]?\d{1,3}(?:[ .\u00a0]\d{3})+(?:,\d+)?|(?:^|[\s:;=(])?[-−]?\d+(?:[.,]\d+)?)\s*([^\d\s][^\d]{0,11})?$/.exec(line);
    const number = found?.[2].trim().replace(/^[:;=(]/, '').trim();
    if (!found || !number) {
      bad.push(line);
      continue;
    }
    const thousands = /\d{1,3}(?:[ .\u00a0]\d{3})+/.test(number);
    const value = Number((thousands ? number.replace(/[ .\u00a0]/g, '') : number).replace(',', '.').replace('−', '-'));
    const unit = found[3]?.trim() ?? '';
    rows.push({ label: found[1].replace(/[\s:;=]+$/, '').trim(), value, shown: `${number}${unit ? (/^[%°]/.test(unit) ? unit : `\u00a0${unit}`) : ''}` });
  }
  return { rows, bad };
}

export const mostRows = (kind: ChartKind) => (kind === 'line' ? MOST_POINTS : MOST_BARS);
