import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { paintedVideo } from '../export/still';
import { drawMap, routePainter, type Route } from '../map/draw';
import { findPlaces, frameFor, fromPixel, loadAtlas, type Atlas, type Place, type Stop } from '../map/geo';
import { formatTime } from '../model/format';
import { TITLE_COLORS } from '../model/titles';
import type { Source } from '../model/types';
import { loadTitleFonts } from '../picture/titles';
import { Icon } from './icons';
import { Trouble } from './Trouble';

interface Props {
  value: Route | null;
  size: { width: number; height: number };
  /** Hol kerül a videóba. */
  at: number;
  onSave: (media: Source, route: Route) => void;
  onRemove: () => void;
  onClose: () => void;
}

/** Egy sor: amit beírtak, és ha már megvan, a helye. */
interface Row {
  key: number;
  text: string;
  place: Stop | null;
}

const MOST = 6;
const VEHICLES: [Route['vehicle'], string][] = [['dot', 'Pont'], ['plane', 'Repülő'], ['car', 'Autó']];
const LENGTHS = [4, 6, 10];
const COLORS = TITLE_COLORS.filter(([hex]) => hex !== '#ffffff');
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Térkép, amin egy vonal végigfut a megállók között. A hangod közben megy tovább. */
export function MapDialog({ value, size, at, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const keys = useRef(0);
  const row = (place: Stop | null): Row => ({ key: keys.current++, text: place?.name ?? '', place });
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [rows, setRows] = useState<Row[]>(() => (value?.stops ?? [null, null]).map(row));
  /** Ehhez a sorhoz szól a térképre koppintás. */
  const [active, setActive] = useState(0);
  const [look, setLook] = useState<Omit<Route, 'stops'>>(value ?? { vehicle: 'dot', curved: true, theme: 'light', color: '#ff5a36', length: 6 });
  const [error, setError] = useState<string | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const work = useRef<AbortController | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    Promise.all([loadAtlas(), loadTitleFonts([{ style: 'big', text: 'Aá', sub: 'Aá', color: '' }])]).then(([found]) => setAtlas(found), (problem) => setError((problem as Error).message));
    return () => work.current?.abort();
  }, []);

  const stops = useMemo(() => rows.flatMap(({ place, text }) => (place ? [{ ...place, name: text.trim() || place.name }] : [])), [rows]);
  const route: Route = { ...look, stops };
  const [width, height] = [960, even((960 * size.height) / size.width)];
  const frame = useMemo(() => frameFor(stops, width, height), [stops, height]);
  useEffect(() => {
    if (!atlas) return;
    const base = new OffscreenCanvas(width, height);
    drawMap(base.getContext('2d', { alpha: false })!, atlas, frame, route);
    const paint = stops.length ? routePainter(route, frame) : null;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startedAt = performance.now();
    let raf = 0;
    const draw = () => {
      const context = canvas.current?.getContext('2d');
      if (!context) return;
      context.drawImage(base, 0, 0);
      paint?.(context, calm ? look.length : Math.min(look.length, ((performance.now() - startedAt) / 1000) % (look.length + 0.8)));
      if (!calm && stops.length > 1) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [atlas, frame, look, stops]);

  const change = (i: number, next: Partial<Row>) => setRows((old) => old.map((r, k) => (k === i ? { ...r, ...next } : r)));
  const choose = (i: number, { name, lat, lon }: Place) => {
    change(i, { text: name, place: { name, lat, lon } });
    setActive(Math.min(rows.length - 1, i + 1));
  };
  const tap = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const spot = fromPixel(frame, ((event.clientX - box.left) / box.width) * width, ((event.clientY - box.top) / box.height) * height);
    change(active, { place: { name: rows[active].text.trim(), ...spot } });
  };

  const make = async () => {
    const abort = new AbortController();
    work.current = abort;
    setError(null);
    setRatio(0);
    try {
      const [w, h] = [even(size.width), even(size.height)];
      const final = frameFor(stops, w, h);
      const base = new OffscreenCanvas(w, h);
      drawMap(base.getContext('2d', { alpha: false })!, atlas!, final, route);
      const paper = new OffscreenCanvas(w, h);
      const context = paper.getContext('2d', { alpha: false })!;
      const paint = routePainter(route, final);
      const media = await paintedVideo(paper, {
        name: stops.map((s) => s.name).join(' – '), width: w, height: h, frames: Math.round(look.length * 30), signal: abort.signal, onProgress: setRatio,
        paint: (time) => {
          context.drawImage(base, 0, 0);
          paint(context, time);
        },
      });
      onSave(media, route);
      dialog.current?.close();
    } catch (problem) {
      if (abort.signal.aborted) return;
      setError((problem as Error).message);
      setRatio(null);
    }
  };
  const unnamed = rows.some(({ place, text }) => place && !text.trim());
  const unknown = rows.some(({ place, text }) => !place && text.trim());

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="map-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="map-title">Útvonal térképen</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} aria-label="Térkép; koppintással is megadhatsz helyet" onPointerDown={tap} style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(32 * width) / height}dvh)` }} />
      {!atlas && !error && <p className="note" role="status">Betöltöm a térképet…</p>}
      <ol className="stops">
        {rows.map((r, i) => (
          <StopRow key={r.key} row={r} label={i === 0 ? 'Honnan' : i === rows.length - 1 ? 'Hová' : 'Megálló'} places={atlas?.places ?? []} active={active === i} onFocus={() => setActive(i)}
            onText={(text) => change(i, { text, place: r.place && !findPlaces(atlas?.places ?? [], text, 1).length ? r.place : null })} onChoose={(place) => choose(i, place)}
            onRemove={rows.length > 2 ? () => setRows(rows.filter((_, k) => k !== i)) : undefined} />
        ))}
      </ol>
      <p className="note">{unknown ? 'Válassz a listából. Ha nincs benne, írd be a nevét, és koppints a helyére a térképen.' : 'A vonal a két pontot köti össze, nem az utakat követi.'}</p>
      {rows.length < MOST && <button type="button" className="choice" onClick={() => { setRows([...rows.slice(0, -1), row(null), rows[rows.length - 1]]); setActive(rows.length - 1); }}><Icon name="plus" size={20} />Megálló útközben</button>}
      <fieldset className="sizes"><legend>Mi fusson végig</legend>{VEHICLES.map(([id, name]) => <button type="button" key={id} aria-pressed={look.vehicle === id} onClick={() => setLook({ ...look, vehicle: id })}>{name}</button>)}</fieldset>
      <fieldset className="sizes"><legend>Vonal</legend>{([[true, 'Ívelt'], [false, 'Egyenes']] as const).map(([on, name]) => <button type="button" key={name} aria-pressed={look.curved === on} onClick={() => setLook({ ...look, curved: on })}>{name}</button>)}</fieldset>
      <fieldset className="sizes"><legend>Térkép</legend>{([['light', 'Világos'], ['dark', 'Sötét']] as const).map(([id, name]) => <button type="button" key={id} aria-pressed={look.theme === id} onClick={() => setLook({ ...look, theme: id })}>{name}</button>)}</fieldset>
      <div className="title-row">
        <fieldset className="sizes"><legend>Meddig tart</legend>{LENGTHS.map((s) => <button type="button" key={s} aria-pressed={look.length === s} onClick={() => setLook({ ...look, length: s })}>{s} mp</button>)}</fieldset>
        <fieldset className="swatches"><legend>Szín</legend>{COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={look.color === hex} style={{ background: hex }} onClick={() => setLook({ ...look, color: hex })} />)}</fieldset>
      </div>
      {error && <Trouble text={error} />}
      {ratio !== null && <progress max={1} value={ratio} aria-label="Készül a térkép" />}
      <div className="title-actions">
        {value && <button type="button" className="btn big" disabled={ratio !== null} onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" disabled={!atlas || stops.length < 2 || stops.length < rows.length || unnamed || ratio !== null} onClick={make}><Icon name="check" />{ratio !== null ? `Készül: ${Math.floor(ratio * 100)}%` : value ? 'Kicserélem' : `Beteszem ide: ${formatTime(at)}`}</button>
      </div>
      <p className="note small">Térkép: Natural Earth. Települések: GeoNames, CC BY 4.0.</p>
    </dialog>
  );
}

