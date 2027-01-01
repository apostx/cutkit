/** Egy kocka maszkja tömörítve. A maszk nagy része egyszínű, ezért pár kilobájtra összemegy. */
export interface PackedMatte {
  time: number;
  data: Uint8Array<ArrayBuffer>;
}

const through = async (data: Uint8Array<ArrayBuffer>, by: GenericTransformStream) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(by as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer());

export const packMatte = (alpha: Uint8Array) => through(alpha as Uint8Array<ArrayBuffer>, new CompressionStream('deflate-raw'));
export const unpackMatte = ({ data }: PackedMatte) => through(data, new DecompressionStream('deflate-raw'));
