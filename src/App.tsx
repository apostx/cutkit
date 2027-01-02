import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from 'react';
import { Guide } from './components/Guide';
import type { GuideKind } from './components/guides';
import { LookContext, LookFilters } from './components/Looks';
import { gradeOf, type Tint } from './model/grade';
import { registerLut } from './model/looks';
import { STRENGTHS, nudgeAt, nudgeMatrix, type Strength } from './picture/steady';
import { PictureRenderer } from './picture/renderer';
import { canRecordCamera, canRecordScreen } from './capture/possible';
import type { Recorded } from './capture/record';
import { derive } from './export/derive';
import { turnFile, type Turn } from './media/turn';
import { EMPTY_PROJECT, oneCamera, swapClip, turnSource, twoCameras } from './model/project';
import { saveEnhance } from './project/settings';
import { ALL_TOOLS, useHabits, usePins, type ToolId, type ToolState } from './components/tools';
import { ReportContext } from './components/Trouble';
import { noteProblem } from './log';
import type { SaveTab } from './components/SaveDialog';
import { ProxyPill } from './components/ProxyPill';
import { SpeechPill } from './components/SpeechModule';
import { SearchPill } from './components/FaceSearch';
import { cancelSearch, startSearch, toSearch } from './faces/search';
import { FACES_ID, coverFaces } from './model/faces';
import { WritingPill } from './components/Writing';
import { speechPossible } from './speech/manager';
import { cancelWriting, startWriting } from './speech/writer';
import { lazily } from './components/lazily';
import { Start } from './components/Start';
import { Timeline, type TimelineHandle } from './components/Timeline';
import { Icon, Logo, type IconName } from './components/icons';
import { planMusic, type Speech } from './audio/music';
import { placeSound } from './audio/pcm';
import { clearStoredExports, findBeats, measureMotion, measureSong, measureSpeech } from './export/client';
import { isPhone } from './device';
import { ThumbStore } from './media/ThumbStore';
import { probe } from './media/probe';
import { cancelProxies, findProxies, finishedProxies, makeProxies, removeProxies, wantsProxy } from './media/proxy';
import { WaveStore } from './media/waves';
import { commandOf, fasterPace, type Command } from './model/keys';
import { formatTime, resolutionLabel } from './model/format';
import { emptyHistory, historyReducer, type Change } from './model/history';
import { MIN_CLIP, append, canSplit, clipLength, clipStart, stillClip, freeze, gainOf, isMuted, locate, mainSourceId, move, newId, remove, removeRanges, setFreeze, gentlePace, setGain, setSpeed, speedOf, split, toSegments, totalDuration, trim, duplicate, setFades } from './model/timeline';
import type { Clip, Source, Segment, Music } from './model/types';
import { placeCovers } from './model/covers';
import { withTracks } from './model/tags';
import { bridgeRoom, placeBridges, setBridge } from './model/bridges';
import { nearestCut, placeDissolves, setDissolve } from './model/dissolves';
import { logoRange } from './model/logo';
import { WARPS, warpTime, type WarpKind } from './model/warp';
import { placeDrifts, focusAtTime, placeFocuses } from './model/focus';
import { canWiden, frameSize, hasOddClip } from './model/frame';
import { copySettings, copyTargets } from './model/copy';
import { noteAt, placeNotes } from './model/notes';
import { insertAt, joinParts, placeInserts } from './model/inserts';
import { placeSounds, soundAt, withDubs } from './model/sounds';
import { placeShorts } from './model/shorts';
import { DEFAULT_COLOR, placeTitles, titleAt, type TitleLook, type Title } from './model/titles';
import { chapterCards } from './model/chapters';
import { hushed } from './model/transcript';
import { beepSound, toWav } from './audio/effects';
import { SongsPlayer } from './player/MusicPlayer';
import { partAt, placeParts, placeSongs } from './model/songs';
import { SoundPlayer } from './player/SoundPlayer';
import { PreviewPlayer } from './player/PreviewPlayer';
import { BackdropLayer } from './player/BackdropLayer';
import { CoverLayer } from './player/CoverLayer';
import { StageLayer } from './player/StageLayer';
import { isBundle, packProject, unpackProject } from './project/bundle';
import { applyStyle, styleOf } from './project/style';
import { cutToBeats, songBeats } from './model/beat';
import { waveLevels, type SoundWave } from './model/wave';
import type { PhotoFilm } from './components/PhotosDialog';
import { receiveFiles } from './project/incoming';
import { canPickHandles, droppedFiles, pickWithHandles, type PickedFile } from './project/files';
import { OldTabOpen, addVersion, deleteProject, findFiles, findSong, listProjects, loadLibrary, loadStyle, matchSource, restoreProject, saveProject, storeFile, type LibraryItem, type SavedProject, type SavedSource } from './project/store';

const LibraryDialog = lazily(() => import('./components/LibraryDialog').then((m) => m.LibraryDialog));
const SubtitleDialog = lazily(() => import('./components/SubtitleDialog').then((m) => m.SubtitleDialog));
const FreezeDialog = lazily(() => import('./components/FreezeDialog').then((m) => m.FreezeDialog));
const VolumeDialog = lazily(() => import('./components/VolumeDialog').then((m) => m.VolumeDialog));
const ViewDialog = lazily(() => import('./components/ViewDialog').then((m) => m.ViewDialog));
const BeatDialog = lazily(() => import('./components/BeatDialog').then((m) => m.BeatDialog));
const ScenesDialog = lazily(() => import('./components/ScenesDialog').then((m) => m.ScenesDialog));
const SignDialog = lazily(() => import('./components/SignDialog').then((m) => m.SignDialog));
const PrompterDialog = lazily(() => import('./components/PrompterDialog').then((m) => m.PrompterDialog));
const BehindDialog = lazily(() => import('./components/BehindDialog').then((m) => m.BehindDialog));
const GradeDialog = lazily(() => import('./components/GradeDialog').then((m) => m.GradeDialog));
const GrainDialog = lazily(() => import('./components/GrainDialog').then((m) => m.GrainDialog));
const SplitDialog = lazily(() => import('./components/SplitDialog').then((m) => m.SplitDialog));
const RetakesDialog = lazily(() => import('./components/RetakesDialog').then((m) => m.RetakesDialog));
const TargetDialog = lazily(() => import('./components/TargetDialog').then((m) => m.TargetDialog));
const ReorderDialog = lazily(() => import('./components/ReorderDialog').then((m) => m.ReorderDialog));
const TeaserDialog = lazily(() => import('./components/TeaserDialog').then((m) => m.TeaserDialog));
const PaceDialog = lazily(() => import('./components/PaceDialog').then((m) => m.PaceDialog));
const StepsDialog = lazily(() => import('./components/StepsDialog').then((m) => m.StepsDialog));
const PhotosDialog = lazily(() => import('./components/PhotosDialog').then((m) => m.PhotosDialog));
const SoundVideoDialog = lazily(() => import('./components/SoundVideoDialog').then((m) => m.SoundVideoDialog));
const CardDialog = lazily(() => import('./components/CardDialog').then((m) => m.CardDialog));
const WaveDialog = lazily(() => import('./components/WaveDialog').then((m) => m.WaveDialog));
const BridgeDialog = lazily(() => import('./components/BridgeDialog').then((m) => m.BridgeDialog));
const LiveDialog = lazily(() => import('./components/LiveDialog').then((m) => m.LiveDialog));
const TagDialog = lazily(() => import('./components/TagDialog').then((m) => m.TagDialog));
const QrDialog = lazily(() => import('./components/QrDialog').then((m) => m.QrDialog));
const MapDialog = lazily(() => import('./components/MapDialog').then((m) => m.MapDialog));
const DeviceDialog = lazily(() => import('./components/DeviceDialog').then((m) => m.DeviceDialog));
const ReportDialog = lazily(() => import('./components/ReportDialog').then((m) => m.ReportDialog));
const StorageDialog = lazily(() => import('./components/StorageDialog').then((m) => m.StorageDialog));
const VersionsDialog = lazily(() => import('./components/VersionsDialog').then((m) => m.VersionsDialog));
const ProxyDialog = lazily(() => import('./components/ProxyDialog').then((m) => m.ProxyDialog));
const KeysDialog = lazily(() => import('./components/KeysDialog').then((m) => m.KeysDialog));
const LookDialog = lazily(() => import('./components/LookDialog').then((m) => m.LookDialog));
const MatteDialog = lazily(() => import('./components/MatteDialog').then((m) => m.MatteDialog));
const FocusDialog = lazily(() => import('./components/FocusDialog').then((m) => m.FocusDialog));
const FrameDialog = lazily(() => import('./components/FrameDialog').then((m) => m.FrameDialog));
const BarDialog = lazily(() => import('./components/BarDialog').then((m) => m.BarDialog));
const StickerDialog = lazily(() => import('./components/StickerDialog').then((m) => m.StickerDialog));
const EndScreenDialog = lazily(() => import('./components/EndScreenDialog').then((m) => m.EndScreenDialog));
const CheckDialog = lazily(() => import('./components/CheckDialog').then((m) => m.CheckDialog));
const LeftoversDialog = lazily(() => import('./components/LeftoversDialog').then((m) => m.LeftoversDialog));
const OverviewDialog = lazily(() => import('./components/OverviewDialog').then((m) => m.OverviewDialog));
const NoteDialog = lazily(() => import('./components/NoteDialog').then((m) => m.NoteDialog));
const OpinionsDialog = lazily(() => import('./components/OpinionsDialog').then((m) => m.OpinionsDialog));
const CopyDialog = lazily(() => import('./components/CopyDialog').then((m) => m.CopyDialog));
const SortDialog = lazily(() => import('./components/SortDialog').then((m) => m.SortDialog));
const CamerasDialog = lazily(() => import('./components/CamerasDialog').then((m) => m.CamerasDialog));
const RecordDialog = lazily(() => import('./components/RecordDialog').then((m) => m.RecordDialog));
const GreenDialog = lazily(() => import('./components/GreenDialog').then((m) => m.GreenDialog));
const RenderDialog = lazily(() => import('./components/RenderDialog').then((m) => m.RenderDialog));
const TidyDialog = lazily(() => import('./components/TidyDialog').then((m) => m.TidyDialog));
const ToolsDialog = lazily(() => import('./components/ToolsDialog').then((m) => m.ToolsDialog));
const BlooperDialog = lazily(() => import('./components/BlooperDialog').then((m) => m.BlooperDialog));
const SaveDialog = lazily(() => import('./components/SaveDialog').then((m) => m.SaveDialog));
const MusicDialog = lazily(() => import('./components/MusicDialog').then((m) => m.MusicDialog));
const DissolveDialog = lazily(() => import('./components/DissolveDialog').then((m) => m.DissolveDialog));
const MicDialog = lazily(() => import('./components/MicDialog').then((m) => m.MicDialog));
const NarrationDialog = lazily(() => import('./components/NarrationDialog').then((m) => m.NarrationDialog));
const SoundDialog = lazily(() => import('./components/SoundDialog').then((m) => m.SoundDialog));
const LogoDialog = lazily(() => import('./components/LogoDialog').then((m) => m.LogoDialog));
const CoverDialog = lazily(() => import('./components/CoverDialog').then((m) => m.CoverDialog));
const InsertDialog = lazily(() => import('./components/InsertDialog').then((m) => m.InsertDialog));
const TitleDialog = lazily(() => import('./components/TitleDialog').then((m) => m.TitleDialog));
const FacesDialog = lazily(() => import('./components/FacesDialog').then((m) => m.FacesDialog));
const TextDialog = lazily(() => import('./components/TextDialog').then((m) => m.TextDialog));
const SpeedDialog = lazily(() => import('./components/SpeedDialog').then((m) => m.SpeedDialog));
const SilenceDialog = lazily(() => import('./components/SilenceDialog').then((m) => m.SilenceDialog));

/** A képen látszó fejezetcímek jele az idősávon. */
const CHAPTERS = 'fejezetek';
const MUSIC = 'zenék';

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const update = () => setMatches(list.matches);
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Az állandó intró vagy outró, a videóba illeszthető alakban. */
/** Az egymást átfedő vagy szinte összeérő szakaszok egybe. */
function merged(ranges: readonly { from: number; to: number }[]) {
  const out: { from: number; to: number }[] = [];
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && from - last.to < 0.3) last.to = Math.max(last.to, to);
    else out.push({ from, to });
  }
  return out;
}

async function makeBookend(item: LibraryItem): Promise<{ source: Source; clip: Clip }> {
  const source: Source = { ...(await probe(item.file)), name: item.kind === 'intro' ? 'Intró' : 'Outró' };
  return { source, clip: { id: newId(), sourceId: source.id, in: item.in, out: Math.min(item.out, source.duration), muted: false, fixed: item.kind } };
}

