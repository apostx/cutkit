/** Ennyivel fordul el a kép, az óramutató járásával egyezően. */
export type Turn = 90 | 180 | 270;

interface Box {
  type: string;
  /** A tartalom helye a fájlban. */
  from: number;
  to: number;
}

/** Az MP4 dobozai egy szakaszon belül. Csak a fejléceket olvassa, ezért több GB-os fájlnál is azonnali. */
async function* boxes(file: Blob, from: number, to: number): AsyncGenerator<Box> {
  for (let at = from; at + 8 <= to;) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    let [size, skip] = [head.getUint32(0), 8];
    const type = String.fromCharCode(head.getUint8(4), head.getUint8(5), head.getUint8(6), head.getUint8(7));
    if (size === 1 && head.byteLength === 16) [size, skip] = [Number(head.getBigUint64(8)), 16];
    else if (size === 0) size = to - at;
    if (size < skip) return;
    yield { type, from: at + skip, to: Math.min(to, at + size) };
    at += size;
  }
}

async function find(file: Blob, parent: Box | null, type: string): Promise<Box | null> {
  for await (const box of boxes(file, parent?.from ?? 0, parent?.to ?? file.size)) if (box.type === type) return box;
  return null;
}

/** A lejátszáskori forgatás mátrixa, képpontban mért eltolással. */
function matrix(turn: number, width: number, height: number): number[] {
  if (turn === 90) return [0, 1, 0, -1, 0, 0, height, 0, 1];
  if (turn === 180) return [-1, 0, 0, 0, -1, 0, width, height, 1];
  if (turn === 270) return [0, -1, 0, 1, 0, 0, 0, width, 1];
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

/**
 * Ugyanaz a videó, elforgatva. Az MP4 és a MOV fejlécében benne van, hogyan kell lejátszáskor elfordítani a képet:
 * csak ezt a 36 bájtot írjuk át, ezért azonnali és veszteségmentes. Null, ha a fájlban nincs ilyen (pl. WebM).
 */
export async function turnFile(file: File, by: Turn): Promise<File | null> {
  const movie = await find(file, null, 'moov');
  if (!movie) return null;
  for await (const track of boxes(file, movie.from, movie.to)) {
    if (track.type !== 'trak') continue;
    const media = await find(file, track, 'mdia');
    const handler = media && await find(file, media, 'hdlr');
    if (!handler || (await file.slice(handler.from + 8, handler.from + 12).text()) !== 'vide') continue;
    const header = await find(file, track, 'tkhd');
    if (!header) return null;
    const data = new DataView(await file.slice(header.from, header.to).arrayBuffer());
    const at = data.getUint8(0) === 1 ? 52 : 40;
    if (data.byteLength < at + 44) return null;
    const [a, b] = [data.getInt32(at), data.getInt32(at + 4)];
    const before = Math.round((Math.atan2(b, a) * 180) / Math.PI / 90) * 90;
    const [width, height] = [data.getUint32(at + 36) / 65536, data.getUint32(at + 40) / 65536];
    const fresh = new DataView(new ArrayBuffer(36));
    matrix((before + by + 360) % 360, width, height).forEach((v, i) => fresh.setInt32(i * 4, Math.round(v * (i % 3 === 2 ? 2 ** 30 : 65536))));
    const start = header.from + at;
    return new File([file.slice(0, start), fresh, file.slice(start + 36)], file.name, { type: file.type, lastModified: file.lastModified });
  }
  return null;
}
