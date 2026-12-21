import { existsSync, readFileSync } from 'node:fs';
import { CatalogSchema, type Catalog, type ValidationIssue } from '../domain/catalog.ts';
import { formatCatalogIssue } from './load-catalog.ts';
import { loadProductionCatalog } from './production-catalog.ts';

export const RELEASE_PATH = 'data/release.json';
const RELEASE_FIELDS = ['releaseId', 'asOf', 'schemaVersion', 'methodologyVersion'] as const;

export type ReleaseMetadataValidation =
  | { ok: true }
  | { ok: false; issues: ValidationIssue[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issue(path: string, message: string): ValidationIssue {
  return { recordId: 'release', path, message };
}

function checkReleaseFields(
  metadata: Record<string, unknown>,
  catalog: Catalog,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const field of RELEASE_FIELDS) {
    const actual = metadata[field];
    if (typeof actual !== 'string' || actual.trim().length === 0) {
      issues.push(issue(field, 'must be a non-empty string'));
      continue;
    }
    if (actual !== catalog.release[field]) {
      issues.push(issue(field, 'does not match the frozen catalog release'));
    }
  }
  return issues;
}

function checkRecipeVersions(
  actual: unknown,
  expected: Catalog['release']['recipeVersions'],
): ValidationIssue[] {
  if (!isRecord(actual)) {
    return [issue('recipeVersions', 'must be an object of recipe versions')];
  }
  const issues: ValidationIssue[] = [];
  const recipeIds = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  for (const recipeId of [...recipeIds].sort()) {
    if (!Object.hasOwn(actual, recipeId)) {
      issues.push(issue(`recipeVersions.${recipeId}`, 'missing metadata recipe version'));
    } else if (!Object.hasOwn(expected, recipeId)) {
      issues.push(issue(`recipeVersions.${recipeId}`, 'unexpected metadata recipe version'));
    } else if (actual[recipeId] !== expected[recipeId]) {
      issues.push(issue(`recipeVersions.${recipeId}`, 'does not match the frozen catalog recipe version'));
    }
  }
  return issues;
}

/**
 * Check that publish metadata names exactly the frozen catalog release. Missing
 * values are rejected rather than filled from the current build or clock.
 */
export function validateReleaseMetadata(metadata: unknown, catalog: Catalog): ReleaseMetadataValidation {
  if (!isRecord(metadata)) {
    return { ok: false, issues: [issue('metadata', 'must be an object')] };
  }
  const issues = [
    ...checkReleaseFields(metadata, catalog),
    ...checkRecipeVersions(metadata.recipeVersions, catalog.release.recipeVersions),
  ];
  return issues.length ? { ok: false, issues } : { ok: true };
}

export function readJson(path: string): unknown {
  const text = new TextDecoder('utf-8', { fatal: true });
  const bytes = readFileSync(path);
  try {
    return JSON.parse(text.decode(bytes));
  } catch {
    throw new Error(`${path}: invalid UTF-8 or JSON`);
  }
}

export function checkReleaseFile(catalog: Catalog) {
  const metadata = readJson(RELEASE_PATH);
  const validation = validateReleaseMetadata(metadata, catalog);
  if (!validation.ok) {
    throw new Error(`${RELEASE_PATH}:\n${validation.issues.map(formatCatalogIssue).join('\n')}`);
  }
  const parsed = CatalogSchema.shape.release.safeParse(metadata);
  if (!parsed.success || parsed.data.fixture) {
    throw new Error(`${RELEASE_PATH}: expected reviewed release metadata`);
  }
}

/** A matching, version-pinned release file is required once production data exists. */
export function loadReviewedRelease(): Catalog | null {
  const result = loadProductionCatalog();
  if (result.status === 'absent') {
    if (existsSync(RELEASE_PATH)) throw new Error(`${RELEASE_PATH}: missing ${result.filePath}`);
    return null;
  }
  if (result.status === 'invalid') {
    throw new Error(`${result.filePath}:\n${result.issues.map(formatCatalogIssue).join('\n')}`);
  }
  checkReleaseFile(result.data);
  return result.data;
}
