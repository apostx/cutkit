import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isPhone } from '../device';
import { formatBytes, formatTime } from '../model/format';
import { toSearch } from '../faces/search';
import type { Range } from '../audio/silence';
import { faceAt, followFaces } from '../model/faces';
import { compilePath, pathAt, setPoint, shiftPath } from '../model/path';
import { FORMATS, LONGEST_SHORT, cropAt, cropWindow, markShort, shortSize } from '../model/shorts';
import { locate, mainSourceId, removeRanges, toSegments, totalDuration } from '../model/timeline';
import { captionsFrom, placeDrafts, placeTitles, sliceTitles } from '../model/titles';
import { sliceRange } from '../model/inserts';
import { StageLayer } from '../player/StageLayer';
import { placeWords } from '../model/transcript';
import { behindView } from '../model/view';
import { toLines } from '../speech/lines';
import { speechPossible } from '../speech/manager';
import { toWrite } from '../speech/writer';
import { CaptionPanel } from './CaptionPanel';
import { ShortIdeas } from './ShortIdeas';
import { useWriting } from './Writing';
import { countJumps } from '../model/zoom';
import { FaceSearch, useSearch } from './FaceSearch';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';
import { Icon } from './icons';
import type { SaveProps, SaveSettings } from './SaveDialog';
import type { ExportRequest } from './useExport';
import { bitrateFor } from './VideoTab';

/** Az idősáv azon részei, amik egyik részletbe sem esnek. */
function outside(ranges: readonly Range[], total: number): Range[] {
  const out: Range[] = [];
  let at = 0;
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    if (from > at) out.push({ from: at, to: from });
    at = Math.max(at, to);
  }
  if (at < total) out.push({ from: at, to: total });
  return out;
}

