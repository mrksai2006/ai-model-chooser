import type { Evidence, Listing, Model, Source } from './catalog.ts';
import { utcMillis } from './catalog-schema.ts';
import { DAY_MS, REVIEW_LIMITS_DAYS } from './expiry.ts';
import type { ACCESS_VIEWS } from './home-picks.ts';

export type ListingAccess = (typeof ACCESS_VIEWS)[number];

export interface ListingPolicyData {
  readonly releaseAsOfMs: number;
  readonly evidenceById: ReadonlyMap<string, Evidence>;
  readonly sourcesById: ReadonlyMap<string, Source>;
}

export function parseTimestamp(value: string | undefined): number | null {
  if (value === undefined) return null;
  const ms = utcMillis(value);
  return Number.isFinite(ms) ? ms : null;
}

export function nonEmpty(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function hasListingAction(listing: Listing): boolean {
  if (listing.accessMethod !== 'local') return nonEmpty(listing.useUrl);
  return Array.isArray(listing.setupSteps) && listing.setupSteps.length > 0 &&
    listing.setupSteps.every(nonEmpty);
}

export function hasTokenPrice(listing: Listing): boolean {
  return listing.offer.inputPerMillion != null || listing.offer.outputPerMillion != null;
}

export function hasDatedBillingTerms(listing: Listing, releaseAsOfMs: number): boolean {
  if (nonEmpty(listing.offer.terms)) return true;
  if (!hasTokenPrice(listing)) return false;
  if (!nonEmpty(listing.offer.currency)) return false;
  const priceCheckedAtMs = parseTimestamp(listing.offer.priceCheckedAt);
  return priceCheckedAtMs !== null && priceCheckedAtMs <= releaseAsOfMs;
}

export function listingMatchesAccess(
  listing: Listing,
  access: ListingAccess,
  releaseAsOfMs: number,
): boolean {
  const cloudRoute = listing.hosting === 'cloud' && listing.accessMethod !== 'local';
  if (access === 'free') {
    return cloudRoute && listing.billingType === 'free' && nonEmpty(listing.offer.freeSubtype);
  }
  if (access === 'open') {
    return listing.accessMethod === 'local' && listing.hosting === 'self-host';
  }
  return (
    cloudRoute &&
    (listing.billingType === 'paid' || listing.billingType === 'subscription') &&
    hasDatedBillingTerms(listing, releaseAsOfMs)
  );
}

/** Structural access category; Open also requires model metadata and evidence. */
export function listingStructuralAccess(
  listing: Listing,
  releaseAsOfMs: number,
): ListingAccess | null {
  if (listingMatchesAccess(listing, 'free', releaseAsOfMs)) return 'free';
  if (listingMatchesAccess(listing, 'open', releaseAsOfMs)) return 'open';
  if (listingMatchesAccess(listing, 'paid', releaseAsOfMs)) return 'paid';
  return null;
}

const OPEN_CLAIM_FIELDS = ['weights', 'license', 'selfHostDifficulty'] as const;
const OPEN_CLAIM_FIELD_SET: ReadonlySet<string> = new Set(OPEN_CLAIM_FIELDS);

export function modelHasOpenClaims(model: Model): boolean {
  return Boolean(
    model.weightsUrl &&
    model.licenseName &&
    model.licenseUrl &&
    model.licenseCategory &&
    model.selfHostDifficulty,
  );
}

export function hasOpenEvidence(
  model: Model,
  evidenceById: ReadonlyMap<string, Evidence>,
): boolean {
  const covered = new Set<string>();
  for (const evidenceId of model.evidenceIds) {
    const evidence = evidenceById.get(evidenceId);
    if (!evidence) return false;
    for (const field of evidence.fields) {
      if (OPEN_CLAIM_FIELD_SET.has(field)) covered.add(field);
    }
  }
  return OPEN_CLAIM_FIELDS.every((field) => covered.has(field));
}

export function isModelRetired(model: Model, nowMs: number): boolean {
  const retiresAtMs = parseTimestamp(model.retiresAt);
  return retiresAtMs !== null && retiresAtMs <= nowMs;
}

function reviewedSourceDeadline(
  sourceId: string,
  data: ListingPolicyData,
  limitMs: number,
): number | null {
  const source = data.sourcesById.get(sourceId);
  if (!source) return null;
  const reviewedAtMs = parseTimestamp(source.reviewedAt);
  return reviewedAtMs === null ? null : reviewedAtMs + limitMs;
}

export function openSourceDeadlines(
  listing: Listing,
  model: Model,
  data: ListingPolicyData,
): number[] | null {
  const selfHostLimitMs = REVIEW_LIMITS_DAYS.selfHostAndLicense * DAY_MS;
  const offerDeadline = reviewedSourceDeadline(listing.offer.sourceId, data, selfHostLimitMs);
  if (offerDeadline === null) return null;
  const deadlines = [offerDeadline];

  for (const evidenceId of model.evidenceIds) {
    const evidence = data.evidenceById.get(evidenceId);
    if (!evidence) return null;
    if (!evidence.fields.some((field) => OPEN_CLAIM_FIELD_SET.has(field))) continue;
    const deadline = reviewedSourceDeadline(evidence.sourceId, data, selfHostLimitMs);
    if (deadline === null) return null;
    deadlines.push(deadline);
  }

  return deadlines;
}

export function routeDeadlineMs(
  listing: Listing,
  model: Model,
  access: ListingAccess,
  data: ListingPolicyData,
  verifiedAtMs: number,
  reviewByMs: number,
): number | null {
  const deadlines = [reviewByMs];
  for (const date of [listing.offer.expiresAt, listing.retiresAt, model.retiresAt]) {
    if (date !== undefined) deadlines.push(utcMillis(date));
  }
  if (access === 'free') deadlines.push(verifiedAtMs + REVIEW_LIMITS_DAYS.freeOffer * DAY_MS);
  if (access === 'paid' && hasTokenPrice(listing)) {
    const checked = parseTimestamp(listing.offer.priceCheckedAt);
    if (checked === null || checked > data.releaseAsOfMs) return null;
    deadlines.push(checked + REVIEW_LIMITS_DAYS.tokenPrice * DAY_MS);
  }
  if (access === 'open') {
    deadlines.push(verifiedAtMs + REVIEW_LIMITS_DAYS.selfHostAndLicense * DAY_MS);
    const reviews = openSourceDeadlines(listing, model, data);
    if (reviews === null) return null;
    deadlines.push(...reviews);
  }

  const validUntilMs = Math.min(...deadlines);
  return Number.isFinite(validUntilMs) ? validUntilMs : null;
}

export function listingValidityInterval(
  listing: Listing,
  model: Model,
  access: ListingAccess,
  data: ListingPolicyData,
): { verifiedAtMs: number; validUntilMs: number } | null {
  const verifiedAtMs = parseTimestamp(listing.offer.verifiedAt);
  const reviewByMs = parseTimestamp(listing.offer.reviewBy);
  if (verifiedAtMs === null || reviewByMs === null) return null;
  const validUntilMs = routeDeadlineMs(
    listing, model, access, data, verifiedAtMs, reviewByMs,
  );
  if (validUntilMs === null) return null;
  return { verifiedAtMs, validUntilMs };
}
