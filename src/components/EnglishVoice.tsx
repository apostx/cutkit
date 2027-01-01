import { useEffect, useRef, useState } from 'react';
import type { MusicTrack } from '../export/audio';
import { clearStoredExports, startExport } from '../export/client';
import { formatBytes, formatRemaining } from '../model/format';
import type { PlacedSound } from '../model/sounds';
import { toSegments, totalDuration } from '../model/timeline';
import type { PlacedTitle } from '../model/titles';
import type { Clip, Source } from '../model/types';
import { speak, speaker, speakerBytes } from '../speak/client';
import { VOICES, type VoiceId } from '../speak/model';
import { withRoom } from '../speak/plan';
import { toSentences } from '../translate/sentences';
import { Icon } from './icons';
import { ModuleGate, useModule } from './ModuleGate';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  /** Az átnézett angol sorok. */
  lines: readonly PlacedTitle[];
  music: MusicTrack | null;
  sounds: readonly PlacedSound[];
  /** A letöltött fájl neve, kiterjesztés nélkül. */
  name: string;
}

/** Angol hangalámondás a lefordított feliratból: külön hangfájl, ami pont olyan hosszú, mint a videó. */
export function EnglishVoice({ clips, sources, lines, music, sounds, name }: Props) {
  const ready = useModule(speaker).name === 'ready';
  const effects = sounds.filter(({ item }) => item.kind === 'effect');
  const [voice, setVoice] = useState<VoiceId>('woman');
  const [under, setUnder] = useState(true);
  const [state, setState] = useState<{ done: number; of: number; startedAt: number } | null>(null);
  const [result, setResult] = useState<{ url: string; of: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  /** Ami a kész hangot meghatározza; ha változik, a régi már nem érvényes. */
  const recipe = JSON.stringify([lines.map(({ from, title }) => [from, title.text]), voice, under]);

  const make = async () => {
    const abort = new AbortController();
    running.current = abort;
    setProblem(null);
    const sentences = withRoom(toSentences(lines.map(({ from, to, title }) => ({ from, to, text: title.text }))), totalDuration(clips));
    const startedAt = performance.now();
    setState({ done: 0, of: sentences.length, startedAt });
    try {
      const total = totalDuration(clips);
      const track = await speak(sentences, voice, total, abort.signal, (done) => setState({ done, of: sentences.length, startedAt }));
      const segments = toSegments(clips).map((s) => ({ ...s, muted: true }));
      const job = startExport({
        segments, sources, destination: { kind: 'storage', name: `${name}-en.m4a` }, soundOnly: true, smart: false, precise: null, enhance: null, picture: false, zoom: null,
        music: under ? music : null, titles: [], inserts: [], covers: [], ghosts: [],
        sounds: [{ file: track, start: 0, from: 0, to: total, gain: 1 }, ...(under ? effects : []).map(({ from, to, item }) => ({ from, to, start: item.start, file: sources.get(item.mediaId)!.file, gain: item.gain }))],
        speech: sentences.map(({ from, to }) => ({ from, to })), onProgress: () => {}, onAnalysis: () => {},
      });
      abort.signal.addEventListener('abort', job.cancel);
      const file = (await job.result)!;
      if (!abort.signal.aborted) setResult({ url: URL.createObjectURL(file), of: recipe });
    } catch (error) {
      if (!abort.signal.aborted) setProblem((error as Error).message);
    }
    if (running.current === abort) setState(null);
  };
  const cancel = () => {
    running.current?.abort();
    running.current = null;
    setState(null);
    void clearStoredExports();
  };
  const spent = state ? (performance.now() - state.startedAt) / 1000 : 0;
  const fresh = result?.of === recipe ? result : null;

  return (
    <section className="captions" aria-label="Angol hang">
      <h3>Angol hang</h3>
      <p className="note">A kijavított angol sorokat gépi hang olvassa fel, a mondataid helyén. Külön hangfájl lesz belőle; a videód hangja nem változik.</p>
      <ModuleGate module={speaker} bytes={speakerBytes} name="Felolvasó" object="a felolvasót">A gépeden fut, a szöveged nem megy sehová.</ModuleGate>
      {state ? (
        <>
          <p className="note" aria-live="polite">{state.done < state.of ? `Felolvasom: ${state.done} / ${state.of} mondat${state.done > 2 ? `, még ${formatRemaining((spent / state.done) * (state.of - state.done))}` : ''}. Hagyd nyitva ezt az ablakot.` : 'Összerakom a hangfájlt…'}</p>
          <progress max={state.of} value={state.done} aria-label="Felolvasás állapota" />
          <button type="button" className="choice" onClick={cancel}>Mégse</button>
        </>
      ) : (
        <>
          <fieldset className="sizes">
            <legend>Milyen hang</legend>
            {VOICES.map(([id, label]) => <button type="button" key={id} aria-pressed={voice === id} onClick={() => setVoice(id)}>{label}</button>)}
          </fieldset>
          {(music || effects.length > 0) && (
            <label className="check">
              <input type="checkbox" checked={under} onChange={(e) => setUnder(e.target.checked)} />
              <span><strong>A zene és az effektek is szóljanak alatta</strong><span>Beszéd közben a zene magától lehalkul.</span></span>
            </label>
          )}
          {fresh && <audio controls src={fresh.url} aria-label="Az angol hang" />}
          {fresh
            ? <a className="btn primary big" href={fresh.url} download={`${name}-en.m4a`}><Icon name="save" />Angol hang letöltése (M4A)</a>
            : <button type="button" className="choice strong" disabled={!ready || lines.length === 0} onClick={() => void make()}><Icon name="mic" size={18} />Elkészítem az angol hangot</button>}
          {fresh && <p className="note">Hallgasd meg, mielőtt feltöltöd. A YouTube Studióban más nyelvű hangsávként adható a videóhoz, ha a csatornádon már elérhető ez a lehetőség.</p>}
        </>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {ready && !state && (
        <p className="note small">
          Letöltve: felolvasó, {formatBytes(speakerBytes)} (<a href="https://huggingface.co/hexgrad/Kokoro-82M" target="_blank" rel="noreferrer">Kokoro</a>, Apache 2.0).{' '}
          <button type="button" className="link" onClick={() => void speaker.remove()}>Törlöm a gépről</button>
        </p>
      )}
    </section>
  );
}
