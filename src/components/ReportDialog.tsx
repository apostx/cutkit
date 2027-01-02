import { useEffect, useRef, useState } from 'react';
import { testAbilities } from '../media/ability';
import type { Project } from '../model/project';
import type { Source } from '../model/types';
import { problemReport } from '../project/report';
import { Icon } from './icons';

interface Props {
  project: Project;
  sources: ReadonlyMap<string, Source>;
  onClose: () => void;
}

/** Összeírja, ami egy hiba megtalálásához kell. Semmit sem küld el: a felhasználó másolja ki, miután látta. */
export function ReportDialog({ project, sources, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [story, setStory] = useState('');
  const [facts, setFacts] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    const abort = new AbortController();
    testAbilities(undefined, abort.signal).catch(() => []).then((abilities) => problemReport(abilities, project, sources))
      .then((text) => { if (!abort.signal.aborted) setFacts(text); }, (error) => { if (!abort.signal.aborted) setFacts(`Az adatokat nem sikerült összeszedni: ${(error as Error).message}`); });
    return () => abort.abort();
    // A megnyitáskori állapot számít, nem követi, ami közben változik.
  }, []);
  const text = `CutKit hibajelentés\n\nMi történt: ${story.trim() || '(nincs leírva)'}\n\n${facts ?? ''}`;
  const give = (work: Promise<void>, done: string) => work.then(() => setSaid(done), (error: Error) => { if (error.name !== 'AbortError') setSaid('Nem sikerült. Jelöld ki a lenti szöveget, és másold ki kézzel.'); });

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="report-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="report-title">Valami nem ment?</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Írd le, mi történt, másold ki az egészet, és küldd el annak, akitől a programot kaptad. Magától semmit sem küld el.</p>
      <label className="field">Mi történt, és mit vártál helyette?
        <textarea rows={3} value={story} onChange={(e) => { setStory(e.target.value); setSaid(null); }} />
      </label>
      {facts === null ? <p className="note" role="status">Összeszedem az adatokat, pár másodperc…</p> : (
        <section aria-label="Ez kerül bele">
          <p className="note">Ez kerül még bele; a fájljaid neve és a beírt szövegeid nincsenek köztük:</p>
          <pre className="report" tabIndex={0}>{facts}</pre>
        </section>
      )}
      <div className="report-actions">
        <button type="button" className="btn accent big" disabled={facts === null} onClick={() => void give(navigator.clipboard.writeText(text), 'Kimásoltam. Most illeszd be egy üzenetbe.')}><Icon name="copy" />Kimásolom</button>
        {'share' in navigator && matchMedia('(pointer: coarse)').matches && <button type="button" className="btn big" disabled={facts === null} onClick={() => void give(navigator.share({ text }), 'Átadtam.')}>Küldés…</button>}
      </div>
      {said && <p className="note" role="status">{said}</p>}
    </dialog>
  );
}
