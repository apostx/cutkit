import type { PickedFile } from './files';

interface LaunchParams {
  files?: readonly FileSystemFileHandle[];
}

/**
 * Fájlok, amikkel a programot kívülről nyitották meg: a telefon Megosztás menüjéből (a service worker adja át), vagy a
 * telepített programmal, „Megnyitás ezzel”. Visszaadja a leiratkozást.
 */
export function receiveFiles(onFiles: (files: PickedFile[]) => void): () => void {
  const queue = (window as { launchQueue?: { setConsumer(consumer: (params: LaunchParams) => void): void } }).launchQueue;
  queue?.setConsumer(({ files }) => {
    if (files?.length) void Promise.all(files.map(async (handle) => ({ file: await handle.getFile(), handle }))).then(onFiles);
  });

  const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  if (!worker || !new URLSearchParams(location.search).has('megosztva')) return () => {};
  // Frissítéskor ne várjon még egyszer ugyanarra.
  history.replaceState(null, '', location.pathname);
  // Nagy fájlnál a service worker még olvashatja a kérést, amikor az oldal már kész: fél percig kérdezzük.
  let asked = 0;
  const ask = () => void worker.ready.then(({ active }) => (worker.controller ?? active)?.postMessage('megosztva?'));
  const timer = setInterval(() => (++asked > 60 ? stop() : ask()), 500);
  const receive = ({ data }: MessageEvent<{ type?: string; files?: File[] }>) => {
    if (data?.type !== 'megosztva') return;
    stop();
    if (data.files?.length) onFiles(data.files.map((file) => ({ file })));
  };
  const stop = () => {
    clearInterval(timer);
    worker.removeEventListener('message', receive);
  };
  worker.addEventListener('message', receive);
  worker.startMessages();
  ask();
  return stop;
}
