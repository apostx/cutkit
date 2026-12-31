import { useEffect, useMemo, useRef, useState } from 'react';
import { isEnhancing, type Enhance } from '../audio/enhance';
import { isPhone } from '../device';
import { ExportCanceled, clearStoredExports, startExport, type Destination, type RunningExport } from '../export/client';
import { checkFast, type FastCheck } from '../export/check';
import { formatBytes, formatRemaining, resolutionLabel } from '../model/format';
import { toSegments, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { PictureRenderer } from '../picture/renderer';
import { countJumps, type Zoom } from '../model/zoom';
import { PictureOptions } from './PictureOptions';
import { ZoomOptions } from './ZoomOptions';
import { SoundOptions } from './SoundOptions';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  /** A lejátszófej helye: a hang innen hallgatható meg. */
  time: number;
  zoom: Zoom;
  onZoom: (zoom: Zoom) => void;
  onClose: () => void;
}

type Stage =
  | { name: 'setup'; error?: string }
  | { name: 'running'; step: 'picture' | 'sound' | 'video'; done: number; total: number; startedAt: number }
  | { name: 'saved'; file: File | null; fileName: string };

interface SaveFilePicker {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
}

const canVideo = typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined';
/** Hangot kódolni WASM-mal is tudunk, kicsomagolni viszont a böngészőnek kell (iPhone-on iOS 26-tól). */
const canSound = typeof AudioDecoder !== 'undefined';

const SOUND_KEY = 'cutkit-hang';
function savedEnhance(): Enhance {
  try {
    const saved = JSON.parse(localStorage.getItem(SOUND_KEY) ?? '{}') as Partial<Enhance>;
    return { level: saved.level === true, denoise: saved.denoise === true };
  } catch {
    return { level: false, denoise: false };
  }
}
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Kimeneti méretek: az eredeti, és az annál kisebb szokásosak. A rövidebb oldal számít, így álló videónál is jó. */
function sizeOptions(source: Source) {
  const short = Math.min(source.width, source.height);
  const targets = [short, ...[2160, 1080, 720].filter((s) => s < short)].slice(0, 3);
  return targets.map((target) => {
    const scale = target / short;
    const width = even(source.width * scale);
    const height = even(source.height * scale);
    return { width, height, label: resolutionLabel(width, height) };
  });
}

function bitrateFor(width: number, height: number, frameRate: number, sources: Source[]) {
  const wanted = width * height * Math.min(frameRate, 60) ** 0.75 * 0.45;
  // Az eredetinél sokkal nagyobb adatsebességnek nincs értelme. A kétszerese azért kell,
  // mert a HEVC felvétel H.264-ben nagyjából ennyivel több adatból lesz ugyanolyan szép.
  const original = Math.max(...sources.map((s) => (s.file.size * 8) / s.duration));
  return Math.round(Math.min(Math.max(wanted, 1.5e6), Math.max(original * 2, 2e6)));
}

