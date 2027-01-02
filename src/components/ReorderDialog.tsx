import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { formatTime } from '../model/format';
import { reorder, totalDuration } from '../model/timeline';
import { placeWords, toSentences, type Transcript } from '../model/transcript';
import type { Clip, Segment, Source } from '../model/types';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';
import { SpeechInfo } from './SpeechModule';
import { WritingGate } from './Writing';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  onSave: (clips: Clip[]) => void;
  onClose: () => void;
}

/** A leírt mondatok sorrendje: amit itt arrébb teszel, azt a videó is követi. */
export function ReorderDialog({ clips, sources, transcript, onWrite, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const [now, setNow] = useState(0);
  /** A kijelölt mondatok; ezek együtt mozognak. */
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  /** Húzás közben: hányadik hely elé kerülne. */
  const [gap, setGap] = useState<number | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const sentences = useMemo(() => toSentences(placeWords(transcript, clips).filter(({ word }) => !word.hum)).map((words) => ({
    from: words[0].at.from, to: words[words.length - 1].at.to, text: words.map(({ word }) => word.text).join(' '),
  })), [transcript, clips]);
  const total = totalDuration(clips);
  /** Hol ér véget az intró, és hol kezdődik az outró: ezek nem mozdulnak. */
  const [low, high] = useMemo(() => {
    const intro = clips[0]?.fixed === 'intro' ? totalDuration([clips[0]]) : 0;
    const last = clips[clips.length - 1];
    return [intro, total - (last?.fixed === 'outro' ? totalDuration([last]) : 0)];
  }, [clips, total]);
  /** Két mondat között a szünet közepén vágunk; az első előtti és az utolsó utáni rész a helyén marad. */
  const bounds = useMemo(() => (sentences.length < 2 ? [] : [
    Math.max(low, sentences[0].from - 0.15),
    ...sentences.slice(1).map(({ from }, i) => Math.max(sentences[i].to, (sentences[i].to + from) / 2)),
    Math.min(high, sentences[sentences.length - 1].to + 0.3),
  ]), [sentences, low, high]);
  const [order, setOrder] = useState<number[]>([]);
  /** Ami a mostani sorrendhez tartozik. Ha a leírás közben új mondatok jönnek a végére, az addigi átrendezés megmarad. */
  const arranged = useRef<typeof sentences>([]);
  useEffect(() => {
    const before = arranged.current;
    arranged.current = sentences;
    const grown = before.length > 0 && before.length <= sentences.length && before.every(({ text, from, to }, i) => text === sentences[i].text && Math.abs(from - sentences[i].from) < 1e-3 && Math.abs(to - sentences[i].to) < 1e-3);
    if (grown) return setOrder((old) => [...old, ...sentences.slice(before.length).map((_, i) => before.length + i)]);
    setOrder(sentences.map((_, i) => i));
    setChosen(new Set());
  }, [sentences]);
  const ready = order.length === sentences.length;
  const moved = order.some((n, i) => n !== i);
  const next = useMemo(() => (moved && ready ? reorder(clips, bounds, [0, ...order.map((n) => n + 1), sentences.length + 1]) : [...clips]), [clips, bounds, order, moved, ready, sentences.length]);
  /** Mikor kezdődnek a mondatok az új sorrendben. */
  const starts = useMemo(() => {
    const edges = [0, ...bounds, total];
    let at = bounds[0] ?? 0;
    return order.map((n) => {
      const start = at + (sentences[n] ? sentences[n].from - edges[n + 1] : 0);
      at += edges[n + 2] - edges[n + 1];
      return start;
    });
  }, [order, bounds, sentences, total]);

  /** A kijelölt mondatok a `place`. hely elé, egymás után. */
  const put = (place: number, who: ReadonlySet<number> = chosen) => {
    const rest = order.filter((n) => !who.has(n));
    const at = order.slice(0, place).filter((n) => !who.has(n)).length;
    setOrder([...rest.slice(0, at), ...order.filter((n) => who.has(n)), ...rest.slice(at)]);
  };
  const toggle = (n: number) => setChosen((old) => {
    const fresh = new Set(old);
    if (!fresh.delete(n)) fresh.add(n);
    return fresh;
  });
  const grab = (event: PointerEvent<HTMLElement>, n: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const who = chosen.has(n) ? chosen : new Set([n]);
    if (!chosen.has(n)) setChosen(who);
    let place: number | null = null;
    const over = (e: globalThis.PointerEvent) => {
      const rows = [...list.current!.querySelectorAll('[data-row]')].map((el) => el.getBoundingClientRect());
      const found = rows.findIndex((box) => e.clientY < box.y + box.height / 2);
      place = found < 0 ? rows.length : found;
      setGap(place);
      // A széléhez érve görget.
      const [above, below] = [dialog.current!.querySelector('.mini')!.getBoundingClientRect().bottom, dialog.current!.querySelector('.sheet-foot')!.getBoundingClientRect().top];
      if (e.clientY < above + 30) dialog.current!.scrollBy({ top: -14 });
      else if (e.clientY > below - 30) dialog.current!.scrollBy({ top: 14 });
    };
    const end = (e: globalThis.PointerEvent) => {
      handle.removeEventListener('pointermove', over);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      setGap(null);
      if (e.type === 'pointerup' && place !== null) put(place, who);
    };
    handle.addEventListener('pointermove', over);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  const first = order.findIndex((n) => chosen.has(n));
  const last = order.reduce((found, n, i) => (chosen.has(n) ? i : found), -1);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="reorder-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="reorder-title">Mondatok átrendezése</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {sentences.length > 1 && ready && (
        <>
          <MiniPlayer ref={player} clips={next} sources={sources} time={Math.min(now, total)} onTime={setNow} />
          <p className="note">Jelöld ki, ami máshová való, aztán koppints két mondat közé, vagy húzd a fogantyúnál. A lejátszó már az új sorrendet mutatja.</p>
          <ol className="reorder" ref={list}>
            {order.map((n, i) => (
              <li key={n} data-row className={`${chosen.has(n) ? 'chosen' : ''}${gap === i ? ' gap' : ''}${gap === order.length && i === order.length - 1 ? ' gap-after' : ''}`}>
                {chosen.size > 0 && !chosen.has(n) && !(i > 0 && chosen.has(order[i - 1]) && chosen.size === 1) && <button type="button" className="here" aria-label={`Ide teszem, ez elé: ${sentences[n].text.slice(0, 50)}`} onClick={() => put(i)}>Ide teszem</button>}
                <div>
                  <button type="button" className="line-time" aria-label={`Lejátszás innen: ${formatTime(starts[i], false)}`} onClick={() => { player.current?.seek(starts[i]); player.current?.play(); }}>{formatTime(starts[i], false)}</button>
                  <label><input type="checkbox" checked={chosen.has(n)} onChange={() => toggle(n)} /><span>{sentences[n].text}</span></label>
                  <i className="grip" aria-hidden="true" onPointerDown={(e) => grab(e, n)}><Icon name="grip" size={20} /></i>
                </div>
              </li>
            ))}
            {chosen.size > 0 && !chosen.has(order[order.length - 1]) && <li><button type="button" className="here" onClick={() => put(order.length)}>Ide teszem, a végére</button></li>}
          </ol>
        </>
      )}
      <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="Hogy mondatonként rendezhesd," />
      {sentences.length < 2 && transcript.heard.length > 0 && <p className="note">Legalább két mondat kell hozzá.</p>}
      <SpeechInfo />
      {sentences.length > 1 && (
        <div className="sheet-foot">
          <div className="title-actions">
            <button type="button" className="choice" disabled={first <= 0} onClick={() => put(first - 1)}>Eggyel előrébb</button>
            <button type="button" className="choice" disabled={first < 0 || last >= order.length - 1} onClick={() => put(last + 2)}>Eggyel hátrébb</button>
          </div>
          <button type="button" className="btn accent big" disabled={!moved} onClick={() => { onSave(next); dialog.current?.close(); }}><Icon name="reorder" />Így maradjon</button>
        </div>
      )}
    </dialog>
  );
}
