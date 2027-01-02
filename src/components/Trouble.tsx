import { createContext, useContext } from 'react';

/** Megnyitja a hibajelentést; bármelyik ablakból, az ablak fölött. */
export const ReportContext = createContext<() => void>(() => {});

/** Hibaüzenet, amiből a hiba jelenthető is. */
export function Trouble({ text }: { text: string }) {
  const report = useContext(ReportContext);
  return <p className="error" role="alert">{text} <button type="button" className="link" onClick={report}>Hibajelentés</button></p>;
}
