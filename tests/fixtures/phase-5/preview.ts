import { build, preview } from 'astro';
import { validateCatalog, type Catalog } from '../../../src/domain/catalog.ts';

const ABSENT_CATALOG = 'export function loadProductionCatalog() { return { status: "absent", filePath: "data/catalog.json" }; }';

async function serve(outDir: string) {
  const server = await preview({ outDir, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  return { home: `http://127.0.0.1:${server.port}/ai-model-chooser/`, stop: () => server.stop() };
}

function catalogPlugin(source: string) {
  return {
    name: 'phase-5-test-catalog',
    enforce: 'pre' as const,
    load(id: string) {
      if (id.endsWith('/src/build/production-catalog.ts')) return source;
    },
  };
}

/** Keep each concurrent fixture build's Vite cache out of the shared project cache. */
function buildOptions(outDir: string) {
  return { outDir, cacheDir: `${outDir}-astro-cache`, logLevel: 'error' as const };
}

/**
 * Fixture builds substitute the catalog module, so the release hook cannot compare
 * their generated downloads with the production inputs on disk.
 */
export async function fixtureBuild(options: Parameters<typeof build>[0]) {
  const previous = process.env.AMC_SKIP_EXPORT_VERIFY;
  process.env.AMC_SKIP_EXPORT_VERIFY = '1';
  try {
    await build(options);
  } finally {
    if (previous === undefined) delete process.env.AMC_SKIP_EXPORT_VERIFY;
    else process.env.AMC_SKIP_EXPORT_VERIFY = previous;
  }
}

/** Build exactly as production does while no catalog is committed. */
export async function emptyPreview(outDir: string) {
  await fixtureBuild({
    ...buildOptions(outDir),
    vite: { plugins: [catalogPlugin(ABSENT_CATALOG)] },
  });
  return serve(outDir);
}

/** Substitute a reviewed test input only in the isolated static build. */
export async function homePreview(catalog: Catalog, outDir: string) {
  const result = validateCatalog(catalog, { production: false });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  const input = JSON.stringify({ status: 'valid', data: result.data });
  await fixtureBuild({
    ...buildOptions(outDir),
    vite: { plugins: [catalogPlugin(
      `export function loadProductionCatalog() { return ${input}; }`,
    )] },
  });
  return serve(outDir);
}
