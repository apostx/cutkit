import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferTarget, EncodedPacketSink, EncodedVideoPacketSource, Mp4OutputFormat, Output, type InputVideoTrack } from 'mediabunny';
import { describe, expect, it } from 'vitest';
import { mergeAvc, nalUnits, parseAvcConfig } from '../src/bitstream/avc';
import { mergeHevc, parseHevcConfig } from '../src/bitstream/hevc';
import { BitReader, BitWriter, escape, unescape } from '../src/bitstream/bits';
import { hevcNames } from '../src/export/coder';
import { planSmart, smartPackets, type CodedFrame, type EncodePart, type FrameCoder, type SmartPart } from '../src/export/smart';
import { snapSegments } from '../src/export/snap';
import { openMedia, type OpenMedia } from '../src/media/open';
import type { Segment } from '../src/model/types';

const path = (name: string) => join(import.meta.dirname, 'fixtures', name);
const load = (name: string) => openMedia(new Blob([readFileSync(path(name))]));
const bytes = (x: AllowSharedBufferSource) => (ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(x));
const seg = (from: number, to: number): Segment => ({ sourceId: 'a', in: from / 30, out: to / 30, muted: false });

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
/** Az ffmpegtől független dekódolók. */
const SECOND = { avc: ['gst-inspect-1.0', 'openh264dec'], hevc: ['which', 'libde265-dec265'] };
const hasSecond = (codec: keyof typeof SECOND) => spawnSync(SECOND[codec][0], [SECOND[codec][1]]).status === 0;
/** Kockánkénti ellenőrzőösszeg: két kocka csak akkor egyezik, ha minden képpontja azonos. */
const hashes = (file: string) => execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-map', '0:v', '-fps_mode', 'passthrough', '-f', 'framemd5', '-'], { encoding: 'utf8' })
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop()!.trim());

/** Nyers HEVC folyam, elöl egyszer a fejléccel, ahogy a fájlban van. */
async function rawHevc(file: string): Promise<Uint8Array> {
  const { video } = await openMedia(new Blob([readFileSync(file)]));
  const config = parseHevcConfig(bytes((await video.getDecoderConfig())!.description!));
  const nals = config.arrays.flatMap((a) => a.nals);
  for await (const packet of new EncodedPacketSink(video).packets()) nals.push(...nalUnits(packet.data, 4));
  return Buffer.concat(nals.flatMap((nal) => [Uint8Array.of(0, 0, 0, 1), nal]));
}

const secondDecoder = async (file: string, codec: keyof typeof SECOND) => {
  const folder = mkdtempSync(join(tmpdir(), 'cutkit-'));
  const raw = join(folder, 'out.yuv');
  if (codec === 'avc') {
    execFileSync('gst-launch-1.0', ['-q', 'filesrc', `location=${file}`, '!', 'qtdemux', '!', 'h264parse', '!', 'openh264dec', '!', 'filesink', `location=${raw}`]);
  } else {
    writeFileSync(join(folder, 'in.265'), await rawHevc(file));
    execFileSync('libde265-dec265', ['-q', '-o', raw, join(folder, 'in.265')], { stdio: 'ignore' });
  }
  const data = readFileSync(raw);
  const size = (160 * 96 * 3) / 2;
  return Array.from({ length: data.length / size }, (_, i) => createHash('md5').update(data.subarray(i * size, (i + 1) * size)).digest('hex'));
};

/** Böngésző híján az „újrakódolt” kockák egy másik beállítással készült, előre elkészített fájlból jönnek. */
class FileCoder implements FrameCoder {
  constructor(private readonly media: OpenMedia, private readonly rewrite: (data: Uint8Array) => Uint8Array) {}
  async *encode(_: InputVideoTrack, { from, to }: EncodePart): AsyncGenerator<CodedFrame> {
    const sink = new EncodedPacketSink(this.media.video);
    const start = (await sink.getKeyPacket(from + 1e-3))!;
    if (Math.abs(start.timestamp - from) > 1e-3) throw new Error('A próbafájlban itt nincs kulcskocka.');
    for await (const p of sink.packets(start)) {
      if (p.timestamp > to - 1e-3) break;
      yield { data: this.rewrite(p.data), type: p.type, timestamp: p.timestamp, duration: p.duration };
    }
  }
}

async function render(source: string, other: string, segments: Segment[]) {
  const media = new Map([['a', await load(source)]]);
  const track = media.get('a')!.video;
  const config = (await track.getDecoderConfig())!;
  const alternative = await load(other);
  const headers = [config.description!, (await alternative.video.getDecoderConfig())!.description!].map(bytes);
  const codec = (await track.getCodec()) as keyof typeof SECOND;
  const merge = codec === 'hevc' ? mergeHevc(headers[0], headers[1]) : mergeAvc(parseAvcConfig(headers[0]), parseAvcConfig(headers[1]));
  const coder = new FileCoder(alternative, merge.rewrite);
  const plan = await planSmart(segments, media);

  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const video = new EncodedVideoPacketSource(codec);
  output.addVideoTrack(video);
  await output.start();
  const times: number[] = [];
  let meta: EncodedVideoChunkMetadata | undefined = { decoderConfig: { ...config, description: merge.description } };
  for await (const packet of smartPackets(plan, media, coder)) {
    times.push(packet.timestamp);
    await video.add(packet, meta);
    meta = undefined;
  }
  await output.finalize();
  const file = join(mkdtempSync(join(tmpdir(), 'cutkit-')), 'out.mp4');
  writeFileSync(file, new Uint8Array(output.target.buffer!));
  return { codec, plan, file, times: times.sort((a, b) => a - b) };
}

