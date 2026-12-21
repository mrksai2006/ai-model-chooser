import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { validateCatalog, type Catalog } from '../../src/domain/catalog.ts';
import { proposeManualImport, approveImport } from './manual.ts';
import { proposeModels, proposeBenchmarks } from './openrouter.ts';
import { proposeHuggingFace } from './huggingface.ts';
import { buildCoverageReport } from './coverage.ts';
import { recommendCatalog } from '../../src/domain/recommendation.ts';
import { utcMillis } from '../../src/domain/catalog-schema.ts';
import { formatCatalogIssue } from '../../src/build/load-catalog.ts';
import { parseIdentityMappings } from './manual-input.ts';
import type { IdentityMapping } from './identity.ts';
import type { ImportProposal } from './proposal.ts';
import type { ImportSection } from './proposal.ts';

interface CliOptions {
  catalogPath: string;
  approve: boolean;
  write: boolean;
  noWrite?: boolean;
  format?: 'json' | 'csv';
  section?: ImportSection;
  mappingsPath?: string;
  repository?: string;
  maxAttempts?: number;
  maxElapsedMs?: number;
  timeoutMs?: number;
  maxRetryAfterMs?: number;
  sourceId?: string;
}

function defaultCatalogPath(): string {
  return (
    process.env.PRODUCTION_CATALOG_PATH?.trim() ||
    path.resolve(process.cwd(), 'data', 'catalog.json')
  );
}

