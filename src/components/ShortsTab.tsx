import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isPhone } from '../device';
import { formatBytes, formatTime } from '../model/format';
import { toSearch } from '../faces/search';
import type { Range } from '../audio/silence';
import { faceAt, followFaces, steady } from '../model/faces';
import { compilePath, mergePoints, pathAt, setPoint, shiftPath } from '../model/path';
import { FORMATS, LONGEST_SHORT, cropAt, cropWindow, markShort, shortSize } from '../model/shorts';
import { locate, mainSourceId, removeRanges, toSegments, totalDuration } from '../model/timeline';
import { captionsFrom, cropSign, placeDrafts, placeTitles, sliceTitles, type PlacedTitle } from '../model/titles';
import { sliceRange } from '../model/inserts';
import { sliceSongs } from '../model/songs';
import { StageLayer } from '../player/StageLayer';
import { placeWords } from '../model/transcript';
import { behindView, throughView } from '../model/view';
import { toLines } from '../speech/lines';
import { speechPossible } from '../speech/manager';
import { toWrite } from '../speech/writer';
import { CaptionPanel } from './CaptionPanel';
import { ShortIdeas } from './ShortIdeas';
import { useWriting } from './Writing';
import { countJumps } from '../model/zoom';
import { FaceSearch, useSearch } from './FaceSearch';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';
import { FollowBar } from './FollowBar';
import { FitPreview } from './FitPreview';
import { useFollow } from './useFollow';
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

