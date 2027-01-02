import { useEffect, useRef, useState } from 'react';
import { isEnhancing, type Enhance } from '../audio/enhance';
import { isPhone } from '../device';
import type { Matrix34 } from '../model/grade';
import type { MusicTrack } from '../export/audio';
import type { Chapters } from '../model/chapters';
import { formatBytes, formatRemaining } from '../model/format';
import { isMuted } from '../model/timeline';
import type { PlacedCover } from '../model/covers';
import type { PlacedInsert } from '../model/inserts';
import type { PlacedLogo } from '../model/logo';
import type { FaceMap } from '../model/faces';
import type { PlacedMove } from '../model/focus';
import type { ProgressBar } from '../picture/bar';
import type { PathPoint } from '../model/path';
import type { Project } from '../model/project';
import type { PlacedShort, ShortFormat, ShortMark } from '../model/shorts';
import type { PlacedSound } from '../model/sounds';
import type { CaptionStyle, PlacedTitle, Title } from '../model/titles';
import type { Clip, Segment, Source } from '../model/types';
import type { Zoom } from '../model/zoom';
import { PictureRenderer } from '../picture/renderer';
import { ChaptersTab } from './ChaptersTab';
import { PackageTab } from './PackageTab';
import { ShortsTab } from './ShortsTab';
import { ThumbnailTab } from './ThumbnailTab';
import { VideoTab } from './VideoTab';
import { NO_CHOICE } from './videoPlan';
import { Icon } from './icons';
import { useExport, type ExportRequest, type SavedItem, type Stage } from './useExport';
import type { ThumbDesign } from '../model/thumbs';
import type { Transcript } from '../model/transcript';
import { saveEnhance, savedEnhance } from '../project/settings';
import { BUNDLE_TYPE, isFootage } from '../project/bundle';

export interface SaveProps {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  /** A lejátszófej helye. */
  time: number;
  zoom: Zoom;
  onZoom: (zoom: Zoom) => void;
  music: MusicTrack | null;
  titles: PlacedTitle[];
  /** A teljes videó képre írt felirata; a Shorts a sajátját használja. */
  subtitles: PlacedTitle[];
  inserts: PlacedInsert[];
  covers: PlacedCover[];
  logo: PlacedLogo | null;
  sounds: PlacedSound[];
  /** A Shorts mozgó keretének pontjai; üres, ha egy helyben áll. */
  framePath: PathPoint[];
  onFramePath: (points: PathPoint[], merge?: string) => void;
  /** A talált arcok, a még át nem nézett részek keresése, és a Shorts arcot követő kerete. */
  faces: FaceMap;
  onSearch: (segments: Segment[]) => void;
  follow: Project['follow'];
  onFollow: (follow: Project['follow']) => void;
  /** Színstílus. */
  look: string | null;
  /** Felvételenként az összeszínezés. */
  grades: Record<string, Matrix34>;
  focuses: PlacedMove[];
  /** A kész videó mérete, és hogy a más alakú darabok széle elmosott legyen-e. */
  size: { width: number; height: number };
  /** Ha nem a fő felvétel alakja, vagy elmosott szél kell, mindent újra kell kódolni. */
  reframed: boolean;
  blurEdges: boolean;
  bar: ProgressBar | null;
  /** Mozgó hanghullám, és a hangok, amikből készül. */
  wave: ExportRequest['wave'];
  /** A Shorts a teljes képet mutatja, elmosott háttérrel. */
  fitShort: boolean;
  onFitShort: (on: boolean) => void;
  format: ShortFormat;
  onFormat: (format: ShortFormat) => void;
  /** Az arcok kitakarását kérte, de van át nem nézett rész. */
  uncheckedFaces: boolean;
  /** Összegyűjtött Shorts-részletek. */
  shorts: PlacedShort[];
  onShorts: (change: (old: ShortMark[]) => ShortMark[]) => void;
  /** A Shorts felirata, a felvételhez kötve. */
  captions: Title[];
  /** Azonos `merge` jelű módosítások egy lépésben vonhatók vissza. */
  onCaptions: (change: (old: Title[]) => Title[], merge?: string) => void;
  spokenColor: string | null;
  captionStyle: CaptionStyle;
  onCaptionStyle: (style: CaptionStyle) => void;
  onSpokenColor: (color: string | null) => void;
  /** A leírt beszéd, és a még hiányzó rész leírása. */
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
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
  start: (request: ExportRequest | ExportRequest[], extras?: () => Promise<File[]>) => void;
}

