import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { validateCatalog, type Catalog } from '../../src/domain/catalog.ts';
import { perTokenToPerMillion } from '../../src/domain/price.ts';
import { fetchJsonWithRetry, type RetryOptions } from './http.ts';
import {
  isRouterModelId,
  isUnresolvedAlias,
  type IdentityMapping,
} from './identity.ts';
import {
  isRecord,
  normalizeDecimalString,
  normalizeObservationTimestamp,
} from './normalize.ts';
import type {
  FieldChange,
  ImportConflict,
  ImportExclusion,
  ImportFlag,
  ImportProposal,
  ImportRequestLog,
} from './proposal.ts';
import { stageProposal } from './review.ts';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const OPENROUTER_BENCHMARKS_URL = 'https://openrouter.ai/api/v1/benchmarks';

export interface OpenRouterOptions extends RetryOptions {
  maxAttempts?: number;
  sourceId?: string;
  identities?: readonly IdentityMapping[];
  mappings?: readonly IdentityMapping[];
  now?: string;
  verifiedListingIds?: readonly string[];
  maxPages?: number;
}

const ModelEntrySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    context_length: z.number().int().positive(),
    pricing: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  })
  .loose();

const ModelEntryListSchema = z
  .object({
    data: z.array(ModelEntrySchema).min(1),
  })
  .loose();

type ModelEntry = z.infer<typeof ModelEntrySchema>;

function failed(
  reason: string,
  requests?: ImportRequestLog[],
  extra: { exclusions?: ImportExclusion[]; flags?: ImportFlag[] } = {},
): ImportProposal {
  return {
    status: 'failed',
    changes: [],
    reason,
    ...(requests ? { requests } : {}),
    ...(extra.exclusions?.length ? { exclusions: extra.exclusions } : {}),
    ...(extra.flags?.length ? { flags: extra.flags } : {}),
  };
}

function normalizeNow(options: OpenRouterOptions): string {
  if (options.now) {
    const normalized = normalizeObservationTimestamp(options.now);
    if (normalized) return normalized;
  }
  return new Date((options.nowMs ?? Date.now)()).toISOString();
}

type PageLink =
  | { kind: 'none' }
  | { kind: 'ok'; url: string }
  | { kind: 'untrusted' };

function pageUrl(candidate: unknown): PageLink {
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (trimmed.length === 0) return { kind: 'none' };
    try {
      const url = new URL(trimmed, OPENROUTER_MODELS_URL);
      const trusted = new URL(OPENROUTER_MODELS_URL);
      if (
        url.protocol !== 'https:' ||
        url.origin !== trusted.origin ||
        url.username.length > 0 ||
        url.password.length > 0
      ) {
        return { kind: 'untrusted' };
      }
      return { kind: 'ok', url: url.toString() };
    } catch {
      return { kind: 'untrusted' };
    }
  }
  if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate > 0) {
    const url = new URL(OPENROUTER_MODELS_URL);
    url.searchParams.set('page', String(candidate));
    return { kind: 'ok', url: url.toString() };
  }
  return { kind: 'none' };
}

function nextPageUrl(payload: unknown): PageLink {
  if (!isRecord(payload)) return { kind: 'none' };
  const links = isRecord(payload.links) ? payload.links : undefined;
  const pagination = isRecord(payload.pagination) ? payload.pagination : undefined;
  const candidates: unknown[] = [
    links?.next,
    isRecord(links?.next) ? links.next.href : undefined,
    payload.next,
    isRecord(payload.next) ? payload.next.href : undefined,
    payload.next_page,
    payload.nextPage,
    pagination?.next,
    isRecord(pagination?.next) ? pagination.next.href : undefined,
    pagination?.next_page,
    pagination?.nextPage,
  ];
  for (const candidate of candidates) {
    const result = pageUrl(candidate);
    if (result.kind === 'untrusted') return result;
    if (result.kind === 'ok') return result;
  }
  return { kind: 'none' };
}

async function fetchModelEntries(
  options: OpenRouterOptions,
): Promise<
  | { ok: true; entries: ModelEntry[]; requests: ImportRequestLog[] }
  | { ok: false; reason: string; requests: ImportRequestLog[] }
> {
  const maxPages = Math.min(Math.max(Math.trunc(options.maxPages ?? 20), 1), 50);
  const entries: ModelEntry[] = [];
  const requests: ImportRequestLog[] = [];
  let url: string | undefined = OPENROUTER_MODELS_URL;
  let page = 0;

  while (url) {
    page += 1;
    if (page > maxPages) {
      return {
        ok: false,
        reason: 'OpenRouter Models: provider returned incomplete paginated data',
        requests,
      };
    }
    const result = await fetchJsonWithRetry(url, options);
    requests.push(...result.requests);
    if (!result.ok) {
      return {
        ok: false,
        reason:
          page > 1
            ? 'OpenRouter Models: provider returned incomplete paginated data'
            : `OpenRouter Models: ${result.reason}`,
        requests,
      };
    }

    if (
      !isRecord(result.value) ||
      !Array.isArray(result.value.data) ||
      result.value.data.length === 0
    ) {
      return {
        ok: false,
        reason: 'OpenRouter Models: provider returned incomplete model data (missing or empty data list)',
        requests,
      };
    }

    const parsed = z.array(ModelEntrySchema).safeParse(result.value.data);
    if (!parsed.success) {
      const missing = [
        ...new Set(
          parsed.error.issues.map((entry) =>
            entry.path.length > 0 ? entry.path.join('.') : entry.code,
          ),
        ),
      ].sort();
      return {
        ok: false,
        reason: `OpenRouter Models: provider returned incomplete model data (missing or invalid fields: ${missing.join(', ')})`,
        requests,
      };
    }
    entries.push(...parsed.data);

    const total = result.value.total;
    const nextResult = nextPageUrl(result.value);
    if (nextResult.kind === 'untrusted') {
      return {
        ok: false,
        reason: 'OpenRouter Models: provider returned an untrusted pagination link',
        requests,
      };
    }
    const next = nextResult.kind === 'ok' ? nextResult.url : undefined;
    const hasMore = result.value.has_more === true || result.value.hasMore === true;
    if (((typeof total === 'number' && entries.length < total) || hasMore) && !next) {
      return {
        ok: false,
        reason: 'OpenRouter Models: provider returned incomplete paginated data',
        requests,
      };
    }
    url = next;
  }

  const parsed = ModelEntryListSchema.safeParse({ data: entries });
  if (!parsed.success || parsed.data.data.length === 0) {
    return {
      ok: false,
      reason: 'OpenRouter Models: provider returned incomplete model data',
      requests,
    };
  }
  return { ok: true, entries: parsed.data.data, requests };
}