const shape = (parts: SmartPart[]) => parts.map((p) => `${p.kind} ${Math.round(p.from * 30)}`);

describe('okos mentés terve', () => {
  const plan = async (...segments: Segment[]) => planSmart(segments, new Map([['a', await load('okos-eredeti.mp4')]]));

  it('kulcskockán kezdve nincs mit újrakódolni', async () => {
    expect(shape((await plan(seg(30, 60))).parts)).toEqual(['copy 30']);
  });
  it('a szakasz elejét kódolja újra az első kulcskockáig', async () => {
    expect(shape((await plan(seg(10, 60))).parts)).toEqual(['encode 10', 'copy 30']);
  });
  it('a végét is, ha a B-kockák miatt nem lehet pont ott megállni', async () => {
    expect(shape((await plan(seg(10, 75))).parts)).toEqual(['encode 10', 'copy 30', 'encode 60']);
  });
  it('nyílt GOP-ú HEVC: a kulcskocka elé eső kockák sem maradnak ki', async () => {
    const hevc = async (...segments: Segment[]) => shape((await planSmart(segments, new Map([['a', await load('okos-hevc.mp4')]]))).parts);
    // A 60-as kulcskocka után tárolt 57-59. kocka a másolt részhez és a végéhez is hozzátartozik.
    const [head, copy, tail] = await hevc(seg(10, 75));
    expect([head, copy]).toEqual(['encode 10', 'copy 30']);
    expect(Number(tail.replace('encode ', ''))).toBeLessThan(60);
    expect(await hevc(seg(60, 120))).toEqual(['copy 60']);
    // 30-tól 60-ig sincs tiszta vég: az utolsó kockák a 60-as kulcskocka után jönnek.
    expect(await hevc(seg(30, 60))).toEqual(['encode 30']);
  });
  it('ha a kép csak a hang után kezdődik, nem tervez üres részt az elejére', async () => {
    // A mintavideó képe 1 mp-cel későbbre tolva, mint amikor a telefon előbb indítja a hangot.
    const source = await load('okos-eredeti.mp4');
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const video = new EncodedVideoPacketSource('avc');
    output.addVideoTrack(video);
    await output.start();
    let meta: EncodedVideoChunkMetadata | undefined = { decoderConfig: (await source.video.getDecoderConfig())! };
    for await (const p of new EncodedPacketSink(source.video).packets()) {
      await video.add(p.clone({ timestamp: p.timestamp + 1 }), meta);
      meta = undefined;
    }
    await output.finalize();
    const late = await openMedia(new Blob([output.target.buffer!]));
    const { parts } = await planSmart([seg(0, 100)], new Map([['a', late]]));
    expect(shape(parts)).toEqual(['copy 30', 'encode 90']);
  });
  it('az eltérő formátumú intrót hozzáigazítja, a felvétel többi része érintetlen marad', async () => {
    const media = new Map([['a', await load('okos-eredeti.mp4')], ['i', await load('intro.mp4')]]);
    const intro: Segment = { sourceId: 'i', in: 0, out: 1.2, muted: false, fixed: 'intro' };
    const result = await planSmart([intro, seg(30, 60), { ...intro, fixed: 'outro' }], media);
    expect(result.main).toBe('a');
    expect(result.parts.map((p) => [p.sourceId, p.kind, p.kind === 'encode' && p.convert])).toEqual([['i', 'encode', true], ['a', 'copy', false], ['i', 'encode', true]]);
    expect(result.parts[1].outStart).toBeCloseTo(1.2);
    expect(result.duration).toBeCloseTo(3.4);
    // Ha az intró a hosszabb, akkor is a felvétel számít.
    expect((await planSmart([intro, seg(30, 60)], media)).main).toBe('a');
  });
  it('a felgyorsított részt egészben, a környezetét csak a következő kulcskockáig', async () => {
    const fast = { ...seg(30, 90), speed: 2, muted: true };
    const { parts, duration } = await plan(seg(0, 30), fast, seg(90, 120));
    expect(shape(parts)).toEqual(['copy 0', 'encode 30', 'copy 90']);
    expect(parts.map((p) => p.outStart * 30)).toEqual([0, 30, 60].map((v) => expect.closeTo(v)));
    expect(duration).toBeCloseTo(3);
  });
  it('kulcskocka nélküli rövid darabot egészben', async () => {
    const { parts, duration } = await plan(seg(5, 20), seg(35, 45));
    expect(shape(parts)).toEqual(['encode 5', 'encode 35']);
    expect(duration).toBeCloseTo(25 / 30);
  });
});

