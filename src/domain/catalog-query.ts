import type { Listing, Model } from './catalog.ts';
import { CANONICAL_DECIMAL } from './price.ts';
import { isCurrentOffer } from './expiry.ts';
import { ACCESS_VIEWS, TASK_IDS } from './home-picks.ts';
import { compareStableIds } from './stable-order.ts';

export const LONG_CONTEXT_TOKENS = 200_000;
export const CATALOG_ACCESS_VALUES = ACCESS_VIEWS;
export const CATALOG_FREE_SUBTYPE_VALUES = ['always-free', 'rate-limited', 'free-tier'] as const;
export const CATALOG_PROVIDER_TAG_VALUES = [
  'opencode',
  'openrouter',
  'nvidia',
  'google-ai-studio',
  'other',
] as const;
export const CATALOG_LICENSE_VALUES = ['commercial-ok', 'restricted', 'non-commercial'] as const;
export const CATALOG_DIFFICULTY_VALUES = ['easy', 'moderate', 'hard'] as const;
export const CATALOG_LIFECYCLE_VALUES = ['active', 'beta', 'deprecated', 'retiring'] as const;
export const CATALOG_HOSTING_VALUES = ['cloud', 'self-host'] as const;
export const CATALOG_RATING_VALUES = ['rated', 'unrated'] as const;
export const CATALOG_TASK_VALUES = TASK_IDS;
export const CATALOG_CAPABILITY_VALUES = [
  'reasoning',
  'tool-calling',
  'structured-output',
  'vision',
  'long-context',
  'self-host',
] as const;
export const CATALOG_TRAINING_VALUES = ['yes', 'no', 'unknown'] as const;
export const CATALOG_SORT_VALUES = [
  'name',
  'verified',
  'context',
  'input-price',
  'output-price',
] as const;

export type CatalogAccess = (typeof CATALOG_ACCESS_VALUES)[number];
export type CatalogFreeSubtype = (typeof CATALOG_FREE_SUBTYPE_VALUES)[number];
export type CatalogProviderTag = (typeof CATALOG_PROVIDER_TAG_VALUES)[number];
export type CatalogLicenseCategory = (typeof CATALOG_LICENSE_VALUES)[number];
export type CatalogDifficulty = (typeof CATALOG_DIFFICULTY_VALUES)[number];
export type CatalogLifecycle = (typeof CATALOG_LIFECYCLE_VALUES)[number];
export type CatalogHosting = (typeof CATALOG_HOSTING_VALUES)[number];
export type CatalogRating = (typeof CATALOG_RATING_VALUES)[number];
export type CatalogTaskTag = (typeof CATALOG_TASK_VALUES)[number];
export type CatalogCapability = (typeof CATALOG_CAPABILITY_VALUES)[number];
export type CatalogTrainingPolicy = (typeof CATALOG_TRAINING_VALUES)[number];
export type CatalogSort = (typeof CATALOG_SORT_VALUES)[number];

export interface CatalogListingIndex {
  readonly id: string;
  readonly providerId: string;
  readonly provider: string;
  readonly providerFree: boolean;
  readonly providerTag: CatalogProviderTag | null;
  readonly plan: string;
  readonly accessMethod: Listing['accessMethod'];
  readonly hosting: Listing['hosting'];
  readonly billingType: Listing['billingType'];
  readonly status: Listing['status'];
  readonly retiresAt: string | null;
  readonly supportedVariants: readonly string[];
  readonly capabilities: readonly string[];
  readonly contextTokens: number | null;
  readonly trainingPolicy: Listing['trainingPolicy'];
  readonly mainLimit: string;
  readonly signupRequired: boolean;
  readonly freeSubtype: CatalogFreeSubtype | null;
  readonly terms: string | null;
  readonly inputPerMillion: string | null;
  readonly outputPerMillion: string | null;
  readonly currency: string | null;
  readonly priceCheckedAt: string | null;
  readonly verifiedAt: string;
  readonly validUntil: string | null;
  readonly routeAccess: CatalogAccess | null;
  readonly useUrl: string | null;
  readonly setupSteps: readonly string[];
  readonly hasAction: boolean;
}

