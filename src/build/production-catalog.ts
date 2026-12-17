import { resolve } from 'node:path';

import type { Catalog, ValidationIssue } from '../domain/catalog.ts';
import { loadCatalogFile } from './load-catalog.ts';

export const PRODUCTION_CATALOG_PATH = 'data/catalog.json';

export type ProductionCatalogResult =
  | { status: 'absent'; filePath: string }
  | { status: 'valid'; filePath: string; data: Catalog }
  | { status: 'invalid'; filePath: string; issues: ValidationIssue[] };

/** Load the committed production catalog, if one exists, with production rules. */
export function loadProductionCatalog(
  inputPath: string = PRODUCTION_CATALOG_PATH,
): ProductionCatalogResult {
  const filePath = resolve(inputPath);
  const result = loadCatalogFile(filePath, { production: true });
  if (!result.ok) {
    if (result.missing) {
      return { status: 'absent', filePath: result.filePath };
    }
    return { status: 'invalid', filePath: result.filePath, issues: result.issues };
  }

  return { status: 'valid', filePath: result.filePath, data: result.data };
}
