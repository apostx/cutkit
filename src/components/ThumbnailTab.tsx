import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { MOST_TEXTS, MOST_THUMBS, PERSON, THUMB_COLORS, copyDesign, isPlain, newDesign, newText, type ThumbDesign, type ThumbPerson, type ThumbText } from '../model/thumbs';
import { anchor, locate, totalDuration } from '../model/timeline';
import { hasPerson } from '../picture/cutout';
import { composeThumbnail, maskOf, type TextBox } from '../picture/thumbnail';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';
import type { SaveProps } from './SaveDialog';
import { THUMB_NAMES as NAMES, thumbFiles, thumbFrame } from './thumbFiles';
import { Trouble } from './Trouble';
import { TryList } from './TryList';

const BACKS = [['#ffd23f', 'sárga'], ['#ff5a36', 'piros'], ['#2fc7a1', 'zöld'], ['#4aa8ff', 'kék'], ['#15212b', 'sötét']] as const;

interface Props extends SaveProps {
  canPicture: boolean;
  /** Az elkezdett tervek; üres, ha még nincs egy sem. */
  designs: ThumbDesign[];
  onDesigns: (designs: ThumbDesign[], merge?: string) => void;
  onReady: (...files: File[]) => void;
  /** A videó YouTube-címe. */
  headline: string;
  onHeadline: (text: string) => void;
}

