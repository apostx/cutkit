/** Ennyit vesz át az új maszkból ott, ahol a kép nem változott; a háló kockánként kicsit mást lát, és ettől a körvonal villogna. */
const REST = 0.3;
/** Ekkora változásnál (0–255) már teljesen az új maszk számít. */
const MOVED = 22;

/** Az új maszk az előzővel simítva, képpontonként: ami áll, az nyugodt, ami mozdul, az nem húz csíkot. Minden 0–255. */
export function steadyAlpha(alpha: Uint8Array, before: Uint8Array | null, rgba: Uint8ClampedArray, rgbaBefore: Uint8ClampedArray | null): Uint8Array {
  if (!before || !rgbaBefore) return alpha;
  const out = new Uint8Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) {
    const k = 4 * i;
    const change = Math.abs(rgba[k] - rgbaBefore[k]) + Math.abs(rgba[k + 1] - rgbaBefore[k + 1]) + Math.abs(rgba[k + 2] - rgbaBefore[k + 2]);
    const fresh = Math.min(1, REST + ((1 - REST) * change) / (3 * MOVED));
    out[i] = Math.round(before[i] + (alpha[i] - before[i]) * fresh);
  }
  return out;
}
