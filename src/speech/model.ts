import type { ModelFiles } from './recognizer';

/**
 * NVIDIA Parakeet TDT 0.6b v3 (CC BY 4.0), ONNX-változat: istupakov.
 * Rögzített kiadás és ujjlenyomatok: ha a túloldalon bármi megváltozna, nem futtatjuk.
 */
const SOURCE = 'https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e/';
export interface Part {
  name: string;
  size: number;
  sha256: string;
}
const PARTS: Record<'features' | 'vocabulary' | 'decoder' | 'encoder', Part> = {
  features: { name: 'nemo128.onnx', size: 138_778, sha256: '52a876971ab68a567d3654ae5790234601146ca2808381204e00fdc5b99a3c07' },
  vocabulary: { name: 'vocab.txt', size: 93_939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
  decoder: { name: 'decoder_joint-model.int8.onnx', size: 23_543_873, sha256: '4a4a463225c6fb65618ce2d26b4a38e825a372a170b7dcbc1cd23a3e6d6dc5b0' },
  encoder: { name: 'encoder-model.int8.onnx', size: 636_386_400, sha256: '9aae7296cc0207f48dab8f983a8a359ec21cf7bdc224d0e70af1a817681cc441' },
};
export const MODEL_BYTES = Object.values(PARTS).reduce((sum, p) => sum + p.size, 0);
const FOLDER = 'beszedfelismero-1';

const folder = async (create: boolean) => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create });

const sizeOf = async (dir: FileSystemDirectoryHandle, name: string) => {
  try {
    return (await (await dir.getFileHandle(name)).getFile()).size;
  } catch {
    return 0;
  }
};

/** Ellenőrzött-e a letöltött fájl? Ezt egy mellé tett üres jelzőfájl mutatja. */
const isReady = async (dir: FileSystemDirectoryHandle, { name, size }: Part) =>
  (await sizeOf(dir, name)) === size && dir.getFileHandle(`${name}.kesz`).then(() => true, () => false);

/** Megvan-e már a teljes modell ezen a gépen? */
export async function hasModel(): Promise<boolean> {
  try {
    const dir = await folder(false);
    for (const part of Object.values(PARTS)) if (!(await isReady(dir, part))) return false;
    return true;
  } catch {
    return false;
  }
}

export async function removeModel() {
  await (await navigator.storage.getDirectory()).removeEntry(FOLDER, { recursive: true }).catch(() => {});
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    reject(signal.reason);
  }, { once: true });
});

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Egy fájl letöltése; ha megszakad, onnan folytatja, ahol tartott, akár egy későbbi megnyitáskor is. */
async function download(dir: FileSystemDirectoryHandle, part: Part, onBytes: (bytes: number) => void, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const draft = await (await dir.getFileHandle(part.name, { create: true })).createSyncAccessHandle();
  try {
    if (draft.getSize() > part.size) draft.truncate(0);
    let failures = 0;
    while (draft.getSize() < part.size) {
      const at = draft.getSize();
      onBytes(at);
      try {
        const response = await fetch(SOURCE + part.name, { signal, ...(at > 0 && { headers: { Range: `bytes=${at}-` } }) });
        if (response.status === 429 || response.status >= 500) throw new Error(`A letöltőoldal túlterhelt (${response.status}).`);
        if (!response.ok || !response.body) throw Object.assign(new Error(`A beszédfelismerő most nem tölthető le (${response.status}).`), { final: true });
        // Ha a szerver a folytatás helyett elölről küldi, mi is elölről kezdjük.
        let position = response.status === 206 ? at : 0;
        draft.truncate(position);
        for (const reader = response.body.getReader(); ;) {
          const { done, value } = await reader.read();
          if (done) break;
          draft.write(value, { at: position });
          position += value.length;
          failures = 0;
          onBytes(position);
        }
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof DOMException && error.name === 'QuotaExceededError') throw error;
        if ((error as { final?: boolean }).final || ++failures > 5) {
          throw error instanceof TypeError ? new Error('Megszakadt a letöltés. Nézd meg az internetet, és indítsd újra: onnan folytatja, ahol tartott.') : error;
        }
        await wait(1000 * 2 ** failures, signal);
      }
    }
    const data = new Uint8Array(part.size);
    draft.read(data, { at: 0 });
    if (hex(await crypto.subtle.digest('SHA-256', data)) !== part.sha256) {
      draft.truncate(0);
      throw new Error('A letöltött beszédfelismerő sérült. Indítsd újra a letöltést.');
    }
    draft.flush();
    await dir.getFileHandle(`${part.name}.kesz`, { create: true });
    return data;
  } finally {
    draft.close();
  }
}

/** A modell fájljai; ami hiányzik, azt letölti. Munkaszálban kell futnia. */
export async function loadModel(onDownload: (ratio: number) => void, signal: AbortSignal): Promise<ModelFiles> {
  const dir = await folder(true);
  // Kérjük a böngészőt, hogy helyszűkében se dobja ki; ha nem engedi, attól még működik.
  await navigator.storage.persist?.().catch(() => false);
  const files = {} as Record<keyof typeof PARTS, Uint8Array<ArrayBuffer>>;
  let before = 0;
  for (const [key, part] of Object.entries(PARTS) as [keyof typeof PARTS, Part][]) {
    if (await isReady(dir, part)) {
      files[key] = new Uint8Array(await (await (await dir.getFileHandle(part.name)).getFile()).arrayBuffer());
    } else {
      const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
      if (part.size - (await sizeOf(dir, part.name)) > quota - usage) throw new DOMException('Kevés a hely', 'QuotaExceededError');
      files[key] = await download(dir, part, (bytes) => onDownload((before + bytes) / MODEL_BYTES), signal);
    }
    before += part.size;
    onDownload(before / MODEL_BYTES);
  }
  return { ...files, vocabulary: new TextDecoder().decode(files.vocabulary) };
}
