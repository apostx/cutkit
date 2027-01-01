/** Egy letöltendő fájl, rögzített mérettel és ujjlenyomattal: ha a túloldalon bármi megváltozna, nem futtatjuk. */
export interface Part {
  name: string;
  /** Ha a szerveren máshol van, mint a neve. */
  path?: string;
  size: number;
  sha256: string;
}

export interface StoreOptions<K extends string> {
  /** A fájlok mappája a szerveren, rögzített kiadásra mutatva. */
  source: string;
  folder: string;
  parts: Record<K, Part>;
  /** Az üzenetekben, pl. „beszédfelismerő”. */
  name: string;
}

export interface Store<K extends string> {
  bytes: number;
  /** Megvan-e már minden része ezen a gépen? */
  has(): Promise<boolean>;
  remove(): Promise<void>;
  /** A fájlok; ami hiányzik, azt letölti. Munkaszálban kell futnia. */
  load(onDownload: (ratio: number) => void, signal: AbortSignal): Promise<Record<K, Uint8Array<ArrayBuffer>>>;
}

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

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    reject(signal.reason);
  }, { once: true });
});

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Egy fájl letöltése; ha megszakad, onnan folytatja, ahol tartott, akár egy későbbi megnyitáskor is. */
async function download(dir: FileSystemDirectoryHandle, part: Part, { source, name: what }: { source: string; name: string }, onBytes: (bytes: number) => void, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const draft = await (await dir.getFileHandle(part.name, { create: true })).createSyncAccessHandle();
  try {
    if (draft.getSize() > part.size) draft.truncate(0);
    let failures = 0;
    while (draft.getSize() < part.size) {
      const at = draft.getSize();
      onBytes(at);
      try {
        const response = await fetch(source + (part.path ?? part.name), { signal, ...(at > 0 && { headers: { Range: `bytes=${at}-` } }) });
        if (response.status === 429 || response.status >= 500) throw new Error(`A letöltőoldal túlterhelt (${response.status}).`);
        if (!response.ok || !response.body) throw Object.assign(new Error(`A ${what} most nem tölthető le (${response.status}).`), { final: true });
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
      throw new Error(`A letöltött ${what} sérült. Indítsd újra a letöltést.`);
    }
    draft.flush();
    await dir.getFileHandle(`${part.name}.kesz`, { create: true });
    return data;
  } finally {
    draft.close();
  }
}

export function createStore<K extends string>({ source, folder: path, parts, name }: StoreOptions<K>): Store<K> {
  const list = Object.entries(parts) as [K, Part][];
  const bytes = list.reduce((sum, [, p]) => sum + p.size, 0);
  const folder = async (create: boolean) => (await navigator.storage.getDirectory()).getDirectoryHandle(path, { create });
  return {
    bytes,
    async has() {
      try {
        const dir = await folder(false);
        for (const [, part] of list) if (!(await isReady(dir, part))) return false;
        return true;
      } catch {
        return false;
      }
    },
    async remove() {
      await (await navigator.storage.getDirectory()).removeEntry(path, { recursive: true }).catch(() => {});
    },
    async load(onDownload, signal) {
      const dir = await folder(true);
      // Kérjük a böngészőt, hogy helyszűkében se dobja ki; ha nem engedi, attól még működik.
      await navigator.storage.persist?.().catch(() => false);
      const files = {} as Record<K, Uint8Array<ArrayBuffer>>;
      let before = 0;
      for (const [key, part] of list) {
        if (await isReady(dir, part)) {
          files[key] = new Uint8Array(await (await (await dir.getFileHandle(part.name)).getFile()).arrayBuffer());
        } else {
          const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
          if (part.size - (await sizeOf(dir, part.name)) > quota - usage) throw new DOMException('Kevés a hely', 'QuotaExceededError');
          files[key] = await download(dir, part, { source, name }, (got) => onDownload((before + got) / bytes), signal);
        }
        before += part.size;
        onDownload(before / bytes);
      }
      return files;
    },
  };
}