export function ShortsTab({ clips, sources, time, zoom, music, titles, inserts, covers, logo, sounds, framePath, onFramePath, faces, onSearch, follow, onFollow, format, onFormat, shorts, onShorts, captions, onCaptions, look, transcript, onWrite, spokenColor, onSpokenColor, audible, canSound, canEncode, canPicture, enhance, picture, error, start }: SaveProps & SaveSettings) {
  const total = totalDuration(clips);
  const [now, setNow] = useState(time);
  const [from, setFrom] = useState(() => Math.max(0, Math.min(time, total - 5)));
  const [to, setTo] = useState(() => Math.min(total, Math.max(0, Math.min(time, total - 5)) + 30));
  const [x, setX] = useState(zoom.on ? zoom.x : 0.5);

  const part = removeRanges(clips, [{ from: 0, to: from }, { from: to, to: total }]);
  const length = Math.max(0, to - from);
  const first = sources.get(mainSourceId(part.length ? part : clips))!;
  const shape = FORMATS.find(({ id }) => id === format)!;
  const window = cropWindow(first.width, first.height, shape.ratio);
  const path = useMemo(() => (follow ? followFaces(faces, clips, follow.picks, window.width, first.width / first.height) : compilePath(framePath, clips)), [follow, faces, framePath, clips, window.width]);
  const crop = { x, ...(path.length > 0 && { path }) };
  const position = cropAt(crop, now, window.width);
  const center = pathAt(path, now, true)?.x ?? x;
  /** A keret helye: egyetlen hely, vagy ha mozog, egy pont az adott pillanatban. */
  const aim = (to: number) => {
    const here = locate(clips, now);
    if (framePath.length === 0 || follow || !here) return setX(to);
    onFramePath(setPoint(framePath, { sourceId: clips[here.index].sourceId, time: here.sourceTime, x: to, y: 0.5 }), 'keret');
  };
  /** A kép koppintása: követésnél arra az emberre vált, akire koppintanak. */
  const [missed, setMissed] = useState(false);
  const tap = (tapX: number, tapY: number) => {
    const here = locate(clips, now);
    if (!follow || !here) return aim(tapX);
    const spot = behindView(clips[here.index].view, tapX, tapY, first.width, first.height);
    const person = faceAt(faces, clips[here.index].sourceId, here.sourceTime, spot.x, spot.y);
    setMissed(!person);
    if (person) onFollow({ picks: [person, ...follow.picks.filter((p) => p !== person)] });
  };
  const mode = follow ? 'face' : framePath.length > 0 ? 'path' : 'still';
  const setMode = (next: typeof mode) => {
    const here = locate(clips, now);
    setMissed(false);
    onFollow(next === 'face' ? { picks: follow?.picks ?? [] } : null);
    onFramePath(next === 'path' && here ? [{ sourceId: clips[here.index].sourceId, time: here.sourceTime, x, y: 0.5 }] : []);
  };
  const size = shortSize(first, shape.ratio);
  const used = [...new Set(part.map((c) => sources.get(c.sourceId)!))];
  const bitrate = used.length ? bitrateFor(size.width, size.height, Math.max(...used.map((s) => s.frameRate)), used) : 0;
  const segments = toSegments(part);
  const drafts = useMemo(() => placeDrafts(captions, clips).filter((c) => c.from < to - 0.05 && c.to > from + 0.05), [captions, clips, from, to]);
  const onScreen = useMemo(() => [...titles, ...placeTitles(captions, clips).map((c) => ({ ...c, spokenColor }))], [titles, captions, clips, spokenColor]);
  const searching = useSearch().name === 'searching';
  const writing = useWriting().name === 'writing' || searching;
  /** Követéshez a mostani részletet és a listán lévőket kell átnézni. */
  const unseen = follow ? toSearch(toSegments(removeRanges(clips, outside([{ from, to }, ...shorts], total))), faces) : [];
  const [playing, setPlaying] = useState(false);
  const player = useRef<MiniPlayerHandle>(null);
  const layer = useRef<StageLayer | null>(null);
  const overlay = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas) return;
    const created = new StageLayer(canvas);
    layer.current = created;
    return () => {
      created.destroy();
      layer.current = null;
    };
  }, []);
  useEffect(() => layer.current?.set({ titles: onScreen, inserts, sources, logo: logo && { ...logo.range, logo } }, shape.ratio), [onScreen, inserts, sources, logo, shape.ratio]);
  useEffect(() => layer.current?.draw(now, playing), [now, playing]);
  const zooming = zoom.on && countJumps(segments) > 0;
  const estimate = ((bitrate + 192_000) * length) / 8;
  const problem = length < 1 ? 'A vége az eleje után legyen, legalább 1 másodperccel.'
    : format === 'shorts' && length > LONGEST_SHORT + 0.5 ? 'Egy Shorts legfeljebb 3 perc lehet. Válassz rövidebb részt.' : null;
  const extras = [picture && 'képjavítás', enhance && 'hangjavítás', zooming && 'vágások elrejtése'].filter(Boolean);

  /** Egy részlet mentése. Minden, ami a teljes videó idejében van, a részlet elejéhez igazodik. */
  const request = (range: { from: number; to: number; x: number }, suffix = ''): ExportRequest => {
    const chosen = removeRanges(clips, [{ from: 0, to: range.from }, { from: range.to, to: total }]);
    const pieces = toSegments(chosen);
    const main = sources.get(mainSourceId(chosen))!;
    const output = shortSize(main, shape.ratio);
    const files = [...new Set(chosen.map((c) => sources.get(c.sourceId)!))];
    const rate = bitrateFor(output.width, output.height, Math.max(...files.map((s) => s.frameRate)), files);
    return {
      segments: pieces, sources, enhance, music, picture: picture && canPicture, smart: false,
      estimate: ((rate + 192_000) * (range.to - range.from)) / 8,
      fileName: `${main.name}-${shape.suffix}${suffix}.mp4`,
      titles: sliceTitles(onScreen, range.from, range.to),
      inserts: sliceRange(inserts, range.from, range.to),
      covers: sliceRange(covers, range.from, range.to).map((c) => ({ ...c, path: shiftPath(c.path, range.from) })),
      sounds: sliceRange(sounds, range.from, range.to),
      logo: logo && { ...logo, range: { from: logo.range.from - range.from, to: logo.range.to - range.from } },
      zoom: zoom.on && countJumps(pieces) > 0 ? zoom : null, look,
      precise: { ...output, bitrate: rate, crop: { x: range.x, ratio: shape.ratio, ...(path.length > 0 && { path: shiftPath(path, range.from) }) } },
    };
  };

  return (
    <>
      <MiniPlayer ref={player} clips={clips} sources={sources} time={now} onTime={setNow} onPlaying={setPlaying} covers={covers} onPoint={window.width < 1 ? tap : undefined}>
        <span className="crop" style={{ width: `${window.width * 100}%`, height: `${window.height * 100}%`, left: `${position * (1 - window.width) * 100}%`, top: `${(1 - window.height) * 50}%` }}><canvas ref={overlay} /></span>
      </MiniPlayer>
      <fieldset className="sizes">
        <legend>Formátum</legend>
        {FORMATS.map(({ id, name, about }) => <button type="button" key={id} aria-pressed={id === format} title={about} onClick={() => onFormat(id)}>{name}</button>)}
      </fieldset>
      <p className="note">{shape.about}.</p>
      {window.width < 1 && (
        <>
          <fieldset className="sizes">
            <legend>Keret</legend>
            {([['still', 'Egy helyben'], ['face', 'Követi az arcot'], ['path', 'Pontokon át']] as const).map(([id, label]) => (
              <button type="button" key={id} aria-pressed={mode === id} onClick={() => mode !== id && setMode(id)}>{label}</button>
            ))}
          </fieldset>
          {mode === 'face' ? (
            <>
              <FaceSearch missing={unseen} onSearch={onSearch} some={faces.seen.length > 0} />
              {unseen.length === 0 && !searching && (
                <p className="note" aria-live="polite">
                  {missed ? 'Itt nem látok arcot. Koppints pontosan egy arcra.'
                    : path.length === 0 ? 'Ebben a videóban nem találtam arcot, ezért a keret egy helyben marad.'
                      : 'A legnagyobb arcot követi. Ha mást kövessen, koppints rá a képen.'}
                </p>
              )}
            </>
          ) : (
            <>
              {mode === 'path' && <p className="note">Tekerj oda, ahol máshol vagy a képen, és koppints magadra. Eddig {framePath.length} pont, köztük magától mozog.</p>}
              <label className="slide">
                <span>Keret helye</span>
                <input type="range" min={0} max={1} step={0.01} value={center} onChange={(e) => aim(Number(e.target.value))} />
              </label>
            </>
          )}
        </>
      )}
      <div className="range">
        <button type="button" className="choice" onClick={() => setFrom(now)}>Innen induljon</button>
        <strong>{formatTime(from)} – {formatTime(to)}<span>{length.toLocaleString('hu', { maximumFractionDigits: 1 })} mp</span></strong>
        <button type="button" className="choice" onClick={() => setTo(now)}>Eddig tartson</button>
      </div>
      <div className="short-list">
        <button type="button" className="choice" disabled={problem !== null || segments.length === 0} onClick={() => {
          const mark = markShort(clips, from, to, x);
          if (mark) onShorts((old) => [...old, mark]);
        }}><Icon name="plus" size={20} />Felveszem a listára</button>
        {shorts.length === 0 ? <p className="note">Ha több Shortsot készítenél ebből a videóból, gyűjtsd össze a részleteket, és egyszerre elkészülnek.</p> : (
          <ol>
            {shorts.map((mark, i) => (
              <li key={mark.id}>
                <button type="button" onClick={() => {
                  setFrom(mark.from);
                  setTo(mark.to);
                  setX(mark.x);
                  player.current?.seek(mark.from);
                }}>{i + 1}. {formatTime(mark.from)} – {formatTime(mark.to)}</button>
                <button type="button" className="icon-btn" aria-label={`${i + 1}. részlet törlése`} onClick={() => onShorts((old) => old.filter((m) => m.id !== mark.id))}><Icon name="trash" size={20} /></button>
              </li>
            ))}
          </ol>
        )}
      </div>
      {audible && canSound && (speechPossible() || transcript.words.length > 0) && (
        <ShortIdeas clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} onPick={(idea) => {
          setFrom(Math.max(0, idea.from - 0.1));
          setTo(Math.min(total, idea.to + 0.25));
          player.current?.seek(idea.from);
        }} />
      )}
      {audible && canSound && (isPhone() && transcript.words.length === 0
        ? <p className="note">Automatikus felirat csak gépen készíthető, mert telefonon nem fér el a memóriában.</p>
        : problem === null && segments.length > 0 && (
          <CaptionPanel missing={toWrite(segments, sources, transcript)} onWrite={onWrite} lines={drafts} time={now}
            spokenColor={spokenColor} onSpokenColor={onSpokenColor}
            onSeek={(t) => player.current?.seek(t)}
            onLines={() => {
              const words = placeWords(transcript, clips).filter(({ at, word }) => !word.hum && at.to > from && at.from < to)
                .map(({ at, word }) => ({ ...word, from: Math.max(0, at.from - from), to: Math.min(to, at.to) - from }));
              const lines = toLines(words, to - from);
              onCaptions((old) => [...old.filter((c) => !drafts.some((d) => d.title.id === c.id)), ...captionsFrom(lines, clips, from)]);
              return lines.length > 0;
            }}
            onText={(id, text) => onCaptions((old) => old.map((c) => (c.id === id ? { ...c, text, unsure: false } : c)), `felirat ${id}`)}
            onClear={() => onCaptions((old) => old.filter((c) => !drafts.some((d) => d.title.id === c.id)))} />
        ))}
      <div className="sheet-foot">
        {(error || problem) && <p className="error" role="alert">{error ?? problem}</p>}
        {!canEncode && <p className="error">Ez a böngésző nem tudja a videót újrakódolni. Frissítsd, vagy próbáld Chrome-mal.</p>}
        <p className="note">
          {size.width}×{size.height}, kb. {formatBytes(estimate)}.
          {extras.length > 0 && ` A Videó fülön bekapcsolt ${extras.join(' és ')} itt is érvényes.`}
        </p>
        {shorts.length > 0 && (
          <button type="button" className="btn primary big" disabled={!canEncode || writing} onClick={() => start(shorts.map((mark, i) => request(mark, `-${i + 1}`)))}>
            Mind a {shorts.length} elkészítése
          </button>
        )}
        <button type="button" className={`btn big${shorts.length > 0 ? '' : ' primary'}`} disabled={!canEncode || problem !== null || segments.length === 0 || writing}
          onClick={() => start(request({ from, to, x }))}>
          {shorts.length > 0 ? 'Csak a mostani részlet' : format === 'shorts' ? 'Shorts elkészítése' : 'Videó elkészítése'}
        </button>
      </div>
    </>
  );
}
