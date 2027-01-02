import { useEffect, useMemo, useState } from 'react';
import { checkFast, type FastCheck } from '../export/check';
import { resolutionLabel } from '../model/format';
import { fitInto } from '../model/limit';
import { clipLength, mainSourceId, toSegments, totalDuration } from '../model/timeline';
import type { Source } from '../model/types';
import { isWhole } from '../model/view';
import { countJumps } from '../model/zoom';
import type { SaveProps, SaveSettings } from './SaveDialog';
import type { ExportRequest } from './useExport';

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

/** Amit a Videó fülön a felhasználó választott; a csomag is ezt használja. */
export interface VideoChoice {
  mode: 'fast' | 'precise' | 'sound' | 'draft' | null;
  /** Legfeljebb ekkora lehet a fájl, MB-ban; null, ha mindegy. */
  limit: number | null;
  sizeIndex: number;
}
export const NO_CHOICE: VideoChoice = { mode: null, limit: null, sizeIndex: 0 };

/** A nézőpéldány kicsi, hogy üzenetben is elküldhető legyen: percenként kb. 7 MB. */
const DRAFT_BITRATE = 850_000;
const draftSize = ({ width, height }: { width: number; height: number }) => {
  const scale = Math.min(1, 480 / Math.min(width, height));
  return { width: even(width * scale), height: even(height * scale) };
};

/** Hogyan készül el a teljes videó: gyorsan vagy újrakódolva, mekkora lesz, és mit kell kérni hozzá. */
export function useVideoPlan({
  clips, sources, zoom, music, titles, subtitles, inserts, covers, logo, sounds, look, grades, focuses, size: frame, reframed, blurEdges, bar, wave, audible, canSound, canEncode, canPicture, enhance, picture,
}: SaveProps & SaveSettings, { mode: choice, limit, sizeIndex }: VideoChoice) {
  const texts = useMemo(() => [...titles, ...subtitles], [titles, subtitles]);
  const [fast, setFast] = useState<FastCheck | null>(null);

  const segments = useMemo(() => toSegments(clips), [clips]);
  const used = useMemo(() => [...new Set(clips.map((c) => c.sourceId))].map((id) => sources.get(id)!), [clips, sources]);
  const main = sources.get(mainSourceId(segments))!;
  const sizes = useMemo(() => sizeOptions(frame), [frame]);
  const duration = totalDuration(clips);

  useEffect(() => {
    let stale = false;
    setFast(null);
    checkFast(segments, sources, [...texts, ...inserts, ...covers]).then((result) => { if (!stale) setFast(result); });
    return () => { stale = true; };
  }, [segments, sources, texts, inserts, covers]);

  const jumps = countJumps(segments);
  const zooming = zoom.on && jumps > 0 && canPicture && canEncode;
  /** Ezekhez minden képkockát át kell rajzolni. */
  const framed = clips.some((c) => !isWhole(c.view));
  const redraw = picture || zooming || framed || look !== null || Object.keys(grades).length > 0 || logo !== null || focuses.length > 0 || reframed || bar !== null || wave !== null;
  const fastOk = !redraw && fast?.ok === true && ((fast.audio !== 'encode' && !music && sounds.length === 0 && !inserts.some(({ insert }) => insert.sound)) || canSound);
  // Ha a gyors mentés majdnem pontos, az a jobb választás: nem romlik a minőség, és nem kell várni.
  // Hosszú vagy 4K anyagnál nagyobb eltérést is megér, mert ott az újrakódolás akár órákig tarthat.
  const heavy = Math.max(...used.map((s) => s.width * s.height)) * duration > 1920 * 1080 * 300;
  const tolerance = canEncode ? (heavy ? 2 : 0.5) : Infinity;
  const canListen = canSound && (audible || music !== null || sounds.length > 0 || inserts.some(({ insert }) => insert.sound));
  const mode = choice === 'sound' && canListen ? 'sound' : choice === 'draft' && canEncode ? 'draft' : redraw ? 'precise' : (choice === 'sound' || choice === 'draft' ? null : choice) ?? (fastOk && fast.drift <= tolerance ? 'fast' : 'precise');

  const frameRate = Math.max(...used.map((s) => s.frameRate));
  const megabytes = mode === 'precise' ? limit : null;
  const fit = megabytes ? fitInto(megabytes, duration, frame, frameRate, bitrateFor(even(frame.width), even(frame.height), frameRate, used), canListen) : null;
  const size = fit ?? sizes[sizeIndex];
  const bitrate = fit?.bitrate ?? bitrateFor(size.width, size.height, frameRate, used);
  const draft = draftSize(frame);
  const estimate = mode === 'sound' ? (192_000 * duration) / 8 : mode === 'draft' ? ((DRAFT_BITRATE + 96_000) * duration) / 8 : mode === 'fast'
    ? segments.reduce((sum, s) => {
      const source = sources.get(s.sourceId)!;
      return sum + (source.file.size * clipLength(s)) / source.duration;
    }, 0)
    : ((bitrate + (fit?.audio ?? 192_000)) * duration) / 8;

  const request = (): ExportRequest => ({
    segments, sources, estimate, enhance, picture, music, titles: texts, inserts, covers, logo, sounds,
    fileName: mode === 'sound' ? `${main.name}-hang.m4a` : mode === 'draft' ? `${main.name}-nezopeldany.mp4` : `${main.name}-vagott.mp4`,
    zoom: zooming ? zoom : null, look, grades, focuses, blurEdges, bar, wave,
    ...(mode === 'draft' && { stamp: true }),
    precise: mode === 'draft' ? { ...draft, bitrate: DRAFT_BITRATE, audioBitrate: 96_000 } : mode === 'precise' ? { width: size.width, height: size.height, bitrate, ...(fit && { audioBitrate: fit.audio }) } : null,
    ...(mode === 'sound' && { soundOnly: true }), ...(megabytes && { limit: megabytes * 1e6 }),
    ...(mode === 'fast' && canEncode && { spare: { width: even(frame.width), height: even(frame.height), bitrate: bitrateFor(even(frame.width), even(frame.height), frameRate, used) } }),
    smart: mode === 'fast' && fast?.ok === true && fast.smart,
  });

  /** Amíg a gyors mentés vizsgálata tart, egyik mód sincs kijelölve: különben a kijelölés magától átugrana, és a koppintás sem számítana választásnak. */
  const settled = choice !== null || redraw || fast !== null;
  return { segments, fast, fastOk, mode, settled, redraw, zooming, jumps, sizes, fit, estimate, canListen, request, blocked: !fast || (mode === 'sound' ? false : mode === 'fast' ? !fastOk : !canEncode) };
}
