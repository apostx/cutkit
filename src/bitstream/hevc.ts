import { Unsupported, nalUnits, type StreamMerge } from './avc';
import { BitReader, BitWriter, escape, golombLength, unescape } from './bits';

const VPS = 32;
const SPS = 33;
const PPS = 34;
const CRA = 21;
const BLA_N_LP = 18;

const nalType = (nal: Uint8Array) => (nal[0] >> 1) & 63;
const isSlice = (type: number) => type < 32;
/** Újrakezdési pont: IDR, BLA vagy CRA. */
const isRestart = (type: number) => type >= 16 && type <= 23;
const require = (condition: boolean, message: string) => {
  if (!condition) throw new Unsupported(message);
};

/** A hvcC doboz tartalma. */
interface HevcConfig {
  head: Uint8Array;
  lengthSize: number;
  arrays: { header: number; nals: Uint8Array[] }[];
}

export function parseHevcConfig(bytes: Uint8Array): HevcConfig {
  const arrays: HevcConfig['arrays'] = [];
  let at = 23;
  for (let n = bytes[22]; n > 0; n--) {
    const header = bytes[at];
    const count = (bytes[at + 1] << 8) | bytes[at + 2];
    at += 3;
    const nals = Array.from({ length: count }, () => {
      const length = (bytes[at] << 8) | bytes[at + 1];
      const nal = bytes.slice(at + 2, at + 2 + length);
      if (nal.length !== length || length < 3) throw new Error('Hibás videófejléc.');
      at += 2 + length;
      return nal;
    });
    arrays.push({ header, nals });
  }
  return { head: bytes.slice(0, 22), lengthSize: (bytes[21] & 3) + 1, arrays };
}

function buildHevcConfig({ head, arrays }: HevcConfig): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([
    ...head, arrays.length,
    ...arrays.flatMap(({ header, nals }) => [
      header, nals.length >> 8, nals.length & 255, ...nals.flatMap((nal) => [nal.length >> 8, nal.length & 255, ...nal]),
    ]),
  ]);
}

const listOf = (config: HevcConfig, type: number) => config.arrays.filter((a) => (a.header & 63) === type).flatMap((a) => a.nals);

function payloadEnd(data: Uint8Array): number {
  let last = data.length - 1;
  while (last > 0 && data[last] === 0) last--;
  let bit = last * 8 + 7;
  while (!((data[last] >> (7 - (bit & 7))) & 1)) bit--;
  return bit + 1;
}

/** Az általános rész után a rétegenkénti profil és szint mezői. */
function skipProfile(r: BitReader, subLayers: number) {
  r.bits(88);
  r.bits(8);
  const present = Array.from({ length: subLayers }, () => [r.bit(), r.bit()]);
  if (subLayers > 0) for (let i = subLayers; i < 8; i++) r.bits(2);
  for (const [profile, level] of present) r.bits((profile ? 88 : 0) + (level ? 8 : 0));
}

interface SpsInfo {
  vps: number;
  id: number;
  /** Méret, vágás, színmintavétel és bitmélység: ezeknek egyezniük kell. */
  shape: string;
  /** A legfelső réteg képtárolója: [méret - 1, átrendezés, késleltetés]. */
  buffer: number[];
  /** Hol van a képtároló leírása, bitekben. */
  bufferAt: [from: number, to: number];
  idAt: [from: number, to: number];
}

function parseSps(data: Uint8Array): SpsInfo {
  const r = new BitReader(data);
  r.bits(16);
  const vps = r.bits(4);
  const subLayers = r.bits(3);
  r.bit();
  skipProfile(r, subLayers);
  const idFrom = r.position;
  const id = r.golomb();
  const idAt: [number, number] = [idFrom, r.position];
  const chroma = r.golomb();
  require(chroma === 1, 'Csak 4:2:0 színmintavétel támogatott.');
  const width = r.golomb();
  const height = r.golomb();
  const crop = r.bit() ? [r.golomb(), r.golomb(), r.golomb(), r.golomb()] : [0, 0, 0, 0];
  const depth = [r.golomb(), r.golomb()];
  r.golomb(); // log2_max_pic_order_cnt_lsb
  const from = r.position;
  const all = r.bit();
  let buffer: number[] = [];
  for (let i = all ? 0 : subLayers; i <= subLayers; i++) buffer = [r.golomb(), r.golomb(), r.golomb()];
  return { vps, id, shape: [width, height, ...crop, ...depth].join(), buffer, bufferAt: [from, r.position], idAt };
}

/**
 * Másolt szakasz első csomagja vágás után. A nyílt GOP-ú felvételek (CRA) kulcskockája nem kezd új
 * képsorozatot, ezért illesztésnél a sorszámozása összekeveredne. A BLA pont erre való: ugyanaz a kocka,
 * de a dekódoló itt újrakezdi a számolást, és az előtte lévőket mind megjeleníti.
 */
export function hevcRestart(packet: Uint8Array, lengthSize: number): Uint8Array {
  const out = packet.slice();
  for (const nal of nalUnits(out, lengthSize)) {
    if (nalType(nal) === CRA) nal[0] = (nal[0] & 0x81) | (BLA_N_LP << 1);
  }
  return out;
}

