import type { Catalog, Evidence, Listing, Model, Provider, Source } from '../domain/catalog.ts';
import { utcMillis } from '../domain/catalog-schema.ts';
import {
  licenseGroupFor,
  providerFreeTag,
  compareCatalogListings,
  type CatalogIndex,
  type CatalogListingIndex,
  type CatalogModelIndex,
} from '../domain/catalog-query.ts';
import {
  hasOpenEvidence,
  listingStructuralAccess,
  listingValidityInterval,
  modelHasOpenClaims,
  hasListingAction,
  type ListingPolicyData,
} from '../domain/listing-access.ts';
import { recommendCatalog } from '../domain/recommendation.ts';
import { compareStableIds } from '../domain/stable-order.ts';

function listingEntry(
  listing: Listing,
  model: Model,
  provider: Provider,
  policy: ListingPolicyData,
): CatalogListingIndex {
  const routeAccess = listingStructuralAccess(listing, policy.releaseAsOfMs);
  const interval = routeAccess
    ? listingValidityInterval(listing, model, routeAccess, policy)
    : null;
  const setupSteps = listing.setupSteps ?? [];

  return {
    id: listing.id,
    providerId: listing.providerId,
    provider: provider.name,
    providerFree: provider.freeProvider,
    providerTag: routeAccess === 'free' ? providerFreeTag(provider.name, provider.freeProvider) : null,
    plan: listing.plan,
    accessMethod: listing.accessMethod,
    hosting: listing.hosting,
    billingType: listing.billingType,
    status: listing.status,
    retiresAt: listing.retiresAt ?? null,
    supportedVariants: [...listing.supportedVariants],
    capabilities: [...listing.capabilities],
    contextTokens: Number.isFinite(listing.contextTokens) ? listing.contextTokens : null,
    trainingPolicy: listing.trainingPolicy,
    mainLimit: listing.mainLimit,
    signupRequired: listing.signupRequired,
    freeSubtype: listing.offer.freeSubtype ?? null,
    terms: listing.offer.terms ?? null,
    inputPerMillion: listing.offer.inputPerMillion ?? null,
    outputPerMillion: listing.offer.outputPerMillion ?? null,
    currency: listing.offer.currency ?? null,
    priceCheckedAt: listing.offer.priceCheckedAt ?? null,
    verifiedAt: listing.offer.verifiedAt,
    validUntil: interval ? new Date(interval.validUntilMs).toISOString() : null,
    routeAccess,
    useUrl: listing.useUrl ?? null,
    setupSteps: [...setupSteps],
    hasAction: hasListingAction(listing),
  };
}

/** Prepare the public catalog summaries and listing facts used for local browsing. */
export function buildCatalogIndex(
  catalog: Catalog,
  ratings = recommendCatalog(catalog, { nowMs: utcMillis(catalog.release.asOf) }).models,
): CatalogIndex {
  const asOfMs = utcMillis(catalog.release.asOf);
  const providers = new Map<string, Provider>();
  for (const provider of catalog.providers) providers.set(provider.id, provider);
  const evidenceById = new Map<string, Evidence>();
  for (const evidence of catalog.evidence) evidenceById.set(evidence.id, evidence);
  const sourcesById = new Map<string, Source>();
  for (const source of catalog.sources) sourcesById.set(source.id, source);
  const policy: ListingPolicyData = {
    releaseAsOfMs: asOfMs,
    evidenceById,
    sourcesById,
  };
  const listingsByModel = new Map<string, Listing[]>();
  for (const listing of catalog.listings) {
    const list = listingsByModel.get(listing.modelId) ?? [];
    list.push(listing);
    listingsByModel.set(listing.modelId, list);
  }

  const models: CatalogModelIndex[] = catalog.models.map((model) => {
    const listings = (listingsByModel.get(model.id) ?? [])
      .map((listing) => {
        const provider = providers.get(listing.providerId);
        if (!provider) throw new Error(`Missing provider for listing ${listing.id}`);
        return listingEntry(listing, model, provider, policy);
      })
      .sort(compareCatalogListings);
    return {
      id: model.id,
      slug: model.slug,
      name: model.name,
      developer: model.developer,
      release: model.release,
      identityStatus: model.identityStatus,
      taskTags: [...model.taskTags],
      lifecycle: model.lifecycle,
      retiresAt: model.retiresAt ?? null,
      capabilities: [...model.capabilities],
      supportedVariants: [...model.supportedVariants],
      licenseName: model.licenseName ?? null,
      licenseUrl: model.licenseUrl ?? null,
      licenseCategory: model.licenseCategory ?? null,
      licenseGroup: licenseGroupFor(model.licenseCategory),
      weightsUrl: model.weightsUrl ?? null,
      selfHostDifficulty: model.selfHostDifficulty ?? null,
      openCapable: modelHasOpenClaims(model) && hasOpenEvidence(model, evidenceById),
      rating: ratings[model.id]?.rating ?? 'unrated',
      listings,
    };
  }).sort((a, b) => {
    const byName = compareStableIds(a.name.toLowerCase(), b.name.toLowerCase());
    return byName || compareStableIds(a.id, b.id);
  });

  return {
    releaseId: catalog.release.releaseId,
    asOf: catalog.release.asOf,
    models,
  };
}
