import { useEffect, useMemo, useState } from 'react';
import { checkFast, type FastCheck } from '../export/check';
import { formatBytes, resolutionLabel } from '../model/format';
import { LIMITS, fitInto } from '../model/limit';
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
function sizeOptions(source: { width: number; height: number }) {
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
  clips, sources, time, zoom, onZoom, music, titles, inserts, covers, logo, sounds, look, grades, focuses, size: frame, reframed, blurEdges, bar, audible, canVideo, canSound, canEncode, canPicture, wanted, onWanted, enhance, picture, onPicture, error, start,
}: SaveProps & SaveSettings) {
  const [fast, setFast] = useState<FastCheck | null>(null);
  const [choice, setChoice] = useState<'fast' | 'precise' | 'sound' | null>(null);
  /** Legfeljebb ekkora lehet a fájl, MB-ban; null, ha mindegy. */
  const [limit, setLimit] = useState<number | null>(null);
  const [custom, setCustom] = useState('');
  const [sizeIndex, setSizeIndex] = useState(0);

  const segments = useMemo(() => toSegments(clips), [clips]);
  const used = useMemo(() => [...new Set(clips.map((c) => c.sourceId))].map((id) => sources.get(id)!), [clips, sources]);
  const main = sources.get(mainSourceId(segments))!;
  const sizes = useMemo(() => sizeOptions(frame), [frame]);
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
  const redraw = picture || zooming || framed || look !== null || Object.keys(grades).length > 0 || logo !== null || focuses.length > 0 || reframed || bar !== null;
  const fastOk = !redraw && fast?.ok === true && ((fast.audio !== 'encode' && !music && sounds.length === 0 && !inserts.some(({ insert }) => insert.sound)) || canSound);
  // Ha a gyors mentés majdnem pontos, az a jobb választás: nem romlik a minőség, és nem kell várni.
  // Hosszú vagy 4K anyagnál nagyobb eltérést is megér, mert ott az újrakódolás akár órákig tarthat.
  const heavy = Math.max(...used.map((s) => s.width * s.height)) * duration > 1920 * 1080 * 300;
  const tolerance = canEncode ? (heavy ? 2 : 0.5) : Infinity;
  const canListen = canSound && (audible || music !== null || sounds.length > 0 || inserts.some(({ insert }) => insert.sound));
  const mode = choice === 'sound' && canListen ? 'sound' : redraw ? 'precise' : (choice === 'sound' ? null : choice) ?? (fastOk && fast.drift <= tolerance ? 'fast' : 'precise');

  const frameRate = Math.max(...used.map((s) => s.frameRate));
  const megabytes = mode === 'precise' ? limit : null;
  const fit = megabytes ? fitInto(megabytes, duration, frame, frameRate, bitrateFor(even(frame.width), even(frame.height), frameRate, used), canListen) : null;
  const size = fit ?? sizes[sizeIndex];
  const bitrate = fit?.bitrate ?? bitrateFor(size.width, size.height, frameRate, used);
  const estimate = mode === 'sound' ? (192_000 * duration) / 8 : mode === 'fast'
    ? segments.reduce((sum, s) => {
      const source = sources.get(s.sourceId)!;
      return sum + (source.file.size * clipLength(s)) / source.duration;
    }, 0)
    : ((bitrate + (fit?.audio ?? 192_000)) * duration) / 8;

  const save = () => start({
    segments, sources, estimate, enhance, picture, music, titles, inserts, covers, logo, sounds,
    fileName: mode === 'sound' ? `${main.name}-hang.m4a` : `${main.name}-vagott.mp4`,
    zoom: zooming ? zoom : null, look, grades, focuses, blurEdges, bar,
    precise: mode === 'precise' ? { width: size.width, height: size.height, bitrate, ...(fit && { audioBitrate: fit.audio }) } : null,
    ...(mode === 'sound' && { soundOnly: true }), ...(megabytes && { limit: megabytes * 1e6 }),
    smart: mode === 'fast' && fast?.ok === true && fast.smart,
  });

  return (
    <>
      <div role="radiogroup" aria-label="Mentés módja" className="options">
        <label className={`option${mode === 'fast' ? ' on' : ''}${fast && !fastOk ? ' off' : ''}`}>
          <input type="radio" name="mode" checked={mode === 'fast'} disabled={!fastOk} onChange={() => setChoice('fast')} />
          <span>
            <strong>Gyors</strong>
            <span>{redraw ? `Most nem választható: ${logo ? 'a logóhoz' : zooming ? 'a vágások elrejtéséhez' : picture ? 'a képjavításhoz' : look ? 'a színstílushoz' : Object.keys(grades).length ? 'az összeszínezéshez' : focuses.length ? 'a ráközelítéshez' : bar ? 'a haladásjelzőhöz' : reframed ? 'a kép új alakjához' : 'a kép igazításához'} minden képkockát újra kell kódolni.` : fastText(fast, fastOk, enhance !== null || music !== null || sounds.length > 0)}</span>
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
        {canListen && (
          <label className={`option${mode === 'sound' ? ' on' : ''}`}>
            <input type="radio" name="mode" checked={mode === 'sound'} onChange={() => setChoice('sound')} />
            <span>
              <strong>Csak a hang</strong>
              <span>A kész videó hangja egy M4A fájlban, például podcasthoz.</span>
            </span>
          </label>
        )}
      </div>
      {mode === 'precise' && (
        <fieldset className="sizes">
          <legend>Mekkora lehet a fájl?</legend>
          {[null, ...LIMITS].map((mb) => <button type="button" key={mb} aria-pressed={limit === mb && !custom} onClick={() => { setLimit(mb); setCustom(''); }}>{mb ? `${mb} MB` : 'Mindegy'}</button>)}
          <input type="number" inputMode="numeric" min={1} max={100_000} value={custom} placeholder="Más" aria-label="Legfeljebb ennyi MB" aria-pressed={!!custom}
            onChange={(e) => { setCustom(e.target.value); setLimit(Number(e.target.value) >= 1 ? Number(e.target.value) : null); }} />
        </fieldset>
      )}
      {fit && <p className={fit.poor ? 'error' : 'note'} role="status">{fit.poor ? `Ekkora helyre csak ${resolutionLabel(fit.width, fit.height)} felbontású, gyenge minőségű videó fér. Rövidítsd meg, vagy engedj nagyobb fájlt.` : `Ehhez ${resolutionLabel(fit.width, fit.height)} lesz a felbontás.`}</p>}
      {mode === 'precise' && !fit && sizes.length > 1 && (
        <fieldset className="sizes">
          <legend>Felbontás</legend>
          {sizes.map((s, i) => (
            <button type="button" key={s.label} aria-pressed={i === sizeIndex} onClick={() => setSizeIndex(i)}>{s.label}</button>
          ))}
        </fieldset>
      )}
      {mode !== 'sound' && canPicture && canEncode && (
        <PictureOptions segments={segments} sources={sources} time={time} checked={picture} onChange={onPicture} />
      )}
      {mode !== 'sound' && canPicture && canEncode && jumps > 0 && (
        <ZoomOptions segments={segments} sources={sources} jumps={jumps} value={zoom} onChange={onZoom} />
      )}
      {audible && canSound && (
        <SoundOptions segments={segments} sources={sources} time={time} value={wanted} onChange={onWanted} />
      )}
      <div className="sheet-foot">
        {error && <p className="error" role="alert">{error}</p>}
        <p className="note">Várható méret: kb. {formatBytes(estimate)}. Hagyd nyitva az oldalt, amíg elkészül.</p>
        <button type="button" className="btn primary big" disabled={!fast || (mode === 'sound' ? false : mode === 'fast' ? !fastOk : !canEncode)} onClick={save}>
          {mode === 'sound' ? 'Hangfájl elkészítése' : 'Videó elkészítése'}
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
