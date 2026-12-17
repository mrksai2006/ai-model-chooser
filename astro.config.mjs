import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

import { loadProductionCatalog } from './src/build/production-catalog.ts';

function catalogValidation() {
  return {
    name: 'catalog-validation',
    hooks: {
      'astro:build:start': () => {
        const result = loadProductionCatalog();
        if (result.status !== 'invalid') return;

        const diagnostics = result.issues.map((issue) =>
          issue.recordId === 'file'
            ? `- ${issue.path}: ${issue.message}`
            : `- [${issue.recordId}] ${issue.path}: ${issue.message}`,
        );
        throw new Error(
          `Catalog validation failed for ${result.filePath}:\n${diagnostics.join('\n')}`,
        );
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
