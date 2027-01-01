import * as ort from 'onnxruntime-web/wasm';
import { placedLength, soundDuration, type PlacedSegment } from '../audio/pcm';
import { renderPcm } from '../audio/render';
import { RATE } from '../audio/loudness';
import { findSilences, silenceMeter } from '../audio/silence';
import { openSource, type SourceFile } from '../media/open';
import { addHums, type HeardWord } from './hums';
import { snapWords } from './lines';
import { loadModel } from './model';
import { Recognizer, SPEECH_RATE, toWords } from './recognizer';
import { Thirds, chunks } from './sound';

export interface TranscribeJob {
  type: 'transcribe';
  sound: PlacedSegment[];
  files: ({ id: string } & SourceFile)[];
}
/** Letöltés előre, vagy egy részlet leírása a már letöltött modellel. */
export type SpeechRequest = { type: 'download' } | TranscribeJob;
/** Egy leírt részlet: az összes [from, to) közti szó. */
export interface SpeechPart {
  words: HeardWord[];
  from: number;
  to: number;
  total: number;
}
export type SpeechMessage =
  /** Letöltés állapota. */
  | { type: 'step'; ratio: number }
  | ({ type: 'part' } & SpeechPart)
  | { type: 'done' }
  | { type: 'downloaded' }
  | { type: 'error'; message: string };

const send = (message: SpeechMessage) => self.postMessage(message);
let last = 0;
const progress = (ratio: number) => {
  const now = performance.now();
  if (now - last < 100 && ratio < 1) return;
  last = now;
  send({ type: 'step', ratio });
};

/** A részlet hangja 16 kHz-en, egy csatornán, és benne a szünetek. */
async function listen({ sound, files }: TranscribeJob) {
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

self.onmessage = async ({ data }: MessageEvent<SpeechRequest>) => {
  try {
    if (data.type === 'download') {
      await loadModel(progress, new AbortController().signal);
      return send({ type: 'downloaded' });
    }
    const { speech, silences } = await listen(data);
    // Megszakításkor a teljes szál leáll, ezért itt nincs mit külön leállítani; a félkész letöltés megmarad.
    const files = await loadModel(() => {}, new AbortController().signal);
    const recognizer = await Recognizer.load(ort, files);
    const total = soundDuration(data.sound);
    for (const { from, to } of chunks(total, silences)) {
      const part = speech.subarray(Math.round(from * SPEECH_RATE), Math.round(to * SPEECH_RATE));
      const heard = addHums(toWords(await recognizer.transcribe(part)), part).map((w) => ({ ...w, from: w.from + from, to: w.to + from }));
      const words = snapWords(heard, silences.filter((s) => s.to > from && s.from < to));
      send({ type: 'part', words, from, to, total });
    }
    send({ type: 'done' });
  } catch (error) {
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    send({
      type: 'error',
      message: full ? 'Nincs elég hely a beszédfelismerőnek: kb. 700 MB kell hozzá. Szabadíts fel tárhelyet, és próbáld újra.'
        : error instanceof Error ? error.message : String(error),
    });
  }
};
