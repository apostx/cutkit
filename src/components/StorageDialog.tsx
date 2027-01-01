import { useCallback, useEffect, useRef, useState } from 'react';
import { clearStoredExports } from '../export/client';
import { formatBytes, formatTime } from '../model/format';
import { measureUsage, removeExtras, type ModuleId, type Usage } from '../project/usage';
import { speaker } from '../speak/client';
import { speech } from '../speech/manager';
import { translators } from '../translate/client';
import { Icon } from './icons';

interface Props {
  /** A most nyitott vágás; azt innen nem lehet törölni. */
  projectId: string | null;
  onDeleteProject: (id: string) => Promise<void>;
  onRemoveProxies: () => Promise<void>;
  onClose: () => void;
}

const MODULES: [ModuleId, string, string, { remove(): Promise<void> }][] = [
  ['speech', 'Beszédfelismerő', 'Felirathoz, szöveges vágáshoz, az „ööö”-khöz. Ha törlöd, a már leírt szövegek megmaradnak.', speech],
  ['translator', 'Magyar–angol fordító', 'Az angol felirathoz.', translators['hu-en']],
  ['german', 'Angol–német fordító', 'A német felirathoz.', translators['en-de']],
  ['speaker', 'Angol felolvasó', 'Az angol hanghoz.', speaker],
];
const WHEN = new Intl.DateTimeFormat('hu', { month: 'short', day: 'numeric' });

/** Mi mennyi helyet foglal a böngészőben, és mi törölhető belőle. */
export function StorageDialog({ projectId, onDeleteProject, onRemoveProxies, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const measure = useCallback(() => measureUsage().then(setUsage, (error) => setProblem((error as Error).message)), []);
  useEffect(() => {
    dialog.current?.showModal();
    void measure();
  }, [measure]);
  const act = (work: () => Promise<unknown>) => async () => {
    setProblem(null);
    await work().catch((error) => setProblem((error as Error).message));
    await measure();
  };

  const rows = usage && [
    ...MODULES.map(([id, name, about, manager]) => ({ key: id, name, about: `${about} Bármikor újra letölthető.`, bytes: usage.modules[id], remove: () => manager.remove() })),
    { key: 'proxies', name: 'Könnyű előnézetek', about: 'Kisebb másolatok a nagy felvételekről; újra elkészíthetők.', bytes: usage.proxies, remove: onRemoveProxies },
    { key: 'exports', name: 'Elkészült videók másolata', about: 'Ha már kimentetted őket, nem kellenek.', bytes: usage.exports, remove: clearStoredExports },
    { key: 'extras', name: 'Zajszűrő, háttérkivágó és társaik', about: 'Első használatkor töltődtek le; ha kellenek, újra letöltődnek.', bytes: usage.extras, remove: removeExtras },
    { key: 'library', name: 'Állandó intró, outró és stílus', about: 'A Több eszköz alatt, a saját ablakukban törölhetők.', bytes: usage.library },
    { key: 'app', name: 'Maga a program', about: 'Hogy net nélkül is elinduljon.', bytes: usage.app },
  ].filter(({ bytes }) => bytes > 0);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="storage-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="storage-title">Tárhely</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      {!usage ? <p className="note" role="status">Összeszámolom…</p> : (
        <>
          <p className="note">Minden a te gépeden van, a böngésző tárában. Az eredeti videóidhoz itt semmi sem nyúl.</p>
          {usage.used !== null && usage.quota !== null && (
            <>
              <p className="storage-sum"><strong>{formatBytes(usage.used)}</strong> foglalt, a böngésző legfeljebb {formatBytes(usage.quota)}-ot ad.</p>
              <progress max={1} value={usage.used / usage.quota} aria-label="Foglalt tárhely" />
            </>
          )}
          {usage.projects.length > 0 && (
            <section aria-labelledby="storage-projects">
              <h3 id="storage-projects">Félbehagyott vágások</h3>
              <ul className="versions">
                {usage.projects.map(({ id, name, savedAt, length, bytes }) => (
                  <li key={id}>
                    <span><strong>{name}</strong><span>{WHEN.format(savedAt)} · {formatTime(length, false)} · {formatBytes(bytes)}</span></span>
                    {id === projectId ? <em>Most nyitva</em> : <Remove name={name} onRemove={act(() => onDeleteProject(id))} />}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {rows!.length > 0 && (
            <section aria-labelledby="storage-rest">
              <h3 id="storage-rest">Minden más</h3>
              <ul className="versions">
                {rows!.map(({ key, name, about, bytes, remove }) => (
                  <li key={key}>
                    <span><strong>{name}</strong><span>{formatBytes(bytes)} · {about}</span></span>
                    {remove && <Remove name={name} onRemove={act(remove)} />}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </dialog>
  );
}

/** Törlés két koppintással, hogy véletlenül ne menjen. */
function Remove({ name, onRemove }: { name: string; onRemove: () => Promise<void> }) {
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), 5000);
    return () => clearTimeout(timer);
  }, [asked]);
  return (
    <button type="button" className={`choice${asked ? ' danger' : ''}`} disabled={busy} aria-label={asked ? `${name}: biztosan törlöm` : `${name} törlése`} onClick={() => {
      if (!asked) return setAsked(true);
      setBusy(true);
      void onRemove().finally(() => { setBusy(false); setAsked(false); });
    }}>{asked ? 'Biztosan törlöm' : 'Törlés'}</button>
  );
}
