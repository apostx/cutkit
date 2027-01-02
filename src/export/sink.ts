import type { StreamTargetChunk } from 'mediabunny';
import { madeName } from '../project/store';
import { ownFolder } from '../project/disk';
import { storeMade } from './client';
import { MemoryFile } from './memory';

/** Ahová egy itt készülő felvétel íródik. */
export interface Sink {
  write(chunk: StreamTargetChunk): Promise<void> | void;
  finish(): Promise<Blob>;
  discard(): Promise<void>;
}

/**
 * Egy itt készülő felvétel helye a böngésző tárában, hogy a vágás folytatásakor is meglegyen. A Safari a 26-os előtt a fő
 * szálról nem tud oda írni: ott a memóriában készül, és a végén egy munkaszál teszi el. Privát ablakban csak a memóriában van.
 */
export async function madeSink(id: string): Promise<Sink> {
  const folder = await ownFolder();
  if (folder && 'createWritable' in FileSystemFileHandle.prototype) {
    const handle = await folder.getFileHandle(madeName(id), { create: true });
    const disk = await handle.createWritable();
    return {
      write: ({ data, position }) => disk.write({ type: 'write', data, position }),
      finish: async () => {
        await disk.close();
        return handle.getFile();
      },
      discard: async () => {
        await disk.abort().catch(() => {});
        await folder.removeEntry(madeName(id)).catch(() => {});
      },
    };
  }
  const memory = new MemoryFile();
  return {
    write: (chunk) => memory.write(chunk),
    finish: async () => {
      const blob = memory.blob('video/mp4');
      if (folder) await storeMade(madeName(id), blob).catch(() => {}); // enélkül is használható, csak folytatáskor hiányzik
      return blob;
    },
    discard: async () => {},
  };
}
