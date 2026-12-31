import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferTarget, EncodedPacketSink, EncodedVideoPacketSource, Mp4OutputFormat, Output, type InputVideoTrack } from 'mediabunny';
import { describe, expect, it } from 'vitest';
import { mergeAvc, parseAvcConfig } from '../src/bitstream/avc';
import { BitReader, BitWriter, escape, unescape } from '../src/bitstream/bits';
import { planSmart, smartPackets, type CodedFrame, type FrameCoder, type SmartPart } from '../src/export/smart';
import { snapSegments } from '../src/export/snap';
import { openMedia, type OpenMedia } from '../src/media/open';
import type { Segment } from '../src/model/types';

const path = (name: string) => join(import.meta.dirname, 'fixtures', name);
const load = (name: string) => openMedia(new Blob([readFileSync(path(name))]));
const bytes = (x: AllowSharedBufferSource) => (ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(x));
const seg = (from: number, to: number): Segment => ({ sourceId: 'a', in: from / 30, out: to / 30, muted: false });

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const hasOpenH264 = spawnSync('gst-inspect-1.0', ['openh264dec']).status === 0;
/** Kockánkénti ellenőrzőösszeg: két kocka csak akkor egyezik, ha minden képpontja azonos. */
const hashes = (file: string) => execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-map', '0:v', '-fps_mode', 'passthrough', '-f', 'framemd5', '-'], { encoding: 'utf8' })
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop()!.trim());

const openH264 = (file: string) => {
  const raw = join(mkdtempSync(join(tmpdir(), 'cutkit-')), 'out.yuv');
  execFileSync('gst-launch-1.0', ['-q', 'filesrc', `location=${file}`, '!', 'qtdemux', '!', 'h264parse', '!', 'openh264dec', '!', 'filesink', `location=${raw}`]);
  const data = readFileSync(raw);
  const size = (160 * 96 * 3) / 2;
  return Array.from({ length: data.length / size }, (_, i) => createHash('md5').update(data.subarray(i * size, (i + 1) * size)).digest('hex'));
};

/** Böngésző híján az „újrakódolt” kockák egy másik beállítással készült, előre elkészített fájlból jönnek. */
class FileCoder implements FrameCoder {
  used: number[] = [];
  constructor(private readonly media: OpenMedia, private readonly rewrite: (data: Uint8Array) => Uint8Array) {}
  async *encode(_: InputVideoTrack, from: number, to: number): AsyncGenerator<CodedFrame> {
    const sink = new EncodedPacketSink(this.media.video);
    const start = (await sink.getKeyPacket(from + 1e-3))!;
    if (Math.abs(start.timestamp - from) > 1e-3) throw new Error('A próbafájlban itt nincs kulcskocka.');
    for await (const p of sink.packets(start)) {
      if (p.timestamp > to - 1e-3) break;
      this.used.push(Math.round(p.timestamp * 30));
      yield { data: this.rewrite(p.data), type: p.type, timestamp: p.timestamp, duration: p.duration };
    }
  }
}

async function render(other: string, segments: Segment[]) {
  const media = new Map([['a', await load('okos-eredeti.mp4')]]);
  const track = media.get('a')!.video;
  const config = (await track.getDecoderConfig())!;
  const alternative = await load(other);
  const merge = mergeAvc(parseAvcConfig(bytes(config.description!)), parseAvcConfig(bytes((await alternative.video.getDecoderConfig())!.description!)));
  const coder = new FileCoder(alternative, merge.rewrite);
  const plan = await planSmart(segments, media);

  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const video = new EncodedVideoPacketSource('avc');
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
  return { plan, file, times: times.sort((a, b) => a - b), recoded: new Set(coder.used) };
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
  for (const other of ['okos-cabac.mp4', 'okos-cavlc.mp4']) {
    it(other, async () => {
      const wanted = [[10, 75], [80, 88], [95, 120], [5, 30]] as const;
      const { file, times, recoded } = await render(other, wanted.map(([a, b]) => seg(a, b)));
      const frames = wanted.flatMap(([a, b]) => Array.from({ length: b - a }, (_, i) => a + i));
      times.forEach((t, i) => expect(t).toBeCloseTo(i / 30, 3));

      const original = hashes(path('okos-eredeti.mp4'));
      const alternative = hashes(path(other));
      const got = hashes(file);
      expect(got).toHaveLength(frames.length);
      got.forEach((hash, i) => expect([original[frames[i]], alternative[frames[i]]]).toContain(hash));
      // A kulcskockák közti teljes részek érintetlenek.
      for (let f = 30; f < 60; f++) expect(got[f - 10]).toBe(original[f]);
      expect(recoded.has(45)).toBe(false);

      if (hasOpenH264) {
        // Második, független dekódoló: itt derült ki, hogy két külön SPS-nél kockák vesznének el.
        // (A B-kockákat az ffmpegtől kissé eltérően számolja, ezért önmagához mérjük.)
        const [first, second, joined] = [path('okos-eredeti.mp4'), path(other), file].map(openH264);
        expect(joined).toHaveLength(frames.length);
        joined.forEach((hash, i) => expect([first[frames[i]], second[frames[i]]]).toContain(hash));
      }
    });
  }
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
