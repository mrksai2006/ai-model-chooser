import { isDeepStrictEqual } from 'node:util';

import { validateCatalog, type Catalog, type ValidationIssue } from '../../src/domain/catalog.ts';
import { buildCoverageReport } from './coverage.ts';
import { applyIdentityRules, type IdentityMapping } from './identity.ts';
import {
  IMPORT_SECTIONS,
  parseManualInput,
  type ManualInputOptions,
} from './manual-input.ts';
import {
  declaredRecordId,
  isRecord,
  normalizeRecord,
  type NormalizedRecord,
} from './normalize.ts';
import type {
  FieldChange,
  ImportChange,
  ImportConflict,
  ImportExclusion,
  ImportFlag,
  ImportNormalization,
  ImportProposal,
  ImportSection,
} from './proposal.ts';
import { stageProposal } from './review.ts';

export {
  approveImport,
  isProposalStaged,
  rejectImport,
} from './review.ts';

export interface ManualImportOptions extends ManualInputOptions {
  mappings?: readonly IdentityMapping[];
}

function failedFromIssues(
  reason: string,
  issues: ValidationIssue[],
  extra: {
    flags?: ImportFlag[];
    exclusions?: ImportExclusion[];
    normalizations?: ImportNormalization[];
  } = {},
): ImportProposal {
  return {
    status: 'failed',
    changes: [],
    reason,
    issues,
    ...(extra.flags?.length ? { flags: extra.flags } : {}),
    ...(extra.exclusions?.length ? { exclusions: extra.exclusions } : {}),
    ...(extra.normalizations?.length ? { normalizations: extra.normalizations } : {}),
  };
}

function flattenDiff(
  value: unknown,
  prefix: string,
  output: Map<string, unknown>,
): void {
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    if (keys.length === 0 && prefix) {
      output.set(prefix, {});
      return;
    }
    for (const key of keys) {
      flattenDiff(value[key], prefix ? `${prefix}.${key}` : key, output);
    }
    return;
  }
  output.set(prefix, value);
}

function fieldChanges(beforeRecord: unknown, afterRecord: unknown): FieldChange[] {
  const beforeRecordObject = isRecord(beforeRecord) ? beforeRecord : {};
  if (!isRecord(afterRecord)) return [];
  const before = new Map<string, unknown>();
  const after = new Map<string, unknown>();
  flattenDiff(beforeRecordObject, '', before);
  flattenDiff(afterRecord, '', after);

  const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
  const changes: FieldChange[] = [];
  for (const path of paths) {
    if (isDeepStrictEqual(before.get(path), after.get(path))) continue;
    changes.push({
      field: path,
      before: before.get(path),
      after: after.get(path),
    });
  }
  return changes;
}

function listingSourceId(record: unknown): string | undefined {
  if (!isRecord(record) || !isRecord(record.offer)) return undefined;
  return typeof record.offer.sourceId === 'string' ? record.offer.sourceId : undefined;
}

function recordSourceId(section: ImportSection, record: unknown): string | undefined {
  if (!isRecord(record)) return undefined;
  if (section === 'listings') return listingSourceId(record);
  if (typeof record.sourceId === 'string') return record.sourceId;
  return undefined;
}

