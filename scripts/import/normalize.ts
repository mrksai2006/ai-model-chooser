import type { ValidationIssue } from '../../src/domain/catalog.ts';
import { utcMillis } from '../../src/domain/catalog-schema.ts';
import { perTokenToPerMillion } from '../../src/domain/price.ts';
import type {
  ImportFlag,
  ImportNormalization,
  ImportSection,
} from './proposal.ts';
import { issue } from './diagnostics.ts';

export interface NormalizedRecord {
  record: Record<string, unknown>;
  issues: ValidationIssue[];
  flags: ImportFlag[];
  normalizations: ImportNormalization[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function declaredRecordId(raw: unknown): string | undefined {
  if (isRecord(raw) && typeof raw.id === 'string' && raw.id.trim().length > 0) {
    return raw.id;
  }
  return undefined;
}

export function normalizeDecimalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return undefined;
  const [wholePart, fractionPart] = trimmed.split('.');
  const whole = wholePart!.replace(/^0+(?=\d)/, '') || '0';
  const fraction = (fractionPart ?? '').replace(/0+$/, '');
  return fraction.length > 0 ? `${whole}.${fraction}` : whole;
}

type PriceUnit = 'per-token' | 'per-million';

function parsePriceUnit(unit: unknown): PriceUnit | undefined {
  if (typeof unit !== 'string') return undefined;
  const value = unit.trim().toLowerCase();
  if (value.length === 0) return undefined;

  const million =
    value.includes('million') ||
    value.includes('1m') ||
    value.includes('1,000,000') ||
    value.includes('1000000');
  if (million) return 'per-million';
  if (value.includes('token')) return 'per-token';
  return undefined;
}

function normalizePrice(
  value: unknown,
  unit: unknown,
  section: ImportSection,
  recordId: string,
  field: string,
  sourceId: string | undefined,
  result: NormalizedRecord,
): string | null | undefined {
  if (value === null) return null;

  const decimal = normalizeDecimalString(value);
  if (decimal === undefined) {
    result.issues.push(
      issue(recordId, `${section}[${recordId}].${field}`, 'must be a non-negative decimal string'),
    );
    return undefined;
  }

  const parsedUnit = parsePriceUnit(unit);
  if (parsedUnit === undefined) {
    const message = unit === undefined || unit === null || String(unit).trim() === ''
      ? 'missing declared price unit; flag for review'
      : 'unsupported declared price unit; flag for review';
    result.issues.push(issue(recordId, `${section}[${recordId}].${field}`, message));
    result.flags.push({
      code: 'ambiguous_price_unit',
      section,
      id: recordId,
      field,
      fields: [field],
      message,
      sourceIds: sourceId ? [sourceId] : undefined,
    });
    return undefined;
  }

  const normalized = parsedUnit === 'per-token' ? perTokenToPerMillion(decimal) : decimal;
  if (normalized !== value) {
    result.normalizations.push({
      section,
      id: recordId,
      field,
      raw: String(value),
      normalized,
      sourceId,
    });
  }
  return normalized;
}

const TIMESTAMP_FIELDS = new Set([
  'asOf',
  'verifiedAt',
  'reviewBy',
  'expiresAt',
  'priceCheckedAt',
  'evaluatedAt',
  'observedAt',
  'reviewedAt',
  'retiresAt',
]);

const ISO_WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:?\d{2})?$/;

type TimestampResult =
  | { ok: true; value: string; missingTimezone: false }
  | { ok: true; value: string; missingTimezone: true }
  | { ok: false; message: string; missingTimezone?: boolean };

