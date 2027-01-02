import { openMedia, type OpenMedia } from '../media/open';
import { retimer } from '../model/retimer';
import { toSegments } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { snapSegments } from './snap';

/** Az idővonal ideje a kész videó szerint, a külön feliratfájlhoz: ott is a képkockákhoz igazított vágások számítanak. */
export async function finalTimes(clips: readonly Clip[], sources: ReadonlyMap<string, Source>): Promise<(time: number) => number> {
  const media = new Map<string, OpenMedia>();
  try {
    for (const id of new Set(clips.map((c) => c.sourceId))) media.set(id, await openMedia(sources.get(id)!.file));
    const segments = toSegments(clips);
    return retimer(segments, await snapSegments(segments, media));
  } catch {
    return (time) => time; // a felirat ettől még jó, legfeljebb pár századmásodpercet csúszik
  } finally {
    for (const { input } of media.values()) input.dispose();
  }
}
