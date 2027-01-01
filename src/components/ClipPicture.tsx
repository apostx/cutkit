import { useEffect, useRef } from 'react';
import type { ThumbStore } from '../media/ThumbStore';
import type { Source } from '../model/types';

interface Props {
  thumbs: ThumbStore;
  source: Source;
  time: number;
  /** Ennyivel arrébb lévő kocka is jó, ha az gyorsabban megvan. */
  step?: number;
}

/** Egy pillanat kis képe, a filmszalag közös tárából. */
export function ClipPicture({ thumbs, source, time, step = 0.5 }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => thumbs.request(source, time, step, (thumb) => {
    const el = canvas.current;
    if (!el) return;
    Object.assign(el, { width: thumb.width, height: thumb.height });
    el.getContext('2d')!.drawImage(thumb, 0, 0);
  }), [thumbs, source, time, step]);
  return <canvas ref={canvas} className="clip-picture" width={16} height={9} aria-hidden="true" />;
}
