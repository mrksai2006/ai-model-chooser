import type { Catalog } from '../../src/domain/catalog.ts';
import type {
  ImportConflict,
  ImportExclusion,
  ImportFlag,
  ImportSection,
} from './proposal.ts';
import { isRecord } from './normalize.ts';
import { normalizeObservationTimestamp } from './normalize.ts';

export interface IdentityMapping {
  externalId: string;
  modelId: string;
  verifiedAt?: string;
  confirmed?: boolean;
  sourceId?: string;
}

export interface IdentityResolutionInput {
  sections: Partial<Record<ImportSection, Record<string, unknown>[]>>;
  approved: Catalog;
  mappings?: readonly IdentityMapping[];
}

export interface IdentityResolutionOutput {
  sections: Partial<Record<ImportSection, Record<string, unknown>[]>>;
  conflicts: ImportConflict[];
  exclusions: ImportExclusion[];
  flags: ImportFlag[];
}

const ROUTER_IDS = /^openrouter\/(?:auto|free|fusion)(?:$|[-:_/])/i;

export function isRouterModelId(value: string): boolean {
  return ROUTER_IDS.test(value.trim());
}

export function isUnresolvedAlias(value: string): boolean {
  return /~latest(?:$|[-:_/])/i.test(value.trim());
}

function alreadyExcluded(value: string): boolean {
  return isRouterModelId(value) || isUnresolvedAlias(value);
}

