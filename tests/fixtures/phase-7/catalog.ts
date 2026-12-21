// Synthetic Phase 7 fixtures only. No real provider data and no secrets.
// Fixed UTC dates keep weekly snapshots and diffs repeatable.

import type { Catalog, Evidence, Listing, Score } from '../../../src/domain/catalog.ts';
import { P4_DAY_MS, P4_EVALUATED_AT, makeP4Catalog, type P4RecipeSpec } from '../phase-4/catalog.ts';

export const P7_WEEK1 = '2026-01-05T12:00:00.000Z'; // Monday
export const P7_WEEK1_MIDWEEK = '2026-01-07T09:00:00.000Z'; // Wednesday correction
export const P7_WEEK2 = '2026-01-12T12:00:00.000Z'; // next Monday
export const P7_WEEK3 = '2026-01-19T12:00:00.000Z';
export const P7_SKIPPED_WEEK = '2026-01-26T12:00:00.000Z'; // skips 2026-01-19
export const P7_WEEK4 = '2026-02-02T12:00:00.000Z';

export const P7_WEEK1_START = '2026-01-05T00:00:00.000Z';
export const P7_WEEK2_START = '2026-01-12T00:00:00.000Z';
export const P7_WEEK3_START = '2026-01-19T00:00:00.000Z';
export const P7_SKIPPED_WEEK_START = '2026-01-26T00:00:00.000Z';
export const P7_WEEK4_START = '2026-02-02T00:00:00.000Z';
export const P7_EVAL_DATE = P4_EVALUATED_AT;

export const OWNER_ATTRIBUTION =
  'Owner Lab — Synthetic data, CC BY 4.0. Notice: values are filtered and aggregated.';
export const RESTRICTED_ATTRIBUTION = 'Restricted History Lab — history-denied attribution';
export const RESTRICTED_LISTING_ID = 'secret-offer';
export const RESTRICTED_SCORE_ID = 'score-secret';
export const RESTRICTED_SCORE_VALUE = 97.5;
export const RESTRICTED_SOURCE_ID = 'source-history-restricted';

const HISTORY_RECIPE: P4RecipeSpec = {
  taskId: 'coding',
  version: 2,
  evaluationIds: ['eval-coding'],
  variants: ['standard', 'high'],
  weights: { 'eval-coding': 100 },
  explanation: 'Synthetic Phase 7 coding recipe.',
  evals: {
    'eval-coding': { metric: 'score', unit: 'percent', allowedRange: [0, 100] },
  },
};

function addDays(timestamp: string, days: number): string {
  return new Date(Date.parse(timestamp) + days * P4_DAY_MS).toISOString();
}

function ownerSource(catalog: Catalog): Catalog {
  return {
    ...catalog,
    sources: catalog.sources.map((source) =>
      source.id === 'source-owner' ? { ...source, attribution: OWNER_ATTRIBUTION } : source),
  };
}

/** Two weeks of stable synthetic facts, including a model with a shared score. */
export function historyCatalog(
  asOf = P7_WEEK1,
  releaseId = 'release-week-1',
): Catalog {
  return ownerSource(makeP4Catalog({
    releaseId,
    asOf,
    methodologyVersion: '2.0.0',
    providers: {
      'provider-free': { name: 'FreeHost', freeProvider: true },
      'provider-paid': { name: 'PaidAPI', freeProvider: false },
    },
    sources: {
      'source-owner': { publisher: 'Owner Lab' },
    },
    recipes: [HISTORY_RECIPE],
    models: [
      {
        id: 'alpha',
        slug: 'alpha',
        name: 'Alpha',
        developer: 'Owner Lab',
        capabilities: ['reasoning'],
        supportedVariants: ['standard', 'high'],
        scores: [{ id: 'score-alpha', evaluationId: 'eval-coding', value: 80 }],
        listings: [
          {
            id: 'alpha-free',
            providerId: 'provider-free',
            plan: 'Starter',
            mainLimit: 'Ten messages',
            signupRequired: false,
            offer: { freeSubtype: 'always-free' },
          },
          {
            id: 'alpha-paid',
            providerId: 'provider-paid',
            plan: 'Metered',
            billingType: 'paid',
            mainLimit: 'Metered use',
            trainingPolicy: 'no',
            offer: {
              currency: 'USD',
              inputPerMillion: '0.25',
              outputPerMillion: '0.75',
              priceCheckedAt: asOf,
            },
          },
          {
            id: 'alpha-flex',
            providerId: 'provider-paid',
            plan: 'Flex',
            billingType: 'paid',
            mainLimit: 'Flexible use',
            trainingPolicy: 'no',
            offer: {
              currency: 'USD',
              inputPerMillion: '0.25',
              outputPerMillion: '0.25',
              priceCheckedAt: asOf,
            },
          },
        ],
      },
      {
        id: 'beta',
        slug: 'beta',
        name: 'Beta',
        developer: 'Owner Lab',
        capabilities: ['reasoning'],
        supportedVariants: ['standard', 'high'],
        scores: [{ id: 'score-beta', evaluationId: 'eval-coding', value: 60 }],
        listings: [
          {
            id: 'beta-free',
            providerId: 'provider-free',
            plan: 'Community',
            mainLimit: 'Twenty messages',
            offer: { freeSubtype: 'always-free' },
          },
        ],
      },
      {
        id: 'shared',
        slug: 'shared',
        name: 'Shared',
        developer: 'Owner Lab',
        capabilities: ['reasoning'],
        supportedVariants: ['standard', 'high'],
        scores: [{ id: 'score-shared', evaluationId: 'eval-coding', value: 55 }],
        listings: [
          {
            id: 'shared-free',
            providerId: 'provider-free',
            plan: 'Free',
            mainLimit: 'Shared limit',
            offer: { freeSubtype: 'free-tier' },
          },
          {
            id: 'shared-paid',
            providerId: 'provider-paid',
            plan: 'Paid',
            billingType: 'paid',
            mainLimit: 'Shared metered',
            trainingPolicy: 'no',
            offer: {
              currency: 'USD',
              inputPerMillion: '0.10',
              outputPerMillion: '0.20',
              priceCheckedAt: asOf,
            },
          },
        ],
      },
    ],
  }));
}