export interface CatalogModelIndex {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly developer: string;
  readonly release: string;
  readonly identityStatus: Model['identityStatus'];
  readonly taskTags: readonly string[];
  readonly lifecycle: Model['lifecycle'];
  readonly retiresAt: string | null;
  readonly capabilities: readonly string[];
  readonly supportedVariants: readonly string[];
  readonly licenseName: string | null;
  readonly licenseUrl: string | null;
  readonly licenseCategory: NonNullable<Model['licenseCategory']> | null;
  readonly licenseGroup: CatalogLicenseCategory | null;
  readonly weightsUrl: string | null;
  readonly selfHostDifficulty: CatalogDifficulty | null;
  readonly openCapable: boolean;
  readonly rating: 'rated' | 'unrated';
  readonly listings: readonly CatalogListingIndex[];
}

export interface CatalogIndex {
  readonly releaseId: string;
  readonly asOf: string;
  readonly models: readonly CatalogModelIndex[];
}

export interface CatalogFilters {
  readonly search: string;
  readonly access: readonly CatalogAccess[];
  readonly capabilities: readonly CatalogCapability[];
  readonly trainingPolicies: readonly CatalogTrainingPolicy[];
  readonly providers: readonly string[];
  readonly sort: CatalogSort;
  readonly freeSubtypes?: readonly CatalogFreeSubtype[];
  readonly providerTags?: readonly CatalogProviderTag[];
  readonly licenseCategories?: readonly CatalogLicenseCategory[];
  readonly difficulties?: readonly CatalogDifficulty[];
  readonly tasks?: readonly CatalogTaskTag[];
  readonly ratings?: readonly CatalogRating[];
  readonly lifecycles?: readonly CatalogLifecycle[];
  readonly hostings?: readonly CatalogHosting[];
}

export interface CatalogResult {
  /** Matching listings are ordered with the used display offer first. */
  readonly model: CatalogModelIndex;
  readonly listings: readonly CatalogListingIndex[];
  readonly usedListingId: string | null;
}

// Exact reviewed names and aliases only; a shared substring does not identify a provider.
const PROVIDER_FREE_TAGS = new Map<string, CatalogProviderTag>([
  ['opencode', 'opencode'],
  ['open code', 'opencode'],
  ['openrouter', 'openrouter'],
  ['open router', 'openrouter'],
  ['nvidia', 'nvidia'],
  ['google ai studio', 'google-ai-studio'],
]);

export function providerFreeTag(
  providerName: string,
  freeProvider: boolean,
): CatalogProviderTag | null {
  if (!freeProvider) return null;
  const name = providerName.trim().toLowerCase().replace(/\s+/g, ' ');
  return PROVIDER_FREE_TAGS.get(name) ?? 'other';
}

export function licenseGroupFor(
  category: Model['licenseCategory'] | undefined,
): CatalogLicenseCategory | null {
  if (category === 'permissive') return 'commercial-ok';
  if (category === 'non-commercial') return 'non-commercial';
  if (category === 'copyleft' || category === 'restricted' || category === 'proprietary') {
    return 'restricted';
  }
  return null;
}

export function compareCatalogListings(
  a: CatalogListingIndex,
  b: CatalogListingIndex,
): number {
  const verified = Date.parse(b.verifiedAt) - Date.parse(a.verifiedAt);
  if (verified !== 0 && Number.isFinite(verified)) return verified;
  return compareStableIds(a.id, b.id);
}

function normalizeCapability(value: string): string {
  return value.trim().toLowerCase().replace(/[_\s]+/g, '-');
}

const CAPABILITY_ALIASES: Readonly<Partial<Record<CatalogCapability, readonly string[]>>> = {
  vision: ['vision', 'image-input', 'image-understanding'],
  'tool-calling': ['tool-calling', 'tools', 'tool-use', 'function-calling'],
  'structured-output': ['structured-output', 'structured-generation', 'json-mode'],
};

