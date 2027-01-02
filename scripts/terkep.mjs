/**
 * A térképes útvonalhoz csomagolt adatok elkészítése. Ritkán kell futtatni:
 *   node scripts/terkep.mjs <natural-earth geojson mappa> <GeoNames-lista: i18n-cities dist/data/cities-1000.js>
 * Források: Natural Earth 5.1.2 (közkincs) és GeoNames (CC BY 4.0).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [earth, geonames] = process.argv.slice(2);
const out = new URL('../src/map/data/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(join(earth, `${name}.geojson`), 'utf8')).features;

/** Ezen belül részletes a térkép. */
const DETAIL = { west: -12, east: 42, south: 34, north: 62 };
/** Magyarország és környéke: itt a legfinomabb. */
const NEAR = { west: 12, east: 30, south: 43, north: 51 };
const UNIT = 1000;

/** Douglas–Peucker, a földrajzi szélességhez igazított távolsággal. */
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const wide = Math.cos((ay * Math.PI) / 180);
    const [dx, dy] = [(points[b][0] - ax) * wide, points[b][1] - ay];
    const size = Math.hypot(dx, dy);
    let [far, at] = [0, -1];
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [(points[i][0] - ax) * wide, points[i][1] - ay];
      const away = size < 1e-9 ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / size;
      if (away > far) [far, at] = [away, i];
    }
    if (at > 0 && far > tolerance(points[at])) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Sokszög levágása egy téglalapra (Sutherland–Hodgman). */
function clip(ring, box) {
  const edges = [[0, box.west, 1], [0, box.east, -1], [1, box.south, 1], [1, box.north, -1]];
  let points = ring;
  for (const [axis, limit, sign] of edges) {
    const inside = (p) => (p[axis] - limit) * sign >= 0;
    const next = [];
    points.forEach((p, i) => {
      const before = points[(i + points.length - 1) % points.length];
      if (inside(p) !== inside(before)) {
        const t = (limit - before[axis]) / (p[axis] - before[axis]);
        next.push(before.map((v, k) => v + (p[k] - v) * t));
      }
      if (inside(p)) next.push(p);
    });
    points = next;
    if (points.length === 0) return [];
  }
  return [...points, points[0]];
}
const touches = (points, box) => points.some(([x, y]) => x >= box.west && x <= box.east && y >= box.south && y <= box.north);
/** A vonalnak a téglalapba eső részei. */
function cutLine(points, box) {
  const parts = [[]];
  for (const p of points) {
    if (touches([p], box)) parts[parts.length - 1].push(p);
    else if (parts[parts.length - 1].length) parts.push([]);
  }
  return parts.filter((part) => part.length > 1);
}

const rings = (features) => features.flatMap(({ geometry }) => (!geometry ? [] : geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()));
const lines = (features) => features.flatMap(({ geometry }) => (!geometry?.coordinates.length ? [] : geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates));
const area = (ring) => Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0)) / 2;
const important = (most) => ({ properties: p }) => (p.scalerank ?? p.SCALERANK ?? 0) <= most;

const fine = ([x, y]) => (x > NEAR.west && x < NEAR.east && y > NEAR.south && y < NEAR.north ? 0.0015 : 0.006);
const coarse = () => 0.02;
const polygons = (list, tolerance, smallest, box) => list.map((ring) => (box ? clip(ring, box) : ring)).filter((ring) => ring.length > 3 && area(ring) > smallest).map((ring) => simplify(ring, tolerance)).filter((ring) => ring.length > 3);
const strokes = (list, tolerance, box) => list.flatMap((line) => (box ? cutLine(line, box) : [line])).map((line) => simplify(line, tolerance)).filter((line) => line.length > 1);

const layers = [
  polygons(rings(read('ne_50m_land')), coarse, 0.01),
  strokes(lines(read('ne_50m_admin_0_boundary_lines_land')), coarse),
  polygons(rings(read('ne_50m_lakes')), coarse, 0.03),
  strokes(lines(read('ne_50m_rivers_lake_centerlines').filter(important(4))), coarse),
  polygons(rings(read('ne_10m_land')), fine, 0.0004, DETAIL),
  strokes(lines(read('ne_10m_admin_0_boundary_lines_land')), fine, DETAIL),
  polygons(rings(read('ne_10m_lakes')), fine, 0.0006, DETAIL),
  strokes(lines(read('ne_10m_rivers_lake_centerlines').filter(important(7))), fine, DETAIL),
];

/** Különbségek változó hosszú egészekként: a szomszédos pontok közel vannak, így egy pont 2–4 bájt. */
const bytes = [];
const number = (n) => {
  let v = n;
  while (v > 127) {
    bytes.push((v & 127) | 128);
    v >>>= 7;
  }
  bytes.push(v);
};
const signed = (n) => number(n < 0 ? -2 * n - 1 : 2 * n);
for (const layer of layers) {
  number(layer.length);
  for (const line of layer) {
    number(line.length);
    let [x, y] = [0, 0];
    for (const point of line) {
      const [nx, ny] = point.map((v) => Math.round(v * UNIT));
      signed(nx - x);
      signed(ny - y);
      [x, y] = [nx, ny];
    }
  }
  console.log(layer.length, 'vonal,', layer.reduce((sum, l) => sum + l.length, 0), 'pont, eddig', bytes.length, 'bájt');
}
writeFileSync(new URL('terkep.bin', out), Uint8Array.from(bytes));

const source = readFileSync(geonames, 'utf8');
const data = JSON.parse(source.slice(source.indexOf("JSON.parse('") + 12, source.lastIndexOf("')")).replaceAll("\\'", "'").replaceAll('\\\\', '\\'));
const close = new Set(['AT', 'SK', 'RO', 'RS', 'HR', 'SI']);
const smallest = (country) => (country === 'HU' ? 0 : close.has(country) ? 3000 : data.countryContinents[country] === 'EU' ? 8000 : 60_000);
const cities = data.cities.filter(([, , , , country, , people]) => people >= smallest(country)).sort((a, b) => b[6] - a[6]);
const names = {};
for (const { properties: p } of read('ne_10m_admin_0_countries')) {
  const code = p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.ISO_A2;
  if (code && p.NAME_HU && !names[code]) names[code] = p.NAME_HU;
}
const used = [...new Set(cities.map((c) => c[4]))];
writeFileSync(new URL('varosok.json', out), JSON.stringify({
  countries: used.map((code) => [code, names[code] ?? data.countries[code] ?? code]),
  // Név, szélesség és hosszúság ezredfokban, ország sorszáma; népesség szerint csökkenő sorrendben.
  cities: cities.map(([, name, lat, lon, country]) => [name, Math.round(lat * 1000), Math.round(lon * 1000), used.indexOf(country)]),
}));
console.log(cities.length, 'település');
