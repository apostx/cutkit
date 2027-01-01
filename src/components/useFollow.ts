import { useEffect, useRef, useState } from 'react';
import { followRegion, type FollowJob, type FollowedPoint } from '../export/client';

/** Egy kijelölt részlet követése a háttérben; bezáráskor leáll. */
export function useFollow() {
  const abort = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const follow = async (job: Omit<FollowJob, 'type'>): Promise<FollowedPoint[] | null> => {
    abort.current?.abort();
    const own = (abort.current = new AbortController());
    setError(null);
    setProgress(0);
    try {
      return await followRegion(job, own.signal, setProgress);
    } catch (problem) {
      if (!own.signal.aborted) setError((problem as Error).message);
      return null;
    } finally {
      if (abort.current === own) setProgress(null);
    }
  };
  return { follow, progress, error, stop: () => abort.current?.abort() };
}
