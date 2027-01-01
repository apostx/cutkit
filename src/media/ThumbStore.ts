import type { CanvasSink, EncodedPacketSink } from 'mediabunny';
import type { Source } from '../model/types';
import { reader } from './lazy';
import type { OpenMedia } from './open';

type Thumb = HTMLCanvasElement | OffscreenCanvas;
interface Reader {
  media: OpenMedia;
  canvases: CanvasSink;
  packets: EncodedPacketSink;
}
interface Request {
  source: Source;
  time: number;
  step: number;
  listeners: Set<(thumb: Thumb) => void>;
}

const HEIGHT = 96;
const LIMIT = 500;

/**
 * A filmszalag képei. Mindig csak a látható részhez készülnek, és lehetőleg a legközelebbi
 * kulcskockából: így egy órás 4K videónál is csak pár tucat képkockát kell dekódolni.
 */
export class ThumbStore {
  private readers = new Map<string, Promise<Reader | null>>();
  private cache = new Map<string, Thumb>();
  private queue = new Map<string, Request>();
  private working = false;

  /** A kért idő rácsra igazítva, hogy nagyításkor is újrahasznosuljanak a képek. */
  private key(source: Source, time: number, step: number) {
    const grid = 2 ** Math.floor(Math.log2(Math.max(step, 1 / 32)));
    const snapped = Math.round(time / grid) * grid;
    return { id: `${source.id}@${snapped}`, time: Math.min(Math.max(snapped, 0), source.duration) };
  }

  /** Azonnal visszahív, ha kész a kép, különben amint elkészül. A visszaadott függvény lemondja a kérést. */
  request(source: Source, time: number, step: number, listener: (thumb: Thumb) => void): () => void {
    const { id, time: snapped } = this.key(source, time, step);
    const cached = this.cache.get(id);
    if (cached) {
      listener(cached);
      return () => {};
    }
    let request = this.queue.get(id);
    if (!request) {
      request = { source, time: snapped, step, listeners: new Set() };
      this.queue.set(id, request);
    }
    request.listeners.add(listener);
    void this.work();
    return () => {
      request.listeners.delete(listener);
      if (request.listeners.size === 0) this.queue.delete(id);
    };
  }

  private async open(source: Source): Promise<Reader | null> {
    try {
      const { openMedia, pictures } = await reader();
      const media = await openMedia(source.file);
      if (!(await media.video.canDecode())) {
        media.input.dispose();
        return null;
      }
      return {
        media,
        ...pictures(media.video, HEIGHT),
      };
    } catch {
      return null;
    }
  }

  private async render({ source, time, step }: Request): Promise<Thumb | null> {
    let reader = this.readers.get(source.id);
    if (!reader) {
      reader = this.open(source);
      this.readers.set(source.id, reader);
    }
    const r = await reader;
    if (!r) return null;
    const key = await r.packets.getKeyPacket(time, { metadataOnly: true });
    const distance = key ? time - key.timestamp : 0;
    // Ritka kulcskockáknál (pl. képernyőfelvétel) pontos képet kérünk, de az elejétől nem dekódolunk végig.
    const at = key && (distance <= step || distance > 20) ? key.timestamp : time;
    return (await r.canvases.getCanvas(at))?.canvas ?? null;
  }

  private async work() {
    if (this.working) return;
    this.working = true;
    while (this.queue.size > 0) {
      const [id, request] = this.queue.entries().next().value!;
      const thumb = await this.render(request).catch(() => null);
      this.queue.delete(id);
      if (!thumb) continue;
      this.cache.set(id, thumb);
      if (this.cache.size > LIMIT) this.cache.delete(this.cache.keys().next().value!);
      request.listeners.forEach((listener) => listener(thumb));
    }
    this.working = false;
  }
}
