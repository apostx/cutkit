import { useEffect, useRef, useState } from 'react';
import { probe } from '../media/probe';
import { openMedia } from '../media/open';
import { formatTime } from '../model/format';
import type { Clip, Source } from '../model/types';
import { grabFrame } from '../picture/preview';
import { loadLibrary, loadStyle, removeLibraryItem, saveLibraryItem, saveStyle, type LibraryItem, type StyleItem } from '../project/store';
import { describeStyle } from '../project/style';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  /** A lejátszófejnél lévő darab: ez is beállítható intrónak vagy outrónak. */
  current: { clip: Clip; source: Source } | null;
  onPick: () => void;
  onMusic: () => void;
  onInsert: () => void;
  onCover: () => void;
  onDissolve: () => void;
  onLogo: () => void;
  onNarration: () => void;
  onEffect: () => void;
  onMic: () => void;
  onAdd: (item: LibraryItem) => Promise<void>;
  /** A mostani videó stílusa, mentéshez; és a mentett stílus alkalmazása erre a videóra. */
  makeStyle: (auto: boolean) => StyleItem;
  onStyle: (style: StyleItem) => Promise<void>;
  onClose: () => void;
}

const KINDS = [
  { kind: 'intro', name: 'Intró' },
  { kind: 'outro', name: 'Outró' },
] as const;

