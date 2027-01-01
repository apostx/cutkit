/**
 * A videóolvasó a program legnagyobb része, de csak akkor kell, amikor már van megnyitott fájl. Ezért külön töltődik,
 * és a fő szálon futó kód csak ezen át éri el.
 */
export const reader = () => import('./open');
export const grabber = () => import('../picture/preview');
