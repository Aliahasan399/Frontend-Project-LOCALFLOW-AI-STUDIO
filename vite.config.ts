/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Rewrites the manifest's root-relative URLs to the configured Vite base at
 * build time. This makes PWA installation (`id`, `start_url`, `scope`, icons)
 * correct on sub-path deploys such as GitHub Pages without breaking root hosts.
 */
function baseAwareManifest(): Plugin {
  let base = '/';
  let outFile = '';
  return {
    name: 'base-aware-manifest',
    apply: 'build',
    configResolved(config) {
      base = config.base.endsWith('/') ? config.base : `${config.base}/`;
      outFile = path.resolve(config.root, config.build.outDir, 'manifest.webmanifest');
    },
    // Vite 8 copies public/ after generateBundle, so rewrite the emitted file
    // once the copy has completed.
    closeBundle() {
      if (!fs.existsSync(outFile)) return;
      const manifest = JSON.parse(fs.readFileSync(outFile, 'utf8')) as {
        id?: string;
        start_url?: string;
        scope?: string;
        icons?: Array<{ src: string }>;
      };
      const atBase = (url: string) => `${base}${url.replace(/^\//, '')}`;
      if (manifest.id) manifest.id = atBase(manifest.id);
      if (manifest.start_url) manifest.start_url = atBase(manifest.start_url);
      if (manifest.scope) manifest.scope = atBase(manifest.scope);
      manifest.icons = manifest.icons?.map((icon) => ({ ...icon, src: atBase(icon.src) }));
      fs.writeFileSync(outFile, `${JSON.stringify(manifest, null, 2)}\n`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), baseAwareManifest()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@huggingface/transformers') || id.includes('onnxruntime')) return 'ai-runtime';
          if (id.includes('pdfjs-dist')) return 'pdf-parser';
          if (id.includes('mammoth')) return 'docx-parser';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/integration/**/*.test.{ts,tsx}'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    css: false,
  },
});
