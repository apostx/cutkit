import { useState } from 'react';
import { mergePoints, setPoint, type PathPoint } from '../model/path';
import { clipLength, clipStart, locate, speedOf, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { useFollow } from './useFollow';

/** Ennyivel tovább látszik, mint amíg a követés biztos volt, másodperc. */
const HOLD = 0.3;

interface Options {
  clips: readonly Clip[];
  sources: ReadonlyMap<string, Source>;
  time: number;
  value: { from: number; to: number; points: PathPoint[] } | null;
  /** A követendő részlet mérete a kép szélességének és magasságának arányában. */
  region: (point: PathPoint, source: Source) => { width: number; height: number };
}

/** Egy mozgó dolog helye: koppintással megadott pontok, köztük magától követve, és hogy mettől meddig látszik. */
export function useTracked({ clips, sources, time, value, region }: Options) {
  const total = totalDuration(clips);
  const [now, setNow] = useState(time);
  const [from, setFrom] = useState(value?.from ?? Math.min(time, Math.max(0, total - 1)));
  const [to, setTo] = useState(value?.to ?? Math.min(total, time + 5));
  const [points, setPoints] = useState<PathPoint[]>(value?.points ?? []);
  const following = useFollow();
  const [until, setUntil] = useState<{ from: number; to: number } | null>(null);

  const here = locate(clips, now);
  const clip = here && clips[here.index];
  const near = here ? points.findIndex((p) => p.sourceId === clip!.sourceId && Math.abs(p.time - here.sourceTime) < 0.15) : -1;
  const mark = (x: number, y: number) => {
    if (!here) return;
    setPoints(setPoint(points, { sourceId: clip!.sourceId, time: here.sourceTime, x, y }));
    // Ha a kijelölt időn kívül koppint, nyilván ott is szeretné.
    if (now < from) setFrom(now);
    if (now >= to) setTo(Math.min(total, now + 1));
  };
  /** A megkoppintott részletet végigkíséri, amíg látszik, és az időt is ahhoz igazítja. */
  const track = async () => {
    const point = points[near];
    if (!here || !clip || !point) return;
    const source = sources.get(clip.sourceId)!;
    const found = await following.follow({ file: source.file, from: clip.in, to: clip.out, time: point.time, region: { x: point.x, y: point.y, ...region(point, source) } });
    if (!found?.length) return;
    const next = found.map(({ scale, ...p }) => ({ ...p, sourceId: clip.sourceId, scale: scale * (point.scale ?? 1) }));
    setPoints((old) => mergePoints(old, next));
    const start = clipStart(clips, here.index);
    const at = (sourceTime: number) => start + (sourceTime - clip.in) / speedOf(clip);
    const seen = { from: Math.max(start, at(next[0].time) - HOLD), to: Math.min(start + clipLength(clip), at(next[next.length - 1].time) + HOLD) };
    const joined = points.length > 1;
    setFrom(joined ? Math.min(from, seen.from) : seen.from);
    setTo(joined ? Math.max(to, seen.to) : seen.to);
    setUntil(seen);
  };
  return { now, setNow, from, setFrom, to, setTo, points, near, mark, track, until, following, drop: () => setPoints(points.filter((_, i) => i !== near)) };
}
