import { existsSync } from 'node:fs';

import { readSnapshots } from '../src/build/history.ts';
import { formatCatalogIssue, loadCatalogFile } from '../src/build/load-catalog.ts';
import { PRODUCTION_CATALOG_PATH } from '../src/build/production-catalog.ts';
import { checkReleaseFile, RELEASE_PATH } from '../src/build/release.ts';

const USAGE = [
  'Usage: npm run validate -- [--allow-fixtures] [--require-catalog] [catalog.json]',
  '',
  'Validates a catalog with production rules by default.',
  'With no file argument, checks data/catalog.json. An absent default catalog is reported and',
  'exits 0 while launch data is pending; --require-catalog makes that absence a failure.',
  'For release review, --require-catalog also requires matching data/release.json and checks stored weeks.',
  'Use --allow-fixtures only for synthetic Phase 2 test catalogs.',
].join('\n');

interface CliOptions {
  filePath: string | undefined;
  allowFixtures: boolean;
  requireCatalog: boolean;
}

class UsageError extends Error {}

function parseArgs(argv: readonly string[]): CliOptions | 'help' {
  let filePath: string | undefined;
  let allowFixtures = false;
  let requireCatalog = false;

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') return 'help';
    if (arg === '--allow-fixtures') {
      allowFixtures = true;
      continue;
    }
    if (arg === '--require-catalog') {
      requireCatalog = true;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new UsageError(`unknown option: ${arg}`);
    }
    if (filePath !== undefined) {
      throw new UsageError('only one catalog file may be validated at a time');
    }
    filePath = arg;
  }

  return { filePath, allowFixtures, requireCatalog };
}

function main(argv: readonly string[]): number {
  let options: CliOptions | 'help';
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);
      console.error(USAGE);
      return 2;
    }
    throw error;
  }

  if (options === 'help') {
    console.log(USAGE);
    return 0;
  }

  const explicitPath = options.filePath !== undefined;
  const filePath = options.filePath ?? PRODUCTION_CATALOG_PATH;
  const releaseReview = !explicitPath && !options.allowFixtures &&
    (options.requireCatalog || existsSync(RELEASE_PATH));
  // Match the production build and importers: history and export rights are applied
  // independently by each output, while storage, display and ranking stay required.
  const result = loadCatalogFile(filePath, {
    production: !options.allowFixtures,
    filterPublicationRights: true,
  });

  // The build treats an absent production catalog as the pre-data state. Mirror that here
  // unless the caller explicitly requires a catalog, for example at release time.
  if (!result.ok && result.missing && !explicitPath && !options.requireCatalog && !releaseReview) {
    console.log(`No approved production catalog at ${result.filePath}: nothing to validate.`);
    console.log('The site builds without one until reviewed launch data is committed. Use --require-catalog to fail while it is absent.');
    return 0;
  }

  if (result.ok) {
    if (releaseReview) {
      try {
        checkReleaseFile(result.data);
        readSnapshots(result.data);
      } catch (error) {
        console.error('Validation failed:', error instanceof Error ? error.message : error);
        return 1;
      }
    }
    const { release, models, listings } = result.data;
    const modelLabel = models.length === 1 ? 'model' : 'models';
    const listingLabel = listings.length === 1 ? 'listing' : 'listings';
    console.log(
      `Validated ${result.filePath} (release ${release.releaseId}): ${models.length} ${modelLabel}, ${listings.length} ${listingLabel}.`,
    );
    return 0;
  }

  console.error(`Validation failed for ${result.filePath}:`);
  for (const issue of result.issues) {
    console.error(`  ${formatCatalogIssue(issue)}`);
  }
  return 1;
}

process.exitCode = main(process.argv.slice(2));