export function App() {
  const [history, dispatch] = useReducer(historyReducer, emptyHistory);
  /** A behozott fájlok; a lejátszás és a mentés a `sources`-t használja, ami a külön mikrofonokat is tudja. */
  const [library, setSources] = useState<Map<string, Source>>(() => new Map());
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pins, setPins] = usePins();
  const habits = useHabits();
  const [guide, setGuide] = useState<GuideKind | null>(null);
  const [saveTab, setSaveTab] = useState<SaveTab>('video');
  /** A javaslatok közül jött: a képjavítás már bekapcsolva várja. */
  const [savePicture, setSavePicture] = useState(false);
  const [dialog, setDialog] = useState<'tools' | 'device' | 'photos' | 'soundvideo' | 'card' | 'wave' | 'bridge' | 'live' | 'tag' | 'qr' | 'map' | 'steps' | 'storage' | 'prompter' | 'behind' | 'grade' | 'grain' | 'split' | 'retakes' | 'target' | 'reorder' | 'teaser' | 'pace' | 'versions' | 'proxy' | 'keys' | 'matte' | 'light' | 'focus' | 'frame' | 'bar' | 'sticker' | 'warp' | 'smooth' | 'end' | 'check' | 'leftovers' | 'overview' | 'note' | 'opinions' | 'copy' | 'record' | 'cameras' | 'steady' | 'green' | 'sign' | 'sort' | 'scenes' | 'beat' | 'level' | 'look' | 'reverse' | 'volume' | 'freeze' | 'tidy' | 'subtitles' | 'bookends' | 'style' | 'export' | 'speed' | 'music' | 'title' | 'insert' | 'cover' | 'dissolve' | 'logo' | 'narration' | 'sound' | 'mic' | 'silence' | 'bloopers' | 'text' | 'faces' | null>(null);
  const [recent, setRecent] = useState<SavedProject[]>([]);
  const [missing, setMissing] = useState<SavedSource[] | null>(null);
  const [saved, setSaved] = useState(false);
  /** A megnyitott cím azonosítója; null, ha újat ír. */
  const [steadiness, setSteadiness] = useState<Strength>('soft');
  const [editedTitle, setEditedTitle] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState<'name' | 'chart'>('name');
  /** A megnyitott bevágás azonosítója, vagy az épp kiválasztott, még be nem tett videó vagy fotó. */
  const [editedInsert, setEditedInsert] = useState<string | Source | null>(null);
  /** Felvételenként: mikor beszélnek benne. Csak háttérzenéhez kell, ezért csak akkor keressük meg. */
  const [speech, setSpeech] = useState<ReadonlyMap<string, Speech>>(() => new Map());
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  /** A legutóbbi hibaüzenet: abból, ellentétben a tájékoztatókkal, jelenteni is lehet. */
  const complaint = useRef<string | null>(null);
  const complain = (text: string, error: unknown = text) => {
    noteProblem('szerkesztő', error);
    complaint.current = text;
    setMessage(text);
  };
  const [reporting, setReporting] = useState(false);
  /** Fotók vagy hang, amikből épp videó készül. */
  const [brought, setBrought] = useState<File[]>([]);
  const [noPreview, setNoPreview] = useState<ReadonlySet<string>>(() => new Set());
  const [thumbs, setThumbs] = useState(() => new ThumbStore());
  const [waves, setWaves] = useState(() => new WaveStore());
  /** Könnyű előnézetek címe, felvételenként. */
  const [proxies, setProxies] = useState<ReadonlyMap<string, string>>(() => new Map());
  /** A nézés sebessége; megállításkor visszaáll. */
  const [pace, setPace] = useState(1);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 12_000);
    return () => clearTimeout(timer);
  }, [message]);

  const fileInput = useRef<HTMLInputElement>(null);
  const player = useRef<PreviewPlayer | null>(null);
  const timeline = useRef<TimelineHandle>(null);
  /** Van olyan változás, ami még nem került be az automatikus mentésbe. */
  const unsaved = useRef(false);
  const projectId = useRef<string | null>(null);
  /** Folytatás, ami arra vár, hogy a felhasználó újra kiválassza a hiányzó fájlokat. */
  const resuming = useRef<{ project: SavedProject; found: Map<string, Source>; missing: SavedSource[] } | null>(null);
  const project = history.present;
  const { clips, zoom, chapters, titles, captions, music, songs, captionStyle, inserts, covers, framePath, logo, sounds, dubs, titleColors, shorts, transcript, spokenColor, faces, follow, hideFaces, subtitles, english, german, showSubtitles, format, look, grades, notes, endCard, focuses, frame, bar, wave } = project;
  const sources = useMemo(() => {
    const all = new Map(withDubs(library, dubs));
    for (const [id, url] of proxies) if (all.has(id)) all.set(id, { ...all.get(id)!, url });
    return all;
  }, [library, dubs, proxies]);
  const projectRef = useRef(project);
  projectRef.current = project;
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  /**
   * A lejátszófej pontos helye. Csak akkor írjuk, amikor a fej mozdul: a `time` állapot késhet, és ha kirajzoláskor
   * onnan másolnánk vissza, két gyors léptetés közül az egyik elveszne.
   */
  const timeRef = useRef(time);
  const moveHead = useCallback((to: number) => {
    timeRef.current = to;
    setTime(to);
  }, []);
  const sourcesRef = useRef(library);
  sourcesRef.current = library;
  const musicPlayer = useRef<SongsPlayer | null>(null);
  const soundPlayer = useRef<SoundPlayer | null>(null);
  /** A megnyitott hang azonosítója; null, ha új effekt. */
  const [editedSound, setEditedSound] = useState<string | null>(null);
  const stageLayer = useRef<StageLayer | null>(null);
  const coverLayer = useRef<CoverLayer | null>(null);
  const backdrop = useRef<BackdropLayer | null>(null);
  const [editedFocus, setEditedFocus] = useState<string | null>(null);
  const [warp, setWarp] = useState<WarpKind>('slow-middle');
  /** A fokozatos tempó lassú része és a sima lassítás: új, köztes kockákkal. */
  const [even, setEven] = useState(false);
  const [slow, setSlow] = useState(4);
  const [editedNote, setEditedNote] = useState<string | null>(null);
  const [editedCover, setEditedCover] = useState<string | null>(null);
  /** Annak a darabnak a sorszáma, aminek az elején az átúszást állítja. */
  const [editedCut, setEditedCut] = useState(1);

  const phone = useMedia('(max-width: 720px), (max-height: 520px) and (pointer: coarse)');
  const total = totalDuration(clips);
  const position = locate(clips, time);
  const current = position?.index ?? -1;
  const currentClip = clips[current] as Clip | undefined;
  const editing = history.past.length > 0;

  useEffect(() => void clearStoredExports(), []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  /** Bármilyen módosítás a projekten; az azonos `merge` jelűek egy lépésben vonhatók vissza. */
  const change = useCallback((next: Change, merge?: string) => {
    unsaved.current = true;
    dispatch({ type: 'commit', change: next, ...(merge && { merge }) });
  }, []);

  /** Módosítás az idősávon; `at` a lejátszófej új helye. */
  const commit = useCallback((next: Clip[], at?: number) => {
    setMessage(null);
    if (at !== undefined) moveHead(Math.min(Math.max(at, 0), totalDuration(next)));
    change({ clips: next });
    unsaved.current = next.length > 0;
  }, [change]);

  const refreshRecent = useCallback(() => {
    listProjects().then(setRecent, (error) => {
      setRecent([]);
      if (error instanceof OldTabOpen) setMessage(error.message);
    });
  }, []);
  useEffect(refreshRecent, [refreshRecent]);

  // Automatikus mentés: minden módosítás után, és amikor a felhasználó elhagyja az oldalt.
  const save = useCallback(async () => {
    const now = projectRef.current;
    if (!projectId.current || now.clips.length === 0) return;
    try {
      await saveProject(projectId.current, now, sourcesRef.current, timeRef.current);
      if (projectRef.current === now) unsaved.current = false;
      setSaved(true);
    } catch (error) {
      console.warn('Az automatikus mentés nem sikerült:', error);
      setSaved(false);
    }
  }, []);
  useEffect(() => {
    if (!projectId.current || project.clips.length === 0) return;
    const timer = setTimeout(save, 300);
    return () => clearTimeout(timer);
  }, [project, library, save]);
  useEffect(() => {
    const leave = () => { if (document.hidden) void save(); };
    document.addEventListener('visibilitychange', leave);
    return () => document.removeEventListener('visibilitychange', leave);
  }, [save]);

  const openProject = useCallback(async (saved: SavedProject, found: Map<string, Source>) => {
    // Előbb a zene: ha később jönne meg, az automatikus mentés közben kitörölhetné.
    const song = await findSong(saved).catch(() => null);
    // Ahol abbahagyta, oda később is visszatérhessen. Nem várunk rá: ha nem sikerül, a folytatás attól még megy.
    void addVersion(saved.id, restoreProject(saved, song), { name: 'Amikor folytattad', auto: true, at: saved.savedAt }).catch(() => {});
    setProxies(await findProxies(found.keys()));
    resuming.current = null;
    setMissing(null);
    projectId.current = saved.id;
    setSources(found);
    moveHead(Math.min(saved.time, totalDuration(saved.clips)));
    if (saved.music && !song) setMessage('A háttérzene fájlja nem maradt meg, válaszd ki újra.');
    dispatch({ type: 'open', project: restoreProject(saved, song) });
  }, []);

  const goHome = async () => {
    player.current?.pause();
    await save();
    projectId.current = null;
    unsaved.current = false;
    cancelProxies();
    sourcesRef.current.forEach((s) => URL.revokeObjectURL(s.url));
    setSources(new Map());
    setProxies((old) => {
      old.forEach((url) => URL.revokeObjectURL(url));
      return new Map();
    });
    waves.close();
    setWaves(new WaveStore());
    setNoPreview(new Set());
    setThumbs(new ThumbStore());
    setSaved(false);
    setSpeech(new Map());
    moveHead(0);
    cancelWriting();
    cancelSearch();
    setGuide(null);
    dispatch({ type: 'open', project: null });
    refreshRecent();
  };

  /** Új felvételek a videó végére. Visszaadja, amit az állandó részekből nem sikerült betölteni. `drop`: az új rész elejétől mérve ezek kimaradnak; `ready`: ha nem egészben kerülnek be, a belőlük készült darabok. */
  const addSources = useCallback(async (added: readonly Source[], drop: readonly { from: number; to: number }[] = [], ready?: readonly Clip[]): Promise<string[]> => {
    const media: Source[] = added.map((s) => (ready ? s : { ...s, footage: true }));
    const failed: string[] = [];
    const before = clipsRef.current;
    const whole: readonly Clip[] = ready ?? added.map((s): Clip => ({ id: newId(), sourceId: s.id, in: 0, out: s.duration, muted: false }));
    const trimmed = drop.length ? removeRanges(whole, drop) : whole;
    const fresh = trimmed.length ? trimmed : whole;
    let next = append(before, fresh);
    let styled: Awaited<ReturnType<typeof applyStyle>> | null = null;
    if (!projectId.current) {
      projectId.current = newId();
      // Új videó: az állandó intró és outró magától bekerül, ha így van beállítva.
      for (const item of (await loadLibrary().catch(() => [])).filter((i) => i.auto)) {
        const bookend = await makeBookend(item).catch(() => null);
        if (!bookend) {
          failed.push(item.kind === 'intro' ? 'az állandó intró' : 'az állandó outró');
          continue;
        }
        media.push(bookend.source);
        next = item.kind === 'intro' ? [bookend.clip, ...next] : [...next, bookend.clip];
      }
      const usual = await loadStyle().catch(() => null);
      styled = usual?.auto ? await applyStyle(usual).catch(() => null) : null;
      if (styled) media.push(...styled.media);
    }
    setSources((old) => new Map([...old, ...media.map((s) => [s.id, s] as const)]));
    const at = next.findIndex((c) => c.id === fresh[0].id);
    commit(next, before.length ? clipStart(next, at) : 0);
    if (styled) change(styled.edits);
    return failed;
  }, [commit]);

  const addFiles = useCallback(async (picked: PickedFile[]) => {
    if (picked.length === 0) return;
    const bundle = picked.find(({ file }) => isBundle(file));
    if (bundle) {
      if (projectRef.current.clips.length === 0) void openBundleRef.current(bundle.file);
      else setMessage('Projektfájlt a kezdőlapon nyithatsz meg.');
      return;
    }
    setBusy(true);
    setMessage(null);
    const resume = resuming.current;
    const added: Source[] = [];
    const failed: string[] = [];
    const strangers: string[] = [];
    const photos: File[] = [];
    const sounds: File[] = [];
    for (const { file, handle } of picked) {
      try {
        const source: Source = { ...(await probe(file)), ...(handle && { handle }) };
        if (!resume && (source.still || source.sound)) {
          URL.revokeObjectURL(source.url);
          (source.still ? photos : sounds).push(file);
          continue;
        }
        if (!resume) {
          added.push(source);
          continue;
        }
        const matches = matchSource(resume.missing, file, source.duration);
        if (matches.length > 0) {
          for (const match of matches) {
            const shown = match.turned ? await turnFile(file, match.turned.by) : null;
            resume.found.set(match.id, { ...(shown ? await probe(shown) : source), id: match.id, ...(handle && { handle }), ...(match.turned && { turned: match.turned }) });
          }
          resume.missing = resume.missing.filter((s) => !matches.includes(s));
        } else {
          URL.revokeObjectURL(source.url);
          strangers.push(file.name);
        }
      } catch (error) {
        console.warn(file.name, error);
        failed.push(file.name);
      }
    }
    if (resume) {
      if (resume.missing.length === 0) await openProject(resume.project, resume.found);
      else setMissing(resume.missing);
    } else if (added.length > 0) {
      failed.push(...await addSources(added));
    }
    if (failed.length > 0) {
      complain(`Nem sikerült megnyitni: ${failed.join(', ')}. MP4, MOV, WebM és MKV videókkal működik.`);
    } else if (photos.length > 0) {
      setBrought(photos);
      setDialog('photos');
    } else if (sounds.length > 0 && clipsRef.current.length > 0) {
      setMessage('Hangot a Több eszköz alatt tehetsz a videóhoz: Háttérzene, Hangeffekt vagy Külön mikrofon.');
    } else if (sounds.length > 0) {
      setBrought(sounds.slice(0, 1));
      setDialog('soundvideo');
    } else if (strangers.length > 0) {
      setMessage(`Ez nem ugyanaz a videó: ${strangers.join(', ')}.`);
    }
    setBusy(false);
  }, [addSources, openProject]);

  /** Kész képernyőfelvétel: a videó végére kerül, a kamera képe a sarkába. */
  const addRecording = async ({ screen, camera }: Recorded) => {
    setDialog(null); // a kezdőlapról indítva a szerkesztő már új ablakot nyitna
    await addSources([screen]);
    if (!camera) return;
    const { source, lag } = camera;
    const length = Math.min(screen.duration - Math.max(0, lag), source.duration - Math.max(0, -lag));
    if (length < 0.2) return;
    setSources((old) => new Map([...old, [source.id, source]]));
    change(({ inserts: old }) => ({ inserts: [...old, { id: newId(), sourceId: screen.id, time: Math.max(0, lag), length, mediaId: source.id, start: Math.max(0, -lag), place: 'bottom-right', sound: false, linked: true }] }));
  };

  /** Fotókból készült darabok a videó végére, ha kell, a zene ütemére igazítva. */
  const addPhotos = async ({ media, clips: fresh, song, onBeat }: PhotoFilm) => {
    setDialog(null);
    await addSources(media, [], fresh);
    const tune = song ? await pickMusic(song) : projectRef.current.music;
    if (!onBeat || !tune) return;
    const beats = await findBeats(tune.file, new AbortController().signal).catch(() => []);
    if (beats.length < 4) return setMessage('Ebben a zenében nem találtam egyenletes ütemet, ezért a képek egyforma ideig látszanak.');
    const own = new Set(fresh.map((c) => c.id));
    change((now) => ({ clips: cutToBeats(now.clips, songBeats(beats, tune, totalDuration(now.clips) * 2 + 60), sourcesRef.current, null, (c) => own.has(c.id)) }));
  };
  const addSoundVideo = async (media: Source, look: SoundWave | null) => {
    setDialog(null);
    await addSources([media]);
    if (look) change({ wave: look });
  };

  const addBookend = async (item: LibraryItem) => {
    const { source, clip } = await makeBookend(item);
    setSources((old) => new Map([...old, [source.id, source] as const]));
    const before = clipsRef.current;
    const next = item.kind === 'intro' ? [clip, ...before] : [...before, clip];
    commit(next, item.kind === 'intro' ? 0 : totalDuration(before));
  };

  const addSample = async () => {
    setBusy(true);
    try {
      const response = await fetch('./minta.mp4');
      if (!response.ok) throw new Error(String(response.status));
      await addFiles([{ file: new File([await response.blob()], 'Balaton.mp4', { type: 'video/mp4' }) }]);
    } catch {
      setMessage('A mintavideó most nem tölthető le.');
      setBusy(false);
    }
  };

  const resumeProject = async (project: SavedProject, brought?: Map<string, File>) => {
    setBusy(true);
    setMessage(null);
    const found = new Map<string, Source>();
    try {
      const files = brought ? new Map([...brought].map(([id, file]) => [id, { file, handle: undefined }])) : await findFiles(project);
      for (const [id, { file, handle }] of files) {
        if (!project.sources.some((s) => s.id === id)) continue;
        const { turned, made, name, origin, footage } = project.sources.find((s) => s.id === id)!;
        found.set(id, { ...(await probe(file)), id, name, ...(handle && { handle }), ...(turned && { turned }), ...(made && { made }), ...(origin && { origin }), ...(footage && { footage }) });
      }
    } catch (error) {
      console.warn(error); // ami nem nyílik meg, azt újra kérjük
    }
    const lost = project.sources.filter((s) => !found.has(s.id));
    if (lost.length === 0) {
      await openProject(project, found);
    } else {
      resuming.current = { project, found, missing: lost };
      setMissing(lost);
    }
    setBusy(false);
  };

  /** Másik gépről hozott projektfájl. */
  const openBundle = async (file: File) => {
    setBusy(true);
    try {
      const { project: saved, files } = await unpackProject(file);
      const song = saved.music && files.get(saved.music.id);
      if (saved.music && song) await storeFile(saved.music.id, song);
      await resumeProject(saved, files);
    } catch (error) {
      complain((error as Error).message, error);
      setBusy(false);
    }
  };
  const openBundleRef = useRef(openBundle);
  openBundleRef.current = openBundle;
  const bundleInput = useRef<HTMLInputElement>(null);

  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;
  // Megosztás menüből vagy a telepített programmal megnyitott fájlok.
  useEffect(() => receiveFiles((files) => void addFilesRef.current(files)), []);

  // Fájlok behúzása bárhová az oldalon.
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      void droppedFiles(event.dataTransfer).then(addFiles);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [addFiles]);

  const stage = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const [a, b] = node.querySelectorAll('video');
    const p = new PreviewPlayer(a, b);
    p.onTime = (t) => {
      musicPlayer.current?.sync(t);
      soundPlayer.current?.sync(t);
      p.volume = soundPlayer.current?.videoVolume(t) ?? 1;
      stageLayer.current?.draw(t, p.isPlaying);
      coverLayer.current?.draw(t, p.visible);
      backdrop.current?.draw(p.visible, p.isPlaying);
      timeline.current?.setTime(t);
      // Tizedmásodpercnél sűrűbben nem kell újrarajzolni a felületet.
      if (!p.isPlaying || Math.floor(t * 10) !== Math.floor(timeRef.current * 10)) setTime(t);
      timeRef.current = t;
    };
    const m = new SongsPlayer();
    musicPlayer.current = m;
    const more = new SoundPlayer();
    soundPlayer.current = more;
    p.onPlaying = (value) => {
      setPlaying(value);
      if (!value) {
        p.rate = 1;
        more.rate = 1;
        setPace(1);
      }
      if (value) {
        m.play(timeRef.current);
        more.play(timeRef.current);
      } else {
        m.pause();
        more.pause();
      }
      stageLayer.current?.draw(timeRef.current, value);
    };
    const behind = new BackdropLayer(node.querySelector<HTMLCanvasElement>('canvas.backdrop')!);
    backdrop.current = behind;
    const layer = new StageLayer(node.querySelector<HTMLCanvasElement>('canvas.titles')!);
    stageLayer.current = layer;
    const hiding = new CoverLayer(node.querySelector('.covers')!);
    coverLayer.current = hiding;
    p.onSourceError = (id) => setNoPreview((old) => new Set(old).add(id));
    player.current = p;
    return () => {
      p.destroy();
      m.destroy();
      musicPlayer.current = null;
      more.destroy();
      soundPlayer.current = null;
      layer.destroy();
      hiding.destroy();
      coverLayer.current = null;
      backdrop.current = null;
      stageLayer.current = null;
      player.current = null;
    };
  }, []);

  if (project.lut) registerLut(project.lut);
  const tint = useMemo((): Tint => ({
    look, grades: Object.fromEntries([...new Set(clips.filter((c) => !c.fixed).map((c) => c.sourceId))].flatMap((id) => {
      const source = library.get(id);
      const grade = source && gradeOf(grades, source);
      return grade ? [[id, grade]] : [];
    })),
  }), [look, grades, clips, library]);
  useEffect(() => {
    player.current?.setTimeline(clips, sources, timeRef.current, zoom, tint);
  }, [clips, sources, zoom, tint]);

  const placedSounds = useMemo(() => placeSounds(sounds, clips).filter(({ item }) => library.has(item.mediaId)), [sounds, clips, library]);

  // Háttérzenéhez egyszer végighallgatjuk a felvételeket, a háttérben; vágás után nem kell újra.
  const placedSongs = useMemo(() => placeSongs(music, songs, clips, library), [music, songs, clips, library]);
  const unheard = placedSongs.length > 0 ? clips.find((c) => !c.fixed && !c.muted && !speech.has(c.sourceId) && sources.get(c.sourceId)?.hasAudio)?.sourceId : undefined;
  useEffect(() => {
    if (!unheard) return;
    const abort = new AbortController();
    setProgress(0);
    measureSpeech(sources.get(unheard)!, abort.signal, setProgress)
      // Ha nem sikerül, a zene ennél a felvételnél nem halkul; a mentés ettől még működik.
      .catch((): Speech => ({ ranges: [], loudness: -Infinity }))
      .then((heard) => { if (!abort.signal.aborted) setSpeech((old) => new Map(old).set(unheard, heard)); });
    return () => abort.abort();
  }, [unheard]);

  useEffect(() => {
    const voices = placedSounds.filter(({ item }) => item.kind === 'voice');
    const placed = placeSound(toSegments(clips));
    musicPlayer.current?.set(placedSongs.map((song) => ({ song, plan: planMusic(placed, speech, song, song.volume, false, voices, song) })));
  }, [placedSongs, clips, speech, placedSounds]);
  const bridges = useMemo(() => placeBridges(clips), [clips]);
  useEffect(() => soundPlayer.current?.set({ clips, sources, sounds: placedSounds, bridges }), [clips, sources, placedSounds, bridges]);
  // Más hanggal máshol lehet beszéd.
  useEffect(() => setSpeech((old) => (old.size ? new Map() : old)), [dubs]);

  const mainSource = clips.length ? sources.get(mainSourceId(clips)) : undefined;
  /** A kész videó mérete: a fő felvételé, vagy fekvőre állítva. */
  const size = useMemo(() => (mainSource ? frameSize(mainSource, frame) : { width: 1920, height: 1080 }), [mainSource, frame]);
  const placedFocuses = useMemo(() => placeFocuses(focuses, clips), [focuses, clips]);
  /** Ráközelítések és a darabok lassú mozgása együtt. */
  const moves = useMemo(() => [...placedFocuses, ...placeDrifts(clips)], [placedFocuses, clips]);
  const ownTitles = useMemo(() => withTracks(placeTitles(titles, clips), clips, sources, moves, size), [titles, clips, sources, moves, size]);
  const cards = useMemo(() => chapterCards(chapters, clips, ownTitles, titleColors.name ?? DEFAULT_COLOR.name), [chapters, clips, ownTitles, titleColors.name]);
  const placedTitles = useMemo(() => (cards.length ? [...ownTitles, ...cards].sort((a, b) => a.from - b.from) : ownTitles), [ownTitles, cards]);
  /** A feliratokhoz: a kisípolt szavak nélkül. */
  const spoken = useMemo(() => hushed(transcript, sounds.filter((s) => s.kind === 'beep').map(({ sourceId, time: from, length }) => ({ sourceId, from, to: from + length }))), [transcript, sounds]);
  const placedSubtitles = useMemo(() => (showSubtitles ? placeTitles(subtitles, clips) : []), [showSubtitles, subtitles, clips]);
  const placedInserts = useMemo(() => placeInserts(inserts, clips), [inserts, clips]);
  const write = useCallback((segments: Segment[]) => startWriting(segments, sources, (learn) => dispatch({ type: 'learn', learn: ({ transcript: old }) => ({ transcript: learn(old) }) })), [sources]);
  const placedNotes = useMemo(() => placeNotes(notes, clips), [notes, clips]);
  const placedShorts = useMemo(() => placeShorts(shorts, clips), [shorts, clips]);
  const ratioOf = useCallback((id: string) => {
    const source = sources.get(id);
    return source ? source.width / source.height : 16 / 9;
  }, [sources]);
  const faceCovers = useMemo(() => (hideFaces ? coverFaces(faces, clips, hideFaces, ratioOf) : []), [hideFaces, faces, clips, ratioOf]);
  const placedCovers = useMemo(() => [...placeCovers(covers, clips), ...faceCovers], [covers, clips, faceCovers]);
  const search = useCallback((segments: Segment[]) => startSearch(segments, sourcesRef.current, projectRef.current.faces, (learn) => dispatch({ type: 'learn', learn: ({ faces: old }) => ({ faces: learn(old) }) })), []);
  const placedLogo = useMemo(() => {
    const range = logoRange(clips);
    return logo && range && sources.has(logo.mediaId) ? { ...logo, range } : null;
  }, [logo, clips, sources]);
  const ratio = size.width / size.height;
  useEffect(() => { if (player.current) player.current.focuses = moves; }, [moves]);
  /** A hanghullámhoz a videó hangereje; ahogy a mérés halad, egyre több része van meg. */
  const [heardWaves, setHeardWaves] = useState(0);
  const waveWanted = wave !== null || dialog === 'wave';
  useEffect(() => {
    if (!waveWanted) return;
    const cancel = toSegments(clips).filter((c) => !isMuted(c)).map((c) => waves.request(sources.get(c.sourceId)!, c.in, c.out, () => setHeardWaves((n) => n + 1)));
    return () => cancel.forEach((stop) => stop());
  }, [waveWanted, clips, sources, waves]);
  const levels = useMemo(() => (waveWanted ? waveLevels(toSegments(clips), sources, waves) : null), [waveWanted, clips, sources, waves, heardWaves]);
  const waveJob = useMemo(() => wave && { look: wave, waves }, [wave, waves]);
  const placedGhosts = useMemo(() => placeDissolves(toSegments(clips)), [clips]);
  useEffect(() => { if (player.current) player.current.ghosts = placedGhosts; }, [placedGhosts]);
  useEffect(() => {
    if (!backdrop.current) return;
    backdrop.current.on = frame.edges === 'blur';
    if (player.current) backdrop.current.draw(player.current.visible, false);
  }, [frame, clips, ratio]);
  useEffect(() => {
    stageLayer.current?.set({
      titles: [...placedTitles, ...placedSubtitles], inserts: placedInserts, sources, covers: placedCovers, ghosts: placedGhosts,
      logo: placedLogo && { ...placedLogo.range, logo: placedLogo }, bar: bar && { ...bar, from: 0, to: total }, moves, wave: wave && levels && { look: wave, levels },
    }, ratio);
  }, [placedTitles, placedSubtitles, placedInserts, placedCovers, placedLogo, placedGhosts, sources, ratio, bar, total, moves, wave, levels]);
  useEffect(() => coverLayer.current?.set(placedCovers, ratio), [placedCovers, ratio]);

  /** Videó vagy fotó kiválasztása, ami a kép fölé kerül. */
  const openInsert = async ({ file, handle }: PickedFile) => {
    try {
      setEditedInsert({ ...(await probe(file)), ...(handle && { handle }) });
      setDialog('insert');
    } catch (error) {
      complain((error as Error).message, error);
    }
  };
  const insertInput = useRef<HTMLInputElement>(null);
  const pickInsert = () => {
    setDialog(null);
    if (!canPickHandles() || isPhone()) return insertInput.current?.click();
    pickWithHandles({ photos: true, multiple: false }).then(([picked]) => picked && openInsert(picked)).catch((error) => complain((error as Error).message, error));
  };

  const pickMusic = async (file: File) => {
    pause();
    const song = await measureSong(file, new AbortController().signal);
    const added: Music = { ...song, id: newId(), file, name: file.name.replace(/\.[^.]+$/, ''), volume: projectRef.current.music?.volume ?? 'medium' };
    change({ music: added });
    return added;
  };

  // Ha nagy felvételnél sorra maradnak ki a kockák, egyszer szólunk, hogy van rá megoldás.
  const warned = useRef(false);
  const heavy = currentClip && !proxies.has(currentClip.sourceId) && typeof VideoEncoder !== 'undefined' && wantsProxy(library.get(currentClip.sourceId)!);
  useEffect(() => {
    if (!playing || !heavy || warned.current) return;
    let bad = 0;
    let last: VideoPlaybackQuality | undefined;
    const timer = setInterval(() => {
      const next = player.current?.visible.getVideoPlaybackQuality?.();
      if (!next) return;
      const [shown, lost] = [next.totalVideoFrames - (last?.totalVideoFrames ?? next.totalVideoFrames), next.droppedVideoFrames - (last?.droppedVideoFrames ?? 0)];
      last = next;
      bad = shown > 5 && lost > 0.25 * shown ? bad + 1 : 0;
      if (bad < 3) return;
      warned.current = true;
      clearInterval(timer);
      setMessage('Akadozik a lejátszás? A Több eszköz alatt a Könnyű előnézet segít: kisebb másolatot játszik le helyette.');
    }, 1000);
    return () => clearInterval(timer);
  }, [playing, heavy]);

  // Telefonon kevés a videódekódoló: amíg a mentőlap saját lejátszója dolgozik, ez elengedi az övét.
  const saving = dialog === 'export' || dialog === 'cover' || dialog === 'narration';
  useEffect(() => {
    if (!saving || !isPhone()) return;
    player.current?.suspend();
    return () => player.current?.seek(timeRef.current);
  }, [saving]);

  const seek = useCallback((t: number) => player.current?.seek(t), []);
  const openReport = useCallback(() => setReporting(true), []);
  const pause = useCallback(() => player.current?.pause(), []);
  const toggle = useCallback(() => {
    const p = player.current;
    if (!p) return;
    if (p.isPlaying) p.pause();
    else p.play();
  }, []);

  const actions = useMemo(() => {
    const now = () => {
      pause();
      return { clips: clipsRef.current, time: timeRef.current, pos: locate(clipsRef.current, timeRef.current) };
    };
    return {
      split() {
        const { clips, time } = now();
        if (canSplit(clips, time)) commit(split(clips, time), time);
      },
      trimStart() {
        const { clips, pos } = now();
        if (!pos || pos.sourceTime - clips[pos.index].in < 0.001) return;
        commit(trim(clips, pos.index, 'in', pos.sourceTime, Infinity), pos.start);
      },
      trimEnd() {
        const { clips, pos } = now();
        if (!pos || clips[pos.index].out - pos.sourceTime < 0.001) return;
        const next = trim(clips, pos.index, 'out', pos.sourceTime, Infinity);
        commit(next, clipStart(next, pos.index + 1) - 0.01);
      },
      /** A címkártya szövege a lap felvételéhez kötődik, ezért annak saját lap kell. */
      async duplicate() {
        const pos = locate(clipsRef.current, timeRef.current);
        const clip = pos && clipsRef.current[pos.index];
        if (!clip || clip.fixed) return;
        const copies = duplicate(clipsRef.current, pos.index);
        if (!clip.card) return commit(copies, pos.start + clipLength(clip) + 0.001);
        const { width, height } = sourcesRef.current.get(clip.sourceId)!;
        const [{ stillVideo }, { paintCard }] = await Promise.all([import('./export/still'), import('./picture/photo')]);
        const media = await stillVideo(paintCard(clip.card, width, height), 'Címkártya');
        addMedia(media);
        change(({ titles: old }) => ({
          clips: copies.map((c, i) => (i === pos.index + 1 ? { ...c, sourceId: media.id } : c)),
          titles: [...old, ...old.filter((t) => t.sourceId === clip.sourceId).map((t) => ({ ...t, id: newId(), sourceId: media.id }))],
        }));
        moveHead(pos.start + clipLength(clip) + 0.5);
      },
      remove() {
        const { clips, pos } = now();
        if (pos) commit(remove(clips, pos.index), pos.start);
      },
      mute() {
        const { clips, pos, time } = now();
        if (pos) commit(clips.map((c, i) => (i === pos.index ? { ...c, muted: !c.muted } : c)), time);
      },
      speed(value: number, everywhere: boolean) {
        const { clips, pos } = now();
        if (!pos) return;
        const next = everywhere ? gentlePace(clips, value) : setSpeed(clips, pos.index, value);
        commit(next, clipStart(next, pos.index));
      },
      move(delta: -1 | 1) {
        const { clips, pos } = now();
        if (!pos) return;
        const next = move(clips, pos.index, delta);
        const to = Math.min(Math.max(pos.index + delta, 0), clips.length - 1);
        commit(next, clipStart(next, to));
      },
      /** Gyorsabb nézés; ha áll, elindítja. */
      faster() {
        const p = player.current;
        if (!p) return;
        if (!p.isPlaying) return p.play();
        // Gyorsítva csak a beszéd szól: a zene és az effektek elcsúsznának.
        musicPlayer.current?.pause();
        setPace((old) => {
          p.rate = fasterPace(old);
          if (soundPlayer.current) soundPlayer.current.rate = fasterPace(old);
          return fasterPace(old);
        });
      },
      jump(seconds: number) {
        seek(Math.min(Math.max(timeRef.current + seconds, 0), totalDuration(clipsRef.current)));
      },
      /** Az előző vagy a következő vágáshoz. */
      cut(direction: -1 | 1) {
        const { clips, time } = now();
        const cuts = [...clips.map((_, i) => clipStart(clips, i)), totalDuration(clips)];
        const to = direction < 0 ? cuts.filter((t) => t < time - 0.05).pop() : cuts.find((t) => t > time + 0.01);
        if (to !== undefined) seek(to === cuts[cuts.length - 1] ? to : to + 0.001);
      },
      step(direction: -1 | 1) {
        const { clips, pos } = now();
        if (!pos) return;
        const clip = clips[pos.index];
        const fps = sources.get(clip.sourceId)?.frameRate ?? 30;
        if (clip.speed) {
          seek(timeRef.current + direction / fps);
          return;
        }
        // A kockák határára igazítunk, egy hajszállal utána, hogy biztosan az új kocka látsszon.
        const frame = Math.floor(pos.sourceTime * fps + 0.01) + direction;
        seek(pos.start + frame / fps + 0.001 - clip.in);
      },
      undo() {
        pause();
        setMessage(null);
        dispatch({ type: 'undo' });
      },
      redo() {
        pause();
        dispatch({ type: 'redo' });
      },
    };
  }, [commit, pause, seek, sources]);

  /** Amit a billentyűk nyitnak; a lezárt függvények mindig a mostani állapotot lássák. */
  const keyDialogs = useRef({ save: () => {}, note: () => {}, help: () => {} });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Magát az oldalt kérdezzük: a bezárásról a böngésző csak később szól, addig a `dialog` állapot még a régi.
      if (document.querySelector('dialog[open]') || clipsRef.current.length === 0) return;
      const command = commandOf(event);
      if (!command) return;
      // A fókuszált gombon a szóköz a gombot nyomná meg.
      if (command === 'play') (document.activeElement as HTMLElement | null)?.blur();
      ({
        play: toggle, faster: actions.faster, back: () => actions.jump(-5), split: actions.split, remove: actions.remove, duplicate: () => void actions.duplicate(), trimStart: actions.trimStart, trimEnd: actions.trimEnd,
        stepBack: () => actions.step(-1), stepForward: () => actions.step(1), secondBack: () => actions.jump(-1), secondForward: () => actions.jump(1),
        previousCut: () => actions.cut(-1), nextCut: () => actions.cut(1), start: () => seek(0), end: () => seek(Infinity), undo: actions.undo, redo: actions.redo,
        save: () => keyDialogs.current.save(), note: () => keyDialogs.current.note(), help: () => keyDialogs.current.help(),
        zoomIn: () => timeline.current?.zoomBy(1.6), zoomOut: () => timeline.current?.zoomBy(1 / 1.6), fit: () => timeline.current?.fit(),
      } satisfies Record<Command, () => void>)[command]();
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, toggle, seek]);

  const pick = () => {
    // Gépen olyan választót nyitunk, ami hivatkozást is ad a fájlra, így legközelebb magától megnyílik.
    // Telefonon a galéria a kényelmesebb.
    if (canPickHandles() && !isPhone()) {
      pickWithHandles({ photos: !!missing, sounds: !!missing }).then(addFiles).catch((error) => complain(`Nem sikerült megnyitni: ${(error as Error).message}`, error));
    } else {
      fileInput.current?.click();
    }
  };
  const picker = (
    <input ref={fileInput} type="file" accept={missing ? 'image/*,audio/*,video/*,.mkv' : 'video/*,.mkv'} multiple hidden data-testid="file-input"
      onChange={(event) => {
        void addFiles([...(event.target.files ?? [])].map((file) => ({ file })));
        event.target.value = '';
      }} />
  );
  const insertPicker = (
    <input ref={insertInput} type="file" accept="image/*,video/*,.mkv" hidden data-testid="insert-input"
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void openInsert({ file });
      }} />
  );
  const notice = message && (
    <div className="toast" role="alert">
      <span>{message}{complaint.current === message && <> <button type="button" className="link" onClick={() => setReporting(true)}>Hibajelentés</button></>}</span>
      <button type="button" className="icon-btn" aria-label="Üzenet bezárása" onClick={() => setMessage(null)}><Icon name="close" /></button>
    </div>
  );

  const dropProxies = async () => {
    const gone = [...proxies];
    setProxies(new Map());
    gone.forEach(([, url]) => URL.revokeObjectURL(url));
    await removeProxies([...finishedProxies()]);
  };
  const helpers = (
    <>
      {dialog === 'device' && <DeviceDialog onReport={() => { setDialog(null); setReporting(true); }} onClose={() => setDialog((open) => (open === 'device' ? null : open))} />}
      {dialog === 'photos' && <PhotosDialog first={brought} size={clips.length ? size : null} music={music} onDone={addPhotos} onClose={() => { setBrought([]); setDialog((open) => (open === 'photos' ? null : open)); }} />}
      {dialog === 'soundvideo' && brought[0] && <SoundVideoDialog file={brought[0]} onDone={addSoundVideo} onClose={() => { setBrought([]); setDialog((open) => (open === 'soundvideo' ? null : open)); }} />}
      {reporting && <ReportDialog project={project} sources={library} onClose={() => setReporting(false)} />}
    </>
  );
  const storage = dialog === 'storage' && (
    <StorageDialog projectId={projectId.current} onClose={() => setDialog(null)} onRemoveProxies={dropProxies}
      onDeleteProject={async (id) => {
        await save(); // a törléskor a gazdátlan fájlok is elmennek: előbb legyen leírva, mi kell
        await deleteProject(id);
        setRecent(await listProjects());
      }} />
  );
  const prompter = dialog === 'prompter' && (
    <PrompterDialog onClose={() => setDialog(null)} onDone={(source, mistakes) => {
      setDialog(null); // a kezdőlapról indítva a szerkesztő már új ablakot nyitna
      void addSources([source], mistakes).then(() => {
        if (mistakes.length > 0) setMessage(`${mistakes.length === 1 ? 'Az elrontott rész' : `${mistakes.length} elrontott rész`} kimaradt. A Több eszköz, Kivágott részek alatt visszateheted, ha mégis kell.`);
      });
    }} />
  );

  if (!editing) {
    return <>{picker}<input ref={bundleInput} type="file" accept=".cutkit" hidden data-testid="bundle-input" onChange={(event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void openBundle(file);
    }} /><Start busy={busy} recent={recent} missing={missing} onPick={() => { setGuide(null); pick(); }} onSample={() => { setGuide('tour'); addSample(); }} onGuide={(kind) => { setGuide(kind); pick(); }} onRecord={canRecordScreen() ? () => setDialog('record') : undefined} onPrompter={canRecordCamera() ? () => setDialog('prompter') : undefined} onBundle={() => bundleInput.current?.click()}
      onResume={resumeProject} onDelete={(p) => void deleteProject(p.id).then(refreshRecent, refreshRecent)}
      onCancelResume={() => { resuming.current = null; setMissing(null); }} onStorage={() => setDialog('storage')} onPhotos={() => { setBrought([]); setDialog('photos'); }} onSound={(file) => { setBrought([file]); setDialog('soundvideo'); }} onDevice={() => setDialog('device')} onReport={() => setReporting(true)} />{dialog === 'record' && <RecordDialog onDone={(r) => void addRecording(r)} onClose={() => setDialog(null)} />}{prompter}{storage}{helpers}{notice}</>;
  }

  const atStart = !position || position.sourceTime - currentClip!.in < 0.001;
  const atEnd = !position || currentClip!.out - position.sourceTime < 0.001;

  /** A lejátszófejnél lévő felvétel elforgatása negyed fordulattal, az egész videóban. */
  const turn = async () => {
    const source = library.get(currentClip!.sourceId)!;
    const [from, by] = [source.turned?.from ?? source.id, ((source.turned?.by ?? 0) + 90) % 360];
    const original = library.get(from);
    let next = by === 0 ? original : [...library.values()].find((s) => s.turned?.from === from && s.turned.by === by);
    if (!next) {
      const file = original && await turnFile(original.file, by as Turn);
      if (!file) {
        setMessage('Ezt a felvételt nem lehet így elforgatni. MP4 és MOV videóval működik.');
        return;
      }
      next = { ...(await probe(file)), id: newId(), name: original.name, footage: true, turned: { from, by: by as Turn }, ...(original.handle && { handle: original.handle }) };
      addMedia(next);
    }
    const { id } = next;
    change((project) => turnSource(project, source.id, id, 90));
    setMessage('Elforgattam a felvételt. Ha még nem jó, nyomd meg újra.');
  };
  /** Sípszó a megadott részekre; a hangfájlja egyszer készül el, és mindegyik azt használja. */
  const beep = async (ranges: { from: number; to: number }[]) => {
    const used = sounds.find((s) => s.kind === 'beep' && library.has(s.mediaId))?.mediaId;
    const media = used ? library.get(used)! : await probe(toWav(beepSound(), 'Sípszó'));
    if (!used) addMedia(media);
    change(({ sounds: old }) => ({ sounds: [...old, ...ranges.flatMap(({ from, to }) => soundAt(clips, from, { kind: 'beep', name: 'Sípszó', mediaId: media.id, start: 0, length: Math.min(to - from, media.duration), gain: 0.2 }) ?? [])] }));
    setMessage(ranges.length === 1 ? 'Sípszó került a megjelölt szó helyére; az idősávon módosíthatod.' : `${ranges.length} helyre került sípszó; az idősávon módosíthatod őket.`);
  };
  /** Új vagy módosított cím, illetve rajzolt jel. */
  const saveTitle = (draft: TitleLook & { length: number }) => {
    const titleColors = { ...projectRef.current.titleColors, [draft.style]: draft.color };
    if (edited) {
      change(({ titles: old }) => ({ titleColors, titles: old.map((t) => (t.id === edited.title.id ? { ...t, spot: undefined, ...draft } : t)) }));
      return;
    }
    const title = titleAt(clips, time, draft, draft.length);
    if (title) change(({ titles: old }) => ({ titleColors, titles: [...old, title] }));
  };
  const openTool = (next: NonNullable<typeof dialog>) => {
    pause();
    setDialog(next);
  };
  const openSave = (tab: SaveTab) => {
    setSaveTab(tab);
    openTool('export');
  };
  keyDialogs.current = { save: () => openSave('video'), note: () => tools.note?.run(), help: () => openTool('keys') };
  /** Azonnal kész művelet; ha a listából indul, a lista bezárul. */
  const now = (work: () => void) => () => {
    setDialog(null);
    work();
  };
  const heard = (c: Clip) => !isMuted(c) && sources.get(c.sourceId)!.hasAudio;
  const noClip = currentClip ? undefined : 'Előbb állj rá egy darabra az idősávon.';
  const quiet = clips.some((c) => heard(c) && !c.speed) ? undefined : 'Nincs olyan darab, aminek szól a saját hangja.';
  const pair = clips.length > 1 ? undefined : 'Legalább két darab kell hozzá.';
  /** Két kameránál a fő felvétel, akármelyik képén áll is a lejátszófej. */
  const mainCamera = currentClip && (sources.get(dubs[currentClip.sourceId]?.camera?.of ?? currentClip.sourceId) ?? null);
  const secondCamera = mainCamera && Object.entries(dubs).find(([id, dub]) => dub.camera?.of === mainCamera.id && sources.has(id));
  /** Nagy felvételek, amiknek még nincs könnyű előnézete. */
  const bulky = typeof VideoEncoder === 'undefined' ? [] : [...new Set(clips.map((c) => c.sourceId))].map((id) => library.get(id)!).filter((s) => wantsProxy(s) && !proxies.has(s.id));
  /** A videóban szereplő különböző felvételek, az intró és az outró nélkül. */
  const footage = [...new Set(clips.filter((c) => !c.fixed && !c.freeze).map((c) => c.sourceId))].map((id) => library.get(id)!);
  /** Ami a darabról új másolatot készít. */
  const remake = noClip ?? (currentClip?.fixed || currentClip?.freeze ? 'Intrón, outrón és álló képen nem működik.' : typeof VideoEncoder === 'undefined' ? 'Ez a böngésző nem tud videót kódolni.' : undefined);
  const silent = currentClip && (!sources.get(currentClip.sourceId)!.hasAudio || isMuted({ ...currentClip, muted: false }));
  const tools: Partial<Record<ToolId, ToolState>> = {
    check: { run: () => openTool('check'), blocked: noClip },
    pace: { run: () => openTool('pace'), blocked: noClip ?? (typeof VideoDecoder === 'undefined' ? 'Ez a böngésző nem tudja végignézni a videót.' : undefined) },
    leftovers: { run: () => openTool('leftovers'), blocked: library.size ? undefined : noClip },
    overview: { run: () => openTool('overview'), blocked: noClip },
    note: { run: () => { setEditedNote(null); openTool('note'); }, blocked: noClip, used: notes.length > 0 },
    opinions: { run: () => openTool('opinions'), blocked: noClip },
    copy: { run: () => openTool('copy'), blocked: noClip ?? (currentClip?.fixed || currentClip?.freeze ? 'Intróról, outróról és álló képről nem lehet átvinni.' : copyTargets(clips, current, false).length ? undefined : 'Nincs másik darab, amire át lehetne vinni.') },
    steps: { run: () => openTool('steps'), blocked: history.past.length + history.future.length < 2 ? 'Még nem módosítottál semmit.' : undefined },
    versions: { run: () => openTool('versions') },
    storage: { run: () => openTool('storage') },
    device: { run: () => openTool('device') },
    report: { run: () => { setDialog(null); setReporting(true); } },
    proxy: { run: () => openTool('proxy'), blocked: bulky.length > 0 || proxies.size > 0 ? undefined : 'Nincs rá szükség: ezek a felvételek nem nagyok.', used: proxies.size > 0 },
    ...(!phone && { keys: { run: () => openTool('keys') } }),
    tidy: { run: () => openTool('tidy'), blocked: quiet },
    sort: { run: () => openTool('sort'), blocked: noClip },
    scenes: { run: () => openTool('scenes'), blocked: noClip ?? (typeof VideoDecoder === 'undefined' ? 'Ez a böngésző nem tudja kockánként végignézni a videót.' : undefined) },
    silence: { run: () => openTool('silence'), blocked: quiet },
    bloopers: { run: () => openTool('bloopers'), blocked: quiet },
    target: { run: () => openTool('target'), blocked: noClip },
    teaser: { run: () => openTool('teaser'), blocked: noClip, used: clips.some((c) => c.teaser) },
    ...((speechPossible() || transcript.words.length > 0) && {
      reorder: { run: () => openTool('reorder'), blocked: clips.some((c) => !c.fixed && heard(c)) ? undefined : quiet },
      retakes: { run: () => openTool('retakes'), blocked: clips.some((c) => !c.fixed && heard(c)) ? undefined : quiet },
      text: { run: () => openTool('text'), blocked: clips.some((c) => !c.fixed && heard(c)) ? undefined : quiet },
    }),
    // Feliratfájlt telefonon és néma videóhoz is be lehet hozni.
    subtitles: { run: () => openTool('subtitles'), blocked: noClip, used: subtitles.length > 0 },
    speed: { run: () => openTool('speed'), blocked: noClip ?? (currentClip?.fixed ? 'Az intró és az outró tempója nem változtatható.' : currentClip?.freeze ? 'Álló képnek nincs sebessége.' : undefined), used: clips.some((c) => c.speed && !c.freeze) },
    freeze: { run: () => openTool('freeze'), blocked: noClip ?? (currentClip?.fixed ? 'Az intróban és az outróban nem állítható meg a kép.' : undefined), used: clips.some((c) => c.freeze) },
    left: { run: now(() => actions.move(-1)), blocked: pair ?? (current <= 0 ? 'Ez már az első darab.' : undefined) },
    right: { run: now(() => actions.move(1)), blocked: pair ?? (current < 0 || current >= clips.length - 1 ? 'Ez már az utolsó darab.' : undefined) },
    reverse: { run: () => openTool('reverse'), blocked: remake },
    warp: { run: () => openTool('warp'), blocked: remake },
    smooth: { run: () => openTool('smooth'), blocked: remake ?? (PictureRenderer.supported() ? undefined : 'Ehhez grafikus gyorsítás kell, ami itt nem érhető el.') },
    steady: { run: () => openTool('steady'), blocked: remake },
    matte: { run: () => openTool('matte'), blocked: remake ?? (PictureRenderer.supported() && typeof CompressionStream !== 'undefined' ? undefined : 'Ehhez grafikus gyorsítás kell, ami itt nem érhető el.') },
    light: { run: () => openTool('light'), blocked: remake ?? (PictureRenderer.supported() && typeof CompressionStream !== 'undefined' ? undefined : 'Ehhez grafikus gyorsítás kell, ami itt nem érhető el.') },
    green: { run: () => openTool('green'), blocked: remake ?? (PictureRenderer.supported() ? undefined : 'Ehhez grafikus gyorsítás kell, ami itt nem érhető el.') },
    turn: { run: now(() => void turn()), blocked: noClip ?? (currentClip?.fixed ? 'Az intrót és az outrót nem lehet elforgatni.' : undefined), used: clips.some((c) => library.get(c.sourceId)?.turned) },
    level: { run: () => openTool('level'), blocked: noClip ?? (currentClip?.fixed ? 'Az intró és az outró képe nem igazítható.' : undefined), used: clips.some((c) => c.view) },
    behind: { run: () => openTool('behind'), blocked: remake ?? (currentClip!.speed ? 'Gyorsított darabon nem működik.' : PictureRenderer.supported() && typeof CompressionStream !== 'undefined' ? undefined : 'Ehhez grafikus gyorsítás kell, ami itt nem érhető el.') },
    grade: { run: () => openTool('grade'), blocked: footage.length < 2 ? 'Legalább két különböző felvétel kell hozzá.' : PictureRenderer.supported() ? undefined : 'Ehhez grafikus gyorsítás kell, ami itt nem érhető el.', used: Object.keys(tint.grades).length > 0 },
    grain: { run: () => openTool('grain'), blocked: remake ?? (PictureRenderer.supported() ? undefined : 'Ehhez grafikus gyorsítás kell, ami itt nem érhető el.') },
    split: { run: () => openTool('split'), blocked: remake },
    look: { run: () => openTool('look'), blocked: noClip ?? (PictureRenderer.supported() ? undefined : 'Ehhez grafikus gyorsítás kell, ami itt nem érhető el.'), used: look !== null },
    duplicate: { run: now(() => void actions.duplicate()), blocked: noClip ?? (currentClip?.fixed ? 'Az intró és az outró nem másolható.' : undefined) },
    bridge: { run: () => { setEditedCut(nearestCut(clips, time)); openTool('bridge'); }, blocked: pair, used: bridges.length > 0 },
    live: { run: () => openTool('live'), blocked: noClip ?? (currentClip?.fixed || currentClip?.freeze ? 'Intrón, outrón és álló képen nem működik.' : undefined), used: clips.some((c) => c.drift?.kind === 'live') },
    dissolve: { run: () => { setEditedCut(nearestCut(clips, time)); openTool('dissolve'); }, blocked: pair, used: clips.some((c) => c.dissolve) },
    title: { run: () => { setEditedTitle(null); setNewTitle('name'); openTool('title'); }, blocked: noClip, used: titles.some((t) => t.style !== 'sign' && t.style !== 'sticker' && t.style !== 'chart') },
    card: { run: () => openTool('card'), blocked: noClip ?? (typeof VideoEncoder === 'undefined' ? 'Ez a böngésző nem tud videót kódolni.' : undefined), used: clips.some((c) => c.card), ...(currentClip?.card && { name: 'Címkártya módosítása', short: 'Kártya' }) },
    photos: { run: () => { setBrought([]); openTool('photos'); }, blocked: typeof VideoEncoder === 'undefined' ? 'Ez a böngésző nem tud videót kódolni.' : undefined, used: clips.some((c) => c.freeze && c.drift) },
    wave: { run: () => openTool('wave'), blocked: noClip ?? (clips.some(heard) ? undefined : 'Nincs olyan darab, aminek szól a saját hangja.'), used: wave !== null },
    tag: { run: () => { setEditedTitle(null); openTool('tag'); }, blocked: noClip, used: titles.some((t) => t.style === 'tag') },
    qr: { run: () => { setEditedTitle(null); openTool('qr'); }, blocked: noClip, used: titles.some((t) => t.style === 'qr') },
    map: { run: () => { setEditedInsert(null); openTool('map'); }, blocked: noClip ?? (typeof VideoEncoder === 'undefined' ? 'Ez a böngésző nem tud videót kódolni.' : undefined), used: inserts.some((i) => i.route) },
    chart: { run: () => { setEditedTitle(null); setNewTitle('chart'); openTool('title'); }, blocked: noClip, used: titles.some((t) => t.style === 'chart') },
    sticker: { run: () => { setEditedTitle(null); openTool('sticker'); }, blocked: noClip, used: titles.some((t) => t.style === 'sticker') },
    focus: { run: () => { setEditedFocus(null); openTool('focus'); }, blocked: noClip, used: focuses.length > 0 },
    frame: { run: () => openTool('frame'), blocked: noClip ?? (mainSource && (canWiden(mainSource) || hasOddClip(clips, sources, frame)) ? undefined : 'Minden darab kitölti a fekvő képet, nincs mellette sáv.'), used: frame.shape !== 'auto' || (frame.edges === 'blur' && hasOddClip(clips, sources, frame)) },
    bar: { run: () => openTool('bar'), blocked: noClip, used: bar !== null },
    sign: { run: () => { setEditedTitle(null); openTool('sign'); }, blocked: noClip, used: titles.some((t) => t.style === 'sign') },
    insert: { run: () => { pause(); pickInsert(); }, used: inserts.length > 0 },
    cover: { run: () => { setEditedCover(null); openTool('faces'); }, used: covers.length > 0 || hideFaces !== null },
    logo: { run: () => openTool('logo'), used: logo !== null },
    music: { run: () => openTool('music'), used: placedSongs.length > 0 },
    beat: { run: () => openTool('beat'), blocked: !music ? 'Előbb tegyél háttérzenét a videó alá.' : music.ending ? 'A zene a videó végéhez igazodik. Előbb a Háttérzene ablakban kapcsold ki; a vágás után visszakapcsolhatod.' : songs.length > 0 ? 'Több zenénél nem működik: vágd előbb az elsőre a darabokat, aztán tedd be a többit.' : pair },
    volume: { run: () => openTool('volume'), blocked: noClip ?? (silent || currentClip?.muted ? 'Ennek a darabnak nem szól a hangja.' : undefined), used: clips.some((c) => gainOf(c) !== 1) },
    mute: {
      run: now(actions.mute), blocked: noClip ?? (silent ? 'Ennek a darabnak nem szól a hangja.' : undefined), used: clips.some((c) => c.muted),
      ...(currentClip?.muted && { name: 'Hang vissza', short: 'Hang', icon: 'sound' as const }),
    },
    narration: { run: () => openTool('narration'), used: sounds.some((s) => s.kind === 'voice') },
    effect: { run: () => { setEditedSound(null); openTool('sound'); }, used: sounds.some((s) => s.kind === 'effect') },
    ...(canRecordCamera() && { prompter: { run: () => openTool('prompter') } }),
    ...(canRecordScreen() && { record: { run: () => openTool('record') } }),
    cameras: { run: () => openTool('cameras'), blocked: noClip ?? (currentClip?.fixed || currentClip?.freeze ? 'Intrón, outrón és álló képen nem működik.' : mainCamera?.hasAudio ? undefined : 'Az igazításhoz az első felvételnek is kell, hogy legyen hangja.'), used: Object.values(dubs).some((d) => d.camera) },
    mic: { run: () => openTool('mic'), blocked: noClip ?? (currentClip?.fixed || currentClip?.speed ? 'Intrón, outrón és gyorsított darabon nem használható.' : undefined), used: Object.keys(dubs).length > 0 },
    end: { run: () => openTool('end'), blocked: noClip ?? (typeof VideoEncoder === 'undefined' ? 'Ez a böngésző nem tud videót kódolni.' : clips.every((c) => c.sourceId === endCard?.sourceId) ? 'Előbb legyen videó, aminek a végére kerül.' : undefined), used: clips.some((c) => c.sourceId === endCard?.sourceId) },
    bookends: { run: () => openTool('bookends'), used: clips.some((c) => c.fixed) },
    style: { run: () => openTool('style') },
  };
  const pinned = ALL_TOOLS.flatMap((tool) => {
    const state = pins.includes(tool.id) && tools[tool.id];
    return state ? [{ ...tool, state }] : [];
  });
  const addMedia = (media: Source) => setSources((old) => new Map([...old, [media.id, media]]));
  /** Más tempójú, néma másolat egy darab helyére; `pace` szerint a rajta lévő címek is a jó pillanatban maradnak. */
  const retimed = (clip: Clip, made: Source, pace: (since: number) => number) => change((project) => {
    const next = swapClip(project, clip.id, made, undefined, pace);
    return { ...next, clips: next.clips.map((c) => {
      if (c.id !== clip.id) return c;
      const { gain: _, speed: _s, ...rest } = c;
      return { ...rest, muted: true };
    }) };
  });
  const openedSound = placedSounds.find(({ item }) => item.id === editedSound);
  const openedPlace = placedCovers.find(({ id, copy }) => id === editedCover && !copy);
  const openedCover = openedPlace ? { cover: covers.find(({ id }) => id === editedCover)!, from: openedPlace.from, to: openedPlace.to } : null;
  const openedInsert = placedInserts.find(({ insert }) => insert.id === editedInsert);
  const insertMedia = openedInsert ? sources.get(openedInsert.insert.mediaId) : typeof editedInsert === 'object' ? editedInsert : null;
  const edited = ownTitles.find(({ title }) => title.id === editedTitle);
  const track = placedSongs.length > 0 ? { songs: placedSongs, speech: new Map(speech) } : null;
  const mainId = clips.length ? mainSourceId(clips) : null;
  const usedSources = [...new Set(clips.map((c) => c.sourceId))].sort((a, b) => Number(b === mainId) - Number(a === mainId)).map((id) => sources.get(id)!);

  return (
    <ReportContext value={openReport}>
    <LookContext value={tint}>
    <div className="editor">
      <LookFilters tint={tint} />
      {picker}
      {insertPicker}
      <header className="bar">
        <h1><button type="button" className="home" aria-label="CutKit, vissza a kezdőlapra" title="Vissza a kezdőlapra" onClick={goHome}><Logo /></button></h1>
        <p className="summary">
          {usedSources[0] && `${usedSources[0].name}${usedSources.length > 1 ? ` és még ${usedSources.length - 1} videó` : ''} · ${resolutionLabel(usedSources[0].width, usedSources[0].height)}${saved ? ' · automatikusan mentve' : ''}`}
        </p>
        <ProxyPill onOpen={() => openTool('proxy')} />
        <SpeechPill onOpen={() => { pause(); setDialog('text'); }} />
        <WritingPill onOpen={() => { pause(); setDialog('text'); }} />
        <SearchPill onOpen={() => { pause(); if (follow && !hideFaces) openSave('shorts'); else setDialog('faces'); }} />
        <button type="button" className="icon-btn" aria-label="Visszavonás" disabled={history.past.length < 2} onClick={actions.undo}><Icon name="undo" /></button>
        <button type="button" className="icon-btn" aria-label="Mégis" disabled={history.future.length === 0} onClick={actions.redo}><Icon name="redo" /></button>
        <button type="button" className="btn primary" disabled={clips.length === 0} onClick={() => openSave('video')}>
          <Icon name="save" />Mentés
        </button>
      </header>
      {guide && clips.length > 0 && (
        <Guide key={guide} kind={guide} view={{ time, total, clips: clips.length, playing }} onClose={() => setGuide(null)}
          available={({ tool }) => !tool || !!tools[tool]} onAction={({ tool, save: tab }) => (tool ? tools[tool]?.run() : openSave(tab ?? 'video'))} />
      )}

      <div className="stage">
        <div className="stage-frame" ref={stage} style={{ '--ratio': ratio } as CSSProperties}>
          <canvas className="backdrop" hidden />
          <video muted />
          <video muted />
          <div className="covers" />
          <canvas className="titles" />
        </div>
        {clips.length === 0 && (
          <div className="stage-note"><p>Minden darabot töröltél.</p><button type="button" className="btn" onClick={pick}><Icon name="plus" />Videó hozzáadása</button></div>
        )}
        {!guide && clips.length === 1 && history.past.length === 1 && atStart && !playing && (
          <p className="stage-hint">Állítsd a piros vonalat oda, ahol vágnál, aztán koppints a Kettévágásra.</p>
        )}
        {currentClip && noPreview.has(currentClip.sourceId) && (
          <div className="stage-note"><p>Ezt a videót a böngésző nem tudja lejátszani (például HEVC/H.265). A gyors mentés ettől még működhet, vagy próbáld Chrome-mal, Safarival.</p></div>
        )}
      </div>

      <div className="transport">
        <div className="time"><strong>{formatTime(time)}</strong><span> / {formatTime(total)}</span>{pace !== 1 && <em>{pace.toLocaleString('hu')}×</em>}</div>
        <div className="play">
          <button type="button" className="round" aria-label="Egy képkockát vissza" onClick={() => actions.step(-1)}><Icon name="stepBack" /></button>
          <button type="button" className="round main" aria-label={playing ? 'Szünet' : 'Lejátszás'} onClick={toggle}><Icon name={playing ? 'pause' : 'play'} size={26} /></button>
          <button type="button" className="round" aria-label="Egy képkockát előre" onClick={() => actions.step(1)}><Icon name="stepForward" /></button>
        </div>
        <div className="zoom">
          <button type="button" className="icon-btn" aria-label="Idősáv kicsinyítése" onClick={() => timeline.current?.zoomBy(1 / 1.6)}><Icon name="zoomOut" /></button>
          <button type="button" className="text-btn desktop-only" onClick={() => timeline.current?.fit()}>Teljes hossz</button>
          <button type="button" className="icon-btn" aria-label="Idősáv nagyítása" onClick={() => timeline.current?.zoomBy(1.6)}><Icon name="zoomIn" /></button>
        </div>
      </div>

      <div className="tools" role="toolbar" aria-label="Vágás">
        <Tool icon="trimStart" long="Eleje le" title="A darab eleje a lejátszófejig lekerül" onClick={actions.trimStart} disabled={atStart || currentClip!.out - position!.sourceTime < MIN_CLIP * speedOf(currentClip!)} />
        <Tool icon="split" long="Kettévágás itt" short="Kettévág" accent title="Kettévágás a lejátszófejnél (S)" onClick={actions.split} disabled={!canSplit(clips, time)} />
        <Tool icon="trimEnd" long="Vége le" title="A darab vége a lejátszófejtől lekerül" onClick={actions.trimEnd} disabled={atEnd || position!.sourceTime - currentClip!.in < MIN_CLIP * speedOf(currentClip!)} />
        <Tool icon="trash" long="Törlés" title="Az aktuális darab törlése (Delete)" onClick={actions.remove} disabled={!currentClip} />
        {pinned.map(({ id, icon, name, short, about, state }) => (
          <Tool key={id} icon={state.icon ?? icon} long={state.name ?? name} short={state.short ?? short} title={state.blocked ?? about} onClick={() => { habits.open(id); state.run(); }} disabled={!!state.blocked} />
        ))}
        <Tool icon="plus" long="Videó hozzáadása" short="Videó" title="Újabb videó a mostani után" onClick={() => { pause(); pick(); }} disabled={busy} />
        <Tool icon="more" long="Több eszköz" short="Több" title="Minden más eszköz, leírással" onClick={() => openTool('tools')} />
      </div>

      <Timeline ref={timeline} clips={clips} sources={sources} current={current} thumbs={thumbs} waves={waves} centered={phone}
        onScrub={seek} onScrubStart={pause} onAdd={() => { pause(); pick(); }}
        lanes={[
          { icon: 'note' as const, name: 'Jegyzet', marks: placedNotes.map(({ at, note }) => ({ id: note.id, from: at, to: at + 3, label: note.text })) },
          // Ami egyszerre is látszhat, külön sávot kap, különben eltakarnák egymást.
          { icon: 'chapter' as const, name: 'Fejezet', marks: cards.map(({ from, to, title }) => ({ id: CHAPTERS, from, to, label: title.text })) },
          { icon: 'arrow' as const, name: 'Jel', marks: ownTitles.filter(({ title }) => title.style === 'sign').map(({ from, to, title }) => ({ id: title.id, from, to, label: 'Jelölés' })) },
          { icon: 'focus' as const, name: 'Ráközelítés', marks: placedFocuses.map(({ from, to, focus }) => ({ id: focus.id, from, to, label: `${focus.zoom.toLocaleString('hu', { maximumFractionDigits: 1 })}×` })) },
          ...(['name', 'big', 'typed', 'card', 'list', 'count', 'sticker', 'chart', 'tag', 'qr'] as const).map((style) => ({
            icon: style === 'sticker' || style === 'chart' || style === 'card' || style === 'tag' || style === 'qr' ? style : 'title' as const, name: style === 'sticker' ? 'Gomb' : style === 'chart' ? 'Diagram' : style === 'card' ? 'Címkártya' : style === 'tag' ? 'Követő felirat' : style === 'qr' ? 'QR-kód' : 'Cím',
            marks: ownTitles.filter(({ title }) => title.style === style).map(({ from, to, title }) => ({ id: title.id, from, to, label: title.style === 'list' || title.style === 'chart' ? title.sub || title.text.split('\n')[0] : title.style === 'count' ? `Visszaszámláló (${title.text})` : title.text })),
          })),
          ...[true, false].map((full) => ({
            icon: 'insert' as const, name: 'Bevágás',
            marks: joinParts(placedInserts.filter(({ insert }) => (insert.place === 'full') === full))
              .map(({ from, to, insert }) => ({ id: insert.id, from, to, label: sources.get(insert.mediaId)?.name ?? '' })),
          })),
          ...(['voice', 'effect', 'beep'] as const).map((kind) => ({
            icon: kind === 'voice' ? 'mic' as const : kind, name: 'Hang',
            marks: placedSounds.filter(({ item }) => item.kind === kind).map(({ from, to, item }) => ({ id: item.id, from, to, label: item.name })),
          })),
          ...(songs.length > 0 ? [{ icon: 'music' as const, name: 'Zene', marks: placedSongs.map(({ from, to, name }) => ({ id: MUSIC, from, to: Math.min(to, total), label: name })) }] : []),
          { icon: 'bridge' as const, name: 'Átnyúló hang', marks: bridges.map(({ clipId, kind, from, to }) => ({ id: `atnyulo-${kind}-${clipId}`, from, to, label: kind === 'lead' ? 'a következő hangja' : 'az előző hangja' })) },
          { icon: 'cover' as const, name: 'Kitakarás', marks: placedCovers.filter(({ id, copy }) => id !== FACES_ID && !copy).map(({ id, from, to }) => ({ id, from, to, label: 'Kitakarás' })) },
          { icon: 'face' as const, name: 'Arcok', marks: merged(faceCovers).map(({ from, to }) => ({ id: FACES_ID, from, to, label: 'Arcok kitakarva' })) },
        ]}
        onDissolve={(index) => { pause(); setEditedCut(index); setDialog('dissolve'); }}
        onMark={(id) => {
          pause();
          const bridge = bridges.find(({ clipId, kind }) => id === `atnyulo-${kind}-${clipId}`);
          if (bridge) {
            setEditedCut(bridge.cut);
            setDialog('bridge');
          } else if (notes.some((n) => n.id === id)) {
            setEditedNote(id);
            setDialog('note');
          } else if (titles.some((t) => t.id === id)) {
            setEditedTitle(id);
            const { style } = titles.find((t) => t.id === id)!;
            if (style === 'card') seek((ownTitles.find(({ title }) => title.id === id)?.from ?? 0) + 0.001);
            setDialog(style === 'sign' || style === 'sticker' || style === 'card' || style === 'tag' || style === 'qr' ? style : 'title');
          } else if (focuses.some((f) => f.id === id)) {
            setEditedFocus(id);
            setDialog('focus');
          } else if (sounds.some((s) => s.id === id)) {
            setEditedSound(id);
            setDialog('sound');
          } else if (id === MUSIC) {
            setDialog('music');
          } else if (id === CHAPTERS) {
            openSave('chapters');
          } else if (id === FACES_ID) {
            setDialog('faces');
          } else if (covers.some((c) => c.id === id)) {
            setEditedCover(id);
            setDialog('cover');
          } else {
            setEditedInsert(id);
            setDialog(inserts.find((i) => i.id === id)?.route ? 'map' : 'insert');
          }
        }}
        onTrimPreview={(i, edge, value) => player.current?.peek(clips[i].sourceId, edge === 'in' ? value : value - 0.01)}
        onTrim={(i, edge, value) => {
          const next = trim(clips, i, edge, value, sources.get(clips[i].sourceId)!.duration);
          const at = edge === 'in' ? clipStart(next, i) : clipStart(next, i + 1) - 0.01;
          if (next[i][edge] === clips[i][edge]) seek(at);
          else commit(next, at);
        }} />

      {notice}
      {dialog === 'focus' && currentClip && (() => {
        const value = placedFocuses.find(({ focus }) => focus.id === editedFocus) ?? null;
        const spot = value ? locate(clips, value.from)! : position!;
        const clip = clips[spot.index];
        return (
          <FocusDialog value={value?.focus ?? null} at={value?.from ?? time} frame={{ source: sources.get(clip.sourceId)!, time: Math.min(spot.sourceTime, clip.out - 0.01), view: clip.view }} onClose={() => setDialog(null)}
            onSave={(draft) => {
              const focus = value ? { ...value.focus, ...draft } : focusAtTime(clips, time, draft);
              if (focus) change(({ focuses: old }) => ({ focuses: value ? old.map((f) => (f.id === focus.id ? focus : f)) : [...old, focus] }));
            }}
            onRemove={() => change(({ focuses: old }) => ({ focuses: old.filter((f) => f.id !== editedFocus) }))} />
        );
      })()}
      {dialog === 'frame' && mainSource && currentClip && (() => {
        const odd = clips.find((c) => hasOddClip([...clips.filter((x) => x.sourceId === mainSource.id).slice(0, 1), { ...c, out: c.in + 1e-3 }], sources, { ...frame, shape: canWiden(mainSource) ? 'wide' : 'auto' })) ?? currentClip;
        return (
          <FrameDialog value={frame} main={mainSource} frame={{ source: sources.get(odd.sourceId)!, time: odd.id === currentClip.id ? Math.min(position!.sourceTime, currentClip.out - 0.01) : (odd.in + odd.out) / 2 }}
            onSave={(next) => change({ frame: next })} onClose={() => setDialog(null)} />
        );
      })()}
      {dialog === 'wave' && currentClip && (
        <WaveDialog value={wave} size={size} levels={levels} time={time} frame={{ source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }}
          onSave={(next) => change({ wave: next })} onClose={() => setDialog(null)} />
      )}
      {dialog === 'card' && currentClip && (() => {
        const shown = currentClip.card ? currentClip : null;
        const text = shown && titles.find((t) => t.style === 'card' && t.sourceId === shown.sourceId);
        // Új kártya a lejátszófejhez legközelebbi vágáshoz, a videó elejéhez vagy a végéhez kerül.
        const edges = clips.reduce((all, c) => [...all, all[all.length - 1] + clipLength(c)], [0]);
        const first = clips[0].fixed === 'intro' ? 1 : 0;
        const last = clips[clips.length - 1].fixed === 'outro' ? clips.length - 1 : clips.length;
        const index = Math.min(last, Math.max(first, edges.reduce((best, at, i) => (Math.abs(at - time) < Math.abs(edges[best] - time) ? i : best), 0)));
        return (
          <CardDialog size={size} place={index === 0 ? 'A videó elejére' : index === clips.length ? 'A videó végére' : `Ide: ${formatTime(edges[index])}`}
            value={shown && { text: text?.text ?? '', sub: text?.sub ?? '', color: shown.card!, length: Math.round(clipLength(shown)) }} onClose={() => setDialog(null)}
            onRemove={() => commit(clips.filter((c) => c !== shown), Math.max(0, clipStart(clips, clips.indexOf(shown!)) - 0.01))}
            onSave={({ text: words, sub, color, length }, ink, media) => {
              if (media) addMedia(media);
              const sourceId = media?.id ?? shown!.sourceId;
              const clip: Clip = { ...stillClip(sourceId, length), ...(shown && { id: shown.id, ...(shown.dissolve && { dissolve: shown.dissolve }) }), card: color };
              const title: Title = { id: text?.id ?? newId(), sourceId, time: 0, length, style: 'card', text: words, sub, color: ink };
              change((now) => ({
                clips: shown ? now.clips.map((c) => (c.id === shown.id ? clip : c)) : [...now.clips.slice(0, index), clip, ...now.clips.slice(index)],
                titles: [...now.titles.filter((t) => t.id !== text?.id), title],
              }));
              moveHead((shown ? clipStart(clips, clips.indexOf(shown)) : edges[index]) + Math.min(1, length / 2));
            }} />
        );
      })()}
      {dialog === 'bar' && currentClip && (
        <BarDialog value={bar} size={size} frame={{ source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }} onSave={(next) => change({ bar: next })} onClose={() => setDialog(null)} />
      )}
      {dialog === 'sticker' && currentClip && (
        <StickerDialog value={edited?.title ?? null} at={edited?.from ?? time} size={size}
          frame={edited ? { source: sources.get(edited.title.sourceId)!, time: edited.title.time } : { source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }}
          onSave={saveTitle} onRemove={() => change(({ titles: old }) => ({ titles: old.filter((t) => t.id !== editedTitle) }))} onClose={() => setDialog(null)} />
      )}
      {dialog === 'warp' && currentClip && (
        <RenderDialog title="Fokozatos tempó" action="Elkészítem" onClose={() => setDialog(null)}
          note={`A kijelölt ${formatTime(clipLength({ ...currentClip, speed: 1 }))} hosszú darabról új másolat készül, hang nélkül. Ha csak egy részét szeretnéd, előbb vágd ketté.`}
          run={async (signal, onProgress) => {
            const source = sources.get(currentClip.sourceId)!;
            const made = await derive(currentClip, source, { ...(even ? { smooth: { warp } } : { warp }), suffix: 'tempóval' }, signal, onProgress);
            addMedia(made);
            retimed(currentClip, made, warpTime(warp, currentClip.out - currentClip.in).at);
          }}>
          <div className="warps" role="group" aria-label="Hogyan változzon">
            {WARPS.map(({ id, name, about }) => <button type="button" key={id} aria-pressed={warp === id} onClick={() => setWarp(id)}><strong>{name}</strong><span>{about}</span></button>)}
          </div>
          <div className="outcome" aria-live="polite"><p><strong>{formatTime(currentClip.out - currentClip.in)}</strong><Icon name="right" size={26} /><strong>{formatTime(warpTime(warp, currentClip.out - currentClip.in).total)}</strong></p></div>
          {warp === 'slow-middle' && PictureRenderer.supported() && (
            <label className="check">
              <input type="checkbox" checked={even} onChange={(e) => setEven(e.target.checked)} />
              <span><strong>Simán, új képkockákkal</strong><span>A lassú részen nem akadozik, de tovább készül. Gyors, kusza mozgásnál a kép torzulhat.</span></span>
            </label>
          )}
        </RenderDialog>
      )}
      {dialog === 'smooth' && currentClip && (
        <RenderDialog title="Sima lassítás" action="Lelassítom" onClose={() => setDialog(null)}
          note={`A kijelölt ${formatTime(currentClip.out - currentClip.in)} hosszú darabról új másolat készül, hang nélkül. A kockák közé újakat rajzol a mozgás alapján, így nem akadozik.`}
          run={async (signal, onProgress) => {
            const made = await derive(currentClip, sources.get(currentClip.sourceId)!, { smooth: { speed: 1 / slow }, suffix: 'lassítva' }, signal, onProgress);
            addMedia(made);
            retimed(currentClip, made, (since) => since * slow);
          }}>
          <fieldset className="sizes">
            <legend>Hányszor lassabb legyen</legend>
            {[2, 3, 4, 8].map((n) => <button type="button" key={n} aria-pressed={slow === n} onClick={() => setSlow(n)}>{n}×</button>)}
          </fieldset>
          <div className="outcome" aria-live="polite"><p><strong>{formatTime(currentClip.out - currentClip.in)}</strong><Icon name="right" size={26} /><strong>{formatTime((currentClip.out - currentClip.in) * slow)}</strong></p></div>
          {(currentClip.out - currentClip.in) * slow > 40 && <p className="note">Ez hosszú lesz, és sokáig készül. Ha csak egy pillanat kell lassan, előbb vágd körbe.</p>}
          <p className="note">Lassú, egyértelmű mozgásnál szép. Ami gyorsan kerül elő valami mögül, vagy nagyon gyors, annál a kép torzulhat; ha zavar, válassz kisebb lassítást.</p>
        </RenderDialog>
      )}
      {dialog === 'end' && mainSource && (() => {
        const own = clips.filter((c) => c.sourceId !== endCard?.sourceId);
        const last = own[own.length - 1];
        const shown = clips.find((c) => c.sourceId === endCard?.sourceId);
        return (
          <EndScreenDialog value={endCard && shown ? { ...endCard, length: Math.round(clipLength(shown)) } : null} total={totalDuration(own)} onClose={() => setDialog(null)}
            size={size} frame={{ source: sources.get(last.sourceId)!, time: Math.max(last.in, last.out - 0.1) }}
            onSave={(media, card, length) => {
              addMedia(media);
              change({ clips: [...own, stillClip(media.id, length)], endCard: { ...card, sourceId: media.id } });
              moveHead(totalDuration(own) + 0.01);
            }}
            onRemove={() => { change({ clips: own, endCard: null }); moveHead(Math.max(0, totalDuration(own) - 0.1)); }} />
        );
      })()}
      {dialog === 'check' && (
        <CheckDialog clips={clips} sources={sources} notes={placedNotes} frame={frame} onGo={seek} onSave={() => openSave('video')} onClose={() => setDialog((open) => (open === 'check' ? null : open))}
          onCut={(ranges) => {
            commit(removeRanges(clips, ranges), ranges[0].from);
            setMessage(`${ranges.length} részt kivágtam. A visszavonás gomb egy lépésben visszahozza.`);
          }} />
      )}
      {dialog === 'leftovers' && (
        <LeftoversDialog project={project} sources={sources} thumbs={thumbs} onPutBack={commit} onClose={() => setDialog(null)} />
      )}
      {dialog === 'overview' && (
        <OverviewDialog clips={clips} sources={sources} thumbs={thumbs} current={current} onChange={commit} onGo={seek} onClose={() => setDialog(null)} />
      )}
      {dialog === 'note' && (() => {
        const value = placedNotes.find(({ note }) => note.id === editedNote) ?? null;
        return (
          <NoteDialog value={value} at={value?.at ?? time} others={placedNotes.filter((n) => n !== value)} onGo={seek} onClose={() => setDialog(null)}
            onSave={(text) => {
              const note = value ? { ...value.note, text } : noteAt(clips, time, text);
              if (note) change(({ notes: old }) => ({ notes: value ? old.map((n) => (n.id === note.id ? note : n)) : [...old, note] }));
            }}
            onRemove={() => change(({ notes: old }) => ({ notes: old.filter((n) => n.id !== editedNote) }))} />
        );
      })()}
      {dialog === 'keys' && <KeysDialog onClose={() => setDialog(null)} />}
      {storage}
      {dialog === 'steps' && <StepsDialog history={history} onClose={() => setDialog(null)} onJump={(to) => { pause(); setMessage(null); unsaved.current = true; dispatch({ type: 'jump', to }); }} />}
      {dialog === 'versions' && projectId.current && (
        <VersionsDialog projectId={projectId.current} project={project} onClose={() => setDialog(null)}
          onRestore={async ({ edits, name }) => {
            const song = await findSong(edits);
            const clips = (edits.clips ?? []).filter((c) => library.has(c.sourceId));
            if (clips.length === 0) throw new Error('Ehhez a változathoz már egyik felvétel sincs meg.');
            await addVersion(projectId.current!, project, { name: 'A visszaállítás előtt', auto: true });
            const { transcript: _, faces: _f, ...empty } = EMPTY_PROJECT;
            moveHead(Math.min(timeRef.current, totalDuration(clips)));
            change({ ...empty, ...edits, clips, music: song });
            setMessage(`Visszaállítottam: ${name}. A visszavonás gomb visszahozza az előzőt.`);
          }} />
      )}
      {dialog === 'proxy' && (
        <ProxyDialog wanting={bulky} ready={proxies.size} onClose={() => setDialog(null)}
          onMake={() => makeProxies(bulky, (id, url) => setProxies((old) => new Map(old).set(id, url)))}
          onRemove={() => void dropProxies()} />
      )}
      {dialog === 'opinions' && (
        <OpinionsDialog clips={clips} review={project.review} onClose={() => setDialog(null)} onSave={(found) => {
          change(({ notes: old }) => ({ notes: [...old, ...found] }));
          setMessage(`${found.length} megjegyzés került az idősávra. Koppints rájuk, és ha kész, töröld őket.`);
        }} />
      )}
      {dialog === 'copy' && currentClip && (
        <CopyDialog clips={clips} index={current} source={sources.get(currentClip.sourceId)!} onClose={() => setDialog(null)}
          onCopy={(settings, sameSource) => {
            const next = copySettings(clips, current, settings, sameSource);
            commit(next, clipStart(next, current));
          }} />
      )}
      {dialog === 'sort' && (
        <SortDialog clips={clips} sources={sources} time={time} onClose={() => setDialog(null)}
          onCut={(ranges) => {
            commit(removeRanges(clips, ranges), 0);
            setMessage(`${ranges.length} részt kivágtam. A visszavonás gomb egy lépésben visszahozza.`);
          }} />
      )}
      {dialog === 'scenes' && (
        <ScenesDialog clips={clips} sources={sources} onClose={() => setDialog(null)}
          onSplit={(times) => commit(times.reduce<Clip[]>((list, at) => (canSplit(list, at) ? split(list, at) : list), clips), time)} />
      )}
      {dialog === 'beat' && music && (
        <BeatDialog clips={clips} sources={sources} music={music} onCut={(next) => commit(next, 0)} onClose={() => setDialog(null)} />
      )}
      {dialog === 'level' && currentClip && (
        <ViewDialog clip={currentClip} source={sources.get(currentClip.sourceId)!} time={Math.min(position!.sourceTime, currentClip.out - 0.01)}
          several={clips.filter((c) => c.sourceId === currentClip.sourceId && !c.fixed).length > 1} onClose={() => setDialog(null)}
          onView={(view, all) => commit(clips.map(({ view: old, ...c }) => {
            const chosen = all ? c.sourceId === currentClip.sourceId && !c.fixed : c.id === currentClip.id;
            const next = chosen ? view : old;
            return next ? { ...c, view: next } : c;
          }), time)} />
      )}
      {dialog === 'look' && currentClip && (
        <LookDialog clip={currentClip} source={sources.get(currentClip.sourceId)!} time={Math.min(position!.sourceTime, currentClip.out - 0.01)} value={look}
          lut={project.lut} onLook={(id, lut) => change({ look: id, lut })} onClose={() => setDialog(null)} />
      )}
      {dialog === 'reverse' && currentClip && (
        <RenderDialog title="Visszafelé" action="Megfordítom" onClose={() => setDialog(null)}
          note={`A kijelölt ${formatTime(clipLength(currentClip))} hosszú darab hátulról előre fog menni, hang nélkül. Ehhez elkészítem a megfordított másolatát. Ha csak egy részét fordítanád meg, előbb vágd ketté.`}
          run={async (signal, onProgress) => {
            const source = sources.get(currentClip.sourceId)!;
            const made = await derive(currentClip, source, { reverse: true, suffix: 'visszafelé' }, signal, onProgress);
            addMedia(made);
            const { gain: _, ...rest } = currentClip;
            commit(clips.map((c) => (c.id === currentClip.id ? { ...rest, sourceId: made.id, in: 0, out: made.duration, muted: true } : c)), position!.start);
          }} />
      )}
      {dialog === 'record' && <RecordDialog onDone={(r) => void addRecording(r)} onClose={() => setDialog(null)} />}
      {prompter}
      {dialog === 'cameras' && mainCamera && (() => {
        const camera = secondCamera ? { id: secondCamera[0], offset: secondCamera[1].camera!.offset } : null;
        const single = camera ? oneCamera(project, mainCamera.id, camera) : project;
        let at = 0;
        const ranges = clips.flatMap((c) => {
          const from = at;
          at += clipLength(c);
          return c.sourceId === camera?.id ? [{ from, to: at }] : [];
        });
        return (
          <CamerasDialog clips={single.clips} sources={sources} main={mainCamera} time={time} onRead={probe} onClose={() => setDialog(null)}
            value={camera && { source: sources.get(camera.id)!, offset: camera.offset, ranges }}
            preview={(next, shown) => twoCameras(single, mainCamera.id, next, shown).clips}
            onSave={(source, next, shown) => {
              if (source.id !== camera?.id) addMedia(source);
              change((old) => twoCameras(camera ? oneCamera(old, mainCamera.id, camera) : old, mainCamera.id, next, shown));
            }}
            onRemove={() => change((old) => oneCamera(old, mainCamera.id, camera!))} />
        );
      })()}
      {dialog === 'steady' && currentClip && (
        <RenderDialog title="Remegés elsimítása" action="Elsimítom" onClose={() => setDialog(null)}
          note={`A kijelölt ${formatTime(clipLength(currentClip))} hosszú darabról megnyugtatott másolat készül. A kép széléből kicsi lemarad, hogy legyen hová igazítani. Jobb a végén, méretre vágott darabon használni.`}
          run={async (signal, onProgress) => {
            const source = sources.get(currentClip.sourceId)!;
            const { zoom } = STRENGTHS[steadiness];
            const plan = await measureMotion({ file: source.file, from: currentClip.in, to: currentClip.out, strength: steadiness }, signal, (ratio) => onProgress(ratio * 0.4));
            const made = await derive(currentClip, source, { steady: { plan, zoom }, suffix: 'elsimítva' }, signal, (ratio) => onProgress(0.4 + ratio * 0.6));
            addMedia(made);
            change((project) => swapClip(project, currentClip.id, made, (at, x, y) => {
              const m = nudgeMatrix(nudgeAt(plan, at), zoom, source.width, source.height);
              return { x: (m.a * x * source.width + m.c * y * source.height + m.e) / source.width, y: (m.b * x * source.width + m.d * y * source.height + m.f) / source.height };
            }));
          }}>
          <fieldset className="sizes">
            <legend>Mennyire</legend>
            {([['soft', 'Finoman'], ['strong', 'Erősen']] as const).map(([id, label]) => <button type="button" key={id} aria-pressed={steadiness === id} onClick={() => setSteadiness(id)}>{label}</button>)}
          </fieldset>
          <p className="note">{steadiness === 'soft' ? 'Kézremegéshez, álló helyben vett képhez.' : 'Séta közben vett, erősen rázkódó képhez; a szélekből több marad le.'}</p>
        </RenderDialog>
      )}
      {(dialog === 'matte' || dialog === 'light') && currentClip && (
        <MatteDialog mode={dialog === 'light' ? 'light' : 'back'} clip={currentClip} source={sources.get(currentClip.sourceId)!} time={Math.min(position!.sourceTime, currentClip.out - 0.01)} onClose={() => setDialog(null)}
          onRender={async (matte, signal, onProgress) => {
            const made = await derive(currentClip, sources.get(currentClip.sourceId)!, { matte, suffix: matte.back.kind === 'light' ? 'megvilágítva' : 'új háttérrel' }, signal, onProgress);
            addMedia(made);
            change((project) => swapClip(project, currentClip.id, made));
          }} />
      )}
      {dialog === 'grade' && footage.length > 1 && (
        <GradeDialog clips={clips} footage={footage} value={tint.grades} onSave={(next) => change({ grades: next })} onClose={() => setDialog(null)} />
      )}
      {dialog === 'behind' && currentClip && (
        <BehindDialog source={sources.get(currentClip.sourceId)!} from={Math.min(position!.sourceTime, currentClip.out - 0.1)} until={currentClip.out} onClose={() => setDialog(null)}
          onRender={async (behind, length, signal, onProgress) => {
            // Csak a szöveg alatti rész készül újra: a darab előtte és utána elválik.
            const parts = [time, time + length].reduce<Clip[]>((list, at) => (canSplit(list, at) ? split(list, at) : list), clips);
            const piece = parts[locate(parts, time + 0.001)!.index];
            const made = await derive(piece, sources.get(piece.sourceId)!, { behind: { ...behind, length: piece.out - piece.in }, suffix: 'szöveggel' }, signal, onProgress);
            addMedia(made);
            change((project) => swapClip({ ...project, clips: parts }, piece.id, made));
          }} />
      )}
      {dialog === 'grain' && currentClip && (
        <GrainDialog clip={currentClip} source={sources.get(currentClip.sourceId)!} time={Math.min(position!.sourceTime, currentClip.out - 0.01)} onClose={() => setDialog(null)}
          onRender={async (grain, signal, onProgress) => {
            const made = await derive(currentClip, sources.get(currentClip.sourceId)!, { grain, suffix: 'tisztítva' }, signal, onProgress);
            addMedia(made);
            change((project) => swapClip(project, currentClip.id, made));
          }} />
      )}
      {dialog === 'split' && currentClip && (
        <SplitDialog clip={currentClip} source={sources.get(currentClip.sourceId)!} onRead={probe} onClose={() => setDialog(null)}
          onRender={async (split, signal, onProgress) => {
            const made = await derive(currentClip, sources.get(currentClip.sourceId)!, { split, suffix: 'osztva' }, signal, onProgress);
            addMedia(made);
            change((project) => swapClip(project, currentClip.id, made));
          }} />
      )}
      {dialog === 'green' && currentClip && (
        <GreenDialog source={sources.get(currentClip.sourceId)!} time={Math.min(position!.sourceTime, currentClip.out - 0.01)} onClose={() => setDialog(null)}
          onRender={async (key, signal, onProgress) => {
            const made = await derive(currentClip, sources.get(currentClip.sourceId)!, { key, suffix: 'új háttérrel' }, signal, onProgress);
            addMedia(made);
            change((project) => swapClip(project, currentClip.id, made));
          }} />
      )}
      {dialog === 'volume' && currentClip && (
        <VolumeDialog clip={currentClip} name={sources.get(currentClip.sourceId)!.name} several={clips.length > 1} onClose={() => setDialog(null)}
          onGain={(gain, fadeIn, fadeOut, all) => commit(setFades(setGain(clips, all ? null : current, gain), all ? null : current, fadeIn, fadeOut), time)} />
      )}
      {dialog === 'freeze' && currentClip && (
        <FreezeDialog clip={currentClip.freeze ? currentClip : null} time={time} onClose={() => setDialog(null)} onRemove={actions.remove}
          onFreeze={(length) => {
            if (currentClip.freeze) commit(setFreeze(clips, current, length), position!.start);
            else commit(freeze(clips, time, length), time + 0.01);
          }} />
      )}
      {dialog === 'tidy' && (
        <TidyDialog clips={clips} sources={sources} transcript={transcript} onWrite={write} onClose={() => setDialog(null)}
          onTidy={(ranges, enhance, summary) => {
            saveEnhance(enhance);
            if (ranges.length > 0) commit(removeRanges(clips, ranges), 0);
            setMessage(summary);
          }} />
      )}
      {dialog === 'subtitles' && (
        <SubtitleDialog clips={clips} sources={sources} time={time} name={mainSource?.name ?? 'felirat'} transcript={spoken} onWrite={write}
          lines={subtitles} onLines={(next, merge) => change(({ subtitles: old }) => ({ subtitles: next(old) }), merge)}
          music={track} sounds={placedSounds} english={english} onEnglish={(next, merge) => change(({ english: old }) => ({ english: next(old) }), merge)}
          german={german} onGerman={(next, merge) => change(({ german: old }) => ({ german: next(old) }), merge)}
          shown={showSubtitles} onShown={(on) => change({ showSubtitles: on })} onClose={() => setDialog(null)} />
      )}
      {helpers}
      {dialog === 'tools' && (
        <ToolsDialog clips={clips} sources={sources} states={tools} pins={pins} onPins={setPins} habits={habits} onClose={() => setDialog((open) => (open === 'tools' ? null : open))} onSaveTab={openSave}
          facts={{ bars: !!tools.frame && !tools.frame.blocked && !tools.frame.used && hasOddClip(clips, sources, frame), bulky: bulky[0]?.id ?? null, single: clips.length < 3 ? total : 0 }}
          onAdvice={(cure, sourceId) => {
            if (cure === 'light') {
              setSavePicture(true);
              return openSave('video');
            }
            // Ami egy darabról szól, ahhoz előbb odaállunk.
            const at = sourceId && currentClip?.sourceId !== sourceId ? clips.findIndex((c) => c.sourceId === sourceId && !c.fixed && !c.freeze) : -1;
            if (at >= 0) seek(clipStart(clips, at) + 0.001);
            openTool(cure);
          }} />
      )}
      {(dialog === 'bookends' || dialog === 'style') && (
        <LibraryDialog part={dialog} clips={clips} current={currentClip && !currentClip.fixed && !currentClip.speed ? { clip: currentClip, source: sources.get(currentClip.sourceId)! } : null}
          makeStyle={(auto) => styleOf(project, library, auto)}
          onStyle={async (style) => {
            const { edits, media } = await applyStyle(style);
            media.forEach(addMedia);
            change(edits);
          }} onAdd={addBookend} onClose={() => setDialog(null)} />
      )}
      {dialog === 'title' && currentClip && mainSource && (
        <TitleDialog first={newTitle} colors={titleColors} value={edited?.title ?? null} at={edited?.from ?? time} size={size}
          frame={edited ? { source: sources.get(edited.title.sourceId)!, time: edited.title.time } : { source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }}
          onSave={saveTitle}
          onRemove={() => change(({ titles: old }) => ({ titles: old.filter((t) => t.id !== editedTitle) }))} onClose={() => setDialog(null)} />
      )}
      {dialog === 'sign' && currentClip && (
        <SignDialog value={edited ? { ...edited.title } : null} at={edited?.from ?? time} color={titleColors.sign}
          frame={edited ? { source: sources.get(edited.title.sourceId)!, time: edited.title.time } : { source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }}
          onSave={saveTitle} onRemove={() => change(({ titles: old }) => ({ titles: old.filter((t) => t.id !== editedTitle) }))} onClose={() => setDialog(null)} />
      )}
      {dialog === 'insert' && insertMedia && currentClip && mainSource && (
        <InsertDialog linked={!!openedInsert?.insert.linked} value={openedInsert ? inserts.find((i) => i.id === openedInsert.insert.id)! : null} media={insertMedia} at={openedInsert?.from ?? time} total={total} size={size}
          frame={openedInsert ? { source: sources.get(openedInsert.insert.sourceId)!, time: openedInsert.insert.time } : { source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }}
          onSave={(draft) => {
            if (openedInsert) {
              change(({ inserts: old }) => ({ inserts: old.map((i) => (i.id === openedInsert.insert.id ? { ...i, spot: undefined, ...draft } : i)) }));
              return;
            }
            const insert = insertAt(clips, time, insertMedia.id, draft);
            if (!insert) return;
            setSources((old) => new Map([...old, [insertMedia.id, insertMedia]]));
            change(({ inserts: old }) => ({ inserts: [...old, insert] }));
          }}
          onRemove={() => change(({ inserts: old }) => ({ inserts: old.filter((i) => i.id !== editedInsert) }))} onClose={() => setDialog(null)} />
      )}
      {dialog === 'narration' && (
        <NarrationDialog clips={clips} sources={sources} time={time} onClose={() => setDialog(null)}
          onKeep={(from, draft, media) => {
            const item = soundAt(clips, from, draft);
            if (!item) return;
            addMedia(media);
            change(({ sounds: old }) => ({ sounds: [...old, item] }));
          }} />
      )}
      {dialog === 'sound' && (
        <SoundDialog value={openedSound?.item ?? null} at={time} onRead={probe} onClose={() => setDialog(null)}
          onAdd={(media, gain) => {
            const item = soundAt(clips, time, { kind: 'effect', name: media.name, mediaId: media.id, start: 0, length: media.duration, gain });
            if (!item) return;
            addMedia(media);
            change(({ sounds: old }) => ({ sounds: [...old, item] }));
          }}
          onGain={(gain) => change(({ sounds: old }) => ({ sounds: old.map((s) => (s.id === editedSound ? { ...s, gain } : s)) }))}
          onRemove={() => change(({ sounds: old }) => ({ sounds: old.filter((s) => s.id !== editedSound) }))} />
      )}
      {dialog === 'mic' && currentClip && (
        <MicDialog source={sources.get(currentClip.sourceId)!} value={dubs[currentClip.sourceId] ?? null} onRead={probe} onClose={() => setDialog(null)}
          onSave={(dub, media) => {
            if (media) addMedia(media);
            change(({ dubs: old }) => ({ dubs: { ...old, [currentClip.sourceId]: dub } }));
          }}
          onRemove={() => change(({ dubs: { [currentClip.sourceId]: _, ...rest } }) => ({ dubs: rest }))} />
      )}
      {dialog === 'tag' && currentClip && (
        <TagDialog clips={clips} sources={sources} time={edited?.from ?? time} color={titleColors.tag ?? DEFAULT_COLOR.tag} value={edited ?? null} onClose={() => setDialog(null)}
          onSave={(title) => change(({ titles: old, titleColors: colors }) => ({ titleColors: { ...colors, tag: title.color }, titles: edited ? old.map((t) => (t.id === title.id ? title : t)) : [...old, title] }))}
          onRemove={() => change(({ titles: old }) => ({ titles: old.filter((t) => t.id !== editedTitle) }))} />
      )}
      {dialog === 'qr' && currentClip && (
        <QrDialog value={edited?.title ?? null} at={edited?.from ?? time} left={total - (edited?.from ?? Math.min(time, Math.max(0, total - 1)))} size={size} onSave={saveTitle} onClose={() => setDialog(null)}
          frame={edited ? { source: sources.get(edited.title.sourceId)!, time: edited.title.time } : { source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }}
          onRemove={() => change(({ titles: old }) => ({ titles: old.filter((t) => t.id !== editedTitle) }))} />
      )}
      {dialog === 'map' && currentClip && (
        <MapDialog value={openedInsert?.insert.route ?? null} size={size} at={openedInsert?.from ?? time} onClose={() => setDialog(null)}
          onSave={(media, route) => {
            setSources((old) => new Map([...old, [media.id, media]]));
            if (openedInsert) return change(({ inserts: old }) => ({ inserts: old.map((i) => (i.id === openedInsert.insert.id ? { ...i, mediaId: media.id, length: route.length, route } : i)) }));
            const insert = insertAt(clips, time, media.id, { length: route.length, start: 0, place: 'full', sound: false });
            if (insert) change(({ inserts: old }) => ({ inserts: [...old, { ...insert, route }] }));
          }}
          onRemove={() => change(({ inserts: old }) => ({ inserts: old.filter((i) => i.id !== editedInsert) }))} />
      )}
      {dialog === 'bridge' && clips[editedCut] && (() => {
        const shown = bridges.find(({ cut }) => cut === editedCut);
        const at = clipStart(clips, editedCut);
        return (
          <BridgeDialog between={[`${editedCut}. ${sources.get(clips[editedCut - 1].sourceId)!.name}`, `${editedCut + 1}. ${sources.get(clips[editedCut].sourceId)!.name}`]}
            room={bridgeRoom(clips, editedCut, (id) => sources.get(id)!.duration)} value={shown ? { kind: shown.kind, length: shown.to - shown.from } : null}
            onSave={(kind, length) => commit(setBridge(clips, editedCut, kind, length), Math.max(0, at - length - 1.5))} onClose={() => setDialog(null)} />
        );
      })()}
      {dialog === 'live' && currentClip && (() => {
        const fits = (c: Clip) => !c.fixed && !c.freeze && clipLength(c) >= 5;
        return (
          <LiveDialog value={currentClip.drift?.kind === 'live' ? currentClip.drift : null} size={size} long={clips.filter(fits).length} onClose={() => setDialog(null)}
            frame={{ source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }}
            onSave={(drift, all) => commit(clips.map((c, i) => {
              if (i !== current && !(all && fits(c))) return c;
              const { drift: _, ...rest } = c;
              return drift ? { ...rest, drift } : rest;
            }), time)} />
        );
      })()}
      {dialog === 'dissolve' && clips[editedCut] && (
        <DissolveDialog between={[editedCut - 1, editedCut].map((i) => `${i + 1}. ${sources.get(clips[i].sourceId)!.name}`) as [string, string]} many={clips.length > 2}
          value={clips[editedCut].dissolve ?? null} onClose={() => setDialog(null)}
          onSave={(dissolve, everywhere) => commit(setDissolve(clips, everywhere ? 'all' : editedCut, dissolve), Math.max(0, clipStart(clips, editedCut) - 1.5))} />
      )}
      {dialog === 'logo' && currentClip && mainSource && (
        <LogoDialog value={logo} media={logo ? sources.get(logo.mediaId) ?? null : null} size={size} onRead={probe}
          frame={{ source: sources.get(currentClip.sourceId)!, time: Math.min(position!.sourceTime, currentClip.out - 0.01) }}
          onSave={(next, media) => {
            setSources((old) => new Map([...old, [media.id, media]]));
            change({ logo: next });
          }}
          onRemove={() => change({ logo: null })} onClose={() => setDialog(null)} />
      )}
      {dialog === 'cover' && (
        <CoverDialog clips={clips} sources={sources} time={time} value={openedCover}
          onSave={(cover) => change(({ covers: old }) => ({ covers: openedCover ? old.map((c) => (c.id === cover.id ? cover : c)) : [...old, cover] }))}
          onRemove={() => change(({ covers: old }) => ({ covers: old.filter((c) => c.id !== editedCover) }))}
          onFaces={openedCover ? undefined : () => setDialog('faces')} onClose={() => setDialog((open) => (open === 'cover' ? null : open))} />
      )}
      {dialog === 'music' && (
        <MusicDialog music={music} listening={unheard ? progress : null} playing={playing} onPick={async (file) => void await pickMusic(file)} onToggle={toggle}
          onVolume={(volume) => change(({ music: old }) => ({ music: old && { ...old, volume } }))} onRemove={() => { pause(); change({ music: null }); }}
          at={time} parts={placeParts(songs, clips)}
          onPart={async (file) => {
            pause();
            const media = file && await probe(file);
            const song = file && media ? { ...(await measureSong(file, new AbortController().signal)), mediaId: media.id, name: file.name.replace(/\.[^.]+$/, ''), volume: music?.volume ?? 'medium' as const } : null;
            const part = partAt(clips, time, song);
            if (media) addMedia(media);
            if (part) change(({ songs: old }) => ({ songs: [...old, part] }));
          }}
          onPartVolume={(id, volume) => change(({ songs: old }) => ({ songs: old.map((p) => (p.id === id && p.song ? { ...p, song: { ...p.song, volume } } : p)) }))}
          onPartRemove={(id) => change(({ songs: old }) => ({ songs: old.filter((p) => p.id !== id) }))}
          ending={!!placedSongs[placedSongs.length - 1]?.ending}
          onEnding={async (on) => {
            const last = placedSongs[placedSongs.length - 1];
            const ending = on ? { beats: await findBeats(last.file, new AbortController().signal) } : undefined;
            change((old) => (last.id === null ? { music: old.music && { ...old.music, ending } } : { songs: old.songs.map((p) => (p.id === last.id && p.song ? { ...p, song: { ...p.song, ending } } : p)) }));
          }}
          onClose={() => { pause(); setDialog(null); }} />
      )}
      {dialog === 'speed' && currentClip && (
        <SpeedDialog clips={clips} clip={currentClip} name={`${current + 1}. ${sources.get(currentClip.sourceId)!.name}`} hasAudio={sources.get(currentClip.sourceId)!.hasAudio}
          onSpeed={actions.speed} onClose={() => setDialog(null)} />
      )}
      {dialog === 'export' && (
        <SaveDialog clips={clips} sources={sources} time={time} zoom={zoom} onZoom={(next) => change({ zoom: next }, 'zoom')} chapters={chapters}
          onChapters={(next, merge) => change({ chapters: next }, merge)}
          music={track} titles={placedTitles} subtitles={placedSubtitles} firstTab={saveTab} firstPicture={savePicture} inserts={placedInserts} covers={placedCovers} logo={placedLogo} sounds={placedSounds}
          shorts={placedShorts} onShorts={(next) => change(({ shorts: old }) => ({ shorts: next(old) }))}
          about={project.about} onAbout={(about) => change({ about }, 'leiras')} headline={project.headline} onHeadline={(headline) => change({ headline }, 'cim')} thumbs={project.thumbs} onThumbs={(thumbs, merge) => change({ thumbs }, merge)}
          scripts={[{ end: '', name: 'Magyar', lines: subtitles }, { end: '-en', name: 'angol', lines: english }, { end: '-de', name: 'német', lines: german }]}
          focuses={moves} wave={waveJob} size={size} reframed={frame.shape === 'wide' && !!mainSource && canWiden(mainSource) || (frame.edges === 'blur' && hasOddClip(clips, sources, frame))} blurEdges={frame.edges === 'blur'} bar={bar} fitShort={project.fitShort} onFitShort={(fitShort) => change({ fitShort })}
          onCheck={() => openTool('check')} onStamped={() => dispatch({ type: 'learn', learn: () => ({ review: { at: Date.now(), clips } }) })}
          onPack={(withFootage) => packProject(projectRef.current, library, timeRef.current, withFootage, mainSource?.name ?? 'projekt')}
          faces={faces} onSearch={search} look={look} grades={tint.grades} format={format} onFormat={(value) => change({ format: value })} follow={follow} onFollow={(value) => change({ follow: value })} uncheckedFaces={!!hideFaces && toSearch(toSegments(clips), faces).length > 0}
          framePath={framePath} onFramePath={(next, merge) => change({ framePath: next }, merge)} transcript={spoken} onWrite={write} spokenColor={spokenColor} onSpokenColor={(color) => change({ spokenColor: color })} captionStyle={captionStyle} onCaptionStyle={(style) => change({ captionStyle: style })} captions={captions} onCaptions={(next, merge) => change(({ captions: old }) => ({ captions: next(old) }), merge)}
          onClose={() => { setSavePicture(false); setDialog((open) => (open === 'export' ? null : open)); }} />
      )}
      {dialog === 'bloopers' && (
        <BlooperDialog clips={clips} sources={sources} onClose={() => setDialog(null)}
          onCut={(ranges) => {
            commit(removeRanges(clips, ranges), ranges[0].from);
            setMessage(`${ranges.length} bakit kivágtam. A visszavonás gomb egy lépésben visszahozza.`);
          }} />
      )}
      {dialog === 'faces' && (
        <FacesDialog clips={clips} sources={sources} time={time} faces={faces} value={hideFaces} inserts={inserts.length > 0} onSearch={search}
          onSave={(value) => change({ hideFaces: value })} onRemove={() => change({ hideFaces: null })}
          onManual={() => { setEditedCover(null); setDialog('cover'); }} onClose={() => setDialog((open) => (open === 'faces' ? null : open))} />
      )}
      {dialog === 'target' && (
        <TargetDialog clips={clips} sources={sources} transcript={transcript} onWrite={write} onClose={() => setDialog(null)}
          onApply={(ranges, speed, length) => {
            const cut = ranges.length ? removeRanges(clips, ranges) : clips;
            commit(speed === 1 ? [...cut] : gentlePace(cut, speed), 0);
            setMessage(`A videó ${formatTime(length, false)} hosszú lett. A visszavonás gomb egy lépésben visszahozza, ami kimaradt.`);
          }} />
      )}
      {dialog === 'reorder' && (
        <ReorderDialog clips={clips} sources={sources} transcript={transcript} onWrite={write} onClose={() => setDialog(null)}
          onSave={(next) => {
            commit(next, 0);
            setMessage('Átrendeztem a videót a mondatok szerint. Hallgasd meg az új illesztéseket.');
          }} />
      )}
      {dialog === 'teaser' && currentClip && (
        <TeaserDialog clips={clips} sources={sources} time={time} transcript={transcript} onSave={(next) => commit(next, 0)} onClose={() => setDialog(null)} />
      )}
      {dialog === 'retakes' && (
        <RetakesDialog clips={clips} sources={sources} transcript={transcript} onWrite={write} onClose={() => setDialog(null)}
          onCut={(ranges, count) => {
            commit(removeRanges(clips, ranges), ranges[0].from);
            setMessage(`${count} mondatból egy-egy változat maradt. A visszavonás gomb egy lépésben visszahozza a többit.`);
          }} />
      )}
      {dialog === 'pace' && (
        <PaceDialog clips={clips} sources={sources} onGo={seek} onClose={() => setDialog(null)}
          events={[...placedTitles, ...placedInserts, ...placedFocuses].flatMap(({ from, to }) => [from, to])}
          onFocus={(at) => change(({ focuses: old }) => ({ focuses: [...old, focusAtTime(clips, at, { length: 5, x: 0.5, y: 0.45, zoom: 1.25 })!] }))} />
      )}
      {dialog === 'text' && (
        <TextDialog onBeep={(ranges) => void beep(ranges)} clips={clips} sources={sources} time={time} transcript={transcript} onWrite={write} onClose={() => setDialog(null)}
          onCut={(ranges) => {
            commit(removeRanges(clips, ranges), ranges[0].from);
            setMessage(`${ranges.length} részt kivágtam a szöveg alapján. A visszavonás gomb egy lépésben visszahozza.`);
          }} />
      )}
      {dialog === 'silence' && (
        <SilenceDialog clips={clips} sources={sources} onClose={() => setDialog(null)}
          onCut={(ranges) => {
            commit(removeRanges(clips, ranges), 0);
            setMessage(`${ranges.length} szünetet kivágtam. A visszavonás gomb egy lépésben visszahozza.`);
          }} />
      )}
    </div>
    </LookContext>
    </ReportContext>
  );
}

interface ToolProps {
  icon: IconName;
  long: string;
  short?: string;
  title: string;
  accent?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

function Tool({ icon, long, short, title, accent, disabled, onClick }: ToolProps) {
  return (
    <button type="button" className={`tool${accent ? ' accent' : ''}`} title={title} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
      <span className="tool-long">{long}</span>
      <span className="tool-short" aria-hidden="true">{short ?? long}</span>
    </button>
  );
}
