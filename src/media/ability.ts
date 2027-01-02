import { canEncodeAudio } from 'mediabunny';
import { canRecordCamera, canRecordScreen } from '../capture/possible';
import { isPhone } from '../device';
import { formatBytes } from '../model/format';
import { hdrFix } from '../picture/hdr';
import { PictureRenderer } from '../picture/renderer';
import { MEMORY_ROOM, ownFolder, roomLeft } from '../project/disk';
import { speechPossible } from '../speech/manager';

/** Megy, megy megkötésekkel, vagy nem megy. */
export type Level = 'good' | 'part' | 'bad';
export interface Ability {
  id: string;
  name: string;
  level: Level;
  /** Mit jelent ez annak, aki vágna vele. */
  about: string;
  /** Pontos adat a hibajelentésbe. */
  detail?: string;
}

const DECODERS = { 'H.264': ['avc1.640028', 'avc1.640033'], HEVC: ['hvc1.1.6.L123.B0', 'hvc1.1.6.L153.B0'], 'HEVC 10 bit': ['hvc1.2.4.L123.B0', 'hvc1.2.4.L153.B0'], VP9: ['vp09.00.40.08', 'vp09.00.51.08'], AV1: ['av01.0.08M.08', 'av01.0.12M.08'] };
const SIZES = [[1920, 1080], [3840, 2160]] as const;

async function opening(): Promise<Ability> {
  const name = 'Videók megnyitása';
  if (typeof VideoDecoder === 'undefined') return { id: 'open', name, level: 'bad', about: 'Ez a böngésző nem tudja kockánként olvasni a videót. Frissítsd, vagy próbáld Chrome-mal.' };
  const able = new Map<string, boolean[]>();
  await Promise.all(Object.entries(DECODERS).map(async ([label, codecs]) => {
    able.set(label, await Promise.all(codecs.map((codec, i) => VideoDecoder.isConfigSupported({ codec, codedWidth: SIZES[i][0], codedHeight: SIZES[i][1] }).then((r) => r.supported === true, () => false))));
  }));
  const detail = Object.keys(DECODERS).map((label) => `${label}: ${able.get(label)!.map((ok, i) => `${i ? '4K' : 'Full HD'} ${ok ? 'igen' : 'nem'}`).join(', ')}`).join('; ');
  const has = (label: string, i: 0 | 1) => able.get(label)![i];
  if (!has('H.264', 0)) return { id: 'open', name, level: 'bad', about: 'A leggyakoribb videófajtát (H.264) sem tudja olvasni. Próbáld másik böngészővel.', detail };
  if (!has('HEVC', 0)) return { id: 'open', name, level: 'part', about: 'Az iPhone-ok és sok új Android telefon takarékos (HEVC) videóit itt nem tudja megnyitni. A telefon kamerabeállításaiban válaszd a „Legkompatibilisebb” vagy H.264 formátumot.', detail };
  if (!has('H.264', 1) || !has('HEVC', 1)) return { id: 'open', name, level: 'part', about: 'Full HD videókkal biztosan megy, 4K-val nem minden formátumban.', detail };
  return { id: 'open', name, level: 'good', about: 'A telefonok és kamerák szokásos videói megnyílnak, 4K-ban is.', detail };
}

/** Hány Full HD kockát kódol másodpercenként; a képben van mozgás és részlet is. Null, ha nem megy. */
export async function encodingSpeed(limit = 2500): Promise<number | null> {
  const [width, height] = SIZES[0];
  const config: VideoEncoderConfig = { codec: 'avc1.640028', width, height, bitrate: 12e6, framerate: 30 };
  if (typeof VideoEncoder === 'undefined' || !(await VideoEncoder.isConfigSupported(config).then((r) => r.supported, () => false))) return null;
  let done = 0;
  let firstAt = 0;
  let failure: unknown = null;
  const encoder = new VideoEncoder({ output: () => { firstAt ||= performance.now(); done++; }, error: (error) => { failure = error; } });
  encoder.configure(config);
  const paper = new OffscreenCanvas(width, height).getContext('2d', { alpha: false })!;
  const started = performance.now();
  for (let i = 0; i < 90 && !failure && performance.now() - started < limit; i++) {
    for (let k = 0; k < 60; k++) {
      paper.fillStyle = `hsl(${(k * 37 + i) % 360} 60% ${30 + (k % 5) * 10}%)`;
      paper.fillRect((k * 211 + i * 9) % width, (k * 127 + i * 5) % height, 260, 160);
    }
    const frame = new VideoFrame(paper.canvas, { timestamp: (i * 1e6) / 30 });
    encoder.encode(frame, { keyFrame: i === 0 });
    frame.close();
    while (encoder.encodeQueueSize > 3 && !failure) await new Promise((resolve) => setTimeout(resolve, 1));
  }
  if (encoder.state !== 'closed') await encoder.flush().catch((error) => { failure = error; });
  const spent = (performance.now() - firstAt) / 1000;
  if (encoder.state !== 'closed') encoder.close();
  return failure || done < 2 ? null : (done - 1) / spent;
}