const canVideo = typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined';
const canSound = typeof AudioDecoder !== 'undefined';

const TABS = [['video', 'Videó'], ['shorts', 'Shorts'], ['thumbnail', 'Bélyegkép'], ['chapters', 'Leírás'], ['package', 'Csomag']] as const;

interface Props extends SaveProps {
  /** Ezzel a füllel nyílik. */
  firstTab: SaveTab;
  /** A képjavítás már bekapcsolva várja. */
  firstPicture: boolean;
  chapters: Chapters;
  onChapters: (chapters: Chapters, merge?: string) => void;
  about: string;
  onAbout: (text: string) => void;
  headline: string;
  onHeadline: (text: string) => void;
  thumbs: ThumbDesign[];
  onThumbs: (thumbs: ThumbDesign[], merge?: string) => void;
  /** A teljes videó feliratai, nyelvenként. */
  scripts: { end: string; name: string; lines: Title[] }[];
  /** Elkészült egy nézőpéldány; az időkódjai ehhez a vágáshoz tartoznak. */
  onStamped: () => void;
  /** Átnézés mentés előtt, külön ablakban. */
  onCheck: () => void;
  /** A félkész projekt egy fájlban; `withFootage`: a videókkal együtt. */
  onPack: (withFootage: boolean) => File;
  onClose: () => void;
}

export type SaveTab = (typeof TABS)[number][0];

