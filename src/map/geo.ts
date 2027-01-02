import cityUrl from './data/varosok.json?url';
import mapUrl from './data/terkep.bin?url';
import { HUNGARIAN } from './names';

/** Egy vonal vagy sokszög: hosszúság és szélesség felváltva, ezredfokban; `box` a befoglaló téglalapja ugyanígy. */
export interface Line {
  points: Int32Array;
  box: [west: number, south: number, east: number, north: number];
}
export interface Layers {
  land: Line[];
  borders: Line[];
  lakes: Line[];
  rivers: Line[];
}
export interface Place {
  name: string;
  /** Az ország magyar neve, hogy az azonos nevűek megkülönböztethetők legyenek. */
  country: string;
  lat: number;
  lon: number;
}
export interface Atlas {
  /** Az egész világ, nagy vonalakban. */
  world: Layers;
  /** Európa részletesen; csak akkor jó, ha a kivágás teljesen belefér. */
  detail: Layers;
  /** Népesség szerint csökkenő sorrendben. */
  places: Place[];
}
export const DETAIL = { west: -12, east: 42, south: 34, north: 62 };

/** A `scripts/terkep.mjs` által írt fájl: rétegenként a vonalak, pontonként a különbségek, változó hosszú egészekként. */
export function decodeMap(bytes: Uint8Array): Pick<Atlas, 'world' | 'detail'> {
  let at = 0;
  const number = () => {
    let [value, shift] = [0, 0];
    for (;;) {
      const byte = bytes[at++];
      value |= (byte & 127) << shift;
      if (byte < 128) return value;
      shift += 7;
    }
  };
  const signed = () => {
    const n = number();
    return n & 1 ? -(n + 1) / 2 : n / 2;
  };
  const layer = (): Line[] => Array.from({ length: number() }, () => {
    const points = new Int32Array(2 * number());
    const box: Line['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    let [x, y] = [0, 0];
    for (let i = 0; i < points.length; i += 2) {
      x += signed();
      y += signed();
      points[i] = x;
      points[i + 1] = y;
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
    return { points, box };
  });
  const layers = (): Layers => ({ land: layer(), borders: layer(), lakes: layer(), rivers: layer() });
  return { world: layers(), detail: layers() };
}

interface CityFile {
  countries: [code: string, name: string][];
  cities: [name: string, lat: number, lon: number, country: number][];
}

/** A településlista; az ismert városok a magyar nevükön szerepelnek. */
export function readPlaces({ countries, cities }: CityFile): Place[] {
  const own = new Map(Object.entries(HUNGARIAN).map(([hungarian, [name, country]]) => [`${name}|${country}`, hungarian]));
  return cities.map(([name, lat, lon, country]) => {
    const [code, land] = countries[country];
    return { name: own.get(`${name}|${code}`) ?? name, country: land, lat: lat / 1000, lon: lon / 1000 };
  });
}

let atlas: Promise<Atlas> | null = null;
/** Kb. 0,6 MB, csak akkor töltődik le, ha valaki térképet készít; utána net nélkül is megvan. */
export function loadAtlas(): Promise<Atlas> {
  const get = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('A térkép most nem tölthető le. Ellenőrizd a netet.');
    return response;
  };
  atlas ??= Promise.all([get(mapUrl).then((r) => r.arrayBuffer()), get(cityUrl).then((r) => r.json() as Promise<CityFile>)])
    .then(([map, cities]) => ({ ...decodeMap(new Uint8Array(map)), places: readPlaces(cities) }));
  atlas.catch(() => { atlas = null; });
  return atlas;
}

const plain = (text: string) => text.toLocaleLowerCase('hu').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, ' ').trim();
const keys = new WeakMap<readonly Place[], string[]>();

/** Települések, ékezet és kis-nagybetű nélkül is; elöl, ami így kezdődik, azon belül a nagyobb. */
export function findPlaces(places: readonly Place[], query: string, most = 6): Place[] {
  const wanted = plain(query);
  if (!wanted) return [];
  let all = keys.get(places);
  if (!all) keys.set(places, (all = places.map(({ name }) => plain(name))));
  const ranks: Place[][] = [[], [], []];
  all.forEach((key, i) => {
    const rank = key === wanted ? 0 : key.startsWith(wanted) ? 1 : key.includes(` ${wanted}`) ? 2 : -1;
    if (rank >= 0 && ranks[rank].length < most) ranks[rank].push(places[i]);
  });
  return ranks.flat().slice(0, most);
}

/** Mercator-vetület: a szögek nem torzulnak, ezért a partvonalak ismerősek. Fokban mérve, hogy a hosszúsággal egy lépték legyen. */
export const mercator = (lat: number) => (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (Math.min(85, Math.max(-85, lat)) * Math.PI) / 360));
export const unmercator = (y: number) => (360 / Math.PI) * Math.atan(Math.exp((y * Math.PI) / 180)) - 90;

/** Mely része látszik a térképnek: a kép bal felső sarka vetületi fokban, és hány képpont egy fok. */
export interface Frame {
  left: number;
  top: number;
  scale: number;
  width: number;
  height: number;
}
export interface Stop {
  name: string;
  lat: number;
  lon: number;
}

/** Ennél közelebbre nem megy: a térkép ennyire részletes. */
const NARROWEST = 0.7;

/** Csendes-óceánon át a rövidebb irányba: a hosszúság ilyenkor 180 fölé vagy alá megy. */
export function unwrap(stops: readonly Stop[]): Stop[] {
  const out: Stop[] = [];
  for (const stop of stops) {
    const before = out[out.length - 1];
    out.push(before ? { ...stop, lon: stop.lon + 360 * Math.round((before.lon - stop.lon) / 360) } : { ...stop });
  }
  return out;
}

/** Minden megálló beleférjen, a feliratuknak is maradjon hely. */
export function frameFor(stops: readonly Stop[], width: number, height: number): Frame {
  const list = stops.length ? unwrap(stops) : [{ name: '', lat: 47.16, lon: 19.5 }];
  const [xs, ys] = [list.map((s) => s.lon), list.map((s) => mercator(s.lat))];
  const [west, east, south, north] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const narrow = stops.length ? NARROWEST : 8;
  // Oldalt több hely kell, mert a nevek vízszintesen írva vannak.
  const scale = Math.min((width * 0.58) / Math.max(narrow, east - west), (height * 0.56) / Math.max(narrow * 0.6, north - south));
  return { left: (west + east) / 2 - width / scale / 2, top: (south + north) / 2 + height / scale / 2, scale, width, height };
}
export const toPixel = ({ left, top, scale }: Frame, lat: number, lon: number): [number, number] => [(lon - left) * scale, (top - mercator(lat)) * scale];
export const fromPixel = ({ left, top, scale }: Frame, x: number, y: number): { lat: number; lon: number } => ({ lat: unmercator(top - y / scale), lon: ((left + x / scale + 540) % 360) - 180 });
