import type { ValidationIssue } from '../../src/domain/catalog.ts';
import { parseCsv } from './csv.ts';
import { fieldLabel } from './diagnostics.ts';
import { isRecord } from './normalize.ts';
import type { IdentityMapping } from './identity.ts';
import type { ImportSection } from './proposal.ts';

export const IMPORT_SECTIONS = [
  'models',
  'providers',
  'listings',
  'benchmarks',
  'scores',
  'sources',
  'evidence',
  'recipes',
] as const satisfies readonly ImportSection[];

export interface ManualInputOptions {
  fileName?: string;
  filename?: string;
  format?: 'json' | 'csv';
  section?: ImportSection;
  mappings?: readonly IdentityMapping[];
}

export interface ParsedManualInput {
  sections: Partial<Record<ImportSection, Record<string, unknown>[]>>;
  mappings: IdentityMapping[];
}

export interface ManualInputError {
  ok: false;
  reason: string;
  issues: ValidationIssue[];
}

function isSection(value: string): value is ImportSection {
  return (IMPORT_SECTIONS as readonly string[]).includes(value);
}

function inputError(fileName: string, path: string, message: string): ManualInputError {
  return {
    ok: false,
    reason: `${fileName}: ${message}`,
    issues: [{ recordId: 'file', path: `${fileName}:${path}`, message }],
  };
}

function coerceCell(header: string, value: string): unknown {
  const trimmed = value.trim();
  const leaf = header.split('.').at(-1) ?? header;

  if (trimmed.length === 0) return undefined;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return value;
    }
  }

  const booleanFields = new Set([
    'freeProvider',
    'signupRequired',
    'publicStorage',
    'display',
    'ranking',
    'history',
    'export',
    'confirmed',
  ]);
  if (booleanFields.has(leaf) && (trimmed === 'true' || trimmed === 'false')) {
    return trimmed === 'true';
  }

  const numberFields = new Set([
    'contextTokens',
    'version',
    'value',
    'parameters',
    'milliseconds',
  ]);
  if (numberFields.has(leaf) && /^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }

  if (leaf === 'null' || trimmed.toLowerCase() === 'null') return null;
  return value;
}

function assignPath(target: Record<string, unknown>, path: string, value: unknown): void {
  if (value === undefined) return;
  const parts = path.split('.').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return;
  let current = target;
  for (const part of parts.slice(0, -1)) {
    const existing = current[part];
    if (!isRecord(existing)) current[part] = {};
    current = current[part] as Record<string, unknown>;
  }
  current[parts.at(-1)!] = value;
}

function sectionFromRow(row: Record<string, unknown>): ImportSection | undefined {
  for (const key of ['section', 'recordType', '_section', 'kind', 'type']) {
    const value = row[key];
    if (typeof value === 'string' && isSection(value)) return value;
  }
  return undefined;
}

function rowToRecord(row: Record<string, unknown>, _section: ImportSection): Record<string, unknown> {
  const sectionKeys = new Set(['section', 'recordType', '_section', 'kind', 'type', '_row']);
  if (isRecord(row.record)) return structuredClone(row.record);
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (sectionKeys.has(key)) continue;
    if (typeof value === 'string') {
      const coerced = coerceCell(key, value);
      if (coerced !== undefined) assignPath(record, key, coerced);
    } else if (value !== undefined) {
      assignPath(record, key, structuredClone(value));
    }
  }
  return record;
}

function inferSection(record: Record<string, unknown>): ImportSection | undefined {
  if ('taskId' in record && 'weights' in record) return 'recipes';
  if ('fields' in record && 'sourceId' in record && 'observedAt' in record) return 'evidence';
  if ('benchmarkId' in record && 'variant' in record) return 'scores';
  if ('evaluationIds' in record && 'unit' in record) return 'benchmarks';
  if ('publisher' in record && 'permissions' in record) return 'sources';
  if ('offer' in record || 'providerId' in record || 'externalProductId' in record) return 'listings';
  if ('freeProvider' in record && 'url' in record) return 'providers';
  if ('slug' in record && 'developer' in record) return 'models';
  return undefined;
}

export function parseIdentityMappings(
  raw: unknown,
  fileName = 'mappings',
): IdentityMapping[] | ManualInputError {
  return parseMappings(raw, fileName);
}

