import { BitReader, BitWriter, escape, unescape } from './bits';

const SLICE = 1;
const IDR = 5;

/** Az avcC doboz tartalma: a dekódoló innen tudja, milyen paraméterkészletekre számíthat. */
export interface AvcConfig {
  profile: number;
  compatibility: number;
  level: number;
  lengthSize: number;
  sps: Uint8Array[];
  pps: Uint8Array[];
  /** A High profil kiegészítő mezői, változatlanul. */
  extension: Uint8Array;
}

export function parseAvcConfig(bytes: Uint8Array): AvcConfig {
  let at = 5;
  const sets = (count: number) => Array.from({ length: count }, () => {
    const length = (bytes[at] << 8) | bytes[at + 1];
    const set = bytes.slice(at + 2, at + 2 + length);
    if (set.length !== length || length === 0) throw new Error('Hibás videófejléc.');
    at += 2 + length;
    return set;
  });
  const sps = sets(bytes[at++] & 31);
  const pps = sets(bytes[at++]);
  return {
    profile: bytes[1], compatibility: bytes[2], level: bytes[3], lengthSize: (bytes[4] & 3) + 1,
    sps, pps, extension: bytes.slice(at),
  };
}

export function buildAvcConfig(config: AvcConfig): Uint8Array<ArrayBuffer> {
  const sets = (list: Uint8Array[]) => list.flatMap((set) => [set.length >> 8, set.length & 255, ...set]);
  return Uint8Array.from([
    1, config.profile, config.compatibility, config.level, 0xfc | (config.lengthSize - 1),
    0xe0 | config.sps.length, ...sets(config.sps),
    config.pps.length, ...sets(config.pps),
    ...config.extension,
  ]);
}

const nalType = (nal: Uint8Array) => nal[0] & 31;

/** Az utolsó hasznos bit helye utáni pozíció: a lezáró 1-es bit is benne van. */
function payloadEnd(data: Uint8Array): number {
  let last = data.length - 1;
  while (last > 0 && data[last] === 0) last--;
  let bit = last * 8 + 7;
  while (!((data[last] >> (7 - (bit & 7))) & 1)) bit--;
  return bit + 1;
}

interface SpsInfo {
  id: number;
  frameNumBits: number;
  pocType: number;
  pocBits: number;
  refFrames: number;
  /** A képméret és a vágás leírása: a két kódolóénak egyeznie kell. */
  shape: string;
}

/** Szabályos videó, de ezzel a módszerrel nem fűzhető össze. */
export class Unsupported extends Error {}
const require = (condition: boolean, message: string) => {
  if (!condition) throw new Unsupported(message);
};

function parseSps(nal: Uint8Array): SpsInfo {
  const r = new BitReader(unescape(nal).subarray(1));
  const profile = r.bits(8);
  r.bits(16);
  const id = r.golomb();
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
    require(r.golomb() === 1, 'Csak 4:2:0 színmintavétel támogatott.');
    require(r.golomb() === 0 && r.golomb() === 0, 'Csak 8 bites videó támogatott.');
    r.bit();
    require(r.bit() === 0, 'Egyedi kvantálási mátrix nem támogatott.');
  }
  const frameNumBits = r.golomb() + 4;
  const pocType = r.golomb();
  require(pocType !== 1, 'Nem támogatott képsorrend-kódolás.');
  const pocBits = pocType === 0 ? r.golomb() + 4 : 0;
  const refFrames = r.golomb();
  r.bit();
  const width = r.golomb();
  const height = r.golomb();
  require(r.bit() === 1, 'Váltottsoros videó nem támogatott.');
  r.bit();
  const crop = r.bit() ? [r.golomb(), r.golomb(), r.golomb(), r.golomb()] : [0, 0, 0, 0];
  return { id, frameNumBits, pocType, pocBits, refFrames, shape: [width, height, ...crop].join() };
}

