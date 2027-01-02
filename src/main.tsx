import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/figtree/wght.css';
import { createRoot } from 'react-dom/client';
import { loadRest } from './components/lazily';
import { App } from './App';
import { watchProblems } from './log';
import './styles.css';

watchProblems();
createRoot(document.getElementById('root')!).render(<App />);
loadRest();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js');
}
