/** Színstílus: csatornánként lineáris, ezért a lejátszó és a mentés pontosan ugyanazt számolja. */
export interface Look {
  id: string;
  name: string;
  /** Három sor, soronként a piros, a zöld, a kék szorzója és egy eltolás, 0–1 skálán. */
  matrix: readonly number[];
}

const LUMA = [0.2126, 0.7152, 0.0722];

/** Telítettség, kontraszt, színezés és eltolás egyetlen mátrixban. */
function mix({ saturation = 1, contrast = 1, tint = [1, 1, 1], lift = [0, 0, 0] }: { saturation?: number; contrast?: number; tint?: readonly number[]; lift?: readonly number[] }): number[] {
  return [0, 1, 2].flatMap((row) => [
    ...[0, 1, 2].map((column) => ((1 - saturation) * LUMA[column] + (row === column ? saturation : 0)) * contrast * tint[row]),
    (0.5 - 0.5 * contrast) * tint[row] + lift[row],
  ]);
}

export const LOOKS: Look[] = [
  { id: 'vivid', name: 'Élénk', matrix: mix({ saturation: 1.3, contrast: 1.08 }) },
  { id: 'warm', name: 'Meleg', matrix: mix({ saturation: 1.05, tint: [1.08, 1.01, 0.9], lift: [0.01, 0, -0.01] }) },
  { id: 'cool', name: 'Hideg', matrix: mix({ saturation: 0.95, tint: [0.92, 1, 1.09], lift: [-0.01, 0, 0.015] }) },
  { id: 'film', name: 'Fakó film', matrix: mix({ saturation: 0.72, contrast: 0.88, tint: [1.02, 1, 0.95], lift: [0.035, 0.03, 0.04] }) },
  { id: 'drama', name: 'Drámai', matrix: mix({ saturation: 0.82, contrast: 1.25, tint: [1, 0.99, 1.02] }) },
  { id: 'mono', name: 'Fekete-fehér', matrix: mix({ saturation: 0, contrast: 1.08 }) },
];

export const lookOf = (id: string | null) => LOOKS.find((look) => look.id === id) ?? null;

/** Egy szín a stílus szerint, 0–1 skálán; a tesztekhez és az ellenőrzéshez. */
export const applyLook = ({ matrix }: Look, rgb: readonly number[]) => [0, 1, 2].map((row) => (
  Math.min(1, Math.max(0, matrix[row * 4] * rgb[0] + matrix[row * 4 + 1] * rgb[1] + matrix[row * 4 + 2] * rgb[2] + matrix[row * 4 + 3]))));

/** Ugyanez CSS-szűrőként használható SVG-mátrix. */
export const svgMatrix = ({ matrix }: Look) => [0, 1, 2].map((row) => `${matrix.slice(row * 4, row * 4 + 3).map((v) => v.toFixed(5)).join(' ')} 0 ${matrix[row * 4 + 3].toFixed(5)}`).join(' ') + ' 0 0 0 1 0';
