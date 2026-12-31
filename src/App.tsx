import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ExportDialog } from './components/ExportDialog';
import { Start } from './components/Start';
import { Timeline, type TimelineHandle } from './components/Timeline';
import { Icon, Logo, type IconName } from './components/icons';
import { clearStoredExports } from './export/client';
import { ThumbStore } from './media/ThumbStore';
import { probe } from './media/probe';
import { formatTime, resolutionLabel } from './model/format';
import { emptyHistory, historyReducer } from './model/history';
import { MIN_CLIP, canSplit, clipStart, locate, move, newId, remove, split, totalDuration, trim } from './model/timeline';
import type { Clip, Source } from './model/types';
import { PreviewPlayer } from './player/PreviewPlayer';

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

export function App() {
  const [history, dispatch] = useReducer(historyReducer, emptyHistory);
  const [sources, setSources] = useState<Map<string, Source>>(() => new Map());
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [noPreview, setNoPreview] = useState<ReadonlySet<string>>(() => new Set());
  const [thumbs] = useState(() => new ThumbStore());

  const fileInput = useRef<HTMLInputElement>(null);
  const player = useRef<PreviewPlayer | null>(null);
  const timeline = useRef<TimelineHandle>(null);
  const unsaved = useRef(false);
  const clips = history.present;
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const timeRef = useRef(time);
  timeRef.current = time;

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

  /** Módosítás az idősávon; `at` a lejátszófej új helye. */
  const commit = useCallback((next: Clip[], at?: number) => {
    unsaved.current = next.length > 0;
    if (at !== undefined) setTime(Math.min(Math.max(at, 0), totalDuration(next)));
    dispatch({ type: 'commit', clips: next });
  }, []);

  const addFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    setMessage(null);
    const added: Source[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        added.push(await probe(file));
      } catch (error) {
        console.warn(file.name, error);
        failed.push(file.name);
      }
    }
    if (added.length > 0) {
      setSources((old) => new Map([...old, ...added.map((s) => [s.id, s] as const)]));
      const before = clipsRef.current;
      const fresh = added.map((s): Clip => ({ id: newId(), sourceId: s.id, in: 0, out: s.duration, muted: false }));
      commit([...before, ...fresh], before.length ? totalDuration(before) : 0);
    }
    if (failed.length > 0) {
      setMessage(`Nem sikerült megnyitni: ${failed.join(', ')}. MP4, MOV, WebM és MKV videókkal működik.`);
    }
    setBusy(false);
  }, [commit]);

  const addSample = async () => {
    setBusy(true);
    try {
      const response = await fetch('./minta.mp4');
      if (!response.ok) throw new Error(String(response.status));
      await addFiles([new File([await response.blob()], 'Balaton.mp4', { type: 'video/mp4' })]);
    } catch {
      setMessage('A mintavideó most nem tölthető le.');
      setBusy(false);
    }
  };

  // Fájlok behúzása bárhová az oldalon.
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      void addFiles([...event.dataTransfer.files]);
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
      timeline.current?.setTime(t);
      // Tizedmásodpercnél sűrűbben nem kell újrarajzolni a felületet.
      if (!p.isPlaying || Math.floor(t * 10) !== Math.floor(timeRef.current * 10)) setTime(t);
    };
    p.onPlaying = setPlaying;
    p.onSourceError = (id) => setNoPreview((old) => new Set(old).add(id));
    player.current = p;
    return () => {
      p.destroy();
      player.current = null;
    };
  }, []);

  useEffect(() => {
    player.current?.setTimeline(clips, sources, timeRef.current);
  }, [clips, sources]);

  const seek = useCallback((t: number) => player.current?.seek(t), []);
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
      remove() {
        const { clips, pos } = now();
        if (pos) commit(remove(clips, pos.index), pos.start);
      },
      mute() {
        const { clips, pos, time } = now();
        if (pos) commit(clips.map((c, i) => (i === pos.index ? { ...c, muted: !c.muted } : c)), time);
      },
      move(delta: -1 | 1) {
        const { clips, pos } = now();
        if (!pos) return;
        const next = move(clips, pos.index, delta);
        const to = Math.min(Math.max(pos.index + delta, 0), clips.length - 1);
        commit(next, clipStart(next, to));
      },
      step(direction: -1 | 1) {
        const { clips, pos } = now();
        if (!pos) return;
        const clip = clips[pos.index];
        const fps = sources.get(clip.sourceId)?.frameRate ?? 30;
        // A kockák határára igazítunk, egy hajszállal utána, hogy biztosan az új kocka látsszon.
        const frame = Math.floor(pos.sourceTime * fps + 0.01) + direction;
        seek(pos.start + frame / fps + 0.001 - clip.in);
      },
      undo() {
        pause();
        dispatch({ type: 'undo' });
      },
      redo() {
        pause();
        dispatch({ type: 'redo' });
      },
    };
  }, [commit, pause, seek, sources]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (exporting || clipsRef.current.length === 0) return;
      const ctrl = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (ctrl && key === 'z') (event.shiftKey ? actions.redo : actions.undo)();
      else if (ctrl && key === 'y') actions.redo();
      else if (ctrl || event.altKey) return;
      else if (key === ' ') {
        // A fókuszált gombon a szóköz a gombot nyomná meg.
        (document.activeElement as HTMLElement | null)?.blur();
        toggle();
      } else if (key === 's') actions.split();
      else if (key === 'delete' || key === 'backspace') actions.remove();
      else if (key === 'arrowleft') actions.step(-1);
      else if (key === 'arrowright') actions.step(1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, exporting, toggle]);

  const pick = () => fileInput.current?.click();
  const picker = (
    <input ref={fileInput} type="file" accept="video/*,.mkv" multiple hidden data-testid="file-input"
      onChange={(event) => {
        void addFiles([...(event.target.files ?? [])]);
        event.target.value = '';
      }} />
  );
  const notice = message && (
    <div className="toast" role="alert">
      <span>{message}</span>
      <button type="button" className="icon-btn" aria-label="Üzenet bezárása" onClick={() => setMessage(null)}><Icon name="close" /></button>
    </div>
  );

  if (!editing) {
    return <>{picker}<Start busy={busy} onPick={pick} onSample={addSample} />{notice}</>;
  }

  const atStart = !position || position.sourceTime - currentClip!.in < 0.001;
  const atEnd = !position || currentClip!.out - position.sourceTime < 0.001;
  const usedSources = [...new Set(clips.map((c) => c.sourceId))].map((id) => sources.get(id)!);

  return (
    <div className="editor">
      {picker}
      <header className="bar">
        <h1><Logo /></h1>
        <p className="summary">
          {usedSources[0] && `${usedSources[0].name}${usedSources.length > 1 ? ` és még ${usedSources.length - 1} videó` : ''} · ${resolutionLabel(usedSources[0].width, usedSources[0].height)}`}
        </p>
        <button type="button" className="icon-btn" aria-label="Visszavonás" disabled={history.past.length < 2} onClick={actions.undo}><Icon name="undo" /></button>
        <button type="button" className="icon-btn" aria-label="Mégis" disabled={history.future.length === 0} onClick={actions.redo}><Icon name="redo" /></button>
        <button type="button" className="btn primary" disabled={clips.length === 0} onClick={() => { pause(); setExporting(true); }}>
          <Icon name="save" />Mentés
        </button>
      </header>

      <div className="stage" ref={stage}>
        <video muted />
        <video muted />
        {clips.length === 0 && (
          <div className="stage-note"><p>Minden darabot töröltél.</p><button type="button" className="btn" onClick={pick}><Icon name="plus" />Videó hozzáadása</button></div>
        )}
        {currentClip && noPreview.has(currentClip.sourceId) && (
          <div className="stage-note"><p>Ezt a videót a böngésző nem tudja lejátszani (például HEVC/H.265). A gyors mentés ettől még működhet, vagy próbáld Chrome-mal, Safarival.</p></div>
        )}
      </div>

      <div className="transport">
        <div className="time"><strong>{formatTime(time)}</strong><span> / {formatTime(total)}</span></div>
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
        <Tool icon="trimStart" long="Eleje le" title="A darab eleje a lejátszófejig lekerül" onClick={actions.trimStart} disabled={atStart || currentClip!.out - position!.sourceTime < MIN_CLIP} />
        <Tool icon="split" long="Kettévágás itt" short="Kettévág" accent title="Kettévágás a lejátszófejnél (S)" onClick={actions.split} disabled={!canSplit(clips, time)} />
        <Tool icon="trimEnd" long="Vége le" title="A darab vége a lejátszófejtől lekerül" onClick={actions.trimEnd} disabled={atEnd || position!.sourceTime - currentClip!.in < MIN_CLIP} />
        <Tool icon="trash" long="Törlés" title="Az aktuális darab törlése (Delete)" onClick={actions.remove} disabled={!currentClip} />
        <Tool icon="left" long="Előrébb" title="A darab előrébb kerül a sorban" onClick={() => actions.move(-1)} disabled={current <= 0} />
        <Tool icon="right" long="Hátrébb" title="A darab hátrébb kerül a sorban" onClick={() => actions.move(1)} disabled={current < 0 || current >= clips.length - 1} />
        <Tool icon={currentClip?.muted ? 'sound' : 'mute'} long={currentClip?.muted ? 'Hang vissza' : 'Némítás'} short={currentClip?.muted ? 'Hang' : 'Némít'}
          title="Az aktuális darab hangja" onClick={actions.mute} disabled={!currentClip || !sources.get(currentClip.sourceId)!.hasAudio} />
        {phone && <Tool icon="plus" long="Videó" title="Videó hozzáadása" onClick={pick} disabled={busy} />}
      </div>

      <Timeline ref={timeline} clips={clips} sources={sources} current={current} thumbs={thumbs} centered={phone}
        onScrub={seek} onScrubStart={pause} onAdd={pick}
        onTrimPreview={(i, edge, value) => player.current?.peek(clips[i].sourceId, edge === 'in' ? value : value - 0.01)}
        onTrim={(i, edge, value) => {
          const next = trim(clips, i, edge, value, sources.get(clips[i].sourceId)!.duration);
          const at = edge === 'in' ? clipStart(next, i) : clipStart(next, i + 1) - 0.01;
          if (next[i][edge] === clips[i][edge]) seek(at);
          else commit(next, at);
        }} />

      {notice}
      {exporting && (
        <ExportDialog clips={clips} sources={sources} time={time} onClose={() => setExporting(false)} onSaved={() => { unsaved.current = false; }} />
      )}
    </div>
  );
}

interface ToolProps {
  icon: IconName;
  long: string;
  short?: string;
  title: string;
  accent?: boolean;
  disabled: boolean;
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
