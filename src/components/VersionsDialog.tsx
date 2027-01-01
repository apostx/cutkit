import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import { addVersion, listVersions, removeVersion, type Version } from '../project/store';
import type { Project } from '../model/project';
import { Icon } from './icons';

interface Props {
  projectId: string;
  project: Project;
  /** Visszaállítja; a visszavonás gomb is visszahozza a mostanit. */
  onRestore: (version: Version) => Promise<void>;
  onClose: () => void;
}

const WHEN = new Intl.DateTimeFormat('hu', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** A vágás korábbi állapotai: kézzel eltettek, és amit a program magától megőrzött. */
export function VersionsDialog({ projectId, project, onRestore, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const refresh = useCallback(() => listVersions(projectId).then(setVersions, (error) => { setVersions([]); setProblem((error as Error).message); }), [projectId]);
  useEffect(() => {
    dialog.current?.showModal();
    void refresh();
  }, [refresh]);
  const act = async (work: () => Promise<void>) => {
    setProblem(null);
    try {
      await work();
      await refresh();
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="versions-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="versions-title">Mentett változatok</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Tedd el a mostani állapotot, mielőtt nagyobb változtatásba kezdesz. Amikor folytatsz egy vágást, a program magától is elteszi, hol tartottál.</p>
      <form className="version-new" onSubmit={(event) => { event.preventDefault(); void act(() => addVersion(projectId, project, { name: name.trim() || 'Eltett változat', auto: false })).then(() => setName('')); }}>
        <input type="text" value={name} maxLength={60} placeholder="Név, például: hosszabb bevezetővel" aria-label="A változat neve" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn primary"><Icon name="plus" size={18} />Elteszem</button>
      </form>
      {problem && <p className="error" role="alert">{problem}</p>}
      {versions && versions.length > 0 && (
        <ul className="versions" aria-label="Változatok">
          {versions.map((v) => (
            <li key={v.id}>
              <span><strong>{v.name}</strong><span>{WHEN.format(v.at)} · {v.clips} darab, {formatTime(v.length, false)}</span></span>
              <button type="button" className="choice" onClick={() => void act(async () => {
                await onRestore(v);
                dialog.current?.close();
              })}>Visszaállítom</button>
              <button type="button" className="icon-btn" aria-label={`${v.name} törlése`} onClick={() => void act(() => removeVersion(v.id))}><Icon name="trash" size={18} /></button>
            </li>
          ))}
        </ul>
      )}
      {versions?.length === 0 && !problem && <p className="note">Még nincs eltett változat.</p>}
    </dialog>
  );
}
