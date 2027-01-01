import { createContext } from 'react';
import { PLAIN_TINT, type Tint } from '../model/grade';
import { LOOKS, gradedLook, lookOf, svgMatrix, type Look } from '../model/looks';

/** A videó színstílusa; a kis lejátszók is ebből tudják. */
export const LookContext = createContext<Tint>(PLAIN_TINT);

/** A stílusok CSS-szűrőként: ugyanaz a számítás, mint a mentésben. Egyszer kell az oldalon lennie. */
export function LookFilters({ tint: { look, grades } }: { tint: Tint }) {
  const style = lookOf(look);
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      {[...LOOKS, ...(style?.gist ? [style] : [])].map((look) => <LookFilter key={look.id} id={`look-${look.id}`} look={look} />)}
      {Object.entries(grades).map(([id, grade]) => (
        <LookFilter key={id} id={`grade-${id}`} look={gradedLook(style, grade)!} />
      ))}
    </svg>
  );
}

/** Betöltött színfájlnál görbe és még egy mátrix is kell: ennyivel közelíti a böngésző szűrője. */
function LookFilter({ id, look }: { id: string; look: Look }) {
  return (
    <filter id={id} colorInterpolationFilters="sRGB">
      <feColorMatrix type="matrix" values={svgMatrix(look)} />
      {look.gist && (
        <>
          <feComponentTransfer>
            <feFuncR type="table" tableValues={look.gist.curves[0].map((v) => v.toFixed(4)).join(' ')} />
            <feFuncG type="table" tableValues={look.gist.curves[1].map((v) => v.toFixed(4)).join(' ')} />
            <feFuncB type="table" tableValues={look.gist.curves[2].map((v) => v.toFixed(4)).join(' ')} />
          </feComponentTransfer>
          <feColorMatrix type="matrix" values={svgMatrix(look.gist)} />
        </>
      )}
    </filter>
  );
}
