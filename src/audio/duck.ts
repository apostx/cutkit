/** Ennyire halkul a videó hangja narráció alatt, és ennyi idő alatt. */
export const DUCKED = 0.22;
const RAMP = 0.35;

/** Kisípolt szó alatt teljesen elhallgat, és alig van átmenet, hogy a szó széle se hallatsszon. */
const SHORT = 0.015;

/** A videó hangjának erősítése a narrációk és a kisípolt részek körül. */
export function duckAt(items: readonly { from: number; to: number; duck?: boolean | 'mute' }[], time: number): number {
  let gain = 1;
  for (const { from, to, duck } of items) {
    if (duck === 'mute') {
      if (time > from - SHORT && time < to + SHORT) gain = Math.min(gain, Math.max(0, (from - time) / SHORT, (time - to) / SHORT));
      continue;
    }
    if (!duck || time < from - RAMP || time > to + RAMP) continue;
    const near = Math.min(1, (time - from + RAMP) / RAMP, (to + RAMP - time) / RAMP);
    gain = Math.min(gain, 1 - (1 - DUCKED) * near);
  }
  return gain;
}
