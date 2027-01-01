import type { CSSProperties, PointerEvent } from 'react';

interface At {
  x: number;
  y: number;
}

/** Az előnézeten húzva mozgatja a rajta lévő elemet; `now` adja meg, honnan indul. Null, ha most nem mozgatható. */
export function useDrag<T extends At>(now: (() => T) | null, onMove: (next: T) => void): { onPointerDown?: (event: PointerEvent<HTMLElement>) => void; style: CSSProperties } {
  if (!now) return { style: {} };
  return {
    style: { cursor: 'move', touchAction: 'none' },
    onPointerDown(event) {
      if (event.button !== 0) return;
      event.preventDefault();
      const target = event.currentTarget;
      target.setPointerCapture(event.pointerId);
      const box = target.getBoundingClientRect();
      const [start, from] = [now(), { x: event.clientX, y: event.clientY }];
      const keep = (v: number) => Math.min(1, Math.max(0, v));
      const move = (e: globalThis.PointerEvent) => onMove({ ...start, x: keep(start.x + (e.clientX - from.x) / box.width), y: keep(start.y + (e.clientY - from.y) / box.height) });
      const end = () => {
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', end);
        target.removeEventListener('pointercancel', end);
      };
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', end);
      target.addEventListener('pointercancel', end);
    },
  };
}
