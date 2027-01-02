/** Az utolsó hibák, hogy a hibajelentésben benne legyenek. Csak itt, a memóriában vannak meg, sehová sem küldjük őket. */
interface Problem {
  at: number;
  text: string;
}

const MOST = 15;
const problems: Problem[] = [];

export function noteProblem(where: string, error: unknown) {
  const text = `${where}: ${error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : JSON.stringify(error)}`.slice(0, 400);
  const last = problems[problems.length - 1];
  if (last?.text === text) last.at = Date.now();
  else problems.push({ at: Date.now(), text });
  if (problems.length > MOST) problems.shift();
}

export const lastProblems = (): readonly Problem[] => problems;

export function watchProblems() {
  addEventListener('error', ({ error, message }) => noteProblem('oldal', error ?? message));
  addEventListener('unhandledrejection', ({ reason }) => noteProblem('háttér', reason));
  for (const kind of ['error', 'warn'] as const) {
    const own = console[kind].bind(console);
    console[kind] = (...parts: unknown[]) => {
      own(...parts);
      noteProblem('konzol', parts.map((p) => (p instanceof Error ? `${p.name}: ${p.message}` : String(p))).join(' '));
    };
  }
}