function simpleFieldChanges(beforeRecord: unknown, afterRecord: unknown): FieldChange[] {
  if (!isRecord(beforeRecord) || !isRecord(afterRecord)) return [];
  const fields: FieldChange[] = [];
  const keys = new Set([...Object.keys(beforeRecord), ...Object.keys(afterRecord)]);
  for (const key of [...keys].sort()) {
    const before = beforeRecord[key];
    const after = afterRecord[key];
    if (isDeepStrictEqual(before, after)) continue;
    if (isRecord(before) && isRecord(after)) {
      fields.push(...simpleFieldChanges(before, after).map((change) => ({
        ...change,
        field: `${key}.${change.field}`,
      })));
    } else {
      fields.push({ field: key, before, after });
    }
  }
  return fields;
}

function architectureModalities(entry: ModelEntry): {
  supportsImageInput: boolean;
  supportsTextOutput: boolean;
} {
  const architecture = entry.architecture;
  if (!isRecord(architecture)) {
    return { supportsImageInput: false, supportsTextOutput: false };
  }
  const input = Array.isArray(architecture.input_modalities)
    ? architecture.input_modalities.filter((value): value is string => typeof value === 'string')
    : [];
  const output = Array.isArray(architecture.output_modalities)
    ? architecture.output_modalities.filter((value): value is string => typeof value === 'string')
    : [];
  if (
    input.length === 0 &&
    output.length === 0 &&
    typeof architecture.modality === 'string' &&
    architecture.modality.includes('->')
  ) {
    const [inputSide = '', outputSide = ''] = architecture.modality
      .toLowerCase()
      .split('->');
    input.push(...inputSide.split(/[+,]/).map((part) => part.trim()));
    output.push(...outputSide.split(/[+,]/).map((part) => part.trim()));
  }
  return {
    supportsImageInput: input.some((value) => value.toLowerCase() === 'image'),
    supportsTextOutput: output.some((value) => value.toLowerCase() === 'text'),
  };
}

function entryCapabilities(entry: ModelEntry): string[] {
  const capabilities = new Set<string>();
  const modalities = architectureModalities(entry);
  if (modalities.supportsImageInput && modalities.supportsTextOutput) {
    capabilities.add('vision');
  }
  const parameters = Array.isArray(entry.supported_parameters)
    ? entry.supported_parameters.filter((value): value is string => typeof value === 'string')
    : [];
  if (parameters.some((value) => value === 'tools' || value === 'tool_choice')) {
    capabilities.add('tool-calling');
  }
  if (parameters.some((value) => value === 'reasoning' || value === 'include_reasoning')) {
    capabilities.add('reasoning');
  }
  if (
    parameters.some((value) => value === 'response_format' || value === 'structured_outputs')
  ) {
    capabilities.add('structured-output');
  }
  return [...capabilities].sort();
}

function resolveMappedModelId(
  externalId: string,
  approved: Catalog,
  mappings: readonly IdentityMapping[],
  exclusions: ImportExclusion[],
): string | undefined {
  if (isRouterModelId(externalId)) {
    exclusions.push({
      section: 'models',
      id: externalId,
      code: 'excluded_router',
      reason: 'OpenRouter routing models are excluded',
    });
    return undefined;
  }
  if (isUnresolvedAlias(externalId)) {
    exclusions.push({
      section: 'models',
      id: externalId,
      code: 'unresolved_alias',
      reason: 'unresolved latest aliases are excluded',
    });
    return undefined;
  }

  const directModel = approved.models.find(
    (model) => model.id === externalId || model.slug === externalId,
  );
  if (directModel) return directModel.id;

  const listingMatch = approved.listings.find(
    (listing) => listing.externalProductId === externalId,
  );
  if (listingMatch) return listingMatch.modelId;

  const mappingMatches = mappings.filter((mapping) => mapping.externalId === externalId);
  const mappingsByModel = new Map<string, IdentityMapping>();
  for (const mapping of mappingMatches) mappingsByModel.set(mapping.modelId, mapping);
  if (mappingsByModel.size > 1) {
    exclusions.push({
      section: 'models',
      id: externalId,
      code: 'identity_conflict',
      reason: 'external identity maps to more than one reviewed release',
    });
    return undefined;
  }
  const mapping = mappingMatches[0];
  if (!mapping) {
    exclusions.push({
      section: 'models',
      id: externalId,
      code: 'unmapped_identity',
      reason: 'provider entry has no reviewed release mapping',
    });
    return undefined;
  }
  const confirmed =
    mapping.confirmed === true ||
    (mapping.verifiedAt !== undefined &&
      normalizeObservationTimestamp(mapping.verifiedAt) !== undefined);
  if (!confirmed) {
    exclusions.push({
      section: 'models',
      id: externalId,
      code: 'unverified_alias',
      reason: 'external identity mapping requires a dated confirmation',
    });
    return undefined;
  }
  if (!approved.models.some((model) => model.id === mapping.modelId)) {
    exclusions.push({
      section: 'models',
      id: externalId,
      code: 'unknown_model',
      reason: 'mapped release is not in the approved catalog',
    });
    return undefined;
  }
  return mapping.modelId;
}

