import { probe } from '../media/probe';
import type { Project } from '../model/project';
import { newId } from '../model/timeline';
import type { Music, Source } from '../model/types';
import type { StyleItem } from './store';

/** A mostani videó stílusa, hogy a következő is ugyanígy nézzen ki. */
export function styleOf({ logo, music, titleColors }: Project, sources: ReadonlyMap<string, Source>, auto: boolean): StyleItem {
  const image = logo && sources.get(logo.mediaId);
  return {
    kind: 'style', auto, titleColors,
    logo: logo && image ? { file: image.file, place: logo.place, size: logo.size, opacity: logo.opacity } : null,
    music: music && { file: music.file, name: music.name, volume: music.volume, duration: music.duration, loudness: music.loudness },
  };
}

/** A stílus egy videóhoz: amit a projekten változtat, és a hozzá kellő fájl. Ami a stílusban nincs, ahhoz nem nyúl. */
export async function applyStyle({ logo, music, titleColors }: StyleItem): Promise<{ edits: Partial<Project>; media: Source[] }> {
  const image = logo && await probe(logo.file);
  return {
    edits: {
      titleColors,
      ...(logo && image && { logo: { mediaId: image.id, place: logo.place, size: logo.size, opacity: logo.opacity } }),
      ...(music && { music: { ...music, id: newId() } satisfies Music }),
    },
    media: image ? [image] : [],
  };
}

/** Mit tartalmaz, emberi nyelven. */
export const describeStyle = ({ logo, music, titleColors }: Pick<StyleItem, 'logo' | 'music' | 'titleColors'>): string =>
  [logo && 'logó', music && `zene (${music.name})`, Object.keys(titleColors).length > 0 && 'a címek színe'].filter(Boolean).join(', ');