function parseArgs(argv: string[]): { command: string; positional: string[]; options: CliOptions } {
  const [command = 'help', ...rest] = argv;
  const positional: string[] = [];
  const options: CliOptions = {
    catalogPath: defaultCatalogPath(),
    approve: false,
    write: false,
  };
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]!;
    const readValue = (): string => {
      const value = rest[index + 1];
      if (value === undefined) throw new Error(`Missing value for ${arg}`);
      index += 1;
      return value;
    };
    switch (arg) {
      case '--approve':
        options.approve = true;
        break;
      case '--write':
        options.write = true;
        break;
      case '--no-write':
        options.noWrite = true;
        break;
      case '--catalog':
        options.catalogPath = path.resolve(readValue());
        break;
      case '--format': {
        const value = readValue();
        if (value !== 'json' && value !== 'csv') throw new Error('--format must be json or csv');
        options.format = value;
        break;
      }
      case '--section': {
        const value = readValue() as ImportSection;
        options.section = value;
        break;
      }
      case '--mappings':
        options.mappingsPath = path.resolve(readValue());
        break;
      case '--repository':
        options.repository = readValue();
        break;
      case '--source-id':
        options.sourceId = readValue();
        break;
      case '--max-attempts':
        options.maxAttempts = Number(readValue());
        break;
      case '--max-elapsed-ms':
        options.maxElapsedMs = Number(readValue());
        break;
      case '--timeout-ms':
        options.timeoutMs = Number(readValue());
        break;
      case '--max-retry-after-ms':
        options.maxRetryAfterMs = Number(readValue());
        break;
      case '--':
        positional.push(...rest.slice(index + 1));
        index = rest.length;
        break;
      default:
        if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`);
        positional.push(arg);
    }
  }
  return { command, positional, options };
}

async function readJsonFile(filePath: string): Promise<unknown> {
  return JSON.parse(await readFile(filePath, 'utf8')) as unknown;
}

async function readApprovedCatalog(filePath: string, filterPublicationRights: boolean): Promise<Catalog> {
  let input: unknown;
  try {
    input = await readJsonFile(filePath);
  } catch (error) {
    throw new Error(
      `Could not read approved catalog at ${path.relative(process.cwd(), filePath)}: ${
        error instanceof Error ? error.message : 'unknown error'
      }`,
    );
  }
  const validation = validateCatalog(input, { filterPublicationRights });
  if (!validation.ok) {
    throw new Error(
      `Approved catalog failed validation:\n${validation.issues.map(formatCatalogIssue).join('\n')}`,
    );
  }
  return validation.data;
}

function readMappings(input: unknown, filePath: string): IdentityMapping[] | undefined {
  const list = Array.isArray(input)
    ? input
    : typeof input === 'object' && input !== null && Array.isArray((input as { mappings?: unknown }).mappings)
      ? ((input as { mappings: unknown[] }).mappings)
      : undefined;
  if (!list) {
    throw new Error(`Mappings file ${filePath} must be an array or contain a mappings array`);
  }
  const parsed = parseIdentityMappings(list, filePath);
  if (!Array.isArray(parsed)) {
    throw new Error(
      `${parsed.reason}: ${parsed.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`,
    );
  }
  return parsed;
}

async function writeApprovedCatalog(filePath: string, catalog: Catalog): Promise<void> {
  const temporary = `${filePath}.tmp-${process.pid}`;
  await writeFile(temporary, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  await rename(temporary, filePath);
}

function printProposal(
  proposal: ImportProposal,
  catalogPath: string,
): void {
  console.log(JSON.stringify(proposal, null, 2));
  if (proposal.status === 'pending_review') {
    console.error(
      `Proposal requires human review. Approved catalog ${catalogPath} was not changed. Re-run with --approve to promote reviewed changes.`,
    );
  }
}

async function main(): Promise<number> {
  const { command, positional, options } = parseArgs(process.argv.slice(2));
  if (command === 'help' || command === '--help') {
    console.log(
      [
        'Usage: node scripts/import/cli.ts <command> [options]',
        '',
        'Commands:',
        '  manual [file]            Propose changes from CSV or JSON input (file defaults to stdin)',
        '  models                   Propose listing metadata updates from OpenRouter Models',
        '  benchmarks               Propose benchmark scores from OpenRouter Benchmarks',
        '  huggingface <repository> Assess a Hugging Face model card for permitted metadata',
        '  coverage                 Print the task/access coverage review report',
        '  ranked-coverage          Print ranked picks and exclusions at release.asOf',
        '',
        'Options:',
        '  --catalog <path>         Approved catalog path (default: PRODUCTION_CATALOG_PATH or data/catalog.json)',
        '  --approve                Approve a valid pending proposal and apply it (use --no-write to preview)',
        '  --write                  Atomically write an approved catalog back to --catalog (implied by --approve)',
        '  --no-write               With --approve, validate and print without updating --catalog',
        '  --format <json|csv>      Manual input format',
        '  --section <name>         Manual input catalog section',
        '  --mappings <path>        Identity mapping array JSON file',
        '  --source-id <id>         Approved source for Hugging Face or fallback metadata',
        '  --max-attempts <n>       Bounded HTTP request attempts',
        '  --max-elapsed-ms <n>     HTTP retry time budget',
        '  --max-retry-after-ms <n> Maximum honored Retry-After delay',
        '  --timeout-ms <n>         Per-request timeout',
      ].join('\n'),
    );
    return 0;
  }

  const approved = await readApprovedCatalog(options.catalogPath, command === 'ranked-coverage');
  let proposal: ImportProposal | undefined;
  let approvedCatalog: Catalog | undefined;

  if (command === 'ranked-coverage') {
    const { coverage } = recommendCatalog(approved, { nowMs: utcMillis(approved.release.asOf) });
    console.log(JSON.stringify(coverage, null, 2));
    return 0;
  }

  if (command === 'coverage') {
    console.log(JSON.stringify(buildCoverageReport(approved), null, 2));
    return 0;
  }

  if (command === 'manual') {
    const inputPath = positional[0];
    let text: string;
    if (inputPath === undefined || inputPath === '-') {
      const chunks: Buffer[] = [];
      for await (const chunk of process.stdin) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      text = Buffer.concat(chunks).toString('utf8');
    } else {
      text = await readFile(path.resolve(inputPath), 'utf8');
    }
    const mappings = options.mappingsPath
      ? readMappings(await readJsonFile(options.mappingsPath), options.mappingsPath)
      : undefined;
    proposal = await proposeManualImport(approved, text, {
      fileName: inputPath ?? 'stdin',
      ...(options.format ? { format: options.format } : {}),
      ...(options.section ? { section: options.section } : {}),
      ...(mappings ? { mappings } : {}),
    });
  } else if (command === 'models') {
    proposal = await proposeModels(approved, {
      ...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
      ...(options.maxElapsedMs !== undefined ? { maxElapsedMs: options.maxElapsedMs } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.maxRetryAfterMs !== undefined
        ? { maxRetryAfterMs: options.maxRetryAfterMs }
        : {}),
    });
  } else if (command === 'benchmarks') {
    proposal = await proposeBenchmarks(approved, {
      ...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
      ...(options.maxElapsedMs !== undefined ? { maxElapsedMs: options.maxElapsedMs } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.maxRetryAfterMs !== undefined
        ? { maxRetryAfterMs: options.maxRetryAfterMs }
        : {}),
      ...(options.sourceId ? { sourceId: options.sourceId } : {}),
    });
  } else if (command === 'huggingface') {
    const repository = options.repository ?? positional[0];
    if (!repository) throw new Error('huggingface requires a repository ID');
    const mappings = options.mappingsPath
      ? readMappings(await readJsonFile(options.mappingsPath), options.mappingsPath)
      : undefined;
    proposal = await proposeHuggingFace(approved, {
      repoId: repository,
      ...(options.sourceId ? { sourceId: options.sourceId } : {}),
      ...(mappings ? { mappings } : {}),
      ...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });
  } else {
    throw new Error(`Unknown command: ${command}`);
  }

  if (!proposal) throw new Error(`No proposal was produced for ${command}`);
  if (options.approve) {
    if (proposal.status === 'pending_review') {
      approvedCatalog = await approveImport(approved, proposal);
    } else if (proposal.status === 'unchanged') {
      approvedCatalog = approved;
    }
  }

  printProposal(proposal, options.catalogPath);
  if (options.write && !options.approve) throw new Error('--write requires --approve');
  const shouldWrite = options.write || (options.approve && !options.noWrite);
  if (shouldWrite && !approvedCatalog) {
    if (options.write) throw new Error('No approved catalog is available to write');
  } else if (shouldWrite && approvedCatalog) {
    const validation = validateCatalog(approvedCatalog);
    if (!validation.ok) {
      throw new Error(
        `Refusing to write invalid catalog:\n${validation.issues.map(formatCatalogIssue).join('\n')}`,
      );
    }
    await writeApprovedCatalog(options.catalogPath, validation.data);
    console.error(
      `Wrote approved catalog to ${path.relative(process.cwd(), options.catalogPath)}.`,
    );
  }
  return proposal.status === 'failed' ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
