import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { formatBytes } from '../model/format';
import { totalDuration } from '../model/timeline';
import { captionsFrom, placeDrafts, type PlacedTitle, type Title } from '../model/titles';
import type { Clip } from '../model/types';
import { translate, translators } from '../translate/client';
import type { Pair } from '../translate/model';
import { risky, riskyEnglish, timed, toSentences } from '../translate/sentences';
import { CaptionLines } from './CaptionLines';
import { EnglishVoice } from './EnglishVoice';
import { Icon } from './icons';
import { ModuleGate, useModule } from './ModuleGate';

export type Foreign = 'en' | 'de';

/** Amiben a nyelvek különböznek. */
const LANGUAGES = {
  en: {
    pair: 'hu-en' as Pair, adverb: 'angolra', name: 'Angol', merge: 'angol', doubt: risky,
    warning: (n: number) => `${n} sort sárgával megjelöltem: szám, mérték vagy név van benne, ezeket téveszti el a leggyakrabban.`,
    intro: 'A magyar sorokból fordítok, ezért előbb azokat javítsd ki: a hibás szóból hibás fordítás lesz. Próbán a mondatok nagyjából háromnegyede lett jó, a többit javítani kell.',
    upload: 'A YouTube Studióban új nyelvként, az angolhoz töltsd fel a magyar mellé.', model: 'opus-mt-hu-en', license: 'Apache 2.0',
  },
  de: {
    pair: 'en-de' as Pair, adverb: 'németre', name: 'Német', merge: 'nemet', doubt: riskyEnglish,
    warning: (n: number) => `${n} sort sárgával megjelöltem: a „like” gombot gyakran félrefordítja.`,
    intro: 'A német az angol sorokból készül, ezért előbb azokat javítsd ki. Jó angolból próbán 20 mondatból 18 lett rendben. A nézőt magázza (Sie).',
    upload: 'A YouTube Studióban új nyelvként, a némethez töltsd fel a többi mellé.', model: 'opus-mt-en-de', license: 'CC BY 4.0',
  },
};

interface Props {
  language: Foreign;
  clips: readonly Clip[];
  /** A kész sorok, amikből fordít: angolhoz a magyar, némethez az angol. */
  original: readonly PlacedTitle[];
  lines: readonly Title[];
  onLines: (change: (old: Title[]) => Title[], merge?: string) => void;
  time: number;
  onSeek: (time: number) => void;
  onDownload: (lines: readonly Title[]) => void;
  /** Az angol hanghoz: a videó többi hangja. */
  sound?: Pick<ComponentProps<typeof EnglishVoice>, 'sources' | 'music' | 'sounds' | 'name'>;
}

/** Felirat más nyelven, a gépen futó fordítóval; vázlat, amit át kell olvasni. */
export function TranslatedSubtitles({ language, clips, original: source, lines, onLines, time, onSeek, onDownload, sound }: Props) {
  const { pair, adverb, name, merge, doubt, warning, intro, upload, model, license } = LANGUAGES[language];
  const translator = translators[pair];
  const ready = useModule(translator).name === 'ready';
  const drafts = useMemo(() => placeDrafts(lines, clips), [lines, clips]);
  const doubtful = drafts.filter(({ title }) => title.unsure).length;
  const [done, setDone] = useState<{ count: number; of: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  /** Amelyik eredeti sorok közben látszanak; egy pillanatnyi átfedés nem számít. */
  const original = ({ from, to }: PlacedTitle) => source
    .filter((line) => Math.min(line.to, to) - Math.max(line.from, from) > 0.3 * Math.min(line.to - line.from, to - from))
    .map(({ title }) => title.text).join(' ');

  const start = async () => {
    const sentences = toSentences(source.map(({ from, to, title }) => ({ from, to, text: title.text })));
    const abort = new AbortController();
    running.current = abort;
    setProblem(null);
    setDone({ count: 0, of: sentences.length });
    try {
      const translated = await translate(pair, sentences.map(({ text }) => text), abort.signal, (count) => setDone({ count, of: sentences.length }));
      const total = totalDuration(clips);
      onLines(() => captionsFrom(sentences.flatMap((sentence, i) => timed(sentence, translated[i] ?? '', total, doubt(sentence.text))), clips, 0, 'subtitle'));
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
            Gépi vázlat, olvasd át, mielőtt feltöltöd.{doubtful > 0 && ` ${warning(doubtful)}`}
          </p>
          <CaptionLines lines={drafts} time={time} onSeek={onSeek} original={original}
            onText={(id, text) => onLines((old) => old.map((line) => (line.id === id ? { ...line, text, unsure: false } : line)), `${merge} ${id}`)} />
          <div className="caption-tools">
            <button type="button" className="choice" disabled={!ready} onClick={() => void start()}>Újra lefordítom</button>
            <button type="button" className="choice" onClick={() => onLines(() => [])}><Icon name="trash" size={18} />{name} felirat törlése</button>
          </div>
        </>
      )}
      {sound && drafts.length > 0 && !done && <EnglishVoice clips={clips} lines={drafts} {...sound} />}
      <ModuleGate module={translator} bytes={translator.bytes} name="Fordító" object="a fordítót">A gépeden fut, a szöveged nem megy sehová.</ModuleGate>
      {drafts.length === 0 && !done && (
        <p className="note">{intro}</p>
      )}
      {done ? (
        <>
          <p className="note" aria-live="polite">Fordítom: {done.count} / {done.of} mondat. Hagyd nyitva ezt az ablakot.</p>
          <progress max={done.of} value={done.count} aria-label="Fordítás állapota" />
          <button type="button" className="choice" onClick={cancel}>Mégse</button>
        </>
      ) : drafts.length === 0 && (
        <button type="button" className="btn primary big" disabled={!ready} onClick={() => void start()}><Icon name="captions" size={20} />Lefordítom {adverb}</button>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {ready && (
        <p className="note small">
          Letöltve: fordító, {formatBytes(translator.bytes)} (<a href={`https://huggingface.co/Helsinki-NLP/${model}`} target="_blank" rel="noreferrer">OPUS-MT, Helsinki-NLP</a>, {license}).{' '}
          <button type="button" className="link" disabled={!!done} onClick={() => void translator.remove()}>Törlöm a gépről</button>
        </p>
      )}
      {drafts.length > 0 && !done && (
        <div className="sheet-foot">
          <button type="button" className="btn primary big" onClick={() => onDownload(lines)}><Icon name="save" />{name} feliratfájl letöltése (SRT)</button>
          <p className="note">{upload}</p>
        </div>
      )}
    </>
  );
}
