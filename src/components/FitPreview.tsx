import { useEffect, useRef } from 'react';
import type { View } from '../model/view';
import { drawFitted } from '../picture/fill';
import { drawView } from '../picture/view';

/** A kis lejátszó képe egy másik alakú keretben, elmosott háttérrel: így lesz a kész Shortsban is. */
export function FitPreview({ time, view }: { time: number; view: View | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const paper = useRef<OffscreenCanvas | null>(null);
  useEffect(() => {
    const draw = () => {
      const el = canvas.current;
      const video = [...(el?.closest('.mini-stage')?.querySelectorAll('video') ?? [])].find((v) => v.style.visibility === 'visible');
      if (!el || !video || video.readyState < 2 || !el.clientWidth) return;
      const [width, height] = [el.clientWidth * 2, el.clientHeight * 2];
      if (el.width !== width || el.height !== height) Object.assign(el, { width, height });
      const [w, h] = [640, Math.round((640 * video.videoHeight) / video.videoWidth)];
      if (paper.current?.width !== w || paper.current.height !== h) paper.current = new OffscreenCanvas(w, h);
      drawView(paper.current.getContext('2d')!, video, view, w, h);
      drawFitted(el.getContext('2d')!, paper.current, w, h, width, height);
    };
    draw();
    // Ugrás után a kocka csak kicsit később érkezik meg.
    const timers = [60, 200, 500].map((wait) => setTimeout(draw, wait));
    return () => timers.forEach(clearTimeout);
  }, [time, view]);
  return <canvas ref={canvas} className="fit" />;
}
