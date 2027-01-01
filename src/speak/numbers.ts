const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINALS: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

/** Egész szám angolul, szavakkal. */
export function say(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${say(n % 100)}` : ''}`;
  for (const [size, name] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']] as const) {
    if (n >= size) return `${say(Math.floor(n / size))} ${name}${n % size ? ` ${say(n % size)}` : ''}`;
  }
  return ONES[0];
}

const ordinal = (n: number) => say(n).replace(/\w+$/, (last) => ORDINALS[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : last.endsWith('t') ? `${last}h` : `${last}th`));
/** Évszámként: nineteen ninety-nine, twenty twenty-six. */
const year = (n: number) => (n % 100 === 0 || (n >= 2000 && n < 2010) ? say(n).replace(/^(\w+) thousand (\w+) hundred$/, (_, a: string, b: string) => `${say(ONES.indexOf(a) * 10 + ONES.indexOf(b))} hundred`)
  : `${say(Math.floor(n / 100))} ${n % 100 < 10 ? `oh ${ONES[n % 100]}` : say(n % 100)}`);

const UNITS: Record<string, string> = { km: 'kilometers', kg: 'kilograms', cm: 'centimeters', mm: 'millimeters', ml: 'milliliters', dl: 'deciliters', mb: 'megabytes', gb: 'gigabytes', fps: 'frames per second', h: 'hours', min: 'minutes' };
const MONEY: Record<string, string> = { $: 'dollars', '€': 'euros', '£': 'pounds' };

/** A számok, mértékek és jelek kiírva, ahogy felolvasva hangzanak. */
export function spellOut(text: string): string {
  const whole = (digits: string) => Number(digits.replace(/,/g, ''));
  const number = (digits: string) => {
    const [a, b] = digits.replace(/,/g, '').split('.');
    const n = Number(a);
    if (n >= 1e12) return [...a].map((d) => ONES[Number(d)]).join(' ');
    return say(n) + (b ? ` point ${[...b].map((d) => ONES[Number(d)]).join(' ')}` : '');
  };
  const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
  return text
    .replace(new RegExp(`([$€£])\\s?(${NUMBER})`, 'g'), (_, sign: string, digits: string) => `${number(digits)} ${MONEY[sign]}`)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, digits: string) => ordinal(whole(digits)))
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_, h: string, m: string) => `${say(Number(h))} ${Number(m) === 0 ? "o'clock" : Number(m) < 10 ? `oh ${ONES[Number(m)]}` : say(Number(m))}`)
    .replace(new RegExp(`(${NUMBER})\\s?%`, 'g'), (_, digits: string) => `${number(digits)} percent`)
    .replace(new RegExp(`(${NUMBER})\\s?(${Object.keys(UNITS).join('|')})\\b`, 'gi'), (_, digits: string, unit: string) => `${number(digits)} ${UNITS[unit.toLowerCase()]}`)
    .replace(/\b(1[1-9]\d{2}|20\d{2})\b(?![.,]\d)/g, (digits) => year(Number(digits)))
    .replace(new RegExp(NUMBER, 'g'), number)
    .replace(/&/g, ' and ').replace(/\+/g, ' plus ').replace(/@/g, ' at ').replace(/=/g, ' equals ').replace(/[#*_~^|<>{}[\]\\/]/g, ' ');
}
