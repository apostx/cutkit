import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import jsqr from 'jsqr';
import { EncodedPacketSink } from 'mediabunny';
import { MotionMeter } from '../../src/picture/motion';
import { openMedia } from '../../src/media/open';

// 100 kocka, 30 fps; a kép szürkeárnyalata a kocka sorszáma (20 + 2n).
const video = join(import.meta.dirname, '../fixtures/h264-aac.mp4');
/** 14,6 mp zajos beszéd; szünetek: 2,41–3,91, 6,66–7,46 és 10,93–13,43 mp. */
const talk = join(import.meta.dirname, '../fixtures/beszed-zajos.mp4');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

declare global {
  interface Window { savedFile(): Promise<number[]> }
}

/** Minden, ami nem alapgomb, a „Több eszköz” listából indul. */
async function useTool(page: Page, name: string) {
  await page.getByRole('button', { name: 'Több eszköz' }).click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
}

/** Gépen a rendszer mentés ablaka helyett a böngésző tárhelyére irányítjuk a mentést. */
async function open(page: Page, files: string[] = [video]) {
  await page.addInitScript(() => {
    const target = async () => (await navigator.storage.getDirectory()).getFileHandle('cel.bin', { create: true });
    Object.assign(window, {
      showSaveFilePicker: target,
      savedFile: async () => [...new Uint8Array(await (await (await target()).getFile()).arrayBuffer())],
    });
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(files);
  await expect(page.locator('.clip')).toHaveCount(files.length);
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

async function step(page: Page, frames: number) {
  for (let i = 0; i < frames; i++) await page.keyboard.press('ArrowRight');
}

async function collect(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath('kesz.mp4');
  if (info.project.name === 'gep') {
    writeFileSync(path, Uint8Array.from(await page.evaluate(() => window.savedFile())));
  } else {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Letöltés' }).click()]);
    expect(download.suggestedFilename()).toBe(name);
    await download.saveAs(path);
  }
  return path;
}

async function save(page: Page, info: TestInfo, mode: 'Gyors' | 'Újrakódolás', name = 'h264-aac-vagott.mp4') {
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('radio', { name: mode }).check();
  await page.getByRole('button', { name: 'Videó elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 45_000 }); // videókártya nélkül, több teszt mellett az újrakódolás lassú
  return collect(page, info, name);
}

async function inspect(path: string) {
  const media = await openMedia(new Blob([readFileSync(path)]));
  const times: number[] = [];
  for await (const p of new EncodedPacketSink(media.video).packets()) times.push(p.timestamp);
  return {
    count: times.length, times,
    duration: await media.video.computeDuration(),
    audioDuration: media.audio && (await media.audio.computeDuration()),
    width: await media.video.getDisplayWidth(),
    height: await media.video.getDisplayHeight(),
  };
}

function frames(path: string): number[] {
  const args = ['-v', 'error', '-i', path, '-map', '0:v', '-fps_mode', 'passthrough', '-vf', 'format=gray,scale=1:1:flags=area', '-f', 'rawvideo', '-'];
  return [...execFileSync('ffmpeg', args)].map((v) => Math.round(((v * 219) / 255 + 16 - 20) / 2));
}

test('újrakódolás: képkockára ott vág, ahol kérték', async ({ page }, info) => {
  await open(page);
  await step(page, 15);
  await page.getByRole('button', { name: /^Kettévág/ }).click();
  await expect(page.locator('.clip')).toHaveCount(2);
  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Törlés' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
  const path = await save(page, info, 'Újrakódolás');
  const result = await inspect(path);
  expect(result.count).toBe(85);
  expect(result.audioDuration!).toBeCloseTo(result.duration, 1);
  if (hasFfmpeg) {
    const got = frames(path);
    expect(got).toHaveLength(85);
    got.forEach((f, i) => expect(Math.abs(f - (15 + i))).toBeLessThanOrEqual(1));
  }
});

test('gyors mentés: a közepét kivágva két rész marad', async ({ page }, info) => {
  await open(page);
  await step(page, 30);
  await page.keyboard.press('s');
  await step(page, 30);
  await page.keyboard.press('s');
  await expect(page.locator('.clip')).toHaveCount(3);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(page.locator('.clip')).toHaveCount(2);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('A vágások képkockára pontosak.', { timeout: 10_000 });
  await page.keyboard.press('Escape');
  const path = await save(page, info, 'Gyors');
  const result = await inspect(path);
  expect(result.count).toBe(70);
  expect(result.audioDuration!).toBeCloseTo(result.duration, 1);
  if (hasFfmpeg) expect(frames(path)).toEqual([...range(0, 30), ...range(60, 100)]);
});

test('okos mentés: kulcskockák közt vágva is pontos, és csak a vágások környékét kódolja újra', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page);
  await step(page, 10);
  await page.getByRole('button', { name: 'Eleje le' }).click();
  await step(page, 34); // az eredeti 44. kockája
  await page.keyboard.press('s');
  await step(page, 8);
  await page.keyboard.press('s');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(page.locator('.clip')).toHaveCount(2);
  const path = await save(page, info, 'Gyors');
  const got = frames(path);
  const wanted = [...range(10, 44), ...range(52, 100)];
  expect(got).toHaveLength(wanted.length);
  got.forEach((f, i) => expect(Math.abs(f - wanted[i])).toBeLessThanOrEqual(1));

  const packets = async (file: string) => {
    const media = await openMedia(new Blob([readFileSync(file)]));
    const list: string[] = [];
    for await (const p of new EncodedPacketSink(media.video).packets()) list.push(Buffer.from(p.data).toString('base64'));
    return list;
  };
  const original = new Set(await packets(video));
  const kept = (await packets(path)).filter((p) => original.has(p)).length;
  expect(kept).toBeGreaterThanOrEqual(40); // a 60-99. kockák biztosan érintetlenek
});

test('okos mentés: érintetlen résszel kezdődő videónál is minden kocka megvan', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page);
  await step(page, 40);
  await page.keyboard.press('s');
  await step(page, 5);
  await page.keyboard.press('s');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(page.locator('.clip')).toHaveCount(2);
  const got = frames(await save(page, info, 'Gyors'));
  const wanted = [...range(0, 40), ...range(45, 100)];
  expect(got).toHaveLength(wanted.length);
  got.forEach((f, i) => expect(Math.abs(f - wanted[i])).toBeLessThanOrEqual(1));
});

test('okos mentés WebM (VP9) felvétellel is', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [join(import.meta.dirname, '../fixtures/vp9-opus.webm')]);
  await step(page, 10);
  await page.getByRole('button', { name: 'Eleje le' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('A vágások képkockára pontosak.', { timeout: 10_000 });
  await page.keyboard.press('Escape');
  const got = frames(await save(page, info, 'Gyors', 'vp9-opus-vagott.mp4'));
  expect(got).toHaveLength(90);
  got.forEach((f, i) => expect(Math.abs(f - (10 + i))).toBeLessThanOrEqual(1));
});

test('ha az eszköz kódolója elszínezi a képet, az okos mentés magától kikapcsol', async ({ page }) => {
  await page.addInitScript(() => {
    // Mint egyes telefonokon: a kocka RGB-n át, kissé más színekkel jut a kódolóba.
    const encode = VideoEncoder.prototype.encode;
    VideoEncoder.prototype.encode = function (frame, options) {
      const canvas = new OffscreenCanvas(frame.displayWidth, frame.displayHeight);
      const context = canvas.getContext('2d')!;
      context.filter = 'contrast(1.2)';
      context.drawImage(frame, 0, 0);
      const changed = new VideoFrame(canvas, { timestamp: frame.timestamp, duration: frame.duration ?? undefined });
      encode.call(this, changed, options);
      changed.close();
    };
  });
  await open(page);
  await step(page, 10);
  await page.getByRole('button', { name: 'Eleje le' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('csúszhatnak el', { timeout: 10_000 });
});

test('részleges némítás: a hang hossza megegyezik a képpel', async ({ page }, info) => {
  await open(page);
  await step(page, 45);
  await page.keyboard.press('s');
  await useTool(page, 'Némítás');
  const result = await inspect(await save(page, info, 'Gyors'));
  expect(result.count).toBe(100);
  expect(result.audioDuration!).toBeCloseTo(result.duration, 1);
});

test('újrakódolás: a méret a becslés közelében van', async ({ page }, info) => {
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('radio', { name: 'Újrakódolás' }).check();
  const text = await page.getByText('Várható méret').innerText();
  const estimate = Number(/kb\. (\d+) MB/.exec(text)![1]);
  await page.keyboard.press('Escape');
  const size = statSync(await save(page, info, 'Újrakódolás', 'minta-vagott.mp4')).size / 1e6;
  expect(size).toBeGreaterThan(estimate * 0.3);
  expect(size).toBeLessThan(estimate * 1.5);
});

/** A fájl hangja monóban, a lejátszók időzítésével, független dekódolóból. */
function sound(path: string): Float32Array {
  const args = ['-v', 'error', '-i', path, '-af', 'aresample=48000:async=1:first_pts=0', '-ac', '1', '-f', 'f32le', '-'];
  return new Float32Array(new Uint8Array(execFileSync('ffmpeg', args, { maxBuffer: 1e8 })).buffer);
}

function lufs(path: string): number {
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' });
  return Number(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/.exec(stderr)![1]);
}

/** Hány mintával van elcsúszva b az a-hoz képest? */
function offset(a: Float32Array, b: Float32Array): number {
  let best = 0;
  let top = -Infinity;
  for (let lag = -3000; lag <= 3000; lag += 4) {
    let sum = 0;
    for (let i = 48000 * 2; i < 48000 * 6; i += 7) sum += a[i] * b[i + lag];
    if (sum > top) [top, best] = [sum, lag];
  }
  return best;
}

for (const mode of ['Gyors', 'Újrakódolás'] as const) {
  test(`hangjavítás, ${mode.toLowerCase()}: jó hangerő, kevesebb zaj, nincs csúszás`, async ({ page }, info) => {
    test.skip(!hasFfmpeg);
    await open(page, [talk]);
    await page.getByRole('button', { name: 'Mentés', exact: true }).click();
    await page.getByRole('checkbox', { name: /Egyenletes hangerő/ }).check();
    await page.getByRole('checkbox', { name: /Háttérzaj/ }).check();
    await page.keyboard.press('Escape');
    const path = await save(page, info, mode, 'beszed-zajos-vagott.mp4');

    expect(lufs(talk)).toBeLessThan(-26);
    expect(Math.abs(lufs(path) + 14)).toBeLessThan(1);
    const before = sound(talk);
    const after = sound(path);
    expect(Math.abs(offset(before, after))).toBeLessThanOrEqual(240); // 5 ms
    expect(Math.abs(after.length - before.length)).toBeLessThan(4800);

    if (mode === 'Gyors') {
      // A képhez egy bájtnyit sem nyúltunk.
      const packets = async (file: string) => {
        const media = await openMedia(new Blob([readFileSync(file)]));
        const list: string[] = [];
        for await (const p of new EncodedPacketSink(media.video).packets()) list.push(Buffer.from(p.data).toString('base64'));
        return list;
      };
      expect(await packets(path)).toEqual(await packets(talk));
    }
  });
}

test('a javított hang mentés előtt meghallgatható, és a beállítást megjegyzi', async ({ page }) => {
  await open(page, [talk]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Meghallgatom' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /Egyenletes hangerő/ }).check();
  await page.getByRole('button', { name: 'Meghallgatom' }).click();
  await expect(page.getByRole('button', { name: 'Javított' })).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Eredeti' }).click();
  await expect(page.getByRole('button', { name: 'Eredeti' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Meghallgatás leállítása' }).click();
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Egyenletes hangerő/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Háttérzaj/ })).not.toBeChecked();
});

test('csendek kivágása: rövidebb lesz, és egy lépésben visszavonható', async ({ page }) => {
  await open(page, [talk]);
  await useTool(page, 'Csendek');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 szünetet veszek ki', { timeout: 15_000 });
  await page.getByRole('button', { name: 'fél mp' }).click();
  await expect(dialog).toContainText('3 szünetet veszek ki');
  await page.getByRole('button', { name: 'Kivágom' }).click();
  await expect(page.getByRole('alert')).toContainText('3 szünetet kivágtam');
  await expect(page.locator('.clip')).toHaveCount(4);
  // 14,6 mp - (1,5 + 0,8 + 2,5) + 3 × 0,35 mp meghagyott levegő
  await expect(page.locator('.time span')).toHaveText(/0:1(0,[789]|1,0)/);
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
  await expect(page.locator('.time span')).toHaveText(/0:14,[56]/);
});

test('tapssal jelölt baki: a rossz mondat elejétől az új kezdetéig vág', async ({ page }) => {
  // „Today I will show you how to cut” 3,61-nél indul, 5,84-nél megakad, taps 7,75-nél, újra 9,28-tól.
  await open(page, [join(import.meta.dirname, '../fixtures/bakik.mp4')]);
  await useTool(page, 'Bakik');
  const dialog = page.getByRole('dialog');
  const item = dialog.getByRole('listitem');
  await expect(item).toHaveCount(1, { timeout: 15_000 });
  await expect(item).toContainText('az újrakezdett mondat elejétől');
  await expect(item.getByRole('checkbox')).toBeChecked();
  const range = async () => (await item.locator('strong').innerText()).split(' – ').map((t) => Number(t.replace('0:', '').replace(',', '.')));
  const [from, to] = await range();
  expect(from).toBeGreaterThan(2.7); // az előző mondat vége
  expect(from).toBeLessThan(3.6);
  expect(to).toBeGreaterThan(8.7);
  expect(to).toBeLessThan(9.3);

  await item.getByRole('button', { name: 'Későbbről' }).click();
  expect((await range())[0]).toBeGreaterThan(5.2); // a megakadástól
  await item.getByRole('button', { name: 'Korábbról' }).click();
  expect((await range())[0]).toBe(from);
  await item.getByRole('button', { name: 'Próba' }).click();
  await expect(item.getByRole('button', { name: 'Próba' })).toHaveAttribute('aria-pressed', 'true');
  await expect(item.getByRole('button', { name: 'Próba' })).toHaveAttribute('aria-pressed', 'false', { timeout: 10_000 });

  await dialog.getByRole('button', { name: 'Kivágom' }).click();
  await expect(page.getByRole('alert')).toContainText('1 bakit kivágtam');
  await expect(page.locator('.clip')).toHaveCount(2);
  await expect(page.locator('.time span')).toHaveText(/0:0[89]/);
});

test('ha nincs taps, elmondja, hogyan kell használni', async ({ page }) => {
  await open(page, [talk]);
  await useTool(page, 'Bakik');
  await expect(page.getByRole('dialog')).toContainText('tapsolj kettőt', { timeout: 15_000 });
});

const recent = (page: Page) => page.getByRole('region', { name: 'Félbehagyott vágások' }).getByRole('button', { name: /darab/ });

test('újratöltés után folytatható a félkész vágás', async ({ page }) => {
  await open(page);
  await step(page, 30);
  await page.keyboard.press('s');
  await useTool(page, 'Némítás');
  await page.waitForTimeout(600);
  await page.reload();
  await expect(recent(page)).toContainText('h264-aac');
  await recent(page).click();
  await expect(page.locator('.clip')).toHaveCount(2);
  await expect(page.locator('.clip').nth(1).locator('.icon').first()).toBeAttached();
  await page.getByRole('button', { name: 'Lejátszás' }).click();
  await expect(page.locator('.time strong')).not.toHaveText('0:00,0');
  // A logóval vissza a kezdőlapra; a lista onnan törölhető.
  await page.getByRole('button', { name: /vissza a kezdőlapra/ }).click();
  await expect(recent(page)).toHaveCount(1);
  await page.getByRole('button', { name: /törlése a listából/ }).click();
  await expect(recent(page)).toHaveCount(0);
});

test('ha a fájl nem érhető el, újra kiválasztható, és a rosszat visszautasítja', async ({ page }) => {
  await open(page);
  await step(page, 30);
  await page.keyboard.press('s');
  await page.waitForTimeout(600);
  await page.evaluate(() => new Promise<void>((resolve) => {
    const request = indexedDB.open('cutkit');
    request.onsuccess = () => {
      const clear = request.result.transaction('files', 'readwrite');
      clear.objectStore('files').clear();
      clear.oncomplete = () => resolve();
    };
  }));
  await page.reload();
  await recent(page).click();
  await expect(page.getByRole('heading', { name: 'Válaszd ki újra a videót.' })).toBeVisible();
  await page.getByTestId('file-input').setInputFiles(talk);
  await expect(page.getByRole('alert')).toContainText('Ez nem ugyanaz a videó');
  await page.getByTestId('file-input').setInputFiles(video);
  await expect(page.locator('.clip')).toHaveCount(2);
});

test('gépen a fájlt nem másolja le, csak hivatkozik rá', async ({ page }, info) => {
  test.skip(info.project.name !== 'gep');
  const bytes = [...readFileSync(video)];
  await page.addInitScript(() => {
    Object.assign(window, {
      showOpenFilePicker: async () => [await (await navigator.storage.getDirectory()).getFileHandle('nyaralas.mov')],
    });
  });
  await page.goto('/');
  await page.evaluate(async (data) => {
    const stream = await (await (await navigator.storage.getDirectory()).getFileHandle('nyaralas.mov', { create: true })).createWritable();
    await stream.write(new Uint8Array(data));
    await stream.close();
  }, bytes);
  await page.getByRole('button', { name: 'Videó kiválasztása' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
  await expect(page.locator('.summary')).toContainText('automatikusan mentve');
  const copies = await page.evaluate(() => new Promise<number>((resolve) => {
    const request = indexedDB.open('cutkit');
    request.onsuccess = () => {
      const count = request.result.transaction('files').objectStore('files').count();
      count.onsuccess = () => resolve(count.result);
    };
  }));
  expect(copies).toBe(0);
  await page.reload();
  await recent(page).click();
  await expect(page.locator('.clip')).toHaveCount(1);
});

test('képjavítás: előtte-utána nézet, és a kész videó is világosabb, kontrasztosabb', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const dark = join(import.meta.dirname, '../fixtures/sotet.mp4');
  await open(page, [dark]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('checkbox', { name: /Automatikus képjavítás/ }).check();
  const slider = page.getByRole('slider', { name: /összehasonlítása/ });
  await expect(slider).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('radio', { name: 'Újrakódolás' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Gyors' })).toBeDisabled();
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('0');

  // Az előnézet és a kész videó ugyanazt a javítást kapja.
  const shown = await page.locator('.compare canvas').first().evaluate((el: HTMLCanvasElement) => {
    const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
    return [0, 1, 2].map((ch) => data.reduce((sum, v, i) => (i % 4 === ch ? sum + v : sum), 0) / (data.length / 4));
  });
  await page.getByRole('button', { name: 'Videó elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 25_000 });
  const path = await collect(page, info, 'sotet-vagott.mp4');

  const levels = (file: string) => {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=160:90', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const mean = [0, 1, 2].map((ch) => raw.reduce((sum, v, i) => (i % 3 === ch ? sum + v : sum), 0) / (raw.length / 3));
    const sorted = [...raw].sort((a, b) => a - b);
    return { mean, spread: sorted[Math.floor(sorted.length * 0.95)] - sorted[Math.floor(sorted.length * 0.05)] };
  };
  const [before, after] = [levels(dark), levels(path)];
  expect(after.mean[1]).toBeGreaterThan(before.mean[1] * 1.08);
  expect(after.spread).toBeGreaterThan(before.spread * 1.25);
  after.mean.forEach((v, ch) => expect(Math.abs(v - shown[ch])).toBeLessThan(6));
});

test('vágások elrejtése: a vágás után közelít, a lejátszóban és a kész videóban is', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const film = join(import.meta.dirname, '../fixtures/sotet.mp4');
  await open(page, [film]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByText('Váltakozó ráközelítés')).toHaveCount(0); // vágás nélkül nincs mit elrejteni
  await page.keyboard.press('Escape');
  await step(page, 30);
  await page.keyboard.press('s');
  await step(page, 15);
  await page.keyboard.press('s');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(page.locator('.clip')).toHaveCount(2);

  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('checkbox', { name: /Váltakozó ráközelítés/ }).check();
  await expect(page.getByRole('radio', { name: 'Újrakódolás' })).toBeChecked();
  const focus = page.getByRole('button', { name: /A közelítés helye/ });
  await expect(focus).toBeVisible({ timeout: 10_000 });
  const box = (await page.locator('.focus-frame').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.75);
  await page.getByRole('button', { name: 'Videó elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 25_000 });
  const path = await collect(page, info, 'sotet-vagott.mp4');
  await page.getByRole('button', { name: 'Bezárás' }).click();

  // A lejátszóban: az első darab eredeti méretű, a második közelített, és a beállítás újratöltés után is megvan.
  const visible = page.locator('.stage video').filter({ visible: true });
  const scale = () => visible.evaluate((el) => new DOMMatrix((el as HTMLVideoElement).style.transform || undefined).a);
  await page.keyboard.press('ArrowRight');
  await expect.poll(scale).toBeCloseTo(1.15);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await expect.poll(scale).toBe(1);
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Váltakozó ráközelítés/ })).toBeChecked();

  // A kész videó kockái ahhoz hasonlítanak, amit az ffmpeg vág ki ugyanonnan.
  const crop = 'crop=trunc(iw/1.15):trunc(ih/1.15):(iw-ow)*0.25:(ih-oh)*0.75,scale=480:270,';
  const likeness = (outFrame: number, sourceFrame: number, filter: string) => {
    const graph = `[0:v]select=eq(n\\,${outFrame}),setpts=0[a];[1:v]select=eq(n\\,${sourceFrame}),${filter}setpts=0[b];[a][b]psnr`;
    const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', path, '-i', film, '-filter_complex', graph, '-f', 'null', '-'], { encoding: 'utf8' });
    return Number(/PSNR.*average:([\d.]+)/.exec(stderr)![1]);
  };
  expect(likeness(10, 10, '')).toBeGreaterThan(30);
  expect(likeness(40, 55, crop)).toBeGreaterThan(30);
  expect(likeness(40, 55, '')).toBeLessThan(likeness(40, 55, crop) - 5);
});

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();
/** Csúszka állítása pontos értékre, ahogy a felhasználó húzná. */
const slide = (page: Page, name: string, value: number) => page.getByRole('slider', { name }).fill(String(value));

test('Shorts: álló videó a kért részből, a kért helyről', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  await open(page, [film]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await slide(page, 'Hely a videóban', 5);
  await page.getByRole('button', { name: 'Innen induljon' }).click();
  await slide(page, 'Hely a videóban', 7);
  await page.getByRole('button', { name: 'Eddig tartson' }).click();
  await expect(page.locator('.range')).toContainText('2 mp');
  await slide(page, 'Keret helye', 0.4);
  await page.getByRole('button', { name: 'Shorts elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 25_000 });
  const path = await collect(page, info, 'minta-shorts.mp4');
  const result = await inspect(path);
  expect(result.height).toBe(1280);
  expect(result.count).toBe(60);
  expect(result.audioDuration!).toBeCloseTo(2, 1);

  const likeness = (x: number) => {
    const graph = `[0:v]select=eq(n\\,15),setpts=0,scale=360:640[a];[1:v]select=eq(n\\,165),crop=405:720:${x}:0,scale=360:640,setpts=0[b];[a][b]psnr`;
    const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', path, '-i', film, '-filter_complex', graph, '-f', 'null', '-'], { encoding: 'utf8' });
    return Number(/PSNR.*average:([\d.]+)/.exec(stderr)![1]);
  };
  const wanted = 0.4 * 1280 - 405 / 2;
  expect(likeness(wanted)).toBeGreaterThan(28);
  expect(likeness(wanted + 60)).toBeLessThan(likeness(wanted) - 4);
});

test('bélyegkép: teljes felbontású JPEG, felirattal', async ({ page }, info) => {
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Bélyegkép');
  await slide(page, 'Hely a videóban', 6);
  await page.getByRole('textbox', { name: 'Felirat' }).fill('Őszi túra a Balatonnál');
  await page.getByRole('checkbox', { name: /Élénkebb kép/ }).check();
  await expect(page.locator('.cover')).toHaveCSS('visibility', 'visible', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Bélyegkép elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a bélyegkép' })).toBeVisible({ timeout: 15_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Letöltés' }).click()]);
  expect(download.suggestedFilename()).toBe('minta-belyegkep.jpg');
  const path = info.outputPath('kep.jpg');
  await download.saveAs(path);
  const bytes = readFileSync(path);
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  expect(bytes.length).toBeLessThan(2_000_000);
  const size = await page.locator('img.result').evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight]);
  expect(size).toEqual([1280, 720]);
  await page.getByRole('button', { name: 'Mást is mentek' }).click();
  await expect(page.getByRole('tab', { name: 'Videó' })).toBeVisible();
});

test('fejezetek: hozzáadás, elnevezés, ellenőrzés, és újratöltés után is megvannak', async ({ page }) => {
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Leírás');
  await expect(page.getByRole('textbox', { name: 'A kész leírás' })).toHaveValue(''); // egyetlen fejezetnek nincs értelme
  for (const [at, title] of [[8, 'Bringázás'], [4, 'Vitorlás']] as const) {
    await slide(page, 'Hely a videóban', at);
    await page.getByRole('button', { name: /Új fejezet itt/ }).click();
    await page.keyboard.type(title);
  }
  const list = page.getByRole('textbox', { name: 'A kész leírás' });
  await expect(list).toHaveValue('0:00 Bevezető\n0:04 Vitorlás\n0:08 Bringázás');
  await expect(page.getByRole('dialog')).toContainText('legalább 10 másodperc');
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Leírás');
  await expect(list).toHaveValue('0:00 Bevezető\n0:04 Vitorlás\n0:08 Bringázás');
  await page.getByRole('button', { name: '0:04 fejezet törlése' }).click();
  await expect(list).toHaveValue('0:00 Bevezető\n0:08 Bringázás');
});

const intro = join(import.meta.dirname, '../fixtures/intro.mp4');

test('állandó intró és outró: más formátummal is gyorsan menthető, a felvétel érintetlen marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  await open(page, [film]);
  await useTool(page, 'Intró és outró');
  for (const name of ['Intró', 'Outró']) {
    const box = page.getByRole('region', { name });
    await page.getByTestId(`${name}-input`).setInputFiles(intro);
    await expect(box).toContainText('0:01,2');
    await box.getByRole('button', { name: 'Beteszem' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await useTool(page, 'Intró és outró');
    await expect(box.getByRole('button', { name: 'Már benne van' })).toBeDisabled();
  }
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await expect(page.locator('.clip')).toHaveCount(3);

  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Gyors' })).toBeChecked({ timeout: 15_000 });
  await expect(page.getByRole('dialog')).toContainText('A vágások képkockára pontosak.');
  await page.keyboard.press('Escape');
  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  const result = await inspect(path);
  expect(result.count).toBe(30 + 360 + 30);
  expect(result.height).toBe(720);
  expect(result.duration).toBeCloseTo(14.4, 1);
  expect(result.audioDuration!).toBeCloseTo(14.4, 1);

  const md5 = (file: string, filter: string) => execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-map', '0:v', '-vf', filter, '-fps_mode', 'passthrough', '-f', 'framemd5', '-'], { encoding: 'utf8' })
    .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop()!.trim());
  const original = md5(film, 'null');
  expect(md5(path, "select='between(n,30,389)'")).toEqual(original);

  // Az intró arányosan, fekete sávokkal, a felvétel színrendszerébe átszámolva.
  const likeness = (outFrame: number, frame: number, matrix: string) => {
    const graph = `[0:v]select=eq(n\\,${outFrame}),setpts=0[a];[1:v]select=eq(n\\,${frame}),scale=960:720:in_color_matrix=bt709:out_color_matrix=${matrix},pad=1280:720:160:0,setpts=0[b];[a][b]psnr`;
    const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', path, '-i', intro, '-filter_complex', graph, '-f', 'null', '-'], { encoding: 'utf8' });
    return Number(/PSNR.*average:([\d.]+)/.exec(stderr)![1]);
  };
  for (const [outFrame, frame] of [[10, 10], [400, 10]]) {
    expect(likeness(outFrame, frame, 'bt601')).toBeGreaterThan(32);
    expect(likeness(outFrame, frame, 'bt601')).toBeGreaterThan(likeness(outFrame, frame, 'bt709') + 3);
  }
});

test('az állandó intró új videónál magától bekerül, és ki is kapcsolható', async ({ page }) => {
  await open(page, [talk]);
  await useTool(page, 'Intró és outró');
  await page.getByRole('region', { name: 'Outró' }).getByRole('button', { name: 'A mostani darabból' }).click();
  await expect(page.getByRole('region', { name: 'Outró' })).toContainText('0:14,');
  await page.getByTestId('Intró-input').setInputFiles(intro);
  await expect(page.getByRole('region', { name: 'Intró' })).toContainText('0:01,2');
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await expect(page.locator('.clip')).toHaveCount(1); // a mostani vágáshoz nem nyúl magától

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([talk]);
  await expect(page.locator('.clip')).toHaveCount(3);
  // A csendkereső csak a felvételben keres: az outró ugyanaz a beszéd, de abból nem vág ki semmit.
  await useTool(page, 'Csendek');
  await expect(page.getByRole('dialog')).toContainText('2 szünetet veszek ki', { timeout: 15_000 });
  await page.keyboard.press('Escape');
  // Újabb felvétel az outró elé kerül.
  await page.getByTestId('file-input').setInputFiles([video]);
  await expect(page.locator('.clip')).toHaveCount(4);
  await expect(page.locator('.clip').last()).toContainText('Outró');

  await useTool(page, 'Intró és outró');
  for (const name of ['Intró', 'Outró']) await page.getByRole('region', { name }).getByRole('checkbox').uncheck();
  await expect(page.getByRole('region', { name: 'Outró' }).getByRole('checkbox')).not.toBeChecked();
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([talk]);
  await expect(page.locator('.clip')).toHaveCount(1);
});

for (const mode of ['Gyors', 'Újrakódolás'] as const) {
  test(`gyorsítás (${mode}): csak a kijelölt darab megy gyorsabban, és minden kocka a helyén van`, async ({ page }, info) => {
    test.skip(!hasFfmpeg);
    await open(page);
    await step(page, 20);
    await page.keyboard.press('s');
    await step(page, 60);
    await page.keyboard.press('s');
    await page.keyboard.press('ArrowLeft');
    await useTool(page, 'Sebesség');
    await page.getByRole('button', { name: '4×' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('0:02,0');
    await expect(dialog).toContainText('0:00,5');
    await expect(dialog).toContainText('néma lesz');
    await page.getByRole('button', { name: 'Gyorsítom' }).click();
    await expect(page.locator('.time span')).toHaveText(/0:01,8/);

    const path = await save(page, info, mode);
    const got = frames(path);
    const wanted = [...range(0, 20), ...range(0, 15).map((i) => 20 + 4 * i), ...range(80, 100)];
    expect(got).toHaveLength(wanted.length);
    got.forEach((f, i) => expect(Math.abs(f - wanted[i])).toBeLessThanOrEqual(1));
    const result = await inspect(path);
    expect(result.duration).toBeCloseTo(55 / 30, 2);
    expect(result.audioDuration!).toBeCloseTo(55 / 30, 1);

    await page.getByRole('button', { name: 'Bezárás' }).click();
    await page.getByRole('button', { name: 'Visszavonás' }).click();
    await expect(page.locator('.time span')).toHaveText(/0:03,3/);
  });
}

test('gyorsítás 2×: a lejátszó is gyorsít, és a beszéd a képpel együtt marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [talk]);
  await useTool(page, 'Sebesség');
  await page.getByRole('button', { name: '2×' }).click();
  await expect(page.getByRole('dialog')).toContainText('hangmagassága megmarad');
  await page.getByRole('button', { name: 'Gyorsítom' }).click();
  await expect(page.locator('.time span')).toHaveText(/0:07,2/);
  await expect(page.locator('.clip-speed')).toHaveText('2×');
  const rates = await page.locator('.stage video').evaluateAll((all) => all.map((el) => (el as HTMLVideoElement).playbackRate));
  expect(rates).toContain(2);
  await page.getByRole('button', { name: 'Lejátszás' }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Szünet' }).click();
  const reached = Number((await page.locator('.time strong').innerText()).replace('0:', '').replace(',', '.'));
  expect(reached).toBeGreaterThan(0.8);
  expect(reached).toBeLessThan(2.2);

  // Az ffmpeg saját gyorsításához hasonlítva: a hangerő menete ugyanott emelkedik és esik.
  const path = await save(page, info, 'Gyors', 'beszed-zajos-vagott.mp4');
  const reference = info.outputPath('ffmpeg.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', talk, '-vn', '-af', 'atempo=2', reference]);
  const outline = (x: Float32Array) => Array.from({ length: Math.floor(x.length / 480) }, (_, i) =>
    Math.log10(1e-6 + x.subarray(i * 480, (i + 1) * 480).reduce((s, v) => s + v * v, 0)));
  const [a, b] = [outline(sound(path)), outline(sound(reference))];
  const alike = (lag: number) => {
    const pairs = a.slice(20, 700).map((v, i) => [v, b[i + 20 + lag]]);
    const mean = (k: number) => pairs.reduce((s, p) => s + p[k], 0) / pairs.length;
    const [ma, mb] = [mean(0), mean(1)];
    const sum = (f: (p: number[]) => number) => pairs.reduce((s, p) => s + f(p), 0);
    return sum(([x, y]) => (x - ma) * (y - mb)) / Math.sqrt(sum(([x]) => (x - ma) ** 2) * sum(([, y]) => (y - mb) ** 2));
  };
  const best = range(-10, 11).reduce((top, lag) => (alike(lag) > alike(top) ? lag : top), 0);
  expect(Math.abs(best)).toBeLessThanOrEqual(3); // 30 ms-on belül
  expect(alike(best)).toBeGreaterThan(0.9);
});

const tune = join(import.meta.dirname, '../fixtures/zene.mp3');
const openMusic = async (page: Page) => {
  await useTool(page, 'Háttérzene');
};

test('háttérzene: beszéd alatt halk, szünetben hangosabb, ismétlődik, és megmarad a projekttel', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await page.addInitScript(() => {
    const connect = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (el) {
      Object.assign(window, { song: el });
      return connect.call(this, el);
    };
  });
  await open(page, [talk]);
  await openMusic(page);
  const dialog = page.getByRole('dialog');
  await page.getByTestId('music-input').setInputFiles({ name: 'rossz.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('ez nem zene') });
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByTestId('music-input').setInputFiles(tune);
  await expect(dialog).toContainText('zene');
  await expect(dialog).toContainText('Amikor beszélsz, magától lehalkul', { timeout: 15_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);

  // A lejátszóban is szól, a videóval együtt.
  await page.getByRole('button', { name: 'Meghallgatom' }).click();
  await page.waitForTimeout(1200);
  const heard = await page.evaluate(() => {
    const { song } = window as unknown as { song: HTMLAudioElement };
    const film = [...document.querySelectorAll<HTMLVideoElement>('.stage video')].find((v) => !v.paused)!;
    return { paused: song.paused, apart: Math.abs(song.currentTime - film.currentTime) };
  });
  expect(heard.paused).toBe(false);
  expect(heard.apart).toBeLessThan(0.3);
  await dialog.getByRole('button', { name: 'Szünet' }).click();
  expect(await page.evaluate(() => (window as unknown as { song: HTMLAudioElement }).song.paused)).toBe(true);
  await page.getByRole('button', { name: 'Bezárás' }).click();

  const path = await save(page, info, 'Gyors', 'beszed-zajos-vagott.mp4');
  const samples = sound(path);
  /** A 3000 Hz-es hang szintje dB-ben az adott időpont körül. */
  const tone = (at: number, x = samples) => {
    const n = 9600;
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const window = 1 - Math.cos((2 * Math.PI * i) / n);
      re += x[Math.round(at * 48000) + i - n / 2] * window * Math.cos((2 * Math.PI * 3000 * i) / 48000);
      im += x[Math.round(at * 48000) + i - n / 2] * window * Math.sin((2 * Math.PI * 3000 * i) / 48000);
    }
    return 10 * Math.log10((re * re + im * im) / (n * n) + 1e-12);
  };
  const [spoken, pause] = [tone(1.5), tone(12.75)];
  // Szünetben 9 dB-lel hangosabb, de a videó vége előtt 1,8 mp-cel már 1,7 dB-t halkult.
  expect(Math.abs(pause - spoken - 7.3)).toBeLessThan(1);
  expect(Math.abs(tone(9.5) - spoken)).toBeLessThan(1.5); // a zene 5 mp-es, itt már másodszor ismétlődik
  expect(spoken - tone(1.5, sound(talk))).toBeGreaterThan(6); // és tényleg a zene, nem a beszéd
  expect((await inspect(path)).count).toBe((await inspect(talk)).count);

  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await openMusic(page);
  await expect(dialog).toContainText('0:05');
  await expect(page.getByRole('button', { name: 'Közepes' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Zene törlése' }).click();
  await expect(page.getByRole('button', { name: 'Zene kiválasztása' })).toBeVisible();
});

test('háttérzene néma videó alá, újrakódolással', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page);
  await useTool(page, 'Némítás');
  await openMusic(page);
  await page.getByTestId('music-input').setInputFiles(tune);
  await expect(page.getByRole('dialog')).toContainText('Amikor beszélsz');
  await page.getByRole('button', { name: 'Hangos', exact: true }).click();
  await page.getByRole('button', { name: 'Bezárás' }).click();
  const path = await save(page, info, 'Újrakódolás');
  const result = await inspect(path);
  expect(result.count).toBe(100);
  expect(result.audioDuration!).toBeCloseTo(result.duration, 1);
  const samples = sound(path);
  const loud = (from: number, to: number) => Math.sqrt(samples.subarray(from * 48000, to * 48000).reduce((s, v) => s + v * v, 0) / ((to - from) * 48000));
  expect(loud(0.5, 1.5)).toBeGreaterThan(0.05);
  expect(loud(3.1, 3.3)).toBeLessThan(loud(0.5, 1.5) / 3); // a végén elhalkul
});

const md5s = (file: string) => execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-map', '0:v', '-fps_mode', 'passthrough', '-f', 'framemd5', '-'], { encoding: 'utf8' })
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop()!.trim());
/** Két videó egy-egy kockájának hasonlósága egy téglalapban, dB. */
const alike = (a: string, frameA: number, b: string, frameB: number, crop: string) => {
  const graph = `[0:v]select=eq(n\\,${frameA}),setpts=0,crop=${crop}[a];[1:v]select=eq(n\\,${frameB}),setpts=0,crop=${crop}[b];[a][b]psnr`;
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', a, '-i', b, '-filter_complex', graph, '-f', 'null', '-'], { encoding: 'utf8' });
  const found = /PSNR.*average:([\d.]+|inf)/.exec(stderr)![1];
  return found === 'inf' ? 100 : Number(found);
};

test('cím a képen: a lejátszóban és mindkét mentésben, a videó többi része érintetlen', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  await open(page, [film]);
  await step(page, 60);
  await useTool(page, 'Cím');
  await expect(page.getByRole('button', { name: /Beteszem ide/ })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Szöveg' }).fill('Szőke Ágnes');
  await page.getByRole('textbox', { name: 'Második sor' }).fill('túravezető');
  await page.getByRole('button', { name: '3 mp' }).click();
  await page.getByRole('button', { name: 'Beteszem ide: 0:02,0' }).click();
  const chip = page.getByRole('button', { name: 'Cím módosítása: Szőke Ágnes' });
  await expect(chip).toBeVisible();
  const inked = () => page.locator('.stage .titles').evaluate((el: HTMLCanvasElement) =>
    el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data.filter((v, i) => i % 4 === 3 && v > 200).length);
  expect(await inked()).toBe(0);
  await step(page, 20);
  await expect.poll(inked).toBeGreaterThan(500);

  const fast = info.outputPath('gyors.mp4');
  writeFileSync(fast, readFileSync(await save(page, info, 'Gyors', 'minta-vagott.mp4')));
  await page.getByRole('button', { name: 'Bezárás' }).click();
  const precise = await save(page, info, 'Újrakódolás', 'minta-vagott.mp4');

  const [original, got] = [md5s(film), md5s(fast)];
  expect(got).toHaveLength(original.length);
  expect(got.slice(0, 58)).toEqual(original.slice(0, 58));
  expect(got.filter((h, i) => h === original[i]).length).toBeGreaterThan(original.length - 90 - 75); // 3 mp cím, és legfeljebb egy kulcskockányi rész
  const [text, rest] = ['520:130:70:530', '1280:480:0:0'];
  for (const frame of [80, 120]) {
    expect(alike(fast, frame, film, frame, rest)).toBeGreaterThan(40);
    expect(alike(fast, frame, film, frame, text)).toBeLessThan(18);
    expect(alike(fast, frame, precise, frame, text)).toBeGreaterThan(28);
  }
  // A színes csík a névtábla bal szélén: #ff5a36.
  const pixel = [...execFileSync('ffmpeg', ['-v', 'error', '-i', fast, '-vf', 'select=eq(n\\,100),crop=2:2:80:600', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])].slice(0, 3);
  [255, 90, 54].forEach((v, i) => expect(Math.abs(pixel[i] - v)).toBeLessThan(14));

  // Szerkesztés, törlés, és újratöltés után is megvan.
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await chip.click();
  await page.getByRole('button', { name: 'Nagy cím' }).click();
  await page.getByRole('textbox', { name: 'Szöveg' }).fill('Balaton');
  await page.getByRole('button', { name: 'Kész' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await page.getByRole('button', { name: 'Cím módosítása: Balaton' }).click();
  await expect(page.getByRole('button', { name: 'Nagy cím' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Törlés' }).last().click();
  await expect(page.getByRole('button', { name: /Cím módosítása/ })).toHaveCount(0);
  // A törlés és a szerkesztés is visszavonható.
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  await expect(page.getByRole('button', { name: 'Cím módosítása: Balaton' })).toBeVisible();
  await page.getByRole('button', { name: 'Mégis' }).click();
  await expect(page.getByRole('button', { name: /Cím módosítása/ })).toHaveCount(0);
});

/** A valódi beszédfelismerő 660 MB: a tesztekben a munkaszál helyett kész szavak jönnek, minden más valódi. */
const fakeSpeech = (page: Page, words: { text: string; from: number; to: number; sure: number; hum?: boolean }[]) => page.addInitScript((spoken) => {
  const Real = window.Worker;
  window.Worker = class extends Real {
    postMessage(message: unknown, ...rest: []) {
      const { type } = message as { type?: string };
      const answer = (after: number, data: unknown) => setTimeout(() => this.onmessage?.(new MessageEvent('message', { data })), after);
      if (type === 'download') {
        answer(50, { type: 'step', ratio: 0.5 });
        answer(2500, { type: 'downloaded' });
      } else if (type === 'transcribe') {
        // Két részletben, mint a valódi.
        const total = (message as { sound: { outStart: number; end: number; start: number }[] }).sound.reduce((end, x) => Math.max(end, x.outStart + x.end - x.start), 0);
        const half = spoken.find((w) => w.from > total / 2)?.from ?? total;
        answer(600, { type: 'part', words: spoken.filter((w) => w.from < half), from: 0, to: half, total });
        answer(1200, { type: 'part', words: spoken.filter((w) => w.from >= half), from: half, to: total, total });
        answer(1250, { type: 'done' });
      } else if (type === 'translate') {
        // A fordító is letöltendő (118 MB), ezért itt minden mondat elé egy jel kerül.
        const { sentences, pair } = message as { sentences: string[]; pair: string };
        sentences.forEach((text, index) => answer(100 * (index + 1), { type: 'sentence', index, text: `${pair === 'en-de' ? 'DE' : 'EN'} ${text}` }));
        answer(100 * (sentences.length + 1), { type: 'done' });
      } else if (type === 'say') {
        // A felolvasó helyett mondatonként egyre magasabb hang, amilyen hosszú a szöveg.
        const { index, text } = message as { index: number; text: string };
        answer(100, { type: 'said', index, sound: Float32Array.from({ length: text.length * 1200 }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 400 * (index + 1) * i) / 24_000)) });
      } else {
        super.postMessage(message, ...rest);
      }
    }
  };
}, words);

test('Shorts felirata: javítás után a képre kerül, és megmarad a projekttel', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await fakeSpeech(page, [{ text: 'Szép', from: 0.5, to: 0.9, sure: 1 }, { text: 'napot.', from: 1, to: 1.5, sure: 1 }, { text: 'mindenkinet', from: 1.5, to: 2.3, sure: 0.5 }]);
  await open(page, [join(import.meta.dirname, '../fixtures/sotet.mp4')]); // sötét kép: a fehér felirat egyértelműen kimérhető
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  if (info.project.name === 'telefon') {
    await expect(page.getByRole('dialog')).toContainText('felirat csak gépen készíthető');
    return;
  }
  await slide(page, 'Hely a videóban', 0.2);
  await page.getByRole('button', { name: 'Innen induljon' }).click();
  const box = page.getByRole('region', { name: 'Felirat' });
  // Nincs letöltve: a gomb nem él, a letöltés innen indítható, és az ablakot bezárva is halad tovább.
  const start = box.getByRole('button', { name: 'Felirat készítése' });
  await expect(start).toBeDisabled();
  await expect(box).toContainText('Ehhez előbb le kell tölteni a beszédfelismerőt');
  await box.getByRole('button', { name: 'Letöltöm' }).click();
  await expect(box).toContainText('330 MB / 660 MB');
  await page.keyboard.press('Escape');
  await expect(page.getByTitle('Beszédfelismerő letöltése')).toHaveText('50%');
  await page.getByTitle('Beszédfelismerő letöltése').click();
  await expect(page.getByRole('heading', { name: 'Vágás szövegből' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await expect(start).toBeEnabled({ timeout: 10_000 });
  await slide(page, 'Hely a videóban', 0.2);
  await page.getByRole('button', { name: 'Innen induljon' }).click();
  await start.click();
  await expect(page.getByRole('button', { name: 'Shorts elkészítése' })).toBeDisabled();
  await expect(box).toContainText('1 sort sárgával megjelöltem');
  await box.getByRole('textbox', { name: 'Felirat 0:01,7, ellenőrizd' }).fill('mindenkinek');
  await expect(box.locator('.unsure')).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Hely a videóban' })).toHaveValue(/^1\.7/);
  await box.getByRole('checkbox', { name: 'Az épp kimondott szó kiemelése' }).check();
  await expect(box.getByRole('button', { name: 'Sárga' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Shorts elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 25_000 });
  const path = await collect(page, info, 'sotet-shorts.mp4');
  /** Hány fehér és sárga képpont van a felirat sávjának bal és jobb felén. */
  const letters = (frame: number) => {
    const rgb = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `select=eq(n\\,${frame}),crop=720:140:0:700`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
    const count = { white: [0, 0], yellow: [0, 0] };
    for (let i = 0; i < rgb.length; i += 3) {
      const side = (i / 3) % 720 < 360 ? 0 : 1;
      if (rgb[i] > 225 && rgb[i + 1] > 170) count[rgb[i + 2] > 225 ? 'white' : rgb[i + 2] < 120 ? 'yellow' : 'white'][side] += rgb[i + 2] > 225 || rgb[i + 2] < 120 ? 1 : 0;
    }
    return count;
  };
  const [before, first, second, next] = [8, 15, 30, 60].map(letters);
  expect(Math.max(...before.white, ...before.yellow)).toBeLessThan(50);
  // „Szép” a sor bal szélén, aztán „napot.” a maradékán: mindig az épp kimondott szó sárga.
  expect(first.yellow[0]).toBeGreaterThan(600);
  expect(first.yellow[1]).toBeLessThan(50);
  expect(first.white[1]).toBeGreaterThan(600);
  expect(second.yellow[1]).toBeGreaterThan(600);
  expect(second.white[0]).toBeGreaterThan(600);
  // „mindenkinek”: egyetlen szó, végig kiemelve.
  expect(Math.min(...next.yellow)).toBeGreaterThan(600);
  expect(Math.max(...next.white)).toBeLessThan(50);

  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await expect(box.getByRole('textbox')).toHaveCount(2);
  await expect(box.getByRole('textbox').last()).toHaveValue('mindenkinek');
  await box.getByRole('button', { name: 'Felirat törlése' }).click();
  await expect(box.getByRole('button', { name: 'Felirat készítése' })).toBeVisible();
});

/** Egy kocka átlagszíne egy téglalapban. */
const colorAt = (path: string, frame: number, crop: string) =>
  [...execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `select=eq(n\\,${frame}),crop=${crop},scale=1:1:flags=area`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])].slice(0, 3);

test('bevágókép: videó teljes képen és fotó a sarokban, mindkét mentésben a helyén', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  const photo = info.outputPath('zold.png');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0x20c040:s=400x400', '-frames:v', '1', photo]);
  await open(page, [film]);
  const add = async (file: string) => {
    // Gépen a rendszer fájlválasztója nyílna meg; a fájlt mindkét nézetben a rejtett mezőn adjuk át.
    await page.getByTestId('insert-input').setInputFiles({ name: basename(file), mimeType: file.endsWith('png') ? 'image/png' : 'video/mp4', buffer: readFileSync(file) });
  };
  await step(page, 60);
  await add(intro);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Videó a videón');
  await page.getByRole('checkbox', { name: /A hangja is szóljon/ }).check();
  await page.getByRole('button', { name: 'Beteszem ide: 0:02,0' }).click();
  await expect(page.getByRole('button', { name: 'Bevágás módosítása: intro' })).toBeVisible();
  await step(page, 75); // 4,5 mp
  await add(photo);
  await page.getByRole('button', { name: 'Sarokban' }).click();
  await page.getByRole('button', { name: 'Bal fent' }).click();
  await page.getByRole('button', { name: '3 mp' }).click();
  await page.getByRole('button', { name: /Beteszem ide/ }).click();

  // A lejátszóban is ott van a zöld kép.
  await step(page, 5);
  const shown = () => page.locator('.stage .titles').evaluate((el: HTMLCanvasElement) => [...el.getContext('2d')!.getImageData(el.width * 0.08, el.height * 0.15, 1, 1).data]);
  await expect.poll(async () => { const [r, g, b] = await shown(); return g - Math.max(r, b); }).toBeGreaterThan(80);

  const fast = info.outputPath('gyors.mp4');
  writeFileSync(fast, readFileSync(await save(page, info, 'Gyors', 'minta-vagott.mp4')));
  await page.getByRole('button', { name: 'Bezárás' }).click();
  const precise = await save(page, info, 'Újrakódolás', 'minta-vagott.mp4');

  const [original, got] = [md5s(film), md5s(fast)];
  expect(got).toHaveLength(original.length);
  expect(got.slice(0, 58)).toEqual(original.slice(0, 58));
  expect(got.slice(300)).toEqual(original.slice(300));

  // A bevágott videó kitölti a képet: ugyanaz, mint amit az ffmpeg vág ki belőle.
  const reference = info.outputPath('minta-kep.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', intro, '-an', '-vf', 'scale=1280:960:in_color_matrix=bt709:out_color_matrix=bt601,crop=1280:720', '-c:v', 'libx264', '-crf', '8', reference]);
  for (const path of [fast, precise]) {
    expect(alike(path, 75, reference, 12, '1280:720:0:0')).toBeGreaterThan(path === fast ? 27 : 20);
    expect(alike(path, 50, film, 50, '1280:720:0:0')).toBeGreaterThan(30);
    expect(alike(path, 110, film, 110, '1280:720:0:0')).toBeGreaterThan(30); // 1,2 mp után vége
    const [r, g, b] = colorAt(path, 170, '100:100:120:120');
    expect(Math.abs(r - 32) + Math.abs(g - 192) + Math.abs(b - 64)).toBeLessThan(30);
  }
  expect(alike(fast, 170, film, 170, '700:600:560:100')).toBeGreaterThan(40); // a fotó mellett érintetlen

  // A bevágott videó 440 Hz-es hangja csak alatta szól.
  const samples = sound(fast);
  const tone = (at: number) => {
    let [re, im] = [0, 0];
    for (let i = 0; i < 9600; i++) {
      re += samples[Math.round(at * 48000) + i] * Math.cos((2 * Math.PI * 440 * i) / 48000);
      im += samples[Math.round(at * 48000) + i] * Math.sin((2 * Math.PI * 440 * i) / 48000);
    }
    return Math.hypot(re, im) / 4800;
  };
  expect(tone(2.5)).toBeGreaterThan(0.05);
  expect(tone(2.5)).toBeGreaterThan(8 * Math.max(tone(1.2), tone(3.6)));

  // Újratöltés után is megvan, és a törlés visszavonható.
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  const mark = page.getByRole('button', { name: 'Bevágás módosítása: zold' });
  await mark.click();
  await expect(page.getByRole('button', { name: 'Bal fent' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Törlés' }).last().click();
  await expect(mark).toHaveCount(0);
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  await expect(mark).toBeVisible();
});

test('kitakarás: a pontok között mozog, mellette a kép érintetlen, és a bélyegképen is ott van', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  await open(page, [film]);
  await useTool(page, 'Kitakarás');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Más, kézzel' }).click();
  const stage = dialog.locator('.mini-stage');
  const tap = async (x: number, y: number) => {
    // Szándékosan nem görgetünk oda: a képnek a gombok használata után is elérhetőnek kell lennie.
    // Az ablak beúszik: mozgás közben mérve a koppintás máshová érne.
    await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    const box = (await stage.boundingBox())!;
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  };
  await slide(page, 'Hely a videóban', 8.5);
  await tap(0.3, 0.5);
  await page.getByRole('button', { name: 'Innen induljon' }).click();
  await slide(page, 'Hely a videóban', 10.5);
  await tap(0.7, 0.5);
  await page.getByRole('button', { name: 'Eddig tartson' }).click();
  await expect(dialog).toContainText('Eddig 2 pont');
  await page.getByRole('button', { name: 'Szögletes (rendszám)' }).click();
  await page.getByRole('button', { name: 'Feketén' }).click();
  await slide(page, 'Méret', 0.2);
  await expect(stage.locator('.covers div')).toHaveCount(1);
  await page.getByRole('button', { name: 'Kész' }).click();
  await expect(page.getByRole('button', { name: 'Kitakarás módosítása: Kitakarás' })).toBeVisible();

  const fast = info.outputPath('gyors.mp4');
  writeFileSync(fast, readFileSync(await save(page, info, 'Gyors', 'minta-vagott.mp4')));
  await page.getByRole('button', { name: 'Bezárás' }).click();
  const precise = await save(page, info, 'Újrakódolás', 'minta-vagott.mp4');
  const [original, got] = [md5s(film), md5s(fast)];
  expect(got).toHaveLength(original.length);
  expect(got.slice(0, 240)).toEqual(original.slice(0, 240)); // a 240. kulcskockától kódol újra
  for (const path of [fast, precise]) {
    // 256×128-as fekete téglalap; 9 mp-nél negyedúton (x = 0,4), 10 mp-nél háromnegyedúton (x = 0,6) jár.
    for (const [frame, x] of [[270, 0.4], [300, 0.6]]) {
      const center = Math.round(x * 1280);
      for (const [dx, dy] of [[-120, -58], [108, -58], [-120, 46], [0, 0]]) {
        expect(Math.max(...colorAt(path, frame, `12:12:${center + dx}:${360 + dy}`))).toBeLessThan(25);
      }
      for (const dx of [-160, 148]) expect(Math.max(...colorAt(path, frame, `12:12:${center + dx}:360`))).toBeGreaterThan(40);
    }
  }
  expect(alike(fast, 285, film, 285, '1280:270:0:0')).toBeGreaterThan(42);

  await page.getByRole('button', { name: 'Mást is mentek' }).click();
  await tab(page, 'Bélyegkép');
  await slide(page, 'Hely a videóban', 9);
  await page.getByRole('button', { name: 'Bélyegkép elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a bélyegkép' })).toBeVisible({ timeout: 15_000 });
  const dark = await page.locator('img.result').evaluate((el: HTMLImageElement) => {
    const context = new OffscreenCanvas(1280, 720).getContext('2d')!;
    context.drawImage(el, 0, 0);
    return [512, 800].map((x) => Math.max(...context.getImageData(x, 360, 1, 1).data.slice(0, 3)));
  });
  expect(dark[0]).toBeLessThan(25);
  expect(dark[1]).toBeGreaterThan(40);
});

test('Shorts mozgó kerettel: a megadott pontok között úszik', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  await open(page, [film]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await slide(page, 'Hely a videóban', 5);
  await page.getByRole('button', { name: 'Innen induljon' }).click();
  await slide(page, 'Keret helye', 0.3);
  await page.getByRole('button', { name: 'Pontokon át' }).click();
  await slide(page, 'Hely a videóban', 7);
  await slide(page, 'Keret helye', 0.7);
  await page.getByRole('button', { name: 'Eddig tartson' }).click();
  await expect(page.getByRole('dialog')).toContainText('Eddig 2 pont');
  await page.getByRole('button', { name: 'Shorts elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 25_000 });
  const path = await collect(page, info, 'minta-shorts.mp4');
  const likeness = (out: number, x: number) => {
    const graph = `[0:v]select=eq(n\\,${out}),setpts=0,scale=360:640[a];[1:v]select=eq(n\\,${150 + out}),crop=405:720:${Math.round(x * 1280 - 202.5)}:0,scale=360:640,setpts=0[b];[a][b]psnr`;
    const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', path, '-i', film, '-filter_complex', graph, '-f', 'null', '-'], { encoding: 'utf8' });
    return Number(/PSNR.*average:([\d.]+)/.exec(stderr)![1]);
  };
  for (const [frame, x] of [[1, 0.3], [30, 0.5], [58, 0.7]]) {
    expect(likeness(frame, x)).toBeGreaterThan(26);
    expect(likeness(frame, x + 0.06)).toBeLessThan(likeness(frame, x));
  }
});

test('átúszás és lassítás: kockánként a várt keverék, mindkét mentésben', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  await open(page);
  await step(page, 40);
  await page.keyboard.press('s');
  await step(page, 20);
  await page.keyboard.press('s');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(page.locator('.clip')).toHaveCount(2); // 0–40. és 60–100. kocka
  await useTool(page, 'Átmenet');
  await page.getByRole('button', { name: 'Kész' }).click();
  await expect(page.getByRole('button', { name: 'Átmenet módosítása a 2. darab előtt' })).toBeVisible();
  await expect(page.locator('.time span')).toHaveText(/0:02,6/); // a hossz nem változott

  // 0,5 mp-es átúszás a 40. kockánál: a két jelenet aránya kockánként.
  const expected = range(0, 80).map((i) => {
    const own = i < 40 ? i : i + 20;
    const away = Math.abs(i / 30 - 40 / 30);
    if (away >= 0.25) return own;
    const other = i < 40 ? i + 20 : i;
    const alpha = 0.5 * (1 - away / 0.25);
    return own * (1 - alpha) + other * alpha;
  });
  const fast = info.outputPath('gyors.mp4');
  writeFileSync(fast, readFileSync(await save(page, info, 'Gyors')));
  await page.getByRole('button', { name: 'Bezárás' }).click();
  for (const path of [fast, await save(page, info, 'Újrakódolás')]) {
    const got = frames(path);
    expect(got).toHaveLength(80);
    got.forEach((f, i) => expect(Math.abs(f - expected[i])).toBeLessThanOrEqual(2));
  }
  await page.getByRole('button', { name: 'Bezárás' }).click();

  // A második darab lassítva: kétszer olyan hosszú, és minden kockája megvan.
  await step(page, 5);
  await useTool(page, 'Sebesség');
  await page.getByRole('button', { name: '0,5×' }).click();
  await expect(page.getByRole('dialog')).toContainText('Lassítva a darab néma');
  await page.getByRole('button', { name: 'Lassítom' }).click();
  await expect(page.locator('.time span')).toHaveText(/0:0[34],[09]/);
  const slow = await inspect(await save(page, info, 'Gyors'));
  expect(slow.duration).toBeCloseTo(4, 1);
  expect(slow.audioDuration!).toBeCloseTo(4, 1);
});

test('logó: végig a sarokban van, és elmondja, miért lassabb a mentés', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const logo = info.outputPath('logo.png');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0xe02020:s=200x200', '-frames:v', '1', logo]);
  await open(page, [join(import.meta.dirname, '../fixtures/sotet.mp4')]);
  await useTool(page, 'Logó');
  await page.getByTestId('logo-input').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: readFileSync(logo) });
  await page.getByRole('button', { name: 'Jobb lent' }).click();
  await slide(page, 'Erősség', 1);
  await page.getByRole('button', { name: 'Kész' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Gyors' })).toBeDisabled();
  await expect(page.getByRole('dialog')).toContainText('a logóhoz minden képkockát újra kell kódolni');
  await page.keyboard.press('Escape');
  const path = await save(page, info, 'Újrakódolás', 'sotet-vagott.mp4');
  for (const frame of [0, 45, 89]) {
    // 480×270-es kép, 43 képpontos logó a jobb alsó sarokban, 12 képpont margóval.
    const [r, g, b] = colorAt(path, frame, '24:24:434:224');
    expect(r).toBeGreaterThan(190);
    expect(Math.max(g, b)).toBeLessThan(70);
    expect(colorAt(path, frame, '24:24:380:224')[0]).toBeLessThan(120);
  }
});

/** Egy tiszta hang erőssége a kész hangban, `at` körül 0,1 mp-en. */
const pitch = (x: Float32Array, hz: number, at: number) => {
  const n = 4800;
  let [re, im] = [0, 0];
  for (let i = 0; i < n; i++) {
    const v = (x[Math.round(at * 48000) - n / 2 + i] ?? 0) * (1 - Math.cos((2 * Math.PI * i) / n));
    re += v * Math.cos((2 * Math.PI * hz * i) / 48000);
    im += v * Math.sin((2 * Math.PI * hz * i) / 48000);
  }
  return (2 * Math.hypot(re, im)) / n;
};

test('hangeffekt és külön mikrofon: a helyén szól, és a két hang egymáshoz van igazítva', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  // „Diktafon”: ugyanaz a beszéd 2,345 mp-cel később, más hangszínnel, zajjal, és egy 3000 Hz-es jellel, amiről felismerhető.
  const external = info.outputPath('diktafon.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', talk, '-f', 'lavfi', '-i', 'anoisesrc=a=0.01:r=44100:d=18', '-f', 'lavfi', '-i', 'sine=f=3000:r=44100:d=18',
    '-filter_complex', '[0:a]adelay=2345:all=1,highpass=f=200,volume=1.6[a];[2]volume=0.15[t];[a][1][t]amix=inputs=3:normalize=0', '-ar', '44100', '-ac', '1', external]);
  await open(page, [talk]);
  await useTool(page, 'Külön mikrofon');
  await page.getByTestId('mic-input').setInputFiles({ name: 'zene.wav', mimeType: 'audio/wav', buffer: execFileSync('ffmpeg', ['-v', 'error', '-i', tune, '-f', 'wav', '-']) });
  await expect(page.getByRole('alert')).toContainText('Nem találtam egyezést', { timeout: 15_000 });
  await page.getByTestId('mic-input').setInputFiles({ name: 'diktafon.wav', mimeType: 'audio/wav', buffer: readFileSync(external) });
  await expect(page.getByRole('dialog')).toContainText('A két hang összeillik', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Kész' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0); // amíg nyitva van, a billentyűk nem az idősávnak szólnak
  await step(page, 90);
  await useTool(page, 'Hangeffekt');
  await page.getByRole('button', { name: 'Csengő' }).click();
  await page.getByRole('button', { name: 'Beteszem ide: 0:03,0' }).click();
  await expect(page.getByRole('button', { name: 'Hang módosítása: Csengő' })).toBeVisible();

  const path = await save(page, info, 'Gyors', 'beszed-zajos-vagott.mp4');
  const samples = sound(path);
  expect((await inspect(path)).count).toBe((await inspect(talk)).count);
  expect(pitch(samples, 3000, 7)).toBeGreaterThan(0.01); // a külső hang szól
  expect(Math.abs(offset(sound(talk), samples))).toBeLessThanOrEqual(240); // 5 ms-on belül az eredeti helyén
  expect(pitch(samples, 1318.5, 3.15)).toBeGreaterThan(0.08);
  expect(pitch(samples, 1318.5, 2.9)).toBeLessThan(0.02);

  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.getByRole('button', { name: 'Hang módosítása: Csengő' }).click();
  await page.getByRole('button', { name: 'Törlés' }).last().click();
  await expect(page.getByRole('button', { name: /Hang módosítása/ })).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await useTool(page, 'Külön mikrofon');
  await page.getByRole('button', { name: 'Eredeti hang' }).click();
  expect(pitch(sound(await save(page, info, 'Gyors', 'beszed-zajos-vagott.mp4')), 3000, 7)).toBeLessThan(0.005);
});

test('narráció: felvétel a videó alatt, a helyére kerül, és a videó hangja lehalkul', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const film = info.outputPath('zugas.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=8', '-f', 'lavfi', '-i', 'sine=f=300:r=48000:d=8', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-g', '30', '-c:a', 'aac', film]);
  await open(page, []);
  await page.getByTestId('file-input').setInputFiles({ name: 'zugas.mp4', mimeType: 'video/mp4', buffer: readFileSync(film) });
  await expect(page.locator('.clip')).toHaveCount(1);
  await step(page, 60);
  await useTool(page, 'Narráció');
  await page.getByRole('button', { name: 'Felvétel indítása innen: 0:02,0' }).click();
  await expect(page.getByRole('status')).toContainText(/Felvétel: 0:02/, { timeout: 10_000 });
  await page.getByRole('button', { name: 'Kész, állj' }).click();
  await expect(page.getByRole('dialog')).toContainText('innen: 0:02,0');
  await page.getByRole('button', { name: 'Megtartom' }).click();
  await expect(page.getByRole('button', { name: 'Hang módosítása: Narráció' })).toBeVisible({ timeout: 10_000 });

  const path = await save(page, info, 'Gyors', 'zugas-vagott.mp4');
  const [before, after] = [sound(film), sound(path)];
  const kept = (at: number) => pitch(after, 300, at) / pitch(before, 300, at);
  expect(kept(1)).toBeGreaterThan(0.9);
  expect(kept(3.2)).toBeLessThan(0.35);
  expect(kept(6)).toBeGreaterThan(0.9);
  // A próbamikrofon csipogása csak a felvett részen hallatszik.
  const extra = (from: number, to: number) => {
    let most = 0;
    for (let i = from * 48000; i < to * 48000; i++) most = Math.max(most, Math.abs(after[i]));
    return most;
  };
  expect(extra(2, 4)).toBeGreaterThan(extra(0.3, 1.5) + 0.05);
});

test('vágás szövegből: az áthúzott szavak kiesnek, visszavonható, és a szöveg megmarad', async ({ page }, info) => {
  const said = ['Jó', 'napot.', 'Hát', 'ööö', 'kezdjük', 'el.', 'Ez', 'nem', 'kell.', 'Ez', 'igen.'];
  await fakeSpeech(page, said.map((text, i) => ({ text, from: 0.5 + i, to: 1.5 + i, sure: text === 'igen.' ? 0.5 : 1, ...(text === 'ööö' && { hum: true }) })));
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  if (info.project.name === 'telefon') {
    await page.getByRole('button', { name: 'Több eszköz' }).click();
    await expect(page.getByRole('button', { name: 'Csendek' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Szöveg', exact: true })).toHaveCount(0); // leírni telefonon nem lehet
    return;
  }
  await useTool(page, 'Szöveg');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Leírom a videót' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await dialog.getByRole('button', { name: 'Leírom a videót' }).click({ timeout: 10_000 });
  // A leírás bezárt ablaknál is halad.
  await page.keyboard.press('Escape');
  await expect(page.getByTitle('Leírom, mit mondasz')).toBeVisible();
  await expect(page.getByTitle('Leírom, mit mondasz')).toHaveCount(0);
  await useTool(page, 'Szöveg');
  await expect(dialog.locator('.text-lines li')).toHaveCount(4);
  await expect(dialog.locator('.unsure')).toHaveText('igen. ');
  const cut = dialog.getByRole('button', { name: 'Kivágom' });
  await expect(cut).toBeDisabled();
  await dialog.getByRole('button', { name: 'ööö (hezitálás) 1' }).click();
  await dialog.getByRole('button', { name: 'Mondat áthúzása: Ez nem kell.' }).click();
  await dialog.locator('.text-lines span', { hasText: 'Hát' }).click();
  await dialog.locator('.text-lines span', { hasText: 'napot' }).click();
  await dialog.locator('.text-lines span', { hasText: 'napot' }).click(); // mégis kell
  await expect(dialog).toContainText('2 részt veszek ki, a videó 0:05,0 rövidebb lesz');
  await cut.click();
  await expect(page.locator('.time')).toContainText('/ 0:07,0');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.time')).toContainText('/ 0:12,0');
  await page.keyboard.press('Control+y');
  await expect(page.locator('.time')).toContainText('/ 0:07,0');
  // A maradék szöveg újraindítás után is megvan, nem kell újra leírni.
  await expect(page.getByText('automatikusan mentve')).toBeVisible();
  await page.goto('/');
  await page.locator('.resume').click();
  await useTool(page, 'Szöveg');
  await expect(dialog.locator('.text-lines')).toHaveText(/Jó napot\. .*kezdjük el\. .*Ez igen\./);
  await expect(dialog.getByRole('button', { name: /leírom/i })).toHaveCount(0);
});

test('javaslatok a szövegből: fejezetek és Shorts-részletek', async ({ page }, info) => {
  test.skip(!hasFfmpeg || info.project.name === 'telefon');
  const about = (topic: string[], n: number) => Array.from({ length: n }, (_, i) => `Itt a ${topic[i % 4]} és a ${topic[(i + 1) % 4]} miatt fontos a ${topic[(i + 2) % 4]}.`);
  const text = [...about(['kenyér', 'kovász', 'liszt', 'tészta'], 10), 'Tudtad, hogy miért kopog a motor, ha régi az olaj?', ...about(['motor', 'olaj', 'szelep', 'dugattyú'], 9), ...about(['gitár', 'húrok', 'erősítő', 'akkord'], 10)];
  await fakeSpeech(page, text.flatMap((sentence, i) => sentence.split(' ').map((word, k) => ({ text: word, from: i * 4 + k * 0.4, to: i * 4 + k * 0.4 + 0.4, sure: 1 }))));
  const film = info.outputPath('hosszu.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=10:d=120', '-f', 'lavfi', '-i', 'sine=d=120', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film]);
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({ name: 'hosszu.mp4', mimeType: 'video/mp4', buffer: readFileSync(film) }); // az útvonalban ékezet van
  await expect(page.locator('.clip')).toHaveCount(1);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Leírás');
  await page.getByRole('button', { name: 'Javasolj fejezeteket' }).click();
  await page.getByRole('button', { name: 'Letöltöm' }).click();
  await page.getByRole('button', { name: 'Leírom a videót' }).click({ timeout: 10_000 });
  await expect(page.locator('.chapters li')).toHaveCount(3);
  await expect(page.locator('.chapters .mini-time')).toHaveText(['0:00', '0:40', '1:20']);
  await expect(page.locator('.chapters li').nth(1)).toContainText('„Tudtad, hogy miért kopog a motor, ha régi az olaj?”');
  await expect(page.getByText('a YouTube magától felismeri')).toBeVisible();

  await tab(page, 'Shorts');
  await page.getByRole('button', { name: 'Javasolj részleteket' }).click();
  const first = page.locator('.ideas button').first();
  await expect(first).toContainText('kérdéssel indul');
  await first.click();
  await expect(page.locator('.range')).toContainText(/0:39,9/);
});

/** Menet közben készült bemenet helye. A fej nélküli böngésző ékezetes mappából nem nyit meg fájlt, és a tesztek mappája a nevüket viseli. */
const scratch = (name: string) => join(mkdtempSync(join(tmpdir(), 'cutkit-')), name);
const fixture = (name: string) => join(import.meta.dirname, `../fixtures/${name}`);

test('Shorts: a keret magától követi az arcot, a kész videóban is', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [fixture('arc-mozog.mp4')]); // az arc 1,5 és 4,5 mp között a kép jobb széléről a balra úszik
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await page.getByRole('button', { name: 'Követi az arcot' }).click();
  await page.getByRole('button', { name: 'Arcok keresése' }).click();
  await expect(page.getByText('A legnagyobb arcot követi.')).toBeVisible({ timeout: 30_000 });
  const left = async (time: number) => {
    await slide(page, 'Hely a videóban', time);
    await page.waitForTimeout(100);
    return parseFloat(await page.locator('.crop').evaluate((el: HTMLElement) => el.style.left));
  };
  expect(await left(0.5)).toBeGreaterThan(60);
  expect(await left(5.5)).toBeLessThan(8);
  await page.getByRole('button', { name: 'Shorts elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 40_000 });
  const path = await collect(page, info, 'arc-mozog-shorts.mp4');
  // Középen mindig bőrszín van: a fal szürke, az arc pirosas.
  for (const frame of [6, 30, 42, 66]) {
    const [r, , b] = colorAt(path, frame, '120:200:300:500');
    expect(r - b).toBeGreaterThan(25);
  }
  // Ugyanott álló kerettel a végén már nem lenne ott az arc.
  const [r, , b] = colorAt(fixture('arc-mozog.mp4'), 66, '40:60:400:90');
  expect(r - b).toBeLessThan(20);
});

test('arcok kitakarása: mindenkit takar, kivéve akit meghagyok; megmarad, és a mentésben is ott van', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [fixture('arcok.mp4')]);
  const openCover = async () => {
    await useTool(page, 'Kitakarás');
  };
  await openCover();
  const dialog = page.getByRole('dialog');
  // A kézi mód egy fülre van.
  await dialog.getByRole('tab', { name: 'Más, kézzel' }).click();
  await expect(dialog).toContainText('Koppints a képen arra, amit takarni kell');
  await dialog.getByRole('tab', { name: 'Arcok' }).click();
  await dialog.getByRole('button', { name: 'Arcok keresése' }).click();
  const people = dialog.locator('.people button');
  await expect(people).toHaveCount(2, { timeout: 30_000 });
  await expect(dialog.locator('.covers div:visible')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Feketén' }).click();
  // Az egyiküket megtartom: amelyik a kép bal felén van, az a nő.
  await people.first().click();
  await expect(people.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.locator('.covers div:visible')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await expect(page.getByRole('button', { name: 'Arcok módosítása: Arcok kitakarva' })).toBeVisible();
  const side = await page.locator('.stage .covers div:visible').evaluate((el) => el.getBoundingClientRect().x + el.getBoundingClientRect().width / 2 < innerWidth / 2 ? 'bal' : 'jobb');

  const path = await save(page, info, 'Gyors', 'arcok-vagott.mp4');
  const dark = (frame: number, crop: string) => Math.max(...colorAt(path, frame, crop)) < 25;
  // A két arc közepe a képkockákon; a végére mindketten oldalra hajolnak.
  for (const [frame, woman, man] of [[3, '107:97', '357:87'], [30, '110:97', '357:87'], [55, '62:120', '327:87']] as const) {
    expect([dark(frame, `16:16:${woman}`), dark(frame, `16:16:${man}`)]).toEqual(side === 'bal' ? [true, false] : [false, true]);
  }

  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await page.getByRole('button', { name: 'Arcok módosítása: Arcok kitakarva' }).click();
  await expect(people).toHaveCount(2); // nem kell újra keresni
  await expect(people.first()).toHaveAttribute('aria-pressed', 'false');
  await dialog.getByRole('button', { name: 'Törlés' }).click();
  await expect(page.getByRole('button', { name: 'Arcok módosítása: Arcok kitakarva' })).toHaveCount(0);
});

test('több Shorts egyszerre: mindegyik külön fájl, a saját hosszával', async ({ page }, info) => {
  await page.addInitScript(() => {
    Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('mappa', { create: true }) });
  });
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  for (const [from, to] of [[1, 3], [5, 8]]) {
    await slide(page, 'Hely a videóban', from);
    await page.getByRole('button', { name: 'Innen induljon' }).click();
    await slide(page, 'Hely a videóban', to);
    await page.getByRole('button', { name: 'Eddig tartson' }).click();
    await page.getByRole('button', { name: 'Felveszem a listára' }).click();
  }
  await expect(page.locator('.short-list li')).toHaveCount(2);
  await page.getByRole('button', { name: 'Mind a 2 elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész mind a 2 videó' })).toBeVisible({ timeout: 40_000 });
  const lengths: number[] = [];
  if (info.project.name === 'gep') {
    await expect(page.getByRole('dialog')).toContainText('minta-shorts-1.mp4, minta-shorts-2.mp4');
    for (const name of ['minta-shorts-1.mp4', 'minta-shorts-2.mp4']) {
      const path = info.outputPath(name);
      writeFileSync(path, Buffer.from(await page.evaluate(async (file) => {
        const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('mappa');
        const reader = new FileReader();
        reader.readAsDataURL(await (await folder.getFileHandle(file)).getFile());
        await new Promise((done) => { reader.onload = done; });
        return (reader.result as string).split(',')[1];
      }, name), 'base64'));
      lengths.push((await inspect(path)).duration);
    }
  } else {
    for (const i of [0, 1]) {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Letöltés' }).nth(i).click()]);
      const path = info.outputPath(`${i}.mp4`);
      await download.saveAs(path);
      lengths.push((await inspect(path)).duration);
    }
  }
  expect(lengths[0]).toBeCloseTo(2, 1);
  expect(lengths[1]).toBeCloseTo(3, 1);
});

test('projektfájl: egy másik, üres böngészőben ugyanonnan folytatható', async ({ page, browser }, info) => {
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  await open(page, [film]);
  await step(page, 30);
  await page.keyboard.press('s');
  await openMusic(page);
  await page.getByTestId('music-input').setInputFiles(tune);
  await expect(page.getByRole('dialog')).toContainText('Amikor beszélsz', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Hangos', exact: true }).click();
  await page.getByRole('button', { name: 'Bezárás' }).click();
  const pack = async (withFootage: boolean) => {
    await page.getByRole('button', { name: 'Mentés', exact: true }).click();
    await page.getByText('Másik gépen vagy telefonon folytatom').click();
    await page.getByRole('checkbox', { name: /A videókkal együtt/ }).setChecked(withFootage);
    await page.getByRole('button', { name: 'Projektfájl készítése' }).click();
    await expect(page.getByRole('heading', { name: 'Kész a projektfájl' })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Letöltés' }).click()]);
    expect(download.suggestedFilename()).toBe('minta.cutkit');
    const path = info.outputPath(`${withFootage}.cutkit`);
    await download.saveAs(path);
    await page.getByRole('button', { name: 'Bezárás' }).click();
    return { name: 'minta.cutkit', mimeType: 'application/x-cutkit', buffer: readFileSync(path) };
  };
  const [full, light] = [await pack(true), await pack(false)];
  expect(light.buffer.length).toBeLessThan(full.buffer.length - 400_000);

  for (const bundle of [full, light]) {
    const other = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
    await other.goto('/');
    await other.getByTestId('bundle-input').setInputFiles({ name: 'rossz.cutkit', mimeType: '', buffer: Buffer.from('nem az') });
    await expect(other.getByRole('alert')).toContainText('sérült');
    await other.getByTestId('bundle-input').setInputFiles(bundle);
    if (bundle === light) {
      await expect(other.getByText('Válaszd ki újra a videót.')).toBeVisible();
      await other.getByTestId('file-input').setInputFiles(film);
    }
    await expect(other.locator('.clip')).toHaveCount(2);
    await openMusic(other);
    await expect(other.getByRole('dialog')).toContainText('zene');
    await expect(other.getByRole('button', { name: 'Hangos', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await other.context().close();
  }
});

test('saját stílus: a logó és a cím színe az új videóba magától bekerül', async ({ page }) => {
  await open(page);
  await useTool(page, 'Saját stílus');
  const card = page.getByRole('region', { name: 'Saját stílus' });
  await expect(card.getByRole('button', { name: 'Mentés a mostaniból' })).toBeDisabled();
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await useTool(page, 'Logó');
  const png = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(60, 60);
    canvas.getContext('2d')!.fillRect(0, 0, 60, 60);
    return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
  });
  await page.getByTestId('logo-input').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  await page.getByRole('button', { name: 'Kész' }).click();
  await useTool(page, 'Cím');
  await page.getByRole('textbox', { name: 'Szöveg' }).fill('Név');
  await page.getByRole('button', { name: 'Zöld' }).click();
  await page.getByRole('button', { name: /Beteszem ide/ }).click();
  await useTool(page, 'Saját stílus');
  await card.getByRole('button', { name: 'Mentés a mostaniból' }).click();
  await expect(card).toContainText('logó, a címek színe');

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles([talk]);
  await expect(page.locator('.clip')).toHaveCount(1);
  await useTool(page, 'Cím');
  await expect(page.getByRole('button', { name: 'Zöld' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('a logóhoz minden képkockát újra kell kódolni');
});

test('bemutató: magától lép tovább, ahogy a vágás elkészül', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Próba mintavideóval' }).click();
  const guide = page.getByRole('region', { name: 'Bemutató' });
  await expect(guide).toContainText('1/6');
  const goTo = async (seconds: number) => {
    const shown = page.locator('.time strong');
    for (let i = 0; i < 12; i++) {
      const now = Number((await shown.innerText()).replace('0:', '').replace(',', '.'));
      const steps = Math.round((seconds - now) * 30);
      if (Math.abs(steps) < 3) return;
      for (let k = 0; k < Math.abs(steps); k++) await page.keyboard.press(steps > 0 ? 'ArrowRight' : 'ArrowLeft');
    }
  };
  await goTo(4);
  await expect(guide).toContainText('2/6');
  await page.getByTitle('Kettévágás a lejátszófejnél (S)').click();
  await expect(guide).toContainText('3/6');
  await goTo(8);
  await page.getByTitle('Kettévágás a lejátszófejnél (S)').click();
  await expect(guide).toContainText('4/6');
  await goTo(6);
  await page.getByTitle('Az aktuális darab törlése (Delete)').click();
  await expect(page.locator('.time')).toContainText('/ 0:08,');
  await expect(guide).toContainText('5/6');
  await page.getByRole('button', { name: 'Lejátszás' }).click();
  await expect(guide).toContainText('Ennyi az egész');
  await guide.getByRole('button', { name: 'Mentés' }).click();
  await expect(page.getByRole('heading', { name: 'Mentés' })).toBeVisible();
  await page.keyboard.press('Escape');
  await guide.getByRole('button', { name: 'Kész vagyok' }).click();
  await expect(guide).toHaveCount(0);
});

test('vezetett mód: lépésenként a megfelelő eszközt és fület nyitja', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { showOpenFilePicker: undefined }));
  await page.goto('/');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Shorts' }).click()]);
  await chooser.setFiles(talk);
  const guide = page.getByRole('region', { name: 'Shorts' });
  await expect(guide).toContainText('1/3');
  await guide.getByRole('button', { name: 'Tovább' }).click();
  await guide.getByRole('button', { name: 'Rendbetétel' }).click();
  await expect(page.getByRole('heading', { name: 'Rendbetétel' })).toBeVisible();
  await page.keyboard.press('Escape');
  await guide.getByRole('button', { name: 'Tovább' }).click();
  await guide.getByRole('button', { name: 'Shorts', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Shorts' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await guide.getByRole('button', { name: 'Shorts bezárása' }).click();
  await expect(guide).toHaveCount(0);
});

test('rendbetétel: egy gombbal kiveszi a szüneteket, és a hangjavítás mentéskor be van kapcsolva', async ({ page }) => {
  await open(page, [talk]);
  await useTool(page, 'Rendbetétel');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 szünet hosszabb 1 másodpercnél.', { timeout: 15_000 });
  await expect(dialog.getByRole('checkbox', { name: /Háttérzaj/ })).toBeChecked(); // zajos felvétel
  await dialog.getByRole('button', { name: 'Rendbe teszem' }).click();
  await expect(page.getByRole('alert')).toContainText('Kivettem: 2 szünet');
  await expect(page.locator('.clip')).toHaveCount(3);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Egyenletes hangerő/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Háttérzaj/ })).toBeChecked();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.clip')).toHaveCount(1);
});

test('felirat a teljes videóhoz: SRT-fájlban a vágás szerinti idővel, és a képre is rákerül', async ({ page }, info) => {
  test.skip(!hasFfmpeg || info.project.name === 'telefon');
  await fakeSpeech(page, [['Szép', 0.5], ['napot', 0.9], ['mindenkinek!', 1.3], ['Kezdjük.', 2.3]].map(([text, from]) => ({ text: String(text), from: Number(from), to: Number(from) + 0.4, sure: 1 })));
  await open(page, [fixture('sotet.mp4')]);
  await useTool(page, 'Felirat');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await dialog.getByRole('button', { name: 'Leírom a videót' }).click({ timeout: 10_000 });
  await dialog.getByRole('button', { name: 'Felirat készítése' }).click();
  await expect(dialog.getByRole('textbox')).toHaveCount(2);
  await dialog.getByRole('textbox').last().fill('Kezdjük el.');
  await dialog.getByRole('checkbox', { name: /A képre is kerüljön rá/ }).check();
  await page.keyboard.press('Escape');
  // Az első 0,3 másodperc kivágása után minden ennyivel előrébb kerül.
  await step(page, 9);
  await page.getByTitle('A darab eleje a lejátszófejig lekerül').click();
  await useTool(page, 'Felirat');
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Feliratfájl letöltése (SRT)' }).click()]);
  expect(download.suggestedFilename()).toBe('sotet.srt');
  const path = info.outputPath('felirat.srt');
  await download.saveAs(path);
  const srt = readFileSync(path, 'utf8');
  expect(srt).toMatch(/^1\r\n[\d:,]+ --> [\d:,]+\r\nSzép napot mindenkinek!\r\n\r\n2\r\n[\d:,]+ --> /);
  // A szavak 0,5 és 2,3 mp-nél kezdődnek, és a kész videó pontosan 0,3 mp-cel rövidebb az elején.
  const starts = [...srt.matchAll(/00:00:(\d\d),(\d{3}) -->/g)].map(([, s, ms]) => Number(s) + Number(ms) / 1000);
  expect(starts[0]).toBeCloseTo(0.2, 1.9);
  expect(starts[1]).toBeCloseTo(2, 1.9);
  expect(srt).toContain('Kezdjük el.');
  await page.keyboard.press('Escape');

  const film = await save(page, info, 'Gyors', 'sotet-vagott.mp4');
  const white = (frame: number) => [...execFileSync('ffmpeg', ['-v', 'error', '-i', film, '-vf', `select=eq(n\\,${frame}),crop=480:40:0:215,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'])].filter((v) => v > 200).length;
  expect(white(1)).toBeLessThan(10);
  expect(white(25)).toBeGreaterThan(150);
});

test('angol felirat: mondatonként lefordítva, javítható, a vágást követi, és külön fájlba kerül', async ({ page }, info) => {
  test.skip(info.project.name === 'telefon');
  await fakeSpeech(page, [['Szép', 0.5], ['napot', 0.9], ['mindenkinek!', 1.3], ['Három', 2.1], ['deci', 2.3], ['víz.', 2.5]].map(([text, from]) => ({ text: String(text), from: Number(from), to: Number(from) + 0.2, sure: 1 })));
  await open(page, [fixture('sotet.mp4')]);
  await useTool(page, 'Felirat');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await dialog.getByRole('button', { name: 'Leírom a videót' }).click({ timeout: 10_000 });
  await expect(dialog.getByRole('button', { name: 'Angol', exact: true })).toHaveCount(0); // magyar nélkül nincs miből
  await dialog.getByRole('button', { name: 'Felirat készítése' }).click();
  await dialog.getByRole('button', { name: 'Angol', exact: true }).click();
  const go = dialog.getByRole('button', { name: 'Lefordítom angolra' });
  await expect(go).toBeDisabled();
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await go.click({ timeout: 10_000 });
  await expect(dialog.getByRole('textbox')).toHaveCount(2);
  await expect(dialog).toContainText('1 sort sárgával megjelöltem'); // „három deci”
  await expect(dialog.getByRole('listitem').last().locator('small')).toHaveText('Három deci víz.');
  await dialog.getByRole('textbox').last().fill('Three decilitres of water.');
  await expect(dialog.locator('.unsure')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Magyar', exact: true }).click();
  await expect(dialog.getByRole('textbox').last()).toHaveValue('Három deci víz.');
  await page.keyboard.press('Escape');
  await step(page, 9);
  await page.getByTitle('A darab eleje a lejátszófejig lekerül').click();
  await useTool(page, 'Felirat');
  await dialog.getByRole('button', { name: 'Angol', exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Angol feliratfájl letöltése (SRT)' }).click()]);
  expect(download.suggestedFilename()).toBe('sotet-en.srt');
  const path = info.outputPath('angol.srt');
  await download.saveAs(path);
  expect(readFileSync(path, 'utf8')).toMatch(/^1\r\n00:00:00,[12]\d\d --> 00:00:01,\d{3}\r\nEN Szép napot mindenkinek!\r\n\r\n2\r\n00:00:01,[78]\d\d --> [^\r]+\r\nThree decilitres of water\.\r\n$/);

  // Angol hang: a mondatok a helyükön, a fájl pont olyan hosszú, mint a videó.
  const voice = dialog.getByRole('region', { name: 'Angol hang' });
  await expect(voice.getByRole('button', { name: 'Elkészítem az angol hangot' })).toBeDisabled();
  await voice.getByRole('button', { name: 'Letöltöm' }).click();
  await voice.getByRole('button', { name: 'Elkészítem az angol hangot' }).click({ timeout: 10_000 });
  const [spoken] = await Promise.all([page.waitForEvent('download'), voice.getByRole('link', { name: 'Angol hang letöltése (M4A)' }).click({ timeout: 20_000 })]);
  expect(spoken.suggestedFilename()).toBe('sotet-en.m4a');
  const sounds = info.outputPath('angol.m4a');
  await spoken.saveAs(sounds);
  if (hasFfmpeg) {
    const heard = sound(sounds);
    expect(heard.length / 48_000).toBeCloseTo(2.7, 1);
    const power = (hz: number, from: number) => {
      const part = heard.subarray(from * 48_000, (from + 0.2) * 48_000);
      const [re, im] = [Math.cos, Math.sin].map((f) => part.reduce((sum, v, i) => sum + v * f((2 * Math.PI * hz * i) / 48_000), 0) / part.length);
      return Math.hypot(re, im);
    };
    expect(power(400, 0.5)).toBeGreaterThan(20 * power(800, 0.5));
    expect(power(800, 2)).toBeGreaterThan(20 * power(400, 2));
  }
  await dialog.getByRole('textbox').last().fill('Three cups of water.');
  await expect(voice.getByRole('button', { name: 'Elkészítem az angol hangot' })).toBeEnabled(); // más szöveghez új hang kell

  await dialog.getByRole('button', { name: 'Angol felirat törlése' }).click();
  await expect(go).toBeVisible();
});

test('erős zajszűrés: a feltámadó szél eltűnik a beszéd mellől, a beszéd marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  // Mély, lökésszerű zaj a beszéd alá; a szünetekben csak ez szól.
  const windy = scratch('szeles.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-i', talk, '-f', 'lavfi', '-i', 'anoisesrc=c=brown:r=48000:a=0.5:seed=3,tremolo=f=0.5:d=0.9,volume=0.35', '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=first:normalize=0', '-map', '0:v', '-c:v', 'copy', '-c:a', 'aac', windy]);
  const level = (file: string, from: number, to: number) => {
    const part = sound(file).subarray(from * 48_000, to * 48_000);
    return 10 * Math.log10(part.reduce((sum, v) => sum + v * v, 0) / part.length + 1e-12);
  };
  await open(page, [windy]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('checkbox', { name: /Háttérzaj/ }).check();
  await page.getByRole('button', { name: 'Szél, utcazaj' }).click();
  await page.keyboard.press('Escape');
  const path = await save(page, info, 'Gyors', 'szeles-vagott.mp4');
  expect(level(windy, 11, 13.3) - level(path, 11, 13.3)).toBeGreaterThan(15); // beszédszünet
  expect(Math.abs(level(talk, 8, 9.5) - level(path, 8, 9.5))).toBeLessThan(3);
  expect(Math.abs(offset(sound(talk), sound(path)))).toBeLessThanOrEqual(240);
  // A választást megjegyzi.
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Szél, utcazaj' })).toHaveAttribute('aria-pressed', 'true');
});

test('háttér elmosása: a rács elmosódik az ember mögött, ő éles marad; színre is cserélhető', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  // A sima fal bal felére rács kerül, hogy az elmosás mérhető legyen; az ember jobbra van.
  const wall = scratch('racs.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-t', '1.5', '-i', fixture('arc-mozog.mp4'), '-filter_complex', '[0]split[a][b];[b]crop=200:270:0:0,drawgrid=w=24:h=24:t=4:c=black[g];[a][g]overlay=0:0', '-pix_fmt', 'yuv420p', wall]);
  await open(page, [wall]);
  const make = async () => {
    await useTool(page, 'Háttér elmosása');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Elkészítem' })).toBeEnabled({ timeout: 30_000 });
  };
  const dialog = page.getByRole('dialog');
  await make();
  await dialog.getByRole('button', { name: 'Nagyon' }).click();
  await dialog.getByRole('button', { name: 'Elkészítem' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  const blurred = await save(page, info, 'Gyors', 'racs-vagott.mp4');
  /** Mennyire részletes a kép egy téglalapban: a szomszédos képpontok átlagos eltérése. */
  const detail = (file: string, frame: number, crop: string) => {
    const [width] = crop.split(':').map(Number);
    const grey = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${frame}),crop=${crop},format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-']);
    let sum = 0;
    for (let i = 1; i < grey.length; i++) if (i % width) sum += Math.abs(grey[i] - grey[i - 1]);
    return sum / grey.length;
  };
  for (const frame of [1, 9, 16]) {
    expect(detail(blurred, frame, '160:220:20:20'), `rács ${frame}`).toBeLessThan(0.1 * detail(wall, frame, '160:220:20:20'));
    expect(detail(blurred, frame, '70:90:390:80'), `arc ${frame}`).toBeGreaterThan(0.8 * detail(wall, frame, '70:90:390:80'));
  }
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.keyboard.press('Control+z');

  await make();
  await dialog.getByRole('button', { name: 'Egy szín' }).click();
  await dialog.getByRole('button', { name: 'Fekete' }).click();
  await dialog.getByRole('button', { name: 'Elkészítem' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  const dark = await save(page, info, 'Gyors', 'racs-vagott.mp4');
  const far = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  for (const frame of [1, 16]) {
    for (const crop of ['60:60:20:20', '60:60:20:180', '40:40:250:40']) expect(far(colorAt(dark, frame, crop), [16, 24, 32]), `${frame} ${crop}`).toBeLessThan(14);
    expect(far(colorAt(dark, frame, '40:40:400:110'), colorAt(wall, frame, '40:40:400:110'))).toBeLessThan(10); // arc
  }
});

for (const mode of ['Gyors', 'Újrakódolás'] as const) {
  test(`kimerevített kép (${mode}): a kocka a kért ideig áll, utána onnan megy tovább`, async ({ page }, info) => {
    test.skip(!hasFfmpeg);
    await open(page); // a kép szürkéje a kocka sorszáma
    await step(page, 40);
    await useTool(page, 'Kimerevítés');
    await page.getByRole('button', { name: '1 mp' }).click();
    await page.getByRole('button', { name: 'Kimerevítem' }).click();
    await expect(page.locator('.clip')).toHaveCount(3);
    await expect(page.locator('.time')).toContainText('/ 0:04,3');
    // Az előnézetben is áll az óra szerint, aztán továbbmegy.
    await page.getByRole('button', { name: 'Lejátszás' }).click();
    await expect(page.locator('.time strong')).toHaveText(/0:0[34],/, { timeout: 5000 });
    await page.keyboard.press(' ');

    const path = await save(page, info, mode, 'h264-aac-vagott.mp4');
    const shown = frames(path);
    expect(shown).toHaveLength(130);
    expect(shown.slice(0, 40)).toEqual(range(0, 40));
    for (const frame of shown.slice(40, 70)) expect(Math.abs(frame - 40)).toBeLessThanOrEqual(1);
    expect(shown.slice(70)).toEqual(range(40, 100));
  });
}

test('hangerő darabonként: a kijelölt darab halkabb vagy hangosabb, a többi marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page);
  await step(page, 50);
  await page.keyboard.press('s');
  const change = async (percent: number) => {
    await useTool(page, 'Hangerő');
    await page.getByRole('slider', { name: 'Hangerő' }).fill(String(percent));
    await page.getByRole('button', { name: 'Beállítom' }).click();
  };
  await change(25);
  const path = await save(page, info, 'Gyors', 'h264-aac-vagott.mp4');
  const level = (file: string, from: number, to: number) => Number(/mean_volume: (-?[\d.]+)/.exec(
    spawnSync('ffmpeg', ['-hide_banner', '-ss', String(from), '-to', String(to), '-i', file, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)![1]);
  expect(level(path, 0.2, 1.5)).toBeCloseTo(level(video, 0.2, 1.5), 0);
  expect(level(path, 1.9, 3.1) - level(video, 1.9, 3.1)).toBeCloseTo(-12, 0);
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await useTool(page, 'Hangerő');
  await expect(page.getByRole('slider', { name: 'Hangerő' })).toHaveValue('25');
});

test('négyzetes és 4:5-ös kivágás a kért méretben', async ({ page }, info) => {
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await slide(page, 'Hely a videóban', 1);
  await page.getByRole('button', { name: 'Eddig tartson' }).click();
  for (const [format, name, width, height] of [['1:1', 'minta-negyzet.mp4', 720, 720], ['4:5', 'minta-4x5.mp4', 720, 900]] as const) {
    await page.getByRole('button', { name: format, exact: true }).click();
    await page.getByRole('button', { name: 'Videó elkészítése' }).click();
    await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 25_000 });
    const result = await inspect(await collect(page, info, name));
    expect([result.width, result.height]).toEqual([width, height]);
    await page.getByRole('button', { name: 'Mást is mentek' }).click();
    await tab(page, 'Shorts');
  }
});

test('visszafelé: a darab kockái fordított sorrendben, és a projekttel megmarad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page);
  await step(page, 40);
  await page.keyboard.press('s');
  await useTool(page, 'Visszafelé');
  await page.getByRole('button', { name: 'Megfordítom' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('.clip')).toHaveCount(2);
  await expect(page.locator('.time')).toContainText('/ 0:03,3');
  // Újratöltés után is megvan, pedig ezt a fájlt a felhasználó sosem látta.
  await page.waitForTimeout(600);
  await page.reload();
  await recent(page).click();
  await expect(page.locator('.clip')).toHaveCount(2);
  for (const mode of ['Újrakódolás', 'Gyors'] as const) {
    const shown = frames(await save(page, info, mode, 'h264-aac-vagott.mp4'));
    expect(shown).toHaveLength(100);
    shown.slice(0, 40).forEach((v, i) => expect(Math.abs(v - i)).toBeLessThanOrEqual(1));
    shown.slice(40).forEach((v, i) => expect(Math.abs(v - (99 - i))).toBeLessThanOrEqual(2));
    await page.getByRole('button', { name: 'Bezárás' }).click();
  }
});

test('forgatás: újrakódolás nélkül, a címmel és a visszavonással együtt', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  await open(page, [film]);
  await useTool(page, 'Forgatás');
  await expect(page.getByRole('alert')).toContainText('Elforgattam');
  const shape = () => page.locator('.stage video').evaluateAll((list) => list.filter((v) => (v as HTMLVideoElement).style.visibility === 'visible').map((v) => `${(v as HTMLVideoElement).videoWidth}x${(v as HTMLVideoElement).videoHeight}`));
  await expect.poll(shape).toEqual(['720x1280']);
  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  const turned = await inspect(path);
  expect([turned.width, turned.height]).toEqual([720, 1280]);
  // A képkockák bitre ugyanazok, csak a lejátszás iránya más.
  const raw = (file: string) => execFileSync('ffmpeg', ['-v', 'error', '-noautorotate', '-i', file, '-map', '0:v', '-f', 'framemd5', '-'], { encoding: 'utf8' }).split('\n').filter((l) => !l.startsWith('#')).map((l) => l.split(',').pop());
  expect(raw(path)).toEqual(raw(film));
  await page.getByRole('button', { name: 'Bezárás', exact: true }).click();
  // Újratöltés után is elforgatva nyílik meg, és négy forgatás után az eredeti.
  await page.waitForTimeout(600);
  await page.reload();
  await recent(page).click();
  await expect.poll(shape).toEqual(['720x1280']);
  for (let i = 0; i < 3; i++) await useTool(page, 'Forgatás');
  await expect.poll(shape).toEqual(['1280x720']);
  await page.keyboard.press('Control+z');
  await expect.poll(shape).toEqual(['720x1280']);
});

test('szintezés, körbevágás és színstílus: a kész videó ugyanolyan, mint a lejátszóban', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = join(import.meta.dirname, '../../public/minta.mp4');
  await open(page, [film]);
  await step(page, 30);
  await useTool(page, 'Szintezés és körbevágás');
  await slide(page, 'Dőlés', 8);
  await slide(page, 'Közelítés', 1.4);
  // A kép húzással igazítható.
  const canvas = page.locator('.view-canvas');
  await page.getByRole('dialog').evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Kész' }).click();
  await useTool(page, 'Színstílus');
  await expect(page.locator('.looks button')).toHaveCount(7);
  await page.getByRole('button', { name: 'Meleg' }).click();
  await page.waitForTimeout(400);

  // A lejátszó képe, a fekete sávok nélkül, kicsiben.
  const stage = (await page.locator('.stage').boundingBox())!;
  const fit = Math.min(stage.width / 1280, stage.height / 720);
  const [w, h] = [1280 * fit, 720 * fit];
  const clip = { x: stage.x + (stage.width - w) / 2 + 2, y: stage.y + (stage.height - h) / 2 + 2, width: w - 4, height: h - 4 };
  const shot = info.outputPath('lejatszo.png');
  await page.screenshot({ path: shot, clip });
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Gyors' })).toBeDisabled();
  await page.keyboard.press('Escape');
  const path = await save(page, info, 'Újrakódolás', 'minta-vagott.mp4');
  const small = (args: string[], filter: string) => [...execFileSync('ffmpeg', ['-v', 'error', ...args, '-vf', `${filter}scale=64:36:flags=area`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])];
  const [seen, made, plain] = [small(['-i', shot], ''), small(['-i', path], 'select=eq(n\\,30),'), small(['-i', film], 'select=eq(n\\,30),')];
  const apart = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
  expect(apart(seen, made)).toBeLessThan(7); // telefonnézetben kicsi a kép, a képernyőkép széle számít
  expect(apart(plain, made)).toBeGreaterThan(12);

  await page.getByRole('button', { name: 'Mást is mentek' }).click();
  await tab(page, 'Bélyegkép');
  await slide(page, 'Hely a videóban', 1.01);
  await page.getByRole('button', { name: 'Bélyegkép elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a bélyegkép' })).toBeVisible({ timeout: 15_000 });
  const thumb = await page.locator('img.result').evaluate((el: HTMLImageElement) => {
    const context = new OffscreenCanvas(64, 36).getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(el, 0, 0, 64, 36);
    return [...context.getImageData(0, 0, 64, 36).data].filter((_, i) => i % 4 !== 3);
  });
  expect(apart(thumb, made)).toBeLessThan(6);
});

const sample = join(import.meta.dirname, '../../public/minta.mp4');

test('jelenetekre darabolás: ott válik ketté, ahol a kép vált', async ({ page }) => {
  await open(page, [sample]); // három jelenet, 4 másodpercenként
  await useTool(page, 'Jelenetekre darabolás');
  await expect(page.getByRole('dialog')).toContainText('2 új vágás lesz: 0:04, 0:08.', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Feldarabolom' }).click();
  await expect(page.locator('.clip')).toHaveCount(3);
  await expect(page.locator('.time')).toContainText('/ 0:12,0');
  // Még egyszer már nincs mit vágni.
  await useTool(page, 'Jelenetekre darabolás');
  await expect(page.getByRole('dialog')).toContainText('nem lenne új vágás', { timeout: 20_000 });
});

test('gyors válogatás: a megjelölt rész kiesik', async ({ page }) => {
  await open(page, [sample]);
  await useTool(page, 'Gyors válogatás');
  const dialog = page.getByRole('dialog');
  await slide(page, 'Hely a videóban', 4);
  await dialog.getByRole('button', { name: 'Nem kell', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Szünet' })).toBeVisible(); // megy tovább magától
  await slide(page, 'Hely a videóban', 8);
  await page.locator('.sort-bar').click(); // a fókusz ne a csúszkán legyen
  await dialog.press('k');
  await expect(dialog).toContainText('1 részt veszek ki, összesen 0:04,0. Marad 0:08,0.');
  await dialog.getByRole('button', { name: 'Kivágom, ami nem kell' }).click();
  await expect(page.locator('.clip')).toHaveCount(2);
  await expect(page.locator('.time')).toContainText('/ 0:08,0');
});

/** Dob 120-as tempóban, az első ütés 0,25 másodpercnél. */
function drumLoop(seconds: number): Buffer {
  const rate = 48_000;
  const pcm = new Int16Array(seconds * rate);
  for (let at = 0.25; at < seconds; at += 0.5) {
    for (let i = 0; i < 0.15 * rate && at * rate + i < pcm.length; i++) pcm[Math.round(at * rate) + i] = 20_000 * Math.exp(-i / rate * 25) * Math.sin(2 * Math.PI * 70 * (i / rate));
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.byteLength, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([header, Buffer.from(pcm.buffer)]);
}

test('vágás a zene ütemére: minden vágás ütemre esik', async ({ page }) => {
  await open(page, [sample]);
  await page.getByRole('button', { name: 'Több eszköz' }).click();
  await expect(page.getByRole('button', { name: 'Vágás a zene ütemére' })).toHaveAccessibleDescription('Előbb tegyél háttérzenét a videó alá.');
  await page.keyboard.press('Escape');
  await openMusic(page);
  await page.getByTestId('music-input').setInputFiles({ name: 'dob.wav', mimeType: 'audio/wav', buffer: drumLoop(30) });
  await expect(page.getByRole('button', { name: 'Hangos', exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Bezárás' }).click();
  for (const count of [67, 71, 80]) {
    await step(page, count);
    await page.keyboard.press('s');
  }
  await expect(page.locator('.clip')).toHaveCount(4);
  const edges = async () => {
    await page.waitForTimeout(700); // az automatikus mentésre várunk, abból olvassuk ki a darabokat
    const clips = await page.evaluate(() => new Promise<{ in: number; out: number }[]>((resolve) => {
      const request = indexedDB.open('cutkit');
      request.onsuccess = () => {
        const all = request.result.transaction('projects').objectStore('projects').getAll();
        all.onsuccess = () => resolve(all.result[0].clips);
      };
    }));
    let at = 0;
    return clips.slice(0, -1).map((c) => (at += c.out - c.in));
  };
  for (const mode of ['Csak igazít', '4 ütem']) {
    await useTool(page, 'Vágás a zene ütemére');
    await page.getByRole('button', { name: mode }).click({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ütemre vágom' }).click();
    const list = await edges();
    expect(list).toHaveLength(3);
    for (const edge of list) expect(Math.abs(((edge - 0.25 + 0.125) % 0.25) - 0.125)).toBeLessThan(0.035);
    if (mode === '4 ütem') expect(list[2] - list[1]).toBeCloseTo(list[1] - list[0], 1);
  }
});

/** Kockánként hány lila képpont látszik: a táblának ilyen a színe, másnak nem. */
function plateShown(path: string): number[] {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v', '-fps_mode', 'passthrough', '-vf', 'scale=320:180', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 28 });
  const size = 320 * 180 * 3;
  return Array.from({ length: raw.length / size }, (_, frame) => {
    let count = 0;
    for (let i = frame * size; i < (frame + 1) * size; i += 3) if (raw[i] > 170 && raw[i + 1] < 90 && raw[i + 2] > 170) count++;
    return count;
  });
}

test('kitakarás: egy koppintás után magától követi a táblát, amíg látszik', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = fixture('tabla-mozog.mp4'); // a tábla ide-oda úszik, majd 5 másodpercnél eltűnik
  await open(page, [film]);
  await useTool(page, 'Kitakarás');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Más, kézzel' }).click();
  await dialog.getByRole('button', { name: 'Szögletes (rendszám)' }).click();
  await dialog.getByRole('button', { name: 'Feketén' }).click();
  await slide(page, 'Méret', 0.2);
  await slide(page, 'Hely a videóban', 2);
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const box = (await dialog.locator('.mini-stage').boundingBox())!;
  await page.mouse.click(box.x + box.width * (0.5 + (190 * Math.sin(2.6)) / 640), box.y + box.height * (0.5 + (70 * Math.cos(3.4)) / 360));
  await dialog.getByRole('button', { name: 'Innen kövesse magától' }).click();
  await expect(dialog).toContainText(/Követtem 0:00,0 és 0:05,[1-5] között/, { timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Kész' }).click();
  const before = plateShown(film);
  expect(Math.min(...before.slice(0, 149))).toBeGreaterThan(300);
  const after = plateShown(await save(page, info, 'Újrakódolás', 'tabla-mozog-vagott.mp4'));
  expect(after).toHaveLength(before.length);
  expect(Math.max(...after)).toBeLessThan(20);
});

test('Shorts: a keret a megkoppintott tárgyat követi', async ({ page }) => {
  await open(page, [fixture('tabla-mozog.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await page.getByRole('button', { name: 'Pontokon át' }).click();
  await slide(page, 'Hely a videóban', 1.2); // a tábla jobb szélen
  const stage = (await page.locator('.mini-stage').boundingBox())!;
  await page.mouse.click(stage.x + stage.width * (0.5 + (190 * Math.sin(1.56)) / 640), stage.y + stage.height * (0.5 + (70 * Math.cos(2.04)) / 360));
  await page.getByRole('button', { name: 'Innen kövesse magától' }).click();
  await expect(page.getByRole('progressbar', { name: 'Követés állapota' })).toHaveCount(0, { timeout: 30_000 });
  for (const time of [0.3, 1.2, 2.4, 3.6, 4.6]) {
    await slide(page, 'Hely a videóban', time);
    await page.waitForTimeout(100);
    const [left, width] = await page.locator('.crop').evaluate((el: HTMLElement) => [parseFloat(el.style.left), parseFloat(el.style.width)]);
    const plate = 50 + (19_000 * Math.sin(time * 1.3)) / 640;
    expect(plate - 5, `${time}`).toBeGreaterThan(left);
    expect(plate + 5, `${time}`).toBeLessThan(left + width);
  }
});

test('nyíl és karika: odakerül, ahová húzzák, csak annyi ideig, és Shortsban is a helyén marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [sample]);
  await useTool(page, 'Nyíl és karika');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Keret' }).click();
  await dialog.getByRole('button', { name: 'Fehér' }).click();
  const canvas = dialog.getByLabel('Rajzolj a képre');
  await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.width)).toBe(960);
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4, { steps: 4 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: /^Beteszem ide/ }).click();
  await expect(page.getByRole('button', { name: /Jel módosítása/ })).toBeVisible();

  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  const line = (file: string, frame: number, crop: string) => Math.min(...colorAt(file, frame, crop));
  // A keret bal és jobb oldala fehér, a közepe nem; 3 másodperc után eltűnik.
  const side = (x: number) => `4:20:${Math.round(x * 1280) - 2}:${Math.round(0.25 * 720)}`;
  for (const x of [0.45, 0.6]) expect(line(path, 30, side(x))).toBeGreaterThan(225);
  expect(line(path, 30, side(0.52))).toBeLessThan(200);
  expect(line(path, 105, side(0.45))).toBeLessThan(200);
  await page.getByRole('button', { name: 'Bezárás', exact: true }).click();

  // A Shorts a közepét vágja ki: a jelnek ott is ugyanazt kell kereteznie.
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await page.getByRole('button', { name: 'Shorts elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 40_000 });
  const short = await collect(page, info, 'minta-shorts.mp4');
  const { width, height } = await inspect(short);
  const share = (720 * 9) / 16 / 1280;
  for (const x of [0.45, 0.6]) {
    const at = Math.round(((x - (1 - share) / 2) / share) * width);
    expect(line(short, 30, `4:20:${at - 2}:${Math.round(0.25 * height)}`)).toBeGreaterThan(215);
  }
});

/** Kockánkénti rángás: mennyire változik egyik kockáról a másikra a mozgás, a kép magasságának ezrelékében; és a legsötétebb sarok. */
function shake(path: string): { jitter: number; corner: number; frames: number } {
  const [width, height] = [480, 270];
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v', '-fps_mode', 'passthrough', '-vf', `scale=${width}:${height}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 28 });
  const meter = new MotionMeter();
  const moves: { dx: number; dy: number }[] = [];
  let corner = 255;
  for (let at = 0; at < raw.length; at += width * height) {
    const data = Float32Array.from(raw.subarray(at, at + width * height));
    corner = Math.min(corner, data[width + 1], data[2 * width - 2], data[(height - 1) * width - 2], data[(height - 2) * width + 1]);
    moves.push(meter.add({ data, width, height }));
  }
  const changes = moves.slice(2).map((m, i) => Math.hypot(m.dx - moves[i + 1].dx, m.dy - moves[i + 1].dy));
  return { jitter: (1000 * Math.sqrt(changes.reduce((sum, v) => sum + v * v, 0) / changes.length)) / height, corner, frames: moves.length };
}

test('remegés elsimítása: nyugodt lesz a kép, a hang és a cím a helyén marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = fixture('remeg.mp4');
  await open(page, [film]);
  await useTool(page, 'Remegés elsimítása');
  await page.getByRole('button', { name: 'Erősen' }).click();
  await page.getByRole('button', { name: 'Elsimítom' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 40_000 });
  await expect(page.locator('.time')).toContainText('/ 0:03,0');
  const before = shake(film);
  const path = await save(page, info, 'Újrakódolás', 'remeg-vagott.mp4');
  const after = shake(path);
  expect(after.frames).toBe(before.frames);
  expect(after.jitter).toBeLessThan(before.jitter * 0.15);
  expect(after.corner).toBeGreaterThan(35); // nem maradt üres sarok
  // A 440 Hz-es hang végig szól.
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
  const loud = Array.from({ length: 11 }, (_, i) => Math.max(...new Int16Array(pcm.buffer.slice(pcm.byteOffset + 3200 * (i + 1), pcm.byteOffset + 3200 * (i + 2)))));
  expect(Math.min(...loud)).toBeGreaterThan(1500);
});

test('zöld háttér: a vászon helyén a választott kép, a beszélő érintetlen', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  await open(page, [fixture('zold.mp4')]);
  await useTool(page, 'Zöld háttér cseréje');
  const dialog = page.getByRole('dialog');
  const canvas = dialog.getByLabel('Így fog kinézni');
  const shown = (x: number, y: number) => canvas.evaluate((el: HTMLCanvasElement, [px, py]) => [...el.getContext('2d')!.getImageData(px * el.width, py * el.height, 1, 1).data].slice(0, 3), [x, y]);
  await expect.poll(async () => Math.min(...await shown(0.05, 0.5))).toBeGreaterThan(245); // magától megtalálta a zöldet; fehér az alap
  const photo = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xC03020:s=400x300', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']);
  await page.getByTestId('back-input').setInputFiles({ name: 'hatter.png', mimeType: 'image/png', buffer: photo });
  await expect.poll(async () => (await shown(0.05, 0.5))[1]).toBeLessThan(70);
  await dialog.getByRole('button', { name: 'Kicserélem a hátteret' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 40_000 });
  const path = await save(page, info, 'Gyors', 'zold-vagott.mp4');
  const far = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  for (const frame of [2, 25, 47]) {
    for (const crop of ['40:40:10:10', '40:40:590:20', '30:100:40:180', '30:60:590:200']) expect(far(colorAt(path, frame, crop), [192, 48, 32]), `${frame} ${crop}`).toBeLessThan(14);
  }
  expect(far(colorAt(path, 0, '30:30:305:150'), colorAt(fixture('zold.mp4'), 0, '30:30:305:150'))).toBeLessThan(14); // arc
  expect(far(colorAt(path, 0, '20:20:310:285'), colorAt(fixture('zold.mp4'), 0, '20:20:310:285'))).toBeLessThan(14); // fehér felirat
  // Sehol sem marad zöldes folt, a beszélő szélén sem.
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 28 });
  let green = 0;
  for (let i = 0; i < raw.length; i += 3) if (raw[i + 1] > raw[i] + 25 && raw[i + 1] > raw[i + 2] + 25) green++;
  expect(green / (raw.length / 3)).toBeLessThan(0.0005);
});

test('két kamera: hang alapján összeáll, a kép vált, a hang megszakítás nélkül szól', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  // Ugyanaz a hang, más kép, más képkockaszám; a második 0,73 másodperccel később indult.
  const noise = "anoisesrc=color=pink:seed=5:r=48000:d=9:a=0.6,volume='if(lt(mod(t*2.7+sin(t*5),1),0.4),1,0.15)':eval=frame";
  const film = (name: string, color: string, rate: number, skip: number, volume: number) => {
    const path = info.outputPath(name);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=320x180:r=${rate}:d=${9 - skip}`, '-f', 'lavfi', '-i', `${noise},atrim=start=${skip},asetpts=PTS-STARTPTS,volume=${volume}`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-g', '50', '-c:a', 'aac', '-b:a', '192k', path]);
    return path;
  };
  const [first, second] = [film('elso.mp4', '0x2040C0', 30, 0, 1), film('masodik.mp4', '0xC04020', 25, 0.73, 0.4)];
  const upload = (path: string) => ({ name: path.split('/').pop()!, mimeType: 'video/mp4', buffer: readFileSync(path) });
  await open(page, []);
  await page.getByTestId('file-input').setInputFiles(upload(first));
  await expect(page.locator('.clip')).toHaveCount(1);
  await useTool(page, 'Két kamera');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('camera-input').setInputFiles(upload(second));
  await expect(dialog.getByRole('button', { name: '2. kamera' })).toBeVisible({ timeout: 20_000 });
  for (const [time, camera] of [[2.01, '2'], [3.5, '1'], [5.03, '2'], [6.77, '1']] as const) {
    await slide(page, 'Hely a videóban', time);
    await dialog.getByRole('button', { name: `${camera}. kamera` }).click();
  }
  await expect(dialog).toContainText('A 2. kamera 2 részen látszik.');
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await expect(page.locator('.clip')).toHaveCount(5);
  await expect(page.locator('.time')).toContainText('/ 0:09,0');

  const path = await save(page, info, 'Újrakódolás', 'elso-vagott.mp4');
  const at = (time: number) => colorAt(path, Math.round(time * 30), '100:100:100:40');
  // A 25 és 30 kockás részek miatt kockára nem, csak a részek közepén nézzük a képet.
  const moments = await inspect(path);
  expect(moments.duration).toBeCloseTo(9, 1);
  expect(at(1)[2]).toBeGreaterThan(150);
  expect(at(2.7)[0]).toBeGreaterThan(150);
  expect(at(4)[2]).toBeGreaterThan(150);

  // A hang mindenhol ugyanannyival tér el az eredetitől: sem kihagyás, sem ismétlés nincs a váltásoknál.
  const [before, after] = [sound(first), sound(path)];
  const lags: number[] = [];
  for (let start = 9600; start < 8.4 * 48_000; start += 4800) {
    let [best, lag] = [-Infinity, 0];
    for (let shift = -1500; shift <= 1500; shift += 1) {
      let [sum, size] = [0, 1e-9];
      for (let i = 0; i < 2400; i += 3) {
        sum += after[start + i] * before[start + i + shift];
        size += before[start + i + shift] ** 2;
      }
      if (sum / Math.sqrt(size) > best) [best, lag] = [sum / Math.sqrt(size), shift];
    }
    lags.push(lag);
  }
  expect(Math.max(...lags) - Math.min(...lags), lags.join(' ')).toBeLessThanOrEqual(2);
  await page.getByRole('button', { name: 'Bezárás', exact: true }).click();

  // Később is módosítható, és egy gombbal visszavonható.
  await useTool(page, 'Két kamera');
  await expect(dialog).toContainText('A 2. kamera 2 részen látszik.');
  await dialog.getByRole('button', { name: 'Csak az 1. kamera' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
});

test('képernyőfelvétel: a kamera a sarokba kerül, és vágás után is együtt megy a képpel', async ({ page }, info) => {
  test.skip(!hasFfmpeg || info.project.name !== 'gep');
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Képernyőfelvétel' }).click();
  await page.getByRole('button', { name: 'Felvétel indítása' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Felvétel: 0:03' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Kész, állj' }).click();
  await expect(page.locator('.clip')).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Bevágás módosítása: Kamera' })).toBeVisible();
  const length = Number(/\/ 0:0(\d),(\d)/.exec(await page.locator('.time').innerText())!.slice(1).join('.'));
  expect(length).toBeGreaterThan(2.5);
  // Újratöltés után is megvan.
  await page.waitForTimeout(700);
  await page.reload();
  await recent(page).click();
  await expect(page.getByRole('button', { name: 'Bevágás módosítása: Kamera' })).toBeVisible();
});

test.describe('az ablakok külön töltődnek', () => {
  test.use({ serviceWorkers: 'block' }); // különben a már eltett példányt adná

  test('ha egy ablak nem tud betöltődni, a szerkesztő attól még megy', async ({ page }) => {
    await page.route(/SpeedDialog/, (route) => route.abort());
    await open(page);
    await useTool(page, 'Sebesség');
    const alert = page.getByRole('alert').filter({ hasText: 'nem sikerült betölteni' });
    await expect(alert).toBeVisible();
    await alert.getByRole('button', { name: 'Bezárás' }).click();
    await expect(alert).toHaveCount(0);
    await step(page, 15);
    await page.keyboard.press('s');
    await expect(page.locator('.clip')).toHaveCount(2);
  });

  test('amíg egy ablak töltődik, az Esc már bezárja', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/SpeedDialog/, async (route) => {
      await held;
      await route.continue();
    });
    await open(page);
    await useTool(page, 'Sebesség');
    await page.keyboard.press('Escape');
    release();
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await useTool(page, 'Sebesség');
    await expect(page.getByRole('dialog', { name: /Sebesség/ })).toBeVisible();
  });
});

test('kivágott részek: amit kidobtak, megnézhető és a helyére visszatehető', async ({ page }) => {
  await open(page, [sample]);
  await step(page, 60);
  await page.keyboard.press('s');
  await step(page, 90);
  await page.keyboard.press('s');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(page.locator('.time')).toContainText('/ 0:09,0');
  await useTool(page, 'Kivágott részek');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /0:03,0 hosszú/ }).click();
  await dialog.getByRole('button', { name: 'Lejátszás' }).click();
  await expect(dialog.getByRole('button', { name: 'Szünet' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Visszateszem a helyére' }).click();
  await expect(dialog).toContainText('Visszatettem ide: 0:02,0.');
  await expect(dialog).toContainText('minden benne van a videóban');
  await dialog.getByRole('button', { name: 'Bezárás' }).click();
  await expect(page.locator('.clip')).toHaveCount(3);
  await expect(page.locator('.time')).toContainText('0:02,0 / 0:12,0');
  // Újratöltés után is tudja, mi volt a felvétel: a teljesen kitörölt darab is visszajön.
  await page.keyboard.press('Delete');
  await page.waitForTimeout(700);
  await page.reload();
  await recent(page).click();
  await useTool(page, 'Kivágott részek');
  await expect(dialog.getByRole('button', { name: /0:03,0 hosszú/ })).toBeVisible();
});

test('több darab kijelölve: együtt mozdulnak, halkulnak, némulnak, és egy lépésben vonhatók vissza', async ({ page }) => {
  await open(page);
  for (const frame of [20, 20, 20]) {
    await step(page, frame);
    await page.keyboard.press('s');
  }
  await expect(page.locator('.clip')).toHaveCount(4);
  await useTool(page, 'Képes áttekintő');
  const dialog = page.getByRole('dialog');
  const cards = dialog.locator('.cards button');
  const names = () => cards.evaluateAll((els) => els.map((el) => el.querySelector('span')!.textContent));
  await dialog.getByRole('button', { name: 'Többet jelölök ki' }).click();
  await cards.nth(3).click(); // a lejátszófejnél lévő alapból ki van jelölve
  await expect(dialog).toContainText('0 darab kijelölve');
  await expect(dialog.getByRole('button', { name: 'Legelőre' })).toBeDisabled();
  await cards.nth(1).click();
  await cards.nth(3).click();
  await expect(dialog).toContainText('2 darab kijelölve');
  expect(await names()).toEqual(['1. 0:00,6', '2. 0:00,6', '3. 0:00,6', '4. 0:01,3']);
  await dialog.getByRole('button', { name: 'Legelőre' }).click();
  expect(await names()).toEqual(['1. 0:00,6', '2. 0:01,3', '3. 0:00,6', '4. 0:00,6']);
  await dialog.getByRole('button', { name: 'Halkabb' }).click();
  await expect(cards.nth(1)).toContainText('80%');
  await expect(cards.nth(2)).not.toContainText('%');
  await dialog.getByRole('button', { name: 'Némítás' }).click();
  await expect(cards.nth(0)).toContainText('néma');
  await expect(dialog.getByRole('button', { name: 'Hang vissza' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Törlés' }).click();
  await expect(cards).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.clip')).toHaveCount(4);
});

test('gyorsbillentyűk: J-K-L, ugrás vágásról vágásra, szélek levágása és a súgó', async ({ page }, info) => {
  test.skip(info.project.name === 'telefon');
  await open(page, [talk]);
  const at = async () => Number((await page.locator('.time strong').textContent())!.replace(/^0:0?/, '').replace(',', '.'));
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
  expect(await at()).toBeCloseTo(4, 1);
  await page.keyboard.press('s');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('ArrowUp');
  expect(await at()).toBeCloseTo(4, 1);
  await page.keyboard.press('ArrowUp');
  expect(await at()).toBe(0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.time strong')).toHaveText(/0:14,[56]/);
  await page.keyboard.press('j');
  expect(await at()).toBeCloseTo(9.6, 0);
  await page.keyboard.press('l');
  await expect(page.getByRole('button', { name: 'Szünet' })).toBeVisible();
  await page.keyboard.press('l');
  await page.keyboard.press('l');
  await expect(page.locator('.time em')).toHaveText('2×');
  expect(await page.locator('.stage video').evaluateAll((els) => els.some((el) => (el as HTMLVideoElement).playbackRate === 2))).toBe(true);
  await page.keyboard.press('k');
  await expect(page.getByRole('button', { name: 'Lejátszás' })).toBeVisible();
  await expect(page.locator('.time em')).toHaveCount(0);
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('q'); // az első másodperc lekerül
  await expect(page.locator('.time span')).toHaveText(/0:13,[56]/);
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('dialog').getByRole('tab', { name: 'Videó' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  await expect(page.getByRole('heading', { name: 'Gyorsbillentyűk' })).toBeVisible();
});

test('hullámforma: a beszéd magas, a szünet alacsony, és némításkor eltűnik', async ({ page }) => {
  await open(page, [talk]);
  const waves = page.locator('.wave');
  /** A hullám átlagos magassága a felvétel egy részén, a csempék képpontjaiból. */
  const height = (from: number, to: number) => waves.evaluateAll((els, [a, b]) => {
    const [film] = document.querySelectorAll('.clip-film');
    const width = film.getBoundingClientRect().width;
    let [sum, count] = [0, 0];
    for (const el of els as HTMLCanvasElement[]) {
      const { data, width: w, height: h } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
      for (let x = 0; x < w; x += 2) {
        const time = ((parseFloat(el.style.left) + (x / w) * el.getBoundingClientRect().width) / width) * 14.59;
        if (time < a || time > b) continue;
        let bar = 0;
        for (let y = 0; y < h; y++) if (data[4 * (y * w + x) + 3] > 200) bar++;
        if (bar > 0) [sum, count] = [sum + bar / h, count + 1];
      }
    }
    return count ? sum / count : 0;
  }, [from, to]);
  await expect.poll(() => height(0.2, 2)).toBeGreaterThan(0.45);
  const pauses = [await height(2.7, 3.7), await height(11.2, 13.2)];
  const speech = [await height(0.2, 2), await height(8, 9.5)];
  expect(Math.max(...pauses)).toBeLessThan(0.6 * Math.min(...speech));
  await useTool(page, 'Némítás');
  await expect(waves).toHaveCount(0);
});

test('mentett változat: visszaállítható, és folytatáskor magától is készül egy', async ({ page }) => {
  await open(page);
  await step(page, 30);
  await page.getByRole('button', { name: 'Kettévágás' }).first().click();
  await useTool(page, 'Mentett változatok');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Még nincs eltett változat.');
  await dialog.getByLabel('A változat neve').fill('Két darab');
  await dialog.getByRole('button', { name: 'Elteszem' }).click();
  await expect(dialog.getByRole('listitem')).toContainText('2 darab');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Delete');
  await expect(page.locator('.clip')).toHaveCount(1);
  await expect(page.locator('.summary')).toContainText('automatikusan mentve');
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await expect(page.locator('.clip')).toHaveCount(1);
  await useTool(page, 'Mentett változatok');
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await expect(dialog.getByRole('listitem').first()).toContainText('Amikor folytattad');
  await dialog.getByRole('listitem').filter({ hasText: 'Két darab' }).getByRole('button', { name: 'Visszaállítom' }).click();
  await expect(page.locator('.clip')).toHaveCount(2);
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
  await useTool(page, 'Mentett változatok');
  await dialog.getByRole('button', { name: 'Két darab törlése' }).click();
  await expect(dialog).not.toContainText('Két darab');
});

test('könnyű előnézet: a lejátszó a kis másolatot mutatja, a mentés az eredetiből készül', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  const big = scratch('nagy.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=2560x1440:r=30:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', big]);
  await open(page, [big]);
  await useTool(page, 'Könnyű előnézet');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2560×1440');
  await dialog.getByRole('button', { name: 'Elkészítem' }).click();
  await expect(dialog).toContainText('már van könnyű előnézete', { timeout: 40_000 });
  const width = () => page.locator('.stage video').evaluateAll((els) => Math.max(...els.map((el) => (el as HTMLVideoElement).videoWidth)));
  await expect.poll(width).toBe(960);
  await page.keyboard.press('Escape');
  await expect(page.locator('.summary')).toContainText('automatikusan mentve');
  await page.waitForTimeout(500);
  await page.reload();
  await recent(page).click();
  await expect.poll(width, { timeout: 10_000 }).toBe(960); // folytatáskor sem kell újra elkészíteni
  const path = await save(page, info, 'Gyors', 'nagy-vagott.mp4');
  const media = await openMedia(new Blob([readFileSync(path)]));
  expect(await media.video.getDisplayWidth()).toBe(2560);
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await useTool(page, 'Könnyű előnézet');
  await dialog.getByRole('button', { name: /Törlöm/ }).click();
  await expect.poll(width).toBe(2560);
});

/** Egyenletesen elmondott szavak, 0,25 másodpercenként; a | fél másodperc szünet. */
const spoken = (text: string, from = 0.3) => text.split(' ').flatMap((word) => {
  if (word === '|') {
    from += 0.5;
    return [];
  }
  const at = from;
  from += 0.25;
  return [{ text: word, from: at, to: at + 0.2, sure: 1 }];
});

test('ismételt mondatok: a félbehagyott változat kikerül, a választott marad', async ({ page }, info) => {
  test.skip(info.project.name === 'telefon');
  await fakeSpeech(page, spoken('Sziasztok, üdv nálam! | Ma megmutatom, hogyan | Jaj, még egyszer. | Ma megmutatom, hogyan kell kenyeret sütni. | Kezdjük a liszttel, aztán jöhet a víz.'));
  await open(page, [talk]);
  await useTool(page, 'Ismételt mondatok');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await dialog.getByRole('button', { name: 'Leírom a videót' }).click({ timeout: 10_000 });
  await expect(dialog.getByRole('group')).toHaveCount(1);
  await expect(dialog.locator('legend')).toContainText('2 változat');
  await dialog.getByRole('radio', { name: 'Ma megmutatom, hogyan kell kenyeret sütni.' }).check();
  await expect(dialog.locator('.struck')).toHaveText('Ma megmutatom, hogyan Jaj, még egyszer.');
  await dialog.getByRole('radio', { name: 'Maradjon mind' }).check();
  await expect(dialog.getByRole('button', { name: 'Kivágom a többit' })).toBeDisabled();
  await dialog.getByRole('radio', { name: 'Ma megmutatom, hogyan kell kenyeret sütni.' }).check();
  await dialog.getByRole('button', { name: 'Kivágom a többit' }).click();
  await expect(page.locator('.clip')).toHaveCount(2);
  await expect(page.locator('.time span')).toHaveText(/0:11,8/); // 2,7 mp: a félbehagyott mondat, a közbeszólás és a szünetük
});

test('szöveg: kereshető, és a megjelölt szó helyén sípszó szól, a feliratban csillag áll', async ({ page }, info) => {
  test.skip(!hasFfmpeg || info.project.name === 'telefon');
  await fakeSpeech(page, spoken('Ez itt egy árvíztűrő mondat. | Ez pedig a titkos szó, amit nem szabad hallani. | Az árvíztűrő újra itt van.'));
  await open(page, [talk]);
  await useTool(page, 'Szöveg');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await dialog.getByRole('button', { name: 'Leírom a videót' }).click({ timeout: 10_000 });
  const search = dialog.getByRole('searchbox');
  await search.fill('ARVIZ');
  await expect(dialog.getByRole('search')).toContainText('1 / 2');
  await expect(dialog.locator('.here')).toHaveText('árvíztűrő ');
  await search.press('Enter');
  await expect(dialog.getByRole('search')).toContainText('2 / 2');
  await expect(dialog.getByRole('slider', { name: 'Hely a videóban' })).toHaveValue(/^5/);
  await search.fill('nincs ilyen szöveg');
  await expect(dialog.getByRole('search')).toContainText('Nincs ilyen');
  await search.fill('a titkos');
  await expect(dialog.locator('.here')).toHaveCount(2);
  await dialog.getByText('titkos', { exact: false }).last().click();
  await dialog.getByRole('button', { name: 'Kisípolom' }).click();
  await expect(page.getByRole('button', { name: 'Hang módosítása: Sípszó' })).toBeVisible();

  const path = await save(page, info, 'Gyors', 'beszed-zajos-vagott.mp4');
  const heard = sound(path);
  /** Az 1 kHz-es hang ereje 50 ezredmásodpercben, és ami rajta kívül szól, decibelben. */
  const split = (from: number) => {
    const part = heard.subarray(Math.round(from * 48_000), Math.round(from * 48_000) + 2400);
    const [re, im] = [Math.cos, Math.sin].map((f) => (2 / part.length) * part.reduce((sum, v, i) => sum + v * f((2 * Math.PI * i) / 48), 0));
    const rest = part.reduce((sum, v, i) => sum + (v - re * Math.cos((2 * Math.PI * i) / 48) - im * Math.sin((2 * Math.PI * i) / 48)) ** 2, 0) / part.length;
    return [10 * Math.log10((re ** 2 + im ** 2) / 2 + 1e-12), 10 * Math.log10(rest + 1e-12)];
  };
  const at = 0.3 + 5 * 0.25 + 0.5 + 3 * 0.25; // „titkos”
  for (const time of [at + 0.03, at + 0.12]) {
    const [beep, rest] = split(time);
    expect(beep).toBeGreaterThan(-25);
    expect(rest).toBeLessThan(-55); // a beszédből semmi sem marad
  }
  for (const time of [at - 0.15, at + 0.35]) expect(split(time)[0]).toBeLessThan(-40);

  await page.getByRole('button', { name: 'Bezárás', exact: true }).click();
  await useTool(page, 'Felirat');
  await dialog.getByRole('button', { name: 'Felirat készítése' }).click();
  await expect(dialog.getByRole('textbox').nth(1)).toHaveValue(/^Ez pedig a \*\*\* szó, amit/);
});

test('fejezetcím a képen: a fejezet elején megjelenik, és a kész videóba is bekerül', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [fixture('sotet.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Leírás');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox', { name: /A fejezetcím a képen/ })).toHaveCount(0);
  await slide(page, 'Hely a videóban', 1);
  await dialog.getByRole('button', { name: /Új fejezet itt/ }).click();
  await dialog.getByRole('textbox', { name: '2. fejezet címe' }).fill('Hozzávalók');
  await dialog.getByRole('checkbox', { name: /A fejezetcím a képen/ }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Fejezet módosítása: Hozzávalók' })).toBeVisible();
  const path = await save(page, info, 'Gyors', 'sotet-vagott.mp4');
  /** Fehér képpontok a kép alsó harmadában. */
  const white = (frame: number) => [...execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `select=eq(n\\,${frame}),crop=iw:ih/3:0:2*ih/3,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'])].filter((v) => v > 200).length;
  expect(white(20)).toBeLessThan(10);
  expect(white(60)).toBeGreaterThan(150);
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.getByRole('button', { name: 'Fejezet módosítása: Hozzávalók' }).click();
  await expect(dialog.getByRole('textbox', { name: '2. fejezet címe' })).toHaveValue('Hozzávalók');
});

test('tempóellenőrzés: megtalálja, hol áll sokáig a kép, és ráközelítéssel megtörhető', async ({ page }) => {
  test.skip(!hasFfmpeg);
  const film = scratch('tempo.mp4');
  // 15 másodperc változatlan kép, aztán kétmásodpercenként más.
  const colors = ['gray', 'navy', 'orange', 'green', 'white'];
  execFileSync('ffmpeg', ['-v', 'error', ...colors.flatMap((c, i) => ['-f', 'lavfi', '-i', `color=c=${c}:s=320x180:r=15:d=${i ? 2 : 15}`]), '-filter_complex', `concat=n=${colors.length}:v=1`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', film]);
  await open(page, [film]);
  await useTool(page, 'Tempóellenőrzés');
  const dialog = page.getByRole('dialog');
  const parts = dialog.getByRole('list', { name: 'Hosszú részek' }).getByRole('listitem');
  await expect(dialog).toContainText('Nincs ilyen rész', { timeout: 15_000 }); // alapból 20 másodperc számít hosszúnak
  await dialog.getByRole('button', { name: '10 mp' }).click();
  await expect(parts).toHaveCount(1);
  await expect(parts).toContainText(/1[4-6] mp változás nélkül/);
  await dialog.getByRole('button', { name: 'Ráközelítek' }).click();
  await expect(dialog).toContainText('Nincs ilyen rész');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Ráközelítés módosítása/ })).toBeVisible();
});

test('több zene: a megadott ponton vált, később elhallgat, és a kész videóban is', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = scratch('nema.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=teal:s=320x180:r=15:d=14', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '14', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film]);
  const songs = [330, 880].map((hz) => {
    const path = scratch(`zene${hz}.wav`);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=f=${hz}:r=48000:d=8`, '-ac', '2', path]);
    return path;
  });
  await open(page, [film]);
  await useTool(page, 'Háttérzene');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('music-input').setInputFiles(songs[0]);
  await expect(dialog).toContainText('zene330');
  await expect(dialog.getByRole('button', { name: /Innentől/ })).toHaveCount(0); // a videó elején az első zene szól
  await page.keyboard.press('Escape');
  const later = async (seconds: number) => {
    await step(page, 15 * seconds);
    await useTool(page, 'Háttérzene');
  };
  await later(5);
  await page.getByTestId('more-music-input').setInputFiles(songs[1]);
  await expect(dialog.getByRole('list', { name: 'Zeneváltások' })).toContainText('0:05 utánzene880');
  await dialog.getByRole('combobox', { name: 'zene880 hangereje' }).selectOption('Hangos');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Zene módosítása/ })).toHaveCount(2);
  await later(5);
  await dialog.getByRole('button', { name: 'Innentől ne szóljon' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await page.keyboard.press('Escape');

  const path = await save(page, info, 'Gyors', 'nema-vagott.mp4');
  const band = (hz: number, from: number) => {
    const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', '1', '-i', path, '-af', `bandpass=f=${hz}:w=40,volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' });
    return Number(/mean_volume: (-?[\d.]+|-inf) dB/.exec(stderr)![1].replace('-inf', '-99'));
  };
  const [first, second] = [[330, 880].map((hz) => band(hz, 2)), [330, 880].map((hz) => band(hz, 7.5))];
  expect(first[0]).toBeGreaterThan(-25);
  expect(first[1]).toBeLessThan(-50);
  expect(second[0]).toBeLessThan(-50);
  expect(second[1]).toBeGreaterThan(-25);
  expect(Math.max(...[330, 880].map((hz) => band(hz, 12.5)))).toBeLessThan(-55);
});

test('teltebb beszédhang: mélyebb tónus, közel azonos hangerő, és megjegyzi', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [talk]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('checkbox', { name: /Teltebb beszédhang/ }).check();
  await page.keyboard.press('Escape');
  const path = await save(page, info, 'Gyors', 'beszed-zajos-vagott.mp4');
  expect(Math.abs(lufs(path) - lufs(talk))).toBeLessThan(2.5);
  const low = (file: string) => {
    const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'highpass=f=110,lowpass=f=200,volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
    return Number(/mean_volume: (-?[\d.]+) dB/.exec(stderr)![1]);
  };
  expect(low(path) - low(talk)).toBeGreaterThan(1);
  expect(Math.abs(offset(sound(talk), sound(path)))).toBeLessThanOrEqual(240);
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Teltebb beszédhang/ })).toBeChecked();
});

