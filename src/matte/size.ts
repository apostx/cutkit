/** Ekkora képet kap a háló, fekve vagy állva. */
const LONG = 512;
const SHORT = 320;

export const matteSize = (width: number, height: number) => (width >= height ? { width: LONG, height: SHORT } : { width: SHORT, height: LONG });
