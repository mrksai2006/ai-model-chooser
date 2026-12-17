import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadProductionCatalog } from '../../src/build/production-catalog';
import { makeCatalog } from '../fixtures/phase-2/catalog';

const temporaryDirectories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'ai-model-chooser-production-'));
  temporaryDirectories.push(directory);
  return directory;
}

function writeJson(value: unknown): string {
  const filePath = join(temporaryDirectory(), 'catalog.json');
  writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
  return filePath;
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    rmSync(temporaryDirectories.pop()!, { recursive: true, force: true });
  }
});

describe('P2.2 — production build validation', () => {
  it('reports an absent production catalog without failing the current build', () => {
    const filePath = join(temporaryDirectory(), 'missing.json');
    expect(loadProductionCatalog(filePath).status).toBe('absent');
  });

  it('accepts a valid production catalog', () => {
    const filePath = writeJson(makeCatalog());
    const result = loadProductionCatalog(filePath);

    expect(result.status).toBe('valid');
    if (result.status === 'valid') {
      expect(result.data.release.releaseId).toBe('release-2026-01-05');
    }
  });

  it('rejects a fixture-tagged release before the build can publish it', () => {
    const catalog = makeCatalog();
    catalog.release.fixture = true;
    const filePath = writeJson(catalog);
    const result = loadProductionCatalog(filePath);

    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          recordId: 'release-2026-01-05',
          path: 'release.fixture',
        }),
      );
    }
  });

  it('rejects a restricted upstream publisher before the build can publish it', () => {
    const catalog = makeCatalog();
    catalog.sources[0].permissions.publicStorage = false;
    const filePath = writeJson(catalog);
    const result = loadProductionCatalog(filePath);

    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          recordId: 'source-owner',
          path: 'sources[source-owner].permissions.publicStorage',
        }),
      );
    }
  });

  it('reports a malformed production catalog instead of throwing a stack trace', () => {
    const filePath = join(temporaryDirectory(), 'catalog.json');
    writeFileSync(filePath, '{"release":', 'utf8');
    const result = loadProductionCatalog(filePath);

    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.issues[0]).toEqual(
        expect.objectContaining({
          recordId: 'file',
          path: filePath,
          message: expect.stringMatching(/invalid JSON at line 1, column \d+/),
        }),
      );
    }
  });
});
