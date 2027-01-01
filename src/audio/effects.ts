const RATE = 48000;

/** Megismételhető zaj −1 és 1 között. */
function noise(seed: number) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

const make = (seconds: number, f: (t: number) => number) => {
  const out = Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => f(i / RATE));
  const end = Math.min(out.length, 480);
  for (let i = 0; i < end; i++) out[out.length - 1 - i] *= i / end; // ne kattanjon a vége
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6);
  return out.map((v) => (v / peak) * 0.7);
};
const tone = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);
/** `from`-tól `to`-ig csúszó hang fázisa. */
const sweep = (from: number, to: number, seconds: number, t: number) => {
  const k = Math.log(to / from) / seconds;
  return Math.sin((2 * Math.PI * from * (Math.exp(k * t) - 1)) / k);
};
const bell = (hz: number, t: number, decay: number) =>
  t < 0 ? 0 : Math.min(1, t * 400) * (tone(hz, t) * Math.exp(-t / decay) + 0.45 * tone(hz * 2.01, t) * Math.exp(-t / (decay * 0.6)) + 0.2 * tone(hz * 3.02, t) * Math.exp(-t / (decay * 0.35)));

function whoosh() {
  const random = noise(7);
  let [low, band] = [0, 0];
  return make(0.55, (t) => {
    // Hangolható sáváteresztő: a közepe felfut, majd visszaesik, mint egy elsuhanó tárgyé.
    const p = t / 0.55;
    const f = 2 * Math.sin((Math.PI * (350 + 2600 * Math.sin(Math.PI * p) ** 2)) / RATE);
    const high = random() - low - 0.55 * band;
    band += f * high;
    low += f * band;
    return band * Math.sin(Math.PI * p) ** 2;
  });
}

/** Kóddal előállított hangok: nincs szerzői jogi kérdés, és nem kell hozzá letöltés. */
export const EFFECTS: { id: string; name: string; render: () => Float32Array<ArrayBuffer> }[] = [
  { id: 'pop', name: 'Pukk', render: () => make(0.14, (t) => sweep(950, 260, 0.14, t) * Math.min(1, t * 900) * Math.exp(-t / 0.035)) },
  { id: 'whoosh', name: 'Suhanás', render: whoosh },
  { id: 'ding', name: 'Csengő', render: () => make(1.4, (t) => bell(1318.5, t, 0.4)) },
  { id: 'success', name: 'Siker', render: () => make(1.3, (t) => bell(659.3, t, 0.25) + bell(987.8, t - 0.12, 0.38)) },
  { id: 'fail', name: 'Hoppá', render: () => make(0.75, (t) => bell(311.1, t, 0.14) + bell(233.1, t - 0.2, 0.22)) },
  {
    id: 'boom', name: 'Dobbanás',
    render: () => {
      const random = noise(3);
      return make(1, (t) => sweep(150, 42, 1, t) * Math.min(1, t * 500) * Math.exp(-t / 0.24) + 0.25 * random() * Math.exp(-t / 0.012));
    },
  },
];

/** A kisípolt szó hangja: 1 kHz, elég hosszan egy mondathoz is. */
export const beepSound = () => Float32Array.from({ length: 12 * RATE }, (_, i) => 0.7 * tone(1000, i / RATE));

/** Hangfájl, hogy a projekttel együtt ugyanúgy menthető legyen, mint egy behozott hang. */
export function toWav(samples: Float32Array, name: string): File {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new File([view.buffer as ArrayBuffer], `${name}.wav`, { type: 'audio/wav' });
}
