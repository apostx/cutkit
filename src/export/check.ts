import type { OpenMedia } from '../media/open';
import { openMedia } from '../media/open';
import type { Range } from '../audio/silence';
import { placeDissolves } from '../model/dissolves';
import { splitPainted } from '../model/titles';
import type { Segment, Source } from '../model/types';
import { probeSmart } from './coder';
import { planAudio, planFast, type FastResult } from './fastPlan';
import { planSmart } from './smart';
import { snapSegments } from './snap';

export type FastCheck =
  | {
    ok: true;
    /** A vágások körüli kockák újrakódolásával, képkockára pontosan megy. */
    smart: boolean;
    /** A vágások legnagyobb elcsúszása, másodpercben. */
    drift: number;
    audio: 'none' | 'copy' | 'encode';
  }
  | { ok: false; reason: string };

const canCode = () => typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

/** Hogyan menthető a videó teljes újrakódolás nélkül? Az okos mentést ki is próbálja ezen az eszközön. */
export async function checkFast(requested: Segment[], sources: Map<string, Source>, overlays: readonly Range[]): Promise<FastCheck> {
  const painted = [...overlays, ...placeDissolves(requested)];
  const media = new Map<string, OpenMedia>();
  try {
    for (const { sourceId } of requested) {
      if (!media.has(sourceId)) media.set(sourceId, await openMedia(sources.get(sourceId)!.file));
    }
    const segments = await snapSegments(requested, media);
    const fast: FastResult = painted.length ? { ok: false, reason: 'Ezen az eszközön a képre tett elemek miatt a teljes videót újra kell kódolni.' } : await planFast(segments, media);
    if (fast.ok && fast.plan.maxDrift < 0.003) return { ok: true, smart: false, drift: 0, audio: fast.plan.audio };
    if (canCode()) {
      try {
        await probeSmart(await planSmart(await snapSegments(splitPainted(segments, painted), media), media), media);
        return { ok: true, smart: true, drift: 0, audio: await planAudio(segments, media) };
      } catch (error) {
        console.info('Az okos mentés itt nem használható:', error);
      }
    }
    return fast.ok ? { ok: true, smart: false, drift: fast.plan.maxDrift, audio: fast.plan.audio } : fast;
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  } finally {
    media.forEach(({ input }) => input.dispose());
  }
}