function numberToDecimal(value: number): string | undefined {
  if (!Number.isFinite(value) || value < 0) return undefined;
  const text = String(value);
  if (!/[eE]/.test(text)) return normalizeDecimalString(text);
  const [coefficient = '', exponentText = '0'] = text.toLowerCase().split('e');
  const exponent = Number(exponentText);
  if (!Number.isFinite(exponent)) return undefined;
  const [whole = '0', fraction = ''] = coefficient.split('.');
  const digits = `${whole}${fraction}`;
  const point = whole.length + exponent;
  if (point <= 0) return normalizeDecimalString(`0.${'0'.repeat(-point)}${digits}`);
  if (point >= digits.length) return normalizeDecimalString(`${digits}${'0'.repeat(point - digits.length)}`);
  return normalizeDecimalString(`${digits.slice(0, point)}.${digits.slice(point)}`);
}

function optionPrice(value: unknown): string | undefined {
  if (typeof value === 'number') return numberToDecimal(value);
  return normalizeDecimalString(value);
}

/**
 * Fetch public OpenRouter model metadata with bounded retries.
 * Metadata only updates reviewed listings matched by exact external identity;
 * a failed or incomplete response never changes the approved catalog.
 */
export async function proposeModels(
  approved: Catalog,
  options: OpenRouterOptions = {},
): Promise<ImportProposal> {
  const fetched = await fetchModelEntries(options);
  if (!fetched.ok) return failed(fetched.reason, fetched.requests);

  const exclusions: ImportExclusion[] = [];
  const flags: ImportFlag[] = [];
  const mappings = [...(options.identities ?? []), ...(options.mappings ?? [])];
  const checkTime = normalizeNow(options);
  const updates = new Map<string, Record<string, unknown>>();
  const updateFlags = new Map<string, ImportFlag[]>();
  const conflictedListingIds = new Set<string>();
  const verifiedIds = options.verifiedListingIds
    ? new Set(options.verifiedListingIds)
    : undefined;

  const entries = [...fetched.entries].sort((left, right) => left.id.localeCompare(right.id));
  for (const entry of entries) {
    const targetModelId = resolveMappedModelId(entry.id, approved, mappings, exclusions);
    if (!targetModelId) continue;

    const matchingListings = approved.listings.filter(
      (listing) =>
        listing.externalProductId === entry.id &&
        listing.modelId === targetModelId &&
        (!verifiedIds || verifiedIds.has(listing.id)),
    );
    if (matchingListings.length === 0) {
      exclusions.push({
        section: 'listings',
        id: entry.id,
        code: 'unmapped_listing',
        reason: 'provider metadata has no exact reviewed listing route',
      });
      continue;
    }
    if (matchingListings.length > 1) {
      const selectorProvider =
        typeof entry.providerId === 'string'
          ? entry.providerId
          : typeof entry.provider_id === 'string'
            ? entry.provider_id
            : undefined;
      const selectorPlan = typeof entry.plan === 'string' ? entry.plan : undefined;
      const narrowed = matchingListings.filter(
        (listing) =>
          (!selectorProvider || listing.providerId === selectorProvider) &&
          (!selectorPlan || listing.plan === selectorPlan),
      );
      if (narrowed.length === 1) {
        matchingListings.splice(0, matchingListings.length, narrowed[0]!);
      } else {
        exclusions.push({
          section: 'listings',
          id: entry.id,
          code: 'ambiguous_listing_scope',
          reason: 'model-level metadata cannot be assigned to one provider plan',
        });
        continue;
      }
    }

    const listing = matchingListings[0]!;
    if (conflictedListingIds.has(listing.id)) continue;
    const proposed = structuredClone(listing) as unknown as Record<string, unknown>;
    const capabilities = Array.isArray(proposed.capabilities)
      ? proposed.capabilities.filter((value): value is string => typeof value === 'string')
      : [];
    const nextCapabilities = [...new Set([...capabilities, ...entryCapabilities(entry)])].sort();
    if (nextCapabilities.length !== capabilities.length) {
      proposed.capabilities = nextCapabilities;
    }
    proposed.contextTokens = entry.context_length;

    const offer = isRecord(proposed.offer) ? proposed.offer : undefined;
    if (offer && proposed.billingType === 'paid' && isRecord(entry.pricing)) {
      const input = optionPrice(entry.pricing.prompt);
      const output = optionPrice(entry.pricing.completion);
      if (input !== undefined) {
        offer.inputPerMillion = perTokenToPerMillion(input);
        offer.currency = typeof offer.currency === 'string' ? offer.currency : 'USD';
        offer.priceCheckedAt = checkTime;
      }
      if (output !== undefined) {
        offer.outputPerMillion = perTokenToPerMillion(output);
        offer.currency = typeof offer.currency === 'string' ? offer.currency : 'USD';
        offer.priceCheckedAt = checkTime;
      }
      if (entry.pricing.prompt !== undefined && input === undefined) {
        return failed('OpenRouter Models: provider returned unsupported pricing units', fetched.requests);
      }
      if (entry.pricing.completion !== undefined && output === undefined) {
        return failed('OpenRouter Models: provider returned unsupported pricing units', fetched.requests);
      }
    }

    const entryHasVision = entryCapabilities(entry).includes('vision');
    const architecture = isRecord(entry.architecture) ? entry.architecture : undefined;
    const architectureKnown =
      architecture !== undefined &&
      ((Array.isArray(architecture.input_modalities) &&
        Array.isArray(architecture.output_modalities)) ||
        typeof architecture.modality === 'string');
    if (architectureKnown && !entryHasVision) {
      exclusions.push({
        section: 'listings',
        id: listing.id,
        code: 'unverified_capability',
        reason: 'provider metadata does not confirm image input with text output for this route',
        field: 'capabilities',
      });
    }
    if (isDeepStrictEqual(proposed, listing)) continue;
    const fields = simpleFieldChanges(listing, proposed);
    const existingUpdate = updates.get(listing.id);
    if (existingUpdate && !isDeepStrictEqual(existingUpdate, proposed)) {
      exclusions.push({
        section: 'listings',
        id: listing.id,
        code: 'identity_conflict',
        reason: 'provider returned conflicting metadata for one listing',
      });
      updates.delete(listing.id);
      updateFlags.delete(listing.id);
      if ((updates as Map<string, Record<string, unknown>> & {
        fields?: Map<string, FieldChange[]>;
      }).fields) {
        (updates as Map<string, Record<string, unknown>> & {
          fields?: Map<string, FieldChange[]>;
        }).fields!.delete(listing.id);
      }
      for (let index = flags.length - 1; index >= 0; index -= 1) {
        const flag = flags[index]!;
        if (flag.section === 'listings' && flag.id === listing.id) flags.splice(index, 1);
      }
      conflictedListingIds.add(listing.id);
      continue;
    }
    if (updates.has(listing.id)) continue;

    const listingFlags: ImportFlag[] = [];
    for (const fieldName of ['inputPerMillion', 'outputPerMillion'] as const) {
      const before = listing.offer[fieldName];
      const after = isRecord(proposed.offer) ? proposed.offer[fieldName] : undefined;
      if (before === after) continue;
      if (typeof before === 'string' && typeof after === 'string') {
        const beforeNumber = Number(before);
        const afterNumber = Number(after);
        if (
          Number.isFinite(beforeNumber) &&
          Number.isFinite(afterNumber) &&
          (afterNumber >= beforeNumber * 2 || beforeNumber === 0)
        ) {
          listingFlags.push({
            code: 'price_jump',
            section: 'listings',
            id: listing.id,
            fields: [`offer.${fieldName}`],
            message: 'OpenRouter metadata indicates a material price change',
            sourceIds: [listing.offer.sourceId],
            dates: [checkTime],
            details: { before, after, sourceIds: [listing.offer.sourceId], dates: [checkTime] },
          });
        }
      }
    }
    if (listingFlags.length > 0) {
      flags.push(...listingFlags);
      updateFlags.set(listing.id, listingFlags);
    }
    if ((updates as Map<string, Record<string, unknown>> & { fields?: Map<string, FieldChange[]> }).fields === undefined) {
      (updates as Map<string, Record<string, unknown>> & { fields?: Map<string, FieldChange[]> }).fields =
        new Map();
    }
    updates.set(listing.id, proposed);
    (updates as Map<string, Record<string, unknown>> & {
      fields?: Map<string, FieldChange[]>;
    }).fields!.set(listing.id, fields);
  }

  if (updates.size === 0) {
    return {
      status: 'unchanged',
      changes: [],
      requests: fetched.requests,
      ...(exclusions.length ? { exclusions } : {}),
      ...(flags.length ? { flags } : {}),
    };
  }

  const candidate: Record<string, unknown> = { ...approved };
  const nextListings = [...approved.listings];
  const indexById = new Map(nextListings.map((listing, index) => [listing.id, index] as const));
  const changes: ImportProposal['changes'] = [];
  const fieldMap = (updates as Map<string, Record<string, unknown>> & {
    fields?: Map<string, FieldChange[]>;
  }).fields;

  for (const listingId of [...updates.keys()].sort()) {
    const proposed = updates.get(listingId)!;
    const index = indexById.get(listingId);
    if (index === undefined) continue;
    const original = approved.listings[index]!;
    if (isDeepStrictEqual(original, proposed)) continue;
    nextListings[index] = proposed as unknown as Catalog['listings'][number];
    const listingFlags = updateFlags.get(listingId) ?? [];
    changes.push({
      action: 'update',
      section: 'listings',
      id: listingId,
      fields: fieldMap?.get(listingId) ?? simpleFieldChanges(original, proposed),
      ...(listingFlags.length ? { flags: listingFlags.map((flag) => flag.code) } : {}),
      sourceIds: [original.offer.sourceId],
      verifiedAt: checkTime,
    });
  }
  candidate.listings = nextListings;

  const validation = validateCatalog(candidate);
  if (!validation.ok) {
    return failed(
      `OpenRouter Models: validation failed: ${validation.issues
        .map((issue) => `[${issue.recordId}] ${issue.path}: ${issue.message}`)
        .join('; ')}`,
      fetched.requests,
    );
  }

  const proposal: ImportProposal = {
    status: changes.length > 0 ? 'pending_review' : 'unchanged',
    changes,
    requests: fetched.requests,
    ...(exclusions.length ? { exclusions } : {}),
    ...(flags.length ? { flags } : {}),
  };
  stageProposal(proposal, approved, validation.data);
  return proposal;
}