interface StopRowProps {
  row: Row;
  label: string;
  places: readonly Place[];
  active: boolean;
  onFocus: () => void;
  onText: (text: string) => void;
  onChoose: (place: Place) => void;
  onRemove: (() => void) | undefined;
}

function StopRow({ row: { text, place }, label, places, active, onFocus, onText, onChoose, onRemove }: StopRowProps) {
  const id = useId();
  const found = useMemo(() => (active && !place ? findPlaces(places, text) : []), [active, place, places, text]);
  return (
    <li>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" value={text} maxLength={40} autoComplete="off" placeholder={label === 'Honnan' ? 'Budapest' : 'Bécs'} aria-expanded={found.length > 0} aria-controls={`${id}-lista`} onFocus={onFocus} onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); onChoose(found[0]); } }} />
      {place && <Icon name="check" size={20} />}
      {onRemove && <button type="button" className="icon-btn" aria-label={`${text || label} törlése`} onClick={onRemove}><Icon name="trash" size={20} /></button>}
      {found.length > 0 && (
        <ul id={`${id}-lista`} aria-label="Találatok">
          {found.map((p) => <li key={`${p.name}${p.lat}${p.lon}`}><button type="button" onClick={() => onChoose(p)}>{p.name}<span>{p.country}</span></button></li>)}
        </ul>
      )}
    </li>
  );
}
