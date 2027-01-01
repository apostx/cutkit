/** Ennyire halkul a videó hangja narráció alatt, és ennyi idő alatt. */
export const DUCKED = 0.22;
const RAMP = 0.35;

/** A videó hangjának erősítése a narrációk körül. */
export function duckAt(items: readonly { from: number; to: number; duck?: boolean }[], time: number): number {
  let gain = 1;
  for (const { from, to, duck } of items) {
    if (!duck || time < from - RAMP || time > to + RAMP) continue;
    const near = Math.min(1, (time - from + RAMP) / RAMP, (to + RAMP - time) / RAMP);
    gain = Math.min(gain, 1 - (1 - DUCKED) * near);
  }
  return gain;
}