interface BenchmarkCandidate {
  scoreId: string;
  evidenceId: string;
  modelId: string;
  benchmarkId: string;
  value: number;
  variant: string;
  evaluatedAt: string;
  sourceType: 'independent' | 'self-reported';
  runId?: string;
  sourceId: string;
  citation: string;
  protocol: string;
  unit: string;
  score: Record<string, unknown>;
  evidence: Record<string, unknown>;
}

function parseSourceType(value: unknown): 'independent' | 'self-reported' | undefined {
  if (value === true) return 'independent';
  if (value === false) return 'self-reported';
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase().replace(/[_\s]+/g, '-');
  if (normalized === 'independent') return 'independent';
  if (normalized === 'self-reported' || normalized === 'selfreported') return 'self-reported';
  return undefined;
}

function parseResultValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function normalizeUnit(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  const map: Record<string, string> = {
    '%': 'percent',
    percent: 'percent',
    percentage: 'percent',
    point: 'points',
    points: 'points',
    sec: 'seconds',
    second: 'seconds',
    seconds: 'seconds',
    'tokens/s': 'tokens-per-second',
    'tokens-per-second': 'tokens-per-second',
    usd: 'usd',
  };
  return map[normalized];
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.length > 0 && url.username.length === 0;
  } catch {
    return false;
  }
}

