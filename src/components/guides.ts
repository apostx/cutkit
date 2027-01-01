import type { SaveTab } from './SaveDialog';
import type { ToolId } from './tools';

export interface GuideView {
  time: number;
  total: number;
  clips: number;
  playing: boolean;
}

export interface GuideStep {
  title: string;
  text: string;
  /** Gombok: egy eszköz, vagy a mentés egyik füle. */
  actions?: { label: string; tool?: ToolId; save?: SaveTab }[];
  /** Ha teljesül, magától továbblép. */
  done?: (view: GuideView) => boolean;
}

export type GuideKind = 'tour' | 'youtube' | 'shorts';

/** A mintavideó három 4 másodperces jelenet: naplemente, vitorlás, bringás. A bemutatóban a középsőt vágjuk ki. */
export const GUIDES: Record<GuideKind, { name: string; steps: GuideStep[] }> = {
  tour: {
    name: 'Bemutató',
    steps: [
      { title: 'Állj oda, ahol vágnál', text: 'Húzd az idősávot, amíg a piros vonal 0:04-hez nem ér: itt váltanak a képek vitorlásra.', done: ({ time, playing }) => !playing && time > 3.4 && time < 4.7 },
      { title: 'Vágd ketté', text: 'Nyomd meg a Kettévágást. A videó két darab lesz.', done: ({ clips }) => clips > 1 },
      { title: 'A másik végén is', text: 'Húzd a vonalat 0:08-hoz, ahol a bringás jön, és vágd ketté ott is.', done: ({ clips }) => clips > 2 },
      { title: 'Ami nem kell, az mehet', text: 'Húzd a vonalat a középső darabra, és nyomd meg a Törlést.', done: ({ clips, total }) => clips < 3 && total < 11 },
      { title: 'Nézd meg, mi lett belőle', text: 'Nyomd meg a lejátszást. Ha valamit elrontasz, a visszavonás nyíl mindig visszahozza.', done: ({ playing }) => playing },
      { title: 'Ennyi az egész', text: 'A Mentés gombbal készül el a videófájl. Minden mást a „Több eszköz” alatt találsz.', actions: [{ label: 'Mentés', save: 'video' }] },
    ],
  },
  youtube: {
    name: 'YouTube-videó',
    steps: [
      { title: 'Vágd ki, ami nem kell', text: 'Kettévágás a rossz rész elején és végén, aztán állj rá, és Törlés. Ha kész vagy, menj tovább.' },
      { title: 'Tedd rendbe', text: 'Egy gombbal kiveszem a hosszú szüneteket, és beállítom a hangot.', actions: [{ label: 'Rendbetétel', tool: 'tidy' }] },
      { title: 'Tegyél rá, amit szeretnél', text: 'Cím, zene vagy felirat. Egyik sem kötelező.', actions: [{ label: 'Cím', tool: 'title' }, { label: 'Zene', tool: 'music' }, { label: 'Felirat', tool: 'subtitles' }] },
      { title: 'Bélyegkép és fejezetek', text: 'Ezeket a feltöltésnél kéri a YouTube.', actions: [{ label: 'Bélyegkép', save: 'thumbnail' }, { label: 'Leírás és fejezetek', save: 'chapters' }] },
      { title: 'Mentsd el', text: 'Az elkészült fájlt töltsd fel a YouTube-ra.', actions: [{ label: 'Mentés', save: 'video' }] },
    ],
  },
  shorts: {
    name: 'Shorts',
    steps: [
      { title: 'Vágd ki, ami nem kell', text: 'Kettévágás a rossz rész elején és végén, aztán állj rá, és Törlés. Hosszú videónál ki is hagyhatod, a részletet később választod ki.' },
      { title: 'Tedd rendbe', text: 'Egy gombbal kiveszem a hosszú szüneteket, és beállítom a hangot.', actions: [{ label: 'Rendbetétel', tool: 'tidy' }] },
      { title: 'Válaszd ki a részletet, és mentsd el', text: 'Itt jelölöd ki, mettől meddig tartson, hol álljon a keret, és itt kérhetsz nagy feliratot is.', actions: [{ label: 'Shorts', save: 'shorts' }] },
    ],
  },
};
