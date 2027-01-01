import { useEffect, useMemo, useState } from 'react';
import { checkFast, type FastCheck } from '../export/check';
import { formatBytes, resolutionLabel } from '../model/format';
import { clipLength, mainSourceId, toSegments, totalDuration } from '../model/timeline';
import type { Source } from '../model/types';
import { isWhole } from '../model/view';
import { countJumps } from '../model/zoom';
import { PictureOptions } from './PictureOptions';
import type { SaveProps, SaveSettings } from './SaveDialog';
import { SoundOptions } from './SoundOptions';
import { ZoomOptions } from './ZoomOptions';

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

export function bitrateFor(width: number, height: number, frameRate: number, sources: Source[]) {
  const wanted = width * height * Math.min(frameRate, 60) ** 0.75 * 0.45;
  // Az eredetinél sokkal nagyobb adatsebességnek nincs értelme. A kétszerese azért kell,
  // mert a HEVC felvétel H.264-ben nagyjából ennyivel több adatból lesz ugyanolyan szép.
  const original = Math.max(...sources.map((s) => (s.file.size * 8) / s.duration));
  return Math.round(Math.min(Math.max(wanted, 1.5e6), Math.max(original * 2, 2e6)));
}

export function VideoTab({
  clips, sources, time, zoom, onZoom, music, titles, inserts, covers, logo, sounds, look, audible, canVideo, canSound, canEncode, canPicture, wanted, onWanted, enhance, picture, onPicture, error, start,
}: SaveProps & SaveSettings) {
  const [fast, setFast] = useState<FastCheck | null>(null);
  const [choice, setChoice] = useState<'fast' | 'precise' | null>(null);
  const [sizeIndex, setSizeIndex] = useState(0);

  const segments = useMemo(() => toSegments(clips), [clips]);
  const used = useMemo(() => [...new Set(clips.map((c) => c.sourceId))].map((id) => sources.get(id)!), [clips, sources]);
  const main = sources.get(mainSourceId(segments))!;
  const sizes = useMemo(() => sizeOptions(main), [main]);
  const duration = totalDuration(clips);

  useEffect(() => {
    let stale = false;
    setFast(null);
    checkFast(segments, sources, [...titles, ...inserts, ...covers]).then((result) => { if (!stale) setFast(result); });
    return () => { stale = true; };
  }, [segments, sources, titles, inserts, covers]);

  const jumps = countJumps(segments);
  const zooming = zoom.on && jumps > 0 && canPicture && canEncode;
  /** Ezekhez minden képkockát át kell rajzolni. */
  const framed = clips.some((c) => !isWhole(c.view));
  const redraw = picture || zooming || framed || look !== null || logo !== null;
  const fastOk = !redraw && fast?.ok === true && ((fast.audio !== 'encode' && !music && sounds.length === 0 && !inserts.some(({ insert }) => insert.sound)) || canSound);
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
      return sum + (source.file.size * clipLength(s)) / source.duration;
    }, 0)
    : ((bitrate + 192_000) * duration) / 8;

  const save = () => start({
    segments, sources, estimate, enhance, picture, music, titles, inserts, covers, logo, sounds,
    fileName: `${main.name}-vagott.mp4`,
    zoom: zooming ? zoom : null, look,
    precise: mode === 'precise' ? { ...size, bitrate } : null,
    smart: mode === 'fast' && fast?.ok === true && fast.smart,
  });

  return (
    <>
      <div role="radiogroup" aria-label="Mentés módja" className="options">
        <label className={`option${mode === 'fast' ? ' on' : ''}${fast && !fastOk ? ' off' : ''}`}>
          <input type="radio" name="mode" checked={mode === 'fast'} disabled={!fastOk} onChange={() => setChoice('fast')} />
          <span>
            <strong>Gyors</strong>
            <span>{redraw ? `Most nem választható: ${logo ? 'a logóhoz' : zooming ? 'a vágások elrejtéséhez' : picture ? 'a képjavításhoz' : look ? 'a színstílushoz' : 'a kép igazításához'} minden képkockát újra kell kódolni.` : fastText(fast, fastOk, enhance !== null || music !== null || sounds.length > 0)}</span>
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
        <PictureOptions segments={segments} sources={sources} time={time} checked={picture} onChange={onPicture} />
      )}
      {canPicture && canEncode && jumps > 0 && (
        <ZoomOptions segments={segments} sources={sources} jumps={jumps} value={zoom} onChange={onZoom} />
      )}
      {audible && canSound && (
        <SoundOptions segments={segments} sources={sources} time={time} value={wanted} onChange={onWanted} />
      )}
      <div className="sheet-foot">
        {error && <p className="error" role="alert">{error}</p>}
        <p className="note">Várható méret: kb. {formatBytes(estimate)}. Hagyd nyitva az oldalt, amíg elkészül.</p>
        <button type="button" className="btn primary big" disabled={!fast || (mode === 'fast' ? !fastOk : !canEncode)} onClick={save}>
          Videó elkészítése
        </button>
      </div>
    </>
  );
}

function fastText(fast: FastCheck | null, ok: boolean, enhanced: boolean) {
  if (!fast) return 'Ellenőrzöm a vágási pontokat…';
  if (!fast.ok) return `Most nem választható. ${fast.reason}`;
  if (!ok) return 'Most nem választható: a némításhoz a hangot újra kellene kódolni, és ezt ez a böngésző nem tudja.';
  const base = enhanced ? 'A kép az eredeti marad, csak a hang készül újra.' : 'Eredeti minőség és felbontás, gyorsan kész.';
  if (fast.drift < 0.05) return `${base} A vágások képkockára pontosak.`;
  return `${base} A vágások legfeljebb ${fast.drift.toLocaleString('hu', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} másodperccel csúszhatnak el.`;
}