export function normalizeTimestamp(value: string): TimestampResult {
  const match = ISO_WITH_OFFSET.exec(value.trim());
  if (!match) return { ok: false, message: 'must be a valid ISO 8601 timestamp' };

  const [, , , , , , , fraction = '', zone] = match;
  if (!zone) {
    return { ok: true, value, missingTimezone: true };
  }

  const base = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}${
    fraction ? `.${fraction}` : ''
  }Z`;
  const baseMillis = utcMillis(base);
  if (!Number.isFinite(baseMillis)) {
    return { ok: false, message: 'must be a valid UTC timestamp' };
  }

  if (zone.toUpperCase() === 'Z') {
    return { ok: true, value: new Date(baseMillis).toISOString(), missingTimezone: false };
  }

  const sign = zone.startsWith('-') ? -1 : 1;
  const digits = zone.slice(1).replace(':', '');
  const hours = Number(digits.slice(0, 2));
  const minutes = Number(digits.slice(2, 4));
  if (hours > 14 || minutes > 59 || (hours === 14 && minutes > 0)) {
    return { ok: false, message: 'must have a valid UTC offset' };
  }

  const offsetMs = sign * (hours * 60 + minutes) * 60_000;
  const normalized = new Date(baseMillis - offsetMs).toISOString();
  return { ok: true, value: normalized, missingTimezone: false };
}

function normalizeTimestamps(
  value: unknown,
  section: ImportSection,
  recordId: string,
  sourceId: string | undefined,
  path: string[],
  result: NormalizedRecord,
): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      normalizeTimestamps(item, section, recordId, sourceId, path, result);
    }
    return;
  }
  if (!isRecord(value)) return;

  for (const key of Object.keys(value)) {
    const fieldPath = [...path, key];
    const current = value[key];
    if (TIMESTAMP_FIELDS.has(key) && typeof current === 'string') {
      const normalized = normalizeTimestamp(current);
      const dotted = fieldPath.join('.');
      if (!normalized.ok) {
        result.issues.push(
          issue(recordId, `${section}[${recordId}].${dotted}`, normalized.message),
        );
        continue;
      }
      if (normalized.missingTimezone) {
        const message = 'timestamp must declare UTC or an explicit offset; flag for review';
        result.issues.push(issue(recordId, `${section}[${recordId}].${dotted}`, message));
        result.flags.push({
          code: 'ambiguous_timezone',
          section,
          id: recordId,
          field: dotted,
          fields: [dotted],
          message,
          sourceIds: sourceId ? [sourceId] : undefined,
        });
        continue;
      }
      if (normalized.value !== current) {
        result.normalizations.push({
          section,
          id: recordId,
          field: dotted,
          raw: current,
          normalized: normalized.value,
          sourceId,
        });
      }
      value[key] = normalized.value;
      continue;
    }
    normalizeTimestamps(current, section, recordId, sourceId, fieldPath, result);
  }
}

function normalizeListing(
  raw: Record<string, unknown>,
  recordId: string,
  result: NormalizedRecord,
): Record<string, unknown> {
  const record = raw;
  const offer = isRecord(record.offer) ? record.offer : undefined;
  if (!offer) return record;

  const sourceId =
    typeof offer.sourceId === 'string'
      ? offer.sourceId
      : typeof record.sourceId === 'string'
        ? record.sourceId
        : undefined;

  if (typeof record.sourceId === 'string') {
    if (offer.sourceId === undefined) offer.sourceId = record.sourceId;
    else if (offer.sourceId !== record.sourceId) {
      result.issues.push(
        issue(
          recordId,
          `listings[${recordId}].offer.sourceId`,
          'sourceId conflicts with the listing sourceId',
        ),
      );
    }
    delete record.sourceId;
  }

  const commonUnit = offer.priceUnit ?? offer.unit;
  const inputUnit =
    offer.inputPriceUnit ?? offer.inputUnit ?? offer.input_price_unit ?? commonUnit;
  const outputUnit =
    offer.outputPriceUnit ?? offer.outputUnit ?? offer.output_price_unit ?? commonUnit;

  const inputDeclared =
    offer.inputPerToken !== undefined
      ? { value: offer.inputPerToken, unit: 'per-token', field: 'offer.inputPerToken' }
      : offer.inputTokenPrice !== undefined
        ? { value: offer.inputTokenPrice, unit: 'per-token', field: 'offer.inputTokenPrice' }
        : offer.inputPricePerToken !== undefined
          ? {
              value: offer.inputPricePerToken,
              unit: 'per-token',
              field: 'offer.inputPricePerToken',
            }
          : offer.inputPrice !== undefined
            ? { value: offer.inputPrice, unit: inputUnit, field: 'offer.inputPrice' }
            : offer.input_price !== undefined
              ? { value: offer.input_price, unit: inputUnit, field: 'offer.inputPrice' }
              : undefined;
  const outputDeclared =
    offer.outputPerToken !== undefined
      ? { value: offer.outputPerToken, unit: 'per-token', field: 'offer.outputPerToken' }
      : offer.outputTokenPrice !== undefined
        ? { value: offer.outputTokenPrice, unit: 'per-token', field: 'offer.outputTokenPrice' }
        : offer.outputPricePerToken !== undefined
          ? {
              value: offer.outputPricePerToken,
              unit: 'per-token',
              field: 'offer.outputPricePerToken',
            }
          : offer.outputPrice !== undefined
            ? { value: offer.outputPrice, unit: outputUnit, field: 'offer.outputPrice' }
            : offer.output_price !== undefined
              ? { value: offer.output_price, unit: outputUnit, field: 'offer.outputPrice' }
              : undefined;

  const normalizeInput = (
    declared:
      | { value: unknown; unit: unknown; field: string }
      | undefined,
    canonicalField: 'inputPerMillion' | 'outputPerMillion',
    canonicalUnit: unknown,
  ): void => {
    if (declared) {
      const normalized = normalizePrice(
        declared.value,
        declared.unit,
        'listings',
        recordId,
        declared.field,
        sourceId,
        result,
      );
      const existing = offer[canonicalField];
      if (existing !== undefined && normalized !== undefined) {
        const existingNormalized = normalizeDecimalString(existing);
        if (existingNormalized !== normalized) {
          result.issues.push(
            issue(
              recordId,
              `listings[${recordId}].offer.${canonicalField}`,
              'declared prices disagree after normalization',
            ),
          );
        }
      }
      if (normalized !== undefined) offer[canonicalField] = normalized;
      return;
    }

    const canonicalValue = offer[canonicalField];
    if (typeof canonicalValue === 'string' && canonicalUnit !== undefined) {
      const normalized = normalizePrice(
        canonicalValue,
        canonicalUnit,
        'listings',
        recordId,
        `offer.${canonicalField}`,
        sourceId,
        result,
      );
      if (normalized !== undefined && normalized !== null) offer[canonicalField] = normalized;
      return;
    }
    if (typeof canonicalValue === 'string') {
      const normalized = normalizeDecimalString(canonicalValue);
      if (normalized === undefined) {
        result.issues.push(
          issue(
            recordId,
            `listings[${recordId}].offer.${canonicalField}`,
            'must be a non-negative decimal string',
          ),
        );
      } else if (normalized !== canonicalValue) {
        result.normalizations.push({
          section: 'listings',
          id: recordId,
          field: `offer.${canonicalField}`,
          raw: canonicalValue,
          normalized,
          sourceId,
        });
        offer[canonicalField] = normalized;
      }
    }
  };

  normalizeInput(inputDeclared, 'inputPerMillion', inputUnit);
  normalizeInput(outputDeclared, 'outputPerMillion', outputUnit);

  for (const key of [
    'inputPerToken',
    'outputPerToken',
    'inputTokenPrice',
    'outputTokenPrice',
    'inputPricePerToken',
    'outputPricePerToken',
    'inputPrice',
    'outputPrice',
    'input_price',
    'output_price',
    'inputPriceUnit',
    'outputPriceUnit',
    'inputUnit',
    'outputUnit',
    'input_price_unit',
    'output_price_unit',
    'unit',
    'priceUnit',
  ]) {
    delete offer[key];
  }

  return record;
}

export function normalizeRecord(
  section: ImportSection,
  raw: Record<string, unknown>,
  recordId: string,
): NormalizedRecord {
  const result: NormalizedRecord = {
    record: structuredClone(raw),
    issues: [],
    flags: [],
    normalizations: [],
  };

  const record = result.record;
  if (section === 'listings') {
    normalizeListing(record, recordId, result);
  }

  const offerSourceId =
    section === 'listings' && isRecord(record.offer) && typeof record.offer.sourceId === 'string'
      ? record.offer.sourceId
      : undefined;
  const sourceId =
    offerSourceId ??
    (typeof record.sourceId === 'string' ? record.sourceId : undefined);
  normalizeTimestamps(record, section, recordId, sourceId, [], result);
  return result;
}

export function normalizeObservationTimestamp(value: string): string | undefined {
  const result = normalizeTimestamp(value);
  return result.ok && !result.missingTimezone ? result.value : undefined;
}