interface PpsInfo {
  id: number;
  cabac: boolean;
  bottomFieldOrder: boolean;
  redundantPictures: boolean;
  /** Ennyi referenciakép az alap, ha a szelet mást nem mond. */
  references: number;
  weighted: boolean;
  /** A szeletek saját élsimítás-beállítást hordoznak. */
  deblocking: boolean;
}

function parsePps(nal: Uint8Array): PpsInfo {
  const r = new BitReader(unescape(nal).subarray(1));
  const id = r.golomb();
  r.golomb();
  const cabac = r.bit() === 1;
  const bottomFieldOrder = r.bit() === 1;
  require(r.golomb() === 0, 'Szeletcsoportok nem támogatottak.');
  const references = r.golomb() + 1;
  r.golomb();
  const weighted = r.bit() === 1;
  r.bits(2);
  r.golomb(); // se(v), de az értékük itt nem kell
  r.golomb();
  r.golomb();
  const deblocking = r.bit() === 1;
  r.bit();
  return { id, cabac, bottomFieldOrder, references, weighted, deblocking, redundantPictures: r.bit() === 1 };
}

const ppsId = (nal: Uint8Array) => new BitReader(unescape(nal).subarray(1)).golomb();

export function* nalUnits(packet: Uint8Array, lengthSize: number): Generator<Uint8Array> {
  for (let at = 0; at + lengthSize <= packet.length;) {
    let length = 0;
    for (let i = 0; i < lengthSize; i++) length = length * 256 + packet[at + i];
    at += lengthSize;
    if (length === 0 || at + length > packet.length) throw new Error('Hibás videóadat.');
    yield packet.subarray(at, at + length);
    at += length;
  }
}

/** Teljes értékű újrakezdési pont-e? Csak ilyen előtt válthatunk paraméterkészletet. */
export function isIdr(packet: Uint8Array, lengthSize: number): boolean {
  for (const nal of nalUnits(packet, lengthSize)) {
    if (nalType(nal) === IDR) return true;
    if (nalType(nal) === SLICE) return false;
  }
  return false;
}

export interface StreamMerge {
  /** Az eredeti fejléc, kiegészítve az újrakódolt rész paramétereivel. */
  description: Uint8Array<ArrayBuffer>;
  /** Az újrakódolt csomag átírva úgy, hogy az eredeti sávba illeszkedjen. Sorban kell hívni. */
  rewrite(packet: Uint8Array): Uint8Array<ArrayBuffer>;
}

/**
 * Egy másik kódolóból származó H.264 csomagokat az eredeti felvétel folyamába illeszt.
 *
 * Az újrakódolt kockák is az eredeti SPS-t használják: a szeletek fejlécét újraírjuk eszerint, a
 * tömörített képadat bitre változatlan marad. Így a dekódoló egyetlen, végig azonos beállítású
 * folyamot lát. (Két külön SPS is szabályos volna, de a váltásnál több dekódoló kockákat dob el.)
 */
