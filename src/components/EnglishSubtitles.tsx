import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { formatBytes } from '../model/format';
import { totalDuration } from '../model/timeline';
import { captionsFrom, placeDrafts, type PlacedTitle, type Title } from '../model/titles';
import type { Clip } from '../model/types';
import { translate, translator, translatorBytes } from '../translate/client';
import { timed, toSentences } from '../translate/sentences';
import { CaptionLines } from './CaptionLines';
import { EnglishVoice } from './EnglishVoice';
import { Icon } from './icons';
import { ModuleGate, useModule } from './ModuleGate';

interface Props {
  clips: readonly Clip[];
  /** A kész magyar sorok. */
  hungarian: readonly PlacedTitle[];
  lines: readonly Title[];
  onLines: (change: (old: Title[]) => Title[], merge?: string) => void;
  time: number;
  onSeek: (time: number) => void;
  onDownload: (lines: readonly Title[]) => void;
  /** Az angol hanghoz: a videó többi hangja. */
  sound: Pick<ComponentProps<typeof EnglishVoice>, 'sources' | 'music' | 'sounds' | 'name'>;
}

/** Angol felirat a magyarból, a gépen futó fordítóval; vázlat, amit át kell olvasni. */
export function EnglishSubtitles({ clips, hungarian, lines, onLines, time, onSeek, onDownload, sound }: Props) {
  const ready = useModule(translator).name === 'ready';
  const drafts = useMemo(() => placeDrafts(lines, clips), [lines, clips]);
  const doubtful = drafts.filter(({ title }) => title.unsure).length;
  const [done, setDone] = useState<{ count: number; of: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  /** Amelyik magyar sorok közben látszanak; egy pillanatnyi átfedés nem számít. */
  const original = ({ from, to }: PlacedTitle) => hungarian
    .filter((line) => Math.min(line.to, to) - Math.max(line.from, from) > 0.3 * Math.min(line.to - line.from, to - from))
    .map(({ title }) => title.text).join(' ');

  const start = async () => {
    const sentences = toSentences(hungarian.map(({ from, to, title }) => ({ from, to, text: title.text })));
    const abort = new AbortController();
    running.current = abort;
    setProblem(null);
    setDone({ count: 0, of: sentences.length });
    try {
      const english = await translate(sentences.map(({ text }) => text), abort.signal, (count) => setDone({ count, of: sentences.length }));
      const total = totalDuration(clips);
      onLines(() => captionsFrom(sentences.flatMap((sentence, i) => timed(sentence, english[i] ?? '', total)), clips, 0, 'subtitle'));
    } catch (error) {
      if (!abort.signal.aborted) setProblem((error as Error).message);
    }
    if (running.current === abort) setDone(null);
  };
  const cancel = () => {
    running.current?.abort();
    running.current = null;
    setDone(null);
  };

  return (
    <>
      {drafts.length > 0 && !done && (
        <>
          <p className="note">
            Gépi vázlat, olvasd át, mielőtt feltöltöd.{doubtful > 0 && ` ${doubtful} sort sárgával megjelöltem: szám, mérték vagy név van benne, ezeket téveszti el a leggyakrabban.`}
          </p>
          <CaptionLines lines={drafts} time={time} onSeek={onSeek} original={original}
            onText={(id, text) => onLines((old) => old.map((line) => (line.id === id ? { ...line, text, unsure: false } : line)), `angol ${id}`)} />
          <div className="caption-tools">
            <button type="button" className="choice" disabled={!ready} onClick={() => void start()}>Újra lefordítom</button>
            <button type="button" className="choice" onClick={() => onLines(() => [])}><Icon name="trash" size={18} />Angol felirat törlése</button>
          </div>
        </>
      )}
      {drafts.length > 0 && !done && <EnglishVoice clips={clips} lines={drafts} {...sound} />}
      <ModuleGate module={translator} bytes={translatorBytes} name="Fordító" object="a fordítót">A gépeden fut, a szöveged nem megy sehová.</ModuleGate>
      {drafts.length === 0 && !done && (
        <p className="note">A magyar sorokból fordítok, ezért előbb azokat javítsd ki: a hibás szóból hibás fordítás lesz. Próbán a mondatok nagyjából háromnegyede lett jó, a többit javítani kell.</p>
      )}
      {done ? (
        <>
          <p className="note" aria-live="polite">Fordítom: {done.count} / {done.of} mondat. Hagyd nyitva ezt az ablakot.</p>
          <progress max={done.of} value={done.count} aria-label="Fordítás állapota" />
          <button type="button" className="choice" onClick={cancel}>Mégse</button>
        </>
      ) : drafts.length === 0 && (
        <button type="button" className="btn primary big" disabled={!ready} onClick={() => void start()}><Icon name="captions" size={20} />Lefordítom angolra</button>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {ready && (
        <p className="note small">
          Letöltve: fordító, {formatBytes(translatorBytes)} (<a href="https://huggingface.co/Helsinki-NLP/opus-mt-hu-en" target="_blank" rel="noreferrer">OPUS-MT, Helsinki-NLP</a>, Apache 2.0).{' '}
          <button type="button" className="link" disabled={!!done} onClick={() => void translator.remove()}>Törlöm a gépről</button>
        </p>
      )}
      {drafts.length > 0 && !done && (
        <div className="sheet-foot">
          <button type="button" className="btn primary big" onClick={() => onDownload(lines)}><Icon name="save" />Angol feliratfájl letöltése (SRT)</button>
          <p className="note">A YouTube Studióban új nyelvként, az angolhoz töltsd fel a magyar mellé.</p>
        </div>
      )}
    </>
  );
}
