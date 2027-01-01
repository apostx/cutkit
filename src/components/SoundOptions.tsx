import { useEffect, useRef, useState } from 'react';
import { isEnhancing, type Enhance } from '../audio/enhance';
import { RATE } from '../audio/loudness';
import { placeSound, sliceSound, soundDuration, type PlacedSegment } from '../audio/pcm';
import { previewSound, type SoundPreview } from '../export/client';
import type { Segment, Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  segments: Segment[];
  sources: Map<string, Source>;
  time: number;
  value: Enhance;
  onChange: (value: Enhance) => void;
}

const LISTEN = 10;

/**
 * A meghallgatott részlet, mögötte mintavétel az egész videóból. A hangerőt és a zajt így nagyjából
 * ugyanúgy látjuk, mint mentéskor, de nem kell egy órás videót végigvárni.
 */
function previewSections(segments: Segment[], time: number): { sound: PlacedSegment[]; seconds: number } {
  const sound = placeSound(segments);
  const total = soundDuration(sound);
  const seconds = Math.min(LISTEN, total);
  const from = Math.max(0, Math.min(time - 1, total - seconds));
  const sections = [[from, from + seconds]];
  if (total > 60) {
    for (let i = 0; i < 10; i++) sections.push([(total * i) / 10, (total * i) / 10 + 5]);
  } else {
    sections.push([0, from], [from + seconds, total]);
  }
  const result: PlacedSegment[] = [];
  for (const [a, b] of sections) result.push(...sliceSound(sound, a, b, soundDuration(result)));
  return { sound: result, seconds };
}

/** Az eredeti és a javított hang egyszerre szól, a váltás csak a hangerejüket cseréli: így nincs akadás. */
class Comparison {
  private readonly gains: GainNode[];
  private readonly nodes: AudioBufferSourceNode[];

  constructor(private readonly context: AudioContext, { before, after }: SoundPreview) {
    const start = context.currentTime + 0.05;
    this.gains = [];
    this.nodes = [before, after].map((pcm) => {
      const buffer = context.createBuffer(2, pcm[0].length, RATE);
      pcm.forEach((channel, i) => buffer.copyToChannel(channel, i));
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.loop = true;
      const gain = context.createGain();
      node.connect(gain).connect(context.destination);
      node.start(start);
      this.gains.push(gain);
      return node;
    });
  }

  choose(which: 'before' | 'after') {
    this.gains.forEach((gain, i) => {
      gain.gain.setTargetAtTime((which === 'after') === (i === 1) ? 1 : 0, this.context.currentTime, 0.01);
    });
  }

  stop() {
    this.nodes.forEach((node) => node.stop());
    void this.context.close();
  }
}

export function SoundOptions({ segments, sources, time, value, onChange }: Props) {
  const [state, setState] = useState<'idle' | 'loading' | 'before' | 'after'>('idle');
  const [error, setError] = useState<string | null>(null);
  const comparison = useRef<Comparison | null>(null);
  const loading = useRef<AbortController | null>(null);

  const stop = () => {
    loading.current?.abort();
    loading.current = null;
    comparison.current?.stop();
    comparison.current = null;
    setState('idle');
  };
  useEffect(() => stop, []);

  const change = (next: Enhance) => {
    stop();
    onChange(next);
  };

  const listen = async () => {
    // Az iPhone csak a koppintás pillanatában engedi elindítani a hangot, ezért ez jön elsőnek.
    const context = new AudioContext({ sampleRate: RATE });
    void context.resume();
    const abort = new AbortController();
    loading.current = abort;
    setState('loading');
    setError(null);
    try {
      const { sound, seconds } = previewSections(segments, time);
      const preview = await previewSound(sound, seconds, sources, value, abort.signal);
      if (abort.signal.aborted) throw abort.signal.reason;
      comparison.current = new Comparison(context, preview);
      choose('after');
    } catch (problem) {
      void context.close();
      if (abort.signal.aborted) return;
      setState('idle');
      setError((problem as Error).message);
    }
  };

  const choose = (which: 'before' | 'after') => {
    comparison.current?.choose(which);
    setState(which);
  };

  return (
    <fieldset className="sound">
      <legend>Hangjavítás</legend>
      <label className="check">
        <input type="checkbox" checked={value.level} onChange={(e) => change({ ...value, level: e.target.checked })} />
        <span><strong>Egyenletes hangerő</strong><span>A YouTube-on megszokott szint, a halk részeket is felhozza.</span></span>
      </label>
      <label className="check">
        <input type="checkbox" checked={value.denoise} onChange={(e) => change({ ...value, denoise: e.target.checked })} />
        <span><strong>Háttérzaj csökkentése</strong><span>Beszédhez. Zenénél hagyd ki.</span></span>
      </label>
      {value.denoise && (
        <fieldset className="sizes">
          <legend>Milyen a zaj?</legend>
          <button type="button" aria-pressed={!value.strong} onClick={() => change({ level: value.level, denoise: true, ...(value.voice && { voice: true }) })}>Zúgás, ventilátor</button>
          <button type="button" aria-pressed={!!value.strong} onClick={() => change({ ...value, strong: true })}>Szél, utcazaj</button>
        </fieldset>
      )}
      {value.denoise && value.strong && <p className="note">Neurális háló választja ki a beszédet, a gépeden (első alkalommal kb. 8 MB-ot letölt). A zenét és a környezet hangjait is kiveszi; más emberek beszédét és a visszhangot alig. Hallgasd meg, mielőtt elmented.</p>}
      <label className="check">
        <input type="checkbox" checked={!!value.voice} onChange={(e) => {
          const { voice: _, ...rest } = value;
          change(e.target.checked ? { ...rest, voice: true } : rest);
        }} />
        <span><strong>Teltebb beszédhang</strong><span>Kicsit mélyebb, kevésbé sziszeg, és a hangos-halk részek közelebb kerülnek. Zenénél hagyd ki.</span></span>
      </label>
      {isEnhancing(value) && (
        <div className="listen">
          {state === 'before' || state === 'after' ? (
            <>
              <button type="button" className="round" aria-label="Meghallgatás leállítása" onClick={stop}><Icon name="stop" /></button>
              <button type="button" className="choice" aria-pressed={state === 'before'} onClick={() => choose('before')}>Eredeti</button>
              <button type="button" className="choice" aria-pressed={state === 'after'} onClick={() => choose('after')}>Javított</button>
            </>
          ) : (
            <button type="button" className="choice wide" disabled={state === 'loading'} onClick={listen}>
              <Icon name="play" size={18} />{state === 'loading' ? 'Pillanat…' : 'Meghallgatom'}
            </button>
          )}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </fieldset>
  );
}
