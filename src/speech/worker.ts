import * as ort from 'onnxruntime-web/wasm';
import { placedLength, renderPcm, soundDuration, type PlacedSegment } from '../audio/pcm';
import { RATE } from '../audio/loudness';
import { findSilences, silenceMeter } from '../audio/silence';
import { openSource, type SourceFile } from '../media/open';
import { snapWords, toLines, type Line } from './lines';
import { loadModel } from './model';
import { Recognizer, SPEECH_RATE, toWords, type Word } from './recognizer';
import { Thirds, chunks } from './sound';

export interface CaptionJob {
  sound: PlacedSegment[];
  files: ({ id: string } & SourceFile)[];
}
export type CaptionStep = 'download' | 'prepare' | 'write';
export type CaptionMessage =
  | { type: 'step'; step: CaptionStep; ratio: number }
  | { type: 'done'; lines: Line[] }
  | { type: 'error'; message: string };

const send = (message: CaptionMessage) => self.postMessage(message);
let last = 0;
const progress = (step: CaptionStep, ratio: number) => {
  const now = performance.now();
  if (now - last < 100 && ratio < 1) return;
  last = now;
  send({ type: 'step', step, ratio });
};

/** A részlet hangja 16 kHz-en, egy csatornán, és benne a szünetek. */
async function listen({ sound, files }: CaptionJob) {
  const media = new Map(await Promise.all(files.map(async ({ id, ...source }) => [id, await openSource(source)] as const)));
  const audible = sound.filter((s) => !s.muted && media.get(s.sourceId)!.audio);
  for (const { sourceId } of audible) {
    if (!(await media.get(sourceId)!.audio!.canDecode())) throw new Error('A videó hangját ez a böngésző nem tudja feldolgozni.');
  }
  const meter = silenceMeter();
  const thirds = new Thirds();
  const parts: Float32Array[] = [];
  for await (const block of renderPcm(sound, media, RATE)) {
    meter.add(block);
    parts.push(thirds.push(block));
  }
  parts.push(thirds.flush());
  const speech = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    speech.set(part, at);
    at += part.length;
  }
  media.forEach(({ input }) => input.dispose());
  return { speech, silences: findSilences(meter.energies, (t) => audible.some((s) => t >= s.outStart && t < s.outStart + placedLength(s))) };
}

self.onmessage = async ({ data }: MessageEvent<CaptionJob>) => {
  try {
    const { speech, silences } = await listen(data);
    // Megszakításkor a teljes szál leáll, ezért itt nincs mit külön leállítani; a félkész letöltés megmarad.
    const files = await loadModel((ratio) => progress('download', ratio), new AbortController().signal);
    send({ type: 'step', step: 'prepare', ratio: 0 });
    const recognizer = await Recognizer.load(ort, files);
    const total = soundDuration(data.sound);
    const words: Word[] = [];
    send({ type: 'step', step: 'write', ratio: 0 });
    for (const { from, to } of chunks(total, silences)) {
      const tokens = await recognizer.transcribe(speech.subarray(Math.round(from * SPEECH_RATE), Math.round(to * SPEECH_RATE)));
      words.push(...toWords(tokens, from));
      send({ type: 'step', step: 'write', ratio: to / total });
    }
    send({ type: 'done', lines: toLines(snapWords(words, silences), total) });
  } catch (error) {
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    send({
      type: 'error',
      message: full ? 'Nincs elég hely a beszédfelismerőnek: kb. 700 MB kell hozzá. Szabadíts fel tárhelyet, és próbáld újra.'
        : error instanceof Error ? error.message : String(error),
    });
  }
};