test('Shorts feliratstílusok: a felpattanó szó csak kimondva jelenik meg, a sávos színes hátteret kap', async ({ page }, info) => {
  test.skip(!hasFfmpeg || info.project.name === 'telefon');
  test.setTimeout(90_000);
  await fakeSpeech(page, [{ text: 'Szép', from: 0.5, to: 0.9, sure: 1 }, { text: 'napot.', from: 1.2, to: 1.6, sure: 1 }]);
  await open(page, [fixture('sotet.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  const box = page.getByRole('region', { name: 'Felirat' });
  await box.getByRole('button', { name: 'Letöltöm' }).click();
  await box.getByRole('button', { name: 'Felirat készítése' }).click({ timeout: 10_000 });
  await box.getByRole('button', { name: 'Felpattanó' }).click();
  const make = async () => {
    await page.getByRole('button', { name: 'Shorts elkészítése' }).click();
    await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 40_000 });
    return collect(page, info, 'sotet-shorts.mp4');
  };
  /** Hány fehér és sárga képpont van a felirat sávjának bal és jobb felén. */
  const count = (path: string, frame: number) => {
    const rgb = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `select=eq(n\\,${frame}),crop=720:160:0:690`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
    const out = { white: [0, 0], yellow: 0 };
    for (let i = 0; i < rgb.length; i += 3) {
      if (rgb[i] > 220 && rgb[i + 1] > 170 && rgb[i + 2] < 120) out.yellow++;
      else if (Math.min(rgb[i], rgb[i + 1], rgb[i + 2]) > 220) out.white[(i / 3) % 720 < 360 ? 0 : 1]++;
    }
    return out;
  };
  const pop = await make();
  const [alone, both] = [count(pop, 30), count(pop, 45)];
  expect(alone.white[0]).toBeGreaterThan(600);
  expect(alone.white[1]).toBeLessThan(50);
  expect(both.white[1]).toBeGreaterThan(600);

  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await expect(box.getByRole('button', { name: 'Felpattanó' })).toHaveAttribute('aria-pressed', 'true');
  await box.getByRole('button', { name: 'Sávos' }).click();
  const band = count(await make(), 30);
  expect(band.yellow).toBeGreaterThan(8000);
  expect(band.white[0] + band.white[1]).toBeLessThan(300);
});

test('új átmenetek: a két kép együtt csúszik, a lejátszóban és mindkét mentésben ugyanúgy', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  const film = scratch('ketszin.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xC02020:s=640x360:r=30:d=1.5', '-f', 'lavfi', '-i', 'color=c=0x2040C0:s=640x360:r=30:d=1.5', '-filter_complex', 'concat=n=2:v=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', film]);
  await open(page, [film]);
  await step(page, 30);
  await page.keyboard.press('s');
  await step(page, 30);
  await page.keyboard.press('s');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(page.locator('.clip')).toHaveCount(2); // egy másodperc piros, egy másodperc kék
  await useTool(page, 'Átmenet');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Oldalra csúszik' }).click();
  await dialog.getByRole('button', { name: '1 mp' }).click();
  await dialog.getByRole('button', { name: 'Kész' }).click();
  /** Mennyire piros, illetve kék egy pont: 1 = piros, 0 = kék. */
  const red = ([r, , b]: number[]) => (r - b + 160) / 320;
  /** Hol van a két kép határa: a távozó kép ennyi része van még bent. */
  const edge = (frame: number) => {
    const p = (frame / 30 - 0.5) / 1;
    return 1 - (p < 0.5 ? (2 * p) ** 2.5 / 2 : 1 - (2 - 2 * p) ** 2.5 / 2);
  };
  // A lejátszóban.
  await page.keyboard.press('Home');
  await step(page, 24);
  await page.waitForTimeout(300);
  const stage = (await page.locator('.stage').boundingBox())!;
  const scale = Math.min(stage.width / 640, stage.height / 360);
  const look = async (x: number) => {
    const shot = info.outputPath('pont.png');
    await page.screenshot({ path: shot, clip: { x: stage.x + stage.width / 2 + (x - 0.5) * 640 * scale - 4, y: stage.y + stage.height / 2, width: 8, height: 8 } });
    return red([...execFileSync('ffmpeg', ['-v', 'error', '-i', shot, '-vf', 'scale=1:1:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])]);
  };
  expect(await look(edge(24) - 0.06)).toBeGreaterThan(0.85);
  expect(await look(edge(24) + 0.06)).toBeLessThan(0.15);
  for (const mode of ['Gyors', 'Újrakódolás'] as const) {
    const path = await save(page, info, mode, 'ketszin-vagott.mp4');
    for (const frame of [20, 26, 30, 34, 40]) {
      const at = edge(frame + 0.5);
      const point = (x: number) => red(colorAt(path, frame, `8:40:${Math.round(Math.min(0.98, Math.max(0, x)) * 640)}:160`));
      if (at > 0.1) expect(point(at - 0.08), `${mode} ${frame} bal`).toBeGreaterThan(0.85);
      if (at < 0.9) expect(point(at + 0.06), `${mode} ${frame} jobb`).toBeLessThan(0.15);
    }
    expect(red(colorAt(path, 10, '40:40:580:100')), mode).toBeGreaterThan(0.9);
    expect(red(colorAt(path, 50, '40:40:10:100')), mode).toBeLessThan(0.1);
    await page.getByRole('button', { name: 'Bezárás' }).click();
  }
});

test('összeszínezés: a másik felvétel színei a mintához igazodnak, a lejátszóban és a kész videóban is', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const [good, warm] = [scratch('jo.mp4'), scratch('meleg.mp4')];
  const source = ['-v', 'error', '-ss', '4', '-t', '1.5', '-i', join(import.meta.dirname, '../../public/minta.mp4'), '-an'];
  // Felcímkézve, különben az ffmpeg és a böngésző más színtáblával értelmezné.
  const coded = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  execFileSync('ffmpeg', [...source, ...coded, good]);
  execFileSync('ffmpeg', [...source, '-vf', 'colorchannelmixer=rr=1.18:gg=1:bb=0.72', ...coded, warm]);
  await open(page, [good, warm]);
  await useTool(page, 'Felvételek összeszínezése');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: /jo/ })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Beállítom' }).click();
  await page.keyboard.press('End');
  await expect.poll(() => page.locator('.stage video').evaluateAll((els) => els.some((el) => (el as HTMLElement).style.filter.includes('#grade-')))).toBe(true);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Gyors' })).toBeDisabled();
  await page.keyboard.press('Escape');
  const path = await save(page, info, 'Újrakódolás', 'jo-vagott.mp4');
  const far = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  for (const crop of ['300:120:100:20', '300:120:800:560', '200:100:500:330']) {
    const wanted = colorAt(good, 20, crop);
    expect(far(colorAt(warm, 20, crop), wanted), crop).toBeGreaterThan(18);
    expect(far(colorAt(path, 45 + 20, crop), wanted), crop).toBeLessThan(0.5 * far(colorAt(warm, 20, crop), wanted));
    expect(far(colorAt(path, 20, crop), wanted), crop).toBeLessThan(5); // a minta érintetlen
  }
});