function approvedSourceChain(sourceId: string, approved: Catalog): boolean {
  const byId = new Map(approved.sources.map((source) => [source.id, source] as const));
  const visited = new Set<string>();
  let current = byId.get(sourceId);
  while (current) {
    if (visited.has(current.id)) return false;
    visited.add(current.id);
    if (
      !current.permissions.publicStorage ||
      !current.permissions.display ||
      !current.permissions.ranking ||
      !current.permissions.history ||
      !current.permissions.export
    ) {
      return false;
    }
    current = current.intermediaryOf ? byId.get(current.intermediaryOf) : undefined;
  }
  return visited.size > 0;
}

function resolveBenchmarkSource(
  entry: Record<string, unknown>,
  approved: Catalog,
  options: OpenRouterOptions,
): { sourceId?: string; publisher?: string } {
  const sourceValue = entry.source;
  const sourceObject = isRecord(sourceValue) ? sourceValue : undefined;
  const sourceNameRaw =
    typeof entry.source === 'string'
      ? entry.source
      : typeof entry.originalSource === 'string'
        ? entry.originalSource
        : typeof entry.original_source === 'string'
          ? entry.original_source
          : typeof sourceObject?.name === 'string'
            ? sourceObject.name
            : typeof entry.sourceId === 'string'
              ? entry.sourceId
              : undefined;
  const sourceName = sourceNameRaw?.trim();
  const sourceIdRaw =
    typeof entry.sourceId === 'string'
      ? entry.sourceId
      : typeof sourceObject?.id === 'string'
        ? sourceObject.id
        : undefined;
  const publisherRaw =
    typeof entry.publisher === 'string'
      ? entry.publisher
      : typeof entry.originalPublisher === 'string'
        ? entry.originalPublisher
        : typeof entry.original_publisher === 'string'
          ? entry.original_publisher
          : typeof sourceObject?.publisher === 'string'
            ? sourceObject.publisher
            : typeof sourceObject?.name === 'string'
              ? sourceObject.name
              : sourceName && !/^(openrouter|openrouter[-_ ]?api|aggregator)$/i.test(sourceName)
                ? sourceName
                : undefined;

  const publisher = publisherRaw?.trim();
  if (publisher && /artificial\s+analysis/i.test(publisher)) {
    return { publisher };
  }

  const sourceNeedle = sourceName?.toLowerCase();
  let resolved = approved.sources.find(
    (source) =>
      (sourceIdRaw && source.id === sourceIdRaw) ||
      (sourceName && source.id.toLowerCase() === sourceNeedle) ||
      (publisher &&
        (source.publisher.toLowerCase() === publisher.toLowerCase() ||
          source.id === publisher ||
          source.attribution.toLowerCase().includes(publisher.toLowerCase()))),
  );
  if (!resolved && sourceNeedle === 'openrouter') {
    resolved = approved.sources.find(
      (source) =>
        /openrouter/i.test(source.publisher) ||
        /openrouter/i.test(source.id) ||
        /openrouter/i.test(source.attribution) ||
        /openrouter\.ai/i.test(source.url),
    );
  }
  if (!resolved && !sourceIdRaw && !publisher && !sourceName && options.sourceId) {
    resolved = approved.sources.find((source) => source.id === options.sourceId);
  }
  if (resolved && /artificial\s+analysis/i.test(resolved.publisher)) {
    return { publisher: resolved.publisher };
  }
  return {
    sourceId: resolved?.id,
    publisher:
      publisher ??
      resolved?.publisher ??
      (sourceName && !/^(openrouter|openrouter[-_ ]?api|aggregator)$/i.test(sourceName)
        ? sourceName
        : undefined),
  };
}

