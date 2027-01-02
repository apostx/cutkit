/** Ennél nagyobb fájlnál a lap összeomlana. */
const LIMIT = 2e9;

/** Darabokban növő fájl a memóriában, ahol nincs tárhely. Bárhová lehet bele írni, mert az MP4 a végén visszanyúl az elejére. */
export class MemoryFile {
  private readonly pages = new Map<number, Uint8Array<ArrayBuffer>>();
  private size = 0;

  constructor(private readonly page = 4 * 1024 * 1024) {}

  write({ data, position }: { data: Uint8Array; position: number }) {
    if (position + data.length > LIMIT) throw new DOMException('A memóriában ekkora videó nem fér el.', 'QuotaExceededError');
    for (let done = 0; done < data.length;) {
      const index = Math.floor((position + done) / this.page);
      const at = position + done - index * this.page;
      const count = Math.min(this.page - at, data.length - done);
      let page = this.pages.get(index);
      if (!page) this.pages.set(index, (page = new Uint8Array(this.page)));
      page.set(data.subarray(done, done + count), at);
      done += count;
    }
    this.size = Math.max(this.size, position + data.length);
  }

  blob(type: string): Blob {
    const parts = Array.from({ length: Math.ceil(this.size / this.page) }, (_, i) => (this.pages.get(i) ?? new Uint8Array(this.page)).subarray(0, Math.min(this.page, this.size - i * this.page)));
    return new Blob(parts, { type });
  }
}
