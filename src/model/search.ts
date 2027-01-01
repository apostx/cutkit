/** Ékezet és kis-nagybetű nélkül, szavakra bontva. */
export const wordsOf = (text: string): string[] => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9:]+/).filter(Boolean);

/** Illik-e egy szó egy másikhoz: a toldalékok miatt elég, ha az egyik a másikkal kezdődik, az összetétel miatt pedig, ha benne van. */
const alike = (asked: string, word: string) => word.startsWith(asked) || (asked.length >= 4 && word.includes(asked)) || (word.length >= 3 && asked.startsWith(word) && asked.length - word.length <= 5);

/**
 * Keresés név, rokon szavak és leírás szerint, a legjobb találat elöl. Minden beírt szónak illenie kell valamire.
 */
export function search<T extends { name: string; about: string; words?: string }>(items: readonly T[], query: string): T[] {
  const asked = wordsOf(query);
  if (asked.length === 0) return [];
  const scored = items.flatMap((item, order) => {
    const fields = [wordsOf(item.name), wordsOf(item.words ?? ''), wordsOf(item.about)];
    let score = 0;
    for (const word of asked) {
      const field = fields.findIndex((list) => list.some((w) => alike(word, w)));
      if (field < 0) return [];
      score += field;
    }
    return [{ item, score, order }];
  });
  // Ha van, aminek a neve vagy a dolga talál, a leírásban véletlenül előforduló szó csak zavarna.
  const sure = scored.filter(({ score }) => score < 2 * asked.length);
  return (sure.length ? sure : scored).sort((a, b) => a.score - b.score || a.order - b.order).map(({ item }) => item);
}