/** Kezdődhet-e ezzel a csomaggal másolt szakasz? */
export function isHevcRestart(packet: Uint8Array, lengthSize: number): boolean {
  for (const nal of nalUnits(packet, lengthSize)) if (isSlice(nalType(nal))) return isRestart(nalType(nal));
  return false;
}

/**
 * Egy másik kódolóból származó HEVC csomagokat az eredeti felvétel sávjába illeszt.
 *
 * A HEVC-nél az SPS a tömörítés eszközeit is megadja, ezért az újrakódolt rész megtartja a sajátját,
 * csak új azonosítót kap. Hogy a váltásnál a dekódoló ne dobhasson el kockát, a képtároló leírását az
 * eredetihez igazítjuk: a szabvány csak eltérő méretnél enged eldobni (C.5.2.2). A szeletek fejlécében
 * a PPS azonosítója pontosan 8 bittel lesz hosszabb, így minden más bit a helyén marad a bájton belül.
 */
export function mergeHevc(originalBytes: Uint8Array, encodedBytes: Uint8Array): StreamMerge {
  const original = parseHevcConfig(originalBytes);
  const encoded = parseHevcConfig(encodedBytes);
  require(original.lengthSize === 4 && encoded.lengthSize === 4, 'Nem támogatott HEVC csomagolás.');
  const [sps, ...otherSps] = listOf(encoded, SPS).map(unescape);
  require(!!sps && otherSps.length === 0, 'A kódoló több paraméterkészletet használ.');
  const originals = listOf(original, SPS).map((nal) => parseSps(unescape(nal)));
  require(originals.length === 1, 'A felvétel több paraméterkészletet használ.');
  const [to] = originals;
  const from = parseSps(sps);
  require(from.shape === to.shape, 'A kódoló más képméretet vagy bitmélységet használ.');
  require(from.buffer[0] <= to.buffer[0] && from.buffer[1] <= to.buffer[1], 'A kódoló nagyobb képtárolót használ.');

  const newSpsId = to.id === 1 ? 2 : 1;
  const w = new BitWriter(sps.length + 16);
  const r = new BitReader(sps);
  w.bits(r.bits(16), 16);
  r.bits(4);
  w.bits(to.vps, 4);
  w.copy(sps, r.position, from.idAt[0]);
  w.golomb(newSpsId);
  w.copy(sps, from.idAt[1], from.bufferAt[0]);
  w.bits(0, 1); // elég a legfelső réteg
  to.buffer.forEach((value) => w.golomb(value));
  w.copy(sps, from.bufferAt[1], payloadEnd(sps));
  const newSps = escape(w.result());

  const taken = new Set(listOf(original, PPS).map((nal) => new BitReader(unescape(nal).subarray(2)).golomb()));
  const ids = new Map<number, number>();
  const newPps = listOf(encoded, PPS).map((nal) => {
    const data = unescape(nal);
    const reader = new BitReader(data);
    reader.position = 16;
    const old = reader.golomb();
    reader.golomb();
    let id = old + 1;
    while (id < 64 && (golombLength(id) !== golombLength(old) + 8 || taken.has(id))) id++;
    require(id < 64, 'Túl sok paraméterkészlet.');
    taken.add(id);
    ids.set(old, id);
    const writer = new BitWriter(data.length + 16);
    writer.copy(data, 0, 16);
    writer.golomb(id);
    writer.golomb(newSpsId);
    writer.copy(data, reader.position, payloadEnd(data));
    return escape(writer.result());
  });

  const rewriteSlice = (nal: Uint8Array): Uint8Array => {
    const data = unescape(nal);
    const reader = new BitReader(data);
    reader.position = 17; // NAL fejléc és first_slice_segment_in_pic_flag
    if (isRestart(nalType(nal))) reader.bit(); // no_output_of_prior_pics_flag
    const start = reader.position;
    const id = ids.get(reader.golomb());
    if (id === undefined) throw new Unsupported('Ismeretlen paraméterkészlet.');
    const writer = new BitWriter(data.length + 2);
    writer.copy(data, 0, start);
    writer.golomb(id);
    if ((writer.length - reader.position) % 8 !== 0) throw new Error('Hibás átszámozás.');
    writer.copy(data, reader.position, data.length * 8);
    return escape(writer.result());
  };

  const head = original.head.slice();
  head[12] = Math.max(head[12], encoded.head[12]); // általános szint
  const added = new Map([[SPS, [newSps]], [PPS, newPps]]);
  const arrays = original.arrays.map(({ header, nals }) => ({ header, nals: [...nals, ...(added.get(header & 63) ?? [])] }));
  require([VPS, SPS, PPS].every((type) => arrays.some(({ header }) => (header & 63) === type)), 'Hiányos videófejléc.');

  return {
    description: buildHevcConfig({ ...original, head, arrays }),
    rewrite(packet) {
      const nals = [...nalUnits(packet, 4)].filter((nal) => isSlice(nalType(nal))).map(rewriteSlice);
      const out = new Uint8Array(nals.reduce((sum, nal) => sum + 4 + nal.length, 0));
      const view = new DataView(out.buffer);
      let at = 0;
      for (const nal of nals) {
        view.setUint32(at, nal.length);
        out.set(nal, at + 4);
        at += 4 + nal.length;
      }
      return hevcRestart(out, 4) as Uint8Array<ArrayBuffer>;
    },
  };
}