test('szemcsés kép tisztítása: a zaj nagy része eltűnik, a részletek maradnak', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  const [clean, noisy] = [scratch('tiszta.mp4'), scratch('szemcses.mp4')];
  execFileSync('ffmpeg', ['-v', 'error', '-t', '1', '-i', fixture('arc-mozog.mp4'), '-an', '-vf', 'scale=320:180', '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', clean]);
  execFileSync('ffmpeg', ['-v', 'error', '-i', clean, '-vf', 'noise=alls=20:allf=t', '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', noisy]);
  await open(page, [noisy]);
  await useTool(page, 'Szemcsés kép tisztítása');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Megtisztítom' }).click({ timeout: 15_000 });
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  const path = await save(page, info, 'Gyors', 'szemcses-vagott.mp4');
  const psnr = (file: string) => Number(/average:([\d.]+)/.exec(spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-i', clean, '-lavfi', '[0][1]psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)![1]);
  expect(psnr(path)).toBeGreaterThan(psnr(noisy) + 4);
});

test('osztott képernyő: balra a saját videó, jobbra a választott kép, a hang marad; csúszkával is', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  await open(page);
  const red = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xC03020:s=400x300', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']);
  const make = async (layout: string) => {
    await useTool(page, 'Osztott képernyő');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: layout }).click();
    await expect(dialog.getByRole('button', { name: 'Összerakom' })).toBeDisabled();
    await page.getByTestId('split-input').setInputFiles({ name: 'piros.png', mimeType: 'image/png', buffer: red });
    await dialog.getByRole('button', { name: 'Összerakom' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 40_000 });
    return save(page, info, 'Gyors');
  };
  const grey = (frame: number) => colorAt(video, frame, '40:60:10:10')[0];
  const side = await make('Egymás mellett');
  for (const frame of [5, 60]) {
    for (const v of colorAt(side, frame, '40:60:10:10')) expect(Math.abs(v - grey(frame))).toBeLessThan(6);
    const [r, g, b] = colorAt(side, frame, '40:60:80:20');
    expect(Math.abs(r - 192) + Math.abs(g - 48) + Math.abs(b - 32)).toBeLessThan(25);
  }
  expect((await inspect(side)).audioDuration!).toBeGreaterThan(3);
  await page.getByRole('button', { name: 'Bezárás', exact: true }).click();
  await page.keyboard.press('Control+z');
  const slider = await make('Előtte-utána');
  // A határ jobbról indul, a darab közepén ér balra.
  expect(Math.abs(colorAt(slider, 2, '60:20:30:10')[0] - grey(2))).toBeLessThan(8);
  expect(colorAt(slider, 50, '60:20:50:10')[0]).toBeGreaterThan(175);
  expect(Math.abs(colorAt(slider, 97, '60:20:30:10')[1] - grey(97))).toBeLessThan(8);
});

