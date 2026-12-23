import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { loadCatalogFile } from '../../src/build/load-catalog';
import { loadProductionCatalog } from '../../src/build/production-catalog';
import { validateCatalog } from '../../src/domain/catalog';
import { makeCatalog } from '../fixtures/phase-2/catalog';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const cliPath = join(repoRoot, 'scripts', 'validate.ts');
const temporaryDirectories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'ai-model-chooser-phase-2-'));
  temporaryDirectories.push(directory);
  return directory;
}

function writeJson(value: unknown): string {
  const filePath = join(temporaryDirectory(), 'catalog.json');
  writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
  return filePath;
}

function writeRaw(value: string | Uint8Array): string {
  const filePath = join(temporaryDirectory(), 'catalog.json');
  writeFileSync(filePath, value);
  return filePath;
}

function setRaw(target: object, key: string, value: unknown): void {
  (target as Record<string, unknown>)[key] = value;
}

function runCli(args: readonly string[], env: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function runCliIn(cwd: string, args: readonly string[]) {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env },
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    rmSync(temporaryDirectories.pop()!, { recursive: true, force: true });
  }
});

describe('EV2-06 — malformed catalog files', () => {
  it('loads a valid multi-provider catalog and reports the release summary', () => {
    const filePath = writeJson(makeCatalog());
    const result = runCli([filePath]);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Validated');
    expect(result.stdout).toContain(filePath);
    expect(result.stdout).toContain('release-2026-01-05');
    expect(result.stdout).toContain('1 model, 2 listings.');
  });

  const malformedCases: Array<{
    name: string;
    create: () => string;
    expected: string | RegExp;
  }> = [
    {
      name: 'a missing file',
      create: () => join(temporaryDirectory(), 'missing.json'),
      expected: 'file does not exist',
    },
    {
      name: 'an empty file',
      create: () => writeRaw(''),
      expected: /file is empty.*line 1, column 1/,
    },
    {
      name: 'truncated JSON',
      create: () => writeRaw('{"release":'),
      expected: /invalid JSON at line 1, column \d+/,
    },
    {
      name: 'a non-object root',
      create: () => writeRaw('\n  []'),
      expected: /must be a JSON object.*line 2, column 3/,
    },
    {
      name: 'an empty catalog object',
      create: () => writeRaw('{}'),
      expected: /empty catalog.*line 1, column 1/,
    },
    {
      name: 'invalid UTF-8',
      create: () => writeRaw(Buffer.from([0xff, 0xfe, 0x00])),
      expected: 'file is not valid UTF-8',
    },
  ];

  it.each(malformedCases)('rejects $name with a file diagnostic and nonzero exit', ({ create, expected }) => {
    const filePath = create();
    const result = runCli([filePath]);
    const output = `${result.stdout}\n${result.stderr}`;

    expect(result.status).toBe(1);
    expect(output).toContain('Validation failed');
    expect(output).toContain(filePath);
    expect(output).not.toContain('Validated ');
    expect(output).not.toContain('\n    at ');
    if (typeof expected === 'string') {
      expect(output).toContain(expected);
    } else {
      expect(output).toMatch(expected);
    }
  });
});

