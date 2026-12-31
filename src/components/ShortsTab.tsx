import { useState } from 'react';
import { formatBytes, formatTime } from '../model/format';
import { LONGEST_SHORT, cropAround, cropWindow, shortSize } from '../model/shorts';
import { mainSourceId, removeRanges, toSegments, totalDuration } from '../model/timeline';
import { sliceTitles } from '../model/titles';
import { countJumps } from '../model/zoom';
import { MiniPlayer } from './MiniPlayer';
import type { SaveProps, SaveSettings } from './SaveDialog';
import { bitrateFor } from './VideoTab';

export function ShortsTab({ clips, sources, time, zoom, music, titles, canEncode, canPicture, enhance, picture, error, start }: SaveProps & SaveSettings) {
  const total = totalDuration(clips);
  const [now, setNow] = useState(time);
  const [from, setFrom] = useState(() => Math.max(0, Math.min(time, total - 5)));
  const [to, setTo] = useState(() => Math.min(total, Math.max(0, Math.min(time, total - 5)) + 30));
  const [x, setX] = useState(zoom.on ? zoom.x : 0.5);

  const part = removeRanges(clips, [{ from: 0, to: from }, { from: to, to: total }]);
  const length = Math.max(0, to - from);
  const first = sources.get(mainSourceId(part.length ? part : clips))!;
  const window = cropWindow(first.width, first.height);
  const position = cropAround(x, window.width);
  const size = shortSize(first);
  const used = [...new Set(part.map((c) => sources.get(c.sourceId)!))];
  const bitrate = used.length ? bitrateFor(size.width, size.height, Math.max(...used.map((s) => s.frameRate)), used) : 0;
  const segments = toSegments(part);
  const shownTitles = sliceTitles(titles, from, to);
  const zooming = zoom.on && countJumps(segments) > 0;
  const estimate = ((bitrate + 192_000) * length) / 8;
  const problem = length < 1 ? 'A vége az eleje után legyen, legalább 1 másodperccel.'
    : length > LONGEST_SHORT + 0.5 ? 'Egy Shorts legfeljebb 3 perc lehet. Válassz rövidebb részt.' : null;
  const extras = [picture && 'képjavítás', enhance && 'hangjavítás', zooming && 'vágások elrejtése'].filter(Boolean);

  return (
    <>
      <MiniPlayer clips={clips} sources={sources} time={now} onTime={setNow} onPoint={window.width < 1 ? setX : undefined}>
        <span className="crop" style={{ width: `${window.width * 100}%`, height: `${window.height * 100}%`, left: `${position * (1 - window.width) * 100}%`, top: `${(1 - window.height) * 50}%` }} />
      </MiniPlayer>
      {window.width < 1 && (
        <label className="slide">
          <span>Keret helye</span>
          <input type="range" min={0} max={1} step={0.01} value={x} onChange={(e) => setX(Number(e.target.value))} />
        </label>
      )}
      <div className="range">
        <button type="button" className="choice" onClick={() => setFrom(now)}>Innen induljon</button>
        <strong>{formatTime(from)} – {formatTime(to)}<span>{length.toLocaleString('hu', { maximumFractionDigits: 1 })} mp</span></strong>
        <button type="button" className="choice" onClick={() => setTo(now)}>Eddig tartson</button>
      </div>
      <div className="sheet-foot">
        {(error || problem) && <p className="error" role="alert">{error ?? problem}</p>}
        {!canEncode && <p className="error">Ez a böngésző nem tudja a videót újrakódolni. Frissítsd, vagy próbáld Chrome-mal.</p>}
        <p className="note">
          Álló videó, {size.width}×{size.height}, kb. {formatBytes(estimate)}.
          {extras.length > 0 && ` A Videó fülön bekapcsolt ${extras.join(' és ')} itt is érvényes.`}
        </p>
        <button type="button" className="btn primary big" disabled={!canEncode || problem !== null || segments.length === 0}
          onClick={() => start({
            segments, sources, estimate, enhance, music, titles: shownTitles, picture: picture && canPicture, smart: false,
            fileName: `${first.name}-shorts.mp4`,
            zoom: zooming ? zoom : null,
            precise: { ...size, bitrate, crop: { x: position } },
          })}>
          Shorts elkészítése
        </button>
      </div>
    </>
  );
}