test('felvétel súgógéppel: a szöveg gördül, a felvétel rögtön vágható', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Felvétel súgógéppel' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('A szöveged').fill(Array.from({ length: 30 }, (_, i) => `szó${i}`).join(' '));
  await expect(dialog).toContainText('30 szó, ebben a tempóban kb. 0:15.');
  await dialog.getByRole('button', { name: 'Gyors' }).click();
  await expect(dialog).toContainText('kb. 0:12.');
  await dialog.getByRole('button', { name: 'Tovább a kamerához' }).click();
  await expect.poll(() => dialog.getByLabel('A kamera képe').evaluate((el: HTMLVideoElement) => el.videoWidth)).toBeGreaterThan(300);
  await dialog.getByRole('button', { name: 'Felvétel indítása' }).click();
  const roll = dialog.getByLabel('A szöveged', { exact: true });
  const at = () => roll.evaluate((el) => el.scrollTop);
  await expect(dialog.getByRole('button', { name: 'Kész' })).toBeVisible({ timeout: 8_000 });
  await expect.poll(at, { timeout: 5_000 }).toBeGreaterThan(20);
  await dialog.getByRole('button', { name: 'Szöveg áll' }).click();
  await page.waitForTimeout(200);
  const held = await at();
  await page.waitForTimeout(500);
  expect(Math.abs(await at() - held)).toBeLessThan(2);
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await expect(page.locator('.clip')).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator('.summary')).toContainText('Kamerafelvétel');
  // A szöveget megjegyzi.
  await useTool(page, 'Felvétel súgógéppel');
  await expect(dialog.getByLabel('A szöveged')).toHaveValue(/^szó0 szó1/);
});

