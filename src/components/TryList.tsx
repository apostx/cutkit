import { useEffect, useRef } from 'react';
import { formatTime } from '../model/format';
import type { ThumbDesign } from '../model/thumbs';
import { composeThumbnail } from '../picture/thumbnail';

/** A YouTube ennyi betűt enged a címben, és a listákban nagyjából ennyi látszik belőle. */
export const LONGEST_TITLE = 100;
const SEEN_TITLE = 60;

interface Props {
  design: ThumbDesign;
  /** A terv alapját adó képkocka. */
  frame: () => Promise<OffscreenCanvas>;
  headline: string;
  onHeadline: (text: string) => void;
  /** A videó hossza: a jobb alsó sarokban mindig ott van. */
  length: number;
}

/** A bélyegkép a címmel együtt, ahogy egy videós oldal listájában állna: világos és sötét háttéren, nagyban és kicsiben. */
export function TryList({ design, frame, headline, onHeadline, length }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(design);
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      frame().then((base) => composeThumbnail(base, design)).then(({ picture }) => {
        if (stale) return;
        box.current?.querySelectorAll('canvas').forEach((canvas) => {
          // Kicsinyíteni több lépésben kell, különben recés lenne, és a próba hamisat mutatna.
          let from: OffscreenCanvas = picture;
          const wanted = canvas.clientWidth * Math.min(2, devicePixelRatio || 1);
          while (from.width / 2 > wanted) {
            const half = new OffscreenCanvas(Math.round(from.width / 2), Math.round(from.height / 2));
            half.getContext('2d')!.drawImage(from, 0, 0, half.width, half.height);
            from = half;
          }
          Object.assign(canvas, { width: from.width, height: from.height });
          canvas.getContext('2d')!.drawImage(from, 0, 0);
        });
      }, () => {});
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key]);
  const title = headline.trim() || 'Ide kerül a videód címe';
  const picture = <span className="try-picture"><canvas width={16} height={9} /><b>{formatTime(length, false)}</b></span>;
  const words = <span className="try-words"><strong>{title}</strong><span>A csatornád · 1,2 E megtekintés · 2 napja</span></span>;

  return (
    <section aria-labelledby="try-title">
      <h3 id="try-title">Próba a listában</h3>
      <label className="field">
        <span>A videó címe</span>
        <input type="text" value={headline} maxLength={LONGEST_TITLE} placeholder="Például: Így süss kenyeret otthon" onChange={(e) => onHeadline(e.target.value)} />
      </label>
      <p className="note">{headline.trim().length > SEEN_TITLE ? `A cím ${headline.trim().length} betű. Sok helyen csak az első kb. ${SEEN_TITLE} látszik, ezért a lényeg legyen az elején.` : 'Nézd meg kicsiben és sötéten is. A jobb alsó sarokba mindig rákerül a videó hossza, oda ne tegyél fontosat.'}</p>
      <div ref={box} className="try" role="img" aria-label="A bélyegkép és a cím egy videólistában, világos és sötét háttéren">
        {(['light', 'dark'] as const).map((theme) => (
          <div key={theme} className="try-page" data-theme={theme}>
            <div className="try-card">{picture}<span className="try-row"><i />{words}</span></div>
            <div className="try-side">{picture}{words}</div>
            <div className="try-side"><span className="try-picture blank" /><span className="try-words"><u /><u /></span></div>
          </div>
        ))}
      </div>
    </section>
  );
}