export function SaveDialog({ firstTab, firstPicture, chapters, onChapters, about, onAbout, headline, onHeadline, thumbs, onThumbs, scripts, onStamped, onCheck, onPack, onClose, ...props }: Props) {
  const { clips, sources, music, inserts, sounds } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const { stage, start, cancel, finish, reset } = useExport(onStamped);
  const [tab, setTab] = useState<SaveTab>(firstTab);
  const [wanted, setWanted] = useState(savedEnhance);
  const [wantsPicture, setWantsPicture] = useState(firstPicture);
  const [choice, setChoice] = useState(NO_CHOICE);
  const [canPicture] = useState(() => canVideo && PictureRenderer.supported());

  useEffect(() => dialog.current?.showModal(), []);

  const audible = clips.some((c) => !isMuted(c) && sources.get(c.sourceId)!.hasAudio);
  const canEncode = canVideo && (canSound || (!audible && !music && sounds.length === 0 && !inserts.some(({ insert }) => insert.sound)));
  const settings: SaveSettings = {
    audible, canVideo, canSound, canEncode, canPicture, wanted,
    onWanted: (next) => {
      setWanted(next);
      saveEnhance(next);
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
        <h2 id="export-title">{stage.name === 'saved' ? finishedTitle(stage.items) : running ? `Készül a videó${stage.part ? ` (${stage.part})` : ''}` : 'Mentés'}</h2>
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
          {props.uncheckedFaces && tab !== 'chapters' && <p className="error" role="alert">Az arcok kitakarását kérted, de van a videóban rész, amit még nem néztem át: ott minden arc látszik. A Több eszköz, Kitakarás alatt indíthatod el.</p>}
          {tab === 'video' && <button type="button" className="choice" onClick={onCheck}><Icon name="checkup" size={20} />Előbb átnézem, nem maradt-e benne hiba</button>}
          {tab === 'video' && <><VideoTab {...props} {...settings} choice={choice} onChoice={setChoice} /><ProjectExport sources={sources} onPack={(all) => finish(onPack(all))} /></>}
          {tab === 'shorts' && <ShortsTab {...props} {...settings} />}
          {tab === 'thumbnail' && <ThumbnailTab {...props} canPicture={canPicture} designs={thumbs} onDesigns={onThumbs} onReady={finish} headline={headline} onHeadline={onHeadline} />}
          {tab === 'package' && <PackageTab {...props} {...settings} choice={choice} chapters={chapters} about={about} thumbs={thumbs} scripts={scripts} />}
          {tab === 'chapters' && <ChaptersTab {...props} value={chapters} onChange={onChapters} about={about} onAbout={onAbout} headline={headline} onHeadline={onHeadline} script={scripts.find((s) => s.end === '')?.lines ?? []} />}
        </>
      )}

      {running && <Progress {...stage} onCancel={cancel} />}
      {stage.name === 'saved' && <Saved items={stage.items} onClose={() => dialog.current?.close()} onBack={reset} />}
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

/** Másik gépen vagy telefonon folytatáshoz. */
function ProjectExport({ sources, onPack }: { sources: Map<string, Source>; onPack: (withFootage: boolean) => void }) {
  const footage = [...sources.values()].filter(isFootage);
  const size = footage.reduce((sum, s) => sum + s.file.size, 0);
  const [withFootage, setWithFootage] = useState(size < 300e6);
  return (
    <details className="transfer">
      <summary>Másik gépen vagy telefonon folytatom</summary>
      <p className="note">Egy fájlba kerül a félkész vágás a címekkel, a zenével és a többivel. A másik gépen a kezdőlapon nyithatod meg.</p>
      <label className="check">
        <input type="checkbox" checked={withFootage} onChange={(e) => setWithFootage(e.target.checked)} />
        <span><strong>A videókkal együtt ({formatBytes(size)})</strong><span>Nélkülük kicsi a fájl, de a videókat a másik gépre is át kell vinned.</span></span>
      </label>
      <button type="button" className="choice" onClick={() => onPack(withFootage)}><Icon name="save" size={20} />Projektfájl készítése</button>
    </details>
  );
}

function finishedTitle([first, ...more]: SavedItem[]) {
  if (more.some(({ name }) => name.split('.').pop() !== first.name.split('.').pop())) return 'Kész a csomag';
  if (more.length > 0) return `Kész mind a ${more.length + 1} ${first.file?.type.startsWith('image/') ? 'bélyegkép' : 'videó'}`;
  if (first.file?.type.startsWith('image/')) return 'Kész a bélyegkép';
  if (first.sound) return 'Kész a hangfájl';
  return first.file?.type === BUNDLE_TYPE ? 'Kész a projektfájl' : 'Kész a videó';
}

function Saved({ items, onClose, onBack }: { items: SavedItem[]; onClose: () => void; onBack: () => void }) {
  const [urls, setUrls] = useState<(string | null)[]>([]);
  useEffect(() => {
    const created = items.map(({ file }) => file && URL.createObjectURL(file));
    setUrls(created);
    return () => created.forEach((url) => url && URL.revokeObjectURL(url));
  }, [items]);
  const files = items.flatMap(({ file }) => file ?? []);
  /** A galériába csak kép és videó való. */
  const media = files.filter(({ type }) => /^(video|image|audio)/.test(type));
  const shared = media.length > 0 ? media : files;
  const shareable = files.length > 0 && isPhone() && navigator.canShare?.({ files: shared });
  const again = <button type="button" className="btn big" onClick={onBack}>Mást is mentek</button>;

  if (files.length === 0) {
    return (
      <>
        <p className="note">Elmentve ide: <strong>{items.map(({ name }) => name).join(', ')}</strong></p>
        <button type="button" className="btn primary big" onClick={onClose}>Rendben</button>
        {again}
      </>
    );
  }
  const only = files.length === 1 ? files[0] : null;
  return (
    <>
      {only && urls[0] && only.type.startsWith('image/') && <img className="result" src={urls[0]} alt="Az elkészült bélyegkép" />}
      {only && urls[0] && only.type.startsWith('video/') && <video className="result" src={urls[0]} controls playsInline />}
      {only && urls[0] && only.type.startsWith('audio/') && <audio className="result" src={urls[0]} controls />}
      {shareable && (
        <button type="button" className="btn primary big" onClick={() => navigator.share({ files: shared }).catch(() => {})}>
          <Icon name="share" />Mentés a galériába vagy megosztás
        </button>
      )}
      {items.map(({ file, name }, i) => file && (
        <div key={name} className="saved-item">
          <p className="note">{name} · {formatBytes(file.size)}</p>
          {urls[i] && <a className={`btn big${shareable || !only ? '' : ' primary'}`} href={urls[i]} download={name}><Icon name="save" />Letöltés</a>}
        </div>
      ))}
      {again}
    </>
  );
}