function resolveBenchmarkModel(
  entry: Record<string, unknown>,
  approved: Catalog,
  mappings: readonly IdentityMapping[],
): string | undefined {
  const rawModel =
    entry.modelId ??
    entry.model_id ??
    entry.model_permaslug ??
    entry.modelPermaslug ??
    entry.permaslug ??
    entry.externalModelId ??
    (typeof entry.model === 'string'
      ? entry.model
      : isRecord(entry.model) &&
          (typeof entry.model.id === 'string' ||
            typeof entry.model.permaslug === 'string' ||
            typeof entry.model.slug === 'string')
        ? ((entry.model.id ?? entry.model.permaslug ?? entry.model.slug) as string)
        : undefined);
  if (typeof rawModel !== 'string' || rawModel.trim() === '') return undefined;
  if (isRouterModelId(rawModel) || isUnresolvedAlias(rawModel)) return undefined;

  const mappingMatches = mappings.filter((mapping) => mapping.externalId === rawModel);
  const target = mappingMatches.length === 1
    ? mappingMatches[0]!.modelId
    : rawModel;
  if (mappingMatches.length > 1) return undefined;
  if (mappingMatches.length === 1) {
    const confirmed =
      mappingMatches[0]!.confirmed === true ||
      (mappingMatches[0]!.verifiedAt !== undefined &&
        normalizeObservationTimestamp(mappingMatches[0]!.verifiedAt) !== undefined);
    if (!confirmed) return undefined;
  }
  const model = approved.models.find(
    (candidate) =>
      candidate.id === target || candidate.slug === target || candidate.name === target,
  );
  if (model) return model.id;
  const listing = approved.listings.find((candidate) => candidate.externalProductId === target);
  return listing?.modelId;
}

function resolveBenchmarkDefinition(
  entry: Record<string, unknown>,
  approved: Catalog,
): Catalog['benchmarks'][number] | undefined {
  const raw =
    entry.benchmarkId ??
    entry.benchmark_id ??
    entry.benchmark_type ??
    entry.benchmarkType ??
    entry.evaluationId ??
    entry.evalId ??
    (typeof entry.benchmark === 'string'
      ? entry.benchmark
      : isRecord(entry.benchmark)
        ? entry.benchmark.id ?? entry.benchmark.name
        : undefined) ??
    entry.benchmarkName;
  if (typeof raw !== 'string' || raw.trim() === '') return undefined;
  const needle = raw.trim().toLowerCase();
  return approved.benchmarks.find(
    (benchmark) =>
      benchmark.id === raw ||
      benchmark.name.toLowerCase() === needle ||
      benchmark.evaluationIds.some((id) => id === raw),
  );
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'value';
}

function benchmarkRowsFromPayload(payload: unknown): unknown[] | undefined {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return undefined;
  for (const key of ['data', 'benchmarks', 'results']) {
    if (Array.isArray(payload[key])) return payload[key] as unknown[];
  }
  return undefined;
}

/**
 * Fetch OpenRouter benchmark rows only when the optional local key is present.
 * Each row is checked against its original publisher, date, variant and citation.
 */