describe('EV2-12 — shared import and build validation', () => {
  const parityCases: Array<{
    name: string;
    mutate: (catalog: ReturnType<typeof makeCatalog>) => void;
  }> = [
    { name: 'a valid control', mutate: () => {} },
    {
      name: 'a duplicate model ID',
      mutate: (catalog) => {
        catalog.models.push({
          ...structuredClone(catalog.models[0]),
          slug: 'model-a-copy',
        });
      },
    },
    {
      name: 'a duplicate model slug',
      mutate: (catalog) => {
        catalog.models.push({
          ...structuredClone(catalog.models[0]),
          id: 'model-a-copy',
        });
      },
    },
    {
      name: 'a broken reference',
      mutate: (catalog) => {
        catalog.listings[0].modelId = 'model-missing';
      },
    },
  ];

  it.each(parityCases)(
    'returns the same verdict and diagnostics for $name',
    ({ mutate }) => {
      const catalog = makeCatalog();
      mutate(catalog);
      const filePath = writeJson(catalog);

      const fileResult = loadCatalogFile(filePath);
      const memoryResult = validateCatalog(catalog);

      expect(fileResult.ok).toBe(memoryResult.ok);
      if (!fileResult.ok && !memoryResult.ok) {
        expect(fileResult.issues).toEqual(memoryResult.issues);
      }
    },
  );

  it('reports a broken reference through the CLI with the record ID and field path', () => {
    const catalog = makeCatalog();
    catalog.listings[0].modelId = 'model-missing';
    const filePath = writeJson(catalog);
    const result = runCli([filePath]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('[listing-a1]');
    expect(result.stderr).toContain('listings[listing-a1].modelId');
  });
});

describe('EV2-13 — production fixture rejection', () => {
  it('rejects a fixture release by default and accepts it only for fixture validation', () => {
    const catalog = makeCatalog();
    catalog.release.fixture = true;
    const filePath = writeJson(catalog);

    const production = runCli([filePath]);
    expect(production.status).toBe(1);
    expect(production.stderr).toContain('release.fixture');
    expect(production.stderr).toContain('[release-2026-01-05]');

    const fixture = runCli(['--allow-fixtures', filePath]);
    expect(fixture.status).toBe(0);
    expect(fixture.stdout).toContain('Validated');
  });

  it('accepts history- or export-restricted sources like the production build', () => {
    for (const use of ['history', 'export'] as const) {
      const catalog = makeCatalog();
      catalog.sources[0].permissions[use] = false;
      const filePath = writeJson(catalog);
      const result = runCli([filePath]);

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('Validated');
    }
  });

  it('names the restricted upstream source in production diagnostics', () => {
    const catalog = makeCatalog();
    catalog.sources[0].permissions.publicStorage = false;
    const filePath = writeJson(catalog);
    const result = runCli([filePath]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('[source-owner]');
    expect(result.stderr).toContain('sources[source-owner].permissions.publicStorage');
  });
});

describe('EV2-14 — CLI diagnostics do not echo secrets', () => {
  it('omits a decoy secret, raw payload, and private note from the output', () => {
    const catalog = makeCatalog();
    const secret = 'sk-live-do-not-echo-123456';
    const rawPayload = '{"raw":"private-provider-payload"}';
    const privateNote = 'private note for the reviewer';
    catalog.listings[0].useUrl = secret;
    setRaw(catalog.models[0], 'rawProviderPayload', rawPayload);
    setRaw(catalog.models[0], 'privateNote', privateNote);
    const filePath = writeJson(catalog);
    const result = runCli([filePath]);
    const output = `${result.stdout}\n${result.stderr}`;

    expect(result.status).toBe(1);
    expect(output).toContain('listings[listing-a1].useUrl');
    expect(output).not.toContain(secret);
    expect(output).not.toContain(rawPayload);
    expect(output).not.toContain(privateNote);
  });
});

describe('Phase 2 regression checks across validation entry points', () => {
  function checkCatalog(catalog: ReturnType<typeof makeCatalog>, expectedPath?: string) {
    const path = writeJson(catalog);
    const domain = validateCatalog(catalog);
    const production = loadProductionCatalog(path);
    const cli = runCli([path]);

    if (!expectedPath) {
      expect(domain.ok).toBe(true);
      expect(production.status).toBe('valid');
      expect(cli.status).toBe(0);
      return;
    }

    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain(expectedPath);
    if (domain.ok || production.status !== 'invalid') throw new Error('Invalid catalog accepted');
    expect(production.issues).toEqual(domain.issues);
    expect(domain.issues).toContainEqual(expect.objectContaining({
      path: expectedPath,
      message: expect.stringMatching(/\S/),
    }));
    return { issues: domain.issues, stdout: cli.stdout, stderr: cli.stderr };
  }

  it('EV2-17: requires a citation covering the score value', () => {
    const catalog = makeCatalog();
    const score = catalog.scores[0];
    score.evidenceIds = ['evidence-model-a'];
    checkCatalog(catalog, 'scores[score-a-coding].evidenceIds');
    score.evidenceIds = ['evidence-score-a'];
    checkCatalog(catalog);
    score.evidenceIds.unshift('evidence-model-a');
    checkCatalog(catalog);
  });

  it('EV2-18: a shared recipe cannot widen a benchmark’s variants', () => {
    const catalog = makeCatalog();
    catalog.models[0].supportedVariants.push('ultra');
    catalog.benchmarks.push({
      ...catalog.benchmarks[0],
      id: 'benchmark-b', name: 'Benchmark B', evaluationIds: ['eval-b'], variants: ['ultra'],
    });
    const recipe = catalog.recipes[0];
    recipe.evaluationIds.push('eval-b');
    recipe.weights = { 'eval-coding-1': 50, 'eval-b': 50 };
    recipe.variants.push('ultra');
    checkCatalog(catalog);
    catalog.scores[0].variant = 'ultra';
    checkCatalog(catalog, 'scores[score-a-coding].variant');
  });

  it.each(['listing', 'recipe'])('EV2-19: omits rejected %s variants from diagnostics', (kind) => {
    const catalog = makeCatalog();
    const marker = 'synthetic-variant-marker';
    const listing = kind === 'listing';
    if (listing) catalog.listings[0].supportedVariants = [marker];
    else catalog.recipes[0].variants.push(marker);

    const diagnostics = checkCatalog(catalog, listing
      ? 'listings[listing-a1].supportedVariants'
      : 'recipes[recipe-coding].variants');
    expect(JSON.stringify(diagnostics)).not.toContain(marker);
  });
});

describe('EV2-11 — deterministic across timezones', () => {
  it('produces identical results under UTC and Asia/Kolkata', () => {
    const validPath = writeJson(makeCatalog());
    const validUtc = runCli([validPath], { TZ: 'UTC' });
    const validKolkata = runCli([validPath], { TZ: 'Asia/Kolkata' });

    expect(validUtc.status).toBe(0);
    expect(validKolkata.status).toBe(0);
    expect(validUtc.stdout).toBe(validKolkata.stdout);
    expect(validUtc.stderr).toBe(validKolkata.stderr);

    const invalid = makeCatalog();
    invalid.listings[0].offer.verifiedAt = '2026-01-05T12:00:00';
    const invalidPath = writeJson(invalid);
    const invalidUtc = runCli([invalidPath], { TZ: 'UTC' });
    const invalidKolkata = runCli([invalidPath], { TZ: 'Asia/Kolkata' });

    expect(invalidUtc.status).toBe(1);
    expect(invalidKolkata.status).toBe(1);
    expect(invalidUtc.stderr).toBe(invalidKolkata.stderr);
    expect(invalidUtc.stderr).toContain('listings[listing-a1].offer.verifiedAt');

    const impossible = makeCatalog();
    impossible.listings[0].offer.verifiedAt = '2026-02-30T12:00:00.000Z';
    const impossiblePath = writeJson(impossible);
    const impossibleUtc = runCli([impossiblePath], { TZ: 'UTC' });
    const impossibleKolkata = runCli([impossiblePath], { TZ: 'Asia/Kolkata' });

    expect(impossibleUtc.status).toBe(1);
    expect(impossibleKolkata.status).toBe(1);
    expect(impossibleUtc.stderr).toBe(impossibleKolkata.stderr);
    expect(impossibleUtc.stderr).toContain('listings[listing-a1].offer.verifiedAt');
  });
});

describe('EV3-31 — absent production catalog handling', () => {
  it('reports an absent default catalog without failing the check', () => {
    const cwd = temporaryDirectory();
    const result = runCliIn(cwd, []);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('No approved production catalog');
    expect(result.stdout).toContain('data');
    expect(result.stdout).toContain('catalog.json');
    expect(result.stdout).not.toContain('Validated ');
  });

  it('fails on an absent default catalog when --require-catalog is set', () => {
    const cwd = temporaryDirectory();
    const result = runCliIn(cwd, ['--require-catalog']);

    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain('Validated ');
    expect(result.stderr).toContain('Validation failed');
    expect(result.stderr).toContain('catalog.json');
    expect(result.stderr).toContain('file does not exist');
  });

  it('validates data/catalog.json at the default path when present', () => {
    const cwd = temporaryDirectory();
    const dataDir = join(cwd, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'catalog.json'), JSON.stringify(makeCatalog(), null, 2), 'utf8');
    const result = runCliIn(cwd, []);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Validated');
    expect(result.stdout).toContain('release-2026-01-05');
    expect(result.stdout).toContain('1 model, 2 listings.');
  });
});
