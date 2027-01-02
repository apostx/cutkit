import { lastProblems } from '../log';
import type { Ability } from '../media/ability';
import { reader } from '../media/lazy';
import { formatBytes, formatTime } from '../model/format';
import type { Project } from '../model/project';
import { totalDuration } from '../model/timeline';
import type { Source } from '../model/types';

declare const __REVISION__: string;

const LEVELS = { good: 'megy', part: 'részben', bad: 'NEM megy' };

/** A fájlok neve elárulhat valamit a videóról, ezért sorszám kerül a helyükre. */
export function withoutNames(text: string, sources: Iterable<Source>): string {
  const names = [...sources].flatMap((s, i) => [s.file.name, s.name].filter((n) => n.length > 2).map((n) => [n, `${i + 1}. felvétel`] as const));
  return names.sort(([a], [b]) => b.length - a.length).reduce((rest, [name, number]) => rest.split(name).join(number), text);
}

async function sourceLine(source: Source, i: number): Promise<string> {
  const start = `  ${i + 1}. felvétel: `;
  if (source.still) return `${start}fotó, ${source.width}×${source.height}, ${formatBytes(source.file.size)}`;
  if (source.sound) return `${start}hang, ${formatTime(source.duration, false)}, ${formatBytes(source.file.size)}`;
  const facts = [`${source.width}×${source.height}`, `${Math.round(source.frameRate * 100) / 100} fps`, formatTime(source.duration, false), formatBytes(source.file.size), ...(source.hdr ? [`HDR (${source.hdr})`] : []), ...(source.made ? ['a program készítette'] : [])];
  try {
    const { input, video, audio } = await (await reader()).openMedia(source.file);
    facts.unshift(await video.getCodecParameterString() ?? 'ismeretlen kép', audio ? await audio.getCodecParameterString() ?? 'ismeretlen hang' : 'hang nélkül');
    input.dispose();
  } catch (error) {
    facts.push(`nem nyitható meg: ${(error as Error).message}`);
  }
  return start + facts.join(', ');
}

/** Mit használ a projekt, darabszámmal; a tartalma (szöveg, cím) nincs benne. */
const used = (project: Project) => Object.entries(project).flatMap(([key, value]: [string, unknown]) => {
  if (Array.isArray(value)) return value.length ? [`${key} ${value.length}`] : [];
  if (value && typeof value === 'object') return Object.keys(value).length ? [key] : [];
  return value ? [key] : [];
}).join(', ');

/** Minden, ami egy hiba megtalálásához kell, szövegként. Nem küldjük sehová: a felhasználó másolja ki. */
export async function problemReport(abilities: readonly Ability[], project: Project, sources: ReadonlyMap<string, Source>): Promise<string> {
  const all = [...sources.values()];
  const time = new Intl.DateTimeFormat('hu', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const problems = lastProblems();
  return withoutNames([
    `Változat: ${__REVISION__}`,
    `Böngésző: ${navigator.userAgent}`,
    `Képernyő: ${innerWidth}×${innerHeight}, ${Math.round(devicePixelRatio * 100) / 100}×, ${matchMedia('(pointer: coarse)').matches ? 'érintős' : 'egeres'}`,
    `Gép: ${navigator.hardwareConcurrency} szál, memória: ${(navigator as { deviceMemory?: number }).deviceMemory ?? '?'} GB`,
    'Eszközpróba:',
    ...abilities.map(({ name, level, detail }) => `  ${name}: ${LEVELS[level]}${detail ? ` (${detail})` : ''}`),
    ...(project.clips.length ? [`Videó: ${project.clips.length} darab, ${formatTime(totalDuration(project.clips), false)}`, `Használja: ${used(project)}`, ...(await Promise.all(all.map(sourceLine)))] : ['Videó: nincs megnyitva']),
    problems.length ? 'Utolsó hibák:' : 'Utolsó hibák: nincs',
    ...problems.map(({ at, text }) => `  ${time.format(at)} ${text}`),
  ].join('\n'), all);
}
