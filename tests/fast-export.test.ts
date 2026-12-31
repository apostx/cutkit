import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferTarget, EncodedPacketSink } from 'mediabunny';
import { describe, expect, it } from 'vitest';
import { planFast } from '../src/export/fastPlan';
import { runExport } from '../src/export/run';
import { openMedia } from '../src/media/open';
import type { Segment } from '../src/model/types';

// A mintavideók 100 kockásak (30 fps, 30 kockánként kulcskocka), és a kép szürkeárnyalata
// a kocka sorszáma: 20 + 2n. Így a kész fájlból visszaolvasható, pontosan mi maradt benne.
const fixture = (name: string) => new Blob([readFileSync(join(import.meta.dirname, 'fixtures', name))]);
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const seg = (sourceId: string, from: number, to: number, muted = false): Segment => ({ sourceId, in: from, out: to, muted });

async function run(names: Record<string, string>, segments: Segment[]) {
  const media = new Map(await Promise.all(
    Object.entries(names).map(async ([id, name]) => [id, await openMedia(fixture(name))] as const),
  ));
  const planned = await planFast(segments, media);
  if (!planned.ok) throw new Error(planned.reason);
  const target = new BufferTarget();
  await runExport({ segments, media, target, precise: null });
  const bytes = new Uint8Array(target.buffer!);

  const out = await openMedia(new Blob([bytes]));
  const videoTimes: number[] = [];
  for await (const p of new EncodedPacketSink(out.video).packets()) videoTimes.push(p.timestamp);
  videoTimes.sort((a, b) => a - b);
  const audioTimes: number[] = [];
  if (out.audio) for await (const p of new EncodedPacketSink(out.audio).packets()) audioTimes.push(p.timestamp);
  return { bytes, plan: planned.plan, videoTimes, audioTimes, out };
}

/** A kész videó kockáinak eredeti sorszáma, független dekódolóval visszaolvasva. */
function decodeFrames(bytes: Uint8Array): number[] {
  const file = join(mkdtempSync(join(tmpdir(), 'cutkit-')), 'out.mp4');
  writeFileSync(file, bytes);
  const args = ['-v', 'error', '-xerror', '-i', file, '-map', '0:v', '-fps_mode', 'passthrough', '-vf', 'format=gray,scale=1:1:flags=area', '-f', 'rawvideo', '-'];
  // A gray formátum teljes tartományú, a forrás korlátozott (16–235).
  return [...execFileSync('ffmpeg', args)].map((v) => Math.round(((v * 219) / 255 + 16 - 20) / 2));
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const gaps = (times: number[]) => times.slice(1).map((t, i) => t - times[i]);

describe('gyors mentés (újrakódolás nélkül)', () => {
  it('H.264 B-kockákkal: két megtartott rész hézag nélkül követi egymást', async () => {
    const { plan, videoTimes, audioTimes, bytes } = await run({ a: 'h264-aac.mp4' }, [seg('a', 0, 0.8), seg('a', 2.1, 3)]);
    expect(plan.audio).toBe('copy');
    expect(plan.runs[1].start).toBeCloseTo(2, 3);
    expect(plan.maxDrift).toBeLessThan(0.15);
    expect(videoTimes[0]).toBeCloseTo(0, 3);
    for (const gap of gaps(videoTimes)) expect(gap).toBeCloseTo(1 / 30, 3);
    for (const gap of gaps(audioTimes)) {
      expect(gap).toBeGreaterThan(0.015);
      expect(gap).toBeLessThan(0.045);
    }
    if (hasFfmpeg) {
      const frames = decodeFrames(bytes);
      const split = frames.indexOf(60);
      expect(frames.slice(0, split)).toEqual(range(0, split));
      expect(Math.abs(split - 24)).toBeLessThanOrEqual(4);
      expect(frames.slice(split)).toEqual(range(60, 60 + frames.length - split));
    }
  });

  it('kulcskockára eső vágásnál nincs eltérés', async () => {
    const { plan } = await run({ a: 'h264-aac.mp4' }, [seg('a', 1, 2)]);
    expect(plan.maxDrift).toBeLessThan(0.002);
  });

  it.skipIf(!hasFfmpeg)('nyílt GOP-os HEVC: a vágás utáni első kockák sem sérültek', async () => {
    const { bytes, videoTimes } = await run({ a: 'hevc-opengop.mp4' }, [seg('a', 0, 1), seg('a', 2.2, 3.2)]);
    const frames = decodeFrames(bytes);
    expect(frames).toHaveLength(videoTimes.length);
    const split = frames.findIndex((f) => f >= 60);
    expect(frames.slice(0, split)).toEqual(range(0, split));
    expect(frames.slice(split)).toEqual(range(60, 60 + frames.length - split));
  });

  it('VP9 + Opus WebM-ből is MP4 lesz', async () => {
    const { out, videoTimes } = await run({ a: 'vp9-opus.webm' }, [seg('a', 0, 1), seg('a', 2, 3)]);
    expect(await out.video.getCodec()).toBe('vp9');
    expect(videoTimes).toHaveLength(60);
  });

  it('ugyanaz a felvétel kétszer behozva összefűzhető, fordított sorrendben is', async () => {
    const { videoTimes } = await run({ a: 'h264-aac.mp4', b: 'h264-aac.mp4' }, [seg('b', 2, 3), seg('a', 0, 1)]);
    for (const gap of gaps(videoTimes)) expect(gap).toBeCloseTo(1 / 30, 3);
  });

  it('ha minden néma, nem kerül hangsáv a fájlba', async () => {
    const { out } = await run({ a: 'h264-aac.mp4' }, [seg('a', 0, 1, true)]);
    expect(out.audio).toBeNull();
  });

  it('némításnál a kép folyamatos marad, nem ugrik vissza kulcskockára', async () => {
    const { plan, videoTimes } = await run({ a: 'h264-aac.mp4' }, [seg('a', 0, 1.5, true), seg('a', 1.5, 3, true)]);
    expect(plan.runs).toHaveLength(1);
    expect(videoTimes).toHaveLength(90);
    const media = new Map([['a', await openMedia(fixture('h264-aac.mp4'))]]);
    const mixed = await planFast([seg('a', 0, 1.5), seg('a', 1.5, 3, true)], media);
    expect(mixed).toMatchObject({ ok: true, plan: { sound: [{ end: 1.5, outStart: 0 }, { start: 1.5, outStart: 1.5, muted: true }] } });
  });

  it('túl rövid kivágásnál nem ismétel meg semmit, hanem elutasít', async () => {
    const media = new Map([['a', await openMedia(fixture('h264-aac.mp4'))]]);
    const result = await planFast([seg('a', 0, 1.4), seg('a', 1.6, 3)], media);
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('megismétlődne') });
  });

  it('eltérő formátumú videóknál érthető okkal utasít el', async () => {
    const media = new Map([['a', await openMedia(fixture('h264-aac.mp4'))], ['b', await openMedia(fixture('vp9-opus.webm'))]]);
    const result = await planFast([seg('a', 0, 1), seg('b', 0, 1)], media);
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('eltérnek') });
  });

  it('részben némított videónál a hangot újra kell kódolni', async () => {
    const media = new Map([['a', await openMedia(fixture('h264-aac.mp4'))]]);
    const result = await planFast([seg('a', 0, 1), seg('a', 1, 2, true)], media);
    expect(result).toMatchObject({ ok: true, plan: { audio: 'encode' } });
  });
});