function parseMappings(raw: unknown, fileName: string): IdentityMapping[] | ManualInputError {
  if (raw === undefined) return [];
  if (isRecord(raw)) {
    const mappings: IdentityMapping[] = [];
    for (const [externalId, value] of Object.entries(raw)) {
      if (typeof value === 'string') {
        mappings.push({ externalId, modelId: value });
      } else if (isRecord(value)) {
        const modelId =
          value.modelId ?? value.model_id ?? value.releaseId ?? value.canonicalModelId ?? value.targetModelId;
        if (typeof modelId !== 'string') {
          return inputError(
            fileName,
            `mappings.${externalId}`,
            'identity mapping requires a modelId string',
          );
        }
        const verifiedAt =
          value.verifiedAt ?? value.verified_at ?? value.checkDate ?? value.checkedAt ?? value.confirmedAt;
        mappings.push({
          externalId: typeof value.externalId === 'string' ? value.externalId : externalId,
          modelId,
          ...(typeof verifiedAt === 'string' ? { verifiedAt } : {}),
          ...(typeof value.confirmed === 'boolean' ? { confirmed: value.confirmed } : {}),
          ...(typeof value.sourceId === 'string' ? { sourceId: value.sourceId } : {}),
        });
      } else {
        return inputError(fileName, `mappings.${externalId}`, 'identity mapping must be a string or object');
      }
    }
    return mappings;
  }
  if (!Array.isArray(raw)) return inputError(fileName, 'mappings', 'identity mappings must be an array');
  const mappings: IdentityMapping[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!isRecord(entry)) {
      return inputError(fileName, `mappings[${index}]`, 'identity mapping must be an object');
    }
    const externalId =
      entry.externalId ??
      entry.external_id ??
      entry.external ??
      entry.alias ??
      entry.externalModelId;
    const modelId =
      entry.modelId ??
      entry.model_id ??
      entry.releaseId ??
      entry.canonicalModelId ??
      entry.targetModelId ??
      entry.pinnedModelId;
    if (typeof externalId !== 'string' || typeof modelId !== 'string') {
      return inputError(
        fileName,
        `mappings[${index}]`,
        'identity mapping requires externalId and modelId strings',
      );
    }
    const verifiedAt =
      entry.verifiedAt ?? entry.verified_at ?? entry.checkDate ?? entry.checkedAt ?? entry.confirmedAt;
    mappings.push({
      externalId,
      modelId,
      ...(typeof verifiedAt === 'string' ? { verifiedAt } : {}),
      ...(typeof entry.confirmed === 'boolean' ? { confirmed: entry.confirmed } : {}),
      ...(typeof entry.sourceId === 'string' ? { sourceId: entry.sourceId } : {}),
    });
  }
  return mappings;
}

function parseJsonSections(
  parsed: unknown,
  fileName: string,
): ParsedManualInput | ManualInputError {
  if (Array.isArray(parsed)) {
    return parseRows(parsed, fileName, undefined);
  }
  if (!isRecord(parsed)) return inputError(fileName, 'root', 'manual input must be an object or array');

  if (Array.isArray(parsed.records) || Array.isArray(parsed.rows)) {
    const mappings = parseMappings(
      parsed.mappings ?? parsed.identities ?? parsed.aliases ?? parsed.identityMappings,
      fileName,
    );
    if (!Array.isArray(mappings)) return mappings;
    const rows = (parsed.records ?? parsed.rows) as unknown[];
    const result = parseRows(rows, fileName, undefined);
    if ('ok' in result) return result;
    result.mappings = mappings;
    return result;
  }

  if ('section' in parsed && ('record' in parsed || !IMPORT_SECTIONS.some((section) => section in parsed))) {
    const sectionValue = parsed.section;
    if (typeof sectionValue !== 'string' || !isSection(sectionValue)) {
      return inputError(fileName, 'section', 'unknown catalog section');
    }
    if (isRecord(parsed.record)) {
      return { sections: { [sectionValue]: [structuredClone(parsed.record)] }, mappings: [] };
    }
  }

  const sections: Partial<Record<ImportSection, Record<string, unknown>[]>> = {};
  const mappingsRaw =
    parsed.mappings ?? parsed.identities ?? parsed.aliases ?? parsed.identityMappings;
  const metadataKeys = new Set([
    'mappings',
    'identities',
    'aliases',
    'identityMappings',
    'release',
  ]);
  for (const key of Object.keys(parsed)) {
    if (metadataKeys.has(key)) continue;
    if (!isSection(key)) {
      return inputError(fileName, key, 'unsupported manual import section');
    }
    const records = parsed[key];
    if (!Array.isArray(records)) {
      return inputError(fileName, key, `section ${key} must be an array`);
    }
    const clonedRecords: Record<string, unknown>[] = [];
    for (const [index, record] of records.entries()) {
      if (!isRecord(record)) {
        return inputError(fileName, `${key}[${index}]`, 'section records must be JSON objects');
      }
      clonedRecords.push(structuredClone(record));
    }
    sections[key] = clonedRecords;
  }

  const mappings = parseMappings(mappingsRaw, fileName);
  if (!Array.isArray(mappings)) return mappings;
  return { sections, mappings };
}

