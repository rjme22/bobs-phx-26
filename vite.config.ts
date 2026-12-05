import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

export default defineConfig({
  base: '/bobs-phx-26/',
  plugins: [react(), tailwindcss(), {
    name: 'golf-precache',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const assets = JSON.stringify(Object.keys(bundle));
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: assets });
      this.emitFile({ type: 'asset', fileName: 'app-sw.js', source: readFileSync('public/sw.js', 'utf8').replace("'bobs-phx-shell-v1'", JSON.stringify(`bobs-phx-shell-${assets}`)) });
    },
  }],
});
