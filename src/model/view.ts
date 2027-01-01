/** Egy darab képének igazítása: dőlés, közelítés, és hogy a kép melyik pontja legyen középen. */
export interface View {
  /** Fokban, az óramutató járásával egyezően. */
  tilt: number;
  /** 1 = teljes kép; a dőlés miatt szükséges közelítésen felül. */
  zoom: number;
  /** A kép szélességének és magasságának arányában. */
  x: number;
  y: number;
}

export const WHOLE_VIEW: View = { tilt: 0, zoom: 1, x: 0.5, y: 0.5 };
export const MOST_TILT = 20;
export const MOST_ZOOM = 4;
export const isWhole = (v: View | undefined) => !v || (Math.abs(v.tilt) < 0.05 && v.zoom < 1.005);

/** A forgatás, nagyítás és eltolás együtt: kimenet = (a·x + c·y + e, b·x + d·y + f), képpontban. */
export interface Matrix { a: number; b: number; c: number; d: number; e: number; f: number }

/** A felvétel képpontjaiból a kimenet képpontjaiba visz, ugyanakkora képen. Üres sarok sosem marad. */
export function viewMatrix({ tilt, zoom, x, y }: View, width: number, height: number): Matrix {
  const angle = (tilt * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [c, s] = [Math.abs(cos), Math.abs(sin)];
  const scale = zoom * Math.max(c + (s * height) / width, c + (s * width) / height);
  // A látható rész befoglaló téglalapjának a fele: ennél közelebb nem mehet a középpont a szélhez.
  const [halfX, halfY] = [(width * c + height * s) / 2 / scale, (width * s + height * c) / 2 / scale];
  const clamp = (v: number, half: number, size: number) => Math.min(size - half, Math.max(half, v));
  const [cx, cy] = [clamp(x * width, halfX, width), clamp(y * height, halfY, height)];
  const [a, b] = [cos * scale, sin * scale];
  return { a, b, c: -b, d: a, e: width / 2 - a * cx + b * cy, f: height / 2 - b * cx - a * cy };
}

/** Hová kerül a felvétel egy pontja; be- és kimenet is a kép méretének arányában. */
export function throughView(view: View | undefined, x: number, y: number, width: number, height: number): { x: number; y: number } {
  if (!view || isWhole(view)) return { x, y };
  const m = viewMatrix(view, width, height);
  return { x: (m.a * x * width + m.c * y * height + m.e) / width, y: (m.b * x * width + m.d * y * height + m.f) / height };
}

/** A kimenet egy pontja hol van a felvételen. */
export function behindView(view: View | undefined, x: number, y: number, width: number, height: number): { x: number; y: number } {
  if (!view || isWhole(view)) return { x, y };
  const m = viewMatrix(view, width, height);
  const size = m.a * m.a + m.b * m.b;
  const [u, v] = [x * width - m.e, y * height - m.f];
  return { x: (m.a * u + m.b * v) / size / width, y: (m.a * v - m.b * u) / size / height };
}

/** Két egymás utáni átalakítás: előbb `first`, aztán `second`. */
export const combine = (second: Matrix, first: Matrix): Matrix => ({
  a: second.a * first.a + second.c * first.b, b: second.b * first.a + second.d * first.b,
  c: second.a * first.c + second.c * first.d, d: second.b * first.c + second.d * first.d,
  e: second.a * first.e + second.c * first.f + second.e, f: second.b * first.e + second.d * first.f + second.f,
});