function recordDate(section: ImportSection, record: unknown): string | undefined {
  if (!isRecord(record)) return undefined;
  if (section === 'listings' && isRecord(record.offer)) {
    const value =
      record.offer.verifiedAt ?? record.offer.priceCheckedAt ?? record.offer.reviewBy;
    return typeof value === 'string' ? value : undefined;
  }
  for (const key of ['evaluatedAt', 'observedAt', 'reviewedAt', 'retiresAt']) {
    const value = record[key];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

function ignoredConflictPath(section: ImportSection, path: string): boolean {
  if (path === 'evidenceIds') return true;
  if (path.endsWith('sourceId')) return true;
  if (section === 'listings') {
    return (
      path === 'offer.verifiedAt' ||
      path === 'offer.reviewBy' ||
      path === 'offer.priceCheckedAt'
    );
  }
  return false;
}

function conflictValues(
  records: readonly Record<string, unknown>[],
  section: ImportSection,
  path: string,
): Array<{ value: unknown; sourceId?: string }> {
  const seen = new Map<string, { value: unknown; sourceId?: string }>();
  for (const record of records) {
    const flat = new Map<string, unknown>();
    flattenDiff(record, '', flat);
    const value = flat.get(path);
    const sourceId = recordSourceId(section, record);
    const key = `${sourceId ?? ''}\u0000${JSON.stringify(value ?? null)}`;
    if (!seen.has(key)) seen.set(key, { value, ...(sourceId ? { sourceId } : {}) });
  }
  return [...seen.values()].sort((left, right) => {
    const leftKey = `${left.sourceId ?? ''}\u0000${JSON.stringify(left.value ?? null)}`;
    const rightKey = `${right.sourceId ?? ''}\u0000${JSON.stringify(right.value ?? null)}`;
    return leftKey.localeCompare(rightKey);
  });
}

function recordFactMap(section: ImportSection, record: Record<string, unknown>): Map<string, unknown> {
  const flat = new Map<string, unknown>();
  flattenDiff(record, '', flat);
  for (const path of [...flat.keys()]) {
    if (ignoredConflictPath(section, path)) flat.delete(path);
  }
  return flat;
}

function selectRepresentative(
  section: ImportSection,
  records: readonly Record<string, unknown>[],
): Record<string, unknown> {
  return [...records].sort((left, right) => {
    const leftDate = recordDate(section, left) ?? '';
    const rightDate = recordDate(section, right) ?? '';
    if (leftDate !== rightDate) return rightDate.localeCompare(leftDate);
    return JSON.stringify(left).localeCompare(JSON.stringify(right));
  })[0]!;
}

function sameFacts(
  section: ImportSection,
  records: readonly Record<string, unknown>[],
): boolean {
  const [first, ...rest] = records;
  if (!first) return true;
  const base = recordFactMap(section, first);
  return rest.every((record) => isDeepStrictEqual(recordFactMap(section, record), base));
}

function decimalNumber(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function updateFlags(
  section: ImportSection,
  id: string,
  beforeRecord: Record<string, unknown>,
  afterRecord: Record<string, unknown>,
  changes: readonly FieldChange[],
): ImportFlag[] {
  const flags: ImportFlag[] = [];
  if (section !== 'listings') return flags;
  const beforeOffer = isRecord(beforeRecord.offer) ? beforeRecord.offer : {};
  const afterOffer = isRecord(afterRecord.offer) ? afterRecord.offer : {};
  const sourceIds = [
    listingSourceId(beforeRecord),
    listingSourceId(afterRecord),
  ].filter((value): value is string => Boolean(value));
  const dates = [
    typeof beforeOffer.verifiedAt === 'string' ? beforeOffer.verifiedAt : undefined,
    typeof beforeOffer.priceCheckedAt === 'string' ? beforeOffer.priceCheckedAt : undefined,
    typeof afterOffer.verifiedAt === 'string' ? afterOffer.verifiedAt : undefined,
    typeof afterOffer.priceCheckedAt === 'string' ? afterOffer.priceCheckedAt : undefined,
  ].filter((value): value is string => Boolean(value));

  for (const field of ['inputPerMillion', 'outputPerMillion'] as const) {
    const beforeValue = beforeOffer[field];
    const afterValue = afterOffer[field];
    if (isDeepStrictEqual(beforeValue, afterValue)) continue;
    const beforeNumber = decimalNumber(beforeValue);
    const afterNumber = decimalNumber(afterValue);
    const jumped =
      beforeNumber !== undefined &&
      afterNumber !== undefined &&
      (afterNumber >= beforeNumber * 2 ||
        (beforeNumber === 0 && afterNumber > 0) ||
        (beforeNumber > 0 && afterNumber === 0));
    if (jumped) {
      flags.push({
        code: 'price_jump',
        section,
        id,
        fields: [`offer.${field}`],
        message: 'price changed materially and requires review',
        sourceIds: [...new Set(sourceIds)],
        dates: [...new Set(dates)],
        details: {
          field: `offer.${field}`,
          before: beforeValue ?? null,
          after: afterValue ?? null,
          sourceIds: [...new Set(sourceIds)],
          dates: [...new Set(dates)],
        },
      });
    } else if (beforeNumber !== afterNumber || beforeValue !== afterValue) {
      flags.push({
        code: 'price_changed',
        section,
        id,
        fields: [`offer.${field}`],
        message: 'price changed and requires review',
        sourceIds: [...new Set(sourceIds)],
        dates: [...new Set(dates)],
        details: {
          field: `offer.${field}`,
          before: beforeValue ?? null,
          after: afterValue ?? null,
          sourceIds: [...new Set(sourceIds)],
          dates: [...new Set(dates)],
        },
      });
    }
  }

  const freeFields: string[] = [];
  for (const field of ['billingType', 'freeSubtype', 'terms', 'mainLimit', 'expiresAt']) {
    const beforeValue =
      field in beforeRecord && field !== 'freeSubtype' && field !== 'terms' && field !== 'expiresAt'
        ? beforeRecord[field]
        : beforeOffer[field];
    const afterValue =
      field in afterRecord && field !== 'freeSubtype' && field !== 'terms' && field !== 'expiresAt'
        ? afterRecord[field]
        : afterOffer[field];
    if (isDeepStrictEqual(beforeValue, afterValue)) continue;
    if (
      field !== 'mainLimit' ||
      beforeRecord.billingType === 'free' ||
      afterRecord.billingType === 'free'
    ) {
      freeFields.push(field === 'billingType' ? 'billingType' : field === 'mainLimit' ? 'mainLimit' : `offer.${field}`);
    }
  }
  if (freeFields.length > 0) {
    flags.push({
      code: 'changed_free_terms',
      section,
      id,
      fields: freeFields,
      message: 'free access or limit terms changed and require review',
      sourceIds: [...new Set(sourceIds)],
      dates: [...new Set(dates)],
      details: {
        fields: freeFields,
        before: {
          billingType: beforeRecord.billingType,
          freeSubtype: beforeOffer.freeSubtype ?? null,
          terms: beforeOffer.terms ?? null,
          mainLimit: beforeRecord.mainLimit ?? null,
          expiresAt: beforeOffer.expiresAt ?? null,
        },
        after: {
          billingType: afterRecord.billingType,
          freeSubtype: afterOffer.freeSubtype ?? null,
          terms: afterOffer.terms ?? null,
          mainLimit: afterRecord.mainLimit ?? null,
          expiresAt: afterOffer.expiresAt ?? null,
        },
        sourceIds: [...new Set(sourceIds)],
        dates: [...new Set(dates)],
      },
    });
  }

  const beforeVariants = Array.isArray(beforeRecord.supportedVariants)
    ? beforeRecord.supportedVariants
    : [];
  const afterVariants = Array.isArray(afterRecord.supportedVariants)
    ? afterRecord.supportedVariants
    : [];
  const removedVariants = beforeVariants.filter(
    (variant) => typeof variant === 'string' && !afterVariants.includes(variant),
  );
  if (removedVariants.length > 0) {
    flags.push({
      code: 'variant_removed',
      section,
      id,
      fields: ['supportedVariants'],
      message: 'a previously supported effort setting is no longer supported',
      sourceIds: [...new Set(sourceIds)],
      dates: [...new Set(dates)],
      details: {
        field: 'supportedVariants',
        before: beforeVariants,
        after: afterVariants,
        removed: removedVariants,
        sourceIds: [...new Set(sourceIds)],
        dates: [...new Set(dates)],
      },
    });
  }

  // Keep field changes annotated with source provenance for reviewer clarity.
  for (const change of changes) {
    if (sourceIds.length > 0) change.sourceId = sourceIds.at(-1);
    if (dates.length > 0) change.verifiedAt = dates.at(-1);
  }
  return flags;
}

function sortFlags(flags: ImportFlag[]): ImportFlag[] {
  return flags.sort((left, right) =>
    `${left.section ?? ''}\u0000${left.id ?? ''}\u0000${left.code}\u0000${(left.fields ?? []).join(',')}`
      .localeCompare(
        `${right.section ?? ''}\u0000${right.id ?? ''}\u0000${right.code}\u0000${(right.fields ?? []).join(',')}`,
      ),
  );
}

function sortExclusions(exclusions: ImportExclusion[]): ImportExclusion[] {
  return exclusions.sort((left, right) =>
    `${left.section ?? ''}\u0000${left.id}\u0000${left.code}\u0000${left.field ?? ''}\u0000${left.reason}`
      .localeCompare(
        `${right.section ?? ''}\u0000${right.id}\u0000${right.code}\u0000${right.field ?? ''}\u0000${right.reason}`,
      ),
  );
}

/**
 * Propose adding or updating records from a validated manual CSV/JSON batch.
 * Missing records are never treated as removals, and the approved catalog is not mutated.
 */
export async function proposeManualImport(
  approved: Catalog,
  input: string,
  options: ManualImportOptions = {},
): Promise<ImportProposal> {
  const parsed = parseManualInput(input, options);
  if ('ok' in parsed && parsed.ok === false) {
    return failedFromIssues(parsed.reason, parsed.issues);
  }
  if ('ok' in parsed) return failedFromIssues('manual input could not be parsed', []);

  const normalizedBySection: Partial<Record<ImportSection, Record<string, unknown>[]>> = {};
  const normalizationLog: ImportNormalization[] = [];
  const flags: ImportFlag[] = [];
  const issues: ValidationIssue[] = [];

  for (const section of IMPORT_SECTIONS) {
    const rawRecords = parsed.sections[section];
    if (!rawRecords) continue;
    const normalizedRecords: Record<string, unknown>[] = [];
    for (const [index, raw] of rawRecords.entries()) {
      const recordId = declaredRecordId(raw) ?? `#${index}`;
      const normalized: NormalizedRecord = normalizeRecord(section, raw, recordId);
      normalizedRecords.push(normalized.record);
      normalizationLog.push(...normalized.normalizations);
      flags.push(...normalized.flags);
      issues.push(...normalized.issues);
    }
    normalizedBySection[section] = normalizedRecords;
  }

  if (issues.length > 0) {
    normalizationLog.sort((left, right) =>
      `${left.section ?? ''}\u0000${left.id ?? ''}\u0000${left.field}`
        .localeCompare(`${right.section ?? ''}\u0000${right.id ?? ''}\u0000${right.field}`),
    );
    sortFlags(flags);
    const reason = `normalization requires review: ${issues
      .map((entry) => `[${entry.recordId}] ${entry.path}: ${entry.message}`)
      .join('; ')}`;
    return failedFromIssues(reason, issues, {
      flags,
      normalizations: normalizationLog,
    });
  }

  const identity = applyIdentityRules({
    sections: normalizedBySection,
    approved,
    mappings: parsed.mappings,
  });
  const conflicts: ImportConflict[] = [...identity.conflicts];
  const exclusions: ImportExclusion[] = [...identity.exclusions];
  flags.push(...identity.flags);

  const candidate: Record<string, unknown> = { ...approved };
  const changes: ImportChange[] = [];

  for (const section of IMPORT_SECTIONS) {
    const incoming = identity.sections[section];
    if (!incoming) continue;

    const existing = approved[section] as readonly unknown[];
    const next = [...existing];
    const existingIndex = new Map<string, number>();
    for (const [index, record] of existing.entries()) {
      if (isRecord(record) && typeof record.id === 'string') existingIndex.set(record.id, index);
    }

    const groups = new Map<string, Record<string, unknown>[]>();
    const invalidRecords: Record<string, unknown>[] = [];
    for (const record of incoming) {
      if (typeof record.id === 'string' && record.id.length > 0) {
        const key = record.id;
        const group = groups.get(key) ?? [];
        group.push(record);
        groups.set(key, group);
      } else {
        invalidRecords.push(record);
      }
    }

    const selectedRecords: Record<string, unknown>[] = [];
    for (const id of [...groups.keys()].sort()) {
      const group = groups.get(id)!;
      if (!sameFacts(section, group)) {
        const factMaps = group.map((record) => recordFactMap(section, record));
        const paths = new Set<string>();
        for (const map of factMaps) {
          for (const path of map.keys()) paths.add(path);
        }
        for (const path of [...paths].sort()) {
          const values = factMaps.map((map) => map.get(path));
          const unique = new Set(values.map((value) => JSON.stringify(value ?? null)));
          if (unique.size <= 1) continue;
          conflicts.push({
            section,
            id,
            field: path,
            values: conflictValues(group, section, path),
          });
        }
        flags.push({
          code: 'import_conflict',
          section,
          id,
          message: 'sources disagree on reviewed values; no change proposed',
          sourceIds: [
            ...new Set(
              group
                .map((record) => recordSourceId(section, record))
                .filter((value): value is string => Boolean(value)),
            ),
          ].sort(),
        });
        continue;
      }
      selectedRecords.push(selectRepresentative(section, group));
    }
    selectedRecords.push(...invalidRecords);

    // Add new records in stable ID order while keeping existing catalog order intact.
    const additions: Record<string, unknown>[] = [];
    for (const record of selectedRecords) {
      if (typeof record.id !== 'string' || record.id.length === 0) {
        next.push(record);
        continue;
      }
      const id = record.id;
      const index = existingIndex.get(id);
      if (index === undefined) {
        additions.push(record);
        continue;
      }
      const previous = existing[index];
      if (isDeepStrictEqual(previous, record)) continue;

      const fields = fieldChanges(previous, record);
      const recordFlags = updateFlags(
        section,
        id,
        previous as Record<string, unknown>,
        record,
        fields,
      );
      flags.push(...recordFlags);
      const sourceIds = [
        recordSourceId(section, previous),
        recordSourceId(section, record),
      ].filter((value): value is string => Boolean(value));
      const verifiedAt = recordDate(section, record);
      changes.push({
        action: 'update',
        section,
        id,
        fields,
        ...(recordFlags.length ? { flags: recordFlags.map((flag) => flag.code) } : {}),
        ...(sourceIds.length ? { sourceIds: [...new Set(sourceIds)] } : {}),
        ...(verifiedAt ? { verifiedAt } : {}),
      });
      next[index] = record;
    }

    additions.sort((left, right) => String(left.id).localeCompare(String(right.id)));
    for (const record of additions) {
      next.push(record);
      const id = String(record.id);
      const fields = fieldChanges(undefined, record);
      const recordSource = recordSourceId(section, record);
      const verifiedAt = recordDate(section, record);
      changes.push({
        action: 'add',
        section,
        id,
        ...(fields.length ? { fields } : {}),
        ...(recordSource ? { sourceIds: [recordSource] } : {}),
        ...(verifiedAt ? { verifiedAt } : {}),
      });
    }

    candidate[section] = next;
  }

  const validation = validateCatalog(candidate, { filterPublicationRights: true });
  if (!validation.ok) {
    const reason = `validation failed: ${validation.issues
      .map((entry) => `[${entry.recordId}] ${entry.path}: ${entry.message}`)
      .join('; ')}`;
    return failedFromIssues(reason, validation.issues);
  }

  const sectionOrder = new Map(IMPORT_SECTIONS.map((section, index) => [section, index]));
  const orderedChanges = changes.sort((left, right) => {
    const sectionDiff =
      (sectionOrder.get(left.section) ?? 0) - (sectionOrder.get(right.section) ?? 0);
    if (sectionDiff !== 0) return sectionDiff;
    const idDiff = left.id.localeCompare(right.id);
    if (idDiff !== 0) return idDiff;
    return left.action.localeCompare(right.action);
  });

  sortFlags(flags);
  sortExclusions(exclusions);
  const orderedConflicts = conflicts.sort((left, right) =>
    `${left.section}\u0000${left.id}\u0000${left.field}`.localeCompare(
      `${right.section}\u0000${right.id}\u0000${right.field}`,
    ),
  );
  normalizationLog.sort((left, right) =>
    `${left.section ?? ''}\u0000${left.id ?? ''}\u0000${left.field}`
      .localeCompare(`${right.section ?? ''}\u0000${right.id ?? ''}\u0000${right.field}`),
  );

  let coverage: unknown;
  try {
    coverage = buildCoverageReport(validation.data, { asOf: validation.data.release.asOf });
  } catch {
    coverage = undefined;
  }
  const proposal: ImportProposal = {
    status: orderedChanges.length > 0 ? 'pending_review' : 'unchanged',
    changes: orderedChanges,
    ...(coverage ? { coverage } : {}),
    ...(flags.length > 0 ? { flags } : {}),
    ...(exclusions.length > 0 ? { exclusions } : {}),
    ...(orderedConflicts.length > 0 ? { conflicts: orderedConflicts } : {}),
    ...(normalizationLog.length > 0 ? { normalizations: normalizationLog } : {}),
  };
  stageProposal(proposal, approved, validation.data);
  return proposal;
}