export function ExportDialog({ clips, sources, time, zoom, onZoom, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const running = useRef<RunningExport | null>(null);
  const [stage, setStage] = useState<Stage>({ name: 'setup' });
  const [fast, setFast] = useState<FastCheck | null>(null);
  const [choice, setChoice] = useState<'fast' | 'precise' | null>(null);
  const [sizeIndex, setSizeIndex] = useState(0);
  const [wanted, setWanted] = useState(savedEnhance);
  const [wantsPicture, setWantsPicture] = useState(false);

  const segments = useMemo(() => toSegments(clips), [clips]);
  const used = useMemo(() => [...new Set(clips.map((c) => c.sourceId))].map((id) => sources.get(id)!), [clips, sources]);
  const sizes = useMemo(() => sizeOptions(used[0]), [used]);
  const duration = totalDuration(clips);

  useEffect(() => dialog.current?.showModal(), []);

  const busy = stage.name === 'running';
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  useEffect(() => {
    let stale = false;
    setFast(null);
    checkFast(segments, sources).then((result) => { if (!stale) setFast(result); });
    return () => { stale = true; };
  }, [segments, sources]);

  const audible = clips.some((c) => !c.muted && sources.get(c.sourceId)!.hasAudio);
  const enhance = audible && canSound && isEnhancing(wanted) ? wanted : null;
  const changeEnhance = (next: Enhance) => {
    setWanted(next);
    try {
      localStorage.setItem(SOUND_KEY, JSON.stringify(next)); // legközelebb is ez legyen
    } catch {
      // Privát ablakban nem baj, ha nem jegyzi meg.
    }
  };

  const canEncode = canVideo && (canSound || !audible);
  const [canPicture] = useState(() => canVideo && PictureRenderer.supported());
  const picture = wantsPicture && canPicture && canEncode;
  const jumps = countJumps(segments);
  const zooming = zoom.on && jumps > 0 && canPicture && canEncode;
  /** Ezekhez minden képkockát át kell rajzolni. */
  const redraw = picture || zooming;
  const fastOk = !redraw && fast?.ok === true && (fast.audio !== 'encode' || canSound);
  // Ha a gyors mentés majdnem pontos, az a jobb választás: nem romlik a minőség, és nem kell várni.
  // Hosszú vagy 4K anyagnál nagyobb eltérést is megér, mert ott az újrakódolás akár órákig tarthat.
  const heavy = Math.max(...used.map((s) => s.width * s.height)) * duration > 1920 * 1080 * 300;
  const tolerance = canEncode ? (heavy ? 2 : 0.5) : Infinity;
  const mode = redraw ? 'precise' : choice ?? (fastOk && fast.drift <= tolerance ? 'fast' : 'precise');

  const size = sizes[sizeIndex];
  const bitrate = bitrateFor(size.width, size.height, Math.max(...used.map((s) => s.frameRate)), used);
  const estimate = mode === 'fast'
    ? segments.reduce((sum, s) => {
      const source = sources.get(s.sourceId)!;
      return sum + (source.file.size * (s.out - s.in)) / source.duration;
    }, 0)
    : ((bitrate + 192_000) * duration) / 8;

  const begin = async () => {
    const name = `${used[0].name}-vagott.mp4`;
    const picker = (window as SaveFilePicker).showSaveFilePicker;
    let destination: Destination;
    if (picker && !isPhone()) {
      try {
        const handle = await picker.call(window, {
          suggestedName: name,
          types: [{ description: 'MP4 videó', accept: { 'video/mp4': ['.mp4'] } }],
        });
        for (const s of used) {
          if (await isSameFile(handle, s.file)) {
            setStage({ name: 'setup', error: 'Az eredeti videót nem lehet felülírni, amíg dolgozol vele. Adj meg másik fájlnevet.' });
            return;
          }
        }
        destination = { kind: 'file', handle };
      } catch (error) {
        if ((error as DOMException).name === 'AbortError') return;
        throw error;
      }
    } else {
      if (!navigator.storage?.getDirectory) {
        setStage({ name: 'setup', error: 'Ez a böngésző nem ad tárhelyet a mentéshez. Privát ablak helyett nyisd meg normál ablakban, vagy frissítsd a böngészőt.' });
        return;
      }
      await clearStoredExports();
      const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
      if (estimate > quota - usage) {
        setStage({ name: 'setup', error: `Ehhez kb. ${formatBytes(estimate)} hely kell, de a böngésző csak ${formatBytes(Math.max(0, quota - usage))}-ot ad. Szabadíts fel tárhelyet, vagy válassz kisebb felbontást.` });
        return;
      }
      destination = { kind: 'storage', name };
    }

    const startedAt = performance.now();
    let videoStartedAt: number | null = null;
    setStage({ name: 'running', step: picture ? 'picture' : enhance ? 'sound' : 'video', done: 0, total: duration, startedAt });
    // Ne aludjon el a képernyő mentés közben: telefonon az leállítaná.
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      const job = startExport({
        segments, sources, destination, enhance, picture, zoom: zooming ? zoom : null,
        precise: mode === 'precise' ? { ...size, bitrate } : null,
        smart: mode === 'fast' && fast?.ok === true && fast.smart,
        onAnalysis: (step, ratio) => setStage({ name: 'running', step, done: ratio, total: 1, startedAt }),
        onProgress: (done, total) => {
          videoStartedAt ??= performance.now();
          setStage({ name: 'running', step: 'video', done, total, startedAt: videoStartedAt });
        },
      });
      running.current = job;
      const file = await job.result;
      setStage({ name: 'saved', file, fileName: destination.kind === 'file' ? destination.handle.name : name });
    } catch (error) {
      setStage({ name: 'setup', error: error instanceof ExportCanceled ? undefined : (error as Error).message });
    } finally {
      running.current = null;
      void lock?.release();
    }
  };

  const start = () => {
    begin().catch((error) => setStage({ name: 'setup', error: (error as Error).message }));
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="export-title" onClose={onClose}
      onCancel={(e) => { if (running.current) e.preventDefault(); }}>
      <div className="sheet-head">
        <h2 id="export-title">{stage.name === 'saved' ? 'Kész a videó' : stage.name === 'running' ? 'Készül a videó' : 'Mentés'}</h2>
        {stage.name !== 'running' && (
          <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        )}
      </div>

      {stage.name === 'setup' && (
        <>
          <div role="radiogroup" aria-label="Mentés módja" className="options">
            <label className={`option${mode === 'fast' ? ' on' : ''}${fast && !fastOk ? ' off' : ''}`}>
              <input type="radio" name="mode" checked={mode === 'fast'} disabled={!fastOk} onChange={() => setChoice('fast')} />
              <span>
                <strong>Gyors</strong>
                <span>{redraw ? `Most nem választható: ${zooming ? 'a vágások elrejtéséhez' : 'a képjavításhoz'} minden képkockát újra kell kódolni.` : fastText(fast, fastOk, enhance !== null)}</span>
              </span>
            </label>
            <label className={`option${mode === 'precise' ? ' on' : ''}${canEncode ? '' : ' off'}`}>
              <input type="radio" name="mode" checked={mode === 'precise'} disabled={!canEncode} onChange={() => setChoice('precise')} />
              <span>
                <strong>Újrakódolás</strong>
                <span>{canEncode
                  ? 'Választható felbontás, képkockára pontos vágás. A teljes videó újra elkészül, ez tovább tart.'
                  : canVideo
                    ? 'Ez a böngésző még nem tudja feldolgozni a videó hangját. Frissítsd (iPhone-on iOS 26 kell), vagy némítsd el a videót.'
                    : 'Ez a böngésző nem tud videót kódolni. Frissítsd, vagy próbáld Chrome-mal.'}</span>
              </span>
            </label>
          </div>
          {mode === 'precise' && sizes.length > 1 && (
            <fieldset className="sizes">
              <legend>Felbontás</legend>
              {sizes.map((s, i) => (
                <button type="button" key={s.label} aria-pressed={i === sizeIndex} onClick={() => setSizeIndex(i)}>{s.label}</button>
              ))}
            </fieldset>
          )}
          {canPicture && canEncode && (
            <PictureOptions segments={segments} sources={sources} time={time} checked={picture} onChange={setWantsPicture} />
          )}
          {canPicture && canEncode && jumps > 0 && (
            <ZoomOptions segments={segments} sources={sources} jumps={jumps} value={zoom} onChange={onZoom} />
          )}
          {audible && canSound && (
            <SoundOptions segments={segments} sources={sources} time={time} value={wanted} onChange={changeEnhance} />
          )}
          <div className="sheet-foot">
            {stage.error && <p className="error" role="alert">{stage.error}</p>}
            <p className="note">Várható méret: kb. {formatBytes(estimate)}. Hagyd nyitva az oldalt, amíg elkészül.</p>
            <button type="button" className="btn primary big" disabled={!fast || (mode === 'fast' ? !fastOk : !canEncode)} onClick={start}>
              Videó elkészítése
            </button>
          </div>
        </>
      )}

      {stage.name === 'running' && <Progress {...stage} onCancel={() => running.current?.cancel()} />}

      {stage.name === 'saved' && <Saved file={stage.file} fileName={stage.fileName} onClose={() => dialog.current?.close()} />}
    </dialog>
  );
}