export function ThumbnailTab({ clips, sources, time, covers, look, grades, size, blurEdges, canPicture, designs, onDesigns, onReady, headline, onHeadline }: Props) {
  const scene = { clips, sources, covers, look, grades, size, blurEdges };
  const player = useRef<MiniPlayerHandle>(null);
  const here = (t: number) => {
    const { index, sourceTime } = locate(clips, t)!;
    return { sourceId: clips[index].sourceId, time: Math.min(sourceTime, clips[index].out - 0.01) };
  };
  /** A terv képkockájának helye a mostani vágásban. */
  const placeOf = (design: ThumbDesign) => anchor(clips, design)?.at ?? 0;
  const [first] = useState(() => {
    const spot = here(time);
    return newDesign(spot.sourceId, spot.time);
  });
  const list = designs.length ? designs : [first];
  const [chosen, setChosen] = useState(list[0].id);
  const design = list.find((d) => d.id === chosen) ?? list[0];
  const [now, setNow] = useState(() => (designs.length ? placeOf(design) : time));
  const [playing, setPlaying] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Az ember keresése a képen, és ha nem talált senkit. */
  const [seeking, setSeeking] = useState(false);
  const [alone, setAlone] = useState(false);
  /** Melyik kockáról készült a látható terv; léptetéskor a videó látszik helyette. */
  const [shown, setShown] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const boxes = useRef<TextBox[]>([]);
  const cache = useRef(new Map<string, OffscreenCanvas>());

  const change = (next: Partial<ThumbDesign>, merge?: string) => onDesigns(list.map((d) => (d.id === design.id ? { ...d, ...next } : d)), merge && `belyegkep ${design.id} ${merge}`);
  const setPerson = (next: Partial<ThumbPerson>, merge?: string) => change({ person: { ...PERSON, ...design.person, ...next } }, merge);
  const setText = (id: string, next: Partial<ThumbText>, merge?: string) => change({ texts: design.texts.map((t) => (t.id === id ? { ...t, ...next } : t)) }, merge && `${id} ${merge}`);

  const frameOf = async (spot: Pick<ThumbDesign, 'sourceId' | 'time'>, at: number, width: number) => {
    const key = `${spot.sourceId}@${spot.time.toFixed(3)}@${at.toFixed(3)}`;
    const known = cache.current.get(key);
    if (known) return known;
    const done = await thumbFrame(scene, spot, at, width);
    cache.current.set(key, done);
    if (cache.current.size > 6) cache.current.delete(cache.current.keys().next().value!);
    return done;
  };

  const spot = useMemo(() => here(now), [clips, now]);
  /** A mostani terv azzal a kockával, ami épp látszik. */
  const current = useMemo(() => ({ ...design, ...spot }), [design, spot]);
  const key = JSON.stringify(current);
  const spotKey = JSON.stringify(spot);
  const plain = isPlain(current);
  useEffect(() => {
    if ((plain && !drawing) || playing) {
      setShown(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      const frame = await frameOf(current, now, 960);
      let result: Awaited<ReturnType<typeof composeThumbnail>>;
      try {
        if (current.person) setSeeking(true);
        result = await composeThumbnail(frame, current);
        if (!stale) setAlone(current.person ? !hasPerson(await maskOf(frame)) : false);
      } catch (problem) {
        if (!stale) setError((problem as Error).message);
        return;
      } finally {
        if (!stale) setSeeking(false);
      }
      const { picture, boxes: found } = result;
      if (stale || !canvas.current) return;
      boxes.current = found;
      Object.assign(canvas.current, { width: picture.width, height: picture.height });
      canvas.current.getContext('2d')!.drawImage(picture, 0, 0);
      setShown(spotKey);
    }, cache.current.size ? 16 : 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key, plain, drawing, playing]);

  /** Léptetéskor a terv képkockája is vele megy; az első, üres tervet nem mentjük el feleslegesen. */
  const settled = useRef(now);
  useEffect(() => {
    if (playing || Math.abs(settled.current - now) < 1e-3) return;
    const timer = setTimeout(() => {
      settled.current = now;
      if (designs.length) change(spot, 'kocka');
    }, 300);
    return () => clearTimeout(timer);
  }, [now, playing]);
  const choose = (next: ThumbDesign) => {
    setChosen(next.id);
    settled.current = placeOf(next);
    player.current?.seek(settled.current);
  };

  const point = (e: PointerEvent | globalThis.PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  };
  const grab = (e: PointerEvent<HTMLCanvasElement>) => {
    const el = e.currentTarget;
    const from = point(e);
    const text = [...boxes.current].reverse().find((b) => from.x * el.width > b.left - 10 && from.x * el.width < b.left + b.width + 10 && from.y * el.height > b.top - 10 && from.y * el.height < b.top + b.height + 10);
    const moved = text && design.texts.find((t) => t.id === text.id);
    if (!drawing && !moved) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const keep = (v: number) => Math.min(1, Math.max(0, v));
    const stroke = `${e.timeStamp}`;
    const go = (event: globalThis.PointerEvent) => {
      const to = point(event);
      if (drawing) change({ sign: { shape: 'arrow', color: '#ff5a36', ...design.sign, x1: keep(from.x), y1: keep(from.y), x2: keep(to.x), y2: keep(to.y) } }, stroke);
      else setText(moved!.id, { x: keep(moved!.x + ((to.x - from.x) * el.width) / Math.max(1, text!.free.x)), y: keep(moved!.y + ((to.y - from.y) * el.height) / Math.max(1, text!.free.y)) }, stroke);
    };
    const end = () => {
      el.removeEventListener('pointermove', go);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      setDrawing(false);
    };
    el.addEventListener('pointermove', go);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };

  const save = async (chosenOnes: ThumbDesign[]) => {
    setBusy(true);
    setError(null);
    try {
      const files = await thumbFiles(scene, chosenOnes.map((d) => ({ design: d, at: d.id === design.id ? now : placeOf(d), name: chosenOnes.length > 1 ? `-${NAMES[list.findIndex((x) => x.id === d.id)]}` : '' })));
      onReady(...files);
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };
  const all = list.map((d) => (d.id === design.id ? current : d));

  return (
    <>
      <MiniPlayer ref={player} clips={clips} sources={sources} time={now} covers={covers} onTime={setNow} onPlaying={setPlaying}>
        <canvas ref={canvas} className={`cover${drawing ? ' drawing' : ''}`} aria-label="Bélyegkép" onPointerDown={grab} style={{ visibility: shown === spotKey ? 'visible' : 'hidden' }} />
      </MiniPlayer>
      {drawing && <p role="status">Húzd végig a képen: ahonnan indítod, onnan mutat oda, ahol elengeded.</p>}
      {design.texts.map((t, i) => (
        <div key={t.id} className="thumb-text">
          <label className="field">
            <span>{i === 0 ? 'Felirat' : `${i + 1}. felirat`}</span>
            <input type="text" value={t.text} maxLength={60} placeholder="Nem kötelező, pár szó" onChange={(e) => setText(t.id, { text: e.target.value }, 'szoveg')} />
          </label>
          {(t.text.trim() || i > 0) && (
            <div className="thumb-tools">
              <span className="sizes">
                {([['big', 'Nagy'], ['small', 'Kicsi']] as const).map(([size, label]) => <button type="button" key={size} aria-pressed={t.size === size} onClick={() => setText(t.id, { size })}>{label}</button>)}
              </span>
              <span className="sizes">
                <button type="button" aria-pressed={t.y < 0.3} onClick={() => setText(t.id, { y: 0 })}>Fent</button>
                <button type="button" aria-pressed={t.y > 0.7} onClick={() => setText(t.id, { y: 1 })}>Lent</button>
              </span>
              <span className="swatches">
                {THUMB_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={`${i + 1}. felirat színe: ${name}`} aria-pressed={t.color === hex} style={{ background: hex }} onClick={() => setText(t.id, { color: hex })} />)}
              </span>
              {i > 0 && <button type="button" className="icon-btn" aria-label={`${i + 1}. felirat törlése`} onClick={() => change({ texts: design.texts.filter((x) => x.id !== t.id) })}><Icon name="trash" size={20} /></button>}
            </div>
          )}
        </div>
      ))}
      {design.texts.some((t) => t.text.trim()) && <p className="note">A feliratot a képen húzással is máshová teheted.</p>}
      <div className="title-actions stack">
        {design.texts.length < MOST_TEXTS && <button type="button" className="choice" onClick={() => change({ texts: [...design.texts, newText(design.texts)] })}><Icon name="plus" size={18} />Még egy felirat</button>}
        {design.sign
          ? <button type="button" className="choice" onClick={() => change({ sign: null })}><Icon name="trash" size={18} />Nyíl törlése</button>
          : <button type="button" className="choice" aria-pressed={drawing} onClick={() => setDrawing(!drawing)}><Icon name="arrow" size={18} />Nyíl rajzolása</button>}
      </div>
      {canPicture && (
        <label className="check">
          <input type="checkbox" checked={design.vivid} onChange={(e) => change({ vivid: e.target.checked })} />
          <span><strong>Élénkebb kép</strong><span>Világosabb, kontrasztosabb, színesebb.</span></span>
        </label>
      )}
      {canPicture && typeof CompressionStream !== 'undefined' && (
        <label className="check">
          <input type="checkbox" checked={!!design.person} onChange={(e) => { setError(null); change({ person: e.target.checked ? PERSON : undefined }); }} />
          <span><strong>Kivágott alak</strong><span>Te elöl, mögötted más háttér. A gépeden fut; első alkalommal kb. 10 MB-ot letölt.</span></span>
        </label>
      )}
      {design.person && (
        <>
          {seeking ? <p className="note" role="status">Megkeresem az embert a képen…</p> : alone && <p className="error" role="alert">Ezen a képkockán nem találok embert. Tekerj olyan pillanatra, ahol jól látszol.</p>}
          <fieldset className="sizes">
            <legend>Mi legyen mögötted</legend>
            <button type="button" aria-pressed={design.person.back === 'blur'} onClick={() => setPerson({ back: 'blur' })}>Elmosva</button>
            <button type="button" aria-pressed={design.person.back === 'dark'} onClick={() => setPerson({ back: 'dark' })}>Sötétítve</button>
            <button type="button" aria-pressed={design.person.back.startsWith('#')} onClick={() => setPerson({ back: BACKS[0][0] })}>Egy szín</button>
          </fieldset>
          {design.person.back.startsWith('#') && (
            <fieldset className="swatches">
              <legend>Háttér színe</legend>
              {BACKS.map(([hex, name]) => <button type="button" key={hex} aria-label={`Háttér: ${name}`} aria-pressed={design.person!.back === hex} style={{ background: hex }} onClick={() => setPerson({ back: hex })} />)}
            </fieldset>
          )}
          <fieldset className="swatches">
            <legend>Körvonal</legend>
            <button type="button" className="none" aria-label="Nincs körvonal" aria-pressed={design.person.outline === null} onClick={() => setPerson({ outline: null })}><Icon name="close" size={18} /></button>
            {THUMB_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={`Körvonal: ${name}`} aria-pressed={design.person!.outline === hex} style={{ background: hex }} onClick={() => setPerson({ outline: hex })} />)}
          </fieldset>
          <label className="slide">
            <span>Mekkora legyél</span>
            <input type="range" min={1} max={1.8} step={0.05} value={design.person.scale} aria-valuetext={`${Math.round(design.person.scale * 100)}%`} onChange={(e) => setPerson({ scale: Number(e.target.value) }, 'alak')} />
            <span className="mini-time">{Math.round(design.person.scale * 100)}%</span>
          </label>
        </>
      )}
      <section aria-labelledby="variants-title">
        <h3 id="variants-title">Változatok</h3>
        <p className="note">Nagyjából ekkorában látják majd a nézők. Ha ilyen kicsiben is érthető, akkor jó.</p>
        <div className="variants">
          {all.map((d, i) => (
            <span key={d.id}>
              <button type="button" aria-pressed={d.id === design.id} aria-label={`${NAMES[i]} változat`} onClick={() => choose(list[i])}><Variant design={d} frame={() => frameOf(d, d.id === design.id ? now : placeOf(d), 960)} /></button>
              {list.length > 1 && <button type="button" className="icon-btn" aria-label={`${NAMES[i]} változat törlése`} onClick={() => onDesigns(list.filter((x) => x.id !== d.id))}><Icon name="trash" size={18} /></button>}
            </span>
          ))}
          {list.length < MOST_THUMBS && (
            <button type="button" className="choice" onClick={() => {
              const next = copyDesign(current);
              onDesigns([...all, next]);
              setChosen(next.id);
            }}><Icon name="plus" size={18} />Új változat</button>
          )}
        </div>
      </section>
      <TryList design={current} frame={() => frameOf(current, now, 960)} headline={headline} onHeadline={onHeadline} length={totalDuration(clips)} />
      <div className="sheet-foot">
        {error && <Trouble text={error} />}
        <div className="title-actions stack">
          {list.length > 1 && <button type="button" className="btn big" disabled={busy} onClick={() => save(all)}>Mind a {list.length} változat</button>}
          <button type="button" className="btn primary big" disabled={busy} onClick={() => save([current])}>{busy ? 'Készül…' : 'Bélyegkép elkészítése'}</button>
        </div>
      </div>
    </>
  );
}

/** Egy terv kicsiben, valódi méretarányban. */
function Variant({ design, frame }: { design: ThumbDesign; frame: () => Promise<OffscreenCanvas> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(design);
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      const { picture } = await composeThumbnail(await frame(), design);
      const el = canvas.current;
      if (stale || !el) return;
      Object.assign(el, { width: 336, height: Math.round((336 * picture.height) / picture.width) });
      const context = el.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(picture, 0, 0, el.width, el.height);
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key]);
  return <canvas ref={canvas} className="clip-picture" width={16} height={9} />;
}
