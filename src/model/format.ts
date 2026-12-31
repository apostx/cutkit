/** 0:21,4 vagy 1:02:03,4 */
export function formatTime(seconds: number, tenths = true): string {
  const t = Math.max(0, Math.floor(seconds * 10 + 1e-6));
  const s = Math.floor(t / 10);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  const base = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  return tenths ? `${base},${t % 10}` : base;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString('hu', { maximumFractionDigits: 1 })} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6)).toLocaleString('hu')} MB`;
}

/** ma 14:05, tegnap 9:30, dec. 28. 18:20 */
export function formatWhen(timestamp: number, now = Date.now()): string {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString('hu', { hour: 'numeric', minute: '2-digit' });
  const day = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const days = Math.round((day(new Date(now)) - day(date)) / 86_400_000);
  if (days === 0) return `ma ${time}`;
  if (days === 1) return `tegnap ${time}`;
  return `${date.toLocaleDateString('hu', { month: 'short', day: 'numeric' })} ${time}`;
}

/** Hátralévő idő, szándékosan kerekítve. */
export function formatRemaining(seconds: number): string {
  if (seconds < 10) return 'pár másodperc';
  if (seconds < 60) return `kb. ${Math.round(seconds / 10) * 10} másodperc`;
  if (seconds < 3600) return `kb. ${Math.round(seconds / 60)} perc`;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return m ? `kb. ${h} óra ${m} perc` : `kb. ${h} óra`;
}

export function resolutionLabel(width: number, height: number): string {
  const short = Math.min(width, height);
  if (short >= 4200) return '8K';
  if (short >= 2100) return '4K';
  return `${short}p`;
}

export const formatSpeed = (speed: number) => `${speed.toLocaleString('hu')}×`;
