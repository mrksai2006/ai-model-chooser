import { build, preview } from 'astro';
import { validateCatalog, type Catalog } from '../../../src/domain/catalog.ts';

async function serve(outDir: string) {
  const server = await preview({ outDir, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  return { home: `http://127.0.0.1:${server.port}/ai-model-chooser/`, stop: () => server.stop() };
}

/** Keep each concurrent fixture build's Vite cache out of the shared project cache. */
function buildOptions(outDir: string) {
  return { outDir, cacheDir: `${outDir}-astro-cache`, logLevel: 'error' as const };
}

/** Build exactly as production does while no catalog is committed. */
export async function emptyPreview(outDir: string) {
  await build(buildOptions(outDir));
  return serve(outDir);
}

/** Substitute a reviewed test input only in the isolated static build. */
export async function homePreview(catalog: Catalog, outDir: string) {
  const result = validateCatalog(catalog, { production: false });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  const input = JSON.stringify({ status: 'valid', data: result.data });
  await build({
    ...buildOptions(outDir),
    vite: { plugins: [{
      name: 'phase-5-test-catalog', enforce: 'pre',
      load(id) {
        if (id.endsWith('/src/build/production-catalog.ts')) {
          return `export function loadProductionCatalog() { return ${input}; }`;
        }
      },
    }] },
  });
  return serve(outDir);
}