test('szöveg az ember mögött: a szöveg látszik mellette, őt viszont nem takarja', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  await open(page, [fixture('arc-mozog.mp4')]);
  for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowRight'); // itt az ember a kép közepén van
  await useTool(page, 'Szöveg az ember mögött');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Elkészítem' })).toBeDisabled();
  await dialog.getByLabel('Szöveg', { exact: true }).fill('HELLÓKA');
  await dialog.getByRole('button', { name: 'Piros' }).click();
  await dialog.getByRole('button', { name: '3 mp' }).click();
  await dialog.getByRole('button', { name: 'Elkészítem' }).click({ timeout: 30_000 });
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator('.clip')).toHaveCount(3);
  await expect(page.locator('.time span')).toHaveText(/0:0(6,0|5,9)/);
  const path = await save(page, info, 'Gyors', 'arc-mozog-vagott.mp4');
  /** Hány élénkpiros képpont van egy téglalapban, arányosan. */
  const red = (file: string, frame: number, crop: string) => {
    const rgb = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${frame}),crop=${crop}`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
    let count = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i] > 190 && rgb[i + 1] < 130 && rgb[i + 2] < 110) count++;
    return count / (rgb.length / 3);
  };
  const frame = 12 * 3.5;
  expect(red(path, frame, '440:130:20:40')).toBeGreaterThan(0.12);
  // Az arc helyén nincs szöveg; ugyanott az eredeti és a kész kép egyforma.
  const face = '50:60:156:80';
  expect(red(path, frame, face)).toBeLessThan(0.02);
  const far = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  expect(far(colorAt(path, frame, face), colorAt(fixture('arc-mozog.mp4'), frame, face))).toBeLessThan(8);
  expect(red(path, 12, '440:130:20:40')).toBeLessThan(0.01); // előtte még nincs ott
});

test('képes áttekintő: húzással és gombbal is átrendezhető', async ({ page, isMobile }) => {
  await open(page, [sample]);
  for (const count of [60, 60]) {
    await step(page, count);
    await page.keyboard.press('s');
  }
  await useTool(page, 'Képes áttekintő');
  const dialog = page.getByRole('dialog');
  const names = async () => (await dialog.locator('.cards button').allInnerTexts()).map((t) => t.replace(/^\d\.\s*/, '').trim());
  await expect.poll(names).toEqual(['0:02,0', '0:02,0', '0:07,9']);
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const grip = (await dialog.locator('.grip').nth(2).boundingBox())!;
  const first = (await dialog.locator('.cards button').first().boundingBox())!;
  if (isMobile) {
    await dialog.getByRole('button', { name: /^3\. darab/ }).click();
    await dialog.getByRole('button', { name: 'Előrébb' }).click();
    await dialog.getByRole('button', { name: 'Előrébb' }).click();
  } else {
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2, { steps: 6 });
    await expect.poll(names).toEqual(['0:07,9', '0:02,0', '0:02,0']); // már húzás közben
    await page.mouse.up();
  }
  await expect.poll(names).toEqual(['0:07,9', '0:02,0', '0:02,0']);
  await expect(dialog.getByRole('button', { name: 'Előrébb' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Ide ugrom' }).click();
  await expect(page.locator('.time')).toContainText('0:00,0 / 0:12,0');
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  if (isMobile) await page.getByRole('button', { name: 'Visszavonás' }).click();
  await useTool(page, 'Képes áttekintő');
  await expect.poll(names).toEqual(['0:02,0', '0:02,0', '0:07,9']);
});

test('jegyzet: az idősávon látszik, módosítható, és a kész videóba nem kerül bele', async ({ page }, info) => {
  await open(page);
  await step(page, 30);
  await useTool(page, 'Jegyzet');
  await page.getByLabel('Mit kell itt még megcsinálni?').fill('ide kell egy kép');
  await page.getByRole('button', { name: 'Felírom ide: 0:01,0' }).click();
  const mark = page.getByRole('button', { name: 'Jegyzet módosítása: ide kell egy kép' });
  await expect(mark).toBeVisible();
  if (hasFfmpeg) expect(frames(await save(page, info, 'Gyors'))).toEqual(range(0, 100));
  else return;
  await page.getByRole('button', { name: 'Bezárás', exact: true }).click();
  await mark.click();
  await page.getByRole('button', { name: 'Megvan, törlöm' }).click();
  await expect(mark).toHaveCount(0);
});

test('beállítás átvitele: a hangerő a többi darabra is átkerül', async ({ page }) => {
  await open(page);
  await step(page, 30);
  await page.keyboard.press('s');
  await useTool(page, 'Hangerő');
  await page.getByRole('slider', { name: 'Hangerő' }).fill('150');
  await page.getByRole('button', { name: 'Beállítom' }).click();
  await useTool(page, 'Beállítás átvitele');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox', { name: /Hangerő\s*150%/ })).toBeChecked(); // csak az van bejelölve, ami itt más
  await expect(dialog.getByRole('checkbox', { name: /Sebesség/ })).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Átviszem 1 darabra' }).click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await useTool(page, 'Hangerő');
  await expect(page.getByRole('slider', { name: 'Hangerő' })).toHaveValue('150');
});

test('ellenőrzés mentés előtt: megtalálja a fekete képet és a hosszú csendet, és kivágja', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  const film = info.outputPath('hibas.mp4');
  // 2–3 mp között fekete; 6 és 12 mp között csend, előtte-utána szaggatott hang.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', "testsrc2=s=320x180:r=30:d=15,drawbox=c=black:t=fill:enable='between(t,2,2.999)'", '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*300*t)*gt(sin(2*PI*1.5*t),0)*not(between(t,6,12))+0.0005*(random(0)-0.5)':s=48000:d=15", '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-g', '45', '-c:a', 'aac', film]);
  await open(page, []);
  await page.getByTestId('file-input').setInputFiles({ name: 'hibas.mp4', mimeType: 'video/mp4', buffer: readFileSync(film) });
  await expect(page.locator('.clip')).toHaveCount(1);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('button', { name: /Előbb átnézem/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Ellenőrzés' });
  await expect(dialog.getByRole('status')).toContainText('2 dolgot találtam', { timeout: 20_000 });
  await expect(dialog).toContainText(/Fekete kép\s*0:0(2,0|1,9) · 0:01,[01]/);
  await expect(dialog).toContainText(/Hosszú csend\s*0:0[56],\d · 0:06,\d/);
  await dialog.getByRole('checkbox', { name: /Fekete kép kivágása/ }).check();
  await dialog.getByRole('button', { name: 'Kivágom a jelölteket' }).click();
  await expect(page.locator('.time')).toContainText(/\/ 0:1(4,0|3,9)/);
  // Másodszorra már csak a csend van.
  await useTool(page, 'Ellenőrzés mentés előtt');
  await expect(dialog.getByRole('status')).toContainText('1 dolgot találtam', { timeout: 20_000 });
  await dialog.getByRole('button', { name: /^Megnézem: Hosszú csend/ }).click();
  await expect(page.locator('.time')).toContainText(/^0:0[45]/);
});

/** Gépen a kiválasztott „helyre” ment, telefonon letölt: mindkettőből a kész fájl. */
async function made(page: Page, info: TestInfo, heading: string, name: string) {
  await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 30_000 });
  return collect(page, info, name);
}

test('csak a hang mentése: M4A, a vágott videó hangjával', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page);
  await step(page, 30);
  await page.keyboard.press('s');
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('radio', { name: 'Csak a hang' }).check();
  await page.getByRole('button', { name: 'Hangfájl elkészítése' }).click();
  const path = await made(page, info, 'Kész a hangfájl', 'h264-aac-hang.m4a');
  const info2 = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-show_entries', 'format=duration', '-of', 'json', path], { encoding: 'utf8' })) as { streams: { codec_type: string; codec_name: string }[]; format: { duration: string } };
  expect(info2.streams).toEqual([{ codec_name: 'aac', codec_type: 'audio' }]);
  expect(Number(info2.format.duration)).toBeCloseTo(1, 1);
});

test('mentés megadott méretre: belefér, és megmondja, mekkora lesz a felbontás', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = info.outputPath('zajos.mp4');
  // Zajos kép: korlát nélkül jóval nagyobb lenne.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=5,noise=alls=25:allf=t', '-f', 'lavfi', '-i', 'sine=f=300:r=48000:d=5', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-c:a', 'aac', film]);
  expect(statSync(film).size).toBeGreaterThan(5e6);
  await open(page, []);
  await page.getByTestId('file-input').setInputFiles({ name: 'zajos.mp4', mimeType: 'video/mp4', buffer: readFileSync(film) });
  await expect(page.locator('.clip')).toHaveCount(1);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('radio', { name: 'Újrakódolás' }).check();
  await page.getByRole('spinbutton', { name: 'Legfeljebb ennyi MB' }).fill('2'); // a zaj miatt elsőre nem fog beleférni
  await expect(page.getByRole('status')).toContainText('720p');
  await page.getByRole('button', { name: 'Videó elkészítése' }).click();
  const path = await made(page, info, 'Kész a videó', 'zajos-vagott.mp4');
  expect(statSync(path).size).toBeLessThan(2e6);
  expect(statSync(path).size).toBeGreaterThan(0.6e6);
  expect((await inspect(path)).duration).toBeCloseTo(5, 0);
});

test('záróképernyő: a végére kerül, cserélhető, és gyors mentéssel is benne van', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  await open(page, [sample]);
  await useTool(page, 'Záróképernyő');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Egy szín' }).click();
  await dialog.getByRole('button', { name: 'Sárga' }).click();
  await dialog.getByRole('button', { name: '10 mp' }).click();
  await expect(dialog).toContainText('a tiéd ezzel együtt 22 másodperc');
  await dialog.getByRole('button', { name: 'A videó végére teszem' }).click();
  await expect(page.locator('.clip')).toHaveCount(2, { timeout: 15_000 });
  await expect(page.locator('.time')).toContainText('/ 0:22,0');
  await useTool(page, 'Záróképernyő');
  await dialog.getByRole('button', { name: 'Kék' }).click();
  await dialog.getByRole('button', { name: 'Kicserélem' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('.clip')).toHaveCount(2);
  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  const [r, g, b] = colorAt(path, 400, '60:40:20:660');
  expect(Math.max(Math.abs(r - 0x4a), Math.abs(g - 0xa8), Math.abs(b - 0xff))).toBeLessThan(12);
  expect((await inspect(path)).duration).toBeCloseTo(22, 1);
  await page.getByRole('button', { name: 'Bezárás', exact: true }).click();
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
});

test('bélyegkép-szerkesztő: húzható feliratok, nyíl, és változatok egymás mellett', async ({ page }) => {
  await open(page, [sample]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Bélyegkép');
  await page.getByRole('textbox', { name: 'Felirat' }).fill('NAPLEMENTE');
  const canvas = page.getByLabel('Bélyegkép', { exact: true }).and(page.locator('canvas'));
  await expect(canvas).toHaveCSS('visibility', 'visible', { timeout: 10_000 });
  await page.getByRole('button', { name: '1. felirat színe: Sárga' }).click();
  /** Hol van a sárga felirat közepe, a kép magasságának arányában. */
  const middle = () => canvas.evaluate((el: HTMLCanvasElement) => {
    const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
    let [sum, count] = [0, 0];
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 255) + Math.abs(data[i + 1] - 210) + Math.abs(data[i + 2] - 63) < 8) [sum, count] = [sum + Math.floor(i / 4 / el.width), count + 1];
    return count > 2000 ? sum / count / el.height : null;
  });
  await expect.poll(middle).toBeGreaterThan(0.7);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.85);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.45, { steps: 5 });
  await page.mouse.up();
  await expect.poll(middle).toBeLessThan(0.55);

  await page.getByRole('button', { name: 'Új változat' }).click();
  await page.getByRole('textbox', { name: 'Felirat' }).fill('');
  await page.getByRole('button', { name: 'Nyíl rajzolása' }).click();
  await expect(canvas).toHaveCSS('visibility', 'visible');
  await canvas.scrollIntoViewIfNeeded();
  const again = (await canvas.boundingBox())!;
  await page.mouse.move(again.x + again.width * 0.2, again.y + again.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(again.x + again.width * 0.6, again.y + again.height * 0.5, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Nyíl törlése' })).toBeVisible();
  await expect.poll(middle).toBeNull();
  await page.getByRole('button', { name: 'A változat', exact: true }).click();
  await expect.poll(middle).toBeLessThan(0.55);

  // A tervek a projektben maradnak.
  await page.getByRole('button', { name: 'Bezárás' }).click();
  await page.waitForTimeout(600);
  await page.reload();
  await recent(page).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Bélyegkép');
  await page.getByRole('button', { name: 'Mind a 2 változat' }).click();
  await expect(page.getByRole('heading', { name: 'Kész mind a 2 bélyegkép' })).toBeVisible({ timeout: 15_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Letöltés' }).nth(1).click()]);
  expect(download.suggestedFilename()).toBe('minta-belyegkep-B.jpg');
});

test('leírás: a fejezetek és a minden videónál ugyanaz a rész egyben másolható', async ({ page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, [sample]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Leírás');
  await page.getByLabel('Miről szól a videó?').fill('Őszi túra.');
  await page.getByLabel('Minden videónál ugyanaz').fill('Írj: pelda@pelda.hu');
  await slide(page, 'Hely a videóban', 6);
  await page.getByRole('button', { name: /^Új fejezet itt/ }).click();
  await page.getByLabel('2. fejezet címe').fill('Hajók');
  const text = 'Őszi túra.\n\n0:00 Bevezető\n0:06 Hajók\n\nÍrj: pelda@pelda.hu';
  await expect(page.getByRole('textbox', { name: 'A kész leírás' })).toHaveValue(text);
  await page.getByRole('button', { name: 'Leírás másolása' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  // Új videónál az állandó rész megmarad, a többi nem.
  await open(page, [video]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Leírás');
  await expect(page.getByRole('textbox', { name: 'A kész leírás' })).toHaveValue('Írj: pelda@pelda.hu');
});

test('Shorts-segédvonalak: a biztosan szabad rész kerete, a kész videóba nem kerül bele', async ({ page }) => {
  await open(page, [sample]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await expect(page.locator('.safe')).toHaveCount(0);
  await page.getByRole('checkbox', { name: /Mutasd, mit takarhat el/ }).check();
  const share = await page.locator('.safe').evaluate((el) => {
    const [own, crop] = [el.getBoundingClientRect(), el.parentElement!.getBoundingClientRect()];
    return [own.width / crop.width, own.height / crop.height, (own.top - crop.top) / crop.height];
  });
  expect(share[0]).toBeCloseTo(840 / 1080, 1);
  expect(share[1]).toBeCloseTo(960 / 1920, 1);
  expect(share[2]).toBeCloseTo(288 / 1920, 1);
  await page.getByRole('button', { name: '1:1' }).click();
  await expect(page.locator('.safe')).toHaveCount(0);
});

test('ráközelítés egy részletre: a lejátszóban és a kész videóban is pont az látszik nagyban', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  await open(page, [sample]);
  await step(page, 30);
  await useTool(page, 'Ráközelítés egy részletre');
  const dialog = page.getByRole('dialog');
  await page.waitForTimeout(300);
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const box = (await dialog.getByLabel('Koppints a részletre').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.6);
  await dialog.getByRole('button', { name: '3 mp' }).click();
  await dialog.getByRole('button', { name: /^Beteszem ide/ }).click();
  await expect(page.getByRole('button', { name: 'Ráközelítés módosítása: 2×' })).toBeVisible();
  // Az idősávon tényleg a darab fölött, a saját sávjában van.
  const places = await page.locator('.tl-lane button, .tl-clips .clip').evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ top, bottom, height }) => ({ top, bottom, height })));
  expect(places[0].bottom).toBeLessThanOrEqual(places[1].top + 1);
  expect(places[0].height).toBeGreaterThan(20);
  const visible = page.locator('.stage video').filter({ visible: true });
  const scale = () => visible.evaluate((el) => new DOMMatrix((el as HTMLVideoElement).style.transform || undefined).a);
  expect(await scale()).toBeCloseTo(1, 1);
  await step(page, 40);
  await expect.poll(scale).toBeCloseTo(2, 1);

  const path = await save(page, info, 'Újrakódolás', 'minta-vagott.mp4');
  const near = 'crop=640:360:128:252,scale=1280:720,';
  const likeness = (frame: number, filter: string) => {
    const at = (n: number) => `select=eq(n\\,${n}),`;
    const out = spawnSync('ffmpeg', ['-hide_banner', '-i', path, '-i', sample, '-filter_complex', `[0:v]${at(frame)}setpts=0[a];[1:v]${at(frame)}${filter}setpts=0[b];[a][b]psnr`, '-frames:v', '1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    return Number(/average:([\d.]+|inf)/.exec(out)![1].replace('inf', '99'));
  };
  expect(likeness(75, near)).toBeGreaterThan(27); // középen a kért negyed kép
  expect(likeness(75, '')).toBeLessThan(20);
  expect(likeness(15, '')).toBeGreaterThan(30); // előtte és utána a teljes kép
  expect(likeness(130, '')).toBeGreaterThan(30);
});

test('kép alakja: álló videóból fekvő lesz, a széle a kép elmosott mása', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  const film = info.outputPath('allo.mp4');
  // Bal fele narancs, jobb fele kék; középen a határ éles.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0xE08020:s=360x640:r=30:d=2,drawbox=x=180:y=0:w=180:h=640:c=0x2060C0:t=fill', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', film]);
  await open(page, []);
  await page.getByTestId('file-input').setInputFiles({ name: 'allo.mp4', mimeType: 'video/mp4', buffer: readFileSync(film) });
  await expect(page.locator('.clip')).toHaveCount(1);
  await useTool(page, 'Kép alakja és szélei');
  await page.getByRole('button', { name: 'Beállítom' }).click();
  const shape = await page.locator('.stage-frame').evaluate((el) => el.clientWidth / el.clientHeight);
  expect(shape).toBeCloseTo(16 / 9, 1);
  await expect.poll(() => page.locator('.backdrop').evaluate((el: HTMLCanvasElement) => (el.hidden ? null : [...el.getContext('2d')!.getImageData(4, 40, 1, 1).data].slice(0, 3)))).not.toBeNull();

  const path = await save(page, info, 'Újrakódolás', 'allo-vagott.mp4');
  const { width, height } = await inspect(path);
  expect([width, height]).toEqual([640, 360]);
  const side = colorAt(path, 20, '30:100:10:100');
  expect(side[0]).toBeGreaterThan(120); // a széle a narancs sötétített mása, nem fekete
  expect(side[2]).toBeLessThan(80);
  const middle = [colorAt(path, 20, '40:100:250:100'), colorAt(path, 20, '40:100:350:100')];
  expect(middle[0][0]).toBeGreaterThan(200); // középen az eredeti kép, teljes fényerővel
  expect(middle[1][2]).toBeGreaterThan(170);
});

test('Shorts teljes képpel: semmi sem marad le, fölötte elmosott háttér', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  await open(page, [sample]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Shorts');
  await page.getByRole('button', { name: 'Teljes kép' }).click();
  await expect(page.locator('canvas.fit')).toBeVisible();
  await page.getByRole('button', { name: 'Shorts elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 45_000 });
  const short = await collect(page, info, 'minta-shorts.mp4');
  const { width, height } = await inspect(short);
  expect(height / width).toBeCloseTo(16 / 9, 1);
  // A középső sáv az egész eredeti kép.
  const tall = Math.round((width * 9) / 16 / 2) * 2;
  const out = spawnSync('ffmpeg', ['-hide_banner', '-i', short, '-i', sample, '-filter_complex', `[0:v]select=eq(n\\,30),crop=${width}:${tall}:0:${Math.round((height - tall) / 2)},setpts=0[a];[1:v]select=eq(n\\,30),scale=${width}:${tall},setpts=0[b];[a][b]psnr`, '-frames:v', '1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  expect(Number(/average:([\d.]+)/.exec(out)![1])).toBeGreaterThan(25);
  expect(Math.max(...colorAt(short, 30, `100:40:${Math.round(width / 2)}:20`))).toBeGreaterThan(40);
});

test('fokozatos tempó: a közepe lassabb, a kockák sorrendje marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page);
  await useTool(page, 'Fokozatos tempó');
  await page.getByRole('button', { name: /A közepe lassú/ }).click();
  await page.getByRole('button', { name: 'Elkészítem' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  const path = await save(page, info, 'Újrakódolás', 'h264-aac-vagott.mp4');
  const { times, duration } = await inspect(path);
  expect(duration).toBeGreaterThan(5.5); // 3,3 mp volt
  const shown = frames(path);
  shown.slice(1).forEach((n, i) => expect(n).toBeGreaterThanOrEqual(shown[i] - 1));
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const third = Math.floor(gaps.length / 3);
  expect(mean(gaps.slice(third, 2 * third))).toBeGreaterThan(mean(gaps.slice(0, 6)) * 2);
});

test('fokozatos tempó: gyorsításnál nem lesz több kocka másodpercenként, mint volt', async ({ page }, info) => {
  test.skip(!hasFfmpeg || info.project.name !== 'gep');
  await open(page);
  await useTool(page, 'Fokozatos tempó');
  await page.getByRole('button', { name: /Begyorsul/ }).click();
  await page.getByRole('button', { name: 'Elkészítem' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  const path = await save(page, info, 'Újrakódolás');
  const { times, duration } = await inspect(path);
  expect(duration).toBeLessThan(2.6);
  expect(times.length / duration).toBeLessThan(33);
  const shown = frames(path);
  expect(shown[shown.length - 1]).toBeGreaterThan(92); // a vége is benne van
});

test('lista, visszaszámláló és Feliratkozás gomb: a maguk idejében jelennek meg, gyors mentéssel is', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(75_000);
  const film = info.outputPath('szurke.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x808080:s=1280x720:r=30:d=18', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-g', '60', film]);
  await open(page, []);
  await page.getByTestId('file-input').setInputFiles({ name: 'szurke.mp4', mimeType: 'video/mp4', buffer: readFileSync(film) });
  await expect(page.locator('.clip')).toHaveCount(1);
  const dialog = page.getByRole('dialog');
  const put = async () => {
    await dialog.getByRole('button', { name: /^Beteszem ide/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  const go = async (seconds: number) => {
    await page.locator('.tl-track').scrollIntoViewIfNeeded();
    for (let i = 0; i < seconds * 30; i++) await page.keyboard.press('ArrowRight');
  };
  await useTool(page, 'Cím');
  await dialog.getByRole('button', { name: 'Lista' }).click();
  await dialog.getByLabel('Soronként egy pont').fill('Alma\nKörte\nSzilva');
  await dialog.getByRole('button', { name: '8 mp' }).click();
  await put();
  await go(9);
  await useTool(page, 'Cím');
  await dialog.getByRole('button', { name: 'Számláló' }).click();
  await dialog.getByRole('button', { name: '3', exact: true }).click();
  await put();
  await go(4);
  await useTool(page, 'Tetszik és Feliratkozás');
  await dialog.getByRole('button', { name: 'Feliratkozás', exact: true }).click();
  await put();
  await expect(page.getByRole('button', { name: 'Gomb módosítása: Feliratkozás' })).toBeVisible();

  const path = await save(page, info, 'Gyors', 'szurke-vagott.mp4');
  /** Hány képpont tér el a szürkétől egy területen, ezrelékben. */
  const drawn = (time: number, crop: string) => {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `select=eq(n\\,${Math.round(time * 30)}),crop=${crop},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 24 });
    let count = 0;
    for (let i = 0; i < raw.length; i += 3) if (Math.abs(raw[i] - 128) > 40) count++;
    return (1000 * count) / (raw.length / 3);
  };
  const row = (i: number) => `300:20:80:${[258, 347, 436][i] + 10}`;
  const seen = [0.8, 3.6, 7].map((t) => [0, 1, 2].map((i) => drawn(t, row(i)) > 100));
  expect(seen).toEqual([[true, false, false], [true, true, false], [true, true, true]]);
  expect(drawn(8.4, '1280:720:0:0')).toBeLessThan(1);
  // A három számjegy eltér egymástól, utána nincs semmi.
  const digits = [9.5, 10.5, 11.5].map((t) => drawn(t, '400:400:440:160'));
  expect(Math.min(...digits)).toBeGreaterThan(20);
  expect(new Set(digits.map(Math.round)).size).toBe(3);
  expect(drawn(12.4, '1280:720:0:0')).toBeLessThan(1);
  // A gomb előbb piros, megnyomás után világosszürke.
  const button = (time: number) => colorAt(path, Math.round(time * 30), '20:8:92:620');
  expect(button(14)[0] - button(14)[1]).toBeGreaterThan(120);
  expect(Math.min(...button(16))).toBeGreaterThan(190);
  expect(drawn(17.5, '1280:720:0:0')).toBeLessThan(1);
});

