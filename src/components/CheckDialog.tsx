import { useEffect, useMemo, useRef, useState } from 'react';
import { isEnhancing } from '../audio/enhance';
import type { Range } from '../audio/silence';
import { checkVideo } from '../export/client';
import { findings, type Checkup, type Finding } from '../model/check';
import { formatTime } from '../model/format';
import type { Frame } from '../model/frame';
import type { PlacedNote } from '../model/notes';
import { toSegments } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { savedEnhance } from '../project/settings';
import { Icon, type IconName } from './icons';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  notes: readonly PlacedNote[];
  frame: Frame;
  onCut: (ranges: Range[]) => void;
  onGo: (time: number) => void;
  onSave: () => void;
  onClose: () => void;
}

const ICONS: Record<Finding['kind'], IconName> = { black: 'dark', silence: 'silence', distorted: 'volume', quiet: 'volume', mute: 'mute', crumb: 'split', note: 'note', bars: 'level' };

/** Mentés előtt végignézi a videót, és szól arról, ami könnyen benne marad. */
export function CheckDialog({ clips, sources, notes, frame, onCut, onGo, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [checkup, setCheckup] = useState<Checkup | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    const abort = new AbortController();
    checkVideo(toSegments(clips), sources, abort.signal, setProgress).then(setCheckup)
      .catch((problem) => { if (!abort.signal.aborted) setError((problem as Error).message); });
    return () => abort.abort();
  }, [clips, sources]);
  const found = useMemo(() => (checkup ? findings(checkup, clips, sources, notes, isEnhancing(savedEnhance()), frame) : []), [checkup, clips, sources, notes, frame]);
  const cuttable = found.some(({ cut }) => cut);
  const ranges = found.filter(({ id, cut }) => cut && chosen.includes(id)).map(({ range }) => range!);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="check-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="check-title">Ellenőrzés</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : !checkup ? (
        <>
          <p className="note">Végignézem és végighallgatom a videót: fekete kép, hosszú csend, recsegő hang, véletlenül ott maradt darab…</p>
          <progress max={1} value={progress} aria-label="Ellenőrzés állapota" />
        </>
      ) : found.length === 0 ? (
        <>
          <p role="status"><strong>Nem találtam semmi gyanúsat.</strong> Azt, hogy jó-e a videó, persze csak te tudod megmondani: egyszer nézd végig.</p>
          <button type="button" className="btn primary big" onClick={onSave}><Icon name="save" />Mehet a mentés</button>
        </>
      ) : (
        <>
          <p role="status">{found.length} dolgot találtam. {cuttable ? 'Amit bejelölsz, azt kivágom; a többi maradhat, ha így akartad.' : 'Nézd meg, így akartad-e.'}</p>
          <ul className="findings">
            {found.map(({ id, kind, title, about, range, cut }) => (
              <li key={id}>
                {cut ? <input type="checkbox" aria-label={`${title} kivágása, ${formatTime(range!.from)}`} checked={chosen.includes(id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, id] : chosen.filter((c) => c !== id))} /> : <Icon name={ICONS[kind]} size={20} />}
                <span>
                  <strong>{title}{range && <em>{formatTime(range.from)}{range.to > range.from && ` · ${formatTime(range.to - range.from)}`}</em>}</strong>
                  <span>{about}</span>
                </span>
                {range && <button type="button" className="choice" aria-label={`Megnézem: ${title}, ${formatTime(range.from)}`} onClick={() => { onGo(range.from); dialog.current?.close(); }}>Megnézem</button>}
              </li>
            ))}
          </ul>
          <div className="title-actions stack">
            <button type="button" className={cuttable ? 'btn big' : 'btn primary big'} onClick={onSave}>Így is jó, mentem</button>
            {cuttable && <button type="button" className="btn accent big" disabled={ranges.length === 0} onClick={() => { onCut(ranges); dialog.current?.close(); }}><Icon name="split" />Kivágom a jelölteket</button>}
          </div>
        </>
      )}
    </dialog>
  );
}