/** Név, méret és módosítás alapján: a kiválasztott cél az egyik eredeti videó-e? */
async function isSameFile(handle: FileSystemFileHandle, file: File) {
  const existing = await handle.getFile();
  return existing.size > 0 && existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified;
}

function fastText(fast: FastCheck | null, ok: boolean, enhanced: boolean) {
  if (!fast) return 'Ellenőrzöm a vágási pontokat…';
  if (!fast.ok) return `Most nem választható. ${fast.reason}`;
  if (!ok) return 'Most nem választható: a némításhoz a hangot újra kellene kódolni, és ezt ez a böngésző nem tudja.';
  const base = enhanced ? 'A kép az eredeti marad, csak a hang készül újra.' : 'Eredeti minőség és felbontás, gyorsan kész.';
  if (fast.drift < 0.05) return `${base} A vágások képkockára pontosak.`;
  return `${base} A vágások legfeljebb ${fast.drift.toLocaleString('hu', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} másodperccel csúszhatnak el.`;
}

function Progress({ step, done, total, startedAt, onCancel }: Extract<Stage, { name: 'running' }> & { onCancel: () => void }) {
  const ratio = Math.min(1, done / total);
  const elapsed = (performance.now() - startedAt) / 1000;
  const remaining = ratio > 0.02 && elapsed > 2 ? (elapsed / ratio) * (1 - ratio) : null;
  return (
    <>
      <div className="percent" aria-live="off">{Math.floor(ratio * 100)}%</div>
      <progress max={1} value={ratio} aria-label="Mentés állapota" />
      <p className="note">
        {step !== 'video' ? `Most a ${step === 'sound' ? 'hangot' : 'képet'} elemzem, utána jön a videó.`
          : remaining === null ? 'Hátralévő idő becslése…' : `Még ${formatRemaining(remaining)}.`}
        {' '}Ne válts másik alkalmazásra, amíg el nem készül.
      </p>
      <button type="button" className="btn big" onClick={onCancel}>Megszakítás</button>
    </>
  );
}

function Saved({ file, fileName, onClose }: { file: File | null; fileName: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return;
    const created = URL.createObjectURL(file);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [file]);
  const shareable = file !== null && isPhone() && navigator.canShare?.({ files: [file] });

  if (!file) {
    return (
      <>
        <p className="note">Elmentve ide: <strong>{fileName}</strong></p>
        <button type="button" className="btn primary big" onClick={onClose}>Rendben</button>
      </>
    );
  }
  return (
    <>
      {url && <video className="result" src={url} controls playsInline />}
      <p className="note">{fileName} · {formatBytes(file.size)}</p>
      {shareable && (
        <button type="button" className="btn primary big" onClick={() => navigator.share({ files: [file] }).catch(() => {})}>
          <Icon name="share" />Mentés a galériába vagy megosztás
        </button>
      )}
      {url && <a className={`btn big${shareable ? '' : ' primary'}`} href={url} download={fileName}><Icon name="save" />Letöltés</a>}
    </>
  );
}