export async function proposeBenchmarks(
  approved: Catalog,
  options: OpenRouterOptions = {},
): Promise<ImportProposal> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return {
      status: 'skipped',
      changes: [],
      reason: 'OPENROUTER_API_KEY is not configured',
    };
  }

  const fetched = await fetchJsonWithRetry(OPENROUTER_BENCHMARKS_URL, {
    ...options,
    headers: { ...(options.headers ?? {}), Authorization: `Bearer ${apiKey}` },
  });
  if (!fetched.ok) return failed(`OpenRouter Benchmarks: ${fetched.reason}`, fetched.requests);

  const rows = benchmarkRowsFromPayload(fetched.value);
  if (!rows || rows.length === 0) {
    return failed(
      'OpenRouter Benchmarks: provider returned incomplete benchmark data',
      fetched.requests,
    );
  }

  const exclusions: ImportExclusion[] = [];
  const conflicts: ImportConflict[] = [];
  const mappings = [...(options.identities ?? []), ...(options.mappings ?? [])];
  const candidates = new Map<string, BenchmarkCandidate>();
  const conflictingIds = new Set<string>();

  for (const raw of rows) {
    if (!isRecord(raw)) {
      exclusions.push({
        id: '#row',
        code: 'malformed_result',
        reason: 'benchmark row is not an object',
      });
      continue;
    }
    const modelId = resolveBenchmarkModel(raw, approved, mappings);
    if (!modelId) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'unknown_model',
        reason: 'benchmark result has no exact reviewed model identity',
      });
      continue;
    }
    const model = approved.models.find((candidate) => candidate.id === modelId);
    if (!model || model.identityStatus !== 'verified') {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'unverified_identity',
        reason: 'unverified identities remain Unrated',
      });
      continue;
    }

    const benchmark = resolveBenchmarkDefinition(raw, approved);
    if (!benchmark) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'unknown_benchmark',
        reason: 'benchmark definition is not approved',
      });
      continue;
    }

    const source = resolveBenchmarkSource(raw, approved, options);
    if (!source.sourceId) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: source.publisher ? 'unapproved_publisher' : 'unknown_publisher',
        reason: source.publisher
          ? 'original publisher is not approved for ranking reuse'
          : 'original publisher could not be verified',
      });
      continue;
    }
    if (!approvedSourceChain(source.sourceId, approved)) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'publisher_permission_denied',
        reason: 'publisher permissions do not cover public storage and ranking',
      });
      continue;
    }

    const value = parseResultValue(
      raw.value ??
        raw.score ??
        raw.metricValue ??
        raw.result ??
        raw.accuracy ??
        raw.primary_score ??
        raw.primaryScore ??
        raw.elo,
    );
    if (value === undefined) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'missing_result_value',
        reason: 'benchmark result value is missing or invalid',
      });
      continue;
    }
    if (value < benchmark.allowedRange[0] || value > benchmark.allowedRange[1]) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'invalid_result_value',
        reason: 'benchmark result is outside the approved range',
      });
      continue;
    }

    const runConfig = isRecord(raw.run_config)
      ? raw.run_config
      : isRecord(raw.runConfig)
        ? raw.runConfig
        : undefined;
    const variantRaw =
      raw.variant ??
      raw.effort ??
      raw.reasoning_effort ??
      raw.reasoningEffort ??
      raw.configuration ??
      raw.config ??
      raw.setting ??
      runConfig?.reasoning_effort ??
      runConfig?.effort ??
      runConfig?.variant;
    const variant = typeof variantRaw === 'string' ? variantRaw.trim() : '';
    if (!variant) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'missing_variant',
        reason: 'benchmark result is missing its effort or configuration variant',
      });
      continue;
    }
    if (!benchmark.variants.includes(variant)) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'incompatible_variant',
        reason: 'benchmark result variant is not declared by the benchmark',
      });
      continue;
    }

    const dateRaw =
      raw.evaluatedAt ??
      raw.runDate ??
      raw.run_date ??
      raw.last_run_timestamp ??
      raw.lastRunTimestamp ??
      raw.run_timestamp ??
      raw.date ??
      raw.observedAt ??
      raw.publishedAt ??
      raw.timestamp;
    const evaluatedAt =
      typeof dateRaw === 'string' ? normalizeObservationTimestamp(dateRaw) : undefined;
    if (!evaluatedAt) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'missing_run_date',
        reason: 'benchmark result needs a dated run date with an explicit timezone',
      });
      continue;
    }

    const protocolRaw = raw.protocol ?? raw.harness;
    const protocol =
      typeof protocolRaw === 'string' && protocolRaw.trim().length > 0
        ? protocolRaw.trim()
        : benchmark.protocol;
    if (protocol !== benchmark.protocol) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'incompatible_protocol',
        reason: 'benchmark protocol differs from the approved benchmark definition',
      });
      continue;
    }

    const unitRaw = raw.unit ?? raw.metricUnit;
    const unit =
      unitRaw === undefined ? benchmark.unit : normalizeUnit(unitRaw);
    if (unit !== benchmark.unit) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'unsupported_unit',
        reason: 'benchmark result unit is not compatible with the approved benchmark',
      });
      continue;
    }

    const sourceType = parseSourceType(
      raw.sourceType ?? raw.source_type ?? raw.resultType ?? raw.independent,
    );
    if (!sourceType) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'missing_source_type',
        reason: 'benchmark result must identify independent or self-reported evidence',
      });
      continue;
    }

    const citationRaw =
      raw.url ??
      raw.citation ??
      raw.citationUrl ??
      raw.citation_url ??
      raw.sourceUrl ??
      raw.source_url ??
      raw.link ??
      (isRecord(raw.evidence)
        ? raw.evidence.url ?? raw.evidence.citation ?? raw.evidence.citationUrl
        : undefined) ??
      (isRecord(raw.meta) ? raw.meta.source_url ?? raw.meta.citationUrl : undefined);
    const citation = typeof citationRaw === 'string' ? citationRaw.trim() : '';
    if (!citation || !isHttpsUrl(citation)) {
      exclusions.push({
        section: 'scores',
        id: typeof raw.id === 'string' ? raw.id : '#row',
        code: 'missing_citation',
        reason: 'benchmark result needs a direct HTTPS citation URL',
      });
      continue;
    }

    const scoreIdRaw =
      raw.scoreId ??
      raw.score_id ??
      raw.resultId ??
      (typeof raw.id === 'string' && raw.id.trim().length > 0 ? raw.id.trim() : undefined);
    const scoreId =
      typeof scoreIdRaw === 'string' && scoreIdRaw.length > 0
        ? scoreIdRaw
        : `score-${slug(modelId)}-${slug(benchmark.id)}-${slug(variant)}-${slug(
            evaluatedAt.replace(/[-:.]/g, ''),
          )}`;
    const evidenceId =
      typeof raw.evidenceId === 'string' && raw.evidenceId.length > 0
        ? raw.evidenceId
        : `evidence-${scoreId}`;

    const score: Record<string, unknown> = {
      id: scoreId,
      modelId,
      benchmarkId: benchmark.id,
      value,
      variant,
      evaluatedAt,
      sourceType,
      evidenceIds: [evidenceId],
    };
    if (typeof raw.runId === 'string' && raw.runId.length > 0) score.runId = raw.runId;
    const evidence: Record<string, unknown> = {
      id: evidenceId,
      sourceId: source.sourceId,
      url: citation,
      fields: ['value'],
      observedAt: evaluatedAt,
    };
    if (typeof raw.scope === 'string' && raw.scope.length > 0) evidence.scope = raw.scope;
    if (typeof raw.qualification === 'string' && raw.qualification.length > 0) {
      evidence.qualification = raw.qualification;
    }

    const existing = candidates.get(scoreId);
    if (existing) {
      if (!isDeepStrictEqual(existing.score, score) || !isDeepStrictEqual(existing.evidence, evidence)) {
        conflictingIds.add(scoreId);
        conflicts.push({
          section: 'scores',
          id: scoreId,
          field: 'value',
          values: [
            { value: existing.value, sourceId: existing.sourceId },
            { value, sourceId: source.sourceId },
          ].sort((left, right) =>
            `${left.sourceId ?? ''}\u0000${String(left.value)}`.localeCompare(
              `${right.sourceId ?? ''}\u0000${String(right.value)}`,
            ),
          ),
        });
      }
      continue;
    }
    candidates.set(scoreId, {
      scoreId,
      evidenceId,
      modelId,
      benchmarkId: benchmark.id,
      value,
      variant,
      evaluatedAt,
      sourceType,
      ...(typeof raw.runId === 'string' && raw.runId.length > 0 ? { runId: raw.runId } : {}),
      sourceId: source.sourceId,
      citation,
      protocol,
      unit,
      score,
      evidence,
    });
  }

  const candidateCatalog: Record<string, unknown> = { ...approved };
  const nextScores = [...approved.scores];
  const nextEvidence = [...approved.evidence];
  const changes: ImportProposal['changes'] = [];
  const scoreIndex = new Map(nextScores.map((record, index) => [record.id, index] as const));
  const evidenceIndex = new Map(nextEvidence.map((record, index) => [record.id, index] as const));

  for (const scoreId of [...candidates.keys()].sort()) {
    if (conflictingIds.has(scoreId)) continue;
    const item = candidates.get(scoreId)!;
    const existingScoreIndex = scoreIndex.get(scoreId);
    const existingEvidenceIndex = evidenceIndex.get(item.evidenceId);
    const existingScore =
      existingScoreIndex === undefined ? undefined : nextScores[existingScoreIndex];
    const existingEvidence =
      existingEvidenceIndex === undefined ? undefined : nextEvidence[existingEvidenceIndex];

    if (existingScore !== undefined) {
      if (
        isDeepStrictEqual(existingScore, item.score) &&
        (existingEvidence === undefined || isDeepStrictEqual(existingEvidence, item.evidence))
      ) {
        continue;
      }
      const existingRecord = existingScore as unknown as Record<string, unknown>;
      const incomingRecord = item.score as unknown as Record<string, unknown>;
      const field =
        ['modelId', 'benchmarkId', 'variant', 'evaluatedAt', 'value', 'sourceType'].find(
          (candidate) => !isDeepStrictEqual(existingRecord[candidate], incomingRecord[candidate]),
        ) ?? 'evidenceIds';
      conflicts.push({
        section: 'scores',
        id: scoreId,
        field,
        values: [
          { value: existingRecord[field], sourceId: existingEvidence?.sourceId },
          { value: incomingRecord[field], sourceId: item.sourceId },
        ],
      });
      continue;
    }

    if (existingEvidence !== undefined) {
      const existingRecord = existingEvidence as unknown as Record<string, unknown>;
      const incomingRecord = item.evidence as unknown as Record<string, unknown>;
      const field =
        ['url', 'observedAt', 'sourceId', 'fields'].find(
          (candidate) => !isDeepStrictEqual(existingRecord[candidate], incomingRecord[candidate]),
        ) ?? 'id';
      conflicts.push({
        section: 'evidence',
        id: item.evidenceId,
        field,
        values: [
          { value: existingRecord[field], sourceId: existingEvidence.sourceId },
          { value: incomingRecord[field], sourceId: item.sourceId },
        ],
      });
      continue;
    }

    scoreIndex.set(scoreId, nextScores.length);
    nextScores.push(item.score as unknown as Catalog['scores'][number]);
    changes.push({
      action: 'add',
      section: 'scores',
      id: scoreId,
      fields: simpleFieldChanges({}, item.score),
      sourceIds: [item.sourceId],
      verifiedAt: item.evaluatedAt,
    });

    evidenceIndex.set(item.evidenceId, nextEvidence.length);
    nextEvidence.push(item.evidence as unknown as Catalog['evidence'][number]);
    changes.push({
      action: 'add',
      section: 'evidence',
      id: item.evidenceId,
      fields: simpleFieldChanges({}, item.evidence),
      sourceIds: [item.sourceId],
      verifiedAt: item.evidence.observedAt as string,
    });
  }
  candidateCatalog.scores = nextScores;
  candidateCatalog.evidence = nextEvidence;

  if (changes.length === 0) {
    return {
      status: 'unchanged',
      changes: [],
      requests: fetched.requests,
      ...(exclusions.length ? { exclusions } : {}),
      ...(conflicts.length ? { conflicts } : {}),
    };
  }

  const validation = validateCatalog(candidateCatalog);
  if (!validation.ok) {
    return failed(
      `OpenRouter Benchmarks: validation failed: ${validation.issues
        .map((issue) => `[${issue.recordId}] ${issue.path}: ${issue.message}`)
        .join('; ')}`,
      fetched.requests,
    );
  }

  const proposal: ImportProposal = {
    status: 'pending_review',
    changes,
    requests: fetched.requests,
    ...(exclusions.length ? { exclusions } : {}),
    ...(conflicts.length ? { conflicts } : {}),
  };
  stageProposal(proposal, approved, validation.data);
  return proposal;
}

export const proposeOpenRouterModels = proposeModels;
export const proposeOpenRouterBenchmarks = proposeBenchmarks;
