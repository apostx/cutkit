import { useState } from 'react';
import { isPhone } from '../device';
import { placeChapters, type Chapters } from '../model/chapters';
import { composeDescription } from '../model/description';
import { formatBytes, formatTime, resolutionLabel } from '../model/format';
import { cropWindow, FORMATS } from '../model/shorts';
import { srtFile } from '../model/srt';
import type { ThumbDesign } from '../model/thumbs';
import { anchor, mainSourceId } from '../model/timeline';
import { placeTitles, type Title } from '../model/titles';
import { savedStanding } from '../project/settings';
import type { SaveProps, SaveSettings } from './SaveDialog';
import { Icon } from './icons';
import { shortMaker, shortPath } from './shortMaker';
import { THUMB_NAMES, thumbFiles } from './thumbFiles';
import { useVideoPlan, type VideoChoice } from './videoPlan';
import { Trouble } from './Trouble';

interface Props extends SaveProps, SaveSettings {
  choice: VideoChoice;
  chapters: Chapters;
  about: string;
  thumbs: ThumbDesign[];
  /** A teljes videó felirata magyarul és más nyelveken. */
  scripts: { end: string; name: string; lines: Title[] }[];
}

/** Minden egy menetben, ami a YouTube-feltöltéshez kell. */
export function PackageTab({ choice, chapters, about, thumbs, scripts, ...props }: Props) {
  const { clips, sources, shorts, format, canEncode, error, start } = props;
  // A csomagba a kész videó kerül, akkor is, ha legutóbb nézőpéldányt készített.
  const plan = useVideoPlan(props, choice.mode === 'draft' ? { ...choice, mode: null } : choice);
  const first = sources.get(mainSourceId(clips))!;
  const { name } = first;
  const shape = FORMATS.find(({ id }) => id === format)!;
  const placed = thumbs.flatMap((design, i) => {
    const at = anchor(clips, design)?.at;
    return at === undefined ? [] : [{ design, at, name: thumbs.length > 1 ? `-${THUMB_NAMES[i]}` : '' }];
  });
  const written = scripts.filter(({ lines }) => lines.length > 0);
  const text = composeDescription(about, placeChapters(chapters, clips), savedStanding());
  const size = plan.fit ?? plan.sizes[choice.sizeIndex];

  const parts = [
    {
      id: 'video', name: plan.mode === 'sound' ? 'A videó hangja' : 'A teljes videó', ready: !plan.blocked,
      about: !plan.fast ? 'Ellenőrzöm a vágási pontokat…' : plan.blocked ? 'A Videó fülön látod, miért nem menthető most.'
        : `${plan.mode === 'sound' ? 'Csak a hang' : plan.mode === 'fast' ? 'Gyors mentés, eredeti minőségben' : `Újrakódolás, ${resolutionLabel(size.width, size.height)}`}, kb. ${formatBytes(plan.estimate)}. A Videó fülön állíthatod.`,
    },
    {
      id: 'shorts', name: shorts.length > 0 ? `${shorts.length} ${format === 'shorts' ? 'Shorts' : 'kivágott részlet'}` : 'Shorts', ready: shorts.length > 0 && canEncode,
      about: shorts.length > 0 ? shorts.map(({ from, to }) => `${formatTime(from, false)}–${formatTime(to, false)}`).join(', ') : 'A Shorts fülön vedd fel a listára a részleteket.',
    },
    {
      id: 'thumbs', name: placed.length > 1 ? `${placed.length} bélyegkép` : 'Bélyegkép', ready: placed.length > 0,
      about: placed.length > 0 ? 'A Bélyegkép fülön készült terv szerint.' : 'A Bélyegkép fülön írj rá feliratot, vagy tekerj a jó képkockához.',
    },
    {
      id: 'scripts', name: 'Feliratfájl', ready: written.length > 0,
      about: written.length > 0 ? `${written.map((s) => s.name).join(', ')}, a YouTube Studióhoz.` : 'A Több eszköz, Felirat alatt készíthetsz.',
    },
    {
      id: 'text', name: 'Leírás és fejezetek', ready: text !== '',
      about: text !== '' ? 'Szövegfájlban, onnan másolhatod be.' : 'A Leírás fülön írhatod meg.',
    },
  ] as const;
  type Part = (typeof parts)[number]['id'];
  const [skipped, setSkipped] = useState<readonly Part[]>([]);
  const wanted = (id: Part) => !skipped.includes(id) && parts.find((p) => p.id === id)!.ready;
  const count = parts.filter(({ id }) => wanted(id)).length;

  const make = () => {
    const path = shortPath(props, cropWindow(first.width, first.height, shape.ratio).width, first);
    const { request } = shortMaker(props, path);
    const scripts = async () => {
      const at = await (await import('../export/finalTimes')).finalTimes(clips, sources);
      return written.map(({ end, lines }) => srtFile(placeTitles(lines, clips).map((line) => ({ ...line, from: at(line.from), to: at(line.to) })), `${name}${end}`));
    };
    start([
      ...(wanted('video') ? [plan.request()] : []),
      ...(wanted('shorts') ? shorts.map((mark, i) => request(mark, `-${i + 1}`)) : []),
    ], async () => [
      ...(wanted('thumbs') ? await thumbFiles(props, placed) : []),
      ...(wanted('scripts') ? await scripts() : []),
      ...(wanted('text') ? [new File([text], `${name}-leiras.txt`, { type: 'text/plain' })] : []),
    ]);
  };

  return (
    <>
      <p className="note">Minden, ami a feltöltéshez kell, egy menetben{isPhone() ? '; a végén egyenként vagy együtt teheted el.' : ', egy mappába. Meglévő fájlt nem írok felül.'}</p>
      <div className="package">
        {parts.map(({ id, name: label, about: sub, ready }) => (
          <label key={id} className="check">
            <input type="checkbox" checked={wanted(id)} disabled={!ready} onChange={(e) => setSkipped(e.target.checked ? skipped.filter((s) => s !== id) : [...skipped, id])} />
            <span><strong>{label}</strong><span>{sub}</span></span>
          </label>
        ))}
      </div>
      <div className="sheet-foot">
        {error && <Trouble text={error} />}
        <button type="button" className="btn primary big" disabled={count === 0 || (!plan.fast && !skipped.includes('video'))} onClick={make}><Icon name="save" />Elkészítem mindet</button>
      </div>
    </>
  );
}
