import type { Ref } from 'react';
import { formatTime } from '../model/format';
import type { PlacedTitle } from '../model/titles';

interface Props {
  ref?: Ref<HTMLOListElement>;
  lines: readonly PlacedTitle[];
  time: number;
  onSeek: (time: number) => void;
  onText: (id: string, text: string) => void;
  /** Az eredeti szöveg egy lefordított sor alá. */
  original?: (line: PlacedTitle) => string;
}

/** A felirat sorai, helyben javíthatóan; a bizonytalanok megjelölve. */
export function CaptionLines({ ref, lines, time, onSeek, onText, original }: Props) {
  return (
    <ol className="caption-lines" ref={ref}>
      {lines.map((line) => {
        const { from, to, title } = line;
        return (
        <li key={title.id} className={`${title.unsure ? 'unsure' : ''}${time >= from && time < to ? ' now' : ''}`}>
          <button type="button" aria-label={`Ugrás ide: ${formatTime(from)}`} onClick={() => onSeek(from + 0.02)}>{formatTime(from)}</button>
          <input type="text" value={title.text} maxLength={120} aria-label={`Felirat ${formatTime(from)}${title.unsure ? ', ellenőrizd' : ''}`}
            onFocus={() => onSeek(from + 0.02)} onChange={(e) => onText(title.id, e.target.value)} />
          {original && <small lang="hu">{original(line)}</small>}
        </li>
        );
      })}
    </ol>
  );
}
