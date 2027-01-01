import type { Project } from '../model/project';
import { newId } from '../model/timeline';
import type { Source } from '../model/types';
import { toSaved, type SavedProject } from './store';

/**
 * Hordozható projektfájl: a vágás leírása, utána egymás mögött a hozzá tartozó fájlok. A nagy videók kimaradhatnak,
 * akkor megnyitáskor kell kiválasztani őket. A fájlokat nem olvassuk a memóriába, ezért több GB-os is lehet.
 */
const MAGIC = 'CUTKIT1\n';
export const BUNDLE_TYPE = 'application/x-cutkit';
export const isBundle = (file: { name: string }) => /\.cutkit$/i.test(file.name);

interface Header {
  project: SavedProject;
  files: { id: string; name: string; type: string; size: number }[];
}

/** Videó, ami nélkül is küldhető a projekt, mert a másik gépen kiválasztható. */
export const isFootage = (source: Source) => !source.still && !source.sound;

export function packProject(project: Project, sources: ReadonlyMap<string, Source>, time: number, withFootage: boolean, name: string): File {
  const packed = [
    ...[...sources.values()].filter((s) => withFootage || !isFootage(s)).map((s) => ({ id: s.id, file: s.file })),
    ...(project.music ? [{ id: project.music.id, file: project.music.file }] : []),
  ];
  const saved = toSaved('', project, sources, time);
  const header: Header = {
    project: { ...saved, sources: saved.sources.map(({ handle: _, ...rest }) => rest) },
    files: packed.map(({ id, file }) => ({ id, name: file.name, type: file.type, size: file.size })),
  };
  const text = new TextEncoder().encode(JSON.stringify(header));
  return new File([MAGIC, Uint32Array.of(text.length), text, ...packed.map(({ file }) => file)], `${name}.cutkit`, { type: BUNDLE_TYPE });
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Csak azt fogadjuk el, ami biztosan megnyitható: a fájl bárhonnan jöhet, és sérült is lehet. */
function check(header: Header, room: number) {
  const { project, files } = header;
  const ids = new Set(project.sources.map((s) => s.id));
  const clipsFine = project.clips.length > 0 && project.clips.every((c) => ids.has(c.sourceId) && isNumber(c.in) && isNumber(c.out) && c.out > c.in);
  const filesFine = files.every((f) => typeof f.id === 'string' && isNumber(f.size) && f.size >= 0) && files.reduce((sum, f) => sum + f.size, 0) <= room;
  if (!clipsFine || !filesFine) throw new Error('hibás tartalom');
}

/** A projekt új azonosítóval, hogy ne írjon felül egy itt már meglévőt. */
export async function unpackProject(bundle: File): Promise<{ project: SavedProject; files: Map<string, File> }> {
  try {
    const start = MAGIC.length + 4;
    if ((await bundle.slice(0, MAGIC.length).text()) !== MAGIC) throw new Error('más formátum');
    const length = new DataView(await bundle.slice(MAGIC.length, start).arrayBuffer()).getUint32(0, true);
    const header = JSON.parse(await bundle.slice(start, start + length).text()) as Header;
    let at = start + length;
    check(header, bundle.size - at);
    const files = new Map<string, File>();
    for (const { id, name, type, size } of header.files) {
      files.set(id, new File([bundle.slice(at, at + size, type)], String(name), { type: String(type) }));
      at += size;
    }
    return { project: { ...header.project, id: newId(), savedAt: Date.now() }, files };
  } catch {
    throw new Error('Ez a projektfájl sérült, vagy nem a CutKit készítette.');
  }
}