function stringValue(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

interface ResolvedMapping {
  externalId: string;
  modelId: string;
  verifiedAt?: string;
  confirmed: boolean;
  sourceId?: string;
}

function normalizeMappings(
  rawMappings: readonly IdentityMapping[],
  conflicts: ImportConflict[],
  exclusions: ImportExclusion[],
): Map<string, ResolvedMapping> {
  const grouped = new Map<string, IdentityMapping[]>();
  for (const mapping of rawMappings) {
    if (!isRecord(mapping)) continue;
    const externalId = typeof mapping.externalId === 'string' ? mapping.externalId.trim() : '';
    const modelId = typeof mapping.modelId === 'string' ? mapping.modelId.trim() : '';
    if (!externalId || !modelId) continue;
    const list = grouped.get(externalId) ?? [];
    list.push(mapping);
    grouped.set(externalId, list);
  }

  const resolved = new Map<string, ResolvedMapping>();
  for (const [externalId, entries] of grouped) {
    if (alreadyExcluded(externalId)) {
      exclusions.push({
        id: externalId,
        code: isRouterModelId(externalId) ? 'excluded_router' : 'unresolved_alias',
        reason: 'provider routing and unresolved aliases are excluded',
        field: 'externalId',
      });
      continue;
    }

    const targets = new Set(entries.map((entry) => entry.modelId.trim()));
    if (targets.size > 1) {
      conflicts.push({
        section: 'models',
        id: externalId,
        field: 'modelId',
        values: entries
          .map((entry) => ({
            value: entry.modelId,
            sourceId: entry.sourceId,
          }))
          .sort((left, right) =>
            `${String(left.sourceId ?? '')}\u0000${String(left.value)}`.localeCompare(
              `${String(right.sourceId ?? '')}\u0000${String(right.value)}`,
            ),
          ),
      });
      exclusions.push({
        id: externalId,
        code: 'identity_conflict',
        reason: 'external identity maps to more than one canonical release',
        field: 'modelId',
      });
      continue;
    }

    const target = [...targets][0]!;
    const confirmedEntry = entries.find(
      (entry) =>
        entry.confirmed !== false &&
        (entry.confirmed === true ||
          (entry.verifiedAt !== undefined &&
            normalizeObservationTimestamp(entry.verifiedAt) !== undefined)),
    );
    const verifiedAt = confirmedEntry?.verifiedAt
      ? normalizeObservationTimestamp(confirmedEntry.verifiedAt)
      : undefined;
    resolved.set(externalId, {
      externalId,
      modelId: target,
      verifiedAt,
      confirmed: verifiedAt !== undefined,
      sourceId: confirmedEntry?.sourceId ?? entries[0]?.sourceId,
    });
  }
  return resolved;
}

export function applyIdentityRules(input: IdentityResolutionInput): IdentityResolutionOutput {
  const { sections, approved } = input;
  const conflicts: ImportConflict[] = [];
  const exclusions: ImportExclusion[] = [];
  const flags: ImportFlag[] = [];

  const mappings = normalizeMappings(input.mappings ?? [], conflicts, exclusions);
  const mappingConflictIds = new Set(
    conflicts.filter((conflict) => conflict.field === 'modelId').map((conflict) => conflict.id),
  );

  const approvedModelStatus = new Map(
    approved.models.map((model) => [model.id, model.identityStatus] as const),
  );
  const incomingModels = sections.models ?? [];
  for (const model of incomingModels) {
    if (
      isRecord(model) &&
      typeof model.id === 'string' &&
      (model.identityStatus === 'verified' ||
        model.identityStatus === 'provisional' ||
        model.identityStatus === 'unverified')
    ) {
      approvedModelStatus.set(model.id, model.identityStatus);
    }
  }

  const approvedListingsByExternal = new Map<string, Set<string>>();
  const approvedListingById = new Map<string, (typeof approved.listings)[number]>();
  for (const listing of approved.listings) {
    approvedListingById.set(listing.id, listing);
    const key = listing.externalProductId;
    const models = approvedListingsByExternal.get(key) ?? new Set<string>();
    models.add(listing.modelId);
    approvedListingsByExternal.set(key, models);
  }

  const removeIdentityHelpers = (record: Record<string, unknown>, keys: readonly string[]): void => {
    for (const key of keys) delete record[key];
  };

  const filteredModels: Record<string, unknown>[] = [];
  for (const model of incomingModels) {
    const id = stringValue(model, ['id']);
    const externalId = stringValue(model, ['externalId', 'external_id', 'aliasOf']) ?? id;
    removeIdentityHelpers(model, ['externalId', 'external_id', 'aliasOf', 'pinnedModelId']);

    if (id && alreadyExcluded(id)) {
      exclusions.push({
        section: 'models',
        id,
        code: isRouterModelId(id) ? 'excluded_router' : 'unresolved_alias',
        reason: 'provider routing and unresolved aliases are excluded',
      });
      continue;
    }
    if (externalId && mappingConflictIds.has(externalId)) {
      exclusions.push({
        section: 'models',
        id: id ?? externalId,
        code: 'identity_conflict',
        reason: 'external identity has conflicting mappings',
      });
      continue;
    }
    const mapping = externalId ? mappings.get(externalId) : undefined;
    if (mapping && mapping.modelId !== id) {
      flags.push({
        code: mapping.confirmed ? 'identity_pinned' : 'identity_remap',
        section: 'models',
        id: id ?? externalId,
        fields: ['id'],
        message: mapping.confirmed
          ? 'alias maps to a reviewed release; the alias itself is not promoted'
          : 'alias mapping is not confirmed with a check date',
        sourceIds: mapping.sourceId ? [mapping.sourceId] : undefined,
        dates: mapping.verifiedAt ? [mapping.verifiedAt] : undefined,
        details: { externalId, modelId: mapping.modelId },
      });
      exclusions.push({
        section: 'models',
        id: id ?? externalId ?? '#unknown',
        code: mapping.confirmed ? 'alias_pinned' : 'unverified_alias',
        reason: mapping.confirmed
          ? 'alias record maps to a reviewed release'
          : 'alias mapping requires a dated confirmation',
      });
      continue;
    }
    if (id && mapping && mapping.modelId === id && !mapping.confirmed) {
      exclusions.push({
        section: 'models',
        id,
        code: 'unverified_alias',
        reason: 'alias mapping requires a dated confirmation',
      });
      continue;
    }
    filteredModels.push(model);
  }
  if (sections.models) sections.models = filteredModels;

  const excludedModelIds = new Set<string>();
  for (const model of filteredModels) {
    if (typeof model.id === 'string' && isRecord(model)) {
      const status = model.identityStatus;
      if (status !== 'verified' && status !== undefined) {
        // Unverified codenames stay in the catalog as Unrated; scores are filtered below.
      }
    }
  }

  const resolveRecordModel = (
    record: Record<string, unknown>,
    section: ImportSection,
    recordId: string,
  ): string | undefined => {
    const externalModelId = stringValue(record, [
      'externalModelId',
      'external_model_id',
      'modelExternalId',
      'providerModelId',
    ]);
    removeIdentityHelpers(record, [
      'externalModelId',
      'external_model_id',
      'modelExternalId',
      'providerModelId',
    ]);
    const modelId = stringValue(record, ['modelId']) ?? externalModelId;
    const externalProductId =
      section === 'listings' ? stringValue(record, ['externalProductId']) : undefined;

    for (const candidate of [modelId, externalModelId, externalProductId]) {
      if (!candidate) continue;
      if (alreadyExcluded(candidate)) {
        exclusions.push({
          section,
          id: recordId,
          code: isRouterModelId(candidate) ? 'excluded_router' : 'unresolved_alias',
          reason: 'provider routing and unresolved aliases are excluded',
          field: 'modelId',
        });
        return undefined;
      }
      if (mappingConflictIds.has(candidate)) {
        exclusions.push({
          section,
          id: recordId,
          code: 'identity_conflict',
          reason: 'external identity has conflicting mappings',
          field: 'modelId',
        });
        return undefined;
      }
    }

    const mappingKey =
      (externalModelId && mappings.has(externalModelId) ? externalModelId : undefined) ??
      (modelId && mappings.has(modelId) ? modelId : undefined) ??
      (externalProductId && mappings.has(externalProductId) ? externalProductId : undefined);
    const mapping = mappingKey ? mappings.get(mappingKey) : undefined;

    if (mapping) {
      if (!mapping.confirmed) {
        flags.push({
          code: 'identity_remap',
          section,
          id: recordId,
          fields: section === 'listings' ? ['modelId', 'externalProductId'] : ['modelId'],
          message: 'alias remapping lacks dated confirmation and was not applied',
          sourceIds: mapping.sourceId ? [mapping.sourceId] : undefined,
          details: { externalId: mapping.externalId, modelId: mapping.modelId },
        });
        exclusions.push({
          section,
          id: recordId,
          code: 'unverified_alias',
          reason: 'alias remapping requires a dated confirmation',
          field: 'modelId',
        });
        return undefined;
      }
      if (mapping.confirmed) {
        record.modelId = mapping.modelId;
        if (section === 'listings' && mapping.verifiedAt && isRecord(record.offer)) {
          const existingVerifiedAt =
            typeof record.offer.verifiedAt === 'string'
              ? normalizeObservationTimestamp(record.offer.verifiedAt)
              : undefined;
          if (!existingVerifiedAt || existingVerifiedAt < mapping.verifiedAt) {
            record.offer.verifiedAt = mapping.verifiedAt;
          }
        }
        if (mapping.modelId !== modelId) {
          flags.push({
            code: 'identity_pinned',
            section,
            id: recordId,
            fields: ['modelId'],
            message: 'verified alias pinned to a reviewed release',
            sourceIds: mapping.sourceId ? [mapping.sourceId] : undefined,
            dates: mapping.verifiedAt ? [mapping.verifiedAt] : undefined,
            details: { fromModelId: modelId, toModelId: mapping.modelId },
          });
        }
      }
    }

    const resolved = typeof record.modelId === 'string' ? record.modelId : undefined;
    if (resolved && alreadyExcluded(resolved)) {
      exclusions.push({
        section,
        id: recordId,
        code: isRouterModelId(resolved) ? 'excluded_router' : 'unresolved_alias',
        reason: 'provider routing and unresolved aliases are excluded',
        field: 'modelId',
      });
      return undefined;
    }
    if (resolved && mappingConflictIds.has(resolved)) {
      exclusions.push({
        section,
        id: recordId,
        code: 'identity_conflict',
        reason: 'external identity has conflicting mappings',
        field: 'modelId',
      });
      return undefined;
    }
    return resolved;
  };

  const filteredListings: Record<string, unknown>[] = [];
  for (const record of sections.listings ?? []) {
    const id = stringValue(record, ['id']) ?? '#unknown';
    const previous = approvedListingById.get(id);
    const beforeModelId = stringValue(record, ['modelId']);
    const identityKeys = [
      stringValue(record, [
        'externalModelId',
        'external_model_id',
        'modelExternalId',
        'providerModelId',
      ]),
      beforeModelId,
      stringValue(record, ['externalProductId']),
    ].filter((value): value is string => Boolean(value));
    const resolved = resolveRecordModel(record, 'listings', id);
    if (!resolved) continue;

    if (previous && previous.modelId !== resolved) {
      exclusions.push({
        section: 'listings',
        id,
        code: 'identity_conflict',
        reason: 'existing listing identity cannot be overwritten by another release',
        field: 'modelId',
      });
      conflicts.push({
        section: 'listings',
        id,
        field: 'modelId',
        values: [
          { value: previous.modelId, sourceId: previous.offer.sourceId },
          {
            value: resolved,
            sourceId: isRecord(record.offer) && typeof record.offer.sourceId === 'string'
              ? record.offer.sourceId
              : undefined,
          },
        ],
      });
      continue;
    }

    const providerId = stringValue(record, ['providerId']);
    const externalProductId = stringValue(record, ['externalProductId']);
    if (providerId && externalProductId) {
      const sameExternal = approved.listings.filter(
        (listing) =>
          listing.providerId === providerId &&
          listing.externalProductId === externalProductId,
      );
      const mappedByExternal = identityKeys
        .map((key) => mappings.get(key))
        .find(
          (mapping) =>
            mapping?.confirmed &&
            mapping.verifiedAt !== undefined &&
            mapping.modelId === resolved,
        );
      const previousModels = new Set(sameExternal.map((listing) => listing.modelId));
      if (
        sameExternal.length > 0 &&
        [...previousModels].some((modelId) => modelId !== resolved)
      ) {
        if (!mappedByExternal?.confirmed || !mappedByExternal.verifiedAt) {
          exclusions.push({
            section: 'listings',
            id,
            code: 'external_id_reuse',
            reason: 'external product ID is reused for another release without dated confirmation',
            field: 'externalProductId',
          });
          conflicts.push({
            section: 'listings',
            id,
            field: 'modelId',
            values: [
              ...sameExternal.map((listing) => ({
                value: listing.modelId,
                sourceId: listing.offer.sourceId,
              })),
              { value: resolved },
            ],
          });
          continue;
        }
        flags.push({
          code: 'identity_remap',
          section: 'listings',
          id,
          fields: ['modelId', 'externalProductId'],
          message: 'provider reused an external ID; confirmed mapping keeps the new release separate',
          sourceIds: mappedByExternal.sourceId ? [mappedByExternal.sourceId] : undefined,
          dates: [mappedByExternal.verifiedAt],
          details: { fromModelIds: [...previousModels], toModelId: resolved },
        });
      }
    }

    filteredListings.push(record);
  }
  if (sections.listings) sections.listings = filteredListings;

  for (const section of ['scores', 'evidence', 'benchmarks', 'sources', 'recipes', 'providers'] as const) {
    const records = sections[section];
    if (!records) continue;
    if (section !== 'scores') {
      for (const record of records) {
        removeIdentityHelpers(record, [
          'externalModelId',
          'external_model_id',
          'modelExternalId',
          'providerModelId',
          'externalId',
          'external_id',
        ]);
      }
      continue;
    }

    const filteredScores: Record<string, unknown>[] = [];
    for (const score of records) {
      const id = stringValue(score, ['id']) ?? '#unknown';
      const modelId = resolveRecordModel(score, 'scores', id);
      if (!modelId) continue;
      const status = approvedModelStatus.get(modelId);
      if (status !== 'verified') {
        exclusions.push({
          section: 'scores',
          id,
          code: status === undefined ? 'unknown_model' : 'unverified_identity',
          reason:
            status === undefined
              ? 'score references an unmapped release'
              : 'unverified or unresolved identities remain Unrated',
          field: 'modelId',
        });
        continue;
      }
      filteredScores.push(score);
    }
    sections.scores = filteredScores;
  }

  // Remove helper fields from models/providers that are already catalog records.
  for (const section of ['models', 'providers', 'benchmarks', 'sources', 'evidence', 'recipes', 'listings'] as const) {
    for (const record of sections[section] ?? []) {
      if (section !== 'models' && section !== 'listings') {
        removeIdentityHelpers(record, ['externalId', 'external_id']);
      }
    }
  }

  for (const id of excludedModelIds) {
    exclusions.push({
      id,
      code: 'excluded_router',
      reason: 'excluded model identity',
    });
  }

  return { sections, conflicts, exclusions, flags };
}
