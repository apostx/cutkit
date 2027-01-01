import { describe, expect, it } from 'vitest';
import { EMPTY_PROJECT, type Project } from '../src/model/project';
import { markShort, placeShorts } from '../src/model/shorts';
import { removeRanges } from '../src/model/timeline';
import type { Clip, Source } from '../src/model/types';
import { packProject, unpackProject } from '../src/project/bundle';
import { restoreProject } from '../src/project/store';
import { describeStyle } from '../src/project/style';

const clips: Clip[] = [{ id: 'c', sourceId: 'film', in: 1, out: 60, muted: false }];
const source = (id: string, content: string, more: Partial<Source> = {}): Source =>
  ({ id, name: id, file: new File([content], `${id}.bin`, { type: 'video/mp4' }), handle: {} as FileSystemFileHandle, url: '', duration: 60, width: 2, height: 2, frameRate: 30, hasAudio: true, ...more });
const sources = new Map([['film', source('film', 'nagy videó')], ['logó', source('logó', 'kép', { still: true })]]);
const song = { id: 'dal', file: new File(['zene'], 'dal.mp3', { type: 'audio/mpeg' }), name: 'Dal', volume: 'soft' as const, duration: 9, loudness: -14 };
const project: Project = { ...EMPTY_PROJECT, clips, music: song, titleColors: { big: '#ffd23f' } };

describe('projektfájl', () => {
  it('oda-vissza minden megmarad, ékezettel és fájlokkal együtt', async () => {
    const { project: saved, files } = await unpackProject(packProject(project, sources, 12.5, true, 'Őszi túra'));
    expect(saved).toMatchObject({ time: 12.5, clips, titleColors: { big: '#ffd23f' }, music: { id: 'dal', volume: 'soft' } });
    expect(saved.sources.map((s) => [s.id, s.size, s.handle])).toEqual([['film', 11, undefined], ['logó', 4, undefined]]);
    expect(await Promise.all([...files].map(async ([id, f]) => [id, f.name, f.type, await f.text()]))).toEqual([
      ['film', 'film.bin', 'video/mp4', 'nagy videó'], ['logó', 'logó.bin', 'video/mp4', 'kép'], ['dal', 'dal.mp3', 'audio/mpeg', 'zene'],
    ]);
    expect(restoreProject(saved, { ...song, file: files.get('dal')! })).toMatchObject({ clips, music: { name: 'Dal' }, inserts: [] });
  });
  it('a nagy videók kihagyhatók, a kis kellékek akkor is benne vannak', async () => {
    const { project: saved, files } = await unpackProject(packProject(project, sources, 0, false, 'x'));
    expect([...files.keys()]).toEqual(['logó', 'dal']);
    expect(saved.sources).toHaveLength(2); // a hiányzót a megnyitáskor kéri
  });
  it('idegen, sérült vagy csonka fájlt érthető üzenettel utasít vissza', async () => {
    const good = packProject(project, sources, 0, true, 'x');
    const broken = [
      new File(['ez nem projekt'], 'a.cutkit'), new File([], 'b.cutkit'), new File([good.slice(0, 200)], 'c.cutkit'), new File([good.slice(0, good.size - 3)], 'd.cutkit'),
      packProject({ ...project, clips: [{ ...clips[0], sourceId: 'nincs ilyen' }] }, sources, 0, true, 'x'),
    ];
    for (const file of broken) await expect(unpackProject(file)).rejects.toThrow('sérült, vagy nem a CutKit készítette');
  });
});

it('összegyűjtött Shortsok: a jelenettel együtt mozognak', () => {
  const marks = [markShort(clips, 30, 45, 0.3)!, markShort(clips, 5, 15, 0.7)!];
  expect(placeShorts(marks, clips).map(({ from, to, x }) => [from, to, x])).toEqual([[5, 15, 0.7], [30, 45, 0.3]]);
  expect(placeShorts(marks, removeRanges(clips, [{ from: 0, to: 20 }])).map(({ from, to }) => [from, to])).toEqual([[10, 25]]);
});

it('a stílus leírása azt sorolja, ami benne van', () => {
  expect(describeStyle({ logo: null, music: null, titleColors: {} })).toBe('');
  expect(describeStyle({ logo: null, music: song, titleColors: { name: '#fff' } })).toBe('zene (Dal), a címek színe');
});
