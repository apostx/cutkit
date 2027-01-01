import { BUNDLE_TYPE } from './bundle';

/** Egy behozott fájl; ahol a böngésző tudja, ott egy tartós hivatkozással, amivel később is megnyitható. */
export interface PickedFile {
  file: File;
  handle?: FileSystemFileHandle;
}

/** A TypeScript könyvtárából még hiányzó, csak Chromiumban meglévő részek. */
interface PermissionHandle extends FileSystemFileHandle {
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
}
type OpenPicker = (options: unknown) => Promise<FileSystemFileHandle[]>;
type HandleItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };

const picker = () => (window as unknown as { showOpenFilePicker?: OpenPicker }).showOpenFilePicker;
export const canPickHandles = () => picker() !== undefined;

/** A rendszer fájlválasztója. Mégse esetén üres lista. */
export async function pickWithHandles({ photos = false, sounds = false, projects = false, multiple = true } = {}): Promise<PickedFile[]> {
  try {
    const handles = await picker()!.call(window, {
      multiple,
      types: [{
        description: photos ? 'Videók és képek' : 'Videók',
        accept: { 'video/*': ['.mp4', '.m4v', '.mov', '.webm', '.mkv'], ...(photos && { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'] }), ...(sounds && { 'audio/*': ['.mp3', '.m4a', '.wav', '.ogg', '.flac', '.webm'] }) },
      }, ...(projects ? [{ description: 'CutKit-projekt', accept: { [BUNDLE_TYPE]: ['.cutkit'] } }] : [])],
    });
    return await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
  } catch (error) {
    if ((error as DOMException).name === 'AbortError') return [];
    throw error;
  }
}

/** Behúzott fájlok. Az eseménykezelőben, azonnal kell hívni, mert utána a böngésző kiüríti a listát. */
export function droppedFiles(data: DataTransfer): Promise<PickedFile[]> {
  const items = [...data.items].filter((item) => item.kind === 'file') as HandleItem[];
  return Promise.all(items.map(async (item) => {
    const file = item.getAsFile()!;
    const handle = await item.getAsFileSystemHandle?.().catch(() => null);
    return handle?.kind === 'file' ? { file, handle: handle as FileSystemFileHandle } : { file };
  }));
}

/** Korábban behozott fájl újbóli megnyitása; ha kell, engedélyt kér. Null, ha már nincs meg. */
export async function reopen(handle: FileSystemFileHandle): Promise<File | null> {
  try {
    const h = handle as PermissionHandle;
    if ((await h.queryPermission({ mode: 'read' })) !== 'granted'
      && (await h.requestPermission({ mode: 'read' })) !== 'granted') return null;
    return await h.getFile();
  } catch {
    return null;
  }
}