export function mergeAvc(original: AvcConfig, encoded: AvcConfig): StreamMerge {
  require(original.lengthSize === 4 && encoded.lengthSize === 4, 'Nem támogatott H.264 csomagolás.');
  require(original.sps.length === 1 && encoded.sps.length === 1, 'Több paraméterkészlet nem támogatott.');
  const from = parseSps(encoded.sps[0]);
  const to = parseSps(original.sps[0]);
  require(from.shape === to.shape, 'A kódoló más képméretet használ.');
  require(from.refFrames <= Math.max(to.refFrames, 1) && to.refFrames > 0, 'A kódoló több referenciaképet használ.');

  const taken = new Set(original.pps.map(ppsId));
  const settings = new Map<number, PpsInfo & { newId: number }>();
  const pps = encoded.pps.map((nal) => {
    const info = parsePps(nal);
    let newId = 0;
    while (taken.has(newId)) newId++;
    require(newId <= 255, 'Túl sok paraméterkészlet.');
    taken.add(newId);
    settings.set(info.id, { ...info, newId });

    const data = unescape(nal);
    const reader = new BitReader(data);
    reader.position = 8;
    reader.golomb();
    reader.golomb();
    const writer = new BitWriter();
    writer.bits(data[0], 8);
    writer.golomb(newId);
    writer.golomb(to.id);
    writer.copy(data, reader.position, payloadEnd(data));
    return escape(writer.result());
  });

  /** Hányadik kocka a legutóbbi újrakezdés óta. */
  let order = 0;

  const rewriteSlice = (nal: Uint8Array): Uint8Array => {
    const idr = nalType(nal) === IDR;
    const reference = (nal[0] & 0x60) !== 0;
    const data = unescape(nal);
    const r = new BitReader(data);
    const w = new BitWriter(data.length + 16);
    /** Változatlanul átveszi, amit a `read` elolvas. */
    const keep = (read: () => number) => {
      const start = r.position;
      const value = read();
      w.copy(data, start, r.position);
      return value;
    };
    const ue = () => r.golomb();
    const bit = () => r.bit();

    keep(() => r.bits(8));
    keep(ue); // first_mb_in_slice
    const type = keep(ue) % 5;
    require(type === 0 || type === 2, 'A kódoló nem várt képtípust használ.');
    const info = settings.get(r.golomb());
    if (!info) throw new Unsupported('Ismeretlen paraméterkészlet.');
    w.golomb(info.newId);
    w.bits(r.bits(from.frameNumBits) % 2 ** to.frameNumBits, to.frameNumBits);
    if (idr) keep(ue); // idr_pic_id
    if (from.pocType === 0) {
      r.bits(from.pocBits);
      if (info.bottomFieldOrder) r.golomb();
    }
    if (to.pocType === 0) {
      w.bits((2 * order) % 2 ** to.pocBits, to.pocBits);
      if (info.bottomFieldOrder) w.golomb(0);
    }

    if (info.cabac) {
      // A CABAC adat bájthatáron kezdődik, ezért végig kell olvasni a fejlécet, és újra igazítani.
      if (info.redundantPictures) keep(ue);
      if (type === 0) {
        const references = keep(bit) ? keep(ue) + 1 : info.references; // num_ref_idx_active_override
        if (keep(bit)) while (keep(ue) !== 3) keep(ue); // ref_pic_list_modification
        if (info.weighted) {
          keep(ue);
          keep(ue);
          for (let i = 0; i < references; i++) {
            if (keep(bit)) for (let n = 0; n < 2; n++) keep(ue);
            if (keep(bit)) for (let n = 0; n < 4; n++) keep(ue);
          }
        }
      }
      if (reference) {
        if (idr) keep(() => r.bits(2));
        else if (keep(bit)) {
          for (let op = keep(ue); op !== 0; op = keep(ue)) {
            if (op !== 5) keep(ue);
            if (op === 3) keep(ue);
          }
        }
      }
      if (type === 0) keep(ue); // cabac_init_idc
      keep(ue); // slice_qp_delta
      if (info.deblocking && keep(ue) !== 1) {
        keep(ue);
        keep(ue);
      }
      while (r.position & 7) r.bit();
      while (w.length & 7) w.bits(1, 1);
    }
    w.copy(data, r.position, payloadEnd(data));
    return escape(w.result());
  };
  return {
    description: buildAvcConfig({ ...original, level: Math.max(original.level, encoded.level), pps: [...original.pps, ...pps] }),
    rewrite(packet) {
      const nals: Uint8Array[] = [];
      let counted = false;
      for (const nal of nalUnits(packet, 4)) {
        const type = nalType(nal);
        if (type !== SLICE && type !== IDR) continue; // a fejlécek és kiegészítő adatok már nem érvényesek
        if (!counted) {
          order = type === IDR ? 0 : order + 1;
          counted = true;
        }
        nals.push(rewriteSlice(nal));
      }
      const out = new Uint8Array(nals.reduce((sum, nal) => sum + 4 + nal.length, 0));
      const view = new DataView(out.buffer);
      let at = 0;
      for (const nal of nals) {
        view.setUint32(at, nal.length);
        out.set(nal, at + 4);
        at += 4 + nal.length;
      }
      return out;
    },
  };
}
