import type { Range } from '../audio/silence';
import { PLAIN_FRAME, frameSize, type Frame } from './frame';
import type { PlacedNote } from './notes';
import { clipLength, clipStart, mainSourceId } from './timeline';
import type { Clip, Source } from './types';

/** Amit a kép és a hang végignézésével lehet kideríteni; az idő a kész videóé. */
export interface Checkup {
  black: Range[];
  silence: Range[];
  distorted: Range[];
  /** LUFS; null, ha nincs hang. */
  loudness: number | null;
}

export interface Finding {
  id: string;
  kind: 'black' | 'silence' | 'distorted' | 'quiet' | 'mute' | 'crumb' | 'note' | 'bars';
  title: string;
  about: string;
  /** Hol van; null, ha az egész videóra igaz. */
  range: Range | null;
  /** Kivágható egy pipával. */
  cut: boolean;
}

/** Ennél hosszabb csend már véletlennek tűnik. */
export const LONG_SILENCE = 4;
/** Ennél rövidebb darab csak felvillan. */
const CRUMB = 0.4;
/** A YouTube −14 LUFS-re halkít, de fel nem hangosít: ennél halkabb videó ott is halk marad. */
const QUIET = -22;

export function findings({ black, silence, distorted, loudness }: Checkup, clips: readonly Clip[], sources: ReadonlyMap<string, Source>, notes: readonly PlacedNote[], enhancing: boolean, frame: Frame = PLAIN_FRAME): Finding[] {
  const out: Finding[] = [];
  const add = (kind: Finding['kind'], title: string, about: string, range: Range | null, cut = false) => out.push({ id: `${kind}${out.length}`, kind, title, about, range, cut });
  for (const range of black) add('black', 'Fekete kép', 'Itt semmi sem látszik.', range, true);
  for (const range of silence) add('silence', 'Hosszú csend', 'Lehet, hogy itt maradt valami fölösleges.', range, true);
  clips.forEach((clip, i) => {
    if (clip.freeze || clip.fixed || clip.follows || clipLength(clip) >= CRUMB) return;
    const from = clipStart(clips, i);
    add('crumb', 'Felvillanó darab', 'Olyan rövid, hogy talán véletlenül maradt itt.', { from, to: from + clipLength(clip) }, true);
  });
  for (const range of distorted) add('distorted', 'Recsegő hang', 'Túl hangosan vették fel, ezért torz. Utólag nem javítható; ha van másik felvételed erről, azt használd.', range);
  for (const { at, note } of notes) add('note', 'Jegyzet', note.text, { from: at, to: at });
  if (loudness === null) add('mute', 'Nincs hangja', 'A videó végig néma.', null);
  else if (loudness < QUIET && !enhancing) add('quiet', 'Halk a videó', 'A Mentés ablakban kapcsold be az „Egyenletes hangerő” beállítást.', null);
  const main = clips.length && frame.edges === 'black' ? sources.get(mainSourceId(clips)) : undefined;
  const size = main && frameSize(main, frame);
  const odd = size && clips.findIndex((c) => {
    const s = sources.get(c.sourceId);
    return s && Math.abs(s.width / s.height / (size.width / size.height) - 1) > 0.03;
  });
  if (odd !== undefined && odd >= 0) {
    const from = clipStart(clips, odd);
    add('bars', 'Fekete sávok', 'Ez a darab más alakú, mint a kész videó. A „Kép alakja és szélei” alatt elmosott háttér tehető a sávok helyére.', { from, to: from + clipLength(clips[odd]) });
  }
  return out.sort((a, b) => (a.range?.from ?? -1) - (b.range?.from ?? -1));
}
