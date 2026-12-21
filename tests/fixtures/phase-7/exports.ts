// Synthetic Phase 7 export fixtures only. No real provider data and no secrets.

import type { Catalog } from '../../../src/domain/catalog.ts';
import { P4_DAY_MS, makeP4Catalog } from '../phase-4/catalog.ts';
import { OWNER_ATTRIBUTION } from './catalog.ts';

export const P7_EXPORT_ASOF = '2026-02-02T12:00:00.000Z';
export const P7_EXPORT_RELEASE = 'release-exports-2026-02-02';
export const CC_ATTRIBUTION =
  'CC Lab — Synthetic data, CC BY 4.0. Notice: preserve this credit and mark changes.';
export const RESTRICTED_EXPORT_SOURCE_ID = 'source-display-only';
export const RESTRICTED_EXPORT_SOURCE_ATTRIBUTION =
  'Display Only Lab — display only, no export credit';
export const RESTRICTED_EXPORT_SCORE_ID = 'score-restricted';
export const RESTRICTED_EXPORT_SCORE_VALUE = 97.654321;
export const RESTRICTED_EXPORT_EVIDENCE_ID = 'evidence-score-score-restricted';
export const RESTRICTED_EXPORT_LISTING_ID = 'shared-display';
export const RESTRICTED_EXPORT_LISTING_EVIDENCE_ID = 'evidence-listing-shared-display';

function addDays(timestamp: string, days: number): string {
  return new Date(Date.parse(timestamp) + days * P4_DAY_MS).toISOString();
}

/** Permitted exports fixture with one shared score, zeros, unknowns and CSV hazards. */
export function cleanExportsCatalog(): Catalog {
  const catalog = makeP4Catalog({
    releaseId: P7_EXPORT_RELEASE,
    asOf: P7_EXPORT_ASOF,
    methodologyVersion: '2.5.0',
    providers: {
      'provider-free': { name: 'FreeHost', freeProvider: true },
      'provider-paid': { name: 'PaidAPI', freeProvider: false },
    },
    sources: {
      'source-owner': { publisher: 'Owner Lab' },
      'source-cc': { publisher: 'CC Lab' },
    },
    recipes: [
      {
        taskId: 'coding',
        version: 3,
        evaluationIds: ['eval-coding', 'eval-speed'],
        variants: ['standard', 'high'],
        weights: { 'eval-coding': 75, 'eval-speed': 25 },
        explanation: 'Synthetic Phase 7 export recipe.',
        evals: {
          'eval-coding': {
            unit: 'percent',
            metric: 'score',
            direction: 'higher',
            allowedRange: [0, 100],
          },
          'eval-speed': {
            unit: 'seconds',
            metric: 'latency',
            direction: 'lower',
            allowedRange: [0, 60],
          },
        },
      },
    ],
    models: [
      {
        id: 'shared',
        slug: 'shared',
        name: 'Model "Atlas", Café',
        developer: '=SUM(A1:A2)',
        release: '2025-12-01',
        taskTags: ['coding'],
        capabilities: ['reasoning'],
        supportedVariants: ['standard', 'high'],
        scores: [
          {
            id: 'score-shared',
            evaluationId: 'eval-coding',
            value: 42.5,
            evaluatedAt: '2026-02-01T00:00:00.000Z',
          },
        ],
        listings: [
          {
            id: 'shared-free',
            providerId: 'provider-free',
            plan: '+SUM(A1:A2)',
            billingType: 'free',
            mainLimit: 'Line one, "quoted"\n第二行',
            signupRequired: false,
            trainingPolicy: 'unknown',
            contextTokens: 128_000,
            offer: { freeSubtype: 'always-free', verifiedAt: P7_EXPORT_ASOF },
          },
          {
            id: 'shared-paid',
            providerId: 'provider-paid',
            plan: '-SUM(A1:A2)',
            billingType: 'paid',
            mainLimit: 'Metered, five requests',
            signupRequired: false,
            trainingPolicy: 'no',
            contextTokens: 200_000,
            capabilities: ['vision', 'tool-calling'],
            offer: {
              currency: 'USD',
              inputPerMillion: '0.25',
              outputPerMillion: null,
              verifiedAt: P7_EXPORT_ASOF,
            },
          },
        ],
      },
      {
        id: 'zero',
        slug: 'zero',
        name: 'Zero Zero',
        developer: '@SUM(A1:A2)',
        taskTags: ['coding'],
        capabilities: ['reasoning'],
        supportedVariants: ['standard'],
        evidenceSourceId: 'source-cc',
        scores: [
          {
            id: 'score-zero',
            evaluationId: 'eval-speed',
            value: 0,
            evaluatedAt: '2026-02-01T00:00:00.000Z',
            sourceId: 'source-cc',
          },
        ],
        listings: [
          {
            id: 'zero-free',
            providerId: 'provider-free',
            plan: 'Zero',
            billingType: 'free',
            mainLimit: 'Zero-cost control',
            signupRequired: false,
            offer: {
              freeSubtype: 'free-tier',
              verifiedAt: P7_EXPORT_ASOF,
              sourceId: 'source-cc',
            },
          },
        ],
      },
    ],
  });
  return {
    ...catalog,
    sources: catalog.sources.map((source) => {
      if (source.id === 'source-owner') return { ...source, attribution: OWNER_ATTRIBUTION };
      if (source.id === 'source-cc') {
        return {
          ...source,
          attribution: CC_ATTRIBUTION,
          termsUrl: 'https://source-cc.example/license',
        };
      }
      return source;
    }),
  };
}

