import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Kiírja a service workert a build összes fájljának listájával, így az app net nélkül is elindul. */
function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    generateBundle(_, bundle) {
      // A beszédfelismerő futtatója 13 MB, és csak a felirathoz kell: azt nem töltjük le előre mindenkinek.
      const files = Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map') && !f.endsWith('.wasm')).sort();
      const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  // Relatív útvonalak: a GitHub Pages alkönyvtárából (/cutkit/) és saját domainről is működik.
  base: './',
  plugins: [react(), offline()],
  worker: { format: 'es' },
  test: { include: ['tests/*.test.ts'] },
});
