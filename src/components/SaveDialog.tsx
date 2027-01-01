import { useEffect, useRef, useState } from 'react';
import { isEnhancing, type Enhance } from '../audio/enhance';
import { isPhone } from '../device';
import type { MusicTrack } from '../export/audio';
import type { Chapters } from '../model/chapters';
import { formatBytes, formatRemaining } from '../model/format';
import { isMuted } from '../model/timeline';
import type { PlacedCover } from '../model/covers';
import type { PlacedInsert } from '../model/inserts';
import type { PlacedLogo } from '../model/logo';
import type { PathPoint } from '../model/path';
import type { PlacedSound } from '../model/sounds';
import type { PlacedTitle, Title } from '../model/titles';
import type { Clip, Source } from '../model/types';
import type { Zoom } from '../model/zoom';
import { PictureRenderer } from '../picture/renderer';
import { ChaptersTab } from './ChaptersTab';
import { ShortsTab } from './ShortsTab';
import { ThumbnailTab } from './ThumbnailTab';
import { VideoTab } from './VideoTab';
import { Icon } from './icons';
import { useExport, type ExportRequest, type Stage } from './useExport';

export interface SaveProps {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  /** A lejátszófej helye. */
  time: number;
  zoom: Zoom;
  onZoom: (zoom: Zoom) => void;
  music: MusicTrack | null;
  titles: PlacedTitle[];
  inserts: PlacedInsert[];
  covers: PlacedCover[];
  logo: PlacedLogo | null;
  sounds: PlacedSound[];
  /** A Shorts mozgó keretének pontjai; üres, ha egy helyben áll. */
  framePath: PathPoint[];
  onFramePath: (points: PathPoint[], merge?: string) => void;
  /** A Shorts felirata, a felvételhez kötve. */
  captions: Title[];
  /** Azonos `merge` jelű módosítások egy lépésben vonhatók vissza. */
  onCaptions: (change: (old: Title[]) => Title[], merge?: string) => void;
}

/** Amit minden mentés közösen használ: mit tud a böngésző, és mit kért a felhasználó. */
export interface SaveSettings {
  audible: boolean;
  canVideo: boolean;
  /** Hangot kódolni WASM-mal is tudunk, kicsomagolni viszont a böngészőnek kell (iPhone-on iOS 26-tól). */
  canSound: boolean;
  canEncode: boolean;
  canPicture: boolean;
  wanted: Enhance;
  onWanted: (enhance: Enhance) => void;
  /** Null, ha a hang nem változik. */
  enhance: Enhance | null;
  picture: boolean;
  onPicture: (on: boolean) => void;
  error?: string;
  start: (request: ExportRequest) => void;
}

const canVideo = typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined';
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

const TABS = [['video', 'Videó'], ['shorts', 'Shorts'], ['thumbnail', 'Bélyegkép'], ['chapters', 'Fejezetek']] as const;

interface Props extends SaveProps {
  chapters: Chapters;
  onChapters: (chapters: Chapters, merge?: string) => void;
  onClose: () => void;
}

export function SaveDialog({ chapters, onChapters, onClose, ...props }: Props) {
  const { clips, sources, music, inserts, sounds } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const { stage, start, cancel, finish, reset } = useExport();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('video');
  const [wanted, setWanted] = useState(savedEnhance);
  const [wantsPicture, setWantsPicture] = useState(false);
  const [canPicture] = useState(() => canVideo && PictureRenderer.supported());

  useEffect(() => dialog.current?.showModal(), []);

  const audible = clips.some((c) => !isMuted(c) && sources.get(c.sourceId)!.hasAudio);
  const canEncode = canVideo && (canSound || (!audible && !music && sounds.length === 0 && !inserts.some(({ insert }) => insert.sound)));
  const settings: SaveSettings = {
    audible, canVideo, canSound, canEncode, canPicture, wanted,
    onWanted: (next) => {
      setWanted(next);
      try {
        localStorage.setItem(SOUND_KEY, JSON.stringify(next)); // legközelebb is ez legyen
      } catch {
        // Privát ablakban nem baj, ha nem jegyzi meg.
      }
    },
    enhance: audible && canSound && isEnhancing(wanted) ? wanted : null,
    picture: wantsPicture && canPicture && canEncode,
    onPicture: setWantsPicture,
    error: stage.name === 'setup' ? stage.error : undefined,
    start,
  };

  const running = stage.name === 'running';
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="export-title" onClose={onClose}
      onCancel={(e) => { if (running) e.preventDefault(); }}>
      <div className="sheet-head">
        <h2 id="export-title">{stage.name === 'saved' ? (stage.file?.type.startsWith('image/') ? 'Kész a bélyegkép' : 'Kész a videó') : running ? 'Készül a videó' : 'Mentés'}</h2>
        {!running && (
          <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        )}
      </div>

      {stage.name === 'setup' && (
        <>
          <div className="tabs" role="tablist" aria-label="Mit szeretnél menteni?">
            {TABS.map(([id, label]) => (
              <button type="button" key={id} role="tab" aria-selected={tab === id} onClick={() => { reset(); setTab(id); }}>{label}</button>
            ))}
          </div>
          {tab === 'video' && <VideoTab {...props} {...settings} />}
          {tab === 'shorts' && <ShortsTab {...props} {...settings} />}
          {tab === 'thumbnail' && <ThumbnailTab {...props} canPicture={canPicture} onReady={finish} />}
          {tab === 'chapters' && <ChaptersTab {...props} value={chapters} onChange={onChapters} />}
        </>
      )}

      {running && <Progress {...stage} onCancel={cancel} />}
      {stage.name === 'saved' && <Saved file={stage.file} fileName={stage.fileName} onClose={() => dialog.current?.close()} onBack={reset} />}
    </dialog>
  );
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

function Saved({ file, fileName, onClose, onBack }: { file: File | null; fileName: string; onClose: () => void; onBack: () => void }) {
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
        <button type="button" className="btn big" onClick={onBack}>Mást is mentek</button>
      </>
    );
  }
  return (
    <>
      {url && (file.type.startsWith('image/') ? <img className="result" src={url} alt="Az elkészült bélyegkép" /> : <video className="result" src={url} controls playsInline />)}
      <p className="note">{fileName} · {formatBytes(file.size)}</p>
      {shareable && (
        <button type="button" className="btn primary big" onClick={() => navigator.share({ files: [file] }).catch(() => {})}>
          <Icon name="share" />Mentés a galériába vagy megosztás
        </button>
      )}
      {url && <a className={`btn big${shareable ? '' : ' primary'}`} href={url} download={fileName}><Icon name="save" />Letöltés</a>}
      <button type="button" className="btn big" onClick={onBack}>Mást is mentek</button>
    </>
  );
}
