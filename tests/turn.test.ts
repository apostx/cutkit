import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { openMedia } from '../src/media/open';
import { turnFile } from '../src/media/turn';

const load = (name: string) => new File([readFileSync(new URL(`./fixtures/${name}`, import.meta.url))], name, { type: 'video/mp4' });
const look = async (file: File) => {
  const { video, input } = await openMedia(file);
  const shape = [await video.getRotation(), await video.getDisplayWidth(), await video.getDisplayHeight()];
  input.dispose();
  return shape;
};

it('a forgatás csak a fejlécet írja át, és halmozódik', async () => {
  const file = load('h264-aac.mp4');
  const [, width, height] = await look(file);
  const once = (await turnFile(file, 90))!;
  expect(await look(once)).toEqual([90, height, width]);
  const twice = (await turnFile(once, 90))!;
  expect(await look(twice)).toEqual([180, width, height]);
  expect(await look((await turnFile(twice, 180))!)).toEqual([0, width, height]);
  const [a, b] = [new Uint8Array(await file.arrayBuffer()), new Uint8Array(await once.arrayBuffer())];
  expect(b.length).toBe(a.length);
  expect(a.filter((v, i) => v !== b[i]).length).toBeLessThan(37);
  expect([once.name, once.lastModified]).toEqual([file.name, file.lastModified]);
});

it('amiben nincs ilyen fejléc, azt nem bántja', async () => {
  expect(await turnFile(load('vp9-opus.webm'), 90)).toBeNull();
  expect(await turnFile(new File(['nem videó'], 'a.mp4'), 90)).toBeNull();
});
