import bringa from '../assets/bringa-strip.jpg';
import naplemente from '../assets/naplemente-strip.jpg';
import vitorlas from '../assets/vitorlas-strip.jpg';
import { Icon, Logo } from './icons';

interface Props {
  busy: boolean;
  onPick: () => void;
  onSample: () => void;
}

export function Start({ busy, onPick, onSample }: Props) {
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
        </div>
        <p className="hint desktop-only">Ide is húzhatod a fájlokat. Hosszú, 4K-s videóval is működik.</p>
        <p className="hint phone-only">Hosszú, 4K-s videónál a telefon galériája előbb előkészítheti a fájlt, ez eltarthat egy ideig.</p>
      </div>
      <div className="start-strip" aria-hidden="true">
        <img src={naplemente} alt="" /><img src={vitorlas} alt="" /><img src={bringa} alt="" />
        <span className="start-cut" />
      </div>
    </main>
  );
}
