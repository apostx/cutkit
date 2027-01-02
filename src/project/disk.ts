import { isPhone } from '../device';

/**
 * A böngésző saját fájltára. Privát ablakban, és egyes alkalmazások beépített böngészőjében a kérése hibával áll meg,
 * vagy nincs is ilyen: ott null, és minden a memóriában készül.
 */
let known: Promise<FileSystemDirectoryHandle | null> | null = null;
export const ownFolder = (): Promise<FileSystemDirectoryHandle | null> => (known ??= (async () => {
  try {
    return await navigator.storage.getDirectory();
  } catch {
    return null;
  }
})());

/** Ennyi hely van még, bájtban; végtelen, ha a böngésző nem árulja el (a Safari a 17-es előtt ilyen). */
export async function roomLeft(): Promise<number> {
  try {
    const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
    return Math.max(0, quota - usage);
  } catch {
    return Infinity;
  }
}

/** Ahol nem is érdemes elkezdeni: a letöltött modellnek és a felvételnek mindenképp tárhely kell. */
export async function neededFolder(): Promise<FileSystemDirectoryHandle> {
  const folder = await ownFolder();
  if (!folder) throw new Error('Ehhez a böngésző tárhelye kell, és az privát ablakban nem elérhető. Nyisd meg az oldalt rendes ablakban.');
  return folder;
}

/** Tárhely nélkül ekkora videó készíthető el biztonsággal a memóriában. */
export const MEMORY_ROOM = typeof matchMedia !== 'undefined' && isPhone() ? 400e6 : 1.2e9;
