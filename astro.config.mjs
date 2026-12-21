import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

import { readFileSync } from 'node:fs';
import { buildExports, EXPORT_FILES } from './src/build/exports.ts';
import { loadReviewedRelease } from './src/build/release.ts';

function catalogValidation() {
  let downloads;
  return {
    name: 'catalog-validation',
    hooks: {
      'astro:build:start': () => {
        const catalog = loadReviewedRelease();
        downloads = catalog && buildExports(catalog).files;
      },
      'astro:build:done': ({ dir }) => {
        if (!downloads) return;
        for (const name of EXPORT_FILES) {
          const file = new URL(`exports/${name}`, dir);
          if (readFileSync(file, 'utf8') !== downloads[name]) throw new Error(`Incorrect export: ${name}`);
        }
      },
    },
  };
}

export default defineConfig({
  site: 'https://mrksai2006.github.io',
  base: '/ai-model-chooser',
  trailingSlash: 'always',
  output: 'static',
  build: { inlineStylesheets: 'never' },
  integrations: [catalogValidation()],
  vite: { plugins: [tailwindcss()] },
});
