import { DISPLAY, INK, TEXT } from '../picture/sheet';
import { DETAIL, fromPixel, mercator, toPixel, unwrap, type Atlas, type Frame, type Layers, type Line, type Stop } from './geo';

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Amit a felhasználó összeállít. */
export interface Route {
  stops: Stop[];
  vehicle: 'dot' | 'plane' | 'car';
  /** Ívben megy, mint egy repülő, vagy egyenesen. */
  curved: boolean;
  theme: 'light' | 'dark';
  color: string;
  length: number;
}

const THEMES = {
  light: { sea: '#b9d8e8', land: '#f6f1e4', border: '#c2b698', river: '#a5cce0', town: '#8a8271', label: INK, halo: '#ffffff' },
  dark: { sea: '#0f1c28', land: '#24384a', border: '#587089', river: '#16283a', town: '#8fa5b8', label: '#ffffff', halo: '#0f1c28' },
};

/** A térkép háttere: tenger, szárazföld, határok, vizek és pár nagyobb város tájékozódásnak. Egyszer kell megrajzolni. */
export function drawMap(context: Context, atlas: Atlas, frame: Frame, route: Pick<Route, 'theme' | 'stops'>) {
  const { width, height, left, top, scale } = frame;
  const colors = THEMES[route.theme];
  const unit = Math.min(width, height);
  const [nw, se] = [fromPixel(frame, 0, 0), fromPixel(frame, width, height)];
  const right = left + width / scale;
  const inside = left > DETAIL.west && right < DETAIL.east && se.lat > DETAIL.south && nw.lat < DETAIL.north;
  const layers: Layers = inside ? atlas.detail : atlas.world;
  const trace = (lines: readonly Line[], close: boolean) => {
    context.beginPath();
    // A világtérkép széle a kép közepére is eshet: ott a másik oldala folytatódik.
    for (const turn of [-360, 0, 360]) {
      for (const { points, box: [w, s, e, n] } of lines) {
        if (e / 1000 + turn < left || w / 1000 + turn > right || n / 1000 < se.lat || s / 1000 > nw.lat) continue;
        for (let i = 0; i < points.length; i += 2) {
          const [x, y] = [(points[i] / 1000 + turn - left) * scale, (top - mercator(points[i + 1] / 1000)) * scale];
          if (i === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        if (close) context.closePath();
      }
    }
  };
  context.fillStyle = colors.sea;
  context.fillRect(0, 0, width, height);
  context.lineJoin = context.lineCap = 'round';
  trace(layers.land, true);
  context.fillStyle = colors.land;
  context.fill('evenodd');
  trace(layers.rivers, false);
  context.strokeStyle = colors.river;
  context.lineWidth = unit * 0.0028;
  context.stroke();
  trace(layers.borders, false);
  context.strokeStyle = colors.border;
  context.lineWidth = unit * 0.0026;
  context.stroke();
  trace(layers.lakes, true);
  context.fillStyle = colors.sea;
  context.fill('evenodd');

  // Nagyobb városok halványan, ahol nem zavarják a megállókat.
  const taken = unwrap(route.stops).map((s) => toPixel(frame, s.lat, s.lon));
  context.font = `600 ${unit * 0.021}px ${TEXT}`;
  context.textAlign = 'left';
  let shown = 0;
  for (const { name, lat, lon } of atlas.places) {
    if (shown >= 14) break;
    const [x, y] = toPixel(frame, lat, lon);
    if (x < unit * 0.04 || y < unit * 0.04 || x > width - unit * 0.2 || y > height - unit * 0.04) continue;
    if (taken.some(([u, v]) => Math.abs(u - x) < unit * 0.24 && Math.abs(v - y) < unit * 0.085)) continue;
    taken.push([x, y]);
    shown++;
    context.fillStyle = colors.town;
    context.beginPath();
    context.arc(x, y, unit * 0.0042, 0, 2 * Math.PI);
    context.fill();
    context.fillText(name, x + unit * 0.011, y + unit * 0.0075);
  }
}

type Point = [x: number, y: number];
interface Leg {
  at(part: number): Point;
  /** Merre néz, radiánban. */
  facing(part: number): number;
  length: number;
}

function legOf([ax, ay]: Point, [bx, by]: Point, curved: boolean): Leg {
  const length = Math.hypot(bx - ax, by - ay);
  // Az ív felfelé hajlik, akármerre megy.
  const bulge = curved ? 0.2 * length : 0;
  const side = bx >= ax ? 1 : -1;
  const [cx, cy] = [(ax + bx) / 2 + (side * (by - ay) * bulge) / Math.max(1, length), (ay + by) / 2 - (side * (bx - ax) * bulge) / Math.max(1, length)];
  return {
    length,
    at: (t) => [(1 - t) ** 2 * ax + 2 * t * (1 - t) * cx + t * t * bx, (1 - t) ** 2 * ay + 2 * t * (1 - t) * cy + t * t * by],
    facing: (t) => Math.atan2((1 - t) * (cy - ay) + t * (by - cy), (1 - t) * (cx - ax) + t * (bx - cx)),
  };
}

/** Az indulás előtt és a megérkezés után ennyi ideig áll. */
const [BEFORE, AFTER, REST] = [0.5, 1.2, 0.3];
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** Hol tart az út egy pillanatban: melyik szakaszon, és annak mekkora részénél. Hosszabb szakasz tovább tart, de nem arányosan. */
export function journey(lengths: readonly number[], total: number, time: number): { leg: number; part: number } {
  const weights = lengths.map((l) => Math.sqrt(Math.max(1, l)));
  const sum = weights.reduce((a, b) => a + b, 0);
  const moving = Math.max(0.5, total - BEFORE - AFTER - REST * (lengths.length - 1));
  let start = BEFORE;
  for (const [leg, weight] of weights.entries()) {
    const length = (moving * weight) / sum;
    if (time < start + length || leg === weights.length - 1) return { leg, part: ease(Math.min(1, Math.max(0, (time - start) / length))) };
    start += length + REST;
    if (time < start) return { leg: leg + 1, part: 0 };
  }
  return { leg: 0, part: 0 };
}

function drawVehicle(context: Context, kind: Route['vehicle'], [x, y]: Point, angle: number, size: number, color: string) {
  context.save();
  context.translate(x, y);
  context.lineWidth = size * 0.16;
  context.strokeStyle = '#ffffff';
  context.fillStyle = color;
  context.lineJoin = 'round';
  context.beginPath();
  if (kind === 'dot') {
    context.arc(0, 0, size * 0.42, 0, 2 * Math.PI);
  } else {
    context.rotate(angle);
    // Felülnézet, jobbra néz.
    const shape: Point[] = kind === 'plane'
      ? [[1, 0], [0.82, 0.13], [0.25, 0.15], [-0.25, 0.95], [-0.48, 0.95], [-0.18, 0.15], [-0.68, 0.12], [-0.88, 0.4], [-1.04, 0.4], [-0.92, 0]]
      : [[0.95, 0.2], [0.85, 0.42], [-0.85, 0.42], [-0.95, 0.3]];
    shape.forEach(([u, v], i) => (i ? context.lineTo(u * size, v * size) : context.moveTo(u * size, v * size)));
    [...shape].reverse().forEach(([u, v]) => context.lineTo(u * size, -v * size));
    context.closePath();
  }
  context.stroke();
  context.fill();
  if (kind === 'car') {
    context.fillStyle = 'rgb(255 255 255 / 0.85)';
    context.fillRect(size * 0.18, -size * 0.3, size * 0.26, size * 0.6);
    context.fillRect(-size * 0.62, -size * 0.28, size * 0.18, size * 0.56);
  }
  context.restore();
}

interface Label {
  x: number;
  y: number;
  align: CanvasTextAlign;
}

/** A nevek helye: amelyik oldalon nem lóg ki, és nem takar másik megállót, nevet vagy az útvonalat. */
function placeLabels(context: Context, spots: readonly Point[], stops: readonly Stop[], legs: readonly Leg[], size: number, width: number, height: number): Label[] {
  const boxes: [number, number, number, number][] = [];
  const line = legs.flatMap((leg) => Array.from({ length: 24 }, (_, i) => leg.at(i / 23)));
  return stops.map(({ name }, i) => {
    const wide = context.measureText(name).width;
    const [x, y] = spots[i];
    const gap = size * 0.75;
    const options: [Label, [number, number, number, number]][] = ([
      [{ x: x + gap, y: y + size * 0.36, align: 'left' }, [x + gap, y - size * 0.6, x + gap + wide, y + size * 0.6]],
      [{ x: x - gap, y: y + size * 0.36, align: 'right' }, [x - gap - wide, y - size * 0.6, x - gap, y + size * 0.6]],
      [{ x, y: y - gap, align: 'center' }, [x - wide / 2, y - gap - size, x + wide / 2, y - gap + size * 0.2]],
      [{ x, y: y + gap + size * 0.75, align: 'center' }, [x - wide / 2, y + gap * 0.6, x + wide / 2, y + gap + size]],
    ]);
    const cost = ([a, b, c, d]: [number, number, number, number]) => {
      const out = Math.max(0, size * 0.4 - a) + Math.max(0, size * 0.4 - b) + Math.max(0, c - width + size * 0.4) + Math.max(0, d - height + size * 0.4);
      const over = boxes.filter(([e, f, g, h]) => a < g && c > e && b < h && d > f).length + spots.filter(([u, v], k) => k !== i && u > a && u < c && v > b && v < d).length;
      return out * 10 + over * 400 + line.filter(([u, v]) => u > a && u < c && v > b && v < d).length * 12;
    };
    const [label, box] = options.reduce((best, next) => (cost(next[1]) < cost(best[1]) ? next : best));
    boxes.push(box);
    return label;
  });
}

/** Egy kocka: a megrajzolt háttér fölött az út addigi része, a jármű és az elért megállók neve. */
export function routePainter(route: Route, frame: Frame) {
  const { width, height } = frame;
  const unit = Math.min(width, height);
  const stops = unwrap(route.stops);
  const spots = stops.map((s) => toPixel(frame, s.lat, s.lon));
  const legs = spots.slice(1).map((spot, i) => legOf(spots[i], spot, route.curved));
  const colors = THEMES[route.theme];
  const size = unit * 0.05;
  const font = `800 ${size}px ${DISPLAY}`;
  let labels: Label[] | null = null;

  return (context: Context, time: number) => {
    context.font = font;
    labels ??= placeLabels(context, spots, stops, legs, size, width, height);
    const now = legs.length ? journey(legs.map((l) => l.length), route.length, time) : { leg: 0, part: 0 };
    context.lineCap = context.lineJoin = 'round';
    if (legs.length) {
      context.beginPath();
      context.moveTo(...spots[0]);
      for (let i = 0; i <= now.leg; i++) {
        const until = i < now.leg ? 1 : now.part;
        for (let k = 1; k <= 40; k++) context.lineTo(...legs[i].at((until * k) / 40));
      }
      for (const [color, thick] of [[colors.halo, 0.017], [route.color, 0.0095]] as const) {
        context.strokeStyle = color;
        context.lineWidth = unit * thick;
        context.stroke();
      }
    }
    /** Mikor értünk oda: onnan jelenik meg a neve. */
    const reached = (i: number) => (i === 0 ? Math.min(1, time / 0.3) : i <= now.leg ? 1 : i === now.leg + 1 ? Math.min(1, Math.max(0, (now.part - 0.96) / 0.04)) : 0);
    spots.forEach(([x, y], i) => {
      const seen = legs.length ? reached(i) : 1;
      context.globalAlpha = 0.35 + 0.65 * seen;
      context.beginPath();
      context.arc(x, y, unit * 0.013, 0, 2 * Math.PI);
      context.fillStyle = '#ffffff';
      context.fill();
      context.strokeStyle = route.color;
      context.lineWidth = unit * 0.006;
      context.stroke();
      context.globalAlpha = seen;
      if (seen <= 0) return;
      const label = labels![i];
      context.font = font;
      context.textAlign = label.align;
      context.lineWidth = size * 0.26;
      context.strokeStyle = colors.halo;
      context.strokeText(stops[i].name, label.x, label.y);
      context.fillStyle = colors.label;
      context.fillText(stops[i].name, label.x, label.y);
    });
    context.globalAlpha = 1;
    if (legs.length) {
      const leg = legs[now.leg];
      // A legvégén a pont fölött áll meg, hogy a célt ne takarja.
      drawVehicle(context, route.vehicle, leg.at(now.part), leg.facing(now.part), unit * (route.vehicle === 'dot' ? 0.03 : 0.036), route.color);
    }
  };
}
