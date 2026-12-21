import type { z } from 'zod';

import { checkCatalogRules } from './catalog-rules.ts';
import { CatalogSchema, SUPPORTED_SCHEMA_VERSION, type Catalog } from './catalog-schema.ts';

export { CatalogSchema };
export type {
  Benchmark, Catalog, Evidence, Listing, Model, Provider, Release, Score, Source, TaskRecipe,
} from './catalog-schema.ts';

export interface ValidationIssue {
  recordId: string;
  path: string;
  message: string;
}

export interface ValidateCatalogOptions {
  /** Defaults to true. Only synthetic fixtures may opt out. */
  production?: boolean;
  /** History and download builders independently filter their own permitted facts. */
  filterPublicationRights?: boolean;
}

export type CatalogValidation =
  | { ok: true; data: Catalog }
  | { ok: false; issues: ValidationIssue[] };

const sections = CatalogSchema.keyof().options;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Report envelope errors before inspecting individual records or their references.
function schemaVersion(input: Record<string, unknown>): string {
  const version = isRecord(input.release) && input.release.schemaVersion;
  return version === '1.0.0' || version === '1.1.0' ? version : SUPPORTED_SCHEMA_VERSION;
}

function checkRoot(input: Record<string, unknown>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(CatalogSchema.shape, key)) {
      issues.push({
        recordId: 'catalog', path: key,
        message: `unknown top-level field for schema ${schemaVersion(input)}`,
      });
    }
  }
  for (const section of sections) {
    const release = section === 'release';
    if (release ? !isRecord(input[section]) : !Array.isArray(input[section])) {
      issues.push({
        recordId: section, path: section,
        message: release ? 'must be an object' : 'must be an array',
      });
    }
  }
  return issues;
}

function recordIssue(section: string, recordId: string, field: string, message: string): ValidationIssue {
  const base = section === 'release' ? 'release' : `${section}[${recordId}]`;
  return { recordId, path: field ? `${base}.${field}` : base, message };
}

function formatField(path: readonly PropertyKey[]): string {
  let field = '';
  for (const segment of path) {
    if (typeof segment === 'number') field += `[${segment}]`;
    else field += field ? `.${String(segment)}` : String(segment);
  }
  return field;
}

/** Translate Zod's array offsets to the stable IDs used by both CLI and build diagnostics. */
function schemaIssues(input: Record<string, unknown>, error: z.ZodError): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const issue of error.issues) {
    const [sectionName, index] = issue.path;
    const section = String(sectionName);
    const collection = input[section];
    const release = section === 'release';
    const record: unknown = Array.isArray(collection) && typeof index === 'number'
      ? collection[index]
      : collection;
    const id = isRecord(record) ? record[release ? 'releaseId' : 'id'] : undefined;
    const fallback = release ? 'release' : `#${String(index)}`;
    const recordId = typeof id === 'string' && id.length > 0 ? id : fallback;
    const path = issue.path.slice(release ? 1 : 2);
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        issues.push(recordIssue(section, recordId, formatField([...path, key]),
          `unknown field for schema ${schemaVersion(input)}`));
      }
    } else {
      issues.push(recordIssue(section, recordId, formatField(path), issue.message));
    }
  }
  return issues;
}

function failure(issues: ValidationIssue[]): CatalogValidation {
  const seen = new Set<string>();
  const unique = issues.filter(({ recordId, path, message }) => {
    const key = `${recordId}\u0000${path}\u0000${message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ok: false, issues: unique };
}

export function validateCatalog(
  input: unknown,
  options: ValidateCatalogOptions = {},
): CatalogValidation {
  if (!isRecord(input)) {
    return failure([{ recordId: 'catalog', path: 'catalog', message: 'must be a JSON object' }]);
  }
  const issues = checkRoot(input);
  if (issues.length) return failure(issues);

  const parsed = CatalogSchema.safeParse(input);
  if (!parsed.success) return failure(schemaIssues(input, parsed.error));

  checkCatalogRules(parsed.data, options.production ?? true, (section, id, field, message) => {
    if (options.filterPublicationRights && section === 'sources' &&
        (field === 'permissions.history' || field === 'permissions.export')) return;
    issues.push(recordIssue(section, id, field, message));
  });
  return issues.length ? failure(issues) : { ok: true, data: parsed.data };
}
