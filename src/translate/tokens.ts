/** Ennyivel rosszabb egy ismeretlen betű a legritkább darabnál is. */
const UNKNOWN = 10;

/** A SentencePiece-fájl darabjai a pontszámukkal. A fájl protobuf: az 1-es mező sorban a darabok (1 = szöveg, 2 = pontszám, 3 = fajta). */
export function readPieces(file: Uint8Array): { piece: string; score: number; kind: number }[] {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const text = new TextDecoder();
  const out: { piece: string; score: number; kind: number }[] = [];
  let at = 0;
  const number = () => {
    let [value, shift] = [0, 1];
    for (;;) {
      const byte = file[at++];
      value += (byte & 127) * shift;
      if (byte < 128) return value;
      shift *= 128;
    }
  };
  const skip = (wire: number) => {
    if (wire === 0) number();
    else if (wire === 1) at += 8;
    else if (wire === 2) at += number();
    else at += 4;
  };
  // A `number` közben lép tovább, ezért a hosszt előbb ki kell olvasni.
  const sized = () => {
    const length = number();
    return at + length;
  };
  while (at < file.length) {
    const tag = number();
    if (tag !== ((1 << 3) | 2)) {
      if ((tag & 7) === 2) at = sized();
      else skip(tag & 7);
      continue;
    }
    const end = sized();
    const item = { piece: '', score: 0, kind: 1 };
    while (at < end) {
      const inner = number();
      if (inner === ((1 << 3) | 2)) {
        const stop = sized();
        item.piece = text.decode(file.subarray(at, stop));
        at = stop;
      } else if (inner === ((2 << 3) | 5)) {
        item.score = view.getFloat32(at, true);
        at += 4;
      } else if (inner === 3 << 3) item.kind = number();
      else if ((inner & 7) === 2) at = sized();
      else skip(inner & 7);
    }
    out.push(item);
  }
  return out;
}

/** Rendes darab; a többi vezérlőjel vagy ismeretlen. */
const NORMAL = 1;

/**
 * Szavak darabolása a forrásnyelv szótára szerint: a legvalószínűbb felosztás (SentencePiece unigram), szavanként. A darabok
 * sorszáma a fordító közös szótárában (tokenizer.json) a helyük; amit az nem ismer, az ismeretlen.
 */
export class Tokens {
  private readonly pieces: string[];
  private readonly ids = new Map<string, number>();
  private readonly scores = new Map<string, number>();
  private readonly longest: number;
  private readonly worst: number;
  readonly end: number;
  /** Ezzel indul a fordítás, és ezt sosem írhatja le. */
  readonly start: number;
  private readonly unknown: number;

  constructor(json: string, source: Uint8Array) {
    const { model } = JSON.parse(json) as { model: { vocab: [string, number][] } };
    this.pieces = model.vocab.map(([piece]) => piece);
    this.pieces.forEach((piece, id) => this.ids.set(piece, id));
    for (const { piece, score, kind } of readPieces(source)) if (kind === NORMAL) this.scores.set(piece, score);
    this.longest = [...this.scores.keys()].reduce((most, p) => Math.max(most, p.length), 0);
    this.worst = [...this.scores.values()].reduce((a, b) => Math.min(a, b), 0) - UNKNOWN;
    this.end = this.ids.get('</s>')!;
    this.start = this.ids.get('<pad>')!;
    this.unknown = this.ids.get('<unk>')!;
  }

  encode(text: string): number[] {
    const words = text.normalize('NFKC').trim().split(/\s+/).filter(Boolean);
    return [...words.flatMap((word) => this.split(`▁${word}`)), this.end];
  }

  private split(word: string): number[] {
    const best = new Float64Array(word.length + 1).fill(-Infinity);
    const from = new Int32Array(word.length + 1);
    const piece = new Int32Array(word.length + 1);
    best[0] = 0;
    for (let i = 0; i < word.length; i++) {
      if (best[i] === -Infinity) continue;
      for (let j = i + 1; j <= Math.min(word.length, i + this.longest); j++) {
        const part = word.slice(i, j);
        const score = this.scores.get(part) ?? (j === i + 1 ? this.worst : null);
        if (score === null || best[i] + score <= best[j]) continue;
        best[j] = best[i] + score;
        from[j] = i;
        piece[j] = this.ids.get(part) ?? this.unknown;
      }
    }
    const out: number[] = [];
    for (let at = word.length; at > 0; at = from[at]) out.unshift(piece[at]);
    // Egymás melletti ismeretlen betűk egy darabnak számítanak.
    return out.filter((id, i) => id !== this.unknown || out[i - 1] !== this.unknown);
  }

  decode(ids: readonly number[]): string {
    return ids.filter((id) => id !== this.end && id !== this.unknown).map((id) => this.pieces[id] ?? '').join('').replace(/▁/g, ' ').trim();
  }
}
