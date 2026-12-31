/** Bitenkénti olvasó, az Exp-Golomb kódolású egészekhez is. */
export class BitReader {
  position = 0;

  constructor(readonly bytes: Uint8Array) {}

  bit(): number {
    const byte = this.bytes[this.position >> 3];
    if (byte === undefined) throw new Error('Váratlanul véget ért a videóadat.');
    return (byte >> (7 - (this.position++ & 7))) & 1;
  }

  bits(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) value = value * 2 + this.bit();
    return value;
  }

  /** ue(v) */
  golomb(): number {
    let zeros = 0;
    while (this.bit() === 0) if (++zeros > 31) throw new Error('Hibás videóadat.');
    return 2 ** zeros - 1 + this.bits(zeros);
  }
}

export class BitWriter {
  private bytes: Uint8Array;
  private count = 0;

  constructor(capacity = 64) {
    this.bytes = new Uint8Array(capacity);
  }

  get length() {
    return this.count;
  }

  private reserve(bits: number) {
    const needed = Math.ceil((this.count + bits) / 8) + 1;
    if (needed <= this.bytes.length) return;
    const larger = new Uint8Array(Math.max(needed, this.bytes.length * 2));
    larger.set(this.bytes);
    this.bytes = larger;
  }

  bits(value: number, count: number) {
    this.reserve(count);
    for (let i = count - 1; i >= 0; i--) {
      if (Math.floor(value / 2 ** i) & 1) this.bytes[this.count >> 3] |= 128 >> (this.count & 7);
      this.count++;
    }
  }

  /** ue(v) */
  golomb(value: number) {
    const length = Math.floor(Math.log2(value + 1));
    this.bits(0, length);
    this.bits(value + 1, length + 1);
  }

  /** A forrás [from, to) bitjeinek másolása, bájtonként eltolva: nagy képkockáknál is gyors. */
  copy(source: Uint8Array, from: number, to: number) {
    this.reserve(to - from);
    while (from < to && (this.count & 7) !== 0) {
      if ((source[from >> 3] >> (7 - (from & 7))) & 1) this.bytes[this.count >> 3] |= 128 >> (this.count & 7);
      from++;
      this.count++;
    }
    const shift = from & 7;
    let at = this.count >> 3;
    let i = from >> 3;
    const whole = (to - from) >> 3;
    if (shift === 0) {
      this.bytes.set(source.subarray(i, i + whole), at);
    } else {
      for (let n = 0; n < whole; n++, i++, at++) this.bytes[at] = (source[i] << shift) | (source[i + 1] >> (8 - shift));
    }
    this.count += whole * 8;
    for (let bit = from + whole * 8; bit < to; bit++) {
      if ((source[bit >> 3] >> (7 - (bit & 7))) & 1) this.bytes[this.count >> 3] |= 128 >> (this.count & 7);
      this.count++;
    }
  }

  result(): Uint8Array {
    return this.bytes.subarray(0, Math.ceil(this.count / 8));
  }
}

/** Ennyi bit egy ue(v) kód. */
export const golombLength = (value: number) => 2 * Math.floor(Math.log2(value + 1)) + 1;

/** A 00 00 03 védőbájtok eltávolítása. */
export function unescape(nal: Uint8Array): Uint8Array {
  const out = new Uint8Array(nal.length);
  let n = 0;
  let zeros = 0;
  for (const byte of nal) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0;
      continue;
    }
    zeros = byte === 0 ? zeros + 1 : 0;
    out[n++] = byte;
  }
  return out.subarray(0, n);
}

/** A 00 00 03 védőbájtok visszatétele. */
export function escape(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + Math.ceil(data.length / 2) + 1);
  let n = 0;
  let zeros = 0;
  for (const byte of data) {
    if (zeros >= 2 && byte <= 3) {
      out[n++] = 3;
      zeros = 0;
    }
    zeros = byte === 0 ? zeros + 1 : 0;
    out[n++] = byte;
  }
  if (zeros > 0) out[n++] = 3; // a csomag nem végződhet nullára
  return out.slice(0, n);
}
