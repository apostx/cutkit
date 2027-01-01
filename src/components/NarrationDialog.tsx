import { useEffect, useRef, useState } from 'react';
import { NARRATION_LUFS } from '../audio/music';
import { measureSong } from '../export/client';
import { probe } from '../media/probe';
import { formatTime } from '../model/format';
import type { SoundDraft } from '../model/sounds';
import { totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  onKeep: (from: number, draft: SoundDraft, media: Source) => void;
  onClose: () => void;
}

interface Take {
  file: File;
  from: number;
  /** Ennyivel előbb indult a felvétel, mint a videó. */
  lead: number;
  length: number;
}

const microphoneError = (error: unknown) => {
  const name = (error as DOMException).name;
  if (name === 'NotAllowedError') return 'A böngésző nem kapott engedélyt a mikrofonhoz. A címsor melletti ikonnál engedélyezheted.';
  if (name === 'NotFoundError') return 'Nem találtam mikrofont.';
  return `A felvétel nem indult el: ${(error as Error).message}`;
};

export function NarrationDialog({ clips, sources, time, onKeep, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const total = totalDuration(clips);
  const [now, setNow] = useState(time >= total - 0.5 ? 0 : time);
  const [state, setState] = useState<'ready' | 'recording' | 'busy'>('ready');
  const [take, setTake] = useState<Take | null>(null);
  const [listening, setListening] = useState<HTMLAudioElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clock = useRef({ recording: 0, film: 0, from: 0, now: 0 });
  clock.current.now = now;

  useEffect(() => dialog.current?.showModal(), []);
  const release = () => recorder.current?.stream.getTracks().forEach((track) => track.stop());
  useEffect(() => () => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
    release();
  }, []);

  const silence = () => {
    listening?.pause();
    setListening(null);
  };

  const record = async () => {
    silence();
    setTake(null);
    setError(null);
    setState('busy');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
      const r = new MediaRecorder(stream);
      recorder.current = r;
      const chunks: Blob[] = [];
      const from = clock.current.now >= total - 0.3 ? 0 : clock.current.now;
      r.ondataavailable = (event) => chunks.push(event.data);
      r.onstart = () => {
        clock.current = { ...clock.current, recording: performance.now(), film: 0, from };
        setState('recording');
        player.current?.seek(from);
        player.current?.play();
      };
      r.onstop = () => {
        release();
        const { recording, film } = clock.current;
        const type = r.mimeType.split(';')[0] || 'audio/webm';
        const length = clock.current.now - from;
        setState('ready');
        if (film === 0 || length < 0.3) return setError('Ez túl rövid volt, próbáld újra.');
        setTake({ file: new File(chunks, `narracio.${type.includes('mp4') ? 'm4a' : 'webm'}`, { type }), from, lead: (film - recording) / 1000, length });
      };
      r.start();
    } catch (problem) {
      release();
      setState('ready');
      setError(microphoneError(problem));
    }
  };

  const stop = () => {
    player.current?.pause();
    if (recorder.current?.state === 'recording') recorder.current.stop();
  };

  const listen = () => {
    if (!take) return;
    const audio = new Audio(URL.createObjectURL(take.file));
    audio.currentTime = take.lead;
    setListening(audio);
    player.current?.seek(take.from);
    player.current?.play();
    audio.play().catch(() => {});
  };

  const keep = async () => {
    if (!take) return;
    silence();
    player.current?.pause();
    setState('busy');
    try {
      const media: Source = { ...(await probe(take.file)), name: 'Narráció' };
      const { loudness } = await measureSong(take.file, new AbortController().signal);
      // Halk mikrofonnál is érthető legyen, de a zajt ne emelje az egekbe.
      const gain = Math.min(8, Math.max(0.25, 10 ** ((NARRATION_LUFS - loudness) / 20)));
      onKeep(take.from, { kind: 'voice', name: 'Narráció', mediaId: media.id, start: take.lead, length: Math.min(take.length, media.duration - take.lead), gain }, media);
      dialog.current?.close();
    } catch (problem) {
      setState('ready');
      setError((problem as Error).message);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="narration-title" onClose={onClose} onCancel={(e) => { if (state === 'recording') e.preventDefault(); }}>
      <div className="sheet-head">
        <h2 id="narration-title">Narráció</h2>
        {state !== 'recording' && <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>}
      </div>
      <MiniPlayer ref={player} clips={clips} sources={sources} time={now} silent onTime={(t) => {
        // Az első továbblépő kocka: innentől megy együtt a videó és a felvétel.
        if (state === 'recording' && clock.current.film === 0 && t > clock.current.from + 0.001) {
          clock.current.film = performance.now() - (t - clock.current.from) * 1000;
        }
        setNow(t);
      }} onPlaying={(playing) => {
        if (playing) return;
        if (state === 'recording') stop();
        silence();
      }} />
      {error && <p className="error" role="alert">{error}</p>}
      {state === 'recording' ? (
        <>
          <p className="recording" role="status"><span />Felvétel: {formatTime(now - clock.current.from)}</p>
          <button type="button" className="btn accent big" onClick={stop}><Icon name="stop" />Kész, állj</button>
        </>
      ) : take ? (
        <>
          <p className="note">Felvettem {formatTime(take.length)} hosszan, innen: {formatTime(take.from)}. Alatta a videó hangja és a zene lehalkul.</p>
          <div className="title-actions">
            <button type="button" className="btn big" disabled={state === 'busy'} onClick={listening ? () => { player.current?.pause(); } : listen}><Icon name={listening ? 'pause' : 'play'} size={20} />{listening ? 'Állj' : 'Visszahallgatom'}</button>
            <button type="button" className="btn big" disabled={state === 'busy'} onClick={record}><Icon name="mic" size={20} />Újra</button>
          </div>
          <button type="button" className="btn primary big" disabled={state === 'busy'} onClick={keep}><Icon name="check" />Megtartom</button>
        </>
      ) : (
        <>
          <p className="note">Állj oda, ahonnan beszélni szeretnél. Felvétel közben a videó hang nélkül megy, te pedig nézed és mondod hozzá.</p>
          <button type="button" className="btn accent big" disabled={state === 'busy'} onClick={record}><Icon name="mic" />Felvétel indítása innen: {formatTime(now)}</button>
        </>
      )}
    </dialog>
  );
}
