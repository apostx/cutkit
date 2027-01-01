/** A lehető legnagyobb betű, amivel a szöveg legfeljebb három sorban elfér. */
export function fitText(
  text: string, width: number, height: number, measure: (line: string, size: number) => number,
): { size: number; lines: string[] } {
  const words = text.trim().split(/\s+/);
  const wrap = (size: number) => {
    const lines: string[] = [];
    for (const word of words) {
      const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && measure(longer, size) <= width) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    return lines;
  };
  const smallest = height * 0.05;
  let size = height * 0.2;
  for (;; size *= 0.94) {
    const lines = wrap(size);
    if (size <= smallest || (lines.length <= 3 && lines.every((line) => measure(line, size) <= width))) return { size, lines };
  }
}