test('haladásjelző csík: annyi a színes része, ahol a videó tart', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  await open(page, [sample]);
  await useTool(page, 'Haladásjelző csík');
  await page.getByRole('button', { name: 'Felül' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Kész' }).click();
  await expect.poll(() => page.locator('.stage .titles').evaluate((el: HTMLCanvasElement) => el.getContext('2d')!.getImageData(el.width - 4, 1, 1, 1).data[3])).toBeGreaterThan(60);
  const path = await save(page, info, 'Újrakódolás', 'minta-vagott.mp4');
  const red = (frame: number, x: number) => {
    const [r, , b] = colorAt(path, frame, `20:4:${x}:2`);
    return r - b > 120;
  };
  for (const [frame, done] of [[90, 0.25], [270, 0.75]]) {
    expect([red(frame, 1280 * done - 60), red(frame, 1280 * done + 40)]).toEqual([true, false]);
  }
});

test('egyszerű nézet: alapból hat gomb, a többi leírással egy listában, és ami kell, kitűzhető', async ({ page }) => {
  await open(page);
  const bar = page.getByRole('toolbar', { name: 'Vágás' }).getByRole('button');
  await expect(bar).toHaveCount(6);
  // Az elején még nincs mit vágni: egy mondat megmondja, mi a teendő, és lépés után eltűnik.
  const hint = page.getByText('Állítsd a piros vonalat oda');
  await expect(hint).toBeVisible();
  await step(page, 5);
  await expect(hint).toHaveCount(0);

  const more = page.getByRole('button', { name: 'Több eszköz' });
  const dialog = page.getByRole('dialog');
  await more.click();
  // Ami most nem használható, annál ott az ok.
  await expect(dialog.getByRole('button', { name: 'Átmenet', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Átmenet', exact: true })).toHaveAccessibleDescription('Legalább két darab kell hozzá.');
  const pin = (name: string) => dialog.getByRole('listitem').filter({ has: page.getByRole('button', { name, exact: true }) }).getByRole('button', { name: 'Kitűzés az eszköztárra' });
  await pin('Háttérzene').click();
  await pin('Némítás').click();
  await expect(pin('Némítás')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(8);

  // A kitűzött gomb közvetlenül működik, és a lista is tudja, mi van használatban.
  await page.getByRole('button', { name: 'Némítás' }).click();
  await expect(page.getByRole('button', { name: 'Hang vissza' })).toBeVisible();
  await more.click();
  await expect(dialog.getByRole('listitem').filter({ hasText: 'Hang vissza' })).toContainText('Használod');
  // Ami azonnal kész, az a listából indítva is bezárja az ablakot.
  await dialog.getByRole('button', { name: 'Hang vissza', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await page.reload();
  await recent(page).click();
  await expect(bar).toHaveCount(8); // megjegyzi
  await page.getByRole('button', { name: 'Háttérzene' }).click();
  await expect(page.getByRole('heading', { name: 'Háttérzene' })).toBeVisible();
  await page.keyboard.press('Escape');

  await more.click();
  await dialog.getByRole('button', { name: 'Mindet kiteszem az eszköztárra' }).click();
  await page.keyboard.press('Escape');
  expect(await bar.count()).toBeGreaterThan(20);
  // Sok gombnál is marad hely a képnek, és semmi nem csúszik egymásra.
  expect(await page.locator('.stage').evaluate((el) => el.clientHeight)).toBeGreaterThan(110);
  const boxes = await bar.evaluateAll((list) => list.map((el) => el.getBoundingClientRect()).map(({ x, y, right, bottom }) => ({ x, y, right, bottom })));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(a.right <= b.x + 1 || b.right <= a.x + 1 || a.bottom <= b.y + 1 || b.bottom <= a.y + 1).toBe(true)));
  await more.click();
  await dialog.getByRole('button', { name: 'Csak az alapgombok maradjanak kint' }).click();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(6);
});

test('kis telefonon sem lóg ki semmi, hosszú videó idejével sem', async ({ page }, info) => {
  test.skip(info.project.name !== 'telefon');
  await open(page);
  for (const [width, height] of [[320, 568], [360, 640], [390, 844]]) {
    await page.setViewportSize({ width, height });
    // Kétórás videó időkijelzése, anélkül hogy ekkora fájl kellene.
    await page.locator('.time').evaluate((el) => {
      el.querySelector('strong')!.textContent = '1:42:34,5';
      el.querySelector('span')!.textContent = ' / 2:02:34,5';
    });
    const sizes = await page.evaluate(() => {
      const wide = (el: Element) => el.scrollWidth - el.clientWidth;
      return { page: wide(document.documentElement), tools: [...document.querySelectorAll('.tool')].map(wide), time: wide(document.querySelector('.time')!), layout: innerWidth };
    });
    expect(sizes.layout).toBe(width);
    expect(Math.max(sizes.page, sizes.time, ...sizes.tools)).toBeLessThanOrEqual(0);
    await useTool(page, 'Sebesség');
    await page.getByRole('button', { name: '1,5×' }).click();
    await expect(page.getByRole('button', { name: 'Gyorsítom' })).toBeInViewport({ ratio: 0.5 });
    await page.getByRole('button', { name: 'Bezárás' }).click();
  }
});

test('ha egy másik lapon még a régi változat fut, szól, de közben is használható', async ({ page, context }) => {
  // A régi változat 1-es verziójú tárat tart nyitva, és nem engedi el.
  const old = await context.newPage();
  await old.goto('/icon.svg');
  await old.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('cutkit', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' });
      request.result.createObjectStore('files');
    };
    request.onsuccess = () => {
      Object.assign(window, { held: request.result });
      resolve();
    };
    request.onerror = () => reject(request.error);
  }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('másik lapon még a régi változat van nyitva');
  await page.getByTestId('file-input').setInputFiles([video]);
  await expect(page.locator('.clip')).toHaveCount(1);
  await old.close();
  await step(page, 20);
  await page.keyboard.press('s');
  await expect(page.locator('.clip')).toHaveCount(2);
  await page.waitForTimeout(600);
  await page.reload();
  await expect(recent(page)).toContainText('2 darab');
});

test('lejátszás: a vágáson átmegy, a végén megáll', async ({ page }) => {
  await open(page, [video, video]);
  await page.getByRole('button', { name: 'Lejátszás' }).click();
  await expect(page.getByRole('button', { name: 'Szünet' })).toBeVisible();
  await expect(page.locator('.clip').nth(1)).toHaveClass(/current/, { timeout: 8000 });
  await expect(page.locator('.time strong')).toHaveText('0:06,6', { timeout: 8000 });
  await expect(page.getByRole('button', { name: 'Lejátszás' })).toBeVisible();
});

test('a szél húzásával vág, és visszavonható', async ({ page }) => {
  await open(page);
  const clip = page.locator('.clip');
  const before = (await clip.boundingBox())!;
  const handle = (await page.locator('.handle.in').boundingBox())!;
  const y = handle.y + handle.height / 2;
  const x = handle.x + handle.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + before.width / 2, y, { steps: 6 });
  await page.mouse.up();
  const total = page.locator('.time span');
  await expect(total).toHaveText(/0:01,[67]/);
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  await expect(total).toHaveText(/0:03,3/);
});

test('a telefonos filmszalag görgetése lépteti a videót', async ({ page }, info) => {
  test.skip(info.project.name !== 'telefon');
  await open(page);
  await page.locator('.tl-scroll').evaluate((el) => { el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; });
  await expect(page.locator('.time strong')).toHaveText(/0:01,[67]/);
});

test('hibás fájlnál érthető üzenet jön', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({ name: 'rossz.mp4', mimeType: 'video/mp4', buffer: Buffer.from('ez nem videó') });
  await expect(page.getByRole('alert')).toContainText('Nem sikerült megnyitni: rossz.mp4');
});

test('megszakításkor a célfájl korábbi tartalma megmarad', async ({ page }, info) => {
  test.skip(info.project.name !== 'gep');
  await open(page, [video, video, video, video]);
  await page.evaluate(async () => {
    const handle = await (window as unknown as { showSaveFilePicker(): Promise<FileSystemFileHandle> }).showSaveFilePicker();
    const stream = await handle.createWritable();
    await stream.write(new Uint8Array([1, 2, 3]));
    await stream.close();
  });
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('radio', { name: 'Újrakódolás' }).check();
  await page.getByRole('button', { name: 'Videó elkészítése' }).click();
  await page.getByRole('button', { name: 'Megszakítás' }).click({ timeout: 3000 });
  await expect(page.getByRole('button', { name: 'Videó elkészítése' })).toBeVisible();
  expect(await page.evaluate(() => window.savedFile())).toEqual([1, 2, 3]);
});

test('első megnyitás után net nélkül is elindul', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Videó kiválasztása' })).toBeVisible();
});

test('eszközkereső és javaslatok: hétköznapi szóra is talál, és magától ajánl a felvételhez', async ({ page }) => {
  await open(page, [join(import.meta.dirname, '../fixtures/remeg.mp4')]);
  await page.getByRole('button', { name: 'Több eszköz' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Ajánlott: Remegés elsimítása' })).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('searchbox').fill('halk');
  const hits = dialog.getByRole('list', { name: 'Találatok' });
  await expect(hits.getByRole('button', { name: 'Hangerő', exact: true })).toBeVisible();
  await expect(hits.getByRole('button', { name: 'Logó', exact: true })).toHaveCount(0);
  await dialog.getByRole('searchbox').fill('qqq');
  await expect(dialog.getByText('Erre nem találtam eszközt.')).toBeVisible();
  await dialog.getByRole('searchbox').fill('borító');
  await hits.getByRole('button', { name: 'Bélyegkép' }).click();
  await expect(page.getByRole('tab', { name: 'Bélyegkép' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Bezárás', exact: true }).click();
  await page.getByRole('button', { name: 'Több eszköz' }).click();
  await dialog.getByRole('button', { name: 'Ajánlott: Remegés elsimítása' }).click();
  await expect(page.getByRole('heading', { name: 'Remegés elsimítása' })).toBeVisible();
});

test('lépések: bármelyikre vissza lehet ugrani, és onnan előre is', async ({ page }) => {
  await open(page);
  await step(page, 30);
  await page.keyboard.press('s');
  await page.keyboard.press('Delete');
  await expect(page.locator('.clip')).toHaveCount(1);
  await useTool(page, 'Lépések');
  const dialog = page.getByRole('dialog');
  const steps = dialog.getByRole('listitem');
  await expect(steps).toHaveCount(3);
  await expect(steps.first()).toContainText('Darab törlése');
  await expect(steps.last()).toContainText('Megnyitás');
  await steps.nth(1).getByRole('button').click();
  await expect(page.locator('.clip')).toHaveCount(2);
  await steps.first().getByRole('button').click();
  await expect(page.locator('.clip')).toHaveCount(1);
  await expect(steps.first()).toContainText('Most itt tartasz');
});

test('tárhely: látszik, mi mennyit foglal, és a régi vágás onnan is törölhető', async ({ page }) => {
  await open(page);
  await expect(page.locator('.summary')).toContainText('automatikusan mentve');
  await useTool(page, 'Tárhely');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Most nyitva')).toBeVisible();
  await expect(dialog.getByText('foglalt, a böngésző legfeljebb')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'CutKit, vissza a kezdőlapra' }).click();
  await expect(page.getByRole('heading', { name: 'Félbehagyott vágások' })).toBeVisible();
  await page.getByRole('button', { name: 'Tárhely megtekintése' }).click();
  await expect(dialog.getByRole('listitem').first()).toContainText('1 MB');
  await dialog.getByRole('button', { name: 'h264-aac törlése' }).click();
  await dialog.getByRole('button', { name: 'h264-aac: biztosan törlöm' }).click();
  await expect(dialog.getByRole('heading', { name: 'Félbehagyott vágások' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Bezárás', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Félbehagyott vágások' })).toHaveCount(0);
});

test('feltöltőcsomag: videó, Shorts, bélyegkép, felirat és leírás egy menetben', async ({ page }, info) => {
  const desktop = info.project.name === 'gep';
  await page.addInitScript(() => {
    Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('csomag', { create: true }) });
  });
  if (desktop) await fakeSpeech(page, [{ text: 'Szép', from: 0.5, to: 0.9, sure: 1 }, { text: 'napot.', from: 1, to: 1.5, sure: 1 }]);
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  const dialog = page.getByRole('dialog');
  if (desktop) {
    await useTool(page, 'Felirat');
    await dialog.getByRole('button', { name: 'Letöltöm' }).click();
    await dialog.getByRole('button', { name: 'Leírom a videót' }).click();
    await dialog.getByRole('button', { name: 'Felirat készítése' }).click();
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Csomag');
  await expect(dialog.getByRole('checkbox', { name: /^Shorts/ })).toBeDisabled();
  await tab(page, 'Shorts');
  await slide(page, 'Hely a videóban', 2);
  await page.getByRole('button', { name: 'Innen induljon' }).click();
  await slide(page, 'Hely a videóban', 4);
  await page.getByRole('button', { name: 'Eddig tartson' }).click();
  await page.getByRole('button', { name: 'Felveszem a listára' }).click();
  await tab(page, 'Bélyegkép');
  await dialog.getByLabel('Felirat', { exact: true }).fill('BALATON');
  await tab(page, 'Leírás');
  await dialog.getByLabel(/Miről szól/).fill('Egy nap a Balatonnál.');
  await tab(page, 'Csomag');
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(desktop ? 5 : 4);
  await dialog.getByRole('button', { name: 'Elkészítem mindet' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a csomag' })).toBeVisible({ timeout: 45_000 });
  const names = ['minta-vagott.mp4', 'minta-shorts-1.mp4', 'minta-belyegkep.jpg', ...(desktop ? ['minta.srt'] : []), 'minta-leiras.txt'];
  if (!desktop) {
    await expect(dialog.locator('.saved-item')).toHaveCount(4);
    for (const [i, name] of names.entries()) await expect(dialog.locator('.saved-item').nth(i)).toContainText(name);
    return;
  }
  await expect(dialog).toContainText(names.join(', '));
  const read = (name: string) => page.evaluate(async (file) => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('csomag');
    return [...new Uint8Array(await (await (await folder.getFileHandle(file)).getFile()).arrayBuffer())];
  }, name).then((bytes) => Buffer.from(bytes));
  expect((await read('minta-leiras.txt')).toString()).toBe('Egy nap a Balatonnál.');
  expect((await read('minta.srt')).toString()).toContain('Szép napot.');
  expect((await read('minta-belyegkep.jpg')).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  const path = info.outputPath('rovid.mp4');
  writeFileSync(path, await read('minta-shorts-1.mp4'));
  expect((await inspect(path)).duration).toBeCloseTo(2, 1);
});

test('finom gyorsítás: gyors mentéssel minden kocka megmarad, csak sűrűbben követik egymást', async ({ page }, info) => {
  await open(page);
  await step(page, 40);
  await page.keyboard.press('s');
  await useTool(page, 'Sebesség');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '+10%' }).click();
  await expect(dialog.locator('.outcome')).toContainText(/0:01,9.*0:01,8/);
  await dialog.getByRole('checkbox', { name: /Az egész videóra/ }).check();
  await expect(dialog.locator('.outcome')).toContainText(/0:03,3.*0:03,0/);
  await dialog.getByRole('button', { name: 'Gyorsítom' }).click();
  await expect(page.locator('.time span')).toHaveText(/0:03,0/);
  const path = await save(page, info, 'Gyors');
  const result = await inspect(path);
  expect(result.count).toBe(100);
  expect(result.duration).toBeCloseTo(100 / 30 / 1.1, 1);
  expect(result.audioDuration!).toBeCloseTo(result.duration, 1);
  const sorted = [...result.times].sort((a, b) => a - b);
  sorted.slice(1).forEach((t, i) => expect(t - sorted[i]).toBeCloseTo(1 / 33, 2));
  if (hasFfmpeg) expect(frames(path)).toEqual(range(0, 100));
});

test('célhossz: a szünetekből és egy kis gyorsításból jön ki a kért idő', async ({ page }) => {
  await open(page, [fixture('beszed-zajos.mp4')]);
  await useTool(page, 'Célhossz');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Másodperc').fill('14');
  await expect(dialog.getByText('Belefér.')).toBeVisible({ timeout: 20_000 });
  await dialog.getByLabel('Másodperc').fill('9');
  await expect(dialog.getByRole('button', { name: '15%' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Nem kell' }).click();
  await expect(dialog.getByText(/hiányzik a célhoz/)).toBeVisible();
  const wanted = (await dialog.locator('.outcome strong').last().innerText());
  await dialog.getByRole('button', { name: 'Kivágom' }).click();
  await expect(page.locator('.time span')).toContainText(wanted);
  await expect(page.getByRole('alert')).toContainText(`A videó ${wanted} hosszú lett.`);
  await page.getByRole('button', { name: 'Visszavonás' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
});

test('mondatok átrendezése: a videó követi a szöveget', async ({ page }, info) => {
  test.skip(info.project.name !== 'gep'); // telefonon nincs felismerő
  await fakeSpeech(page, spoken('Sziasztok, üdv nálam! | Kezdjük a liszttel. | Ma kenyeret sütünk. | Kész is van.', 1));
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await useTool(page, 'Mondatok átrendezése');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await dialog.getByRole('button', { name: 'Leírom a videót' }).click();
  const rows = dialog.locator('.reorder label');
  await expect(rows).toHaveCount(4);
  await dialog.getByRole('checkbox', { name: 'Ma kenyeret sütünk.' }).check();
  await dialog.getByRole('button', { name: 'Ide teszem, ez elé: Kezdjük a liszttel.' }).click();
  await expect(rows).toHaveText(['Sziasztok, üdv nálam!', 'Ma kenyeret sütünk.', 'Kezdjük a liszttel.', 'Kész is van.']);
  // Húzással az utolsó a legelejére.
  const grip = (await dialog.locator('.reorder .grip').last().boundingBox())!;
  const top = (await dialog.locator('.reorder li').first().boundingBox())!;
  await page.mouse.move(grip.x + 10, grip.y + 10);
  await page.mouse.down();
  await page.mouse.move(grip.x + 10, top.y + 4, { steps: 8 });
  await page.mouse.up();
  await expect(rows.first()).toHaveText('Kész is van.');
  await dialog.getByRole('button', { name: 'Így maradjon' }).click();
  await expect(page.locator('.clip')).toHaveCount(6);
  await expect(page.locator('.time span')).toHaveText(/0:12,0/);
  await useTool(page, 'Mondatok átrendezése');
  await expect(rows).toHaveText(['Kész is van.', 'Sziasztok, üdv nálam!', 'Ma kenyeret sütünk.', 'Kezdjük a liszttel.']);
});

test('ízelítő: a kiválasztott rész a videó elejére is odakerül, a címek a helyükön maradnak', async ({ page }, info) => {
  await open(page);
  await step(page, 60);
  await useTool(page, 'Jegyzet');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('itt');
  await dialog.getByRole('button', { name: /^Felírom ide/ }).click();
  await useTool(page, 'Ízelítő az elejére');
  await slide(page, 'Hely a videóban', 2);
  await dialog.getByRole('button', { name: 'Innen induljon' }).click();
  await slide(page, 'Hely a videóban', 3);
  await dialog.getByRole('button', { name: 'Eddig tartson' }).click();
  await dialog.getByRole('button', { name: 'Semmi' }).click();
  await dialog.getByRole('button', { name: 'Az elejére teszem' }).click();
  await expect(page.locator('.clip')).toHaveCount(2);
  await expect(page.locator('.time span')).toHaveText(/0:04,3/);
  const note = (await page.getByRole('button', { name: /^Jegyzet módosítása/ }).boundingBox())!;
  const clip = (await page.locator('.clip').nth(1).boundingBox())!;
  expect(note.x).toBeGreaterThan(clip.x + clip.width * 0.5);
  const path = await save(page, info, 'Gyors');
  expect((await inspect(path)).count).toBe(130);
  if (hasFfmpeg) expect(frames(path)).toEqual([...range(60, 90), ...range(0, 100)]);
  await page.keyboard.press('Escape');
  await useTool(page, 'Ízelítő az elejére');
  await dialog.getByRole('button', { name: 'Kiveszem' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
});

test('súgógép: a „Rontottam” visszaállítja a szöveget, és az elrontott rész kimarad', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Felvétel súgógéppel' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('A szöveged').fill(Array.from({ length: 12 }, (_, i) => `Ez itt a ${i + 1}. hosszabb mondat, hogy legyen mit gördíteni.`).join('\n\n'));
  await dialog.getByRole('button', { name: 'Gyors' }).click();
  await dialog.getByRole('button', { name: 'Tovább a kamerához' }).click();
  await dialog.getByRole('button', { name: 'Felvétel indítása' }).click({ timeout: 10_000 });
  const roll = dialog.getByLabel('A szöveged', { exact: true });
  const at = () => roll.evaluate((el) => el.scrollTop);
  await expect(dialog.getByRole('button', { name: 'Kész' })).toBeVisible({ timeout: 8_000 });
  await page.waitForTimeout(3500);
  const before = await at();
  await dialog.getByRole('button', { name: 'Rontottam' }).click();
  await expect(dialog.getByRole('button', { name: 'Rontottam (1)' })).toBeVisible();
  expect(await at()).toBeLessThan(before - 5);
  await page.waitForTimeout(3000);
  const length = Number((await dialog.getByRole('status').innerText()).split(':')[1]);
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await expect(page.locator('.clip').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('alert')).toContainText('Az elrontott rész kimaradt.');
  const [, seconds] = /0:0(\d)/.exec(await page.locator('.time span').innerText())!;
  expect(Number(seconds)).toBeLessThan(length);
  expect(Number(seconds)).toBeGreaterThan(1);
});

/** Hány képpont felel meg a feltételnek egy téglalapban, arányosan. */
const share = (file: string, frame: number, crop: string, fits: (r: number, g: number, b: number) => boolean) => {
  const rgb = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${frame}),crop=${crop}`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 26 });
  let count = 0;
  for (let i = 0; i < rgb.length; i += 3) if (fits(rgb[i], rgb[i + 1], rgb[i + 2])) count++;
  return count / (rgb.length / 3);
};

test('szabad elhelyezés: a cím és a bevágott kép oda kerül, ahová húzták, gyors mentéssel is', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await useTool(page, 'Cím');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Nagy cím' }).click();
  await dialog.getByLabel('Szöveg').fill('IDE');
  await dialog.getByRole('button', { name: 'Kék' }).click();
  const drag = async (name: string, from: [number, number], to: [number, number]) => {
    const box = (await dialog.getByLabel(name).boundingBox())!;
    await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 6 });
    await page.mouse.up();
  };
  await drag('A cím előnézete', [0.5, 0.5], [0.2, 0.2]);
  await slide(page, 'Mérete', 0.5);
  await dialog.getByRole('button', { name: /^Beteszem/ }).click();
  const photo = scratch('zold.png');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0x20c040:s=400x400', '-frames:v', '1', photo]);
  await page.getByTestId('insert-input').setInputFiles(photo);
  await dialog.getByRole('button', { name: 'Bárhol' }).click();
  await drag('Előnézet', [0.5, 0.5], [0.1, 0.9]);
  await slide(page, 'Mérete', 0.2);
  await dialog.getByRole('button', { name: /^Beteszem/ }).click();
  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  const blue = (r: number, g: number, b: number) => Math.abs(r - 74) < 30 && Math.abs(g - 168) < 30 && b > 220;
  const green = (r: number, g: number, b: number) => r < 90 && g > 150 && b < 110;
  expect(share(path, 45, '384:216:64:36', blue)).toBeGreaterThan(0.008); // bal fent
  expect(share(path, 45, '640:360:500:200', blue)).toBeLessThan(0.002);
  expect(share(path, 45, '640:720:0:0', green)).toBeGreaterThan(0.08);
  // A mentett cím újranyitva is ott van, és visszatehető a szokásos helyére.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cím módosítása: IDE' }).click();
  await dialog.getByRole('button', { name: 'Vissza a helyére' }).click();
  await dialog.getByRole('button', { name: 'Kész' }).click();
  const middle = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  expect(share(middle, 45, '384:216:64:36', blue)).toBeLessThan(0.002);
});

test('saját színfájl: a mentés pontosan a fájl színeit adja', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page);
  const cube = ['TITLE "Negatív"', 'LUT_3D_SIZE 2', ...Array.from({ length: 8 }, (_, i) => [1 - (i & 1), 1 - ((i >> 1) & 1), 1 - (i >> 2)].join(' '))].join('\n');
  await useTool(page, 'Színstílus');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('lut-input').setInputFiles({ name: 'rossz.cube', mimeType: 'text/plain', buffer: Buffer.from('ez nem az') });
  await expect(dialog.getByRole('alert')).toContainText('nem olvasható színfájl');
  await page.getByTestId('lut-input').setInputFiles({ name: 'negativ.cube', mimeType: 'text/plain', buffer: Buffer.from(cube) });
  await dialog.getByRole('button', { name: 'Negatív' }).click();
  const filter = await page.locator('.stage video').first().evaluate((el) => el.style.filter);
  expect(filter).toContain('look-lut-');
  const path = await save(page, info, 'Újrakódolás');
  const source = colorAt(video, 90, 'iw:ih:0:0');
  colorAt(path, 90, 'iw:ih:0:0').forEach((v, i) => expect(Math.abs(v - (255 - source[i]))).toBeLessThan(8));
});

test('animált diagram: az oszlopok kinőnek, a végén az arányuk pontos', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await useTool(page, 'Animált diagram');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: /^Beteszem/ })).toBeDisabled();
  await dialog.getByLabel('A diagram címe').fill('Nézők');
  await dialog.getByLabel(/Soronként egy adat/).fill('Január 100\nFebruár 200\nkörte');
  await expect(dialog.getByRole('alert')).toContainText('„körte”');
  await dialog.getByLabel(/Soronként egy adat/).fill('Január 100\nFebruár 200');
  await dialog.getByRole('button', { name: /^Beteszem/ }).click();
  await expect(page.getByRole('button', { name: 'Diagram módosítása: Nézők' })).toBeVisible();
  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  const blue = (r: number, g: number, b: number) => Math.abs(r - 74) < 30 && Math.abs(g - 168) < 30 && b > 220;
  const halves = (frame: number) => ['422:446:217:137', '422:446:640:137'].map((crop) => share(path, frame, crop, blue));
  const [small, large] = halves(75);
  expect(large / small).toBeGreaterThan(1.9);
  expect(large / small).toBeLessThan(2.1);
  const [early] = halves(8);
  expect(early).toBeGreaterThan(0.002);
  expect(early).toBeLessThan(small * 0.95);
});

test('fény a beszélőre: az arc világosabb, a háttér sötétebb lesz', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  await open(page, [fixture('arc-mozog.mp4')]);
  await useTool(page, 'Fény a beszélőre');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Nagyon' }).click();
  await dialog.getByRole('button', { name: 'Elkészítem' }).click({ timeout: 30_000 });
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  const path = await save(page, info, 'Gyors', 'arc-mozog-vagott.mp4');
  const light = (file: string, crop: string) => colorAt(file, 42, crop).reduce((a, b) => a + b, 0) / 3;
  const face = '50:60:156:80'; // ekkor itt van az arc
  expect(light(path, face) / light(fixture('arc-mozog.mp4'), face)).toBeGreaterThan(1.1);
  expect(light(path, '60:60:410:20') / light(fixture('arc-mozog.mp4'), '60:60:410:20')).toBeLessThan(0.75);
});

test('sima lassítás: minden kocka új, és a mozgás egyenletes', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(90_000);
  await open(page, [fixture('tabla-mozog.mp4')]);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('s');
  await page.keyboard.press('Delete');
  await useTool(page, 'Jegyzet');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('fél másodpercnél');
  await dialog.getByRole('button', { name: /^Felírom ide/ }).click();
  await useTool(page, 'Sima lassítás');
  await dialog.getByRole('button', { name: '4×' }).click();
  await dialog.getByRole('button', { name: 'Lelassítom' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator('.time span')).toHaveText(/0:04,0/);
  const path = await save(page, info, 'Gyors', 'tabla-mozog-vagott.mp4');
  const size = 160 * 90;
  const grey = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', 'format=gray,scale=160:90:flags=area', '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 26 });
  const count = grey.length / size;
  expect(count).toBeGreaterThanOrEqual(96);
  const steps = range(1, count).map((n) => {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Math.abs(grey[n * size + i] - grey[(n - 1) * size + i]);
    return sum / size;
  }).sort((a, b) => a - b);
  const middle = steps[steps.length >> 1];
  // Ismételt kockáknál a lépések háromnegyede nulla volna.
  expect(middle).toBeGreaterThan(0.1);
  expect(steps[Math.floor(steps.length * 0.1)]).toBeGreaterThan(middle * 0.25);
});

test('a zene a videó végére igazítva: a szám eleje és vége is a sajátja', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  // A hangmagasság mondja meg, a szám melyik pontja szól: 300 Hz-ről indul, másodpercenként 40-nel nő, 30 másodpercig.
  const tune = scratch('emelkedo.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*(300*t+20*t*t))':s=48000:d=30", tune]);
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await useTool(page, 'Némítás');
  await useTool(page, 'Háttérzene');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('music-input').setInputFiles(tune);
  const ending = dialog.getByRole('checkbox', { name: /a zene is befejeződjön/ });
  await ending.click({ timeout: 20_000 });
  await expect(ending).toBeChecked({ timeout: 20_000 });
  await expect(ending).toBeEnabled();
  await page.keyboard.press('Escape');
  const heard = sound(await save(page, info, 'Gyors', 'minta-vagott.mp4'));
  /** A hangmagasság a nullátmenetekből, fél másodpercen. */
  const pitch = (at: number) => {
    const part = heard.subarray(at * 48_000, (at + 0.5) * 48_000);
    let crossings = 0;
    for (let i = 1; i < part.length; i++) if (part[i - 1] < 0 && part[i] >= 0) crossings++;
    return crossings / 0.5;
  };
  const length = heard.length / 48_000;
  expect(length).toBeCloseTo(12, 0);
  const songAt = (at: number) => (pitch(at) - 300) / 40 - 0.25;
  expect(songAt(1)).toBeCloseTo(1, 0);
  expect(songAt(11)).toBeCloseTo(29, 0);
});

test('kivágott alak a bélyegképen: a háttér kicserélődik, az arc marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  test.setTimeout(60_000);
  await open(page, [fixture('arc-mozog.mp4')]);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Bélyegkép');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Kivágott alak/ }).check();
  await dialog.getByRole('button', { name: 'Egy szín' }).click();
  await dialog.getByRole('button', { name: 'Háttér: zöld' }).click();
  await dialog.getByRole('button', { name: 'Nincs körvonal' }).click();
  await expect(dialog.getByText('Megkeresem az embert a képen…')).toHaveCount(0, { timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Bélyegkép elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a bélyegkép' })).toBeVisible({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Letöltés' }).click()]);
  const path = info.outputPath('kep.jpg');
  await download.saveAs(path);
  const green = (r: number, g: number, b: number) => g > r + 40 && g > b;
  expect(share(path, 0, '80:80:390:10', green)).toBeGreaterThan(0.95);
  const faces = [20, 60, 100, 140, 180, 220, 260, 300].map((x) => share(path, 0, `60:80:${x}:80`, (r, g, b) => r > g + 15 && r > b + 15));
  expect(Math.max(...faces)).toBeGreaterThan(0.7);
});

test('nézőpéldány és vélemények: kicsi videó az idővel, a megjegyzések utólagos vágás után is a helyükre kerülnek', async ({ page }, info) => {
  await open(page, [join(import.meta.dirname, '../../public/minta.mp4')]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await page.getByRole('radio', { name: /Nézőpéldány/ }).check();
  await page.getByRole('button', { name: 'Nézőpéldány elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 45_000 });
  const path = await collect(page, info, 'minta-nezopeldany.mp4');
  expect(await inspect(path)).toMatchObject({ width: 854, height: 480 });
  if (hasFfmpeg) expect(share(path, 100, '60:30:30:25', (r, g, b) => Math.max(r, g, b) < 60 || Math.min(r, g, b) > 180)).toBeGreaterThan(0.9);
  await page.keyboard.press('Escape');
  // Az első két másodperc közben kikerül.
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.getByRole('button', { name: 'Eleje le' }).click();
  await expect(page.locator('.time span')).toHaveText(/0:10,0/);
  await useTool(page, 'Vélemények behozása');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('A megjegyzések').fill('Szia!\n0:01 halk\n0:07 - ez hosszú\nKati: 0:09 szuper');
  await expect(dialog.getByRole('button', { name: 'A nézőpéldányét' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByText('1 sorhoz nincs idő')).toBeVisible();
  await dialog.getByRole('button', { name: /jegyzet az idősávra/ }).click();
  await page.getByRole('button', { name: 'Jegyzet módosítása: ez hosszú' }).click();
  await expect(dialog.getByRole('button', { name: /^0:07,0.*Kati: szuper/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /halk/ })).toContainText('0:00,0');
});

test('német felirat: az átnézett angolból készül, külön fájlba', async ({ page }, info) => {
  test.skip(info.project.name !== 'gep');
  test.setTimeout(60_000);
  await fakeSpeech(page, [{ text: 'Szép', from: 0.5, to: 0.9, sure: 1 }, { text: 'napot.', from: 1, to: 1.5, sure: 1 }]);
  await open(page);
  await useTool(page, 'Felirat');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await dialog.getByRole('button', { name: 'Leírom a videót' }).click();
  await dialog.getByRole('button', { name: 'Felirat készítése' }).click();
  await dialog.getByRole('button', { name: 'Német', exact: true }).click();
  await dialog.getByRole('button', { name: 'Az angolhoz' }).click();
  await dialog.getByRole('button', { name: 'Letöltöm' }).first().click();
  await dialog.getByRole('button', { name: 'Lefordítom angolra' }).click({ timeout: 10_000 });
  await dialog.getByRole('textbox').first().fill('Have a nice day, and hit the like button!');
  await dialog.getByRole('button', { name: 'Német', exact: true }).click();
  await dialog.getByRole('button', { name: 'Letöltöm' }).click();
  await dialog.getByRole('button', { name: 'Lefordítom németre' }).click({ timeout: 10_000 });
  await expect(dialog.getByText('1 sort sárgával megjelöltem: a „like” gombot gyakran félrefordítja.')).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'Angol hang' })).toHaveCount(0);
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Német feliratfájl letöltése (SRT)' }).click()]);
  expect(file.suggestedFilename()).toBe('h264-aac-de.srt');
  expect(readFileSync(await file.path(), 'utf8')).toMatch(/DE Have a nice day,\s+and hit the like button!/);
});

// Az iPhone-ok HDR-formátuma (HLG, 10 bit); a kép 8 × 4 folt: szürkelépcső, bőrszínek, tiszta és halvány színek.
const hdr = join(import.meta.dirname, '../fixtures/hdr-hlg.mp4');

test('HDR-felvétel: újrakódolva is világos marad, gyors mentéssel HDR marad', async ({ page }, info) => {
  test.skip(!hasFfmpeg || info.project.name !== 'gep');
  await open(page, [hdr]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('gyors mentéssel HDR marad')).toBeVisible();
  await page.keyboard.press('Escape');
  const path = await save(page, info, 'Újrakódolás', 'hdr-hlg-vagott.mp4');
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', 'select=eq(n\\,20),format=rgb24', '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 });
  const at = (i: number) => [...raw.subarray(3 * ((Math.floor(i / 8) * 180 + 90) * 1280 + (i % 8) * 160 + 80)).subarray(0, 3)];
  // Az eredeti szürkék: 128, 160, 192; a bőrszín 224, 172, 105. Javítás nélkül a 128-ból 92 lenne.
  [[4, 128], [5, 160], [6, 192]].forEach(([i, wanted]) => expect(Math.abs(at(i)[1] - wanted)).toBeLessThan(12));
  expect(at(10)[0]).toBeGreaterThan(195);
  expect(at(10)[1]).toBeGreaterThan(160);
});

test('eszközpróba a kezdőlapról, és onnan hibajelentés a fájlnevek nélkül', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByRole('button', { name: 'Eszközpróba' }).click();
  const dialog = page.getByRole('dialog', { name: 'Eszközpróba' });
  await expect(dialog.getByRole('listitem')).toHaveCount(7, { timeout: 20_000 });
  await expect(dialog.getByText(/10 percnyi Full HD videó újrakódolása legalább \d+ perc/)).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByTestId('file-input').setInputFiles([video]);
  await expect(page.locator('.clip')).toHaveCount(1);
  // Rossz fájl: a hibaüzenetből egy koppintás a jelentés.
  await page.getByTestId('file-input').setInputFiles({ name: 'titkos-nev.mp4', mimeType: 'video/mp4', buffer: Buffer.from('nem videó') });
  await page.getByRole('alert').getByRole('button', { name: 'Hibajelentés' }).click();
  const report = page.getByRole('dialog', { name: 'Valami nem ment?' });
  await report.getByLabel('Mi történt').fill('Nem nyílt meg a videóm.');
  await report.getByRole('button', { name: 'Kimásolom' }).click({ timeout: 20_000 });
  await expect(report.getByText('Kimásoltam.')).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Nem nyílt meg a videóm.');
  expect(text).toMatch(/1\. felvétel: avc1\.\w+, mp4a/);
  expect(text).toContain('szerkesztő: Nem sikerült megnyitni');
  expect(text).not.toContain('h264-aac');
});

test('a telefon Megosztás menüjéből jött videó egyből megnyílik', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await page.reload();
  await page.evaluate(() => {
    const form = Object.assign(document.createElement('form'), { method: 'POST', enctype: 'multipart/form-data', action: './megosztas' });
    form.innerHTML = '<input type="file" name="fajl" multiple id="megosztott">';
    document.body.append(form);
  });
  await page.locator('#megosztott').setInputFiles([video, intro]);
  await Promise.all([page.waitForURL((url) => url.pathname === '/'), page.evaluate(() => (document.querySelector('#megosztott') as HTMLInputElement).form!.submit())]);
  await expect(page.locator('.clip')).toHaveCount(2);
  // Frissítés után nem jön be még egyszer.
  expect(new URL(page.url()).search).toBe('');
});

test('rejtett eszközök: amit sosem nyitott meg, eltűnik, de a kereső megtalálja és visszahozza', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('cutkit-mentesek')) localStorage.setItem('cutkit-mentesek', '3'); });
  await open(page);
  await useTool(page, 'Cím');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Több eszköz' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Elrejtem, amit nem használok' }).click();
  await expect(dialog.getByRole('button', { name: 'Cím', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Kimerevítés' })).toHaveCount(0);
  await expect(dialog.getByText(/\d+ eszköz rejtve/)).toBeVisible();
  await dialog.getByRole('searchbox').fill('kimerevít');
  await dialog.getByRole('button', { name: 'Kimerevítés' }).click();
  await page.keyboard.press('Escape');

  // A böngésző megjegyzi, és amit közben megnyitott, az előkerült.
  await page.getByRole('button', { name: 'Több eszköz' }).click();
  await expect(dialog.getByRole('button', { name: 'Kimerevítés' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Logó' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Mindet mutasd' }).click();
  await expect(dialog.getByRole('button', { name: 'Logó' })).toBeVisible();
});

const song = join(import.meta.dirname, '../fixtures/zene.mp3');
/** Egyszínű fotók, névvel; a böngésző rajzolja őket. */
async function photosOf(page: Page, list: [name: string, color: string, width: number, height: number][]) {
  const bytes = await page.evaluate((wanted) => Promise.all(wanted.map(async ([, color, width, height]) => {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d')!;
    context.fillStyle = color;
    context.fillRect(0, 0, width, height);
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())];
  })), list);
  return list.map(([name], i) => ({ name, mimeType: 'image/png', buffer: Buffer.from(bytes[i]) }));
}
/** Egy képkocka színe az arányában megadott helyen. */
function shadeAt(path: string, time: number, x: number, y: number): number[] {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(time), '-i', path, '-frames:v', '1', '-vf', `crop=8:8:iw*${x}-4:ih*${y}-4,scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-']);
  return [...raw.subarray(0, 3)];
}

test('videó fotókból: sorrendben, a zene ütemére, az álló fotó mellett elmosott háttérrel', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.goto('/');
  const files = await photosOf(page, [['IMG_10.png', '#2040c0', 600, 800], ['IMG_2.png', '#c02020', 800, 450], ['IMG_3.png', '#20a040', 800, 450]]);
  await page.addInitScript(() => {
    const target = async () => (await navigator.storage.getDirectory()).getFileHandle('cel.bin', { create: true });
    Object.assign(window, { showSaveFilePicker: target, savedFile: async () => [...new Uint8Array(await (await (await target()).getFile()).arrayBuffer())] });
  });
  await page.reload();
  // Ugyanaz az ablak nyílik meg, ha videó helyett fotókat választ.
  await page.getByTestId('file-input').setInputFiles(files);
  const dialog = page.getByRole('dialog', { name: 'Videó fotókból' });
  await expect(dialog.getByRole('img')).toHaveCount(3);
  expect(await dialog.getByRole('img').evaluateAll((all) => all.map((img) => (img as HTMLImageElement).alt))).toEqual(['IMG_2.png', 'IMG_3.png', 'IMG_10.png']);
  await dialog.getByRole('button', { name: '2. kép hátrébb' }).click();
  await dialog.getByRole('button', { name: '2 mp' }).click();
  await page.getByTestId('photos-song').setInputFiles(song);
  await dialog.getByRole('button', { name: 'Videó készítése, kb. 6 mp' }).click();
  await expect(page.locator('.clip')).toHaveCount(3, { timeout: 30_000 });
  await expect(async () => {
    await page.getByRole('button', { name: 'Több eszköz' }).click();
    await expect(page.locator('.tool-row', { hasText: 'Háttérzene' }).getByText('Használod')).toBeVisible({ timeout: 300 }).finally(() => page.keyboard.press('Escape'));
  }).toPass({ timeout: 15_000 });
  // Lejátszás közben is átúszik az egyik álló kép a másikba.
  await page.getByRole('button', { name: 'Lejátszás' }).click();
  await expect(page.locator('.time strong')).toHaveText(/0:0[3-6]/, { timeout: 15_000 });
  await expect(page.locator('.clip')).toHaveCount(3);
  if (info.project.name !== 'gep' || !hasFfmpeg) return;
  const path = await save(page, info, 'Újrakódolás', 'IMG_2-vagott.mp4');
  const result = await inspect(path);
  expect([result.width, result.height]).toEqual([1920, 1080]);
  expect(result.audioDuration!).toBeCloseTo(result.duration, 1);
  const like = (got: number[], wanted: number[]) => got.forEach((v, i) => expect(Math.abs(v - wanted[i])).toBeLessThan(26));
  like(shadeAt(path, 0.8, 0.5, 0.5), [0xc0, 0x20, 0x20]);
  like(shadeAt(path, result.duration / 2, 0.5, 0.5), [0x20, 0x40, 0xc0]);
  like(shadeAt(path, result.duration - 0.5, 0.5, 0.5), [0x20, 0xa0, 0x40]);
  // Az álló fotó széle sötétített, elmosott mása.
  expect(shadeAt(path, result.duration / 2, 0.05, 0.5)[2]).toBeLessThan(0xc0 - 20);
  expect(shadeAt(path, result.duration / 2, 0.05, 0.5)[2]).toBeGreaterThan(90);
});

test('címkártya: a legközelebbi vágáshoz kerül, és később módosítható', async ({ page }, info) => {
  test.setTimeout(60_000);
  await open(page);
  await step(page, 50);
  await page.getByRole('button', { name: /^Kettévág/ }).click();
  await useTool(page, 'Címkártya');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Szöveg').fill('Második rész');
  await dialog.getByRole('button', { name: '2 mp' }).click();
  await dialog.getByRole('button', { name: 'Ide: 0:01,6' }).click();
  await expect(page.locator('.clip')).toHaveCount(3);
  await expect(page.locator('.time span')).toHaveText(/0:05,3/);
  await page.getByRole('button', { name: 'Címkártya módosítása: Második rész' }).click();
  await dialog.getByLabel('Szöveg').fill('Más cím');
  await dialog.getByRole('button', { name: 'Sárga' }).click();
  await dialog.getByRole('button', { name: '3 mp' }).click();
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await expect(page.locator('.time span')).toHaveText(/0:06,3/);
  await expect(page.getByRole('button', { name: 'Címkártya módosítása: Más cím' })).toBeVisible();
  if (info.project.name !== 'gep' || !hasFfmpeg) return;
  const path = await save(page, info, 'Újrakódolás');
  expect((await inspect(path)).duration).toBeCloseTo(6.3, 1);
  const [r, g, b] = shadeAt(path, 3, 0.1, 0.1);
  expect(r).toBeGreaterThan(200);
  expect(g).toBeGreaterThan(160);
  expect(b).toBeLessThan(110);
  // Az eredeti felvétel a kártya után onnan folytatódik, ahol abbamaradt (52. kocka körül).
  expect(Math.abs(shadeAt(path, 4.72, 0.5, 0.5)[0] - 124)).toBeLessThan(12);
});

test('videó hangból: a hang megmarad, a hullám a beszéddel együtt mozog', async ({ page }, info) => {
  test.setTimeout(60_000);
  await open(page);
  await page.goto('/');
  const sound = scratch('beszed.m4a');
  test.skip(!hasFfmpeg);
  execFileSync('ffmpeg', ['-v', 'error', '-i', talk, '-vn', '-c:a', 'copy', '-t', '5', sound]);
  await page.getByTestId('sound-input').setInputFiles(sound);
  const dialog = page.getByRole('dialog', { name: 'Videó hangból' });
  await dialog.getByRole('button', { name: 'Négyzet' }).click();
  await dialog.getByRole('button', { name: 'Bordó' }).click();
  await dialog.getByRole('button', { name: 'Videó készítése' }).click();
  await expect(page.locator('.clip')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator('.time span')).toHaveText(/0:05,0/);
  if (info.project.name !== 'gep') return;
  const path = await save(page, info, 'Újrakódolás', 'beszed-vagott.mp4');
  const result = await inspect(path);
  expect([result.width, result.height]).toEqual([1080, 1080]);
  expect(result.audioDuration!).toBeCloseTo(5, 1);
  // Beszéd közben a középső oszlop magas, a 2,41–3,91 mp közti szünetben alacsony.
  const tall = (time: number) => {
    const column = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(time), '-i', path, '-frames:v', '1', '-vf', 'crop=4:ih:iw/2-2:0,scale=1:270:flags=area,format=rgb24', '-f', 'rawvideo', '-']);
    return Array.from({ length: 270 }, (_, i) => column[3 * i + 1]).filter((g) => g > 120).length;
  };
  const loud = Math.max(...[1, 1.3, 1.6, 1.9].map(tall));
  const quiet = Math.max(...[3.3, 3.5, 3.7].map(tall));
  expect(loud).toBeGreaterThan(40);
  expect(quiet).toBeLessThan(loud * 0.7); // a felvétel a szünetben is zajos
});

test('mozgó hanghullám: a rendes videóra is rátehető, és levehető', async ({ page }) => {
  await open(page, [talk]);
  await useTool(page, 'Mozgó hanghullám');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Felül' }).click();
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Gyors' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await useTool(page, 'Mozgó hanghullám');
  await expect(dialog.getByRole('button', { name: 'Felül' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Törlés' }).click();
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Gyors' })).toBeEnabled();
});

test('feliratfájl behozása: telefonon is, a vágatlan felvételhez készült is', async ({ page }) => {
  await open(page);
  await step(page, 45);
  await page.getByRole('button', { name: 'Eleje le' }).click();
  await useTool(page, 'Felirat');
  const dialog = page.getByRole('dialog');
  const srt = '1\r\n00:00:00,200 --> 00:00:01,000\r\nElső sor\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,200\r\nMásodik sor\r\n';
  await page.getByTestId('subtitle-input').setInputFiles({ name: 'kesz.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(srt) });
  // A videó már csak 1,8 mp, a felirat hosszabb nála: a vágatlan felvételhez tartozik.
  await expect(dialog.getByRole('button', { name: 'A vágatlan felvételhez' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('input[type=text], textarea')).toHaveCount(1);
  await expect(dialog.getByRole('textbox')).toHaveValue('Második sor');
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Feliratfájl letöltése (SRT)' }).click()]);
  expect(readFileSync(await file.path(), 'utf8')).toMatch(/00:00:00,(500|499) --> 00:00:01,(700|699)\r\nMásodik sor/);
  await dialog.getByRole('button', { name: 'A megvágott videóhoz' }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Első sor');
});

/** Hangos próbavideó: egy szín és egy hangmagasság. */
function toneVideo(name: string, color: string, sound: string, seconds: number): string {
  const path = scratch(name);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=320x180:r=30:d=${seconds}`, '-f', 'lavfi', '-i', `${sound}`, '-t', String(seconds), '-c:v', 'libx264', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-ac', '2', path]);
  return path;
}
/** Egy hangmagasság erőssége a [from, to) részben. */
function toneAt(path: string, hertz: number, from: number, to: number): number {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-ss', String(from), '-to', String(to), '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'], { maxBuffer: 1e8 });
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  let [re, im] = [0, 0];
  x.forEach((v, i) => { re += v * Math.cos((2 * Math.PI * hertz * i) / 8000); im += v * Math.sin((2 * Math.PI * hertz * i) / 8000); });
  return (2 * Math.hypot(re, im)) / x.length;
}

test('átnyúló hang és úsztatás: a kép marad, a hang előbb vált, a vége elhalkul', async ({ page }, info) => {
  test.skip(!hasFfmpeg);
  await open(page, [toneVideo('egy.mp4', 'red', 'sine=440', 4), toneVideo('ketto.mp4', 'blue', 'sine=1000', 4)]);
  // A második elejéből levágunk, hogy legyen mi előbb megszólaljon.
  await page.locator('.clip').nth(1).click({ position: { x: 60, y: 20 } });
  await page.keyboard.press('ArrowUp');
  for (let i = 0; i < 45; i++) await page.keyboard.press('ArrowRight');
  await page.getByRole('button', { name: 'Eleje le' }).click();
  await expect(page.locator('.time span')).toHaveText(/0:06,[45]/);
  await useTool(page, 'Átnyúló hang');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: '2 mp' })).toBeDisabled();
  await dialog.getByRole('button', { name: '1 mp' }).click();
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await expect(page.getByRole('button', { name: /Átnyúló hang módosítása/ })).toBeVisible();

  // Az előnézetben az átnyúlás alatt a videó hallgat, és a szomszéd szól helyette.
  await page.keyboard.press('Shift+ArrowRight');
  const loud = () => page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('.stage-frame video')].filter((v) => v.style.visibility !== 'hidden').map((v) => (v.muted ? 0 : v.volume)));
  await expect.poll(loud).toEqual([1]);
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(loud).toEqual([0]);
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(loud).toEqual([1]);

  await useTool(page, 'Hangerő');
  await dialog.getByRole('group', { name: 'Elhalkul a végén' }).getByRole('button', { name: '2 mp' }).click();
  await dialog.getByRole('button', { name: 'Beállítom' }).click();
  if (info.project.name !== 'gep') return;
  const path = await save(page, info, 'Gyors', 'egy-vagott.mp4');
  const result = await inspect(path);
  expect(result.duration).toBeCloseTo(6.5, 1);
  expect(toneAt(path, 440, 1, 2.8)).toBeGreaterThan(0.05);
  expect(toneAt(path, 1000, 1, 2.8)).toBeLessThan(0.01);
  // 3 és 4 mp között a kép még piros, de már a második hangja szól.
  expect(toneAt(path, 1000, 3.2, 3.9)).toBeGreaterThan(0.05);
  expect(toneAt(path, 440, 3.2, 3.9)).toBeLessThan(0.01);
  const [r, , b] = shadeAt(path, 3.6, 0.5, 0.5);
  expect(r).toBeGreaterThan(200);
  expect(b).toBeLessThan(60);
  expect(toneAt(path, 1000, 6.2, 6.4)).toBeLessThan(toneAt(path, 1000, 4.2, 4.4) * 0.3);
});

test('darab másolása: gombbal és billentyűvel, a címkártya szövege is vele megy', async ({ page }, info) => {
  await open(page);
  await useTool(page, 'Darab másolása');
  await expect(page.locator('.clip')).toHaveCount(2);
  await expect(page.locator('.time span')).toHaveText(/0:06,6/);
  await useTool(page, 'Címkártya');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Szöveg').fill('Kártya');
  await dialog.getByRole('button', { name: /^Ide: 0:03/ }).click();
  await expect(page.locator('.clip')).toHaveCount(3);
  if (info.project.name === 'gep') await page.keyboard.press('d');
  else await useTool(page, 'Darab másolása');
  await expect(page.locator('.clip')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Címkártya módosítása: Kártya' })).toHaveCount(2);
});

test('élő közelítések: a hosszú darabokon, és levehető', async ({ page }) => {
  await open(page, [talk]);
  await useTool(page, 'Élő közelítések');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Erős' }).click();
  await dialog.getByRole('button', { name: 'Kész' }).click();
  const scale = () => page.evaluate(() => {
    const shown = [...document.querySelectorAll<HTMLVideoElement>('.stage-frame video')].find((v) => v.style.visibility !== 'hidden')!;
    return Number(/matrix\(([\d.]+)/.exec(shown.style.transform)?.[1] ?? 1);
  });
  expect(await scale()).toBe(1);
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(scale).toBeCloseTo(1.16, 2);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(scale).toBeLessThan(1.12);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Gyors' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await useTool(page, 'Élő közelítések');
  await dialog.getByRole('button', { name: 'Törlés' }).click();
  await expect.poll(scale).toBe(1);
});

test('két kamera: magától arra vált, aki beszél, és megfordítható', async ({ page }, info) => {
  test.skip(!hasFfmpeg || info.project.name !== 'gep');
  test.setTimeout(60_000);
  // Két zajforrás felváltva, 4 mp-enként; a hang a távolabbi kamerához 2,5 ezredmásodperccel később ér.
  const syllables = Array.from({ length: 80 }, (_, i) => Math.abs(Math.sin(i * 127.1 + 3) * 43758.5453) % 1)
    .map((r, i) => `between(t,${(0.3 * i + 0.15 * r).toFixed(3)},${(0.3 * i + 0.15 * r + 0.06 + 0.1 * ((r * 7) % 1)).toFixed(3)})*${(0.3 + 0.7 * ((r * 13) % 1)).toFixed(2)}`).join('+');
  const speech = (first: number, second: number) => `anoisesrc=r=48000:d=24:seed=5:a=0.5,volume='${syllables}':eval=frame,asplit[a][b];[a]volume='lt(mod(t,8),4)':eval=frame,adelay=${first}S:all=1[x];[b]volume='gte(mod(t,8),4)':eval=frame,adelay=${second}S:all=1[y];[x][y]amix=inputs=2:normalize=0,asetpts=N/SR/TB`;
  const make = (name: string, color: string, first: number, second: number) => {
    const path = scratch(name);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=320x180:r=30:d=24`, '-filter_complex', `${speech(first, second)}[out]`, '-map', '0:v', '-map', '[out]', '-t', '24', '-c:v', 'libx264', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', path]);
    return path;
  };
  await open(page, [make('kamera1.mp4', 'red', 1, 120)]);
  await useTool(page, 'Két kamera');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('camera-input').setInputFiles(make('kamera2.mp4', 'blue', 120, 1));
  await dialog.getByRole('button', { name: 'Aki beszél, azt mutassa' }).click({ timeout: 20_000 });
  await expect(dialog.getByText('A 2. kamera 3 részen látszik.')).toBeVisible({ timeout: 20_000 });
  const spots = () => dialog.locator('.sort-bar.two span').evaluateAll((all) => all.map((el) => Math.round(parseFloat((el as HTMLElement).style.left) * 0.24)));
  expect(await spots()).toEqual([4, 12, 20]);
  await dialog.getByRole('button', { name: 'Csere' }).click();
  expect(await spots()).toEqual([0, 8, 16]);
  await dialog.getByRole('button', { name: 'Csere' }).click();
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await expect(page.locator('.clip')).toHaveCount(6);
});

/** A csomag régi modulformája miatt a függvény egy szinttel beljebb is lehet. */
const jsQR = ((jsqr as unknown as { default?: unknown }).default ?? jsqr) as (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;
const sampleVideo = join(import.meta.dirname, '../../public/minta.mp4');
/** A mozgó tábla közepe a próbafelvételen. */
const plateAt = (time: number) => ({ x: 0.5 + (190 * Math.sin(time * 1.3)) / 640, y: 0.5 + (70 * Math.cos(time * 1.7)) / 360 });
/** Egy képkocka képpontjai. */
function pixelsAt(path: string, time: number): { data: Uint8ClampedArray; width: number; height: number } {
  const [width, height] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path]).toString().trim().split(',').map(Number);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(time), '-i', path, '-frames:v', '1', '-vf', 'format=rgba', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 });
  return { data: new Uint8ClampedArray(raw), width, height };
}

test('QR-kód: a kész videóból beolvasható, a helye és a linkje módosítható', async ({ page }, info) => {
  await open(page, [sampleVideo]);
  await useTool(page, 'QR-kód');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Link').fill('pelda.hu/kenyér?a=1');
  await dialog.getByRole('button', { name: /^Beteszem ide/ }).click();
  await page.getByRole('button', { name: /^QR-kód módosítása/ }).click();
  await expect(dialog.getByLabel('Link')).toHaveValue('https://pelda.hu/kenyér?a=1');
  await dialog.getByLabel('Link').fill('https://pelda.hu/recept');
  await dialog.getByRole('button', { name: 'Kicsi' }).click();
  await dialog.getByRole('button', { name: 'Kész' }).click();
  if (info.project.name !== 'gep' || !hasFfmpeg) return;
  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  const { data, width, height } = pixelsAt(path, 2);
  expect(jsQR(data, width, height)?.data).toBe('https://pelda.hu/recept');
});

test('gépelt szöveg: betűnként jelenik meg, a végén villog a kurzor', async ({ page }, info) => {
  await open(page, [sampleVideo]);
  await useTool(page, 'Cím');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Gépelés' }).click();
  await dialog.getByLabel('Szöveg').fill('MMMMMMMMMMMMMMMMMMMM');
  await dialog.getByRole('button', { name: /^Beteszem ide/ }).click();
  if (info.project.name !== 'gep' || !hasFfmpeg) return;
  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  /** A legszélső fehér képpont a középső sorban, a kép szélességéhez mérve. */
  const reach = (time: number) => {
    const { data, width, height } = pixelsAt(path, time);
    let right = 0;
    for (let y = Math.round(height * 0.47); y < height * 0.53; y++) for (let x = 0; x < width; x++) if (data[4 * (y * width + x)] > 235 && data[4 * (y * width + x) + 2] > 235) right = Math.max(right, x / width);
    return right;
  };
  const steps = [0.7, 1.1, 1.5, 2.4].map(reach);
  steps.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(steps[i] + 0.03));
});

test('követő felirat: a mozgó táblával együtt megy, a kész videóban is', async ({ page }, info) => {
  test.setTimeout(60_000);
  const board = join(import.meta.dirname, '../fixtures/tabla-mozog.mp4');
  await open(page, [board]);
  await useTool(page, 'Követő felirat');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Mi álljon rajta?').fill('Ez a tábla');
  await dialog.getByRole('button', { name: 'Zöld' }).click();
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const box = (await dialog.locator('.mini-stage').boundingBox())!;
  const spot = plateAt(0);
  await page.mouse.click(box.x + box.width * spot.x, box.y + box.height * spot.y);
  await expect(dialog.locator('.tag-mark')).toHaveText('Ez a tábla');
  await dialog.getByRole('button', { name: 'Innen kövesse magától' }).click();
  await expect(dialog.getByText(/^Követtem/)).toBeVisible({ timeout: 40_000 });
  await dialog.getByRole('button', { name: 'Kész' }).click();
  await expect(page.getByRole('button', { name: 'Követő felirat módosítása: Ez a tábla' })).toBeVisible();
  if (info.project.name !== 'gep' || !hasFfmpeg) return;
  const path = await save(page, info, 'Gyors', 'tabla-mozog-vagott.mp4');
  /** A zöld címke alsó csúcsa. */
  const tip = (time: number) => {
    const { data, width, height } = pixelsAt(path, time);
    let [x, y] = [0, -1];
    for (let i = 0; i < width * height; i++) {
      const [r, g, b] = data.subarray(4 * i, 4 * i + 3);
      if (Math.abs(r - 0x2f) < 30 && Math.abs(g - 0xc7) < 30 && Math.abs(b - 0xa1) < 30) [x, y] = [i % width, Math.floor(i / width)];
    }
    return { x: x / width, y: y / height };
  };
  for (const time of [1, 2, 3]) {
    const [wanted, found] = [plateAt(time), tip(time)];
    expect(Math.abs(found.x - wanted.x), `${time} mp`).toBeLessThan(0.05);
    expect(Math.abs(found.y - wanted.y), `${time} mp`).toBeLessThan(0.07);
  }
});

test('útvonal térképen: a hang megy tovább alatta, és a megállók később módosíthatók', async ({ page }, info) => {
  test.setTimeout(60_000);
  await open(page, [sampleVideo]);
  await useTool(page, 'Útvonal térképen');
  const dialog = page.getByRole('dialog');
  const make = dialog.getByRole('button', { name: /^Beteszem ide/ });
  await expect(make).toBeDisabled();
  await dialog.getByLabel('Honnan').fill('budapest');
  await dialog.getByRole('button', { name: /^Budapest/ }).first().click();
  await dialog.getByLabel('Hová').fill('Nagymama háza');
  await expect(dialog.getByText('koppints a helyére a térképen')).toBeVisible();
  const map = (await dialog.locator('canvas').boundingBox())!;
  await page.mouse.click(map.x + map.width * 0.8, map.y + map.height * 0.5);
  await dialog.getByRole('button', { name: '4 mp' }).click();
  await make.click();
  await expect(dialog).toHaveCount(0, { timeout: 40_000 });
  await page.getByRole('button', { name: 'Bevágás módosítása: Budapest – Nagymama háza' }).click();
  await dialog.getByLabel('Hová').fill('becs');
  await dialog.getByRole('button', { name: /^Bécs Ausztria|^BécsAusztria/ }).click();
  await dialog.getByRole('button', { name: 'Kicserélem' }).click();
  await expect(page.getByRole('button', { name: 'Bevágás módosítása: Budapest – Bécs' })).toBeVisible({ timeout: 40_000 });
  if (info.project.name !== 'gep' || !hasFfmpeg) return;
  const path = await save(page, info, 'Gyors', 'minta-vagott.mp4');
  // A térkép világos szárazföldje tölti ki a kép sarkát, utána jön vissza a felvétel.
  const [r, g, b] = shadeAt(path, 2, 0.05, 0.95);
  expect(Math.min(r, g, b)).toBeGreaterThan(210);
  expect((await inspect(path)).duration).toBeCloseTo(12, 1);
});

test('bélyegkép-próba és a videó címe: két fülön ugyanaz, világos és sötét listában', async ({ page }) => {
  await open(page, [sampleVideo]);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Bélyegkép');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('A videó címe').fill('Egy nap a Balatonnál');
  await expect(dialog.locator('.try-words strong')).toHaveText(Array(4).fill('Egy nap a Balatonnál'));
  await expect.poll(() => dialog.locator('.try canvas').evaluateAll((all) => all.every((c) => (c as HTMLCanvasElement).width > 100))).toBe(true);
  await dialog.getByLabel('A videó címe').fill('Nagyon hosszú cím, ami a listákban biztosan nem fér ki egészen, mert túl sok a szó');
  await expect(dialog.getByText(/^A cím 8\d betű/)).toBeVisible();
  await tab(page, 'Leírás');
  await expect(dialog.getByLabel('A videó címe')).toHaveValue(/^Nagyon hosszú cím/);
});

test('átirat és címkék: behozott feliratból telefonon is', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, [sampleVideo]);
  await useTool(page, 'Felirat');
  const cue = (i: number, from: number, text: string) => `${i}\n00:00:0${from},000 --> 00:00:0${from},900\n${text}\n`;
  const srt = [cue(1, 1, 'Ma kovászos kenyeret sütünk.'), cue(2, 2, 'A kovászos kenyér hosszan kel.'), cue(3, 7, 'Kovászos kenyér, kész!')].join('\n');
  await page.getByTestId('subtitle-input').setInputFiles({ name: 'a.srt', mimeType: 'text/plain', buffer: Buffer.from(srt) });
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Leírás');
  const part = page.getByRole('region', { name: 'Átirat és címkék' });
  await part.getByRole('checkbox', { name: 'Időpontok a bekezdések elején' }).check();
  const [file] = await Promise.all([page.waitForEvent('download'), part.getByRole('button', { name: 'Átirat letöltése (TXT)' }).click()]);
  expect(file.suggestedFilename()).toBe('minta-atirat.txt');
  expect(readFileSync(await file.path(), 'utf8').trim().replace('\uFEFF', '')).toBe('[0:01] Ma kovászos kenyeret sütünk. A kovászos kenyér hosszan kel.\n\n[0:07] Kovászos kenyér, kész!');
  await expect(part.getByRole('button', { name: 'kovászos kenyér', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await part.getByRole('button', { name: '3 hashtag a leírásba' }).click();
  await expect(part.getByRole('button', { name: 'Kimásolva' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('#kovászoskenyér');
});

test('átirat a beszédből: a Leírás fülön egyszerre csak egy helyen kéri a leírást', async ({ page }, info) => {
  test.skip(info.project.name !== 'gep');
  await fakeSpeech(page, spoken('Sziasztok, üdv nálam! | Ma kenyeret sütünk. | Jó kenyeret.', 1));
  await open(page);
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  await tab(page, 'Leírás');
  await page.getByRole('button', { name: 'Javasolj fejezeteket' }).click();
  await expect(page.getByRole('button', { name: 'Letöltöm' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Átirat készítése a beszédből' }).click();
  await page.getByRole('button', { name: 'Letöltöm' }).click();
  await page.getByRole('button', { name: 'Leírom a videót' }).click();
  await expect(page.getByRole('button', { name: 'Átirat letöltése (TXT)' })).toBeVisible();
});

test.describe('ahol a böngésző nem ad tárhelyet (privát ablak)', () => {
  test.beforeEach(({ page }) => page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'getDirectory', { value: () => Promise.reject(new DOMException('Privát ablak', 'UnknownError')) });
    Reflect.deleteProperty(window, 'showSaveFilePicker');
    Reflect.deleteProperty(window, 'showDirectoryPicker');
  }));
  const download = async (page: Page, info: TestInfo) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Letöltés' }).click()]);
    const path = info.outputPath('kesz.mp4');
    await file.saveAs(path);
    return inspect(path);
  };

  test('gyorsan és újrakódolva is elkészül a videó, a memóriában', async ({ page }, info) => {
    await page.goto('/');
    await page.getByTestId('file-input').setInputFiles([video]);
    await expect(page.locator('.clip')).toHaveCount(1);
    await step(page, 50);
    await page.keyboard.press('s');
    await page.keyboard.press('Delete');
    await expect(page.locator('.time')).toContainText('/ 0:01,6');
    for (const mode of ['Gyors', 'Újrakódolás']) {
      await page.getByRole('button', { name: 'Mentés', exact: true }).click();
      await page.getByRole('radio', { name: mode }).check();
      await page.getByRole('button', { name: 'Videó elkészítése' }).click();
      await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 45_000 });
      const made = await download(page, info);
      expect(made.count).toBeGreaterThanOrEqual(50);
      expect(made.audioDuration).toBeGreaterThan(1.5);
      await page.keyboard.press('Escape');
    }
  });

  test('az itt készült darab is használható, és az eszközpróba elmondja, mi a határ', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Eszközpróba' }).click();
    await expect(page.getByText(/Privát ablak: a kész videó csak a memóriában fér el/)).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press('Escape');
    await page.getByTestId('file-input').setInputFiles([video]);
    await expect(page.locator('.clip')).toHaveCount(1);
    await useTool(page, 'Visszafelé');
    await page.getByRole('button', { name: /^Megfordítom/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('.clip')).toHaveCount(1);
  });
});

test.describe('ahol a saját tár megnyílik, de nem írható', () => {
  test.use({ serviceWorkers: 'block' });

  test('a megfordított darab az újratöltés után is megvan', async ({ page }, info) => {
    await page.route(/assets\/worker-.*\.js$/, async (route) => {
      const response = await route.fetch();
      const patch = `if(self.FileSystemFileHandle){FileSystemFileHandle.prototype.createSyncAccessHandle=async()=>{throw new DOMException('Nem megy','NotSupportedError')};const write=FileSystemFileHandle.prototype.createWritable;FileSystemFileHandle.prototype.createWritable=function(...o){if(this.name.startsWith('keszitett'))throw new DOMException('Nem megy','InvalidStateError');return write.apply(this,o)}}\n`;
      await route.fulfill({ response, body: patch + await response.text() });
    });
    await open(page);
    await useTool(page, 'Visszafelé');
    await page.getByRole('button', { name: /^Megfordítom/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
    await page.waitForTimeout(1500);
    expect(await page.evaluate(async () => {
      const names: string[] = [];
      for await (const name of (await navigator.storage.getDirectory() as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
      return names.filter((name) => name.startsWith('keszitett'));
    })).toEqual([]);
    await page.reload();
    await recent(page).click();
    await expect(page.locator('.clip')).toHaveCount(1);
    expect((await inspect(await save(page, info, 'Újrakódolás'))).count).toBe(100);
  });
});

test.describe('ha a gyors mentés menet közben leáll', () => {
  test.use({ serviceWorkers: 'block' });

  test('magától újrakódolva készül el, és a hibajelentésben nyoma marad', async ({ page, context }, info) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    // Olyan kódoló, ami a második kulcskockánál más fejlécet ad: a próbán átmegy, a mentés közepén derül ki.
    await page.route(/assets\/worker-.*\.js$/, async (route) => {
      const response = await route.fetch();
      const patch = `{const Native=self.VideoEncoder;self.VideoEncoder=class extends Native{constructor({output,error}){let config=null,keys=0;super({error,output:(chunk,meta)=>{
        config??=meta?.decoderConfig;
        if(chunk.type==='key'&&++keys===2){const head=config.description;const other=new Uint8Array(ArrayBuffer.isView(head)?head.buffer.slice(0):head.slice(0));other[other.length-1]^=1;meta={...meta,decoderConfig:{...config,description:other}}}
        output(chunk,meta)}})}}}\n`;
      await route.fulfill({ response, body: patch + await response.text() });
    });
    await open(page);
    await step(page, 20);
    await page.keyboard.press('s');
    await step(page, 25);
    await page.keyboard.press('s');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Delete');
    const made = await inspect(await save(page, info, 'Gyors'));
    expect(made.count).toBe(75);
    await page.keyboard.press('Escape');
    await useTool(page, 'Valami nem ment?');
    const report = page.getByRole('dialog', { name: 'Valami nem ment?' });
    await report.getByRole('button', { name: 'Kimásolom' }).click({ timeout: 20_000 });
    await expect(report.getByText('Kimásoltam.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/gyors mentés: .*A kódoló menet közben beállítást váltott/);
  });
});

test('a mentés módja nem ugrik át magától, ha a vizsgálat közben választottak', async ({ page }, info) => {
  // A vizsgálat itt egy másodpercig tart, mint egy hosszú, sok darabból álló videónál telefonon.
  await page.addInitScript(() => {
    const supported = VideoEncoder.isConfigSupported.bind(VideoEncoder);
    VideoEncoder.isConfigSupported = async (config) => {
      if (config.width === 128) await new Promise((resolve) => setTimeout(resolve, 1000));
      return supported(config);
    };
  });
  await open(page);
  await step(page, 20);
  await page.keyboard.press('s');
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Mentés', exact: true }).click();
  const [fast, precise] = ['Gyors', 'Újrakódolás'].map((name) => page.getByRole('radio', { name }));
  await expect(precise).toBeEnabled();
  await expect(precise).not.toBeChecked();
  await precise.click();
  await expect(fast).toBeEnabled();
  await page.waitForTimeout(300);
  await expect(precise).toBeChecked();
  await page.getByRole('button', { name: 'Videó elkészítése' }).click();
  await expect(page.getByRole('heading', { name: 'Kész a videó' })).toBeVisible({ timeout: 45_000 });
  expect((await inspect(await collect(page, info, 'h264-aac-vagott.mp4'))).count).toBe(20);
});
