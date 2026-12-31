import { StreamTarget, type StreamTargetChunk } from 'mediabunny';
import { openMedia } from '../media/open';
import type { Destination, ExportJob, WorkerMessage } from './client';
import { runExport } from './run';

const send = (message: WorkerMessage) => self.postMessage(message);
const abort = new AbortController();

self.onmessage = ({ data }: MessageEvent<ExportJob | 'cancel'>) => {
  if (data === 'cancel') abort.abort();
  else void start(data);
};

interface OpenDestination {
  writable: WritableStream<StreamTargetChunk>;
  /** Csak ez véglegesíti a fájlt. A stream lezárása nem, mert megszakításkor is lezárul. */
  commit(): Promise<void>;
  discard(): Promise<void>;
}

/** A kimenet folyamatosan a lemezre megy, sosem áll össze a memóriában. */
async function openDestination(destination: Destination): Promise<OpenDestination> {
  if (destination.kind === 'file') {
    // A böngésző előbb átmeneti fájlba ír, így elvetéskor a régi fájl érintetlen marad.
    const stream = await destination.handle.createWritable();
    return {
      writable: new WritableStream({ write: (chunk) => stream.write(chunk) }),
      commit: () => stream.close(),
      discard: () => stream.abort().catch(() => {}),
    };
  }
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle(destination.name, { create: true });
  const access = await handle.createSyncAccessHandle();
  access.truncate(0);
  return {
    writable: new WritableStream({
      write: ({ data, position }) => {
        access.write(data, { at: position });
      },
    }),
    commit: async () => {
      access.flush();
      access.close();
    },
    discard: async () => {
      access.close();
      await root.removeEntry(destination.name).catch(() => {});
    },
  };
}

async function start(job: ExportJob) {
  let destination: OpenDestination | null = null;
  try {
    const media = new Map(await Promise.all(job.files.map(async ({ id, file }) => [id, await openMedia(file)] as const)));
    destination = await openDestination(job.destination);
    let last = 0;
    await runExport({
      segments: job.segments,
      media,
      target: new StreamTarget(destination.writable, { chunked: true }),
      precise: job.precise,
      signal: abort.signal,
      onProgress: (done, total) => {
        const now = performance.now();
        if (now - last < 100) return;
        last = now;
        send({ type: 'progress', done, total });
      },
    });
    await destination.commit();
    send({ type: 'done' });
  } catch (error) {
    await destination?.discard();
    send({ type: 'error', message: explain(error) });
  }
}

function explain(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'Elfogyott a hely az eszközön. Szabadíts fel tárhelyet, vagy ments kisebb felbontásban.';
  }
  if (error instanceof DOMException && error.name === 'NotReadableError') {
    return 'Az eredeti videó már nem olvasható. Lehet, hogy átnevezted vagy áthelyezted; hozd be újra.';
  }
  return error instanceof Error ? error.message : String(error);
}