async function saving(): Promise<Ability> {
  const name = 'Videó elkészítése';
  const fps = await encodingSpeed();
  if (fps === null) return { id: 'save', name, level: 'bad', about: 'Ez a böngésző nem tud videót kódolni. Csak a gyors mentés megy: vágás igen, felirat, zene és képjavítás nem.' };
  const large = await VideoEncoder.isConfigSupported({ codec: 'avc1.640033', width: 3840, height: 2160, bitrate: 40e6, framerate: 30 }).then((r) => r.supported === true, () => false);
  const aac = await canEncodeAudio('aac').catch(() => false);
  const minutes = Math.max(1, Math.round((10 * 30) / fps));
  return {
    id: 'save', name, level: large && fps >= 30 ? 'good' : 'part',
    about: `10 percnyi Full HD videó újrakódolása legalább ${minutes} perc.${large ? '' : ' 4K-ban nem tud menteni, legfeljebb Full HD-ban.'} A gyors mentés ennél sokkal rövidebb.`,
    detail: `${Math.round(fps)} kocka/mp Full HD-ban; 4K: ${large ? 'igen' : 'nem'}; beépített AAC: ${aac ? 'igen' : 'nem'}`,
  };
}

async function room(): Promise<Ability> {
  const name = 'Hely a hosszú videóknak';
  const direct = 'showSaveFilePicker' in window;
  const writes = typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype;
  const [folder, left] = [await ownFolder(), await roomLeft()];
  const free = Number.isFinite(left) ? left : null;
  const detail = `közvetlen mentés: ${direct ? 'igen' : 'nem'}; saját tárhely: ${folder ? (writes ? 'írható' : 'csak háttérszálból írható') : 'nincs'}; szabad: ${free === null ? 'nem árulja el' : formatBytes(free)}`;
  if (direct) return { id: 'room', name, level: 'good', about: 'A kész videó egyenesen a kiválasztott mappába íródik, ezért a hossza nem számít.', detail };
  if (!folder) return { id: 'room', name, level: 'part', about: `Privát ablak: a kész videó csak a memóriában fér el, legfeljebb kb. ${formatBytes(MEMORY_ROOM)}, és a félbehagyott vágás elvész, ha bezárod. Rendes ablakban nincs ilyen határ.`, detail };
  if (free !== null && free < 2 * 1024 ** 3) return { id: 'room', name, level: 'part', about: `Csak ${formatBytes(free)} hely van: ennél nagyobb videót nem tud elkészíteni. Szabadíts fel helyet az eszközön.`, detail };
  return { id: 'room', name, level: 'good', about: `A kész videó előbb a böngésző tárába kerül, onnan mentheted ki.${free === null ? '' : ` Most kb. ${formatBytes(free)} fér el.`}`, detail };
}

function picture(): Ability {
  const name = 'Képjavítás és képhatások';
  if (!PictureRenderer.supported()) return { id: 'picture', name, level: 'bad', about: 'Nincs grafikus gyorsítás, ezért a színstílusok, a képjavítás és a háttércsere nem megy. A böngésző beállításaiban kapcsold be a hardveres gyorsítást.' };
  const hdr = (['hlg', 'pq'] as const).every((kind) => hdrFix(kind));
  return {
    id: 'picture', name, level: hdr ? 'good' : 'part', detail: `HDR-átalakítás mérhető: ${hdr ? 'igen' : 'nem'}`,
    about: hdr ? 'Színek, képjavítás, háttércsere: minden megy, a HDR-felvételek színe is rendben lesz.' : 'Minden megy, de a HDR-felvételek újrakódolva sötétebbek lehetnek. A telefon kamerájában kikapcsolhatod a HDR-videót.',
  };
}

async function speech(): Promise<Ability> {
  const name = 'Beszédfelismerés és felirat';
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  const ok = speechPossible();
  if (ok && !(await ownFolder())) return { id: 'speech', name, level: 'bad', about: 'Privát ablakban nincs hová letölteni a felismerőt. Nyisd meg az oldalt rendes ablakban.' };
  return ok && (memory ?? 8) >= 4
    ? { id: 'speech', name, level: 'good', about: 'A program le tudja írni, mit mondasz. Az első használatkor tölti le a felismerőt.' }
    : { id: 'speech', name, level: 'part', about: ok ? 'Megy, de kevés a memória hozzá: hosszú videónál lassú lehet.' : !isPhone() ? 'Ez a böngésző nem tudja futtatni a felismerőt. Frissítsd, vagy próbáld Chrome-mal.' : 'Telefonon nem megy, mert túl sok memória kellene hozzá. Gépen igen; a projektfájllal átviheted.' };
}

function recording(): Ability {
  const [camera, screen] = [canRecordCamera(), canRecordScreen()];
  return {
    id: 'record', name: 'Felvétel a programmal', level: camera && screen ? 'good' : camera || screen ? 'part' : 'bad',
    about: camera && screen ? 'Kamerával, súgógéppel és a képernyőről is felvehetsz.' : camera ? 'Kamerával és súgógéppel megy. Képernyőt csak gépen lehet felvenni.' : screen ? 'Képernyőt fel tudsz venni, a súgógép itt nem megy.' : 'Itt nem megy; vedd fel a saját kameraalkalmazásoddal.',
  };
}

function offline(): Ability {
  const ready = !!(navigator.serviceWorker as ServiceWorkerContainer | undefined)?.controller;
  return { id: 'offline', name: 'Net nélkül is', level: ready ? 'good' : 'part', about: ready ? 'Ha egyszer megnyitottad, net nélkül is elindul.' : 'Most még nem. Frissítsd egyszer az oldalt; privát ablakban nem megy.' };
}

/** Sorban próbálja ki, mit tud az eszköz; ami kész, azt rögtön átadja. */
export async function testAbilities(onFound?: (found: Ability[]) => void, signal?: AbortSignal): Promise<Ability[]> {
  const found: Ability[] = [];
  for (const test of [opening, saving, room, picture, speech, recording, offline]) {
    signal?.throwIfAborted();
    found.push(await test());
    onFound?.([...found]);
  }
  return found;
}