export function AddDialog({ clips, current, onPick, onMusic, onInsert, onCover, onDissolve, onLogo, onNarration, onEffect, onMic, onAdd, makeStyle, onStyle, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => dialog.current?.showModal(), []);
  const [style, setStyle] = useState<StyleItem | null>(null);
  const refresh = () => Promise.all([loadLibrary().then(setItems), loadStyle().then(setStyle)]);
  const mine = describeStyle(makeStyle(false));
  useEffect(() => {
    refresh().catch((problem) => {
      setItems([]);
      setError((problem as Error).message);
    });
  }, []);

  /** Művelet, aminek a hibája az ablakban jelenik meg. */
  const attempt = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError((problem as Error).message);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="add-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="add-title">Hozzáadás</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <button type="button" className="btn primary big" onClick={onPick}><Icon name="plus" />Videó az eszközről</button>
      <div className="add-more">
        <button type="button" className="choice" onClick={onInsert}><Icon name="insert" size={20} />Kép vagy videó a képre</button>
        <button type="button" className="choice" onClick={onMusic}><Icon name="music" size={20} />Háttérzene</button>
        <button type="button" className="choice" onClick={onCover}><Icon name="cover" size={20} />Kitakarás</button>
        <button type="button" className="choice" onClick={onNarration}><Icon name="mic" size={20} />Narráció</button>
        <button type="button" className="choice" onClick={onEffect}><Icon name="effect" size={20} />Hangeffekt</button>
        <button type="button" className="choice" disabled={!current} onClick={onMic}><Icon name="sync" size={20} />Külön mikrofon</button>
        <button type="button" className="choice" disabled={clips.length < 2} onClick={onDissolve}><Icon name="dissolve" size={20} />Átúszás</button>
        <button type="button" className="choice" onClick={onLogo}><Icon name="logo" size={20} />Logó</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {items && KINDS.map(({ kind, name }) => {
        const item = items.find((i) => i.kind === kind);
        const used = clips.some((c) => c.fixed === kind);
        const choose = (file: File, range?: { in: number; out: number }) => attempt(async () => {
          const source = await probe(file);
          URL.revokeObjectURL(source.url);
          await saveLibraryItem({ kind, file, in: range?.in ?? 0, out: range?.out ?? source.duration, auto: item?.auto ?? true });
          await refresh();
        });
        return (
          <section key={kind} className="bookend" aria-label={name}>
            <div className="bookend-head">
              {item ? <Poster item={item} /> : <span className="empty"><Icon name="bookend" /></span>}
              <div>
                <strong>{name}</strong>
                <span>{item ? formatTime(item.out - item.in) : 'Állítsd be egyszer, és minden videódhoz megmarad.'}</span>
              </div>
            </div>
            {item && (
              <label className="check">
                <input type="checkbox" checked={item.auto} onChange={(e) => {
                  const next = { ...item, auto: e.target.checked };
                  setItems(items.map((i) => (i === item ? next : i)));
                  void attempt(() => saveLibraryItem(next));
                }} />
                <span>Új videónál magától bekerül</span>
              </label>
            )}
            <div className="bookend-tools">
              {item && (
                <button type="button" className="choice strong" disabled={used} onClick={() => attempt(async () => {
                  await onAdd(item);
                  dialog.current?.close();
                })}>{used ? 'Már benne van' : 'Beteszem'}</button>
              )}
              <Choose label={item ? 'Csere' : 'Fájlból'} name={name} onFile={(file) => choose(file)} />
              {!item && current && (
                <button type="button" className="choice" onClick={() => choose(current.source.file, current.clip)}>A mostani darabból</button>
              )}
              {item && (
                <button type="button" className="icon-btn" aria-label={`${name} törlése`} onClick={() => attempt(async () => {
                  await removeLibraryItem(kind);
                  await refresh();
                })}><Icon name="trash" /></button>
              )}
            </div>
          </section>
        );
      })}
      {items && (
        <section className="bookend" aria-label="Saját stílus">
          <div className="bookend-head">
            <span className="empty"><Icon name="style" /></span>
            <div>
              <strong>Saját stílus</strong>
              <span>{style ? `Elmentve: ${describeStyle(style) || 'üres'}` : 'A logó, a zene és a címek színe, hogy minden videód egyforma legyen.'}</span>
            </div>
          </div>
          {style && (
            <label className="check">
              <input type="checkbox" checked={style.auto} onChange={(e) => {
                const next = { ...style, auto: e.target.checked };
                setStyle(next);
                void attempt(() => saveStyle(next));
              }} />
              <span>Új videónál magától bekerül</span>
            </label>
          )}
          <div className="bookend-tools">
            {style && (
              <button type="button" className="choice strong" onClick={() => attempt(async () => {
                await onStyle(style);
                dialog.current?.close();
              })}>Beteszem</button>
            )}
            <button type="button" className="choice" disabled={!mine} title={mine ? `Ebből a videóból: ${mine}` : 'Előbb adj a videóhoz logót, zenét vagy címet.'} onClick={() => attempt(async () => {
              await saveStyle(makeStyle(style?.auto ?? true));
              await refresh();
            })}>{style ? 'Csere a mostanira' : 'Mentés a mostaniból'}</button>
            {style && (
              <button type="button" className="icon-btn" aria-label="Saját stílus törlése" onClick={() => attempt(async () => {
                await removeLibraryItem('style');
                await refresh();
              })}><Icon name="trash" /></button>
            )}
          </div>
          {!mine && !style && <p className="note">Előbb adj ehhez a videóhoz logót, zenét vagy címet, utána itt elmentheted.</p>}
        </section>
      )}
      <p className="note">Az intrón és az outrón nem dolgozik a képjavítás, a zajszűrés és a csendkereső.</p>
    </dialog>
  );
}

function Choose({ label, name, onFile }: { label: string; name: string; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" accept="video/*,.mkv" hidden data-testid={`${name}-input`} onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) onFile(file);
      }} />
      <button type="button" className="choice" onClick={() => input.current?.click()}>{label}</button>
    </>
  );
}

function Poster({ item }: { item: LibraryItem }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stale = false;
    (async () => {
      const media = await openMedia(item.file);
      try {
        const frame = await grabFrame(media.video, (item.in + item.out) / 2, 192);
        const el = canvas.current;
        if (stale || !el) return;
        el.width = frame.width;
        el.height = frame.height;
        el.getContext('2d')!.drawImage(frame, 0, 0);
      } finally {
        media.input.dispose();
      }
    })().catch(() => {}); // kép nélkül is használható
    return () => { stale = true; };
  }, [item]);
  return <canvas ref={canvas} />;
}
