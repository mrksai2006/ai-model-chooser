import { loadCatalogFile } from '../src/build/load-catalog.ts';

const DEFAULT_CATALOG_PATH = 'data/catalog.json';

const USAGE = [
  'Usage: npm run validate -- [--allow-fixtures] [catalog.json]',
  '',
  'Validates a catalog with production rules by default.',
  'Use --allow-fixtures only for synthetic Phase 2 test catalogs.',
].join('\n');

interface CliOptions {
  filePath: string;
  allowFixtures: boolean;
}

class UsageError extends Error {}

function parseArgs(argv: readonly string[]): CliOptions | 'help' {
  let filePath: string | undefined;
  let allowFixtures = false;

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') return 'help';
    if (arg === '--allow-fixtures') {
      allowFixtures = true;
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

  return { filePath: filePath ?? DEFAULT_CATALOG_PATH, allowFixtures };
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

  const result = loadCatalogFile(options.filePath, {
    production: !options.allowFixtures,
  });

  if (result.ok) {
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
    if (issue.recordId === 'file') {
      console.error(`  - ${issue.path}: ${issue.message}`);
    } else {
      console.error(`  - [${issue.recordId}] ${issue.path}: ${issue.message}`);
    }
  }
  return 1;
}

process.exitCode = main(process.argv.slice(2));