export function ShortsTab({ clips, sources, time, zoom, music, titles, inserts, covers, logo, sounds, framePath, onFramePath, focuses, bar, fitShort, onFitShort, faces, onSearch, follow, onFollow, format, onFormat, shorts, onShorts, captions, onCaptions, look, grades, transcript, onWrite, spokenColor, onSpokenColor, captionStyle, onCaptionStyle, audible, canSound, canEncode, canPicture, enhance, picture, error, start }: SaveProps & SaveSettings) {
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
  const position = fitShort ? 0.5 : cropAt(crop, now, window.width);
  const clipNow = clips[locate(clips, now)?.index ?? 0];
  const center = pathAt(path, now, true)?.x ?? x;
  /** A keret helye: egyetlen hely, vagy ha mozog, egy pont az adott pillanatban. */
  const aim = (to: number, y = 0.5) => {
    const here = locate(clips, now);
    if (framePath.length === 0 || follow || !here) return setX(to);
    onFramePath(setPoint(framePath, { sourceId: clips[here.index].sourceId, time: here.sourceTime, x: to, y }), 'keret');
  };
  /** A kép koppintása: követésnél arra az emberre vált, akire koppintanak. */
  const [missed, setMissed] = useState(false);
  const tap = (tapX: number, tapY: number) => {
    const here = locate(clips, now);
    if (!follow || !here) return aim(tapX, tapY);
    const spot = behindView(clips[here.index].view, tapX, tapY, first.width, first.height);
    const person = faceAt(faces, clips[here.index].sourceId, here.sourceTime, spot.x, spot.y);
    setMissed(!person);
    if (person) onFollow({ picks: [person, ...follow.picks.filter((p) => p !== person)] });
  };
  const following = useFollow();
  const spot = locate(clips, now);
  const near = !follow && spot ? framePath.find((p) => p.sourceId === clips[spot.index].sourceId && Math.abs(p.time - spot.sourceTime) < 0.15) : undefined;
  /** A megkoppintott ember vagy tárgy követése a mostani darabon végig. Csúszkával megadott pontnál nem tudni, mit kövessen. */
  const track = async () => {
    const clip = spot && clips[spot.index];
    if (!clip || !near) return;
    const source = sources.get(clip.sourceId)!;
    const ratio = source.width / source.height;
    const target = behindView(clip.view, near.x, near.y, source.width, source.height);
    const found = await following.follow({ file: source.file, from: clip.in, to: clip.out, time: near.time, region: { ...target, width: 0.12, height: 0.12 * ratio } });
    if (!found?.length) return;
    const seen = found.map(({ time, x: px, y }) => ({ time, x: throughView(clip.view, px, y, ratio, 1).x }));
    onFramePath(mergePoints(framePath, steady(seen, window.width).map((p) => ({ ...p, sourceId: clip.sourceId, y: 0.5 }))));
  };
  const mode = fitShort ? 'fit' : follow ? 'face' : framePath.length > 0 ? 'path' : 'still';
  const setMode = (next: typeof mode) => {
    const here = locate(clips, now);
    setMissed(false);
    onFitShort(next === 'fit');
    onFollow(next === 'face' ? { picks: follow?.picks ?? [] } : null);
    onFramePath(next === 'path' && here ? [{ sourceId: clips[here.index].sourceId, time: here.sourceTime, x, y: 0.5 }] : []);
  };
  const size = shortSize(first, shape.ratio);
  const used = [...new Set(part.map((c) => sources.get(c.sourceId)!))];
  const bitrate = used.length ? bitrateFor(size.width, size.height, Math.max(...used.map((s) => s.frameRate)), used) : 0;
  const segments = toSegments(part);
  const drafts = useMemo(() => placeDrafts(captions, clips).filter((c) => c.from < to - 0.05 && c.to > from + 0.05), [captions, clips, from, to]);
  /** A címek és a felirat. A rajzolt jelek a jelenethez tartoznak, ezért a kivágással együtt kell őket áthelyezni. */
  const titlesFor = (fixedX: number): PlacedTitle[] => [
    ...titles.flatMap((item) => {
      if (!item.title.sign) return [item];
      if (fitShort && window.width < 1) {
        // A teljes kép középen áll, a jel vele együtt kicsinyedik.
        const tall = shape.ratio / (first.width / first.height);
        const place = (y: number) => 0.5 + (y - 0.5) * tall;
        return [{ ...item, title: { ...item.title, sign: { ...item.title.sign, y1: place(item.title.sign.y1), y2: place(item.title.sign.y2) } } }];
      }
      const left = cropAt({ x: fixedX, ...(path.length > 0 && { path }) }, (item.from + item.to) / 2, window.width) * (1 - window.width);
      const sign = cropSign(item.title.sign, left, (1 - window.height) / 2, window.width, window.height);
      return sign ? [{ ...item, title: { ...item.title, sign } }] : [];
    }),
    ...placeTitles(captions, clips).map((c) => ({ ...c, spokenColor, captionStyle })),
  ];
  const onScreen = useMemo(() => titlesFor(x), [titles, captions, clips, spokenColor, captionStyle, path, x, fitShort, window.width, window.height]);
  const searching = useSearch().name === 'searching';
  const writing = useWriting().name === 'writing' || searching;
  /** Követéshez a mostani részletet és a listán lévőket kell átnézni. */
  const unseen = follow ? toSearch(toSegments(removeRanges(clips, outside([{ from, to }, ...shorts], total))), faces) : [];
  const [guides, setGuides] = useState(false);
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
  useEffect(() => layer.current?.set({ titles: onScreen, inserts, sources, logo: logo && { ...logo.range, logo }, bar: bar && { ...bar, from, to } }, shape.ratio), [onScreen, inserts, sources, logo, shape.ratio, bar, from, to]);
  useEffect(() => layer.current?.draw(now, playing), [now, playing]);
  const zooming = zoom.on && countJumps(segments) > 0;
  const estimate = ((bitrate + 192_000) * length) / 8;
  const problem = length < 1 ? 'A vége az eleje után legyen, legalább 1 másodperccel.'
    : format === 'shorts' && length > LONGEST_SHORT + 0.5 ? 'Egy Shorts legfeljebb 3 perc lehet. Válassz rövidebb részt.' : null;
  const extras = [picture && 'képjavítás', enhance && 'hangjavítás', zooming && 'vágások elrejtése'].filter(Boolean);

  /** A részletben szóló zenék; egyik sem félbevágva indul, hanem az elejéről. */
  const tune = (a: number, b: number) => {
    const songs = sliceSongs(music?.songs ?? [], a, b);
    return music && songs.length > 0 ? { ...music, songs } : null;
  };
  /** Egy részlet mentése. Minden, ami a teljes videó idejében van, a részlet elejéhez igazodik. */
  const request = (range: { from: number; to: number; x: number }, suffix = ''): ExportRequest => {
    const chosen = removeRanges(clips, [{ from: 0, to: range.from }, { from: range.to, to: total }]);
    const pieces = toSegments(chosen);
    const main = sources.get(mainSourceId(chosen))!;
    const fit = fitShort && cropWindow(main.width, main.height, shape.ratio).width < 1;
    const output = shortSize(main, shape.ratio);
    const files = [...new Set(chosen.map((c) => sources.get(c.sourceId)!))];
    const rate = bitrateFor(output.width, output.height, Math.max(...files.map((s) => s.frameRate)), files);
    return {
      segments: pieces, sources, enhance, music: tune(range.from, range.to), picture: picture && canPicture, smart: false,
      estimate: ((rate + 192_000) * (range.to - range.from)) / 8,
      fileName: `${main.name}-${shape.suffix}${suffix}.mp4`,
      titles: sliceTitles(titlesFor(range.x), range.from, range.to),
      inserts: sliceRange(inserts, range.from, range.to),
      covers: sliceRange(covers, range.from, range.to).map((c) => ({ ...c, path: shiftPath(c.path, range.from) })),
      sounds: sliceRange(sounds, range.from, range.to),
      logo: logo && { ...logo, range: { from: logo.range.from - range.from, to: logo.range.to - range.from } },
      zoom: zoom.on && countJumps(pieces) > 0 ? zoom : null, look, grades,
      focuses: sliceRange(focuses, range.from, range.to), blurEdges: false, bar,
      precise: { ...output, bitrate: rate, crop: { x: range.x, ratio: shape.ratio, ...(fit && { fit }), ...(path.length > 0 && { path: shiftPath(path, range.from) }) } },
    };
  };

  return (
    <>
      <MiniPlayer ref={player} clips={clips} sources={sources} time={now} onTime={setNow} onPlaying={setPlaying} covers={covers} onPoint={window.width < 1 && !fitShort ? tap : undefined}>
        <span className="crop" style={{ width: `${window.width * 100}%`, height: `${window.height * 100}%`, left: `${position * (1 - window.width) * 100}%`, top: `${(1 - window.height) * 50}%` }}>{fitShort && window.width < 1 && <FitPreview time={now} view={clipNow?.view} />}<canvas ref={overlay} />{guides && format === 'shorts' && <span className="safe" aria-hidden="true"><i>Ide ne tegyél fontosat</i></span>}</span>
      </MiniPlayer>
      <fieldset className="sizes">
        <legend>Formátum</legend>
        {FORMATS.map(({ id, name, about }) => <button type="button" key={id} aria-pressed={id === format} title={about} onClick={() => onFormat(id)}>{name}</button>)}
      </fieldset>
      <p className="note">{shape.about}.</p>
      {format === 'shorts' && (
        <label className="check">
          <input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} />
          <span><strong>Mutasd, mit takarhat el a YouTube</strong><span>{guides ? 'A szaggatott kereten belül a gombok és a leírás sem takar. Csak segítség, a kész videóba nem kerül bele.' : 'A gombok és a leírás a kép jobb szélén és alján jelennek meg.'}</span></span>
        </label>
      )}
      {window.width < 1 && (
        <>
          <fieldset className="sizes">
            <legend>Keret</legend>
            {([['still', 'Egy helyben'], ['face', 'Követi az arcot'], ['path', 'Pontokon át'], ['fit', 'Teljes kép']] as const).map(([id, label]) => (
              <button type="button" key={id} aria-pressed={mode === id} onClick={() => mode !== id && setMode(id)}>{label}</button>
            ))}
          </fieldset>
          {mode === 'fit' ? <p className="note">Az egész kép látszik, fölötte és alatta elmosva ismétlődik.</p> : mode === 'face' ? (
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
              {mode === 'path' && (
                <>
                  <p className="note">Tekerj oda, ahol máshol vagy a képen, és koppints magadra. Eddig {framePath.length} pont, köztük magától mozog.</p>
                  <FollowBar state={following} ready={near !== undefined && near.y !== 0.5 && typeof VideoDecoder !== 'undefined'} onStart={track} />
                </>
              )}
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
            spokenColor={spokenColor} onSpokenColor={onSpokenColor} captionStyle={captionStyle} onCaptionStyle={onCaptionStyle}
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