/** Approved production-shaped fixture: no fixture tag, supported schema. */
export function approvedCatalog(
  catalog: Catalog,
  schemaVersion: '1.1.0' | '1.2.0' = '1.2.0',
): Catalog {
  const next = structuredClone(catalog);
  delete next.release.fixture;
  next.release.schemaVersion = schemaVersion;
  return next;
}

export function updateListing(
  catalog: Catalog,
  listingId: string,
  mutate: (listing: Listing) => void,
): Catalog {
  const next = structuredClone(catalog);
  const listing = next.listings.find((item) => item.id === listingId);
  if (!listing) throw new Error(`Missing listing fixture: ${listingId}`);
  mutate(listing);
  for (const evidence of next.evidence) {
    if (listing.evidenceIds.includes(evidence.id)) {
      evidence.observedAt = listing.offer.verifiedAt;
    }
  }
  return next;
}

export function updateScore(
  catalog: Catalog,
  scoreId: string,
  mutate: (score: Score) => void,
): Catalog {
  const next = structuredClone(catalog);
  const score = next.scores.find((item) => item.id === scoreId);
  if (!score) throw new Error(`Missing score fixture: ${scoreId}`);
  mutate(score);
  for (const evidence of next.evidence) {
    if (score.evidenceIds.includes(evidence.id)) {
      evidence.observedAt = score.evaluatedAt;
    }
  }
  return next;
}

export function removeListing(catalog: Catalog, listingId: string): Catalog {
  const next = structuredClone(catalog);
  const listing = next.listings.find((item) => item.id === listingId);
  if (!listing) throw new Error(`Missing listing fixture: ${listingId}`);
  const evidenceIds = new Set(listing.evidenceIds);
  next.listings = next.listings.filter((item) => item.id !== listingId);
  next.evidence = next.evidence.filter((item) => !evidenceIds.has(item.id));
  next.evidence.push({
    id: `ended-${listingId}`, sourceId: listing.offer.sourceId,
    url: `https://evidence.example/ended/${listingId}`, observedAt: next.release.asOf,
    fields: ['removed'], scope: `listing:${listingId}`,
  });
  return next;
}

/** Add a New model, one listing and one score for the additions scenario. */
export function addGammaModel(catalog: Catalog, evaluatedAt: string): Catalog {
  const next = structuredClone(catalog);
  const modelEvidence: Evidence = {
    id: 'evidence-model-gamma',
    sourceId: 'source-owner',
    url: 'https://evidence.example/model/gamma/evidence-model-gamma',
    fields: ['name', 'release', 'weights', 'license', 'selfHostDifficulty', 'capabilities'],
    observedAt: next.release.asOf,
  };
  const listingEvidence: Evidence = {
    id: 'evidence-listing-gamma-free',
    sourceId: 'source-owner',
    url: 'https://evidence.example/listing/gamma-free/evidence-listing-gamma-free',
    fields: ['freeSubtype', 'limits'],
    observedAt: next.release.asOf,
  };
  const scoreEvidence: Evidence = {
    id: 'evidence-score-score-gamma',
    sourceId: 'source-owner',
    url: 'https://evidence.example/score/score-gamma',
    fields: ['value'],
    observedAt: evaluatedAt,
  };
  next.evidence.push(modelEvidence, listingEvidence, scoreEvidence);
  next.models.push({
    id: 'gamma',
    slug: 'gamma',
    name: 'Gamma',
    developer: 'Owner Lab',
    release: '2026-01-10',
    identityStatus: 'verified',
    taskTags: ['coding'],
    lifecycle: 'active',
    capabilities: ['reasoning'],
    supportedVariants: ['standard'],
    evidenceIds: [modelEvidence.id],
  });
  next.listings.push({
    id: 'gamma-free',
    modelId: 'gamma',
    providerId: 'provider-free',
    externalProductId: 'provider-free-gamma-free',
    plan: 'New',
    accessMethod: 'web-chat',
    hosting: 'cloud',
    billingType: 'free',
    status: 'active',
    supportedVariants: ['standard'],
    capabilities: [],
    contextTokens: 128_000,
    mainLimit: 'Five messages',
    signupRequired: false,
    trainingPolicy: 'unknown',
    useUrl: 'https://provider.example/gamma-free',
    evidenceIds: [listingEvidence.id],
    offer: {
      freeSubtype: 'always-free',
      verifiedAt: next.release.asOf,
      reviewBy: addDays(next.release.asOf, 14),
      sourceId: 'source-owner',
    },
  });
  next.scores.push({
    id: 'score-gamma',
    modelId: 'gamma',
    benchmarkId: 'benchmark-eval-coding',
    value: 77,
    variant: 'standard',
    evaluatedAt,
    sourceType: 'independent',
    evidenceIds: [scoreEvidence.id],
  });
  return next;
}