function matchesCapability(
  listing: CatalogListingIndex,
  capability: CatalogCapability,
): boolean {
  const capabilities = new Set(listing.capabilities.map(normalizeCapability));
  if (capability === 'long-context') {
    return listing.contextTokens !== null &&
      Number.isFinite(listing.contextTokens) &&
      listing.contextTokens >= LONG_CONTEXT_TOKENS;
  }
  if (capability === 'self-host') return listing.hosting === 'self-host';
  const aliases = CAPABILITY_ALIASES[capability];
  return aliases
    ? aliases.some(alias => capabilities.has(alias))
    : capabilities.has(capability);
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function modelRetiredAt(model: CatalogModelIndex, nowMs: number): boolean {
  const retiresAt = parseTime(model.retiresAt);
  return retiresAt !== null && retiresAt <= nowMs;
}

function effectiveLifecycle(
  model: CatalogModelIndex,
  listing: CatalogListingIndex,
  nowMs: number,
): CatalogLifecycle | 'retired' {
  if (modelRetiredAt(model, nowMs)) return 'retired';
  if (model.lifecycle === 'deprecated' || listing.status === 'deprecated') return 'deprecated';
  if (model.lifecycle === 'retiring' || listing.status === 'retiring') return 'retiring';
  if (model.lifecycle === 'beta' || listing.status === 'beta') return 'beta';
  return 'active';
}

function listingQualifiesBase(
  listing: CatalogListingIndex,
  model: CatalogModelIndex,
): boolean {
  if (model.identityStatus !== 'verified' || !listing.mainLimit.trim()) return false;
  if (listing.routeAccess === null) return false;
  if (listing.routeAccess === 'open' && !model.openCapable) return false;
  return listing.hasAction;
}

function matchesListingFilters(
  model: CatalogModelIndex,
  listing: CatalogListingIndex,
  filters: CatalogFilters,
  nowMs: number,
): boolean {
  if (!isCurrentOffer(listing, nowMs)) return false;
  if (!listingQualifiesBase(listing, model)) return false;

  const lifecycles = filters.lifecycles ?? [];
  const lifecycle = effectiveLifecycle(model, listing, nowMs);
  if (lifecycles.length > 0) {
    if (lifecycle === 'retired' || !lifecycles.includes(lifecycle)) return false;
  } else if (lifecycle !== 'active' && lifecycle !== 'beta') {
    return false;
  }

  const access = listing.routeAccess;
  if (filters.access.length > 0 && (access === null || !filters.access.includes(access))) {
    return false;
  }

  const freeSubtypes = filters.freeSubtypes ?? [];
  const freeSubtype = listing.freeSubtype;
  if (freeSubtypes.length > 0 && (
    access !== 'free' ||
    freeSubtype === null ||
    !freeSubtypes.includes(freeSubtype)
  )) return false;

  const providerTags = filters.providerTags ?? [];
  if (providerTags.length > 0 && (
    access !== 'free' ||
    listing.providerTag === null ||
    !providerTags.includes(listing.providerTag)
  )) return false;

  const licenseCategories = filters.licenseCategories ?? [];
  if (licenseCategories.length > 0 && (
    access !== 'open' ||
    !model.openCapable ||
    model.licenseGroup === null ||
    !licenseCategories.includes(model.licenseGroup)
  )) return false;

  const difficulties = filters.difficulties ?? [];
  const difficulty = model.selfHostDifficulty;
  if (difficulties.length > 0 && (
    access !== 'open' ||
    !model.openCapable ||
    difficulty === null ||
    !difficulties.includes(difficulty)
  )) return false;

  if (!filters.capabilities.every(capability => matchesCapability(listing, capability))) {
    return false;
  }
  if (filters.trainingPolicies.length > 0 &&
      !filters.trainingPolicies.includes(listing.trainingPolicy)) {
    return false;
  }
  if (filters.providers.length > 0 && !filters.providers.includes(listing.providerId)) {
    return false;
  }
  const hostings = filters.hostings ?? [];
  if (hostings.length > 0 && !hostings.includes(listing.hosting)) return false;

  return true;
}

function normalizeSearch(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function compareDecimals(a: string, b: string): number {
  const [aWhole, aFraction = ''] = a.split('.');
  const [bWhole, bFraction = ''] = b.split('.');
  if (aWhole.length !== bWhole.length) return aWhole.length - bWhole.length;
  if (aWhole !== bWhole) return aWhole < bWhole ? -1 : 1;
  const width = Math.max(aFraction.length, bFraction.length);
  const aTail = aFraction.padEnd(width, '0');
  const bTail = bFraction.padEnd(width, '0');
  if (aTail === bTail) return 0;
  return aTail < bTail ? -1 : 1;
}

type PriceComponent = 'input' | 'output';

function tokenPrice(
  listing: CatalogListingIndex,
  component: PriceComponent,
): { amount: string; currency: string } | null {
  if (listing.routeAccess !== 'paid' || listing.billingType !== 'paid') return null;
  if (!listing.currency) return null;
  const amount = component === 'input' ? listing.inputPerMillion : listing.outputPerMillion;
  if (amount === null || !CANONICAL_DECIMAL.test(amount)) return null;
  return { amount, currency: listing.currency };
}

function preferredListing(listings: readonly CatalogListingIndex[]): CatalogListingIndex | null {
  return [...listings].sort(compareCatalogListings)[0] ?? null;
}

function dominantCurrency(
  results: readonly CatalogResult[],
  component: PriceComponent,
): string | null {
  const counts = new Map<string, number>();
  for (const result of results) {
    for (const listing of result.listings) {
      const price = tokenPrice(listing, component);
      if (!price) continue;
      counts.set(price.currency, (counts.get(price.currency) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort(([aCurrency, aCount], [bCurrency, bCount]) =>
    bCount - aCount ||
    (aCurrency === 'USD' ? -1 : bCurrency === 'USD' ? 1 : 0) ||
    compareStableIds(aCurrency, bCurrency))[0]?.[0] ?? null;
}

function choosePriceListing(
  listings: readonly CatalogListingIndex[],
  component: PriceComponent,
  currency: string | null,
): CatalogListingIndex | null {
  if (!currency) return null;
  const comparable = listings.flatMap(listing => {
    const price = tokenPrice(listing, component);
    return price && price.currency === currency ? [{ listing, amount: price.amount }] : [];
  });
  comparable.sort((a, b) =>
    compareDecimals(a.amount, b.amount) ||
    compareCatalogListings(a.listing, b.listing));
  return comparable[0]?.listing ?? null;
}

function chooseVerifiedListing(
  listings: readonly CatalogListingIndex[],
): CatalogListingIndex | null {
  const withDates = listings.flatMap(listing => {
    const verified = parseTime(listing.verifiedAt);
    return verified === null ? [] : [{ listing, verified }];
  });
  withDates.sort((a, b) => b.verified - a.verified ||
    compareStableIds(a.listing.id, b.listing.id));
  return withDates[0]?.listing ?? null;
}

function chooseContextListing(
  listings: readonly CatalogListingIndex[],
): CatalogListingIndex | null {
  const withContext = listings.filter(listing =>
    listing.contextTokens !== null &&
    Number.isFinite(listing.contextTokens) &&
    listing.contextTokens >= 0);
  withContext.sort((a, b) =>
    (b.contextTokens ?? -1) - (a.contextTokens ?? -1) ||
    compareCatalogListings(a, b));
  return withContext[0] ?? null;
}

export function isCatalogListingCurrent(
  model: CatalogModelIndex,
  listing: CatalogListingIndex,
  nowMs: number,
): boolean {
  if (!isCurrentOffer(listing, nowMs)) return false;
  if (!listingQualifiesBase(listing, model)) return false;
  const lifecycle = effectiveLifecycle(model, listing, nowMs);
  return lifecycle === 'active' || lifecycle === 'beta';
}

function withUsedFirst(
  listings: readonly CatalogListingIndex[],
  used: CatalogListingIndex | null,
): readonly CatalogListingIndex[] {
  const ordered = [...listings].sort(compareCatalogListings);
  if (!used) return ordered;
  return [used, ...ordered.filter(listing => listing.id !== used.id)];
}

interface PreparedResult {
  readonly result: CatalogResult;
  readonly value: number | string | null;
}

function hasListingFilters(filters: CatalogFilters): boolean {
  return filters.access.length > 0 ||
    filters.capabilities.length > 0 ||
    filters.trainingPolicies.length > 0 ||
    filters.providers.length > 0 ||
    Boolean(
      filters.freeSubtypes?.length ||
      filters.providerTags?.length ||
      filters.licenseCategories?.length ||
      filters.difficulties?.length ||
      filters.lifecycles?.length ||
      filters.hostings?.length,
    );
}

function modelMatchesSearch(model: CatalogModelIndex, query: string): boolean {
  return [model.name, model.developer].some(field => normalizeSearch(field).includes(query));
}

function resultFor(
  model: CatalogModelIndex,
  listings: readonly CatalogListingIndex[],
  used: CatalogListingIndex | null,
): CatalogResult {
  return {
    model,
    listings: withUsedFirst(listings, used),
    usedListingId: used?.id ?? null,
  };
}

function sortKeyFor(
  sort: CatalogSort,
  listings: readonly CatalogListingIndex[],
  component: PriceComponent,
  currency: string | null,
): { used: CatalogListingIndex | null; value: number | string | null } {
  if (sort === 'verified') {
    const used = chooseVerifiedListing(listings);
    return { used, value: used ? parseTime(used.verifiedAt) : null };
  }
  if (sort === 'context') {
    const used = chooseContextListing(listings);
    return { used, value: used?.contextTokens ?? null };
  }
  const used = choosePriceListing(listings, component, currency);
  return { used, value: used ? tokenPrice(used, component)?.amount ?? null : null };
}

function compareByName(a: CatalogResult, b: CatalogResult): number {
  return compareStableIds(a.model.name.toLowerCase(), b.model.name.toLowerCase()) ||
    compareStableIds(a.model.id, b.model.id);
}

function compareBySortKey(a: PreparedResult, b: PreparedResult, sort: CatalogSort): number {
  if (a.value === null && b.value !== null) return 1;
  if (a.value !== null && b.value === null) return -1;
  if (a.value !== null && b.value !== null) {
    const comparison = sort === 'input-price' || sort === 'output-price'
      ? compareDecimals(String(a.value), String(b.value))
      : Number(b.value) - Number(a.value);
    if (comparison !== 0) return comparison;
  }
  return compareStableIds(a.result.model.id, b.result.model.id);
}

export function queryCatalog(
  index: CatalogIndex,
  filters: CatalogFilters,
  nowMs: number = Date.parse(index.asOf),
): CatalogResult[] {
  const query = normalizeSearch(filters.search || '');
  const tasks = filters.tasks ?? [];
  const ratings = filters.ratings ?? [];
  const requiresQualifyingListing = hasListingFilters(filters);
  const effectiveNow = Number.isFinite(nowMs) ? nowMs : Date.parse(index.asOf);

  const results: CatalogResult[] = [];
  for (const model of index.models) {
    if (tasks.length > 0 && !tasks.some(task => model.taskTags.includes(task))) continue;
    if (ratings.length > 0 && !ratings.includes(model.rating)) continue;

    // A provider-only search narrows the offers used for both display and sorting.
    const providerOnly = query !== '' && !modelMatchesSearch(model, query);
    const qualifying = model.listings.filter(listing =>
      matchesListingFilters(model, listing, filters, effectiveNow) &&
      (!providerOnly || normalizeSearch(listing.provider).includes(query)));
    if ((requiresQualifyingListing || providerOnly) && qualifying.length === 0) continue;

    // With only model-level filters, keep a model readable even when it has no
    // currently usable route. Listing-level filters require a qualifying route.
    results.push({ model, listings: qualifying, usedListingId: null });
  }

  const sort = filters.sort;
  if (sort === 'name') {
    return results
      .map(result => resultFor(result.model, result.listings, preferredListing(result.listings)))
      .sort(compareByName);
  }

  const component: PriceComponent = sort === 'input-price' ? 'input' : 'output';
  const currency = sort === 'input-price' || sort === 'output-price'
    ? dominantCurrency(results, component)
    : null;

  const prepared: PreparedResult[] = results.map((result) => {
    const { used, value } = sortKeyFor(sort, result.listings, component, currency);
    return { result: resultFor(result.model, result.listings, used), value };
  });
  prepared.sort((a, b) => compareBySortKey(a, b, sort));
  return prepared.map(item => item.result);
}