it('a kocka közepére eső vágás a kocka elejére kerül, a végek a helyükön maradnak', async () => {
  const media = new Map([['a', await load('okos-eredeti.mp4')]]);
  const [first, second, whole] = await snapSegments([seg(0, 40.6), seg(40.6, 80.03), seg(0, 120)], media);
  expect([first.in, first.out * 30, second.in * 30, second.out * 30].map((x) => Math.round(x * 1000) / 1000)).toEqual([0, 40, 40, 80]);
  expect(first.out).toBe(second.in);
  expect(whole.out).toBeCloseTo(4, 2);
});

describe.skipIf(!hasFfmpeg)('okos mentés: képkockára pontos, és bitre azonos', () => {
  const usual = [[10, 75], [80, 88], [95, 120], [30, 45], [5, 30]];
  const cases: { source: string; other: string; wanted: number[][]; untouched: [number, number] }[] = [
    { source: 'okos-eredeti.mp4', other: 'okos-cabac.mp4', wanted: usual, untouched: [30, 60] },
    { source: 'okos-eredeti.mp4', other: 'okos-cavlc.mp4', wanted: usual, untouched: [30, 60] },
    // Nyílt GOP-ú (CRA) HEVC felvétel, eltérő blokkméretű és eszközkészletű kódolókkal. Az első csupa
    // kulcskocka, a másodikban ötkockánként van egy, ezért ott a vágások is ötös határra esnek. A végén egy
    // korábbi rész következik egy későbbi után: itt számít, hogy a kulcskocka új képsorozatot kezd-e.
    { source: 'okos-hevc.mp4', other: 'okos-hevc-16.mp4', wanted: [...usual, [33, 101], [0, 90]], untouched: [30, 55] },
    { source: 'okos-hevc.mp4', other: 'okos-hevc-32.mp4', wanted: [[35, 120], [80, 90], [5, 20], [60, 120], [30, 120]], untouched: [60, 120] },
  ];
  for (const { source, other, wanted, untouched } of cases) {
    it(`${source} + ${other}`, async () => {
      const { codec, file, times } = await render(source, other, wanted.map(([a, b]) => seg(a, b)));
      const frames = wanted.flatMap(([a, b]) => Array.from({ length: b - a }, (_, i) => a + i));
      times.forEach((t, i) => expect(t).toBeCloseTo(i / 30, 3));

      const original = hashes(path(source));
      const alternative = hashes(path(other));
      const got = hashes(file);
      expect(got).toHaveLength(frames.length);
      got.forEach((hash, i) => expect([original[frames[i]], alternative[frames[i]]]).toContain(hash));
      // A kulcskockák közti részek érintetlenek.
      for (let f = untouched[0]; f < untouched[1]; f++) expect(got[f - wanted[0][0]]).toBe(original[f]);

      if (hasSecond(codec)) {
        // Második, független dekódoló: H.264-nél itt derült ki, hogy két külön SPS-nél kockák vesznének el.
        // (Az OpenH264 a B-kockákat az ffmpegtől kissé eltérően számolja, ezért önmagához mérjük.)
        const [first, second, joined] = await Promise.all([path(source), path(other), file].map((f) => secondDecoder(f, codec)));
        expect(joined).toHaveLength(frames.length);
        joined.forEach((hash, i) => expect([first[frames[i]], second[frames[i]]]).toContain(hash));
      }
    });
  }
});

it('HEVC kódolónevek: ugyanaz a profil, a képmérethez elég szinttel', () => {
  expect(hevcNames('hvc1.1.6.L60.90', 3840, 2160, 30)).toEqual(['hvc1.1.6.L60.90', 'hvc1.1.6.L153.B0']);
  expect(hevcNames('hev1.2.4.H156.B0', 3840, 2160, 60)[1]).toBe('hvc1.2.4.H156.B0');
});

it('bitműveletek: eltolt másolás és védőbájtok', () => {
  const source = Uint8Array.from({ length: 40 }, (_, i) => (i % 7 < 3 ? 0 : i * 37));
  for (const [lead, from, to] of [[0, 0, 320], [3, 0, 317], [5, 13, 200], [1, 7, 9], [7, 64, 131]]) {
    const w = new BitWriter(4);
    w.bits(0, lead);
    w.copy(source, from, to);
    const r = new BitReader(w.result());
    r.bits(lead);
    const s = new BitReader(source);
    s.position = from;
    for (let i = from; i < to; i++) expect(r.bit()).toBe(s.bit());
  }
  expect([...unescape(escape(source))]).toEqual([...source]);
  expect([...escape(Uint8Array.of(0, 0, 1, 0, 0))]).toEqual([0, 0, 3, 1, 0, 0, 3]);
  for (const value of [0, 1, 2, 7, 254, 255, 70000]) {
    const w = new BitWriter();
    w.golomb(value);
    expect(new BitReader(w.result()).golomb()).toBe(value);
  }
});