/** Same fixture plus records whose source allows display but forbids export. */
export function restrictedExportsCatalog(): Catalog {
  const catalog = cleanExportsCatalog();
  return {
    ...catalog,
    sources: [
      ...catalog.sources,
      {
        id: RESTRICTED_EXPORT_SOURCE_ID,
        publisher: 'Display Only Lab',
        url: 'https://source-display-only.example',
        termsUrl: 'https://source-display-only.example/terms',
        attribution: RESTRICTED_EXPORT_SOURCE_ATTRIBUTION,
        reviewedAt: P7_EXPORT_ASOF,
        permissions: {
          publicStorage: true,
          display: true,
          ranking: true,
          history: true,
          export: false,
        },
      },
    ],
    evidence: [
      ...catalog.evidence,
      {
        id: RESTRICTED_EXPORT_EVIDENCE_ID,
        sourceId: RESTRICTED_EXPORT_SOURCE_ID,
        url: `https://evidence.example/score/${RESTRICTED_EXPORT_SCORE_ID}`,
        fields: ['value'],
        observedAt: P7_EXPORT_ASOF,
      },
      {
        id: RESTRICTED_EXPORT_LISTING_EVIDENCE_ID,
        sourceId: RESTRICTED_EXPORT_SOURCE_ID,
        url: `https://evidence.example/listing/${RESTRICTED_EXPORT_LISTING_ID}/${RESTRICTED_EXPORT_LISTING_EVIDENCE_ID}`,
        fields: ['freeSubtype', 'limits'],
        observedAt: P7_EXPORT_ASOF,
      },
    ],
    scores: [
      ...catalog.scores,
      {
        id: RESTRICTED_EXPORT_SCORE_ID,
        modelId: 'shared',
        benchmarkId: 'benchmark-eval-coding',
        value: RESTRICTED_EXPORT_SCORE_VALUE,
        variant: 'standard',
        evaluatedAt: P7_EXPORT_ASOF,
        sourceType: 'independent',
        evidenceIds: [RESTRICTED_EXPORT_EVIDENCE_ID],
      },
    ],
    listings: [
      ...catalog.listings,
      {
        id: RESTRICTED_EXPORT_LISTING_ID,
        modelId: 'shared',
        providerId: 'provider-free',
        externalProductId: `provider-free-${RESTRICTED_EXPORT_LISTING_ID}`,
        plan: 'Display Only',
        accessMethod: 'web-chat',
        hosting: 'cloud',
        billingType: 'free',
        status: 'active',
        supportedVariants: ['standard'],
        capabilities: [],
        contextTokens: 128_000,
        mainLimit: 'Display-only offer',
        signupRequired: false,
        trainingPolicy: 'unknown',
        useUrl: 'https://provider.example/shared-display',
        evidenceIds: [RESTRICTED_EXPORT_LISTING_EVIDENCE_ID],
        offer: {
          freeSubtype: 'always-free',
          verifiedAt: P7_EXPORT_ASOF,
          reviewBy: addDays(P7_EXPORT_ASOF, 14),
          sourceId: RESTRICTED_EXPORT_SOURCE_ID,
        },
      },
    ],
  };
}

/** Previously permitted fixture after source-cc's export and public-storage rights are withdrawn. */
export function withdrawnExportsCatalog(): Catalog {
  const catalog = cleanExportsCatalog();
  return {
    ...catalog,
    sources: catalog.sources.map((source) => source.id === 'source-cc'
      ? {
          ...source,
          permissions: { ...source.permissions, publicStorage: false, export: false },
        }
      : source),
  };
}

/** Valid catalog with no listings or scores, for header-only CSV/empty-array checks. */
export function zeroRowExportsCatalog(): Catalog {
  const catalog = makeP4Catalog({
    releaseId: 'release-zero-rows-2026-02-02',
    asOf: P7_EXPORT_ASOF,
    methodologyVersion: '2.5.0',
    sources: { 'source-owner': { publisher: 'Owner Lab' } },
    recipes: [
      {
        taskId: 'coding',
        version: 1,
        evaluationIds: ['eval-coding'],
        variants: ['standard'],
        weights: { 'eval-coding': 100 },
        explanation: 'Synthetic zero-row export recipe.',
      },
    ],
    models: [
      {
        id: 'solo',
        slug: 'solo',
        name: 'Solo',
        developer: 'Owner Lab',
        taskTags: ['coding'],
        capabilities: ['reasoning'],
        supportedVariants: ['standard'],
        scores: [],
        listings: [],
      },
    ],
  });
  return {
    ...catalog,
    sources: catalog.sources.map((source) =>
      source.id === 'source-owner' ? { ...source, attribution: OWNER_ATTRIBUTION } : source),
  };
}
