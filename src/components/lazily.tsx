import { Suspense, lazy, useEffect, useState, type ComponentType } from 'react';
import { grabber, reader } from '../media/lazy';

const waiting: (() => Promise<unknown>)[] = [reader, grabber];

/** Ha közben új változat jelent meg, vagy elment a net: a szerkesztő ettől még menjen tovább. */
function Missing({ onClose }: { onClose?: () => void }) {
  return (
    <p className="toast" role="alert">
      Ezt az ablakot nem sikerült betölteni. Ellenőrizd a netet, vagy frissítsd az oldalt; a vágásod megmarad.
      {onClose && <button type="button" className="link" onClick={onClose}>Bezárás</button>}
    </p>
  );
}

/** Amíg az ablak töltődik, az Esc már ekkor is becsukja. */
function Pending({ onClose }: { onClose?: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose?.(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  return null;
}

/** Külön fájlba kerülő ablak: nem lassítja az oldal első megnyitását. */
export function lazily<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let Ready: ComponentType<P> | null = null;
  const bring = async () => (Ready = await load());
  waiting.push(bring);
  const Inner = lazy(() => bring().then((component) => ({ default: component }), () => ({ default: Missing as unknown as ComponentType<P> })));
  return function Lazily(props: P) {
    // Ami már megérkezett, az azonnal nyílik; ami menet közben érkezik, az maradjon ugyanaz a példány.
    const [Shown] = useState<ComponentType<P>>(() => Ready ?? Inner);
    return <Suspense fallback={<Pending {...(props as { onClose?: () => void })} />}><Shown {...(props as P & object)} /></Suspense>;
  };
}

/** Az oldal megjelenése után, a háttérben minden ablakot behoz, hogy azonnal nyíljanak, net nélkül is. */
export function loadRest() {
  const run = async () => {
    for (const load of waiting) await load().catch(() => {});
  };
  if (document.readyState === 'complete') setTimeout(run, 300);
  else addEventListener('load', () => setTimeout(run, 300), { once: true });
}
