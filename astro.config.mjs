import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://mrksai2006.github.io',
  base: '/ai-model-chooser',
  trailingSlash: 'always',
  output: 'static',
  build: { inlineStylesheets: 'never' },
  vite: { plugins: [tailwindcss()] },
});
