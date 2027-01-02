import { useRef } from 'react';
import bringa from '../assets/bringa-strip.jpg';
import naplemente from '../assets/naplemente-strip.jpg';
import vitorlas from '../assets/vitorlas-strip.jpg';
import { formatBytes, formatTime, formatWhen } from '../model/format';
import { totalDuration } from '../model/timeline';
import type { SavedProject, SavedSource } from '../project/store';
import { Icon, Logo } from './icons';

interface Props {
  busy: boolean;
  recent: SavedProject[];
  /** Folytatás közben hiányzó fájlok, amiket újra ki kell választani. */
  missing: SavedSource[] | null;
  onPick: () => void;
  onSample: () => void;
  /** Videó kiválasztása, utána lépésről lépésre vezetve. */
  onGuide: (kind: 'youtube' | 'shorts') => void;
  onBundle: () => void;
  /** Képernyőfelvétel; telefonon nincs. */
  onRecord?: (() => void) | undefined;
  /** Felvétel a kamerával, súgógéppel. */
  onPrompter?: (() => void) | undefined;
  onResume: (project: SavedProject) => void;
  onDelete: (project: SavedProject) => void;
  onCancelResume: () => void;
  onStorage: () => void;
  /** Videó fotókból. */
  onPhotos: () => void;
  /** Videó hangfelvételből. */
  onSound: (file: File) => void;
  onDevice: () => void;
  onReport: () => void;
}

export function Start({ busy, recent, missing, onPick, onSample, onGuide, onBundle, onRecord, onPrompter, onResume, onDelete, onCancelResume, onStorage, onPhotos, onSound, onDevice, onReport }: Props) {
  const sound = useRef<HTMLInputElement>(null);
  if (missing) {
    return (
      <main className="start">
        <header className="start-head"><Logo /></header>
        <div className="start-body">
          <h1>Válaszd ki újra a videót.</h1>
          <p className="lead">A vágásaid megvannak, de a böngésző biztonsági okból nem nyithatja meg magától a fájlt. Ezt keresem:</p>
          <ul className="missing">
            {missing.map((s) => <li key={s.id}><strong>{s.fileName}</strong> {formatTime(s.duration, false)} · {formatBytes(s.size)}</li>)}
          </ul>
          <div className="start-actions">
            <button type="button" className="btn primary big" onClick={onPick} disabled={busy}>{busy ? 'Megnyitás…' : 'Fájl kiválasztása'}</button>
            <button type="button" className="btn big" onClick={onCancelResume} disabled={busy}>Vissza</button>
          </div>
        </div>
      </main>
    );
  }
  return (
    <main className="start">
      <header className="start-head"><Logo /></header>
      <div className="start-body">
        <h1>Vágd meg a videódat, egyszerűen.</h1>
        <p className="lead">
          Válassz ki egy vagy több videót, dobd ki belőle, ami nem kell, és mentsd el.
          A videó végig a saját gépeden vagy telefonodon marad, nem töltjük fel sehová.
        </p>
        <div className="start-actions">
          <button type="button" className="btn primary big" onClick={onPick} disabled={busy}>
            <Icon name="plus" />{busy ? 'Megnyitás…' : 'Videó kiválasztása'}
          </button>
          <button type="button" className="btn big" onClick={onSample} disabled={busy}>Próba mintavideóval</button>
          {onRecord && <button type="button" className="btn big desktop-only" onClick={onRecord} disabled={busy}><Icon name="screen" />Képernyőfelvétel</button>}
          {onPrompter && <button type="button" className="btn big" onClick={onPrompter} disabled={busy}><Icon name="prompter" />Felvétel súgógéppel</button>}
        </div>
        {typeof VideoEncoder !== 'undefined' && (
          <p className="hint">Nincs videód? Készíthetsz <button type="button" className="link" onClick={onPhotos} disabled={busy}>fotókból</button> vagy <button type="button" className="link" onClick={() => sound.current?.click()} disabled={busy}>hangfelvételből</button>.
            <input ref={sound} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" hidden data-testid="sound-input" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onSound(file); }} />
          </p>
        )}
        <p className="hint">Vezesselek végig? <button type="button" className="link" onClick={() => onGuide('youtube')} disabled={busy}>YouTube-videó</button> vagy <button type="button" className="link" onClick={() => onGuide('shorts')} disabled={busy}>Shorts</button></p>
        {recent.length === 0 ? (
          <>
            <p className="hint desktop-only">Ide is húzhatod a fájlokat. Hosszú, 4K-s videóval is működik.</p>
            <p className="hint phone-only">Hosszú, 4K-s videónál a telefon galériája előbb előkészítheti a fájlt, ez eltarthat egy ideig.</p>
          </>
        ) : (
          <section className="recent" aria-labelledby="recent-title">
            <h2 id="recent-title">Félbehagyott vágások</h2>
            <ul>
              {recent.map((project) => {
                const name = project.sources.find((s) => s.id === project.clips[0].sourceId)?.name ?? 'Videó';
                return (
                  <li key={project.id}>
                    <button type="button" className="resume" disabled={busy} onClick={() => onResume(project)}>
                      <strong>{name}</strong>
                      <span>{formatTime(totalDuration(project.clips), false)} · {project.clips.length} darab · {formatWhen(project.savedAt)}</span>
                    </button>
                    <button type="button" className="icon-btn" aria-label={`${name} törlése a listából`} disabled={busy} onClick={() => onDelete(project)}><Icon name="trash" /></button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <p className="hint">Másik gépen kezdted el? <button type="button" className="link" onClick={onBundle} disabled={busy}>Projektfájl megnyitása</button></p>
        {recent.length > 0 && <p className="hint">Betelt a hely? <button type="button" className="link" onClick={onStorage} disabled={busy}>Tárhely megtekintése</button></p>}
        <p className="hint">Nem tudod, bírja-e az eszközöd? <button type="button" className="link" onClick={onDevice}>Eszközpróba</button> · <button type="button" className="link" onClick={onReport}>Valami nem ment?</button></p>
      </div>
      <div className="start-strip" aria-hidden="true">
        <img src={naplemente} alt="" /><img src={vitorlas} alt="" /><img src={bringa} alt="" />
        <span className="start-cut" />
      </div>
    </main>
  );
}