function parseRows(
  rows: unknown[],
  fileName: string,
  sectionOverride: ImportSection | undefined,
): ParsedManualInput | ManualInputError {
  const sections: Partial<Record<ImportSection, Record<string, unknown>[]>> = {};
  for (const [index, raw] of rows.entries()) {
    if (!isRecord(raw)) {
      return inputError(fileName, `rows[${index}]`, 'row must be an object');
    }
    const row = structuredClone(raw);
    const section = sectionOverride ?? sectionFromRow(row) ?? inferSection(row);
    if (!section) {
      return inputError(fileName, `rows[${index}]`, 'row does not identify a catalog section');
    }
    const record = rowToRecord(row, section);
    const list = sections[section] ?? [];
    list.push(record);
    sections[section] = list;
  }
  if (rows.length === 0) return inputError(fileName, 'rows', 'manual input has no records');
  return { sections, mappings: [] };
}

function parseCsvInput(
  text: string,
  fileName: string,
  sectionOverride: ImportSection | undefined,
): ParsedManualInput | ManualInputError {
  const table = parseCsv(text, fileName);
  if (!('headers' in table)) return table;

  const sections: Partial<Record<ImportSection, Record<string, unknown>[]>> = {};
  for (const row of table.rows) {
    const selected = sectionOverride ?? sectionFromRow(row.values);
    // Header values are strings; infer the section from the populated record when needed.
    let rowRecord: Record<string, unknown> = {};
    for (const [header, value] of Object.entries(row.values)) {
      if (['section', 'recordType', '_section', 'kind', 'type', '_row'].includes(header)) continue;
      const coerced = coerceCell(header, value);
      if (coerced !== undefined) assignPath(rowRecord, header, coerced);
    }
    const section = selected ?? inferSection(rowRecord);
    if (!section) {
      return inputError(fileName, `row ${row.row}`, 'row does not identify a catalog section');
    }
    if (selected && selected !== sectionFromRow(row.values) && sectionFromRow(row.values)) {
      return inputError(fileName, `row ${row.row}`, 'row section does not match the requested section');
    }
    const list = sections[section] ?? [];
    list.push(rowRecord);
    sections[section] = list;
    rowRecord = {};
  }
  return { sections, mappings: [] };
}

export function parseManualInput(
  input: string,
  options: ManualInputOptions = {},
): ParsedManualInput | ManualInputError {
  const fileName = options.fileName ?? options.filename ?? 'manual-input';
  if (options.section !== undefined) {
    const section: unknown = options.section;
    if (typeof section !== 'string' || !isSection(section)) {
      return inputError(fileName, 'section', 'unknown catalog section');
    }
  }
  let suppliedMappings: IdentityMapping[] = [];
  if (options.mappings !== undefined) {
    const mappings = parseMappings(options.mappings, fileName);
    if (!Array.isArray(mappings)) return mappings;
    suppliedMappings = mappings;
  }
  const format =
    options.format ??
    (/^\s*[{[]/.test(input) ? 'json' : 'csv');

  if (format === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch {
      return inputError(fileName, 'json', 'manual input is not valid JSON');
    }
    const result = parseJsonSections(parsed, fileName);
    if (!('sections' in result)) return result;
    return { ...result, mappings: [...suppliedMappings, ...result.mappings] };
  }

  if (format === 'csv') {
    const result = parseCsvInput(input, fileName, options.section);
    if (!('sections' in result)) return result;
    return { ...result, mappings: [...suppliedMappings, ...result.mappings] };
  }

  return inputError(fileName, 'format', `unsupported manual input format ${format}`);
}

export function formatImportIssue(issueValue: ValidationIssue): string {
  const prefix = issueValue.recordId === 'file' || issueValue.recordId === 'catalog'
    ? issueValue.path
    : `${fieldLabel(issueValue.recordId, issueValue.path)}`;
  return `${prefix}: ${issueValue.message}`;
}
