import { useEffect, useState, type RefObject } from 'react';
import type { PlacedTitle, Title, TitleLook } from '../model/titles';
import type { Source } from '../model/types';
import { containBox } from '../picture/fill';
import { thumbnailFrame } from '../picture/thumbnail';
import { drawTitles, loadTitleFonts, paintPlaced } from '../picture/titles';

/** Ennyit vár az ismétlés előtt, másodperc. */
const PAUSE = 0.8;

/** Mozgó előnézet: a cím vagy gomb a videó egy kockája fölött, ismételve, pont úgy, ahogy a kész videóban lesz. */
export function useTitlePreview(canvas: RefObject<HTMLCanvasElement | null>, look: TitleLook, length: number, frame: { source: Source; time: number }, size: { width: number; height: number }) {
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setPicture(found); }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);
  const [width, height] = [960, Math.round((960 * size.height) / size.width / 2) * 2];
  const key = JSON.stringify(look);
  useEffect(() => {
    let raf = 0;
    let stale = false;
    const title: Title = { ...look, id: 'minta', sourceId: '', time: 0, length };
    void loadTitleFonts([look]).then(() => {
      if (stale) return;
      const images = paintPlaced({ from: 0, to: length, title } satisfies PlacedTitle, width, height);
      const startedAt = performance.now();
      // Aki nem kér mozgást, az a kész állapotot látja.
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const draw = () => {
        const context = canvas.current?.getContext('2d');
        if (stale || !context) return;
        const time = calm ? length * 0.7 : ((performance.now() - startedAt) / 1000) % (length + PAUSE);
        context.fillStyle = '#0d151b';
        context.fillRect(0, 0, width, height);
        if (picture) {
          const box = containBox(picture.width / picture.height, width, height);
          context.drawImage(picture, box.x, box.y, box.width, box.height);
        }
        drawTitles(context, images, time, width, height);
        if (!calm) raf = requestAnimationFrame(draw);
      };
      draw();
    });
    return () => {
      stale = true;
      cancelAnimationFrame(raf);
    };
  }, [key, length, picture, width, height]);
  return { width, height };
}

/** Álló előnézet: a videó egy kockája, és amit a `draw` fölé rajzol. */
export function useStage(canvas: RefObject<HTMLCanvasElement | null>, frame: { source: Source; time: number }, size: { width: number; height: number }, draw: (context: CanvasRenderingContext2D) => void, deps: readonly unknown[]) {
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setPicture(found); }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);
  const [width, height] = [960, Math.round((960 * size.height) / size.width / 2) * 2];
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.fillStyle = '#0d151b';
    context.fillRect(0, 0, width, height);
    if (picture) {
      const box = containBox(picture.width / picture.height, width, height);
      context.drawImage(picture, box.x, box.y, box.width, box.height);
    }
    draw(context);
  }, [picture, height, ...deps]);
  return { width, height };
}
