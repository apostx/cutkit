import { followFaces } from '../model/faces';
import { sliceRange } from '../model/inserts';
import { compilePath, shiftPath } from '../model/path';
import { FORMATS, cropAt, cropWindow, shortSize } from '../model/shorts';
import { sliceSongs } from '../model/songs';
import { mainSourceId, removeRanges, toSegments, totalDuration } from '../model/timeline';
import { cropSign, placeTitles, sliceTitles, type PlacedTitle } from '../model/titles';
import type { Source } from '../model/types';
import { countJumps } from '../model/zoom';
import type { SaveProps, SaveSettings } from './SaveDialog';
import type { ExportRequest } from './useExport';
import { bitrateFor } from './videoPlan';

type Path = ReturnType<typeof compilePath>;

/** A mozgó keret útja: az arcot követi, vagy a megadott pontokon megy át. */
export const shortPath = ({ follow, faces, framePath, clips }: Pick<SaveProps, 'follow' | 'faces' | 'framePath' | 'clips'>, width: number, first: Source): Path =>
  (follow ? followFaces(faces, clips, follow.picks, width, first.width / first.height) : compilePath(framePath, clips));

type Needed = Pick<SaveProps, 'clips' | 'sources' | 'zoom' | 'music' | 'titles' | 'inserts' | 'covers' | 'logo' | 'sounds' | 'focuses' | 'bar' | 'wave' | 'fitShort' | 'format' | 'captions' | 'look' | 'grades' | 'spokenColor' | 'captionStyle'>
  & Pick<SaveSettings, 'canPicture' | 'enhance' | 'picture'>;

/** Részletek kimentése a teljes videóból, más alakban. */
export function shortMaker({ clips, sources, zoom, music, titles, inserts, covers, logo, sounds, focuses, bar, wave, fitShort, format, captions, look, grades, spokenColor, captionStyle, canPicture, enhance, picture }: Needed, path: Path) {
  const total = totalDuration(clips);
  const shape = FORMATS.find(({ id }) => id === format)!;
  /** A címek és a felirat. A rajzolt jelek a jelenethez tartoznak, ezért a kivágással együtt kell őket áthelyezni. */
  const titlesFor = (fixedX: number, first: Source, window = cropWindow(first.width, first.height, shape.ratio)): PlacedTitle[] => [
    ...titles.flatMap((item) => {
      if (item.track) {
        // A követett pont is a kivágott képhez igazodik.
        const tall = shape.ratio / (first.width / first.height);
        const track = item.track.map(({ at, x, y }) => {
          if (fitShort && window.width < 1) return { at, x, y: 0.5 + (y - 0.5) * tall };
          const left = cropAt({ x: fixedX, ...(path.length > 0 && { path }) }, at, window.width) * (1 - window.width);
          return { at, x: (x - left) / window.width, y: (y - (1 - window.height) / 2) / window.height };
        });
        return [{ ...item, track }];
      }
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
      titles: sliceTitles(titlesFor(range.x, main), range.from, range.to),
      inserts: sliceRange(inserts, range.from, range.to),
      covers: sliceRange(covers, range.from, range.to).map((c) => ({ ...c, path: shiftPath(c.path, range.from) })),
      sounds: sliceRange(sounds, range.from, range.to),
      logo: logo && { ...logo, range: { from: logo.range.from - range.from, to: logo.range.to - range.from } },
      zoom: zoom.on && countJumps(pieces) > 0 ? zoom : null, look, grades,
      focuses: sliceRange(focuses, range.from, range.to), blurEdges: false, bar, wave,
      precise: { ...output, bitrate: rate, crop: { x: range.x, ratio: shape.ratio, ...(fit && { fit }), ...(path.length > 0 && { path: shiftPath(path, range.from) }) } },
    };
  };
  return { request, titlesFor };
}