/** Add one new benchmark identity and score for identity-mismatch checks. */
export function addIdentityScore(
  catalog: Catalog,
  options: {
    suffix: string;
    scoreId: string;
    value: number;
    evaluatedAt: string;
    variant?: string;
    benchmarkOverrides?: Partial<Catalog['benchmarks'][number]>;
  },
): Catalog {
  const next = structuredClone(catalog);
  const base = next.benchmarks.find((item) => item.id === 'benchmark-eval-coding');
  if (!base) throw new Error('Missing coding benchmark fixture');
  const benchmarkId = `benchmark-${options.suffix}`;
  next.benchmarks.push({
    ...base,
    ...options.benchmarkOverrides,
    id: benchmarkId,
    name: `Synthetic coding ${options.suffix}`,
    evaluationIds: ['eval-coding'],
    variants: ['standard', 'high'],
  });
  const evidence: Evidence = {
    id: `evidence-score-${options.scoreId}`,
    sourceId: 'source-owner',
    url: `https://evidence.example/score/${options.scoreId}`,
    fields: ['value'],
    observedAt: options.evaluatedAt,
  };
  next.evidence.push(evidence);
  next.scores.push({
    id: options.scoreId,
    modelId: 'alpha',
    benchmarkId,
    value: options.value,
    variant: options.variant ?? 'standard',
    evaluatedAt: options.evaluatedAt,
    sourceType: 'independent',
    evidenceIds: [evidence.id],
  });
  return next;
}

/**
 * A catalog with a source that permits public storage, display and ranking,
 * but whose history permission is controllable for before/after withdrawal checks.
 */
export function historyRightsCatalog(
  asOf = P7_WEEK1,
  releaseId = 'release-history-rights',
  historyAllowed = false,
): Catalog {
  const catalog = makeP4Catalog({
    releaseId,
    asOf,
    methodologyVersion: '2.0.0',
    providers: {
      'provider-free': { name: 'FreeHost', freeProvider: true },
      'provider-paid': { name: 'PaidAPI', freeProvider: false },
    },
    sources: {
      'source-owner': { publisher: 'Owner Lab' },
      [RESTRICTED_SOURCE_ID]: {
        publisher: 'Restricted History Lab',
        permissions: { history: historyAllowed },
      },
    },
    recipes: [HISTORY_RECIPE],
    models: [
      {
        id: 'alpha',
        slug: 'alpha',
        name: 'Alpha',
        developer: 'Owner Lab',
        capabilities: ['reasoning'],
        supportedVariants: ['standard', 'high'],
        scores: [
          { id: 'score-alpha', evaluationId: 'eval-coding', value: 80 },
          {
            id: RESTRICTED_SCORE_ID,
            evaluationId: 'eval-coding',
            value: RESTRICTED_SCORE_VALUE,
            sourceId: RESTRICTED_SOURCE_ID,
            evaluatedAt: asOf,
          },
        ],
        listings: [
          {
            id: 'alpha-free',
            providerId: 'provider-free',
            plan: 'Starter',
            offer: { freeSubtype: 'always-free' },
          },
          {
            id: RESTRICTED_LISTING_ID,
            providerId: 'provider-free',
            plan: 'Secret Offer',
            mainLimit: 'Restricted history offer',
            offer: { freeSubtype: 'free-tier', sourceId: RESTRICTED_SOURCE_ID },
          },
        ],
      },
      {
        id: 'control',
        slug: 'control',
        name: 'Control',
        developer: 'Owner Lab',
        capabilities: ['reasoning'],
        supportedVariants: ['standard', 'high'],
        listings: [
          {
            id: 'control-free',
            providerId: 'provider-free',
            plan: 'Control',
            offer: { freeSubtype: 'always-free' },
          },
        ],
      },
    ],
  });
  return {
    ...catalog,
    sources: catalog.sources.map((source) => {
      if (source.id === 'source-owner') return { ...source, attribution: OWNER_ATTRIBUTION };
      if (source.id === RESTRICTED_SOURCE_ID) {
        return { ...source, attribution: RESTRICTED_ATTRIBUTION };
      }
      return source;
    }),
  };
}
