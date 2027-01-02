import react from '@vitejs/plugin-react';
import { execFileSync } from 'node:child_process';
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
      // A felismerők futtatója 14 MB, a modellek 4–10 MB-osak, a térkép 1 MB, és nem mindenkinek kell: első használatkor töltődnek le.
      const files = Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map') && !/\.(wasm|onnx|dic|bin|json)$/.test(f)).sort();
      const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/** Melyik változat fut: a hibajelentésbe kell. */
function revision(): string {
  try {
    return process.env.GITHUB_SHA?.slice(0, 7) ?? execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'ismeretlen';
  }
}

export default defineConfig({
  define: { __REVISION__: JSON.stringify(revision()) },
  // Relatív útvonalak: a GitHub Pages alkönyvtárából (/cutkit/) és saját domainről is működik.
  base: './',
  plugins: [react(), offline()],
  worker: { format: 'es' },
  test: { include: ['tests/*.test.ts'] },
});
