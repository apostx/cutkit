import { canSpeed, gainOf, setGain, setSpeed, speedOf } from './timeline';
import type { Clip } from './types';

/** Amit egy darabról a többire át lehet vinni. */
export type Setting = 'view' | 'gain' | 'speed' | 'muted';

/** Ezekre a darabokra kerülhet; az intró, az outró és az álló kép kimarad. */
export const copyTargets = (clips: readonly Clip[], from: number, sameSource: boolean): number[] =>
  clips.flatMap((c, i) => (i !== from && !c.fixed && !c.freeze && (!sameSource || c.sourceId === clips[from].sourceId) ? [i] : []));

export function copySettings(clips: readonly Clip[], from: number, settings: readonly Setting[], sameSource: boolean): Clip[] {
  const model = clips[from];
  return copyTargets(clips, from, sameSource).reduce<Clip[]>((list, i) => {
    if (settings.includes('gain')) list = setGain(list, i, gainOf(model));
    if (settings.includes('speed') && canSpeed(list[i], speedOf(model))) list = setSpeed(list, i, speedOf(model));
    return list.map((clip, k) => {
      if (k !== i) return clip;
      const { view, ...rest } = clip;
      const next = settings.includes('view') ? model.view : view;
      return { ...rest, ...(next && { view: next }), ...(settings.includes('muted') && { muted: model.muted }) };
    });
  }, [...clips]);
}
