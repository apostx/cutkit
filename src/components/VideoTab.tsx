import { useState } from 'react';
import type { FastCheck } from '../export/check';
import { formatBytes, resolutionLabel } from '../model/format';
import { LIMITS } from '../model/limit';
import { PictureOptions } from './PictureOptions';
import type { SaveProps, SaveSettings } from './SaveDialog';
import { SoundOptions } from './SoundOptions';
import { ZoomOptions } from './ZoomOptions';
import { useVideoPlan, type VideoChoice } from './videoPlan';
import { Trouble } from './Trouble';

export function VideoTab({ choice, onChoice, ...props }: SaveProps & SaveSettings & { choice: VideoChoice; onChoice: (choice: VideoChoice) => void }) {
  const { sources, time, zoom, onZoom, music, sounds, logo, look, grades, focuses, reframed, bar, audible, canVideo, canSound, canEncode, canPicture, wanted, onWanted, enhance, picture, onPicture, error, start } = props;
  const { segments, fast, fastOk, mode: planned, settled, redraw, zooming, jumps, sizes, fit, estimate, canListen, request, blocked } = useVideoPlan(props, choice);
  const mode = settled ? planned : null;
  const { limit, sizeIndex } = choice;
  const [custom, setCustom] = useState(() => (limit !== null && !(LIMITS as readonly number[]).includes(limit) ? String(limit) : ''));
  const setChoice = (mode: VideoChoice['mode']) => onChoice({ ...choice, mode });
  const setLimit = (next: number | null) => onChoice({ ...choice, limit: next });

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
        {canEncode && (
          <label className={`option${mode === 'draft' ? ' on' : ''}`}>
            <input type="radio" name="mode" checked={mode === 'draft'} onChange={() => setChoice('draft')} />
            <span>
              <strong>Nézőpéldány</strong>
              <span>Kis méretű videó, az idővel a képen. Küldd el valakinek, és amit az időkkel visszaír, azt a Több eszköz, Vélemények behozása jegyzetekké alakítja.</span>
            </span>
          </label>
        )}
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
      {props.clips.some((c) => sources.get(c.sourceId)?.hdr) && mode !== 'sound' && (
        <p className="note">{mode === 'fast' ? 'HDR-felvétel: gyors mentéssel HDR marad, a YouTube is így mutatja.' : 'HDR-felvétel: így hagyományos színű videó lesz belőle, kicsit más fényekkel, mint a lejátszóban. Gyors mentéssel maradna HDR.'}</p>
      )}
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
            <button type="button" key={s.label} aria-pressed={i === sizeIndex} onClick={() => onChoice({ ...choice, sizeIndex: i })}>{s.label}</button>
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
        {error && <Trouble text={error} />}
        <p className="note">Várható méret: kb. {formatBytes(estimate)}. Hagyd nyitva az oldalt, amíg elkészül.</p>
        <button type="button" className="btn primary big" disabled={blocked} onClick={() => start(request())}>
          {mode === 'sound' ? 'Hangfájl elkészítése' : mode === 'draft' ? 'Nézőpéldány elkészítése' : 'Videó elkészítése'}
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
